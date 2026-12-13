/**
 * v3 回填：把已有数据补齐到新模型（全部规则，0 token）
 *
 *  1. catalog_items  → 补 skill_uid / cluster / lang（原来这些列不存在）
 *  2. skills 表      → 按 uid 归并，跨平台副本合成一个真实 skill
 *  3. github_repos   → 用六角色轴替代混轴的 group_name
 *
 * 用法：
 *   node scripts/backfill.mjs            # 全量回填
 *   node scripts/backfill.mjs --dry      # 只统计不写库
 */
import { db } from '../src/lib/db.mjs';
import { skillIdentity } from '../src/lib/identity.mjs';
import { clusterOfSkill, guessLang, DOMAIN, clusterIndex } from '../src/lib/domain.mjs';
import { classifyRole, ATTRIBUTION_ORDER, attributionRank } from '../src/lib/platforms.mjs';

const DRY = process.argv.includes('--dry');
const now = () => new Date().toISOString();
const parse = (v) => { try { return v ? JSON.parse(v) : null; } catch { return null; } };

/* ---------- 1. catalog_items：身份 / 簇 / 语言 ---------- */

const rows = (await db.execute(`
  SELECT id, platform, name, description, source_repo, source_url, stars, raw, lang, cluster, skill_uid
  FROM catalog_items
`)).rows;

let changed = 0;
const updates = [];
const byUid = new Map();

for (const r of rows) {
  const raw = parse(r.raw) || {};
  const ident = skillIdentity({
    source_repo: r.source_repo,
    source_url: r.source_url,
    name: r.name,
    extra: { path: raw.path || raw.skillDir || null },
  });
  const cl = clusterOfSkill(r.name || '', r.description || '');
  const lang = guessLang(r.description || r.name);
  const installs = Number(raw.installs ?? raw.downloads ?? 0) || 0;

  if (r.skill_uid !== ident.uid || r.cluster !== cl.key || r.lang !== lang) {
    updates.push({ id: r.id, uid: ident.uid, cluster: cl.key, lang });
  }
  const cur = byUid.get(ident.uid) || {
    uid: ident.uid, name: r.name, repo: ident.repo, path: ident.path,
    copies: 0, platforms: [], bestStars: 0, bestInstalls: 0,
    desc: null, descLang: null, cluster: cl.key, clusterScore: cl.score, lang,
  };
  cur.copies += 1;
  if (!cur.platforms.includes(r.platform)) cur.platforms.push(r.platform);
  cur.bestStars = Math.max(cur.bestStars, Number(r.stars) || 0);
  cur.bestInstalls = Math.max(cur.bestInstalls, installs);
  // 描述择优：中文优先，其次更长
  const cand = { text: r.description || '', lang };
  const better = !cur.desc
    || (cand.lang === 'zh' && cur.descLang !== 'zh')
    || (cand.lang === cur.descLang && cand.text.length > cur.desc.length);
  if (better && cand.text) { cur.desc = cand.text; cur.descLang = cand.lang; cur.lang = cand.lang; }
  if (cl.score > cur.clusterScore) { cur.cluster = cl.key; cur.clusterScore = cl.score; }
  byUid.set(ident.uid, cur);
}

if (!DRY && updates.length) {
  for (let i = 0; i < updates.length; i += 200) {
    const chunk = updates.slice(i, i + 200);
    await db.batch(chunk.map((u) => ({
      sql: 'UPDATE catalog_items SET skill_uid=?, cluster=?, cluster_src=COALESCE(cluster_src,?) WHERE id=?',
      args: [u.uid, u.cluster, 'rule', u.id],
    })), 'write');
  }
  changed = updates.length;
}

/* ---------- 2. skills 表：按 uid 归并 ---------- */

const skillRows = [...byUid.values()];
if (!DRY && skillRows.length) {
  for (let i = 0; i < skillRows.length; i += 100) {
    const chunk = skillRows.slice(i, i + 100);
    await db.batch(chunk.map((s) => ({
      sql: `INSERT INTO skills (uid,name,repo,skill_path,url,description,lang,cluster,cluster_src,
              best_stars,best_installs,platforms,copies,first_seen_at,last_seen_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(uid) DO UPDATE SET
              name=excluded.name, repo=COALESCE(excluded.repo,skills.repo),
              skill_path=COALESCE(excluded.skill_path,skills.skill_path),
              url=COALESCE(excluded.url,skills.url),
              description=CASE WHEN excluded.description IS NOT NULL AND length(excluded.description)>
                COALESCE(length(skills.description),0) THEN excluded.description ELSE skills.description END,
              lang=COALESCE(excluded.lang,skills.lang), cluster=excluded.cluster,
              best_stars=MAX(excluded.best_stars,skills.best_stars),
              best_installs=MAX(excluded.best_installs,skills.best_installs),
              platforms=excluded.platforms, copies=excluded.copies,
              last_seen_at=excluded.last_seen_at`,
      args: [s.uid, s.name, s.repo, s.path,
             s.repo ? `https://github.com/${s.repo}` : null,
             s.desc, s.lang, s.cluster, 'rule',
             s.bestStars, s.bestInstalls,
             JSON.stringify(s.platforms.sort((a, b) => attributionRank(a) - attributionRank(b))),
             s.copies, now(), now()],
    })), 'write');
  }
}

/* ---------- 3. github_repos：六角色 ---------- */

const gh = (await db.execute('SELECT full_name, description, group_name, role FROM github_repos')).rows;
const roleUpdates = [];
for (const r of gh) {
  const role = classifyRole({ full_name: r.full_name, description: r.description });
  if (r.role !== role) roleUpdates.push({ full_name: r.full_name, role });
}
if (!DRY && roleUpdates.length) {
  for (let i = 0; i < roleUpdates.length; i += 200) {
    await db.batch(roleUpdates.slice(i, i + 200).map((r) => ({
      sql: 'UPDATE github_repos SET role=? WHERE full_name=?',
      args: [r.role, r.full_name],
    })), 'write');
  }
}

/* ---------- 报告 ---------- */

const clusterLabel = (k) => DOMAIN.clusters[clusterIndex(k)]?.label || k || '(空)';
const dist = new Map();
for (const r of rows) {
  const key = r.cluster ?? clusterOfSkill(r.name, r.description).key;
  const cur = dist.get(key) || { key, copies: 0, skills: 0, zh: 0, en: 0 };
  cur.copies += 1;
  dist.set(key, cur);
}
for (const s of skillRows) {
  const cur = dist.get(s.cluster) || { key: s.cluster, copies: 0, skills: 0, zh: 0, en: 0 };
  cur.skills += 1;
  if (s.lang === 'zh') cur.zh += 1; else if (s.lang === 'en') cur.en += 1;
  dist.set(s.cluster, cur);
}

const order = DOMAIN.clusters.map((c) => c.key);
console.log(`\n=== 1. 归并结果 ===`);
console.log(`副本记录 ${rows.length} 条  →  真实 skill ${skillRows.length} 个（去重率 ${((1 - skillRows.length / rows.length) * 100).toFixed(1)}%）`);
console.log(`本次更新 ${changed} 条 catalog 记录，${roleUpdates.length} 个仓库角色${DRY ? '（dry run，未写库）' : ''}`);

console.log(`\n=== 2. 8 簇分布 ===`);
console.table(order.map((k) => {
  const d = dist.get(k) || { copies: 0, skills: 0, zh: 0, en: 0 };
  return { 簇: clusterLabel(k), 副本: d.copies, 去重后: d.skills, 中文: d.zh, 英文: d.en };
}));

const roleDist = new Map();
for (const r of gh) {
  const role = r.role || classifyRole({ full_name: r.full_name, description: r.description });
  roleDist.set(role, (roleDist.get(role) || 0) + 1);
}
console.log(`\n=== 3. 仓库角色（${gh.length} 个）===`);
console.table([...roleDist.entries()].sort((a, b) => b[1] - a[1]).map(([role, n]) => ({ 角色: role, 数量: n })));

const dupTop = [...byUid.values()].sort((a, b) => b.copies - a.copies).slice(0, 5);
console.log(`\n=== 4. 重复最多的 skill ===`);
console.table(dupTop.map((s) => ({ uid: s.uid.slice(0, 52), 副本: s.copies, 平台: s.platforms.join(',') })));
