import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { migrateFixture } from './migrate-fixture';
import * as s from '../src/db/schema';
import {readContentConfigurations} from '../src/db/content-config';
import {groupMeetingNonPromotions,meetingNonPromotionCategoryKey} from '../src/db/meeting-card-rules';
import { readWeeklyMaterial, selectWeeklyMaterial, testingCheckpointDate, sourceHash } from '../src/db/meeting-weekly-material';
const pg = new PGlite(), db = drizzle(pg, { schema: s });
before(() => migrateFixture(pg));
after(() => pg.close());
const seed = async (name: string, stage = 'testing', promoted = true) => { const [c] = await db.insert(s.operationsContent).values({ platformNoteId: randomUUID().replaceAll('-', '').slice(0, 24) }).returning(); const [v] = await db.insert(s.operationsContentVersion).values({ contentId: c.id, versionNumber: 0, workType: 'new', contentName: name, subjectId: 'tmua', categoryId: 'temporary' }).returning(); const [schedule] = await db.insert(s.operationsContentSchedule).values({ contentVersionId: v.id, actualPublishAt: new Date('2026-10-01T10:00:00+08:00'), plannedPublishAt: new Date('2026-10-01T10:00:00+08:00'), completionStatus: 'on_time', isPromoted: promoted, promotionStatus: promoted ? stage : 'none' }).returning(); if (!promoted)
    return { c, v, schedule, campaign: null! }; const [campaign] = await db.insert(s.operationsPromotionCampaign).values({ scheduleId: schedule.id, startedOn: '2026-10-09', initialStage: stage, currentStage: stage, currentStatus: stage, dailyReviewEnabledOn: '2026-10-09' }).returning(); return { c, v, schedule, campaign }; };
const fact = async (campaignId: string, date: string, decision: string, status = 'testing', spend = '100.00') => { const [f] = await db.insert(s.operationsPromotionDailyMetric).values({ campaignId, metricDate: date, stageTypeSnapshot: status.startsWith('scaling') ? 'scaling' : 'testing', actualStatusSnapshot: status, dailyStatus: ['testing', 'scaling'].includes(status) ? 'active' : 'waiting_action', sourceStageStartedOn: '2026-10-09', spend, platformOpenCount: 10, actualOpenCount: 5, platformLeadCount: 4, actualLeadCount: 2, reviewDecision: decision }).returning(); return f; };
const meeting = async (start = '2026-10-10', end = '2026-10-15') => (await db.insert(s.operationsReviewMeeting).values({ name: '隔离周例会', periodStart: start, periodEnd: end, meetingAt: new Date('2026-10-16T10:00:00+08:00'), createdByLabel: '隔离测试', draftSnapshot: { schemaVersion: 4, promotionSelections: [], coreConclusion: '', nextAction: '', promotionInputs: {}, issues: [], nonPromotionSelections: [] } }).returning())[0];
test('测试终止日按最后测试日，实际暂停与待定均排除生效日，测试当日淘汰包括该日', () => { assert.equal(testingCheckpointDate('test_pending', '2026-10-12', true, null), '2026-10-11'); assert.equal(testingCheckpointDate('test_paused', '2026-10-12', true, null), '2026-10-11'); assert.equal(testingCheckpointDate('test_discarded', '2026-10-12', true, null), '2026-10-12'); assert.equal(testingCheckpointDate('test_discarded', '2026-10-15', false, '2026-10-11'), '2026-10-11'); });
test('未结束测试与暂停均排除，本期放量与勾选独立汇总', async () => {
    const a = await seed('隔离跨期测试');
    await fact(a.campaign.id, '2026-10-09', 'test_continue');
    await fact(a.campaign.id, '2026-10-10', 'test_pause');
    await fact(a.campaign.id, '2026-10-11', 'wait_continue', 'test_paused', '25.00');
    const b = await seed('隔离放量', 'scaling');
    await fact(b.campaign.id, '2026-10-09', 'scaling_continue', 'scaling', '500.00');
    await fact(b.campaign.id, '2026-10-10', 'scaling_continue', 'scaling', '50.00');
    const m = await meeting();
    const material = await readWeeklyMaterial(db, m);
    const card = material.promotions.find(p => p.campaignId === a.campaign.id)!;
    assert.equal(card,undefined,'暂停不是测试结束结论');
    assert.equal(material.summary.spend, 50);
    assert.equal(material.promotions.find(p => p.campaignId === b.campaign.id)?.total.spend, 50);
    const none = selectWeeklyMaterial(material, [], []);
    assert.equal(none.promotions.length, 0);
    assert.equal(material.summary.spend, 50);
});
test('非推广按 recordedThrough 纳入，二轮自动携带首轮而不算主选，首次录入不随更正变动', async () => {
    const a = await seed('隔离非推广对照', 'testing', false);
    const created = new Date('2026-10-05T11:00:00+08:00'), edited = new Date('2026-10-14T11:00:00+08:00');
    for (const [checkpointType, date] of [['day_7', '2026-10-08'], ['day_15', '2026-10-14']])
        await db.insert(s.operationsContentPerformanceMetric).values({ scheduleId: a.schedule.id, checkpointType, recordedThrough: date, clickRate: '6.00', threeSecondReadRate: '40.00', createdAt: created, updatedAt: edited });
    const m = await meeting(), material = await readWeeklyMaterial(db, m);
    assert.ok(!material.nonPromotions.some(c => c.scheduleId === a.schedule.id && c.checkpointType === 'day_7'));
    assert.ok(material.nonPromotions.some(c => c.scheduleId === a.schedule.id && c.checkpointType === 'day_15'));
    const selected = selectWeeklyMaterial(material, [], [{ scheduleId: a.schedule.id, checkpointType: 'day_15' }]);
    assert.equal(selected.nonPromotions.length, 2);
    assert.equal(selected.nonPromotions.filter(c => !c.comparisonOnly).length, 1);
    assert.equal(selected.nonPromotions.find(c => c.comparisonOnly)?.firstRecordedAt, created.toISOString());
});
test('历史成本按累计消耗除累计人数，样本与勾选无关，来源变更改变指纹', async () => {
    const hist = await seed('隔离历史样本');
    await fact(hist.campaign.id, '2026-10-09', 'test_discarded', 'testing', '70.00');
    const candidate = await seed('隔离同期样本');
    const f = await fact(candidate.campaign.id, '2026-10-10', 'test_pending', 'testing', '30.00');
    const peer=await seed('隔离已结束同期样本');await fact(peer.campaign.id,'2026-10-11','test_pending','testing','40.00');
    const m = await meeting(), a = await readWeeklyMaterial(db, m);
    const card = a.promotions.find(c => c.campaignId === candidate.campaign.id)!;
    assert.ok(card.historical.n >= 1);
    assert.equal(card.historical.actualOpenCost, 14);
    assert.ok(card.peers.n >= 1);
    await db.update(s.operationsPromotionDailyMetric).set({ spend: '31.00' }).where(eq(s.operationsPromotionDailyMetric.id, f.id));
    const b = await readWeeklyMaterial(db, m);
    assert.notEqual(a.fingerprint, b.fingerprint);
    assert.equal(card.total.spend, 30);
});
test('指纹规范对象键顺序，避免 JSONB 读取次序制造假变化', () => { assert.equal(sourceHash({ a: 1, b: { x: 2, y: 3 } }), sourceHash({ b: { y: 3, x: 2 }, a: 1 })); });
test('暂停后结束保留全结果与上次复盘；晚录／更正只成为未引用版本的往期补充', async () => {
    const a = await seed('隔离跨会议测试');
    await fact(a.campaign.id, '2026-10-09', 'test_pause');
    await fact(a.campaign.id, '2026-10-10', 'test_continue', 'test_paused', '10.00');
    const first = await meeting('2026-10-09', '2026-10-10');
    const firstMaterial = await readWeeklyMaterial(db, first), key = `${a.campaign.id}:testing:2026-10-09`;
    assert.ok(!firstMaterial.promotions.some(p=>p.key===key),'新会议不纳入尚未结束测试');
    const oldFacts=await db.select().from(s.operationsPromotionDailyMetric).where(eq(s.operationsPromotionDailyMetric.campaignId,a.campaign.id));
    firstMaterial.promotions.push({key,originKey:key,campaignId:a.campaign.id,scheduleId:a.schedule.id,stageType:'testing',startedOn:'2026-10-09',endedOn:'2026-10-10',facts:oldFacts,total:{spend:110},kind:'current'} as any);
    const freeze = async (m: typeof first, material: typeof firstMaterial, at: string) => { await db.update(s.operationsReviewMeeting).set({ status: 'completed', currentVersionNumber: 0, meetingAt: new Date(at) }).where(eq(s.operationsReviewMeeting.id, m.id)); await db.insert(s.operationsReviewMeetingVersion).values({ meetingId: m.id, versionNumber: 0, snapshot: { schemaVersion: 4, generated: selectWeeklyMaterial(material, [key], []) }, changeSummary: '隔离首次定稿', finalizedByLabel: '隔离测试', createdAt: new Date(at) }); };
    await freeze(first, firstMaterial, '2026-10-11T12:00:00+08:00');
    await fact(a.campaign.id, '2026-10-11', 'test_continue');
    await fact(a.campaign.id, '2026-10-12', 'test_pending');
    const second = await meeting('2026-10-11', '2026-10-15'), secondMaterial = await readWeeklyMaterial(db, second), card = secondMaterial.promotions.find(p => p.key === key)!;
    assert.equal(card.total.spend, 310);
    assert.equal(card.changes.spend, 200);
    assert.equal(card.previous.length, 1);
    assert.equal(card.kind, 'current');
    await freeze(second, secondMaterial, '2026-10-16T12:00:00+08:00');
    await db.insert(s.operationsPromotionDayDecision).values({ campaignId: a.campaign.id, businessDate: '2026-10-18', stageType: 'testing', actualStatus: 'test_discarded', reason: '等待后确认测试淘汰' });
    const third = await meeting('2026-10-16', '2026-10-20');
    await db.update(s.operationsReviewMeeting).set({ meetingAt: new Date('2026-10-21T12:00:00+08:00') }).where(eq(s.operationsReviewMeeting.id, third.id));
    third.meetingAt = new Date('2026-10-21T12:00:00+08:00');
    const next = await readWeeklyMaterial(db, third), supp = next.promotions.find(p => p.key === key)!;
    assert.ok(supp);
    assert.equal(supp.kind, 'supplement');
    assert.equal(supp.endedOn, '2026-10-12');
    assert.equal(supp.changes.spend, null);
    assert.equal(next.summary.spend, null);
    const frozen = (await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.meetingId, first.id)))[0].snapshot as any;
    assert.equal(frozen.generated.promotions.find((p: any) => p.key === key).total.spend, 110);
    const lateNon = await seed('隔离往期晚录', 'testing', false);
    await db.insert(s.operationsContentPerformanceMetric).values({ scheduleId: lateNon.schedule.id, checkpointType: 'day_7', recordedThrough: '2026-10-08', clickRate: '4', threeSecondReadRate: '30', createdAt: new Date('2026-10-17T12:00:00+08:00'), updatedAt: new Date('2026-10-17T12:00:00+08:00') });
    const latest = await readWeeklyMaterial(db, third);
    assert.equal(latest.nonPromotions.find(p => p.scheduleId === lateNon.schedule.id)?.kind, 'supplement');
});
test('残留与历史放量更正进入往期追加卡，按相关事实显示，不重复原段累计', async () => {
    const residual = await seed('隔离残留追加');
    await fact(residual.campaign.id, '2026-10-09', 'test_discarded');
    const scaling = await seed('隔离放量晚更正', 'scaling');
    const sf = await fact(scaling.campaign.id, '2026-10-09', 'ended', 'scaling', '80.00');
    const first = await meeting('2026-10-09', '2026-10-10'), material = await readWeeklyMaterial(db, first);
    await db.update(s.operationsReviewMeeting).set({ status: 'completed', meetingAt: new Date('2026-10-11T12:00:00+08:00') }).where(eq(s.operationsReviewMeeting.id, first.id));
    await db.insert(s.operationsReviewMeetingVersion).values({ meetingId: first.id, versionNumber: 0, changeSummary: '隔离冻结', finalizedByLabel: '隔离测试', snapshot: { schemaVersion: 4, generated: selectWeeklyMaterial(material, material.promotions.map(p => p.key), []) }, createdAt: new Date('2026-10-11T12:00:00+08:00') });
    const rf = await fact(residual.campaign.id, '2026-10-17', 'test_discarded', 'test_discarded', '20.00');
    await db.update(s.operationsPromotionDailyMetric).set({ recordKind: 'test_residual' }).where(eq(s.operationsPromotionDailyMetric.id, rf.id));
    await db.update(s.operationsPromotionDailyMetric).set({ spend: '90.00', updatedAt: new Date('2026-10-18T12:00:00+08:00') }).where(eq(s.operationsPromotionDailyMetric.id, sf.id));
    const current = await meeting('2026-10-16', '2026-10-20');
    current.meetingAt = new Date('2026-10-21T12:00:00+08:00');
    const next = await readWeeklyMaterial(db, current), rc = next.promotions.find(p => p.campaignId === residual.campaign.id)!, sc = next.promotions.find(p => p.campaignId === scaling.campaign.id)!;
    assert.equal(rc.kind, 'supplement');
    assert.equal(rc.total.spend, 20);
    assert.equal(rc.facts.length, 1);
    assert.equal(rc.total.recordedDays, 0);
    assert.equal(sc.kind, 'supplement');
    assert.equal(sc.total.spend, 90);
    assert.equal(sc.startedOn, '2026-10-09');
    assert.equal(sc.periodTotal.spend, null);
    assert.equal(next.summary.spend, 20);
});


test('会后次日淘汰不能产生普通投放事实，会议当天事实仍保留',async()=>{
 const {writePromotionDaily}=await import('../src/db/promotion-daily-write');
 const post=await seed('隔离会后次日结束');await fact(post.campaign.id,'2026-10-09','test_continue');
 const m=await meeting('2026-10-01','2026-10-08');
 await db.insert(s.operationsReviewMeetingVersion).values({meetingId:m.id,versionNumber:1,finalizedByLabel:'隔离',changeSummary:'会后定稿',snapshot:{finalizationStage:'post',decisionEffectiveOn:'2026-10-10',generated:{meetingDecisions:[{id:m.id+':'+post.campaign.id+':2026-10-10',meetingId:m.id,versionNumber:1,campaignId:post.campaign.id,scheduleId:post.schedule.id,effectiveOn:'2026-10-10',targetStatus:'test_discarded',stageType:'testing',label:'隔离会后'}]}}});
 const result=await db.transaction(tx=>writePromotionDaily(tx as any,{campaignId:post.campaign.id,platformNoteId:post.c.platformNoteId,metricDate:'2026-10-10',dailyStatus:'waiting_action',actualStatusSnapshot:'test_discarded',recordKind:'regular',stageTypeSnapshot:'testing',spend:10,platformOpenCount:1,actualOpenCount:1,platformLeadCount:1,actualLeadCount:1,reviewDecision:'test_discarded'}, {id:randomUUID(),username:'隔离',role:'employee'}));
 assert.equal(result.kind,'not-required');assert.equal((await db.select().from(s.operationsPromotionDailyMetric).where(eq(s.operationsPromotionDailyMetric.campaignId,post.campaign.id))).length,1);
});

test('实际状态从测试转放量即可纳入，完成判断独立于展示文案',async()=>{
 const a=await seed('隔离实际转放量');await fact(a.campaign.id,'2026-10-10','test_continue');
 await db.insert(s.operationsPromotionDayDecision).values({campaignId:a.campaign.id,businessDate:'2026-10-11',stageType:'scaling',actualStatus:'scaling',reason:'测试结果已完整'});
 const material=await readWeeklyMaterial(db,await meeting());
 assert.ok(material.promotions.some(row=>row.campaignId===a.campaign.id&&row.stageType==='testing'));
});

test('具体分类目录顺序进入材料指纹和定稿选择，目录调整不改已冻结顺序',async()=>{
 const before=await db.select().from(s.operationsContentConfig).where(eq(s.operationsContentConfig.subjectId,'tmua'));
 const catalog=await readContentConfigurations(db),config=catalog.configurations.find(c=>c.subjectId==='tmua')!.config;
 const exam=config.types.find(t=>t.id==='exam-information')!,guide=config.types.find(t=>t.id==='exam-guide')!;
 assert(exam&&guide);
 const setOrder=async(first:typeof exam,second:typeof exam)=>{
  const value={...config,types:[first,second,...config.types.filter(t=>t.id!==exam.id&&t.id!==guide.id)]};
  await db.insert(s.operationsContentConfig).values({subjectId:'tmua',config:value,updatedBy:'隔离测试'}).onConflictDoUpdate({target:s.operationsContentConfig.subjectId,set:{config:value}});
 };
 try{
  const posts=await Promise.all([seed('分类顺序考试信息','testing',false),seed('分类顺序备考须知','testing',false)]);
  for(const [index,post]of posts.entries()){
   await db.update(s.operationsContentVersion).set({categoryId:index?guide.id:exam.id}).where(eq(s.operationsContentVersion.id,post.v.id));
   await db.insert(s.operationsContentPerformanceMetric).values({scheduleId:post.schedule.id,checkpointType:'day_7',recordedThrough:'2026-10-14',clickRate:'4.00',threeSecondReadRate:'60.00'});
  }
  const m=await meeting();await setOrder(guide,exam);
  const material=await readWeeklyMaterial(db,m),expected=[meetingNonPromotionCategoryKey({categoryId:guide.id,categoryName:guide.name}),meetingNonPromotionCategoryKey({categoryId:exam.id,categoryName:exam.name})];
  assert.deepEqual(material.nonPromotionCategoryOrder!.filter(key=>expected.includes(key)),expected);
  const frozen=selectWeeklyMaterial(material,[],posts.map(post=>({scheduleId:post.schedule.id,checkpointType:'day_7'})));
  assert.deepEqual(frozen.nonPromotionCategoryOrder,material.nonPromotionCategoryOrder);
  const saved=JSON.stringify(frozen);await setOrder(exam,guide);
  const updated=await readWeeklyMaterial(db,m);assert.notEqual(updated.fingerprint,material.fingerprint);
  assert.deepEqual(updated.nonPromotionCategoryOrder!.filter(key=>expected.includes(key)),[...expected].reverse());
  assert.equal(JSON.stringify(frozen),saved);assert.deepEqual(groupMeetingNonPromotions(frozen.nonPromotions,frozen.nonPromotionCategoryOrder).map(group=>group.label),[guide.name,exam.name]);
  const legacy={...material};delete legacy.nonPromotionCategoryOrder;
  assert.equal('nonPromotionCategoryOrder' in selectWeeklyMaterial(legacy,[],[]),false);
 }finally{
  if(before[0])await db.update(s.operationsContentConfig).set({config:before[0].config}).where(eq(s.operationsContentConfig.subjectId,'tmua'));
  else await db.delete(s.operationsContentConfig).where(eq(s.operationsContentConfig.subjectId,'tmua'));
 }
});

test('已复盘放量的全零暂停结束行不重复入选，真实流量、缺数、补录与首次复盘保留',async()=>{
 const post=await seed('隔离暂停结束','scaling'),id=post.campaign.id;
 const previous=await fact(id,'2026-10-09','scaling_pause','scaling');
 const row=await fact(id,'2026-10-10','ended','scaling_paused','0.00');
 const patch=async(values:Partial<typeof row>)=>db.update(s.operationsPromotionDailyMetric).set(values).where(eq(s.operationsPromotionDailyMetric.id,row.id));
 await patch({impressionCount:0,clickCount:0,platformOpenCount:0,actualOpenCount:0,platformLeadCount:0,actualLeadCount:0});
 await db.update(s.operationsPromotionCampaign).set({currentStage:null,currentStatus:'ended',endedOn:'2026-10-10'}).where(eq(s.operationsPromotionCampaign.id,id));
 const next=await meeting('2026-10-10','2026-10-15');
 const selected=async()=>(await readWeeklyMaterial(db,next)).promotions.filter(c=>c.campaignId===id);
 assert.equal((await selected()).length,1);
 const earlier=await meeting('2026-10-09','2026-10-09'),material=await readWeeklyMaterial(db,earlier);
 const key=material.promotions.find(c=>c.campaignId===id)!.key;
 await db.update(s.operationsReviewMeeting).set({status:'completed',currentVersionNumber:0,meetingAt:new Date('2026-10-10T02:00Z')}).where(eq(s.operationsReviewMeeting.id,earlier.id));
 await db.insert(s.operationsReviewMeetingVersion).values({meetingId:earlier.id,versionNumber:0,changeSummary:'上次定稿',snapshot:{schemaVersion:4,generated:selectWeeklyMaterial(material,[key],[])}});
 assert.equal((await selected()).length,0);
 await patch({impressionCount:1});assert.equal((await selected()).length,1);
 await patch({impressionCount:null,clickCount:null});assert.equal((await selected()).length,1);
 await patch({impressionCount:0,clickCount:0,actualLeadCount:1});assert.equal((await selected()).length,1);
 await patch({actualLeadCount:0});assert.equal((await selected()).length,0);
 await db.update(s.operationsPromotionDailyMetric).set({spend:'88.00',updatedAt:new Date(Date.now()+60000)}).where(eq(s.operationsPromotionDailyMetric.id,previous.id));
 assert.equal((await selected()).length,1);
});
