import type {PerformanceDecision, PerformanceDelayDay, PerformanceDelayDayReview, PerformanceExclusion, PerformanceRow, PerformanceRowConfirmation, StoredPerformanceDecision} from './performance-types';

export function exclusionReasonFor(row: PerformanceRow): PerformanceExclusion | undefined {
  if (row.status !== 'excluded') return undefined;
  if (row.exclusionReason) return row.exclusionReason;
  // 已确认的早期版本没有单独保存排除原因。
  if (row.decision?.excluded) return 'manual';
  if (row.decision?.emptyRun) return 'empty_run';
  if (row.sources.length && row.sources.every(source => source.excluded)) return 'history_excluded';
  if (row.sources.some(source => source.unavailable === 'missing_counts') &&
    row.sources.every(source => source.unavailable)) return 'missing_history_counts';
  if (row.note.includes('没有可')) return 'no_baseline';
}

export function effectiveDelayResponsibility(day: PerformanceDelayDay, review?: PerformanceDelayDayReview) {
  const responsibility = review?.responsibility ?? day.original.responsibility;
  return responsibility === 'unknown' ? null : responsibility;
}

export function budgetDecisionFor(decision: PerformanceDecision | undefined) {
  if (!decision?.confirmed) return undefined;
  // 旧核对只保存金额和说明。
  return decision.budgetDecision ?? (decision.note ? (decision.extraAmount ? 'deduct' : 'no_deduction') : undefined);
}

export function performanceWasConfirmed(row: PerformanceRow) {
  if (row.humanConfirmed) return true;
  const decision = row.decision;
  if (!decision || row.status === 'pending') return false;
  if (row.kind === 'delay') return decision.confirmed === true || !!decision.delayDayReviews?.length;
  if (row.kind === 'budget') return budgetDecisionFor(decision) !== undefined;
  if (!decision.note) return false;
  return decision.confirmed === true || decision.rate !== undefined || decision.excluded === true ||
    decision.emptyRun === true || !!decision.excludedSourceIds?.length || !!decision.trialSourceIds?.length ||
    !!decision.group || !!(decision.metric && decision.metric !== 'default');
}

export function performanceResultToConfirm(row: PerformanceRow): PerformanceRowConfirmation['result'] | undefined {
  if (row.status !== 'ready' || row.resultConfirmation || performanceWasConfirmed(row)) return undefined;
  if (row.kind === 'delay' && row.delay?.actualAt && row.delay.days > 0 && row.delay.unassignedDays === 0) {
    return {delayAmount: row.amount};
  }
  if ((row.kind === 'promotion' || row.kind === 'non_promotion') && row.finalRate !== null) {
    return {rate: row.finalRate};
  }
}

export function performanceAdjustment(stored: StoredPerformanceDecision): PerformanceDecision | undefined {
  if (!stored.resultConfirmation) return stored;
  const {resultConfirmation, ...adjustment} = stored;
  return adjustment.note || Object.keys(adjustment).length > 1 ? adjustment : undefined;
}

export function performanceNeedsReview(row: PerformanceRow) {
  if (row.status === 'pending') return row.missing !== false;
  if (row.status === 'excluded') return false;
  if (row.kind === 'delay') return (row.delay?.unassignedDays ?? 0) > 0;
  const decision = row.decision;
  const acknowledged = row.kind === 'budget' ? performanceWasConfirmed(row) : !!decision?.note &&
    (decision.confirmed === true || decision.rate !== undefined || !!decision.trialSourceIds?.length);
  return !!row.warning && !acknowledged;
}
