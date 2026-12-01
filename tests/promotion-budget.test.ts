import assert from 'node:assert/strict';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {budgetAmountInput,calculatePromotionBudget,promotionBudgetType,resolvePromotionBudget} from '../src/db/promotion-budget-rules';
import {assertPromotionBudgetCanStart,readPromotionBudget,savePromotionBudget} from '../src/db/promotion-budget';
import {readScheduleDependency,saveScheduleDependency} from '../src/db/schedule-dependency';
import * as schema from '../src/db/schema';
import {migrateFixture} from './migrate-fixture';

test('测试上限按计划的 120%，余额同时受分阶段和整帖额度约束', () => {
  assert.equal(budgetAmountInput.parse('1000'),100_000);
  assert.equal(budgetAmountInput.parse(''),undefined);
  for (const invalid of ['0','-30','12.345','10000000']) assert.equal(budgetAmountInput.safeParse(invalid).success,false);
  const spend={testSpentFen:90_000,scaleSpentFen:25_000,totalSpentFen:115_000};
  const budget=calculatePromotionBudget({testPlanFen:100_000,scaleCapFen:60_000,totalCapFen:130_000},spend);
  assert.equal(budget.testCapFen,120_000);
  assert.equal(budget.testRemainingFen,15_000);
  assert.equal(budget.scaleRemainingFen,15_000);
  assert.equal(budget.totalRemainingFen,15_000);
  const optional=calculatePromotionBudget({testPlanFen:100_001,scaleCapFen:null,totalCapFen:null},spend);
  assert.equal(optional.testCapFen,120_001);
  assert.equal(optional.testRemainingFen,30_001);
  assert.equal(optional.scaleRemainingFen,null);
});

test('固定预算只用于推广帖，历史只采用当时明确批准的调整', () => {
  const empty={testPlanFen:null,scaleCapFen:null,totalCapFen:null};
  const zero={testSpentFen:0,scaleSpentFen:0,totalSpentFen:0};
  const regular=calculatePromotionBudget(resolvePromotionBudget('promotion_only'),zero);
  assert.deepEqual([regular.testPlanFen,regular.testCapFen,regular.totalCapFen],[80_000,96_000,null]);
  const continuous=calculatePromotionBudget(resolvePromotionBudget('promotion_then_continuous'),zero);
  assert.deepEqual([continuous.testPlanFen,continuous.testCapFen,continuous.totalCapFen],[20_000,24_000,100_000]);
  assert.deepEqual(resolvePromotionBudget('non_promotion_instant'),empty);
  assert.deepEqual(resolvePromotionBudget(promotionBudgetType(null,false)),empty);
  assert.equal(resolvePromotionBudget(promotionBudgetType(null,true)).testPlanFen,80_000);

  const legacy={...empty,testPlanFen:75_000,scaleCapFen:60_000,totalCapFen:120_000};
  const exception={...legacy,testPlanFen:30_000};
  const history=[
    {at:'2026-11-10T00:00:00Z',reason:'',before:empty,after:legacy},
    {at:'2026-11-18T00:00:00Z',reason:'追加测试额度已确认',before:legacy,after:exception},
    {at:'2026-11-25T00:00:00Z',reason:'恢复标准额度',before:{...empty,testPlanFen:30_000,scaleCapFen:60_000},after:{...empty,scaleCapFen:60_000}},
  ];
  const read=(asOf?:string)=>resolvePromotionBudget('promotion_then_continuous',history,asOf);
  assert.deepEqual(read('2026-11-15T00:00:00Z'),{testPlanFen:20_000,scaleCapFen:60_000,totalCapFen:100_000});
  assert.deepEqual(read('2026-11-20T00:00:00Z'),{testPlanFen:30_000,scaleCapFen:60_000,totalCapFen:100_000});
  assert.deepEqual(read(),{testPlanFen:20_000,scaleCapFen:60_000,totalCapFen:100_000});
});

test('跨版本累计预算、批准调整与独立提需求记录', async () => {
  const pg=new PGlite();
  try {
    await migrateFixture(pg);
    const db=drizzle(pg,{schema});
    const [content]=await db.insert(schema.operationsContent).values({operationType:'promotion_then_continuous'}).returning();
    const [first]=await db.insert(schema.operationsContentVersion).values({
      contentId:content.id,contentName:'隔离投放原帖',subjectId:'tmua',categoryId:'promotional-handout',versionNumber:0,workType:'new',
    }).returning();
    const [second]=await db.insert(schema.operationsContentVersion).values({
      contentId:content.id,contentName:'隔离投放改版',subjectId:'tmua',categoryId:'promotional-handout',versionNumber:1,workType:'revision',sourceVersionId:first.id,
    }).returning();
    const plannedAt=new Date('2026-11-27T02:00:00Z');
    const [original,revised]=await db.insert(schema.operationsContentSchedule).values([first.id,second.id].map(contentVersionId=>({
      contentVersionId,plannedPublishAt:plannedAt,isPromoted:true,promotionStatus:'testing',completionStatus:'pending',
    }))).returning();
    const [before,after]=await db.insert(schema.operationsPromotionCampaign).values([original.id,revised.id].map(scheduleId=>({
      scheduleId,startedOn:'2026-11-27',initialStage:'testing' as const,currentStage:'testing' as const,currentStatus:'testing' as const,
    }))).returning();
    for (const [campaignId,metricDate,stageTypeSnapshot,spend] of [
      [before.id,'2026-11-27','testing','700.00'],
      [after.id,'2026-11-27','testing','300.00'],
      [after.id,'2026-11-28','testing','200.00'],
      [after.id,'2026-11-29','scaling','100.00'],
    ] as const) {
      await db.insert(schema.operationsPromotionDailyMetric).values({
        campaignId,metricDate,stageTypeSnapshot,spend,dailyStatus:'active',recordKind:'regular',
        platformOpenCount:0,actualOpenCount:0,platformLeadCount:0,actualLeadCount:0,
        reviewDecision:stageTypeSnapshot==='testing'?'test_continue':'scaling_continue',
      });
    }
    const employee={id:'employee-fixture',username:'employee-fixture',role:'employee' as const};
    const admin={id:'admin-fixture',username:'admin-fixture',role:'admin' as const};
    const [fresh]=await db.insert(schema.operationsContent).values({operationType:'promotion_only'}).returning();
    assert.equal((await readPromotionBudget(db,fresh.id)).testPlanFen,80_000);
    await assertPromotionBudgetCanStart(db,fresh.id,'testing','2026-12-01');
    assert.deepEqual(await db.select().from(schema.operationsPromotionBudget),[]);

    await assertPromotionBudgetCanStart(db,content.id,'testing','2026-11-30');
    const preset=await readPromotionBudget(db,content.id);
    assert.deepEqual([preset.testPlanFen,preset.testCapFen,preset.totalCapFen,preset.revision],[20_000,24_000,100_000,0]);
    await assert.rejects(assertPromotionBudgetCanStart(db,content.id,'testing','2026-12-01'),/已达到投放预算上限/);
    await assert.rejects(assertPromotionBudgetCanStart(db,content.id,'scaling','2026-12-01'),/已达到投放预算上限/);
    await db.transaction(tx=>savePromotionBudget(tx,content.id,{scaleCapFen:60_000},employee));
    await assert.rejects(db.transaction(tx=>savePromotionBudget(tx,content.id,{testPlanFen:110_000},employee,{expectedRevision:1,reason:'隔离测试'})),/管理员/);
    await assert.rejects(db.transaction(tx=>savePromotionBudget(tx,content.id,{testPlanFen:110_000},admin,{expectedRevision:0,reason:'隔离测试'})),/预算已被更新/);
    await db.transaction(tx=>savePromotionBudget(tx,content.id,{testPlanFen:100_000,totalCapFen:140_000},admin,{expectedRevision:1,reason:'追加额度已批准'}));
    const budget=await readPromotionBudget(db,content.id);
    assert.deepEqual([budget.testSpentFen,budget.scaleSpentFen,budget.testRemainingFen,budget.scaleRemainingFen],[120_000,10_000,0,10_000]);
    await assert.rejects(assertPromotionBudgetCanStart(db,content.id,'testing','2026-12-01'),/已达到投放预算上限/);
    await assertPromotionBudgetCanStart(db,content.id,'scaling','2026-12-01');
    await db.transaction(tx=>savePromotionBudget(tx,content.id,{testPlanFen:110_000},admin,{expectedRevision:2,reason:'复测额度已批准'}));
    assert.equal((await readPromotionBudget(db,content.id)).testRemainingFen,10_000);
    await db.transaction(tx=>savePromotionBudget(tx,content.id,{testPlanFen:20_000},admin,{expectedRevision:3,reason:'恢复标准测试额度'}));
    assert.equal((await readPromotionBudget(db,content.id)).testPlanFen,20_000);
    const [stored]=await db.select().from(schema.operationsPromotionBudget);
    assert.equal(stored.history[2].actorId,admin.id);
    assert.deepEqual([stored.history[2].before.testPlanFen,stored.history[2].after.testPlanFen],[100_000,110_000]);
    assert.equal(stored.history[3].after.testPlanFen,null);

    const dependencyRequiredBy=new Date('2026-11-24T02:00:00Z');
    const dependencyProposedAt=new Date('2026-11-23T02:00:00Z');
    await assert.rejects(db.transaction(tx=>saveScheduleDependency(tx,original.id,plannedAt,{dependencyProposedAt},employee)),/最晚提需求/);
    await db.transaction(tx=>saveScheduleDependency(tx,original.id,plannedAt,{dependencyRequiredBy,dependencyProposedAt,dependencyNote:'隔离依据'},employee));
    const dependency=await readScheduleDependency(db,original.id);
    assert.equal(dependency?.proposedAt?.toISOString(),dependencyProposedAt.toISOString());
    assert.equal(dependency?.history[0].actorId,employee.id);
    assert.equal(await readScheduleDependency(db,revised.id),null);
    await assert.rejects(db.transaction(tx=>saveScheduleDependency(tx,original.id,plannedAt,{dependencyRevision:0,dependencyNote:'旧版保存'},employee)),/提需求记录已被更新/);
  } finally { await pg.close(); }
});
