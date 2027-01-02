# 聚光接入与报表

[业务模块目录](README.md) · [代码与测试](#09-代码与测试入口) · [后续开发](#10-后续开发)

| 接手时先看 | 当前情况 |
| --- | --- |
| 业务入口 | [系统设置 → 接入管理](https://qiuyun-frontend.vercel.app/business/settings?view=integrations) |
| 源码核对 | 2027-01-02 · 聚光报表只读接入与自动续期已上线 |
| 下一步 | 读不到数据时分别检查授权、日期、笔记身份和报表结果 |

## 01 模块定位

管理员维护聚光广告账户连接。运营在推广复盘里预览官方离线数据，核对后保存。系统只取得报表读取权限。

## 02 当前完成情况

支持 2026 年 10 月 1 日起、今天以前的推广日度、历史更正和残留补录。可读取消耗、平台开口、平台留资、曝光和点击。实际人数、状态、策略与次日安排由人决定。

## 03 功能结构

1. 管理员从「系统设置 → 接入管理」看授权账户和有效期。需要时发起授权或重新授权。
2. 分开看最近连接检查与续期结果。检查成功表示接口可读，不能证明某一天一定有这篇笔记的数据。
3. 运营到[推广帖复盘](promotion-review.md)选版本和日期，核对预览与来源。人工覆盖时保留原值、改动项和原因，确认后保存。

## 04 核心业务逻辑

| 遇到的情况 | 怎样处理 |
| --- | --- |
| 成功读到匹配记录 | 按数据日有效笔记 ID 和授权账户匹配，读完所有页后汇总 |
| 查询成功但没有匹配记录 | 仅给空白投放指标带入 0，已有输入和已保存结果保留 |
| 连接失败、超时、授权失效、缺 ID 或当天归属不明 | 不自动补零，先查连接或笔记来源 |
| 曝光为零 | 点击率未知。无聚光来源可以手填曝光和点击均为零，不能把它标成官方结果 |

### 同一篇笔记的多个版本

新日报从该版本的发布链接识别 ID。已存日报点编辑、重新读取和保存均优先使用日报保存的聚光笔记 ID。未记 ID 的日报用该版本链接，旧帖缺链接时可用已有历史 ID。查不到原笔记的报表就保留原值，不改查新笔记。仅查看和读取不改写日报。

确定笔记 ID 后按数据日的实际安排判断归属，先看测试或放量，再看暂停、测试结束待定和当日收尾。两版同时在投都能读取和保存，按账户、笔记和日期汇总一次，实际人数由员工核对。改当天状态保留当日收尾，次日安排从次日算，周会按决定生效日算。新版未选首次安排时不猜，明确还没开测的空档才可归旧版。新版从开测日接手，之后不回到更早的淘汰版本。

只检查最近一轮测试淘汰后的残留。聚光正忙时在排队的其他请求之外等一秒，只重试一次当前日期。仍忙时在每日表头上方提供「重新检查」，只重读残留消耗，保留已填的复盘。授权异常等其他问题直接说明原因。消耗、点击、平台开口或平台留资任一大于零，自动显示「残留消耗」，员工填写实际人数后保存。纯曝光、全零、没有报表、放量淘汰和推广结束都不派残留待办。保留「淘汰后补录」。读取失败可重试，保存前按同一天重新核对，不挪动已保存数据。详见 [按日判断](../../src/db/promotion-ownership.ts)。

## 05 重要设计决策

先预览再保存，避免打开一篇旧帖就改变复盘结果。没有记录和没有读到报表要分开处理，后者不能当作当天没花钱。

## 06 数据与模块关联

[发布登记](operations-schedule.md)提供对应版本的发布链接和笔记 ID。报表预览要与当前登录、推广、日期及已有版本相符。保存后[周会](weekly-meeting.md)按卡片统计日期汇总原始曝光和点击，再算点击率。

## 07 权限与操作

仅管理员能管理连接。使用范围限定为 `report_service`。日常带入沿用复盘写入权限。授权失败时核对现有连接状态，凭据仅由服务端维护，文档与日志不记录值。

## 09 代码与测试入口

| 需要查什么 | 从哪里开始 |
| --- | --- |
| 管理页面 | [`BusinessJuguangIntegration.astro`](../../src/components/BusinessJuguangIntegration.astro) · [`juguang-management.ts`](../../src/scripts/juguang-management.ts) · [`authorize.astro`](../../src/pages/api/integrations/xiaohongshu/authorize.astro) · [`callback.ts`](../../src/pages/api/integrations/xiaohongshu/callback.ts) |
| 检查和续期 | [`check.ts`](../../src/pages/api/integrations/xiaohongshu/check.ts) · [`juguang-renewal.ts`](../../src/pages/api/cron/juguang-renewal.ts) · [`juguang-check.ts`](../../src/integrations/juguang-check.ts) · [`juguang-renewal.ts`](../../src/integrations/juguang-renewal.ts) |
| 预览与匹配 | [`juguang-preview.ts`](../../src/pages/api/promotion-daily/juguang-preview.ts) · [`juguang-daily.ts`](../../src/integrations/juguang-daily.ts) · [`juguang-daily.ts`](../../src/scripts/juguang-daily.ts) · [`note-identity-rules.ts`](../../src/db/note-identity-rules.ts) |
| 授权状态 | [查询连接](../../src/pages/api/integrations/xiaohongshu/status.ts) |
| 测试 | [`juguang-management.integration.ts`](../../tests/juguang-management.integration.ts) · [`juguang-renewal.integration.ts`](../../tests/juguang-renewal.integration.ts) · [`juguang-range.browser.ts`](../../tests/juguang-range.browser.ts) · [`juguang-empty-report.browser.ts`](../../tests/juguang-empty-report.browser.ts) · [`juguang-override-help.browser.ts`](../../tests/juguang-override-help.browser.ts) |

**改动后核对**　用隔离环境覆盖多账户、日期边界、空报表、授权失败、人工覆盖和过期预览。

过往验证见[聚光暂无报表默认零值](../../handoff.md#聚光暂无报表默认零值已发布2026-11-27)。

## 10 后续开发

接入位置和维护条件见[第三方接入说明](../../src/integrations/README.md)。实时数据、创编、财务、自动停投等均未纳入现有授权。
