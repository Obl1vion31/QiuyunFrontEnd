import { Badge, Gaps } from './Review';
import { documentNeeds } from './product-review.js';
import { CopyOptions, Exchange } from './Exchange';
import { exportProduct } from './product-json.js';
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
import { tally, pruneStages } from './composition.js';
import { publicationHoursIssue, validateBody } from './validate';
import { Dialog, Conflict } from './Dialog';
import { showReceipt } from '../../scripts/business-write';
import {
  fields,
  defaultDetails,
  productName,
  seriesNames,
  options,
  stemFor,
  normalizeCode,
  fullCode,
  formatRevision as ver,
} from '../../data/products';
import { groups, keys, emptyBody, clone, eq, flatten } from './model';
import { Content } from './Details';
import { CompositionSummary } from './Composition';
function display(k, d, y, catalog) {
  if (k === 'owners')
    return (
      d.owners.map((id) => catalog.admins.find((a) => a.id === id)?.name ?? '原负责人').join('、') || '待选'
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

function Compare({ a, b, admins }) {
  let prev = flatten(a, admins),
    next = flatten(b, admins);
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
          {sel !== 0 && <Compare a={snapshot(base)} b={chosen} admins={catalog.admins} />}
          <details open={sel === 0}>
            <summary>查看完整内容</summary>
            {Object.entries(flatten(chosen, catalog.admins)).map(([k, v]) =>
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
        subtitle={[fullCode(props.initial), ver(props.initial.revision), props.initial.visibility].join(
          '  ·  ',
        )}
        width={1440}
        focusView={
          <div className="run-bar" aria-hidden="true">
            <span className="loading-runs" />
          </div>
        }
        onClose={props.onClose}
        actions={
          <>
            <Drop variant="tools-menu" label="更多" disabled />
            <button className="pc-btn launch-product" disabled>
              {props.initial.visibility === '已上线' ? '下线产品' : '上线产品'}
            </button>
          </>
        }
        disabled
        showSaveAll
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
function DocumentEditor({ catalog, initial, year, onClose, onSaved, view, onCopy }) {
  const saving = useRef(false);
  const [busy, working] = useState(false);
  const [savingPart, savingAt] = useState('');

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
    rail = useRef(null);
  const [target, setYear] = useState(year);
  const [clips, setClips] = useState({}),
    [pasteTargets, setPasteTargets] = useState({});
  const checkpoint = useRef({});
  const [chosen, pickRun] = useState('');
  const [joinRequest, requestJoin] = useState(null);
  const dirtyKeys = ['runs', ...keys].filter((k) => !eq(work[k], saved[k]));

  const dirty =
    Object.values(clips).some((v) => v.trim()) || !!dirtyKeys.length || (!base && year !== target);
  const d = showLive ? live.info : work.info;
  const doc = showLive ? live : work;
  const active = doc.runs.find((r) => r.id === chosen) || doc.runs[0];
  const run = active?.id || '';
  const body = effective(doc, run);
  const table = tally(body, run);
  const totals = table.totals;
  const pasting = clips.all || '',
    paste = (v) => setClips({ all: v });
  const rule = choices.find((r) => r.id === d.ruleId) || choices.find((r) => r.name === d.format);

  const previewCode = d.stem + numberSuffix(active, target);
  const blockKeys = !base ? ['info'] : active ? ['info', 'runs', ...keys.slice(1)] : keys;
  const namesForTab = (g) => (g === 'runs' ? '班别档案' : groups[g]);

  const readSection = (doc, g) => section(doc, g, run);
  const draftHere = (g) => !showLive && !eq(readSection(saved, g), readSection(live, g));
  const changedHere = (g) => !showLive && !eq(readSection(work, g), readSection(saved, g));

  function assignSection(dest, k, src) {
    return { ...dest, [k]: replaceSection(dest, k, src, run) };
  }
  const setRun = ({ name, code }) =>
    write((prev) => ({
      ...prev,
      runs: prev.runs.map((t) => (t.id === run ? { ...t, code: code ?? runCode(t), name } : t)),
    }));
  function selectRun(id, where = cur) {
    checkpoint.current = {};
    setAt(null);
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
      notify('已添加' + r.name + '，请核对教学安排和学费。');
    });
  }
  async function deleteRun() {
    if (dirty) return warn('请先保存草稿或取消当前修改，再移除班别。');
    const last = doc.runs.length === 1;
    const shared = doc.courses.links
      .filter((l) => l.ids.includes(run))
      .map((l) => body.courses.units.find((u) => u.id === l.members[run])?.cols[0] || '未命名子课程');
    const message = last
      ? '保留「' + active.name + '」的课程和价格，移除班别名称和代码。'
      : '将移除「' +
        active.name +
        '」的课程和报价。' +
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
  const resolved = base?.source && !run ? base.source : null;
  const pending = !!base?.draft;
  const [at, setAt] = useState(null);
  const [studyBar, setStudyBar] = useState(null);
  const goal = useRef('');

  const rows = base ? documentNeeds(body, table) : [];
  const gaps = rows.filter((r) => !r.ask);
  const asks = rows.filter((r) => r.ask);
  const sections = blockKeys.map((g) => {
    const changed = changedHere(g);
    return {
      g,
      changed,
      status: changed ? '未保存' : draftHere(g) ? '草稿未生效' : '',
      needs: rows.filter((r) => r.g === g),
    };
  });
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
      top: pane.scrollTop + delta - (innerWidth <= 900 ? rail.current.offsetHeight : 0) - 1,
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
    update({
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
      setYear(base?.year || year);
    }
    maintain(g);
    edits(editingList.filter((k) => k !== g));
    reset();
  }

  async function send(action, msg, section) {
    if (saving.current) throw Error('正在保存，请稍候。');
    saving.current = true;
    working(true);
    savingAt(action.kind === 'draft' ? section || 'all' : action.kind);
    try {
      const request =
        action.kind === 'create'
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
      const p = action.kind === 'draft' ? { ...base, ...result.editor } : result.editor;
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
      savingAt('');
      saving.current = false;
    }
  }
  function stage(next, section) {
    return send(
      { kind: 'draft', compact: true, document: next },
      eq(next, live) ? '与当前版一致，已清除草稿' : '',
      section,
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
    const books = new Set(next.overview.handouts.map((r) => r.id));
    for (const r of next.runs.length ? next.runs : [null]) {
      const study = r ? next.study.byRun[r.id] : next.study;
      const courses = r ? next.courses.byRun[r.id] : next.courses;
      const stages = new Set(study.stages.map((s) => s.id));
      for (const s of study.stages) if (s.books) s.books = s.books.filter((k) => books.has(k));
      for (const u of courses.units) pruneStages(u, stages);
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
      if (
        which.length === 1 &&
        ['courses', 'study'].includes(which[0]) &&
        dirtyKeys.includes('study') &&
        dirtyKeys.includes('courses')
      )
        throw Error('教学阶段和产品组成都有修改，请点底部「保存全部草稿」一起保存。');
      const next = clone(which.length === 1 ? assignSection(saved, which[0], work) : work);
      if (which.includes('study') || which.includes('courses') || which.includes('price')) {
        const known = new Set(
          allUnits(next)
            .filter((u) => !u.unit || u.unit === '小时')
            .map((u) => u.id),
        );
        for (const k of Object.keys(next.price.special || {}))
          if (!known.has(k)) {
            if (
              which.includes('price') &&
              !which.includes('courses') &&
              allUnits(work).some((r) => r.id === k)
            )
              throw Error('请点底部「保存全部草稿」，一起保存新子课程和定价。');
            delete next.price.special[k];
          }
      }
      for (const id of next.runs.length ? next.runs.map((r) => r.id) : ['']) {
        const v = effective(next, id);
        const available = effective(work, id);
        for (const stage of v.study.stages)
          if (
            stage.books?.some(
              (k) =>
                !v.overview.handouts.some((h) => h.id === k) &&
                available.overview.handouts.some((h) => h.id === k),
            )
          )
            throw Error('课件资料尚未保存，请点底部「保存全部草稿」。');
      }
      tidy(next);
      valid(next);
      if (!base) {
        if (!which.includes('info')) throw Error('请先保存产品档案。');
        if (dirtyKeys.some((k) => !which.includes(k)))
          throw Error('其他板块尚未保存，请用 Ctrl + S 一起保存。');

        const p = await send({ kind: 'create', year: target, info: next.info }, '已建立独立档案 · V1.0');
        checkpoint.current = {};
        write(clone(snapshot(p)));
        pickRun('');
        setYear(p.year);

        edits([]);
        return;
      }
      if (!eq(saved, next)) {
        await stage(next, which.length === 1 ? which[0] : 'all');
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
    const issue = publicationHoursIssue(saved);
    if (issue) return warn(issue);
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
  const context = { year, admins: catalog.admins };
  function exchange(action) {
    if (dirty) return warn('有未保存的编辑，请先保存全部草稿或取消修改。');
    dialog(action);
  }
  async function copied(message) {
    await dismissPanel();
    notify(message);
    warn('');
    showReceipt(message);
  }
  async function saveImport(next) {
    valid(next);
    await stage(next);
    write(clone(next));
    checkpoint.current = {};
    edits([]);
    setPasteTargets({});
    await dismissPanel();
    showReceipt('已导入草稿，生效版未变');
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
  function fill(g, k, focus) {
    checkpoint.current[g] ??= saved;
    reset();
    edits((e) => [...new Set([...e, g])]);
    setAt({ g, k, focus });
  }
  // 等表单和折叠内容挂载后再定位，切换班别或离开时取消旧的定位。
  useEffect(() => {
    if (!at) return;
    const { g, k, focus } = at;
    const frame = requestAnimationFrame(() => {
      const root = document.getElementById('block-' + g);
      const pane = anchor();
      if (!root || !pane) return;
      const region = document.getElementById('note-' + k) || root;
      const target =
        (focus && root.querySelector('[aria-label="' + CSS.escape(focus) + '"]')) ||
        (k === 'duration' && region.querySelector('.hour-values input:not([disabled])')) ||
        region.querySelector('textarea,select,input:not([disabled]),.doc-add');
      if (!target) return;
      nav(g, false);
      const dy = target.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      if (dy < (innerWidth <= 900 ? 55 : 5) || dy > pane.clientHeight - 80)
        pane.scrollTop += dy - pane.clientHeight * 0.35;
      target.focus({ preventScroll: true });
      const line =
        target.closest('.line,.step-hours,.resource-box,.duration-fields,.tier-box>div,.amt,.qtable') ||
        target;
      line.classList.remove('doc-jump');
      void line.offsetWidth;
      line.classList.add('doc-jump');
      setAt(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [at]);

  const subbar =
    base && !tab ? (
      <Strip doc={doc} current={run} pick={selectRun} create={() => dialog('add')} locked={showLive} />
    ) : null;
  const subtitle = [previewCode, base ? ver(base.revision) : '新产品', base?.visibility || '未上线'].join(
    '  ·  ',
  );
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
            ? base?.visibility === '已上线'
              ? '草稿已保存 · 点击「更新版本」后生效'
              : '草稿已保存 · 请先更新版本，再上线产品'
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
        showSaveAll={!!base && !tab && !showLive}
        publish={publish}
        updateHint={hint}
        submit={savingPart === 'publish' ? '更新中…' : '更新版本'}
        savingAll={savingPart === 'all'}
        disabled={disabled}
        actions={
          <>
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
                  disabled={dirty || busy || !!tab || showLive}
                  onClick={() => onCopy({ ...base, runs: live.runs })}
                >
                  复制到其他年份
                </button>
              )}
              {base && (
                <>
                  <button
                    type="button"
                    disabled={busy || !!tab || showLive}
                    title="含学生报价和销售底价，不含教师到手价"
                    onClick={() => exchange('copy-json')}
                  >
                    复制产品 JSON
                  </button>
                  <button
                    type="button"
                    disabled={busy || !!tab || showLive}
                    onClick={() => exchange('import')}
                  >
                    JSON 导入
                  </button>
                </>
              )}
            </Drop>{' '}
            {base && (
              <button
                className={'pc-btn launch-product ' + (base.visibility === '已上线' ? 'take-down' : '')}
                type="button"
                disabled={
                  dirty || busy || !!tab || showLive || !!panel || (pending && base.visibility !== '已上线')
                }
                title={
                  dirty
                    ? '请先保存或取消修改'
                    : pending && base.visibility !== '已上线'
                      ? '请先更新版本，再上线产品'
                      : undefined
                }
                onClick={async () => {
                  const off = base.visibility === '已上线',
                    name = off ? '下线产品' : '上线产品';
                  if (
                    !(await window.businessConfirm(
                      off
                        ? '确认将产品标记为已下线？已保存的内容保持不变。'
                        : '确认上线 ' +
                            base.year +
                            ' 年「' +
                            productName(base.details) +
                            '」' +
                            ver(base.revision) +
                            '？',
                      { title: name, confirmLabel: name, cancelLabel: '取消' },
                    ))
                  )
                    return;
                  try {
                    await send(
                      {
                        kind: 'visibility',
                        previousVisibility: base.visibility,
                        visibility: off ? '已下线' : '已上线',
                      },
                      off ? '产品已下线' : '产品已上线',
                    );
                  } catch (e) {
                    warn(e.message);
                  }
                }}
              >
                {base.visibility === '已上线' ? '下线产品' : '上线产品'}
              </button>
            )}
          </>
        }
        footer={
          <span className="local-status" data-error={!!error}>
            {error || (tab ? '阅读版留待后续讨论' : showLive ? '正在查看生效版 · 只读' : msg)}
          </span>
        }
      >
        <div className="pc-document mother">
          <aside ref={rail}>
            {reader}
            {!tab && (
              <>
                {sections.map(({ g, changed, status, needs }) => (
                  <button
                    type="button"
                    className="rail-btn"
                    aria-label={namesForTab(g)}
                    aria-description={
                      [status, ...needs.map((item) => item.label)].filter(Boolean).join('、') || undefined
                    }
                    key={g}
                    aria-current={cur === g ? 'true' : undefined}
                    onClick={() => nav(g)}
                  >
                    {namesForTab(g)}
                    <span className="doc-end">
                      {' '}
                      {status && (
                        <i
                          className="doc-dot"
                          data-saved={!changed || undefined}
                          title={status}
                          aria-hidden="true"
                        />
                      )}
                      <Badge items={needs} mini />
                    </span>
                  </button>
                ))}
                {sections.some((item) => item.status) && (
                  <div className="doc-key" aria-hidden="true">
                    <small>
                      <i className="doc-dot" />
                      未保存
                    </small>
                    <small>
                      <i className="doc-dot" data-saved />
                      草稿未生效
                    </small>
                  </div>
                )}
                {gaps.length > 0 && <div className="doc-count-key">数字表示待补项数</div>}
                {(pending || (base && !showLive)) && (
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
                    {base && !showLive && (
                      <>
                        <button
                          type="button"
                          className={'side-switch extra-btn' + (!gaps.length ? ' doc-done' : '')}
                          onClick={() => dialog('gaps')}
                        >
                          <span>待补资料</span>
                          <strong aria-live="polite">{gaps.length} 项</strong>
                        </button>
                        <span className="doc-scope">
                          {active?.name || '当前产品'}
                          {active ? '及共用资料' : ''}
                        </span>
                        {asks.length > 0 && (
                          <button className="doc-questions" type="button" onClick={() => dialog('asks')}>
                            另有 {asks.length} 项待确认
                          </button>
                        )}
                        {resolved && (
                          <label className="origin-switch">
                            <input
                              type="checkbox"
                              checked={review}
                              onChange={(e) => reviewing(e.target.checked)}
                            />
                            显示资料来源
                          </label>
                        )}
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </aside>
          {!tab ? (
            <section className="reading">
              {sections.map(({ g, changed, needs }) => (
                <article key={g} id={'block-' + g}>
                  <div className="pc-section-head">
                    <h3>
                      {namesForTab(g)}
                      <Badge items={needs} />
                      {g === 'courses' && table.marks.length > 0 && <CompositionSummary table={table} />}
                      {g === 'info' && run && <small className="scope-note">{active.name}</small>}
                      {changed && <small className="origin changed">未保存</small>}
                    </h3>
                    {g === 'study' && <div ref={setStudyBar} className="study-tools" />}
                    {!showLive && g === 'runs' && (
                      <button type="button" className="pc-text run-danger" onClick={deleteRun}>
                        {doc.runs.length === 1 ? '取消班别划分' : '删除当前班别'}
                      </button>
                    )}
                    {!showLive &&
                      (isEdit(g) || changed ? (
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
                            disabled={!changed && !!base}
                          >
                            {savingPart === g || savingPart === 'create'
                              ? '保存中…'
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
                          编辑
                        </button>
                      ))}
                  </div>
                  {g === 'runs' ? (
                    <RunInfo r={active} edit={isEdit('runs')} change={setRun} />
                  ) : g === 'info' ? (
                    <>
                      {!editing ? (
                        <div className="pc-facts profile-facts">
                          {['subject', 'series', 'format', 'stem', 'alias', 'owners']
                            .filter((k) => k !== 'alias' || d.alias.trim())
                            .map((k) => (
                              <div key={k} data-field={k}>
                                <span>{fields[k]}</span>
                                <strong>
                                  {k === 'subject'
                                    ? '数学'
                                    : k === 'stem'
                                      ? previewCode
                                      : display(k, d, target, catalog)}
                                </strong>
                              </div>
                            ))}
                        </div>
                      ) : (
                        <div className="pc-fields pc-identity profile-fields">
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
                              onChange={(e) => update({ alias: e.target.value })}
                            />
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
                        bookTypes: body.overview.handouts.filter((h) => h.isGroup),
                        pasteFor: pasteTargets.all || '',
                        target: (v) => setPasteTargets({ all: v }),
                        join: setJoin,
                        g,
                        editing: isEdit(g),
                        needs,
                        studyBar,
                        seed: resolved,
                        value: body[g],
                        set: (t) => changeGroup(g, t),
                        base: effective(live, run)[g],
                        totals,
                        table,
                        dismissPanel,
                        pid: base?.id,
                        catalog,
                        fixedHours: body.overview.mode === '固定时长',
                        stages: body.study.stages,
                        units:
                          g === 'price'
                            ? body.courses.units.filter((u) => !u.unit || u.unit === '小时')
                            : body.courses.units,
                        openEdit,
                        showLive,
                        review,
                        at: at?.k,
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

      {panel === 'copy-json' && (
        <CopyOptions
          product={exportProduct(saved, context)}
          version={pending ? '已保存的草稿' : '生效版 ' + ver(base.revision)}
          onCopied={copied}
          onClose={dismissPanel}
        />
      )}
      {panel === 'import' && (
        <Exchange base={saved} ctx={context} busy={busy} save={saveImport} onClose={dismissPanel} />
      )}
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
      {(panel === 'gaps' || panel === 'asks') && (
        <Gaps
          initial={panel === 'asks' ? 'ask' : 'all'}
          rows={rows}
          title={productName(d)}
          year={target}
          dirty={dirty}
          draft={pending}
          run={active?.name}
          go={fill}
          onClose={dismissPanel}
        />
      )}
    </>
  );
}
