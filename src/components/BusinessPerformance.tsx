import '../styles/business-record-disclosure.css';
import { beginSubmission, beginWrite, showReceipt } from '../scripts/business-write';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type {
  BudgetDeductionDecision,
  PerformanceDecision,
  PerformanceBudgetComparison,
  DelayResponsibility,
  PerformanceKind,
  PerformancePendingDelivery,
  PerformanceResult,
  PerformanceRow,
  PerformanceRules,
  PerformanceSource,
  PerformanceSubmission,
  PerformanceWorkspace,
} from '../db/performance-types';
import { budgetDecisionFor, effectiveDelayResponsibility, exclusionReasonFor, performanceNeedsReview as needsReview, performanceResultToConfirm, performanceWasConfirmed } from '../db/performance-review-state';
import { monthWeeks } from '../db/monthly-plan-types';
import { businessDateTime } from '../scripts/business-date';
import PerformanceGradeRange from './PerformanceGradeRange';
import WeeklyCardDetails from './WeeklyCardDetails';
import { bindDelayCauseDrag, delayCauseOptions, type DelayCause } from '../scripts/delay-cause-drag';
type InspectorController = ReturnType<typeof import('../scripts/business-inspector').getInspector>;
const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const rates = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 4 });
const kinds: Record<PerformanceKind, string> = {
  promotion: '推广效果',
  non_promotion: '非推广效果',
  delay: '延期核对',
  budget: '投放预算核对',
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

function reviewStatus(row: PerformanceRow, frozen: boolean, canConfirm = false) {
  if (row.status === 'excluded') {
    const reason = exclusionReasonFor(row);
    return reason ? exclusionLabels[reason] : '未计入绩效';
  }
  if (!isQuality(row)) return undefined;
  if (row.status === 'pending') return row.missing === true ? '数据不全' : '等复盘到期';
  if (row.finalRate !== null) {
    if (frozen || row.resultConfirmation) return '已确认';
    if (performanceWasConfirmed(row)) return '已调整';
    if (canConfirm) return '待确认';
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
const canAdjust = (row: PerformanceRow) => row.budgetRun?.reviewable !== false && !needsSourceData(row) && (needsReview(row) ||
  row.kind === 'delay' || row.budgetOver || performanceWasConfirmed(row) || row.finalRate !== null ||
  (row.comparisonGroups?.length ?? 0) > 1 ||
  Boolean(row.decision?.excludedSourceIds?.length || row.emptyRunEligible));

type RowAction = (row: PerformanceRow, element: HTMLButtonElement) => void;
type ConfirmationError = {rowId: string; message: string};

function DetailsButton({ row, open, titleId }: { row: PerformanceRow; open: RowAction; titleId?: string }) {
  return <button type="button" id={titleId} className={titleId ? 'performance-record-title' : 'business-action-secondary performance-detail'}
    data-performance-open={titleId ? undefined : row.id} data-performance-title-open={titleId ? row.id : undefined}
    data-inspect-id={row.id} aria-controls="performance-review-inspector" aria-expanded={false}
    onClick={event => open(row, event.currentTarget)}>{titleId ? row.title : '查看详情'}</button>;
}

function RecordedTime({ value, empty = '未留存' }: { value: string | null; empty?: string }) {
  return value ? <time dateTime={value}>{businessDateTime(value)}</time> : <>{empty}</>;
}

function scheduleHref(scheduleId: string, month: string) {
  return '/business/operations-schedule?' + new URLSearchParams({ display: 'ledger', month, row: scheduleId }).toString();
}

function DelayResult({ row, frozen }: { row: PerformanceRow; frozen: boolean }) {
  const delay = row.delay;
  return <>
    {delay && <span>延期 {delay.days} 天 · </span>}
    <span>{frozen ? '扣款 ' : '试算扣款 '}{asMoney(row.amount)}</span>
    {!!delay?.unassignedDays && <span className="performance-record-status" data-attention> · {delay.unassignedDays} 天未填归属</span>}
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

const budgetCoverageLabels = {
  no_effective_budget: '当时无生效预算',
  scaling_without_limit: '放量无单独额度',
  partial: '部分花费无适用上限',
};
const budgetMissingLabels = {
  test: '测试预算待补',
  total: '整帖预算待补',
  both: '测试和整帖预算待补',
};

function budgetCoverageLabel(row: PerformanceRow) {
  if (row.budgetMissing) return budgetMissingLabels[row.budgetMissing];
  if (row.budgetRun) return;
  if (row.budgetCoverage) return budgetCoverageLabels[row.budgetCoverage];
  if (row.budgetCheck === 'record_only' && (row.observed ?? 0) > 0) {
    return row.budgetFacts ? '部分花费无适用上限' : '没有留存适用额度';
  }
}

function budgetEndLabel(row: PerformanceRow) {
  const {budgetRun, promotionPeriod} = row;
  if (!budgetRun || !promotionPeriod) return;
  if (budgetRun.previousReviewMonth) return '已在 ' + budgetRun.previousReviewMonth + ' 复盘';
  if (!promotionPeriod.endedOn) return '推广未结束';
  const ended = promotionPeriod.outcome?.endsWith('discarded') ? ' 淘汰' : ' 结束';
  if(!budgetRun.reviewable&&row.budgetCheck==='record_only')return promotionPeriod.endedOn+ended+' · 历史月份不扣款';
  return promotionPeriod.endedOn + ended + (budgetRun.reviewable ? '' : ' · 计入 ' + promotionPeriod.endedOn.slice(0, 7));
}

function budgetBalance(row: PerformanceRow) {
  const run = row.budgetRun;
  const cap = run?.totalLimit ?? run?.referenceLimit;
  if (!run || cap == null) return;
  const balance = Math.round((cap - run.total) * 100) / 100;
  return {caption:balance < 0 ? '超出整帖上限' : balance === 0 ? '整帖已到上限' : '整帖余额', balance};
}

function overspendLabel(row: PerformanceRow) {
  const facts = row.budgetFacts;
  if (!facts?.overspend) return '超支';
  const {test, total} = facts;
  if (test && (!total || total.spent <= total.limit) &&
    Math.round((test.spent - test.limit) * 100) === Math.round(facts.overspend * 100)) return '测试超支';
  return total && (!test || test.spent <= test.limit) && total.spent > total.limit ? '超出整帖上限' : '超支';
}

const budgetColumns = ['核算项目','预算','上限','实际花费','核对结果'];

function BudgetRecordResult({ row }: { row: PerformanceRow }) {
  const {budgetRun:run, budgetFacts:facts} = row;
  const coverage = budgetCoverageLabel(row);
  const tests = run?.testRounds ?? (facts?.test ? [facts.test] : []);
  const lines: Array<PerformanceBudgetComparison & {label:string;plan?:number}> = tests.map((test, index) => ({
    ...test, label: tests.length === 1 ? '测试' : '第 ' + (index + 1) + ' 轮测试',
  }));
  const limit = run?.totalLimit ?? run?.referenceLimit ?? facts?.total?.limit;
  const total = facts?.total?.spent ?? run?.total;
  if (limit != null && total != null) lines.push({
    label:'整帖', plan:run?.totalPlan ?? run?.referencePlan ?? undefined, limit, spent:total,
    date:facts?.total?.date ?? row.date, excess:facts?.total?.excess,
  });

  const overCount = lines.filter(item => item.excess).length;
  // 每个上限各自核对。整帖决定使用服务端去重后的金额，不能把两栏相加。
  const showNet = (facts?.overspend ?? 0) > 0 &&
    (overCount !== 1 || !!run?.previousDeduction);
  return <div className="performance-budget-lines">
    {lines.map((item, index) => {
      const excess = item.excess;
      const above = excess != null && excess > 0;
      const within = excess === 0 && item.spent <= item.limit;
      return <div className="performance-budget-line" key={index}>
        <span data-label={budgetColumns[0]}>{item.label}</span>
        <span data-label={budgetColumns[1]}>{item.plan == null ? '未留存' : asMoney(item.plan)}</span>
        <span data-label={budgetColumns[2]}>{asMoney(item.limit)}</span>
        <strong data-label={budgetColumns[3]}>{asMoney(item.spent)}</strong>
        <span className="performance-budget-verdict" data-label={budgetColumns[4]} data-tone={above ? 'over' : within ? 'within' : undefined}>
          {above ? '超出 ' + asMoney(excess) : within ? (lines.length > 1 ? '上限内' : '上限内，无需处理')
            : excess === 0 ? '原记录未超支' : ''}
        </span>
      </div>;
    })}
    {!lines.length && row.observed !== null && <span>原记录花费 {asMoney(row.observed)}</span>}
    {coverage && <span>{coverage}</span>}
    {showNet && <span data-tone="over">本次超支 {asMoney(facts!.overspend)}</span>}
  </div>;
}

function BudgetDecisionStatus({row, frozen, settled}: {row:PerformanceRow; frozen:boolean; settled:number}) {
  const run = row.budgetRun;
  const amount = frozen ? row.amount : settled;
  const choice = budgetDecisionFor(row.decision);
  const pending = !frozen && row.budgetOver && !choice;
  const resolved = choice === 'no_deduction' ? '本笔不扣'
    : !frozen && row.amount > 0 ? '试算扣款 ' + asMoney(row.amount)
    : frozen && amount > 0 ? '已扣 ' + asMoney(amount)
    : !frozen && run?.reviewable === false ? '历史月份不扣款' : '';
  if (!pending && !resolved && (frozen || !amount)) return null;
  return <div className="performance-budget-outcome">
    {!frozen && amount > 0 && <span>上次月结已扣 {asMoney(amount)}</span>}
    {pending && <span data-tone="over">待决定是否扣款</span>}
    {resolved && <span>{resolved}</span>}
  </div>;
}

function QualityRecordResult({ row, frozen, canConfirm }: { row: PerformanceRow; frozen: boolean; canConfirm: boolean }) {
  const observed = qualityObserved(row);
  const result = reviewStatus(row, frozen, canConfirm);
  return <>
    {observed !== null && <span>本帖 {formatMetric(row, observed)}{row.kind === 'promotion' ? '/人' : ''}</span>}
    {observed === null && row.promotionFacts?.leads === 0 && row.finalRate !== null && <span>本帖留资 0 人</span>}
    {row.benchmark !== null && <span>同类平均 {formatMetric(row, row.benchmark)}</span>}
    {row.finalRate !== null && <strong>系数 {asRate(row.finalRate)}</strong>}
    {result && <span className="performance-record-status" data-attention={row.missing || canConfirm || undefined}
      aria-live={canConfirm || row.resultConfirmation ? 'polite' : undefined}>
      {oldDataIncomplete(row) && '旧帖 · '}{result}
    </span>}
  </>;
}

function PerformanceRows({rows, open, confirm, canEdit, busy, confirmationError, frozen, settled}: {
  rows: PerformanceRow[]; open: RowAction; confirm: RowAction; canEdit: boolean; busy: string;
  confirmationError: ConfirmationError | null; frozen: boolean; settled?: Record<string, number>;
}) {
  const groups = [
    {id: 'delay', label: '延期核对', entries: rows.filter(row => row.kind === 'delay')},
    {id: 'spend', label: '投放预算核对', entries: rows.filter(row => row.kind === 'budget')},
    {id: 'quality', label: '帖子数据', entries: rows.filter(isQuality)},
  ];
  return groups.filter(group => group.entries.length > 0).map(({id, label, entries}) => {
    const pending = canEdit ? entries.filter(row => performanceResultToConfirm(row)).length : 0;
    const showConfirmationColumn = canEdit && (pending > 0 || entries.some(row => row.resultConfirmation));
    return <details key={id} className="performance-record-group" data-performance-group={id}
      data-confirmation-actions={showConfirmationColumn || undefined}>
      <summary>{label} <span className="performance-record-count">({entries.length})</span>
        {pending > 0 && <> <span className="performance-record-count" data-performance-confirmations aria-live="polite">待确认 ({pending})</span></>}
      </summary>
      {id === 'spend' && <div className="performance-budget-head">
        <span>帖子</span><div className="performance-budget-line">{budgetColumns.map(label => <span key={label}>{label}</span>)}</div>
      </div>}
      <ul className="performance-records">
        {entries.map(row => {
          const canConfirm = canEdit && !!performanceResultToConfirm(row);
          const confirming = busy === row.id;
          const titleId = 'performance-post-title-' + row.id;
          return <li key={row.id} data-performance-row={row.id} data-delay-month={row.delay?.month}>
            <div className="performance-record-post">
              <DetailsButton row={row} open={open} titleId={titleId} />
              <span>{isQuality(row) ? kinds[row.kind] : row.group} · <time dateTime={row.date} className="performance-date">{row.date}</time>
                {row.kind === 'budget' && row.promotionPeriod?.endedOn && (row.promotionPeriod.outcome?.endsWith('discarded') ? ' 淘汰' : ' 结束')}
                {row.delay?.backfill && ' · 往月补登'}</span>
            </div>
            <div className="performance-record-result">
              {row.kind === 'delay' ? <>
                <DelayResult row={row} frozen={frozen} />
                {(canConfirm || row.resultConfirmation) && <span className="performance-record-status"
                  data-attention={canConfirm || undefined} aria-live="polite">{row.resultConfirmation ? '已确认' : '待确认'}</span>}
              </> : row.kind === 'budget' ? <BudgetRecordResult row={row} /> :
                <QualityRecordResult row={row} frozen={frozen} canConfirm={canConfirm} />}
              {confirmationError?.rowId === row.id && <span className="performance-error performance-confirmation-error" role="alert">{confirmationError.message}</span>}
            </div>
            <div className="business-filter performance-record-action">
              {row.kind === 'budget' && <BudgetDecisionStatus row={row} frozen={frozen} settled={settled?.[row.id] ?? 0} />}
              <DetailsButton row={row} open={open} />
              {canConfirm && <button type="button" className="business-action-secondary performance-confirm" data-performance-confirm={row.id}
                aria-describedby={titleId} aria-disabled={!!busy} aria-busy={confirming || undefined}
                onClick={event => confirm(row, event.currentTarget)}>{confirming ? '确认中' : '确认'}</button>}
            </div>
          </li>;
        })}
      </ul>
    </details>;
  });
}

function AmountSummary({ result, baseAmount, proposed }: {
  result: PerformanceResult; baseAmount: number; proposed: PerformanceResult | null;
}) {
  // 仅有超支扣款时，差额已在扣款项中列明。
  const adjustment = proposed && (proposed.beforeDeductions !== result.beforeDeductions || proposed.delayAmount !== result.delayAmount)
    ? result.total - proposed.total : 0;
  return <dl className="performance-summary">
    <div><dt>基础服务费</dt><dd>{asMoney(baseAmount)}</dd></div>
    <div><dt>推广绩效</dt><dd>{asMoney(result.promotionAmount)}</dd><span>系数 {asRate(result.promotionRate)}</span></div>
    <div><dt>非推广绩效</dt><dd>{asMoney(result.nonPromotionAmount)}</dd><span>系数 {asRate(result.nonPromotionRate)}</span></div>
    <div><dt>延期扣款</dt><dd>{result.delayAmount ? '−' : ''}{asMoney(result.delayAmount)}</dd></div>
    <div><dt>超支扣款</dt><dd>{result.overspendAmount ? '−' : ''}{asMoney(result.overspendAmount)}</dd></div>
    {adjustment !== 0 && <div><dt>相比系统试算</dt><dd>{signedMoney(adjustment)}</dd></div>}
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
  const dayReviews = row.delay?.dayItems?.flatMap(day => {
    const responsibility = field('delayResponsibility' + day.dayNumber) as DelayResponsibility;
    const note = field('delayReason' + day.dayNumber);
    if (note && !responsibility) throw new Error('请为第 ' + day.dayNumber + ' 天补选归属。');
    if (!responsibility || responsibility === effectiveDelayResponsibility(day) && (!note || note === day.original.reason.trim())) {
      return [];
    }
    return [{ dayNumber: day.dayNumber, responsibility, reason: note || day.original.reason.trim(), original: day.original }];
  });
  return {
    note: field('note'),
    confirmed: true,
    ...(row.delay ? {delayBasis: row.delay.basis, ...(dayReviews
      ? {delayDayReviews: dayReviews}
      : {waivedDelayDays: optionalNumber('waivedDelayDays')})} : {}),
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
      budgetDecision: field('budgetDecision') as BudgetDeductionDecision,
      extraAmount: optionalNumber('extraAmount'),
      ...(field('agreementScope') ? { agreementScope: field('agreementScope') } : {}),
      ...(field('budgetNotice') ? { budgetNotice: field('budgetNotice') } : {}),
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
    return [day.dayNumber,{responsibility:effectiveDelayResponsibility(day, saved) ?? '',reason:saved?.reason ?? ''}];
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
      <thead><tr><th scope="col">延期时段</th><th scope="col">原填写记录</th><th scope="col">计入归属{!readOnly && days.length > 1 && <small className="performance-day-drag-help">按住原因可上下连选</small>}</th><th scope="col">核实备注</th></tr></thead>
      <tbody>{days.map((day,index)=>{
        const value=values[day.dayNumber];
        const adjusted=!!value?.responsibility && (value.responsibility!==day.original.responsibility || !!value.reason.trim()&&value.reason.trim()!==day.original.reason);
        const from=businessDateTime(day.from),through=businessDateTime(day.through),sameDay=from.slice(0,10)===through.slice(0,10);
        return <tr key={day.dayNumber} data-delay-review-day={day.dayNumber} data-adjusted={adjusted||undefined}>
          <th scope="row"><span className="performance-day-period" title={from+' 至 '+through}><small>第{day.dayNumber}天</small><span>{from.slice(5,10)}{!sameDay&&' → '+through.slice(5,10)}</span><small>{from.slice(11)}—{through.slice(11)}</small></span><span className="performance-sr-only">{from} 至 {through}</span></th>
          <td className="performance-day-original"><span>{day.original.responsibility ? delayResponsibilityNames[day.original.responsibility] : '未填写'}</span><p>{day.original.reason || '未填写延期说明'}</p></td>
          <td>{readOnly ? <span>{delayResponsibilityNames[value?.responsibility] ?? '未填归属'}</span> : <>
            <div className="performance-day-choices" role="group" aria-label={'第'+day.dayNumber+'天最终归属'}>
              {delayCauseOptions.map(([cause, label]) => <label key={cause} className="performance-day-choice"
                title={label} data-delay-index={index} data-delay-cause={cause}
                data-range={range && index >= range.first && index <= range.last && range.cause === cause || undefined}>
                <input type="radio" name={'delayResponsibility'+day.dayNumber} value={cause} checked={value.responsibility === cause}
                  aria-label={'第'+day.dayNumber+'天，'+label} onChange={() => changed(day.dayNumber, 'responsibility', cause)} />
                <span aria-hidden="true">{shortDelayCause[cause]}</span>
              </label>)}
            </div>
            {adjusted && <small className="performance-day-adjusted">已调整</small>}
          </>}</td>
          <td>{readOnly ? <p className="performance-day-final-note">{value?.reason || day.original.reason}</p> : <textarea rows={1} name={'delayReason'+day.dayNumber} aria-label={'第'+day.dayNumber+'天核实备注'} value={value?.reason} onChange={event=>changed(day.dayNumber,'reason',event.target.value)} placeholder={day.original.reason ? '沿用原备注' : '填写核实备注'} required={Boolean(value?.responsibility && !day.original.reason.trim() && (value.responsibility !== effectiveDelayResponsibility(day) || value.reason.trim()))} maxLength={500}/>}</td>
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}

type BudgetEdit = {choice?: BudgetDeductionDecision; amount: string};
const budgetChoices: {value: BudgetDeductionDecision; label: string}[] = [
  {value: 'deduct', label: '扣款'},
  {value: 'no_deduction', label: '不扣款'},
];

function BudgetReviewFields({row, agreementApplies, value, onChange}: {
  row: PerformanceRow; agreementApplies: boolean; value: BudgetEdit; onChange: (value: BudgetEdit) => void;
}) {
  const recorded = row.decision;
  const deduction = value.choice === 'deduct';
  return <>
    <fieldset className="performance-budget-choices">
      <legend className="performance-sr-only">扣款决定</legend>
      {budgetChoices.map(({value: choice, label}) => <label key={choice}>
        <input type="radio" name="budgetDecision" value={choice} required checked={value.choice === choice}
          onChange={() => onChange({...value, choice})} />
        <span className={value.choice === choice
          ? 'business-action-primary' : 'business-action-secondary'}>{label}</span>
      </label>)}
    </fieldset>
    <fieldset className="performance-budget-fields" hidden={!deduction} disabled={!deduction}>
      <label>扣款金额（元）<input name="extraAmount" type="number" step="0.01" min="0.01" max={row.budgetRun ? row.budgetFacts?.overspend : row.observed ?? undefined}
        required value={value.amount} onChange={event => onChange({...value, amount: event.target.value})} /></label>
      <details className="performance-budget-notes">
        <summary>补充扣款记录（选填）</summary>
        <label>告知记录<input name="budgetNotice" maxLength={1200}
          defaultValue={recorded?.budgetNotice ?? ''} placeholder="沟通记录或存档位置" /></label>
        {agreementApplies && <label>协议条款<input name="agreementScope" maxLength={300}
          defaultValue={recorded?.agreementScope ?? ''} placeholder="填写适用条款" /></label>}
        <label>扣款依据<input name="decisionEvidence" maxLength={1200}
          defaultValue={recorded?.decisionEvidence ?? ''} placeholder="核实记录或资料位置" /></label>
      </details>
    </fieldset>
    <fieldset className="performance-budget-fields" hidden={value.choice !== 'no_deduction'} disabled={value.choice !== 'no_deduction'}>
      <label>不扣款原因（选填）<textarea name="note" rows={2} maxLength={1400}
        defaultValue={budgetDecisionFor(recorded) === 'no_deduction' ? recorded?.note : ''} /></label>
    </fieldset>
  </>;
}

function ReviewFields({ row, current, rules, onDelaySummaryChange, onDelayDraftChange }: {
  row: PerformanceRow; current: PerformanceRow; rules: PerformanceRules;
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
    {showLeadTarget && <label>加档所需的最低留资人数<input name="leadTarget" type="number" min="1" step="1" defaultValue={value?.leadTarget ?? ''} /></label>}
    {(showGroups || showMetric || showRate || row.sources.length > 0 || row.finalRate !== null || value?.excluded) &&
      <details className="performance-extra-review">
        <summary>调整比较方式</summary>
        <div className="performance-review-options">
          {showRate && <label>本帖绩效系数<select name="rate" defaultValue={value?.rate ?? ''}>
            <option value="">沿用系统结果</option>
            {rateOptions.map(rate => <option key={rate} value={rate}>{asRate(rate)}</option>)}
          </select></label>}
          {showGroups && <label>用哪类旧帖比较<select name="group" defaultValue={value?.group ?? ''}>
            <option value="">沿用帖子分类</option>
            {(row.comparisonGroups ?? []).map(group => <option key={group} value={group}>{group}</option>)}
          </select></label>}
          {showMetric && <label>比较指标<select name="metric" defaultValue={value?.metric ?? 'default'}>
            <option value="default">按帖子分类</option><option value="both">点击率 40%＋3 秒阅读率 60%</option>
            <option value="click">点击率</option><option value="reading">3 秒阅读率</option>
          </select></label>}
          {row.sources.length > 0 && <fieldset className="performance-source-list" aria-label="历史样本明细">
            <legend>调整对照旧帖</legend>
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

    {row.emptyRunEligible && <label className="performance-check"><input name="emptyRun" type="checkbox" defaultChecked={value?.emptyRun} />及时停投的空跑</label>}
    {(showLeadTarget || row.kind === 'delay' || value?.decisionEvidence) &&
      <label>调整依据<input name="decisionEvidence" required={!!row.delay} defaultValue={value?.decisionEvidence ?? ''} maxLength={1000} placeholder="沟通记录或资料位置" /></label>}
    <label>调整说明<textarea name="note" rows={2} required maxLength={1000} defaultValue={value?.note ?? ''} /></label>
  </>;
}

function SourceLinks({ row, month }: { row: PerformanceRow; month: string }) {
  const schedule = scheduleHref(row.scheduleId, row.scheduleMonth ?? month);
  const promo = row.kind === 'promotion' || row.kind === 'budget';
  const through = row.kind === 'budget' ? monthWeeks(month).at(-1)!.through : row.date;
  const promoHistory = '/business/daily-promotion-review?' + new URLSearchParams({
    view: 'history', from: row.promotionPeriod?.from ?? month + '-01', to: row.promotionPeriod?.through ?? through,
    ...(row.promotionPeriod ? {content: row.promotionPeriod.contentId} : {q: row.title}),
  }).toString();
  const promoDaily = '/business/daily-promotion-review?' + new URLSearchParams({ focus: row.scheduleId, date: row.date }) + '#daily-table';
  const nonPromotion = '/business/non-promotion-review?view=' + (row.missing ? 'pending' : 'history');
  return <div className="performance-source-links">
    {row.kind === 'delay' && <a href={schedule}>查看原排期</a>}
    {promo && (row.missing && row.kind === 'promotion'
      ? <a href={promoDaily}>去推广复盘补数据</a>
      : <a href={promoHistory} target="_blank" rel="noopener noreferrer" title="在新标签页查看投放复盘">查看投放复盘 <span aria-hidden="true">↗</span></a>)}
    {row.kind === 'non_promotion' && <a href={nonPromotion}>{row.missing ? '去非推广复盘补数据' : '查看非推广复盘'}</a>}
    {(row.budgetMissing === 'total' || row.budgetMissing === 'both') && <a href={schedule}>查看投放设置</a>}
  </div>;
}

function BudgetOverview({row, preview, draft, frozen, settled}: {
  row: PerformanceRow; preview?: PerformanceRow; draft: BudgetEdit | null;
  frozen: boolean; settled: number;
}) {
  const choice = draft?.choice ?? budgetDecisionFor(row.decision);
  const facts = row.budgetFacts;
  const suggested = facts?.overspend ?? 0;
  const entered = draft && choice === 'deduct' ? Number(draft.amount) : 0;
  const valid = entered > 0 && entered <= suggested && Math.round(entered * 100) / 100 === entered;
  const amount = preview?.amount ?? (!draft ? row.amount : choice !== 'deduct' ? 0 : valid ? entered : null);
  const state = frozen ? (row.amount > 0 ? '已执行' : '本版未扣') :
    draft ? '待保存' : choice === 'no_deduction' ? '本笔不扣' :
    row.amount > 0 ? '已计入试算' : choice ? '未计入' : '待决定是否扣款';
  const showDecision = choice || row.amount > 0 || row.budgetOver || settled > 0;
  const coverage = budgetCoverageLabel(row);
  const run = row.budgetRun;
  const balance = budgetBalance(row);
  const end = budgetEndLabel(row);
  const overLabel = run && !run.reviewable ? '截至当日累计超支' : overspendLabel(row);
  return <div className="performance-budget-overview" data-performance-budget>
    {run && <dl className="performance-observation-grid performance-budget-spend">
      <div className="performance-budget-spend-total"><dt>整段投放花费</dt><dd>{asMoney(run.total)}</dd></div>
      {run.scaling>0 && run.testing>0 && <div><dt>测试花费合计</dt><dd>{asMoney(run.testing)}</dd></div>}
      {run.scaling>0 && run.testing>0 && <div><dt>放量花费合计</dt><dd>{asMoney(run.scaling)}</dd></div>}
      {(run.totalPlan??run.referencePlan)!=null && <div><dt>{run.referencePlan!=null?'原约定整帖预算':'整帖预算'}</dt>
        <dd>{asMoney((run.totalPlan??run.referencePlan)!)}</dd></div>}
      {(run.totalLimit??run.referenceLimit)!=null && <div><dt>整帖上限</dt><dd>
        {asMoney((run.totalLimit??run.referenceLimit)!)}
      </dd></div>}
      {balance && !(suggested>0 && balance.balance===-suggested) && <div><dt>{balance.caption}</dt><dd>{asMoney(Math.abs(balance.balance))}</dd></div>}
    </dl>}
    {end && <p className="performance-muted">{end}</p>}
    {!run && row.observed !== null && <p>原记录花费 <strong>{asMoney(row.observed)}</strong></p>}
    {(run?.testRounds??(facts?.test?[facts.test]:[])).map((item,index,rounds)=>
      <dl key={item.date+':'+index} className="performance-observation-grid performance-budget-limits">
        <div><dt>{rounds.length>1?'第 '+(index+1)+' 轮测试预算':'测试预算'}</dt><dd>{asMoney(item.plan)}<small>{item.date}</small></dd></div>
        <div><dt>测试上限</dt><dd>{asMoney(item.limit)}</dd></div>
        {(!run||rounds.length>1||item.spent!==run.testing) && <div><dt>本轮测试花费</dt><dd>{asMoney(item.spent)}</dd></div>}
      </dl>
    )}
    {!run && facts?.total && <dl className="performance-observation-grid performance-budget-limits">
      <div><dt>整帖上限</dt><dd>{asMoney(facts.total.limit)}<small>{facts.total.date}</small></dd></div>
      <div><dt>累计整帖花费</dt><dd>{asMoney(facts.total.spent)}</dd></div>
    </dl>}
    {coverage && (!run || row.budgetMissing) && <p className={row.budgetMissing ? 'performance-warning' : 'performance-muted'}>{coverage}</p>}
    {!!facts?.overspend && <div className="performance-budget-over">
      <span>{overLabel}</span><strong>{asMoney(facts.overspend)}</strong>
    </div>}
    {!!run?.previousDeduction && <p className="performance-muted">往月已计入扣款 {asMoney(run.previousDeduction)}</p>}
    {showDecision && run?.reviewable !== false && <div className="performance-budget-result">
      <div><span>{frozen ? '本月已扣' : draft ? '保存后扣款' : '本月试算扣款'}</span>
        <strong data-budget-settled-amount>{amount === null ? '—' : asMoney(amount)}</strong></div>
      <span className="performance-status" data-status={frozen || !draft && choice ? 'ready' : 'pending'}
        data-budget-execution aria-live="polite">{state}</span>
    </div>}
    {!frozen && settled > 0 && <p className="performance-muted">上次月结已扣 {asMoney(settled)}</p>}
  </div>;
}

function comparisonIdentity(source: PerformanceSource) {
  // Earlier promotion snapshots placed the observation date in the title.
  const oldLabel = source.date ? null : /^(.*) · (\d{4}-\d{2}-\d{2})$/.exec(source.label);
  return { title: oldLabel?.[1] ?? source.label, date: source.date ?? oldLabel?.[2] };
}

function HistoricalComparisons({ row, links }: { row: PerformanceRow; links?: PerformanceWorkspace['sourcePostLinks'] }) {
  const metric = row.metric.replace(/（(?:%|元\/人)）$/, '');
  return <section className="performance-comparisons" data-performance-comparisons>
    <div className="performance-comparison-heading"><h3>对照旧帖</h3><span>{metric}</span></div>
    <ul className="performance-comparison-list">
      {row.sources.map(source => {
        const { title, date } = comparisonIdentity(source);
        const link = links?.[source.id];
        const countable = !source.unavailable && !source.excluded && source.value !== null;
        return <li key={source.id} data-performance-comparison={source.id}>
          <div className="performance-comparison-post">
            <div className="performance-comparison-title"><strong>{title}</strong>
              {link && <WeeklyCardDetails variant="info" fitContent boundary="#performance-review-inspector" label={'查看' + title + '的原帖'}>
                <a href={link} target="_blank" rel="noopener noreferrer">查看小红书原帖</a>
              </WeeklyCardDetails>}
            </div>
            {(date || source.detail || source.backfilledOn) && <small>
              {date && <time dateTime={date}>{date}</time>}
              {source.detail && (date ? ' · ' : '') + source.detail}
              {source.backfilledOn && ((date || source.detail) ? ' · ' : '') + source.backfilledOn + ' 补录'}
            </small>}
          </div>
          {countable && source.value !== null
            ? <span className="performance-comparison-value">{formatMetric(row, source.value)}{row.kind === 'promotion' && '/人'}</span>
            : <span className="performance-comparison-status">{source.unavailable
              ? unavailableLabels[source.unavailable]
              : source.excluded ? '已排除' : '未计入'}</span>}
        </li>;
      })}
    </ul>
  </section>;
}

function RowOverview({ row, month, frozen, editing, canReview, budget, sourceLinks }: {
  row: PerformanceRow; month: string; frozen: boolean; editing: boolean; canReview: boolean;
  budget?: {draft: BudgetEdit | null; preview?: PerformanceRow; frozen: boolean; settled: number; agreementApplies: boolean};
  sourceLinks?: PerformanceWorkspace['sourcePostLinks'];
}) {
  const observed = isQuality(row) ? qualityObserved(row) : row.observed;
  const status = reviewStatus(row, frozen);
  const rangeKind = row.kind === 'promotion' || row.kind === 'non_promotion' ? row.kind : null;
  const baseline = row.benchmark;
  const showAgreement = budget && canReview && (row.budgetOver || row.decision);
  const details = Boolean(showAgreement || row.group || row.sources.length || row.decision?.note || row.delay);
  const warning = rangeKind && row.warning?.split(' · ').filter(item => item !== '仅有一篇历史对照').join(' · ');
  return <section className="performance-observation">
    {!budget && row.promotionPeriod?.endedOn && <p className="performance-muted">
      整段投放 {row.promotionPeriod.from} 至 {row.promotionPeriod.endedOn}
    </p>}
    {budget ? <BudgetOverview row={row} {...budget} /> : row.delay ? <>
      <dl className="performance-observation-grid">
        <div><dt>应发</dt><dd><RecordedTime value={row.delay.plannedAt} /></dd></div>
        <div><dt>实发</dt><dd><RecordedTime value={row.delay.actualAt} empty="尚未登记" /></dd></div>
      </dl>
      <p className="performance-observation-main">{editing ? '延期 ' + row.delay.days + ' 天' : <DelayResult row={row} frozen={frozen} />}</p>
    </> : rangeKind && observed !== null && baseline !== null && baseline > 0 && row.finalRate !== null
      ? <PerformanceGradeRange kind={rangeKind} observed={observed} baseline={baseline} applied={row.finalRate} />
      : <div className="performance-observation-values">
      {(observed !== null || row.promotionFacts) && <p className="performance-observation-main">
        {row.promotionFacts && <><span>留资 {row.promotionFacts.leads} 人</span>{(observed !== null || row.promotionFacts.spend > 0) && ' · '}</>}
        {observed !== null
          ? <strong>{row.kind === 'non_promotion' ? '本帖 ' : ''}{formatMetric(row, observed)}{row.kind === 'promotion' ? '/人' : ''}</strong>
          : row.promotionFacts && row.promotionFacts.spend > 0 && <strong>花费 {asMoney(row.promotionFacts.spend)}</strong>}
      </p>}
      {row.benchmark !== null && <p>同类平均 <strong>{formatMetric(row, row.benchmark)}</strong>{row.finalRate !== null && <> · 系数 <strong>{asRate(row.finalRate)}</strong></>}</p>}
    </div>}
    {canReview && rangeKind && row.sources.length > 0 && <HistoricalComparisons row={row} links={sourceLinks} />}
    {!budget && status && <p>{oldDataIncomplete(row) && '旧帖 · '}{status}</p>}
    {canReview && rangeKind && (warning || row.missing && row.note) && <p className="performance-warning">{warning || row.note}</p>}
    <div className={budget ? "performance-budget-sources" : undefined}>
      {!budget && <SourceLinks row={row} month={month} />}
      {details && (!editing || !isQuality(row)) && <details className={budget ? "business-record-disclosure performance-budget-record" : "performance-raw"}>
        <summary>原始记录</summary>
        <div className="performance-record-body">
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
        {!rangeKind && row.sources.length > 0 && <ul>{row.sources.map(source =>
          budget && source.id==='budget:reference' ? <li key={source.id} className="performance-agreement">
            <div><strong>预算约定</strong>{source.date && <time dateTime={source.date}>{source.date}</time>}</div>
            {source.detail && <small>{source.detail}</small>}
          </li> : <li key={source.id}>
          {source.label}{source.date && ' · ' + source.date}
          {source.unavailable ? ' · ' + unavailableLabels[source.unavailable] : source.value === null ? '' : ' · ' + formatMetric(row, source.value)}
          {source.excluded && ' · 已排除'}
          {source.detail && <small>{source.detail}{source.backfilledOn && ' · ' + source.backfilledOn + ' 补录'}</small>}
        </li>)}</ul>}
        {showAgreement && <p>扣款协议　{budget.agreementApplies ? '本月已生效' : '本月无生效记录'}</p>}
        {row.decision?.note && <p>{row.decision.budgetDecision === 'no_deduction' ? '不扣款原因' : '调整说明'}　{row.decision.note}</p>}
        {row.decision?.budgetNotice && <p>告知记录　{row.decision.budgetNotice}</p>}
        {row.decision?.decisionEvidence && <p>{budget ? '扣款依据' : '调整依据'}　{row.decision.decisionEvidence}</p>}
        {row.decision?.agreementScope && <p>协议条款　{row.decision.agreementScope}</p>}
        {!editing && canReview && !!row.delay?.dayItems?.length && (row.delay.chargedDays !== undefined || row.decision?.delayDayReviews) &&
          <DelayDayReviewFields key={row.id} row={row} readOnly />}
        </div>
      </details>}
      {budget && <SourceLinks row={row} month={month} />}
    </div>
  </section>;
}

export default function BusinessPerformance({ initial, initialView, children }: {
  initial: PerformanceWorkspace;
  initialView: string;
  children: ReactNode;
}) {
  const [workspace, setWorkspace] = useState(initial);
  const [view, setView] = useState(initialView);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [surface, setSurface] = useState<HTMLElement | null>(null);
  const [proposal, setProposal] = useState<PerformanceWorkspace | null>(null);
  const [budgetDraft, setBudgetDraft] = useState<BudgetEdit | null>(null);
  const [busy, setBusy] = useState('');
  const [confirmationError, setConfirmationError] = useState<ConfirmationError | null>(null);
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
  const postDetails = useRef<HTMLDetailsElement>(null);
  const reviewForm = useRef<HTMLFormElement>(null);
  const agreementForm = useRef<HTMLFormElement>(null);
  const controller = useRef<InspectorController | null>(null);
  const lock = useRef(false);
  const request = useRef<AbortController | null>(null);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const row = (selected ? workspace.rows.find(item => item.id === selected) : undefined) ?? null;
  const proposedRow = proposal?.rows.find(item => item.id === selected);
  const isBudget = row?.kind === 'budget';
  const observation = isBudget ? row : proposedRow ?? row;
  const budgetValue = isBudget ? budgetDraft ?? {
    choice: budgetDecisionFor(row.decision),
    amount: String(row.decision?.extraAmount || row.budgetFacts?.overspend || ''),
  } : null;
  const historical = workspace.viewingVersion !== undefined;
  const canEdit = workspace.canReview && !historical && workspace.status === 'draft';
  const { rules } = workspace;
  const editableRow = canEdit && row && canAdjust(row) ? row : null;
  const editingRow = Boolean(editableRow && (editing || (isBudget && row.budgetOver && !budgetDecisionFor(row.decision))));
  const daySummary = row?.delay?.dayItems && editingRow
    ? arbitrationSummary?.rowId === row.id ? arbitrationSummary : summarizeDelayReview(row, initialDelayReviewValues(row))
    : null;
  const showInspectorFooter = Boolean(editableRow || detailMessage || proposal?.result && workspace.result);
  const editingDailyDelay = editingRow && Boolean(row?.delay?.dayItems);
  useClientLayoutEffect(() => {
    if (!surface) return;
    surface.dataset.dailyDelay = String(editingDailyDelay);
    controller.current?.setModalEditor(editingDailyDelay);
  }, [surface, editingDailyDelay]);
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
          const group = root.current?.querySelector(`[data-performance-open="${CSS.escape(id)}"]`)?.closest<HTMLDetailsElement>('[data-performance-group]');
          if (group) group.open = true;
          if (postDetails.current) postDetails.current.open = true;
          setSelected(id);
          setEditing(false);
          setArbitrationSummary(null);
          setBudgetDraft(null);
          setProposal(null);
          setDetailMessage('');
        },
        select: id => {
          setSelected(id);
          if (id === null) {setEditing(false);setProposal(null);setArbitrationSummary(null);setBudgetDraft(null);}
          root.current?.querySelectorAll<HTMLButtonElement>('[data-inspect-id]').forEach(button => {
            button.setAttribute('aria-expanded', String(button.dataset.inspectId === id));
          });
        },
        onContextChange: url => {
          const next = url.searchParams.get('view');
          if (postDetails.current && (next === 'review' || url.searchParams.has('review'))) postDetails.current.open = true;
          setView(next === 'rules' ? 'rules' : 'monthly');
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

  const requestWorkspace = async (payload?: PerformanceSubmission) => {
    const operation = new AbortController();
    request.current = operation;
    const path = '/api/performance';
    const response = payload ? await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Business-Feedback': 'local' },
      body: JSON.stringify(payload),
      signal: operation.signal,
    }) : await fetch(path + '?' + new URLSearchParams({month: workspace.month, staff: workspace.staff}), {
      cache: 'no-store',
      signal: operation.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.message || '暂未保存，请核对后重试。'), {status: response.status});
    if (!data.workspace && typeof data.month !== 'string') throw new Error('未取得最新核算结果，请重新打开本月。');
    return (data.workspace ?? data) as PerformanceWorkspace;
  };

  const open = (item: PerformanceRow, element: HTMLButtonElement) => controller.current?.open(item.id, element);
  const base = { month: workspace.month, staff: workspace.staff, revision: workspace.revision, basis: workspace.basis };

  const confirmRow = async (row: PerformanceRow, button: HTMLButtonElement) => {
    if (!canEdit || !base.basis || !performanceResultToConfirm(row) || lock.current) return;
    lock.current = true;
    const write = beginWrite(button, '确认');
    setBusy(row.id);
    setConfirmationError(null);
    const focusDetails = () => {
      if (document.activeElement === button) {
        button.closest('[data-performance-row]')?.querySelector<HTMLButtonElement>('[data-performance-open]')?.focus({preventScroll: true});
      }
    };
    try {
      const next = await requestWorkspace({...base, basis: base.basis, action: 'confirm_row', rowId: row.id});
      focusDetails();
      showReceipt('已确认');
      setWorkspace(next);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (error instanceof Error && 'status' in error && error.status === 409) {
        try {
          const next = await requestWorkspace();
          const latest = next.rows.find(item => item.id === row.id);
          if (!latest || !performanceResultToConfirm(latest) || next.status === 'confirmed') focusDetails();
          setWorkspace(next);
          if (latest?.resultConfirmation) return;
        } catch (refreshError) {
          if (refreshError instanceof DOMException && refreshError.name === 'AbortError') return;
        }
      }
      setConfirmationError({rowId: row.id, message: error instanceof Error ? error.message : '确认失败，请重试。'});
    } finally {
      write?.finish();
      lock.current = false;
      setBusy('');
    }
  };

  const review = async (action: 'preview' | 'save', write?:ReturnType<typeof beginWrite>) => {
    const form = reviewForm.current;
    if (!row || !form || !editingRow || lock.current || !form.reportValidity()) {write?.finish();return;}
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
      setConfirmationError(current => current?.rowId === row.id ? null : current);
      setNoticeError(false);
      setNotice(row.kind === 'budget'
        ? decision.budgetDecision === 'no_deduction' ? '已保存，本笔不扣。' :
          '本月试算已扣 ' + asMoney(next.rows.find(item => item.id === row.id)?.amount ?? 0) + '。'
        : '调整已保存。');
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
      write?.finish();
      lock.current = false;
      setBusy('');
    }
  };

  const changeStatus = async (action: 'finalize' | 'reopen', button: HTMLButtonElement) => {
    let write:ReturnType<typeof beginWrite>|undefined;
    if (historical || lock.current) return;
    lock.current = true;
    try {
      const accepted = await window.businessConfirm(
        action === 'finalize' && workspace.result
          ? '确认本月核算金额 ' + asMoney(workspace.result.total) + '，同时保存当时的规则和依据。'
          : '新一版可继续核对，已确认结果保留到新版本确认。',
        { title: action === 'finalize' ? '确认本月结果' : '更正本月', confirmLabel: action === 'finalize' ? '确认本月' : '开始更正', cancelLabel: '取消' },
      );
      if (!accepted) return;
      write=beginWrite(button,action==='finalize'?'确认':'更正');
      setBusy(action);
      const next = await requestWorkspace({ ...base, action, ...(action === 'finalize' ? { decisions: workspace.decisions } : {}) });
      setWorkspace(next);
      setNoticeError(false);
      setNotice(action === 'finalize' ? '本月已确认。' : '已打开本月更正。');
    } catch (error) {
      setNoticeError(true);
      setNotice(error instanceof Error ? error.message : '操作失败，请重试。');
    } finally {
      write?.finish();
      lock.current = false;
      setBusy('');
    }
  };

  const saveAgreement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit || lock.current) return;
    lock.current = true;
    const write=beginSubmission(event);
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
      write?.finish();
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
    <section className="performance-surface" hidden={view === 'rules'} aria-labelledby="performance-monthly-heading">
      <header className="performance-section-head performance-month-head">
        <div>
          <h1 id="performance-monthly-heading">{workspace.month}{staffLabel ? ' · ' + staffLabel : ''}</h1>
          {workspace.result && <div className="performance-month-result">
            <span>{workspace.status === 'confirmed' ? '本月已确认金额' : '本月试算'}</span>
            <strong data-performance-total>{asMoney(workspace.result.total)}</strong>
            {workspace.result.zeroDelivery && <span>零交付</span>}
            {canEdit && <span className="performance-month-pending" data-performance-pending>待确认</span>}
          </div>}
        </div>
        {workspace.result && workspace.canReview && !historical && workspace.staff && <div className="business-filter performance-actions">
          {workspace.status === 'confirmed'
            ? <button type="button" className="business-action-secondary" disabled={!!busy} onClick={e => void changeStatus('reopen', e.currentTarget)}>更正本月</button>
            : <button type="button" className="business-action-primary" data-performance-finalize disabled={!workspace.canFinalize || !!busy}
              onClick={e => void changeStatus('finalize', e.currentTarget)}>{busy === 'finalize' ? '正在确认…' : '确认本月结果'}</button>}
        </div>}
        {workspace.result && canEdit && !workspace.canFinalize && <p className="performance-month-note">本月结束后可以确认。</p>}
      </header>
      {workspace.result ? <>
        <details className="performance-history performance-disclosure" data-performance-amounts open>
          <summary>金额明细</summary>
          <AmountSummary result={workspace.result} baseAmount={rules.baseAmount} proposed={workspace.proposedResult} />
        </details>
        <details ref={postDetails} className="performance-history performance-disclosure" data-performance-posts open>
          <summary>帖子明细 ({workspace.rows.length})</summary>
          {workspace.rows.length ? <PerformanceRows rows={workspace.rows} open={open} confirm={confirmRow}
            canEdit={canEdit} busy={busy} confirmationError={confirmationError}
            frozen={workspace.status === 'confirmed'} settled={workspace.settledBudgetAmounts} />
            : <p className="performance-empty">本月暂无帖子明细。</p>}
        </details>
        {!!workspace.pendingDeliveries?.length &&
          <PendingDeliveries entries={workspace.pendingDeliveries} frozen={workspace.status === 'confirmed'} />}
      </> : <p className="performance-empty">{workspace.canReview ? '请选择有绩效记录的人员。' : '本月暂无已确认的核算结果。'}</p>}
    </section>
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
              ? <><li>超过生效排期 2 小时后，延期按每连续 24 小时一档计，首档从超过截止时起算。每档 {wholeMoney.format(rules.perDelay)} 元。
                  {rules.version >= 10 ? '默认按已登记的逐日归属试算。运营原因计入扣款，缺归属的天数先计 0 元，前端主管可以逐天调整。' : '由前端主管逐日核实，运营原因计入扣款。'}</li>
                <li>实发登记后整笔归实发月。实发月已封存才补登的，归补登月。未发或未登记的留在待交付。</li></>
              : <li>纯运营责任延期每篇 {wholeMoney.format(rules.perDelay)} 元。按首次成立月份计入，跨月持续只计一次。</li>}
            <li>同类基准取此前三个完整月，按学科、用途、阶段和观察天数核对。单篇无可比历史时不入平均，整类无可比对象时按 1.0 试算。</li>
            {rules.version >= 8 && <li>历史点击率用总阅读量除以总曝光量。3 秒阅读率按同口径阅读量加权。旧帖数据不全时跳过。</li>}
            {workspace.month === rules.trialReferenceMonth && !workspace.agreementApplies && <li>{rules.version >= 8
              ? '本月试算自动纳入同类、同常规复盘节点且观察天数最多差一天的有效历史。月初锁定后的补录单独标明。'
              : '本月可核对同类、同节点且观察天数最多差一天的非推广历史。补登单独标明，前端主管选用并说明后才参与试算。'}</li>}
            <li>推广用实际留资成本，达到约定有效留资人数才加档。普通帖和成功案例用点击率 40% 与 3 秒阅读率 60%，讲义帖先看 3 秒阅读率。</li>
            {rules.version >= 13 ? <>
              <li>所有推广帖先测试。每轮开测填测试预算，恢复原阶段沿用已填额度。只有推广后持续复盘帖在转放量时填整帖总预算，覆盖测试和放量。</li>
              <li>按推广结束或淘汰的月份核算整段花费和留资。只核对已登记的预算。每轮测试单独对照上限，整帖总预算对照测试和放量的累计花费。</li>
            </> : rules.version === 12 ? <>
              <li>发布时确认计划总预算。首次开测或重新开测填写本轮测试预算，转放量时填写整帖预算。恢复原阶段沿用已登记预算。</li>
              <li>投放结束或淘汰后，花费和留资按整段复盘。有测试或放量预算的帖子进入投放花费，按结束日期归月。</li>
            </> : rules.version === 11 ? <li>首次开测填写测试预算，测试和放量累计使用已登记的整帖上限。整段花费和留资按推广结束月复盘。</li> : rules.version >= 4 && <li>当日或次日安排首次开始测试时，填写实际测试预算。同一原帖恢复或重测沿用已登记的测试预算。持续复盘帖在发布登记时填写整帖总预算。{rules.version === 4 ? '单独的放量预算选填。' : '放量共用整帖预算。'}</li>}
            {rules.promotionBudgets && (rules.requiresBudgetEntry
              ? <li>开始测试时填写实际预算。纯推广帖参考 {wholeMoney.format(rules.promotionBudgets.pureTesting)} 元，推广后持续复盘帖参考 {wholeMoney.format(rules.promotionBudgets.continuousTesting)} 元。持续复盘帖在发布登记时填写整帖总预算，参考 {wholeMoney.format(rules.promotionBudgets.continuousTotal)} 元。</li>
              : <li>纯推广帖测试预算 {wholeMoney.format(rules.promotionBudgets.pureTesting)} 元。推广后持续复盘帖测试预算 {wholeMoney.format(rules.promotionBudgets.continuousTesting)} 元、整帖预算 {wholeMoney.format(rules.promotionBudgets.continuousTotal)} 元。系统自动应用。</li>)}
            {rules.version >= 13 ? <li>本轮测试上限和整帖上限分别为对应预算的 120%。</li> :
            <li>测试消耗最多可比已填预算高 20%。{rules.version >= 12 ? '放量后测试和放量共用整帖预算，上限为填报金额的 120%。' : rules.version >= 5 ? '已设整帖预算的帖子受整帖余额约束。' : '同时有整帖总额或独立放量额度时，受相应余额约束。'}</li>}
            {rules.version >= 14 ? <li>同一轮测试按整轮预算核算，转放量后还要核对整帖上限。主管保存扣款金额后，直接计入推广结束月的绩效。未决定或选择不扣款时按 0 元计。</li> :
            rules.version >= 9 && <li>超支按投放当天的额度核算。前端主管保存扣款决定和告知记录，有生效协议及条款才计入试算。终审计入后显示已执行。</li>}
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
      <div data-inspector-body data-popover-scroll-boundary className="performance-inspector-body" data-budget-editor={isBudget && editingRow || undefined}>
        {observation && <RowOverview row={observation} month={workspace.month} frozen={workspace.status === 'confirmed'} editing={editingRow} canReview={workspace.canReview}
          sourceLinks={(proposal ?? workspace).sourcePostLinks} budget={isBudget ? {draft: budgetDraft, preview: proposedRow, frozen: workspace.status === 'confirmed',
            settled: workspace.settledBudgetAmounts?.[observation.id] ?? 0, agreementApplies: workspace.agreementApplies} : undefined} />}
        {row && editingRow && <form key={row.id} ref={reviewForm} className="business-form performance-form" id="performance-review" onSubmit={event => {
          event.preventDefault();
          void review('save',beginSubmission(event));
        }} onChange={event => {
          if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) {
            if (['group', 'metric', 'excludedSourceIds'].includes(event.target.name)) {
              const rate = reviewForm.current?.elements.namedItem('rate');
              if (rate instanceof HTMLSelectElement) rate.value = '';
            }
          }
          clearDetailPreview();
        }}>
          <fieldset className="performance-review-edit" disabled={!!busy} aria-busy={!!busy}>
            {budgetValue ? <BudgetReviewFields row={row} agreementApplies={workspace.agreementApplies} value={budgetValue} onChange={setBudgetDraft} /> :
              <ReviewFields row={row} current={proposedRow ?? row} rules={rules}
                onDelaySummaryChange={setArbitrationSummary} onDelayDraftChange={clearDetailPreview} />}
          </fieldset>
        </form>}
      </div>
      {showInspectorFooter && <footer className="business-inspector-actions performance-inspector-actions">
        <div className="performance-inspector-feedback">
          {daySummary&&<div className="performance-day-summary" aria-live="polite">
            <div><span>本帖预计扣款</span> <strong data-arbitration-amount>{asMoney(daySummary.operational*rules.perDelay)}</strong></div>
            <p>运营 <strong data-arbitration-operational>{daySummary.operational}</strong> 天<span> · </span>非运营 <strong>{(row?.delay?.dayItems?.length??0)-daySummary.operational-daySummary.unknown}</strong> 天{daySummary.unknown>0&&<><span> · </span>未填归属 <strong>{daySummary.unknown}</strong> 天</>}</p>
            <small>运营责任每日 {wholeMoney.format(rules.perDelay)} 元</small>
          </div>}
          {detailMessage && <p role="alert" className="performance-error">{detailMessage}</p>}
          {proposal?.result && workspace.result && <p role="status" data-performance-preview>
            {(row?.delay?.dayItems || isBudget) && <span>本月试算</span>}<strong>{asMoney(workspace.result.total)} → {asMoney(proposal.result.total)}</strong>
            <span>{'（' + signedMoney(proposal.result.total - workspace.result.total) + '）'}</span>
          </p>}
        </div>
        {editableRow && !editingRow && <button type="button" className="business-action-secondary" data-performance-edit onClick={() => {
          setEditing(true);
          requestAnimationFrame(() => reviewForm.current?.querySelector<HTMLElement>('summary, select, input, textarea')?.focus());
        }}>{isBudget ? '修改扣款决定' : '调整'}</button>}
        {editingRow && row && <div className="performance-actions">
          <button type="button" className="business-action-secondary" disabled={!!busy || (isBudget && !budgetValue?.choice)} onClick={() => void review('preview')}>{busy === 'preview' ? '正在预览…' : '预览金额'}</button>
          <button type="submit" form="performance-review" className="business-action-primary" disabled={!!busy || (isBudget && !budgetValue?.choice)}>{busy === 'save' ? '正在保存…' : row.delay?.dayItems ? '保存责任' : isBudget ? '保存扣款决定' : '保存调整'}</button>
        </div>}
      </footer>}
    </>, surface)}
  </div>;
}
