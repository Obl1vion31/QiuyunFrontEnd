import type {MonthlyMeetingMaterial} from '../db/monthly-meeting';
import type {WeeklyMeetingDraft} from '../db/schema';
import MeetingIssueBoard, {meetingIssueStatuses} from './MeetingIssueBoard';

interface Props {
 monthly: MonthlyMeetingMaterial;
 draft: WeeklyMeetingDraft;
 editable: boolean;
 onChange?: (draft: WeeklyMeetingDraft) => void;
}
export default function MonthlyMeetingIssues({monthly, draft, editable, onChange}: Props) {
 return <section className="monthly-section monthly-meeting-issues" data-monthly-issues aria-label="月会事项">
  <h2>事项</h2>
  <section className="monthly-issue-review" aria-label="本月事项回顾">
   <header className="meeting-issue-heading">
    <h3>本月事项回顾</h3>
    {!monthly.issues.length && <p>暂无回顾事项</p>}
   </header>
   {!!monthly.issues.length && <>
    <p className="monthly-caption">来自已完成会后定稿的会议，保留当时记录。</p>
    <div className="meeting-issue-scroll">
     <table className="monthly-issue-review-table">
      <thead><tr>
       <th scope="col">事项</th><th scope="col">解决方案／进展</th>
       <th scope="col">本月状态</th><th scope="col">最近记录</th>
      </tr></thead>
      <tbody>{monthly.issues.map(item => <tr key={item.id}>
       <td><p>{item.problem}</p><small>
        {item.newThisMonth ? '本月新增' : !item.mentioned ? '未解决结转' : '往期事项'}
       </small></td>
       <td><p>{item.conclusion || '—'}</p></td>
       <td>{item.status === 'resolved' ? '本月记录已解决' : item.mentioned
        ? meetingIssueStatuses[item.status as keyof typeof meetingIssueStatuses] : '未解决结转'}</td>
       <td><a href={`/business/meeting-review?meeting=${item.meetingId}`} target="_blank"
        rel="noreferrer" title={item.meetingName}>{item.recordedOn} ↗</a></td>
      </tr>)}</tbody>
     </table>
    </div>
   </>}
  </section>
  <MeetingIssueBoard embedded title="本次会议待办" addLabel="＋ 新增待办" emptyMessage="尚未新增待办"
   issues={draft.issues} editable={editable} onChange={issues => onChange?.({...draft, issues})}/>
 </section>;
}
