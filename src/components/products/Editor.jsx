import { Drop, Strip, AddRun, JoinPanel, RunInfo } from './BatchUI';
import {
  appendRun,
  numberSuffix,
  runCode,
  effective,
  edited,
  section,
  replaceSection,
  allUnits,
  materials,
} from './batch';
import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { Guide } from './Guide';
import { businessDateTime } from '../../scripts/business-date';
import { validateBody } from './validate';
import { Dialog, Conflict, YearField } from './Dialog';
import { showReceipt } from '../../scripts/business-write';
import {
  fields,
  defaultDetails,
  productName,
  seriesNames,
  options,
  productStates,
  stemFor,
  normalizeCode,
  fullCode,
  formatRevision as ver,
} from '../../data/products';
import { groups, keys, emptyBody, clone, eq, flatten } from './model';
import { Content, missing } from './Details';
function display(k, d, y, catalog) {
  if (k === 'owners')
    return (
      d.owners.map((id) => catalog.admins.find((a) => a.id === id)?.name ?? '原负责人').join('、') || '—'
    );
  if (k === 'manual') return d.manual ? '手动' : '自动';
  if (k === 'stem') return d.stem + '-' + y;
  return d[k] || '—';
}

function snapshot(p) {
  return p.history[0].value;
}
const goClose = () =>
  document.getElementById('product-pane').dispatchEvent(new Event('cancel', { cancelable: true }));

function Compare({ a, b, admins, people }) {
  let prev = flatten(a, admins, people),
    next = flatten(b, admins, people);
  let rows = Array.from(new Set([...Object.keys(prev), ...Object.keys(next)])).filter(
    (k) => (prev[k] || '') !== (next[k] || ''),
  );
  return (
    <div className="diff">
      <div>
        <b>变更项 · {rows.length}</b>
        <b>当前版本</b>
        <b>选中内容</b>
      </div>
      {rows.map((k) => (
        <div key={k}>
          <strong>{k}</strong>
          <span>{prev[k] || '—'}</span>
          <span>{next[k] || '—'}</span>
        </div>
      ))}
      {!rows.length && <p>与当前版本一致</p>}
    </div>
  );
}
function Archive({ base, dirty, restore, clear, onClose, catalog }) {
  const [sel, select] = useState(base.draft ? -1 : base.history.length > 1 ? 1 : 0);
  const chosen = sel < 0 ? base.draft || snapshot(base) : base.history[sel].value;
  const [error, setErr] = useState('');
  const ask = async () => {
    if (
      await window.businessConfirm(
        '所选版本的完整内容会替换当前草稿。点击「更新版本」前，生效内容保持不变。',
        {
          title: '恢复为草稿',
          cancelLabel: '取消',
          confirmLabel: '恢复为草稿',
        },
      )
    )
      try {
        await restore(base.history[sel].version);
        onClose();
      } catch (e) {
        setErr(e.message);
      }
  };
  const remove = async () => {
    if (
      await window.businessConfirm('仅清除此产品的草稿，已生效版本和历史记录保持不变。', {
        title: '放弃草稿',
        confirmLabel: '放弃草稿',
        cancelLabel: '取消',
      })
    )
      try {
        await clear();
        onClose();
      } catch (e) {
        setErr(e.message);
      }
  };
  return (
    <Dialog
      secondary
      width={1040}
      title="版本记录"
      subtitle={productName(base.details) + ' · ' + fullCode(base)}
      onClose={onClose}
      footer={
        error ||
        (dirty
          ? '先保存或取消正在编辑的内容，再操作历史记录。'
          : '历史版本只读。恢复后先生成草稿，核对后再更新版本。')
      }
      actions={
        sel < 0 ? (
          <button type="button" className="pc-btn" disabled={dirty} onClick={remove}>
            放弃草稿
          </button>
        ) : sel > 0 ? (
          <button
            type="button"
            className="pc-btn pc-primary"
            disabled={dirty || eq(chosen, snapshot(base))}
            onClick={ask}
          >
            恢复为草稿
          </button>
        ) : null
      }
    >
      <div className="ledger">
        <nav>
          {base.draft && (
            <button type="button" aria-pressed={sel < 0} onClick={() => select(-1)}>
              待更新草稿<small>尚未生效</small>
            </button>
          )}
          {base.history.map((item, i) => (
            <button type="button" aria-pressed={sel === i} key={item.version} onClick={() => select(i)}>
              {ver(item.version)}
              {i === 0 ? ' · 当前' : ''}
              <small>{businessDateTime(item.at)}</small>
              <small>{item.by}</small>
            </button>
          ))}
        </nav>
        <div className="snapshot">
          <h3>
            {sel < 0
              ? '草稿与当前版本对照'
              : ver(base.history[sel].version) + ' · ' + base.history[sel].summary}
          </h3>
          {sel !== 0 && (
            <Compare a={snapshot(base)} b={chosen} admins={catalog.admins} people={base.people} />
          )}
          <details open={sel === 0}>
            <summary>查看完整内容</summary>
            {Object.entries(flatten(chosen, catalog.admins, base.people)).map(([k, v]) =>
              v !== '' ? (
                <p key={k}>
                  <strong>{k}</strong>
                  <span>{String(v)}</span>
                </p>
              ) : null,
            )}
          </details>
        </div>
      </div>
    </Dialog>
  );
}

function Gaps({ body, go, onClose }) {
  const rows = missing(body);
  return (
    <Dialog
      secondary
      width={870}
      title="待补资料"
      subtitle="2027 STEP 一对一 · 按当前填写情况整理"
      onClose={onClose}
      footer="可以先留空。补好对应字段并存入草稿即可，清单会自动更新。"
    >
      <div className="gaps">
        {rows.length === 0 ? (
          <p>当前清单已填完。</p>
        ) : (
          rows.map(([g, k, t, desc]) => (
            <button
              type="button"
              key={k}
              onClick={async () => {
                await onClose();
                go(g, k);
              }}
            >
              <span>{groups[g]}</span>
              <div>
                <strong>{t}</strong>
                <p>{desc}</p>
              </div>
              <b>去填写 ↗</b>
            </button>
          ))
        )}
      </div>
    </Dialog>
  );
}

export function Editor(props) {
  const [loaded, set] = useState(null),
    [message, error] = useState(''),
    [attempt, retry] = useState(0);
  const id = props.initial?.id;
  useEffect(() => {
    if (!id) return;
    const c = new AbortController();
    fetch('/api/products?document=1&id=' + id, {
      signal: c.signal,
      cache: 'no-store',
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.message);
        if (!c.signal.aborted) set(d);
      })
      .catch(() => {
        if (!c.signal.aborted) error('产品读取失败，请重试。');
      });
    return () => c.abort();
  }, [id, attempt]);
  if (id && !loaded)
    return (
      <Dialog
        title={productName(props.initial.details)}
        subtitle={[fullCode(props.initial), ver(props.initial.revision), props.initial.details.status].join(
          '  ·  ',
        )}
        width={1440}
        focusView={
          props.catalog.rules.some((r) => r.id === props.initial.details.ruleId && r.hasClasses) ? (
            <div className="run-bar" aria-hidden="true">
              <span className="loading-runs" />
            </div>
          ) : (
            <></>
          )
        }
        onClose={props.onClose}
        actions={<Drop variant="tools-menu" label="更多" disabled />}
        disabled
        submit="更新版本"
      >
        <div className="pc-document mother pc-loading" aria-busy={!message}>
          <aside aria-hidden="true">
            <Drop label="切换阅读视角" caption="产品母文档" variant="reader-menu" disabled />
            {keys.map((k) => (
              <button key={k} type="button" className="rail-btn" disabled>
                {groups[k]}
              </button>
            ))}
          </aside>
          <section className="reading">
            <p role="status">{message || '正在读取产品档案…'}</p>
            {message && (
              <button
                className="pc-btn"
                type="button"
                onClick={() => {
                  error('');
                  retry(attempt + 1);
                }}
              >
                重试
              </button>
            )}
          </section>
        </div>
      </Dialog>
    );
  return <DocumentEditor {...props} initial={loaded} />;
}
function DocumentEditor({ catalog, initial, year, onClose, onSaved, view }) {
  const saving = useRef(false);
  const [busy, working] = useState(false);

  const [base, selectBase] = useState(initial);
  const choices = options(catalog.rules, 'format'),
    subjects = options(catalog.rules, 'series');
  const [start] = useState(() => ({
    info: defaultDetails(
      subjects[0],
      choices.find(
        (r) => !catalog.products.some((p) => p.year === year && p.details.stem === stemFor(subjects[0], r)),
      ) || choices[0],
    ),
    ...emptyBody(),
  }));
  const live = base ? snapshot(base) : start;
  const saved = base?.draft || live;
  const [work, write] = useState(() => clone(saved));
  const [tab, switchTab] = useState(0),
    [cur, jump] = useState('info'),
    [editingList, edits] = useState(initial ? [] : ['info']);
  const [panel, dialog] = useState(''),
    [notice, notify] = useState(''),
    [error, warn] = useState('');
  const [review, reviewing] = useState(false),
    [showLive, readOnly] = useState(false);
  const stemInput = useRef(null),
    yearBox = useRef(null),
    rail = useRef(null);
  const [target, setYear] = useState(year);
  const [yearMode, setYearMode] = useState(false);
  const [copyStem, setCopyStem] = useState('');
  const [clips, setClips] = useState({}),
    [pasteTargets, setPasteTargets] = useState({});
  const checkpoint = useRef({});
  const [chosen, pickRun] = useState('');
  const [joinRequest, requestJoin] = useState(null);
  const dirtyKeys = ['runs', ...keys].filter((k) => !eq(work[k], saved[k]));
  const copying = !!base && yearMode;
  const dirty =
    Object.values(clips).some((v) => v.trim()) || !!dirtyKeys.length || copying || (!base && year !== target);
  const d = copying ? { ...live.info, stem: copyStem, status: '草稿' } : showLive ? live.info : work.info;
  const doc = showLive || copying ? live : work;
  const active = doc.runs.find((r) => r.id === chosen) || doc.runs[0];
  const run = active?.id || '';
  const body = effective(doc, run);
  const pasting = clips.all || '',
    paste = (v) => setClips({ all: v });
  const rule = choices.find((r) => r.id === d.ruleId) || choices.find((r) => r.name === d.format);
  const grouped = !!rule?.hasClasses;
  const planned = grouped ? (active || d).planned || '' : '';
  const previewCode = d.stem + numberSuffix(active, target, planned);
  const setPlanned = (value) => {
    reset();
    if (!run) return update({ planned: value });
    write((prev) => ({
      ...prev,
      runs: prev.runs.map((r) => (r.id === run ? { ...r, planned: value } : r)),
    }));
  };
  const blockKeys = !base || copying ? ['info'] : active ? ['info', 'runs', ...keys.slice(1)] : keys;
  const namesForTab = (g) => (g === 'runs' ? '班别档案' : groups[g]);

  const readSection = (doc, g) => {
    if (g === 'info') return [doc.info, doc.runs.find((r) => r.id === run)?.planned || ''];
    if (g !== 'runs') return section(doc, g, run);
    const { start, end } = effective(doc, run).overview;
    const r = section(doc, g, run);
    return [r?.id, r?.name, r?.code, start, end];
  };
  const changedHere = (g) => !showLive && !eq(readSection(work, g), readSection(saved, g));
  const draftHere = (g) => !showLive && !eq(readSection(saved, g), readSection(live, g));
  function assignSection(dest, k, src) {
    const next = { ...dest, [k]: replaceSection(dest, k, src, run) };
    if (k === 'info' && run) {
      const planned = src.runs.find((r) => r.id === run)?.planned;
      next.runs = dest.runs.map((r) => {
        if (r.id !== run) return r;
        const copy = { ...r };
        if (planned === undefined) delete copy.planned;
        else copy.planned = planned;
        return copy;
      });
    }
    if (k === 'runs' && run) {
      next.runs = dest.runs.map((r) => {
        if (r.id !== run) return r;
        const { planned, ...rest } = src.runs.find((t) => t.id === run);
        return r.planned === undefined ? rest : { ...rest, planned: r.planned };
      });
      const { start, end } = effective(src, run).overview;
      next.overview = edited(dest, 'overview', run, { start, end });
    }
    return next;
  }
  const setRun = ({ name, code, start, end }) =>
    write((prev) => ({
      ...prev,
      runs: prev.runs.map((t) => (t.id === run ? { ...t, code: code ?? runCode(t), name } : t)),
      overview: edited(prev, 'overview', run, { start, end }),
    }));
  function selectRun(id, where = cur) {
    checkpoint.current = {};
    pickRun(id);
    reset();
    edits([]);
    requestAnimationFrame(() => nav(where, false));
  }
  async function addRun(r, from) {
    if (Object.values(clips).some((t) => t.trim())) throw Error('请先在课程概览中完成或取消批量粘贴。');
    const next = appendRun(work, r, from);
    tidy(next);
    valid(next);
    await stage(next);
    write(clone(next));
    setPasteTargets({});
    dismissPanel().then(() => {
      selectRun(r.id, 'runs');
      notify('已添加' + r.name + '，请核对开班数、起止时间和学费。');
    });
  }
  async function deleteRun() {
    if (dirty) return warn('请先保存草稿或取消当前修改，再移除班别。');
    const last = doc.runs.length === 1;
    const shared = doc.courses.links
      .filter((l) => l.ids.includes(run))
      .map((l) => body.courses.units.find((u) => u.id === l.members[run])?.cols[0] || '未命名子课程');
    const message = last
      ? '保留「' + active.name + '」的课程、开班数和价格，移除班别名称和代码。'
      : '将移除「' +
        active.name +
        '」的计划、课程和报价。' +
        (shared.length
          ? '涉及合班课程：' + shared.join('、') + '。只剩一个班别的课程将独立授课，保留合班时长。'
          : '') +
        '其他班别及共用资料保留。';
    if (
      !(await window.businessConfirm(message + '\n' + previewCode + '\n本次仅修改草稿，更新版本后生效。', {
        title: last ? '取消班别划分' : '删除当前班别',
        confirmLabel: last ? '取消划分' : '确认删除',
        cancelLabel: '返回',
      }))
    )
      return;
    try {
      const p = await send(
        { kind: 'removeRun', run },
        last ? '已取消班别划分 · 草稿已保存' : '已删除当前班别 · 草稿已保存',
      );
      const next = p.draft || snapshot(p);
      write(clone(next));
      setPasteTargets({});
      selectRun(next.runs[0]?.id || '', 'info');
      showReceipt('草稿已保存');
    } catch (e) {
      warn(e.message);
    }
  }
  function setJoin(data) {
    requestJoin(data);
    dialog('join');
  }
  function applyJoin(courses) {
    write((prev) => ({ ...prev, courses }));
    dismissPanel().then(() => {
      edits((e) => [...new Set([...e, 'courses'])]);
      nav('courses', false);
    });
  }

  const editing = editingList.includes('info') && !showLive;
  const conflict = catalog.products.find(
    (p) => p.id !== base?.id && p.year === target && p.details.stem === normalizeCode(d.stem),
  );
  const series = subjects.find((r) => r.name === d.series);
  const automaticStem = stemFor(series, rule);
  const canRestore = d.manual || d.stem !== automaticStem || d.format !== rule.name;
  const resolved = !copying && base?.source && !run ? base.source : null;
  const pending = !!base?.draft;
  const [at, setAt] = useState('');
  const goal = useRef('');
  const gaps = resolved ? missing(body) : [];
  const anchor = () => rail.current?.parentElement?.parentElement;
  const reset = () => {
    warn('');
    notify('');
  };
  function nav(g, smooth = true) {
    const pane = anchor(),
      section = document.getElementById('block-' + g);
    if (!pane || !section) return;
    const delta = section.getBoundingClientRect().top - pane.getBoundingClientRect().top;
    goal.current = g;
    pane.scrollTo({
      top: pane.scrollTop + delta - 1,
      behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant',
    });
    jump(g);
  }
  useLayoutEffect(() => {
    const pane = anchor();
    if (!pane) return;
    function onscroll() {
      let active = 'info';
      for (const g of blockKeys)
        if (
          document.getElementById('block-' + g)?.getBoundingClientRect().top <=
          pane.getBoundingClientRect().top + 55
        )
          active = g;
      if (
        pane.scrollTop > 10 &&
        pane.scrollHeight - pane.scrollTop <= pane.clientHeight + 3 &&
        pane.scrollHeight > pane.clientHeight + 90
      )
        active =
          goal.current &&
          document.getElementById('block-' + goal.current)?.getBoundingClientRect().top >=
            pane.getBoundingClientRect().top - 10
            ? goal.current
            : 'usage';
      jump(active);
    }
    pane.addEventListener('scroll', onscroll);
    return () => pane.removeEventListener('scroll', onscroll);
  }, [tab, showLive, run]);
  useEffect(() => {
    if (!dirty) return;
    function leave(e) {
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [dirty]);
  useEffect(() => {
    const hotkey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return;
      if (document.querySelector('#product-secondary[open], [data-business-confirm][open]')) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat && !saving.current) save();
    };
    window.addEventListener('keydown', hotkey, true);
    return () => window.removeEventListener('keydown', hotkey, true);
  });
  function maintain(g) {
    const section = document.getElementById('block-' + g),
      pane = anchor();
    if (!section || !pane) return;
    const delta = section.getBoundingClientRect().top - pane.getBoundingClientRect().top;
    requestAnimationFrame(() => {
      if (!section.isConnected) return;
      const newDelta = section.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      pane.scrollTop += newDelta - Math.min(0, Math.max(-section.offsetHeight + 120, delta));
      section.querySelector('.pc-section-head button')?.focus({ preventScroll: true });
    });
  }
  function update(change) {
    changeGroup('info', change);
  }
  function changeGroup(k, change) {
    write((prev) => ({ ...prev, [k]: edited(prev, k, run, change) }));
    reset();
  }
  function choose(subject, format) {
    if (run && !format.hasClasses) return warn('请先在班别档案中取消班别划分，再更换为不分班的班型。');
    update({
      ...(!format.hasClasses && d.planned ? { planned: '' } : {}),
      ruleId: format.id,
      series: subject.name,
      format: format.name,
      stem: d.manual ? d.stem : stemFor(subject, format),
    });
  }
  function cancel(g) {
    if (!base && g === 'info') {
      goClose();
      return;
    }
    if (g === 'overview') {
      paste('');
      setPasteTargets({});
    }
    const initial = checkpoint.current[g] || saved;
    write((prev) => assignSection(prev, g, initial));
    delete checkpoint.current[g];
    if (g === 'info') {
      setYearMode(false);
      setYear(base?.year || year);
    }
    maintain(g);
    edits(editingList.filter((k) => k !== g));
    reset();
  }

  async function send(action, msg) {
    if (saving.current) throw Error('正在保存，请稍候。');
    saving.current = true;
    working(true);
    try {
      const request =
        action.kind === 'create' || action.kind === 'copy'
          ? action
          : {
              ...action,
              id: base.id,
              revision: base.revision,
              token: base.token,
            };
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.message || '保存失败，请重新打开后核对。');
      const p = result.editor;
      selectBase(p);
      onSaved(result);
      warn('');
      notify(msg);
      return p;
    } catch (e) {
      if (e instanceof TypeError || e instanceof SyntaxError)
        throw Error('未收到保存结果，输入已保留。请检查网络后核对。');
      throw e;
    } finally {
      working(false);
      saving.current = false;
    }
  }
  function stage(next) {
    return send(
      { kind: 'draft', document: next },
      eq(next, live) ? '与当前版一致，已清除草稿' : '草稿已保存 · 当前版本未变',
    );
  }
  async function apply(target) {
    const p = await send(
      target ? { kind: 'restore', target } : { kind: 'discard' },
      target ? '旧版本已恢复为草稿' : '已放弃草稿',
    );
    checkpoint.current = {};
    edits([]);
    write(clone(p.draft || snapshot(p)));
    pickRun('');
    readOnly(false);
    reviewing(false);
  }
  function tidy(next) {
    const books = new Set(next.overview.handouts.filter((r) => !r.isGroup).map((r) => r.id));
    for (const r of next.runs.length ? next.runs : [null]) {
      const study = r ? next.study.byRun[r.id] : next.study;
      const courses = r ? next.courses.byRun[r.id] : next.courses;
      const stages = new Set(study.stages.map((s) => s.id));
      for (const s of study.stages) if (s.books) s.books = s.books.filter((k) => books.has(k));
      for (const u of courses.units) if (u.stageId && !stages.has(u.stageId)) u.stageId = '';
    }
  }
  function valid(next) {
    const info = next.info;
    if (!info.stem || !/^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(info.stem))
      throw Error('产品编号请使用大写字母、数字和连字符。');
    if (catalog.products.some((p) => p.id !== base?.id && p.year === target && p.details.stem === info.stem))
      throw Error('编号已存在，请更换。');
    if (!Number.isInteger(target) || target < 1000 || target > 9999) throw Error('请填写四位年度。');
    validateBody(next);
  }
  async function save(which = ['runs', ...keys]) {
    if (tab || showLive || panel || saving.current) return;
    try {
      if (which.includes('overview') && Object.values(clips).some((v) => v.trim()))
        throw Error('请先点击「追加」确认粘贴的资料，或清空粘贴框。');
      const next = clone(which.length === 1 ? assignSection(saved, which[0], work) : work);
      if (which.includes('study') || which.includes('courses') || which.includes('price')) {
        const known = new Set(allUnits(next).map((u) => u.id));
        for (const k of Object.keys(next.price.special || {}))
          if (!known.has(k)) {
            if (
              which.includes('price') &&
              !which.includes('courses') &&
              allUnits(work).some((r) => r.id === k)
            )
              throw Error('请用 Ctrl + S 一起保存新子课程和定价。');
            delete next.price.special[k];
          }
      }
      for (const id of next.runs.length ? next.runs.map((r) => r.id) : ['']) {
        const v = effective(next, id);
        const available = effective(work, id);
        if (
          v.courses.units.some(
            (u) =>
              u.stageId &&
              !v.study.stages.some((s) => s.id === u.stageId) &&
              available.study.stages.some((s) => s.id === u.stageId),
          )
        )
          throw Error('请用 Ctrl + S 一起保存新阶段和子课程。');
        for (const stage of v.study.stages)
          if (
            stage.books?.some(
              (k) =>
                !v.overview.handouts.some((h) => h.id === k) &&
                available.overview.handouts.some((h) => h.id === k),
            )
          )
            throw Error('课件资料尚未保存，请用 Ctrl + S 一起保存。');
      }
      tidy(next);
      if (copying && target === base.year) throw Error('请选择其他年度。');
      valid(copying ? { ...live, info: d } : next);
      if (base && !copying && which.includes('info')) {
        const reduced = (next.runs.length ? next.runs : [next.info]).filter((r) => {
          const old = r.id ? saved.runs.find((t) => t.id === r.id) : saved.info;
          return +old?.planned > 1 && +(r.planned || 0) < +old.planned;
        });
        if (
          reduced.length &&
          !(await window.businessConfirm(
            reduced
              .map((r) => {
                const old = r.id ? saved.runs.find((t) => t.id === r.id) : saved.info;
                return (
                  (r.name || productName(next.info)) +
                  '：' +
                  old.planned +
                  ' 个班 → ' +
                  (r.planned ? r.planned + ' 个班' : '待补') +
                  '，新编号为 ' +
                  next.info.stem +
                  numberSuffix(r.id ? r : null, target, r.planned)
                );
              })
              .join('\n') + '。减少开班数不会删除课程内容。',
            {
              title: '确认减少开班数',
              confirmLabel: '保存草稿',
              cancelLabel: '返回修改',
            },
          ))
        )
          return;
      }
      if (copying || !base) {
        if (copying && dirtyKeys.length) throw Error('只复制生效版。请先取消本次档案修改，再单独更改年份。');
        if (!which.includes('info')) throw Error('请先保存产品档案。');
        if (dirtyKeys.some((k) => !which.includes(k)))
          throw Error('其他板块尚未保存，请用 Ctrl + S 一起保存。');

        const p = await send(
          copying
            ? {
                kind: 'copy',
                year: target,
                items: [{ id: base.id, revision: base.revision, stem: copyStem }],
              }
            : { kind: 'create', year: target, info: next.info },
          copying ? '已保留上年度日期和开班计划，请核对。' : '已建立独立档案 · V1.0',
        );
        checkpoint.current = {};
        write(clone(snapshot(p)));
        pickRun('');
        setYear(p.year);
        setYearMode(false);
        edits([]);
        return;
      }
      if (!eq(saved, next)) {
        await stage(next);
        showReceipt('已保存草稿');
      } else {
        warn('');
        notify('没有新的修改');
      }
      if (which.some((k) => ['overview', 'study', 'courses'].includes(k)))
        write((prev) => {
          const clean = clone(prev);
          tidy(clean);
          return clean;
        });
      if (which.includes('courses') && !which.includes('price') && eq(work.price, saved.price))
        write((prev) => ({ ...prev, price: next.price }));
      if (which.includes('info')) setYearMode(false);
      if (which.includes('overview')) setPasteTargets({});
      for (const k of which) delete checkpoint.current[k];
      maintain(which.length === 1 ? which[0] : cur);
      edits(editingList.filter((k) => !which.includes(k)));
    } catch (e) {
      warn(e.message);
    }
  }

  async function publish() {
    if (!base || dirty || !pending || tab || showLive || panel || saving.current) return;
    try {
      const p = await send({ kind: 'publish' }, '已更新至 ' + ver(base.revision + 1));
      write(clone(snapshot(p)));
      checkpoint.current = {};
      edits([]);
      showReceipt('已更新至 ' + ver(p.revision));
    } catch (e) {
      warn(e.message);
    }
  }
  async function dismissPanel() {
    const el = document.getElementById('product-secondary');
    if (el?.open) await (await import('../../scripts/business-dialog')).closeBusinessDialog(el);
    dialog('');
  }
  const disabled = busy || !!tab || !!panel || showLive || dirty || !pending;
  const isEdit = (g) => editingList.includes(g) && !showLive;
  const openEdit = (g) => {
    checkpoint.current[g] = saved;
    reset();
    edits([...new Set([...editingList, g])]);
    requestAnimationFrame(() => {
      const item = document.getElementById('block-' + g);
      if (
        !item ||
        (item.contains(document.activeElement) && document.activeElement.matches('input,select,textarea'))
      )
        return;
      if (
        item.getBoundingClientRect().top < anchor().getBoundingClientRect().top ||
        item.getBoundingClientRect().top > anchor().getBoundingClientRect().bottom - 250
      )
        nav(g, false);
      item
        .querySelector('select:not([disabled]),input:not([disabled]),textarea')
        ?.focus({ preventScroll: true });
    });
  };
  function fill(g, k) {
    setAt(k);
    reset();
    edits((e) => [...new Set([...e, g])]);
    setTimeout(() => {
      nav(g, false);
      const el = document.getElementById('note-' + k) || document.getElementById('block-' + g);
      el.scrollIntoView({ behavior: 'instant', block: 'center' });
      (
        el.querySelector('input:not([disabled]):not([type=radio]),textarea,select') ||
        el.querySelector('input:checked') ||
        el.querySelector('button')
      )?.focus({ preventScroll: true });
    }, 100);
  }
  const summaryCode = d.stem + numberSuffix(active, target);
  const subbar =
    base && !tab && !copying && (grouped || active) ? (
      <Strip
        doc={doc}
        current={run}
        pick={selectRun}
        create={() => dialog('add')}
        locked={showLive || !grouped}
      />
    ) : null;
  const subtitle = [
    copying ? d.stem + '-' + target : summaryCode,
    copying ? '副本 V1.0' : base ? ver(base.revision) : '新产品',
    d.status,
  ].join('  ·  ');
  const hint = dirty
    ? '请先保存草稿，再更新版本'
    : !pending
      ? '没有待更新的草稿'
      : '将已保存的草稿更新为 ' + ver(base.revision + 1);
  const views = ['产品母文档', '前端阅读版', '销售阅读版'];
  const reader = (
    <Drop variant="reader-menu" label="切换阅读视角" caption={views[tab]}>
      {views.map((t, i) => (
        <button
          key={t}
          type="button"
          aria-pressed={tab === i}
          onClick={() => {
            if (tab === i) return;
            switchTab(i);
            requestAnimationFrame(() => {
              if (!i) nav(cur, false);
              else if (anchor()) anchor().scrollTop = 0;
            });
          }}
        >
          {t}
        </button>
      ))}
    </Drop>
  );
  const msg = busy
    ? '正在保存…'
    : error ||
      (dirty
        ? '有未保存的编辑 · Ctrl + S 保存全部草稿'
        : notice ||
          (pending
            ? '草稿已保存 · 点击「更新版本」后生效'
            : base
              ? '当前版本 ' + ver(base.revision) + ' · 已生效'
              : '先建立档案，再编辑产品正文'));
  return (
    <>
      <Dialog
        {...{ onSaved, onClose, busy }}
        title={productName(d)}
        subtitle={subtitle}
        width={1440}
        focusView={subbar || <></>}
        dirty={dirty}
        stay
        saveDraft={() => save()}
        publish={publish}
        updateHint={hint}
        submit="更新版本"
        disabled={disabled}
        actions={
          <Drop label="更多" variant="tools-menu">
            <button type="button" onClick={() => dialog('help')}>
              填写说明
            </button>
            {base && (
              <button type="button" onClick={() => dialog('history')}>
                版本记录
              </button>
            )}
            {base && (
              <button
                type="button"
                disabled={dirty || !!tab || showLive}
                onClick={async () => {
                  if (
                    pending &&
                    !(await window.businessConfirm(
                      '将复制已生效的 ' + ver(base.revision) + '，未更新的草稿仍留在本年度。',
                      {
                        title: '复制到其他年份',
                        confirmLabel: '继续',
                        cancelLabel: '取消',
                      },
                    ))
                  )
                    return;
                  readOnly(false);
                  edits(['info']);
                  setCopyStem(live.info.stem);
                  setYearMode(true);
                  setYear(base.year + 1);
                  reset();
                  requestAnimationFrame(() => {
                    nav('info', false);
                    yearBox.current?.querySelector('input')?.select();
                  });
                }}
              >
                复制到其他年份
              </button>
            )}
            <button type="button" disabled>
              JSON 导入（暂时不可用）
            </button>
          </Drop>
        }
        footer={
          <span className="local-status" data-error={!!error}>
            {error ||
              (copying
                ? '另存当前生效版，原年度和草稿保留。'
                : tab
                  ? '阅读版留待后续讨论'
                  : showLive
                    ? '正在查看生效版 · 只读'
                    : msg)}
          </span>
        }
      >
        <div className="pc-document mother">
          <aside ref={rail}>
            {reader}
            {!tab && (
              <>
                {blockKeys.map((g) => (
                  <button
                    type="button"
                    className="rail-btn"
                    key={g}
                    aria-current={cur === g ? 'true' : undefined}
                    onClick={() => nav(g)}
                  >
                    {namesForTab(g)}
                    {changedHere(g) ? <i /> : draftHere(g) ? <i className="saved-dot" /> : null}
                  </button>
                ))}
                {(pending || (resolved && !showLive && !grouped)) && (
                  <div className="side-meta">
                    {pending && (
                      <button
                        type="button"
                        className="side-switch"
                        disabled={dirty}
                        onClick={() => {
                          readOnly(!showLive);
                          reset();
                          requestAnimationFrame(() => nav('info', false));
                        }}
                      >
                        {showLive ? '回到草稿' : '查看生效版'}
                      </button>
                    )}
                    {resolved && !showLive && !grouped && (
                      <>
                        <button
                          type="button"
                          className="side-switch extra-btn"
                          onClick={() => dialog('gaps')}
                        >
                          待补资料 · {gaps.length}
                        </button>
                        <label className="origin-switch">
                          <input
                            type="checkbox"
                            checked={review}
                            onChange={(e) => reviewing(e.target.checked)}
                          />
                          显示资料来源
                        </label>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </aside>
          {!tab ? (
            <section className="reading">
              {blockKeys.map((g) => (
                <article key={g} id={'block-' + g}>
                  <div className="pc-section-head">
                    <h3>
                      {namesForTab(g)}
                      {g === 'info' && run && <small className="scope-note">{active.name}</small>}
                      {g !== 'info' && changedHere(g) && <small className="origin changed">未保存</small>}
                    </h3>
                    {!showLive && !copying && g === 'runs' && (
                      <button type="button" className="pc-text run-danger" onClick={deleteRun}>
                        {doc.runs.length === 1 ? '取消班别划分' : '删除当前班别'}
                      </button>
                    )}
                    {!showLive &&
                      (isEdit(g) || changedHere(g) ? (
                        <>
                          {!isEdit(g) && (
                            <button type="button" className="pc-text" onClick={() => openEdit(g)}>
                              继续编辑
                            </button>
                          )}
                          <button className="pc-btn" type="button" onClick={() => cancel(g)}>
                            取消
                          </button>
                          <button
                            className="pc-btn pc-primary"
                            type="button"
                            onClick={() => save([g])}
                            disabled={!changedHere(g) && !copying && !!base}
                          >
                            {copying && g === 'info'
                              ? '确认另存'
                              : !base && g === 'info'
                                ? '建立档案'
                                : '保存草稿'}
                          </button>
                        </>
                      ) : (
                        <button type="button" className="pc-text" onClick={() => openEdit(g)}>
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 16 16"
                            width="14"
                            height="14"
                            fill="none"
                            stroke="currentColor"
                            strokeLinejoin="round"
                          >
                            <path d="m2 14 1-4L12 1l3 3-9 9zM10 3l3 3M2 14l4-1" />
                          </svg>
                          {g === 'courses' && !body.courses.units.length ? '设置子课程' : '编辑'}
                        </button>
                      ))}
                  </div>
                  {g === 'runs' ? (
                    <RunInfo
                      r={{
                        ...active,
                        start: body.overview.start,
                        end: body.overview.end,
                      }}
                      edit={isEdit('runs')}
                      change={setRun}
                    />
                  ) : g === 'info' ? (
                    <>
                      {copying ? (
                        <>
                          <p className="pc-note">
                            复制 {base.year} 年生效版 {ver(base.revision)}
                            ，保留全部班别、计划开班数、原日期和合班安排。请在新年度核对。
                          </p>
                          <div className="pc-fields">
                            <div ref={yearBox}>
                              <YearField
                                value={target}
                                onChange={(y) => {
                                  reset();
                                  setYear(y);
                                }}
                              />
                            </div>
                            <div className="pc-number">
                              <label htmlFor="pc-stem">副本编号</label>
                              <div className="pc-code-input">
                                <input
                                  id="pc-stem"
                                  value={copyStem}
                                  maxLength={80}
                                  required
                                  onChange={(e) => {
                                    reset();
                                    setCopyStem(e.target.value.toUpperCase());
                                  }}
                                />
                                <span>-{target || '年份'}</span>
                              </div>
                              <Conflict p={conflict} view={view} />
                            </div>
                          </div>
                        </>
                      ) : !editing ? (
                        <div className="pc-facts">
                          {[
                            'subject',
                            'series',
                            'format',
                            ...(grouped ? ['planned'] : []),
                            'stem',
                            'alias',
                            'status',
                            'owners',
                          ]
                            .filter((k) => k !== 'alias' || d.alias.trim())
                            .map((k) => (
                              <div key={k} data-field={k}>
                                <span>{fields[k]}</span>
                                <strong>
                                  {k === 'subject'
                                    ? '数学'
                                    : k === 'planned'
                                      ? planned
                                        ? planned + ' 个班'
                                        : '待补'
                                      : k === 'stem'
                                        ? previewCode
                                        : display(k, d, target, catalog)}
                                </strong>
                              </div>
                            ))}
                        </div>
                      ) : (
                        <div className="pc-fields pc-identity" data-classes={grouped}>
                          <label>
                            学科
                            <select disabled aria-label="学科">
                              <option>数学</option>
                            </select>
                          </label>
                          <label>
                            课程系列
                            <select
                              id="pc-series"
                              value={d.series}
                              onChange={(e) =>
                                choose(
                                  subjects.find((s) => s.name === e.target.value),
                                  rule,
                                )
                              }
                            >
                              {seriesNames.map((s) => (
                                <option key={s}>{s}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            班型
                            <select
                              value={rule.id}
                              onChange={(e) =>
                                choose(
                                  series,
                                  choices.find((r) => r.id === e.target.value),
                                )
                              }
                            >
                              {choices.map((r) => (
                                <option value={r.id} key={r.id}>
                                  {r.id === d.ruleId ? d.format : r.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          {grouped && (
                            <label className="plan-count">
                              计划开班数
                              <input
                                aria-label="计划开班数"
                                inputMode="numeric"
                                maxLength={3}
                                value={planned}
                                placeholder="待补"
                                onChange={(e) => setPlanned(e.target.value.trim())}
                              />
                            </label>
                          )}
                          <div
                            className="pc-number"
                            style={{
                              '--code-end': active ? runCode(active).length + 6 + 'ch' : '0ch',
                            }}
                          >
                            <label htmlFor="pc-stem">产品编号</label>
                            <div className="pc-code-input">
                              <input
                                ref={stemInput}
                                id="pc-stem"
                                value={d.stem}
                                required
                                maxLength={80}
                                onChange={(e) =>
                                  update({
                                    manual: true,
                                    stem: e.target.value.toUpperCase(),
                                  })
                                }
                              />
                              <span>{numberSuffix(active, target)}</span>
                            </div>
                            {+planned > 1 && <span className="plan-preview">{previewCode}</span>}
                            {canRestore && (
                              <button
                                type="button"
                                className="pc-text pc-restore-code"
                                onClick={() => {
                                  update({
                                    manual: false,
                                    ruleId: rule.id,
                                    format: rule.name,
                                    stem: automaticStem,
                                  });
                                  stemInput.current?.focus();
                                }}
                              >
                                恢复自动编号
                              </button>
                            )}
                            <Conflict p={conflict} view={view} />
                          </div>
                          <label className="pc-alias">
                            别名
                            <input
                              value={d.alias}
                              maxLength={150}
                              placeholder="其他叫法"
                              onChange={(e) => update({ alias: e.target.value })}
                            />
                          </label>
                          <label className="pc-status-field">
                            产品状态
                            <select value={d.status} onChange={(e) => update({ status: e.target.value })}>
                              {productStates.map((s) => (
                                <option key={s}>{s}</option>
                              ))}
                            </select>
                          </label>
                          {!base && (
                            <label className="pc-field-year">
                              所属年度
                              <select value={target} onChange={(e) => setYear(+e.target.value)}>
                                {catalog.years.map((y) => (
                                  <option key={y}>{y}</option>
                                ))}
                              </select>
                            </label>
                          )}
                          <div className="pc-responsible">
                            负责人 <small>可多选</small>
                            <div className="pc-owners">
                              {catalog.admins.map((a) => (
                                <label className="pc-check" key={a.id}>
                                  <input
                                    type="checkbox"
                                    checked={d.owners.includes(a.id)}
                                    onChange={(e) =>
                                      update({
                                        owners: e.target.checked
                                          ? [...d.owners, a.id].sort()
                                          : d.owners.filter((id) => id !== a.id),
                                      })
                                    }
                                  />
                                  {a.name}
                                </label>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <Content
                      key={run}
                      {...{
                        doc,
                        run,
                        books: materials(body.overview),
                        pasteFor: pasteTargets.all || '',
                        target: (v) => setPasteTargets({ all: v }),
                        join: setJoin,
                        g,
                        editing: isEdit(g),
                        people: base.people,
                        seed: resolved,
                        value: body[g],
                        set: (t) => changeGroup(g, t),
                        base: effective(live, run)[g],
                        stages: body.study.stages,
                        units: body.courses.units,
                        openEdit,
                        showLive,
                        review,
                        at,
                        nav,
                        pasting,
                        paste,
                      }}
                    />
                  )}
                </article>
              ))}
            </section>
          ) : (
            <div className="pc-empty">{views[tab]}内容待补充</div>
          )}
        </div>
      </Dialog>

      {panel === 'help' && <Guide rules={catalog.rules} secondary onClose={dismissPanel} />}
      {panel === 'add' && (
        <AddRun
          doc={doc}
          current={run}
          title={productName(d)}
          dirty={dirty}
          close={dismissPanel}
          create={addRun}
        />
      )}
      {panel === 'join' && (
        <JoinPanel doc={doc} request={joinRequest} close={dismissPanel} apply={applyJoin} />
      )}
      {panel === 'history' && (
        <Archive
          {...{
            base,
            dirty,
            restore: apply,
            clear: () => apply(),
            catalog,
            onClose: dismissPanel,
          }}
        />
      )}
      {panel === 'gaps' && <Gaps body={body} go={fill} onClose={dismissPanel} />}
    </>
  );
}
