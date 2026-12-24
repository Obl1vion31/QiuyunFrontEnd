import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { migrateFixture } from './migrate-fixture';
import * as schema from '../src/db/schema';
import {
  operationsAnnualPlan as plans,
  operationsAnnualPlanBlock as blocks,
  operationsAnnualPlanVersion as versions,
  operationsAnnualPlanLink as links,
} from '../src/db/schema';
import { copyGaps, datedBlock } from '../src/db/annual-copy';
import { annualProject } from '../src/db/annual-project';
import { copyAnnualYear } from '../src/db/annual-plan-storage';
import { annualPlanBlockValues } from '../src/db/annual-plan';
import { annualGroups } from '../src/db/schedule-bookings';

const base = {
  startSlot: 1,
  endSlot: 1,
  promotionRanges: [],
  sortOrder: 0,
  label: '冬季推广',
  note: '测试备注',
};
const entry = {
  sectionKey: 'subject:tmua',
  sectionLabel: 'TMUA',
  subjectId: 'tmua',
  categoryId: 'small-class-or-tutoring',
  rowName: '冬季推广',
  promotionKind: 'h' as const,
  countsTowardPromotion: true,
};
const product = { id: randomUUID(), name: 'TMUA 一对一', year: 2030, revision: 2, classes: ['A', 'B'] };
const winter = datedBlock(base, { a: '2029-12-20', b: '2030-04-30', mode: 'two', stop: '2030-02-28' }, 2030);
test('按产品和班别集合区分，同一产品更新版本或改变勾选顺序仍是同一项目', () => {
  const other = { ...product, id: randomUUID() };
  const key = (...productTargets: (typeof product)[]) => annualProject({ ...entry, productTargets }, 'h');
  assert.equal(key(product, other), key(other, { ...product, revision: 3, classes: ['B', 'A'] }));
  assert.notEqual(key(product), key(other));
  assert.notEqual(key(product), key({ ...product, classes: ['A'] }));
  assert.notEqual(key(product), key({ ...product, classes: [] }));
  assert.notEqual(key(), key(product));
});
test('跨年只补空缺，保留自然流和备注，首尾都按当天计算', () => {
  const pieces = copyGaps(
    winter,
    2030,
    2031,
    [
      ['2031-04-30', '2031-05-01'],
      ['2030-12-21', '2031-01-10'],
      ['2031-02-28', '2031-03-01'],
    ],
    'h',
  );
  assert.deepEqual(
    pieces.map((p) => p.timing),
    [
      { a: '2030-12-20', b: '2030-12-20', mode: 'full', stop: '' },
      { a: '2031-01-11', b: '2031-02-27', mode: 'full', stop: '' },
      { a: '2031-03-02', b: '2031-04-29', mode: 'org', stop: '' },
    ],
  );
  assert.ok(pieces.every((p) => p.note === base.note));
  assert.equal(copyGaps(winter, 2030, 2031, [['2030-12-20', '2031-04-30']], 'h').length, 0);
  assert.equal(copyGaps(winter, 2030, 2031, [], 'h')[0].timing?.stop, '2031-02-28');
});
test('保留原记录、跨年缺口、班别、SOP 和目标年说明，重复复制不新增版本，月会只带入一次', async () => {
  const pg = new PGlite();
  try {
    await migrateFixture(pg);
    const db = drizzle(pg, { schema });
    const add = async (year: number, p: typeof product, b: typeof winter) => {
      const [plan] = await db
        .insert(plans)
        .values({ ...entry, year, productTargets: [p], note: '备注' + year })
        .returning();
      await db.insert(blocks).values(annualPlanBlockValues(plan.id, b));
      await db
        .insert(links)
        .values({ planId: plan.id, label: '原链接', url: 'https://example.org/' + year, sortOrder: 0 });
      return plan;
    };
    const src = await add(2030, product, winter);
    const dst = await add(
      2031,
      product,
      datedBlock(base, { a: '2031-01-16', b: '2031-02-28', mode: 'full', stop: '' }, 2031),
    );
    await db.insert(schema.operationsAnnualPlanYear).values({ year: 2031, instructions: '保留说明' });
    const [kept] = await db.select().from(blocks).where(eq(blocks.planId, dst.id));
    const copy = (year: number) => copyAnnualYear(db, 2030, year, '测试');
    assert.deepEqual(await copy(2031), { kind: 'copied', count: 1 });
    assert.deepEqual(await copy(2031), { kind: 'copied', count: 0 });
    const stored = await db.select().from(blocks).where(eq(blocks.planId, dst.id)).orderBy(blocks.sortOrder);
    assert.ok(stored.some((b) => b.id === kept.id));
    assert.deepEqual(
      stored.map((b) => [b.timing?.a, b.timing?.b, b.timing?.mode]),
      [
        ['2030-12-20', '2031-01-15', 'full'],
        ['2031-01-16', '2031-02-28', 'full'],
        ['2031-03-01', '2031-04-30', 'org'],
      ],
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.operationsAnnualPlanYear)
          .where(eq(schema.operationsAnnualPlanYear.year, 2031))
      )[0].instructions,
      '保留说明',
    );
    assert.equal((await db.select().from(versions).where(eq(versions.planId, dst.id))).length, 1);
    assert.equal(
      (await db.select().from(blocks).where(eq(blocks.planId, src.id)))[0].timing?.a,
      '2029-12-20',
    );
    // 整个目标区间已由较早一年的跨年安排覆盖，重复复制不产生空白行。
    await add(
      2033,
      product,
      datedBlock(base, { a: '2033-12-01', b: '2034-04-30', mode: 'full', stop: '' }, 2033),
    );
    assert.deepEqual(await copy(2034), { kind: 'copied', count: 0 });
    assert.equal((await db.select().from(plans).where(eq(plans.year, 2034))).length, 0);
    // 12 月到次年 4 月只缺次年 3、4 月。补完后切到次年仍可以正常编辑。
    await add(
      2035,
      product,
      datedBlock(base, { a: '2035-12-01', b: '2036-04-30', mode: 'two', stop: '2036-01-20' }, 2035),
    );
    await add(
      2036,
      product,
      datedBlock(base, { a: '2036-12-01', b: '2037-02-28', mode: 'full', stop: '' }, 2036),
    );
    assert.deepEqual(await copyAnnualYear(db, 2035, 2036, '测试'), { kind: 'copied', count: 1 });
    assert.deepEqual(await copyAnnualYear(db, 2035, 2036, '测试'), { kind: 'copied', count: 0 });
    const [tail] = await db.select().from(plans).where(eq(plans.year, 2037));
    const [march] = await db.select().from(blocks).where(eq(blocks.planId, tail.id));
    assert.deepEqual(march.timing, { a: '2037-03-01', b: '2037-04-30', mode: 'org', stop: '' });
    const different = await add(
      2032,
      { ...product, classes: ['A'] },
      datedBlock(base, { a: '2031-12-20', b: '2032-04-30', mode: 'full', stop: '' }, 2032),
    );
    assert.deepEqual(await copy(2032), { kind: 'copied', count: 1 });
    assert.deepEqual(await copy(2032), { kind: 'copied', count: 0 });
    const targets = await db.select().from(plans).where(eq(plans.year, 2032));
    assert.equal(targets.length, 2);
    const copied = targets.find((x) => x.id !== different.id)!;
    assert.deepEqual(copied.productTargets, [product]);
    assert.equal(
      (await db.select().from(links).where(eq(links.planId, copied.id)))[0].url,
      'https://example.org/2030',
    );
    await db
      .insert(blocks)
      .values(
        annualPlanBlockValues(
          src.id,
          datedBlock(base, { a: '2030-12-01', b: '2030-12-19', mode: 'full', stop: '' }, 2030),
        ),
      );
    assert.equal((await annualGroups(db, '2030-12')).filter((g) => g.name === entry.rowName).length, 1);
  } finally {
    await pg.close();
  }
});
