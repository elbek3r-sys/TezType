/** Audit (2026-12-08): xavfsizlik sarlavhalari, hisob bo‘yicha login limiti, UUID 404, xonaga qo‘shilish limiti. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, nick, registerUser, startApp, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(async () => {
  await t.close();
});

describe('security headers', () => {
  it('JSON javoblarida nosniff, frame DENY, CSP, no-store', async () => {
    const res = await fetch(`${t.base}/health/live`);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('id validation', () => {
  it('UUID bo‘lmagan id → 404 (500 emas)', async () => {
    const parent = await registerUser(t, 'pro', 'parent');
    expect((await api(t, 'GET', '/parent/children/not-a-uuid', undefined, parent.token)).status).toBe(404);
    expect((await api(t, 'PATCH', '/parent/children/123', { publicArenaAllowed: true }, parent.token)).status).toBe(404);
  });
});

describe('login brute force', () => {
  it('bitta hisobga ko‘p urinish IP almashtirilsa ham to‘xtaydi (10 / 15 daqiqa)', async () => {
    const strict = await startApp({ config: { rateLimitScale: 1, trustProxy: true } });
    try {
      const login = nick();
      const codes: number[] = [];
      for (let i = 0; i < 12; i++) {
        const res = await fetch(`${strict.base}/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.${i}.1` },
          body: JSON.stringify({ login, password: 'wrong-password' }),
        });
        codes.push(res.status);
      }
      expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
      expect(codes.slice(10)).toEqual([429, 429]);
    } finally {
      await strict.close();
    }
  });

  it('mavjud va mavjud bo‘lmagan login bir xil xato beradi', async () => {
    const u = await registerUser(t);
    const a = await api(t, 'POST', '/auth/login', { login: u.nickname, password: 'wrong-password' });
    const b = await api(t, 'POST', '/auth/login', { login: nick(), password: 'wrong-password' });
    expect(a).toEqual(b);
  });
});

describe('room join brute force', () => {
  it('kod tanlash: 20 urinishdan keyin 429', async () => {
    const strict = await startApp({ config: { rateLimitScale: 1, trustProxy: true } });
    try {
      const u = await registerUser(strict);
      const codes: number[] = [];
      for (let i = 0; i < 21; i++) {
        const res = await fetch(`${strict.base}/rooms/join`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${u.token}`, 'x-forwarded-for': `10.1.${i}.1` },
          body: JSON.stringify({ code: 'ZZZZZZ' }),
        });
        codes.push(res.status);
      }
      expect(codes.slice(0, 20).every((c) => c === 404)).toBe(true);
      expect(codes[20]).toBe(429);
    } finally {
      await strict.close();
    }
  });
});
