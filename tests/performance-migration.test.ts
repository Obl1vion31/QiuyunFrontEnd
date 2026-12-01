import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';

test('绩效迁移只追加表，保留既有账号、内容与排期事实', async () => {
  const previous = JSON.parse(await readFile(new URL('../drizzle/meta/0057_snapshot.json', import.meta.url), 'utf8'));
  const sql = await readFile(new URL('../drizzle/0058_operations_performance.sql', import.meta.url), 'utf8');
  const database = new PGlite();
  try {
    for (const statement of await generateMigration(generateDrizzleJson({}), previous)) await database.exec(statement);
    await database.exec("INSERT INTO auth_user (id, name, email, username, role) VALUES ('fixture', '隔离验收', 'fixture@example.test', 'fixture', 'employee')");
    await database.exec("INSERT INTO operations_content (id, operation_type) VALUES ('00000000-0000-4000-8000-000000000001', 'promotion_only')");
    const before = await database.query("SELECT row_to_json(t) AS fact FROM operations_content t");
    await database.exec(sql);
    assert.deepEqual((await database.query("SELECT row_to_json(t) AS fact FROM operations_content t")).rows, before.rows);
    assert.equal((await database.query("SELECT id FROM auth_user WHERE id='fixture'")).rows.length, 1);
    assert.deepEqual((await database.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND (table_name LIKE 'operations_performance_%' OR table_name IN ('operations_promotion_budget', 'operations_schedule_dependency')) ORDER BY table_name",
    )).rows, [
      {table_name: 'operations_performance_agreement'},
      {table_name: 'operations_performance_draft'},
      {table_name: 'operations_performance_version'},
      {table_name: 'operations_promotion_budget'},
      {table_name: 'operations_schedule_dependency'},
    ]);
    for (const name of ['operations_performance_agreement', 'operations_performance_draft', 'operations_performance_version', 'operations_promotion_budget', 'operations_schedule_dependency']) {
      assert.equal((await database.query("SELECT 1 FROM " + name)).rows.length, 0);
    }
    await assert.rejects(database.exec("INSERT INTO operations_performance_agreement (staff_id, effective_month, version, reference, recorded_by) VALUES ('fixture', '2027-13', 1, 'test', 'fixture')"), /operations_performance_agreement_month/);
    await assert.rejects(database.exec("INSERT INTO operations_promotion_budget (content_id, test_plan_fen) VALUES ('00000000-0000-4000-8000-000000000001', 0)"), /operations_promotion_budget_positive/);
  } finally { await database.close(); }
});
