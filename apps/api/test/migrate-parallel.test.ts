/** FX-03 regressiya: bo‘sh bazaga bir vaqtda ishga tushgan bir nechta migrator qulamasligi kerak. */
import { readdirSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { migrate, MIGRATIONS_DIR } from '../src/db/migrate.js';
import { createPool } from '../src/db/pool.js';

describe('FX-03: parallel migrate on an empty database', () => {
  const name = `teztype_mig_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  let url = '';
  const admin = () => new pg.Client({ connectionString: inject('databaseUrl') });

  beforeAll(async () => {
    const c = admin();
    await c.connect();
    await c.query(`CREATE DATABASE ${name}`);
    await c.end();
    const u = new URL(inject('databaseUrl'));
    u.pathname = `/${name}`;
    url = u.toString();
  });

  afterAll(async () => {
    const c = admin();
    await c.connect();
    await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await c.end();
  });

  it('3 instances migrate at once: none crash, each file applied exactly once', async () => {
    const pools = [1, 2, 3].map(() => createPool(url));
    try {
      const res = await Promise.allSettled(pools.map((p) => migrate(p)));
      expect(res.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
      const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
      const applied = res.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).sort();
      expect(applied).toEqual(files);
      const rows = (await pools[0]!.query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name')).rows;
      expect(rows.map((r) => r.name)).toEqual(files);
      // Qayta ishga tushirish idempotent.
      expect(await migrate(pools[1]!)).toEqual([]);
    } finally {
      await Promise.all(pools.map((p) => p.end()));
    }
  });
});
