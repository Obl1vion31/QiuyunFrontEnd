import { performanceGradeRanges, performanceRangeGrade } from '../db/performance-grade-rules';

type GradeKind = 'promotion' | 'non_promotion';

const numbers = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const coefficients = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 2 });

export default function PerformanceGradeRange({ kind, observed, baseline, applied }: {
  kind: GradeKind; observed: number; baseline: number; applied: number | null;
}) {
  const ranges = performanceGradeRanges(kind, baseline);
  if (!ranges.length) return null;

  const promotion = kind === 'promotion';
  const rate = performanceRangeGrade(kind, observed, baseline);
  const format = (value: number) => promotion ? '¥' + numbers.format(value) : numbers.format(value) + '%';
  const formatRate = (value: number) => coefficients.format(value);
  const thresholds = ranges.flatMap(band => band.max === null ? [] : [band.max]);
  const padding = baseline * 0.08;
  const lower = Math.max(0, Math.min(observed, thresholds[0]) - padding);
  const upperLimit = promotion ? Infinity : 100;
  const reachableThresholds = thresholds.filter(value => value < upperLimit);
  const upper = Math.min(upperLimit, Math.max(observed, baseline, ...reachableThresholds) + padding);
  const position = (value: number) => 100 * (value - lower) / (upper - lower);
  const displayThresholds = reachableThresholds.filter((value, index) => {
    const point = position(value);
    const previous = reachableThresholds[index - 1];
    return point >= 6 && point <= 94 && (previous === undefined || point - position(previous) >= 12);
  });
  const rangeText = (band: typeof ranges[number]) => {
    if (band.min === null) return (band.maxInclusive ? '≤ ' : '< ') + format(band.max!);
    if (band.max === null) return (band.minInclusive ? '≥ ' : '> ') + format(band.min);
    return format(band.min) + (band.minInclusive ? ' ≤ ' : ' < ') + '本帖' +
      (band.maxInclusive ? ' ≤ ' : ' < ') + format(band.max);
  };

  return <figure className="performance-range" data-performance-range={kind}>
    <figcaption>
      <span>{promotion ? '每人留资成本 · 越低越好' : '效果对比 · 越高越好'}</span>
      <strong>{formatRate(rate)} 档</strong>
    </figcaption>
    <div className="performance-range-values">
      <span><i className="performance-range-dot" aria-hidden="true" />本帖 <strong>{format(observed)}{promotion ? '/人' : ''}</strong></span>
      <span><i className="performance-range-reference" aria-hidden="true" />同类平均 <strong>{format(baseline)}{promotion ? '/人' : ''}</strong></span>
    </div>
    <div className="performance-range-plot" role="img" aria-label={'本帖 ' + format(observed) + '，同类平均 ' + format(baseline) + '，落在 ' + formatRate(rate) + ' 档'}>
      <div className="performance-range-bands" aria-hidden="true">
        {ranges.map(band => {
          const start = Math.max(lower, band.min ?? lower);
          const end = Math.min(upper, band.max ?? upper);
          const width = position(end) - position(start);
          if (width <= 0) return null;
          return <div key={band.rate} className="performance-range-band" data-performance-range-band={band.rate} data-right-edge={end === upper || undefined}
            data-level={band.rate < 1 ? 'below' : band.rate > 1 ? 'above' : 'average'}
            style={{ left: position(start) + '%', width: width + '%' }} title={formatRate(band.rate) + ' 档 · ' + rangeText(band)}>
            {width >= 11 && <span>{formatRate(band.rate)}</span>}
          </div>;
        })}
        <div className="performance-range-mark performance-range-mark-reference" data-performance-range-point="baseline"
          data-value={baseline} style={{ left: position(baseline) + '%' }} />
        <div className="performance-range-mark performance-range-mark-actual" data-performance-range-point="actual"
          data-value={observed} style={{ left: position(observed) + '%' }} />
      </div>
      <div className="performance-range-axis" aria-hidden="true">
        {reachableThresholds.map(value => <span key={value} data-performance-range-threshold data-value={value}
          style={{ left: position(value) + '%' }}>{displayThresholds.includes(value) && format(value)}</span>)}
      </div>
    </div>
    <div className="performance-range-footer">
      {applied !== null && applied !== rate && <span>本帖绩效按 <strong>{formatRate(applied)}</strong> 计</span>}
      <details className="performance-range-breaks">
        <summary>各档分界</summary>
        <dl>{ranges.map(band => <div key={band.rate}>
          <dt>{formatRate(band.rate)} 档</dt><dd>{rangeText(band)}</dd>
        </div>)}</dl>
      </details>
    </div>
  </figure>;
}
