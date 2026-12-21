import React, { useState } from 'react';
import { normalizeCode, seriesNames, seriesCode, type Rule, type Series } from '../../data/products';
import { courseTone } from '../../data/course-colors';
import { Dialog, type PanelProps } from './Dialog';

const order = ['1V1', '1VN-REGULAR', '1VN-SPRINT', '1VN-SMALL', 'NV1'];
export function options(rules: Rule[], series: string) {
  return rules
    .filter((r) => r.series === series)
    .sort((a, b) => (order.indexOf(a.code) + 1 || 99) - (order.indexOf(b.code) + 1 || 99));
}
export function RuleTable(p: PanelProps) {
  const [series, filter] = useState('');
  const [query, search] = useState('');
  const [draft, set] = useState<Rule>();
  const [message, notify] = useState('');
  const original = p.catalog.rules.find((r) => r.id === draft?.id);
  const changed = !!draft && (!original || draft.format !== original.format || draft.code !== original.code);
  const list = seriesNames
    .flatMap((s) => options(p.catalog.rules, s))
    .filter(
      (r) =>
        (!series || r.series === series) && [r.format, r.code].some((v) => v.includes(normalizeCode(query))),
    );
  const action = draft
    ? {
        kind: 'rule' as const,
        previous: original ? { id: original.id, revision: original.revision } : null,
        series: draft.series,
        format: draft.format,
        code: draft.code,
      }
    : undefined;
  return (
    <Dialog
      {...p}
      title="班型对应编号表"
      width={880}
      dirty={changed}
      stay
      action={action}
      submit="保存编号"
      disabled={!changed || !draft?.format.trim() || !draft.code.trim()}
      footer={
        draft
          ? '已有产品和历史版本的编号保持不变。'
          : message || '选择课程系列和班型后，建档时会自动生成产品编号。'
      }
      onSaved={(v) => {
        p.onSaved(v);
        filter(draft!.series);
        search('');
        set(undefined);
        notify('编号已保存');
      }}
    >
      {draft ? (
        <div className="pc-fields">
          <label>
            课程系列
            <select
              disabled={!!original}
              value={draft.series}
              onChange={(e) => set({ ...draft, series: e.target.value as Series })}
            >
              {seriesNames.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            班型
            <input
              value={draft.format}
              maxLength={40}
              required
              onChange={(e) => set({ ...draft, format: e.target.value })}
            />
          </label>
          <label>
            英文编号
            <input
              required
              maxLength={50}
              placeholder="例如 1VN-SPRINT"
              value={draft.code}
              onChange={(e) => set({ ...draft, code: e.target.value.toUpperCase() })}
            />
          </label>
          <div className="pc-wide pc-preview">
            编号预览{' '}
            <b>
              P-MATH-{seriesCode(draft.series)}-{normalizeCode(draft.code) || '班型编号'}-年度
            </b>
            <button
              className="pc-text"
              type="button"
              onClick={async () => {
                if (!changed || (await window.businessConfirm('放弃本次编号修改？'))) set(undefined);
              }}
            >
              返回列表
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="pc-rule-filter business-filter">
            <select value={series} aria-label="筛选系列" onChange={(e) => filter(e.target.value)}>
              <option value="">全部课程系列</option>
              {seriesNames.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <input
              type="search"
              aria-label="筛选班型或英文编号"
              placeholder="搜索班型或英文编号"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <button
              type="button"
              className="pc-text"
              onClick={() => {
                set({ id: '', revision: 0, series: (series || 'STEP') as Series, format: '', code: '' });
                notify('');
              }}
            >
              ＋ 新增班型
            </button>
          </div>
          <div className="pc-rules">
            <div>
              <span>课程系列</span>
              <span>班型</span>
              <span>英文编号</span>
              <span />
            </div>
            {list.map((r) => (
              <div key={r.id}>
                <span>
                  <b className="pc-tag" data-tone={courseTone(r.series, 4)}>
                    {r.series}
                  </b>
                </span>
                <span>{r.format}</span>
                <span>{r.code}</span>
                <button
                  type="button"
                  className="pc-text"
                  onClick={() => {
                    set(r);
                    notify('');
                  }}
                >
                  编辑
                </button>
              </div>
            ))}
            {!list.length && <p className="pc-empty">没有匹配的班型</p>}
          </div>
        </>
      )}
    </Dialog>
  );
}
