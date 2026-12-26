import {openReviewHistory,settleReviewHistory} from './non-promotion-history.helper';
import { resolve as resolvePath } from 'node:path';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {startFixture,admin} from './auth.fixture';
import {settleBusinessUI} from './business-confirm.helper';
import * as s from '../src/db/schema';
const folder=process.env.RESULTS_MOTION_DIR||'.tools/test-artifacts/nonpromotion-results/motion';await mkdir(folder,{recursive:true});
const clockFile=resolvePath(folder, 'clock.txt');await writeFile(clockFile,'2026-11-24T12:00:00+08:00');
const fixture=await startFixture({clockFile,entry:process.env.RESULTS_ENTRY}),{db,baseURL}=fixture;
const {chromium}=await import('./playwright.mjs'),browser=await chromium.launch({headless:true});
try{
 let number=0,continuousId='';
 for(const mode of ['standard','instant','continuous'] as const){
  const [content]=await db.insert(s.operationsContent).values({operationType:mode==='continuous'?'promotion_then_continuous':mode==='instant'?'non_promotion_instant':'non_promotion_standard',platformNoteId:(++number).toString(16).padStart(24,'0')}).returning();
  const name=mode==='standard'?'真题解析：分类节点阅读对照':mode==='instant'?'即时解析：考试重点问题回应':'持续观察：讲义内容的长期阅读表现';
  const [version]=await db.insert(s.operationsContentVersion).values({contentId:content.id,versionNumber:0,workType:'new',contentName:name,subjectId:'tmua',categoryId:'innovation'}).returning();
  const actual=new Date('2026-11-02T10:00:00+08:00'),[post]=await db.insert(s.operationsContentSchedule).values({contentVersionId:version.id,plannedPublishAt:actual,actualPublishAt:actual,isPromoted:mode==='continuous',promotionStatus:mode==='continuous'?'ended':'none',completionStatus:'on_time'}).returning();
  if(mode==='continuous'){
   continuousId=post.id;
   await db.insert(s.operationsPromotionCampaign).values({scheduleId:post.id,startedOn:'2026-11-02',initialStage:'scaling',currentStage:null,currentStatus:'ended',endedOn:'2026-11-03'});
  }
  await db.insert(s.operationsNonPromotionReviewPlan).values({contentId:content.id,anchorScheduleId:post.id,mode,day7:mode==='standard',day15:mode==='standard'});
  for(const [index,day]of (mode==='standard'?['2026-11-09','2026-11-17']:mode==='instant'?['2026-11-04']:['2026-11-04','2026-11-11','2026-11-20']).entries()){
   const custom=mode==='standard'?null:(await db.insert(s.operationsNonPromotionCustomCheckpoint).values({contentId:content.id,scheduleId:post.id,dueOn:day}).returning())[0].id;
   const type=custom?'custom:'+custom:index===0?'day_7':'day_15',count=[120,560,1620][index];
   const [metric]=await db.insert(s.operationsContentPerformanceMetric).values({scheduleId:post.id,checkpointType:type,customCheckpointId:custom,recordedThrough:day,exposureCount:10000,readCount:count,clickRate:String(count/100),threeSecondReadRate:'72.36'}).returning();
   await db.insert(s.operationsNonPromotionReview).values({scheduleId:post.id,metricId:metric.id,checkpointType:type,customCheckpointId:custom,actualPublishAtSnapshot:actual,subjectIdSnapshot:'tmua',subjectNameSnapshot:'TMUA',categoryIdSnapshot:'innovation',categoryNameSnapshot:'创新帖',contentNameSnapshot:name,clickRateSnapshot:metric.clickRate,threeSecondReadRateSnapshot:'72.36',cohortSnapshot:{},reviewedByLabel:'隔离验收'});
  }
 }
 const login=await fetch(baseURL+'/api/auth/sign-in/username',{method:'POST',headers:{Origin:baseURL,'Content-Type':'application/json'},body:JSON.stringify(admin)}),cookie=login.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ');
 const report:any[]=[];
 for(const mobile of [false,true]){
  const kind=mobile?'mobile':'desktop',context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:1000},isMobile:mobile,hasTouch:mobile,locale:'zh-CN',recordVideo:{dir:folder+'/'+kind,size:mobile?{width:390,height:844}:{width:1440,height:1000}}});
  await context.addCookies(cookie.split('; ').map(c=>({name:c.slice(0,c.indexOf('=')),value:c.slice(c.indexOf('=')+1),url:baseURL})));
  await context.addInitScript(()=>{const animate=Element.prototype.animate;(window as any).__resultMotion=[];Element.prototype.animate=function(keyframes,options){if(this.hasAttribute('data-result-track')||this.hasAttribute('data-result-line'))(window as any).__resultMotion.push({line:this.hasAttribute('data-result-line'),duration:typeof options==='object'?options.duration:options});return animate.call(this,keyframes,options);};});
  const page=await context.newPage();await page.clock.setFixedTime(new Date('2026-11-24T12:00:00+08:00'));
  await page.goto(baseURL+'/business/non-promotion-review?view=history&mode=standard&group=1');await settleBusinessUI(page);await page.locator('[data-show-comparison]').check();await page.waitForTimeout(450);
  if(!mobile){assert((await page.evaluate(()=>(window as any).__resultMotion)).some((v:any)=>v.duration===360));await page.locator('[data-category-details]>summary').click();await settleBusinessUI(page);await page.waitForTimeout(450);}
  await page.locator('[name=mode]').selectOption('instant');await page.waitForURL(/mode=instant/);await settleBusinessUI(page);await page.waitForTimeout(450);
  await page.locator('[name=mode]').selectOption('continuous');await page.waitForURL(/mode=continuous/);await settleBusinessUI(page);await page.waitForTimeout(450);
  const {details,toggle,records}=await openReviewHistory(page,continuousId,'2026-11-20');
  assert.equal(await records.count(),2);
  const chart=details.locator('[data-reading-trend]');
  assert(await chart.isVisible());
  const points=chart.locator('[data-trend-points] title');
  const expected=['2026-11-04 · 120','2026-11-11 · 560','2026-11-20 · 1,620'];
  assert.deepEqual(await points.allTextContents(),expected);
  const after=await page.evaluate(()=>(window as any).__resultMotion);
  await toggle.click();await settleReviewHistory(page,details);
  await chart.waitFor({state:'hidden',timeout:2500});
  await toggle.focus();
  const firstFrame=details.evaluate((node:HTMLDetailsElement)=>new Promise<boolean>(resolve=>{
   node.addEventListener('toggle',()=>requestAnimationFrame(()=>{
    resolve(node.open && (node.dataset.folding==='active'||node.getAnimations({subtree:true}).length>0));
   }),{once:true});
  }));
  await toggle.press('Enter');
  assert(await firstFrame,'键盘重新展开时有过渡');
  await settleReviewHistory(page,details);
  assert(await chart.isVisible());
  assert.deepEqual(await points.allTextContents(),expected);
  assert.equal((await page.evaluate(()=>(window as any).__resultMotion)).length,after.length,'再次展开不重播已呈现结果');
  await chart.evaluate((node:Element)=>node.scrollIntoView({block:'center',behavior:'instant'}));
  await page.screenshot({path:folder+'/'+kind+'-stable.png'});report.push({kind,firstVisible:true,noReplay:true,animations:after});await context.close();
 }
 await writeFile(folder+'/checks.json',JSON.stringify({passed:true,report},null,2));console.log(JSON.stringify({passed:true,folder}));
}finally{await browser.close();await fixture.stop();}
