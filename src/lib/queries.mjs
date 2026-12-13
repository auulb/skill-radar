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

/* ---------- v0.08：库内检索（两段分区 + 服务端分页） ---------- */

/* 页大小只允许三档，避免 URL 被改成 pageSize=999999 把库一次全吐出来。
   默认 200：渲染只吃当页的 200 行（LIMIT/OFFSET 只查这一段，不扫全表），
   导出才走全量查询——两者共用同一套 WHERE，只是有没有 LIMIT 的区别。 */
export const PAGE_SIZES = [200, 500, 1000];
export const DEFAULT_PAGE_SIZE = 200;

const clampInt = (v, def, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), min), max) : def;
};

/**
 * 平台快照的 WHERE。
 * v0.07：description_zh 必须进 WHERE。v0.06 只 LIKE 英文 description，
 * 导致库里 9004 条中文译文检索价值为零——用户搜「视频生成」一条都命中不了。
 * 注意：这里每加一个 ? 就要同步加一个 args.push，否则参数个数对不上直接 500。
 */
function catalogWhere(f = {}) {
  const { q = '', platform = '', tag = '', tool = '', type = '', minQuality = '', starred = '', unanalyzed = '' } = f;
  const where = ['1=1'];
  const args = [];
  if (q) {
    where.push('(name LIKE ? OR description LIKE ? OR description_zh LIKE ? OR one_liner LIKE ? OR source_repo LIKE ?)');
    const like = `%${q}%`;
    args.push(like, like, like, like, like);
  }
  if (platform) { where.push('platform=?'); args.push(platform); }
  if (tag) { where.push('capabilities LIKE ?'); args.push(`%"${tag}"%`); }
  if (tool) { where.push('tools_used LIKE ?'); args.push(`%"${tool}"%`); }
  if (type) { where.push('content_type=?'); args.push(type); }
  if (minQuality) { where.push('skill_quality>=?'); args.push(Number(minQuality)); }
  if (starred === '1') where.push('is_starred=1');
  if (unanalyzed === '1') where.push('analyzed_at IS NULL');
  return { sql: where.join(' AND '), args };
}

/**
 * 合集条目的 WHERE。只有搜索词生效——平台/类型/质量/收藏这四个筛选器
 * 对 repo_skills 根本没有对应字段，硬塞进去只会得到 0 行。
 */
function repoWhere(f = {}) {
  const { q = '' } = f;
  const where = ['1=1'];
  const args = [];
  if (q) {
    where.push('(rs.skill_name LIKE ? OR rs.description LIKE ? OR rs.description_zh LIKE ? OR rs.raw_line LIKE ?)');
    const like = `%${q}%`;
    args.push(like, like, like, like);
  }
  return { sql: where.join(' AND '), args };
}

/* 排序一律以 id 收尾：repo_skills 的 stars 全是 0、first_seen_at 只有 8401 个不同值，
   不带唯一键的 ORDER BY 在 LIMIT/OFFSET 下翻页必然重复漏条。 */
const CATALOG_SORTS = {
  stars: 'stars DESC, id ASC',
  quality: 'skill_quality DESC, stars DESC, id ASC',
  seen: 'first_seen_at DESC, id ASC',
};
/* 合集条目没法按自己的 stars 排（全 0）→ 反查所属仓库的 star，热仓清单优先，
   同仓内按条目名字母序，stable 且能把同一仓库的条目聚在一起 */
const REPO_SORT = "COALESCE(g.stars,0) DESC, rs.skill_name COLLATE NOCASE ASC, rs.id ASC";

const CATALOG_COLS = `id,platform,name,description,description_zh,category,stars,source_repo,source_url,query,
  one_liner,capabilities,tools_used,content_type,skill_quality,analyzed_at,
  is_starred,local_path,first_seen_at,last_seen_at`;

const REPO_COLS = `rs.id,rs.owner,rs.repo,rs.skill_name,rs.skill_url,rs.description,rs.description_zh,
  COALESCE(g.stars,0) AS repo_stars,rs.first_seen_at,rs.last_seen_at`;

const REPO_FROM = `FROM repo_skills rs
  LEFT JOIN github_repos g ON g.full_name = rs.owner || '/' || rs.repo`;

/**
 * 库内检索：一次只返回一段（segment）的一页，但两段的总数都算出来，
 * 好让页头写「共 14069 · 合集 11417 · 快照 2652」。
 */
export async function searchLibrary(filters = {}) {
  const q = String(filters.q || '').trim();
  const f = { ...filters, q };
  const seg = filters.segment === 'repo' ? 'repo' : 'catalog';
  const size = PAGE_SIZES.includes(Number(filters.pageSize)) ? Number(filters.pageSize) : DEFAULT_PAGE_SIZE;

  const cat = catalogWhere(f);
  const rep = repoWhere(f);

  const [catCnt, repCnt] = await Promise.all([
    db.execute({ sql: `SELECT COUNT(*) AS n FROM catalog_items WHERE ${cat.sql}`, args: cat.args }),
    db.execute({ sql: `SELECT COUNT(*) AS n FROM repo_skills rs WHERE ${rep.sql}`, args: rep.args }),
  ]);

  const totals = {
    catalog: Number(catCnt.rows[0]?.n || 0),
    repo: Number(repCnt.rows[0]?.n || 0),
  };
  totals.all = totals.catalog + totals.repo;

  const total = seg === 'catalog' ? totals.catalog : totals.repo;
  const pages = Math.max(1, Math.ceil(total / size));
  const page = clampInt(filters.page, 1, 1, pages);
  const offset = (page - 1) * size;

  let rows = [];
  if (total > 0) {
    const res = seg === 'catalog'
      ? await db.execute({
        sql: `SELECT ${CATALOG_COLS} FROM catalog_items WHERE ${cat.sql}
              ORDER BY ${CATALOG_SORTS[filters.sort] || CATALOG_SORTS.stars} LIMIT ? OFFSET ?`,
        args: [...cat.args, size, offset],
      })
      : await db.execute({
        sql: `SELECT ${REPO_COLS} ${REPO_FROM} WHERE ${rep.sql} ORDER BY ${REPO_SORT} LIMIT ? OFFSET ?`,
        args: [...rep.args, size, offset],
      });
    rows = seg === 'catalog'
      ? res.rows.map((r) => hydrate({ ...r, kind: 'catalog' }))
      : res.rows.map((r) => ({ ...r, kind: 'repo' }));
  }

  return { q, segment: seg, page, pageSize: size, total, pages, totals, rows };
}

/**
 * 导出用的全量命中（不分页、不设上限）。
 * 返回两段原始行，不截断——xlsx 在 route 里现拼。
 */
export async function libraryExportRows(filters = {}) {
  const q = String(filters.q || '').trim();
  const f = { ...filters, q };
  const cat = catalogWhere(f);
  const rep = repoWhere(f);

  const [catRes, repRes] = await Promise.all([
    db.execute({
      sql: `SELECT ${CATALOG_COLS} FROM catalog_items WHERE ${cat.sql}
            ORDER BY ${CATALOG_SORTS[filters.sort] || CATALOG_SORTS.stars}`,
      args: cat.args,
    }),
    db.execute({
      sql: `SELECT ${REPO_COLS} ${REPO_FROM} WHERE ${rep.sql} ORDER BY ${REPO_SORT}`,
      args: rep.args,
    }),
  ]);

  return {
    q,
    catalog: catRes.rows,
    repo: repRes.rows,
    totals: { catalog: catRes.rows.length, repo: repRes.rows.length, all: catRes.rows.length + repRes.rows.length },
  };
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
