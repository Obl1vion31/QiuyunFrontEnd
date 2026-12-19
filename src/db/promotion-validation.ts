import { z } from 'zod';
import { budgetAmountInput } from './promotion-budget-rules';
import { optionalPlatformNoteIdSchema } from './platform-note-id';

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式无效').refine(value=>{const date=new Date(`${value}T00:00:00Z`);return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;},'日期无效');
const presentNumber=(value:unknown)=>value==null||typeof value==='string'&&!value.trim()?undefined:value;
const nonNegativeInteger = z.preprocess(presentNumber,z.coerce.number().int('人数必须是整数').min(0, '人数不能小于 0').max(2147483647,'人数过大'));
const optionalTrafficCount=z.preprocess(value=>value===''?null:value,z.coerce.number().int('流量必须是整数').min(0,'流量不能小于 0').max(2147483647,'流量过大').nullable().optional());
const juguangFields={impressionCount:optionalTrafficCount,clickCount:optionalTrafficCount,juguangReceipt:z.string().max(12000).optional(),juguangOverrideReason:z.string().trim().max(500,'覆盖原因不能超过 500 字').optional()};

// 识别旧部署的重复请求仍需读取 scaleBudget，它不再写入业务预算。
const promotionBudgetFields = {testBudget:budgetAmountInput,totalBudget:budgetAmountInput,scaleBudget:budgetAmountInput};
const promotionBudgetFieldsFromForm = (form:FormData) => ({
  testBudget:form.get('testBudget')??undefined,totalBudget:form.get('totalBudget')??undefined,scaleBudget:form.get('scaleBudget')??undefined,
});

const promotionDailyMetricFields = {
  dailyStatus: z.enum(['active', 'waiting_action']),
  actualStatusSnapshot:z.enum(['testing','test_paused','test_pending','scaling','scaling_paused','test_discarded','formal_discarded','ended']).nullable().optional(),
  recordKind:z.enum(['regular','test_residual']).default('regular'),
  stageTypeSnapshot: z.enum(['testing', 'scaling']),
  spend: z.preprocess(presentNumber,z.coerce.number().min(0, '消耗不能小于 0').max(9999999999.99, '消耗金额过大')),
  platformOpenCount: nonNegativeInteger,
  actualOpenCount: nonNegativeInteger,
  platformLeadCount: nonNegativeInteger,
  actualLeadCount: nonNegativeInteger,
  reviewDecision: z.enum([
    'test_continue', 'restart_testing',
    'test_discarded',
    'start_scaling',
    'scaling_continue',
    'formal_discarded',
    'ended',
    'wait_continue',
    'test_pause', 'test_pending', 'scaling_pause',
  ]),
  note: z.string().trim().max(500, '备注不能超过 500 字').nullable().optional(),
};

export const promotionDailySchema = z.object({
  ...promotionBudgetFields,
  campaignId: z.uuid('推广活动无效'),
  requestKey:z.uuid().optional(),fingerprint:z.string().optional(),
  metricDate: dateKey,
  platformNoteId: optionalPlatformNoteIdSchema,
  ...promotionDailyMetricFields,
  ...juguangFields,
});

export const promotionDailyInputFromForm = (form: FormData) => ({
  ...promotionBudgetFieldsFromForm(form),
  campaignId: form.get('campaignId'),
  requestKey:form.get('requestKey')||undefined,fingerprint:form.get('fingerprint')||undefined,
  metricDate: form.get('metricDate'),
  dailyStatus: form.get('dailyStatus'),
  actualStatusSnapshot: form.get('actualStatusSnapshot')||undefined,
  recordKind:form.get('recordKind')||'regular',
  stageTypeSnapshot: form.get('stageTypeSnapshot'),
  spend: form.get('spend'),
  platformOpenCount: form.get('platformOpenCount'),
  actualOpenCount: form.get('actualOpenCount'),
  platformLeadCount: form.get('platformLeadCount'),
  actualLeadCount: form.get('actualLeadCount'),
  reviewDecision: form.get('reviewDecision'),
  note: form.get('note') || null,
  platformNoteId: form.get('platformNoteId'),
  impressionCount:form.has('impressionCount')?form.get('impressionCount'):undefined,
  clickCount:form.has('clickCount')?form.get('clickCount'):undefined,
  juguangReceipt:form.get('juguangReceipt')||undefined,
  juguangOverrideReason:form.get('juguangOverrideReason')||undefined,
});

export const promotionDailyUpdateSchema = z.object({
  ...promotionBudgetFields,
  ...promotionDailyMetricFields,
  ...juguangFields,
  dayStatus:promotionDailyMetricFields.actualStatusSnapshot,
  changeDayStatus:z.boolean().default(false),
  dailyWorkspace:z.boolean().default(false),
  reason:z.string().trim().max(2000).optional(),
  confirmDayContext:z.boolean().default(false),contextFingerprint:z.string().optional(),
  requestKey:z.uuid().optional(),
  fingerprint: z.string().optional(),
  expectedUpdatedAt: z.string().optional(),
  confirmCascade: z.coerce.boolean().default(false),
});

export const promotionDailyUpdateInputFromForm = (form: FormData) => ({
  ...promotionBudgetFieldsFromForm(form),
  impressionCount:form.has('impressionCount')?form.get('impressionCount'):undefined,
  clickCount:form.has('clickCount')?form.get('clickCount'):undefined,
  juguangReceipt:form.get('juguangReceipt')||undefined,
  juguangOverrideReason:form.get('juguangOverrideReason')||undefined,
  dayStatus:form.get('dayStatus')||undefined,changeDayStatus:form.get('changeDayStatus')==='true',
  dailyWorkspace:form.get('dailyWorkspace')==='true',
  reason:form.get('reason')||undefined,
  confirmDayContext:form.get('confirmDayContext')==='true',contextFingerprint:form.get('contextFingerprint')||undefined,
  requestKey:form.get('requestKey')||undefined,
  fingerprint: form.get('fingerprint')||undefined,
  expectedUpdatedAt: form.get('expectedUpdatedAt')||undefined,
  dailyStatus: form.get('dailyStatus'),
  actualStatusSnapshot: form.get('actualStatusSnapshot')||undefined,
  recordKind:form.get('recordKind')||'regular',
  stageTypeSnapshot: form.get('stageTypeSnapshot'),
  spend: form.get('spend'),
  platformOpenCount: form.get('platformOpenCount'),
  actualOpenCount: form.get('actualOpenCount'),
  platformLeadCount: form.get('platformLeadCount'),
  actualLeadCount: form.get('actualLeadCount'),
  reviewDecision: form.get('reviewDecision'),
  note: form.get('note') || null,
  confirmCascade: form.get('confirmCascade') === 'true',
});
