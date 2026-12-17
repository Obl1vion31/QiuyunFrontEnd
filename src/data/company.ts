import { positionKeys, positionNames, type PositionContent } from './organization';

export const departments = {
  content: '前端部',
  sales: '销售部',
  delivery: '中端部',
} as const;
export type Department = keyof typeof departments;
export const departmentKeys = Object.keys(departments) as Department[];
export const departmentPositions = {
  content: positionKeys,
  sales: ['salesAdmin', 'firstSales', 'secondSales'],
  delivery: ['deliveryAdmin', 'mathLead', 'researchLead', 'research', 'teacher', 'assistant', 'classAdvisor'],
} as const;
export const companyPositions = [
  ...positionKeys,
  ...departmentPositions.sales,
  ...departmentPositions.delivery,
] as const;
export type Job = (typeof companyPositions)[number];
export const jobNames: Record<Job, string> = {
  ...positionNames,
  salesAdmin: '销售部管理员',
  firstSales: '一级销售',
  secondSales: '二级销售',
  deliveryAdmin: '中端组管理员',
  mathLead: '数学组长',
  researchLead: '教研组长',
  research: '教研成员',
  teacher: '教师',
  assistant: '助教',
  classAdvisor: '班主任',
};
export const teacherGrades = ['基础教师', '特级教师'] as const;
export type Grade = (typeof teacherGrades)[number];
export type SiteAccess = 'admin' | 'member' | null;
export type Access = Record<Department, SiteAccess> & { company: boolean; ledger: boolean };
export type Person = {
  id: string;
  userId: string | null;
  name: string;
  jobs: Job[];
  grade: Grade | null;
  notes: string;
  active: boolean;
  revision: number;
  confirmed: boolean;
  legacySales: boolean;
  account: { username: string; enabled: boolean; updatedAt: string; role: 'admin' | 'employee' } | null;
  executive: boolean;
};
export type JobDetail = PositionContent & { key: Job };
export type Company = { people: Person[]; positions: JobDetail[] };
export function departmentsOf(jobs: Job[]) {
  return departmentKeys.filter((key) => departmentPositions[key].some((job) => jobs.includes(job)));
}
export function accessForJobs(jobs: Job[], executive = false, legacySales = false): Access {
  const has = (job: Job) => jobs.includes(job);
  return {
    company: executive,
    ledger: executive || legacySales,
    content: executive || has('supervisor') ? 'admin' : positionKeys.some(has) ? 'member' : null,
    sales: executive || has('salesAdmin') ? 'admin' : has('firstSales') || has('secondSales') ? 'member' : null,
    delivery:
      executive || has('deliveryAdmin')
        ? 'admin'
        : has('mathLead') || has('researchLead') || has('classAdvisor')
          ? 'member'
          : null,
  };
}
export function currentAccess(
  person: Pick<Person, 'jobs' | 'executive' | 'confirmed' | 'legacySales'>,
  role: 'admin' | 'employee',
): Access {
  if (person.executive || person.confirmed) return accessForJobs(person.jobs, person.executive, person.legacySales);
  return {
    company: false,
    ledger: person.legacySales,
    content: role === 'admin' ? 'admin' : 'member',
    sales: null,
    delivery: null,
  };
}
export function accessLabels(access: Access) {
  if (access.company) return ['总管理员', '全部工作台'];
  const labels = departmentKeys.flatMap((key) => {
    if (!access[key]) return [];
    return [access[key] === 'admin' ? jobNames[departmentPositions[key][0]] : departments[key] + '成员'];
  });
  if (access.ledger) labels.push('销售旧台账');
  return labels;
}
export const departmentRoutes = {
  content: '/business/operations-schedule',
  sales: '/business/sales/organization',
  delivery: '/business/delivery/organization',
};
export function isDepartment(value: string): value is Department {
  return Object.hasOwn(departments, value);
}
