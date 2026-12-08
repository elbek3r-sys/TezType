/**
 * WebSocket gateway: `/ws`.
 *
 * 1. Ulanish → 5 s ichida `HELLO {token}` (brauzer WebSocket sarlavha yubora olmaydi, token URL da ham emas).
 * 2. `WELCOME` (+ faol jang bo‘lsa — avtomatik qayta ulanish, BATTLE_SNAPSHOT).
 * 3. Jang xabarlari owner instansga yo‘naltiriladi (`BattleManager.route`).
 * 4. Server → mijoz xabarlari Redis `u:{userId}` kanali orqali keladi (bir nechta instans).
 * 5. Heartbeat: har 5 s PING, 15 s javob bo‘lmasa ulanish uziladi → jangda DISCONNECT (15 s qayta ulanish taymeri).
 */
import { randomBytes } from 'node:crypto';
import type { WebSocket } from 'ws';
import { PROTOCOL_VERSION, parseClientMessage, type ClientMessage, type ServerMessage } from '@teztype/protocol';
import type { AppContext } from '../context.js';
import { getUser, isRestricted, publicUser } from '../domain/repo.js';
import { GateError } from '../matchmaking/service.js';

const HELLO_TIMEOUT_MS = 5000;
const HEARTBEAT_MS = 5000;
const HEARTBEAT_DEAD_MS = 15_000;
/** Bir ulanishdan sekundiga xabarlar chegarasi (50–100 ms paket ≈ 10–20/s). */
const MAX_MSGS_PER_SEC = 40;

interface Conn {
  id: string;
  ip: string;
  socket: WebSocket;
  userId: string | null;
  matchId: string | null;
  replaced: boolean;
  lastPong: number;
  winStart: number;
  winCount: number;
  off: (() => Promise<void>) | null;
  hb: ReturnType<typeof setInterval> | null;
}

export class Gateway {
  private readonly byUser = new Map<string, Conn>();
  private readonly all = new Set<Conn>();

  constructor(private readonly ctx: AppContext) {}

  get connections(): number {
    return this.all.size;
  }

  accept(socket: WebSocket, ip = 'unknown'): void {
    const conn: Conn = {
      id: randomBytes(6).toString('hex'),
      ip,
      socket,
      userId: null,
      matchId: null,
      replaced: false,
      lastPong: Date.now(),
      winStart: Date.now(),
      winCount: 0,
      off: null,
      hb: null,
    };
    this.all.add(conn);
    this.ctx.metrics.wsConnections.set(this.all.size);
    const helloTimer = setTimeout(() => {
      if (!conn.userId) this.fail(conn, 'hello_timeout', 'HELLO kutildi.');
    }, HELLO_TIMEOUT_MS);

    socket.on('message', (data, isBinary) => {
      if (isBinary) return this.fail(conn, 'bad_message', 'Faqat matnli JSON.');
      void this.onMessage(conn, data.toString()).catch((e) => {
        this.ctx.log.error({ err: e }, 'ws message failed');
        this.send(conn, { type: 'ERROR', code: 'internal', message: 'Server xatosi.' });
      });
    });
    socket.on('close', () => {
      clearTimeout(helloTimer);
      // To‘xtash paytida Redis allaqachon yopilgan bo‘lishi mumkin — ushlanmagan rad etish bo‘lmasin.
      this.onClose(conn).catch((err) => this.ctx.log.warn({ err, evt: 'ws.close_failed' }, 'ws close handling failed'));
    });
    socket.on('error', () => socket.terminate());
  }

  private send(conn: Conn, msg: ServerMessage): void {
    if (conn.socket.readyState === 1) conn.socket.send(JSON.stringify(msg));
  }

  private fail(conn: Conn, code: Extract<ServerMessage, { type: 'ERROR' }>['code'], message: string): void {
    this.send(conn, { type: 'ERROR', code, message });
    conn.socket.close(4000, code);
  }

  private async onMessage(conn: Conn, text: string): Promise<void> {
    const now = Date.now();
    if (now - conn.winStart >= 1000) {
      conn.winStart = now;
      conn.winCount = 0;
    }
    if (++conn.winCount > MAX_MSGS_PER_SEC) {
      if (conn.winCount === MAX_MSGS_PER_SEC + 1) {
        this.ctx.metrics.wsRejected.inc({ reason: 'msg_rate' });
        this.send(conn, { type: 'ERROR', code: 'rate_limited', message: 'Juda koʻp xabar.' });
      }
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return this.send(conn, { type: 'ERROR', code: 'bad_message', message: 'JSON emas.' });
    }
    const p = parseClientMessage(raw);
    if (!p.ok) return this.send(conn, { type: 'ERROR', code: 'bad_message', message: p.error });
    const msg = p.msg;

    if (msg.type === 'HELLO') return this.onHello(conn, msg.token);
    if (!conn.userId) return this.fail(conn, 'unauthorized', 'Avval HELLO yuboring.');
    const userId = conn.userId;

    switch (msg.type) {
      case 'PONG':
        conn.lastPong = now;
        if (msg.nonce.startsWith('hb:')) {
          const sent = Number(msg.nonce.slice(3));
          if (Number.isFinite(sent) && sent <= now) this.ctx.metrics.wsRtt.observe({ kind: 'heartbeat' }, now - sent);
        }
        if (msg.nonce.startsWith('m:')) {
          const matchId = msg.nonce.split(':')[1]!;
          // Faqat o‘z jangiga: begona matchId bilan boshqa jang hostini uyg‘otib/olib bo‘lmasin.
          if (!matchId || (conn.matchId ?? (await this.ctx.battles.activeMatchOf(userId))) !== matchId) return;
          await this.ctx.battles.route(matchId, { kind: 'pong', userId, nonce: msg.nonce, recvWall: this.ctx.clock.now() });
        }
        return;
      case 'QUEUE_JOIN':
        return this.gate(conn, async () => {
          const r = await this.ctx.mm.join(userId);
          if (r.status === 'queued') this.send(conn, { type: 'QUEUE_STATUS', status: 'queued', poolKey: r.poolKey, since: this.ctx.clock.now() });
          else this.send(conn, { type: 'BOT_OFFER', level: r.level, reason: r.reason, waitedMs: 0 });
        });
      case 'QUEUE_LEAVE':
        await this.ctx.mm.leave(userId);
        return this.send(conn, { type: 'QUEUE_STATUS', status: 'left' });
      case 'BOT_BATTLE':
        return this.gate(conn, async () => {
          conn.matchId = await this.ctx.mm.startBotBattle(userId, msg.level);
        });
      case 'EMOTE': {
        const u = await getUser(this.ctx.db, userId);
        if (!u || isRestricted(u, this.ctx.clock.now())) return this.send(conn, { type: 'ERROR', code: 'account_restricted', message: 'Emotsiyalar vaqtincha yopiq.' });
        const rl = await this.ctx.rate.hit(this.ctx.rules.emote, userId);
        if (!rl.allowed) return this.send(conn, { type: 'ERROR', code: 'rate_limited', message: 'Biroz kuting.' });
        return this.toBattle(conn, msg);
      }
      case 'KEYS':
      case 'MODE_SWITCH':
      case 'SELECT_TARGET':
      case 'PASTE':
        return this.toBattle(conn, msg);
    }
  }

  private async toBattle(conn: Conn, msg: Extract<ClientMessage, { matchId: string }>): Promise<void> {
    if (!conn.matchId) conn.matchId = await this.ctx.battles.activeMatchOf(conn.userId!);
    if (conn.matchId !== msg.matchId) {
      return this.send(conn, { type: 'INPUT_REJECTED', matchId: msg.matchId, reason: 'not_in_battle', ...(msg.type === 'KEYS' ? { seq: msg.seq } : {}) });
    }
    const ok = await this.ctx.battles.route(msg.matchId, { kind: 'msg', userId: conn.userId!, msg, recvWall: this.ctx.clock.now() });
    if (!ok) {
      conn.matchId = null;
      this.send(conn, { type: 'INPUT_REJECTED', matchId: msg.matchId, reason: 'battle_ended' });
    }
  }

  private async gate(conn: Conn, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (e) {
      if (e instanceof GateError) this.send(conn, { type: 'ERROR', code: e.code, message: e.message });
      else throw e;
    }
  }

  private async onHello(conn: Conn, token: string): Promise<void> {
    if (conn.userId) return;
    const claims = await this.ctx.tokens.verify(token);
    const user = claims ? await getUser(this.ctx.db, claims.sub) : null;
    if (!user || user.status !== 'active') {
      this.ctx.metrics.wsRejected.inc({ reason: 'hello_unauthorized' });
      this.ctx.log.info({ evt: 'ws.hello_rejected', ip: conn.ip }, 'ws hello rejected');
      return this.fail(conn, 'unauthorized', 'Token yaroqsiz yoki hisob faol emas.');
    }
    conn.userId = user.id;

    // Bitta foydalanuvchi — bitta faol ulanish (shu instansda). Eskisi yopiladi, uning uzilishi jangga ta’sir qilmaydi.
    const prev = this.byUser.get(user.id);
    if (prev && prev !== conn) {
      prev.replaced = true;
      this.send(prev, { type: 'ERROR', code: 'unauthorized', message: 'Boshqa oynada ulandingiz.' });
      prev.socket.close(4001, 'replaced');
    }
    this.byUser.set(user.id, conn);
    await this.ctx.redis.set(this.ctx.keys.presence(user.id), `${this.ctx.cfg.instanceId}:${conn.id}`, 'EX', 30);
    conn.off = await this.ctx.bus.onUser(user.id, (m) => {
      const msg = m as ServerMessage;
      if (msg.type === 'MATCH_FOUND' || msg.type === 'BATTLE_START' || msg.type === 'BATTLE_SNAPSHOT') conn.matchId = msg.matchId;
      if (msg.type === 'BATTLE_RESULT' || msg.type === 'MATCH_CANCELLED') conn.matchId = null;
      this.send(conn, msg);
    });
    conn.hb = setInterval(() => {
      if (Date.now() - conn.lastPong > HEARTBEAT_DEAD_MS) {
        conn.socket.terminate();
        return;
      }
      this.send(conn, { type: 'PING', nonce: `hb:${Date.now()}` });
      this.ctx.redis.set(this.ctx.keys.presence(user.id), `${this.ctx.cfg.instanceId}:${conn.id}`, 'EX', 30).catch(() => {});
    }, HEARTBEAT_MS);

    const active = await this.ctx.battles.activeMatchOf(user.id);
    this.send(conn, { type: 'WELCOME', protocol: PROTOCOL_VERSION, user: publicUser(user), serverTime: this.ctx.clock.now(), activeMatchId: active });
    if (active) {
      conn.matchId = active;
      const ok = await this.ctx.battles.route(active, { kind: 'conn', userId: user.id, connected: true, recvWall: this.ctx.clock.now() });
      if (!ok) {
        await this.ctx.redis.del(this.ctx.keys.userBattle(user.id));
        conn.matchId = null;
      }
    }
  }

  private async onClose(conn: Conn): Promise<void> {
    this.all.delete(conn);
    this.ctx.metrics.wsConnections.set(this.all.size);
    if (conn.hb) clearInterval(conn.hb);
    if (!conn.userId) return;
    const userId = conn.userId;
    if (this.byUser.get(userId) === conn) this.byUser.delete(userId);
    if (conn.replaced) return;
    await conn.off?.();
    const presence = await this.ctx.redis.get(this.ctx.keys.presence(userId));
    if (presence && presence !== `${this.ctx.cfg.instanceId}:${conn.id}`) return; // boshqa joyda qayta ulangan
    await this.ctx.redis.del(this.ctx.keys.presence(userId));
    await this.ctx.mm.leave(userId);
    const matchId = conn.matchId ?? (await this.ctx.battles.activeMatchOf(userId));
    if (matchId) await this.ctx.battles.route(matchId, { kind: 'conn', userId, connected: false, recvWall: this.ctx.clock.now() });
  }

  /** Server to‘xtaganda. */
  closeAll(): void {
    for (const c of this.all) {
      c.replaced = true; // jangga DISCONNECT yubormaymiz: boshqa instans snapshotdan davom ettiradi
      if (c.hb) clearInterval(c.hb);
      c.socket.close(1012, 'restart');
    }
  }
}
