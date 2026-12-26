import { weekOf, type PlanGroup } from './monthly-plan-types';
import type { MonthlyPlanDraft } from './monthly-plans';

export type BookingSlot = { id: string; revision: number; publishOn: string; title: string };
export type BookingSource = BookingSlot & { group: PlanGroup; ambiguous: boolean };

// 同一提前排期始终跟随约定日。更新已存在的月会时，优先使用尚未分周的空名额。
export function withBookings(draft: MonthlyPlanDraft, rows: BookingSource[]): MonthlyPlanDraft {
  const content = draft.content;
  const previous = content.items.filter((i) => i.booking);
  const current = rows.every((row) =>
    previous.some(
      (i) =>
        i.booking?.id === row.id &&
        i.booking.revision === row.revision &&
        i.groupId === row.group.id &&
        i.booking.publishOn === row.publishOn &&
        i.booking.title === row.title &&
        i.week === weekOf(row.publishOn) &&
        !i.scheduleId &&
        i.kind === 'new',
    ),
  );
  if (current && previous.length === rows.length) return draft;
  const next = structuredClone(draft);
  const { items, groups } = next.content;
  for (const item of [...items]) {
    if (!item.booking) continue;
    if (!rows.some((row) => row.id === item.booking!.id && row.group.id === item.groupId)) {
      const group = groups.find((g) => g.id === item.groupId);
      if (group?.id.startsWith('booking:') && item.id === item.booking.id) {
        group.quantity = Math.max(0, (group.quantity ?? 0) - 1);
        items.splice(items.indexOf(item), 1);
        if (!group.quantity) groups.splice(groups.indexOf(group), 1);
      } else {
        delete item.booking;
        item.week = null;
      }
    }
  }
  for (const { group, ambiguous: _, ...booking } of rows) {
    let g = groups.find((g) => g.id === group.id);
    if (!g) {
      g = { ...group };
      groups.push(g);
    }
    const candidates = items.filter((i) => i.groupId === g.id);
    const week = weekOf(booking.publishOn);
    const free = candidates.filter((i) => !i.booking && !i.scheduleId && i.kind === 'new');
    const slot =
      candidates.find((i) => i.booking?.id === booking.id) ??
      free.find((i) => !i.week) ??
      free.find((i) => i.week === week) ??
      free.at(-1);
    if (slot) {
      slot.booking = booking;
      slot.week = week;
    } else {
      const id = items.some((i) => i.id === booking.id) ? crypto.randomUUID() : booking.id;
      items.push({ id, week, kind: 'new', scheduleId: null, groupId: g.id, booking });
      g.quantity = Math.max(g.quantity ?? 0, candidates.length + 1);
    }
  }
  next.editorSteps = { ...next.editorSteps, original: 'quantity' };
  return next;
}
