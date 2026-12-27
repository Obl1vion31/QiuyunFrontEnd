import type {APIRoute} from 'astro';
import {and,eq,lt,like} from 'drizzle-orm';
import {z} from 'zod';
import {getDb} from '../../../../db/client';
import {businessEditLease as leases} from '../../../../db/schema';
import {lockWriteResources} from '../../../../db/collaboration';
import {pendingWeekly} from '../../../../db/weekly-post-review';
import {weeklyCutoff} from '../../../../db/weekly-post';
export const prerender=false;
// 每个标签页独立报到，只影响自动定稿，不启用全站多人协作或阻止人工保存。
export const POST:APIRoute=async({params,locals,request,url})=>{
 if(!locals.session||!locals.user||request.headers.get('origin')!==url.origin)return new Response(null,{status:403});
 const data=z.object({tab:z.uuid(),active:z.boolean(),stamp:z.string()}).safeParse(await request.json().catch(()=>null));
 if(!data.success||!z.uuid().safeParse(params.id).success)return new Response(null,{status:400});
 const {tab,active,stamp}=data.data,id=params.id!,resource='weekly-post:'+id+':'+tab;
 const sessionId=locals.session.id,userId=locals.user.id;
 const ok=await getDb().transaction(async tx=>{
  await lockWriteResources(tx,['meeting:'+id]);
  if(!active){
   await tx.delete(leases).where(and(eq(leases.resource,resource),eq(leases.sessionId,sessionId)));
   return true;
  }
  const now=new Date(),[pending]=await pendingWeekly(tx,now,id);
  if(!pending||pending.updatedAt.toISOString()!==stamp||now.getTime()<weeklyCutoff(pending.effectiveOn)-300000)return false;
  const expiresAt=new Date(now.getTime()+90000);
  await tx.delete(leases).where(and(like(leases.resource,'weekly-post:%'),lt(leases.expiresAt,now)));
  await tx.insert(leases).values({resource,token:tab,userId,sessionId,tabId:tab,expiresAt}).onConflictDoUpdate({target:leases.resource,set:{expiresAt},setWhere:eq(leases.sessionId,sessionId)});
  return true;
 });
 return new Response(null,{status:ok?204:409});
};
