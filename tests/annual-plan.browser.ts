import { respondToBusinessConfirm } from './business-confirm.helper';
import { businessFetch as fetch } from './business-request.helper';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';
import { startFixture, admin, employee } from './auth.fixture';
import {
  operationsScheduleBooking as bookings,
  operationsAnnualPlan as plans,
  operationsAnnualPlanVersion as versions,
  operationsAnnualPlanBlock as blocks,
} from '../src/db/schema';
import type { AnnualPlanSnapshotV4, LegacyAnnualPlanSnapshot } from '../src/db/schema';
const fixture = await startFixture({ entry: process.env.ANNUAL_PLAN_ENTRY });
const { baseURL, db } = fixture;
let browser: any;
async function login(user: typeof admin | typeof employee) {
  const response = await fetch(baseURL + '/api/auth/sign-in/username', {
    method: 'POST',
    headers: { Origin: baseURL, 'Content-Type': 'application/json' },
    body: JSON.stringify(user),
  });
  assert.equal(response.status, 200);
  return response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
}
async function request(path: string, method: string, payload: unknown, cookie: string, expected: number) {
  const response = await fetch(baseURL + path, {
    method,
    headers: { Origin: baseURL, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await response.json();
  assert.equal(response.status, expected, JSON.stringify(body));
  return body;
}
const block = (
  startSlot: number,
  endSlot: number,
  note: string,
  paid: Array<{ startSlot: number; endSlot: number }> = [],
) => ({ startSlot, endSlot, note, promotionRanges: paid, sortOrder: 0 });
const row = (name: string, items: ReturnType<typeof block>[], categoryId: string | null = null) => ({
  year: 2026,
  sectionKey: 'subject:tmua',
  sectionLabel: 'TMUA 细致规划',
  subjectId: 'tmua',
  rowName: name,
  categoryId,
  note: null,
  isActive: true,
  sortOrder: 0,
  blocks: items,
  links: [{ label: '验收 SOP', url: 'https://fictional.example.test/sop', sortOrder: 0 }],
});
try {
  const cookie = await login(admin);
  const employeeCookie = await login(employee);
  const classInput = row(
    '验收小班课',
    [
      block(5, 17, '针对 10 月考试（每月至多两篇）', [{ startSlot: 5, endSlot: 17 }]),
      block(20, 23, '针对次年 1 月考试（每月至多两篇）', [{ startSlot: 20, endSlot: 23 }]),
    ],
    'small-class-or-tutoring',
  );
  const classes = await request('/api/operations-annual-plans', 'POST', classInput, cookie, 201);
  const handoutInput = row(
    '验收推广讲义帖',
    [
      block(5, 17, '测试积累，仅测试 1000 预算', [{ startSlot: 5, endSlot: 6 }]),
      block(20, 23, '测试积累，仅测试 1000 预算'),
    ],
    'promotional-handout',
  );
  const handout = await request('/api/operations-annual-plans', 'POST', handoutInput, cookie, 201);
  await request(
    '/api/operations-annual-plans',
    'POST',
    { ...row('验收停用规划', [block(1, 24, '停用不计入汇总')]), isActive: false },
    cookie,
    201,
  );
  await request('/api/operations-annual-plans', 'POST', row('验收空规划', []), cookie, 201);
  await request(
    `/api/operations-annual-plans/${handout.id}`,
    'PATCH',
    {
      ...handoutInput,
      blocks: [
        block(5, 17, '自由备注：观察保留内容；<文字>；</script><b data-injected>文本</b>'),
        block(20, 23, ''),
      ],
      expectedVersionNumber: 0,
    },
    cookie,
    200,
  );
  const same = await request(
    `/api/operations-annual-plans/${handout.id}`,
    'PATCH',
    {
      ...handoutInput,
      blocks: [
        block(5, 17, '自由备注：观察保留内容；<文字>；</script><b data-injected>文本</b>'),
        block(20, 23, ''),
      ],
      expectedVersionNumber: 1,
    },
    cookie,
    200,
  );
  assert.equal(same.unchanged, true);
  await request(
    `/api/operations-annual-plans/${handout.id}`,
    'PATCH',
    { ...handoutInput, expectedVersionNumber: 0 },
    cookie,
    409,
  );
  await request(
    '/api/operations-annual-plans',
    'POST',
    { ...row('无效区间', [block(5, 17, '', [{ startSlot: 4, endSlot: 6 }])]) },
    cookie,
    422,
  );
  for (const path of [
    '/api/operations-annual-plans',
    `/api/operations-annual-plans/year/2026/copy`,
    `/api/operations-annual-plans/${handout.id}/restore`,
  ])
    await request(path, 'POST', {}, employeeCookie, 422);

  const [modernVersion] = await db
    .select()
    .from(versions)
    .where(and(eq(versions.planId, classes.id), eq(versions.versionNumber, 0)));
  const modern = modernVersion.snapshot as AnnualPlanSnapshotV4;
  const old: LegacyAnnualPlanSnapshot = {
    schemaVersion: 3,
    row: modern.row,
    links: modern.links,
    blocks: [
      {
        startMonth: 3,
        endMonth: 6,
        label: '旧数量',
        ruleType: 'fixed',
        monthlyFrequency: null,
        quantityParts: [3, 3, 3, 4],
        note: null,
        sortOrder: 0,
      },
    ],
  };
  await db.insert(versions).values({
    planId: classes.id,
    versionNumber: 1,
    snapshot: old,
    changeSummary: '虚构旧版本',
    diffSummary: [],
    changedByLabel: 'test',
  });
  await db.update(plans).set({ currentVersionNumber: 1 }).where(eq(plans.id, classes.id));
  await request(
    `/api/operations-annual-plans/${classes.id}/restore`,
    'POST',
    { versionNumber: 1, expectedVersionNumber: 1 },
    cookie,
    200,
  );
  const [unchanged] = await db
    .select()
    .from(versions)
    .where(and(eq(versions.planId, classes.id), eq(versions.versionNumber, 1)));
  assert.deepEqual(unchanged.snapshot, old);
  await request(
    `/api/operations-annual-plans/${classes.id}/restore`,
    'POST',
    { versionNumber: 0, expectedVersionNumber: 2 },
    cookie,
    200,
  );
  const copied = await request(
    '/api/operations-annual-plans/year/2026/copy',
    'POST',
    { targetYear: 2027 },
    cookie,
    201,
  );
  assert.equal(copied.count, 4);
  const sourceRows = await db.select().from(plans).where(eq(plans.year, 2026));
  const targetRows = await db.select().from(plans).where(eq(plans.year, 2027));
  assert.equal(targetRows.length, sourceRows.length);
  assert.ok(
    targetRows.every(
      (target) => !sourceRows.some((source) => source.id === target.id) && target.currentVersionNumber === 0,
    ),
  );
  assert.equal(targetRows.find((row) => row.rowName === '验收停用规划')?.isActive, false);
  const targetHandout = targetRows.find((row) => row.rowName === handoutInput.rowName)!;
  const targetBlocks = await db.select().from(blocks).where(eq(blocks.planId, targetHandout.id));
  assert.ok(
    targetBlocks.some(
      (block) => block.note === '自由备注：观察保留内容；<文字>；</script><b data-injected>文本</b>',
    ),
  );
  assert.equal(
    (await request('/api/operations-annual-plans/year/2026/copy', 'POST', { targetYear: 2027 }, cookie, 201))
      .count,
    0,
  );
  const concurrent = await Promise.all(
    [0, 1].map(() =>
      fetch(baseURL + '/api/operations-annual-plans/year/2026/copy', {
        method: 'POST',
        headers: { Origin: baseURL, Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetYear: 2028 }),
      }),
    ),
  );
  assert.deepEqual(
    (await Promise.all(concurrent.map(async (response) => (await response.json()).count))).sort(),
    [0, 4],
  );
  await request(
    '/api/operations-annual-plans/year/2029',
    'PATCH',
    { instructions: '已有年度说明', expectedUpdatedAt: null },
    cookie,
    200,
  );
  await request('/api/operations-annual-plans/year/2026/copy', 'POST', { targetYear: 2029 }, cookie, 201);
  assert.equal((await db.select().from(plans).where(eq(plans.year, 2029))).length, 4);
  const renamedInput = {
    ...row('旧分类恢复验收', [], 'non-promotional-handout'),
    year: 2032,
    subjectId: 'interview',
    sectionKey: 'subject:interview',
    sectionLabel: '面试课 细致规划',
  };
  const renamed = await request('/api/operations-annual-plans', 'POST', renamedInput, cookie, 201);
  const [renamedV0] = await db.select().from(versions).where(eq(versions.planId, renamed.id));
  const oldCategorySnapshot = structuredClone(renamedV0.snapshot) as AnnualPlanSnapshotV4;
  oldCategorySnapshot.row.categoryId = 'interview-non-promotional-handout';
  oldCategorySnapshot.row.categoryName = '面试课非推广讲义帖';
  await db.insert(versions).values({
    planId: renamed.id,
    versionNumber: 1,
    snapshot: oldCategorySnapshot,
    changeSummary: '旧分类历史样例',
    diffSummary: [],
    changedByLabel: 'test',
  });
  await db.update(plans).set({ currentVersionNumber: 1 }).where(eq(plans.id, renamed.id));
  await request(
    `/api/operations-annual-plans/${renamed.id}/restore`,
    'POST',
    { versionNumber: 1, expectedVersionNumber: 1 },
    cookie,
    200,
  );
  assert.equal(
    (await db.select().from(plans).where(eq(plans.id, renamed.id)))[0].categoryId,
    'non-promotional-handout',
  );
  assert.deepEqual(
    (
      await db
        .select()
        .from(versions)
        .where(and(eq(versions.planId, renamed.id), eq(versions.versionNumber, 1)))
    )[0].snapshot,
    oldCategorySnapshot,
  );
  console.log('通过：真实 HTTP 新建、自由备注、半月校验、旧历史恢复、冲突、角色保护、年度复制与并发防覆盖。');

  const playwright = await import('./playwright.mjs');
  browser = await playwright.chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  });
  const errors: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addCookies(
    cookie.split('; ').map((pair) => ({
      name: pair.slice(0, pair.indexOf('=')),
      value: pair.slice(pair.indexOf('=') + 1),
      url: baseURL,
    })),
  );
  const page = await context.newPage();
  page.on('pageerror', (error: Error) => errors.push(error.message));
  page.on('dialog', (dialog: any) => {
    errors.push('出现原生弹框：' + dialog.type());
    void dialog.dismiss();
  });
  const period = (a: string, b = a) => ({
    ...block(15, 15, '日期测试', [{ startSlot: 15, endSlot: 15 }]),
    timing: { a, b, mode: 'full', stop: '' },
  });
  const precise = {
    ...row('精确到天', [period('2026-08-04'), period('2026-08-07')], 'promotional-handout'),
    promotionKind: 's',
  };
  const created = await request('/api/operations-annual-plans', 'POST', precise, cookie, 201);
  const [saved] = await db.select().from(blocks).where(eq(blocks.planId, created.id));
  assert.equal(saved.timing?.a, '2026-08-04');
  await request(
    '/api/operations-annual-plans',
    'POST',
    { ...precise, rowName: '重叠', blocks: [period('2026-08-04', '2026-08-07'), period('2026-08-07')] },
    cookie,
    422,
  );
  await request(
    '/api/operations-annual-plans',
    'POST',
    { ...precise, rowName: '类别错误', promotionKind: 'h' },
    cookie,
    422,
  );
  const crossing = await request(
    '/api/operations-annual-plans',
    'POST',
    {
      ...row('TMUA 一对一跨年推广', [], 'small-class-or-tutoring'),
      year: 2027,
      promotionKind: 'h',
      blocks: [
        {
          ...block(1, 7, '', [{ startSlot: 1, endSlot: 2 }]),
          timing: { a: '2026-12-20', b: '2027-04-15', mode: 'two', stop: '2027-01-31' },
        },
      ],
    },
    cookie,
    201,
  );
  const route = baseURL + '/business/annual-plan?year=2026';
  await page.goto(route);
  page.setDefaultTimeout(6700);
  await page.locator('.rvSummary').waitFor();
  const months = page.locator('.rvSummary .rvMonth');
  assert.equal(await months.count(), 14);
  assert.match(await months.first().innerText(), /2025 年\s*12 月/);
  assert.match(await months.last().innerText(), /2027 年\s*1 月/);
  const matrix = page.locator('.rvMatrix .rvMonth');
  assert.equal((await matrix.nth(2).boundingBox()).x, (await months.nth(2).boundingBox()).x);
  await months.nth(8).hover();
  await page.waitForFunction(
    () => Number(getComputedStyle(document.querySelector('.monthShade i:nth-child(9)')!).opacity) > 0,
  );
  await page.mouse.move(0, 0);
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('.monthShade i:nth-child(9)')!).opacity === '0',
  );
  await months.nth(8).click();
  const panel = page.locator('[data-inspector].is-open');
  await panel.waitFor();
  assert.equal(await panel.locator('.monthEntry').filter({ hasText: '精确到天' }).count(), 1);
  await panel.locator('.monthEntry').filter({ hasText: '精确到天' }).click();
  await panel.locator('[data-block="1"]').waitFor();
  await panel.locator('[data-close-inspector]').click();
  const tmua = page.locator('[data-subject=tmua]');
  await tmua.locator('button[data-act=expandAds]').click();
  await tmua.locator('.subAd [data-act=phase]').first().click();
  await page.locator('dialog[open] .floatBar').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  assert.ok(
    await page
      .locator('.rvSummary .rvScroll')
      .evaluate((el: HTMLElement) => el.scrollHeight <= el.clientHeight + 1),
  );
  const grip = page.locator('[data-row-id="' + handout.id + '"] [data-order-handle]');
  await grip.press('Space');
  await grip.press('ArrowDown');
  const moved = page.waitForResponse((r: any) => r.url().endsWith('/2026/order'));
  await grip.press('Enter');
  assert.equal((await moved).status(), 200);
  await page.locator('[data-inspect-id="' + handout.id + '"]').click();
  await panel.locator('[data-history] summary').first().click();
  await panel.locator('[data-version] summary').first().click();
  await panel.locator('[data-version] .fact').first().waitFor();
  assert.equal(await page.locator('[data-injected]').count(), 0);
  await panel.locator('[data-edit-row]').click();
  await page.locator('#row-dialog[open]').waitFor();
  await page.locator('[data-close-row]').click();
  await panel.locator('[data-close-inspector]').click();
  await page.locator('[data-module-href="/business/operations-schedule"]').click();
  await page.waitForURL('**/operations-schedule*');
  await page.locator('[data-module-href="/business/annual-plan"]').click();
  await page.waitForURL('**/annual-plan*');
  await page.locator('[data-open-new]').click();
  await page.locator('[data-field=pickS]').selectOption('interview');
  await page.locator('[data-field=pickK]').selectOption('n');
  await page.locator('[data-act=chooseNext]').click();
  await page.locator('[data-field=type]').selectOption({ index: 1 });
  await page.locator('[data-field=name]').fill('浏览器新建规划');
  await page.locator('[data-act=nextPeriod]').click();
  await page.locator('[data-act=save]').click();
  await page.locator('.rvName').filter({ hasText: '浏览器新建规划' }).waitFor();
  // 从上一年的右端进入同一条规划。改日期不能改所属年度或另建一行。
  const evidence = process.env.ANNUAL_PLAN_DIR;
  const shot = async (name: string) => {
    if (!evidence) return;
    await page.mouse.move(12, 15);
    await page.waitForTimeout(390);
    await page.screenshot({ path: evidence + '/' + name + '.png' });
  };
  await page.setViewportSize({ width: 1840, height: 1060 });
  await page.goto(route);
  const crossBar = page.locator('.rvMatrix .rvBar[data-id="' + crossing.id + '"]');
  await crossBar.waitFor();
  await page.locator('[data-act=subject][data-s=tmua]').click();
  await page.locator('[data-subject=tmua] button[data-act=expandAds]').click();
  assert.equal(await crossBar.locator('.tipR').count(), 1);
  await shot('right');
  await months.last().click();
  await panel.locator('.monthEntry').filter({ hasText: '一对一跨年推广' }).waitFor();
  assert.match(await panel.locator('h2').innerText(), /2027 年 1 月/);
  await panel.locator('[data-close-inspector]').click();
  await crossBar.click();
  await panel.locator('[data-block="0"]').waitFor();
  assert.match(await panel.innerText(), /2026\.12\.20\s*—\s*2027\.04\.15/);
  assert.match(await panel.innerText(), /共 117 天/);
  assert.doesNotMatch(await panel.innerText(), /按自然年/);
  await shot('detail');
  await panel.locator('[data-act=time][data-idx="0"]').click();
  const startInput = page.locator('.rvDatePair [data-field=a]');
  const endInput = page.locator('.rvDatePair [data-field=b]');
  const pickDay = (date: string) => page.locator('[data-act=day][data-v="' + date + '"]').click();
  const openMonth = (m: number) => page.locator('select[data-field=month]').first().selectOption(String(m));
  const expectDates = async (a: string, b: string, field = 'b') => {
    assert.deepEqual([await startInput.inputValue(), await endInput.inputValue()], [a, b]);
    assert.equal(await page.locator('.rvDatePair').getAttribute('data-picking'), field);
    assert.match(await page.locator('#rv-date-hint').innerText(), field === 'a' ? /选开始日期/ : /选结束日期/);
  };
  // 已有日期默认只改结束。改早、改晚、重复点击都保留前一年的开始日。
  await expectDates('2026-12-20', '2027-04-15');
  await openMonth(15);
  await pickDay('2027-04-30');
  await pickDay('2027-04-29');
  await pickDay('2027-04-30');
  await pickDay('2027-04-30');
  await expectDates('2026-12-20', '2027-04-30');
  assert.equal(await page.locator('[data-field=stop]').inputValue(), '2027-01-31');
  await openMonth(12);
  await startInput.click();
  await expectDates('2026-12-20', '2027-04-30', 'a');
  await pickDay('2026-12-21');
  await expectDates('2026-12-21', '2027-04-30');
  await pickDay('2026-12-19');
  await expectDates('2026-12-21', '2027-04-30');
  assert.match(await page.locator('[data-rverror]').innerText(), /结束日期不能早于开始日期/);
  await startInput.focus();
  await endInput.click();
  await expectDates('2026-12-21', '2027-04-30');
  await page.locator('[data-act=clearDate]').click();
  await expectDates('', '', 'a');
  await shot('date-blank');
  const selectedDays = page.locator('.calDays .edge, .calDays .middle');
  const quickDates = page.locator('.rvDatePair .approxValue');
  for (let i = 0; i < 5; i++) {
    const option = page.locator('[data-act=quick][data-v="12:' + i + '"]');
    await option.click();
    assert.equal(await option.getAttribute('aria-pressed'), 'true');
    assert.equal(await selectedDays.count(), 0);
    await expectDates('', '');
    await page.locator('[data-act=clearDate]').click();
  }
  await page.locator('[data-act=quick][data-v="12:3"]').click();
  assert.deepEqual(await quickDates.allTextContents(), ['2026 年 12 月下旬', '可选结束时间']);
  for (let n = 0; n < 3; n++) await page.getByRole('button', { name: '下一月', exact: true }).click();
  await pickDay('2027-04-30');
  await pickDay('2027-04-30');
  await expectDates('', '2027-04-30');
  assert.deepEqual(await quickDates.allTextContents(), ['2026 年 12 月下旬', '2027 年 4 月 30 日']);
  assert.equal(await selectedDays.count(), 1);
  assert.equal(await selectedDays.getAttribute('data-v'), '2027-04-30');
  assert.doesNotMatch(await page.locator('.rvDateSummary').innerText(), /共 \d+ 天/);
  await shot('date-april');
  await page.locator('[data-act=clearDate]').click();
  await startInput.fill('2026-12-21');
  await expectDates('2026-12-21', '2026-12-21');
  await openMonth(15);
  await pickDay('2027-04-30');
  await expectDates('2026-12-21', '2027-04-30');
  await endInput.fill('2027-04-26');
  await expectDates('2026-12-21', '2027-04-26');
  await openMonth(12);
  await startInput.focus();
  await page.locator('[data-act=quick][data-v="12:3"]').press('Enter');
  await page.locator('[data-act=quick][data-v="13:1"]').click();
  await expectDates('', '');
  assert.deepEqual(await quickDates.allTextContents(), ['2026 年 12 月下旬', '2027 年 1 月上旬']);
  assert.equal(await selectedDays.count(), 0);
  await startInput.click();
  await pickDay('2026-12-21');
  await pickDay('2027-01-10');
  assert.match(await page.locator('.rvDateSummary').innerText(), /共 21 天/);
  assert.equal(await selectedDays.count(), 21);
  await page.locator('[data-field=mode]').selectOption('full');
  await shot('calendar');
  const savedCross = page.waitForResponse(
    (res: any) => res.url().endsWith('/' + crossing.id) && res.request().method() === 'PATCH',
  );
  await page.locator('[data-act=saveTime]').click();
  assert.equal((await savedCross).status(), 200);
  await page.waitForURL('**/annual-plan?year=2026&row=' + crossing.id);
  await panel.locator('[data-block="0"]').waitFor();
  const [updatedCross] = await db.select().from(plans).where(eq(plans.id, crossing.id));
  assert.equal(updatedCross.year, 2027);
  assert.equal(updatedCross.currentVersionNumber, 1);
  const long = await request(
    '/api/operations-annual-plans',
    'POST',
    {
      ...row('TMUA 备考攻略', [], 'non-promotional-handout'),
      year: 2027,
      promotionKind: 'n',
      blocks: [{ ...block(1, 24, ''), timing: { a: '2026-11-15', b: '2028-02-29', mode: 'na', stop: '' } }],
    },
    cookie,
    201,
  );
  await page.goto(route.replace('2026', '2027'));
  await page.locator('[data-act=subject][data-s=tmua]').click();
  await page.locator('[data-subject=tmua] button[data-act=expandAds]').click();
  await crossBar.waitFor();
  assert.equal(await crossBar.locator('.tipR,.tipL').count(), 0);
  assert.match(await crossBar.getAttribute('title'), /2026\.12\.21.*2027\.01\.10/);
  const longBar = page.locator('.rvMatrix .rvBar[data-id="' + long.id + '"]');
  assert.equal(await longBar.locator('.tipL, .tipR').count(), 2);
  await shot('cross');
  await months.first().click();
  assert.match(await panel.locator('h2').innerText(), /2026 年 12 月/);
  assert.equal(await panel.locator('.monthEntry').filter({ hasText: '一对一跨年推广' }).count(), 1);
  await shot('month');
  await panel.locator('[data-close-inspector]').click();
  await page.locator('[data-subject=tmua] [data-branch=n] button[data-act=phase]').click();
  await page.locator('dialog[open] .floatBar').waitFor();
  await shot('focus');
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await longBar.click();
  await panel.locator('[data-block="0"]').waitFor();
  assert.match(await panel.innerText(), /2026\.11\.15.*2028\.02\.29/);
  assert.doesNotMatch(await panel.innerText(), /按自然年/);
  await shot('both-detail');
  await request('/api/operations-annual-plans/year/2027/copy', 'POST', { targetYear: 2030 }, cookie, 201);
  const [copy] = await db
    .select()
    .from(plans)
    .where(and(eq(plans.year, 2030), eq(plans.rowName, 'TMUA 备考攻略')));
  const [intervalCopy] = await db.select().from(blocks).where(eq(blocks.planId, copy.id));
  assert.equal(intervalCopy.timing?.a, '2029-11-15');
  assert.equal(intervalCopy.timing?.b, '2031-02-28');
  console.log('通过：跨年两侧月份、连续时间条、日期编辑及原年度归属。');
  // 同一行年初和年末各推广一次。在下一年的表里查看、改期、排序都不能动到年初的安排。
  const oldPromotion = (name: string, year: number, items: ReturnType<typeof block>[]) =>
    request(
      '/api/operations-annual-plans',
      'POST',
      { ...row(name, items, 'small-class-or-tutoring'), year },
      cookie,
      201,
    );
  const paid = (start: number, end: number, note: string) =>
    block(start, end, note, [{ startSlot: start, endSlot: end }]);
  const prior = await oldPromotion('TMUA 一对一', 2034, [
    paid(1, 8, '年初原计划'),
    paid(23, 24, '每月 2 篇'),
  ]);
  const earlier = await oldPromotion('TMUA 大班', 2034, [paid(22, 24, '含十一月')]);
  const current = await oldPromotion('TMUA 小班', 2035, [paid(4, 6, '当年推广')]);
  const oldView = route.replace('2026', '2034'),
    newView = route.replace('2026', '2035');
  const openView = async (url: string) => {
    await page.goto(url);
    await page.locator('[data-act=subject][data-s=tmua]').click();
    await page.locator('[data-order-handle]').first().waitFor();
  };
  const visibleIds = () =>
    page
      .locator('.rvMatrix [data-row-id]')
      .evaluateAll((nodes: HTMLElement[]) => nodes.map((el) => el.dataset.rowId));
  const annualRow = (id: string) => page.locator('.rvMatrix [data-row-id="' + id + '"]');
  await openView(oldView);
  const originalIds = await visibleIds();
  await openView(newView);
  const firstOrder = await visibleIds();
  assert.equal(firstOrder[0], current.id);
  assert.equal(firstOrder.length, 3);
  assert.equal(await page.locator('.rvMatrix .sourceYear,.rvMatrix .rvName small').count(), 0);
  await annualRow(earlier.id).locator('.rvName').click();
  await panel.locator('[data-block]').waitFor();
  assert.match(await panel.innerText(), /2034\.11\.16.*2034\.12\.31/);
  await panel.locator('[data-close-inspector]').click();
  await annualRow(prior.id).locator('.rvBar').click();
  await panel.locator('[data-block="1"]').waitFor();
  assert.equal(await panel.locator('[data-block]').count(), 1);
  assert.doesNotMatch(await panel.innerText(), /年初原计划|原半月|调整顺序|2034\.01\.01|硬推广/);
  assert.match(await panel.innerText(), /2034\.12\.01.*2034\.12\.31/);
  assert.equal(await panel.locator('[data-act=bind]').innerText(), '选择产品');
  await panel.locator('[data-edit-row]').click();
  await page.locator('dialog[open] [data-act=editblock][data-idx="1"]').waitFor();
  assert.equal(await page.locator('dialog[open] [data-act=editblock]').count(), 1);
  await page.locator('[data-close-row]').click();
  await panel.getByRole('button', { name: '修改时间' }).click();
  assert.equal(await page.locator('input[data-field=a]').inputValue(), '2034-12-01');
  await startInput.click();
  await page.locator('[data-act=day][data-v="2034-12-05"]').click();
  await page.locator('[data-act=day][data-v="2034-12-31"]').click();
  const change = page.waitForResponse(
    (res: any) => res.url().endsWith('/' + prior.id) && res.request().method() === 'PATCH',
  );
  await page.locator('[data-act=saveTime]').click();
  assert.equal((await change).status(), 200);
  await page.waitForURL(newView + '&row=' + prior.id);
  await panel
    .getByText(/2034\.12\.05/)
    .first()
    .waitFor();
  await panel.locator('[data-block="1"]').waitFor();
  const periods = await db.select().from(blocks).where(eq(blocks.planId, prior.id)).orderBy(blocks.sortOrder);
  assert.equal(periods.length, 2);
  assert.deepEqual(
    [periods[0].startSlot, periods[0].endSlot, periods[0].note, periods[0].timing],
    [1, 8, '年初原计划', null],
  );
  assert.equal(periods[1].timing?.a, '2034-12-05');
  await openView(newView);
  const origin = annualRow(firstOrder[1]).locator('[data-order-handle]');
  const target = annualRow(current.id).locator('[data-order-handle]');
  const left = await origin.boundingBox(),
    top = await target.boundingBox();
  await page.mouse.move(left.x + 7, left.y + 8);
  await page.mouse.down();
  await page.mouse.move(top.x + 7, top.y + 6, { steps: 12 });
  const reordered = page.waitForResponse((r: any) => r.url().endsWith('/2035/order'), { timeout: 7000 });
  await page.mouse.up();
  assert.equal((await reordered).status(), 200);
  await page.locator('[data-order-message]').filter({ hasText: '顺序已保存' }).waitFor();
  const expected = [firstOrder[1], current.id, firstOrder[2]];
  await openView(newView);
  assert.deepEqual(await visibleIds(), expected);
  await openView(oldView);
  assert.deepEqual(await visibleIds(), originalIds);
  const cfgPath = '/api/business-settings/content-config';
  const cfg = await (await fetch(baseURL + cfgPath, { headers: { Cookie: cookie } })).json();
  const subject = cfg.configurations.find((c: any) => c.subjectId === 'tmua');
  assert.equal(subject.config.annualPositions, undefined);
  await request(
    cfgPath,
    'PATCH',
    { subjectId: 'tmua', expectedRevision: subject.revision, config: subject.config },
    cookie,
    200,
  );
  await openView(newView);
  assert.deepEqual(await visibleIds(), expected);
  const previous = annualRow(firstOrder[1]).locator('[data-order-handle]');
  await previous.press('Space');
  await previous.press('ArrowDown');
  const keyboardMove = page.waitForResponse((r: any) => r.url().endsWith('/2035/order'), { timeout: 7000 });
  await previous.press('Enter');
  assert.equal((await keyboardMove).status(), 200);
  await page.locator('[data-order-message]').filter({ hasText: '顺序已保存' }).waitFor();
  await openView(newView);
  assert.deepEqual(await visibleIds(), firstOrder);
  await openView(oldView);
  assert.deepEqual(await visibleIds(), originalIds);
  console.log('通过：只展示本表涉及的完整推广，改期不影响年初，鼠标和键盘独立排序，保存分类后保留顺序。');
  await page.setViewportSize({ width: 1440, height: 900 });
  const toBin = async (id: string, solo = false, deleting = false) => {
    const grip = annualRow(id).locator('[data-order-handle]');
    await grip.scrollIntoViewIfNeeded();
    assert(await grip.isEnabled());
    const pos = await grip.boundingBox();
    await page.mouse.move(pos.x + 9, pos.y + 9);
    await page.mouse.down();
    if (!solo) await page.mouse.move(pos.x + 9, pos.y + 68, { steps: 8 });
    const drop = deleting ? '.trash-square' : '[data-pause-drop]';
    const bin = page.locator('[data-annual-trash] ' + drop);
    await bin.waitFor({ timeout: 1800 });
    const box = await bin.boundingBox();
    assert.ok(box.width >= 50);
    if (solo) {
      await page.mouse.move(box.x - 138, box.y - 118, { steps: 6 });
      if (evidence) await page.screenshot({ path: evidence + '/solo-move.png' });
    }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
    await page.locator(drop + '[data-hover=true]').waitFor({ timeout: 1600 });
  };
  const undoButton = page.locator('[data-annual-undo] button');
  const findPlan = async (id: string) => (await db.select().from(plans).where(eq(plans.id, id)))[0];
  const trashShot = async (name: string) => {
    if (evidence) {
      await page.waitForTimeout(185);
      await page.screenshot({ path: evidence + '/' + name + '.png' });
    }
  };
  await openView(newView);
  const firstId = firstOrder[0],
    secondId = firstOrder[1];
  await toBin(secondId);
  assert.match(await page.locator('[data-trash-hint]').innerText(), /暂停/);
  await trashShot('cross-year-trash');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.deepEqual(await visibleIds(), firstOrder);
  assert((await findPlan(secondId)).isActive);
  assert.equal(await page.locator('[data-annual-trash]').isVisible(), false);
  await toBin(secondId);
  await page.mouse.up();
  await respondToBusinessConfirm(page, true);
  await undoButton.waitFor();
  assert.equal((await findPlan(secondId)).isActive, false);
  assert.deepEqual(await visibleIds(), [firstId, firstOrder[2]]);
  await undoButton.click();
  await annualRow(secondId).waitFor();
  assert.deepEqual(await visibleIds(), firstOrder);
  await toBin(firstId);
  await page.mouse.up();
  await undoButton.waitFor();
  assert.equal((await findPlan(firstId)).isActive, false);
  assert.deepEqual(await visibleIds(), firstOrder.slice(1));
  assert.doesNotMatch(await page.locator('.rvSummary').innerText(), /44 天/);
  await trashShot('undo');
  await undoButton.click();
  await annualRow(firstId).waitFor();
  assert.deepEqual(await visibleIds(), firstOrder);
  // 不刷新就继续排序，保证撤销后的顺序和并发检查都可用。
  const recovered = annualRow(firstId).locator('[data-order-handle]');
  await recovered.press('Space');
  await recovered.press('ArrowDown');
  const reorder = page.waitForResponse((r: any) => r.url().endsWith('/2035/order'), { timeout: 6000 });
  await recovered.press('Enter');
  assert.equal((await reorder).status(), 200);
  await page.locator('[data-order-message]').filter({ hasText: '顺序已保存' }).waitFor();
  await openView(newView);
  assert.deepEqual(await visibleIds(), [secondId, firstId, firstOrder[2]]);
  const solo = await oldPromotion('TMUA 单独推广', 2037, [paid(4, 6, '原安排')]);
  const soloURL = route.replace('2026', '2037');
  await openView(soloURL);
  assert.deepEqual(await visibleIds(), [solo.id]);
  await toBin(solo.id, true);
  await trashShot('single-trash');
  await page.mouse.up();
  await undoButton.waitFor();
  assert.deepEqual(await visibleIds(), []);
  await undoButton.click();
  await annualRow(solo.id).waitFor();
  assert((await findPlan(solo.id)).isActive);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const singleGrip = annualRow(solo.id).locator('[data-order-handle]');
  await page.route(
    '**/operations-annual-plans/' + solo.id + '?boardYear=2037',
    (route: any) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ message: '保存失败，稍后重试' }),
      }),
    { times: 1 },
  );
  await singleGrip.press('p');
  await page.locator('.rvToast.on').filter({ hasText: '保存失败' }).waitFor({ timeout: 4000 });
  assert((await findPlan(solo.id)).isActive);
  await singleGrip.press('p');
  await undoButton.waitFor();
  assert(await undoButton.evaluate((b: HTMLButtonElement) => document.activeElement === b));
  await undoButton.waitFor({ state: 'detached', timeout: 6800 });
  await page.reload();
  await page.locator('[data-act=inactive]').click();
  await annualRow(solo.id).locator('.rvName').click();
  await panel.locator('[data-act=deletePlan]').waitFor();
  await trashShot('paused');
  await panel.getByRole('button', { name: '重新启用' }).click();
  await page.waitForURL(soloURL);
  await page.getByText('没有已停用的规划').waitFor();
  await page.getByRole('button', {name:'返回使用中'}).click();
  await annualRow(solo.id).locator('.rvName').waitFor();
  assert((await findPlan(solo.id)).isActive);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await request(
    '/api/operations-annual-plans/' + solo.id,
    'DELETE',
    { expectedVersionNumber: 0 },
    employeeCookie,
    403,
  );
  await request(
    '/api/operations-annual-plans/' + solo.id,
    'DELETE',
    { expectedVersionNumber: 0 },
    cookie,
    409,
  );
  await singleGrip.press('Delete');
  await respondToBusinessConfirm(page, false);
  assert((await findPlan(solo.id)).isActive);
  await toBin(solo.id, true, true);
  await trashShot('delete');
  await page.mouse.up();
  const deleted = page.waitForResponse(
    (r: any) => r.request().method() === 'DELETE' && r.url().endsWith(solo.id),
  );
  await page.locator('[data-business-confirm][open]').waitFor();
  await trashShot('confirmation');
  await respondToBusinessConfirm(page, true);
  assert.equal((await deleted).status(), 200);
  await annualRow(solo.id).waitFor({ state: 'detached' });
  assert.equal(await findPlan(solo.id), undefined);
  assert.equal((await db.select().from(versions).where(eq(versions.planId, solo.id))).length, 0);
  await oldPromotion('TMUA 单独推广', 2037, [paid(5, 6, '同名重建')]);
  const lastYear = await oldPromotion('TMUA 寒假班', 2040, [paid(23, 24, '去年十二月')]);
  const thisYear = await oldPromotion('TMUA 寒假班', 2041, [paid(1, 8, '本年一至四月')]);
  await openView(route.replace('2026', '2041'));
  assert.deepEqual(await visibleIds(), [thisYear.id]);
  const united = annualRow(thisYear.id);
  assert.equal(await united.locator('[data-idx]').count(), 2);
  await trashShot('combined');
  await united.locator('[data-idx][data-id="' + lastYear.id + '"]').click();
  await panel.locator('.yearChoice').waitFor();
  assert.match(await panel.innerText(), /去年十二月/);
  await panel.getByRole('button', { name: '2041 年安排' }).click();
  assert.match(await panel.innerText(), /本年一至四月/);
  await trashShot('owners');
  await panel.locator('[data-close-inspector]').click();
  await toBin(thisYear.id, true, true);
  await page.mouse.up();
  const choice = page.locator('.ownerOption').filter({ hasText: '2040 年规划' });
  await choice.waitFor();
  await trashShot('choose-year');
  await choice.click();
  const removed = page.waitForResponse(
    (r: any) => r.request().method() === 'DELETE' && r.url().endsWith(lastYear.id),
  );
  await respondToBusinessConfirm(page, true);
  assert.equal((await removed).status(), 200);
  await united.locator('[data-idx][data-id="'+lastYear.id+'"]').waitFor({state:'detached'});
  await page.waitForLoadState('networkidle');
  assert((await findPlan(thisYear.id)).isActive);
  assert.equal(await findPlan(lastYear.id), undefined);
  await db
    .insert(bookings)
    .values({
      title: '提前占位',
      publishOn: '2041-01-01',
      annualPlanId: thisYear.id,
      subjectId: 'tmua',
      categoryId: 'small-class-or-tutoring',
      history: [],
    });
  await request(
    '/api/operations-annual-plans',
    'POST',
    {
      ...row('TMUA 寒假班', [], 'small-class-or-tutoring'),
      year: 2040,
      promotionKind: 'h',
      blocks: [
        { ...paid(24, 24, '跨年冲突'), timing: { a: '2040-12-20', b: '2041-03-10', mode: 'full', stop: '' } },
      ],
    },
    cookie,
    409,
  );
  await request('/api/operations-annual-plans/' + thisYear.id, 'DELETE', { expectedVersionNumber: 0 }, cookie, 200);
  assert.equal(await findPlan(thisYear.id), undefined);
  const [retained] = await db.select().from(bookings).where(eq(bookings.title,'提前占位'));
  assert.equal(retained.annualPlanId,null);
  assert.equal(retained.history.at(-1)?.annualPlanId,thisYear.id);
  assert.equal(retained.history.at(-1)?.deletedPlanName,'TMUA 寒假班');
  const classA = await oldPromotion('按班推广', 2043, [paid(23, 24, 'A班')]);
  const otherClass = await oldPromotion('按班推广', 2044, [paid(1, 5, 'B班')]);
  const product = { id: crypto.randomUUID(), revision: 1, year: 2043, name: 'TMUA 小班', classes: ['A班'] };
  await db
    .update(plans)
    .set({ productTargets: [product], promotionKind: 'h' })
    .where(eq(plans.id, classA.id));
  await db
    .update(plans)
    .set({ productTargets: [{ ...product, classes: ['B班'] }], promotionKind: 'h' })
    .where(eq(plans.id, otherClass.id));
  await openView(route.replace('2026', '2044'));
  assert.equal((await visibleIds()).length, 2);
  assert.match(await annualRow(classA.id).innerText(), /A班/);
  assert.match(await annualRow(otherClass.id).innerText(), /B班/);
  await trashShot('classes');
  await page.locator('[data-copy-year]').click();
  await page.locator('[data-act=saveCopy]').waitFor();
  await trashShot('copy');
  await page.locator('[data-act=saveCopy]').click();
  await page.locator('.rvToast.on').filter({hasText:'2045'}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('year'),'2044');
  await page.locator('.rvMatrix [data-row-id]').first().waitFor();
  await page.waitForLoadState('networkidle');
  const cloned = await db.select().from(plans).where(eq(plans.year, 2045));
  assert.equal(cloned.length, 1);
  assert.deepEqual(cloned[0].productTargets?.[0].classes, ['B班']);
  console.log('通过：暂停、撤销、重新启用、单行删除、取消、权限、旧版本保护、合并行按日期选择和删除。');
  // 详情里的删除只修改一个时间段，保留其他年份、备注、SOP 和规划行。
  const periodPlan = await request(
    '/api/operations-annual-plans',
    'POST',
    {
      ...row('TMUA 成功案例', [block(1, 2, '一月'), block(19, 24, '四季度')]),
      year: 2048,
      note: '保留整行备注',
    },
    cookie,
    201,
  );
  const periodView = route.replace('2026', '2048');
  await openView(periodView);
  await annualRow(periodPlan.id).locator('.rvName').click();
  const deleteDate = panel.locator('[data-act=deletePeriod]');
  const periodCards = panel.locator('[data-block]');
  await deleteDate.first().waitFor();
  assert.equal(await deleteDate.count(), 2);
  assert.equal(await panel.locator('.periodActions [data-act=time]').count(), 2);
  await shot('delete-period');
  await deleteDate.first().click();
  const confirmation = page.locator('[data-business-confirm][open]');
  await confirmation.waitFor();
  assert.match(await confirmation.innerText(), /2048\.01\.01.*2048\.01\.31/);
  await shot('delete-period-confirm');
  await respondToBusinessConfirm(page);
  assert.equal(await periodCards.count(), 2);
  const deleteAndWait = async (id: string) => {
    const patch = page.waitForResponse(
      (res: any) => res.url().endsWith('/' + id) && res.request().method() === 'PATCH',
    );
    const before = await page.evaluate(() => [performance.timeOrigin,window.scrollY]);
    const removed = await deleteDate.first().elementHandle();
    await deleteDate.first().press('Enter');
    await respondToBusinessConfirm(page, true);
    assert.equal((await patch).status(), 200);
    await removed.waitForElementState('hidden');
    assert.deepEqual(await page.evaluate(() => [performance.timeOrigin,window.scrollY]),before);
    assert.equal(await page.locator('[data-act=subject][data-s=tmua]').getAttribute('aria-pressed'), 'true');
  };
  await deleteAndWait(periodPlan.id);
  await panel.getByText('四季度', { exact: true }).waitFor();
  assert.equal(await periodCards.count(), 1);
  await shot('delete-period-kept');
  assert.equal((await findPlan(periodPlan.id)).note, '保留整行备注');
  assert.match(await panel.locator('#dsop').textContent(), /验收 SOP/);
  await deleteAndWait(periodPlan.id);
  await panel.getByText('还没有安排时间').waitFor();
  assert.equal(await deleteDate.count(), 0);
  await shot('delete-period-empty');
  assert.equal((await findPlan(periodPlan.id)).currentVersionNumber, 2);
  assert.equal((await db.select().from(blocks).where(eq(blocks.planId, periodPlan.id))).length, 0);
  await openView(newView);
  await annualRow(prior.id).locator('.rvBar').click();
  await panel.locator('[data-block="1"]').waitFor();
  await deleteAndWait(prior.id);
  const hiddenDates = await db.select().from(blocks).where(eq(blocks.planId, prior.id));
  assert.deepEqual(hiddenDates.map((item) => item.note), ['年初原计划']);
  console.log('通过：单段删除、取消、键盘确认、保留其他时间段和最后的空行、跨年只删可见安排。');
  await context.close();
  for (const width of [390, 320]) {
    const mobile = await browser.newContext({
      viewport: { width, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await mobile.addCookies(
      cookie.split('; ').map((pair) => ({
        name: pair.slice(0, pair.indexOf('=')),
        value: pair.slice(pair.indexOf('=') + 1),
        url: baseURL,
      })),
    );
    const phone = await mobile.newPage();
    await phone.goto(route);
    await phone.locator('.rvName').first().click();
    await phone.locator('[data-inspector].is-open').waitFor();
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await phone.locator('[data-close-inspector]').click();
    await phone.locator('[data-open-new]').click();
    await phone.locator('#row-dialog[open]').waitFor();
    assert.ok((await phone.locator('#row-dialog').boundingBox()).width <= width);
    await phone.locator('[data-close-row]').click();
    await phone.locator('[data-copy-year]').click();
    await phone.locator('[data-field=target]').waitFor();
    await mobile.close();
  }
  const reader = await browser.newContext();
  await reader.addCookies(
    employeeCookie.split('; ').map((pair) => ({
      name: pair.slice(0, pair.indexOf('=')),
      value: pair.slice(pair.indexOf('=') + 1),
      url: baseURL,
    })),
  );
  const readPage = await reader.newPage();
  await readPage.goto(route);
  await readPage.locator('.rvName').first().click();
  assert.equal(await readPage.locator('[data-edit-row]').isVisible(), true, '沿用当前全员直接编辑规则');
  await reader.close();
  assert.deepEqual(errors, []);
  console.log('通过：精确日期、月清单去重、分层展开、版本详情、切页新建和窄屏入口。');
} catch (error) {
  console.error(fixture.logs().slice(-1600));
  throw error;
} finally {
  await browser?.close();
  await fixture.stop();
}
