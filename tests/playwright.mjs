import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

// 本机独立安装的工具优先。显式指定入口时原样报告加载错误，避免误用其他版本。
const bundled = new URL('../.tools/tooling/node_modules/playwright/index.mjs', import.meta.url);
const entry = process.env.PLAYWRIGHT_MODULE || (existsSync(bundled) ? bundled.href : 'playwright');
const specifier = isAbsolute(entry) || /^\.{1,2}[\\/]/.test(entry)
  ? pathToFileURL(entry).href
  : entry;
export const { chromium } = await import(specifier);
