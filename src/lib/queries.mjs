import { db } from './db.mjs';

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
  if (q) {
    catWhere.push('(name LIKE ? OR description LIKE ? OR one_liner LIKE ? OR source_repo LIKE ?)');
    const like = `%${q}%`;
    catArgs.push(like, like, like, like);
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
    sql: `SELECT id,platform,name,description,category,stars,source_repo,source_url,query,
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
    repoWhere.push('(skill_name LIKE ? OR description LIKE ? OR raw_line LIKE ?)');
    const like = `%${q}%`;
    repoArgs.push(like, like, like);
  }
  const repoRes = await db.execute({
    sql: `SELECT id,owner,repo,skill_name,skill_url,description,stars,first_seen_at,last_seen_at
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
 * GitHub 侧榜单
 *  board: today（趋势榜）| stars（总星榜）| growth（增长榜）
 *  period: day | week | month（仅 growth 用）
 */
export async function getGithubBoard({ board = 'today', period = 'week', group = '', limit = 60 } = {}) {
  const lim = Math.min(Number(limit) || 60, 200);

  if (board === 'today') {
    const dayRes = await db.execute("SELECT MAX(day) AS d FROM github_trending WHERE board='daily'");
    const day = dayRes.rows[0]?.d || null;
    if (!day) return { board, day: null, rows: [] };
    const res = await db.execute({
      sql: `SELECT t.full_name, t.rank, t.stars, t.stars_today, t.description, t.language, t.source,
                   g.group_name, g.sources
            FROM github_trending t LEFT JOIN github_repos g ON g.full_name = t.full_name
            WHERE t.board='daily' AND t.day=? ${group ? 'AND g.group_name=?' : "AND (g.group_name IS NULL OR g.group_name!='other')"}
            ORDER BY COALESCE(t.stars_today,0) DESC, t.rank ASC LIMIT ?`,
      args: group ? [day, group, lim] : [day, lim],
    });
    return { board, day, rows: res.rows.map((r) => ({ ...r, url: `https://github.com/${r.full_name}` })) };
  }

  if (board === 'stars') {
    const res = await db.execute({
      sql: `SELECT full_name, owner, repo, stars, description, language, group_name, sources, skill_hits, last_seen_at
            FROM github_repos ${group ? 'WHERE group_name=?' : "WHERE group_name!='other'"}
            ORDER BY stars DESC LIMIT ?`,
      args: group ? [group, lim] : [lim],
    });
    return { board, rows: res.rows.map((r) => ({ ...r, url: `https://github.com/${r.full_name}` })) };
  }

  // growth：用每日星标快照差分（和「GitHub 增长趋势报告」同一套算法）
  const days = period === 'day' ? 1 : period === 'month' ? 30 : 7;
  const cutoff = isoDay(-days);
  const res = await db.execute({
    sql: `SELECT g.full_name, g.owner, g.repo, g.description, g.language, g.group_name,
                 cur.stars AS stars, cur.day AS snap_day,
                 base.stars AS base_stars, base.day AS base_day,
                 (cur.stars - base.stars) AS growth
          FROM github_repos g
          JOIN repo_stars_daily cur ON cur.full_name = g.full_name
               AND cur.day = (SELECT MAX(day) FROM repo_stars_daily WHERE full_name = g.full_name)
          JOIN repo_stars_daily base ON base.full_name = g.full_name
               AND base.day = (SELECT MIN(day) FROM repo_stars_daily WHERE full_name = g.full_name AND day >= ?)
          ${group ? 'WHERE g.group_name = ?' : "WHERE g.group_name != 'other'"}
          ORDER BY growth DESC LIMIT ?`,
    args: group ? [cutoff, group, lim] : [cutoff, lim],
  });
  const snapDays = await db.execute('SELECT COUNT(DISTINCT day) AS n, MIN(day) AS first, MAX(day) AS last FROM repo_stars_daily');
  const snapInfo = snapDays.rows[0] || {};
  // 只有一天快照时，差分恒为 0，没有展示价值 —— 直接告诉前端还差几天
  if ((snapInfo.n || 0) < 2) {
    return { board, period, periodDays: days, snapshots: snapInfo, needMoreSnapshots: true, rows: [] };
  }
  return {
    board,
    period,
    periodDays: days,
    snapshots: snapInfo,
    rows: res.rows.map((r) => ({ ...r, url: `https://github.com/${r.full_name}` })),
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
