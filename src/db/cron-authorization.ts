import { timingSafeEqual } from 'node:crypto';
export function authorizedCron(request:Request){
  const secret = process.env.CRON_SECRET;
  const received = Buffer.from(request.headers.get('Authorization') ?? '');
  const expected = Buffer.from('Bearer '+(secret ?? ''));
  return !!secret && secret.length >= 32 && received.length === expected.length && timingSafeEqual(received,expected);
}
