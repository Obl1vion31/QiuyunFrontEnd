import {unsafeSubmissionMessage} from '../../../../../db/business-messages';
import type { APIRoute } from 'astro';
import { copyAnnualPlanSchema } from '../../../../../db/annual-plan';
import { copyAnnualYear } from '../../../../../db/annual-plan-storage';
import { getDb } from '../../../../../db/client';
export const prerender = false;
export const POST: APIRoute = async ({ params, request, url, locals }) => {
  if (request.headers.get('origin') !== url.origin) return Response.json({ message: unsafeSubmissionMessage }, { status: 403 });
  let payload: unknown;
  try { payload = await request.json(); } catch { return Response.json({ message: '请求必须使用有效 JSON。' }, { status: 400 }); }
  const sourceYear = Number(params.year);
  const parsed = copyAnnualPlanSchema.safeParse(payload);
  if (!parsed.success || !Number.isInteger(sourceYear) || sourceYear < 2000 || sourceYear > 9999 || sourceYear === parsed.data.targetYear) {
    return Response.json({ message: '请选择与来源不同的有效目标年度。' }, { status: 422 });
  }
  try {
    const result = await copyAnnualYear(getDb(), sourceYear, parsed.data.targetYear, locals.operationsUser ?? 'unknown');
    if (result.kind === 'missing') return Response.json({ message: '来源年度还没有可复制的规划行。' }, { status: 404 });
    if (result.kind === 'invalid') return Response.json({ message: '来源规划存在无效区间，请先检查后再复制。' }, { status: 409 });
    return Response.json({ ok: true, year: parsed.data.targetYear, count: result.count }, { status: 201 });
  } catch (error) {
    if((error as {code?: string}).code==='23505') return Response.json({message:'有同名的规划无法区分，请先给它们改名。没有复制任何内容。'},{status:409});
    console.error('annual plan year copy failed', error);
    return Response.json({ message: '数据库暂时不可用，请稍后重试。' }, { status: 503 });
  }
};
