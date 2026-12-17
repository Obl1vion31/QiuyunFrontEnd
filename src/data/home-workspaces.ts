import { homeContent, type SystemEntry, type WorkflowStage } from './home';

export const homeWorkspaces = [
  { id: 'content', label: '前端内容工作台' },
  { id: 'sales', label: '销售工作台' },
  { id: 'delivery', label: '中端工作台' },
] as const;

export type HomeWorkspaceId = (typeof homeWorkspaces)[number]['id'];
export type HomeDepartmentId = Exclude<HomeWorkspaceId, 'content'>;

export interface HomeWorkflow {
  title: string[];
  intro: string;
  stages: WorkflowStage[];
  returnNote: string;
  next: { id: HomeWorkspaceId; label: string };
}

export interface DepartmentCover {
  id: HomeDepartmentId;
  eyebrow: string;
  title: string[];
  mission: string;
  boundary: string;
  statement: string[];
  workflow: HomeWorkflow;
  business: SystemEntry;
}

const schedule = [{ label: '排期管理', href: '/business/operations-schedule' }];
const links: Record<string, NonNullable<WorkflowStage['links']>> = {
  plan: [{ label: '总周期规划', href: '/business/annual-plan' }],
  content: schedule,
  visual: schedule,
  publish: schedule,
  touch: [
    { label: '推广帖复盘', href: '/business/daily-promotion-review' },
    { label: '非推广复盘', href: '/business/non-promotion-review' },
  ],
  review: [{ label: '例会总览', href: '/business/meeting-review' }],
};

export const contentWorkflow: HomeWorkflow = {
  title: ['六个环节，', '组成一条', '持续回流的工作流。'],
  intro: homeContent.workflow.intro,
  stages: homeContent.workflow.stages.map(stage => ({ ...stage, links: links[stage.id] })),
  returnNote: '结果不是终点，它会沿着轨道回到下一次策划。',
  next: { id: 'sales', label: '咨询交给销售工作台' },
};

const departmentWorkflowTitle = ['六个环节，', '组成一条工作流。'];
const [business, ...sharedEntries] = homeContent.systems.entries;
export const departmentEntries = (entry: SystemEntry) => [entry, ...sharedEntries];

export const departmentCovers: DepartmentCover[] = [
  {
    id: 'sales',
    eyebrow: 'SALES AND ENROLLMENT',
    title: ['销售', '工作台'],
    mission: '接住每一次咨询，把真实需求带回团队。',
    boundary: '跟进咨询、报名与续费，向前端和中端反馈需求。',
    statement: ['梳理咨询与首购意愿','确认报名并交接教务','跟进续费与课程反馈'],
    workflow: {
      title: departmentWorkflowTitle,
      intro: '从前端带来的咨询出发，确认报名后交给教务，再跟进课程体验与续费意愿。',
      stages: [
        { id: 'inquiry', label: '接收咨询', verb: '追溯咨询来源', description: '了解学生从哪篇内容找到湫云，记下想解决的第一件事。' },
        { id: 'needs', label: '梳理需求', verb: '分清目标和顾虑', description: '结合学生的考试时间、基础和目标，了解首购意愿与顾虑。' },
        { id: 'course', label: '推荐课程', verb: '说明课程安排', description: '核对班期、课时和费用，向中端确认课程能否覆盖学生的问题。' },
        { id: 'payment', label: '确认报名', verb: '核对实付信息', description: '确认所选课程、到账金额和约定的服务。' },
        { id: 'handoff', label: '交接教务', verb: '说清报名与需求', description: '把课程、目标和特殊安排交给中端，确认接收。' },
        { id: 'follow-up', label: '跟进复购', verb: '区分续费与新增需求', description: '班主任负责原产品续费。新增产品和需要重新制定方案的需求由二级销售跟进。' },
      ],
      returnNote: '把需求出现的时间和内容告诉前端，把首购与续费顾虑交给中端。',
      next: { id: 'delivery', label: '报名后交给中端工作台' },
    },
    business: {
      ...business,
      summary: '查看销售部岗位与交接分工，核对客户接待和课程成交职责。',
      cta: '进入销售工作台',
      href: '/business/sales/organization',
    },
  },
  {
    id: 'delivery',
    eyebrow: 'ACADEMIC OPERATIONS',
    title: ['中端', '工作台'],
    mission: '统筹师资、模考与讲义，做好教务准备。',
    boundary: '工作台负责教务统计与课程筹备，授课在教学系统内进行。',
    statement: ['核对报名与师资安排','筹备模考、试题和讲义','汇总反馈，调整课程与资料'],
    workflow: {
      title: departmentWorkflowTitle,
      intro: '核对销售交来的报名信息，组织师资与课程材料，授课由专门的教学系统承接。',
      stages: [
        { id: 'receive', label: '报名交接', verb: '核对班期和目标', description: '接收销售确认的课程、学习目标、开课时间与特殊安排。' },
        { id: 'placement', label: '教师统计', verb: '核对师资与课时', description: '按科目梳理教师安排、可用时段与课时，核对班级需求。' },
        { id: 'prepare', label: '模考筹备', verb: '安排考务节点', description: '确定考试范围、日期、负责老师与阅卷安排。' },
        { id: 'teach', label: '出题审校', verb: '核对题目和解析', description: '按考点分配命题，检查难度、答案、解析及试卷版本。' },
        { id: 'renew', label: '讲义编排', verb: '组织课程资料', description: '编排讲义、例题与模考讲评材料，核对版本，交由教学系统用于授课。' },
        { id: 'feedback', label: '课程复盘', verb: '反馈课程中的难点', description: '结合教师反馈和销售跟进，整理高频问题、讲义缺口及续费顾虑。' },
      ],
      returnNote: '把课程安排同步给销售，把易错考点和资料需求反馈给前端。',
      next: { id: 'content', label: '把反馈带回前端内容工作台' },
    },
    business: {
      id: business.id,
      eyebrow: business.eyebrow,
      title: business.title,
      summary: '查看中端部的师资、教研和班主任分工。',
      status: 'external',
      href: '/business/delivery/organization',
      cta: '进入中端工作台',
    },
  },
];

// 协作示例按工作台顺序指定反馈的来源和去向，均为业务说明。
export const teams=['前端','销售','中端'];
export const examples=[
 [
  ['推广时机',1,0,'什么时间适合推什么内容？','销售整理报名、模考、出分前后的咨询变化。前端对照推广记录，判断何时推讲义、何时推答疑。'],
  ['附带需求',1,0,'咨询课程时，还在问什么？','把选课之外反复出现的问题带给前端。学生常问限时训练怎么做，就和中端评估是否推出配套模考。'],
  ['首次付费',1,2,'学生第一次付费前在犹豫什么？','分清是基础要求、课程难度、时间还是费用。把具体顾虑交给中端，核对入门课程与试听安排。'],
  ['续费反馈',1,2,'哪个环节影响了续费意愿？','跟进学生对进度、讲义和答疑的反馈。中端按课程阶段核对问题，决定哪些环节值得调整。']
 ],[
  ['教师统计',1,2,'从报名需求核对师资','销售交接科目、班型和预计开课时间。教务统计教师课时与空档，核对班级安排，再同步可选班期。'],
  ['模考筹备',2,0,'从考试日倒排准备时间','中端明确模考范围、命题、审校和讲评时间。前端据此安排报名提醒与考前内容。'],
  ['出题与讲义',0,2,'把高频问题编进讲义','前端整理学生常问的问题，中端按考点安排出题与复核，把例题、解法和易错点编入讲义。'],
  ['课程调整',2,1,'把反馈落到具体课程','教务对照首购顾虑、教师反馈与续费情况，定位问题较多的环节，再把调整后的安排同步给销售。']
 ]
] as const;
