import assert from 'node:assert/strict';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {budgetAmountInput,calculatePromotionBudget,presetPromotionBudget,promotionBudgetType,resolvePromotionBudget} from '../src/db/promotion-budget-rules';
import {assertPromotionBudgetCanStart,readPromotionBudget,savePromotionBudget} from '../src/db/promotion-budget';
import {changePromotionTimeline,promotionSnapshot,timelineSchema} from '../src/db/promotion-timeline';
import {registerPublication} from '../src/db/publication-workflow';
import {publicationSchema} from '../src/db/validation';
import {eq} from 'drizzle-orm';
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

test('建议金额保持参考，实际额度按首次登记的业务日和调额时点读取', () => {
  const empty={testPlanFen:null,scaleCapFen:null,totalCapFen:null};
  assert.deepEqual(presetPromotionBudget('promotion_only'),{...empty,testPlanFen:80_000});
  assert.deepEqual(presetPromotionBudget('promotion_then_continuous'),{...empty,testPlanFen:20_000,totalCapFen:100_000});
  assert.deepEqual(resolvePromotionBudget('promotion_only'),empty);
  assert.deepEqual(resolvePromotionBudget('promotion_then_continuous'),empty);
  assert.deepEqual(resolvePromotionBudget(promotionBudgetType(null,true)),empty);

  const legacy={...empty,testPlanFen:75_000,scaleCapFen:60_000,totalCapFen:120_000};
  const exception={...legacy,testPlanFen:30_000};
  const history=[
    {at:'2026-11-15T02:00:00.000Z',effectiveOn:'2026-11-14',reason:'',before:empty,after:legacy},
    {at:'2026-11-18T00:00:00.000Z',reason:'追加测试额度已确认',before:legacy,after:exception},
    {at:'2026-11-25T00:00:00.000Z',reason:'确认清空测试额度',before:exception,after:{...exception,testPlanFen:null}},
  ];
  const read=(asOf?:string)=>resolvePromotionBudget('promotion_then_continuous',history,asOf);
  assert.deepEqual(read('2026-11-13T15:59:59.000Z'),empty);
  assert.deepEqual(read('2026-11-14T15:59:59.000Z'),legacy);
  assert.deepEqual(read('2026-11-20T00:00:00.000Z'),exception);
  assert.deepEqual(read(),{...exception,testPlanFen:null});
  assert.deepEqual(resolvePromotionBudget('non_promotion_instant',history),empty);
  assert.deepEqual(resolvePromotionBudget('promotion_only',history),{...exception,testPlanFen:null,totalCapFen:null});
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
    assert.equal((await readPromotionBudget(db,fresh.id)).testPlanFen,null);
    await assert.rejects(assertPromotionBudgetCanStart(db,fresh.id,'testing','2026-12-01'),/填写实际测试预算/);
    await assertPromotionBudgetCanStart(db,fresh.id,'testing','2026-12-01',false);
    assert.deepEqual(await db.select().from(schema.operationsPromotionBudget),[]);

    await assertPromotionBudgetCanStart(db,content.id,'testing','2026-11-30');
    await db.transaction(tx=>savePromotionBudget(tx,content.id,{testPlanFen:100_000,totalCapFen:140_000,scaleCapFen:60_000},employee));
    await assert.rejects(db.transaction(tx=>savePromotionBudget(tx,content.id,{testPlanFen:110_000},employee,{expectedRevision:1,reason:'隔离测试'})),/管理员/);
    await assert.rejects(db.transaction(tx=>savePromotionBudget(tx,content.id,{testPlanFen:110_000},admin,{expectedRevision:0,reason:'隔离测试'})),/预算已被更新/);
    const budget=await readPromotionBudget(db,content.id);
    assert.deepEqual([budget.testSpentFen,budget.scaleSpentFen,budget.testRemainingFen,budget.scaleRemainingFen],[120_000,10_000,0,10_000]);
    await assert.rejects(assertPromotionBudgetCanStart(db,content.id,'testing','2026-12-01'),/已达到投放预算上限/);
    await assertPromotionBudgetCanStart(db,content.id,'scaling','2026-12-01');
    await db.transaction(tx=>savePromotionBudget(tx,content.id,{testPlanFen:110_000},admin,{expectedRevision:1,reason:'复测额度已批准'}));
    assert.equal((await readPromotionBudget(db,content.id)).testRemainingFen,10_000);
    await db.transaction(tx=>savePromotionBudget(tx,content.id,{testPlanFen:null},admin,{expectedRevision:2,reason:'确认清空测试额度'}));
    assert.equal((await readPromotionBudget(db,content.id)).testPlanFen,null);
    const [stored]=await db.select().from(schema.operationsPromotionBudget);
    assert.equal(stored.history[1].actorId,admin.id);
    assert.deepEqual([stored.history[1].before.testPlanFen,stored.history[1].after.testPlanFen],[100_000,110_000]);
    assert.equal(stored.history[2].after.testPlanFen,null);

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

test('持续复盘登记整帖预算，员工首次测试须填实际金额并原子保存', async () => {
  const pg=new PGlite();
  try {
    await migrateFixture(pg);
    const db=drizzle(pg,{schema});
    const employee={id:'budget-employee',username:'隔离员工',role:'employee' as const};
    const now=new Date('2026-12-07T10:00:00+08:00');
    const planned=new Date('2026-12-06T10:00:00+08:00');
    for(const operationType of ['promotion_only','promotion_then_continuous'] as const){
      const continuous=operationType==='promotion_then_continuous';
      const [content]=await db.insert(schema.operationsContent).values({operationType}).returning();
      const [version]=await db.insert(schema.operationsContentVersion).values({
        contentId:content.id,contentName:'隔离业务预算',subjectId:'tmua',categoryId:'promotional-handout',versionNumber:0,workType:'new',
      }).returning();
      const [schedule]=await db.insert(schema.operationsContentSchedule).values({
        contentVersionId:version.id,plannedPublishAt:planned,isPromoted:true,promotionStatus:'pending',completionStatus:'pending',
      }).returning();
      const publication={expectedPlanRevision:0,expectedPublicationRevision:0,actualPublishAt:'2026-12-06T10:00',
        projectDocUrl:'https://example.test/doc',publicationUrl:'https://www.xiaohongshu.com/explore/'+(continuous?'a':'b').repeat(24)};
      if(continuous){
        await assert.rejects(registerPublication(db,schedule.id,publicationSchema.parse(publication),[],false,employee,now),/整帖总预算/);
        assert.equal((await promotionSnapshot(db,schedule.id)).schedule.actualPublishAt,null);
      }
      await registerPublication(db,schedule.id,publicationSchema.parse({...publication,...(continuous?{totalBudget:'1250'}:{})}),[],false,employee,now);
      assert.equal((await readPromotionBudget(db,content.id)).totalCapFen,continuous?125_000:null);
      const input={scheduleId:schedule.id,reviewDate:'2026-12-06',action:'start_testing'};
      await assert.rejects(changePromotionTimeline(db,timelineSchema.parse(input),employee,now),/填写实际测试预算/);
      assert.equal((await promotionSnapshot(db,schedule.id)).campaigns.length,0);
      const start=timelineSchema.parse({...input,testBudget:continuous?'250':'900'});
      await changePromotionTimeline(db,start,employee,now);
      await changePromotionTimeline(db,start,employee,now);
      const budget=await readPromotionBudget(db,content.id);
      assert.equal(budget.testPlanFen,continuous?25_000:90_000);
      assert.equal(budget.testCapFen,continuous?30_000:108_000);
      assert.equal((await promotionSnapshot(db,schedule.id)).campaigns.length,1);
      const [official]=await db.select().from(schema.operationsPromotionBudget).where(eq(schema.operationsPromotionBudget.contentId,content.id));
      assert.equal(official.history.length,continuous?2:1);
      assert.equal(official.history.at(-1)?.effectiveOn,'2026-12-06');
      assert.equal(official.history.at(-1)?.at,now.toISOString());
    }

    const [legacy]=await db.insert(schema.operationsContent).values({operationType:'promotion_only'}).returning();
    const [legacyVersion]=await db.insert(schema.operationsContentVersion).values({
      contentId:legacy.id,contentName:'十一月起投的隔离样例',subjectId:'tmua',categoryId:'promotional-handout',versionNumber:0,workType:'new',
    }).returning();
    const legacyDate=new Date('2026-11-30T10:00:00+08:00');
    const [legacySchedule]=await db.insert(schema.operationsContentSchedule).values({
      contentVersionId:legacyVersion.id,plannedPublishAt:legacyDate,actualPublishAt:legacyDate,isPromoted:true,promotionStatus:'awaiting_promotion',completionStatus:'on_time',
    }).returning();
    const legacyAction={scheduleId:legacySchedule.id,reviewDate:'2026-11-30'};
    await changePromotionTimeline(db,timelineSchema.parse({...legacyAction,action:'start_testing'}),employee,now);
    await changePromotionTimeline(db,timelineSchema.parse({...legacyAction,action:'pause',reason:'暂缓测试'}),employee,now);
    const [range]=(await promotionSnapshot(db,legacySchedule.id)).ranges;
    const restart={...legacyAction,action:'next',rangeId:range.id,nextDecision:'restart_testing'};
    await assert.rejects(changePromotionTimeline(db,timelineSchema.parse(restart),employee,now),/填写实际测试预算/);
    await changePromotionTimeline(db,timelineSchema.parse({...restart,testBudget:'800'}),employee,now);
    const [legacyBudget]=await db.select().from(schema.operationsPromotionBudget).where(eq(schema.operationsPromotionBudget.contentId,legacy.id));
    assert.equal(legacyBudget.history[0].effectiveOn,'2026-12-01');
    assert.equal(legacyBudget.testPlanFen,80_000);
    assert.equal((await promotionSnapshot(db,legacySchedule.id)).ranges[0].nextEffectiveOn,'2026-12-01');
  } finally { await pg.close(); }
});
