/**
 * Boshlang‘ich ma’lumotlar: bot profillari (3.10), darslar 1–9 (5-bo‘lim),
 * yutuqlar (9-bo‘lim) va lug‘at (`@teztype/dictionary` boshlang‘ich lug‘ati).
 * Takroriy ishga tushirish xavfsiz (ON CONFLICT).
 */
import { BOT_LEVELS, ALL_BOT_LEVELS } from '@teztype/bot-ai';
import { LESSON_STAGES, STAGES, generateExercise, getDefaultLexicon } from '@teztype/dictionary';
import type { Db } from './pool.js';

export const ACHIEVEMENTS = [
  { id: 'first_win', name: 'Birinchi gʻalaba', condition: { type: 'wins', count: 1 } },
  { id: 'clean_10', name: 'Xatosiz 10 soʻz', condition: { type: 'words_completed_no_error', count: 10 } },
  { id: 'tutuq_master', name: 'Tutuq ustasi', condition: { type: 'lesson_stars', stage: 5, stars: 3 } },
  { id: 'wpm_40', name: '40 WPM', condition: { type: 'net_wpm', value: 40 } },
];

export async function seed(db: Db): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const l of ALL_BOT_LEVELS) {
    const b = BOT_LEVELS[l];
    await db.query(
      `INSERT INTO bot_profiles (level, name, wpm, error_rate, restore_behavior) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (level) DO UPDATE SET name = EXCLUDED.name, wpm = EXCLUDED.wpm, error_rate = EXCLUDED.error_rate, restore_behavior = EXCLUDED.restore_behavior`,
      [b.level, b.name, b.wpm, b.wordErrorRate, b.restore],
    );
  }
  out.bot_profiles = ALL_BOT_LEVELS.length;

  for (const s of LESSON_STAGES) {
    const def = STAGES[s];
    const ex = generateExercise(s, { seed: `lesson:${s}` });
    await db.query(
      `INSERT INTO lessons (id, stage, title, exercise, pass_condition) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, exercise = EXCLUDED.exercise, pass_condition = EXCLUDED.pass_condition`,
      [s, s, def.title, JSON.stringify({ text: ex.text, focus: def.focus, allowedKeys: def.allowedKeys }), JSON.stringify(def.pass)],
    );
  }
  out.lessons = LESSON_STAGES.length;

  for (const a of ACHIEVEMENTS) {
    await db.query(
      `INSERT INTO achievements (id, name, condition) VALUES ($1,$2,$3) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, condition = EXCLUDED.condition`,
      [a.id, a.name, JSON.stringify(a.condition)],
    );
  }
  out.achievements = ACHIEVEMENTS.length;

  const entries = getDefaultLexicon().entries();
  const chunk = 500;
  for (let i = 0; i < entries.length; i += chunk) {
    const part = entries.slice(i, i + chunk);
    await db.query(
      `INSERT INTO dictionary (word, length, difficulty, age_group, curated, tags)
       SELECT word, length, difficulty, age_group, curated, COALESCE(string_to_array(NULLIF(tags_csv, ''), ','), '{}')
         FROM unnest($1::text[], $2::smallint[], $3::text[], $4::age_group[], $5::boolean[], $6::text[])
           AS t(word, length, difficulty, age_group, curated, tags_csv)
       ON CONFLICT (word) DO NOTHING`,
      [
        part.map((e) => e.word),
        part.map((e) => e.keystrokes),
        part.map((e) => e.difficulty),
        part.map((e) => e.ageGroup),
        part.map((e) => e.curated),
        part.map((e) => e.tags.join(',')),
      ],
    );
  }
  out.dictionary = entries.length;
  return out;
}
