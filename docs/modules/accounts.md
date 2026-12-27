# 登录与账号管理

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [总工作台 → 账号管理](https://qiuyun-frontend.vercel.app/business/overview/manage?view=accounts) |
| 源码核对 | 2026-12-27 · 登录和总工作台的账号维护已开放 |
| 下一步 | 遇到登录问题先区分账号失效与没有部门权限 |

## 01 模块定位

总管理员为在职人员开通和维护登录账号。员工在[登录页](https://qiuyun-frontend.vercel.app/login)用账号或完整用户名登录。能登录、能进哪个部门、能否修改某条记录要分开核对。

## 02 当前完成情况

已支持开户、调整账号和用户名、重置密码、停用、恢复及撤销登录。历史账号保留，不能直接删除。

## 03 功能结构

1. 在[人员名册](organization.md)核对人员、任职和在职状态。缺少可以登录的岗位时先处理任职。
2. 在「总工作台 → 组织与人员 → 账号管理」找到本人，核对是否已有账号，再开户或修改。
3. 如果能登录却看不到目标部门，查任职。能打开排期却不能更正实发时间，查[操作授权](settings.md)。

## 04 核心业务逻辑

登录名和完整用户名去掉首尾空格、忽略大小写后一起查重。同一人可以两者相同。别人的用户名即使只是大小写不同也不能用作新账号，已停用账号仍占用原标识。

改名或改号后按新标识登录，不保留旧名作为别名。修改标识保留账号身份、密码、权限、已有会话和业务历史。

## 05 重要设计决策

历史操作跟随固定身份。员工改名后，原来的发帖和复盘记录仍属于本人。只想让其他设备重新登录时用「撤销登录」，不必停用账号。

## 06 数据与模块关联

人员档案和登录账号通过稳定身份关联。调整任职导致实际权限变化时，旧登录失效。只确认原任职并且权限不变时保留当前登录。

## 07 权限与操作

仅总管理员维护公司账号。停用、重置密码、撤销登录都会使旧登录失效。停用后须先恢复再重新登录。总管理员账号不能停用。排查时不要在交接、截图或日志里记录密码。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 登录与返回 | [`login.astro`](../../src/pages/login.astro) · [`auth.ts`](../../src/auth/auth.ts) · [`client.ts`](../../src/auth/client.ts) · [`identifiers.ts`](../../src/auth/identifiers.ts) · [`permissions.ts`](../../src/auth/permissions.ts) · [`[...all].ts`](../../src/pages/api/auth/%5B...all%5D.ts) |
| 管理界面 | [`manage.astro`](../../src/pages/business/overview/manage.astro) · [`BusinessAccountManagement.astro`](../../src/components/BusinessAccountManagement.astro) · [`BusinessAccountRow.astro`](../../src/components/BusinessAccountRow.astro) · [`account-management.ts`](../../src/scripts/account-management.ts) |
| 开户与变更 | [`index.ts`](../../src/pages/api/admin/accounts/index.ts) · [`[id].ts`](../../src/pages/api/admin/accounts/%5Bid%5D.ts) · [`provision.ts`](../../src/auth/provision.ts) · [`company.ts`](../../src/db/company.ts) |
| 测试 | [`account-identifiers.browser.ts`](../../tests/account-identifiers.browser.ts) · [`auth.test.ts`](../../tests/auth.test.ts) · [`auth.browser.ts`](../../tests/auth.browser.ts) · [`company.browser.ts`](../../tests/company.browser.ts) |

**改动后核对**　用隔离账号核对两种登录方式、跨人重名、改名保留历史、撤销后重新登录、无权访问和总管理员保护。

过往验证见[显示姓名与登录账号、登录错误反馈](../../handoff.md#显示姓名与登录账号登录错误反馈2026-10-28)。

## 10 后续开发

新增身份操作时同步核对[认证目录说明](../../src/auth/README.md)、部门访问和已有登录是否失效。业务授权另由系统设置维护。
