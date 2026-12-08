/**
 * Ro‘yxatdan o‘tish va kirish.
 *  - 6–12 yosh (kids): taxallus avtomatik, ota-ona emaili majburiy, hisob ota-ona tasdig‘igacha `pending_parent`.
 *  - O‘qituvchi va ota-ona — faqat kattalar (pro), email majburiy.
 */
import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hashPassword, verifyPassword } from '../auth/password.js';

/**
 * Mavjud bo‘lmagan login uchun ham scrypt hisoblanadi — javob vaqtidan hisob borligini
 * bilib bo‘lmasin (foydalanuvchi sanash hujumi).
 */
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword('teztype-dummy-password'));
import type { AppContext } from '../context.js';
import { tx } from '../db/pool.js';
import { generateKidNickname, nicknameProblem } from '../domain/nickname.js';
import { ensureCharacter, findUserByLogin, publicUser, type UserRow } from '../domain/repo.js';
import { HttpError, parse, rateLimit } from './common.js';

const RegisterBody = z.object({
  nickname: z.string().max(20).optional(),
  email: z.string().email().max(200).optional(),
  password: z.string().min(8).max(128),
  ageGroup: z.enum(['kids', 'teen', 'pro']),
  role: z.enum(['student', 'teacher', 'parent']).default('student'),
  parentEmail: z.string().email().max(200).optional(),
});

const LoginBody = z.object({ login: z.string().min(1).max(200), password: z.string().min(1).max(128) });

export const CONSENT_TTL_MS = 7 * 86400_000;

/** Yangi foydalanuvchi + personaj. Taxallus band bo‘lsa (bolalar generatori) qayta uriniladi. */
export async function createUser(
  ctx: AppContext,
  input: { nickname?: string; email?: string | null; password: string; ageGroup: UserRow['age_group']; role: UserRow['role']; status: UserRow['status']; parentEmail?: string | null },
): Promise<UserRow> {
  const hash = await hashPassword(input.password);
  for (let attempt = 0; attempt < 8; attempt++) {
    const nickname = input.ageGroup === 'kids' ? generateKidNickname() : input.nickname!;
    try {
      return await tx(ctx.db, async (c) => {
        const r = await c.query<UserRow>(
          `INSERT INTO users (nickname, email, password_hash, age_group, role, status, parent_email)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [nickname, input.email ?? null, hash, input.ageGroup, input.role, input.status, input.parentEmail ?? null],
        );
        await ensureCharacter(c, r.rows[0]!.id, nickname);
        return r.rows[0]!;
      });
    } catch (e) {
      const err = e as { code?: string; constraint?: string };
      if (err.code === '23505' && err.constraint === 'users_nickname_uq') {
        if (input.ageGroup === 'kids') continue;
        throw new HttpError(409, 'nickname_taken', 'Bu taxallus band.');
      }
      if (err.code === '23505' && err.constraint === 'users_email_uq') throw new HttpError(409, 'email_taken', 'Bu email roʻyxatdan oʻtgan.');
      throw e;
    }
  }
  throw new HttpError(500, 'internal', 'Taxallus yaratib boʻlmadi.');
}

export async function createConsentRequest(ctx: AppContext, childId: string, parentEmail: string): Promise<string> {
  const token = randomBytes(24).toString('base64url');
  await ctx.db.query(`INSERT INTO consent_requests (token, child_id, parent_email, expires_at) VALUES ($1,$2,$3, to_timestamp($4 / 1000.0))`, [
    token,
    childId,
    parentEmail,
    ctx.clock.now() + CONSENT_TTL_MS,
  ]);
  // FX-06: pochta xizmati hali ulanmagan — xat YUBORILMAYDI. Mailer qo‘shilganda shu yerda yuboriladi
  // va `consent_requests.sent_at` yoziladi. Token logga yozilmaydi.
  ctx.log.info({ childId }, 'parent consent requested');
  return token;
}

export function authRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/auth/register', async (req, reply) => {
    await rateLimit(ctx, ctx.rules.auth, req.ip, reply);
    const b = parse(RegisterBody, req.body);
    if (b.ageGroup !== 'pro' && b.role !== 'student') throw new HttpError(400, 'bad_role', 'Oʻqituvchi va ota-ona hisoblari faqat kattalar uchun.');
    if (b.role !== 'student' && !b.email) throw new HttpError(400, 'email_required', 'Oʻqituvchi/ota-ona uchun email kerak.');
    if (b.ageGroup === 'kids') {
      if (!ctx.flags.get('registration_kids')) {
        throw new HttpError(
          403,
          'kids_registration_closed',
          '6–12 yosh uchun onlayn roʻyxatdan oʻtish hozircha yopiq. Darslar va Bot Arena hisobsiz ishlaydi. Hisobni ota-onangiz oʻz hisobidan yoki oʻqituvchingiz sinf orqali ochishi mumkin.',
        );
      }
      if (!b.parentEmail) throw new HttpError(400, 'parent_email_required', '13 yoshgacha roʻyxatdan oʻtish ota-ona tasdigʻi bilan: ota-ona emailini kiriting.');
      // Bolalardan shaxsiy email va taxallus so‘ralmaydi (hujjat 7.2).
      const user = await createUser(ctx, { password: b.password, ageGroup: 'kids', role: 'student', status: 'pending_parent', parentEmail: b.parentEmail });
      const token = await createConsentRequest(ctx, user.id, b.parentEmail);
      reply.code(201);
      return {
        user: publicUser(user),
        status: 'pending_parent',
        // FX-06: pochta xizmati yo‘q — «xat yuborildi» deb aldamaymiz.
        message: 'Soʻrov qabul qilindi. Ota-onangiz tasdiqlashi uchun oʻqituvchingiz yoki administrator bilan bogʻlaning.',
        ...(ctx.cfg.devExposeConsentToken ? { devConsentToken: token } : {}),
      };
    }
    if (!b.nickname) throw new HttpError(400, 'nickname_required', 'Taxallus kiriting.');
    const problem = nicknameProblem(b.nickname, b.ageGroup);
    if (problem) throw new HttpError(422, 'bad_nickname', problem);
    const user = await createUser(ctx, { nickname: b.nickname, email: b.email ?? null, password: b.password, ageGroup: b.ageGroup, role: b.role, status: 'active' });
    reply.code(201);
    return { user: publicUser(user), status: 'active', token: await ctx.tokens.sign({ sub: user.id, role: user.role, ageGroup: user.age_group }) };
  });

  app.post('/auth/login', async (req, reply) => {
    await rateLimit(ctx, ctx.rules.auth, req.ip, reply);
    const b = parse(LoginBody, req.body);
    await rateLimit(ctx, ctx.rules.loginAccount, b.login.trim().toLowerCase(), reply);
    const user = await findUserByLogin(ctx.db, b.login);
    const ok = await verifyPassword(b.password, user?.password_hash ?? (await getDummyHash()));
    if (!user || !ok) throw new HttpError(401, 'bad_credentials', 'Login yoki parol notoʻgʻri.');
    if (user.status === 'pending_parent') throw new HttpError(403, 'parent_approval_pending', 'Ota-ona tasdigʻi kutilmoqda.');
    if (user.status === 'suspended') throw new HttpError(403, 'suspended', 'Hisob toʻxtatilgan.');
    return { user: publicUser(user), token: await ctx.tokens.sign({ sub: user.id, role: user.role, ageGroup: user.age_group }) };
  });
}
