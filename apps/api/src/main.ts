import { buildApp } from './app.js';

const app = await buildApp();
await app.http.listen({ port: app.ctx.cfg.port, host: app.ctx.cfg.host });
app.http.log.info({ evt: 'startup', port: app.ctx.cfg.port }, `TezType API: http://${app.ctx.cfg.host}:${app.ctx.cfg.port} (ws: /ws)`);

/** Load balancer readiness 503 ni ko‘rishi uchun kutish (ms). */
const DRAIN_DELAY_MS = Number(process.env.DRAIN_DELAY_MS ?? 2000);
let stopping = false;

async function shutdown(sig: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  app.http.log.info({ evt: 'shutdown', sig }, 'shutting down: drain → snapshot → release battles');
  // Majburiy chiqish: yopilish osilib qolsa ham konteyner to‘xtaydi (snapshotlar har 1 s yoziladi).
  const force = setTimeout(() => {
    app.http.log.error({ evt: 'shutdown_timeout' }, 'forced exit');
    process.exit(1);
  }, app.ctx.cfg.shutdownTimeoutMs + DRAIN_DELAY_MS);
  force.unref();
  app.drain();
  await new Promise((r) => setTimeout(r, DRAIN_DELAY_MS));
  await app.close();
  process.exit(0);
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => void shutdown(sig));
process.on('unhandledRejection', (err) => app.http.log.error({ err, evt: 'unhandled_rejection' }, 'unhandled rejection'));
