import {createHash} from 'node:crypto';
import {delayDayMs} from './schedule-rules.mjs';
import type {ScheduleDependency} from './schedule-dependency';
import type {PerformanceDecision, PerformanceDelay, PerformanceDelayDay, DelayReasonSnapshot} from './performance-types';
import type * as s from './schema';

type Reason = typeof s.operationsScheduleDelayReason.$inferSelect;
type Plan = typeof s.operationsSchedulePlanHistory.$inferSelect;
type Publication = typeof s.operationsPublicationEvent.$inferSelect;
type Schedule = {plannedPublishAt: Date; actualPublishAt: Date | null; planRevision: number};
const iso = (value: Date | string | null | undefined) => value ? new Date(value).toISOString() : null;

export function performanceDelayDayItems(clock: {cutoffAt: Date; days: number}, actual: Date, revision: number, reasons: Reason[]): PerformanceDelayDay[] {
  const saved = new Map(reasons.filter(row => row.planRevision === revision).map(row => [row.dayNumber, row]));
  return Array.from({length: clock.days}, (_, index) => {
    const reason = saved.get(index + 1);
    return {
      dayNumber: index + 1,
      from: new Date(clock.cutoffAt.getTime() + index * delayDayMs).toISOString(),
      through: new Date(Math.min(actual.getTime(), clock.cutoffAt.getTime() + (index + 1) * delayDayMs)).toISOString(),
      original: {id: reason?.id ?? null, planRevision: revision, updatedAt: iso(reason?.updatedAt),
        historyLength: reason?.history.length ?? 0, responsibility: reason?.responsibility ?? null, reason: reason?.reason ?? ''},
    };
  });
}

/** 新仲裁按当前事实和原填写版本绑定；旧聚合金额继续使用原指纹。 */
export function performanceDelayReviewBasis(schedule: Schedule, plans: Plan[], reasons: Reason[], dependency?: ScheduleDependency, publication?: Publication | null) {
  const facts = {
    plannedAt: iso(schedule.plannedPublishAt), actualAt: iso(schedule.actualPublishAt), planRevision: schedule.planRevision,
    plans: [...plans].sort((a,b) => a.revision-b.revision || a.id.localeCompare(b.id)).map(row =>
      [row.id,row.revision,iso(row.plannedPublishAt),iso(row.newPlannedPublishAt),iso(row.endedAt),row.reason]),
    reasons: [...reasons].filter(row => row.planRevision === schedule.planRevision).sort((a,b) => a.dayNumber-b.dayNumber).map(row =>
      [row.id,row.dayNumber,iso(row.updatedAt),row.history.length,row.responsibility,row.reason]),
    dependency: dependency ? [iso(dependency.requiredBy),iso(dependency.proposedAt),iso(dependency.receivedAt),
      (dependency.supplements ?? []).map(iso),iso(dependency.followUpAt),iso(dependency.escalatedAt),dependency.note] : null,
    publication: publication ? [publication.id,publication.revision,iso(publication.createdAt),publication.reason] : null,
  };
  return createHash('sha256').update(JSON.stringify(facts)).digest('hex');
}

export function sameDelayReasonSnapshot(a: DelayReasonSnapshot, b: DelayReasonSnapshot) {
  return a.id === b.id && a.planRevision === b.planRevision && a.updatedAt === b.updatedAt &&
    a.historyLength === b.historyLength && a.responsibility === b.responsibility && a.reason === b.reason;
}

export function delayReviewResult(delay: Pick<PerformanceDelay,'days'|'basis'|'legacyBasis'|'dayItems'>, decision?: PerformanceDecision) {
  const pending = {reviewed: false, chargedDays: 0, legacy: false};
  if (!decision?.confirmed) return pending;
  if (decision.delayDayReviews !== undefined) {
    const entries = decision.delayDayReviews, days = delay.dayItems;
    if (decision.delayBasis !== delay.basis || !days || entries.length !== days.length ||
      new Set(entries.map(item => item.dayNumber)).size !== days.length) return pending;
    const complete = days.every(day => {
      const entry = entries.find(item => item.dayNumber === day.dayNumber);
      return entry && ['self','external','requester'].includes(entry.responsibility) && !!entry.reason.trim() &&
        sameDelayReasonSnapshot(day.original, entry.original);
    });
    return complete ? {reviewed: true, chargedDays: entries.filter(item => item.responsibility === 'self').length, legacy: false} : pending;
  }
  const waived = decision.waivedDelayDays;
  return decision.delayBasis === (delay.legacyBasis ?? delay.basis) && decision.note && decision.decisionEvidence &&
    Number.isInteger(waived) && waived! >= 0 && waived! <= delay.days
    ? {reviewed: true, chargedDays: delay.days - waived!, legacy: true} : pending;
}

/** 月汇总与单篇沿用同一份已核定天数，旧快照仍能按豁免档数读取。 */
export function chargedDelayDayCount(delay: PerformanceDelay, decision?: PerformanceDecision) {
  return decision?.delayDayReviews !== undefined
    ? decision.delayDayReviews.filter(item => item.responsibility === 'self').length
    : delay.days - delay.waivedDays;
}
