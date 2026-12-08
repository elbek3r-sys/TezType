import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './pool.js';

export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'migrations');

/** Migratorlar uchun umumiy advisory lock kaliti (sessiya darajasida). */
export const MIGRATION_LOCK_KEY = 727274;

/**
 * `migrations/*.sql` fayllarini tartib bilan, har birini tranzaksiyada qo‘llaydi.
 *
 * FX-03 (20-bosqich): bir vaqtda ishga tushgan bir nechta migrator (instans yoki job) bo‘sh bazada
 * `schema_migrations` ni parallel yaratib qulamasligi uchun butun jarayon sessiya darajasidagi
 * `pg_advisory_lock` ostida, bitta ulanishda bajariladi. Ikkinchi migrator birinchisi tugashini kutadi
 * va hech narsa qo‘llamaydi.
 */
export async function migrate(db: Db, dir = MIGRATIONS_DIR): Promise<string[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  const c = await db.connect();
  try {
    await c.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    try {
      await c.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
      const done = new Set((await c.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
      for (const f of files) {
        if (done.has(f)) continue;
        const sql = await readFile(join(dir, f), 'utf8');
        try {
          await c.query('BEGIN');
          await c.query(sql);
          await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
          await c.query('COMMIT');
          applied.push(f);
        } catch (e) {
          await c.query('ROLLBACK').catch(() => {});
          throw new Error(`Migratsiya ${f} muvaffaqiyatsiz: ${(e as Error).message}`);
        }
      }
    } finally {
      await c.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {});
    }
  } finally {
    c.release();
  }
  return applied;
}
