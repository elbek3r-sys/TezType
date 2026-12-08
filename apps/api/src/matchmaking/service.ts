/**
 * Ommaviy Arena navbati: `@teztype/matchmaking` sof funksiyalari Redis HASH ustida.
 *
 * - Har bir instans QUEUE_JOIN ni qabul qiladi va yozuvni `mm:queue` ga qo‘shadi (HSETNX).
 * - Faqat bitta instans (lider, `mm:leader` qulfi) navbatni har `MATCHMAKING_TICK_MS` da aylantiradi:
 *   `tickQueue()` → juftliklar (ikkalasi ham navbatda bo‘lsa, Lua bilan atomik olib tashlanadi) va
 *   35 s da bot takliflari.
 * - Hovuzlar (`public|kids`, `public|teen`, `public|pro`, maktab) `poolKey` bilan ajratilgan, yosh izolyatsiyasi
 *   va bolalar uchun ota-ona roziligi `resolvePool` da.
 */
import { BOT_LEVELS, allowedBotLevels, createBotPlayer, type BotLevel } from '@teztype/bot-ai';
import { enqueue, leagueOf, mbOf, recommendBotLevel, tickQueue, type QueueEntry, type QueueState } from '@teztype/matchmaking';
import type { ErrorCode } from '@teztype/protocol';
import type { AppContext } from '../context.js';
import { battleWordsFor, getSkillRecord, getUser, isRestricted, isUnderReview, seasonOf, type UserRow } from '../domain/repo.js';
import type { BattleSide } from '../battle/host.js';

const LEADER_TTL_MS = 3000;

/** Ikkala o‘yinchi ham navbatda bo‘lsa — ikkalasini olib tashlaydi (1), aks holda hech narsa (0). */
const TAKE_PAIR_LUA = `
if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 1 and redis.call('HEXISTS', KEYS[1], ARGV[2]) == 1 then
  redis.call('HDEL', KEYS[1], ARGV[1], ARGV[2])
  return 1
end
return 0`;
/** Yozuv hali navbatda bo‘lsa yangilaydi. */
const SET_IF_EXISTS_LUA = `
if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 1 then
  redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
  return 1
end
return 0`;

export class GateError extends Error {
  constructor(readonly code: ErrorCode, message: string) {
    super(message);
  }
}

export class MatchmakingService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;

  constructor(private readonly ctx: AppContext) {}

  start(): void {
    this.timer = setInterval(() => void this.tick(), this.ctx.cfg.matchmakingTickMs);
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const k = this.ctx.keys.mmLeader();
    if ((await this.ctx.redis.get(k)) === this.ctx.cfg.instanceId) await this.ctx.redis.del(k);
  }

  /** O‘yin boshlashdan oldingi umumiy tekshiruvlar (cheklov, kunlik limit, faol jang). */
  async assertCanPlay(user: UserRow): Promise<void> {
    const now = this.ctx.clock.now();
    if (user.status !== 'active') throw new GateError('unauthorized', 'Hisob faol emas (ota-ona tasdigʻi kutilmoqda).');
    if (await this.ctx.battles.activeMatchOf(user.id)) throw new GateError('already_in_battle', 'Siz allaqachon jangdasiz.');
    if (user.daily_limit_minutes !== null) {
      const day = new Date(now).toISOString().slice(0, 10);
      const played = Number((await this.ctx.redis.get(this.ctx.keys.play(user.id, day))) ?? 0);
      if (played >= user.daily_limit_minutes * 60) throw new GateError('daily_limit_reached', 'Bugungi oʻyin vaqti tugadi (ota-ona limiti).');
    }
  }

  /**
   * Ommaviy arenaga kirish huquqi (navbatga qo‘shilishda VA juftlik tuzilayotganda qayta).
   * Navbatda kutgan vaqt ichida ota-ona ruxsatni qaytarib olishi, moderator cheklashi yoki
   * anti-cheat belgisi qo‘yilishi mumkin.
   */
  publicArenaBlock(user: UserRow): ErrorCode | null {
    if (user.status !== 'active') return 'unauthorized';
    if (!this.ctx.flags.get('arena_public')) return 'arena_closed';
    if (isRestricted(user, this.ctx.clock.now())) return 'account_restricted';
    if (user.age_group === 'kids' && (!user.public_arena_allowed || !this.ctx.flags.get('arena_public_kids'))) return 'kids_public_locked';
    return null;
  }

  /** QUEUE_JOIN. Bolalar roziliksiz va belgilangan hisoblar odamlar hovuziga kira olmaydi. */
  async join(userId: string): Promise<{ status: 'queued'; poolKey: string } | { status: 'bot_offer'; level: number; reason: string }> {
    const { ctx } = this;
    const user = await getUser(ctx.db, userId);
    if (!user) throw new GateError('unauthorized', 'Foydalanuvchi topilmadi.');
    await this.assertCanPlay(user);
    // FX-11: ommaviy arena flag bilan yopilishi mumkin (rollback / hodisa).
    if (!ctx.flags.get('arena_public')) throw new GateError('arena_closed', 'Ommaviy Arena vaqtincha yopiq. Bot Arena yoki Tanishlar Arenasida oʻynang.');
    if (isRestricted(user, ctx.clock.now())) throw new GateError('account_restricted', 'Hisobingiz vaqtincha cheklangan (shikoyatlar koʻrib chiqilmoqda).');
    if (user.age_group === 'kids' && (!user.public_arena_allowed || !ctx.flags.get('arena_public_kids'))) {
      ctx.metrics.kidsGate.inc({ code: 'kids_public_locked' });
      ctx.log.info({ evt: 'kids.public_denied', userId, via: 'ws' }, 'kids public arena denied');
      throw new GateError('kids_public_locked', 'Ommaviy Arena 6–12 yosh uchun faqat ota-ona ruxsati bilan ochiladi. Bot Arena yoki Tanishlar Arenasida oʻynang.');
    }
    const record = await getSkillRecord(ctx.db, userId, seasonOf(ctx.clock.now()));
    const r = enqueue(
      { entries: [] },
      { record, profile: { ageGroup: user.age_group, parentalConsent: user.public_arena_allowed, flagged: user.flagged || isUnderReview(user, ctx.clock.now()) }, scope: { kind: 'public' }, nowMs: ctx.clock.now() },
    );
    if (r.status === 'bot_only') {
      ctx.metrics.botFallback.inc({ reason: r.offer.reason });
      ctx.log.info({ evt: 'mm.bot_only', userId, reason: r.offer.reason }, 'queue: bot only');
      return { status: 'bot_offer', level: r.offer.level, reason: r.offer.reason };
    }
    if (r.status !== 'queued') throw new GateError('internal', 'Navbat xatosi.');
    const entry = r.state.entries[0]!;
    const added = await ctx.redis.hsetnx(ctx.keys.mmQueue(), userId, JSON.stringify(entry));
    if (!added) throw new GateError('already_queued', 'Siz allaqachon navbatdasiz.');
    return { status: 'queued', poolKey: r.poolKey };
  }

  async leave(userId: string): Promise<boolean> {
    return (await this.ctx.redis.hdel(this.ctx.keys.mmQueue(), userId)) > 0;
  }

  async queueSize(): Promise<number> {
    return this.ctx.redis.hlen(this.ctx.keys.mmQueue());
  }

  /** Lider instansda navbatni bir marta aylantiradi. Testlarda to‘g‘ridan-to‘g‘ri chaqiriladi. */
  async tick(): Promise<{ matches: number; botOffers: number } | null> {
    if (this.busy) return null;
    this.busy = true;
    const { ctx } = this;
    try {
      const k = ctx.keys.mmLeader();
      const got = await ctx.redis.set(k, ctx.cfg.instanceId, 'PX', LEADER_TTL_MS, 'NX');
      if (got !== 'OK') {
        if ((await ctx.redis.get(k)) !== ctx.cfg.instanceId) return null;
        await ctx.redis.pexpire(k, LEADER_TTL_MS);
      }
      const raw = await ctx.redis.hgetall(ctx.keys.mmQueue());
      const state: QueueState = { entries: Object.values(raw).map((v) => JSON.parse(v) as QueueEntry) };
      const sizes: Record<string, number> = { kids: 0, teen: 0, pro: 0, school: 0 };
      for (const e of state.entries) sizes[poolKind(e.poolKey)] = (sizes[poolKind(e.poolKey)] ?? 0) + 1;
      for (const [pool, n] of Object.entries(sizes)) ctx.metrics.queueSize.set({ pool }, n);
      if (state.entries.length === 0) return { matches: 0, botOffers: 0 };
      const now = ctx.clock.now();
      const r = tickQueue(state, now);

      let made = 0;
      for (const m of r.matches) {
        const taken = (await ctx.redis.eval(TAKE_PAIR_LUA, 1, ctx.keys.mmQueue(), m.players[0], m.players[1])) as number;
        if (taken !== 1) continue;
        try {
          const ea = state.entries.find((e) => e.playerId === m.players[0])!;
          const eb = state.entries.find((e) => e.playerId === m.players[1])!;
          // Qayta tekshiruv: navbatda kutganda holat o‘zgargan bo‘lishi mumkin.
          const [ua, ub] = await Promise.all([getUser(ctx.db, ea.playerId), getUser(ctx.db, eb.playerId)]);
          const blockA = ua ? this.publicArenaBlock(ua) : 'unauthorized';
          const blockB = ub ? this.publicArenaBlock(ub) : 'unauthorized';
          if (blockA || blockB) {
            for (const [e, block] of [[ea, blockA], [eb, blockB]] as const) {
              if (block) {
                ctx.metrics.matchGate.inc({ reason: block });
                if (block === 'kids_public_locked') ctx.metrics.kidsGate.inc({ code: 'kids_public_locked_at_match' });
                ctx.log.info({ evt: 'mm.gate_rejected', userId: e.playerId, reason: block }, 'player no longer eligible at match time');
                await ctx.bus.toUser(e.playerId, { type: 'QUEUE_STATUS', status: 'left' });
                await ctx.bus.toUser(e.playerId, { type: 'ERROR', code: block, message: 'Ommaviy Arena hozir siz uchun yopiq.' });
              } else {
                await ctx.redis.hsetnx(ctx.keys.mmQueue(), e.playerId, JSON.stringify(e)); // navbatga qaytadi (kutish vaqti saqlanadi)
              }
            }
            continue;
          }
          const sides = await Promise.all([this.humanSide(ea.playerId, ea), this.humanSide(eb.playerId, eb)]);
          await ctx.battles.createMatch({ arena: 'public', sides: sides as [BattleSide, BattleSide], rated: ctx.flags.get('rated'), poolKey: m.poolKey });
          made++;
          const pool = poolKind(m.poolKey);
          ctx.metrics.matchesMade.inc({ pool });
          for (const w of m.waitedMs) ctx.metrics.queueWait.observe({ pool, outcome: 'match' }, w / 1000);
          ctx.log.info({ evt: 'mm.match', poolKey: m.poolKey, players: m.players, mb: m.mb.map((x) => Math.round(x)), expected: Math.round(m.expected * 1000) / 1000, window: m.window, waitedMs: m.waitedMs }, 'match made');
        } catch (e) {
          ctx.log.error({ err: e, players: m.players }, 'match creation failed');
        }
      }
      for (const o of r.botOffers) {
        const e = r.state.entries.find((x) => x.playerId === o.playerId);
        if (!e) continue;
        const ok = (await ctx.redis.eval(SET_IF_EXISTS_LUA, 1, ctx.keys.mmQueue(), e.playerId, JSON.stringify(e))) as number;
        if (ok) {
          ctx.metrics.botFallback.inc({ reason: o.reason });
          ctx.metrics.queueWait.observe({ pool: poolKind(e.poolKey), outcome: 'bot_offer' }, o.waitedMs / 1000);
          ctx.log.info({ evt: 'mm.bot_offer', userId: o.playerId, poolKey: e.poolKey, reason: o.reason, level: o.level, waitedMs: o.waitedMs }, 'bot offered');
          await ctx.bus.toUser(o.playerId, { type: 'BOT_OFFER', level: o.level, reason: o.reason, waitedMs: o.waitedMs });
        }
      }
      return { matches: made, botOffers: r.botOffers.length };
    } catch (e) {
      ctx.log.error({ err: e }, 'matchmaking tick failed');
      return null;
    } finally {
      this.busy = false;
    }
  }

  async humanSide(userId: string, entry?: QueueEntry): Promise<BattleSide> {
    const user = await getUser(this.ctx.db, userId);
    if (!user) throw new Error(`user ${userId} not found`);
    const words = await battleWordsFor(this.ctx.db, user);
    const rec = entry?.record;
    return {
      playerId: user.id,
      userId: user.id,
      botLevel: null,
      nickname: user.nickname,
      ageGroup: user.age_group,
      words,
      ...(rec ? { league: leagueOf(mbOf(rec), rec.league).name } : {}),
    };
  }

  /** Bot Arena (yoki navbatdagi bot taklifini qabul qilish). Bolalarga faqat 1–3 daraja. */
  async startBotBattle(userId: string, level?: number): Promise<string> {
    const { ctx } = this;
    const user = await getUser(ctx.db, userId);
    if (!user) throw new GateError('unauthorized', 'Foydalanuvchi topilmadi.');
    await this.assertCanPlay(user);
    const allowed = allowedBotLevels(user.age_group);
    const record = await getSkillRecord(ctx.db, userId, seasonOf(ctx.clock.now()));
    const lvl = (level ?? recommendBotLevel(record, user.age_group)) as BotLevel;
    if (!allowed.includes(lvl)) throw new GateError('bot_level_not_allowed', `Bu yosh guruhi uchun ${allowed.join(', ')}-daraja botlar mavjud.`);
    await this.leave(userId);
    const human = await this.humanSide(userId);
    const botId = `bot_${lvl}`;
    const ageMode = user.age_group === 'kids' ? 'kids' : 'standard';
    // So‘zlarni bot-ai o‘zi (seed + yosh bo‘yicha) tanlaydi; seed — jang id siga yaqin bo‘lishi shart emas.
    const words = createBotPlayer({ id: botId, level: lvl, seed: `${userId}:${ctx.clock.now()}`, age: ageMode }).words;
    const bot: BattleSide = { playerId: botId, userId: null, botLevel: lvl, nickname: `${BOT_LEVELS[lvl].name} bot`, ageGroup: user.age_group, words };
    const host = await ctx.battles.createMatch({ arena: 'bot', sides: [human, bot] });
    return host.matchId;
  }
}

/** Metrikalar uchun hovuz turi (yorliq kardinalligi past bo‘lsin: maktab id lari yozilmaydi). */
export function poolKind(poolKey: string): 'kids' | 'teen' | 'pro' | 'school' {
  if (poolKey.startsWith('school:')) return 'school';
  if (poolKey.endsWith('|kids')) return 'kids';
  if (poolKey.endsWith('|teen')) return 'teen';
  return 'pro';
}
