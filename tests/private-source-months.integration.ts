import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {eq,sql} from 'drizzle-orm';
import {startPostgresFixture} from './postgres.fixture';
import {admin,employee} from './auth.fixture';
import {seedPrivateSources,seedFrozenPrivateMeeting} from './private-sources.fixture';
import {upgradePrivateSources,emptyMonthlySourceData,sourceKey} from '../src/db/monthly-private-sources';
import * as s from '../src/db/schema';

const fixture=await startPostgresFixture({entry:'tests/vercel-server.fixture.mjs'}),{db,baseURL}=fixture;
const checks:string[]=[];
let cookie='';
async function login(actor:typeof admin|typeof employee){
 const response=await fetch(baseURL+'/api/auth/sign-in/username',{method:'POST',headers:{Origin:baseURL,'Content-Type':'application/json'},body:JSON.stringify(actor)});
 assert.equal(response.status,200);return response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
}
async function api(path:string,body?:unknown,status=200,auth=cookie){
 const response=await fetch(baseURL+path,{method:body===undefined?'GET':'PATCH',headers:{Origin:baseURL,Cookie:auth,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const result=await response.json();assert.equal(response.status,status,JSON.stringify({path,result}));return result;
}
function pass(name:string){checks.push(name);console.log('PASS '+name);}
try{
 await seedPrivateSources(db);cookie=await login(admin);const staff=await login(employee);
 const frozen=await seedFrozenPrivateMeeting(db,'2026-10','隔离归档：来源月份调整前');const snapshot=structuredClone(frozen.snapshot);
 const guard49=(await readFile(new URL('../drizzle/0049_monthly_private_source_guard.sql',import.meta.url),'utf8')).split('--> statement-breakpoint')[0];
 const guard60=await readFile(new URL('../drizzle/0060_monthly_private_source_months.sql',import.meta.url),'utf8');
 const oldRows=await db.select().from(s.operationsMonthlyPrivate);
 await db.execute(sql.raw(guard49));await db.execute(sql.raw(guard60));
 assert.deepEqual((await db.select().from(s.operationsMonthlyPrivate)).map(row=>row.data),oldRows.map(row=>row.data));
 pass('保护函数升级不改任何现有人数');
 for(const month of ['2026-09','2026-10']){
  const [record]=await db.select().from(s.operationsMonthlyPrivate).where(eq(s.operationsMonthlyPrivate.month,month));
  const draft=upgradePrivateSources(record.data);
  await api('/api/monthly-private-data',{month,expectedRevision:record.revision,data:draft});
 }
 pass('旧人数按记录月保留，无需核对即可升级');
 const references=await api('/api/monthly-private-data?month=2026-11&sourceMonth=2026-10',undefined,200,staff);
 assert.equal(references.sourceMonth,'2026-10');assert.equal(references.rows.find((r:any)=>r.subjectId==='tmua'&&r.demand==='course').consulted,3);
 assert.deepEqual((await api('/api/monthly-private-data?month=2026-11&sourceMonth=2025-01')).rows,[]);
 await api('/api/monthly-private-data?month=2026-11&sourceMonth=2026-11',undefined,422);
 const anonymous=await fetch(baseURL+'/api/monthly-private-data?month=2026-11&sourceMonth=2026-10');assert.equal(anonymous.status,401);
 pass('参考量只读且按所选来源月份读取，缺记录不补0，角色和匿名边界正确');
 const work=await api('/api/monthly-operations?month=2026-11');const data=upgradePrivateSources(work.privateData.sourceData!);
 data.promotion=[{subjectId:'tmua',demand:'course',added:10,consulted:4,converted:2}];data.unassigned=[];
 data.followups=[
  {id:crypto.randomUUID(),sourceMonth:'2026-10',subjectId:'tmua',demand:'course',consulted:3,converted:1},
  {id:crypto.randomUUID(),sourceMonth:'2026-09',subjectId:'tmua',demand:'course',consulted:1,converted:0},
 ];
 data.nonPromotion=[
  {id:crypto.randomUUID(),subjectId:'interview',source:'老客续费',kind:'renewal',added:null,consulted:8,converted:3},
  {id:crypto.randomUUID(),subjectId:'tmua',source:'老生转介绍',kind:'referral',added:2,consulted:1,converted:1},
 ];
 let revision=work.privateData.revision;
 await api('/api/monthly-private-data',{month:'2026-11',expectedRevision:revision,data},200,staff);revision++;
 const saved=await api('/api/monthly-operations?month=2026-11');
 assert.equal(saved.privateData.sourceData.schemaVersion,3);assert.equal(saved.privateData.sourceData.followups.length,2);
 assert.deepEqual(saved.privateData.totalCosts,{added:40,consulted:100,converted:200});
 assert.deepEqual(saved.privateData.data.total,{added:10,consulted:4,converted:2});
 assert.equal(saved.privateData.followupReferences.find((r:any)=>r.sourceMonth==='2026-10'&&r.subjectId==='tmua'&&r.demand==='course').consulted,3);
 assert(!('total' in saved.privateData.sourceData));assert(!('rows' in saved.privateData.sourceData));
 pass('同类9月与10月分别保存，后续与非推广不进入本月400元的成本分母');
 const invalid=structuredClone(data);invalid.followups[1].sourceMonth='2026-10';
 await api('/api/monthly-private-data',{month:'2026-11',expectedRevision:revision,data:invalid},422);
 const wrongMonth=structuredClone(data);wrongMonth.followups[0].sourceMonth='2026-12';
 await api('/api/monthly-private-data',{month:'2026-11',expectedRevision:revision,data:wrongMonth},422);
 const extra=structuredClone(data);Object.assign(extra.followups[0],{added:0});
 await api('/api/monthly-private-data',{month:'2026-11',expectedRevision:revision,data:extra},422);
 const renewal=structuredClone(data);renewal.nonPromotion[0].added=0;
 await api('/api/monthly-private-data',{month:'2026-11',expectedRevision:revision,data:renewal},422);
 const aggregate=structuredClone(data);aggregate.promotion[0].demand='total';await api('/api/monthly-private-data',{month:'2026-11',expectedRevision:revision,data:aggregate},422);
 pass('拒绝重复来源、当前或未来来源月、往月私域字段及续费私域人数');
 const requests=await Promise.all([1,2].map(async index=>{
  const response=await fetch(baseURL+'/api/monthly-private-data',{method:'PATCH',headers:{Origin:baseURL,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify({month:'2026-11',expectedRevision:revision,data:{...data,note:'并发核对 '+index}})});return response.status;
 }));
 assert.deepEqual(requests.sort(),[200,409]);revision++;
 pass('真实并发只有一份保存成功，另一份明确提示更新冲突');
 const legacy={schemaVersion:2,promotion:data.promotion,nonPromotion:[],note:'不能覆盖'};
 await api('/api/monthly-private-data',{month:'2026-11',expectedRevision:revision,data:legacy},409);
 await assert.rejects(db.update(s.operationsMonthlyPrivate).set({data:legacy as any}).where(eq(s.operationsMonthlyPrivate.month,'2026-11')));
 pass('旧客户端和直接数据库写入均不能降级覆盖来源月份');
 const zero=emptyMonthlySourceData();zero.promotion=[{subjectId:'tmua',demand:'course',added:0,consulted:0,converted:0}];
 zero.followups=[{id:crypto.randomUUID(),sourceMonth:'2026-09',subjectId:'tmua',demand:'course',consulted:0,converted:0}];
 await api('/api/monthly-private-data',{month:'2026-12',expectedRevision:-1,data:zero});
 const reopened=await api('/api/monthly-operations?month=2026-12');
 assert.equal(reopened.privateData.sourceData.followups[0].consulted,0);
 assert.deepEqual(reopened.privateData.totalCosts,{added:null,consulted:null,converted:null});
 const [frozenAfter]=await db.select().from(s.operationsReviewMeetingVersion).where(eq(s.operationsReviewMeetingVersion.id,frozen.version.id));
 assert.deepEqual(frozenAfter.snapshot,snapshot);
 pass('真实0保留，零人数成本未知，已归档月会快照不改写');
 const renewalOnly=emptyMonthlySourceData();renewalOnly.nonPromotion=[{id:crypto.randomUUID(),subjectId:'tmua',source:'老客续费',kind:'renewal',added:null,consulted:2,converted:1}];
 await api('/api/monthly-private-data',{month:'2026-05',expectedRevision:-1,data:renewalOnly});const only=await api('/api/monthly-operations?month=2026-05');assert.equal(only.privateData.status,'complete');assert.deepEqual(only.privateData.data.total,{added:null,consulted:null,converted:null});
 const crossYear=emptyMonthlySourceData();crossYear.followups=[{id:crypto.randomUUID(),sourceMonth:'2026-12',subjectId:'tmua',demand:'course',consulted:1,converted:0}];await api('/api/monthly-private-data',{month:'2027-01',expectedRevision:-1,data:crossYear});assert.equal((await api('/api/monthly-operations?month=2027-01')).privateData.sourceData.followups[0].sourceMonth,'2026-12');
 pass('只录续费不要求私域增加、无推广不补0、跨年来源分别保存');
 const compatible={...emptyMonthlySourceData(),promotion:[{subjectId:'interview',demand:'course',added:8,consulted:null,converted:null}],unassigned:[{subjectId:'interview',demand:'course',consulted:8,converted:2}]};
 await db.insert(s.operationsMonthlyPrivate).values({month:'2026-04',data:compatible,updatedBy:'test_admin'});
 const beforeRead=(await db.select().from(s.operationsMonthlyPrivate).where(eq(s.operationsMonthlyPrivate.month,'2026-04')))[0];
 const read=await api('/api/monthly-operations?month=2026-04');assert.deepEqual(read.privateData.sourceData.promotion[0],{subjectId:'interview',demand:'course',added:8,consulted:8,converted:2});assert.deepEqual(read.privateData.sourceData.unassigned,[]);assert.deepEqual((await db.select().from(s.operationsMonthlyPrivate).where(eq(s.operationsMonthlyPrivate.month,'2026-04')))[0],beforeRead);
 const restored=upgradePrivateSources(read.privateData.sourceData);restored.promotion[0].consulted=9;await api('/api/monthly-private-data',{month:'2026-04',expectedRevision:read.privateData.revision,data:restored});assert.equal((await api('/api/monthly-operations?month=2026-04')).privateData.sourceData.promotion[0].consulted,9);
 const stalePending=structuredClone(restored);stalePending.unassigned=compatible.unassigned;await api('/api/monthly-private-data',{month:'2026-04',expectedRevision:1,data:stalePending},422);
 pass('原月人数直接恢复，读取不写库，可直接更正且拒绝再次写入核对状态');
 console.log(JSON.stringify({checks:checks.length,passed:true}));
}finally{await fixture.stop();}
