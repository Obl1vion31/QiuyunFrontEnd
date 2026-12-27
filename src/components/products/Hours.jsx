import React, { useState } from 'react';
import { hourParts, validHours } from './validate.js';

// 仍沿用历史记录中的单个时长字符串。只选了区间、还没有输入时，保持空值。
export function HoursInput({ label, value, change, fixed }) {
  const [emptyRange, setEmptyRange] = useState(false);
  const parts = hourParts(value);
  const range = !fixed && (value ? parts.length > 1 : emptyRange);
  const invalid = !validHours(value) || (fixed && !!value && (parts.length > 1 || Number(value) <= 0));
  function assign(a, b) {
    if (![a, b].every((v) => /^\d*(?:\.\d*)?$/.test(v))) return;
    setEmptyRange(true);
    change(a || b ? a + '–' + b : '');
  }
  function field(name, v, update, unit) {
    return (
      <span className="hours">
        <input
          aria-label={name}
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={invalid}
          value={v}
          onChange={(e) => update(e.target.value.trim())}
        />
        {unit && <span>小时</span>}
      </span>
    );
  }
  return (
    <span className={'item-hours' + (range ? ' is-range' : '')}>
      {!fixed && (
        <select
          aria-label={label + '类型'}
          value={range ? '区间' : '固定'}
          onChange={(e) => {
            if (e.target.value === '区间') assign(value, '');
            else {
              setEmptyRange(false);
              change(parts[0]);
            }
          }}
        >
          <option>固定</option>
          <option>区间</option>
        </select>
      )}
      {range ? (
        <>
          {field(label + '起点', parts[0], (v) => assign(v, parts[1] || ''), false)}
          <span aria-hidden="true">–</span>
          {field(label + '终点', parts[1] || '', (v) => assign(parts[0], v), true)}
        </>
      ) : (
        field(label, value, change, true)
      )}
    </span>
  );
}

export default function HoursCheck({ x }) {
  const summary = x.g === 'overview';
  const checks = x.totals.filter(({ key }) => summary || key === x.g);
  if (!checks.length) return null;
  return (
    <div className={'time-check' + (summary ? ' totals' : '')} aria-live="polite">
      {checks.map(({ key, name, value, issue }) => (
        <div key={key} data-match={issue ? 'warn' : 'ok'}>
          <span>{name}合计</span>
          {summary && key === 'study' && !x.table.derive && x.table.stages.some((v) => v === null) ? (
            <button className="doc-link" type="button" onClick={() => x.nav('study')}>
              已填 {x.table.stages.reduce((a, b) => a + (b?.[0] || 0), 0) / 100} 小时 · 查看待补阶段 ›
            </button>
          ) : (
            <strong>
              {value}
              {value && issue && '，'}
              {issue ? (summary ? issue.replace(/^比总时长/, '') : issue) : ' ✓'}
            </strong>
          )}
        </div>
      ))}
    </div>
  );
}
