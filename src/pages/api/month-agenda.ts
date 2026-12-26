import type { APIRoute } from 'astro';
import { getDb } from '../../db/client';
import { readExams } from '../../db/exam-events';
import { annualGroups, bookingSources } from '../../db/schedule-bookings';
import { operationsAnnualPlanBlock as blocks, operationsAnnualPlan as plans } from '../../db/schema';
import { eq } from 'drizzle-orm';
import { annualBlockInMonths } from '../../db/annual-plan-storage';
import { monthSchema } from '../../db/monthly-private';
export const GET: APIRoute = async ({ url }) => {
  const result = monthSchema.safeParse(url.searchParams.get('month'));
  if (!result.success) return Response.json({ message: '请选择月份' }, { status: 422 });
  const month = result.data;
  return Response.json(
    await getDb().transaction(
      async (tx) => {
        const info = await readExams(tx);
        const groups = await annualGroups(tx, month);
        const selected = await tx
          .select({ id: blocks.id, name: plans.rowName, active: plans.isActive })
          .from(blocks)
          .innerJoin(plans, eq(plans.id, blocks.planId))
          .where(annualBlockInMonths(month));
        const events = info.events.flatMap((event) => {
          const linked = selected.filter(
            (b) => b.active && info.links.some((l) => l.blockId === b.id && l.eventId === event.id),
          );
          const due =
            event.starts && String(event.starts).slice(0, 7) <= month && String(event.ends).slice(0, 7) >= month;
          return due || linked.length ? [{ ...event, related: [...new Set(linked.map((b) => b.name))] }] : [];
        });
        const entries = info.bookings.filter(
          (b) => b.publishOn.startsWith(month) || b.changes.some((x) => x.from?.startsWith(month)),
        );
        return { events, entries, bookings: await bookingSources(tx, month, groups) };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    ),
  );
};
