# 本机开发连接

`astro.mjs` 从当前项目安装的 Astro 包读取命令入口，由 Node 设置构建与检查共用的环境变量。

`dev.ts` 是 `pnpm dev` 的入口：加载开发配置、验证目标、建立 SSH 通道并检查实际数据库身份后启动 Astro。通道退出会导致读取／保存明确失败，不切换到其他数据库。

`pnpm start`／`pnpm preview` 复用同一检查后运行本机 Node 构建，需先完成 `pnpm build`；Vercel 正式函数不使用这些本机启动命令。

`environment.ts` 定位当前 Git 仓库公共目录下被忽略的 `.tools/private/`。应用读取 `development.env`，维护工具读取独立的 `development-maintenance.env`；维护账号不会加入网站环境。已有外部环境变量不被静默覆盖，错误目标直接拒绝。

`tunnel.ts` 统一读取本机 SSH 配置，检查服务器指纹、转发端口和实际数据库身份。`forward.ts` 为 `pnpm dev:tunnel` 提供不依赖后台复用的前台通道。端口只绑定本机。配置文件位置和不同平台的启动顺序见[数据库指南](../../docs/database-guide.md#私有配置与通道)。

网站端口以本机认证地址为准；端口占用时停止，避免 Astro 自动换端口导致登录地址不符。显式 `pnpm dev --port 4322` 会同步本次进程的本机认证地址，不更改私有文件。

正式维护另须显式传入 `--production`、`APP_ENV=production` 及运行时连接；不会自动读取旧正式配置。本轮不执行正式维护。
