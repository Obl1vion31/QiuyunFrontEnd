import { createPortal } from 'react-dom';
import { Add, FieldTag, Summary, EmptyChoice } from './Review';
import { Fold } from '../BusinessFold';
import HoursCheck, { HoursInput } from './Hours';
import { QuestionTable } from './QuestionTable';
import { JoinLink, BookLink, ClassRate, Materials, StudentFee } from './BatchUI';
import { Composition } from './Composition.jsx';
import { display, applies, asItem } from './composition.js';
import React, { useState, useRef, useLayoutEffect } from 'react';
import { fieldsBySection, uid, tiers, payLabels, positions, eq, specs } from './model';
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
import { check, good, durationIssue } from './validate.js';
export function ratio(pay, price) {
  if (!good(pay) || !good(price) || Number(price) === 0) return '—';
  return ((100 * Number(pay)) / Number(price)).toFixed(1).replace(/\.0$/, '') + '%';
}
export function Price({ value, set, editing, run, single }) {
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
          const err = check(row);
          return (
            <React.Fragment key={i}>
              <div className="rates price-line">
                <div className="teacher">
                  <div>
                    <strong>{tiers[i]}</strong>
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
                            placeholder="待补"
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
                          {v !== '' ? '¥' + num(v) : <span className="unfilled">待补</span>}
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
function Heading({ children, source }) {
  return (
    <div className="sub-head">
      {children && <strong>{children}</strong>}
      {source && <Source>{source}</Source>}
    </div>
  );
}
function Field({ item, x }) {
  const { value, set, editing, seed, review, g } = x;
  const [k, label, , hint, info] = item,
    text = value[k],
    menu = Array.isArray(info);
  async function assign(v) {
    const patch = { [k]: v };
    if (g === 'price' && v !== text && k === 'cycle') patch.bill = '';
    if (g === 'price' && text && v !== text && k === 'unit') {
      const hasPrices = value.perPerson.some(Boolean) || value.rows.some((r) => r.slice(0, 3).some(Boolean));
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
  ) : (
    <Note
      label={label}
      text={text}
      change={assign}
      placeholder={
        k === 'bill'
          ? {
              按月预缴: '每月什么时候收款？按多少课时或哪一期学费收？',
              按阶段收款: '分哪几个阶段？每个阶段什么时候收、收多少？',
              一次性收款: '何时一次付清？这笔费用包含哪些课？',
              按次结算: '每次课前还是课后收款？一次课怎么算钱？',
              其他: '写清收款时间、金额怎么算，以及特殊约定。',
            }[value.cycle] || '写清什么时候收款，学费怎么算。'
          : hint
      }
    />
  );
  const display = x.needs?.some((r) => r.k === k && !r.ask) ? short('') : text.trim() || '未填写';
  const flag = review && seed && (
    <Source>{text !== seed[g][k] ? '已修改' : menu ? '母文档' : info || '母文档'}</Source>
  );
  return (
    <div className={'line item-' + k} id={'note-' + k}>
      {editing ? (
        <label>
          <span>
            {label}
            <FieldTag rows={x.needs} k={k} />
            {flag}
          </span>
          {input}
        </label>
      ) : (
        <>
          <div className="term">
            {label}
            {x.needs.some((r) => r.k === k && r.ask) && <FieldTag rows={x.needs} k={k} />}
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
const preclassId = Symbol('课前安排');
function StageToggle({ open, toggle, label, topic, hours, prep, derived }) {
  return (
    <button type="button" className="seq-toggle" aria-expanded={open} onClick={toggle}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="M6 3.5l4.5 4.5L6 12.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className={'phase-no' + (prep ? ' neutral' : '')}>{label}</span>
      <span className="phase-topic">{topic}</span>
      <span className="phase-hours" title={derived ? '按产品组成合计' : undefined}>
        {derived && <span className="derived-source">按产品组成合计</span>}
        {hours}
      </span>
    </button>
  );
}
function Stages({ x, visible }) {
  const { g, editing, review, seed, value, set } = x;
  const [prop, labels] = specs[g],
    defaults = seed?.[g]?.[prop]?.map((r) => r.cols),
    items = value[prop];
  const ids = items.map((i) => i.id);
  if (visible.length) ids.unshift(preclassId);
  const [sort, toggle] = useState(false),
    [closed, fold] = useState(() => (editing ? [] : ids));
  const flip = (id) => fold((prev) => (prev.includes(id) ? prev.filter((k) => k !== id) : [...prev, id]));
  const allOpen = ids.every((id) => !closed.includes(id));
  React.useLayoutEffect(() => {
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
  });
  const move = (i, j) => apply(reorder(items, i, j));
  const noun = '阶段';
  const yes = review && seed;
  const btn = (label, click, props = {}) => (
    <button type="button" className="pc-text" onClick={click} {...props}>
      {label}
    </button>
  );
  return (
    <div
      className={'structured ' + g + (editing ? ' in-edit' : '') + (x.fixedHours ? '' : ' flexible-hours')}
    >
      {x.studyBar &&
        createPortal(
          <>
            {editing && items.length > 1 && btn(sort ? '完成排序' : '调整顺序', () => toggle(!sort))}
            {!sort &&
              ids.length > 1 &&
              btn(allOpen ? '全部收起' : '全部展开', () => fold(allOpen ? ids : []))}
          </>,
          x.studyBar,
        )}
      {yes && items.length > 0 && (
        <Heading
          source={
            eq(
              items.map((r) => r.cols),
              defaults,
            )
              ? '母文档 · 三阶段教学'
              : '已修改'
          }
        />
      )}
      {editing && items.length > 0 && (
        <p className="mini">
          按教学顺序填写，勾选各阶段用到的课件。
          {x.table.derive
            ? '阶段时长按「产品组成」里的授课小时自动合计。'
            : '如果按阶段分配子课程课时，这里会自动显示合计。'}
        </p>
      )}

      <div className="roster">
        {!!visible.length && !sort && (
          <div className="stage prep">
            <div className="seq-line">
              <StageToggle
                prep
                open={!closed.includes(preclassId)}
                toggle={() => flip(preclassId)}
                label="课前安排"
                topic={
                  fieldsBySection.study
                    .filter(([k]) => value[k].trim())
                    .map(([, label]) => label)
                    .join('、') || '填写摸底或试课安排'
                }
                hours="不计入课时"
              />
            </div>
            <Fold open={!closed.includes(preclassId)}>
              <Preclass x={x} visible={visible} />
            </Fold>
          </div>
        )}
        {items.map(({ id, cols }, i) => {
          const opened = !closed.includes(id);
          const patch = (change) => apply(items.map((row) => (row.id === id ? { ...row, ...change } : row)));
          const shared = <JoinLink x={x} row={items[i]} stage />;

          const removeMessage = x.units.some((u) => applies(asItem(u), { id }))
            ? '删除本阶段也会移除对应的课时或次数。只在这个阶段安排的项目会保留原数量，改为不分阶段。其他阶段保持原样。'
            : '从当前草稿移除「' + (cols[0] || '新阶段') + '」？取消本板块编辑可恢复。';
          const serial = String(i + 1).padStart(2, '0');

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
          const stageNeeds = (j) => x.needs.filter((r) => r.focus === noun + (i + 1) + labels[j]);
          function cell(j) {
            const v = cols[j],
              label = noun + (i + 1) + labels[j];
            const assign = (t) =>
              apply(
                items.map((r, n) => (n === i ? { ...r, cols: r.cols.map((u, m) => (m === j ? t : u)) } : r)),
              );
            if (!editing) return j === 3 && !v ? '' : short(stageNeeds(j).some((r) => !r.ask) ? '' : v);
            if (j === 1) return <HoursInput label={label} value={v} change={assign} fixed={x.fixedHours} />;
            if (j > 1)
              return (
                <Note
                  label={label}
                  text={v}
                  change={assign}
                  placeholder={
                    [
                      '',
                      '',
                      '本阶段教什么？学生怎么练？例如，老师按章讲解证明方法，学生课后做同类题，下次课先讲错题。',
                      '勾选的资料怎么用？还需要哪些补充材料？例如，学生课前预习讲义，课上用老师补充的变式题练习。',
                      '这一阶段结束时，学生会收到什么？例如，老师发回批改后的模考卷，标出失分原因和下一轮要练的题型。',
                    ][j] || labels[j]
                  }
                />
              );
            return <input aria-label={label} value={v} onChange={(e) => assign(e.target.value)} />;
          }
          return (
            <div
              key={id}
              className={sort ? 'sorting' : 'stage'}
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
              ) : (
                <>
                  <div className="seq-line">
                    <StageToggle
                      open={opened}
                      toggle={() => flip(id)}
                      label={'第 ' + (i + 1) + ' 阶段'}
                      topic={cols[0] || '新阶段'}
                      derived={x.table.derive}
                      hours={
                        x.table.derive ? (
                          x.table.stages[i] == null ? (
                            <span className="unfilled">明细未齐</span>
                          ) : (
                            display(x.table.stages[i])
                          )
                        ) : cols[1] ? (
                          showHours(cols[1])
                        ) : (
                          <span className="unfilled">预计时长待补</span>
                        )
                      }
                    />
                    {shared}
                    {actions}
                  </div>
                  <Fold open={opened}>
                    {editing ? (
                      <div className="step-form">
                        {labels.map((l, j) =>
                          j === 1 ? (
                            <div key={l} className="step-hours" id={'note-hrs-' + id}>
                              {x.table.derive ? (
                                '根据产品组成合计'
                              ) : (
                                <>
                                  {l}
                                  <FieldTag rows={stageNeeds(1)} k={'hrs-' + id} />
                                </>
                              )}
                              {x.table.derive ? (
                                <button className="lc-derived" type="button" onClick={() => x.nav('courses')}>
                                  {x.table.stages[i] === null ? '明细未齐' : display(x.table.stages[i])}
                                  　查看分配 ↗
                                </button>
                              ) : (
                                cell(j)
                              )}
                            </div>
                          ) : (
                            <label key={l}>
                              {j === 3 ? (
                                '材料说明（选填）'
                              ) : (
                                <>
                                  {l}
                                  <FieldTag rows={stageNeeds(j)} k={'hrs-' + id} />
                                </>
                              )}
                              {cell(j)}
                            </label>
                          ),
                        )}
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
                  </Fold>
                </>
              )}
            </div>
          );
        })}
      </div>
      {editing && !sort && (
        <div className="row-plus doc-tools">
          <Add aria-label="添加教学阶段" onClick={() => apply([...items, append(labels.map(() => ''))])}>
            教学阶段
          </Add>
          {!value.preclass && (
            <Add
              aria-label="添加课前安排（选填）"
              onClick={() => {
                set({ preclass: true });
                fold((prev) => prev.filter((k) => k !== preclassId));
              }}
            >
              课前安排<span className="doc-option">（选填）</span>
            </Add>
          )}
          {!items.length && <EmptyChoice x={x} />}
        </div>
      )}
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
            placeholder={k === 'min' ? '小时数' : undefined}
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

  if (!editing)
    return (
      <>
        <div className="course-dates duration-summary">
          <div>
            <span>预计总时长{flag}</span>
            <strong>{desc ? showHours(desc) : short('')}</strong>
          </div>
          <HoursCheck x={x} />
          <div className="full-note">
            <span>
              排课原则
              {x.needs.some((r) => r.k === 'schedule' && r.ask) && <FieldTag rows={x.needs} k="schedule" />}
            </span>
            <p>{x.needs.some((r) => r.k === 'schedule' && !r.ask) ? short('') : v.schedule.trim()}</p>
          </div>
        </div>
      </>
    );
  return (
    <div className="duration-setting" id="note-duration">
      <div className={'duration-fields ' + (range ? 'range' : v.mode ? 'fixed' : 'undecided')}>
        <div>
          <span>
            预计总时长
            <FieldTag rows={x.needs} k="duration" /> {flag}
          </span>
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
      <HoursCheck x={x} />
      <div className="writing full-note" key="schedule">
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
function Preclass({ x, visible }) {
  const { value: v, editing } = x;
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
    <div className="prep-fields">
      <Blocks x={x} ids={visible.join(' ')} />
      {editing && (
        <div className="prep-actions">
          <p className="input-guide">测试和试课可只填一项，时长写在对应的安排里。</p>
          <button type="button" className="pc-text remove" onClick={remove}>
            移除课前安排
          </button>
        </div>
      )}
    </div>
  );
}
function filled(v) {
  if (typeof v === 'object') return Object.values(v).some(filled);
  return typeof v === 'string' ? !!v.trim() : !!v;
}
export function Content(x) {
  const { g, value: v, editing, seed, review, set } = x;
  if (!editing && g === 'price' && !v.unit && !v.bill && !v.cycle) return <Summary rows={x.needs} />;
  if (
    !editing &&
    g !== 'study' &&
    g !== 'courses' &&
    !filled(
      g === 'overview'
        ? [v.mode, v.min, v.max, v.fixed, v.schedule, v.handouts]
        : g === 'price'
          ? { ...v, special: x.units.map((u) => v.special[u.id] || []) }
          : v,
    )
  )
    return <Summary rows={x.needs} />;
  const b = (ids, n = 0) => <Blocks x={x} ids={ids} grid={n} />;

  switch (g) {
    case 'fit':
      return <div className="fit-group">{b('focus students foundation')}</div>;
    case 'overview':
      return (
        <>
          <Duration key={editing ? 'duration-form' : 'duration-read'} x={x} />
          <Materials x={x} />
        </>
      );
    case 'study': {
      const visible = v.preclass ? ['test', 'trial'].filter((k) => editing || v[k].trim()) : [];
      return (
        <>
          {!editing && !v.stages.length && (
            <Summary rows={x.needs} confirmed={v.unsegmented && '不分阶段教学'} />
          )}
          {(editing || visible.length > 0 || v.stages.length > 0) && (
            <Stages key={editing ? 'edit' : x.showLive ? 'live' : 'read'} x={x} visible={visible} />
          )}
          {!x.table.stages.some((item) => item === null) && <HoursCheck x={x} />}
        </>
      );
    }
    case 'courses':
      return (
        <>
          {!x.units.length && !editing && (
            <Summary rows={x.needs} confirmed={v.noItems && '无子课程或配套项目'} />
          )}
          <Composition x={x} />
        </>
      );
    case 'price': {
      const single = x.doc.info.format === '一对一',
        flat = v.unit === '按人';
      const item = (key) => <Field item={fieldsBySection.price.find((r) => r[0] === key)} x={x} />;
      return (
        <>
          <div className={'billing ' + (editing ? 'write writing' : 'read')}>
            {item('unit')}
            {item('cycle')}
            {item('bill')}
          </div>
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
          <QuestionTable x={x} />
          {b('selection')}
        </>
      );
    case 'usage':
      return <>{b('public permit internal')}</>;
  }
}
