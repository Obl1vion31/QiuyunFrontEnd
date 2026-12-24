import { createHash } from 'node:crypto';
import { and, eq, sql, or, inArray, getTableColumns } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from './client';
import { operationsAnnualPlan as plans, operationsContentConfig as configs } from './schema';
import { annualWindow } from './annual-plan-rules.mjs';
import { lockContentConfiguration, readContentConfigurations } from './content-config';
import { annualPlanIdsInMonths, lockAnnualPlanWrites } from './annual-plan-storage';
import { WorkflowError, StaleWriteError } from './schedule-workflow';

type Position = { id: string; rowName: string; sortOrder: number };
export const compareAnnualPlanOrder = (a: Position, b: Position) =>
  a.sortOrder - b.sortOrder || a.rowName.localeCompare(b.rowName, 'zh-CN') || a.id.localeCompare(b.id);
/** 仅用于首次发布前保留原先按分类优先显示的次序。 */
export const compareLegacyAnnualPlanOrder = (
  a: Position & { categorySortOrder: number | null },
  b: Position & { categorySortOrder: number | null },
) => (a.categorySortOrder ?? 9999) - (b.categorySortOrder ?? 9999) || compareAnnualPlanOrder(a, b);
type OrderRow = Position & {
  year: number;
  sectionKey: string;
  subjectId: string | null;
  isActive: boolean;
  currentVersionNumber: number;
  updatedAt: Date;
};
export function annualOrderFingerprint(rows: OrderRow[]) {
  return createHash('sha256')
    .update(
      JSON.stringify(
        [...rows]
          .sort(compareAnnualPlanOrder)
          .map((row) => [
            row.id,
            row.year,
            row.sectionKey,
            row.subjectId,
            row.rowName,
            row.sortOrder,
            row.isActive,
            row.currentVersionNumber,
            row.updatedAt.toISOString(),
          ]),
      ),
    )
    .digest('hex');
}
export const annualPlanOrderInput = z
  .object({
    sectionKey: z.string().regex(/^subject:[^:]+$/),
    orderedIds: z.array(z.uuid()).min(1).max(9999),
    expectedFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export function annualBoardRows(db: Database, year: number) {
  const { start, end } = annualWindow(year);
  return or(
    eq(plans.year, year),
    inArray(plans.id, annualPlanIdsInMonths(db, start.slice(0, 7), end.slice(0, 7))),
  );
}
export function annualDisplayPosition(year: number) {
  return sql<
    number | null
  >`(${configs.config}->'annualPositions'->${String(year)}::text->>(${plans.id}::text))::int`;
}

// 本年规划沿用原顺序。相邻年度的规划只读取本年表保存的位置，避免跟着另一张年表一起移动。
export function annualDisplayRows<
  T extends Position & { year: number; sectionKey: string; displayPosition: number | null },
>(rows: T[], year: number) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.sectionKey) ?? [];
    group.push(row);
    groups.set(row.sectionKey, group);
  }
  return [...groups.values()].flatMap((group) => {
    const own = group.filter((r) => r.year === year).sort(compareAnnualPlanOrder);
    const adjacent = group.filter((r) => r.year !== year);
    if (!adjacent.length) return own;
    adjacent.sort(
      (a, b) =>
        (a.displayPosition ?? Infinity) - (b.displayPosition ?? Infinity) ||
        a.rowName.localeCompare(b.rowName, 'zh-CN') ||
        a.id.localeCompare(b.id),
    );
    for (const row of adjacent) own.splice(row.displayPosition ?? own.length, 0, row);
    return own.map((row, sortOrder) => ({ ...row, sortOrder }));
  });
}
export async function readAnnualOrder(db: Database, year: number, sectionKey: string) {
  const rows = await db
    .select({ ...getTableColumns(plans), displayPosition: annualDisplayPosition(year) })
    .from(plans)
    .leftJoin(configs, eq(plans.subjectId, configs.subjectId))
    .where(and(annualBoardRows(db, year), eq(plans.sectionKey, sectionKey)));
  return annualDisplayRows(rows, year);
}

async function saveAdjacentPositions(
  db: Database,
  subjectId: string,
  year: number,
  positions: Record<string, number>,
) {
  await lockContentConfiguration(db);
  const [subject] = await db
    .select({ config: configs.config })
    .from(configs)
    .where(eq(configs.subjectId, subjectId))
    .for('update');
  if (subject) {
    const config = subject.config;
    await db
      .update(configs)
      .set({ config: { ...config, annualPositions: { ...config.annualPositions, [year]: positions } } })
      .where(eq(configs.subjectId, subjectId));
  } else {
    // 新学科还在使用默认分类，首次排序不会生成分类编辑记录或占用分类版本。
    const catalog = await readContentConfigurations(db);
    const defaults = catalog.configurations.find((c) => c.subjectId === subjectId);
    if (!defaults) throw new WorkflowError('学科不存在，请重新打开总周期规划。', 422);
    await db
      .insert(configs)
      .values({
        subjectId,
        revision: -1,
        updatedBy: '总周期规划',
        config: { ...defaults.config, annualPositions: { [year]: positions } },
      });
  }
}
async function readOwnedRows(db: Database, year: number, sectionKey: string) {
  return (
    await db
      .select()
      .from(plans)
      .where(and(eq(plans.year, year), eq(plans.sectionKey, sectionKey)))
  ).sort(compareAnnualPlanOrder);
}
export async function writeAnnualPositions(db: Database, orderedIds: string[], now = new Date()) {
  if (!orderedIds.length) return;
  await db
    .update(plans)
    .set({
      sortOrder: sql`case ${plans.id} ${sql.join(
        orderedIds.map((id, index) => sql`when ${id}::uuid then ${index}::integer`),
        sql` `,
      )} end`,
      updatedAt: now,
    })
    .where(
      sql`${plans.id} in (${sql.join(
        orderedIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})`,
    );
}
/** 调用方已持有年度写锁；新建或移入的行追加在目标分区末尾。 */
export async function appendedAnnualPosition(db: Database, year: number, sectionKey: string) {
  const rows = await readOwnedRows(db, year, sectionKey);
  if (rows.length >= 9999) throw new WorkflowError('本学科规划行过多，请先整理后再新增。', 422);
  const next = (rows.at(-1)?.sortOrder ?? -1) + 1;
  if (next <= 9999) return next;
  await writeAnnualPositions(
    db,
    rows.map((row) => row.id),
  );
  return rows.length;
}
export async function saveAnnualOrder(db: Database, year: number, input: z.infer<typeof annualPlanOrderInput>) {
  return db.transaction(async (tx) => {
    await lockAnnualPlanWrites(tx);
    const rows = await readAnnualOrder(tx, year, input.sectionKey),
      subjectId = input.sectionKey.slice(8);
    if (!rows.length) throw new WorkflowError('没有找到这个年度的学科规划，请重新打开总周期规划。', 404);
    if (rows.some((row) => row.subjectId !== subjectId))
      throw new WorkflowError('学科分区信息不一致，请重新打开总周期规划后核对。', 422);
    const ids = new Set(input.orderedIds);
    if (ids.size !== input.orderedIds.length || ids.size !== rows.length || rows.some((row) => !ids.has(row.id)))
      throw new WorkflowError('规划列表已变化，请刷新后再调整顺序。', 422);
    if (annualOrderFingerprint(rows) !== input.expectedFingerprint)
      throw new StaleWriteError('这个学科的规划已更新，本次顺序尚未保存。请重新打开总周期规划，核对后再调整。');
    const unchanged = rows.every((row, i) => row.id === input.orderedIds[i]);
    if (!unchanged) {
      const native = rows.filter((r) => r.year === year).map((r) => r.id);
      const owned = new Set(native);
      const next = input.orderedIds.filter((id) => owned.has(id));
      if (native.some((id, i) => id !== next[i])) await writeAnnualPositions(tx, next);
      if (owned.size !== rows.length) {
        const positions = Object.fromEntries(
          input.orderedIds.flatMap((id, i) => (owned.has(id) ? [] : [[id, i]])),
        );
        await saveAdjacentPositions(tx, subjectId, year, positions);
      }
    }
    const current = unchanged ? rows : await readAnnualOrder(tx, year, input.sectionKey);
    return {
      ok: true,
      orderedIds: current.map((row) => row.id),
      fingerprint: annualOrderFingerprint(current),
      unchanged,
    };
  });
}
