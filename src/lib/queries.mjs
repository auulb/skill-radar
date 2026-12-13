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

/** 监控面板统计 */
export async function getStats() {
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

  return {
    catalog: { total: cat.total || 0, analyzed: cat.analyzed || 0, starred: cat.starred || 0, pending: cat.pending || 0 },
    repoSkills: repo.total || 0,
    watches: { total: watches.total || 0, checked: watches.checked || 0 },
    platforms: platforms.rows,
    lastRuns: lastRun.rows,
    lastCostDetail: cost?.detail || null,
    topTags,
  };
}
