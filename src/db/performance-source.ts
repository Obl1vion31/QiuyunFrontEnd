import {createHash} from 'node:crypto';
import {asc, eq, inArray} from 'drizzle-orm';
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
import {delayResponsibilityLabels, delayStartsAt} from './schedule-rules.mjs';
import {performanceDelayClock, type DelaySettlement} from './performance-delay';
import {performanceDelayDayItems, performanceDelayReviewBasis, delayReviewResult} from './performance-delay-review';
import {adjacentMonth} from './monthly-plan-types';
import {effectiveCategoryName} from './content-config';
import {budgetHistory, readPromotionBudgetRecords} from './promotion-budget';
import {calculatePromotionBudget, promotionBudgetOverrides, promotionBudgetStartsOn, promotionBudgetType, resolvePromotionBudget} from './promotion-budget-rules';
import {businessDateTime} from '../scripts/business-date';
import {readVersionNotes} from './note-identities';
import {noteIdOn, noteLinkOn} from './note-identity-rules';
import {extractPublicationLink, publicationNoteId} from './publication-link.mjs';
import {readScheduleDependencies, type ScheduleDependency} from './schedule-dependency';
import {delayFen, fen, performanceRules, sourceObservation, yuan, type NonPromotionObservation, type PerformanceBaseline, type PerformanceObservation} from './performance-calculation';
import {budgetDecisionFor, performanceWasConfirmed} from './performance-review-state';
import type {PerformanceBudgetFacts, PerformanceDecision, PerformanceDelay, PerformancePendingDelivery, PerformanceRow, PerformanceSource} from './performance-types';

type Context = Awaited<ReturnType<typeof readPromotionContext>>;
type Campaign = Context['campaigns'][number];
type Daily = typeof s.operationsPromotionDailyMetric.$inferSelect;
type Stage = Pick<typeof s.operationsPromotionStage.$inferSelect, 'stageType' | 'startedOn' | 'endedOn' | 'outcome'>;
type Post = Awaited<ReturnType<typeof readPosts>>[number];
type Reason = typeof s.operationsScheduleDelayReason.$inferSelect;
type PlanHistory = typeof s.operationsSchedulePlanHistory.$inferSelect;
type PublicationEvent = typeof s.operationsPublicationEvent.$inferSelect;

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
    planRevision: s.operationsContentSchedule.planRevision, cancelledAt: s.operationsContentSchedule.cancelledAt,
    createdAt: s.operationsContentSchedule.createdAt, isPromoted: s.operationsContentSchedule.isPromoted,
  }).from(s.operationsContentSchedule)
    .innerJoin(s.operationsContentVersion, eq(s.operationsContentSchedule.contentVersionId, s.operationsContentVersion.id))
    .innerJoin(s.operationsContent, eq(s.operationsContentVersion.contentId, s.operationsContent.id))
    .innerJoin(s.operationsSubject, eq(s.operationsContentVersion.subjectId, s.operationsSubject.id))
    .leftJoin(s.operationsCategory, eq(s.operationsContentVersion.categoryId, s.operationsCategory.id));
}

/** 原帖入口按本次对照来源批量读取，作为资料入口独立于核算快照。 */
export async function readPerformanceSourcePostLinks(db: Database, rows: PerformanceRow[]) {
  const references = new Map<string, {scheduleId: string; promotion: boolean; date: string | undefined}>();
  for (const row of rows) {
    if (row.kind !== 'promotion' && row.kind !== 'non_promotion') continue;
    for (const source of row.sources) {
      const match = /^(promotion|non_promotion):([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i.exec(source.id);
      if (!match || match[1] !== row.kind) continue;
      references.set(source.id, {scheduleId: match[2], promotion: row.kind === 'promotion',
        date: source.date ?? source.label.match(/ · (\d{4}-\d{2}-\d{2})$/)?.[1]});
    }
  }
  if (!references.size) return {};
  const schedules = s.operationsContentSchedule;
  const scheduleIds = [...new Set([...references.values()].map(source => source.scheduleId))];
  const records = await db.select({id: schedules.id, versionId: schedules.contentVersionId,
    date: schedules.actualPublishAt, url: schedules.publicationUrl}).from(schedules)
    .where(inArray(schedules.id, scheduleIds));
  const byId = new Map(records.map(record => [record.id, record]));
  const versionIds = [...references.values()].flatMap(source => {
    const record = byId.get(source.scheduleId);
    return source.promotion && record ? [record.versionId] : [];
  });
  const notes = await readVersionNotes(db, versionIds);

  const links: Record<string, string> = {};
  for (const [id, source] of references) {
    const record = byId.get(source.scheduleId);
    const date = source.date ?? (record?.date && shanghaiDateKey(record.date));
    if (!record) continue;
    const stored = extractPublicationLink(record.url).url;
    const periods = source.promotion ? notes.get(record.versionId)?.periods : undefined;
    if (!date || !periods?.length) {
      if (stored) links[id] = stored;
      continue;
    }
    const dated = noteLinkOn(periods, date, stored);
    if (dated) {
      const url = extractPublicationLink(dated).url;
      if (url) links[id] = url;
      continue;
    }
    // 只有缺乏按期链接记录的旧版可以回读该排期的原始发布链接。
    const oldNote = noteIdOn(periods, date);
    const storedNote = publicationNoteId(stored);
    if (stored && !periods.some(period => period.effectiveOn || period.publicationUrl) &&
        (!oldNote || !storedNote || oldNote === storedNote)) links[id] = stored;
  }
  return links;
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
    .flatMap((post): NonPromotionObservation[] => {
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
        exposureCount: metric?.exposureCount ?? null, readCount: metric?.readCount ?? null,
        handout: post.categoryId?.includes('handout') ?? false,
        ...((node.type === 'day_7' || node.type === 'day_15') && post.mode === 'standard' &&
          !metric?.statisticsFrom && !metric?.statisticsScope ? {checkpoint: node.type} : {}),
        recordedAt: metric?.updatedAt.toISOString() ?? '',
      }];
    });
}

function recordedPublication(events: PublicationEvent[], actual: Date) {
  return events.findLast(event => event.before.actualPublishAt !== event.after.actualPublishAt &&
    new Date(event.after.actualPublishAt).getTime() === actual.getTime());
}

function delaySources(plans: PlanHistory[], reasons: Reason[], dependency?: ScheduleDependency): PerformanceSource[] {
  const demand = [
    ['最晚提需求', dependency?.requiredBy],
    ['提出需求', dependency?.proposedAt],
    ['收到需求', dependency?.receivedAt],
    ...(dependency?.supplements ?? []).map((date, i) => ['收到补充需求 ' + (i + 1), date] as const),
    ['催办', dependency?.followUpAt],
    ['报风险', dependency?.escalatedAt],
  ] as const;
  return [
    ...demand.flatMap(([label, date]) => date ? [{id: 'dependency:' + label, label, value: null, detail: businessDateTime(date)}] : []),
    ...(dependency?.note ? [{id: 'dependency:note', label: '需求备注', value: null, detail: dependency.note}] : []),
    ...plans.map(plan => ({
      id: plan.id, label: '改期 · ' + businessDateTime(plan.endedAt), value: null,
      detail: businessDateTime(plan.plannedPublishAt) + ' → ' + businessDateTime(plan.newPlannedPublishAt) + ' · ' + plan.reason,
    })),
    ...reasons.map(reason => ({
      id: reason.id, label: '原延期说明 · ' + shanghaiDateKey(reason.dueAt), value: null,
      detail: delayResponsibilityLabels[reason.responsibility] + ' · ' + reason.reason,
    })),
  ];
}

function scheduleRows(
  posts: Post[], history: PlanHistory[], reasons: Reason[], publications: PublicationEvent[],
  dependencies: Awaited<ReturnType<typeof readScheduleDependencies>>,
  month: string, decisions: Record<string, PerformanceDecision>, now: Date, staffId: string,
  {closedMonths, assigned}: DelaySettlement,
) {
  const monthEnd = monthStart(adjacentMonth(month, 1)).getTime();
  const plans = groupBy(history, item => item.scheduleId);
  const reasonsBySchedule = groupBy(reasons, item => item.scheduleId);
  const publicationBySchedule = groupBy(publications, item => item.scheduleId);
  const rows: PerformanceRow[] = [];
  const pendingDeliveries: PerformancePendingDelivery[] = [];
  for (const post of posts) {
    const scheduleMonth = performanceMonth(post.plannedPublishAt);
    const event = post.actualPublishAt && recordedPublication(publicationBySchedule.get(post.id) ?? [], post.actualPublishAt);
    const timing = {
      plannedAt: post.plannedPublishAt.toISOString(),
      cutoffAt: delayStartsAt(post.plannedPublishAt).toISOString(),
      actualAt: post.actualPublishAt?.toISOString() ?? null,
      registeredAt: event ? event.createdAt.toISOString() : null,
    };
    const actual = post.actualPublishAt && post.actualPublishAt <= now &&
      (!event || event.createdAt <= now) && (!post.cancelledAt || post.actualPublishAt < post.cancelledAt)
      ? post.actualPublishAt : null;
    const claim = assigned.get(post.id);
    if (!actual && !post.cancelledAt && post.createdAt.getTime() < monthEnd && post.plannedPublishAt.getTime() < monthEnd) {
      pendingDeliveries.push({...timing, scheduleId: post.id, title: post.title, group: postGroup(post), scheduleMonth});
    }
    if (claim ? claim.month !== month || claim.staffId !== staffId : !actual) continue;

    const actualMonth = actual ? performanceMonth(actual) : month;
    const closed = closedMonths.get(actualMonth);
    const backfill = !!(actual && closed && event && event.createdAt > closed && performanceMonth(event.createdAt) > actualMonth);
    const owningMonth = claim?.month ?? (backfill && event ? performanceMonth(event.createdAt) : actualMonth);
    if (owningMonth !== month) continue;

    const timeline = plans.get(post.id) ?? [];
    const clock = actual ? performanceDelayClock(post.plannedPublishAt, actual) : null;
    const days = clock?.days ?? 0;
    if (!days && !claim) continue;

    const sources = delaySources(timeline, reasonsBySchedule.get(post.id) ?? [], dependencies.get(post.id));
    if (event?.reason) sources.unshift({id: event.id, label: '更正发布时间', value: null, detail: event.reason});
    const facts = {
      ...timing, actualAt: actual?.toISOString() ?? null,
      month, backfill: backfill && month > actualMonth, lateMinutes: clock?.lateMinutes ?? 0, days,
    };
    const legacyBasis = createHash('sha256').update(JSON.stringify([facts, sources])).digest('hex');
    const basis = performanceDelayReviewBasis(post, timeline, reasonsBySchedule.get(post.id) ?? [], dependencies.get(post.id), event);
    const dayItems = actual && clock ? performanceDelayDayItems(clock, actual, post.planRevision, reasonsBySchedule.get(post.id) ?? []) : [];
    const id = 'delay:' + post.id;
    const saved = decisions[id];
    const state = delayReviewResult({days, basis, legacyBasis, dayItems}, saved);
    const decision = state.reviewed ? saved : undefined;
    const {chargedDays, unassignedDays} = state;
    const waivedDays = days - chargedDays - unassignedDays;
    const delay: PerformanceDelay = {...facts, basis, legacyBasis, dayItems, chargedDays, waivedDays, unassignedDays};
    rows.push({
      id, scheduleId: post.id, title: post.title, kind: 'delay', date: actual ? shanghaiDateKey(actual) : month + '-01',
      group: postGroup(post), metric: '延期核对', observed: null, benchmark: null, proposedRate: null, finalRate: null,
      amount: yuan(chargedDays * delayFen), status: actual ? 'ready' : 'pending',
      note: !actual ? '实发或排期已更正，本篇暂计 0 元。' :
        days === 0 ? '未产生计扣时段，扣款 0 元。' :
          unassignedDays > 0 ? `${unassignedDays} 天未登记归属，按 0 元试算。` :
            state.reviewed ? '按已保存的归属试算。' : '按已登记的归属试算。',
      sources, decision, delay,
    });
  }
  pendingDeliveries.sort((a, b) => a.plannedAt.localeCompare(b.plannedAt) || a.scheduleId.localeCompare(b.scheduleId));
  return {rows, pendingDeliveries};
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
    let monthlyTestFen = 0;
    let monthlyScaleFen = 0;
    let spendDays = 0;
    let checkedDays = 0;
    let uncappedScaling = false;
    let missingTest = false;
    let missingTotal = false;
    const monthItems = items.filter(item => item.metricDate.startsWith(month));
    const historical = monthItems.every(item => item.metricDate < promotionBudgetStartsOn);
    const facts: PerformanceBudgetFacts = {overspend: 0};
    let overspendFen = 0;
    for (const [date, day] of groupBy(items, item => item.metricDate)) {
      let testSpend = 0;
      let scaleSpend = 0;
      for (const item of day) {
        const value = fen(item.spend);
        if (item.stageTypeSnapshot === 'testing') testSpend += value;
        else scaleSpend += value;
      }
      const daySpend = testSpend + scaleSpend;
      totals.testSpentFen += testSpend;
      totals.scaleSpentFen += scaleSpend;
      totals.totalSpentFen += daySpend;
      if (!date.startsWith(month)) continue;
      monthlyTestFen += testSpend;
      monthlyScaleFen += scaleSpend;
      if (daySpend <= 0) continue;
      spendDays++;
      const cutoff = new Date(date + 'T23:59:59.999+08:00').toISOString();
      const amounts = historical
        ? promotionBudgetOverrides(acceptedHistory, cutoff, false)
        : resolvePromotionBudget(operationType, history, cutoff);
      if (!historical) {
        missingTest ||= testSpend > 0 && (operationType === 'promotion_only' || operationType === 'promotion_then_continuous') &&
          amounts.testPlanFen === null;
        missingTotal ||= operationType === 'promotion_then_continuous' && amounts.totalCapFen === null && day.some(item => {
          const publishedAt = byCampaign.get(item.campaignId)?.actualPublishAt;
          return fen(item.spend) > 0 && !!publishedAt && shanghaiDateKey(publishedAt) >= promotionBudgetStartsOn;
        });
      }
      const {testPlanFen, testCapFen, totalCapFen, totalRemainingFen} = calculatePromotionBudget(amounts, totals);
      let testOver = 0;
      let totalOver = 0;
      const testingChecked = testSpend > 0 && testCapFen !== null;
      if (testingChecked && testPlanFen !== null) {
        testOver = Math.min(testSpend, Math.max(0, totals.testSpentFen - testCapFen));
        if (testOver || !facts.test || facts.test.spent <= facts.test.limit) {
          facts.test = {date, plan: yuan(testPlanFen), limit: yuan(testCapFen), spent: yuan(totals.testSpentFen)};
        }
      }
      if (totalCapFen !== null && totalRemainingFen !== null) {
        totalOver = Math.min(daySpend, Math.max(0, -totalRemainingFen));
        if (totalOver || !facts.total || facts.total.spent <= facts.total.limit) {
          facts.total = {date, limit: yuan(totalCapFen), spent: yuan(totals.totalSpentFen)};
        }
      }
      if (totalCapFen !== null || testingChecked && scaleSpend === 0) checkedDays++;
      uncappedScaling ||= scaleSpend > 0 && totalCapFen === null;
      // 两个上限覆盖同一笔日消耗，且往月已经发生的超额不在本月重计。
      overspendFen += Math.max(testOver, totalOver);
    }
    facts.overspend = yuan(overspendFen);
    const over = overspendFen > 0;
    const budgetAt = new Date(monthStart(adjacentMonth(month, 1)).getTime() - 1).toISOString();
    const budget = resolvePromotionBudget(operationType, history, budgetAt);
    const warning = [
      missingTest ? '有测试消耗，尚未登记测试预算' : '',
      missingTotal ? '有投放消耗，尚未登记整帖预算' : '',
      over ? '本月投放超过当日适用额度' : '',
    ].filter(Boolean).join('。') || undefined;
    const withinBudget = checkedDays > 0 && checkedDays === spendDays;
    const budgetCoverage = !spendDays || withinBudget ? undefined :
      !historical && operationType === 'promotion_only' && uncappedScaling ? 'scaling_without_limit' :
      facts.test || facts.total ? 'partial' : 'no_effective_budget';
    const spent = monthlyTestFen + monthlyScaleFen;
    const id = 'budget:' + post.contentId;
    const decision = decisions[id];
    const recorded = budgetDecisionFor(decision);
    const hasNotice = decision?.budgetDecision ? !!decision.budgetNotice : !!decision?.decisionEvidence;
    const deductionMissing: NonNullable<PerformanceRow['budgetDeductionMissing']> = [];
    if (recorded !== 'no_deduction' && (over || recorded === 'deduct')) {
      if (!agreementApplies) deductionMissing.push('agreement');
      if (!decision?.agreementScope) deductionMissing.push('scope');
      if (!hasNotice) deductionMissing.push('notice');
    }
    const eligible = recorded === 'deduct' && deductionMissing.length === 0;
    const amount = eligible && decision?.extraAmount ? Math.min(spent, fen(decision.extraAmount)) : 0;
    const planned = [
      ['测试预算', budget.testPlanFen], ['整帖总额', budget.totalCapFen],
      ['累计测试', totals.testSpentFen], ['累计放量', totals.scaleSpentFen], ['累计消耗', totals.totalSpentFen],
    ] as const;
    return {
      id, scheduleId: post.id, title: post.title, kind: 'budget', date: monthItems[0].metricDate, group: postGroup(post),
      metric: '本月实际花费（元）', observed: yuan(spent), benchmark: null, proposedRate: null, finalRate: null,
      amount: yuan(amount), status: !recorded && warning ? 'pending' : 'ready',
      budgetSpend: {testing: yuan(monthlyTestFen), scaling: yuan(monthlyScaleFen)},
      budgetCoverage,
      budgetCheck: warning ? undefined : withinBudget ? 'within_budget' : 'record_only',
      budgetMissing: missingTest && missingTotal ? 'both' : missingTest ? 'test' : missingTotal ? 'total' : undefined,
      budgetOver: over || undefined,
      budgetDeductionMissing: deductionMissing.length > 0 ? deductionMissing : undefined,
      budgetFacts: facts.test || facts.total ? facts : undefined,
      note: recorded === 'no_deduction' ? '本笔不扣。' :
        recorded === 'deduct' ? (amount > 0 ? '本月试算已计入扣款。' : '已记录拟扣金额。') :
        warning ?? (withinBudget ? '未超预算。' : '本月花费已登记。'),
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

function enrichFrozenHistory(frozen: PerformanceBaseline[], historical: PerformanceBaseline[]) {
  const historyById = new Map(historical.map(row => [row.id, row]));
  return frozen.map(row => {
    if (row.kind !== 'non_promotion' || (row.checkpoint && row.exposureCount !== undefined && row.readCount !== undefined)) return row;
    const current = historyById.get(row.id);
    // 只从同一次登记补读字段，防止后来的更正悄悄改变月初样本。
    if (current?.kind !== 'non_promotion' || current.recordedAt !== row.recordedAt ||
      current.date !== row.date || current.from !== row.from || current.window !== row.window ||
      current.click !== row.click || current.reading !== row.reading) return row;
    return {...row, checkpoint: row.checkpoint ?? current.checkpoint,
      exposureCount: row.exposureCount === undefined ? current.exposureCount : row.exposureCount,
      readCount: row.readCount === undefined ? current.readCount : row.readCount};
  });
}

export async function readPerformanceSources(
  db: Database, month: string, decisions: Record<string, PerformanceDecision>,
  frozenBaseline: PerformanceBaseline[] | null, now: Date, agreementApplies = false,
  staffId = '', settlement: DelaySettlement = {closedMonths: new Map(), assigned: new Map()},
) {
  const [allPosts, history, reasons, daily, context, stages, plans, custom, metrics, events, publications] = await Promise.all([
    readPosts(db), db.select().from(s.operationsSchedulePlanHistory).orderBy(asc(s.operationsSchedulePlanHistory.revision)),
    db.select().from(s.operationsScheduleDelayReason).orderBy(asc(s.operationsScheduleDelayReason.dueAt), asc(s.operationsScheduleDelayReason.id)), db.select().from(s.operationsPromotionDailyMetric).orderBy(asc(s.operationsPromotionDailyMetric.metricDate)),
    readPromotionContext(db), db.select().from(s.operationsPromotionStage).orderBy(asc(s.operationsPromotionStage.startedOn)),
    db.select().from(s.operationsNonPromotionReviewPlan), db.select().from(s.operationsNonPromotionCustomCheckpoint),
    db.select().from(s.operationsContentPerformanceMetric),
    db.select().from(s.operationsNonPromotionCheckpointEvent).orderBy(asc(s.operationsNonPromotionCheckpointEvent.sequence)),
    db.select().from(s.operationsPublicationEvent).orderBy(asc(s.operationsPublicationEvent.revision)),
  ]);
  const [dependencies, budgets] = await Promise.all([
    readScheduleDependencies(db, allPosts.map(post => post.id)),
    budgetRows(db, allPosts, daily, context, month, decisions, agreementApplies),
  ]);
  const {rows: delays, pendingDeliveries} = scheduleRows(allPosts, history, reasons, publications, dependencies, month, decisions, now, staffId, settlement);
  const posts = allPosts.filter(post => !post.cancelledAt);
  const observations = [...promotionObservations(posts, context, daily, stages, shanghaiDateKey(now)),
    ...nonPromotionObservations(posts, plans, custom, metrics, events, context, now)];
  const complete = earliestDistinct(observations.filter(row => row.window !== 'pending'));
  const observed = new Set(complete.map(row => row.contentId));
  const pending = earliestDistinct(observations.filter(row => row.window === 'pending' && !observed.has(row.contentId)));
  const start = month + '-01';
  const lower = adjacentMonth(month, -3) + '-01';
  const freezeBefore = monthStart(month).toISOString();
  const historical = complete.filter(row => row.date >= lower && row.date < start && row.recordedAt !== '');
  const saved = frozenBaseline ? enrichFrozenHistory(frozenBaseline, historical) : historical.filter(row => row.recordedAt < freezeBefore);
  const strictBaseline = saved.filter(row => row.recordedAt < freezeBefore);
  const today = shanghaiDateKey(now);
  const savedIds = new Set(saved.map(row => row.id));
  const backfills = historical.filter(row => row.recordedAt >= freezeBefore && !savedIds.has(row.id));
  const trial = !agreementApplies && month === performanceRules.trialReferenceMonth && month < today.slice(0, 7)
    ? {pool: [...saved, ...backfills].filter((row): row is NonPromotionObservation => row.kind === 'non_promotion'), freezeBefore}
    : undefined;
  const current = [...complete, ...pending].filter(row => row.date.startsWith(month));
  const quality = current.map(row => {
    const calculated = sourceObservation(row, strictBaseline, decisions[row.id], trial);
    if (row.window === 'pending' || row.date >= today) {
      calculated.missing = false;
      calculated.note = '观察节点尚未到期。';
    }
    return calculated;
  });
  const monthBySchedule = new Map(allPosts.map(post => [post.id, performanceMonth(post.plannedPublishAt)]));
  const rows = [...quality, ...delays, ...budgets].map(row => ({
    ...row, scheduleMonth: monthBySchedule.get(row.scheduleId), humanConfirmed: performanceWasConfirmed(row) || undefined,
  })).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const proposedQuality = current.map(row => {
    const decision = decisions[row.id];
    const target = decision?.leadTarget ? {note: '', leadTarget: decision.leadTarget} : undefined;
    return sourceObservation(row, strictBaseline, target, trial);
  });
  const proposedDelays = delays.map(row => {
    const delay = row.delay!;
    const {chargedDays, unassignedDays} = delayReviewResult(delay);
    return {...row, decision: undefined, amount: yuan(chargedDays * delayFen),
      delay: {...delay, chargedDays, unassignedDays, waivedDays: delay.days - chargedDays - unassignedDays}};
  });
  const proposedRows = [...proposedQuality, ...proposedDelays];
  const accepted = new Set(quality.flatMap(row => row.decision?.trialSourceIds ?? []));
  const acceptedReferences = trial?.pool.filter(row => accepted.has(row.id)) ?? [];
  const baselineById = new Map([...saved, ...acceptedReferences].map(row => [row.id, row]));
  return {rows, pendingDeliveries, baseline: [...baselineById.values()], proposedRows};
}
