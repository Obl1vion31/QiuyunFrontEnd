/** 9张用户原图、连续展开与平带循环的真实浏览器验收。 */
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {dirname,resolve,extname,sep} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||new URL('../.tools/tooling/node_modules/playwright/index.mjs',import.meta.url).href);
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),batch=resolve(root,process.env.HOME_EVIDENCE_DIR||'.tools/test-artifacts/home-release/evidence'),raw=process.env.HOME_EVIDENCE_DIR?resolve(batch,'motion'):resolve(root,'.tools/test-artifacts/home-release');
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.jpg':'image/jpeg','.pdf':'application/pdf'};
const staticRoot = resolve(root, process.env.HOME_STATIC_ROOT || 'dist/client');
const server = createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let base = staticRoot;
    if (path.startsWith('/reference/')) {
      base = resolve(root, 'verified/2026-10-23_13-42_home-loop/preview');
      path = path.slice('/reference'.length);
    } else if (path === '/') {
      path = '/index.html';
    } else if (!['/_astro/', '/fonts/', '/images/home/', '/images/brand/'].some(prefix => path.startsWith(prefix))) {
      res.writeHead(404).end();
      return;
    }
    const file = resolve(base, '.' + path);
    if (!file.startsWith(base + sep)) throw Error('Invalid path');
    const data = await readFile(file);
    res.writeHead(200, {'Content-Type':types[extname(file)] || 'application/octet-stream'}).end(data);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
await mkdir(raw,{recursive:true});await mkdir(resolve(batch,'screenshots'),{recursive:true});await mkdir(resolve(batch,'motion'),{recursive:true});
const url=process.env.HOME_ORIGIN||origin+'/',browser=await chromium.launch({headless:true});
const recordOnly=process.argv.includes('--record-only');
const wideOnly=process.argv.includes('--wide-only');
const firstPaintOnly=process.argv.includes('--first-paint-only');
const results=recordOnly?JSON.parse(await readFile(resolve(batch,'checks.json'),'utf8')):{viewports:[],errors:[],motion:[],desktopOnly:true,source:'Actual built Astro/React home; approved nine-cover reference 6afffe9'};
if(recordOnly)results.motion=[];
const ready=async (page,beforeHydration)=>{page.on('pageerror',e=>results.errors.push(e.message));await page.goto(url,{waitUntil:beforeHydration?'commit':'load'});if(beforeHydration)await beforeHydration();await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));});await page.waitForFunction(()=>document.querySelector('[data-home-hero]').dataset.motionReady==='true');assert.equal(await page.locator('[data-qiuyun-mark]:visible').count(),3);assert(await page.locator('[data-qiuyun-mark]').evaluateAll(nodes=>nodes.every(n=>n.complete&&n.naturalWidth>0)),'首页及页脚品牌图形实际加载');};
const snap=page=>page.evaluate(()=>{const hero=document.querySelector('[data-home-hero]'),frame=document.querySelector('[data-home-frame]'),copy=document.querySelector('[data-home-copy]').getBoundingClientRect(),rail=document.querySelector('[data-home-rail]').getBoundingClientRect(),scene=document.querySelector('[data-home-scene]').getBoundingClientRect();return{width:innerWidth,height:innerHeight,y:scrollY,phase:+hero.dataset.phase,playback:hero.dataset.playback,progress:+hero.dataset.progress,settle:+hero.dataset.settle,stage:document.querySelector('[data-home-active-stage]').textContent,totalHeight:document.documentElement.scrollHeight,heroHeight:hero.offsetHeight,distance:hero.offsetHeight-frame.offsetHeight,lowerHeight:document.querySelector('.lower-content').offsetHeight,overflow:document.documentElement.scrollWidth-innerWidth,fontLoaded:document.fonts.check('500 15px "MiSans VF"','前端内容工作台'),copyBottom:copy.bottom,railTop:rail.top,scene:{left:scene.left,right:scene.right,width:scene.width},cards:[...document.querySelectorAll('[data-home-cover]')].map(n=>{const r=n.getBoundingClientRect();return{id:n.dataset.homeCover,opacity:+n.style.opacity,transform:n.style.transform,left:r.left,right:r.right,x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom};})};});
const scroll=(page,y,speed)=>page.evaluate(async({y,speed})=>{const from=scrollY,d=y-from,duration=Math.abs(d)/speed*1000;await new Promise(resolve=>{let start;function tick(t){start??=t;const p=Math.min(1,(t-start)/Math.max(1,duration));scrollTo(0,from+d*p);if(p<1)requestAnimationFrame(tick);else requestAnimationFrame(resolve);}requestAnimationFrame(tick);});},{y,speed});
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
async function capture(){
 for(const [width,height]of[[1440,900],[1280,800],[1024,768]]){
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1}),page=await context.newPage();await ready(page);
  const initial=await snap(page);assert.equal(initial.overflow,0);assert.equal(initial.cards.length,9);assert(initial.fontLoaded);assert.equal(initial.stage,'策划');const clear=initial.cards.filter(n=>n.opacity>.98);assert.equal(clear.length,3);assert(Math.min(...clear.map(n=>n.y))>initial.copyBottom+8);assert(Math.max(...clear.map(n=>n.bottom))<initial.railTop-12);
  await page.screenshot({path:resolve(batch,`screenshots/initial-${width}.png`)});
  const hold=await snap(page);await page.waitForTimeout(450);assert.equal((await snap(page)).phase,hold.phase);
  await page.waitForFunction(()=>{const p=+document.querySelector('[data-home-hero]').dataset.phase;return p>.43&&p<.64;});await page.screenshot({path:resolve(batch,`screenshots/advance-${width}.png`)});
  await page.waitForFunction(()=>+document.querySelector('[data-home-hero]').dataset.phase>=1&&document.querySelector('[data-home-hero]').dataset.playback==='hold');assert.equal((await snap(page)).stage,'策划');
  await page.evaluate(y=>scrollTo(0,y),initial.distance*.5);await settle(page);await page.screenshot({path:resolve(batch,`screenshots/unfold-${width}.png`)});
  await page.evaluate(y=>scrollTo(0,y),initial.distance*.83);await settle(page);const flat=await snap(page);assert.equal(flat.playback,'flat-loop');assert.equal(flat.settle,1);assert(flat.cards.every(n=>n.opacity===1));assert(flat.cards.every(n=>n.width<flat.scene.width/8-5));assert(await page.getByRole('button',{name:'暂停封面轮播',exact:true}).isVisible());
  await page.screenshot({path:resolve(batch,`screenshots/flat-${width}.png`)});const phaseBefore=await page.evaluate(()=>({phase:+document.querySelector('[data-home-hero]').dataset.phase,t:performance.now()}));await page.waitForTimeout(2100);const moving=await snap(page),phaseAfter=await page.evaluate(()=>({phase:+document.querySelector('[data-home-hero]').dataset.phase,t:performance.now()}));const measuredRate=(phaseAfter.phase-phaseBefore.phase)/(phaseAfter.t-phaseBefore.t)*1000;assert.equal(moving.y,flat.y);assert(measuredRate>.20&&measuredRate<.24,`平带横移速度异常 ${measuredRate}`);moving.measuredCardsPerSecond=measuredRate;await page.screenshot({path:resolve(batch,`screenshots/flat-later-${width}.png`)});
  await page.getByRole('button',{name:'暂停封面轮播',exact:true}).click();const paused=await snap(page);await page.waitForTimeout(450);assert.equal((await snap(page)).phase,paused.phase);await page.evaluate(y=>scrollTo(0,y),initial.distance*.4);await settle(page);const pausedUnfold=await snap(page);assert.equal(pausedUnfold.phase,paused.phase);assert(pausedUnfold.settle<1);await page.getByRole('button',{name:'播放封面轮播',exact:true}).press('Enter');
  const stageSequence=[];for(let i=0;i<6;i++){await page.evaluate(y=>scrollTo(0,y),initial.distance*(i+.4)/6);await settle(page);stageSequence.push((await snap(page)).stage);}assert.deepEqual(stageSequence,['策划','内容','视觉','发布','触点','复盘']);
  await page.evaluate(y=>scrollTo(0,y),initial.heroHeight-height*.52);await settle(page);await page.screenshot({path:resolve(batch,`screenshots/handoff-${width}.png`)});
  await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await page.waitForTimeout(120);const away=await snap(page);await page.waitForTimeout(450);assert.equal((await snap(page)).phase,away.phase,'封面离开视口后应停止动画');
  await page.evaluate(()=>scrollTo(0,0));await settle(page);assert.equal((await snap(page)).stage,'策划');
  await page.setViewportSize({width,height:initial.lowerHeight+1});await settle(page);await page.locator('.lower-content:visible').screenshot({path:resolve(batch,`screenshots/lower-${width}.png`)});await page.setViewportSize({width,height});
  await page.emulateMedia({reducedMotion:'reduce'});await page.evaluate(()=>scrollTo(0,0));await settle(page);const reduced=await snap(page);assert.equal(reduced.heroHeight,height-await page.locator('[data-home-workspace-header]').evaluate(node=>node.offsetHeight));await page.waitForTimeout(350);assert.equal((await snap(page)).phase,reduced.phase);assert(await page.locator('[data-home-controls]').isHidden());await page.screenshot({path:resolve(batch,`screenshots/reduced-${width}.png`)});
  const reference=await context.newPage();await reference.setViewportSize({width,height:height-await page.locator('[data-home-workspace-header]').evaluate(node=>node.offsetHeight)});await reference.emulateMedia({reducedMotion:'no-preference'});await reference.goto(origin+'/reference/index.html');await reference.evaluate(()=>document.fonts.ready);const refGeometry=await reference.evaluate(()=>({heroHeight:document.querySelector('.hero').offsetHeight,lowerHeight:document.querySelector('.lower-content').offsetHeight,workflowHeight:document.querySelector('.workflow').offsetHeight,systemsHeight:document.querySelector('.systems').offsetHeight}));const actualGeometry=await page.evaluate(()=>({workflowHeight:document.querySelector('.workflow').offsetHeight,systemsHeight:document.querySelector('.systems').offsetHeight}));assert.equal(initial.heroHeight,refGeometry.heroHeight);assert(actualGeometry.workflowHeight>0&&actualGeometry.systemsHeight>0,'正文按内容自然增高');const typeGeometry=p=>p.evaluate(()=>[...document.querySelectorAll('.section-heading h2')].filter(n=>n.getClientRects().length).map(n=>({fontSize:getComputedStyle(n).fontSize,lineHeight:getComputedStyle(n).lineHeight,height:n.getBoundingClientRect().height,width:n.getBoundingClientRect().width})));const actualType=await typeGeometry(page),referenceType=await typeGeometry(reference);assert(actualType.every(n=>parseFloat(n.fontSize)>=22&&n.width>0&&n.height>0),'正文标题清晰可见');results.viewports.push({initial,flat,moving,stageSequence,pausedUnfold,reduced,refGeometry,actualGeometry,actualType,referenceType});await context.close();
 }
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();await page.route('**/images/home/tmua-4.png',route=>route.abort());await ready(page);assert.equal(await page.locator('[data-home-cover="3"]').getAttribute('data-image-failed'),'true');await page.screenshot({path:resolve(batch,'screenshots/image-failed-1440.png')});await context.close();
}
async function captureWide(){
 const viewports = [
  {width:1920,height:800,contentMin:1340,contentMax:1460},
  {width:2560,height:1270,contentMin:1580,contentMax:1700},
  {width:3440,height:1440,contentMin:1660,contentMax:1760},
 ];
 const cardsSelector='[data-home-cover]';
 const renderedGeometry=page=>page.evaluate(()=>{
  const rect=selector=>document.querySelector(selector).getBoundingClientRect();
  const masthead=rect('[data-home-frame] header');
  const workflowTitle=document.querySelector('#workflow-title');
  const titleHeight=workflowTitle.getBoundingClientRect().height;
  return {
   masthead:{left:masthead.left,right:masthead.right,width:masthead.width},
   aligned:['[data-home-copy]','[data-home-rail]','.workflow__inner','.systems__inner','footer .shell'].map(selector=>{
    const r=rect(selector);
    return {selector,left:r.left,right:r.right};
   }),
   workflowTop:rect('.workflow').top,
   controlsTop:rect('[data-home-toggle]').top,
   titleLines:titleHeight/parseFloat(getComputedStyle(workflowTitle).lineHeight),
  };
 });
 const checkClearances=(state,geometry,mode)=>{
  const visible=state.cards.filter(card=>card.opacity>.15&&card.right>state.scene.left&&card.left<state.scene.right);
  const above=Math.min(...visible.map(card=>card.y))-state.copyBottom;
  const below=Math.min(state.railTop,geometry.controlsTop)-Math.max(...visible.map(card=>card.bottom));
  assert(visible.length>=3,`${state.width}px ${mode} 主封面可见`);
  assert(above>=16&&below>=16,`${state.width}px ${mode} 文案、封面及控制区净距 ${above.toFixed(1)}px / ${below.toFixed(1)}px`);
  return {above,below};
 };
 results.wide=[];
 for(const {width,height,contentMin,contentMax}of viewports){
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1});
  try{
   const page=await context.newPage();
   let allowHydration;
   const hydrationGate=new Promise(resolve=>{allowHydration=resolve;});
   await page.route(/\/_astro\/[^/]+\.js(?:\?.*)?$/,async route=>{await hydrationGate;await route.continue();});
   let serverPaint;
   await ready(page,async()=>{
    try{
     await page.locator('footer').waitFor({state:'attached'});
     await page.evaluate(async()=>{await document.fonts.ready;});
     serverPaint=await snap(page);
     assert.equal(await page.locator('[data-home-hero]').getAttribute('data-motion-ready'),null,'记录脚本接管前的原始布局');
    }finally{allowHydration();}
   });
   const initial=await snap(page),geometry=await renderedGeometry(page);
   assert.equal(initial.overflow,0);
   assert(initial.fontLoaded);
   assert.equal(initial.stage,'策划');
   assert(initial.distance>=420&&initial.distance<=620,'宽屏六阶段滚动距离有上下限');
   assert(geometry.masthead.width>=contentMin&&geometry.masthead.width<=contentMax,`${width}px 正文宽度 ${geometry.masthead.width}`);
   for(const edge of geometry.aligned){
    assert(Math.abs(edge.left-geometry.masthead.left)<=1&&Math.abs(edge.right-geometry.masthead.right)<=1,`${width}px ${edge.selector} 与导航外边界对齐`);
   }
   assert(initial.scene.width>geometry.masthead.width+72&&initial.scene.width<=1920,`${width}px 封面带宽 ${initial.scene.width}px，正文宽 ${geometry.masthead.width}px`);
   assert(Math.abs((initial.scene.left+initial.scene.right)-(geometry.masthead.left+geometry.masthead.right))<=2,'封面带与正文共用中轴');
   assert(geometry.titleLines>=1.9&&geometry.titleLines<=2.1,`${width}px 工作流标题为两行`);
   assert.equal(initial.cards.length,9);
   assert.deepEqual(initial.cards.map(card=>card.id),serverPaint.cards.map(card=>card.id));
   for(const card of initial.cards.filter(card=>card.opacity>.98)){
    const original=serverPaint.cards.find(old=>old.id===card.id);
    assert(Math.abs(card.x-original.x)<=2&&Math.abs(card.y-original.y)<=2,`${width}px 封面 ${card.id} 接管时位置连续`);
   }
   const toggle=await page.getByRole('button',{name:'暂停封面轮播',exact:true}).boundingBox();
   assert(toggle&&toggle.y>=0&&toggle.y+toggle.height<=height,'暂停轮播可见且位于首屏内');
   const arcClearances=checkClearances(initial,geometry,'arc');
   const play=page.getByRole('button',{name:'播放封面轮播',exact:true});
   await page.getByRole('button',{name:'暂停封面轮播',exact:true}).click();
   await settle(page);
   const paused=await snap(page);
   assert.equal(paused.playback,'paused');
   await settle(page);
   assert.equal((await snap(page)).phase,paused.phase);
   await play.press('Enter');
   const coverNodes=await page.locator(cardsSelector).elementHandles();
   await page.screenshot({path:resolve(batch,`screenshots/wide-initial-${width}x${height}.png`)});
   await page.evaluate(y=>scrollTo(0,y),initial.distance*.5);
   await settle(page);
   const unfolding=await snap(page);
   assert(unfolding.settle>0&&unfolding.settle<1,'浅弧随页面滚动展开');
   await page.screenshot({path:resolve(batch,`screenshots/wide-unfold-${width}x${height}.png`)});
   await page.evaluate(y=>scrollTo(0,y),initial.distance*.83);
   await settle(page);
   const flat=await snap(page),flatGeometry=await renderedGeometry(page);
   assert.equal(flat.playback,'flat-loop');
   assert.equal(flat.settle,1);
   assert(flat.cards.every(card=>card.width<flat.scene.width/8-5),'平带封面之间仍有间距');
   assert(flat.scene.width*9/8>=flat.scene.width+Math.max(...flat.cards.map(card=>card.width)),'九图循环在场景外换位');
   assert(await page.locator(cardsSelector).evaluateAll((nodes,originals)=>nodes.length===9&&nodes.every((node,i)=>node===originals[i]),coverNodes),'浅弧展开沿用同一批封面节点');
   const flatClearances=checkClearances(flat,flatGeometry,'flat');
   await page.screenshot({path:resolve(batch,`screenshots/wide-flat-${width}x${height}.png`)});
   await page.evaluate(y=>scrollTo(0,y),initial.heroHeight-height*.52);
   await settle(page);
   const handoff=await renderedGeometry(page);
   assert(handoff.workflowTop>0&&handoff.workflowTop<height,'深色首屏与浅色工作流自然衔接');
   assert.equal((await snap(page)).stage,'复盘');
   await page.screenshot({path:resolve(batch,`screenshots/wide-handoff-${width}x${height}.png`)});
   await page.locator('.lower-content:visible').screenshot({path:resolve(batch,`screenshots/wide-lower-${width}.png`)});
   await page.emulateMedia({reducedMotion:'reduce'});
   await page.evaluate(()=>scrollTo(0,0));
   await settle(page);
   const reduced=await snap(page);
   assert.equal(reduced.distance,0,'减少动态模式取消附加滚动行程');
   assert.equal(reduced.playback,'reduced');
   assert(await page.locator('[data-home-controls]').isHidden());
   assert.equal(reduced.overflow,0);
   results.wide.push({width,height,geometry,serverPaint,initial,flat,arcClearances,flatClearances,reduced});
  }finally{await context.close();}
 }
}

async function record(){
 const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,recordVideo:{dir:raw,size:{width:1440,height:900}}}),page=await context.newPage();await ready(page);
 await page.evaluate(()=>{window.__frames=[];window.__sampling=true;let previous;function sample(t){if(!window.__sampling)return;const h=document.querySelector('[data-home-hero]');window.__frames.push({t,dt:previous?t-previous:0,y:scrollY,phase:+h.dataset.phase,settle:+h.dataset.settle,playback:h.dataset.playback,stage:document.querySelector('[data-home-active-stage]').textContent});previous=t;requestAnimationFrame(sample);}requestAnimationFrame(sample);});
 await page.waitForTimeout(8200);const initial=await snap(page);await scroll(page,initial.distance*.83,280);
 const flatStart=await page.evaluate(()=>performance.now());await page.waitForTimeout(8000);const flatEnd=await page.evaluate(()=>performance.now());await scroll(page,initial.totalHeight-900,350);await page.waitForTimeout(700);await scroll(page,0,900);await page.waitForTimeout(3900);
 const frames=await page.evaluate(()=>{window.__sampling=false;return window.__frames;});await writeFile(resolve(raw,'recorded-frames.json'),JSON.stringify(frames));await context.close();const video=await page.video().path(),deltas=frames.map(n=>n.dt).filter(n=>n>0).sort((a,b)=>a-b);
 results.motion.push({video,frames:frames.length,p95FrameMs:deltas[Math.floor(deltas.length*.95)],flatHoldMs:flatEnd-flatStart,flatRecordingStartMs:flatStart-frames[0].t,flatRecordingEndMs:flatEnd-frames[0].t});await writeFile(resolve(batch,'motion/keyframes.json'),JSON.stringify(frames.filter((_,i)=>i%30===0),null,2));console.log('VIDEO='+video);
}
async function loop(){
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();await ready(page);const initial=await snap(page);await page.evaluate(y=>scrollTo(0,y),initial.distance*.83);await settle(page);
 await page.evaluate(()=>{window.__loop={wraps:[],unsafe:[],frames:0,phaseStart:+document.querySelector('[data-home-hero]').dataset.phase};let previous;window.__loopSampling=true;function tick(){if(!window.__loopSampling)return;const scene=document.querySelector('[data-home-scene]').getBoundingClientRect(),next=[...document.querySelectorAll('[data-home-cover]')].map(n=>{const r=n.getBoundingClientRect();return{id:n.dataset.homeCover,x:r.x,left:r.left,right:r.right,opacity:+n.style.opacity};});if(previous)next.forEach((n,i)=>{const old=previous[i];if(Math.abs(n.x-old.x)>scene.width/2){const hidden=c=>c.opacity<.001||c.right<=scene.left||c.left>=scene.right;window.__loop.wraps.push(n.id);if(!hidden(old)||!hidden(n))window.__loop.unsafe.push({old,next:n,scene:{left:scene.left,right:scene.right}});}});previous=next;window.__loop.frames++;requestAnimationFrame(tick);}requestAnimationFrame(tick);});
 await page.waitForFunction(()=>+document.querySelector('[data-home-hero]').dataset.phase-window.__loop.phaseStart>=9.02,null,{timeout:55000});
 const loop=await page.evaluate(()=>{window.__loopSampling=false;return window.__loop;});assert.deepEqual(loop.unsafe,[]);assert.equal(new Set(loop.wraps).size,9);results.flatLoop={allNineWrapped:true,unsafeVisibleWraps:0,frames:loop.frames,phaseAdvance:+(await snap(page)).phase-loop.phaseStart};await context.close();
}
async function tilt(){
 results.tilt=[];
 for(const width of [1920,1440,1024]){
  const context=await browser.newContext({viewport:{width,height:900},...(width===1440?{recordVideo:{dir:resolve(batch,'motion/tilt'),size:{width,height:900}}}:{})}),page=await context.newPage();await ready(page);
  await page.getByRole('button',{name:'暂停封面轮播',exact:true}).click();
  const initial=await snap(page),card=page.locator('[data-home-cover="3"]'),face=card.locator('[data-home-cover-face]');
  const projection=async(x,y)=>face.evaluate((node,{x,y})=>{const m=new DOMMatrix(getComputedStyle(node).transform);return{z:m.transformPoint({x:(x-.5)*node.offsetWidth,y:(y-.5)*node.offsetHeight}).z,opposite:m.transformPoint({x:(.5-x)*node.offsetWidth,y:(.5-y)*node.offsetHeight}).z};},{x,y});
  const aim=async(x,y)=>{const r=await card.boundingBox();await page.mouse.move(r.x+r.width*x,r.y+r.height*y);await page.waitForTimeout(380);const result=await projection(x,y);assert(result.z<-2&&result.opposite>2,'光标所在角向内退 '+JSON.stringify({x,y,result}));};
  for(const [mode,progress]of [['arc',0],['unfold',.5],['flat',.83]]){
   await page.mouse.move(2,2);await page.evaluate(y=>scrollTo(0,y),initial.distance*progress);await settle(page);
   for(const [corner,x,y]of [['top-right',.8,.2],['top-left',.2,.2],['bottom-left',.2,.8],['bottom-right',.8,.8]]){await aim(x,y);await page.screenshot({path:resolve(batch,`screenshots/tilt-${mode}-${corner}-${width}.png`)});}
   const r=await card.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.waitForTimeout(500);const center=await projection(.8,.2);assert(Math.abs(center.z)<.15,'中心恢复平面');
   await aim(.8,.2);
   await page.evaluate(()=>{window.__tiltReturn=[];const start=performance.now();function frame(t){const n=document.querySelector('[data-home-cover="3"] [data-home-cover-face]');window.__tiltReturn.push({t:t-start,z:new DOMMatrix(getComputedStyle(n).transform).m13});if(t-start<650)requestAnimationFrame(frame);}requestAnimationFrame(frame);});
   await page.mouse.move(2,2);await page.waitForTimeout(720);const samples=await page.evaluate(()=>window.__tiltReturn);assert(samples.some(n=>n.z>0),'阻尼回正含轻微回弹');assert(Math.abs(samples.at(-1).z)<.001,'移出后收敛');assert.equal(await face.evaluate(n=>n.style.transform),'');
   assert.equal((await snap(page)).phase,initial.phase,'暂停只冻结横向播放，指针动画仍可运行');results.tilt.push({width,mode,corners:true,center:true,returnSamples:samples});
  }
  await aim(.8,.2);const next=page.locator('[data-home-cover="4"]'),nextBounds=await next.boundingBox();await page.mouse.move(nextBounds.x+nextBounds.width*.8,nextBounds.y+nextBounds.height*.2);await page.waitForTimeout(650);assert.equal(await face.evaluate(n=>n.style.transform),'');assert.notEqual(await next.locator('[data-home-cover-face]').evaluate(n=>n.style.transform),'','快速跨图反馈属于新封面');
  await page.getByRole('button',{name:'播放封面轮播',exact:true}).click();const r=await card.boundingBox(),point={x:r.x+r.width*.8,y:r.y+r.height*.2};await page.mouse.move(point.x,point.y);
  await page.evaluate(point=>{window.__hoveredCovers=[];const start=performance.now();function sample(t){const n=document.elementFromPoint(point.x,point.y)?.closest('[data-home-cover]');if(n)window.__hoveredCovers.push({id:n.dataset.homeCover,transform:n.querySelector('[data-home-cover-face]').style.transform});if(t-start<5800)requestAnimationFrame(sample);}requestAnimationFrame(sample);},point);
  await page.waitForTimeout(6000);const hovered=await page.evaluate(()=>window.__hoveredCovers);assert(new Set(hovered.map(n=>n.id)).size>=2,'平带经过静止光标时自动跟随当前封面');assert(hovered.filter(n=>n.transform).length>20);
  await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await page.waitForTimeout(100);assert(await page.locator('[data-home-cover-face]').evaluateAll(nodes=>nodes.every(n=>!n.style.transform)),'离场清空倾斜');
  await page.evaluate(()=>scrollTo(0,0));await settle(page);await page.emulateMedia({reducedMotion:'reduce'});await page.mouse.move(width/2,630);await page.waitForTimeout(150);assert(await page.locator('[data-home-cover-face]').evaluateAll(nodes=>nodes.every(n=>!n.style.transform)),'减少动态效果关闭倾斜');await context.close();
 }
 for(const width of [390,320]){
  const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true}),page=await context.newPage();await ready(page);assert.equal(await page.evaluate(()=>matchMedia('(hover:hover) and (pointer:fine)').matches),false);
  await page.touchscreen.tap(width/2,590);await page.evaluate(()=>scrollTo(0,600));await settle(page);assert(await page.locator('[data-home-cover-face]').evaluateAll(nodes=>nodes.every(n=>!n.style.transform)));assert.equal(await page.locator('[data-home-interactive=true]').count(),0);await page.screenshot({path:resolve(batch,`screenshots/touch-${width}.png`)});results.tilt.push({width,coarsePointerStatic:true});await context.close();
 }
}


async function homeFirstPaint() {
  results.firstPaint = [];
  const open = workspace => new URL('#' + workspace, url).href;

  async function inspect(page, cdp, name, workspace, releaseFonts = () => {}) {
    const selectors = [
      '.home-workspace-brand > span',
      ...['content', 'sales', 'delivery'].map(role => '[data-workspace-tab="' + role + '"]'),
      '#' + workspace + ' [data-workspace-scramble="wordmark"]',
      '#' + workspace + ' h1 span:first-child',
      '#' + workspace + ' h1 span:last-child',
    ];
    const read = async () => {
      const {root} = await cdp.send('DOM.getDocument');
      const fonts = await Promise.all(selectors.map(async selector => {
        const {nodeId} = await cdp.send('DOM.querySelector', {nodeId:root.nodeId, selector});
        const {fonts} = await cdp.send('CSS.getPlatformFontsForNode', {nodeId});
        return {selector, fonts};
      }));
      const positions = await page.evaluate(selectors => selectors.map(selector => {
        const node = document.querySelector(selector);
        const range = document.createRange();
        range.selectNodeContents(node);
        return [...range.getClientRects()].map(({x,y,width,height}) => [x,y,width,height]);
      }), selectors);
      return {fonts, positions};
    };

    let early;
    try {
      await page.waitForFunction(role => document.documentElement.dataset.homeWorkspace === role &&
        !document.querySelector('.home-cover-scramble') &&
        performance.getEntriesByName('first-contentful-paint').length > 0 &&
        document.querySelector('#' + role + ' h1')?.getBoundingClientRect().height > 0, workspace);
      early = await read();
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor),
        'rgb(11, 27, 43)', name + ' 首屏底色使用封面深色');
      // Playwright's screenshot helper waits for fonts; capture the current rendered frame instead.
      const {data} = await cdp.send('Page.captureScreenshot');
      await writeFile(resolve(batch, 'screenshots', name + '-early.png'), Buffer.from(data, 'base64'));
    } finally {
      releaseFonts();
    }

    for (const {selector, fonts} of early.fonts) {
      assert(fonts.length && fonts.every(font => font.isCustomFont && font.familyName === 'MiSans VF'),
        name + ' 首个可见画面 ' + selector + ' 应使用 MiSans：' + JSON.stringify(fonts));
    }
    await page.evaluate(() => document.fonts.ready);
    const settled = await read();
    assert.deepEqual(settled.fonts, early.fonts, name + ' 字体加载完成前后使用相同字形');
    assert.deepEqual(settled.positions, early.positions, name + ' 字体加载完成前后文字位置一致');
    results.firstPaint.push({name, workspace, ...early});
  }

  for (const width of [1440, 390]) {
    for (const slow of [false, true]) {
      const context = await browser.newContext({
        viewport:{width, height:width === 390 ? 844 : 900},
        ...(width === 390 ? {isMobile:true, hasTouch:true} : {}),
      });
      try {
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send('DOM.enable');
        await cdp.send('CSS.enable');
        if (slow) {
          const workspace = width === 390 ? 'delivery' : 'sales';
          let releaseFonts;
          // Keep independent font requests pending until the first visible frame is captured.
          const fontGate = new Promise(resolve => { releaseFonts = resolve; });
          await page.route('**/fonts/misans-5.0.0/*.woff2', async route => {
            await fontGate;
            await route.continue();
          });
          let fontRequested;
          let releaseBootstrap;
          const requested = new Promise(resolve => { fontRequested = resolve; });
          const bootstrapGate = new Promise(resolve => { releaseBootstrap = resolve; });
          await page.route('**/fonts/business.js', async route => {
            fontRequested();
            await bootstrapGate;
            await route.continue();
          });
          try {
            await page.goto(open(workspace), {waitUntil:'commit'});
            await page.waitForFunction(() =>
              getComputedStyle(document.documentElement).backgroundColor === 'rgb(11, 27, 43)' &&
              !document.querySelector('[data-home-hero]'), null, {polling:50, timeout:5000});
            await requested;
            const {data} = await cdp.send('Page.captureScreenshot');
            await writeFile(resolve(batch, 'screenshots', 'font-wait-' + width + '.png'), Buffer.from(data, 'base64'));
            releaseBootstrap();
            await inspect(page, cdp, 'font-slow-' + width, workspace, releaseFonts);
          } finally {
            releaseBootstrap();
            releaseFonts();
          }
        } else {
          await page.goto(open('content'), {waitUntil:'commit'});
          await inspect(page, cdp, 'font-cold-' + width, 'content');
          await Promise.all([
            page.waitForEvent('framenavigated', {predicate:frame => frame === page.mainFrame()}),
            cdp.send('Page.reload', {ignoreCache:true}),
          ]);
          await inspect(page, cdp, 'font-hard-reload-' + width, 'content');
          await page.locator('[data-workspace-tab="sales"]').click();
          await inspect(page, cdp, 'font-warm-nav-' + width, 'sales');
          await page.goBack();
          await inspect(page, cdp, 'font-warm-return-' + width, 'content');
        }
      } finally {
        await context.close();
      }
    }
  }
}

async function workspaceHandoffs() {
 const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
 try{
  const page=await context.newPage();
  await ready(page);
  for(const [workspace,action,next] of [
   ['content','咨询交给销售工作台','sales'],
   ['sales','报名后交给中端工作台','delivery'],
   ['delivery','把反馈带回前端内容工作台','content'],
  ]){
   const panel=page.locator('[data-workspace-page="'+workspace+'"]');
   const bounds=await panel.evaluate(node=>{
    const edges=selector=>{const rect=node.querySelector(selector).getBoundingClientRect();return [rect.left,rect.right];};
    return {workflow:edges('.workflow__body'),systems:edges('.systems__list')};
   });
   assert.deepEqual(bounds.workflow,bounds.systems,'工作流与系统入口左右对齐');
   await panel.getByRole('link',{name:action,exact:true}).press('Enter');
   await page.waitForFunction(id=>document.documentElement.dataset.homeWorkspace===id,next);
   assert.equal(await page.locator('h1:visible').count(),1);
  }
  await page.goBack();
  await page.waitForFunction(()=>document.documentElement.dataset.homeWorkspace==='delivery');
  await page.reload();
  assert.equal(await page.locator('[data-workspace-page="delivery"] .entry-status').innerText(),'筹备中');
 }finally{await context.close();}
}

try {
  if (firstPaintOnly || (!recordOnly && !wideOnly)) await homeFirstPaint();
  if (!firstPaintOnly) {
    if (!recordOnly) await workspaceHandoffs();
    if (wideOnly) await captureWide();
    else {
      if (!recordOnly) {
        await Promise.all([capture(),loop()]);
        await captureWide();
        await tilt();
      }
      await record();
    }
  }
  assert.deepEqual(results.errors, []);
  if (firstPaintOnly) {
    await writeFile(resolve(batch, 'first-paint.json'), JSON.stringify(results.firstPaint, null, 2));
    console.log('通过：首页首帧使用 MiSans，覆盖冷启动、硬刷新、站内切换、返回和慢字体。');
  } else {
    await writeFile(resolve(batch, 'checks.json'), JSON.stringify(results, null, 2));
    console.log(wideOnly
      ? '通过：三档宽屏的首帧、展开、平带、浅色区衔接与减少动态。'
      : recordOnly
        ? '最终录屏已独立采集。'
        : '通过：桌面与触屏、四角下凹及阻尼回弹、静止光标跟随、9图完整平带循环、六阶段、暂停/键盘、离场停止、减少动态与缺图。');
  }
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
