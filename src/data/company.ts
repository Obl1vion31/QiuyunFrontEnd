import { positionKeys, positionNames, type PositionContent } from './organization';

export const departments = {
  hr: '人事部',
  content: '前端部',
  sales: '销售部',
  delivery: '中端部',
  it: 'IT 部',
} as const;
export type Department = keyof typeof departments;
export const departmentKeys = Object.keys(departments) as Department[];
// 组织归属不等于工作台权限。人事部和 IT 部仅维护岗位和任职。
export const workspaceDepartments = ['content', 'sales', 'delivery'] as const;
export const departmentPositions = {
  content: positionKeys,
  sales: ['salesAdmin', 'firstSales', 'secondSales'],
  delivery: [
    'deliveryAdmin',
    'mathLead',
    'academicAffairs',
    'researchLead',
    'teacher',
    'classAdvisor',
    'assistant',
    'research',
  ],
  hr: ['hrDirector', 'recruiter'],
  it: ['itDirector', 'itDeveloper', 'itOperations'],
} as const;
export const companyPositions = [
  ...positionKeys,
  ...departmentPositions.sales,
  ...departmentPositions.delivery,
  ...departmentPositions.hr,
  ...departmentPositions.it,
] as const;
export type Job = (typeof companyPositions)[number];
export const jobNames: Record<Job, string> = {
  ...positionNames,
  salesAdmin: '销售主管',
  firstSales: '一级销售',
  secondSales: '二级销售',
  deliveryAdmin: '中端主管',
  academicAffairs: '教务',
  mathLead: '数学组长',
  researchLead: '教研组长',
  research: '教研成员',
  teacher: '教师',
  assistant: '助教',
  classAdvisor: '班主任',
  hrDirector: '人事总监',
  recruiter: '招聘专员',
  itDirector: 'IT 总监',
  itDeveloper: 'IT 开发',
  itOperations: 'IT 运维',
};
export const teacherGrades = ['基础教师', '特级教师'] as const;
export type Grade = (typeof teacherGrades)[number];
export type SiteAccess = 'admin' | 'member' | null;
export type Access = Record<(typeof workspaceDepartments)[number], SiteAccess> & {
  company: boolean;
  ledger: boolean;
};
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
  account: {
    username: string;
    enabled: boolean;
    updatedAt: string;
    role: 'admin' | 'employee';
  } | null;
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
    sales:
      executive || has('salesAdmin') ? 'admin' : has('firstSales') || has('secondSales') ? 'member' : null,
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
  if (person.executive || person.confirmed)
    return accessForJobs(person.jobs, person.executive, person.legacySales);
  return {
    company: false,
    ledger: person.legacySales,
    content: role === 'admin' ? 'admin' : 'member',
    sales: null,
    delivery: null,
  };
}
export function accessLabels(access: Access) {
  if (access.company) return ['全部工作台'];
  const sites = {
    content: '前端工作台',
    sales: '销售工作台',
    delivery: '中端工作台',
  };
  const labels = workspaceDepartments.flatMap((key) => {
    if (!access[key]) return [];
    return [
      sites[key] + (access[key] === 'admin' ? '（' + jobNames[departmentPositions[key][0]] + '）' : ''),
    ];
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

// 管理归属与任务、晋升分别定义，职级不参与访问授权。
export const manager: Record<Job, Job | 'executive'> = {
  supervisor: 'executive',
  media: 'supervisor',
  design: 'supervisor',
  touchpoint: 'supervisor',
  salesAdmin: 'executive',
  firstSales: 'salesAdmin',
  secondSales: 'salesAdmin',
  deliveryAdmin: 'executive',
  mathLead: 'deliveryAdmin',
  academicAffairs: 'deliveryAdmin',
  researchLead: 'mathLead',
  teacher: 'mathLead',
  research: 'researchLead',
  classAdvisor: 'academicAffairs',
  assistant: 'academicAffairs',
  hrDirector: 'executive',
  recruiter: 'hrDirector',
  itDirector: 'executive',
  itDeveloper: 'itDirector',
  itOperations: 'itDirector',
};
export const nodeNames = {
  ...jobNames,
  executive: '总管理员',
  basic: '基础教师',
  advanced: '特级教师',
};
export type MatrixKey = Exclude<Job, 'teacher'> | 'executive' | 'basic' | 'advanced';
export const jobFor = (key: MatrixKey): Job | 'executive' =>
  key === 'basic' || key === 'advanced' ? 'teacher' : key;
export const levels = ['待定', 'P4', 'P3', 'P2', 'P1', 'P0'] as const;
export type Level = (typeof levels)[number];
export const jobLevels: Partial<Record<MatrixKey, Level>> = {
  mathLead: 'P4',
  academicAffairs: 'P4',
  researchLead: 'P3',
  classAdvisor: 'P3',
  media: 'P2',
  secondSales: 'P2',
  advanced: 'P2',
  research: 'P2',
  design: 'P1',
  touchpoint: 'P1',
  firstSales: 'P1',
  basic: 'P1',
  assistant: 'P0',
  recruiter: '待定',
  itDeveloper: '待定',
  itOperations: '待定',
};
export const relationLabels = {
  report: '汇报关系',
  collaborate: '协作关系',
  assign: '任务指派',
  career: '晋升路径',
};
export type Relation = keyof typeof relationLabels;
export const relationHints: Record<Relation, string> = {
  report: '岗位向直属负责人汇报',
  collaborate: '双方日常协作',
  assign: '指派人向执行人安排工作',
  career: '可晋升方向',
};
type Edge = [MatrixKey, MatrixKey];
export const relations: Record<Relation, Edge[]> = {
  report: (Object.keys(nodeNames) as (keyof typeof nodeNames)[]).flatMap((key): Edge[] => {
    if (key === 'teacher' || key === 'executive') return [];
    const parent = manager[key === 'basic' || key === 'advanced' ? 'teacher' : key];
    return parent === 'teacher' ? [] : [[key, parent]];
  }),
  collaborate: [
    ['supervisor', 'salesAdmin'],
    ['salesAdmin', 'deliveryAdmin'],
    ['supervisor', 'deliveryAdmin'],
    ['media', 'design'],
    ['media', 'touchpoint'],
    ['design', 'touchpoint'],
    ['firstSales', 'secondSales'],
  ],
  assign: [
    ['executive', 'supervisor'],
    ['executive', 'salesAdmin'],
    ['executive', 'deliveryAdmin'],
    ['executive', 'hrDirector'],
    ['executive', 'itDirector'],
    ['hrDirector', 'recruiter'],
    ['itDirector', 'itDeveloper'],
    ['itDirector', 'itOperations'],
    ['supervisor', 'media'],
    ['supervisor', 'design'],
    ['supervisor', 'touchpoint'],
    ['salesAdmin', 'firstSales'],
    ['salesAdmin', 'secondSales'],
    ['deliveryAdmin', 'mathLead'],
    ['deliveryAdmin', 'academicAffairs'],
    ['mathLead', 'researchLead'],
    ['mathLead', 'basic'],
    ['mathLead', 'advanced'],
    ['researchLead', 'research'],
    ['academicAffairs', 'assistant'],
    ['academicAffairs', 'classAdvisor'],
    ['basic', 'assistant'],
    ['advanced', 'assistant'],
  ],
  career: [
    ['design', 'media'],
    ['touchpoint', 'media'],
    ['firstSales', 'secondSales'],
    ['assistant', 'basic'],
    ['basic', 'advanced'],
    ['research', 'researchLead'],
    ['researchLead', 'mathLead'],
  ],
};
export function isRelation(value: string | null): value is Relation {
  return !!value && Object.hasOwn(relationLabels, value);
}
