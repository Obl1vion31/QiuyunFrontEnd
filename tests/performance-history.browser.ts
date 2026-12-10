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
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE ?? new URL('../.tools/tooling/node_modules/playwright/index.mjs', import.meta.url).href);
const browser = await chromium.launch({headless: true, executablePath: process.env.PERFORMANCE_CHROMIUM});

const month = '2026-11';
const api = baseURL + '/api/performance?month=' + month;
const web = baseURL + '/business/performance?month=' + month;
const stamp = (date: string) => new Date(date + 'T10:00:00+08:00');

async function post(title: string, publishedOn: string, recordedThrough: string, enteredOn: string, reading: string, readCount: number | null, categoryId = 'non-promotional-handout') {
  const published = stamp(publishedOn);
  const [content] = await db.insert(schema.operationsContent).values({operationType: 'non_promotion_standard'}).returning();
  const [version] = await db.insert(schema.operationsContentVersion).values({
    contentId: content.id, contentName: title, versionNumber: 0, workType: 'new', subjectId: 'tmua', categoryId,
  }).returning();
  const [schedule] = await db.insert(schema.operationsContentSchedule).values({
    contentVersionId: version.id, plannedPublishAt: published, actualPublishAt: published, completionStatus: 'on_time', createdAt: published,
  }).returning();
  const [metric] = await db.insert(schema.operationsContentPerformanceMetric).values({
    scheduleId: schedule.id, checkpointType: 'day_7', recordedThrough, clickRate: '10.00', threeSecondReadRate: reading,
    exposureCount: readCount === null ? null : readCount * 10, readCount,
    createdAt: stamp(enteredOn), updatedAt: stamp(enteredOn),
  }).returning();
  return {key: 'non_promotion:' + schedule.id, metric};
}

try {
  const early = await post('隔离试算 · 上月小样本', '2026-10-21', '2026-10-27', '2026-10-29', '40.00', 10);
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

  const read = async (context = adminContext): Promise<PerformanceWorkspace> => {
    const response = await context.request.get(api);
    assert.equal(response.status(), 200, await response.text());
    const data = await response.json();
    return data.workspace ?? data;
  };
  const write = (view: PerformanceWorkspace, action: string, decisions: Record<string, PerformanceDecision> = view.decisions) =>
    adminContext.request.post(api, {headers: {Origin: baseURL}, data: {month, staff: view.staff, revision: view.revision, basis: view.basis, action, decisions}});
  const draft = await read();
  assert.equal(draft.result?.total, 6950);
  assert.equal(draft.canFinalize, false);
  assert.equal((await read(employeeContext)).result, null);
  const currentResult = draft.rows.find(row => row.id === current.key);
  assert.equal(currentResult?.benchmark, 58);
  assert.equal(currentResult?.proposedRate, 0.9);
  assert.deepEqual(currentResult?.sources.filter(source => !source.unavailable).map(source => source.id), [early.key, large.key]);
  assert.equal(currentResult?.sources.find(source => source.id === discarded.key)?.unavailable, 'missing_counts');
  assert.equal(currentResult?.sources.find(source => source.id === backfilled.key)?.unavailable, 'after_cutoff');
  assert.equal(draft.rows.find(row => row.id === normal.key)?.finalRate, 1);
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
  assert.match(await page.locator('[data-performance-row="' + noHistory.key + '"]:visible').innerText(), /历史缺原始量/);
  await snapshot('01-monthly');
  await page.getByRole('radio', {name: '待核对', exact: true}).check();
  assert.equal(await page.locator('[data-performance-row]:visible').count(), 1);
  await snapshot('02-pending');

  await page.getByRole('button', {name: '查看核对', exact: true}).click();
  const inspector = page.locator('#performance-review-inspector');
  await inspector.waitFor({state: 'visible'});
  assert.match(await inspector.innerText(), /已按 2 条有效历史加权汇总/);
  assert.equal(await inspector.locator('input[name=trialSourceIds]').count(), 0);
  await inspector.getByText('历史样本 (2 条可比)', {exact: true}).click();
  await inspector.getByText('废弃数据', {exact: true}).waitFor();
  assert.equal(await inspector.getByText('锁定后补录', {exact: true}).isVisible(), true);
  await snapshot('02b-automatic-sources');
  await inspector.getByText('历史样本 (2 条可比)', {exact: true}).click();
  await inspector.getByLabel('最终档位').selectOption('1');
  await inspector.getByRole('textbox', {name: '终审理由'}).fill('隔离验收时人工调整异常档位。');
  await inspector.getByRole('button', {name: '预览金额', exact: true}).click();
  const preview = inspector.locator('[data-performance-preview]');
  await preview.waitFor();
  assert.match(await preview.innerText(), /6,950\.00 → .*7,000\.00/);
  await snapshot('03-preview');
  await page.setViewportSize({width: 1024, height: 800});
  await snapshot('04-preview-1024');
  await page.setViewportSize({width: 390, height: 844});
  assert.equal(await inspector.getByRole('button', {name: '关闭核对详情'}).isVisible(), true);
  await snapshot('05-preview-390');
  await page.setViewportSize({width: 1440, height: 920});
  await inspector.getByRole('button', {name: '保存核对', exact: true}).click();
  await inspector.waitFor({state: 'hidden'});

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
  assert.equal(personal.rows.find(row => row.id === noHistory.key)?.exclusionReason, 'missing_history_counts');
  assert.deepEqual(errors, []);
  console.log('绩效历史验收通过：自动加权、废弃与补录状态、异常核对、月初样本冻结及员工可见范围。');
} finally {
  await browser.close();
  await fixture.stop();
}
