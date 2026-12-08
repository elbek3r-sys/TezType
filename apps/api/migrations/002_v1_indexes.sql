-- v1.0 audit: so‘rov yo‘llari uchun indekslar.
-- Eslatma: migratsiya runner har faylni tranzaksiyada bajaradi, shuning uchun CONCURRENTLY ishlatilmaydi.
-- Katta jadvalli ishlab chiqarish bazasida keyingi indekslar alohida, qo‘lda CREATE INDEX CONCURRENTLY bilan qo‘shilsin.

-- Kelishilgan janglar tekshiruvi (results.ts): oxirgi 7 kundagi ommaviy, tugagan janglar.
CREATE INDEX IF NOT EXISTS matches_public_ended_idx ON matches (ended_at) WHERE arena = 'public' AND status = 'ended';
-- Osilib qolgan janglarni topish (maintenance.ts, ishga tushishdagi tiklash).
CREATE INDEX IF NOT EXISTS matches_active_idx ON matches (started_at) WHERE status = 'active';
-- Moderator navbati: ochiq belgilar ball bo‘yicha; foydalanuvchining ochiq/tasdiqlangan belgilari.
CREATE INDEX IF NOT EXISTS anticheat_flags_queue_idx ON anticheat_flags (score DESC, created_at) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS anticheat_flags_user_idx ON anticheat_flags (user_id, status);
CREATE INDEX IF NOT EXISTS anticheat_flags_match_idx ON anticheat_flags (match_id) WHERE match_id IS NOT NULL;
-- Shikoyatlar ko‘rigi (status bo‘yicha) va tozalashda match_id bo‘yicha.
CREATE INDEX IF NOT EXISTS reports_status_idx ON reports (status, created_at);
CREATE INDEX IF NOT EXISTS reports_match_idx ON reports (match_id) WHERE match_id IS NOT NULL;
-- Ota-ona tasdig‘i: bola bo‘yicha so‘rovlar.
CREATE INDEX IF NOT EXISTS consent_requests_child_idx ON consent_requests (child_id);
-- O‘yinchi janglari (statistika, ota-ona paneli): foydalanuvchi + jang.
CREATE INDEX IF NOT EXISTS match_players_user_match_idx ON match_players (user_id, match_id) WHERE user_id IS NOT NULL;
-- Jonli anti-cheat (v1.0): jang davomida aniqlangan shubha sabablari.
ALTER TABLE matches ADD COLUMN IF NOT EXISTS live_flags jsonb;
