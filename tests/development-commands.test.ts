import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { forwardingArgs } from '../scripts/development/tunnel';

test('从子目录运行时仍使用本项目安装的 Astro，并透传参数', () => {
  const cli = fileURLToPath(new URL('../scripts/development/astro.mjs', import.meta.url));
  const version = createRequire(import.meta.url)('astro/package.json').version;
  const output = execFileSync(process.execPath, [cli, '--version'], {
    cwd: new URL('./', import.meta.url), encoding: 'utf8',
  });
  assert.ok(output.includes(version));
});

test('OpenSSH 可解析带空格的指纹路径，前台和后台都仅转发本机开发端口', () => {
  const config = {
    host: 'localhost', user: 'dev', identityFile: fileURLToPath(import.meta.url),
    knownHostsFile: 'D:/project files/ssh/known_hosts',
  };
  for (const socket of [undefined, 'project files/control.sock']) {
    // -G 只解析参数，不连接主机，也不读取本机登录配置。
    const args = forwardingArgs(config, socket);
    const output = execFileSync('ssh', ['-G', '-F', 'none', ...args], { encoding: 'utf8' });
    assert.match(output, /^userknownhostsfile D:\/project files\/ssh\/known_hosts$/m);
    assert.match(output, /^stricthostkeychecking (?:true|yes)$/m);
    assert.match(output, /^localforward \[127\.0\.0\.1\]:15432 \[127\.0\.0\.1\]:5432$/m);
    assert.equal(args.includes('-f'), !!socket);
    assert.equal(args.includes('-S'), !!socket);
  }
});
