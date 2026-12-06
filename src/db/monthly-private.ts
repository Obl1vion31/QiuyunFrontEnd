import {and,eq,gte,inArray,isNull,lt} from 'drizzle-orm';
import {z} from 'zod';
import type {Database} from './client';
import {operationsMonthlyPrivate as privateTable,operationsPromotionDailyMetric as metricTable,operationsPromotionCampaign as campaignTable,operationsContentSchedule as scheduleTable,operationsContentVersion as versionTable} from './schema';
import {adjacentMonth,emptyCounts,type PrivateData,type StoredPrivateData,type SourcePrivateData} from './monthly-plan-types';
import {temporaryPromotionPurpose} from './content-config-values';
import {WorkflowError} from './schedule-workflow';
import {readTaxonomy} from './taxonomy-store';
import {lockPromotionWorkflow} from './promotion-pauses';
import {emptySourcePrivateData,isSourcePrivateData,sourceCountsProjection,sourcePromotionRows,privateUnitCosts,upgradePrivateSources,attributionProblem,sourceKey,followupKey,privateSourceReferences,privateFields,followupFields} from './monthly-private-sources';

export const monthSchema=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const number=z.number().int().nonnegative().nullable();
const outcomes=z.object({consulted:number,converted:number}).strict();
const counts=outcomes.extend({added:number});
const identity={subjectId:z.string(),demand:z.string().min(1).max(100)};
const organic={id:z.uuid(),subjectId:z.string(),source:z.string().trim().min(1).max(160)};
const legacyDataInput=z.object({total:counts,rows:z.array(counts.extend(identity)).max(200),note:z.string().max(2000)}).strict();
const sourceDataInput=z.object({schemaVersion:z.literal(2),promotion:z.array(counts.extend(identity)).max(200),nonPromotion:z.array(counts.extend(organic)).max(200),note:z.string().max(2000)}).strict();
const monthlyDataInput=z.object({
 schemaVersion:z.literal(3),promotion:z.array(counts.extend(identity)).max(200),
 followups:z.array(outcomes.extend({...identity,id:z.uuid(),sourceMonth:monthSchema})).max(200),
 unassigned:z.array(outcomes.extend(identity)).max(200),
 nonPromotion:z.array(counts.extend({...organic,kind:z.enum(['post','renewal','referral']).nullable()})).max(200),
 note:z.string().max(2000),legacyRecord:legacyDataInput.optional(),
}).strict();
export const privateInput=z.object({month:monthSchema,expectedRevision:z.number().int().min(-1),data:z.union([monthlyDataInput,sourceDataInput,legacyDataInput])}).strict();
export async function readCostMapping(db:Database,taxonomy?:Awaited<ReturnType<typeof readTaxonomy>>){
 taxonomy??=await readTaxonomy(db);
 const fallback=Object.fromEntries(taxonomy.configurations.map(c=>[c.subjectId,temporaryPromotionPurpose(c.config)]));
 const entries=Object.fromEntries(taxonomy.subjectCategories.map(t=>[t.subjectId+':'+t.id,t.purposeId??fallback[t.subjectId]]));
 return {entries,fallback,revision:Math.max(-1,...taxonomy.configurations.map(c=>c.revision)),taxonomy,updatedAt:taxonomy.configurations.map(c=>c.updatedAt??'').sort().at(-1)||null};
}
export async function savePrivate(db:Database,input:z.infer<typeof privateInput>,actor:string){
 return db.transaction(async tx=>{
  await lockPromotionWorkflow(tx);
  const [old]=await tx.select().from(privateTable).where(eq(privateTable.month,input.month)).for('update');
  if((old?.revision??-1)!==input.expectedRevision)throw new WorkflowError('这份月度人数已更新，本次修改尚未保存。请保留输入，再打开最新记录核对。',409);
  const incoming=input.data,source=isSourcePrivateData(incoming);
  if(old&&isSourcePrivateData(old.data)&&(!source||old.data.schemaVersion===3&&incoming.schemaVersion!==3))throw new WorkflowError('来源录入已更新，请先保留输入，再重新打开此月份。',409);
  const taxonomy=await readTaxonomy(tx),keys=new Set<string>();
  const validateIdentity=(row:{subjectId:string;demand:string})=>{
   if(!taxonomy.subjects.some(subject=>subject.id===row.subjectId))throw new WorkflowError('学科已变化，请重新选择。',422);
   if(source&&row.demand==='total')throw new WorkflowError('请按推广大类填写明细，总计会自动计算。',422);
   if(row.demand!=='total'&&!taxonomy.configurations.find(c=>c.subjectId===row.subjectId)?.config.purposes.some(p=>p.id===row.demand))throw new WorkflowError('推广大类已变化，请保留输入并重新核对。',422);
  };
  const promotionRows=source?incoming.promotion:incoming.rows;
  for(const row of promotionRows){validateIdentity(row);const key=sourceKey(row);if(keys.has(key))throw new WorkflowError('相同学科和推广大类已存在，请在已有行填写。',422);keys.add(key);}
  if(source){
   const ids=new Set<string>(),names=new Set<string>();
   for(const row of incoming.nonPromotion){
    const name=row.subjectId+':'+row.source.trim();
    if(ids.has(row.id)||names.has(name))throw new WorkflowError('这个学科已存在同名来源，请在已有行填写。',422);
    if(!taxonomy.subjects.some(s=>s.id===row.subjectId))throw new WorkflowError('来源学科已变化，请重新选择。',422);
    ids.add(row.id);names.add(name);
    if('kind' in row&&row.kind==='renewal'&&row.added!==null)throw new WorkflowError('老客续费不填写私域增加人数，请清空这一项。',422);
   }
  }
  const mapping=source?await readCostMapping(tx,taxonomy):null;
  const facts=source?await tx.selectDistinct({subjectId:versionTable.subjectId,categoryId:versionTable.categoryId}).from(metricTable).innerJoin(campaignTable,eq(campaignTable.id,metricTable.campaignId)).innerJoin(scheduleTable,eq(scheduleTable.id,campaignTable.scheduleId)).innerJoin(versionTable,eq(versionTable.id,scheduleTable.contentVersionId)).where(and(gte(metricTable.metricDate,input.month+'-01'),lt(metricTable.metricDate,adjacentMonth(input.month,1)+'-01'),isNull(scheduleTable.cancelledAt))):[];
  const scope=facts.map(f=>({subjectId:f.subjectId,demand:mapping!.entries[f.subjectId+':'+(f.categoryId??'')]??mapping!.fallback[f.subjectId]}));
  if(source&&incoming.schemaVersion===3){
   const ids=new Set<string>(),months=new Set<string>(),pendingKeys=new Set<string>();
   for(const row of incoming.followups){
    validateIdentity(row);
    if(row.sourceMonth>=input.month)throw new WorkflowError('来源月份请选择'+input.month+'之前的月份。本月推广带来的客户请在“本月推广”填写。',422);
    if(ids.has(row.id)||months.has(followupKey(row)))throw new WorkflowError('该来源月份、学科和推广大类已存在，请在已有行填写。',422);
    ids.add(row.id);months.add(followupKey(row));
   }
   for(const row of incoming.unassigned){validateIdentity(row);if(pendingKeys.has(sourceKey(row)))throw new WorkflowError('待核对的来源重复，请重新打开此月份。',422);pendingKeys.add(sourceKey(row));}
   const previous=upgradePrivateSources(old?.data);
   // Explicitly removed manual rows have no current ad fact to preserve.
   previous.unassigned=previous.unassigned.filter(row=>scope.some(value=>sourceKey(value)===sourceKey(row))||incoming.promotion.some(value=>sourceKey(value)===sourceKey(row))||incoming.followups.some(value=>sourceKey(value)===sourceKey(row)));
   const problem=attributionProblem(previous,incoming);
   if(problem)throw new WorkflowError(problem,422);
   // Older aggregate records are read-only evidence, never accepted from a changed client copy.
   if(previous.legacyRecord)incoming.legacyRecord=previous.legacyRecord;else delete incoming.legacyRecord;
  }
  let data:StoredPrivateData;
  if(source){
   const normalized:SourcePrivateData={...incoming,promotion:sourcePromotionRows(incoming,scope)};
   if(normalized.schemaVersion===3)normalized.followups=normalized.followups.filter(row=>followupFields.some(field=>row[field]!==null));
   data={...normalized,...sourceCountsProjection(normalized)};
  }else data={...incoming,rows:incoming.rows.filter(r=>privateFields.some(field=>r[field]!==null))};
  const history=[...(old?.history??[])];
  if(source&&old&&!isSourcePrivateData(old.data)&&!history.length)history.push({at:old.updatedAt.toISOString(),actor:old.updatedBy,data:old.data});
  const values={data,revision:(old?.revision??-1)+1,updatedAt:new Date(),updatedBy:actor,history:[...history,{at:new Date().toISOString(),actor,data}]};
  if(old)await tx.update(privateTable).set(values).where(eq(privateTable.month,input.month));else await tx.insert(privateTable).values({month:input.month,...values});
  return values;
 });
}
export const privateCosts=privateUnitCosts;
export async function readPrivateSourceMonth(db:Database,month:string,sourceMonth:string){
 if(!monthSchema.safeParse(month).success||!monthSchema.safeParse(sourceMonth).success||sourceMonth>=month)throw new WorkflowError('请选择早于录入月份的来源月份。',422);
 const [row]=await db.select({data:privateTable.data}).from(privateTable).where(eq(privateTable.month,sourceMonth));
 return {sourceMonth,rows:privateSourceReferences(sourceMonth,row?.data)};
}
export async function readMonthlyPrivateContext(db:Database,months:string[],_includeSources=false,taxonomy?:Awaited<ReturnType<typeof readTaxonomy>>){
 const [rows,mapping]=await Promise.all([
  db.select({month:privateTable.month,data:privateTable.data,revision:privateTable.revision,updatedAt:privateTable.updatedAt,updatedBy:privateTable.updatedBy}).from(privateTable).where(inArray(privateTable.month,months)),
  readCostMapping(db,taxonomy),
 ]);
 const referenceData=new Map(rows.map(row=>[row.month,row.data]));
 const missing=[...new Set(rows.flatMap(row=>isSourcePrivateData(row.data)&&row.data.schemaVersion===3?row.data.followups.map(value=>value.sourceMonth):[]))].filter(month=>!referenceData.has(month));
 if(missing.length)for(const row of await db.select({month:privateTable.month,data:privateTable.data}).from(privateTable).where(inArray(privateTable.month,missing)))referenceData.set(row.month,row.data);
 return {rows:new Map(rows.map(row=>[row.month,row])),mapping,referenceData,sourceOptions:[] as Array<{id:string;subjectId:string;source:string}>};
}
type PrivateBase={query:{month:string;subject:string};taxonomy:Awaited<ReturnType<typeof readTaxonomy>>;categories:Array<{key:string;subjectId:string;spend:number|null}>;spend:{spend:number|null};promotionScope?:Array<{subjectId:string;categoryId:string|null}>};
export async function readMonthlyPrivate(db:Database,base:PrivateBase,includeSources=false,context?:Awaited<ReturnType<typeof readMonthlyPrivateContext>>){
 return buildMonthlyPrivate(base,context??await readMonthlyPrivateContext(db,[base.query.month],includeSources,base.taxonomy));
}
export function buildMonthlyPrivate(base:PrivateBase,context:Awaited<ReturnType<typeof readMonthlyPrivateContext>>){
 const row=context.rows.get(base.query.month),mapping=context.mapping;
 const stored=row?.data??{total:emptyCounts(),rows:[],note:''};
 const sourceData=isSourcePrivateData(stored)?stored:null;
 const purposeFor=(subjectId:string,key:string)=>mapping.entries[key]??mapping.fallback[subjectId];
 const promotionScope=base.categories.map(c=>({subjectId:c.subjectId,demand:purposeFor(c.subjectId,c.key)}));
 const promotionFactKeys=[...new Set(promotionScope.map(sourceKey))];
 const sourceRows=sourcePromotionRows(sourceData??emptySourcePrivateData(),promotionScope);
 const normalized:SourcePrivateData|null=sourceData?sourceData.schemaVersion===3?{...upgradePrivateSources(sourceData),promotion:sourceRows}:{schemaVersion:2,promotion:sourceRows,nonPromotion:sourceData.nonPromotion,note:sourceData.note}:null;
 const data:PrivateData=normalized?sourceCountsProjection(normalized):stored as PrivateData;
 const scope=base.promotionScope??base.categories.map(c=>({subjectId:c.subjectId,categoryId:c.key.split(':')[1]}));
 const activeSubjects=new Set(sourceData?[...base.categories.map(c=>c.subjectId),...sourceRows.map(r=>r.subjectId)]:[...scope.map(s=>s.subjectId),...data.rows.map(r=>r.subjectId)]);
 const subjects=base.taxonomy.subjects.filter(s=>activeSubjects.has(s.id)&&(!base.query.subject||s.id===base.query.subject)).map(subject=>{
  const categories=base.categories.filter(c=>c.subjectId===subject.id),spend=categories.some(c=>c.spend!==null)?categories.reduce((n,c)=>n+(c.spend??0),0):null;
  const total=data.rows.find(r=>r.subjectId===subject.id&&r.demand==='total')??emptyCounts();
  const unmapped=categories.filter(c=>!purposeFor(c.subjectId,c.key)).reduce((n,c)=>n+(c.spend??0),0);
  const demands=(base.taxonomy.configurations.find(c=>c.subjectId===subject.id)?.config.purposes??[]).map(p=>p.id).filter(d=>(sourceData?promotionScope.some(s=>s.subjectId===subject.id&&s.demand===d):scope.some(s=>s.subjectId===subject.id&&purposeFor(s.subjectId,subject.id+':'+s.categoryId)===d))||data.rows.some(r=>r.subjectId===subject.id&&r.demand===d)).map(demand=>{
   const groups=categories.filter(c=>purposeFor(c.subjectId,c.key)===demand),amount=groups.some(c=>c.spend!==null)?groups.reduce((n,c)=>n+(c.spend??0),0):null;
   const value=data.rows.find(r=>r.subjectId===subject.id&&r.demand===demand)??emptyCounts();
   return {demand,label:base.taxonomy.configurations.find(c=>c.subjectId===subject.id)!.config.purposes.find(p=>p.id===demand)!.name,spend:amount,counts:value,costs:privateCosts(sourceData&&unmapped>0?null:amount,value)};
  });
  return {id:subject.id,name:subject.name,spend,counts:total,costs:privateCosts(sourceData&&unmapped>0?null:spend,total),demands,unmapped};
 });
 const outcomeValues=normalized?.schemaVersion===3?normalized.followups.flatMap(value=>followupFields.map(field=>value[field])):[];
 const organicValues=(normalized?.nonPromotion??[]).flatMap(row=>privateFields.filter(field=>!('kind' in row&&row.kind==='renewal'&&field==='added')).map(field=>row[field]));
 const active=data.rows.filter(r=>privateFields.some(field=>r[field]!==null));
 const pendingValues=normalized?.schemaVersion===3?normalized.unassigned.flatMap(row=>followupFields.map(field=>row[field])):[];
 const values=[...(sourceRows.length||!normalized?Object.values(data.total):[]),...active.flatMap(r=>privateFields.map(field=>r[field])),...organicValues,...outcomeValues,...pendingValues];
 const completeSubjects=subjects.every(s=>[s.counts,...s.demands.map(d=>d.counts)].every(v=>privateFields.every(field=>v[field]!==null)));
 const status=!values.some(v=>v!==null)?'missing':values.every(v=>v!==null)&&completeSubjects&&!(normalized?.schemaVersion===3&&normalized.unassigned.length)?'complete':'partial';
 const unmapped=subjects.reduce((n,s)=>n+s.unmapped,0),totalSpend=base.spend.spend;
 const followupReferences=normalized?.schemaVersion===3?[...new Set(normalized.followups.map(value=>value.sourceMonth))].flatMap(month=>privateSourceReferences(month,context.referenceData.get(month))):[];
 return {data,promotionFactKeys,purposeCatalog:Object.fromEntries(base.taxonomy.configurations.map(c=>[c.subjectId,c.config.purposes])),promotionRows:sourceRows,sourceData:normalized,sourceOptions:context.sourceOptions,subjectNames:Object.fromEntries(base.taxonomy.subjects.map(s=>[s.id,s.name])),followupReferences,costBasis:normalized?.schemaVersion===3?'source_month' as const:'calendar_month' as const,totalSpend,revision:row?.revision??-1,updatedAt:row?.updatedAt.toISOString()??null,updatedBy:row?.updatedBy??null,status,totalCosts:privateUnitCosts(totalSpend,data.total),subjects,unmapped,mappingRevision:mapping.revision};
}
