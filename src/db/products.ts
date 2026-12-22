import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { canOpenOverview } from '../auth/overview';
import { AccessDenied, type OperationsUser } from '../auth/permissions';
import {
  formatRevision,
  normalizeCode,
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
  organizationPerson,
  productDraft,
  courseProduct as products,
  productYear as years,
  productCodeOption as rules,
  productVersion as versions,
} from './schema';
import { StaleWriteError, WorkflowError } from './schedule-workflow';

import { documentSchema, type ProductDocument } from '../data/product-document';
import { emptyBody, eq as equal, names, leads } from '../components/products/model.js';
import { validateBody } from '../components/products/validate.js';
import { effective, removeRun } from '../components/products/batch.js';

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
const expected = { ...identity, token: z.uuid().nullable() };
export const productInput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('year'), year }),
  z.strictObject({
    kind: z.literal('rule'),
    previous: source.nullable(),
    scope: z.enum(['series', 'format']),
    name: z.string().trim().min(1).max(40),
    hasClasses: z.boolean().optional(),
    code: key.pipe(z.string().max(50)),
  }),
  z.strictObject({
    kind: z.literal('create'),
    year,
    info: documentSchema.options[0].shape.info,
  }),
  z.strictObject({
    kind: z.literal('draft'),
    ...expected,
    document: documentSchema,
  }),
  z.strictObject({
    kind: z.literal('removeRun'),
    ...expected,
    run: z.string().min(1).max(80),
  }),
  z.strictObject({ kind: z.literal('publish'), ...expected }),
  z.strictObject({ kind: z.literal('discard'), ...expected }),
  z.strictObject({
    kind: z.literal('restore'),
    ...expected,
    target: z.int().min(10),
  }),
  z.strictObject({
    kind: z.literal('copy'),
    year,
    items: z.array(z.strictObject({ ...identity, stem: key, run: z.string().optional() })).min(1),
  }),
]);
export type ProductAction = z.infer<typeof productInput>;

async function managers(db: Database) {
  const list = await db
    .select({
      id: authUser.id,
      name: authUser.name,
      username: authUser.username,
      role: authUser.role,
    })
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
        hasDraft: sql<boolean>`exists(select 1 from product_draft d where d.product_id = ${products.id})`,
      })
      .from(products)
      .innerJoin(versions, and(eq(versions.productId, products.id), eq(products.revision, versions.revision)))
      .where(eq(products.archived, false))
      .orderBy(asc(products.code)),
    managers(db),
  ]);
  return {
    years: available.map((r) => r.year),
    rules: options,
    products: rows,
    admins,
  };
}

async function roster(db: Database) {
  return db
    .select({ id: organizationPerson.id, name: organizationPerson.name })
    .from(organizationPerson)
    .where(eq(organizationPerson.active, true))
    .orderBy(asc(organizationPerson.name));
}
function unpack(row: typeof versions.$inferSelect) {
  return {
    info: row.snapshot,
    ...(row.body ?? emptyBody()),
  } as ProductDocument;
}
export async function productDocument(db: Database, actor: OperationsUser, id: string) {
  if (!canOpenOverview(actor)) throw new AccessDenied();
  if (!z.uuid().safeParse(id).success) throw new WorkflowError('请选择产品。', 422);
  const [head] = await db
    .select({ p: products, draft: productDraft })
    .from(products)
    .leftJoin(productDraft, eq(products.id, productDraft.productId))
    .where(and(eq(products.id, id), eq(products.archived, false)));
  if (!head) throw new WorkflowError('产品目录有更新，请刷新后重新选择。', 404);
  const { p, draft } = head;
  const rows = await db
    .select({ v: versions, by: sql<string>`coalesce(${authUser.name},'系统')` })
    .from(versions)
    .leftJoin(authUser, eq(authUser.id, versions.actor))
    .where(eq(versions.productId, id))
    .orderBy(desc(versions.revision));
  if (rows[0]?.v.revision !== p.revision) throw new StaleWriteError('产品已更新，请重新打开。');
  const people = (await roster(db)).map((r) => [r.id, r.name]);
  return {
    id,
    year: p.year,
    revision: p.revision,
    details: rows[0].v.snapshot,
    people,
    source: p.sourceDocument,
    draft: draft?.document ?? null,
    token: draft?.token ?? null,
    history: rows.map(({ v, by }) => ({
      version: v.revision,
      at: v.savedAt,
      by,
      summary: v.summary,
      value: unpack(v),
    })),
  };
}
async function currentDocument(db: Database, p: Product) {
  const [row] = await db
    .select()
    .from(versions)
    .where(and(eq(versions.productId, p.id), eq(versions.revision, p.revision)));
  return unpack(row);
}
function checkInfo(state: Catalog, info: ProductDetails, year: number, previous?: Product) {
  const rule = state.rules.find((r) => r.scope === 'format' && r.id === info.ruleId);
  const series = state.rules.find((r) => r.scope === 'series' && r.name === info.series);
  const old = previous?.details;
  const retained =
    old &&
    old.ruleId === info.ruleId &&
    old.format === info.format &&
    old.series === info.series &&
    old.stem === info.stem &&
    old.manual === info.manual;
  if (
    !retained &&
    (!rule || !series || rule.name !== info.format || (!info.manual && stemFor(series, rule) !== info.stem))
  )
    throw new WorkflowError('请检查课程系列、班型及编号，或恢复自动编号。', 422);
  if (info.planned && !rule?.hasClasses)
    throw new WorkflowError('该班型未启用计划开班数。请核对编号对应表。', 422);
  if (
    info.owners.some((id) => !state.admins.some((p) => p.id === id)) ||
    new Set(info.owners).size !== info.owners.length
  )
    throw new WorkflowError('负责人只能从总管理员中选择。', 422);
  if (state.products.some((p) => p.id !== previous?.id && p.year === year && p.details.stem === info.stem))
    throw new WorkflowError('编号已存在，请查看已有产品或修改编号。', 409);
}
async function checkDocument(db: Database, state: Catalog, doc: ProductDocument, p: Product) {
  checkInfo(state, doc.info, p.year, p);
  if (doc.runs.length && (!state.rules.find((r) => r.id === doc.info.ruleId)?.hasClasses || doc.info.planned))
    throw new WorkflowError('请先取消班别划分，再切换到不分班的班型。', 422);
  try {
    validateBody(doc);
  } catch (e) {
    throw new WorkflowError(e instanceof Error ? e.message : '请检查课程内容。', 422);
  }
  const people = new Set((await roster(db)).map((r) => r.id));
  for (const run of doc.runs.length ? doc.runs : [null]) {
    const e = effective(doc, run?.id).enroll;
    for (const k of leads)
      if (e[k].some((id: string) => !people.has(id)) || new Set(e[k]).size !== e[k].length)
        throw new WorkflowError('请从当前名册中选择招生负责人。', 422);
  }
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
    async function record(
      targetYear: number,
      details: ProductDetails,
      summary: string,
      body?: (typeof versions.$inferInsert)['body'],
      previous?: Product,
    ) {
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
      await db.insert(versions).values({
        productId: id,
        revision,
        snapshot: details,
        body,
        actor: actor.id,
        summary,
      });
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
      const hasClasses = a.scope === 'format' && (a.hasClasses ?? old?.hasClasses ?? false);
      if (old?.hasClasses && !hasClasses) {
        const [used] = await db
          .select({ id: products.id })
          .from(products)
          .innerJoin(
            versions,
            and(eq(products.id, versions.productId), eq(products.revision, versions.revision)),
          )
          .leftJoin(productDraft, eq(products.id, productDraft.productId))
          .where(
            and(
              eq(products.archived, false),
              sql`(
            (${versions.snapshot}->>'ruleId'=${old.id} and (jsonb_array_length(${versions.body}->'runs')>0 or coalesce(${versions.snapshot}->>'planned','')<>''))
            or (${productDraft.document}->'info'->>'ruleId'=${old.id} and (jsonb_array_length(${productDraft.document}->'runs')>0 or coalesce(${productDraft.document}->'info'->>'planned','')<>'')))`,
            ),
          )
          .limit(1);
        if (used) throw new WorkflowError('该班型的生效版或草稿已有开班计划，请先处理相关产品。', 409);
      }
      const values = { scope: a.scope, name: a.name, code: a.code, hasClasses };
      if (!old) await db.insert(rules).values(values);
      else if (old.code !== a.code || old.name !== a.name || old.hasClasses !== hasClasses)
        await db
          .update(rules)
          .set({ ...values, revision: old.revision + 1 })
          .where(eq(rules.id, old.id));
    } else if (a.kind === 'create') {
      if (!state.years.includes(a.year)) throw new WorkflowError('请先新增该年度。', 422);
      checkInfo(state, a.info, a.year);
      await record(a.year, a.info, '首次建档');
    } else if (a.kind === 'copy') {
      if (new Set(a.items.map((i) => i.id)).size !== a.items.length)
        throw new WorkflowError('请勿重复选择同一门产品。', 422);
      for (const item of a.items) {
        const p = get(item);
        if (p.year === a.year) throw new WorkflowError('请选择其他年度。', 422);
        const live = await currentDocument(db, p);
        // 两个复制入口都从完整生效快照复制，保留各班日期和合班关系。
        const { info, ...body } = live;
        await record(
          a.year,
          {
            ...p.details,
            stem: item.stem,
            manual: p.details.manual || item.stem !== p.details.stem,
            status: '草稿',
          },
          '复制自 ' + p.year + ' 年',
          body,
        );
      }
    } else {
      const p = get(a);
      selected = p.id;
      const [draft] = await db.select().from(productDraft).where(eq(productDraft.productId, p.id));
      if ((draft?.token ?? null) !== a.token)
        throw new StaleWriteError('草稿已由其他窗口更新。请保留你的修改，重新打开产品后核对。');
      const live = await currentDocument(db, p);
      const drop = () => db.delete(productDraft).where(eq(productDraft.productId, p.id));
      if (a.kind === 'discard') await drop();
      else if (a.kind === 'publish') {
        if (!draft) throw new WorkflowError('没有待更新的草稿。', 422);
        const doc = draft.document;
        await checkDocument(db, state, doc, p);
        if (!equal(live, doc)) {
          const { info, ...body } = doc;
          const changes = names(live, doc);
          if (!equal(live.runs, doc.runs)) changes.push('班别档案');
          await record(p.year, info, '更新' + changes.join('、'), body, p);
        }
        await drop();
      } else {
        let doc: ProductDocument;
        if (a.kind === 'removeRun') {
          const before = draft?.document ?? live;
          if (!before.runs.some((r) => r.id === a.run))
            throw new StaleWriteError('班别已变动，请重新打开核对。');
          doc = removeRun(before, a.run) as ProductDocument;
        } else if (a.kind === 'restore') {
          const [v] = await db
            .select()
            .from(versions)
            .where(and(eq(versions.productId, p.id), eq(versions.revision, a.target)));
          if (!v || a.target >= p.revision) throw new WorkflowError('请选择已有的历史版本。', 422);
          doc = unpack(v);
          // 历史快照保留原名。系统预置班型只改过名称时，恢复的内容使用同编号的新名称。
          const format = state.rules.find((r) => r.scope === 'format' && r.id === doc.info.ruleId);
          if (
            format &&
            ['冲刺大班', '多对一班'].includes(doc.info.format) &&
            ['冲刺班', '多对一'].includes(format.name)
          )
            doc.info = { ...doc.info, format: format.name };
        } else {
          doc = a.document;
          const before = draft?.document ?? live;
          if (
            before.runs.some((r, i) => doc.runs[i]?.id !== r.id || doc.runs[i]?.num !== r.num) ||
            doc.runs.length > before.runs.length + 1
          )
            throw new WorkflowError('班别顺序有变，请重新打开产品。', 422);
        }
        await checkDocument(db, state, doc, p);
        if (equal(live, doc)) await drop();
        else if (!equal(draft?.document, doc)) {
          const values = {
            document: doc,
            actor: actor.id,
            token: crypto.randomUUID(),
            savedAt: new Date(),
          };
          await db
            .insert(productDraft)
            .values({ productId: p.id, ...values })
            .onConflictDoUpdate({
              target: productDraft.productId,
              set: values,
            });
        }
      }
    }
    return {
      catalog: await readProducts(db, actor),
      selected,
      editor:
        selected && (a.kind !== 'copy' || a.items.length === 1)
          ? await productDocument(db, actor, selected)
          : undefined,
    };
  });
}
