import { createClient } from '@libsql/client';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config, ROOT } from './config.mjs';
import { skillIdentity } from './identity.mjs';
import { clusterOfSkill, guessLang } from './domain.mjs';
import { classifyRole } from './platforms.mjs';

/* 解析实际可用的 SQLite 地址：
   本地直接读写 data/skills.db；托管环境（如 Vercel）文件系统只读，
   冷启动时把被打包的种子库复制到临时目录，保证读写不报错（写入不跨实例持久化）。 */
function resolveLocalDbUrl(url) {
  const dbPath = url.slice(5);
  const dir = path.dirname(dbPath);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return url;
  } catch {
    const tmpPath = path.join(os.tmpdir(), path.basename(dbPath));
    try {
      if (!fs.existsSync(tmpPath) && fs.existsSync(dbPath)) {
        fs.copyFileSync(dbPath, tmpPath);
      }
    } catch {
      /* 复制失败就让 libsql 自己报错，便于排查 */
    }
    return `file:${tmpPath}`;
  }
}

const dbUrl = config.databaseUrl.startsWith('file:')
  ? resolveLocalDbUrl(config.databaseUrl)
  : config.databaseUrl;

export const db = createClient({ url: dbUrl });

export async function initDb() {
  await db.batch([
    /* 聚合搜索结果快照：大平台搜索命中，落库去重 */
    `CREATE TABLE IF NOT EXISTS catalog_items (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      platform      TEXT NOT NULL,
      platform_id   TEXT NOT NULL,
      name          TEXT NOT NULL,
      description   TEXT,
      category      TEXT,
      stars         INTEGER DEFAULT 0,
      source_repo   TEXT,
      source_url    TEXT,
      raw           TEXT,
      query         TEXT,
      /* LLM 摘要（跟随主体，内容变才重跑） */
      one_liner     TEXT,
      capabilities  TEXT,
      tools_used    TEXT,
      content_type  TEXT,
      skill_quality INTEGER,
      analyzed_at   TEXT,
      content_hash  TEXT,
      /* 状态 */
      is_starred    INTEGER NOT NULL DEFAULT 0,
      local_path    TEXT,
      first_seen_at TEXT NOT NULL,
      last_seen_at  TEXT NOT NULL,
      last_synced_at TEXT NOT NULL,
      UNIQUE(platform, platform_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_catalog_platform ON catalog_items(platform)`,
    `CREATE INDEX IF NOT EXISTS idx_catalog_stars ON catalog_items(stars DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_catalog_repo ON catalog_items(source_repo)`,

    /* GitHub 监控的 awesome 仓库 */
    `CREATE TABLE IF NOT EXISTS watch_repos (
      owner         TEXT NOT NULL,
      repo          TEXT NOT NULL,
      stars         INTEGER DEFAULT 0,
      grp           TEXT,
      note          TEXT,
      last_checked_at TEXT,
      last_readme_hash TEXT,
      enabled       INTEGER NOT NULL DEFAULT 1,
      added_at      TEXT NOT NULL,
      PRIMARY KEY (owner, repo)
    )`,

    /* 从 awesome README 解析出的 skill 条目 */
    `CREATE TABLE IF NOT EXISTS repo_skills (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      owner         TEXT NOT NULL,
      repo          TEXT NOT NULL,
      skill_name    TEXT NOT NULL,
      skill_url     TEXT,
      description   TEXT,
      description_zh TEXT,
      stars         INTEGER DEFAULT 0,
      raw_line      TEXT,
      first_seen_at TEXT NOT NULL,
      last_seen_at  TEXT NOT NULL,
      UNIQUE(owner, repo, skill_name)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_reposkill_repo ON repo_skills(owner, repo)`,

    /* 运行日志：聚合 / 仓库监控 */
    `CREATE TABLE IF NOT EXISTS run_logs (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      kind        TEXT NOT NULL,
      started_at  TEXT NOT NULL,
      finished_at TEXT,
      items_new   INTEGER DEFAULT 0,
      items_upd   INTEGER DEFAULT 0,
      items_seen  INTEGER DEFAULT 0,
      errors      INTEGER DEFAULT 0,
      detail      TEXT,
      status      TEXT NOT NULL DEFAULT 'running'
    )`,

    `CREATE TABLE IF NOT EXISTS meta (
      key   TEXT PRIMARY KEY,
      value TEXT
    )`,

    /* ---------- GitHub 侧：仓库池 / 星标快照 / 趋势榜 ---------- */

    /* 仓库池：监控清单 + 自动发现 + 趋势榜命中，统一一张表 */
    `CREATE TABLE IF NOT EXISTS github_repos (
      full_name    TEXT PRIMARY KEY,
      owner        TEXT NOT NULL,
      repo         TEXT NOT NULL,
      stars        INTEGER NOT NULL DEFAULT 0,
      description  TEXT,
      description_zh TEXT,
      language     TEXT,
      group_name   TEXT NOT NULL DEFAULT 'discovered',
      sources      TEXT,
      skill_hits   INTEGER NOT NULL DEFAULT 0,
      first_seen_at TEXT NOT NULL,
      last_seen_at  TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ghrepos_stars ON github_repos(stars DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_ghrepos_group ON github_repos(group_name)`,

    /* 每日星标快照：增长榜靠它做差分（和「GitHub 增长趋势报告」同一思路） */
    `CREATE TABLE IF NOT EXISTS repo_stars_daily (
      full_name TEXT NOT NULL,
      day       TEXT NOT NULL,
      stars     INTEGER NOT NULL,
      PRIMARY KEY (full_name, day)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_starsday_day ON repo_stars_daily(day)`,

    /* ---------- v3：Skill 唯一身份（跨平台去重的底座） ---------- */
    /* 一个 uid = 一个真实 skill；catalog_items 只是它在各平台的“副本记录” */
    `CREATE TABLE IF NOT EXISTS skills (
      uid            TEXT PRIMARY KEY,
      name           TEXT NOT NULL,
      repo           TEXT,
      skill_path     TEXT,
      url            TEXT,
      description    TEXT,           /* 展示用：跨源择优（中文优先） */
      lang           TEXT,
      cluster        TEXT,
      cluster_src    TEXT,           /* rule | llm */
      best_stars     INTEGER NOT NULL DEFAULT 0,
      best_installs  INTEGER NOT NULL DEFAULT 0,
      platforms      TEXT,           /* JSON 数组：命中平台，按归属序 */
      copies         INTEGER NOT NULL DEFAULT 0,
      first_seen_at  TEXT NOT NULL,
      last_seen_at   TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_skills_cluster ON skills(cluster)`,
    `CREATE INDEX IF NOT EXISTS idx_skills_hot ON skills(best_installs DESC)`,

    /* 英译中缓存：同一段英文描述只花一次 token（v3 双语检索用） */
    `CREATE TABLE IF NOT EXISTS translations (
      hash  TEXT PRIMARY KEY,        /* sha256(原文) 前 32 位 */
      src   TEXT,
      zh    TEXT NOT NULL,
      at    TEXT NOT NULL
    )`,

    /* 趋势榜命中：来自 github.com/trending 或 githot 归档 */
    `CREATE TABLE IF NOT EXISTS github_trending (
      full_name    TEXT NOT NULL,
      board        TEXT NOT NULL,
      day          TEXT NOT NULL,
      rank         INTEGER,
      stars        INTEGER,
      stars_today  INTEGER,
      description  TEXT,
      language     TEXT,
      source       TEXT NOT NULL DEFAULT 'github',
      PRIMARY KEY (full_name, board, day)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_trending_lookup ON github_trending(board, day)`,
  ]);

  await migrateColumns();
}

/* ---------- v3 幂等迁移：老库（线上正在用）不能重建，只能补列 ---------- */

const ADD_COLUMNS = {
  catalog_items: [
    ['skill_uid', 'TEXT'],          // 跨平台唯一身份，见 identity.mjs
    ['repo_url', 'TEXT'],           // https://github.com/owner/repo
    ['lang', 'TEXT'],               // zh | en | mixed
    ['cluster', 'TEXT'],            // 8 个意图簇之一（见 domain.mjs）
    ['cluster_src', 'TEXT'],        // rule | llm
    ['installs', 'INTEGER'],
    ['installs_last_day', 'INTEGER'],
    ['pushed_at', 'TEXT'],          // 仓库最后推送时间（新晋轴用）
  ],
  github_repos: [
    ['role', 'TEXT'],               // official|framework|awesome|tracker|single|material
    ['description_zh', 'TEXT'],     // 展示用中文说明（v0.06，入库翻译，原文仍留在 description）
  ],
  repo_skills: [
    ['description_zh', 'TEXT'],     // 同上：README 清单条目的中文说明
  ],
};

async function migrateColumns() {
  for (const [table, cols] of Object.entries(ADD_COLUMNS)) {
    const info = await db.execute(`PRAGMA table_info(${table})`);
    const have = new Set(info.rows.map((r) => r.name));
    for (const [name, type] of cols) {
      if (!have.has(name)) await db.execute(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
  }
  await db.execute('CREATE INDEX IF NOT EXISTS idx_catalog_uid ON catalog_items(skill_uid)');
  await db.execute('CREATE INDEX IF NOT EXISTS idx_catalog_cluster ON catalog_items(cluster)');
  await db.execute('CREATE INDEX IF NOT EXISTS idx_ghrepos_role ON github_repos(role)');
}

const now = () => new Date().toISOString();

/* ---------- 聚合结果落库 ---------- */

export async function upsertCatalogItem(item) {
  const {
    platform, platform_id, name, description, category, stars,
    source_repo, source_url, raw, query, content_hash, extra,
  } = item;

  /* v3：写入时就地算身份 / 归簇 / 语言，全部规则，0 token */
  const ident = skillIdentity({ source_repo, source_url, name, extra });
  const cl = clusterOfSkill(name || '', description || '');
  const lang = guessLang(description || name);
  const installs = Number(extra?.installs ?? extra?.downloads ?? 0) || null;
  const installsLastDay = Number(extra?.installsLastDay ?? 0) || null;
  const pushedAt = extra?.pushedAt ? String(extra.pushedAt).slice(0, 19) : null;
  const repoUrl = ident.repo ? `https://github.com/${ident.repo}` : null;

  const existing = await db.execute({
    sql: 'SELECT id, content_hash FROM catalog_items WHERE platform=? AND platform_id=?',
    args: [platform, platform_id],
  });
  if (existing.rows.length > 0) {
    const cur = existing.rows[0];
    await db.execute({
      sql: `UPDATE catalog_items SET name=?, description=?, category=?, stars=?, source_repo=?,
            source_url=?, raw=?, query=?, last_seen_at=?, last_synced_at=?, content_hash=?,
            skill_uid=?, repo_url=COALESCE(?,repo_url), lang=COALESCE(?,lang),
            cluster=?, cluster_src='rule',
            installs=COALESCE(?,installs), installs_last_day=COALESCE(?,installs_last_day),
            pushed_at=COALESCE(?,pushed_at)
            WHERE id=?`,
      args: [name, description, category ?? null, stars ?? 0, source_repo ?? null, source_url ?? null,
             raw ?? null, query ?? null, now(), now(), content_hash ?? null,
             ident.uid, repoUrl, lang, cl.key, installs, installsLastDay, pushedAt,
             cur.id],
    });
    return cur.content_hash !== content_hash ? 'updated' : 'unchanged';
  }
  await db.execute({
    sql: `INSERT INTO catalog_items
      (platform,platform_id,name,description,category,stars,source_repo,source_url,raw,query,content_hash,
       first_seen_at,last_seen_at,last_synced_at,
       skill_uid,repo_url,lang,cluster,cluster_src,installs,installs_last_day,pushed_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    args: [platform, platform_id, name, description ?? null, category ?? null, stars ?? 0,
           source_repo ?? null, source_url ?? null, raw ?? null, query ?? null, content_hash ?? null,
           now(), now(), now(),
           ident.uid, repoUrl, lang, cl.key, 'rule', installs, installsLastDay, pushedAt],
  });
  return 'inserted';
}

/* ---------- 仓库监控 ---------- */

export async function seedWatchRepos(repos) {
  let added = 0;
  for (const r of repos) {
    const res = await db.execute({
      sql: `INSERT OR IGNORE INTO watch_repos (owner,repo,stars,grp,note,added_at)
            VALUES (?,?,?,?,?,?)`,
      args: [r.owner, r.repo, r.stars || 0, r.group || null, r.note || null, now()],
    });
    if (res.rowsAffected > 0) added++;
  }
  return added;
}

export async function getWatchRepos(enabledOnly = true) {
  const res = await db.execute({
    sql: `SELECT * FROM watch_repos ${enabledOnly ? 'WHERE enabled=1' : ''} ORDER BY stars DESC`,
  });
  return res.rows;
}

export async function markRepoChecked(owner, repo, readmeHash) {
  await db.execute({
    sql: 'UPDATE watch_repos SET last_checked_at=?, last_readme_hash=? WHERE owner=? AND repo=?',
    args: [now(), readmeHash, owner, repo],
  });
}

export async function upsertRepoSkill(item) {
  const { owner, repo, skill_name, skill_url, description, stars, raw_line } = item;
  const existing = await db.execute({
    sql: 'SELECT id, description, description_zh FROM repo_skills WHERE owner=? AND repo=? AND skill_name=?',
    args: [owner, repo, skill_name],
  });
  if (existing.rows.length > 0) {
    const row = existing.rows[0];
    /* 说明变了就作废译文，等 npm run translate 补翻 */
    const sameDesc = (description || '') === (row.description || '');
    await db.execute({
      sql: 'UPDATE repo_skills SET last_seen_at=?, description=?, description_zh=?, stars=? WHERE id=?',
      args: [now(), description ?? null, sameDesc ? (row.description_zh ?? null) : null, stars ?? 0, row.id],
    });
    return 'unchanged';
  }
  await db.execute({
    sql: `INSERT INTO repo_skills (owner,repo,skill_name,skill_url,description,stars,raw_line,first_seen_at,last_seen_at)
          VALUES (?,?,?,?,?,?,?,?,?)`,
    args: [owner, repo, skill_name, skill_url ?? null, description ?? null, stars ?? 0, raw_line ?? null, now(), now()],
  });
  return 'inserted';
}

/* ---------- 日志 ---------- */

export async function startRunLog(kind) {
  const r = await db.execute({
    sql: `INSERT INTO run_logs (kind, started_at, status) VALUES (?, ?, 'running')`,
    args: [kind, now()],
  });
  return Number(r.lastInsertRowid);
}

export async function finishRunLog(id, stats, status = 'success', detail = null) {
  await db.execute({
    sql: `UPDATE run_logs SET finished_at=?, items_new=?, items_upd=?, items_seen=?, errors=?, status=?, detail=? WHERE id=?`,
    args: [now(), stats.items_new ?? 0, stats.items_upd ?? 0, stats.items_seen ?? 0, stats.errors ?? 0, status, detail, id],
  });
}

/* ---------- GitHub 仓库池 / 快照 / 趋势 ---------- */

const today = () => new Date().toISOString().slice(0, 10);
const SOURCE_PRIORITY = ['watch', 'trending', 'githot', 'search', 'readme'];

/** 写入或更新仓库池；sources 累加（watch/trending/githot/search） */
export async function upsertGithubRepo(item) {
  const { full_name, owner, repo, stars = 0, description = null, language = null, group_name = 'discovered', source = null } = item;
  if (!full_name || !owner || !repo) return 'skipped';
  const cur = await db.execute({ sql: 'SELECT sources, stars, group_name, description, description_zh FROM github_repos WHERE full_name=?', args: [full_name] });
  const role = classifyRole({ full_name, description });
  if (!cur.rows.length) {
    const sources = JSON.stringify(source ? [source] : []);
    await db.execute({
      sql: `INSERT INTO github_repos (full_name,owner,repo,stars,description,language,group_name,sources,skill_hits,role,first_seen_at,last_seen_at)
            VALUES (?,?,?,?,?,?,?,?,0,?,?,?)`,
      args: [full_name, owner, repo, stars, description, language, group_name, sources, role, now(), now()],
    });
    return 'inserted';
  }
  const row = cur.rows[0];
  let list = [];
  try { list = JSON.parse(row.sources || '[]'); } catch { list = []; }
  if (source && !list.includes(source)) list.push(source);
  list = SOURCE_PRIORITY.filter((s) => list.includes(s)).concat(list.filter((s) => !SOURCE_PRIORITY.includes(s)));
  // 优先保留人工清单的 group（watch 命中的 official/awesome/zh/vertical 不被 discovered 覆盖）
  const group = row.group_name && row.group_name !== 'discovered' ? row.group_name : group_name;
  /* 说明变了就把中文译文清空，交给 npm run translate 重新翻（译文跟着原文走，不跟仓库走） */
  const sameDesc = (description || '') === (row.description || '');
  const keepZh = sameDesc ? (row.description_zh ?? null) : null;
  await db.execute({
    sql: `UPDATE github_repos SET stars=CASE WHEN ?>0 THEN ? ELSE stars END, description=COALESCE(?,description),
          description_zh=?, language=COALESCE(?,language), group_name=?, sources=?, role=?, last_seen_at=? WHERE full_name=?`,
    args: [stars, stars, description, keepZh, language, group, JSON.stringify(list), role, now(), full_name],
  });
  return 'updated';
}

/** 记录一次星标快照（同一天多次运行覆盖为最新值） */
export async function recordStarsSnapshot(rows, day = today()) {
  if (!rows.length) return 0;
  await db.batch(rows.map((r) => ({
    sql: 'INSERT INTO repo_stars_daily (full_name, day, stars) VALUES (?,?,?) ON CONFLICT(full_name, day) DO UPDATE SET stars=excluded.stars',
    args: [r.full_name, day, r.stars],
  })), 'write');
  return rows.length;
}

/** 记录趋势榜命中 */
export async function recordTrending(rows, board, day = today(), source = 'github') {
  if (!rows.length) return 0;
  await db.batch(rows.map((r) => ({
    sql: `INSERT INTO github_trending (full_name,board,day,rank,stars,stars_today,description,language,source)
          VALUES (?,?,?,?,?,?,?,?,?)
          ON CONFLICT(full_name,board,day) DO UPDATE SET rank=excluded.rank, stars=excluded.stars,
            stars_today=excluded.stars_today, source=excluded.source`,
    args: [r.full_name, board, day, r.rank ?? null, r.stars ?? 0, r.stars_today ?? 0, r.description ?? null, r.language ?? null, source],
  })), 'write');
  return rows.length;
}

export async function listGithubRepos() {
  const res = await db.execute('SELECT full_name, owner, repo, stars FROM github_repos');
  return res.rows;
}

/** 上次快照的日期（用于判断是否需要重新抓） */
export async function latestSnapshotDay() {
  const res = await db.execute('SELECT MAX(day) AS d FROM repo_stars_daily');
  return res.rows[0]?.d || null;
}

/* ---------- 英译中缓存 ---------- */

const zhHash = (s) => crypto.createHash('sha256').update(String(s || '')).digest('hex').slice(0, 32);

/** @returns {Promise<Map<string,string>>} 原文 → 中文（键是原文本身，方便调用方直接 has(description)） */
export async function getTranslations(texts = []) {
  const byText = new Map();
  const uniq = [...new Set(texts.filter(Boolean))];
  if (!uniq.length) return byText;
  const pairs = uniq.map((t) => [zhHash(t), t]);
  const marks = pairs.map(() => '?').join(',');
  const res = await db.execute({
    sql: `SELECT hash, zh FROM translations WHERE hash IN (${marks})`,
    args: pairs.map(([h]) => h),
  });
  const byHash = new Map(res.rows.map((r) => [r.hash, r.zh]));
  for (const [h, t] of pairs) if (byHash.has(h)) byText.set(t, byHash.get(h));
  return byText;
}

/** rows: [{src, zh}] */
export async function saveTranslations(rows = []) {
  const valid = rows.filter((r) => r?.src && r?.zh);
  if (!valid.length) return 0;
  await db.batch(valid.map((r) => ({
    sql: 'INSERT INTO translations (hash,src,zh,at) VALUES (?,?,?,?) ON CONFLICT(hash) DO UPDATE SET zh=excluded.zh',
    args: [zhHash(r.src), String(r.src).slice(0, 1000), r.zh, now()],
  })), 'write');
  return valid.length;
}
