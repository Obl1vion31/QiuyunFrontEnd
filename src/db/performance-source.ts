import {createHash} from 'node:crypto';
import {asc, desc, eq, inArray} from 'drizzle-orm';
import type {Database} from './client';
import * as s from './schema';
import {readPromotionContext} from './promotion-pauses';
import {promotionStateOn} from './promotion-state.mjs';
import {requiredPromotionStage} from './promotion-review-required';
import {anchorReviewPosts} from './non-promotion-plan';
import {reviewNodes} from './non-promotion-nodes';
import {nextDateKey, shanghaiDateKey} from './promotion-rules.mjs';
import {delayResponsibilityLabels, delayStartsAt} from './schedule-rules.mjs';
import {performanceDelayClock, type DelaySettlement} from './performance-delay';
import {performanceDelayDayItems, performanceDelayReviewBasis, delayReviewResult} from './performance-delay-review';
import {adjacentMonth} from './monthly-plan-types';
import {subjectLabel, effectiveCategoryName} from './content-config';
import {budgetHistory, readPromotionBudgetRecords} from './promotion-budget';
import {promotionBudgetStartsOn,requiresWholeBudget,legacyStageBudget,promotionBudgetLimit,recordedStageBudget,referencePromotionBudget} from './promotion-budget-rules';
import {testingCycles,testingCycleOn} from './promotion-cycles.mjs';
import {businessDateTime} from '../scripts/business-date';
import {readVersionNotes} from './note-identities';
import {noteIdOn, noteLinkOn} from './note-identity-rules';
import {extractPublicationLink, publicationNoteId} from './publication-link.mjs';
import {readScheduleDependencies, type ScheduleDependency} from './schedule-dependency';
import {delayFen, fen, performanceRules, sourceObservation, yuan, type NonPromotionObservation, type PerformanceBaseline, type PerformanceObservation, type PromotionObservation} from './performance-calculation';
import {budgetDecisionFor, performanceWasConfirmed} from './performance-review-state';
import type {PerformanceBudgetFacts, PerformanceDecision, PerformanceDelay, PerformancePendingDelivery, PerformancePromotionPeriod, PerformanceRow, PerformanceSource} from './performance-types';

type Context = Awaited<ReturnType<typeof readPromotionContext>>;
type Campaign = Context['campaigns'][number];
type Daily = typeof s.operationsPromotionDailyMetric.$inferSelect;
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
export const performanceMonth = (now = new Date()) => shanghaiDateKey(now).slice(0, 7);

function readPosts(db: Database) {
  return db.select({
    id: s.operationsContentSchedule.id, contentId: s.operationsContentVersion.contentId,
    title: s.operationsContentVersion.contentName, versionNumber: s.operationsContentVersion.versionNumber,
    subjectId: s.operationsContentVersion.subjectId, categoryId: s.operationsContentVersion.categoryId,
    subjectName: subjectLabel(s.operationsSubject.name),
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

type PromotionRun = {
  post: Post;
  periods: {campaign: Campaign; through: string | null; facts: Daily[]; scaling: boolean; scalingOn?: string; outcome?: string}[];
  dayFacts: Daily[];
  from: string;
  endedOn: string | null;
  outcome?: string;
};

const terminal = new Set(['test_discarded', 'formal_discarded', 'ended']);

function promotionRuns(posts: Post[], context: Context, daily: Daily[], today: string) {
  const postsById = new Map(posts.map(post => [post.id, post]));
  const metricsByCampaign = groupBy(daily.filter(row => row.metricDate <= today), row => row.campaignId);
  const campaigns = context.campaigns.flatMap(campaign => {
    const post = postsById.get(campaign.scheduleId);
    if (!post?.actualPublishAt || post.cancelledAt || shanghaiDateKey(post.actualPublishAt) > today || campaign.startedOn > today) return [];
    const state = promotionStateOn(campaign, context, today);
    const status = state?.currentStatus ?? campaign.currentStatus;
    const end = state?.endedOn ?? campaign.endedOn;
    const outcome = end && end <= today && terminal.has(status) ? status : undefined;
    const facts = metricsByCampaign.get(campaign.id) ?? [];
    const firstScaleFact=facts.find(metric=>metric.stageTypeSnapshot==='scaling');
    const scalingOn=campaign.initialStage==='scaling'?campaign.startedOn:
      state?.stages.find(stage=>stage.stageType==='scaling')?.startedOn??firstScaleFact?.sourceStageStartedOn??firstScaleFact?.metricDate;
    return [{campaign,post,through:outcome?end:null,outcome,facts,scaling:!!scalingOn,scalingOn}];
  });
  return [...groupBy(campaigns, item => item.post.contentId).values()].map((periods): PromotionRun => {
    periods.sort((a, b) => a.campaign.startedOn.localeCompare(b.campaign.startedOn) || a.post.versionNumber - b.post.versionNumber);
    const last = [...periods].sort((a, b) => (a.through ?? '9999-12-31').localeCompare(b.through ?? '9999-12-31')).at(-1)!;
    const dayFacts = periods.flatMap(period => period.facts).sort((a, b) => a.metricDate.localeCompare(b.metricDate));
    return {post: last.post, periods, dayFacts, from: periods[0].campaign.startedOn, endedOn: last.through, outcome: last.outcome};
  });
}

function promotionPeriod(run: PromotionRun, through: string): PerformancePromotionPeriod {
  return {contentId: run.post.contentId, from: run.from, through, endedOn: run.endedOn, outcome: run.outcome};
}

function promotionObservation(run: PromotionRun, context: Context, lower: string): PromotionObservation | null {
  const {post, from, endedOn, periods, dayFacts} = run;
  if (!endedOn || endedOn < lower) return null;
  const paidFacts = dayFacts.filter(metric => metric.metricDate <= endedOn || metric.recordKind === 'test_residual');
  let missing = !paidFacts.length;
  let operatingDays = 0;
  for (const {campaign, facts, through} of periods) {
    const recorded = new Map(facts.filter(row => row.recordKind !== 'test_residual').map(row => [row.metricDate, row.stageTypeSnapshot]));
    for (let date = campaign.startedOn; through && date <= through; date = nextDateKey(date)) {
      const stage = requiredPromotionStage(campaign, context, date);
      if (!stage) continue;
      operatingDays++;
      if (recorded.get(date) !== stage) missing = true;
    }
  }
  const scaled = periods.some(period => period.scaling);
  const lastFactDate = paidFacts.at(-1)?.metricDate ?? endedOn;
  const tested = periods.some(period => period.campaign.initialStage === 'testing');
  const route = scaled && tested ? 'both' : scaled ? 'scaling' : 'testing';
  return {
    ...observation(post, 'promotion', endedOn, 'full-' + route + ':' + operatingDays, from),
    kind: 'promotion', stage: scaled ? 'scaling' : 'testing',
    period: promotionPeriod(run, lastFactDate > endedOn ? lastFactDate : endedOn),
    spendFen: missing ? null : paidFacts.reduce((sum, metric) => sum + fen(metric.spend), 0),
    leads: missing ? null : paidFacts.reduce((sum, metric) => sum + metric.actualLeadCount, 0),
    open: missing ? undefined : paidFacts.reduce((sum, metric) => sum + metric.actualOpenCount, 0),
    emptyRun: run.outcome === 'test_discarded' && !scaled,
    recordedAt: paidFacts.map(metric => metric.updatedAt.toISOString()).sort().at(-1) ?? '',
  };
}

async function priorPromotionReviews(db: Database, posts: Post[], month: string) {
  const versions = s.operationsPerformanceVersion;
  const previous = await db.selectDistinctOn([versions.staffId, versions.month], {month: versions.month, snapshot: versions.snapshot})
    .from(versions).orderBy(asc(versions.staffId), asc(versions.month), desc(versions.version));
  const ownerBySchedule = new Map(posts.map(post => [post.id, post.contentId]));
  const quality = new Map<string, string>(), budget = new Map<string, string>(), paid = new Map<string, number>();
  for (const result of previous) {
    if (result.month === month) continue;
    for (const row of result.snapshot.rows) {
      const id = row.promotionPeriod?.contentId ?? (row.kind === 'budget' ? row.id.slice('budget:'.length) : ownerBySchedule.get(row.scheduleId));
      if (!id) continue;
      if (row.kind === 'promotion' && (row.promotionPeriod?.endedOn || row.finalRate !== null)) quality.set(id, result.month);
      if (row.kind !== 'budget') continue;
      if (row.budgetRun?.reviewable) budget.set(id, result.month);
      if (row.amount > 0) paid.set(id, (paid.get(id) ?? 0) + fen(row.amount));
    }
  }
  return {quality, budget, paid};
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
  db: Database, runs: PromotionRun[], context: Context, month: string, decisions: Record<string, PerformanceDecision>,
  agreementApplies: boolean, settled: Awaited<ReturnType<typeof priorPromotionReviews>>,
) {
  const candidates=runs.filter(run=>run.endedOn?.startsWith(month)&&!settled.budget.has(run.post.contentId));
  const budgets=await readPromotionBudgetRecords(db,candidates.map(run=>run.post.contentId));
  return candidates.flatMap((run):PerformanceRow[]=>{
    const {post,periods,dayFacts}=run;
    const endedOn=run.endedOn!;
    const items=dayFacts.filter(item=>item.metricDate<=endedOn||item.recordKind==='test_residual');
    const history=budgetHistory(budgets.get(post.contentId));
    const spendByRound=new Map<string,number>();
    const testRounds=new Map<string,NonNullable<PerformanceBudgetFacts['test']>>();
    const periodById=new Map(periods.map(period=>[period.campaign.id,period]));
    let testSpent=0,scaleSpent=0,overspendFen=0,wholeExcessFen=0;
    const roundPlan=(campaign:Campaign,cycle:{startedOn:string;number:number},on:string)=>
      recordedStageBudget(history,{scheduleId:campaign.scheduleId,stage:'testing',startedOn:cycle.startedOn},on) ??
      (cycle.number===1?legacyStageBudget(history,campaign.scheduleId,cycle.startedOn,on).testPlanFen:null);
    const scaled=periods.filter(period=>period.scalingOn).at(-1);
    const priorAgreement=requiresWholeBudget(post.operationType)&&scaled?referencePromotionBudget(history):null;
    const wholeBudget=(campaign:Campaign,startedOn:string,on:string)=>{
      if (!requiresWholeBudget(post.operationType)) return {plan:null,cap:null};
      const plan=recordedStageBudget(history,{scheduleId:campaign.scheduleId,stage:'scaling',startedOn},on);
      const cap=plan!==null?promotionBudgetLimit(plan):legacyStageBudget(history,campaign.scheduleId,startedOn,on).totalCapFen;
      // 老版补记只关联当时已经结束的那段放量，不能套给另一轮。
      if(cap===null&&priorAgreement&&campaign.id===scaled?.campaign.id&&
        shanghaiDateKey(new Date(priorAgreement.entry.at))>=endedOn)
        return {plan:priorAgreement.planFen,cap:priorAgreement.limitFen};
      return {plan,cap};
    };

    for (const {campaign,through} of periods) {
      if(campaign.initialStage!=='testing') continue;
      for(const cycle of testingCycles(campaign,context,through??endedOn)) {
        const on=[cycle.endedOn??endedOn,through??endedOn,endedOn].sort()[0];
        const plan=roundPlan(campaign,cycle,on);
        if(plan!==null) testRounds.set(campaign.id+':'+cycle.startedOn,{
          date:cycle.startedOn,plan:yuan(plan),limit:yuan(promotionBudgetLimit(plan)),spent:0,excess:0,
        });
      }
    }

    for(const item of items) {
      const on=item.metricDate,spent=fen(item.spend);
      const {campaign,through,scalingOn}=periodById.get(item.campaignId)!;
      let testOver=0,wholeOver=0;
      if(item.stageTypeSnapshot==='testing') {
        testSpent+=spent;
        const cycle=testingCycleOn(campaign,context,item.sourceStageStartedOn??item.metricDate);
        if(cycle) {
          const key=campaign.id+':'+cycle.startedOn,used=(spendByRound.get(key)??0)+spent;
          spendByRound.set(key,used);
          const plan=roundPlan(campaign,cycle,[on,cycle.endedOn??on,through??on].sort()[0]);
          if(plan!==null) {
            const limit=promotionBudgetLimit(plan);
            testOver=Math.min(spent,Math.max(0,used-limit));
            const excess=fen(testRounds.get(key)?.excess??0)+testOver;
            testRounds.set(key,{date:cycle.startedOn,plan:yuan(plan),limit:yuan(limit),spent:yuan(used),excess:yuan(excess)});
          }
        }
      } else scaleSpent+=spent;

      if(scalingOn&&on>=scalingOn&&item.recordKind!=='test_residual') {
        const {cap}=wholeBudget(campaign,scalingOn,on);
        if(cap!==null) wholeOver=Math.min(spent,Math.max(0,testSpent+scaleSpent-cap));
      }
      // 同一笔费用同时超两道线时，只计超出的那一段。
      wholeExcessFen+=wholeOver;
      overspendFen+=Math.max(testOver,wholeOver);
    }

    const total=testSpent+scaleSpent;
    const {plan,cap}=scaled?wholeBudget(scaled.campaign,scaled.scalingOn!,scaled.through??endedOn):{plan:null,cap:null};
    const agreement=scaled&&history.findLast(change=>change.stageBudget?.scheduleId===scaled.campaign.scheduleId&&
      change.stageBudget.stage==='scaling'&&change.stageBudget.startedOn===scaled.scalingOn&&change.reason.trim()) || priorAgreement?.entry;
    const testing=[...testRounds.values()].sort((a,b)=>a.date.localeCompare(b.date));
    if(!testing.length&&cap===null) return [];
    const previousDeduction=settled.paid.get(post.contentId)??0;
    const netOver=Math.max(0,overspendFen-previousDeduction);
    const facts:PerformanceBudgetFacts={
      overspend:yuan(netOver),test:testing.at(-1),
      ...(cap===null?{}:{total:{date:scaled!.scalingOn!,limit:yuan(cap),spent:yuan(total),excess:yuan(wholeExcessFen)}}),
    };
    const id='budget:'+post.contentId;
    const decision=decisions[id];
    const recorded=budgetDecisionFor(decision);
    // 旧版只存了核对金额，不能把它当成主管主动选择的扣款。
    const approved = decision?.budgetDecision === 'deduct' ||
      (!decision?.budgetDecision && agreementApplies && decision?.agreementScope && decision.decisionEvidence);
    // 旧月只补历史事实。原本就已核准的额度继续按当时的规则处理。
    const reviewable=endedOn>=promotionBudgetStartsOn||history.some(h=>
      h.reason.trim()&&shanghaiDateKey(new Date(h.at))<=endedOn);
    const amount = reviewable && recorded === 'deduct' && approved && decision?.extraAmount
      ? Math.min(netOver, fen(decision.extraAmount)) : 0;
    const warning=reviewable && netOver?'整段投放超出当时适用的额度':undefined;
    return [{
      id,scheduleId:post.id,title:post.title,kind:'budget',date:endedOn,group:postGroup(post),
      metric:'整段实际花费（元）',observed:yuan(total),benchmark:null,proposedRate:null,finalRate:null,
      amount:yuan(amount),status:!recorded&&warning?'pending':'ready',
      promotionPeriod:promotionPeriod(run,[items.at(-1)?.metricDate??endedOn,endedOn].sort().at(-1)!),
      budgetRun:{testing:yuan(testSpent),scaling:yuan(scaleSpent),total:yuan(total),
        totalLimit:cap===null?null:yuan(cap),totalPlan:plan===null?null:yuan(plan),
        testRounds:testing,reviewable,previousDeduction:yuan(previousDeduction)},
      budgetFacts:facts,budgetCheck:!reviewable?'record_only':netOver?undefined:'within_budget',
      budgetOver:reviewable && netOver>0||undefined,
      note:!reviewable?'历史月份不扣款。':recorded==='no_deduction'?'本笔不扣。':recorded==='deduct'?(amount>0?'试算已计入扣款。':'本笔未计入扣款。'):warning??'',
      sources:agreement&&cap!==null?[{
        id:'budget:reference',label:'原约定依据',date:shanghaiDateKey(new Date(agreement.at)),
        value:yuan(plan??cap),detail:agreement.reason,
      }]:[],
      decision,warning,
    }];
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
  const [allPosts, history, reasons, daily, context, plans, custom, metrics, events, publications] = await Promise.all([
    readPosts(db), db.select().from(s.operationsSchedulePlanHistory).orderBy(asc(s.operationsSchedulePlanHistory.revision)),
    db.select().from(s.operationsScheduleDelayReason).orderBy(asc(s.operationsScheduleDelayReason.dueAt), asc(s.operationsScheduleDelayReason.id)), db.select().from(s.operationsPromotionDailyMetric).orderBy(asc(s.operationsPromotionDailyMetric.metricDate)),
    readPromotionContext(db),
    db.select().from(s.operationsNonPromotionReviewPlan), db.select().from(s.operationsNonPromotionCustomCheckpoint),
    db.select().from(s.operationsContentPerformanceMetric),
    db.select().from(s.operationsNonPromotionCheckpointEvent).orderBy(asc(s.operationsNonPromotionCheckpointEvent.sequence)),
    db.select().from(s.operationsPublicationEvent).orderBy(asc(s.operationsPublicationEvent.revision)),
  ]);
  const today = shanghaiDateKey(now);
  const start = month + '-01';
  const lower = adjacentMonth(month, -3) + '-01';
  const runs = promotionRuns(allPosts, context, daily, today);
  const [dependencies, previousReviews] = await Promise.all([
    readScheduleDependencies(db, allPosts.map(post => post.id)),
    priorPromotionReviews(db, allPosts, month),
  ]);
  const budgets = await budgetRows(db, runs, context, month, decisions, agreementApplies, previousReviews);
  const {rows: delays, pendingDeliveries} = scheduleRows(allPosts, history, reasons, publications, dependencies, month, decisions, now, staffId, settlement);
  const posts = allPosts.filter(post => !post.cancelledAt);
  const promotions = runs.flatMap(run => {
    const row = promotionObservation(run, context, lower);
    return row ? [row] : [];
  });
  const complete = earliestDistinct([...promotions, ...nonPromotionObservations(posts, plans, custom, metrics, events, context, now)]);
  const freezeBefore = monthStart(month).toISOString();
  const historical = complete.filter(row => row.date >= lower && row.date < start && row.recordedAt !== '');
  const beforeCutoff = historical.filter(row => row.recordedAt < freezeBefore);
  // 旧草稿保存的是首轮效果。整段效果只与同一口径且当时已登记的数据比较。
  const oldPromotionBasis = frozenBaseline?.some(row => row.kind === 'promotion' && !row.period);
  const saved = frozenBaseline ? enrichFrozenHistory(oldPromotionBasis
    ? [...frozenBaseline.filter(row => row.kind !== 'promotion'), ...beforeCutoff.filter(row => row.kind === 'promotion')]
    : frozenBaseline, historical) : beforeCutoff;
  const strictBaseline = saved.filter(row => row.recordedAt < freezeBefore);
  const savedIds = new Set(saved.map(row => row.id));
  const backfills = historical.filter(row => row.recordedAt >= freezeBefore && !savedIds.has(row.id));
  const trial = !agreementApplies && month === performanceRules.trialReferenceMonth && month < today.slice(0, 7)
    ? {pool: [...saved, ...backfills].filter((row): row is NonPromotionObservation => row.kind === 'non_promotion'), freezeBefore}
    : undefined;
  const current = complete.filter(row => row.date.startsWith(month) && (row.kind !== 'promotion' || !previousReviews.quality.has(row.contentId)));
  const quality = current.map(row => {
    const calculated = sourceObservation(row, strictBaseline, decisions[row.id], trial);
    if (row.kind === 'non_promotion' && row.date >= today) {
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
