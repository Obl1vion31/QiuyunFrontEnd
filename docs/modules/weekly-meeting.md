# 例会总览与周例会

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [前端 → 例会总览 → 周例会](https://qiuyun-frontend.vercel.app/business/meeting-review) |
| 源码核对 | 2026-12-27 · 周会、月会入口、会议版本和归档已上线 |
| 下一步 | 先按会议类型和版本状态判断能改什么 |

## 01 模块定位

团队在例会总览选择会议、准备材料、讨论结论和查看归档。周会逐帖看效果、决定下一步。月会安排下个月发什么，单独看[月例会与执行月计划](monthly-meeting.md)。

## 02 当前完成情况

总览可查草稿、定稿、版本历史及 PDF。周会支持自选区间、材料补录、逐帖对照、事项跟进与限时回溯。旧阶段复盘地址转到当前会议入口，历史快照保留。

## 03 功能结构

1. 新建周例会。默认截止开会前一天，不晚于上海昨天。首次默认最近 7 天，后续接上次截止日的次日。可自行调整，不要求周一开始。
2. 在准备区勾选推广候选。缺数据时点对应日期到原页补录。未选中但计入总量的推广同样需核对。非推广按到期情况补齐或注明不复盘。
3. 看本期结果、趋势与逐帖卡片，填写观察、行动和拟议安排。事项写清问题、方案和进度。保存草稿后可从总览续写。
4. 每场只有一份活动草稿。新会从 V0 开始，从定稿 V2 修订时首次保存建立 V3 草稿，反复保存和最终定稿沿用 V3。会前定稿保留会议材料和初步判断。会后定稿才落实次日安排和事项。要找当时的结论，从版本历史查看对应 PDF。

## 04 核心业务逻辑

- **推广**　按最后实际测试日判断完整测试轮次归属。仍在测试或只暂停的轮次先不纳入。放量看所选日期内的真实指标。同场同一阶段只出现一次，跨期总量不重复相加。
- **非推广**　按实际统计截止日纳入，同一原帖合成一张卡。第 7 天和第 15 天并排看，自定义节点单列。跳过保留原因，不当作零。
- **点击率**　按卡片对应日期的点击总量除以曝光总量。原始量缺失时按提示核对日期再手填。消耗等原始指标仍回原页修改。
- **会议对照**　每场算一个点，含本次最多四场。上一场取最新有效会后定稿。同场改了几版也只算一场。没有可比数据时不补零。

## 05 重要设计决策

假设 23 日会后定稿，安排从 24 日生效。补录 23 日实际数据时保留当天事实，来自例会的次日安排另有标记。后来修改会议文字不会再次执行一次投放。

## 06 数据与模块关联

读取[排期](operations-schedule.md)、[推广](promotion-review.md)和[非推广](non-promotion-review.md)的记录。跨月有原月计划的部分按原计划比较。初始草稿可刷新材料，修订版保留原指标、候选和区间。归档 PDF 生成失败可以重试，不撤销定稿。

## 07 权限与操作

前端员工与管理员都能按条件完成周会定稿。最新有效版本可开修订草稿，旧版只读。已会后定稿的安排和回溯仍在原生效日北京时间 05:00 锁定，按规则可继续修订文字。

### 次日自动会后定稿

从生效日 2026-12-28 起，已会前定稿的周会使用最近保存的讨论草稿，没有草稿时使用会前版。系统在北京时间次日 05 点这一小时内检查，06 点这一小时内补查。只处理当天到期的会议，记录真实完成时刻。未完成会前定稿的草稿、月会、已完成会后定稿的会议和以前的历史记录都跳过。

- 须有核心结论、下一步行动和每个仍需安排的推广活动的明确选择。相同活动只决定一次，已结束的测试轮次不用再选。观察、行动和补充分析可以留空。原有会前材料和事项校验继续有效。
- 整场一起生效。按固定生效日核对每一篇帖子的原日报、同日安排及后续事实。与日报相符时保留原记录并标明周会来源。有缺项、冲突或核对失败就保留草稿，推广决定和事项都不执行。
- 例会总览和推广帖每日复盘显示待处理周会。从「去补充」定位输入框，从「去核对」比较周会与日报。可以沿用日报，也可打开原记录更正后回到周会点「重新核对日报」。只有点「保存并完成会后定稿」并确认才会提交补齐的内容，单独保存草稿不会生效。
- 04:55 至 07:00 编辑中的标签页定时报告状态，仅供自动任务避让。连接中断或关闭后保护最多持续 90 秒。05:00 后新保存的草稿由人确认。并发写入重新核对会议版本，旧页面不能覆盖已定稿的内容。
- 手动、自动、补齐后定稿统一使用原有「查看 PDF」「下载」「更多」。标题进入会后版。PDF 失败单独重试。

回溯要求没有活动草稿。确认后保留被标失效的版本，按目标内容另开会前恢复草稿，重新会后定稿。事项已有后续变更时不能覆盖。月会确认和封存另按[月会权限](monthly-meeting.md#07-权限与操作)。

## 08 AI 与 JSON

会议版本把材料和结论保存为当时的快照。新旧版本兼容及 PDF 留存见[例会版本规则](../DECISIONS.md#例会编辑限时回溯与版本-pdf)。不得用当前实时数据补写已冻结结果。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 总览与准备 | [`meeting-review.astro`](../../src/pages/business/meeting-review.astro) · [`meeting-review.js`](../../src/scripts/meeting-review.js) · [`meeting-reviews.ts`](../../src/pages/api/meeting-reviews.ts) · [`meeting-readiness.ts`](../../src/db/meeting-readiness.ts) · [`meeting-weekly-material.ts`](../../src/db/meeting-weekly-material.ts) |
| 周会与事项 | [`BusinessWeeklyMeeting.tsx`](../../src/components/BusinessWeeklyMeeting.tsx) · [`WeeklyReviewCards.tsx`](../../src/components/WeeklyReviewCards.tsx) · [`MeetingIssueBoard.tsx`](../../src/components/MeetingIssueBoard.tsx) · [`meeting-discussion.ts`](../../src/db/meeting-discussion.ts) |
| 定稿、版本与安排 | [`meeting-finalization.ts`](../../src/db/meeting-finalization.ts) · [`meeting-version-workflow.ts`](../../src/db/meeting-version-workflow.ts) · [`meeting-version-rules.ts`](../../src/db/meeting-version-rules.ts) · [`meeting-decisions.ts`](../../src/db/meeting-decisions.ts) · [`meeting-decisions.ts`](../../src/pages/api/meeting-decisions.ts) |
| 自动定稿与补齐 | [定时任务](../../src/db/weekly-post-job.ts) · [逐帖核对](../../src/db/weekly-post-review.ts) · [缺项](../../src/db/weekly-post.ts) · [提示与入口](../../src/components/WeeklyPostNotice.tsx) · [验收](../../tests/weekly-post.browser.ts) |
| 归档 | [`MeetingPdfArchive.tsx`](../../src/components/MeetingPdfArchive.tsx) · [`meeting-pdf.ts`](../../src/db/meeting-pdf.ts) · [`meeting-pdf-render.tsx`](../../src/db/meeting-pdf-render.tsx) · [`pdf.ts`](../../src/pages/api/meeting-versions/%5Bid%5D/pdf.ts) |
| 会议与资料 | [会议详情](../../src/pages/api/meeting-reviews/%5Bid%5D.ts) · [周会材料](../../src/pages/api/meeting-reviews/%5Bid%5D/material.ts) · [附件](../../src/pages/api/meeting-attachments.ts) · [单个附件](../../src/pages/api/meeting-attachments/%5Bid%5D.ts) |
| 旧例会地址 | [页面跳转](../../src/pages/business/stage-review.astro) · [旧列表](../../src/pages/api/stage-reviews.ts) · [旧会议](../../src/pages/api/stage-reviews/%5Bid%5D.ts) |
| 测试 | [`meeting-weekly.test.ts`](../../tests/meeting-weekly.test.ts) · [`meeting-auto-rate.test.ts`](../../tests/meeting-auto-rate.test.ts) · [`meeting-finalization-permissions.browser.ts`](../../tests/meeting-finalization-permissions.browser.ts) · [`meeting-grace.browser.ts`](../../tests/meeting-grace.browser.ts) · [`meeting-pdf.test.ts`](../../tests/meeting-pdf.test.ts) |

**改动后核对**　区分会前与会后、员工与管理员、跨月与跨午夜、文字修订与实际安排。涉及 PDF 生成或打印共用组件时再查归档。

过往验证见[周会具体分类、实发归位与逐日仲裁](../../handoff.md#周会具体分类实发归位与逐日仲裁已发布2026-12-07)。

## 10 后续开发

后续新增逐帖指标时，先核对是否有真实原始量、能否跨版本比较，以及旧定稿缺字段时怎样展示。
