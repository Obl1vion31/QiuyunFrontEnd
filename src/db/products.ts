import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { canOpenOverview } from '../auth/overview';
import { AccessDenied, type OperationsUser } from '../auth/permissions';
import {
  productName,
  productVisibility,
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
  productDraft,
  courseProduct as products,
  productYear as years,
  productCodeOption as rules,
  productVersion as versions,
} from './schema';
import { StaleWriteError, WorkflowError } from './schedule-workflow';

import { businessDate } from '../scripts/business-date';
import { documentSchema, withQuestionHeaders, type ProductDocument } from '../data/product-document';
import { sourceItems } from '../components/products/composition.js';
import { emptyBody, eq as equal, names } from '../components/products/model.js';
import { publicationHoursIssue, validateBody } from '../components/products/validate.js';
import { removeRun, effective } from '../components/products/batch.js';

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
const catalogReference = {
  ...expected,
  previousVisibility: z.enum(productVisibility),
};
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
    kind: z.literal('create'),
    year,
    info: documentSchema.options[0].shape.info,
  }),
  z.strictObject({
    kind: z.literal('draft'),
    compact: z.boolean().optional(),
    ...expected,
    document: documentSchema,
  }),
  z.strictObject({
    kind: z.literal('removeRun'),
    ...expected,
    run: z.string().min(1).max(80),
  }),
  z.strictObject({ kind: z.literal('publish'), ...expected }),
  z.strictObject({
    kind: z.literal('visibility'),
    ...catalogReference,
    visibility: z.enum(['已上线', '已下线']),
  }),
  z.strictObject({ kind: z.literal('archive'), ...catalogReference }),
  z.strictObject({
    kind: z.literal('undoArchive'),
    id: z.uuid(),
    stamp: z.iso.datetime(),
  }),
  z.strictObject({ kind: z.literal('discard'), ...expected }),
  z.strictObject({
    kind: z.literal('restore'),
    ...expected,
    target: z.int().min(10),
  }),
  z.strictObject({
    kind: z.literal('copy'),
    year,
    items: z.array(z.strictObject({ ...catalogReference, stem: key })).min(1),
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
export async function readProducts(
  db: Database,
  actor: OperationsUser,
  reopenedYear?: number,
): Promise<Catalog> {
  if (!canOpenOverview(actor)) throw new AccessDenied();
  const [available, options, rows, admins] = await Promise.all([
    db
      .select({
        year: years.year,
        hasRemoved: sql<boolean>`coalesce(bool_or(${products.archived}), false)`,
      })
      .from(years)
      .leftJoin(products, eq(products.year, years.year))
      .groupBy(years.year)
      .orderBy(desc(years.year)),
    db.select().from(rules).orderBy(asc(rules.scope), asc(rules.code)),
    db
      .select({
        id: products.id,
        year: products.year,
        revision: products.revision,
        details: versions.snapshot,
        visibility: products.visibility,
        token: productDraft.token,
        runs: sql<{ name: string }[]>`coalesce(${versions.body}->'runs','[]'::jsonb)`,
        hasDraft: sql<boolean>`${productDraft.productId} is not null`,
      })
      .from(products)
      .innerJoin(versions, and(eq(versions.productId, products.id), eq(products.revision, versions.revision)))
      .leftJoin(productDraft, eq(productDraft.productId, products.id))
      .where(eq(products.archived, false))
      .orderBy(asc(products.code)),
    managers(db),
  ]);
  // 年度是归档产品的外键，删空时隐藏目录行，撤销无需重建。主动新增的空年度仍可填写。
  const current = Number(businessDate(new Date()).slice(0, 4));
  const visible = new Set([current, current + 1, reopenedYear, ...rows.map((p) => p.year)]);
  return {
    years: available.filter((r) => !r.hasRemoved || visible.has(r.year)).map((r) => r.year),
    rules: options,
    products: rows,
    admins,
  };
}

function unpack(row: typeof versions.$inferSelect) {
  return withQuestionHeaders({
    info: row.snapshot,
    ...(row.body ?? emptyBody()),
  } as ProductDocument);
}
// 只有打开引用选择器才查。只返回生效版的可选项目，不传草稿正文、价格或历史。
export async function productSources(db: Database, actor: OperationsUser) {
  if (!canOpenOverview(actor)) throw new AccessDenied();
  const rows = await db
    .select({
      id: products.id,
      year: products.year,
      v: versions,
      draft: productDraft.productId,
    })
    .from(products)
    .innerJoin(versions, and(eq(versions.productId, products.id), eq(products.revision, versions.revision)))
    .leftJoin(productDraft, eq(productDraft.productId, products.id))
    .where(eq(products.archived, false))
    .orderBy(desc(products.year), asc(products.code));
  return rows.flatMap(({ id, year, v, draft }) => {
    const doc = unpack(v);
    return (doc.runs.length ? doc.runs : [null]).flatMap((run) => {
      const title = productName(doc.info) + (run ? ' · ' + run.name : '');
      const items = sourceItems(effective(doc, run?.id), {
        pid: id,
        run: run?.id,
        title: year + ' 年 ' + title,
        rev: v.revision,
      });
      return items.length
        ? [
            {
              id,
              title,
              year,
              revision: v.revision,
              run: run?.id,
              hasDraft: !!draft,
              items,
            },
          ]
        : [];
    });
  });
}
export async function productDocument(db: Database, actor: OperationsUser, id: string) {
  if (!canOpenOverview(actor)) throw new AccessDenied();
  if (!z.uuid().safeParse(id).success) throw new WorkflowError('请选择产品。', 422);
  const [head] = await db
    .select({
      year: products.year,
      revision: products.revision,
      visibility: products.visibility,
      draft: productDraft,
    })
    .from(products)
    .leftJoin(productDraft, eq(products.id, productDraft.productId))
    .where(and(eq(products.id, id), eq(products.archived, false)));
  if (!head) throw new WorkflowError('产品目录有更新，请刷新后重新选择。', 404);
  const { year, revision, visibility, draft } = head;
  const rows = await db
    .select({ v: versions, by: sql<string>`coalesce(${authUser.name},'系统')` })
    .from(versions)
    .leftJoin(authUser, eq(authUser.id, versions.actor))
    .where(eq(versions.productId, id))
    .orderBy(desc(versions.revision));
  if (rows[0]?.v.revision !== revision) throw new StaleWriteError('产品已更新，请重新打开。');

  return {
    id,
    year,
    revision,
    visibility,
    details: rows[0].v.snapshot,
    draft: draft ? withQuestionHeaders(draft.document) : null,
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
  if (
    info.owners.some((id) => !state.admins.some((p) => p.id === id)) ||
    new Set(info.owners).size !== info.owners.length
  )
    throw new WorkflowError('负责人只能从总管理员中选择。', 422);
  if (state.products.some((p) => p.id !== previous?.id && p.year === year && p.details.stem === info.stem))
    throw new WorkflowError('编号已存在，请查看已有产品或修改编号。', 409);
}
// 旧页面可能仍带有招生和日期表单。禁止它在新版保存时改写这些已移出的字段。
function checkLegacyFields(before: ProductDocument, next: ProductDocument) {
  function previousFields(doc: ProductDocument) {
    if ('byRun' in doc.overview && 'byRun' in doc.enroll) {
      const { overview, enroll } = doc;
      return doc.runs.map((r) => ({
        planned: r.planned,
        enroll: enroll.byRun[r.id],
        start: overview.byRun[r.id]?.start,
        end: overview.byRun[r.id]?.end,
      }));
    }
    if (!('byRun' in doc.overview))
      return [
        {
          planned: doc.info.planned,
          enroll: doc.enroll,
          start: doc.overview.start,
          end: doc.overview.end,
        },
      ];
    return [];
  }
  const old = previousFields(before);
  const changed = previousFields(next).some((row, i) =>
    old[i] ? !equal(row, old[i]) : !old.some((source) => equal(row, { ...source, planned: undefined })),
  );
  if (changed || before.info.status !== next.info.status || (next.runs.length && next.info.planned))
    throw new WorkflowError('产品填写项已调整，请刷新后再试。', 422);
}
function checkDocument(state: Catalog, doc: ProductDocument, p: Product) {
  checkInfo(state, doc.info, p.year, p);
  try {
    validateBody(doc);
  } catch (e) {
    throw new WorkflowError(e instanceof Error ? e.message : '请检查课程内容。', 422);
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
    const checked = (
      a: z.infer<typeof source> & {
        token: string | null;
        previousVisibility: Product['visibility'];
      },
    ) => {
      const p = get(a);
      if (p.visibility !== a.previousVisibility || p.token !== a.token)
        throw new StaleWriteError('产品状态或草稿已更新，请刷新后核对。');
      return p;
    };
    let selected: string | undefined;
    let archivedAt: Date | undefined;
    const pendingCodes = new Set<string>();
    async function reserve(targetYear: number, details: ProductDetails, previous?: Product) {
      const code = details.stem + '-' + targetYear;
      if (
        pendingCodes.has(code) ||
        state.products.some(
          (p) => p.id !== previous?.id && p.year === targetYear && p.details.stem === details.stem,
        )
      )
        throw new WorkflowError('编号 ' + code + ' 已存在，请查看已有产品或修改编号。');
      pendingCodes.add(code);
      const [unavailable] = await db
        .select({ id: products.id, at: products.archivedAt })
        .from(products)
        .where(and(eq(products.archived, true), eq(products.code, code)));
      if (unavailable) {
        if (!unavailable.at || Date.now() - unavailable.at.getTime() < 5000)
          throw new WorkflowError('该编号暂不可用，请稍后重试或修改编号。', 409);
        // 撤销期结束后，仅在编号再次使用时让出唯一键。被移除的快照仍保留原编号。
        await db
          .update(products)
          .set({ code: 'archived:' + unavailable.id })
          .where(eq(products.id, unavailable.id));
      }
      if (!state.years.includes(targetYear)) {
        await db.insert(years).values({ year: targetYear }).onConflictDoNothing();
        state.years.push(targetYear);
      }
      return code;
    }
    async function record(
      targetYear: number,
      details: ProductDetails,
      summary: string,
      body?: (typeof versions.$inferInsert)['body'],
      previous?: Product,
    ) {
      const code = await reserve(targetYear, details, previous);
      const revision = previous ? previous.revision + 1 : 10;
      let id = previous?.id;
      if (id) await db.update(products).set({ revision, code }).where(eq(products.id, id));
      else {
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
      await db.insert(years).values({ year: a.year }).onConflictDoNothing();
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
    } else if (a.kind === 'create') {
      if (!state.years.includes(a.year)) {
        const [existing] = await db.select().from(years).where(eq(years.year, a.year));
        if (!existing) throw new WorkflowError('请先新增该年度。', 422);
      }
      if (a.info.planned || a.info.status !== '草稿')
        throw new WorkflowError('产品档案已调整，请刷新后再试。', 422);
      checkInfo(state, a.info, a.year);
      await record(a.year, a.info, '首次建档');
    } else if (a.kind === 'copy') {
      if (new Set(a.items.map((i) => i.id)).size !== a.items.length)
        throw new WorkflowError('请勿重复选择同一门产品。', 422);
      for (const item of a.items) {
        const p = checked(item);
        if (p.year === a.year) throw new WorkflowError('请选择其他年度。', 422);
        const renumber = (info: ProductDetails) =>
          item.stem !== p.details.stem && info.stem === p.details.stem
            ? { ...info, stem: item.stem, manual: true }
            : info;
        const code = await reserve(a.year, renumber(p.details));
        // 在同一事务中复制保存过的全部快照与当前草稿。年份由目录提供，正文中的年份保留。
        const [original] = await db
          .select({ source: products.sourceDocument })
          .from(products)
          .where(eq(products.id, p.id));
        const [created] = await db
          .insert(products)
          .values({
            year: a.year,
            code,
            revision: p.revision,
            visibility: p.visibility,
            sourceDocument: original.source,
          })
          .returning({ id: products.id });
        const history = await db.select().from(versions).where(eq(versions.productId, p.id));
        await db.insert(versions).values(
          history.map((row) => ({
            ...row,
            productId: created.id,
            snapshot: renumber(row.snapshot),
          })),
        );
        if (p.token) {
          const [draft] = await db.select().from(productDraft).where(eq(productDraft.productId, p.id));
          await db.insert(productDraft).values({
            ...draft,
            productId: created.id,
            token: crypto.randomUUID(),
            document: {
              ...draft.document,
              info: renumber(draft.document.info),
            },
          });
        }
        selected = created.id;
      }
    } else if (a.kind === 'archive') {
      const p = checked(a);
      archivedAt = new Date();
      await db.update(products).set({ archived: true, archivedAt }).where(eq(products.id, p.id));
    } else if (a.kind === 'undoArchive') {
      const [row] = await db
        .select()
        .from(products)
        .where(and(eq(products.id, a.id), eq(products.archived, true)));
      // 客户端从收到成功响应起展示 5 秒，给正在传输的撤销请求预留往返时间。
      if (
        !row?.archivedAt ||
        row.archivedAt.toISOString() !== a.stamp ||
        Date.now() - row.archivedAt.getTime() > 30000 ||
        row.code.startsWith('archived:')
      )
        throw new StaleWriteError('本次删除已失效或编号已被占用，请刷新目录核对。');
      await db.update(products).set({ archived: false, archivedAt: null }).where(eq(products.id, row.id));
    } else if (a.kind === 'visibility') {
      const p = checked(a);
      if (a.visibility === '已上线' && p.hasDraft) throw new WorkflowError('请先更新版本，再上线产品。', 409);
      if ((p.visibility === '已上线') === (a.visibility === '已上线'))
        throw new WorkflowError('请刷新并核对上线状态。', 409);
      await db.update(products).set({ visibility: a.visibility }).where(eq(products.id, p.id));
      selected = p.id;
    } else {
      const p = get(a);
      selected = p.id;
      const [draft] = await db.select().from(productDraft).where(eq(productDraft.productId, p.id));
      if (draft) withQuestionHeaders(draft.document);
      if ((draft?.token ?? null) !== a.token)
        throw new StaleWriteError('草稿已由其他窗口更新。请保留你的修改，重新打开产品后核对。');
      const live = await currentDocument(db, p);
      const drop = () => db.delete(productDraft).where(eq(productDraft.productId, p.id));
      if (a.kind === 'discard') await drop();
      else if (a.kind === 'publish') {
        if (!draft) throw new WorkflowError('没有待更新的草稿。', 422);
        const doc = draft.document;
        checkDocument(state, doc, p);
        const issue = publicationHoursIssue(doc);
        if (issue) throw new WorkflowError(issue, 422);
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
          checkLegacyFields(before, doc);
        }
        checkDocument(state, doc, p);
        let savedToken: string | null = draft?.token ?? null;
        if (equal(live, doc)) {
          await drop();
          savedToken = null;
        } else if (!equal(draft?.document, doc)) {
          const values = {
            document: doc,
            actor: actor.id,
            token: crypto.randomUUID(),
            savedAt: new Date(),
          };
          savedToken = values.token;
          await db
            .insert(productDraft)
            .values({ productId: p.id, ...values })
            .onConflictDoUpdate({
              target: productDraft.productId,
              set: values,
            });
        }
        // 同一事务内已锁定目录并校对版本。存草稿不改变生效内容，复用刚读取的目录与客户端版本历史。
        if (a.kind === 'draft' && a.compact) {
          p.token = savedToken;
          p.hasDraft = savedToken !== null;
          return {
            catalog: state,
            selected,
            editor: {
              id: p.id,
              year: p.year,
              revision: p.revision,
              details: p.details,
              token: savedToken,
              draft: savedToken ? doc : null,
              visibility: p.visibility,
            },
          };
        }
      }
    }
    return {
      catalog: await readProducts(db, actor, a.kind === 'year' ? a.year : undefined),
      archivedAt,
      selected,
      editor:
        selected && (a.kind !== 'copy' || a.items.length === 1)
          ? await productDocument(db, actor, selected)
          : undefined,
    };
  });
}
