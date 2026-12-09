import {useRef} from 'react';
import type {WeeklyMeetingDraft} from '../db/schema';
import '../styles/meeting-issues.css';

export const meetingIssueStatuses = {
 pending: '待解决',
 validating: '进行中',
 resolved: '已解决',
 paused: '暂缓',
};
type Issues = WeeklyMeetingDraft['issues'];
type Issue = Issues[number];
interface Props {
 issues?: Issues;
 editable?: boolean;
 onChange?: (issues: Issues) => void;
 title?: string;
 emptyMessage?: string;
 embedded?: boolean;
 addLabel?: string;
}

export default function MeetingIssueBoard({
 issues = [], editable = false, onChange, title = '事项跟进',
 emptyMessage = '本期无跟进事项', embedded = false, addLabel = '＋ 新增事项',
}: Props) {
 const root = useRef<HTMLElement>(null);
 const keys = useRef(issues.map((item, index) => item.id ?? `initial-${index}`));

 function update<K extends 'problem' | 'conclusion' | 'status'>(index: number, field: K, value: Issue[K]) {
  onChange?.(issues.map((item, n) => n === index ? {...item, [field]: value} : item));
 }
 function add() {
  keys.current.push(crypto.randomUUID());
  onChange?.([...issues, {problem: '', conclusion: '', status: 'pending'}]);
  requestAnimationFrame(() => {
   root.current?.querySelectorAll<HTMLTextAreaElement>('[data-issue-problem]')
    .item(issues.length)?.focus({preventScroll: true});
  });
 }
 function remove(index: number) {
  keys.current.splice(index, 1);
  onChange?.(issues.filter((_, n) => n !== index));
  requestAnimationFrame(() => {
   const fields = root.current?.querySelectorAll<HTMLTextAreaElement>('[data-issue-problem]');
   const target = fields?.item(Math.min(index, (fields?.length ?? 0) - 1))
    ?? root.current?.querySelector<HTMLButtonElement>('[data-weekly-add-issue]');
   target?.focus({preventScroll: true});
  });
 }
 const Heading = embedded ? 'h3' : 'h2';
 const className = [
  'meeting-issue-board',
  embedded ? 'meeting-issue-embedded' : 'weekly-paper weekly-support',
  !issues.length ? 'meeting-issue-empty' : '',
 ].filter(Boolean).join(' ');

 return <section ref={root} className={className} aria-label={title} data-meeting-issues>
  <header className="meeting-issue-heading">
   <Heading>{title}</Heading>
   {!issues.length && <p>{emptyMessage}</p>}
   {editable && <button type="button" data-weekly-add-issue className="business-action-secondary" onClick={add}>
    {addLabel}
   </button>}
  </header>
  {!!issues.length && <div className="meeting-issue-scroll">
   <table className="meeting-issue-table">
    <colgroup>
     <col className="meeting-issue-problem-col"/><col/>
     <col className="meeting-issue-status-col"/>
     {editable && <col className="meeting-issue-action-col"/>}
    </colgroup>
    <thead><tr>
     <th scope="col">问题</th><th scope="col">解决方案</th><th scope="col">进度</th>
     {editable && <th scope="col"><span className="weekly-visually-hidden">操作</span></th>}
    </tr></thead>
    <tbody>{issues.map((item, index) => <tr key={item.id ?? keys.current[index] ?? index} data-meeting-issue={index}>
     <td>{editable
      ? <textarea data-issue-problem aria-label={`事项${index + 1}问题`} rows={1} value={item.problem}
         onChange={e => update(index, 'problem', e.target.value)}/>
      : <p>{item.problem}</p>}
     </td>
     <td>{editable
      ? <textarea aria-label={`事项${index + 1}解决方案`} rows={1} value={item.conclusion}
         onChange={e => update(index, 'conclusion', e.target.value)}/>
      : <p>{item.conclusion || '—'}</p>}
     </td>
     <td>{editable
      ? <select aria-label={`事项${index + 1}进度`} value={item.status}
         onChange={e => update(index, 'status', e.target.value as Issue['status'])}>
         {Object.entries(meetingIssueStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      : <span>{meetingIssueStatuses[item.status]}</span>}
     </td>
     {editable && <td>{!item.id && <button type="button" className="meeting-issue-remove"
      aria-label={`删除事项${index + 1}`} onClick={() => remove(index)}>×</button>}</td>}
    </tr>)}</tbody>
   </table>
  </div>}
 </section>;
}
