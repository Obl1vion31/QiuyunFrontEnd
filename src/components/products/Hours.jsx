import React from 'react';
import { validHours, durationIssue } from './validate';
import { effective } from './batch';
function hours(rows) {
  if (!rows.length) return null;
  const values = rows.map((r) => r.cols[1].trim());
  if (values.some((v) => !v || !validHours(v))) return { incomplete: true };
  const ranges = values.map((s) => s.split(/\s*[-–—~至]\s*/).map((v) => Math.round(Number(v) * 100)));
  // 分别相加区间的两个端点，保留到 0.01 小时。
  const a = ranges.reduce((n, p) => n + p[0], 0) / 100,
    b = ranges.reduce((n, p) => n + p.at(-1), 0) / 100;
  return { min: a, max: b, value: (a === b ? String(a) : a + '–' + b) + ' 小时' };
}
export default function HoursCheck({ x }) {
  const { overview, study, courses } = effective(x.doc, x.run);
  const fixed =
    overview.mode === '固定时长' && overview.fixed && !durationIssue(overview)
      ? Number(overview.fixed)
      : null;
  const interval = overview.mode === '区间' && overview.min && overview.max && !durationIssue(overview);
  const groups = [
    { key: 'study', name: '教学阶段', sum: hours(study.stages) },
    { key: 'courses', name: '子课程', sum: hours(courses.units) },
  ];
  const shown = groups.filter(({ key, sum }) => sum && (x.g === 'overview' || key === x.g));
  if (!shown.length) return null;
  return (
    <div className="time-check" aria-live="polite">
      {x.g !== 'overview' && (fixed || interval) && (
        <span>预计总时长　{fixed || overview.min + '–' + overview.max} 小时</span>
      )}
      {shown.map(({ key, name, sum }) => {
        if (sum.incomplete) return <span key={key}>{name}合计　时长待补</span>;
        const check = fixed !== null && sum.min === sum.max;
        const diff = check ? Math.round((sum.min - fixed) * 100) / 100 : null;
        return (
          <span key={key} data-match={check ? (diff ? 'warn' : 'ok') : ''}>
            {name}合计　<b>{sum.value}</b>
            {check &&
              (diff
                ? '，比总时长' + (diff > 0 ? '多' : '少') + ' ' + Math.abs(diff) + ' 小时，请核对'
                : '　✓ 与总时长一致')}
          </span>
        );
      })}
    </div>
  );
}
