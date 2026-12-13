import { createClient } from '@libsql/client';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config, ROOT } from './config.mjs';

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
  ]);
}

const now = () => new Date().toISOString();

/* ---------- 聚合结果落库 ---------- */

export async function upsertCatalogItem(item) {
  const {
    platform, platform_id, name, description, category, stars,
    source_repo, source_url, raw, query, content_hash,
  } = item;
  const existing = await db.execute({
    sql: 'SELECT id, content_hash FROM catalog_items WHERE platform=? AND platform_id=?',
    args: [platform, platform_id],
  });
  if (existing.rows.length > 0) {
    const cur = existing.rows[0];
    await db.execute({
      sql: `UPDATE catalog_items SET name=?, description=?, category=?, stars=?, source_repo=?,
            source_url=?, raw=?, query=?, last_seen_at=?, last_synced_at=?, content_hash=? WHERE id=?`,
      args: [name, description, category ?? null, stars ?? 0, source_repo ?? null, source_url ?? null,
             raw ?? null, query ?? null, now(), now(), content_hash ?? null, cur.id],
    });
    return cur.content_hash !== content_hash ? 'updated' : 'unchanged';
  }
  await db.execute({
    sql: `INSERT INTO catalog_items
      (platform,platform_id,name,description,category,stars,source_repo,source_url,raw,query,content_hash,
       first_seen_at,last_seen_at,last_synced_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    args: [platform, platform_id, name, description ?? null, category ?? null, stars ?? 0,
           source_repo ?? null, source_url ?? null, raw ?? null, query ?? null, content_hash ?? null,
           now(), now(), now()],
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
    sql: 'SELECT id FROM repo_skills WHERE owner=? AND repo=? AND skill_name=?',
    args: [owner, repo, skill_name],
  });
  if (existing.rows.length > 0) {
    await db.execute({
      sql: 'UPDATE repo_skills SET last_seen_at=?, description=?, stars=? WHERE id=?',
      args: [now(), description ?? null, stars ?? 0, existing.rows[0].id],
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
