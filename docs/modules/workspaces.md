# 首页与工作台入口

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [打开首页](https://qiuyun-frontend.vercel.app/) |
| 源码核对 | 2026-12-27 · 访客看到三个部门。两位总管理员还可进入总工作台 |
| 下一步 | 新增入口前先确认谁可以进入、登录后回到哪里 |

## 01 模块定位

访客在首页了解各部门做什么。员工从同一个首页回到自己的工作台。首页只介绍工作流程，业务进度到各自的工作台查看。

## 02 当前完成情况

首页已展示部门流程、协作场景和作品。前端进入排期管理，销售与中端进入组织页。总工作台的产品目录、组织架构、人员名册和账号管理可用。产品时间线、经营报告标为「筹备中」。

## 03 功能结构

| 在哪里点 | 进入哪里 |
| --- | --- |
| 前端内容工作台 | [排期管理](operations-schedule.md)，也能从流程展示进入相应的规划或复盘页 |
| 销售工作台 | [销售部组织页](https://qiuyun-frontend.vercel.app/business/sales/organization)。具备旧台账权限的人还能打开[销售台账](sales.md) |
| 中端工作台 | [中端部组织页](https://qiuyun-frontend.vercel.app/business/delivery/organization)，查看岗位、成员和协作方式 |
| [总工作台](https://qiuyun-frontend.vercel.app/business/overview) | 从首页底部进入[产品目录](product-management.md)，侧栏可切到[组织与人员](organization.md)或[账号管理](accounts.md) |

## 04 核心业务逻辑

选择部门后再进入业务页。未登录时先登录并返回原目标。已登录却无权进入时，[可用工作台](https://qiuyun-frontend.vercel.app/business/access)只列本人能用的入口。一个都没有时先核对任职。

旧地址 `/business/workspaces` 转到排期管理。管理页没有指定视图时打开产品目录。带部门、布局、所选岗位等参数的旧组织链接仍打开组织图。

## 05 重要设计决策

访客可以先了解销售如何交接给教务。这个介绍不会开放客户档案，也不能凭首页的一张流程图判断收款、报名或课程交付已接入系统。

## 06 数据与模块关联

部门名称、流程和入口由首页资料维护。能进入哪些页面由[任职](organization.md)和[账号](accounts.md)决定。人事与 IT 在公司组织图中维护，没有独立工作台。

## 07 权限与操作

首页公开。总工作台按两位总管理员的身份识别。直接打开管理地址也要核对资格。排查「明明能看到入口却进不去」时先看可用工作台，再核对任职与账号状态。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 首页布局 | [`index.astro`](../../src/pages/index.astro) · [`WorkspaceHome.astro`](../../src/components/WorkspaceHome.astro) · [`home-workspaces.ts`](../../src/data/home-workspaces.ts) · [`home-workspaces.js`](../../src/scripts/home-workspaces.js) · [`home.css`](../../src/styles/home.css) |
| 总工作台 | [`overview.astro`](../../src/pages/business/overview.astro) · [`manage.astro`](../../src/pages/business/overview/manage.astro) · [`overview-view.ts`](../../src/data/overview-view.ts) · [`overview.ts`](../../src/auth/overview.ts) |
| 跳转与访问 | [`access.astro`](../../src/pages/business/access.astro) · [`workspaces.astro`](../../src/pages/business/workspaces.astro) · [`workspaces.ts`](../../src/auth/workspaces.ts) · [`middleware.ts`](../../src/middleware.ts) · [`BusinessConsoleSidebar.astro`](../../src/components/BusinessConsoleSidebar.astro) |
| 首页字体与首屏 | [字体样式](../../src/pages/fonts/business.css.ts) · [字体加载](../../src/pages/fonts/business.js.ts) · [首屏图片](../../src/pages/images/first-view.css.ts) |
| 测试 | [`home.browser.mjs`](../../tests/home.browser.mjs) · [`auth.browser.ts`](../../tests/auth.browser.ts) · [`navigation-loading.browser.ts`](../../tests/navigation-loading.browser.ts) |

**改动后核对**　分别用访客、部门成员和总管理员核对首页入口。再检查未登录跳转、无权限落点、返回原部门和旧组织链接。

过往验证见[四个首页的品牌与切换](../../handoff.md#四个首页的品牌与切换已发布2026-12-14)。

## 10 后续开发

页面细节见[首页代码学习](../home-code-study.md)。部门后续建设顺序见[路线图](../ROADMAP.md#下一步)。有新的工作台时先补真实目标页和访问范围，再开放入口。
