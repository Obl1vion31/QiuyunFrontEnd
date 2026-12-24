export const good = (x) => /^\d{1,8}(\.\d{1,2})?$/.test(x);
export function check(row) {
  const [hi, deal, floor] = row;
  if (row.some((x) => x !== '' && !good(x))) return '请输入非负金额，最多保留两位小数';
  if (hi && deal && Number(hi) < Number(deal)) return '优惠价不能高于最高对外价';
  if (deal && floor && Number(deal) < Number(floor)) return '底价不能高于优惠价';
  if (hi && floor && Number(hi) < Number(floor)) return '底价不能高于最高对外价';
  return '';
}
export const hourParts = (value) => value.trim().split(/\s*[-–—~至]\s*/);
export function validHours(x) {
  if (!x) return true;
  const parts = hourParts(x);
  return (
    parts.length <= 2 &&
    parts.every((n) => /^\d{1,4}(\.\d{1,2})?$/.test(n)) &&
    Number(parts[0]) <= Number(parts.at(-1))
  );
}
export function durationIssue(v) {
  const values = v.mode === '区间' ? [v.min, v.max] : v.mode === '固定时长' ? [v.fixed] : [];
  if (values.every((t) => !t.trim())) return '';
  if (values.some((t) => !t.trim())) return '请填写完整的时长区间，或将两项都留空。';
  if (values.some((t) => !/^\d{1,4}(?:\.\d{1,2})?$/.test(t.trim()) || Number(t) <= 0))
    return '总时长请填写大于 0 的小时数，最多两位小数。';
  if (values.length === 2 && Number(v.min) > Number(v.max)) return '区间左侧的小时数不能大于右侧。';
  return '';
}

import { classify, effective, allUnits, validatePlan } from './batch.js';
import { specs, groups } from './model.js';
// 草稿允许留空，也保留切换总时长类型前填好的区间。只有更新版本时要求精确相等。
export function hourChecks({ overview, study, courses }) {
  if (overview.mode !== '固定时长') return [];
  const total = overview.fixed && !durationIssue(overview) ? Math.round(Number(overview.fixed) * 100) : null;
  return [
    ['study', '正课阶段', study.stages],
    ['courses', '子课程', courses.units],
  ].flatMap(([key, name, rows]) => {
    if (!rows.length) return [];
    // 按百分之一小时求和，避免 0.1 + 0.2 与 0.3 不相等。
    let sum = 0;
    for (const [index, { cols }] of rows.entries()) {
      const value = cols[1].trim();
      if (!value || !validHours(value) || hourParts(value).length !== 1 || Number(value) <= 0) {
        const item = cols[0].trim() || '第 ' + (index + 1) + ' 项';
        return [{ key, name, issue: '「' + item + '」' + (value ? '请填固定时长' : '未填时长') }];
      }
      sum += Math.round(Number(value) * 100);
    }
    const diff = total === null ? null : sum - total;
    const issue =
      diff === null
        ? '请填写预计总时长'
        : diff
          ? '比总时长' + (diff > 0 ? '多' : '少') + ' ' + Math.abs(diff) / 100 + ' 小时'
          : '';
    return [{ key, name, value: sum / 100 + ' 小时', issue }];
  });
}

export function publicationHoursIssue(doc) {
  for (const run of doc.runs.length ? doc.runs : [null]) {
    // effective 取合班共用的课时，每个班别各核对一次。
    const body = effective(doc, run?.id);
    if (body.overview.mode !== '固定时长') continue;
    const prefix = run ? run.name + ' · ' : '';
    if (!body.overview.fixed.trim() || durationIssue(body.overview))
      return prefix + '请填写固定的预计总时长。';
    const failed = hourChecks(body).find((item) => item.issue);
    if (failed)
      return prefix + failed.name + (failed.value ? '合计 ' + failed.value + '，' : '') + failed.issue + '。';
  }
  return '';
}

export function validateBody(next) {
  const runs = new Set(next.runs.map((r) => r.id));
  const unique = (rows) => new Set(rows.map((row) => row.id)).size === rows.length;
  validatePlan(next);
  if (!unique(next.runs) || new Set(next.runs.map((r) => r.num)).size !== next.runs.length)
    throw Error('班别编号无效，请重新打开产品。');
  for (const group of Object.values(next))
    if (
      group.byRun &&
      (Object.keys(group.byRun).length !== runs.size || Object.keys(group.byRun).some((id) => !runs.has(id)))
    )
      throw Error('班别资料不完整。');
  const books = next.overview.handouts;
  const types = new Set(books.filter((r) => r.isGroup).map((r) => r.id));
  const known = new Set(books.filter((r) => !r.isGroup).map((r) => r.id));
  if (!unique(books) || books.some((r) => !r.isGroup && !types.has(r.cols[1])))
    throw Error('课件资料类型无效。');
  for (const l of next.courses.links || [])
    if (!validHours(l.hours) || l.ids.length !== Object.keys(l.members).length)
      throw Error('请检查合班时长和班别。');
  const ids = new Set(allUnits(next).map((r) => r.id));
  if (Object.keys(next.price.special).some((k) => !ids.has(k))) throw Error('子课程到手价没有对应的课程。');
  classify(next);
  if (next.overview.handouts.some((r) => r.isGroup && !r.cols[0].trim())) throw Error('请为新类型填写名称。');
  for (const batch of next.runs.length ? next.runs : [null]) {
    const v = effective(next, batch?.id);
    if (!unique(v.study.stages) || !unique(v.courses.units) || !unique(v.bank.sets))
      throw Error('重复的教学记录。');
    if (!v.study.preclass && (v.study.test || v.study.trial)) throw Error('请先添加课前安排。');
    if (
      v.study.stages.some((s) => s.books?.some((k) => !known.has(k))) ||
      v.courses.units.some((u) => u.stageId && !v.study.stages.some((s) => s.id === u.stageId))
    )
      throw Error('请核对资料和阶段关联。');
    if (
      (v.price.unit !== '按人' && v.price.perPerson.some(Boolean)) ||
      (v.price.unit === '按人' && v.price.rows.some((r) => r.slice(0, 3).some(Boolean)))
    )
      throw Error('请核对缴费模式和销售报价。');
    const prefix = batch ? batch.name + ' · ' : '';
    {
      if (v.price.unit === '按人' && check(v.price.perPerson)) throw Error(prefix + check(v.price.perPerson));
      for (const row of v.price.rows) if (check(row)) throw Error(prefix + check(row));
      if (!v.price.unit && v.price.rows.some((r) => r.slice(0, 3).some(Boolean)))
        throw Error(prefix + '请在「师资与定价」选择缴费模式。');
    }
    const fail = durationIssue(v.overview);
    if (fail) throw Error(prefix + fail);
    for (const [k, [prop, labels]] of Object.entries(specs))
      if (v[k][prop].some((s) => !s.cols[0].trim()))
        throw Error(prefix + '请填写「' + groups[k] + '」中的' + labels[0] + '。');
    if ([...v.study.stages, ...v.courses.units].some((r) => !validHours(r.cols[1])))
      throw Error(prefix + '阶段和子课程的时长请填小时数或从小到大的范围，如 2 或 2–4，也可以留空。');
    const err = countError(v.bank);
    if (err) throw Error(prefix + err);
    if (v.bank.categories.some((c) => !c.trim())) throw Error(prefix + '请填写列名，或移除不需要的空列。');
  }
}
export const validCount = (s) => /^\d{1,7}$/.test(s);
export function countError({ sets, categories }) {
  if (sets.some((row) => row.cols.length !== categories.length + 2)) return '题数与表头列数不一致，请核对。';
  const names = categories.map((n) => n.trim().toUpperCase());
  const duplicate = names.find((n, i) => n && names.indexOf(n) !== i);
  if (duplicate) return '有两列都叫「' + duplicate + '」，请换一个列名。';
  if (sets.some((row) => row.cols.slice(2).some((v) => v !== '' && !validCount(v))))
    return '题数请填 0 到 9999999 的整数，没统计的格子先留空。';
  return '';
}
