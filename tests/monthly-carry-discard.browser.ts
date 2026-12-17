import { resolve as resolvePath } from 'node:path';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {eq,inArray} from 'drizzle-orm';
import {admin} from './auth.fixture';
import {respondToBusinessConfirm,settleBusinessUI} from './business-confirm.helper';
import {prepareMonthlyArrangement} from './monthly-arrangement.fixture';
import {startPostgresFixture} from './postgres.fixture';
import {monthlyPlanDraftSchema} from '../src/db/monthly-plans';
import type {PlanContent} from '../src/db/monthly-plan-types';
import * as s from '../src/db/schema';

const dir=process.env.CARRY_DISCARD_DIR??'.tools/test-artifacts/monthly-carry-discard';
await mkdir(dir,{recursive:true});
const clockFile=resolvePath(dir, 'clock.txt');
await writeFile(clockFile,'2026-12-06T12:00:00+08:00');
const fixture=await startPostgresFixture({clockFile,entry:'tests/vercel-server.fixture.mjs'});
const {db,baseURL}=fixture;
let browser:any;

try{
 const content:PlanContent={groups:[],items:[]};
 const names=['面试课遗留案例甲','面试课遗留案例乙','面试课已分周案例'];
 for(const [index,name] of names.entries()){
  const [post]=await db.insert(s.operationsContent).values({operationType:'non_promotion_standard'}).returning();
  const [version]=await db.insert(s.operationsContentVersion).values({
   contentId:post.id,contentName:name,versionNumber:0,workType:'new',subjectId:'interview',categoryId:'success-story',
  }).returning();
  const [schedule]=await db.insert(s.operationsContentSchedule).values({
   contentVersionId:version.id,plannedPublishAt:new Date(`2026-11-${25+index}T15:00:00+08:00`),completionStatus:'pending',
  }).returning();
  const groupId='carry:'+randomUUID();
  content.groups.push({id:groupId,name,subjectId:'interview',categoryId:'success-story',annualPlanId:null,annualVersion:null,quantity:1,note:'',reason:'上月未登记，纳入本月计划'});
  content.items.push({id:randomUUID(),groupId,kind:'carry',week:index===2?2:null,scheduleId:schedule.id});
 }
 const scheduleIds=content.items.map(item=>item.scheduleId!);
 const originalDates=await db.select().from(s.operationsContentSchedule).where(inArray(s.operationsContentSchedule.id,scheduleIds));
 const {chromium}=await import('./playwright.mjs');
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});
 assert.equal((await context.request.post(baseURL+'/api/auth/sign-in/username',{headers:{Origin:baseURL},data:admin})).status(),200);
 const cookie=(await context.cookies()).map(({name,value}:{name:string;value:string})=>name+'='+value).join('; ');
 const {meetingId,planId}=await prepareMonthlyArrangement(db,baseURL,cookie,{month:'2026-12',stage:'pre',content});
 const url=baseURL+'/business/meeting-review?meeting='+meetingId;
 const page=await context.newPage(),errors:string[]=[];
 page.on('pageerror',(e:Error)=>errors.push(e.message));
 const editor=page.locator('[data-monthly-plan-editor]');
 const pool=editor.getByRole('complementary',{name:'待分配来源'});
 const bin=pool.locator('[data-carry-bin]');
 const trigger=bin.getByRole('button',{name:'回收站',exact:true});
 const row=(index:number)=>pool.locator('[data-plan-source="'+scheduleIds[index]+'"]');
 const info=(index:number)=>row(index).getByRole('button',{name:'查看'+names[index]+'遗留资料',exact:true});
 const discard=()=>page.locator('[data-popover-panel]:popover-open').getByRole('button',{name:'放弃本月安排',exact:true});
 async function openEditor(){
  await page.goto(url);
  await page.getByRole('radio',{name:'编辑模式',exact:true}).check();
  await trigger.waitFor();
  await trigger.scrollIntoViewIfNeeded();
  await settleBusinessUI(page);
 }
 async function shot(name:string){
  await settleBusinessUI(page);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:dir+'/'+name+'.png'});
 }
 async function savedDraft(){
  const [row]=await db.select().from(s.operationsReviewMeeting).where(eq(s.operationsReviewMeeting.id,meetingId));
  return monthlyPlanDraftSchema.parse(row.draftSnapshot.monthlyPlan);
 }

 await openEditor();
 await pool.getByText('剩余 2 篇',{exact:true}).waitFor();
 await info(2).click();
 assert.equal(await discard().count(),0);
 await page.keyboard.press('Escape');
 const assigned=editor.locator('[data-week="2"] [data-plan-item="'+content.items[2].id+'"]');
 await assigned.dragTo(bin);
 assert(await assigned.isVisible());
 await pool.getByText('剩余 2 篇',{exact:true}).waitFor();

 await info(0).focus();
 await page.keyboard.press('Enter');
 await discard().waitFor();
 await shot('info-action-1440');
 await discard().click();
 await pool.getByText('剩余 1 篇',{exact:true}).waitFor();
 assert.equal(await row(0).count(),0);
 await trigger.focus();

 await row(1).scrollIntoViewIfNeeded();
 const source=await row(1).boundingBox(),target=await bin.boundingBox();
 assert.ok(source&&target);
 await page.mouse.move(source.x+24,source.y+source.height/2);
 await page.mouse.down();
 await page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:14});
 await pool.locator('[data-carry-bin][data-drop-target="true"]').waitFor();
 await shot('drag-target-1440');
 await page.mouse.up();
 await pool.getByText('剩余 0 篇',{exact:true}).waitFor();
 assert(await assigned.isVisible());
 await trigger.click();
 await bin.getByRole('button',{name:'恢复 '+names[1],exact:true}).waitFor();
 await shot('bin-1440');
 await page.keyboard.press('Escape');

 const save=respondToBusinessConfirm(page,true);
 await page.getByRole('button',{name:'保存草稿',exact:true}).click();
 await save;
 await page.waitForURL(baseURL+'/business/meeting-review');
 const stored=await savedDraft();
 assert.deepEqual(stored.discardedCarries?.map(entry=>entry.itemId),content.items.slice(0,2).map(item=>item.id));
 assert.deepEqual(stored.content.items,[content.items[2]]);
 await openEditor();
 await pool.getByText('剩余 0 篇',{exact:true}).waitFor();
 await page.setViewportSize({width:1024,height:900});
 await trigger.evaluate((element:HTMLElement)=>element.scrollIntoView({block:'center'}));
 await trigger.click();
 await shot('bin-1024');
 await page.keyboard.press('Escape');
 await page.setViewportSize({width:390,height:844});
 await trigger.evaluate((element:HTMLElement)=>element.scrollIntoView({block:'center'}));
 await trigger.click();
 const restore=bin.getByRole('button',{name:'恢复 '+names[0],exact:true});
 await restore.waitFor();
 await shot('bin-390');
 await restore.click();
 await pool.getByText('剩余 1 篇',{exact:true}).waitFor();
 await page.keyboard.press('Escape');
 assert.equal(await row(0).getAttribute('data-plan-count'),'1');
 await page.setViewportSize({width:1440,height:1000});
 await row(0).getByRole('button',{name:'遗留 '+names[0]+'，剩余1篇',exact:true}).click();
 await page.getByRole('button',{name:'Week 3',exact:true}).click();
 const restored=editor.locator('[data-week="3"] [data-plan-item="'+content.items[0].id+'"]');
 await restored.waitFor();
 await editor.getByRole('button',{name:'确认安排',exact:true}).click();
 await editor.getByRole('button',{name:'重新排期',exact:true}).waitFor();
 const confirm=respondToBusinessConfirm(page,true);
 await page.getByRole('button',{name:/^确认预排期 V/}).click();
 await confirm;
 await page.waitForURL(/version=1/);
 const [plan]=await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.id,planId));
 assert.ok(plan.firstFinalizedAt);
 assert.deepEqual(plan.content.items.map(item=>item.id).sort(),[content.items[0].id,content.items[2].id].sort());
 assert.equal((await savedDraft()).discardedCarries,undefined);
 const currentDates=await db.select().from(s.operationsContentSchedule).where(inArray(s.operationsContentSchedule.id,scheduleIds));
 assert.deepEqual(currentDates.sort((a,b)=>a.id.localeCompare(b.id)),originalDates.sort((a,b)=>a.id.localeCompare(b.id)));
 assert.equal(await trigger.count(),0);
 assert.deepEqual(errors,[]);
 console.log('月会草稿使用气泡和拖放放弃遗留，刷新保持，恢复原名额，确认预排期后原排期完好。');
}finally{
 await browser?.close();
 await fixture.stop();
}
