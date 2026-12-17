import type { APIRoute } from 'astro';
import { companyInput, saveCompany } from '../../db/company';
import { getDb } from '../../db/client';
import { accountConflict } from '../../auth/identifiers';
import { workflowErrorResponse } from '../../db/workflow-api';

export const prerender = false;
export const POST: APIRoute = async ({ request, url, locals }) => {
  if (request.headers.get('origin') !== url.origin)
    return Response.json({ message: '拒绝跨站操作。' }, { status: 403 });
  const parsed = companyInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ message: '请检查姓名、岗位和各项资料是否完整。' }, { status: 422 });
  try {
    await saveCompany(getDb(), locals.user!, parsed.data);
    return Response.json({ ok: true });
  } catch (error) {
    return workflowErrorResponse(accountConflict(error) ?? error);
  }
};
