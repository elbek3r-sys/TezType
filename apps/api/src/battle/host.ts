/**
 * BattleHost — bitta jangning server-authoritative holati.
 *
 * Bitta instans (owner) jangni yurgizadi: barcha kirishlar `@teztype/core`
 * `step()` orqali o‘tadi, hodisalar ikkala o‘yinchiga yuboriladi. Holat
 * Redis ga snapshot qilinadi — owner o‘chsa boshqa instans jangni davom ettiradi.
 */
import {
  createBattle,
  step,
  type BattleInput,
  type BattleState,
  type CreateBattleParams,
  type TypingEvent,
} from '@teztype/core';
import { BotPlayer, type BotSnapshot } from '@teztype/bot-ai';
import type { ArenaKind, BattleView, ClientMessage, InputRejectReason, OpponentInfo, ServerMessage } from '@teztype/protocol';
import { EMOTES } from '@teztype/protocol';
import { DEFAULT_ANTICHEAT, emptyLog, hasPasteBurst, isAutoRepeat, keysInLastSecond, liveReasons, type CheatReason, type KeystrokeLog, type RepeatRun } from '../anticheat/analyzer.js';
import { mapKeyTimes } from './timing.js';

export interface BattleSide {
  /** Core o‘yinchi id: odam uchun userId, bot uchun `bot_<daraja>`. */
  playerId: string;
  userId: string | null;
  botLevel: number | null;
  nickname: string;
  ageGroup: 'kids' | 'teen' | 'pro';
  words: string[];
  league?: string;
}

export interface MatchSpec {
  matchId: string;
  arena: ArenaKind;
  ageMode: 'standard' | 'kids';
  sides: [BattleSide, BattleSide];
  rated: boolean;
  poolKey: string | null;
  roomId: string | null;
  assignmentId: string | null;
  createdAtWall: number;
  /** Jang soatining nol nuqtasi (devor soati): sanoq tugagan payt. */
  epochWall: number;
}

export type HostInput =
  | { kind: 'msg'; userId: string; msg: ClientMessage; recvWall: number }
  | { kind: 'conn'; userId: string; connected: boolean; recvWall: number }
  | { kind: 'pong'; userId: string; nonce: string; recvWall: number };

/** Redis jang snapshoti formati. O‘zgarsa oshiriladi: eski/yangi instans boshqa versiyani olmaydi (FX-07). */
export const SNAPSHOT_VERSION = 1;

export interface HostSnapshot {
  v: typeof SNAPSHOT_VERSION;
  spec: MatchSpec;
  phase: BattleHost['phase'];
  state: BattleState | null;
  inputs: BattleInput[];
  events: TypingEvent[];
  logs: Record<string, KeystrokeLog>;
  lastMs: Record<string, number>;
  pings: Record<string, number[]>;
  offline: string[];
  bot: BotSnapshot | null;
  /** Jonli anti-cheat sabablari (v1.0; eski snapshotlarda yo‘q). */
  live?: Record<string, CheatReason[]>;
}

/** Kuzatuv ilgaklari (metrikalar/loglar uchun). Host o‘zi I/O qilmaydi. */
export interface HostHooks {
  rejected?(reason: InputRejectReason): void;
  disconnect?(playerId: string): void;
  reconnect?(playerId: string): void;
  live?(playerId: string, reason: CheatReason): void;
  rtt?(ms: number): void;
}

export type Send = (userId: string, msg: ServerMessage) => void;

export const PINGS_PER_MATCH = 3;

export function coreArena(a: ArenaKind): CreateBattleParams['arena'] {
  return a === 'bot' ? 'bot' : a === 'public' ? 'public' : 'friends';
}

export class BattleHost {
  phase: 'countdown' | 'active' | 'ended' = 'countdown';
  state: BattleState | null = null;
  inputs: BattleInput[] = [];
  /** Barcha core hodisalari (typing_events ga yoziladi). */
  events: TypingEvent[] = [];
  logs: Record<string, KeystrokeLog> = {};
  lastMs: Record<string, number> = {};
  /** AC-F2: bir xil tugma ketma-ketligi (vaqtinchalik, snapshotga yozilmaydi). */
  private repeatRun: Record<string, RepeatRun> = {};
  pings: Record<string, number[]> = {};
  /** Ulanmagan odam o‘yinchilar (playerId). */
  offline = new Set<string>();
  bot: BotPlayer | null = null;
  /** Jang paytida aniqlangan shubhalar (playerId → sabablar). */
  live: Record<string, CheatReason[]> = {};
  private pingSent = new Map<string, { playerId: string; wall: number; n: number }>();
  private outbox: TypingEvent[] = [];
  dirty = true;

  constructor(
    readonly spec: MatchSpec,
    private readonly send: Send,
    private readonly hooks: HostHooks = {},
  ) {
    for (const s of spec.sides) {
      if (s.userId) {
        this.logs[s.playerId] = emptyLog();
        this.pings[s.playerId] = [];
        this.offline.add(s.playerId);
      } else if (s.botLevel) {
        this.bot = new BotPlayer({ id: s.playerId, level: s.botLevel, seed: spec.matchId, age: spec.ageMode, words: s.words });
      }
    }
  }

  static fromSnapshot(snap: HostSnapshot, send: Send, hooks: HostHooks = {}): BattleHost {
    const h = new BattleHost(snap.spec, send, hooks);
    h.live = snap.live ?? {};
    h.phase = snap.phase;
    h.state = snap.state;
    h.inputs = snap.inputs;
    h.events = snap.events;
    h.logs = snap.logs;
    h.lastMs = snap.lastMs;
    h.pings = snap.pings;
    h.offline = new Set(snap.offline);
    h.bot = snap.bot ? BotPlayer.restore(snap.bot) : null;
    return h;
  }

  snapshot(): HostSnapshot {
    return {
      v: SNAPSHOT_VERSION,
      spec: this.spec,
      phase: this.phase,
      state: this.state,
      inputs: this.inputs,
      events: this.events,
      logs: this.logs,
      lastMs: this.lastMs,
      pings: this.pings,
      offline: [...this.offline],
      bot: this.bot ? this.bot.serialize() : null,
      live: this.live,
    };
  }

  get matchId(): string {
    return this.spec.matchId;
  }

  humans(): BattleSide[] {
    return this.spec.sides.filter((s) => s.userId !== null);
  }

  sideOfUser(userId: string): BattleSide | undefined {
    return this.spec.sides.find((s) => s.userId === userId);
  }

  opponentOf(playerId: string): BattleSide {
    return this.spec.sides[0].playerId === playerId ? this.spec.sides[1] : this.spec.sides[0];
  }

  battleNow(wall: number): number {
    return wall - this.spec.epochWall;
  }

  createParams(): CreateBattleParams {
    return {
      matchId: this.spec.matchId,
      arena: coreArena(this.spec.arena),
      ageMode: this.spec.ageMode,
      players: [
        { id: this.spec.sides[0].playerId, words: this.spec.sides[0].words },
        { id: this.spec.sides[1].playerId, words: this.spec.sides[1].words },
      ],
      nowMs: 0,
      // So‘zlar saqlashda (yosh guruhi bo‘yicha) tekshirilgan; aralash yoshdagi do‘stlar xonasida ham ishlaydi.
      validate: false,
    };
  }

  // ───────────────────────────── sanoq va ping ─────────────────────────────

  /** MATCH_FOUND va birinchi PING larni yuboradi (o‘yinchi ulangan bo‘lsa). */
  announce(userId: string | null, wall: number): void {
    for (const s of this.humans()) {
      if (userId !== null && s.userId !== userId) continue;
      const opp = this.opponentOf(s.playerId);
      this.send(s.userId!, {
        type: 'MATCH_FOUND',
        matchId: this.matchId,
        arena: this.spec.arena,
        you: s.playerId,
        opponent: opponentInfo(opp),
        startsInMs: Math.max(0, this.spec.epochWall - wall),
      });
      if (this.phase === 'countdown' && (this.pings[s.playerId]?.length ?? 0) < PINGS_PER_MATCH) this.sendPing(s, wall);
    }
  }

  private sendPing(s: BattleSide, wall: number): void {
    const n = this.pings[s.playerId]!.length;
    const nonce = `m:${this.matchId}:${n}${Math.floor(Math.random() * 1e9).toString(36)}`;
    this.pingSent.set(nonce, { playerId: s.playerId, wall, n });
    this.send(s.userId!, { type: 'PING', nonce });
  }

  private onPong(userId: string, nonce: string, wall: number): void {
    const p = this.pingSent.get(nonce);
    const side = this.sideOfUser(userId);
    if (!p || !side || p.playerId !== side.playerId) return;
    this.pingSent.delete(nonce);
    const arr = this.pings[side.playerId]!;
    arr.push(Math.max(0, wall - p.wall));
    this.hooks.rtt?.(Math.max(0, wall - p.wall));
    this.dirty = true;
    if (this.phase === 'countdown' && arr.length < PINGS_PER_MATCH) this.sendPing(side, wall);
  }

  medianPing(playerId: string): number | null {
    const a = [...(this.pings[playerId] ?? [])].sort((x, y) => x - y);
    return a.length ? a[Math.floor(a.length / 2)]! : null;
  }

  /** Sanoq tugagach jangni boshlaydi. */
  begin(pingWarnMs: number): void {
    const r = createBattle(this.createParams());
    this.state = r.state;
    this.phase = 'active';
    this.collect(r.events);
    for (const s of this.humans()) {
      const rtt = this.medianPing(s.playerId);
      if (rtt !== null) this.send(s.userId!, { type: 'PING_RESULT', matchId: this.matchId, rttMs: rtt, warning: rtt > pingWarnMs });
      this.send(s.userId!, { type: 'BATTLE_START', matchId: this.matchId, you: s.playerId, battleNow: 0, view: this.view(s.playerId) });
    }
    // Sanoq paytida ulanmagan o‘yinchi: 15 s qayta ulanish taymeri jang boshidan.
    for (const pid of this.offline) this.apply({ type: 'DISCONNECT', playerId: pid, nowMs: 0 });
    this.dirty = true;
  }

  // ───────────────────────────── kirishlar ─────────────────────────────

  handle(input: HostInput): void {
    if (input.kind === 'pong') return this.onPong(input.userId, input.nonce, input.recvWall);
    const side = this.sideOfUser(input.userId);
    if (!side) return;
    if (input.kind === 'conn') return this.onConn(side, input.connected, input.recvWall);

    const msg = input.msg;
    const now = this.battleNow(input.recvWall);
    const reject = (reason: InputRejectReason, seq?: number) => {
      this.hooks.rejected?.(reason);
      this.send(side.userId!, { type: 'INPUT_REJECTED', matchId: this.matchId, reason, ...(seq !== undefined ? { seq } : {}) });
    };

    if (msg.type === 'EMOTE') {
      for (const s of this.humans()) this.send(s.userId!, { type: 'EMOTE', matchId: this.matchId, from: side.playerId, emote: msg.emote, text: EMOTES[msg.emote] });
      return;
    }
    if (msg.type === 'PASTE') {
      this.logs[side.playerId]!.pasteAttempts++;
      this.dirty = true;
      this.checkLive(side.playerId, this.state?.nowMs ?? 0);
      return reject('paste');
    }
    if (this.phase !== 'active' || !this.state) {
      if (msg.type === 'KEYS') return reject(this.phase === 'ended' ? 'battle_ended' : 'battle_not_started', msg.seq);
      return reject(this.phase === 'ended' ? 'battle_ended' : 'battle_not_started');
    }
    const pid = side.playerId;
    const log = this.logs[pid]!;
    const coreNow = (t: number) => Math.max(t, this.state!.nowMs);

    switch (msg.type) {
      case 'KEYS': {
        log.untrusted += msg.untrusted ?? 0;
        // Server tomonidagi paste: mijoz PASTE yubormasa ham, bir zumda kelgan tugmalar zanjiri rad etiladi.
        if (hasPasteBurst(msg.keys.map((k) => k.t))) {
          log.pasteAttempts++;
          this.dirty = true;
          this.checkLive(pid, now);
          this.send(side.userId!, { type: 'KEYS_ACK', matchId: this.matchId, seq: msg.seq, accepted: 0, rejected: msg.keys.length });
          return reject('paste', msg.seq);
        }
        // Anti-cheat uchun vaqtlar: paket ichidagi oraliqlar saqlanadi (≤300 ms orqaga).
        const times = mapKeyTimes({ recvMs: now, clientTs: msg.keys.map((k) => k.t), lastMs: this.lastMs[pid] ?? 0, stateNowMs: 0 });
        let accepted = 0;
        let rejected = 0;
        let reason: InputRejectReason | null = null;
        for (let i = 0; i < msg.keys.length; i++) {
          const k = msg.keys[i]!.k.normalize('NFC');
          const t = times[i]!;
          if ([...k].length !== 1) {
            log.multiCharRejected++;
            rejected++;
            reason = 'multi_char';
            continue;
          }
          // AC-F2: tugmani bosib turish (auto-repeat) — rad, lekin flag emas va tahlilga kirmaydi.
          if (isAutoRepeat((this.repeatRun[pid] ??= { key: '', t: -Infinity, n: 0 }), k, t)) {
            rejected++;
            reason ??= 'auto_repeat';
            continue;
          }
          if (keysInLastSecond(log.times, t) >= DEFAULT_ANTICHEAT.hardMaxKeysPerSecond) {
            log.rateRejected++;
            rejected++;
            reason ??= 'rate_limit';
            continue;
          }
          log.times.push(t);
          this.lastMs[pid] = t;
          accepted++;
          this.apply({ type: 'KEY', playerId: pid, key: k, nowMs: coreNow(t) });
          if (this.phase !== 'active') break;
        }
        this.send(side.userId!, { type: 'KEYS_ACK', matchId: this.matchId, seq: msg.seq, accepted, rejected });
        if (reason) reject(reason, msg.seq);
        this.checkLive(pid, this.lastMs[pid] ?? now);
        break;
      }
      case 'MODE_SWITCH':
        this.lastMs[pid] = Math.max(this.lastMs[pid] ?? 0, now);
        this.apply({ type: 'SWITCH_MODE', playerId: pid, ...(msg.mode ? { mode: msg.mode } : {}), nowMs: coreNow(now) });
        break;
      case 'SELECT_TARGET':
        this.lastMs[pid] = Math.max(this.lastMs[pid] ?? 0, now);
        this.apply({ type: 'SELECT_TARGET', playerId: pid, wordIndex: msg.wordIndex, nowMs: coreNow(now) });
        break;
      default:
        break;
    }
  }

  /** Jonli shubha: yangi sabab paydo bo‘lsa yoziladi (bir marta). */
  private checkLive(pid: string, nowMs: number): void {
    const log = this.logs[pid];
    if (!log) return;
    const have = (this.live[pid] ??= []);
    for (const r of liveReasons(log, nowMs)) {
      if (have.includes(r)) continue;
      have.push(r);
      this.dirty = true;
      this.hooks.live?.(pid, r);
    }
    if (have.length === 0) delete this.live[pid];
  }

  /** Shu jangda jonli shubha qilingan o‘yinchilar. */
  liveSuspects(): string[] {
    return Object.keys(this.live).filter((k) => (this.live[k]?.length ?? 0) > 0);
  }

  private onConn(side: BattleSide, connected: boolean, wall: number): void {
    const pid = side.playerId;
    if (connected) this.offline.delete(pid);
    else this.offline.add(pid);
    this.dirty = true;
    if (this.phase === 'countdown') {
      if (connected) this.announce(side.userId, wall);
      return;
    }
    if (this.phase !== 'active' || !this.state) return;
    const now = Math.max(this.battleNow(wall), this.state.nowMs);
    const p = this.state.players.find((x) => x.id === pid)!;
    if (connected) {
      if (!p.connected) {
        this.hooks.reconnect?.(pid);
        this.apply({ type: 'RECONNECT', playerId: pid, nowMs: now });
      }
      if (this.phase === 'active') {
        this.send(side.userId!, {
          type: 'BATTLE_SNAPSHOT',
          matchId: this.matchId,
          you: pid,
          battleNow: now,
          view: this.view(pid),
          opponent: opponentInfo(this.opponentOf(pid)),
        });
      }
    } else if (p.connected) {
      this.hooks.disconnect?.(pid);
      this.apply({ type: 'DISCONNECT', playerId: pid, nowMs: now });
    }
  }

  /**
   * Snapshotdan olingan jangda (owner o‘chgan) ulanishi tasdiqlanmagan o‘yinchilarni uzilgan deb
   * belgilaydi: 15 s qayta ulanish taymeri SHU paytdan boshlanadi. Aks holda vaqt cheklovisiz
   * (bolalar) jang hech qachon tugamasligi mumkin edi.
   */
  markOfflineExcept(online: ReadonlySet<string>, wall: number): string[] {
    const marked: string[] = [];
    for (const s of this.humans()) {
      if (online.has(s.userId!)) continue;
      if (this.phase === 'countdown') {
        this.offline.add(s.playerId);
        continue;
      }
      if (this.phase !== 'active' || !this.state) continue;
      const p = this.state.players.find((x) => x.id === s.playerId)!;
      this.offline.add(s.playerId);
      if (p.connected) {
        this.hooks.disconnect?.(s.playerId);
        this.apply({ type: 'DISCONNECT', playerId: s.playerId, nowMs: Math.max(this.battleNow(wall), this.state.nowMs) });
        marked.push(s.playerId);
      }
    }
    this.dirty = true;
    return marked;
  }

  /** Server sikli: bot harakatlari va taymerlar (soya, yarim so‘z, uzilish, jang vaqti). */
  advance(wall: number, pingWarnMs: number): void {
    if (this.phase === 'countdown') {
      if (wall >= this.spec.epochWall) this.begin(pingWarnMs);
      else return;
    }
    if (this.phase !== 'active' || !this.state) return;
    const now = this.battleNow(wall);
    if (this.bot && this.bot.nextActionAtMs() <= now) {
      for (const input of this.bot.tick(now, this.state)) {
        this.apply({ ...input, nowMs: Math.max(input.nowMs, this.state.nowMs) });
        if (this.phase !== 'active') break;
      }
      this.dirty = true;
    }
    if (this.phase === 'active' && now > this.state.nowMs) this.apply({ type: 'TICK', nowMs: now }, true);
  }

  private apply(input: BattleInput, tick = false): void {
    const r = step(this.state!, input);
    this.state = r.state;
    if (!tick || r.events.length > 0) {
      this.inputs.push(input);
      this.dirty = true;
    }
    this.collect(r.events);
    if (r.state.status === 'ended') this.phase = 'ended';
  }

  private collect(events: TypingEvent[]): void {
    for (const e of events) {
      this.events.push(e);
      this.outbox.push(e);
    }
  }

  /** To‘plangan hodisalarni yuboradi. Raqibning INPUT_IGNORED lari yuborilmaydi. */
  flush(): void {
    if (this.outbox.length === 0) return;
    const out = this.outbox;
    this.outbox = [];
    for (const s of this.humans()) {
      const mine = out.filter((e) => e.type !== 'INPUT_IGNORED' || e.playerId === s.playerId);
      if (mine.length) this.send(s.userId!, { type: 'BATTLE_EVENTS', matchId: this.matchId, events: mine });
    }
  }

  /** Mijoz ko‘radigan holat: raqibning ichki urinishi yashirilgan. */
  view(forPlayerId: string): BattleView {
    const s = this.state!;
    return {
      ...s,
      players: s.players.map((p) =>
        p.id === forPlayerId ? p : { ...p, attempt: null, parked: null },
      ) as BattleView['players'],
    };
  }
}

export function opponentInfo(s: BattleSide): OpponentInfo {
  return {
    playerId: s.playerId,
    nickname: s.nickname,
    isBot: s.userId === null,
    ...(s.botLevel ? { botLevel: s.botLevel } : {}),
    ...(s.league ? { league: s.league } : {}),
  };
}
