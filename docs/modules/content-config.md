# 业务配置与帖子分类

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [系统设置 → 业务配置](https://qiuyun-frontend.vercel.app/business/settings?view=business) |
| 源码核对 | 2026-12-27 · 按学科新增、改名、组内排序和默认值维护已上线 |
| 下一步 | 调整前先判断是改名字、改新帖默认值，还是更正费用归属 |

## 01 模块定位

管理员在「系统设置 → 业务配置」统一维护可选项。运营人员在总周期规划和排期里选用这些内容。

## 02 当前完成情况

同一学科有「帖子类型」和「推广大类」两张表。前者决定帖子怎样归类和新建时带出什么，后者决定投放费用在月度统计里归到哪里。

## 03 功能结构

1. 先选学科，再选「帖子类型」或「推广大类」。
2. 维护帖子类型时填名称和默认运营类型。推广组再核对推广大类。非推广类型不要求填推广大类。
3. 推广大类可新增、改名或排序。帖子类型在组内拖动调整顺序。要改变默认运营类型，打开编辑，不用拖动来跨组。
4. 保存后用同一学科新建帖子核对带入值。遇到配置已更新的提示，先核对最新配置。

## 04 核心业务逻辑

| 想决定什么 | 选择依据 |
| --- | --- |
| 总周期规划怎样归组 | 硬推广卖产品，软推广给学科引流。推广讲义帖和面试课真题属于软推广。非推广另列 |
| 新做帖走哪套复盘 | 推广组为纯推广、推广后持续复盘帖。非推广组为非推广常规、非推广即时 |
| 费用计入哪一类 | 内置课程、讲义、模考、真题、临时。真实推广未指定归属时计入本学科「临时」，真实零消耗也保留 |

例如「推广讲义帖」在年度表里是软推广，在日度统计中按其推广大类归集。调整新帖默认值不会改写已明确选过的运营类型，改帖继承原帖设置。

## 05 重要设计决策

名称和排序可以改，原记录按固定编号关联。这样改名后往期数据仍能找到。隐藏非推广类型的费用字段时，也要保留过去真实投放用过的归属。

## 06 数据与模块关联

[总周期规划](annual-plan.md)读取规划分组及帖集名称。[排期](operations-schedule.md)读取默认值。[月度运营](monthly-operations.md)按推广大类汇总。更正归属会重算当前和往月实时消耗与成本，不会搬动已录私域人数，也不会改写旧定稿和 PDF。

## 07 权限与操作

只有前端主管和总管理员能读写配置。保存时核对同学科名称、归属引用和版本。日常复盘页用于登记实际结果，分类统一在这里维护。

## 08 AI 与 JSON

系统按学科保存配置、修订号和修改历史。JSON 是内部保存格式，管理员通过表单维护，无需手工编辑数据文件。旧分类、旧费用归属的写入入口均已停用。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 页面与表格 | [`settings.astro`](../../src/pages/business/settings.astro) · [`BusinessContentConfiguration.tsx`](../../src/components/BusinessContentConfiguration.tsx) · [`ContentConfigurationTable.tsx`](../../src/components/ContentConfigurationTable.tsx) · [`content-configuration.css`](../../src/styles/content-configuration.css) |
| 配置与保存 | [`content-config.ts`](../../src/pages/api/business-settings/content-config.ts) · [`content-config.ts`](../../src/db/content-config.ts) · [`content-config-values.ts`](../../src/db/content-config-values.ts) |
| 新帖默认与职能 | [`operation-types.ts`](../../src/db/operation-types.ts) · [`operation-setup.ts`](../../src/db/operation-setup.ts) · [`content-roles.ts`](../../src/db/content-roles.ts) |
| 旧入口（已停用） | [类型](../../src/pages/api/taxonomy.ts) · [费用归属](../../src/pages/api/monthly-cost-mapping.ts) · [分类规则](../../src/pages/api/business-settings/category-policies.ts) · [旧阶段规则](../../src/pages/api/stage-reviews/category-policies.ts) |
| 测试 | [`content-config-drag.browser.ts`](../../tests/content-config-drag.browser.ts) · [`settings-taxonomy-retest.test.ts`](../../tests/settings-taxonomy-retest.test.ts) · [`settings-taxonomy-retest.browser.ts`](../../tests/settings-taxonomy-retest.browser.ts) · [`operation-defaults.test.ts`](../../tests/operation-defaults.test.ts) · [`private-categories-annual-order.browser.ts`](../../tests/private-categories-annual-order.browser.ts) |

**改动后核对**　在同一学科核对重名、组内拖动、默认值和手动覆盖，再查旧排期、实际费用归属与私域人数。

过往验证见[业务配置分组与手柄排序](../../handoff.md#业务配置分组与手柄排序已发布2026-11-08)。

## 10 后续开发

新增类别先确认是内容名称还是费用用途。新增后核对规划、排期、复盘和月度统计，避免靠改显示名改变历史身份。
