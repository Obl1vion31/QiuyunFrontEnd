import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {and,eq} from 'drizzle-orm';
import {startPostgresFixture} from './postgres.fixture';
import {admin} from './auth.fixture';
import {businessFetch} from './business-request.helper';
import {discussionFromDraft} from '../src/db/meeting-discussion-values';
import {versionDraftPayload} from './meeting-write.helper';
import {settleBusinessUI} from './business-confirm.helper';
import {seedContinuousReview} from './continuous-review.fixture';
import {seedLinkPost} from './monthly-plan-links.fixture';
import * as s from '../src/db/schema';
const dir=process.env.CONTINUOUS_REVIEW_DIR!;await mkdir(dir,{recursive:true});const clockFile=dir+'/clock.txt';await writeFile(clockFile,'2026-12-06T20:00:00+08:00');
const f=await startPostgresFixture({clockFile,entry:'tests/vercel-server.fixture.mjs'}),{db,baseURL}=f;
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE!),browser=await chromium.launch({headless:true});const checks:string[]=[],errors:string[]=[];
const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});let cookie='';
async function api(path:string,values?:Record<string,any>,status=200,method='POST',json=false){
 let body:BodyInit|undefined;if(values){const data=await versionDraftPayload(db,path,values);if(json)body=JSON.stringify(data);else{const form=new FormData();for(const[k,v]of Object.entries(data))form.set(k,String(v??''));body=form;}}
 const response=await businessFetch(baseURL+path,{method:values?method:'GET',headers:{Origin:baseURL,Cookie:cookie,Accept:'application/json',...(json?{'Content-Type':'application/json'}:{})},body});const data=await response.json();assert.equal(response.status,status,JSON.stringify({path,data}));return data;
}
const model=(query='')=>api('/api/non-promotion-reviews'+query);
async function standard(name:string,published:string,instantDue?:string){
 const post=await seedLinkPost(db,name,published+'T10:00',{categoryId:'temporary'}),note=randomUUID().replaceAll('-','').slice(0,24);
 await db.update(s.operationsContent).set({operationType:instantDue?'non_promotion_instant':'non_promotion_standard',platformNoteId:note}).where(eq(s.operationsContent.id,post.content.id));
 await db.update(s.operationsContentSchedule).set({actualPublishAt:new Date(published+'T10:00:00+08:00'),completionStatus:'on_time',publicationUrl:'https://www.xiaohongshu.com/explore/'+note}).where(eq(s.operationsContentSchedule.id,post.schedule.id));
 if(instantDue){await db.insert(s.operationsNonPromotionReviewPlan).values({contentId:post.content.id,anchorScheduleId:post.schedule.id,mode:'instant',day7:false,day15:false});await db.insert(s.operationsNonPromotionCustomCheckpoint).values({contentId:post.content.id,scheduleId:post.schedule.id,dueOn:instantDue});}
 return post;
}
async function saveItem(item:any,extra:Record<string,unknown>={},status=201){return api('/api/non-promotion-reviews',{scheduleId:item.row.id,checkpointType:item.checkpoint.type,recordedThrough:item.dueOn,fingerprint:item.fingerprint,expectedStatisticsFrom:item.row.statisticsFrom??'',expectedStatisticsScope:item.statisticsScope,readCount:100,exposureCount:2500,threeSecondReadRate:58,conclusion:'阅读表现已核对',...extra},status);}
try{
 const seed=await seedContinuousReview(db),normal=await standard('面试课解题思路 · 常规复盘','2026-11-24'),instant=await standard('TMUA 考后解析 · 即时复盘','2026-11-29','2026-12-02');
 const pendingNormal=await standard('面试课新题解析 · 待复盘','2026-11-28'),pendingInstant=await standard('备考提醒 · 待即时复盘','2026-11-30','2026-12-04');
 const login=await context.request.post(baseURL+'/api/auth/sign-in/username',{headers:{Origin:baseURL},data:admin});assert.equal(login.status(),200);cookie=(await context.cookies()).map((v:any)=>v.name+'='+v.value).join('; ');
 const pending=await model();assert.equal(pending.mode,'all');assert.deepEqual([...new Set(pending.tableRows.map((i:any)=>i.row.mode))].sort(),['continuous','instant','standard']);
 const normalItem=pending.tableRows.find((i:any)=>i.row.id===normal.schedule.id),instantItem=pending.tableRows.find((i:any)=>i.row.id===instant.schedule.id);assert(normalItem&&instantItem);
 await saveItem(normalItem,{threeSecondReadRate:undefined},422);await saveItem(normalItem);await saveItem(instantItem,{readCount:120,exposureCount:3000,threeSecondReadRate:66});
 const old=(await model('?view=history')).tableRows.find((i:any)=>i.key===seed.legacy.key);assert(old.historical);await saveItem(old,{expectedStatisticsScope:'version_cumulative',expectedStatisticsFrom:'2026-11-06'},409);
 checks.push('默认全部方式；普通类型仍要求3秒率；旧口径拒绝改写');
 const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',(e:Error)=>errors.push(e.message));
 async function nav(path:string){await page.goto(baseURL+path);await settleBusinessUI(page);}
 async function shot(name:string){await page.evaluate(()=>document.fonts.ready);await settleBusinessUI(page);await page.screenshot({path:dir+'/'+name+'.png',fullPage:true});}
 await nav('/business/non-promotion-review');assert.equal(await page.locator('[name=mode]').inputValue(),'all');
 const dates=await page.locator('.review-row[data-inspector-key]:visible [data-review-through]').allTextContents();assert.deepEqual(dates,[...dates].sort());await shot('01-pending-all-1440');
 await page.locator('[data-inspector-key="'+seed.key+'"] .review-entry-button').click();const panel=page.locator('[data-inspector-templates]'),form=panel.locator('[data-review-form]');await form.locator('[name=readCount]').waitFor();await form.locator('[name=readCount]').fill('0');await form.locator('[name=exposureCount]').fill('0');
 assert.equal(await form.locator('[name=threeSecondReadRate]').count(),0);assert.equal(await form.locator('[name=conclusion]').count(),0);assert.equal(await form.locator('[name=averageReadDurationSeconds]').inputValue(),'');await form.evaluate((el:HTMLElement)=>el.scrollIntoView({block:'start'}));await shot('02-continuous-zero-form-1440');
 await panel.getByRole('button',{name:'保存复盘',exact:true}).click();await page.waitForURL(/view=history/);await settleBusinessUI(page);
 let [metric]=await db.select().from(s.operationsContentPerformanceMetric).where(and(eq(s.operationsContentPerformanceMetric.scheduleId,seed.post.schedule.id),eq(s.operationsContentPerformanceMetric.checkpointType,'custom:'+seed.due.id)));
 assert.equal(metric.readCount,0);assert.equal(metric.exposureCount,0);assert.equal(metric.clickRate,null);assert.equal(metric.threeSecondReadRate,null);assert.equal(metric.averageReadDurationSeconds,null);assert.equal(metric.statisticsFrom,'2026-11-06');assert.equal(metric.statisticsScope,'version_cumulative');
 checks.push('真实页面填0保存；起点实发日；空时长和未知点击率保持空值');
 if(!await panel.locator('[data-review-result]').isVisible())await page.locator('[data-inspector-key="'+seed.key+'"] .review-entry-button').click();await panel.locator('[data-review-result]').waitFor();assert.equal(await panel.locator('[data-review-value=clickRate]').innerText(),'—');assert.equal(await panel.locator('[data-review-value=averageReadDurationSeconds]').innerText(),'—');
 await panel.locator('[data-review-edit]').click();await form.locator('[name=readCount]').fill('1200');await form.locator('[name=exposureCount]').fill('30000');await form.locator('[name=averageReadDurationSeconds]').fill('18.5');
 const postResponse=page.waitForResponse((r:any)=>r.url().endsWith('/api/non-promotion-reviews')&&r.request().method()==='POST');await form.locator('button[type=submit]').click();assert.equal((await postResponse).status(),201);await panel.locator('[data-review-edit]').waitFor();await settleBusinessUI(page);
 assert.equal(await panel.locator('[data-review-value=clickRate]').innerText(),'4.00%');assert.equal(await panel.locator('[data-review-value=averageReadDurationSeconds]').innerText(),'18.5 秒');await shot('03-continuous-saved-1440');
 await panel.locator('.review-post-history summary').click();await settleBusinessUI(page);assert.match(await panel.locator('.review-post-history').innerText(),/旧口径/);await shot('04-continuous-history-1440');
 assert.equal(await panel.locator('[data-trend-points] path').count(),2);await panel.locator('.review-history-record').last().scrollIntoViewIfNeeded();await shot('04b-history-old-basis-1440');
 const history=await model('?view=history');assert.equal(history.tableRows.filter((i:any)=>i.key===seed.key).length,1);const historyDates=history.tableRows.map((i:any)=>i.metric.recordedThrough);assert.deepEqual(historyDates,[...historyDates].sort().reverse());
 const baseline=history.tableRows.find((i:any)=>i.row.id===normal.schedule.id).click;const filtered=await model('?view=history&mode=standard');assert.deepEqual(filtered.tableRows.find((i:any)=>i.row.id===normal.schedule.id).click,baseline);
 for(const mode of ['standard','continuous','instant']){const part=await model('?view=history&mode='+mode);assert(part.tableRows.every((i:any)=>i.row.mode===mode));}
 await nav('/business/non-promotion-review?view=history');await shot('05-reviewed-all-1440');await page.setViewportSize({width:1920,height:1080});await shot('06-reviewed-all-1920');
 await page.setViewportSize({width:1024,height:900});await shot('reviewed-all-1024');assert(await page.locator('body').evaluate((el:HTMLElement)=>el.scrollWidth<=innerWidth));await page.setViewportSize({width:390,height:844});await nav('/business/non-promotion-review?view=history&row='+encodeURIComponent(seed.key));assert(await panel.locator('[data-close-inspector]').isVisible());assert(await page.locator('body').evaluate((el:HTMLElement)=>el.scrollWidth<=innerWidth));await shot('continuous-detail-390');await page.setViewportSize({width:1440,height:1000});
 checks.push('更正原行不重复；按实际截止日排序；筛选不改变同类样本；桌面和窄屏关闭入口');
 await nav('/business/non-promotion-review?view=history&row='+encodeURIComponent(seed.key));await panel.locator('[data-review-edit]').click();await form.locator('[name=readCount]').fill('1250');
 let writes=0,blockRead=true;await page.route('**/api/non-promotion-reviews*',async(route:any)=>{if(route.request().method()==='POST'){writes++;await route.continue();}else if(blockRead)await route.fulfill({status:503,contentType:'application/json',body:'{}'});else await route.continue();});
 await form.locator('button[type=submit]').click();await form.locator('output').filter({hasText:'复盘已保存'}).waitFor();assert.equal(writes,1);assert.match(await form.locator('output').innerText(),/无需再次保存/);blockRead=false;await form.locator('button[type=submit]').click();await panel.locator('[data-review-edit]').waitFor();assert.equal(writes,1);await page.unroute('**/api/non-promotion-reviews*');
 await panel.locator('[data-review-edit]').click();await form.locator('[name=readCount]').fill('1260');await page.route('**/api/non-promotion-reviews',async(route:any)=>{if(route.request().method()==='POST')await route.fulfill({status:422,contentType:'application/json',body:JSON.stringify({message:'阅读量请重新核对。',fields:{readCount:['阅读量请重新核对。']}})});else await route.continue();});
 await form.locator('button[type=submit]').click();await form.locator('output').filter({hasText:'阅读量请重新核对'}).waitFor();assert.equal(await form.locator('[name=readCount]').inputValue(),'1260');await page.unroute('**/api/non-promotion-reviews');await form.locator('[name=readCount]').fill('1250');await form.locator('[data-review-cancel]').click();await panel.locator('[data-review-edit]').waitFor();await panel.locator('[data-close-inspector]').click();
 checks.push('保存成功后读取失败只重读，未重复写入；字段失败保留输入');
 // Save boundary values through the actual endpoint, independently of the form renderer.
 let item=(await model('?view=history')).tableRows.find((i:any)=>i.key===seed.key);await saveItem(item,{readCount:0,exposureCount:100,averageReadDurationSeconds:0});
 item=(await model('?view=history')).tableRows.find((i:any)=>i.key===seed.key);assert.equal(Number(item.metric.clickRate),0);assert.equal(Number(item.metric.averageReadDurationSeconds),0);await saveItem(item,{readCount:1200,exposureCount:30000,averageReadDurationSeconds:18.5});
 const meeting=await api('/api/meeting-reviews',{meetingType:'weekly',name:'2026M11W4+5 周例会 · 隔离验收',periodStart:'2026-11-26',periodEnd:'2026-12-03',meetingAt:'2026-12-06T19:00'},201);
 const material=(await api('/api/meeting-reviews/'+meeting.id+'/material')).material;let record=(await api('/api/meeting-reviews/'+meeting.id)).meeting;
 const draft={...record.draftSnapshot,candidatesConfirmed:true,materialFingerprint:material.fingerprint,promotionSelections:[],nonPromotionSelections:material.nonPromotions.filter((i:any)=>!i.placeholder).map((i:any)=>({scheduleId:i.scheduleId,checkpointType:i.checkpointType})),coreConclusion:'持续复盘按版本累计，阅读量与曝光量保持同一统计区间。',nextAction:'继续观察内容的长期阅读表现。'};
 await api('/api/meeting-reviews/'+meeting.id,{action:'finalize_pre',draft,expectedUpdatedAt:record.updatedAt},200,'PATCH',true);
 await nav('/business/meeting-review?meeting='+meeting.id);const card=page.locator('[data-weekly-continuous="'+seed.post.schedule.id+'"]');await card.waitFor();assert.equal(await card.count(),1);assert.match(await card.innerText(),/1,200/);assert.match(await card.innerText(),/30,000/);assert.match(await card.innerText(),/4.00%/);assert.equal(await page.locator('[data-weekly-non="'+seed.post.schedule.id+'"]').count(),0);await page.locator('section[aria-label="推广后持续复盘帖"]').evaluate((el:HTMLElement)=>el.scrollIntoView({block:'center'}));await settleBusinessUI(page);await page.screenshot({path:dir+'/07-weekly-continuous-1440.png'});
 const frozen=(await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.meetingId,meeting.id))).find(v=>v.lifecycleStatus==='finalized')!;assert(frozen);await writeFile(dir+'/weekly-snapshot.json',JSON.stringify(frozen.snapshot));
 checks.push('周会连续复盘独立成区；同版本一期两次累计只取最新1200，不相加为2000；会前定稿保存四项结果');
 record=(await api('/api/meeting-reviews/'+meeting.id)).meeting;
 const postResult=await api('/api/meeting-reviews/'+meeting.id,{action:'finalize_version_draft',stage:'post',sourceVersionId:frozen.id,expectedUpdatedAt:record.updatedAt,discussion:discussionFromDraft((frozen.snapshot as any).draft)},200,'PATCH',true);assert.equal(postResult.pdfStatus,'ready',JSON.stringify(postResult));
 const [attachment]=await db.select().from(s.operationsMeetingAttachment).where(eq(s.operationsMeetingAttachment.meetingVersionId,postResult.versionId));assert(attachment);await writeFile(dir+'/new-cumulative.pdf',Buffer.from(attachment.base64,'base64'));
 const legacySnapshot:any=structuredClone(frozen.snapshot),legacyRow=[...material.nonPromotions,...material.nonPromotionContext].find((i:any)=>i.key===seed.legacy.key);assert(legacyRow);legacySnapshot.finalizationStage='post';legacySnapshot.generated.nonPromotions=[{...legacyRow,comparisonOnly:false}];legacySnapshot.meeting.name='旧口径周会 · 隔离兼容验收';
 const [legacyVersion]=await db.insert(s.operationsReviewMeetingVersion).values({meetingId:meeting.id,versionNumber:9,lifecycleStatus:'finalized',snapshot:legacySnapshot,changeSummary:'旧口径PDF隔离验证'}).returning();
 const pdf=await api('/api/meeting-versions/'+legacyVersion.id+'/pdf',{});assert.equal(pdf.status,'ready');const [oldAttachment]=await db.select().from(s.operationsMeetingAttachment).where(eq(s.operationsMeetingAttachment.id,pdf.id));await writeFile(dir+'/legacy-basis.pdf',Buffer.from(oldAttachment.base64,'base64'));
 assert.equal((await api('/api/meeting-versions/'+legacyVersion.id+'/pdf',{})).id,pdf.id);const [unchanged]=await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,legacyVersion.id));assert.deepEqual(unchanged.snapshot,legacySnapshot);
 checks.push('实际会后定稿与PDF生成；旧口径PDF保留原3秒率，再次请求复用原文件且不改快照');

 await nav('/business/non-promotion-review?view=history');await page.locator('[name=mode]').selectOption('standard');await page.waitForURL(/mode=standard/);await settleBusinessUI(page);await page.getByRole('radio',{name:'分类均值查看',exact:true}).check();await page.locator('[data-category-overview]:visible').waitFor();await shot('08-standard-category-view-1440');await page.getByRole('radio',{name:'按时间查看',exact:true}).check();await page.locator('[data-flat-head]:visible').waitFor();
 for(const mode of ['instant','continuous','all']){await page.locator('[name=mode]').selectOption(mode);await page.waitForURL(new RegExp('mode='+mode));await settleBusinessUI(page);assert.equal(await page.locator('[data-flat-head] [role=columnheader]').count(),7);}
 await nav('/business/non-promotion-review');const extraContinuous=await seedContinuousReview(db),remaining=(await model()).tableRows;
 for(const [scheduleId,checkpointType]of [[pendingNormal.schedule.id,'day_7'],[pendingInstant.schedule.id,remaining.find((i:any)=>i.row.id===pendingInstant.schedule.id).checkpoint.type],[extraContinuous.post.schedule.id,'custom:'+extraContinuous.due.id]])await api('/api/non-promotion-checkpoints',{scheduleId,checkpointType,action:'skip',scope:'checkpoint',reason:'隔离验收：本节点暂不复盘',expectedEventId:''});
 const skipped=await model('?view=skipped');assert.equal(skipped.mode,'all');assert.deepEqual(skipped.tableRows.map((i:any)=>i.dueOn),['2026-12-05','2026-12-04','2026-12-03']);await nav('/business/non-promotion-review?view=skipped');assert.equal(await page.locator('[name=mode]').inputValue(),'all');await shot('09-skipped-all-1440');
 checks.push('实际切换三类与全部时表头不变；常规分类均值主动选择；不复盘默认全部且按原节点日期倒序');
 assert.deepEqual(errors,[]);await writeFile(dir+'/acceptance-results.json',JSON.stringify({checks,errors,meetingId:meeting.id,source:'实际Vercel包与隔离PostgreSQL'},null,2));console.log('PASS',checks.join('；'));
}catch(error){await writeFile(dir+'/browser-error.log',f.logs());throw error;}finally{await context.close();await browser.close();await f.stop();}
