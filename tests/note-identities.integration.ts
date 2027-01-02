import { resolve as resolvePath } from 'node:path';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {eq} from 'drizzle-orm';
import {startPostgresFixture} from './postgres.fixture';
import {notePost,ids} from './note-identities.fixture';
import {seedLinkPlan} from './monthly-plan-links.fixture';
import {readVersionNotes} from '../src/db/note-identities';
import {noteIdOn} from '../src/db/note-identity-rules';
import {admin,employee} from './auth.fixture';
import * as s from '../src/db/schema';
const dir=process.env.NOTE_ID_DIR??'.tools/test-artifacts/note-identities';await mkdir(dir,{recursive:true});
const clockFile=resolvePath(dir, 'clock.txt');await writeFile(clockFile,'2026-11-11T12:00:00+08:00');
const f=await startPostgresFixture({clockFile,entry:process.env.NOTE_ID_ENTRY}),{db,baseURL}=f,checks:string[]=[];
async function login(actor:any){const r=await fetch(baseURL+'/api/auth/sign-in/username',{method:'POST',headers:{Origin:baseURL,'Content-Type':'application/json'},body:JSON.stringify(actor)});assert.equal(r.status,200);return r.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ');}
try{
 const boss=await login(admin),staff=await login(employee);
 const post=await notePost(db),contentId=post.post.content.id,versionId=post.post.version.id;
 await db.update(s.operationsContentSchedule).set({publicationUrl:null}).where(eq(s.operationsContentSchedule.id,post.post.schedule.id));
 const original=(await readVersionNotes(db,[versionId])).get(versionId)!;
 const frozen=await seedLinkPlan(db),beforeFrozen=(await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,frozen.version.id)))[0];
 const factsBefore=await db.select().from(s.operationsPromotionDailyMetric),stagesBefore=await db.select().from(s.operationsPromotionStage),scheduleBefore=(await db.select().from(s.operationsContentSchedule).where(eq(s.operationsContentSchedule.id,post.post.schedule.id)))[0];
 const endpoint='/api/operations-content/'+contentId+'/platform-note-id';
 const api=async(path:string,cookie=boss,body?:Record<string,unknown>,method=body?'POST':'GET')=>{
  const form=new FormData();for(const[k,v]of Object.entries(body??{}))form.set(k,String(v));return fetch(baseURL+path,{method,headers:{Cookie:cookie,...(body?{Origin:baseURL}:{}),Accept:'application/json'},...(body?{body:form}:{})});
 };
 assert.equal(noteIdOn(original.periods,'2026-10-31'),null);
 for(const cookie of [staff,boss])for(const scope of ['version','from_date']){
   const response=await api(endpoint,cookie,{versionId,scope,effectiveOn:'2026-10-31',platformNoteId:ids.a,expectedFingerprint:original.fingerprint,requestKey:randomUUID(),confirmed:'true'});
   assert.equal(response.status,410);assert.match((await response.json()).message,/发布链接/);
 }
 assert.deepEqual((await readVersionNotes(db,[versionId])).get(versionId),original);
 assert.deepEqual(await db.select().from(s.operationsPromotionDailyMetric),factsBefore);
 assert.deepEqual(await db.select().from(s.operationsPromotionStage),stagesBefore);
 assert.deepEqual((await db.select().from(s.operationsContentSchedule).where(eq(s.operationsContentSchedule.id,post.post.schedule.id)))[0],scheduleBefore);
 assert.deepEqual((await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,frozen.version.id)))[0],beforeFrozen);
 checks.push('两种角色都不能手填历史 ID，原数据和已定稿材料不变');
 await writeFile(dir+'/integration.json',JSON.stringify({passed:true,checks},null,2));console.log(checks.join('\n'));
}catch(error){console.error(f.logs().slice(-2500));throw error;}finally{await f.stop();}
