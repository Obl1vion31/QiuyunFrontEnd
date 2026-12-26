import { Fold } from '../BusinessFold';
import { tally, text } from './composition.js';
import React, { useState } from 'react';
import { validHours, hourParts } from './validate.js';
import { HoursInput } from './Hours';
import { Dialog } from './Dialog';
import { uid, tiers, positions, payLabels } from './model';
import { effective, runCode, labelRun, updateLinks, matchUnit, linkedUnit } from './batch';
const action = (txt, onClick, props = {}) => (
  <button type="button" className="pc-text" {...props} onClick={onClick}>
    {txt}
  </button>
);
const amount = (v) =>
  v !== '' && v != null ? '¥' + Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '待补';
const names = (doc, ids) =>
  doc.runs
    .filter((r) => ids.includes(r.id))
    .map((r) => r.name)
    .join('、');

export function Drop({ label, caption = label, variant, children, disabled = false }) {
  const trigger = React.useRef(null);
  const handle = (e) => {
    if (!e.target.closest('button:enabled')) return;
    e.currentTarget.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  };
  const key = (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const panel = trigger.current.nextElementSibling;
    if (!panel.matches(':popover-open')) trigger.current.click();
    const buttons = [...panel.querySelectorAll('button:enabled')];
    if (!buttons.length) return;
    let idx = buttons.indexOf(document.activeElement);
    const step = e.key === 'ArrowUp' ? -1 : 1;
    buttons[
      idx < 0 ? (step < 0 ? buttons.length - 1 : 0) : (idx + buttons.length + step) % buttons.length
    ].focus();
  };
  return (
    <div
      className={'doc-drop ' + variant}
      data-business-popover=""
      data-popover-kind={
        variant === 'class-menu' ? 'classes' : variant === 'course-files' ? 'files' : 'actions'
      }
      data-popover-fit=""
      data-popover-boundary="#product-pane"
      onKeyDown={key}
    >
      <button
        ref={trigger}
        disabled={disabled}
        aria-label={label}
        type="button"
        data-popover-trigger=""
        aria-expanded="false"
        className="pc-btn drop-trigger"
      >
        <em style={{ fontStyle: 'normal' }}>{caption}</em>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="m4 6 4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <div
        popover="auto"
        role="group"
        aria-label={label}
        data-popover-panel=""
        className="doc-options"
        onClickCapture={handle}
      >
        {children}
      </div>
    </div>
  );
}
export function Strip({ doc, current, pick, create, locked }) {
  const items = doc.runs;
  const active = items.find((r) => r.id === current) || items[0];
  const title = labelRun;
  const caption = (r) =>
    items.filter((i) => i.name.trim() === r.name.trim()).length > 1 ? title(r) : r.name || '未命名';
  const long =
    items.length > 4 ||
    items.reduce((s, r) => s + caption(r).length, 0) > 18 ||
    items.some((r) => caption(r).length > 9);
  const choose = (r) => {
    if (r.id !== current) pick(r.id);
  };
  return (
    <div className="run-bar" data-folded={long} data-empty={!active}>
      <div className="toolbar-segmented run-tabs" role="group" aria-label="切换班别">
        {items.map((r) => (
          <button
            type="button"
            key={r.id}
            data-num={r.num}
            className={current === r.id ? 'active' : ''}
            aria-pressed={current === r.id}
            title={title(r)}
            onClick={() => choose(r)}
          >
            {caption(r)}
          </button>
        ))}
      </div>
      <Drop variant="class-menu" label="切换班别" caption={active ? caption(active) : ''}>
        {items.map((r) => (
          <button type="button" key={r.id} aria-pressed={current === r.id} onClick={() => choose(r)}>
            {title(r)}
          </button>
        ))}
      </Drop>
      {!locked && (
        <button type="button" className="pc-btn add-run" onClick={create} aria-label="添加班别">
          <svg
            aria-hidden="true"
            width="15"
            height="15"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          >
            <path d="M8 2v12M2 8h12" />
          </svg>
          <span>添加班别</span>
        </button>
      )}
    </div>
  );
}
export function AddRun({ doc, current, title, dirty, close, create }) {
  const first = !doc.runs.length;
  const [sourceId, S] = useState(current || doc.runs[0]?.id || '');
  const [name, N] = useState(''),
    [msg, M] = useState('');
  const num = String(Math.max(0, ...doc.runs.map((r) => +r.num)) + 1).padStart(3, '0');
  const source = doc.runs.find((r) => r.id === sourceId);
  const [code, setCode] = useState('');
  const save = async () => {
    try {
      if (!name.trim()) throw Error('请填写班别名称。');
      await create({ id: uid(), name: name.trim(), num, code }, source?.id);
    } catch (e) {
      M(e.message);
    }
  };
  return (
    <Dialog
      secondary
      title={first ? '建立首个班别' : '添加班别'}
      subtitle={title}
      width={540}
      onClose={close}
      dirty={!!(name.trim() || code)}
      saveDraft={save}
      footer={
        <span data-error={!!msg}>{msg || (dirty ? '将一并保存当前修改到草稿。' : '仅保存为草稿。')}</span>
      }
      draftSubmit
      disabled={!name.trim() || !code}
      submit={first ? '建立首个班别' : '复制并添加'}
    >
      <div className="batch-create">
        {first ? (
          <p>给当前教学方案命名，保留已经填写的课程内容。</p>
        ) : (
          <>
            <label>
              来源班别
              <select
                value={sourceId}
                onChange={(e) => {
                  S(e.target.value);
                  M('');
                }}
              >
                {doc.runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {labelRun(r)}
                  </option>
                ))}
              </select>
            </label>
            <p>沿用课程和学生报价。合班课程需重新指定。</p>
          </>
        )}
        <label>
          班别名称
          <input
            autoFocus
            aria-label="班别名称"
            maxLength={32}
            placeholder="例如，基础班"
            value={name}
            onChange={(e) => {
              N(e.target.value);
              M('');
            }}
          />
        </label>
        <label>
          班别代码
          <input
            aria-label="班别代码"
            value={code}
            placeholder="例如，BASIC"
            maxLength={20}
            onChange={(e) => {
              setCode(e.target.value.trim().toUpperCase());
              M('');
            }}
          />
        </label>
        <p>只填班别对应的英文或字母，例如，BASIC、CON 或 S。母文档编号包含班型、班别代码和年份。</p>
      </div>
    </Dialog>
  );
}
export function RunInfo({ r, change, edit }) {
  const data = [
    ['班别名称', r.name, 'name'],
    ['班别代码', runCode(r), 'code'],
  ];
  return (
    <>
      <div className="run-facts compact-run">
        {data.map(([label, val, k]) => (
          <div key={k}>
            <span>{label}</span>
            {edit ? (
              <input
                aria-label={label}
                value={val || ''}
                placeholder={k === 'code' ? '例如，BASIC' : '例如，基础班'}
                maxLength={k === 'code' ? 20 : 32}
                onChange={(e) =>
                  change({
                    ...r,
                    [k]: k === 'code' ? e.target.value.trim().toUpperCase() : e.target.value,
                  })
                }
              />
            ) : (
              <strong>{val || '待补'}</strong>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
function Money({ v, change, label, placeholder = '待补', suffix = '' }) {
  return (
    <label className="group-cash">
      <span>¥</span>
      <input
        aria-label={label}
        placeholder={placeholder}
        value={v ?? ''}
        inputMode="decimal"
        maxLength={11}
        onChange={(e) => change(e.target.value.replace(/[,，\s]/g, ''))}
      />
      {suffix && <span>{suffix}</span>}
    </label>
  );
}
export function StudentFee({ x, error }) {
  const { doc, run, editing, value: p, set } = x;
  const active = doc.runs.find((r) => r.id === run);
  const change = (i, v) => set({ perPerson: p.perPerson.map((a, j) => (i === j ? v : a)) });
  return (
    <div className="class-pay student-fee">
      <div className="pay-label">
        学生报价 <span>元 / 人{active ? ' · 仅' + active.name : ''}</span>
      </div>
      <div className="tier-box">
        {p.perPerson.map((v, i) => (
          <div key={i}>
            <b>{payLabels[i]}</b>
            {editing ? (
              <Money label={payLabels[i]} v={v} change={(val) => change(i, val)} />
            ) : (
              <strong>{amount(v)}</strong>
            )}
          </div>
        ))}
      </div>
      {error && (
        <div role="alert" className="field-err">
          {error}
        </div>
      )}
    </div>
  );
}
export function ClassRate({ x, onlyExtras = false }) {
  const { doc, run, editing, value: p, set } = x;
  const units = x.units,
    special = p.special || {},
    pay = p.pay || p.rows.map((row) => row[3]);
  const active = doc.runs.find((r) => r.id === run);
  const setTier = (i, v, u) => {
    const vals = [...(u ? special[u] : pay)];
    vals[i] = v;
    set(u ? { special: { ...special, [u]: vals } } : { pay: vals });
  };
  const toggle = (id) => {
    const s = { ...special };
    if (s[id]) delete s[id];
    else s[id] = ['', '', ''];
    set({ special: s });
  };
  const visible = units.filter((u) => editing || special[u.id]);
  return (
    <div className="class-pay">
      {!onlyExtras && (
        <>
          <div className="pay-label">
            教师到手价 <span>元 / 小时{active ? ' · 各班别共用' : ''}</span>
          </div>
          <div className="tier-box">
            {tiers.map((t, i) => (
              <div key={t}>
                <b>{t}</b>
                <small>{positions[i]}</small>
                {editing ? (
                  <Money v={pay[i]} label={t + '教师到手价'} change={(v) => setTier(i, v, '')} />
                ) : (
                  <strong>{amount(pay[i])}</strong>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      {units.length > 0 && (
        <p className="mini">
          子课程默认沿用各档教师到手价。
          {editing ? '只需填写有差异的档位，学生学费不变。' : ''}
        </p>
      )}
      {!!visible.length && (
        <div className="exceptions">
          {visible.map((u) => (
            <div key={u.id}>
              <div className="rate-title">
                <b>{u.cols[0]}</b>
                {editing ? (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!special[u.id]}
                      aria-label={u.cols[0] + '单独设置'}
                      onChange={() => toggle(u.id)}
                    />
                    单独设置
                  </label>
                ) : (
                  <span>单独设置</span>
                )}
              </div>
              {special[u.id] && (
                <div className="tier-box">
                  {tiers.map((t, i) => (
                    <div key={t}>
                      <b>{t}</b>
                      {editing ? (
                        <Money
                          v={special[u.id][i]}
                          label={u.cols[0] + t + '到手价'}
                          placeholder={pay[i] ? '沿用 ' + pay[i] : '沿用产品'}
                          change={(v) => setTier(i, v, u.id)}
                        />
                      ) : (
                        <strong>
                          {special[u.id][i] ? amount(special[u.id][i]) : '沿用 · ' + amount(pay[i])}
                        </strong>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function JoinPanel({ doc, request, close, apply }) {
  const { targets, title, run } = request;
  const existing = (doc.courses.links || []).filter((l) => targets.includes(linkedUnit(l, run)));
  const initial = existing[0]?.ids || [run];
  const [ids, select] = useState(initial),
    [values, assign] = useState({}),
    [reset, clear] = useState(false);
  const list = effective(doc, run).courses.units.filter((u) => targets.includes(u.id));
  const match = (u, id) => matchUnit(doc, run, u, id);
  const available = (r) => list.every((u) => !!match(u, r.id));
  const picked = doc.runs.filter((r) => ids.includes(r.id));
  const conflict = (doc.courses.links || []).some(
    (l) =>
      l.ids.some((i) => ids.includes(i) && list.some((u) => match(u, i) === linkedUnit(l, i))) &&
      l.ids.some((i) => !ids.includes(i)),
  );
  const schedules = picked.map((r) => tally(effective(doc, r.id), r.id));
  const counts = (u) =>
    picked.map((r, i) => text(schedules[i].marks.find((m) => m.r.id === match(u, r.id))?.result));
  function result(u) {
    const hrs = [...new Set(counts(u))];
    return values[u.id] ?? (hrs.length === 1 ? hrs[0] : undefined);
  }
  const fixed = picked.some((r) => doc.overview.byRun[r.id].mode === '固定时长');
  const validShared = (v) =>
    !!v?.trim() && validHours(v) && Number.parseFloat(v) > 0 && (!fixed || hourParts(v).length === 1);
  const invalid = !reset && (ids.length < 2 || list.some((u) => !validShared(result(u))));
  function finish() {
    if (invalid) return;
    const courses = reset
      ? {
          ...doc.courses,
          links: doc.courses.links.filter((l) => !existing.includes(l)),
        }
      : updateLinks(
          doc,
          list.map((u) => ({
            ids: [...ids],
            members: Object.fromEntries(ids.map((id) => [id, match(u, id)])),
            hours: result(u),
          })),
        );
    apply(courses);
  }
  return (
    <Dialog
      secondary
      width={650}
      title={'合班安排 · ' + title}
      subtitle={list.length > 1 ? '批量设置 ' + list.length + ' 门子课程' : '整门子课程统一安排'}
      onClose={close}
      dirty={reset || JSON.stringify(ids) !== JSON.stringify(initial) || Object.keys(values).length > 0}
      saveDraft={finish}
      footer="应用后，请在「产品组成」保存草稿。"
      actions={
        <button type="button" className="pc-btn pc-primary" disabled={invalid} onClick={finish}>
          应用安排
        </button>
      }
    >
      <div className="join-panel">
        {request.removing && (
          <p className="warn-group">这门课还有班别合班。请先取消相应合班并应用，再删除子课程。</p>
        )}
        {!!existing.length && (
          <div className="join-now">
            {existing.map((l) => (
              <p key={linkedUnit(l, run)}>
                {list.find((u) => u.id === linkedUnit(l, run))?.cols[0]} · {names(doc, l.ids)} 合班
              </p>
            ))}
            <label>
              <input type="checkbox" checked={reset} onChange={(e) => clear(e.target.checked)} />
              取消以上合班，恢复各班原来的独立安排
            </label>
          </div>
        )}
        {!reset && (
          <>
            <b>选择一起上课的班别</b>
            <div className="join-options">
              {doc.runs.map((r) => (
                <label key={r.id}>
                  <input
                    type="checkbox"
                    checked={ids.includes(r.id)}
                    disabled={r.id === run || !available(r)}
                    onChange={() => {
                      select(ids.includes(r.id) ? ids.filter((k) => k !== r.id) : [...ids, r.id]);
                      assign({});
                    }}
                  />
                  {labelRun(r)}
                  {!available(r) && ' · 无对应子课程'}
                </label>
              ))}
            </div>
            {conflict && (
              <p className="warn-group">选中的班会退出原合班。原合班只剩一个班时，该班恢复独立授课。</p>
            )}
            {ids.length >= 2 &&
              list.map((u) => (
                <div className="join-unit" key={u.id}>
                  <b>{u.cols[0]} · 共用时长</b>
                  {new Set(counts(u)).size > 1 && (
                    <p>
                      原来的课时不同。可以选一个现有时长，也可以在下方填写新的时长。
                      <span className="shared-presets">
                        {picked.map((r, i) => (
                          <button
                            key={r.id}
                            className="pc-btn"
                            type="button"
                            disabled={!validShared(counts(u)[i])}
                            aria-pressed={result(u) === counts(u)[i]}
                            onClick={() => assign({ ...values, [u.id]: counts(u)[i] })}
                          >
                            {r.name} {counts(u)[i] ? counts(u)[i] + ' 小时' : '待补'}
                          </button>
                        ))}
                      </span>
                    </p>
                  )}
                  <HoursInput
                    fixed={fixed}
                    label={u.cols[0] + '共用时长'}
                    value={result(u) ?? ''}
                    change={(v) => assign({ ...values, [u.id]: v })}
                  />
                  {result(u) !== undefined && !validShared(result(u)) && (
                    <p className="field-err">
                      {fixed
                        ? '合班中有固定时长的班别，请填一个确定的小时数。'
                        : '请填写大于 0 的小时数或完整区间。'}
                    </p>
                  )}
                </div>
              ))}
            <p>合班后，所选班别共用这门课的授课安排和时长。学生学费保持各自的设置。</p>
          </>
        )}
      </div>
    </Dialog>
  );
}
export function JoinLink({ x, row, stage }) {
  const { doc, run, editing } = x;
  const targets = (
    stage
      ? x.table.marks
          .filter((m) => m.r.kind !== '配套' && m.active.some((s) => s.id === row.id))
          .map((m) => m.r)
      : [row]
  ).map((u) => u.id);
  if (!targets.length) return stage ? null : <span>本班独立</span>;
  const links = (doc.courses.links || []).filter((l) => targets.includes(linkedUnit(l, run)));
  const tag = links.length
    ? stage
      ? links.length + ' 门合班'
      : links.map((l) => names(doc, l.ids)).join(' / ')
    : '';
  const allow = doc.runs.length >= 2 && !x.showLive && (editing || stage);
  return (
    <div className="join-link">
      {tag ? (
        <span className="share-tag" title={stage ? undefined : '合班 · ' + tag}>
          {stage ? '' : '合班 · '}
          {tag}
        </span>
      ) : (
        !stage && <span>独立授课</span>
      )}
      {allow &&
        editing &&
        action(stage ? '批量合班' : tag ? '调整' : '设置合班', () =>
          x.join({ targets, run, title: row.cols[0] || '未命名' }),
        )}
    </div>
  );
}
export function gotoBook(id) {
  const el = document.getElementById('book-' + id);
  if (!el) return;
  const toggle = el.closest('.resource-type')?.querySelector('.rt-open[aria-expanded=false]');
  if (toggle) {
    toggle.click();
    requestAnimationFrame(() => gotoBook(id));
    return;
  }
  el.scrollIntoView({
    block: 'center',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
  el.focus({ preventScroll: true });
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}
export function BookLink({ x, row, patch }) {
  const options = x.books,
    selected = [...x.bookTypes, ...options].filter(
      (h) => row?.books?.includes(h.id) && !row.books.includes(h.kind),
    );
  if (!x.editing)
    return selected.length ? (
      <div className="book-links">
        {selected.map((h) =>
          action(
            h.isGroup
              ? '全部' + h.cols[0] + ' · ' + options.filter((o) => o.kind === h.id).length + ' 份 ↗'
              : h.cols[1] + ' · ' + h.cols[0] + ' ↗',
            () => gotoBook(h.id),
            {
              key: h.id,
              title: '定位到课程概览中的资料',
            },
          ),
        )}
      </div>
    ) : null;
  return (
    <div className="stage-books">
      <span>课件资料</span>
      {x.bookTypes.length
        ? x.bookTypes.map(({ id, cols }) => {
            const items = options.filter((h) => h.kind === id);
            const whole = !!row.books?.includes(id);
            const name = cols[0] || '未命名类型';
            return (
              <div key={id} className="book-group">
                <b>{name}</b>
                <div>
                  <label title="新增的资料也会自动加入本阶段">
                    <input
                      type="checkbox"
                      checked={whole}
                      onChange={(e) =>
                        patch({
                          books: e.target.checked
                            ? [...(row.books || []), id]
                            : row.books.filter((k) => k !== id),
                        })
                      }
                    />
                    全部{name}（含以后新增）
                  </label>
                  {items.map((h) => (
                    <label key={h.id}>
                      <input
                        type="checkbox"
                        disabled={whole}
                        checked={whole || !!row.books?.includes(h.id)}
                        onChange={(e) =>
                          patch({
                            books: e.target.checked
                              ? [...(row.books || []), h.id]
                              : row.books.filter((k) => k !== h.id),
                          })
                        }
                      />
                      {h.cols[0] || '未命名'}
                    </label>
                  ))}
                </div>
              </div>
            );
          })
        : action('去课程概览添加资料', () => {
            x.openEdit('overview');
            x.nav('overview', false);
          })}
    </div>
  );
}

function SortHandle({ row, list, onMove, name }) {
  const session = React.useRef(null);
  const index = list.indexOf(row);
  function keyboard(e) {
    if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const next = index + (e.key === 'ArrowUp' ? -1 : 1);
    if (list[next]) {
      onMove(row, list, next);
      const b = e.currentTarget;
      requestAnimationFrame(() => {
        b.focus({ preventScroll: true });
        b.scrollIntoView({ block: 'nearest' });
      });
    }
  }
  React.useEffect(() => () => session.current?.end(false), []);
  function begin(e) {
    if (e.button !== 0 || !e.isPrimary || session.current || list.length < 2) return;
    const handle = e.currentTarget,
      node = handle.closest('[data-resource]'),
      pane = node.closest('.pc-body');
    const choices = list.map((r) => document.getElementById('book-' + r.id));
    let y = e.clientY,
      started = false,
      target = index,
      mark = null,
      frame = 0,
      dir = 0;
    const controller = new AbortController(),
      opt = { signal: controller.signal };
    const pointer = e.pointerId;
    handle.setPointerCapture(pointer);
    function draw() {
      if (mark) delete mark.dataset.edge;
      const candidates = choices.filter((n) => n !== node);
      const cut = candidates.findIndex((n) => {
        const b = n.getBoundingClientRect();
        return y < b.top + b.height / 2;
      });
      target = cut < 0 ? candidates.length : cut;
      mark = null;
      if (target !== index) {
        mark = choices[target];
        mark.dataset.edge = target < index ? 'before' : 'after';
      }
      const bb = pane.getBoundingClientRect();
      dir = y < bb.top + 32 ? -8 : y > bb.bottom - 32 ? 8 : 0;
      if (dir && !frame) frame = requestAnimationFrame(scroll);
    }
    function scroll() {
      frame = 0;
      const top = pane.scrollTop;
      pane.scrollTop += dir;
      if (pane.scrollTop !== top) draw();
    }
    function move(event) {
      if (event.pointerId !== pointer) return;
      y = event.clientY;
      if (!started && Math.abs(e.clientY - y) < 4) return;
      started = true;
      node.dataset.moving = 'true';
      draw();
    }
    function end(commit) {
      if (!session.current) return;
      session.current = null;
      controller.abort();
      cancelAnimationFrame(frame);
      if (mark) delete mark.dataset.edge;
      delete node.dataset.moving;
      if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
      if (commit && started && target !== index) onMove(row, list, target);
    }
    session.current = { end };
    handle.addEventListener('pointermove', move, opt);
    handle.addEventListener(
      'pointerup',
      (event) => {
        const box = pane.getBoundingClientRect();
        end(
          event.clientX >= box.left &&
            event.clientX < box.right &&
            event.clientY >= box.top &&
            event.clientY <= box.bottom,
        );
      },
      opt,
    );
    for (const event of ['pointercancel', 'lostpointercapture'])
      handle.addEventListener(event, () => end(false), opt);
    window.addEventListener('blur', () => end(false), opt);
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          event.preventDefault();
          end(false);
        }
      },
      { ...opt, capture: true },
    );
  }
  return (
    <button
      type="button"
      className="resource-grip"
      title="上下拖动，或用 ↑ ↓ 调整顺序"
      aria-label={'拖动' + name + '排序'}
      aria-keyshortcuts="ArrowUp ArrowDown"
      disabled={list.length < 2}
      onKeyDown={keyboard}
      onPointerDown={begin}
    >
      <Grip />
    </button>
  );
}
export function Materials({ x }) {
  const { value: v, set, editing } = x,
    rows = v.handouts,
    types = rows.filter((r) => r.isGroup);
  const [fold, setFold] = useState([]);
  const pasteFor = x.pasteFor,
    target = x.target;
  const put = (handouts) => set({ handouts });
  const patch = (r, cols) => put(rows.map((h) => (r.id === h.id ? { ...r, cols } : h)));
  const items = (t) => rows.filter((h) => !h.isGroup && h.cols[1] === t.id);
  const focus = (id) => requestAnimationFrame(() => document.getElementById('input-' + id)?.focus());
  function add(t, values = ['']) {
    const add = values.map((n) => ({
      id: uid(),
      cols: [n, t?.id || ''],
      isGroup: !t,
    }));
    put([...rows, ...add]);
    setFold(fold.filter((k) => k !== t?.id));
    focus(add[0].id);
  }
  function reorder(r, list, to) {
    const ordered = list.filter((n) => n !== r);
    ordered.splice(to, 0, r);
    const group = new Set(list);
    let pos = 0;
    put(rows.map((n) => (group.has(n) ? ordered[pos++] : n)));
  }
  async function del(r) {
    if (
      !(await window.businessConfirm(
        r.isGroup
          ? '移除空类型「' + r.cols[0] + '」？'
          : '移除「' +
              (r.cols[0] || '未命名资料') +
              '」？' +
              (x.run ? '所有班别的' : '') +
              '阶段和子课程将不再显示它。',
        {
          title: r.isGroup ? '移除类型' : '移除资料',
          confirmLabel: '移除',
          cancelLabel: '返回',
        },
      ))
    )
      return;
    put(rows.filter((t) => t.id !== r.id));
  }
  const bulk = x.pasting
    .trim()
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean);
  const dest = types.some((t) => t.id === pasteFor) ? pasteFor : types[0]?.id;

  const cancelPaste = () => {
    target('');
    x.paste('');
  };
  const beginPaste = (t) => {
    target(t.id);
    requestAnimationFrame(() => document.getElementById('paste-' + t.id)?.focus());
  };
  return (
    <div className="resource-box" id="note-catalogue">
      <div className="resource-head">
        <strong>课件资料</strong>
        <small>
          {rows.some((h) => !h.isGroup) ? (
            types.length + ' 类 · ' + rows.filter((h) => !h.isGroup).length + ' 份'
          ) : (
            <span className="unfilled">待补</span>
          )}
          {x.run ? ' · 各班别共用' : ''}
        </small>
        {editing && action('＋ 添加类型', () => add(null), { className: 'pc-btn' })}
      </div>
      {editing && !types.length && (
        <p className="mini">先添加类型，如讲义或模考。需要单独关联的资料各填一行。</p>
      )}
      {types.map((t, i) => {
        const list = items(t),
          hide = fold.includes(t.id) && !editing,
          tn = t.cols[0] || '新类型';
        const pasting = editing && t.id === dest && !!(pasteFor || x.pasting);
        return (
          <div
            className="resource-type"
            data-edit={editing}
            data-resource="type"
            id={'book-' + t.id}
            key={t.id}
          >
            <div className="resource-title">
              {editing ? (
                <>
                  <SortHandle row={t} name={tn + '类型'} list={types} onMove={reorder} />
                  <input
                    value={t.cols[0]}
                    aria-label={'类型' + (i + 1) + '名称'}
                    id={'input-' + t.id}
                    maxLength={60}
                    onChange={(e) => patch(t, [e.target.value, ''])}
                    placeholder="类型名称，如讲义、模考等"
                  />
                </>
              ) : (
                <button
                  type="button"
                  className="rt-open"
                  aria-expanded={!hide}
                  onClick={() => setFold(hide ? fold.filter((k) => k !== t.id) : [...fold, t.id])}
                >
                  <span>›</span>
                  {tn}
                </button>
              )}
              <small>{list.length} 份</small>
              {editing && (
                <div className="type-tools">
                  {!list.length &&
                    !pasting &&
                    action('移除类型', () => del(t), {
                      className: 'pc-text remove',
                    })}
                  {action('批量粘贴', () => beginPaste(t), {
                    'aria-expanded': pasting,
                    disabled: !!pasteFor && t.id !== dest && !!x.pasting,
                  })}
                  {action('＋ 添加一行', () => add(t), {
                    'aria-label': tn + '添加一行',
                  })}
                </div>
              )}
            </div>
            <Fold open={!hide}>
              {list.map((r, j) => (
                <div
                  key={r.id}
                  className="resource-entry record"
                  data-resource="row"
                  tabIndex={-1}
                  id={'book-' + r.id}
                >
                  {editing && (
                    <SortHandle
                      row={r}
                      name={r.cols[0] || '第' + (j + 1) + '行'}
                      list={list}
                      onMove={reorder}
                    />
                  )}
                  <i>{String(j + 1).padStart(2, '0')}</i>
                  {!editing ? (
                    <strong>{r.cols[0]}</strong>
                  ) : (
                    <>
                      <input
                        value={r.cols[0]}
                        aria-label={tn + '资料' + (j + 1) + '名称'}
                        id={'input-' + r.id}
                        placeholder="资料名称"
                        onChange={(e) => patch(r, [e.target.value, t.id])}
                      />
                      {types.length > 1 && (
                        <select
                          aria-label={tn + '资料' + (j + 1) + '移至类型'}
                          value=""
                          onChange={(e) => patch(r, [r.cols[0], e.target.value])}
                        >
                          <option value="" disabled>
                            移至其他类型
                          </option>
                          {types
                            .filter((q) => q.id !== t.id)
                            .map((q) => (
                              <option value={q.id} key={q.id}>
                                {q.cols[0] || '新类型'}
                              </option>
                            ))}
                        </select>
                      )}
                      {action('移除', () => del(r), {
                        className: 'pc-text remove',
                        'aria-label': '移除' + r.cols[0],
                      })}
                    </>
                  )}
                </div>
              ))}
            </Fold>
            {editing && (
              <>
                <Fold open={pasting}>
                  <div className="paste-rows">
                    <textarea
                      aria-label="批量资料"
                      id={'paste-' + t.id}
                      rows={3}
                      value={pasting ? x.pasting : ''}
                      placeholder={
                        tn.includes('讲义')
                          ? '第一讲  函数与图像\n第二讲  数列与证明'
                          : '第一套真题模考\n第二套原创模考'
                      }
                      onChange={(e) => x.paste(e.target.value)}
                    />
                    <div>
                      <small>每行一份，空行会跳过</small>
                      {action('取消粘贴', cancelPaste)}
                      {action(
                        '追加 ' + bulk.length + ' 份',
                        () => {
                          add(t, bulk);
                          cancelPaste();
                        },
                        {
                          disabled: !bulk.length,
                          className: 'pc-btn pc-primary',
                        },
                      )}
                    </div>
                  </div>
                </Fold>
                <Fold open={!pasting}>
                  <div className="resource-foot">
                    {action('＋ 添加一行', () => add(t), {
                      'aria-label': '在' + tn + '末尾添加一行',
                    })}
                  </div>
                </Fold>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

import { Grip } from '../../components/Grip';
