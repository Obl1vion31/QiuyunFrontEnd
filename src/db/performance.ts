import {createHash} from 'node:crypto';
import {and, asc, desc, eq, inArray, isNotNull, or, sql} from 'drizzle-orm';
import {z} from 'zod';
import {AccessDenied, requireAdmin, type OperationsUser} from '../auth/permissions';
import type {Database} from './client';
import {contentAccount} from '../auth/workspaces';
import {authUser, operationsContentSchedule, organizationAssignment, organizationPerson} from './schema';
import {operationsPerformanceAgreement, operationsPerformanceDraft, operationsPerformanceVersion} from './performance-schema';
import {calculatePerformance, fen, legacyPerformanceRules, nonPromotionRates, performanceRules, promotionRates} from './performance-calculation';
import {readPerformanceSources, readPerformanceSourcePostLinks, performanceMonth} from './performance-source';
import {lockPerformanceClose, readDelaySettlement} from './performance-delay';
import {lockPromotionWorkflow} from './promotion-pauses';
import {exclusionReasonFor, performanceAdjustment, performanceResultToConfirm, performanceWasConfirmed} from './performance-review-state';
import {delayReviewResult} from './performance-delay-review';
import type {PerformanceAgreement, PerformanceDecision, PerformanceRow, PerformanceSnapshot, PerformanceWorkspace, StoredPerformanceDecision} from './performance-types';
import {StaleWriteError, WorkflowError, lockSchedule} from './schedule-workflow';

export {performanceMonth} from './performance-source';

export const performanceMonthSchema = z.string().regex(/^[2-9][0-9]{3}-(0[1-9]|1[0-2])$/);
const staffSchema = z.string().trim().min(1).max(128);
const versionSchema = z.number().int().positive().max(2147483647);
export function parsePerformanceVersion(value: string | null) {
  if (value === null) return undefined;
  const number = Number(value);
  if (!/^[1-9][0-9]*$/.test(value) || !versionSchema.safeParse(number).success) {
    throw new WorkflowError('请选择有效的核算版本。', 422);
  }
  return number;
}
const reasonSnapshotSchema = z.strictObject({
  id:z.uuid().nullable(),planRevision:z.number().int().nonnegative(),updatedAt:z.iso.datetime().nullable(),
  historyLength:z.number().int().nonnegative(),responsibility:z.enum(['self','external','requester','unknown']).nullable(),reason:z.string().max(500),
});
const delayDayReviewSchema = z.strictObject({dayNumber:z.number().int().positive(),
  responsibility:z.enum(['self','external','requester']),reason:z.string().trim().min(1,'请填写核实备注。').max(500),original:reasonSnapshotSchema});
const decisionSchema = z.strictObject({
  note: z.string().trim().max(1400),
  rate: z.number().finite().min(0.6).max(1.5).optional(),
  excludedSourceIds: z.array(z.string().max(128)).max(500).optional(),
  trialSourceIds: z.array(z.string().max(128)).max(500).refine(ids => new Set(ids).size === ids.length).optional(),
  excluded: z.boolean().optional(),
  metric: z.enum(['default', 'click', 'reading', 'both']).optional(),
  group: z.string().trim().max(120).optional(),
  leadTarget: z.number().int().min(1).max(1000000).optional(),
  attribution: z.enum(['operator', 'external', 'mixed']).optional(),
  delayBasis: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  waivedDelayDays: z.number().int().nonnegative().optional(),
  delayDayReviews:z.array(delayDayReviewSchema).optional(),
  decisionEvidence: z.string().trim().max(1200).optional(),
  extraAmount: z.number().finite().min(0).max(100000000).optional(),
  agreementScope: z.string().trim().max(300).optional(),
  budgetDecision: z.enum(['deduct', 'no_deduction']).optional(),
  budgetNotice: z.string().trim().max(1200).optional(),
  emptyRun: z.boolean().optional(),
  confirmed: z.boolean().optional(),
});
const rowIdSchema = z.string().regex(/^(promotion|non_promotion|delay|budget):[0-9a-f-]{36}$/i);
const basisSchema = z.string().regex(/^[0-9a-f]{64}$/);
const decisionsSchema = z.record(rowIdSchema, decisionSchema)
  .refine(value => Object.keys(value).length <= 1000, '本次提交记录过多。').default({});
const submissionBase = {
  month: performanceMonthSchema,
  staff: staffSchema,
  revision: z.number().int().nonnegative().max(2147483646),
};
export const performanceSubmissionSchema = z.union([
  z.strictObject({
    ...submissionBase, action: z.enum(['preview', 'save', 'finalize', 'reopen']),
    decisions: decisionsSchema,
    basis: basisSchema.optional(),
  }),
  z.strictObject({
    ...submissionBase, action: z.literal('confirm_row'), basis: basisSchema, rowId: rowIdSchema,
  }),
  z.strictObject({
    ...submissionBase, action: z.literal('agreement'), basis: basisSchema.optional(),
    agreement: z.strictObject({
      effectiveMonth: performanceMonthSchema, reference: z.string().trim().min(1).max(1000),
    }),
  }),
]);
type Submission = z.infer<typeof performanceSubmissionSchema>;

const header = (staffId: string, month: string) => and(eq(operationsPerformanceDraft.staffId, staffId), eq(operationsPerformanceDraft.month, month));

async function staffScope(db: Database, actor: OperationsUser, month: string, id?: string) {
  if (actor.role !== 'admin') {
    if (id && id !== actor.id) throw new AccessDenied();
    return {staff: actor.id, staffOptions: [{id: actor.id, label: actor.name || actor.username}], projection: false};
  }
  // 新媒体运营可以兼任管理员。调岗或离职后仍可核对当月已有的草稿和终审记录。
  const assignedMedia = db.select({id: organizationAssignment.userId}).from(organizationAssignment)
    .where(eq(organizationAssignment.positionKey, 'media'));
  const eligible = and(contentAccount, or(eq(authUser.role, 'employee'), inArray(authUser.id, assignedMedia)));
  const [people, operators, candidates] = await Promise.all([
    db.select({id: authUser.id, label: authUser.name, enabled: sql<boolean>`${authUser.enabled} and (${eligible})`}).from(authUser)
      .leftJoin(organizationPerson,eq(authUser.id,organizationPerson.userId))
      .where(or(eligible,
        inArray(authUser.id, db.select({id: operationsPerformanceDraft.staffId}).from(operationsPerformanceDraft)
          .where(eq(operationsPerformanceDraft.month,month))),
        inArray(authUser.id, db.select({id: operationsPerformanceVersion.staffId}).from(operationsPerformanceVersion)
          .where(eq(operationsPerformanceVersion.month,month)))))
      .orderBy(asc(authUser.name), asc(authUser.id)),
    assignedMedia,
    db.select({staff: operationsPerformanceDraft.staffId}).from(operationsPerformanceDraft)
      .where(and(eq(operationsPerformanceDraft.month, month), isNotNull(operationsPerformanceDraft.baseline))),
  ]);
  if (id && !people.some(person => person.id === id)) throw new WorkflowError('没有找到该人员。', 404);
  const active = people.filter(person => person.enabled);
  const media = operators.filter(item => active.some(person => person.id === item.id));
  const owner = candidates[0]?.staff ?? (media.length === 1 ? media[0].id : media.length === 0 && active.length === 1 ? active[0].id : undefined);
  const staff = id ?? owner ?? active[0]?.id ?? people[0]?.id ?? '';
  return {
    staff, staffOptions: people.map(({id, label}) => ({id, label})),
    projection: !!staff && staff === owner,
    scopeNote: !staff ? '当前没有可核算的员工账号。' : !owner ?
      '目前无法唯一确定总运营，请在组织与人员确认新媒体运营任职。' :
      staff !== owner ? '本月排期和复盘归属总运营，本人员暂无核算资料。' : undefined,
  };
}

async function savedState(db: Database, staffId: string, month: string) {
  const [drafts, versions, agreements] = await Promise.all([
    db.select().from(operationsPerformanceDraft).where(header(staffId, month)).limit(1),
    db.select().from(operationsPerformanceVersion)
      .where(and(eq(operationsPerformanceVersion.staffId, staffId), eq(operationsPerformanceVersion.month, month)))
      .orderBy(desc(operationsPerformanceVersion.version)),
    db.select().from(operationsPerformanceAgreement).where(eq(operationsPerformanceAgreement.staffId, staffId))
      .orderBy(desc(operationsPerformanceAgreement.effectiveMonth), desc(operationsPerformanceAgreement.version)),
  ]);
  return {draft: drafts[0], versions, agreements};
}

function agreementFor(month: string, records: Array<PerformanceAgreement>) {
  const effective = records.find(item => item.effectiveMonth <= month);
  const nextMonth = records.at(-1)?.effectiveMonth;
  const display = effective ?? records.find(item => item.effectiveMonth === nextMonth);
  return {
    agreement: display ? {effectiveMonth: display.effectiveMonth, reference: display.reference} : null,
    agreementApplies: !!effective,
  };
}

function employeeRow(row: PerformanceRow): PerformanceRow {
  const safe: PerformanceRow = {...row, sources: []};
  const exclusionReason = exclusionReasonFor(row);
  if (exclusionReason) safe.exclusionReason = exclusionReason;
  if (performanceWasConfirmed(row)) safe.humanConfirmed = true;
  if (row.decision?.excluded) safe.note = '终审核对后不参与本月系数。';
  if (safe.delay) {const {dayItems,legacyBasis,...delay}=safe.delay;safe.delay=delay;}
  delete safe.decision;
  delete safe.resultConfirmation;
  delete safe.comparisonGroups;
  delete safe.trialReferences;
  delete safe.promotionCanSetLeadTarget;
  delete safe.warning;
  delete safe.budgetMissing;
  delete safe.budgetOver;
  delete safe.budgetDeductionMissing;
  delete safe.budgetFacts;
  delete safe.budgetCoverage;
  delete safe.dependencyDeadline;
  return safe;
}

async function withSourcePostLinks(db: Database, view: PerformanceWorkspace) {
  return view.canReview ? {...view, sourcePostLinks: await readPerformanceSourcePostLinks(db, view.rows)} : view;
}

function fingerprint(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value, (_key, value: unknown) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const obj = value as Record<string, unknown>;
      return Object.fromEntries(Object.keys(obj).sort().map(key => [key, obj[key]]));
    }
    return value;
  })).digest('hex');
}

function confirmationBasis(row: PerformanceRow) {
  // 第 13、14 版只调整预算与扣款，沿用第 12 版的延期和效果确认。
  const rules = performanceRules.version === 13 || performanceRules.version === 14 ? 12 : performanceRules.version;
  if (row.delay) return fingerprint({delay: row.delay.basis, amount: row.amount, rules});
  return fingerprint({
    date: row.date, period: row.promotionPeriod, group: row.group, metric: row.metric, observed: row.observed, benchmark: row.benchmark,
    rate: row.finalRate, facts: row.promotionFacts, observation: row.observationDetail, rules,
    sources: row.sources.filter(source => !source.excluded && !source.unavailable).sort((a, b) => a.id.localeCompare(b.id)),
  });
}

function draftAdjustments(decisions: Record<string, StoredPerformanceDecision>) {
  return Object.fromEntries(Object.entries(decisions).flatMap(([id, stored]) => {
    const adjustment = performanceAdjustment(stored);
    return adjustment ? [[id, adjustment] as const] : [];
  }));
}

async function workspace(
  db: Database, actor: OperationsUser, month: string, id: string | undefined,
  now: Date, proposal?: Record<string, PerformanceDecision>, viewingVersion?: number,
) {
  const scope = await staffScope(db, actor, month, id);
  const canReview = actor.role === 'admin';
  const {staff, staffOptions, projection} = scope;
  const state = staff ? await savedState(db, staff, month) : {draft: undefined, agreements: [], versions: []};
  const {draft, versions} = state;
  const storedDecisions = draft?.decisions ?? {};
  const adjustments = canReview ? draftAdjustments(storedDecisions) : {};
  const selected = viewingVersion === undefined ? versions[0] : versions.find(item => item.version === viewingVersion);
  if (viewingVersion !== undefined && !selected) throw new WorkflowError('没有找到该核算版本。', 404);
  const showFrozen = !!selected && (viewingVersion !== undefined || !canReview || draft?.status === 'confirmed');
  const history = versions.map(item => ({
    version: item.version, confirmedAt: item.confirmedAt.toISOString(), reviewedBy: item.reviewedByLabel,
    total: item.snapshot.result.total,
  }));
  const base: PerformanceWorkspace = {
    month, rules: performanceRules, staff, staffOptions, canReview,
    revision: canReview && viewingVersion === undefined ? draft?.revision ?? 0 : 0, viewingVersion,
    status: showFrozen ? 'confirmed' : 'draft', ...agreementFor(month, state.agreements), history,
    decisions: adjustments, rows: [], result: null, proposedResult: null, canFinalize: false,
  };
  if (showFrozen) {
    const {rows, result, proposedResult, agreement, agreementApplies, rules, pendingDeliveries} = selected.snapshot;
    const decisions = canReview ? Object.fromEntries(rows.flatMap(row => row.decision ? [[row.id, row.decision]] : [])) : {};
    return {scope, state, view: {
      ...base, rows: canReview ? rows : rows.map(employeeRow), pendingDeliveries: canReview ? pendingDeliveries : undefined, decisions, result,
      proposedResult: proposedResult ?? result, agreement, agreementApplies, rules: rules ?? legacyPerformanceRules,
    }};
  }
  if (!canReview || !projection) {
    if ('scopeNote' in scope) base.scopeNote = scope.scopeNote;
    return {scope, state, view: base};
  }
  const decisions = proposal ?? adjustments;
  const settlement = await readDelaySettlement(db);
  const {rows: calculatedRows, pendingDeliveries, baseline, proposedRows} = await readPerformanceSources(
    db, month, decisions, draft?.baseline ?? null, now, base.agreementApplies, staff, settlement,
  );
  const rows = calculatedRows.map(row => {
    const confirmation = storedDecisions[row.id]?.resultConfirmation;
    return confirmation && performanceResultToConfirm(row) && confirmation.basis === confirmationBasis(row)
      ? {...row, resultConfirmation: confirmation} : row;
  });
  const result = calculatePerformance(rows);
  const proposedResult = calculatePerformance(proposedRows);
  const activeRows = new Set(rows.filter(row => row.budgetRun?.reviewable !== false && (!row.delay || row.decision)).map(row => row.id));
  const activeDecisions = Object.fromEntries(Object.entries(decisions).filter(([id]) => activeRows.has(id)));
  const snapshot: PerformanceSnapshot = {
    month, rules: performanceRules, agreement: base.agreement, agreementApplies: base.agreementApplies,
    result, proposedResult, rows, pendingDeliveries,
  };
  const settledBudgetAmounts = versions[0] && Object.fromEntries(versions[0].snapshot.rows
    .filter(row => row.kind === 'budget' && row.amount > 0).map(row => [row.id, row.amount]));
  const view = {...base, rows, pendingDeliveries, decisions: activeDecisions, result, proposedResult, settledBudgetAmounts,
    canFinalize: month < performanceMonth(now), basis: fingerprint(snapshot)};
  return {scope, state, view, baseline, snapshot};
}

export async function readPerformance(
  db: Database, actor: OperationsUser | undefined | null, month: string, staff?: string, now = new Date(), version?: number,
) {
  if (!actor) throw new AccessDenied();
  if (!performanceMonthSchema.safeParse(month).success) throw new WorkflowError('请选择有效月份。', 422);
  if (staff && !staffSchema.safeParse(staff).success) throw new WorkflowError('请选择有效的核算人员。', 422);
  if (version !== undefined && !versionSchema.safeParse(version).success) throw new WorkflowError('请选择有效的核算版本。', 422);
  return withSourcePostLinks(db, (await workspace(db, actor, month, staff, now, undefined, version)).view);
}

function validateDecisions(
  decisions: Record<string, PerformanceDecision>, rows: PerformanceRow[], agreementApplies: boolean,
  previous: Record<string, PerformanceDecision>,
) {
  const byKey = new Map(rows.map(row => [row.id, row]));
  for (const [key, decision] of Object.entries(decisions)) {
    const row = byKey.get(key);
    if (!row) throw new WorkflowError('有些帖子或观察节点已变更，请刷新后核对再提交。', 409);
    if (row.delay) {
      const expectedBasis = decision.delayDayReviews !== undefined ? row.delay.basis : row.delay.legacyBasis ?? row.delay.basis;
      if (decision.delayBasis !== expectedBasis) throw new StaleWriteError('延期依据已变更，请重新打开后逐日核实。');
      if (decision.delayDayReviews !== undefined) {
        if (!row.delay.actualAt || decision.waivedDelayDays !== undefined || !decision.confirmed ||
          (decision.delayDayReviews.length > 0 && !delayReviewResult(row.delay, decision).reviewed)) {
          throw new WorkflowError('请核对「' + row.title + '」修改天数的归属和备注。日期不能重复，原填写内容不能改写。', 422);
        }
      } else {
        if (!decision.confirmed || !decision.note || !decision.decisionEvidence || decision.waivedDelayDays === undefined) {
          throw new WorkflowError('请填写「' + row.title + '」的豁免档数、核对依据和理由。', 422);
        }
        if (decision.waivedDelayDays > row.delay.days) throw new WorkflowError('「' + row.title + '」的豁免档数不能超过延期档数。', 422);
      }
    } else if (decision.delayBasis !== undefined || decision.waivedDelayDays !== undefined || decision.delayDayReviews !== undefined) {
      throw new WorkflowError('只有延期项目可以填写逐日仲裁。', 422);
    }
    const quality = row.kind === 'promotion' || row.kind === 'non_promotion';
    const prior = previous[key];
    const changes = decision.rate !== undefined || !!decision.excluded || !!decision.excludedSourceIds?.length ||
      decision.trialSourceIds !== undefined || (decision.metric && decision.metric !== 'default') || !!decision.group || !!decision.attribution ||
      !!decision.extraAmount || !!decision.agreementScope || !!decision.emptyRun || !!decision.confirmed;
    if (changes && !decision.note && decision.delayDayReviews === undefined && !decision.budgetDecision) {
      throw new WorkflowError('请填写「' + row.title + '」的核对理由。', 422);
    }
    if (decision.rate !== undefined && !(row.proposedRate === null && decision.rate === prior?.rate)) {
      const allowed: readonly number[] = row.kind === 'promotion' ? promotionRates : row.kind === 'non_promotion' ? nonPromotionRates : [];
      if (!allowed.includes(decision.rate) || row.proposedRate === null || decision.excluded || row.finalRate !== decision.rate) {
        throw new WorkflowError('「' + row.title + '」没有可调档的结果或系数不适用。', 422);
      }
    }
    if (decision.attribution ||
      (row.kind !== 'budget' && (decision.extraAmount !== undefined || decision.budgetDecision !== undefined || decision.budgetNotice !== undefined)) ||
      (decision.leadTarget !== undefined && row.kind !== 'promotion') ||
      ((decision.metric && decision.metric !== 'default') && row.kind !== 'non_promotion') ||
      ((!!decision.group || !!decision.excludedSourceIds?.length || !!decision.excluded) && !quality) ||
      (!!decision.emptyRun && (row.kind !== 'promotion' || !row.emptyRunEligible))) {
      throw new WorkflowError('「' + row.title + '」的核对项与记录类型不匹配。', 422);
    }
    if (row.kind === 'budget') {
      if (row.budgetRun?.reviewable === false) throw new WorkflowError('请在推广结束月份核对整帖预算。',422);
      if (decision.budgetDecision === 'deduct') {
        if (!decision.confirmed || !decision.extraAmount || decision.extraAmount < 0.01 ||
          fen(decision.extraAmount) / 100 !== decision.extraAmount) {
          throw new WorkflowError('请选择扣款并填写金额，最小为 0.01 元，最多两位小数。', 422);
        }
      } else if (decision.budgetDecision === 'no_deduction') {
        if (!decision.confirmed || decision.extraAmount || decision.agreementScope || decision.budgetNotice) {
          throw new WorkflowError('选择不扣款后，请清空扣款金额和扣款资料。', 422);
        }
      } else if (!prior || prior.budgetDecision !== undefined || decision.budgetNotice !== undefined ||
        prior.note !== decision.note || prior.extraAmount !== decision.extraAmount || prior.confirmed !== decision.confirmed ||
        prior.decisionEvidence !== decision.decisionEvidence || prior.agreementScope !== decision.agreementScope) {
        throw new WorkflowError('请重新打开这笔记录并选择扣款或不扣款。', 422);
      }
    }
    if ((decision.attribution || decision.extraAmount && !decision.budgetDecision || decision.leadTarget) && !decision.decisionEvidence) {
      throw new WorkflowError('请填写「' + row.title + '」的核对依据。', 422);
    }
    if (decision.agreementScope && (!agreementApplies || row.kind !== 'budget' || !decision.extraAmount || !decision.confirmed)) {
      throw new WorkflowError('只有已确认金额并适用生效协议的可控超支可引用计入条款。', 422);
    }
    const maximumDeduction = row.budgetRun ? row.budgetFacts?.overspend ?? 0 : row.observed ?? 0;
    if (decision.extraAmount && (decision.extraAmount !== prior?.extraAmount || prior?.budgetDecision !== decision.budgetDecision) &&
      fen(decision.extraAmount) > fen(maximumDeduction)) {
      throw new WorkflowError('扣款金额不能超过该帖尚未计入的实际超支。', 422);
    }
    if (decision.group && !row.comparisonGroups?.includes(decision.group)) {
      throw new WorkflowError('请选择可用的历史对照分类。', 422);
    }
    if (decision.trialSourceIds?.length !== prior?.trialSourceIds?.length ||
      decision.trialSourceIds?.some((id, index) => id !== prior?.trialSourceIds?.[index])) {
      throw new StaleWriteError('历史样本已由系统计算，请刷新后核对。');
    }
    if (decision.excludedSourceIds?.some(id => !prior?.excludedSourceIds?.includes(id) &&
      !row.sources.some(source => source.id === id && !source.unavailable))) {
      throw new WorkflowError('有些历史对照已变更，请刷新再核对。', 409);
    }
  }
}

export async function changePerformance(db: Database, actor: OperationsUser | undefined | null, input: Submission, requestedAt?: Date): Promise<PerformanceWorkspace> {
  requireAdmin(actor);
  if (!actor) throw new AccessDenied();
  const {month, staff, action, revision} = input;
  return db.transaction(async tx => {
    // 与发布登记按同一顺序锁定。确认时的结束日、投放及延期依据都须稳定。
    if (action === 'save' || action === 'finalize' || action === 'confirm_row') await lockPromotionWorkflow(tx);
    if (action !== 'preview') await lockPerformanceClose(tx);
    const now = requestedAt ?? new Date();
    if (action === 'save') {
      const ids = Object.keys(input.decisions).filter(id => id.startsWith('delay:')).map(id => id.slice(6)).sort();
      for (const id of ids) await lockSchedule(tx,id);
    } else if (action === 'confirm_row' && input.rowId.startsWith('delay:')) {
      await lockSchedule(tx, input.rowId.slice(6));
    }
    const proposal = action === 'preview' || action === 'save' ? input.decisions : undefined;
    let current = await workspace(tx, actor, month, staff, now, proposal);
    const {scope, state} = current;
    if ((state.draft?.revision ?? 0) !== revision) throw new StaleWriteError('核算已更新，请刷新后重试。');
    const prior = state.draft;
    const status = prior?.status ?? 'draft';
    if (action !== 'reopen' && action !== 'agreement' && status === 'confirmed') throw new WorkflowError('本月已终审，请先开启新版本。', 409);
    if (action !== 'agreement' && !scope.projection) throw new WorkflowError(current.view.scopeNote ?? '本月没有可核算的业务资料。', 422);
    if (action === 'reopen' && status !== 'confirmed') throw new WorkflowError('本月尚未终审。', 409);
    if (action === 'finalize') {
      if (!current.view.canFinalize) throw new WorkflowError('月份结束后才能确认本月结果。', 422);
      if (!input.basis || input.basis !== current.view.basis) throw new StaleWriteError('核算依据已更新，请重新查看本月结果。');
      const ids = current.view.rows.filter(row => row.kind === 'delay').map(row => row.scheduleId);
      if (ids.length) {
        // 已登记的延期归属会直接影响金额，锁定相关排期后再核对当前依据。
        const schedules = operationsContentSchedule;
        await tx.select({id: schedules.id}).from(schedules).where(inArray(schedules.id, ids))
          .orderBy(asc(schedules.id)).for('update');
        current = await workspace(tx, actor, month, staff, now);
        if (input.basis !== current.view.basis) throw new StaleWriteError('核算依据已更新，请重新查看本月结果。');
      }
    }
    const {view} = current;
    let decisions = prior?.decisions ?? {};
    let baseline = prior?.baseline ?? null;
    if (action === 'confirm_row') {
      if (input.basis !== view.basis) throw new StaleWriteError('核算依据已更新，请核对当前结果。');
      const row = view.rows.find(item => item.id === input.rowId);
      const result = row && performanceResultToConfirm(row);
      if (!row || !result) throw new WorkflowError('这条记录暂无可以直接确认的结果。', 422);
      decisions = {...decisions, [row.id]: {
        ...(decisions[row.id] ?? {note: ''}),
        resultConfirmation: {basis: confirmationBasis(row), reviewedById: actor.id, reviewedAt: now.toISOString(), result},
      }};
    } else if (action === 'preview' || action === 'save' || action === 'finalize') {
      const submitted = action === 'finalize' ? view.decisions : input.decisions;
      validateDecisions(submitted, view.rows, view.agreementApplies, draftAdjustments(decisions));
      decisions = Object.fromEntries(Object.entries(submitted).filter(([, decision]) => decision.delayDayReviews?.length !== 0));
      for (const row of view.rows) {
        if (row.resultConfirmation) {
          decisions[row.id] = {...(decisions[row.id] ?? {note: ''}), resultConfirmation: row.resultConfirmation};
        }
      }
      baseline = current.baseline ?? null;
    }
    if (action === 'preview') return withSourcePostLinks(tx, view);
    if (action === 'agreement') {
      const {effectiveMonth, reference} = input.agreement;
      if (effectiveMonth < performanceMonth(now)) throw new WorkflowError('协议生效月份须为当前月份或未来月份。', 422);
      const latest = state.agreements.find(item => item.effectiveMonth === effectiveMonth);
      if (latest?.reference !== reference) {
        await tx.insert(operationsPerformanceAgreement).values({
          staffId: staff, effectiveMonth, reference, version: (latest?.version ?? 0) + 1, recordedBy: actor.id, recordedAt: now,
        });
      }
    }
    if (action === 'finalize' && current.snapshot) {
      await tx.insert(operationsPerformanceVersion).values({
        staffId: staff, month, version: (state.versions[0]?.version ?? 0) + 1, snapshot: current.snapshot,
        reviewedById: actor.id, reviewedByLabel: actor.name || actor.username, confirmedAt: now,
      });
    }
    const updated = {revision: revision + 1, decisions, baseline, updatedBy: actor.id, updatedAt: now,
      status: action === 'agreement' ? status : action === 'finalize' ? 'confirmed' as const : 'draft' as const};
    if (prior) await tx.update(operationsPerformanceDraft).set(updated).where(header(staff, month));
    else await tx.insert(operationsPerformanceDraft).values({staffId: staff, month, ...updated});
    return withSourcePostLinks(tx, (await workspace(tx, actor, month, staff, now)).view);
  });
}
