export type PerformanceGradeKind = 'promotion' | 'non_promotion';

type GradeBand = {upper: number | null; inclusive: boolean; rate: number};

const promotionBands = [
  {upper: 0.7, inclusive: true, rate: 1.5},
  {upper: 0.8, inclusive: true, rate: 1.2},
  {upper: 1.1, inclusive: true, rate: 1},
  {upper: 1.3, inclusive: false, rate: 0.8},
  {upper: null, inclusive: false, rate: 0.6},
] as const satisfies readonly GradeBand[];

const nonPromotionBands = [
  {upper: -0.1, inclusive: false, rate: 0.9},
  {upper: 0.1, inclusive: false, rate: 1},
  {upper: 0.2, inclusive: false, rate: 1.05},
  {upper: null, inclusive: false, rate: 1.1},
] as const satisfies readonly GradeBand[];

export const promotionRates: readonly number[] = promotionBands.map(band => band.rate).reverse();
export const nonPromotionRates: readonly number[] = nonPromotionBands.map(band => band.rate);

function rateFor(value: number, bands: readonly GradeBand[]) {
  if (Number.isNaN(value)) return 1;
  return bands.find(({upper, inclusive}) => upper === null ||
    (Math.abs(value - upper) < 1e-9 ? inclusive : value < upper))?.rate ?? 1;
}

export function promotionGrade(actual: number, baseline: number) {
  return rateFor(actual / baseline, promotionBands);
}

export function nonPromotionGrade(improvement: number) {
  return rateFor(improvement, nonPromotionBands);
}

export function performanceRangeGrade(kind: PerformanceGradeKind, observed: number, baseline: number) {
  return kind === 'promotion' ? promotionGrade(observed, baseline) : nonPromotionGrade(observed / baseline - 1);
}

export interface PerformanceGradeRange {
  rate: number;
  min: number | null;
  max: number | null;
  minInclusive: boolean;
  maxInclusive: boolean;
}

/** Intervals are ordered by the measured value, from lowest to highest. */
export function performanceGradeRanges(kind: PerformanceGradeKind, baseline: number): PerformanceGradeRange[] {
  if (!Number.isFinite(baseline) || baseline <= 0) return [];
  const bands: readonly GradeBand[] = kind === 'promotion' ? promotionBands : nonPromotionBands;
  const toActual = (threshold: number) => baseline * (kind === 'promotion' ? threshold : 1 + threshold);
  return bands.map(({upper, inclusive, rate}, index) => {
    const previous = bands[index - 1];
    return {
      rate,
      min: previous?.upper == null ? null : toActual(previous.upper),
      max: upper === null ? null : toActual(upper),
      minInclusive: previous?.upper != null && !previous.inclusive,
      maxInclusive: inclusive,
    };
  });
}
