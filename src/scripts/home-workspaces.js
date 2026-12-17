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
    root.removeAttribute('data-home-switch');
    paused = motion.matches;
    refresh();
  };
  new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    refresh();
  }).observe(gallery);
  document.addEventListener('visibilitychange', refresh);
  const sites = $('[data-home-sites]');
  const logo = $('.top .logo');
  const overview = $('.overview');
  const inOverview = () => /^\/business\/overview\/?$/.test(location.pathname);
  const expired = () => Date.now() >= Number(overview.dataset.sessionUntil);
  // 动效只跟随真正的首页切换，初次加载、锚点定位和原页内的操作不重播。
  function selectSite(next, animate) {
    if (root.dataset.site === next) return;
    root.toggleAttribute('data-home-switch', animate && !motion.matches && !document.hidden);
    root.dataset.site = next;
  }
  function route(animate = false) {
    document.querySelector('#home-account:popover-open')?.hidePopover();
    if (overview && inOverview() && root.dataset.site !== 'overview' && expired()) {
      location.reload();
      return;
    }
    const wasOverview = root.dataset.site === 'overview';
    if (overview && inOverview()) {
      const from = new URLSearchParams(location.search).get('from');
      const site = from === 'sales' || from === 'delivery' ? from : 'content';
      logo.href = `/#${site}`;
      logo.setAttribute('aria-label', '湫云 · 三站首页');
      $$('[data-tab]').forEach(link => {
        if (link.dataset.tab === 'overview') link.setAttribute('aria-current','page');
        else link.removeAttribute('aria-current');
      });
      $('.explore').href = `/business/overview/manage?from=${site}`;
      selectSite('overview', animate);
      document.title = '总工作台 · 湫云';
      $('meta[name="theme-color"]').content = '#03162a';
      sites.hidden = true;
      overview.hidden = false;
      if (!wasOverview) {
        scrollTo({ top: 0, behavior: 'instant' });
        $('.heroText h1').focus({ preventScroll: true });
      }
      refresh();
      return;
    }
    if (wasOverview) {
      logo.href = '#content';
      logo.setAttribute('aria-label', '湫云 · 前端内容工作台');
      overview.hidden = true;
      sites.hidden = false;
      $('meta[name="theme-color"]').content = '#0a1c31';
    }
    const hash = location.hash.slice(1),
      id = /^(sales|delivery)(-|$)/.exec(hash)?.[1] || 'content';
    if (root.dataset.site !== id) {
      for (const panel of document.querySelectorAll('.topic-changed')) panel.classList.remove('topic-changed');
    }
    if (overview) $('.overview-go').href = `/business/overview?from=${id}`;
    selectSite(id, animate && (!hash || hash === id));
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
      if (wasOverview) $('[data-tab=' + id + ']').focus({ preventScroll: true });
      else if (document.activeElement?.closest('[data-page]'))
        $('[data-tab=' + id + ']').focus({ preventScroll: true });
    }
    refresh();
  }
  // 仅接管服务器已经放到当前文档中的两个首页，其他链接保持浏览器原生导航。
  if (overview) {
    for (const link of $$('.top [data-tab], .top .logo')) {
      link.addEventListener('click', (event) => {
        if (!inOverview() && link.dataset.tab !== 'overview') return;
        if (inOverview() && link.dataset.tab === 'overview') {event.preventDefault();return;}
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
            event.altKey || event.shiftKey || link.target || expired()) return;
        event.preventDefault();
        history.pushState(null, '', link.href);
        route(true);
      });
    }
    addEventListener('popstate', () => {
      if (inOverview() || root.dataset.site === 'overview') route(true);
    });
    // 回到旧标签时重新核实权限。管理视图始终是独立的受保护请求。
    document.addEventListener('visibilitychange', async () => {
      if (document.hidden) return;
      try {
        const check = await fetch('/business/overview', {
          method: 'HEAD', cache: 'no-store', redirect: 'manual',
        });
        if (check.type === 'opaqueredirect' || [401, 403].includes(check.status)) location.reload();
      } catch {
        // 离线期间保留已显示的品牌页，不加载管理数据。
      }
    });
  }
  advance(0);
  route();
  addEventListener('hashchange', () => route(true));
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
