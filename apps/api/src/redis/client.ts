import { Redis } from 'ioredis';

export type { Redis };

export function createRedis(url: string): Redis {
  return new Redis(url, { maxRetriesPerRequest: 3, lazyConnect: false, enableAutoPipelining: true });
}

/**
 * FX-08: `error` tinglovchisi. Busiz ioredis har qayta ulanish urinishida «Unhandled error event»
 * yozadi. Har xato metrikaga tushadi, logga esa bir uzilish davomida faqat bitta `warn`
 * (`ready` bo‘lgach yana yoziladi).
 */
export function watchRedisErrors(redis: Redis, client: string, onError: (err: Error, firstInOutage: boolean) => void): void {
  let down = false;
  redis.on('error', (err: Error) => {
    onError(err, !down);
    down = true;
  });
  redis.on('ready', () => {
    down = false;
  });
}
