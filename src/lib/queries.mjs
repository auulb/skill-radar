import { db } from './db.mjs';
import { clusterOfSkill, inDomain, DOMAIN, clusterIndex } from './domain.mjs';

function parseArr(v) {
  try { return v ? JSON.parse(v) : []; } catch { return []; }
}
function hydrate(row) {
  return {
    ...row,
    is_starred: !!row.is_starred,
    capabilities: parseArr(row.capabilities),
    tools_used: parseArr(row.tools_used),
  };
}

/** 跨聚合结果 + 仓库条目统一搜索 */
export async function searchAll(filters = {}) {
  const { q = '', platform = '', tag = '', tool = '', type = '', minQuality = '', starred = '', unanalyzed = '', sort = 'stars', limit = 200 } = filters;

  // ---- 聚合结果 ----
  const catWhere = ['1=1'];
  const catArgs = [];
  /* v0.07：description_zh 必须进 WHERE。v0.06 只 LIKE 英文 description，
     导致库里 9004 条中文译文检索价值为零——用户搜「视频生成」一条都命中不了。
     注意：这里每加一个 ? 就要同步加一个 catArgs.push(like)，否则参数个数对不上直接 500。 */
  if (q) {
    catWhere.push('(name LIKE ? OR description LIKE ? OR description_zh LIKE ? OR one_liner LIKE ? OR source_repo LIKE ?)');
    const like = `%${q}%`;
    catArgs.push(like, like, like, like, like);
  }
  if (platform) { catWhere.push('platform=?'); catArgs.push(platform); }
  if (tag) { catWhere.push('capabilities LIKE ?'); catArgs.push(`%"${tag}"%`); }
  if (tool) { catWhere.push('tools_used LIKE ?'); catArgs.push(`%"${tool}"%`); }
  if (type) { catWhere.push('content_type=?'); catArgs.push(type); }
  if (minQuality) { catWhere.push('skill_quality>=?'); catArgs.push(Number(minQuality)); }
  if (starred === '1') catWhere.push('is_starred=1');
  if (unanalyzed === '1') catWhere.push('analyzed_at IS NULL');

  const catSort = { stars: 'stars DESC', quality: 'skill_quality DESC', seen: 'last_seen_at DESC' }[sort] || 'stars DESC';
  const catRes = await db.execute({
    sql: `SELECT id,platform,name,description,description_zh,category,stars,source_repo,source_url,query,
          one_liner,capabilities,tools_used,content_type,skill_quality,analyzed_at,
          is_starred,local_path,first_seen_at,last_seen_at
          FROM catalog_items WHERE ${catWhere.join(' AND ')} ORDER BY ${catSort} LIMIT ?`,
    args: [...catArgs, Math.min(Number(limit), 500)],
  });
  const catalog = catRes.rows.map((r) => hydrate({ ...r, kind: 'catalog' }));

  // ---- 仓库监控条目 ----
  const repoWhere = ['1=1'];
  const repoArgs = [];
  if (q) {
    /* 同上：description_zh 必须进 WHERE，且参数个数要跟着 +1 */
    repoWhere.push('(skill_name LIKE ? OR description LIKE ? OR description_zh LIKE ? OR raw_line LIKE ?)');
    const like = `%${q}%`;
    repoArgs.push(like, like, like, like);
  }
  const repoRes = await db.execute({
    sql: `SELECT id,owner,repo,skill_name,skill_url,description,description_zh,stars,first_seen_at,last_seen_at
          FROM repo_skills WHERE ${repoWhere.join(' AND ')} ORDER BY first_seen_at DESC LIMIT ?`,
    args: [...repoArgs, Math.min(Number(limit), 500)],
  });
  const repoSkills = repoRes.rows.map((r) => ({ ...r, kind: 'repo' }));

  return { catalog, repoSkills, total: catalog.length + repoSkills.length };
}

export async function getCatalogItem(id) {
  const res = await db.execute({ sql: 'SELECT * FROM catalog_items WHERE id=?', args: [id] });
  return res.rows[0] ? hydrate(res.rows[0]) : null;
}

export async function setStarred(id, starred) {
  await db.execute({ sql: 'UPDATE catalog_items SET is_starred=? WHERE id=?', args: [starred ? 1 : 0, id] });
  return getCatalogItem(id);
}

export async function clearAnalysis(id) {
  await db.execute({
    sql: `UPDATE catalog_items SET one_liner=NULL, capabilities=NULL, tools_used=NULL,
          content_type=NULL, skill_quality=NULL, analyzed_at=NULL WHERE id=?`,
    args: [id],
  });
}

/* ---------- GitHub 榜单 ---------- */

const isoDay = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

/**
 * GitHub 侧榜单（v3：只剩两种榜，都围绕「从仓库找 Skill」这一件事）
 *   stars      总星榜：按总 star 排（原 「总星榜」，位置提到第一个）
 *   aggregate  Skill 聚合榜：role = awesome(合集索引) | tracker(聚合跟踪/信号源)
 *   single     单 Skill 榜：role = single（一个仓一组同域技能）
 * 今日趋势榜、增长榜已按设计移除（增长榜留作后续「新增发现」实验，不进 v3）。
 */
export async function getGithubBoard({ board = 'stars', role = '', limit = 80 } = {}) {
  const lim = Math.min(Number(limit) || 80, 300);

  const ROLE_GROUPS = {
    stars: null,                              // 全部（排除 other）
    aggregate: ['awesome', 'tracker'],
    single: ['single'],
  };
  const base = ROLE_GROUPS[board] ?? null;

  const where = [];
  const args = [];
  if (role) { where.push('role = ?'); args.push(role); }
  else if (base) { where.push(`role IN (${base.map(() => '?').join(',')})`); args.push(...base); }
  else { where.push("COALESCE(role,'single') != 'other'"); }

  const res = await db.execute({
    sql: `SELECT full_name, owner, repo, stars, description, description_zh, language, role, group_name, sources,
                 last_seen_at,
                 (SELECT COUNT(*) FROM catalog_items c WHERE c.source_repo = github_repos.full_name) AS skill_copies,
                 (SELECT COUNT(*) FROM repo_skills rs WHERE rs.owner || '/' || rs.repo = github_repos.full_name) AS inventory
          FROM github_repos
          WHERE ${where.join(' AND ')}
          ORDER BY stars DESC LIMIT ?`,
    args: [...args, lim],
  });

  const counts = await db.execute(
    "SELECT COALESCE(role,'single') AS role, COUNT(*) AS n FROM github_repos GROUP BY COALESCE(role,'single')"
  );

  return {
    board,
    role,
    counts: Object.fromEntries(counts.rows.map((r) => [r.role, r.n])),
    rows: res.rows.map((r) => ({
      ...r,
      url: `https://github.com/${r.full_name}`,
      role: r.role || 'single',
    })),
  };
}

/* ---------- 仓库详情（点仓库展开清单，v3） ---------- */

/**
 * 一个仓库的「里面有什么」：
 *  - inventory：repo_skills 里解析出来的清单条目（聚合仓的核心资产），按意图簇分组
 *  - copies：catalog_items 里各平台收录的副本（反查，证明它在生态里被多少人收过）
 *  - 两者都没有 → 前端退化成「去 GitHub 看」
 */
export async function getRepoDetail(fullName, { limit = 400 } = {}) {
  if (!fullName || !/^[\w.-]+\/[\w.-]+$/.test(fullName)) return null;
  const repoRes = await db.execute({
    sql: `SELECT full_name, owner, repo, stars, description, description_zh, language, role, group_name, sources,
                 first_seen_at, last_seen_at FROM github_repos WHERE full_name = ?`,
    args: [fullName],
  });
  const repo = repoRes.rows[0] || null;

  const invRes = await db.execute({
    sql: `SELECT skill_name, skill_url, description, description_zh, stars FROM repo_skills
          WHERE owner || '/' || repo = ? ORDER BY stars DESC, id ASC LIMIT ?`,
    args: [fullName, Math.min(Number(limit) || 400, 800)],
  });

  const copyRes = await db.execute({
    sql: `SELECT platform, name, description, stars, cluster, skill_uid, source_url
          FROM catalog_items WHERE source_repo = ? ORDER BY stars DESC LIMIT 200`,
    args: [fullName],
  });

  const totalRes = await db.execute({
    sql: `SELECT COUNT(*) AS n FROM repo_skills WHERE owner || '/' || repo = ?`,
    args: [fullName],
  });

  /* 清单条目就地归簇（0 token）。
     「其他」只留给「和短剧相关但落不进 7 个簇」的条目；
     跟短剧无关的（比如纯编码 skill）单独标 offDomain，不混进「其他」当垃圾桶。 */
  const groups = new Map();
  const inventory = invRes.rows.map((r) => {
    const text = `${r.skill_name || ''} ${r.description || ''}`;
    const cl = clusterOfSkill(r.skill_name || '', r.description || '');
    const related = inDomain(text);
    const item = { ...r, cluster: cl.key, clusterLabel: cl.label, offDomain: !related };
    if (related) {
      if (!groups.has(cl.key)) groups.set(cl.key, []);
      groups.get(cl.key).push(item);
    }
    return item;
  });

  const clusters = [...groups.entries()]
    .map(([key, items]) => ({ key, label: items[0].clusterLabel, n: items.length }))
    .sort((a, b) => clusterIndex(a.key) - clusterIndex(b.key));

  return {
    repo: repo ? { ...repo, url: `https://github.com/${repo.full_name}` } : {
      full_name: fullName, url: `https://github.com/${fullName}`,
    },
    inventory,
    inventoryCount: Number(totalRes.rows[0]?.n || inventory.length),
    offDomainCount: inventory.filter((i) => i.offDomain).length,
    clusters,
    copies: copyRes.rows,
    copyCount: copyRes.rows.length,
  };
}

/** 监控面板统计 */export async function getStats() {
  const q = async (sql) => (await db.execute(sql)).rows[0] || {};
  const cat = await q(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN analyzed_at IS NOT NULL THEN 1 ELSE 0 END) AS analyzed,
      SUM(CASE WHEN is_starred=1 THEN 1 ELSE 0 END) AS starred,
      SUM(CASE WHEN analyzed_at IS NULL THEN 1 ELSE 0 END) AS pending
    FROM catalog_items`);
  const repo = await q('SELECT COUNT(*) AS total FROM repo_skills');
  const watches = await q('SELECT COUNT(*) AS total, SUM(CASE WHEN last_checked_at IS NOT NULL THEN 1 ELSE 0 END) AS checked FROM watch_repos');
  const platforms = await db.execute('SELECT platform, COUNT(*) AS n FROM catalog_items GROUP BY platform ORDER BY n DESC');
  const lastRun = await db.execute("SELECT kind,status,items_new,items_seen,errors,finished_at,detail FROM run_logs WHERE status!='running' ORDER BY id DESC LIMIT 5");
  const cost = await q("SELECT detail FROM run_logs WHERE kind='analyze' AND status!='running' ORDER BY id DESC LIMIT 1");

  const tagsRes = await db.execute('SELECT capabilities FROM catalog_items WHERE capabilities IS NOT NULL');
  const tagCount = {};
  for (const r of tagsRes.rows) for (const t of parseArr(r.capabilities)) tagCount[t] = (tagCount[t] || 0) + 1;
  const topTags = Object.entries(tagCount).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, count]) => ({ name, count }));

  // GitHub 仓库池
  const ghTotal = await q('SELECT COUNT(*) AS total FROM github_repos');
  const ghGroups = await db.execute('SELECT group_name, COUNT(*) AS n FROM github_repos GROUP BY group_name ORDER BY n DESC');
  const ghTrend = await q("SELECT COUNT(*) AS total FROM github_trending WHERE day = (SELECT MAX(day) FROM github_trending)");
  const ghSnap = await q('SELECT COUNT(DISTINCT day) AS days, MAX(day) AS last FROM repo_stars_daily');

  return {
    catalog: { total: cat.total || 0, analyzed: cat.analyzed || 0, starred: cat.starred || 0, pending: cat.pending || 0 },
    repoSkills: repo.total || 0,
    watches: { total: watches.total || 0, checked: watches.checked || 0 },
    platforms: platforms.rows,
    lastRuns: lastRun.rows,
    lastCostDetail: cost?.detail || null,
    topTags,
    github: {
      repos: ghTotal.total || 0,
      groups: ghGroups.rows,
      trending: ghTrend.total || 0,
      snapshotDays: ghSnap.days || 0,
      lastSnapshot: ghSnap.last || null,
    },
  };
}
