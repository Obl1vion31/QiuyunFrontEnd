import {lockPerformanceClose} from '../../../../db/performance-delay';
import type { APIRoute } from 'astro';
import { getDb } from '../../../../db/client';
import { lockSchedule, delayReasonSubmissionSchema, saveDelayReason } from '../../../../db/schedule-workflow';
import { workflowErrorResponse, workflowForm } from '../../../../db/workflow-api';
export const prerender = false;
export const POST: APIRoute = async ({ params, request, url, locals }) => {
  try {
    const input = await workflowForm(request, url, delayReasonSubmissionSchema);
    if (input.error) return input.error;
    await getDb().transaction(async transaction => {
      await lockPerformanceClose(transaction, true);
      const schedule = await lockSchedule(transaction, params.id!);
      const rows='dailyReasons' in input.data! ? input.data!.dailyReasons : [input.data!];
      for(const row of rows)await saveDelayReason(transaction, schedule, row, locals.user!);
    });
    return Response.json({ ok: true });
  } catch (error) { return workflowErrorResponse(error); }
};
