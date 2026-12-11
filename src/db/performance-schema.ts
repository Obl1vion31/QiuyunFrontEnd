import {check, integer, jsonb, pgTable, primaryKey, text, timestamp} from 'drizzle-orm/pg-core';
import {sql} from 'drizzle-orm';
import {authUser} from './schema';
import type {PerformanceSnapshot, StoredPerformanceDecision} from './performance-types';
import type {PerformanceBaseline} from './performance-calculation';

export const operationsPerformanceAgreement = pgTable('operations_performance_agreement', {
  staffId: text('staff_id').notNull().references(() => authUser.id, {onDelete: 'restrict'}),
  effectiveMonth: text('effective_month').notNull(),
  version: integer('version').notNull(),
  reference: text('reference').notNull(),
  recordedBy: text('recorded_by').notNull().references(() => authUser.id, {onDelete: 'restrict'}),
  recordedAt: timestamp('recorded_at', {withTimezone: true}).notNull().defaultNow(),
}, t => [
  primaryKey({columns: [t.staffId, t.effectiveMonth, t.version]}),
  check('operations_performance_agreement_month', sql`${t.effectiveMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  check('operations_performance_agreement_version', sql`${t.version} > 0`),
]);

export const operationsPerformanceDraft = pgTable('operations_performance_draft', {
  staffId: text('staff_id').notNull().references(() => authUser.id, {onDelete: 'restrict'}),
  month: text('month').notNull(),
  revision: integer('revision').notNull(),
  status: text('status').$type<'draft' | 'confirmed'>().notNull().default('draft'),
  decisions: jsonb('decisions').$type<Record<string, StoredPerformanceDecision>>().notNull().default({}),
  baseline: jsonb('baseline').$type<PerformanceBaseline[]>(),
  updatedBy: text('updated_by').notNull().references(() => authUser.id, {onDelete: 'restrict'}),
  updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
}, t => [
  primaryKey({columns: [t.staffId, t.month]}),
  check('operations_performance_draft_month', sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  check('operations_performance_draft_revision', sql`${t.revision} > 0`),
  check('operations_performance_draft_status', sql`${t.status} IN ('draft','confirmed')`),
]);

export const operationsPerformanceVersion = pgTable('operations_performance_version', {
  staffId: text('staff_id').notNull().references(() => authUser.id, {onDelete: 'restrict'}),
  month: text('month').notNull(),
  version: integer('version').notNull(),
  snapshot: jsonb('snapshot').$type<PerformanceSnapshot>().notNull(),
  reviewedById: text('reviewed_by_id').notNull().references(() => authUser.id, {onDelete: 'restrict'}),
  reviewedByLabel: text('reviewed_by_label').notNull(),
  confirmedAt: timestamp('confirmed_at', {withTimezone: true}).notNull().defaultNow(),
}, t => [
  primaryKey({columns: [t.staffId, t.month, t.version]}),
  check('operations_performance_version_month', sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  check('operations_performance_version_number', sql`${t.version} > 0`),
]);
