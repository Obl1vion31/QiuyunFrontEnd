import React, { useRef, useState, useEffect } from 'react';
import { productName, type Product, type Catalog } from '../../data/products';
import type { ProductAction } from '../../db/products';
import { showReceipt } from '../../scripts/business-write';

type Notice = { id: string; year: number; title: string; stamp: string };
export function useProductArchive(
  setCatalog: (value: Catalog) => void,
  dragged: Product | undefined,
  dropZone: (year: number) => React.HTMLAttributes<HTMLDivElement>,
  endDrag: () => void,
  nextYear: number,
) {
  const [over, setOver] = useState(false),
    [queue, put] = useState<Notice[]>([]);
  const pending = useRef(false);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    if (!dragged) setOver(false);
  }, [dragged]);
  useEffect(
    () => () => {
      for (const t of timers.current.values()) clearTimeout(t);
    },
    [],
  );
  function finish(id: string) {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    put((q) => q.filter((e) => e.id !== id));
  }
  async function request(action: ProductAction) {
    pending.current = true;
    try {
      const result = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
      });
      const response = await result.json();
      if (!result.ok) {
        showReceipt(response.message || '操作失败，请刷新后核对。');
        return;
      }
      setCatalog(response.catalog);
      return response;
    } catch {
      showReceipt('网络异常，请刷新后核对产品目录。');
    } finally {
      pending.current = false;
    }
  }
  async function remove(p: Product, focus = false) {
    endDrag();
    if (pending.current || timers.current.has(p.id)) return;
    const response = await request({
      kind: 'archive',
      id: p.id,
      revision: p.revision,
      token: p.token,
      previousVisibility: p.visibility,
    });
    if (!response) return;
    put((q) => [
      ...q,
      {
        id: p.id,
        year: p.year,
        title: productName(p.details),
        stamp: response.archivedAt,
      },
    ]);
    timers.current.set(
      p.id,
      setTimeout(() => finish(p.id), 5000),
    );
    if (focus)
      requestAnimationFrame(() =>
        document.querySelector<HTMLButtonElement>('[data-undo="' + p.id + '"]')?.focus(),
      );
  }
  async function undo(rec: Notice) {
    if (!timers.current.has(rec.id) || pending.current) return;
    const result = await request({
      kind: 'undoArchive',
      id: rec.id,
      stamp: rec.stamp,
    });
    if (result) {
      finish(rec.id);
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLButtonElement>('[data-id="' + rec.id + '"]')
          ?.focus({ preventScroll: true }),
      );
    }
  }
  return {
    remove,
    render: (
      <>
        {dragged && (
          <div className="drop-actions">
            <div className="pc-drag-hint" {...dropZone(nextYear)}>
              拖到其他年度复制「{productName(dragged.details)}
              」，或在这里松开并选择新年度
            </div>
            <div
              className="trash-square"
              data-hover={over}
              title="松开删除本年度产品"
              aria-label="拖到这里删除产品"
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'move';
                setOver(true);
              }}
              onDragLeave={(e) => {
                if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
                  setOver(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                remove(dragged);
              }}
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3.2 6.5h17.6M9 6V3.7h6V6M5.4 7l.9 12.3a1.6 1.6 0 0 0 1.6 1.5h8.2a1.6 1.6 0 0 0 1.6-1.5L18.6 7M10 10.5v6.2m4-6.2v6.2" />
              </svg>
              {over && (
                <span>
                  松开删除 {dragged.year} 年的「{productName(dragged.details)}」
                </span>
              )}
            </div>
          </div>
        )}
        <div className="undo-stack" style={{ bottom: dragged ? 90 : 22 }} aria-live="polite">
          {queue.map((q) => (
            <div className="undo-alert" key={q.id}>
              <span>
                {q.year} 年 · {q.title} 已删除
              </span>
              <button type="button" data-undo={q.id} onClick={() => undo(q)}>
                撤销
              </button>
            </div>
          ))}
        </div>
      </>
    ),
  };
}
