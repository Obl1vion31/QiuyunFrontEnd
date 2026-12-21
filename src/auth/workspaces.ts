import { eq, sql } from 'drizzle-orm';
import { currentAccess, workspaceDepartments, departments, departmentRoutes, type Access } from '../data/company';
import { organizationPerson, authUser } from '../db/schema';
import type { Database } from '../db/client';
import { canOpenOverview } from './overview';
import type { OperationsUser } from './permissions';

export async function readAccess(db: Database, user: OperationsUser) {
  const [person] = await db.select().from(organizationPerson).where(eq(organizationPerson.userId, user.id));
  if (person && !person.active) return null;
  // 旧版在兼容迁移与切站之间创建的账号仍按原角色使用。
  return currentAccess(
    {
      jobs: person?.jobs ?? [],
      executive: canOpenOverview(user),
      legacySales: person?.legacySales ?? user.role === 'admin',
      confirmed: person?.confirmed ?? false,
    },
    user.role,
  );
}

// 部门授权同时覆盖页面与接口。仅旧台账及其来源查询沿用独立的历史资格。
export function canVisit(path: string, rights: Access) {
  const route = path.replace(/\/+$/, '');
  if (
    route === '/business/overview' ||
    route.startsWith('/business/overview/') ||
    route === '/api/admin/accounts' ||
    route.startsWith('/api/admin/accounts/') ||
    route === '/api/company' || route === '/api/products'
  )
    return rights.company;
  if (route === '/business/sales' || route === '/api/sales-source-posts') return rights.ledger;
  if (route === '/api/department-position') return rights.sales === 'admin' || rights.delivery === 'admin';
  if (route === departmentRoutes.sales) return !!rights.sales;
  if (route === departmentRoutes.delivery) return !!rights.delivery;
  if (route === '/business/access') return true;
  return !!rights.content;
}

export function availableWorkspaces(access: Access) {
  const links = workspaceDepartments
    .filter((key) => access[key])
    .map((key) => ({
      label: departments[key],
      href: departmentRoutes[key] as string,
    }));
  return [
    ...links,
    ...(access.company ? [{ label: '总工作台', href: '/business/overview/manage' }] : []),
    ...(access.ledger ? [{ label: '销售旧台账', href: '/business/sales' }] : []),
  ];
}

// 管理表及绩效的候选人必须和实际有前端权限的人员一致。
export const contentAccount = sql`(
  ${organizationPerson.userId} is null or
  (${organizationPerson.active} and (not ${organizationPerson.confirmed}
    or ${organizationPerson.jobs} ?| array['supervisor','media','design','touchpoint'] or ${authUser.role} = 'admin'))
)`;
