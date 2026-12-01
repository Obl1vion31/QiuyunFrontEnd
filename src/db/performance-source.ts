import {asc, eq} from 'drizzle-orm';
import type {Database} from './client';
import * as s from './schema';
import {readPromotionContext} from './promotion-pauses';
import {promotionStateOn} from './promotion-state.mjs';
import {testingCycleOn, testingCycles} from './promotion-cycles.mjs';
import {requiredPromotionStage} from './promotion-review-required';
import {anchorReviewPosts} from './non-promotion-plan';
import {reviewNodes} from './non-promotion-nodes';
import {addDays} from './stage-review-rules.mjs';
import {nextDateKey, shanghaiDateKey} from './promotion-rules.mjs';
import {delayDays, delayStartsAt} from './schedule-rules.mjs';
import {adjacentMonth} from './monthly-plan-types';
import {effectiveCategoryName} from './content-config';
import {budgetHistory, readPromotionBudgetRecords} from './promotion-budget';
import {calculatePromotionBudget, presetPromotionBudget, promotionBudgetOverrides, promotionBudgetStartsOn, promotionBudgetType, resolvePromotionBudget} from './promotion-budget-rules';
import {businessDateTime} from '../scripts/business-date';
import {readScheduleDependencies} from './schedule-dependency';
import {delayFen, fen, sourceObservation, yuan, type PerformanceBaseline, type PerformanceObservation} from './performance-calculation';
import type {PerformanceDecision, PerformanceRow, PerformanceSource} from './performance-types';

type Context = Awaited<ReturnType<typeof readPromotionContext>>;
type Campaign = Context['campaigns'][number];
type Daily = typeof s.operationsPromotionDailyMetric.$inferSelect;
type Stage = Pick<typeof s.operationsPromotionStage.$inferSelect, 'stageType' | 'startedOn' | 'endedOn' | 'outcome'>;
type Post = Awaited<ReturnType<typeof readPosts>>[number];
type Reason = typeof s.operationsScheduleDelayReason.$inferSelect;
type PlanHistory = typeof s.operationsSchedulePlanHistory.$inferSelect;

function groupBy<T, K>(rows: T[], key: (row: T) => K) {
  const values = new Map<K, T[]>();
  for (const row of rows) {
    const id = key(row);
    const group = values.get(id);
    if (group) group.push(row);
    else values.set(id, [row]);
  }
  return values;
}
const monthStart = (month: string) => new Date(month + '-01T00:00:00+08:00');
const minDate = (values: string[]) => values.sort()[0];
const iso = (value: Date | null | undefined) => value?.toISOString();
export const performanceMonth = (now = new Date()) => shanghaiDateKey(now).slice(0, 7);

function readPosts(db: Database) {
  return db.select({
    id: s.operationsContentSchedule.id, contentId: s.operationsContentVersion.contentId,
    title: s.operationsContentVersion.contentName, versionNumber: s.operationsContentVersion.versionNumber,
    subjectId: s.operationsContentVersion.subjectId, categoryId: s.operationsContentVersion.categoryId,
    subjectName: s.operationsSubject.name,
    categoryName: effectiveCategoryName(s.operationsContentVersion.subjectId, s.operationsContentVersion.categoryId, s.operationsCategory.name),
    role: s.operationsContent.contentRole, operationType: s.operationsContent.operationType,
    actualPublishAt: s.operationsContentSchedule.actualPublishAt,
    plannedPublishAt: s.operationsContentSchedule.plannedPublishAt,
    planEffectiveAt: s.operationsContentSchedule.planEffectiveAt,
    planRevision: s.operationsContentSchedule.planRevision, cancelledAt: s.operationsContentSchedule.cancelledAt,
    createdAt: s.operationsContentSchedule.createdAt, isPromoted: s.operationsContentSchedule.isPromoted,
  }).from(s.operationsContentSchedule)
    .innerJoin(s.operationsContentVersion, eq(s.operationsContentSchedule.contentVersionId, s.operationsContentVersion.id))
    .innerJoin(s.operationsContent, eq(s.operationsContentVersion.contentId, s.operationsContent.id))
    .innerJoin(s.operationsSubject, eq(s.operationsContentVersion.subjectId, s.operationsSubject.id))
    .leftJoin(s.operationsCategory, eq(s.operationsContentVersion.categoryId, s.operationsCategory.id));
}

function postGroup(post: Post) {
  return [post.subjectName, post.categoryName].filter(Boolean).join(' · ');
}

function cohort(post: Post) {
  const role = ['score-release', 'first-analysis'].includes(post.categoryId ?? '') ? post.role : null;
  return [post.subjectId, post.categoryId ?? '', role ?? ''].join(':');
}

function observation(post: Post, kind: PerformanceObservation['kind'], date: string, window: string, from: string) {
  return {
    id: kind + ':' + post.id, scheduleId: post.id, contentId: post.contentId, title: post.title,
    date, group: postGroup(post), cohort: cohort(post), window, from,
  };
}

function firstPromotionWindow(campaign: Campaign, context: Context, stages: Stage[], daily: Daily[], today: string) {
  const testing = stages.filter(stage => stage.stageType === 'testing');
  const scaling = stages.filter(stage => stage.stageType === 'scaling').sort((a, b) => a.startedOn.localeCompare(b.startedOn));
  for (const cycle of testingCycles(campaign, context, today) as Array<{startedOn: string; endedOn: string | null}>) {
    const inCycle = (date: string) => date >= cycle.startedOn && (!cycle.endedOn || date <= cycle.endedOn);
    const stageEnd = testing.filter(stage => stage.endedOn && inCycle(stage.startedOn) &&
      ['start_scaling', 'test_discarded', 'ended', 'test_pending'].includes(stage.outcome ?? '')).at(-1);
    const closing = daily.find(metric => metric.recordKind !== 'test_residual' &&
      metric.stageTypeSnapshot === 'testing' && inCycle(metric.metricDate) &&
      ['test_pending', 'test_discarded', 'start_scaling'].includes(metric.reviewDecision));
    const through = stageEnd?.endedOn ?? closing?.metricDate ?? null;
    if (through) return {from: cycle.startedOn, through, kind: 'testing' as const, emptyRun: stageEnd?.outcome === 'test_discarded' || closing?.reviewDecision === 'test_discarded'};
  }
  if (!scaling.length) return null;
  const start = scaling[0].startedOn;
  const last = scaling.find(stage => stage.endedOn && ['formal_discarded', 'ended'].includes(stage.outcome ?? ''));
  const through = minDate([last?.endedOn ?? '9999-12-31', addDays(start, 13)]);
  if (through >= today) return null;
  return {from: start, through, kind: 'scaling' as const, emptyRun: false};
}

function promotionObservations(posts: Post[], context: Context, daily: Daily[], storedStages: typeof s.operationsPromotionStage.$inferSelect[], today: string) {
  const postsById = new Map(posts.map(post => [post.id, post]));
  const metricsByCampaign = groupBy(daily, metric => metric.campaignId);
  const stagesByCampaign = groupBy(storedStages, stage => stage.campaignId);
  const values: PerformanceObservation[] = [];
  for (const campaign of context.campaigns) {
    const post = postsById.get(campaign.scheduleId);
    if (!post?.actualPublishAt || shanghaiDateKey(post.actualPublishAt) > today) continue;
    const replay = promotionStateOn(campaign, context, today);
    const stages = replay?.stages.length ? replay.stages : stagesByCampaign.get(campaign.id) ?? [];
    const facts = metricsByCampaign.get(campaign.id) ?? [];
    const window = firstPromotionWindow(campaign, context, stages, facts, today);
    if (!window) {
      const activeOn = replay?.stages[0]?.startedOn ?? campaign.startedOn;
      values.push({...observation(post, 'promotion', activeOn, 'pending', activeOn), kind: 'promotion',
        stage: 'testing', spendFen: null, leads: null, recordedAt: '', emptyRun: false});
      continue;
    }
    const entries = facts.filter(metric => metric.metricDate >= window.from && metric.metricDate <= window.through &&
      metric.stageTypeSnapshot === window.kind && metric.recordKind !== 'test_residual' &&
      (window.kind !== 'testing' || (metric.sourceStageStartedOn ?? testingCycleOn(campaign, context, metric.metricDate)?.startedOn) === window.from));
    const dates = new Set(entries.map(metric => metric.metricDate));
    let missing = window.through >= today || !entries.length;
    for (let date = window.from; !missing && date <= window.through; date = nextDateKey(date)) {
      if (requiredPromotionStage(campaign, context, date) === window.kind && !dates.has(date)) missing = true;
    }
    const duration = (Date.parse(window.through) - Date.parse(window.from)) / 86400000 + 1;
    values.push({
      ...observation(post, 'promotion', window.through, window.kind + ':' + duration, window.from),
      kind: 'promotion', stage: window.kind,
      spendFen: missing ? null : entries.reduce((sum, metric) => sum + fen(metric.spend), 0),
      leads: missing ? null : entries.reduce((sum, metric) => sum + metric.actualLeadCount, 0),
      open: missing ? undefined : entries.reduce((sum, metric) => sum + metric.actualOpenCount, 0),
      emptyRun: window.emptyRun,
      recordedAt: entries.map(metric => metric.updatedAt.toISOString()).sort().at(-1) ?? '',
    });
  }
  return values;
}

function nonPromotionObservations(
  posts: Post[], plans: typeof s.operationsNonPromotionReviewPlan.$inferSelect[],
  custom: typeof s.operationsNonPromotionCustomCheckpoint.$inferSelect[],
  metrics: typeof s.operationsContentPerformanceMetric.$inferSelect[],
  events: typeof s.operationsNonPromotionCheckpointEvent.$inferSelect[],
  context: Context, now: Date,
) {
  const today = shanghaiDateKey(now);
  const metricByNode = new Map(metrics.map(metric => [metric.scheduleId + ':' + metric.checkpointType, metric]));
  const skipByNode = new Map(events.map(event => [event.scheduleId + ':' + event.checkpointType, event.action]));
  return anchorReviewPosts(posts.filter(post => post.actualPublishAt && post.actualPublishAt <= now), plans, context, today, now)
    .flatMap(post => {
      if (!post.reviewActive || post.isPromoted || post.operationType === 'promotion_then_continuous') return [];
      const nodes = reviewNodes(post.actualPublishAt, post.enabledPlan, custom.filter(node => node.contentId === post.contentId && node.scheduleId === post.id));
      const node = nodes[0];
      if (!node) return [];
      const key = post.id + ':' + node.type;
      if (skipByNode.get(key) === 'skip') return [];
      const metric = metricByNode.get(key);
      const date = metric?.recordedThrough ?? node.dueOn;
      const length = (Date.parse(date) - Date.parse(node.publishedOn)) / 86400000;
      const kind = 'non_promotion' as const;
      return [{
        ...observation(post, kind, date, post.mode + ':' + length, node.publishedOn), kind,
        click: metric?.clickRate == null ? null : Number(metric.clickRate),
        reading: metric?.threeSecondReadRate == null ? null : Number(metric.threeSecondReadRate),
        handout: post.categoryId?.includes('handout') ?? false,
        recordedAt: metric?.updatedAt.toISOString() ?? '',
      }];
    });
}

export function delayIntervals(
  post: Pick<Post, 'plannedPublishAt' | 'planEffectiveAt' | 'cancelledAt' | 'actualPublishAt' | 'planRevision'>,
  history: Array<Pick<PlanHistory, 'revision' | 'effectiveAt' | 'plannedPublishAt' | 'endedAt'>>,
  now: Date,
) {
  const through = Math.min(now.getTime(), post.actualPublishAt?.getTime() ?? Infinity, post.cancelledAt?.getTime() ?? Infinity);
  return [
    ...history.map(item => ({revision: item.revision, plannedAt: item.plannedPublishAt, effectiveAt: item.effectiveAt, cap: item.endedAt.getTime() - 1})),
    {revision: post.planRevision, plannedAt: post.plannedPublishAt, effectiveAt: post.planEffectiveAt, cap: Infinity},
  ].map(item => ({
    ...item, first: delayStartsAt(item.plannedAt, item.effectiveAt),
    through: new Date(Math.min(through, item.cap)),
  })).filter(item => item.first <= item.through).sort((a, b) => a.first.getTime() - b.first.getTime());
}

function scheduleRows(
  posts: Post[], history: PlanHistory[], reasons: Reason[],
  dependencies: Awaited<ReturnType<typeof readScheduleDependencies>>,
  month: string, decisions: Record<string, PerformanceDecision>, now: Date,
) {
  const end = new Date(monthStart(adjacentMonth(month, 1)).getTime() - 1);
  const start = monthStart(month);
  const cutoff = new Date(Math.min(end.getTime(), now.getTime()));
  const historyBySchedule = groupBy(history, item => item.scheduleId);
  const reasonsBySchedule = groupBy(reasons, item => item.scheduleId);
  const rows: PerformanceRow[] = [];
  const deliveries: Array<{id: string; actual: boolean}> = [];
  for (const post of posts) {
    const timeline = historyBySchedule.get(post.id) ?? [];
    // 用月末当时的排期归属核对整月交付，避免后来改期改写旧月份。
    const last = [...timeline].sort((a, b) => a.endedAt.getTime() - b.endedAt.getTime()).find(item => item.endedAt > cutoff);
    const planned = last?.plannedPublishAt ?? post.plannedPublishAt;
    if (post.createdAt <= cutoff && (!post.cancelledAt || post.cancelledAt > cutoff) && planned >= start && planned <= end) {
      deliveries.push({id: post.id, actual: !!post.actualPublishAt && post.actualPublishAt <= cutoff});
    }
    const intervals = delayIntervals(post, timeline, now);
    if (!intervals.length || performanceMonth(intervals[0].first) !== month) continue;
    const due = intervals.filter(item => item.first <= cutoff).flatMap(item =>
      delayDays(item.plannedAt, new Date(Math.min(item.through.getTime(), cutoff.getTime())), item.effectiveAt)
        .map(day => ({...day, revision: item.revision})));
    const recordedByDay = new Map((reasonsBySchedule.get(post.id) ?? []).map(reason => [reason.planRevision + ':' + reason.dayNumber, reason]));
    const missing = due.some(day => !recordedByDay.has(day.revision + ':' + day.dayNumber));
    const recorded = due.flatMap(day => {
      const reason = recordedByDay.get(day.revision + ':' + day.dayNumber);
      return reason ? [{day, reason}] : [];
    });
    const internal = recorded.length > 0 && recorded.every(item => item.reason.responsibility === 'self');
    const external = recorded.length > 0 && recorded.every(item => ['external', 'requester'].includes(item.reason.responsibility));
    const dependency = dependencies.get(post.id);
    const id = 'delay:' + post.id;
    const decision = decisions[id];
    const acknowledged = !!(decision?.attribution && decision.note && decision.decisionEvidence);
    const attribution = acknowledged ? decision.attribution : !missing && post.actualPublishAt && external ? 'external' : undefined;
    const sourceLabels: PerformanceSource[] = recorded.map(({day, reason}) => ({
      id: reason.id,
      label: shanghaiDateKey(day.dueAt) + ' · ' + ({self: '运营原因', external: '非运营原因', requester: '需求方原因', unknown: '待核对'})[reason.responsibility],
      value: null,
      detail: reason.reason,
    }));
    const dependencySources = [
      ['最晚提需求', dependency?.requiredBy], ['已提需求', dependency?.proposedAt],
      ['催办', dependency?.followUpAt], ['报风险', dependency?.escalatedAt],
    ] as const;
    for (const [label, date] of dependencySources) if (date) sourceLabels.push({id: 'dependency:' + label, label: label + ' · ' + businessDateTime(date), value: null});
    if (dependency?.note) sourceLabels.push({id: 'dependency:note', label: '需求协作记录', value: null, detail: dependency.note});
    const status = missing || !attribution || (!post.actualPublishAt && !acknowledged) ? 'pending' : 'ready';
    rows.push({
      id, scheduleId: post.id, title: post.title, kind: 'delay', date: shanghaiDateKey(intervals[0].first),
      group: postGroup(post), metric: '首次达到延期门槛', observed: null, benchmark: null,
      proposedRate: null, finalRate: null,
      amount: status === 'ready' && attribution === 'operator' ? yuan(delayFen) : 0,
      status, missing, note: missing ? '请先补齐已经到期的逐日延期记录。' :
        status === 'pending' ? internal ? '逐日记录为运营原因，请核对证据后确认。' : '请核对发帖登记和责任依据。' :
        attribution === 'operator' ? '纯运营责任' : attribution === 'mixed' ? '已核对为混合责任' : '非运营责任',
      sources: sourceLabels, dependencyDeadline: iso(dependency?.requiredBy), decision,
    });
  }
  const charged = new Set(rows.filter(row => row.amount > 0).map(row => row.scheduleId));
  const zeroDelivery = deliveries.length > 0 && deliveries.every(item => !item.actual && charged.has(item.id));
  return {rows, zeroDelivery};
}

async function budgetRows(
  db: Database, posts: Post[], daily: Daily[], context: Context, month: string,
  decisions: Record<string, PerformanceDecision>, agreementApplies: boolean,
) {
  const bySchedule = new Map(posts.map(post => [post.id, post]));
  const byCampaign = new Map(context.campaigns.map(campaign => [campaign.id, bySchedule.get(campaign.scheduleId)]));
  const groups = new Map<string, {post: Post; items: Daily[]}>();
  for (const metric of daily) {
    if (metric.metricDate > month + '-31') continue;
    const post = byCampaign.get(metric.campaignId);
    if (!post) continue;
    let group = groups.get(post.contentId);
    if (!group) { group = {post, items: []}; groups.set(post.contentId, group); }
    group.items.push(metric);
  }
  const monthGroups = [...groups.values()].filter(group => group.items.some(item => item.metricDate.startsWith(month)));
  const budgets = await readPromotionBudgetRecords(db, monthGroups.map(group => group.post.contentId));
  return monthGroups.map(({post, items}): PerformanceRow => {
    const config = budgets.get(post.contentId);
    const history = budgetHistory(config);
    const acceptedHistory = history.filter(change => change.reason.trim());
    const totals = {testSpentFen: 0, scaleSpentFen: 0, totalSpentFen: 0};
    const operationType = promotionBudgetType(post.operationType, true);
    const preset = presetPromotionBudget(operationType);
    let spent = 0;
    let over = false;
    let missingTest = false;
    let missingTotal = false;
    const monthItems = items.filter(item => item.metricDate.startsWith(month));
    const historical = monthItems.every(item => item.metricDate < promotionBudgetStartsOn);
    for (const item of items) {
      const value = fen(item.spend);
      const testing = item.stageTypeSnapshot === 'testing';
      totals.totalSpentFen += value;
      if (testing) totals.testSpentFen += value;
      else totals.scaleSpentFen += value;
      if (!item.metricDate.startsWith(month)) continue;
      spent += value;
      if (value <= 0) continue;
      const cutoff = new Date(item.metricDate + 'T23:59:59.999+08:00').toISOString();
      const amounts = historical
        ? promotionBudgetOverrides(acceptedHistory, cutoff, false)
        : resolvePromotionBudget(operationType, history, cutoff);
      if (!historical) {
        missingTest ||= testing && preset.testPlanFen !== null && amounts.testPlanFen === null;
        const publishedAt = byCampaign.get(item.campaignId)?.actualPublishAt;
        missingTotal ||= operationType === 'promotion_then_continuous' && amounts.totalCapFen === null &&
          !!publishedAt && shanghaiDateKey(publishedAt) >= promotionBudgetStartsOn;
      }
      const relevant = calculatePromotionBudget(amounts, totals);
      const remaining = testing ? relevant.testRemainingFen : relevant.scaleRemainingFen;
      over ||= remaining !== null && remaining < 0;
    }
    const budgetAt = new Date(monthStart(adjacentMonth(month, 1)).getTime() - 1).toISOString();
    const entered = resolvePromotionBudget(operationType, history, budgetAt);
    const referenceTest = historical && entered.testPlanFen === null;
    const referenceTotal = historical && entered.totalCapFen === null;
    const budget = calculatePromotionBudget({
      ...entered,
      testPlanFen: referenceTest ? preset.testPlanFen : entered.testPlanFen,
      totalCapFen: referenceTotal ? preset.totalCapFen : entered.totalCapFen,
    }, totals);
    const warning = [
      missingTest ? '有测试消耗，尚未登记测试预算' : '',
      missingTotal ? '有投放消耗，尚未登记整帖预算' : '',
      over ? '本月投放超过当日适用额度' : '',
    ].filter(Boolean).join('。') || undefined;
    const id = 'budget:' + post.contentId;
    const decision = decisions[id];
    const checked = !!decision?.confirmed && !!decision.note;
    const amount = agreementApplies && checked && decision.extraAmount && decision.decisionEvidence && decision.agreementScope
      ? Math.min(spent, fen(decision.extraAmount)) : 0;
    const planned = [
      [referenceTest ? '参考测试计划' : '测试计划', budget.testPlanFen],
      [referenceTest ? '参考测试上限' : '测试上限', budget.testCapFen],
      ['放量额度', budget.scaleCapFen], [referenceTotal ? '参考整帖总额' : '整帖总额', budget.totalCapFen],
      ['累计测试', budget.testSpentFen], ['累计放量', budget.scaleSpentFen], ['累计消耗', budget.totalSpentFen],
    ] as const;
    return {
      id, scheduleId: post.id, title: post.title, kind: 'budget', date: monthItems[0].metricDate, group: postGroup(post),
      metric: '本月已登记消耗（元）', observed: yuan(spent), benchmark: null, proposedRate: null, finalRate: null,
      amount: yuan(amount), status: !checked && warning ? 'pending' : 'ready',
      note: checked && decision.extraAmount ? (amount > 0 ? '已按生效协议计入可控超支。' : '已确认费用，留作复盘。') :
        warning ?? (historical ? '保留历史消耗，参考预算供对照。' : '已按登记额度核对投放消耗。'),
      sources: planned.flatMap(([label, value]) => value == null ? [] : [{id: 'budget:' + label, label, value: yuan(value)}]),
      decision, warning,
    };
  });
}

function earliestDistinct<T extends {date: string; contentId: string}>(observations: T[]) {
  const seen = new Set<string>();
  return observations.sort((a, b) => a.date.localeCompare(b.date)).filter(row => {
    if (seen.has(row.contentId)) return false;
    seen.add(row.contentId);
    return true;
  });
}

export async function readPerformanceSources(
  db: Database, month: string, decisions: Record<string, PerformanceDecision>,
  frozenBaseline: PerformanceBaseline[] | null, now: Date, agreementApplies = false,
) {
  const [allPosts, history, reasons, daily, context, stages, plans, custom, metrics, events] = await Promise.all([
    readPosts(db), db.select().from(s.operationsSchedulePlanHistory),
    db.select().from(s.operationsScheduleDelayReason), db.select().from(s.operationsPromotionDailyMetric).orderBy(asc(s.operationsPromotionDailyMetric.metricDate)),
    readPromotionContext(db), db.select().from(s.operationsPromotionStage).orderBy(asc(s.operationsPromotionStage.startedOn)),
    db.select().from(s.operationsNonPromotionReviewPlan), db.select().from(s.operationsNonPromotionCustomCheckpoint),
    db.select().from(s.operationsContentPerformanceMetric),
    db.select().from(s.operationsNonPromotionCheckpointEvent).orderBy(asc(s.operationsNonPromotionCheckpointEvent.sequence)),
  ]);
  const [dependencies, budgets] = await Promise.all([
    readScheduleDependencies(db, allPosts.map(post => post.id)),
    budgetRows(db, allPosts, daily, context, month, decisions, agreementApplies),
  ]);
  const {rows: delays, zeroDelivery} = scheduleRows(allPosts, history, reasons, dependencies, month, decisions, now);
  const posts = allPosts.filter(post => !post.cancelledAt);
  const observations = [...promotionObservations(posts, context, daily, stages, shanghaiDateKey(now)),
    ...nonPromotionObservations(posts, plans, custom, metrics, events, context, now)];
  const complete = earliestDistinct(observations.filter(row => row.window !== 'pending'));
  const observed = new Set(complete.map(row => row.contentId));
  const pending = earliestDistinct(observations.filter(row => row.window === 'pending' && !observed.has(row.contentId)));
  const start = month + '-01';
  const lower = adjacentMonth(month, -3) + '-01';
  const freezeBefore = monthStart(month).toISOString();
  const baseline = frozenBaseline ?? complete.filter(row => row.date >= lower && row.date < start &&
    row.recordedAt !== '' && row.recordedAt < freezeBefore);
  const current = [...complete, ...pending].filter(row => row.date.startsWith(month));
  const quality = current.map(row => {
    const calculated = sourceObservation(row, baseline, decisions[row.id]);
    if (row.window === 'pending' || row.date >= shanghaiDateKey(now)) {
      calculated.missing = false;
      calculated.note = '观察节点尚未到期。';
    }
    return calculated;
  });
  const monthBySchedule = new Map(allPosts.map(post => [post.id, performanceMonth(post.plannedPublishAt)]));
  const rows = [...quality, ...delays, ...budgets].map(row => ({...row, scheduleMonth: monthBySchedule.get(row.scheduleId)})).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const proposedQuality = current.map(row => {
    const decision = decisions[row.id];
    const target = decision?.leadTarget ? {note: '', leadTarget: decision.leadTarget} : undefined;
    return sourceObservation(row, baseline, target);
  });
  return {rows, zeroDelivery, baseline, proposedQuality};
}
