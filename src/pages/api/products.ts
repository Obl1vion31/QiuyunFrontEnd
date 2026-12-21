import type { APIRoute } from 'astro';
import { productHistory, productInput, writeProducts } from '../../db/products';
import { getDb } from '../../db/client';
import { workflowErrorResponse } from '../../db/workflow-api';

export const prerender = false;
export const GET: APIRoute = async ({ locals, url }) => {
  try {
    return Response.json(await productHistory(getDb(), locals.user!, url.searchParams.get('id') ?? ''));
  } catch (error) {
    return workflowErrorResponse(error);
  }
};
export const POST: APIRoute = async ({ request, url, locals }) => {
  if (request.headers.get('origin') !== url.origin)
    return Response.json({ message: '拒绝跨站操作。' }, { status: 403 });
  const parsed = productInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json(
      { message: '请检查年份、课程和编号。编号仅支持英文、数字及中间的连字符。' },
      { status: 422 },
    );
  try {
    return Response.json(await writeProducts(getDb(), locals.user!, parsed.data));
  } catch (error) {
    return workflowErrorResponse(error);
  }
};
