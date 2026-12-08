/**
 * Redis Pub/Sub ustidagi xabar shinasi — bir nechta API instansi uchun.
 *  - `u:{userId}`: foydalanuvchiga xabar. Socket qaysi instansda bo‘lsa, o‘sha obuna bo‘lgan.
 *  - `m:{matchId}:in`: jang egasi (owner) instansiga kirishlar.
 */
import type { Redis } from 'ioredis';
import type { RedisKeys } from './keys.js';

type Handler = (payload: unknown) => void;

export class Bus {
  private readonly handlers = new Map<string, Handler>();

  constructor(
    private readonly pub: Redis,
    private readonly sub: Redis,
    private readonly keys: RedisKeys,
  ) {
    sub.on('message', (channel: string, message: string) => {
      const h = this.handlers.get(channel);
      if (!h) return;
      try {
        h(JSON.parse(message));
      } catch {
        /* noto‘g‘ri xabar e’tiborsiz qoldiriladi */
      }
    });
  }

  private async listen(channel: string, h: Handler): Promise<() => Promise<void>> {
    this.handlers.set(channel, h);
    await this.sub.subscribe(channel);
    return async () => {
      if (this.handlers.get(channel) === h) {
        this.handlers.delete(channel);
        await this.sub.unsubscribe(channel).catch(() => {});
      }
    };
  }

  onUser(userId: string, h: Handler) {
    return this.listen(this.keys.chUser(userId), h);
  }
  onMatchInput(matchId: string, h: Handler) {
    return this.listen(this.keys.chMatchIn(matchId), h);
  }
  async toUser(userId: string, msg: unknown): Promise<void> {
    await this.pub.publish(this.keys.chUser(userId), JSON.stringify(msg));
  }
  async toMatch(matchId: string, msg: unknown): Promise<number> {
    return this.pub.publish(this.keys.chMatchIn(matchId), JSON.stringify(msg));
  }
}
