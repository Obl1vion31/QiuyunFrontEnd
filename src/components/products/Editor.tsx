import React, { useState, useRef } from 'react';
import {
  defaultDetails,
  options,
  detailKeys,
  differences,
  fields,
  formatRevision,
  productName,
  seriesNames,
  productStates,
  stemFor,
  normalizeCode,
  type Catalog,
  type Product,
  type ProductDetails,
  type Rule,
  type Version,
} from '../../data/products';
import { businessDateTime } from '../../scripts/business-date';
import { Conflict, Dialog, YearField, type PanelProps, type Saved } from './Dialog';

const tabs = ['产品母文档', '前端阅读版', '销售阅读版'];
const identity = (r: Rule | Product) => ({ id: r.id, revision: r.revision });
export function Editor({
  initial,
  view,
  year,
  ...p
}: PanelProps & { initial?: Product; year: number; view: (p: Product) => void }) {
  const { catalog } = p;
  const [base, selectBase] = useState(initial);
  const [target, setYear] = useState(year);
  const [start] = useState(() => {
    if (initial) return initial.details;
    const series = options(catalog.rules, 'series')[0];
    const available = options(catalog.rules, 'format');
    const next = available.find(
      (r) => !catalog.products.some((p) => p.year === year && p.details.stem === stemFor(series, r)),
    );
    return defaultDetails(series, next ?? available[0]);
  });
  const first = base?.details ?? start;
  const [d, set] = useState(first);
  const [tab, switchTab] = useState(0);
  const [editing, edit] = useState(!initial);
  const [history, setHistory] = useState(false);
  const [notice, notify] = useState('');
  const stemInput = useRef<HTMLInputElement>(null);
  const yearBox = useRef<HTMLDivElement>(null);
  const choices = options(catalog.rules, 'format');
  const subjects = options(catalog.rules, 'series');
  const series = subjects.find((r) => r.name === d.series)!;
  const rule = choices.find((r) => r.id === d.ruleId) ?? choices.find((r) => r.name === d.format)!;
  const automaticStem = stemFor(series, rule);
  const canRestore = d.manual || d.stem !== automaticStem || d.format !== rule.name;
  const copying = !!base && target !== base.year;
  const dirty = target !== (base?.year ?? year) || !!differences(d, first).length;
  const conflict = catalog.products.find(
    (x) => x.id !== base?.id && x.year === target && x.details.stem === normalizeCode(d.stem),
  );
  function update(change: Partial<ProductDetails>) {
    set({ ...d, ...change });
    notify('');
  }
  function choose(subject: Rule, format: Rule) {
    update({
      ruleId: format.id,
      series: subject.name as ProductDetails['series'],
      format: format.name,
      stem: d.manual ? d.stem : stemFor(subject, format),
    });
  }
  function cancel() {
    if (!base) {
      document.getElementById('product-pane')?.dispatchEvent(new Event('cancel', { cancelable: true }));
      return;
    }
    set(base.details);
    setYear(base.year);
    edit(false);
    notify('');
  }
  function saved(result: Saved) {
    p.onSaved(result);
    const next = result.catalog.products.find((x) => x.id === result.selected)!;
    selectBase(next);
    set(next.details);
    setYear(next.year);
    setHistory(false);
    edit(false);
    notify('已保存 · ' + formatRevision(next.revision));
  }
  const preview = normalizeCode(d.stem) + '-' + (target || '年份');
  const subtitle = [
    preview,
    copying || !base ? '新档案 · V1.0' : formatRevision(base.revision),
    copying ? '草稿' : d.status,
  ].join(' · ');
  const copyTitle = '另存到 ' + target + ' 年';
  const action = {
    kind: 'save' as const,
    year: target,
    previous: base ? identity(base) : null,
    series: identity(series),
    rule: identity(rule),
    format: d.format,
    owners: d.owners,
    status: d.status,
    stem: d.stem,
    manual: d.manual,
    alias: d.alias,
  };
  const disabled =
    !!conflict ||
    (!dirty && !!base) ||
    !d.stem.trim() ||
    history ||
    !editing ||
    !Number.isInteger(target) ||
    target < 1000 ||
    target > 9999;
  const reader = (
    <div className="toolbar-segmented" role="group" aria-label="产品阅读视角">
      {tabs.map((t, i) => (
        <button
          key={t}
          type="button"
          aria-pressed={tab === i}
          className={tab === i ? 'active' : ''}
          onClick={() => switchTab(i)}
        >
          {t}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <Dialog
        {...p}
        onSaved={saved}
        title={productName(d)}
        subtitle={subtitle}
        width={1440}
        focusView={reader}
        clearErrorOn={editing}
        dirty={dirty}
        actions={
          <>
            {base && (
              <button
                type="button"
                className="pc-btn"
                onClick={() => {
                  switchTab(0);
                  edit(true);
                  setYear(base.year + 1);
                  notify('');
                  requestAnimationFrame(() => yearBox.current?.querySelector('input')?.select());
                }}
              >
                复制到其他年份
              </button>
            )}
            <button type="button" disabled className="pc-btn">
              JSON 导入（暂时不可用）
            </button>
            {base && (
              <button type="button" className="pc-btn" onClick={() => setHistory(true)}>
                版本记录
              </button>
            )}
          </>
        }
        stay
        action={action}
        submit={copying ? copyTitle : '保存全部'}
        confirm={
          copying
            ? '将当前档案保存为 ' + target + ' 年的独立草稿 V1.0。保留 ' + base.year + ' 年的原件和全部历史。'
            : undefined
        }
        disabled={disabled}
        footer={
          copying
            ? '保留 ' + base.year + ' 年原档案，副本从草稿 V1.0 开始。'
            : dirty
              ? '有未保存的修改'
              : notice || 'Ctrl + S 保存全部'
        }
      >
        {tab === 0 ? (
          <div className="pc-document">
            <aside>
              <span aria-current="true">产品档案{dirty && <i />}</span>
            </aside>
            <section>
              <div className="pc-section-head">
                <h3>产品档案</h3>
                {editing ? (
                  <>
                    <button className="pc-btn" type="button" onClick={cancel}>
                      取消
                    </button>
                    <button className="pc-btn pc-primary" type="submit" disabled={disabled}>
                      {copying ? '确认另存' : '保存'}
                    </button>
                  </>
                ) : (
                  <button
                    className="pc-text"
                    type="button"
                    onClick={() => {
                      edit(true);
                      notify('');
                      requestAnimationFrame(() => document.getElementById('pc-series')?.focus());
                    }}
                  >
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
                )}
              </div>
              {!editing ? (
                <div className="pc-facts">
                  {(['series', 'format', 'status', 'alias', 'owners'] as const).map((k) => (
                    <div key={k}>
                      <span>{fields[k]}</span>
                      <strong>{display(k, d, target, catalog)}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="pc-fields">
                  <label>
                    课程系列
                    <select
                      id="pc-series"
                      value={d.series}
                      onChange={(e) => choose(subjects.find((s) => s.name === e.target.value)!, rule)}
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
                      onChange={(e) => choose(series, choices.find((r) => r.id === e.target.value)!)}
                    >
                      {choices.map((r) => (
                        <option value={r.id} key={r.id}>
                          {r.id === d.ruleId ? d.format : r.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="pc-number">
                    <label htmlFor="pc-stem">产品编号</label>
                    <div className="pc-code-input">
                      <input
                        ref={stemInput}
                        id="pc-stem"
                        value={d.stem}
                        required
                        maxLength={80}
                        onChange={(e) => update({ manual: true, stem: e.target.value.toUpperCase() })}
                      />
                      <span>-{target || '年份'}</span>
                      {canRestore && (
                        <button
                          type="button"
                          className="pc-restore-code"
                          aria-label="恢复自动编号"
                          title="恢复自动编号"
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
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 16 16"
                            width="15"
                            height="15"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M2 2v4h4M2.3 6a6 6 0 1 1 .4 5" />
                          </svg>
                          <span>恢复自动编号</span>
                        </button>
                      )}
                    </div>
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
                  <label>
                    产品状态
                    <select
                      value={copying ? '草稿' : d.status}
                      disabled={copying}
                      onChange={(e) => update({ status: e.target.value as ProductDetails['status'] })}
                    >
                      {productStates.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                  <div ref={yearBox}>
                    {base ? (
                      <YearField
                        value={target}
                        onChange={(y) => {
                          notify('');
                          setYear(y);
                        }}
                      />
                    ) : (
                      <label>
                        所属年度
                        <select value={target} onChange={(e) => setYear(+e.target.value)}>
                          {catalog.years.map((y) => (
                            <option key={y}>{y}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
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
            </section>
          </div>
        ) : (
          <div className="pc-empty">{tabs[tab]}内容待补充</div>
        )}
      </Dialog>
      {base && history && (
        <History
          product={base}
          catalog={catalog}
          dirty={dirty}
          onClose={() => setHistory(false)}
          onSaved={saved}
        />
      )}
    </>
  );
}

function History({ product, dirty, ...p }: PanelProps & { product: Product; dirty: boolean }) {
  const [versions, set] = useState<Version[]>([]);
  const [pick, select] = useState(0);
  const [error, fail] = useState('');
  React.useEffect(() => {
    const abort = new AbortController();
    fetch('/api/products?id=' + product.id, { signal: abort.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const rows: Version[] = await r.json();
        if (rows[0]?.revision !== product.revision) {
          fail('产品已由其他人更新，请刷新目录后再查看。');
          return;
        }
        set(rows);
        select(rows[1]?.revision ?? rows[0].revision);
      })
      .catch(() => {
        if (!abort.signal.aborted) fail('暂时无法读取版本，关闭后可重新查看。');
      });
    return () => abort.abort();
  }, [product]);
  const selected = versions.find((v) => v.revision === pick);
  const changed = selected ? differences(selected.details, product.details) : [];
  return (
    <Dialog
      {...p}
      secondary
      title="版本记录"
      subtitle={productName(product.details) + ' · ' + product.year + ' 年'}
      width={980}
      action={selected ? { kind: 'restore', ...identity(product), target: pick } : undefined}
      submit="恢复此版本"
      confirm={'将 ' + formatRevision(pick) + ' 的档案保存为新版本，保留之前的全部记录。'}
      disabled={!changed.length || dirty}
      footer={dirty ? '请先保存或取消当前修改，再恢复历史版本。' : '恢复时会新增一个版本。'}
    >
      {!selected ? (
        <p>{error || '正在读取版本…'}</p>
      ) : (
        <div className="pc-history">
          <div>
            {versions.map((v) => (
              <button
                type="button"
                key={v.revision}
                aria-pressed={v === selected}
                onClick={() => select(v.revision)}
              >
                <b>
                  {formatRevision(v.revision)}
                  {v.revision === product.revision ? ' · 当前' : ''}
                </b>{' '}
                {v.summary}
                <small>
                  {businessDateTime(v.savedAt)} · {v.author}
                </small>
              </button>
            ))}
          </div>
          <div className="pc-compare">
            <div>
              <span>档案字段</span>
              <b>{formatRevision(pick)}</b>
              <b>当前 {formatRevision(product.revision)}</b>
            </div>
            {detailKeys.map((k) => (
              <div key={k} data-changed={changed.includes(k)}>
                <span>{fields[k]}</span>
                {[selected.details, product.details].map((d, i) => (
                  <span key={i}>{display(k, d, product.year, p.catalog)}</span>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </Dialog>
  );
}
function display(k: (typeof detailKeys)[number], d: ProductDetails, y: number, catalog: Catalog) {
  if (k === 'owners')
    return (
      d.owners.map((id) => catalog.admins.find((a) => a.id === id)?.name ?? '原负责人').join('、') || '—'
    );
  if (k === 'manual') return d.manual ? '手动' : '自动';
  if (k === 'stem') return d.stem + '-' + y;
  return d[k] || '—';
}
