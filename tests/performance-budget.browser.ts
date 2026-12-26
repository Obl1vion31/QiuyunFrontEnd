import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {eq} from 'drizzle-orm';
import * as s from '../src/db/schema';
import type {PerformanceWorkspace} from '../src/db/performance-types';
import {startPostgresFixture} from './postgres.fixture';
import {admin, employee} from './auth.fixture';
import {respondToBusinessConfirm, settleBusinessUI} from './business-confirm.helper';

const evidence = resolve(process.env.PERFORMANCE_EVIDENCE_DIR ?? '.tools/test-artifacts/performance-budget');
await mkdir(evidence, {recursive: true});
const clockFile = resolve(evidence, 'clock.txt');
await writeFile(clockFile, '2026-12-19T10:00:00+08:00');
const {chromium} = await import('./playwright.mjs');
const fixture = await startPostgresFixture({clockFile, entry: 'tests/vercel-server.fixture.mjs', accounts: [admin, employee]});
const {db, baseURL} = fixture;
const api = baseURL + '/api/performance';
const web = baseURL + '/business/performance?month=2026-12';
const browser = await chromium.launch({headless: true, executablePath: process.env.PERFORMANCE_CHROMIUM}).catch(async (error: unknown) => {
  await fixture.stop();
  throw error;
});

try {
  const [content] = await db.insert(s.operationsContent).values({operationType: 'promotion_then_continuous'}).returning();
  const [version] = await db.insert(s.operationsContentVersion).values({
    contentId: content.id, versionNumber: 0, workType: 'new', contentName: 'TMUA 模考与变式训练 · 隔离验收',
    subjectId: 'tmua', categoryId: 'small-class-or-tutoring',
  }).returning();
  const published = new Date('2026-12-03T10:00:00+08:00');
  const [schedule] = await db.insert(s.operationsContentSchedule).values({
    contentVersionId: version.id, plannedPublishAt: published, planEffectiveAt: published, actualPublishAt: published,
    createdAt: published, completionStatus: 'on_time', isPromoted: true, promotionStatus: 'testing',
  }).returning();
  const [campaign] = await db.insert(s.operationsPromotionCampaign).values({
    scheduleId: schedule.id, startedOn: '2026-12-03', initialStage: 'testing', currentStage: null,
    currentStatus: 'ended', endedOn: '2026-12-09', dailyReviewEnabledOn: '2026-12-03',
  }).returning();
  await db.insert(s.operationsPromotionBudget).values({
    contentId: content.id, testPlanFen: 20000, totalCapFen: 100000, updatedAt: published,
  });
  await db.insert(s.operationsPromotionDailyMetric).values({
    campaignId: campaign.id, metricDate: '2026-12-03', dailyStatus: 'active', stageTypeSnapshot: 'testing', spend: '276.53',
    platformOpenCount: 1, actualOpenCount: 1, platformLeadCount: 1, actualLeadCount: 1, reviewDecision: 'start_scaling',
  });

  const [scaling] = await db.insert(s.operationsPromotionDailyMetric).values({
    campaignId: campaign.id, metricDate: '2026-12-09', dailyStatus: 'active', stageTypeSnapshot: 'scaling', spend: '63.47',
    platformOpenCount: 1, actualOpenCount: 1, platformLeadCount: 1, actualLeadCount: 1, reviewDecision: 'ended',
  }).returning();

  const [scalingContent] = await db.insert(s.operationsContent).values({operationType: 'promotion_only'}).returning();
  const [scalingVersion] = await db.insert(s.operationsContentVersion).values({
    contentId: scalingContent.id, versionNumber: 0, workType: 'new', contentName: '纯推广只放量 · 隔离验收',
    subjectId: 'tmua', categoryId: 'small-class-or-tutoring',
  }).returning();
  const [scalingSchedule] = await db.insert(s.operationsContentSchedule).values({
    contentVersionId: scalingVersion.id, plannedPublishAt: published, planEffectiveAt: published, actualPublishAt: published,
    createdAt: published, completionStatus: 'on_time', isPromoted: true, promotionStatus: 'scaling',
  }).returning();
  const [scalingCampaign] = await db.insert(s.operationsPromotionCampaign).values({
    scheduleId: scalingSchedule.id, startedOn: '2026-12-03', initialStage: 'scaling',
    currentStage: 'scaling', currentStatus: 'scaling', dailyReviewEnabledOn: '2026-12-03',
  }).returning();
  await db.insert(s.operationsPromotionDailyMetric).values({
    campaignId: scalingCampaign.id, metricDate: '2026-12-04', dailyStatus: 'active', stageTypeSnapshot: 'scaling', spend: '269.92',
    platformOpenCount: 1, actualOpenCount: 1, platformLeadCount: 1, actualLeadCount: 1, reviewDecision: 'scaling_continue',
  });

  const addHistory = async (title:string,from:string,to:string,pieces: Array<[string,string,'testing'|'scaling',string]>,testPlan?:number) => {
    const [content] = await db.insert(s.operationsContent).values({operationType:'promotion_then_continuous'}).returning();
    const [version] = await db.insert(s.operationsContentVersion).values({
      contentId:content.id,versionNumber:0,workType:'new',contentName:title,subjectId:'tmua',categoryId:'small-class-or-tutoring',
    }).returning();
    const at = new Date(from+'T09:00:00+08:00');
    const scaled=pieces.some(item=>item[2]==='scaling');
    const status=scaled?'ended':'test_discarded';
    const [schedule] = await db.insert(s.operationsContentSchedule).values({
      contentVersionId:version.id,plannedPublishAt:at,planEffectiveAt:at,actualPublishAt:at,createdAt:at,
      completionStatus:'on_time',isPromoted:true,promotionStatus:status,
    }).returning();
    const [campaign] = await db.insert(s.operationsPromotionCampaign).values({
      scheduleId:schedule.id,startedOn:from,initialStage:'testing',currentStage:null,currentStatus:status,endedOn:to,dailyReviewEnabledOn:from,
    }).returning();
    if(testPlan!==undefined)
      await db.insert(s.operationsPromotionBudget).values({contentId:content.id,testPlanFen:testPlan,totalCapFen:100_000,updatedAt:at});
    await db.insert(s.operationsPromotionDailyMetric).values(pieces.map(([metricDate,spend,stageTypeSnapshot,reviewDecision])=>({
      campaignId:campaign.id, metricDate, spend, stageTypeSnapshot, reviewDecision, dailyStatus:'active',
      platformOpenCount:0,actualOpenCount:0,platformLeadCount:0,actualLeadCount:0,
    })));
    return {content,schedule};
  };
  await db.insert(s.operationsCategory).values({id:'interview-exam',name:'面试课真题',sortOrder:100});
  await db.insert(s.operationsSubjectCategory).values({subjectId:'interview',categoryId:'interview-exam'});
  const referencePost=await addHistory('面试课真题 · 核对示例','2026-11-29','2026-12-02',[
    ['2026-11-29','206.15','testing','start_scaling'],['2026-11-30','868.34','scaling','scaling_continue'],
    ['2026-12-01','115.25','scaling','scaling_continue'],['2026-12-02','102.26','scaling','ended'],
  ]);
  await db.update(s.operationsContentVersion).set({subjectId:'interview',categoryId:'interview-exam'})
    .where(eq(s.operationsContentVersion.contentId,referencePost.content.id));
  const tested=await addHistory('TMUA 模考与变式训练 · 测试淘汰','2026-12-03','2026-12-06',[
    ['2026-12-03','143.70','testing','test_discarded'],
  ],20_000);

  const context = await browser.newContext({viewport: {width: 1440, height: 900}, locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce'});
  const login = async (ctx: typeof context, data: {username: string; password: string}) => {
    const response = await ctx.request.post(baseURL + '/api/auth/sign-in/username', {headers: {Origin: baseURL}, data});
    assert.equal(response.status(), 200);
  };
  await login(context, admin);
  const referenceSaved=await context.request.post(baseURL+'/api/promotion-budget',{headers:{Origin:baseURL},data:{
    scheduleId:referencePost.schedule.id,revision:0,action:'reference',referenceTotal:'1000',reason:'负责人确认整帖预算为 1,000 元，覆盖测试和放量。',
  }});
  assert.equal(referenceSaved.status(),200,await referenceSaved.text());
  assert.equal((await referenceSaved.json()).budget.totalCapFen,120_000);
  const correction=async (scheduleId:string,starts:string[],amount:string,revision=0)=>{
    const response=await context.request.post(baseURL+'/api/promotion-budget',{headers:{Origin:baseURL},data:{
      scheduleId,revision,action:'correct',reason:'隔离测试逐轮核对预算',
      changes:starts.map(startedOn=>({scheduleId,startedOn,stage:'testing',amount})),
    }});
    assert.equal(response.status(),200,await response.text());
  };
  await correction(referencePost.schedule.id,['2026-11-29'],'200',1);
  const rounds=async (title:string,amounts:string[])=>{
    const item=await addHistory(title,'2026-11-14','2026-12-13',[
      ['2026-11-14',amounts[0],'testing','restart_testing'],['2026-11-15',amounts[1],'testing','restart_testing'],
      ['2026-11-16',amounts[2],'testing','start_scaling'],['2026-12-13',amounts[3],'scaling','ended'],
    ]);
    await db.update(s.operationsContent).set({operationType:'promotion_only'}).where(eq(s.operationsContent.id,item.content.id));
    await db.update(s.operationsContentVersion).set({subjectId:'interview',categoryId:'interview-exam'})
      .where(eq(s.operationsContentVersion.contentId,item.content.id));
    await correction(item.schedule.id,['2026-11-14','2026-11-15','2026-11-16'],'700');
    return item.content.id;
  };
  const within=await rounds('面试课第二轮③ · 核对示例',['512.92','836.39','635.72','2152.56']);
  const above=await rounds('面试课第一轮② · 核对示例',['616.48','660.84','924.03','3540.99']);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error: Error) => errors.push(error.message));
  const panel = page.locator('#performance-review-inspector');
  const summary = panel.locator('[data-performance-budget]');
  const execution = panel.locator('[data-budget-execution]');
  const amount = panel.locator('[data-budget-settled-amount]');
  const choice = (name: string) => panel.getByRole('radio', {name, exact: true});
  const id = 'budget:' + content.id;
  const inspectUrl = web + '&review=' + encodeURIComponent(id);
  const open = async (suffix = '') => {
    await page.goto(inspectUrl + suffix);
    await page.locator('[data-performance-ready=true]').waitFor();
    await panel.waitFor({state: 'visible'});
  };
  const picture = async (name: string) => {
    await settleBusinessUI(page);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await panel.screenshot({path: resolve(evidence, name + '.png'), animations: 'disabled'});
  };
  const receive = (action: string) => page.waitForResponse((response: any) => response.url() === api &&
    response.request().method() === 'POST' && response.request().postDataJSON()?.action === action);
  const preview = async () => {
    const waiting = receive('preview');
    await panel.getByRole('button', {name: '预览金额', exact: true}).click();
    const response = await waiting;
    assert.equal(response.status(), 200, await response.text());
    await panel.locator('[data-performance-preview]').waitFor();
    return await response.json() as PerformanceWorkspace;
  };
  const save = async () => {
    const waiting = receive('save');
    await panel.getByRole('button', {name: '保存扣款决定'}).click();
    const response = await waiting;
    assert.equal(response.status(), 200, await response.text());
    await panel.waitFor({state: 'hidden'});
    return await response.json() as PerformanceWorkspace;
  };

  await page.goto(web);
  await page.locator('[data-performance-ready=true]').waitFor();
  const spendGroup = page.locator('[data-performance-group=spend]');
  assert.equal(await spendGroup.getAttribute('open'), null);
  await spendGroup.locator('summary').click();
  const pureSpend = spendGroup.locator('[data-performance-row="budget:' + scalingContent.id + '"]');
  assert.equal(await pureSpend.count(),0);
  assert.doesNotMatch(await spendGroup.innerText(),/本月实际花费/);
  const referenceRow=spendGroup.locator('[data-performance-row="budget:'+referencePost.content.id+'"]');
  const testedRow=spendGroup.locator('[data-performance-row="budget:'+tested.content.id+'"]');
  assert.match(await spendGroup.locator('summary').innerText(),/投放预算核对/);
  const threeRounds=spendGroup.locator('[data-performance-row="budget:'+within+'"]');
  assert.equal(await threeRounds.locator('.performance-budget-line').count(),3);
  assert.doesNotMatch(await threeRounds.innerText(),/整帖|4,137.59|待决定/);
  assert.deepEqual(await threeRounds.locator('.performance-budget-line strong').allTextContents(),['¥512.92','¥836.39','¥635.72']);
  const excessRow=spendGroup.locator('[data-performance-row="budget:'+above+'"]');
  assert.equal(await excessRow.getByText('待决定是否扣款').count(),1);
  assert.match(await excessRow.locator('.performance-budget-line').last().innerText(),/第 3 轮测试\s+¥700.00\s+¥840.00\s+¥924.03\s+超出 ¥84.03/);
  assert.match(await referenceRow.innerText(),/测试\s+¥200.00\s+¥240.00\s+¥206.15\s+上限内/);
  assert.match(await referenceRow.innerText(),/整帖\s+¥1,000.00\s+¥1,200.00\s+¥1,292.00\s+超出 ¥92.00\s+待决定是否扣款/);
  assert.match(await testedRow.innerText(),/淘汰[\s\S]*测试\s+¥200.00\s+¥240.00\s+¥143.70\s+上限内，无需处理/);
  assert.doesNotMatch(await testedRow.innerText(),/整帖|待决定/);
  for(const width of [1920,1024,390,1440]){
    await page.setViewportSize({width,height:900});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await spendGroup.screenshot({path:resolve(evidence,'budget-list-'+width+'.png'),animations:'disabled'});
  }
  await spendGroup.screenshot({path:resolve(evidence,'09-performance-list.png'),animations:'disabled'});
  await referenceRow.getByRole('button',{name:'查看详情'}).click();
  await panel.waitFor({state:'visible'});
  assert.match(await summary.innerText(),/整帖预算\s+¥1,000.00\s+整帖上限\s+¥1,200.00/);
  assert.match(await summary.innerText(),/超出整帖上限\s+¥92.00/);
  await picture('10-reference-92');
  const disclosure=panel.locator('.performance-budget-record > summary');
  const link=panel.getByRole('link',{name:'查看投放复盘'});
  assert.equal((await disclosure.innerText()).trim(),'原始记录');
  const before=await disclosure.boundingBox(),beforeLink=await link.boundingBox();
  assert.ok(before && beforeLink && Math.abs(before.y+before.height/2-beforeLink.y-beforeLink.height/2)<2);
  await page.emulateMedia({reducedMotion:'no-preference'});
  const record=panel.locator('.performance-budget-record');
  for(const direction of ['open','close']){
    const sizes=await record.evaluate(async(el:HTMLDetailsElement)=>{
      const start=el.offsetHeight;
      el.querySelector('summary')!.click();
      while(el.hasAttribute('data-folding')){
        await new Promise(requestAnimationFrame);
        const opacity=Number(getComputedStyle(el,'::details-content').opacity);
        if(opacity>0.1 && opacity<0.9 && el.offsetHeight!==start)break;
      }
      return [start,el.offsetHeight];
    });
    await page.screenshot({path:resolve(evidence,'record-'+direction+'.png')});
    await record.evaluate(async(el:HTMLElement)=>{
      while(el.hasAttribute('data-folding'))await new Promise(requestAnimationFrame);
    });
    const end=await record.evaluate((el:HTMLElement)=>el.offsetHeight);
    assert(sizes[1]>Math.min(sizes[0],end)&&sizes[1]<Math.max(sizes[0],end),direction+' '+sizes+' '+end);
    assert.equal(await record.getAttribute('data-folding'),null);
  }
  await disclosure.click();
  await panel.getByText('预算约定',{exact:true}).waitFor();
  await panel.evaluate(async (node:HTMLElement)=>{await Promise.allSettled(node.getAnimations({subtree:true}).map(animation=>animation.finished));});
  assert.deepEqual(await disclosure.boundingBox(),before);
  assert.deepEqual(await link.boundingBox(),beforeLink);
  await picture('10b-reference-expanded');
  await disclosure.press('Space');
  await panel.locator('.performance-budget-record[open]').waitFor({state:'detached'});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:390,height:844});
  await disclosure.press('Enter');
  await picture('10c-reference-narrow');
  await page.setViewportSize({width:1440,height:900});
  await choice('扣款').check();
  assert.equal(Number(await panel.getByLabel('扣款金额（元）').inputValue()),92);
  assert.equal((await preview()).result!.total,6908);
  await picture('10d-deduct-92');
  assert.equal((await save()).result!.total,6908);
  await referenceRow.getByRole('button',{name:'查看详情'}).click();
  await panel.getByRole('button',{name:'修改扣款决定'}).click();
  await choice('不扣款').check();
  assert.equal((await preview()).result!.total,7000);
  assert.equal((await save()).result!.total,7000);
  await testedRow.getByRole('button',{name:'查看详情'}).click();
  await panel.waitFor({state:'visible'});
  assert.doesNotMatch(await summary.innerText(),/整帖预算|整帖上限/);
  await picture('11-discarded-testing');
  await panel.getByRole('button',{name:'关闭详情'}).click();
  await panel.waitFor({state:'hidden'});
  const ongoingWorkspace = await (await context.request.get(api+'?month=2026-12')).json() as PerformanceWorkspace;
  const ongoingAttempt = await context.request.post(api,{headers:{Origin:baseURL},data:{
    action:'preview',month:'2026-12',staff:ongoingWorkspace.staff,revision:ongoingWorkspace.revision,
    decisions:{['budget:'+scalingContent.id]:{budgetDecision:'no_deduction',note:'隔离校验',confirmed:true}},
  }});
  assert.equal(ongoingAttempt.status(),409,'投放未结束，提交已移出明细的记录会要求刷新');
  const overBudget = spendGroup.locator('[data-performance-row="' + id + '"]');
  assert.match(await overBudget.innerText(), /2026-12-09 结束[\s\S]*待决定是否扣款/);
  assert.equal(await overBudget.locator('[data-performance-confirm]').count(), 0);

  await open('&view=review');
  assert.equal(await spendGroup.getAttribute('open'), '');
  assert.equal(await execution.innerText(), '待决定是否扣款');
  assert.equal(await amount.innerText(), '¥0.00');
  assert.ok(await choice('扣款').isVisible());
  assert.ok(!await choice('扣款').isChecked());
  assert.doesNotMatch(await spendGroup.innerText(),/协议|条款|告知记录|扣款约定/);
  const initialTotal = ongoingWorkspace.result!.total;
  assert.equal(initialTotal, 7000);
  await disclosure.click();
  assert.match(await panel.innerText(),/扣款协议\s+本月无生效记录/);
  await picture('01b-协议在详情');
  await disclosure.click();
  assert.equal(await page.getByRole('radio', {name: '月度核算', exact: true}).isChecked(), true);
  assert.equal(await page.locator('[data-performance-open="' + id + '"]').count(), 1);
  assert.match(await summary.innerText(), /整段投放花费\s+¥340.00\s+测试花费合计\s+¥276.53\s+放量花费合计\s+¥63.47\s+整帖上限\s+¥1,000.00/);
  assert.match(await summary.innerText(), /测试预算\s+¥200.00\s+2026-12-03\s+测试上限\s+¥240.00/);
  assert.doesNotMatch(await summary.innerText(),/本月.*花费/);
  assert.match(await summary.innerText(), /测试超支\s+¥36.53/);
  assert.equal(await panel.getByLabel('扣款金额（元）').isVisible(), false);
  await picture('01-实际花费和上限-1440');
  const openerUrl=page.url();
  const tabPromise=page.waitForEvent('popup');
  await link.click();
  const tab=await tabPromise;
  await tab.waitForURL((url: URL) => url.pathname === '/business/daily-promotion-review' &&
    url.searchParams.get('from') === '2026-12-03' && url.searchParams.get('to') === '2026-12-09' && url.searchParams.get('content') === content.id);
  assert.equal(await tab.locator('.history-filters [name=from]').inputValue(), '2026-12-03');
  assert.equal(await tab.locator('.history-filters [name=to]').inputValue(), '2026-12-09');
  await settleBusinessUI(tab);
  await tab.screenshot({path:resolve(evidence,'12-new-tab.png'),animations:'disabled'});
  await tab.close();
  assert.equal(page.url(),openerUrl);
  assert.ok(await panel.isVisible());
  await choice('扣款').check();
  await panel.getByLabel('扣款金额（元）').waitFor();
  assert.equal(await panel.getByLabel('扣款金额（元）').inputValue(), '36.53');
  assert.equal(await execution.innerText(), '待保存');
  assert.equal(await amount.innerText(), '¥36.53');
  assert.equal((await preview()).result?.overspendAmount, 36.53);
  assert.equal(await page.locator('[data-performance-total]').innerText(), '¥7,000.00');
  await picture('02-扣款预览');
  const proposed = await save();
  assert.equal(proposed.result!.total, 6963.47);
  assert.equal(proposed.decisions[id].budgetNotice, undefined);
  assert.equal(proposed.agreementApplies, false);
  const monthly = page.locator('.performance-surface').first();
  const checkList = async (name: string, total: string, status: RegExp) => {
    await settleBusinessUI(page);
    assert.equal(await page.locator('[data-performance-total]').innerText(),total);
    assert.match(await overBudget.innerText(),status);
    assert.equal(await monthly.locator('.performance-summary > div').count(), 5, '超支扣款只列一次');
    assert.doesNotMatch(await monthly.innerText(), /缺少|扣款约定|告知记录|协议条款/);
    await monthly.screenshot({path:resolve(evidence,name+'.png'),animations:'disabled'});
  };
  await checkList('02b-保存后当月扣款', '¥6,963.47', /试算扣款 ¥36.53/);

  await open();
  await panel.getByRole('button', {name: '修改扣款决定'}).click();
  assert.equal(await execution.innerText(),'已计入试算');
  assert.equal(await amount.innerText(),'¥36.53');
  await choice('不扣款').check();
  assert.equal(await amount.innerText(),'¥0.00');
  assert.equal((await preview()).result!.total, initialTotal);
  assert.equal((await save()).result!.total, initialTotal);
  await checkList('03b-保存后当月不扣', '¥7,000.00', /本笔不扣/);
  await open();
  await panel.getByRole('button', {name:'修改扣款决定'}).click();
  const reason = '核实后由项目承担';
  await panel.getByLabel('不扣款原因').fill(reason);
  let respondToSave = () => {};
  const slowSave = new Promise<void>(resolve => { respondToSave = resolve; });
  await page.route(api, async (route: any) => {
    if (route.request().postDataJSON()?.action !== 'save') return route.continue();
    await slowSave;
    await route.fulfill({status: 503, json: {message: '隔离验收 · 暂时无法保存'}});
  });
  try {
    const saving = receive('save');
    await panel.getByRole('button', {name: '保存扣款决定'}).click();
    await panel.getByRole('button', {name: /^保存中/}).waitFor();
    const radios = panel.locator('input[name=budgetDecision]:disabled');
    assert.equal(await radios.count(), 2);
    assert.deepEqual(await radios.evaluateAll((inputs: HTMLInputElement[]) =>
      inputs.map(input => ({opacity: getComputedStyle(input).opacity, selected: input.checked}))), [
      {opacity: '0', selected: false},
      {opacity: '0', selected: true},
    ], '慢保存时禁用的原生单选保持隐藏，选择未变');
    assert.equal(await panel.getByLabel('不扣款原因').inputValue(), reason);
    await picture('03a-慢保存无双圈-1440');
    respondToSave();
    assert.equal((await saving).status(), 503);
    await panel.getByRole('alert').filter({hasText: '暂时无法保存'}).waitFor();
    assert.equal(await panel.getByLabel('不扣款原因').inputValue(), reason);
    assert.ok(await choice('不扣款').isChecked());
  } finally {
    respondToSave();
    await page.unroute(api);
  }
  assert.equal((await save()).result?.overspendAmount, 0);
  await open();
  assert.equal(await execution.innerText(), '本笔不扣');
  assert.equal(await amount.innerText(), '¥0.00');
  await picture('03-本笔不扣-1440');

  // 直接保存，不必先点预览。确认框展示真实月度差额。
  await panel.getByRole('button', {name: '修改扣款决定'}).click();
  await choice('扣款').check();
  await panel.getByLabel('扣款金额（元）').fill('20.50');
  const confirmSave = respondToBusinessConfirm(page, true);
  const reduced = await save();
  await confirmSave;
  assert.equal(reduced.result!.total, 6979.50);
  await checkList('03c-部分扣款', '¥6,979.50', /试算扣款 ¥20.50/);

  const workspace = await (await context.request.get(api + '?month=2026-12')).json() as PerformanceWorkspace;
  const agreement = await context.request.post(api, {headers: {Origin: baseURL}, data: {
    action: 'agreement', month: workspace.month, staff: workspace.staff, revision: workspace.revision,
    agreement: {effectiveMonth: '2026-12', reference: '仅验收使用的补充协议'},
  }});
  assert.equal(agreement.status(), 200, await agreement.text());
  await page.setViewportSize({width: 1024, height: 850});
  await open();
  await panel.getByRole('button', {name: '修改扣款决定'}).click();
  await choice('扣款').check();
  await panel.getByLabel('扣款金额（元）').fill('36.53');
  await panel.getByText('补充扣款记录（选填）').click();
  await panel.getByLabel('告知记录').fill('重新告知，隔离沟通记录');
  await panel.getByLabel('协议条款').fill('补充协议第 2 条');
  await panel.getByLabel('扣款依据').fill('隔离核实记录');
  const trial = await preview();
  assert.equal(trial.result?.overspendAmount, 36.53);
  assert.equal(await amount.innerText(), '¥36.53');
  assert.equal(await execution.innerText(), '待保存');
  assert.equal(trial.result!.total,6963.47);
  await panel.getByLabel('扣款依据').scrollIntoViewIfNeeded();
  await picture('04-试算计入待月结-1024');
  await save();

  await writeFile(clockFile, '2027-01-02T10:00:00+08:00');
  await login(context, admin);
  await page.goto(web);
  await page.locator('[data-performance-ready=true]').waitFor();
  const waitForFinal = receive('finalize');
  const accept = respondToBusinessConfirm(page, true);
  await page.getByRole('button', {name: '确认本月结果', exact: true}).click();
  await accept;
  const final = await waitForFinal;
  assert.equal(final.status(), 200, await final.text());
  await page.setViewportSize({width: 1440, height: 900});
  await open();
  assert.equal(await amount.innerText(), '¥36.53');
  assert.equal(await execution.innerText(), '已执行');
  await disclosure.click();
  assert.match(await panel.innerText(), /补充协议第 2 条/);
  assert.match(await panel.innerText(), /重新告知，隔离沟通记录/);
  await disclosure.click();
  assert.equal(await panel.getByRole('button', {name: '修改扣款决定'}).count(), 0);
  await picture('05-已执行-1440');
  await page.setViewportSize({width: 390, height: 844});
  await open('&version=1');
  assert.equal(await execution.innerText(), '已执行');
  await panel.getByRole('button', {name: '关闭详情'}).click();
  await panel.waitFor({state: 'hidden'});

  const staff = await browser.newContext();
  await login(staff, employee);
  const employeeView = await (await staff.request.get(api + '?month=2026-12')).json() as PerformanceWorkspace;
  assert.equal(employeeView.rows.find(row => row.id === id)?.amount, 36.53);
  assert.equal(employeeView.rows.find(row => row.id === id)?.decision, undefined);
  assert.doesNotMatch(JSON.stringify(employeeView.rows),/重新告知|隔离核实记录|补充协议第 2 条/);
  assert.equal(employeeView.rows.find(row => row.id === id)?.budgetRun?.total,340);

  const versions = s.operationsPerformanceVersion;
  const [frozen] = await db.select().from(versions);
  assert.equal(frozen.snapshot.rows.find(row => row.id === id)?.budgetRun?.total,340);
  const legacyRows = frozen.snapshot.rows.map(row => {
    const {budgetSpend, budgetCoverage, budgetRun, promotionPeriod, ...legacy} = row;
    return legacy;
  });
  await db.update(versions).set({snapshot: {...frozen.snapshot, rows: legacyRows}}).where(eq(versions.version, 1));
  await db.update(s.operationsPromotionDailyMetric).set({spend: '999.00'}).where(eq(s.operationsPromotionDailyMetric.id, scaling.id));
  await page.setViewportSize({width: 1024, height: 850});
  await open('&view=review&version=1');
  assert.match(await summary.innerText(), /原记录花费\s+¥340.00/);
  assert.match(await summary.innerText(), /累计整帖花费\s+¥340.00/);
  assert.doesNotMatch(await summary.innerText(), /本月测试花费|本月放量花费|999/);
  assert.equal(await amount.innerText(), '¥36.53');
  await picture('06-旧版保留当时金额-1024');
  await page.goto(baseURL + '/business/settings?view=guide#guide-budget');
  const guide = page.locator('#guide-budget');
  await guide.waitFor();
  await settleBusinessUI(page);
  assert.match(await guide.innerText(), /保存后更新当月绩效/);
  await guide.screenshot({path:resolve(evidence,'07-使用说明.png'), animations:'disabled'});
  assert.deepEqual(errors, []);
  process.stdout.write('结束月累计花费、适用上限、历史补记、测试淘汰、月结及员工可见范围已验证。\n');
} finally {
  await browser.close();
  await fixture.stop();
}
