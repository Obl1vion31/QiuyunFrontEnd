import assert from 'node:assert/strict';
import test from 'node:test';
import {emptyMonthlySourceData,upgradePrivateSources,sourceCountsProjection,privateUnitCosts,followupKey,privateSourceReferences,samePrivateCostBasis} from '../src/db/monthly-private-sources';
import {privateInput} from '../src/db/monthly-private';
import type {LegacySourcePrivateData,MonthlySourcePrivateData} from '../src/db/monthly-plan-types';

const source:MonthlySourcePrivateData={...emptyMonthlySourceData(),promotion:[{subjectId:'interview',demand:'course',added:10,consulted:4,converted:2}],followups:[
 {id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sourceMonth:'2026-10',subjectId:'interview',demand:'course',consulted:3,converted:1},
 {id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',sourceMonth:'2026-09',subjectId:'interview',demand:'course',consulted:1,converted:0},
],nonPromotion:[{id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',subjectId:'tmua',source:'老客续费',kind:'renewal',added:null,consulted:8,converted:3}]};
test('同一大类来自9月和10月分别保存，往月后续与非推广均不稀释本月成本',()=>{
 assert.notEqual(followupKey(source.followups[0]),followupKey(source.followups[1]));
 const counts=sourceCountsProjection(source).total;
 assert.deepEqual(counts,{added:10,consulted:4,converted:2});
 assert.deepEqual(privateUnitCosts(1000,counts),{added:100,consulted:250,converted:500});
 assert.equal(privateInput.safeParse({month:'2026-12',expectedRevision:-1,data:source}).success,true);
});
test('往月结构没有私域增加；客户端夹带0也被校验拒绝',()=>{
 const data=structuredClone(source);Object.assign(data.followups[0],{added:0});
 assert.equal(privateInput.safeParse({month:'2026-12',expectedRevision:0,data}).success,false);
});
test('来源月原有数量只取该月当前推广组，不能叠加该月记录的更早来源后续',()=>{
 const refs=privateSourceReferences('2026-10',source);
 assert.deepEqual(refs,[{sourceMonth:'2026-10',subjectId:'interview',demand:'course',consulted:4,converted:2,status:'recorded'}]);
 assert.deepEqual(privateSourceReferences('2026-09',null),[]);
});
const old:LegacySourcePrivateData={schemaVersion:2,promotion:[{subjectId:'interview',demand:'course',added:8,consulted:8,converted:2}],nonPromotion:[],note:'原备注'};
test('没有本月推广时不伪造三项0人数，往月和非推广仍独立记录',()=>{
 const data={...source,promotion:[]};
 assert.deepEqual(sourceCountsProjection(data).total,{added:null,consulted:null,converted:null});
 assert.equal(data.followups.length,2);assert.equal(data.nonPromotion[0].kind,'renewal');
});
test('已有8个意向、2个成交直接属于记录月份，不产生待核对且读取不改原对象',()=>{
 const before=structuredClone(old),data=upgradePrivateSources(old);
 assert.deepEqual(old,before);assert.equal(data.note,'原备注');
 assert.deepEqual(data.promotion[0],old.promotion[0]);assert.deepEqual(data.unassigned,[]);
 assert.deepEqual(sourceCountsProjection(data).total,{added:8,consulted:8,converted:2});
 assert.equal(privateSourceReferences('2026-11',old)[0].status,'recorded');
 assert.equal(privateSourceReferences('2026-11',old)[0].consulted,8);
});
test('兼容曾被拆出的本月人数，只还原一次，不累加、不生成往月记录',()=>{
 const broken={...emptyMonthlySourceData(),promotion:[{...old.promotion[0],consulted:null,converted:null}],unassigned:[{subjectId:'interview',demand:'course',consulted:8,converted:2}]};
 const copy=structuredClone(broken),restored=upgradePrivateSources(broken);
 assert.deepEqual(restored.promotion,old.promotion);assert.deepEqual(restored.unassigned,[]);assert.deepEqual(restored.followups,[]);
 assert.deepEqual(upgradePrivateSources(restored),restored);assert.deepEqual(broken,copy);
});
test('新录入不能再写入待核对状态，已有数量可直接更正',()=>{
 const draft=upgradePrivateSources(old);draft.promotion[0].consulted=9;
 assert(privateInput.safeParse({month:'2026-11',expectedRevision:0,data:draft}).success);
 draft.unassigned=[{subjectId:'interview',demand:'course',consulted:8,converted:2}];
 assert.equal(privateInput.safeParse({month:'2026-11',expectedRevision:0,data:draft}).success,false);
});
test('真实零保留，未知原数不变成0，新旧成本不做直接比较',()=>{
 const data=upgradePrivateSources({...old,promotion:[{...old.promotion[0],consulted:0,converted:null}]});
 assert.deepEqual(data.unassigned,[]);assert.equal(data.promotion[0].consulted,0);assert.equal(data.promotion[0].converted,null);
 assert.equal(samePrivateCostBasis({sourceData:source},{sourceData:old}),false);
 assert.equal(samePrivateCostBasis({sourceData:old},{}),true);
});
test('V3读取草稿不泄漏储存的总计投影，保留已选月份和备注',()=>{
 const projected={...source,...sourceCountsProjection(source)};
 const draft=upgradePrivateSources(projected);
 assert.equal('rows' in draft,false);assert.equal('total' in draft,false);
 assert.deepEqual(draft.followups,source.followups);
});

test('来源月原有正数和真实0都直接保留',()=>{
 const refs=privateSourceReferences('2026-10',{...old,promotion:[{...old.promotion[0],converted:0}]});
 assert.equal(refs[0].status,'recorded');assert.equal(refs[0].consulted,8);assert.equal(refs[0].converted,0);
});
