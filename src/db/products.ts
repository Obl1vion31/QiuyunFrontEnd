import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { canOpenOverview } from '../auth/overview';
import { AccessDenied, type OperationsUser } from '../auth/permissions';
import {
  differences,
  fields,
  formatRevision,
  normalizeCode,
  productStates,
  seriesNames,
  stemFor,
  type Catalog,
  type Product,
  type ProductDetails,
  type Series,
} from '../data/products';
import type { Database } from './client';
import {
  authUser,
  courseProduct as products,
  productYear as years,
  productCodeOption as rules,
  productVersion as versions,
} from './schema';
import { StaleWriteError, WorkflowError } from './schedule-workflow';

const year = z.int().min(1000).max(9999);
const key = z
  .string()
  .transform(normalizeCode)
  .pipe(
    z
      .string()
      .max(80)
      .regex(/^[A-Z0-9]+(-[A-Z0-9]+)*$/),
  );
const identity = { id: z.uuid(), revision: z.int().positive() };
const source = z.strictObject(identity);
export const productInput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('year'), year }),
  z.strictObject({
    kind: z.literal('rule'),
    previous: source.nullable(),
    scope: z.enum(['series', 'format']),
    name: z.string().trim().min(1).max(40),
    code: key.pipe(z.string().max(50)),
  }),
  z.strictObject({
    kind: z.literal('save'),
    previous: source.nullable(),
    year,
    series: source,
    rule: source,
    format: z.string().trim().min(1).max(40),
    alias: z.string().trim().max(150),
    owners: z.array(z.string().min(1)).max(2),
    status: z.enum(productStates),
    manual: z.boolean(),
    stem: key,
  }),
  z.strictObject({
    kind: z.literal('copy'),
    year,
    items: z.array(z.strictObject({ ...identity, stem: key })).min(1),
  }),
  z.strictObject({ kind: z.literal('restore'), ...identity, target: z.int().min(10) }),
]);
export type ProductAction = z.infer<typeof productInput>;

async function managers(db: Database) {
  const list = await db
    .select({ id: authUser.id, name: authUser.name, username: authUser.username, role: authUser.role })
    .from(authUser)
    .where(eq(authUser.role, 'admin'))
    .orderBy(asc(authUser.name));
  return list.filter(canOpenOverview).map(({ id, name }) => ({ id, name }));
}
export async function readProducts(db: Database, actor: OperationsUser): Promise<Catalog> {
  if (!canOpenOverview(actor)) throw new AccessDenied();
  const [available, options, rows, admins] = await Promise.all([
    db.select().from(years).orderBy(desc(years.year)),
    db.select().from(rules).orderBy(asc(rules.scope), asc(rules.code)),
    db
      .select({
        id: products.id,
        year: products.year,
        revision: products.revision,
        details: versions.snapshot,
      })
      .from(products)
      .innerJoin(versions, and(eq(versions.productId, products.id), eq(products.revision, versions.revision)))
      .orderBy(asc(products.code)),
    managers(db),
  ]);
  return { years: available.map((r) => r.year), rules: options, products: rows, admins };
}
export async function productHistory(db: Database, actor: OperationsUser, id: string) {
  if (!canOpenOverview(actor)) throw new AccessDenied();
  if (!z.uuid().safeParse(id).success) throw new WorkflowError('请选择产品。', 422);
  return db
    .select({
      revision: versions.revision,
      details: versions.snapshot,
      savedAt: versions.savedAt,
      summary: versions.summary,
      author: sql<string>`coalesce(${authUser.name},'系统')`,
    })
    .from(versions)
    .leftJoin(authUser, eq(authUser.id, versions.actor))
    .where(eq(versions.productId, id))
    .orderBy(desc(versions.revision));
}

export async function writeProducts(database: Database, actor: OperationsUser, a: ProductAction) {
  if (!canOpenOverview(actor)) throw new AccessDenied();
  // 目录只有两位管理者。整批操作在一次事务内核对版本和重号，失败时不留下空年度或部分副本。
  return database.transaction(async (db) => {
    await db.execute(sql`select pg_advisory_xact_lock(719302)`);
    const state = await readProducts(db, actor);
    function current<T extends { id: string; revision: number }>(list: T[], ref: z.infer<typeof source>) {
      const item = list.find((v) => v.id === ref.id);
      if (!item || item.revision !== ref.revision)
        throw new StaleWriteError('档案或编号表已更新，请刷新后再试。');
      return item;
    }
    const get = (ref: z.infer<typeof source>) => current(state.products, ref);
    let selected: string | undefined;
    const pendingCodes = new Set<string>();
    async function record(targetYear: number, details: ProductDetails, summary: string, previous?: Product) {
      if (previous && !differences(previous.details, details).length) {
        selected = previous.id;
        return;
      }
      const code = details.stem + '-' + targetYear;
      if (
        pendingCodes.has(code) ||
        state.products.some(
          (p) => p.id !== previous?.id && p.year === targetYear && p.details.stem === details.stem,
        )
      )
        throw new WorkflowError('编号 ' + code + ' 已存在，请查看已有产品或修改编号。');
      pendingCodes.add(code);
      const revision = previous ? previous.revision + 1 : 10;
      let id = previous?.id;
      if (id) await db.update(products).set({ revision, code }).where(eq(products.id, id));
      else {
        if (!state.years.includes(targetYear)) {
          await db.insert(years).values({ year: targetYear });
          state.years.push(targetYear);
        }
        const [created] = await db.insert(products).values({ year: targetYear, code }).returning();
        id = created.id;
      }
      await db
        .insert(versions)
        .values({ productId: id, revision, snapshot: details, actor: actor.id, summary });
      selected = id;
    }
    if (a.kind === 'year') {
      if (state.years.includes(a.year)) throw new WorkflowError('该年度已存在。');
      await db.insert(years).values({ year: a.year });
    } else if (a.kind === 'rule') {
      const old = a.previous ? current(state.rules, a.previous) : null;
      if (old && old.scope !== a.scope) throw new WorkflowError('编号类型不符，请刷新后再试。', 422);
      if (a.scope === 'series' && (!old || old.name !== a.name || !seriesNames.includes(a.name as Series)))
        throw new WorkflowError('课程系列仅可修改英文编号。', 422);
      const others = state.rules.filter((r) => r.id !== old?.id && r.scope === a.scope);
      if (others.some((r) => r.name === a.name || r.code === a.code))
        throw new WorkflowError('名称或英文编号重复，请检查对应编号表。');
      const maxOther = Math.max(...state.rules.filter((r) => r.scope !== a.scope).map((r) => r.code.length));
      if (a.code.length + maxOther + 'P-MATH--'.length > 80)
        throw new WorkflowError('组合后的产品编号过长，请缩短英文编号。', 422);
      const values = { scope: a.scope, name: a.name, code: a.code };
      if (!old) await db.insert(rules).values(values);
      else if (old.code !== a.code || old.name !== a.name)
        await db
          .update(rules)
          .set({ ...values, revision: old.revision + 1 })
          .where(eq(rules.id, old.id));
    } else if (a.kind === 'save') {
      const previous = a.previous ? get(a.previous) : undefined;
      const series = current(state.rules, a.series);
      const rule = current(state.rules, a.rule);
      if (series.scope !== 'series' || rule.scope !== 'format')
        throw new WorkflowError('请分别选择课程系列和班型。', 422);
      if (
        a.owners.some((id) => !state.admins.some((p) => p.id === id)) ||
        new Set(a.owners).size !== a.owners.length
      )
        throw new WorkflowError('负责人只能从总管理员中选择。', 422);
      const old = previous?.details;
      const retained =
        old?.series === series.name &&
        old.ruleId === rule.id &&
        old.stem === a.stem &&
        old.manual === a.manual &&
        old.format === a.format;
      if (!a.manual && !retained && a.stem !== stemFor(series, rule))
        throw new WorkflowError('编号与课程系列或班型不符，请恢复自动编号。', 422);
      const details: ProductDetails = {
        series: series.name as Series,
        format: retained ? old.format : rule.name,
        ruleId: rule.id,
        stem: a.stem,
        manual: a.manual,
        alias: a.alias,
        owners: a.owners.sort(),
        status: a.status,
      };
      if (previous && a.year !== previous.year) {
        await record(a.year, { ...details, status: '草稿' }, '从 ' + previous.year + ' 年另存');
      } else {
        if (!state.years.includes(a.year)) throw new WorkflowError('请先新增该年度。', 422);
        const summary = old
          ? '修改' +
            differences(old, details)
              .map((k) => fields[k])
              .join('、')
          : '首次建档';
        await record(a.year, details, summary, previous);
      }
    } else if (a.kind === 'copy') {
      if (new Set(a.items.map((i) => i.id)).size !== a.items.length)
        throw new WorkflowError('请勿重复选择同一门产品。', 422);
      for (const item of a.items) {
        const p = get(item);
        if (p.year === a.year) throw new WorkflowError('请选择其他年度。', 422);
        await record(
          a.year,
          {
            ...p.details,
            stem: item.stem,
            manual: p.details.manual || item.stem !== p.details.stem,
            status: '草稿',
          },
          '复制自 ' + p.year + ' 年',
        );
      }
    } else {
      const previous = get(a);
      const [v] = await db
        .select()
        .from(versions)
        .where(and(eq(versions.productId, a.id), eq(versions.revision, a.target)));
      if (!v || v.revision >= previous.revision) throw new WorkflowError('请选择已有的历史版本。', 422);
      await record(previous.year, v.snapshot, '恢复至 ' + formatRevision(a.target), previous);
    }
    return { catalog: await readProducts(db, actor), selected };
  });
}
