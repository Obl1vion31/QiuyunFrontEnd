# 推广帖复盘

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [前端 → 推广帖复盘](https://qiuyun-frontend.vercel.app/business/daily-promotion-review) |
| 源码核对 | 2027-01-02 · 每日复盘、推广历史、笔记识别、预算与报表带入已上线 |
| 下一步 | 先确定帖子版本、实际投放日和当时的阶段 |

## 01 模块定位

运营每天核对付费推广结果，并安排下一步是继续测试、转放量、暂停还是结束。工作台记录团队的决定，广告平台上的开关仍由运营操作。

## 02 当前完成情况

「每日复盘」顶部显示已过检查时间且尚未完成的周会。按[周会自动定稿与核对规则](weekly-meeting.md#次日自动会后定稿)处理后移除提醒，原日报和后续记录保留。

「每日复盘」处理待办，「推广历史总览」按帖子或日期查旧记录。生命周期显示各轮测试、放量和后续持续复盘。持续复盘显示到原定最终截止日当天，次日零点起从每日列表移走，跨午夜及回到页面时同步。无截止日仍可安排。历史总览保留最终截止日、每次处理情况，已复盘与跳过分别计数。旧阶段快照只读，新讨论在[周例会](weekly-meeting.md)里做。

## 03 功能结构

1. 登记实发后，先处理「推广待开始」。按实际发布日选择开始测试或暂时待定。待定截止日包含当天，未开测期间不造零消耗。
2. 开测填本轮预算。到次日，核对前一天的笔记、消耗、平台人数与实际人数，选次日安排。完成真实测试复盘后才能转放量，可在这次保存时一起决定。
3. 一键保存只处理当时队列里每帖最早可填的一天。成功时原按钮显示完成，待填与已保存数量同步更新。若随后列表刷新失败，在本行原操作位重新读取，不重复提交。已保存后打开的更正草稿另存。任一行校验不通过，整批不会部分写入。
4. 在[推广历史](https://qiuyun-frontend.vercel.app/business/daily-promotion-review?view=history)核对旧日、更正和预算。淘汰后仍有消耗，按原笔记和阶段补录这部分消耗。

## 04 核心业务逻辑

| 发生什么 | 怎样记录 |
| --- | --- |
| 测试或放量当天没有跑出量 | 如实登记零，保留原阶段 |
| 测试暂停、测试结束待定或放量暂停 | 区别于首次开测前的待定。按当天任务核对，有实际跑量就记回原阶段 |
| 重开测试或恢复 | 新一轮测试重新填预算，恢复原阶段沿用原预算。已经放量后改内容再测试要先建新版本和排期 |
| 推广后持续复盘帖转放量 | 补整帖总预算，包含测试和放量。纯推广只核对测试预算 |
| 有效放量正常结束 | 按类型决定是否转入[持续复盘](non-promotion-review.md#持续复盘)。暂停、待定和淘汰均不触发 |

例如同一帖有两轮测试，核对第二轮预算时先选第二轮。上限为对应预算的 120%，达到上限由运营去聚光停投。预算不足、出现超支和实际扣款是三件事，扣款决定见[绩效](performance.md)。

在历史总览展开帖子，最后一次常规复盘和残留之间显示淘汰日期与决定来源。没有残留也显示。当天已明确记为淘汰时就在原行说明，来源缺失不猜。说明不增加日报条数、天数或费用。残留按发生日计入原轮，无需次日安排。

## 05 重要设计决策

按数据发生日找版本和阶段。今天补录上周消耗，费用仍回到上周实际发生的那天。暂停期间的真实消耗不能漏掉，也不能把暂停日计成正常投放日。

## 06 数据与模块关联

[排期](operations-schedule.md)提供实发日期、链接和笔记身份。每个版本只用一个链接。更正链接不会改写已保存的指标和来源。在历史总览点击帖名，只有旧 ID 时可复制并看到缺链接说明。链接和 ID 均未记录的已发布旧帖仅显示说明，不补造数据。已核实的旧帖隐藏重发记录在整帖说明原帖日期与金额，当日详情只在原笔记的日报解释差异、提供当日 ID。单纯改错链接不能据此认定重发。[聚光](juguang.md)提供报表预览。月度运营按日汇总，周会按轮次和日期取数，绩效按结束月判断。已定稿的会议保留当时结果。

## 07 权限与操作

前端员工与管理员可处理日常复盘。有前端复盘权限的员工和主管均可在历史总览点帖名，按版本和轮次更正已填测试预算或适用的整帖预算。测试预算适用于整轮，整帖预算包含测试和放量。更正后重算未确认绩效。修改需写明原因，记录修改人、时间和前后金额，不改实际消耗或已终审结果。排期和超支处理权限不变。涉及已有阶段的日期或状态更正先核对影响，若提醒资料已变化，重新读取后再确认。已保存但重读失败时只重读，避免重复提交。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 页面与每日复盘 | [`daily-promotion-review.astro`](../../src/pages/business/daily-promotion-review.astro) · [`BusinessPromotionTimeline.astro`](../../src/components/BusinessPromotionTimeline.astro) · [`promotion-daily-form.ts`](../../src/scripts/promotion-daily-form.ts) · [`promotion-daily.ts`](../../src/pages/api/promotion-daily.ts) · [`promotion-daily-write.ts`](../../src/db/promotion-daily-write.ts) |
| 批量与更正 | [`batch.ts`](../../src/pages/api/promotion-daily/batch.ts) · [`promotion-day-edit.ts`](../../src/db/promotion-day-edit.ts) · [`promotion-history-correction.ts`](../../src/db/promotion-history-correction.ts) · [`promotion-residual.ts`](../../src/scripts/promotion-residual.ts) |
| 状态与预算 | [`promotion-state.mjs`](../../src/db/promotion-state.mjs) · [`promotion-wait-ranges.ts`](../../src/db/promotion-wait-ranges.ts) · [`promotion-budget.ts`](../../src/db/promotion-budget.ts) · [`promotion-budget-rules.ts`](../../src/db/promotion-budget-rules.ts) · [`promotion-budget.ts`](../../src/pages/api/promotion-budget.ts) |
| 历史与持续阶段 | [`promotion-overview.ts`](../../src/db/promotion-overview.ts) · [`promotion-continuation.ts`](../../src/db/promotion-continuation.ts) · [`promotion-stage-review.astro`](../../src/pages/business/promotion-stage-review.astro) |
| 生命周期 | [历史时间线](../../src/pages/api/promotion-timeline.ts) · [首次待定](../../src/pages/api/promotion-awaiting.ts) · [修改日度](../../src/pages/api/promotion-daily/%5Bid%5D.ts) |
| 等待与历史阶段 | [等待区间](../../src/pages/api/promotion-wait-ranges.ts) · [修改区间](../../src/pages/api/promotion-wait-ranges/%5Bid%5D.ts) · [阶段记录](../../src/pages/api/promotion-stage-reviews.ts) · [记录详情](../../src/pages/api/promotion-stage-reviews/%5Bid%5D.ts) |
| 已停用的团队暂停 | [团队暂停](../../src/pages/api/promotion-pauses.ts) · [单次暂停](../../src/pages/api/promotion-pauses/%5Bid%5D.ts) |
| 测试 | [`promotion-day.browser.ts`](../../tests/promotion-day.browser.ts) · [`promotion-chain.integration.ts`](../../tests/promotion-chain.integration.ts) · [`promotion-budget-arrangements.browser.ts`](../../tests/promotion-budget-arrangements.browser.ts) · [`promotion-status-correction.browser.ts`](../../tests/promotion-status-correction.browser.ts) · [`promotion-continuation.test.ts`](../../tests/promotion-continuation.test.ts) |

**改动后核对**　覆盖首次待定与投放暂停的差别、次日开放、同次转放量、批量失败、残留、更正和整轮预算。

过往验证见[推广复盘分栏与次日安排](../../handoff.md#推广复盘分栏与次日安排2026-12-25)。

## 10 后续开发

历史团队暂停只用于解释旧日期。新需求涉及平台写操作、自动停投或扩大报表权限时，先确认范围。
