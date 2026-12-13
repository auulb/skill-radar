/**
 * 英文残留审计：零 token，不调用任何模型。
 *
 * 为什么需要这个脚本：v0.06 的 weekly-refresh 里 translate 步骤是 continue-on-error: true，
 * 而仓库连 LLM_API_KEY 这个 secret 都没配 → 该步骤每次都失败、Actions 每次都显示绿勾，
 * 库里的英文躺了一个月没人发现。审计步骤是唯一能让这种「假绿」显形的机制。
 *
 * 判定统一走 translate-rule.mjs 的 needsZh()，和 translate.mjs 同源，
 * 不会出现「脚本认为翻了、审计认为还欠着」的分裂。
 *
 * 输出最后一行固定为 RESIDUAL=<n>，供 workflow grep；进程始终 exit 0（审计不该阻断发表）。
 */
import { initDb, db } from '../src/lib/db.mjs';
import { needsZh } from '../src/lib/translate-rule.mjs';

await initDb();

const TABLES = [
  {
    name: 'catalog_items',
    label: '平台快照（搜索结果卡片）',
    sql: "SELECT description FROM catalog_items WHERE description IS NOT NULL AND description != '' AND description_zh IS NULL",
    total: "SELECT COUNT(*) AS n FROM catalog_items WHERE description IS NOT NULL AND description != ''",
  },
  {
    name: 'repo_skills',
    label: '合集清单条目',
    sql: "SELECT description FROM repo_skills WHERE description IS NOT NULL AND description != '' AND description_zh IS NULL",
    total: "SELECT COUNT(*) AS n FROM repo_skills WHERE description IS NOT NULL AND description != ''",
  },
  {
    name: 'github_repos',
    label: '仓库说明',
    sql: "SELECT description FROM github_repos WHERE description IS NOT NULL AND description != '' AND description_zh IS NULL",
    total: "SELECT COUNT(*) AS n FROM github_repos WHERE description IS NOT NULL AND description != ''",
  },
];

let residual = 0;
const lines = [];

for (const t of TABLES) {
  const rows = (await db.execute(t.sql)).rows;
  const lack = rows.filter((r) => needsZh(r.description));      // 该翻却没译文的
  const total = Number((await db.execute(t.total)).rows[0]?.n || 0);
  residual += lack.length;
  const pct = total ? ((total - lack.length) / total * 100).toFixed(1) : '100.0';
  lines.push(`${t.label}（${t.name}）：${total} 条，中文覆盖 ${pct}%，待翻 ${lack.length}`);
  if (lack.length) {
    for (const r of lack.slice(0, 2)) {
      lines.push(`    · ${String(r.description).replace(/\s+/g, ' ').slice(0, 70)}`);
    }
  }
}

console.log('=== 中文覆盖率审计 ===');
for (const l of lines) console.log(l);
console.log('');
console.log(residual === 0
  ? '✅ 无英文残留'
  : `⚠️ 英文残留 ${residual} 条（下周 weekly-refresh 会自动续翻；若持续不为 0，先查 LLM_API_KEY secret）`);
console.log(`RESIDUAL=${residual}`);
