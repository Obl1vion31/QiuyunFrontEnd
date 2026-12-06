# `src/components/` 组件

本目录存放需要复用或具有独立交互逻辑的界面组件。

## 当前文件

`OrganizationWorkspace.astro`组织岗位、人员与单个编辑Sheet；`OrganizationMemberRow.astro`复用SSR与保存后的人员行。局部视图和保存由`src/scripts/organization.ts`接入，沿用共享标题、操作组、表单、确认及退出动画。

- `SiteIcons.astro`：首页、登录和全部业务页的共享站点图标引用；资源源文件位于 `public/images/brand/`。
- `QiuyunMark.tsx` 与同名CSS Module：Astro／React共用的静态网页品牌图形，36px常规／24px页脚，深底浅色底板或浅底透明，不单独创建客户端岛。
- `ContentTunnel.tsx`：首页 React Island，负责滚动进度、封面循环、流程状态和首屏结构。
- `ContentTunnel.module.css`：负责 Hero 的封面纵深、统一遮罩、信息排版、流程轨道和响应式样式。
- `BusinessConsoleSidebar.astro`：业务控制台共享导航，负责 Quiet Operations 视觉、持久化跨页切换、即时选择反馈及受控预取。
- `BusinessNavigationLoading.astro`：共享切页细线、慢请求提示与辅助技术公告，不复制Toolbar或业务内容；实际生命周期交给business-navigation。
- `BusinessConsoleFrame.astro`：业务页面的共享应用壳层，集中装配 Sidebar、Workspace 与控制台视觉变量。
- `BusinessConsoleToolbar.astro`：业务页统一工具栏，通过中部和右侧插槽承载日期、视角、汇总与主要动作。
- `BusinessToolbarPeriodNav.astro`：Toolbar 统一年月切换控件。
- `BusinessToolbarSegmented.astro`：Toolbar 统一视角与显示方式切换控件。
- `BusinessToolbarSummary.astro`：Toolbar 统一“标签 + 数值 + 补充信息”汇总结构。
- `BusinessToolbarActions.astro`：Toolbar 统一主要与次要操作按钮的几何和交互状态。
- `BusinessToolbarContext.astro`：Toolbar 中部的单行上下文信息。
- `BusinessPageHeader.astro`：统一“中文主标题 + 必要说明”的页面标题结构，元信息缺省时不生成空区域。
- `BusinessSectionHeader.astro`：统一内容区块的标题、说明和右侧元信息。
- `NonPromotionReviewCard.astro`：旧版非推广阶段复盘卡，当前主页面不再使用。
- `MetricCell.astro`：数据表复用指标单元格，统一百分比、同类 pp 差值、样本 tooltip 与正向/中性/负向状态。
- `BusinessViewSwitch.astro`：互斥展示方式的原生单选分段控件，统一紧凑高度、键盘、选中及焦点样式，业务适配器负责原位状态变化。
- `BusinessFormSheet.astro`：编辑表单共用抽屉容器及字段规格，统一深蓝标题栏、滚动内容、固定操作区和窄屏布局；业务表单以插槽接入，沿用既有字段与提交控制器。

- `BusinessFormDialog.astro`：居中任务的共享容器，按内容指定宽度，头部／操作区固定、正文滚动；保留原有中性或深蓝标题栏。
- `../styles/business-forms.css`：由 Frame 引入的显式表单与筛选规范，集中维护字号、标签、40／36px 控件、只读、焦点、选项分组与反馈；不使用裸元素全站重置。

- `BusinessDateTimeFields.astro`：完整日期时间的共享拆分输入，原生日期在左、原生时间在右；原时间戳字段由共享客户端控制器同步，动态改期申请克隆同一模板。

## 文件关系

```text
pages/index.astro
        │ Props
        ▼
ContentTunnel.tsx
        │ className 与 CSS 变量
        ▼
ContentTunnel.module.css
```

- 文案和封面数据来自 `src/data/home.ts`，组件不自行维护业务内容。
- TSX 负责“什么时候、移动到哪里”，CSS Module 负责“长什么样、层级在哪里”。
- `--scene-scale` 由 TSX 根据基准画布写入，CSS 用它整体缩放 3D 场景。

## 阅读方式

1. 先看两个文件顶部的说明卡。
2. 再看 TSX 的编号 1–3 和 5，理解输入、配置、状态和页面结构。
3. 最后看 TSX 编号 4 与 CSS 编号 1、3、5、6，理解动画和视觉层级。
4. 只想修改某项效果时，根据文件头的 `【修改入口】` 直接跳转，不必从头逐行阅读。

## 维护原则

- 页面文案优先放在 `src/data/home.ts`，不要直接散落进组件。
- 非直观的动画计算需要说明进度范围和视觉目的。
- 新增动效时继续支持 `prefers-reduced-motion`，并避免锁定正常滚动。
- 注释优先说明需求、关联和原因，不逐行复述能够直接看懂的语法。

`BusinessAccountMenu.astro` 在桌面侧栏和手机工具栏显示账号与退出，原生 popover 避免层级裁切。Frame 统一维护并发请求、延迟反馈及登录失效提示；管理员动作使用 `data-admin-only`，服务端权限另由 middleware 和业务事务检查。

`BusinessScheduleNotifications.astro` 按账号角色提供审批或业务待办，手机排期角标提示员工尚未登记篇数；刷新逻辑位于 `src/scripts/schedule-notifications.ts`。

- `BusinessPromotionWaitRanges.astro`：每日与历史共用的待定区间和下一步编辑器。
- `BusinessPromotionToolbar.astro`：每日／阶段／历史共同持久化的工具栏；阶段正文由 `BusinessPromotionStageView.astro` 提供。
- `BusinessPromotionSnapshot.astro`：旧只读阶段快照与来源明细。
- `BusinessMeetingSnapshot.astro`：五部分定稿的冻结内容及旧格式兼容展示。

`BusinessInspector.astro` 与 `src/scripts/business-inspector.ts` 是所有业务详情的共同入口。使用前先读[设计规则](../../docs/DESIGN.md#共享正文与-inspector)与[接入实例](../../docs/code-study.md#共享界面接入)；几何和开关流程不能在页面复制。

停靠详情通过 `data-inspector-host` 接入公共轨道，开合时保留正文宽度并一同过渡轨道与间距；覆盖详情在退出完成前保持定位。Sheet／Dialog 的面板与遮罩、嵌套滚动锁由 `business-dialog.ts` 统一管理，页面不得提前隐藏或原生移除容器。

`BusinessPromotionTimeline.astro` 每日委托 `BusinessPromotionPendingRows.astro` 表达首次安排和持续区间，历史和排期 Inspector 按需展开更正，共用业务日期、写入控制器与审计；`BusinessScheduleApprovals.astro` 沿用排期台账与共享 Inspector。`BusinessChangeDiff.astro` 与 `src/scripts/business-change-diff.ts` 为 SSR／异步详情提供相同的纵向字段对照，不另建详情开关或横向对比表。

`BusinessPromotionDailyPosts.astro` 按活动与日期组织可填写、待开放与前日未完成分组；`BusinessPromotionMetricForm.astro` 在主表管理当日指标与次日安排，使用稳定列、居中表头和独立状态气泡。名称／版本旁的 `BusinessPostReferences` 就近展示资料和 ID，不复制表单到 Inspector；`WeeklyCardDetails` 与它共享 `business-popover` 的行为与视觉，各自声明容器边界。已有 ID 只读复制，缺失才委托 `promotion-note-id` 补填并随原行复盘保存。例会固定安排以状态／修改两行显示且带上标，普通安排保留下拉；保存独立于指标，保持原行草稿、节点和滚动。

`BusinessPromotionSummary` 在每日与历史共用真实日期的黄绿阶段节点，`BusinessPromotionData / BusinessPromotionDataTable` 在本条展开逐日表格及表尾汇总，`BusinessPromotionTotals` 继续用于 Inspector 的单日指标。记录点击交给公共 Inspector，`BusinessPromotionDetails / BusinessPromotionMetric` 负责所选记录、业务安排与原编辑表单，不在页面复制详情开关或重复维护汇总。

`BusinessNonPromotionTableHead.astro` 是非推广分类明细与平铺视图共用的七列数据表头，含紧凑操作列；行、标题和按钮统一打开包含帖子资料及表单的共享 Inspector。分类摘要采用七列单层表头，同类两轮上下排列，切换展示方式时移动同一批记录节点。

`BusinessPromotionReviewRecord.astro` 是队列中的稳定活动日期记录，常规指标直接填写、未开放记录使用紧凑行；不以 details 重复嵌套填写卡片。

`BusinessWeeklyMeeting.tsx` 使用共享框架中的 v4 周例会编辑，`WeeklyReviewCards.tsx` 共用候选／冻结卡片，`BusinessWeeklySnapshot.astro` 显示定稿；旧 `BusinessMeetingSnapshot` 保留 v2/v3 分支。新增 UI 仍遵循公共控件、加载和未保存保护。

`WeeklyCardDetails` 为例会编辑与冻结卡共用的非模态明细气泡；`variant="info"` 为推广／非推广标题文字后的资料入口；`meeting-layout` 统一定位、悬停／聚焦预览、点击保持和退出，不统一测高。`BusinessConsoleToolbar layout="title"` 为对象页提供单标题与右侧动作。

`WeeklyReviewCards` 共用标题、版本与16px SVG资料图标；非推广已填／待填在同一网格按发布时间排列。推广数据区间取参与当前卡汇总的非零事实边界，明细保留零值和冻结的当日状态；点击率区间变化保留原值并待重新确认。`BusinessWeeklyMeeting` 在现有Toolbar更新自动标题预览，事项使用稳定的本地行键、半填草稿和仅新增行移除；不复制公共标题或新增详情控制器。

- `PromotionMeetingHistory.tsx`：推广卡片的历次周会表与上次复盘摘要；会议版本与内容版本分别显示，来源链接打开准确会议版本，未知成本复用共享资料气泡。
- `WeeklyMeetingPresentation.tsx`：冻结阅读布局；`BusinessMeetingDiscussion.tsx`：最新有效版本的模式切换、追加修订、限时回溯和会后定稿；`MeetingDiscussionText.tsx`：共用正文编辑入口。
- `BusinessMeetingRecord.astro`：例会总览与历史共用的名称、状态、元信息及操作外壳，样式集中在 `meeting-records.css`。
- `MeetingPdfArchive.tsx`：例会总览与历史共用的私有PDF状态；查看／下载直接可用，生成重试、上传与附件沿用原接口，维护操作接入公共气泡。

- `BusinessAssistantEntry.astro`：左栏账号上方和手机账号菜单的统一助手入口。
- `BusinessPostLookup.astro`：助手右侧Sheet，首屏直接查帖、其余能力明确未开放；结果与详情共用正文滚动，只读、不取业务编辑锁。
- `BusinessAccountManagement.astro`：设置内账号表与公共编辑弹窗；身份／角色只读，密码不回显。
- `BusinessWeeklyMeeting.tsx`：初始草稿先准备、补齐来源再展开原正文，非推广仅引用正式事实；`BusinessMeetingDiscussion.tsx` 的修订模式接同一会议编辑身份。

`BusinessSheet` 是原生右侧抽屉外壳，提供固定头部与唯一正文滚动；编辑通过 `BusinessFormSheet` 保留表单规格，助手直接接入深蓝头部。

`NonPromotionReviewRow`承载三种方式的同一事实行、缺失语义和Inspector入口，`NonPromotionCategoryMetric`展示独立有效样本的分类均值及比率细轨，`NonPromotionReadingTrend`展示持续复盘真实日期累计阅读量；不复制编辑表单或详情开关。

- `BusinessContentRoleFields.astro`：两个合集的条件职能单选，复用排期表单字段；`BusinessUsageGuide.astro`：全员使用说明，按常用操作、条件和高影响任务整理全站主要按钮与权限，保留统计口径及真实操作图；维护章节和对应目录仅管理员可见，标签及标准节点来自业务代码。

`BusinessResourceLinks.astro` 是推广、非推广及排期共用的只读资料入口。静态模式接收documentUrl／postUrl／name，排期dynamic模式保留原data-inspector-doc／post绑定并消费既有摘要；资料和帖子保留原URL、真实域名与缺失状态，日期和待处理信息按任务保留。编辑、保存、权限和详情开关由原控制器负责。所有模块通过Frame共享材质，不复制公共壳层。

- `BusinessFormSheet`的embedded模式仅将现有表单挂载到父Sheet，不建立第二个dialog；默认模式与其他页面不变。

- `BusinessFieldHelp.astro`：字段旁信息图标，复用公共popover的悬停、聚焦、触屏和Escape行为。
- `BusinessPromotionMetric.astro`：单日详情的投放事实、实际人数及成本；原历史编辑Dialog和提交字段保留。
