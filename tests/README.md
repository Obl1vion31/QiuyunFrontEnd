# 验证

## 推广笔记 ID 专项

`tests/note-identities-migration.postgres.ts`保留0055迁移入口；新增链接来源迁移由`publication-note-links.integration.ts`在本机隔离PostgreSQL验证。`publication-note-links.test.ts`覆盖长短链接、允许域名及故障；接口专项覆盖整版更正和拒绝旧分段请求、历史补链、归属、并发、审批与聚光空报表／超时。`note-identities.integration.ts`验证两种角色均无法绕过链接手填 ID。另用 `juguang-range.integration.ts` 核对新旧版本交接、同时投放、汇总和残留过滤，以及换链接后复查原日报与保存、原报表缺失时保留原值。

`note-identities.browser.ts`使用实际Vercel包核对双方自动发布、链接整版更正、短链失败保留与重试、API只填事实、历史版本链接及缺链接提示；主视口1440，管理员更正表单补1024，390仅关闭／明显溢出。`LINK_ID_DIR`指定证据目录，运行包由`.tools/serve-vercel.mjs`接入，隔离数据库通过`TEST_POSTGRES_URL`显式指定。非推广即时首次截止日期等已有发布规则仍由原专项维护。 `publication.browser.ts` 可用 `PUBLICATION_SERVER_ENTRY` 复用实际运行包。发布登记免填预算、紧凑笔记 ID 与相关条件状态由 `performance.browser.ts` 的员工发布场景覆盖。

## 提前排期、周会候选与持续复盘

在配置了本机隔离 PostgreSQL 的测试环境运行 `node --import tsx tests/schedule-booking.integration.ts`，默认使用 Node 构建。使用本机 Vercel 运行包时设置 `SCHEDULING_REVIEW_ENTRY=tests/vercel-server.fixture.mjs`。覆盖四种运营类型、旧请求兼容、跨类型共用名额、提前排期去重、跨周、临时来源、年度匹配、取消、旧草稿与并发补全。同一测试环境用 `node --import tsx tests/schedule-booking.browser.ts` 验证当前月份新做帖、跨月提前排期、未确认月份直接提前排期和未保存保护。周会候选使用 `tests/meeting-weekly.test.ts`，复盘日期检查使用 `tests/continuous-review-validation.test.ts`。

预算详情沿用 `tests/promotion-budget-arrangements.browser.ts` 与 `tests/performance-budget.browser.ts`。前者验证员工填写、主管改额、历史生效日期、两处详情同步及保存重试，后者验证整帖补录、超支决定、月结和旧版本。使用隔离 PostgreSQL 和实际 Vercel 运行包。

## 本轮如何选择检查

手动写入反馈变更用 `schedule-panel.browser.ts` 验证真实发布、超过 3 秒提示、按钮位置、重复提交、断网和保存后只读重试。通过 `SCHEDULE_PANEL_ENTRY=tests/vercel-server.fixture.mjs`、`SCHEDULE_PANEL_DIR` 与隔离 `TEST_POSTGRES_URL` 指定运行包和证据位置。多按钮操作还需检查实际提交者、同组锁定、目标页结果及角色差异。批量操作核对数量与失败后保留输入。

来源月份修改使用 `private-source-months.test.ts`、`private-source-months.integration.ts`及`private-source-months.browser.ts`。后两项接本机TEST_POSTGRES_URL和实际Vercel包；浏览器用PRIVATE_MONTHS_DIR指定任务目录。覆盖具体来源月、两项新增、原数只读、本月人数直接更正及真题来源移入、续费不适用字段、零值移除、版本冲突、防降级、保存后只重读、桌面单行表头及新旧月会PDF；390仅明显溢出和关闭入口。

`meeting-promotion-history.test.ts`验证逐帖周会来源、有效版本、跨内容版本、真实零与缺失、补录和最近四次跨阶段走势。`meeting-promotion-history.browser.ts`使用实际Vercel包与隔离PGlite，覆盖旧定稿直接读取、来源跳转、键盘气泡、草稿刷新／保存／定稿、已有PDF保持与新PDF；桌面1920／1440／1024，390仅明显溢出。`PROMOTION_HISTORY_ENTRY`可覆盖默认的`vercel-server.fixture.mjs`运行包入口，`PROMOTION_HISTORY_DIR`指定临时材料，沿用`PLAYWRIGHT_MODULE`及本机Chromium。

`tests/weekly-meeting-trend.browser.ts` 使用实际Vercel包和隔离PGlite验证按会议取数、跨月末点与差值、有效版本选择、草稿刷新／保存／定稿、历史冻结、新旧PDF、三档桌面气泡及390明显溢出；`WEEKLY_TREND_DIR`指定临时材料。规则由`meeting-report-metrics.test.ts`覆盖。

`tests/juguang-override-help.browser.ts` 在实际 Vercel 包和隔离 PGlite 验证单项／多项覆盖、无覆盖、共享原因气泡、键盘、继续编辑、必填、取消与保存回显；桌面1920／1440／1024，390只核对入口可达和明显溢出。`OVERRIDE_HELP_DIR`指定临时产物，沿用聚光协议夹具。

`tests/juguang-empty-report.browser.ts` 用实际 Vercel 包和 PGlite 隔离夹具核对空报表只补空白投放零值、手动值保留、慢读后原生校验、单条／历史零值保存、官方零来源、断网／授权失效不自动补零、员工批量事务回滚与重试。`EMPTY_REPORT_DIR` 指定证据目录，复用聚光协议夹具；显式测试标记只允许本机 PGlite，正式数据库不使用该入口。

`tests/sales-trial.browser.ts` 在正式 Vercel 运行包和隔离 PGlite 验证账号入口、登记默认状态及微信号、多个咨询方向、成交、三种来源、真实发布记录的推广／非推广搜索、历史笔记和分享链接、慢读及重试、旧样例回到待重新核对、共享加载、旧记录、刷新与重开、两账号与并行保存、删除取消／事务中止／重试和合并档案清理、网络边界和月度事实对照。检查三档桌面的列宽及成交和删除中心。运行用 `node --import tsx`，依赖 `.tools/serve-vercel.mjs`、`PLAYWRIGHT_MODULE` 和本机 Chromium，可用 `SALES_TRIAL_CHROMIUM` 指定，`SALES_TRIAL_DIR` 指定证据目录。 `SALES_TRIAL_RECORD=1` 保留来源核对与删除操作录屏。

`tests/weekly-post.browser.ts` 使用真实 Vercel 包、本机隔离 PostgreSQL 及模拟时钟。设置 `TEST_POSTGRES_URL`、`WEEKLY_POST_DIR` 和本机 Chromium 后执行 `node --import tsx tests/weekly-post.browser.ts auto`，另跑 `manual` 和 `mixed`。检查 05:00 前后、编辑避让、并发重试、最新草稿、日报冲突、补齐确认、会前版保留与 PDF。

`tests/meeting-grace.browser.ts` 在实际Vercel包与隔离数据库验证01:30／04:59:59可定稿、页面跨05:00锁定及服务端拒绝；复现V2会前草稿同号会后定稿、取消、两项旧文字为空、冻结指标／旧版不变、原生效日推广安排及自动PDF。桌面1440／1024及员工查看，`MEETING_GRACE_DIR`指定产物；默认连接本机PostgreSQL，资源受限时`MEETING_GRACE_PGLITE=1`使用仓库已有PGlite协议夹具。边界与原修订／回溯规则由`meeting-version-workflow.test.ts`覆盖。

`tests/workspace-pending.browser.ts` 使用实际运行包与隔离 PostgreSQL，核对排期待审的改动摘要、操作区、直接切换及真实审核。非推广待复盘核对资料入口、两率对齐、底栏、不复盘及恢复。1440／1024 比较开关前后表格、各列与实际短列表高度。入口和证据目录用 WORKSPACE_PENDING_ENTRY 和 WORKSPACE_PENDING_DIR 指定。

`tests/inspector-pointer.browser.ts` 使用实际目标包与本机隔离 PostgreSQL，覆盖排期详情／编辑／发布／移动、推广帖子／单日、非推广的内按外放、外按内放、遮罩拖动返回、pointercancel，正常遮罩点击、Esc、焦点及未保存确认；管理员1440／1024、员工1440和减少动态。`POINTER_BEFORE=1` 可对已有旧包复现排期误关闭，`POINTER_DIR` 指定原始证据目录。

`tests/inspector-scroll-stability.browser.ts`使用实际目标包与隔离PostgreSQL，在直接进入及真实“设置→排期”导航后，深滚动打开详情、切换编辑／发布、取消与三种关闭，逐帧比较侧栏、品牌、顶栏、正文及页面位置；覆盖双角色、三档桌面、嵌套未保存确认和减少动态，390／320仅关闭及明显溢出。`INSPECTOR_SCROLL_ENTRY`指定包入口，`INSPECTOR_SCROLL_DIR`指定证据；`INSPECTOR_SCROLL_BEFORE=1`仅用于旧包复现并要求实际观测到上移，不作为修复通过结果。

`tests/meeting-trend-popovers.browser.ts`使用实际目标包和隔离PostgreSQL冻结样本，验证周会四项总览与既有历史趋势的悬停、聚焦、单击保持、Esc及滚动关闭；检查零值／缺失点、日期单位、圆点热区与三档桌面避让，并确认零额外请求、员工可读、减少动态、有限窄屏与打印／冻结保持。通过`TREND_POPOVER_ENTRY`指定包入口、`TREND_POPOVER_DIR`指定截图和短录像。

`tests/inspector-organization.browser.ts`使用实际目标包与隔离PostgreSQL，覆盖五组已确认Inspector：推广日期范围更正、非推广共享ID与只读／编辑切换、排期历史合并、年度时间块及助手版本选择。同时核对各详情分组无重复横线及实际渲染；双方真实保存、取消与失败输入保留、ID保存后读取失败只读重试、待复盘直接填写、历史节点及原字段保持；桌面1920／1440／1024，员工1440，手机仅窄详情关闭与明显问题。通过`INSPECTOR_ORG_ENTRY`指定包入口、`INSPECTOR_ORG_DIR`指定截图及过程录像。`business-history-inspector.browser.ts`补验共享历史筛选分页、独立延期区、双角色姓名回显、逐日草稿保留、取消／保存失败及慢读竞争；ID专项和覆盖层用例沿用新的就地更正入口。

`tests/inspector-promotion-actions.browser.ts`另以已发布、推广待开始的真实前置条件，核对排期中的首次安排表单仍可由双方保存，不将实际操作随只读历史合并而移除。

`tests/history-inspector-overlay.browser.ts` 在实际运行包与隔离 PostgreSQL 核对推广生命线、推广历史帖子／日视角、非推广历史平铺／分类五种入口。检查原窄宽度、列表几何、桌面直接切换、未保存保护、焦点和前后退。390仅核对恢复移动端模态时保持当前记录及切回桌面。运行入口和证据目录用 HISTORY_OVERLAY_ENTRY 和 HISTORY_OVERLAY_DIR 指定。

先按本次改动及真实消费者选择最小必要覆盖。下方是按需专项目录，历史交接的命令、五档截图和PDF页数不是每轮要求。

| 改动 | 检查范围 |
| --- | --- |
| 未被应用读取的说明文档／协作规范 | 差异、链接、规则一致性；同步main，不构建、跑浏览器／PDF或部署 |
| 局部文案、样式或组件 | 实际查看本页常用桌面和修改态，逐页完成基础首屏检查。布局／断点变化补相关尺寸，手机仅检查明显问题 |
| 模块规则、API或保存 | 相关规则／隔离接口／真实浏览器；事务、幂等或并发变化才补相关竞争场景 |
| 权限或角色条件呈现 | 对照相关角色和同一对象，验证服务端直调门禁；无角色差异的纯样式不重复采图 |
| 公共壳层、布局、字体、导航、读取反馈 | 查全部消费者、覆盖不同接入；按风险选`test:ui`、`test:navigation`、`test:motion`或`test:first-paint`，不自动全选 |
| PDF链路或其实际组件／样式／字体、依赖与打包追踪 | 实际目标包和代表样本；普通页面或仅重新构建不触发，细则见[部署指南](../docs/deployment.md) |
| schema／迁移 | `pnpm db:check`及相关隔离迁移、事务和数据保持；正式执行保留备份与旧事实核对 |

- `pnpm build`已含类型检查，同一输入不再单跑`pnpm check`；本轮不构建时可单独类型检查。需要完整规则回归才运行`pnpm test`，否则选相关现有规则文件。
- 同一源码、锁文件、配置与环境下的构建和通过结果可复用；发布优先验证实际部署包，Node／Vercel只有adapter或夹具存在独立需求时才分别构建。后续改动仅使受影响结果失效，纯说明与验收记录不使应用结果失效。
- 每次前端界面交付，在受影响页面的常用桌面视口验证一次真实入口和一次硬刷新。两次均从首次绘制查看到稳定，核对主要文字、实际字形与字重、位置和布局，并检查背景有无闪变。录屏、连续取帧或等价证据应覆盖首次绘制。纯后端和不参与页面构建的说明按各自范围验证。
- 共享字体加载、公共壳层、导航交接、首屏数据或初始渲染变化时，按影响补首屏矩阵，覆盖相关直接进入、硬刷新、站内导航、冷／暖缓存和慢请求。初始化、保存或反馈有变化时，补对应慢请求场景。
- 失败补测失败项及关联风险；输入未变且无未解决问题时不重跑全套。规则、接口和浏览器的不同断言不能仅因名称相近就省略，也不能跳过断言后声称完整通过。
- 验收记录保留必要的文字结论。截图、录屏、测试 PDF、日志与缓存仅用于本轮检查，按[验收清理规则](../AGENTS.md#7-验证与收尾)处理，不提交到 GitHub。实际视觉审查、权限、未保存保护与数据安全按受影响范围核对。

聚光接入管理另外运行 `tests/juguang-management.integration.ts` 与 `tests/juguang-management.browser.ts`，使用 `NODE_ENV=test`、显式本机 `TEST_POSTGRES_URL` 和实际 Vercel 包。`tests/juguang-server.fixture.mjs` 仅在隔离测试库中注入上游官方协议响应／网络故障，本站页面、路由、权限、加密及数据库均为正式实现；不把协议夹具记为真实平台授权。`JUGUANG_APP_ENTRY` 指定实际运行入口（默认工作树 `.tools/serve-vercel.mjs`），浏览器另使用已有 `PLAYWRIGHT_MODULE` 和 `JUGUANG_EVIDENCE_DIR`。正式平台读取另行核验，不向平台发送虚构凭据。

聚光日度读取运行`tests/juguang-daily.integration.ts`与`tests/juguang-daily.browser.ts`，复用上述真实PostgreSQL、Vercel包和协议夹具；覆盖来源验签、会话／记录／版本绑定、只读日期边界、覆盖与恢复、失败保留、点击率和人工策略不变。分组样例还逐视口比较两层表头与字段边缘、同一行基线、组间距和只读无框读数；来源只在组头标识，并验证点击率旁信息图标的悬停、聚焦及关闭。截图由`JUGUANG_EVIDENCE_DIR`控制，不向正式库写测试数据。 扩展范围另运行`tests/juguang-range.integration.ts`与`tests/juguang-range.browser.ts`：验证10月日期边界、新建／批量保存与事务回滚、首次ID草稿及身份原子保存、归属冲突、串日／重复行拒绝、残留补录和人工人数策略保持；浏览器覆盖三档桌面新建单行、单条／一键保存及残留补录过程，390px只检查明显溢出。

### 组合命令去重

聚光接入修改按需运行 `node --import tsx --test tests/xiaohongshu-juguang.test.ts` 与 `node --import tsx tests/xiaohongshu-juguang.integration.ts`。后者支持 `TEST_POSTGRES_URL` 指定本机隔离 PostgreSQL、`JUGUANG_ENTRY` 指定实际目标运行入口，覆盖精确公开回调、角色／同源门禁、一次性 state 的会话／应用绑定、并发消费、真实迁移与加密持久化。上游凭据未创建时，只验证官方协议结构及断网故障，不将其记为真实聚光授权成功。

授权确认页修改另运行`node --import tsx tests/xiaohongshu-juguang.browser.ts`，使用相同目标入口与隔离PostgreSQL；`PLAYWRIGHT_MODULE`可显式指定仓库已有工具包，`JUGUANG_EVIDENCE_DIR`指定最终图目录。检查原生表单及整页授权导航，外站请求仅故障注入，不向平台发送虚构授权。

下表是当前main核对的关系，其他分支或后续变化以本分支`package.json`及入口文件为准。确认覆盖相同后，同一输入下一行只选一个入口；组合已含子项不再另跑。保留旧别名兼容调用，不删除有效测试。

| 常用入口 | 已覆盖的别名／子项 |
| --- | --- |
| `test:review-workbench` | `test:pending`、`test:cards`、`test:overview`最终导入同一`review-v8.browser.ts` |
| `test:scheduling-review` | `test:workspace`、`test:collaboration-continuity`、`test:optimistic-editing`指向它；已含`test:monthly-workflow` |
| `test:assistant` | `test:collaboration-lookup`执行同一文件 |
| `test:promotion-day` | `test:promotion-chain`指向它 |
| `test:weekly` | 已含`test:meeting-discussion`；只改版本讨论可直接选后者 |

### 绩效与预算

`promotion-budget-arrangements.browser.ts` 覆盖员工发布、待定、开测、重测、转放量、恢复、批量和历史更正，用 `PROMOTION_BUDGET_ARRANGEMENTS_DIR` 指定截图目录。`performance-budget.browser.ts` 检查结束月花费、原始记录开合、新标签页、无协议时保存扣款与改选不扣、月度金额及员工只读范围。两项使用隔离 PostgreSQL 和 Vercel 运行包。

从独立工作树运行绩效与预算的相关规则测试，再用实际发布包执行 `node --import tsx tests/performance.browser.ts`。用 `PERFORMANCE_SERVER_ENTRY` 指定包的本机入口，并用 `TEST_POSTGRES_URL` 接入本机隔离 PostgreSQL 检查并发写入。通过 `PERFORMANCE_EVIDENCE_DIR` 把截图写入本轮任务目录，并用 `PLAYWRIGHT_MODULE` 指定项目已有浏览器工具。浏览器使用隔离库与测试账号，验证员工仅能查看本人确认结果，以及管理端的按档豁免、待交付、金额、归月和更正。另查管理员能从内容首页和销售首页分别直达排期与销售台账。0058 迁移测试重建上一版结构后实际执行新 SQL，核对新表为空和既有事实保持。延期按档、跨月实发、封存后补登、提前顺延、尚未交付与更正版本用规则和隔离库核对。正式 11 月数据仅作只读试算。`tests/performance-history.browser.ts` 用同一实际运行包检查分组折叠、单条确认、失败重试、核算依据变化、真实并发、旧链接及员工可见范围。投放预算与扣款用 `tests/performance-budget.browser.ts` 核对各轮预算、上限和实花，验证结束月归属、整段复盘入口、超支、月结及旧版本。`tests/promotion-budget-arrangements.browser.ts` 使用隔离 PostgreSQL 验证发布不填预算、开测与转放量的填写条件、当日安排、次日安排、复盘行对齐、预算浮框、失败重试、单条和一键保存以及已保存后更正。

## 专项目录（按需选择）

`promotion-continuation.test.ts`验证持续复盘资格、节点T+1、跳过恢复、历史口径和版本生效；`promotion-continuation.browser.ts`用实际包与隔离PostgreSQL验证生命线、原入口真实保存、付费累计保持、无新增日度行、完成与新版切换。使用`CONTINUATION_ENTRY`、`CONTINUATION_DIR`、`TEST_POSTGRES_URL`及已有Playwright；`CONTINUATION_BEFORE=1`只复现原版遗漏，不作为修复通过。桌面1920／1440／1024，手机仅溢出与入口。

`promotion-ending-boundary.test.ts`检查三种结束、暂停期间收尾、重复状态不延长日期、原真实数据与周会完整性；`promotion-ending-boundary.browser.ts`使用实际目标包、隔离PostgreSQL与双角色，覆盖收尾单条／批量保存、结束后无待办、旧页面请求拒绝补零、整批回滚、重试及原指标更正。使用`ENDING_ENTRY`、`ENDING_DIR`、`TEST_POSTGRES_URL`和已有Playwright；`ENDING_BEFORE=1`仅复现旧包多余待办，结果标明旧行为，不作为修复通过。

`promotion-state-overlap.integration.ts`使用实际目标包与隔离PostgreSQL，检查八种状态、四种前后安排来源及合法当日更正；保存零／非零、保留原阶段／指标／会议，真正冲突继续拒绝。`promotion-state-overlap.browser.ts`检查双角色八状态单条／批量保存、刷新后再编辑、失败保留及明确日期的冲突提示，桌面1920并留短录像。使用`TEST_POSTGRES_URL`、`OVERLAP_ENTRY`、`PLAYWRIGHT_MODULE`，分别以`OVERLAP_DIR`、`OVERLAP_UI_DIR`指定产物目录。`meetingReviewDecision`与严格创建门禁的区别由`meeting-decisions.test.ts`覆盖。

`promotion-discarded-zero.browser.ts`验证测试淘汰当日五项默认零、两角色真实保存、非零及503失败保留、刷新和当日状态局部更正；普通测试仍为空。使用本机`TEST_POSTGRES_URL`、`DISCARDED_ZERO_ENTRY`指定实际运行包、`PLAYWRIGHT_MODULE`指定已有浏览器工具；1920桌面截图输出到`DISCARDED_ZERO_DIR`（默认`.tools/test-artifacts/discarded-zero`）。

`pnpm test:development` 验证连接环境边界，并显式使用上海 `qiuyun_dev` 检查应用账号读写身份、跨库拒绝、建／删表拒绝、角色权限与连接上限、样例幂等及迁移空操作。只写标明的开发样例和临时权限探针，不向正式库写入。真实网页登录、保存和通道中断另按本轮实际状态核对；不因此触发全站或PDF专项。

`node --import tsx tests/legacy-month-v0.browser.ts`在真实隔离PostgreSQL与目标运行包验证2026-10历史V0只读兼容、11月正常流程、12月未确认门禁、调整原因、未发／旧版本限制，以及两角色从历史月实际创建V1。`LEGACY_V0_ENTRY`指定实际包适配器，`LEGACY_V0_DIR`指定原始证据。桌面1440与相关1024、390仅明显溢出；不回填生产历史，不触发PDF专项。

`tests/schedule-revision-gate.integration.ts`在实际包与隔离PostgreSQL覆盖发布、有效版本、取消后连续派生、历史编号保持、取消来源拒绝、真实并发及权限；`SCHEDULE_GATE_ENTRY`和`SCHEDULE_GATE_DIR`指定实际包入口与原始结果。`tests/revision-cancel-guide.browser.ts`共用一个隔离库，对照两角色同一来源的恢复入口与V2预览、真实创建、首次发布后的局部资格和关闭权限，并验证全站说明目录顺序、角色裁剪、键盘／锚点历史。`REVISION_CANCEL_ENTRY`和`REVISION_CANCEL_DIR`指定入口与证据，1440关键状态、1024及有限390按本次影响检查；仅说明变化时可用`REVISION_CANCEL_SCOPE=guide`复用未改变的改帖验证，不自动重跑旧说明五档或首屏专项。

`pnpm test:organization` 使用 `TEST_POSTGRES_URL` 指定的隔离 PostgreSQL，覆盖实际迁移、跨部门任职、核对原岗位后保留登录、并发开户与权限隔离，随后实测前端组织页、四站首页、总工作台及两个部门组织页。画布检查首帧、箭头方向、关系数量、默认职级与紧凑布局、空行收起、悬停淡出、保留连线端点、中途改选、缩放后切换和失焦恢复。另用桌面录屏观察真实指针和逐层展开。Vercel 包设置 `ORG_ENTRY=tests/vercel-server.fixture.mjs`，材料通过 `ORG_DIR` 指向本轮目录。

`schedule-placement.integration.ts`使用真实隔离PostgreSQL验证空日移动、对换至过去时间、旧改期申请批准、请求幂等、同键不同内容拒绝、并发抢占、整批回滚、跨Week／月份门禁、账号禁用、管理员封存及8号调整不改写1—7号截止对照。`schedule-placement.browser.ts`验证双角色三档真实拖拽、键盘替代、未修改关闭、改回原值、慢回填、失败保留、单层Sheet及周会默认区间，并采集真实截图和录像；`PLACEMENT_ENTRY`支持实际发布包，`PLACEMENT_DIR`指定证据目录。

`meeting-finalization-permissions.test.ts`覆盖周／月会的角色与预排期资格；`meeting-finalization-permissions.browser.ts`使用隔离PostgreSQL，双方真实点击周会会后定稿、取消确认及生成PDF；月会验证员工首次确认按钮禁用、直调403、管理员点击成功，已确认后既有文字编辑可用，最终封存仅管理员、封存后双方仅保留文字修订。`MEETING_PERMISSION_ENTRY`可指向实际发布包，`MEETING_PERMISSION_DIR`指定三档桌面截图与实际操作录像；服务端与浏览器时钟固定一致。原`test:meeting-discussion`应完整通过，不再把员工按钮禁用列为已知限制。

`pnpm test:meeting-print` 使用本机隔离PostgreSQL和真实PDF接口，覆盖双方生成／下载／归档缓存、当前来源口径月会、空态周会、三档桌面及390px明显溢出、MiSans与原生浏览器竖版打印，核对打印后恢复折叠及冻结JSON不变。`MEETING_PRINT_ENTRY`可指定正式运行包适配器，`MEETING_PRINT_DIR`指定证据目录。非空周会、Week 5、宽数值及长文字另用同一冻结样本对照原版与候选，并将所有PDF逐页渲染查看。

`pnpm test:navigation` 使用实际Astro路由与8篇隔离样本，覆盖管理员／员工、1920／1440／1024px的快速／800ms／2500ms切页，以及七模块公共细线、保留原页、键盘、取消返回、连续导航、前后退、草稿取消与失败回退。快速按HTML及样式的实际就绪时间判断，不能把网络控制延迟当作完整就绪时间。另验减少动态效果和390px明显遮挡／溢出；截图与原速录像保存到 `NAVIGATION_EVIDENCE_DIR`，实际查看后按验收规则清理。`NAVIGATION_ENTRY`可指定正式Vercel运行包的本机适配入口，保持同一夹具和用例。

连续切页另逐帧断言细线不中断。已有完整验收结果时，`NAVIGATION_ONLY_RAPID=1`可只补跑该段并更新原结果；该模式不能代替首次完整运行。

`private-sources-compat.integration.ts` 使用真实PG及 `PRIVATE_BASELINE_SOURCE` 指定的正式旧源码，验证兼容读取、旧写入拒绝、新JSON往返、原月未变及并发。正式0049触发器同时安装到共享PG／PGlite夹具；发布包验收可通过 `startPostgresFixture({entry})` 指定实际打包服务入口，数据仍只在临时库。

`pnpm test:private-sources` 使用本机 `TEST_POSTGRES_URL` 创建独立临时 PostgreSQL，运行正式构建组件、API和PDF渲染器；完成后清理临时库，不读取生产环境。`PRIVATE_SOURCE_EVIDENCE_DIR` 指定产物，`PRIVATE_SOURCE_KEEP_SERVER=1` 可保留本地预览进程供查看。覆盖来源增删改、零／缺值、旧口径拒绝写入、失败重试、慢保存新输入、角色、月会实时／冻结对照与三档桌面；159人自然来源不混入推广成本。前置缺费专项对照尚无消耗记录与真实登记0元，表格、汇总及只读录入均保持区别。首屏与操作分别录制，最终图须查看后按验收规则清理。纯规则见 `private-sources.test.ts`，当前封存主流程 `scheduling-review.integration.ts` 使用同一新格式。

`private-costs-repair.browser.ts`从旧口径真实打开录入器，复现仅课程实际推广、排期含讲义及已存全空提前排期，验证独立完整性、真实0记录、无私域上月的平台比较、保存成功后503读取与只读重试、慢刷新新输入、切月竞争、默认折叠和冻结六个月趋势。`COST_REPAIR_DIR`指定证据目录；`COST_REPAIR_ENTRY`可指定实际Vercel运行包适配入口，同一隔离夹具执行。专项另验证0／1／2／6有效月、真实0和断线、平台多月而私域单月、月会来源与结果同一外壳、桌面每行三项、总消耗及五项成本走势贴近数据并填满右侧及56px图高，无轴线／默认月份；两月裁剪范围及无数据提示；历史仅六项结果及人数，无趋势、环比或来源表；来源两组全关／分别开／全开再关闭的实际行高、文字到分割线及展开表格间距。桌面1920／1440／1024与有限390px，截图及PDF必须实际查看后按验收规则清理。

`pnpm test:meeting-transfer` 使用本机隔离 PostgreSQL，将同一批含多版冻结材料、决定继承／撤销／更正及上海月界的样本交给正式基线与当前实现。指定已独立安装和构建的基线工作树 `MEETING_BASELINE_SOURCE`；`MEETING_TRANSFER_DIR` 指定产物目录。逐项核对决定、上下文、时间线、周／月材料、旧版材料、接口完整 JSON 和实际页面正文，并在 TCP 层计量数据库返回字节与查询次数；覆盖深层帖子引用、非字符串误匹配、草稿、失效版及缺缓存材料的V4旧草稿阶段选择器。比较不连接共享 Neon，样本变化不能当作正式月流量比例。

`pnpm test:network-transfer` 使用本机隔离 PostgreSQL、TCP转发计数及真实浏览器，核对提醒全部字段、两小时边界、旧修订排除、悬停不读动态页、一次实际导航、SSR复用、一分钟计时器、恢复合并、慢读取期间的保存刷新和失败恢复。`NETWORK_EVIDENCE_DIR` 指定目录；`NETWORK_BASELINE_RESULT` 可传原版结果，严格比较口径和数据库返回字节。原版测量须先检出并构建对应源码，再用 `NETWORK_BASELINE=1` 运行同一夹具；样本字节变化不当作正式站月度节省比例。计时器专项使用浏览器时钟，实际后台观察另走当前冲突专项。

当前按本次影响验收桌面。手机不作为日常填写场景，轻微排版问题暂不扩改；只检查受影响的明显遮挡、页面级溢出、关键内容／关闭入口不可达及新增回归。专项既有多视口能力按需使用，不要求每次扩充样张；仅桌面方案的触屏禁用检查不代表手机排版通过。

月度主流程由 test:scheduling-review 验证，周会仍走会前／会后与冻结PDF；原租约、强制刷新及锁名额专项仅作旧实现参考。

HTTP回归直接调用正式入口，使用本机隔离PostgreSQL。普通内容最后成功保存生效，危险历史影响与管理员封存保留实际预览凭据；不向共享Neon写虚构数据。

`pnpm test:pauses` 验证管理员、员工访问旧团队暂停接口均返回 410，不能创建、延期或恢复批次。`promotion-pauses.test.ts` 验证退役迁移仅结束有效批次，保留历史窗口、关联和审计，不生成零指标。迁移不由浏览器测试连接共享库执行。

`pnpm test` 运行现有业务规则检查与 `auth.test.ts` 的独立内存 PostgreSQL 认证测试，覆盖哈希、初始化幂等、会话撤销、角色来源、CSRF 和多实例限流。

登录与认证改动可选`pnpm test:browser`，年度规划改动可选`pnpm test:annual-plan`，不因其中一项变化同时运行两者。需要构建的专项共用一次有效构建。浏览器使用`auth.fixture.ts`自带的PGlite、虚构账号与独立端口，不连接`.env`中的共享Neon数据库。

### 跨平台测试工具

从仓库根目录运行 `pnpm test`，由 Node 展开测试文件匹配规则。浏览器专项使用独立的本机 Playwright 和 Chromium，不随 Git 或其他电脑的依赖目录复制。首次安装可在项目根目录执行以下命令，已有工具时复用。

```sh
npm install --prefix .tools/tooling --no-save --package-lock=false playwright@1.64.0
node .tools/tooling/node_modules/playwright/cli.js install chromium
```

`tests/playwright.mjs` 优先读取 `PLAYWRIGHT_MODULE`，可传本机绝对路径、相对当前工作目录的路径或文件 URL。未指定时查找项目内 `.tools/tooling/node_modules/playwright/index.mjs`，再尝试已安装的 `playwright` 包。自定义 `PLAYWRIGHT_BROWSERS_PATH` 时，安装和运行使用同一目录。验证目录可用绝对路径或相对于项目根目录的路径。截图与录屏按[协作约定](../AGENTS.md#7-验证与收尾)暂存和清理，不放入网站公开资源。

产品 JSON 与课时规则用 `node --test tests/product-json.test.mjs tests/product-hours.test.mjs` 核对。产品目录用 `NODE_ENV=test ORG_ENTRY=tests/vercel-server.fixture.mjs node --import tsx tests/products.browser.ts` 检查实际 Vercel 构建。先指定本机隔离库 `TEST_POSTGRES_URL` 和本轮验收目录下的 `PRODUCT_DIR`。需要指定浏览器路径时设置 `PRODUCT_CHROMIUM`。覆盖加载框稳定性、年度拖动复制、分步说明、时长与排课原则分行、编号联动、键盘操作、上线状态、删除与撤销、班别代码、班别复制和删除、历史日期保留、可选课前安排、课件跳转、题量表头与旧表兼容、收款方式变更、草稿上线保护、删空年度与撤销、跨年复制、草稿、生效、恢复、并发与访问保护。用 `node --test tests/product-hours.test.mjs` 检查小数课时、区间、合班与解除合班、跨阶段分配、删除阶段与配套计次。浏览器验证分阶段录入、选择引用和独立修改。浏览器同时核对固定时长的合计、草稿保存与重试、更新版本前的页面和接口拦截。总工作台入口变化时也运行 `tests/company.browser.ts`，指定同轮的 `ORG_DIR`。

首页测试用 `pnpm test:home` 启动构建后的 Node 服务，Vercel 运行包设置 `HOME_ENTRY=tests/vercel-server.fixture.mjs`，已启动的隔离服务可指定 `HOME_ORIGIN`。`pnpm test:organization` 覆盖总管理员首页按身份输出、键盘切换、品牌节点与位置不变、前后退和返回原站无整页请求、组织与人员管理和跨角色直达权限。首页测试区分首帧、主动换站和减少动态效果，核对底色和内容过渡。检查三站入口、首屏底部编号与箭头对齐、阶段链接键盘跳转、工作流交接、协作场景、九图轮播、暂停、键盘、减少动态效果和缺图提示，检查脚本接管前后标题位置、品牌图形、桌面首屏与页面级溢出。设置 `HOME_EVIDENCE_DIR` 指定本轮项目内的临时截图目录。

可选 `--wide-only`、`--first-paint-only` 或 `--record-only` 分别核对宽屏、首屏和录制轮播。人工核对真实标题、封面可读性和入口，必要时从首帧观察过渡。

品牌图形接入时，首页专项实际读取SVG并核对首屏／页脚图片加载，公共UI专项核对各业务页共享侧栏图形、名称、返回首页链接及手机隐藏。另用修改前后的页面几何核对顶栏、登录表单、侧栏品牌区和导航起点，覆盖慢图片、刷新与跨页保留；实际查看首页1920／1440／1024px及登录／工作台390／320px的整页与局部图，不以图片标签或尺寸断言代替视觉验收。

公网验收只做已授权账号登录、读取和无权限请求，不向共享业务库添加虚构数据。构建前需使用 Node 22；本机工具目录、测试产物及数据库备份不会提交或发布。

登录回归使用隔离库复现短账号／非法格式的422，页面按已知错误代码显示原因，不透传服务端详情；同时检查401凭据、403拒绝、503不可用与非JSON校验错误，输入、焦点和重试保留。桌面及390／320px实际截图查看，不能将输入校验统称为服务故障。

`deployment-origin.test.mjs` 使用真实 Astro 请求构造与来源中间件，覆盖本机配置下正式 HTTPS 域名的同源表单、伪造转发域名及外站拒绝；公网发布还须按部署指南检查真实表单请求。`test:weekly` 需要上述本机 TEST_POSTGRES_URL，串联新建、来源准备／多人协作和冻结版本讨论回归；包含 `meeting-create.browser.ts`，从新建弹窗实际填写和提交，覆盖上海时间保存、空标题、失败保留输入、非 JSON 错误、断网与连续提交防重复，再运行当前准备、草稿、会前／会后与PDF流程。

旧 `meeting-presentation.browser.ts` 保存前版布局场景，当前流程由 `test:workspace` 与 `test:meeting-discussion` 验证；该旧用例，检查定稿结果与结论优先、两类标题资料入口、草稿布局与输入保留、桌面内容关系、长文字完整、汇总包含未选入但已满足复盘资格的本期实际跑量、实时资料与不可变快照分离、会前／会后及跨日生效日、月例会空态。使用隔离PGlite；原始截图与录像位于 `.tools/test-artifacts/meeting-presentation/`，可通过 `MEETING_PRESENTATION_DIR` 指定新目录。

旧 `meeting-finalization.browser.ts` 保存前版内联录入流程断言；当前定稿流程由综合验收替代，旧用例，覆盖定稿缺项定位、原生指标范围错误、已确认隐藏字段的精度、来源指纹冲突、非JSON错误与断网保留、取消和重复提交，以及真实按钮生成并跳转会前V0／会后V1。全部写入隔离PGlite，`MEETING_FINALIZATION_DIR` 可指定产物目录。

`meeting-card-rules.test.ts` 覆盖当前卡片纯规则；旧 `meeting-compact.browser.ts` 保留前版流程场景，涉及非零首末日、暂停后转化和中间零值、点击率区间保留复核、逐日当日状态、已填／待填统一排序、自动标题持久化及自定义保留、半填写事项、稳定行删除和会后流转。专项检查四档桌面草稿／V0／V1及完整页面；旧草稿缺状态字段时，无需手动刷新即按真实日度补齐，验证读取不写库、保存保留且不改指标／输入／指纹、无日度记录不猜测；旧定稿缺状态不补造；`MEETING_COMPACT_DIR` 可指定隔离产物目录。

历史迁移含特定导入批次断言，隔离测试从当前 schema 建立业务结构，再执行本次认证 SQL；不会修改已共享的历史迁移，也不会使用真实业务数据补足断言。Chromium 系统库与中文字体可在 `.tools/system/` 解压，并用 `LD_LIBRARY_PATH`、`FONTCONFIG_FILE` 提供，避免修改系统配置。

年度规划测试覆盖半月边界、付费子区间汇总、自由备注、旧快照恢复、乐观锁、管理员权限、年度复制和并发防覆盖。设置本轮的 `ANNUAL_PLAN_DIR` 和目标包入口 `ANNUAL_PLAN_ENTRY` 后，用 `NODE_ENV=test node --import tsx tests/annual-references.browser.ts` 检查跨年追加、原地保存、永久删除已停用规划，以及月会与提前排期的保留和来源提示。追加迁移从上一个完整结构快照在隔离 PostgreSQL 验证，浏览器同时检查桌面全年对齐、跨页初始化和手机编辑。

`pnpm test:workflows` 在构建后验收延期逐日理由、实发原子提交、改期权限与并发审批、临时分类、非推广筛选、跳过／恢复及同类基准，并检查桌面与手机交互。`schedule-workflow.test.ts` 验证纯规则和事务，迁移测试从上一结构快照验证历史补齐与快照保留。

`pnpm test:reviews` 在构建后使用隔离账号验收待定区间、次日计划、阶段快照版本、服务端例会引用、私有图片和桌面／390／320px 跨页布局。`promotion-intervals-snapshots.test.ts` 覆盖时间边界、手动恢复、历史影响确认、节假日交叠、任意时间段聚合、成本、缺失与快照不变；`review-intervals-migration.test.ts` 从上一结构验证追加迁移与旧会议保留。

`node --import tsx tests/meeting-arrangement.browser.ts` 在构建后用隔离 PGlite 验证居中表头与例会状态上标、仅例会次日安排采用状态／修改两行、普通下拉分支保留、表头来源链接、原位更正及资料读取不打断原行草稿；覆盖 1920／1440／1024／390／320px、最长复测文案、指标宽度、字体、边缘避让、Esc／焦点、未保存取消与切换、批量互锁、断网重试、冲突及减少动态效果。截图与录像默认保存在 `.tools/test-artifacts/meeting-arrangement/`，用 `ARRANGEMENT_EVIDENCE_DIR` 可另设目录，实际查看后按验收规则清理。

## 界面一致性验收

下面的尺寸、位置和颜色说明现有专项覆盖的实现。先验证使用者能否读懂、完成、取消和恢复操作。按[设计原则](../docs/DESIGN.md)比较同一内容下的效果，观察实际文字、控件、焦点与状态变化。遇到断言失败须查明原因。获准改版确实改变布局时，在对应任务中说明依据，保留行为覆盖并同步检查，不能跳过失败或放宽检查迁就样稿。

表单、短弹窗及空状态调整先检查真实内容和受影响的共用入口。周／月会事项与投入区见 [compact-meeting.browser.ts](compact-meeting.browser.ts)，逐日仲裁见 [performance-compact.browser.ts](performance-compact.browser.ts)，来源及任职见 [sales-trial.browser.ts](sales-trial.browser.ts) 和 [organization.browser.ts](organization.browser.ts)。按需要选择专项，使用隔离数据库与实际构建包。先量单行控件的实际高度，再确认长内容增高、正文滚动、保存重开及草稿保护；纸面受影响时实际生成并查看 PDF。

表格检查表头、单位、说明与正文能否清楚对应。现有录入表专项测量居中偏差，阅读表按内容对齐。推广专项同时测量例会上标与主文字位置、行高、普通安排无上标，以及浮层原安排不含展示标记；版本资料入口使用中英文标签，测量实际文字 Range 与 SVG 的中心及间距，并实际查看局部截图。

公共几何、共享表单或Inspector变化时可选`pnpm test:ui`，复用有效构建，使用隔离库和虚构账号。该专项覆盖1440、390、320px及六页工具栏、标题和正文留白，公共误差不超过1 CSS px；局部文案或无关修改不默认运行整套。推广每日与历史切换同时比较顶栏、按钮的DOM身份与坐标。

Inspector 验收检查左侧列表节点持续存在、无文档请求、滚动和筛选保留，以及快速选择、未保存取消、Esc、焦点返回、浏览器前进后退、移动端与减少动态效果。非推广检查同名排期独立分组、首轮／二轮基准隔离、分类明细与排序、保存刷新及网络失败保留输入。异步详情还需通过排期工作流和年度规划回归检查旧响应不会覆盖新选择。

`pnpm test:inspector-loading` 使用隔离帖子与可控响应，在1920／1440／1280／1024／390／320px验证排期详情初读空分组高度为0、500ms后单处加载、空结果不移动资料起点；保留真实待办分组、失败可见和重试、切帖/关闭后旧读清理及减少动态效果。截图及1440px录像保存在`.tools/test-artifacts/inspector-loading/`；`INSPECTOR_LOADING_DIR`可指定目录。`INSPECTOR_LOADING_BASELINE=1`仅用于修复前记录空分组边框的复现。

非推广分类汇总七列单层表头、同类两轮上下排列，分类下方展开与平铺共用带阅读量和操作列的七列真实记录节点；无轮次筛选。比较两轮不同样本、缺失不补零、展开不导航、切换保留节点和分类展开，以及 Inspector 草稿。辅助信息实际字号不低于 12px。

当前展示方式和筛选分别操作。发布专项核对抽屉样式、字段布局、操作可达性与长内容滚动，覆盖未保存保护、权限、分享文案、历史空链接和日历卡片的真实状态。

完整日期时间验收覆盖新建／编辑／改帖、发布及管理员更正、员工改期申请、例会创建：检查共享日期／时间控件、标签与输入对应、原字段同步、完整必填、默认／只读／禁用、失败保留及实际保存后的上海时间，已有精确秒数不得因补链接而改变。日期区间继续只有日期。六页原生控件计算字体与统计／详情操作区字号、字重、主要动作可用性同时核对。

全局规则变更还需检查所有适用消费者：设置、例会创建／编辑、年度编辑、待定区间、阶段筛选和推广历史更正的真实控件规格、只读样式、窄屏溢出，以及长表单滚动后头尾稳定；不以只验证当前页面代替全局检查。

跨模块核心行为或全站基准变化才扩大回归；按[本轮检查选择](#本轮如何选择检查)组合受影响专项并去重，不再沿用历史批次的整套串行命令。

新增复用模式时更新[真实接入例子](../docs/code-study.md#共享界面接入)及行为测试。公网检查使用匿名只读请求，业务写入全部在隔离库验证。浏览器触发导航后先等待请求完成，再直接核对隔离库，避免与 PGlite socket 的会话查询交叉。

`pnpm test:publication` 在构建后验证统一未来时间登记、完整分享文案、历史空链接、旧预约接口停用、权限和并发，以及 1440／390／320px 默认月历、发布状态与推广身份、同日多帖、两行卡片和长标题单行省略、详情打开后的布局、筛选、点击日期新建、未保存保护和失败保留。`publication-workflow.test.ts` 用固定北京时间验证 17:00 登记 20:00、历史边界、到期理由推进及更正留痕；原迁移兼容测试继续保留。业务写入仅使用隔离库。

`pnpm test:registration` 验证 2 小时尚未登记、改期的实时审批边界、新旧统一 2 小时，以及 1440／390／320px 待办／资料／历史分层、逐日草稿保留、单一正文滚动与固定头尾、手机背景锁定和编辑表单转审批。`registration-deadline.test.ts` 使用固定时间验证临界点、按真实发布时间结算、逐日原因、追加迁移、历史状态修正及人工原因保留。

权限验收通过 `business-permissions.test.ts` 和 `pnpm test:interaction` 的真实设置入口检查：默认矩阵、逐账号直接／审核／关闭、复合修改整体审核、新建不提前落库、重复提交与审核、授权撤销、过期申请和删除阻断。日期核对 SSR 与异步回显一致；详情读取在 100／450ms 内无加载闪烁，慢请求只出现目标面板一处加载；来源卡片保持原样。关闭动画中原生 dialog 仍打开，结束后关闭；减少动态效果无额外等待。站内未保存保护操作真实应用确认框，取消保留输入、选择、滚动与焦点，浏览器刷新另验原生保护。

业务确认默认继续编辑，取消保留焦点、输入和滚动。取消排期确认后标记撤下，保留帖子与版本；永久封存确认后整场只读。

`pnpm test:timeline` 在构建后使用隔离库验收首次业务日期、末日空下一步、次日计划、无 ID／指标的当日暂停、其他帖子草稿与公共节点保留、排期 Inspector 未保存保护、整篇不复盘及恢复、排期待审和分类配置回填；检查 1440／390／320px。规则与迁移测试补充历史开始日提前／延后、最早缺口、冲突预览与归档、请求幂等、指纹防覆盖以及旧解析帖事实保留。

首次安排与排期待审回归额外检查：每日首次行的桌面高度与条件字段、无活动明细旧终态不进入首次队列且接口拒绝重启、历史状态筛选、设置无重复入口、审批沿用台账行、详情正文／差异／日期的 `scrollWidth` 不超过 `clientWidth`。`pnpm test:interaction` 保留旧审核地址兼容访问与原权限断言；排期审批从实际排期入口验收。

`pnpm test:pending`、`test:cards`、`test:overview` 共用 `test:review-workbench` 的第八版正式组件验收；首次推广安排、历史区间与更正继续由 `test:timeline`、`test:reviews` 检查。

`pnpm test:review-workbench`（`review-v8.browser.ts`）在 1920／1440／1280／1024／736／390／320px 使用正式路由与隔离业务事实，覆盖五篇测试空态、多条直接录入、混合状态、只读成本、大金额、状态气泡、暂停／待定默认零与真实跑量、缺 ID 轻量气泡原子提交、淘汰残留按版本／日期选择及重复拒绝。服务端与浏览器同步跨上海午夜，验证顺序开放、数量、节点／输入／焦点保留；同时检查非推广六列表头与原始明细节点、真实 MiSans 字形、100／450／800ms 读取反馈、导航进度、自然入场录像、关键帧及减少动态效果。产物在 `.tools/test-artifacts/review-v8/`，逐项查看后按验收规则清理。

`pnpm test:motion`使用隔离库在1440／1280／390／320px逐帧检查排期详情、发布、编辑与改帖的面板几何、遮罩、日历和滚动锁；另验快速重开、嵌套确认和减少动态效果。退出期间不提前隐藏，动画结束再关闭，终帧误差不超过1px。记录在`.tools/test-artifacts/panel-motion-regression.json`；共享控制器变化按不同接入补相关消费者，局部内容修改不追加全部跨页套件。

推广汇总计算与审计分类继续由 `promotion-overview.test.ts`、`promotion-audit-view.test.ts` 验证，零分母为“—”，未登记不当作零。浏览器通过阶段节点就地展开每日表及表尾汇总，点击记录打开 Inspector；旧条形视觉断言不再作为通过条件。

推广行内资料由 `test:cards`／`test:review-workbench` 覆盖：不打开重复录入 Inspector，资料气泡只读呈现文档、帖子链接和 ID，原指标与选择保留；缺失 ID 仍可补填并与日度事实原子保存。`meeting-arrangement.browser.ts` 检查五档视口、复制、无导航／无重复表单、视口避让、Esc／焦点及查看资料不打断安排草稿；例会明细和资料继续由例会内联／展示专项验证共享行为。

`test:ui` 覆盖六页公共容器与 Toolbar、拆分日期时间、日度单帖暂停、分类就地展开、平铺节点保留、Inspector 未保存保护及历史编辑弹层。`test:motion` 保留公共面板逐帧几何验证；展示节点动效由 `test:review-workbench` 实际录制并检查关键帧。

`promotion-precise-state.test.ts` 验证精确后继、暂停／待定非零、空字段不能补零、状态与指标分离、终态当日、幂等／指纹／权限、真实日度与历史 PATCH、残留归属和区间追加、兼容迁移及快照不变。`node --import tsx tests/business-read.browser.ts` 专测共享读取的延迟、单反馈、替换取消、失败清理、Inspector／Dialog 关闭及导航取消。

`pnpm test:status-correction` 使用正式页面与隔离数据库，在 1440／1024／390／320px 验证测试／放量误选淘汰后仍有“修改”、气泡内再次编辑、恢复原状态、数字与其他记录节点保留、恢复合法次日安排，以及完整刷新后再次更正。资料查看后仍能原位更正且保留输入，桌面录制操作过程，截图与结果保存在 `.tools/test-artifacts/status-correction/`。服务端测试同时约束原状态后继、终态之后不得重启、指标不丢、幂等和旧指纹拒绝。

`meeting-inline.browser.ts` 是旧内联流程专项，未串入当前 `test:weekly`；当前创建、准备与版本讨论以 `test:weekly`、紧凑总览以 `test:meeting-ledger` 验收。旧脚本保留的覆盖意图如下，运行结果须单独记录，不能视为当前命令已通过：检查默认总览、周／月类型、候选确认、旧版卡片布局（不作为当前例会布局要求）、内联点击率／观察／行动、未完成非推广草稿、非推广即时写入、保存草稿返回、会前 V0／会后 V1、来源变更拦截和冻结版本；跨上海午夜核对当天事实与次日决定、锁定、修改理由和数字保留。`meeting-decisions.test.ts` 验证会前不生效、同日最新版、跨日历史、旧更正不覆盖新版本、暂停／淘汰次日生效。旧 v2/v3 与附件继续由 `test:reviews` 验证。当前原始证据在 `.tools/test-artifacts/meeting-delay-fix/`，本轮桌面优先。

`pnpm test:non-promotion` 使用正式组件与隔离 PGlite，检查行／标题／显式操作三入口、同名独立帖子与7／15天身份、资料完整及缺失、跨月排期新标签定位、草稿保护、键盘与焦点、滚动后顶部工具栏保持吸顶、保存后重开、分类与平铺、静态截图等待动效结束、220ms 公共动效及减少动态效果。实验日期原列核对上海实发日与7／15天应复盘日，覆盖待填、历史、分类、跳过及保存后回显、字体和溢出。日期截图增加1920／1280px，完整交互覆盖1440／1024／390／320px；原始证据默认位于 `.tools/test-artifacts/non-promotion-inspector/`，可用 `NON_PROMOTION_ARTIFACT_DIR` 指定新批次目录。

例会布局回归检查总览／对象页互斥、唯一标题与保存、非推广自然高度、已有／缺失 ID 常显及 ID 更正不改变来源指纹。明细在视口中部、底部及冻结态验证气泡、Esc／外点与坐标／滚动不变，不再以全页跨类型等高作为通过条件。`schedule-workflow.test.ts`、发布与登记测试覆盖改期硬删除、失败／驳回保留、旧修订拒绝、实发更正清理、multipart 审批副本和清理幂等；共享业务库只运行已授权真实数据清理，不写入虚构验收数据。

`test:workflows` 同时运行 `latest-delay.browser.ts`，用隔离帖子复现20日→22日排期、23日18时实发；核对旧原因实际删除、最新一条原因与晚发布1天、改期理由保留，并保存桌面截图和录像。

旧专项 `meeting-non-promotion.browser.ts`（未串入当前 `test:weekly`）的覆盖意图：仅推广勾选与非推广必处理提示、已填／待填同网格、实发日加7／15天默认、前置首轮、草稿日期保留、资料气泡悬停／点击／键盘／新标签与缺失、定稿全量门槛及冻结不变。1920／1440／1280／1024px 截图和实际气泡录像需查看；`MEETING_NON_EVIDENCE_DIR` 可指定产物目录。

`pnpm test:retest` 在构建后运行设置／全站字典／复测专项，使用隔离PGlite，覆盖权限、旧规则停用、内联新增及失败保留、全站选择、旧规则样本仍复盘、日度真实写入、会前／会后及锁定继承。`RETEST_EVIDENCE_DIR` 可指定四档桌面截图目录；截图仍须实际审阅。规则与0037兼容迁移验证纳入 `pnpm test`。

`pnpm test:meeting-discussion` 使用隔离PGlite或显式指定的本机PostgreSQL检查最新版本只读／编辑、冻结指标、另存版本、定稿取消、白名单与并发拒绝、同一期9份样本、推广人工率版本去重、会后PDF自动生成／上传／下载及旧版本只读。`MEETING_DISCUSSION_DIR` 可指定四档桌面、录像和PDF产物目录。新生成周／月会及浏览器打印应为A4竖版；逐页渲染检查宽表、长金额、Week 5、长结论与事项、可点击资料和页码，核对文本完整、表头重复、无空白页或页外内容。不能以文件生成成功代替验收；`meeting-pdf.test.ts` 验证旧横版字节不变、新版本生成与缓存、失败／中断／并发重试及0038兼容迁移。

例会版本编辑专项 `test:meeting-discussion` 覆盖默认只读、最新版本原位修订、每版草稿反复保存与同号定稿、冻结指标、常显pp与对应样本、模式退出保护、历史回溯确认及生效日锁定；实际生成网页同款与浏览器打印PDF。`meeting-version-workflow.test.ts` 验证冻结补展示不改原JSON、并发与白名单、事项撤销冲突及版本失效。旧编辑器入口不得作为定稿修订路径。

版本草稿专项还检查 V2→V3 草稿→反复保存→会后 V3、草稿不生成PDF／业务效果、旧版本指标保留、并发拒绝与跨午夜文字修订；0040迁移验证旧快照和未完成文字不丢。四档编辑事项表必须核对实际文本框／选择／复选框中线、表头居中与长文字左齐，百分比和 pp 同行及颜色，不再只验顶边或样式声明。

版本保存保护覆盖仅切编辑、打开输入、改回原值与进度恢复后的按钮置灰；前端和事务均阻止空修订。首次建草稿确认默认继续编辑，取消不写入且保留输入；同版实际修改直接保存，已存草稿无需再修改即可定稿，会前维持原方案仍可转会后。确认框四档截图等待动效结束，标注真实视口，不以文件名代替尺寸核对。

`initial-arrangement.browser.ts` 使用正式每日组件与隔离PGlite验证首次安排并入主表（`INITIAL_RUNTIME_ENTRY`可指定Vercel运行包）：五个无值禁用框、真实零值仍可填、初始浮层、可空截止日、理由必填、失败重试、同表其他指标节点／输入／滚动保留、关闭与导航取消、跨午夜旧草稿保留及T+1开始。1920／1440／1024／390／320px检查标题、计数及操作文字／图标完整中线、12px可见间距、最长名称／状态和内部横滚；同时查看年度、排期、历史／补录、非推广与例会的适用操作组。规则测试区分显式null／省略、有限清空、单条派生灰行与开始后次日开放，不把DOM断言或截图生成视为视觉验收。

条件态验收须进入本次涉及的真实可见状态。修改首次安排时，按相关断点检查`wait_continue`的截止、气泡、取消与失败重试，以及真实中线；数据表按变动选择非空、长名称／数值、禁用或错误样本。只有涉及附件／生成操作组时才检查PDF生成中、已有文件与手动附件，不要求无关模块运行PDF。移动台账仅在受影响时核对重叠与入口。实际读取公共样式生效后的字体与宽度并看图，不能用默认空态、隐藏表头或CSS声明替代。

`pnpm test:data-ui`是数据表与操作区的条件态专项，包含首次安排及`data-interface.browser.ts`，用隔离PGlite覆盖长状态／数字、非空数据、权限、附件操作与保存错误。仅在本次影响这些条件态时选择；与`test:ui`已有覆盖去重，不固定成对执行。产物仍须实际查看，不能只记录命令通过。

`pnpm test:meeting-ledger` 使用隔离PGlite验证紧凑会议列表，覆盖1920／1440／1024／390／320px单条、多条、长名称、草稿、会前／会后、修订草稿与旧定稿PDF并存、历史失效版和附件。比较公共正文边界、标题／记录起点、动作及手机重排；验证菜单键盘／焦点、删除取消／真实删除、员工权限、真实PDF失败重试和附件上传。实际字体须为MiSans。五档截图及1440／390px冷启动、刷新与操作录像在 `.tools/test-artifacts/meeting-list/`；实际查看后按验收规则清理，不以全列居中或固定行高替代阅读层级验收。

公共工具与阅读表验收：`test:collaboration-lookup` 当前运行工作台助手回归，`test:meeting-ledger` 核对公共边界、名称入口与时间信息，`test:non-promotion` 保留Inspector、键盘及未保存保护。多人保存按新的冲突专项验收，不再等待占用姓名或有效租约。

分类宽度专项：`test:non-promotion`分别记录1920／1440／1024／390／320及临界宽度的收起、单展开、多展开，比较汇总／明细左右边界、单横滚和Inspector可用宽度；不能以平铺通过覆盖分类。例会专项检查名称版本、集中元信息、直接读取与更多维护的视觉层级及草稿/PDF版本来源。

`pnpm test:accounts` 使用本机真实PostgreSQL及实际0042迁移，验证统一防重、创建／修改并发、两种角色创建、身份及会话保留、失败重试、用户名登录与助手键盘／触屏。助手从左栏／手机账号菜单打开，检查开合不移动表格及操作可达。

`pnpm test:assistant` 使用隔离PGlite和正式页面，检查1920／1440／1024／390／320px推广与排期的入口、首屏、23条分页、详情末尾、返回位置、空态与失败重试；同时验证指标草稿／节点不变、六页1024×600短窗口、键盘、减少动态效果和持久侧栏跨页状态。`ASSISTANT_EVIDENCE_DIR`指定产物目录，稳定截图和桌面／手机录像仍须实际查看。

`pnpm test:moments` 使用正式发布Sheet与隔离PGlite，检查1920／1440／1024／390／320px下管理员／员工的两项默认未选、缺项焦点与零请求、键盘、失败和关闭取消保留、保存及既有登记隐藏；覆盖排期／查帖历史、不同步／历史旧帖、五档真实延期长表单的头尾稳定。`MOMENTS_EVIDENCE_DIR`指定截图及桌面／手机录像目录。发布与权限规则测试同时验证服务端422、当前排期复核、确认继承、审核预览／批准／拒绝及旧快照无新键；不连接共享数据库。

`pnpm test:summary-controls` 使用隔离PGlite的1000条排期及12项可复盘事实，检查五档月历／台账／筛选／零值卡片的主标签与数值内容组中心、8px间距、真实字体及横滚首尾。管理员桌面和员工触屏通过正式批量接口覆盖保存中、503失败保留、重试、成功与禁用回显；计数截图不直接改DOM。相关文字、标点和内容组仍须实际看图，几何断言不替代视觉判断。

固定服务端业务时钟的浏览器用例同步设置页面时钟，保持日期口径；写入版本使用原修订、单调更新时间及来源指纹，不以浏览器时间代替。缩放检查保留同一输入，多窗口仅用于实际并发。

### 月度运营看板

`pnpm test:monthly` 使用正式SSR／API及隔离PGlite，覆盖两角色、2小时与严格超过48小时、归因去重、改期去向、跨月发布／费用、测试淘汰残留与失败V0改V1、放量淘汰、真实零值和缺失。按1920／1440／1024／390／320px记录概览、图表、展开原因、分类消耗、空跑及空态；另验手机入口、读取失败重试、慢响应及跨上海午夜。最终实际查看稳定图和桌面／触屏录像，不以生成数量或几何测量替代审查。

同一命令同时运行`monthly-delay.browser.ts`，使用27篇应发、25篇已登记、7篇延期的隔离样本，验证全部7/25与运营2/25、混合／未知归因、未发布运营原因不混入分子、零分母和真实零延期。两角色五档分别检查卡片选择与原位更新、明细定位、四项图例与分段合计；刷新、月份／学科／分类、失败重试保留选择，键盘及桌面／触屏过程独立验证。`MONTHLY_DELAY_EVIDENCE_DIR`可指定本轮图库目录；稳定截图与完整关键过程仍需实际审查。

月度运营专项同时在年度页与看板检查桌面同组导航的实际行间距，管理员／员工对照；390／320px核对月度入口仍在账号菜单，移动底栏保持原项目数。

`pnpm test:first-paint` 使用正式SSR／React与隔离PGlite，覆盖五档冷缓存直接进入、暖缓存刷新、核心字体脚本1200ms与提醒800ms延迟，以及提醒失败恢复。CDP早期截图不等待fonts.ready，强制核对实际使用MiSans，并比较逐帧文字宽度、提醒高度、导航位置；桌面／手机录像与稳定截图仍须实际查看。七个工作台页面复查共享head接入。

非推广计划专项：pnpm test:non-promotion-plans使用正式HTTP和隔离PGlite，验证三方式、原帖跨版本身份、即时可选15天、累计截止与T+1、服务端计算、调整／取消／跳过恢复、员工审批和真实PDF。五档截图分别记录历史、原始量Inspector、持续计划、7天／15天合卡；失败重试与桌面／手机录像独立检查。TEST_POSTGRES_URL指向本机隔离服务后运行node --import tsx tests/non-promotion-plans.postgres.ts，按0042真实结构执行0043并核对旧事实、原唯一键和并发追加。自定义不计7／15基准，旧改版事实只读，不再沿用把每版作为独立新样本的旧断言。

运营类型专项：`pnpm test:operation-types`使用真实HTTP、隔离库和浏览器，覆盖四类建帖、草案／发布校验、先测试后放量正常结束、淘汰不衔接、结束撤销、原帖累计、待安排气泡、原位新增与审批。五档分别记录四类建帖、结束前／后、待安排、浮层、录入及发布摘要，另验失败重试与手机追加。`tests/operation-types.postgres.ts`使用本机真实PostgreSQL从0043执行0044并核对旧事实与真实并发，不连接共享库。检查帮助文案的实际颜色、父级容器布局和新增记录是否进入排序集合，不能只看保存接口成功。

非推广结果专项：`node --import tsx tests/non-promotion-results.browser.ts`使用隔离PGlite，覆盖三方式、双轮阅读均值和独立有效分母、共享即时标准样本、旧版本排除、分类／平铺节点保持、真实保存失败重试、方式旧链接及日期追加。五档分别检查分类及展开、即时、持续及断点趋势、后续安排与Inspector；手机触屏、员工减少动态效果另验。`RESULTS_EVIDENCE_DIR`可指定产物目录，截图与完整过程需实际查看后按验收规则清理。`non-promotion-groups.test.ts`及`non-promotion-trend.test.ts`约束缺失、零、独立分母和真实时间间距。

`node --import tsx tests/non-promotion-results-motion.browser.ts`录制桌面／手机首次进入、真实方式切换、分类展开和持续趋势，验证360ms首次可见动画与重复展开不重播；支持`RESULTS_MOTION_DIR`指定目录。


## 月会与首轮排期当前验收

先构建Node包，显式设置只指向本机的 TEST_POSTGRES_URL 后运行 pnpm test:scheduling-review。test:monthly-workflow 执行当前月度接口及真实浏览器；test:workspace／test:optimistic-editing／test:collaboration-continuity 指向同一当前专项，旧租约与强制刷新浏览器文件保留为历史参考，不作为当前标准。

scheduling-review.integration.ts 覆盖预排期前禁止新增／跨月、遗留漂移后保存同一草稿、最后成功保存、管理员预排期、单帖暂存、整月提交幂等与真实并发、待核对实发不使核对失效、退回／重交、管理员变更后旧核对拒绝、最新人数冻结、附件／全部会议写入拒绝、取消保留内容、封存后只记执行历史、旧审批重放。

promotion-save-repair.integration.ts 覆盖两角色历史表单旧凭据缺失、最后成功值、暂停／待定双向保留非零指标，以及后续人工／过去和未来例会决定的真实影响预览、归档、幂等和旧快照不变。

scheduling-review.browser.ts 从原表单真实新建／拖动、503保留、整月提交、员工实发、管理员取消／确认封存、补录数据可见、历史表单保存与历史影响确认。桌面1920／1440／1024分别记录，390／320只核对明显遮挡、溢出和入口。原始图／录像位于 .tools/test-artifacts/scheduling-review，最终图须实际审查后按验收规则清理。

旧 monthly-workflow／monthly-plan-links 浏览器文件中的自动锁名额、定稿前自由建帖、勾选关联及单按钮强制刷新属于已替换流程。保留代码作兼容参考，不沿用其通过结论。


### 测试资源与WSL稳定性

规则测试默认最多两个文件并行，避免多个PGlite/Wasm数据库与浏览器叠加耗尽WSL内存。完整规则、构建和浏览器专项分批执行，不同时启动多个重型套件；不通过删测试、减少关键状态或跳过实际截图／录像来降低资源。发生进程退出时先查内核OOM、测试日志和服务状态，区分资源杀进程与业务失败，不能仅凭`E_UNEXPECTED`认定正在更新。并发配置不改变用例或断言。

例会视觉与切月专项检查默认不展开明细时的名称、主值、比较对象及带符号pp；精确基准和有效样本在原有详情核对，推广基准与主值同行。五档分别覆盖双卡／单列和长名称，不再断言旧三列／全宽或强制等高。月度运营检查四卡与双图保留、私域位于明细前；首次进入和11→10→11分别录制，成功显示不同月份后两图各可见播放一次，同月刷新／筛选／保存／展开不重播。慢响应、失败、快速切换、视口外图表及减少动态效果独立检查；稳定图和完整过程录像均须实际审查。

例会完整页面回归使用`test:meeting-display`，非空数据覆盖月会全部区块及Week项目汇总、未登记／已登记／遗留、行内详情、周会正负pp与主值基线。不能仅交首屏样张；桌面长截图与手机逐段图、编辑／只读及PDF必须实际查看。月会变化按方向上色，成本上涨也为绿；常规日期／样本进入详情，缺失数据不补零。

报告图表由 meeting-report-metrics.test.ts 与 test:meeting-display 核对全量事实、独立比较口径、真实趋势、缺失与PDF。月度工作流以本节当前专项为准。

周会总览的标记／底纹局部修改使用 `node --import tsx tests/weekly-trend.browser.ts`；`TREND_ENTRY`指定实际运行包入口，`TREND_DIR`指定产物目录。覆盖8天与7天区间、末尾未知、真实0、全未知、键盘及减少动态效果，并检查同一样例的周会PDF和冻结保持；不替代全页重排时的完整展示专项。

月计划轻量分周板修改时按受影响路径核对：来源按×N分组，每次拖动一个稳定名额，归零可查看但禁拖；保存中的名称／数量／可用性、失败保留、既有排期身份、键盘分周、移回、重排及锁定。空跑来源修改时核对预览、金额、资料气泡、只读草稿和抽屉顺序／焦点。只有改变PDF实际使用的链接／展示时才补PDF验证。局部图看清改动，整页图仅在涉及整体布局时补充，不以机械条数或宽度断言代替设计判断。

非推广任务列表按复盘类型检查待办和已复盘的主值、缺值、真实零、同类对照、历史范围与只读标识。详情继续覆盖键盘、草稿和并发保护。

只有本次影响后台轮询、可见性恢复或请求合并，且需要真实后台证据时，才使用Chrome原生前／后台观察。时长覆盖被测计时器必要周期并如实记录，不固定前后台各五分钟；不合成visibility或推进虚拟时钟后声称真实等待已通过。验证停用协作轮询时核对其位置／租约表无新增读写，排期提醒继续独立计数。

页面全宽回归：`test:ui`包含七模块及推广帖子／日历史、非推广分类／平铺／跳过、设置账号／授权／使用说明，桌面覆盖2560／1920／1440／1280／1024px。`business-content.helper`同时比较共享main和真实一级面板左右坐标（误差≤1px），不能只比较padding；`test:meeting-display`及月度专项同步核对周／月编辑、只读、空月与错误态。账号角色／状态核对实际文字单行高度，月度金额核对完整数字的行高及可用宽度，不能以nowrap声明代替验收。截图与连续切换过程仍须实际查看；局部表单、说明段落、面板内距及打印规格保留自身用途，手机按最新桌面优先规则核查明显问题。

推广历史单日专项：构建后运行 `TEST_POSTGRES_URL=本机隔离PostgreSQL pnpm test:promotion-day`（原 `test:promotion-chain` 保留为兼容入口）。真实PG验证只改当天、相邻衔接、三天确认前不写入、取消/断网保留输入、旧表单拒绝改次日、普通指标保存、预览变化拒绝及并发只成功一方。浏览器按1920／1440／1024桌面检查更正前、上下文确认、只改当天后的六日表和明确错误；员工兼容更正及两角色公开使用说明均检查，截图保留完整视口/整页及原像素局部。

`promotion-saved.browser.ts`使用正式组件、真实HTTP和本机隔离PostgreSQL，固定10月7日，验证6日单条／批量保存原位保留、0待填仍显示、刷新、真实零、误选结束恢复、当日状态及次日安排更正、角色／旧历史边界、503重试、成功写入后只GET重读、真实旧指纹409及其他帖草稿保护。保存前后逐字段比较原行高、坐标、控件尺寸和字体，另核对编辑白底／锁定灰底的预期差异，再实际对照图像；检查双角色1920／1440／1024、390明显问题、较早补录只进历史与跨午夜。`PROMOTION_SAVED_DIR`指定图像及操作录像，`PROMOTION_SAVED_ENTRY`指定实际Vercel打包入口；不得用已被撤回的新行布局作为最终样张。

首轮排期布局专项：`node --import tsx tests/scheduling-workspace.browser.ts`，沿用本机`TEST_POSTGRES_URL`，`SCHEDULE_WORKSPACE_ENTRY`可指定实际Vercel运行包入口、`SCHEDULE_WORKSPACE_DIR`指定产物。使用乱序21个稳定名额及1篇实际安排，验证封存前完整预排期、提交／退回／封存切换、纵向Week日期及数量、同周遗留／指定、已安排禁拖、原表单键盘／拖放、来源读取失败重试、空同日反馈移除、核对刷新局部连续性及双角色。桌面1920／1440／1024逐态截图与真实PDF；手机仅明显问题检查。不得用当前安排数量替代原预排期数量，或只断言上方周统计而不检查真实卡片归属。

预排期密度回归继续使用scheduling-workspace.browser.ts：21篇按3／6／6／5／1分周，至少一周五种来源，覆盖长名、遗留、指定、实际安排与待审；1920／1440／1024检查真实标签换行、共同底栏及日历宽度。SCHEDULE_DENSITY_BASELINE=1只读呈现阶段并导出同样本高度，须与修改前实际运行包对照，不以稀疏样本或样式断言替代视觉检查。

预排期默认与整月草稿继续由 scheduling-workspace.browser.ts 验证：真实拖入面试课推广讲义后默认学科／分类及推广后持续复盘，模考持续、课程纯推广、其他常规；人工覆盖后切换来源不得覆写。管理员与员工共享保存说明、刷新接续，草稿不进入核对业务历史、不改变阶段或提交依据；覆盖503重试、慢保存新输入保留、待核对员工继续编辑和封存后草稿禁止。成功／失败反馈必须在当前字段旁实际可见，不能只断言文字存在。继续检查冲突后一次性核对、提交、退回、封存及未保存保护。


## 全站桌面材质与反馈验收

全部模块的视觉分支沿用公共UI、年度规划、推广当日更正、非推广Inspector、规则与首页真实动效回归。资料入口断言使用真实的“项目资料／已发布帖子”和原URL，先从元信息展开日期与ID；缺失项不能是链接。权限以完整表单面板作为一级内容，分组表占满其内侧；首页九图构图、循环和输入保持，正文材质重组后的自然高度不再套旧样片高度。

逐页对比使用相同隔离PostgreSQL样本、固定业务时钟、账号和1920／1440／1024桌面，原版与候选独立渲染；补充详情、编辑、错误、键盘、减少动态和真实录像。月度指标高亮直接跟随已有明细控件状态，不添加React状态或业务请求。手机只检查明显遮挡、溢出与关闭入口，不作为填写排版交付。最终索引保留实际执行结果及旧专项不适用的原因。

排期同样接入材质验收：使用21篇密集Week和同日多帖样本，覆盖未预排期、首轮、待核对、封存及月历／台账。来源选择与取消不得改变底栏高度或月历宽度；日期格、拖拽来源和密集帖子没有方向性3D。资料切换／缺失／直接链接首次进入使用真实URL和原角色，必要日期默认可见。显式触压入口检查左右落点、亮斑、回正及禁用，动作不能等待动画完成。

登录与面板动效夹具先通过真实月会确认预排期，禁止绕过服务端门禁；登录专项同时验证未预排期创建被拒。历史次日安排字段对双方均被拒，不能沿用旧级联删除断言。有限动画只检查当前仍作用于页面的实例，避免等待已被替换的finished Promise。


React 18流式编码使用pnpm的react-dom@18.3.1补丁回移官方PR26228，版本不升级，仅修正输出缓冲区的有效字节范围。react-ssr-encoding.test.ts对开发／生产两种渲染器分别穷举256个中文／emoji边界，与同步HTML逐字节比较；补丁前真实失败、补丁后通过。视觉验收继续读取实际页面原始响应及浏览器文字，不能仅删除乱码字符或调整标记位置规避问题。

旧综合排期回归须使用当前当日状态表单及三日确认，不再期待已撤下的后续删除入口；来源明细默认折叠时先实际展开。发布回归在真实预排期后关联有效名额，同日重复新建须经过现有同日确认，读取和保存导航在触发动作前注册等待。


## 排期单层面板回归

- `pnpm test:schedule-panel`：隔离PostgreSQL实测详情／编辑／发布／改帖往返、单版本隐藏和键盘切换有效版本、面板宽度及标题和关闭位置、双角色三档桌面、未保存取消、断网保留、局部回显、整月草稿及“写入成功但读取失败只重试读取”；1600ms慢执行读取保留摘要，权限更新不重新显示不适用的复盘控件。
- `pnpm test:revision-gate`：未发布422、已发布及未来登记、最新未发版本、权限、旧review配置直接保存与遗留过期申请重放；不得用未发布来源绕过门禁。
- `pnpm test:motion`：三档桌面真实原生dialog数量、内部切换不释放锁、×／Esc／遮罩、快速重开、背景与详情滚动、焦点及减少动态效果。
- 旧发布／排期用例保存后等待同层详情，操作背景前先关闭浮层；不再等待整页reload。首次历史只以before===null判定，空值、清空、旧首条更正和取消／重排均验证。
- 性能采样与录像分开：同样本、时钟、浏览器和视口记录requestAnimationFrame间隔，报告P95及最长停顿；固定业务Date而保留原生requestAnimationFrame与performance，不使用会模拟RAF的Playwright时钟；headless结果仅用于同环境对照，不能宣称用户实机帧率。上移问题同时记录页面／正文滚动、顶栏／侧栏坐标和焦点，不将未复现标为已定位。

月排期V0专项：node --import tsx tests/schedule-v0.browser.ts，沿用本机TEST_POSTGRES_URL与PLAYWRIGHT_MODULE；SCHEDULE_V0_ENTRY指定实际运行包，SCHEDULE_V0_DIR指定产物。隔离25篇V0、4篇新增、1篇取消验证28篇，双角色、同Week／跨Week理由、待核对续改、管理员一步封存、旧清单冲突、V0后普通超时改期直接生效及敏感权限；周会截止后变更回放、实发补登记、月度与月会共用净构成。桌面1920／1440／1024分别查看默认折叠及展开，PDF逐页审查；手机仅明显问题。schedule-baseline.test.ts补充净数、同名ID、未知、旧基准和时间边界，不能用当前排期替代原始V0。

跨月部分缺原计划时，`schedule-baseline.test.ts`核对已知月份的原计划、增减、逐帖依据，缺计划月份未知，以及全段去重和同一截止时刻；覆盖真实零、跨年与中间缺月。`schedule-partial-month.browser.ts`使用实际目标包与PGlite隔离库，验证跨月会议的分月展示、展开、定稿冻结、旧快照及单月共享接入；`PARTIAL_MONTH_DIR`指定本轮临时材料目录，`PARTIAL_MONTH_ENTRY`指定实际包入口。PDF只核查受影响的跨月周会。

### 排期历史与旧定稿归属

`tests/schedule-history.test.ts`核对语义分组、同Week微调、跨月及未知依据；`monthly-plan-summary.test.ts`核对旧重复名额的两帖独立展示。`tests/schedule-history.browser.ts`通过本机隔离PostgreSQL复现22篇、明确遗留名额被早期未关联帖子抢用的入口，覆盖真实保存、混合修改、封存唯一性、旧冻结投影不变、查帖一致、键盘与未保存保护；实际运行最终包，在1920／1440／1024分别检查双角色详情、共享业务历史、V0明细和查帖，390仅检查明显问题。历史PDF保留，新生成的冻结月会PDF仍读冻结事实。

本次涉及首屏时序时，选1440px新上下文录制相关慢字体／慢历史、刷新或站内导航；检查标题、字形和读取过程，不以等待结束的静态图替代，也不作为无关改动的固定附加检查。

`business-history-inspector.browser.ts`（旧`schedule-history-feedback.browser.ts`入口转发）使用本机隔离PostgreSQL与正式Vercel运行包，核对真实新建／跨周及内容修改、同次事件合并、发布登记和查帖同源；覆盖相邻默认折叠的延期／业务历史、延期只展示最新内容、类别筛选、10条分页、节点保留、键盘、原编辑草稿、慢读、失败重试及空态。管理员1920／1440／1024、员工1440；390仅关闭与明显溢出。`BUSINESS_HISTORY_DIR`指定原始证据目录。`schedule-business-history.test.ts`覆盖来源合并、未知时间、复盘作用域、延期与历史分离及技术记录排除。

`promotion-latest.browser.ts`使用11月4／5／6日今天均更新的隔离真实记录，复现旧日回流并验证主表仅保留6日。对比修改前后6日原行的几何和字体，锁定颜色按公共禁用规范验收；覆盖保存、刷新、历史更正后不回流、历史可读、双角色三档、390有限检查及跨午夜。`PROMOTION_LATEST_BASELINE=1`运行旧构建对照，`PROMOTION_LATEST_COMPARE`指定原行几何记录；最终图和录像仍须实际查看。

`promotion-disabled.browser.ts` 使用固定11月7日的隔离PostgreSQL及正式组件，验证已保存五项指标与次日选择实际禁用、鼠标／焦点不可进入、禁用下拉无箭头、键盘继续编辑及保存／取消后的外观切换。对照首次推广和非推广分类筛选的真实计算底色、文字、边框与透明度；三档桌面分别比较修改前后原行几何及字体，双角色实际截图，390px仅核查明显遮挡与整页溢出。`PROMOTION_DISABLED_BASELINE=1`记录旧构建，`PROMOTION_DISABLED_COMPARE`指定三档几何JSON；`PROMOTION_DISABLED_ENTRY`指定Vercel运行包，`PROMOTION_DISABLED_DIR`指定产物目录。操作录像须实际查看，不能只凭computed style通过。

业务同权与配置专项：business-edit-parity.test.ts验证兼容迁移、学科隔离、目录冲突、动态用途与冻结材料；business-edit-parity.browser.ts使用本机TEST_POSTGRES_URL、PLAYWRIGHT_MODULE及PLAYWRIGHT_BROWSERS_PATH，可用PARITY_ENTRY指定实际运行包。覆盖配置失败／冲突、键盘排序、双角色月会文字新版本／PDF、非推广更正、笔记ID、年度与动态私域。员工访问业务配置仍403，公共说明不包含维护入口；1920／1440／1024逐态查看，390仅检查明显遮挡和页面溢出。推广历史专项同步按员工与管理员同权验证三天确认和状态衔接。

business-edit-parity.integration.ts使用同一隔离PostgreSQL验证预排期确认后的双方普通编辑、配置默认值与人工覆盖、旧维护接口退役及排期授权不误拦非推广跳过／恢复。trend-consumers.browser.ts检查共享趋势在周会中的三档桌面、双方角色与真实圆点几何；可用PARITY_ENTRY指定实际运行包，证据保存到.tools/test-artifacts/trend-consumers。

content-config-drag.browser.ts使用本机隔离PostgreSQL验证按默认运营类型分组、非推广无用途字段、新建空用途与历史映射保留；真实鼠标排序的提前排期和让位、自动滚动、保存次数，键盘保存／取消、网络重试、修订冲突和载入确认。覆盖1920／1440／1024桌面、实际自托管字体、硬刷新／站内导航、减少动态效果和空分组；390／320仅明显溢出检查。CONFIG_DRAG_ENTRY可指定实际Vercel包，CONFIG_DRAG_DIR指定原始证据；截图和录像实际审查后按验收规则清理。


## Vercel 发布归档工具

修改湫云独立备份时运行 `python3 tests/qiuyun-cos-backup.test.py` 和 `systemd-analyze verify scripts/systemd/qiuyun-cos-backup.service scripts/systemd/qiuyun-cos-backup.timer`。首次启用或换加密密钥后，另外做 COS 实际下载和独立空库试恢复。

修改 `scripts/vercel-releases.py` 时运行 `python3 tests/vercel-releases.test.py`，覆盖真实压缩包校验、正式／域名／回滚保护、本机三版保留、额外留存和故障停止。结合默认只读清单和实际小批次前后服务核对；维护工具不触发网站构建、UI 或 PDF 回归。两个仓库实现相同时复用同一测试结果。

聚光后台续期使用 `tests/juguang-renewal.integration.ts`（实际目标包＋本机隔离PostgreSQL）：Bearer／方法门禁、提前续期与重复触发、凭据轮换、失败保留／恢复、只读scope、重授权清理和与手动检查的真实竞争。页面状态由 `tests/juguang-renewal.browser.ts` 检查。

推广日详情由`juguang-daily.browser.ts`覆盖已保存API来源、未保存来源与缺报表手填语义，检查三档桌面338／380窄宽、三列指标、人数与成本配对、字段公式popover及原编辑表单；`history-inspector-overlay.browser.ts`继续核对共享资源入口在推广／非推广详情的几何、焦点与未保存保护。

例会CTR专项运行`node --import tsx --test tests/meeting-auto-rate.test.ts tests/meeting-card-rules.test.ts tests/meeting-rate-comparison.test.ts`与`node --import tsx tests/meeting-auto-rate.browser.ts`。后者使用真实隔离PostgreSQL及Vercel目标包，验证服务端复算、手填例外、补齐刷新、确认／定稿、冻结兼容和实际PDF。`MEETING_AUTO_RATE_DIR`指定证据目录；UI核对三档桌面，390只明显溢出，冻结旧值不从实时数据重算。


## 全站提示文案

business-messages.test.ts 验证正式表单校验与公共错误响应，覆盖中文字段、重复／更新冲突、角色指引、期限说明及保存结果未知。workspace-messages.browser.ts 使用实际 Vercel 包和隔离夹具核对关键提示、双角色、断网与部分成功、PDF 状态及桌面可读性；产物进入 .tools/test-artifacts/workspace-messages。

持续复盘累计口径修改运行`tests/continuous-review-migration.test.ts`、`tests/continuous-review-validation.test.ts`、`tests/promotion-continuation.test.ts`，以及`node --import tsx tests/continuous-review.browser.ts`。浏览器使用实际Vercel包、显式本机`TEST_POSTGRES_URL`、已有`PLAYWRIGHT_MODULE`和项目内`CONTINUOUS_REVIEW_DIR`，验证全部方式／排序、真实零值保存与更正、旧口径只读、同类样本不随筛选改变及周会最新累计主值；截图必须实际查看。

`tests/private-categories-annual-order.browser.ts`使用实际Vercel运行包和隔离PostgreSQL，覆盖动态推广大类、未分类／零投放、手动行含0移除、保存失败与重开，以及年度分区六点拖动、完整成员、并发、隐藏行、新建追加、内容编辑／恢复保持和年度复制；当前年度权限仍按全员直接保存核对。`CATEGORY_ORDER_DIR`指定本轮截图目录，`TEST_POSTGRES_URL`与`PLAYWRIGHT_MODULE`使用本机现有运行时，最终截图与过程材料分目录。

### 周会分类、实发归位与逐日延期仲裁

`weekly-delay-acceptance.browser.ts`使用本机隔离PostgreSQL及实际Vercel运行包，覆盖周会具体分类/持续独立区、新生成PDF与旧原件、实发跨月日历/台账、逐日表正反拖选/表外松手/键盘/保存重开、漏填事务拒绝、原话保留及管理员最终判断与月度统计。通过`WEEKLY_DELAY_ENTRY`指定目标包入口，`WEEKLY_DELAY_DIR`指定本次任务目录；最终图进入`final`，过程PDF和日志进入`process`。同时选本轮受影响的`publication-workflow`、`schedule-delay-periods`、`schedule-display`、`performance-delay-review`及`performance-integration`规则；普通页面改动不扩大成全站专项。
