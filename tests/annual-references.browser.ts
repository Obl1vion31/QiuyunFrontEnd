import { writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { admin, startFixture } from './auth.fixture';
import { businessFetch } from './business-request.helper';
import { respondToBusinessConfirm } from './business-confirm.helper';
import { prepareMonthlyArrangement } from './monthly-arrangement.fixture';
import { annualGroups, bookingSources } from '../src/db/schedule-bookings';
import { withBookings } from '../src/db/booking-plan';
import {
  operationsAnnualPlan as plans,
  operationsAnnualPlanBlock as blocks,
  operationsMonthlyPlan as monthly,
  operationsReviewMeetingVersion as versions,
  operationsScheduleBooking as bookings,
} from '../src/db/schema';
import { chromium } from './playwright.mjs';

const dir = process.env.ANNUAL_PLAN_DIR;
assert.ok(dir);
const clockFile = resolve(dir, 'annual-clock.txt');
await writeFile(clockFile, '2027-10-05T10:00:00+08:00');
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
    month = '2027-10';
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
  const url = baseURL + '/business/annual-plan?year=2027';
  const shot = async (name: string) => {
    if (!dir) return;
    await page.mouse.move(5, 5);
    await page.waitForTimeout(420);
    await page.screenshot({ path: dir + '/' + name + '.png' });
  };
  const row = page.locator('[data-row-id="' + id + '"]'),
    panel = page.locator('[data-inspector]'),
    filter = page.locator('[data-act=subject][data-s=tmua]');
  await page.goto(url);
  await filter.click();
  await row.locator('.rvName').click();
  const origin = await page.evaluate(() => performance.timeOrigin);
  const stable = async () => {
    assert.equal(await page.evaluate(() => performance.timeOrigin), origin);
    assert.equal(await filter.getAttribute('aria-pressed'), 'true');
    assert.equal(new URL(page.url()).searchParams.get('year'), '2027');
  };
  await panel.locator('[data-act=time]:not([data-idx])').click();
  await page.locator('select[data-field=month]').first().selectOption('10');
  await page.locator('[data-act=quick][data-v="10:2"]').click();
  await page.locator('select[data-field=month]').first().selectOption('11');
  await page.locator('[data-act=quick][data-v="12:2"]').click();
  await page.locator('[data-field=mode]').selectOption('full');
  assert.equal(await page.locator('.rvDatePair [data-field=a]').inputValue(), '2027-10-11');
  assert.equal(await page.locator('.rvDatePair [data-field=b]').inputValue(), '2027-12-20');
  await page.locator('[data-act=saveTime]').click();
  await panel.locator('[data-block="1"]').waitFor();
  await stable();
  await shot('01-dates');
  // 模拟成功保存后的读取失败。用户只能重新读取，不能重复写入。
  await page.route('**/business/annual-plan?year=2027', (r: any) => r.fulfill({ status: 503, body: 'retry' }), {
    times: 1,
  });
  await panel.locator('[data-act=time][data-idx="1"]').click();
  await page.locator('[data-field=caption]').fill('秋季招生');
  await page.locator('[data-act=saveTime]').click();
  await page.getByRole('button', { name: '重新读取', exact: true }).click();
  await panel.getByText('秋季招生', { exact: true }).waitFor();
  await stable();
  assert.equal((await db.select().from(plans).where(eq(plans.id, id)))[0].currentVersionNumber, 2);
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
  await call(api + '/year/2027/copy', { targetYear: 2028 });
  const [copy] = await db.select().from(plans).where(eq(plans.year, 2028));
  const cloned = await db.select().from(blocks).where(eq(blocks.planId, copy.id));
  assert.deepEqual(
    cloned.map((t) => t.timing?.a),
    ['2028-10-11'],
  );
  console.log('通过：从旧规划添加 2027 年 10 月中旬至 12 月中旬，同页保存，刷新与复制。');
  const zero = await call(api, {
    ...template,
    year: 2027,
    categoryId: 'promotional-handout',
    rowName: 'TMUA 推广讲义帖',
    promotionKind: 's',
    blocks: [
      { startSlot: 19, endSlot: 20, note: '', promotionRanges: [{ startSlot: 19, endSlot: 20 }], sortOrder: 0 },
    ],
  });
  const booking = {
    id: crypto.randomUUID(),
    title: 'TMUA 小班招生',
    publishOn: '2027-10-15',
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
  await page.goto(url);
  await filter.click();
  await row.locator('[data-order-handle]').press('p');
  await respondToBusinessConfirm(page, true);
  await page.locator('[data-annual-undo] button').waitFor();
  await page.locator('[data-act=inactive]').click();
  await row.locator('.rvName').click();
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
  await call(api + '/' + zero.id, { expectedVersionNumber: 0 }, 'DELETE');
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
    year: 2027,
    blocks: [
      { startSlot: 19, endSlot: 20, note: '', promotionRanges: [{ startSlot: 19, endSlot: 20 }], sortOrder: 0 },
    ],
  });
  const [continued] = await bookingSources(db as any, month);
  assert.equal(continued.group.id, id);
  assert.notEqual(continued.group.id, replacement.id);
  assert.equal(continued.ambiguous, false);
  assert.equal(withBookings(draft, [continued]).content.items.length, 1);
  console.log('通过：删除已停用规划和数量为零的规划，保留占位和月会原件，同名重建不串联。');
  const meeting = baseURL + '/business/meeting-review?meeting=' + meetingId;
  const editor = page.locator('[data-monthly-plan-editor]');
  await page.goto(meeting + '&material=frozen');
  await editor.getByText('原规划已删除', { exact: true }).first().waitFor();
  await editor.locator('[data-plan-project="' + id + '"] .monthly-chip-name .annual-source-deleted').waitFor();
  await editor.scrollIntoViewIfNeeded();
  await shot('04-month');
  await page.goto(meeting);
  await page.getByRole('radio', { name: '编辑模式', exact: true }).check();
  await editor.locator('[data-source-group="' + id + '"] .monthly-chip-name .annual-source-deleted').waitFor();
  await editor
    .locator('[data-source-group="' + zero.id + '"] .monthly-chip-name .annual-source-deleted')
    .waitFor();
  await editor.scrollIntoViewIfNeeded();
  await shot('05-edit');
  await page.goto(baseURL + '/business/operations-schedule?month=' + month + '&display=calendar');
  const item = page.locator('.booking-item[data-open-booking="' + booking.id + '"]');
  await item.getByText('原规划已删除').waitFor();
  await item.click();
  await page.locator('#booking-annual').waitFor();
  assert.equal(await page.locator('#booking-annual').inputValue(), '');
  assert.match(await page.locator('#booking-annual option:checked').innerText(), /原规划已删除/);
  await shot('06-booking');
  // 实际拉到长列表中部操作，既不能导航也不能把筛选、滚动和相邻行丢掉。
  const paused = await db
    .insert(plans)
    .values(
      Array.from({ length: 30 }, (_, i) => ({
        year: 2027,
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
  await middle.locator('.rvName').click();
  await panel.locator('[data-act=deletePlan]').click();
  await respondToBusinessConfirm(page, true);
  await middle.waitFor({ state: 'detached' });
  await panel.waitFor({ state: 'hidden' });
  assert.deepEqual(await position(), initialPosition);
  assert.equal(await page.locator('.rvMatrix [data-row-id]').count(), 29);
  assert.equal(await filter.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(errors, []);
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
