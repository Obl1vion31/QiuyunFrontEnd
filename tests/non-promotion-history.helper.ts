import assert from 'node:assert/strict';
import {settleBusinessUI} from './business-confirm.helper';

export async function openReviewHistory(page:any, scheduleId:string, through:string) {
  const row = page.locator(`.review-table .review-row[data-schedule-id="${scheduleId}"][data-date="${through}"]:visible`);
  assert.equal(await row.count(), 1, '按帖子和数据截止日定位一条复盘');
  await row.getByText('查看详情',{exact:true}).click();
  const panel = page.locator('[data-inspector]:visible');
  const details = panel.locator('.review-post-history');
  const toggle = details.locator(':scope > summary');
  await toggle.waitFor({state:'visible'});
  assert.equal(await panel.locator('[data-review-value="recordedThrough"]').innerText(), through);
  assert.match(await toggle.innerText(), /本帖往期记录/);
  assert.equal(await details.getAttribute('open'), null);
  await toggle.click();
  await settleReviewHistory(page,details);
  const records = details.locator('.review-history-record');
  await records.first().waitFor({state:'visible'});
  return {panel, details, toggle, records};
}

export async function settleReviewHistory(page:any, details:any) {
  // 浏览器原生的展开动画不会全部出现在 document.getAnimations() 里。
  await settleBusinessUI(page);
  await page.waitForFunction((node:HTMLDetailsElement)=>!node.hasAttribute('data-folding'),
    await details.elementHandle(),{timeout:2500});
}
