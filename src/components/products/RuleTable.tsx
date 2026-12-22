import React, { useState } from 'react';
import { normalizeCode, options, type Rule } from '../../data/products';
import { courseTone } from '../../data/course-colors';
import { Dialog, type PanelProps } from './Dialog';

export function RuleTable(p: PanelProps) {
  const [draft, set] = useState<Rule>();
  const [message, notify] = useState('');
  const [query, search] = useState('');
  const original = p.catalog.rules.find((r) => r.id === draft?.id);
  const changed =
    !!draft &&
    (!original ||
      draft.name !== original.name ||
      draft.code !== original.code ||
      draft.hasClasses !== original.hasClasses);
  const action = draft
    ? {
        kind: 'rule' as const,
        previous: original ? { id: original.id, revision: original.revision } : null,
        scope: draft.scope,
        hasClasses: draft.hasClasses,
        name: draft.name,
        code: draft.code,
      }
    : undefined;
  const disabled = !changed || !draft?.name.trim() || !draft.code.trim();
  function start(r: Rule) {
    notify('');
    set(r);
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.pc-rules input')?.select());
  }
  return (
    <Dialog
      {...p}
      title="编号对应表"
      subtitle="1V1 表示一对一，1VN 表示一对多，NV1 表示多对一。手动修改编号后，末尾年份仍随所属年度更新。"
      width={1130}
      dirty={changed}
      stay
      action={action}
      saveInRow
      clearErrorOn={!!draft}
      disabled={disabled}
      footer={message || '编号改动不重写已有档案。班别与开班数开关对使用该班型的所有课程生效。'}
      onSaved={(v) => {
        p.onSaved(v);
        search('');
        set(undefined);
        notify('编号已保存');
      }}
    >
      <div className="pc-dictionaries">
        {(['series', 'format'] as const).map((scope) => {
          const isFormat = scope === 'format',
            label = isFormat ? '班型' : '课程系列';
          const list = options(p.catalog.rules, scope).filter(
            (r) => !isFormat || [r.name, r.code].some((s) => s.toUpperCase().includes(normalizeCode(query))),
          );
          if (draft?.scope === scope && !draft.id) list.unshift(draft);
          return (
            <section key={scope} aria-label={label + '对应编号'}>
              <div className="pc-section-head">
                <h3>{label}对应编号</h3>
                {isFormat && (
                  <>
                    <input
                      type="search"
                      disabled={!!draft}
                      aria-label="筛选班型或英文编号"
                      placeholder="搜索班型或编号"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                    <button
                      className="pc-btn"
                      type="button"
                      disabled={!!draft}
                      onClick={() =>
                        start({
                          id: '',
                          scope,
                          name: '',
                          code: '',
                          revision: 0,
                          hasClasses: false,
                        })
                      }
                    >
                      ＋ 新增班型
                    </button>
                  </>
                )}
              </div>
              <div className="pc-rules" data-formats={isFormat}>
                <div>
                  <span>{label}</span>
                  <span>英文编号</span>
                  {isFormat && <span>班别与开班数</span>}
                  <span>操作</span>
                </div>
                {list.map((r) =>
                  draft?.id === r.id ? (
                    <div key={r.id} className="pc-rule-edit">
                      {isFormat ? (
                        <input
                          aria-label="班型"
                          maxLength={40}
                          value={draft.name}
                          required
                          onChange={(e) => set({ ...draft, name: e.target.value })}
                        />
                      ) : (
                        <span>{r.name}</span>
                      )}
                      <input
                        aria-label="英文编号"
                        maxLength={50}
                        value={draft.code}
                        required
                        onChange={(e) => set({ ...draft, code: e.target.value.toUpperCase() })}
                      />
                      {isFormat && (
                        <label className="pc-check">
                          <input
                            type="checkbox"
                            aria-label="启用班别与计划开班数"
                            checked={draft.hasClasses}
                            onChange={(e) => set({ ...draft, hasClasses: e.target.checked })}
                          />
                          启用
                        </label>
                      )}
                      <span>
                        <button type="button" className="pc-btn" onClick={() => set(undefined)}>
                          取消
                        </button>
                        <button type="submit" className="pc-btn pc-primary" disabled={disabled}>
                          保存
                        </button>
                      </span>
                    </div>
                  ) : (
                    <div key={r.id}>
                      <span>
                        {isFormat ? (
                          r.name
                        ) : (
                          <b className="pc-tag" data-tone={courseTone(r.name, 4)}>
                            {r.name}
                          </b>
                        )}
                      </span>
                      <span>{r.code}</span>
                      {isFormat && <span>{r.hasClasses ? '启用' : '隐藏'}</span>}
                      <span>
                        <button type="button" className="pc-btn" disabled={!!draft} onClick={() => start(r)}>
                          编辑
                        </button>
                      </span>
                    </div>
                  ),
                )}
                {!list.length && <p className="pc-empty">没有匹配的班型</p>}
              </div>
            </section>
          );
        })}
      </div>
    </Dialog>
  );
}
