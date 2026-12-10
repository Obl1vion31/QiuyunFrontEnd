import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type {
  PerformanceDecision,
  DelayResponsibility,
  PerformanceKind,
  PerformancePendingDelivery,
  PerformanceResult,
  PerformanceRow,
  PerformanceRules,
  PerformanceSubmission,
  PerformanceWorkspace,
} from '../db/performance-types';
import { exclusionReasonFor, performanceNeedsReview as needsReview, performanceWasConfirmed } from '../db/performance-review-state';
import { businessDateTime } from '../scripts/business-date';
import PerformanceGradeRange from './PerformanceGradeRange';
import { bindDelayCauseDrag, delayCauseOptions, type DelayCause } from '../scripts/delay-cause-drag';
type InspectorController = ReturnType<typeof import('../scripts/business-inspector').getInspector>;

const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const rates = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 4 });
const kinds: Record<PerformanceKind, string> = {
  promotion: '推广效果',
  non_promotion: '非推广效果',
  delay: '延期核对',
  budget: '投放预算',
};
const promotionComparisons = [
  '高 30% 或以上',
  '高超过 10%，不足 30%',
  '高不超过 10%，到低不足 20%',
  '低 20%，不足 30%',
  '低 30% 或以上',
];
const nonPromotionComparisons = [
  '差超过 10%',
  '差不超过 10%，到好不足 10%',
  '好 10%，不足 20%',
  '好 20% 或以上',
];

const asMoney = (value: number) => currency.format(value);
const wholeMoney = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const asRate = (value: number | null) => value === null ? '—' : rates.format(value);
const signedMoney = (value: number) => (value > 0 ? '+' : value < 0 ? '−' : '') + asMoney(Math.abs(value));
const isQuality = (row: PerformanceRow) => row.kind === 'promotion' || row.kind === 'non_promotion';
const exclusionLabels = {
  no_baseline: '找不到可比较的旧帖',
  history_excluded: '无剩余对照',
  missing_counts: '数据不全',
  missing_history_counts: '数据不全',
  manual: '已手动排除',
  empty_run: '空跑不扣款',
  no_spend: '无有效投放',
};
const unavailableLabels = {
  missing_counts: '数据不全',
  missing_metric: '数据不全',
  after_cutoff: '月初后补录',
};

function reviewStatus(row: PerformanceRow) {
  if (needsReview(row)) return row.missing === true ? '数据不全' : '待处理';
  if (row.status === 'pending') return '等复盘到期';
  if (row.status === 'excluded') {
    const reason = exclusionReasonFor(row);
    return reason ? exclusionLabels[reason] : '未计入绩效';
  }
  if (row.kind === 'budget') {
    if (performanceWasConfirmed(row)) {
      return row.amount > 0 ? '已确认扣款' : '已确认不扣款';
    }
    return row.budgetCheck === 'within_budget' ? '未超预算' : '仅记录花费';
  }
  if (row.kind === 'delay') {
    return performanceWasConfirmed(row)
      ? row.amount > 0 ? '已确认扣款' : '已确认不扣款'
      : row.amount > 0 ? '计入扣款' : '不扣款';
  }
}
const formatMetric = (row: PerformanceRow, value: number) => {
  if (row.kind === 'promotion' || row.kind === 'budget') return asMoney(value);
  if (row.kind === 'non_promotion') return rates.format(value) + '%';
  return rates.format(value);
};

const qualityObserved = (row: PerformanceRow) => exclusionReasonFor(row) === 'missing_counts' ? null : row.observed;
const oldDataIncomplete = (row: PerformanceRow) => exclusionReasonFor(row) === 'missing_history_counts';
const needsSourceData = (row: PerformanceRow) => row.status === 'pending' &&
  (isQuality(row) && row.missing === true || row.kind === 'budget' && Boolean(row.budgetMissing) && !row.budgetOver);
const canAdjust = (row: PerformanceRow) => !needsSourceData(row) && (needsReview(row) ||
  row.kind === 'delay' || performanceWasConfirmed(row) || row.finalRate !== null ||
  (row.comparisonGroups?.length ?? 0) > 1 ||
  Boolean(row.decision?.excludedSourceIds?.length || row.emptyRunEligible));

type OpenRow = (row: PerformanceRow, element: HTMLButtonElement) => void;

function DetailsButton({ row, open, tasks }: { row: PerformanceRow; open: OpenRow; tasks: boolean }) {
  return <button type="button" className="business-action-secondary performance-detail" data-performance-open={row.id}
    data-inspect-id={row.id} aria-controls="performance-review-inspector" aria-expanded={false}
    onClick={event => open(row, event.currentTarget)}>{tasks ? '处理' : '查看详情'}</button>;
}

function RecordedTime({ value, empty = '未留存' }: { value: string | null; empty?: string }) {
  return value ? <time dateTime={value}>{businessDateTime(value)}</time> : <>{empty}</>;
}

function scheduleHref(scheduleId: string, month: string) {
  return '/business/operations-schedule?' + new URLSearchParams({ display: 'ledger', month, row: scheduleId }).toString();
}

function DelayResult({ row, perDelay }: { row: PerformanceRow; perDelay: number }) {
  const delay = row.delay;
  return <>{delay && <span>延期 {delay.days} 天 · </span>}
    <span>{row.status === 'pending' && (delay?.days ?? 0) > 0
      ? '待确认，预计扣 ' + asMoney(delay!.days * perDelay)
      : row.amount > 0 ? '扣 ' + asMoney(row.amount) : '扣款 ¥0'}</span>
  </>;
}

function PendingDeliveries({ entries, frozen }: { entries: PerformancePendingDelivery[]; frozen: boolean }) {
  return <details className="performance-history performance-disclosure" data-performance-deliveries>
    <summary>待交付 ({entries.length}){frozen && <small>终审时</small>}</summary>
    <div className="performance-table-scroll" tabIndex={0} aria-label="待交付帖子">
      <table className="performance-table performance-delivery-table">
        <thead><tr><th scope="col">帖子 / 分类</th><th scope="col">应发</th><th scope="col">发布登记</th><th scope="col">排期</th></tr></thead>
        <tbody>{entries.map(entry => <tr key={entry.scheduleId} data-pending-delivery={entry.scheduleId}>
          <td className="performance-post"><strong>{entry.title}</strong><small>{entry.group}</small></td>
          <td className="performance-number"><RecordedTime value={entry.plannedAt} /></td>
          <td className="performance-number">{entry.actualAt && entry.registeredAt
            ? <><span>定时发布</span><small><RecordedTime value={entry.actualAt} /></small></> : '尚未登记'}</td>
          <td><a className="performance-history-link" href={scheduleHref(entry.scheduleId, entry.scheduleMonth)} target="_blank" rel="noopener">查看排期</a></td>
        </tr>)}</tbody>
      </table>
    </div>
  </details>;
}

function PerformanceRows({ rows, open, tasks = false, perDelay }: {
  rows: PerformanceRow[]; open: OpenRow; tasks?: boolean; perDelay: number;
}) {
  return <ul className="performance-records" aria-label={tasks ? '待处理帖子' : '帖子明细'}>
    {rows.map(row => {
      const observed = isQuality(row) ? qualityObserved(row) : row.observed;
      const result = reviewStatus(row);
      return <li key={row.id} data-performance-row={row.id} data-delay-month={row.delay?.month}>
        <div className="performance-record-post">
          <strong>{row.title}</strong>
          <span>{kinds[row.kind]} · {row.date}{row.delay?.backfill && ' · 往月补登'}</span>
        </div>
        <div className="performance-record-result">
          {row.kind === 'delay' ? <DelayResult row={row} perDelay={perDelay} /> : <>
            {observed !== null && <span>{row.kind === 'budget' ? '花费 ' : row.kind === 'non_promotion' ? '本帖 ' : ''}{formatMetric(row, observed)}{row.kind === 'promotion' ? '/人' : ''}</span>}
            {row.benchmark !== null && <span>同类平均 {formatMetric(row, row.benchmark)}</span>}
            {row.finalRate !== null && <strong>系数 {asRate(row.finalRate)}</strong>}
            {row.kind === 'budget' && row.amount > 0 && <strong>扣 {asMoney(row.amount)}</strong>}
          </>}
          {result && !(row.kind === 'delay' && needsReview(row)) && <span className="performance-record-status" data-attention={tasks || undefined}>{oldDataIncomplete(row) && '旧帖 · '}{result}</span>}
        </div>
        <div className="business-filter performance-record-action"><DetailsButton row={row} open={open} tasks={tasks} /></div>
      </li>;
    })}
  </ul>;
}

function AmountSummary({ result, baseAmount, adjustment }: { result: PerformanceResult; baseAmount: number; adjustment: number }) {
  return <dl className="performance-summary">
    <div><dt>基础服务费</dt><dd>{asMoney(baseAmount)}</dd></div>
    <div><dt>推广绩效</dt><dd>{asMoney(result.promotionAmount)}</dd><span>系数 {asRate(result.promotionRate)}</span></div>
    <div><dt>非推广绩效</dt><dd>{asMoney(result.nonPromotionAmount)}</dd><span>系数 {asRate(result.nonPromotionRate)}</span></div>
    <div><dt>延期扣款</dt><dd>{result.delayAmount ? '−' : ''}{asMoney(result.delayAmount)}</dd></div>
    <div><dt>超支扣款</dt><dd>{result.overspendAmount ? '−' : ''}{asMoney(result.overspendAmount)}</dd></div>
    {adjustment !== 0 && <div><dt>人工调整</dt><dd>{signedMoney(adjustment)}</dd></div>}
  </dl>;
}

function Bands({ comparisons, coefficients, label }: { comparisons: readonly string[]; coefficients: readonly number[]; label: string }) {
  return <table className="performance-bands" aria-label={label}>
    <thead><tr><th scope="col">与同类基准比较</th><th scope="col">系数</th></tr></thead>
    <tbody>{coefficients.map((rate, index) => <tr key={rate}><td>{comparisons[index] ?? '档位 ' + (index + 1)}</td><td>{asRate(rate)}</td></tr>)}</tbody>
  </table>;
}

function readDecision(form: HTMLFormElement, row: PerformanceRow): PerformanceDecision {
  const data = new FormData(form);
  const field = (name: string) => String(data.get(name) ?? '').trim();
  const optionalNumber = (name: string) => field(name) ? Number(field(name)) : undefined;
  const attribution = field('attribution') as PerformanceDecision['attribution'];
  const metric = field('metric') as PerformanceDecision['metric'];
  return {
    note: field('note'),
    confirmed: true,
    ...(row.delay ? {delayBasis:row.delay.basis, ...(row.delay.dayItems ? {delayDayReviews:row.delay.dayItems.map(day=>({
      dayNumber:day.dayNumber,responsibility:field('delayResponsibility'+day.dayNumber) as DelayResponsibility,
      reason:field('delayReason'+day.dayNumber)||day.original.reason,original:day.original,
    }))} : {waivedDelayDays: optionalNumber('waivedDelayDays')})} : {}),
    ...(field('group') ? { group: field('group') } : {}),
    ...(field('decisionEvidence') ? { decisionEvidence: field('decisionEvidence') } : {}),
    ...(metric ? { metric } : {}),
    ...(attribution ? { attribution } : {}),
    ...(isQuality(row) ? {
      excluded: data.has('excluded'),
      excludedSourceIds: data.getAll('excludedSourceIds').map(String),
      ...(row.decision?.trialSourceIds !== undefined ? {trialSourceIds: row.decision.trialSourceIds} : {}),
      rate: data.has('excluded') || data.has('emptyRun') ? undefined : optionalNumber('rate'),
      leadTarget: optionalNumber('leadTarget'),
    } : {}),
    ...(row.kind === 'budget' ? {
      extraAmount: optionalNumber('extraAmount'),
      ...(field('agreementScope') ? { agreementScope: field('agreementScope') } : {}),
    } : {}),
    ...(row.emptyRunEligible ? { emptyRun: data.has('emptyRun') } : {}),
  };
}

const delayResponsibilityNames: Record<string,string> = {self:'运营原因',requester:'需求原因',external:'其他非运营',unknown:'未知'};

type DelayReviewValues = Record<number,{responsibility:string;reason:string}>;
type DelayReviewSummary = {rowId:string;operational:number;unknown:number};
function initialDelayReviewValues(row:PerformanceRow):DelayReviewValues {
  return Object.fromEntries((row.delay?.dayItems??[]).map(day=>{
    const saved=row.decision?.delayDayReviews?.find(item=>item.dayNumber===day.dayNumber);
    return [day.dayNumber,{responsibility:saved?.responsibility??(day.original.responsibility==='unknown'?'':day.original.responsibility??''),reason:saved?.reason??''}];
  }));
}
function summarizeDelayReview(row:PerformanceRow,values:DelayReviewValues):DelayReviewSummary {
  const days=row.delay?.dayItems??[];
  return {rowId:row.id,operational:days.filter(day=>values[day.dayNumber]?.responsibility==='self').length,unknown:days.filter(day=>!values[day.dayNumber]?.responsibility).length};
}
const shortDelayCause: Record<DelayCause, string> = { self: '运营', requester: '需求', external: '其他' };

function DelayDayReviewFields({ row, readOnly = false, onSummaryChange, onDraftChange }: {
  row: PerformanceRow; readOnly?: boolean; onSummaryChange?: (summary: DelayReviewSummary) => void;
  onDraftChange?: () => void;
}) {
  const days = row.delay?.dayItems ?? [];
  const [values, setValues] = useState(() => initialDelayReviewValues(row));
  const current = useRef(values);
  const table = useRef<HTMLTableElement>(null);
  const [range, setRange] = useState<{ first: number; last: number; cause: DelayCause } | null>(null);

  useEffect(() => {
    const target = table.current;
    if (!target || readOnly) return;
    let before = current.current;
    return bindDelayCauseDrag(target, {
      onStart: () => { before = current.current; },
      onRange: (first, last, cause) => {
        setRange({ first, last, cause });
        const previous = current.current;
        const next = { ...previous };
        let changed = false;
        days.forEach((day, index) => {
          const value = previous[day.dayNumber];
          const responsibility = index >= first && index <= last ? cause : before[day.dayNumber].responsibility;
          if (value.responsibility === responsibility) return;
          next[day.dayNumber] = { ...value, responsibility };
          changed = true;
        });
        if (changed) {
          current.current = next;
          setValues(next);
          onSummaryChange?.(summarizeDelayReview(row, next));
          onDraftChange?.();
          target.dispatchEvent(new Event('input', { bubbles: true }));
        }
      },
      onFinish: () => setRange(null),
    });
  }, [days, onDraftChange, onSummaryChange, readOnly, row]);

  const changed = (number: number, key: 'responsibility' | 'reason', value: string) => {
    const next = { ...current.current, [number]: { ...current.current[number], [key]: value } };
    current.current = next;
    setValues(next);
    onSummaryChange?.(summarizeDelayReview(row, next));
  };
  const extendChoice = (event: KeyboardEvent<HTMLTableElement>) => {
    const radio = event.target;
    if (!event.shiftKey || event.key !== 'ArrowDown' && event.key !== 'ArrowUp' ||
      !(radio instanceof HTMLInputElement) || radio.type !== 'radio') return;
    const index = Number(radio.closest<HTMLElement>('[data-delay-index]')?.dataset.delayIndex);
    const nextIndex = index + (event.key === 'ArrowDown' ? 1 : -1);
    const day = days[nextIndex];
    const nextRadio = table.current?.querySelector<HTMLInputElement>(
      '[data-delay-index="' + nextIndex + '"][data-delay-cause="' + radio.value + '"] input',
    );
    if (!day || !nextRadio || nextRadio.matches(':disabled')) return;
    event.preventDefault();
    if (!nextRadio.checked) nextRadio.click();
    nextRadio.focus();
  };

  return <section className="performance-day-review" data-delay-arbitration>
    <div className="performance-day-heading"><h3>逐日核实</h3><span>共 {days.length} 天</span></div>
    {row.decision?.waivedDelayDays !== undefined && row.decision.delayDayReviews === undefined && <p className="performance-legacy-delay">原记录未保存逐日判断。保存本次仲裁后，将按下面的结果更新扣款。</p>}
    <div className="performance-day-scroll"><table ref={table} className="performance-day-table" onKeyDown={readOnly ? undefined : extendChoice}>
      <colgroup><col className="performance-day-period-col"/><col className="performance-day-original-col"/><col className="performance-day-final-col"/><col/></colgroup>
      <thead><tr><th scope="col">延期时段</th><th scope="col">原填写记录</th><th scope="col">最终归属{!readOnly && days.length > 1 && <small className="performance-day-drag-help">按住原因可上下连选</small>}</th><th scope="col">核实备注</th></tr></thead>
      <tbody>{days.map((day,index)=>{
        const value=values[day.dayNumber];
        const adjusted=!!value?.responsibility && (value.responsibility!==day.original.responsibility || !!value.reason.trim()&&value.reason.trim()!==day.original.reason);
        const from=businessDateTime(day.from),through=businessDateTime(day.through),sameDay=from.slice(0,10)===through.slice(0,10);
        return <tr key={day.dayNumber} data-delay-review-day={day.dayNumber} data-adjusted={adjusted||undefined}>
          <th scope="row"><span className="performance-day-period" title={from+' 至 '+through}><small>第{day.dayNumber}天</small><span>{from.slice(5,10)}{!sameDay&&' → '+through.slice(5,10)}</span><small>{from.slice(11)}—{through.slice(11)}</small></span><span className="performance-sr-only">{from} 至 {through}</span></th>
          <td className="performance-day-original"><span>{day.original.responsibility ? delayResponsibilityNames[day.original.responsibility] : '未填写'}</span><p>{day.original.reason || '未填写延期说明'}</p></td>
          <td>{readOnly ? <span>{delayResponsibilityNames[value?.responsibility] ?? '未判断'}</span> : <>
            <div className="performance-day-choices" role="group" aria-label={'第'+day.dayNumber+'天最终归属'}>
              {delayCauseOptions.map(([cause, label]) => <label key={cause} className="performance-day-choice"
                title={label} data-delay-index={index} data-delay-cause={cause}
                data-range={range && index >= range.first && index <= range.last && range.cause === cause || undefined}>
                <input type="radio" name={'delayResponsibility'+day.dayNumber} value={cause} required checked={value.responsibility === cause}
                  aria-label={'第'+day.dayNumber+'天，'+label} onChange={() => changed(day.dayNumber, 'responsibility', cause)} />
                <span aria-hidden="true">{shortDelayCause[cause]}</span>
              </label>)}
            </div>
            {adjusted && <small className="performance-day-adjusted">已调整</small>}
          </>}</td>
          <td>{readOnly ? <p className="performance-day-final-note">{value?.reason || day.original.reason}</p> : <textarea rows={1} name={'delayReason'+day.dayNumber} aria-label={'第'+day.dayNumber+'天核实备注'} value={value?.reason} onChange={event=>changed(day.dayNumber,'reason',event.target.value)} placeholder={day.original.reason ? '沿用原备注' : '填写核实备注'} required={!day.original.reason.trim()} maxLength={500}/>}</td>
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}

function ReviewFields({ row, current, agreementApplies, rules, onDelaySummaryChange, onDelayDraftChange }: {
  row: PerformanceRow; current: PerformanceRow; agreementApplies: boolean; rules: PerformanceRules;
  onDelaySummaryChange?: (summary: DelayReviewSummary) => void;
  onDelayDraftChange?: () => void;
}) {
  const value = row.decision;
  if (row.delay?.dayItems) return <DelayDayReviewFields row={row} onSummaryChange={onDelaySummaryChange} onDraftChange={onDelayDraftChange}/>;
  const rateOptions = row.kind === 'promotion' ? rules.promotionRates : rules.nonPromotionRates;
  const showGroups = (row.comparisonGroups?.length ?? 0) > 1 || Boolean(value?.group);
  const showRate = current.benchmark !== null && current.proposedRate !== null || value?.rate !== undefined;
  const showLeadTarget = row.kind === 'promotion' && (current.promotionCanSetLeadTarget || value?.leadTarget !== undefined);
  const showMetric = row.kind === 'non_promotion';
  const qualityFields = isQuality(row) && <>
    {showRate && <label>本帖绩效系数<select name="rate" defaultValue={value?.rate ?? ''}>
      <option value="">沿用系统结果</option>
      {rateOptions.map(rate => <option key={rate} value={rate}>{asRate(rate)}</option>)}
    </select></label>}
    {showLeadTarget && <label>加档所需的最低留资人数<input name="leadTarget" type="number" min="1" step="1" defaultValue={value?.leadTarget ?? ''} /></label>}
    {(showGroups || showMetric || row.sources.length > 0 || row.finalRate !== null || value?.excluded) &&
      <details className="performance-extra-review">
        <summary>调整比较方式</summary>
        <div className="performance-review-options">
          {showGroups && <label>用哪类旧帖比较<select name="group" defaultValue={value?.group ?? ''}>
            <option value="">沿用帖子分类</option>
            {(row.comparisonGroups ?? []).map(group => <option key={group} value={group}>{group}</option>)}
          </select></label>}
          {showMetric && <label>比较指标<select name="metric" defaultValue={value?.metric ?? 'default'}>
            <option value="default">按帖子分类</option><option value="both">点击率 40%＋3 秒阅读率 60%</option>
            <option value="click">点击率</option><option value="reading">3 秒阅读率</option>
          </select></label>}
          {row.sources.length > 0 && <fieldset className="performance-source-list" aria-label="历史样本明细">
            <legend>对照旧帖</legend>
            {row.sources.map(source => {
              const details = [source.date, source.detail, source.backfilledOn && source.backfilledOn + ' 补录'].filter(Boolean).join(' · ');
              const sample = <span className="performance-reference-copy">{source.label}{details && <small>{details}</small>}</span>;
              if (source.unavailable) return <div key={source.id} className="performance-check performance-unusable-source">
                {sample}<span className="performance-reference-value">{unavailableLabels[source.unavailable]}</span>
              </div>;
              return <label key={source.id} className="performance-check">
                <input type="checkbox" name="excludedSourceIds" aria-label={'排除 ' + source.label}
                  value={source.id} defaultChecked={value?.excludedSourceIds?.includes(source.id)} />
                {sample}<span className="performance-number performance-reference-value">{source.value === null ? '' : formatMetric(row, source.value) + ' · '}排除</span>
              </label>;
            })}
          </fieldset>}
          {(row.finalRate !== null || value?.excluded) && <label className="performance-check"><input name="excluded" type="checkbox" defaultChecked={value?.excluded} />这篇不计绩效</label>}
        </div>
      </details>}
  </>;
  return <>
    {qualityFields}
    {row.delay && <label className="performance-waiver-field">豁免档数
      <input name="waivedDelayDays" type="number" min="0" max={row.delay.days} step="1" required defaultValue={row.delay.waivedDays} />
    </label>}
    {row.kind === 'delay' && !row.delay && <label>延期归责<select name="attribution" defaultValue={value?.attribution ?? ''}>
      <option value="">待核对</option><option value="operator">纯运营责任</option>
      <option value="external">非运营责任</option><option value="mixed">混合责任</option>
    </select></label>}
    {row.kind === 'budget' && <>
      <label>确认的可控超支（元）<input name="extraAmount" type="number" min="0" step="0.01" defaultValue={value?.extraAmount ?? ''} /></label>
      {agreementApplies
        ? <label>协议计入条款<input name="agreementScope" defaultValue={value?.agreementScope ?? ''} maxLength={1000} placeholder="留空时只记录超支金额" /></label>
        : <p className="performance-muted">本月暂无生效协议。核对的超支留作复盘记录。</p>}
    </>}
    {row.emptyRunEligible && <label className="performance-check"><input name="emptyRun" type="checkbox" defaultChecked={value?.emptyRun} />及时停投的空跑</label>}
    {(showLeadTarget || row.kind === 'budget' || row.kind === 'delay' || value?.decisionEvidence) &&
      <label>处理依据<input name="decisionEvidence" required={!!row.delay} defaultValue={value?.decisionEvidence ?? ''} maxLength={1000} placeholder="沟通记录或资料位置" /></label>}
    <label>处理说明<textarea name="note" rows={2} required maxLength={1000} defaultValue={value?.note ?? ''} /></label>
  </>;
}

function SourceLinks({ row, month }: { row: PerformanceRow; month: string }) {
  const schedule = scheduleHref(row.scheduleId, row.scheduleMonth ?? month);
  const promo = row.kind === 'promotion' || row.kind === 'budget';
  const promoHistory = '/business/daily-promotion-review?' + new URLSearchParams({
    view: 'history', from: month + '-01', to: row.date, q: row.title,
  }).toString();
  const promoDaily = '/business/daily-promotion-review?' + new URLSearchParams({ focus: row.scheduleId, date: row.date }) + '#daily-table';
  const nonPromotion = '/business/non-promotion-review?view=' + (row.missing ? 'pending' : 'history');
  return <div className="performance-source-links">
    {row.kind === 'delay' && <a href={schedule}>查看原排期</a>}
    {promo && !row.budgetMissing && <a href={row.missing && row.kind === 'promotion' ? promoDaily : promoHistory}>{row.missing ? '去推广复盘补数据' : '查看投放复盘'}</a>}
    {row.kind === 'non_promotion' && <a href={nonPromotion}>{row.missing ? '去非推广复盘补数据' : '查看非推广复盘'}</a>}
    {(row.budgetMissing === 'test' || row.budgetMissing === 'both') && <a href={promoHistory}>去登记测试预算</a>}
    {(row.budgetMissing === 'total' || row.budgetMissing === 'both') && <a href={schedule}>去登记整帖预算</a>}
  </div>;
}

function RowOverview({ row, month, perDelay, editing, canReview }: {
  row: PerformanceRow; month: string; perDelay: number; editing: boolean; canReview: boolean;
}) {
  const observed = isQuality(row) ? qualityObserved(row) : row.observed;
  const status = reviewStatus(row);
  const rangeKind = row.kind === 'promotion' || row.kind === 'non_promotion' ? row.kind : null;
  const baseline = row.benchmark;
  const details = Boolean(row.group) || row.sources.length > 0 || Boolean(row.decision?.note) || Boolean(row.delay);
  return <section className="performance-observation">
    {row.delay ? <>
      <dl className="performance-observation-grid">
        <div><dt>应发</dt><dd><RecordedTime value={row.delay.plannedAt} /></dd></div>
        <div><dt>实发</dt><dd><RecordedTime value={row.delay.actualAt} empty="尚未登记" /></dd></div>
      </dl>
      <p className="performance-observation-main">{editing ? '延期 ' + row.delay.days + ' 天' : <DelayResult row={row} perDelay={perDelay} />}</p>
    </> : rangeKind && observed !== null && baseline !== null && baseline > 0 && row.finalRate !== null
      ? <PerformanceGradeRange kind={rangeKind} observed={observed} baseline={baseline} applied={row.finalRate} />
      : <div className="performance-observation-values">
      {(observed !== null || row.promotionFacts) && <p className="performance-observation-main">
        {row.promotionFacts && <><span>留资 {row.promotionFacts.leads} 人</span>{(observed !== null || row.promotionFacts.spend > 0) && ' · '}</>}
        {observed !== null
          ? <strong>{row.kind === 'budget' ? '本月花费 ' : row.kind === 'non_promotion' ? '本帖 ' : ''}{formatMetric(row, observed)}{row.kind === 'promotion' ? '/人' : ''}</strong>
          : row.promotionFacts && row.promotionFacts.spend > 0 && <strong>花费 {asMoney(row.promotionFacts.spend)}</strong>}
      </p>}
      {row.benchmark !== null && <p>同类平均 <strong>{formatMetric(row, row.benchmark)}</strong>{row.finalRate !== null && <> · 系数 <strong>{asRate(row.finalRate)}</strong></>}</p>}
      {row.kind === 'budget' && row.amount > 0 && <p>本月扣款 <strong>{asMoney(row.amount)}</strong></p>}
    </div>}
    {status && <p>{oldDataIncomplete(row) && '旧帖 · '}{status}</p>}
    {canReview && needsReview(row) && (row.warning || row.missing && row.note) && <p className="performance-warning">{row.warning ?? row.note}</p>}
    <SourceLinks row={row} month={month} />
    {details && (!editing || !isQuality(row)) && <details className="performance-raw">
      <summary>原始记录</summary>
      <dl className="performance-observation-grid">
        {row.group && <div className="performance-observation-context"><dt>帖子分类</dt><dd>{row.group}</dd></div>}
        {row.kind === 'non_promotion' && observed !== null && <div className="performance-observation-context">
          <dt>比较指标</dt><dd>{row.metric.replace(/（%）$/, '')}</dd>
        </div>}
        {row.delay && <>
          <div><dt>登记时间</dt><dd><RecordedTime value={row.delay.registeredAt} /></dd></div>
          <div><dt>归属月份</dt><dd>{row.delay.month}{row.delay.backfill && ' · 往月补登'}</dd></div>
          <div><dt>截止时间</dt><dd><RecordedTime value={row.delay.cutoffAt} /></dd></div>
          <div><dt>超过截止点</dt><dd>{row.delay.lateMinutes >= 60 && Math.floor(row.delay.lateMinutes / 60) + ' 小时 '}{row.delay.lateMinutes % 60 || row.delay.lateMinutes < 60 ? (row.delay.lateMinutes % 60) + ' 分钟' : ''}</dd></div>
        </>}
      </dl>
      {row.observationDetail && <p>{row.observationDetail}</p>}
      {row.sources.length > 0 && <ul>{row.sources.map(source => <li key={source.id}>
        {source.label}{source.date && ' · ' + source.date}
        {source.unavailable ? ' · ' + unavailableLabels[source.unavailable] : source.value === null ? '' : ' · ' + formatMetric(row, source.value)}
        {source.excluded && ' · 已排除'}
        {source.detail && <small>{source.detail}{source.backfilledOn && ' · ' + source.backfilledOn + ' 补录'}</small>}
      </li>)}</ul>}
      {row.decision?.note && <p>处理说明　{row.decision.note}</p>}
      {row.decision?.decisionEvidence && <p>处理依据　{row.decision.decisionEvidence}</p>}
      {row.decision?.agreementScope && <p>协议条款　{row.decision.agreementScope}</p>}
      {!editing && row.delay?.dayItems && row.decision?.delayDayReviews && <DelayDayReviewFields key={row.id} row={row} readOnly />}
    </details>}
  </section>;
}

export default function BusinessPerformance({ initial, initialView, children }: {
  initial: PerformanceWorkspace;
  initialView: string;
  children: ReactNode;
}) {
  const [workspace, setWorkspace] = useState(initial);
  const [view, setView] = useState(initialView);
  const [kind, setKind] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [surface, setSurface] = useState<HTMLElement | null>(null);
  const [proposal, setProposal] = useState<PerformanceWorkspace | null>(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeError, setNoticeError] = useState(false);
  const [detailMessage, setDetailMessage] = useState('');
  const clearDetailPreview = useCallback(() => {
    setProposal(null);
    setDetailMessage('');
  }, []);
  const [arbitrationSummary,setArbitrationSummary]=useState<DelayReviewSummary|null>(null);
  const [agreementMessage, setAgreementMessage] = useState('');
  const [agreementError, setAgreementError] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const reviewForm = useRef<HTMLFormElement>(null);
  const agreementForm = useRef<HTMLFormElement>(null);
  const controller = useRef<InspectorController | null>(null);
  const lock = useRef(false);
  const request = useRef<AbortController | null>(null);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const row = (selected ? workspace.rows.find(item => item.id === selected) : undefined) ?? null;
  const proposedRow = proposal?.rows.find(item => item.id === selected);
  const observation = proposedRow ?? row;
  const historical = workspace.viewingVersion !== undefined;
  const canEdit = workspace.canReview && !historical && workspace.status === 'draft';
  const { rules } = workspace;
  const editableRow = canEdit && row && canAdjust(row) ? row : null;
  const editingRow = Boolean(editableRow && editing);
  const daySummary = row?.delay?.dayItems && editingRow
    ? arbitrationSummary?.rowId === row.id ? arbitrationSummary : summarizeDelayReview(row, initialDelayReviewValues(row))
    : null;
  const showInspectorFooter = Boolean(editableRow || detailMessage || proposal?.result && workspace.result);
  useEffect(() => {
    if (surface) surface.dataset.dailyDelay = String(editingRow && Boolean(row?.delay?.dayItems));
  }, [surface, editingRow, row?.id]);
  const pending = canEdit ? workspace.rows.filter(needsReview) : [];
  const filtered = kind === 'all' ? pending : pending.filter(item => item.kind === kind);
  const staffLabel = workspace.staffOptions.find(item => item.id === workspace.staff)?.label;
  const agreementState = workspace.agreementApplies ? '协议已生效' : workspace.agreement ? '协议待生效' : '按试算规则';
  const monthHref = (version?: number) => {
    const query = new URLSearchParams({ month: workspace.month });
    if (workspace.canReview && workspace.staff) query.set('staff', workspace.staff);
    if (version !== undefined) query.set('version', String(version));
    return '/business/performance?' + query.toString();
  };

  useEffect(() => {
    const panel = document.getElementById('performance-review-inspector');
    if (!panel) return;
    const lifecycle = new AbortController();
    void import('../scripts/business-inspector').then(({ getInspector }) => {
      if (lifecycle.signal.aborted) return;
      controller.current = getInspector(panel, {
        localParameters: ['view'],
        render: id => {
          setSelected(id);
          const nextRow = workspaceRef.current.rows.find(item => item.id === id);
          const fromTasks = new URL(location.href).searchParams.get('view') === 'review';
          setEditing(Boolean(fromTasks && nextRow && needsReview(nextRow) && canAdjust(nextRow)));
          setArbitrationSummary(null);
          setProposal(null);
          setDetailMessage('');
        },
        select: id => {
          setSelected(id);
          if (id === null) {setEditing(false);setProposal(null);setArbitrationSummary(null);}
          root.current?.querySelectorAll<HTMLButtonElement>('[data-inspect-id]').forEach(button => {
            button.setAttribute('aria-expanded', String(button.dataset.inspectId === id));
          });
        },
        onContextChange: url => {
          const next = url.searchParams.get('view');
          setView(next === 'rules' || next === 'review' && workspaceRef.current.canReview && workspaceRef.current.viewingVersion === undefined ? next : 'monthly');
        },
      });
      setSurface(panel);
    });
    const discardAgreement = () => {
      const form = agreementForm.current;
      form?.reset();
      if (form) form.dataset.dirty = 'false';
    };
    document.addEventListener('business:navigation-discard', discardAgreement);
    return () => {
      lifecycle.abort();
      request.current?.abort();
      document.removeEventListener('business:navigation-discard', discardAgreement);
    };
  }, []);

  useEffect(() => {
    const id = new URL(location.href).searchParams.get('review');
    if (!surface || !id || !workspaceRef.current.rows.some(item => item.id === id)) return;
    const posts = root.current?.querySelector<HTMLDetailsElement>('[data-performance-posts]');
    if (posts && new URL(location.href).searchParams.get('view') !== 'review') posts.open = true;
    controller.current?.open(id, null, false);
  }, [surface]);

  useEffect(() => {
    const page = root.current;
    if (!page) return;
    const viewInputs = page.querySelectorAll<HTMLInputElement>('input[name=performanceView]');
    viewInputs.forEach(input => { input.checked = input.value === view; });
    if (agreementForm.current && view !== 'rules' && agreementForm.current.dataset.dirty !== 'true') setAgreementMessage('');
    const switchView = (event: Event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || input.name !== 'performanceView') return;
      const next = input.value;
      const go = () => controller.current ? controller.current.setLocalParameter('view', next) : setView(next);
      if (agreementForm.current?.dataset.dirty !== 'true') return go();
      viewInputs.forEach(choice => { choice.checked = choice.value === view; });
      void window.businessConfirm('有尚未保存的协议修改，是否放弃？').then(accepted => {
        if (!accepted) return;
        agreementForm.current?.reset();
        if (agreementForm.current) agreementForm.current.dataset.dirty = 'false';
        document.documentElement.dataset.unsaved = 'false';
        go();
      });
    };
    // The shared Astro switch is static HTML inside the React island.
    page.addEventListener('change', switchView);
    return () => page.removeEventListener('change', switchView);
  }, [view]);

  const requestWorkspace = async (payload: PerformanceSubmission) => {
    const operation = new AbortController();
    request.current = operation;
    const response = await fetch('/api/performance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Business-Feedback': 'local' },
      body: JSON.stringify(payload),
      signal: operation.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || '暂未保存，请核对输入后重试。');
    if (!data.workspace && typeof data.month !== 'string') throw new Error('未取得最新核算结果，请重新打开本月。');
    return (data.workspace ?? data) as PerformanceWorkspace;
  };

  const open = (item: PerformanceRow, element: HTMLButtonElement) => controller.current?.open(item.id, element);
  const base = { month: workspace.month, staff: workspace.staff, revision: workspace.revision, basis: workspace.basis };

  const review = async (action: 'preview' | 'save') => {
    const form = reviewForm.current;
    if (!row || !form || !editingRow || lock.current || !form.reportValidity()) return;
    lock.current = true;
    const generation = controller.current?.generation;
    const stillOpen = () => generation === controller.current?.generation && controller.current?.selected === row.id;
    setBusy(action);
    setDetailMessage('');
    try {
      const decision = readDecision(form, row);
      const decisions = { ...workspace.decisions, [row.id]: decision };
      if (action === 'preview' || !proposal) {
        const projected = await requestWorkspace({ ...base, action: 'preview', decisions });
        if (!stillOpen()) return;
        setProposal(projected);
        if (action === 'preview') return;
        if (workspace.result && projected.result && projected.result.total !== workspace.result.total) {
          const change = projected.result.total - workspace.result.total;
          const observed = asMoney(workspace.result.total) + ' → ' + asMoney(projected.result.total) + '（' + signedMoney(change) + '）';
          if (!await window.businessConfirm('本月试算 ' + observed, { title: '保存调整', confirmLabel: '确认保存', cancelLabel: '继续编辑' })) return;
        }
      }
      const next = await requestWorkspace({ ...base, action: 'save', decisions });
      setWorkspace(next);
      setNoticeError(false);
      setNotice('处理结果已保存。');
      if (stillOpen()) {
        controller.current?.setClean();
        controller.current?.close();
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      const message = error instanceof Error ? error.message : '核对失败，请重试。';
      if (stillOpen()) setDetailMessage(message);
      else if (action === 'save') {
        setNoticeError(true);
        setNotice(message);
      }
    } finally {
      lock.current = false;
      setBusy('');
    }
  };

  const changeStatus = async (action: 'finalize' | 'reopen') => {
    if (historical || lock.current) return;
    lock.current = true;
    try {
      const accepted = await window.businessConfirm(
        action === 'finalize' ? '确认后保存本月规则、依据和核算结果。' : '新一版可继续核对，已确认结果保留到新版本确认。',
        { title: action === 'finalize' ? '确认本月结果' : '更正本月', confirmLabel: action === 'finalize' ? '确认本月' : '开始更正', cancelLabel: '取消' },
      );
      if (!accepted) return;
      setBusy(action);
      const next = await requestWorkspace({ ...base, action, ...(action === 'finalize' ? { decisions: workspace.decisions } : {}) });
      setWorkspace(next);
      setNoticeError(false);
      setNotice(action === 'finalize' ? '本月已确认。' : '已打开本月更正。');
    } catch (error) {
      setNoticeError(true);
      setNotice(error instanceof Error ? error.message : '操作失败，请重试。');
    } finally {
      lock.current = false;
      setBusy('');
    }
  };

  const saveAgreement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit || lock.current) return;
    lock.current = true;
    setBusy('agreement');
    setAgreementMessage('');
    setAgreementError(false);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const next = await requestWorkspace({ month: workspace.month, staff: workspace.staff, revision: workspace.revision, action: 'agreement', agreement: {
        effectiveMonth: String(data.get('effectiveMonth') ?? ''),
        reference: String(data.get('reference') ?? '').trim(),
      } });
      form.dataset.dirty = 'false';
      document.documentElement.dataset.unsaved = 'false';
      setWorkspace(next);
      setAgreementMessage('协议记录已保存。');
    } catch (error) {
      setAgreementError(true);
      setAgreementMessage(error instanceof Error ? error.message : '保存失败，请核对后重试。');
    } finally {
      lock.current = false;
      setBusy('');
    }
  };

  return <div ref={root} className="performance-page" data-performance-workspace data-performance-ready={!!surface}>
    <div className="performance-context">
      <form action="/business/performance" method="get" className="business-filter performance-filters" data-performance-filter>
        <input type="hidden" name="view" value={view} />
        <label>核算月份<input type="month" name="month" defaultValue={workspace.month} required /></label>
        {workspace.canReview && workspace.staffOptions.length > 0 && <label>人员<select name="staff" defaultValue={workspace.staff}>
          {workspace.staffOptions.map(staff => <option key={staff.id} value={staff.id}>{staff.label}</option>)}
        </select></label>}
        <button type="submit" className="business-action-secondary">查看</button>
      </form>
      {children}
    </div>
    {historical && <div className="performance-version-context">
      <span>历史记录 <strong>第 {workspace.viewingVersion} 版</strong></span>
      <a className="performance-history-link" data-performance-current href={monthHref()}>返回本月核算</a>
    </div>}
    {notice && <p className="performance-receipt" data-error={noticeError || undefined} role={noticeError ? 'alert' : 'status'}>{notice}</p>}
    {workspace.scopeNote && <p className="performance-scope">{workspace.scopeNote}</p>}
    <section className="performance-surface" hidden={view !== 'monthly'} aria-labelledby="performance-monthly-heading">
      <header className="performance-section-head performance-month-head">
        <div>
          <h1 id="performance-monthly-heading">{workspace.month}{staffLabel ? ' · ' + staffLabel : ''}</h1>
          {workspace.result && <div className="performance-month-result">
            <span>{workspace.status === 'confirmed' ? '本月已确认金额' : '本月试算'}</span>
            <strong data-performance-total>{asMoney(workspace.result.total)}</strong>
            {workspace.result.zeroDelivery && <span>零交付</span>}
            {canEdit && <span className="performance-month-pending" data-performance-pending>待处理 {pending.length} 条</span>}
          </div>}
        </div>
        {workspace.result && workspace.canReview && !historical && workspace.staff && <div className="business-filter performance-actions">
          {workspace.status === 'confirmed'
            ? <button type="button" className="business-action-secondary" disabled={!!busy} onClick={() => void changeStatus('reopen')}>更正本月</button>
            : pending.length > 0
              ? <button type="button" className="business-action-primary" data-performance-goto-review
                onClick={() => controller.current ? controller.current.setLocalParameter('view', 'review') : setView('review')}>去处理</button>
              : <button type="button" className="business-action-primary" data-performance-finalize disabled={!workspace.canFinalize || !!busy} onClick={() => void changeStatus('finalize')}>{busy === 'finalize' ? '正在确认…' : '确认本月结果'}</button>}
        </div>}
        {workspace.result && canEdit && !pending.length && !workspace.canFinalize && <p className="performance-month-note">本月结束后可以确认。</p>}
      </header>
      {workspace.result ? <>
        <details className="performance-history performance-disclosure" data-performance-amounts>
          <summary>金额明细</summary>
          <AmountSummary result={workspace.result} baseAmount={rules.baseAmount}
            adjustment={workspace.proposedResult ? workspace.result.total - workspace.proposedResult.total : 0} />
        </details>
        <details className="performance-history performance-disclosure" data-performance-posts>
          <summary>帖子明细 ({workspace.rows.length})</summary>
          {workspace.rows.length ? <PerformanceRows rows={workspace.rows} open={open} perDelay={rules.perDelay} />
            : <p className="performance-empty">本月暂无帖子明细。</p>}
        </details>
        {!!workspace.pendingDeliveries?.length &&
          <PendingDeliveries entries={workspace.pendingDeliveries} frozen={workspace.status === 'confirmed'} />}
      </> : <p className="performance-empty">{workspace.canReview ? '请选择有绩效记录的人员。' : '本月暂无已确认的核算结果。'}</p>}
    </section>
    {workspace.canReview && !historical && <section className="performance-surface" hidden={view !== 'review'} aria-labelledby="performance-review-heading">
      <header className="performance-section-head">
        <div><h1 id="performance-review-heading">待处理 ({pending.length})</h1><p>{workspace.month}{staffLabel ? ' · ' + staffLabel : ''}</p></div>
        {pending.length > 0 && <label className="performance-kind-filter">事项<select value={kind} onChange={event => setKind(event.target.value)}>
          <option value="all">全部事项</option>{Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>}
      </header>
      {filtered.length ? <PerformanceRows rows={filtered} open={open} tasks perDelay={rules.perDelay} />
        : <p className="performance-empty">{pending.length ? '这类事项目前无需处理。' : '本月没有需要你处理的事项。'}</p>}
    </section>}
    <section className="performance-surface" hidden={view !== 'rules'} aria-labelledby="performance-rules-heading">
      <header className="performance-section-head">
        <div><h1 id="performance-rules-heading">适用规则</h1><p>{workspace.month}{staffLabel ? ' · ' + staffLabel : ''} · <span data-performance-rules-version>规则第 {rules.version} 版</span></p></div>
        <span className="performance-status" data-status={workspace.agreementApplies ? 'ready' : 'pending'}>{agreementState}</span>
      </header>
      <div className="performance-rules">
        <div className="performance-agreement">
          <h2>协议记录</h2>
          <p>{workspace.agreement ? '补充协议生效月份 ' + workspace.agreement.effectiveMonth : '暂未登记补充协议。'}</p>
          {!workspace.agreementApplies && <p>本月实付按{rules.priorAgreementLabel}确认。</p>}
          {workspace.agreement && !canEdit && <p className="performance-agreement-reference">{workspace.agreement.reference}</p>}
          {canEdit && workspace.staff && <form ref={agreementForm} className="business-form performance-form" data-performance-agreement data-guard-local-history onSubmit={saveAgreement}
            onInput={() => {
              if (agreementForm.current) agreementForm.current.dataset.dirty = 'true';
              document.documentElement.dataset.unsaved = 'true';
            }}>
            <div className="performance-fields">
              <label>协议生效月份<input type="month" name="effectiveMonth" required defaultValue={workspace.agreement?.effectiveMonth ?? '2027-01'} /></label>
              <label>协议依据<input name="reference" required maxLength={1000} defaultValue={workspace.agreement?.reference ?? ''} placeholder="签署编号或存档位置" /></label>
            </div>
            <div className="performance-actions">
              <button type="submit" className="business-action-secondary" disabled={!!busy}>{busy === 'agreement' ? '正在保存…' : '保存协议记录'}</button>
              {agreementMessage && <output role={agreementError ? 'alert' : 'status'} className={agreementError ? 'performance-error' : ''}>{agreementMessage}</output>}
            </div>
          </form>}
        </div>
        <section>
          <h2>核算口径</h2>
          <ul className="performance-rule-list">
            <li>基础服务费 {wholeMoney.format(rules.baseAmount)} 元。达标推广 {wholeMoney.format(rules.promotionBase)} 元，达标非推广 {wholeMoney.format(rules.nonPromotionBase)} 元。实付按生效协议。</li>
            {rules.delayByPublication
              ? <><li>超过生效排期 2 小时后，延期按每连续 24 小时一档计，首档从超过截止时起算。每档 {wholeMoney.format(rules.perDelay)} 元，由主管逐日核实，运营原因计入扣款。</li>
                <li>实发登记后整笔归实发月。实发月已封存才补登的，归补登月。未发或未登记的留在待交付。</li></>
              : <li>纯运营责任延期每篇 {wholeMoney.format(rules.perDelay)} 元。按首次成立月份计入，跨月持续只计一次。</li>}
            <li>同类基准取此前三个完整月，按学科、用途、阶段和观察天数核对。单篇无可比历史时不入平均，整类无可比对象时按 1.0 试算。</li>
            {rules.version >= 8 && <li>历史点击率用总阅读量除以总曝光量。3 秒阅读率按同口径阅读量加权。旧帖数据不全时跳过。</li>}
            {workspace.month === rules.trialReferenceMonth && !workspace.agreementApplies && <li>{rules.version >= 8
              ? '本月试算自动纳入同类、同常规复盘节点且观察天数最多差一天的有效历史。月初锁定后的补录单独标明。'
              : '本月可核对同类、同节点且观察天数最多差一天的非推广历史。补登单独标明，主管选用并说明后才参与试算。'}</li>}
            <li>推广用实际留资成本，达到约定有效留资人数才加档。普通帖和成功案例用点击率 40% 与 3 秒阅读率 60%，讲义帖先看 3 秒阅读率。</li>
            {rules.version >= 4 && <li>当日或次日安排首次开始测试时，填写实际测试预算。同一原帖恢复或重测沿用已登记的测试预算。持续复盘帖在发布登记时填写整帖总预算。{rules.version === 4 ? '单独的放量预算选填。' : '放量共用整帖预算。'}</li>}
            {rules.promotionBudgets && (rules.requiresBudgetEntry
              ? <li>开始测试时填写实际预算。纯推广帖参考 {wholeMoney.format(rules.promotionBudgets.pureTesting)} 元，推广后持续复盘帖参考 {wholeMoney.format(rules.promotionBudgets.continuousTesting)} 元。持续复盘帖在发布登记时填写整帖总预算，参考 {wholeMoney.format(rules.promotionBudgets.continuousTotal)} 元。</li>
              : <li>纯推广帖测试预算 {wholeMoney.format(rules.promotionBudgets.pureTesting)} 元。推广后持续复盘帖测试预算 {wholeMoney.format(rules.promotionBudgets.continuousTesting)} 元、整帖预算 {wholeMoney.format(rules.promotionBudgets.continuousTotal)} 元。系统自动应用。</li>)}
            <li>测试消耗最多可比已填预算高 20%。{rules.version >= 5 ? '已设整帖预算的帖子受整帖余额约束。' : '同时有整帖总额或独立放量额度时，受相应余额约束。'}</li>
          </ul>
        </section>
        <div className="performance-fields">
          <section><h2>推广留资成本</h2><Bands comparisons={promotionComparisons} coefficients={rules.promotionRates} label="推广绩效档位" /></section>
          <section><h2>非推广效果</h2><Bands comparisons={nonPromotionComparisons} coefficients={rules.nonPromotionRates} label="非推广绩效档位" /></section>
        </div>
      </div>
    </section>
    {view === 'monthly' && workspace.history.length > 0 && <details className="performance-surface performance-history" open={historical || undefined}>
      <summary>历史版本 ({workspace.history.length} 版)</summary>
      <ul>{workspace.history.map(version => <li key={version.version}>
        <a className="performance-history-link" href={monthHref(version.version)} data-performance-version={version.version}
          aria-current={workspace.viewingVersion === version.version ? 'page' : undefined}>第 {version.version} 版</a>
        <span>{businessDateTime(version.confirmedAt)}</span>
        <span>{version.reviewedBy}</span><strong className="performance-number">{asMoney(version.total)}</strong>
      </li>)}</ul>
    </details>}
    {surface && createPortal(<>
      <header>
        <div><h2 id="performance-review-inspector-title" title={row?.title}>{row?.title ?? '绩效详情'}</h2>
          {row && <p>{kinds[row.kind]} · {row.date}</p>}
        </div>
        <button type="button" aria-label="关闭详情" data-close-inspector>×</button>
      </header>
      <div data-inspector-body className="performance-inspector-body">
        {observation && <RowOverview row={observation} month={workspace.month} perDelay={rules.perDelay} editing={editingRow} canReview={workspace.canReview} />}
        {row && editingRow && <form key={row.id} ref={reviewForm} className="business-form performance-form" id="performance-review" onSubmit={event => {
          event.preventDefault();
          void review('save');
        }} onChange={event => {
          if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) {
            if (['group', 'metric', 'excludedSourceIds'].includes(event.target.name)) {
              const rate = reviewForm.current?.elements.namedItem('rate');
              if (rate instanceof HTMLSelectElement) rate.value = '';
            }
          }
          clearDetailPreview();
        }}>
          <fieldset className="performance-review-edit" disabled={!!busy}>
            <ReviewFields row={row} current={proposedRow ?? row} agreementApplies={workspace.agreementApplies}
              rules={rules} onDelaySummaryChange={setArbitrationSummary} onDelayDraftChange={clearDetailPreview} />
          </fieldset>
        </form>}
      </div>
      {showInspectorFooter && <footer className="business-inspector-actions performance-inspector-actions">
        <div className="performance-inspector-feedback">
          {daySummary&&<div className="performance-day-summary" aria-live="polite">
            <div><span>本帖预计扣款</span> <strong data-arbitration-amount>{asMoney(daySummary.operational*rules.perDelay)}</strong></div>
            <p>运营 <strong data-arbitration-operational>{daySummary.operational}</strong> 天<span> · </span>非运营 <strong>{(row?.delay?.dayItems?.length??0)-daySummary.operational-daySummary.unknown}</strong> 天{daySummary.unknown>0&&<><span> · </span>待核实 <strong>{daySummary.unknown}</strong> 天</>}</p>
            <small>运营责任每日 {wholeMoney.format(rules.perDelay)} 元</small>
          </div>}
          {detailMessage && <p role="alert" className="performance-error">{detailMessage}</p>}
          {proposal?.result && workspace.result && <p role="status" data-performance-preview>
            {row?.delay?.dayItems&&<span>本月试算</span>}<strong>{asMoney(workspace.result.total)} → {asMoney(proposal.result.total)}</strong>
            <span>{'（' + signedMoney(proposal.result.total - workspace.result.total) + '）'}</span>
          </p>}
        </div>
        {editableRow && !editingRow && <button type="button" className="business-action-secondary" data-performance-edit onClick={() => {
          setEditing(true);
          requestAnimationFrame(() => reviewForm.current?.querySelector<HTMLElement>('select, input, textarea')?.focus());
        }}>{needsReview(editableRow) ? '处理这项' : '调整'}</button>}
        {editingRow && row && <div className="performance-actions">
          <button type="button" className="business-action-secondary" disabled={!!busy} onClick={() => void review('preview')}>{busy === 'preview' ? '正在预览…' : '预览金额'}</button>
          <button type="submit" form="performance-review" className="business-action-primary" disabled={!!busy}>{busy === 'save' ? '正在保存…' : row.delay?.dayItems ? '保存责任' : '保存处理结果'}</button>
        </div>}
      </footer>}
    </>, surface)}
  </div>;
}
