import { resolve as resolvePath } from 'node:path';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {eq} from 'drizzle-orm';
import {startPostgresFixture} from './postgres.fixture';
import {admin,employee} from './auth.fixture';
import {prepareMonthlyArrangement} from './monthly-arrangement.fixture';
import {seedLinkPost} from './monthly-plan-links.fixture';
import {readScheduleComparison} from '../src/db/schedule-baseline';
import * as s from '../src/db/schema';
const dir=process.env.PLACEMENT_DIR??'.tools/test-artifacts/placement/api';await mkdir(dir,{recursive:true});
const clock=resolvePath(dir, 'clock.txt');await writeFile(clock,'2026-11-08T12:00:00+08:00');
const f=await startPostgresFixture({clockFile:clock,entry:process.env.PLACEMENT_ENTRY}),{db,baseURL}=f,checks:string[]=[];
async function login(actor:any){const response=await fetch(baseURL+'/api/auth/sign-in/username',{method:'POST',headers:{Origin:baseURL,'Content-Type':'application/json'},body:JSON.stringify(actor)});assert.equal(response.status,200);return response.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ');}
let boss='',staff='';
async function call(path:string,body?:any,cookie=boss,status=200){const r=await fetch(baseURL+path,{method:body===undefined?'GET':'POST',headers:{Cookie:cookie,Origin:baseURL,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});const value=await r.json();assert.equal(r.status,status,JSON.stringify({path,value}));return value;}
const row=async(id:string)=>(await db.select().from(s.operationsContentSchedule).where(eq(s.operationsContentSchedule.id,id)))[0];
async function preview(id:string,day:string,cookie=boss){return call('/api/operations-content/'+id+'/placement?date='+day,undefined,cookie);}
const input=(p:any,extra:any={})=>({action:'move',day:p.day,expectedPlanRevision:p.source.planRevision,fingerprint:p.fingerprint,requestKey:randomUUID(),...extra});
const save=(id:string,p:any,cookie=boss,status=200)=>call('/api/operations-content/'+id+'/placement',p,cookie,status);
try{
 boss=await login(admin);staff=await login(employee);const setup=await prepareMonthlyArrangement(db,baseURL,boss);
 const a=await seedLinkPost(db,'移动验收：TMUA 函数图像讲义','2026-11-09T10:00'),b=await seedLinkPost(db,'对换验收：TMUA 数列讲义','2026-11-10T16:30'),c=await seedLinkPost(db,'目标日另一篇：STEP 成功案例','2026-11-10T18:00',{subjectId:'step',categoryId:'success-story'});
 const contentsBefore=await db.select().from(s.operationsContent),versionsBefore=await db.select().from(s.operationsContentVersion);
 const p=await preview(a.schedule.id,'2026-11-12',staff),move=input(p);await save(a.schedule.id,move,staff);
 assert.equal((await row(a.schedule.id)).plannedPublishAt.toISOString(),'2026-11-12T02:00:00.000Z');
 const applied=await row(a.schedule.id);await save(a.schedule.id,move,staff);assert.deepEqual(await row(a.schedule.id),applied);
 await save(a.schedule.id,{...move,reason:'同键不同内容'},staff,422);
 const q=await preview(a.schedule.id,'2026-11-10');assert.equal(q.items.length,2);assert(q.items.some((v:any)=>v.id===c.schedule.id&&v.name.includes('STEP')));
 const target=q.items.find((v:any)=>v.id===b.schedule.id);await save(a.schedule.id,input(q,{action:'swap',targetScheduleId:b.schedule.id,targetPlanRevision:target.planRevision}),staff);
 assert.equal((await row(a.schedule.id)).plannedPublishAt.toISOString(),'2026-11-10T08:30:00.000Z');assert.equal((await row(b.schedule.id)).plannedPublishAt.toISOString(),'2026-11-12T02:00:00.000Z');
 assert.deepEqual(await db.select().from(s.operationsContent),contentsBefore);assert.deepEqual(await db.select().from(s.operationsContentVersion),versionsBefore);
 checks.push('员工空日移动保留时刻、重复请求幂等、同键不同内容拒绝；多帖对换完整时间，标题／资料／内容版本不变');
 const stale=await preview(a.schedule.id,'2026-11-15');await seedLinkPost(db,'预览之后新增的目标日帖子','2026-11-15T11:00');const before=await row(a.schedule.id);assert.equal((await save(a.schedule.id,input(stale),boss,409)).code,'PLACEMENT_CHANGED');assert.deepEqual(await row(a.schedule.id),before);
 const outdated=await preview(a.schedule.id,'2026-11-16');await db.update(s.operationsContentSchedule).set({planRevision:before.planRevision+1}).where(eq(s.operationsContentSchedule.id,a.schedule.id));assert.equal((await save(a.schedule.id,input(outdated),boss,409)).code,'STALE_WRITE');
 checks.push('目标日新增和源帖改期分别要求重核对，失败无写入');
 const past=await seedLinkPost(db,'8号原定上午、尚未登记','2026-11-08T09:00'),future=await seedLinkPost(db,'10号待对换：长标题讲义与解析','2026-11-10T14:00');
 const r=await preview(past.schedule.id,'2026-11-10'),t=r.items.find((v:any)=>v.id===future.schedule.id),swap=input(r,{action:'swap',targetScheduleId:future.schedule.id,targetPlanRevision:t.planRevision});
 const beforePair=[await row(past.schedule.id),await row(future.schedule.id)];
 await save(past.schedule.id,{...swap,returnTime:'25:30'},boss,422);
 assert.deepEqual([await row(past.schedule.id),await row(future.schedule.id)],beforePair);
 await save(past.schedule.id,swap,staff);
 assert.equal((await row(past.schedule.id)).plannedPublishAt.toISOString(),'2026-11-10T06:00:00.000Z');
 const swappedBack=await row(future.schedule.id);
 assert.equal(swappedBack.plannedPublishAt.toISOString(),'2026-11-08T01:00:00.000Z');
 assert.equal(swappedBack.actualPublishAt,null);
 checks.push('对换双方一次保存，允许换回已过的原时刻，格式无效时整批拒绝');

 const submitted=await seedLinkPost(db,'员工补改过去应发时间','2026-11-06T19:00');
 const applyPath=baseURL+'/api/operations-content/'+submitted.schedule.id+'/change-requests';
 const submittedResponse=await fetch(applyPath,{method:'POST',headers:{Cookie:staff,Origin:baseURL},
  body:new URLSearchParams({plannedPublishAt:'2026-11-07T18:00',expectedPlanRevision:'0',reason:'补排期回归验收'}),
 });
 assert.equal(submittedResponse.status,201,await submittedResponse.text());
 assert.equal((await row(submitted.schedule.id)).plannedPublishAt.toISOString(),'2026-11-07T10:00:00.000Z');

 const [employeeRow]=await db.select().from(s.authUser).where(eq(s.authUser.username,employee.username));
 const historical=await seedLinkPost(db,'历史待审改期','2026-11-09T11:00');
 const previousTarget=new Date('2026-11-07T18:30:00+08:00');
 const [application]=await db.insert(s.operationsScheduleChangeRequest).values({
  scheduleId:historical.schedule.id,planRevision:0,originalPlannedPublishAt:historical.schedule.plannedPublishAt,
  requestedPublishAt:previousTarget,reason:'历史改期申请验收',createdAt:new Date('2026-11-07T09:00:00+08:00'),
  requestedById:employeeRow.id,requestedByLabel:employee.username,
 }).returning();
 const decidePath=baseURL+'/api/operations-content/'+historical.schedule.id+'/change-requests/'+application.id;
 for(const [cookie,status] of [[staff,403],[boss,200]] as const){
  const decision=await fetch(decidePath,{method:'PATCH',headers:{Cookie:cookie,Origin:baseURL},
   body:new URLSearchParams({action:'approve'}),
  });
  assert.equal(decision.status,status,await decision.text());
 }
 assert.equal((await row(historical.schedule.id)).plannedPublishAt.toISOString(),previousTarget.toISOString());
 const [approved]=await db.select().from(s.operationsScheduleChangeRequest).where(eq(s.operationsScheduleChangeRequest.id,application.id));
 assert.equal(approved.status,'approved');
 checks.push('普通员工从改期申请入口可直接保存过去时间，旧待审记录仍由管理员批准并生效');
 const [plan]=await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.id,setup.planId));const item=plan.content.items[0];
 await db.insert(s.operationsMonthlyPlanAssignment).values({planId:plan.id,itemId:item.id,scheduleId:a.schedule.id,history:[]});
 const cross=await preview(a.schedule.id,'2026-11-20');assert(cross.reasonMessage);await save(a.schedule.id,input(cross),staff,422);await save(a.schedule.id,input(cross,{reason:'周会调整讲义准备时间'}),staff);
 const assignment=(await db.select().from(s.operationsMonthlyPlanAssignment).where(eq(s.operationsMonthlyPlanAssignment.scheduleId,a.schedule.id)))[0];assert.equal(assignment.itemId,item.id);
 const december=await seedLinkPost(db,'未确认预排期的12月遗留','2026-12-08T10:00');await call('/api/operations-content/'+december.schedule.id+'/placement?date=2026-12-10',undefined,boss,422);await call('/api/operations-content/'+a.schedule.id+'/placement?date=2026-12-10',undefined,boss,422);
 checks.push('跨原Week必须原因且保留计划名额；未确认预排期月份不能同月提前改动或移入');
 const conA=await seedLinkPost(db,'并发A','2026-11-21T10:00'),conB=await seedLinkPost(db,'并发B','2026-11-22T11:00'),conC=await seedLinkPost(db,'并发C','2026-11-23T12:00');
 const cp=await preview(conA.schedule.id,'2026-11-22'),cq=await preview(conC.schedule.id,'2026-11-22');
 const requests=[[conA,cp],[conC,cq]].map(([post,p]:any)=>fetch(baseURL+'/api/operations-content/'+post.schedule.id+'/placement',{method:'POST',headers:{Cookie:staff,Origin:baseURL,'Content-Type':'application/json'},body:JSON.stringify(input(p,{action:'swap',targetScheduleId:conB.schedule.id,targetPlanRevision:p.items[0].planRevision}))}));
 assert.deepEqual((await Promise.all(requests)).map(r=>r.status).sort(),[200,409]);
 assert.equal([await row(conA.schedule.id),await row(conC.schedule.id)].filter(v=>v.plannedPublishAt.toISOString()==='2026-11-22T03:00:00.000Z').length,1);
 checks.push('真正同时抢同一对换目标，仅一方整批成功');
 await db.insert(s.operationsAccountPermission).values({userId:employeeRow.id,operation:'schedule.reschedule',mode:'disabled'});
 await call('/api/operations-content/'+conA.schedule.id+'/placement?date=2026-11-25',undefined,staff,403);
 await db.delete(s.operationsAccountPermission).where(eq(s.operationsAccountPermission.userId,employeeRow.id));
 const arrangementPath='/api/monthly-plans/'+setup.planId+'/arrangement',arrangement=await call(arrangementPath);
 await call(arrangementPath,{action:'confirm',fingerprint:arrangement.fingerprint,requestId:randomUUID(),reason:'核对本月首轮排期'},staff,403);
 await call(arrangementPath,{action:'confirm',fingerprint:arrangement.fingerprint,requestId:randomUUID(),reason:'核对本月首轮排期'});
 const [sealed]=await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.id,setup.planId));const frozen=(await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,sealed.sealedVersionId!)))[0];
 assert.equal(frozen.pdfStatus,'ready');
 const sealedPreview=await preview(a.schedule.id,'2026-11-26');await save(a.schedule.id,input(sealedPreview),staff,422);await save(a.schedule.id,input(sealedPreview,{reason:'封存后根据完成进度移期'}),staff);
 assert.deepEqual((await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.id,setup.planId)))[0],sealed);assert.deepEqual((await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,frozen.id)))[0],frozen);
 const old=await seedLinkPost(db,'7号之前的复盘事实','2026-11-06T10:00');
 const backdated=await seedLinkPost(db,'8号补排入复盘区间','2026-11-27T11:00');
 const now=new Date('2026-11-08T04:00:00Z');
 const pastBefore=await readScheduleComparison(db,'2026-11-01','2026-11-07',now);
 const oldPreview=await preview(old.schedule.id,'2026-11-27');await save(old.schedule.id,input(oldPreview,{reason:'8号会议调整后续执行'}));
 const backdatedPreview=await preview(backdated.schedule.id,'2026-11-07');
 await save(backdated.schedule.id,input(backdatedPreview,{reason:'8号会议后补排7号'}),staff);
 const pastAfter=await readScheduleComparison(db,'2026-11-01','2026-11-07',now);
 assert.deepEqual(pastAfter,pastBefore);
 const current=await readScheduleComparison(db,'2026-11-01','2026-11-07',now,'current');
 assert(current.rows.some(row=>row.id===backdated.schedule.id&&row.missing));
 checks.push('账号禁用改期不放行；月会仅管理员封存；封存后原因必填，V0／会议版本保持，8号调整不改写1—7号截止对照');
 await writeFile(dir+'/checks.json',JSON.stringify({checks,isolatedPostgres:true},null,2));for(const check of checks)console.log('PASS '+check);
}finally{await f.stop();}
