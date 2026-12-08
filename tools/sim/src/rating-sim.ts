/**
 * 2-simulyatsiya: Ommaviy Arena populyatsiyasi — HAQIQIY @teztype/matchmaking kodi (enqueue, tickQueue,
 * applyRatedMatch, applyBotMatch, leagueOf) ustida, jang natijasi esa 1-simulyatsiya (yadro + bot-ai)
 * jadvalidan moslashtirilgan model bilan.
 *
 * SINTETIK: haqiqiy o‘yin loglari yo‘q. Taxminlar (README da):
 *  - o‘yinchilarning haqiqiy WPM i: lognormal (mediana 38, σ=0.45), 12..140;
 *  - jangdan jangga shakl o‘zgarishi: WPM × lognormal(σ = BATTLE_SIGMA, standart 0.10);
 *  - g‘alaba ehtimoli va 5:0 ehtimoli tezlik nisbatidan (engine-table.json ga logistik moslash).
 *
 *   npm run rating -w @teztype/sim            # barcha variantlar
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import {
  applyBotMatch, applyRatedMatch, createMatchmakingConfig, enqueue, leagueOf, mbOf, newSkillRecord, tickQueue,
  type BattleOutcome, type MatchmakingConfig, type QueueEntry, type QueueState, type SkillRecord,
} from '@teztype/matchmaking';

// ───────────────────────── tasodif (seedli) ─────────────────────────
let seed = 20261207;
function rnd(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function gauss(): number {
  return Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
}

// ───────────────────────── natija modeli (1-simulyatsiyadan) ─────────────────────────
interface Pair { a: number; b: number; wpmRatio: number; n: number; winA: number; draws: number; poor: number }
const WPM = [0, 15, 25, 40, 60, 85, 110];
const table = JSON.parse(readFileSync('out/engine-table.json', 'utf8')) as { pairs: Pair[] };

/** Logistik egri: p = 1 / (1 + exp(−k (x − c))). Kvadrat xato bo‘yicha grid qidiruv. */
function fit(points: { x: number; y: number; w: number }[], ks: number[], cs: number[]): { k: number; c: number } {
  let best = { k: 1, c: 0, e: Infinity };
  for (const k of ks) for (const c of cs) {
    let e = 0;
    for (const p of points) e += p.w * (1 / (1 + Math.exp(-k * (p.x - c))) - p.y) ** 2;
    if (e < best.e) best = { k, c, e };
  }
  return best;
}
const range = (a: number, b: number, s: number) => Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => a + i * s);
// G‘alaba: x = ln(WPM_A / WPM_B); simmetrik (c = 0).
const winPts = table.pairs.flatMap((p) => {
  const x = Math.log(WPM[p.a]! / WPM[p.b]!);
  const y = (p.winA + 0.5 * p.draws) / p.n;
  return [{ x, y, w: p.n }, { x: -x, y: 1 - y, w: p.n }];
});
const WIN = fit(winPts, range(1, 40, 0.25), [0]);
// 5:0: x = |ln nisbat| (kuchsizroq nuqtai nazaridan).
const poorPts = table.pairs.filter((p) => p.a !== p.b).map((p) => ({ x: Math.abs(Math.log(WPM[p.a]! / WPM[p.b]!)), y: p.poor / p.n, w: p.n }));
const POOR = fit(poorPts, range(1, 20, 0.25), range(0.5, 3, 0.01));

function battle(perfA: number, perfB: number) {
  const x = Math.log(perfA / perfB);
  const pA = 1 / (1 + Math.exp(-WIN.k * x));
  const aWins = rnd() < pA;
  const pPoor = 1 / (1 + Math.exp(-POOR.k * (Math.abs(x) - POOR.c)));
  const poor = rnd() < pPoor;
  const winnerAlive = poor ? 5 : 1 + Math.min(3, Math.floor(Math.abs(x) * 6 + rnd() * 2));
  return { aWins, poor, winnerAlive };
}

// ───────────────────────── populyatsiya ─────────────────────────
interface Player { id: string; wpm: number; rec: SkillRecord; rated: number; bot: number; wins: number; jumper?: boolean }
const BATTLE_SIGMA = Number(process.env.BATTLE_SIGMA ?? 0.1);

function makePlayers(n: number, cfg: MatchmakingConfig): Player[] {
  return Array.from({ length: n }, (_, i) => {
    const wpm = Math.min(140, Math.max(12, 38 * Math.exp(0.45 * gauss())));
    return { id: `p${i}`, wpm, rec: newSkillRecord(`p${i}`, cfg), rated: 0, bot: 0, wins: 0 };
  });
}

interface RunStats {
  variant: string;
  population: number;
  onlineShare: number;
  rounds: number;
  ratedBattles: number;
  botBattles: number;
  botShare: number;
  poorShare: number;
  upsetShare: number;
  meanAbsExpectedGap: number;
  meanWaitMatchedS: number;
  p90WaitMatchedS: number;
  recalibrationsPer1000: number;
  cappedPer1000: number;
  spearmanByRound: Record<string, number>;
  /** Haqiqiy WPM tartibidan o‘rtacha chetlanish (persentil punkt) — ≥10 reytingli jang o‘ynaganlar. */
  meanRankErrorPct: number;
  /** «Tez o‘sganlar» (JUMP_ROUND da WPM ×1.6, 10%): sakrashdan keyin persentil xatosi (raund → pp). */
  jumpRankErrorPct: Record<string, number>;
  /** Sakrashdan keyin tez o‘sganlar ishtirok etgan 5:0 janglar ulushi (ularning janglari ichida). */
  jumpPoorShare: number;
  leagues: Record<string, Record<string, number>>;
  mbPercentiles: Record<string, number>;
}

const LEAGUE_SETS: Record<string, MatchmakingConfig['leagues']> = {
  'joriy (800/950/1100/1250/1450)': createMatchmakingConfig().leagues,
  'v0.6 (800/1000/1200/1400/1600)': [
    { id: 'yogoch', name: 'Yog‘och', min: -Infinity }, { id: 'bronza', name: 'Bronza', min: 800 }, { id: 'kumush', name: 'Kumush', min: 1000 },
    { id: 'oltin', name: 'Oltin', min: 1200 }, { id: 'platina', name: 'Platina', min: 1400 }, { id: 'afsona', name: 'Afsona', min: 1600 },
  ],
};

function spearman(xs: number[], ys: number[]): number {
  const rank = (v: number[]) => {
    const idx = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
    const r = new Array<number>(v.length);
    idx.forEach(([, i], k) => (r[i] = k));
    return r;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const n = xs.length;
  let d2 = 0;
  for (let i = 0; i < n; i++) d2 += (rx[i]! - ry[i]!) ** 2;
  return 1 - (6 * d2) / (n * (n * n - 1));
}

function run(variant: string, cfg: MatchmakingConfig, population: number, onlineShare: number, rounds: number, seedBase = 20261207): RunStats {
  seed = seedBase; // har variant bir xil o‘yinchilar va bir xil tasodif bilan
  const players = makePlayers(population, cfg);
  const byId = new Map(players.map((p) => [p.id, p]));
  let rated = 0, bots = 0, poor = 0, upsets = 0, recal = 0, capped = 0, gapSum = 0;
  const waits: number[] = [];
  const spearmanByRound: Record<string, number> = {};
  const jumpRankErrorPct: Record<string, number> = {};
  let jumpBattles = 0, jumpPoor = 0;
  let now = 1_000_000;
  const JUMP_ROUND = 20;
  const pctErr = (group: Player[]) => {
    const act = players.filter((p) => p.rated >= 3);
    const sortedW = act.map((p) => p.wpm).sort((a, b) => a - b);
    const sortedM = act.map((p) => mbOf(p.rec, cfg)).sort((a, b) => a - b);
    const pr = (arr: number[], v: number) => arr.findIndex((x) => x >= v) / Math.max(1, arr.length - 1);
    const g = group.filter((p) => p.rated >= 3);
    return g.length ? round3((100 * g.reduce((s, p) => s + Math.abs(pr(sortedW, p.wpm) - pr(sortedM, mbOf(p.rec, cfg))), 0)) / g.length) : NaN;
  };

  for (let round = 1; round <= rounds; round++) {
    if (round === JUMP_ROUND + 1) {
      for (const p of players) if (rnd() < 0.1) { p.wpm *= 1.6; p.jumper = true; }
    }
    const online = players.filter(() => rnd() < onlineShare);
    let state: QueueState = { entries: [] };
    const arrivals = online.map((p) => ({ p, at: now + Math.floor(rnd() * 10_000) })).sort((a, b) => a.at - b.at);
    let ai = 0;
    const done = new Set<string>();
    for (let t = now; t <= now + 50_000; t += 1000) {
      while (ai < arrivals.length && arrivals[ai]!.at <= t) {
        const { p, at } = arrivals[ai++]!;
        const r = enqueue(state, { record: p.rec, profile: { ageGroup: 'pro' }, nowMs: at }, cfg);
        if (r.status === 'queued') state = r.state;
        else if (r.status === 'bot_only') { botBattle(p); done.add(p.id); }
      }
      const tq = tickQueue(state, t, cfg);
      state = tq.state;
      for (const m of tq.matches) {
        const a = byId.get(m.players[0])!;
        const b = byId.get(m.players[1])!;
        waits.push(m.waitedMs[0] / 1000, m.waitedMs[1] / 1000);
        gapSum += Math.abs(m.expected - 0.5);
        const perfA = a.wpm * Math.exp(BATTLE_SIGMA * gauss());
        const perfB = b.wpm * Math.exp(BATTLE_SIGMA * gauss());
        const r = battle(perfA, perfB);
        const w = r.aWins ? a : b;
        const l = r.aWins ? b : a;
        if (w.wpm < l.wpm) upsets++;
        const outcome: BattleOutcome = {
          winnerId: w.id,
          reason: 'all_words_lost',
          players: [
            { playerId: w.id, aliveWords: r.winnerAlive, netWpm: (r.aWins ? perfA : perfB) * 0.92, grossWpm: r.aWins ? perfA : perfB, accuracy: 93 + rnd() * 5 },
            { playerId: l.id, aliveWords: 0, netWpm: (r.aWins ? perfB : perfA) * 0.9, grossWpm: r.aWins ? perfB : perfA, accuracy: 90 + rnd() * 7 },
          ],
        };
        const res = applyRatedMatch(w.rec, l.rec, outcome, {}, cfg);
        w.rec = res.a;
        l.rec = res.b;
        w.rated++; l.rated++; w.wins++;
        rated++;
        if (res.report.poor) poor++;
        if (round > JUMP_ROUND && (a.jumper || b.jumper)) {
          jumpBattles++;
          if (res.report.poor) jumpPoor++;
        }
        for (const p of res.report.players) {
          if (p.recalibrationTriggered) recal++;
          if (p.capped) capped++;
        }
        done.add(a.id); done.add(b.id);
      }
      for (const o of tq.botOffers) {
        // Bot taklifi qabul qilinadi (navbatdan chiqadi).
        state = { entries: state.entries.filter((e: QueueEntry) => e.playerId !== o.playerId) };
        botBattle(byId.get(o.playerId)!);
        done.add(o.playerId);
      }
      if (ai >= arrivals.length && state.entries.length === 0) break;
    }
    now += 120_000;
    if ([JUMP_ROUND + 1, JUMP_ROUND + 3, JUMP_ROUND + 5, JUMP_ROUND + 10, JUMP_ROUND + 20, rounds].includes(round)) {
      jumpRankErrorPct[`r${round}`] = pctErr(players.filter((p) => p.jumper));
    }
    if ([5, 10, 20, 40, rounds].includes(round)) {
      const act = players.filter((p) => p.rated >= 3);
      spearmanByRound[`r${round}`] = act.length > 10 ? round3(spearman(act.map((p) => p.wpm), act.map((p) => mbOf(p.rec, cfg)))) : NaN;
    }
  }

  function botBattle(p: Player) {
    const lvl = 3;
    p.rec = applyBotMatch(p.rec, lvl, { netWpm: p.wpm * 0.9, accuracy: 94 }, p.wpm > 40 ? 1 : 0, cfg);
    p.bot++;
    bots++;
  }

  const act = players.filter((p) => p.rated >= 10);
  const rankOf = (vals: number[]) => {
    const s = [...vals].sort((a, b) => a - b);
    return vals.map((v) => s.indexOf(v) / (vals.length - 1));
  };
  const rt = rankOf(act.map((p) => p.wpm));
  const rm = rankOf(act.map((p) => mbOf(p.rec, cfg)));
  const meanRankErrorPct = act.length ? round3((100 * rt.reduce((s, x, i) => s + Math.abs(x - rm[i]!), 0)) / act.length) : NaN;

  const leagues: RunStats['leagues'] = {};
  const mbs = players.filter((p) => p.rated >= 10).map((p) => mbOf(p.rec, cfg)).sort((a, b) => a - b);
  for (const [name, ls] of Object.entries(LEAGUE_SETS)) {
    const c = { ...cfg, leagues: ls };
    const dist: Record<string, number> = {};
    for (const m of mbs) {
      const l = leagueOf(m, undefined, c).name;
      dist[l] = (dist[l] ?? 0) + 1;
    }
    for (const k of Object.keys(dist)) dist[k] = round3((100 * dist[k]!) / mbs.length);
    leagues[name] = dist;
  }
  const pct = (q: number) => Math.round(mbs[Math.min(mbs.length - 1, Math.floor(q * mbs.length))] ?? NaN);
  waits.sort((a, b) => a - b);
  return {
    variant, population, onlineShare, rounds,
    ratedBattles: rated, botBattles: bots, botShare: round3(bots / Math.max(1, bots + 2 * rated)),
    poorShare: round3(poor / Math.max(1, rated)), upsetShare: round3(upsets / Math.max(1, rated)),
    meanAbsExpectedGap: round3(gapSum / Math.max(1, rated)),
    meanWaitMatchedS: round3(waits.reduce((s, x) => s + x, 0) / Math.max(1, waits.length)),
    p90WaitMatchedS: waits[Math.floor(0.9 * waits.length)] ?? NaN,
    recalibrationsPer1000: round3((1000 * recal) / Math.max(1, 2 * rated)),
    cappedPer1000: round3((1000 * capped) / Math.max(1, 2 * rated)),
    spearmanByRound, meanRankErrorPct, leagues, jumpRankErrorPct, jumpPoorShare: round3(jumpPoor / Math.max(1, jumpBattles)),
    mbPercentiles: { p10: pct(0.1), p50: pct(0.5), p90: pct(0.9), p99: pct(0.99) },
  };
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

const OLD_LEAGUES = [
  { id: 'yogoch', name: 'Yog‘och', min: -Infinity }, { id: 'bronza', name: 'Bronza', min: 800 }, { id: 'kumush', name: 'Kumush', min: 950 },
  { id: 'oltin', name: 'Oltin', min: 1100 }, { id: 'platina', name: 'Platina', min: 1250 }, { id: 'afsona', name: 'Afsona', min: 1450 },
] as MatchmakingConfig['leagues'];
const VARIANTS: Record<string, MatchmakingConfig> = {
  'A v0.1 paket (RD+40, RD≥250, +8)': createMatchmakingConfig({
    quality: { poorRdBoost: 40, poorRdBoostFactor: 1, fastAdaptRdFactor: 1, fastAdaptMinRd: 120, recalibrationRd: 250, lowQualityWinMaxMbGain: 8, lowQualityWinMaxMbGainRatio: null },
    leagues: OLD_LEAGUES,
  }),
  'B v0.6 hujjati (RD×1.15, RD=350, 25%)': createMatchmakingConfig({ quality: { lowQualityWinMaxMbGain: Infinity } }),
  'C v1.0 standarti (B + mutlaq +8 chegara)': createMatchmakingConfig(),
};

/** Yangi hisob (RD 350) texnik g‘alabasida MB o‘sishi — kelishilgan uzilish bilan tez ko‘tarilish xavfi. */
const techWin: Record<string, number> = {};
for (const [name, cfg] of Object.entries(VARIANTS)) {
  const a = newSkillRecord('a', cfg);
  const b = newSkillRecord('b', cfg);
  const r = applyRatedMatch(a, b, {
    winnerId: 'a', reason: 'disconnect',
    players: [
      { playerId: 'a', aliveWords: 5, netWpm: 40, grossWpm: 42, accuracy: 95 },
      { playerId: 'b', aliveWords: 5, netWpm: 0, grossWpm: 0, accuracy: 0 },
    ],
  }, {}, cfg);
  techWin[name] = round3(r.report.players[0].mbAfter - r.report.players[0].mbBefore);
}
process.stderr.write(`Yangi hisob texnik g‘alabasi, MB o‘sishi: ${JSON.stringify(techWin)}\n`);

const SCENARIOS = [
  { name: 'katta hovuz', population: 600, onlineShare: 0.3, rounds: 60 },
  { name: 'kichik hovuz (tun/yangi start)', population: 120, onlineShare: 0.15, rounds: 60 },
];

const SEEDS = Number(process.env.SEEDS ?? 8);
const results: RunStats[] = [];
const summary: Record<string, Record<string, number>> = {};
const t0 = Date.now();
const mean = (xs: number[]) => round3(xs.filter((x) => Number.isFinite(x)).reduce((a, b) => a + b, 0) / Math.max(1, xs.filter((x) => Number.isFinite(x)).length));
for (const sc of SCENARIOS) {
  for (const [name, cfg] of Object.entries(VARIANTS)) {
    const runs: RunStats[] = [];
    for (let k = 0; k < SEEDS; k++) runs.push(run(`${name} — ${sc.name}`, cfg, sc.population, sc.onlineShare, sc.rounds, 20261207 + k * 7919));
    results.push(...runs);
    const key = `${name} — ${sc.name}`;
    summary[key] = {
      spearmanR10: mean(runs.map((r) => r.spearmanByRound.r10!)),
      spearmanR60: mean(runs.map((r) => r.spearmanByRound[`r${sc.rounds}`]!)),
      rankErrorPct: mean(runs.map((r) => r.meanRankErrorPct)),
      jumpErrR25: mean(runs.map((r) => r.jumpRankErrorPct.r25!)),
      jumpErrR30: mean(runs.map((r) => r.jumpRankErrorPct.r30!)),
      jumpErrR40: mean(runs.map((r) => r.jumpRankErrorPct.r40!)),
      jumpErrR60: mean(runs.map((r) => r.jumpRankErrorPct[`r${sc.rounds}`]!)),
      poorPct: mean(runs.map((r) => 100 * r.poorShare)),
      jumpPoorPct: mean(runs.map((r) => 100 * r.jumpPoorShare)),
      upsetPct: mean(runs.map((r) => 100 * r.upsetShare)),
      botPct: mean(runs.map((r) => 100 * r.botShare)),
      waitS: mean(runs.map((r) => r.meanWaitMatchedS)),
      p90WaitS: mean(runs.map((r) => r.p90WaitMatchedS)),
      recalPer1000: mean(runs.map((r) => r.recalibrationsPer1000)),
      cappedPer1000: mean(runs.map((r) => r.cappedPer1000)),
      afsonaPctV06: mean(runs.map((r) => r.leagues['v0.6 (800/1000/1200/1400/1600)']!['Afsona'] ?? 0)),
      yogochPct: mean(runs.map((r) => r.leagues['v0.6 (800/1000/1200/1400/1600)']!['Yog‘och'] ?? 0)),
      afsonaPctCurrent: mean(runs.map((r) => r.leagues['joriy (800/950/1100/1250/1450)']!['Afsona'] ?? 0)),
    };
    process.stderr.write(`${key}: ${JSON.stringify(summary[key])}\n`);
  }
}
mkdirSync('out', { recursive: true });
writeFileSync('out/rating-sim.json', JSON.stringify({ generatedAt: new Date().toISOString(), synthetic: true, seeds: SEEDS, newAccountTechWinMbGain: techWin, battleSigma: BATTLE_SIGMA, outcomeModel: { win: WIN, poor: POOR }, summary, results }, null, 2));
process.stderr.write(`✓ out/rating-sim.json (${((Date.now() - t0) / 1000).toFixed(1)} s); g‘alaba k=${WIN.k}, 5:0 k=${POOR.k} c=${POOR.c}\n`);
