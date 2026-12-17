import { createHash } from 'node:crypto';
import type { OperationsUser } from './permissions';

// 两个指定账号的稳定 ID 摘要。任职、姓名、登录名都不参与授权。
const approved = () => (process.env.QIUYUN_OVERVIEW_ID_HASHES ?? '00fcfda7aab38939e9fd08eee94a0486c4e6274c3000523716f8d4ca5c42fee2,2841f25db2ade93f7e089b338432d5ff52c2d814d4ab117bf743e6aae7948bd4').split(',');

export function canOpenOverview(user: OperationsUser | null | undefined): boolean {
  const hashes = approved();
  return user?.role === 'admin' && hashes.length === 2
    && hashes.includes(createHash('sha256').update(user.id).digest('hex'));
}

export function overviewPage(user: OperationsUser | null, url: URL) {
  if (!canOpenOverview(user)) {
    return new Response('当前账号无权访问总工作台。', {
      status: 403,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
    });
  }
  const from = url.searchParams.get('from');
  return { from: from === 'sales' || from === 'delivery' ? from : 'content' } as const;
}
