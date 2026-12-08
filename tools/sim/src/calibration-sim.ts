/**
 * 3-simulyatsiya: kalibratsiya QOIDALARI auditi (apps/web `calibration.ts` bu arxivda yo‘q —
 * shuning uchun kodning o‘zi emas, foydalanuvchi bergan parametrlar tekshiriladi):
 *   ±7% WPM, ±2 f.b. xato, ±0.05 birikma koeffitsienti, har yangilanish ≤ ±30%,
 *   minimum 60 so‘z va 5 jang.
 *
 * Model (SINTETIK, taxminlar hisobotda):
 *  - so‘z vaqti = harflar / (WPM·5/60) × lognormal(σ_word) × (birikmali so‘zda d);
 *  - jangdan jangga shakl: × lognormal(σ_battle = 0.08);
 *  - xato: har so‘zda Bernoulli(e);
 *  - bir jangda so‘zlar soni ≈ WPM × 0.75 (45 s faol yozish), kamida 8.
 * Baholovchi: barcha so‘zlar bo‘yicha WPM (umumiy harflar / umumiy vaqt), xato ulushi, birikma
 * koeffitsienti = birikmali so‘zlardagi harf vaqti / oddiy so‘zlardagi harf vaqti.
 *
 *   npm run calibration -w @teztype/sim
 */
import { mkdirSync, writeFileSync } from 'node:fs';

let seed = 7;
function rnd(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function gauss(): number {
  return Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
}

interface Typist { wpm: number; err: number; dig: number }
interface Estimate { wpm: number; err: number; dig: number; words: number; battles: number }

const TOL = { wpmRel: 0.07, errPp: 2, dig: 0.05 };
const SIGMA_BATTLE = 0.08;
const DIGRAPH_SHARE = 0.35; // so‘zlarning ~35% ida oʻ/gʻ/sh/ch/ng (lug‘atdan taxminiy)

function simulate(t: Typist, battles: number, sigmaWord: number): Estimate[] {
  let chars = 0, ms = 0, words = 0, errs = 0, digChars = 0, digMs = 0, plainChars = 0, plainMs = 0;
  const out: Estimate[] = [];
  for (let b = 1; b <= battles; b++) {
    const form = Math.exp(SIGMA_BATTLE * gauss());
    const n = Math.max(8, Math.round(t.wpm * 0.75));
    for (let i = 0; i < n; i++) {
      const len = 4 + Math.floor(rnd() * 5);
      const hasDig = rnd() < DIGRAPH_SHARE;
      const base = (len / ((t.wpm * form * 5) / 60_000)) * Math.exp(sigmaWord * gauss() - (sigmaWord * sigmaWord) / 2);
      const time = hasDig ? base * t.dig : base;
      chars += len; ms += time; words++;
      if (rnd() < t.err) errs++;
      if (hasDig) { digChars += len; digMs += time; } else { plainChars += len; plainMs += time; }
    }
    out.push({
      wpm: chars / 5 / (ms / 60_000),
      err: (100 * errs) / words,
      dig: digChars && plainChars ? digMs / digChars / (plainMs / plainChars) : 1,
      words,
      battles: b,
    });
  }
  return out;
}

function within(e: Estimate, t: Typist): { wpm: boolean; err: boolean; dig: boolean; all: boolean } {
  // Haqiqiy samarali WPM: birikmali so‘zlar sekinroq — haqiqiy qiymat ham shuni hisobga oladi.
  const effWpm = t.wpm / (1 - DIGRAPH_SHARE + DIGRAPH_SHARE * t.dig);
  const wpm = Math.abs(e.wpm / effWpm - 1) <= TOL.wpmRel;
  const err = Math.abs(e.err - 100 * t.err) <= TOL.errPp;
  const dig = Math.abs(e.dig - t.dig) <= TOL.dig;
  return { wpm, err, dig, all: wpm && err && dig };
}

function randomTypist(): Typist {
  return { wpm: Math.min(120, Math.max(10, 35 * Math.exp(0.45 * gauss()))), err: Math.min(0.3, Math.max(0.01, 0.08 * Math.exp(0.5 * gauss()))), dig: 1.1 + rnd() * 0.4 };
}

const N = Number(process.env.N ?? 4000);
const results: Record<string, unknown> = {};

// Q1/Q2: 5 jang (va undan ko‘p) dan keyin bardoshlik ichida bo‘lish ulushi.
for (const sigmaWord of [0.2, 0.3, 0.4]) {
  const byBattle: Record<string, { wpm: number; err: number; dig: number; all: number; meanWords: number }> = {};
  for (const B of [1, 3, 5, 8, 12, 20]) byBattle[B] = { wpm: 0, err: 0, dig: 0, all: 0, meanWords: 0 };
  const slow = { all5: 0, n: 0 };
  for (let i = 0; i < N; i++) {
    const t = randomTypist();
    const est = simulate(t, 20, sigmaWord);
    for (const B of [1, 3, 5, 8, 12, 20]) {
      const w = within(est[B - 1]!, t);
      const s = byBattle[B]!;
      s.wpm += +w.wpm; s.err += +w.err; s.dig += +w.dig; s.all += +w.all; s.meanWords += est[B - 1]!.words;
    }
    if (t.wpm < 20) { slow.n++; slow.all5 += +within(est[4]!, t).all; }
  }
  for (const s of Object.values(byBattle)) {
    s.wpm = r3(s.wpm / N); s.err = r3(s.err / N); s.dig = r3(s.dig / N); s.all = r3(s.all / N); s.meanWords = Math.round(s.meanWords / N);
  }
  results[`sigmaWord=${sigmaWord}`] = { byBattle, slowTypistsUnder20WpmAll5: r3(slow.all5 / Math.max(1, slow.n)) };
  process.stderr.write(`σ_so‘z=${sigmaWord}: 5 jangdan keyin bardoshlikda (WPM / xato / birikma / hammasi): ${byBattle[5]!.wpm} / ${byBattle[5]!.err} / ${byBattle[5]!.dig} / ${byBattle[5]!.all}; 12 jang: ${byBattle[12]!.all}\n`);
}

// Q2b: faqat «60 so‘z» chegarasi (sekin yozuvchi, kichik jang) — 60 so‘zdan keyin.
{
  let ok = 0, okErr = 0;
  for (let i = 0; i < N; i++) {
    const t = { ...randomTypist(), wpm: 15 };
    const est = simulate(t, 8, 0.3);
    const at60 = est.find((e) => e.words >= 60)!;
    const w = within(at60, t);
    ok += +w.wpm; okErr += +w.err;
  }
  results['words60_wpm15'] = { wpmWithin7pct: r3(ok / N), errWithin2pp: r3(okErr / N) };
  process.stderr.write(`60 so‘zdan keyin (15 WPM): WPM ±7% ichida ${r3(ok / N)}, xato ±2 f.b. ichida ${r3(okErr / N)}\n`);
}

// Q3: ±30% yangilanish cheklovi — o‘yinchi tez o‘sganda (WPM ×1.3 / ×1.6) kuzatish tezligi.
{
  const track: Record<string, number> = {};
  for (const jump of [1.3, 1.6, 2.0]) {
    let sumUpdates = 0;
    for (let i = 0; i < 2000; i++) {
      const t = randomTypist();
      let est = t.wpm; // eski kalibratsiya to‘g‘ri edi
      t.wpm *= jump;
      let k = 0;
      while (Math.abs(est / t.wpm - 1) > TOL.wpmRel && k < 50) {
        const obs = simulate(t, 1, 0.3)[0]!.wpm * (1 - DIGRAPH_SHARE + DIGRAPH_SHARE * t.dig); // bir jang kuzatuvi (birikmasiz ekvivalent)
        const target = 0.5 * est + 0.5 * obs; // EMA (α = 0.5)
        est = Math.min(est * 1.3, Math.max(est * 0.7, target)); // ±30% cheklov
        k++;
      }
      sumUpdates += k;
    }
    track[`x${jump}`] = r3(sumUpdates / 2000);
  }
  results['updatesToTrackJump_EMA0.5_cap30'] = track;
  process.stderr.write(`Tez o‘sishni ±7% gacha kuzatish (EMA 0.5, ±30% chek) — yangilanishlar soni: ${JSON.stringify(track)}\n`);
}

mkdirSync('out', { recursive: true });
writeFileSync('out/calibration-sim.json', JSON.stringify({ generatedAt: new Date().toISOString(), synthetic: true, N, tolerances: TOL, sigmaBattle: SIGMA_BATTLE, digraphShare: DIGRAPH_SHARE, results }, null, 2));
process.stderr.write('✓ out/calibration-sim.json\n');

function r3(x: number): number {
  return Math.round(x * 1000) / 1000;
}
