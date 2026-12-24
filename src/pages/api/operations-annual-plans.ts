import {validAnnualTargets} from '../../db/annual-products';
import {unsafeSubmissionMessage} from '../../db/business-messages';
import {subjectLabel, effectiveCategoryName} from '../../db/content-config';
import type { APIRoute } from 'astro';
import {appendedAnnualPosition} from '../../db/annual-plan-order';
import { checkProjectDates, lockAnnualPlanWrites } from '../../db/annual-plan-storage';
import { and, eq } from 'drizzle-orm';
import {
  annualPlanIssues,
  buildAnnualPlanSnapshot,
  annualPlanBlockValues,
  createAnnualPlanSchema,
  diffAnnualPlanSnapshots,
} from '../../db/annual-plan';
import { getDb } from '../../db/client';
import {
  operationsAnnualPlan,
  operationsAnnualPlanBlock,
  operationsAnnualPlanLink,
  operationsAnnualPlanVersion,
  operationsCategory,
  operationsSubject,
  operationsSubjectCategory,
} from '../../db/schema';

export const prerender = false;

export const POST: APIRoute = async ({ request, url, locals }) => {
  if (request.headers.get('origin') !== url.origin) return new Response(unsafeSubmissionMessage, { status: 403 });
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ message: '请求必须使用有效 JSON。' }, { status: 400 });
  }
  const result = createAnnualPlanSchema.safeParse(payload);
  if (!result.success) {
    return Response.json({ message: '请检查标记的字段。', fields: annualPlanIssues(result.error.issues) }, { status: 422 });
  }

  try {
    const created = await getDb().transaction(async (transaction) => {
      await lockAnnualPlanWrites(transaction);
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
      if(!await validAnnualTargets(transaction,result.data,subjectName))return {kind:'invalid-products' as const};
      if (await checkProjectDates(transaction, result.data)) return { kind: 'date-overlap' as const };
      result.data.sortOrder=await appendedAnnualPosition(transaction,result.data.year,result.data.sectionKey);
      const snapshot = buildAnnualPlanSnapshot(result.data, { subjectName, categoryName });
      const [plan] = await transaction.insert(operationsAnnualPlan).values({
        year: result.data.year,
        sectionKey: result.data.sectionKey,
        sectionLabel: result.data.sectionLabel,
        subjectId: result.data.subjectId,
        rowName: result.data.rowName,
        promotionKind:result.data.promotionKind??null,productTargets:result.data.productTargets??null,
        categoryId: result.data.categoryId,
        note: result.data.note,
        sortOrder: result.data.sortOrder,
        isActive: result.data.isActive,
        countsTowardPromotion: snapshot.row.countsTowardPromotion,
      }).returning({ id: operationsAnnualPlan.id });
      if (result.data.blocks.length) {
        await transaction.insert(operationsAnnualPlanBlock).values(snapshot.blocks.map(block => annualPlanBlockValues(plan.id, block)));
      }
      if (result.data.links.length) {
        await transaction.insert(operationsAnnualPlanLink).values(result.data.links.map((link) => ({
          planId: plan.id,
          label: link.label,
          url: link.url,
          sortOrder: link.sortOrder,
        })));
      }
      await transaction.insert(operationsAnnualPlanVersion).values({
        planId: plan.id,
        versionNumber: 0,
        snapshot,
        changeSummary: result.data.changeSummary || '创建规划行',
        diffSummary: diffAnnualPlanSnapshots(null, snapshot),
        changedByLabel: locals.operationsUser ?? 'unknown',
      });
      return { kind: 'created' as const, id: plan.id };
    });
    if (created.kind === 'date-overlap') return Response.json({message:'这个项目在其他年表已安排了相同日期，请先核对时间。'},{status:409});
    if (created.kind === 'invalid-products') return Response.json({message:'产品、班别或帖子分类有变动，请刷新后重新选择。'},{status:422});
    if (created.kind === 'invalid-context') {
      return Response.json({ message: '学科或帖子分类关系无效。' }, { status: 422 });
    }
    return Response.json({ ok: true, id: created.id, version: 0 }, { status: 201 });
  } catch (error) {
    const postgresError = error as { code?: string };
    if (postgresError.code === '23505') {
      return Response.json({ message: '该年度和分区中已经存在同名规划行。' }, { status: 409 });
    }
    console.error('annual plan row insert failed', error);
    return Response.json({ message: '数据库暂时不可用，请稍后重试。' }, { status: 503 });
  }
};
