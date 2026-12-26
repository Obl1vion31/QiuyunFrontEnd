import { writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { admin, startFixture } from './auth.fixture';
import { businessFetch } from './business-request.helper';
import { respondToBusinessConfirm } from './business-confirm.helper';
import { discussionFromDraft } from '../src/db/meeting-discussion-values';
import { prepareMonthlyArrangement } from './monthly-arrangement.fixture';
import { annualGroups, bookingSources } from '../src/db/schedule-bookings';
import { withBookings } from '../src/db/booking-plan';
import {
  operationsAnnualPlan as plans,
  operationsAnnualPlanBlock as blocks,
  operationsMonthlyPlan as monthly,
  operationsReviewMeetingVersion as versions,
  operationsReviewMeeting as meetings,
  operationsScheduleBooking as bookings,
} from '../src/db/schema';
import { chromium } from './playwright.mjs';

const dir = process.env.ANNUAL_PLAN_DIR;
assert.ok(dir);
const clockFile = resolve(dir, 'annual-clock.txt');
await writeFile(clockFile, '2026-12-25T10:00:00+08:00');
const fixture = await startFixture({ entry: process.env.ANNUAL_PLAN_ENTRY, clockFile });
const { baseURL, db } = fixture;
let browser: any;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  const context = await browser.newContext({
    viewport: { width: 1520, height: 880 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  const login = await context.request.post(baseURL + '/api/auth/sign-in/username', {
    headers: { Origin: baseURL },
    data: admin,
  });
  assert.ok(login.ok());
  const cookie = (await context.cookies()).map((item: any) => item.name + '=' + item.value).join('; ');
  const page = await context.newPage(),
    errors: string[] = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e: Error) => errors.push(e.message));
  const api = '/api/operations-annual-plans';
  async function call(path: string, body: any, method = 'POST') {
    const response = await businessFetch(baseURL + path, {
      method,
      headers: { Cookie: cookie, Origin: baseURL, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.ok(response.ok, JSON.stringify(result));
    return result;
  }
  const subjectId = 'tmua',
    categoryId = 'small-class-or-tutoring',
    month = '2026-12';
  const template = {
    year: 2026,
    sectionKey: 'subject:tmua',
    sectionLabel: 'TMUA 细致规划',
    subjectId,
    categoryId,
    rowName: 'TMUA 小班课和一对一',
    note: null,
    isActive: true,
    sortOrder: 0,
    links: [],
    blocks: [
      { startSlot: 23, endSlot: 24, note: '', promotionRanges: [{ startSlot: 23, endSlot: 24 }], sortOrder: 0 },
    ],
  };
  const { id } = await call(api, template);
  const url = baseURL + '/business/annual-plan?year=2026';
  const shot = async (name: string) => {
    if (!dir) return;
    await page.mouse.move(5, 5);
    await page.waitForTimeout(420);
    await page.screenshot({ path: dir + '/' + name + '.png' });
  };
  const row = page.locator('[data-row-id="' + id + '"]'),
    panel = page.locator('[data-inspector]'),
    filter = page.locator('[data-act=subject][data-s=tmua]');
  await page.goto(url.replace('2026', '2027'));
  await filter.click();
  await row.locator('.rvName').click();
  const origin = await page.evaluate(() => performance.timeOrigin);
  const stable = async () => {
    assert.equal(await page.evaluate(() => performance.timeOrigin), origin);
    assert.equal(await filter.getAttribute('aria-pressed'), 'true');
    assert.equal(new URL(page.url()).searchParams.get('year'), '2027');
  };
  await shot('00-old');
  await panel.locator('[data-act=time]:not([data-idx])').click();
  await page.locator('select[data-field=month]').first().selectOption('10');
  await page.locator('[data-act=quick][data-v="10:2"]').click();
  await page.locator('select[data-field=month]').first().selectOption('11');
  await page.locator('[data-act=quick][data-v="12:2"]').click();
  const mode = page.locator('[data-field=mode]');
  const pending = '投放方式待定';
  assert.equal(await mode.locator('option:checked').innerText(), pending);
  assert.deepEqual(await mode.locator('option').allTextContents(), [pending, '全程付费', '先付费后看自然流']);
  assert.deepEqual(await page.locator('.rvDatePair .approxValue').allTextContents(), ['2027 年 10 月中旬', '2027 年 12 月中旬']);
  assert.equal(await page.locator('.calDays .edge, .calDays .middle').count(), 0);
  await shot('00-pick');
  await page.locator('[data-act=saveTime]').click();
  await panel.locator('[data-block="1"]').waitFor();
  await stable();
  assert.ok((await panel.locator('[data-block="1"]').innerText()).includes(pending));
  await page.locator('.rvLegend').getByText(pending, { exact: true }).waitFor();
  await shot('01-dates');
  // 模拟成功保存后的读取失败。用户只能重新读取，不能重复写入。
  await page.route('**/business/annual-plan?year=2027', (r: any) => r.fulfill({ status: 503, body: 'retry' }), {
    times: 1,
  });
  await panel.locator('[data-act=time][data-idx="1"]').click();
  assert.equal(await mode.locator('option:checked').innerText(), pending);
  await mode.selectOption('full');
  await page.locator('[data-field=caption]').fill('秋季招生');
  await page.locator('[data-act=saveTime]').click();
  const retry = page.getByRole('button', { name: '重新读取', exact: true });
  await retry.waitFor();
  await shot('01-retry');
  await retry.click();
  await panel.getByText('秋季招生', { exact: true }).waitFor();
  await stable();
  assert.equal((await db.select().from(plans).where(eq(plans.id, id)))[0].currentVersionNumber, 2);
  assert.equal(await page.locator('.rvLegend .unknownMark').count(), 0);
  await shot('01-recovered');
  await panel.locator('[data-close-inspector]').click();
  await shot('01-timeline');
  await row.locator('.rvName').click();
  await page.reload();
  await panel.locator('[data-block="1"]').waitFor();
  const periods = await db.select().from(blocks).where(eq(blocks.planId, id)).orderBy(blocks.sortOrder);
  assert.equal(periods.length, 2);
  assert.equal(periods[0].startSlot, 23);
  assert.equal(periods[1].timing?.a, '2027-10-11');
  assert.equal(periods[1].timing?.b, '2027-12-20');
  const savedPeriod = await panel.locator('[data-block="1"]').innerText();
  assert.match(savedPeriod, /2027 年 10 月中旬 — 12 月中旬/);
  assert.doesNotMatch(savedPeriod, /共 \d+ 天|10 月 11 日|12 月 20 日|10\.11|12\.20/);
  await call(api + '/year/2027/copy', { targetYear: 2028 });
  const [copy] = await db.select().from(plans).where(eq(plans.year, 2028));
  const cloned = await db.select().from(blocks).where(eq(blocks.planId, copy.id));
  assert.deepEqual(
    cloned.map((t) => t.timing?.a),
    ['2028-10-11'],
  );
  console.log('通过：从旧规划添加 2027 年 10 月中旬至 12 月中旬，同页保存，刷新与复制。');
  await page.goto(url.replace('2026', '2028') + '&row=' + copy.id);
  await panel.locator('[data-block]').waitFor();
  await shot('01-copy');
  // 删除单个时间段和整行分别在当月测试。月会与占位均在删除前建立。
  await call(
    api + '/' + id,
    {
      ...template,
      expectedVersionNumber: 2,
      blocks: [
        { startSlot: 21, endSlot: 22, note: '', promotionRanges: [{ startSlot: 21, endSlot: 22 }], sortOrder: 0 },
        { ...template.blocks[0], sortOrder: 1 },
      ],
    },
    'PATCH',
  );
  await page.goto(url);
  await filter.click();
  await row.locator('.rvName').click();
  const period = panel.locator('[data-act=deletePeriod]');
  assert.equal(await period.count(), 2);
  const initial = await page.evaluate(() => performance.timeOrigin);
  await shot('08-before');
  await period.first().click();
  await page.locator('[data-business-confirm][open]').waitFor();
  await shot('08-confirm');
  await respondToBusinessConfirm(page, true);
  await panel.locator('[data-block="1"]').waitFor({ state: 'detached' });
  assert.equal(await period.count(), 1);
  assert.equal(await page.evaluate(() => performance.timeOrigin), initial);
  await shot('08-kept');
  const zero = await call(api, {
    ...template,
    year: 2026,
    categoryId: 'promotional-handout',
    rowName: 'TMUA 推广讲义帖',
    promotionKind: 's',
    blocks: [
      { startSlot: 23, endSlot: 24, note: '', promotionRanges: [{ startSlot: 23, endSlot: 24 }], sortOrder: 0 },
    ],
  });
  // 复现被月会记为 0 篇、没有占位、规划已经暂停的面试课喜报。
  const celebration = await call(api, {
    ...template,
    subjectId: 'interview',
    sectionKey: 'subject:interview',
    sectionLabel: '面试课 细致规划',
    rowName: '面试课 喜报 [帖集]',
    categoryId: 'score-release-celebration',
    promotionKind: 'n',
    blocks: [{ ...template.blocks[0], promotionRanges: [] }],
  });
  const booking = {
    id: crypto.randomUUID(),
    title: 'TMUA 小班招生',
    publishOn: '2026-12-28',
    subjectId,
    categoryId,
    annualPlanId: id,
    action: 'save',
    revision: -1,
    operationType: 'promotion_only',
  };
  await call('/api/schedule-bookings', booking);
  const groups = (await annualGroups(db as any, month)).map((g) => ({ ...g, quantity: 0 }));
  const sources = await bookingSources(db as any, month);
  const draft = withBookings(
    { id: crypto.randomUUID(), expectedRevision: 0, content: { items: [], groups }, additions: [] },
    sources,
  );
  const { meetingId, planId } = await prepareMonthlyArrangement(db as any, baseURL, cookie, {
    content: draft.content,
    month,
    stage: 'pre',
  });
  const monthlyData = () => db.select().from(monthly).where(eq(monthly.id, planId));
  const frozen = () => db.select().from(versions).where(eq(versions.meetingId, meetingId));
  const original = await monthlyData(),
    before = await frozen();
  const meeting = baseURL + '/business/meeting-review?meeting=' + meetingId;
  const editor = page.locator('[data-monthly-plan-editor]');
  const calendar = baseURL + '/business/operations-schedule?month=' + month + '&display=calendar';
  const item = page.locator('.booking-item[data-open-booking="' + booking.id + '"]');
  const chip = editor.locator('[data-plan-project="' + id + '"] [data-popover-trigger]');
  await page.goto(meeting + '&material=frozen');
  await chip.waitFor();
  await editor.scrollIntoViewIfNeeded();
  await shot('04-before');
  await page.goto(calendar);
  await item.evaluate((el: HTMLElement) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await shot('06-before');
  await item.click();
  await page.locator('#booking-annual').waitFor();
  await shot('06-before-detail');
  await page.goto(url);
  await filter.click();
  await row.locator('[data-order-handle]').press('p');
  await page.locator('[data-annual-undo] button').waitFor();
  await page.locator('[data-act=inactive]').click();
  await row.locator('.rvName').click();
  await shot('02-paused');
  await panel.locator('[data-act=deletePlan]').click();
  await page.locator('[data-business-confirm][open]').waitFor();
  await shot('02-confirm');
  const documentStart = await page.evaluate(() => performance.timeOrigin);
  await respondToBusinessConfirm(page, true);
  await page.getByText('没有已停用的规划').waitFor();
  assert.equal(await page.evaluate(() => performance.timeOrigin), documentStart);
  assert.equal(await filter.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('[data-act=inactive]').innerText(), '返回使用中');
  await shot('03-stay');
  await page.locator('[data-act=inactive]').click();
  await page.locator('[data-row-id="' + zero.id + '"] .rvName').click();
  await panel.locator('[data-act=deletePlan]').click();
  await page.locator('[data-business-confirm][open]').waitFor();
  await shot('03-active-confirm');
  await respondToBusinessConfirm(page, true);
  await page.locator('[data-row-id="' + zero.id + '"]').waitFor({ state: 'detached' });
  await shot('03-active-stay');
  assert.deepEqual(await monthlyData(), original);
  assert.deepEqual(await frozen(), before);
  const [kept] = await db.select().from(bookings).where(eq(bookings.id, booking.id));
  assert.equal(kept.annualPlanId, null);
  assert.equal(kept.history.length, 2);
  assert.equal(kept.history[1].deletedPlanName, template.rowName);
  assert.equal(kept.publishOn, booking.publishOn);
  assert.equal(kept.cancelledAt, null);
  const replacement = await call(api, {
    ...template,
    year: 2026,
    blocks: [
      { startSlot: 23, endSlot: 24, note: '', promotionRanges: [{ startSlot: 23, endSlot: 24 }], sortOrder: 0 },
    ],
  });
  const [continued] = await bookingSources(db as any, month);
  assert.equal(continued.group.id, id);
  assert.notEqual(continued.group.id, replacement.id);
  assert.equal(continued.ambiguous, false);
  assert.equal(withBookings(draft, [continued]).content.items.length, 1);
  console.log('通过：删除已停用规划和数量为零的规划，保留占位和月会原件，同名重建不串联。');

  await page.goto(meeting + '&material=frozen');
  await editor.getByText('原规划已删除', { exact: true }).first().waitFor();
  await editor.locator('[data-plan-project="' + id + '"] .monthly-chip-name .annual-source-deleted').waitFor();
  await editor.scrollIntoViewIfNeeded();
  assert.equal(await editor.getByText('TMUA 推广讲义帖', { exact: true }).count(), 0);
  await shot('04-month');
  await chip.click();
  await page.locator('[data-popover-panel]:visible').getByText(template.rowName, { exact: true }).waitFor();
  await shot('04-detail');
  await page.goto(meeting);
  await page.getByRole('radio', { name: '编辑模式', exact: true }).check();
  await editor.locator('[data-source-group="' + id + '"] .monthly-chip-name .annual-source-deleted').waitFor();
  assert.equal(await editor.locator('[data-source-group="' + zero.id + '"]').count(), 0);
  await editor.scrollIntoViewIfNeeded();
  await shot('05-edit');
  await page.goto(calendar);
  await item.getByText('原规划已删除').waitFor();
  await item.evaluate((el: HTMLElement) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await shot('06-calendar');
  await item.click();
  await page.locator('#booking-annual').waitFor();
  assert.equal(await page.locator('#booking-annual').inputValue(), '');
  assert.match(await page.locator('#booking-annual option:checked').innerText(), /原规划已删除/);
  await shot('06-booking');
  const [current] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  await call(
    '/api/meeting-reviews/' + meetingId,
    {
      action: 'finalize_version_draft',
      stage: 'post',
      sourceVersionId: before[0].id,
      discussion: discussionFromDraft(current.draftSnapshot as any),
      expectedUpdatedAt: current.updatedAt.toISOString(),
    },
    'PATCH',
  );
  await page.goto(calendar);
  const assigned = page.locator('.monthly-calendar-group[data-open-booking="' + booking.id + '"]');
  await assigned.getByText('原规划已删除').waitFor();
  await assigned.scrollIntoViewIfNeeded();
  await shot('06-pool');
  const confirmed = await monthlyData();
  const originalCelebration = confirmed[0].content.groups.find((g) => g.annualPlanId === celebration.id);
  assert.equal(originalCelebration?.quantity, 0);
  assert.equal(
    confirmed[0].content.items.some((i) => i.groupId === originalCelebration?.id),
    false,
  );
  const interview = page.locator('[data-act=subject][data-s=interview]');
  const celebrationRow = page.locator('[data-row-id="' + celebration.id + '"]');
  await page.goto(meeting + '&material=frozen');
  await chip.waitFor();
  await editor.scrollIntoViewIfNeeded();
  await shot('09-before');
  await page.goto(url);
  await interview.click();
  await celebrationRow.locator('[data-order-handle]').press('p');
  await page.locator('[data-annual-undo] button').waitFor();
  await page.locator('[data-act=inactive]').click();
  await celebrationRow.locator('.rvName').click();
  await shot('09-inactive');
  const deletionOrigin = await page.evaluate(() => performance.timeOrigin);
  await panel.locator('[data-act=deletePlan]').click();
  await page.locator('[data-business-confirm][open]').waitFor();
  await shot('09-delete');
  await respondToBusinessConfirm(page, true);
  await page.getByText('没有已停用的规划').waitFor();
  assert.equal(await page.evaluate(() => performance.timeOrigin), deletionOrigin);
  assert.equal(await interview.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('[data-act=inactive]').innerText(), '返回使用中');
  await shot('09-still');
  await page.goto(meeting + '&material=frozen');
  await chip.waitFor();
  await editor.scrollIntoViewIfNeeded();
  assert.equal(await editor.getByText('面试课 喜报 [帖集]', { exact: true }).count(), 0);
  assert.deepEqual(await monthlyData(), confirmed);
  await shot('09-record');
  // 实际拉到长列表中部操作，既不能导航也不能把筛选、滚动和相邻行丢掉。
  const paused = await db
    .insert(plans)
    .values(
      Array.from({ length: 30 }, (_, i) => ({
        year: 2026,
        sectionKey: template.sectionKey,
        sectionLabel: template.sectionLabel,
        subjectId,
        categoryId,
        rowName: 'TMUA 分组 ' + (i + 1),
        sortOrder: 100 + i,
        promotionKind: 'h' as const,
        isActive: false,
      })),
    )
    .returning();
  await page.goto(url);
  await filter.click();
  await page.locator('[data-act=inactive]').click();
  const middle = page.locator('[data-row-id="' + paused[16].id + '"]');
  await middle.evaluate((el: HTMLElement) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const position = () =>
    page.evaluate(() => [
      performance.timeOrigin,
      window.scrollY,
      document.querySelector('.business-console-content')!.scrollTop,
    ]);
  const initialPosition = await position();
  assert.ok(initialPosition[1] + initialPosition[2] > 0);
  await shot('07-middle');
  await middle.locator('.rvName').click();
  await panel.locator('[data-act=deletePlan]').click();
  await respondToBusinessConfirm(page, true);
  await middle.waitFor({ state: 'detached' });
  await panel.waitFor({ state: 'hidden' });
  assert.deepEqual(await position(), initialPosition);
  assert.equal(await page.locator('.rvMatrix [data-row-id]').count(), 29);
  assert.equal(await filter.getAttribute('aria-pressed'), 'true');
  await shot('07-after');
  // 跨年非推广每次只保存一条。短日期在旁边也能点到对应的安排。
  const yearly = (year: number) => ({
    ...template,
    year,
    subjectId: 'step',
    sectionKey: 'subject:step',
    sectionLabel: 'STEP 细致规划',
    categoryId: 'success-story',
    rowName: 'STEP 成功案例',
    promotionKind: 'n',
    blocks: [
      {
        startSlot: 19,
        endSlot: 24,
        note: '每月发一篇',
        promotionRanges: [],
        sortOrder: 0,
        timing: { a: year + '-10-01', b: year + 1 + '-01-31', mode: 'na', stop: '' },
      },
    ],
  });
  const first = await call(api, yearly(2026));
  const second = await call(api, yearly(2027));
  const short = await call(api, {
    ...template,
    year: 2027,
    categoryId: 'exam-information',
    rowName: 'TMUA 考试信息',
    promotionKind: 'n',
    blocks: [
      {
        startSlot: 11,
        endSlot: 11,
        note: '',
        promotionRanges: [],
        sortOrder: 0,
        timing: { a: '2027-06-01', b: '2027-06-10', guess: '6 月 1 日 至 6月上旬', mode: 'na', stop: '' },
      },
      {
        startSlot: 24,
        endSlot: 24,
        note: '',
        promotionRanges: [],
        sortOrder: 1,
        timing: { a: '2028-01-31', b: '2028-01-31', mode: 'na', stop: '' },
      },
    ],
  });
  await page.goto(url.replace('2026', '2027'));
  const cases = page.locator('[data-row-id="' + second.id + '"]');
  await cases.waitFor();
  assert.equal(await cases.locator('.rvBar').count(), 2);
  for (const [id, label] of [
    [first.id, '2026.10.01 — 2027.01.31'],
    [second.id, '2027.10.01 — 2028.01.31'],
  ]) {
    await cases.locator('.rvBar[data-id="' + id + '"]').click();
    await panel.getByRole('heading', { name: label, exact: true }).waitFor();
    if (id === second.id) {
      await panel.locator('[data-act=time][data-idx="0"]').click();
      await page.locator('.rvDatePair [data-field=a]').fill('2027-01-20');
      await page.locator('[data-act=saveTime]').click();
      await page.getByText('「STEP 成功案例」已有 2026.10.01 — 2027.01.31 的安排，日期不能重复。').waitFor();
      await page.locator('[data-close-row]').click();
      await respondToBusinessConfirm(page, true);
    }
    await panel.locator('[data-close-inspector]').click();
  }
  const info = page.locator('[data-row-id="' + short.id + '"]');
  const beside = info.locator('.beside');
  for (const width of [2560, 1280]) {
    await page.setViewportSize({ width, height: 1050 });
    await beside.filter({ hasText: '6.1–6月上旬' }).waitFor();
    assert.deepEqual(await beside.allTextContents(), ['6.1–6月上旬', '1.31']);
    const [june, jan] = await info.locator('.rvBar').all();
    const [juneRect, janRect, right, left] = await Promise.all([
      june.boundingBox(),
      jan.boundingBox(),
      beside.first().boundingBox(),
      beside.last().boundingBox(),
    ]);
    assert.ok(right.x >= juneRect.x + juneRect.width - 1 && left.x + left.width <= janRect.x + 1);
    await info.scrollIntoViewIfNeeded();
    await info.screenshot({ path: dir + '/labels-' + width + '.png' });
  }
  await beside.first().hover();
  await page.locator('.barTip:visible').filter({ hasText: 'TMUA 考试信息' }).waitFor();
  await beside.first().click();
  await panel.getByRole('button', { name: '删除时间段 2027 年 6 月 1 日 — 2027 年 6 月上旬' }).waitFor();
  await panel.locator('[data-close-inspector]').click();
  await page.setViewportSize({ width: 4500, height: 1050 });
  await info.locator('.rvBar .shown').filter({ hasText: /6\.1\s*–\s*6月上旬/ }).waitFor();
  assert.deepEqual(await beside.allTextContents(), ['1.31']);
  assert.deepEqual(errors, []);
  console.log('通过：非推广跨年连续显示，短条日期能在两侧避让，宽度变化后收回条内。');
  console.log('通过：月会原版、编辑页面及排期日历都保留原规划名称和删除提示。');
} catch (e) {
  if (dir && browser) {
    const page = browser.contexts()[0]?.pages()[0];
    if (page) await page.screenshot({ path: dir + '/failure.png' });
  }
  console.error(fixture.logs().slice(-950));
  throw e;
} finally {
  await browser?.close();
  await fixture.stop();
  await unlink(clockFile);
}
