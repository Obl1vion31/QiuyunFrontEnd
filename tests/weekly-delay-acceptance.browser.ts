/** 本轮真实操作与截图验收：只使用本机隔离 PostgreSQL 和实际发布目标包。 */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {eq,sql} from 'drizzle-orm';
import * as s from '../src/db/schema';
import {scheduleWriteVersion} from '../src/db/schedule-write-version';
import {meetingNonPromotionCategoryKey} from '../src/db/meeting-card-rules';
import {startPostgresFixture} from './postgres.fixture';
import {admin,employee} from './auth.fixture';
import {businessFetch} from './business-request.helper';
import {fillBusinessDateTime} from './business-datetime.helper';
import {settleBusinessUI,respondToBusinessConfirm} from './business-confirm.helper';
import {versionDraftPayload} from './meeting-write.helper';
import {seedContinuousReview} from './continuous-review.fixture';

const evidence=resolve(process.env.WEEKLY_DELAY_DIR??'.tools/test-artifacts/2026-12-07_17-00_weekly-delay-acceptance');
const final=resolve(evidence,'final'),processDir=resolve(evidence,'process');
await Promise.all([mkdir(final,{recursive:true}),mkdir(processDir,{recursive:true})]);
const clockFile=resolve(processDir,'clock.txt'),now='2026-12-07T04:00:00+08:00';await writeFile(clockFile,now);
const fixture=await startPostgresFixture({clockFile,entry:process.env.WEEKLY_DELAY_ENTRY??'tests/vercel-server.fixture.mjs',accounts:[admin,employee]});
const {db,baseURL}=fixture;
const {chromium}=await import('./playwright.mjs');
const browser=await chromium.launch({headless:true,executablePath:process.env.WEEKLY_DELAY_CHROMIUM});
const checks:string[]=[],shots:string[]=[],errors:string[]=[];let lastPage:any;
const stamp=(value:string)=>new Date(value+':00+08:00');
async function seed(name:string,planned:string,actual:string|null=null,subject='tmua',category='non-promotional-handout',sync=false){
 const note=randomUUID().replaceAll('-','').slice(0,24);
 const [content]=await db.insert(s.operationsContent).values({operationType:'non_promotion_standard',platformNoteId:actual?note:null}).returning();
 const [version]=await db.insert(s.operationsContentVersion).values({contentId:content.id,contentName:name,versionNumber:0,workType:'new',subjectId:subject,categoryId:category,projectDocUrl:'https://example.test/project/'+content.id}).returning();
 const [schedule]=await db.insert(s.operationsContentSchedule).values({contentVersionId:version.id,plannedPublishAt:stamp(planned),actualPublishAt:actual?stamp(actual):null,completionStatus:actual?'on_time':'pending',syncToMoments:sync,isPromoted:false,promotionStatus:'none',createdAt:new Date('2026-11-01T00:00Z'),...(actual?{publicationUrl:'https://www.xiaohongshu.com/explore/'+note}:{})}).returning();
 return {content,version,schedule,note};
}
async function login(actor:any){const response=await fetch(baseURL+'/api/auth/sign-in/username',{method:'POST',headers:{Origin:baseURL,'Content-Type':'application/json'},body:JSON.stringify(actor)});assert.equal(response.status,200);return response.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ');}
async function api(cookie:string,path:string,values?:Record<string,any>,method='POST',expected=200){
 const headers:Record<string,string>={Origin:baseURL,Cookie:cookie,Accept:'application/json'};let body:BodyInit|undefined;
 if(values){if(path==='/api/meeting-reviews'){const form=new FormData();for(const[key,value]of Object.entries(values))form.set(key,String(value));body=form;}else{headers['Content-Type']='application/json';body=JSON.stringify(await versionDraftPayload(db,path,values));}}
 const response=await businessFetch(baseURL+path,{method:values?method:'GET',headers,body}),data=await response.json();assert.equal(response.status,expected,JSON.stringify({path,data}));return data;
}
async function context(cookie:string){const ctx=await browser.newContext({viewport:{width:1440,height:1050},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});await ctx.addCookies(cookie.split('; ').map(pair=>({name:pair.slice(0,pair.indexOf('=')),value:pair.slice(pair.indexOf('=')+1),url:baseURL})));return ctx;}
async function shot(page:any,name:string,part?:any,intermediate=false){lastPage=page;await settleBusinessUI(page);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' 整页横向溢出');const path=resolve(intermediate?processDir:final,name+'.png');if(part)await part.screenshot({path,animations:'disabled'});else await page.screenshot({path,animations:'disabled'});shots.push(path);}
async function writeVersion(id:string){const [row]=await db.select({value:scheduleWriteVersion}).from(s.operationsContentSchedule).innerJoin(s.operationsContentVersion,eq(s.operationsContentVersion.id,s.operationsContentSchedule.contentVersionId)).innerJoin(s.operationsContent,eq(s.operationsContent.id,s.operationsContentVersion.contentId)).where(eq(s.operationsContentSchedule.id,id));return row.value;}
async function register(cookie:string,post:Awaited<ReturnType<typeof seed>>,actual:string,reasons:any[],expected=200){
 const values={expectedWriteVersion:await writeVersion(post.schedule.id),actualPublishAt:actual,publicationUrl:'https://www.xiaohongshu.com/explore/'+post.note,projectDocUrl:post.version.projectDocUrl!,expectedPlanRevision:String(post.schedule.planRevision),expectedPublicationRevision:'0',dailyReasons:JSON.stringify(reasons),momentsSentConfirmed:'on',momentsRequestSentConfirmed:'on'};
 const form=new FormData();for(const[key,value]of Object.entries(values))form.set(key,String(value));
 const response=await businessFetch(baseURL+'/api/operations-content/'+post.schedule.id+'/publication',{method:'PATCH',headers:{Origin:baseURL,Cookie:cookie,Accept:'application/json'},body:form});const data=await response.json();assert.equal(response.status,expected,JSON.stringify(data));return data;
}
async function publication(page:any,id:string,month='2026-11'){
 await page.goto(baseURL+'/business/operations-schedule?month='+month+'&row='+id);await page.locator('[data-inspector-publication]').click();
 const form=page.locator('#publication-form[data-publication-ready=true]');await form.waitFor();
 await page.waitForFunction(()=>{const node=document.querySelector<HTMLElement>('[data-publication-review-plan]');return !node||node.hidden||node.querySelector('[data-review-plan-fields]')?.getAttribute('data-loaded')==='true';});return form;
}
async function setActual(form:any,value:string,count:number){await fillBusinessDateTime(form,'actualPublishAt',value);await form.page().waitForFunction((n:number)=>document.querySelectorAll('[data-publication-delay] tr[data-delay-day]').length===n,count);}
async function drag(page:any,form:any,from:number,to:number,cause:string,highlight?:string,outside=false){
 const table=form.locator('[data-daily-delay-table]'),first=table.locator('tr[data-delay-day="'+from+'"] td[data-delay-cause="'+cause+'"]');await first.scrollIntoViewIfNeeded();let box=await first.boundingBox();assert(box);await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 const step=to>=from?1:-1;
 for(let day=from+step;step>0?day<=to:day>=to;day+=step){const cell=table.locator('tr[data-delay-day="'+day+'"] td[data-delay-cause="'+cause+'"]');await cell.scrollIntoViewIfNeeded();box=await cell.boundingBox();assert(box);await page.mouse.move(box.x+box.width/2,box.y+box.height/2,{steps:4});}
 if(highlight){assert(await table.locator('.is-range').count()>=Math.abs(to-from)+1);await shot(page,highlight);}
 if(outside)await page.mouse.move(40,100,{steps:4});await page.mouse.up();assert.equal(await table.locator('.is-range').count(),0);
 for(let day=Math.min(from,to);day<=Math.max(from,to);day++)assert(await table.locator('tr[data-delay-day="'+day+'"] input[value="'+cause+'"]').isChecked());
}
async function monthlyScreens(page:any,scheduleId:string){
 await page.goto(baseURL+'/business/monthly-operations?month=2026-11');await page.locator('[data-monthly-operations]').waitFor();
 await page.getByLabel('延期率统计范围',{exact:true}).selectOption('operational');await shot(page,'06a-monthly-operational-delay-rate');
 await page.getByLabel('发布明细范围',{exact:true}).selectOption('operationalDelayed');
 const row=page.locator('[data-publication-row="'+scheduleId+'"]'),toggle=page.locator('[data-publication-detail-toggle="'+scheduleId+'"]'),detail=page.locator('[data-publication-detail="'+scheduleId+'"]');
 const heading=page.getByRole('columnheader',{name:'延期归属 / 改期',exact:true});await heading.waitFor();
 const assertSummary=async(expanded:boolean)=>{
  assert.equal(await toggle.getAttribute('aria-label'),'运营 1 天，非运营 8 天，'+(expanded?'收起':'查看')+'逐日仲裁');
  assert.equal(await toggle.getAttribute('aria-expanded'),String(expanded));
  assert.deepEqual(await toggle.locator('b').allTextContents(),['1','8']);
  assert(await toggle.locator('b').nth(0).isVisible()&&await toggle.locator('b').nth(1).isVisible(),'两种归属天数默认可见');
 };
 const summaryBox=()=>toggle.evaluate((button:HTMLButtonElement)=>{
  const cell=button.closest('td')!,span=button.querySelector('span')!,box=button.getBoundingClientRect(),col=cell.getBoundingClientRect(),text=span.getBoundingClientRect();
  return {left:box.left-col.left,right:col.right-box.right,width:box.width,height:box.height,textHeight:text.height,lineHeight:parseFloat(getComputedStyle(span).lineHeight),padding:parseFloat(getComputedStyle(cell).paddingLeft)};
 });
 const hoverStable=async()=>{
  const before=await summaryBox();await toggle.hover();await settleBusinessUI(page);const after=await summaryBox();
  for(const key of ['left','right','width','height'] as const)assert(Math.abs(before[key]-after[key])<1.5,'悬停不改变归属汇总的位置或尺寸 '+key);
  assert(after.left>=after.padding-1&&after.right>=after.padding-1,'完整汇总位于所属列内');
  assert(after.textHeight<=after.lineHeight+1,'运营与非运营天数保持一行');
 };
 await row.scrollIntoViewIfNeeded();const before=await row.boundingBox();assert(before&&before.height<110,'正常发布行保持紧凑');assert(await detail.isHidden());await assertSummary(false);await hoverStable();await shot(page,'06-monthly-final-arbitration-statistics');
 // 与产品组成同样的行内明细，连续改选后仍可键盘操作，不挤动原行。
 await page.emulateMedia({reducedMotion:'no-preference'});
 await toggle.focus();
 const panel=detail.locator('.business-fold');
 for(const direction of ['open','close']){
  const mid=await toggle.evaluate(async (btn:HTMLButtonElement)=>{
   const panel=document.getElementById(btn.getAttribute('aria-controls')!)!.querySelector<HTMLElement>('.business-fold')!;
   btn.click();
   await new Promise(requestAnimationFrame);
   for(const transition of panel.getAnimations()){transition.pause();transition.currentTime=70;}
   return [panel.offsetHeight,panel.firstElementChild!.scrollHeight];
  });
  assert(mid[0]>0&&mid[0]<mid[1],direction+' '+mid);
  await page.screenshot({path:resolve(processDir,'monthly-'+direction+'.png')});
  await panel.evaluate((el:HTMLElement)=>el.getAnimations().forEach(a=>a.play()));
  await settleBusinessUI(page);
 }
 assert(await detail.isHidden());
 await toggle.press('Enter');await toggle.press('Space');await settleBusinessUI(page);
 assert(await detail.isHidden());await assertSummary(false);
 await page.emulateMedia({reducedMotion:'reduce'});
 const summaryBefore=await summaryBox();await toggle.focus();await page.keyboard.press('Enter');await detail.waitFor({state:'visible'});await assertSummary(true);assert.equal(await detail.locator(':scope > td').getAttribute('colspan'),'6');
 const summaryAfter=await summaryBox();for(const key of ['left','width','height'] as const)assert(Math.abs(summaryBefore[key]-summaryAfter[key])<1.5,'展开保留汇总锚点和尺寸 '+key);
 assert(await detail.evaluate((node:HTMLElement)=>node.previousElementSibling?.hasAttribute('data-publication-row')),'逐日说明紧随所属帖子');
 const daily=detail.locator('section[aria-label="逐日仲裁记录"] > table');assert.equal(await daily.locator('tbody > tr').count(),9);assert.equal(await daily.locator('thead th').count(),3);assert.equal(await daily.locator('input,textarea,select').count(),0);
 const after=await row.boundingBox();assert(after&&Math.abs(after.height-before.height)<2,'展开支持记录不撑高主行');await detail.scrollIntoViewIfNeeded();await shot(page,'06b-monthly-full-width-daily-details');
 await page.setViewportSize({width:1024,height:900});await detail.scrollIntoViewIfNeeded();await assertSummary(true);await shot(page,'06c-monthly-full-width-details-1024');await page.setViewportSize({width:390,height:844});await detail.scrollIntoViewIfNeeded();await shot(page,'06d-monthly-overflow-390',undefined,true);
 await page.setViewportSize({width:1024,height:900});await toggle.focus();await page.keyboard.press('Space');assert(await detail.isHidden());await assertSummary(false);await heading.click();await toggle.scrollIntoViewIfNeeded();await hoverStable();await shot(page,'06e-monthly-reason-summary-1024');await page.setViewportSize({width:1440,height:1050});
 checks.push('月度归属汇总默认显示运营1天/非运营8天，悬停与展开锚点稳定，Enter/空格可展开收起；九条全宽只读记录与1024汇总均可读，390无页面溢出');
}
try{
 const boss=await login(admin),staff=await login(employee),employeeContext=await context(staff),adminContext=await context(boss);
 const page=await employeeContext.newPage(),adminPage=await adminContext.newPage();lastPage=page;
 for(const p of [page,adminPage]){p.on('pageerror',(error:Error)=>errors.push(error.message));await p.clock.setFixedTime(new Date(now));}
 if(process.env.WEEKLY_DELAY_MONTHLY_ONLY==='1'){
  const monthlyPost=await seed('TMUA 备考须知 · 逐日延期验收','2026-11-21T10:00','2026-11-30T11:59','tmua','exam-guide');
  await db.update(s.operationsContentSchedule).set({completionStatus:'delayed'}).where(eq(s.operationsContentSchedule.id,monthlyPost.schedule.id));
  await db.insert(s.operationsScheduleDelayReason).values(Array.from({length:9},(_,index)=>({scheduleId:monthlyPost.schedule.id,planRevision:monthlyPost.schedule.planRevision,dayNumber:index+1,dueAt:new Date(stamp('2026-11-21T12:00').getTime()+index*86400000),responsibility:index<3?'self' as const:index<7?'requester' as const:'external' as const,reason:'第'+(index+1)+'天原话：'+(index<3?'调整内容与核对资料。':index<7?'等待需求方确认最后信息。':'等待外部素材返回。'),changedByLabel:employee.username})));
  await adminPage.goto(baseURL+'/business/monthly-operations?month=2026-11');const unclassified=adminPage.locator('[data-publication-row="'+monthlyPost.schedule.id+'"]');await unclassified.waitFor();assert.equal((await unclassified.locator(':scope > td').nth(4).innerText()).trim(),'未归类 · 待仲裁');assert.equal(await unclassified.locator('[data-publication-detail-toggle]').count(),0,'没有可展开记录时不生成空汇总按钮');checks.push('员工已填九天原因但管理员尚未保存时仍为未归类，保持原有责任语义');
  const result=await api(boss,'/api/performance?month=2026-11'),workspace=result.workspace??result,row=workspace.rows.find((r:any)=>r.kind==='delay'&&r.scheduleId===monthlyPost.schedule.id);assert(row?.delay?.dayItems?.length===9);
  await api(boss,'/api/performance',{month:'2026-11',staff:workspace.staff,revision:workspace.revision,basis:workspace.basis,action:'save',decisions:{[row.id]:{note:'',confirmed:true,delayBasis:row.delay.basis,delayDayReviews:row.delay.dayItems.map((day:any)=>({dayNumber:day.dayNumber,responsibility:day.dayNumber===1?'self':'external',reason:day.dayNumber===2?'核实后属于外部等待，保留运营原填说明。':day.original.reason,original:day.original}))}}});
  const monthly=await api(boss,'/api/monthly-operations?month=2026-11');assert.equal(monthly.publication.operationalDelayed,1);assert.equal(monthly.scheduleRows.find((r:any)=>r.id===monthlyPost.schedule.id).reasons.length,9);
  await monthlyScreens(adminPage,monthlyPost.schedule.id);
  const allOperatorResult=await api(boss,'/api/performance?month=2026-11'),allOperatorWorkspace=allOperatorResult.workspace??allOperatorResult,allOperatorRow=allOperatorWorkspace.rows.find((item:any)=>item.id===row.id);
  await api(boss,'/api/performance',{month:'2026-11',staff:allOperatorWorkspace.staff,revision:allOperatorWorkspace.revision,basis:allOperatorWorkspace.basis,action:'save',decisions:{...allOperatorWorkspace.decisions,[row.id]:{note:'',confirmed:true,delayBasis:allOperatorRow.delay.basis,delayDayReviews:allOperatorRow.delay.dayItems.map((day:any)=>({dayNumber:day.dayNumber,responsibility:'self',reason:day.original.reason,original:day.original}))}}});
  await adminPage.reload();const allOperatorToggle=adminPage.locator('[data-publication-detail-toggle="'+monthlyPost.schedule.id+'"]');await allOperatorToggle.waitFor();assert.equal(await allOperatorToggle.getAttribute('aria-label'),'运营 9 天，非运营 0 天，查看逐日仲裁');assert.deepEqual(await allOperatorToggle.locator('b').allTextContents(),['9','0']);checks.push('单边责任显示运营9天/非运营0天，不回退为混合标签或丢失真实零值');
 }else{
 const late=await seed('TMUA 备考须知 · 逐日延期验收','2026-11-21T10:00',null,'tmua','exam-guide',true);
 const missing=await register(staff,late,'2026-11-30T11:59',[],422);assert.match(missing.message,/第.*1.*9.*延期/);
 assert.equal((await db.select().from(s.operationsContentSchedule).where(eq(s.operationsContentSchedule.id,late.schedule.id)))[0].actualPublishAt,null);
 const boundary=await seed('延期边界 · 正好两小时','2026-12-04T10:00');await register(staff,boundary,'2026-12-04T12:00',[]);
 const after=await seed('延期边界 · 超过一分钟','2026-12-04T10:00');await register(staff,after,'2026-12-04T12:01',[],422);
 checks.push('接口漏填九天延期原子拒绝；恰好两小时零长度无额外行；多一分钟必须填写');
 const form=await publication(page,late.schedule.id);await setActual(form,'2026-11-21T12:00',0);assert(await form.locator('[data-publication-delay]').isHidden());await setActual(form,'2026-11-21T12:01',1);await setActual(form,'2026-11-30T11:59',9);
 await form.locator('#publicationUrl').fill('https://www.xiaohongshu.com/explore/'+late.note);await form.locator('#publicationProjectDocUrl').fill(late.version.projectDocUrl!);
 for(const name of ['momentsSentConfirmed','momentsRequestSentConfirmed'])await form.locator('[name='+name+']').check();
 let requests=0;page.on('request',(request:any)=>{if(request.url().endsWith('/'+late.schedule.id+'/publication')&&request.method()==='PATCH')requests++;});
 await form.getByRole('button',{name:'保存发布登记',exact:true}).click();assert.equal(requests,0,'空白原因由真实表单阻止提交');
 const notes=Array.from({length:9},(_,index)=>'第'+(index+1)+'天原话：'+(index<3?'调整内容与核对资料。':index<7?'等待需求方确认最后信息。':'等待外部素材返回。'));
 for(let day=1;day<=9;day++)await form.locator('tr[data-delay-day="'+day+'"] textarea').fill(notes[day-1]);
 await drag(page,form,1,9,'self');await drag(page,form,7,4,'requester',undefined,true);await drag(page,form,8,9,'external');
 for(let day=1;day<=9;day++)assert.equal(await form.locator('tr[data-delay-day="'+day+'"] textarea').inputValue(),notes[day-1]);
 await form.locator('[data-publication-delay]').scrollIntoViewIfNeeded();await shot(page,'03-employee-nine-days-complete');
 await page.setViewportSize({width:1024,height:900});await shot(page,'03b-employee-nine-days-1024');await page.setViewportSize({width:390,height:844});assert(await page.locator('#publication-dialog header [data-close-publication]').isVisible());await shot(page,'03c-publication-close-and-overflow-390',undefined,true);await page.setViewportSize({width:1440,height:1050});
 await drag(page,form,4,7,'requester','04-dragging-range-highlight',true);
 const saved=page.waitForResponse((response:any)=>response.url().endsWith('/'+late.schedule.id+'/publication')&&response.request().method()==='PATCH');await form.getByRole('button',{name:'保存发布登记',exact:true}).click();const response=await saved;assert.equal(response.status(),200,await response.text());await page.waitForLoadState('networkidle');
 const original=await db.select().from(s.operationsScheduleDelayReason).where(eq(s.operationsScheduleDelayReason.scheduleId,late.schedule.id));assert.equal(original.length,9);for(const day of original)assert.equal(day.reason,notes[day.dayNumber-1]);
 const reopened=await publication(page,late.schedule.id);assert.equal(await page.locator('[data-publication-delay] tr[data-delay-day]').count(),9);assert.equal(await page.locator('[data-publication-delay] tr[data-delay-day="1"] textarea').inputValue(),notes[0]);await page.waitForFunction(()=>document.querySelector<HTMLFormElement>('#publication-form')?.dataset.dirty==='false');
 const lastCause=await reopened.locator('tr[data-delay-day="9"] input:checked').inputValue();await reopened.locator('tr[data-delay-day="1"] input[value=external]').check();await page.waitForFunction(()=>document.querySelector<HTMLFormElement>('#publication-form')?.dataset.dirty==='true');assert.equal(await reopened.locator('tr[data-delay-day="9"] input:checked').inputValue(),lastCause);await reopened.locator('tr[data-delay-day="1"] input[value=self]').check();await page.waitForFunction(()=>document.querySelector<HTMLFormElement>('#publication-form')?.dataset.dirty==='false');
 await page.locator('[data-publication-delay]').scrollIntoViewIfNeeded();await shot(page,'04b-saved-reopened-reasons');await page.locator('[data-close-publication]').first().click();
 checks.push('运营九天正向/反向拖选、表外释放、备注不串行、真实保存与重开保持');
 const cross=await seed('面试课真题 · 跨月实发归位','2026-11-30T10:00','2026-12-02T15:30','interview','interview-information');
 await db.update(s.operationsContentSchedule).set({completionStatus:'delayed'}).where(eq(s.operationsContentSchedule.id,cross.schedule.id));
 await page.goto(baseURL+'/business/operations-schedule?month=2026-11');assert.equal(await page.locator('.calendar-item[data-inspect-id="'+cross.schedule.id+'"]').count(),0);
 await page.goto(baseURL+'/business/operations-schedule?month=2026-12');const calendarItem=page.locator('[data-calendar-day="2026-12-02"] .calendar-item[data-inspect-id="'+cross.schedule.id+'"]');await calendarItem.waitFor();assert.equal(await page.locator('.calendar-item[data-inspect-id="'+cross.schedule.id+'"]').count(),1);assert.equal(await calendarItem.locator('time').innerText(),'15:30');await shot(page,'02-calendar-actual-publication-month');
 await page.getByRole('link',{name:'台账',exact:true}).click();const ledger=page.locator('tr.schedule-row[data-inspect-id="'+cross.schedule.id+'"]');await ledger.waitFor();assert.equal(await ledger.locator('td.time-cell time').innerText(),'15:30');assert.match(await page.locator('thead').innerText(),/发布时间/);await shot(page,'02b-ledger-actual-publication-time');
 await page.goto(baseURL+'/business/operations-schedule?month=2026-11&row='+cross.schedule.id);assert.equal(new URL(page.url()).searchParams.get('month'),'2026-12');checks.push('跨月实发只在实际月份出现一次；台账使用实发时间；旧月份深链接正确定位');
 const workspace=await api(boss,'/api/performance?month=2026-11'),ws=workspace.workspace??workspace;
 const delay=ws.rows.find((row:any)=>row.kind==='delay'&&row.scheduleId===late.schedule.id);assert(delay?.delay?.dayItems?.length===9);
 await api(staff,'/api/performance',{month:'2026-11',staff:ws.staff,revision:ws.revision,basis:ws.basis,action:'save',decisions:{}},'POST',403);checks.push('已保存延期异步回填不误报未保存，首日单独更改能正确识别，员工不能提交绩效仲裁');
 await adminPage.goto(baseURL+'/business/performance?month=2026-11');await adminPage.locator('[data-performance-ready=true]').waitFor();await adminPage.locator('[data-performance-group=delay] > summary').click();await adminPage.locator('[data-performance-open="'+delay.id+'"]:visible').first().click();const inspector=adminPage.locator('#performance-review-inspector');await inspector.waitFor({state:'visible'});
 for(let day=1;day<=9;day++){const row=inspector.locator('[data-delay-review-day="'+day+'"]');assert.equal(await row.locator('.performance-day-original p').innerText(),notes[day-1]);assert.equal(await row.locator('.performance-day-original input,.performance-day-original textarea').count(),0);await row.locator('[name="delayResponsibility'+day+'"][value="'+(day===1?'self':'external')+'"]').check();if(day===2)await row.locator('[name=delayReason'+day+']').fill('核实后属于外部等待，保留运营原填说明。');}
 assert.equal(await inspector.locator('[data-arbitration-operational]').innerText(),'1');await inspector.locator('[data-delay-arbitration]').scrollIntoViewIfNeeded();await shot(adminPage,'05-admin-original-and-final-responsibility');
 await adminPage.setViewportSize({width:1024,height:900});await shot(adminPage,'05b-admin-arbitration-1024');await adminPage.setViewportSize({width:1440,height:1050});
 const reviewSaved=adminPage.waitForResponse((r:any)=>r.url()===baseURL+'/api/performance'&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='save');await inspector.getByRole('button',{name:'保存仲裁',exact:true}).click();const confirm=adminPage.locator('[data-business-confirm][open]');if(await Promise.race([reviewSaved.then(()=>false),confirm.waitFor({state:'visible',timeout:3000}).then(()=>true).catch(()=>false)]))await adminPage.locator('[data-confirm-accept]').click();const reviewReply=await reviewSaved;assert.equal(reviewReply.status(),200,await reviewReply.text());await inspector.waitFor({state:'hidden'});
 const afterWorkspace=await api(boss,'/api/performance?month=2026-11'),afterWs=afterWorkspace.workspace??afterWorkspace,reviewed=afterWs.rows.find((r:any)=>r.id===delay.id);assert.equal(reviewed.decision.delayDayReviews.length,9);assert.equal(reviewed.decision.delayDayReviews.filter((r:any)=>r.responsibility==='self').length,1);assert.equal(Math.abs(reviewed.amount),afterWs.rules.perDelay);
 const retained=await db.select().from(s.operationsScheduleDelayReason).where(eq(s.operationsScheduleDelayReason.scheduleId,late.schedule.id));assert.deepEqual(retained,original,'管理员判断不覆盖运营原话与原记录');
 const monthly=await api(boss,'/api/monthly-operations?month=2026-11'),monthlyRow=monthly.scheduleRows.find((r:any)=>r.id===late.schedule.id);assert.equal(monthlyRow.delayAttribution,'operational');assert.equal(monthlyRow.reasons.length,9);assert.equal(monthlyRow.reasons.filter((r:any)=>r.responsibility==='self').length,1);assert.equal(monthlyRow.reasons.find((r:any)=>r.day===2).reason,'核实后属于外部等待，保留运营原填说明。');
 await monthlyScreens(adminPage,late.schedule.id);checks.push('管理员逐日最终归属、运营原话不变、扣款按一天计算、月度明细读取最终仲裁');
 const categories=[['exam-information','考试信息'],['exam-guide','备考须知'],['score-release-collection','出分合集'],['innovation','创新帖']];
 for(const [category,label]of categories)for(const [index,subject]of ['tmua','step'].entries()){
  const post=await seed(label+' · '+(subject==='tmua'?'TMUA':'STEP')+' 真实分类验收','2026-11-05T10:00','2026-11-05T10:00',subject,category);
  for(const [checkpointType,date,read]of [['day_7','2026-11-12',400+index*100],['day_15','2026-11-20',800+index*100]] as const){const [metric]=await db.insert(s.operationsContentPerformanceMetric).values({scheduleId:post.schedule.id,checkpointType,recordedThrough:date,readCount:read,exposureCount:read*25,clickRate:'4',threeSecondReadRate:'60'}).returning();await db.insert(s.operationsNonPromotionReview).values({scheduleId:post.schedule.id,checkpointType,metricId:metric.id,cohortSnapshot:{scope:'version_interval',statisticsFrom:'2026-11-05',recordedThrough:date},actualPublishAtSnapshot:stamp('2026-11-05T10:00'),subjectIdSnapshot:subject,subjectNameSnapshot:subject.toUpperCase(),categoryIdSnapshot:category,categoryNameSnapshot:label,contentNameSnapshot:post.version.contentName,readCountSnapshot:read,exposureCountSnapshot:read*25,clickRateSnapshot:'4',threeSecondReadRateSnapshot:'60',reviewedByLabel:'隔离验收'});}
 }
 const continuous=await seedContinuousReview(db,{recordLatest:true});
 const meeting=await api(boss,'/api/meeting-reviews',{meetingType:'weekly',name:'2026M11W4+5 周例会 · 分类验收',periodStart:'2026-11-12',periodEnd:'2026-12-03',meetingAt:'2026-12-06T19:00'},'POST',201);
 const material=(await api(boss,'/api/meeting-reviews/'+meeting.id+'/material')).material;let record=(await api(boss,'/api/meeting-reviews/'+meeting.id)).meeting;
 const draft={...record.draftSnapshot,candidatesConfirmed:true,materialFingerprint:material.fingerprint,promotionSelections:[],nonPromotionSelections:material.nonPromotions.filter((r:any)=>!r.placeholder).map((r:any)=>({scheduleId:r.scheduleId,checkpointType:r.checkpointType})),coreConclusion:'按具体帖子分类查看复盘，学科在每篇卡片中标明。',nextAction:'各分类继续按自身数据核对。'};
 await api(boss,'/api/meeting-reviews/'+meeting.id,{action:'finalize_pre',draft,expectedUpdatedAt:record.updatedAt},'PATCH');
 await adminPage.goto(baseURL+'/business/meeting-review?meeting='+meeting.id);await adminPage.locator('[data-weekly-non-category]').first().waitFor();const groupKeys=await adminPage.locator('[data-weekly-non-category]').evaluateAll((nodes:HTMLElement[])=>nodes.map(n=>n.dataset.weeklyNonCategory));assert.deepEqual(groupKeys,material.nonPromotionCategoryOrder);
 for(const [category,label]of categories){const group=adminPage.locator('[data-weekly-non-category='+JSON.stringify(meetingNonPromotionCategoryKey({categoryId:category,categoryName:label}))+']');assert.equal(await group.locator('[data-weekly-non]').count(),2);assert.match(await group.innerText(),/TMUA/);assert.match(await group.innerText(),/STEP/);}
 await adminPage.locator('section[aria-label="非推广帖复盘"]').evaluate((el:HTMLElement)=>{el.scrollIntoView({block:'start'});window.scrollBy(0,-110);});await shot(adminPage,'01-weekly-specific-category-groups');
 await adminPage.setViewportSize({width:1024,height:900});await shot(adminPage,'01c-weekly-category-groups-1024');await adminPage.setViewportSize({width:390,height:844});await shot(adminPage,'01d-weekly-overflow-390',undefined,true);await adminPage.setViewportSize({width:1440,height:1050});
 const continuousCard=adminPage.locator('[data-weekly-continuous="'+continuous.post.schedule.id+'"]');assert.equal(await continuousCard.count(),1);assert.match(await continuousCard.innerText(),/1,200/);assert.match(await continuousCard.innerText(),/30,000/);assert.match(await continuousCard.innerText(),/18.5 秒/);await continuousCard.scrollIntoViewIfNeeded();await shot(adminPage,'01b-independent-continuous-review');
 const frozen=(await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.meetingId,meeting.id))).find(v=>v.lifecycleStatus==='finalized')!;assert(frozen);const savedSnapshot=JSON.stringify(frozen.snapshot);
 const editMode=adminPage.locator('[data-meeting-mode] input[value=edit]');if(await editMode.count())await editMode.check();
 const finalized=adminPage.waitForResponse((response:any)=>response.url()===baseURL+'/api/meeting-reviews/'+meeting.id&&response.request().method()==='PATCH'&&response.request().postDataJSON()?.action==='finalize_version_draft');const confirmed=respondToBusinessConfirm(adminPage,true);await adminPage.getByRole('button',{name:/^会后定稿 V/}).click();await confirmed;const finalResponse=await finalized;assert.equal(finalResponse.status(),200);const postVersion=(await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.meetingId,meeting.id))).find(v=>v.lifecycleStatus==='finalized'&&(v.snapshot as any).finalizationStage==='post');assert(postVersion);assert.equal(postVersion.pdfStatus,'ready');const postResult={versionId:postVersion.id};
 const [attachment]=await db.select().from(s.operationsMeetingAttachment).where(eq(s.operationsMeetingAttachment.meetingVersionId,postResult.versionId));assert(attachment);const pdf=Buffer.from(attachment.base64,'base64');assert.equal(pdf.subarray(0,4).toString(),'%PDF');await writeFile(resolve(processDir,'weekly-category-multipage.pdf'),pdf);
 const second=await api(boss,'/api/meeting-versions/'+postResult.versionId+'/pdf',{});assert.equal(second.id,attachment.id);
 assert.equal(JSON.stringify((await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,frozen.id)))[0].snapshot),savedSnapshot);
 await writeFile(resolve(processDir,'weekly-category-snapshot.json'),JSON.stringify(frozen.snapshot));checks.push('分类组及跨学科同类合并；独立持续复盘四项结果；定稿PDF生成与重复请求复用、前版快照不变');
 const lockPost=await seed('独立并发验收 · 延期说明等待终审保护区','2026-11-20T10:00','2026-11-21T11:00');
 const reasonForm=new FormData();for(const[key,value]of Object.entries({planRevision:String(lockPost.schedule.planRevision),dayNumber:'1',responsibility:'self',reason:'终审保护区释放后才保存的原说明'}))reasonForm.set(key,value);
 let pendingReason:Promise<any>|undefined,reasonResult:any,requestFinished=false,observedWaiting=false;
 try{
  await db.transaction(async tx=>{
   await tx.execute(sql`select pg_advisory_xact_lock(842170138)`);
   pendingReason=businessFetch(baseURL+'/api/operations-content/'+lockPost.schedule.id+'/delay-reasons',{method:'POST',headers:{Origin:baseURL,Cookie:staff,Accept:'application/json'},body:reasonForm}).then(async response=>({status:response.status,data:await response.json()}),error=>({error:String(error)})).finally(()=>{requestFinished=true;});
   const deadline=Date.now()+5000;
   while(Date.now()<deadline){
    const waiting=await fixture.maintenance`select count(*)::int as count from pg_locks where locktype='advisory' and objid=842170138 and mode='ShareLock' and not granted`;
    if(waiting[0].count>0){observedWaiting=true;break;}
    if(requestFinished)assert.fail('延期接口在终审独占锁释放前已返回：'+JSON.stringify(await pendingReason));
    await new Promise(resolve=>setTimeout(resolve,20));
   }
   assert(observedWaiting,'实际接口应等待终审共享锁');assert.equal(requestFinished,false);
   assert.equal((await db.select().from(s.operationsScheduleDelayReason).where(eq(s.operationsScheduleDelayReason.scheduleId,lockPost.schedule.id))).length,0,'等待期间不能写入原说明');
  });
 }finally{if(pendingReason)reasonResult=await pendingReason;}
 assert.equal(reasonResult?.status,200,JSON.stringify(reasonResult));const unlocked=await db.select().from(s.operationsScheduleDelayReason).where(eq(s.operationsScheduleDelayReason.scheduleId,lockPost.schedule.id));assert.equal(unlocked.length,1);assert.equal(unlocked[0].reason,'终审保护区释放后才保存的原说明');checks.push('真实延期说明接口在终审独占锁期间等待共享锁、未提前写入，释放后返回200并保存');
 }
 assert.deepEqual(errors,[]);await writeFile(resolve(evidence,process.env.WEEKLY_DELAY_MONTHLY_ONLY==='1'?'monthly-detail-result.json':'acceptance-result.json'),JSON.stringify({checks,shots,pdf:process.env.WEEKLY_DELAY_MONTHLY_ONLY==='1'?undefined:resolve(processDir,'weekly-category-multipage.pdf'),viewport:{width:1440,height:1050},baseURL},null,2));console.log(JSON.stringify({checks,shots,pdf:process.env.WEEKLY_DELAY_MONTHLY_ONLY==='1'?undefined:resolve(processDir,'weekly-category-multipage.pdf')},null,2));
 await employeeContext.close();await adminContext.close();
}catch(error){if(lastPage&&!lastPage.isClosed())await lastPage.screenshot({path:resolve(processDir,'failure.png'),fullPage:true}).catch(()=>{});await writeFile(resolve(processDir,'server.log'),fixture.logs());throw error;}
finally{await browser.close();await fixture.stop();}
