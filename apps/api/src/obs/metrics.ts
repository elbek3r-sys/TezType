/**
 * Prometheus metrikalari (hujjat 8.1 «monitoring»). `GET /metrics` (METRICS_TOKEN bilan himoyalangan).
 *
 * Har bir `buildApp()` o‘z registriga ega (testlarda bir nechta ilova bir jarayonda).
 * Nomlar `teztype_` prefiksi bilan; yorliqlar (label) kam kardinallikda: arena, sabab, hovuz turi.
 */
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';

export type Metrics = ReturnType<typeof createMetrics>;

export function createMetrics(opts: { defaultMetrics?: boolean } = {}) {
  const registry = new Registry();
  if (opts.defaultMetrics) collectDefaultMetrics({ register: registry, prefix: 'teztype_' });
  const r = { registers: [registry] };

  return {
    registry,
    // ── WebSocket ──
    wsConnections: new Gauge({ name: 'teztype_ws_connections', help: 'Shu instansdagi ochiq WebSocket ulanishlari', ...r }),
    wsRtt: new Histogram({
      name: 'teztype_ws_rtt_ms',
      help: 'WebSocket RTT (ms): jang oldidagi ping va heartbeat',
      labelNames: ['kind'] as const,
      buckets: [10, 25, 50, 75, 100, 150, 200, 250, 350, 500, 1000, 2000],
      ...r,
    }),
    wsRejected: new Counter({ name: 'teztype_ws_rejected_total', help: 'Rad etilgan WS ulanish/xabarlar', labelNames: ['reason'] as const, ...r }),
    // ── Jang ──
    battlesActive: new Gauge({ name: 'teztype_battles_active', help: 'Shu instans yurgizayotgan janglar', ...r }),
    battlesStarted: new Counter({ name: 'teztype_battles_started_total', help: 'Boshlangan janglar', labelNames: ['arena'] as const, ...r }),
    battlesEnded: new Counter({ name: 'teztype_battles_ended_total', help: 'Tugagan janglar (end_reason: all_words_lost|timeout|disconnect|double_disconnect)', labelNames: ['arena', 'reason'] as const, ...r }),
    battleDuration: new Histogram({
      name: 'teztype_battle_duration_seconds',
      help: 'Jang davomiyligi (s)',
      labelNames: ['arena'] as const,
      buckets: [15, 30, 60, 90, 120, 150, 180, 240, 300, 450, 600, 900],
      ...r,
    }),
    disconnects: new Counter({ name: 'teztype_battle_disconnects_total', help: 'Jang paytidagi uzilishlar (15 s qayta ulanish taymeri boshlandi)', labelNames: ['arena'] as const, ...r }),
    reconnects: new Counter({ name: 'teztype_battle_reconnects_total', help: '15 s ichida qayta ulanishlar', labelNames: ['arena'] as const, ...r }),
    battlesAdopted: new Counter({ name: 'teztype_battles_adopted_total', help: 'Boshqa instans snapshotidan olingan janglar', labelNames: ['via'] as const, ...r }),
    battlesRecovered: new Counter({ name: 'teztype_battles_recovered_total', help: 'Tiklab bo‘lmagan (snapshotsiz) janglar bekor qilindi', ...r }),
    redisErrors: new Counter({ name: 'teztype_redis_errors_total', help: 'ioredis mijoz xatolari (ulanish uzilishi va h.k.)', labelNames: ['client'] as const, ...r }),
    inputRejected: new Counter({ name: 'teztype_input_rejected_total', help: 'Rad etilgan jang kirishlari', labelNames: ['reason'] as const, ...r }),
    // ── Matchmaking ──
    queueSize: new Gauge({ name: 'teztype_mm_queue_size', help: 'Navbatdagi o‘yinchilar (lider instans)', labelNames: ['pool'] as const, ...r }),
    queueWait: new Histogram({
      name: 'teztype_mm_wait_seconds',
      help: 'Navbatda kutish (s) — natija bo‘yicha: match | bot_offer',
      labelNames: ['pool', 'outcome'] as const,
      buckets: [1, 2, 5, 10, 15, 20, 25, 30, 35, 45, 60, 120],
      ...r,
    }),
    botFallback: new Counter({ name: 'teztype_mm_bot_offers_total', help: 'Bot takliflari (sabab bo‘yicha)', labelNames: ['reason'] as const, ...r }),
    matchesMade: new Counter({ name: 'teztype_mm_matches_total', help: 'Odam–odam juftliklari', labelNames: ['pool'] as const, ...r }),
    matchGate: new Counter({ name: 'teztype_mm_gate_rejected_total', help: 'Juftlik paytida qayta tekshiruvdan o‘tmagan o‘yinchilar', labelNames: ['reason'] as const, ...r }),
    // ── Reyting / kalibratsiya ──
    ratingDelta: new Histogram({
      name: 'teztype_rating_mb_delta',
      help: 'Reytingli jangdagi MB o‘zgarishi',
      labelNames: ['result'] as const,
      buckets: [-80, -40, -20, -10, -5, 0, 5, 10, 20, 40, 80],
      ...r,
    }),
    ratingEvents: new Counter({ name: 'teztype_rating_events_total', help: 'poor_match | capped | protected | recalibration', labelNames: ['kind'] as const, ...r }),
    // ── Anti-cheat ──
    anticheatFlags: new Counter({ name: 'teztype_anticheat_flags_total', help: 'Anti-cheat belgilari (sabab bo‘yicha)', labelNames: ['reason'] as const, ...r }),
    anticheatLive: new Counter({ name: 'teztype_anticheat_live_total', help: 'Jang paytida aniqlangan shubha (jonli izolyatsiya)', labelNames: ['reason'] as const, ...r }),
    // ── HTTP ──
    httpRequests: new Counter({ name: 'teztype_http_requests_total', help: 'REST so‘rovlar', labelNames: ['route', 'status'] as const, ...r }),
    httpDuration: new Histogram({
      name: 'teztype_http_duration_seconds',
      help: 'REST javob vaqti',
      labelNames: ['route'] as const,
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
      ...r,
    }),
    kidsGate: new Counter({ name: 'teztype_kids_gate_total', help: 'Bolalar himoyasi bloklari (kod bo‘yicha)', labelNames: ['code'] as const, ...r }),
  };
}
