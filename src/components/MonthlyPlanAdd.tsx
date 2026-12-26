import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { annualKind } from '../db/content-config-values';
import { adjacentMonth, type MonthlyChoice, type PlanGroup } from '../db/monthly-plan-types';
import type { MonthlyMeetingMaterial } from '../db/monthly-meeting';

type Props = {
  month: string;
  taxonomy: MonthlyMeetingMaterial['operations']['taxonomy'];
  groups: PlanGroup[];
  disabled: boolean;
  onAdd: (group: PlanGroup) => void;
};

const label = (m: string) => m.slice(0, 4) + ' 年 ' + Number(m.slice(5)) + ' 月';

export default function MonthlyPlanAdd(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <div className="monthly-plan-add">
      <button
        className="monthly-add-button"
        type="button"
        disabled={props.disabled}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <path d="M8 2v12M2 8h12" />
        </svg>
        新增月计划
      </button>
      {open && createPortal(<AddDialog {...props} dismiss={() => setOpen(false)} />, document.body)}
    </div>
  );
}

function AddDialog({
  month,
  taxonomy,
  groups,
  disabled,
  onAdd,
  dismiss,
}: Props & { dismiss: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [manual, setManual] = useState(false);
  const [choices, setChoices] = useState<MonthlyChoice[]>();
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState('');
  const [origin, setOrigin] = useState(adjacentMonth(month, -1));
  const [sourceId, setSourceId] = useState('');
  const [subjectId, setSubject] = useState(taxonomy.subjects[0]?.id ?? '');
  const [categoryId, setCategory] = useState('');
  const [name, setName] = useState('');
  const [reasons, setReasons] = useState({ manual: '', source: '' });
  const [closing, setClosing] = useState(false);
  const key = manual ? 'manual' : 'source';
  const used = new Set(groups.map((g) => g.annualPlanId));
  const available = choices?.filter((c) => !c.relatedIds.some((id) => used.has(id))) ?? [];
  const months = Array.from(new Set(available.flatMap((c) => c.months))).sort();
  const selected = months.includes(origin)
    ? origin
    : (months.filter((m) => m < month).at(-1) ?? months[0] ?? '');
  const options = available.filter((c) => c.months.includes(selected)).map((c) => c.group);
  const source = options.find((g) => g.id === sourceId);
  const subject = (id: string) => taxonomy.subjects.find((s) => s.id === id)?.name;
  const category =
    source &&
    taxonomy.subjectCategories.find(
      (c) => c.subjectId === source.subjectId && c.id === source.categoryId,
    );
  const target = Number(month.slice(5)) + ' 月';
  useEffect(() => {
    void import('../scripts/business-dialog').then((m) => {
      if (modal.current && !modal.current.open) m.showBusinessDialog(modal.current, true);
    });
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void (async () => {
      try {
        const res = await fetch('/api/monthly-plans?month=' + month + '&sources=1', {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!Array.isArray(data.sources)) throw new Error();
        if (!controller.signal.aborted) setChoices(data.sources);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [month, retry]);
  async function close(group?: PlanGroup) {
    if (closing) return;
    const { businessConfirm, closeBusinessDialog } = await import('../scripts/business-dialog');
    if (
      !group &&
      (sourceId || name || categoryId || reasons.manual || reasons.source) &&
      !(await businessConfirm('放弃这次新增的内容？'))
    )
      return;
    setClosing(true);
    if (modal.current) await closeBusinessDialog(modal.current);
    dismiss();
    if (group) onAdd(group);
  }
  function submit() {
    const reason = reasons[key].trim();
    if (!manual && !source) return setError('请选择要添加的规划。');
    const type = taxonomy.subjectCategories.find((c) => c.subjectId === subjectId && c.id === categoryId);
    if (manual && (!name.trim() || !type)) return setError('请填写内容名称，选择学科和帖子分类。');
    if (!reason) return setError('请填写增加原因。');
    if (manual && type)
      void close({
        id: crypto.randomUUID(),
        branch: annualKind(type),
        annualPlanId: null,
        annualVersion: null,
        name: name.trim(),
        subjectId,
        categoryId,
        note: '',
        quantity: 1,
        reason,
      });
    else if (source) void close({ ...source, originMonth: selected, quantity: 1, reason });
  }
  return (
    <dialog
      ref={modal}
      className="business-form-dialog monthAddDialog"
      data-dialog-cancel-managed=""
      aria-labelledby="month-add-title"
      onCancel={(e) => {
        e.preventDefault();
        void close();
      }}
    >
      <form
        className="business-form"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          submit();
        }}
        onChange={() => setError('')}
      >
        <header className="dialog-head">
          <h2 id="month-add-title">新增月计划　·　{label(month)}</h2>
          <button type="button" aria-label="关闭" onClick={() => void close()}>
            ×
          </button>
        </header>
        <div className="monthAddBody">
          <div className="monthAddModes" role="group" aria-label="新增方式">
            {['从其他月份选', '临时新增'].map((title, i) => (
              <button
                type="button"
                key={title}
                aria-pressed={manual === !!i}
                onClick={() => {
                  setManual(!!i);
                  setError('');
                }}
              >
                {title}
              </button>
            ))}
          </div>
          {manual ? (
            <>
              <label>
                内容名称
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="填写这次要发的内容"
                  maxLength={200}
                />
              </label>
              <div className="monthAddPair">
                <label>
                  学科
                  <select
                    value={subjectId}
                    onChange={(e) => {
                      setSubject(e.target.value);
                      setCategory('');
                    }}
                  >
                    {taxonomy.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  帖子分类
                  <select value={categoryId} onChange={(e) => setCategory(e.target.value)}>
                    <option value="">请选择</option>
                    {taxonomy.subjectCategories
                      .filter((c) => c.subjectId === subjectId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
            </>
          ) : failed ? (
            <p role="alert">
              读取规划失败。{' '}
              <button type="button" onClick={() => setRetry(retry + 1)}>
                重新加载
              </button>
            </p>
          ) : !choices ? (
            <p role="status">正在读取总周期规划…</p>
          ) : !months.length ? (
            <p>其他月份的规划已包含在本月，可直接调整篇数。</p>
          ) : (
            <>
              <div className="monthAddPair">
                <label>
                  原规划月份
                  <select
                    value={selected}
                    onChange={(e) => {
                      setOrigin(e.target.value);
                      setSourceId('');
                    }}
                  >
                    {months.map((m) => (
                      <option key={m} value={m}>
                        {label(m)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  选择规划
                  <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                    <option value="">请选择</option>
                    {taxonomy.subjects.map((s) => {
                      const rows = options.filter((g) => g.subjectId === s.id);
                      return (
                        rows.length > 0 && (
                          <optgroup key={s.id} label={s.name}>
                            {rows.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </optgroup>
                        )
                      );
                    })}
                  </select>
                </label>
              </div>
              <div className="monthAddInfo" aria-live="polite">
                {source ? (
                  <>
                    <b>
                      {subject(source.subjectId)}　·　{category?.name}
                    </b>
                    <span>只加到 {target}计划，原规划不变。</span>
                  </>
                ) : (
                  <span>本月已有的规划可直接调整篇数，这里只列出还没排的。</span>
                )}
              </div>
            </>
          )}
          <label>
            <span>
              增加原因 <small>必填</small>
            </span>
            <textarea
              aria-label="增加原因"
              value={reasons[key]}
              rows={2}
              maxLength={2000}
              aria-required="true"
              onChange={(e) => setReasons({ ...reasons, [key]: e.target.value })}
              placeholder={'为什么要在 ' + target + '增加这项内容？'}
            />
          </label>
          {error && <p role="alert">{error}</p>}
        </div>
        <footer className="dialog-actions">
          <span>先加 1 篇，篇数可以再改</span>
          <button type="button" className="quiet-button" onClick={() => void close()}>
            取消
          </button>
          <button
            type="submit"
            className="primary-action"
            disabled={disabled || closing || (!manual && (!choices || !months.length))}
          >
            添加到 {target}计划
          </button>
        </footer>
      </form>
    </dialog>
  );
}
