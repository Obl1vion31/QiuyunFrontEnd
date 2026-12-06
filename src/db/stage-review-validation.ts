import {validationMessage} from './validation-messages';
import { z } from 'zod';
import { optionalPlatformNoteIdSchema } from './platform-note-id';
import { shanghaiDateTime } from './validation';
import {checkpointKeyPattern} from './non-promotion-nodes';

const checkpoint = z.enum(['day_7', 'day_15']);
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '请选择有效日期');
const optionalText = z.preprocess((value) => typeof value === 'string' && value.trim() === '' ? null : value, z.string().trim().max(2000, '内容过长').nullable());
const rate = z.preprocess(value => value == null || (typeof value === 'string' && !value.trim()) ? Number.NaN : value, z.coerce.number().min(0, '不能小于 0').max(100, '不能大于 100'));

export const meetingReviewSchema = z.object({
  meetingType:z.enum(['weekly','monthly']).default('weekly'),
  name: z.string().trim().max(120, '会议名称过长').optional().default(''),
  periodStart: dateKey,
  periodEnd: dateKey,
  meetingAt: z.union([shanghaiDateTime, z.iso.datetime({ offset: true }).transform(value => new Date(value))]),
}).superRefine((value, context) => {
  if (value.periodEnd < value.periodStart) context.addIssue({ code: 'custom', path: ['periodEnd'], message: '结束日不能早于开始日' });
});

export const stageReviewMeetingSchema = meetingReviewSchema;

export const stageReviewItemSchema = z.object({
  scheduleId: z.uuid('排期编号无效'),
  checkpointType: checkpoint,
  recordedThrough: dateKey,
  clickRate: rate,
  threeSecondReadRate: rate,
  conclusion: optionalText,
  platformNoteId: optionalPlatformNoteIdSchema.optional(),
});

export const nonPromotionReviewIdentitySchema=z.object({scheduleId:z.uuid('排期编号无效'),checkpointType:z.string().regex(checkpointKeyPattern,'复盘节点无效')});
const reviewCount=(label:string)=>z.preprocess(value=>value===''||value==null?NaN:value,z.coerce.number({error:label+'请填写 0 或正整数'}).int(label+'请填写 0 或正整数').min(0,label+'请填写 0 或正整数').max(2147483647,label+'不能超过 2147483647'));
const reviewCounts={exposureCount:reviewCount('曝光量'),readCount:reviewCount('阅读量')};
const countsConsistent=(value:{readCount:number;exposureCount:number},ctx:z.RefinementCtx)=>{if(value.readCount>value.exposureCount)ctx.addIssue({code:'custom',path:['readCount'],message:'阅读量不能大于曝光量，请核对'});};
const calculatedClickRate=(value:{readCount:number;exposureCount:number})=>value.exposureCount?Math.round(value.readCount/value.exposureCount*1000000)/10000:null;
export const nonPromotionItemSchema=stageReviewItemSchema.omit({clickRate:true,checkpointType:true}).extend({checkpointType:nonPromotionReviewIdentitySchema.shape.checkpointType,...reviewCounts})
 .superRefine(countsConsistent).transform(value=>({...value,clickRate:calculatedClickRate(value),averageReadDurationSeconds:null}));
export const continuousReviewItemSchema=stageReviewItemSchema.omit({clickRate:true,checkpointType:true,threeSecondReadRate:true,conclusion:true}).extend({
 checkpointType:nonPromotionReviewIdentitySchema.shape.checkpointType,...reviewCounts,
 averageReadDurationSeconds:z.preprocess(value=>value==null||typeof value==='string'&&!value.trim()?null:value,z.coerce.number({error:'平均阅读时长请填写秒数'}).finite('平均阅读时长请填写有效秒数').min(0,'平均阅读时长不能小于 0').nullable()),
}).superRefine(countsConsistent).transform(value=>({...value,clickRate:calculatedClickRate(value),threeSecondReadRate:null,conclusion:null}));

export const formObject = (form: FormData) => Object.fromEntries(form.entries());

export const issuesByField = (issues: z.core.$ZodIssue[]) => {
  const fields: Record<string, string[]> = {};
  for (const issue of issues) (fields[String(issue.path[0] ?? 'form')] ??= []).push(validationMessage(issue));
  return fields;
};
