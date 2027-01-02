import { z } from 'zod';
import { productStates, seriesNames } from './products';

const text = z.string().max(30000);
const id = z
  .string()
  .regex(/^[a-zA-Z0-9][\w-]{0,79}$/)
  .refine((v) => !(v in Object.prototype));
const ids = z.array(id).refine((items) => new Set(items).size === items.length);
const fee = z.string().regex(/^(?:\d{1,8}(?:\.\d{1,2})?)?$/);
const three = z.tuple([fee, fee, fee]);
const planned = z
  .string()
  .regex(/^(?:[1-9]\d{0,2})?$/)
  .optional();
const group = z.strictObject({
  id,
  code: z
    .string()
    .regex(/^[A-Z][A-Z0-9]{0,19}$/)
    .optional(),
  planned,
  num: z.string().regex(/^\d{3,}$/),
  name: z.string().trim().min(1).max(32),
});
const info = z.strictObject({
  planned,
  ruleId: z.uuid(),
  series: z.enum(seriesNames),
  format: z.string().min(1).max(40),
  stem: z
    .string()
    .max(80)
    .regex(/^[A-Z0-9]+(-[A-Z0-9]+)*$/),
  manual: z.boolean(),
  alias: z.string().max(150),
  owners: z.array(z.string().min(1)).max(2),
  status: z.enum(productStates),
});
const fit = z.strictObject({ focus: text, students: text, foundation: text });
const people = z.array(z.string().min(1).max(160));
const enroll = z.strictObject({
  opens: text,
  closes: text,
  opening: text,
  workflow: text,
  contact: people,
  first: people,
  second: people,
  promo: people,
});
const overview = z.strictObject({
  mode: z.enum(['', '区间', '固定时长']),
  min: text,
  max: text,
  fixed: text,
  schedule: text,
  start: text.max(65),
  end: text.max(65),
});
const handouts = z.array(
  z.strictObject({
    id,
    isGroup: z.boolean().optional(),
    cols: z.tuple([text, text]),
  }),
);
const study = z.strictObject({
  unsegmented: z.literal(true).optional(),
  preclass: z.boolean(),
  test: text,
  trial: text,
  stages: z.array(
    z.strictObject({
      id,
      cols: z.tuple([text, text, text, text, text]),
      books: ids.optional(),
    }),
  ),
});
// 老版本只记录一门课和一个所属阶段。原始版本保留原样，查看时投影到新表。
const unitBase = z.strictObject({ id, cols: z.tuple([text, text]) });
const legacyUnit = unitBase.extend({ stageId: z.string() });
const item = unitBase.extend({
  kind: z.enum(['子课程', '配套']),
  unit: z.enum(['小时', '次', '不计量']),
  count: z.boolean(),
  offer: z.enum(['包含在学费内', '赠送', '额外付费']),
  scope: z.enum(['none', 'some', 'all']),
  picks: ids,
  parts: z.record(id, text),
  note: text,
  src: z
    .strictObject({
      pid: z.uuid(),
      id,
      run: id.optional(),
      title: text,
      rev: z.int().positive(),
      snapshot: z.string().max(400000),
    })
    .optional(),
});
const courses = z.strictObject({
  noItems: z.literal(true).optional(),
  units: z.array(z.union([item, legacyUnit])),
});
const links = z.array(z.strictObject({ ids, members: z.record(id, id), hours: text }));
const price = z.strictObject({
  unit: z.enum(['', '按人', '按人按小时', '按小时']),
  cycle: z.enum(['', '按月预缴', '按阶段收款', '一次性收款', '按次结算', '其他']),
  bill: text,
  perPerson: three,
  plans: z
    .array(
      z.strictObject({
        id,
        cols: z.tuple([z.string().max(40)]),
        stages: ids,
        omit: ids,
        quote: three,
      }),
    )
    .optional(),
});
const special = z.record(id, three);
const service = z.strictObject({
  delivery: text,
  replay: text,
  help: text,
  gift: text,
  distribution: text,
});
const policy = z.strictObject({
  change: text,
  late: text,
  carry: text,
  refund: text,
  limits: text,
});
const bank = z.strictObject({
  coverage: text,
  selection: text,
  categories: z.array(text),
  sets: z.array(z.strictObject({ id, cols: z.array(text).min(2) })),
});
const usage = z.strictObject({ public: text, permit: text, internal: text });
const byRun = <T extends z.ZodType>(shape: T) => z.strictObject({ byRun: z.record(id, shape) });
// 第一次分班后，只把各班独立填写的字段拆开。资料、合班关系和教师成本始终留在产品上。
const single = z.strictObject({
  info,
  runs: z.array(group).length(0),
  fit,
  enroll,
  overview: overview.extend({ handouts }),
  study,
  courses,
  price: price.extend({
    special,
    rows: z.array(z.tuple([fee, fee, fee, fee])).length(3),
  }),
  service,
  policy,
  bank,
  usage,
});
const multi = z.strictObject({
  info,
  runs: z.array(group).min(1),
  fit: byRun(fit),
  enroll: byRun(enroll),
  overview: byRun(overview).extend({ handouts }),
  study: byRun(study),
  courses: byRun(courses).extend({ links }),
  price: byRun(price.extend({ rows: z.array(three).length(3) })).extend({
    pay: three,
    special,
  }),
  service: byRun(service),
  policy: byRun(policy),
  bank: byRun(bank),
  usage: byRun(usage),
});
export const documentSchema = z.union([single, multi]);
export type ProductDocument = z.infer<typeof documentSchema>;

// 旧表用一个格子记录用途和年份。保留原文和原列顺序，读取时不推断日期、不回写历史快照。
export function withQuestionHeaders(doc: ProductDocument): ProductDocument {
  const banks = 'byRun' in doc.bank ? Object.values(doc.bank.byRun) : [doc.bank];
  for (const table of banks) {
    if (table.categories !== undefined) continue;
    table.categories = table.sets.length ? ['纯数', '力学', '概率与统计'] : [];
    for (const row of table.sets) row.cols.splice(1, 0, '');
  }
  return doc;
}
