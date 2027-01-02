# 绩效与报酬

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [前端 → 绩效与报酬](https://qiuyun-frontend.vercel.app/business/performance) |
| 源码核对 | 2026-12-27 · 按人按月试算、逐项确认、月末终审和历史版本可用 |
| 下一步 | 有差异先查归属月份、原帖子和当时生效的规则 |

## 01 模块定位

运营人员查看自己的试算，主管按帖子核对延期、投放预算和效果。需要区分当前试算、已确认版本以及按协议确定的实付。

## 02 当前完成情况

默认看本月试算。打开「帖子明细」可展开延期核对、投放预算和帖子效果，进入详情查看原始依据、同类旧帖和协议记录。月度确认保留当时的计算规则和金额。

## 03 功能结构

1. 核对人员、月份和当前版本。找不到未发的帖子时先看待交付。
2. 打开延期明细，逐日看实际超过时长、填写的原因和主管归属。
3. 在预算明细对照每轮测试及适用的整帖预算。详情查整段实际花费和是否已经处理超支。
4. 核对效果对照样本。结果正确可在行内确认，需要调整时进详情留理由。月份结束后再确认整月结果。

## 04 核心业务逻辑

### 归属哪个月

| 项目 | 核对依据 |
| --- | --- |
| 延期 | 整笔归上海实发月。该月已终审才补登记时，在补登月单列，仍用真实实发时间计算 |
| 推广效果与超支 | 正常结束或淘汰后，按最后付费阶段结束日归月。进行中看进度 |
| 试算与实付 | 试算用对应规则版本，实付看已生效协议。旧终审保留当时的规则、来源、调整和金额 |

### 怎样核对金额

达标试算的基础服务费、推广、非推广三部分分别为 4,000、2,000 和 1,000 元。实发超过应发时间加两小时进入首档，此后按连续 24 小时分档。每档 200 元，仅运营归属计扣。未填归属标明待核实。例如两档中一档是运营原因，另一档是需求原因，延期试扣 200 元。

推广用整段实际消耗与留资看成本。非推广看点击率及 3 秒阅读率。先找月初最近三个完整月内的可比记录。单篇缺对照时跳过，整类无基准按 1.0 试算。

## 05 重要设计决策

更正预算后，未确认绩效按整轮测试的累计花费与同一个上限比较。已确认月份保留原结果。同一笔消耗可能同时超过测试和整帖上限，重叠部分只计算一次。没有扣款决定时先按 0 元试算。主管保存决定后才影响试算，最多扣尚未计入的实际超支。

## 06 数据与模块关联

[排期](operations-schedule.md)提供时间和原逐日原因。[推广](promotion-review.md)提供预算、阶段和花费。[非推广](non-promotion-review.md)提供可比样本。[月度运营](monthly-operations.md)按日看消耗，因此某月的投放合计与本月结束的推广整段花费可能不同。

## 07 权限与操作

员工仅能看本人。前端主管或总管理员按权限核对归属、预算决定、协议与终审。原填写保留。依据变化重新核对，更正已核算的结果要能查看旧版本，不能再结一遍同一笔。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 页面与操作 | [`performance.astro`](../../src/pages/business/performance.astro) · [`BusinessPerformance.tsx`](../../src/components/BusinessPerformance.tsx) · [`business-performance.css`](../../src/styles/business-performance.css) · [`performance.ts`](../../src/pages/api/performance.ts) |
| 试算与对照 | [`performance-calculation.ts`](../../src/db/performance-calculation.ts) · [`performance-grade-rules.ts`](../../src/db/performance-grade-rules.ts) · [`performance-source.ts`](../../src/db/performance-source.ts) |
| 延期与预算 | [`performance-delay.ts`](../../src/db/performance-delay.ts) · [`performance-delay-review.ts`](../../src/db/performance-delay-review.ts) · [`promotion-budget.ts`](../../src/db/promotion-budget.ts) |
| 确认与历史 | [`performance.ts`](../../src/db/performance.ts) · [`performance-review-state.ts`](../../src/db/performance-review-state.ts) · [`performance-schema.ts`](../../src/db/performance-schema.ts) |
| 测试 | [`performance-calculation.test.ts`](../../tests/performance-calculation.test.ts) · [`performance-delay-review.test.ts`](../../tests/performance-delay-review.test.ts) · [`performance-budget.browser.ts`](../../tests/performance-budget.browser.ts) · [`performance-history.browser.ts`](../../tests/performance-history.browser.ts) · [`performance-integration.test.ts`](../../tests/performance-integration.test.ts) |

**改动后核对**　核对本人和他人范围、跨月补登、缺样本、同笔超支、终审前来源变化和旧版回看。

过往验证见[绩效默认试算与月度确认](../../handoff.md#绩效默认试算与月度确认已发布2026-12-11)。

## 10 后续开发

调整算法前核对当时生效的规则。保留试运行月、旧协议与已确认版本的显示。详细归属及历史例外见[跨模块核算规则](../DECISIONS.md#绩效与报酬)。
