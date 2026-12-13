import { createHash } from 'node:crypto';
import type { OperationsUser } from './permissions';

// 两个指定账号的稳定 ID 摘要。任职、姓名、登录名都不参与授权。
const approved = (process.env.QIUYUN_OVERVIEW_ID_HASHES ?? '00fcfda7aab38939e9fd08eee94a0486c4e6274c3000523716f8d4ca5c42fee2,2841f25db2ade93f7e089b338432d5ff52c2d814d4ab117bf743e6aae7948bd4').split(',');

export function canOpenOverview(user: OperationsUser | null | undefined): boolean {
  return user?.role === 'admin' && approved.length === 2
    && approved.includes(createHash('sha256').update(user.id).digest('hex'));
}
