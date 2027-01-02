# 排期管理与发布

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [前端 → 排期管理](https://qiuyun-frontend.vercel.app/business/operations-schedule) |
| 源码核对 | 2027-01-02 · 月历、时间轴台账、排期待审和发布登记已开放 |
| 下一步 | 先确认目标月是否已确认预排期，再决定走哪个入口 |

## 01 模块定位

运营把月会商定的篇数落实为具体帖子和发布时间。核对一篇内容时要分清原帖、改了几次、这一次安排在哪天发。

## 02 当前完成情况

默认打开月历。时间轴台账适合跨月找待办。可以按本月、待发、已发和推广情况找帖。右侧详情里看版本、实际发布、推广记录、延期说明和业务历史。

## 03 功能结构

| 现在要做什么 | 怎么操作 |
| --- | --- |
| 月会还没确定，已有具体日期 | 在目标月点「提前排期」或日历日期。也可以在已确认月份点「新做帖」后选择「提前排期」。每篇只占一次目标月名额 |
| 已确认预排期 | 从「待补全」补齐已有安排，或把新做帖加到本月。核对计划来源、学科、分类、运营类型、日期和时刻 |
| 调整未发布的帖子 | 拖到空日期保留时刻。同日已有帖子可加入或对换。键盘可用详情内「移动／对换」 |
| 实际发布 | 登记发布时间、小红书链接和项目文档。要同步朋友圈的首次登记逐项确认朋友圈和对应需求。第一次发非推广即时帖要补齐截止日 |
| 已发内容有新版本 | 从最新有效且已登记实发的版本创建改帖，填写具体改动说明。重新发帖也要新建版本 |

### 首轮排期和后续调整

[月会](monthly-meeting.md#07-权限与操作)确认预排期后，团队保存首轮安排并提交核对。提交后仍能调整。原计划周内微调免填原因，跨周要填原因。管理员定稿形成当月排期 V0。之后新增、改动或取消都要写明原因。2026 年 10 月及以前按历史月处理，不补造确认记录。

## 04 核心业务逻辑

- **版本**　首版 V0，改帖编号按全部历史递增。取消新版后，上一有效已发版可再次发起改帖，取消的编号不复用，也不会恢复原投放阶段。月排期 V0 另指整个月的定稿。
- **日期**　上海时间精确到分钟。未发布按应发日展示，登记后按实发日展示。假设 1 月 31 日应发、2 月 1 日实发，日历会在 2 月找到这篇，原应发时间仍用于核对延期。保存跨月实发后保留当前月份并提示跳转。
- **提醒**　最新应发时间满 2 小时仍未登记会提醒。延期计算看实际发布时间，登记操作时间另外保留。改期后清理不适用的旧原因，改期本身留在业务历史。补记需求时间不会改变应发时间。
- **发布资料**　新建时可暂缺项目文档，首次登记要填。允许登记未来的发布时间，保存即显示已发送，延期待实际时间到达后计算。新登记必须有帖子链接，已保存的链接不能清空。
- **改期**　普通改期和应发满两小时仍未登记的改期都默认直接保存。是否开放按员工账号判断，原因要求沿用所在月份的阶段。

### 同一篇帖子要不要新建版本

- 只修正资料或应发时间时编辑排期。内容有实质改动才从最新有效的已发版「创建改帖」，在「具体改动说明」写改哪里、为什么改、希望达到什么效果。
- 已经登记未来发布时间的版本按已登记处理。排期、内容和版本分别保存，历史排期没有明确关联时不按同名补关联。
- 一个版本只用一个发布链接。填错时更正整个版本，已保存的复盘和原始来源保留。已有关联推广转非推广时须说明原因并确认影响，原活动和已存日度保留。

## 05 重要设计决策

提前排期只约好日期。补全前不创建内容版本，也不产生延期、绩效或复盘。对换必须同时保存两边，避免改完第一篇却漏掉第二篇。

## 06 数据与模块关联

四种运营类型见[业务配置](content-config.md)。新登记从小红书发布链接识别笔记 ID。已发布旧帖同时缺发布链接和笔记 ID 时，详情注明「该帖为早期历史记录，未记录发布链接和笔记 ID」，不提供复制或跳转。未发布的排期不显示这个备注。旧帖只有 ID 时，点帖名可复制历史笔记 ID，详情说明未记录链接，不生成跳转。优先用旧版本自己登记的 ID，只有原版可使用早期未分版本的记录。两项都没有时不显示这条说明。实发后按类型进入[推广](promotion-review.md)或[非推广](non-promotion-review.md)复盘。排期与[助手](workspace-assistant.md)共用业务历史。[月度运营](monthly-operations.md)按应发和实发分别归月。

## 07 权限与操作

员工按有效授权保存。需要审核的申请在通过前保留原排期，团队和个人的入口见[排期待审](settings.md#排期待审)。更正已有实发时间必须填写原因，涉及投放时先核对受影响记录。管理员只能取消尚未登记实发的排期，必须填写原因。取消后历史和版本保留，相关待审申请失效。不要用删除年度规划代替取消帖子。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 月历和操作 | [`operations-schedule.astro`](../../src/pages/business/operations-schedule.astro) · [`schedule-page.js`](../../src/scripts/schedule-page.js) · [`operations-workflow.ts`](../../src/scripts/operations-workflow.ts) · [`schedule-panel.css`](../../src/styles/schedule-panel.css) |
| 提前排期与首轮 | [`ScheduleBookingSheet.astro`](../../src/components/ScheduleBookingSheet.astro) · [`schedule-bookings.ts`](../../src/pages/api/schedule-bookings.ts) · [`schedule-bookings.ts`](../../src/db/schedule-bookings.ts) · [`monthly-arrangement.ts`](../../src/db/monthly-arrangement.ts) · [`schedule-baseline.ts`](../../src/db/schedule-baseline.ts) |
| 帖子与改帖 | [`operations-content.ts`](../../src/pages/api/operations-content.ts) · [`[id].ts`](../../src/pages/api/operations-content/%5Bid%5D.ts) · [`revisions.ts`](../../src/pages/api/operations-content/versions/%5BsourceVersionId%5D/revisions.ts) · [`schedule-workflow.ts`](../../src/db/schedule-workflow.ts) · [`schedule-edit-policy.ts`](../../src/db/schedule-edit-policy.ts) |
| 发布和笔记链接 | [`publication.ts`](../../src/pages/api/operations-content/%5Bid%5D/publication.ts) · [`publication-workflow.ts`](../../src/db/publication-workflow.ts) · [`publication-note-link.ts`](../../src/db/publication-note-link.ts) · [`note-identities.ts`](../../src/db/note-identities.ts) |
| 改期、延期和历史 | [`schedule-placement.ts`](../../src/db/schedule-placement.ts) · [`schedule-delay-periods.ts`](../../src/db/schedule-delay-periods.ts) · [`schedule-business-history-read.ts`](../../src/db/schedule-business-history-read.ts) · [`schedule-dependency.ts`](../../src/db/schedule-dependency.ts) |
| 单篇排期 | [业务记录](../../src/pages/api/operations-content/%5Bid%5D/workflow.ts) · [移动对换](../../src/pages/api/operations-content/%5Bid%5D/placement.ts) · [延期原因](../../src/pages/api/operations-content/%5Bid%5D/delay-reasons.ts) |
| 旧预约写入（已停用） | [预约](../../src/pages/api/operations-content/%5Bid%5D/publication-reservations.ts) · [处理预约](../../src/pages/api/operations-content/%5Bid%5D/publication-reservations/%5BreservationId%5D.ts) |
| 测试 | [`schedule-booking.browser.ts`](../../tests/schedule-booking.browser.ts) · [`schedule-panel.browser.ts`](../../tests/schedule-panel.browser.ts) · [`schedule-placement.integration.ts`](../../tests/schedule-placement.integration.ts) · [`schedule-revision-gate.integration.ts`](../../tests/schedule-revision-gate.integration.ts) · [`publication.browser.ts`](../../tests/publication.browser.ts) · [`schedule-v0.browser.ts`](../../tests/schedule-v0.browser.ts) |

**改动后核对**　从提前排期走到补全，验证名额只用一次。再查跨月发布、链接更正、对换、取消后改帖编号、改期原因及月会原计划是否保留。

过往验证见[开放过去应发时间的补排期](../../handoff.md#开放过去应发时间的补排期已发布2026-12-09)。

## 10 后续开发

旧预约仅保留历史。扩展排期时先核对确认前、首轮、已定稿和历史月四种状态，再查受影响的复盘、绩效与[执行月计划](monthly-meeting.md)。
