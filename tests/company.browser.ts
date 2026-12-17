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
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '页面溢出 ' + name);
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
  await click('[data-login=overview] a');
  await shot('chart');
  await click('[data-job=researchLead]');
  await click('[data-edit-job=researchLead]');
  await page.locator('#job-editor textarea[name=deliverables]').fill('隔离测试对应交付');
  await save('#job-editor button[type=submit]');
  assert.match(await page.locator('[data-detail=researchLead]').innerText(), /隔离测试/);
  await page.goto(manage + '?view=people');
  await shot('people');
  await click('[data-new]');
  await person.locator('[name=name]').fill('测试兼岗同事');
  await person.locator('[value=firstSales]').check();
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
  const original = page.locator('tr[data-person]').filter({ hasText: '测试运营同事' });
  await original.locator('[data-edit-person]').click();
  await person.locator('[value=firstSales]').check();
  await click('#person-editor button[type=submit]');
  await shot('confirm');
  await save('[data-confirm-accept]');
  await original.getByText('查看权限').waitFor();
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
