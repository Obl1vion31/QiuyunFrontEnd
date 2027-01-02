import {noteIdOn,type PublicationNoteIdentity} from '../db/note-identity-rules';
import {extractPublicationLink,publicationNoteId} from '../db/publication-link.mjs';
const contexts=new WeakMap<HTMLFormElement,PublicationNoteIdentity>();
export function resetPublicationNote(form:HTMLFormElement,required:boolean){
 contexts.delete(form);const host=form.querySelector<HTMLFieldSetElement>('[data-publication-note-identity]')!;host.hidden=!required;host.disabled=true;
 host.querySelector<HTMLElement>('[data-publication-note-summary]')!.hidden=true;
 host.querySelector<HTMLElement>('[data-publication-note-value]')!.textContent='';
 host.querySelector<HTMLElement>('[data-publication-note-history]')!.hidden=true;
 host.querySelector<HTMLElement>('[data-publication-note-short]')!.hidden=true;
}
export function updatePublicationNote(form:HTMLFormElement){
 const context=contexts.get(form);if(!context)return;
 const host=form.querySelector<HTMLFieldSetElement>('[data-publication-note-identity]')!;host.hidden=!context.required;host.disabled=!context.required;
 if(!context.required)return;
 const raw=(form.elements.namedItem('publicationUrl') as HTMLTextAreaElement).value;
 const link=extractPublicationLink(raw),value=link.error?null:publicationNoteId(link.url),previous=noteIdOn(context.periods,'9999-12-31')??publicationNoteId(context.publicationUrl);
 const historical=!raw.trim()?previous:null;
 const note=value??historical??'';
 const noteValue=host.querySelector<HTMLElement>('[data-publication-note-value]')!;
 host.querySelector<HTMLElement>('[data-publication-note-summary]')!.hidden=!note;
 host.querySelector<HTMLElement>('[data-publication-note-history]')!.hidden=!historical;
 host.querySelector<HTMLElement>('[data-publication-note-short]')!.hidden=!raw.trim()||!!link.error||!!value;
 if(noteValue.textContent!==note)noteValue.textContent=note;
 (form.elements.namedItem('expectedNoteIdFingerprint') as HTMLInputElement).value=context.fingerprint;
}
export function setPublicationNote(form:HTMLFormElement,context:PublicationNoteIdentity){
 const previous=contexts.get(form);
 if(previous&&previous.fingerprint!==context.fingerprint){
  form.querySelector<HTMLElement>('[data-publication-message]')!.textContent='发布链接已变化，请核对链接。其他输入已保留。';
 }
 contexts.set(form,context);updatePublicationNote(form);
}
