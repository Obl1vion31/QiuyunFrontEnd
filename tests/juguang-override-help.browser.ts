import { resolve as resolvePath } from 'node:path';
/** 已保存的人工覆盖原因收进共享气泡；编辑、取消和保存沿用真实表单。 */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {eq} from 'drizzle-orm';
import {startFixture,admin} from './auth.fixture';
import {settleBusinessUI} from './business-confirm.helper';
import {withDatabase,type Database} from '../src/db/client';
import {saveJuguangConnection} from '../src/integrations/xiaohongshu-juguang';
import {juguangMetricFields} from '../src/integrations/juguang-metric-types';
import * as s from '../src/db/schema';

process.env.NODE_ENV='test';process.env.XHS_JUGUANG_APP_ID='42';process.env.XHS_JUGUANG_APP_SECRET='fictional-app-secret';process.env.BETTER_AUTH_SECRET='fictional-browser-secret-at-least-32-characters';process.env.JUGUANG_PGLITE_TEST='1';
const dir=process.env.OVERRIDE_HELP_DIR??'.tools/test-artifacts/juguang-override-help';await mkdir(dir,{recursive:true});
const scenario=resolvePath(dir, 'scenario.json'),clock=resolvePath(dir, 'clock.txt');process.env.JUGUANG_SCENARIO_FILE=scenario;
const reports={11:['a','b','c'].map(key=>({time:'2026-11-20',note_id:key.repeat(24),fee:key==='b'?'800':'0',impression:'100',click:key==='b'?'10':'0',initiative_message:key==='b'?'2':'0',msg_leads_num:key==='b'?'1':'0'}))};
await writeFile(scenario,JSON.stringify({reports,delay:650}));await writeFile(scenario+'.calls','');await writeFile(clock,'2026-11-21T10:00:00+08:00');
const f=await startFixture({clockFile:clock,entry:'tests/juguang-server.fixture.mjs'}),db=f.db as unknown as Database;
const {chromium}=await import('./playwright.mjs');const browser=await chromium.launch({headless:true,args:['--disable-gpu','--disable-dev-shm-usage']});
const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'}),page=await context.newPage();page.setDefaultTimeout(12000);
const errors:string[]=[],checks:string[]=[];page.on('pageerror',(error:Error)=>errors.push(error.message));
async function seed(key:string){
 const [content]=await db.insert(s.operationsContent).values({platformNoteId:key.repeat(24),operationType:'promotion_only'}).returning();
 const [version]=await db.insert(s.operationsContentVersion).values({contentId:content.id,contentName:'隔离样例 · '+({a:'单项覆盖',b:'多项覆盖',c:'原始读数'}[key]),versionNumber:0,workType:'new',subjectId:'tmua',categoryId:'temporary'}).returning();
 const [schedule]=await db.insert(s.operationsContentSchedule).values({contentVersionId:version.id,isPromoted:true,promotionStatus:'scaling',completionStatus:'on_time',plannedPublishAt:new Date('2026-11-20T10:00:00+08:00'),actualPublishAt:new Date('2026-11-20T10:00:00+08:00')}).returning();
 const [campaign]=await db.insert(s.operationsPromotionCampaign).values({scheduleId:schedule.id,startedOn:'2026-11-20',dailyReviewEnabledOn:'2026-11-20',initialStage:'scaling',currentStage:'scaling',currentStatus:'scaling'}).returning();
 await db.insert(s.operationsPromotionStage).values({campaignId:campaign.id,stageType:'scaling',startedOn:'2026-11-20'});return campaign;
}
const form=(campaign:{id:string})=>page.locator('form[data-pending-record="'+campaign.id+':2026-11-20"]');
const helper=(campaign:{id:string},name='impressionCount')=>form(campaign).locator('[data-juguang-field='+name+'] [data-juguang-override-help]');
async function shot(name:string){await settleBusinessUI(page);await page.screenshot({path:dir+'/'+name+'.png'});}
async function save(campaign:{id:string},create:boolean){
 const [response]=await Promise.all([page.waitForResponse((r:any)=>r.url().includes('/api/promotion-daily')&&r.request().method()===(create?'POST':'PATCH')),form(campaign).getByRole('button',{name:create?'完成复盘':'保存修改',exact:true}).click()]);
 assert.equal(response.status(),create?201:200,await response.text());await form(campaign).locator('[data-continue-review]').waitFor();
}
try{
 assert.equal((await context.request.post(f.baseURL+'/api/auth/sign-in/username',{headers:{Origin:f.baseURL},data:admin})).status(),200);
 const actor=(await(await context.request.get(f.baseURL+'/api/auth/get-session')).json()).user;
 const a=await seed('a'),b=await seed('b'),c=await seed('c');
 await withDatabase(db,()=>saveJuguangConnection({access_token:'fictional-access',refresh_token:'fictional-refresh',access_token_expires_in:86400,refresh_token_expires_in:2592000,user_id:'fictional-upstream',platform_type:1,scope:'["report_service"]',approval_advertisers:[{advertiser_id:11,advertiser_name:'隔离报表账户'}]},'42',actor.id));
 await page.goto(f.baseURL+'/business/daily-promotion-review?view=daily');
 for(const campaign of [a,b,c]){
  await form(campaign).locator('[data-juguang-summary]').filter({hasText:'待保存'}).waitFor();
  if(campaign.id!==c.id){
   for(const name of campaign.id===a.id?['impressionCount']:juguangMetricFields)await form(campaign).locator('[name='+name+']').fill('0');
   await form(campaign).locator('[name=juguangOverrideReason]').fill(campaign.id===a.id?'推广结束':'核对后修正五项数据');
  }
  for(const name of ['actualOpenCount','actualLeadCount'])await form(campaign).locator('[name='+name+']').fill('0');
  await form(campaign).locator('[name=reviewDecision]').selectOption('ended');await save(campaign,true);
 }
 await page.reload();await form(a).locator('[data-continue-review]').waitFor();
 for(const campaign of [a,b,c])assert.equal(await form(campaign).locator('[data-juguang-reason]').isVisible(),false);
 assert.equal(await helper(a).isVisible(),true);assert.equal(await form(a).locator('[data-juguang-override-help]:visible').count(),1);assert.equal(await form(b).locator('[data-juguang-override-help]:visible').count(),5);assert.equal(await form(c).locator('[data-juguang-override-help]:visible').count(),0);
 const heights=await Promise.all([a,b,c].map(campaign=>form(campaign).evaluate((node:HTMLElement)=>node.getBoundingClientRect().height)));assert(Math.max(...heights)-Math.min(...heights)<1,JSON.stringify(heights));
 const ids=await page.locator('[data-juguang-override-help] [data-popover-panel]').evaluateAll((nodes:HTMLElement[])=>nodes.map(node=>node.id));assert.equal(ids.length,new Set(ids).size);assert(ids.every(Boolean));
 await helper(a).getByRole('button').hover();await helper(a).locator('[data-popover-panel]').waitFor({state:'visible'});assert.equal(await helper(a).locator('[data-popover-panel]').innerText(),'人工覆盖原因：推广结束');await shot('saved-reason-hover-1440');
 await helper(a).getByRole('button').click();await page.mouse.move(0,0);assert(await helper(a).locator('[data-popover-panel]').isVisible());await page.keyboard.press('Escape');await helper(a).locator('button[aria-expanded=false]').waitFor();assert.equal(await helper(a).locator('[data-popover-panel]').isVisible(),false);assert(await helper(a).getByRole('button').evaluate((node:HTMLElement)=>node===document.activeElement));
 await page.keyboard.press('Tab');await helper(b).getByRole('button').scrollIntoViewIfNeeded();await page.mouse.move(0,0);await helper(b).getByRole('button').focus();await helper(b).locator('[data-popover-panel]').waitFor({state:'visible'});assert.match(await helper(b).locator('[data-popover-panel]').innerText(),/核对后修正五项数据/);await page.keyboard.press('Escape');await helper(b).locator('button[aria-expanded=false]').waitFor();
 checks.push('三个真实保存记录：单项／五项覆盖／无覆盖；保存后无原因行且行高相同；气泡内容各自正确、独立描述目标，悬停、点击保持、键盘与Esc正常');
 for(const width of [1920,1440,1024]){
  await page.setViewportSize({width,height:1000});
  const badges=await form(b).locator('[data-juguang-origin=override] .juguang-badge-line').evaluateAll((nodes:HTMLElement[])=>nodes.map(node=>{const r=node.getBoundingClientRect();return {left:r.left,right:r.right};}).sort((a,b)=>a.left-b.left));for(let i=1;i<badges.length;i++)assert(badges[i].left-badges[i-1].right>=2,JSON.stringify(badges));
  await helper(b,'clickCount').getByRole('button').scrollIntoViewIfNeeded();await helper(b,'clickCount').getByRole('button').click();
  const rect=await helper(b,'clickCount').locator('[data-popover-panel]').boundingBox();assert(rect&&rect.x>=0&&rect.x+rect.width<=width);await shot('saved-compact-'+width);await page.keyboard.press('Escape');
 }
 await page.setViewportSize({width:1440,height:1000});await form(a).getByRole('button',{name:'继续编辑',exact:true}).click();assert(await form(a).locator('[data-juguang-reason]').isVisible());assert.equal(await helper(a).isVisible(),false);
 await form(a).locator('[name=juguangOverrideReason]').fill('');assert.equal(await form(a).locator('[name=juguangOverrideReason]').evaluate((node:HTMLInputElement)=>node.checkValidity()),false);await form(a).locator('[name=juguangOverrideReason]').fill('取消前的临时原因');await shot('editing-reason-1440');
 await form(a).getByRole('button',{name:'取消',exact:true}).click();await page.getByRole('button',{name:'放弃修改',exact:true}).click();await form(a).locator('[data-juguang-reason]').waitFor({state:'hidden'});assert.equal(await form(a).locator('[name=juguangOverrideReason]').inputValue(),'推广结束');
 await form(a).getByRole('button',{name:'继续编辑',exact:true}).click();await form(a).locator('[name=juguangOverrideReason]').fill('已核对，推广结束后修正');await save(a,false);await helper(a).getByRole('button').click();assert.match(await helper(a).locator('[data-popover-panel]').innerText(),/已核对，推广结束后修正/);await page.keyboard.press('Escape');
 const [saved]=await db.select().from(s.operationsPromotionDailyMetric).where(eq(s.operationsPromotionDailyMetric.campaignId,a.id));assert.equal(saved.juguangSource?.overrideReason,'已核对，推广结束后修正');
 checks.push('继续编辑恢复必填原因；取消丢弃临时修改；真实保存后气泡显示新原因；1920／1440／1024实际表格与气泡不遮挡');
 await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await helper(a).getByRole('button').scrollIntoViewIfNeeded();await helper(a).getByRole('button').click();const narrow=await helper(a).locator('[data-popover-panel]').boundingBox();assert(narrow&&narrow.x>=0&&narrow.x+narrow.width<=390);await shot('narrow-access-390');await page.keyboard.press('Escape');
 await page.setViewportSize({width:1440,height:1000});await page.goto(f.baseURL+'/business/daily-promotion-review?view=history&campaign='+saved.id);
 await page.getByRole('button',{name:'编辑 2026-11-20 的复盘',exact:true}).click();const history=page.locator('dialog[data-edit-dialog="'+saved.id+'"]');await history.waitFor({state:'visible'});assert(await history.locator('[data-juguang-reason]').isVisible());assert.equal(await history.locator('[name=juguangOverrideReason]').inputValue(),'已核对，推广结束后修正');assert.equal(await history.locator('[data-juguang-override-help]:visible').count(),0);await shot('history-edit-1440');await history.getByRole('button',{name:'关闭',exact:true}).click();
 checks.push('历史编辑保留原因输入；390只核查明显溢出和气泡入口可达');
 assert.deepEqual(errors,[]);await writeFile(dir+'/result.json',JSON.stringify({passed:true,database:'PGlite',productionWrites:false,checks,heights,errors},null,2));console.log(checks.join('\n'));
}catch(error){await page.screenshot({path:dir+'/failure.png'}).catch(()=>{});console.error(f.logs().slice(-1800));throw error;}finally{await context.close();await browser.close();await f.stop();}
