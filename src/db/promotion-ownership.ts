import {eq,isNull} from 'drizzle-orm';
import type {Database} from './client';
import type {Transaction} from './schedule-workflow';
import * as s from './schema';
import {readPromotionContext} from './promotion-pauses';
import {readVersionNotes} from './note-identities';
import {noteIdOn} from './note-identity-rules';
import {promotionStateOn} from './promotion-state.mjs';
import {shanghaiDateKey} from './promotion-rules.mjs';
import {testingCycleOn} from './promotion-cycles.mjs';

type Reader=Database|Transaction;
type Kind='active'|'review'|'discarded'|'closed';
type Member={campaignId:string;startedOn:string;versionNumber:number;kind:Kind};
const latest=(a:Member,b:Member)=>b.startedOn.localeCompare(a.startedOn)||b.versionNumber-a.versionNumber;
/** 只在同一数据日、同一笔记内比较。开测优先于暂停，普通复盘优先于残留。 */
export function noteRecipients(members:Member[],unresolved:boolean){
 const ordered=[...members].sort(latest);
 const active=ordered.filter(m=>m.kind==='active');
 if(active.length)return active.map(m=>m.campaignId);
 const review=ordered.find(m=>m.kind==='review');
 if(review)return [review.campaignId];
 return !unresolved&&ordered[0]?.kind==='discarded'?[ordered[0].campaignId]:[];
}
export function hasResidualData(row:{spend:number;clickCount?:number|null;platformOpenCount:number;platformLeadCount:number}){
 return row.spend>0||(row.clickCount??0)>0||row.platformOpenCount>0||row.platformLeadCount>0;
}

export async function readOwnership(db:Reader,context?:Awaited<ReturnType<typeof readPromotionContext>>){
 const ctx=context??await readPromotionContext(db);
 const sc=s.operationsContentSchedule,v=s.operationsContentVersion,plan=s.operationsPromotionStartPlan;
 const posts=await db.select({scheduleId:sc.id,versionId:v.id,versionNumber:v.versionNumber,contentName:v.contentName,
  actual:sc.actualPublishAt,promoted:sc.isPromoted,waiting:sc.promotionDeferredThrough,through:plan.waitingThrough,planned:plan.plannedOn})
  .from(sc).innerJoin(v,eq(sc.contentVersionId,v.id)).leftJoin(plan,eq(plan.scheduleId,sc.id)).where(isNull(sc.cancelledAt));
 const bySchedule=new Map(posts.map(p=>[p.scheduleId,p]));
 const campaigns=ctx.campaigns.filter(c=>bySchedule.has(c.scheduleId));
 const savedByDay=new Map(ctx.metrics.map(m=>[m.campaignId+':'+m.metricDate,m]));
 const schedules=new Set(campaigns.map(c=>c.scheduleId));
 const pending=posts.filter(p=>p.promoted&&p.actual&&!schedules.has(p.scheduleId));
 const notes=await readVersionNotes(db,[...new Set([...campaigns.map(c=>bySchedule.get(c.scheduleId)!.versionId),...pending.map(p=>p.versionId)])]);
 return (date:string)=>{
  const unresolved=new Set(pending.filter(p=>shanghaiDateKey(p.actual!)<=date&&!(p.planned&&p.planned>date)&&((p.through??p.waiting??'')<date))
    .map(p=>noteIdOn(notes.get(p.versionId)!.periods,date)).filter(Boolean));
  const entries=campaigns.filter(c=>c.startedOn<=date).map(c=>{
   const p=bySchedule.get(c.scheduleId)!,note=notes.get(p.versionId)!;
   const state=promotionStateOn(c,ctx,date);
   const endedOn=state?.endedOn??c.endedOn;
   const status=state?.currentStatus??c.currentStatus;
   const kind:Kind=endedOn&&endedOn<date?(status==='test_discarded'?'discarded':'closed'):
     ['testing','scaling'].includes(status)?'active':'review';
   const noteId=noteIdOn(note.periods,date);
   return {campaignId:c.id,scheduleId:p.scheduleId,startedOn:c.startedOn,endedOn,kind,status,
    contentName:p.contentName,versionNumber:p.versionNumber,noteId,periods:note.periods,mappingFingerprint:note.fingerprint,
    sourceStageStartedOn:testingCycleOn(c,ctx,endedOn??date)?.startedOn??c.startedOn};
  });
  return entries.map(e=>{
   const same=entries.filter(o=>o.noteId===e.noteId);
   const pendingStart=!!e.noteId&&unresolved.has(e.noteId);
   const recipients=noteRecipients(same,pendingStart);
   // 新版接手同一篇笔记以后，即使它后来换了链接，也不能倒流到旧版。
   const handedOff=e.kind==='discarded'&&!!e.noteId&&entries.some(o=>o.startedOn>e.startedOn&&
     (noteIdOn(o.periods,o.startedOn)===e.noteId||o.periods.some(p=>p.effectiveOn&&p.effectiveOn>=o.startedOn&&p.effectiveOn<=date&&p.platformNoteId===e.noteId)));
   const otherSaved=same.some(o=>{
    const saved=savedByDay.get(o.campaignId+':'+date);
    return o.campaignId!==e.campaignId&&saved&&(saved.recordKind==='test_residual'||e.kind==='discarded'||o.kind==='discarded'||o.kind==='closed');
   });
   const eligible=!!e.noteId&&recipients.includes(e.campaignId)&&!handedOff&&!otherSaved;
   return {...e,eligible,pendingStart,otherSaved,saved:savedByDay.has(e.campaignId+':'+date)};
  });
 };
}
export type DailyOwner=ReturnType<Awaited<ReturnType<typeof readOwnership>>>[number];
