import type {PerformanceExclusion, PerformanceRow} from './performance-types';

export function exclusionReasonFor(row: PerformanceRow): PerformanceExclusion | undefined {
  if (row.status !== 'excluded') return undefined;
  if (row.exclusionReason) return row.exclusionReason;
  // 已确认的早期版本没有单独保存排除原因。
  if (row.decision?.excluded) return 'manual';
  if (row.decision?.emptyRun) return 'empty_run';
  if (row.sources.length && row.sources.every(source => source.excluded)) return 'history_excluded';
  if (row.note.includes('没有可')) return 'no_baseline';
}

export function performanceNeedsReview(row: PerformanceRow) {
  if (row.status === 'pending') return row.missing !== false;
  if (row.status === 'excluded') {
    return !!row.trialReferences?.length && row.decision?.trialSourceIds === undefined && !row.decision?.excluded;
  }
  const decision = row.decision;
  const acknowledged = !!decision?.note &&
    (decision.confirmed === true || decision.rate !== undefined || !!decision.trialSourceIds?.length);
  return row.kind !== 'delay' && !!row.warning && !acknowledged;
}
