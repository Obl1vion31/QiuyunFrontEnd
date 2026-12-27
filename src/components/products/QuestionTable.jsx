import { Add } from './Review';
import { Fold } from '../BusinessFold';
import React, { useId, useRef, useState } from 'react';
import { InfoButton } from './InfoButton';
import { uid } from './model';
import { countError, validCount } from './validate';

const samples = {
  STEP: {
    heads: ['纯数', '力学', '概率与统计'],
    use: '分章教学',
    source: '历年真题，2010—2020 年',
    numbers: ['12', '6', '2'],
  },
  TMUA: { heads: ['Paper 1', 'Paper 2'], use: '模考', source: '教研组原创题', numbers: ['6', '4'] },
};
function total(cells) {
  if (!cells.length || !cells.every(validCount)) return <span title="题数填齐后自动合计">—</span>;
  return cells.reduce((n, c) => n + Number(c), 0).toLocaleString('zh-CN');
}
export function QuestionTable({ x }) {
  const { editing, set, value } = x;
  const { sets, categories } = value;
  const [opened, toggle] = useState(false);
  const [exam, choose] = useState(x.doc.info.series === 'TMUA' ? 'TMUA' : 'STEP');
  const example = samples[exam];
  const exampleButton = useRef(null),
    area = useRef(null),
    exampleId = useId();
  const error = countError(value);
  function focus(key) {
    requestAnimationFrame(() => {
      const el = area.current?.querySelector('[data-q="' + key + '"]');
      if (!el) return;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }
  function addCategories(names) {
    set({
      categories: [...categories, ...names],
      sets: sets.map((r) => ({ ...r, cols: [...r.cols, ...names.map(() => '')] })),
    });
    if (names.length > 1) toggle(false);
    focus('h' + categories.length);
  }
  async function removeColumn(index) {
    if (sets.some((r) => r.cols[index + 2] !== '')) {
      const ok = await window.businessConfirm('这一列已填的题数也会移除。其他列保持不变。', {
        title: '删除「' + (categories[index] || '未命名列') + '」？',
        confirmLabel: '删除这一列',
        cancelLabel: '保留',
      });
      if (!ok) return;
    }
    set({
      categories: categories.filter((_, i) => i !== index),
      sets: sets.map((r) => ({ ...r, cols: r.cols.filter((_, i) => i !== index + 2) })),
    });
    focus(categories.length > 1 ? 'h' + Math.min(index, categories.length - 2) : 'add');
  }
  function addRow() {
    const id = uid();
    set({ sets: [...sets, { id, cols: Array(categories.length + 2).fill('') }] });
    focus(id);
  }
  async function removeRow(r, i) {
    if (
      r.cols.some(Boolean) &&
      !(await window.businessConfirm('确认移除这一行的用途、来源及题数？', {
        title: '删除第 ' + (i + 1) + ' 行',
        confirmLabel: '删除这一行',
        cancelLabel: '保留',
      }))
    )
      return;
    set({ sets: sets.filter((row) => row.id !== r.id) });
    focus(sets[i + 1]?.id || sets[i - 1]?.id || 'more');
  }
  function change(r, j, val) {
    set({
      sets: sets.map((row) =>
        row.id === r.id ? { ...r, cols: r.cols.map((c, i) => (i === j ? val : c)) } : row,
      ),
    });
  }
  function helpKey(e) {
    if (opened && e.key === 'Escape' && !area.current.querySelector(':popover-open')) {
      e.preventDefault();
      e.stopPropagation();
      toggle(false);
      exampleButton.current.focus({ preventScroll: true });
    }
  }
  return (
    <div className="qtable" ref={area} onKeyDown={helpKey}>
      <div className="q-head">
        <strong>题量统计</strong>
        <InfoButton label="题量统计填写说明" boundary="#block-bank">
          <p>用途和来源相同的题写在同一行。有年份就写在来源后面，右边按科目或试卷分列填写题数。</p>
          <p>还没统计的先留空，确认没有题目才填 0。</p>
        </InfoButton>
        <button
          type="button"
          className="pc-text q-examples"
          ref={exampleButton}
          aria-expanded={opened}
          aria-controls={exampleId}
          onClick={() => toggle(!opened)}
        >
          {opened ? '收起填写示例' : '查看填写示例'}
          <svg className="pc-chevron" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" fill="none" />
          </svg>
        </button>
      </div>
      {editing && (
        <div className="doc-tools">
          <Add aria-label="添加题量列" data-q="add" onClick={() => addCategories([''])}>
            题量列
          </Add>
          <Add aria-label="添加统计项目" data-q="more" onClick={addRow} disabled={!categories.length}>
            统计项目
          </Add>
        </div>
      )}
      <Fold open={opened} id={exampleId}>
        <div className="q-help">
          <div className="q-example-controls">
            <div role="group" aria-label="切换填写示例">
              {Object.keys(samples).map((name) => (
                <button type="button" key={name} aria-pressed={exam === name} onClick={() => choose(name)}>
                  {name} 示例
                </button>
              ))}
            </div>
            {editing && !categories.length && (
              <button type="button" className="pc-text" onClick={() => addCategories(example.heads)}>
                只用这组表头
              </button>
            )}
          </div>
          <div className="q-sample-wrap">
            <table aria-label={exam + ' 填写示例'} className="q-sample">
              <thead>
                <tr>
                  {['序号', '用途', '来源及年份', ...example.heads, '合计'].map((t) => (
                    <th key={t} scope="col">
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>01</td>
                  <td>{example.use}</td>
                  <td>{example.source}</td>
                  {example.numbers.map((v, i) => (
                    <td key={i}>{v}</td>
                  ))}
                  <td>{total(example.numbers)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </Fold>
      {editing || !!sets.length || !!categories.length ? (
        <div className="q-scroll">
          <table
            className="q-data"
            style={{
              minWidth: (editing ? 454 : 401) + Math.max(categories.length, 1) * (editing ? 142 : 105),
            }}
          >
            <colgroup>
              <col style={{ width: 48 }} />
              <col style={{ width: '16%' }} />
              <col style={{ width: '24%' }} />
              {categories.length ? categories.map((_, i) => <col key={i} />) : <col />}
              <col style={{ width: 72 }} />
              {editing && <col style={{ width: 56 }} />}
            </colgroup>
            <thead>
              <tr>
                <th scope="col">序号</th>
                <th scope="col">用途</th>
                <th scope="col">来源及年份</th>
                {categories.length ? (
                  categories.map((c, i) => (
                    <th scope="col" key={i}>
                      {editing ? (
                        <div className="q-category">
                          <input
                            value={c}
                            data-q={'h' + i}
                            title={c || undefined}
                            placeholder="列名"
                            aria-label={'列名 ' + (i + 1)}
                            onChange={(e) =>
                              set({ categories: categories.map((a, k) => (k === i ? e.target.value : a)) })
                            }
                          />
                          <button
                            type="button"
                            className="q-remove"
                            aria-label={'删除列 ' + (c || i + 1)}
                            title="删除这一列"
                            onClick={() => removeColumn(i)}
                          >
                            ×
                          </button>
                        </div>
                      ) : (
                        c
                      )}
                    </th>
                  ))
                ) : (
                  <th scope="col" className="q-center">
                    题数
                  </th>
                )}
                <th scope="col" className="q-center">
                  合计
                </th>
                {editing && (
                  <th scope="col" className="q-center">
                    操作
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {!sets.length && (
                <tr>
                  <td colSpan={4 + Math.max(1, categories.length) + (editing ? 1 : 0)} className="q-blank">
                    {editing ? (
                      categories.length ? (
                        '点上方「添加统计项目」，填写用途、来源和题数。'
                      ) : opened ? (
                        '可以沿用上面的表头，也可以点「添加题量列」自己写。'
                      ) : (
                        '点「添加题量列」自定表头，或点「查看填写示例」选用示例表头。'
                      )
                    ) : (
                      <span className="unfilled">待补</span>
                    )}
                  </td>
                </tr>
              )}
              {sets.map((r, i) => (
                <tr key={r.id}>
                  <td className="q-index">{String(i + 1).padStart(2, '0')}</td>
                  {r.cols.map((v, j) => {
                    const name =
                      j === 0
                        ? '用途'
                        : j === 1
                          ? '来源及年份'
                          : categories[j - 2] || '第 ' + (j - 1) + ' 列';
                    return (
                      <td key={j} className={j > 1 ? 'q-number' : ''}>
                        {editing ? (
                          <input
                            value={v}
                            data-q={j === 0 ? r.id : undefined}
                            aria-label={'第 ' + (i + 1) + ' 行 ' + name}
                            title={v || undefined}
                            inputMode={j > 1 ? 'numeric' : 'text'}
                            aria-invalid={j > 1 && !!v && !validCount(v)}
                            placeholder={
                              j === 0 ? '如分章教学' : j === 1 ? '如历年真题，2010—2020 年' : '题数'
                            }
                            onChange={(e) => change(r, j, e.target.value)}
                          />
                        ) : (
                          v || <span className="q-muted">待补</span>
                        )}
                      </td>
                    );
                  })}
                  {!categories.length && (
                    <td className="q-center q-muted">{editing ? '请先添加题量列' : '待补'}</td>
                  )}
                  <td className="q-sum">{total(r.cols.slice(2))}</td>
                  {editing && (
                    <td className="q-center">
                      <button
                        type="button"
                        className="pc-text q-delete"
                        aria-label={'删除第 ' + (i + 1) + ' 行'}
                        onClick={() => removeRow(r, i)}
                      >
                        移除
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            {!!sets.length && !!categories.length && (
              <tfoot>
                <tr>
                  <th colSpan={3} scope="row">
                    合计
                  </th>
                  {categories.map((_, i) => (
                    <td key={i}>{total(sets.map((r) => r.cols[2 + i]))}</td>
                  ))}
                  <td>{total(sets.flatMap((r) => r.cols.slice(2)))}</td>
                  {editing && <td />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ) : (
        <p className="unfilled">待补</p>
      )}
      {editing && error && (
        <p role="alert" className="field-err">
          {error}
        </p>
      )}
    </div>
  );
}
