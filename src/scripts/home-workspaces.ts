import type { HomeWorkspaceId } from '../data/home-workspaces';
import { scrambleHomeText } from './home-scramble';

const lead = 70;
const duration = 300;
const root = document.documentElement;
const deck = document.querySelector<HTMLElement>('[data-home-workspaces]')!;
const header = document.querySelector<HTMLElement>('[data-home-workspace-header]')!;
const skip = document.querySelector<HTMLAnchorElement>('[data-home-skip]')!;
const status = document.querySelector<HTMLElement>('[data-workspace-announcement]')!;
const tabs = [...header.querySelectorAll<HTMLAnchorElement>('[data-workspace-tab]')];
const pages = new Map([...deck.querySelectorAll<HTMLElement>('[data-workspace-page]')]
  .map(page => [page.dataset.workspacePage as HomeWorkspaceId, page] as const));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const largeScreen = matchMedia('(min-width: 721px)');
const siteTitle = document.title;

function readLocation() {
  const fragment = location.hash.slice(1);
  const workspace = [...pages.keys()].find(id => id === fragment || fragment.startsWith(id + '-')) ?? 'content';
  return { workspace, anchor: fragment && !pages.has(fragment as HomeWorkspaceId) ? fragment : '' };
}

let active = readLocation().workspace;
let target = active;
let animation = 0;
let scrambled: ReturnType<typeof scrambleHomeText>;

function announceWorkspace(announce: boolean) {
  for (const tab of tabs) {
    if (tab.dataset.workspaceTab === active) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  const label = tabs.find(tab => tab.dataset.workspaceTab === active)?.textContent?.trim() ?? '';
  const workflow = pages.get(active)?.querySelector('.workflow h2');
  if (workflow?.id) skip.href = '#' + workflow.id;
  document.title = active === 'content' ? siteTitle : label + ' · 湫云';
  if (announce) status.textContent = label;
}

function visibleSection() {
  const page = pages.get(active);
  for (const selector of ['.systems', '.workflow']) {
    const top = page?.querySelector(selector)?.getBoundingClientRect().top;
    if (top !== undefined && top <= header.offsetHeight + 32) {
      return { selector, offset: Math.max(0, header.offsetHeight - top) };
    }
  }
}

function clearAnimation() {
  cancelAnimationFrame(animation);
  animation = 0;
  scrambled?.clear();
  scrambled = undefined;
}

function present(next: HomeWorkspaceId, position?: ReturnType<typeof visibleSection>, anchor = '') {
  const previous = active;
  if (previous !== next && pages.get(previous)?.contains(document.activeElement)) {
    tabs.find(tab => tab.dataset.workspaceTab === next)?.focus({ preventScroll: true });
  }
  active = next;
  root.dataset.homeWorkspace = next;
  announceWorkspace(previous !== next);
  const page = pages.get(next);
  const anchored = anchor ? document.getElementById(anchor) : null;
  if (anchored && page?.contains(anchored)) {
    anchored.scrollIntoView({ block: 'start' });
    return;
  }
  const section = position && page?.querySelector<HTMLElement>(position.selector);
  const top = section && position
    ? section.getBoundingClientRect().top + scrollY - header.offsetHeight + Math.min(position.offset, section.offsetHeight - 48)
    : 0;
  scrollTo({ top, behavior: 'instant' });
}

function select(next: HomeWorkspaceId, { record = true, start = false, anchor = '' } = {}) {
  if (next === target && !start && !anchor) return;

  const previousHero = pages.get(active)?.querySelector<HTMLElement>('[data-workspace-hero]');
  const nextHero = pages.get(next)?.querySelector<HTMLElement>('[data-workspace-hero]');
  const position = start || anchor ? undefined : visibleSection();
  clearAnimation();
  target = next;
  root.dataset.homeTheme = next;
  if (record && location.hash !== '#' + next) history.pushState(null, '', '#' + next);

  const animate = active !== next && !position && !anchor && scrollY < 2 && largeScreen.matches &&
    !reducedMotion.matches && previousHero && nextHero;
  if (!animate) {
    present(next, position, anchor);
    return;
  }

  const startedAt = performance.now();
  const step = (time: number) => {
    const elapsed = time - startedAt;
    if (elapsed >= lead && active !== next) {
      present(next);
      if (elapsed < duration) scrambled = scrambleHomeText(previousHero, nextHero);
    }
    if (elapsed >= duration) {
      clearAnimation();
      return;
    }
    scrambled?.draw(elapsed - lead, duration - lead);
    animation = requestAnimationFrame(step);
  };
  animation = requestAnimationFrame(step);
}

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[data-workspace-link]') : null;
  const role = link?.dataset.workspaceLink as HomeWorkspaceId | undefined;
  if (!link || !role || !pages.has(role)) return;
  event.preventDefault();
  select(role, { start: link.hasAttribute('data-workspace-start') });
});

function followLocation() {
  const { workspace, anchor } = readLocation();
  if (workspace !== target) select(workspace, { record: false, anchor });
}
addEventListener('popstate', followLocation);
addEventListener('hashchange', followLocation);

function finishTransition() {
  if (animation === 0) return;
  clearAnimation();
  if (active !== target) present(target);
}
addEventListener('resize', finishTransition);
addEventListener('scroll', () => { if (scrollY > 2) finishTransition(); }, { passive: true });
reducedMotion.addEventListener('change', finishTransition);

const details = [...deck.querySelectorAll<HTMLElement>('[data-workflow-copy]')].map(copy => ({
  copy, lineBreak: copy.nextElementSibling as HTMLBRElement,
}));
function alignWorkflowLinks() {
  // The entry stays on line two, sharing it with the ending of a wrapped description.
  const wrapped = details.map(({ copy }) => copy.getClientRects().length > 1);
  details.forEach(({ lineBreak }, index) => { lineBreak.hidden = wrapped[index]; });
}
const observer = new ResizeObserver(alignWorkflowLinks);
for (const panel of deck.querySelectorAll('.workflow__body')) observer.observe(panel);
void document.fonts.ready.then(alignWorkflowLinks);
alignWorkflowLinks();

announceWorkspace(false);
deck.setAttribute('data-workspace-ready', '');
