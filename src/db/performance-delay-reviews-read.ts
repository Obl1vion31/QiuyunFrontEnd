import {desc} from 'drizzle-orm';
import type {Database} from './client';
import {operationsPerformanceDraft} from './performance-schema';
import {readDelaySettlement} from './performance-delay';
import type {PerformanceDecision} from './performance-types';
import {performanceAdjustment} from './performance-review-state';

/** 归属可能是实发月或补登月，不能用页面所选月份筛掉有效的逐篇仲裁。 */
export async function readSavedDelayDecisions(db: Database) {
  const [drafts, settlement] = await Promise.all([
    db.select({month:operationsPerformanceDraft.month,staff:operationsPerformanceDraft.staffId,
      decisions:operationsPerformanceDraft.decisions}).from(operationsPerformanceDraft).orderBy(desc(operationsPerformanceDraft.updatedAt)),
    readDelaySettlement(db),
  ]);
  const result = new Map<string, PerformanceDecision>();
  for (const draft of drafts) for (const [key,stored] of Object.entries(draft.decisions)) {
    if (!key.startsWith('delay:')) continue;
    const decision = performanceAdjustment(stored);
    if (!decision) continue;
    const id = key.slice(6), claim = settlement.assigned.get(id);
    if (result.has(id) || claim && (claim.month !== draft.month || claim.staffId !== draft.staff)) continue;
    result.set(id, decision);
  }
  return result;
}
