(() => {
  const root = document.documentElement,
    $ = (q) => document.querySelector(q),
    $$ = (q) => [...document.querySelectorAll(q)];
  const gallery = $('.gallery'),
    button = $('[data-pause]'),
    motion = matchMedia('(prefers-reduced-motion:reduce)');
  let index = 3,
    paused = motion.matches,
    visible = true,
    resumed = false,
    timer;
  function refresh() {
    clearTimeout(timer);
    button.setAttribute('aria-label', paused ? '播放轮播' : '暂停轮播');
    button.querySelector('use').setAttribute('href', paused ? '#ico-play' : '#ico-pause');
    if (
      !document.hidden &&
      !paused &&
      visible &&
      root.dataset.site === 'content' &&
      (resumed || !gallery.matches(':hover,:focus-within'))
    )
      timer = setTimeout(() => advance(1), 2100);
  }
  function advance(d) {
    index = (index + d + 9) % 9;
    $$('[data-card]').forEach((n, i) => {
      const x = ((i - index + 13) % 9) - 4;
      n.style.setProperty('--pos', x);
      n.setAttribute('aria-hidden', String(Math.abs(x) > 2));
      n.dataset.offset = x;
    });
    $('[data-index]').textContent = String(index + 1).padStart(2, '0');
    refresh();
  }
  button.onclick = () => {
    paused = !paused;
    resumed = !paused;
    refresh();
  };
  $$('[data-step]').forEach(
    (b) =>
      (b.onclick = () => {
        paused = true;
        advance(+b.dataset.step);
      }),
  );
  for (const ev of ['pointerenter', 'pointerleave', 'focusin', 'focusout'])
    gallery.addEventListener(ev, () => {
      if (ev === 'pointerenter' || ev === 'focusin') resumed = false;
      requestAnimationFrame(refresh);
    });
  gallery.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      paused = true;
      advance(e.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  motion.onchange = () => {
    paused = motion.matches;
    refresh();
  };
  new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    refresh();
  }).observe(gallery);
  document.addEventListener('visibilitychange', refresh);
  function route() {
    const hash = location.hash.slice(1),
      id = /^(sales|delivery)(-|$)/.exec(hash)?.[1] || 'content';
    if (root.dataset.site !== id) {
      for (const panel of document.querySelectorAll('.topic-changed')) panel.classList.remove('topic-changed');
    }
    root.dataset.site = id;
    $('.skip-link').href = '#' + (id === 'content' ? '' : id + '-') + 'workflow-title';
    document.title = $('[data-tab=' + id + ']').textContent + ' · 湫云';
    $$('[data-tab]').forEach((a) => {
      if (a.dataset.tab === id) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    const anchor = $('[data-page=' + id + ']').contains(document.getElementById(hash))
      ? document.getElementById(hash)
      : null;
    if (anchor) {
      anchor.scrollIntoView({ block: 'start' });
      anchor.focus({ preventScroll: true });
    } else {
      scrollTo({ top: 0, behavior: 'instant' });
      if (document.activeElement?.closest('[data-page]'))
        $('[data-tab=' + id + ']').focus({ preventScroll: true });
    }
    refresh();
  }
  advance(0);
  route();
  addEventListener('hashchange', route);
  for (const link of $$('a[href^="#"]'))
    link.addEventListener('click', () => {
      if (location.hash === link.hash) route();
    });
})();

for (const section of document.querySelectorAll('.exchange')) {
  const buttons = Array.from(section.querySelectorAll('[data-topic]'));
  const show = (n) => {
    if (buttons[n].getAttribute('aria-pressed') === 'true') return;
    section.classList.add('topic-changed');
    for (const [k, b] of buttons.entries()) b.setAttribute('aria-pressed', String(n === k));
    section.querySelectorAll('[data-case]').forEach((v, i) => (v.hidden = i !== n));
    const { from, to } = section.querySelector('[data-case="' + n + '"]').dataset;
    section.querySelectorAll('[data-team]').forEach((node) => {
      node.dataset.direction =
        node.dataset.team === to ? 'receiver' : node.dataset.team === from ? 'sender' : '';
    });
    section.dataset.flow = from + to;
  };
  buttons.forEach((b, k) => {
    b.onclick = () => show(k);
    b.onkeydown = (e) => {
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? buttons.length - 1
            : (k + buttons.length + (e.key === 'ArrowRight' ? 1 : -1)) % buttons.length;
      buttons[next].focus();
      show(next);
    };
  });
}
