/**
 * Integratsiya testlari uchun haqiqiy PostgreSQL va Redis kerak:
 *   TEST_DATABASE_URL (standart postgres://postgres@localhost:5432/postgres) — server; har ishga tushirishda
 *   yangi `teztype_test_<rand>` bazasi yaratiladi va oxirida o‘chiriladi.
 *   TEST_REDIS_URL (standart redis://localhost:6379) — kalitlar `tt:test:<rand>:` prefiksi bilan.
 * `docker compose -f docker-compose.test.yml up -d` — ikkalasini ko‘taradi.
 */
import pg from 'pg';
import type { TestProject } from 'vitest/node';

export default async function setup(project: TestProject) {
  const base = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost:5432/postgres';
  const name = `teztype_test_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const u = new URL(base);
  u.pathname = `/${name}`;
  project.provide('databaseUrl', u.toString());
  project.provide('redisUrl', process.env.TEST_REDIS_URL ?? 'redis://localhost:6379');
  return async () => {
    const c = new pg.Client({ connectionString: base });
    await c.connect();
    await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await c.end();
  };
}

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    redisUrl: string;
  }
}
