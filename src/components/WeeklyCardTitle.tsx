import WeeklyCardDetails from './WeeklyCardDetails';
import type {WeeklyPostReference} from '../db/meeting-note-ids';

export default function CardTitle({name,version,reference,versionPrefix=''}:{name:string;version?:number;reference?:WeeklyPostReference;versionPrefix?:string}){
 return <div className="weekly-card-title"><strong>{name}</strong><div className="weekly-title-tools">{version!=null&&<span className="weekly-card-version">{versionPrefix}V{version}</span>}<WeeklyCardDetails variant="info" label={`查看${name}相关资料`}><p>相关资料</p><div className="weekly-reference-links">{reference?.projectDocUrl?<a href={reference.projectDocUrl} target="_blank" rel="noopener noreferrer">项目文档 ↗</a>:<span>项目文档 · 未登记</span>}{reference?.publicationUrl?<a href={reference.publicationUrl} target="_blank" rel="noopener noreferrer">小红书帖子 ↗</a>:<span>小红书帖子 · 未登记</span>}</div></WeeklyCardDetails></div></div>;
}
