import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {generateDrizzleJson,generateMigration} from 'drizzle-kit/api';
import {nonPromotionFingerprint} from '../src/db/non-promotion-record';

test('0059迁移保留旧事实和指纹，新累计允许零值和选填时长',async()=>{
 const pg=new PGlite();
 try{
  const previous=JSON.parse(await readFile(new URL('../drizzle/meta/0058_snapshot.json',import.meta.url),'utf8'));
  for(const sql of await generateMigration(generateDrizzleJson({}),previous))await pg.exec(sql);
  const content=randomUUID(),version=randomUUID(),schedule=randomUUID(),node=randomUUID(),metric=randomUUID(),review=randomUUID();
  await pg.query<Record<string,unknown>>("insert into operations_subject (id,name,sort_order) values ('continuous-test','迁移测试学科',0)");
  await pg.query<Record<string,unknown>>("insert into operations_category (id,name,sort_order) values ('continuous-category','迁移测试分类',0)");
  await pg.query<Record<string,unknown>>("insert into operations_subject_category (subject_id,category_id) values ('continuous-test','continuous-category')");
  await pg.query<Record<string,unknown>>("insert into operations_content (id,operation_type) values ($1,'promotion_then_continuous')",[content]);
  await pg.query<Record<string,unknown>>("insert into operations_content_version (id,content_id,version_number,work_type,content_name,subject_id,category_id) values ($1,$2,0,'new','隔离迁移样例','continuous-test','continuous-category')",[version,content]);
  await pg.query<Record<string,unknown>>("insert into operations_content_schedule (id,content_version_id,planned_publish_at,actual_publish_at,completion_status) values ($1,$2,'2026-11-06T02:00Z','2026-11-06T02:00Z','completed')",[schedule,version]);
  await pg.query<Record<string,unknown>>("insert into operations_non_promotion_custom_checkpoint (id,content_id,schedule_id,due_on) values ($1,$2,$3,'2026-11-19')",[node,content,schedule]);
  await pg.query<Record<string,unknown>>("insert into operations_content_performance_metric (id,schedule_id,checkpoint_type,custom_checkpoint_id,statistics_from,recorded_through,read_count,exposure_count,click_rate,three_second_read_rate) values ($1,$2,$3,$4,'2026-11-13','2026-11-19',200,5000,4,60)",[metric,schedule,'custom:'+node,node]);
  await pg.query<Record<string,unknown>>("insert into operations_non_promotion_review (id,schedule_id,metric_id,checkpoint_type,custom_checkpoint_id,actual_publish_at_snapshot,subject_id_snapshot,subject_name_snapshot,content_name_snapshot,read_count_snapshot,exposure_count_snapshot,click_rate_snapshot,three_second_read_rate_snapshot,cohort_snapshot,reviewed_by_label) values ($1,$2,$3,$4,$5,'2026-11-06T02:00Z','continuous-test','迁移测试学科','隔离迁移样例',200,5000,4,60,'{}','隔离测试')",[review,schedule,metric,'custom:'+node,node]);
  const camel=(row:Record<string,unknown>)=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key.replace(/_([a-z])/g,(_,letter)=>letter.toUpperCase()),value]));
  const saved=async()=>({metric:camel((await pg.query<Record<string,unknown>>('select * from operations_content_performance_metric where id=$1',[metric])).rows[0]),review:camel((await pg.query<Record<string,unknown>>('select * from operations_non_promotion_review where id=$1',[review])).rows[0])});
  const original=await saved(),fingerprint=nonPromotionFingerprint(original.metric,original.review,undefined);
  const migration=await readFile(new URL('../drizzle/0059_continuous_review_cumulative.sql',import.meta.url),'utf8');
  for(const sql of migration.split('--> statement-breakpoint'))if(sql.trim())await pg.exec(sql);
  const after=await saved();assert.equal(nonPromotionFingerprint(after.metric,after.review,undefined),fingerprint);assert.deepEqual(after.metric.statisticsFrom,original.metric.statisticsFrom);assert.equal(Number(after.metric.readCount),200);assert.equal(Number(after.metric.threeSecondReadRate),60);assert.equal(after.metric.statisticsScope,null);assert.equal(after.metric.averageReadDurationSeconds,null);
  assert.equal((await pg.query<Record<string,unknown>>('select cancelled_at from operations_non_promotion_custom_checkpoint where id=$1',[node])).rows[0].cancelled_at,null);
  const nextNode=randomUUID(),nextMetric=randomUUID();await pg.query<Record<string,unknown>>("insert into operations_non_promotion_custom_checkpoint (id,content_id,schedule_id,due_on) values ($1,$2,$3,'2026-11-26')",[nextNode,content,schedule]);
  await pg.query<Record<string,unknown>>("insert into operations_content_performance_metric (id,schedule_id,checkpoint_type,custom_checkpoint_id,statistics_from,statistics_scope,recorded_through,read_count,exposure_count,click_rate,three_second_read_rate,average_read_duration_seconds) values ($1,$2,$3,$4,'2026-11-06','version_cumulative','2026-11-26',0,0,null,null,0)",[nextMetric,schedule,'custom:'+nextNode,nextNode]);
  const result=(await pg.query<Record<string,unknown>>('select * from operations_content_performance_metric where id=$1',[nextMetric])).rows[0];assert.equal(result.three_second_read_rate,null);assert.equal(result.click_rate,null);assert.equal(Number(result.average_read_duration_seconds),0);
  await pg.query<Record<string,unknown>>('update operations_content_performance_metric set average_read_duration_seconds=18.5 where id=$1',[nextMetric]);
  assert.equal(Number((await pg.query<Record<string,unknown>>('select average_read_duration_seconds from operations_content_performance_metric where id=$1',[nextMetric])).rows[0].average_read_duration_seconds),18.5);
  await assert.rejects(pg.query<Record<string,unknown>>('update operations_content_performance_metric set average_read_duration_seconds=-1 where id=$1',[nextMetric]));
  await assert.rejects(pg.query<Record<string,unknown>>('update operations_content_performance_metric set three_second_read_rate=null where id=$1',[metric]));
  await assert.rejects(pg.query<Record<string,unknown>>('update operations_content_performance_metric set average_read_duration_seconds=10 where id=$1',[metric]));
  await assert.rejects(pg.query<Record<string,unknown>>("update operations_content_performance_metric set statistics_scope='unknown' where id=$1",[nextMetric]));
  await assert.rejects(pg.query<Record<string,unknown>>('update operations_non_promotion_review set three_second_read_rate_snapshot=null where id=$1',[review]));
 }finally{await pg.close();}
});
