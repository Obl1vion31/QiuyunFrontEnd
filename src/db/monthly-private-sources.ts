import type {DemandType,PrivateCounts,PrivateData,SourcePrivateData,StoredPrivateData,LegacySourcePrivateData,MonthlySourcePrivateData} from './monthly-plan-types';
import {emptyCounts} from './monthly-plan-types';

export const privateFields=['added','consulted','converted'] as const;
export const followupFields=['consulted','converted'] as const;
export const sourceKey=(row:{subjectId:string;demand:string})=>row.subjectId+':'+row.demand;
export const followupKey=(row:{sourceMonth:string;subjectId:string;demand:string})=>row.sourceMonth+':'+sourceKey(row);
export const isSourcePrivateData=(data:StoredPrivateData):data is SourcePrivateData=>'schemaVersion' in data&&(data.schemaVersion===2||data.schemaVersion===3);
export const emptySourcePrivateData=():LegacySourcePrivateData=>({schemaVersion:2,promotion:[],nonPromotion:[],note:''});
export const emptyMonthlySourceData=():MonthlySourcePrivateData=>({schemaVersion:3,promotion:[],followups:[],unassigned:[],nonPromotion:[],note:''});
export const privateCostBasis=(value:{sourceData?:SourcePrivateData|null;costBasis?:string})=>value.costBasis??(value.sourceData?.schemaVersion===3?'source_month':'calendar_month');
export const samePrivateCostBasis=(a:Parameters<typeof privateCostBasis>[0],b:Parameters<typeof privateCostBasis>[0])=>privateCostBasis(a)===privateCostBasis(b);

export function upgradePrivateSources(data?:StoredPrivateData|null):MonthlySourcePrivateData{
 if(!data)return emptyMonthlySourceData();
 if(!isSourcePrivateData(data))return {...emptyMonthlySourceData(),note:data.note,legacyRecord:structuredClone(data)};
 if(data.schemaVersion===2)return {...emptyMonthlySourceData(),promotion:structuredClone(data.promotion),nonPromotion:data.nonPromotion.map(row=>({...row,kind:null})),note:data.note};
 // Earlier readers moved existing monthly outcomes to this compatibility field.
 // The owner confirmed these counts belong to the recorded month; restore once, never add twice.
 const promotion=structuredClone(data.promotion);
 for(const previous of data.unassigned){
  const current=promotion.find(row=>sourceKey(row)===sourceKey(previous));
  if(current){current.consulted=previous.consulted;current.converted=previous.converted;}
  else promotion.push({...previous,added:null});
 }
 return structuredClone({schemaVersion:3,promotion,followups:data.followups,unassigned:[],nonPromotion:data.nonPromotion,note:data.note,...(data.legacyRecord?{legacyRecord:data.legacyRecord}:{})});
}
export function sumPrivateCounts(rows:PrivateCounts[]):PrivateCounts{
 return Object.fromEntries(privateFields.map(key=>[key,rows.some(row=>row[key]===null)?null:rows.reduce((n,row)=>n+(row[key]??0),0)])) as PrivateCounts;
}
export function sourceCountsProjection(data:SourcePrivateData):PrivateData{
 const promotion=data.promotion;
 const subjects=[...new Set(promotion.map(row=>row.subjectId))];
 return {total:data.schemaVersion===3&&!promotion.length?emptyCounts():sumPrivateCounts(promotion),rows:subjects.flatMap(subjectId=>{
  const rows=promotion.filter(row=>row.subjectId===subjectId);
  return [{subjectId,demand:'total' as const,...sumPrivateCounts(rows)},...rows];
 }),note:data.note};
}
export function privateUnitCosts(spend:number|null,counts:PrivateCounts){
 return Object.fromEntries(privateFields.map(key=>[key,spend!==null&&counts[key]!==null&&counts[key]!>0?Math.round(Math.round(spend*100)/counts[key]!)/100:null])) as PrivateCounts;
}
export function sourcePromotionRows(data:SourcePrivateData,scope:Array<{subjectId:string;demand:DemandType}>){
 const keys=new Map(scope.map(row=>[sourceKey(row),row]));
 for(const row of data.promotion)if(privateFields.some(key=>row[key]!==null))keys.set(sourceKey(row),row);
 return [...keys.values()].map(row=>({subjectId:row.subjectId,demand:row.demand,...(data.promotion.find(value=>sourceKey(value)===sourceKey(row))??emptyCounts())}));
}
export type PrivateSourceReference={
 sourceMonth:string;subjectId:string;demand:string;consulted:number|null;converted:number|null;
 status:'recorded'|'unassigned'|'missing';
};
export function privateSourceReferences(sourceMonth:string,data?:StoredPrivateData|null):PrivateSourceReference[]{
 if(!data||!isSourcePrivateData(data))return [];
 return upgradePrivateSources(data).promotion.map(row=>({sourceMonth,subjectId:row.subjectId,demand:row.demand,consulted:row.consulted,converted:row.converted,status:'recorded' as const}));
}
export function privateCostChange(value:number|null,previous:number|null){
 if(value===null||previous===null)return null;
 const amount=Math.round((value-previous)*100)/100;
 return {amount,percent:previous===0?null:Math.round(amount/previous*1000)/10};
}
