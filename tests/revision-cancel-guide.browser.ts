import { resolve as resolvePath } from 'node:path';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {eq} from 'drizzle-orm';
import {startPostgresFixture} from './postgres.fixture';
import {seedLinkPlan,seedLinkPost} from './monthly-plan-links.fixture';
import {admin,employee} from './auth.fixture';
import {fillBusinessDateTime} from './business-datetime.helper';
import {settleBusinessUI} from './business-confirm.helper';
import * as s from '../src/db/schema';

const dir=process.env.REVISION_CANCEL_DIR??'.tools/test-artifacts/revision-cancel-guide',guideOnly=process.env.REVISION_CANCEL_SCOPE==='guide',cancelOnly=process.env.REVISION_CANCEL_SCOPE==='cancel';await mkdir(dir+'/screenshots',{recursive:true});
const clockFile=resolvePath(dir, 'clock.txt');await writeFile(clockFile,'2026-11-09T12:00:00+08:00');
const f=await startPostgresFixture({clockFile,entry:process.env.REVISION_CANCEL_ENTRY}),{db,baseURL}=f;
let browser:any;const checks:string[]=[],errors:string[]=[],screens:string[]=[];
const shot=async(page:any,name:string)=>{await settleBusinessUI(page);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:dir+'/screenshots/'+name+'.png'});screens.push(name);};
async function scrollIdle(page:any){await page.evaluate('() => new Promise(resolve=>{let y=scrollY,stable=0;const frame=()=>{stable=Math.abs(scrollY-y)<.5?stable+1:0;y=scrollY;if(stable>=8)resolve();else requestAnimationFrame(frame);};requestAnimationFrame(frame);})');}
async function atSection(page:any,id:string){await page.waitForFunction((key:string)=>{const section=document.getElementById(key)!,root=document.querySelector<HTMLElement>('[data-usage-guide]')!,offset=parseFloat(root.style.getPropertyValue('--guide-scroll-offset')),top=section.getBoundingClientRect().top;return top>=offset-2&&(top<=offset+4||scrollY+innerHeight>=document.documentElement.scrollHeight-2);},id);await scrollIdle(page);await page.waitForFunction((key:string)=>document.querySelector('[data-usage-guide]')?.getAttribute('data-guide-active')===key,id);}
async function jump(page:any,id:string){
 if(await page.locator('.guide-directory').isVisible())await page.locator('.guide-directory a[href="#'+id+'"]').click();
 else{await page.locator('.guide-directory-toggle').click();await page.locator('#guide-directory-menu:popover-open').waitFor();await page.locator('#guide-directory-menu a[href="#'+id+'"]').click();}
 await page.waitForURL((url:URL)=>url.hash==='#'+id);await atSection(page,id);
 const position=await page.locator('#'+id+' > :is(h2,h3)').first().boundingBox();const toolbar=await page.locator('.business-toolbar').boundingBox();if(!position||!toolbar||position.y<toolbar.y+toolbar.height-1)await page.screenshot({path:dir+'/jump-'+id+'-failure.png'});assert(position&&toolbar&&position.y>=toolbar.y+toolbar.height-1,JSON.stringify({id,position,toolbar,url:page.url()}));
}
try{
 await seedLinkPlan(db);const post=await seedLinkPost(db,'取消新版后继续改帖','2026-10-17T16:00');await db.update(s.operationsContentSchedule).set({actualPublishAt:new Date('2026-10-17T08:00Z')}).where(eq(s.operationsContentSchedule.id,post.schedule.id));
 const cookies:Record<string,any[]>={},cookieStrings:Record<string,string>={};
 for(const account of [admin,employee]){const response=await fetch(baseURL+'/api/auth/sign-in/username',{method:'POST',headers:{Origin:baseURL,'Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(response.status,200);cookieStrings[account.role]=response.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');cookies[account.role]=response.headers.getSetCookie().map(value=>{const pair=value.split(';')[0],split=pair.indexOf('=');return {name:pair.slice(0,split),value:pair.slice(split+1),url:baseURL};});}
 const form=new FormData();for(const [key,value]of Object.entries({sourceScheduleId:post.schedule.id,contentName:'取消新版后继续改帖',revisionSummary:'最初改帖安排',subjectId:'tmua',categoryId:'promotional-handout',plannedPublishAt:'2026-11-14T10:00',promotionStatus:'none',changeReason:'历史版本后续安排'}))form.set(key,value);
 const first=await fetch(baseURL+'/api/operations-content/versions/'+post.version.id+'/revisions',{method:'POST',headers:{Origin:baseURL,Cookie:cookieStrings.admin},body:form});assert.equal(first.status,201,await first.clone().text());const cancelled=await first.json();assert.equal(cancelled.version,1);
 const {chromium}=await import('./playwright.mjs');browser=await chromium.launch({headless:true});
 const pages:Record<string,any>={},contexts:Record<string,any>={};
 const sourceURL=baseURL+'/business/operations-schedule?month=2026-10&row='+post.schedule.id;
 for(const role of ['admin','employee']){
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});contexts[role]=context;await context.addCookies(cookies[role]);const page=await context.newPage();pages[role]=page;page.on('pageerror',(error:Error)=>errors.push(error.message));await page.clock.setFixedTime(new Date('2026-11-09T12:00:00+08:00'));
 }
 const cancelPath='/api/operations-content/'+cancelled.id;
 if(guideOnly){
  const cancel=await fetch(baseURL+cancelPath,{method:'DELETE',headers:{Origin:baseURL,Cookie:cookieStrings.admin,'Content-Type':'application/json'},body:JSON.stringify({reason:'取消原改帖安排'})});
  assert.equal(cancel.status,200);
 }else{
  const cancelURL=baseURL+'/business/operations-schedule?month=2026-11&row='+cancelled.id;
  await pages.employee.goto(cancelURL);
  await pages.employee.locator('#schedule-panel[data-view=detail]').waitFor();
  assert.equal(await pages.employee.locator('.inspector-danger').isVisible(),false,'员工看不到取消入口');

  const manager=pages.admin;
  let deletes=0;
  manager.on('request',(request:any)=>{if(request.method()==='DELETE'&&request.url().endsWith(cancelPath))deletes++;});
  await manager.goto(cancelURL);
  await manager.locator('#schedule-panel[data-view=detail]').waitFor();
  const more=manager.locator('.inspector-danger > summary');
  const disclosure=manager.locator('.schedule-cancel > summary');
  const reason=manager.locator('[data-inspector-cancel-reason]');
  const confirm=manager.locator('[data-inspector-delete]');
  const error=manager.locator('[data-inspector-delete-error]');
  await more.click();
  assert.equal(await reason.isVisible(),false);
  await disclosure.click();
  await confirm.click();
  assert.equal(await error.textContent(),'请填写取消排期的原因。');
  assert.equal(await reason.evaluate((input:HTMLTextAreaElement)=>document.activeElement===input),true);
  assert.equal(deletes,0);
  await reason.fill('取消原改帖安排');
  await manager.locator('[data-inspector-cancel-collapse]').click();
  assert.equal(await reason.isVisible(),false);
  assert.equal(await disclosure.evaluate((summary:HTMLElement)=>document.activeElement===summary),true);
  await disclosure.click();
  assert.equal(await reason.inputValue(),'取消原改帖安排');
  assert.equal(await manager.locator('[data-business-confirm][open]').count(),0);
  await confirm.scrollIntoViewIfNeeded();
  await shot(manager,'admin-cancel-inline-1440');
  await manager.setViewportSize({width:390,height:844});
  await confirm.scrollIntoViewIfNeeded();
  await shot(manager,'admin-cancel-inline-390');
  await manager.setViewportSize({width:1440,height:1000});
  await manager.keyboard.press('Escape');
  await manager.locator('[data-confirm-cancel]').click();
  await manager.locator('[data-business-confirm][open]').waitFor({state:'hidden'});
  assert.equal(await reason.inputValue(),'取消原改帖安排');

  await manager.route('**'+cancelPath,(route:any)=>route.request().method()==='DELETE'
   ?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'取消失败，请重试。'})}):route.continue());
  await confirm.click();
  await manager.getByText('取消失败，请重试。',{exact:true}).waitFor();
  assert.equal(await reason.inputValue(),'取消原改帖安排');
  assert.equal(await manager.locator('[data-business-confirm][open]').count(),0);
  await manager.unroute('**'+cancelPath);

  let resumeCancel!:()=>void;
  const resume=new Promise<void>(resolve=>{resumeCancel=resolve;});
  await manager.route('**'+cancelPath,async(route:any)=>{
   if(route.request().method()==='DELETE')await resume;
   await route.continue();
  });
  const deleting=manager.waitForResponse((response:any)=>response.url().endsWith(cancelPath)&&response.request().method()==='DELETE');
  await confirm.click();
  try{
   await manager.getByRole('button',{name:'正在取消…',exact:true}).waitFor();
   assert.equal(await confirm.isEnabled(),false);
   assert.equal(await manager.locator('[data-inspector-cancel-collapse]').isEnabled(),false);
   await manager.keyboard.press('Escape');
   assert.equal(await manager.locator('[data-business-confirm][open]').count(),0);
   assert.equal(await manager.locator('#schedule-panel').isVisible(),true);
   assert.equal(deletes,2,'一次失败与一次正在提交的真实请求');
  }finally{resumeCancel();}
  const deleted=await deleting;
  assert.equal(deleted.status(),200,await deleted.text());
  await manager.locator('#schedule-panel').waitFor({state:'hidden'});
  await manager.unroute('**'+cancelPath);
  assert.equal(deletes,2,'提交过程中不重复取消');
  const [softCancelled]=await db.select().from(s.operationsContentSchedule).where(eq(s.operationsContentSchedule.id,cancelled.id));
  assert(softCancelled.cancelledAt,'取消排期保留原历史行');
  checks.push('取消原因必填、收起后保留输入、离开可继续编辑、失败保留并真实重试，成功软取消且无额外提交确认；员工入口隐藏');
 }
 for(const role of ['admin','employee']){
  if(guideOnly)continue;
  const page=pages[role];await page.goto(sourceURL);await page.locator('#schedule-panel[data-view=detail]').waitFor();assert.equal(await page.locator('.inspector-danger').isVisible(),false,'有实发时间的排期隐藏取消入口');
  const revise=page.locator('[data-inspector-revise]');await revise.waitFor({state:'visible'});assert(await revise.isEnabled());
  const source=await page.locator('#schedule-page-config').evaluate((node:HTMLElement,id:string)=>JSON.parse(node.textContent!).clientRows.find((r:any)=>r.id===id),post.schedule.id);assert.equal(source.isLatestActiveVersion,true);assert.equal(source.nextVersionNumber,2);
  await shot(page,role+'-restored-1440');if(cancelOnly)continue;await revise.click();await page.locator('#schedule-form').waitFor({state:'visible'});assert.equal((await page.locator('.dialog-version').textContent()).trim(),'V0 → V2');
 }
 if(cancelOnly){
  checks.push('已发隐藏取消入口，取消未发 V1 后原 V0 恢复改帖且继续使用 V2');
  assert.deepEqual(errors,[]);
  await writeFile(dir+'/result.json',JSON.stringify({passed:true,checks,screens,errors,productionWrites:false},null,2));
  console.log(JSON.stringify({passed:true,checks,screens:screens.length}));
 }else{
 if(!guideOnly){await shot(pages.employee,'employee-revision-v2-1440');checks.push('管理员与员工同一已发V0：取消V1后入口恢复、最新有效标识与V2预览一致');
 const page=pages.employee,revision=page.locator('#schedule-form');await revision.locator('[name=revisionSummary]').fill('取消旧安排后重新交付内容');await fillBusinessDateTime(revision,'plannedPublishAt','2026-11-14T10:00');await revision.locator('[type=submit]').click();await revision.locator('[name=changeReason]').waitFor({state:'visible'});await revision.locator('[name=changeReason]').fill('根据本月运营计划重新安排');
 const saving=page.waitForResponse((response:any)=>response.url().endsWith('/revisions')&&response.request().method()==='POST');await revision.locator('[type=submit]').click();const saved=await saving;assert.equal(saved.status(),201,await saved.text());const v2=await saved.json();assert.equal(v2.version,2);await revision.waitFor({state:'hidden'});assert.equal(await page.locator('[data-inspector-revise]').isVisible(),false);await shot(page,'employee-created-v2-1440');
 await pages.admin.reload();await pages.admin.locator('#schedule-panel[data-view=detail]').waitFor();assert.equal(await pages.admin.locator('[data-inspector-revise]').isVisible(),false);
 checks.push('员工真实创建V2，旧V0在管理员刷新后与新未发V2均无改帖入口');
 let navigations=0;page.on('request',(request:any)=>{if(request.isNavigationRequest()&&request.frame()===page.mainFrame())navigations++;});await page.locator('[data-inspector-publication]').click();const publication=page.locator('#publication-form');await publication.waitFor({state:'visible'});await fillBusinessDateTime(publication,'actualPublishAt','2026-11-14T10:00');await publication.locator('[name=publicationUrl]').fill('https://xhslink.cn/o/revision-isolated');await publication.locator('[name=projectDocUrl]').fill('https://example.test/project');
 await page.waitForFunction(()=>document.querySelector('#publication-form')?.getAttribute('data-publication-ready')==='true');await page.waitForFunction(()=>{const host=document.querySelector<HTMLElement>('[data-publication-review-plan]');return host?.hidden||host?.querySelector('[data-review-plan-fields]')?.getAttribute('data-loaded')==='true';});
 const publishing=page.waitForResponse((response:any)=>response.url().endsWith('/publication')&&response.request().method()==='PATCH');await publication.locator('[type=submit]').click();const published=await publishing;assert.equal(published.status(),200,await published.text());await publication.waitFor({state:'hidden'});await page.locator('[data-inspector-revise]').waitFor({state:'visible'});assert.equal(navigations,0);await shot(page,'employee-published-v2-1440');await page.locator('[data-inspector-revise]').click();assert.equal((await page.locator('.dialog-version').textContent()).trim(),'V2 → V3');
 const [staff]=await db.select().from(s.authUser).where(eq(s.authUser.username,employee.username));await db.insert(s.operationsAccountPermission).values({userId:staff.id,operation:'schedule.revise',mode:'disabled'});await page.reload();await page.locator('#schedule-panel[data-view=detail]').waitFor();assert.equal(await page.locator('[data-inspector-revise]').isVisible(),false);checks.push('V2真实发布登记后不重载整页即恢复改帖、预览V3；关闭员工改帖权限后入口仍隐藏');await writeFile(dir+'/revision-checks.json',JSON.stringify({passed:true,checks:[...checks],screens:[...screens],errors:[...errors]},null,2));}
 const guideURL=baseURL+'/business/settings?view=guide';
 for(const role of ['admin','employee']){
  const current=pages[role];await current.goto(guideURL);await settleBusinessUI(current);const expected=['guide-actions','guide-versions','guide-reviews','guide-monthly','guide-types','guide-dates','guide-compare','guide-promotion',...(role==='admin'?['guide-maintain']:[])];assert.deepEqual(await current.locator('[data-guide-section]').evaluateAll((nodes:HTMLElement[])=>nodes.map(n=>n.id)),expected);assert.deepEqual(await current.locator('.guide-directory a').evaluateAll((nodes:HTMLAnchorElement[])=>nodes.map(n=>n.hash.slice(1))),expected);assert.equal(await current.locator('#guide-maintain').count(),role==='admin'?1:0);assert.equal(await current.locator('.settings-views').count(),role==='admin'?1:0);
  await shot(current,role+'-guide-actions-1440');if(role==='employee'){await current.locator('#guide-actions .guide-table').nth(2).screenshot({path:dir+'/screenshots/employee-guide-high-impact-1440.png'});screens.push('employee-guide-high-impact-1440');}await jump(current,'guide-versions');assert.match(await current.locator('#guide-versions').textContent(),/V1未发布并被取消/);await shot(current,role+'-guide-versions-1440');if(role==='employee'){await current.locator('#guide-versions .guide-example').screenshot({path:dir+'/screenshots/employee-guide-cancel-example-1440.png'});screens.push('employee-guide-cancel-example-1440');}
  const documentRoot=await current.locator('[data-usage-guide]').elementHandle();await jump(current,'guide-dates');await current.goBack();await current.waitForURL((url:URL)=>url.hash==='#guide-versions');await atSection(current,'guide-versions');await current.goForward();await current.waitForURL((url:URL)=>url.hash==='#guide-dates');await atSection(current,'guide-dates');assert(await documentRoot.evaluate((node:Element)=>node===document.querySelector('[data-usage-guide]')));
  await current.locator('.guide-directory a[href="#guide-reviews"]').focus();await current.keyboard.press('Enter');await current.waitForURL((url:URL)=>url.hash==='#guide-reviews');await atSection(current,'guide-reviews');assert.equal(await current.evaluate(()=>document.activeElement?.textContent),'日常复盘与保存');if(role==='employee')await shot(current,'employee-guide-reviews-1440');
  await jump(current,'guide-monthly');if(role==='admin')await shot(current,'admin-guide-monthly-1440');await jump(current,role==='admin'?'guide-maintain':'guide-promotion');await shot(current,role+'-guide-end-1440');await current.reload();await scrollIdle(current);await current.waitForFunction((key:string)=>document.querySelector('[data-usage-guide]')?.getAttribute('data-guide-active')===key,role==='admin'?'guide-maintain':'guide-promotion');
 }
 assert.equal((await contexts.employee.request.get(baseURL+'/business/settings?view=permissions')).status(),403);
 const guide=pages.employee;await guide.setViewportSize({width:1024,height:1000});await guide.goto(guideURL);await shot(guide,'employee-guide-actions-1024');await jump(guide,'guide-versions');await shot(guide,'employee-guide-versions-1024');
 await guide.setViewportSize({width:390,height:1000});await guide.goto(guideURL);await guide.locator('.guide-directory-toggle').click();await guide.locator('#guide-directory-menu:popover-open').waitFor();await shot(guide,'employee-guide-directory-390');await guide.keyboard.press('Escape');await jump(guide,'guide-versions');await shot(guide,'employee-guide-versions-390');
 checks.push('说明双角色1440目录顺序、权限边界、取消编号示例、键盘、前后退与刷新锚点；1024和有限390无明显溢出，管理入口仍403');
 assert.deepEqual(errors,[]);await writeFile(dir+'/result.json',JSON.stringify({passed:true,checks,screens,errors,dataSource:'真实隔离PostgreSQL与虚构业务数据，实际Vercel目标包',productionWrites:false},null,2));console.log(JSON.stringify({passed:true,checks,screens:screens.length}));
 }
}catch(error){console.error(f.logs().slice(-4500));if(browser)for(const context of browser.contexts())for(const page of context.pages())await page.screenshot({path:dir+'/failure-'+context.pages().indexOf(page)+'.png'}).catch(()=>{});throw error;}
finally{await browser?.close();await f.stop();}
