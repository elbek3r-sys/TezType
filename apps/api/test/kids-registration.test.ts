/** FX-06: pochta xizmati yo‘q — bolalarning o‘zi ro‘yxatdan o‘tishi yopiq, ochiq bo‘lsa matn halol. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, startApp, type TestApp } from './helpers.js';

describe('FX-06: kids self-registration gate', () => {
  let closed: TestApp;
  let open: TestApp;
  beforeAll(async () => {
    closed = await startApp({ config: { registrationKidsEnabled: false } });
    open = await startApp({ config: { registrationKidsEnabled: true } });
  });
  afterAll(async () => {
    await closed.close();
    await open.close();
  });

  it('closed: kids registration is refused, teen registration still works', async () => {
    const r = await api(closed, 'POST', '/auth/register', { password: 'bolajon123', ageGroup: 'kids', parentEmail: 'ota@example.test' });
    expect(r.status).toBe(403);
    expect(r.body.error).toBe('kids_registration_closed');
    const teen = await api(closed, 'POST', '/auth/register', { password: 'osmir12345', ageGroup: 'teen', nickname: `T${Date.now().toString(36)}` });
    expect(teen.status).toBe(201);
  });

  it('open: response does not claim an email was sent', async () => {
    const r = await api(open, 'POST', '/auth/register', { password: 'bolajon123', ageGroup: 'kids', parentEmail: 'ota@example.test' });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('pending_parent');
    expect(r.body.message).not.toMatch(/yuborildi/);
    expect(r.body.message).toMatch(/oʻqituvchingiz yoki administrator/);
  });
});
