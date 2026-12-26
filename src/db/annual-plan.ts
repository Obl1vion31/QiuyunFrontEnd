import {validationMessage} from './validation-messages';
import { z } from 'zod';
import { isDeepStrictEqual } from 'node:util';
import { annualSlot, annualWindow, blockDates, overlappingBlockPairs } from './annual-plan-rules.mjs';
import { normalizeSnapshot } from './annual-plan-rules.mjs';
import type { AnnualPlanSnapshot, AnnualPlanSnapshotV4 } from './schema';

const optionalText = (maximum: number) => z.preprocess(
  (value) => typeof value === 'string' && value.trim() === '' ? null : value,
  z.string().trim().max(maximum).nullable(),
);
const httpUrl = z.url('请输入有效的 HTTP/HTTPS 链接')
  .refine((url) => /^https?:\/\//.test(url), '仅支持 HTTP/HTTPS 链接');
const rangeSchema = z.object({ startSlot: z.int().min(1).max(24), endSlot: z.int().min(1).max(24) })
  .refine(range => range.endSlot >= range.startSlot, { path: ['endSlot'], message: '结束时间不能早于开始时间' });
const timingSchema = z.object({
  a:z.iso.date(),b:z.iso.date(),mode:z.enum(['full','two','org','na','']),stop:z.union([z.iso.date(),z.literal('')]).default(''),
  guess:z.string().trim().max(90).optional()
});
const targetSchema = z.object({
  id:z.uuid(),revision:z.int().positive(),year:z.int(),name:z.string().trim().min(1).max(160),
  classes:z.array(z.string().trim().min(1).max(160)).max(200)
});
const blockSchema = z.object({
  timing:timingSchema.optional(),
  startSlot: z.int().min(1).max(24),
  endSlot: z.int().min(1).max(24),
  label: z.string().trim().max(200).default(''),
  note: z.string().trim().max(500).default(''),
  promotionRanges: z.array(rangeSchema).max(24),
  sortOrder: z.int().min(0).max(9999),
}).superRefine((block, context) => {
  const t=block.timing;
  if(t){
    if(t.a>t.b)
      context.addIssue({code:'custom',message:'请核对开始和结束日期'});
    if(t.mode==='two'?(t.stop<t.a||t.stop>=t.b):!!t.stop)
      context.addIssue({code:'custom',message:'最后付费日之后需留出自然流观察时间'});
  }
  if (block.endSlot < block.startSlot) context.addIssue({ code: 'custom', path: ['endSlot'], message: '结束时间不能早于开始时间' });
  for (const range of block.promotionRanges) {
    if (range.startSlot < block.startSlot || range.endSlot > block.endSlot) context.addIssue({ code: 'custom', path: ['promotionRanges'], message: '推广区间必须位于本周期内' });
  }
  if (overlappingBlockPairs(block.promotionRanges).length) context.addIssue({ code: 'custom', path: ['promotionRanges'], message: '推广区间不能重叠' });
});
const linkSchema = z.object({
  label: z.string().trim().min(1).max(120).default('SOP'),
  url: httpUrl,
  sortOrder: z.int().min(0).max(9999),
});
const rowFields = {
  promotionKind:z.enum(['h','s','n']).nullish(),
  productTargets:z.array(targetSchema).max(200).nullish(),
  year: z.int().min(2000).max(9999),
  sectionKey: z.string().trim().min(1).max(80),
  sectionLabel: z.string().trim().min(1, '请填写分区名称').max(120),
  subjectId: z.string().trim().min(1).nullable(),
  rowName: z.string().trim().min(1, '请填写规划项目名称').max(200),
  // 已合并分类的旧稿/历史恢复使用现有字典；不回写旧版本JSON。
  categoryId: z.string().trim().min(1).transform(value => value === 'interview-non-promotional-handout' ? 'non-promotional-handout' : value).nullable(),
  note: optionalText(1000),
  sortOrder: z.int().min(0).max(9999),
  isActive: z.boolean(),
  blocks: z.array(blockSchema).max(24),
  links: z.array(linkSchema).max(30),
  changeSummary: z.string().trim().max(500).default(''),
};
const withRowRules = <T extends z.ZodRawShape>(shape: T, existing = false) => z.object(shape).superRefine((data, context) => {
  const row = data as {
    subjectId?: string | null;
    categoryId?: string | null;
    blocks?: Array<{ startSlot: number; endSlot: number }>;
  };
  if (row.categoryId && !row.subjectId) {
    context.addIssue({ code: 'custom', path: ['categoryId'], message: '关联帖子分类前必须选择学科分区' });
  }
  const plan=data as {year:number;promotionKind?:string|null;productTargets?:unknown[]|null;blocks?:z.infer<typeof blockSchema>[]};
  if(plan.promotionKind && (!row.subjectId || !row.categoryId) || plan.productTargets?.length&&plan.promotionKind!=='h')context.addIssue({code:'custom',message:'请核对推广类别与产品'});
  const window = annualWindow(plan.year);
  for (const block of plan.blocks ?? []) {
    const t = block.timing;
    if (!t) continue;
    if (!plan.promotionKind || (t.mode === 'na') !== (plan.promotionKind === 'n'))
      context.addIssue({code:'custom', message:'投放方式与本行不符'});
    // 旧规划可以从相邻年表继续安排，真实日期与建档年可能不同。
    if ((!existing && (t.b < window.start || t.a > window.end)) || t.b < annualWindow(2000).start || block.startSlot !== annualSlot(t.a, plan.year) || block.endSlot !== annualSlot(t.b, plan.year))
      context.addIssue({code:'custom', message:'请核对规划年度和起止日期'});
    const paid = t.mode === 'two' || t.mode === 'full';
    const ranges = block.promotionRanges;
    if (paid ? ranges.length !== 1 || ranges[0].startSlot !== block.startSlot || ranges[0].endSlot !== annualSlot(t.stop || t.b, plan.year) : ranges.length > 0)
      context.addIssue({code:'custom', message:'付费区间与投放方式不一致'});
  }
  const overlaps = overlappingBlockPairs(row.blocks ?? [], plan.year);
  for (const [left, right] of overlaps) {
    context.addIssue({
      code: 'custom',
      path: ['blocks'],
      message: `第 ${left + 1} 和第 ${right + 1} 个时间块时间重叠`,
    });
  }
});

export const createAnnualPlanSchema = withRowRules(rowFields);
export const savedAnnualPlanSchema = withRowRules(rowFields, true);
export const updateAnnualPlanSchema = withRowRules({
  ...rowFields,
  periodIds:z.array(z.uuid().nullable()).max(24).optional(),
  expectedVersionNumber: z.int().min(0),
}, true).refine(({blocks,periodIds})=>{
  if(!periodIds)return true;
  const saved=periodIds.filter(Boolean);
  return blocks.length===periodIds.length && new Set(saved).size===saved.length;
},{message:'请重新打开规划，核对时间安排。'});
export const restoreAnnualPlanSchema = z.object({
  versionNumber: z.int().min(0),
  expectedVersionNumber: z.int().min(0),
});
export const annualPlanYearSchema = z.object({
  year: z.int().min(2000).max(9999),
  instructions: optionalText(3000),
  expectedUpdatedAt:z.string().nullable().optional(),
});

export type AnnualPlanInput = z.infer<typeof createAnnualPlanSchema>;

export function chronologicalBlocks(input: AnnualPlanInput) {
  return [...input.blocks].sort((left, right) => blockDates(left, input.year)[0].localeCompare(blockDates(right, input.year)[0]) || left.sortOrder - right.sortOrder);
}

export function normalizedPlanInput(input: AnnualPlanInput) {
  return {
    ...input,
    subjectId: input.subjectId ?? null,
    categoryId: input.categoryId ?? null,
    courseName: null,
    note: input.note ?? null,
    countsTowardPromotion: input.blocks.some(block => block.promotionRanges.length > 0),
    blocks: chronologicalBlocks(input)
      .map((block, index) => ({
        ...block,
        label: block.label || input.rowName,
        promotionRanges: [...block.promotionRanges].sort((a, b) => a.startSlot - b.startSlot),
        sortOrder: index * 10,
      })),
    links: [...input.links]
      .sort((left, right) => left.sortOrder - right.sortOrder)
      .map((link) => ({ ...link })),
  };
}

export function buildAnnualPlanSnapshot(
  input: AnnualPlanInput,
  names: { subjectName: string | null; categoryName: string | null },
): AnnualPlanSnapshotV4 {
  const normalized = normalizedPlanInput(input);
  return {
    schemaVersion: 4,
    row: {
      ...(normalized.promotionKind?{promotionKind:normalized.promotionKind,productTargets:normalized.productTargets??[]}:{}),
      year: normalized.year,
      sectionKey: normalized.sectionKey,
      sectionLabel: normalized.sectionLabel,
      subjectId: normalized.subjectId,
      subjectName: names.subjectName,
      rowName: normalized.rowName,
      categoryId: normalized.categoryId,
      categoryName: names.categoryName,
      courseName: normalized.courseName,
      note: normalized.note,
      sortOrder: normalized.sortOrder,
      isActive: normalized.isActive,
      countsTowardPromotion: normalized.countsTowardPromotion,
    },
    blocks: normalized.blocks,
    links: normalized.links,
  };
}

export function snapshotsEqual(left: AnnualPlanSnapshot, right: AnnualPlanSnapshot) {
  const content=(snapshot:AnnualPlanSnapshot)=>{const value=normalizeSnapshot(snapshot);const {sortOrder,...row}=value.row;return {...value,row};};
  return isDeepStrictEqual(content(left),content(right));
}

export function diffAnnualPlanSnapshots(previous: AnnualPlanSnapshot | null, next: AnnualPlanSnapshot): string[] {
  if (!previous) return ['创建规划行'];
  const changes: string[] = [];
  const fields: Array<[keyof AnnualPlanSnapshot['row'], string]> = [
    ['year', '年份'],
    ['sectionKey', '分区'],
    ['sectionLabel', '分区名称'],
    ['subjectId', '学科关联'],
    ['rowName', '规划项目名称'],
    ['categoryId', '帖子分类'],
    ['promotionKind','推广类别'],
    ['note', '备注'],
    ['isActive', '启用状态'],
  ];
  for (const [field, label] of fields) {
    if (JSON.stringify(previous.row[field]) !== JSON.stringify(next.row[field])) changes.push(`修改${label}`);
  }
  if (!isDeepStrictEqual(previous.row.productTargets??[],next.row.productTargets??[])) changes.push('调整产品与班别');
  if (!isDeepStrictEqual(normalizeSnapshot(previous).blocks, normalizeSnapshot(next).blocks)) changes.push('调整时间块');
  if (!isDeepStrictEqual(previous.links, next.links)) changes.push('修改 SOP / 帖集链接');
  return changes.length ? changes : ['更新规划行'];
}

export function annualPlanIssues(issues: z.core.$ZodIssue[]) {
  const fields: Record<string, string[]> = {};
  for (const issue of issues) {
    const field = String(issue.path?.[0] ?? 'form');
    (fields[field] ??= []).push(validationMessage(issue));
  }
  return fields;
}

export const copyAnnualPlanSchema = z.object({ targetYear: z.int().min(2000).max(9999) });

/** 保留旧月份字段供兼容部署读取；数量规则不再参与新数据写入。 */
export function annualPlanBlockValues(planId: string, block: AnnualPlanSnapshotV4['blocks'][number]) {
  return {
    planId, ...block,
    startMonth: Math.ceil(block.startSlot / 2),
    endMonth: Math.ceil(block.endSlot / 2),
    ruleType: null, monthlyFrequency: null, quantityParts: null,
  };
}
