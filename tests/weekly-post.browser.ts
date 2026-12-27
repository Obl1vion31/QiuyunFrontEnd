import {writeFileSync as save,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import {eq} from 'drizzle-orm'
import {admin} from './auth.fixture'
import {startPostgresFixture} from './postgres.fixture'
import {randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import {chromium} from './playwright.mjs'
import {discussionFromDraft} from '../src/db/meeting-discussion-values'
import {readMeetingDecisions} from '../src/db/meeting-decisions'
import * as s from '../src/db/schema'
const dir=resolve(process.env.WEEKLY_POST_DIR!);
mkdirSync(dir,{recursive:true});
const clockFile=dir+'/'+process.argv[2]+'-clock.txt',secret=randomUUID()
process.env.CRON_SECRET=secret
const mode=process.argv[2]??'auto'
assert(['auto','mixed','manual'].includes(mode))
save(clockFile,'2026-12-27T22:00:00+08:00')
const f=await startPostgresFixture({clockFile,entry:'tests/vercel-server.fixture.mjs'}),{db,baseURL:base}=f
const browser=await chromium.launch({headless:true})
try{
 const context=await browser.newContext({viewport:{width:1440,height:960},locale:'zh-CN'})
 const req=context.request,headers={Origin:base}
 assert.equal((await req.post(base+'/api/auth/sign-in/username',{headers,data:admin})).status(),200)
 for(const [i,title]of ['STEP 1v1第一轮1','STEP 1v1第一轮2'].entries()){
 const [content]=await db.insert(s.operationsContent).values({platformNoteId:(i?'b':'a').repeat(24),operationType:'promotion_only'}).returning()
 const [version]=await db.insert(s.operationsContentVersion).values({contentId:content.id,contentName:title,versionNumber:0,workType:'new',subjectId:'step',categoryId:'temporary'}).returning()
 const pub=new Date('2026-12-23T18:00:00+08:00')
 const [schedule]=await db.insert(s.operationsContentSchedule).values({contentVersionId:version.id,isPromoted:true,promotionStatus:'testing',completionStatus:'on_time',plannedPublishAt:pub,actualPublishAt:pub}).returning()
 const [campaign]=await db.insert(s.operationsPromotionCampaign).values({scheduleId:schedule.id,startedOn:'2026-12-23',dailyReviewEnabledOn:'2026-12-23',initialStage:'testing',currentStage:'testing',currentStatus:'test_pending'}).returning()
 await db.insert(s.operationsPromotionStage).values({campaignId:campaign.id,startedOn:'2026-12-23',stageType:'testing'})
 await db.insert(s.operationsPromotionDailyMetric).values([23,24,25,26].map(day=>({campaignId:campaign.id,metricDate:'2026-12-'+day,dailyStatus:'active',actualStatusSnapshot:'testing',stageTypeSnapshot:'testing',recordKind:'regular',sourceStageStartedOn:'2026-12-23',spend:'100',platformOpenCount:10,actualOpenCount:4,platformLeadCount:3,actualLeadCount:2,reviewDecision:day===26?'test_pending':'test_continue'})))
 }
 const create=async(name:string,meetingAt:string,periodStart:string,periodEnd:string,meetingType='weekly')=>{
 const res=await req.post(base+'/api/meeting-reviews',{headers,form:{meetingType,name,meetingAt,periodStart,periodEnd}})
 const body=await res.json();assert.equal(res.status(),201,JSON.stringify(body));return body.id}
 const id=await create('2026M12W4周例会','2026-12-27T20:47','2026-12-18','2026-12-26')
 const [m]=await db.select().from(s.operationsReviewMeeting).where(eq(s.operationsReviewMeeting.id,id))
 const [v]=await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.meetingId,id))
 const material:import('../src/db/meeting-weekly-material').WeeklyMaterial=(await (await req.get(base+'/api/meeting-reviews/'+id+'/material')).json()).material
 const cards=material.promotions.sort((a,b)=>a.contentName.localeCompare(b.contentName))
 assert.equal(cards.length,2)
 const draft={...m.draftSnapshot,workflowVersion:7,candidatesConfirmed:true,materialFingerprint:material.fingerprint,promotionSelections:cards.map(c=>c.key),promotionInputs:Object.fromEntries(cards.map(c=>[c.key,{confirmed:true,clickRate:4,currentSituation:'',activeAction:'',recordedThrough:'2026-12-26',rateRange:c.dataRange}])),promotionDecisions:{[cards[0].campaignId]:'test_discarded',[cards[1].campaignId]:'test_pending'},situation:'',strategy:'',coreConclusion:'第一篇调整封面和文案后再测，第二篇继续观察。',nextAction:'修改第一篇封面和文案，安排新版本测试。',issues:[]}
 const resp=await req.patch(base+'/api/meeting-reviews/'+id,{headers,data:{action:'finalize_version_draft',stage:'pre',draftVersionId:v.id,expectedUpdatedAt:m.updatedAt.toISOString(),draft}})
 const result=await resp.json();assert.equal(resp.status(),200,JSON.stringify(result))
 const [current]=await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,v.id))
 const url=base+'/api/meeting-reviews/'+id,cron=base+'/api/cron/weekly-post'
 const run=async()=>{const res=await req.get(cron,{headers:{authorization:'Bearer '+secret}});const body=await res.json();console.log('check',res.status(),body);assert.equal(res.status(),200);return body}
 const page=await context.newPage()
 const errors:string[]=[]
 page.on('pageerror',(e:Error)=>errors.push(e.message))
 page.on('response',(r:{status():number;url():string})=>{if(r.status()>=400)console.log('http',r.status(),new URL(r.url()).pathname)})
 page.setDefaultTimeout(7000)
 const clock=async(time:string)=>{save(clockFile,time+'+08:00');await page.clock.setFixedTime(new Date(time+'+08:00'))}
 const go=async(path='meeting-review')=>{
  const res=await page.goto(base+'/business/'+path)
  assert.equal(res?.status(),200);await page.waitForLoadState('networkidle');await page.evaluate(()=>document.fonts.ready)
 }
 const shot=async(k:string)=>{
  await page.waitForTimeout(350);await page.screenshot({path:dir+'/'+k+'.png'})
  console.log(k,(await page.locator('main').innerText()).slice(0,150))
 }
 const click=async(t:string)=>page.getByText(t,{exact:true}).filter({visible:true}).first().click()
 const versions=()=>db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.meetingId,id))
 const saveDraft=async(missing:boolean)=>{
  const discussion=discussionFromDraft(structuredClone((current.snapshot as any).draft));
  discussion.nextAction=missing?'':'补充的最新版行动，按原安排执行。'
  if(missing)delete discussion.promotionDecisions[cards[1].campaignId]
  const r=await req.patch(url,{headers,data:{action:'save_version_draft',discussion,sourceVersionId:v.id,expectedUpdatedAt:result.updatedAt}})
  assert.equal(r.status(),200,await r.text())
 }
 await clock('2026-12-28T04:59:50')
 assert.equal((await req.get(cron)).status(),401)
 assert.equal((await req.post(cron,{headers})).status(),405)
 assert.equal((await run()).finalized,0)
 if(mode==='auto'){
  await saveDraft(false)
  await go();await shot('01-before')
  await go('meeting-review?meeting='+id+'&mode=edit')
  await page.locator('.weekly-report-actions').waitFor()
  await page.waitForTimeout(500)
  assert.equal((await db.select().from(s.businessEditLease)).length,1,'编辑保护')
  await clock('2026-12-28T05:00:00')
  assert.equal((await run()).finalized,0)
  await go();await page.waitForTimeout(400)
  assert.equal((await db.select().from(s.businessEditLease)).length,0)
  const results=await Promise.all([run(),run()])
  assert.equal(results[0].finalized+results[1].finalized,1)
  assert.equal((await run()).finalized,0)
  await go();await shot('02-auto')
  await page.locator('.meeting-pdf-actions a').first().waitFor()
  await click('更多 ⋯');await shot('03-menu');await page.keyboard.press('Escape')
  await go('daily-promotion-review')
  await page.locator('[data-review-container="ready"]').evaluate((el:HTMLElement)=>el.scrollLeft=el.scrollWidth)
  await shot('04-effective')
  const labels=await page.locator('[data-meeting-result]').allTextContents()
  assert.deepEqual(labels.sort(),['测试淘汰','继续待定'].sort())
  const rows=await versions(),post=rows.find(r=>r.versionNumber===1)!
  assert.equal(rows.length,2);assert.equal((post.snapshot as any).draft.nextAction,'补充的最新版行动，按原安排执行。')
  assert.equal((post.snapshot as any).postMethod,'automatic');assert.equal(post.pdfStatus,'ready')
 }else if(mode==='manual'){
  const discussion=discussionFromDraft(structuredClone((current.snapshot as any).draft))
  const r=await req.patch(url,{headers,data:{action:'finalize_version_draft',stage:'post',discussion,sourceVersionId:v.id,expectedUpdatedAt:result.updatedAt}})
  assert.equal(r.status(),200,await r.text());await clock('2026-12-28T05:01:00');assert.equal((await run()).finalized,0)
  await go();await shot('10-manual');await page.locator('.meeting-pdf-actions a').first().waitFor()
 }else{
  await saveDraft(true)
  await clock('2026-12-28T05:08:00')
  assert.equal((await run()).finalized,0)
  await go();await shot('05-missing')
  await go('daily-promotion-review');await shot('06-reminder')
  await click('去补充');await page.locator('.wk-panel').waitFor();await shot('07-details')
  await go()
  const [metric]=await db.insert(s.operationsPromotionDailyMetric).values({campaignId:cards[0].campaignId,metricDate:'2026-12-27',dailyStatus:'waiting_action',actualStatusSnapshot:'test_pending',stageTypeSnapshot:'testing',recordKind:'regular',sourceStageStartedOn:'2026-12-23',spend:'0',platformOpenCount:0,actualOpenCount:0,platformLeadCount:0,actualLeadCount:0,reviewDecision:'wait_continue'}).returning()
  assert.equal((await run()).finalized,0);assert.equal((await readMeetingDecisions(db)).length,0)
  const active=(await versions()).find(row=>row.lifecycleStatus==='draft')!
  const [head]=await db.select().from(s.operationsReviewMeeting).where(eq(s.operationsReviewMeeting.id,id))
  const invalid=await req.patch(url,{headers,data:{action:'finalize_version_draft',stage:'post',discussion:discussionFromDraft((current.snapshot as any).draft),sourceVersionId:v.id,draftVersionId:active.id,expectedUpdatedAt:head.updatedAt.toISOString()}})
  assert.equal(invalid.status(),422)
  assert.equal((await readMeetingDecisions(db)).length,0)
  await go();await click('去核对');await page.locator('.wk-compare').waitFor();await shot('08-conflict')
  for(const width of [1024,390,1440]){
   await page.setViewportSize({width,height:960})
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   if(width!==1440)await shot('conflict-'+width)
  }
  await click('重新核对日报');await page.getByText('已重新核对日报，当前填写内容已保留。').waitFor();await click('沿用日报安排');await click('填写')
  await page.locator('textarea[aria-label="下一步行动"]').fill('保留两篇日报安排，等待新版素材。')
  await click('维持当前状态');await click('保存并完成会后定稿');await shot('09-confirm')
  await click('再看看');await click('保存并完成会后定稿');await click('确认定稿')
  await page.locator('.wk-message.good').getByText('查看推广复盘').waitFor({timeout:30000})
  await go();await shot('11-repaired')
  assert.equal((await versions()).find(v=>v.versionNumber===1)?.pdfStatus,'ready')
  const [after]=await db.select().from(s.operationsPromotionDailyMetric).where(eq(s.operationsPromotionDailyMetric.id,metric.id))
  assert.deepEqual(after,metric)
  assert.equal((await run()).finalized,0)
 }
 assert.equal((await readMeetingDecisions(db)).length,2)
 assert.deepEqual((await versions()).find(row=>row.id===v.id)?.snapshot,current.snapshot)
 assert.deepEqual(errors,[])
 console.log('PASS',mode)
}catch(e){console.error(f.logs().slice(-1050));for(const p of browser.contexts().flatMap((c:{pages():any[]})=>c.pages())){await p.screenshot({path:dir+'/failed-'+mode+'.png'}).catch(()=>{})}throw e}
finally{await browser.close();await f.stop()}
