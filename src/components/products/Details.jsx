import { JoinLink, BookLink, ClassRate, Materials, StudentFee } from './BatchUI';
import { linkFor } from './batch';
import React, { useState, useRef, useLayoutEffect } from 'react';
import {
  keys,
  fieldsBySection,
  groups,
  uid,
  tiers,
  payLabels,
  positions,
  emptyBody,
  eq,
  specs,
  leads,
  assignedNames,
  dateHint,
} from './model';
export function Note({ text, label, change, placeholder }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const resize = () => {
      el.style.height = 'auto';
      el.style.height = el.scrollHeight + 3 + 'px';
    };
    resize();
    document.fonts.ready.then(resize);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [text]);
  return (
    <textarea
      ref={ref}
      aria-label={label}
      value={text}
      onChange={(e) => change(e.target.value)}
      rows={1}
      placeholder={placeholder || '填写' + label}
    />
  );
}
const num = (x) => Number(x).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
import { check, good, validHours, durationIssue } from './validate.js';
export function ratio(pay, price) {
  if (!good(pay) || !good(price) || Number(price) === 0) return '—';
  return ((100 * Number(pay)) / Number(price)).toFixed(1).replace(/\.0$/, '') + '%';
}
export function Price({ value, set, editing, seed, base, run, single }) {
  const rows = value.rows;
  const each = value.unit === '按人按小时';
  const comparable = !each || single;
  const equation = comparable
    ? '到手占比 = 本档教师到手价 ÷ 对应售价。'
    : '按每人每小时报价，教师按授课小时结算。';
  return (
    <div className="pricer">
      <div className="pricing-head">
        <strong>销售报价与教师到手价</strong>
        <span>{each ? '销售价按人按小时，教师到手价按小时' : '元 / 小时'}</span>
      </div>
      <div className="rates-wrap">
        <div className="rates cols">
          <span>教师档位</span>
          {payLabels.map((l, j) => (
            <span key={l}>
              {l}
              {j === 3 && <small>{run ? '各班别共用' : '内部'}</small>}
            </span>
          ))}
        </div>
        {rows.map((row, i) => {
          const basis =
            (base?.unit === value.unit ? base?.rows[i]?.[0] : '') ||
            (seed && !each ? seed.price.rows[i][0] : '');
          const err = check(row);
          return (
            <React.Fragment key={i}>
              <div className="rates price-line">
                <div className="teacher">
                  <div>
                    <strong>{tiers[i]}</strong>
                    <span title="当前生效的最高对外价，首次用资料包报价">
                      基础价 {basis ? '¥' + num(basis) : '—'}
                    </span>
                  </div>
                  <p>{positions[i]}</p>
                </div>
                {row.map((v, j) => {
                  const percent = ratio(row[3], v);
                  return (
                    <div className={'amt ' + (j === 3 ? 'income' : '')} key={j}>
                      <span className="mobile-head">{payLabels[j]}</span>
                      {j < 3 ? (
                        comparable ? (
                          <span className={'percentage ' + (percent === '—' ? 'na' : '')} title={equation}>
                            到手占比 <b>{percent}</b>
                          </span>
                        ) : (
                          <span className="per">元 / 人 / 小时</span>
                        )
                      ) : (
                        <span className="per">本档统一到手价</span>
                      )}
                      {editing ? (
                        <label className="money">
                          <i>¥</i>
                          <input
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            disabled={j < 3 && !value.unit}
                            aria-label={tiers[i] + payLabels[j]}
                            placeholder="待填"
                            maxLength={11}
                            value={v}
                            onChange={(e) => {
                              const next = structuredClone(rows);
                              next[i][j] = e.target.value.replace(/[，,\s]/g, '');
                              set({ rows: next });
                            }}
                          />
                        </label>
                      ) : (
                        <strong className={v === '' ? 'missing' : ''}>
                          {v !== '' ? '¥' + num(v) : '待填'}
                        </strong>
                      )}
                    </div>
                  );
                })}
              </div>
              {err && (
                <div role="alert" className="field-err">
                  {tiers[i]} · {err}
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
      <div className="calc-note">{equation} 底价 ≤ 优惠价 ≤ 最高对外价。</div>
    </div>
  );
}

export function missing(body) {
  const list = [];
  const add = (g, k, t, d) => list.push([g, k, t, d]);
  const e = body.enroll;
  if (!e.opens.trim() || !e.closes.trim())
    add('enroll', !e.opens.trim() ? 'opens' : 'closes', '招生区间', dateHint);
  if (!e.workflow.trim() || e.workflow.includes('前端推广开始时间待定'))
    add(
      'enroll',
      'workflow',
      '前端推广时间',
      '在招生工作流中补充前端何时开始推广。推广时间可以早于开始招生的时间。',
    );
  const unassigned = fieldsBySection.enroll.filter(([k]) => leads.includes(k) && !e[k].length);
  if (unassigned.length)
    add(
      'enroll',
      unassigned[0][0],
      '招生负责人',
      unassigned.map(([, l]) => l.replace('负责人', '')).join('、') + '的负责人待选，允许同一人兼任。',
    );
  if (
    !body.overview.mode ||
    !(body.overview.mode === '区间' ? body.overview.min && body.overview.max : body.overview.fixed)
  )
    add('overview', 'duration', '预计总时长', '选择区间或固定时长，再填写小时数。');
  if (!body.overview.handouts.some((h) => !h.isGroup))
    add('overview', 'catalogue', '课件资料', '添加资料类型，再把需要单独关联的资料分行填写。');
  let lack = body.study.stages.filter((r) => !r.cols[1]);
  if (lack.length)
    add(
      'study',
      'hrs-' + lack[0].id,
      '各阶段预计小时数',
      lack.map((s) => s.cols[0]).join('、') + '。可按实际安排填范围。',
    );
  const cols = payLabels.filter(
    (l, j) => (j === 3 || body.price.unit !== '按人') && body.price.rows.some((r) => r[j] === ''),
  );
  if (body.price.unit === '按人' && body.price.perPerson.some((v) => !v))
    add('price', 'rates', '学生报价', '请补充每人整门课程的最高对外价、优惠价和底价。');
  if (cols.length) add('price', 'rates', '各档价格', cols.join('、') + '。请按教师档位分别确认。');
  if (!body.service.replay.trim() || body.service.replay.includes('尚待确认'))
    add('service', 'replay', '录播与回放说明', '确认观看期限从哪一天开始计算，直接补在同一句说明中。');
  return list;
}
const showHours = (v) => (!v ? '待补' : v + ' 小时');
const short = (t) => t || <span className="unfilled">待补</span>;
function Source({ children }) {
  return (
    <small
      className={'origin ' + (children === '管理层确认' ? 'agreed' : children === '已修改' ? 'changed' : '')}
    >
      {children}
    </small>
  );
}
function Heading({ children, source, action }) {
  return (
    <div className="sub-head">
      <strong>{children}</strong>
      {source && <Source>{source}</Source>}
      {action}
    </div>
  );
}
function Hours({ label, v, onChange }) {
  return (
    <span className="hours">
      <input
        aria-label={label}
        value={v}
        placeholder="待补"
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!validHours(v)}
        onBlur={() => {
          if (validHours(v)) onChange(v.trim().replace(/\s*[-—~至]\s*/, '–'));
        }}
      />
      <span>小时</span>
    </span>
  );
}
function Field({ item, x }) {
  const { value, set, editing, seed, review, g } = x;
  const [k, label, source, hint, info] = item,
    text = value[k],
    menu = Array.isArray(info);
  const inline = ['opens', 'closes', 'start', 'end'].includes(k);
  const attr = {
    maxLength: ['start', 'end'].includes(k) ? 65 : undefined,
    'aria-label': label,
    placeholder: hint,
    value: text,
  };
  async function assign(v) {
    const patch = { [k]: v };
    if (g === 'price' && text && v !== text && (k === 'unit' || k === 'cycle')) {
      const unit = k === 'unit';
      const hasPrices =
        unit && (value.perPerson.some(Boolean) || value.rows.some((r) => r.slice(0, 3).some(Boolean)));
      if (
        (hasPrices || value.bill) &&
        !(await window.businessConfirm(
          (hasPrices ? '改用新单位后需重填销售价，教师每小时到手价保留。' : '') +
            (value.bill ? '请按新方式重新填写收费规则。' : '') +
            '取消编辑可恢复原值。',
          {
            title: '更换' + label,
            confirmLabel: '确认更换',
            cancelLabel: '保留原设置',
          },
        ))
      )
        return;
      if (hasPrices) {
        patch.rows = value.rows.map((r) => ['', '', '', r[3]]);
        patch.perPerson = ['', '', ''];
      }
      patch.bill = '';
    }
    set(patch);
  }
  const input = menu ? (
    <select aria-label={label} value={text} onChange={(e) => assign(e.target.value)}>
      {(k !== 'unit' || !text) && <option value="">请选择</option>}
      {info.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  ) : inline ? (
    <input {...attr} onChange={(e) => assign(e.target.value)} />
  ) : (
    <Note label={label} text={text} change={assign} placeholder={hint} />
  );
  const display = short(text.trim());
  const flag = review && seed && (
    <Source>{text !== seed[g][k] ? '已修改' : menu ? '母文档' : info || '母文档'}</Source>
  );
  return (
    <div className={'line item-' + k} id={'note-' + k}>
      {editing ? (
        <label>
          <span>
            {label}
            {flag}
          </span>
          {input}
        </label>
      ) : (
        <>
          <div className="term">
            {label}
            {flag}
          </div>
          <div className="definition">{display}</div>
        </>
      )}
    </div>
  );
}
function Blocks({ x, ids, grid = 0 }) {
  const dict = fieldsBySection[x.g];
  return (
    <div className={'sheet-rows ' + (x.editing ? 'writing ' : '') + (grid ? 'compact c' + grid : '')}>
      {ids.split(' ').map((k) => (
        <Field key={k} item={dict.find((f) => f[0] === k)} x={x} />
      ))}
    </div>
  );
}
function reorder(arr, i, j) {
  if (i === j || i < 0 || j < 0 || j >= arr.length) return arr;
  const copy = [...arr];
  copy.splice(j, 0, copy.splice(i, 1)[0]);
  return copy;
}
function Rows({ x }) {
  const { g, editing, review, seed, value, set } = x;
  const [prop, labels] = specs[g],
    defaults = seed?.[g]?.[prop]?.map((r) => r.cols),
    items = value[prop],
    stage = g === 'study',
    bank = g === 'bank',
    course = g === 'courses';
  const [sort, toggle] = useState(false),
    [closed, fold] = useState([]);
  React.useEffect(() => {
    if (x.at?.startsWith('hrs-')) {
      fold((c) => c.filter((k) => k !== x.at.slice(4)));
      toggle(false);
    }
  }, [x.at]);
  const drag = useRef(-1);
  const apply = (rows) => set({ [prop]: rows });
  const append = (cols) => ({
    id: uid(),
    cols,
    ...(course ? { stageId: '' } : {}),
  });
  const move = (i, j) => apply(reorder(items, i, j));
  const noun = stage ? '阶段' : bank ? '分组' : course ? '子课程' : '资料';
  function total(rows, j = -1) {
    const cells = rows.flatMap((r) => (j < 0 ? r.cols.slice(1) : [r.cols[j]]));
    return cells.length && cells.every((c) => /^\d{1,7}$/.test(c))
      ? num(cells.reduce((n, t) => n + Number(t), 0))
      : '—';
  }
  const expanded = stage && items.some((i) => !closed.includes(i.id));
  const yes = review && seed;
  const btn = (label, click, props = {}) => (
    <button type="button" className="pc-text" onClick={click} {...props}>
      {label}
    </button>
  );
  const header = stage ? '正课阶段' : course ? '授课内容' : '题量统计';
  const txt = stage ? '母文档 · 三阶段教学' : '母文档 · 分章选题与模考留卷';
  return (
    <div
      className={
        'structured ' + g + (editing ? ' in-edit' : '') + (course && x.stages.length ? ' with-stage' : '')
      }
    >
      <Heading
        source={
          yes &&
          (!course || items.length > 0) &&
          (eq(
            items.map((r) => r.cols),
            defaults,
          )
            ? txt
            : '已修改')
        }
        action={
          <div className="row-actions">
            {stage &&
              !sort &&
              items.length > 1 &&
              btn(expanded ? '全部收起' : '全部展开', () => fold(expanded ? items.map((i) => i.id) : []))}

            {editing && items.length > 1 && !bank && btn(sort ? '完成排序' : '调整顺序', () => toggle(!sort))}
          </div>
        }
      >
        {header}
      </Heading>
      {editing && stage && (
        <p className="mini">
          按教学顺序填写。勾选本阶段使用的课件资料。选择这个阶段的子课程会自动显示相同资料。
        </p>
      )}

      {editing && course && !sort && (
        <>
          <p className="mini">
            选择阶段后自动带出课件资料。穿插授课可不指定阶段。
            {x.doc.runs.length >= 2 ? '整门课一起上时，选「设置合班」指定班别。' : ''}
          </p>
          <div className="quick-courses">
            {['正课', '作业讲评课', '模考', '模考讲评'].map((t) => (
              <button
                type="button"
                className="pc-btn"
                key={t}
                disabled={items.some((r) => r.cols[0].trim() === t)}
                onClick={() => apply([...items, append([t, ''])])}
              >
                {items.some((r) => r.cols[0].trim() === t) ? '✓ ' : '＋ '}
                {t}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="roster">
        {!stage && !sort && (!course || items.length > 0) && (
          <div className="tr th">
            <span>序号</span>
            {labels.map((l) => (
              <span key={l}>{l}</span>
            ))}
            {course && x.stages.length > 0 && <span>所属阶段</span>}
            {course && <span>授课安排</span>}
            {bank && <span>合计</span>}
            {editing && <span />}
          </div>
        )}
        {items.map(({ id, cols, stageId, share }, i) => {
          const opened = !closed.includes(id);
          const patch = (change) => apply(items.map((row) => (row.id === id ? { ...row, ...change } : row)));
          const shared = <JoinLink x={x} row={items[i]} stage={stage} />;
          const linked = course && x.run && linkFor(x.doc.courses, id, x.run);
          const round =
            '第' + (['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][i] || String(i + 1)) + '轮';
          const removeMessage =
            x.run && (stage || course)
              ? '仅从当前班别移除这项内容。其他班别不受影响。'
              : stage && x.units.some((u) => u.stageId === id)
                ? '删除阶段后，关联的子课程会保留，所属阶段将恢复为不指定。'
                : '从草稿移除「' + (cols[0] || '新' + noun) + '」？取消本板块编辑可恢复。';
          const serial = String(i + 1).padStart(2, '0');
          const arranged = !!linked;
          const actions =
            editing &&
            (sort ? (
              <div className="cmds">
                {btn('上移', () => move(i, i - 1), { disabled: !i })}
                {btn('下移', () => move(i, i + 1), {
                  disabled: i === items.length - 1,
                })}
              </div>
            ) : (
              btn(
                '删除',
                async () => {
                  if (arranged) {
                    x.join({
                      targets: [id],
                      run: x.run,
                      title: cols[0],
                      removing: true,
                    });
                    return;
                  }
                  if (
                    await window.businessConfirm(removeMessage, {
                      title: '删除' + noun,
                      confirmLabel: '删除',
                      cancelLabel: '取消',
                    })
                  )
                    apply(items.filter((r) => r.id !== id));
                },
                {
                  className: 'pc-text remove',
                  'aria-label': '删除' + noun + serial,
                },
              )
            ));
          function cell(j) {
            const v = cols[j],
              label = noun + (i + 1) + labels[j];
            const assign = (t) =>
              apply(
                items.map((r, n) => (n === i ? { ...r, cols: r.cols.map((u, m) => (m === j ? t : u)) } : r)),
              );
            if (linked && j === 1 && editing)
              return (
                <button
                  type="button"
                  className="pc-text"
                  onClick={() => x.join({ targets: [id], run: x.run, title: cols[0] })}
                >
                  {v ? showHours(v) : '待填'} · 共用
                </button>
              );
            if (!editing) return course && j === 1 && v ? <>{showHours(v)}</> : short(v);

            if ((stage || course) && j === 1) return <Hours label={label} v={v} onChange={assign} />;
            if (stage && j > 1)
              return <Note label={label} text={v} change={assign} placeholder={labels[j]} />;
            return (
              <input
                aria-label={label}
                inputMode={bank && j ? 'numeric' : 'text'}
                value={v}
                onChange={(e) => assign(e.target.value)}
                placeholder={bank && j ? '待补' : labels[j]}
              />
            );
          }
          return (
            <div
              key={id}
              className={sort ? 'sorting' : stage ? 'stage' : 'tr record'}
              draggable={sort}
              onDragStart={(e) => {
                drag.current = i;
                e.dataTransfer.setData('text/plain', id);
              }}
              onDragOver={(e) => {
                if (sort) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                move(drag.current, i);
                drag.current = -1;
              }}
              onDragEnd={() => (drag.current = -1)}
            >
              {sort ? (
                <>
                  <b>⠿　{serial}</b>
                  <strong>{cols[0]}</strong>
                  {actions}
                </>
              ) : stage ? (
                <>
                  <div className="seq-line">
                    <button
                      type="button"
                      className="seq-toggle"
                      aria-expanded={opened}
                      onClick={() => fold(opened ? [...closed, id] : closed.filter((x) => x !== id))}
                    >
                      <svg width="14" height="14" viewBox="0 0 16 16">
                        <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth={1.6} />
                      </svg>
                      <b>{round}</b>
                      {cols[0] || '新阶段'}
                    </button>
                    {shared}
                    {!editing && (
                      <span className={'duration ' + (!cols[1] ? 'pending' : '')}>
                        预计时长　{cols[1] ? showHours(cols[1]) : '待补'}
                      </span>
                    )}
                    {actions}
                  </div>
                  <div className="inside" data-open={opened}>
                    <div inert={!opened}>
                      {editing ? (
                        <div className="step-form">
                          {labels.map((l, j) => (
                            <label key={l} id={j === 1 ? 'note-hrs-' + id : undefined}>
                              {j === 3 ? '材料说明（选填）' : l}
                              {cell(j)}
                            </label>
                          ))}
                          <BookLink x={x} row={items[i]} patch={patch} />
                        </div>
                      ) : (
                        <div className="stage-lines">
                          {labels.slice(2).map((l, j) => (
                            <div key={l}>
                              <span>{l}</span>
                              <div>
                                {j === 1 &&
                                !cols[3] &&
                                items[i].books?.some((k) => x.books.some((h) => h.id === k))
                                  ? null
                                  : cell(j + 2)}
                                {j === 1 && <BookLink x={x} row={items[i]} patch={patch} />}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <span className="index">{serial}</span>
                  {cols.map((v, j) => (
                    <div key={j} className="tcell" data-col={labels[j]}>
                      {cell(j)}
                    </div>
                  ))}
                  {course && x.stages.length > 0 && (
                    <div className="tcell" data-col="所属阶段">
                      <div className="assigned-stage">
                        {editing ? (
                          <select
                            aria-label={'子课程' + (i + 1) + '所属阶段'}
                            value={stageId || ''}
                            onChange={(e) => patch({ stageId: e.target.value })}
                          >
                            <option value="">不指定阶段</option>
                            {x.stages.map((s, n) => (
                              <option value={s.id} key={s.id}>
                                {s.cols[0] || '阶段 ' + (n + 1)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          x.stages.find((s) => s.id === stageId)?.cols[0] || '不指定阶段'
                        )}
                        {stageId && (
                          <BookLink x={x} row={x.stages.find((s) => s.id === stageId)} fromCourse />
                        )}
                      </div>
                    </div>
                  )}
                  {course && (
                    <div className="tcell" data-col="授课安排">
                      {shared}
                    </div>
                  )}
                  {bank && <b>{total([items[i]])}</b>}
                  {actions}
                </>
              )}
            </div>
          );
        })}
        {bank && items.length > 0 && (
          <div className="tr subtotal">
            <span />
            <span>全库合计</span>
            {[1, 2, 3, -1].map((j) => (
              <span key={j}>{total(items, j)}</span>
            ))}
            {editing && <span />}
          </div>
        )}
      </div>
      {editing && !sort && (
        <div className="row-plus">
          {btn('＋ 添加' + noun, () => apply([...items, append(labels.map(() => ''))]))}
        </div>
      )}
    </div>
  );
}
function LeadPicker({ people, field, title, ids, onChange }) {
  const [open, toggle] = useState(false);
  const host = useRef(null),
    trigger = useRef(null);
  const id = 'choices-' + field;
  useLayoutEffect(() => {
    if (!open) return;
    const close = (e) => {
      if (!host.current.contains(e.target)) toggle(false);
    };
    document.addEventListener('pointerdown', close);
    const panel = document.getElementById(id);
    panel.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'instant',
    });
    return () => document.removeEventListener('pointerdown', close);
  }, [open, id]);
  function change(id) {
    const next = new Set(ids);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(people.map(([key]) => key).filter((key) => next.has(key)));
  }
  return (
    <div
      className="lead-picker"
      ref={host}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault();
          e.stopPropagation();
          toggle(false);
          trigger.current.focus({ preventScroll: true });
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="lead-trigger"
        aria-label={title}
        aria-describedby={'selected-' + field}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => toggle(!open)}
      >
        <span id={'selected-' + field}>{assignedNames(ids, people) || '请选择'}</span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <path d="M3 6l5 5 5-5" />
        </svg>
      </button>
      {open && (
        <div className="pc-owners lead-options" id={id} role="group" aria-label={title + '（可多选）'}>
          {people.map(([id, name]) => (
            <label key={id} className="pc-check">
              <input type="checkbox" checked={ids.includes(id)} onChange={() => change(id)} />
              {name}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
function Enrollment({ x }) {
  const { value: v, set, editing, seed, review } = x;
  const source = (key) => fieldsBySection.enroll.find((t) => t[0] === key);
  const shown = (key) =>
    !seed || !review ? null : (
      <Source>{eq(v[key], seed.enroll[key]) ? source(key)[4] || '母文档' : '已修改'}</Source>
    );
  return (
    <div className="enroll-fields">
      <Heading>招生区间</Heading>
      <div className="dates">
        <Blocks x={x} ids="opens closes opening" grid={3} />
      </div>
      {editing && <p className="input-guide">{dateHint}</p>}
      <div className="workflow" id="note-workflow">
        <Heading source={seed && review && (v.workflow === seed.enroll.workflow ? '管理层确认' : '已修改')}>
          招生工作流
        </Heading>
        {editing ? (
          <div className="writing">
            <Note
              text={v.workflow}
              label="招生工作流"
              change={(workflow) => set({ workflow })}
              placeholder={source('workflow')[3]}
            />
          </div>
        ) : (
          <div className="flow-read">{short(v.workflow.trim())}</div>
        )}
      </div>
      <div className={'assignments ' + (editing ? 'writing' : '')}>
        {leads.map((k) => {
          const title = source(k)[1];
          return (
            <div key={k} id={'note-' + k} className="assignment">
              <span>{title}</span>
              {editing ? (
                <LeadPicker
                  people={x.people}
                  field={k}
                  title={title}
                  ids={v[k]}
                  onChange={(value) => set({ [k]: value })}
                />
              ) : (
                <strong>{assignedNames(v[k], x.people) || <span className="vacancy">待选</span>}</strong>
              )}
              {shown(k)}
            </div>
          );
        })}
      </div>
      {editing && <p className="input-guide">每项可选多人，同一人也可兼任。选择负责人不会发送通知。</p>}
    </div>
  );
}
function Duration({ x }) {
  const { value: v, set, editing, seed, review } = x;
  const memories = useRef({ min: '', max: '', fixed: '' });
  const range = v.mode === '区间';
  const desc = range ? (v.min && v.max ? v.min + '–' + v.max : '') : v.fixed;
  const issue = durationIssue(v);
  const flag = seed && review && (
    <Source>
      {range && v.min === seed.overview.min && v.max === seed.overview.max ? '母文档 · 课时估算' : '已修改'}
    </Source>
  );
  function switchMode(mode) {
    if (mode === v.mode) return;
    const mem = memories.current;
    if (range) {
      mem.min = v.min;
      mem.max = v.max;
    }
    if (v.mode === '固定时长') mem.fixed = v.fixed;
    set({
      mode,
      ...(mode === '区间'
        ? { min: mem.min, max: mem.max, fixed: '' }
        : { min: '', max: '', fixed: mem.fixed }),
    });
  }
  function input(k, label) {
    return (
      <label className="amount-h">
        <div>
          <input
            type="text"
            inputMode="decimal"
            aria-label={label}
            placeholder="待填"
            autoComplete="off"
            value={v[k]}
            aria-invalid={!!issue}
            onChange={(ev) => set({ [k]: ev.target.value.trim() })}
          />
          <i>小时</i>
        </div>
      </label>
    );
  }
  const note = [...fieldsBySection.overview.find(([k]) => k === 'schedule')];

  const rolling = x.doc.info.format === '一对一';
  if (rolling) note[3] = '随时报课、随时开课，时间不固定';
  if (!editing)
    return (
      <>
        <div className="course-dates">
          <div>
            <span>预计总时长{flag}</span>
            <strong>{desc ? showHours(desc) : short('')}</strong>
          </div>
          {['start', 'end'].map((k) => (
            <div key={k}>
              <span>{k === 'start' ? '开课时间' : '结课时间'}</span>
              <strong>{v[k] || (rolling ? '—' : '待补')}</strong>
            </div>
          ))}
          {v.schedule.trim() && (
            <div className="full-note">
              <span>备注</span>
              <p>{v.schedule}</p>
            </div>
          )}
        </div>
      </>
    );
  return (
    <div className="duration-setting" id="note-duration">
      <div className={'duration-fields ' + (range ? 'range' : v.mode ? 'fixed' : 'undecided')}>
        <div>
          <span>预计总时长 {flag}</span>
          <div className="duration-mode" role="radiogroup" aria-label="总时长类型">
            {['区间', '固定时长'].map((mode) => (
              <label key={mode}>
                <input
                  type="radio"
                  name="duration-mode"
                  checked={v.mode === mode}
                  onChange={() => switchMode(mode)}
                />
                <span>{mode}</span>
              </label>
            ))}
          </div>
        </div>
        {v.mode && (
          <div className="hour-values">
            {range ? (
              <>
                {input('min', '时长区间起点')}
                <span className="range-dash" aria-hidden="true">
                  —
                </span>
                {input('max', '时长区间终点')}
              </>
            ) : (
              input('fixed', '固定总时长')
            )}
          </div>
        )}
      </div>
      <div className="writing course-dates dates-edit">
        {['start', 'end'].map((k) => (
          <Field key={k} item={fieldsBySection.overview.find((f) => f[0] === k)} x={x} />
        ))}
      </div>
      <div className="writing full-note">
        <Field item={note} x={x} />
      </div>
      {issue && (
        <div role="alert" className="duration-error">
          {issue}
        </div>
      )}
    </div>
  );
}
function Preclass({ x }) {
  const { value: v, editing } = x;

  if (!v.preclass)
    return (
      <div className="pre-empty">
        <b>课前安排</b>
        <span>待添加</span>
        {!x.showLive && (
          <button
            type="button"
            className="pc-text"
            onClick={() => {
              if (!editing) x.openEdit('study');
              x.set({ preclass: true });
            }}
          >
            ＋ 添加课前安排
          </button>
        )}
      </div>
    );
  const visible = ['test', 'trial'].filter((k) => editing || v[k].trim());
  async function remove() {
    if (
      (v.test || v.trial) &&
      !(await window.businessConfirm('将同时移除摸底测试和试课安排。', {
        title: '移除课前安排',
        confirmLabel: '移除',
        cancelLabel: '取消',
      }))
    )
      return;
    x.set({ preclass: false, test: '', trial: '' });
  }
  return (
    <div className="zero preclass">
      <div className="seq-line">
        <strong>
          <b>第 0 阶段</b>课前安排
        </strong>
        {editing && (
          <button type="button" className="pc-text" onClick={remove}>
            移除课前安排
          </button>
        )}
      </div>
      {visible.length ? <Blocks x={x} ids={visible.join(' ')} /> : <p className="void">待补</p>}
      {editing && <p className="input-guide">测试和试课可只填一项，时长写在对应的安排里。</p>}
    </div>
  );
}
function filled(v) {
  if (typeof v === 'object') return Object.values(v).some(filled);
  return typeof v === 'string' ? !!v.trim() : !!v;
}
export function Content(x) {
  const { g, value: v, editing, seed, base, review, set } = x;
  if (
    !editing &&
    g !== 'study' &&
    !filled(g === 'price' ? { ...v, special: x.units.map((u) => v.special[u.id] || []) } : v)
  )
    return <p className="void">待补</p>;
  const b = (ids, n = 0) => <Blocks x={x} ids={ids} grid={n} />;
  const rows = <Rows key={String(editing)} x={x} />;
  switch (g) {
    case 'fit':
      return b('focus students foundation');
    case 'enroll':
      return <Enrollment x={x} />;
    case 'overview':
      return (
        <>
          <Duration key={editing ? 'duration-form' : 'duration-read'} x={x} />
          {(editing || v.handouts.length > 0) && <Materials x={x} />}
        </>
      );
    case 'study':
      return (
        <>
          <Preclass x={x} />
          {(editing || v.stages.length > 0) && rows}
        </>
      );
    case 'courses':
      return rows;
    case 'price': {
      const single = x.doc.info.format === '一对一',
        flat = v.unit === '按人';
      const item = (key) => <Field item={fieldsBySection.price.find((r) => r[0] === key)} x={x} />;
      const active = x.doc.runs.find((r) => r.id === x.run);
      const n = 2;
      return (
        <>
          <div className="pricing-config class-pay">
            {active && !flat && (
              <div className="pay-label">
                学生缴费 <span>仅{active.name}</span>
              </div>
            )}
            <div className={'sheet-rows compact c' + n + (editing ? ' writing' : '')}>
              {item('unit')}
              {item('cycle')}
            </div>
          </div>
          {b('bill')}
          <div id="note-rates">
            {flat ? (
              <>
                <StudentFee x={x} error={check(v.perPerson)} />
                <ClassRate x={x} />
              </>
            ) : v.unit ? (
              <>
                <Price
                  {...{
                    value: v,
                    editing,
                    seed,
                    base,
                    set,
                    run: x.run,
                    single,
                  }}
                />
                {!!x.units.length && <ClassRate x={x} onlyExtras />}
              </>
            ) : (
              <p className="mini">先选择缴费模式，再填写价格。</p>
            )}
          </div>
          {review && seed && v.unit === '按小时' && (
            <p className="mini">
              原件提供三档最高对外价。岗位与档位对应由管理层确认，优惠价、底价、教师到手价另填。
            </p>
          )}
        </>
      );
    }
    case 'service':
      return <>{b('delivery replay distribution help gift')}</>;
    case 'policy':
      return (
        <>
          <Heading>改约与取消</Heading>
          {b('change late')}
          <Heading>剩余费用处理</Heading>
          {b('carry refund')}
          <div className="boundary">{b('limits')}</div>
        </>
      );
    case 'bank':
      return (
        <>
          {b('coverage')}
          {rows}
          {b('selection')}
        </>
      );
    case 'usage':
      return <>{b('public permit internal')}</>;
  }
}
