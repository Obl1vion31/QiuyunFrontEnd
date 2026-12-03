import {asc, sql} from 'drizzle-orm';
import type {Database} from './client';
import {operationsPerformanceVersion as versions} from './performance-schema';
import {delayDayMs, delayStartsAt} from './schedule-rules.mjs';
import type {Transaction} from './schedule-workflow';

export function performanceDelayClock(plannedAt: Date, actual: Date) {
  const cutoffAt = delayStartsAt(plannedAt);
  const lateMs = Math.max(0, actual.getTime() - cutoffAt.getTime());
  return {cutoffAt, lateMinutes: Math.floor(lateMs / 60_000), days: Math.ceil(lateMs / delayDayMs)};
}

// Publication takes the shared lock before dating its event. A close either sees that
// publication or completes first, in which case that event can be a later-month backfill.
export function lockPerformanceClose(tx: Transaction, shared = false) {
  return tx.execute(shared ? sql`select pg_advisory_xact_lock_shared(842170138)`
    : sql`select pg_advisory_xact_lock(842170138)`);
}

export type DelaySettlement = {
  closedMonths: Map<string, Date>;
  assigned: Map<string, {month: string; staffId: string}>;
};

export async function readDelaySettlement(db: Database): Promise<DelaySettlement> {
  const history = await db.select({
    month: versions.month, staffId: versions.staffId, at: versions.confirmedAt,
    schedules: sql<string[]>`coalesce((
      select jsonb_agg(item->>'scheduleId')
      from jsonb_array_elements(${versions.snapshot}->'rows') as item
      where item->>'kind' = 'delay'
    ), '[]'::jsonb)`,
  }).from(versions).orderBy(asc(versions.confirmedAt), asc(versions.month), asc(versions.version));
  const closedMonths = new Map<string, Date>();
  const assigned: DelaySettlement['assigned'] = new Map();
  for (const row of history) {
    if (!closedMonths.has(row.month)) closedMonths.set(row.month, row.at);
    for (const scheduleId of row.schedules) {
      if (!assigned.has(scheduleId)) assigned.set(scheduleId, {month: row.month, staffId: row.staffId});
    }
  }
  return {closedMonths, assigned};
}
