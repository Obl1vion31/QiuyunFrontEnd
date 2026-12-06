import {createHash} from 'node:crypto';
import {and,eq,sql} from 'drizzle-orm';
import {z} from 'zod';
import type {Database} from './client';
import {operationsAnnualPlan as plans} from './schema';
import {lockAnnualPlanWrites} from './annual-plan-storage';
import {WorkflowError,StaleWriteError} from './schedule-workflow';

type Position={id:string;rowName:string;sortOrder:number};
export const compareAnnualPlanOrder=(a:Position,b:Position)=>a.sortOrder-b.sortOrder||a.rowName.localeCompare(b.rowName,'zh-CN')||a.id.localeCompare(b.id);
/** 仅用于首次发布前保留原先按分类优先显示的次序。 */
export const compareLegacyAnnualPlanOrder=(a:Position&{categorySortOrder:number|null},b:Position&{categorySortOrder:number|null})=>(a.categorySortOrder??9999)-(b.categorySortOrder??9999)||compareAnnualPlanOrder(a,b);
type OrderRow=Position&{year:number;sectionKey:string;subjectId:string|null;isActive:boolean;currentVersionNumber:number;updatedAt:Date};
export function annualOrderFingerprint(rows:OrderRow[]){
 return createHash('sha256').update(JSON.stringify([...rows].sort(compareAnnualPlanOrder).map(row=>[row.id,row.year,row.sectionKey,row.subjectId,row.rowName,row.sortOrder,row.isActive,row.currentVersionNumber,row.updatedAt.toISOString()]))).digest('hex');
}
export const annualPlanOrderInput=z.object({sectionKey:z.string().regex(/^subject:[^:]+$/),orderedIds:z.array(z.uuid()).min(1).max(9999),expectedFingerprint:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export async function readAnnualOrder(db:Database,year:number,sectionKey:string){
 return (await db.select().from(plans).where(and(eq(plans.year,year),eq(plans.sectionKey,sectionKey)))).sort(compareAnnualPlanOrder);
}
export async function writeAnnualPositions(db:Database,orderedIds:string[],now=new Date()){
 if(!orderedIds.length)return;
 await db.update(plans).set({sortOrder:sql`case ${plans.id} ${sql.join(orderedIds.map((id,index)=>sql`when ${id}::uuid then ${index}::integer`),sql` `)} end`,updatedAt:now}).where(sql`${plans.id} in (${sql.join(orderedIds.map(id=>sql`${id}::uuid`),sql`, `)})`);
}
/** 调用方已持有年度写锁；新建或移入的行追加在目标分区末尾。 */
export async function appendedAnnualPosition(db:Database,year:number,sectionKey:string){
 const rows=await readAnnualOrder(db,year,sectionKey);
 if(rows.length>=9999)throw new WorkflowError('本学科规划行过多，请先整理后再新增。',422);
 const next=(rows.at(-1)?.sortOrder??-1)+1;
 if(next<=9999)return next;
 await writeAnnualPositions(db,rows.map(row=>row.id));return rows.length;
}
export async function saveAnnualOrder(db:Database,year:number,input:z.infer<typeof annualPlanOrderInput>){
 return db.transaction(async tx=>{
  await lockAnnualPlanWrites(tx);
  const rows=await readAnnualOrder(tx,year,input.sectionKey),subjectId=input.sectionKey.slice(8);
  if(!rows.length)throw new WorkflowError('没有找到这个年度的学科规划，请重新打开总周期规划。',404);
  if(rows.some(row=>row.subjectId!==subjectId))throw new WorkflowError('学科分区信息不一致，请重新打开总周期规划后核对。',422);
  const ids=new Set(input.orderedIds);
  if(ids.size!==input.orderedIds.length||ids.size!==rows.length||rows.some(row=>!ids.has(row.id)))throw new WorkflowError('提交的顺序缺少规划行，或包含其他学科、年度的行。请重新打开后再调整。',422);
  if(annualOrderFingerprint(rows)!==input.expectedFingerprint)throw new StaleWriteError('这个学科的规划已更新，本次顺序尚未保存。请重新打开总周期规划，核对后再调整。');
  const unchanged=rows.every((row,i)=>row.id===input.orderedIds[i]);
  if(!unchanged)await writeAnnualPositions(tx,input.orderedIds);
  const current=unchanged?rows:await readAnnualOrder(tx,year,input.sectionKey);
  return {ok:true,orderedIds:current.map(row=>row.id),fingerprint:annualOrderFingerprint(current),unchanged};
 });
}
