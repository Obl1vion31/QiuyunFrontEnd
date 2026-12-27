# 业务模块目录

**按工作找文档，按文档找代码。** 点第一列看这个模块怎样用，点右侧文件直接看实现。每份文档的「09 代码与测试入口」按操作列出页面、交互、数据读写和测试。最近版本与实际验证见[项目交接](../../handoff.md)。

[首页与公司管理](#首页与公司管理) · [规划与执行](#规划与执行) · [复盘与经营](#复盘与经营) · [系统设置与平台接入](#系统设置与平台接入) · [销售与客户来源](#销售与客户来源)

## 首页与公司管理

| 模块说明 | 要找的功能 | 开发文件举例 |
| --- | --- | --- |
| [首页与工作台入口](workspaces.md) | 总枢纽、三个部门、总工作台和无权限提示 | [`index.astro`](../../src/pages/index.astro) · [`WorkspaceHome.astro`](../../src/components/WorkspaceHome.astro) |
| [组织架构与人员](organization.md) | 公司组织图、人员名册、三个部门的岗位与协作 | [`organization.astro`](../../src/pages/organization.astro) · [`CompanyChart.astro`](../../src/components/CompanyChart.astro) |
| [登录与账号管理](accounts.md) | 登录、开户、改名、停用、重置与撤销登录 | [`login.astro`](../../src/pages/login.astro) · [`BusinessAccountManagement.astro`](../../src/components/BusinessAccountManagement.astro) |
| [产品管理](product-management.md) | 产品目录、母文档、班别、版本、老师补录和阅读版进度 | [`manage.astro`](../../src/pages/business/overview/manage.astro) · [`ProductCatalog.tsx`](../../src/components/products/ProductCatalog.tsx) |

## 规划与执行

| 模块说明 | 要找的功能 | 开发文件举例 |
| --- | --- | --- |
| [总周期规划](annual-plan.md) | 重要节点、硬推广、软推广、非推广和跨年安排 | [`annual-plan.astro`](../../src/pages/business/annual-plan.astro) · [`annual-board.js`](../../src/scripts/annual-board.js) |
| [排期管理与发布](operations-schedule.md) | 月历、提前排期、首轮、改期、发布登记和改帖 | [`operations-schedule.astro`](../../src/pages/business/operations-schedule.astro) · [`schedule-page.js`](../../src/scripts/schedule-page.js) |
| [工作台助手](workspace-assistant.md) | 跨月查帖、版本、业务历史和会议引用 | [`BusinessPostLookup.astro`](../../src/components/BusinessPostLookup.astro) · [`content-search.ts`](../../src/pages/api/content-search.ts) |

## 复盘与经营

| 模块说明 | 要找的功能 | 开发文件举例 |
| --- | --- | --- |
| [推广帖复盘](promotion-review.md) | 每日任务、测试、放量、预算和历史更正 | [`daily-promotion-review.astro`](../../src/pages/business/daily-promotion-review.astro) · [`promotion-daily-write.ts`](../../src/db/promotion-daily-write.ts) |
| [非推广复盘](non-promotion-review.md) | 普通节点、持续复盘、跳过与恢复、同类对照 | [`non-promotion-review.astro`](../../src/pages/business/non-promotion-review.astro) · [`non-promotion-plan.ts`](../../src/db/non-promotion-plan.ts) |
| [例会总览与周例会](weekly-meeting.md) | 会议准备、逐帖讨论、事项、版本与 PDF | [`meeting-review.astro`](../../src/pages/business/meeting-review.astro) · [`BusinessWeeklyMeeting.tsx`](../../src/components/BusinessWeeklyMeeting.tsx) |
| [月例会与执行月计划](monthly-meeting.md) | 月度复盘、跨月选帖、篇数与分周、确认和封存 | [`meeting-review.astro`](../../src/pages/business/meeting-review.astro) · [`MonthlyPlanEditor.tsx`](../../src/components/MonthlyPlanEditor.tsx) |
| [月度运营与私域来源](monthly-operations.md) | 发布、延期、投入、空跑、私域人数与成本 | [`monthly-operations.astro`](../../src/pages/business/monthly-operations.astro) · [`BusinessMonthlyOperations.tsx`](../../src/components/BusinessMonthlyOperations.tsx) |
| [绩效与报酬](performance.md) | 试算、逐帖核对、预算、协议、终审和历史 | [`performance.astro`](../../src/pages/business/performance.astro) · [`performance-calculation.ts`](../../src/db/performance-calculation.ts) |

## 系统设置与平台接入

| 模块说明 | 要找的功能 | 开发文件举例 |
| --- | --- | --- |
| [系统设置与排期待审](settings.md) | 使用说明、操作授权、提醒、申请和审核 | [`settings.astro`](../../src/pages/business/settings.astro) · [`schedule-approvals.ts`](../../src/db/schedule-approvals.ts) |
| [业务配置与帖子分类](content-config.md) | 帖子类型、默认运营类型和推广大类 | [`BusinessContentConfiguration.tsx`](../../src/components/BusinessContentConfiguration.tsx) · [`content-config.ts`](../../src/db/content-config.ts) |
| [聚光接入与报表](juguang.md) | 授权、连接、续期、报表预览与人工更正 | [`BusinessJuguangIntegration.astro`](../../src/components/BusinessJuguangIntegration.astro) · [`juguang-daily.ts`](../../src/integrations/juguang-daily.ts) |

## 销售与客户来源

| 模块说明 | 要找的功能 | 开发文件举例 |
| --- | --- | --- |
| [销售工作台与旧台账](sales.md) | 登记、核对来源、销售统计和企微客服后续方案 | [`sales.astro`](../../src/pages/business/sales.astro) · [`store.ts`](../../src/sales-trial/store.ts) |

## 文件放在哪里

```text
项目根目录
├── docs/
│   ├── README.md              全部文档的导航
│   ├── modules/               业务说明集中在这里
│   │   ├── README.md          本页，按模块查代码
│   │   ├── annual-plan.md     总周期规划
│   │   └── …                  其他模块见上表
│   ├── DECISIONS.md           跨模块规则
│   ├── DESIGN.md              通用交互与视觉
│   └── ROADMAP.md             方向和优先级
├── src/
│   ├── pages/                 页面和 api/ 下的接口
│   ├── components/            组件
│   ├── scripts/               浏览器交互
│   ├── db/                    业务规则与数据读写
│   ├── auth/                  登录和权限
│   ├── data/                  名称、结构和默认资料
│   ├── integrations/          平台接入
│   ├── sales-trial/           销售台账与浏览器存储
│   └── styles/                样式
├── tests/                     测试用例和检查选择
└── handoff.md                 最近交付、核对结果和待办
```

同一页面可以承载多项业务。例如 `meeting-review.astro` 里查逐帖复盘看[周会代码](weekly-meeting.md#09-代码与测试入口)，查「新增月计划」看[月会代码](monthly-meeting.md#09-代码与测试入口)。反过来，拿到一个文件名时，在 `docs/modules/` 内搜索文件名就能看到引用它的模块。

- **跨模块操作**　[节点和时间安排](annual-plan.md#03-功能结构) → [提前排期](operations-schedule.md#03-功能结构) → [月会分周](monthly-meeting.md#04-核心业务逻辑) → [首轮排期](operations-schedule.md#首轮排期和后续调整)。[排期待审](settings.md#排期待审)在排期管理里处理。
- **共用页面**　总工作台的产品、架构、名册、账号共用管理入口。销售和中端的组织页都查[组织架构与人员](organization.md#03-功能结构)。产品时间线、经营报告仍在筹备，见[路线图](../ROADMAP.md)。
- **维护位置**　模块说明固定放在 `docs/modules/`。源码目录的 README 只解释目录职责，`src/pages/` 下不放说明文档，避免生成网页。部署、备份、数据库及共享界面从[项目文档](../README.md)查阅。

## 怎样沿用这份模板

以[产品管理](product-management.md)为例。开头写清业务入口、最近一次核对时间和下一步。下面按接手人要解决的问题写，按需取舍。没有 AI 或导入功能时可以省略第 08 节。

| 示例章节 | 换成其他模块时要回答的问题 |
| --- | --- |
| [01 模块定位](product-management.md#01-模块定位) | 谁来用？要完成什么事？有分歧时以哪份记录为准？ |
| [02 当前完成情况](product-management.md#02-当前完成情况) | 哪些已上线、只做了入口、还在讨论或暂缓？ |
| [03 功能结构](product-management.md#03-功能结构) | 打开哪个页面，按什么顺序做，在哪一步填什么？ |
| [04 核心业务逻辑](product-management.md#04-核心业务逻辑) | 如何判断、计算和处理例外？用一个常见情形带着算一遍。 |
| [05 重要设计决策](product-management.md#05-重要设计决策) | 当时为什么这样定？换一种做法会有什么影响？ |
| [06 数据与模块关联](product-management.md#06-数据与模块关联) | 数据由谁维护？改一次会影响哪里？哪些值独立保留？ |
| [07 权限与操作](product-management.md#07-权限与操作) | 谁能看、谁能改？什么时候生效？改错如何恢复？ |
| [08 AI 与 JSON](product-management.md#08-ai-与-json) | 哪些内容可以交给 AI？导入会改什么？哪些内容要由人核对？ |
| [09 代码与测试入口](product-management.md#09-代码与测试入口) | 改某项功能从哪些文件开始？怎么验证？上次验证到了哪里？ |
| [10 后续开发](product-management.md#10-后续开发) | 下次从哪一步接手？哪些结论还要确认？ |

示例只用公开信息、脱敏内容或明确注明的假设。真实业务明细、原件、密钥和测试材料按[项目文档保存约定](../README.md#维护约定)处理。
