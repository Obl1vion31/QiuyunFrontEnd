/** 实际发布包与隔离 PGlite：旧会议、新材料、来源表和 PDF。 */
import assert from 'node:assert/strict';
import {mkdir,writeFile,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {and,eq} from 'drizzle-orm';
import {startFixture,admin,employee} from './auth.fixture';
import {settleBusinessUI} from './business-confirm.helper';
import {promotionTotals} from '../src/db/promotion-overview';
import * as s from '../src/db/schema';

const dir=process.env.PROMOTION_HISTORY_DIR??'.tools/test-artifacts/meeting-promotion-history';await mkdir(dir,{recursive:true});await rm(dir+'/result.json',{force:true});
const clock=resolve(dir,'clock.txt');await writeFile(clock,'2026-12-03T23:00:00+08:00');
const {chromium}=await import('./playwright.mjs');process.env.MEETING_CHROMIUM_PATH=chromium.executablePath();
const f=await startFixture({clockFile:clock,entry:process.env.PROMOTION_HISTORY_ENTRY??'tests/vercel-server.fixture.mjs'}),{db,baseURL:base}=f;
let browser:any,context:any,staff:any,page:any;const checks:string[]=[],errors:string[]=[];
const draftBase={schemaVersion:4 as const,workflowVersion:7 as const,candidatesConfirmed:true,coreConclusion:'隔离样例：按真实周会逐次核对。',nextAction:'按原记录核对。',promotionInputs:{},promotionSelections:[],nonPromotionSelections:[],issues:[]};
async function post(name:string,versionNumbers:number[]){
 const [content]=await db.insert(s.operationsContent).values({operationType:'promotion_only',platformNoteId:randomUUID().replaceAll('-','').slice(0,24)}).returning();
 const posts=[];
 for(const versionNumber of versionNumbers){
  const [version]=await db.insert(s.operationsContentVersion).values({contentId:content.id,contentName:name,versionNumber,workType:'new',subjectId:'tmua',categoryId:'temporary'}).returning();
  const [schedule]=await db.insert(s.operationsContentSchedule).values({contentVersionId:version.id,isPromoted:true,promotionStatus:'scaling',completionStatus:'on_time',plannedPublishAt:new Date('2026-11-17T10:00:00+08:00'),actualPublishAt:new Date('2026-11-17T10:00:00+08:00')}).returning();
  posts.push({contentId:content.id,contentName:name,versionNumber,scheduleId:schedule.id});
 }
 return posts;
}
function savedCard(post:any,campaignId:string,stageType:'testing'|'scaling',from:string,through:string,facts:any[],extra:any={}){
 const total=promotionTotals(facts);
 return {...post,key:`${campaignId}:${stageType}:${from}`,originKey:`${campaignId}:${stageType}:${from}`,sourceHash:'fixture',campaignId,subjectId:'tmua',subjectName:'TMUA',categoryId:'temporary',categoryName:'临时帖',stageType,currentStatus:stageType==='testing'?'test_pending':'scaling_paused',startedOn:from,endedOn:through,kind:'current',label:stageType==='testing'?'测试结果':'本期放量',facts,total,periodTotal:total,changes:total,events:[],missingDates:[],previous:[],historical:{n:0,sourceKeys:[]},peers:{n:0,sourceKeys:[]},ownHistory:[],dataRange:{from,through},...extra};
}
 const fact=(campaignId:string,date:string,spend:number,opens:number,leads:number,status='scaling')=>({id:randomUUID(),campaignId,metricDate:date,dailyStatus:status==='scaling'||status==='testing'?'active':'waiting_action',actualStatusSnapshot:status,recordKind:'regular',stageTypeSnapshot:status.startsWith('scaling')?'scaling':'testing',sourceStageStartedOn:status.startsWith('scaling')?'2026-11-21':'2026-11-17',spend:String(spend),platformOpenCount:opens,actualOpenCount:opens,platformLeadCount:leads,actualLeadCount:leads,impressionCount:1000,clickCount:20,reviewDecision:status==='testing'?'test_continue':status==='scaling'?'scaling_continue':'wait_continue'});
async function historical(name:string,at:string,from:string,through:string,cards:any[],options:{monthly?:boolean;pre?:boolean;invalid?:boolean}={}){
 const [meeting]=await db.insert(s.operationsReviewMeeting).values({name,meetingType:options.monthly?'monthly':'weekly',status:'completed',currentVersionNumber:2,meetingAt:new Date(at),periodStart:from,periodEnd:through,createdByLabel:'fixture',draftSnapshot:draftBase}).returning();
 const draft={...draftBase,promotionSelections:cards.map(row=>row.key),promotionInputs:Object.fromEntries(cards.map(row=>[row.key,{confirmed:true,clickRate:2.34,rateRange:row.dataRange,currentSituation:'继续观察一周',activeAction:'核对原记录'}]))};
 const snapshot:any={schemaVersion:4,finalizationStage:options.pre?'pre':'post',meeting:{id:meeting.id,name,meetingType:meeting.meetingType,meetingAt:meeting.meetingAt.toISOString(),periodStart:from,periodEnd:through},draft,decisionEffectiveOn:'2026-12-04',generated:{summary:promotionTotals(cards.flatMap(row=>row.facts)),reportMetrics:{basis:'meeting',scope:'all-promotion-facts',current:{...promotionTotals(cards.flatMap(row=>row.facts)),posts:cards.length,from,through,scheduleIds:cards.map(row=>row.scheduleId),missing:[]},previous:null,meetings:[]},promotions:cards,nonPromotions:[],pending:[],excludedNonPromotions:[]}};
 const [version]=await db.insert(s.operationsReviewMeetingVersion).values({meetingId:meeting.id,versionNumber:2,lifecycleStatus:'finalized',snapshot,changeSummary:'隔离历史原记录',finalizedByLabel:'fixture',invalidatedAt:options.invalid?new Date():null}).returning();
 return {meeting,version,snapshot};
}
async function api(path:string,data?:any,method='GET'){
 const response=await context.request.fetch(base+path,{method,headers:{Origin:base},...(data instanceof FormData?{multipart:Object.fromEntries(data)}:data?{data}: {})});
 const body=await response.json();assert(response.ok(),JSON.stringify(body));return body;
}
async function shot(name:string,fullPage=false){await settleBusinessUI(page);await page.mouse.move(0,0);await page.screenshot({path:dir+'/'+name+'.png',fullPage});}

try{
 browser=await chromium.launch({headless:true,args:['--disable-dev-shm-usage']});context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});staff=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});
 for(const [c,user]of [[context,admin],[staff,employee]])assert.equal((await c.request.post(base+'/api/auth/sign-in/username',{headers:{Origin:base},data:user})).status(),200);
 const [v1,v2]=await post('隔离面试课第二轮③',[1,2]),[other]=await post('隔离连续放量样例',[0]),[first]=await post('隔离首次复盘',[0]);
 const [campaign]=await db.insert(s.operationsPromotionCampaign).values({scheduleId:v2.scheduleId,startedOn:'2026-11-17',dailyReviewEnabledOn:'2026-11-17',initialStage:'testing',currentStage:'scaling',currentStatus:'scaling_paused'}).returning();
 await db.insert(s.operationsPromotionStage).values([{campaignId:campaign.id,stageType:'testing',startedOn:'2026-11-17',endedOn:'2026-11-19'},{campaignId:campaign.id,stageType:'scaling',startedOn:'2026-11-21'}]);
 await db.insert(s.operationsPromotionDayDecision).values([{campaignId:campaign.id,businessDate:'2026-11-20',stageType:'testing',actualStatus:'test_pending',reason:'fixture'},{campaignId:campaign.id,businessDate:'2026-11-21',stageType:'scaling',actualStatus:'scaling',reason:'fixture'},{campaignId:campaign.id,businessDate:'2026-11-29',stageType:'scaling',actualStatus:'scaling_paused',reason:'fixture'}]);
 const testing=[fact(campaign.id,'2026-11-17',208.77,1,1,'testing'),fact(campaign.id,'2026-11-18',213.12,0,0,'testing'),{...fact(campaign.id,'2026-11-19',213.83,1,1,'testing'),reviewDecision:'test_pending'}];
 const spends=[0,157.45,212.18,206.15,147.53,233.69,175.20,45.22,0,0,0,0];
 const scaling=spends.map((value,i)=>fact(campaign.id,new Date(Date.UTC(2026,10,21+i)).toISOString().slice(0,10),value,0,0,i<8?'scaling':'scaling_paused'));
 await db.insert(s.operationsPromotionDailyMetric).values([...testing,{...fact(campaign.id,'2026-11-20',0,0,0,'test_pending'),reviewDecision:'wait_continue'},...scaling]);
 const primaryKey=campaign.id+':scaling:2026-11-21';
 const old=savedCard(v1,randomUUID(),'testing','2026-10-29','2026-11-07',[fact(randomUUID(),'2026-10-29',836.39,1,0,'testing')]);
 const prior=savedCard(v2,campaign.id,'testing','2026-11-17','2026-11-19',testing);
 const otherCampaign=randomUUID(),oldOther=savedCard(other,otherCampaign,'scaling','2026-11-01','2026-11-08',[fact(otherCampaign,'2026-11-01',0,2,2)]),priorOther=savedCard(other,otherCampaign,'scaling','2026-11-17','2026-11-19',[fact(otherCampaign,'2026-11-17',600,3,3)]);
 const olderOther=savedCard(other,otherCampaign,'testing','2026-10-21','2026-10-28',[fact(otherCampaign,'2026-10-21',720,2,2,'testing')]);
 await historical('隔离更早混合来源','2026-10-29T20:00:00+08:00','2026-10-21','2026-10-28',[olderOther]);
 await historical('隔离最早来源','2026-10-20T20:00:00+08:00','2026-10-12','2026-10-19',[{...olderOther,startedOn:'2026-10-12',endedOn:'2026-10-19',dataRange:{from:'2026-10-12',through:'2026-10-19'}}]);
 const early=await historical('2026M11W1隔离周例会','2026-11-09T20:04:00+08:00','2026-11-01','2026-11-08',[old,oldOther]);
 const last=await historical('2026M11W3隔离周例会','2026-11-20T23:46:00+08:00','2026-11-17','2026-11-19',[prior,priorOther]);
 await db.insert(s.operationsReviewMeetingVersion).values([{meetingId:last.meeting.id,versionNumber:3,lifecycleStatus:'draft',snapshot:last.snapshot,changeSummary:'未定稿不入历史'},{meetingId:last.meeting.id,versionNumber:4,lifecycleStatus:'finalized',invalidatedAt:new Date(),snapshot:{...last.snapshot,generated:{...last.snapshot.generated,promotions:[{...prior,total:{...prior.total,actualLeadCost:99999}}]}},changeSummary:'失效不入历史'}]);
 await historical('隔离月会不入历史','2026-12-01T20:00:00+08:00','2026-11-01','2026-11-30',[prior],{monthly:true});
 await historical('隔离会前不入历史','2026-11-25T20:00:00+08:00','2026-11-20','2026-11-24',[prior],{pre:true});
 await historical('隔离后续会议不入历史','2026-12-04T20:00:00+08:00','2026-11-20','2026-12-02',[prior]);
 const primary=savedCard(v2,campaign.id,'scaling','2026-11-21','2026-12-02',scaling,{key:primaryKey,dataRange:{from:'2026-11-22',through:'2026-11-28'},ownHistory:[{stageType:'testing',periodLabel:'测试第1轮 · 2026-11-20—2026-11-20',name:v2.contentName,versionNumber:2,spend:0,actualOpenCost:null,actualLeadCost:null},{stageType:'testing',from:'2026-10-18',through:'2026-11-19',name:v2.contentName,versionNumber:2,spend:1985.04,actualOpenCost:496.26,actualLeadCost:992.52}]});
 const currentOther=savedCard(other,otherCampaign,'scaling','2026-11-20','2026-12-02',[fact(otherCampaign,'2026-11-20',1200,8,8)]);
 const currentFirst=savedCard(first,randomUUID(),'scaling','2026-11-25','2026-12-02',[],{dataRange:null,total:{...promotionTotals([]),spend:0,actualOpenCount:0,actualLeadCount:0}});
 const current=await historical('2026M11W4+5隔离周例会','2026-12-03T22:35:00+08:00','2026-11-20','2026-12-02',[primary,currentOther,currentFirst]);
 const original=JSON.stringify(current.version.snapshot),priorOriginal=JSON.stringify(last.version.snapshot);
 page=await context.newPage();await page.clock.setFixedTime(new Date('2026-12-03T23:00:00+08:00'));page.setDefaultTimeout(15000);page.on('pageerror',(error:Error)=>errors.push(error.message));
 await page.goto(base+'/business/meeting-review?meeting='+current.meeting.id);await settleBusinessUI(page);
 const card=page.locator(`[data-weekly-promotion="${primaryKey}"]`),history=card.getByRole('region',{name:'本帖历次周会复盘',exact:true}),details=card.locator('.weekly-record-details');
 assert.equal(await details.getAttribute('open'),null);assert.match(await card.locator('[data-previous-promotion-review]').innerText(),/测试.*2026-11-17—2026-11-19[\s\S]*317.86/);
 assert.equal(await card.locator('[data-lead-cost-trend] .report-trend-point').count(),3);assert.equal(await card.locator('[data-lead-cost-trend] [data-missing=true]').count(),2);assert.equal(await card.locator('[data-lead-cost-trend] .report-trend-plot svg circle').count(),1);assert.equal(await card.locator('[data-lead-cost-trend] .report-trend-missing').count(),2);assert.equal(await page.locator('.report-period-highlight').count(),0);assert.match(await card.locator('.weekly-promotion-metrics').innerText(),/1,177.42/);
 await details.locator('summary').click();await history.waitFor({state:'visible'});assert.equal(await history.locator('tbody tr').count(),2);
 assert.match(await history.innerText(),/内容 V2[\s\S]*2026-11-17[\s\S]*317.86[\s\S]*内容 V1[\s\S]*836.39/);assert(!/496.26|992.52|2026-11-20/.test(await history.innerText()));
 checks.push('实际运行包读取旧定稿：两条跨版本历史直接使用317.86与836.39；零值补充、累计、月会、会前、草稿、失效与后续会议不混入');

 // 后续操作在实际页面与目标包中验证，截图保持真实内容。
 const sourceLink=history.locator('tbody tr').first().getByRole('link');
 await sourceLink.focus();await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');assert.equal(await sourceLink.evaluate((node:HTMLElement)=>getComputedStyle(node).outlineStyle),'solid');
 const [opened]=await Promise.all([context.waitForEvent('page'),sourceLink.click()]);await opened.waitForLoadState();
 assert.match(opened.url(),new RegExp(`meeting=${last.meeting.id}&version=2`));assert.match(await opened.locator('.weekly-promotion-metrics').first().innerText(),/317.86/);await opened.close();
 const zeroHelp=history.getByRole('button',{name:'留资成本说明',exact:true});await zeroHelp.focus();const zeroPopover=history.getByRole('region',{name:'留资成本说明',exact:true});await zeroPopover.waitFor({state:'visible'});assert.match(await zeroPopover.innerText(),/留资人数为 0/);await shot('missing-cost-1440');await page.keyboard.press('Escape');
 const trendHelp=card.getByRole('button',{name:'留资成本走势说明',exact:true});await trendHelp.focus();const trendPopover=card.getByRole('region',{name:'留资成本走势说明',exact:true});await trendPopover.waitFor({state:'visible'});assert.match(await trendPopover.innerText(),/最近四次.*测试、放量/);await shot('stage-help-1440');await page.keyboard.press('Escape');
 const otherCard=page.locator(`[data-weekly-promotion="${currentOther.key}"]`);assert.equal(await otherCard.locator('[data-lead-cost-trend] .report-trend-point').count(),4);
 const point=otherCard.locator('[data-lead-cost-trend] .report-trend-point [data-popover-trigger]').first();await otherCard.scrollIntoViewIfNeeded();await point.focus();await page.keyboard.press('Enter');const pointPopover=otherCard.locator('.report-trend-tooltip:popover-open');await pointPopover.waitFor();assert.match(await pointPopover.innerText(),/隔离更早混合来源.*测试/);await page.keyboard.press('Escape');
 const missingMarker=await card.locator('[data-lead-cost-trend] [data-missing=true] button').first().evaluate((button:HTMLElement)=>({content:getComputedStyle(button,'::after').content,border:getComputedStyle(button,'::after').borderWidth}));assert.equal(missingMarker.content,'"—"');assert.equal(missingMarker.border,'0px');
 assert.equal(await otherCard.locator('.report-trend-point button[aria-label*="¥0.00"]').count(),1,'真实零仍保留有效圆点');
 const currentUnknown=card.locator('[data-lead-cost-trend] [data-current=true][data-missing=true] [data-popover-trigger]');await currentUnknown.scrollIntoViewIfNeeded();await currentUnknown.focus();await page.keyboard.press('Enter');const unknownPopover=card.locator('.report-trend-tooltip:popover-open');await unknownPopover.waitFor();assert.match(await unknownPopover.innerText(),/放量.*本次[\s\S]*人数为 0/);await shot('all-stage-unknown-cost-1440');await page.keyboard.press('Escape');
 checks.push('来源链接打开准确的会议V2；共享成本与走势气泡支持键盘／Esc；最多四次走势纳入测试／放量、所有内容版本、补充与未知成本，并标明来源');
 for(const width of [1920,1440,1024]){
  await page.setViewportSize({width,height:1000});await card.locator('header').first().scrollIntoViewIfNeeded();await shot('card-summary-'+width);
  await history.scrollIntoViewIfNeeded();await shot('history-table-'+width);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const geometry=await history.locator('table').evaluate((table:HTMLElement)=>({table:table.getBoundingClientRect().width,container:table.parentElement!.getBoundingClientRect().width,font:getComputedStyle(table).fontFamily}));
  assert(geometry.table<=geometry.container+1,JSON.stringify({width,...geometry}));assert.match(geometry.font,/MiSans/);
  await card.locator('.weekly-facts-detail').scrollIntoViewIfNeeded();await shot('daily-facts-'+width);
 }
 await page.setViewportSize({width:1440,height:1000});await shot('expanded-full-1440',true);
 const fresh=page.locator(`[data-weekly-promotion="${currentFirst.key}"]`);await fresh.locator('summary').click();assert.equal(await fresh.getByText('暂无往期周会复盘',{exact:true}).count(),1);await fresh.scrollIntoViewIfNeeded();await shot('first-review-1440');
 const employeePage=await staff.newPage();await employeePage.goto(base+'/business/meeting-review?meeting='+current.meeting.id);const employeeCard=employeePage.locator(`[data-weekly-promotion="${primaryKey}"]`);await employeeCard.locator('summary').click();await employeeCard.locator('.weekly-history-table').waitFor({state:'visible'});assert.equal(await employeeCard.locator('.weekly-history-table tbody tr').count(),2);assert.match(await employeeCard.locator('.weekly-history-table').innerText(),/317.86/);await employeePage.close();
 await page.setViewportSize({width:390,height:844});await history.scrollIntoViewIfNeeded();await shot('limited-390');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 checks.push('1920／1440／1024真实摘要、历史表、日度事实与字体；首次无历史、员工同源读取；390仅明显溢出检查');

 await db.update(s.operationsPromotionDailyMetric).set({spend:'99999'}).where(eq(s.operationsPromotionDailyMetric.id,testing[0].id));
 await page.reload();await settleBusinessUI(page);await card.locator('summary').click();await card.locator('.weekly-history-table').waitFor({state:'visible'});assert.match(await card.locator('.weekly-history-table').innerText(),/317.86/);assert.match(await card.locator('.weekly-promotion-metrics').innerText(),/1,177.42/);
 assert.equal(JSON.stringify((await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,current.version.id)))[0].snapshot),original);
 assert.equal(JSON.stringify((await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,last.version.id)))[0].snapshot),priorOriginal);
 await db.update(s.operationsPromotionDailyMetric).set({spend:'208.77'}).where(eq(s.operationsPromotionDailyMetric.id,testing[0].id));
 const fingerprint=createHash('sha256').update('meeting-html-portrait-v5:false:'+JSON.stringify(early.version.snapshot)).digest('hex');
 const [archive]=await db.insert(s.operationsMeetingAttachment).values({meetingId:early.meeting.id,meetingVersionId:early.version.id,source:'generated',name:'原归档.pdf',mimeType:'application/pdf',byteLength:17,base64:Buffer.from('%PDF-old-original').toString('base64'),renderFingerprint:fingerprint,createdByLabel:'fixture'}).returning();
 assert.equal((await api('/api/meeting-versions/'+early.version.id+'/pdf',{},'POST')).id,archive.id);assert.deepEqual((await db.select().from(s.operationsMeetingAttachment).where(eq(s.operationsMeetingAttachment.id,archive.id)))[0],archive);
 const pdf=await api('/api/meeting-versions/'+current.version.id+'/pdf',{},'POST');assert.equal(pdf.status,'ready',f.logs().slice(-1600));
 const [file]=await db.select().from(s.operationsMeetingAttachment).where(eq(s.operationsMeetingAttachment.meetingVersionId,current.version.id));await writeFile(dir+'/existing-meeting-new-history.pdf',Buffer.from(file.base64,'base64'));
 assert.equal(JSON.stringify((await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,current.version.id)))[0].snapshot),original);
 checks.push('历史与主值不随实时底表变化；现有定稿JSON未改；已有PDF字节／元信息保持，新PDF中的上次复盘使用正确历史来源');

 const form=new FormData();for(const [key,value]of Object.entries({name:'隔离新草稿历史表',meetingType:'weekly',meetingAt:'2026-12-03T23:00',periodStart:'2026-11-20',periodEnd:'2026-12-02'}))form.set(key,value);
 const id=(await api('/api/meeting-reviews',form,'POST')).id;
 const material=(await api('/api/meeting-reviews/'+id+'/material')).material,selected=material.promotions.filter((row:any)=>row.stageType==='scaling');
 const liveCard=selected.find((row:any)=>row.scheduleId===v2.scheduleId);assert(liveCard,'新材料应包含实际放量卡：'+JSON.stringify({periodStart:material.periodStart,periodEnd:material.periodEnd,keys:material.promotions.map((row:any)=>({key:row.key,scheduleId:row.scheduleId,stageType:row.stageType})),pending:material.pending}));assert.equal(liveCard.ownHistory.length,0);assert(liveCard.meetingHistory.some((row:any)=>row.meetingId===last.meeting.id&&row.actualLeadCost===317.86));
 const [meeting]=await db.select().from(s.operationsReviewMeeting).where(eq(s.operationsReviewMeeting.id,id)),[active]=await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.meetingId,id));
 const draft={...meeting.draftSnapshot,workflowVersion:7,candidatesConfirmed:true,coreConclusion:'刷新后保留的结论',nextAction:'继续观察',promotionSelections:selected.map((row:any)=>row.key),materialFingerprint:material.fingerprint,promotionInputs:Object.fromEntries(selected.map((row:any)=>[row.key,{confirmed:true,clickRate:2,recordedThrough:row.endedOn,rateRange:row.dataRange,currentSituation:'观察保留',activeAction:'继续观察'}]))};
 await api('/api/meeting-reviews/'+id,{action:'save_version_draft',draftVersionId:active.id,expectedUpdatedAt:meeting.updatedAt.toISOString(),draft},'PATCH');
 await page.setViewportSize({width:1440,height:1000});await page.goto(base+'/business/meeting-review?meeting='+id);const input=page.getByRole('textbox',{name:'核心结论',exact:true});await input.waitFor();assert(await page.locator('.report-weekly-overview .report-trend').count()>0);assert.equal(await page.locator('.report-period-highlight').count(),0);assert.equal(await input.inputValue(),'刷新后保留的结论');
 await page.locator('.weekly-meeting-settings>summary').click();await page.getByRole('button',{name:'刷新数据',exact:true}).click();await page.getByText('数据已刷新，已保留填写内容。',{exact:true}).waitFor();assert.equal(await input.inputValue(),'刷新后保留的结论');
 const draftCard=page.locator(`[data-weekly-promotion="${liveCard.key}"]`);await draftCard.locator('summary').click();await draftCard.locator('.weekly-history-table').waitFor({state:'visible'});assert.match(await draftCard.locator('.weekly-history-table').innerText(),/317.86/);await draftCard.scrollIntoViewIfNeeded();await shot('new-draft-history-1440');
 await input.fill('刷新后保留的结论（已核对）');
 const [,savedResponse]=await Promise.all([page.waitForURL(base+'/business/meeting-review'),page.waitForResponse((response:any)=>response.url()===base+'/api/meeting-reviews/'+id&&response.request().method()==='PATCH'),page.getByRole('button',{name:'保存草稿',exact:true}).click()]);assert.equal(savedResponse.status(),200,savedResponse.status()===200?'ok':await savedResponse.text());
 assert.equal((await db.select().from(s.operationsReviewMeeting).where(eq(s.operationsReviewMeeting.id,id)))[0].draftSnapshot.coreConclusion,'刷新后保留的结论（已核对）');
 await page.goto(base+'/business/meeting-review?meeting='+id);await page.getByRole('button',{name:'会前定稿 V0',exact:true}).click();const [preResponse]=await Promise.all([page.waitForResponse((response:any)=>response.url()===base+'/api/meeting-reviews/'+id&&response.request().method()==='PATCH'),page.getByRole('button',{name:'确认会前定稿',exact:true}).click()]);assert.equal(preResponse.status(),200,preResponse.status()===200?'ok':await preResponse.text());
 await page.goto(base+'/business/meeting-review?meeting='+id+'&version=0&mode=edit');await page.getByRole('button',{name:'会后定稿 V1',exact:true}).click();const [postResponse]=await Promise.all([page.waitForResponse((response:any)=>response.url()===base+'/api/meeting-reviews/'+id&&response.request().method()==='PATCH',{timeout:60000}),page.getByRole('button',{name:'确认会后定稿',exact:true}).click()]);assert.equal(postResponse.status(),200,postResponse.status()===200?'ok':await postResponse.text());
 const [final]=await db.select().from(s.operationsReviewMeetingVersion).where(and(eq(s.operationsReviewMeetingVersion.meetingId,id),eq(s.operationsReviewMeetingVersion.versionNumber,1)));
 assert.equal(final.pdfStatus,'ready',f.logs().slice(-1600));assert((final.snapshot as any).generated.promotions[0].meetingHistory.some((row:any)=>row.actualLeadCost===317.86));
 const [newPdf]=await db.select().from(s.operationsMeetingAttachment).where(eq(s.operationsMeetingAttachment.meetingVersionId,final.id));await writeFile(dir+'/new-draft-finalized-history.pdf',Buffer.from(newPdf.base64,'base64'));
 checks.push('新材料、打开草稿、刷新保留文字、真实保存、会前／会后定稿及新PDF沿用同一逐次历史');
 assert.deepEqual(errors,[]);await writeFile(dir+'/result.json',JSON.stringify({passed:true,checks,errors,productionWrites:false},null,2));console.log(checks.join('\n'));
}catch(error){await page?.screenshot({path:dir+'/failure.png'}).catch(()=>{});console.error(f.logs().slice(-3000));throw error;}
finally{await staff?.close();await context?.close();await browser?.close();await f.stop();}
