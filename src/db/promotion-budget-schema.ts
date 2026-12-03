import {sql} from 'drizzle-orm';
import {check,integer,jsonb,pgTable,text,timestamp,uuid} from 'drizzle-orm/pg-core';
import {operationsContent,operationsContentSchedule} from './schema';

type BudgetValues = {testPlanFen:number|null;scaleCapFen:number|null;totalCapFen:number|null};
type BudgetChange = {at:string;effectiveOn?:string;actorId:string;reason:string;before:BudgetValues;after:BudgetValues};
type DependencyValues = {
  requiredBy:string|null;proposedAt:string|null;followUpAt:string|null;escalatedAt:string|null;note:string;
  receivedAt?:string|null;supplements?:string[];
};
type DependencyChange = {at:string;actorId:string;before:DependencyValues;after:DependencyValues};

export const operationsPromotionBudget = pgTable('operations_promotion_budget', {
  contentId:uuid('content_id').primaryKey().references(()=>operationsContent.id,{onDelete:'cascade'}),
  testPlanFen:integer('test_plan_fen'),
  scaleCapFen:integer('scale_cap_fen'),
  totalCapFen:integer('total_cap_fen'),
  revision:integer('revision').notNull().default(1),
  updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
  history:jsonb('history').$type<BudgetChange[]>().notNull().default([]),
}, table=>[
  check('operations_promotion_budget_positive',sql`(${table.testPlanFen} is null or ${table.testPlanFen} > 0) and (${table.scaleCapFen} is null or ${table.scaleCapFen} > 0) and (${table.totalCapFen} is null or ${table.totalCapFen} > 0)`),
]);

export const operationsScheduleDependency = pgTable('operations_schedule_dependency', {
  scheduleId:uuid('schedule_id').primaryKey().references(()=>operationsContentSchedule.id,{onDelete:'cascade'}),
  requiredBy:timestamp('required_by',{withTimezone:true}),
  proposedAt:timestamp('proposed_at',{withTimezone:true}),
  followUpAt:timestamp('follow_up_at',{withTimezone:true}),
  escalatedAt:timestamp('escalated_at',{withTimezone:true}),
  note:text('note').notNull().default(''),
  revision:integer('revision').notNull().default(1),
  updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
  history:jsonb('history').$type<DependencyChange[]>().notNull().default([]),
});
