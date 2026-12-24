import type { APIRoute } from 'astro';
import { productSources, productDocument, productInput, writeProducts } from '../../db/products';
import { getDb } from '../../db/client';
import { workflowErrorResponse } from '../../db/workflow-api';

export const prerender = false;
export const GET: APIRoute = async ({ locals, url }) => {
  try {
    if (url.searchParams.has('composition'))
      return Response.json(await productSources(getDb(), locals.user!), {
        headers: { 'Cache-Control': 'private, no-store' },
      });
    const doc = await productDocument(getDb(), locals.user!, url.searchParams.get('id') ?? '');
    return Response.json(
      url.searchParams.has('document')
        ? doc
        : doc.history.map((v) => ({
            revision: v.version,
            details: v.value.info,
            savedAt: v.at,
            author: v.by,
            summary: v.summary,
          })),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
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
      { message: '请检查产品编号、班别、课件及价格格式，旧页面请刷新后再试。' },
      { status: 422 },
    );
  try {
    return Response.json(await writeProducts(getDb(), locals.user!, parsed.data));
  } catch (error) {
    return workflowErrorResponse(error);
  }
};
