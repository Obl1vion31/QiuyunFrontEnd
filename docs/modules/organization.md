# 组织架构与人员

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [总工作台 → 组织架构](https://qiuyun-frontend.vercel.app/business/overview/manage?view=organization) |
| 源码核对 | 2026-12-27 · 总工作台可管理五个部门，三个业务部门可查看本部门组织 |
| 下一步 | 继续核对名册中待确认的任职 |

## 01 模块定位

总管理员决定谁在哪个岗位任职，部门主管维护本部门的职责与协作说明。成员查看遇到问题应当找谁、向谁汇报。

## 02 当前完成情况

公司总图覆盖前端、销售、中端、人事和 IT。可看汇报、协作、任务指派和晋升四类关系，支持筛选、缩放、按职级对齐和紧凑布局。兼任、多人共任和原账号任职核对均在名册处理。

## 03 功能结构

| 要做的事 | 入口 |
| --- | --- |
| 看部门间分工 | 总工作台 → 组织架构，先选部门或岗位，再切换要看的关系 |
| 新增人员、调整兼岗 | [人员名册](https://qiuyun-frontend.vercel.app/business/overview/manage?view=people)，核对变更前后能访问的部门，再确认任职 |
| 查看部门实际分工 | [前端](https://qiuyun-frontend.vercel.app/organization)可切到「团队成员」。[销售](https://qiuyun-frontend.vercel.app/business/sales/organization)和[中端](https://qiuyun-frontend.vercel.app/business/delivery/organization)各有组织页 |
| 需要登录或改密码 | [账号管理](accounts.md) |

## 04 核心业务逻辑

一人兼任多个岗位时合并有效访问范围。卸任其中一岗，其他任职保留。例如同时担任两个部门的主管，卸下其中一个部门的职务后，仍可在另一个部门履职。

### 岗位和关系

- 两位总管理员平级，向五个部门的负责人指派工作，五位负责人分别向总管理员汇报。前端、销售和中端的三位主管之间两两协作。前端三个业务岗两两协作，一级和二级销售相互协作。中端岗位按职责分工，暂不绘制固定协作线。
- 人事总监管理招聘专员，IT 总监管理 IT 开发和 IT 运维。两位总监与其他部门主管同层，可由同一总管理员兼任。开发和运维分岗，可由同一个人兼任。招聘、开发和运维职级待定。这两个部门仅用于总工作台的组织和任职管理，不增加业务权限或独立工作台。
- 前端主管直接负责新媒体运营、视觉设计、用户触点运营。新媒体运营统筹即时帖和内容生产，设计与触点配合。三岗沿用前端员工权限。销售主管直接负责一级和二级销售，接待、成交由两岗协作。班主任负责缴费和原产品续费，新增产品交二级销售。
- 中端主管直接管理数学组长和教务。数学组长负责教师、教研组长，教研组长负责教研成员。教务负责班主任和助教。授课教师可指导助教。教务目前仅支持档案与组织展示。
- 视觉设计或触点运营可发展为新媒体运营。一级销售可晋升二级销售。五位部门负责人只允许独立任命，不开放晋升，锁定不影响原任职和权限。助教经基础教师到特级教师。独立任命为教研成员后可经教研组长到数学组长。岗位相邻不表示可以晋升。

### 职级对照

| 职级 | 岗位或专业等级 |
| --- | --- |
| P4 | 数学组长、教务 |
| P3 | 教研组长、班主任 |
| P2 | 新媒体运营、二级销售、特级教师、教研成员 |
| P1 | 视觉设计、用户触点运营、一级销售、基础教师 |
| P0 | 助教 |

管理层无 P 级。基础教师和特级教师是同一岗位的两个专业等级。汇报、协作、指派和晋升分别维护，不能据此自动变更任职、薪资或权限。

## 05 重要设计决策

切换关系时保持岗位位置，便于在同一张图上对照。晋升锁表示该岗位不开放晋升，不能据此判断员工账号被停用。

## 06 数据与模块关联

公司名册维护实际任职，部门页面读取对应成员。部门职责变化不会改写薪资、历史交付或授予新权限。前端绩效按有效任职读取相关人员。

## 07 权限与操作

总管理员维护任职。主管限本部门的说明，普通成员只读。待确认的旧账号沿用原权限，确认前核对实际访问范围。销售旧台账另按原资格开放。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 总图和名册 | [`manage.astro`](../../src/pages/business/overview/manage.astro) · [`CompanyChart.astro`](../../src/components/CompanyChart.astro) · [`CompanyDirectory.astro`](../../src/components/CompanyDirectory.astro) · [`company-chart.ts`](../../src/scripts/company-chart.ts) · [`company-directory.ts`](../../src/scripts/company-directory.ts) · [`company.ts`](../../src/data/company.ts) |
| 前端部门 | [`organization.astro`](../../src/pages/organization.astro) · [`OrganizationWorkspace.astro`](../../src/components/OrganizationWorkspace.astro) · [`organization.ts`](../../src/scripts/organization.ts) · [`organization.ts`](../../src/pages/api/organization.ts) · [`organization.ts`](../../src/db/organization.ts) |
| 销售与中端 | [`organization.astro`](../../src/pages/business/sales/organization.astro) · [`organization.astro`](../../src/pages/business/delivery/organization.astro) · [`DepartmentOrganization.astro`](../../src/components/DepartmentOrganization.astro) · [`department-position.ts`](../../src/pages/api/department-position.ts) |
| 任职与权限 | [`company.ts`](../../src/pages/api/company.ts) · [`company.ts`](../../src/db/company.ts) · [`workspaces.ts`](../../src/auth/workspaces.ts) |
| 测试 | [`company.browser.ts`](../../tests/company.browser.ts) · [`organization.browser.ts`](../../tests/organization.browser.ts) · [`organization.integration.ts`](../../tests/organization.integration.ts) · [`inspector-organization.browser.ts`](../../tests/inspector-organization.browser.ts) |

**改动后核对**　核对兼岗增减、部门主管与成员读写差异、未确认账号、四种关系切换及任职变化后的登录状态。

过往验证见[组织与人员、主管入口与导航连续性](../../handoff.md#组织与人员主管入口与导航连续性已发布2026-12-13)。

## 10 后续开发

新岗位要分别确认汇报对象、协作关系、指派范围、职级和实际工作台权限。
