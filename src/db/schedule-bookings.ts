import { annualProject } from './annual-project';
import { annualBlockInMonths } from './annual-plan-storage';
import {annualKind} from './content-config-values';
import { and, asc, eq, gte, isNull, lte, ne } from 'drizzle-orm';
import { z } from 'zod';
import { operationTypes } from './operation-types';
import type { Database } from './client';
import {
  operationsScheduleBooking as bookings,
  operationsMonthlyPlan as plans,
  operationsReviewMeeting as meetings,
  operationsAnnualPlan as annual,
  operationsAnnualPlanBlock as blocks,
} from './schema';
import { WorkflowError, StaleWriteError } from './schedule-workflow';
import { lockPromotionWorkflow } from './promotion-pauses';
import { readTaxonomy } from './taxonomy-store';
import { monthWeeks, weekOf, type PlanGroup } from './monthly-plan-types';
import type { BookingSource } from './booking-plan';
import type { MonthlyPlanDraft } from './monthly-plans';
import { adjacentMonth, type MonthlyChoice } from './monthly-plan-types';
import { blockDates, formatSlotRange, normalizeBlock } from './annual-plan-rules.mjs';

export const bookingInput = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('save'), reason:z.string().trim().max(800).optional(),
      id: z.uuid(),
      revision: z.number().int().min(-1),
      publishOn: z.iso.date(),
      title: z.string().trim().min(1).max(200),
      subjectId: z.string().min(1),
      categoryId: z.string().min(1),
      operationType: z.enum(operationTypes).optional(),
      annualPlanId: z.uuid().nullable(),
    })
    .strict(),
  z.object({ action: z.literal('cancel'), reason:z.string().trim().max(800).optional(), id: z.uuid(), revision: z.number().int().min(0) }).strict(),
]);

type Booking = typeof bookings.$inferSelect;
export function deletedBookingSource(booking: Booking) {
  if (booking.annualPlanId) return;
  const event = booking.history.findLast(item => item.annualPlanId !== null);
  if (event?.deletedPlanName && event.subjectId === booking.subjectId && event.categoryId === booking.categoryId)
    return event;
}

export async function detachAnnualBookings(
  tx: Parameters<Parameters<Database['transaction']>[0]>[0],
  plan: typeof annual.$inferSelect,
  actor: string,
) {
  const linked = await tx.select().from(bookings).where(eq(bookings.annualPlanId, plan.id)).for('update');
  const updatedAt = new Date();
  for (const row of linked) {
    const { title, publishOn, subjectId, categoryId, operationType, annualPlanId } = row;
    const event = {
      title, publishOn, subjectId, categoryId, operationType, annualPlanId,
      action: 'annual_plan_deleted', actor, at: updatedAt.toISOString(), deletedPlanName: plan.rowName,
    };
    await tx.update(bookings).set({
      // 名额和约定内容没有变化。已确认的月会仍须能按原提前排期版本补全排期。
      annualPlanId: null, history: [...row.history, event], updatedAt,
    }).where(eq(bookings.id, row.id));
  }
}

export async function annualGroups(db: Database, month: string): Promise<PlanGroup[]> {
  const rows = await db
    .select({ row: annual, block: blocks })
    .from(annual)
    .innerJoin(blocks, eq(blocks.planId, annual.id))
    .where(and(eq(annual.isActive, true), annualBlockInMonths(month)))
    .orderBy(asc(annual.sortOrder), asc(annual.id), asc(blocks.startMonth));
  return [...groupAnnualRows(rows,(await readTaxonomy(db)).subjectCategories,
    new Set((await activeBookings(db,month)).map(b=>b.annualPlanId))).values()];
}
type AnnualRow = {row:typeof annual.$inferSelect;block:typeof blocks.$inferSelect};
type SubjectTypes = Awaited<ReturnType<typeof readTaxonomy>>['subjectCategories'];
function groupAnnualRows(rows:AnnualRow[],types:SubjectTypes,booked:Set<string|null>) {
  const groups = new Map<string, PlanGroup>();
  // 同一项目可能由两年的安排分别覆盖月初和月末，月会只预填一次。优先保留提前排期已选的来源。

  for (const { row, block } of rows) {
    if (!row.subjectId || !row.categoryId) continue;
    const type=types.find(t=>t.id===row.categoryId&&t.subjectId===row.subjectId);
    const branch=row.promotionKind??(type?annualKind(type):undefined);
    const key=annualProject(row,branch??(row.countsTowardPromotion?'h':'n'));
    const group = groups.get(key) ?? {
      id: row.id,
      annualPlanId: row.id,
      branch,
      annualVersion: row.currentVersionNumber,
      name: row.rowName,
      subjectId: row.subjectId,
      categoryId: row.categoryId,
      note: [row.note,...(row.productTargets??[]).map(t=>[t.name,...t.classes].join(' · '))].filter(Boolean).join('；'),
      reason: '',
      quantity: null,
    };
    group.note = [
      group.note,
      [formatSlotRange(normalizeBlock(block)), block.label, block.note].filter(Boolean).join(' '),
    ]
      .filter(Boolean)
      .join('；');
    group.note=group.note.slice(0,4000);
    if(booked.has(row.id) && !booked.has(group.id)){
      group.id=row.id;
      group.annualPlanId=row.id;
      group.annualVersion=row.currentVersionNumber;
    }
    groups.set(key, group);
  }
  return groups;
}

// 根据实际起止日期选月份。沿用月会的项目认定，跨年同一项目不能重复加，班别不同可以分开选。
export async function monthlyChoices(db:Database,target:string):Promise<MonthlyChoice[]> {
  const rows=await db.select({row:annual,block:blocks}).from(annual)
    .innerJoin(blocks,eq(blocks.planId,annual.id)).where(eq(annual.isActive,true))
    .orderBy(asc(annual.sortOrder),asc(annual.id),asc(blocks.startMonth));
  const types=(await readTaxonomy(db)).subjectCategories;
  const byMonth=new Map<string,AnnualRow[]>();
  for(const pair of rows){
    const [start,end]=blockDates(normalizeBlock(pair.block),pair.row.year);
    for(let m=start.slice(0,7);m<=end.slice(0,7);m=adjacentMonth(m,1)){
      const list=byMonth.get(m)??[];
      list.push(pair);
      byMonth.set(m,list);
    }
  }
  const current=groupAnnualRows(byMonth.get(target)??[],types,new Set());
  const ids=new Map<string,Set<string>>();
  const choices=new Map<string,MonthlyChoice>();
  for(const [month,list] of byMonth){
    if(month===target)continue;
    for(const [key,group] of groupAnnualRows(list,types,new Set())){
      if(current.has(key))continue;
      const related=ids.get(key)??new Set<string>();
      related.add(group.id);
      ids.set(key,related);
      const slot=JSON.stringify([group.id,group.note]);
      const choice=choices.get(slot)??{group,months:[],relatedIds:[]};
      choice.months.push(month);
      choices.set(slot,choice);
    }
  }
  const byId=new Map<string,string[]>();
  for(const group of ids.values()){
    const all=[...group];
    for(const id of all)byId.set(id,all);
  }
  for(const c of choices.values())c.relatedIds=byId.get(c.group.id)!;
  return [...choices.values()];
}
export function activeBookings(db: Database, month: string) {
  return db
    .select()
    .from(bookings)
    .where(
      and(
        gte(bookings.publishOn, month + '-01'),
        lte(bookings.publishOn, monthWeeks(month).at(-1)!.through),
        isNull(bookings.cancelledAt),
        isNull(bookings.scheduleId),
      ),
    )
    .orderBy(asc(bookings.publishOn), asc(bookings.id));
}
export async function bookingSources(
  db: Database,
  month: string,
  groups?: PlanGroup[],
): Promise<BookingSource[]> {
  const active = await activeBookings(db, month);
  if (!active.length) return [];
  const options = groups ?? (await annualGroups(db, month));
  const { subjectCategories } = await readTaxonomy(db);
  // 已进入月会的提前排期留在原来的名额里。删除后重建同名项目也不自动改绑。
  const [source] = active.some(deletedBookingSource)
    ? await db.select({ content: plans.content, finalized: plans.firstFinalizedAt, draft: meetings.draftSnapshot })
        .from(plans).innerJoin(meetings, eq(plans.meetingId, meetings.id)).where(eq(plans.month, month))
    : [];
  const existing = source?.finalized ? source.content : source?.draft.monthlyPlan?.content;
  return active.map((booking) => {
    const { id, revision, publishOn, title, subjectId, categoryId, annualPlanId } = booking;
    const deleted = deletedBookingSource(booking);
    const original = deleted && existing?.groups.find(g => g.annualPlanId === deleted.annualPlanId &&
      existing.items.some(i => i.groupId === g.id && i.booking?.id === id));
    const matches = options.filter((g) => g.subjectId === subjectId && g.categoryId === categoryId);
    const chosen = deleted ? original : annualPlanId
      ? matches.find((g) => g.id === annualPlanId)
      : matches.length === 1
        ? matches[0]
        : null;
    const name =
      subjectCategories.find((c) => c.id === categoryId && c.subjectId === subjectId)?.name ?? categoryId;
    const group = chosen ?? {
      id: deleted ? 'booking:deleted:' + deleted.annualPlanId : 'booking:' + encodeURIComponent(subjectId) + ':' + encodeURIComponent(categoryId),
      name: deleted?.deletedPlanName ?? name,
      subjectId,
      categoryId,
      annualPlanId: null,
      annualVersion: null,
      quantity: null,
      note: deleted ? '' : '来自排期日历',
      reason: '提前排期',
    };
    return {
      id,
      revision,
      publishOn,
      title,
      group,
      ambiguous: !deleted && !chosen && (!!annualPlanId || matches.length > 1),
    };
  });
}
export async function checkBookings(
  db: Database,
  month: string,
  draft: MonthlyPlanDraft,
  finalizing: boolean,
) {
  const rows = await bookingSources(db, month);
  const items = draft.content.items.filter((i) => i.booking);
  if (
    items.length !== rows.length ||
    draft.additions.some((a) => a.content.items.some((i) => i.booking)) ||
    rows.some((row) => {
      const item = items.find((i) => i.booking?.id === row.id),
        group = draft.content.groups.find((g) => g.id === item?.groupId);
      return (
        !item?.booking ||
        item.booking.title !== row.title ||
        item.booking.revision !== row.revision ||
        item.booking.publishOn !== row.publishOn ||
        item.kind !== 'new' ||
        item.scheduleId ||
        item.week !== weekOf(row.publishOn) ||
        !group ||
        group.id !== row.group.id ||
        group.subjectId !== row.group.subjectId ||
        group.categoryId !== row.group.categoryId ||
        group.annualPlanId !== row.group.annualPlanId
      );
    })
  )
    throw new StaleWriteError('提前排期有变化，请更新月会材料，核对数量和分周后再保存。');
  const unresolved = rows.find((r) => r.ambiguous);
  if (finalizing && unresolved)
    throw new WorkflowError('请先在排期日历为「' + unresolved.title + '」选定对应的年度规划。', 422);
}
export async function saveBooking(db: Database, input: z.infer<typeof bookingInput>, actor: string) {
  await lockPromotionWorkflow(db);
  const [old] = await db.select().from(bookings).where(eq(bookings.id, input.id)).for('update');
  if ((old?.revision ?? -1) !== input.revision || old?.scheduleId || old?.cancelledAt)
    throw new StaleWriteError('提前排期已变化，请刷新后核对。');
  const changed=!!old&&(input.action==='cancel'||input.publishOn!==old.publishOn);
  if(changed&&!input.reason)throw new WorkflowError('请先写明调整原因。',422);
  const month = (input.action === 'save' ? input.publishOn : old!.publishOn).slice(0, 7);
  for (const key of new Set([month, old?.publishOn.slice(0, 7) ?? month])) {
    const [plan] = await db.select().from(plans).where(eq(plans.month, key)).for('update');
    if (
      key < '2026-11' ||
      plan?.arrangementStatus === 'confirmed' ||
      (plan?.firstFinalizedAt && input.action !== 'cancel')
    )
      throw new WorkflowError('该月已经确认预排期，请在日历中补全已排的帖子或直接新做帖。', 409);
  }
  const { title, publishOn, subjectId, categoryId, annualPlanId } = input.action === 'save' ? input : old!;
  // 旧页面或待审批的旧申请可能未带运营类型，不能清掉已保存的选择。
  const operationType = (input.action === 'save' ? input.operationType : undefined) ?? old?.operationType ?? null;
  const values = { title, publishOn, subjectId, categoryId, annualPlanId, operationType };
  if (input.action === 'save') {
    const { subjectCategories } = await readTaxonomy(db);
    if (!subjectCategories.some((c) => c.id === categoryId && c.subjectId === subjectId))
      throw new WorkflowError('请选择有效的学科和分类。', 422);
    const groups = (await annualGroups(db, month)).filter(
      (g) => g.subjectId === subjectId && g.categoryId === categoryId,
    );
    const detached = old && deletedBookingSource(old) && old.subjectId === subjectId && old.categoryId === categoryId;
    if ((annualPlanId && !groups.some((g) => g.id === annualPlanId)) || (!annualPlanId && !detached && groups.length > 1))
      throw new WorkflowError('请核对对应的年度规划。', 422);
    if (!annualPlanId && !detached && groups.length === 1) values.annualPlanId = groups[0].id;
    const [duplicate] = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.title, title),
          eq(bookings.publishOn, publishOn),
          eq(bookings.subjectId, subjectId),
          eq(bookings.categoryId, categoryId),
          isNull(bookings.cancelledAt),
          ne(bookings.id, input.id),
        ),
      );
    if (duplicate) throw new WorkflowError('当天已有同名同分类的提前排期，请打开原记录。', 409);
  }
  const updatedAt = new Date(),
    history = [
      ...(old?.history ?? []),
      { ...values, ...(changed?{reason:input.reason}:{}), actor, action: input.action, at: updatedAt.toISOString() },
    ];
  if (old)
    await db
      .update(bookings)
      .set({
        ...values,
        history,
        updatedAt,
        revision: old.revision + 1,
        cancelledAt: input.action === 'cancel' ? updatedAt : null,
      })
      .where(eq(bookings.id, input.id));
  else await db.insert(bookings).values({ ...values, history, id: input.id });
}
