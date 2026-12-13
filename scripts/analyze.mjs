import { config } from '../src/lib/config.mjs';
import { initDb, db, startRunLog, finishRunLog } from '../src/lib/db.mjs';
import { analyzeSkill, estimateCost } from '../src/lib/llm.mjs';

const MOCK = process.argv.includes('--mock');
const LIMIT = (() => {
  const i = process.argv.indexOf('--limit');
  return i >= 0 ? Number(process.argv[i + 1]) : 100;
})();
const FORCE = process.argv.includes('--force');

const MOCK_RESULT = {
  summary: {
    one_liner: '短剧剧本创作与分镜生成，支持即梦/Seedance 视频 prompt',
    capabilities: JSON.stringify(['剧本大纲', '分镜生成', '视频prompt']),
    tools_used: JSON.stringify(['即梦', 'Seedance']),
    content_type: '剧本',
    skill_quality: 4,
  },
  tokensIn: 600,
  tokensOut: 120,
};

await initDb();
if (!MOCK && !config.llm.apiKey) {
  console.error('未配置 LLM_API_KEY。请用 .env 配置，或用 npm run analyze -- --mock 验证链路。');
  process.exit(1);
}

// 分析对象：聚合结果。优先分析领域相关、stars 高的；内容 hash 变才需要重跑
const rows = await db.execute({
  sql: `SELECT id, name, description, content_hash, analyzed_at FROM catalog_items
        WHERE 1=1 ${FORCE ? '' : 'AND analyzed_at IS NULL'}
        ORDER BY stars DESC LIMIT ?`,
  args: [LIMIT],
});

const logId = await startRunLog('analyze');
const stats = { items_new: 0, items_upd: 0, items_seen: rows.rows.length, errors: 0, cost: 0 };
console.log(`=== LLM 分析 ${MOCK ? '[MOCK]' : ''} (log #${logId})，待分析 ${rows.rows.length} 条 ===`);

for (const row of rows.rows) {
  try {
    const { summary, tokensIn, tokensOut } = MOCK
      ? MOCK_RESULT
      : await analyzeSkill({ name: row.name, content: row.description || '' });
    await db.execute({
      sql: `UPDATE catalog_items SET one_liner=?, capabilities=?, tools_used=?, content_type=?,
            skill_quality=?, analyzed_at=datetime('now') WHERE id=?`,
      args: [summary.one_liner, summary.capabilities, summary.tools_used,
             summary.content_type, summary.skill_quality, row.id],
    });
    stats.items_new++;
    stats.cost += estimateCost(tokensIn, tokensOut);
    console.log(`  ok   ${row.name} → ${summary.one_liner}`);
  } catch (e) {
    stats.errors++;
    console.error(`  fail ${row.name}: ${e.message}`);
  }
}

await finishRunLog(logId, stats, stats.errors ? 'partial' : 'success', `LLM 花费约 ¥${stats.cost.toFixed(4)}`);
console.log('\n=== 分析完成 ===', { 分析: stats.items_new, 失败: stats.errors, 花费: `¥${stats.cost.toFixed(4)}` });
