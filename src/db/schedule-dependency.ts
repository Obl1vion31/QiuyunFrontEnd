import {eq,inArray} from 'drizzle-orm';
import type {Database} from './client';
import type {OperationsUser} from '../auth/permissions';
import {operationsScheduleDependency} from './promotion-budget-schema';
import {StaleWriteError,WorkflowError,type Transaction} from './schedule-workflow';

type Reader = Database | Transaction;
type Dependency = typeof operationsScheduleDependency.$inferSelect;

function receivedFacts(row:Dependency|null) {
  // Older versions append events for the original fields only.
  const evidence = row?.history.findLast(event => event.after.receivedAt !== undefined);
  return {receivedAt:evidence?.after.receivedAt ?? null,supplements:evidence?.after.supplements ?? []};
}

function dependencyWithFacts(row:Dependency) {
  const evidence = receivedFacts(row);
  return {...row,...(evidence.receivedAt || evidence.supplements.length ? evidence : {})};
}
export type ScheduleDependencyInput = {
  dependencyRevision?:number;
  dependencyRequiredBy?:Date|null;
  dependencyProposedAt?:Date|null;
  dependencyReceivedAt?:Date|null;
  dependencySupplements?:Date[];
  dependencyFollowUpAt?:Date|null;
  dependencyEscalatedAt?:Date|null;
  dependencyNote?:string;
};
const dateFields = [
  ['requiredBy','dependencyRequiredBy'],
  ['proposedAt','dependencyProposedAt'],
  ['followUpAt','dependencyFollowUpAt'],
  ['escalatedAt','dependencyEscalatedAt'],
] as const;

export type ScheduleDependency = ReturnType<typeof dependencyWithFacts>;

export async function readScheduleDependencies(db:Reader,scheduleIds:string[]) {
  if (!scheduleIds.length) return new Map<string,ScheduleDependency>();
  const records = await db.select().from(operationsScheduleDependency).where(inArray(operationsScheduleDependency.scheduleId,scheduleIds));
  return new Map(records.map(row => [row.scheduleId,dependencyWithFacts(row)]));
}

export async function readScheduleDependency(db:Reader,scheduleId:string) {
  return (await readScheduleDependencies(db,[scheduleId])).get(scheduleId) ?? null;
}

function dependencyDiff(row:Dependency|null,input:ScheduleDependencyInput) {
  const previous = {
    requiredBy:row?.requiredBy?.toISOString() ?? null,proposedAt:row?.proposedAt?.toISOString() ?? null,
    followUpAt:row?.followUpAt?.toISOString() ?? null,escalatedAt:row?.escalatedAt?.toISOString() ?? null,note:row?.note ?? '',
    ...receivedFacts(row),
  };
  const next = {...previous,note:input.dependencyNote ?? previous.note};
  for (const [key,field] of dateFields) if (input[field] !== undefined) next[key] = input[field]?.toISOString() ?? null;
  if (input.dependencyReceivedAt !== undefined) next.receivedAt = input.dependencyReceivedAt?.toISOString() ?? null;
  if (input.dependencySupplements !== undefined) next.supplements = input.dependencySupplements.map(date => date.toISOString()).sort();
  return {previous,next,changed:JSON.stringify(previous) !== JSON.stringify(next)};
}

export async function scheduleDependencyChanged(db:Reader,scheduleId:string,input:ScheduleDependencyInput) {
  if (input.dependencyNote === undefined && input.dependencyReceivedAt === undefined && input.dependencySupplements === undefined
    && dateFields.every(([,field])=>input[field]===undefined)) return false;
  if (dateFields.some(([,field])=>input[field]!=null&&!(input[field] instanceof Date)) ||
    (input.dependencyReceivedAt != null && !(input.dependencyReceivedAt instanceof Date)) ||
    input.dependencySupplements?.some(date => !(date instanceof Date))) return true;
  return dependencyDiff(await readScheduleDependency(db,scheduleId),input).changed;
}

export async function saveScheduleDependency(db:Transaction,scheduleId:string,plannedAt:Date,input:ScheduleDependencyInput,actor:OperationsUser) {
  if (input.dependencyNote === undefined && input.dependencyReceivedAt === undefined && input.dependencySupplements === undefined
    && dateFields.every(([,field])=>input[field]===undefined)) return;
  const [row]=await db.select().from(operationsScheduleDependency).where(eq(operationsScheduleDependency.scheduleId,scheduleId)).for('update');
  const {previous,next,changed}=dependencyDiff(row ?? null,input);
  if (!changed) return;
  if ((input.dependencyRevision ?? 0) !== (row?.revision ?? 0))
    throw new StaleWriteError('提需求记录已被更新，请重新打开排期核对。');
  if (next.requiredBy && new Date(next.requiredBy) > plannedAt)
    throw new WorkflowError('最晚提需求时间不能晚于应发时间。',422);
  if (next.followUpAt && (!next.proposedAt || next.followUpAt < next.proposedAt))
    throw new WorkflowError('催办时间不能早于实际提需求时间。',422);
  if (next.proposedAt && next.receivedAt && next.receivedAt < next.proposedAt)
    throw new WorkflowError('收到需求时间不能早于提出需求时间。',422);
  const first = next.receivedAt ?? next.proposedAt;
  if (first && next.supplements.some(date => date < first))
    throw new WorkflowError('收到补充需求时间不能早于首次需求时间。',422);
  const now=new Date();
  if ([next.proposedAt,next.receivedAt,next.followUpAt,next.escalatedAt,...next.supplements].some(date => date && new Date(date) > now))
    throw new WorkflowError('需求沟通只记录已经发生的时间。',422);
  const update={
    requiredBy:next.requiredBy?new Date(next.requiredBy):null,proposedAt:next.proposedAt?new Date(next.proposedAt):null,
    followUpAt:next.followUpAt?new Date(next.followUpAt):null,escalatedAt:next.escalatedAt?new Date(next.escalatedAt):null,note:next.note,
    revision:(row?.revision ?? 0)+1,updatedAt:now,history:[...row?.history ?? [],{at:now.toISOString(),actorId:actor.id,before:previous,after:next}],
  };
  await db.insert(operationsScheduleDependency).values({scheduleId,...update})
    .onConflictDoUpdate({target:operationsScheduleDependency.scheduleId,set:update});
}
