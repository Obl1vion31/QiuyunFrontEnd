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
    const bill = {note: '核对到实际多花 50 元', confirmed: true, extraAmount: 50, decisionEvidence: '隔离审批记录'};
    const decisions = (agreementScope?: string) => ({['budget:' + post.id]: {...bill, agreementScope}});
    assert.equal((await settlement('preview', {decisions: decisions()})).result!.total, 7000);
    await assert.rejects(settlement('preview', {decisions: decisions('补充协议第 2 条')}), /生效协议/);
    const config = await settlement('agreement', {agreement: {effectiveMonth: '2027-01', reference: '隔离补充协议'}}, date('2026-12-15T10:00:00'));
    assert.equal(config.revision, 1);
    assert.equal(config.agreementApplies, true);
    const prior = await readPerformance(db, supervisor, '2026-12', operator.id, readNow);
    assert.equal(prior.agreementApplies, false);
    assert.equal(prior.rules.priorFixedAmount, 7000);
    assert.equal((await settlement('preview', {revision: 1, decisions: decisions()})).result!.overspendAmount, 0);
    const draft = await settlement('save', {revision: 1, decisions: decisions('补充协议第 2 条')});
    assert.equal(draft.result!.overspendAmount, 50);
    assert.equal(draft.result!.total, 6950);
    assert.equal(draft.proposedResult!.total, 7000);
    await assert.rejects(settlement('finalize', {revision: 2, basis: '0'.repeat(64)}), /重新预览/);
    const confirmed = await settlement('finalize', {revision: 2, basis: draft.basis});
    assert.equal(confirmed.status, 'confirmed');
    assert.equal(confirmed.history[0].total, 6950);
    const reopen = await settlement('reopen', {revision: 3});
    assert.equal(reopen.status, 'draft');
    const employee = await readPerformance(db, operator, '2027-01', operator.id, readNow);
    assert.equal(employee.result!.total, 6950);
    assert.equal(employee.rows.every(row => !row.decision && row.sources.length === 0), true);
    const revised = await settlement('save', {revision: 4, decisions: {
      ['budget:' + post.id]: {...bill, note: '更正后确认 25 元', extraAmount: 25, agreementScope: '补充协议第 2 条'},
    }});
    const current = await settlement('finalize', {revision: 5, basis: revised.basis});
    assert.equal(current.result!.total, 6975);
    const old = await readPerformance(db, supervisor, '2027-01', operator.id, readNow, 1);
    assert.equal(old.viewingVersion, 1);
    assert.equal(old.status, 'confirmed');
    assert.equal(old.canFinalize, false);
    assert.equal(old.revision, 0);
    assert.equal(old.result!.total, 6950);
    assert.equal(old.rules.version, 2);
    assert.equal(old.decisions['budget:' + post.id].extraAmount, 50);
    const staffHistory = await readPerformance(db, operator, '2027-01', operator.id, readNow, 1);
    assert.equal(staffHistory.result!.total, 6950);
    assert.equal(staffHistory.history[0].version, 2);
    assert.deepEqual(staffHistory.decisions, {});
    assert.ok(staffHistory.rows.every(row => !row.decision && row.sources.length === 0));

    const versionOne = eq(s.operationsPerformanceVersion.version, 1);
    const [stored] = await db.select().from(s.operationsPerformanceVersion).where(versionOne);
    const {promotionBudgets, ...priorRules} = stored.snapshot.rules;
    assert.deepEqual(promotionBudgets, {pureTesting: 800, continuousTesting: 200, continuousTotal: 1000});
    const oldRows = stored.snapshot.rows.map(row => ({
      ...row, sources: row.sources.filter(item => row.kind !== 'budget' || item.label !== '测试计划'),
    }));
    await db.update(s.operationsPerformanceVersion).set({
      snapshot: {...stored.snapshot, rows: oldRows, rules: {...priorRules, version: 1}},
    }).where(versionOne);
    const legacyHistory = await readPerformance(db, supervisor, '2027-01', operator.id, readNow, 1);
    assert.equal(legacyHistory.rules.version, 1);
    assert.equal(legacyHistory.rules.promotionBudgets, undefined);
    assert.equal(legacyHistory.result!.total, 6950);
    assert.deepEqual(legacyHistory.rows, oldRows);

    await assert.rejects(readPerformance(db, operator, '2027-01', supervisor.id, readNow, 1), /管理员/);
    await assert.rejects(readPerformance(db, supervisor, '2027-01', operator.id, readNow, 3), {status: 404});
    assert.throws(() => parsePerformanceVersion('0'), {status: 422});
    assert.throws(() => parsePerformanceVersion('1.5'), {status: 422});
  } finally { await pg.close(); }
});


test('预算实施前保留历史消耗，有效额度下的真实超支才进入待核对', async () => {
  const pg = new PGlite();
  try {
    await migrateFixture(pg);
    const db = drizzle(pg, {schema: s}) as unknown as Database;
    async function promote(title: string, operationType: OperationType | null) {
      const [post] = await db.insert(s.operationsContent).values({operationType}).returning();
      const [version] = await db.insert(s.operationsContentVersion).values({
        contentId: post.id, versionNumber: 0, workType: 'new', contentName: title,
        subjectId: 'tmua', categoryId: 'small-class-or-tutoring',
      }).returning();
      const published = date('2026-11-01T09:00:00');
      const [schedule] = await db.insert(s.operationsContentSchedule).values({
        contentVersionId: version.id, planEffectiveAt: published, createdAt: published,
        plannedPublishAt: published, actualPublishAt: published, isPromoted: true,
        completionStatus: 'on_time', promotionStatus: 'testing',
      }).returning();
      const [campaign] = await db.insert(s.operationsPromotionCampaign).values({
        scheduleId: schedule.id, startedOn: '2026-11-01', initialStage: 'testing',
        currentStage: 'testing', currentStatus: 'testing', dailyReviewEnabledOn: '2026-11-01',
      }).returning();
      return {post, campaign};
    }
    const pure = await promote('纯推广', 'promotion_only');
    const continuous = await promote('推广后持续复盘', 'promotion_then_continuous');
    const testOverrun = await promote('测试超支但总额内', 'promotion_then_continuous');
    const legacy = await promote('旧推广未填运营类型', null);
    const adjusted = await promote('事后批准增额', 'promotion_only');
    const oldApproval = await promote('历史已有明确批准', 'promotion_only');
    const budgets = {testPlanFen: 100000, scaleCapFen: null, totalCapFen: null};
    const original = {testPlanFen: null, scaleCapFen: null, totalCapFen: null};
    const unapprovedEntry = {...original, testPlanFen: 150000};
    await db.insert(s.operationsPromotionBudget).values([
      {contentId: pure.post.id, ...unapprovedEntry,
        history: [{at: date('2026-11-01T10:00:00').toISOString(), actorId: supervisor.id, reason: '',
          before: original, after: unapprovedEntry}]},
      {contentId: adjusted.post.id, ...budgets,
        history: [{at: date('2026-12-20T10:00:00').toISOString(), actorId: supervisor.id, reason: '批准提高测试额度',
          before: original, after: budgets}]},
      {contentId: oldApproval.post.id, ...budgets,
        history: [{at: date('2026-11-10T10:00:00').toISOString(), actorId: supervisor.id, reason: '历史明确批准额度',
          before: original, after: budgets}]},
    ]);
    function spend(post: Awaited<ReturnType<typeof promote>>, metricDate: string, spend: string, stageTypeSnapshot: 'testing' | 'scaling' = 'testing') {
      return {
        campaignId: post.campaign.id, metricDate, spend, stageTypeSnapshot, dailyStatus: 'active' as const,
        platformOpenCount: 0, actualOpenCount: 0, platformLeadCount: 0, actualLeadCount: 0, reviewDecision: stageTypeSnapshot === 'testing' ? 'test_continue' : 'scaling_continue',
      };
    }
    await db.insert(s.operationsPromotionDailyMetric).values([
      spend(pure, '2026-11-30', '960.00'), spend(pure, '2026-12-01', '0.00'), spend(pure, '2027-01-03', '1.00'),
      spend(continuous, '2026-11-02', '240.00'), spend(continuous, '2026-11-30', '760.00', 'scaling'),
      spend(continuous, '2026-12-02', '0.01', 'scaling'), spend(continuous, '2027-01-02', '0.00', 'scaling'),
      spend(testOverrun, '2026-11-04', '241.00'), spend(testOverrun, '2026-12-05', '0.01'),
      spend(legacy, '2026-11-06', '1200.00'),
      spend(adjusted, '2026-12-12', '980.00'), spend(adjusted, '2027-01-04', '100.00'),
      spend(oldApproval, '2026-11-12', '1200.01'),
    ]);
    const dateOfRead = date('2027-02-02T10:00:00');
    const readBudgetRows = async (month: string) => new Map((await readPerformanceSources(db, month, {}, null, dateOfRead)).rows
      .filter(row => row.kind === 'budget').map(row => [row.id, row]));
    const november = await readBudgetRows('2026-11');
    const budget = (rows: Awaited<ReturnType<typeof readBudgetRows>>, post: Awaited<ReturnType<typeof promote>>) => rows.get('budget:' + post.post.id)!;
    const source = (row: ReturnType<typeof budget>, label: string) => row.sources.find(item => item.label === label)?.value;
    assert.equal(budget(november, pure).status, 'ready');
    assert.equal(source(budget(november, pure), '测试计划'), 800);
    assert.equal(source(budget(november, pure), '测试上限'), 960);
    assert.equal(source(budget(november, pure), '整帖总额'), undefined);
    assert.equal(budget(november, continuous).status, 'ready');
    assert.equal(source(budget(november, continuous), '测试计划'), 200);
    assert.equal(source(budget(november, continuous), '测试上限'), 240);
    assert.equal(source(budget(november, continuous), '整帖总额'), 1000);
    assert.equal(budget(november, testOverrun).status, 'ready', '启用前的消耗不按后来制定的额度列为超支');
    assert.equal(budget(november, testOverrun).observed, 241);
    assert.equal(budget(november, legacy).status, 'ready');
    assert.equal(budget(november, legacy).observed, 1200);
    assert.equal(source(budget(november, legacy), '测试上限'), 960);
    assert.equal(budget(november, oldApproval).status, 'pending', '当时已有明确批准额度的历史超支仍可核对');
    assert.equal(source(budget(november, oldApproval), '测试上限'), 1200);
    const december = await readBudgetRows('2026-12');
    assert.equal(budget(december, pure).status, 'ready', '本月无新增消耗，不新增超支待核对');
    assert.equal(budget(december, continuous).status, 'pending');
    assert.equal(budget(december, continuous).observed, 0.01);
    assert.equal(source(budget(december, continuous), '累计消耗'), 1000.01);
    assert.equal(budget(december, testOverrun).status, 'pending');
    assert.equal(budget(december, adjusted).status, 'pending', '增额前的当月消耗按当时额度核对');
    assert.equal(source(budget(december, adjusted), '测试上限'), 1200);
    const january = await readBudgetRows('2027-01');
    assert.equal(budget(january, pure).status, 'pending', '同一原帖跨月累计用完额度后再花才提示');
    assert.equal(budget(january, continuous).status, 'ready', '以前的超支不因本月零消耗重复待核对');
    assert.equal(budget(january, adjusted).status, 'ready', '已生效的增额保留');
  } finally { await pg.close(); }
});
