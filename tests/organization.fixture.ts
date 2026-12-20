import {readFile} from 'node:fs/promises';
import {sql} from 'drizzle-orm';
import type {Database} from '../src/db/client';
export const organizationAccounts = [
  { username: 'admin123456', name: '测试管理员甲', password: 'fictional-org-admin-password', role: 'admin' as const },
  { username: 'boss', name: '测试管理员乙', password: 'fictional-org-boss-password', role: 'admin' as const },
  { username: 'zongyunying001', name: '测试运营同事', password: 'fictional-org-employee-password', role: 'employee' as const },
];
export async function seedOrganization(db:Database) {
  await db.execute(sql.raw('DROP TABLE organization_person, organization_assignment, organization_change, organization_position'));
  for(const file of ['0051_organization_people.sql','0061_company_people.sql','0062_organization_matrix.sql','0063_unify_delivery_supervisor.sql','0064_delivery_supervisor_label.sql','0067_organization_hr_it.sql','0068_organization_support_deliverables.sql']){
    const source=await readFile(new URL('../drizzle/'+file,import.meta.url),'utf8');
    for(const statement of source.split('--> statement-breakpoint')) if(statement.trim())await db.execute(sql.raw(statement));
  }
}
