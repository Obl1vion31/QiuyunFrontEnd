import type {APIRoute} from 'astro';
import {getDb} from '../../db/client';
import {changePerformance, parsePerformanceVersion, performanceMonth, performanceSubmissionSchema, readPerformance} from '../../db/performance';
import {unsafeSubmissionMessage} from '../../db/business-messages';
import {workflowErrorResponse} from '../../db/workflow-api';

export const prerender = false;

export const GET: APIRoute = async ({locals, url}) => {
  try {
    const params = url.searchParams;
    const version = parsePerformanceVersion(params.get('version'));
    return Response.json(await readPerformance(getDb(), locals.user, params.get('month') ?? performanceMonth(), params.get('staff') ?? undefined, undefined, version));
  } catch (error) {
    return workflowErrorResponse(error);
  }
};

export const POST: APIRoute = async ({locals, request, url}) => {
  if (request.headers.get('origin') !== url.origin) return Response.json({message: unsafeSubmissionMessage}, {status: 403});
  if (locals.user?.role !== 'admin') return Response.json({message: '需要管理员权限。'}, {status: 403});
  let body: unknown;
  try { body = await request.json(); }
  catch { return Response.json({message: '请求格式有误。'}, {status: 400}); }
  const input = performanceSubmissionSchema.safeParse(body);
  if (!input.success) return Response.json({message: input.error.issues[0]?.message ?? '请检查核算字段。'}, {status: 422});
  try { return Response.json(await changePerformance(getDb(), locals.user, input.data)); }
  catch (error) { return workflowErrorResponse(error); }
};
