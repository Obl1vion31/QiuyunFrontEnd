import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from './client';
import {
  operationsScheduleBooking as bookings,
  operationsAnnualPlanBlock as blocks,
  operationsAnnualPlan as plans,
  operationsSubject as subjects,
} from './schema';
import { blockDates, normalizeBlock } from './annual-plan-rules.mjs';
import { lockPromotionWorkflow } from './promotion-pauses';
import { lockAnnualPlanWrites } from './annual-plan-storage';
import { WorkflowError } from './schedule-workflow';
import { saveBooking } from './schedule-bookings';
import { configuredOperationType, operationTypes } from './operation-types';
import { readTaxonomy } from './taxonomy-store';
const uuid = z.uuid(),
  date = z.iso.date();
const rev = z.number().int().min(0);
const event = z.object({
  action: z.literal('event'),
  id: uuid.optional(),
  revision: rev.optional(),
  subject: z.string(),
  cycle: z.number().int().min(2000).max(9999),
  title: z.string().trim().min(1).max(80),
  starts: date.nullable(),
  ends: date.nullable(),
  estimated: z.boolean(),
  source: z.union([z.url({ protocol: /^https?$/ }), z.literal('')]),
  note: z.string().trim().max(1500),
});
export const input = z.discriminatedUnion('action', [
  event,
  z.object({ action: z.literal('match'), blockId: uuid, eventIds: z.array(uuid).refine(ids=>new Set(ids).size===ids.length), prior: z.array(uuid) }),
  z.object({ action: z.literal('remove'), id: uuid, revision: rev }),
  z.object({
    action: z.literal('link'),
    id: uuid,
    revision: rev,
    blockIds: z.array(uuid).max(250),
    prior: z.array(uuid),
  }),
  z.object({
    action: z.literal('book'),
    blockId: uuid,
    entries: z
      .array(
        z.object({
          id: uuid,
          publishOn: date,
          title: z.string().trim().min(1).max(200),
          operationType: z.enum(operationTypes).optional(),
        }),
      )
      .min(1)
      .max(100),
  }),
]);
function fail(message: string): never {
  throw new WorkflowError(message, 422);
}
type ExamInfo = {
  id: string;
  subject: string;
  cycle: number;
  title: string;
  starts: string | null;
  ends: string | null;
  estimated: boolean;
  source: string;
  note: string;
  revision: number;
};
export async function readExams(db: Database) {
  const events = (await db.execute(
    sql`select id,subject_id as subject,title,cycle,starts::text,ends::text,estimated,source,note,revision from operations_exam_event order by starts nulls first,title`,
  )) as ExamInfo[];
  const links = (await db.execute(
    sql`select event_id as "eventId",block_id as "blockId" from operations_exam_link`,
  )) as { eventId: string; blockId: string }[];
  const rows = await db.select().from(bookings).where(isNull(bookings.scheduleId));
  return {
    events: Array.from(events),
    links: Array.from(links),
    bookings: rows.map(({ history, ...b }) => ({
      ...b,
      changes: history.flatMap((h, i) =>
        h.reason
          ? [
              {
                from: history[i - 1]?.publishOn,
                to: h.action === 'cancel' ? null : h.publishOn,
                reason: h.reason,
                actor: h.actor,
                at: h.at,
              },
            ]
          : [],
      ),
    })),
  };
}
export async function writeExams(db: Database, data: z.infer<typeof input>, actor: string) {
  return db.transaction(async (tx) => {
    if (data.action === 'book') await lockPromotionWorkflow(tx);
    await lockAnnualPlanWrites(tx);
    const stale = () => fail('这项安排已更新，请重新打开后再试。');
    if (data.action === 'match') {
      const [r] = await tx
        .select({ subject: plans.subjectId })
        .from(blocks)
        .innerJoin(plans, eq(blocks.planId, plans.id))
        .where(eq(blocks.id, data.blockId));
      if (!r) fail('规划已变更，请重新打开。');
      const old = (await tx.execute(
        sql`select event_id from operations_exam_link where block_id=${data.blockId}`,
      )) as { event_id: string }[];
      if (
        old
          .map((x) => x.event_id)
          .sort()
          .join() !== data.prior.sort().join()
      )
        fail('关联已更改，请刷新后重试。');
      await tx.execute(sql`delete from operations_exam_link where block_id=${data.blockId}`);
      for (const id of data.eventIds) {
        const saved = (await tx.execute(
          sql`insert into operations_exam_link(event_id,block_id) select id,${data.blockId} from operations_exam_event where id=${id} and subject_id=${r.subject} returning event_id`,
        )) as { event_id: string }[];
        if (!saved.length) fail('节点已变化，请重新打开。');
      }
      return;
    }
    if (data.action === 'book') {
      const [record] = await tx
        .select({ p: plans, b: blocks })
        .from(blocks)
        .innerJoin(plans, eq(plans.id, blocks.planId))
        .where(eq(blocks.id, data.blockId));
      if (!record?.p.isActive || !record.p.subjectId || !record.p.categoryId) return stale();
      const { p, b } = record;
      const [a, end] = blockDates(
        normalizeBlock({ ...b, ruleType: b.ruleType as 'fixed' | 'flexible' | null }),
        p.year,
      );
      const subjects = (await readTaxonomy(tx)).subjectCategories;
      for (const row of data.entries) {
        if (row.publishOn < a || row.publishOn > end) fail('请在所选规划的日期内安排帖子。');
        await saveBooking(
          tx,
          {
            ...row,
            operationType: row.operationType ?? configuredOperationType(subjects, p.subjectId!, p.categoryId!),
            action: 'save',
            revision: -1,
            subjectId: p.subjectId!,
            categoryId: p.categoryId!,
            annualPlanId: p.id,
          },
          actor,
        );
      }
      return;
    }
    if (data.action === 'event') {
      const { id, subject, cycle, title, starts, ends, estimated, source, note } = data;
      if (!!starts !== !!ends || (starts && ends && starts > ends) || (!starts && estimated))
        fail('请核对节点日期。');
      if (!(await tx.select().from(subjects).where(eq(subjects.id, subject))).length) return stale();
      if (id) {
        const saved = (await tx.execute(
          sql`update operations_exam_event set title=${title},starts=${starts},ends=${ends},estimated=${estimated},source=${source},note=${note},revision=revision+1 where id=${id} and revision=${data.revision ?? -1} and subject_id=${subject} returning id`,
        )) as { id: string }[];
        if (!saved.length) stale();
      } else
        await tx.execute(
          sql`insert into operations_exam_event(subject_id,cycle,title,starts,ends,estimated,source,note) values (${subject},${cycle},${title},${starts},${ends},${estimated},${source},${note})`,
        );
      return;
    }
    const [e] = (await tx.execute(
      sql`select subject_id from operations_exam_event where id=${data.id} and revision=${data.revision} for update`,
    )) as { subject_id: string }[];
    if (!e) stale();
    if (data.action === 'remove') {
      await tx.execute(sql`delete from operations_exam_event where id=${data.id}`);
      return;
    }
    const previous = (await tx.execute(
      sql`select block_id from operations_exam_link where event_id=${data.id}`,
    )) as { block_id: string }[];
    if (
      previous
        .map((x) => x.block_id)
        .sort()
        .join() !== data.prior.sort().join()
    )
      return stale();
    if (data.blockIds.length) {
      const matches = await tx
        .select({ id: blocks.id })
        .from(blocks)
        .innerJoin(plans, eq(plans.id, blocks.planId))
        .where(and(inArray(blocks.id, data.blockIds), eq(plans.subjectId, String(e.subject_id))));
      if (matches.length !== data.blockIds.length) return stale();
    }
    await tx.execute(sql`delete from operations_exam_link where event_id=${data.id}`);
    for (const key of data.blockIds)
      await tx.execute(sql`insert into operations_exam_link(event_id,block_id) values (${data.id},${key})`);
  });
}
