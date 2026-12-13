import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { startPostgresFixture } from './postgres.fixture';
import { organizationAccounts, seedOrganization } from './organization.fixture';
import { respondToBusinessConfirm, settleBusinessUI } from './business-confirm.helper';
const dir = process.env.ORG_DIR ?? '.tools/test-artifacts/organization';
await mkdir(dir + '/screenshots', { recursive: true }); await mkdir(dir + '/video', { recursive: true });
const fixture = await startPostgresFixture({ accounts: organizationAccounts, overviewUsers: organizationAccounts.slice(0, 2).map(user => user.username), entry: process.env.ORG_ENTRY });
await seedOrganization(fixture.db);
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE!);
const browser = await chromium.launch({ headless: true });
const checks: string[] = [], errors: string[] = [], videos: string[] = [];
const paintChecks: unknown[] = [];
let keep = process.env.ORG_KEEP_SERVER === '1';
const settle = async (page: any) => { await settleBusinessUI(page); await page.waitForTimeout(1150); };
async function shot(page: any, name: string) { await settle(page); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '无页面级横向溢出'); await page.screenshot({ path: dir + '/screenshots/' + name + '.png', fullPage: true }); }
async function inspectPaint(page: any, name: string) {
  await page.waitForFunction(() => (window as any).orgPaintFrames?.length > 3);
  const session = await page.context().newCDPSession(page); await session.send('DOM.enable'); await session.send('CSS.enable');
  const fonts = async () => { const document = await session.send('DOM.getDocument'), result = []; for (const selector of ['.business-toolbar__title strong', '[data-position-field="media:responsibilities"]']) { const { nodeId } = await session.send('DOM.querySelector', { nodeId: document.root.nodeId, selector }); result.push((await session.send('CSS.getPlatformFontsForNode', { nodeId })).fonts); } return result; };
  const first = await fonts(); await page.screenshot({ path: dir + '/screenshots/' + name + '-early.png' }); await settle(page);
  assert.deepEqual(await fonts(), first, '从首次绘制起保持实际字形'); assert(first.every(list => list.length > 0 && list.every((font: any) => font.isCustomFont && font.familyName === 'MiSans VF')));
  const frames = await page.evaluate(() => (window as any).orgPaintFrames);
  for (const frame of frames) { assert.equal(frame.nav, frames[0].nav); assert.equal(frame.mainX, frames[0].mainX); assert(Math.abs(frame.title - frames[0].title) < .1); }
  await page.screenshot({ path: dir + '/screenshots/' + name + '-stable.png' }); paintChecks.push({ name, fonts: first, frames }); await session.detach();
}
try {
  for (const index of [0, 2]) {
    const role = index ? 'employee' : 'admin';
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', recordVideo: { dir: dir + '/video', size: { width: 1440, height: 900 } } });
    const page = await context.newPage(); page.on('pageerror', (error: Error) => errors.push(error.message));
    await context.addInitScript(`window.orgPaintFrames=[];let started=0;const sample=()=>{const root=document.querySelector('[data-organization]'),title=document.querySelector('.business-toolbar__title strong'),nav=document.querySelector('.business-sidebar__nav'),main=document.querySelector('main');if(root&&title&&nav&&main){started ||= performance.now();const range=document.createRange();range.selectNodeContents(title);window.orgPaintFrames.push({t:performance.now()-started,nav:nav.getBoundingClientRect().top,mainX:main.getBoundingClientRect().left,title:range.getBoundingClientRect().width});}if(!started||performance.now()-started<2500)requestAnimationFrame(sample);};requestAnimationFrame(sample);`);
    await context.request.post(fixture.baseURL + '/api/auth/sign-in/username', { headers: { Origin: fixture.baseURL }, data: organizationAccounts[index] });
    if (!index) await page.route('**/fonts/business.js', async (route: any) => { await new Promise(resolve => setTimeout(resolve, 800)); await route.continue(); });
    await page.goto(fixture.baseURL + '/organization', { waitUntil: 'domcontentloaded' });
    if (!index) { await inspectPaint(page, 'admin-slow-cold'); await page.unroute('**/fonts/business.js'); await page.reload({ waitUntil: 'domcontentloaded' }); await inspectPaint(page, 'admin-warm-reload'); }
    await settle(page);
    const overview = fixture.baseURL + '/business/overview';
    const access = await context.request.get(overview);
    assert.equal(access.status(), index ? 403 : 200);
    assert.match(access.headers()['cache-control'], /no-store/);
    await page.locator('.business-sidebar [data-account-trigger]').click();
    assert.equal(await page.getByRole('link', { name: /总工作台/ }).count(), 0);
    await page.keyboard.press('Escape');
    if (!index) {
      await page.route('**/*.css', async (route: any) => {
        await new Promise(resolve => setTimeout(resolve, 150));
        await route.continue();
      });
      await page.evaluate(`(() => {
        const element = document.querySelector('.business-sidebar');
        window.sidebarFrames = [];
        function sample() {
          const current = document.querySelector('.business-sidebar');
          window.sidebarFrames.push(current === element && getComputedStyle(current).backgroundImage);
          window.sidebarFrame = requestAnimationFrame(sample);
        }
        sample();
      })()`);
      for (const id of ['schedule','annual-plan','monthly-operations','organization']) {
        const link = page.locator('.business-sidebar [data-module-id="' + id + '"]');
        const path = await link.getAttribute('href');
        await link.click();
        await page.waitForURL('**' + path + '*');
        await page.locator('.business-sidebar [data-module-id="' + id + '"].active').waitFor();
        await page.waitForTimeout(200);
      }
      const frames = await page.evaluate('cancelAnimationFrame(window.sidebarFrame); window.sidebarFrames');
      assert(frames.length > 10 && frames[0] !== 'none' && frames.every((frame: string) => frame && frame === frames[0]), '跨页保留桌面侧栏与背景');
      await page.unroute('**/*.css');
      checks.push('排期、规划、月度运营与组织间切换，慢样式逐帧核对 ' + frames.length + ' 帧');
    }
    await page.evaluate(() => { (window as any).__orgToolbar = document.querySelector('.business-toolbar'); (window as any).__orgRoot = document.querySelector('[data-organization]'); });
    for (const width of [1920, 1440, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      if (width !== 1920) await page.getByRole('link', { name: '返回架构' }).click();
      const active = () => page.locator('[data-org-detail]:not([inert]) h2').innerText();
      assert.equal(await active(), '新媒体运营');
      assert.equal(await page.locator('.org-workflow button[aria-pressed=true]').count(), 2);
      const flowTop = (await page.locator('.org-flow').boundingBox())!.y;
      await page.locator('.org-tree [data-org-role=design]').click();
      assert.equal(await active(), '视觉设计');
      assert.equal(await page.locator('.org-workflow button[aria-pressed=true] strong').innerText(), '设计交付');
      assert.equal((await page.locator('.org-flow').boundingBox())!.y, flowTop);
      if (width === 1440) await shot(page, role + '-design-1440');
      await page.locator('.org-workflow [data-org-role=supervisor]').press('Enter');
      assert.equal(await active(), '主管');
      assert.equal(await page.locator('.org-tree [aria-pressed=true] .org-owners>span').count(), 2);
      await page.locator('.org-workflow [data-org-role=touchpoint]').click();
      assert.equal(await active(), '用户触点运营');
      await page.getByRole('button', { name: /审查与发布/ }).click();
      await shot(page, role + '-roles-' + width);
      await page.getByRole('link', { name: '团队成员' }).click();
      await shot(page, role + '-people-' + width);
      assert.equal(await page.locator('[data-org-members]>tr').count(), 3);
      assert.equal(await page.locator('[data-org-members]>tr').filter({ hasText: '测试运营同事' }).locator('[data-member-positions]>span').count(), 3);
      assert(await page.evaluate(() => (window as any).__orgToolbar === document.querySelector('.business-toolbar') && (window as any).__orgRoot === document.querySelector('[data-organization]')));
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    if (index === 0) {
      const member = page.locator('[data-org-members]>tr').filter({ hasText: '测试运营同事' });
      await member.getByRole('button', { name: '编辑任职' }).click(); const sheet = page.locator('#organization-editor'); await sheet.waitFor({ state: 'visible' }); await shot(page, 'admin-member-editor-1440');
      assert.equal(await sheet.locator('[name=positions]:checked').count(), 3);
      assert.equal(await sheet.getAttribute('data-form-surface'), 'dialog');
      const memberBox = await sheet.boundingBox();
      assert.ok(memberBox && Math.abs(memberBox.width - 520) < 2 && memberBox.height < 470,
        'four roles use a compact content-height dialog');
      assert.ok(Math.abs(memberBox.x + memberBox.width / 2 - await page.evaluate(() => document.documentElement.clientWidth / 2)) < 10, 'member editor is centered');
      assert.equal(await sheet.getByRole('button', { name:'保存', exact:true }).isDisabled(), true);
      assert.equal(await sheet.locator('.org-position-choices').evaluate((node: HTMLElement) => getComputedStyle(node).gridTemplateColumns.split(' ').length), 2);
      for (const width of [1024, 390]) {
        await page.setViewportSize({ width, height:1000 });
        const box = await sheet.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1);
        if (width === 390) assert.equal(await sheet.locator('.org-position-choices').evaluate((node: HTMLElement) => getComputedStyle(node).gridTemplateColumns.split(' ').length), 1);
        await shot(page, '07-member-editor-' + width);
      }
      await page.setViewportSize({ width:1440,height:1000 });
      await page.keyboard.press('Escape'); await sheet.waitFor({ state: 'hidden' }); assert.equal(await page.locator('[data-business-confirm][open]').count(), 0);
      await member.getByRole('button', { name: '编辑任职' }).click(); await sheet.getByLabel('视觉设计', { exact: true }).uncheck();
      await page.keyboard.press('Escape'); await respondToBusinessConfirm(page, false); assert(await sheet.isVisible()); assert.equal(await sheet.getByLabel('视觉设计', { exact: true }).isChecked(), false);
      await sheet.getByLabel('视觉设计', { exact: true }).check(); await sheet.getByRole('button', { name: '取消', exact: true }).click(); await sheet.waitFor({ state: 'hidden' });
      assert.equal(await page.locator('[data-business-confirm][open]').count(), 0);
      await page.getByRole('link', { name: '返回架构' }).click(); await page.locator('[data-edit-position=media]').click(); await sheet.waitFor({ state: 'visible' });
      assert.equal(await sheet.getAttribute('data-form-surface'), 'sheet');
      const dutiesBox = await sheet.boundingBox();
      assert.ok(dutiesBox && Math.abs(dutiesBox.width - 680) < 2 && dutiesBox.height === 1000,
        'long responsibilities and references retain the original drawer');
      await shot(page, '07-duties-drawer-1440');
      const original = await sheet.locator('[name=responsibilities]').inputValue(); await sheet.locator('[name=responsibilities]').fill(original + ' 隔离保存检查。');
      await page.route('**/api/organization', async (route: any) => route.request().method() === 'PATCH' ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: '隔离断网：请重试。' }) }) : route.continue());
      await sheet.getByRole('button', { name: '保存', exact: true }).click(); await sheet.getByRole('alert').filter({ hasText: '隔离断网' }).waitFor(); await shot(page, 'admin-save-error-1440');
      assert.equal(await sheet.locator('[name=responsibilities]').inputValue(), original + ' 隔离保存检查。'); await page.unroute('**/api/organization');
      await sheet.getByRole('button', { name: '保存', exact: true }).click(); await sheet.waitFor({ state: 'hidden' });
      assert.equal(await page.locator('[data-position-field="media:responsibilities"]').textContent(), original + ' 隔离保存检查。');
      await page.locator('[data-edit-position=media]').click(); await sheet.locator('[name=responsibilities]').fill(original); await sheet.getByRole('button', { name: '添加资料' }).click();
      await sheet.getByLabel('资料名称', { exact: true }).fill('隔离项目资料'); await sheet.getByLabel('链接', { exact: true }).fill('https://example.com/project');
      await shot(page, 'admin-role-editor-1440'); await sheet.getByRole('button', { name: '保存', exact: true }).click(); await sheet.waitFor({ state: 'hidden' });
      assert.equal(await page.getByRole('link', { name: '隔离项目资料' }).getAttribute('href'), 'https://example.com/project');
      await page.reload(); await settle(page); await page.locator('[data-edit-position=media]').click(); await sheet.getByRole('button', { name: '移除', exact: true }).click(); await sheet.getByRole('button', { name: '保存', exact: true }).click(); await sheet.waitFor({ state: 'hidden' });
      // 角色更新成功后仅更改任职，账号权限保持。
      await page.getByRole('link', { name: '团队成员' }).click(); await member.getByRole('button', { name: '编辑任职' }).click(); await sheet.getByLabel('用户触点运营', { exact: true }).uncheck();
      await sheet.getByRole('button', { name: '保存', exact: true }).click(); await sheet.waitFor({ state: 'hidden' }); assert.equal(await member.locator('[data-member-positions]>span').count(), 2);
      await member.getByRole('button', { name: '编辑任职' }).click(); await sheet.getByLabel('用户触点运营', { exact: true }).check(); await sheet.getByRole('button', { name: '保存', exact: true }).click(); await sheet.waitFor({ state: 'hidden' });
      await context.request.get(fixture.baseURL + '/api/organization').then(async (response: any) => assert.equal((await response.json()).members.find((row: any) => row.username === 'zongyunying001').role, 'employee'));
      await page.goBack(); await settle(page); assert(await page.getByRole('link', { name: '团队成员' }).isVisible()); await page.goForward(); await settle(page);
      await member.getByRole('button', { name: '编辑任职' }).click(); await sheet.getByLabel('视觉设计', { exact: true }).uncheck(); await page.goBack(); await respondToBusinessConfirm(page, false); assert(await sheet.isVisible()); assert.equal(await sheet.getByLabel('视觉设计', { exact: true }).isChecked(), false);
      await sheet.getByLabel('视觉设计', { exact: true }).check(); await sheet.getByRole('button', { name: '取消', exact: true }).click(); await sheet.waitFor({ state: 'hidden' });
      await page.emulateMedia({ reducedMotion: 'reduce' }); await page.getByRole('link', { name: '返回架构' }).click(); await page.locator('.org-tree [data-org-role=design]').click(); await page.locator('[data-edit-position=design]').click(); await sheet.waitFor({ state: 'visible' }); await page.keyboard.press('Escape'); await sheet.waitFor({ state: 'hidden' }); await page.emulateMedia({ reducedMotion: 'no-preference' });
      checks.push('管理员：刷新后编辑、未修改/改回原值关闭、Esc/后退取消保护、失败保留与重试、资料往返、任职保存、权限保持及减少动态');
    } else {
      assert.equal(await page.locator('[data-edit-position],[data-edit-member]').count(), 0);
      assert.equal((await context.request.patch(fixture.baseURL + '/api/organization', { headers: { Origin: fixture.baseURL }, data: { kind: 'member', userId: 'forged', positions: ['supervisor'] } })).status(), 403);
      checks.push('员工：两视图只读、三岗位单人、刷新读取和直调管理接口拒绝');
    }
    for (const width of [390, 320]) { await page.setViewportSize({ width, height: 844 }); await page.goto(fixture.baseURL + '/organization'); await shot(page, role + '-limited-touch-roles-' + width); await page.getByRole('link', { name: '团队成员' }).click(); await shot(page, role + '-limited-touch-people-' + width); }
    if (!index) { await page.setViewportSize({ width: 390, height: 844 }); await page.locator('[data-edit-member]').first().click(); await shot(page, 'admin-limited-touch-editor-390'); await page.getByRole('button', { name: '关闭编辑', exact: true }).click(); await page.locator('#organization-editor').waitFor({ state: 'hidden' }); }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(fixture.baseURL + '/#sales');
    const entry = page.getByRole('link', { name: '总工作台', exact: true });
    assert.equal(await entry.count(), index ? 0 : 1);
    assert.equal(await page.locator('.overview').count(), index ? 0 : 1);
    if (!index) {
      let documents = 0;
      page.on('request', (request: any) => { if (request.isNavigationRequest()) documents++; });
      for (const site of ['sales', 'delivery', 'content']) {
        await page.locator('[data-tab="' + site + '"]').click();
        await page.locator('[data-tab="' + site + '"][aria-current=page]').waitFor();
        const before = documents;
        await page.evaluate(() => document.fonts.ready);
        const brand = page.locator('.top .logo');
        const mark = await brand.elementHandle();
        const bounds = await brand.boundingBox();
        if (site === 'content') await page.locator('[data-step="1"]').click();
        const card = await page.locator('[data-index]').textContent();
        await entry.press('Enter');
        await page.waitForURL(overview + '?from=' + site);
        assert(await page.locator('.overview').isVisible());
        assert.equal(await page.title(), '总工作台 · 湫云');
        assert(await mark.evaluate((node: Element) => node === document.querySelector('.top .logo')));
        assert.deepEqual(await brand.boundingBox(), bounds, '总工作台与来源站共用同一品牌区域');
        assert.equal(await page.locator('main:visible').count(), 1);
        assert.equal(await page.locator('.explore').getAttribute('href'), '/business/overview/manage?from=' + site);
        await page.goBack();
        await page.locator('[data-page="' + site + '"]:visible').waitFor();
        assert.equal(await page.locator('[data-index]').textContent(), card);
        await page.goForward();
        await page.locator('.overview:visible').waitFor();
        assert.equal(documents, before, '三站与总工作台之间不重复请求文档');
        assert.equal(await page.locator('nav[aria-label="管理视图"]').count(), 0);
        await page.getByRole('link', { name: '进入管理视图' }).click();
        await page.waitForURL(overview + '/manage?from=' + site);
        for (const label of ['经营报告', '组织总架构']) {
          await page.getByRole('link', { name: label }).click();
          await page.locator('nav [aria-current="page"]').filter({hasText: label}).waitFor();
          assert.equal((await page.locator('main').innerHTML()).trim(), '');
        }
        await page.getByRole('link', {name: '返回总工作台'}).click();
        await page.locator('.overview:visible').waitFor();
        const beforeReturn = documents;
        await page.getByRole('link', {name: '三站首页', exact: true}).click();
        await page.waitForURL(fixture.baseURL + '/#' + site);
        await page.locator('[data-page="' + site + '"]:visible').waitFor();
        assert.equal(documents, beforeReturn, '直接进入总工作台也能原地返回');
        assert.equal(await page.locator('.overview-go:focus').count(), 1);
        await page.evaluate(() => document.fonts.ready);
        assert.deepEqual(await brand.boundingBox(), bounds, '返回来源站后品牌位置和尺寸保持不变');
      }
      checks.push('三站与总工作台键盘进入、前后退、返回原站、焦点和轮播保留，无整页重载');
    }
    videos.push(await page.video().path()); await context.close();
  }
  assert.deepEqual(errors, []); await writeFile(dir + '/result.json', JSON.stringify({ checks, paintChecks, errors, videos, baseURL: keep ? fixture.baseURL : undefined, dataSource: '隔离PostgreSQL，三名测试人员；职责来自正式初始化内容', desktop: [1920, 1440, 1024], limitedTouch: [390, 320] }, null, 2));
  console.log('PASS: ' + checks.join('；'));
  if (keep) { await writeFile(dir + '/preview.json', JSON.stringify({ baseURL: fixture.baseURL, accounts: organizationAccounts })); console.log('Isolated preview retained at ' + fixture.baseURL); await browser.close(); await new Promise<void>(resolve => { process.on('SIGTERM', () => resolve()); process.on('SIGINT', () => resolve()); }); }
} catch (error) { keep = false; console.error(fixture.logs(), errors); for (const context of browser.contexts()) for (const page of context.pages()) { await page.screenshot({ path: dir + '/failure.png', fullPage: true }).catch(() => {}); console.error('Failure page:', page.url(), (await page.locator('body').innerText()).slice(0, 1000)); } throw error; }
finally { await browser.close(); await fixture.stop(); }
