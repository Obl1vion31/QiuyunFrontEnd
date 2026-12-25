import React, { useState } from 'react';
import { Dialog } from './Dialog';
import { InfoButton } from './InfoButton';

import { formatRevision as ver } from '../../data/products';
import { applies, taught, course, support, text, display, parse, snapshot } from './composition.js';
import { JoinLink, gotoBook } from './BatchUI';
const Btn = ({ children, onClick, kind = '', ...props }) => (
  <button type="button" className={'lc-btn ' + kind} onClick={onClick} {...props}>
    {children}
  </button>
);
const offers = ['包含在学费内', '赠送', '额外付费'];
import { Arrangement, Info } from './CompositionFields';
function Settings({ x, onEnd, initial, kind }) {
  const steps = x.table.steps,
    extra = kind === '配套',
    editing = !!initial;
  const [r, setR] = useState(() =>
    initial
      ? structuredClone(initial)
      : extra
        ? support('', {}, { scope: 'none' })
        : course('', {}, { scope: steps.length ? 'all' : 'none' }),
  );
  const [tab, switchTab] = useState('手动填写'),
    [picked, pick] = useState([]),
    [err, show] = useState('');
  const patch = (change) => {
    show('');
    setR((prev) => ({ ...prev, ...change }));
  };
  const manual = tab === '手动填写';
  const [products, list] = useState(null),
    [retry, refresh] = useState(0),
    [index, select] = useState(0);
  React.useEffect(() => {
    if (manual) return;
    const ctrl = new AbortController();
    list(null);
    pick([]);
    select(0);
    fetch('/api/products?composition', {
      signal: ctrl.signal,
      cache: 'no-store',
    })
      .then((res) => {
        if (!res.ok) throw Error();
        return res.json();
      })
      .then((items) => {
        if (!ctrl.signal.aborted) list(items.filter((p) => p.id !== x.pid));
      })
      .catch(() => {
        if (!ctrl.signal.aborted) list(false);
      });
    return () => ctrl.abort();
  }, [manual, retry, x.pid]);
  const product = products?.[index];
  const refs = product?.items || [];
  const has = (id) =>
    x.units.some((u) => u.src?.pid === product.id && u.src.run === product.run && u.src.id === id);
  const ids = refs.filter((item) => !has(item.src.id)).map((item) => item.src.id);
  const direct = !steps.length || r.scope === 'none';
  const linked = x.table.marks.find((m) => m.r.id === initial?.id)?.link;
  const choices = steps.filter((s) => applies(r, s));
  function apply() {
    if (!manual) {
      if (!picked.length) return show('请勾选要加入的项目。');
      const added = refs
        .filter((m) => picked.includes(m.src.id))
        .map((m) =>
          support(
            m.name,
            {},
            {
              scope: 'none',
              cols: [m.name, m.quantity],
              unit: m.unit,
              count: m.count,
              offer: m.offer,
              note: m.note,
              src: m.src,
            },
          ),
        );
      return onEnd(added);
    }
    if (!r.cols[0].trim()) return show('请填写名称。');
    if (!direct && !choices.length) return show('请至少选择一个阶段。');
    const update = {
      ...r,
      picks: direct ? [] : choices.map((s) => s.id),
      cols: [r.cols[0].trim(), direct && r.unit !== '不计量' ? r.cols[1].trim() : ''],
      count: r.unit === '小时' && r.count,
    };
    if (direct && r.unit !== '不计量' && parse(update.cols[1], r.unit, x.table.flex) === false)
      return show(
        r.unit === '次' ? '次数请填整数。' : x.table.flex ? '请填小时数或区间。' : '请填固定小时数。',
      );
    if (!direct && r.unit !== '不计量') {
      const bad = choices.find(
        (s) => parse(r.parts[s.id], r.unit, x.table.flex) === false && initial?.parts[s.id] !== r.parts[s.id],
      );
      if (bad)
        return show(
          (bad.cols[0] || '该阶段') +
            (r.unit === '次' ? '的次数请填整数。' : x.table.flex ? '请填小时数或区间。' : '请填固定小时数。'),
        );
      update.parts = Object.fromEntries(choices.map((s) => [s.id, r.parts[s.id] ?? '']));
      if (r.cols[1] && choices.every((s) => !Object.hasOwn(r.parts, s.id)))
        return show('请把原有的 ' + r.cols[1] + ' ' + r.unit + ' 分配到所选阶段。');
    }
    if (r.unit === '不计量' || direct) update.parts = {};
    if (!steps.length) update.scope = 'none';
    if (linked && direct) update.cols[1] = linked.hours;
    onEnd([update]);
  }
  return (
    <Dialog
      secondary
      title={editing ? '编辑' + (initial.cols[0] || '项目') : '添加' + (extra ? '配套服务或产品' : '子课程')}
      width={688}
      onClose={() => onEnd(null, true)}
      onApply={apply}
      submit={editing ? '完成设置' : manual ? '添加' : '加入本产品'}
      disabled={!manual && !picked.length}
      footer={
        err ? <span className="lc-error">{err}</span> : manual ? '' : '只加入勾选的项目。来源产品保持原样。'
      }
    >
      <div className="lc-settings qd-settings">
        {extra && !editing && (
          <div className="lc-tabs">
            {['手动填写', '引用已有产品'].map((t) => (
              <Btn
                key={t}
                aria-pressed={t === tab}
                onClick={() => {
                  switchTab(t);
                  show('');
                }}
              >
                {t}
              </Btn>
            ))}
          </div>
        )}
        {manual ? (
          <>
            <div className="lc-formline">
              <label>
                {extra ? '项目名称' : '子课程名称'}
                <input
                  autoFocus
                  aria-label="项目名称"
                  value={r.cols[0]}
                  placeholder={extra ? '例如，模考、课后答疑' : '例如，正课、作业讲评课'}
                  onChange={(e) => patch({ cols: [e.target.value, r.cols[1]] })}
                />
              </label>
              {extra && (
                <label>
                  计量单位
                  <select
                    value={r.unit}
                    onChange={(e) => {
                      const unit = e.target.value;
                      patch({
                        unit,
                        count: false,
                        cols: [r.cols[0], ''],
                        parts: {},
                      });
                    }}
                  >
                    {['次', '小时', '不计量'].map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                提供方式
                <select value={r.offer} onChange={(e) => patch({ offer: e.target.value })}>
                  {offers.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            </div>
            <Arrangement
              {...{
                r,
                patch,
                steps,
                direct,
                choices,
                linked,
                extra,
                flex: x.table.flex,
              }}
            />
            <label className="qd-note">
              备注
              <textarea
                rows={3}
                value={r.note}
                aria-label="项目备注"
                onChange={(e) => patch({ note: e.target.value })}
                placeholder={
                  r.unit === '次'
                    ? '写清怎样算 1 次、学生可以参加哪些场次。例如，每轮可选一张卷或两张都考，都算 1 次。'
                    : r.unit === '不计量'
                      ? '写明包含哪些服务、由谁提供。例如，任课老师课后解答作业问题。'
                      : '写明授课内容及安排。例如，讲评穿插在每轮模考之后。'
                }
              />
            </label>
            {r.src && (
              <p>
                来自 {r.src.title} · {ver(r.src.rev)}。这里只改当前产品。
              </p>
            )}
          </>
        ) : product ? (
          <>
            <label>
              来源产品
              <select
                value={index}
                onChange={(e) => {
                  select(Number(e.target.value));
                  pick([]);
                }}
              >
                {products.map((p, i) => (
                  <option key={i} value={i}>
                    {p.title}　·　{p.year} 年　·　{ver(p.revision)}
                  </option>
                ))}
              </select>
            </label>
            <div className="lc-source">
              <div>
                <strong>选择要加入的内容</strong>
                <Btn
                  kind="link"
                  disabled={!ids.length}
                  onClick={() => pick(picked.length === ids.length ? [] : ids)}
                >
                  {ids.length && picked.length === ids.length ? '取消全选' : '全选'}
                </Btn>
              </div>
              {refs.map(({ src: { id }, name, unit, quantity, note, offer }) => (
                <label key={id}>
                  <input
                    type="checkbox"
                    checked={has(id) || picked.includes(id)}
                    disabled={has(id)}
                    onChange={(e) =>
                      pick(e.target.checked ? [...picked, id] : picked.filter((i) => i !== id))
                    }
                  />
                  <span>
                    {name}
                    <small>{note || offer}</small>
                  </span>
                  <b>
                    {has(id)
                      ? '已加入'
                      : unit === '不计量'
                        ? '不计量'
                        : quantity
                          ? quantity + ' ' + unit
                          : '待补'}
                  </b>
                </label>
              ))}
            </div>
            <p>
              引用来源的生效版本，保留数量、提供方式和备注。加入后点「设置」可改为赠送，或调整适用阶段。
              {product.hasDraft ? '来源还有一份未生效的草稿。' : ''}
            </p>
          </>
        ) : products === null ? (
          <p role="status">正在读取生效版本…</p>
        ) : products === false ? (
          <p role="alert">
            未能读取产品。<Btn onClick={() => refresh(retry + 1)}>重新读取</Btn>
          </p>
        ) : (
          <p>暂无可引用的产品。请先在其他产品中添加项目并更新版本。</p>
        )}
      </div>
    </Dialog>
  );
}

function CompositionTools({ table, edit, sort, order, show }) {
  const courses = table.marks.filter(({ r }) => r.kind === '子课程').length;
  const services = table.marks.length - courses;
  const summary = [courses && courses + ' 门子课程', services && services + ' 项配套服务']
    .filter(Boolean)
    .join(' · ');
  const [opened, toggle] = useState(false);
  const info = React.useRef(null);
  const helpId = React.useId();
  const canAdd = edit && !sort;
  React.useEffect(() => {
    if (!canAdd) toggle(false);
  }, [canAdd]);

  function closeHelp() {
    toggle(false);
    info.current.focus();
  }

  return (
    <div
      onKeyDown={(e) => {
        if (opened && e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeHelp();
        }
      }}
    >
      <div className="lc-tools">
        <div className="lc-summary">
          <strong>{summary || '无需拆分时可留空'}</strong>
          <small>
            {table.derive
              ? '教学安排在「教学阶段」填写。各阶段的课时按下表自动合计。'
              : '正课的教学安排和课时在「教学阶段」填写。只有需要单独分配课时，才添加子课程。'}
          </small>
        </div>
        {edit && (
          <div className="lc-controls">
            {table.marks.length > 1 && (
              <Btn kind="link" onClick={() => order(!sort)}>
                {sort ? '完成排序' : '调整顺序'}
              </Btn>
            )}
            {!sort && (
              <>
                <span className="lc-add-course">
                  <Btn onClick={() => show({ kind: '子课程' })}>＋ 添加子课程</Btn>
                  <InfoButton
                    label="什么时候需要添加子课程？"
                    buttonRef={info}
                    helpId={helpId}
                    opened={opened}
                    onClick={() => toggle(!opened)}
                  />
                </span>
                <Btn onClick={() => show({ kind: '配套' })}>＋ 添加配套服务或产品</Btn>
              </>
            )}
          </div>
        )}
      </div>
      {canAdd && (
        <div className="q-help" id={helpId} hidden={!opened}>
          <div className="q-top">
            <strong>什么时候需要添加子课程？</strong>
            <button type="button" className="pc-text" onClick={closeHelp}>
              收起说明
            </button>
          </div>
          <p>如果正课、作业讲评课和模考讲评课各有自己的课时，就分别添加为子课程。</p>
          <p>如果一对一的讲评和答疑都在正常课时内完成，写在「教学阶段」即可，无需重复添加正课。</p>
        </div>
      )}
    </div>
  );
}

export function Composition({ x }) {
  const t = x.table,
    edit = x.editing,
    rows = x.units,
    steps = t.steps;
  const [opened, open] = useState(''),
    [panel, show] = useState(null),
    [books, view] = useState(null);
  const [sorting, order] = useState(false);
  const sort = sorting && edit;
  React.useEffect(() => {
    if (!edit) order(false);
  }, [edit]);
  const update = (units) => x.set({ units });
  const updateRow = (id, change) =>
    update(rows.map((r, i) => (r.id === id ? { ...t.marks[i].r, ...change } : r)));
  const sources = x.catalog.products;
  const errors = [...t.draftErrors, ...t.errors];
  const totalsCol = !steps.length || t.hours.length > 0;
  const num = steps.length + (totalsCol ? 4 : 3);
  async function end(added, closed = false) {
    if (!closed) await x.dismissPanel();
    if (added) {
      if (panel.initial) updateRow(panel.initial.id, added[0]);
      else update([...rows, ...added]);
      open(added[0].id);
    }
    show(null);
  }
  function move(i, j) {
    if (i === j || j < 0 || j >= rows.length) return;
    const u = [...rows];
    u.splice(j, 0, ...u.splice(i, 1));
    update(u);
  }
  function entry(m, s, i) {
    const { r, skip, direct, inputs } = m;
    if (s && (direct || !applies(r, s))) return <span className="lc-off">—</span>;
    if (skip) return s ? '✓' : '—';
    const v = s ? (r.parts[s.id] ?? '') : r.cols[1],
      value = s ? inputs[i] : m.result;
    if (!edit || sort || (m.link && (!s || !m.raw.kind)))
      return value === false ? '请核对' : value ? text(value, r.unit) : <span className="lc-mute">待补</span>;
    return (
      <input
        key={r.id + (s?.id || 'sum')}
        className="lc-num"
        aria-invalid={value === false}
        aria-label={
          r.cols[0] + ' · ' + (s ? s.cols[0] : r.unit === '次' ? '次数' : '时长') + '（' + r.unit + '）'
        }
        inputMode={r.unit === '次' ? 'numeric' : t.flex ? 'text' : 'decimal'}
        value={v}
        placeholder="待补"
        onChange={(e) =>
          updateRow(
            r.id,
            s ? { parts: { ...r.parts, [s.id]: e.target.value } } : { cols: [r.cols[0], e.target.value] },
          )
        }
      />
    );
  }

  return (
    <div className="lc">
      <CompositionTools table={t} edit={edit} sort={sort} order={order} show={show} />
      {rows.length > 0 && (
        <>
          <div className="lc-scroll" tabIndex={0} aria-label="各阶段的课时和次数" role="region">
            <table
              className="lc-table"
              style={{
                minWidth: (steps.length ? 400 + steps.length * 105 : 440) + 'px',
              }}
            >
              <thead>
                <tr>
                  <th>项目名称</th>
                  <th>单位</th>
                  {steps.map((s, i) => (
                    <th key={s.id}>
                      <small>第 {i + 1} 阶段</small>
                      {s.cols[0] || '待命名'}
                    </th>
                  ))}
                  {totalsCol && <th>{steps.length ? '课时合计' : '数量'}</th>}
                  <th>
                    {sort
                      ? '顺序'
                      : t.marks.some((m) => m.books.length)
                        ? edit
                          ? '资料与设置'
                          : '资料与详情'
                        : edit
                          ? '操作'
                          : '详情'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {t.marks.map((m, k) => {
                  const { r, direct, skip, result } = m,
                    unfolded = opened === r.id && !sort;
                  return (
                    <React.Fragment key={r.id}>
                      <tr
                        data-type={r.unit}
                        data-open={unfolded}
                        draggable={sort}
                        onDragStart={(e) => e.dataTransfer.setData('text/plain', r.id)}
                        onDrop={(e) => {
                          if (!sort) return;
                          e.preventDefault();
                          const from = rows.findIndex(
                            (item) => item.id === e.dataTransfer.getData('text/plain'),
                          );
                          if (from !== -1) move(from, k);
                        }}
                        onDragOver={(e) => sort && e.preventDefault()}
                      >
                        <td>
                          <button
                            type="button"
                            className="lc-name"
                            aria-expanded={unfolded}
                            onClick={() => open(unfolded ? '' : r.id)}
                          >
                            <span className="qd-icon">
                              {sort ? (
                                '⠿'
                              ) : (
                                <svg
                                  aria-hidden="true"
                                  viewBox="0 0 16 16"
                                  width="15"
                                  height="15"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="1.65"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <path d="M6 3.5l4.5 4.5L6 12.5" />
                                </svg>
                              )}
                            </span>
                            <span>
                              {r.cols[0]}
                              <small>
                                {r.src
                                  ? sources.some((v) => v.id === r.src.pid && v.revision > r.src.rev)
                                    ? '来源已更新 · '
                                    : '引用 · '
                                  : r.kind === '配套'
                                    ? '配套 · '
                                    : ''}
                                {r.offer}
                                {r.unit === '小时' && !taught(r) ? ' · 不计课时' : ''}
                              </small>
                            </span>
                          </button>
                          {r.kind === '子课程' && x.doc.runs.length > 1 && !sort && (
                            <JoinLink x={x} row={r} />
                          )}
                        </td>
                        <td>
                          <span className="lc-unit">{r.unit}</span>
                        </td>
                        {steps.length > 0 && direct ? (
                          <td colSpan={steps.length} className="lc-mute">
                            {taught(r) ? (
                              '不分阶段'
                            ) : (
                              <div className="qd-direct">
                                <span>不分阶段</span>
                                {!skip && entry(m)}
                              </div>
                            )}
                          </td>
                        ) : (
                          steps.map((s, i) => <td key={s.id}>{entry(m, s, i)}</td>)
                        )}
                        {totalsCol && (
                          <td className="lc-sum">
                            {!steps.length ? (
                              entry(m)
                            ) : !taught(r) ? (
                              <span className="lc-off" aria-label="不计课时">
                                —
                              </span>
                            ) : direct ? (
                              entry(m)
                            ) : result ? (
                              text(result, r.unit)
                            ) : result === false ? (
                              '请核对'
                            ) : (
                              '待补'
                            )}
                          </td>
                        )}
                        <td>
                          <div className="lc-actions">
                            {sort ? (
                              <>
                                <Btn kind="link" disabled={k === 0} onClick={() => move(k, k - 1)}>
                                  上移
                                </Btn>
                                <Btn
                                  kind="link"
                                  disabled={k === rows.length - 1}
                                  onClick={() => move(k, k + 1)}
                                >
                                  下移
                                </Btn>
                              </>
                            ) : (
                              <>
                                {m.books.length > 0 && (
                                  <Btn
                                    kind="link"
                                    aria-label={r.cols[0] + '资料 ' + m.books.length + ' 份'}
                                    onClick={() => view(m)}
                                  >
                                    {m.books.length} 份
                                  </Btn>
                                )}
                                {edit ? (
                                  <Btn
                                    kind="link"
                                    aria-label={'设置' + r.cols[0]}
                                    onClick={() => show({ kind: r.kind, initial: r })}
                                  >
                                    设置
                                  </Btn>
                                ) : (
                                  <Btn kind="link" onClick={() => open(unfolded ? '' : r.id)}>
                                    {unfolded ? '收起' : '详情'}
                                  </Btn>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                      {unfolded && (
                        <tr className="lc-expanded">
                          <td colSpan={num}>
                            <Info
                              m={m}
                              steps={steps}
                              source={r.src && sources.find((v) => v.id === r.src.pid)}
                              changed={r.src && snapshot(r, m.result) !== r.src.snapshot}
                              remove={
                                edit
                                  ? async () => {
                                      if (m.link)
                                        return x.join({
                                          targets: [r.id],
                                          run: x.run,
                                          title: r.cols[0],
                                          removing: true,
                                        });
                                      if (
                                        await window.businessConfirm(
                                          '从当前' +
                                            (x.run ? '班别' : '产品') +
                                            '移除「' +
                                            r.cols[0] +
                                            '」？' +
                                            (r.src ? '来源产品会保留。' : ''),
                                          {
                                            title: '移除项目',
                                            confirmLabel: '移除',
                                            cancelLabel: '取消',
                                            danger: true,
                                          },
                                        )
                                      ) {
                                        update(rows.filter((v) => v.id !== r.id));
                                        open('');
                                      }
                                    }
                                  : null
                              }
                            />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
              {t.hours.length > 0 && (
                <tfoot>
                  <tr>
                    <td>授课小时合计</td>
                    <td>小时</td>
                    {steps.map((s, i) => (
                      <td key={s.id}>{!t.derive ? '—' : text(t.stages[i]) || '待补'}</td>
                    ))}
                    <td className="lc-sum">{text(t.hSum) || '待补'}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {edit && t.marks.some((m) => !m.direct && !m.skip) && (
            <p className="lc-caption">
              本阶段没有安排填 0，次数或课时未定先留空。
              {t.flex ? '小时数也可以填区间，例如 2–4。' : ''}
            </p>
          )}
        </>
      )}
      {(!!errors.length || (!t.flex && !!t.expected && !!t.hours.length)) && (
        <div role="status" className={'lc-result ' + (errors.length ? 'warning' : '')}>
          {errors.length ? (
            <>
              <b>请核对</b>
              <span>
                {errors[0]}
                {t.draftErrors.length ? '' : ' 可以先保存草稿。'}
              </span>
            </>
          ) : (
            <>
              <b>课时一致</b>
              <span>
                预计 {display(t.expected)}
                {t.derive ? '，各阶段合计 ' + display(t.hSum) : ''}，授课合计 {display(t.hSum)}。
              </span>
            </>
          )}
        </div>
      )}
      {panel && <Settings x={x} kind={panel.kind} initial={panel.initial} onEnd={end} />}
      {books && (
        <Dialog
          secondary
          width={550}
          title={books.r.cols[0] + ' · 课件资料'}
          onClose={() => view(null)}
          footer="只显示有安排的阶段。同一份资料只列一次。"
        >
          <div className="lc-books">
            {x.books
              .filter((b) => books.books.includes(b.id))
              .map((b) => (
                <div key={b.id}>
                  <Btn
                    kind="link"
                    onClick={async () => {
                      await x.dismissPanel();
                      view(null);
                      gotoBook(b.id);
                    }}
                  >
                    {b.cols[0]} ↗
                  </Btn>
                  <span>
                    {books.active
                      .filter((s) => s.books?.includes(b.id) || s.books?.includes(b.kind))
                      .map((s) => s.cols[0])
                      .join('、')}
                  </span>
                </div>
              ))}
          </div>
        </Dialog>
      )}
    </div>
  );
}
