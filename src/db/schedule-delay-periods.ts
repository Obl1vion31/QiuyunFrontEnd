import {delayDayMs, delayStartsAt} from './schedule-rules.mjs';

export type DelayResponsibility = 'self' | 'requester' | 'external';
export type DailyDelayPeriod = {dayNumber:number; from:string; through:string};
/** 真实发生的非零时段；保留原天号，零长度旧边界记录另作只读依据。 */
export function dailyDelayPeriods(planned:Date, through:Date, now=through):DailyDelayPeriod[] {
  const start=delayStartsAt(planned).getTime(), end=Math.min(through.getTime(),now.getTime());
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return [];
  return Array.from({length:Math.ceil((end-start)/delayDayMs)},(_,index)=>({dayNumber:index+1,
    from:new Date(start+index*delayDayMs).toISOString(), through:new Date(Math.min(end,start+(index+1)*delayDayMs)).toISOString()}));
}
