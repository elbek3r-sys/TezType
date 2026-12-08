/**
 * FX-03 / FX-04 regressiyasi (20-bosqich V20-06, MG-02, MG-08).
 * - Bo‘sh bazada 3 ta migrator bir vaqtda: hammasi muvaffaqiyatli, har fayl aynan bir marta qo‘llanadi.
 * - Production standarti: ishga tushishda migratsiya va seed yo‘q (alohida job).
 */
import { readdir } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { loadConfig } from '../src/config.js';
import { MIGRATIONS_DIR, migrate } from '../src/db/migrate.js';
import { createPool } from '../src/db/pool.js';

describe('parallel migratsiya (FX-03)', () => {
  const name = `teztype_mig_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const base = inject('databaseUrl');
  let url = '';
  const admin = async (sql: string) => {
    const c = new pg.Client({ connectionString: base });
    await c.connect();
    try { await c.query(sql); } finally { await c.end(); }
  };
  beforeAll(async () => {
    await admin(`CREATE DATABASE ${name}`);
    const u = new URL(base);
    u.pathname = `/${name}`;
    url = u.toString();
  });
  afterAll(async () => { await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); });

  it('bo‘sh bazaga 3 instans bir vaqtda → hech biri qulamaydi', async () => {
    const pools = [createPool(url), createPool(url), createPool(url)];
    try {
      const res = await Promise.allSettled(pools.map((p) => migrate(p)));
      expect(res.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
      const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
      const all = res.flatMap((r) => (r as PromiseFulfilledResult<string[]>).value).sort();
      expect(all).toEqual(files); // har biri aynan bir marta
      const rows = (await pools[0]!.query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name')).rows.map((r) => r.name);
      expect(rows).toEqual(files);
      expect(await migrate(pools[1]!)).toEqual([]); // idempotent
    } finally {
      await Promise.all(pools.map((p) => p.end()));
    }
  }, 60_000);
});

describe('ishga tushishda migratsiya/seed (FX-04)', () => {
  const prod = { NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40) };
  it('production standarti: ikkalasi ham o‘chiq', () => {
    const c = loadConfig(prod);
    expect(c.migrateOnBoot).toBe(false);
    expect(c.seedOnBoot).toBe(false);
  });
  it('dev standarti: ikkalasi ham yoqiq', () => {
    const c = loadConfig({});
    expect(c.migrateOnBoot).toBe(true);
    expect(c.seedOnBoot).toBe(true);
  });
  it('MIGRATE_ON_BOOT=1 seed’ni ham yoqadi, SEED_ON_BOOT=0 uni alohida o‘chiradi', () => {
    expect(loadConfig({ ...prod, MIGRATE_ON_BOOT: '1' })).toMatchObject({ migrateOnBoot: true, seedOnBoot: true });
    expect(loadConfig({ ...prod, MIGRATE_ON_BOOT: '1', SEED_ON_BOOT: '0' })).toMatchObject({ migrateOnBoot: true, seedOnBoot: false });
  });
});
