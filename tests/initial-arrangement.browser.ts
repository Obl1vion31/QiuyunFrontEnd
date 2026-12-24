import { resolve as resolvePath } from 'node:path';
/** 每日首次安排与数据区块操作的正式组件验收，仅使用隔离PGlite。 */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {eq} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import {startFixture,admin} from './auth.fixture';
import * as s from '../src/db/schema';
import {respondToBusinessConfirm} from './business-confirm.helper';
const dir=process.env.INITIAL_EVIDENCE_DIR||'.tools/test-artifacts/initial-arrangement';
await mkdir(dir,{recursive:true});
const clockFile=resolvePath(dir, 'clock.txt');
await writeFile(clockFile,'2026-10-28T12:00:00+08:00');
const fixture=await startFixture({clockFile,entry:process.env.INITIAL_RUNTIME_ENTRY}),{db,baseURL}=fixture;
let browser:any,context:any,page:any;const errors:string[]=[],geometry:unknown[]=[];
async function seed(name:string,mode:'initial'|'wait'|'finite'|'expired'|'active'|'zero'){
 const [content]=await db.insert(s.operationsContent).values({platformNoteId:randomUUID().replaceAll('-','').slice(0,24)}).returning();
 const [version]=await db.insert(s.operationsContentVersion).values({contentId:content.id,versionNumber:2,workType:'new',contentName:name,subjectId:'interview',categoryId:'interview-course',projectDocUrl:'https://example.com/fictional-document'}).returning();
 const active=['active','zero'].includes(mode);
 const [post]=await db.insert(s.operationsContentSchedule).values({contentVersionId:version.id,plannedPublishAt:new Date('2026-10-25T09:00:00+08:00'),actualPublishAt:new Date('2026-10-25T09:00:00+08:00'),isPromoted:true,promotionStatus:active?(mode==='active'?'scaling':'test_paused'):'awaiting_promotion',completionStatus:'on_time'}).returning();
 if(['wait','finite','expired'].includes(mode))await db.insert(s.operationsPromotionStartPlan).values({scheduleId:post.id,waitingThrough:mode==='finite'?'2026-10-29':mode==='expired'?'2026-10-26':null});
 if(active){const stage=mode==='active'?'scaling':'testing';const [campaign]=await db.insert(s.operationsPromotionCampaign).values({scheduleId:post.id,startedOn:'2026-10-27',dailyReviewEnabledOn:'2026-10-27',initialStage:stage,currentStage:stage,currentStatus:mode==='active'?'scaling':'test_paused'}).returning();await db.insert(s.operationsPromotionStage).values({campaignId:campaign.id,stageType:stage,startedOn:'2026-10-27'});if(mode==='zero')await db.insert(s.operationsPromotionDayDecision).values({campaignId:campaign.id,businessDate:'2026-10-27',stageType:'testing',actualStatus:'test_paused',reason:'虚构暂停事实'});}
 return post;
}
const initial=await seed('面试课第一轮②','initial'),waiting=await seed('面试课持续待定','wait'),finite=await seed('有截止日的待定','finite'),expired=await seed('已到截止的待定','expired'),active=await seed('TMUA一月1v1','active'),zero=await seed('真实暂停仍可填写','zero');
const record=(post:any,date?:string)=>page.locator(`[data-review-record][data-review-post="${post.id}"]${date?`[data-review-date="${date}"]`:''}`).filter({has:page.locator('[data-initial-row],[data-metric-form]')});
const popup=(post:any)=>record(post).locator('[data-initial-panel]');
async function settle(){await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(260);}
async function shot(name:string){await settle();await page.screenshot({path:`${dir}/${name}.png`,fullPage:false});}
async function save(form:any){const response=page.waitForResponse((r:any)=>r.url().endsWith('/api/promotion-timeline')&&r.request().method()==='POST');await form.locator('[type=submit]').click();const r=await response;assert.equal(r.status(),200,await r.text());await page.waitForTimeout(350);}
try{
 const login=await fetch(baseURL+'/api/auth/sign-in/username',{method:'POST',headers:{Origin:baseURL,'Content-Type':'application/json'},body:JSON.stringify(admin)});assert.equal(login.status,200);
 const pw=await import('./playwright.mjs');browser=await pw.chromium.launch({headless:true,executablePath:process.env.PROMOTION_CHROMIUM});
 context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce',recordVideo:{dir:dir+'/video',size:{width:1440,height:1000}}});
 await context.addInitScript(()=>{(window as any).__name=(v:unknown)=>v;});
 await context.addCookies(login.headers.getSetCookie().map(c=>{const pair=c.split(';')[0],i=pair.indexOf('=');return {name:pair.slice(0,i),value:pair.slice(i+1),url:baseURL};}));
 page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',(e:Error)=>errors.push(e.message));
 await page.goto(baseURL+'/business/daily-promotion-review');await settle();
 assert.equal(await page.locator('[data-review-container=ready] [data-initial-row]').count(),4);assert.equal(await page.locator('[data-due-count]').getAttribute('data-due-count'),'2');
 assert.equal(await page.locator('[data-review-section=arrangements]').isVisible(),false);
 for(const post of [initial,waiting,finite,expired]){
  assert.equal(await record(post).locator('[data-metric-form],.review-number input').count(),0);
 }
 assert.equal(await record(zero).locator('[name=spend]').inputValue(),'0');assert.equal(await record(zero).locator('[name=spend]').isEnabled(),true);
 assert.equal(await record(finite).locator('[name=nextDecision]').count(),0);
 assert.match(await record(finite).innerText(),/10月30日可安排下一步/);assert.equal(await record(expired).getAttribute('data-review-date'),'2026-10-26');
 for(const width of [1920,1440,1024,390,320]){
  await page.setViewportSize({width,height:1000});await page.evaluate(()=>scrollTo(0,0));await settle();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await page.locator('#daily-table').scrollIntoViewIfNeeded();await shot(`daily-left-${width}`);
  await page.locator('[data-review-container=ready]').evaluate((n:HTMLElement)=>n.scrollLeft=n.scrollWidth);await shot(`daily-right-${width}`);
  await page.locator('[data-review-container=ready]').evaluate((n:HTMLElement)=>n.scrollLeft=0);
  // 条件态必须在五档视口逐个验收，不能只拍初始空态。
  const pending=record(waiting),plan=pending.locator('.review-initial-next'),rowBox=await pending.boundingBox();
  await plan.locator('[name=nextDecision]').selectOption('wait_continue');
  const through=plan.locator('[name=waitingThrough]');
  assert.equal(await through.inputValue(),'2026-10-26');
  await through.fill('2026-10-30');
  const saveButton=plan.locator('[type=submit]');
  const boundsSave=await saveButton.boundingBox();
  geometry.push({width,boundsSave});
  if(width>=1024)assert.ok(boundsSave.x+boundsSave.width<=width);
  await shot(`wait-date-selected-${width}`);
  let release:()=>void=()=>{};await page.route('**/api/promotion-timeline',async(route:any)=>{await new Promise<void>(resolve=>release=resolve);await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'截止日保存失败，草稿已保留。'})});await page.unroute('**/api/promotion-timeline');});
  await plan.locator('[type=submit]').click();assert.equal(await plan.locator('[name=nextDecision]').isDisabled(),true);assert.equal(await plan.locator('[data-cancel-plan]').isDisabled(),true);await shot(`wait-save-busy-${width}`);release();await plan.getByText('截止日保存失败，草稿已保留。').waitFor();assert.equal(await plan.locator('[name=waitingThrough]').inputValue(),'2026-10-30');await shot(`wait-save-failure-${width}`);
  await plan.locator('[data-cancel-plan]').click();assert.equal(await plan.locator('[name=nextDecision]').inputValue(),'');assert.equal(await plan.locator('[name=waitingThrough]').inputValue(),'2026-10-26');assert.ok(Math.abs((await pending.boundingBox()).height-rowBox.height)<=1);await shot(`wait-cancelled-${width}`);
  await page.locator('[data-review-container=ready]').evaluate((n:HTMLElement)=>n.scrollLeft=0);
  await record(initial).locator('[data-initial-toggle]').click();await shot(`initial-popup-${width}`);
  const bounds=await popup(initial).boundingBox();assert.ok(bounds.x>=11&&bounds.x+bounds.width<=width-11);await page.keyboard.press('Escape');
 }
 await page.setViewportSize({width:1440,height:1000});
 // 不改写旧的无截止记录，单独核对明确的截止日和缩短区间。
 const finitePlan=record(expired).locator('.review-initial-next');
 await finitePlan.locator('[name=nextDecision]').selectOption('wait_continue');
 await finitePlan.locator('[name=waitingThrough]').fill('2026-10-30');await save(finitePlan);
 assert.equal((await db.select().from(s.operationsPromotionStartPlan).where(eq(s.operationsPromotionStartPlan.scheduleId,expired.id)))[0].waitingThrough,'2026-10-30');
 await record(expired).locator('[data-initial-toggle]').click();
 await popup(expired).locator('[name=waitingThrough]').fill('2026-10-25');
 await popup(expired).locator('[name=reason]').fill('按实发日核对待定');await save(popup(expired));
 assert.equal(await record(expired).locator('.review-initial-next time').getAttribute('datetime'),'2026-10-26');
 // 计数与真实批量保存过程由 summary-controls.browser.ts 验证。
 const batch=page.locator('[data-save-all]');
 // 保存失败保留输入，重试成功只更新本帖；指标节点、草稿、滚动保留。
 await record(active).locator('[name=spend]').fill('123.45');await page.evaluate((id:string)=>{(window as any).__kept=document.querySelector(`[data-review-post="${id}"] [name=spend]`);},active.id);
 await record(initial).locator('[data-initial-toggle]').click();await popup(initial).locator('[name=action]').selectOption('wait');assert.equal(await popup(initial).locator('[name=waitingThrough]').inputValue(),'2026-10-25');assert.equal(await popup(initial).locator('[name=waitingThrough]').getAttribute('required'),'');
 await page.route('**/api/promotion-timeline',async(route:any)=>{await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'模拟服务暂不可用，输入已保留。'})});await page.unroute('**/api/promotion-timeline');});
 await popup(initial).locator('[type=submit]').click();await page.getByText('模拟服务暂不可用，输入已保留。').waitFor();assert.equal(await popup(initial).locator('[name=action]').inputValue(),'wait');await shot('save-failure-1440');
 await save(popup(initial));assert.equal(await record(initial).getAttribute('data-review-date'),'2026-10-25');assert.match(await record(initial).innerText(),/待定/);
 assert.equal(await page.evaluate(()=>(window as any).__kept.isConnected&&(window as any).__kept.value==='123.45'),true);
 assert.equal((await db.select().from(s.operationsPromotionCampaign).where(eq(s.operationsPromotionCampaign.scheduleId,initial.id))).length,0);
 assert.equal((await db.select().from(s.operationsPromotionStartPlan).where(eq(s.operationsPromotionStartPlan.scheduleId,initial.id)))[0].waitingThrough,'2026-10-25');
 // 修改必填理由、取消关闭保留输入与焦点，再明确放弃。
 await record(initial).locator('[data-initial-toggle]').click();await popup(initial).locator('[name=waitingThrough]').fill('2026-10-30');assert.equal(await popup(initial).evaluate((f:HTMLFormElement)=>f.checkValidity()),false);
 await popup(initial).locator('[name=reason]').fill('虚构验收：修改截止日');await page.keyboard.press('Escape');await respondToBusinessConfirm(page,false);assert.equal(await popup(initial).locator('[name=reason]').inputValue(),'虚构验收：修改截止日');await shot('draft-confirm-cancel-1440');
 await page.keyboard.press('Escape');await respondToBusinessConfirm(page,true);assert.equal(await popup(initial).isVisible(),false);
 // 草稿期间导航取消与一键保存互锁。
 const next=record(initial).locator('.review-initial-next');await next.locator('[name=nextDecision]').selectOption('wait_continue');await batch.click();assert.match(await next.locator('output').innerText(),/请先/);assert.equal(await record(active).locator('[name=spend]').inputValue(),'123.45');
 await page.locator('[data-promotion-toolbar] a[href="?view=history"]').click();await respondToBusinessConfirm(page,false);assert.equal(await next.locator('[name=nextDecision]').inputValue(),'wait_continue');
 await next.locator('[data-cancel-plan]').click();assert.equal(await next.locator('[name=nextDecision]').inputValue(),'');
 assert.equal(await next.locator('option[value=start_scaling]').count(),0);
 await next.locator('[name=nextDecision]').selectOption('start_testing');await save(next);assert.equal((await db.select().from(s.operationsPromotionCampaign).where(eq(s.operationsPromotionCampaign.scheduleId,initial.id)))[0].startedOn,'2026-10-26');
 await record(initial,'2026-10-26').locator('[data-metric-form]').waitFor({state:'attached'});
 // 旧待定跨午夜仍留在原日，保存草稿后从次日开测。
 await page.evaluate(()=>{document.querySelectorAll<HTMLElement>('[data-dirty=true]').forEach(n=>delete n.dataset.dirty);document.documentElement.dataset.unsaved='false';});
 await writeFile(clockFile,'2026-10-28T23:59:50+08:00');await page.clock.install({time:new Date('2026-10-28T23:59:50+08:00')});await page.goto(baseURL+'/business/daily-promotion-review');
 const old=record(waiting,'2026-10-25').locator('.review-initial-next');await old.locator('[name=nextDecision]').selectOption('start_testing');
 await writeFile(clockFile,'2026-10-29T00:00:00+08:00');await page.clock.setFixedTime(new Date('2026-10-29T00:00:00+08:00'));await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.locator('[data-promotion-pending-body][data-server-now^="2026-10-28T16:"]').waitFor({state:'attached'});
 assert.equal(await record(waiting).count(),1);assert.equal(await old.locator('[name=nextDecision]').inputValue(),'start_testing');
 await save(old);assert.equal((await db.select().from(s.operationsPromotionCampaign).where(eq(s.operationsPromotionCampaign.scheduleId,waiting.id)))[0].startedOn,'2026-10-26');
 await record(waiting,'2026-10-26').locator('[data-metric-form]').waitFor({state:'attached'});await shot('midnight-start-opened-1440');
 assert.equal((await db.select().from(s.operationsPromotionDailyMetric)).length,0);
 await writeFile(dir+'/geometry.json',JSON.stringify(geometry,null,2));assert.deepEqual(errors,[]);
 console.log('首次待定、次日安排、截止日更正、失败重试、草稿保护和跨午夜通过。');
}catch(error){console.error(fixture.logs().slice(-4000));throw error;}finally{await context?.close();await browser?.close();await fixture.stop();}
