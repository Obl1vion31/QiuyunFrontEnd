import type { APIRoute } from 'astro';
import { departmentPositions } from '../../data/company';
import { companyInput, updateJobDescription } from '../../db/company';
import { getDb } from '../../db/client';
import { workflowErrorResponse } from '../../db/workflow-api';
export const prerender = false;
export const POST: APIRoute = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin)
    return Response.json({ message: '拒绝跨站操作。' }, { status: 403 });
  const result = companyInput.safeParse(await request.json().catch(() => null));
  if (!result.success || result.data.kind !== 'position')
    return Response.json({ message: '请检查岗位资料。' }, { status: 422 });
  const position = result.data;
  const allowed = (['sales', 'delivery'] as const).some(
    (dept) => locals.access?.[dept] === 'admin' && departmentPositions[dept].some((key) => key === position.key),
  );
  if (!allowed) return Response.json({ message: '只能维护本部门岗位说明。' }, { status: 403 });
  try {
    await getDb().transaction((tx) => updateJobDescription(tx, locals.user!, position));
    return Response.json({ ok: true });
  } catch (error) {
    return workflowErrorResponse(error);
  }
};
