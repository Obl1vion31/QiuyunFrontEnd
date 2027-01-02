import {createHash} from 'node:crypto';
import {and,asc,eq,inArray,isNull,ne,sql} from 'drizzle-orm';
import type {Database} from './client';
import {WorkflowError,type Transaction} from './schedule-workflow';
import {noteIdOn,type NoteIdPeriod} from './note-identity-rules';
import * as s from './schema';
import type {ResolvedPublicationNote} from './publication-note-link';
import {mayKeepEmptyPublicationLink} from './publication-rules.mjs';
import {publicationNoteId} from './publication-link.mjs';

type Reader=Database|Transaction;
export class NoteIdentityError extends WorkflowError {
  override readonly code:string;
  constructor(message:string,code='NOTE_ID_CHANGED',status=409){super(message,status);this.code=code;}
}
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const promotedHistory=sql<boolean>`exists(select 1 from operations_content_schedule ns where ns.content_version_id=${s.operationsContentVersion.id} and (ns.is_promoted or exists(select 1 from operations_promotion_campaign nc where nc.schedule_id=ns.id)))`;
const published=sql<boolean>`exists(select 1 from operations_content_schedule ns where ns.content_version_id=${s.operationsContentVersion.id} and ns.actual_publish_at is not null)`;

// 最早的帖子没有版本登记。它的 ID 只能给原版使用，不能带到后来创建的改帖。
export function legacyNoteIdFor(row:{versionNumber:number;sourceVersionId:string|null;actualPublishAt:Date|null;publicationUrl:string|null},
    baselineId:string|null|undefined, originalId:string|null) {
  if(!mayKeepEmptyPublicationLink(row))return null;
  return baselineId??(row.versionNumber===0&&!row.sourceVersionId?originalId:null);
}

/** 批量读取，不在每个日度记录或资料气泡中重复查库。 */
export async function readVersionNotes(db:Reader,versionIds:string[]) {
  const ids=[...new Set(versionIds)];
  const rows=ids.length?await db.select({id:s.operationsContentVersion.id,contentId:s.operationsContentVersion.contentId,
    versionNumber:s.operationsContentVersion.versionNumber,sourceVersionId:s.operationsContentVersion.sourceVersionId,workType:s.operationsContentVersion.workType,
    promoted:promotedHistory,published,originalId:s.operationsContent.platformNoteId}).from(s.operationsContentVersion)
    .innerJoin(s.operationsContent,eq(s.operationsContent.id,s.operationsContentVersion.contentId))
    .where(inArray(s.operationsContentVersion.id,ids)):[];
  const urls=ids.length?await db.select({versionId:s.operationsContentSchedule.contentVersionId,publicationUrl:s.operationsContentSchedule.publicationUrl,actualPublishAt:s.operationsContentSchedule.actualPublishAt})
    .from(s.operationsContentSchedule).where(and(inArray(s.operationsContentSchedule.contentVersionId,ids),isNull(s.operationsContentSchedule.cancelledAt))):[];
  const links=new Map(urls.map(r=>[r.versionId,r]));
  const saved=ids.length?await db.select().from(s.operationsVersionNoteId).where(inArray(s.operationsVersionNoteId.versionId,ids)).orderBy(asc(s.operationsVersionNoteId.effectiveOn)):[];
  return new Map(rows.map(({originalId,...row})=>{
    const stored=saved.filter(p=>p.versionId===row.id);
    // 旧记录可能存过多条链接。全版本采用最后一次登记的完整链接，短链用登记时解析的结果。
    const latest=stored.findLast(p=>p.effectiveOn!==null&&p.publicationUrl)??stored.find(p=>p.publicationUrl);
    const schedule=links.get(row.id);
    const url=latest?.publicationUrl??schedule?.publicationUrl??null;
    const baseline=stored.find(p=>p.effectiveOn===null);
    const legacyNoteId=!url&&schedule?legacyNoteIdFor({...row,...schedule},baseline?.platformNoteId,originalId):null;
    // 旧系统曾按日期换链接。这里只保留原链接的 ID 供复盘解释，不参与取数。
    const previousLinkId=baseline?.mode==='legacy'&&latest?.effectiveOn&&latest.mode==='correction'
      ? publicationNoteId(baseline.publicationUrl) : null;
    const periods:NoteIdPeriod[]=[{effectiveOn:null,platformNoteId:publicationNoteId(url),publicationUrl:url}];
    return [row.id,{...row,periods,legacyNoteId,previousLinkId,fingerprint:digest(periods.map(({effectiveOn,platformNoteId})=>({effectiveOn,platformNoteId}))),mode:baseline?.mode??null}];
  }));
}
export type VersionNote=Awaited<ReturnType<typeof readVersionNotes>> extends Map<string,infer T>?T:never;
export async function requireVersionNote(db:Reader,id:string) {
  const value=(await readVersionNotes(db,[id])).get(id);
  if(!value)throw new NoteIdentityError('没有找到这个帖子版本。','NOTE_VERSION_NOT_FOUND',404);
  return value;
}
export async function claimNoteId(db:Reader,contentId:string,noteId:string) {
  const [legacyOwner]=await db.select({id:s.operationsContent.id}).from(s.operationsContent).where(and(eq(s.operationsContent.platformNoteId,noteId),ne(s.operationsContent.id,contentId)));
  if(legacyOwner)throw new NoteIdentityError('这个笔记 ID 已属于另一篇帖子，请核对。','NOTE_ID_IN_USE');
  await db.insert(s.operationsNoteIdOwner).values({contentId,platformNoteId:noteId}).onConflictDoNothing();
  const [owner]=await db.select().from(s.operationsNoteIdOwner).where(eq(s.operationsNoteIdOwner.platformNoteId,noteId));
  if(owner.contentId!==contentId)throw new NoteIdentityError('这个笔记 ID 已属于另一篇帖子，请核对。','NOTE_ID_IN_USE');
}

/** 在改变任何一版前固定已有版本的旧共享值，避免新值回流到旧版。 */
export async function initializeLegacyNotes(db:Reader,contentId:string) {
  const [content]=await db.select().from(s.operationsContent).where(eq(s.operationsContent.id,contentId)).for('update');
  if(!content)throw new NoteIdentityError('没有找到这篇帖子。','NOTE_VERSION_NOT_FOUND',404);
  const rows=await db.select({id:s.operationsContentVersion.id,sourceVersionId:s.operationsContentVersion.sourceVersionId}).from(s.operationsContentVersion)
    .where(and(eq(s.operationsContentVersion.contentId,contentId),published,promotedHistory));
  if(content.platformNoteId)await claimNoteId(db,contentId,content.platformNoteId);
  for(const row of rows)await db.insert(s.operationsVersionNoteId).values({versionId:row.id,contentId,effectiveOn:null,platformNoteId:content.platformNoteId,mode:'legacy',sourceVersionId:row.sourceVersionId}).onConflictDoNothing();
}

export async function publicationNoteContext(db:Reader,scheduleId:string) {
  const [schedule]=await db.select().from(s.operationsContentSchedule).where(eq(s.operationsContentSchedule.id,scheduleId));
  if(!schedule)throw new NoteIdentityError('没有找到排期。','NOTE_VERSION_NOT_FOUND',404);
  const target=await requireVersionNote(db,schedule.contentVersionId);
  const source=target.sourceVersionId?await requireVersionNote(db,target.sourceVersionId):null;
  return {required:true,published:!!schedule.actualPublishAt,publicationUrl:schedule.publicationUrl,versionId:target.id,versionNumber:target.versionNumber,periods:target.periods,fingerprint:target.fingerprint,
    source:source?{versionId:source.id,versionNumber:source.versionNumber,periods:source.periods,fingerprint:source.fingerprint}:null};
}

export async function confirmPublicationNote(db:Reader,scheduleId:string,input:{publicationUrl?:string|null;platformNoteId?:string;expectedNoteIdFingerprint?:string},resolved:ResolvedPublicationNote|null) {
 const [schedule]=await db.select().from(s.operationsContentSchedule).where(eq(s.operationsContentSchedule.id,scheduleId));
 const original=await requireVersionNote(db,schedule.contentVersionId);
 if(!resolved)return;
 if(input.platformNoteId)throw new NoteIdentityError('笔记 ID 现已从发布链接自动提取。请先保留需要的输入，再刷新页面填写发布链接。','NOTE_ID_ENTRY_MOVED',422);
 const latest=noteIdOn(original.periods,'9999-12-31');
 const known=latest??publicationNoteId(schedule.publicationUrl);
 const changesIdentity=!!schedule.actualPublishAt&&(known?known!==resolved.noteId:input.publicationUrl!==schedule.publicationUrl);
 if((changesIdentity||input.expectedNoteIdFingerprint)&&original.fingerprint!==input.expectedNoteIdFingerprint)throw new NoteIdentityError('发布链接的笔记归属已变化，请重新核对；当前输入已保留。');
 await initializeLegacyNotes(db,original.contentId);
 await claimNoteId(db,original.contentId,resolved.noteId);
 const existing=await db.select().from(s.operationsVersionNoteId).where(eq(s.operationsVersionNoteId.versionId,original.id));
 if(existing.length===1&&existing[0].effectiveOn===null&&existing[0].platformNoteId===resolved.noteId){
  await db.update(s.operationsVersionNoteId).set({publicationUrl:resolved.url}).where(eq(s.operationsVersionNoteId.versionId,original.id));
  return;
 }
 await db.delete(s.operationsVersionNoteId).where(eq(s.operationsVersionNoteId.versionId,original.id));
 await db.insert(s.operationsVersionNoteId).values({versionId:original.id,contentId:original.contentId,effectiveOn:null,
  platformNoteId:resolved.noteId,publicationUrl:resolved.url,mode:schedule.actualPublishAt?'correction':'initial',sourceVersionId:original.sourceVersionId});
}
