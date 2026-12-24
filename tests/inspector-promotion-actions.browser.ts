import { resolve as resolvePath } from 'node:path';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {eq} from 'drizzle-orm';
import {startPostgresFixture} from './postgres.fixture';
import {seedLinkPost} from './monthly-plan-links.fixture';
import {admin,employee} from './auth.fixture';
import {settleBusinessUI} from './business-confirm.helper';
import * as s from '../src/db/schema';
const dir=process.env.PROMOTION_ACTIONS_DIR;
assert.ok(dir,'请指定本轮验收目录 PROMOTION_ACTIONS_DIR');
await mkdir(dir,{recursive:true});
const clock=resolvePath(dir,'clock.txt');
await writeFile(clock,'2026-12-25T01:29:00+08:00');
const f=await startPostgresFixture({clockFile:clock,entry:'tests/vercel-server.fixture.mjs'});
const {chromium}=await import('./playwright.mjs');
const browser=await chromium.launch({headless:true,executablePath:process.env.PROMOTION_CHROMIUM}).catch(async (error:unknown)=>{
 await f.stop();throw error;
});
try{
 for(const [role,actor]of [['admin',admin],['employee',employee]] as const){
  const post=await seedLinkPost(f.db,'面试课讲义 · 首轮 '+role,'2026-12-22T18:00');
  const note=role==='admin'?'a'.repeat(24):'b'.repeat(24);
  const id=post.schedule.id;
  await f.db.update(s.operationsContent).set({operationType:'promotion_only',platformNoteId:note}).where(eq(s.operationsContent.id,post.content.id));
  await f.db.update(s.operationsContentSchedule).set({
   isPromoted:true,promotionStatus:'awaiting_promotion',actualPublishAt:new Date('2026-12-22T11:00Z'),
   publicationUrl:'https://www.xiaohongshu.com/explore/'+note,completionStatus:'on_time',
  }).where(eq(s.operationsContentSchedule.id,id));
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:role==='employee'?'reduce':'no-preference'});
  assert.equal((await context.request.post(f.baseURL+'/api/auth/sign-in/username',{headers:{Origin:f.baseURL},data:actor})).status(),200);
  const page=await context.newPage(),errors:string[]=[];
  page.setDefaultTimeout(7500);
  page.on('pageerror',(e:Error)=>errors.push(e.message));
  const shot=async(name:string)=>{
   await settleBusinessUI(page);
   await page.screenshot({path:dir+'/'+role+'-'+name+'.png',animations:'disabled'});
  };
  const panel=page.locator('#schedule-panel[open]');
  const history=panel.getByRole('link',{name:'查看推广历史'});
  const schedule=f.baseURL+'/business/operations-schedule?month=2026-12&row='+id;
  const daily=f.baseURL+'/business/daily-promotion-review#daily-table';
  const row=page.locator('[data-initial-row][data-timeline-row="'+id+'"]');
  const first=row.locator('[data-initial-panel]');
  const next=row.locator('.review-initial-next');
  const metric=page.locator('form[data-metric-form][data-schedule-id="'+id+'"]:not(:has([data-continue-review]))');
  const save=async(button:any,endpoint='/api/promotion-timeline')=>{
   const [result]=await Promise.all([page.waitForResponse((r:any)=>r.url().endsWith(endpoint)&&r.request().method()==='POST'),button.click()]);
   assert.ok(result.ok(),await result.text());
  };
  const checkHistory=async(key:string,stage:string)=>{
   await page.goto(schedule);
   await history.waitFor();
   await panel.locator('[data-schedule-workflow][data-ready=true]').waitFor({state:'attached'});
   assert.equal(await panel.locator('[data-timeline-form],[data-promotion-budget-panel],[data-wait-range-form]').count(),0);
   const url=new URL(await history.evaluate((a:HTMLAnchorElement)=>a.href));
   assert.equal(url.searchParams.get('view'),'history');
   assert.equal(url.searchParams.get('campaign'),key);
   await shot('schedule-'+stage);
   await history.press('Enter');
   const inspector=page.locator('[data-promotion-inspector].is-open');
   await inspector.waitFor();
   assert.match(await inspector.locator('[data-inspector-title]').innerText(),new RegExp(role));
   assert.equal(await inspector.locator('[data-timeline-form],[data-wait-range-form]').count(),0);
   await shot('history-'+stage);
   await page.keyboard.press('Escape');
   await inspector.waitFor({state:'hidden'});
  };
  try{
   await checkHistory('unstarted:'+id,'start');
   await page.goto(daily);
   await row.locator('[data-initial-toggle]').press('Enter');
   await first.locator('select[name=action]').selectOption('wait');
   assert.equal(await first.locator('[name=waitingThrough]').inputValue(),'2026-12-22');
   assert.match(await first.innerText(),/2026-12-23/);
   await shot('first');
   await save(first.locator('button[type=submit]'));
   await next.waitFor();
   assert.equal((await f.db.select().from(s.operationsPromotionStartPlan).where(eq(s.operationsPromotionStartPlan.scheduleId,id)))[0].waitingThrough,'2026-12-22');
   if(role==='employee'){
    // 模拟旧版在 25 日补登 22 日待定、未写截止日的存量记录。
    await f.db.update(s.operationsPromotionStartPlan).set({waitingThrough:null}).where(eq(s.operationsPromotionStartPlan.scheduleId,id));
    await f.db.update(s.operationsContentSchedule).set({promotionDeferredThrough:null}).where(eq(s.operationsContentSchedule.id,id));
   }
   await page.reload();
   assert.equal(await row.locator('.review-date-block').getAttribute('datetime'),'2026-12-22');
   assert.equal(await row.locator('[data-initial-toggle] strong').innerText(),'待定');
   assert.equal(await next.locator('time').getAttribute('datetime'),'2026-12-23');
   assert.equal(await row.evaluate((el:HTMLElement)=>getComputedStyle(el,'::before').content),'none');
   assert.equal(await page.locator('.review-initial-head').isVisible(),role==='admin');
   assert.equal(await page.locator('[data-review-container=ready] [data-juguang-review-header]').isVisible(),role==='employee');
   assert.equal(await next.locator('[type=submit]').isVisible(),false);
   await shot('next');
   await checkHistory('unstarted:'+id,'wait');
   await page.goto(daily);
   await next.locator('select').selectOption('wait_continue');
   assert.equal(await next.locator('[name=waitingThrough]').inputValue(),'2026-12-23');
   await shot('continue');
   await next.locator('[data-cancel-plan]').click();
   assert.equal(await next.locator('select').inputValue(),'');
   const field=next.locator('[name=testBudget]'),submit=next.locator('[type=submit]');
   for(const width of [390,1024,1440,1920]){
    await page.setViewportSize({width,height:920});
    await next.locator('select').selectOption('start_testing');
    assert.equal(await field.isVisible(),true);
    assert.equal(await next.locator('[data-daily-budget]').count(),0);
    assert.equal(await submit.innerText(),'保存安排');
    await field.fill('0');
    await submit.click();
    assert.equal(await field.evaluate((input:HTMLInputElement)=>input.validity.rangeUnderflow),true);
    await field.fill('300');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const bounds=await row.boundingBox(),money=await field.boundingBox(),button=await submit.boundingBox();
    assert.ok(money.y>=bounds.y&&money.y+money.height<=bounds.y+bounds.height);
    if(width>=1440)assert.ok(money.x+money.width<=button.x&&Math.abs(money.y-button.y)<=1);
    await shot('budget-'+width);
    if(width!==1920){
     await next.locator('select').selectOption('wait_continue');
     assert.equal(await field.isEnabled(),false);
     assert.equal(await next.locator('[name=waitingThrough]').inputValue(),'2026-12-23');
     await next.locator('[data-cancel-plan]').click();
     assert.equal(await field.inputValue(),'');
     assert.ok(await next.locator('select:focus').count());
    }
   }
   await save(submit);
   await metric.first().waitFor();
   const [campaign]=await f.db.select().from(s.operationsPromotionCampaign).where(eq(s.operationsPromotionCampaign.scheduleId,id));
   assert.equal(campaign.startedOn,'2026-12-23');
   await page.goto(daily);
   await page.reload();
   await metric.first().waitFor();
   assert.equal(await metric.first().locator('[name=metricDate]').inputValue(),'2026-12-23');
   const decisionField=metric.first().locator('[data-review-decision]');
   assert.equal(await decisionField.inputValue(),'');
   assert.ok(await decisionField.evaluate((field:HTMLSelectElement)=>field.validity.valueMissing));
   assert.deepEqual(await decisionField.getByRole('option').allTextContents(),['继续测试','测试暂停','测试结束待定','测试转放量','测试淘汰']);
   await decisionField.press('ArrowDown');
   assert.equal(await decisionField.inputValue(),'test_continue');
   await decisionField.press('ArrowUp');
   assert.equal(await decisionField.inputValue(),'test_continue');
   await page.reload();
   assert.equal(await decisionField.inputValue(),'');
   await shot('metrics');
   await checkHistory(campaign.id,'testing');
   await page.goto(daily);
   // 此用例没有聚光报表，曝光和点击保留为零。手填消耗和人数来核对成本。
   const sample:Record<string,string>={spend:'120.25',actualOpenCount:'5',actualLeadCount:'2'};
   for(const [date,decision] of [['2026-12-23','test_continue'],['2026-12-24','test_discarded']]){
    const form=page.locator('form[data-metric-form][data-schedule-id="'+id+'"]:has(input[name=metricDate][value="'+date+'"])');
    await form.waitFor();
    for(const name of ['spend','impressionCount','clickCount','platformOpenCount','platformLeadCount','actualOpenCount','actualLeadCount']){
     const input=form.locator('input[name="'+name+'"]');
     if(await input.count()&&await input.isEnabled())await input.fill(date==='2026-12-23'?sample[name]??'0':'0');
    }
    assert.equal(await form.locator('[data-open-cost]').innerText(),date==='2026-12-23'?'¥24.05':'—');
    assert.equal(await form.locator('[data-lead-cost]').innerText(),date==='2026-12-23'?'¥60.13':'—');
    await form.locator('select[name=reviewDecision]').selectOption(decision);
    await save(form.locator('[type=submit]:visible'),'/api/promotion-daily');
    await settleBusinessUI(page);
   }
   await page.reload();
   const metrics=await f.db.select().from(s.operationsPromotionDailyMetric).where(eq(s.operationsPromotionDailyMetric.campaignId,campaign.id));
   assert.deepEqual(metrics.map(m=>m.metricDate).sort(),['2026-12-23','2026-12-24']);
   await shot('saved');
   await checkHistory(campaign.id,'close');
   assert.deepEqual(errors,[]);
   console.log(role,'排期与推广历史只查看，首次待定、刷新、次日开测、预算、逐日保存和历史回看通过');
  }catch(e){
   await shot('failure').catch(()=>{});
   console.log('page errors',errors);throw e;
  }finally{await context.close();}
 }
}finally{await browser.close();await f.stop();}
