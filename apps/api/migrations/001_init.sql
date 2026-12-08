-- TezType asosiy sxema (loyiha hujjati v2.0, 8.2-bo‘lim).
-- Ustun nomlari inglizcha; o‘zbekcha mosligi har jadval ustidagi izohda.
-- PostgreSQL 14+ (gen_random_uuid ichki funksiya).

CREATE TYPE age_group      AS ENUM ('kids', 'teen', 'pro');
CREATE TYPE user_role      AS ENUM ('student', 'teacher', 'parent', 'admin');
CREATE TYPE user_status    AS ENUM ('active', 'pending_parent', 'suspended');
CREATE TYPE arena_kind     AS ENUM ('bot', 'friends', 'class', 'public');
CREATE TYPE match_result   AS ENUM ('win', 'loss', 'draw', 'tech_loss');
CREATE TYPE room_kind      AS ENUM ('friends', 'class');
CREATE TYPE report_reason  AS ENUM ('offensive_nickname', 'offensive_word', 'cheating', 'unsportsmanlike', 'other');
CREATE TYPE review_status  AS ENUM ('open', 'upheld', 'dismissed');

-- users: id, taxallus, email, parol_hash, yosh_guruhi, rol, yaratilgan_sana
CREATE TABLE users (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nickname              text NOT NULL,
  email                 text,
  password_hash         text NOT NULL,
  age_group             age_group NOT NULL,
  role                  user_role NOT NULL DEFAULT 'student',
  status                user_status NOT NULL DEFAULT 'active',
  -- 13 yoshgacha: ota-ona emaili va tasdig‘i (hujjat 7.2)
  parent_email          text,
  public_arena_allowed  boolean NOT NULL DEFAULT false,
  daily_limit_minutes   integer CHECK (daily_limit_minutes IS NULL OR daily_limit_minutes BETWEEN 5 AND 600),
  -- anti-cheat: umumiy hovuzdan vaqtincha chiqarilgan (8.5, 13.3)
  flagged               boolean NOT NULL DEFAULT false,
  flagged_at            timestamptz,
  -- takroriy buzuvchilar cheklovi (7.2)
  restricted_until      timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_nickname_uq ON users (lower(nickname));
CREATE UNIQUE INDEX users_email_uq ON users (lower(email)) WHERE email IS NOT NULL;

-- Ota-ona ↔ bola bog‘lanishi (ota-ona paneli)
CREATE TABLE parent_links (
  parent_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  child_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (parent_id, child_id)
);
CREATE INDEX parent_links_child_idx ON parent_links (child_id);

-- Ota-ona tasdig‘i so‘rovlari (bir martalik token, emailga yuboriladi)
CREATE TABLE consent_requests (
  token        text PRIMARY KEY,
  child_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_email text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz
);

-- characters: id, user_id, nomi, tashqi_ko‘rinish (JSON), tanga, daraja
CREATE TABLE characters (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL,
  appearance  jsonb NOT NULL DEFAULT '{}'::jsonb,
  coins       integer NOT NULL DEFAULT 0 CHECK (coins >= 0),
  level       integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- life_words: id, character_id, so‘z, tartib (1–5), holat (faol/arxiv)
CREATE TABLE life_words (
  id            bigserial PRIMARY KEY,
  character_id  uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  word          text NOT NULL,          -- kanonik (ASCII ' bilan, NFC)
  display       text NOT NULL,          -- ekran ko‘rinishi (oʻ, gʻ)
  position      smallint NOT NULL CHECK (position BETWEEN 1 AND 5),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX life_words_active_pos_uq ON life_words (character_id, position) WHERE status = 'active';

-- dictionary: id, so‘z, uzunlik, qiyinlik, yosh_guruhi, taqiqlangan
CREATE TABLE dictionary (
  id          bigserial PRIMARY KEY,
  word        text NOT NULL UNIQUE,
  length      smallint NOT NULL,
  difficulty  text NOT NULL,
  age_group   age_group NOT NULL,
  curated     boolean NOT NULL DEFAULT false,
  banned      boolean NOT NULL DEFAULT false,
  tags        text[] NOT NULL DEFAULT '{}'
);

-- lessons: id, bosqich, nomi, mashq_matni (JSON), o‘tish_sharti
CREATE TABLE lessons (
  id              integer PRIMARY KEY,
  stage           smallint NOT NULL CHECK (stage BETWEEN 1 AND 9),
  title           text NOT NULL,
  exercise        jsonb NOT NULL,
  pass_condition  jsonb NOT NULL
);

-- lesson_progress: user_id, lesson_id, yulduz, eng_yaxshi_wpm, aniqlik, sana
CREATE TABLE lesson_progress (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id   integer NOT NULL REFERENCES lessons(id),
  stars       smallint NOT NULL CHECK (stars BETWEEN 0 AND 3),
  best_wpm    real NOT NULL,
  accuracy    real NOT NULL,
  attempts    integer NOT NULL DEFAULT 1,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_id)
);

-- rooms / room_members: id, kod, egasi, turi (do‘stlar/sinf), a’zolar
CREATE TABLE rooms (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          char(6) NOT NULL UNIQUE,        -- O/I/0/1 chiqarilgan alifbo
  invite_token  text NOT NULL UNIQUE,
  owner_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          room_kind NOT NULL,
  name          text NOT NULL,
  school_id     text,                            -- sinf hovuzi: school:<id>:class:<room>
  closed        boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE room_members (
  room_id    uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('owner', 'teacher', 'member', 'student')),
  joined_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX room_members_user_idx ON room_members (user_id);

-- Sinf vazifalari (dars yoki sinf ichidagi musobaqa), hujjat 7.3
CREATE TABLE assignments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('lesson', 'tournament')),
  lesson_id   integer REFERENCES lessons(id),
  title       text NOT NULL,
  created_by  uuid NOT NULL REFERENCES users(id),
  due_at      timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- matches: id, arena_turi, boshlangan, tugagan, g‘olib_id, vaqt_chegarasi
CREATE TABLE matches (
  id             text PRIMARY KEY,
  arena          arena_kind NOT NULL,
  age_mode       text NOT NULL CHECK (age_mode IN ('standard', 'kids')),
  pool_key       text,
  room_id        uuid REFERENCES rooms(id) ON DELETE SET NULL,
  assignment_id  uuid REFERENCES assignments(id) ON DELETE SET NULL,
  rated          boolean NOT NULL DEFAULT false,
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended', 'cancelled')),
  started_at     timestamptz NOT NULL DEFAULT now(),
  ended_at       timestamptz,
  winner_id      uuid REFERENCES users(id),
  winner_player  text,                 -- o‘yinchi id (bot bo‘lsa bot_<n>)
  end_reason     text,
  time_limit_ms  integer,
  quality        jsonb,                -- sifat tekshiruvi (13.4): poor, aliveMargin, reports
  params         jsonb NOT NULL,       -- createBattle parametrlari (replay uchun)
  inputs         jsonb                 -- barcha kirishlar (replay uchun)
);
CREATE INDEX matches_room_idx ON matches (room_id) WHERE room_id IS NOT NULL;
CREATE INDEX matches_started_idx ON matches (started_at);

-- match_players: match_id, user_id/bot_id, natija, wpm, aniqlik, reyting_o‘zgarishi
CREATE TABLE match_players (
  match_id       text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  slot           smallint NOT NULL CHECK (slot IN (0, 1)),
  player_id      text NOT NULL,
  user_id        uuid REFERENCES users(id),
  bot_level      smallint,
  result         match_result,
  net_wpm        real,
  gross_wpm      real,
  accuracy       real,
  alive_words    smallint,
  keystrokes     integer,
  rating_change  real,
  mb_before      real,
  mb_after       real,
  ping_ms        integer,
  CHECK ((user_id IS NULL) <> (bot_level IS NULL)),
  PRIMARY KEY (match_id, slot)
);
CREATE INDEX match_players_user_idx ON match_players (user_id);

-- typing_events: id, match_id, player_id, turi, vaqt_ms, payload (JSON)
CREATE TABLE typing_events (
  id         bigserial PRIMARY KEY,
  match_id   text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq        integer NOT NULL,
  player_id  text,
  type       text NOT NULL,
  t_ms       integer NOT NULL,
  payload    jsonb NOT NULL,
  UNIQUE (match_id, seq)
);

-- ratings: user_id, mavsum, reyting, liga, janglar_soni (+ Glicko-2 va MB)
CREATE TABLE ratings (
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  season        text NOT NULL,
  rating        real NOT NULL,
  rd            real NOT NULL,
  volatility    real NOT NULL,
  mb            real NOT NULL,
  league        text NOT NULL,
  games_played  integer NOT NULL DEFAULT 0,
  rated_games   integer NOT NULL DEFAULT 0,
  record        jsonb NOT NULL,      -- @teztype/matchmaking SkillRecord
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, season)
);
CREATE INDEX ratings_leaderboard_idx ON ratings (season, mb DESC);

-- friendships: user_id, friend_id, holat
CREATE TABLE friendships (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status      text NOT NULL CHECK (status IN ('pending', 'accepted', 'blocked')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, friend_id),
  CHECK (user_id <> friend_id)
);

-- reports: id, reporter_id, target_id, sabab, holat (erkin matn yo‘q — bolalar xavfsizligi)
CREATE TABLE reports (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id     text REFERENCES matches(id) ON DELETE SET NULL,
  reason       report_reason NOT NULL,
  status       review_status NOT NULL DEFAULT 'open',
  created_at   timestamptz NOT NULL DEFAULT now(),
  resolved_by  uuid REFERENCES users(id),
  resolved_at  timestamptz,
  CHECK (reporter_id <> target_id)
);
CREATE UNIQUE INDEX reports_once_per_match_uq ON reports (reporter_id, target_id, match_id) WHERE match_id IS NOT NULL;
CREATE INDEX reports_target_idx ON reports (target_id, created_at);

-- key_stats: user_id, tugma, bosilgan, xato
CREATE TABLE key_stats (
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key      text NOT NULL,
  pressed  bigint NOT NULL DEFAULT 0,
  errors   bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, key)
);

-- bot_profiles: daraja, wpm, xato_ehtimoli, tiklash_xulqi (hujjat 3.10)
CREATE TABLE bot_profiles (
  level             smallint PRIMARY KEY CHECK (level BETWEEN 1 AND 6),
  name              text NOT NULL,
  wpm               integer NOT NULL,
  error_rate        real NOT NULL,
  restore_behavior  text NOT NULL
);

-- achievements: id, nomi, sharti; user_achievements
CREATE TABLE achievements (
  id         text PRIMARY KEY,
  name       text NOT NULL,
  condition  jsonb NOT NULL
);
CREATE TABLE user_achievements (
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id  text NOT NULL REFERENCES achievements(id),
  earned_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, achievement_id)
);

-- Anti-cheat belgilari (hujjat 8.5): avtomatik tekshiruv → qo‘lda ko‘rib chiqish
CREATE TABLE anticheat_flags (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id     text REFERENCES matches(id) ON DELETE SET NULL,
  reasons      text[] NOT NULL,
  score        real NOT NULL,
  features     jsonb NOT NULL,
  status       review_status NOT NULL DEFAULT 'open',
  created_at   timestamptz NOT NULL DEFAULT now(),
  reviewed_by  uuid REFERENCES users(id),
  reviewed_at  timestamptz
);
CREATE INDEX anticheat_flags_open_idx ON anticheat_flags (status, created_at);
