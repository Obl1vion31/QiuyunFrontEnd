import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// 由 Node 读取本项目安装的 Astro 命令，避免各系统的环境变量语法和命令包装器差异。
const require = createRequire(import.meta.url);
const manifest = require.resolve('astro/package.json');
const cli = resolve(dirname(manifest), require(manifest).bin.astro);
process.env.ASTRO_TELEMETRY_DISABLED = '1';
process.argv[1] = cli;
await import(pathToFileURL(cli).href);
