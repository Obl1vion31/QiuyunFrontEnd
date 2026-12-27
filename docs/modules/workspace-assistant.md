# 工作台助手

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [前端工作台 → 左下角「工作台助手」](https://qiuyun-frontend.vercel.app/business/operations-schedule) |
| 源码核对 | 2026-12-27 · 前端侧栏及手机账号菜单可查帖 |
| 下一步 | 改查帖时同步核对排期详情里的同一条记录 |

## 01 模块定位

运营无需离开正在编辑的页面，就可以按名称或完整笔记 ID 查找帖子，核对某次发布、投放或会议引用。

## 02 当前完成情况

已开放「查找帖子」。找功能、AI 录入、数据导出仅显示未开放入口。没有单独的助手页面。

## 03 功能结构

1. 在前端工作台左下点「工作台助手」。手机从账号菜单打开。
2. 输入帖子名称或完整笔记 ID，点「查找」。结果较多时点「继续加载」。
3. 核对同名帖的版本和日期，打开详情看发布、推广、非推广结果和业务历史。点「返回结果」继续选。
4. 需要更正时从对应业务链接在新标签打开原页。关闭助手后继续之前的工作。

## 04 核心业务逻辑

按名称可跨月找到多条同名结果，查笔记 ID 用完整值。列表按应发时间从新到旧，每批 20 条。查历史时按对应版本和日期找笔记，避免把同一版本换过的链接混在一起。

## 05 重要设计决策

助手只集中展示依据。要改实际发布时间，回排期登记处操作，这样仍会核对改动原因、已有复盘及权限，当前页面的草稿也能保留。

## 06 数据与模块关联

[排期详情](operations-schedule.md)和助手使用同一份业务历史。推广、非推广与会议引用来自对应记录。同次改期合并展示前后值和原因，详细来源可展开核对。

## 07 权限与操作

有前端工作台权限的人可以查询。查询接口只读。打开其他业务页仍按原模块权限决定能否修改。

## 08 AI 与 JSON

当前没有把帖子资料交给模型或通过 JSON 批量录入的助手操作。产品管理的老师补录有独立范围，见[产品资料交换](product-management.md#08-ai-与-json)。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 入口与操作 | [`BusinessAssistantEntry.astro`](../../src/components/BusinessAssistantEntry.astro) · [`BusinessPostLookup.astro`](../../src/components/BusinessPostLookup.astro) · [`post-lookup.ts`](../../src/scripts/post-lookup.ts) |
| 查找与详情 | [`content-search.ts`](../../src/pages/api/content-search.ts) · [`content-posts.ts`](../../src/db/content-posts.ts) · [`note-identities.ts`](../../src/db/note-identities.ts) · [`schedule-business-history-read.ts`](../../src/db/schedule-business-history-read.ts) · [`inspector-history.ts`](../../src/db/inspector-history.ts) |
| 测试 | [`workspace-assistant.browser.ts`](../../tests/workspace-assistant.browser.ts) · [`collaboration-lookup.browser.ts`](../../tests/collaboration-lookup.browser.ts) · [`business-history-inspector.browser.ts`](../../tests/business-history-inspector.browser.ts) |

**改动后核对**　核对桌面右侧面板的宽度、手机全宽、固定标题和正文滚动。从有草稿的页面打开，查同名不同版本、完整笔记 ID 和无结果，再返回、关闭。对照原帖历史与链接日期。

过往验证见[工作台助手左侧固定入口](../../handoff.md#工作台助手左侧固定入口2026-10-29)。

## 10 后续开发

未来开放新能力前先确认它能读哪些资料、谁能执行写入。侧栏显示「未开放」不代表已接入对应服务。
