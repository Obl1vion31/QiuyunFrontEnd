# 非推广复盘

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [前端 → 非推广复盘](https://qiuyun-frontend.vercel.app/business/non-promotion-review) |
| 源码核对 | 2027-01-02 · 录入、跳过与恢复、分类均值、历史记录和持续复盘已上线 |
| 下一步 | 核对统计起点、截止日及当前版本，尤其是改过的帖子 |

## 01 模块定位

运营按截止日期核对自然流量。已发布旧帖的资料区沿用[排期详情](operations-schedule.md)的缺链接说明。先看要填哪一次，再核对该次数据从哪天开始累计。普通非推广与付费结束后的持续复盘共用录入页。

## 02 当前完成情况

「待复盘」处理到期记录，「已复盘」查看分类均值、历史总览和本帖往期结果。「不复盘」保留原因和恢复入口。保存后先看结果，更正时再点「编辑复盘」。

## 03 功能结构

1. 从待复盘打开帖子，核对版本、复盘节点和数据截止日。缺即时截止日时到首次发布登记补齐。
2. 普通非推广录入曝光量、阅读量和 3 秒阅读率。系统计算点击率。已有记录先查原值，再编辑。
3. 暂不做这一轮时说明原因并跳过。整篇不复盘会覆盖所有未完成节点，包括尚未到期的轮次。恢复只重开未完成节点。

## 04 核心业务逻辑

### 普通非推广

- 常规帖默认第 7 天和第 15 天两轮，按实发日期加 7 日或 15 日，允许前后一天，统计最晚到昨天。若同时启用两轮，先完成或跳过首轮。即时帖必须有截止日，标准轮次另选。
- 普通改帖沿用原帖最早实发建立的计划。自定义节点按起点到截止日累计，次日填，不套用前后一天的窗口。已填节点保留原截止日。
- 点击率为阅读量除以曝光量。例如曝光 100、阅读 0，点击率为 0%。曝光为 0 时显示「—」。旧记录缺阅读量时保留空值，不从旧百分比反推。累计量跨轮不能相加。

### 持续复盘

「推广后持续复盘帖」要在建帖时填最终截止日。有效放量正常结束后，按结束次日起每 7 天及最后截止日安排节点，截止次日可填。最终截止日过后，帖子不再出现在推广每日页，最后一次和逾期未填的节点仍留在本页。若最终日期早于启用日，先调整日期。

累计数据从本版本实发日算起，包含投放期间。填累计阅读量、总曝光量，平均阅读时长选填。新版实发才切换，旧结果保留。最终日与每周节点相同时只排一次。例如 11 月 5 日结束，最终日为 11 月 24 日，三个节点为 12、19、24 日。缩短计划不能早于已有结果的截止日。

## 05 重要设计决策

跳过表示这次没有样本，真实零阅读表示已有观察结果。两者混在一起会拉低同类均值。标准对照只在同学科、同分类、同内容职能、同节点内取有效样本，自定义节点单独查看。

## 06 数据与模块关联

[排期](operations-schedule.md)管理计划和内容职能，[推广生命周期](promotion-review.md)展示持续进度并链接回来。周会按实际统计截止日引用，老定稿不随补录重算。[绩效](performance.md)另按可比数据核算。

## 07 权限与操作

员工和管理员可录入、更正、跳过和恢复。笔记 ID 只从对应版本的发布链接识别，缺链接先到排期管理补登。跳过要写原因，无需编造笔记 ID 或数据。普通待填自定义节点改期或取消也要说明原因。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 页面与交互 | [`non-promotion-review.astro`](../../src/pages/business/non-promotion-review.astro) · [`NonPromotionReviewCard.astro`](../../src/components/NonPromotionReviewCard.astro) · [`non-promotion-review.ts`](../../src/scripts/non-promotion-review.ts) · [`non-promotion-table.css`](../../src/styles/non-promotion-table.css) |
| 录入和恢复 | [`non-promotion-reviews.ts`](../../src/pages/api/non-promotion-reviews.ts) · [`non-promotion-checkpoints.ts`](../../src/pages/api/non-promotion-checkpoints.ts) · [`non-promotion-workflow.ts`](../../src/db/non-promotion-workflow.ts) · [`non-promotion-record.ts`](../../src/db/non-promotion-record.ts) |
| 节点与改帖 | [`non-promotion-plan.ts`](../../src/db/non-promotion-plan.ts) · [`non-promotion-nodes.ts`](../../src/db/non-promotion-nodes.ts) · [`continuous-schedule.ts`](../../src/db/continuous-schedule.ts) |
| 历史与对照 | [`non-promotion-read-model.ts`](../../src/db/non-promotion-read-model.ts) · [`non-promotion-groups.ts`](../../src/db/non-promotion-groups.ts) · [`non-promotion-trend.ts`](../../src/db/non-promotion-trend.ts) |
| 测试 | [`non-promotion-plans.integration.ts`](../../tests/non-promotion-plans.integration.ts) · [`non-promotion-results.browser.ts`](../../tests/non-promotion-results.browser.ts) · [`non-promotion-groups.test.ts`](../../tests/non-promotion-groups.test.ts) · [`continuous-review.browser.ts`](../../tests/continuous-review.browser.ts) · [`continuous-review-compat.browser.ts`](../../tests/continuous-review-compat.browser.ts) |

**改动后核对**　核对零与未记录、跳过再恢复、标准和自定义同日、改帖接续、旧累计记录和周会引用。

过往验证见[非推广复盘的阅读量和往期记录](../../handoff.md#非推广复盘的阅读量和往期记录2026-12-26)。

## 10 后续开发

如调整对照分组，先检查两种帖集的内容职能和老记录。旧百分比和旧累计方式保留当时含义，不批量推算缺失数据。
