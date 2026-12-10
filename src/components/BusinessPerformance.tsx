import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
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
import { exclusionReasonFor, performanceNeedsReview as needsReview } from '../db/performance-review-state';
import { businessDateTime } from '../scripts/business-date';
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
  no_baseline: '暂无可比历史',
  history_excluded: '历史对照已排除',
  manual: '手动排除',
  empty_run: '空跑已核对',
  no_spend: '无有效投放',
};
function reviewStatus(row: PerformanceRow) {
  if (needsReview(row)) return row.trialReferences?.length && row.decision?.trialSourceIds === undefined ? '待判断历史' : '待核对';
  if (row.status === 'pending') return '观察未到期';
  if (row.status === 'excluded') {
    const reason = exclusionReasonFor(row);
    return reason ? exclusionLabels[reason] : '未计入';
  }
  return isQuality(row) ? '已列入' : '已核对';
}
const formatMetric = (row: PerformanceRow, value: number | null) => {
  if (value === null) return '—';
  if (row.kind === 'promotion' || row.kind === 'budget') return asMoney(value);
  if (row.kind === 'non_promotion') return rates.format(value) + '%';
  return rates.format(value);
};

type OpenRow = (row: PerformanceRow, element: HTMLButtonElement) => void;

function DetailsButton({ row, open, canReview }: { row: PerformanceRow; open: OpenRow; canReview: boolean }) {
  const status = reviewStatus(row);
  const label = !canReview ? '查看明细' : status === '待判断历史' ? '核对历史' : status === '暂无可比历史' ? '查看依据' : '查看核对';
  return <button type="button" className="business-action-secondary performance-detail" data-performance-open={row.id}
    data-inspect-id={row.id} aria-controls="performance-review-inspector" aria-expanded={false}
    onClick={event => open(row, event.currentTarget)}>{label}</button>;
}

function RecordedTime({ value, empty = '未留存' }: { value: string | null; empty?: string }) {
  return value ? <time dateTime={value}>{businessDateTime(value)}</time> : <>{empty}</>;
}

function scheduleHref(scheduleId: string, month: string) {
  return '/business/operations-schedule?' + new URLSearchParams({ display: 'ledger', month, row: scheduleId }).toString();
}

function DelayTable({ rows, open, canReview, perDelay }: {
  rows: PerformanceRow[]; open: OpenRow; canReview: boolean; perDelay: number;
}) {
  return <div className="performance-table-scroll" tabIndex={0} aria-label="延期核算明细">
    <table className="performance-table performance-delay-table">
      <thead><tr>
        <th scope="col">帖子 / 用途</th><th scope="col">应发 / 实发</th><th scope="col">登记 / 归属月</th>
        <th scope="col">延期 / 扣减</th><th scope="col">状态</th><th scope="col">详情</th>
      </tr></thead>
      <tbody>{rows.map(row => {
        const delay = row.delay!;
        return <tr key={row.id} data-performance-row={row.id} data-delay-month={delay.month}>
          <td className="performance-post"><strong>{row.title}</strong><small>{row.group}</small></td>
          <td className="performance-number"><RecordedTime value={delay.plannedAt} /><small><RecordedTime value={delay.actualAt} empty="尚未登记" /></small></td>
          <td className="performance-number"><RecordedTime value={delay.registeredAt} /><small>{delay.month}{delay.backfill && ' · 往月补登'}</small></td>
          <td className="performance-number">
            <span>{delay.days} 档{delay.waivedDays > 0 && <small className="performance-waived">{row.decision?.delayDayReviews ? '不计扣款' : '豁免'} {delay.waivedDays} 档</small>}</span>
            <small>{row.status === 'pending' ? '拟扣 ' + asMoney(delay.days * perDelay) : asMoney(row.amount)}</small>
          </td>
          <td><span className="performance-status" data-status={row.status}>{reviewStatus(row)}</span></td>
          <td className="business-filter"><DetailsButton row={row} open={open} canReview={canReview} /></td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

function PendingDeliveries({ entries, frozen }: { entries: PerformancePendingDelivery[]; frozen: boolean }) {
  return <details className="performance-surface performance-history" data-performance-deliveries>
    <summary>待交付 ({entries.length}){frozen && <small>终审时</small>}</summary>
    <div className="performance-table-scroll" tabIndex={0} aria-label="待交付帖子">
      <table className="performance-table performance-delivery-table">
        <thead><tr><th scope="col">帖子 / 用途</th><th scope="col">应发</th><th scope="col">发布登记</th><th scope="col">排期</th></tr></thead>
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

function ReviewTable({ rows, open, canReview }: {
  rows: PerformanceRow[];
  open: OpenRow;
  canReview: boolean;
}) {
  if (!rows.length) return <p className="performance-empty">当前范围暂无明细。</p>;
  return <div className="performance-table-scroll" tabIndex={0} aria-label="绩效明细表">
    <table className="performance-table">
      <thead><tr>
        <th scope="col">帖子 / 用途</th><th scope="col">核对事项</th><th scope="col">日期</th>
        <th scope="col">实际 / 基准</th><th scope="col">建议 / 最终</th><th scope="col">状态</th><th scope="col">详情</th>
      </tr></thead>
      <tbody>{rows.map(row => <tr key={row.id} data-performance-row={row.id}>
        <td className="performance-post"><strong>{row.title}</strong><small>{row.group}</small></td>
        <td>{kinds[row.kind]}</td><td className="performance-date">{row.date}</td>
        <td className="performance-number">
          {isQuality(row) ? <><span>{formatMetric(row, row.observed)}</span><small>{formatMetric(row, row.benchmark)}</small></>
            : (row.kind === 'budget' && (row.observed !== null || row.benchmark !== null)
              ? <><span>{formatMetric(row, row.observed)}</span><small>{formatMetric(row, row.benchmark)}</small></> : '—')}
        </td>
        <td className="performance-number">
          {isQuality(row) ? <><span>{asRate(row.proposedRate)}</span><small>{asRate(row.finalRate)}</small></>
            : row.amount ? '−' + asMoney(row.amount) : '—'}
        </td>
        <td><span className="performance-status" data-status={needsReview(row) ? 'pending' : row.status}>{reviewStatus(row)}</span></td>
        <td className="business-filter"><DetailsButton row={row} open={open} canReview={canReview} /></td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function PerformanceRows({ rows, open, canReview, perDelay }: {
  rows: PerformanceRow[]; open: OpenRow; canReview: boolean; perDelay: number;
}) {
  const delays = rows.filter(row => row.delay);
  const other = rows.filter(row => !row.delay);
  return <>
    {delays.length > 0 && <DelayTable rows={delays} open={open} canReview={canReview} perDelay={perDelay} />}
    {(other.length > 0 || delays.length === 0) && <ReviewTable rows={other} open={open} canReview={canReview} />}
  </>;
}

function AmountSummary({ result, baseAmount }: { result: PerformanceResult; baseAmount: number }) {
  return <dl className="performance-summary">
    <div><dt>基础服务费</dt><dd>{asMoney(baseAmount)}</dd></div>
    <div><dt>推广绩效</dt><dd>{asMoney(result.promotionAmount)}</dd><span>系数 {asRate(result.promotionRate)}</span></div>
    <div><dt>非推广绩效</dt><dd>{asMoney(result.nonPromotionAmount)}</dd><span>系数 {asRate(result.nonPromotionRate)}</span></div>
    <div><dt>扣减前金额</dt><dd>{asMoney(result.beforeDeductions)}</dd></div>
    <div><dt>运营延期</dt><dd>{result.delayAmount ? '−' : ''}{asMoney(result.delayAmount)}</dd><span>{result.delayCount} 篇{result.delayDays !== undefined && ` · ${result.delayDays} 档`}</span></div>
    <div><dt>已计超支</dt><dd>{result.overspendAmount ? '−' : ''}{asMoney(result.overspendAmount)}</dd></div>
    <div className="performance-summary-total"><dt>本月试算</dt><dd data-performance-total>{asMoney(result.total)}</dd>{result.zeroDelivery && <span>零交付</span>}</div>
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
    confirmed: row.delay ? true : data.has('confirmed') || (!!row.trialReferences?.length && row.decision?.confirmed === true),
    ...(row.delay ? {delayBasis:row.delay.basis,delayDayReviews:(row.delay.dayItems ?? []).map(day=>({
      dayNumber:day.dayNumber,responsibility:field('delayResponsibility'+day.dayNumber) as DelayResponsibility,
      reason:field('delayReason'+day.dayNumber)||day.original.reason,original:day.original,
    }))} : {}),
    ...(field('group') ? { group: field('group') } : {}),
    ...(field('decisionEvidence') ? { decisionEvidence: field('decisionEvidence') } : {}),
    ...(metric ? { metric } : {}),
    ...(attribution ? { attribution } : {}),
    ...(isQuality(row) ? {
      excluded: data.has('excluded'),
      excludedSourceIds: data.getAll('excludedSourceIds').map(String),
      ...(row.trialReferences?.length || row.decision?.trialSourceIds !== undefined ? {
        trialSourceIds: data.has('excluded') ? [] : data.getAll('trialSourceIds').map(String),
      } : {}),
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
function DelayDayReviewFields({row,readOnly=false,onSummaryChange}:{row:PerformanceRow;readOnly?:boolean;onSummaryChange?:(summary:DelayReviewSummary)=>void}) {
  const days=row.delay?.dayItems ?? [];
  const [values,setValues]=useState(()=>initialDelayReviewValues(row));
  const changed=(number:number,key:'responsibility'|'reason',value:string)=>{
    const next={...values,[number]:{...values[number],[key]:value}};
    setValues(next);
    onSummaryChange?.(summarizeDelayReview(row,next));
  };
  return <section className="performance-day-review" data-delay-arbitration>
    <div className="performance-day-heading"><h3>逐日核实</h3><span>共 {days.length} 天</span></div>
    {row.decision?.waivedDelayDays !== undefined && row.decision.delayDayReviews === undefined && <p className="performance-legacy-delay">原记录未保存逐日判断。保存本次仲裁后，将按下面的结果更新扣款。</p>}
    <div className="performance-day-scroll"><table className="performance-day-table">
      <colgroup><col className="performance-day-period-col"/><col className="performance-day-original-col"/><col className="performance-day-final-col"/><col/></colgroup>
      <thead><tr><th scope="col">延期时段</th><th scope="col">原填写记录</th><th scope="col">最终归属</th><th scope="col">核实备注</th></tr></thead>
      <tbody>{days.map(day=>{
        const value=values[day.dayNumber];
        const adjusted=!!value?.responsibility && (value.responsibility!==day.original.responsibility || !!value.reason.trim()&&value.reason.trim()!==day.original.reason);
        const from=businessDateTime(day.from),through=businessDateTime(day.through),sameDay=from.slice(0,10)===through.slice(0,10);
        return <tr key={day.dayNumber} data-delay-review-day={day.dayNumber} data-adjusted={adjusted||undefined}>
          <th scope="row"><span className="performance-day-period" title={from+' 至 '+through}><small>第{day.dayNumber}天</small><span>{from.slice(5,10)}{!sameDay&&' → '+through.slice(5,10)}</span><small>{from.slice(11)}—{through.slice(11)}</small></span><span className="performance-sr-only">{from} 至 {through}</span></th>
          <td className="performance-day-original"><span>{day.original.responsibility ? delayResponsibilityNames[day.original.responsibility] : '未填写'}</span><p>{day.original.reason || '未填写延期说明'}</p></td>
          <td>{readOnly ? <span>{delayResponsibilityNames[value?.responsibility] ?? '未判断'}</span> : <><select name={'delayResponsibility'+day.dayNumber} aria-label={'第'+day.dayNumber+'天最终归属'} required value={value?.responsibility} onChange={event=>changed(day.dayNumber,'responsibility',event.target.value)}>
            <option value="">请选择</option><option value="self">运营原因</option><option value="requester">需求原因</option><option value="external">其他非运营</option>
          </select>{adjusted&&<small className="performance-day-adjusted">已调整</small>}</>}</td>
          <td>{readOnly ? <p className="performance-day-final-note">{value?.reason || day.original.reason}</p> : <textarea rows={1} name={'delayReason'+day.dayNumber} aria-label={'第'+day.dayNumber+'天核实备注'} value={value?.reason} onChange={event=>changed(day.dayNumber,'reason',event.target.value)} placeholder={day.original.reason ? '沿用原备注' : '填写核实备注'} required={!day.original.reason.trim()} maxLength={500}/>}</td>
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}

function ReviewFields({ row, agreementApplies, rules, onDelaySummaryChange }: { row: PerformanceRow; agreementApplies: boolean; rules: PerformanceRules; onDelaySummaryChange?:(summary:DelayReviewSummary)=>void }) {
  const value = row.decision;
  if (row.delay?.dayItems) return <DelayDayReviewFields row={row} onSummaryChange={onDelaySummaryChange}/>;
  const rateOptions = row.kind === 'promotion' ? rules.promotionRates : rules.nonPromotionRates;
  const trialReferences = row.trialReferences ?? [];
  const qualityFields = isQuality(row) && <div className="performance-fields">
      <label>业务用途<select name="group" defaultValue={value?.group ?? ''}>
        <option value="">沿用原排期用途</option>
        {(row.comparisonGroups ?? []).map(group => <option key={group} value={group}>{group}</option>)}
      </select></label>
      <label>最终档位<select name="rate" defaultValue={value?.rate ?? ''}>
        <option value="">沿用系统建议</option>{rateOptions.map(rate => <option key={rate} value={rate}>{asRate(rate)}</option>)}
      </select></label>
      {row.kind === 'promotion' && <label>约定有效留资人数<input name="leadTarget" type="number" min="1" step="1" defaultValue={value?.leadTarget ?? ''} /></label>}
      {row.kind === 'non_promotion' && <label>适用指标<select name="metric" defaultValue={value?.metric ?? 'default'}>
        <option value="default">按帖子用途判断</option><option value="both">点击率 40%＋3 秒阅读率 60%</option>
        <option value="click">点击率</option><option value="reading">3 秒阅读率</option>
      </select></label>}
    </div>;
  const excludePost = isQuality(row) && <label className="performance-check"><input name="excluded" type="checkbox" defaultChecked={value?.excluded} />本篇排除出绩效</label>;
  const evidence = <label>核对依据<input name="decisionEvidence" required={!!row.delay} defaultValue={value?.decisionEvidence ?? ''} maxLength={1000} placeholder="可填写沟通记录或资料位置" /></label>;
  const note = <label>{trialReferences.length ? '核对理由' : '终审理由'}<textarea name="note" rows={3} required maxLength={1000} defaultValue={value?.note ?? ''} /></label>;
  if (trialReferences.length) return <>
    <fieldset className="performance-source-list performance-trial-references">
      <legend>选择试算参考</legend>
      <p>勾选本篇可采用的历史。都留空则按无基准试算。</p>
      {trialReferences.map(source => <label key={source.id} className="performance-check">
        <input type="checkbox" name="trialSourceIds" value={source.id} defaultChecked={value?.trialSourceIds?.includes(source.id)} />
        <span className="performance-reference-copy">{source.label}<small>
          {source.date && <><time dateTime={source.date}>{source.date}</time> · </>}{source.detail}
          {source.backfilledOn && <> · <span className="performance-backfill-date"><time dateTime={source.backfilledOn}>{source.backfilledOn}</time> 补录</span></>}
        </small></span>
        <strong className="performance-number performance-reference-value">{formatMetric(row, source.value)}</strong>
      </label>)}
    </fieldset>
    {note}
    <details className="performance-extra-review">
      <summary>其他核对选项</summary>
      <div>{qualityFields}{excludePost}{evidence}</div>
    </details>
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
    {isQuality(row) && row.sources.length > 0 && <fieldset className="performance-source-list">
      <legend>历史对照</legend>
      {row.sources.map(source => <label key={source.id} className="performance-check">
        <input type="checkbox" name="excludedSourceIds" value={source.id} defaultChecked={value?.excludedSourceIds?.includes(source.id)} />
        <span>{source.label}<small>{formatMetric(row, source.value)}</small></span><span className="performance-muted">排除</span>
      </label>)}
    </fieldset>}
    {excludePost}
    {evidence}
    {note}
    {!row.delay && <label className="performance-check"><input name="confirmed" type="checkbox" defaultChecked={value?.confirmed} />确认已核对依据</label>}
  </>;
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
  const [surface, setSurface] = useState<HTMLElement | null>(null);
  const [proposal, setProposal] = useState<PerformanceWorkspace | null>(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeError, setNoticeError] = useState(false);
  const [detailMessage, setDetailMessage] = useState('');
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
  const delay = proposedRow?.delay ?? row?.delay;
  const historical = workspace.viewingVersion !== undefined;
  const canEdit = workspace.canReview && !historical && workspace.status === 'draft';
  const { rules } = workspace;
  const daySummary=row?.delay?.dayItems&&(canEdit||row.decision?.delayDayReviews)
    ? arbitrationSummary?.rowId===row.id ? arbitrationSummary : summarizeDelayReview(row,initialDelayReviewValues(row))
    : null;
  const showInspectorFooter = Boolean((row && canEdit) || daySummary || detailMessage || (proposal?.result && workspace.result));
  useEffect(()=>{if(surface)surface.dataset.dailyDelay=String(!!row?.delay?.dayItems);},[surface,row?.id]);
  const pending = canEdit ? workspace.rows.filter(needsReview) : [];
  const pendingDelayAmount = pending.reduce((sum, row) => sum + (row.delay?.days ?? 0) * rules.perDelay, 0);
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
          setArbitrationSummary(null);
          setProposal(null);
          setDetailMessage('');
        },
        select: id => {
          setSelected(id);
          if (id === null) {setProposal(null);setArbitrationSummary(null);}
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
    if (surface && id && workspaceRef.current.rows.some(item => item.id === id)) controller.current?.open(id, null, false);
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
    if (!row || !form || !canEdit || lock.current) return;
    const previewingTrial = action === 'preview' && !!row.trialReferences?.length;
    if (!previewingTrial && !form.reportValidity()) return;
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
          if (!await window.businessConfirm('本月试算 ' + observed, { title: '保存核对', confirmLabel: '确认保存', cancelLabel: '继续核对' })) return;
        }
      }
      const next = await requestWorkspace({ ...base, action: 'save', decisions });
      setWorkspace(next);
      setNoticeError(false);
      setNotice('核对已保存。');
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
        { title: action === 'finalize' ? '终审确认' : '更正本月', confirmLabel: action === 'finalize' ? '确认本月' : '开始更正', cancelLabel: '取消' },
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
      <header className="performance-section-head">
        <div><h1 id="performance-monthly-heading">月度核算</h1><p>{workspace.month}{staffLabel ? ' · ' + staffLabel : ''}</p></div>
        {workspace.result && <div className="business-filter performance-actions">
          <span className="performance-status" data-status={workspace.status === 'confirmed' ? 'ready' : 'pending'}>{workspace.status === 'confirmed' ? '已确认' : '试算'}</span>
          {workspace.canReview && !historical && workspace.staff && (workspace.status === 'confirmed'
            ? <button type="button" className="business-action-secondary" disabled={!!busy} onClick={() => void changeStatus('reopen')}>更正本月</button>
            : <button type="button" className="business-action-primary" data-performance-finalize disabled={!workspace.canFinalize || !!busy} onClick={() => void changeStatus('finalize')}>{busy === 'finalize' ? '正在确认…' : '终审确认'}</button>)}
        </div>}
      </header>
      {workspace.result ? <>
        <AmountSummary result={workspace.result} baseAmount={rules.baseAmount} />
        {(workspace.proposedResult || workspace.canReview && !workspace.canFinalize && workspace.status === 'draft') && <div className="performance-guidance">
          {workspace.proposedResult && <p className="performance-review-totals">
            <span>系统建议 <strong>{asMoney(workspace.proposedResult.total)}</strong></span>
            {pendingDelayAmount > 0
              ? <span>待核对延期 <strong>{asMoney(pendingDelayAmount)}</strong></span>
              : <span>{workspace.status === 'confirmed' ? '终审调整' : '本次调整'} <strong>{signedMoney(workspace.result.total - workspace.proposedResult.total)}</strong></span>}
          </p>}
          {workspace.canReview && !workspace.canFinalize && workspace.status === 'draft' && <p>{pending.length
            ? '完成待核对项目后可终审。'
            : '终审用于已经结束且依据完整的月份。'}</p>}
        </div>}
        <PerformanceRows rows={workspace.rows} open={open} canReview={canEdit} perDelay={rules.perDelay} />
      </> : <p className="performance-empty">{workspace.canReview ? '请选择有绩效记录的人员。' : '本月暂无已确认的核算结果。'}</p>}
    </section>
    {view === 'monthly' && (workspace.pendingDeliveries?.length ?? 0) > 0 &&
      <PendingDeliveries entries={workspace.pendingDeliveries!} frozen={workspace.status === 'confirmed'} />}
    {workspace.canReview && !historical && <section className="performance-surface" hidden={view !== 'review'} aria-labelledby="performance-review-heading">
      <header className="performance-section-head">
        <div><h1 id="performance-review-heading">待核对 ({pending.length})</h1><p>{workspace.month}{staffLabel ? ' · ' + staffLabel : ''}</p></div>
        <label className="performance-kind-filter">核对事项<select value={kind} onChange={event => setKind(event.target.value)}>
          <option value="all">全部事项</option>{Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
      </header>
      <PerformanceRows rows={filtered} open={open} canReview={canEdit} perDelay={rules.perDelay} />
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
            {workspace.month === rules.trialReferenceMonth && !workspace.agreementApplies && <li>本月可核对同类、同节点且观察天数最多差一天的非推广历史。补登单独标明，主管选用并说明后才参与试算。</li>}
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
        {row?.delay?.dayItems ? <div className="performance-delay-context">
          <h2 id="performance-review-inspector-title"><span>延期仲裁</span><strong>{row.title}</strong></h2>
          <div className="performance-delay-meta"><span>应发 {businessDateTime(delay!.plannedAt)}</span><span>实发 {delay!.actualAt ? businessDateTime(delay!.actualAt) : '尚未登记'}</span><span>{delay!.month} 核算 · {row.status==='pending'?'待保存仲裁':'已保存仲裁'}</span></div>
        </div> : <div><h2 id="performance-review-inspector-title" title={row?.title}>{row?.title ?? '绩效核对详情'}</h2>{row && <p>{kinds[row.kind]} · {row.date}</p>}</div>}
        <button type="button" aria-label="关闭核对详情" data-close-inspector>×</button>
      </header>
      <div data-inspector-body className="performance-inspector-body">
        {row && <>
          {!delay?.dayItems && <section className="performance-observation">
            <h3>{delay ? '发布与核算' : observation?.metric || kinds[row.kind]}</h3>
            <dl className="performance-observation-grid">
              <div className="performance-observation-context"><dt>业务用途</dt><dd>{row.group || '—'}</dd></div>
              {(isQuality(row) || row.kind === 'budget') && <>
                <div><dt>实际</dt><dd>{formatMetric(row, observation?.observed ?? null)}</dd></div>
                <div><dt>{row.kind === 'budget' ? '额度' : '同类基准'}</dt><dd>{formatMetric(row, proposedRow ? proposedRow.benchmark : row.benchmark)}</dd></div>
              </>}
              {isQuality(row) && <>
                <div><dt>系统建议</dt><dd>{asRate(proposedRow ? proposedRow.proposedRate : row.proposedRate)}</dd></div>
                <div><dt>最终档位</dt><dd>{asRate(proposedRow ? proposedRow.finalRate : row.finalRate)}</dd></div>
              </>}
              {delay && <>
                <div><dt>应发时间</dt><dd><RecordedTime value={delay.plannedAt} /></dd></div>
                <div><dt>实发时间</dt><dd><RecordedTime value={delay.actualAt} empty="尚未登记" /></dd></div>
                <div><dt>登记时间</dt><dd><RecordedTime value={delay.registeredAt} /></dd></div>
                <div><dt>核算月份</dt><dd>{delay.month}{delay.backfill && ' · 往月补登'}</dd></div>
                <div><dt>延期档数</dt><dd>{delay.days} 档{delay.waivedDays > 0 && ' · 豁免 ' + delay.waivedDays + ' 档'}</dd></div>
                <div><dt>{proposedRow || row.status !== 'pending' ? '核对扣减' : '拟扣减'}</dt>
                  <dd>{asMoney(proposedRow?.amount ?? (row.status === 'pending' ? delay.days * rules.perDelay : row.amount))}</dd></div>
              </>}
              {row.dependencyDeadline && <div><dt>最晚提需求</dt><dd>{businessDateTime(row.dependencyDeadline)}</dd></div>}
            </dl>
            {row.observationDetail && <p>{row.observationDetail}</p>}
            {observation?.note && <p>{observation.note}</p>}
            {observation?.warning && <p className="performance-warning">{observation.warning}</p>}
            <a href={scheduleHref(row.scheduleId, row.scheduleMonth ?? workspace.month)} target="_blank" rel="noopener">查看原排期 ↗</a>
          </section>}
          {!delay && row.sources.length > 0 && (!canEdit || !isQuality(row)) && <section className="performance-observation"><h3>原始依据</h3>
            <ul>{row.sources.map(source => <li key={source.id}>{source.label}{source.date && ' · ' + source.date}{source.value === null ? '' : ' · ' + formatMetric(row, source.value)}
              {row.decision?.excludedSourceIds?.includes(source.id) ? ' · 已排除' : ''}
              {source.detail && <small>{source.detail}{source.backfilledOn && ' · ' + source.backfilledOn + ' 补录'}</small>}</li>)}</ul>
          </section>}
          {canEdit ? <form key={row.id} ref={reviewForm} className="business-form performance-form" id="performance-review" onSubmit={event => {
            event.preventDefault();
            void review('save');
          }} onChange={event => {
            if (!(row.trialReferences?.length && event.target instanceof HTMLTextAreaElement && event.target.name === 'note')) setProposal(null);
            setDetailMessage('');
          }}>
            <fieldset className="performance-review-edit" disabled={!!busy}><ReviewFields row={row} agreementApplies={workspace.agreementApplies} rules={rules} onDelaySummaryChange={setArbitrationSummary}/></fieldset>
          </form> : <>
            {row.decision?.note && <section className="performance-observation"><h3>终审理由</h3><p>{row.decision.note}</p>
              {row.decision.decisionEvidence && <p>{row.decision.decisionEvidence}</p>}
              {row.decision.agreementScope && <p>协议计入条款 {row.decision.agreementScope}</p>}
            </section>}
          </>}
          {delay?.dayItems && !canEdit && row.decision?.delayDayReviews && <DelayDayReviewFields key={row.id} row={row} readOnly/>}
          {delay && <details className="performance-observation performance-delay-evidence">
            <summary>原始记录{row.sources.length > 0 && ' (' + row.sources.length + ')'}</summary>
            <dl className="performance-observation-grid">
              <div><dt>截止时间</dt><dd><RecordedTime value={delay.cutoffAt} /></dd></div>
              <div><dt>累计超时</dt><dd>{delay.lateMinutes >= 60 ? Math.floor(delay.lateMinutes / 60) + ' 小时 ' : ''}{delay.lateMinutes % 60 ? delay.lateMinutes % 60 + ' 分钟' : delay.lateMinutes === 0 ? (delay.days ? '不足 1 分钟' : '0 分钟') : ''}</dd></div>
            </dl>
            {row.sources.length > 0 && <ul>{row.sources.map(source => <li key={source.id}>{source.label}
              {source.detail && <small>{source.detail}</small>}</li>)}</ul>}
          </details>}
        </>}
      </div>
      {showInspectorFooter && <footer className="business-inspector-actions performance-inspector-actions">
        <div className="performance-inspector-feedback">
          {daySummary&&<div className="performance-day-summary" aria-live="polite">
            <div><span>{canEdit?'本帖预计扣款':'本帖核定扣款'}</span> <strong data-arbitration-amount>{asMoney(daySummary.operational*rules.perDelay)}</strong></div>
            <p>运营 <strong data-arbitration-operational>{daySummary.operational}</strong> 天<span> · </span>非运营 <strong>{(row?.delay?.dayItems?.length??0)-daySummary.operational-daySummary.unknown}</strong> 天{daySummary.unknown>0&&<><span> · </span>待核实 <strong>{daySummary.unknown}</strong> 天</>}</p>
            <small>运营责任每日 {wholeMoney.format(rules.perDelay)} 元</small>
          </div>}
          {detailMessage && <p role="alert" className="performance-error">{detailMessage}</p>}
          {proposal?.result && workspace.result && <p role="status" data-performance-preview>
            {row?.delay?.dayItems&&<span>本月试算</span>}<strong>{asMoney(workspace.result.total)} → {asMoney(proposal.result.total)}</strong>
            <span>{'（' + signedMoney(proposal.result.total - workspace.result.total) + '）'}</span>
          </p>}
        </div>
        {row && canEdit && <div className="performance-actions">
          <button type="button" className="business-action-secondary" disabled={!!busy} onClick={() => void review('preview')}>{busy === 'preview' ? '正在预览…' : '预览金额'}</button>
          <button type="submit" form="performance-review" className="business-action-primary" disabled={!!busy}>{busy === 'save' ? '正在保存…' : row.delay?.dayItems ? '保存仲裁' : '保存核对'}</button>
        </div>}
      </footer>}
    </>, surface)}
  </div>;
}
