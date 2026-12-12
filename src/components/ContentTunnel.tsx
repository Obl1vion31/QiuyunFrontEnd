/** 首页浅弧封面带。数据由 home.ts 提供，动效只管理当前 Island 内的节点。 */
import { useEffect, useRef, type CSSProperties } from 'react';
import { contentWorkspacePath, type CoverItem, type WorkflowStage } from '../data/home';
import type { DepartmentCover } from '../data/home-workspaces';
import { attachHomeMotion } from '../scripts/home-motion';
import QiuyunMark from './QiuyunMark';
import styles from './ContentTunnel.module.css';
interface Props {
  covers?: CoverItem[];
  department?: Pick<DepartmentCover, 'id' | 'wordmark' | 'context' | 'cases' | 'business'>;
  stages: WorkflowStage[]; eyebrow: string; title: string[];
  statement: string[]; note: string; scrollHint: string; purposeEyebrow: string;
  purposeBody: string; boundary: string;
}
// SSR 先输出与动画首帧一致的构图，避免等待 hydration 时九张图片叠在原点。
function initialCoverStyle(index: number, count: number): CSSProperties {
  const d = ((index - 3 + count / 2) % count + count) % count - count / 2;
  const a = Math.abs(d), fade = Math.max(0, Math.min(1, (a - .9) / 2.2));
  return {
    left: `calc(50% + var(--home-arc-step) * ${d})`, top: `calc(var(--home-arc-center) - ${Math.min(a, 3.8) ** 2 * 6.2}px)`,
    transform: `translate(-50%, -50%) perspective(1100px) rotateY(${-d * 10}deg) rotate(${-d * 2.2}deg) scale(${1.08 - Math.min(a, 3.8) * .105})`,
    opacity: (1 - fade * fade * (3 - 2 * fade)) ** 1.7, zIndex: Math.round(100 - a * 10),
  };
}
export default function ContentTunnel(props: Props) {
  const section = useRef<HTMLElement>(null);
  const { department, covers = [], stages, eyebrow, title, statement, note, scrollHint, purposeEyebrow, purposeBody, boundary } = props;
  const portfolio = !department;
  const loginHref = department ? department.business.href ?? '/login' : contentWorkspacePath;
  const prefix = department ? department.id + '-' : '';
  const titleId = prefix + 'page-title';
  const purposeId = prefix + 'purpose-title';
  useEffect(() => portfolio && section.current ? attachHomeMotion(section.current) : undefined, [portfolio]);
  return (
    <section ref={section} className={department ? styles.hero + ' ' + styles.department : styles.hero}
      aria-labelledby={titleId} data-workspace-hero data-home-hero={portfolio ? '' : undefined}>
      <div className={styles.frame} data-home-frame={portfolio ? '' : undefined}>
        <header className={`${styles.masthead} shell`}>
          <a className={styles.wordmark} href={department ? '#' + department.id : '/'} aria-label={'湫云 · ' + title.join('') + '首页'}>
            <QiuyunMark surface="tile" /><span className={styles.wordmarkText} data-workspace-scramble="wordmark">QIUYUN <span>/</span>{' ' + (department?.wordmark ?? 'FRONTEND')}</span>
          </a>
          <span className={styles.context} data-workspace-scramble="context">{department?.context ?? 'CONTENT WORKSPACE'}</span>
          <a className={styles.login + " liquid-glass-control liquid-glass-dark"} data-surface-press="directional" href={loginHref}>登录工作台 <span aria-hidden="true">↗</span></a>
        </header>
        <div className={styles.ambient} aria-hidden="true" />
        <div className={`${styles.copy} shell`} data-home-copy>
          <div className={styles.intro}>
            <p className="eyebrow" data-workspace-scramble="eyebrow">{eyebrow}</p>
            <h1 id={titleId}>{title.map((line, index) => <span key={line} data-workspace-scramble={index === 0 ? 'role' : undefined}>{line}</span>)}</h1>
            <p className={styles.note} data-workspace-scramble="note">{note}</p>
          </div>
          <div className={styles.purpose} role="region" aria-labelledby={purposeId}>
            <p className="eyebrow" data-workspace-mission-label>{purposeEyebrow}</p>
            <h2 id={purposeId}>{purposeBody.split(/(?<=，)/).map(clause => <span key={clause} data-workspace-scramble="mission">{clause}</span>)}</h2>
            <p className={styles.boundary} data-workspace-scramble="boundary">{boundary}</p>
          </div>
          <div className={styles.goals} aria-label={department ? '工作目标' : '内容触达目标'}>
            {statement.map((line, index) => <strong key={line} data-workspace-scramble="goal">{index > 0 && <span className={styles.arrow} aria-hidden="true">→</span>}{line}</strong>)}
          </div>
        </div>
        <div className={`${styles.scene} shell`} aria-label={department?.cases ?? '内容封面'} data-home-scene={portfolio ? '' : undefined}>
          {department ? <div className={styles.cases}><strong>{department.cases}</strong><span>待补充</span></div> : covers.map((cover, index) => (
            <figure key={cover.id} className={styles.cover} data-home-cover={index} style={initialCoverStyle(index, covers.length)}>
              <div className={styles.coverFace} data-home-cover-face>
              {cover.image && <img src={cover.image} alt={`${cover.label}：${cover.caption}`} width="1080" height="1443" fetchPriority={index >= 2 && index <= 4 ? 'high' : 'auto'} />}
              <div className={styles.fallback} aria-hidden="true" data-home-fallback>{cover.label}<strong>{cover.caption}</strong></div>
              </div>
              <figcaption>{cover.label}</figcaption>
            </figure>
          ))}
        </div>
        <div className={`${styles.rail} shell`} aria-label={department ? '工作流环节' : '当前工作流环节'} data-home-rail={portfolio ? '' : undefined}>
          <div className={styles.railMeta}>
            <span data-workspace-scramble="rail-label">{department ? '工作流' : '当前流程环节'}</span>
            <strong data-workspace-scramble="rail-current" data-home-active-stage={portfolio ? '' : undefined}>{department ? '查看环节' : stages[0]?.label}</strong>
          </div>
          <div className={styles.railSteps}>
            <div className={styles.railLine} aria-hidden="true"><i /></div>
            <ol>{stages.map((stage, index) => (
              <li key={stage.id} data-home-stage={portfolio ? index : undefined} aria-current={portfolio && index === 0 ? 'step' : undefined}>
                <i aria-hidden="true" /><span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <strong data-workspace-scramble="stage">{department ? <a href={'#' + prefix + 'stage-' + stage.id}>{stage.label}</a> : stage.label}</strong>
              </li>
            ))}</ol>
          </div>
        </div>
        {portfolio && <div className={`${styles.controls} shell`} data-home-controls hidden>
          <button type="button" className={styles.toggle + " liquid-glass-control liquid-glass-dark"} data-surface-press="directional" aria-label="暂停封面轮播" aria-pressed="false" data-home-toggle><span aria-hidden="true">Ⅱ</span><span data-home-toggle-label>暂停轮播</span></button>
        </div>}
        <div className={styles.scrollHint} aria-hidden="true" data-workspace-scramble="hint"><i />{scrollHint}</div>
      </div>
    </section>
  );
}
