import { annualSlot, blockDates, type PlanBlock } from './annual-plan-rules.mjs';
import type { AnnualTiming } from './schema';

type Dates = [string, string];
const day = (iso: string, delta: number) =>
  new Date(Date.parse(iso) + delta * 86400000).toISOString().slice(0, 10);

function gaps(start: string, end: string, occupied: Dates[]) {
  let left = start;
  const result: Dates[] = [];
  for (const [a, b] of [...occupied].sort(([a], [b]) => a.localeCompare(b))) {
    if (a > end) break;
    if (b < left) continue;
    if (a > left) result.push([left, day(a, -1)]);
    if (b >= end) return result;
    left = day(b, 1);
  }
  result.push([left, end]);
  return result;
}

export function datedBlock(base: PlanBlock, timing: AnnualTiming, year: number): PlanBlock {
  const startSlot = annualSlot(timing.a, year);
  return {
    ...base,
    timing,
    startSlot,
    endSlot: annualSlot(timing.b, year),
    promotionRanges:
      timing.mode === 'full' || timing.mode === 'two'
        ? [{ startSlot, endSlot: annualSlot(timing.stop || timing.b, year) }]
        : [],
  };
}

// 先平移完整日期，再扣除已排的每一天。已有安排即使属于另一个年度也不能覆盖。
export function copyGaps(
  block: PlanBlock,
  from: number,
  to: number,
  occupied: Dates[],
  kind: string,
): PlanBlock[] {
  const shift = (date: string) => {
    const y = Number(date.slice(0, 4)) + to - from;
    if (y < 2000 || y > 9999) throw new RangeError('年度超出范围');
    return (
      String(y) + (date.endsWith('-02-29') && new Date(y, 2, 0).getDate() === 28 ? '-02-28' : date.slice(4))
    );
  };
  const t = block.timing;
  const [start, end] = t ? [shift(t.a), shift(t.b)] : blockDates(block, to);
  const ranges = gaps(start, end, occupied);
  const whole = ranges.length === 1 && ranges[0][0] === start && ranges[0][1] === end;
  if (!t && whole) return [block];
  const guess =
    whole && t?.guess ? t.guess.replace(/\d{4}(?=\s*年)/g, (y) => String(Number(y) + to - from)) : undefined;
  const fees: Dates[] = t
    ? t.mode === 'two' || t.mode === 'full'
      ? [[start, t.stop ? shift(t.stop) : end]]
      : []
    : block.promotionRanges.map((r) => blockDates(r, to));
  return ranges.flatMap(([a, b]) => {
    const result: PlanBlock[] = [];
    const add = (a: string, b: string, mode: AnnualTiming['mode'], stop = '') => {
      result.push(datedBlock(block, { a, b, mode, stop, ...(guess ? { guess } : {}) }, to));
    };
    if (!fees.length) add(a, b, t?.mode ?? (kind === 'n' ? 'na' : 'org'));
    else {
      // 旧规划可能包含多次独立付费。部分被覆盖时保留其余日期的真实投放方式。
      let cursor = a;
      for (const [l, r] of fees) {
        if (r < cursor || l > b) continue;
        if (l > cursor) add(cursor, day(l, -1), 'org');
        const left = l > cursor ? l : cursor;
        if (r >= b) {
          add(left, b, 'full');
          return result;
        }
        if (fees.length === 1) {
          add(left, b, 'two', r);
          return result;
        }
        add(left, r, 'full');
        cursor = day(r, 1);
      }
      if (cursor <= b) add(cursor, b, 'org');
    }
    return result;
  });
}
