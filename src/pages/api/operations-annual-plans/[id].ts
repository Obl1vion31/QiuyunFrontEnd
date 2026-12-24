import {validAnnualTargets} from '../../../db/annual-products';
import {unsafeSubmissionMessage} from '../../../db/business-messages';
import {subjectLabel, effectiveCategoryName} from '../../../db/content-config';
import type { APIRoute } from 'astro';
import {annualOrderFingerprint, readAnnualOrder, appendedAnnualPosition} from '../../../db/annual-plan-order';
import { lockAnnualPlanWrites } from '../../../db/annual-plan-storage';
import { and, eq } from 'drizzle-orm';
import {
  annualPlanIssues,
  buildAnnualPlanSnapshot,
  annualPlanBlockValues,
  diffAnnualPlanSnapshots,
  snapshotsEqual,
  updateAnnualPlanSchema,
} from '../../../db/annual-plan';
import { getDb } from '../../../db/client';
import {
  operationsAnnualPlan,
  operationsAnnualPlanBlock,
  operationsAnnualPlanLink,
  operationsAnnualPlanVersion,
  operationsCategory,
  operationsSubject,
  operationsSubjectCategory,
} from '../../../db/schema';

export const prerender = false;

export const PATCH: APIRoute = async ({ params, request, url, locals }) => {
  if (request.headers.get('origin') !== url.origin) return new Response(unsafeSubmissionMessage, { status: 403 });
  if (!params.id) return Response.json({ message: '缺少规划行编号。' }, { status: 400 });
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ message: '请求必须使用有效 JSON。' }, { status: 400 });
  }
  const result = updateAnnualPlanSchema.safeParse(payload);
  if (!result.success) {
    return Response.json({ message: '请检查标记的字段。', fields: annualPlanIssues(result.error.issues) }, { status: 422 });
  }

  try {
    const saved = await getDb().transaction(async (transaction) => {
      await lockAnnualPlanWrites(transaction);
      const [current] = await transaction.select({
        id: operationsAnnualPlan.id,
        targets: operationsAnnualPlan.productTargets,
        version: operationsAnnualPlan.currentVersionNumber,
        year:operationsAnnualPlan.year,sectionKey:operationsAnnualPlan.sectionKey,subjectId:operationsAnnualPlan.subjectId,sortOrder:operationsAnnualPlan.sortOrder,
      }).from(operationsAnnualPlan).where(eq(operationsAnnualPlan.id, params.id!)).limit(1);
      if (!current) return { kind: 'missing' as const };
      if (current.version !== result.data.expectedVersionNumber) {
        return { kind: 'conflict' as const, version: current.version };
      }

      let subjectName: string | null = null;
      let categoryName: string | null = null;
      if (result.data.subjectId) {
        const [subject] = await transaction.select({ name: subjectLabel(operationsSubject.name) })
          .from(operationsSubject).where(eq(operationsSubject.id, result.data.subjectId)).limit(1);
        if (!subject) return { kind: 'invalid-context' as const };
        subjectName = subject.name;
      }
      if (result.data.categoryId && result.data.subjectId) {
        const [category] = await transaction.select({ name: effectiveCategoryName(operationsSubjectCategory.subjectId,operationsCategory.id,operationsCategory.name) })
          .from(operationsSubjectCategory)
          .innerJoin(operationsCategory, eq(operationsSubjectCategory.categoryId, operationsCategory.id))
          .where(and(
            eq(operationsSubjectCategory.subjectId, result.data.subjectId),
            eq(operationsSubjectCategory.categoryId, result.data.categoryId),
          )).limit(1);
        if (!category) return { kind: 'invalid-context' as const };
        categoryName = category.name;
      }
      if(!await validAnnualTargets(transaction,result.data,subjectName,current.subjectId===result.data.subjectId?current.targets:null))return {kind:'invalid-products' as const};
      result.data.sortOrder=current.year===result.data.year&&current.sectionKey===result.data.sectionKey&&current.subjectId===result.data.subjectId?current.sortOrder:await appendedAnnualPosition(transaction,result.data.year,result.data.sectionKey);
      const nextSnapshot = buildAnnualPlanSnapshot(result.data, { subjectName, categoryName });
      const [previousVersion] = await transaction.select({ snapshot: operationsAnnualPlanVersion.snapshot })
        .from(operationsAnnualPlanVersion).where(and(
          eq(operationsAnnualPlanVersion.planId, current.id),
          eq(operationsAnnualPlanVersion.versionNumber, current.version),
        )).limit(1);
      if (previousVersion && snapshotsEqual(previousVersion.snapshot, nextSnapshot)) {
        return { kind: 'unchanged' as const, version: current.version };
      }

      // 拖动停用后页面不刷新。只有列表仍和用户看到的一致时，才更新这张表的排序凭据。
      const boardYear = Number(url.searchParams.get('boardYear'));
      const priorOrder = request.headers.get('X-Annual-Order');
      const orderRows = priorOrder && Number.isInteger(boardYear) && boardYear >= 2000 && boardYear <= 9999
        ? await readAnnualOrder(transaction, boardYear, current.sectionKey) : null;
      const sameOrder = orderRows && annualOrderFingerprint(orderRows) === priorOrder;

      const nextVersion = current.version + 1;
      const [updated] = await transaction.update(operationsAnnualPlan).set({
        year: result.data.year,
        sectionKey: result.data.sectionKey,
        sectionLabel: result.data.sectionLabel,
        subjectId: result.data.subjectId,
        rowName: result.data.rowName,
        promotionKind:result.data.promotionKind??null,productTargets:result.data.productTargets??null,
        categoryId: result.data.categoryId,
        courseName: null,
        note: result.data.note,
        sortOrder: result.data.sortOrder,
        isActive: result.data.isActive,
        countsTowardPromotion: nextSnapshot.row.countsTowardPromotion,
        currentVersionNumber: nextVersion,
        updatedAt: new Date(),
      }).where(and(
        eq(operationsAnnualPlan.id, current.id),
        eq(operationsAnnualPlan.currentVersionNumber, result.data.expectedVersionNumber),
      )).returning({ id: operationsAnnualPlan.id });
      if (!updated) return { kind: 'conflict' as const, version: current.version };

      await transaction.delete(operationsAnnualPlanBlock).where(eq(operationsAnnualPlanBlock.planId, current.id));
      await transaction.delete(operationsAnnualPlanLink).where(eq(operationsAnnualPlanLink.planId, current.id));
      if (result.data.blocks.length) {
        await transaction.insert(operationsAnnualPlanBlock).values(nextSnapshot.blocks.map(block => annualPlanBlockValues(current.id, block)));
      }
      if (result.data.links.length) {
        await transaction.insert(operationsAnnualPlanLink).values(result.data.links.map((link) => ({
          planId: current.id,
          label: link.label,
          url: link.url,
          sortOrder: link.sortOrder,
        })));
      }
      await transaction.insert(operationsAnnualPlanVersion).values({
        planId: current.id,
        versionNumber: nextVersion,
        snapshot: nextSnapshot,
        changeSummary: result.data.changeSummary || '调整周期规划',
        diffSummary: diffAnnualPlanSnapshots(previousVersion?.snapshot ?? null, nextSnapshot),
        changedByLabel: locals.operationsUser ?? 'unknown',
      });
      const fingerprint = sameOrder
        ? annualOrderFingerprint(await readAnnualOrder(transaction, boardYear, current.sectionKey))
        : undefined;
      return { kind: 'saved' as const, version: nextVersion, fingerprint };
    });

    if (saved.kind === 'missing') return Response.json({ message: '没有找到这条规划行。' }, { status: 404 });
    if (saved.kind === 'invalid-products') return Response.json({message:'产品、班别或帖子分类有变动，请刷新后重新选择。'},{status:422});
    if (saved.kind === 'invalid-context') return Response.json({ message: '学科或帖子分类关系无效。' }, { status: 422 });
    if (saved.kind === 'conflict') {
      return Response.json({ code:'STALE_WRITE', message: `规划行已更新到 V${saved.version}，请刷新后重试。` }, { status: 409 });
    }
    return Response.json({ ok: true, version: saved.version, fingerprint: saved.fingerprint, unchanged: saved.kind === 'unchanged' });
  } catch (error) {
    const postgresError = error as { code?: string };
    if (postgresError.code === '23505') {
      return Response.json({ message: '该年度和分区中已经存在同名规划行。' }, { status: 409 });
    }
    console.error('annual plan row update failed', error);
    return Response.json({ message: '数据库暂时不可用，请稍后重试。' }, { status: 503 });
  }
};
