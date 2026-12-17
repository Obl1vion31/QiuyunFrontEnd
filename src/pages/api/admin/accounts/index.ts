import { unsafeSubmissionMessage } from '../../../../db/business-messages';
import type { APIRoute } from 'astro';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../../../db/client';
import { canOpenOverview } from '../../../../auth/overview';
import { provisionAccount } from '../../../../auth/provision';
import { accountIdentifier, accountPassword, accountConflict } from '../../../../auth/identifiers';
import { organizationPerson, organizationChange } from '../../../../db/schema';
import { accountRole, syncContentJobs } from '../../../../db/company';
import { StaleWriteError } from '../../../../db/schedule-workflow';
import { workflowErrorResponse } from '../../../../db/workflow-api';
export const prerender = false;
const input = z.strictObject({
  personId: z.uuid(),
  revision: z.number().int().positive(),
  username: accountIdentifier,
  password: accountPassword,
});
export const POST: APIRoute = async ({ request, url, locals }) => {
  if (!canOpenOverview(locals.user)) return Response.json({ message: '仅总管理员可开户。' }, { status: 403 });
  if (request.headers.get('origin') !== url.origin)
    return Response.json({ message: unsafeSubmissionMessage }, { status: 403 });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ message: '请选择在职人员，填写有效账号和至少 6 位密码。' }, { status: 422 });
  const { personId, revision, username, password } = parsed.data;
  try {
    await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(719301)`);
      const [person] = await tx
        .select()
        .from(organizationPerson)
        .where(eq(organizationPerson.id, personId))
        .for('update');
      if (!person || !person.active || person.userId || person.revision !== revision)
        throw new StaleWriteError('档案已变更、已离职或已经开户，请刷新后核对。');
      const { id } = await provisionAccount(
        tx,
        { username, password, name: person.name, role: accountRole(person.jobs) },
        locals.user!.id,
      );
      await tx
        .update(organizationPerson)
        .set({ userId: id, confirmed: true, revision: revision + 1 })
        .where(eq(organizationPerson.id, personId));
      await syncContentJobs(tx, id, person.jobs);
      await tx
        .insert(organizationChange)
        .values({
          targetKind: 'member',
          targetId: personId,
          actorId: locals.user!.id,
          before: { userId: null },
          after: { userId: id },
        });
    });
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return workflowErrorResponse(accountConflict(error) ?? error);
  }
};
