/**
 * PostgreSQL so‘rovlari (yupqa repository qatlami, ORM siz).
 */
import { generateBalancedDeck, getDefaultLexicon, type AgeGroup } from '@teztype/dictionary';
import { newSkillRecord, type SkillRecord } from '@teztype/matchmaking';
import type { Db, Queryable } from '../db/pool.js';

export type Role = 'student' | 'teacher' | 'parent' | 'admin';
export type UserStatus = 'active' | 'pending_parent' | 'suspended';

export interface UserRow {
  id: string;
  nickname: string;
  email: string | null;
  password_hash: string;
  age_group: AgeGroup;
  role: Role;
  status: UserStatus;
  parent_email: string | null;
  public_arena_allowed: boolean;
  daily_limit_minutes: number | null;
  flagged: boolean;
  restricted_until: Date | null;
  /** AC-F4/F6: yumshoq flag — shu vaqtgacha Ommaviy arena yopiq (migratsiya 004). */
  review_until: Date | null;
  created_at: Date;
}

export async function getUser(db: Queryable, id: string): Promise<UserRow | null> {
  const r = await db.query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
  return r.rows[0] ?? null;
}

export async function findUserByLogin(db: Queryable, login: string): Promise<UserRow | null> {
  const r = await db.query<UserRow>('SELECT * FROM users WHERE lower(nickname) = lower($1) OR lower(email) = lower($1) LIMIT 1', [login]);
  return r.rows[0] ?? null;
}

export function publicUser(u: UserRow) {
  return { id: u.id, nickname: u.nickname, ageGroup: u.age_group, role: u.role };
}

export function isRestricted(u: UserRow, now: number): boolean {
  return u.restricted_until !== null && u.restricted_until.getTime() > now;
}

/** Yumshoq flag (AC-F4/F6) amalda: Ommaviy arena navbatida `flagged` kabi hisoblanadi. */
export function isUnderReview(u: Pick<UserRow, 'review_until'>, now: number): boolean {
  return u.review_until != null && u.review_until.getTime() > now;
}

/** Joriy mavsum: oy (YYYY-MM). Hujjat 6.1: mavsum ≈ 1 oy. */
export function seasonOf(now: number): string {
  return new Date(now).toISOString().slice(0, 7);
}

export async function ensureCharacter(db: Queryable, userId: string, name: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    `INSERT INTO characters (user_id, name) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id RETURNING id`,
    [userId, name],
  );
  return r.rows[0]!.id;
}

export interface LifeWordRow {
  word: string;
  display: string;
  position: number;
}

export async function getActiveLifeWords(db: Queryable, userId: string): Promise<LifeWordRow[]> {
  const r = await db.query<LifeWordRow>(
    `SELECT lw.word, lw.display, lw.position FROM life_words lw
       JOIN characters c ON c.id = lw.character_id
      WHERE c.user_id = $1 AND lw.status = 'active' ORDER BY lw.position`,
    [userId],
  );
  return r.rows;
}

/** Jang uchun 5 ta jon so‘zi: saqlanganlari yoki (hali tanlamagan bo‘lsa) seedli balansli to‘plam. */
export async function battleWordsFor(db: Queryable, user: Pick<UserRow, 'id' | 'age_group'>): Promise<string[]> {
  const rows = await getActiveLifeWords(db, user.id);
  if (rows.length === 5) return rows.map((r) => r.word);
  return generateBalancedDeck(`default:${user.id}`, { ageGroup: user.age_group, lexicon: getDefaultLexicon() }).words;
}

export interface RatingRow {
  record: SkillRecord;
  mb: number;
  league: string;
}

export async function getSkillRecord(db: Queryable, userId: string, season: string): Promise<SkillRecord> {
  const r = await db.query<{ record: SkillRecord }>('SELECT record FROM ratings WHERE user_id = $1 AND season = $2', [userId, season]);
  return r.rows[0]?.record ?? newSkillRecord(userId);
}

export async function saveSkillRecord(db: Queryable, rec: SkillRecord, season: string, mb: number): Promise<void> {
  await db.query(
    `INSERT INTO ratings (user_id, season, rating, rd, volatility, mb, league, games_played, rated_games, record, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now())
     ON CONFLICT (user_id, season) DO UPDATE SET rating = EXCLUDED.rating, rd = EXCLUDED.rd, volatility = EXCLUDED.volatility,
       mb = EXCLUDED.mb, league = EXCLUDED.league, games_played = EXCLUDED.games_played, rated_games = EXCLUDED.rated_games,
       record = EXCLUDED.record, updated_at = now()`,
    [rec.playerId, season, rec.rating.rating, rec.rating.rd, rec.rating.volatility, mb, rec.league, rec.gamesPlayed, rec.ratedGames, JSON.stringify(rec)],
  );
}

export async function isParentOf(db: Queryable, parentId: string, childId: string): Promise<boolean> {
  const r = await db.query('SELECT 1 FROM parent_links WHERE parent_id = $1 AND child_id = $2', [parentId, childId]);
  return (r.rowCount ?? 0) > 0;
}

export type { Db };
