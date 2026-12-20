export type PerformanceKind = 'promotion' | 'non_promotion' | 'delay' | 'budget';
export type PerformanceAttribution = 'operator' | 'external' | 'mixed';
export type PerformanceMetric = 'default' | 'click' | 'reading' | 'both';
export type PerformanceExclusion = 'no_baseline' | 'history_excluded' | 'missing_history_counts' | 'missing_counts' | 'manual' | 'empty_run' | 'no_spend';

export type BudgetDeductionDecision = 'deduct' | 'no_deduction';

export type DelayResponsibility = 'self' | 'external' | 'requester';
export interface DelayReasonSnapshot {
  id: string | null;
  planRevision: number;
  updatedAt: string | null;
  historyLength: number;
  responsibility: DelayResponsibility | 'unknown' | null;
  reason: string;
}
export interface PerformanceDelayDay {
  dayNumber: number;
  from: string;
  through: string;
  original: DelayReasonSnapshot;
}
export interface PerformanceDelayDayReview {
  dayNumber: number;
  responsibility: DelayResponsibility;
  reason: string;
  original: DelayReasonSnapshot;
}

export interface PerformanceDecision {
  note: string;
  rate?: number;
  excludedSourceIds?: string[];
  trialSourceIds?: string[];
  excluded?: boolean;
  metric?: PerformanceMetric;
  group?: string;
  leadTarget?: number;
  attribution?: PerformanceAttribution;
  delayBasis?: string;
  waivedDelayDays?: number;
  delayDayReviews?: PerformanceDelayDayReview[];
  decisionEvidence?: string;
  extraAmount?: number;
  agreementScope?: string;
  budgetDecision?: BudgetDeductionDecision;
  budgetNotice?: string;
  emptyRun?: boolean;
  confirmed?: boolean;
}

export interface PerformanceRowConfirmation {
  basis: string;
  reviewedById: string;
  reviewedAt: string;
  result: {rate: number} | {delayAmount: number};
}

export interface StoredPerformanceDecision extends PerformanceDecision {
  resultConfirmation?: PerformanceRowConfirmation;
}

export interface PerformanceSource {
  id: string;
  label: string;
  date?: string;
  backfilledOn?: string;
  unavailable?: 'missing_counts' | 'missing_metric' | 'after_cutoff';
  value: number | null;
  excluded?: boolean;
  detail?: string;
}

export interface PerformanceDeliveryTiming {
  plannedAt: string;
  cutoffAt: string;
  actualAt: string | null;
  registeredAt: string | null;
}

export interface PerformancePendingDelivery extends PerformanceDeliveryTiming {
  scheduleId: string;
  title: string;
  group: string;
  scheduleMonth: string;
}

export interface PerformanceDelay extends PerformanceDeliveryTiming {
  month: string;
  backfill: boolean;
  lateMinutes: number;
  days: number;
  waivedDays: number;
  chargedDays?: number;
  unassignedDays?: number;
  basis: string;
  legacyBasis?: string;
  dayItems?: PerformanceDelayDay[];
}

export interface PerformanceBudgetComparison {
  /** 按消耗日的有效额度算出的超支。旧月结可能没有留存。 */
  excess?: number;
  date: string;
  limit: number;
  spent: number;
}

export interface PerformanceBudgetFacts {
  overspend: number;
  test?: PerformanceBudgetComparison & {plan: number};
  total?: PerformanceBudgetComparison;
}

export interface PerformancePromotionPeriod {
  contentId: string;
  from: string;
  through: string;
  endedOn: string | null;
  outcome?: string;
}

export interface PerformanceBudgetRun {
  testing: number;
  scaling: number;
  total: number;
  totalLimit: number | null;
  referenceLimit?: number | null;
  totalPlan?: number | null;
  referencePlan?: number | null;
  testRounds?: Array<PerformanceBudgetComparison & {plan:number}>;
  reviewable: boolean;
  previousDeduction: number;
  previousReviewMonth?: string;
}

export interface PerformanceRow {
  id: string;
  scheduleId: string;
  scheduleMonth?: string;
  title: string;
  kind: PerformanceKind;
  date: string;
  group: string;
  metric: string;
  observed: number | null;
  promotionFacts?: {spend: number; leads: number};
  promotionPeriod?: PerformancePromotionPeriod;
  budgetRun?: PerformanceBudgetRun;
  promotionCanSetLeadTarget?: true;
  budgetCheck?: 'record_only' | 'within_budget';
  budgetSpend?: {testing: number; scaling: number};
  budgetCoverage?: 'no_effective_budget' | 'scaling_without_limit' | 'partial';
  budgetMissing?: 'test' | 'total' | 'both';
  budgetOver?: true;
  budgetDeductionMissing?: Array<'agreement' | 'scope' | 'notice'>;
  budgetFacts?: PerformanceBudgetFacts;
  humanConfirmed?: true;
  resultConfirmation?: PerformanceRowConfirmation;
  emptyRunEligible?: boolean;
  benchmark: number | null;
  proposedRate: number | null;
  finalRate: number | null;
  amount: number;
  status: 'ready' | 'pending' | 'excluded';
  exclusionReason?: PerformanceExclusion;
  note: string;
  sources: PerformanceSource[];
  comparisonGroups?: string[];
  observationDetail?: string;
  trialReferences?: PerformanceSource[];
  dependencyDeadline?: string;
  delay?: PerformanceDelay;
  missing?: boolean;
  warning?: string;
  decision?: PerformanceDecision;
  change?: {before: number | null; after: number | null};
}

export interface PerformanceAgreement {
  effectiveMonth: string;
  reference: string;
}

export interface PerformanceResult {
  beforeDeductions: number;
  promotionRate: number;
  nonPromotionRate: number;
  promotionAmount: number;
  nonPromotionAmount: number;
  delayCount: number;
  delayDays?: number;
  delayAmount: number;
  overspendAmount: number;
  total: number;
  zeroDelivery: boolean;
}

export interface PerformanceRules {
  version: number;
  priorFixedAmount: number;
  priorAgreementLabel: string;
  baseAmount: number;
  promotionBase: number;
  nonPromotionBase: number;
  perDelay: number;
  promotionRates: readonly number[];
  nonPromotionRates: readonly number[];
  promotionBudgets?: {pureTesting: number; continuousTesting: number; continuousTotal: number};
  requiresBudgetEntry?: boolean;
  delayByPublication?: boolean;
  trialReferenceMonth?: string;
}

export interface PerformanceSnapshot {
  rules: PerformanceRules;
  month: string;
  agreement: PerformanceAgreement | null;
  agreementApplies: boolean;
  result: PerformanceResult;
  proposedResult: PerformanceResult;
  rows: PerformanceRow[];
  pendingDeliveries?: PerformancePendingDelivery[];
}

export interface PerformanceWorkspace {
  month: string;
  rules: PerformanceRules;
  staff: string;
  staffOptions: Array<{id: string; label: string}>;
  canReview: boolean;
  revision: number;
  basis?: string;
  viewingVersion?: number;
  status: 'draft' | 'confirmed';
  agreement: PerformanceAgreement | null;
  agreementApplies: boolean;
  history: Array<{version: number; confirmedAt: string; reviewedBy: string; total: number}>;
  result: PerformanceResult | null;
  proposedResult: PerformanceResult | null;
  rows: PerformanceRow[];
  pendingDeliveries?: PerformancePendingDelivery[];
  decisions: Record<string, PerformanceDecision>;
  settledBudgetAmounts?: Record<string, number>;
  sourcePostLinks?: Record<string, string>;
  canFinalize: boolean;
  scopeNote?: string;
}

export type PerformanceSubmission =
  | {action: 'preview' | 'save' | 'finalize' | 'reopen'; month: string; staff: string; revision: number; basis?: string; decisions?: Record<string, PerformanceDecision>}
  | {action: 'confirm_row'; month: string; staff: string; revision: number; basis: string; rowId: string}
  | {action: 'agreement'; month: string; staff: string; revision: number; basis?: string; agreement: PerformanceAgreement};
