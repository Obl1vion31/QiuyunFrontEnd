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
import { useProductArchive } from './ProductArchive';
import { Editor } from './Editor';
import { Guide } from './Guide';
import { RuleTable } from './RuleTable';

type Panel =
  | {
      kind: 'help' | 'new' | 'rules' | 'year' | 'copy';
      year: number;
      fromRow?: Product;
      target?: number;
    }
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
        setPanel({
          kind: 'copy',
          year: dragged.year,
          target: year,
          fromRow: dragged,
        });
      },
    };
  }
  const trash = useProductArchive(setCatalog, dragged, dropZone, endDrag, catalog.years[0] + 1);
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
      showReceipt(panel.kind === 'year' ? '已新增年度' : '已复制到 ' + chosen?.year + ' 年。');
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
      {trash.render}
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
                      <span>上线状态</span>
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
                                    data-id={p.id}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Delete' && !e.repeat) {
                                        e.preventDefault();
                                        void trash.remove(p, true);
                                      }
                                    }}
                                    title="点击查看产品，拖到其他年度复制，拖到垃圾桶或按 Delete 删除"
                                    onDragStart={(e) => {
                                      e.dataTransfer.effectAllowed = 'copyMove';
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
                                    <span data-state={p.visibility}>{p.visibility}</span>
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
          onCopy={(source: Product) =>
            setPanel({
              kind: 'copy',
              year: source.year,
              fromRow: { ...source, hasDraft: !!source.token },
            })
          }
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
}: PanelProps & {
  year: number;
  view: (p: Product) => void;
  fromRow?: Product;
  destination?: number;
}) {
  const { catalog } = props;
  const one = !!fromRow;
  const rows = one ? [fromRow] : catalog.products.filter((p) => p.year === year);
  const [target, change] = useState(String(destination ?? year + 1));
  const [codes, set] = useState(Object.fromEntries(rows.map((p) => [p.id, p.details.stem])));
  const [selection, choose] = useState(one ? [fromRow.id] : []);

  const picked = rows.filter((p) => selection.includes(p.id));
  const items = picked.map((p) => ({
    id: p.id,
    revision: p.revision,
    token: p.token,
    previousVisibility: p.visibility,
    stem: normalizeCode(codes[p.id]),
  }));
  const good = /^[1-9]\d{3}$/.test(target),
    same = +target === year;
  function conflict(p: Product) {
    return catalog.products.find((q) => q.year === +target && q.details.stem === normalizeCode(codes[p.id]));
  }
  function error(p: Product) {
    const code = normalizeCode(codes[p.id]);
    if (!/^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(code)) return '请填写编号主体，使用字母、数字和连字符。';
    if (items.filter((i) => i.stem === code).length > 1) return '所选产品的编号重复，请修改其中一个。';
    return '';
  }
  const why = !good
    ? '请输入四位年份'
    : same
      ? '请选择其他年度'
      : catalog.years.includes(+target)
        ? '已有年度'
        : '将新建年度';
  const disabled = !good || same || !items.length || picked.some((p) => !!error(p) || conflict(p));
  const yy = good ? target : '年份';
  const date = (
    <div className="cp-date">
      <label htmlFor="cp-year">目标年度</label>
      <div>
        <div className="cp-year">
          <input
            type="text"
            id="cp-year"
            aria-label="目标年度"
            inputMode="numeric"
            maxLength={4}
            value={target}
            onChange={(e) => change(e.target.value.trim())}
          />
          <span>年</span>
        </div>
        <small data-error={!good || same}>{why}</small>
      </div>
    </div>
  );
  const title = one ? '跨年复制' : '批量复制产品';
  function row(p: Product) {
    const included = selection.includes(p.id);
    const exists = included && !same && good ? conflict(p) : null;
    const invalid = included ? error(p) : '';
    const info = (
      <div className="cp-identity">
        <div>
          <strong>{productName(p.details)}</strong>
          {one && <em>{formatRevision(p.revision)}</em>}
        </div>
        <small>
          {p.runs?.length ? p.runs.map((r) => r.name).join('、') : '未分班别'}
          {p.hasDraft ? ' · 有草稿' : ''}
        </small>
      </div>
    );
    return (
      <div className="cp-row" key={p.id} data-checked={included}>
        {one ? (
          info
        ) : (
          <label className="cp-option">
            <input
              type="checkbox"
              checked={included}
              onChange={(e) =>
                choose(e.target.checked ? [...selection, p.id] : selection.filter((v) => v !== p.id))
              }
            />
            {info}
          </label>
        )}
        <div className="cp-number">
          {one && (
            <div className="cp-label">
              <label htmlFor={'num-' + p.id}>新产品编号</label>
            </div>
          )}
          <div className="cp-id" data-error={!!exists || !!invalid}>
            <input
              id={'num-' + p.id}
              aria-label={productName(p.details) + '编号'}
              disabled={!included}
              required
              value={codes[p.id]}
              maxLength={80}
              onChange={(e) => set({ ...codes, [p.id]: e.target.value.toUpperCase() })}
            />
            <span>-{yy}</span>
          </div>
          {exists && <Conflict p={exists} view={view} />}
          {invalid && (
            <div className="cp-error" role="alert">
              {invalid}
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <Dialog
      {...props}
      title={title}
      width={one ? 620 : 790}
      action={{ kind: 'copy', year: +target, items }}
      submit={one ? '确认复制' : '复制所选 ' + items.length + ' 个产品'}
      disabled={disabled}
      dirty={
        target !== String(destination ?? year + 1) ||
        (!one && !!selection.length) ||
        rows.some((p) => codes[p.id] !== p.details.stem)
      }
      footer={<span className="cp-footer">仅更改产品编号，其他内容全部保留。</span>}
    >
      <div className={'transfer' + (one ? ' single' : ' multiple')}>
        <div className="cp-route">
          <div className="cp-source">
            <span>来源年度</span>
            <strong>{year} 年</strong>
          </div>
          <svg width="40" height="18" viewBox="0 0 40 18" aria-hidden="true">
            <path
              d="M2 9h34m-6-6 6 6-6 6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {date}
        </div>
        <div className="cp-list">
          {!one && (
            <div className="cp-tablehead">
              <label className="cp-option">
                <input
                  type="checkbox"
                  checked={picked.length === rows.length}
                  onChange={(e) => choose(e.target.checked ? rows.map((p) => p.id) : [])}
                />
                全选 · {rows.length} 个产品
              </label>
              <span>新产品编号</span>
            </div>
          )}
          {rows.map(row)}
        </div>
      </div>
    </Dialog>
  );
}
