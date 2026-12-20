/** 从可新建的月份直接排本月或在未来月份占位，核对未开放月份的直接入口。 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startPostgresFixture } from './postgres.fixture';
import { admin, employee } from './auth.fixture';
import { prepareMonthlyArrangement } from './monthly-arrangement.fixture';
import { respondToBusinessConfirm } from './business-confirm.helper';
import * as s from '../src/db/schema';
import { bookingSources } from '../src/db/schedule-bookings';
import { withBookings } from '../src/db/booking-plan';
import { chromium } from './playwright.mjs';

const f = await startPostgresFixture({ entry: process.env.SCHEDULING_REVIEW_ENTRY });
const { db, baseURL } = f;
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const errors: string[] = [];
const staff = await browser.newContext({
  viewport: { width: 1440, height: 960 },
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
});
const boss = await browser.newContext();
let page: any;
async function login(context: any, user: typeof admin | typeof employee) {
  const res = await context.request.post(baseURL + '/api/auth/sign-in/username', {
    headers: { Origin: baseURL },
    data: user,
  });
  assert(res.ok());
  return (await context.cookies()).map((c: any) => c.name + '=' + c.value).join('; ');
}
const calendar = (month: string) =>
  baseURL + '/business/operations-schedule?month=' + month + '&display=calendar';
const el = (selector: string) => page.locator(selector);
async function open() {
  page = await staff.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (err: Error) => errors.push(err.message));
  await page.goto(calendar('2026-12'));
  await el('[data-open-new]').waitFor();
  await el('[data-open-new]').click();
  await el('#schedule-form').waitFor();
  assert(await el('[name=createMode][value=current]').isChecked());
  assert(await el('[data-create-options]').isVisible());
}
const future = '[name=createMode][value=booking]';
async function fillBooking(title: string, date: string, category: string) {
  await el(future).click();
  await el('#booking-form').waitFor();
  assert(!(await el('#schedule-form').isVisible()));
  await el('#booking-name').fill(title);
  await el('#booking-day').fill(date);
  await el('#booking-subject').selectOption('interview');
  await el('#booking-category').selectOption(category);
  await page.waitForFunction(
    () => !(document.querySelector('#booking-form [type=submit]') as HTMLButtonElement)?.disabled,
  );
}
async function saveBooking(date: string) {
  const month = date.slice(0, 7);
  await el('#booking-form [type=submit]').click();
  await page.waitForURL((url: URL) => url.searchParams.get('month') === month);
  await el('[data-calendar-day="' + date + '"] .booking-item').waitFor();
  assert(!(await el('[data-open-new]').isVisible()));
  assert(await el('.primary-action[data-book-day]').isVisible());
  const plan = withBookings(
    { id: randomUUID(), expectedRevision: 0, content: { groups: [], items: [] }, additions: [] },
    await bookingSources(db, month),
  );
  assert.equal(plan.content.items.length, 1);
  assert.equal(plan.content.items[0].week, 4);
}
try {
  const cookie = await login(boss, admin);
  await login(staff, employee);
  const { planId } = await prepareMonthlyArrangement(db, baseURL, cookie, { month: '2026-12' });
  const [annual] = await db
    .insert(s.operationsAnnualPlan)
    .values({
      year: 2027,
      sectionKey: 'interview',
      sectionLabel: '面试课',
      rowName: '剑桥面试课喜报',
      subjectId: 'interview',
      categoryId: 'score-release-celebration',
    })
    .returning();
  await db
    .insert(s.operationsAnnualPlanBlock)
    .values({ planId: annual.id, startMonth: 1, endMonth: 1, label: '录取通知' });
  await open();
  await el('#contentName').fill('12 月面试课备考提醒');
  await el('#subjectId').selectOption('interview');
  await el('#categoryId').selectOption('non-promotional-handout');
  await el('#plannedPublishDate').fill('2026-12-25');
  await el('#plannedPublishTime').fill('18:00');
  await el('#schedule-form [type=submit]').click();
  await el('#schedule-panel[data-view=detail]').waitFor();
  await page.keyboard.press('Escape');
  await el('#schedule-panel').waitFor({ state: 'hidden' });
  await el('[data-calendar-day="2026-12-25"] [data-inspect-id]').waitFor();
  await page.close();
  const endpoint = baseURL + '/api/monthly-plans/' + planId + '/arrangement';
  const current = await (await boss.request.get(endpoint)).json();
  const sealed = await boss.request.post(endpoint, {
    headers: { Origin: baseURL },
    data: {
      action: 'confirm',
      fingerprint: current.fingerprint,
      requestId: randomUUID(),
      reason: '按本月实际安排确认',
    },
  });
  assert(sealed.ok(), (await sealed.text()).slice(0, 180));
  await open();
  assert(await el('[data-arrangement-stage=confirmed]').isVisible());
  await fillBooking('剑桥面试课喜报', '2027-01-27', 'score-release-celebration');
  assert.equal(await el('#booking-annual').inputValue(), annual.id);
  assert.equal(await el('#booking-type').inputValue(), 'non_promotion_standard');
  await el('#booking-type').selectOption('non_promotion_instant');
  await saveBooking('2027-01-27');
  const january = el('[data-calendar-day="2027-01-27"] .booking-item');
  assert.match(await january.innerText(), /提前占位.*非推广即时/);
  await january.click();
  assert.equal(await el('#booking-type').inputValue(), 'non_promotion_instant');
  await page.keyboard.press('Escape');
  await el('#booking-dialog').waitFor({ state: 'hidden' });
  await page.close();
  await open();
  await fillBooking('4 月面试课报名提醒', '2027-04-23', 'interview-course');
  assert.equal(await el('#booking-type').inputValue(), 'promotion_only');
  await saveBooking('2027-04-23');
  await page.close();
  assert.equal((await db.select().from(s.operationsContentSchedule)).length, 1);
  assert.equal((await db.select().from(s.operationsScheduleBooking)).length, 2);
  await open();
  await el('#contentName').fill('切换时保留');
  await el('[name=createMode][value=current]').focus();
  await page.keyboard.press('ArrowRight');
  await el('#booking-form').waitFor();
  assert.equal(await el('#booking-name').inputValue(), '切换时保留');
  await el('#booking-day').fill('2026-12-27');
  assert(await el('#booking-form [type=submit]').isDisabled());
  await el('#booking-day').fill('2027-04-19');
  await el('#booking-subject').selectOption('interview');
  await el('#booking-category').selectOption('interview-course');
  await el('#booking-type').selectOption('promotion_then_continuous');
  await el('#booking-category').selectOption('score-release-celebration');
  assert.equal(await el('#booking-type').inputValue(), 'promotion_then_continuous');
  await el('#booking-category').selectOption('interview-course');
  await el('[name=createMode][value=current]').click();
  assert.equal(await el('#operation-type').inputValue(), 'promotion_then_continuous');
  await el('#operation-type').selectOption('non_promotion_standard');
  assert.equal(await el('#categoryId').inputValue(), 'interview-course');
  await el(future).click();
  assert.equal(await el('#booking-day').inputValue(), '2027-04-19');
  assert.equal(await el('#booking-type').inputValue(), 'non_promotion_standard');
  await page.keyboard.press('Escape');
  await respondToBusinessConfirm(page, false);
  assert(await el('#booking-form').isVisible());
  await page.keyboard.press('Escape');
  await respondToBusinessConfirm(page, true);
  await el('#schedule-panel').waitFor({ state: 'hidden' });
  await el('[data-calendar-new="2026-12-24"]').click();
  await el('#schedule-form').waitFor();
  assert(!(await el('[data-create-options]').isVisible()));
  assert.equal(await el('#plannedPublishDate').inputValue(), '2026-12-24');
  await page.goto(calendar('2027-01'));
  await el('[data-book-day="2027-01-17"]').click();
  await el('#booking-dialog').waitFor();
  assert.equal(await el('#booking-day').inputValue(), '2027-01-17');
  await page.keyboard.press('Escape');
  await el('#booking-dialog').waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  console.log('PASS 本月新做帖、封存后跨月占位、月会扣减、键盘切换、未保存保护、按日直达');
} finally {
  await browser.close();
  await f.stop();
}
