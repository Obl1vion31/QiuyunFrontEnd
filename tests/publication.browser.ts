import {prepareMonthlyArrangement} from './monthly-arrangement.fixture';
import {randomUUID} from 'node:crypto';
import {respondToBusinessConfirm} from './business-confirm.helper';
import {businessFetch as fetch} from './business-request.helper';
import { fillBusinessDateTime, checkBusinessDateTime } from './business-datetime.helper';
/** 发布登记、历史空值与月历交互；业务写入仅使用隔离数据库。 */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {eq} from 'drizzle-orm';
import {scheduleWriteVersion} from '../src/db/schedule-write-version';
import {startFixture,admin,employee} from './auth.fixture';
import * as schema from '../src/db/schema';
await mkdir('.tools/test-artifacts/nonpromotion-plans',{recursive:true});
const clockFile=new URL('../.tools/test-artifacts/nonpromotion-plans/publication-clock.txt',import.meta.url).pathname;await writeFile(clockFile,'2026-11-15T12:00:00+08:00');const fixture=await startFixture({clockFile,entry:process.env.PUBLICATION_SERVER_ENTRY}),{db,baseURL}=fixture;let browser:any,lastPage:any;
const time=(date:Date)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date).replace(' ','T');
const now=new Date('2026-11-15T12:00:00+08:00'),future=time(new Date(now.getTime()+3*3600000)),month=time(now).slice(0,7);
const link='https://xhslink.cn/o/4KuczULK8Ja',share=`2026TMUA超完整超全解析来啦！！🤩 所有时区的考试全... ${link} 快戳【小红书】瞧瞧这篇笔记！`;
const form=(input:Record<string,string>)=>{const data=new FormData();for(const [key,value]of Object.entries(input))data.set(key,value);return data;};
async function login(account:typeof admin|typeof employee){const r=await fetch(baseURL+'/api/auth/sign-in/username',{method:'POST',headers:{Origin:baseURL,'Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(r.status,200);return r.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ')}
async function call(path:string,method:string,cookie:string,input?:Record<string,string>,expected=200){const r=await fetch(baseURL+path,{method,headers:{Origin:baseURL,Cookie:cookie,Accept:'application/json'},body:input?form(input):undefined});const data=await r.json();assert.equal(r.status,expected,`${path}: ${JSON.stringify(data)}`);return data;}
try{
 const staff=await login(employee),boss=await login(admin);
 const groupId=randomUUID(),items=Array.from({length:32},()=>({id:randomUUID(),groupId,week:3,kind:'new' as const,scheduleId:null}));let nextItem=0;
 const monthly=await prepareMonthlyArrangement(db as any,baseURL,boss,{content:{groups:[{id:groupId,annualPlanId:null,annualVersion:null,name:'TMUA 发布登记回归',subjectId:'tmua',categoryId:'temporary',quantity:32,note:'隔离样本',reason:'月会预排期'}],items}});
 async function create(name:string){return (await call('/api/operations-content','POST',staff,{contentName:name,subjectId:'tmua',categoryId:'temporary',plannedPublishAt:future,projectDocUrl:'',promotionStatus:'none',monthlyPlanId:monthly.planId,monthlyPlanItemId:items[nextItem++].id,monthlyExpectedRevision:'1',monthlyRequestId:randomUUID()},201)).id as string;}
 const cases:Array<{id:string;state:string;promoted:boolean;name:string}>=[];
 for(const promoted of [false,true])for(const state of ['on_time','delayed','pending']){
  const planned=new Date(`${month}-${String(cases.length<3?5:5+cases.length).padStart(2,'0')}T10:00:00+08:00`);
  const name=cases.length===0?'虚构短标题':`虚构月历 ${promoted?'推广':'非推广'} ${state} `+'用于检查长名称单行省略和详情全文保留'.repeat(4);
  const [content]=await db.insert(schema.operationsContent).values({}).returning();
  const [version]=await db.insert(schema.operationsContentVersion).values({contentId:content.id,versionNumber:0,workType:'new',contentName:name,subjectId:'tmua',categoryId:'temporary',projectDocUrl:'https://fictional.example.test/doc'}).returning();
  const [schedule]=await db.insert(schema.operationsContentSchedule).values({contentVersionId:version.id,plannedPublishAt:planned,actualPublishAt:state==='pending'?null:new Date(planned.getTime()+(state==='delayed'?9:1)*3600000),completionStatus:state,isPromoted:promoted,promotionStatus:promoted?(state==='pending'?'pending':'awaiting_promotion'):'none'}).returning();
  cases.push({id:schedule.id,state,promoted,name});
 }
 await create('虚构正常待发');
 const id=await create('虚构未来发布'),endpoint=`/api/operations-content/${id}`;
 const readVersion=async()=>{const [row]=await db.select({value:scheduleWriteVersion}).from(schema.operationsContentSchedule).innerJoin(schema.operationsContentVersion,eq(schema.operationsContentVersion.id,schema.operationsContentSchedule.contentVersionId)).innerJoin(schema.operationsContent,eq(schema.operationsContent.id,schema.operationsContentVersion.contentId)).where(eq(schema.operationsContentSchedule.id,id));return row.value;};
 const sent={expectedWriteVersion:await readVersion(),actualPublishAt:future,publicationUrl:share,projectDocUrl:'https://fictional.example.test/project',expectedPlanRevision:'0',expectedPublicationRevision:'0'};
 await call(endpoint+'/publication','PATCH',staff,{...sent,publicationUrl:''},422);
 await call(endpoint+'/publication','PATCH',staff,{...sent,publicationUrl:'https://xhslink.cn.evil.test/o/abc'},422);
 await call(endpoint+'/workflow?actual='+encodeURIComponent(future),'GET',staff);
 await call(endpoint+'/publication','PATCH',staff,sent);
 let w=await call(endpoint+'/workflow','GET',staff);assert.equal(w.publicationState,'published');assert.equal(w.schedule.publicationUrl,link);assert.equal(w.schedule.actualPublishAt,new Date(future+':00+08:00').toISOString());assert.equal(w.publicationReservations.length,0);
 // 新一轮编辑先读取版本；以下并发请求复用同一读取，不能各自获取最新凭据。
 sent.expectedWriteVersion=await readVersion();
 await call(endpoint+'/publication','PATCH',staff,{...sent,expectedPublicationRevision:'1',actualPublishAt:time(new Date(now.getTime()+7200000)),correctionReason:'员工回改'},403);
 const races=await Promise.all(['abc','def'].map(key=>fetch(baseURL+endpoint+'/publication',{method:'PATCH',headers:{Origin:baseURL,Cookie:staff},body:form({...sent,expectedPublicationRevision:'1',publicationUrl:'https://xhslink.com/o/'+key})})));
 assert.deepEqual(races.map(r=>r.status).sort(),[200,409]);
 for(const cookie of [staff,boss]){
  await call(endpoint+'/publication-reservations','POST',cookie,{},410);
  await call(endpoint+'/publication-reservations/00000000-0000-0000-0000-000000000000','PATCH',cookie,{action:'approve'},410);
 }
 const notices=await call('/api/business-notifications','GET',staff);assert.equal(notices.reservationApprovals,0);assert.equal(notices.publicationDue,0);
 assert.equal((await fetch(baseURL+endpoint+'/publication',{method:'PATCH',headers:{Origin:baseURL}})).status,401);
 assert.equal((await fetch(baseURL+endpoint+'/publication',{method:'PATCH',headers:{Cookie:staff,Origin:'https://foreign.example.test'}})).status,403);
 const playwright=await import(process.env.PLAYWRIGHT_MODULE||new URL('../.tools/tooling/node_modules/playwright/index.mjs',import.meta.url).href);browser=await playwright.chromium.launch({headless:true});await mkdir('.tools/test-artifacts',{recursive:true});
 const errors:string[]=[];
 async function pageFor(cookie:string,width:number){const context=await browser.newContext({viewport:{width,height:1000},locale:'zh-CN',reducedMotion:'reduce'});await context.addCookies(cookie.split('; ').map(pair=>({name:pair.slice(0,pair.indexOf('=')),value:pair.slice(pair.indexOf('=')+1),url:baseURL})));const page=await context.newPage();lastPage=page;await page.clock.setFixedTime(now);page.on('pageerror',(error:Error)=>errors.push(error.message));return {context,page};}
 for(const width of [1440,390,320]){
  const {context,page}=await pageFor(staff,width);
  await page.goto(baseURL+'/business/operations-schedule');await page.locator('.calendar').waitFor();assert.equal(await page.locator('.arrangement-content>.table-wrap').count(),0);const display=page.getByRole('navigation',{name:'显示方式',exact:true});assert.deepEqual(await display.locator('a').allTextContents(),['月历','台账']);assert.equal(await display.locator('[aria-current=page]').innerText(),'月历');const stats=await page.locator('.status-strip strong').evaluateAll((nodes:HTMLElement[])=>nodes.map(node=>({font:getComputedStyle(node).fontFamily,size:parseFloat(getComputedStyle(node).fontSize),weight:getComputedStyle(node).fontWeight,figures:getComputedStyle(node).fontVariantNumeric})));assert.ok(stats.length>0);assert.ok(stats.every((item:any)=>item.font.includes('system-ui')&&!item.font.includes('monospace')&&item.size>=20&&item.size<=24&&item.weight==='500'&&item.figures.includes('tabular-nums')),'核心统计使用共享字体和等宽数字');assert.equal(await page.locator('#publicationMode').count(),0);
  assert.equal(await page.getByText('预约待审',{exact:true}).count(),0);assert.equal(await page.getByText('到点待确认',{exact:true}).count(),0);
  for(const item of cases){
   const row=page.locator(`[data-inspect-id="${item.id}"]`);assert.match(await row.getAttribute('class'),new RegExp('publish-'+(item.state==='pending'?'missing':item.state)));assert.equal(await row.locator('.promotion-identity').innerText(),item.promoted?'推广':'非推广');
   assert.ok((await row.getAttribute('aria-label')).includes(item.name));assert.ok((await row.getAttribute('title')).includes(item.name));
   assert.equal(await row.locator('small').count(),0);assert.equal(await row.locator(':scope > span').count(),2);
   const box=await row.locator('.calendar-item-name>span').evaluate((node:HTMLElement)=>({height:node.getBoundingClientRect().height,lineHeight:parseFloat(getComputedStyle(node).lineHeight),clipped:node.scrollHeight>node.clientHeight,clamp:getComputedStyle(node).webkitLineClamp}));
   assert.ok(box.height<=box.lineHeight*2+1,'标题最多两行');if(item.name.length>30){assert.equal(box.clipped,true);assert.equal(box.clamp,'2');}
   assert.ok(await row.evaluate((n:HTMLElement)=>n.scrollWidth<=n.clientWidth),'文字与元信息不越过卡片');
  }
  assert.equal(await page.locator(`[data-calendar-day="${month}-05"] .calendar-item`).count(),3);
  const colors=await page.locator('.calendar-item').evaluateAll((rows:HTMLElement[])=>Object.fromEntries(['on_time','delayed','pending','missing'].map(key=>[key,getComputedStyle(rows.find(row=>row.classList.contains('publish-'+key))!).backgroundColor])));
  assert.equal(new Set(Object.values(colors)).size,4);await page.screenshot({path:`.tools/test-artifacts/compact-calendar-${width}.png`,fullPage:true});
  if(width===1440){await page.locator(`[data-calendar-new="${month}-19"]`).focus();await page.keyboard.press('Enter');await page.locator('#schedule-panel[open][data-view=form] #schedule-dialog').waitFor();assert.equal(await page.locator('#plannedPublishDate').inputValue(),month+'-19');await page.locator('[data-close]').first().click();}
  const blank=page.locator(`[data-calendar-day="${month}-01"]`);await blank.click({position:{x:6,y:6}});await page.locator('#schedule-panel[open][data-view=form] #schedule-dialog').waitFor();assert.equal(await page.locator('#plannedPublishDate').inputValue(),month+'-01');await page.locator('[data-close]').first().click();
  await page.locator('[data-calendar-new]').filter({hasText:'20'}).click();await page.locator('#schedule-panel[open][data-view=form] #schedule-dialog').waitFor();assert.equal(await page.locator('#plannedPublishDate').inputValue(),month+'-20');assert.equal(await page.locator('#plannedPublishTime').inputValue(),'09:00');
  await page.locator('#contentName').fill(`虚构日历新建 ${width}`);await page.locator('#subjectId').selectOption('tmua');await page.locator('#categoryId').selectOption('temporary');await page.locator('#plannedPublishTime').fill('12:00');
  await page.locator('[data-monthly-source]').selectOption(items[nextItem++].id);
  const reloaded=page.waitForFunction(()=>document.querySelector<HTMLDialogElement>('#schedule-panel')?.dataset.view==='detail');
  const created=page.waitForResponse((r:any)=>r.url().endsWith('/api/operations-content')&&r.request().method()==='POST');await page.locator('#schedule-form button[type=submit]').click();if(width!==1440)await respondToBusinessConfirm(page,true);assert.equal((await created).status(),201);await reloaded;await page.waitForLoadState('networkidle');
  const [createdRow]=await db.select({id:schema.operationsContentSchedule.id}).from(schema.operationsContentSchedule).innerJoin(schema.operationsContentVersion,eq(schema.operationsContentVersion.id,schema.operationsContentSchedule.contentVersionId)).where(eq(schema.operationsContentVersion.contentName,`虚构日历新建 ${width}`));const createdId=createdRow.id;
  const fresh=await call(`/api/operations-content/${createdId}/workflow`,'GET',staff);assert.equal(fresh.schedule.plannedPublishAt,new Date(month+'-20T12:00:00+08:00').toISOString());
  // 点击已有条目只打开详情；旧帖子链接区域和表单留空。
  assert.equal(await page.locator('#schedule-dialog').evaluate((node:HTMLDialogElement)=>Boolean(node.closest('dialog')?.open&&!node.hidden)),false,'新建保存后对话框已关闭');
  await page.locator('[data-close-inspector]').click();await page.locator('#schedule-panel').waitFor({state:'hidden'});
  await page.locator(`[data-inspect-id="${cases[0].id}"]`).click();await page.locator('[data-inspector].is-open').waitFor();assert.equal(await page.locator('#schedule-dialog').evaluate((node:HTMLDialogElement)=>Boolean(node.closest('dialog')?.open&&!node.hidden)),false);
  assert.equal(await page.locator('[data-inspector-name]').innerText(),cases[0].name);
  assert.equal(await page.locator('.calendar-item-name').evaluateAll((nodes:HTMLElement[])=>nodes.every(node=>node.getBoundingClientRect().height<=parseFloat(getComputedStyle(node).lineHeight)*2+1)),true,'详情打开后标题最多两行且保持完整可访问名称');
  assert.match(await page.locator('[data-inspector-post]').innerText(),/帖子链接.*未登记/s);assert.equal(await page.locator('[data-inspector-post]').getAttribute('aria-disabled'),'true');assert.equal(await page.locator('[data-inspector-post]').getAttribute('href'),null);
  const sheetGeometry=(selector:string)=>page.locator(selector).evaluate((node:HTMLElement)=>{
   const header=node.querySelector('.dialog-head')!,body=node.querySelector('.sheet-body')!,footer=node.querySelector('.dialog-actions')!;
   const rects=[node,header,footer].map(element=>{const rect=element.getBoundingClientRect();return [rect.x,rect.y,rect.width,rect.height]});
   return {rects,color:getComputedStyle(header).backgroundColor,scrolling:getComputedStyle(body).overflowY};
  });
  await page.locator('[data-inspector-edit]').click();await page.locator('#schedule-panel[open][data-view=form] #schedule-dialog').waitFor();
  const editGeometry=await sheetGeometry('#schedule-dialog');assert.equal(editGeometry.scrolling,'auto');assert.equal(editGeometry.color,'rgba(16, 36, 62, 0.94)');
  const fieldBoxes=await page.locator('#schedule-dialog').evaluate((node:HTMLElement)=>Object.fromEntries(['contentName','subjectId','categoryId','plannedPublishDate','plannedPublishTime','projectDocUrl'].map(id=>{const input=node.querySelector('#'+id)!;const rect=input.getBoundingClientRect();return [id,{x:rect.x,y:rect.y,width:rect.width,height:rect.height}]})));
  assert.equal(fieldBoxes.contentName.width,fieldBoxes.projectDocUrl.width);
  assert.equal(fieldBoxes.subjectId.y,fieldBoxes.categoryId.y);assert.equal(fieldBoxes.subjectId.width,fieldBoxes.categoryId.width);
  await checkBusinessDateTime(page.locator('#schedule-form [data-datetime-name=plannedPublishAt]'));assert.equal(fieldBoxes.plannedPublishDate.y,fieldBoxes.plannedPublishTime.y);assert.equal(fieldBoxes.plannedPublishDate.width,fieldBoxes.plannedPublishTime.width);
  assert.ok(fieldBoxes.plannedPublishDate.y>fieldBoxes.subjectId.y);assert.ok(fieldBoxes.projectDocUrl.y>fieldBoxes.plannedPublishDate.y);
  assert.ok(Object.values(fieldBoxes).every((box:any)=>box.height===40),'表单输入规格一致 '+JSON.stringify(fieldBoxes));
  assert.equal(await page.locator('#schedule-dialog [role=group] input[type=checkbox]').count(),2);
  await page.locator('#schedule-dialog .sheet-body').evaluate((node:HTMLElement)=>{node.scrollTop=node.scrollHeight;});
  assert.deepEqual((await sheetGeometry('#schedule-dialog')).rects,editGeometry.rects,'编辑表单滚动不移动头部或操作区');
  await page.screenshot({path:`.tools/test-artifacts/control-sheet-edit-${width}.png`});
  await page.locator('#schedule-dialog footer [data-close]').click();
  await page.locator('[data-inspector-publication]').click();await page.locator('#schedule-panel[open][data-view=publication] #publication-dialog').waitFor();assert.equal(await page.locator('#publicationUrl').inputValue(),'');assert.equal(await page.locator('#publicationUrl').getAttribute('required'),'');assert.equal(await page.locator('#publicationActualPublishAt').isDisabled(),true);
  assert.deepEqual(await sheetGeometry('#publication-dialog'),editGeometry,'编辑排期与发布登记共用抽屉、头部和底部几何');
  await checkBusinessDateTime(page.locator('#publication-form [data-datetime-field]'));const requiredMark=await page.locator('#publicationUrl').locator('..').locator('label').evaluate((node:HTMLElement)=>({labelY:node.getBoundingClientRect().y,markY:node.querySelector('b')!.getBoundingClientRect().y}));if(await page.locator('[data-publication-link-required]').isVisible())assert.ok(Math.abs(requiredMark.labelY-requiredMark.markY)<=5,'必填标记与标签同行');assert.equal(await page.locator('#actualPublishDate').isDisabled(),true);assert.equal(await page.locator('#actualPublishTime').isDisabled(),true);
  await page.locator('#publicationUrl').evaluate((node:HTMLElement)=>{node.style.minHeight='1100px';});await page.locator('#publication-dialog .sheet-body').evaluate((node:HTMLElement)=>{node.scrollTop=node.scrollHeight;});
  assert.deepEqual(await sheetGeometry('#publication-dialog'),editGeometry,'长表单操作区始终固定在底部');await page.locator('#publicationUrl').evaluate((node:HTMLElement)=>node.style.minHeight='');
  await page.screenshot({path:`.tools/test-artifacts/control-sheet-publication-${width}.png`});
  assert.doesNotMatch(await page.locator('#publication-dialog').innerText(),/初始化|豁免|补链|缺少链接/);await page.locator('[data-close-publication]').first().click();await page.locator('#schedule-panel').waitFor({state:'hidden'});
  // 月历筛选保持月历并真正筛选；台账和月份切换仍可用。
  await page.locator('[aria-label="排期状态视角"] a').filter({hasText:'已发布'}).click();await page.waitForURL(/status=published/);await page.waitForFunction(()=>!document.querySelector('.calendar-item.publish-pending'));assert.equal(await page.locator('.calendar').count(),1);assert.equal(await page.locator('.calendar-item.publish-pending').count(),0);
  await page.locator('[aria-label="排期状态视角"] a').filter({hasText:'待发布'}).click();await page.waitForURL(/status=pending/);await page.waitForFunction(()=>!document.querySelector('.calendar-item.publish-on_time,.calendar-item.publish-delayed'));assert.equal(await page.locator('.calendar-item.publish-on_time,.calendar-item.publish-delayed').count(),0);
  await display.getByRole('link',{name:'台账',exact:true}).click();await page.waitForURL(/display=ledger/);assert.equal(await page.locator('.arrangement-content>.table-wrap>table').count(),1);await page.screenshot({path:`.tools/test-artifacts/calendar-ledger-${width}.png`});await display.getByRole('link',{name:'月历',exact:true}).click();await page.waitForURL(/display=calendar/);await page.locator('.calendar').waitFor();assert.equal(await display.locator('[aria-current=page]').innerText(),'月历');await page.screenshot({path:`.tools/test-artifacts/calendar-return-${width}.png`});
  const newId=await create(`虚构分享登记 ${width}`);await page.goto(baseURL+`/business/operations-schedule?row=${newId}`);
  assert.equal(await page.locator('[data-inspector-publication]').isEnabled(),true);const actionTypes=await page.locator('.business-inspector-actions button').evaluateAll((nodes:HTMLElement[])=>nodes.filter(node=>node.getBoundingClientRect().height>0).map(node=>({height:node.getBoundingClientRect().height,font:getComputedStyle(node).fontFamily,size:getComputedStyle(node).fontSize,weight:getComputedStyle(node).fontWeight,background:getComputedStyle(node).backgroundColor})));assert.ok(actionTypes.every((item:any)=>item.height===40&&item.size==='14px'&&item.weight==='500'&&item.font.includes('system-ui')),JSON.stringify(actionTypes));assert.equal(actionTypes[0].background,'rgb(49, 95, 214)');
await page.locator('[data-inspector-publication]').click();await checkBusinessDateTime(page.locator('#publication-form [data-datetime-field]'));
  const newRequiredMark=await page.locator('label[for=publicationUrl]').evaluate((node:HTMLElement)=>({y:node.getBoundingClientRect().y,mark:node.querySelector('b')!.getBoundingClientRect().y}));assert.ok(Math.abs(newRequiredMark.y-newRequiredMark.mark)<=5,'必填标记与字段标签同行');
  await page.locator('#actualPublishDate').fill(future.slice(0,10));assert.equal(await page.locator('#actualPublishTime').evaluate((node:HTMLInputElement)=>node.validity.valueMissing),true,'缺少时间不能提交完整日期时间');assert.equal(await page.locator('#publicationActualPublishAt').inputValue(),'');
  await page.locator('#actualPublishTime').evaluate((node:HTMLInputElement)=>{node.value='00:00';node.dispatchEvent(new Event('change',{bubbles:true}));});assert.equal(await page.locator('#publicationActualPublishAt').inputValue(),future.slice(0,10)+'T00:00','原生选择器仅 change 也同步午夜');
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.unsaved),'true','选择器 change 同步未保存保护');
  await fillBusinessDateTime(page,'actualPublishAt',future);await page.locator('#publicationUrl').fill(share);await page.locator('#publicationProjectDocUrl').fill('https://fictional.example.test/project');assert.equal(await page.locator('#publicationUrl').evaluate((node:HTMLTextAreaElement)=>node.validity.customError),false,'有效的分享短链不显示链接错误');
  await page.waitForFunction(()=>document.querySelector('[data-publication-delay-days]')?.getAttribute('data-ready')==='true');
  {const answered=respondToBusinessConfirm(page);await page.keyboard.press('Escape');await answered;}assert.equal(await page.locator('#publication-dialog').evaluate((node:HTMLDialogElement)=>Boolean(node.closest('dialog')?.open&&!node.hidden)),true);
  await page.route(`**/api/operations-content/${newId}/publication`,(route:any)=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'虚构连接失败'})}));await page.locator('#publication-form button[type=submit]').click();await page.locator('[data-publication-message]').getByText('虚构连接失败').waitFor();assert.equal(await page.locator('#publicationUrl').inputValue(),share);assert.equal(await page.locator('#publicationActualPublishAt').inputValue(),future);await page.unroute(`**/api/operations-content/${newId}/publication`);
  await page.screenshot({path:`.tools/test-artifacts/unified-publication-${width}.png`});
  const saved=page.waitForResponse((r:any)=>r.url().endsWith(`/api/operations-content/${newId}/publication`)&&r.request().method()==='PATCH'),publishedNavigation=page.waitForFunction(()=>document.querySelector('#schedule-panel')?.getAttribute('data-view')==='detail');await page.locator('#publication-form button[type=submit]').click();assert.equal((await saved).status(),200);await publishedNavigation;await page.waitForLoadState('networkidle');
  w=await call(`/api/operations-content/${newId}/workflow`,'GET',staff);assert.equal(w.schedule.publicationUrl,link);assert.equal(w.publicationState,'published');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.goto(baseURL+`/business/operations-schedule?row=${cases[3].id}`);await page.locator('[data-inspector-edit]').click();await page.locator('#schedule-panel[open][data-view=form] #schedule-dialog').waitFor();
  assert.equal(await page.locator('#schedule-form [name=isPromoted]').isChecked(),true);assert.equal(await page.locator('[data-promotion-preview]').isVisible(),true,'独立的当前推广阶段仍然可见');
  await page.locator('[data-close]').first().click();
  await page.locator('#schedule-panel').waitFor({state:'hidden'});await page.locator('[data-module-id=annual-plan]').click();await page.waitForURL('**/business/annual-plan');await page.waitForLoadState('networkidle');
  await context.close();
 }
 const {context:adminContext,page:adminPage}=await pageFor(boss,1440);
 await adminPage.goto(baseURL+`/business/operations-schedule?row=${id}`);await adminPage.locator('[data-inspector-publication]').click();assert.equal(await adminPage.locator('#publicationActualPublishAt').isDisabled(),true);
 await adminPage.locator('[name=correctTime]').check();assert.equal(await adminPage.locator('#publicationActualPublishAt').isDisabled(),false);await fillBusinessDateTime(adminPage,'actualPublishAt',time(new Date(now.getTime()+7200000)));await adminPage.locator('#publicationCorrectionReason').fill('核对平台后更正发布时间');
 await adminPage.waitForFunction(()=>document.querySelector('[data-publication-delay-days]')?.getAttribute('data-ready')==='true');
 const corrected=adminPage.waitForResponse((r:any)=>r.url().endsWith(endpoint+'/publication')&&r.request().method()==='PATCH');await adminPage.locator('#publication-form button[type=submit]').click();assert.equal((await corrected).status(),200);
 w=await call(endpoint+'/workflow','GET',staff);assert.equal(w.publicationHistory[0].reason,'核对平台后更正发布时间');await adminContext.close();
 assert.deepEqual(errors,[]);console.log('通过：统一未来发布、完整分享文案、旧链接留空、旧预约停用、权限及并发与管理员更正；1440／390／320px 默认月历、双色状态、筛选、日期新建、未保存与失败保护。');
}catch(error){if(lastPage&&!lastPage.isClosed()){console.error(await lastPage.evaluate(()=>({view:document.querySelector('#schedule-panel')?.getAttribute('data-view'),closing:document.querySelector('#schedule-panel')?.getAttribute('data-closing'),inspector:document.querySelector('[data-inspector]')?.getAttribute('data-closing'),dirty:document.querySelector('[data-inspector]')?.getAttribute('data-dirty'),confirm:document.querySelector('[data-business-confirm][open]')?.textContent,feedback:document.querySelector('.schedule-save-result')?.textContent,animations:document.querySelector('#schedule-panel')?.getAnimations({subtree:true}).map(a=>({state:a.playState,target:(a.effect as KeyframeEffect)?.target?.nodeName}))})));await lastPage.screenshot({path:'.tools/test-artifacts/publication-failure.png'}).catch(()=>{});}console.error(fixture.logs().slice(-4000));throw error}finally{await browser?.close();await fixture.stop()}
