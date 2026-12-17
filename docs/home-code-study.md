# 首页代码学习

三个工作台共用服务端生成的公开首页。中间件仅在带有会话凭据时尝试读取身份，不加载业务表。服务器只向总管理员同时输出三站和总工作台首页，响应禁止共享缓存。

[三站首页](../src/pages/index.astro)与[总工作台首页](../src/pages/business/overview.astro)保留独立地址。两个入口复用 [WorkspaceHome](../src/components/WorkspaceHome.astro)，其中 [OverviewLanding](../src/components/OverviewLanding.astro) 只包含品牌画面与管理入口。普通点击在当前文档中切换，并同步地址、标题、主题色和键盘焦点。轮播离开时暂停，返回保留位置和手动暂停状态。管理视图、报表及业务数据不随首页预载。直达、刷新、另开标签页和管理视图仍由服务器核对身份。

总工作台与管理视图共用账号校验。`from` 只接受 `content`、`sales`、`delivery`。管理视图默认为组织架构，`view=people` 进入人员名册，`view=accounts` 进入账号管理。总工作台首页右上角使用 `HomeAccount`，管理入口在底部。管理页复用业务工作台侧栏和左下角账号菜单。

首页、玻璃云和标志的首帧小图由 [首屏样式](../src/pages/images/first-view.css.ts) 在构建时从现有素材生成。高清图独立加载，图像与控件提前保留尺寸。首屏不依赖脚本接管后再淡入或补齐正文。

## 修改入口

| 想改什么 | 从哪里开始 |
| --- | --- |
| 前端定位、作品和共用入口 | [home.ts](../src/data/home.ts) 里的 `hero`、`mission`、`covers` 和 `systems` |
| 销售、中端的职责、协作示例和交接去向 | [home-workspaces.ts](../src/data/home-workspaces.ts) 里的 `departmentCovers`、`examples` 和 `contentWorkflow` |
| 标题、作品集、工作流、系统入口 | [WorkspaceHome.astro](../src/components/WorkspaceHome.astro) |
| 导航、轮播、协作场景切换和焦点 | [home-workspaces.js](../src/scripts/home-workspaces.js) |
| 品牌色、布局、封面层次和减少动态效果 | [home.css](../src/styles/home.css) |

## 从链接跟到页面

访问 `/#sales` 时，页面头部先从地址确定工作台，避免先显示前端再切换。交互脚本接管后更新导航、标题和键盘跳转。工作流、阶段和系统入口也能直接定位。调整文案时保留已有阶段标识，验证刷新和后退仍回到相应内容。

首屏底部由 `WorkspaceHome.astro` 遍历各站的 `statement`，共用 `home.css` 的 `.intent-item` 布局。前端三项是文字，销售和中端分别链接到本站第 1、3、5 个工作流阶段。改文案后切换三站，检查编号和箭头位置及键盘跳转。

前端进入排期，销售与中端进入本部门组织页。登录后返回原目标，未获该部门授权的用户可改选自己的工作台。

## 从内容跟到交互

四个首页的品牌链接只在 `WorkspaceHome.astro` 输出一次。`.top .rail` 负责顶栏边界，普通首页与总工作台都按 `--mast` 预留空间。换站时 `selectSite` 更新 `data-site`。`home.css` 只在主动换站时通过 `data-home-switch` 开启渐变和分层上浮。光晕按站叠放，浏览器从当前颜色继续过渡，正文和链接即时切换。

前端作品集按当前图的相对位置排布。手动翻页会暂停，切出前端、离开可见区域或隐藏标签时停止自动轮播。动效偏好设为减少时默认暂停。封面加载失败显示原有标题和说明。若增减作品，联动检查首屏位置、计数和循环边界。

销售与中端的协作场景按前端、销售、中端的顺序关联来源和去向。切换场景时核对选中项、两端标识、说明和接收方链接。场景不能暗示未开放的功能已经可用。

## 如何验证修改

在真实构建后运行 `pnpm test:home`。Vercel 包和临时材料的设置见[验收入口](../tests/README.md)。总管理员入口与返回由 `pnpm test:organization` 验证。实看四个首页的首次显示、连续切换和窄屏入口，核对标志、主题色、工作流及协作反馈。
