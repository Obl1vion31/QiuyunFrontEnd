import type { APIRoute } from 'astro';
import { getDb } from '../../db/client';
import { bookingInput, saveBooking, annualGroups } from '../../db/schedule-bookings';
import { workflowErrorResponse } from '../../db/workflow-api';
import { monthSchema } from '../../db/monthly-private';
export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const parsed = bookingInput.safeParse(await request.json());
    if (!parsed.success) return Response.json({ message: '请核对标题、日期和分类。' }, { status: 422 });
    await saveBooking(getDb(), parsed.data, locals.user!.username);
    return Response.json({ ok: true });
  } catch (error) {
    return workflowErrorResponse(error);
  }
};
export const GET: APIRoute = async ({ url }) => {
  try {
    const month = monthSchema.safeParse(url.searchParams.get('month'));
    if (!month.success) return Response.json({ message: '日期无效。' }, { status: 422 });
    const groups = await annualGroups(getDb(), month.data);
    return Response.json({
      groups: groups.map(({ id, subjectId, categoryId, name }) => ({ id, subjectId, categoryId, name })),
    });
  } catch (error) {
    return workflowErrorResponse(error);
  }
};
