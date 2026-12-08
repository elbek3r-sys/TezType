/**
 * Bosh sahifadagi «Keyingi qadam» (audit 2026-12-08, dizayn «jangi» g‘olibi):
 * yangi foydalanuvchini eng qisqa yo‘l bilan birinchi jangga olib boradi —
 * jon so‘zlari → 1-dars → Bot Arena → keyingi dars / kuchliroq raqib.
 */
import { LESSON_STAGES, type LessonStage } from '@teztype/dictionary';
import type { UserProfile } from './profiles';

export type NextStep =
  | { kind: 'words'; step: 1; title: string; text: string; cta: string }
  | { kind: 'lesson'; step: 2 | 4; stage: LessonStage; title: string; text: string; cta: string }
  | { kind: 'arena'; step: 3 | 4; title: string; text: string; cta: string };

/** Onboarding qadamlari soni (1–3); 4 — «doimiy» holat. */
export const ONBOARDING_STEPS = 3;

export function nextStep(p: UserProfile): NextStep {
  if (p.lifeWords.length !== 5) {
    return {
      kind: 'words',
      step: 1,
      title: 'Jon soʻzlaringizni tanlang',
      text: 'Jangda raqib aynan shu 5 soʻzni yozib, ularni yoʻqotishga urinadi. Bir bosishda tayyor toʻplamni olsa ham boʻladi.',
      cta: 'Soʻzlarni tanlash',
    };
  }
  const firstOpen = LESSON_STAGES.find((st) => !p.lessons[st]?.passed);
  if (firstOpen === 1) {
    return { kind: 'lesson', step: 2, stage: 1, title: '1-darsni boshlang', text: 'Asosiy qator: F va J, soʻng D va K. Toʻgʻri barmoq holati — keyingi darslarning poydevori.', cta: '1-darsni boshlash' };
  }
  if (p.stats.totals.battles === 0) {
    return { kind: 'arena', step: 3, title: 'Birinchi jangingiz', text: 'Bot bilan bellashing: «Yangi» darajasi ~15 WPM, xavfsiz boshlash uchun.', cta: 'Bot Arenaga' };
  }
  if (firstOpen !== undefined) {
    return { kind: 'lesson', step: 4, stage: firstOpen, title: `${firstOpen}-dars sizni kutmoqda`, text: 'Har bir dars yangi harflar va tezroq jang demak.', cta: `${firstOpen}-darsni boshlash` };
  }
  return { kind: 'arena', step: 4, title: 'Barcha darslar oʻtildi!', text: 'Endi kuchliroq bot yoki tanishlaringiz bilan bellashing.', cta: 'Arenaga' };
}
