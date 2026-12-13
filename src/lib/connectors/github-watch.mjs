import crypto from 'node:crypto';
import { config } from '../config.mjs';
import { seedWatchRepos, getWatchRepos, markRepoChecked, upsertRepoSkill } from '../db.mjs';
import { WATCH_REPOS, SEARCH_QUERIES } from '../sources.mjs';

const sha256 = (s) => crypto.createHash('sha256').update(s || '').digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 领域相关性粗筛（与聚合搜索共用词表思路） */
const HINTS = SEARCH_QUERIES.map((q) => q.toLowerCase());
function looksRelevant(text = '') {
  const t = text.toLowerCase();
  return HINTS.some((h) => t.includes(h));
}

/**
 * 从 README 解析 skill 条目。
 * 支持两类常见格式：
 *  1) 表格：| [owner/repo](github url) | 描述 |
 *  2) 列表：- [name](github url) — 描述
 * 只取指向 GitHub 仓库的链接（github.com/owner/repo），排除 badge/文档/图片。
 */
export function parseReadme(readme, owner, repo) {
  const found = new Map();
  const lines = readme.split('\n');
  // 每次循环新建正则，避免全局 lastIndex 状态污染
  const makeRe = () => /\[([^\]]{1,120})\]\(https:\/\/github\.com\/([^\s/)]+)\/([^\s/)]+)(?:\/[^)]*)?\)/g;

  for (const line of lines) {
    if (!/github\.com/.test(line)) continue;
    let m;
    const linkRe = makeRe();
    while ((m = linkRe.exec(line)) !== null) {
      const [, label, linkOwner, linkRepo] = m;
      const fullUrl = `https://github.com/${linkOwner}/${linkRepo}`;
      // 排除明显非 skill 的链接
      if (/badge|shields|awesome\.re|star-history|sponsor|discord|issues|pull|blob|raw|releases/i.test(fullUrl)) continue;
      const cleanRepo = linkRepo.replace(/[.)]$/, '');
      if (!cleanRepo || cleanRepo.startsWith('topics')) continue;
      if (/^(badge|logo|image|alt)$/i.test(label.trim())) continue;
      // 描述：去掉所有 markdown 链接语法后的剩余文本（用独立正则，避免污染 exec 的 lastIndex）
      let desc = line
        .replace(/\[[^\]]{0,120}\]\([^)]{0,300}\)/g, ' ')
        .replace(/[|`*_>#-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 400);
      const key = `${linkOwner}/${cleanRepo}`;
      if (!found.has(key)) {
        found.set(key, {
          owner,
          repo,
          skill_name: label.trim() || cleanRepo,
          skill_url: `https://github.com/${linkOwner}/${cleanRepo}`,
          description: desc,
          stars: 0,
          raw_line: line.trim().slice(0, 500),
        });
      }
    }
  }
  return [...found.values()];
}

/** 只拉 README raw，一次一个仓库 */
async function fetchReadme(owner, repo) {
  const candidates = ['README.md', 'readme.md', 'README.MD'];
  for (const path of candidates) {
    const url = `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${path}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (res.ok) return await res.text();
    } catch { /* 试下一个 */ }
  }
  return null;
}

/** 监控所有 watch 仓库：拉 README → 解析 → 落库。不抓文件树、不抓单个 skill 内容。 */
export async function watchRepos({ limit = config.watch.maxReposPerRun, onlyRelevant = true } = {}) {
  const repos = (await getWatchRepos(true)).slice(0, limit);
  const stats = { items_new: 0, items_upd: 0, items_seen: 0, errors: 0, repos_checked: 0, relevant: 0 };

  for (const r of repos) {
    try {
      const readme = await fetchReadme(r.owner, r.repo);
      if (!readme) { stats.errors++; console.warn(`  [skip] ${r.owner}/${r.repo} 无 README`); continue; }
      const hash = sha256(readme);
      const changed = hash !== r.last_readme_hash;
      stats.repos_checked++;

      const items = parseReadme(readme, r.owner, r.repo);
      stats.items_seen += items.length;
      let repoRelevant = 0;
      for (const item of items) {
        if (onlyRelevant && !looksRelevant(`${item.skill_name} ${item.description}`)) continue;
        stats.relevant++;
        repoRelevant++;
        await upsertRepoSkill(item);
        if (changed) stats.items_new++; else stats.items_upd++;
      }
      await markRepoChecked(r.owner, r.repo, hash);
      console.log(`  [ok] ${r.owner}/${r.repo}: ${items.length} 链接, ${repoRelevant} 相关${changed ? ' (README 变化)' : ''}`);
    } catch (e) {
      stats.errors++;
      console.warn(`  [err] ${r.owner}/${r.repo}: ${e.message}`);
    }
    await sleep(config.watch.requestDelayMs);
  }
  return stats;
}

/** 首次运行：把调研清单灌入 watch_repos */
export async function ensureSeeded() {
  const added = await seedWatchRepos(WATCH_REPOS);
  console.log(`监控仓库清单：新增 ${added} 个（共 ${WATCH_REPOS.length} 个调研所得）`);
  return added;
}
