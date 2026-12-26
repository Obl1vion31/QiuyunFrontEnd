# 页面交互

`business-write.ts` 管理手动写入按钮、慢请求提示、重读和目标页成功消息。调用方式见[共享界面接入](../../docs/code-study.md#共享界面接入)。`meeting-review.js` 接入例会创建、草稿删除和旧版报告，React 例会沿用组件内的提交与确认。

`promotion-review-days.ts` 管理推广日期行的午夜／返回刷新，数据开放沿用服务端日期规则；团队一键暂停表单和轮询已移除。

`annual-plan.ts` 负责年度规划的半月编辑、备注预览、Inspector、版本恢复和年度复制。通过页面的 JSON 数据初始化，监听 `astro:page-load` 支持客户端导航；同一页面只绑定一次事件。

共享范围和展示函数来自 `src/db/annual-plan-rules.mjs`。这里不得导入数据库连接、认证密钥或服务端写入模块；所有写入通过受权限保护的 API 完成。

`schedule-notifications.ts` 为持久化侧栏刷新尚未登记和审批计数：排期页复用本次SSR结果，其他页面沿原API读取；前台一分钟更新，后台暂停、返回立即核对，相邻恢复事件合并。保存事件使正在读取的结果失效，完成后再读一次；迟到响应不能覆盖新页面的SSR数字。`operations-workflow.ts` 管理排期 Inspector 的申请与逐日理由，以及实发时的理由核对与原子提交。类型导入在编译时移除，客户端不导入数据库连接。

`business-inspector.ts` 统一详情开关、焦点、深链接与未保存保护；模板行内标题和显式动作使用 `data-inspector-trigger` 接入同一行键，关闭回到实际触发按钮，不重复声明 `data-inspector-key`；`non-promotion-review.ts` 只处理筛选、排序、业务保存和 GET 刷新。接入方式见[共享界面实例](../../docs/code-study.md#共享界面接入)。

排期 Sheet 与模态 Inspector 共用 `business-dialog.bindBusinessBackdrop` 判断完整遮罩点击；内按外放、拖动或取消不关闭，实际关闭继续交回原控制器。`business-record-disclosure.ts` 共用延期／业务历史的原生折叠标题，首次进入默认收起；`schedule-delay.ts` 仅呈现各日最新说明和姓名，排期编辑与助手只读共用。

排期的 `operations-workflow.ts` 处理统一发布的到期理由、分享文案预览及更正历史，旧预约只读展示。新建、编辑、改帖共用日期与时分控件，日历点击只提供预填日期。提醒由 `schedule-notifications.ts` 刷新，不再提供预约审核或到点确认。

`business-datetime.ts` 管理共享日期／时间拆分控件，捕获输入与提交时拼合原字段；SSR 与动态表单共用相同配置方法，同步只读／禁用，不转换业务时区。

`business-date.ts` 统一工作台完整时间的上海时区显示；SSR 与浏览器共用，不转换业务日期键或替代原生日期选择控件。

`meeting-print.ts`共享例会冻结依据的展开选择器，浏览器打印前展开、打印后恢复折叠及滚动，离页清理；服务端PDF复用相同选择器。仅作用于已有会议正文，不发请求、不改业务数据。

`business-read.ts` 统一目标容器读取：`beginBusinessRead(target, {signal, isCurrent})` 返回请求信号、落地守卫和 `finish/cancel`；500ms 内保持安静，超过后仅目标区域显示一处反馈。相同目标的新读取取消旧任务，导航与 Inspector 关闭清理状态，业务在写入 DOM 前检查 `isCurrent()`。`readBusiness` 可包裹包含 JSON／HTML 解析的完整任务。

`business-navigation.ts` 监听真正的Astro切页，原页保持可见；120ms后显示公共细线，1200ms后显示目标名称提示。数据及样式就绪取消未出现的反馈，实际swap后收尾；不维护逐页提前排期布局。Sidebar保留导航选择和地址记忆，原位详情与保存使用本地反馈，取消与连续导航按Signal隔离。

- `business-dialog.ts`：站内未保存确认与 Sheet／Dialog 的面板、遮罩成对进出生命周期，以及详情／抽屉／嵌套确认共用的滚动锁；实际退出完成后才原生关闭，快速重开取消旧任务。
- `business-permissions.ts`：读取服务端下发的操作权限、同步入口显示；服务端始终独立复核。

`promotion-timeline.ts` 绑定首次安排、待定下一步与历史更正；保存后只刷新本篇业务行，保留其他草稿和公共节点。`schedule-approvals.ts` 绑定共享 Inspector 内的新旧审核，结果原位显示并刷新提醒；过期申请明确显示失效。

`business-change-diff.ts` 用安全文本节点生成纵向字段对照，与 `BusinessChangeDiff.astro` 共用 `business-changes.css`；用于异步排期申请详情，不引入独立滚动容器。

推广待办由 `promotion-daily-form.ts` 管理活动＋日期草稿、独立状态气泡、轻量笔记 ID 草稿、一键保存与 Inspector 镜像；`promotion-timeline.ts` 按稳定键合并所有相关队列及分组，保留其他节点和输入。`promotion-residual.ts` 提供笔记 ID 搜索、显式选择活动／版本／日期及固定残留行，与正常日度共用 API。

`promotion-disclosure.ts` 管理数据的成对展开／收起；文字、比例与轨道几何保持稳定，收起归零后才关闭原生 details。快速反向、键盘与减少动态效果统一处理，筛选、读取详情和局部刷新不重播。

`business-data-motion.ts` 按真实导航区分生命周期与非推广结果展示，等新画面可见后按约 600ms 顺序呈现真实节点和连线，或轻量呈现结果；从其他模块返回会重播，同视图筛选、详情和局部保存不重播。工作表单不接入，减少动态效果统一静态显示。

`promotion-note-id.ts` 负责首次 ID 的锚定气泡和只读查看，确认由同 contentId 草稿同步；已有 ID 更正仍走原确认入口。

business-collaboration.ts 由统一配置停止初始化；business-save-conflict.ts 不再拦截 fetch 或强制刷新。业务校验、网络错误及需要重新核对的反馈由所属表单处理并保留输入。

`post-lookup.ts` 负责只读查帖、版本回溯和原页链接；`account-management.ts` 负责现有账号改名、启停、密码重置与会话撤销，不创建账号或改变角色。

`usage-guide.ts`仅管理当前角色章节的目录高亮、锚点与本页历史；窄屏目录复用`business-popover`。Frame在公共草稿保护之后派发可取消的`business:local-history-pop`，说明页仅认领同路径及查询的章节历史，阻止Astro重复换页；其他页面仍走原Inspector或导航。页面离开取消待执行帧、监听与观察器，不复制全局历史或气泡控制器。

monthly-arrangement.ts 在原月历处理拖动及整月提交／核对／退回，公共确认取消保留意见；monthly-calendar.ts 负责原表单来源、跨周理由和按需补读。无协作请求或新增轮询。

`workspace-glass.ts` 处理触压反馈并接入 `business-fold.ts`。工作台原生明细由它统一处理点击和键盘切换，菜单和已有专用控制器的明细各自处理。少量资料、历史、明细和助手入口使用指针位置触压：90ms按下，最大约1.2°，380ms阻尼回正；只读来源及资料元信息使用可反向的220ms展开。原点击、键盘、业务保存、Inspector和Sheet控制器继续执行；不发请求、不新增轮询或业务状态。导航前取消监听与动画，减少动态效果保留颜色反馈。

`business-resource-links.ts` 以同一只读渲染器适配排期资料；消费原business:schedule-selected摘要并在直接进入时读取已有SSR记录，不发请求、不接管Inspector选择或保存。导航清理监听，缺失入口移除href与键盘聚焦。

- `schedule-page.js`：排期单层面板的页面适配、原表单与现有月份SSR局部同步；Inspector选择、滚动锁、焦点与未保存确认仍复用公共控制器。

- `schedule-business-history.ts`共用一条业务时间线的DOM呈现、类别筛选、10条分页和展开状态；排期Inspector和助手查帖读取同一`historyEvents`，不各自解释原始快照。阅读筛选不触发表单未保存保护。

`annual-plan-order.ts`负责年度矩阵中的六点拖动、键盘排序、轻动效、隐藏行位置、放下自动保存与失败重试，使用受保护的年度顺序接口，不导入服务端模块。
