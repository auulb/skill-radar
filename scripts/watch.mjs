/**
 * 每日拉取：只对「Skill 聚合榜」里的仓库做（v3 决策）
 *
 * 为什么限定在聚合榜：
 *   一个 awesome 合集 / 榜单型仓库，它的 README 本身就是一份 skill 清单，
 *   拉它一次等于白拿几十上百条 skill 线索。而单体技能仓的 README 只有一个 skill，
 *   拉它的成本收益不成立（v3.0 已实测：全量 README 解析只落了 12 条）。
 *
 * 用法：
 *   npm run watch              # 聚合榜仓库 → 拉 README → 解析清单落库
 *   npm run watch -- --relevant  # 只保留短剧领域相关的条目
 *   npm run watch -- --limit=50
 */
import { initDb, db, startRunLog, finishRunLog, seedWatchRepos } from '../src/lib/db.mjs';
import { watchRepos } from '../src/lib/connectors/github-watch.mjs';

const arg = (n, d = null) => {
  const hit = process.argv.find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.split('=')[1] : (process.argv.includes(`--${n}`) ? true : d);
};
const LIMIT = Number(arg('limit', 400));
const ONLY_RELEVANT = arg('relevant', false) === true;

await initDb();
const logId = await startRunLog('watch');

/* 1. 聚合榜仓库（awesome 合集 + 聚合跟踪）灌进监控清单，其余一律停用。
      注意：注册清单要全量，--limit 只限制「这一轮实际拉几个」，否则会把大部分聚合仓漏在门外。 */
const agg = (await db.execute({
  sql: `SELECT full_name, owner, repo, stars, role FROM github_repos
        WHERE role IN ('awesome','tracker') ORDER BY stars DESC LIMIT 500`,
  args: [],
})).rows;

const seeded = await seedWatchRepos(agg.map((r) => ({
  owner: r.owner, repo: r.repo, stars: r.stars || 0, grp: r.role, note: '聚合榜自动纳入每日拉取',
})));
await db.execute({
  sql: `UPDATE watch_repos SET enabled = 0
        WHERE (owner || '/' || repo) NOT IN (
          SELECT full_name FROM github_repos WHERE role IN ('awesome','tracker')
        )`,
});
await db.execute("UPDATE watch_repos SET enabled = 1 WHERE (owner || '/' || repo) IN (SELECT full_name FROM github_repos WHERE role IN ('awesome','tracker'))");

console.log(`聚合榜仓库 ${agg.length} 个（新纳入监控清单 ${seeded} 个），非聚合仓库已停用监控`);

/* 2. 拉 README → 解析 → 落 repo_skills */
const stats = await watchRepos({ limit: LIMIT, onlyRelevant: ONLY_RELEVANT });

await finishRunLog(logId, stats, stats.errors ? 'partial' : 'success',
  `聚合榜 ${agg.length} 个仓库 · 解析条目 ${stats.items_seen} · 相关 ${stats.relevant} · 错误 ${stats.errors}`);
console.log('\n=== 完成 ===', JSON.stringify(stats));
