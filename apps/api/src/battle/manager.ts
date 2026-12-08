/**
 * BattleManager — jang yaratish, kirishlarni owner instansga yo‘naltirish,
 * server sikli, Redis snapshot va owner o‘chganda jangni o‘ziga olish.
 */
import { randomBytes } from 'node:crypto';
import type { ServerMessage } from '@teztype/protocol';
import type { AppContext } from '../context.js';
import { cancelMatch } from '../db/maintenance.js';
import { BattleHost, SNAPSHOT_VERSION, type BattleSide, type HostHooks, type HostInput, type HostSnapshot, type MatchSpec } from './host.js';

const SNAPSHOT_TTL_S = 2 * 3600;
const OWNER_TTL_MS = 15_000;
const SNAPSHOT_EVERY_MS = 1000;
const OWNER_REFRESH_MS = 5000;
/** Har shuncha ms da egasiz (owner o‘chgan, hech kim kirish yubormayotgan) janglar qidiriladi. */
const REAP_EVERY_MS = 5000;
const INSTANCE_TTL_MS = 15_000;
const ADOPT_RETRY_STEPS = 20;
const ADOPT_RETRY_MS = 25;
/** Snapshotsiz «active» jang shundan eski bo‘lsa, ishga tushishda bekor qilinadi. */
const ORPHAN_MIN_AGE_MS = 60_000;

export interface CreateMatchInput {
  arena: MatchSpec['arena'];
  sides: [BattleSide, BattleSide];
  rated?: boolean;
  poolKey?: string | null;
  roomId?: string | null;
  assignmentId?: string | null;
}

export class BattleManager {
  private readonly hosts = new Map<string, BattleHost>();
  private readonly unsub = new Map<string, () => Promise<void>>();
  private readonly finalizing = new Set<string>();
  private readonly adopting = new Map<string, Promise<boolean>>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastSnap = new Map<string, number>();
  private lastOwnerRefresh = 0;
  private lastReap = 0;
  private busy = false;

  constructor(private readonly ctx: AppContext) {}

  private current: Promise<void> | null = null;

  start(): void {
    this.timer = setInterval(() => {
      if (!this.current) this.current = this.loop().finally(() => (this.current = null));
    }, this.ctx.cfg.battleLoopMs);
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    // Davom etayotgan sikl (reaper, snapshot) tugashini kutamiz — Redis yopilgandan keyin ishlamasin.
    await this.current?.catch(() => {});
    await Promise.allSettled([...this.adopting.values()]);
    for (const h of this.hosts.values()) await this.saveSnapshot(h).catch(() => {});
    for (const u of this.unsub.values()) await u();
    // Owner qulfini bo‘shatamiz — boshqa instans darhol olishi mumkin.
    for (const id of this.hosts.keys()) await this.ctx.redis.del(this.ctx.keys.battleOwner(id)).catch(() => {});
    await this.ctx.redis.del(this.ctx.keys.instance(this.ctx.cfg.instanceId)).catch(() => {});
    this.hosts.clear();
    this.unsub.clear();
  }

  get localCount(): number {
    return this.hosts.size;
  }

  getLocal(matchId: string): BattleHost | undefined {
    return this.hosts.get(matchId);
  }

  private send = (userId: string, msg: ServerMessage): void => {
    this.ctx.bus.toUser(userId, msg).catch((err) => this.ctx.log.warn({ err, evt: 'bus.send_failed' }, 'publish failed'));
  };

  private hooksFor(spec: MatchSpec): HostHooks {
    const m = this.ctx.metrics;
    const arena = spec.arena;
    return {
      rejected: (reason) => m.inputRejected.inc({ reason }),
      disconnect: (playerId) => {
        m.disconnects.inc({ arena });
        this.ctx.log.info({ evt: 'battle.disconnect', matchId: spec.matchId, playerId }, 'player disconnected');
      },
      reconnect: (playerId) => {
        m.reconnects.inc({ arena });
        this.ctx.log.info({ evt: 'battle.reconnect', matchId: spec.matchId, playerId }, 'player reconnected');
      },
      live: (playerId, reason) => {
        m.anticheatLive.inc({ reason });
        this.ctx.log.warn({ evt: 'anticheat.live', matchId: spec.matchId, playerId, reason, arena }, 'live anti-cheat signal');
      },
      rtt: (ms) => m.wsRtt.observe({ kind: 'prebattle' }, ms),
    };
  }

  newMatchId(): string {
    return `m_${Date.now().toString(36)}${randomBytes(5).toString('hex')}`;
  }

  /** Jang yaratadi (DB qatorlari, Redis kalitlari) va MATCH_FOUND yuboradi. */
  async createMatch(input: CreateMatchInput): Promise<BattleHost> {
    const { ctx } = this;
    const wall = ctx.clock.now();
    const matchId = this.newMatchId();
    const humans = input.sides.filter((s) => s.userId);
    const ageMode = humans.some((s) => s.ageGroup === 'kids') ? 'kids' : 'standard';
    const spec: MatchSpec = {
      matchId,
      arena: input.arena,
      ageMode,
      sides: input.sides,
      rated: input.rated ?? false,
      poolKey: input.poolKey ?? null,
      roomId: input.roomId ?? null,
      assignmentId: input.assignmentId ?? null,
      createdAtWall: wall,
      epochWall: wall + ctx.cfg.countdownMs,
    };
    const host = new BattleHost(spec, this.send, this.hooksFor(spec));
    // Hozir onlayn bo‘lganlar «ulangan» hisoblanadi; qolganlari HELLO bilan ulanadi (aks holda 15 s taymer jang boshidan).
    for (const s of humans) if (await ctx.redis.exists(ctx.keys.presence(s.userId!))) host.offline.delete(s.playerId);

    await ctx.db.query(
      `INSERT INTO matches (id, arena, age_mode, pool_key, room_id, assignment_id, rated, started_at, time_limit_ms, params)
       VALUES ($1,$2,$3,$4,$5,$6,$7, to_timestamp($8 / 1000.0), $9, $10)`,
      [matchId, spec.arena, ageMode, spec.poolKey, spec.roomId, spec.assignmentId, spec.rated, spec.epochWall, null, JSON.stringify(host.createParams())],
    );
    for (let i = 0; i < 2; i++) {
      const s = spec.sides[i]!;
      await ctx.db.query(
        `INSERT INTO match_players (match_id, slot, player_id, user_id, bot_level) VALUES ($1,$2,$3,$4,$5)`,
        [matchId, i, s.playerId, s.userId, s.userId ? null : s.botLevel],
      );
    }
    const multi = ctx.redis.multi().set(ctx.keys.battleOwner(matchId), ctx.cfg.instanceId, 'PX', OWNER_TTL_MS);
    for (const s of humans) multi.set(ctx.keys.userBattle(s.userId!), matchId, 'EX', SNAPSHOT_TTL_S);
    multi.sadd(ctx.keys.activeBattles(), matchId);
    await multi.exec();
    await this.adoptLocal(host);
    await this.saveSnapshot(host);
    host.announce(null, wall);
    ctx.metrics.battlesStarted.inc({ arena: spec.arena });
    ctx.log.info({ evt: 'battle.start', matchId, arena: spec.arena, ageMode, rated: spec.rated, poolKey: spec.poolKey, players: spec.sides.map((s) => s.playerId) }, 'match created');
    return host;
  }

  private async adoptLocal(host: BattleHost): Promise<void> {
    this.hosts.set(host.matchId, host);
    const off = await this.ctx.bus.onMatchInput(host.matchId, (payload) => this.dispatchLocal(host.matchId, payload as HostInput));
    this.unsub.set(host.matchId, off);
  }

  private dispatchLocal(matchId: string, input: HostInput): void {
    const h = this.hosts.get(matchId);
    if (!h) return;
    try {
      h.handle(input);
      h.flush();
      if (h.phase === 'ended') void this.finalize(h);
    } catch (e) {
      this.ctx.log.error({ err: e, matchId }, 'battle input failed');
    }
  }

  /** Kirishni jang egasiga yetkazadi (shu instansda bo‘lsa — to‘g‘ridan-to‘g‘ri). */
  async route(matchId: string, input: HostInput): Promise<boolean> {
    if (this.hosts.has(matchId)) {
      this.dispatchLocal(matchId, input);
      return true;
    }
    const receivers = await this.ctx.bus.toMatch(matchId, input);
    if (receivers > 0) return true;
    // Hech kim tinglamayapti — owner o‘chgan bo‘lishi mumkin: jangni o‘zimizga olamiz.
    if (await this.tryAdopt(matchId)) {
      this.dispatchLocal(matchId, input);
      return true;
    }
    // Boshqa instans aynan hozir snapshotdan olayotgan bo‘lishi mumkin (owner kaliti bor, lekin hali
    // obuna bo‘lmagan): kirish yo‘qolmasin — qisqa muddat qayta yuboramiz.
    for (let i = 0; i < ADOPT_RETRY_STEPS; i++) {
      if (!(await this.ctx.redis.exists(this.ctx.keys.battleOwner(matchId)))) break;
      await new Promise((r) => setTimeout(r, ADOPT_RETRY_MS));
      if (this.hosts.has(matchId)) {
        this.dispatchLocal(matchId, input);
        return true;
      }
      if ((await this.ctx.bus.toMatch(matchId, input)) > 0) return true;
    }
    return false;
  }

  /** Redis snapshotidan jangni tiklash (owner qulfi bo‘sh bo‘lsa). */
  async tryAdopt(matchId: string, via: 'input' | 'reaper' | 'startup' = 'input'): Promise<boolean> {
    if (this.hosts.has(matchId)) return true;
    // Shu instansda bir vaqtda ikki marta olinmasin (masalan, eski socket yopilishi + yangi HELLO).
    const pending = this.adopting.get(matchId);
    if (pending) return pending;
    const p = this.adopt(matchId, via).finally(() => this.adopting.delete(matchId));
    this.adopting.set(matchId, p);
    return p;
  }

  private async adopt(matchId: string, via: 'input' | 'reaper' | 'startup'): Promise<boolean> {
    const { ctx } = this;
    const ok = await ctx.redis.set(ctx.keys.battleOwner(matchId), ctx.cfg.instanceId, 'PX', OWNER_TTL_MS, 'NX');
    if (ok !== 'OK') return false;
    const raw = await ctx.redis.get(ctx.keys.battle(matchId));
    if (!raw) {
      await ctx.redis.del(ctx.keys.battleOwner(matchId));
      return false;
    }
    const snap = JSON.parse(raw) as HostSnapshot;
    if (snap?.v !== SNAPSHOT_VERSION) {
      // FX-07: boshqa format (masalan, reliz almashinuvida eski/yangi kod) — tiklashga urinmaymiz.
      // Jang bekor qilinadi, reyting o‘zgarmaydi, o‘yinchilarga MATCH_CANCELLED('snapshot_incompatible').
      ctx.log.warn({ evt: 'battle.snapshot_incompatible', matchId, v: (snap as { v?: unknown } | null)?.v ?? null, expected: SNAPSHOT_VERSION }, 'incompatible battle snapshot; cancelling');
      await ctx.redis.del(ctx.keys.battle(matchId));
      await ctx.redis.srem(ctx.keys.activeBattles(), matchId);
      await cancelMatch(ctx, matchId, 'snapshot_incompatible');
      await ctx.redis.del(ctx.keys.battleOwner(matchId));
      return false;
    }
    const host = BattleHost.fromSnapshot(snap, this.send, this.hooksFor(snap.spec));
    if (host.phase === 'ended') {
      await this.adoptLocal(host);
      void this.finalize(host);
      return true;
    }
    // Kim haqiqatan ulangan: presence kaliti bor VA uning instansi tirik.
    const online = await this.onlineUsers(host.humans().map((s) => s.userId!));
    const marked = host.markOfflineExcept(online, ctx.clock.now());
    await this.adoptLocal(host);
    host.flush();
    ctx.metrics.battlesAdopted.inc({ via });
    ctx.log.warn({ evt: 'battle.adopted', matchId, via, markedOffline: marked }, 'battle adopted from snapshot');
    return true;
  }

  /** Presence kaliti bor va u ko‘rsatgan instans tirik bo‘lgan foydalanuvchilar. */
  private async onlineUsers(userIds: string[]): Promise<Set<string>> {
    const { ctx } = this;
    const out = new Set<string>();
    if (userIds.length === 0) return out;
    const pres = await ctx.redis.mget(...userIds.map((u) => ctx.keys.presence(u)));
    for (let i = 0; i < userIds.length; i++) {
      const v = pres[i];
      if (!v) continue;
      const inst = v.slice(0, v.lastIndexOf(':'));
      if (inst === ctx.cfg.instanceId || (await ctx.redis.exists(ctx.keys.instance(inst)))) out.add(userIds[i]!);
    }
    return out;
  }

  /** Instans tirikligi (snapshotdan olishda presence ni tekshirish uchun). */
  async heartbeat(): Promise<void> {
    await this.ctx.redis.set(this.ctx.keys.instance(this.ctx.cfg.instanceId), '1', 'PX', INSTANCE_TTL_MS);
  }

  /**
   * Egasiz janglarni olish: owner kaliti yo‘q (instans o‘chgan) va hech kim kirish yubormayapti.
   * Aks holda ikkala o‘yinchi ham ketgan jang hech qachon yakunlanmasdi.
   */
  async reap(via: 'reaper' | 'startup' = 'reaper'): Promise<number> {
    const { ctx } = this;
    const ids = await ctx.redis.smembers(ctx.keys.activeBattles());
    let adopted = 0;
    for (const id of ids) {
      if (this.hosts.has(id)) continue;
      if (await ctx.redis.exists(ctx.keys.battleOwner(id))) continue;
      if (!(await ctx.redis.exists(ctx.keys.battle(id)))) {
        // Snapshot yo‘q (TTL tugagan yoki saqlanmagan) — tiklab bo‘lmaydi.
        await ctx.redis.srem(ctx.keys.activeBattles(), id);
        await cancelMatch(ctx, id, 'snapshot_lost');
        continue;
      }
      if (await this.tryAdopt(id, via)) adopted++;
    }
    return adopted;
  }

  /** Ishga tushganda: Redis dagi egasiz janglarni olish; DB da snapshotsiz «active» janglarni bekor qilish. */
  async recoverOnStartup(): Promise<{ adopted: number; cancelled: number }> {
    const { ctx } = this;
    await this.heartbeat();
    const adopted = await this.reap('startup');
    const r = await ctx.db.query<{ id: string }>(
      `SELECT id FROM matches WHERE status = 'active' AND started_at < now() - make_interval(secs => $1) LIMIT 1000`,
      [ORPHAN_MIN_AGE_MS / 1000],
    );
    let cancelled = 0;
    for (const { id } of r.rows) {
      if (this.hosts.has(id) || (await ctx.redis.exists(ctx.keys.battle(id)))) continue;
      cancelled += await cancelMatch(ctx, id, 'server_recovery');
    }
    if (adopted || cancelled) ctx.log.warn({ evt: 'battle.recovery', adopted, cancelled }, 'startup battle recovery');
    return { adopted, cancelled };
  }

  async activeMatchOf(userId: string): Promise<string | null> {
    return this.ctx.redis.get(this.ctx.keys.userBattle(userId));
  }

  private async loop(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const wall = this.ctx.clock.now();
      for (const h of this.hosts.values()) {
        if (h.phase === 'ended') {
          void this.finalize(h);
          continue;
        }
        try {
          h.advance(wall, this.ctx.cfg.pingWarnMs);
          h.flush();
        } catch (e) {
          this.ctx.log.error({ err: e, matchId: h.matchId }, 'battle loop failed');
        }
        if ((h.phase as BattleHost['phase']) === 'ended') void this.finalize(h);
        else if (h.dirty && wall - (this.lastSnap.get(h.matchId) ?? 0) >= SNAPSHOT_EVERY_MS) await this.saveSnapshot(h).catch(() => {});
      }
      if (wall - this.lastOwnerRefresh >= OWNER_REFRESH_MS) {
        this.lastOwnerRefresh = wall;
        const m = this.ctx.redis.multi();
        m.set(this.ctx.keys.instance(this.ctx.cfg.instanceId), '1', 'PX', INSTANCE_TTL_MS);
        for (const id of this.hosts.keys()) m.set(this.ctx.keys.battleOwner(id), this.ctx.cfg.instanceId, 'PX', OWNER_TTL_MS);
        await m.exec();
      }
      if (wall - this.lastReap >= REAP_EVERY_MS) {
        this.lastReap = wall;
        await this.reap().catch((err) => this.ctx.log.error({ err }, 'battle reaper failed'));
      }
    } finally {
      this.busy = false;
    }
  }

  private async saveSnapshot(h: BattleHost): Promise<void> {
    this.lastSnap.set(h.matchId, this.ctx.clock.now());
    h.dirty = false;
    await this.ctx.redis.set(this.ctx.keys.battle(h.matchId), JSON.stringify(h.snapshot()), 'EX', SNAPSHOT_TTL_S);
  }

  /** BATTLE_END dan keyin: natija, reyting, anti-cheat, statistika → DB; BATTLE_RESULT yuboriladi. */
  private async finalize(h: BattleHost): Promise<void> {
    if (this.finalizing.has(h.matchId)) return;
    this.finalizing.add(h.matchId);
    const { ctx } = this;
    try {
      await this.saveSnapshot(h);
      const outcome = await ctx.results.persist(h);
      for (const s of h.humans()) {
        const o = outcome.get(s.userId!);
        this.send(s.userId!, {
          type: 'BATTLE_RESULT',
          matchId: h.matchId,
          result: h.state!.result!,
          ...(o?.rating ? { rating: o.rating } : {}),
          ...(o?.underReview ? { underReview: true } : {}),
        });
      }
      const m = ctx.redis.multi().del(ctx.keys.battle(h.matchId)).del(ctx.keys.battleOwner(h.matchId)).srem(ctx.keys.activeBattles(), h.matchId);
      for (const s of h.humans()) m.del(ctx.keys.userBattle(s.userId!));
      await m.exec();
      const result = h.state!.result!;
      ctx.metrics.battlesEnded.inc({ arena: h.spec.arena, reason: result.reason });
      ctx.metrics.battleDuration.observe({ arena: h.spec.arena }, result.durationMs / 1000);
      ctx.log.info(
        {
          evt: 'battle.end',
          matchId: h.matchId,
          arena: h.spec.arena,
          ageMode: h.spec.ageMode,
          reason: result.reason,
          winner: result.winnerId,
          durationMs: result.durationMs,
          players: result.players.map((p) => ({ id: p.playerId, alive: p.aliveWords, netWpm: p.netWpm, acc: p.accuracy, pingMs: h.medianPing(p.playerId) })),
          live: h.live,
        },
        'battle ended',
      );
    } catch (e) {
      ctx.log.error({ err: e, matchId: h.matchId }, 'battle finalize failed');
    } finally {
      this.hosts.delete(h.matchId);
      this.lastSnap.delete(h.matchId);
      const off = this.unsub.get(h.matchId);
      this.unsub.delete(h.matchId);
      await off?.();
      this.finalizing.delete(h.matchId);
    }
  }
}
