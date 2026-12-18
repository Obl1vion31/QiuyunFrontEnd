import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { startPostgresFixture } from './postgres.fixture';
import { organizationAccounts, seedOrganization } from './organization.fixture';
import { chromium } from './playwright.mjs';
const dir = (process.env.ORG_DIR ?? '.tools/test-artifacts/organization') + '/company';
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const fixture = await startPostgresFixture({
  accounts: organizationAccounts,
  overviewUsers: organizationAccounts.slice(0, 2).map((p) => p.username),
  entry: process.env.ORG_ENTRY,
});
const base = fixture.baseURL;
const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors: string[] = [];
page.on('pageerror', (err: Error) => errors.push(err.message));
page.setDefaultTimeout(7500);
async function shot(name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(460);
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    '页面溢出 ' + name,
  );
  await page.screenshot({ path: dir + '/' + name + '.png', fullPage: true });
}
const manage = base + '/business/overview/manage';
const click = (selector: string) => page.locator(selector).click();
const save = (selector: string) => Promise.all([page.waitForEvent('load'), click(selector)]);
const person = page.locator('#person-editor');
try {
  await seedOrganization(fixture.db);
  assert(
    (
      await context.request.post(base + '/api/auth/sign-in/username', {
        headers: { Origin: base },
        data: organizationAccounts[0],
      })
    ).ok(),
  );
  await page.goto(base + '/#sales');
  await shot('home');
  await click('[data-tab=overview]');
  await shot('overview');
  await click('.home-user');
  await page.locator('#home-account:popover-open').waitFor();
  await page.keyboard.press('Escape');
  await click('.explore');
  await shot('chart');
  const lines = page.locator('path[data-pair]');
  await page.locator('[data-mode=all] path[data-pair]').first().waitFor({ state: 'attached' });
  assert.equal(await page.locator('.position-node:visible').count(), 17);
  assert.equal(await page.locator('[data-job=deliveryAdmin] strong').innerText(), '中端主管');
  assert.equal(await page.locator('[data-job=deliveryLead]').count(), 0);
  assert.equal(await lines.count(), 48);
  for (const [kind, total] of [
    ['report', 16],
    ['assign', 18],
    ['collaborate', 7],
    ['career', 7],
  ] as const) {
    assert.equal(await page.locator('path[data-kind=' + kind + ']').count(), total);
  }
  const verifyWires = async () => {
    const issues = await page.evaluate(() => {
      const tracks = new Set<string>();
      const used = new Set<string>(),
        issues: string[] = [];
      const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-job]:not([hidden])'));
      for (const path of document.querySelectorAll<SVGPathElement>('path[data-pair]')) {
        const name = path.dataset.pair!,
          len = path.getTotalLength();
        for (const d of [0, len]) {
          const p = path.getPointAtLength(d),
            key = Math.round(p.x) + ',' + Math.round(p.y);
          if (used.has(key)) issues.push(name + ' 重复端点 ' + key);
          used.add(key);
        }
        let overlap = 0;
        const own = new Set<string>();
        for (let n = 1; n < len; n++) {
          const p = path.getPointAtLength(n);
          const cell = Math.floor(p.x / 2) + ',' + Math.floor(p.y / 2);
          own.add(cell);
          overlap = tracks.has(cell) ? overlap + 1 : 0;
          if (overlap === 8) issues.push(name + ' 连线重合');
          for (const b of nodes)
            if (
              p.x > b.offsetLeft + 1 &&
              p.x < b.offsetLeft + b.offsetWidth - 1 &&
              p.y > b.offsetTop + 1 &&
              p.y < b.offsetTop + b.offsetHeight - 1
            ) {
              issues.push(name + ' 穿过 ' + b.dataset.job);
              break;
            }
        }
        for (const cell of own) tracks.add(cell);
      }
      return [...new Set(issues)];
    });
    assert.deepEqual(issues, []);
  };
  await verifyWires();
  const view = () =>
    page.locator('.matrix').evaluate((stage: HTMLElement) => ({
      transform: stage.style.transform,
      nodes: [...stage.querySelectorAll<HTMLElement>('[data-job]:not([hidden])')].map((node) => [
        node.dataset.job,
        node.offsetLeft,
        node.offsetTop,
      ]),
    }));
  const checkViews = async () => {
    const previous = await view();
    for (const next of ['collaborate', 'assign', 'career', 'report', 'all']) {
      await click('[data-chart-mode=' + next + ']');
      assert.deepEqual(await view(), previous, '切换关系时不改变岗位位置和画布 ' + next);
      if (next === 'career') {
        const leads = page.locator('.team-manager:visible');
        assert.equal(await page.locator('.career-lock:visible').count(), await leads.count());
        assert.equal(await leads.first().getAttribute('title'), '暂未开放晋升');
      }
      await verifyWires();
    }
  };
  const edges = await lines.evaluateAll((paths: SVGPathElement[]) =>
    paths.map((p) => p.dataset.kind + ' ' + p.dataset.pair),
  );
  for (const a of ['supervisor', 'salesAdmin', 'deliveryAdmin']) {
    assert(edges.includes('report ' + a + ' executive'));
    assert(edges.includes('assign executive ' + a));
    assert(!edges.some((e: string) => e.startsWith('career ') && e.split(' ').includes(a)));
  }
  for (const pair of ['supervisor salesAdmin', 'supervisor deliveryAdmin', 'salesAdmin deliveryAdmin']) {
    assert.equal(edges.filter((edge: string) => edge === 'collaborate ' + pair).length, 1);
  }
  const chartModule = '**/*CompanyChart*.js';
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    chartModule,
    async (r: any) => {
      await hold;
      await r.continue();
    },
    { times: 1 },
  );
  const request = page.waitForRequest(chartModule);
  const opening = page.reload();
  await request;
  await page.locator('.matrix').waitFor({ state: 'attached' });
  assert.equal(await page.locator('.position-node:visible').count(), 0, '未定位时不显示岗位');
  release();
  await opening;
  await page.locator('[data-company-chart][data-ready=true]').waitFor();
  await page.waitForFunction(
    () => document.querySelector('.matrix')!.getAnimations({ subtree: true }).length === 0,
  );
  const matrix = page.locator('.matrix-scroll');
  const cursor = () => matrix.evaluate((el: HTMLElement) => getComputedStyle(el).cursor);
  assert.match(await cursor(), /chart-grab\.svg/);
  await page.mouse.move(500, 570);
  await page.mouse.down();
  await page.mouse.move(540, 600, { steps: 5 });
  assert.match(await cursor(), /chart-grabbing\.svg/);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.match(await cursor(), /chart-grab\.svg/);
  await page.mouse.up();
  await click('[data-fit]');
  await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' });
  await page.reload();
  await page.locator('[data-company-chart][data-ready=true]').waitFor();
  assert.equal(await cursor(), 'grab');
  assert.equal(
    await page.locator('.matrix').evaluate((e: HTMLElement) => e.getAnimations({ subtree: true }).length),
    0,
  );
  await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'none' });
  const zoom = async () => Number((await page.locator('[data-scale]').innerText()).replace('%', ''));
  const start = await zoom();
  await click('[data-zoom=in]');
  assert((await zoom()) > start);
  const stage = page.locator('.matrix');
  const x = (await stage.boundingBox())!.x;
  await page.mouse.move(505, 590);
  await page.mouse.down();
  await page.mouse.move(575, 630, { steps: 5 });
  await page.mouse.up();
  assert(Math.abs((await stage.boundingBox())!.x - x - 70) < 1);
  await page.mouse.wheel(0, -140);
  await page.waitForTimeout(120);
  assert((await zoom()) > start * 1.4);
  await checkViews();
  await click('[data-fit]');
  assert.equal(await zoom(), start);
  await page.locator('[data-spot]').selectOption('academicAffairs');
  assert.equal(await page.locator('.position-node:visible').count(), 4);
  assert.equal(await lines.count(), 6);
  await checkViews();
  await page.reload();
  await page.locator('[data-job=academicAffairs].spotlight').waitFor();
  await click('[data-reset-map]');
  await click('[data-levels]');
  await checkViews();
  await click('[data-levels]');
  await click('[data-chart-mode=report]');
  assert.equal(await lines.count(), 16);
  await verifyWires();

  await click('[data-group=delivery]');
  await click('[data-chart-mode=career]');
  assert.equal(await page.locator('[data-job=firstSales]').isVisible(), false);
  await page
    .locator('[data-mode=career] path[data-pair="research researchLead"]')
    .waitFor({ state: 'attached' });
  await page.reload();
  await page
    .locator('[data-mode=career] path[data-pair="research researchLead"]')
    .waitFor({ state: 'attached' });
  await click('[data-chart-mode=report]');
  assert.equal(await page.locator('[data-job=secondSales]').isVisible(), false);
  await click('[data-job=researchLead]');
  await click('[data-edit-job=researchLead]');
  await page.locator('#job-editor textarea[name=collaboration]').fill('隔离测试对应交付');
  await save('#job-editor button[type=submit]');
  assert.match(await page.locator('[data-detail=researchLead]').innerText(), /隔离测试/);
  await page.keyboard.press('Escape');
  // 阻塞真实目标页的响应，验证首次点击、快速改选、迟到响应和浏览器历史。
  const selected = () => page.locator('[data-company-nav][aria-current=page] strong').allTextContents();
  const staffURL = (url: URL) => url.pathname === '/business/overview/manage' && url.searchParams.get('view') === 'people';
  let releaseStaff!: () => void;
  const delayed = new Promise<void>((resolve) => { releaseStaff = resolve; });
  await page.route(staffURL, async (route: { continue(): Promise<void> }) => {
    await delayed;
    await route.continue();
  }, { times: 1 });
  try {
    await click('[data-company-nav=people]');
    assert.deepEqual(await selected(), ['人员名册']);
    await page.locator('[data-navigation-loading]:visible').waitFor();
    assert.equal(await page.locator('.business-toolbar__title strong').innerText(), '组织架构');
    assert.equal(await page.locator('[data-navigation-announcement]').textContent(), '正在打开人员名册');
    await click('[data-company-nav=accounts]');
    await page.locator('[data-directory][data-view=accounts]').waitFor();
  } finally {
    releaseStaff();
  }
  await page.waitForFunction(() => !document.documentElement.dataset.businessNavigation);
  assert.deepEqual(await selected(), ['账号管理']);
  await page.goBack();
  await page.locator('[data-company-chart]').waitFor();
  assert.deepEqual(await selected(), ['组织架构']);
  await page.locator('[data-company-nav=people]').focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-directory][data-view=people]').waitFor();
  await shot('people');
  await click('[data-new]');
  await person.locator('[name=name]').fill('测试兼岗同事');
  await click('[data-dept=sales]');
  await person.locator('[value=firstSales]').check();
  await click('[data-dept=delivery]');
  assert.equal(await page.locator('[data-grade]').isVisible(), false);
  await person.locator('[value=teacher]').check();
  await page.locator('[name=grade]').selectOption('特级教师');
  await person.locator('[value=mathLead]').check();
  await shot('edit');
  await page.keyboard.press('Escape');
  await click('[data-confirm-cancel]');
  assert.equal(await person.locator('[name=name]').inputValue(), '测试兼岗同事');
  await save('#person-editor button[type=submit]');
  const row = page.locator('tr[data-person]').filter({ hasText: '测试兼岗同事' });
  await row.locator('[data-open-account]').click();
  await shot('create');
  await page.locator('#open-account [name=username]').fill('org_test_user');
  await page.locator('#open-account [name=password]').fill('isolated-new-account');
  await save('#open-account button[type=submit]');
  await page.goto(manage + '?view=accounts');
  await shot('accounts');
  await row.locator('[popovertarget]').click();
  await shot('account-menu');
  await row.locator('[data-account-action=resetPassword]').click();
  await page.locator('[data-account-editor] input').fill('isolated-password-two');
  await click('[data-account-editor] button[type=submit]');
  await click('[data-confirm-accept]');
  await page.locator('[data-account-editor]').waitFor({ state: 'hidden' });
  await row.locator('[popovertarget]').click();
  await row.locator('[data-account-action=status]').click();
  await click('[data-confirm-accept]');
  await row.getByText('已停用', { exact: true }).waitFor();
  await page.reload();
  await row.getByText('已停用', { exact: true }).waitFor();
  await page.goto(manage + '?view=people');
  const original = page.locator('tr[data-person]').filter({ hasText: '测试运营同事' });
  await original.locator('[data-edit-person]').click();
  assert.equal(await person.locator('[data-notes]').isVisible(), false);
  assert.equal(await person.locator('[data-grade]').isVisible(), false);
  assert.equal(await person.locator('[name=jobs]:checked').count(), 3);
  await click('[data-dept=sales]');
  await person.locator('[value=firstSales]').check();
  await click('#person-editor button[type=submit]');
  await shot('confirm');
  await save('[data-confirm-accept]');
  await original.getByText('调整任职').waitFor();
  await page.goto(base + '/business/sales/organization');
  await shot('sales');
  await page.goto(base + '/business/delivery/organization');
  await shot('delivery');
  for (const width of [1024, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(base + '/business/overview?from=delivery');
    await shot('home-' + width);
    await page.goto(manage);
    await shot('chart-' + width);
    await page.goto(manage + '?view=accounts');
    await shot('accounts-' + width);
    await page.goto(manage + '?view=people');
    await click('[data-new]');
    await shot('edit-' + width);
    await page.keyboard.press('Escape');
    await person.waitFor({ state: 'hidden' });
  }
  assert.deepEqual(errors, []);
  console.log('PASS: 四站、编辑职责、新增兼岗、开户、重置、停用、旧账号确认、部门视图及 1440/1024/390/320');
} catch (error) {
  await shot('failure').catch(() => {});
  console.error('page:', page.url(), errors, fixture.logs().slice(-560));
  throw error;
} finally {
  await browser.close();
  await fixture.stop();
}
