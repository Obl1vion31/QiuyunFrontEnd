import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { isDeepStrictEqual } from 'node:util';
import type { Database } from './client';
import {
  authSession,
  authUser,
  organizationAssignment,
  organizationChange,
  organizationPerson as people,
  organizationPosition,
  accountManagementAudit,
} from './schema';
import { canOpenOverview } from '../auth/overview';
import { AccessDenied, type OperationsUser } from '../auth/permissions';
import { accountName } from '../auth/identifiers';
import {
  accessForJobs,
  currentAccess,
  companyPositions,
  departmentPositions,
  teacherGrades,
  type Company,
  type Department,
  type Person,
} from '../data/company';
import { positionKeys, type PositionKey } from '../data/organization';
import { StaleWriteError, WorkflowError } from './schedule-workflow';
import { lockBusinessWrites, retirePendingPermissions } from '../auth/business-permissions';
import { positionFields } from './organization-fields';

const jobSchema = z.enum(companyPositions);
const identity = { id: z.uuid(), revision: z.number().int().positive() };
const fields = {
  name: accountName,
  jobs: z
    .array(jobSchema)
    .max(companyPositions.length)
    .refine((list) => new Set(list).size === list.length, '岗位不能重复。'),
  grade: z.enum(teacherGrades).nullable(),
  notes: z.string().trim().max(500),
  active: z.boolean(),
};
export const companyInput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('create'), ...fields, id: z.uuid() }),
  z.strictObject({ kind: z.literal('update'), ...fields, ...identity, confirmAccess: z.boolean() }),
  z.strictObject({
    kind: z.literal('position'),
    key: jobSchema,
    ...positionFields,
    expected: z.strictObject(positionFields),
  }),
]);

export async function readCompany(db: Database, actor: OperationsUser): Promise<Company> {
  if (!canOpenOverview(actor)) throw new AccessDenied();
  const [rows, positions] = await Promise.all([
    db
      .select({
        person: people,
        user: {
          id: authUser.id,
          username: authUser.username,
          name: authUser.name,
          role: authUser.role,
          enabled: authUser.enabled,
          updatedAt: authUser.updatedAt,
        },
      })
      .from(people)
      .leftJoin(authUser, eq(people.userId, authUser.id))
      .orderBy(people.name, people.id),
    db.select().from(organizationPosition),
  ]);
  return {
    positions,
    people: rows.map(({ person, user }): Person => {
      const executive = canOpenOverview(user);
      return {
        ...person,
        name: user?.name ?? person.name,
        executive,
        confirmed: executive || person.confirmed,
        account: user && {
          username: user.username,
          enabled: user.enabled,
          role: user.role,
          updatedAt: user.updatedAt.toISOString(),
        },
      };
    }),
  };
}

export async function departmentMembers(db: Database, department: Department) {
  const keys = departmentPositions[department];
  const rows = await db
    .select({ id: people.id, name: people.name, jobs: people.jobs, grade: people.grade })
    .from(people)
    .where(eq(people.active, true))
    .orderBy(people.name, people.id);
  return rows.flatMap((row) => {
    const jobs = keys.filter((key) => row.jobs.includes(key));
    return jobs.length ? [{ ...row, jobs, grade: department === 'delivery' ? row.grade : null }] : [];
  });
}

export async function saveCompany(db: Database, actor: OperationsUser, input: z.infer<typeof companyInput>) {
  if (!canOpenOverview(actor)) throw new AccessDenied();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(719301)`);
    if (input.kind === 'position') {
      return updateJobDescription(tx, actor, input);
    }
    const { id, name, jobs, grade, notes, active } = input;
    const values = { name, jobs, grade, notes, active };
    if (input.kind === 'create') {
      const [created] = await tx
        .insert(people)
        .values({ id, ...values, confirmed: true })
        .returning();
      await tx
        .insert(organizationChange)
        .values({ targetKind: 'member', targetId: id, before: {}, after: created, actorId: actor.id });
      return;
    }
    const [old] = await tx.select().from(people).where(eq(people.id, id)).for('update');
    if (!old || old.revision !== input.revision) throw new StaleWriteError('人员资料已更新，请刷新后核对。');
    const [user] = old.userId ? await tx.select().from(authUser).where(eq(authUser.id, old.userId)).for('update') : [];
    const executive = canOpenOverview(user);
    if (executive && !active) throw new WorkflowError('总管理员须保持在职。', 422);
    const changedJobs = !isDeepStrictEqual([...jobs].sort(), [...old.jobs].sort());
    if (user && !old.confirmed && !executive && changedJobs && !input.confirmAccess)
      throw new WorkflowError('请先核对并确认任职权限。', 422);
    const confirmed = executive || old.confirmed || input.confirmAccess;
    if (user) {
      const role =
        executive || (confirmed ? jobs.includes('supervisor') : user.role === 'admin') ? 'admin' : 'employee';
      // 仅确认既有任职且实际访问范围未变时，保留该账号正在使用的会话。
      const priorAccess = currentAccess({ ...old, executive }, user.role);
      const nextAccess = currentAccess({ ...old, jobs, executive, confirmed }, role);
      const permissionsChanged = changedJobs || role !== user.role || !isDeepStrictEqual(priorAccess, nextAccess);
      await tx
        .update(authUser)
        .set({ role, name, enabled: active && user.enabled, updatedAt: new Date() })
        .where(eq(authUser.id, user.id));
      if (!active && user.enabled)
        await tx.insert(accountManagementAudit).values({ actorId: actor.id, targetId: user.id, action: 'disable' });
      if (!active || (permissionsChanged && !executive)) {
        await tx.delete(authSession).where(eq(authSession.userId, user.id));
      }
      if (permissionsChanged || old.active !== active) {
        await lockBusinessWrites(tx);
        const hadContent = !old.confirmed || accessForJobs(old.jobs, executive).content;
        if (hadContent && (!active || !accessForJobs(jobs, executive).content || role !== user.role))
          await retirePendingPermissions(tx, actor, user.id);
        await syncContentJobs(tx, user.id, active ? jobs : []);
      }
    }
    const [updated] = await tx
      .update(people)
      .set({ ...values, confirmed, revision: old.revision + 1 })
      .where(eq(people.id, id))
      .returning();
    await tx
      .insert(organizationChange)
      .values({ targetKind: 'member', targetId: id, before: old, after: updated, actorId: actor.id });
  });
}

// 既有绩效按前端任职找运营人员，切换期间保持原有读取入口和历史版本兼容。
export async function syncContentJobs(db: Database, userId: string, jobs: Person['jobs']) {
  await db.delete(organizationAssignment).where(eq(organizationAssignment.userId, userId));
  const keys = positionKeys.filter((key: PositionKey) => jobs.includes(key));
  if (keys.length) await db.insert(organizationAssignment).values(keys.map((positionKey) => ({ userId, positionKey })));
}

export function accountRole(jobs: Person['jobs']) {
  const access = accessForJobs(jobs);
  if (!access.content && !access.sales && !access.delivery)
    throw new WorkflowError('请先安排需要登录工作台的岗位。', 422);
  return access.content === 'admin' ? 'admin' : 'employee';
}

export async function updateJobDescription(
  tx: Database,
  actor: OperationsUser,
  input: Extract<z.infer<typeof companyInput>, { kind: 'position' }>,
) {
  await tx.execute(sql`select pg_advisory_xact_lock(719305)`);
  const { key, kind, expected, ...content } = input;
  const [old] = await tx.select().from(organizationPosition).where(eq(organizationPosition.key, key));
  if (!old || !isDeepStrictEqual(old, { key, ...expected })) throw new StaleWriteError('岗位已更新，请刷新后核对。');
  if (isDeepStrictEqual(expected, content)) return;
  await tx.update(organizationPosition).set(content).where(eq(organizationPosition.key, key));
  await tx
    .insert(organizationChange)
    .values({ targetKind: kind, targetId: key, before: expected, after: content, actorId: actor.id });
  return;
}
