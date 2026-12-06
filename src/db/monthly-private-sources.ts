import type {DemandType,PrivateCounts,PrivateData,SourcePrivateData,StoredPrivateData,LegacySourcePrivateData,MonthlySourcePrivateData,UnassignedPromotionRow} from './monthly-plan-types';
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
 if(isSourcePrivateData(data)&&data.schemaVersion===3)return structuredClone({schemaVersion:3,promotion:data.promotion,followups:data.followups,unassigned:data.unassigned,nonPromotion:data.nonPromotion,note:data.note,...(data.legacyRecord?{legacyRecord:data.legacyRecord}:{})});
 if(!isSourcePrivateData(data))return {...emptyMonthlySourceData(),note:data.note,legacyRecord:structuredClone(data)};
 const unassigned:UnassignedPromotionRow[]=[];
 const promotion=data.promotion.map(row=>{
  // Added contacts belong to the recorded month; old outcomes have no acquisition month.
  if((row.consulted??0)>0||(row.converted??0)>0){
   unassigned.push({subjectId:row.subjectId,demand:row.demand,consulted:row.consulted,converted:row.converted});
   return {...row,consulted:null,converted:null};
  }
  return {...row};
 });
 return {...emptyMonthlySourceData(),promotion,unassigned,nonPromotion:data.nonPromotion.map(row=>({...row,kind:null})),note:data.note};
}
export function sumPrivateCounts(rows:PrivateCounts[]):PrivateCounts{
 return Object.fromEntries(privateFields.map(key=>[key,rows.some(row=>row[key]===null)?null:rows.reduce((n,row)=>n+(row[key]??0),0)])) as PrivateCounts;
}
export function sourceCountsProjection(data:SourcePrivateData):PrivateData{
 const promotion=data.promotion.map(row=>{
  const pending=data.schemaVersion===3?data.unassigned.find(value=>sourceKey(value)===sourceKey(row)):undefined;
  if(!pending)return row;
  return {...row,...Object.fromEntries(followupFields.filter(key=>pending[key]!==0).map(key=>[key,null]))};
 });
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
 if(data.schemaVersion===3)for(const row of data.unassigned)keys.set(sourceKey(row),row);
 return [...keys.values()].map(row=>({subjectId:row.subjectId,demand:row.demand,...(data.promotion.find(value=>sourceKey(value)===sourceKey(row))??emptyCounts())}));
}
export function attributionProblem(previous:MonthlySourcePrivateData,next:MonthlySourcePrivateData):string|null{
 const before=new Map(previous.unassigned.map(row=>[sourceKey(row),row]));
 for(const row of next.unassigned){
  const old=before.get(sourceKey(row));
  if(!old||followupFields.some(key=>row[key]!==old[key]))return '待核对的原有人数不能直接改写，请先核对归属。';
 }
 for(const old of previous.unassigned){
  const key=sourceKey(old),kept=next.unassigned.some(row=>sourceKey(row)===key);
  const original=previous.promotion.find(row=>sourceKey(row)===key);
  const current=next.promotion.find(row=>sourceKey(row)===key);
  const afterFollowups=next.followups.filter(row=>sourceKey(row)===key);
  if(kept){
   if(followupFields.some(field=>(original?.[field]??null)!==(current?.[field]??null)))return '这项人数的来源月份尚未核对，请先点击“核对归属”。';
   const oldFollowups=previous.followups.filter(row=>sourceKey(row)===key);
   const signature=(rows:typeof oldFollowups)=>rows.map(row=>[followupKey(row),row.consulted,row.converted].join('|')).sort().join(';');
   if(signature(oldFollowups)!==signature(afterFollowups))return '这项人数的来源月份尚未核对，请先点击“核对归属”。';
  }else{
   for(const field of followupFields){
    if(old[field]===null)continue;
    const values=[current?.[field]??null,...afterFollowups.map(row=>row[field])];
    if(values.some(value=>value===null)||values.reduce<number>((sum,value)=>sum+(value??0),0)!==old[field])return '分配后的意向、成交合计须与原有人数一致；请先保存归属，再更正人数。';
   }
  }
 }
 return null;
}
export type PrivateSourceReference={
 sourceMonth:string;subjectId:string;demand:string;consulted:number|null;converted:number|null;
 status:'recorded'|'unassigned'|'missing';
};
export function privateSourceReferences(sourceMonth:string,data?:StoredPrivateData|null):PrivateSourceReference[]{
 if(!data||!isSourcePrivateData(data))return [];
 return data.promotion.map(row=>{
  const pending=data.schemaVersion===3?data.unassigned.find(value=>sourceKey(value)===sourceKey(row)):row;
  const known=!pending||followupFields.every(field=>(pending[field]??0)===0);
  return {sourceMonth,subjectId:row.subjectId,demand:row.demand,consulted:known?row.consulted:pending?.consulted===0?0:null,converted:known?row.converted:pending?.converted===0?0:null,status:known?'recorded' as const:'unassigned' as const};
 });
}
export function privateCostChange(value:number|null,previous:number|null){
 if(value===null||previous===null)return null;
 const amount=Math.round((value-previous)*100)/100;
 return {amount,percent:previous===0?null:Math.round(amount/previous*1000)/10};
}
