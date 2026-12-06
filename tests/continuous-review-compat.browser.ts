import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {startPostgresFixture} from './postgres.fixture';
import {admin} from './auth.fixture';
import {seedContinuousReview} from './continuous-review.fixture';
import {settleBusinessUI} from './business-confirm.helper';
const dir=process.env.CONTINUOUS_REVIEW_DIR!;await mkdir(dir,{recursive:true});const clockFile=dir+'/clock.txt';await writeFile(clockFile,'2026-12-06T20:00:00+08:00');
const f=await startPostgresFixture({clockFile,entry:'tests/vercel-server.fixture.mjs'});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE!),browser=await chromium.launch({headless:true});
try{
 const seed=await seedContinuousReview(f.db,{recordLatest:true});const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});
 try{
  assert.equal((await context.request.post(f.baseURL+'/api/auth/sign-in/username',{headers:{Origin:f.baseURL},data:admin})).status(),200);
  const page=await context.newPage();const errors:string[]=[];page.on('pageerror',(e:Error)=>errors.push(e.message));
  await page.goto(f.baseURL+'/business/non-promotion-review?view=history&mode=continuous');await settleBusinessUI(page);
  await page.locator('[data-inspector-key="'+seed.key+'"] .review-entry-button').first().click();await settleBusinessUI(page);
  const panel=page.locator('[data-inspector-templates]');await panel.locator('[data-review-result]').waitFor();
  assert.match(await panel.locator('[data-review-result]').innerText(),/18.5 秒/);assert.equal(await panel.locator('[data-review-value=threeSecondReadRate]').count(),0);assert.match(await panel.locator('[data-review-result]').innerText(),/1,200/);
  await page.screenshot({path:dir+'/compat-reader-1440.png',fullPage:true});assert.deepEqual(errors,[]);console.log('PASS 实际Vercel兼容包读取新版四项结果，旧记录仍可查看');
 }finally{await context.close();}
}finally{await browser.close();await f.stop();}
