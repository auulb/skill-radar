/**
 * GitHub 仓库池建设：种子清单 + API 自动发现 + Trending / Githot 趋势 + 星标快照
 *
 * 用法：
 *   node scripts/discover.mjs                 # 全流程
 *   node scripts/discover.mjs --skip-snapshot # 只做发现和趋势，不逐个抓 star
 *   node scripts/discover.mjs --days=7        # githot 回补最近 7 天
 */
import {
  initDb, startRunLog, finishRunLog, upsertGithubRepo, recordStarsSnapshot,
  recordTrending, listGithubRepos,
} from '../src/lib/db.mjs';
import { seedWatchRepos, db } from '../src/lib/db.mjs';
import { WATCH_REPOS } from '../src/lib/sources.mjs';
import { DISCOVERY_QUERIES, VERTICAL_QUERIES, classifyRepo } from '../src/lib/platforms.mjs';
import { request, sleep } from '../src/lib/github.mjs';
import { fetchTrending, fetchGithotDaily } from '../src/lib/connectors/github-trending.mjs';

const arg = (name, fallback = null) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=')[1] : (process.argv.includes(`--${name}`) ? true : fallback);
};
const SKIP_SNAPSHOT = arg('skip-snapshot', false) === true;
const DAYS = Number(arg('days', 3));

const log = (...a) => console.log(...a);
const isoDay = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);

/** 判断一个仓库是否值得进池：名字/描述/topics 里有 skill 语义 */
function looksLikeSkillRepo(r) {
  const hay = `${r.name || ''} ${r.description || ''} ${(r.topics || []).join(' ')}`.toLowerCase();
  if (!/skill|agent|claude|codex|openclaw|prompt/.test(hay)) return false;
  return /skill/.test(hay) || /(agent|claude|codex|openclaw)/.test(hay);
}

await initDb();
const logId = await startRunLog('discover');
const stats = { items_new: 0, items_upd: 0, items_seen: 0, errors: 0 };
let detail = [];

/* ---------- 1. 种子清单 ---------- */
log('=== 1/4 种子清单 ===');
let seeded = 0;
for (const r of WATCH_REPOS) {
  const res = await upsertGithubRepo({
    full_name: `${r.owner}/${r.repo}`,
    owner: r.owner,
    repo: r.repo,
    stars: r.stars || 0,
    group_name: r.group || 'awesome',
    source: 'watch',
  });
  if (res === 'inserted') seeded++;
  stats.items_seen++;
  if (res === 'inserted') stats.items_new++;
}
const addedWatches = await seedWatchRepos(WATCH_REPOS);
detail.push(`种子 ${WATCH_REPOS.length} 个（新增 ${seeded}），README 监控清单新增 ${addedWatches}`);
log(`  种子仓库 ${WATCH_REPOS.length} 个，新入池 ${seeded} 个`);

/* ---------- 2. GitHub 搜索自动发现 ---------- */
log('\n=== 2/4 GitHub 搜索发现 ===');
const seen = new Set();
async function discoverWith(query, group) {
  try {
    const data = await request(`/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=30`);
    const items = data?.items || [];
    let added = 0;
    for (const it of items) {
      if (seen.has(it.full_name)) continue;
      seen.add(it.full_name);
      if (!looksLikeSkillRepo(it)) continue;
      const res = await upsertGithubRepo({
        full_name: it.full_name,
        owner: it.owner.login,
        repo: it.name,
        stars: it.stargazers_count,
        description: (it.description || '').slice(0, 500),
        language: it.language,
        group_name: group,
        source: 'search',
      });
      if (res === 'inserted') { added++; stats.items_new++; }
      else if (res === 'updated') stats.items_upd++;
      stats.items_seen++;
    }
    log(`  [${query}] 命中 ${items.length}，新增入池 ${added}`);
  } catch (e) {
    stats.errors++;
    log(`  [${query}] 失败：${e.message}`);
  }
}
for (const q of DISCOVERY_QUERIES) {
  await discoverWith(q, 'discovered');
  await sleep(1200);
}
for (const q of VERTICAL_QUERIES) {
  await discoverWith(q, 'vertical');
  await sleep(1200);
}

/* ---------- 3. Trending + Githot 趋势榜 ---------- */
log('\n=== 3/4 趋势榜 ===');
const boards = [['daily', 'daily'], ['weekly', 'weekly'], ['monthly', 'monthly']];
for (const [since] of boards) {
  try {
    const rows = await fetchTrending(since);
    await recordTrending(rows, since, isoDay(0), 'github');
    for (const r of rows) {
      await upsertGithubRepo({
        full_name: r.full_name, owner: r.owner, repo: r.repo, stars: r.stars,
        description: (r.description || '').slice(0, 500), language: r.language,
        group_name: classifyRepo({ full_name: r.full_name, description: r.description }), source: 'trending',
      });
    }
    log(`  GitHub Trending(${since}) → ${rows.length} 个仓库`);
  } catch (e) {
    stats.errors++;
    log(`  GitHub Trending(${since}) 失败：${e.message}`);
  }
}

for (let d = 1; d <= DAYS; d++) {
  const date = isoDay(-d);
  try {
    const rows = await fetchGithotDaily(date);
    if (!rows.length) { log(`  Githot ${date} → 无数据`); continue; }
    await recordTrending(rows, 'daily', date, 'githot');
    for (const r of rows) {
      await upsertGithubRepo({
        full_name: r.full_name, owner: r.owner, repo: r.repo, stars: r.stars,
        language: r.language,
        group_name: classifyRepo({ full_name: r.full_name }), source: 'githot',
      });
    }
    log(`  Githot ${date} → ${rows.length} 个仓库`);
  } catch (e) {
    stats.errors++;
    log(`  Githot ${date} 失败：${e.message}`);
  }
  await sleep(800);
}

/* ---------- 3.5 重新分类：把蹭热度的普通项目标成 other ---------- */
log('\n=== 3.5 仓库分类校正 ===');
{
  const rows = (await db.execute("SELECT full_name, description, group_name FROM github_repos WHERE group_name IN ('discovered','other')")).rows;
  let moved = 0, restored = 0;
  for (const r of rows) {
    const next = classifyRepo({ full_name: r.full_name, description: r.description });
    if (next !== r.group_name) {
      await db.execute({ sql: 'UPDATE github_repos SET group_name=? WHERE full_name=?', args: [next, r.full_name] });
      if (next === 'other') moved++; else restored++;
    }
  }
  // 趋势表里的成人内容行直接清掉
  const cleaned = await db.execute("DELETE FROM github_trending WHERE lower(full_name) LIKE '%porn%' OR lower(full_name) LIKE '%hentai%' OR lower(full_name) LIKE '%nsfw%'");
  log(`  标记为非 skill：${moved} 个，回归 skill 池：${restored} 个，趋势表清理 ${cleaned.rowsAffected} 行`);
}

/* ---------- 4. 星标快照 ---------- */
if (!SKIP_SNAPSHOT) {
  log('\n=== 4/4 星标快照 ===');
  const repos = await listGithubRepos();
  log(`  仓库池 ${repos.length} 个，开始逐个取 star（约 ${Math.ceil(repos.length / 6)} 轮）`);
  const snaps = [];
  let done = 0;
  for (const r of repos) {
    try {
      const info = await request(`/repos/${r.full_name}`);
      if (info?.stargazers_count != null) {
        snaps.push({ full_name: r.full_name, stars: info.stargazers_count });
        if (info.stargazers_count !== r.stars) {
          await upsertGithubRepo({
            full_name: r.full_name, owner: r.owner, repo: r.repo,
            stars: info.stargazers_count, description: (info.description || '').slice(0, 500),
            language: info.language,
            group_name: classifyRepo({ full_name: r.full_name, description: info.description }), source: null,
          });
        }
      }
    } catch (e) {
      stats.errors++;
      if (stats.errors < 5) log(`    ${r.full_name} 失败：${e.message}`);
    }
    done++;
    if (done % 25 === 0) log(`    ${done}/${repos.length}`);
  }
  await recordStarsSnapshot(snaps, isoDay(0));
  detail.push(`快照 ${snaps.length} 个仓库`);
  log(`  快照完成：${snaps.length} 个仓库`);
}

await finishRunLog(logId, stats, stats.errors ? 'partial' : 'success', detail.join(' | '));
log('\n=== 完成 ===');
log('新增 / 更新 / 扫描:', stats.items_new, stats.items_upd, stats.items_seen, '错误:', stats.errors);
