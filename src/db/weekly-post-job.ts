import type {Database} from './client';
import {pendingWeekly} from './weekly-post-review';
import {weeklyCutoff} from './weekly-post';
import {discussionFromDraft} from './meeting-discussion-values';
import {reviseMeetingVersion} from './meeting-version-workflow';
import {ensureMeetingPdf} from './meeting-pdf';
import {shanghaiDateKey} from './promotion-rules.mjs';
import {WorkflowError} from './schedule-workflow';

export async function finalizeDueWeekly(db:Database,now=new Date(),print=ensureMeetingPdf){
 const actor='系统自动定稿',result={finalized:0,skipped:0,errors:0,pdfFailed:0};
 const rows=await pendingWeekly(db,now,undefined,true);
 for(const row of rows){
  const cutoff=weeklyCutoff(row.effectiveOn);
  if(row.effectiveOn!==shanghaiDateKey(now)||now.getTime()<cutoff||row.updatedAt.getTime()>=cutoff){result.skipped++;continue;}
  try{
   const discussion=discussionFromDraft(row.snapshot.draft);
   const cards=row.snapshot.generated.promotions??[];
   discussion.promotionInputs=Object.fromEntries(Object.entries(discussion.promotionInputs).filter(([key])=>cards.some((c:any)=>c.key===key)));
   discussion.promotionDecisions=Object.fromEntries(Object.entries(discussion.promotionDecisions).filter(([id])=>cards.some((c:any)=>c.campaignId===id&&!c.testCycleEndedOn)));
   const saved=await reviseMeetingVersion(db,row.id,{sourceVersionId:row.sourceId,draftVersionId:row.draftId??undefined,
    action:'finalize_version_draft',stage:'post',expectedUpdatedAt:row.updatedAt.toISOString(),discussion},actor,undefined,true);
   result.finalized++;
   try{if((await print(db,saved.versionId,actor)).status==='failed')result.pdfFailed++;}catch{result.pdfFailed++;}
  }catch(error){
   if(error instanceof WorkflowError)result.skipped++;
   else result.errors++;
  }
 }
 return result;
}
