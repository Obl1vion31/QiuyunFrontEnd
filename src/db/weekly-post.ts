import {meetingFinalizationIssue} from './meeting-finalization';
import {promotionActualLabels,promotionNextOptions} from './promotion-successors.mjs';
import type {WeeklyMeetingDraft} from './schema';
import type {WeeklyPromotionCard} from './meeting-weekly-material';

// 首个上线后的生效日。旧周会沿用当时的截止规则，不批量重放历史决定。
export const weeklyPostStart='2026-12-28';
export const weeklyCutoff=(date:string)=>Date.parse(date+'T05:00:00+08:00');
export const postDate=(date:string)=>date.slice(5,7)+' 月 '+date.slice(8)+' 日';
export const postLabel=(target?:string)=>target==='restart_testing'?'重新开始测试':target==='test_pending'?'继续待定':promotionActualLabels[target??'']||'未选择';
export type PostCard=Pick<WeeklyPromotionCard,'contentName'|'versionNumber'|'key'|'campaignId'|'scheduleId'|'currentStatus'|'stageType'|'testCycleEndedOn'>;
export type PostCheck={reason?:string;daily?:string;date?:string;closed?:boolean;stage?:string};
export type PostChecks=Record<string,PostCheck>;
export type PostTask={kind:'text'|'choice'|'different'|'source'|'base';key:string;label:string;why:string;card?:PostCard;check?:PostCheck};
export type WeeklyReview={stamp:string;meetingId:string;name:string;effectiveOn:string;checks:PostChecks;tasks:PostTask[];busy:boolean;due:boolean;failed?:boolean;draft:boolean};
export const cardLabel=(c:PostCard)=>c.contentName+' · V'+c.versionNumber;
export function decisionCards(cards:PostCard[]){
 const seen=new Set<string>();
 return cards.filter(c=>{
  if(c.testCycleEndedOn||seen.has(c.campaignId)||!promotionNextOptions(c.currentStatus??c.stageType).length)return false;
  seen.add(c.campaignId);return true;
 });
}
export function postTasks(draft:WeeklyMeetingDraft,cards:PostCard[],effectiveOn:string,checks:PostChecks){
 const tasks:PostTask[]=[];
 for(const [key,label] of [['coreConclusion','核心结论'],['nextAction','下一步行动']] as const){
  if(!String(draft[key]??'').replace(/[\s。.,，、—…！?!？]/g,''))tasks.push({kind:'text',key,label,why:'尚未填写'});
 }
 for(const card of decisionCards(cards)){
  const key=card.campaignId,check=checks[key],choice=draft.promotionDecisions?.[key];
  if(check?.closed)continue;
  const base={card,key,check,label:cardLabel(card)};
  if(check?.reason)tasks.unshift({...base,kind:'source',why:check.reason});
  else if(check?.daily&&choice!==check.daily)tasks.unshift({...base,kind:'different',why:postDate(effectiveOn)+' 的安排和日报不同'});
  else if(!choice)tasks.push({...base,kind:'choice',why:'未选 '+postDate(effectiveOn)+' 的安排'});
 }
 const issue=meetingFinalizationIssue(draft,'post',[]);
 if(issue&&issue.target.kind!=='conclusion')tasks.push({kind:'base',key:issue.target.kind,label:'复盘资料',why:issue.message});
 return tasks;
}
export function reviewSummary(r:WeeklyReview){
 const {tasks,due,effectiveOn}=r;
 if(r.failed)return {status:'检查未完成',copy:'未能核对最新记录，推广安排保持原样。',action:'重新检查',tone:'warn'};
 if(!due)return {status:r.draft?'讨论草稿':'会前定稿',copy:postDate(effectiveOn)+' 05:00 '+(tasks.length?'检查，尚缺 '+tasks.length+' 项':'自动会后定稿'),action:'进入讨论',tone:'info'};
 if(r.busy)return {status:'等待保存',copy:'有人正在编辑，保存并退出后再检查。',action:'查看进度',tone:'info'};
 if(!tasks.length&&Date.parse(r.stamp)<weeklyCutoff(effectiveOn)&&Date.now()<weeklyCutoff(effectiveOn)+7200000)return {status:'等待自动定稿',copy:'已到检查时间，定稿后安排生效。',action:'查看进度',tone:'info'};
 if(!tasks.length)return {status:'待定稿',copy:'内容已补齐，可确认后完成定稿。',action:'完成定稿',tone:'info'};
 const conflict=tasks.some(t=>t.kind==='different'||t.kind==='source');
 return {status:conflict?'待核对':'待补充',copy:tasks.map(t=>t.label+(t.kind==='text'?'':' ')+t.why).join('　·　'),action:conflict?'去核对':'去补充',tone:conflict?'conflict':'warn'};
}
