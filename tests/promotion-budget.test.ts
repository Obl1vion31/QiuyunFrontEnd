import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {budgetAmountInput,calculatePromotionBudget,promotionBudgetType,promotionDecisionBudget,resolvePromotionBudget} from '../src/db/promotion-budget-rules';
import {assertPromotionBudgetCanStart,readPromotionBudget,savePromotionBudget} from '../src/db/promotion-budget';
import {changePromotionTimeline,promotionSnapshot,timelineFingerprint,timelineSchema} from '../src/db/promotion-timeline';
import {requestUsedMessage} from '../src/db/business-messages';
import {meetingNextDecision} from '../src/db/meeting-decision-rules.mjs';
import {saveHistoricalPromotionDay} from '../src/db/promotion-day-edit';
import {promotionDailySchema,promotionDailyInputFromForm,promotionDailyUpdateInputFromForm,promotionDailyUpdateSchema} from '../src/db/promotion-validation';
import {requireDailySaved,writePromotionDaily} from '../src/db/promotion-daily-write';
import {registerPublication} from '../src/db/publication-workflow';
import {publicationSchema} from '../src/db/validation';
import {eq} from 'drizzle-orm';
import {readScheduleDependency,saveScheduleDependency} from '../src/db/schedule-dependency';
import * as schema from '../src/db/schema';
import {migrateFixture} from './migrate-fixture';

test('测试上限按计划的 120%，测试和放量共用整帖额度', () => {
  assert.equal(budgetAmountInput.parse('1000'),100_000);
  assert.equal(budgetAmountInput.parse(''),undefined);
  for (const invalid of ['0','-30','12.345','10000000']) assert.equal(budgetAmountInput.safeParse(invalid).success,false);
  const spend={testSpentFen:90_000,scaleSpentFen:25_000,totalSpentFen:115_000};
  const budget=calculatePromotionBudget({testPlanFen:100_000,scaleCapFen:5_000,totalCapFen:130_000},spend);
  assert.equal(budget.testCapFen,120_000);
  assert.equal(budget.testRemainingFen,15_000);
  assert.ok(!('scaleCapFen' in budget), '历史放量额度不进入现行预算');
  assert.equal(budget.totalRemainingFen,15_000);
  const optional=calculatePromotionBudget({testPlanFen:100_001,scaleCapFen:null,totalCapFen:null},spend);
  assert.equal(optional.testCapFen,120_001);
  assert.equal(optional.testRemainingFen,30_001);
  assert.equal(optional.totalRemainingFen,null);
});

test('例会更正与日度安排按同一阶段判断预算字段', () => {
  for (const [status,target,stage,startsStage,requireTestPlan] of [
    ['test_pending','restart_testing','testing',true,true],
    ['test_paused','testing','testing',true,true],
    ['testing','testing','testing',false,false],
    ['testing','scaling','scaling',true,false],
    ['scaling_paused','scaling','scaling',true,false],
    ['scaling','scaling','scaling',false,false],
  ] as const) {
    assert.deepEqual(promotionDecisionBudget(meetingNextDecision(status,target)??undefined,status),{stage,startsStage,requireTestPlan});
  }
  assert.equal(promotionDecisionBudget(meetingNextDecision('test_pending','test_discarded')??undefined,'test_pending'),null);
});

test('实际额度按首次登记的业务日和调额时点读取', () => {
  const empty={testPlanFen:null,scaleCapFen:null,totalCapFen:null};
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
  assert.deepEqual(resolvePromotionBudget('promotion_only',history),{...exception,testPlanFen:null});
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
    await assertPromotionBudgetCanStart(db,fresh.id,'testing','2026-12-01',false,false);
    await assert.rejects(assertPromotionBudgetCanStart(db,fresh.id,'scaling','2026-12-01'),/整帖上限/);
    assert.deepEqual(await db.select().from(schema.operationsPromotionBudget),[]);

    await assertPromotionBudgetCanStart(db,content.id,'testing','2026-11-30');
    const initial={testPlanFen:100_000,totalCapFen:140_000,scaleCapFen:5_000};
    await db.insert(schema.operationsPromotionBudget).values({contentId:content.id,...initial,history:[{
      actorId:employee.id,at:'2026-11-30T00:00:00.000Z',reason:'',
      before:{testPlanFen:null,totalCapFen:null,scaleCapFen:null},after:initial,
    }]});
    await assert.rejects(db.transaction(tx=>savePromotionBudget(tx,content.id,{testPlanFen:110_000},employee,{expectedRevision:1,reason:'隔离测试'})),/管理员/);
    await assert.rejects(db.transaction(tx=>savePromotionBudget(tx,content.id,{testPlanFen:110_000},admin,{expectedRevision:0,reason:'隔离测试'})),/预算已被更新/);
    const budget=await readPromotionBudget(db,content.id);
    assert.deepEqual([budget.testSpentFen,budget.scaleSpentFen,budget.testRemainingFen,budget.totalRemainingFen],[120_000,10_000,0,10_000]);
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
    assert.equal(stored.scaleCapFen,5_000);
    assert.equal(stored.history[2].after.scaleCapFen,5_000);
    await db.transaction(tx=>savePromotionBudget(tx,content.id,{totalCapFen:130_000},admin,{expectedRevision:3,reason:'按整帖支出复核额度',now:new Date('2026-12-01T09:00:00+08:00')}));
    await assert.rejects(assertPromotionBudgetCanStart(db,content.id,'scaling','2026-12-01'),/已达到投放预算上限/);

    const dependencyRequiredBy=new Date('2026-11-24T02:00:00Z');
    const dependencyProposedAt=new Date('2026-11-23T02:00:00Z');
    const received = new Date('2026-11-23T06:00:00Z');
    const supplements = [new Date('2026-11-23T09:00:00Z'), new Date('2026-11-23T12:00:00Z')];
    await assert.rejects(db.transaction(tx=>saveScheduleDependency(tx,original.id,plannedAt,{
      dependencyProposedAt,dependencyReceivedAt:new Date('2026-11-22T02:00:00Z'),
    },employee)),/不能早于提出需求/);
    await db.transaction(tx=>saveScheduleDependency(tx,original.id,plannedAt,{
      dependencyProposedAt,dependencyReceivedAt:received,dependencySupplements:supplements,dependencyNote:'隔离依据',
    },employee));
    const dependency=await readScheduleDependency(db,original.id);
    assert.equal(dependency?.proposedAt?.toISOString(),dependencyProposedAt.toISOString());
    assert.equal(dependency?.receivedAt,received.toISOString());
    assert.deepEqual(dependency?.supplements,supplements.map(date=>date.toISOString()));
    assert.equal(dependency?.history[0].actorId,employee.id);
    await db.transaction(tx=>saveScheduleDependency(tx,original.id,plannedAt,{dependencyRevision:1,dependencyRequiredBy,dependencySupplements:[]},employee));
    assert.deepEqual((await readScheduleDependency(db,original.id))?.supplements,[]);
    assert.equal((await readScheduleDependency(db,original.id))?.receivedAt,received.toISOString());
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
      if(!continuous) await assert.rejects(changePromotionTimeline(db,timelineSchema.parse({...input,testBudget:'900'}),employee,now),/整帖上限/);
      const start=timelineSchema.parse({...input,testBudget:continuous?'250':'900',...(!continuous?{totalBudget:'1400'}:{})});
      await changePromotionTimeline(db,start,employee,now);
      await changePromotionTimeline(db,start,employee,now);
      await assert.rejects(changePromotionTimeline(db,{...start,testBudget:1},employee,now),{message:requestUsedMessage});
      const budget=await readPromotionBudget(db,content.id);
      assert.equal(budget.testPlanFen,continuous?25_000:90_000);
      assert.equal(budget.totalCapFen,continuous?125_000:140_000);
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
    await changePromotionTimeline(db,timelineSchema.parse({...restart,testBudget:'800',totalBudget:'1000'}),employee,now);
    const [legacyBudget]=await db.select().from(schema.operationsPromotionBudget).where(eq(schema.operationsPromotionBudget.contentId,legacy.id));
    assert.equal(legacyBudget.history[0].effectiveOn,'2026-12-01');
    assert.equal(legacyBudget.testPlanFen,80_000);
    assert.equal((await promotionSnapshot(db,legacySchedule.id)).ranges[0].nextEffectiveOn,'2026-12-01');
  } finally { await pg.close(); }
});

test('首次待定的次日开始与日度次日安排共用实填预算，缺项或超额时整笔回滚', async () => {
  const pg=new PGlite();
  try {
    await migrateFixture(pg);
    const db=drizzle(pg,{schema});
    const employee={id:'next-budget-employee',username:'隔离员工',role:'employee' as const};
    const now=new Date('2026-12-07T10:00:00+08:00');
    const date='2026-12-06', tomorrow='2026-12-07';
    const publishedAt=new Date(date+'T10:00:00+08:00');
    const seed=async (status?:'testing'|'test_paused'|'test_pending'|'scaling'|'scaling_paused')=>{
      const noteId=randomUUID().replaceAll('-','').slice(0,24);
      const [content]=await db.insert(schema.operationsContent).values({operationType:'promotion_only',platformNoteId:noteId}).returning();
      const [version]=await db.insert(schema.operationsContentVersion).values({
        contentId:content.id,contentName:'次日安排隔离样例',subjectId:'tmua',categoryId:'promotional-handout',versionNumber:0,workType:'new',
      }).returning();
      const [schedule]=await db.insert(schema.operationsContentSchedule).values({
        contentVersionId:version.id,plannedPublishAt:publishedAt,actualPublishAt:publishedAt,isPromoted:true,
        promotionStatus:status??'awaiting_promotion',completionStatus:'on_time',
      }).returning();
      const stage=status?.startsWith('scaling')?'scaling':'testing';
      const [campaign]=status?await db.insert(schema.operationsPromotionCampaign).values({
        scheduleId:schedule.id,startedOn:date,dailyReviewEnabledOn:date,initialStage:stage,currentStage:stage,currentStatus:status,
      }).returning():[];
      if(campaign&&status!==stage)await db.insert(schema.operationsPromotionDayDecision).values({
        campaignId:campaign.id,businessDate:date,stageType:stage,actualStatus:status,
      });
      return {content,schedule,campaign,stage,status,noteId};
    };
    const values=async (row:Awaited<ReturnType<typeof seed>>, reviewDecision:string, budgets:Record<string,string>={})=>({
      campaignId:row.campaign!.id,platformNoteId:row.noteId,requestKey:randomUUID(),metricDate:date,
      fingerprint:timelineFingerprint(await promotionSnapshot(db,row.schedule.id)),
      dailyStatus:row.status===row.stage?'active':'waiting_action',stageTypeSnapshot:row.stage,actualStatusSnapshot:row.status,
      recordKind:'regular',spend:'0',platformOpenCount:'0',actualOpenCount:'0',platformLeadCount:'0',actualLeadCount:'0',reviewDecision,...budgets,
    });
    const multipart=(data:Record<string,string|undefined>)=>{
      const form=new FormData();
      for(const [name,value] of Object.entries(data))if(value!==undefined)form.set(name,value);
      return form;
    };
    const persist = (tx: Parameters<Parameters<typeof db.transaction>[0]>[0],data:ReturnType<typeof promotionDailySchema.parse>) =>
      writePromotionDaily(tx,data,employee,false,'',now).then(requireDailySaved);
    const single = (data:Record<string,string|undefined>) =>
      db.transaction(tx=>persist(tx,promotionDailySchema.parse(promotionDailyInputFromForm(multipart(data)))));
    const budget=(row:Awaited<ReturnType<typeof seed>>)=>readPromotionBudget(db,row.content.id);
    const snapshot=(row:Awaited<ReturnType<typeof seed>>)=>promotionSnapshot(db,row.schedule.id);

    const waiting=await seed();
    const origin={scheduleId:waiting.schedule.id,reviewDate:date};
    await changePromotionTimeline(db,timelineSchema.parse({...origin,action:'wait'}),employee,now);
    const initial=timelineSchema.parse({...origin,action:'plan',nextDecision:'start_testing'});
    await assert.rejects(changePromotionTimeline(db,initial,employee,now),/填写实际测试预算/);
    assert.equal((await snapshot(waiting)).campaigns.length,0);
    await changePromotionTimeline(db,{...initial,testBudget:28_999,totalBudget:100_000},employee,now);
    await changePromotionTimeline(db,{...initial,testBudget:28_999,totalBudget:100_000},employee,now);
    await assert.rejects(changePromotionTimeline(db,{...initial,testBudget:28_999,totalBudget:150_000},employee,now),{message:requestUsedMessage});
    await assert.rejects(changePromotionTimeline(db,{...initial,nextDecision:'start_scaling'},employee,now),{message:requestUsedMessage});
    assert.equal((await budget(waiting)).testPlanFen,28_999);
    assert.equal((await snapshot(waiting)).campaigns[0].startedOn,tomorrow);

    const actual=await seed('test_paused');
    const sameDay=timelineSchema.parse({scheduleId:actual.schedule.id,reviewDate:date,action:'status',targetStatus:'testing',reason:'隔离恢复测试'});
    await assert.rejects(changePromotionTimeline(db,sameDay,employee,now),/填写实际测试预算/);
    assert.equal((await snapshot(actual)).decisions.find(row=>row.businessDate===date)?.actualStatus,'test_paused');
    await changePromotionTimeline(db,{...sameDay,testBudget:19_000,totalBudget:100_000},employee,now);
    await changePromotionTimeline(db,{...sameDay,testBudget:19_000,totalBudget:100_000},employee,now);
    await assert.rejects(changePromotionTimeline(db,{...sameDay,testBudget:20_000},employee,now),{message:requestUsedMessage});
    assert.equal((await budget(actual)).testPlanFen,19_000);
    assert.equal((await snapshot(actual)).decisions.find(row=>row.businessDate===date)?.actualStatus,'testing');

    const oldActual=await seed('test_paused');
    await changePromotionTimeline(db,{...sameDay,scheduleId:oldActual.schedule.id,requestKey:randomUUID()},employee,new Date('2026-12-08T10:00:00+08:00'));
    assert.equal((await budget(oldActual)).testPlanFen,null);
    assert.equal((await snapshot(oldActual)).decisions.find(row=>row.businessDate===date)?.actualStatus,'testing');

    const paused=await seed('test_paused');
    const restart=await seed('test_pending');
    const pauseBody=await values(paused,'test_continue',{testBudget:'289.99',totalBudget:'1000'});
    const restartWithout=await values(restart,'restart_testing');
    // 一键保存与逐条保存均调用同一个写入，失败项也不能留下前一行金额。
    await assert.rejects(db.transaction(async tx=>{
      await persist(tx,promotionDailySchema.parse(pauseBody));
      await persist(tx,promotionDailySchema.parse(restartWithout));
    }),/填写实际测试预算/);
    for(const row of [paused,restart]){
      assert.equal((await budget(row)).testPlanFen,null);
      assert.equal((await snapshot(row)).metrics.length,0);
    }
    const [savePause,saveRestart]=await db.transaction(async tx=>[
      await persist(tx,promotionDailySchema.parse(pauseBody)),
      await persist(tx,promotionDailySchema.parse({...restartWithout,testBudget:'400',totalBudget:'1000'})),
    ]);
    assert.equal(savePause.nextStatus,'testing');
    assert.equal(saveRestart.nextStatus,'testing');
    assert.deepEqual(await single(pauseBody),savePause);
    await assert.rejects(single({...pauseBody,testBudget:'300'}),{message:requestUsedMessage});
    assert.equal((await budget(paused)).testPlanFen,28_999);
    const [entered]=await db.select().from(schema.operationsPromotionBudget).where(eq(schema.operationsPromotionBudget.contentId,paused.content.id));
    assert.equal(entered.history.length,1);
    assert.equal(entered.history[0].effectiveOn,tomorrow);
    assert.equal(entered.history[0].at,now.toISOString());

    const used=await seed('test_paused');
    await db.transaction(tx=>savePromotionBudget(tx,used.content.id,{testPlanFen:12_000,totalCapFen:100_000},employee,{now,effectiveOn:date}));
    await single(await values(used,'test_continue'));
    assert.equal((await budget(used)).revision,1);

    const testing=await seed('testing');
    const oldScale=await values(testing,'start_scaling',{scaleBudget:'103.08'});
    await assert.rejects(single(oldScale),/整帖上限/);
    assert.equal((await snapshot(testing)).metrics.length,0);
    const forScale={...oldScale,totalBudget:'1000'};
    await single(forScale);
    assert.equal((await budget(testing)).totalCapFen,100_000);
    assert.equal((await budget(testing)).revision,1);
    assert.equal((await db.select().from(schema.operationsPromotionBudget).where(eq(schema.operationsPromotionBudget.contentId,testing.content.id)))[0].scaleCapFen,null,'旧客户端的放量预算不登记');
    assert.equal((await budget(testing)).testPlanFen,null);

    const scalePause=await seed('scaling_paused');
    await single(await values(scalePause,'scaling_continue',{totalBudget:'1000'}));
    assert.equal((await budget(scalePause)).totalCapFen,100_000);
    assert.equal((await snapshot(scalePause)).campaigns[0].currentStatus,'scaling');

    const finished=await seed('testing');
    await single(await values(finished,'test_discarded',{testBudget:'200',scaleBudget:'100'}));
    assert.equal((await budget(finished)).revision,0);
    const limit=await seed('testing');
    await db.transaction(tx=>savePromotionBudget(tx,limit.content.id,{testPlanFen:10_000},employee,{now,effectiveOn:date}));
    const atLimit={...await values(limit,'test_continue'),spend:'120'};
    await assert.rejects(single(atLimit),/达到投放预算上限/);
    assert.equal((await snapshot(limit)).metrics.length,0);
    await single({...atLimit,reviewDecision:'test_pause'});
    assert.equal((await budget(limit)).testSpentFen,12_000);

    const corrected=await seed('test_paused');
    const previous=await single(await values(corrected,'wait_continue'));
    const edit=async (testBudget?:string)=>{
      const form=promotionDailyUpdateSchema.parse(promotionDailyUpdateInputFromForm(multipart({
        ...await values(corrected,'test_continue',{changeDayStatus:'true',dailyWorkspace:'true'}),
        testBudget,totalBudget:testBudget?'1000':undefined,dayStatus:'test_paused',reason:'恢复实际测试',
      })));
      const request={metricId:previous.id,targetStatus:form.dayStatus!,nextDecision:form.reviewDecision,reason:form.reason,
        requestKey:form.requestKey,fingerprint:form.fingerprint,testBudget:form.testBudget,totalBudget:form.totalBudget,scaleBudget:form.scaleBudget};
      const verify=await saveHistoricalPromotionDay(db,request,employee,now);
      assert.ok('contextRequired' in verify);
      return {...request,confirmDayContext:true,contextFingerprint:verify.contextFingerprint};
    };
    await assert.rejects(saveHistoricalPromotionDay(db,await edit(),employee,now),/填写实际测试预算/);
    assert.equal((await snapshot(corrected)).metrics[0].reviewDecision,'wait_continue');
    const savedEdit=await edit('345.67');
    await saveHistoricalPromotionDay(db,savedEdit,employee,now);
    await saveHistoricalPromotionDay(db,savedEdit,employee,now);
    await assert.rejects(saveHistoricalPromotionDay(db,{...savedEdit,testBudget:5},employee,now),{message:requestUsedMessage});
    assert.equal((await budget(corrected)).testPlanFen,34_567);
    assert.equal((await snapshot(corrected)).metrics[0].reviewDecision,'test_continue');
  } finally { await pg.close(); }
});
