import { initDb } from '../src/lib/db.mjs';
import { config } from '../src/lib/config.mjs';

await initDb();
console.log('数据库已初始化:', config.databaseUrl);
