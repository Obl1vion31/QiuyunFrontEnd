# 月度运营与私域来源

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [前端 → 月度运营](https://qiuyun-frontend.vercel.app/business/monthly-operations) |
| 源码核对 | 2026-12-27 · 月度看板、下钻明细、私域人数录入和成本对比已上线 |
| 下一步 | 看成本前先核对费用发生月和人数的来源月份 |

## 01 模块定位

运营和主管在同一张月报核对三件事。这个月该发的有没有发，推广花了多少，新增的意向和成交来自哪里。

## 02 当前完成情况

可以切换月份、看发布和投入明细、按原因核对延期、记录私域来源及查看成本趋势。月中能看当期数据，完整自然月之间才比较环比。

## 03 功能结构

1. 选月份。先对照本月应发和实发，再打开明细看改期、跨月和未登记。
2. 看推广投入时展开学科和帖子分类，核对实际消耗及测试空跑。
3. 打开「私域来源与成本」。本月推广按学科和推广大类填写。往月带来的后续意向或成交要选具体来源月份。非推广帖、老客续费和老生转介绍分开。
4. 核对并保存。移除有数值的记录需要确认，填了 0 也算有值。真实投放产生的行仍会保留。

## 04 核心业务逻辑

### 执行和投入

- 按上海自然月统计。每个版本排期各算一次任务。应发看最新应发日，实发看登记的实发日。延期率的分母是本月应发且已经登记发布的数量，尚未登记不当作已延期。
- 运营延期看主管有效的逐日判断。有一天归运营，整帖计一次运营延期。依据变化、尚未判定的单列。不能用员工自述代替主管结论。
- 消耗跟着投放数据日走，包含暂停、待定和残留的真实消耗。明确测试淘汰的失败轮次才计测试空跑。放量淘汰不能倒推测试失败，未花的预算不计消耗。

### 私域人数与成本

假设 12 月推广带来的学生，1 月才确定有意向。1 月在「往月推广后续」选上年 12 月，填新增意向。原月费用不移动，1 月不再记一次私域增加。

本月推广的三项私域成本分别用当月已登记推广总消耗除以本月推广对应人数。往月后续和非推广人数不计入分母。未知留空，真实零填 0。分母为 0 显示「—」。费用确认为零且人数为正时成本为零，尚未登记费用不能补零。

## 05 重要设计决策

发生月反映本月做成了什么，来源月说明客户从哪一期推广过来。分开记录才能避免用本月花费计算往月带来的成交。重复咨询同一课程不重复计意向，人数由录入人核实。

## 06 数据与模块关联

发布来自[排期](operations-schedule.md)，消耗来自[推广日度](promotion-review.md)，大类来自[业务配置](content-config.md)。[销售旧台账](sales.md)不会自动写入这里。月会封存前读最新结果，封存后保留当时材料。

## 07 权限与操作

前端员工和管理员能看数据、维护人数。只有管理员能更正费用归属。保存时会核对读取时的版本，发现已有新数据时先重读，不用旧表单覆盖其他月份的分配。

## 08 AI 与 JSON

私域来源保存在第 3 版结构里，兼容第 2 版和原始总计。不可把按月拆开的记录用旧格式覆盖。没有客户名单导入或自动去重。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 看板和查询 | [`monthly-operations.astro`](../../src/pages/business/monthly-operations.astro) · [`BusinessMonthlyOperations.tsx`](../../src/components/BusinessMonthlyOperations.tsx) · [`monthly-operations.ts`](../../src/pages/api/monthly-operations.ts) · [`monthly-workspace.ts`](../../src/db/monthly-workspace.ts) · [`monthly-operations.ts`](../../src/db/monthly-operations.ts) |
| 发布执行 | [`ScheduleExecutionSummary.tsx`](../../src/components/ScheduleExecutionSummary.tsx) · [`schedule-history.ts`](../../src/db/schedule-history.ts) · [`performance-delay-reviews-read.ts`](../../src/db/performance-delay-reviews-read.ts) |
| 私域与成本 | [`PrivateSourceEditor.tsx`](../../src/components/PrivateSourceEditor.tsx) · [`PrivateSourceResults.tsx`](../../src/components/PrivateSourceResults.tsx) · [`monthly-private-data.ts`](../../src/pages/api/monthly-private-data.ts) · [`monthly-private-sources.ts`](../../src/db/monthly-private-sources.ts) · [`monthly-private.ts`](../../src/db/monthly-private.ts) |
| 测试 | [`monthly-operations.test.ts`](../../tests/monthly-operations.test.ts) · [`monthly-operations.browser.ts`](../../tests/monthly-operations.browser.ts) · [`monthly-delay.browser.ts`](../../tests/monthly-delay.browser.ts) · [`private-source-months.integration.ts`](../../tests/private-source-months.integration.ts) · [`private-sources-missing.browser.ts`](../../tests/private-sources-missing.browser.ts) |

**改动后核对**　核对跨月发布、三种延期归属、测试淘汰与放量淘汰、来源跨年、空值和零、旧月会冻结结果。

过往验证见[私域来源按具体月份记录](../../handoff.md#私域来源按具体月份记录已发布2026-12-07)。

## 10 后续开发

是否接入销售来源需另行确认。新增渠道前先说清发生月、来源月和成本分母，避免改变旧月份的统计含义。
