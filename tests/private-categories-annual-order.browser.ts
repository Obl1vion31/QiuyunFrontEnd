import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {and,eq} from 'drizzle-orm';
import {startPostgresFixture} from './postgres.fixture';
import {admin,employee} from './auth.fixture';
import {settleBusinessUI,respondToBusinessConfirm} from './business-confirm.helper';
import {seedPrivateSources,seedFrozenPrivateMeeting} from './private-sources.fixture';
import {readContentConfigurations,saveContentConfiguration} from '../src/db/content-config';
import {annualOrderFingerprint,readAnnualOrder} from '../src/db/annual-plan-order';
import * as s from '../src/db/schema';

const dir=process.env.CATEGORY_ORDER_DIR!;assert(dir);await mkdir(dir+'/final',{recursive:true});await mkdir(dir+'/process',{recursive:true});
const clockFile=dir+'/clock.txt';await writeFile(clockFile,'2026-12-06T15:00:00+08:00');
const fixture=await startPostgresFixture({clockFile,entry:'tests/vercel-server.fixture.mjs'}),{db,baseURL}=fixture;
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE!);let browser:any,page:any,cookie='',staffCookie='';const checks:string[]=[],errors:string[]=[];
const mark=(name:string)=>{checks.push(name);console.log('PASS '+name);};
async function login(actor:typeof admin|typeof employee){const r=await fetch(baseURL+'/api/auth/sign-in/username',{method:'POST',headers:{Origin:baseURL,'Content-Type':'application/json'},body:JSON.stringify(actor)});assert.equal(r.status,200);return r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');}
async function api(path:string,body?:unknown,status=200,method='PATCH',auth=cookie){const r=await fetch(baseURL+path,{method:body===undefined?'GET':method,headers:{Origin:baseURL,Cookie:auth,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=await r.json();assert.equal(r.status,status,JSON.stringify({path,result}));return result;}
async function screen(name:string){await page.mouse.move(0,0);await settleBusinessUI(page);await page.screenshot({path:dir+'/final/'+name+'.png'});}
async function go(path:string){await page.goto(baseURL+path);await settleBusinessUI(page);}
const group=()=>page.locator('[data-section="subject:interview"]');
const domOrder=():Promise<string[]>=>group().locator(':scope > [data-row-id]').evaluateAll((nodes:HTMLElement[])=>nodes.map(n=>n.dataset.rowId));
async function dragRow(from:string,to:string,capture=false,reduce=false){
 const handle=group().locator(`[data-row-id="${from}"] [data-order-handle]`),target=group().locator(`[data-row-id="${to}"] .section-cell`);const a=await handle.boundingBox(),b=await target.boundingBox();assert(a&&b);
 await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();await page.mouse.move(a.x+a.width/2,a.y+a.height/2+7);await page.mouse.move(a.x+a.width/2,b.y+b.height/2,{steps:10});
 await page.locator('.annual-row-drag-overlay').waitFor();
 const expectedBar=await group().locator(`[data-row-id="${from}"] .time-block`).first().evaluate((node:HTMLElement)=>getComputedStyle(node).backgroundImage);assert.equal(await page.locator('.annual-row-drag-overlay .time-block').first().evaluate((node:HTMLElement)=>getComputedStyle(node).backgroundImage),expectedBar);
 assert.equal(await page.locator('.annual-row-drag-overlay .annual-subject-name').count(),0);assert.equal(await page.locator('.annual-row-drag-overlay [data-order-handle]').evaluate((node:HTMLElement)=>getComputedStyle(node).borderTopColor),'rgba(0, 0, 0, 0)');
 const motion=await page.locator('.annual-row-drag-overlay').evaluate((node:HTMLElement)=>({shadow:getComputedStyle(node).boxShadow,animations:node.getAnimations().map(a=>a.effect?.getComputedTiming().duration)}));assert.notEqual(motion.shadow,'none');
 if(reduce)assert.equal(motion.animations.length,0);
 if(capture){await writeFile(dir+'/process/drag-motion.json',JSON.stringify(motion));await page.screenshot({path:dir+'/final/06-六点拖动与轻动效.png'});}
 await page.mouse.up();await page.locator('.annual-row-drag-overlay').waitFor({state:'hidden'});await settleBusinessUI(page);
}
async function currentOrder(year=2026,sectionKey='subject:interview'){const rows=await readAnnualOrder(db,year,sectionKey);return {sectionKey,orderedIds:rows.map(row=>row.id),expectedFingerprint:annualOrderFingerprint(rows)};}
const rowInput=(name:string,subject='interview',active=true)=>({year:2026,sectionKey:'subject:'+subject,sectionLabel:(subject==='interview'?'面试课':'TMUA')+' 细致规划',subjectId:subject,rowName:name,categoryId:subject==='interview'?'interview-course':'small-class-or-tutoring',note:'隔离验收规划',sortOrder:9999,isActive:active,blocks:[{startSlot:1,endSlot:4,label:name,note:'内容准备与推广',promotionRanges:[{startSlot:1,endSlot:2}],sortOrder:0}],links:[{label:'SOP',url:'https://example.test/sop/'+encodeURIComponent(name),sortOrder:0}],changeSummary:'隔离验收'});
try{
 await seedPrivateSources(db);cookie=await login(admin);staffCookie=await login(employee);
 const [actor]=await db.select({id:s.authUser.id,username:s.authUser.username,role:s.authUser.role}).from(s.authUser).where(eq(s.authUser.username,admin.username));
 const legacy=await seedFrozenPrivateMeeting(db,'2026-10','10月月例会 · 分类调整前归档');const frozen=structuredClone(legacy.snapshot);
 const configs=await readContentConfigurations(db),cfg=configs.configurations.find(c=>c.subjectId==='interview')!;
 assert.deepEqual(cfg.config.purposes.map(p=>p.name),['课程','讲义','模考','真题','临时']);
 const categoryId='category-'+randomUUID();
 await saveContentConfiguration(db,{subjectId:'interview',expectedRevision:cfg.revision,config:{...cfg.config,types:[...cfg.config.types,{id:categoryId,name:'面试课真题',defaultOperationType:'promotion_then_continuous',purposeId:'real-question'}]}},actor);
 const [content]=await db.insert(s.operationsContent).values({operationType:'promotion_then_continuous'}).returning();
 const [version]=await db.insert(s.operationsContentVersion).values({contentId:content.id,contentName:'面试课真题 · 隔离验收',versionNumber:0,workType:'new',subjectId:'interview',categoryId:'temporary',projectDocUrl:'https://example.test/question'}).returning();
 const at=new Date('2026-11-20T10:00:00+08:00');const [schedule]=await db.insert(s.operationsContentSchedule).values({contentVersionId:version.id,plannedPublishAt:at,actualPublishAt:at,isPromoted:true,promotionStatus:'ended',completionStatus:'on_time'}).returning();
 const [campaign]=await db.insert(s.operationsPromotionCampaign).values({scheduleId:schedule.id,startedOn:'2026-11-20',initialStage:'testing',currentStage:null,currentStatus:'ended',endedOn:'2026-11-30'}).returning();
 await db.insert(s.operationsPromotionDailyMetric).values({campaignId:campaign.id,metricDate:'2026-11-20',dailyStatus:'active',stageTypeSnapshot:'testing',actualStatusSnapshot:'testing',sourceStageStartedOn:'2026-11-20',spend:'1074.49',platformOpenCount:0,actualOpenCount:0,platformLeadCount:0,actualLeadCount:0,reviewDecision:'ended'});
 const old=await api('/api/monthly-operations?month=2026-11');assert.equal(old.privateData.subjects.find((r:any)=>r.id==='interview').demands.find((r:any)=>r.demand==='temporary').spend,1074.49);
 // 真实零投放也必须出现；不能把 spend===0 当成没有记录。
 const [zeroContent]=await db.insert(s.operationsContent).values({operationType:'promotion_only'}).returning();const [zeroVersion]=await db.insert(s.operationsContentVersion).values({contentId:zeroContent.id,contentName:'零消耗临时帖 · 隔离验收',versionNumber:0,workType:'new',subjectId:'interview',categoryId:'temporary',projectDocUrl:'https://example.test/zero'}).returning();
 const [zeroSchedule]=await db.insert(s.operationsContentSchedule).values({contentVersionId:zeroVersion.id,plannedPublishAt:at,actualPublishAt:at,isPromoted:true,promotionStatus:'ended',completionStatus:'on_time'}).returning();const [zeroCampaign]=await db.insert(s.operationsPromotionCampaign).values({scheduleId:zeroSchedule.id,startedOn:'2026-11-20',initialStage:'testing',currentStage:null,currentStatus:'ended',endedOn:'2026-11-20'}).returning();await db.insert(s.operationsPromotionDailyMetric).values({campaignId:zeroCampaign.id,metricDate:'2026-11-20',dailyStatus:'active',stageTypeSnapshot:'testing',actualStatusSnapshot:'testing',sourceStageStartedOn:'2026-11-20',spend:'0',platformOpenCount:0,actualOpenCount:0,platformLeadCount:0,actualLeadCount:0,reviewDecision:'ended'});
 await db.update(s.operationsContentVersion).set({categoryId}).where(eq(s.operationsContentVersion.id,version.id));
 let monthly=await api('/api/monthly-operations?month=2026-11');assert.equal(monthly.privateData.totalSpend,old.privateData.totalSpend);assert.equal(monthly.privateData.subjects.find((r:any)=>r.id==='interview').demands.find((r:any)=>r.demand==='real-question').spend,1074.49);assert(monthly.privateData.promotionFactKeys.includes('interview:temporary'));
 const manual={schemaVersion:2,promotion:[...monthly.privateData.promotionRows,{subjectId:'interview',demand:'mock',added:0,consulted:0,converted:0}],nonPromotion:[],note:'隔离验收'};
 await api('/api/monthly-private-data',{month:'2026-11',expectedRevision:-1,data:manual});
 assert.deepEqual((await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,legacy.version.id)))[0].snapshot,frozen);assert.equal((await db.select().from(s.operationsContentVersion).where(eq(s.operationsContentVersion.contentId,content.id))).length,1);mark('五类目录、未分类归临时、零投放事实、新分类1074.49、总费用与冻结历史保持');
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});await context.addCookies(cookie.split('; ').map(v=>{const at=v.indexOf('=');return {name:v.slice(0,at),value:v.slice(at+1),url:baseURL};}));page=await context.newPage();page.on('pageerror',(e:Error)=>errors.push(e.message));
 await go('/business/settings?view=business');await page.getByLabel('配置学科',{exact:true}).selectOption('interview');await screen('01-面试课真题分类');await page.getByRole('radio',{name:'推广大类',exact:true}).check();await screen('02-推广大类设置');
 await go('/business/monthly-operations?month=2026-11');await page.getByRole('button',{name:'录入／更正',exact:true}).click();await settleBusinessUI(page);assert.equal(await page.getByRole('button',{name:'移除面试课·临时此行',exact:true}).count(),0);await screen('03-私域大类与真实费用');
 const remove=page.getByRole('button',{name:'移除面试课·模考此行',exact:true});await remove.click();await page.locator('[data-business-confirm][open]').waitFor();await screen('04-零值移除确认');await page.locator('[data-confirm-cancel]').click();assert.equal(await page.getByRole('spinbutton',{name:'面试课·模考私域增加人数',exact:true}).inputValue(),'0');
 const confirm=respondToBusinessConfirm(page,true);await remove.click();await confirm;assert.equal(await remove.count(),0);
 await page.getByLabel('补充人数的学科',{exact:true}).selectOption('interview');await page.getByLabel('补充人数的推广大类',{exact:true}).selectOption('handout');await page.getByRole('button',{name:'补充大类人数',exact:true}).click();assert.equal(await page.getByRole('spinbutton',{name:'面试课·讲义私域增加人数',exact:true}).inputValue(),'');await page.getByRole('button',{name:'移除面试课·讲义此行',exact:true}).click();assert.equal(await page.locator('[data-business-confirm][open]').count(),0);
 await page.route('**/api/monthly-private-data',async(route:any)=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'暂时无法保存私域人数，请稍后再试。'})}));await page.locator('#monthly-private-sheet').getByRole('button',{name:'保存',exact:true}).click();await page.getByRole('status').filter({hasText:'暂时无法保存'}).waitFor();assert.equal(await remove.count(),0);await page.unroute('**/api/monthly-private-data');await page.locator('#monthly-private-sheet').getByRole('button',{name:'保存',exact:true}).click();await page.locator('#monthly-private-sheet').waitFor({state:'hidden'});
 await page.getByRole('button',{name:'录入／更正',exact:true}).click();await settleBusinessUI(page);assert.equal(await remove.count(),0);await screen('05-移除保存后重开');await page.locator('#monthly-private-sheet').getByRole('button',{name:'关闭',exact:true}).click();mark('真实表单：自动行不可移除、0确认取消、全空直接移除、503保留、保存重开');
 const created:string[]=[];for(const [name,active]of [['课程推广',true],['停用旧规划',false],['讲义推广',true],['面试课真题',true]] as const){const input=rowInput(name,'interview',active);if(name==='讲义推广')input.categoryId='promotional-handout';if(name==='面试课真题')input.categoryId=categoryId;created.push((await api('/api/operations-annual-plans',input,201,'POST')).id);}
 const other=(await api('/api/operations-annual-plans',rowInput('TMUA课程','tmua'),201,'POST')).id;
 const baselineRows=await db.select().from(s.operationsAnnualPlan),baselineVersions=await db.select().from(s.operationsAnnualPlanVersion),baselineBlocks=await db.select().from(s.operationsAnnualPlanBlock),baselineLinks=await db.select().from(s.operationsAnnualPlanLink);
 let input=await currentOrder();await api('/api/operations-annual-plans/year/2026/order',{...input,orderedIds:[created[2],created[1],created[0],created[3]]},200);
 assert.deepEqual((await currentOrder()).orderedIds,[created[2],created[1],created[0],created[3]]);assert.deepEqual(await db.select().from(s.operationsAnnualPlanVersion),baselineVersions);assert.deepEqual(await db.select().from(s.operationsAnnualPlanBlock),baselineBlocks);assert.deepEqual(await db.select().from(s.operationsAnnualPlanLink),baselineLinks);assert.deepEqual((await db.select().from(s.operationsAnnualPlan).where(eq(s.operationsAnnualPlan.id,other)))[0],baselineRows.find(r=>r.id===other));
 input=await currentOrder();await api('/api/operations-annual-plans/year/2026/order',{...input,orderedIds:[created[0],created[0],created[2],created[3]]},422);await api('/api/operations-annual-plans/year/2026/order',{...input,orderedIds:[other,...input.orderedIds.slice(1)]},422);await api('/api/operations-annual-plans/year/2027/order',input,404);
 const competing={...input,orderedIds:[...input.orderedIds].reverse()};const requests=await Promise.all([0,1].map(()=>fetch(baseURL+'/api/operations-annual-plans/year/2026/order',{method:'PATCH',headers:{Origin:baseURL,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(competing)})));assert.deepEqual(requests.map(r=>r.status).sort(),[200,409]);mark('排序事务：完整成员校验、年度隔离、并发冲突，不增加版本、不动SOP和时间块');
 await go('/business/annual-plan?year=2026');assert(await page.locator('[data-section="subject:tmua"] [data-order-handle]').isVisible());assert(await page.locator('[data-section="subject:tmua"] [data-order-handle]').isDisabled());const summaryEdge=await page.locator('.summary-timeline').first().boundingBox(),detailEdge=await page.locator('.timeline').first().boundingBox();assert(summaryEdge&&detailEdge&&Math.abs(summaryEdge.x-detailEdge.x)<1);assert.equal(Math.round((await page.locator('.summary-subject').first().boundingBox())!.width),136);assert.equal(Math.round((await page.locator('.summary-label').first().boundingBox())!.width),216);await page.locator('.matrix-shell').screenshot({path:dir+'/final/08-默认直接拖动.png'});await page.locator('[data-filter="subject:interview"]').click();const before=await domOrder(),hiddenId=created[1],hiddenIndex=before.indexOf(hiddenId);const visible=before.filter(id=>id!==hiddenId);
 const orderRoute='**/api/operations-annual-plans/year/2026/order';
 let requestsSent=0;
 page.on('request',(request:any)=>{
  if(request.url().endsWith('/year/2026/order')&&request.method()==='PATCH')requestsSent++;
 });
 const selection=page.locator(`[data-row-id="${visible[0]}"] [data-inspect-id]`).first();
 const sameNode=await selection.elementHandle();
 const saved=group().locator('[data-order-message]').filter({hasText:'顺序已保存'});
 await dragRow(visible[0],visible[1],true);
 await saved.waitFor();
 const moved=await domOrder();
 assert.equal(moved.indexOf(hiddenId),hiddenIndex);
 assert.notDeepEqual(moved,before);
 assert.equal(requestsSent,1);
 assert.equal(await group().locator('.annual-order-toolbar button:visible').count(),0);
 assert.equal(await page.locator('[data-business-confirm][open]').count(),0);
 assert(await sameNode.evaluate((n:HTMLElement)=>n.isConnected));
 assert.deepEqual((await currentOrder()).orderedIds,moved);
 await screen('07-顺序自动保存');
 await page.reload();
 await settleBusinessUI(page);
 assert.deepEqual(await domOrder(),moved);
 await page.locator('[data-filter="subject:interview"]').click();
 await screen('07-顺序保存后重开');

 const currentVisible=moved.filter(id=>id!==hiddenId);
 const firstGrip=group().locator(`[data-row-id="${currentVisible[0]}"] [data-order-handle]`);
 await firstGrip.click();
 await firstGrip.focus();
 await page.keyboard.press('Space');
 await page.keyboard.press('ArrowUp');
 assert.deepEqual(await domOrder(),moved);
 await page.keyboard.press('ArrowDown');
 await page.keyboard.press('Escape');
 assert.deepEqual(await domOrder(),moved);
 await page.keyboard.press('Space');
 await page.keyboard.press('ArrowDown');
 await page.keyboard.press('ArrowUp');
 await page.keyboard.press('Enter');
 assert.equal(requestsSent,1);
 await page.keyboard.press('Space');
 await page.keyboard.press('ArrowDown');
 assert.equal(requestsSent,1);
 await page.keyboard.press('Enter');
 await saved.waitFor();
 assert.equal(requestsSent,2);
 assert.deepEqual(await domOrder(),before);
 assert.deepEqual((await currentOrder()).orderedIds,before);
 assert(await firstGrip.evaluate((node:HTMLElement)=>document.activeElement===node));
 mark('整行松手和键盘放下各保存一次，刷新保留，隐藏行不移位，原位与 Esc 不写入');

 await page.route(orderRoute,(route:any)=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'暂时无法保存顺序，请稍后再试。'})}));
 await dragRow(visible[0],visible[1]);
 const failure=group().locator('[data-order-message]').filter({hasText:'暂时无法保存'});
 await failure.waitFor();
 assert.deepEqual(await domOrder(),moved);
 assert.deepEqual((await currentOrder()).orderedIds,before);
 await screen('07-保存失败重试');
 const keep=respondToBusinessConfirm(page,false);
 await page.locator('[data-edit-year]').click();
 await keep;
 assert.deepEqual(await domOrder(),moved);
 await group().getByRole('button',{name:'恢复原顺序'}).click();
 assert.deepEqual(await domOrder(),before);
 assert.equal(requestsSent,3);
 await dragRow(visible[0],visible[1]);
 await failure.waitFor();
 await page.unroute(orderRoute);
 await group().getByRole('button',{name:'重试保存'}).click();
 await saved.waitFor();
 assert.equal(requestsSent,5);
 assert.deepEqual((await currentOrder()).orderedIds,moved);
 mark('写入失败保留位置，离开保护、恢复原顺序、重试生效');
 const current=(await db.select().from(s.operationsAnnualPlan).where(eq(s.operationsAnnualPlan.id,created[0])))[0];const edited={...rowInput('课程推广（已更正）'),expectedVersionNumber:0,sortOrder:9999};await api('/api/operations-annual-plans/'+created[0],edited);assert.equal((await db.select().from(s.operationsAnnualPlan).where(eq(s.operationsAnnualPlan.id,created[0])))[0].sortOrder,current.sortOrder);await api('/api/operations-annual-plans/'+created[0]+'/restore',{versionNumber:0,expectedVersionNumber:1},200,'POST');assert.equal((await db.select().from(s.operationsAnnualPlan).where(eq(s.operationsAnnualPlan.id,created[0])))[0].sortOrder,current.sortOrder);
 const appended=(await api('/api/operations-annual-plans',rowInput('新增末行'),201,'POST')).id;assert.equal((await currentOrder()).orderedIds.at(-1),appended);await api('/api/operations-annual-plans/year/2026/copy',{targetYear:2027},201,'POST');assert.deepEqual((await readAnnualOrder(db,2027,'subject:interview')).map(r=>r.rowName),(await readAnnualOrder(db,2026,'subject:interview')).map(r=>r.rowName));mark('旧表单编辑、恢复历史保留顺序，新建追加末尾，复制年度继承');
 const [staff]=await db.select().from(s.authUser).where(eq(s.authUser.username,employee.username));await db.insert(s.operationsAccountPermission).values({userId:staff.id,operation:'annual.edit',mode:'disabled'});
 input=await currentOrder();await api('/api/operations-annual-plans/year/2026/order',{...input,orderedIds:[...input.orderedIds].reverse()},200,'PATCH',staffCookie);
 await db.update(s.operationsAccountPermission).set({mode:'review'}).where(and(eq(s.operationsAccountPermission.userId,staff.id),eq(s.operationsAccountPermission.operation,'annual.edit')));input=await currentOrder();await api('/api/operations-annual-plans/year/2026/order',{...input,orderedIds:[...input.orderedIds].reverse()},200,'PATCH',staffCookie);assert.equal((await db.select().from(s.operationsChangeProposal)).length,0);
 const staffContext=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});await staffContext.addCookies(staffCookie.split('; ').map(v=>{const at=v.indexOf('=');return {name:v.slice(0,at),value:v.slice(at+1),url:baseURL};}));const staffPage=await staffContext.newPage();await staffPage.goto(baseURL+'/business/annual-plan?year=2026');await settleBusinessUI(staffPage);const staffHandle=staffPage.locator('[data-section="subject:interview"] [data-row-id]:not([hidden]) [data-order-handle]').first();
 await staffHandle.focus();
 await staffPage.keyboard.press('Space');
 await staffPage.keyboard.press('ArrowDown');
 await staffPage.keyboard.press('Space');
 await staffPage.locator('[data-order-message]').filter({hasText:'顺序已保存'}).waitFor();
 assert.equal((await db.select().from(s.operationsChangeProposal)).length,0);
 await staffContext.close();mark('沿用现行年度全员直接保存，旧关闭／审核授权行不重新限制；员工实际可操作');
 for(const width of [1024,390]){await page.setViewportSize({width,height:900});await go('/business/monthly-operations?month=2026-11');await page.getByRole('button',{name:'录入／更正',exact:true}).click();await settleBusinessUI(page);assert(await page.locator('#monthly-private-sheet').getByRole('button',{name:'关闭',exact:true}).isVisible());assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.keyboard.press('Escape');await page.locator('#monthly-private-sheet').waitFor({state:'hidden'});await go('/business/annual-plan?year=2026');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));if(width===1024){await page.locator('[data-filter="subject:interview"]').click();const ids=(await domOrder()).filter(id=>id!==hiddenId);await dragRow(ids[0],ids[1]);await saved.waitFor();assert.deepEqual((await currentOrder()).orderedIds,await domOrder());await page.screenshot({path:dir+'/process/annual-1024.png'});}}
 await page.setViewportSize({width:1440,height:1000});await page.emulateMedia({reducedMotion:'reduce'});await go('/business/annual-plan?year=2026');const reducedIds=(await domOrder()).filter(id=>id!==hiddenId);await dragRow(reducedIds[0],reducedIds[1],false,true);await saved.waitFor();assert.deepEqual((await currentOrder()).orderedIds,await domOrder());mark('1024桌面、390窄屏关闭及明显溢出检查，减少动态操作正常');
 // 真正拖出可见区，核对自动滚动；pointercancel只取消这一轮拖动。
 const scrollIds:string[]=[];for(let index=0;index<10;index++)scrollIds.push((await api('/api/operations-annual-plans',{...rowInput(`拖动验收 ${index+1}`),year:2030},201,'POST')).id);
 await page.emulateMedia({reducedMotion:'no-preference'});await page.setViewportSize({width:1440,height:600});await go('/business/annual-plan?year=2030');await page.locator('[data-filter="subject:interview"]').click();await group().locator('.section-band').evaluate((node:HTMLElement)=>node.scrollIntoView({block:'start'}));await page.evaluate(()=>scrollBy(0,-130));
 const scrollStart=await page.evaluate(()=>scrollY),box=await group().locator(`[data-row-id="${scrollIds[0]}"] [data-order-handle]`).boundingBox();assert(box);await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2,590,{steps:16});await page.waitForTimeout(700);assert(await page.evaluate(()=>scrollY)>scrollStart);await page.mouse.up();await page.locator('.annual-row-drag-overlay').waitFor({state:'hidden'});assert.equal((await domOrder()).at(-1),scrollIds[0]);
 await saved.waitFor();
 const scrolledOrder=await domOrder();const cancelBox=await group().locator(`[data-row-id="${scrollIds[0]}"] [data-order-handle]`).boundingBox();assert(cancelBox);await page.mouse.move(cancelBox.x+cancelBox.width/2,cancelBox.y+cancelBox.height/2);await page.mouse.down();await page.mouse.move(cancelBox.x+cancelBox.width/2,cancelBox.y-55,{steps:6});await page.locator('.annual-row-drag-overlay').waitFor();await page.locator('.matrix-shell').dispatchEvent('pointercancel',{pointerId:1});await page.mouse.up();await page.locator('.annual-row-drag-overlay').waitFor({state:'hidden'});assert.deepEqual(await domOrder(),scrolledOrder);assert.deepEqual((await currentOrder(2030)).orderedIds,scrolledOrder);mark('长列表真实拖动自动滚动；pointercancel恢复本次拖动前顺序');
 const pdf=await api('/api/meeting-versions/'+legacy.version.id+'/pdf',{},200,'POST');assert.equal(pdf.status,'ready');const attachment=await fetch(baseURL+'/api/meeting-attachments/'+pdf.id,{headers:{Cookie:cookie}});assert.equal(attachment.status,200);await writeFile(dir+'/process/meeting-frozen.pdf',Buffer.from(await attachment.arrayBuffer()));assert.deepEqual((await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,legacy.version.id)))[0].snapshot,frozen);mark('已定稿月会快照与旧类名称保持，实际PDF生成与下载');
 assert.deepEqual(errors,[]);await writeFile(dir+'/checks.json',JSON.stringify({checks,errors,baseURL},null,2));
}finally{if(browser)await browser.close();await writeFile(dir+'/server.log',fixture.logs());await fixture.stop();}
