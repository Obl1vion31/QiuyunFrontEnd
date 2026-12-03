import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {eq} from 'drizzle-orm';
import {startFixture,admin,employee} from './auth.fixture';
import {settleBusinessUI} from './business-confirm.helper';
import * as s from '../src/db/schema';
import type {ScheduleBaseline} from '../src/db/schedule-baseline';

const dir=process.env.PARTIAL_MONTH_DIR??'.tools/test-artifacts/schedule-partial-month';
await mkdir(dir,{recursive:true});
const clock=resolve(dir,'clock.txt');await writeFile(clock,'2026-12-03T20:00:00+08:00');
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const f=await startFixture({clockFile:clock,entry:process.env.PARTIAL_MONTH_ENTRY}),{db,baseURL:base}=f;
let browser:any,context:any,staff:any,page:any;const errors:string[]=[],checks:string[]=[];
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});staff=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});
 for(const [c,who]of [[context,admin],[staff,employee]])assert.equal((await c.request.post(base+'/api/auth/sign-in/username',{headers:{Origin:base},data:who})).status(),200);
 const cookie=(await context.cookies()).map((c:any)=>c.name+'='+c.value).join('; ');
 async function request(path:string,input?:any,method='GET'){
  const response=await fetch(base+path,{method,headers:{Cookie:cookie,Origin:base,...(input instanceof FormData?{}:{'Content-Type':'application/json'})},...(input?{body:input instanceof FormData?input:JSON.stringify(input)}:{})});
  const value=await response.json();assert(response.ok,JSON.stringify(value));return value;
 }
 async function post(name:string,date:string,actual=true){
  const [content]=await db.insert(s.operationsContent).values({operationType:'promotion_only'}).returning();
  const [version]=await db.insert(s.operationsContentVersion).values({contentId:content.id,contentName:name,versionNumber:0,workType:'new',subjectId:'tmua',categoryId:'temporary'}).returning();
  const [schedule]=await db.insert(s.operationsContentSchedule).values({contentVersionId:version.id,isPromoted:true,promotionStatus:'pending',completionStatus:actual?'on_time':'unpublished',plannedPublishAt:new Date(date),actualPublishAt:actual?new Date(date):null,createdAt:new Date('2026-11-01T08:00:00+08:00')}).returning();
  return {id:schedule.id,name,plannedAt:schedule.plannedPublishAt.toISOString(),versionId:version.id,versionNumber:0};
 }
 async function baseline(month:string,items:ScheduleBaseline['items']){
  const sealedAt=month+'-01T08:00:00+08:00';
  const [meeting]=await db.insert(s.operationsReviewMeeting).values({meetingType:'monthly',name:'隔离月计划 '+month,periodStart:month+'-01',periodEnd:month+'-01',meetingAt:new Date(sealedAt),status:'completed',createdByLabel:'fixture'}).returning();
  const [version]=await db.insert(s.operationsReviewMeetingVersion).values({meetingId:meeting.id,versionNumber:0,finalizedByLabel:'fixture',changeSummary:'隔离月排期V0',snapshot:{schemaVersion:4,finalizationStage:'post',arrangementSealed:true,generated:{scheduleBaseline:{schemaVersion:1,month,sealedAt:new Date(sealedAt).toISOString(),items}}}}).returning();
  await db.insert(s.operationsMonthlyPlan).values({meetingId:meeting.id,month,content:{groups:[],items:[]},additions:[],firstFinalizedAt:new Date(sealedAt),lockedAt:new Date(sealedAt),sourceVersionId:version.id,sealedVersionId:version.id,arrangementStatus:'confirmed'});
 }
 async function create(name:string){
  const data=new FormData();for(const[k,v]of Object.entries({meetingType:'weekly',meetingAt:'2026-12-03T20:00',periodStart:'2026-11-23',periodEnd:'2026-12-02',name}))data.set(k,v);
  return(await request('/api/meeting-reviews',data,'POST')).id as string;
 }
 async function current(id:string){return(await db.select().from(s.operationsReviewMeeting).where(eq(s.operationsReviewMeeting.id,id)))[0];}
 async function write(id:string,draft:any,finalize=false){
  const [active]=await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.meetingId,id));
  return request('/api/meeting-reviews/'+id,{action:finalize?'finalize_version_draft':'save_version_draft',...(finalize?{stage:'pre'}:{}),draftVersionId:active.id,expectedUpdatedAt:(await current(id)).updatedAt.toISOString(),draft},'PATCH');
 }
 const a=await post('隔离样例 · 十一月按计划发布','2026-11-23T10:00:00+08:00'),b=await post('隔离样例 · 十一月取消','2026-11-24T10:00:00+08:00',false),c=await post('隔离样例 · 十一月新增待发','2026-11-25T10:00:00+08:00',false),moved=await post('隔离样例 · 月末移到十二月','2026-11-30T10:00:00+08:00'),d=await post('隔离样例 · 十二月实发','2026-12-02T10:00:00+08:00');
 await db.update(s.operationsContentSchedule).set({cancelledAt:new Date('2026-11-28T10:00:00+08:00')}).where(eq(s.operationsContentSchedule.id,b.id));
 const movedTo='2026-12-01T10:00:00+08:00';await db.update(s.operationsContentSchedule).set({plannedPublishAt:new Date(movedTo),actualPublishAt:new Date(movedTo),executionHistory:[{at:'2026-12-01T01:00:00Z',actor:'fixture',reason:'月末调整到下月初',before:{...moved},after:{...moved,plannedAt:new Date(movedTo).toISOString()}}]}).where(eq(s.operationsContentSchedule.id,moved.id));
 await baseline('2026-11',[a,b,moved]);
 const id=await create('隔离样例 · 十一月有计划，十二月暂缺');
 let material=(await request('/api/meeting-reviews/'+id+'/material')).material;
 assert.deepEqual(material.scheduleComparison.monthComparisons.map((p:any)=>[p.month,p.original,p.current,p.published]),[['2026-11',3,2,1],['2026-12',null,2,2]]);
 assert(material.scheduleComparison.monthComparisons[0].rows.find((r:any)=>r.id===c.id).flags.includes('新增'));
 const draft={...(await current(id)).draftSnapshot,workflowVersion:7,candidatesConfirmed:true,coreConclusion:'十一月按原计划核对，十二月只核对当前安排与实发。',nextAction:'继续补齐十二月原计划。'};
 await write(id,draft);
 page=await context.newPage();page.on('pageerror',(e:Error)=>errors.push(e.message));
 async function open(p=page){await p.goto(base+'/business/meeting-review?meeting='+id);await p.locator('[data-schedule-comparison]').waitFor();await settleBusinessUI(p);}
 async function shot(name:string,p=page){await p.locator('[data-schedule-comparison]').scrollIntoViewIfNeeded();await settleBusinessUI(p);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' page overflow');await p.screenshot({path:dir+'/'+name+'.png'});}
 await open();const block=page.locator('[data-schedule-comparison]');
 assert.match(await block.locator('[data-comparison-month="2026-11"]').innerText(),/V0原应发\s+3\s+篇/);
 assert.match(await block.locator('[data-comparison-month="2026-12"]').innerText(),/该月原排期尚未确定，暂不能对照/);
 assert.equal(await block.getByRole('group',{name:'分月排期对照',exact:true}).count(),1);
 assert.match(await block.locator('.plan-comparison-overview').innerText(),/当前应发\s+4\s+篇.*区间实发\s+3\s+篇/s);
 await shot('partial-collapsed-1440');
 await block.locator('.plan-comparison-details>summary').click();
 assert.equal(await block.locator('.plan-comparison-period-details').count(),2);
 assert.match(await block.locator('.plan-comparison-period-details').nth(0).innerText(),/移出本期/);
 await shot('partial-expanded-1440');
 await page.setViewportSize({width:1024,height:1000});await shot('partial-expanded-1024');
 await block.locator('.plan-comparison-details>summary').click();await shot('partial-collapsed-1024');
 const employeePage=await staff.newPage();employeePage.on('pageerror',(e:Error)=>errors.push(e.message));await open(employeePage);await shot('employee-partial-1440',employeePage);
 await employeePage.setViewportSize({width:390,height:844});await shot('limited-390',employeePage);
 checks.push('实际跨月创建与草稿：11月3篇原计划对照、12月单独缺计划说明；全段应发4篇／实发3篇去重，双月明细及1440／1024、员工和有限390通过');
 await write(id,(await current(id)).draftSnapshot,true);
 const [frozen]=await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.meetingId,id));
 const snapshot:any=frozen.snapshot,original=JSON.stringify(snapshot);
 assert.equal(snapshot.generated.scheduleComparison.monthComparisons[0].original,3);
 const pdfSnapshot=structuredClone(snapshot);pdfSnapshot.finalizationStage='post';pdfSnapshot.draft.finalizationStage='post';
 const [pdfVersion]=await db.insert(s.operationsReviewMeetingVersion).values({meetingId:id,versionNumber:1,snapshot:pdfSnapshot,finalizedByLabel:'fixture',changeSummary:'隔离PDF布局核对'}).returning();
 const pdf=await request('/api/meeting-versions/'+pdfVersion.id+'/pdf',{},'POST');assert.equal(pdf.status,'ready',f.logs().slice(-1800));
 const [attachment]=await db.select().from(s.operationsMeetingAttachment).where(eq(s.operationsMeetingAttachment.meetingVersionId,pdfVersion.id));
 await writeFile(dir+'/partial-month.pdf',Buffer.from(attachment.base64,'base64'));
 await baseline('2026-12',[{...moved,plannedAt:new Date(movedTo).toISOString()},d]);
 await page.setViewportSize({width:1440,height:1000});await open();assert.equal(await block.locator('[data-comparison-month]').count(),2);await shot('frozen-partial-1440');
 assert.equal(JSON.stringify((await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,frozen.id)))[0].snapshot),original);
 const completeId=await create('隔离样例 · 两月原计划完整');material=(await request('/api/meeting-reviews/'+completeId+'/material')).material;
 assert.equal(material.scheduleComparison.original,4);assert.equal(material.scheduleComparison.monthComparisons,undefined);
 const legacy=structuredClone(snapshot);delete legacy.generated.scheduleComparison.monthComparisons;
 const [oldMeeting]=await db.insert(s.operationsReviewMeeting).values({meetingType:'weekly',name:'隔离样例 · 旧冻结对照保持',periodStart:'2026-11-23',periodEnd:'2026-12-02',meetingAt:new Date('2026-12-03T19:00:00+08:00'),status:'completed',draftSnapshot:legacy.draft,createdByLabel:'fixture'}).returning();
 legacy.meeting.id=oldMeeting.id;legacy.meeting.name=oldMeeting.name;
 await db.insert(s.operationsReviewMeetingVersion).values({meetingId:oldMeeting.id,versionNumber:0,snapshot:legacy,finalizedByLabel:'fixture',changeSummary:'隔离旧冻结版本'});
 await page.goto(base+'/business/meeting-review?meeting='+oldMeeting.id);await page.locator('[data-schedule-comparison]').waitFor();assert.equal(await block.locator('[data-comparison-month]').count(),0);assert.match(await block.innerText(),/V0原应发\s+—/);await shot('legacy-frozen-1440');
 await page.goto(base+'/business/monthly-operations?month=2026-11');await page.locator('[data-schedule-comparison]').waitFor();assert.equal(await block.locator('[data-comparison-month]').count(),0);assert.match(await block.innerText(),/V0原计划\s+3/);await shot('monthly-single-1440');
 checks.push('实际会前定稿冻结分月结果；后来补齐12月计划不改已冻结材料，新会议读到完整原计划；旧快照和单月月度接入保持，真实PDF生成成功');
 assert.deepEqual(errors,[]);await writeFile(dir+'/result.json',JSON.stringify({passed:true,checks,errors,productionWrites:false},null,2));console.log(checks.join('\n'));
}catch(error){if(page)await page.screenshot({path:dir+'/failure.png',fullPage:true});console.error(f.logs().slice(-3000));throw error;}
finally{if(staff)await staff.close();if(context)await context.close();if(browser)await browser.close();await f.stop();}
