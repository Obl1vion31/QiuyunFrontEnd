import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import * as s from '../src/db/schema';
import { readVersionNotes } from '../src/db/note-identities';
import { noteIdOn } from '../src/db/note-identity-rules';
import { performanceRules } from '../src/db/performance-calculation';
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

async function post(name: string, planned: Date, actual: Date | null, reasons: Array<{responsibility: 'self' | 'external'; dueAt: Date}>) {
  const [content] = await db.insert(s.operationsContent).values({ operationType: 'non_promotion_standard' }).returning();
  const [version] = await db.insert(s.operationsContentVersion).values({
    contentId: content.id, contentName: name, versionNumber: 0, workType: 'new', subjectId: 'tmua', categoryId: 'non-promotional-handout',
  }).returning();
  const [schedule] = await db.insert(s.operationsContentSchedule).values({
    contentVersionId: version.id, plannedPublishAt: planned, actualPublishAt: actual, completionStatus: actual ? 'delayed' : 'pending', planRevision: 1,
    createdAt: new Date(planned.getTime() - 86_400_000),
  }).returning();
  if (reasons.length) await db.insert(s.operationsScheduleDelayReason).values(reasons.map(({ responsibility, dueAt }, i) => ({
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
  const crossMonth = await post('隔离测试 · 跨月迟发', stamp('2026-11-30', '10:00'), stamp('2026-12-02', '10:00'), [
    { responsibility: 'self', dueAt: stamp('2026-11-30', '12:00') },
    { responsibility: 'self', dueAt: stamp('2026-12-01', '12:00') },
  ]);
  const pure = await post('隔离测试 · 11 月迟发', stamp('2026-11-28', '11:00'), stamp('2026-11-28', '16:00'), []);
  const waiting = await post('隔离测试 · 尚未登记', stamp('2026-11-29', '11:00'), null, []);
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
  assert.equal(initial.canFinalize, true);
  assert.equal(initial.result?.delayAmount, 0);
  assert.equal(initial.staff, person.id);
  assert.equal(initial.rows.some(row => row.scheduleId === crossMonth.id),false);
  assert.ok(initial.pendingDeliveries?.some(entry => entry.scheduleId === waiting.id));
  const december = await get(adminContext, '/api/performance?month=2026-12');
  const crossRow = december.rows.find(row => row.delay && row.scheduleId === crossMonth.id);
  assert.equal(crossRow?.delay?.days,2);
  assert.equal(crossRow?.delay?.chargedDays,2);
  assert.equal(december.result?.delayAmount,400);
  assert.equal(december.canFinalize,false);
  assert.equal(crossRow?.delay?.month,'2026-12');
  assert.ok(december.pendingDeliveries?.some(entry => entry.scheduleId === waiting.id));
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
  await page.locator('[data-performance-deliveries] summary').click();
  await page.locator('[data-pending-delivery="' + waiting.id + '"]').waitFor();
  await snapshot(page, '01-admin-monthly');
  await page.setViewportSize({width: 1024, height: 800});
  await snapshot(page, '01b-admin-monthly-1024');
  await page.setViewportSize({width: 1440, height: 920});
  await page.locator('.business-view-switch label').filter({hasText: '适用规则'}).click();
  await page.getByRole('table', {name: '推广绩效档位', exact: true}).waitFor();
  await snapshot(page, '01c-admin-rules');
  await page.getByRole('radio', {name: '月度核算', exact: true}).check();
  await page.locator('[data-performance-group=delay] > summary').click();
  const inspector = page.locator('#performance-review-inspector');
  const pureRow = initial.rows.find(r => r.kind === 'delay' && r.scheduleId === pure.id);
  const externalRow = initial.rows.find(r => r.kind === 'delay' && r.scheduleId === external.id);
  assert.ok(pureRow?.delay && externalRow?.delay, '已登记且超时的本月帖子可核对');
  const submitReview = async (rowId: string, waiver: number, note: string, previewTotal?: number) => {
    const open = page.locator('[data-performance-open="' + rowId + '"]:visible');
    await open.click();
    await inspector.waitFor({state: 'visible'});
    await inspector.locator('[data-performance-edit]').click();
    await inspector.locator('[name="delayResponsibility1"][value="' + (waiver === 0 ? 'self' : 'external') + '"]').check();
    await inspector.locator('[name=delayReason1]').fill(note);
    const received = page.waitForResponse((response: any) => response.url() === baseURL + '/api/performance' && response.request().postDataJSON()?.action === 'preview');
    await inspector.getByRole('button', {name: '预览金额', exact: true}).click();
    const projection = await received;
    assert.equal(projection.status(), 200, await projection.text());
    await inspector.locator('[data-performance-preview]').waitFor({state: 'visible'});
    if (previewTotal !== undefined) {
      const data = await projection.json();
      const preview: PerformanceWorkspace = data.workspace ?? data;
      assert.equal(preview.result?.delayAmount, 200);
      assert.equal(preview.result?.total, previewTotal);
      await snapshot(page, '02-review-inspector');
    }
    const saved = page.waitForResponse((response: any) => response.url() === baseURL + '/api/performance' && response.request().postDataJSON()?.action === 'save');
    await inspector.getByRole('button', {name: '保存责任', exact: true}).click();
    const answer = await saved;
    assert.equal(answer.status(), 200, await answer.text());
    await inspector.waitFor({state: 'hidden'});
  };
  await submitReview(pureRow.id, 0, '核对后确认未在截止时间前提出需求', 6800);
  const saved = await get();
  assert.equal(saved.revision, initial.revision + 1);
  assert.equal(saved.rows.find(row => row.id === externalRow.id)?.amount, 0);
  assert.equal(saved.decisions[externalRow.id], undefined, '无需为已登记的外部原因逐条保存决定');
  assert.equal((await write(initial, 'save', {decisions: {}})).status(), 409);
  assert.equal(saved.canFinalize, true, JSON.stringify(saved.rows.map(r => ({kind:r.kind,status:r.status,note:r.note}))));
  await page.getByRole('radio', {name: '月度核算', exact: true}).check();
  const confirm = respondToBusinessConfirm(page, true);
  const finalSave = page.waitForResponse((response: any) => response.url() === baseURL + '/api/performance' && response.request().method() === 'POST');
  await page.getByRole('button', {name: '确认本月结果', exact: true}).click();
  await confirm;
  const final = await finalSave;
  assert.equal(final.status(), 200, await final.text());
  const data = await final.json();
  const confirmed: PerformanceWorkspace = data.workspace ?? data;
  assert.equal(confirmed.status, 'confirmed');
  assert.equal(confirmed.history.length, 1);
  assert.equal(confirmed.result?.total, 6800);
  assert.equal(confirmed.agreementApplies, false);
  assert.equal(confirmed.rows.find(row => row.id === externalRow.id)?.amount, 0);
  assert.equal(confirmed.decisions[externalRow.id], undefined);
  const personal = await get(employeeContext);
  assert.equal(personal.status, 'confirmed');
  assert.equal(personal.result?.total, 6800);
  assert.equal(personal.canReview, false);
  assert.deepEqual(personal.decisions, {});
  assert.equal(personal.pendingDeliveries, undefined);
  assert.ok(personal.rows.every(row => !row.decision));
  assert.equal((await get(adminContext, '/api/performance?month=2026-12')).rows.some(r => r.kind === 'delay' && r.scheduleId === pure.id), false);
  const employeePage = await employeeContext.newPage();
  employeePage.on('pageerror', (e: Error) => errors.push(e.message));
  await employeePage.goto(baseURL + web);
  await employeePage.locator('[data-performance-workspace]').waitFor();
  await snapshot(employeePage, '03-employee-confirmed');
  assert.equal(await employeePage.getByRole('button', {name: '确认本月结果', exact: true}).count(), 0);
  assert.equal(await employeePage.locator('a[href="/business/sales"]').count(), 0);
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
  const previousDelay = draft.decisions[pureRow.id];
  assert.ok(previousDelay?.delayDayReviews?.length);
  const updated = await write(draft, 'save', { decisions: {
    ...draft.decisions, [pureRow.id]: {...previousDelay, delayDayReviews: previousDelay.delayDayReviews.map(day =>
      ({...day, responsibility: 'external', reason: '二次核查已核实需求时间'}))},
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
  await page.getByText('历史版本 (2 版)', {exact: true}).click();
  await page.locator('[data-performance-version="1"]').click();
  await page.waitForURL(/(?:[?&])version=1(?:&|$)/);
  await page.locator('[data-performance-ready=true]').waitFor();
  assert.match(await page.locator('[data-performance-total]').innerText(), /6,800/);
  assert.equal(await page.getByRole('button', {name: '更正本月', exact: true}).count(), 0);
  assert.equal(await page.getByRole('radio', {name: '待确认', exact: true}).count(), 0);
  await snapshot(page, '03b-admin-history');
  await page.locator('.business-view-switch label').filter({hasText: '适用规则'}).click();
  await page.locator('[data-performance-rules-version]').waitFor();
  assert.equal(await page.locator('[data-performance-rules-version]').innerText(), '规则第 ' + performanceRules.version + ' 版');
  assert.equal(await page.locator('[data-performance-agreement]').count(), 0);
  await page.locator('[data-performance-current]').click();
  await page.waitForURL((url: URL) => url.pathname === '/business/performance' && !url.searchParams.has('version'));
  await page.locator('[data-performance-ready=true]').waitFor();
  assert.match(await page.locator('[data-performance-total]').innerText(), /7,000/);


  await writeFile(clockFile, '2026-12-03T12:10:00+08:00');
  await employeePage.setViewportSize({width: 1440, height: 920});
  await employeePage.goto(baseURL + '/business/operations-schedule?month=2026-11&row=' + waiting.id);
  await employeePage.locator('#schedule-panel[data-view=detail]').waitFor();
  await employeePage.locator('[data-inspector-edit]').click();
  const scheduleForm = employeePage.locator('#schedule-form');
  const demand = scheduleForm.locator('[data-schedule-dependency-fields]');
  await demand.locator(':scope > summary').click();
  await fillBusinessDateTime(scheduleForm, 'dependencyProposedAt', '2026-11-27T11:00');
  await fillBusinessDateTime(scheduleForm, 'dependencyReceivedAt', '2026-11-28T11:00');
  await demand.getByRole('button', {name:'添加补充需求时间'}).click();
  const supplements = demand.locator('[data-dependency-supplements]');
  await fillBusinessDateTime(supplements, 'dependencySupplementAt', '2026-11-29T09:00');
  await demand.getByRole('button', {name:'添加补充需求时间'}).click();
  const extra = supplements.locator('.dependency-supplement').last();
  await extra.getByRole('button', {name:'移除这条补充需求'}).click();
  await demand.getByRole('button', {name:'添加补充需求时间'}).click();
  await fillBusinessDateTime(supplements.locator('.dependency-supplement').last(), 'dependencySupplementAt', '2026-11-29T10:00');
  await demand.getByRole('textbox', {name:'备注'}).fill('需等最后一份资料确认。');
  await demand.locator(':scope > summary').evaluate((node: HTMLElement)=>node.scrollIntoView({block:'start'}));
  const [timeBox, removeBox] = await Promise.all([
    supplements.locator('.dependency-supplement').first().locator('[data-datetime-time]').boundingBox(),
    supplements.locator('.dependency-supplement').first().getByRole('button', {name:'移除这条补充需求'}).boundingBox(),
  ]);
  assert.ok(timeBox && removeBox && removeBox.x > timeBox.x + timeBox.width - 1 && Math.abs(removeBox.y - timeBox.y) <= 2);
  await snapshot(employeePage, '05-employee-demand');
  const savedDemand = employeePage.waitForResponse((r: any)=>r.url().endsWith('/api/operations-content/'+waiting.id)&&r.request().method()==='PATCH');
  await scheduleForm.getByRole('button', {name:'保存排期',exact:true}).click();
  const demandReply = await savedDemand;
  assert.equal(demandReply.status(),200,await demandReply.text());
  const [afterDemand] = await db.select().from(s.operationsContentSchedule).where(eq(s.operationsContentSchedule.id,waiting.id));
  assert.equal(afterDemand.plannedPublishAt.getTime(),waiting.plannedPublishAt.getTime());
  assert.equal(afterDemand.planRevision,waiting.planRevision);
  await employeePage.locator('#schedule-panel[data-view=detail]').waitFor();
  await employeePage.locator('[data-inspector-dependency] summary').click();
  assert.match(await employeePage.locator('[data-dependency-facts]').innerText(),/2026-11-29 10:00/);
  await employeePage.locator('[data-inspector-publication]').click();
  const latePublication = employeePage.locator('#publication-form[data-publication-ready=true]');
  await latePublication.waitFor();
  await fillBusinessDateTime(latePublication, 'actualPublishAt', '2026-11-29T16:00');
  await latePublication.locator('#publicationUrl').fill('https://www.xiaohongshu.com/explore/'+waiting.id.replaceAll('-','').slice(0,24));
  await latePublication.locator('#publicationProjectDocUrl').fill('https://fixture.example.test/project');
  assert.match(await latePublication.locator('[data-publication-status]').innerText(),/延期发布/);
  const lateDay = latePublication.locator('[data-delay-day="1"]');
  await lateDay.locator('input[value=requester]').check();
  await lateDay.locator('textarea').fill('等待需求方确认资料。');
  await snapshot(employeePage, '06-employee-late-registration');
  const registered = employeePage.waitForResponse((r: any)=>r.url().endsWith('/api/operations-content/'+waiting.id+'/publication')&&r.request().method()==='PATCH');
  await latePublication.getByRole('button', {name:'保存发布登记',exact:true}).click();
  const lateReply = await registered;
  assert.equal(lateReply.status(),200,await lateReply.text());
  const decemberBackfill = await get(adminContext, '/api/performance?month=2026-12');
  const backfilledRow = decemberBackfill.rows.find(row=>row.scheduleId===waiting.id&&row.delay);
  assert.ok(backfilledRow?.delay?.backfill);
  assert.equal(backfilledRow.delay.days,1);
  assert.match(backfilledRow.sources.find(source=>source.label==='收到补充需求 2')?.detail ?? '',/2026-11-29 10:00/);
  await page.goto(baseURL + '/business/performance?month=2026-12');
  await page.locator('[data-performance-ready=true]').waitFor();
  await snapshot(page, '07-admin-december-backfill');

  const sidebar = page.locator('[data-business-console-sidebar]');
  const openWorkspaceChooser = async () => {
    await sidebar.getByRole('link', {name: '返回总枢纽', exact: true}).click();
    await page.getByRole('link', {name: '进入业务系统', exact: true}).click();
    await page.waitForURL('**/business/workspaces');
    return page.getByRole('navigation', {name: '工作台', exact: true});
  };
  const workspaces = await openWorkspaceChooser();
  assert.deepEqual((await workspaces.locator('a strong').allTextContents()), ['内容工作台', '销售工作台']);
  await workspaces.getByRole('link', {name: /^销售工作台/}).click();
  await page.waitForURL('**/business/sales*');
  await sidebar.getByRole('link', {name: '销售台账', exact: true}).waitFor();
  assert.equal(await sidebar.locator('a[href="/business/operations-schedule"]').count(), 0);
  const returnChoices = await openWorkspaceChooser();
  await returnChoices.getByRole('link', {name: /^内容工作台/}).click();
  await page.waitForURL('**/business/operations-schedule*');
  await sidebar.getByRole('link', {name: '排期管理', exact: true}).waitFor();
  assert.equal(await sidebar.locator('a[href="/business/sales"]').count(), 0);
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
    return {content, schedule, version};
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
  const publication = employeePage.locator('#publication-form');
  const totalBudget = publication.locator('[name=totalBudget]');
  const link = publication.locator('#publicationUrl');
  const preview = publication.locator('[data-publication-link-preview]');
  const shortHint = publication.locator('[data-publication-note-short]');
  const note = publication.locator('[data-publication-note-value]');
  const scope = publication.locator('[data-publication-link-scope]');
  const openPublication = async (scheduleId: string) => {
    await employeePage.goto(baseURL + '/business/operations-schedule?month=2026-12&row=' + scheduleId);
    await employeePage.locator('[data-inspector-publication]').click();
    await employeePage.locator('#publication-form[data-publication-ready=true]').waitFor({state: 'attached'});
    await settleBusinessUI(employeePage);
  };
  const publicationLayout = () => publication.evaluate((form: HTMLFormElement) => Object.fromEntries(Object.entries({
    status: '[data-publication-status]', budget: '[name=totalBudget]',
    link: '#publicationUrl', project: '#publicationProjectDocUrl', note: '[data-publication-note-value]',
  }).map(([name, selector]) => [name, form.querySelector(selector)!.getBoundingClientRect().toJSON()])));
  const savePublication = async (scheduleId: string) => {
    const response = employeePage.waitForResponse((result: any) => result.url().endsWith('/' + scheduleId + '/publication') && result.request().method() === 'PATCH');
    await publication.locator('button[type=submit]').click();
    const result = await response;
    assert.equal(result.status(), 200, await result.text());
    await publication.waitFor({state: 'hidden'});
  };
  await openPublication(publicationCase.schedule.id);
  await totalBudget.waitFor();
  assert.equal(await totalBudget.inputValue(), '');
  assert.equal(await totalBudget.evaluate((element: HTMLInputElement) => element.validity.valueMissing), true);
  assert.doesNotMatch(await publication.locator('[data-publication-budget]').innerText(), /参考金额/);
  assert.equal(await note.isHidden(), true);
  assert.equal(await preview.isHidden(), true);
  await fillBusinessDateTime(employeePage, 'actualPublishAt', '2026-12-02T10:00');
  await link.fill('https://example.test/invalid-link');
  await preview.waitFor({state: 'visible'});
  assert.match(await preview.textContent(), /有效的小红书帖子链接/);
  assert.equal(await link.evaluate((element: HTMLTextAreaElement) => element.validity.customError), true);
  await link.fill('https://xhslink.cn/o/fixture-share');
  assert.equal(await preview.isHidden(), true);
  assert.equal(await shortHint.isVisible(), true);
  assert.equal(await note.isHidden(), true);
  const firstNote = '111111111111111111111411';
  const updatedNote = '111111111111111111111412';
  const noteLink = (id: string) => 'https://www.xiaohongshu.com/explore/' + id;
  await link.fill(noteLink(firstNote));
  await note.waitFor({state: 'visible'});
  assert.equal(await note.textContent(), firstNote);
  assert.equal(await preview.isHidden(), true);
  assert.equal(await shortHint.isHidden(), true);
  assert.equal(await scope.isHidden(), true);
  await publication.locator('#publicationProjectDocUrl').fill('https://fixture.example.test/project');
  await employeePage.locator('#publication-form[data-publication-ready=true]').waitFor({state: 'attached'});
  await totalBudget.fill('1000');
  for (const width of [1440, 1024]) {
    await employeePage.setViewportSize({width, height: 920});
    const layout = await publicationLayout();
    assert.ok(Math.abs(layout.status.y - layout.budget.y) < 1 && layout.status.right < layout.budget.left, '完成情况和预算同排');
    assert.ok(Math.abs(layout.status.width - layout.budget.width) < 1, '完成情况和预算同宽');
    assert.equal(layout.link.width, layout.project.width, '两个链接保留同一整行宽度');
    assert.ok(layout.note.left >= layout.link.left && layout.note.top >= layout.link.bottom && layout.note.top - layout.link.bottom <= 12
      && layout.note.bottom < layout.project.top && layout.note.height <= 22, '笔记 ID 紧贴帖子链接、保持一行 ' + JSON.stringify({width, layout}));
    if (width === 1024) await captureEmployeeForm(employeePage.locator('#publication-dialog'), '01b-employee-publication-total-1024');
  }
  await employeePage.setViewportSize({width: 390, height: 844});
  const mobile = await publicationLayout();
  assert.ok(mobile.status.bottom < mobile.budget.top && mobile.budget.bottom < mobile.link.top, '窄屏按完整字段组换行');
  assert.ok(mobile.note.right <= mobile.link.right && mobile.project.right <= 390);
  await publication.locator('header [data-close-publication]').focus();
  assert.equal(await publication.locator('header [data-close-publication]').evaluate((node: HTMLElement) => node === document.activeElement), true);
  assert.equal(await employeePage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await captureEmployeeForm(employeePage.locator('#publication-dialog'), '01c-employee-publication-total-390');
  await employeePage.setViewportSize({width: 1440, height: 920});
  await publication.locator('header h2').click();
  await captureEmployeeForm(employeePage.locator('#publication-dialog'), '01-employee-publication-total');
  await savePublication(publicationCase.schedule.id);
  assert.equal((await storedAmounts(publicationCase.content.id)).totalCapFen, 100_000);

  await openPublication(publicationCase.schedule.id);
  assert.equal(await totalBudget.isHidden(), true);
  await note.waitFor({state: 'visible'});
  assert.equal(await note.textContent(), firstNote);
  await link.fill(noteLink(updatedNote));
  await scope.waitFor();
  assert.equal(await note.textContent(), updatedNote);
  await scope.locator('[name=linkScope][value=from_date]').check();
  await scope.locator('[name=linkEffectiveOn]').fill('2026-12-03');
  await captureEmployeeForm(employeePage.locator('#publication-dialog'), '01d-employee-publication-link-scope');
  await savePublication(publicationCase.schedule.id);
  const notes = (await readVersionNotes(db, [publicationCase.version.id])).get(publicationCase.version.id);
  assert.ok(notes);
  assert.equal(noteIdOn(notes.periods, '2026-12-02'), firstNote);
  assert.equal(noteIdOn(notes.periods, '2026-12-03'), updatedNote);
  assert.equal((await storedAmounts(publicationCase.content.id)).totalCapFen, 100_000);

  await openPublication(promotion.schedule.id);
  assert.equal(await totalBudget.isHidden(), true);
  assert.equal(await totalBudget.isDisabled(), true);
  const pureLayout = await publicationLayout();
  assert.equal(pureLayout.status.width, pureLayout.link.width, '无预算时完成情况占满整行');

  await employeePage.goto(baseURL + '/business/daily-promotion-review');
  const arrangements = employeePage.locator('[data-review-section=arrangements]');
  const openArrangement = async (id: string, action: string) => {
    if (await arrangements.isVisible() && await arrangements.getAttribute('open') === null) {
      await arrangements.locator(':scope > summary').click();
    }
    const row = employeePage.locator('[data-initial-row][data-timeline-row="' + id + '"]');
    const toggle = row.locator('[data-initial-toggle]');
    assert.match(await toggle.innerText(),/尚未开始/);
    await toggle.click();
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
    const checkPopupLayout = async () => {
      const popupBox = await panel.boundingBox();
      const decisionBox = await panel.getByLabel('当日安排', {exact:true}).boundingBox();
      const budgetBox = await testBudget.boundingBox();
      assert.ok(popupBox && decisionBox && budgetBox);
      assert.ok(popupBox.width <= 324 && popupBox.x >= 0 && popupBox.x + popupBox.width <= employeePage.viewportSize()!.width + 1);
      assert.ok(decisionBox.x + decisionBox.width + 3 <= budgetBox.x);
      assert.ok(Math.abs((decisionBox.y+decisionBox.height/2)-(budgetBox.y+budgetBox.height/2)) <= 2,
        '测试预算与当日安排中线对齐 '+JSON.stringify({popupBox,decisionBox,budgetBox}));
    };
    await captureEmployeeForm(panel,image);
    await checkPopupLayout();
    if(post === promotion){
      await employeePage.setViewportSize({width:390,height:844});
      await settleBusinessUI(employeePage);
      await checkPopupLayout();
      await captureEmployeeForm(panel,'02b-employee-pure-test-390');
      await employeePage.setViewportSize({width:1440,height:920});
      await settleBusinessUI(employeePage);
    }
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
  assert.equal(await scalePanel.locator('[name=scaleBudget]').count(),0);
  assert.equal(await scalePanel.locator('[name=testBudget]').isVisible(),false);
  await captureEmployeeForm(scalePanel, '04-employee-scale-without-budget');
  await saveArrangement(scalePanel);
  assert.equal(await storedAmounts(directScale.content.id), undefined);
  assert.deepEqual(errors, []);
  await adminContext.close();
  await employeeContext.close();
  console.log('绩效浏览器验收通过：双角色、跨月试算、终审版本、业务系统入口、员工预算填写、发布登记布局及笔记 ID 更正。');
} finally {
  await browser.close();
  await fixture.stop();
}
