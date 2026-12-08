/**
 * Kichik TezType WebSocket mijozi (brauzer va Node 22+ dagi global `WebSocket`).
 *
 * - Tugmalarni 50–100 ms li paketlarga yig‘adi (`batchMs`, standart 60 ms).
 * - Server PING iga avtomatik PONG qaytaradi.
 * - `waitFor()` — testlar va demo uchun qulay.
 * - Uzilganda o‘zi qayta ulanmaydi: `connect()` ni qayta chaqiring — server
 *   faol jangni topib BATTLE_SNAPSHOT yuboradi (15 s ichida).
 */
import type { ClientMessage, ServerMessage, ServerMessageOf, ServerMessageType } from './messages.js';
import { PROTOCOL_VERSION } from './messages.js';

type Listener = (msg: ServerMessage) => void;

export interface TezTypeClientOptions {
  /** ws://host:port/ws */
  url: string;
  token: string;
  /** Tugma paketi oralig‘i, ms (50–100 tavsiya etiladi). */
  batchMs?: number;
  /** Monoton soat (standart: performance.now). Testlarda almashtiriladi. */
  now?: () => number;
  /** Maxsus WebSocket konstruktori (eski Node uchun `ws` paketi). */
  WebSocketImpl?: typeof WebSocket;
}

export class TezTypeClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private pendingKeys: { k: string; t: number }[] = [];
  private pendingMatch: string | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private seq = 0;
  readonly log: ServerMessage[] = [];
  private readonly batchMs: number;
  private readonly now: () => number;

  constructor(private readonly opts: TezTypeClientOptions) {
    this.batchMs = opts.batchMs ?? 60;
    this.now = opts.now ?? (() => performance.now());
  }

  /** Ulanadi va WELCOME ni kutadi. */
  async connect(timeoutMs = 5000): Promise<ServerMessageOf<'WELCOME'>> {
    const WS = this.opts.WebSocketImpl ?? WebSocket;
    const ws = new WS(this.opts.url);
    this.ws = ws;
    ws.onmessage = (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      if (msg.type === 'PING') this.send({ type: 'PONG', nonce: msg.nonce });
      this.log.push(msg);
      for (const l of [...this.listeners]) l(msg);
    };
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('connect timeout')), timeoutMs);
      ws.onopen = () => {
        clearTimeout(t);
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(t);
        reject(new Error('websocket error'));
      };
    });
    const welcome = this.waitFor('WELCOME', undefined, timeoutMs);
    this.send({ type: 'HELLO', token: this.opts.token, protocol: PROTOCOL_VERSION });
    return welcome;
  }

  get connected(): boolean {
    return this.ws?.readyState === 1;
  }

  send(msg: ClientMessage): void {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Berilgan turdagi (va shartga mos) keyingi xabarni kutadi. `fromLog` — avval kelganlarni ham tekshiradi. */
  waitFor<T extends ServerMessageType>(
    type: T,
    pred?: (m: ServerMessageOf<T>) => boolean,
    timeoutMs = 5000,
    fromLog = false,
  ): Promise<ServerMessageOf<T>> {
    if (fromLog) {
      const hit = this.log.find((m) => m.type === type && (!pred || pred(m as ServerMessageOf<T>)));
      if (hit) return Promise.resolve(hit as ServerMessageOf<T>);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`waitFor(${type}) timeout`));
      }, timeoutMs);
      const off = this.on((m) => {
        if (m.type === type && (!pred || pred(m as ServerMessageOf<T>))) {
          clearTimeout(timer);
          off();
          resolve(m as ServerMessageOf<T>);
        }
      });
    });
  }

  /** Bitta tugma: paketga qo‘shiladi va `batchMs` da yuboriladi. */
  key(matchId: string, k: string, t: number = this.now()): void {
    if (this.pendingMatch !== null && this.pendingMatch !== matchId) this.flush();
    this.pendingMatch = matchId;
    this.pendingKeys.push({ k, t });
    if (this.pendingKeys.length >= 32) this.flush();
    else if (!this.flushTimer) this.flushTimer = setTimeout(() => this.flush(), this.batchMs);
  }

  /** Yig‘ilgan tugmalarni darhol yuboradi; paket raqamini qaytaradi. */
  flush(untrusted?: number): number | null {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (!this.pendingMatch || this.pendingKeys.length === 0) return null;
    const seq = ++this.seq;
    this.send({
      type: 'KEYS',
      matchId: this.pendingMatch,
      seq,
      keys: this.pendingKeys,
      ...(untrusted ? { untrusted } : {}),
    });
    this.pendingKeys = [];
    return seq;
  }

  switchMode(matchId: string, mode?: 'attack' | 'restore'): void {
    this.flush();
    this.send({ type: 'MODE_SWITCH', matchId, ...(mode ? { mode } : {}), t: this.now() });
  }

  selectTarget(matchId: string, wordIndex: number): void {
    this.flush();
    this.send({ type: 'SELECT_TARGET', matchId, wordIndex, t: this.now() });
  }

  close(): void {
    this.flush();
    this.ws?.close();
    this.ws = null;
  }

  /** Testlar uchun: socketni toza yopmasdan uzish (tarmoq uzilishiga o‘xshash). */
  drop(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.pendingKeys = [];
    this.ws?.close();
    this.ws = null;
  }
}
