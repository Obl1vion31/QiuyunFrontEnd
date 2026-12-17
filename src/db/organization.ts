import { inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from './client';
import { organizationPosition } from './schema';
import { requireAdmin, type OperationsUser } from '../auth/permissions';
import { positionKeys, positionNames, type OrganizationWorkspace } from '../data/organization';
import { departmentMembers, updateJobDescription } from './company';
import { positionFields } from './organization-fields';

export const organizationInput = z.strictObject({
  kind: z.literal('position'),
  key: z.enum(positionKeys),
  ...positionFields,
  expected: z.strictObject(positionFields),
});

export async function readOrganization(db: Database): Promise<OrganizationWorkspace> {
  const [positions, members] = await Promise.all([
    db
      .select()
      .from(organizationPosition)
      .where(inArray(organizationPosition.key, [...positionKeys])),
    departmentMembers(db, 'content'),
  ]);
  return {
    positions: positionKeys.flatMap((key) => {
      const row = positions.find((item) => item.key === key);
      return row ? [{ ...row, key, name: positionNames[key] }] : [];
    }),
    members: members.map(({ id, name, jobs }) => ({
      id,
      name,
      positions: positionKeys.filter((key) => jobs.includes(key)),
    })),
  };
}

export async function saveOrganization(db: Database, actor: OperationsUser, raw: unknown) {
  requireAdmin(actor);
  const input = organizationInput.parse(raw);
  return db.transaction(async (tx) => {
    await updateJobDescription(tx, actor, input);
    return readOrganization(tx);
  });
}
