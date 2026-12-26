import { getDb } from '../../db/client';
import { readExams, writeExams, input } from '../../db/exam-events';
import { workflowErrorResponse } from '../../db/workflow-api';
import { effectiveBusinessPermissions } from '../../auth/business-permissions';
import type { APIRoute } from 'astro';
export const GET: APIRoute = async () => Response.json(await readExams(getDb()));
export const POST: APIRoute = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin)
    return Response.json({ message: '请重新打开页面。' }, { status: 403 });
  const parsed = input.safeParse(await request.json().catch(()=>null));
  if (!parsed.success) return Response.json({ message: '请核对名称、日期和官方链接。' }, { status: 422 });
  const db = getDb(),
    permissions = await effectiveBusinessPermissions(db, locals.user!);
  if (permissions[parsed.data.action === 'book' ? 'schedule.create' : 'annual.edit'] !== 'direct')
    return Response.json({ message: '当前账号不能直接保存，请联系管理员。' }, { status: 403 });
  try {
    await writeExams(db, parsed.data, locals.user!.username);
    return Response.json(await readExams(db));
  } catch (e) {
    return workflowErrorResponse(e);
  }
};
