/**
 * Tanishlar Arenasi va Sinf rejimi (hujjat 6, 7.3).
 *  - Xona: 6 belgili kod (O/I/0/1 yo‘q) yoki taklif havolasi (`/join/<inviteToken>`).
 *  - Sinf: faqat o‘qituvchi yaratadi; o‘quvchi hisoblarini yaratadi (o‘qituvchi tasdig‘i), vazifa beradi,
 *    sinf ichidagi musobaqani boshlaydi va umumiy WPM/aniqlikni ko‘radi.
 */
import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { BattleSide } from '../battle/host.js';
import type { AppContext } from '../context.js';
import { generateInviteToken, generateRoomCode, normalizeRoomCode } from '../domain/roomCode.js';
import { publicTextProblem } from '../domain/nickname.js';
import { getUser, isParentOf, type UserRow } from '../domain/repo.js';
import { GateError } from '../matchmaking/service.js';
import { createUser } from './auth.routes.js';
import { HttpError, parse, rateLimit, requireUser } from './common.js';

const CreateRoom = z.object({ kind: z.enum(['friends', 'class']), name: z.string().min(1).max(60), schoolId: z.string().max(60).optional() });
const JoinRoom = z.object({ code: z.string().max(12).optional(), invite: z.string().max(64).optional() }).refine((b) => b.code || b.invite, 'code yoki invite kerak');
const StartBattle = z.object({ opponentId: z.string().uuid().optional(), playerIds: z.tuple([z.string().uuid(), z.string().uuid()]).optional() });
const CreateStudents = z.object({ count: z.number().int().min(1).max(40), ageGroup: z.enum(['kids', 'teen']) });
const CreateAssignment = z.object({
  kind: z.enum(['lesson', 'tournament']),
  lessonId: z.number().int().min(1).max(9).optional(),
  title: z.string().min(1).max(100),
  dueAt: z.string().datetime().optional(),
});

interface RoomRow {
  id: string;
  code: string;
  invite_token: string;
  owner_id: string;
  kind: 'friends' | 'class';
  name: string;
  school_id: string | null;
  closed: boolean;
}

async function memberRole(ctx: AppContext, roomId: string, userId: string): Promise<string | null> {
  const r = await ctx.db.query<{ role: string }>('SELECT role FROM room_members WHERE room_id = $1 AND user_id = $2', [roomId, userId]);
  return r.rows[0]?.role ?? null;
}

async function loadRoom(ctx: AppContext, id: string): Promise<RoomRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'not_found', 'Xona topilmadi.');
  const r = await ctx.db.query<RoomRow>('SELECT * FROM rooms WHERE id = $1', [id]);
  if (!r.rows[0]) throw new HttpError(404, 'not_found', 'Xona topilmadi.');
  return r.rows[0];
}

async function requireManager(ctx: AppContext, room: RoomRow, u: UserRow): Promise<void> {
  const role = await memberRole(ctx, room.id, u.id);
  if (role !== 'owner' && role !== 'teacher') throw new HttpError(403, 'forbidden', 'Faqat xona egasi yoki oʻqituvchi.');
}

export function roomRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/rooms', async (req, reply) => {
    const u = await requireUser(ctx, req);
    await rateLimit(ctx, ctx.rules.room, u.id, reply);
    const b = parse(CreateRoom, req.body);
    if (b.kind === 'class' && u.role !== 'teacher') throw new HttpError(403, 'teacher_only', 'Sinf xonasini faqat oʻqituvchi yaratadi.');
    const textProblem = publicTextProblem(b.name);
    if (textProblem) throw new HttpError(422, 'text_not_allowed', textProblem);
    for (let i = 0; i < 10; i++) {
      try {
        const r = await ctx.db.query<RoomRow>(
          `INSERT INTO rooms (code, invite_token, owner_id, kind, name, school_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [generateRoomCode(), generateInviteToken(), u.id, b.kind, b.name, b.kind === 'class' ? (b.schoolId ?? `t_${u.id.slice(0, 8)}`) : null],
        );
        const room = r.rows[0]!;
        await ctx.db.query(`INSERT INTO room_members (room_id, user_id, role) VALUES ($1,$2,$3)`, [room.id, u.id, b.kind === 'class' ? 'teacher' : 'owner']);
        reply.code(201);
        return { id: room.id, code: room.code, invitePath: `/join/${room.invite_token}`, kind: room.kind, name: room.name };
      } catch (e) {
        if ((e as { code?: string }).code !== '23505') throw e;
      }
    }
    throw new HttpError(500, 'internal', 'Kod yaratib boʻlmadi.');
  });

  app.post('/rooms/join', async (req, reply) => {
    const u = await requireUser(ctx, req);
    await rateLimit(ctx, ctx.rules.roomJoin, u.id, reply);
    const b = parse(JoinRoom, req.body);
    let r;
    if (b.code) {
      const code = normalizeRoomCode(b.code);
      if (!code) throw new HttpError(400, 'bad_code', 'Kod 6 belgi (O, I, 0, 1 ishlatilmaydi).');
      r = await ctx.db.query<RoomRow>('SELECT * FROM rooms WHERE code = $1', [code]);
    } else {
      r = await ctx.db.query<RoomRow>('SELECT * FROM rooms WHERE invite_token = $1', [b.invite]);
    }
    const room = r.rows[0];
    if (!room || room.closed) throw new HttpError(404, 'not_found', 'Xona topilmadi yoki yopilgan.');
    const denied = await kidsRoomPolicy(ctx, room, u);
    if (denied) {
      ctx.metrics.kidsGate.inc({ code: denied });
      ctx.log.info({ evt: 'kids.room_join_denied', roomId: room.id, userId: u.id, code: denied }, 'kids room policy');
      throw new HttpError(403, denied, denied === 'kids_room_locked'
        ? 'Bu xonaga 6–12 yoshli oʻyinchi faqat ota-onasi xonada boʻlsa (yoki xona sinf/bolalar xonasi boʻlsa) qoʻshiladi.'
        : 'Bu xonada 6–12 yoshli bolalar bor: kattalar faqat ulardan birining ota-onasi sifatida qoʻshiladi.');
    }
    await ctx.db.query(`INSERT INTO room_members (room_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [
      room.id,
      u.id,
      room.kind === 'class' ? 'student' : 'member',
    ]);
    return { id: room.id, kind: room.kind, name: room.name };
  });

  app.get<{ Params: { id: string } }>('/rooms/:id', async (req) => {
    const u = await requireUser(ctx, req);
    const room = await loadRoom(ctx, req.params.id);
    const myRole = await memberRole(ctx, room.id, u.id);
    if (!myRole) throw new HttpError(403, 'forbidden', 'Siz bu xona aʼzosi emassiz.');
    const m = await ctx.db.query<{ user_id: string; nickname: string; role: string; age_group: string }>(
      `SELECT m.user_id, u.nickname, m.role, u.age_group FROM room_members m JOIN users u ON u.id = m.user_id WHERE m.room_id = $1 ORDER BY m.joined_at`,
      [room.id],
    );
    const online = m.rows.length ? await ctx.redis.mget(...m.rows.map((x) => ctx.keys.presence(x.user_id))) : [];
    const manager = myRole === 'owner' || myRole === 'teacher';
    return {
      id: room.id,
      kind: room.kind,
      name: room.name,
      ...(manager ? { code: room.code, invitePath: `/join/${room.invite_token}` } : {}),
      members: m.rows.map((x, i) => ({ userId: x.user_id, nickname: x.nickname, role: x.role, online: online[i] !== null })),
    };
  });

  /** Xona ichida jang: a’zo o‘zi va raqibi (`opponentId`), yoki egasi/o‘qituvchi istalgan ikki a’zo (`playerIds`). */
  app.post<{ Params: { id: string } }>('/rooms/:id/battles', async (req, reply) => {
    const u = await requireUser(ctx, req);
    const room = await loadRoom(ctx, req.params.id);
    const b = parse(StartBattle, req.body);
    let pair: [string, string];
    if (b.playerIds) {
      await requireManager(ctx, room, u);
      pair = b.playerIds;
    } else if (b.opponentId) {
      if (!(await memberRole(ctx, room.id, u.id))) throw new HttpError(403, 'forbidden', 'Siz bu xona aʼzosi emassiz.');
      pair = [u.id, b.opponentId];
    } else throw new HttpError(400, 'bad_request', 'opponentId yoki playerIds kerak.');
    if (pair[0] === pair[1]) throw new HttpError(400, 'bad_request', 'Ikki xil oʻyinchi kerak.');
    for (const pid of pair) if (!(await memberRole(ctx, room.id, pid))) throw new HttpError(400, 'not_member', 'Oʻyinchi xona aʼzosi emas.');
    const matchId = await startRoomBattle(ctx, room, pair, null);
    reply.code(201);
    return { matchId };
  });

  /** O‘qituvchi o‘quvchi hisoblarini yaratadi (o‘qituvchi tasdig‘i — ota-ona emaili shart emas). Parollar faqat bir marta qaytariladi. */
  app.post<{ Params: { id: string } }>('/rooms/:id/students', async (req, reply) => {
    const u = await requireUser(ctx, req, ['teacher']);
    const room = await loadRoom(ctx, req.params.id);
    if (room.kind !== 'class') throw new HttpError(400, 'not_class', 'Faqat sinf xonasi uchun.');
    await requireManager(ctx, room, u);
    const b = parse(CreateStudents, req.body);
    const out: { userId: string; nickname: string; password: string }[] = [];
    for (let i = 0; i < b.count; i++) {
      const password = randomBytes(6).toString('base64url');
      const s = await createUser(ctx, {
        ...(b.ageGroup === 'teen' ? { nickname: `oquvchi_${randomBytes(3).toString('hex')}` } : {}),
        password,
        ageGroup: b.ageGroup,
        role: 'student',
        status: 'active',
      });
      await ctx.db.query(`INSERT INTO room_members (room_id, user_id, role) VALUES ($1,$2,'student')`, [room.id, s.id]);
      out.push({ userId: s.id, nickname: s.nickname, password });
    }
    reply.code(201);
    return { students: out };
  });

  app.post<{ Params: { id: string } }>('/rooms/:id/assignments', async (req, reply) => {
    const u = await requireUser(ctx, req, ['teacher']);
    const room = await loadRoom(ctx, req.params.id);
    await requireManager(ctx, room, u);
    const b = parse(CreateAssignment, req.body);
    if (b.kind === 'lesson' && !b.lessonId) throw new HttpError(400, 'lesson_required', 'lessonId kerak.');
    const titleProblem = publicTextProblem(b.title);
    if (titleProblem) throw new HttpError(422, 'text_not_allowed', titleProblem);
    const r = await ctx.db.query(
      `INSERT INTO assignments (room_id, kind, lesson_id, title, created_by, due_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, kind, lesson_id, title, due_at`,
      [room.id, b.kind, b.lessonId ?? null, b.title, u.id, b.dueAt ?? null],
    );
    reply.code(201);
    return r.rows[0];
  });

  /** Sinf ichidagi musobaqa: onlayn o‘quvchilar juftlanadi (toq qolgani «bye»). */
  app.post<{ Params: { id: string } }>('/rooms/:id/tournament', async (req, reply) => {
    const u = await requireUser(ctx, req, ['teacher']);
    const room = await loadRoom(ctx, req.params.id);
    if (room.kind !== 'class') throw new HttpError(400, 'not_class', 'Faqat sinf xonasi uchun.');
    await requireManager(ctx, room, u);
    const title = parse(z.object({ title: z.string().min(1).max(100).default('Sinf musobaqasi') }), req.body ?? {}).title;
    const titleProblem = publicTextProblem(title);
    if (titleProblem) throw new HttpError(422, 'text_not_allowed', titleProblem);
    const a = await ctx.db.query<{ id: string }>(
      `INSERT INTO assignments (room_id, kind, title, created_by) VALUES ($1,'tournament',$2,$3) RETURNING id`,
      [room.id, title, u.id],
    );
    const st = await ctx.db.query<{ user_id: string }>(`SELECT user_id FROM room_members WHERE room_id = $1 AND role = 'student'`, [room.id]);
    const ids = st.rows.map((r) => r.user_id);
    const pres = ids.length ? await ctx.redis.mget(...ids.map((id) => ctx.keys.presence(id))) : [];
    const online: string[] = [];
    for (let i = 0; i < ids.length; i++) if (pres[i] && !(await ctx.battles.activeMatchOf(ids[i]!))) online.push(ids[i]!);
    // Aralashtirish
    for (let i = online.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [online[i], online[j]] = [online[j]!, online[i]!];
    }
    const matches: { matchId: string; players: [string, string] }[] = [];
    const skipped: { userId: string; reason: string }[] = [];
    for (let i = 0; i + 1 < online.length; i += 2) {
      const pair: [string, string] = [online[i]!, online[i + 1]!];
      try {
        matches.push({ matchId: await startRoomBattle(ctx, room, pair, a.rows[0]!.id), players: pair });
      } catch (e) {
        if (e instanceof HttpError) for (const p of pair) skipped.push({ userId: p, reason: e.code });
        else throw e;
      }
    }
    if (online.length % 2 === 1) skipped.push({ userId: online[online.length - 1]!, reason: 'bye' });
    reply.code(201);
    return { assignmentId: a.rows[0]!.id, matches, skipped, offline: ids.filter((id) => !online.includes(id)) };
  });

  /** Sinf natijalari: har bir o‘quvchining janglari, o‘rtacha sof WPM va aniqligi, dars yulduzlari. */
  app.get<{ Params: { id: string } }>('/rooms/:id/results', async (req) => {
    const u = await requireUser(ctx, req);
    const room = await loadRoom(ctx, req.params.id);
    await requireManager(ctx, room, u);
    const r = await ctx.db.query(
      `SELECT m.user_id, u.nickname, m.role,
              count(mp.match_id)::int AS battles,
              count(*) FILTER (WHERE mp.result = 'win')::int AS wins,
              round(avg(mp.net_wpm)::numeric, 1) AS avg_net_wpm,
              round(avg(mp.accuracy)::numeric, 1) AS avg_accuracy,
              (SELECT coalesce(sum(stars), 0)::int FROM lesson_progress lp WHERE lp.user_id = m.user_id) AS lesson_stars
         FROM room_members m JOIN users u ON u.id = m.user_id
         LEFT JOIN match_players mp ON mp.user_id = m.user_id
              AND mp.match_id IN (SELECT id FROM matches WHERE room_id = $1 AND status = 'ended')
        WHERE m.room_id = $1 AND m.role IN ('student', 'member')
        GROUP BY m.user_id, u.nickname, m.role ORDER BY avg_net_wpm DESC NULLS LAST`,
      [room.id],
    );
    const agg = await ctx.db.query(
      `SELECT round(avg(mp.net_wpm)::numeric, 1) AS avg_net_wpm, round(avg(mp.accuracy)::numeric, 1) AS avg_accuracy, count(DISTINCT m.id)::int AS battles
         FROM matches m JOIN match_players mp ON mp.match_id = m.id WHERE m.room_id = $1 AND m.status = 'ended' AND mp.user_id IS NOT NULL`,
      [room.id],
    );
    const asg = await ctx.db.query(
      `SELECT a.id, a.kind, a.title, a.lesson_id, a.due_at,
              (SELECT count(*)::int FROM room_members rm JOIN lesson_progress lp ON lp.user_id = rm.user_id AND lp.lesson_id = a.lesson_id AND lp.stars > 0
                WHERE rm.room_id = a.room_id AND rm.role = 'student') AS completed
         FROM assignments a WHERE a.room_id = $1 ORDER BY a.created_at DESC`,
      [room.id],
    );
    return { room: { id: room.id, name: room.name, kind: room.kind }, summary: agg.rows[0], students: r.rows, assignments: asg.rows };
  });

  app.delete<{ Params: { id: string; userId: string } }>('/rooms/:id/members/:userId', async (req) => {
    const u = await requireUser(ctx, req);
    const room = await loadRoom(ctx, req.params.id);
    if (req.params.userId !== u.id) await requireManager(ctx, room, u);
    await ctx.db.query(`DELETE FROM room_members WHERE room_id = $1 AND user_id = $2 AND role NOT IN ('owner', 'teacher')`, [room.id, req.params.userId]);
    return { ok: true };
  });
}

/**
 * Bolalar (6–12) va Tanishlar xonasi siyosati (v1.0 audit). Xona kodi tashqarida tarqalishi mumkin —
 * begona katta yoshli bola bilan bir xonaga tushmasligi kerak:
 *  - Sinf xonasi (o‘qituvchi): ruxsat (o‘qituvchi hisobini tasdiqlash — alohida qoldiq xavf, hisobotda).
 *  - Bola Tanishlar xonasiga: egasi bola bo‘lsa yoki bolaning OTA-ONASI shu xonada bo‘lsa.
 *  - Katta yoshli (teen/pro) bola bor Tanishlar xonasiga: faqat shu bolalardan birining ota-onasi sifatida.
 */
async function kidsRoomPolicy(ctx: AppContext, room: RoomRow, u: UserRow): Promise<'kids_room_locked' | 'kids_room_adults_locked' | null> {
  if (room.kind === 'class') return null;
  const members = await ctx.db.query<{ user_id: string; age_group: string }>(
    `SELECT m.user_id, u.age_group FROM room_members m JOIN users u ON u.id = m.user_id WHERE m.room_id = $1`,
    [room.id],
  );
  if (members.rows.some((m) => m.user_id === u.id)) return null; // allaqachon a’zo
  const kids = members.rows.filter((m) => m.age_group === 'kids').map((m) => m.user_id);
  if (u.age_group === 'kids') {
    const owner = await getUser(ctx.db, room.owner_id);
    if (owner?.age_group === 'kids') {
      // Bolalar xonasi: unda bola bo‘lmagan a’zolar faqat ota-onalar (quyidagi qoida) — xavfsiz.
      return null;
    }
    for (const m of members.rows) if (await isParentOf(ctx.db, m.user_id, u.id)) return null;
    return 'kids_room_locked';
  }
  if (kids.length === 0) return null;
  for (const k of kids) if (await isParentOf(ctx.db, u.id, k)) return null;
  // Ota-onalar uyushtirgan xona: boshqa oila ota-onasi (bog‘langan farzandi bor) qo‘shila oladi,
  // so‘ng uning farzandi ham kiradi. Qoldiq xavf: «parent» roli o‘zi tanlanadi (hisobotda).
  if (u.role === 'parent' && (await ctx.db.query('SELECT 1 FROM parent_links WHERE parent_id = $1 LIMIT 1', [u.id])).rowCount) {
    const owner = await getUser(ctx.db, room.owner_id);
    if (owner?.role === 'parent') return null;
  }
  return 'kids_room_adults_locked';
}

async function startRoomBattle(ctx: AppContext, room: RoomRow, pair: [string, string], assignmentId: string | null): Promise<string> {
  const sides: BattleSide[] = [];
  for (const id of pair) {
    const user = await getUser(ctx.db, id);
    if (!user) throw new HttpError(404, 'not_found', 'Oʻyinchi topilmadi.');
    try {
      await ctx.mm.assertCanPlay(user);
    } catch (e) {
      if (e instanceof GateError) throw new HttpError(409, e.code, `${user.nickname}: ${e.message}`);
      throw e;
    }
    await ctx.mm.leave(id);
    sides.push(await ctx.mm.humanSide(id));
  }
  const host = await ctx.battles.createMatch({
    arena: room.kind === 'class' ? 'class' : 'friends',
    sides: sides as [BattleSide, BattleSide],
    roomId: room.id,
    assignmentId,
    poolKey: room.kind === 'class' ? `school:${room.school_id}:class:${room.id}` : null,
  });
  return host.matchId;
}
