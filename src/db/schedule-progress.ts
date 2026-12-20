import {eq} from 'drizzle-orm';
import type {Database} from './client';
import {operationsNonPromotionReview as reviews, operationsNonPromotionCheckpointEvent as changes} from './schema';
import {anchorReviewPosts, type Plan, type CustomNode} from './non-promotion-plan';
import {buildReviewQueueRow} from './non-promotion-read-model';
import {latestCheckpointEvents} from './non-promotion-workflow';
import {promotionProgress} from './promotion-overview';
import {effectivePromotionStatus,promotionStateOn} from './promotion-state.mjs';
import type {readPromotionContext} from './promotion-pauses';
import {shanghaiDateKey} from './stage-review-rules.mjs';
import type {OperationType} from './operation-types';

type Post={id:string;contentId:string;versionNumber:number;isPromoted:boolean;actualPublishAt:Date|null;operationType:OperationType|null};
type Context=Awaited<ReturnType<typeof readPromotionContext>>;

function promotionFor(post:Post,context:Context,today:string,now:Date) {
 const campaigns=context.campaigns.filter(c=>c.scheduleId===post.id&&c.startedOn<=today)
  .sort((a,b)=>a.startedOn.localeCompare(b.startedOn)||a.createdAt.getTime()-b.createdAt.getTime())
  .map(c=>{
   if(!context.waitRanges.some(r=>r.campaignId===c.id))return c;
   const state=promotionStateOn(c,context,today);
   return state?{...c,currentStage:state.currentStage,currentStatus:state.currentStatus,endedOn:state.endedOn}:c;
  });
 const latest=campaigns.at(-1);
 if(!latest)return null;
 const status=effectivePromotionStatus(latest.currentStatus,latest.currentStage,latest.id,context,now);
 const closed=!post.isPromoted||['ended','test_discarded','formal_discarded'].includes(status);
 const metrics=context.metrics.filter(m=>campaigns.some(c=>c.id===m.campaignId));
 const {events,currentLabel}=promotionProgress({context,today},campaigns,metrics,status,closed);
 return {campaign:latest.id,closed,currentLabel,events};
}

export async function scheduleProgress(db:Database,id:string,published:Post[],plan:Plan|undefined,custom:CustomNode[],context:Context,now:Date){
 const post=published.find(p=>p.id===id)!;
 if(!post.actualPublishAt||post.actualPublishAt>now)return null;
 const today=shanghaiDateKey(now);
 const historical=published.some(p=>p.versionNumber>post.versionNumber&&p.actualPublishAt&&p.actualPublishAt<=now);
 const promotion=promotionFor(post,context,today,now);
 // 持续复盘按实际发布的版本分段，普通非推广沿用原帖节点。
 const segmented=post.operationType==='promotion_then_continuous';
 const [anchor]=anchorReviewPosts(segmented?[post]:published,plan?[plan]:[],context,today,now);
 const result={historical,promotion,publishedOn:shanghaiDateKey(post.actualPublishAt),
  originalPublishedOn:anchor?shanghaiDateKey(anchor.actualPublishAt):null,
  original:anchor?.id!==id&&!segmented,activatedOn:anchor?.activatedOn??null};
 if(!anchor||(!anchor.reviewActive&&!segmented))return {...result,nodes:[]};
 const [saved,events]=await Promise.all([
  db.select({key:reviews.checkpointType}).from(reviews).where(eq(reviews.scheduleId,anchor.id)),
  db.select({scheduleId:changes.scheduleId,checkpointType:changes.checkpointType,action:changes.action,
   sequence:changes.sequence}).from(changes).where(eq(changes.scheduleId,anchor.id))
 ]);
 const completed=new Set(saved.map(v=>anchor.id+':'+v.key));
 const row=buildReviewQueueRow(anchor,custom,completed.has.bind(completed),latestCheckpointEvents(events),today,historical);
 const nodes=row.checkpoints.map(node=>({
  type:node.type,dueOn:node.dueOn,
  status:row.completed.includes(node.type)?'已完成':row.skipped.includes(node.type)?'已跳过':
   historical?'未完成':row.available.some(n=>n.type===node.type)?'待复盘':node.dueOn>today||node.kind==='custom'&&node.dueOn===today?'未到期':'待前序复盘'
 })).filter(n=>!historical||n.status!=='未完成');
 return {...result,nodes};
}
export type ScheduleProgress=Awaited<ReturnType<typeof scheduleProgress>>;
