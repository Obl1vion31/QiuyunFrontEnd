# 系统设置与排期待审

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [系统设置 → 使用说明](https://qiuyun-frontend.vercel.app/business/settings?view=guide) |
| 源码核对 | 2026-12-27 · 全员可读使用说明，管理选项按权限显示 |
| 下一步 | 权限问题先区分能否进入工作台和能否执行这次操作 |

## 01 模块定位

员工查看业务操作说明。前端主管和总管理员给员工设置排期操作权限，逐项核对需要审批的变更。公司账号和任职分别由[账号管理](accounts.md)和[组织与人员](organization.md)维护。

## 02 当前完成情况

| 入口 | 处理什么 |
| --- | --- |
| 使用说明 | 业务人员查看规则和操作。员工打开设置默认到这里 |
| [操作授权](https://qiuyun-frontend.vercel.app/business/settings?view=permissions) | 管理员选账号，检查各项排期操作是否允许 |
| [业务配置](content-config.md) | 按学科维护帖子类型、默认运营类型和推广大类 |
| [接入管理](juguang.md) | 管理聚光授权、连接检查与续期 |
| [排期管理](operations-schedule.md)的「排期待审」 | 查看与处理具体申请。旧的待审核设置地址仅作兼容 |

## 03 功能结构

### 操作授权

选择账号，先核对账号性质，再看对应操作。员工可以按项设置，或用「设为仅查看」批量调整，最后点「保存账号权限」。更换账号前注意未保存提示。

### 排期待审

管理员从[排期管理](https://qiuyun-frontend.vercel.app/business/operations-schedule)的「排期待审」核对原记录、申请内容、申请人和原因，再通过或填写理由驳回。员工只看自己的申请和结果。请求过期时以当前记录为准，重新核对。

## 04 核心业务逻辑

- **关闭**　不能提交这项操作。
- **直接生效**　通过业务校验后保存。新建、改帖、普通编辑、正常改期、超时改期只提供关闭或直接生效。旧审核配置在这五项上按直接生效读取。
- **审核后生效**　只在支持的操作中可选，例如更正已有实发时间。申请待审期间原记录继续生效。

一次修改涉及几项权限时，其中一项关闭就不能整笔保存。需要审核时整笔申请，不能拆开让一部分先改掉。

## 05 重要设计决策

提醒和待审分开。应发已满两小时仍未登记会提醒，不意味着改期必须送审。即使设置表中保留旧的删除权限，取消未发布排期仍需管理员和原因。

## 06 数据与模块关联

保存授权后，受影响的待审申请会失效。批准前再核对原记录和当前权限。前端成员的提醒来自可填写的推广日度、尚未登记的排期和到期的非推广复盘。管理员看团队排期待审。

## 07 权限与操作

员工只能打开设置的使用说明，维护章节按角色裁剪。管理入口和接口有各自的权限检查。总周期规划日常新增、编辑、启停、复制和恢复不受旧授权表限制。永久删除规划只限管理员。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 设置与说明 | [`settings.astro`](../../src/pages/business/settings.astro) · [`BusinessUsageGuide.astro`](../../src/components/BusinessUsageGuide.astro) · [`usage-guide.ts`](../../src/scripts/usage-guide.ts) |
| 授权 | [`business-capabilities.ts`](../../src/auth/business-capabilities.ts) · [`business-permissions.ts`](../../src/auth/business-permissions.ts) · [`account-permissions.ts`](../../src/pages/api/business-settings/account-permissions.ts) · [`business-permissions.ts`](../../src/scripts/business-permissions.ts) |
| 审核 | [`BusinessScheduleApprovals.astro`](../../src/components/BusinessScheduleApprovals.astro) · [`schedule-approvals.ts`](../../src/scripts/schedule-approvals.ts) · [`business-approvals.ts`](../../src/db/business-approvals.ts) · [`schedule-approvals.ts`](../../src/db/schedule-approvals.ts) · [`[id].ts`](../../src/pages/api/business-change-proposals/%5Bid%5D.ts) |
| 提醒 | [`BusinessScheduleNotifications.astro`](../../src/components/BusinessScheduleNotifications.astro) · [`schedule-notifications.ts`](../../src/scripts/schedule-notifications.ts) · [`business-notifications.ts`](../../src/pages/api/business-notifications.ts) · [`business-notifications.ts`](../../src/db/business-notifications.ts) |
| 改期申请兼容 | [申请](../../src/pages/api/operations-content/%5Bid%5D/change-requests.ts) · [决定](../../src/pages/api/operations-content/%5Bid%5D/change-requests/%5BrequestId%5D.ts) |
| 已停用的实时协作 | [编辑锁](../../src/pages/api/collaboration/locks.ts) · [在线状态](../../src/pages/api/collaboration/presence.ts) |
| 测试 | [`business-permissions.test.ts`](../../tests/business-permissions.test.ts) · [`schedule-approvals.test.ts`](../../tests/schedule-approvals.test.ts) · [`workspace-pending.browser.ts`](../../tests/workspace-pending.browser.ts) · [`workspace-messages.browser.ts`](../../tests/workspace-messages.browser.ts) |

**改动后核对**　分别核对员工与管理员，检查直接访问受限视图、五项直接保存、需审核的更正、申请过期、驳回和重复审批。

过往验证见[业务编辑同权、管理员配置与月会展示](../../handoff.md#业务编辑同权管理员配置与月会展示已发布2026-11-08)。

## 10 后续开发

增加权限时同步核对页面选项、服务端实际判断和旧申请如何处理。禁止从岗位图或前端按钮推导新的审核权限。
