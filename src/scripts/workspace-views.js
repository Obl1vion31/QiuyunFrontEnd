const q = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const scroll = (n) =>
  n.scrollIntoView({
    block: 'nearest',
    behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth',
  });
let clean = [];
function init() {
  clean.forEach((fn) => fn());
  clean = [];
  const listen = (el, cb, options) => {
    const obs = new MutationObserver(cb);
    obs.observe(el, options);
    clean.push(() => obs.disconnect());
    cb();
  };
  const mini = q('[data-mini-timeline]');
  if (mini) {
    const host = mini.closest('[data-inspector]'),
      body = q('.inspector-body', host);
    const jump = (n) => {
      const box = body.getBoundingClientRect(),
        r = n.getBoundingClientRect();
      n.tabIndex = -1;
      n.focus({ preventScroll: true });
      body.scrollTo({
        top: body.scrollTop + r.top - box.top - 56,
        behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth',
      });
    };
    listen(
      mini,
      () => {
        const items = all('.block-detail', host);
        all('.mini-block', mini).forEach((bar, i) => {
          const item = items[i];
          if (!item) return;
          bar.setAttribute('role', 'button');
          bar.tabIndex = 0;
          bar.setAttribute('aria-label', '定位到 ' + bar.title);
          bar.onclick = () => jump(item);
          bar.onkeydown = (e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              jump(item);
            }
          };
        });
        const menu = q('.planLinks', host);
        host.dataset.pane = 'blocks';
        all('[data-plan-target]', menu).forEach((n) =>
          n.setAttribute('aria-pressed', String(n.dataset.planTarget === 'blocks')),
        );
        body.scrollTop = 0;
      },
      { childList: true },
    );
    all('[data-plan-target]', host).forEach(
      (button) =>
        (button.onclick = () => {
          const k = button.dataset.planTarget,
            node = q(
              {
                blocks: '[data-annual-timeline]',
                support: '[data-annual-support]',
                history: '.annual-version-history',
              }[k],
              host,
            );
          if (k === 'support') node.open = true;
          const history = q('[data-load-history]', host);
          if (k === 'history' && history.getAttribute('aria-expanded') !== 'true') history.click();
          host.dataset.pane = k;
          all('[data-plan-target]', host).forEach((n) =>
            n.setAttribute('aria-pressed', String(n === button)),
          );
          body.scrollTop = 0;
        }),
    );
  }
  const editor = q('[data-residual-editor]');
  if (editor) {
    const trigger = q('[data-residual-trigger]'),
      choice = q('[data-residual-candidates]', editor),
      date = q('[name=metricDate]', choice);
    listen(
      editor,
      () => {
        if (trigger) trigger.setAttribute('aria-expanded', String(!editor.hidden));
        if (!editor.hidden) scroll(editor);
      },
      { attributes: true, attributeFilter: ['hidden'] },
    );
    const hint = q('#residual-date-range', editor) || document.createElement('p');
    hint.id = 'residual-date-range';
    hint.className = 'dateRange';
    hint.setAttribute('aria-live', 'polite');
    date.setAttribute('aria-describedby', hint.id);
    choice.after(hint);
    listen(
      editor,
      () => {
        const hidden = choice.hidden || !date.min;
        if (hint.hidden !== hidden) hint.hidden = hidden;
        hint.textContent = hint.hidden ? '' : '可补录日期　' + date.min + ' 至 ' + date.max;
      },
      { subtree: true, attributes: true, attributeFilter: ['hidden', 'min', 'max'] },
    );
  }
  const types = all('[data-meeting-filter]');
  if (types.length) {
    const records = all('[data-meeting-list] [data-meeting-record]');
    for (const b of types)
      b.onclick = () => {
        const key = b.dataset.meetingFilter;
        for (const x of types) x.setAttribute('aria-pressed', String(x === b));
        records.forEach(
          (n) => (n.hidden = key !== 'all' && q('[data-record-type]', n)?.dataset.recordType !== key),
        );
        q('.noMeeting').hidden = !records.length || records.some((n) => !n.hidden);
      };
  }
}
document.addEventListener('astro:page-load', init);
if (document.readyState !== 'loading') init();
else document.addEventListener('DOMContentLoaded', init, { once: true });
