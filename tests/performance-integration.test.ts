import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {migrateFixture} from './migrate-fixture';
import * as s from '../src/db/schema';
import type {Database} from '../src/db/client';
import {changePerformance, parsePerformanceVersion, performanceSubmissionSchema, readPerformance} from '../src/db/performance';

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
    assert.equal(old.rules.version, 1);
    assert.equal(old.decisions['budget:' + post.id].extraAmount, 50);
    const staffHistory = await readPerformance(db, operator, '2027-01', operator.id, readNow, 1);
    assert.equal(staffHistory.result!.total, 6950);
    assert.equal(staffHistory.history[0].version, 2);
    assert.deepEqual(staffHistory.decisions, {});
    assert.ok(staffHistory.rows.every(row => !row.decision && row.sources.length === 0));
    await assert.rejects(readPerformance(db, operator, '2027-01', supervisor.id, readNow, 1), /管理员/);
    await assert.rejects(readPerformance(db, supervisor, '2027-01', operator.id, readNow, 3), {status: 404});
    assert.throws(() => parsePerformanceVersion('0'), {status: 422});
    assert.throws(() => parsePerformanceVersion('1.5'), {status: 422});
  } finally { await pg.close(); }
});
