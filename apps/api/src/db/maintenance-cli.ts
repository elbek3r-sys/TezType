/** `npm run maintenance -w @teztype/api` — tozalashni qo‘lda (yoki cron/k8s CronJob dan) ishga tushirish. */
import { buildApp } from '../app.js';

const app = await buildApp({ loops: { battles: false, matchmaking: false, maintenance: false } });
try {
  const r = await app.maintenance.run();
  console.log(JSON.stringify(r));
} finally {
  await app.close();
}
