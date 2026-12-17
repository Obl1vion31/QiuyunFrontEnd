import { spawnSync } from 'node:child_process';
import { forwardingArgs, tunnelConfiguration } from './tunnel';

// 原生 Windows 不依赖 OpenSSH 的后台复用功能。关闭此终端即可断开转发。
try {
  const args = forwardingArgs(tunnelConfiguration());
  console.log('正在打开本机 15432 开发通道，请保留此终端并在另一终端运行 pnpm dev。按 Ctrl+C 关闭。');
  const ssh = spawnSync('ssh', args, { stdio: 'inherit' });
  if (ssh.error) throw new Error('无法运行 ssh，请检查本机 OpenSSH 客户端。');
  process.exitCode = ssh.status ?? 1;
} catch {
  console.error('开发通道无法启动，请核对 Git、OpenSSH 和本机开发通道配置。');
  process.exitCode = 1;
}
