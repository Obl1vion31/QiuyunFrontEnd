import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import * as schema from '../src/db/schema';
import type { PerformanceDecision, PerformanceWorkspace } from '../src/db/performance-types';
import { admin, employee, startFixture } from './auth.fixture';
import { startPostgresFixture } from './postgres.fixture';
import { settleBusinessUI } from './business-confirm.helper';

const evidence = resolve(process.env.PERFORMANCE_EVIDENCE_DIR ?? '.tools/test-artifacts/performance-history');
await mkdir(evidence, {recursive: true});
const clockFile = resolve(evidence, 'clock.txt');
await writeFile(clockFile, '2026-12-10T10:00:00+08:00');
const options = {clockFile, entry: process.env.PERFORMANCE_SERVER_ENTRY};
const fixture = process.env.TEST_POSTGRES_URL ? await startPostgresFixture({...options, accounts: [admin, employee]}) : await startFixture(options);
const {db, baseURL} = fixture;
const {chromium} = await import('./playwright.mjs');
const browser = await chromium.launch({headless: true, executablePath: process.env.PERFORMANCE_CHROMIUM});

const month = '2026-11';
const api = baseURL + '/api/performance?month=' + month;
const web = baseURL + '/business/performance?month=' + month;
const stamp = (date: string) => new Date(date + 'T10:00:00+08:00');

async function post(title: string, publishedOn: string, recordedThrough: string, enteredOn: string, reading: string, readCount: number | null, categoryId = 'non-promotional-handout', subjectId = 'tmua', publicationUrl?: string) {
  const published = stamp(publishedOn);
  const [content] = await db.insert(schema.operationsContent).values({operationType: 'non_promotion_standard'}).returning();
  const [version] = await db.insert(schema.operationsContentVersion).values({
    contentId: content.id, contentName: title, versionNumber: 0, workType: 'new', subjectId, categoryId,
  }).returning();
  const [schedule] = await db.insert(schema.operationsContentSchedule).values({
    contentVersionId: version.id, plannedPublishAt: published, actualPublishAt: published, completionStatus: 'on_time', createdAt: published, publicationUrl,
  }).returning();
  const [metric] = await db.insert(schema.operationsContentPerformanceMetric).values({
    scheduleId: schedule.id, checkpointType: 'day_7', recordedThrough, clickRate: '10.00', threeSecondReadRate: reading,
    exposureCount: readCount === null ? null : readCount * 10, readCount,
    createdAt: stamp(enteredOn), updatedAt: stamp(enteredOn),
  }).returning();
  return {key: 'non_promotion:' + schedule.id, metric};
}

async function promotionPost(title: string, date: string, enteredOn: string, spend: string, leads: number, categoryId: string, delayHours = 0) {
  const published = stamp(date);
  const [content] = await db.insert(schema.operationsContent).values({operationType: 'promotion_only'}).returning();
  const [version] = await db.insert(schema.operationsContentVersion).values({
    contentId: content.id, contentName: title, versionNumber: 0, workType: 'new', subjectId: 'tmua', categoryId,
  }).returning();
  const [schedule] = await db.insert(schema.operationsContentSchedule).values({
    contentVersionId: version.id, plannedPublishAt: new Date(published.getTime() - delayHours * 3600000), actualPublishAt: published,
    createdAt: published, isPromoted: true, completionStatus: delayHours ? 'delayed' : 'on_time', promotionStatus: 'ended',
  }).returning();
  const [campaign] = await db.insert(schema.operationsPromotionCampaign).values({
    scheduleId: schedule.id, startedOn: date, initialStage: 'testing',
    currentStage: null, currentStatus: 'ended', endedOn:date, dailyReviewEnabledOn: date,
  }).returning();
  await db.insert(schema.operationsPromotionDailyMetric).values({
    campaignId: campaign.id, metricDate: date, dailyStatus: 'active', stageTypeSnapshot: 'testing',
    sourceStageStartedOn: date, spend, platformOpenCount: leads, actualOpenCount: leads,
    platformLeadCount: leads, actualLeadCount: leads, reviewDecision: 'ended',
    createdAt: stamp(enteredOn), updatedAt: stamp(enteredOn),
  });
  const before = {testPlanFen:null,scaleCapFen:null,totalCapFen:null};
  await db.insert(schema.operationsPromotionBudget).values({contentId:content.id, testPlanFen:70_000,updatedAt:published,
    history:[{at:published.toISOString(),effectiveOn:date,reason:'本轮已确认测试预算',before,after:{...before,testPlanFen:70_000},
      stageBudget:{scheduleId:schedule.id,stage:'testing',startedOn:date,planFen:70_000}}]});
  return {quality: 'promotion:' + schedule.id, budget: 'budget:' + content.id, schedule};
}

try {
  const promoted = await promotionPost('隔离试算 · 无同类的推广帖', '2026-11-09', '2026-11-10', '303.49', 1, 'small-class-or-tutoring', 6);
  await promotionPost('隔离试算 · 旧推广讲义一', '2026-10-23', '2026-10-24', '1500', 3, 'promotional-handout');
  await promotionPost('隔离试算 · 旧推广讲义二', '2026-10-26', '2026-10-27', '2000', 4, 'promotional-handout');
  const comparable = await promotionPost('隔离试算 · 有同类的推广讲义', '2026-11-09', '2026-11-10', '1350', 3, 'promotional-handout', 6);
  const [owner] = await db.select({id: schema.authUser.id}).from(schema.authUser).where(eq(schema.authUser.username, employee.username));
  await db.insert(schema.operationsScheduleDelayReason).values({
    scheduleId: comparable.schedule.id, planRevision: comparable.schedule.planRevision, dayNumber: 1,
    dueAt: new Date(comparable.schedule.plannedPublishAt.getTime() + 7200000),
    responsibility: 'requester', reason: '隔离验收 · 需求已核实', changedById: owner.id, changedByLabel: employee.username,
    updatedAt: stamp('2026-11-09'),
  });
  const completeDelayId = 'delay:' + comparable.schedule.id;
  const historicalLink = 'https://www.xiaohongshu.com/explore/100000000000000000000002';
  const early = await post('隔离试算 · 上月小样本', '2026-10-21', '2026-10-27', '2026-10-29', '40.00', 10,
    'non-promotional-handout', 'tmua', historicalLink);
  const exampleLink = 'https://www.xiaohongshu.com/explore/100000000000000000000003';
  const exampleSource = await post('面试非推广讲义1 · 隔离验收', '2026-11-10', '2026-11-17', '2026-11-17', '65.22', 60,
    'non-promotional-handout', 'interview', exampleLink);
  const exampleCurrent = await post('面试课非推广讲义帖4 · 隔离验收', '2026-11-24', '2026-12-01', '2026-12-01', '71.79', 80,
    'non-promotional-handout', 'interview');
  const large = await post('隔离试算 · 上月大样本', '2026-10-22', '2026-10-28', '2026-10-29', '60.00', 90);
  const discarded = await post('隔离试算 · 仅保存百分比', '2026-10-23', '2026-10-29', '2026-10-31', '45.00', null);
  const backfilled = await post('隔离试算 · 月初补登的历史', '2026-10-24', '2026-10-30', '2026-11-01', '80.00', 900);
  await post('隔离试算 · 旧创新帖', '2026-10-25', '2026-10-31', '2026-10-31', '70.00', null, 'innovation');
  const current = await post('隔离试算 · 低档讲义', '2026-11-03', '2026-11-10', '2026-11-12', '50.00', 40);
  const normal = await post('隔离试算 · 自动算档讲义', '2026-11-04', '2026-11-11', '2026-11-12', '60.00', 40);
  const noHistory = await post('隔离试算 · 历史缺量创新帖', '2026-11-04', '2026-11-11', '2026-11-12', '50.00', 30, 'innovation');
  const adminContext = await browser.newContext({viewport: {width: 1440, height: 920}, reducedMotion: 'reduce', locale: 'zh-CN', timezoneId: 'Asia/Shanghai'});
  const employeeContext = await browser.newContext();
  for (const [context, user] of [[adminContext, admin], [employeeContext, employee]] as const) {
    const login = await context.request.post(baseURL + '/api/auth/sign-in/username', {headers: {Origin: baseURL}, data: user});
    assert.equal(login.status(), 200, await login.text());
  }

  const read = async (context = adminContext, url = api): Promise<PerformanceWorkspace> => {
    const response = await context.request.get(url);
    assert.equal(response.status(), 200, await response.text());
    const data = await response.json();
    return data.workspace ?? data;
  };
  const write = (view: PerformanceWorkspace, action: string, decisions: Record<string, PerformanceDecision> = view.decisions) =>
    adminContext.request.post(api, {headers: {Origin: baseURL}, data: {month, staff: view.staff, revision: view.revision, basis: view.basis, action, decisions}});
  const draft = await read();
  assert.equal(draft.result?.total, 6950);
  assert.equal(draft.canFinalize, true);
  assert.equal(draft.sourcePostLinks?.[early.key], historicalLink);
  assert.equal(draft.sourcePostLinks?.[large.key], undefined);
  const december = await read(adminContext, api.replace(month, '2026-12'));
  assert.equal(december.canFinalize, false, '本月结束前仍不能确认');
  const example = december.rows.find(row => row.id === exampleCurrent.key);
  assert.equal(example?.observed, 71.79);
  assert.equal(example?.benchmark, 65.22);
  assert.equal(example?.finalRate, 1.05);
  assert.deepEqual(example?.sources.filter(source => !source.unavailable).map(source => source.id), [exampleSource.key]);
  assert.doesNotMatch(example?.warning ?? '', /仅有一篇历史对照/);
  assert.equal((await read(employeeContext)).result, null);
  const currentResult = draft.rows.find(row => row.id === current.key);
  assert.equal(currentResult?.benchmark, 58);
  assert.equal(currentResult?.proposedRate, 0.9);
  assert.deepEqual(currentResult?.sources.filter(source => !source.unavailable).map(source => source.id), [early.key, large.key]);
  assert.equal(currentResult?.sources.find(source => source.id === discarded.key)?.unavailable, 'missing_counts');
  assert.equal(currentResult?.sources.find(source => source.id === backfilled.key)?.unavailable, 'after_cutoff');
  assert.equal(draft.rows.find(row => row.id === normal.key)?.finalRate, 1);
  const promotionResult = draft.rows.find(row => row.id === comparable.quality);
  assert.equal(promotionResult?.observed, 450);
  assert.equal(promotionResult?.benchmark, 500);
  assert.equal(promotionResult?.finalRate, 1);
  assert.equal(draft.rows.find(row => row.id === noHistory.key)?.exclusionReason, 'missing_history_counts');
  assert.equal((await write(draft, 'preview', {[current.key]: {note: '隔离试算', trialSourceIds: [backfilled.key]}})).status(), 409);
  const locked = await write(draft, 'save');
  assert.equal(locked.status(), 200, await locked.text());
  const [saved] = await db.select().from(schema.operationsPerformanceDraft);
  assert.ok(saved.baseline);
  const oldBaseline = saved.baseline.map(item => {
    if (item.kind !== 'non_promotion') return item;
    const {exposureCount, readCount, ...legacy} = item;
    return legacy;
  });
  await db.update(schema.operationsPerformanceDraft).set({baseline: oldBaseline}).where(eq(schema.operationsPerformanceDraft.staffId, saved.staffId));
  assert.equal((await read()).rows.find(row => row.id === current.key)?.benchmark, 58);

  const page = await adminContext.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error: Error) => errors.push(error.message));
  const snapshot = async (name: string) => {
    await settleBusinessUI(page);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({path: resolve(evidence, name + '.png'), animations: 'disabled'});
  };
  await page.goto(web);
  await page.locator('[data-performance-ready=true]').waitFor();
  assert.match(await page.locator('[data-performance-total]').innerText(), /6,950/);
  assert.match(await page.locator('[data-performance-pending]').innerText(), /待确认/);
  assert.equal(await page.locator('[data-performance-amounts][open]').count(), 1);
  assert.equal(await page.locator('[data-performance-posts][open]').count(), 1);
  assert.ok(await page.locator('[data-performance-finalize]').isEnabled());
  assert.equal(await page.getByRole('radio', {name: '待确认', exact: true}).count(), 0);
  assert.equal(await page.locator('[data-performance-group][open]').count(), 0);
  assert.equal(await page.locator('[data-performance-row]:visible').count(), 0);
  const group = (id: string) => page.locator('[data-performance-group="' + id + '"]');
  const postRow = (id: string) => page.locator('[data-performance-row="' + id + '"]');
  const confirmation = (id: string) => postRow(id).locator('[data-performance-confirm]');
  const openGroup = (id: string) => group(id).locator(':scope > summary').click();
  const received = (action: string) => page.waitForResponse((response: any) => response.url() === baseURL + '/api/performance' &&
    response.request().method() === 'POST' && response.request().postDataJSON()?.action === action);
  assert.match(await group('delay').locator('summary').innerText(), /延期核对 \(2\).*待确认 \(1\)/s);
  assert.match(await group('spend').locator('summary').innerText(), /^投放预算核对 \(2\)$/);
  assert.match(await group('quality').locator('summary').innerText(), /帖子数据.*待确认/);
  await snapshot('01-monthly');
  await page.setViewportSize({width: 1024, height: 900});
  assert.ok(await page.locator('.performance-summary > div').evaluateAll((items: Element[]) =>
    items.length >= 5 && items.every(item => item.getBoundingClientRect().top === items[0].getBoundingClientRect().top)),
  '普通桌面保持金额同排，扣款不单独落在第二行');
  await snapshot('01b-monthly-1024');
  await page.setViewportSize({width: 390, height: 844});
  await snapshot('01c-monthly-390');
  await page.setViewportSize({width: 1440, height: 920});

  const posts = page.locator('[data-performance-posts]');
  await posts.locator(':scope > summary').click();
  assert.equal(await page.locator('[data-performance-group]:visible').count(), 0);
  await posts.locator(':scope > summary').click();
  await group('delay').locator(':scope > summary').press('Enter');
  assert.equal(await page.locator('[data-performance-row]:visible').count(), 2);
  const incompleteDelay = postRow('delay:' + promoted.schedule.id);
  assert.match(await incompleteDelay.innerText(), /延期 1 天[\s\S]*试算扣款 ¥0.00[\s\S]*1 天未填归属/);
  assert.equal(await incompleteDelay.locator('[data-performance-confirm]').count(), 0);
  assert.match(await postRow(completeDelayId).innerText(), /待确认/);
  assert.equal(await confirmation(completeDelayId).isVisible(), true);
  await snapshot('01d-延期归属已齐与缺项');
  const confirmDelay = received('confirm_row');
  await confirmation(completeDelayId).click();
  const delayResponse = await confirmDelay;
  assert.equal(delayResponse.status(), 200, await delayResponse.text());
  await confirmation(completeDelayId).waitFor({state: 'detached'});
  assert.match(await postRow(completeDelayId).innerText(), /已确认/);
  assert.equal(await group('delay').locator('[data-performance-confirmations]').count(), 0);
  assert.equal(await group('delay').getAttribute('open'), '');
  assert.deepEqual((await delayResponse.json() as PerformanceWorkspace).rows.find(row => row.id === completeDelayId)?.resultConfirmation?.result, {delayAmount: 0});
  await openGroup('delay');
  await openGroup('quality');
  const noHistoryRow = page.locator('[data-performance-row="' + noHistory.key + '"]:visible');
  assert.match(await noHistoryRow.innerText(), /数据不全/);
  await noHistoryRow.getByRole('button', {name: '查看详情', exact: true}).click();
  const inspector = page.locator('#performance-review-inspector');
  const range = inspector.locator('[data-performance-range]');
  const checkRange = async (kind: string, observed: number, baseline: number, limits: number[], rates: number[]) => {
    assert.equal(await range.getAttribute('data-performance-range'), kind);
    const actual = range.locator('[data-performance-range-point="actual"]');
    const mean = range.locator('[data-performance-range-point="baseline"]');
    assert.equal(Number(await actual.getAttribute('data-value')), observed);
    assert.equal(Number(await mean.getAttribute('data-value')), baseline);
    const thresholds = await range.locator('[data-performance-range-threshold]').evaluateAll(
      (items: HTMLElement[]) => items.map(item => Number(Number(item.dataset.value).toFixed(2))));
    assert.deepEqual(thresholds, limits);
    assert.deepEqual(await range.locator('[data-performance-range-band]').evaluateAll(
      (items: HTMLElement[]) => items.map(item => Number(item.dataset.performanceRangeBand))), rates);
    const [plotBox, actualBox, meanBox] = await Promise.all([range.boundingBox(), actual.boundingBox(), mean.boundingBox()]);
    assert.ok(plotBox && actualBox && meanBox);
    assert.ok(plotBox.x <= actualBox.x && actualBox.x < meanBox.x && meanBox.x + meanBox.width < plotBox.x + plotBox.width);
  };
  await inspector.waitFor({state: 'visible'});
  assert.equal(await range.count(), 0);
  assert.match(await inspector.innerText(), /数据不全/);
  assert.equal(await inspector.locator('input,select,textarea').count(), 0);
  assert.doesNotMatch(await inspector.innerText(), /废弃数据|70(?:\.0+)?%/);
  await snapshot('02-readonly-missing-history');
  await page.keyboard.press('Escape');
  await inspector.waitFor({state: 'hidden'});

  await openGroup('spend');
  const budget = page.locator('[data-performance-row="' + promoted.budget + '"]:visible');
  assert.match(await budget.innerText(), /测试\s+¥700.00\s+¥840.00\s+¥303.49\s+上限内，无需处理/);
  await budget.getByRole('button', {name: '查看详情', exact: true}).click();
  await inspector.waitFor({state: 'visible'});
  assert.match(await inspector.innerText(), /整段投放花费\s+¥303.49/);
  const spendingReview = new URL((await inspector.getByRole('link', {name: '查看投放复盘'}).getAttribute('href'))!, web);
  assert.equal(spendingReview.searchParams.get('from'), '2026-11-09');
  assert.equal(spendingReview.searchParams.get('to'), '2026-11-09');
  await page.keyboard.press('Escape');
  await inspector.waitFor({state: 'hidden'});
  const promotion = page.locator('[data-performance-row="' + promoted.quality + '"]:visible');
  await promotion.getByRole('button', {name: '查看详情', exact: true}).click();
  await inspector.waitFor({state: 'visible'});
  assert.match(await inspector.innerText(), /留资 1 人.*303\.49\/人/);
  assert.match(await inspector.innerText(), /找不到可比较的旧帖/);
  assert.equal(await range.count(), 0);
  assert.equal(await inspector.locator('input,select,textarea').count(), 0);
  await snapshot('02b-readonly-promotion-no-comparable');
  await page.keyboard.press('Escape');
  await inspector.waitFor({state: 'hidden'});

  await page.locator('[data-performance-row="' + comparable.quality + '"]:visible').getByRole('button', {name: '查看详情', exact: true}).click();
  await inspector.waitFor({state: 'visible'});
  await range.waitFor();
  await checkRange('promotion', 450, 500, [350, 400, 550, 650], [1.5, 1.2, 1, 0.8, 0.6]);
  assert.deepEqual(await range.locator('[data-performance-range-band]').allTextContents(), ['1.5', '1.2', '1.0', '0.8', '0.6']);
  assert.match(await range.innerText(), /每人留资成本 · 越低越好/);
  await snapshot('02c-readonly-promotion-range');
  await range.getByText('各档分界', {exact: true}).click();
  assert.match(await range.innerText(), /≤ ¥350/);
  assert.match(await range.innerText(), /¥400 < 本帖 ≤ ¥550/);
  await snapshot('02d-readonly-promotion-thresholds');
  await page.keyboard.press('Escape');
  await inspector.waitFor({state: 'hidden'});

  await page.goto(web + '&view=review');
  await page.locator('[data-performance-ready=true]').waitFor();
  assert.equal(await page.getByRole('radio', {name: '月度核算', exact: true}).isChecked(), true);
  assert.equal(await page.locator('[data-performance-group][open]').count(), 0);
  await snapshot('03-旧链接进入月度明细');
  await page.goto(web + '&view=review&review=' + encodeURIComponent(current.key));
  await inspector.waitFor({state: 'visible'});
  assert.equal(await group('quality').getAttribute('open'), '');
  assert.equal(await group('spend').getAttribute('open'), null);
  assert.equal(await group('delay').getAttribute('open'), null);
  await range.waitFor();
  await checkRange('non_promotion', 50, 58, [52.2, 63.8, 69.6], [0.9, 1, 1.05, 1.1]);
  assert.match(await range.innerText(), /效果对比 · 越高越好/);
  assert.match(await range.innerText(), /0.9 档/);
  const comparisons = inspector.locator('[data-performance-comparisons]');
  const comparisonRow = (id: string) => comparisons.locator('[data-performance-comparison="' + id + '"]');
  await comparisons.waitFor();
  assert.match(await comparisonRow(early.key).innerText(), /上月小样本[\s\S]*2026-10-27[\s\S]*40(?:\.0+)?%/);
  assert.match(await comparisonRow(large.key).innerText(), /上月大样本[\s\S]*60(?:\.0+)?%/);
  assert.equal(await comparisonRow(large.key).getByRole('button').count(), 0, '无发布链接不留空图标');
  const incomplete = comparisonRow(discarded.key);
  assert.match(await incomplete.innerText(), /数据不全/);
  assert.doesNotMatch(await incomplete.innerText(), /废弃数据|45(?:\.0+)?%/);
  const linkTrigger = comparisonRow(early.key).getByRole('button', {name: /原帖/});
  await linkTrigger.focus();
  await page.keyboard.press('Enter');
  const originalLink = comparisonRow(early.key).getByRole('link', {name: '查看小红书原帖'});
  await originalLink.waitFor();
  assert.equal(await originalLink.getAttribute('href'), historicalLink);
  assert.equal(await originalLink.getAttribute('target'), '_blank');
  await snapshot('03b-多篇对照及原帖链接');
  await page.keyboard.press('Escape');
  await originalLink.waitFor({state: 'hidden'});
  assert.ok(await inspector.isVisible(), 'Esc 先关闭资料气泡，保留绩效详情');
  assert.equal(await inspector.locator('input[name=trialSourceIds]').count(), 0);
  await inspector.locator('[data-performance-edit]').click();
  const comparison = inspector.getByText('调整比较方式', {exact: true});
  await comparison.click();
  await inspector.locator('[name=rate]').selectOption('1');
  await inspector.locator('[name=note]').fill('隔离验收时人工调整异常档位。');
  await inspector.getByRole('button', {name: '预览金额', exact: true}).click();
  const preview = inspector.locator('[data-performance-preview]');
  await preview.waitFor();
  assert.match(await preview.innerText(), /6,950\.00 → .*7,000\.00/);
  assert.match(await range.innerText(), /0.9 档.*本帖绩效按 1.0 计/s);
  await snapshot('04-preview');
  await page.setViewportSize({width: 1024, height: 800});
  await snapshot('05-preview-1024');
  await page.setViewportSize({width: 390, height: 844});
  assert.equal(await inspector.getByRole('button', {name: '关闭详情'}).isVisible(), true);
  await snapshot('06-preview-390');
  await page.setViewportSize({width: 1440, height: 920});
  await inspector.getByRole('button', {name: /保存/}).click();
  await inspector.waitFor({state: 'hidden'});

  await page.getByRole('radio', {name: '月度核算', exact: true}).check();
  assert.match(await page.locator('[data-performance-total]').innerText(), /7,000/);
  assert.match(await page.locator('[data-performance-pending]').innerText(), /待确认/);
  await page.locator('[data-performance-finalize]').waitFor();
  await snapshot('07-monthly-no-pending');

  const accepted = await read();
  assert.equal(accepted.result?.total, 7000);
  assert.equal(accepted.proposedResult?.total, 6950);
  assert.equal(accepted.canFinalize, true);
  await db.update(schema.operationsContentPerformanceMetric).set({threeSecondReadRate: '25.00', updatedAt: stamp('2026-12-10')})
    .where(eq(schema.operationsContentPerformanceMetric.id, large.metric.id));
  assert.equal((await read()).rows.find(row => row.id === current.key)?.benchmark, 58);
  const confirmed = await write(accepted, 'finalize');
  assert.equal(confirmed.status(), 200, await confirmed.text());
  const personal = await read(employeeContext);
  assert.equal(personal.result?.total, 7000);
  assert.ok(personal.rows.every(row => !row.trialReferences && !row.warning && row.sources.length === 0 && !row.decision));
  assert.equal(personal.sourcePostLinks, undefined);
  const historical = await read(adminContext, api + '&version=1');
  assert.equal(historical.sourcePostLinks?.[early.key], historicalLink);
  assert.deepEqual(historical.rows.find(row => row.id === completeDelayId)?.resultConfirmation?.result, {delayAmount: 0});
  assert.equal(personal.rows.find(row => row.id === completeDelayId)?.resultConfirmation, undefined);
  await page.goto(web.replace(month, '2026-12') + '&review=' + encodeURIComponent(exampleCurrent.key));
  await inspector.waitFor({state: 'visible'});
  assert.match(await range.innerText(), /71\.79%[\s\S]*65\.22%/);
  assert.equal(await comparisons.locator('[data-performance-comparison]').count(), 1);
  assert.match(await comparisonRow(exampleSource.key).innerText(), /面试非推广讲义1[\s\S]*2026-11-17[\s\S]*65\.22%/);
  await comparisonRow(exampleSource.key).getByRole('button', {name: /原帖/}).click();
  const exampleOriginal = comparisonRow(exampleSource.key).getByRole('link', {name: '查看小红书原帖'});
  assert.equal(await exampleOriginal.getAttribute('href'), exampleLink);
  await snapshot('08-单篇对照-65.22');
  assert.equal(personal.rows.find(row => row.id === noHistory.key)?.exclusionReason, 'missing_history_counts');
  await page.keyboard.press('Escape');
  await exampleOriginal.waitFor({state: 'hidden'});
  await inspector.getByRole('button', {name: '关闭详情', exact: true}).click();
  await inspector.waitFor({state: 'hidden'});

  const decemberApi = api.replace(month, '2026-12');
  const readDecember = () => read(adminContext, decemberApi);
  const before = await readDecember();
  const exampleRow = postRow(exampleCurrent.key);
  const confirmButton = confirmation(exampleCurrent.key);
  const detailButton = exampleRow.getByRole('button', {name: '查看详情', exact: true});
  await confirmButton.waitFor({state: 'visible'});
  assert.match(await exampleRow.innerText(), /71\.79%.*65\.22%.*系数 1\.05.*待确认/s);
  assert.equal(await group('quality').getAttribute('open'), '');
  await snapshot('09-单条待确认-1440');
  await page.setViewportSize({width: 1024, height: 850});
  const [detailBox, confirmBox] = await Promise.all([detailButton.boundingBox(), confirmButton.boundingBox()]);
  assert.ok(detailBox && confirmBox);
  assert.equal(detailBox.height, confirmBox.height);
  assert.equal(detailBox.y, confirmBox.y);
  assert.ok(detailBox.x + detailBox.width < confirmBox.x);
  await snapshot('09b-单条待确认-1024');

  const endpoint = baseURL + '/api/performance';
  let unblock = () => {};
  let seen = () => {};
  let requests = 0;
  const paused = new Promise<void>(resolve => { unblock = resolve; });
  const started = new Promise<void>(resolve => { seen = resolve; });
  await page.route(endpoint, async (route: any) => {
    if (route.request().postDataJSON()?.action !== 'confirm_row') return route.continue();
    requests++;
    seen();
    await paused;
    await route.fulfill({status: 503, json: {message: '隔离验收 · 暂时无法保存确认'}});
  });
  try {
    await confirmButton.click();
    await started;
    assert.equal(await confirmButton.innerText(), '确认中');
    assert.equal(await detailButton.isEnabled(), true);
    await confirmButton.dispatchEvent('click');
    assert.equal(requests, 1);
    await snapshot('09c-确认中-1024');
  } finally {
    unblock();
  }
  await exampleRow.getByRole('alert').waitFor();
  assert.match(await exampleRow.getByRole('alert').innerText(), /暂时无法保存确认/);
  assert.equal(await confirmButton.isEnabled(), true);
  assert.equal(await group('quality').getAttribute('open'), '');
  await page.unroute(endpoint);
  await snapshot('10-失败原位重试-1024');

  const confirmedExample = received('confirm_row');
  await confirmButton.click();
  const acceptedExample = await confirmedExample;
  assert.equal(acceptedExample.status(), 200, await acceptedExample.text());
  const after = await acceptedExample.json() as PerformanceWorkspace;
  assert.equal(after.result?.total, before.result?.total);
  assert.equal(after.status, 'draft');
  assert.equal(after.canFinalize, false);
  assert.deepEqual(after.rows.find(row => row.id === exampleCurrent.key)?.resultConfirmation?.result, {rate: 1.05});
  assert.equal(after.decisions[exampleCurrent.key], undefined);
  await confirmButton.waitFor({state: 'detached'});
  assert.match(await exampleRow.innerText(), /系数 1\.05.*已确认/s);
  assert.equal(await group('quality').locator('[data-performance-confirmations]').count(), 0);
  assert.equal(await detailButton.evaluate((button: HTMLButtonElement) => button === document.activeElement), true);
  assert.equal(await inspector.isVisible(), false);
  assert.equal(await group('quality').getAttribute('open'), '');
  await snapshot('11-已确认-1024');

  const rowConfirmation = (view: PerformanceWorkspace, context = adminContext) => context.request.post(endpoint, {
    headers: {Origin: baseURL},
    data: {action: 'confirm_row', month: view.month, staff: view.staff, revision: view.revision, basis: view.basis, rowId: exampleCurrent.key},
  });
  await db.update(schema.operationsContentPerformanceMetric).set({threeSecondReadRate: '66.79', updatedAt: stamp('2026-12-10')})
    .where(eq(schema.operationsContentPerformanceMetric.id, exampleCurrent.metric.id));
  assert.equal((await rowConfirmation(after)).status(), 409, '当月版本相同但核算依据变更时，旧页面不能确认');
  const latest = await readDecember();
  const latestExample = latest.rows.find(row => row.id === exampleCurrent.key);
  assert.equal(latestExample?.finalRate, 1);
  assert.equal(latestExample?.resultConfirmation, undefined);
  await page.reload();
  await page.locator('[data-performance-ready=true]').waitFor();
  assert.equal(await group('quality').getAttribute('open'), null);
  await openGroup('quality');
  await confirmButton.waitFor({state: 'visible'});
  assert.match(await exampleRow.innerText(), /66\.79%.*系数 1\.0.*待确认/s);
  await page.setViewportSize({width: 390, height: 844});
  await exampleRow.scrollIntoViewIfNeeded();
  await snapshot('12-窄屏行内确认入口');

  assert.equal((await rowConfirmation(latest, employeeContext)).status(), 403);
  const concurrent = await Promise.all([rowConfirmation(latest), rowConfirmation(latest)]);
  assert.deepEqual(concurrent.map(reply => reply.status()).sort(), [200, 409]);
  const savedCurrent = await readDecember();
  assert.equal(savedCurrent.revision, latest.revision + 1);
  assert.deepEqual(savedCurrent.rows.find(row => row.id === exampleCurrent.key)?.resultConfirmation?.result, {rate: 1});
  assert.deepEqual(errors, []);
  console.log('绩效验收通过：分组折叠、行内确认、失败重试、依据变更、真实并发、终审和旧链接。');
} finally {
  await browser.close();
  await fixture.stop();
}
