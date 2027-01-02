import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {and, eq} from 'drizzle-orm';
import {readPromotionBudget} from '../src/db/promotion-budget';
import * as schema from '../src/db/schema';
import {changePromotionTimeline, timelineSchema} from '../src/db/promotion-timeline';
import {admin, employee} from './auth.fixture';
import {startPostgresFixture} from './postgres.fixture';
import {respondToBusinessConfirm, settleBusinessUI} from './business-confirm.helper';
import {fillBusinessDateTime} from './business-datetime.helper';

const folder = resolve(process.env.PROMOTION_BUDGET_ARRANGEMENTS_DIR ?? '.tools/test-artifacts/budget-arrangements');
await mkdir(folder, {recursive:true});
const today = '2026-12-03', yesterday = '2026-12-02', before = '2026-12-01';
const clockFile = resolve(folder, 'clock.txt');
const now = new Date(today + 'T12:00:00+08:00');
await writeFile(clockFile, now.toISOString());
const fixture = await startPostgresFixture({clockFile, entry:process.env.PERFORMANCE_SERVER_ENTRY, accounts:[admin,employee]});
const {db,baseURL} = fixture;
const {chromium} = await import('./playwright.mjs');
const browser = await chromium.launch({headless:true, executablePath:process.env.PERFORMANCE_CHROMIUM}).catch(async (error:unknown)=>{
  await fixture.stop();
  throw error;
});
const worker = await browser.newContext({viewport:{width:1920,height:1000},reducedMotion:'reduce',locale:'zh-CN',timezoneId:'Asia/Shanghai'});
const page = await worker.newPage();
page.setDefaultTimeout(14000);
const errors: string[] = [];
page.on('pageerror', (error: Error) => errors.push(error.message));

type Case = Awaited<ReturnType<typeof post>>;
type State = 'testing' | 'test_paused' | 'test_pending' | 'scaling' | 'scaling_paused';
let sequence = 0;
const time = (date: string) => new Date(date+'T10:00:00+08:00');
const empty = {testPlanFen:null,scaleCapFen:null,totalCapFen:null};
async function post(title: string, publishedOn = yesterday) {
  const note = (++sequence).toString(16).padStart(24, 'b');
  const [content] = await db.insert(schema.operationsContent).values({operationType:'promotion_only',platformNoteId:note}).returning();
  const [version] = await db.insert(schema.operationsContentVersion).values({
    contentId:content.id, contentName:title, versionNumber:0, workType:'new', subjectId:'tmua',categoryId:'small-class-or-tutoring',
    projectDocUrl:'https://fixture.example.test/project',
  }).returning();
  const [schedule] = await db.insert(schema.operationsContentSchedule).values({
    contentVersionId:version.id, plannedPublishAt:time(publishedOn), actualPublishAt:time(publishedOn),
    publicationUrl:'https://www.xiaohongshu.com/explore/'+note, isPromoted:true, completionStatus:'on_time',
    promotionStatus:'awaiting_promotion',
  }).returning();
  return {content,schedule};
}
async function saveFixtureBudget(item: Case, plan: number, scaleCapFen:number|null=null) {
  const amount = {...empty,testPlanFen:plan,scaleCapFen};
  await db.insert(schema.operationsPromotionBudget).values({
    contentId:item.content.id,...amount,revision:1,updatedAt:time(before),
    history:[{actorId:'fixture',at:time(before).toISOString(),effectiveOn:before,reason:'',before:empty,after:amount}],
  });
}
async function dailyCase(title: string, state: State, withBudget = false, saved = false) {
  const inactive = state.endsWith('paused') || state === 'test_pending';
  const stage = state.startsWith('scaling') ? 'scaling' : 'testing';
  const startedOn = inactive ? before : yesterday;
  const item = await post(title, startedOn);
  await db.update(schema.operationsContentSchedule).set({promotionStatus:state}).where(eq(schema.operationsContentSchedule.id,item.schedule.id));
  const [campaign] = await db.insert(schema.operationsPromotionCampaign).values({
    scheduleId:item.schedule.id,startedOn,dailyReviewEnabledOn:startedOn,initialStage:stage,currentStage:stage,currentStatus:state,
  }).returning();
  await db.insert(schema.operationsPromotionStage).values({
    campaignId:campaign.id,stageType:stage,startedOn,endedOn:inactive?before:null,outcome:inactive?'paused':null,
  });
  if (inactive) {
    await db.insert(schema.operationsPromotionDayDecision).values({
      campaignId:campaign.id,businessDate:yesterday,stageType:stage,actualStatus:state,reason:'示例当日状态',
    });
    await db.insert(schema.operationsPromotionDailyMetric).values({
      campaignId:campaign.id,metricDate:before,stageTypeSnapshot:stage,actualStatusSnapshot:stage,sourceStageStartedOn:before,
      dailyStatus:'active',spend:'0',platformOpenCount:0,actualOpenCount:0,platformLeadCount:0,actualLeadCount:0,
      reviewDecision:state==='test_pending'?'test_pending':stage==='testing'?'test_pause':'scaling_pause',
    });
  }
  if (saved) await db.insert(schema.operationsPromotionDailyMetric).values({
    campaignId:campaign.id,metricDate:yesterday,stageTypeSnapshot:stage,actualStatusSnapshot:state,sourceStageStartedOn:startedOn,
    dailyStatus:inactive?'waiting_action':'active',spend:'0',platformOpenCount:0,actualOpenCount:0,platformLeadCount:0,actualLeadCount:0,
    reviewDecision:inactive?'wait_continue':stage==='testing'?'test_continue':'scaling_continue',
  });
  if (withBudget) await saveFixtureBudget(item, 74_000);
  return {...item,campaign};
}
async function budget(item:Case) {
  const [stored]=await db.select().from(schema.operationsPromotionBudget).where(eq(schema.operationsPromotionBudget.contentId,item.content.id));
  return {...await readPromotionBudget(db,item.schedule.id,today),history:stored?.history??[],scaleCapFen:stored?.scaleCapFen??null};
}
const widget = (form:any) => form.locator('[data-promotion-budget-choice]');
const testing = (form:any) => widget(form).locator('[name=testBudget]');
const whole = (form:any) => widget(form).locator('[name=totalBudget]');
const decision = (form:any) => form.locator('select:is([name=action],[name=nextDecision],[name=reviewDecision],[name=targetStatus]):visible');
const geometry: Array<{caseName:string;select:any;budget:any}> = [];
const normalForm = (item: Case) => page.locator('form[data-metric-form][data-schedule-id="'+item.schedule.id+'"]');
const initialRow = (item: Case) => page.locator('[data-initial-row][data-timeline-row="'+item.schedule.id+'"]');
const savedForm = (item: Case) => page.locator('form[data-saved-review][data-schedule-id="'+item.schedule.id+'"]');

async function openWorkspace() {
  await page.goto(baseURL+'/business/daily-promotion-review');
  await settleBusinessUI(page);
}
async function screenshot(target:any, filename:string, related?:any) {
  await target.scrollIntoViewIfNeeded();
  await settleBusinessUI(page);
  const box = await target.boundingBox();
  const context = related ? await related.boundingBox() : null;
  assert.ok(box && (!related || context), filename + ' 目标须可见');
  const labels=await target.locator('.promotion-budget-inputs label:visible').evaluateAll((nodes:Element[])=>
    nodes.map(node=>node.getBoundingClientRect().top));
  const {width,height}=page.viewportSize()!;
  assert.ok(box.y >= 0 && box.y+box.height <= height, filename + ' 字段需完整可见');
  const x = Math.max(0,Math.floor(Math.min(box.x,context?.x??box.x)-12));
  const y = Math.max(0,Math.floor(Math.min(box.y,context?.y??box.y,...labels)-12));
  const right = Math.min(width,Math.ceil(Math.max(box.x+box.width,context?context.x+context.width:0)+12));
  const bottom = Math.min(height,Math.ceil(Math.max(box.y+box.height,context?context.y+context.height:0)+12));
  assert.ok(right>x && bottom>y,filename + ' 截图范围有效');
  const rowBox = await target.evaluate((element: Element) => element.closest('[popover]')
    ? null : element.closest('.review-metric-row')?.getBoundingClientRect().bottom ?? null);
  assert.ok(rowBox === null || box.y+box.height <= rowBox+1, filename + ' 预算栏不得被下一行遮挡');
  await page.screenshot({path:resolve(folder,filename+'.png'),clip:{x,y,width:right-x,height:bottom-y},animations:'disabled'});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
}
async function revealDailyBudget(form:any) {
  if(!await form.locator('[data-daily-budget]').count())return;
  if(!await form.locator('[data-daily-budget]').isVisible()){
    const button=form.locator('button[type=submit]');
    assert.equal(await button.innerText(),'添加预算');
    await button.click();
  }
  assert.ok(await form.locator('[data-daily-budget] input:focus').isVisible());
}
async function submitReview(form:any) {
  const button=form.locator('button[type=submit]:visible');
  if(await button.innerText()==='添加预算'){
    await revealDailyBudget(form);
    await form.locator('[data-budget-complete]').click();
  }else await button.click();
}
async function checkAligned(form:any, field:any, caseName:string) {
  const daily=await form.locator('[data-daily-budget]').count();
  if(daily&&!await field.isVisible())await revealDailyBudget(form);
  const select = await decision(form).boundingBox();
  const budget = await field.boundingBox();
  assert.ok(select && budget, caseName + ' 安排和预算须同时可见');
  if(daily){
    const button=await form.locator('button[type=submit]').boundingBox(),box=await form.locator('[data-daily-budget]').boundingBox();
    assert.ok(Math.abs(button.y-select.y)<=1 && button.height===select.height,caseName+' 操作和安排上下对齐');
    assert.ok(Math.abs(box.x+box.width-button.x-button.width)<2,caseName+' 输入框右侧对齐');
    assert.ok(box.y>=button.y+button.height || box.y+box.height<=button.y,caseName+' 不挡当前行');
    geometry.push({caseName,select,budget});
    return;
  }
  assert.ok(budget.x >= select.x + select.width+3, caseName + ' 预算在安排右侧');
  assert.ok(Math.abs((select.y+select.height/2)-(budget.y+budget.height/2)) <= 2, caseName + ' 安排与预算中线对齐');
  if(await form.locator('.review-plan-line').count()){
    const button=await form.locator('button[type=submit]').boundingBox();
    assert.ok(budget.x-select.x-select.width<=16 && button.x>=budget.x+budget.width && Math.abs(button.y-budget.y)<=1,caseName+' 分栏紧邻，预算与保存同排');
  }else assert.ok(budget.x+budget.width-select.x <= 306, caseName + ' 安排与预算保持紧凑');
  const dual=await testing(form).isVisible()&&await whole(form).isVisible();
  assert.ok(select.width>=(dual?84:100) && budget.width>=64, caseName + ' 控件保留可填宽度 ' + JSON.stringify({select,budget}));
  geometry.push({caseName,select,budget});
}
async function checkTest(form:any, amount:string, caseName:string) {
  const field=testing(form);
  await revealDailyBudget(form);
  await field.waitFor({state:'visible'});
  assert.equal(await field.inputValue(),'');
  assert.equal(await field.evaluate((input:HTMLInputElement)=>input.validity.valueMissing),true);
  await field.fill(amount);
  await checkAligned(form,field,caseName);
  assert.equal(await whole(form).isVisible(),false,caseName+' 只登记测试预算');
  assert.doesNotMatch(await widget(form).innerText(),/参考金额|测试上限\s*¥/);
}
async function checkWhole(form:any,amount:string,caseName:string) {
  const field=whole(form);
  await revealDailyBudget(form);
  await field.waitFor({state:'visible'});
  assert.equal(await field.inputValue(),'');
  assert.equal(await field.evaluate((input:HTMLInputElement)=>input.validity.valueMissing),true);
  await field.fill(amount);
  await checkAligned(form,field,caseName);
}
async function checkNoEntry(form:any,needsWhole=false) {
  assert.equal(await testing(form).isVisible(),false);
  if(await form.locator('[data-daily-budget]').count()){
    assert.equal(await whole(form).isVisible(),false);
    assert.equal(await whole(form).isEnabled(),needsWhole);
    assert.equal(await form.locator('[type=submit]').innerText()==='添加预算',needsWhole);
  }else assert.equal(await whole(form).isVisible(),needsWhole);
  assert.equal(await form.locator('[name=scaleBudget]').count(),0);
  assert.doesNotMatch(await form.innerText(),/放量预算/);
}
async function fillDaily(form:any, values:Record<string,string>={}) {
  for(const name of ['spend','impressionCount','clickCount','platformOpenCount','actualOpenCount','platformLeadCount','actualLeadCount']){
    const field=form.locator('input[name='+name+']');
    if(await field.isVisible() && await field.isEnabled()) await field.fill(values[name]??'0');
  }
}
async function checkMeetingHelpWidth(tip:any) {
  const geometry=await tip.evaluate((panel:HTMLElement)=>{
    const panelBox=panel.getBoundingClientRect();
    const range=document.createRange();
    range.selectNodeContents(panel);
    const content=range.getBoundingClientRect();
    const style=getComputedStyle(panel);
    return {
      left:panelBox.left, right:panelBox.right, viewportWidth:innerWidth,
      leftSpace:content.left-panelBox.left, rightSpace:panelBox.right-content.right,
      leftInset:parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth),
      rightInset:parseFloat(style.paddingRight)+parseFloat(style.borderRightWidth),
    };
  });
  assert.ok(geometry.left >= 11 && geometry.right <= geometry.viewportWidth-11,'例会说明须在视口内 '+JSON.stringify(geometry));
  assert.ok(Math.abs(geometry.leftSpace-geometry.leftInset) <= 1 && Math.abs(geometry.rightSpace-geometry.rightInset) <= 1,
    '例会说明只保留正常内边距，右边不留额外空白 '+JSON.stringify(geometry));
}

async function checkMeetingHelp() {
  const trigger=page.getByRole('button',{name:'例会决定说明',exact:true}).first();
  const parent=trigger.locator('..');
  const tip=parent.locator('[data-popover-panel]');
  assert.doesNotMatch(await parent.innerText(),/例会决定/);
  assert.equal(await tip.isVisible(),false);
  await trigger.hover();
  await tip.waitFor({state:'visible'});
  assert.match(await tip.innerText(),/例会决定/);
  const link=tip.getByRole('link',{name:'查看例会',exact:true});
  assert.equal(await link.getAttribute('href'),'/business/meeting-review');
  await checkMeetingHelpWidth(tip);
  await screenshot(trigger,'16-meeting-decision-help',tip);
  await page.mouse.move(8,8);
  await tip.waitFor({state:'hidden'});
  await trigger.focus();
  await tip.waitFor({state:'visible'});
  await page.keyboard.press('Escape');
  await tip.waitFor({state:'hidden'});
  await trigger.click();
  await tip.waitFor({state:'visible'});
  const meetingPageRequest=worker.waitForEvent('page');
  await link.click();
  const meetingPage=await meetingPageRequest;
  await meetingPage.waitForURL(/\/business\/meeting-review/);
  await meetingPage.close();
  await page.keyboard.press('Escape');
  await tip.waitFor({state:'hidden'});

  const desktop=page.viewportSize()!;
  await page.setViewportSize({width:390,height:desktop.height});
  await trigger.scrollIntoViewIfNeeded();
  await trigger.evaluate((node:HTMLElement)=>{
    const table=node.closest<HTMLElement>('.review-entry-scroll')!;
    table.scrollLeft+=node.getBoundingClientRect().right-table.getBoundingClientRect().right+8;
  });
  const anchor=await trigger.boundingBox();
  assert.ok(anchor && anchor.x > 320,'窄屏测试把例会信息图标滚动到靠右位置');
  await trigger.hover();
  await tip.waitFor({state:'visible'});
  await checkMeetingHelpWidth(tip);
  await screenshot(trigger,'16b-meeting-decision-help-390',tip);
  await page.keyboard.press('Escape');
  await tip.waitFor({state:'hidden'});
  await page.setViewportSize(desktop);
  await settleBusinessUI(page);
}
async function save(form:any, target:string, codes:number[]= [200]) {
  const response=page.waitForResponse((r:any)=>r.url().endsWith(target)&&['POST','PATCH'].includes(r.request().method()));
  await submitReview(form);
  const received=await response;
  assert.ok(codes.includes(received.status()),await received.text());
  return received;
}
async function saveCorrection(form:any,campaignId:string,reasonText:string) {
  const [record]=await db.select({id:schema.operationsPromotionDailyMetric.id}).from(schema.operationsPromotionDailyMetric)
    .where(and(eq(schema.operationsPromotionDailyMetric.campaignId,campaignId),eq(schema.operationsPromotionDailyMetric.metricDate,yesterday)));
  const request=(r:any)=>r.url().endsWith('/api/promotion-daily/'+record.id)&&r.request().method()==='PATCH';
  await submitReview(form);
  const reason=page.locator('[data-saved-reason]:visible');
  await reason.locator('[name=reason]').fill(reasonText);
  const first=page.waitForResponse(request);
  await reason.locator('[type=submit]').click();
  let response=await first;
  if((await response.json()).contextRequired){
    const confirmed=page.waitForResponse(request);
    await respondToBusinessConfirm(page,true);
    response=await confirmed;
  }
  assert.equal(response.status(),200,await response.text());
  await form.locator('[data-continue-review]').waitFor({state:'visible'});
}

try {
  assert.equal((await worker.request.post(baseURL+'/api/auth/sign-in/username',{headers:{Origin:baseURL},data:employee})).status(),200);
  const [staff]=await db.select({id:schema.authUser.id}).from(schema.authUser).where(eq(schema.authUser.username,employee.username));
  const actor={id:staff.id,username:employee.username,role:'employee' as const};

  const publication=await post('示例 · 推广后持续复盘发布登记',today);
  await db.update(schema.operationsContent).set({operationType:'promotion_then_continuous'}).where(eq(schema.operationsContent.id,publication.content.id));
  await db.update(schema.operationsContentSchedule).set({actualPublishAt:null,publicationUrl:null,promotionStatus:'pending',completionStatus:'pending'})
    .where(eq(schema.operationsContentSchedule.id,publication.schedule.id));
  await page.goto(baseURL+'/business/operations-schedule?display=ledger&month=2026-12&row='+publication.schedule.id);
  await page.locator('[data-inspector-publication]').click();
  const publishForm=page.locator('#publication-form[data-publication-ready=true]');
  await fillBusinessDateTime(publishForm,'actualPublishAt',today+'T10:00');
  await publishForm.locator('#publicationUrl').fill(publication.schedule.publicationUrl!);
  await publishForm.locator('#publicationProjectDocUrl').fill('https://fixture.example.test/project');
  assert.equal(await publishForm.locator('[name=totalBudget],[name=testBudget]').count(),0);
  await publishForm.screenshot({path:resolve(folder,'01-publish.png'),animations:'disabled'});
  const published=page.waitForResponse((response:any)=>response.url().endsWith('/publication')&&response.request().method()==='PATCH');
  await publishForm.getByRole('button',{name:'保存发布登记',exact:true}).click();
  assert.equal((await published).status(),200);
  assert.equal((await budget(publication)).publicationPlanFen,null);
  assert.equal((await budget(publication)).totalCapFen,null);

  const sameDayFirst=await post('示例 · 当日开始测试');
  await openWorkspace();
  await initialRow(sameDayFirst).locator('[data-initial-toggle]').click();
  const actualStart=page.locator('[data-initial-panel]:visible');
  assert.equal(await actualStart.locator('option[value=start_scaling]').count(),0);
  await actualStart.locator('[name=action]').selectOption('start_testing');
  await checkTest(actualStart,'250','当日开始测试');
  await screenshot(actualStart,'02-testing');
  await save(actualStart,'/api/promotion-timeline');
  assert.equal((await budget(sameDayFirst)).testPlanFen,25_000);
  assert.equal((await budget(sameDayFirst)).totalCapFen,null);

  const fillOnce=await dailyCase('示例 · 开测后补填本轮预算','testing');
  const setBudgetPromise=(data:Record<string,unknown>)=>worker.request.post(baseURL+'/api/promotion-budget',{
    headers:{Origin:baseURL},data:{scheduleId:fillOnce.schedule.id,...data},
  });
  const attempts=await Promise.all([
    setBudgetPromise({action:'set_missing',revision:0,testBudget:'1000'}),
    setBudgetPromise({action:'set_missing',revision:0,testBudget:'1100'}),
  ]);
  assert.deepEqual(attempts.map(response=>response.status()).sort(),[200,409]);
  assert.ok([100_000,110_000].includes((await budget(fillOnce)).testPlanFen!));
  const adjusted=await setBudgetPromise({action:'adjust',revision:1,testBudget:'1200',reason:'隔离验收角色限制'});
  assert.equal(adjusted.status(),422,'旧页面不能把更正拆成按天调额');
  const corrected=await setBudgetPromise({action:'correct',revision:1,reason:'更正本轮预算',
    changes:[{scheduleId:fillOnce.schedule.id,stage:'testing',startedOn:(await budget(fillOnce)).testStartedOn,amount:'1200'}]});
  assert.equal(corrected.status(),200,'复盘员工可以更正整轮预算');

  const waitTest=await post('示例 · 待定后首次开始测试');
  const waitScale=await post('示例 · 次日待安排');
  for (const item of [waitTest,waitScale]) await db.insert(schema.operationsPromotionStartPlan).values({scheduleId:item.schedule.id});
  await openWorkspace();
  await page.reload({waitUntil:'load'});
  await settleBusinessUI(page);
  const initial=initialRow(waitTest).locator('form.review-initial-next');
  await initial.locator('[name=nextDecision]').selectOption('wait_continue');
  await checkNoEntry(initial);
  await initial.locator('[name=nextDecision]').selectOption('start_testing');
  await checkTest(initial,'725','首次待定后次日开始测试');
  await screenshot(initialRow(waitTest),'03-wait-to-test');
  const help=initial.getByRole('button',{name:'测试预算上限说明',exact:true});
  await initial.locator('[type=submit]').scrollIntoViewIfNeeded();
  await help.hover();
  const tooltip=initial.locator('[data-popover-panel]:popover-open');
  await tooltip.waitFor({state:'visible'});
  assert.match(await tooltip.innerText(),/20%/);
  await screenshot(initial.locator('.review-budget-decision'),'05-initial-next-testing',tooltip);
  await page.mouse.move(8,8);
  await tooltip.waitFor({state:'hidden'});
  await save(initial,'/api/promotion-timeline');
  assert.equal((await budget(waitTest)).testPlanFen,72_500);
  assert.equal((await budget(waitTest)).history[0].effectiveOn,today);
  const initialScale=initialRow(waitScale).locator('form.review-initial-next');
  assert.equal(await initialScale.locator('option[value=start_scaling]').count(),0);
  const skip=await worker.request.post(baseURL+'/api/promotion-timeline',{headers:{Origin:baseURL},data:{
    fingerprint:await initialScale.getAttribute('data-fingerprint'),
    scheduleId:waitScale.schedule.id,reviewDate:yesterday,action:'plan',nextDecision:'start_scaling',totalBudget:'1000',requestKey:crypto.randomUUID(),
  }});
  assert.equal(skip.status(),422);
  assert.match(await skip.text(),/先开始测试/);
  const pureForm=normalForm(sameDayFirst);
  await fillDaily(pureForm,{spend:'80'});
  await pureForm.locator('[name=reviewDecision]').selectOption('start_scaling');
  await checkNoEntry(pureForm);
  await screenshot(pureForm.locator('.review-decision'),'04-pure-scale',pureForm.locator('[type=submit]'));
  await save(pureForm,'/api/promotion-daily',[201]);
  assert.equal((await budget(sameDayFirst)).totalCapFen,null);
  const blocked=await worker.request.post(baseURL+'/api/promotion-budget',{headers:{Origin:baseURL},data:{
    scheduleId:sameDayFirst.schedule.id,action:'set_missing',revision:1,totalBudget:'1000',
  }});
  assert.equal(blocked.status(),422);

  const retry=await dailyCase('示例 · 测试结束待定后重测','test_pending',true);
  const resume=await dailyCase('示例 · 暂停后恢复测试','test_paused');
  const active=await dailyCase('示例 · 测试转放量','testing',true);
  const saved=await dailyCase('示例 · 更正已保存次日安排','testing',false,true);
  await saveFixtureBudget(saved,74_000,38_000);
  for (const row of [retry,active,saved])
    await db.update(schema.operationsContent).set({operationType:'promotion_then_continuous'}).where(eq(schema.operationsContent.id,row.content.id));
  const savedRetest=await dailyCase('示例 · 更正已保存次日为重测','test_pending',false,true);
  const scaleResume=await dailyCase('示例 · 放量暂停后恢复','scaling_paused');
  await openWorkspace();

  await checkMeetingHelp();
  const retryForm=normalForm(retry);
  const retryHeight=(await retryForm.boundingBox())!.height;
  await fillDaily(retryForm);
  await retryForm.locator('[name=reviewDecision]').selectOption('restart_testing');
  await checkTest(retryForm,'610','复盘次日重新开始测试');
  assert.equal((await retryForm.boundingBox())!.height,retryHeight);
  await screenshot(retryForm.locator('.review-decision'),'05-retest',retryForm.locator('[type=submit]'));

  const resumed=normalForm(resume);
  await fillDaily(resumed);
  await resumed.locator('[name=reviewDecision]').selectOption('test_continue');
  await checkNoEntry(resumed);
  await screenshot(resumed.locator('.review-decision'),'07-resume-testing');

  const scales=normalForm(active);
  await fillDaily(scales,{spend:'428.5',platformOpenCount:'22',actualOpenCount:'16',platformLeadCount:'9',actualLeadCount:'6'});
  for(const action of ['test_continue','test_pause','test_pending','test_discarded']) {
    await scales.locator('[name=reviewDecision]').selectOption(action);
    await checkNoEntry(scales);
    if(action==='test_continue') await screenshot(scales.locator('.review-decision'),'09-daily-next-continue');
  }
  await scales.locator('[name=reviewDecision]').selectOption('start_scaling');
  await checkNoEntry(scales,true);
  await checkWhole(scales,'1000','测试转放量只补整帖上限');
  await whole(scales).press('Escape');
  assert.ok(!await whole(scales).isVisible());
  await revealDailyBudget(scales);
  assert.equal(await whole(scales).inputValue(),'1000');
  await whole(scales).fill('');
  await scales.evaluate((row:Element)=>row.scrollIntoView({block:'center'}));
  await settleBusinessUI(page);
  await page.screenshot({path:resolve(folder,'04-scale.png'),animations:'disabled'});
  await whole(scales).press('Escape');

  const resumable=normalForm(scaleResume);
  for(const action of ['wait_continue','formal_discarded','ended']) {
    await resumable.locator('[name=reviewDecision]').selectOption(action);
    await checkNoEntry(resumable);
  }
  await resumable.locator('[name=reviewDecision]').selectOption('scaling_continue');
  await checkNoEntry(resumable);
  await screenshot(resumable.locator('.review-decision'),'08-resume-scaling');

  const wholeTable=page.locator('[data-review-container=ready]');
  assert.match(await wholeTable.innerText(),/聚光投放数据/);
  assert.match(await wholeTable.innerText(),/业务实际/);
  assert.match(await wholeTable.innerText(),/实际成本/);
  const tableBounds=await wholeTable.evaluate((node:HTMLElement)=>({visible:node.clientWidth,total:node.scrollWidth}));
  assert.ok(tableBounds.total<=tableBounds.visible+1,'1920 截图应完整显示全部指标和保存列 '+JSON.stringify(tableBounds));
  const originalMetrics=['spend','impressionCount','clickCount','platformOpenCount','actualOpenCount','platformLeadCount','actualLeadCount'];
  for(const name of originalMetrics) assert.equal(await scales.locator('[name='+name+']').isVisible(),true);
  await wholeTable.evaluate((node:HTMLElement)=>{node.scrollLeft=0;});
  await wholeTable.evaluate((node:Element)=>window.scrollBy(0,node.getBoundingClientRect().top-156));
  await settleBusinessUI(page);
  const aligned:Array<Array<number|null>>=await wholeTable.locator('.review-pilot-grid.metric-form').evaluateAll((rows:Element[])=>rows.map(row=>['.review-entry-identity','.review-calculated','.review-decision select','.review-submit:not([hidden])'].map(sel=>row.querySelector(sel)?.getBoundingClientRect().left)));
  assert.ok(aligned.length>=3&&aligned.every(row=>row.every((x,i)=>x==null||Math.abs(x-aligned[0][i]!)<1)),JSON.stringify(aligned));
  const firstRows:Array<{title:number;action?:number;status:number}>=await wholeTable.locator('[data-initial-row]').evaluateAll((rows:Element[])=>rows.map(row=>({
    title:row.querySelector('.review-entry-identity')!.getBoundingClientRect().left,
    action:row.querySelector('[name=nextDecision]')?.getBoundingClientRect().right,
    status:row.querySelector('[data-initial-toggle]')!.getBoundingClientRect().right,
  })));
  assert.ok(firstRows.some(row=>row.action),'待定帖可直接选择次日安排');
  assert.equal(await initialScale.locator('[type=submit]').isVisible(),false,'选好安排后才显示保存按钮');
  for(const row of firstRows){
    assert.ok(Math.abs(row.title-aligned[0][0]!)<1);
    if(row.action)assert.ok(row.action>row.status&&row.action<aligned[0][1]!,'待定安排紧跟状态，早于指标行的成本列');
  }
  await wholeTable.screenshot({path:resolve(folder,'17-daily-table-1920.png'),animations:'disabled'});
  await page.screenshot({path:resolve(folder,'17b-daily-page-1920.png'),animations:'disabled'});
  for (const width of [1440,1024,390]) {
    await page.setViewportSize({width,height:width===390?844:1000});
    await decision(retryForm).scrollIntoViewIfNeeded();
    await checkAligned(retryForm,testing(retryForm),'复盘同排 '+width);
    const visibleLeft=await decision(retryForm).evaluate((el:Element)=>{
      const rect=el.getBoundingClientRect();
      return document.elementFromPoint(rect.left+4,rect.top+8)===el;
    });
    assert.ok(visibleLeft,'窄屏日期列不能盖住次日安排 '+width);
    await page.screenshot({path:resolve(folder,'retest-'+width+'.png'),animations:'disabled'});
    await testing(retryForm).press('Escape');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  }
  await page.setViewportSize({width:1920,height:1000});
  await settleBusinessUI(page);

  await page.route('**/api/promotion-daily',(route:{abort:()=>Promise<void>})=>route.abort(),{times:1});
  await revealDailyBudget(retryForm);
  await testing(retryForm).press('Enter');
  await retryForm.locator('[data-form-message]:not(:empty)').waitFor();
  await revealDailyBudget(retryForm);
  assert.equal(await testing(retryForm).inputValue(),'610');
  await page.screenshot({path:resolve(folder,'retry-draft.png'),animations:'disabled'});
  await save(retryForm,'/api/promotion-daily',[201]);
  assert.equal((await budget(retry)).testPlanFen,61_000);
  assert.equal((await budget(retry)).history.at(-1)?.effectiveOn,today);
  assert.equal((await budget(retry)).history[0].after.testPlanFen,74_000);
  // 等重试成功的行替换完毕，再操作下一批，避免刷新时关闭预算输入框。
  await savedForm(retry).waitFor({state:'attached'});
  await settleBusinessUI(page);
  await page.mouse.move(280,70);
  const filledOnce=normalForm(fillOnce);
  await filledOnce.locator('[name=reviewDecision]').selectOption('test_continue');
  for (const form of [resumed,resumable,filledOnce]) await fillDaily(form);
  await page.locator('[data-save-all]').click();
  await whole(scales).waitFor({state:'visible'});
  assert.equal(await scales.locator('[data-budget-complete]').innerText(),'继续一键保存');
  await page.mouse.move(270,70);
  await settleBusinessUI(page);
  await page.screenshot({path:resolve(folder,'batch-budget.png'),animations:'disabled'});
  await whole(scales).fill('1000');
  const [batch]=await Promise.all([
    page.waitForResponse((r:any)=>r.url().endsWith('/api/promotion-daily/batch')&&r.request().method()==='POST'),
    whole(scales).press('Enter'),
  ]);
  assert.equal(batch.status(),201,await batch.text());
  assert.equal((await budget(resume)).revision,0);
  assert.equal((await budget(active)).scaleCapFen,null);
  assert.equal((await budget(active)).testPlanFen,74_000);
  assert.equal((await budget(scaleResume)).revision,0);
  for (const [item, expected] of [[active,'start_scaling'],[scaleResume,'scaling_continue']] as const) {
    const [metric]=await db.select({decision:schema.operationsPromotionDailyMetric.reviewDecision}).from(schema.operationsPromotionDailyMetric)
      .where(and(eq(schema.operationsPromotionDailyMetric.campaignId,item.campaign.id),eq(schema.operationsPromotionDailyMetric.metricDate,yesterday)));
    assert.equal(metric.decision,expected);
  }

  const correction=savedForm(saved);
  await correction.locator('[data-continue-review]').click();
  await correction.locator('[name=reviewDecision]').selectOption('start_scaling');
  await checkNoEntry(correction,true);
  await checkWhole(correction,'1000','更正转放量只补整帖上限');
  await screenshot(correction.locator('.review-decision'),'12-correct-saved-next');
  await saveCorrection(correction,saved.campaign.id,'示例核对次日安排');
  assert.equal((await budget(saved)).scaleCapFen,38_000);
  assert.equal((await budget(saved)).testPlanFen,74_000);
  assert.equal((await budget(saved)).totalCapFen,120_000);

  const retestCorrection=savedForm(savedRetest);
  await retestCorrection.locator('[data-continue-review]').click();
  await retestCorrection.locator('[name=reviewDecision]').selectOption('restart_testing');
  await checkTest(retestCorrection,'685','已保存复盘更正为次日重测');
  await screenshot(retestCorrection.locator('.review-decision'),'12b-correct-saved-retest');
  await saveCorrection(retestCorrection,savedRetest.campaign.id,'示例更正为次日重新开始测试');
  assert.equal((await budget(savedRetest)).testPlanFen,68_500);

  const held=await post('示例 · 待定区间到期安排','2026-11-30');
  const legacy={scheduleId:held.schedule.id,reviewDate:'2026-11-30'};
  await changePromotionTimeline(db,timelineSchema.parse({...legacy,action:'start_testing'}),actor,now);
  await changePromotionTimeline(db,timelineSchema.parse({...legacy,action:'pause',reason:'示例待定'}),actor,now);
  // 旧待定区间从启用每日复盘的第一天接续，不在详情里直接安排。
  await db.update(schema.operationsPromotionCampaign).set({dailyReviewEnabledOn:yesterday})
    .where(eq(schema.operationsPromotionCampaign.scheduleId,held.schedule.id));
  await openWorkspace();
  const heldCard=page.locator('[data-lifecycle-schedule="'+held.schedule.id+'"]');
  await heldCard.locator('header [data-inspector-key]').click();
  await page.locator('[data-inspector] summary').filter({hasText:'待定与暂停记录'}).click();
  await page.locator('[data-inspector] .wait-ranges').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-inspector] [data-timeline-form]').count(),0);
  await page.locator('[data-inspector] [data-close-inspector]:visible').click();
  const range=normalForm(held);
  assert.equal(await range.locator('input[name=metricDate]').inputValue(),yesterday);
  await fillDaily(range);
  await range.locator('[name=reviewDecision]').selectOption('restart_testing');
  await checkTest(range,'810','待定区间到期后重测');
  assert.equal(await range.locator('option[value=test_continue]').count(),0);
  await screenshot(range.locator('[data-daily-budget]'),'13-held-next-retest');
  await save(range,'/api/promotion-daily',[201]);
  assert.equal((await budget(held)).testPlanFen,81_000);

  const fromMeeting=await dailyCase('示例 · 更正例会次日放量','test_paused',true);
  await db.update(schema.operationsContent).set({operationType:'promotion_then_continuous'}).where(eq(schema.operationsContent.id,fromMeeting.content.id));
  const meetingRetest=await dailyCase('示例 · 更正例会次日重测','test_pending');
  const [meeting]=await db.insert(schema.operationsReviewMeeting).values({
    name:'示例周例会',periodStart:'2026-11-24',periodEnd:'2026-11-30',meetingAt:time(yesterday),
    createdByLabel:employee.username,status:'completed',currentVersionNumber:2,
  }).returning();
  await db.insert(schema.operationsReviewMeetingVersion).values({
    meetingId:meeting.id,versionNumber:2,changeSummary:'示例会后安排',finalizedByLabel:employee.username,createdAt:time(yesterday),
    snapshot:{schemaVersion:4,finalizationStage:'post',decisionEffectiveOn:today,generated:{meetingDecisions:[fromMeeting,meetingRetest].map(item=>({
      id:meeting.id+':'+item.campaign.id+':'+today,campaignId:item.campaign.id,scheduleId:item.schedule.id,
      effectiveOn:today,targetStatus:'test_discarded',stageType:'testing',meetingId:meeting.id,versionNumber:2,label:'示例周例会',
    }))}},
  });
  await openWorkspace();
  await normalForm(fromMeeting).locator('[data-meeting-change]').click();
  const meetingChange=page.locator('[data-meeting-change-form]:visible');
  await meetingChange.locator('[name=targetStatus]').selectOption('scaling');
  await checkNoEntry(meetingChange,true);
  await checkWhole(meetingChange,'1000','例会改为放量时补整帖上限');
  await meetingChange.locator('[name=reason]').fill('示例核对后调整放量');
  await screenshot(meetingChange,'14-meeting-next-change');
  await save(meetingChange,'/api/meeting-decisions');
  assert.equal((await budget(fromMeeting)).scaleCapFen,null);
  assert.equal((await budget(fromMeeting)).testPlanFen,74_000);

  await openWorkspace();
  await normalForm(meetingRetest).locator('[data-meeting-change]').click();
  const meetingRetestForm=page.locator('[data-meeting-change-form]:visible');
  await meetingRetestForm.locator('[name=targetStatus]').selectOption('restart_testing');
  await checkTest(meetingRetestForm,'825','例会更正为次日重测');
  await meetingRetestForm.locator('[name=reason]').fill('示例核对后调整为重新开测');
  const meetingBox=await meetingRetestForm.boundingBox();
  assert.ok(meetingBox && meetingBox.width<=324,'例会更正浮层保持窄宽');
  await screenshot(meetingRetestForm,'14b-meeting-retest');
  await save(meetingRetestForm,'/api/meeting-decisions');
  assert.equal((await budget(meetingRetest)).testPlanFen,82_500);

  const sameDay=await dailyCase('示例 · 更正当日恢复测试','test_paused');
  await openWorkspace();
  await normalForm(sameDay).locator('[data-toggle-day-state]').click();
  const sameDayForm=page.locator('[data-day-state-form]:visible');
  await sameDayForm.locator('[name=targetStatus]').selectOption('testing');
  await checkNoEntry(sameDayForm);
  const sameDayBox=await sameDayForm.boundingBox();
  assert.ok(sameDayBox && sameDayBox.width<=324,'当日更正浮层保持窄宽');
  await sameDayForm.locator('[name=reason]').fill('示例 · 核对实际恢复日期');
  await screenshot(sameDayForm,'15-same-day-status-recovery');
  const onDay=await save(sameDayForm,'/api/promotion-timeline',[200,409]);
  if(onDay.status()===409){
    const replay=page.waitForResponse((r:any)=>r.url().endsWith('/api/promotion-timeline')&&r.request().method()==='POST'&&r.status()===200);
    await respondToBusinessConfirm(page,true);
    assert.equal((await replay).status(),200);
  }
  assert.equal((await budget(sameDay)).revision,0);

  await writeFile(clockFile,'2026-12-04T12:00:00+08:00');
  await openWorkspace();
  const retryToScale=normalForm(retry).filter({has:page.locator('input[name=metricDate][value="'+today+'"]')});
  await fillDaily(retryToScale,{spend:'250'});
  await retryToScale.locator('[name=reviewDecision]').selectOption('start_scaling');
  await checkNoEntry(retryToScale,true);
  await checkWhole(retryToScale,'1100','复测后的转放量只填写整帖预算');
  await screenshot(retryToScale.locator('.review-decision'),'06-retest-to-scale',retryToScale.locator('[type=submit]'));
  await save(retryToScale,'/api/promotion-daily',[201]);
  const rescaled=await readPromotionBudget(db,retry.schedule.id,'2026-12-04');
  assert.equal(rescaled.totalPlanFen,110_000);
  assert.equal(rescaled.testPlanFen,61_000);
  const historical=await dailyCase('示例 · 更正历史测试日','test_paused',true,true);
  await db.update(schema.operationsContent).set({operationType:'promotion_then_continuous'})
    .where(eq(schema.operationsContent.id,historical.content.id));
  // 原复盘记为次日转放量。改成当日已放量时，前一天有测试复盘，后一天仍保留放量。
  await db.update(schema.operationsPromotionDailyMetric).set({reviewDecision:'start_scaling'})
    .where(and(eq(schema.operationsPromotionDailyMetric.campaignId,historical.campaign.id),
      eq(schema.operationsPromotionDailyMetric.metricDate,yesterday)));
  const recorded=await db.select().from(schema.operationsPromotionDailyMetric)
    .where(eq(schema.operationsPromotionDailyMetric.campaignId,historical.campaign.id));
  for (const metric of recorded.sort((a,b)=>a.metricDate.localeCompare(b.metricDate))) {
    await page.goto(baseURL+'/business/daily-promotion-review?view=history&from='+before+'&to='+today+'&campaign='+metric.id);
    await page.locator('[data-edit-trigger="'+metric.id+'"]').click();
    const edit=page.locator('dialog[open] [data-history-edit-form]');
    await edit.waitFor({state:'visible'});
    const status=edit.locator('[name=dayStatus]');
    if (metric.metricDate===before) {
      assert.equal(await status.locator('option[value=scaling]').count(),0);
    } else {
      await status.selectOption('scaling');
      await whole(edit).waitFor({state:'visible'});
      assert.equal(await whole(edit).inputValue(),'');
      assert.equal(await whole(edit).evaluate((field:HTMLInputElement)=>field.required),true);
      await whole(edit).fill('1000');
      await screenshot(edit.locator('.promotion-budget-pair'),'19-history',edit.locator('header'));
      await status.selectOption('test_paused');
      await checkNoEntry(edit);
      await status.selectOption('scaling');
      await whole(edit).fill('1000');
      const patched=page.waitForResponse((response:any)=>response.url().endsWith('/api/promotion-daily/'+metric.id)&&response.request().method()==='PATCH'&&response.status()!==409);
      await edit.locator('[type=submit]').click();
      await respondToBusinessConfirm(page,true);
      const result=await patched;
      assert.equal(result.status(),200);
      assert.equal((await budget(historical)).totalPlanFen,100_000);
      await page.waitForLoadState('networkidle');
    }
  }

  await page.goto(baseURL+'/business/settings?view=guide#guide-budget');
  const guide=page.locator('#guide-budget');
  await guide.waitFor({state:'visible'});
  await settleBusinessUI(page);
  assert.match(await guide.innerText(),/纯推广[\s\S]+推广后持续复盘帖[\s\S]+整帖总预算/);
  await guide.locator('h2').evaluate((el:HTMLElement)=>el.blur());
  await guide.screenshot({path:resolve(folder,'20-guide.png'),animations:'disabled'});
  await writeFile(clockFile,now.toISOString());
  const sample=await dailyCase('测试预算入口示例','testing',false,true);
  await saveFixtureBudget(sample,70_000);
  await db.update(schema.operationsPromotionDailyMetric).set({spend:'276.53'}).where(eq(schema.operationsPromotionDailyMetric.campaignId,sample.campaign.id));
  const target=baseURL+'/business/daily-promotion-review?view=history&mode=post&campaign='+sample.campaign.id;
  await page.goto(target);
  const staffBudget=page.locator('[data-inspector] [data-promotion-budget-panel]').first();
  await staffBudget.waitFor();
  assert.equal(await staffBudget.locator('[data-budget-open]').count(),1);
  const patch={scheduleId:sample.schedule.id,revision:1,action:'correct',reason:'更正测试记录',
    changes:[{scheduleId:sample.schedule.id,stage:'testing',startedOn:yesterday,amount:'730'}]};
  const endpoint=baseURL+'/api/promotion-budget';
  const headers={Origin:baseURL};
  await staffBudget.locator('[data-budget-open]').click();
  assert.equal(await staffBudget.locator('select[name=scope]').count(),0);
  await staffBudget.locator('[data-budget-line] input:enabled').first().fill('730');
  await staffBudget.locator('[name=reason]').fill('更正测试记录');
  await settleBusinessUI(page);
  await page.locator('[data-inspector]:visible').first().screenshot({path:resolve(folder,'employee-correction.png'),animations:'disabled'});
  await staffBudget.locator('[data-budget-cancel]').click();
  assert.equal((await worker.request.post(endpoint,{headers,data:{...patch,reason:''}})).status(),422);
  const boss=await browser.newContext({viewport:{width:1440,height:940},reducedMotion:'reduce',locale:'zh-CN',timezoneId:'Asia/Shanghai'});
  assert.equal((await boss.request.post(baseURL+'/api/auth/sign-in/username',{headers,data:admin})).status(),200);
  const viewer=await boss.newPage();
  viewer.setDefaultTimeout(6500);
  viewer.on('pageerror',(error:Error)=>errors.push(error.message));
  const check=viewer.locator('[data-inspector] [data-promotion-budget-panel]').first();
  const drawer=viewer.locator('[data-inspector]:visible').first();
  const capture=async (name:string)=>{
    await settleBusinessUI(viewer);
    await drawer.screenshot({path:resolve(folder,name+'.png'),animations:'disabled'});
  };
  await viewer.goto(target);
  await check.waitFor();
  assert.match(await check.innerText(),/700.00[\s\S]+840.00[\s\S]+276.53/);
  await capture('21-active');
  const editBudget=check.locator('[data-budget-open]');
  await editBudget.press('Enter');
  const field=check.locator('[data-stage=testing] input');
  await field.fill('720');
  await check.locator('[name=reason]').fill('更正本轮测试预算');
  assert.equal(await check.locator('[data-budget-cap]').innerText(),'¥864.00');
  assert.equal(await check.locator('select[name=scope]').count(),0);
  await capture('22-correct');
  await check.locator('[data-budget-cancel]').click();
  assert.equal(await check.locator('[data-budget-cap]').innerText(),'¥840.00');
  await editBudget.click();
  await field.fill('720');
  await check.locator('[name=reason]').fill('更正本轮测试预算');
  await viewer.route('**/api/promotion-budget',(route:any)=>route.abort(),{times:1});
  const saveBudget=check.getByRole('button',{name:'保存',exact:true});
  await saveBudget.click();
  await respondToBusinessConfirm(viewer,true);
  await check.locator('output:not(:empty)').waitFor();
  assert.equal(await field.inputValue(),'720');
  await capture('23-retry');
  await saveBudget.click();
  await respondToBusinessConfirm(viewer,true);
  await check.getByText('预算已保存。',{exact:true}).waitFor();
  assert.equal((await budget(sample)).testPlanFen,72_000);
  assert.equal((await readPromotionBudget(db,sample.schedule.id,yesterday)).testPlanFen,72_000);
  assert.equal((await boss.request.post(endpoint,{headers,data:patch})).status(),409);
  assert.equal((await boss.request.post(endpoint,{headers,data:{...patch,revision:2,changes:[{...patch.changes[0],stage:'scaling'}]}})).status(),422);
  await viewer.goto(baseURL+'/business/operations-schedule?display=ledger&month=2026-12&row='+sample.schedule.id);
  const link=viewer.locator('[data-promotion-history-link]');
  await link.waitFor();
  assert.equal(await check.count(),0);
  await link.click();
  await check.waitFor();
  assert.equal(await check.locator('[data-budget-cap]').innerText(),'¥864.00');
  await capture('24-history-from-schedule');
  await boss.close();
  assert.deepEqual(errors,[]);
  await writeFile(resolve(folder,'layout.json'),JSON.stringify(geometry,null,2)+'\n');
  console.log('员工推广安排验收通过：无预算发布、首次测试、重新测试、转放量、恢复、例会与批量。');
} catch(error) {
  await page.screenshot({path:resolve(folder,'debug.png')}).catch(()=>{});
  console.error(fixture.logs().slice(-2600));
  throw error;
} finally {
  await browser.close();
  await fixture.stop();
}
