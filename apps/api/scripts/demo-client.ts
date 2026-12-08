/**
 * Kichik test mijozi: ro‘yxatdan o‘tadi, Bot Arenada (1-daraja) jang qiladi va hodisalarni chiqaradi.
 *
 *   API_URL=http://localhost:3000 npm run demo -w @teztype/api
 *
 * apps/web shu oqimni takrorlaydi: REST (token) → WS HELLO → BOT_BATTLE/QUEUE_JOIN → KEYS paketlari → BATTLE_EVENTS.
 */
import { TezTypeClient, type ServerMessage } from '@teztype/protocol';
import type { BattleState } from '@teztype/core';

const API = process.env.API_URL ?? 'http://localhost:3000';
const WS = API.replace(/^http/, 'ws') + '/ws';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function post(path: string, body: unknown, token?: string) {
  const r = await fetch(API + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${path}: ${JSON.stringify(j)}`);
  return j;
}

const nickname = `demo_${Math.random().toString(36).slice(2, 8).replace(/\d/g, 'x')}`;
const reg = await post('/auth/register', { nickname, password: 'demo-parol-123', ageGroup: 'pro' });
console.log(`✓ roʻyxatdan oʻtildi: ${nickname}`);

const c = new TezTypeClient({ url: WS, token: reg.token, batchMs: 60 });
c.on((m: ServerMessage) => {
  if (m.type === 'BATTLE_EVENTS') {
    for (const e of m.events) if (e.type !== 'KEY_CHECK' && e.type !== 'SHADOW_UPDATE') console.log(`  [${e.t} ms] ${e.type}`, 'ownerId' in e ? `→ ${e.ownerId}` : '');
  } else if (m.type !== 'PING' && m.type !== 'KEYS_ACK') console.log('←', m.type, m.type === 'ERROR' ? m.message : '');
});
const welcome = await c.connect();
console.log(`✓ WS ulandi, server vaqti ${new Date(welcome.serverTime).toISOString()}`);

c.send({ type: 'BOT_BATTLE', level: 1 });
const found = await c.waitFor('MATCH_FOUND', undefined, 10_000);
console.log(`✓ raqib: ${found.opponent.nickname} (${found.startsInMs} ms dan keyin)`);
const start = await c.waitFor('BATTLE_START', undefined, 10_000);
const me = start.you;

// Holatni hodisalardan kuzatamiz (qatlamlar), hujumda raqibning birinchi tirik so‘zini yozamiz.
const opp = start.view.players.find((p) => p.id !== me)! as BattleState['players'][number];
const layers = opp.words.map((w) => w.layers);
c.on((m) => {
  if (m.type !== 'BATTLE_EVENTS') return;
  for (const e of m.events) if (e.type === 'LAYER_CHANGE' && e.ownerId === opp.id) layers[e.wordIndex] = e.layers;
});
let ended = false;
void c.waitFor('BATTLE_RESULT', undefined, 10 * 60_000).then((r) => {
  ended = true;
  console.log(`✓ jang tugadi: gʻolib ${r.result.winnerId === me ? 'SIZ' : r.result.winnerId ?? 'durang'} (${r.result.reason})`);
  for (const p of r.result.players) console.log(`   ${p.playerId}: ${p.netWpm} sof WPM, ${p.accuracy}% aniqlik, ${p.aliveWords} tirik soʻz`);
  c.close();
  process.exit(0);
});
while (!ended) {
  const idx = layers.findIndex((l) => l > 0);
  if (idx < 0) break;
  for (const ch of opp.words[idx]!.text) {
    c.key(start.matchId, ch);
    await sleep(110 + Math.random() * 90);
  }
  c.flush();
  await sleep(150);
}
