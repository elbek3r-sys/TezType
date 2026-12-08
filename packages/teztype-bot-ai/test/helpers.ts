import type { AgeMode, ArenaType, BattleInput, TypingEvent } from '@teztype/core';
import { getDefaultLexicon } from '@teztype/dictionary';
import { createBotPlayer, IdleAgent, runBattle, ScriptedTypist, type BattleAgent, type BotPlayer } from '../src/index.js';

export const HUMAN_WORDS = ['kitob', 'maktab', 'daftar', 'quyosh', "o'qituvchi"];
export const KIDS_HUMAN_WORDS = ['bahor', 'yulduz', 'osmon', 'kapalak', 'olmaxon'];
export const lexicon = getDefaultLexicon();

export interface Duel {
  bot: BotPlayer;
  result: ReturnType<typeof runBattle>;
  botInputs: BattleInput[];
  botEvents: TypingEvent[];
}

/** Bot ('bot') va raqib ('h') o‘rtasida jang. */
export function duel(opts: {
  level: number;
  seed: string | number;
  opponent?: 'idle' | { keyMs: number; startAtMs?: number; stopAtMs?: number; targetWord?: number } | BattleAgent;
  ageMode?: AgeMode;
  arena?: ArenaType;
  frameMs?: number;
  humanWords?: string[];
  maxMs?: number;
}): Duel {
  const ageMode = opts.ageMode ?? 'standard';
  const bot = createBotPlayer({ id: 'bot', level: opts.level, seed: opts.seed, age: ageMode, trace: true });
  const o = opts.opponent ?? 'idle';
  const opp: BattleAgent = o === 'idle' ? new IdleAgent('h') : 'tick' in o ? o : new ScriptedTypist('h', o);
  const humanWords = opts.humanWords ?? (ageMode === 'kids' ? KIDS_HUMAN_WORDS : HUMAN_WORDS);
  const result = runBattle({
    params: {
      matchId: `m_${opts.seed}`,
      arena: opts.arena ?? 'bot',
      ageMode,
      players: [{ id: 'h', words: humanWords }, { id: 'bot', words: bot.words }],
      nowMs: 0,
      ...(ageMode === 'kids' ? {} : { dictionary: lexicon }),
    },
    agents: [opp, bot],
    ...(opts.frameMs ? { frameMs: opts.frameMs } : {}),
    maxMs: opts.maxMs ?? 20 * 60_000,
  });
  return {
    bot,
    result,
    botInputs: result.inputs.filter((i) => 'playerId' in i && i.playerId === 'bot'),
    botEvents: result.events.filter((e) => 'playerId' in e && e.playerId === 'bot'),
  };
}

export const botSummary = (d: Duel) => d.result.state.result!.players.find((p) => p.playerId === 'bot')!;

export const ignoredFor = (d: Duel, id = 'bot') => d.result.events.filter((e) => e.type === 'INPUT_IGNORED' && e.playerId === id);

/** Bir nechta jangdagi yalpi WPM (jami tugma / jami vaqt). */
export function aggregateGross(duels: Duel[]): number {
  let keys = 0;
  let ms = 0;
  for (const d of duels) {
    const r = d.result.state.result!;
    const p = r.players.find((x) => x.playerId === 'bot')!;
    const first = d.result.state.players.find((x) => x.id === 'bot')!.stats.firstKeyAtMs!;
    keys += p.keystrokes;
    ms += r.endedAtMs - first;
  }
  return keys / 5 / (ms / 60_000);
}

export const seeds = (n: number, prefix = 's') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
