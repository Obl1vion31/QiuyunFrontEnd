import { resolve as resolvePath } from 'node:path';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {and,eq} from 'drizzle-orm';
import {startPostgresFixture} from './postgres.fixture';
import {seedPrivateSources,seedFrozenPrivateMeeting} from './private-sources.fixture';
import {admin} from './auth.fixture';
import {settleBusinessUI} from './business-confirm.helper';
import * as s from '../src/db/schema';
const dir=process.env.PRIVATE_SOURCE_EVIDENCE_DIR??'.tools/test-artifacts/private-sources-final';await mkdir(dir+'/screenshots',{recursive:true});
const clock=resolvePath(dir, 'edge-clock.txt');await writeFile(clock,'2026-11-06T12:00:00+08:00');
const f=await startPostgresFixture({clockFile:clock,entry:process.env.PRIVATE_SOURCE_ENTRY}),{db,baseURL}=f;let browser:any;const checks:string[]=[],images:any[]=[];
try{
 await seedPrivateSources(db);const {chromium}=await import('./playwright.mjs');browser=await chromium.launch({headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});assert.equal((await context.request.post(baseURL+'/api/auth/sign-in/username',{headers:{Origin:baseURL},data:admin})).status(),200);
 const page=await context.newPage(),month='2025-01',data={schemaVersion:2,promotion:[{subjectId:'tmua',demand:'course',added:2,consulted:1,converted:1}],nonPromotion:[],note:''};
 assert.equal((await context.request.patch(baseURL+'/api/monthly-private-data',{headers:{Origin:baseURL},data:{month,expectedRevision:-1,data}})).status(),200);
 async function read(selectedMonth=month){return (await context.request.get(baseURL+'/api/monthly-operations?month='+selectedMonth)).json();}
 async function shot(name:string){await page.goto(baseURL+'/business/monthly-operations?month='+month);await page.waitForFunction(()=>{const n=document.querySelector('[data-monthly-operations]');return n&&!n.closest('astro-island')?.hasAttribute('ssr');});await settleBusinessUI(page);await page.evaluate(()=>scrollTo(0,0));const crop=await page.locator('[data-private-panel]').boundingBox();await page.screenshot({path:dir+'/screenshots/'+name+'-full.png',fullPage:true});images.push({name,crop});}
 let value=await read();assert.equal(value.privateData.totalSpend,null);assert.deepEqual(value.privateData.totalCosts,{added:null,consulted:null,converted:null});assert.equal(value.privateData.subjects[0].demands[0].spend,null);await shot('monthly-unrecorded-private-1440');await page.getByRole('button',{name:'录入／更正',exact:true}).click();await settleBusinessUI(page);assert.equal(await page.locator('.ps-input-row small').first().innerText(),'消耗 —');await page.screenshot({path:dir+'/screenshots/editor-unrecorded-1440.png'});await page.locator('#monthly-private-sheet').getByRole('button',{name:'关闭',exact:true}).click();checks.push('有来源人数但无消耗记录时，汇总、用途及只读录入均保留未知');
 const at=new Date('2025-01-03T10:00:00+08:00'),[content]=await db.insert(s.operationsContent).values({operationType:'promotion_only'}).returning();
 const [version]=await db.insert(s.operationsContentVersion).values({contentId:content.id,contentName:'真实零消耗边界样本',versionNumber:0,workType:'new',subjectId:'tmua',categoryId:'small-class-or-tutoring'}).returning();
 const [schedule]=await db.insert(s.operationsContentSchedule).values({contentVersionId:version.id,plannedPublishAt:at,actualPublishAt:at,isPromoted:true,promotionStatus:'ended',completionStatus:'on_time'}).returning();
 const [campaign]=await db.insert(s.operationsPromotionCampaign).values({scheduleId:schedule.id,startedOn:'2025-01-03',dailyReviewEnabledOn:'2025-01-03',initialStage:'scaling',currentStage:null,currentStatus:'ended',endedOn:'2025-01-03'}).returning();
 await db.insert(s.operationsPromotionStage).values({campaignId:campaign.id,stageType:'scaling',startedOn:'2025-01-03',endedOn:'2025-01-03'});
 await db.insert(s.operationsPromotionDailyMetric).values({campaignId:campaign.id,metricDate:'2025-01-03',dailyStatus:'active',stageTypeSnapshot:'scaling',actualStatusSnapshot:'scaling',sourceStageStartedOn:'2025-01-03',spend:'0.00',platformOpenCount:0,actualOpenCount:0,platformLeadCount:0,actualLeadCount:0,reviewDecision:'ended'});
 value=await read();assert.equal(value.privateData.totalSpend,0);assert.deepEqual(value.privateData.totalCosts,{added:0,consulted:0,converted:0});await shot('monthly-zero-spend-private-1440');checks.push('实际登记0元且人数为正时，三项成本均为0');

 const reportMonth='2026-10';
 const {meeting,plan,version:sealedVersion,snapshot}=await seedFrozenPrivateMeeting(db,reportMonth,'10月例会 · 推广费用核对');
 const [mockExam]=await db.select({id:s.operationsContentVersion.id}).from(s.operationsContentVersion)
  .innerJoin(s.operationsContentSchedule,eq(s.operationsContentSchedule.contentVersionId,s.operationsContentVersion.id))
  .where(and(eq(s.operationsContentVersion.categoryId,'mock-exam'),eq(s.operationsContentSchedule.actualPublishAt,new Date('2026-10-09T10:00:00+08:00'))));
 assert.ok(mockExam);
 await db.update(s.operationsContentVersion).set({categoryId:'exam-information'}).where(eq(s.operationsContentVersion.id,mockExam.id));
 value=await read(reportMonth);
 assert.equal(value.privateData.unmapped,1200);
 assert.equal(value.privateData.totalSpend,26700);
 assert.deepEqual(value.privateData.data.total,{added:36,consulted:17,converted:6});
 assert.deepEqual(value.privateData.totalCosts,{added:741.67,consulted:1570.59,converted:4450});
 assert.equal(value.core.costHistory.at(-1).converted,4450);
 checks.push('待归类消耗计入全站分子，三项按各自已登记人数计算');

 const expectedCosts=[
  ['私域增加成本','¥741.67'],
  ['课程意向成本','¥1,570.59'],
  ['成交成本','¥4,450.00'],
 ];
 async function checkCosts(results:ReturnType<typeof page.locator>){
  for(const [label,amount] of expectedCosts)assert.equal(await results.locator(`[data-cost-metric="${label}"] .mc-value`).innerText(),amount);
 }
 const results=page.locator('[data-monthly-cost-results]');
 const monthlyURL=baseURL+'/business/monthly-operations?month='+reportMonth;
 const meetingURL=baseURL+'/business/meeting-review?meeting='+meeting.id;
 await page.goto(monthlyURL);
 await checkCosts(results);
 const privatePanel=page.locator('[data-private-panel]');
 await privatePanel.scrollIntoViewIfNeeded();
 await settleBusinessUI(page);
 await privatePanel.screenshot({path:dir+'/screenshots/monthly-unmapped-1440.png'});

 await db.update(s.operationsMonthlyPlan).set({sealedVersionId:null,arrangementStatus:'editing'}).where(eq(s.operationsMonthlyPlan.id,plan.id));
 await page.goto(meetingURL);
 await checkCosts(results);
 const latestPoint=results.locator('[data-monthly-cost-trend="converted"] button').last();
 assert.match(await latestPoint.getAttribute('aria-label')??'',/2026-10.*¥4,450\.00/);
 await settleBusinessUI(page);
 await page.locator('.monthly-core').screenshot({path:dir+'/screenshots/meeting-unmapped-1440.png'});

 await page.getByRole('button',{name:'历史月份',exact:true}).click();
 const history=page.locator('#monthly-history-sheet');
 await history.locator('input[type="month"]').fill(reportMonth);
 await history.locator('.mc-value').filter({hasText:'¥741.67'}).waitFor();
 await checkCosts(history);
 await settleBusinessUI(page);
 await page.screenshot({path:dir+'/screenshots/history-unmapped-1440.png'});
 checks.push('月度运营、未封存月会、走势末点和实时历史显示同一组成本');

 await db.update(s.operationsMonthlyPlan).set({sealedVersionId:sealedVersion.id,arrangementStatus:'confirmed'}).where(eq(s.operationsMonthlyPlan.id,plan.id));
 await page.goto(meetingURL);
 assert.equal(await page.getByText('¥1,200.00 待归类',{exact:true}).count(),0);
 const [stored]=await db.select({snapshot:s.operationsReviewMeetingVersion.snapshot}).from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,sealedVersion.id));
 assert.deepEqual(stored.snapshot,snapshot);
 checks.push('当前统计重算后，已封存月会仍读原费用归属与快照');

 await page.setViewportSize({width:390,height:844});
 await page.goto(monthlyURL);
 await checkCosts(results);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await results.scrollIntoViewIfNeeded();
 await settleBusinessUI(page);
 await results.screenshot({path:dir+'/screenshots/monthly-unmapped-390.png'});
 await writeFile(dir+'/missing-spend.json',JSON.stringify({checks,images},null,2));await context.close();console.log('MISSING_SPEND_OK '+checks.length);
}finally{await browser?.close();await f.stop();}
