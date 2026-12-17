import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {eq} from 'drizzle-orm';
import {migrateFixture} from './migrate-fixture';
import * as s from '../src/db/schema';
import type {Database} from '../src/db/client';
import {changePerformance, parsePerformanceVersion, performanceSubmissionSchema, readPerformance} from '../src/db/performance';
import {readPerformanceSources} from '../src/db/performance-source';
import {performanceRules} from '../src/db/performance-calculation';
import {performanceDelayClock} from '../src/db/performance-delay';
import {readScheduleWorkflow} from '../src/db/schedule-workflow';
import type {OperationType} from '../src/db/operation-types';

const supervisor = {id: 'isolated-performance-admin', username: 'perf-admin', name: '验收主管', role: 'admin' as const};
const operator = {id: 'isolated-performance-staff', username: 'perf-staff', name: '验收运营', role: 'employee' as const};
const date = (key: string) => new Date(key + '+08:00');

test('隔离数据库按协议生效月份和明确条款计入超支，终审后的依据和版本保持只读', async () => {
  const pg = new PGlite();
  try {
    await migrateFixture(pg);
    const db = drizzle(pg, {schema: s}) as unknown as Database;
    await db.insert(s.authUser).values([supervisor, operator].map(user => ({...user, email: user.username + '@example.invalid'})));
    const [post] = await db.insert(s.operationsContent).values({operationType: 'promotion_only'}).returning();
    const [version] = await db.insert(s.operationsContentVersion).values({
      contentId: post.id, versionNumber: 0, workType: 'new', contentName: '隔离推广帖子',
      subjectId: 'tmua', categoryId: 'small-class-or-tutoring',
    }).returning();
    const published = date('2027-01-04T09:00:00');
    const [schedule] = await db.insert(s.operationsContentSchedule).values({
      contentVersionId: version.id, planEffectiveAt: published, createdAt: published,
      plannedPublishAt: published, actualPublishAt: published, isPromoted: true,
      completionStatus: 'on_time', promotionStatus: 'testing',
    }).returning();
    const [campaign] = await db.insert(s.operationsPromotionCampaign).values({
      scheduleId: schedule.id, startedOn: '2027-01-04', initialStage: 'testing',
      currentStage: 'testing', currentStatus: 'testing', dailyReviewEnabledOn: '2027-01-04',
    }).returning();
    const budget = {testPlanFen: 100000, scaleCapFen: null, totalCapFen: null};
    await db.insert(s.operationsPromotionBudget).values({
      contentId: post.id, ...budget,
      history: [{at: published.toISOString(), actorId: supervisor.id, reason: '约定测试预算',
        before: {testPlanFen: null, scaleCapFen: null, totalCapFen: null}, after: budget}],
    });
    await db.insert(s.operationsPromotionDailyMetric).values({
      campaignId: campaign.id, metricDate: '2027-01-05', dailyStatus: 'active',
      stageTypeSnapshot: 'testing', spend: '1250.00', platformOpenCount: 5, actualOpenCount: 5,
      platformLeadCount: 3, actualLeadCount: 3, reviewDecision: 'test_continue',
      createdAt: date('2027-01-06T09:00:00'), updatedAt: date('2027-01-06T09:00:00'),
    });

    const readNow = date('2027-02-02T10:00:00');
    const settlement = async (action: string, options: Record<string, unknown> = {}, now = readNow) =>
      changePerformance(db, supervisor, performanceSubmissionSchema.parse({action, month: '2027-01', staff: operator.id, revision: 0, ...options}), now);
    const budgetId = 'budget:' + post.id;
    const bill = {note: '', confirmed: true, extraAmount: 50, budgetDecision: 'deduct', budgetNotice: '已告知，隔离沟通记录'};
    const decisions = (agreementScope?: string) => ({
      [budgetId]: {...bill, ...(agreementScope ? {agreementScope} : {decisionEvidence: '隔离审批记录'})},
    });
    const automatic = await readPerformance(db, supervisor, '2027-01', operator.id, readNow);
    assert.equal(automatic.canFinalize, true, '超支提示不阻止按当前试算确认');
    assert.equal(automatic.result?.overspendAmount, 0);
    assert.equal(automatic.decisions[budgetId], undefined, '系统建议不当作人工决定');
    assert.deepEqual(new Set(automatic.rows.find(row => row.id === budgetId)?.budgetDeductionMissing),
      new Set(['agreement', 'scope', 'notice']));
    const pending = await settlement('preview', {decisions: decisions()});
    assert.equal(pending.result!.total, 7000);
    assert.deepEqual(pending.rows.find(row => row.id === budgetId)?.budgetFacts, {
      overspend: 50, test: {date: '2027-01-05', plan: 1000, limit: 1200, spent: 1250},
    });
    await assert.rejects(settlement('preview', {decisions: {
      [budgetId]: {...bill, decisionEvidence: '隔离审批记录', budgetNotice: ''},
    }}), /告知记录/);
    await assert.rejects(settlement('preview', {decisions: {
      [budgetId]: {note: '沿用旧格式', confirmed: true, extraAmount: 50, decisionEvidence: '隔离审批记录'},
    }}), /选择扣款或不扣款/);
    await assert.rejects(settlement('preview', {decisions: decisions('补充协议第 2 条')}), /生效协议/);
    const savedPending = await settlement('save', {decisions: decisions()});
    assert.equal(savedPending.result!.overspendAmount, 0);
    const config = await settlement('agreement', {
      revision: savedPending.revision, agreement: {effectiveMonth: '2027-01', reference: '隔离补充协议'},
    }, date('2026-12-15T10:00:00'));
    assert.equal(config.agreementApplies, true);
    assert.equal(config.result!.overspendAmount, 0, '登记协议并不会自动采用以前没有条款的扣款决定');
    assert.deepEqual(config.rows.find(row => row.id === budgetId)?.budgetDeductionMissing, ['scope']);
    const prior = await readPerformance(db, supervisor, '2026-12', operator.id, readNow);
    assert.equal(prior.agreementApplies, false);
    assert.equal(prior.rules.priorFixedAmount, 7000);
    const draft = await settlement('save', {revision: config.revision, decisions: decisions('补充协议第 2 条')});
    assert.equal(draft.rows.find(row => row.kind === 'budget')?.budgetOver, true);
    assert.equal(draft.rows.find(row => row.kind === 'budget')?.humanConfirmed, true);
    assert.equal(draft.result!.overspendAmount, 50);
    assert.equal(draft.settledBudgetAmounts, undefined);
    assert.equal(draft.result!.total, 6950);
    assert.equal(draft.proposedResult!.total, 7000);
    await assert.rejects(settlement('finalize', {revision: draft.revision, basis: '0'.repeat(64)}), /重新查看本月/);
    const confirmed = await settlement('finalize', {revision: draft.revision, basis: draft.basis});
    assert.equal(confirmed.status, 'confirmed');
    assert.equal(confirmed.history[0].total, 6950);
    assert.equal(confirmed.rows.find(row => row.id === budgetId)?.amount, 50);
    const reopen = await settlement('reopen', {revision: confirmed.revision});
    assert.equal(reopen.status, 'draft');
    const waived = await settlement('save', {revision: reopen.revision, decisions: {
      [budgetId]: {confirmed: true, budgetDecision: 'no_deduction', note: '核实后由项目承担'},
    }});
    assert.equal(waived.result!.overspendAmount, 0);
    assert.equal(waived.rows.find(row => row.id === budgetId)?.decision?.budgetDecision, 'no_deduction');
    assert.equal(waived.rows.find(row => row.id === budgetId)?.budgetDeductionMissing?.length ?? 0, 0);
    assert.equal(waived.settledBudgetAmounts?.[budgetId], 50, '更正的试算不会改写上次已终审的金额');
    const employee = await readPerformance(db, operator, '2027-01', operator.id, readNow);
    assert.equal(employee.result!.total, 6950);
    assert.equal(employee.rows.find(row => row.kind === 'budget')?.humanConfirmed, true);
    assert.equal(employee.rows.find(row => row.kind === 'budget')?.budgetFacts, undefined);
    assert.equal(employee.rows.every(row => !row.decision && row.sources.length === 0), true);
    const revised = await settlement('save', {revision: waived.revision, decisions: {
      [budgetId]: {...bill, note: '更正后确认 25 元', extraAmount: 25, agreementScope: '补充协议第 2 条'},
    }});
    const current = await settlement('finalize', {revision: revised.revision, basis: revised.basis});
    assert.equal(current.result!.total, 6975);
    const old = await readPerformance(db, supervisor, '2027-01', operator.id, readNow, 1);
    assert.equal(old.viewingVersion, 1);
    assert.equal(old.status, 'confirmed');
    assert.equal(old.canFinalize, false);
    assert.equal(old.revision, 0);
    assert.equal(old.result!.total, 6950);
    assert.equal(old.rules.version, performanceRules.version);
    assert.equal(old.rules.requiresBudgetEntry, true);
    assert.equal(old.decisions['budget:' + post.id].extraAmount, 50);
    const staffHistory = await readPerformance(db, operator, '2027-01', operator.id, readNow, 1);
    assert.equal(staffHistory.result!.total, 6950);
    assert.equal(staffHistory.history[0].version, 2);
    assert.deepEqual(staffHistory.decisions, {});
    assert.ok(staffHistory.rows.every(row => !row.decision && row.sources.length === 0));

    const versionOne = eq(s.operationsPerformanceVersion.version, 1);
    const [stored] = await db.select().from(s.operationsPerformanceVersion).where(versionOne);
    const {requiresBudgetEntry, ...priorRules} = stored.snapshot.rules;
    assert.equal(stored.snapshot.rules.promotionBudgets, undefined);
    assert.equal(requiresBudgetEntry, true);
    const versionFourRows = stored.snapshot.rows.map(row => {
      if (row.kind !== 'budget') return row;
      const {budgetFacts, ...storedRow} = row;
      return {...storedRow, sources: [...row.sources, {id: 'budget:放量额度', label: '放量额度', value: 300}],
        decision: {note: '原版已核对', confirmed: true, extraAmount: 50, decisionEvidence: '原凭证', agreementScope: '原条款'}};
    });
    await db.update(s.operationsPerformanceVersion).set({
      snapshot: {...stored.snapshot, rows: versionFourRows, rules: {...stored.snapshot.rules, version: 4}},
    }).where(versionOne);
    const versionFour = await readPerformance(db, supervisor, '2027-01', operator.id, readNow, 1);
    assert.equal(versionFour.rules.version, 4);
    assert.deepEqual(versionFour.rows, versionFourRows);
    assert.equal(versionFour.result!.total, 6950);

    const promotionBudgets = {pureTesting: 800, continuousTesting: 200, continuousTotal: 1000};
    await db.update(s.operationsPerformanceVersion).set({
      snapshot: {...stored.snapshot, rules: {...priorRules, promotionBudgets, version: 2}},
    }).where(versionOne);
    const previousVersion = await readPerformance(db, supervisor, '2027-01', operator.id, readNow, 1);
    assert.equal(previousVersion.rules.version, 2);
    assert.equal(previousVersion.rules.requiresBudgetEntry, undefined);
    assert.deepEqual(previousVersion.rules.promotionBudgets, promotionBudgets);
    const oldRows = versionFourRows.map(row => ({
      ...row, sources: row.sources.filter(item => row.kind !== 'budget' || item.label !== '测试预算'),
    }));
    await db.update(s.operationsPerformanceVersion).set({
      snapshot: {...stored.snapshot, rows: oldRows, rules: {...priorRules, version: 1}},
    }).where(versionOne);
    const legacyHistory = await readPerformance(db, supervisor, '2027-01', operator.id, readNow, 1);
    assert.equal(legacyHistory.rules.version, 1);
    assert.equal(legacyHistory.rules.promotionBudgets, undefined);
    assert.equal(legacyHistory.result!.total, 6950);
    assert.deepEqual(legacyHistory.rows, oldRows);
    await db.insert(s.organizationPerson).values({userId:operator.id, name:operator.name, jobs:['firstSales'], confirmed:true});
    const transferred = await readPerformance(db, supervisor, '2027-01', operator.id, readNow, 1);
    assert.equal(transferred.result!.total, 6950);
    await assert.rejects(readPerformance(db, supervisor, '2027-02', operator.id, readNow), {status:404});

    await assert.rejects(readPerformance(db, operator, '2027-01', supervisor.id, readNow, 1), /管理员/);
    await assert.rejects(readPerformance(db, supervisor, '2027-01', operator.id, readNow, 3), {status: 404});
    assert.throws(() => parsePerformanceVersion('0'), {status: 422});
    assert.throws(() => parsePerformanceVersion('1.5'), {status: 422});
  } finally { await pg.close(); }
});


test('历史保留已登记预算，日常按实填额度检查缺项和超支', async () => {
  const pg = new PGlite();
  try {
    await migrateFixture(pg);
    const db = drizzle(pg, {schema: s}) as unknown as Database;
    async function promote(title: string, operationType: OperationType | null, publishedOn = '2026-11-01') {
      const [post] = await db.insert(s.operationsContent).values({operationType}).returning();
      const [version] = await db.insert(s.operationsContentVersion).values({
        contentId: post.id, versionNumber: 0, workType: 'new', contentName: title,
        subjectId: 'tmua', categoryId: 'small-class-or-tutoring',
      }).returning();
      const published = date(publishedOn + 'T09:00:00');
      const [schedule] = await db.insert(s.operationsContentSchedule).values({
        contentVersionId: version.id, planEffectiveAt: published, createdAt: published,
        plannedPublishAt: published, actualPublishAt: published, isPromoted: true,
        completionStatus: 'on_time', promotionStatus: 'testing',
      }).returning();
      const [campaign] = await db.insert(s.operationsPromotionCampaign).values({
        scheduleId: schedule.id, startedOn: publishedOn, initialStage: 'testing',
        currentStage: 'testing', currentStatus: 'testing', dailyReviewEnabledOn: publishedOn,
      }).returning();
      return {post, campaign};
    }
    const pure = await promote('纯推广', 'promotion_only');
    const continuous = await promote('十一月持续复盘', 'promotion_then_continuous');
    const missingTest = await promote('需要登记本期测试预算', 'promotion_then_continuous');
    const missingTotal = await promote('本期发布缺整帖预算且测试超支', 'promotion_then_continuous', '2026-12-02');
    const missingBoth = await promote('本期发布缺测试与整帖预算', 'promotion_then_continuous', '2026-12-02');
    const continuousRecorded = await promote('本期持续复盘已填预算', 'promotion_then_continuous', '2026-12-03');
    const bothLimits = await promote('同一天同时超过测试和整帖上限', 'promotion_then_continuous', '2026-12-03');
    const legacy = await promote('旧推广未填运营类型', null);
    const adjusted = await promote('事后批准增额', 'promotion_only', '2026-12-01');
    const oldApproval = await promote('历史已有明确批准', 'promotion_only');
    const afterNovemberApproval = await promote('十一月普通登记，十二月审批增额', 'promotion_only');
    const flatRecord = await promote('已有实填数值但暂缺历史', 'promotion_only', '2026-12-01');
    const scalingOnly = await promote('纯推广只放量', 'promotion_only', '2026-12-02');
    const backfilledBudget = await promote('十二月才补登记测试预算的旧帖', 'promotion_only');
    const original = {testPlanFen: null, scaleCapFen: null, totalCapFen: null};
    const pureEntry = {...original, testPlanFen: 150000};
    const testEntry = {...original, testPlanFen: 80000};
    const backfilledEntry = {...original, testPlanFen: 70000};
    const budgets = {...original, testPlanFen: 100000};
    const publicationEntry = {...original, totalCapFen: 100000};
    const continuousEntry = {...publicationEntry, testPlanFen: 20000, scaleCapFen: 20000};
    await db.insert(s.operationsPromotionBudget).values([
      {contentId: pure.post.id, ...pureEntry,
        history: [{at: date('2026-11-01T10:00:00').toISOString(), actorId: operator.id, reason: '',
          before: original, after: pureEntry}]},
      {contentId: continuousRecorded.post.id, ...continuousEntry,
        history: [{at: date('2026-12-04T10:00:00').toISOString(), effectiveOn: '2026-12-03', actorId: operator.id, reason: '',
          before: original, after: publicationEntry},
        {at: date('2026-12-05T10:00:00').toISOString(), effectiveOn: '2026-12-03', actorId: operator.id, reason: '',
          before: publicationEntry, after: continuousEntry}]},
      {contentId: adjusted.post.id, ...budgets,
        history: [{at: date('2026-12-01T10:00:00').toISOString(), actorId: operator.id, reason: '',
          before: original, after: testEntry},
        {at: date('2026-12-20T10:00:00').toISOString(), actorId: supervisor.id, reason: '批准提高测试额度',
          before: testEntry, after: budgets}]},
      {contentId: oldApproval.post.id, ...budgets,
        history: [{at: date('2026-11-10T10:00:00').toISOString(), actorId: supervisor.id, reason: '历史明确批准额度',
          before: original, after: budgets}]},
      {contentId: afterNovemberApproval.post.id, ...budgets,
        history: [{at: date('2026-11-10T10:00:00').toISOString(), actorId: operator.id, reason: '',
          before: original, after: testEntry},
        {at: date('2026-12-01T10:00:00').toISOString(), actorId: supervisor.id, reason: '十二月新审批',
          before: testEntry, after: budgets}]},
      {contentId: bothLimits.post.id, ...continuousEntry, totalCapFen: 25000, updatedAt: date('2026-12-03T10:00:00')},
      {contentId: flatRecord.post.id, ...original, testPlanFen: 50000, updatedAt: date('2026-12-01T10:00:00')},
      {contentId: backfilledBudget.post.id, ...backfilledEntry,
        history: [{at: date('2026-12-10T10:00:00').toISOString(), effectiveOn: '2026-12-10',
          actorId: supervisor.id, reason: '旧帖补记测试预算', before: original, after: backfilledEntry}]},
      {contentId: missingTotal.post.id, ...original, testPlanFen: 10000, updatedAt: date('2026-12-02T10:00:00')},
    ]);
    function spend(post: Awaited<ReturnType<typeof promote>>, metricDate: string, spend: string, stageTypeSnapshot: 'testing' | 'scaling' = 'testing') {
      return {
        campaignId: post.campaign.id, metricDate, spend, stageTypeSnapshot, dailyStatus: 'active' as const,
        platformOpenCount: 0, actualOpenCount: 0, platformLeadCount: 0, actualLeadCount: 0, reviewDecision: stageTypeSnapshot === 'testing' ? 'test_continue' : 'scaling_continue',
      };
    }
    await db.insert(s.operationsPromotionDailyMetric).values([
      spend(pure, '2026-11-30', '960.00'), spend(pure, '2026-12-01', '840.00'), spend(pure, '2027-01-03', '0.01'),
      spend(continuous, '2026-11-02', '240.00'), spend(continuous, '2026-11-30', '760.00', 'scaling'),
      spend(continuous, '2026-12-02', '0.01', 'scaling'), spend(continuous, '2027-01-02', '0.00', 'scaling'),
      spend(missingTest, '2026-11-04', '241.00'), spend(missingTest, '2026-12-05', '0.01'),
      spend(missingTotal, '2026-12-03', '121.00'), spend(missingTotal, '2026-12-04', '50.00', 'scaling'),
      spend(missingBoth, '2026-12-03', '0.10'),
      spend(continuousRecorded, '2026-12-03', '240.00'),
      spend(continuousRecorded, '2026-12-04', '500.00', 'scaling'),
      spend(continuousRecorded, '2027-01-02', '260.00', 'scaling'), spend(continuousRecorded, '2027-01-03', '0.01', 'scaling'),
      spend(bothLimits, '2026-12-03', '276.53'), spend(bothLimits, '2027-01-04', '10.00'),
      spend(legacy, '2026-11-06', '1200.00'),
      spend(adjusted, '2026-12-12', '980.00'), spend(adjusted, '2027-01-04', '100.00'),
      spend(oldApproval, '2026-11-12', '1200.01'),
      spend(afterNovemberApproval, '2026-11-13', '980.00'),
      spend(flatRecord, '2026-12-05', '600.00'),
      spend(scalingOnly, '2026-12-05', '542.04', 'scaling'),
      spend(backfilledBudget, '2026-11-02', '1901.98'),
      spend(backfilledBudget, '2026-12-09', '25.00'), spend(backfilledBudget, '2026-12-10', '25.00'),
    ]);
    const dateOfRead = date('2027-02-02T10:00:00');
    const readBudgetRows = async (month: string) => new Map((await readPerformanceSources(db, month, {}, null, dateOfRead)).rows
      .filter(row => row.kind === 'budget').map(row => [row.id, row]));
    const november = await readBudgetRows('2026-11');
    const budget = (rows: Awaited<ReturnType<typeof readBudgetRows>>, post: Awaited<ReturnType<typeof promote>>) => rows.get('budget:' + post.post.id)!;
    const source = (row: ReturnType<typeof budget>, label: string) => row.sources.find(item => item.label === label)?.value;
    assert.equal(budget(november, pure).status, 'ready');
    assert.equal(source(budget(november, pure), '测试预算'), 1500, '已有实填金额不由参考预算覆盖');
    assert.equal(source(budget(november, pure), '测试上限'), undefined);
    assert.equal(source(budget(november, pure), '整帖总额'), undefined);
    assert.equal(budget(november, continuous).status, 'ready');
    assert.equal(budget(november, continuous).budgetCheck, 'record_only');
    assert.deepEqual(budget(november, continuous).budgetSpend, {testing: 240, scaling: 760});
    assert.equal(budget(november, continuous).budgetCoverage, 'no_effective_budget');
    assert.deepEqual(budget(november, backfilledBudget).budgetSpend, {testing: 1901.98, scaling: 0});
    assert.equal(budget(november, backfilledBudget).budgetFacts, undefined);
    assert.equal(budget(november, backfilledBudget).budgetCoverage, 'no_effective_budget');
    assert.equal(source(budget(november, continuous), '测试预算'), undefined);
    assert.equal(source(budget(november, continuous), '整帖总额'), undefined);
    assert.ok(budget(november, continuous).sources.every(item => !item.label.includes('参考')));
    assert.equal(budget(november, missingTest).status, 'ready', '启用前的消耗不按参考预算列为超支');
    assert.equal(budget(november, missingTest).observed, 241);
    assert.equal(budget(november, legacy).status, 'ready');
    assert.equal(budget(november, legacy).observed, 1200);
    assert.equal(source(budget(november, legacy), '测试预算'), undefined);
    assert.equal(budget(november, oldApproval).status, 'pending', '当时已有明确批准额度的历史超支仍可核对');
    assert.equal(source(budget(november, oldApproval), '测试预算'), 1000);
    assert.equal(budget(november, afterNovemberApproval).status, 'ready', '未来审批不能把旧普通登记变成历史批准额度');
    assert.equal(source(budget(november, afterNovemberApproval), '测试预算'), 800);
    const december = await readBudgetRows('2026-12');
    assert.equal(budget(december, flatRecord).status, 'ready', '数据库的旧实填预算即使未保留历史也要读取');
    assert.equal(source(budget(december, flatRecord), '测试预算'), 500);
    assert.equal(budget(december, pure).status, 'ready', '累计消耗等于实填额度上限时没有超支');
    assert.equal(budget(december, pure).budgetCheck, 'within_budget');
    assert.deepEqual(budget(december, pure).budgetSpend, {testing: 840, scaling: 0});
    assert.equal(budget(december, pure).budgetFacts?.test?.spent, 1800);
    assert.equal(budget(december, scalingOnly).budgetCoverage, 'scaling_without_limit');
    assert.deepEqual(budget(december, scalingOnly).budgetSpend, {testing: 0, scaling: 542.04});
    assert.equal(budget(december, scalingOnly).budgetMissing, undefined);
    assert.deepEqual(budget(december, backfilledBudget).budgetFacts, {
      overspend: 25, test: {date: '2026-12-10', plan: 700, limit: 840, spent: 1951.98},
    });
    assert.equal(budget(december, backfilledBudget).budgetMissing, 'test');
    assert.deepEqual(budget(december, backfilledBudget).budgetSpend, {testing: 50, scaling: 0});
    assert.equal(budget(december, pure).humanConfirmed, undefined);
    assert.equal(budget(december, continuous).status, 'ready', '启用前已经发布的持续复盘帖不补审整帖预算');
    assert.equal(source(budget(december, continuous), '累计消耗'), 1000.01);
    assert.equal(source(budget(december, continuous), '整帖总额'), undefined);
    assert.equal(budget(december, missingTest).status, 'pending');
    assert.equal(budget(december, missingTest).budgetMissing, 'test');
    assert.equal(budget(december, missingTest).budgetOver, undefined);
    assert.match(budget(december, missingTest).warning!, /尚未登记测试预算/);
    assert.doesNotMatch(budget(december, missingTest).warning!, /尚未登记整帖预算/);
    assert.equal(source(budget(december, missingTest), '测试预算'), undefined);
    assert.equal(budget(december, missingTotal).status, 'pending');
    assert.equal(budget(december, missingTotal).budgetMissing, 'total');
    assert.equal(budget(december, missingTotal).budgetOver, true);
    assert.equal(budget(december, missingBoth).budgetMissing, 'both');
    assert.equal(budget(december, missingBoth).budgetOver, undefined);
    assert.match(budget(december, missingTotal).warning!, /尚未登记整帖预算/);
    assert.equal(budget(december, continuousRecorded).status, 'ready', '实际业务日启用测试和整帖预算，历史单独放量额度不参与');
    assert.equal(source(budget(december, continuousRecorded), '测试预算'), 200);
    assert.equal(source(budget(december, continuousRecorded), '放量额度'), undefined);
    assert.equal(budget(december, adjusted).status, 'pending', '增额前的当月消耗按当时额度核对');
    assert.match(budget(december, adjusted).warning!, /超过当日适用额度/);
    assert.equal(source(budget(december, adjusted), '测试预算'), 1000);
    assert.deepEqual(budget(december, adjusted).budgetFacts, {
      overspend: 20, test: {date: '2026-12-12', plan: 800, limit: 960, spent: 980},
    });
    assert.equal(budget(december, pure).budgetFacts?.overspend, 0);
    assert.deepEqual(budget(december, bothLimits).budgetFacts, {
      overspend: 36.53, test: {date: '2026-12-03', plan: 200, limit: 240, spent: 276.53},
      total: {date: '2026-12-03', limit: 250, spent: 276.53},
    }, '同一笔钱同时超两个上限也只记一次');
    const january = await readBudgetRows('2027-01');
    assert.equal(budget(january, bothLimits).budgetFacts?.overspend, 10);
    assert.equal(budget(january, pure).status, 'pending', '同一原帖跨月累计用完额度后再花才提示');
    assert.equal(budget(january, pure).budgetFacts?.overspend, 0.01, '只计本月新增的超支');
    assert.equal(budget(january, continuous).status, 'ready', '本月零消耗不新增核对');
    assert.equal(budget(january, continuous).budgetCheck, 'record_only');
    assert.equal(budget(january, continuousRecorded).status, 'pending', '放量和测试累计超过已登记的整帖额度');
    assert.deepEqual(budget(january, continuousRecorded).budgetSpend, {testing: 0, scaling: 260.01});
    assert.equal(source(budget(january, continuousRecorded), '累计消耗'), 1000.01);
    assert.equal(budget(january, adjusted).status, 'ready', '已生效的增额保留');
  } finally { await pg.close(); }
});

test('跨月整笔归账、封存后补登、未交付跟进和终审更正', async () => {
  const pg = new PGlite();
  try {
    await migrateFixture(pg);
    const db = drizzle(pg, {schema: s}) as unknown as Database;
    const {registerPublication} = await import('../src/db/publication-workflow');
    await db.insert(s.authUser).values([supervisor, operator].map(user => ({...user, email: user.username + '@example.invalid'})));
    const planned = date('2026-11-29T20:00:00');
    async function create(title: string) {
      const [post] = await db.insert(s.operationsContent).values({operationType:'promotion_only'}).returning();
      const [version] = await db.insert(s.operationsContentVersion).values({
        contentId: post.id, versionNumber: 0, workType: 'new', contentName: title,
        subjectId: 'tmua', categoryId: 'small-class-or-tutoring',
      }).returning();
      return (await db.insert(s.operationsContentSchedule).values({
        contentVersionId: version.id, createdAt: date('2026-11-29T10:00:00'), plannedPublishAt: planned, completionStatus: 'pending', isPromoted:true, promotionStatus:'pending',
      }).returning())[0];
    }
    async function publish(id: string, actual: string, recorded: string, correction = false) {
      const workflow=await readScheduleWorkflow(db,id,date(actual),date(recorded));
      const count=performanceDelayClock(workflow.schedule.plannedPublishAt,new Date(Math.min(date(actual).getTime(),date(recorded).getTime()))).days;
      const dailyReasons=workflow.days.slice(0,count).map(day=>({planRevision:day.planRevision,dayNumber:day.dayNumber,responsibility:'self' as const,reason:day.saved?.reason??'隔离历史延期说明',expectedUpdatedAt:day.saved?.updatedAt.toISOString()??null,expectedHistoryLength:day.saved?.history.length}));
      await registerPublication(db,id,{
        actualPublishAt:date(actual),publicationUrl:'https://www.xiaohongshu.com/explore/'+id.replaceAll('-','').slice(0,24),projectDocUrl:'https://fictional.example.test/project',
        expectedPlanRevision:0,expectedPublicationRevision:correction ? 1 : 0,
        ...(correction ? {correctionReason:'平台实发日期已核实'} : {}),
      },dailyReasons,false,correction ? supervisor : operator,date(recorded));
    }
    const inMonth = await create('月内补登');
    const december = await create('跨月才发');
    const backfill = await create('封存后补登');
    const waiting = await create('持续待交付');
    const moved = await create('协商顺延后按时发布');
    const newPlan = date('2026-12-03T10:00:00');
    const changed = date('2026-12-02T10:00:00');
    await db.insert(s.operationsSchedulePlanHistory).values({
      scheduleId:moved.id,revision:0,plannedPublishAt:planned,endedAt:changed,newPlannedPublishAt:newPlan,
      reason:'已确认顺延',changedById:supervisor.id,changedByLabel:supervisor.username,
    });
    await db.update(s.operationsContentSchedule).set({
      plannedPublishAt:newPlan,actualPublishAt:newPlan,planRevision:1,planEffectiveAt:changed,completionStatus:'on_time',
    }).where(eq(s.operationsContentSchedule.id,moved.id));
    const future = await create('预先登记的未来发布');
    await publish(inMonth.id,'2026-11-30T20:00:00','2026-12-02T12:00:00');
    await publish(december.id,'2026-12-03T10:00:00','2026-12-03T10:00:00');
    await publish(future.id,'2027-01-03T10:00:00','2026-12-02T12:00:00');

    const closeNovember = date('2026-12-03T12:00:00');
    const closeDecember = date('2027-01-02T12:00:00');
    const read = (month: string, now = closeNovember, actor: typeof supervisor | typeof operator = supervisor) => readPerformance(db, actor, month, operator.id, now);
    const change = (view: Awaited<ReturnType<typeof readPerformance>>, action: string, now: Date, decisions = view.decisions) =>
      changePerformance(db, supervisor, performanceSubmissionSchema.parse({
        month:view.month, staff:view.staff, revision:view.revision, basis:view.basis, action, decisions,
      }),now);
    const judge = (view: Awaited<ReturnType<typeof readPerformance>>, id: string, waivedDelayDays: number) => ({
      note:'核对已沟通顺延和需求时间',confirmed:true,decisionEvidence:'隔离凭据',waivedDelayDays,
      delayBasis:view.rows.find(row=>row.scheduleId===id)?.delay?.legacyBasis ?? view.rows.find(row=>row.scheduleId===id)?.delay?.basis,
    });

    const nov = await read('2026-11');
    assert.deepEqual(nov.rows.filter(row=>row.delay).map(row=>row.scheduleId),[inMonth.id]);
    assert.equal(nov.proposedResult?.delayAmount,200);
    assert.equal(nov.result?.delayAmount,200);
    assert.ok(nov.canFinalize);
    assert.deepEqual(nov.decisions, {});
    assert.deepEqual(new Set(nov.pendingDeliveries?.map(row=>row.scheduleId)),new Set([backfill.id,waiting.id,future.id]));
    const dec = await read('2026-12');
    assert.equal(dec.proposedResult?.delayAmount,800);
    assert.equal(dec.result?.delayAmount,800);
    assert.equal(dec.canFinalize,false);
    assert.equal(dec.rows.some(row=>row.scheduleId===moved.id),false);
    assert.equal(dec.rows.find(row=>row.scheduleId===december.id)?.delay?.days,4);
    const closedNov = await change(nov,'finalize',closeNovember);
    assert.equal(closedNov.result?.total,6800);
    assert.deepEqual(closedNov.decisions, {});
    assert.equal(closedNov.rows.find(row=>row.scheduleId===inMonth.id)?.delay?.chargedDays,1);

    await publish(backfill.id,'2026-11-30T22:01:00','2026-12-04T10:00:00');
    const atDecemberClose = await read('2026-12',closeDecember);
    const backfillRow = atDecemberClose.rows.find(row=>row.scheduleId===backfill.id);
    assert.equal(backfillRow?.delay?.month,'2026-12');
    assert.equal(backfillRow?.delay?.backfill,true);
    assert.equal(backfillRow?.delay?.days,2);
    assert.equal(backfillRow?.delay?.actualAt,date('2026-11-30T22:01:00').toISOString());
    assert.equal(backfillRow?.delay?.registeredAt,date('2026-12-04T10:00:00').toISOString());
    assert.equal(atDecemberClose.rows.some(row=>row.scheduleId===waiting.id),false);
    assert.ok(atDecemberClose.pendingDeliveries?.some(row=>row.scheduleId===waiting.id));
    await assert.rejects(change(atDecemberClose,'save',closeDecember,{['delay:'+backfill.id]:judge(atDecemberClose,backfill.id,3)}),/不能超过/);
    const decemberDraft = await change(atDecemberClose,'save',closeDecember,{
      ['delay:'+december.id]:judge(atDecemberClose,december.id,1),
      ['delay:'+backfill.id]:judge(atDecemberClose,backfill.id,2),
    });
    assert.deepEqual([decemberDraft.result?.delayCount,decemberDraft.result?.delayDays,decemberDraft.result?.delayAmount],[1,3,600]);
    assert.ok(decemberDraft.canFinalize);
    const closedDec = await change(decemberDraft,'finalize',closeDecember);

    const correctionTime = date('2027-01-04T12:00:00');
    await publish(december.id,'2027-01-03T09:00:00','2027-01-04T12:00:00',true);
    const january = await read('2027-01',correctionTime);
    assert.equal(january.rows.some(row=>row.scheduleId===december.id),false);
    assert.ok(january.rows.find(row=>row.scheduleId===future.id)?.delay);
    const reopened = await change(closedDec,'reopen',correctionTime);
    const review = reopened.rows.find(row=>row.scheduleId===december.id);
    assert.equal(review?.delay?.month,'2026-12');
    assert.equal(review?.decision,undefined,'来源更正后旧人工判断失效');
    assert.equal(reopened.canFinalize,true);
    assert.equal((await read('2026-12',correctionTime,operator)).result?.delayAmount,600);
    const revised = await change(reopened,'save',correctionTime,{
      ...reopened.decisions,['delay:'+december.id]:judge(reopened,december.id,review!.delay!.days),
    });
    const closedRevision = await change(revised,'finalize',correctionTime);
    assert.deepEqual(closedRevision.history.map(event=>event.total),[7000,6400]);
    assert.equal((await read('2026-11',correctionTime)).result?.total,6800);
  } finally { await pg.close(); }
});


test('逐日归属默认试算与单日更正，缺归属按零计，已确认版本冻结', async () => {
  const pg=new PGlite();
  try {
    await migrateFixture(pg);
    const db=drizzle(pg,{schema:s}) as unknown as Database;
    await db.insert(s.authUser).values([supervisor,operator].map(user=>({...user,email:user.username+'@example.invalid'})));
    const [content]=await db.insert(s.operationsContent).values({operationType:'promotion_only'}).returning();
    const [version]=await db.insert(s.operationsContentVersion).values({contentId:content.id,versionNumber:0,workType:'new',contentName:'逐日跨月隔离样例',subjectId:'tmua',categoryId:'small-class-or-tutoring'}).returning();
    const planned=date('2026-11-29T10:00:00'),actual=date('2026-12-02T12:00:00'),now=date('2027-01-03T12:00:00');
    const [schedule]=await db.insert(s.operationsContentSchedule).values({contentVersionId:version.id,plannedPublishAt:planned,actualPublishAt:actual,createdAt:planned,isPromoted:false,completionStatus:'delayed',promotionStatus:'none'}).returning();
    const savedReasons=await db.insert(s.operationsScheduleDelayReason).values([1,2,4].map(dayNumber=>({
      scheduleId:schedule.id,planRevision:0,dayNumber,
      dueAt:new Date(planned.getTime()+2*3600000+(dayNumber-1)*86400000),
      responsibility:dayNumber===2?'requester' as const:'self' as const,
      reason:'运营原话 '+dayNumber,changedById:operator.id,changedByLabel:operator.username,updatedAt:actual,
    }))).returning();
    const {readMonthlyOperations}=await import('../src/db/monthly-operations');
    const monthly=()=>readMonthlyOperations(db,{month:'2026-11',subject:'',category:''},now);
    assert.equal((await monthly()).publication.unattributedDelayed,1);
    const read=()=>readPerformance(db,supervisor,'2026-12',operator.id,now);
    let view=await read();let row=view.rows.find(row=>row.scheduleId===schedule.id)!;
    assert.equal(row.delay!.dayItems!.length,3); // 旧第4条恰好在实发边界，只读保留。
    assert.deepEqual([row.delay?.chargedDays,row.delay?.waivedDays,row.delay?.unassignedDays,row.amount],[1,1,1,200]);
    assert.equal(view.canFinalize,true);
    assert.equal(row.decision,undefined);
    const judge={note:'',confirmed:true,delayBasis:row.delay!.basis,delayDayReviews:row.delay!.dayItems!
      .filter(day=>day.dayNumber!==2).map(day=>({
        dayNumber:day.dayNumber,original:day.original,responsibility:day.dayNumber===1?'requester' as const:'self' as const,
        reason:day.dayNumber===1?'核实为等待需求':'核实为运营原因',
      }))};
    const change=(action:string,decisions:Record<string,any>=view.decisions)=>changePerformance(db,supervisor,performanceSubmissionSchema.parse({month:view.month,staff:view.staff,revision:view.revision,basis:view.basis,action,decisions}),now);
    const key=row.id;
    const confirmRow = (current: Awaited<ReturnType<typeof read>>) => changePerformance(db, supervisor, performanceSubmissionSchema.parse({
      action: 'confirm_row', month: current.month, staff: current.staff, revision: current.revision, basis: current.basis, rowId: key,
    }), now);
    await assert.rejects(confirmRow(view), /暂无可以直接确认/);
    const partial=await change('preview',{[key]:{...judge,delayDayReviews:judge.delayDayReviews.slice(0,1)}});
    assert.equal(partial.result?.delayAmount,0,'更正已填的第一天时，第三天缺归属仍计零');
    assert.equal(partial.rows.find(item=>item.id===key)?.delay?.unassignedDays,1);
    await assert.rejects(change('save',{[key]:{...judge,delayDayReviews:[judge.delayDayReviews[0],judge.delayDayReviews[0]]}}),/日期不能重复/);
    const forged=structuredClone(judge);forged.delayDayReviews[0].original.reason='伪造原话';
    await assert.rejects(change('save',{[key]:forged}),/原填写内容不能改写/);
    view=await change('save',{[key]:judge});
    row=view.rows.find(row=>row.id===key)!;
    assert.equal(row.amount,200);assert.equal(view.result!.delayDays,1);assert.equal(row.status,'ready');assert.equal(view.proposedResult!.delayAmount,200);
    assert.deepEqual([row.delay?.chargedDays,row.delay?.waivedDays,row.delay?.unassignedDays],[1,2,0]);
    assert.equal(row.decision!.delayDayReviews![0].reason,'核实为等待需求');
    assert.equal(row.decision!.delayDayReviews![0].original.reason,'运营原话 1');
    assert.deepEqual(await db.select().from(s.operationsScheduleDelayReason),savedReasons);
    const summary=await monthly();assert.equal(summary.publication.operationalDelayed,1);assert.equal(summary.scheduleRows[0].mixed,true);
    view=await change('finalize');
    const changed=date('2027-01-03T13:00:00');
    await db.update(s.operationsScheduleDelayReason).set({reason:'运营补充后的原话',updatedAt:changed}).where(eq(s.operationsScheduleDelayReason.id,savedReasons[0].id));
    assert.equal((await monthly()).publication.unattributedDelayed,1);
    const frozen=await read();assert.equal(frozen.result!.delayAmount,200);assert.equal(frozen.rows.find(r=>r.id===key)!.decision!.delayDayReviews![0].original.reason,'运营原话 1');
    view=await change('reopen');assert.equal(view.canFinalize,true);
    const refreshed=view.rows.find(r=>r.id===key)!;
    assert.equal(refreshed.decision,undefined);
    assert.deepEqual([refreshed.delay?.chargedDays,refreshed.delay?.waivedDays,refreshed.delay?.unassignedDays],[1,1,1]);
    const noCharge={note:'',confirmed:true,delayBasis:refreshed.delay!.basis,delayDayReviews:refreshed.delay!.dayItems!.map(day=>({dayNumber:day.dayNumber,original:day.original,responsibility:'external' as const,reason:day.original.reason||'核实为外部原因'}))};
    view=await change('save',{[key]:noCharge});assert.equal(view.result!.delayAmount,0);assert.equal(view.canFinalize,true);
    assert.equal((await monthly()).publication.nonOperationalDelayed,1);
    view=await change('save',{[key]:{...noCharge,delayDayReviews:[]}});
    assert.equal(view.result!.delayAmount,200);
    assert.equal(view.decisions[key],undefined,'清除人工更正后回到原归属试算');
    await db.insert(s.operationsScheduleDelayReason).values({
      scheduleId: schedule.id, planRevision: 0, dayNumber: 3, dueAt: new Date(planned.getTime() + 2 * 3600000 + 2 * 86400000),
      responsibility: 'external', reason: '隔离验收 · 补齐归属', changedById: operator.id, changedByLabel: operator.username, updatedAt: now,
    });
    const complete = await read();
    const publicationBefore = (await monthly()).publication;
    const confirmedRow = await confirmRow(complete);
    assert.equal(confirmedRow.result?.total, complete.result?.total);
    assert.deepEqual(confirmedRow.rows.find(item => item.id === key)?.resultConfirmation?.result, {delayAmount: 200});
    assert.equal(confirmedRow.rows.find(item => item.id === key)?.decision, undefined);
    assert.deepEqual((await monthly()).publication, publicationBefore);
    // 更正为无延期后仍在原结算月份展示，但零档不能继续阻塞终审。
    await db.update(s.operationsContentSchedule).set({actualPublishAt:planned,completionStatus:'on_time'}).where(eq(s.operationsContentSchedule.id,schedule.id));
    const zero=await read();assert.equal(zero.rows.find(r=>r.id===key)!.delay!.days,0);assert.equal(zero.rows.find(r=>r.id===key)!.status,'ready');assert.equal(zero.canFinalize,true);
    assert.equal(zero.rows.find(r => r.id === key)?.resultConfirmation, undefined);
  } finally {await pg.close();}
});
