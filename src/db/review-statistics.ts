export const versionCumulativeScope='version_cumulative' as const;
export type ReviewStatisticsScope=typeof versionCumulativeScope|'version_interval'|'post_cumulative'|'legacy_cumulative';
type MetricBasis={statisticsScope?:typeof versionCumulativeScope|null;statisticsFrom?:string|null};
export function reviewStatisticsScope(metric:MetricBasis,continuous:boolean):ReviewStatisticsScope{
 return metric.statisticsScope??(metric.statisticsFrom?'version_interval':continuous?'legacy_cumulative':'post_cumulative');
}
export function isCurrentContinuousMetric(metric:MetricBasis,statisticsFrom:string|null){
 return metric.statisticsScope===versionCumulativeScope&&metric.statisticsFrom===statisticsFrom;
}
export function formatReadDuration(value:number|string|null|undefined){return value==null?'—':Number(value)+' 秒';}
