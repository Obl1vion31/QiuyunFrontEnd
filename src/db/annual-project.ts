import type { AnnualTarget } from './schema';

type Identity = {
  subjectId: string | null;
  categoryId: string | null;
  rowName: string;
  productTargets?: AnnualTarget[] | null;
};

// 班别和产品的勾选顺序、产品的保存版本不改变推广对象。空班别表示整个产品。
export function annualProject(row: Identity, kind: string) {
  const targets = (row.productTargets ?? [])
    .map((p) => [p.id, [...p.classes].sort()] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  const name = row.rowName.trim();
  const suffix = targetName({ ...row, rowName: '' });
  const project =
    kind === 'h' && name.length > suffix.length && name.endsWith(suffix)
      ? name.slice(0, -suffix.length)
      : name;
  return JSON.stringify([row.subjectId, kind, row.categoryId, project, targets]);
}

// 同年同学科的行名须唯一。遇到同名的不同推广对象时，用实际产品与班别区分。
export function targetName(row: Identity) {
  const detail =
    [...(row.productTargets ?? [])]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((p) => [p.year + ' ' + p.name, ...[...p.classes].sort()].join(' · '))
      .join('、') || '未关联产品';
  const suffix = '（' + detail.slice(0, 130) + '）';
  return row.rowName.slice(0, 200 - suffix.length) + suffix;
}
