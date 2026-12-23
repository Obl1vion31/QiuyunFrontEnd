import { interviewCourse } from './course-names';
export const seriesNames = ['STEP', 'TMUA', 'ESAT', interviewCourse] as const;
export type Series = (typeof seriesNames)[number];
export const productStates = ['草稿', '在售', '已停售'] as const;
export const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, '-');
export const formatRevision = (revision: number) => 'V' + Math.floor(revision / 10) + '.' + (revision % 10);

export type Rule = {
  id: string;
  scope: 'series' | 'format';
  name: string;
  code: string;
  revision: number;
};
const formatOrder = ['一对一', '寒假班', '暑假班', '冲刺班', '小班', '多对一'];
function rank(order: readonly string[], name: string) {
  const index = order.indexOf(name);
  return index < 0 ? order.length : index;
}
export const formatRank = (name: string) => rank(formatOrder, name);

export function options(rules: Rule[], scope: Rule['scope']) {
  const priority = (r: Rule) => (scope === 'series' ? rank(seriesNames, r.name) : formatRank(r.name));
  return rules.filter((r) => r.scope === scope).sort((a, b) => priority(a) - priority(b));
}
export type ProductDetails = {
  ruleId: string;
  series: Series;
  format: string;
  stem: string;
  manual: boolean;
  status: (typeof productStates)[number];
  planned?: string;
  alias: string;
  owners: string[];
};
export const productVisibility = ['未上线', '已上线', '已下线'] as const;
export type Visibility = (typeof productVisibility)[number];
export type Product = {
  visibility: Visibility;
  runs: { name: string }[];
  token: string | null;
  id: string;
  year: number;
  revision: number;
  hasDraft?: boolean;
  details: ProductDetails;
};
export type Catalog = {
  years: number[];
  rules: Rule[];
  products: Product[];
  admins: { id: string; name: string }[];
};
export type Version = {
  revision: number;
  details: ProductDetails;
  savedAt: string;
  author: string;
  summary: string;
};
export const productName = (details: ProductDetails) => details.series + ' ' + details.format;
export const stemFor = (series: Rule, format: Rule) => 'P-MATH-' + series.code + '-' + format.code;
export const fullCode = (product: Product) => product.details.stem + '-' + product.year;
export const defaultDetails = (series: Rule, rule: Rule): ProductDetails => ({
  ruleId: rule.id,
  series: series.name as Series,
  format: rule.name,
  stem: stemFor(series, rule),
  manual: false,
  status: '草稿',
  alias: '',
  owners: [],
});
export const fields = {
  subject: '学科',
  series: '课程系列',
  format: '班型',
  stem: '产品编号',
  manual: '编号方式',
  alias: '别名',
  owners: '负责人',
};
export const detailKeys = Object.keys(fields).filter((k) => k !== 'subject') as (keyof ProductDetails)[];
export function differences(a: ProductDetails, b: ProductDetails) {
  return detailKeys.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}
