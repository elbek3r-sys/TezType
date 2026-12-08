/**
 * Jang holati va kirishlar (input) turlari.
 * Holat — sof JSON ma’lumot: serializatsiya, serverga ko‘chirish va replay uchun.
 */

import type { AgeMode, ArenaType, BattleRules } from './config.js';

export type PlayerId = string;
export type Mode = 'attack' | 'restore';

export interface LifeWordState {
  /** Kanonik (taqqoslash uchun) shakl. */
  text: string;
  /** Ekranda ko‘rsatiladigan shakl (oʻ, gʻ, ʼ). */
  display: string;
  /** Qolgan zirh qatlamlari. */
  layers: number;
  maxLayers: number;
  /** Batamom yo‘qolgan (barcha qatlamlari tushgan). */
  lost: boolean;
}

/** Joriy yozish urinishi. */
export interface Attempt {
  mode: Mode;
  /** Kimning so‘zi yozilmoqda (hujumda — raqib, tiklashda — o‘zi). */
  ownerId: PlayerId;
  wordIndex: number;
  /** To‘g‘ri yozilgan belgilar soni (keyingi kutilgan belgi indeksi). */
  pos: number;
  startedAtMs: number;
}

/** Rejim almashganda saqlab qo‘yilgan yarim yozilgan so‘z. */
export interface ParkedAttempt {
  attempt: Attempt;
  expiresAtMs: number;
}

/** O‘yinchining so‘zi ostidagi soya (raqib yozayotgani). */
export interface ShadowState {
  attackerId: PlayerId;
  wordIndex: number;
  progress: number;
  /** Soya yo‘qoladigan vaqt (`null` — faol, yo‘qolmaydi). */
  fadeAtMs: number | null;
}

export interface PlayerStats {
  /** Hisobga olingan jami tugma bosishlar. */
  keystrokes: number;
  correct: number;
  errors: number;
  /** Xatosiz tugatilgan so‘zlar (hujum + tiklash). */
  wordsCompleted: number;
  /** Xatosiz tugatilgan so‘zlardagi belgilar (sof WPM uchun). */
  netChars: number;
  /** Kutilgan belgi bo‘yicha xatolar soni (qaysi tugmada qiynalyapti). */
  errorKeys: Record<string, number>;
  firstKeyAtMs: number | null;
}

export interface PlayerState {
  id: PlayerId;
  words: LifeWordState[];
  mode: Mode;
  /** Shu vaqtgacha rejimni qayta almashtirib bo‘lmaydi. */
  modeCooldownUntilMs: number;
  attempt: Attempt | null;
  parked: Record<Mode, ParkedAttempt | null>;
  /** Foydalanuvchi qo‘lda tanlagan nishon (har rejim uchun alohida). */
  selectedTarget: Record<Mode, number | null>;
  /** Tiklash: joriy so‘z bo‘yicha ketma-ket xatosiz yozishlar. */
  restoreStreak: { wordIndex: number; count: number } | null;
  layersRestored: number;
  /** Xato jazosi: shu vaqtgacha tugmalar qabul qilinmaydi. */
  errorLockUntilMs: number;
  /** Shu o‘yinchining so‘zlari ustidagi soya (raqib hujumi). */
  shadow: ShadowState | null;
  connected: boolean;
  disconnectedAtMs: number | null;
  stats: PlayerStats;
}

export type BattleEndReason = 'all_words_lost' | 'timeout' | 'disconnect' | 'double_disconnect';
export type TimeoutTiebreak = 'score' | 'accuracy' | 'draw';

export interface PlayerSummary {
  playerId: PlayerId;
  aliveWords: number;
  layersLeft: number;
  /** Vaqt tugaganda solishtiriladigan ball: tirik so‘zlar + qolgan qatlamlar. */
  score: number;
  /** Aniqlik, % (2 xonagacha yaxlitlangan). */
  accuracy: number;
  grossWpm: number;
  netWpm: number;
  keystrokes: number;
  correct: number;
  errors: number;
  wordsCompleted: number;
  layersRestored: number;
  errorKeys: Record<string, number>;
}

export interface BattleResult {
  /** `null` — durang. */
  winnerId: PlayerId | null;
  loserId: PlayerId | null;
  reason: BattleEndReason;
  /** Faqat `timeout` da: qaysi mezon bilan hal bo‘ldi. */
  decidedBy?: TimeoutTiebreak;
  endedAtMs: number;
  durationMs: number;
  players: [PlayerSummary, PlayerSummary];
}

export interface BattleState {
  matchId: string;
  arena: ArenaType;
  ageMode: AgeMode;
  rules: BattleRules;
  status: 'active' | 'ended';
  startedAtMs: number;
  nowMs: number;
  /** Jang vaqti tugash nuqtasi (`null` — cheksiz). */
  endsAtMs: number | null;
  players: [PlayerState, PlayerState];
  /** Oxirgi chiqarilgan hodisa tartib raqami. */
  seq: number;
  result: BattleResult | null;
}

/** Yadroga kiruvchi barcha ta’sirlar. Har birida vaqt (`nowMs`) bor. */
export type BattleInput =
  | { type: 'KEY'; playerId: PlayerId; key: string; nowMs: number }
  /** Tab yoki buyruq. `mode` berilmasa — boshqa rejimga almashadi. */
  | { type: 'SWITCH_MODE'; playerId: PlayerId; mode?: Mode; nowMs: number }
  /** Joriy rejimda nishon so‘zni tanlash (sichqoncha). */
  | { type: 'SELECT_TARGET'; playerId: PlayerId; wordIndex: number; nowMs: number }
  /** Faqat vaqtni oldinga surish (taymerlar uchun). */
  | { type: 'TICK'; nowMs: number }
  | { type: 'DISCONNECT'; playerId: PlayerId; nowMs: number }
  | { type: 'RECONNECT'; playerId: PlayerId; nowMs: number };
