import { loadConfig } from '../config.js';
import { migrate } from './migrate.js';
import { createPool } from './pool.js';
import { seed } from './seed.js';

const cfg = loadConfig();
const db = createPool(cfg.databaseUrl);
const applied = await migrate(db);
console.log(applied.length ? `Qo‘llandi: ${applied.join(', ')}` : 'Yangi migratsiya yo‘q.');
if (process.argv.includes('--seed')) console.log(await seed(db));
await db.end();
