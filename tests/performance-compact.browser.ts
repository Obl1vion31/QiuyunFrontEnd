/** 紧凑逐日仲裁：真实目标包、隔离 PostgreSQL，覆盖短／长／只读及共享关闭保护。 */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {eq} from 'drizzle-orm';
import * as s from '../src/db/schema';
import type {PerformanceWorkspace} from '../src/db/performance-types';
import {startPostgresFixture} from './postgres.fixture';
import {admin,employee} from './auth.fixture';
import {settleBusinessUI,respondToBusinessConfirm} from './business-confirm.helper';

const evidence=resolve(process.env.PERFORMANCE_EVIDENCE_DIR??'.tools/test-artifacts/compact-performance');
await mkdir(evidence,{recursive:true});
const clockFile=resolve(evidence,'clock.txt');await writeFile(clockFile,'2026-12-07T04:00:00+08:00');
const fixture=await startPostgresFixture({clockFile,entry:process.env.PERFORMANCE_SERVER_ENTRY??'tests/vercel-server.fixture.mjs',accounts:[admin,employee]});
const {db,baseURL}=fixture;
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??new URL('../.tools/tooling/node_modules/playwright/index.mjs',import.meta.url).href);
const browser=await chromium.launch({headless:true,executablePath:process.env.PERFORMANCE_CHROMIUM});
const checks:string[]=[],shots:string[]=[],errors:string[]=[];
const stamp=(value:string)=>new Date(value+':00+08:00');
const web='/business/performance?month=2026-11',api='/api/performance?month=2026-11';
async function seed(title:string,planned:string,actual:string){
 const [content]=await db.insert(s.operationsContent).values({operationType:'non_promotion_standard'}).returning();
 const [version]=await db.insert(s.operationsContentVersion).values({contentId:content.id,contentName:title,versionNumber:0,workType:'new',subjectId:'tmua',categoryId:'non-promotional-handout'}).returning();
 const [schedule]=await db.insert(s.operationsContentSchedule).values({contentVersionId:version.id,plannedPublishAt:stamp(planned),actualPublishAt:stamp(actual),completionStatus:'delayed',planRevision:1,createdAt:stamp('2026-11-01T00:00')}).returning();
 return schedule;
}
async function context(actor:{username:string;password:string}){
 const ctx=await browser.newContext({viewport:{width:1440,height:1050},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
 const login=await ctx.request.post(baseURL+'/api/auth/sign-in/username',{headers:{Origin:baseURL},data:actor});assert.equal(login.status(),200);
 return ctx;
}
async function read(ctx:any):Promise<PerformanceWorkspace>{const response=await ctx.request.get(baseURL+api);assert.equal(response.status(),200,await response.text());const data=await response.json();return data.workspace??data;}
async function shot(page:any,name:string){await settleBusinessUI(page);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'整页不横向溢出');const path=resolve(evidence,name+'.png');await page.screenshot({path,animations:'disabled'});shots.push(path);}
async function geometry(panel:any){
 return panel.evaluate((node:HTMLElement)=>{
  const body=node.querySelector<HTMLElement>('[data-inspector-body]')!;
  const [panel,head,bodyBox,footer]=[node,node.querySelector(':scope>header'),body,node.querySelector(':scope>footer')].map(el=>{if(!el)throw new Error('缺少面板节点');const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom};});
  return {panel,head,body:bodyBox,footer,scrollHeight:body.scrollHeight,clientHeight:body.clientHeight,
   scrolls:[...node.querySelectorAll<HTMLElement>('*')].filter(el=>['auto','scroll'].includes(getComputedStyle(el).overflowY)&&el.scrollHeight>el.clientHeight+1).map(el=>el.hasAttribute('data-inspector-body')?'body':el.className)};
 });
}
const responsibility=(panel:any,day:number,cause:string)=>panel.locator('[name=delayResponsibility'+day+'][value='+cause+']');
const chosenResponsibility=(panel:any,day:number)=>panel.locator('[name=delayResponsibility'+day+']:checked');
async function moveToCause(page:any,panel:any,day:number,cause:string){
 const label=panel.locator('tr[data-delay-review-day="'+day+'"] [data-delay-cause="'+cause+'"][data-delay-index]');
 await label.scrollIntoViewIfNeeded();
 const box=await label.boundingBox();assert(box);
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2,{steps:4});
}
async function save(page:any,panel:any){
 const answer=page.waitForResponse((r:any)=>r.url()===baseURL+'/api/performance'&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='save');
 const confirm=page.locator('[data-business-confirm][open]');
 await panel.getByRole('button',{name:'保存责任',exact:true}).click();
 const needsConfirm=await Promise.race([answer.then(()=>false),confirm.waitFor({state:'visible',timeout:5000}).then(()=>true).catch(()=>false)]);
 if(needsConfirm)await page.locator('[data-confirm-accept]').click();
 const response=await answer;assert.equal(response.status(),200,await response.text());await panel.waitFor({state:'hidden'});
}
let page:any;
try{
 const short=await seed('面试课推广讲义帖1 · 紧凑仲裁验收','2026-11-07T22:00','2026-11-08T22:00');
 const long=await seed('TMUA 备考须知 · 九天仲裁验收','2026-11-21T10:00','2026-11-30T11:59');
 const unknown=await seed('面试课题库 · 原填写未知验收','2026-11-10T10:00','2026-11-10T16:00');
 const ctx=await context(admin);page=await ctx.newPage();page.on('pageerror',(e:Error)=>errors.push(e.message));
 let ws=await read(ctx);
 for(const id of [short.id,long.id]){
  const row=ws.rows.find(r=>r.kind==='delay'&&r.scheduleId===id);assert(row?.delay?.dayItems);
  await db.insert(s.operationsScheduleDelayReason).values(row.delay.dayItems.map(day=>({scheduleId:id,planRevision:1,dayNumber:day.dayNumber,dueAt:new Date(day.from),responsibility:id===short.id?'external' as const:day.dayNumber<=3?'self' as const:day.dayNumber<=7?'requester' as const:'external' as const,reason:id===short.id?'未收到讲义内容介绍':day.dayNumber<=3?'调整内容并核对原始资料。':day.dayNumber<=7?'等待需求方确认最终信息。':'等待外部素材返回。',changedByLabel:'隔离测试运营'})));
 }
 ws=await read(ctx);
 const shortId=ws.rows.find(r=>r.kind==='delay'&&r.scheduleId===short.id)!.id,longId=ws.rows.find(r=>r.kind==='delay'&&r.scheduleId===long.id)!.id,unknownId=ws.rows.find(r=>r.kind==='delay'&&r.scheduleId===unknown.id)!.id;
 const original=await db.select().from(s.operationsScheduleDelayReason).where(eq(s.operationsScheduleDelayReason.scheduleId,long.id));
 const open=async(id:string)=>{
  await page.goto(baseURL+web+'&view=review&review='+id);
  await page.locator('[data-performance-ready=true]').waitFor();
  const narrow=page.locator('#performance-review-inspector[open]:not(:modal)');
  await narrow.locator('[data-performance-edit]').click();
  const panel=page.locator('#performance-review-inspector[data-daily-delay=true]:modal');
  await panel.waitFor({state:'visible'});await settleBusinessUI(page);return panel;
 };
 let panel=await open(shortId);
 assert.equal(await panel.locator('[data-delay-review-day]').count(),1);
 assert.equal(await panel.locator('.performance-day-period>span').innerText(),'11-08','同日时段日期只显示一次');
 assert.equal(await panel.locator('.performance-day-period>small').last().innerText(),'00:00—22:00');
 let g=await geometry(panel);assert(g.panel.height<560,'一天记录按内容收紧');assert(g.scrollHeight<=g.clientHeight+1,'短记录没有空白滚动正文');
 assert(g.head.bottom<=g.body.y+1&&g.body.bottom<=g.footer.y+1,'头、正文、底部不重叠');
 assert.equal(await panel.locator('footer [data-arbitration-amount]').innerText(),'¥0.00');
 await shot(page,'05a-one-day-compact-1440');
 const note=panel.locator('[name=delayReason1]'),shortHeight=(await note.boundingBox())!.height;
 await note.fill('核实说明：'+('收到需求后继续等待外部素材，已对照实际沟通记录。'.repeat(8)));
 assert((await note.boundingBox())!.height>shortHeight+20,'备注随内容增高');
 await panel.getByRole('button',{name:'关闭详情'}).click();await page.locator('[data-business-confirm][open]').waitFor();await page.locator('[data-confirm-cancel]').click();assert(await panel.isVisible());assert.match(await note.inputValue(),/^核实说明/);
 const discard=respondToBusinessConfirm(page,true);await panel.getByRole('button',{name:'关闭详情'}).click();await discard;await panel.waitFor({state:'hidden'});
 panel=await open(shortId);assert.equal(await panel.locator('[name=delayReason1]').inputValue(),'','放弃后重新打开不残留备注');
 await responsibility(panel,1,'external').focus();await page.keyboard.press('ArrowRight');assert(await responsibility(panel,1,'self').isChecked());assert.equal(await panel.locator('footer [data-arbitration-operational]').innerText(),'1');
 const preview=page.waitForResponse((r:any)=>r.url()===baseURL+'/api/performance'&&r.request().postDataJSON()?.action==='preview');await panel.getByRole('button',{name:'预览金额',exact:true}).click();assert.equal((await preview).status(),200);await panel.locator('[data-performance-preview]').waitFor();assert.match(await panel.locator('[data-performance-preview]').innerText(),/^本月试算/);assert.equal(await panel.locator('footer [data-arbitration-amount]').innerText(),'¥200.00');
 await shot(page,'05b-post-deduction-and-monthly-preview');await save(page,panel);
 checks.push('一天内容收紧、同日日期一次、备注长高、关闭取消保留/放弃清空、本帖扣款与真实月度预览分开');
 panel=await open(longId);
 const longNote='核实后属于外部等待，保留运营原填写内容。';
 await panel.locator('[name=delayReason2]').fill(longNote);
 await moveToCause(page,panel,2,'external');await page.mouse.down();
 await moveToCause(page,panel,5,'requester');
 assert(await responsibility(panel,5,'external').isChecked(),'跨到别的原因列仍沿用起点原因');
 assert.equal(await panel.locator('[data-delay-cause=external][data-range=true]').count(),4);
 await shot(page,'05c-dragging-final-responsibility-range');
 await moveToCause(page,panel,3,'external');
 assert(await responsibility(panel,4,'requester').isChecked(),'收回范围后当日恢复原选项');
 await page.mouse.move(40,100,{steps:4});await page.mouse.up();assert(await panel.isVisible(),'表外松开保留本次编辑');
 assert(await responsibility(panel,2,'external').isChecked());
 assert(await responsibility(panel,3,'external').isChecked());
 assert(await responsibility(panel,5,'requester').isChecked());
 assert.equal(await panel.locator('[data-range=true]').count(),0,'松开指针后清除范围高亮');
 await responsibility(panel,3,'external').focus();await page.keyboard.press('Shift+ArrowDown');
 assert(await responsibility(panel,4,'external').isChecked(),'键盘复制到相邻天');
 await moveToCause(page,panel,9,'external');await page.mouse.down();
 for(let day=8;day>=4;day--)await moveToCause(page,panel,day,'external');
 await page.mouse.up();
 for(let day=2;day<=9;day++)assert(await responsibility(panel,day,'external').isChecked());
 assert(await responsibility(panel,1,'self').isChecked());
 assert.equal(await panel.locator('[name=delayReason2]').inputValue(),longNote,'区间快捷选择不改备注');
 assert.equal((await read(ctx)).decisions[longId],undefined,'拖选只更新草稿');
 await page.keyboard.press('Escape');await page.locator('[data-business-confirm][open]').waitFor();await page.locator('[data-confirm-cancel]').click();
 assert(await responsibility(panel,5,'external').isChecked(),'继续编辑保留批量选择');
 assert.equal(await panel.locator('[name=delayReason2]').inputValue(),longNote);
 let releasePreview=()=>{};
 const heldPreview=new Promise<void>(resolve=>{releasePreview=resolve;});
 const previewPath=baseURL+'/api/performance';
 await page.route(previewPath,async(route:any)=>{
  if(route.request().postDataJSON()?.action==='preview')await heldPreview;
  await route.continue();
 });
 try{
  await moveToCause(page,panel,1,'self');await page.mouse.down();
  await panel.locator('[data-range=true]').waitFor({state:'attached'});
  const response=page.waitForResponse((r:any)=>r.url()===previewPath&&r.request().postDataJSON()?.action==='preview');
  await panel.getByRole('button',{name:'预览金额',exact:true}).focus();await page.keyboard.press('Enter');
  await panel.locator('[name=delayResponsibility1][value=self]:disabled').waitFor({state:'attached'});
  await panel.locator('[data-range=true]').waitFor({state:'detached'});
  await page.mouse.up();releasePreview();assert.equal((await response).status(),200);
  await panel.locator('[data-performance-preview]').waitFor();
 }finally{releasePreview();await page.unroute(previewPath);}
 await panel.locator('[data-inspector-body]').evaluate((el:HTMLElement)=>el.scrollTop=0);
 assert.equal(await panel.locator('footer [data-arbitration-operational]').innerText(),'1');
 g=await geometry(panel);assert(g.scrollHeight>g.clientHeight+20,'九天只滚动正文');assert.deepEqual(g.scrolls,['body']);
 const top=g;await shot(page,'05c-nine-days-fixed-summary-1440');
 await panel.locator('[data-inspector-body]').evaluate((el:HTMLElement)=>el.scrollTop=el.scrollHeight);g=await geometry(panel);assert(Math.abs(top.head.y-g.head.y)<=1&&Math.abs(top.footer.y-g.footer.y)<=1,'正文滚动时头尾位置固定');
 assert(await panel.getByRole('button',{name:'保存责任',exact:true}).isVisible());await shot(page,'05d-nine-days-last-row-and-footer');
 await page.setViewportSize({width:1024,height:900});await panel.locator('[data-inspector-body]').evaluate((el:HTMLElement)=>el.scrollTop=0);await shot(page,'05e-nine-days-1024');
 await page.setViewportSize({width:390,height:844});assert(await panel.getByRole('button',{name:'关闭详情'}).isVisible());await shot(page,'05f-narrow-close-and-actions');
 const narrowOption=panel.locator('tr[data-delay-review-day="2"] [data-delay-cause=external][data-delay-index]');
 await narrowOption.scrollIntoViewIfNeeded();
 const narrowBox=await narrowOption.boundingBox();assert(narrowBox&&narrowBox.x>=0&&narrowBox.x+narrowBox.width<=390,'窄屏可横滑到责任选项');
 assert(await panel.getByRole('button',{name:'保存责任',exact:true}).isVisible());
 await page.setViewportSize({width:1440,height:1050});await save(page,panel);
 const savedDays=(await read(ctx)).decisions[longId]?.delayDayReviews;
 assert.deepEqual(savedDays?.map(day=>day.dayNumber),[2,3,4,5,6,7]);
 assert.equal(savedDays?.find(day=>day.dayNumber===2)?.reason,longNote);
 assert.ok(savedDays?.every(day=>day.responsibility==='external'));
 assert.equal((await read(ctx)).rows.find(row=>row.id===longId)?.delay?.chargedDays,1);
 assert.deepEqual(await db.select().from(s.operationsScheduleDelayReason).where(eq(s.operationsScheduleDelayReason.scheduleId,long.id)),original,'管理员仲裁保留运营原话');
 checks.push('逐日责任支持键盘、正反向拖选、收回范围及表外松开，保留备注和运营原填写，预览时结束拖选，继续编辑与保存后归属正确，桌面及窄屏可操作');
 panel=await open(unknownId);assert.equal(await chosenResponsibility(panel,1).count(),0);assert.match(await panel.locator('.performance-day-summary').innerText(),/未填归属 1 天/);
 await responsibility(panel,1,'requester').check();await panel.locator('[name=delayReason1]').fill('核实后确认在等待需求内容。');await save(page,panel);
 ws=await read(ctx);

 ws=await read(ctx);assert(ws.canFinalize,JSON.stringify(ws.rows.map(r=>({kind:r.kind,status:r.status}))));
 const final=await ctx.request.post(baseURL+'/api/performance',{headers:{Origin:baseURL},data:{month:ws.month,staff:ws.staff,revision:ws.revision,basis:ws.basis,action:'finalize'}});assert.equal(final.status(),200,await final.text());
 await page.goto(baseURL+web+'&review='+longId);
 const readonly=page.locator('#performance-review-inspector[open]');
 await readonly.getByRole('heading',{name:'TMUA 备考须知 · 九天仲裁验收',exact:true}).waitFor();
 assert.equal(await readonly.locator('[data-delay-review-day]:visible').count(),0);
 assert.equal(await readonly.locator('input,select,textarea').count(),0);
 assert.match(await readonly.locator('.performance-observation-main').innerText(),/¥200.00/);
 assert.equal(await readonly.locator(':scope > footer').count(),0);
 await shot(page,'05g-confirmed-readonly-summary');
 await readonly.getByText('原始记录',{exact:true}).click();
 assert.equal(await readonly.locator('[data-delay-review-day]:visible').count(),9);
 await page.keyboard.press('Escape');await readonly.waitFor({state:'hidden'});

 await page.goto(baseURL+web);await page.locator('[data-performance-ready=true]').waitFor();
 const delayGroup=page.locator('[data-performance-group=delay]');
 await delayGroup.locator('summary').click();
 const columnGeometry=()=>delayGroup.locator('.performance-records > li').evaluateAll((rows:Element[])=>rows.map(row=>
  [...row.children].map(column=>{const {x,width}=column.getBoundingClientRect();return {x,width};})
 ));
 const desktopDetail=page.locator('#performance-review-inspector[open]:not(:modal)');
 for(const width of [1440,1024]){
  await page.setViewportSize({width,height:1050});
  await settleBusinessUI(page);
  const initialColumns=await columnGeometry();
  const clickTitle=async(id:string)=>{
   const title=delayGroup.locator('[data-performance-title-open="'+id+'"]');
   const label=(await title.innerText()).trim();
   await title.click();
   await desktopDetail.getByRole('heading',{name:label,exact:true}).waitFor();
   assert.equal(await title.getAttribute('aria-expanded'),'true');
   assert.equal(await delayGroup.locator('[data-performance-open="'+id+'"]').count(),1);
   assert.deepEqual(await columnGeometry(),initialColumns);
   return title;
  };
  await clickTitle(longId);
  await clickTitle(shortId);
  const lastTitle=await clickTitle(unknownId);
  await shot(page,'05i-narrow-title-switch-'+width);
  await page.keyboard.press('Escape');await desktopDetail.waitFor({state:'hidden'});
  assert(await lastTitle.evaluate((el:Element)=>el===document.activeElement));
 }
 checks.push('Desktop performance: two successive title clicks while the same narrow inspector is open preserve column geometry and return focus at 1440/1024.');

 const staff=await context(employee),personal=await read(staff);assert.equal(personal.canReview,false);assert(personal.rows.filter(row=>row.delay).every(row=>!row.delay?.dayItems&&!row.decision),'员工原有可见范围保持，不新增运营原话与仲裁草稿');
 const employeeDelay=personal.rows.find(row=>row.kind==='delay');assert(employeeDelay);
 const employeePage=await staff.newPage();employeePage.on('pageerror',(e:Error)=>errors.push(e.message));
 await employeePage.goto(baseURL+web+'&review='+encodeURIComponent(employeeDelay.id));
 await employeePage.locator('[data-performance-ready=true]').waitFor();
 const employeePanel=employeePage.locator('#performance-review-inspector[open]');
 await employeePanel.getByRole('heading',{name:employeeDelay.title,exact:true}).waitFor();
 assert.equal(await employeePanel.locator(':scope > footer').count(),0,'员工只读核对详情没有空白操作区');
 await shot(employeePage,'05h-employee-readonly');
 checks.push('未知原填写不默认运营、未逐条修改亦可确认整月、确认结果只读与Esc关闭、员工原有可见范围保持且无空操作区');
 assert.deepEqual(errors,[]);
 await writeFile(resolve(evidence,'result.json'),JSON.stringify({checks,shots,errors},null,2));console.log(JSON.stringify({checks,shots},null,2));
}catch(error){if(page)await shot(page,'05-failure').catch(()=>{});await writeFile(resolve(evidence,'failure.json'),JSON.stringify({error:String(error),checks,shots,errors,logs:fixture.logs()},null,2));throw error;}
finally{await browser.close();await fixture.stop();}
