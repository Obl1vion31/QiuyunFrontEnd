import { businessFetch } from './business-request.helper';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { startPostgresFixture } from './postgres.fixture';
import { admin, employee } from './auth.fixture';
import { prepareMonthlyArrangement } from './monthly-arrangement.fixture';
import { bookingSources, checkBookings } from '../src/db/schedule-bookings';
import { withBookings } from '../src/db/booking-plan';
import { readMonthlyCalendar } from '../src/db/monthly-plan-links';
import * as s from '../src/db/schema';
import { eq } from 'drizzle-orm';

const f = await startPostgresFixture({ entry: process.env.SCHEDULING_REVIEW_ENTRY }),
  { db, baseURL } = f;
async function login(actor: typeof admin | typeof employee) {
  const res = await fetch(baseURL + '/api/auth/sign-in/username', {
    method: 'POST',
    headers: { Origin: baseURL, 'Content-Type': 'application/json' },
    body: JSON.stringify(actor),
  });
  assert(res.ok);
  return res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
}
async function post(cookie: string, url: string, data: object, form = false) {
  const body = new FormData();
  for (const [k, v] of Object.entries(data)) body.set(k, String(v));
  const res = await fetch(baseURL + '/api/' + url, {
    method: 'POST',
    headers: {
      Origin: baseURL,
      Cookie: cookie,
      Accept: 'application/json',
      ...(form ? {} : { 'Content-Type': 'application/json' }),
    },
    body: form ? body : JSON.stringify(data),
  });
  return { status: res.status, value: await res.json() };
}
try {
  const boss = await login(admin),
    staff = await login(employee);
  const month = '2026-12',
    subjectId = 'interview',
    categoryId = 'score-release-celebration',
    publishOn = month + '-27';
  const book = (data: object) => post(staff, 'schedule-bookings', data);
  const entry = {
    id: randomUUID(),
    title: '剑桥面试课喜报',
    publishOn,
    subjectId,
    categoryId,
    action: 'save',
    annualPlanId: null,
    revision: -1,
  };
  assert.equal((await book({ ...entry, operationType: 'other' })).status, 422);
  const simultaneous = await Promise.all([book(entry), book({ ...entry, id: randomUUID() })]);
  assert.deepEqual(simultaneous.map((r) => r.status).sort(), [200, 409], JSON.stringify(simultaneous));
  const [created] = await db.select().from(s.operationsScheduleBooking);
  const id = created.id;
  assert.equal(created.operationType, null); // 兼容旧版没有运营类型的占位
  assert.equal((await book({ ...entry, id: randomUUID(), operationType: 'promotion_only' })).status, 409);
  const rows = await bookingSources(db, month);
  assert.equal(rows[0].group.annualPlanId, null);
  const draft = withBookings(
    { id: randomUUID(), expectedRevision: 0, content: { groups: [], items: [] }, additions: [] },
    rows,
  );
  assert.equal(draft.content.items[0].week, 4);
  const [annual] = await db
    .insert(s.operationsAnnualPlan)
    .values({
      year: 2026,
      sectionKey: subjectId,
      sectionLabel: '面试课',
      subjectId,
      categoryId,
      rowName: '剑桥面试课喜报',
    })
    .returning();
  await db
    .insert(s.operationsAnnualPlanBlock)
    .values({ planId: annual.id, startMonth: 12, endMonth: 12, label: '测试' });
  assert.equal((await book({ ...entry, id, revision: 0, operationType: 'promotion_only', publishOn: month + '-09' })).status, 200);
  assert.equal((await book({ action: 'cancel', id, revision: 0 })).status, 409);
  await assert.rejects(checkBookings(db, month, draft, true), /占位有变化/);
  const moved = withBookings(draft, await bookingSources(db, month));
  assert.equal(moved.content.items.length, 1);
  assert.equal(moved.content.items[0].week, 2);
  assert.equal(moved.content.groups[0].id, annual.id);
  assert.equal((await book({ ...entry, id, revision: 1 })).status, 200);
  const current = withBookings(moved, await bookingSources(db, month)),
    group = current.content.groups[0];
  group.quantity = 3;
  for (const week of [1, 3])
    current.content.items.push({ id: randomUUID(), groupId: group.id, kind: 'new', scheduleId: null, week });
  const other = { ...entry, id: randomUUID(), title: '另一个约定', operationType: 'non_promotion_instant', publishOn: month + '-01' };
  assert.equal((await book(other)).status, 200);
  const two = withBookings(current, await bookingSources(db, month));
  assert.equal(two.content.items.length, 3);
  assert.equal(two.content.groups.length, 1);
  assert.equal(two.content.groups[0].quantity, 3);
  assert.deepEqual(new Set((await db.select().from(s.operationsScheduleBooking)).map(b=>b.operationType)),
    new Set(['promotion_only','non_promotion_instant']));
  assert.equal(two.content.items.filter((i) => i.booking).length, 2);
  assert.equal((await book({ action: 'cancel', id: other.id, revision: 0 })).status, 200);
  const released = withBookings(two, await bookingSources(db, month));
  assert.equal(released.content.items.filter((i) => !i.week).length, 1);
  const slot = current.content.items.find((i) => i.booking)!;
  const altered = structuredClone(current);
  altered.content.items[0].week = 2;
  await assert.rejects(checkBookings(db, month, altered, true), /占位有变化/);
  const form = {
    subjectId,
    categoryId,
    plannedPublishAt: publishOn + 'T09:00',
    contentName: entry.title,
    operationType: 'non_promotion_instant',
    promotionStatus: 'none',
    projectDocUrl: '',
  };
  const create = (extra: object) => post(staff, 'operations-content', { ...form, ...extra }, true);
  assert.equal((await create({})).status, 422);
  assert.equal((await db.select().from(s.operationsContentSchedule)).length, 0);
  const { planId } = await prepareMonthlyArrangement(db, baseURL, boss, { month, content: current.content });
  const [snapshot] = await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.id, planId));
  const remove = () => businessFetch(baseURL + '/api/operations-annual-plans/' + annual.id, {
    method: 'DELETE', headers: { Cookie: boss, Origin: baseURL, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedVersionNumber: annual.currentVersionNumber }),
  });
  assert.equal((await remove()).status, 200);
  assert.equal((await remove()).status, 404);
  const retained = await db.select().from(s.operationsScheduleBooking);
  for (const existing of retained) {
    assert.equal(existing.annualPlanId, null);
    assert.equal(existing.history.filter(item => item.action === 'annual_plan_deleted').length, 1);
  }
  assert.ok(retained.find(b => b.id === other.id)?.cancelledAt);
  assert.deepEqual((await db.select().from(s.operationsMonthlyPlan).where(eq(s.operationsMonthlyPlan.id, planId)))[0], snapshot);
  const calendar = await readMonthlyCalendar(db, month);
  assert.deepEqual(calendar?.deletedAnnualPlanIds,[annual.id]);
  assert(calendar);
  assert.equal(
    calendar.linkGroups.some((g) => g.itemIds.includes(slot.id)),
    false,
  );
  assert.equal((await create({})).status, 409);
  const source = {
    monthlyPlanId: planId,
    monthlyPlanItemId: slot.id,
    monthlyExpectedRevision: calendar.revision,
    monthlyRequestId: randomUUID(),
  };
  assert.equal((await create({ ...source, contentName: '挪用占位' })).status, 422);
  const convert = () => create({ ...source, bookingId: id, monthlyRequestId: randomUUID() });
  const both = await Promise.all([convert(), convert()]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409], JSON.stringify(both));
  assert.equal((await db.select().from(s.operationsContentSchedule)).length, 1);
  const [used] = await db
    .select()
    .from(s.operationsScheduleBooking)
    .where(eq(s.operationsScheduleBooking.id, id));
  assert(used.scheduleId);
  assert.equal(used.operationType, 'promotion_only');
  assert.equal((await db.select().from(s.operationsContent))[0].operationType, 'non_promotion_instant');
  const [assignment] = await db
    .select()
    .from(s.operationsMonthlyPlanAssignment)
    .where(eq(s.operationsMonthlyPlanAssignment.itemId, slot.id));
  assert.equal(assignment.scheduleId, used.scheduleId);
  assert.equal((await bookingSources(db, month)).length, 0);
  assert.equal((await book({ action: 'cancel', id, revision: used.revision })).status, 409);
  console.log('PASS 提前占位、跨类型共用名额、旧记录兼容、年度匹配、改周、取消、过期草稿、删除年度来源后保留名额、并发转排期');
} finally {
  await f.stop();
}
