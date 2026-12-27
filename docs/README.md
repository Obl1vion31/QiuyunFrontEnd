# 项目文档

这里保存当前有效的规则和专题说明。新会话先读根 [README](../README.md)、[最新交接](../handoff.md) 和 [协作规则](../AGENTS.md)，再按目的选择下表。

| 想了解什么 | 阅读入口 |
| --- | --- |
| 本轮改动需要哪些检查、如何避免重复 | [检查选择与命令去重](../tests/README.md#本轮如何选择检查)、[发布触发条件](deployment.md) |
| 最新交付、验证和接手顺序 | [最新交接](../handoff.md) |
| 按页面查源码、测试和模块模板 | [业务模块目录](modules/README.md) |
| 首页与公司管理 | [首页与工作台入口](modules/workspaces.md) · [组织架构与人员](modules/organization.md) · [登录与账号管理](modules/accounts.md) · [产品管理](modules/product-management.md) |
| 规划与执行 | [总周期规划](modules/annual-plan.md) · [排期管理与发布](modules/operations-schedule.md) · [工作台助手](modules/workspace-assistant.md) |
| 复盘与经营 | [推广帖复盘](modules/promotion-review.md) · [非推广复盘](modules/non-promotion-review.md) · [例会总览与周例会](modules/weekly-meeting.md) · [月例会与执行月计划](modules/monthly-meeting.md) · [月度运营与私域来源](modules/monthly-operations.md) · [绩效与报酬](modules/performance.md) |
| 系统设置与平台接入 | [系统设置与排期待审](modules/settings.md) · [业务配置与帖子分类](modules/content-config.md) · [聚光接入与报表](modules/juguang.md) |
| 销售与客户来源 | [销售工作台与旧台账](modules/sales.md) |
| 全站和跨模块的业务、权限与技术边界 | [DECISIONS](DECISIONS.md) |
| 页面视觉、中文阅读与交互规则 | [DESIGN](DESIGN.md) |
| 当前、下一步与暂缓事项 | [ROADMAP](ROADMAP.md) |
| 共享容器、相邻视图、Inspector 的真实接入与验收 | [共享界面接入](code-study.md#共享界面接入)、[测试标准](../tests/README.md#界面一致性验收) |
| 系统如何协作、修改功能从哪里开始 | [代码索引](code-study.md) |
| 首页内容、样式和交互 | [首页代码学习](home-code-study.md) |
| 数据库接入、查询、迁移、备份和账号 | [数据库指南](database-guide.md) |
| 数据表、字段、版本和生命周期 | [数据模型](data-model/DATA-MODEL.md) |
| 本地预览、公网发布与回滚 | [部署指南](deployment.md) |
| 聚光应用回调、管理员授权及服务端凭据 | [第三方接入说明](../src/integrations/README.md) |
| 销售后续方案中的企微客服联调、话术评测与反馈 | [企业微信客服工作流](modules/sales.md#先验收客户扫码收发) |
| 已保存的阶段计划和交付记录 | [历史归档](archive/README.md) |

## 维护约定

- 每个能独立交接的业务模块在 `docs/modules/` 维护一份文档，以[产品管理](modules/product-management.md)为模板。角色视图、子页面和后续改动写入同一份。从第 09 节定位源码和测试。新模块随开发整理。见[业务模块文档规则](../AGENTS.md#业务模块文档)。
- 模块文档记录本模块的规则与原因。全站与跨模块结论、通用设计和优先级分别由三份核心文档维护。专题文件说明操作和定位。
- 更新长期规则时，检查同一文件后文及相关核心文档的旧条款，同步替换冲突或改为引用；不能只在前面追加新版而保留互相矛盾的布局、命名、动效或业务边界。
- [最新交接](../handoff.md)按模块滚动记录近期交付、验证和下一步，并链接对应文档。涉及多个入口时在一处维护细则，其余保留链接。
- 专项测试目录与历史验证记录不作为日常全量清单；范围由AGENTS和测试说明统一维护，专题只补实际触发条件。已有未变上下文定点查阅，不反复输出完整日志或历史批次。
- 日常计划在会话中展示，常规实现以 Git 和交付回复留痕；只有用户明确要求长期保存时才新增日期跟进或专题记录。
- 原始表格、业务核对截图、备份与原始测试产物留在私有目录；本轮图像按 [协作约定](../AGENTS.md) 临时保存与清理。包含敏感资料的素材不进入版本库或部署。
