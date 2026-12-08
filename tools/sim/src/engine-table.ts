/**
 * 1-simulyatsiya: yadro (@teztype/core) + bot-ai darajalari bilan bot-vs-bot janglari.
 * Natija — «tezlik nisbati → g‘alaba ehtimoli, tirik so‘z farqi (5:0 ulushi), davomiylik» jadvali.
 * Bu SINTETIK log: haqiqiy o‘yinchilar emas, bot-ai modeli (har so‘z ±15% tezlik, xato ehtimoli) asosida.
 *
 *   npm run engine -w @teztype/sim -- [janglar_soni=40]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { BOT_LEVELS, createBotPlayer, runBattle, type BotLevel } from '@teztype/bot-ai';

const N = Number(process.argv[2] ?? 40);
const LEVELS: BotLevel[] = [1, 2, 3, 4, 5, 6];

export interface PairStats {
  a: BotLevel;
  b: BotLevel;
  wpmRatio: number;
  n: number;
  winA: number;
  draws: number;
  poor: number;
  meanMargin: number;
  meanDurationS: number;
  reasons: Record<string, number>;
  /** Tirik so‘z farqi (A − B) taqsimoti: kalit −5..5. */
  marginHist: Record<string, number>;
}

const out: PairStats[] = [];
const t0 = Date.now();
for (const a of LEVELS) {
  for (const b of LEVELS) {
    if (b < a) continue;
    const s: PairStats = { a, b, wpmRatio: BOT_LEVELS[a].wpm / BOT_LEVELS[b].wpm, n: 0, winA: 0, draws: 0, poor: 0, meanMargin: 0, meanDurationS: 0, reasons: {}, marginHist: {} };
    for (let i = 0; i < N; i++) {
      const pa = createBotPlayer({ id: 'A', level: a, seed: `sim:${a}:${b}:${i}:A`, age: 'pro' });
      const pb = createBotPlayer({ id: 'B', level: b, seed: `sim:${a}:${b}:${i}:B`, age: 'pro' });
      const r = runBattle({
        params: { matchId: `sim_${a}_${b}_${i}`, arena: 'public', ageMode: 'standard', players: [{ id: 'A', words: pa.words }, { id: 'B', words: pb.words }], nowMs: 0, validate: false },
        agents: [pa, pb],
      });
      const res = r.state.result!;
      s.n++;
      if (res.winnerId === 'A') s.winA++;
      else if (res.winnerId === null) s.draws++;
      const signed = res.players[0].aliveWords - res.players[1].aliveWords;
      s.marginHist[String(signed)] = (s.marginHist[String(signed)] ?? 0) + 1;
      const margin = Math.abs(signed);
      if (margin >= 5) s.poor++;
      s.meanMargin += margin;
      s.meanDurationS += res.durationMs / 1000;
      s.reasons[res.reason] = (s.reasons[res.reason] ?? 0) + 1;
    }
    s.meanMargin /= s.n;
    s.meanDurationS /= s.n;
    out.push(s);
    process.stderr.write(`L${a} vs L${b}: A g‘alaba ${(100 * s.winA / s.n).toFixed(0)}%, 5:0 ${(100 * s.poor / s.n).toFixed(0)}%, ~${s.meanDurationS.toFixed(0)} s\n`);
  }
}
mkdirSync('out', { recursive: true });
writeFileSync('out/engine-table.json', JSON.stringify({ generatedAt: new Date().toISOString(), battlesPerPair: N, synthetic: true, pairs: out }, null, 2));
process.stderr.write(`✓ out/engine-table.json (${out.length} juftlik × ${N} jang, ${((Date.now() - t0) / 1000).toFixed(1)} s)\n`);
