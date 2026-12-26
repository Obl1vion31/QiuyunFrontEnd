import { annualProject, targetName } from './annual-project';
import { copyGaps, datedBlock } from './annual-copy';
import { annualKind } from './content-config-values';
import { readTaxonomy } from './taxonomy-store';
import { blockDates, annualWindow, normalizeBlock, type PlanBlock } from './annual-plan-rules.mjs';
import {
  annualPlanBlockValues,
  buildAnnualPlanSnapshot,
  savedAnnualPlanSchema,
  diffAnnualPlanSnapshots,
  type AnnualPlanInput,
} from './annual-plan';
import type { AnnualKind, AnnualPlanSnapshotV4 } from './schema';
import { subjectLabel, effectiveCategoryName } from './content-config';
import { randomUUID } from 'node:crypto';
import { and, eq, getTableColumns, inArray, ne, sql } from 'drizzle-orm';
import type { Database } from './client';
import {
  operationsAnnualPlan as plans,
  operationsAnnualPlanBlock as blocks,
  operationsAnnualPlanLink as links,
  operationsAnnualPlanVersion as versions,
  operationsAnnualPlanYear as years,
  operationsSubject,
  operationsCategory,
} from './schema';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
/** 年度复制与常规保存共用短事务锁，保证核对已有日期和补齐安排在同一事务内完成。 */
export async function lockAnnualPlanWrites(transaction: Transaction) {
  await transaction.execute(sql`select pg_advisory_xact_lock(69741, 0)`);
}

/** 精确日期跨年按实际月份查询。只有没有 timing 的旧记录才取规划年度和月份列。 */
export function annualBlockInMonths(first: string, last = first) {
  const lower = Number(first.replace('-', '')),
    upper = Number(last.replace('-', ''));
  return sql`(
    (${blocks.timing} is not null
      and left(${blocks.timing}->>'a', 7) <= ${last}
      and left(${blocks.timing}->>'b', 7) >= ${first})
    or (${blocks.timing} is null
      and ${plans.year} * 100 + ${blocks.startMonth} <= ${upper}
      and ${plans.year} * 100 + ${blocks.endMonth} >= ${lower})
  )`;
}

export function annualPlanIdsInMonths(db: Database, first: string, last = first) {
  return db
    .select({ id: plans.id })
    .from(plans)
    .innerJoin(blocks, eq(blocks.planId, plans.id))
    .where(annualBlockInMonths(first, last));
}

type Plan = typeof plans.$inferSelect;
async function kindOf(db: Database) {
  const types = (await readTaxonomy(db)).subjectCategories;
  return (
    row: Pick<Plan, 'subjectId' | 'categoryId'> & {
      promotionKind?: AnnualKind | null;
      countsTowardPromotion?: boolean;
    },
  ): AnnualKind => {
    const type = types.find((t) => t.id === row.categoryId && t.subjectId === row.subjectId);
    return row.promotionKind ?? (type ? annualKind(type) : row.countsTowardPromotion ? 'h' : 'n');
  };
}

// 写入前校验同一个项目在其他年表里已经安排的日期。停用记录保留原日期，重新启用时再次核对。
export async function checkProjectDates(db: Database, input: AnnualPlanInput, excludeId?: string) {
  const others = await db
    .select()
    .from(plans)
    .where(and(eq(plans.sectionKey, input.sectionKey), excludeId ? ne(plans.id, excludeId) : undefined));
  const classify = await kindOf(db);
  const kind = classify({
    ...input,
    countsTowardPromotion: input.blocks.some((b) => b.promotionRanges.length),
  });
  const sameName = others.find((p) => p.year === input.year && p.rowName === input.rowName);
  if (
    sameName &&
    kind === 'h' &&
    classify(sameName) === 'h' &&
    annualProject(sameName, kind) !== annualProject(input, kind)
  )
    input.rowName = targetName(input);
  if (!input.isActive || !input.blocks.length) return false;
  const ids = others.filter(
    (r) => r.isActive && annualProject(r, classify(r)) === annualProject(input, kind),
  );
  if (!ids.length) return false;
  const existing = await db
    .select()
    .from(blocks)
    .where(
      inArray(
        blocks.planId,
        ids.map((r) => r.id),
      ),
    );
  return existing.some((block) => {
    const owner = ids.find((r) => r.id === block.planId)!;
    const [a, b] = blockDates(normalizeBlock(block), owner.year);
    return input.blocks.some((candidate) => {
      const [x, y] = blockDates(candidate, input.year);
      return x <= b && a <= y;
    });
  });
}

function copyYearForDates(year: number, a: string, b: string) {
  const window = annualWindow(year);
  return a > window.end ? Number(a.slice(0, 4)) : b < window.start ? Number(b.slice(0, 4)) : year;
}

export async function copyAnnualYear(
  database: Database,
  sourceYear: number,
  targetYear: number,
  changedByLabel: string,
) {
  return database.transaction(async (tx) => {
    await lockAnnualPlanWrites(tx);
    const rows = await tx
      .select({
        ...getTableColumns(plans),
        subjectName: subjectLabel(operationsSubject.name),
        categoryName: effectiveCategoryName(plans.subjectId, plans.categoryId, operationsCategory.name),
      })
      .from(plans)
      .leftJoin(operationsSubject, eq(plans.subjectId, operationsSubject.id))
      .leftJoin(operationsCategory, eq(plans.categoryId, operationsCategory.id))
      .where(ne(plans.sectionKey, 'general'))
      .orderBy(plans.sortOrder, plans.id);
    const classify = await kindOf(tx);
    const [periods, resources, infos] = await Promise.all([
      tx.select().from(blocks).orderBy(blocks.sortOrder),
      tx.select().from(links).orderBy(links.sortOrder),
      tx
        .select()
        .from(years)
        .where(inArray(years.year, [sourceYear, targetYear])),
    ]);
    type Entry = {
      id: string;
      version: number;
      kind: AnnualKind;
      original?: AnnualPlanSnapshotV4;
      snap: AnnualPlanSnapshotV4;
    };
    const entries: Entry[] = rows.map((p) => {
      const snap = buildAnnualPlanSnapshot(
        {
          ...p,
          changeSummary: '',
          blocks: periods
            .filter((b) => b.planId === p.id)
            .map((b) => normalizeBlock(b, p.countsTowardPromotion)),
          links: resources
            .filter((l) => l.planId === p.id)
            .map(({ label, url, sortOrder }) => ({ label, url, sortOrder })),
        },
        p,
      );
      return {
        id: p.id,
        version: p.currentVersionNumber,
        kind: classify(p),
        original: snap,
        snap,
      };
    });
    const changes = new Set<Entry>();
    const invalid = { kind: 'invalid' as const };
    // 同一规划可跨年追加。连续跨年的时间只复制一次，后来单独追加的日期跟随实际年度。
    const seeds = entries.flatMap(({snap, kind}) => {
      const blocks = snap.blocks.filter(block => {
        const [a, b] = blockDates(normalizeBlock(block), snap.row.year);
        return copyYearForDates(snap.row.year, a, b) === sourceYear;
      });
      return blocks.length || (!snap.blocks.length && snap.row.year === sourceYear)
        ? [{snap:{...snap, blocks}, kind}] : [];
    });
    if (!seeds.length) return { kind: 'missing' as const };
    for (const { snap, kind } of seeds) {
      const original = snap.row;
      const key = annualProject(original, kind);
      const matches = entries.filter((e) => annualProject(e.snap.row, e.kind) === key);
      const occupied = matches.flatMap((e) =>
        e.snap.blocks.map((b) => blockDates(normalizeBlock(b), e.snap.row.year)),
      );
      const additions = new Map<number, PlanBlock[]>();
      if (!snap.blocks.length) additions.set(targetYear, []);
      for (const block of snap.blocks) {
        let pieces: PlanBlock[];
        try {
          pieces = copyGaps(normalizeBlock(block), sourceYear, targetYear, occupied, kind);
        } catch (e) {
          if (e instanceof RangeError) return invalid;
          throw e;
        }
        for (const piece of pieces) {
          const [a, b] = blockDates(piece, targetYear);
          occupied.push([a, b]);
          // 例如 12 月至 4 月已排到 2 月底，补出的 3 至 4 月应能在所在年单独编辑。
          const owner = copyYearForDates(targetYear, a, b);
          const group = additions.get(owner) ?? [];
          group.push(owner !== targetYear && piece.timing ? datedBlock(piece, piece.timing, owner) : piece);
          additions.set(owner, group);
        }
      }
      for (const [year, extra] of additions) {
        const prior = matches.find((e) => e.snap.row.year === year);
        // 已有启停状态优先。停用模板不能给已启用的项目增加投放。
        if (prior && (!extra.length || (!original.isActive && prior.snap.row.isActive))) continue;
        const base = prior?.snap.row ?? original;
        const existing = prior?.snap.blocks ?? [];
        const rowName =
          !prior &&
          entries.some(
            ({ snap: { row: r } }) =>
              r.year === year && r.sectionKey === base.sectionKey && r.rowName === base.rowName,
          )
            ? targetName(base)
            : base.rowName;
        const parsed = savedAnnualPlanSchema.safeParse({
          ...base,
          year,
          rowName,
          promotionKind: base.promotionKind ?? (extra.some((b) => b.timing) ? kind : null),
          blocks: [...existing, ...extra],
          links: prior?.snap.links ?? snap.links,
        });
        if (!parsed.success) return invalid;
        const next = buildAnnualPlanSnapshot(parsed.data, base);
        if (prior) {
          prior.snap = next;
          changes.add(prior);
        } else {
          const entry = { id: randomUUID(), version: -1, kind, snap: next };
          changes.add(entry);
          entries.push(entry);
        }
      }
    }

    const sourceInfo = infos.find((i) => i.year === sourceYear);
    const targetInfo = infos.find((i) => i.year === targetYear);
    if (sourceInfo?.instructions && !targetInfo?.instructions?.trim()) {
      await tx
        .insert(years)
        .values({ year: targetYear, instructions: sourceInfo.instructions })
        .onConflictDoUpdate({
          target: years.year,
          set: { instructions: sourceInfo.instructions, updatedAt: new Date() },
          setWhere: sql`coalesce(trim(${years.instructions}), '') = ''`,
        });
    }
    const modified = [...changes];
    const fresh = modified.filter((e) => !e.original);
    if (fresh.length) {
      await tx.insert(plans).values(
        fresh.map(({ id, snap }) => {
          const { subjectName, categoryName, ...row } = snap.row;
          return { ...row, id, currentVersionNumber: 0 };
        }),
      );
      const addedLinks = fresh.flatMap(({ id, snap }) => snap.links.map((l) => ({ ...l, planId: id })));
      if (addedLinks.length) await tx.insert(links).values(addedLinks);
    }
    const pendingBlocks: ReturnType<typeof annualPlanBlockValues>[] = [];
    for (const { id, snap, version, original } of modified) {
      if (original) {
        await tx
          .update(plans)
          .set({
            promotionKind: snap.row.promotionKind,
            countsTowardPromotion: snap.row.countsTowardPromotion,
            currentVersionNumber: version + 1,
            updatedAt: new Date(),
          })
          .where(eq(plans.id, id));
      }
      // 不重建目标年原有的日期。只在前面插入新安排时调整显示顺序。
      const prior = new Map(
        periods
          .filter((p) => p.planId === id)
          .map((p) => [blockDates(normalizeBlock(p), snap.row.year)[0], p]),
      );
      for (const block of snap.blocks) {
        const found = prior.get(blockDates(normalizeBlock(block), snap.row.year)[0]);
        if (!found) pendingBlocks.push(annualPlanBlockValues(id, block));
        else if (found.sortOrder !== block.sortOrder)
          await tx.update(blocks).set({ sortOrder: block.sortOrder }).where(eq(blocks.id, found.id));
      }
    }
    if (pendingBlocks.length) await tx.insert(blocks).values(pendingBlocks);
    if (modified.length)
      await tx.insert(versions).values(
        modified.map(({ id, snap, version, original }) => ({
          planId: id,
          versionNumber: version + 1,
          snapshot: snap,
          changeSummary: original ? `从 ${sourceYear} 年补齐未安排的日期` : `复制自 ${sourceYear} 年`,
          diffSummary: diffAnnualPlanSnapshots(original ?? null, snap),
          changedByLabel,
        })),
      );
    return { kind: 'copied' as const, count: changes.size };
  });
}

// 保留同一次安排的编号，避免改日期或顺序时丢掉手动关联。旧版快照只有日期可供比对。
export async function saveAnnualPeriods(
  tx: Database, planId: string, previous: { year: number; subjectId: string | null },
  snapshot: AnnualPlanSnapshotV4, periodIds?: (string | null)[],
) {
  const stored = await tx.select().from(blocks).where(eq(blocks.planId, planId));
  const unused = new Map(stored.map(row => [row.id, row]));
  const dates = new Map(stored.map(row => [blockDates(normalizeBlock(row),previous.year).join('/'),row.id]));
  const fresh = [];
  for (const [i,b] of snapshot.blocks.entries()) {
    const key = periodIds ? periodIds[i] : dates.get(blockDates(normalizeBlock(b),snapshot.row.year).join('/'));
    const values = {...annualPlanBlockValues(planId,b), timing:b.timing??null};
    if(previous.subjectId===snapshot.row.subjectId && key && unused.delete(key)){
      await tx.update(blocks).set(values).where(eq(blocks.id,key));
    } else fresh.push(values);
  }
  if(unused.size)await tx.delete(blocks).where(inArray(blocks.id,[...unused.keys()]));
  if(fresh.length)await tx.insert(blocks).values(fresh);
}
