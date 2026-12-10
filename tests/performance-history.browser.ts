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

async function post(title: string, publishedOn: string, recordedThrough: string, enteredOn: string, reading: string, categoryId = 'non-promotional-handout') {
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
    createdAt: stamp(enteredOn), updatedAt: stamp(enteredOn),
  }).returning();
  return {key: 'non_promotion:' + schedule.id, metric};
}

try {
  const early = await post('隔离试算 · 上月历史', '2026-10-21', '2026-10-27', '2026-10-29', '55.00');
  const backfilled = await post('隔离试算 · 月初补登的历史', '2026-10-24', '2026-10-30', '2026-11-01', '60.00');
  const current = await post('隔离试算 · 待判断讲义', '2026-11-03', '2026-11-10', '2026-11-12', '50.00');
  const noHistory = await post('隔离试算 · 无历史创新帖', '2026-11-04', '2026-11-11', '2026-11-12', '50.00', 'innovation');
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
  assert.equal(draft.result?.total, 7000);
  assert.equal(draft.canFinalize, false);
  assert.equal((await read(employeeContext)).result, null);
  assert.deepEqual(draft.rows.find(row => row.id === current.key)?.trialReferences?.map(source => source.id), [early.key, backfilled.key]);
  assert.equal(draft.rows.find(row => row.id === noHistory.key)?.exclusionReason, 'no_baseline');
  assert.equal((await write(draft, 'preview', {[current.key]: {note: '隔离试算', trialSourceIds: [noHistory.key]}})).status(), 422);
  const trialWithoutNote = {[current.key]: {note: '', trialSourceIds: []}};
  assert.equal((await write(draft, 'save', trialWithoutNote)).status(), 422);
  const declined = await write(draft, 'preview', trialWithoutNote);
  assert.equal(declined.status(), 200, await declined.text());
  const declinedData = await declined.json();
  const declinedView: PerformanceWorkspace = declinedData.workspace ?? declinedData;
  assert.equal(declinedView.canFinalize, true);
  assert.equal(declinedView.result?.total, 7000);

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
  assert.match(await page.locator('[data-performance-row="' + noHistory.key + '"]:visible').innerText(), /暂无可比历史/);
  await snapshot('01-monthly');
  await page.getByRole('radio', {name: '待核对', exact: true}).check();
  assert.equal(await page.locator('[data-performance-row]:visible').count(), 1);
  await snapshot('02-pending');

  await page.getByRole('button', {name: '核对历史', exact: true}).click();
  const inspector = page.locator('#performance-review-inspector');
  await inspector.waitFor({state: 'visible'});
  const advanced = inspector.locator('.performance-extra-review');
  assert.equal(await advanced.getAttribute('open'), null);
  await inspector.getByText('其他核对选项', {exact: true}).click();
  await advanced.locator('select[name=group]').waitFor({state: 'visible'});
  await inspector.getByText('其他核对选项', {exact: true}).click();
  const sources = inspector.locator('input[name=trialSourceIds]');
  assert.equal(await sources.count(), 2);
  assert.match(await inspector.innerText(), /发布后第 7 天/);
  assert.match(await inspector.innerText(), /发布后第 6 天.*2026-11-01 补录/);
  await sources.last().check();
  await inspector.getByRole('button', {name: '预览金额', exact: true}).click();
  const preview = inspector.locator('[data-performance-preview]');
  await preview.waitFor();
  assert.match(await preview.innerText(), /7,000\.00 → .*6,900\.00/);
  await inspector.getByRole('textbox', {name: '核对理由'}).fill('隔离试算确认可采用同类补登记录。');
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
  assert.equal(accepted.result?.total, 6900);
  assert.equal(accepted.proposedResult?.total, 7000);
  assert.equal(accepted.canFinalize, true);
  await db.update(schema.operationsContentPerformanceMetric).set({threeSecondReadRate: '25.00'})
    .where(eq(schema.operationsContentPerformanceMetric.id, backfilled.metric.id));
  assert.equal((await read()).result?.total, 6900);
  const confirmed = await write(accepted, 'finalize');
  assert.equal(confirmed.status(), 200, await confirmed.text());
  const personal = await read(employeeContext);
  assert.equal(personal.result?.total, 6900);
  assert.ok(personal.rows.every(row => !row.trialReferences && !row.warning && row.sources.length === 0 && !row.decision));
  assert.equal(personal.rows.find(row => row.id === noHistory.key)?.exclusionReason, 'no_baseline');
  assert.deepEqual(errors, []);
  console.log('绩效历史验收通过：自动口径、参考选择、只读金额预览、已选来源冻结及员工可见范围。');
} finally {
  await browser.close();
  await fixture.stop();
}
