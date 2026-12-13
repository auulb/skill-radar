/**
 * 压缩数据库：反复 UPSERT 会留下空洞页，VACUUM 后文件明显更小。
 * 每天提交 data/skills.db 进 git，文件越小，仓库历史膨胀越慢。
 */
import { db } from '../src/lib/db.mjs';

const before = (await db.execute("SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()")).rows[0]?.bytes || 0;
await db.execute('VACUUM');
const after = (await db.execute("SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()")).rows[0]?.bytes || 0;
await db.execute('ANALYZE');
const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;
console.log(`VACUUM 完成：${mb(Number(before))} → ${mb(Number(after))}`);
