import React, { useState, useRef } from 'react';
import {
  defaultDetails,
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
import { options } from './RuleTable';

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
    const available = options(catalog.rules, 'STEP');
    const next = available.find(
      (r) => !catalog.products.some((p) => p.year === year && p.details.stem === stemFor(r)),
    );
    return defaultDetails(next ?? available[0]);
  });
  const first = base?.details ?? start;
  const [d, set] = useState(first);
  const [tab, switchTab] = useState(0);
  const [history, setHistory] = useState(false);
  const [notice, notify] = useState('');
  const yearBox = useRef<HTMLDivElement>(null);
  const rule = catalog.rules.find((r) => r.id === d.ruleId)!;
  const choices = options(catalog.rules, d.series);
  const copying = !!base && target !== base.year;
  const dirty = target !== (base?.year ?? year) || !!differences(d, first).length;
  const conflict = catalog.products.find(
    (x) => x.id !== base?.id && x.year === target && x.details.stem === normalizeCode(d.stem),
  );
  function update(change: Partial<ProductDetails>) {
    set({ ...d, ...change });
    notify('');
  }
  function choose(r: Rule) {
    update({ ruleId: r.id, series: r.series, format: r.format, stem: d.manual ? d.stem : stemFor(r) });
  }
  function saved(result: Saved) {
    p.onSaved(result);
    const next = result.catalog.products.find((x) => x.id === result.selected)!;
    selectBase(next);
    set(next.details);
    setYear(next.year);
    setHistory(false);
    notify('已保存 · ' + formatRevision(next.revision));
  }
  const title = productName(d);
  const preview = normalizeCode(d.stem) + '-' + (target || '年份');
  const subtitle = [
    preview,
    copying || !base ? '新档案 · V1.0' : formatRevision(base.revision),
    copying ? '草稿' : d.status,
  ].join('　·　');
  const copyTitle = '另存到 ' + target + ' 年';
  const action = {
    kind: 'save' as const,
    year: target,
    previous: base ? identity(base) : null,
    rule: identity(rule),
    format: d.format,
    owners: d.owners,
    status: d.status,
    stem: d.stem,
    manual: d.manual,
    alias: d.alias,
  };
  return (
    <>
      <Dialog
        {...p}
        onSaved={saved}
        title={base ? title : '新增产品'}
        subtitle={subtitle}
        width={1080}
        dirty={dirty}
        actions={
          <>
            {base && (
              <button
                type="button"
                className="pc-text"
                onClick={() => {
                  switchTab(0);
                  setYear(base.year + 1);
                  notify('');
                  requestAnimationFrame(() => yearBox.current?.querySelector('input')?.select());
                }}
              >
                复制到其他年份
              </button>
            )}
            <button type="button" disabled className="pc-text">
              JSON 导入（暂时不可用）
            </button>
            {base && (
              <button type="button" className="pc-text" onClick={() => setHistory(true)}>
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
        disabled={!!conflict || (!dirty && !!base) || !d.stem.trim() || history}
        footer={
          copying
            ? '保留 ' + base.year + ' 年原档案，副本从草稿 V1.0 开始。'
            : dirty
              ? '有未保存的修改'
              : notice || 'Ctrl + S 保存全部'
        }
      >
        <div className="toolbar-segmented" role="group" aria-label="阅读视角">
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
        {tab === 0 ? (
          <>
            <h3 className="pc-heading">产品档案</h3>
            <div className="pc-fields">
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
              <label>
                课程系列
                <select value={d.series} onChange={(e) => choose(options(catalog.rules, e.target.value)[0])}>
                  {seriesNames.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                班型
                <select
                  value={rule.id}
                  onChange={(e) => choose(choices.find((r) => r.id === e.target.value)!)}
                >
                  {choices.map((r) => (
                    <option value={r.id} key={r.id}>
                      {r.id === d.ruleId ? d.format : r.format}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                产品名称
                <input readOnly value={title} />
              </label>
              <div className="pc-span">
                <label htmlFor="pc-stem">产品编号</label>
                <div className="pc-code-line">
                  <div className="pc-code-input">
                    <input
                      id="pc-stem"
                      value={d.stem}
                      required
                      maxLength={80}
                      onChange={(e) => update({ manual: true, stem: e.target.value.toUpperCase() })}
                    />
                    <span>-{target || '年份'}</span>
                  </div>
                  <button
                    type="button"
                    className="pc-text"
                    onClick={() => update({ manual: false, format: rule.format, stem: stemFor(rule) })}
                  >
                    恢复自动编号
                  </button>
                </div>
                <Conflict p={conflict} view={view} />
              </div>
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
              <label>
                别名
                <input
                  value={d.alias}
                  maxLength={150}
                  placeholder="其他叫法（选填）"
                  onChange={(e) => update({ alias: e.target.value })}
                />
              </label>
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
            <div className="pc-blank">
              <strong>课程内容</strong>待补充
            </div>
          </>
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
