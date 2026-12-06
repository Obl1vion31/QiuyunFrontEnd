import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {eq} from 'drizzle-orm';
import {startPostgresFixture} from './postgres.fixture';
import {admin,employee} from './auth.fixture';
import {seedPrivateSources,seedFrozenPrivateMeeting} from './private-sources.fixture';
import {settleBusinessUI,respondToBusinessConfirm} from './business-confirm.helper';
import {emptyMonthlySourceData,upgradePrivateSources,sourceKey} from '../src/db/monthly-private-sources';
import * as s from '../src/db/schema';

const dir=process.env.PRIVATE_MONTHS_DIR!;assert(dir);await mkdir(dir+'/final',{recursive:true});await mkdir(dir+'/process',{recursive:true});
const clockFile=dir+'/process/clock.txt';await writeFile(clockFile,'2027-01-07T12:00:00+08:00');
const fixture=await startPostgresFixture({clockFile,entry:'tests/vercel-server.fixture.mjs'}),{db,baseURL}=fixture;
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE!);let browser:any,page:any,cookie='',staffCookie='';const checks:string[]=[],errors:string[]=[];
function pass(name:string){checks.push(name);console.log('PASS '+name);}
async function login(actor:typeof admin|typeof employee){const response=await fetch(baseURL+'/api/auth/sign-in/username',{method:'POST',headers:{Origin:baseURL,'Content-Type':'application/json'},body:JSON.stringify(actor)});assert.equal(response.status,200);return response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');}
async function api(path:string,body?:unknown,status=200,method='PATCH'){const response=await fetch(baseURL+path,{method:body===undefined?'GET':method,headers:{Cookie:cookie,Origin:baseURL,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});const value=await response.json();assert.equal(response.status,status,JSON.stringify({path,value}));return value;}
async function go(month:string){await page.goto(baseURL+'/business/monthly-operations?month='+month);await settleBusinessUI(page);}
const sheet=()=>page.locator('#monthly-private-sheet');
async function open(){await page.getByRole('button',{name:'录入／更正',exact:true}).click();await sheet().waitFor({state:'visible'});await settleBusinessUI(page);}
async function screen(name:string){await page.mouse.move(0,0);await settleBusinessUI(page);await page.screenshot({path:dir+'/final/'+name+'.png'});}
async function headersOneLine(){const result=await sheet().locator('.ps-entry-table thead th').evaluateAll((nodes:HTMLElement[])=>nodes.filter(n=>n.textContent?.trim()).map(n=>({text:n.textContent,nowrap:getComputedStyle(n).whiteSpace,overflow:n.scrollWidth>n.clientWidth+1})));for(const header of result){assert.equal(header.nowrap,'nowrap',header.text);assert.equal(header.overflow,false,header.text);}return result;}
try{
 await seedPrivateSources(db);cookie=await login(admin);staffCookie=await login(employee);
 const frozen=await seedFrozenPrivateMeeting(db,'2026-10','原已归档月会 · 来源月份调整前');const snapshot=structuredClone(frozen.snapshot);
 for(const month of ['2026-09','2026-10']){
  const [record]=await db.select().from(s.operationsMonthlyPrivate).where(eq(s.operationsMonthlyPrivate.month,month));const draft=upgradePrivateSources(record.data);
  for(const pending of draft.unassigned){const row=draft.promotion.find(value=>sourceKey(value)===sourceKey(pending))!;row.consulted=pending.consulted;row.converted=pending.converted;}draft.unassigned=[];
  await api('/api/monthly-private-data',{month,expectedRevision:record.revision,data:draft});
 }
 const [content]=await db.insert(s.operationsContent).values({operationType:'promotion_only'}).returning();
 const [version]=await db.insert(s.operationsContentVersion).values({contentId:content.id,contentName:'隔离验收 · TMUA课程推广',versionNumber:0,workType:'new',subjectId:'tmua',categoryId:'small-class-or-tutoring',projectDocUrl:'https://example.test/private-source'}).returning();
 const [schedule]=await db.insert(s.operationsContentSchedule).values({contentVersionId:version.id,plannedPublishAt:new Date('2026-12-03T10:00:00+08:00'),actualPublishAt:new Date('2026-12-03T10:00:00+08:00'),isPromoted:true,promotionStatus:'ended',completionStatus:'on_time'}).returning();
 const [campaign]=await db.insert(s.operationsPromotionCampaign).values({scheduleId:schedule.id,startedOn:'2026-12-03',dailyReviewEnabledOn:'2026-12-03',initialStage:'scaling',currentStage:null,currentStatus:'ended',endedOn:'2026-12-03'}).returning();
 await db.insert(s.operationsPromotionStage).values({campaignId:campaign.id,stageType:'scaling',startedOn:'2026-12-03',endedOn:'2026-12-03'});
 await db.insert(s.operationsPromotionDailyMetric).values({campaignId:campaign.id,metricDate:'2026-12-03',dailyStatus:'active',stageTypeSnapshot:'scaling',actualStatusSnapshot:'scaling',sourceStageStartedOn:'2026-12-03',spend:'1000.00',platformOpenCount:20,actualOpenCount:10,platformLeadCount:10,actualLeadCount:5,reviewDecision:'ended'});
 const data=emptyMonthlySourceData();data.promotion=[{subjectId:'tmua',demand:'course',added:10,consulted:4,converted:2}];
 data.followups=[{id:crypto.randomUUID(),sourceMonth:'2026-10',subjectId:'tmua',demand:'course',consulted:2,converted:1},{id:crypto.randomUUID(),sourceMonth:'2026-09',subjectId:'tmua',demand:'course',consulted:1,converted:0}];
 data.nonPromotion=[
  {id:crypto.randomUUID(),subjectId:'tmua',source:'考试真题',kind:'post',added:3,consulted:0,converted:0},
  {id:crypto.randomUUID(),subjectId:'interview',source:'老客续费',kind:'renewal',added:null,consulted:2,converted:1},
  {id:crypto.randomUUID(),subjectId:'interview',source:'老生转介绍',kind:'referral',added:3,consulted:1,converted:1},
 ];
 await api('/api/monthly-private-data',{month:'2026-12',expectedRevision:-1,data});
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});
 await context.addCookies(cookie.split('; ').map(v=>{const at=v.indexOf('=');return {name:v.slice(0,at),value:v.slice(at+1),url:baseURL};}));page=await context.newPage();page.on('pageerror',(e:Error)=>errors.push(e.message));
 await go('2026-12');await open();assert.equal(await sheet().locator('.ps-editor-group').count(),2);await headersOneLine();assert.equal(await sheet().getByText('补充大类人数',{exact:true}).count(),0);assert.equal(await sheet().getByText('选择已有来源',{exact:true}).count(),0);
 const followups=sheet().locator('[data-followup-row]');assert.equal(await followups.count(),2);assert.equal(await followups.first().locator('input[type=number]').count(),2);
 assert.equal(await followups.first().locator('input[type=month]').inputValue(),'2026-10');assert.equal(await followups.nth(1).locator('input[type=month]').inputValue(),'2026-09');
 await screen('01-两部分录入与单行表头');pass('默认两部分，来源月分别显示，往月只有两个新增字段且表头不换行');
 const renewal=sheet().locator('[data-organic-row="'+data.nonPromotion[1].id+'"]');assert.equal(await renewal.locator('input[type=number]').count(),2);assert.equal(await renewal.locator('.ps-not-applicable').textContent(),'—');
 await sheet().getByRole('button',{name:'添加来源',exact:true}).click();await page.locator('.ps-kind-options:popover-open').waitFor();await screen('02-三种来源菜单与续费字段');
 await page.locator('.ps-kind-options:popover-open').getByRole('button',{name:'非推广帖',exact:true}).click();
 const organic=sheet().locator('[data-organic-row]').last();await organic.locator('input[placeholder]').fill('零值移除验收');await organic.locator('input[type=number]').first().fill('0');await organic.getByRole('button',{name:'移除来源 零值移除验收',exact:true}).click();await page.locator('[data-business-confirm][open]').waitFor();await screen('03-零值移除确认');await page.locator('[data-confirm-cancel]').click();assert.equal(await organic.locator('input[type=number]').first().inputValue(),'0');const removed=respondToBusinessConfirm(page,true);await organic.getByRole('button',{name:'移除来源 零值移除验收',exact:true}).click();await removed;assert.equal(await sheet().locator('[data-organic-row]').count(),3);
 pass('三种来源菜单可操作，续费没有私域输入，0值移除先确认且取消保留');
 const original=await followups.first().locator('input[type=month]').inputValue();await followups.first().locator('input[type=month]').fill('2026-09');await page.waitForTimeout(100);assert.equal(await followups.first().locator('input[type=month]').inputValue(),original);
 const changed=respondToBusinessConfirm(page,false);await followups.first().locator('input[type=month]').fill('2026-08');await changed;assert.equal(await followups.first().locator('input[type=month]').inputValue(),'2026-10');
 await followups.first().scrollIntoViewIfNeeded();await screen('04-具体来源月份与原有数量');pass('重复来源不会合并，改记来源先确认，取消保留月份和数量');
 await sheet().getByRole('button',{name:'记录往月后续',exact:true}).click();const fresh=sheet().locator('[data-followup-row]').last();await fresh.locator('select').first().selectOption('interview');
 let delayed=0;await page.route('**/api/monthly-private-data?*',async(route:any)=>{const url=new URL(route.request().url());if(url.searchParams.get('sourceMonth')==='2026-08'&&delayed++===0){await new Promise(resolve=>setTimeout(resolve,900));}await route.continue();});
 await fresh.locator('input[type=month]').fill('2026-08');await page.waitForTimeout(550);assert.match(await fresh.textContent(),/正在读取/);await fresh.locator('input[type=month]').fill('2026-10');await page.waitForTimeout(700);assert.match(await fresh.textContent(),/10月原有/);await page.unroute('**/api/monthly-private-data?*');await fresh.getByRole('button',{name:/移除.*后续/}).click();
 pass('慢读反馈只在当前行，快速切换后旧月份响应不会覆盖新月份');
 await sheet().locator('[data-promotion-row="tmua:course"] input[type=number]').nth(1).fill('5');
 let patches=0;await page.route('**/api/monthly-private-data',async(route:any)=>{if(route.request().method()==='PATCH'&&patches++===0)await route.fulfill({status:422,contentType:'application/json',body:JSON.stringify({message:'课程意向请重新核对。'})});else await route.continue();});
 await sheet().getByRole('button',{name:'保存',exact:true}).click();await page.getByText('课程意向请重新核对。 输入已保留。',{exact:true}).waitFor();assert.equal(await sheet().locator('[data-promotion-row="tmua:course"] input[type=number]').nth(1).inputValue(),'5');await page.unroute('**/api/monthly-private-data');
 let failedRefresh=false;await page.route('**/api/monthly-operations?*',async(route:any)=>{if(!failedRefresh){failedRefresh=true;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'隔离读取失败'})});}else await route.continue();});
 let realPatches=0;page.on('request',(request:any)=>{if(request.url().endsWith('/api/monthly-private-data')&&request.method()==='PATCH')realPatches++;});
 await sheet().getByRole('button',{name:'保存',exact:true}).click();await sheet().getByText(/已保存，页面结果暂未更新/).waitFor();assert.equal(realPatches,1);await page.unroute('**/api/monthly-operations?*');await sheet().getByRole('button',{name:'刷新结果',exact:true}).click();await sheet().waitFor({state:'hidden'});assert.equal(realPatches,1);
 const latest=await api('/api/monthly-operations?month=2026-12');assert.deepEqual(latest.privateData.totalCosts,{added:100,consulted:200,converted:500});assert.equal(latest.privateData.sourceData.followups.length,2);
 pass('保存失败保留输入；保存成功后读取失败只刷新，不重复保存');
 await page.locator('.ps-group[aria-label="推广帖来源"]>summary').click();await page.locator('[data-followup-key="2026-10:tmua:course"]').waitFor();await page.locator('[data-private-panel]').scrollIntoViewIfNeeded();await screen('05-保存后按来源月份展示');
 await open();await page.setViewportSize({width:1024,height:900});await headersOneLine();await screen('06-1024桌面单行表头');await page.keyboard.press('Escape');await sheet().waitFor({state:'hidden'});await page.setViewportSize({width:1440,height:1000});
 await go('2026-08');await open();await sheet().getByRole('button',{name:'核对归属',exact:true}).first().click();let allocation=sheet().locator('[data-attribution-key]');await allocation.getByRole('button',{name:'确认归属',exact:true}).click();await allocation.getByText(/合计须与原有人数一致/).waitFor();await allocation.locator('tbody tr').first().locator('input').nth(0).fill('1');await allocation.locator('tbody tr').first().locator('input').nth(1).fill('1');await allocation.getByRole('button',{name:'添加一个来源月份',exact:true}).click();await allocation.locator('tbody tr').nth(1).locator('input[type=number]').nth(0).fill('2');await allocation.locator('tbody tr').nth(1).locator('input[type=number]').nth(1).fill('1');await allocation.scrollIntoViewIfNeeded();await screen('07-原有人数按具体月份核对');await allocation.getByRole('button',{name:'确认归属',exact:true}).click();
 await sheet().getByRole('button',{name:'核对归属',exact:true}).click();allocation=sheet().locator('[data-attribution-key]');await allocation.locator('tbody tr').first().locator('input').nth(0).fill('1');await allocation.locator('tbody tr').first().locator('input').nth(1).fill('0');await allocation.getByRole('button',{name:'确认归属',exact:true}).click();await sheet().getByRole('button',{name:'保存',exact:true}).click();await sheet().waitFor({state:'hidden'});
 const august=await api('/api/monthly-operations?month=2026-08');assert.equal(august.privateData.sourceData.unassigned.length,0);assert.equal(august.privateData.sourceData.followups[0].sourceMonth,'2026-07');assert.equal(august.privateData.sourceData.followups[0].consulted,2);
 pass('原有人数按本月及具体来源月核对，合计校验与保存重开正确');
 const staffContext=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});await staffContext.addCookies(staffCookie.split('; ').map(v=>{const at=v.indexOf('=');return {name:v.slice(0,at),value:v.slice(at+1),url:baseURL};}));const staffPage=await staffContext.newPage();await staffPage.goto(baseURL+'/business/monthly-operations?month=2026-12');await settleBusinessUI(staffPage);await staffPage.getByRole('button',{name:'录入／更正',exact:true}).click();await staffPage.locator('#monthly-private-sheet[open]').waitFor();assert.equal(await staffPage.locator('.ps-followup-entry tbody tr').count(),2);await staffContext.close();
 await go('2026-12');await open();await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);const close=await sheet().getByRole('button',{name:'关闭',exact:true}).boundingBox();assert(close&&close.x>=0&&close.x+close.width<=390);await page.keyboard.press('Escape');await sheet().waitFor({state:'hidden'});await page.setViewportSize({width:1440,height:1000});
 pass('员工与管理员共享录入；390仅核对关闭入口及页面无明显溢出');
 const current=await seedFrozenPrivateMeeting(db,'2026-12','来源月份与本月新增 · 隔离验收');
 for(const [name,version] of [['monthly-new',current.version],['monthly-frozen',frozen.version]] as const){const pdf=await api('/api/meeting-versions/'+version.id+'/pdf',{},200,'POST');assert.equal(pdf.status,'ready');const response=await fetch(baseURL+'/api/meeting-attachments/'+pdf.id,{headers:{Cookie:cookie}});assert.equal(response.status,200);await writeFile(dir+'/process/'+name+'.pdf',Buffer.from(await response.arrayBuffer()));}
 assert.deepEqual((await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,frozen.version.id)))[0].snapshot,snapshot);pass('新旧月会实际生成PDF，旧快照保持');
 assert.deepEqual(errors,[]);await writeFile(dir+'/process/browser-checks.json',JSON.stringify({checks,errors},null,2));
}finally{if(browser)await browser.close();await writeFile(dir+'/process/browser-server.log',fixture.logs());await fixture.stop();}
