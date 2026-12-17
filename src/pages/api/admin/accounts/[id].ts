import {validationMessage} from '../../../../db/validation-messages';
import {StaleWriteError} from '../../../../db/schedule-workflow';
import type {APIRoute} from 'astro';
import {and,eq,sql} from 'drizzle-orm';
import {z} from 'zod';
import {accountIdentifier,accountName,accountConflict} from '../../../../auth/identifiers';
import {hashPassword} from 'better-auth/crypto';
import {getDb} from '../../../../db/client';
import {authUser,authSession,authAccount,accountManagementAudit,organizationPerson} from '../../../../db/schema';
import {canOpenOverview} from '../../../../auth/overview';
import {WorkflowError} from '../../../../db/schedule-workflow';
import {workflowErrorResponse} from '../../../../db/workflow-api';
export const prerender=false;
const inputSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('rename'),name:accountName}),
 z.object({action:z.literal('updateUsername'),username:accountIdentifier}),
 z.object({action:z.literal('status'),enabled:z.boolean()}),
 z.object({action:z.literal('resetPassword'),password:z.string().min(6).max(128)}),
 z.object({action:z.literal('revokeSessions')}),
]).and(z.object({expectedUpdatedAt:z.iso.datetime()}));
export const PATCH:APIRoute=async({request,url,params,locals})=>{
 try{
  if(!canOpenOverview(locals.user))throw new WorkflowError('仅总管理员可管理账号。',403);
  if(request.headers.get('origin')!==url.origin)throw new WorkflowError('拒绝跨站操作。',403);
  const input=inputSchema.parse(await request.json());
  const password=input.action==='resetPassword'?await hashPassword(input.password):undefined;
  const updatedAt=new Date();
  await getDb().transaction(async tx=>{
   // 账号启停和最后管理员检查在同一把锁内，避免两人同时停用各自看到的“其他管理员”。
   await tx.execute(sql`select pg_advisory_xact_lock(719301)`);
   const [target]=await tx.select().from(authUser).where(eq(authUser.id,params.id!)).for('update');
   if(!target)throw new WorkflowError('没有找到这个账号。',404);
   if(target.updatedAt.toISOString()!==input.expectedUpdatedAt)throw new StaleWriteError('账号已被更新，请重新打开核对。输入已保留。');
   if(input.action==='status'){
    if(canOpenOverview(target) && !input.enabled) throw new WorkflowError('请保留两位总管理员的访问资格。',422);
    const [person]=await tx.select().from(organizationPerson).where(eq(organizationPerson.userId,target.id));
    if(input.enabled && person && !person.active) throw new WorkflowError('请先在人员名册恢复在职状态。',422);
   }
   if(input.action==='status'&&!input.enabled){
    if(target.id===locals.user!.id)throw new WorkflowError('不能停用当前登录账号。',422);
    const admins=await tx.select({id:authUser.id}).from(authUser).where(and(eq(authUser.role,'admin'),eq(authUser.enabled,true)));
    if(target.role==='admin'&&admins.length<=1)throw new WorkflowError('至少需要保留一个有效管理员。',422);
   }
   if(input.action==='rename')await tx.update(organizationPerson).set({name:input.name,revision:sql`revision + 1`}).where(eq(organizationPerson.userId,target.id));
   if(input.action==='rename')await tx.update(authUser).set({name:input.name,updatedAt:new Date()}).where(eq(authUser.id,target.id));
   if(input.action==='updateUsername')await tx.update(authUser).set({username:input.username,displayUsername:input.username,updatedAt}).where(eq(authUser.id,target.id));
   if(input.action==='status')await tx.update(authUser).set({enabled:input.enabled,updatedAt:new Date()}).where(eq(authUser.id,target.id));
   if(password)await tx.update(authAccount).set({password,updatedAt:new Date()}).where(and(eq(authAccount.userId,target.id),eq(authAccount.providerId,'credential')));
   if(input.action==='revokeSessions'||input.action==='resetPassword'||input.action==='status'&&!input.enabled)await tx.delete(authSession).where(eq(authSession.userId,target.id));
   await tx.update(authUser).set({updatedAt}).where(eq(authUser.id,target.id));
   await tx.insert(accountManagementAudit).values({actorId:locals.user!.id,targetId:target.id,action:input.action==='status'?(input.enabled?'enable':'disable'):input.action});
  });
  return Response.json({ok:true,updatedAt:updatedAt.toISOString(),...(input.action==='updateUsername'?{username:input.username}:{}),signedOut:locals.user!.id===params.id&&(input.action==='resetPassword'||input.action==='revokeSessions')});
 }catch(error){if(error instanceof z.ZodError)return Response.json({message:validationMessage(error.issues[0])},{status:422});return workflowErrorResponse(accountConflict(error)??error);}
};
