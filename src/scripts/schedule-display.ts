import {businessDateTime} from './business-date';

export const completionLabels = {
  pending: '待发布',
  on_time: '按时发布',
  delayed: '延期发布',
  missing: '尚未登记',
};

type DisplayTime = Date | string;
export type ScheduleDisplayRow<T extends DisplayTime = DisplayTime> = {
  plannedPublishAt: T;
  actualPublishAt?: T | null;
};

/** 排期表的位置与时间只用实发优先；原应发仍交给计划、延期及绩效读取。 */
export function scheduleDisplayAt<T extends DisplayTime>(row: ScheduleDisplayRow<T>): T {
  return row.actualPublishAt || row.plannedPublishAt;
}

export function scheduleDisplayDateTime(row: ScheduleDisplayRow): string {
  const value = scheduleDisplayAt(row);
  // 客户端配置中的拆分控件值已经是上海本地时间，不能再按浏览器时区解释。
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
    ? value.replace('T', ' ')
    : businessDateTime(value);
}

export const scheduleDisplayMonth = (row: ScheduleDisplayRow) => scheduleDisplayDateTime(row).slice(0, 7);
export const compareScheduleDisplay = (a: ScheduleDisplayRow, b: ScheduleDisplayRow) =>
  scheduleDisplayDateTime(a).localeCompare(scheduleDisplayDateTime(b));
