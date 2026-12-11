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
  wordmark: string;
  context: string;
  cases: string;
  eyebrow: string;
  title: string[];
  note: string;
  mission: string;
  boundary: string;
  statement: string[];
  scrollHint: string;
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
    wordmark: 'SALES',
    context: 'SALES WORKSPACE',
    cases: '销售案例',
    eyebrow: 'SALES AND ENROLLMENT',
    title: ['销售', '工作台'],
    note: '接住前端转来的微信咨询，帮学生选课和报名。',
    mission: '衔接前端与中端，用心交付每一位学生。',
    boundary: '问清需求，给出合适的选课方案，跟进成交，把报名交接好。',
    statement: ['接到咨询，反馈前端', '讲清课程，跟进成交', '交接报名，反馈中端'],
    scrollHint: '滚动，查看销售工作流',
    workflow: {
      title: departmentWorkflowTitle,
      intro: '前端触点运营引导小红书用户加微信。销售接手课程沟通、成交和后续跟进。',
      stages: [
        { id: 'inquiry', label: '接到咨询', verb: '把咨询反馈给前端', description: '销售登记学生和咨询。前端填渠道、帖子和来意。' },
        { id: 'needs', label: '登记需求', verb: '问清需求再给方案', description: '根据目标、水平和时间，给出个性化首购方案。' },
        { id: 'course', label: '讲清课程', verb: '核对报名信息', description: '核对所选课程、班期、课时、价格和承诺。' },
        { id: 'payment', label: '成交', verb: '确认付款到账', description: '登记课程和实付金额。' },
        { id: 'handoff', label: '交付', verb: '把报名交给中端', description: '交接报名信息，中端确认接收并安排上课。' },
        { id: 'follow-up', label: '跟踪结果', verb: '跟进续费意愿', description: '把续费意愿和对课程体系的意见交给中端。' },
      ],
      returnNote: '咨询情况反馈给前端，续费意愿和课程反馈给中端。',
      next: { id: 'delivery', label: '报名后交给中端工作台' },
    },
    business: {
      ...business,
      summary: '学生台账、咨询跟进、成交记录、报名交接和续费跟踪。',
      cta: '进入销售台账',
      href: '/business/sales',
    },
  },
  {
    id: 'delivery',
    wordmark: 'DELIVERY',
    context: 'TEACHING WORKSPACE',
    cases: '教学案例',
    eyebrow: 'TEACHING AND DELIVERY',
    title: ['中端', '工作台'],
    note: '接收销售交来的报名和需求，跟进每个学生从入班到结课。',
    mission: '把学生接进课堂，把课程交付到位。',
    boundary: '老师跟进学习进度和反馈，课程到阶段结束时，与学生确认续课或结课。',
    statement: ['接好报名', '准备课程并完成教学', '记录学习反馈和后续安排'],
    scrollHint: '滚动，查看中端工作流',
    workflow: {
      title: departmentWorkflowTitle,
      intro: '从接收报名到续课或结课，老师跟进每个学生的学习进度。',
      stages: [
        { id: 'receive', label: '接收报名', verb: '核对交接资料', description: '确认学生目标、报名课程、可上课时间和销售备注。' },
        { id: 'placement', label: '安排入班', verb: '确认班期与老师', description: '确定适合的授课老师、班型和首课安排。' },
        { id: 'prepare', label: '课前准备', verb: '把讲义和模考备齐', description: '核对讲义版本、课前任务和模考时间。' },
        { id: 'teach', label: '上课交付', verb: '跟进学习进度', description: '记录课堂表现、常见卡点和需要补充的资料。' },
        { id: 'renew', label: '续课或结课', verb: '确认下一阶段', description: '结合学习目标和实际反馈，记录续课、停课或结课及原因。' },
        { id: 'feedback', label: '回传反馈', verb: '把学习结果带回团队', description: '向前端和销售反馈常见需求、课程适配度及售前沟通问题。' },
      ],
      returnNote: '把课堂反馈和续课、结课原因带回课程规划，也给前端选题和销售沟通提供依据。',
      next: { id: 'content', label: '把反馈带回前端内容工作台' },
    },
    business: {
      id: business.id,
      eyebrow: business.eyebrow,
      title: business.title,
      summary: '报名接收、课程准备、教学交付和学生反馈。',
      status: 'placeholder',
      cta: '筹备中',
    },
  },
];
