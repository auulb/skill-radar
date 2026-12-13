import crypto from 'node:crypto';
import { config } from '../config.mjs';
import { SEARCH_QUERIES } from '../sources.mjs';

/** 领域相关性粗筛：描述或名称必须命中短剧/剧本/即梦/Seedance 等词 */
const HINTS = SEARCH_QUERIES.map((q) => q.toLowerCase());
export function looksRelevant(text = '') {
  const t = text.toLowerCase();
  return HINTS.some((h) => t.includes(h));
}

const sha256 = (s) => crypto.createHash('sha256').update(s || '').digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, { headers = {}, timeoutSec = config.aggregate.timeoutSec, retries = 2 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutSec * 1000);
    try {
      const res = await fetch(url, { headers, signal: ctrl.signal });
      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          const wait = (res.status === 429 ? 5000 : 1000) * (attempt + 1);
          await sleep(wait);
          continue;
        }
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }
}

/** 标准化结果 → catalog_item 形状 */
function normalize({ platform, platform_id, name, description, category, stars, source_repo, source_url, raw, query }) {
  return {
    platform,
    platform_id,
    name,
    description: (description || '').slice(0, 4000),
    category: category || null,
    stars: Number(stars) || 0,
    source_repo: source_repo || null,
    source_url: source_url || null,
    raw: raw ? JSON.stringify(raw).slice(0, 8000) : null,
    query,
    content_hash: sha256(`${name}|${description}`),
  };
}

/* ---------- 连接器实现 ---------- */

export async function searchClaudeSkills(query, limit) {
  const url = `https://claudeskills.info/api/v1/search?q=${encodeURIComponent(query)}&limit=${limit}`;
  const data = await fetchJson(url);
  return (data.results || []).map((r) => normalize({
    platform: 'claudeskills',
    platform_id: r.slug || r.name,
    name: r.name,
    description: r.description,
    category: r.category,
    stars: r.stars,
    source_repo: r.source?.repo,
    source_url: r.source?.url,
    raw: r,
    query,
  }));
}

export async function searchSkillsMp(query, limit) {
  // 实测无需 API Key 即可搜；有 key 时带上以获得更高配额
  const headers = config.SkillsMpKey ? { Authorization: `Bearer ${config.SkillsMpKey}` } : {};
  const url = `https://skillsmp.com/api/v1/skills/search?q=${encodeURIComponent(query)}&limit=${limit}`;
  const data = await fetchJson(url, { headers });
  const skills = data?.data?.skills || [];
  return skills.map((r) => normalize({
    platform: 'skillsmp',
    platform_id: r.id || `${r.author}/${r.name}`,
    name: r.name,
    description: r.description,
    category: r.contentLanguage || null,
    stars: r.stars,
    source_repo: extractRepo(r.githubUrl),
    source_url: r.githubUrl || r.skillUrl,
    raw: r,
    query,
  }));
}

function extractRepo(url) {
  if (!url) return null;
  const m = url.match(/github\.com\/([^/]+\/[^/]+)/);
  return m ? m[1] : null;
}

/* ---------- 注册表 ---------- */

export const CONNECTORS = [
  { id: 'claudeskills', name: 'claudeskills.info', fn: searchClaudeSkills, enabled: true },
  { id: 'skillsmp', name: 'SkillsMP', fn: searchSkillsMp, enabled: true },
  // 以下平台 API 未验证，占位 disabled；验证后打开即可
  { id: 'skillshub', name: 'skills.sh', fn: null, enabled: false, note: '需 Vercel OIDC' },
  { id: 'lobehub', name: 'LobeHub', fn: null, enabled: false, note: 'API 待验证' },
  { id: 'agentskill', name: 'agentskill.sh', fn: null, enabled: false, note: 'API 待验证' },
  { id: 'skillmd', name: 'SkillMD', fn: null, enabled: false, note: 'API 待验证' },
];

/** 跨连接器聚合搜索：单个失败不影响其他；无需相关可传 {relevantOnly:false} */
export async function aggregateSearch(query, limit = config.aggregate.resultLimit, { relevantOnly = true } = {}) {
  const results = [];
  const errors = [];
  let raw = 0;
  for (const c of CONNECTORS.filter((x) => x.enabled && x.fn)) {
    try {
      const items = await c.fn(query, limit);
      raw += items.length;
      const kept = relevantOnly
        ? items.filter((it) => looksRelevant(`${it.name} ${it.description}`))
        : items;
      results.push(...kept);
      console.log(`  [${c.name}] ${query} → ${items.length} 条，领域相关 ${kept.length} 条`);
    } catch (e) {
      errors.push(`${c.name}: ${e.message}`);
      console.warn(`  [${c.name}] 失败: ${e.message}`);
    }
    await sleep(config.aggregate.requestDelayMs);
  }
  return { results, errors, raw };
}
