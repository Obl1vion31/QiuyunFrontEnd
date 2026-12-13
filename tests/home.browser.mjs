/** 使用实际服务端首页，匿名访问无需业务数据库。 */
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import assert from 'node:assert/strict';
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE ||
    new URL('../.tools/tooling/node_modules/playwright/index.mjs', import.meta.url).href
);
const evidence = process.env.HOME_EVIDENCE_DIR;
let server;
async function startHome() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = 'http://127.0.0.1:' + port + '/';
  server = spawn(process.execPath, [process.env.HOME_ENTRY || 'dist/server/entry.mjs'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port) }, stdio: 'inherit',
  });
  for (let n = 0; n < 100 && server.exitCode === null; n++) {
    const res = await fetch(origin).catch(() => null);
    if (res) {
      await res.body?.cancel();
      assert.equal(res.status, 200);
      return origin;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw Error('首页服务启动失败');
}
const browser = await chromium.launch();
const failures = [];
const workspaces = ['content', 'sales', 'delivery'];
const entries = ['/business/operations-schedule', '/business/sales', '/login'];
const wide = [
  [1920, 800],
  [2560, 1270],
  [3440, 1440],
];
const widths = process.argv.includes('--wide-only')
  ? wide
  : [[1440, 900], [1280, 800], [1024, 768], [731, 840], ...wide, [390, 844], [320, 720]];
const record = process.argv.includes('--record-only');
if (record && !evidence) throw Error('录屏请通过 HOME_EVIDENCE_DIR 指定本轮项目内的临时目录');
if (evidence) await mkdir(evidence, { recursive: true });
let url;
async function open(width, height, options = {}) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', ...options });
  page.on('pageerror', (err) => failures.push(err.message));
  page.setDefaultTimeout(9000);
  return page;
}
async function checkPage(page, id) {
  const panel = page.locator('[data-page=' + id + ']');
  await panel.waitFor();
  assert.equal(await page.locator('h1:visible').count(), 1);
  assert.equal(await page.locator('.login:visible').getAttribute('href'), entries[workspaces.indexOf(id)]);
  assert.equal(await panel.locator('.step').count(), 6);
  assert(await panel.locator('.step').evaluateAll(steps => steps.every(step => {
    const css = getComputedStyle(step);
    return parseFloat(css.paddingLeft) > 0 && css.paddingLeft === css.paddingRight;
  })), '工作流两侧都有留白');
  assert.equal(await panel.locator('.entry').count(), 3);
  const hrefs = await panel.locator('.entry a').evaluateAll((ns) => ns.map((n) => n.getAttribute('href')));
  for (const href of ['/organization', '/business/performance']) assert.ok(hrefs.includes(href));
  if (id === 'delivery') {
    assert.equal(await panel.locator('.enter').count(), 0);
    assert.match(await panel.locator('.waiting').innerText(), /筹备中/);
  } else {
    assert.equal(await panel.locator('.enter').getAttribute('href'), entries[workspaces.indexOf(id)]);
    assert.ok(hrefs.includes(entries[workspaces.indexOf(id)]));
  }
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    '页面出现横向溢出 ' + page.viewportSize().width + ' ' + id,
  );
}
async function statementLayout(section) {
  const row = section.locator('.intent .rail');
  assert.deepEqual(await row.locator('.intent-number').allTextContents(), ['01', '02', '03']);
  assert.equal(await row.locator('svg:visible').count(), 2);
  assert.ok(await row.locator('.intent-label').evaluateAll(labels =>
    labels.every(label => label.scrollWidth <= label.clientWidth + 1)), '底部文字超出栏宽');
  return row.evaluate(rail => [...rail.querySelectorAll('.intent-number, svg')].map(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return [x, y - rail.getBoundingClientRect().y, width, height].map(Math.round);
  }));
}
async function firstPaint(width, height) {
  const page = await open(width, height, { reducedMotion: 'no-preference' });
  // 暂缓交互脚本，在脚本接管前后检查首页、目标和首屏位置。
  let resume;
  const gate = new Promise((r) => {
    resume = r;
  });
  await page.route('**/_astro/*.js', async (r) => {
    await gate;
    await r.continue();
  });
  const id = width === 1024 ? 'sales' : width === 390 ? 'delivery' : 'content';
  try {
    const loaded = page.goto(url + '#' + id, { waitUntil: 'load' });
    const header = page.locator('.site:visible h1');
    await header.waitFor();
    const primary = page.locator('.site:visible .intro, .site:visible .intro h1, .site:visible .gallery, .site:visible .exchange, .site:visible [data-case]:visible');
    assert(await primary.evaluateAll(nodes => nodes.every(node => {
      const css = getComputedStyle(node);
      return css.opacity === '1' && css.transform === 'none' && !node.getAnimations().length;
    })), '首屏正文、作品和协作文案从首次显示就清晰稳定');
    await page.evaluate(() => document.fonts.ready);
    await checkPage(page, id);
    const before = await header.boundingBox();
    resume();
    await loaded;
    await page.locator('[data-tab=' + id + '][aria-current=page]').waitFor();
    const after = await header.boundingBox();
    assert.ok(Math.abs(after.y - before.y) < 2 && Math.abs(after.x - before.x) < 2, '首页接管跳位');
    assert.ok(await page.evaluate(() => document.fonts.check('500 15px "MiSans VF"', '前端内容工作台')));
    const marks = page.locator('[data-qiuyun-mark]');
    assert.equal(await marks.count(), 2);
    assert.ok(await marks.evaluateAll((ns) => ns.every((n) => n.complete && n.naturalWidth > 0)));
    const effects = await page.evaluateHandle(() => {
      const changes = new Set();
      document.addEventListener('animationstart', ({ target }) => {
        if (target.matches('.intro h1')) changes.add('标题');
        if (target.matches('.gallery,.exchange')) changes.add('主视觉');
      });
      document.body.addEventListener('transitionrun', (e) => {
        if (e.target === document.body && e.propertyName === 'background-color') changes.add('底色');
      });
      return changes;
    });
    let layout, previous = id;
    for (const w of workspaces) {
      await effects.evaluate(set => set.clear());
      await page.locator('[data-tab=' + w + ']').click();
      await checkPage(page, w);
      await page.evaluate(() => Promise.allSettled(document.getAnimations()
        .filter(a => a.effect.getComputedTiming().iterations !== Infinity).map(a => a.finished)));
      assert.deepEqual(await effects.evaluate(set => [...set].sort()),
        previous === w ? [] : ['标题', '主视觉', '底色'].sort(), '切换才播放过渡');
      previous = w;
      const section = page.locator('.site:visible');
      const current = await statementLayout(section);
      layout ??= current;
      assert.deepEqual(current, layout, width + ' 切到 ' + w + ' 后底部编号或箭头移动');
      if (width >= 1024)
        assert.ok((await section.locator('.work').boundingBox()).y >= height - 1, '首屏提前露出工作流');
      if (evidence) await page.screenshot({ path: resolve(evidence, w + '-' + width + '.png') });
    }
    console.log(width, height, '三站入口、标志、首屏与页面宽度通过');
  } finally {
    resume();
    await page.close();
  }
}
async function handoffs() {
  const page = await open(1440, 900);
  await page.goto(url);
  assert.match(
    await page.locator('.intent:visible').innerText(),
    /愿意点击[\s\S]*愿意读且阅读完[\s\S]*进一步了解与咨询/,
  );
  for (const id of workspaces) {
    await checkPage(page, id);
    const panel = page.locator('[data-page=' + id + ']');
    assert.equal(await panel.locator('h1,.gallery,.exchange').evaluateAll(
      nodes => nodes.some(n => n.getAnimations().length > 0)), false, '减少动态效果时直接显示目标站');
    const links = panel.locator('.intent a');
    assert.equal(await links.count(), id === 'content' ? 0 : 3);
    if (id !== 'content') {
      for (const i of [0, 1, 2]) {
        const stage = await panel.locator('.step').nth(i * 2).getAttribute('id');
        await links.nth(i).press('Enter');
        await page.waitForFunction(target => document.activeElement?.id === target, stage);
      }
      const topics = panel.locator('[data-topic]');
      assert.equal(await topics.count(), 4);
      for (let i = 0; i < 4; i++) {
        await topics.nth(i).click();
        const item = panel.locator('[data-case]:visible');
        assert.equal(await item.getAttribute('data-case'), String(i));
        assert.equal(
          await item.locator('a').getAttribute('href'),
          '#' + workspaces[Number(await item.getAttribute('data-to'))],
        );
      }
      await topics.last().press('ArrowRight');
      assert.equal(await topics.first().getAttribute('aria-pressed'), 'true');
    }
    await panel.locator('.more').press('Enter');
    await page.waitForFunction(() => document.activeElement?.id.endsWith('workflow-title'));
    await panel.locator('.handoff a').press('Enter');
  }
  await checkPage(page, 'content');
  await page.goBack();
  await checkPage(page, 'delivery');
  await page.reload();
  await checkPage(page, 'delivery');
  await page.locator('.skip-link').press('Enter');
  await page.waitForFunction(() => document.activeElement?.id === 'delivery-workflow-title');
  await page.close();
}
async function carousel() {
  const page = await open(1440, 900, record ? { recordVideo: { dir: evidence } } : {});
  await page.goto(url);
  const cards = page.locator('[data-card] img');
  assert.equal(await cards.count(), 9);
  assert.ok(
    await cards.evaluateAll((ns) =>
      ns.every(
        (n) => n.alt && n.complete && n.naturalWidth > 0 && getComputedStyle(n).objectFit === 'contain',
      ),
    ),
  );
  const control = page.locator('[data-pause]');
  assert.equal(await control.getAttribute('aria-label'), '播放轮播');
  const seen = new Set();
  const center = () => page.locator('figure[data-offset="0"] img').getAttribute('src');
  const first = await center();
  for (let i = 0; i < 9; i++) {
    seen.add(await center());
    await control.press('ArrowRight');
  }
  assert.equal(seen.size, 9);
  assert.equal(await center(), first);
  await page.locator('[data-step="-1"]').click();
  await page.locator('[data-step="1"]').click();
  assert.equal(await center(), first);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.mouse.move(0, 0);
  await page.locator('.logo').focus();
  const start = Date.now();
  await page.waitForFunction(
    (src) => document.querySelector('figure[data-offset="0"] img').getAttribute('src') !== src,
    first,
  );
  assert(Date.now() - start < 3400, '作品应在约 2.1 秒内切换');
  await control.click();
  const stopped = await center();
  await page.mouse.move(0, 0);
  await page.locator('.logo').focus();
  await page.waitForTimeout(4600);
  assert.equal(await center(), stopped, '暂停后不能继续翻页');
  await control.click();
  await page.locator('[data-tab=sales]').click();
  await page.waitForTimeout(4600);
  assert.equal(await center(), stopped, '切到销售工作台后停止轮播');
  await page.close();
  const failure = await open(1280, 800);
  await failure.route('**/images/home/*.png', (r) => r.abort());
  await failure.goto(url);
  const fallback = failure.locator('figure[data-offset="0"] span');
  await fallback.waitFor();
  assert.ok((await fallback.innerText()).trim().length > 0);
  assert.ok(await failure.locator('figure[data-offset="0"]').evaluate(el =>
    getComputedStyle(el).backgroundImage.includes('data:image/webp')), '原图失败时仍保留封面预览');
  await failure.close();
}
try {
  url = process.env.HOME_ORIGIN || await startHome();
  if (!record) for (const [w, h] of widths) await firstPaint(w, h);
  if (!process.argv.includes('--first-paint-only') && !process.argv.includes('--wide-only')) {
    await handoffs();
    await carousel();
  }
  assert.deepEqual(failures, []);
  console.log('首页验收通过');
} finally {
  server?.kill();
  await browser.close();
}
