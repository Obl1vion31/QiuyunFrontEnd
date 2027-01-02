import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {budgetAmountInput,legacyStageBudget,promotionBudgetLimit,promotionDecisionBudget,publicationBudgetPlan,recordedStageBudget,referencePromotionBudget} from '../src/db/promotion-budget-rules';
import {readPromotionBudget,savePromotionBudget,savePromotionDecisionBudget} from '../src/db/promotion-budget';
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

test('测试与放量上限都是登记预算加 20%，阶段判断区分恢复和重开', () => {
  assert.equal(budgetAmountInput.parse('1000'),100_000);
  assert.equal(promotionBudgetLimit(100_000),120_000);
  assert.equal(promotionBudgetLimit(100_001),120_001);
  assert.equal(budgetAmountInput.parse(''),undefined);
  for(const amount of ['0','-30','12.345','10000000']) assert.equal(budgetAmountInput.safeParse(amount).success,false);
  for(const [status,target,stage,startsStage] of [
    ['testing','testing','testing',false],['test_paused','testing','testing',false],
    ['test_pending','restart_testing','testing',true],['testing','scaling','scaling',true],
    ['scaling_paused','scaling','scaling',false],
  ] as const) assert.deepEqual(promotionDecisionBudget(meetingNextDecision(status,target)??undefined,status),{stage,startsStage});
  assert.equal(promotionDecisionBudget('test_discarded','test_pending'),null);
});

test('发布计划、单轮测试与转放量额度分别读取，旧约定金额继续可追溯', () => {
  const empty={testPlanFen:null,scaleCapFen:null,totalCapFen:null};
  const draft={at:'2026-12-03T01:00:00Z',before:empty,after:empty,reason:''};
  const first={scheduleId:'schedule-1',stage:'testing' as const,startedOn:'2026-12-04',planFen:25_000};
  const next={...first,startedOn:'2026-12-06',planFen:30_000};
  const history=[
    {...draft,publicationPlanFen:100_000},
    {...draft,stageBudget:first,effectiveOn:first.startedOn},
    {...draft,stageBudget:next,effectiveOn:next.startedOn},
    {...draft,referencePlanFen:100_000,reason:'历史原约定'},
  ];
  assert.equal(publicationBudgetPlan(history),100_000);
  const corrected=[...history,{...draft,stageBudget:{...first,planFen:70_000},effectiveOn:'2026-12-07'}];
  assert.equal(recordedStageBudget(corrected,first,'2026-12-04'),70_000);
  assert.equal(recordedStageBudget(corrected,next,'2026-12-07'),30_000);
  assert.equal(recordedStageBudget(history,first,'2026-12-07'),25_000);
  assert.equal(recordedStageBudget(history,next,'2026-12-05'),null);
  assert.equal(recordedStageBudget(history,next,'2026-12-06'),30_000);
  assert.equal(recordedStageBudget(history,{...next,stage:'scaling'},'2026-12-06'),null);
  assert.equal(legacyStageBudget(history,next.scheduleId,next.startedOn,'2026-12-07').totalCapFen,null);
  assert.equal(referencePromotionBudget(history)?.limitFen,120_000);
  assert.equal(referencePromotionBudget([{...draft,referenceTotalFen:100_000}])?.limitFen,100_000);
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
    const on='2026-12-01',now=new Date(on+'T10:00:00+08:00');
    const stageBudget={scheduleId:revised.id,stage:'testing' as const,startedOn:'2026-11-27',planFen:50_000};
    await db.transaction(tx=>savePromotionBudget(tx,content.id,{stageBudget},employee,{now}));
    await assert.rejects(db.transaction(tx=>savePromotionBudget(tx,content.id,{stageBudget:{...stageBudget,planFen:70_000}},employee,{now,expectedRevision:1,reason:''})),/更正依据/);
    await assert.rejects(db.transaction(tx=>savePromotionBudget(tx,content.id,{stageBudget:{...stageBudget,planFen:70_000}},admin,{now,expectedRevision:0,reason:'隔离测试'})),/预算已被更新/);
    const budget=await readPromotionBudget(db,revised.id,on);
    assert.deepEqual([budget.testSpentFen,budget.scaleSpentFen,budget.roundSpentFen,budget.testRemainingFen,budget.totalRemainingFen],[120_000,10_000,50_000,10_000,null]);
    await db.transaction(tx=>savePromotionBudget(tx,content.id,{stageBudget:{...stageBudget,planFen:70_000}},employee,{now,expectedRevision:1,reason:'更正该轮额度'}));
    assert.equal((await readPromotionBudget(db,revised.id,on)).testRemainingFen,34_000);
    const [stored]=await db.select().from(schema.operationsPromotionBudget);
    assert.equal((await readPromotionBudget(db,revised.id,stageBudget.startedOn)).testPlanFen,70_000);
    assert.equal(stored.history[1].effectiveOn,stageBudget.startedOn);
    assert.equal(stored.history[1].actorId,employee.id);
    assert.deepEqual(stored.history.map(item=>item.stageBudget?.planFen),[50_000,70_000]);
    await assert.rejects(db.transaction(tx=>savePromotionDecisionBudget(tx,{scheduleId:revised.id,action:'start_scaling',effectiveOn:on,totalBudget:100_000},employee,now)),/已达到本阶段的投放上限/);
    assert.equal((await readPromotionBudget(db,revised.id,on)).revision,2);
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

test('两类推广发布时均无预算，首次测试单独登记预算并原子保存', async () => {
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
      await registerPublication(db,schedule.id,publicationSchema.parse(continuous ? publication : {...publication,totalBudget:'1250'}),[],false,employee,now);
      const plannedBudget=await readPromotionBudget(db,schedule.id,'2026-12-07');
      assert.equal(plannedBudget.publicationPlanFen,null);
      assert.equal(plannedBudget.totalCapFen,null);
      const input={scheduleId:schedule.id,reviewDate:'2026-12-06',action:'start_testing'};
      const bypass=timelineSchema.parse({...input,action:'start_scaling',totalBudget:'1000'});
      await assert.rejects(changePromotionTimeline(db,bypass,employee,now),/先开始测试/);
      await assert.rejects(changePromotionTimeline(db,timelineSchema.parse(input),employee,now),/填写本轮测试预算/);
      assert.equal((await promotionSnapshot(db,schedule.id)).campaigns.length,0);
      const start=timelineSchema.parse({...input,testBudget:continuous?'250':'900'});
      await changePromotionTimeline(db,start,employee,now);
      await changePromotionTimeline(db,start,employee,now);
      await assert.rejects(changePromotionTimeline(db,{...start,testBudget:1},employee,now),{message:requestUsedMessage});
      const budget=await readPromotionBudget(db,schedule.id,'2026-12-07');
      assert.equal(budget.testPlanFen,continuous?25_000:90_000);
      assert.equal(budget.totalCapFen,null);
      assert.equal(budget.testCapFen,continuous?30_000:108_000);
      assert.equal((await promotionSnapshot(db,schedule.id)).campaigns.length,1);
      const [official]=await db.select().from(schema.operationsPromotionBudget).where(eq(schema.operationsPromotionBudget.contentId,content.id));
      assert.equal(official.history.length,1);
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
    await assert.rejects(changePromotionTimeline(db,timelineSchema.parse(restart),employee,now),/填写本轮测试预算/);
    await changePromotionTimeline(db,timelineSchema.parse({...restart,testBudget:'800'}),employee,now);
    const [legacyBudget]=await db.select().from(schema.operationsPromotionBudget).where(eq(schema.operationsPromotionBudget.contentId,legacy.id));
    assert.equal(legacyBudget.history[0].effectiveOn,'2026-12-01');
    assert.equal(legacyBudget.history[0].stageBudget?.planFen,80_000);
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
        publicationUrl:'https://www.xiaohongshu.com/explore/'+noteId,promotionStatus:status??'awaiting_promotion',completionStatus:'on_time',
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
    const budget=(row:Awaited<ReturnType<typeof seed>>)=>readPromotionBudget(db,row.schedule.id,tomorrow);
    const snapshot=(row:Awaited<ReturnType<typeof seed>>)=>promotionSnapshot(db,row.schedule.id);

    const waiting=await seed();
    const origin={scheduleId:waiting.schedule.id,reviewDate:date};
    await changePromotionTimeline(db,timelineSchema.parse({...origin,action:'wait'}),employee,now);
    const initial=timelineSchema.parse({...origin,action:'plan',nextDecision:'start_testing'});
    await assert.rejects(changePromotionTimeline(db,initial,employee,now),/填写本轮测试预算/);
    assert.equal((await snapshot(waiting)).campaigns.length,0);
    await changePromotionTimeline(db,{...initial,testBudget:28_999,totalBudget:100_000},employee,now);
    await changePromotionTimeline(db,{...initial,testBudget:28_999,totalBudget:100_000},employee,now);
    await assert.rejects(changePromotionTimeline(db,{...initial,testBudget:28_999,totalBudget:150_000},employee,now),{message:requestUsedMessage});
    await assert.rejects(changePromotionTimeline(db,{...initial,nextDecision:'start_scaling'},employee,now),{message:requestUsedMessage});
    assert.equal((await budget(waiting)).testPlanFen,28_999);
    assert.equal((await snapshot(waiting)).campaigns[0].startedOn,tomorrow);

    const actual=await seed('test_paused');
    const sameDay=timelineSchema.parse({scheduleId:actual.schedule.id,reviewDate:date,action:'status',targetStatus:'testing',reason:'隔离恢复测试'});
    await changePromotionTimeline(db,sameDay,employee,now);
    await changePromotionTimeline(db,sameDay,employee,now);
    await assert.rejects(changePromotionTimeline(db,{...sameDay,testBudget:20_000},employee,now),{message:requestUsedMessage});
    assert.equal((await budget(actual)).revision,0);
    assert.equal((await snapshot(actual)).decisions.find(row=>row.businessDate===date)?.actualStatus,'testing');

    const oldActual=await seed('test_paused');
    await changePromotionTimeline(db,{...sameDay,scheduleId:oldActual.schedule.id,requestKey:randomUUID()},employee,new Date('2026-12-08T10:00:00+08:00'));
    assert.equal((await budget(oldActual)).testPlanFen,null);
    assert.equal((await snapshot(oldActual)).decisions.find(row=>row.businessDate===date)?.actualStatus,'testing');

    const paused=await seed('test_paused');
    const restart=await seed('test_pending');
    const pauseBody=await values(paused,'test_continue');
    const restartWithout=await values(restart,'restart_testing');
    // 一键保存与逐条保存均调用同一个写入，失败项也不能留下前一行金额。
    await assert.rejects(db.transaction(async tx=>{
      await persist(tx,promotionDailySchema.parse(pauseBody));
      await persist(tx,promotionDailySchema.parse(restartWithout));
    }),/填写本轮测试预算/);
    for(const row of [paused,restart]){
      assert.equal((await budget(row)).testPlanFen,null);
      assert.equal((await snapshot(row)).metrics.length,0);
    }
    const [savePause,saveRestart]=await db.transaction(async tx=>[
      await persist(tx,promotionDailySchema.parse(pauseBody)),
      await persist(tx,promotionDailySchema.parse({...restartWithout,testBudget:'400'})),
    ]);
    assert.equal(savePause.nextStatus,'testing');
    assert.equal(saveRestart.nextStatus,'testing');
    assert.deepEqual(await single(pauseBody),savePause);
    await assert.rejects(single({...pauseBody,testBudget:'300'}),{message:requestUsedMessage});
    assert.equal((await budget(paused)).revision,0);
    assert.equal((await budget(restart)).testPlanFen,40_000);
    const [entered]=await db.select().from(schema.operationsPromotionBudget).where(eq(schema.operationsPromotionBudget.contentId,restart.content.id));
    assert.equal(entered.history.length,1);
    assert.equal(entered.history[0].effectiveOn,tomorrow);
    assert.equal(entered.history[0].at,now.toISOString());

    const used=await seed('test_paused');
    await db.transaction(tx=>savePromotionBudget(tx,used.content.id,{stageBudget:{scheduleId:used.schedule.id,stage:'testing',startedOn:date,planFen:12_000}},employee,{now}));
    await single(await values(used,'test_continue'));
    assert.equal((await budget(used)).revision,1);

    const pure=await seed('testing');
    await single(await values(pure,'start_scaling'));
    assert.equal((await budget(pure)).totalCapFen,null);
    assert.equal((await snapshot(pure)).campaigns[0].currentStatus,'scaling');
    const emptyRound=await seed('test_pending');
    await assert.rejects(single(await values(emptyRound,'start_scaling')),/本轮测试复盘/);
    assert.equal((await snapshot(emptyRound)).metrics.length,0);

    const testing=await seed('testing');
    await db.update(schema.operationsContent).set({operationType:'promotion_then_continuous'}).where(eq(schema.operationsContent.id,testing.content.id));
    const oldScale=await values(testing,'start_scaling',{scaleBudget:'103.08'});
    await assert.rejects(single(oldScale),/整帖总预算/);
    assert.equal((await snapshot(testing)).metrics.length,0);
    const forScale={...oldScale,totalBudget:'1000'};
    await single(forScale);
    assert.equal((await budget(testing)).totalCapFen,120_000);
    assert.equal((await budget(testing)).revision,1);
    assert.equal((await db.select().from(schema.operationsPromotionBudget).where(eq(schema.operationsPromotionBudget.contentId,testing.content.id)))[0].scaleCapFen,null,'旧客户端的放量预算不登记');
    assert.equal((await budget(testing)).testPlanFen,null);

    const scalePause=await seed('scaling_paused');
    await single(await values(scalePause,'scaling_continue'));
    assert.equal((await budget(scalePause)).revision,0);
    assert.equal((await snapshot(scalePause)).campaigns[0].currentStatus,'scaling');

    const finished=await seed('testing');
    await single(await values(finished,'test_discarded',{testBudget:'200',scaleBudget:'100'}));
    assert.equal((await budget(finished)).revision,0);
    const limit=await seed('testing');
    await db.transaction(tx=>savePromotionBudget(tx,limit.content.id,{stageBudget:{scheduleId:limit.schedule.id,stage:'testing',startedOn:date,planFen:10_000}},employee,{now}));
    const atLimit={...await values(limit,'test_continue'),spend:'120'};
    await assert.rejects(single(atLimit),/达到本阶段的投放上限/);
    assert.equal((await snapshot(limit)).metrics.length,0);
    await single({...atLimit,reviewDecision:'test_pause'});
    assert.equal((await budget(limit)).testSpentFen,12_000);

    const corrected=await seed('test_paused');
    const previous=await single(await values(corrected,'wait_continue'));
    const form=promotionDailyUpdateSchema.parse(promotionDailyUpdateInputFromForm(multipart({
      ...await values(corrected,'test_continue',{changeDayStatus:'true',dailyWorkspace:'true'}),
      dayStatus:'test_paused',reason:'恢复原轮测试',
    })));
    const request={metricId:previous.id,targetStatus:form.dayStatus!,nextDecision:form.reviewDecision,reason:form.reason,
      requestKey:form.requestKey,fingerprint:form.fingerprint};
    const verify=await saveHistoricalPromotionDay(db,request,employee,now);
    assert.ok('contextRequired' in verify);
    const savedEdit={...request,confirmDayContext:true,contextFingerprint:verify.contextFingerprint};
    await saveHistoricalPromotionDay(db,savedEdit,employee,now);
    await saveHistoricalPromotionDay(db,savedEdit,employee,now);
    await assert.rejects(saveHistoricalPromotionDay(db,{...savedEdit,testBudget:5},employee,now),{message:requestUsedMessage});
    assert.equal((await budget(corrected)).revision,0);
    assert.equal((await snapshot(corrected)).metrics[0].reviewDecision,'test_continue');
  } finally { await pg.close(); }
});
