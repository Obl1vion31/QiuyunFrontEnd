# 总周期规划

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [前端 → 总周期规划](https://qiuyun-frontend.vercel.app/business/annual-plan) |
| 源码核对 | 2026-12-27 · 14 个月年表、重要节点、提前排期和版本管理已上线 |
| 下一步 | 查跨年安排先看实际日期，再看所在年表 |

## 01 模块定位

运营先按学科决定什么时候推广、什么时候发非推广内容，再为确定了日期的帖子提前排期。看推广投入用上方学科总览，改某个帖集用下方规划行。

## 02 当前完成情况

每门学科分别汇总，推广与非推广分两行。点「推广」展开硬推广和软推广，点击其中的时间条看对应明细。点击月份查看与该月相交的启用项目。学科内省去重复的学科前缀，详情保留原名。

## 03 功能结构

1. 选年份和学科。硬推广从「新建硬推广」进入，选整门产品或指定班别，可以多选，也能先排时间、以后补关联。选产品后按产品命名。
2. 软推广按学科引流，例如推广讲义帖、面试课真题。非推广另列。软推广和非推广默认用帖子类型命名，可另填行名。旧名称保留，帖集标记只显示一次。
3. 在一行中添加时间、投放方式和备注。投放方式可选「投放方式待定」「全程付费」「先付费后看自然流」。最后一种要选最后付费日，次日开始观察。非推广只选时间。
4. 在学科的「重要节点」记录通知、报名、考试或出分日期及官方来源。打开节点可选多次安排，也可以从某次安排反选多个节点。改期保留关联，解除关联不移动帖子。
5. 日期确定后用「提前排期」逐篇指定日期和运营类型。SOP 在行详情里维护，只存 HTTP 或 HTTPS 链接，可以存多条。

## 04 核心业务逻辑

### 怎么读时间

- 每张表从所选年份的上一年 12 月到下一年 1 月，按实际日期显示有交集的安排。例如从 12 月 20 日推广到次年 4 月 30 日，只填一次。两个年表上打开都能看到完整起止日。与当前画面无关的旧安排留在原表查看。
- 起止日都计算在内，同一天只算一天。同一行的安排不能重叠。月初是前 5 天，上旬是 1—10 日，中旬是 11—20 日，下旬从 21 日到月底，月末是最后 5 天。快捷选择可重叠。旧半月分别为 1—15 日、16 日至月底。
- 选大致时间时保留「下旬」等字样，日历不把推算日期标成已选。开始和结束都精确到日后才显示总天数。虚线表示预计，斜纹表示自然流观察。学科的本年付费天数只算当年，软硬推广同一天付费只计一天。

### 跨年怎样合并和复制

同学科、推广类别、帖子类型和项目名的安排跨年放在一行。硬推广还要比较产品与班别，整门课程和指定班别分开。每份规划的日期、状态、SOP、备注和历史仍各自保存。同年同分区的行名唯一，硬推广重名但对象不同会补上产品或班别。合并行先按日期选中要改的那份。

复制年度时按年平移完整日期、投放阶段、产品和班别。给旧规划追加时间时按正在看的年表校验。跨年安排只复制一次，完全超出建档年表的独立安排按实际年份处理。目标已有的说明和安排优先，只补缺少的日期。新项目带入启停、备注和 SOP，从 V0 开始。重复复制不会重复创建。

## 05 重要设计决策

把「考试发生在哪天」和「决定哪天发帖」分开。例如「第一时间解析」同一次安排可以关联两场 STEP 考试。关联两场考试不会自动生成两篇帖子。

## 06 数据与模块关联

[产品管理](product-management.md)提供未删除产品生效版中的选课信息，未上线产品也可选。[业务配置](content-config.md)维护帖子类型。新[月计划](monthly-meeting.md#04-核心业务逻辑)按执行月带入项目，已有提前排期优先占用名额。

## 07 权限与操作

员工和管理员可新增、编辑、复制、恢复和暂停。拖行首六点在同学科同组排序，松手保存，每年独立且不增加规划版本。只有一行时也能拖到暂停区或垃圾桶。新建从 V0 开始，实际修改才追加版本，恢复旧版也会生成新版。

- **只删一次时间安排**　在对应日期旁点「删除」。其他安排仍在。
- **暂时不用**　拖到暂停区或按 P，5 秒内可撤销，之后从「查看已停用」重新启用。暂停后退出汇总。
- **永久删除整份规划**　仅管理员可用垃圾桶或 Delete，确认后删除该规划及版本。已有提前排期、月会和排期保留，相关帖子显示「原规划已删除」。没有安排帖子的 0 篇记录不单列。重建同名项目不会自动接回旧记录。

## 08 AI 与 JSON

历史规划的版本数据包含规划行、时间和链接。读取或恢复旧格式时要兼容 v2、v3 的半月记录和 v4 的精确日期及产品班别。初始化档案从 V0 开始，真实调整保留后续历史。规划版本和帖子版本独立编号。复制与普通保存共用同一套写入保护。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 年表与时间条 | [`annual-plan.astro`](../../src/pages/business/annual-plan.astro) · [`annual-board.js`](../../src/scripts/annual-board.js) · [`annual-plan.ts`](../../src/scripts/annual-plan.ts) · [`annual-timeline.css`](../../src/styles/annual-timeline.css) |
| 日期和项目识别 | [`annual-plan-rules.mjs`](../../src/db/annual-plan-rules.mjs) · [`annual-project.ts`](../../src/db/annual-project.ts) · [`annual-products.ts`](../../src/db/annual-products.ts) · [`annual-plan-storage.ts`](../../src/db/annual-plan-storage.ts) |
| 节点与提前排期 | [`exam-events.ts`](../../src/pages/api/exam-events.ts) · [`exam-events.ts`](../../src/db/exam-events.ts) · [`schedule-bookings.ts`](../../src/db/schedule-bookings.ts) |
| 行、版本与恢复 | [`operations-annual-plans.ts`](../../src/pages/api/operations-annual-plans.ts) · [`[id].ts`](../../src/pages/api/operations-annual-plans/%5Bid%5D.ts) · [`restore.ts`](../../src/pages/api/operations-annual-plans/%5Bid%5D/restore.ts) · [`annual-plan.ts`](../../src/db/annual-plan.ts) |
| 复制与排序 | [`annual-copy.ts`](../../src/db/annual-copy.ts) · [`annual-plan-order.ts`](../../src/db/annual-plan-order.ts) · [`annual-plan-order.ts`](../../src/scripts/annual-plan-order.ts) |
| 年度操作 | [年度说明](../../src/pages/api/operations-annual-plans/year/%5Byear%5D.ts) · [复制年度](../../src/pages/api/operations-annual-plans/year/%5Byear%5D/copy.ts) · [排序](../../src/pages/api/operations-annual-plans/year/%5Byear%5D/order.ts) |
| 历史版本 | [版本列表](../../src/pages/api/operations-annual-plans/%5Bid%5D/versions/index.ts) · [指定版本](../../src/pages/api/operations-annual-plans/%5Bid%5D/versions/%5BversionNumber%5D.ts) |
| 测试 | [`annual-plan.test.mjs`](../../tests/annual-plan.test.mjs) · [`annual-project.test.ts`](../../tests/annual-project.test.ts) · [`annual-plan.browser.ts`](../../tests/annual-plan.browser.ts) · [`annual-references.browser.ts`](../../tests/annual-references.browser.ts) |

**改动后核对**　用同一条跨年安排在两张表核对起止日、重复复制、不同班别、节点双向关联及删除后的月会引用。另查旧版日期恢复和保存后停留位置。

过往验证见[总周期规划、重要节点与提前排期](../../handoff.md#总周期规划重要节点与提前排期2026-12-26)。

## 10 后续开发

发帖频率和 SOP 自动拆帖暂缓。招生与负责人属于后续产品时间线讨论，见[路线图](../ROADMAP.md#下一步)。
