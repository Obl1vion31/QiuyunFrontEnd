import React, { useEffect, useState } from 'react';
import {
  seriesNames,
  fullCode,
  normalizeCode,
  productName,
  formatRank,
  formatRevision,
  type Catalog,
  type Product,
  type Series,
} from '../../data/products';
import { courseTone } from '../../data/course-colors';
import { showReceipt } from '../../scripts/business-write';
import { Conflict, Dialog, YearField, type PanelProps, type Saved } from './Dialog';
import { Editor } from './Editor';
import { Guide } from './Guide';
import { RuleTable } from './RuleTable';

type Panel =
  | { kind: 'help' | 'new' | 'rules' | 'year' | 'copy'; year: number; fromRow?: Product; target?: number }
  | { kind: 'edit'; product: Product };
const tone = (series: Series) => courseTone(series, 4);

export default function ProductCatalog({ initial }: { initial: Catalog }) {
  const [catalog, setCatalog] = useState(initial);
  const [panel, setPanel] = useState<Panel>();
  const [query, setQuery] = useState('');
  const [series, setSeries] = useState('');
  const [closed, setClosed] = useState<string[]>([]);
  const [highlight, setHighlight] = useState('');
  const [dragged, drag] = useState<Product>();
  const [destination, mark] = useState<number>();
  function endDrag() {
    drag(undefined);
    mark(undefined);
  }
  function dropZone(year: number) {
    if (!dragged || dragged.year === year) return {};
    return {
      'data-drop': destination === year ? 'over' : 'ready',
      onDragOver(e: React.DragEvent) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        mark(year);
      },
      onDragLeave(e: React.DragEvent) {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) mark(undefined);
      },
      onDrop(e: React.DragEvent) {
        e.preventDefault();
        endDrag();
        setPanel({ kind: 'copy', year: dragged.year, target: year, fromRow: dragged });
      },
    };
  }
  const filtering = !!(query.trim() || series);
  function toggle(key: string) {
    setClosed((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }
  const open = (key: string) => !closed.includes(key);
  useEffect(() => {
    const controller = new AbortController();
    document.querySelectorAll<HTMLButtonElement>('[data-product-tool]').forEach((btn) => {
      btn.addEventListener(
        'click',
        () => {
          const kind = btn.dataset.productTool as 'help' | 'year' | 'rules' | 'new';
          setPanel({
            kind,
            year: (catalog.years[0] ?? 2027) + (kind === 'year' ? 1 : 0),
          });
        },
        { signal: controller.signal },
      );
    });
    return () => controller.abort();
  }, [catalog]);
  const edit = (product: Product) => setPanel({ kind: 'edit', product });
  function update({ catalog: next, selected }: Saved) {
    setCatalog(next);
    const chosen = next.products.find((p) => p.id === selected);
    if (chosen) {
      setHighlight(chosen.id);
      setClosed((prev) =>
        prev.filter((k) => k !== String(chosen.year) && k !== chosen.year + chosen.details.series),
      );
      setQuery('');
      setSeries('');
    }
    if (panel?.kind === 'year' || panel?.kind === 'copy') {
      setSeries('');
      setQuery('');
      showReceipt(panel.kind === 'year' ? '已新增年度' : '已保留原年度日期和开班计划，请核对。');
    }
  }
  const props: PanelProps = {
    catalog,
    onClose: () => setPanel(undefined),
    onSaved: update,
  };
  return (
    <div className="pc">
      <div className="pc-tools business-filter">
        <strong>
          年度产品{' '}
          <small>
            {catalog.years.length} 个年度 · {catalog.products.length} 个产品
          </small>
        </strong>
        <div className="pc-actions">
          <input
            type="search"
            placeholder="搜索名称、别名或编号"
            aria-label="搜索产品"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setClosed([]);
            }}
          />
          <select
            aria-label="筛选课程系列"
            value={series}
            onChange={(e) => {
              setSeries(e.target.value);
              setClosed([]);
            }}
          >
            <option value="">全部课程系列</option>
            {seriesNames.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
      </div>
      {dragged && (
        <div className="pc-drag-hint" {...dropZone(catalog.years[0] + 1)}>
          拖到其他年度复制「{productName(dragged.details)}」，或在这里松开并选择新年度
        </div>
      )}
      {catalog.years.map((year) => {
        const all = catalog.products.filter((p) => p.year === year);
        const shown = all.filter(
          (p) =>
            (!series || p.details.series === series) &&
            [productName(p.details), p.details.alias, fullCode(p)].some((v) =>
              v.toUpperCase().includes(query.trim().toUpperCase()),
            ),
        );
        if (filtering && !dragged && !shown.length) return null;
        const expanded = open(String(year));
        return (
          <section className="pc-year" key={year} data-year={year} {...dropZone(year)}>
            <div className="pc-yearbar">
              <button className="pc-toggle" aria-expanded={expanded} onClick={() => toggle(String(year))}>
                <Chevron />
                <strong>{year} 年</strong>
                <small>{shown.length} 个产品</small>
              </button>
              {all.length > 0 && (
                <button className="pc-text" onClick={() => setPanel({ kind: 'copy', year })}>
                  <svg aria-hidden="true" viewBox="0 0 20 20">
                    <rect x="7" y="7" rx="2" width="10" height="10" />
                    <path d="M13 5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h1" />
                  </svg>
                  复制到其他年份
                </button>
              )}
              <button className="pc-text" onClick={() => setPanel({ kind: 'new', year })}>
                ＋ 新增产品
              </button>
            </div>
            <div className="pc-collapse" data-open={expanded}>
              <div style={{ visibility: expanded ? 'visible' : 'hidden' }}>
                {shown.length === 0 ? (
                  <p className="pc-empty">本年度暂无产品，可以新增产品或从其他年度复制。</p>
                ) : (
                  <>
                    <div className="pc-columns">
                      <span>课程系列</span>
                      <span>产品名称</span>
                      <span>产品编号</span>
                      <span>状态</span>
                      <span>版本</span>
                    </div>
                    {seriesNames.map((s) => {
                      const rows = shown
                        .filter((p) => p.details.series === s)
                        .sort((a, b) => formatRank(a.details.format) - formatRank(b.details.format));
                      if (!rows.length) return null;
                      const key = year + s,
                        visible = open(key);
                      return (
                        <div className="pc-series" key={s} data-tone={tone(s)} data-open={visible}>
                          <button className="pc-toggle" aria-expanded={visible} onClick={() => toggle(key)}>
                            <Chevron />
                            {s}
                          </button>
                          <div className="pc-group">
                            <div className="pc-collapse" data-open={visible}>
                              <div
                                style={{
                                  visibility: visible ? 'visible' : 'hidden',
                                }}
                              >
                                {rows.map((p) => (
                                  <button
                                    type="button"
                                    key={p.id}
                                    className="pc-row"
                                    draggable
                                    title="点击查看产品，按住拖到其他年度可复制"
                                    onDragStart={(e) => {
                                      e.dataTransfer.effectAllowed = 'copy';
                                      e.dataTransfer.setData('application/x-qiuyun-product', p.id);
                                      drag(p);
                                    }}
                                    onDragEnd={endDrag}
                                    onClick={() => edit(p)}
                                    data-highlight={highlight === p.id}
                                  >
                                    <span>
                                      <b>{productName(p.details)}</b>
                                      {p.details.alias && <small>{p.details.alias}</small>}
                                    </span>
                                    <span className="pc-code">{fullCode(p)}</span>
                                    <span data-state={p.details.status}>{p.details.status}</span>
                                    <span>
                                      {formatRevision(p.revision)}
                                      {p.hasDraft && <small className="draft-flag">有草稿</small>}
                                    </span>
                                    <Chevron />
                                  </button>
                                ))}
                              </div>
                            </div>
                            <button
                              className="pc-summary"
                              tabIndex={visible ? -1 : 0}
                              aria-hidden={visible}
                              onClick={() => toggle(key)}
                            >
                              {rows.map((p) => p.details.format).join(' · ')}
                              <small>{rows.length} 个产品</small>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            </div>
          </section>
        );
      })}
      {filtering && (
        <div className="pc-reset">
          <button
            className="pc-text"
            onClick={() => {
              setQuery('');
              setSeries('');
            }}
          >
            清除筛选
          </button>
        </div>
      )}
      {panel?.kind === 'help' && <Guide rules={catalog.rules} onClose={props.onClose} />}
      {panel?.kind === 'rules' && <RuleTable {...props} />}
      {panel?.kind === 'year' && <NewYear {...props} initial={panel.year} />}
      {panel?.kind === 'copy' && (
        <CopyYear
          {...props}
          year={panel.year}
          view={edit}
          fromRow={panel.fromRow}
          destination={panel.target}
        />
      )}
      {(panel?.kind === 'new' || panel?.kind === 'edit') && (
        <Editor
          {...props}
          key={panel.kind === 'edit' ? panel.product.id : 'new'}
          year={panel.kind === 'edit' ? panel.product.year : panel.year}
          initial={panel.kind === 'edit' ? panel.product : undefined}
          view={edit}
        />
      )}
    </div>
  );
}

function Chevron() {
  return (
    <svg className="pc-chevron" viewBox="0 0 16 16" aria-hidden="true">
      <path d="m6 3 5 5-5 5" />
    </svg>
  );
}

function NewYear({ initial, ...props }: PanelProps & { initial: number }) {
  const [year, set] = useState(initial);
  const duplicate = props.catalog.years.includes(year);
  return (
    <Dialog
      {...props}
      title="新增年度"
      dirty={year !== initial}
      width={430}
      action={{ kind: 'year', year }}
      submit="新增年度"
      disabled={duplicate}
    >
      <YearField value={year} onChange={set} />
      <p className="pc-note">{duplicate ? '该年度已存在。' : '创建空白年度，之后可以从其他年度复制产品。'}</p>
    </Dialog>
  );
}

function CopyYear({
  year,
  view,
  fromRow,
  destination,
  ...props
}: PanelProps & { year: number; view: (p: Product) => void; fromRow?: Product; destination?: number }) {
  const { catalog } = props;
  const rows = fromRow ? [fromRow] : catalog.products.filter((p) => p.year === year);
  const [target, setTarget] = useState(destination ?? year + 1);
  const [stems, set] = useState<Record<string, string>>(
    fromRow ? { [fromRow.id]: fromRow.details.stem } : {},
  );
  const picked = rows.filter((p) => Object.hasOwn(stems, p.id));
  const conflict = (p: Product) =>
    catalog.products.find((x) => x.year === target && x.details.stem === normalizeCode(stems[p.id]));
  const items = picked.map((p) => ({
    id: p.id,
    revision: p.revision,
    stem: stems[p.id],
  }));
  const disabled = !items.length || target === year || picked.some(conflict);
  return (
    <Dialog
      {...props}
      title={'从 ' + year + ' 年复制产品'}
      width={790}
      dirty={
        fromRow
          ? stems[fromRow.id] !== fromRow.details.stem || target !== destination
          : !!items.length || target !== year + 1
      }
      action={{ kind: 'copy', year: target, items }}
      submit={fromRow ? '确认复制' : '复制所选 ' + picked.length + ' 个产品'}
      disabled={disabled}
      footer="仅复制已生效内容，保留全部班别、原日期和开班数。原年度及未生效草稿不变，新年度从草稿 V1.0 开始。"
    >
      <div className="pc-target">
        <label>
          目标年度
          <input
            type="number"
            required
            min="1000"
            max="9999"
            value={target || ''}
            onChange={(e) => setTarget(Number(e.target.value))}
          />
        </label>
        <small>
          {target === year
            ? '请选择其他年度'
            : catalog.years.includes(target)
              ? '添加到已有年度'
              : '确认时一并创建该年度'}
        </small>
      </div>
      {!fromRow && (
        <label className="pc-check">
          <input
            type="checkbox"
            checked={picked.length === rows.length}
            onChange={(e) =>
              set(
                e.target.checked
                  ? Object.fromEntries(rows.map((p) => [p.id, stems[p.id] ?? p.details.stem]))
                  : {},
              )
            }
          />
          全选 · {rows.length} 个产品
        </label>
      )}
      {rows.map((p) => {
        const chosen = Object.hasOwn(stems, p.id);
        return (
          <div className="pc-copy" key={p.id}>
            {fromRow ? (
              <strong>{productName(p.details)}</strong>
            ) : (
              <label className="pc-check">
                <input
                  type="checkbox"
                  checked={chosen}
                  onChange={(e) => {
                    const next = { ...stems };
                    if (e.target.checked) next[p.id] = p.details.stem;
                    else delete next[p.id];
                    set(next);
                  }}
                />
                {productName(p.details)}
              </label>
            )}
            <div>
              <div className="pc-code-input">
                <input
                  aria-label={productName(p.details) + '编号'}
                  disabled={!chosen}
                  value={stems[p.id] ?? p.details.stem}
                  required
                  maxLength={80}
                  onChange={(e) => set({ ...stems, [p.id]: e.target.value.toUpperCase() })}
                />
                <span>-{target || '年份'}</span>
              </div>
              <Conflict p={chosen ? conflict(p) : undefined} view={view} />
            </div>
          </div>
        );
      })}
    </Dialog>
  );
}
