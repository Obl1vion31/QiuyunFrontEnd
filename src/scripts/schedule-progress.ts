import type { ScheduleProgress } from '../db/schedule-progress';
import type { OperationType } from '../db/operation-types';
import { contentRoleLabel, type ContentRole } from '../db/content-roles';
import { checkpointLabel, type ReviewMode } from '../db/non-promotion-nodes';

type View = {
  progress: ScheduleProgress;
  operationType: OperationType | null;
  contentRole: ContentRole | null;
  finalReviewOn: string | null;
  activatedOn: string | null;
  reviewActive: boolean;
  isPromoted: boolean;
};
type Step = { date: string; label: string; kind: string; status?: string; current?: boolean };
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function timeline(steps: Step[], title: string) {
  const track = element('ol');
  track.className = 'promotion-stage-nodes';
  track.tabIndex = 0;
  track.setAttribute('aria-label', title);
  const crossYear = steps.some(s => s.date.slice(0,4) !== steps[0].date.slice(0,4));
  for (const step of steps) {
    if (track.childElementCount) {
      const connector = element('li');
      connector.className = 'promotion-stage-connector';
      connector.setAttribute('aria-hidden','true');
      track.append(connector);
    }
    const item = element('li');
    item.classList.add('promotion-stage-node', step.kind);
    if (step.current) {
      item.classList.add('is-current');
      item.setAttribute('aria-current','step');
    }
    const date = element('time', (crossYear ? step.date : step.date.slice(5)).replaceAll('-','/'));
    date.dateTime = date.title = step.date;
    const dot = element('i');
    dot.setAttribute('aria-hidden','true');
    item.append(dot,date,element('span',step.label));
    if (step.status) item.append(element('small',step.status));
    track.append(item);
  }
  requestAnimationFrame(() => {
    const focus = track.querySelector<HTMLElement>('.is-current') ?? track.lastElementChild as HTMLElement;
    if (focus && track.isConnected)
      track.scrollLeft = focus.offsetLeft - (track.clientWidth - focus.offsetWidth) / 2;
  });
  return track;
}

export function renderProgress(host: HTMLElement, data: View, mode: ReviewMode) {
  host.replaceChildren();
  const p = data.progress;
  if (!p) return;
  const {promotion, historical, nodes} = p;
  const continuous = data.operationType === 'promotion_then_continuous';
  const promoted = !!promotion || data.isPromoted;
  const title = continuous || (promotion && data.reviewActive) ? '推广与复盘进度' : promoted ? '推广生命周期' : '复盘进度';
  const heading = element('div');
  heading.className = 'progress-heading';
  heading.append(element('h3',title));
  if (promotion) {
    const link = element('a', promotion.closed ? '查看推广历史 ↗' : '查看推广计划 ↗');
    link.href = '/business/daily-promotion-review?' + new URLSearchParams({
      view:promotion.closed ? 'history' : 'daily',campaign:promotion.campaign
    });
    heading.append(link);
  }
  host.append(heading);
  const inherited=!promoted && p.original && p.originalPublishedOn;
  const steps: Step[] = [{date:inherited||p.publishedOn,label:inherited?'原帖发布':'已发布',kind:'published'}];
  for (const event of promotion?.events ?? []) steps.push({
    date:event.effectiveOn,label:event.label,kind:event.kind,
    current:event.isCurrent && !p.activatedOn && !historical
  });
  if (p.activatedOn) steps.push({date:p.activatedOn,label:'持续复盘',kind:'continuous',current:!historical});
  const summary=element('div');
  summary.dataset.reviewPlanSummary='';
  const line=(text:string)=>summary.append(element('p',text));
  if (historical) line('历史版本 · 复盘只读');
  if (promotion) {
    if (!promotion.closed) line(promotion.currentLabel);
  } else if (promoted) {
    const state=host.closest('[data-inspector]')?.querySelector('[data-inspector-promotion]');
    if (state && state.textContent==='待发布') state.textContent='待安排推广';
    line('已发布 · 待安排推广');
  }
  if (inherited) line('复盘日期沿用原帖');
  if (!continuous && (data.reviewActive || historical)) {
    const next = nodes.find(n=>n.status==='待复盘') ?? nodes.find(n=>n.status==='未到期');
    for (const n of nodes) {
      const label = n.type.startsWith('custom:') ? (mode==='instant'?'即时复盘':'复盘') : checkpointLabel(n.type)+'复盘';
      steps.push({date:n.dueOn,label,kind:n.status==='已完成'?'complete':n===next?'continuous':'upcoming',current:n===next,status:n.status});
    }
    if (!nodes.length && !historical) line('尚未安排复盘日期');
  }
  if (continuous) {
    if (!historical) line(p.activatedOn ? '持续复盘自 '+p.activatedOn+' 启用' : '持续复盘尚未启用');
    const last=nodes.filter(n=>n.status==='已完成'||n.status==='已跳过').at(-1);
    const next=nodes.find(n=>n.status==='待复盘'||n.status==='未到期');
    const detail=element('dl');
    const fact=(label:string,value:string)=>detail.append(element('dt',label),element('dd',value));
    if(last)fact('上次复盘',last.dueOn+' · '+last.status);
    if(next&&!historical)fact('下次复盘',next.dueOn+' · '+next.status);
    if(data.finalReviewOn)fact('最终复盘',data.finalReviewOn);
    if(detail.childElementCount)summary.append(detail);
    if(!historical && data.activatedOn && data.finalReviewOn && data.finalReviewOn<data.activatedOn){
      const warning=element('p','原截止日早于持续复盘开始日 '+data.activatedOn+'，未生成任务。');
      warning.className='progress-warning';
      const edit=host.closest('[data-inspector]')?.querySelector<HTMLButtonElement>('[data-inspector-edit]');
      if(edit&&!edit.hidden&&!edit.disabled){
        const button=element('button','修改截止日');
        button.type='button';
        button.className='business-action-secondary';
        button.addEventListener('click',()=>{edit.click();requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('#operation-final')?.focus());});
        warning.append(button);
      }
      summary.append(warning);
    }
  }
  if(data.contentRole)line(contentRoleLabel(data.contentRole));
  if(steps.length>1)host.append(timeline(steps,title));
  host.append(summary);
}
