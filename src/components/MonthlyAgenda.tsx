import { createPortal } from 'react-dom';
import { useState, useRef, useEffect } from 'react';
import type { MonthlyPlanDraft } from '../db/monthly-plans';
import { withBookings, type BookingSource } from '../db/booking-plan';

import '../styles/monthly-agenda.css';

type Entry = {
  id: string;
  title: string;
  subjectId: string;
  categoryId: string;
  operationType: string | null;
  annualPlanId: string | null;
  revision: number;
  publishOn: string;
  cancelledAt: string | null;
  changes: Array<{ from: string; to: string | null; reason: string; at: string; actor: string }>;
};
type EventInfo = {
  id: string;
  subject: string;
  title: string;
  starts: string | null;
  ends: string | null;
  estimated: boolean;
  related: string[];
};
type Agenda = { events: EventInfo[]; entries: Entry[]; bookings: BookingSource[] };
type Props = {
  month: string;
  draft: MonthlyPlanDraft;
  subjects: Array<{ id: string; name: string }>;
  onChange: (draft: MonthlyPlanDraft) => void;
};
const md = (x: string) => Number(x.slice(5, 7)) + ' 月 ' + Number(x.slice(8, 10)) + ' 日';
export default function MonthlyAgenda({ month, draft, subjects, onChange }: Props) {
  const [data, setData] = useState<Agenda | null>(null),
    [message, setMessage] = useState(''),
    [edit, setEdit] = useState<Entry | null>(null),
    [cancel, setCancel] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const modal = useRef<HTMLDialogElement>(null);
  const request = async () => {
    const res = await fetch('/api/month-agenda?month=' + month, { cache: 'no-store' });
    if (!res.ok) throw Error('读取本月节点和提前排期失败，请刷新重试。');
    return (await res.json()) as Agenda;
  };
  useEffect(() => {
    let live = true;
    request()
      .then((d) => {
        if (live) setData(d);
      })
      .catch((e) => {
        if (live) setMessage(e.message);
      });
    return () => {
      live = false;
    };
  }, [month]);
  const open = (b: Entry, isCancel = false) => {
    setEdit(b);
    setCancel(isCancel);
    setError('');
    setMessage('');
  };
  useEffect(() => {
    if (edit)
      void import('../scripts/business-dialog').then((m) => {
        if (modal.current && !modal.current.open) m.showBusinessDialog(modal.current, true);
      });
  }, [edit]);
  const close = async (force = false) => {
    if (busy && !force) return;
    const { closeBusinessDialog, businessConfirm } = await import('../scripts/business-dialog');
    const f = modal.current?.querySelector('form');
    if (
      !force &&
      f &&
      (new FormData(f).get('reason') || (!cancel && new FormData(f).get('day') !== edit?.publishOn)) &&
      !(await businessConfirm('放弃未保存的调整？'))
    )
      return;
    if (modal.current) await closeBusinessDialog(modal.current);
    setEdit(null);
  };
  const send = async (form: HTMLFormElement) => {
    if (!edit || busy) return;
    const input = new FormData(form),
      day = String(input.get('day') || ''),
      reason = String(input.get('reason') || '').trim();
    if (!reason) return setError('请填写调整原因。');
    if (!cancel && day === edit.publishOn) return setError('请先选择新的日期。');
    const { id, revision, subjectId, categoryId, title, annualPlanId, operationType } = edit;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/schedule-bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          revision,
          reason,
          ...(cancel
            ? { action: 'cancel' }
            : {
                action: 'save',
                subjectId,
                categoryId,
                title,
                annualPlanId,
                operationType: operationType ?? undefined,
                publishOn: day,
              }),
        }),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.message);
      if (res.status === 202) {
        setMessage('已提交审核');
        await close(true);
        return;
      }
      const next = await request();
      setData(next);
      const updated = withBookings(draft, next.bookings);
      // 明确取消时移除对应名额，不影响同组手工增加的待排帖子。
      if (cancel || day.slice(0, 7) !== month) {
        const old = draft.content.items.find((i) => i.booking?.id === id);
        if (old && updated.content.items.some((i) => i.id === old.id && !i.booking)) {
          updated.content.items = updated.content.items.filter((i) => i.id !== old.id);
          const group = updated.content.groups.find((g) => g.id === old.groupId);
          if (group) group.quantity = Math.max((group.quantity ?? 1) - 1, 0);
        }
      }
      onChange(updated);
      setMessage(cancel ? '已取消提前排期，已更新本月篇数。' : '已调整至 ' + day + '，排期日历同步更新。');
      await close(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : '请核对提前排期后重试。');
    } finally {
      setBusy(false);
    }
  };
  const nodeDate = (s: string) => (s.slice(0, 4) === month.slice(0, 4) ? md(s) : s.slice(0, 4) + ' 年 ' + md(s));
  const name = (s: string) => subjects.find((x) => x.id === s)?.name || s;
  const active =
    data?.entries
      .filter((b) => !b.cancelledAt && b.publishOn.startsWith(month))
      .sort((a, b) => a.publishOn.localeCompare(b.publishOn)) ?? [];
  const changes =
    data?.entries
      .flatMap((b) => b.changes.map((c) => ({ ...c, title: b.title })))
      .sort((a, b) => b.at.localeCompare(a.at)) ?? [];
  if (!data) return message ? <p role="alert">{message}</p> : null;
  if (!message && !data.events.length && !active.length && !changes.length) return null;
  return (
    <div className="meetingAgenda">
      {data.events.length > 0 && (
        <div className="agendaDates">
          <strong>重要节点</strong>
          {data.events.map((e) => (
            <a key={e.id} href={'/business/annual-plan?year=' + month.slice(0, 4) + '&row=exam-' + e.id}>
              <span>
                {e.estimated ? '预计 ' : ''}
                {e.starts
                  ? nodeDate(e.starts) + (e.ends && e.ends !== e.starts ? ' — ' + nodeDate(e.ends) : '')
                  : '已公布'}
              </span>
              {e.title.startsWith(name(e.subject) + ' ') ? e.title : name(e.subject) + ' · ' + e.title}
              {e.related.length > 0 && <small>{e.related.join('、')}</small>}
            </a>
          ))}
        </div>
      )}
      {active.length > 0 && (
        <div className="agendaList">
          <div className="agendaHead">
            <b>提前排期</b>
            <span>已计入本月篇数</span>
            <a href={'/business/operations-schedule?month=' + month}>查看排期日历 →</a>
          </div>
          {active.map((b) => (
            <div className="agendaRow" key={b.id}>
              <time>{md(b.publishOn)}</time>
              <strong>{b.title}</strong>
              <span>
                {draft.content.groups.find((g) => g.annualPlanId && g.annualPlanId === b.annualPlanId)?.name ?? name(b.subjectId)}
              </span>
              <button type="button" onClick={() => open(b)}>
                修改日期
              </button>
              <button type="button" onClick={() => open(b, true)}>
                取消提前排期
              </button>
            </div>
          ))}
        </div>
      )}
      {changes.length > 0 && (
        <details className="agendaHistory">
          <summary>调整记录 · {changes.length}</summary>
          {changes.map((c) => (
            <div key={c.at + c.title}>
              <b>
                {c.title}　{c.from} → {c.to || '取消提前排期'}
              </b>
              <p>{c.reason}</p>
              <small>
                {c.actor}　{new Date(c.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}
              </small>
            </div>
          ))}
        </details>
      )}
      {message && <p role="status">{message}</p>}
      {createPortal(<dialog
        ref={modal}
        className="business-form-dialog agendaDialog"
        data-dialog-cancel-managed=""
        aria-labelledby="adjust-title"
        onCancel={(ev) => {
          ev.preventDefault();
          void close();
        }}
      >
        {edit && (
          <form
            className="business-form"
            onSubmit={(ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              void send(ev.currentTarget);
            }}
          >
            <header className="dialog-head">
              <h2 id="adjust-title">{cancel ? '取消提前排期' : '修改发布日期'}</h2>
              <button type="button" aria-label="关闭" onClick={() => close()}>
                ×
              </button>
            </header>
            <div className="adjustBody">
              <strong>{edit.title}</strong>
              <p>原定日期　{edit.publishOn}</p>
              {cancel ? (
                <p>取消后将释放这篇帖子的名额，原规划仍会保留。</p>
              ) : (
                <label>
                  调整至
                  <input type="date" name="day" required defaultValue={edit.publishOn} />
                </label>
              )}
              <label>
                调整原因
                <textarea
                  name="reason"
                  required
                  rows={3}
                  maxLength={800}
                  placeholder={cancel ? '为什么取消这篇帖子？' : '为什么需要调整日期？'}
                />
              </label>
              {error && <p role="alert">{error}</p>}
            </div>
            <footer className="dialog-actions">
              <button type="button" className="quiet-button" onClick={() => close()}>
                返回
              </button>
              <button type="submit" className="primary-action" disabled={busy}>
                {cancel ? '确认取消提前排期' : '保存调整'}
              </button>
            </footer>
          </form>
        )}
      </dialog>, document.body)}
    </div>
  );
}
