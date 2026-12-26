export const operationTypes=['promotion_only','promotion_then_continuous','non_promotion_standard','non_promotion_instant'] as const;
export type OperationType=typeof operationTypes[number];
export const operationTypeLabels:Record<OperationType,string>={promotion_only:'纯推广',promotion_then_continuous:'推广后持续复盘帖',non_promotion_standard:'非推广常规',non_promotion_instant:'非推广即时'};
export const isPromotionType=(type:OperationType)=>type==='promotion_only'||type==='promotion_then_continuous';
export const operationMode=(type:OperationType):'standard'|'instant'|'continuous'=>type==='non_promotion_standard'?'standard':type==='non_promotion_instant'?'instant':'continuous';

export type OperationCategory = {id:string; subjectId:string; defaultOperationType?:OperationType};

export function configuredOperationType(categories:OperationCategory[],subjectId:string,categoryId:string) {
 return categories.find(c=>c.subjectId===subjectId&&c.id===categoryId)?.defaultOperationType??defaultOperationType(categoryId);
}

/** 新建来源按明确分类给出默认值，人工选择及既有帖子仍保留。 */
export function defaultOperationType(categoryId:string):OperationType {
 if(['mock-exam','promotional-handout'].includes(categoryId))return 'promotion_then_continuous';
 if(['small-class-or-tutoring','large-class','intensive-course','interview-course'].includes(categoryId))return 'promotion_only';
 return 'non_promotion_standard';
}

// 同类运营方式始终相邻。默认类型所在的组排在前面，组内顺序固定。
export function bookingTypeGroups(selected?:OperationType) {
 const groups=[
   {label:'非推广', options:operationTypes.filter(t=>!isPromotionType(t))},
   {label:'推广', options:operationTypes.filter(isPromotionType)},
 ];
 return selected&&isPromotionType(selected)?groups.reverse():groups;
}
