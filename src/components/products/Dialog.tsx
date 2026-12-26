import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { beginWrite } from '../../scripts/business-write';
import type { ProductAction } from '../../db/products';
import type { Catalog, Product } from '../../data/products';

export type Saved = { catalog: Catalog; selected?: string };
export type PanelProps = {
  catalog: Catalog;
  onClose: () => void;
  onSaved: (value: Saved) => void;
};
export type DialogProps = {
  title: string;
  subtitle?: string;
  children: ReactNode;
  actions?: ReactNode;
  focusView?: ReactNode;
  saveInRow?: boolean;
  clearErrorOn?: unknown;
  footer?: ReactNode;
  width?: number;
  secondary?: boolean;
  dirty?: boolean;
  confirm?: string;
  action?: ProductAction;
  submit?: string;
  busy?: boolean;
  saveDraft?: () => void;
  showSaveAll?: boolean;
  savingAll?: boolean;
  publish?: () => void;
  updateHint?: string;
  draftSubmit?: boolean;
  onApply?: () => void;
  disabled?: boolean;
  stay?: boolean;
  onClose: () => void;
  onSaved?: (result: Saved) => void;
};

// 外层沿用工作台的 BusinessFormDialog，复用遮罩、焦点、动效和离开保护。
export function Dialog(p: DialogProps) {
  const id = p.secondary ? 'product-secondary' : 'product-pane';
  const el = document.getElementById(id) as HTMLDialogElement;
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setError(''), [p.clearErrorOn]);
  const latest = useRef(p);
  latest.current = p;
  async function close(force = false) {
    if (
      !force &&
      (saving.current ||
        latest.current.busy ||
        (latest.current.dirty && !(await window.businessConfirm('放弃这次尚未保存的修改？'))))
    )
      return;
    const { closeBusinessDialog } = await import('../../scripts/business-dialog');
    await closeBusinessDialog(el);
    latest.current.onClose();
  }
  useLayoutEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    el.style.setProperty('--form-dialog-width', (p.width || 920) + 'px');
    el.classList.toggle('pc-focus', !!p.focusView);
    // 数据返回时只换内容，保留打开时的动效、来源焦点和遮罩。
    if (!el.open) el.showModal();
    el.addEventListener(
      'cancel',
      (e) => {
        e.preventDefault();
        void close();
      },
      { signal },
    );
    el.addEventListener(
      'keydown',
      (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          if (latest.current.saveDraft) {
            if (!latest.current.busy) latest.current.saveDraft();
            return;
          }
          if (!latest.current.disabled && (latest.current.action || latest.current.onApply))
            el.querySelector('form')?.requestSubmit();
        }
      },
      { signal },
    );
    void import('../../scripts/business-dialog').then(({ bindBusinessBackdrop }) =>
      bindBusinessBackdrop(el, () => void close(), signal),
    );
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!p.dirty && !busy && !p.busy) return;
    document.documentElement.dataset.unsaved = 'true';
    return () => {
      document.documentElement.dataset.unsaved = 'false';
    };
  }, [p.dirty, busy, p.busy]);
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (p.onApply) {
      if (!p.disabled) p.onApply();
      return;
    }
    if (p.saveDraft) {
      if (!p.busy) p.saveDraft();
      return;
    }
    if (!p.action || saving.current || p.disabled) return;
    const form = event.currentTarget,
      button =
        ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null) ??
        form.querySelector<HTMLButtonElement>('button[type=submit]')!;
    saving.current = true;
    setError('');
    if (
      p.confirm &&
      !(await window.businessConfirm(p.confirm, {
        title: p.submit,
        confirmLabel: p.submit,
        cancelLabel: '取消',
      }))
    ) {
      saving.current = false;
      return;
    }
    const write = beginWrite(button);
    form.inert = true;
    setBusy(true);
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(p.action),
      });
      const result = await res.json();
      if (!res.ok) {
        setError(result.message || '保存失败，请检查后重试。');
        return;
      }
      write.saved();
      if (!p.stay) await close(true);
      p.onSaved?.(result);
    } catch {
      setError('未收到保存结果。请先核对最新记录，输入已保留。');
    } finally {
      form.inert = false;
      write.finish();
      saving.current = false;
      setBusy(false);
    }
  }
  return createPortal(
    <form
      className="business-form"
      noValidate={!!p.focusView}
      ref={(node) => {
        if (node && p.focusView) node.inert = !!p.busy;
      }}
      data-profile={!!p.focusView || undefined}
      onSubmit={save}
      onChange={() => setError('')}
    >
      <header className="dialog-head">
        <div>
          <h2 tabIndex={p.focusView ? -1 : undefined} autoFocus={!!p.focusView} id={id + '-title'}>
            {p.title}
          </h2>
          {p.subtitle && <small>{p.subtitle}</small>}
        </div>
        {p.focusView}
        <div className="pc-actions">
          {p.actions}
          {p.focusView && (
            <button
              type="button"
              className="pc-btn pc-primary"
              title={p.updateHint}
              onClick={p.publish}
              disabled={busy || p.disabled}
            >
              {p.submit}
            </button>
          )}
          <button type="button" className="pc-close" aria-label="关闭" onClick={() => void close()}>
            ×
          </button>
        </div>
      </header>
      <div className="form-dialog-body pc-body" data-popover-scroll-boundary="">
        {p.children}
      </div>
      <footer className="dialog-actions">
        <output role="status" data-error={!!error} aria-busy={p.busy}>
          {error || p.footer}
        </output>
        {p.showSaveAll && (
          <button
            type="button"
            className="primary save-all-drafts"
            disabled={!p.dirty || p.busy || busy || !p.saveDraft}
            onClick={p.saveDraft}
          >
            {p.savingAll ? '保存中…' : '保存全部草稿'}
          </button>
        )}
        <button type="button" onClick={() => void close()}>
          {p.focusView ? '返回目录' : p.dirty ? '取消' : '返回'}
        </button>
        {(p.action || p.draftSubmit || p.onApply) && !p.focusView && !p.saveInRow && (
          <button type="submit" disabled={busy || p.disabled}>
            {p.submit || '保存'}
          </button>
        )}
      </footer>
    </form>,
    el,
  );
}

export function YearField({ value, onChange }: { value: number; onChange: (y: number) => void }) {
  return (
    <label>
      所属年度
      <input
        type="number"
        min="1000"
        max="9999"
        required
        value={value || ''}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

export function Conflict({ p, view }: { p?: Product; view: (p: Product) => void }) {
  if (!p) return null;
  return (
    <div className="pc-conflict">
      编号已存在，请修改编号或{' '}
      <button
        type="button"
        className="pc-text"
        onClick={async () => {
          if (
            await window.businessConfirm('放弃当前编辑并打开已有产品？', {
              title: '查看已有产品',
              confirmLabel: '前往查看',
            })
          )
            view(p);
        }}
      >
        查看已有产品 ↗
      </button>
    </div>
  );
}
