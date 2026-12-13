import { initDb, upsertCatalogItem, startRunLog, finishRunLog } from '../src/lib/db.mjs';
import { aggregateSearch } from '../src/lib/connectors/index.mjs';
import { watchRepos, ensureSeeded } from '../src/lib/connectors/github-watch.mjs';
import { SEARCH_QUERIES } from '../src/lib/sources.mjs';
import { clusterByKey, DOMAIN } from '../src/lib/domain.mjs';
import { config } from '../src/lib/config.mjs';

const MODE = process.argv.find((a) => a.startsWith('--mode='))?.split('=')[1] || 'all';
const LIMIT = (() => {
  const i = process.argv.indexOf('--limit');
  return i >= 0 ? Number(process.argv[i + 1]) : config.aggregate.resultLimit;
})();
/**
 * 查询词来源（v3）：
 *   --q=xxx                     单个词
 *   --clusters=audio,post,...   用领域包里这几个簇的检索式（补空簇用）
 *   默认                         sources.mjs 的 17 个短剧采集词
 */
const CLUSTERS = (() => {
  const a = process.argv.find((x) => x.startsWith('--clusters='));
  return a ? a.split('=')[1].split(',').map((x) => x.trim()).filter(Boolean) : null;
})();

const QUERIES = (() => {
  const eq = process.argv.find((a) => a.startsWith('--q='));
  if (eq) return [eq.slice(4)];
  const i = process.argv.indexOf('--q');
  if (i >= 0) return [process.argv[i + 1]];
  if (CLUSTERS) {
    const out = [];
    for (const key of CLUSTERS) {
      const c = clusterByKey(key);
      if (!c) { console.warn(`  ! 未知簇：${key}（可选：${DOMAIN.clusters.map((x) => x.key).join(',')}）`); continue; }
      for (const q of c.queries) if (!out.includes(q)) out.push(q);
    }
    return out;
  }
  return SEARCH_QUERIES;
})();

await initDb();

/* ---------- 聚合搜索 ---------- */
async function runAggregate() {
  const logId = await startRunLog('aggregate');
  const stats = { items_new: 0, items_upd: 0, items_seen: 0, items_raw: 0, errors: 0 };
  const allErrors = [];
  console.log(`=== 聚合搜索：${QUERIES.length} 个查询词 × 各平台 (limit=${LIMIT}) ===`);
  for (const q of QUERIES) {
    console.log(`\n[查询] ${q}`);
    const { results, errors, raw } = await aggregateSearch(q, LIMIT);
    allErrors.push(...errors);
    stats.errors += errors.length;
    stats.items_raw += raw || 0;
    for (const item of results) {
      stats.items_seen++;
      const r = await upsertCatalogItem(item);
      if (r === 'inserted') stats.items_new++;
      else if (r === 'updated') stats.items_upd++;
    }
  }
  await finishRunLog(logId, stats, stats.errors ? 'partial' : 'success',
    `原始 ${stats.items_raw} 条，领域相关 ${stats.items_seen} 条` + (allErrors.length ? ' | ' + allErrors.slice(0, 10).join(' | ') : ''));
  return stats;
}

/* ---------- 仓库监控 ---------- */
async function runWatch() {
  await ensureSeeded();
  const logId = await startRunLog('watch');
  console.log(`\n=== GitHub awesome 仓库监控（最多 ${config.watch.maxReposPerRun} 个）===`);
  const stats = await watchRepos();
  await finishRunLog(logId, {
    items_new: stats.items_new, items_upd: stats.items_upd,
    items_seen: stats.items_seen, errors: stats.errors,
  }, stats.errors ? 'partial' : 'success', `检查仓库 ${stats.repos_checked} 个，领域相关条目 ${stats.relevant} 条`);
  return stats;
}

let aggStats = null, watchStats = null;
if (MODE === 'all' || MODE === 'aggregate') aggStats = await runAggregate();
if (MODE === 'all' || MODE === 'watch') watchStats = await runWatch();

console.log('\n=== 完成 ===');
if (aggStats) console.log('聚合搜索:', aggStats);
if (watchStats) console.log('仓库监控:', { 仓库: watchStats.repos_checked, 相关条目: watchStats.relevant, 新增: watchStats.items_new, 错误: watchStats.errors });
