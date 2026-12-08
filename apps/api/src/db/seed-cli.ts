import { loadConfig } from '../config.js';
import { createPool } from './pool.js';
import { seed } from './seed.js';

const db = createPool(loadConfig().databaseUrl);
console.log(await seed(db));
await db.end();
