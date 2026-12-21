import { interviewCourse } from './course-names';
export const seriesNames = ['STEP', 'TMUA', 'ESAT', interviewCourse] as const;
export type Series = (typeof seriesNames)[number];
export const productStates = ['草稿', '在售', '已停售'] as const;
export const seriesCode = (series: Series) => (series === interviewCourse ? 'INTERVIEW' : series);
export const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, '-');
export const formatRevision = (revision: number) => 'V' + Math.floor(revision / 10) + '.' + (revision % 10);

export type Rule = { id: string; series: Series; format: string; code: string; revision: number };
export type ProductDetails = {
  ruleId: string;
  series: Series;
  format: string;
  stem: string;
  manual: boolean;
  status: (typeof productStates)[number];
  alias: string;
  owners: string[];
};
export type Product = { id: string; year: number; revision: number; details: ProductDetails };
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
export const stemFor = (rule: Rule) => 'P-MATH-' + seriesCode(rule.series) + '-' + rule.code;
export const fullCode = (product: Product) => product.details.stem + '-' + product.year;
export const defaultDetails = (rule: Rule): ProductDetails => ({
  ruleId: rule.id,
  series: rule.series,
  format: rule.format,
  stem: stemFor(rule),
  manual: false,
  status: '草稿',
  alias: '',
  owners: [],
});
export const fields = {
  series: '课程系列',
  format: '班型',
  stem: '产品编号',
  manual: '编号方式',
  status: '产品状态',
  alias: '别名',
  owners: '负责人',
};
export const detailKeys = Object.keys(fields) as (keyof typeof fields)[];
export function differences(a: ProductDetails, b: ProductDetails) {
  return detailKeys.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}
