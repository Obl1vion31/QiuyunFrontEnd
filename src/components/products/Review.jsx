import React, { useState } from 'react';
import { Dialog } from './Dialog';
import { groups } from './model.js';
import { reviewScopes } from './product-review.js';

export function Add({ children, ...props }) {
  return (
    <button type="button" className="doc-add" {...props}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 2.5v11M2.5 8h11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      添加{children}
    </button>
  );
}

export function EmptyChoice({ x }) {
  const study = x.g === 'study';
  const field = study ? 'unsegmented' : 'noItems';
  const selected = !!x.value[field];
  return (
    <button
      type="button"
      className="doc-confirm"
      aria-pressed={selected}
      onClick={() => x.set({ [field]: !selected })}
    >
      {selected ? '✓ 已确认 · ' : ''}
      {study ? '不分阶段教学' : '无子课程或配套项目'}
    </button>
  );
}

export function Badge({ items, mini = false }) {
  const count = items.filter((row) => !row.ask).length;
  const ask = items.length - count;
  return (
    <>
      {count > 0 && (
        <span
          aria-label={'待补 ' + count + ' 项'}
          title={'待补 ' + count + ' 项'}
          className={'doc-badge' + (mini ? ' doc-mini' : '')}
        >
          {mini ? count : '待补 ' + count + ' 项'}
        </span>
      )}
      {ask > 0 && (!mini || !count) && (
        <span className={'doc-badge doc-ask' + (mini ? ' doc-mini' : '')} title={ask + ' 项待确认'}>
          待确认
        </span>
      )}
    </>
  );
}
export function FieldTag({ rows, k }) {
  const found = rows.filter((r) => r.k === k);
  if (!found.length) return null;
  return found.some((r) => !r.ask) ? (
    <span className="doc-flag">待补</span>
  ) : (
    <span className="doc-flag doc-ask">待确认</span>
  );
}
export function Summary({ rows, confirmed }) {
  return (
    <p className="doc-summary">{confirmed || rows.map((r) => r.label + (r.ask ? '？' : '')).join('、')}</p>
  );
}

export function Gaps({ initial, rows, go, onClose, run, title, year, dirty, draft }) {
  const [filter, set] = useState(initial);
  const todo = rows.filter((r) => !r.ask);
  const ask = rows.filter((r) => r.ask);
  const options = [['all', '全部待补', todo]];
  if (run)
    options.push(
      ['local', run, todo.filter((r) => !r.shared)],
      ['shared', '各班别共用', todo.filter((r) => r.shared)],
    );
  if (ask.length) options.push(['ask', '待确认', ask]);
  const visible = options.find(([key]) => key === filter)[2];
  const scope = run ? '当前班别和共用资料' : '当前产品';
  return (
    <Dialog
      secondary
      width={818}
      title="待补资料"
      subtitle={[year + ' ' + title, run, dirty ? '含未保存的修改' : draft ? '当前草稿' : '当前生效版']
        .filter(Boolean)
        .join(' · ')}
      onClose={onClose}
      footer={
        <span className="doc-foot">
          {filter === 'ask' ? '待确认的内容单独列出，不计入待补。' : '只统计' + scope + '，选填内容不计入。'}
        </span>
      }
    >
      <div className="doc-list" data-ask={filter === 'ask'}>
        <div className="doc-filters" role="group" aria-label="筛选资料">
          {options.map(([key, name, list]) => (
            <button
              type="button"
              key={key}
              onClick={(e) => {
                set(key);
                e.currentTarget.closest('.pc-body').scrollTop = 0;
              }}
              aria-pressed={key === filter}
            >
              {name}
              <b>{list.length}</b>
            </button>
          ))}
        </div>
        {!visible.length ? (
          <div className="doc-complete">
            {filter === 'all' && !ask.length ? scope + '都已填齐。' : '这里没有待补资料。'}
          </div>
        ) : (
          <div className="doc-rows">
            {visible.map((r, i) => (
              <button
                type="button"
                key={r.g + r.k + i}
                onClick={async () => {
                  await onClose();
                  go(r.g, r.k, r.focus);
                }}
              >
                <span>{groups[r.g]}</span>
                <strong>{r.label}</strong>
                <span className={run && r.shared ? 'doc-shared' : ''}>
                  {run ? (r.shared ? '各班别共用' : run) : ''}
                </span>
                <b>
                  {r.ask ? '去确认' : '去填写'}
                  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                    <path
                      d="m6 3 5 5-5 5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </b>
              </button>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}

// 预览按合并后的完整草稿重算，补一项也可能使新的报价或阶段明细适用。
export function ImportReview({ before, after }) {
  const previous = reviewScopes(before);
  const next = reviewScopes(after);
  return (
    <section className="doc-preview">
      <strong>导入前后 · 待补资料</strong>
      {next.map(({ name, rows }, i) => {
        const old = previous[i].rows.filter((r) => !r.ask);
        const remaining = rows.filter((r) => !r.ask);
        const asks = rows.filter((r) => r.ask);
        const internal = rows.filter((r) => r.internal);
        const items = [...remaining, ...asks];
        const label = (
          <>
            {name}　{old.length} 项 → {remaining.length} 项
            {internal.length ? '（含 ' + internal.length + ' 项管理员手填）' : ''}
            {asks.length ? '　另有 ' + asks.length + ' 项待确认' : ''}
          </>
        );
        return items.length ? (
          <details key={name}>
            <summary>{label}</summary>
            {items.map((r, j) => (
              <p key={j}>
                <span className={'doc-flag' + (r.ask ? ' doc-ask' : '')}>{r.ask ? '待确认' : '待补'}</span>{' '}
                {groups[r.g]} · {r.label}
              </p>
            ))}
          </details>
        ) : (
          <div key={name}>{label}</div>
        );
      })}
    </section>
  );
}
