/**
 * Glicko-2 (M. Glickman, «Example of the Glicko-2 system», 2013).
 * Sof funksiyalar; tashqi ko‘rinishdagi shkala (μ≈1000, RD≈350) bilan ishlaydi,
 * ichki hisob 173.7178 koeffitsientli Glicko-2 shkalasida.
 */

import { DEFAULT_MATCHMAKING_CONFIG, type MatchmakingConfig } from './config.js';

export const GLICKO2_SCALE = 173.7178;

export interface Rating {
  /** Reyting μ (tashqi shkala). */
  rating: number;
  /** Noaniqlik RD (tashqi shkala). */
  rd: number;
  /** Volatillik σ. */
  volatility: number;
}

export interface GameResult {
  opponent: Pick<Rating, 'rating' | 'rd'>;
  /** 1 — g‘alaba, 0.5 — durang, 0 — mag‘lubiyat. */
  score: number;
}

type GlickoCfg = MatchmakingConfig['glicko'];

export function newRating(cfg: GlickoCfg = DEFAULT_MATCHMAKING_CONFIG.glicko): Rating {
  return { rating: cfg.initialRating, rd: cfg.initialRd, volatility: cfg.initialVolatility };
}

const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const E = (mu: number, muJ: number, phiJ: number) => 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));

/**
 * Bitta reyting davri uchun yangilash. `results` bo‘sh bo‘lsa — faqat RD
 * o‘sadi (o‘ynamagan davr).
 *
 * `clampRd: false` — Glickman maqolasidagi misolni aynan tekshirish uchun.
 */
export function updateRating(
  player: Rating,
  results: readonly GameResult[],
  cfg: GlickoCfg = DEFAULT_MATCHMAKING_CONFIG.glicko,
  opts: { clampRd?: boolean } = {},
): Rating {
  const clamp = opts.clampRd !== false;
  const mu = (player.rating - cfg.initialRating) / GLICKO2_SCALE;
  const phi = player.rd / GLICKO2_SCALE;
  const sigma = player.volatility;

  if (results.length === 0) {
    const phiStar = Math.sqrt(phi * phi + sigma * sigma);
    return { rating: player.rating, rd: finishRd(phiStar * GLICKO2_SCALE, cfg, clamp), volatility: sigma };
  }

  let vInv = 0;
  let deltaSum = 0;
  for (const r of results) {
    const muJ = (r.opponent.rating - cfg.initialRating) / GLICKO2_SCALE;
    const phiJ = r.opponent.rd / GLICKO2_SCALE;
    const gj = g(phiJ);
    const ej = E(mu, muJ, phiJ);
    vInv += gj * gj * ej * (1 - ej);
    deltaSum += gj * (r.score - ej);
  }
  const v = 1 / vInv;
  const delta = v * deltaSum;

  const newSigma = solveVolatility(delta, phi, v, sigma, cfg.tau, cfg.epsilon);
  const phiStar = Math.sqrt(phi * phi + newSigma * newSigma);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * deltaSum;

  return {
    rating: newMu * GLICKO2_SCALE + cfg.initialRating,
    rd: finishRd(newPhi * GLICKO2_SCALE, cfg, clamp),
    volatility: newSigma,
  };
}

function finishRd(rd: number, cfg: GlickoCfg, clamp: boolean): number {
  return clamp ? Math.min(cfg.maxRd, Math.max(cfg.minRd, rd)) : rd;
}

/** 5.4-qadam: Illinois usuli bilan yangi σ. */
function solveVolatility(delta: number, phi: number, v: number, sigma: number, tau: number, eps: number): number {
  const a = Math.log(sigma * sigma);
  const f = (x: number) => {
    const ex = Math.exp(x);
    const d = phi * phi + v + ex;
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * d * d) - (x - a) / (tau * tau);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * tau) < 0) k += 1;
    B = a - k * tau;
  }
  let fA = f(A);
  let fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > eps; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }
  return Math.exp(A / 2);
}

/** Bir necha o‘ynalmagan davr uchun RD o‘sishi (faolsizlik). */
export function decayRating(player: Rating, periods: number, cfg: GlickoCfg = DEFAULT_MATCHMAKING_CONFIG.glicko): Rating {
  let r = player;
  for (let i = 0; i < Math.max(0, Math.floor(periods)); i++) r = updateRating(r, [], cfg);
  return r;
}
