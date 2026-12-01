import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import * as s from '../src/db/schema';
import type { PerformanceWorkspace } from '../src/db/performance-types';
import { admin, employee, startFixture } from './auth.fixture';
import { startPostgresFixture } from './postgres.fixture';
import { respondToBusinessConfirm, settleBusinessUI } from './business-confirm.helper';
import { fillBusinessDateTime } from './business-datetime.helper';

const evidence = resolve(process.env.PERFORMANCE_EVIDENCE_DIR ?? '.tools/test-artifacts/performance');
await mkdir(evidence, { recursive: true });
const clockFile = resolve(evidence, 'clock.txt');
await writeFile(clockFile, '2026-12-03T12:00:00+08:00');
const options = { clockFile, entry: process.env.PERFORMANCE_SERVER_ENTRY };
const fixture = process.env.TEST_POSTGRES_URL
  ? await startPostgresFixture({ ...options, accounts: [admin, employee] })
  : await startFixture(options);
const { db, baseURL } = fixture;
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? new URL('../.tools/tooling/node_modules/playwright/index.mjs', import.meta.url).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.PERFORMANCE_CHROMIUM });
const month = '2026-11';
const web = '/business/performance?month=' + month;
const api = '/api/performance?month=' + month;
const stamp = (day: string, time: string) => new Date(day + 'T' + time + ':00+08:00');

async function post(name: string, planned: Date, actual: Date, reasons: Array<{responsibility: 'self' | 'external'; dueAt: Date}>) {
  const [content] = await db.insert(s.operationsContent).values({ operationType: 'non_promotion_standard' }).returning();
  const [version] = await db.insert(s.operationsContentVersion).values({
    contentId: content.id, contentName: name, versionNumber: 0, workType: 'new', subjectId: 'tmua', categoryId: 'non-promotional-handout',
  }).returning();
  const [schedule] = await db.insert(s.operationsContentSchedule).values({
    contentVersionId: version.id, plannedPublishAt: planned, actualPublishAt: actual, completionStatus: 'delayed', planRevision: 1,
    createdAt: new Date(planned.getTime() - 86_400_000),
  }).returning();
  await db.insert(s.operationsScheduleDelayReason).values(reasons.map(({ responsibility, dueAt }, i) => ({
    scheduleId: schedule.id, planRevision: 1, dayNumber: i + 1, dueAt, responsibility,
    reason: responsibility === 'self' ? '未按约定提前提需求' : '已提前提出需求，等待对方素材',
    changedByLabel: admin.username,
  })));
  return schedule;
}

async function snapshot(page: any, name: string) {
  await settleBusinessUI(page);
  await page.screenshot({ path: resolve(evidence, name + '.png'), fullPage: true, animations: 'disabled' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + ' 页面横向溢出');
}

try {
  const pure = await post('隔离测试 · 跨月迟发', stamp('2026-11-30', '10:00'), stamp('2026-12-02', '10:00'), [
    { responsibility: 'self', dueAt: stamp('2026-11-30', '12:00') },
    { responsibility: 'self', dueAt: stamp('2026-12-01', '12:00') },
  ]);
  const external = await post('隔离测试 · 等待素材', stamp('2026-11-28', '10:00'), stamp('2026-11-28', '15:00'), [
    { responsibility: 'external', dueAt: stamp('2026-11-28', '12:00') },
  ]);
  const [person] = await db.select({ id: s.authUser.id }).from(s.authUser).where(eq(s.authUser.username, employee.username));
  const [manager] = await db.select({ id: s.authUser.id }).from(s.authUser).where(eq(s.authUser.username, admin.username));
  assert.ok(person && manager);

  const adminContext = await browser.newContext({ viewport: {width: 1440, height: 920}, reducedMotion: 'reduce', locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const employeeContext = await browser.newContext({ viewport: {width: 1440, height: 920}, reducedMotion: 'reduce', locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  assert.equal((await adminContext.request.get(baseURL + api)).status(), 401);
  assert.equal((await adminContext.request.get(baseURL + web, {maxRedirects: 0})).status(), 302);
  for (const [context, user] of [[adminContext, admin], [employeeContext, employee]] as const) {
    const login = await context.request.post(baseURL + '/api/auth/sign-in/username', { headers: {Origin: baseURL}, data: user });
    assert.equal(login.status(), 200);
  }

  const get = async (context = adminContext, query = api): Promise<PerformanceWorkspace> => {
    const response = await context.request.get(baseURL + query);
    assert.equal(response.status(), 200, await response.text());
    assert.match(response.headers()['cache-control'], /private, no-store/);
    const data = await response.json();
    return data.workspace ?? data;
  };
  const write = async (workspace: PerformanceWorkspace, action: string, values: Record<string, unknown> = {}, context = adminContext) =>
    context.request.post(baseURL + '/api/performance', {
      headers: { Origin: baseURL },
      data: { month: workspace.month, staff: person.id, revision: workspace.revision, basis: workspace.basis, action, ...values },
    });
  const unopened = await get();
  const contenders = await Promise.all([write(unopened, 'save', { decisions: {} }), write(unopened, 'save', { decisions: {} })]);
  assert.deepEqual(contenders.map(response => response.status()).sort(), [200, 409]);
  const initial = await get();
  assert.equal(initial.revision, unopened.revision + 1);
  assert.equal(initial.canReview, true);
  assert.equal(initial.staff, person.id);
  assert.equal(initial.agreementApplies, false);
  assert.equal((await get(employeeContext)).result, null);
  assert.equal((await employeeContext.request.get(baseURL + api + '&staff=' + manager.id)).status(), 403);
  assert.equal((await write(initial, 'save', {decisions: {}}, employeeContext)).status(), 403);
  assert.equal((await employeeContext.request.get(baseURL + '/business/sales', {maxRedirects: 0})).status(), 403);
  assert.equal((await employeeContext.request.get(baseURL + '/api/sales-source-posts?q=test')).status(), 403);
  assert.equal((await employeeContext.request.get(baseURL + '/business/workspaces', {maxRedirects: 0})).headers().location, '/business/operations-schedule');

  const page = await adminContext.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(baseURL + web);
  await page.locator('[data-performance-ready=true]').waitFor();
  await snapshot(page, '01-admin-monthly');
  await page.setViewportSize({width: 1024, height: 800});
  await snapshot(page, '01b-admin-monthly-1024');
  await page.setViewportSize({width: 1440, height: 920});
  await page.locator('.business-view-switch label').filter({hasText: '适用规则'}).click();
  await page.getByRole('table', {name: '推广绩效档位', exact: true}).waitFor();
  await snapshot(page, '01c-admin-rules');
  await page.getByRole('radio', {name: '待核对', exact: true}).check();
  const inspector = page.locator('#performance-review-inspector');
  const pureRow = initial.rows.find(r => r.kind === 'delay' && r.scheduleId === pure.id);
  const externalRow = initial.rows.find(r => r.kind === 'delay' && r.scheduleId === external.id);
  assert.ok(pureRow && externalRow, '跨月及外因延期均可查看');
  const submitReview = async (rowId: string, attribution: string, note: string, previewTotal?: number) => {
    const open = page.locator('[data-performance-open="' + rowId + '"]:visible');
    if (!(await open.count())) await page.getByRole('radio', {name: '月度核算', exact: true}).check();
    await open.click();
    await inspector.waitFor({state: 'visible'});
    await inspector.locator('[name=attribution]').selectOption(attribution);
    await inspector.locator('[name=note]').fill(note);
    await inspector.locator('[name=decisionEvidence]').fill('隔离试验的逐日延期记录');
    await inspector.locator('[name=confirmed]').check();
    if (previewTotal !== undefined) {
      const received = page.waitForResponse((response: any) => response.url() === baseURL + '/api/performance' && response.request().method() === 'POST');
      await inspector.getByRole('button', {name: '预览金额', exact: true}).click();
      const answer = await received;
      assert.equal(answer.status(), 200, await answer.text());
      const data = await answer.json();
      const preview: PerformanceWorkspace = data.workspace ?? data;
      assert.equal(preview.result?.delayAmount, 200);
      assert.equal(preview.result?.total, previewTotal);
      await inspector.locator('[data-performance-preview]').waitFor({state: 'visible'});
      await snapshot(page, '02-review-inspector');
    }
    const saved = page.waitForResponse((response: any) => response.url() === baseURL + '/api/performance' && response.request().method() === 'POST');
    await inspector.getByRole('button', {name: '保存核对', exact: true}).click();
    const answer = await saved;
    assert.equal(answer.status(), 200, await answer.text());
    await inspector.waitFor({state: 'hidden'});
  };
  await submitReview(pureRow.id, 'operator', '核对后确认未在截止时间前提出需求', 6800);
  await submitReview(externalRow.id, 'external', '核对后确认系对方未提供素材');
  const saved = await get();
  assert.equal(saved.revision, initial.revision + 2);
  assert.equal((await write(initial, 'save', {decisions: {}})).status(), 409);
  assert.equal(saved.canFinalize, true, JSON.stringify(saved.rows.map(r => ({kind:r.kind,status:r.status,note:r.note}))));
  await page.getByRole('radio', {name: '月度核算', exact: true}).check();
  const confirm = respondToBusinessConfirm(page, true);
  const finalSave = page.waitForResponse((response: any) => response.url() === baseURL + '/api/performance' && response.request().method() === 'POST');
  await page.getByRole('button', {name: '终审确认', exact: true}).click();
  await confirm;
  const final = await finalSave;
  assert.equal(final.status(), 200, await final.text());
  const data = await final.json();
  const confirmed: PerformanceWorkspace = data.workspace ?? data;
  assert.equal(confirmed.status, 'confirmed');
  assert.equal(confirmed.history.length, 1);
  assert.equal(confirmed.result?.total, 6800);
  assert.equal(confirmed.agreementApplies, false);
  const personal = await get(employeeContext);
  assert.equal(personal.status, 'confirmed');
  assert.equal(personal.result?.total, 6800);
  assert.equal(personal.canReview, false);
  assert.deepEqual(personal.decisions, {});
  assert.ok(personal.rows.every(row => !row.decision));
  assert.equal((await get(adminContext, '/api/performance?month=2026-12')).rows.some(r => r.kind === 'delay' && r.scheduleId === pure.id), false);
  const employeePage = await employeeContext.newPage();
  employeePage.on('pageerror', (e: Error) => errors.push(e.message));
  await employeePage.goto(baseURL + web);
  await employeePage.locator('[data-performance-workspace]').waitFor();
  await snapshot(employeePage, '03-employee-confirmed');
  assert.equal(await employeePage.getByRole('button', {name: '终审确认', exact: true}).count(), 0);
  assert.equal(await employeePage.locator('[data-workspace-switch=sales]').count(), 0);
  await employeePage.setViewportSize({width: 390, height: 844});
  await snapshot(employeePage, '04-employee-narrow');
  const mobileNav = employeePage.locator('.business-sidebar__nav a:visible');
  assert.equal(await mobileNav.count(), 7);
  const mobileY = await mobileNav.evaluateAll((nodes: HTMLElement[]) => nodes.map(node => node.getBoundingClientRect().top));
  assert.equal(new Set(mobileY).size, 1);

  const reopened = await write(confirmed, 'reopen');
  assert.equal(reopened.status(), 200, await reopened.text());
  const draft = await get();
  assert.equal(draft.status, 'draft');
  assert.equal((await get(employeeContext)).history.length, 1);
  const updated = await write(draft, 'save', { decisions: {
    ...draft.decisions, [pureRow.id]: { attribution: 'external', note: '二次核查更正归责', decisionEvidence: '已核实需求时间', confirmed: true },
  } });
  assert.equal(updated.status(), 200, await updated.text());
  const corrected = await get();
  assert.equal(corrected.result?.total, 7000);
  assert.equal((await get(employeeContext)).result?.total, 6800);
  const resubmitted = await write(corrected, 'finalize');
  assert.equal(resubmitted.status(), 200, await resubmitted.text());
  assert.deepEqual((await get(employeeContext)).history.map(version => version.total), [7000, 6800]);

  const firstPublished = await get(employeeContext, api + '&version=1');
  assert.equal(firstPublished.viewingVersion, 1);
  assert.equal(firstPublished.result?.total, 6800);
  assert.ok(firstPublished.rows.every(row => !row.decision && row.sources.length === 0));
  assert.equal((await employeeContext.request.get(baseURL + api + '&version=1&staff=' + manager.id)).status(), 403);
  await page.goto(baseURL + web);
  await page.locator('[data-performance-ready=true]').waitFor();
  assert.match(await page.locator('[data-performance-total]').innerText(), /7,000/);
  await page.locator('.performance-history summary').click();
  await page.locator('[data-performance-version="1"]').click();
  await page.waitForURL(/(?:[?&])version=1(?:&|$)/);
  await page.locator('[data-performance-ready=true]').waitFor();
  assert.match(await page.locator('[data-performance-total]').innerText(), /6,800/);
  assert.equal(await page.getByRole('button', {name: '更正本月', exact: true}).count(), 0);
  assert.equal(await page.getByRole('radio', {name: '待核对', exact: true}).count(), 0);
  await snapshot(page, '03b-admin-history');
  await page.locator('.business-view-switch label').filter({hasText: '适用规则'}).click();
  await page.locator('[data-performance-rules-version]').waitFor();
  assert.match(await page.locator('[data-performance-rules-version]').innerText(), /规则第 4 版/);
  assert.equal(await page.locator('[data-performance-agreement]').count(), 0);
  await page.locator('[data-performance-current]').click();
  await page.waitForURL((url: URL) => url.pathname === '/business/performance' && !url.searchParams.has('version'));
  await page.locator('[data-performance-ready=true]').waitFor();
  assert.match(await page.locator('[data-performance-total]').innerText(), /7,000/);


  await page.goto(baseURL + '/business/workspaces');
  const choices = page.getByRole('navigation', {name: '工作台', exact: true}).getByRole('link');
  assert.deepEqual((await choices.allTextContents()).map((label: string) => label.trim().slice(0, 5)), ['内容工作台', '销售工作台']);
  await choices.first().click();
  await page.waitForURL('**/business/operations-schedule*');
  await page.locator('aside [data-workspace-switch=sales]').click();
  await page.waitForURL('**/business/sales*');
  await page.locator('aside [data-workspace-switch=content]').click();
  await page.waitForURL('**/business/operations-schedule*');
  await snapshot(page, '05-content-workspace-switch');
  async function promotionPost(type: 'promotion_only' | 'promotion_then_continuous', title: string) {
    const continuous = type === 'promotion_then_continuous';
    const [content] = await db.insert(s.operationsContent).values({operationType: type}).returning();
    const [version] = await db.insert(s.operationsContentVersion).values({
      contentId: content.id, contentName: title, versionNumber: 0, workType: 'new',
      subjectId: 'tmua', categoryId: 'small-class-or-tutoring',
    }).returning();
    const planned = stamp('2026-12-02', '10:00');
    const [schedule] = await db.insert(s.operationsContentSchedule).values({
      contentVersionId: version.id, plannedPublishAt: planned, actualPublishAt: continuous ? null : planned,
      completionStatus: continuous ? 'pending' : 'on_time', promotionStatus: continuous ? 'pending' : 'awaiting_promotion', isPromoted: true,
    }).returning();
    if (continuous) await db.insert(s.operationsNonPromotionReviewPlan).values({
      contentId: content.id, anchorScheduleId: schedule.id, mode: 'continuous', draftDueOn: '2026-12-20',
    });
    return {content, schedule};
  }
  const publicationCase = await promotionPost('promotion_then_continuous', '示例 · 推广后持续复盘');
  const promotion = await promotionPost('promotion_only', '示例 · 纯推广帖');
  const directScale = await promotionPost('promotion_only', '示例 · 直接放量');
  const storedAmounts = async (id: string) => (await db.select().from(s.operationsPromotionBudget).where(eq(s.operationsPromotionBudget.contentId, id)))[0];
  const captureEmployeeForm = async (locator: any, name: string) => {
    await settleBusinessUI(employeePage);
    await locator.screenshot({path: resolve(evidence, name + '.png'), animations: 'disabled'});
    assert.ok(await employeePage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + ' 页面横向溢出');
  };

  await employeePage.setViewportSize({width: 1440, height: 920});
  await employeePage.goto(baseURL + '/business/operations-schedule?month=2026-12&row=' + publicationCase.schedule.id);
  await employeePage.locator('[data-inspector-publication]').click();
  const publication = employeePage.locator('#publication-form');
  const totalBudget = publication.locator('[name=totalBudget]');
  await totalBudget.waitFor();
  assert.equal(await totalBudget.inputValue(), '');
  assert.equal(await totalBudget.evaluate((element: HTMLInputElement) => element.validity.valueMissing), true);
  assert.doesNotMatch(await publication.locator('[data-publication-budget]').innerText(), /参考金额/);
  await fillBusinessDateTime(employeePage, 'actualPublishAt', '2026-12-02T10:00');
  await publication.locator('#publicationUrl').fill('https://www.xiaohongshu.com/explore/111111111111111111111411');
  await publication.locator('#publicationProjectDocUrl').fill('https://fixture.example.test/project');
  await publication.locator('[data-publication-delay-days][data-ready=true]').waitFor({state: 'attached'});
  await totalBudget.fill('1000');
  await captureEmployeeForm(employeePage.locator('#publication-dialog'), '01-employee-publication-total');
  const publicationResponse = employeePage.waitForResponse((response: any) => response.url().endsWith('/' + publicationCase.schedule.id + '/publication') && response.request().method() === 'PATCH');
  await publication.locator('button[type=submit]').click();
  const published = await publicationResponse;
  assert.equal(published.status(), 200, await published.text());
  assert.equal((await storedAmounts(publicationCase.content.id)).totalCapFen, 100_000);

  await employeePage.goto(baseURL + '/business/daily-promotion-review');
  const arrangements = employeePage.locator('[data-review-section=arrangements]');
  const openArrangement = async (id: string, action: string) => {
    if (await arrangements.isVisible() && await arrangements.getAttribute('open') === null) {
      await arrangements.locator(':scope > summary').click();
    }
    const row = employeePage.locator('[data-initial-row][data-timeline-row="' + id + '"]');
    await row.locator('[data-initial-toggle]').click();
    const panel = row.locator('[data-initial-panel]');
    await panel.getByLabel('当日安排', {exact: true}).selectOption(action);
    return panel;
  };
  const saveArrangement = async (panel: any) => {
    const saved = employeePage.waitForResponse((response: any) => response.url() === baseURL + '/api/promotion-timeline' && response.request().method() === 'POST');
    await panel.getByRole('button', {name: '保存安排', exact: true}).click();
    const result = await saved;
    assert.equal(result.status(), 200, await result.text());
    await panel.waitFor({state: 'hidden'});
  };
  for (const {post, input, image} of [
    {post: promotion, input: '800', image: '02-employee-pure-test'},
    {post: publicationCase, input: '200', image: '03-employee-continuous-test'},
  ]) {
    const panel = await openArrangement(post.schedule.id, 'start_testing');
    const testBudget = panel.locator('[name=testBudget]');
    await testBudget.waitFor();
    assert.equal(await testBudget.inputValue(), '');
    assert.equal(await testBudget.evaluate((element: HTMLInputElement) => element.validity.valueMissing), true);
    await testBudget.fill(input);
    assert.doesNotMatch(await panel.innerText(), /参考金额|测试上限.*¥/);
    const help = panel.getByRole('button', {name: '测试预算上限说明', exact: true});
    await help.focus();
    const explanation = panel.locator('[data-popover-panel]:popover-open');
    await explanation.waitFor({state: 'visible'});
    assert.match(await explanation.innerText(), /20%/);
    await employeePage.keyboard.press('Escape');
    await explanation.waitFor({state: 'hidden'});
    assert.equal(await panel.isVisible(), true);
    assert.equal(await testBudget.inputValue(), input);
    await captureEmployeeForm(panel, image);
    await saveArrangement(panel);
    assert.equal((await storedAmounts(post.content.id)).testPlanFen, Number(input) * 100);
  }

  const scalePanel = await openArrangement(directScale.schedule.id, 'start_scaling');
  const scaleBudget = scalePanel.locator('[name=scaleBudget]');
  await scaleBudget.waitFor();
  assert.equal(await scaleBudget.inputValue(), '');
  assert.equal(await scaleBudget.evaluate((element: HTMLInputElement) => element.required), false);
  await captureEmployeeForm(scalePanel, '04-employee-optional-scale');
  await saveArrangement(scalePanel);
  assert.equal(await storedAmounts(directScale.content.id), undefined);
  assert.deepEqual(errors, []);
  await adminContext.close();
  await employeeContext.close();
  console.log('绩效浏览器验收通过：双角色、跨月试算、终审版本、双向切换及员工预算填写。');
} finally {
  await browser.close();
  await fixture.stop();
}
