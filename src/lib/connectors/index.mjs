import crypto from 'node:crypto';
import { config } from '../config.mjs';
import { SEARCH_QUERIES } from '../sources.mjs';
import { PLATFORMS } from '../platforms.mjs';
import { inDomain } from '../domain.mjs';

/**
 * 领域相关性判定（v3：改用完整领域包，不再只认那 17 个采集词）
 * 旧写法只看 SEARCH_QUERIES，导致「配音 / 剪辑 / 投放 / 角色」四个簇的命中被误杀 ——
 * 那四个簇根本没有对应的采集词。现在交给 domain.inDomain()：
 * 8 个簇的词表 + 16 个生态实体 + 负向词，一起判断。
 */
export function looksRelevant(text = '') {
  return inDomain(text);
}

const sha256 = (s) => crypto.createHash('sha256').update(s || '').digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36 skill-radar/0.2';

async function fetchJson(url, { headers = {}, timeoutSec = config.aggregate.timeoutSec, retries = 1 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutSec * 1000);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, signal: ctrl.signal });
      if (res.status === 429 || res.status >= 500) {
        const body = await res.text().catch(() => '');
        if (attempt < retries && res.status >= 500) { await sleep(800); continue; }
        const quota = /QUOTA|quota|rate limit/i.test(body) ? '（配额用尽/限流）' : '';
        throw new Error(`HTTP ${res.status}${quota}`);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }
}

/** 标准化结果 → catalog_item 形状（extra 只给前端即时展示，不落库） */
function normalize({ platform, platform_id, name, description, category, stars, source_repo, source_url, raw, query, extra }) {
  return {
    platform,
    platform_id: String(platform_id || name).slice(0, 200),
    name: String(name || '').slice(0, 200),
    description: (description || '').slice(0, 4000),
    category: category || null,
    stars: Number(stars) || 0,
    source_repo: source_repo || null,
    source_url: source_url || null,
    raw: raw ? JSON.stringify(raw).slice(0, 8000) : null,
    query,
    extra: extra || null,
    content_hash: sha256(`${name}|${description}`),
  };
}

const extractRepo = (url) => {
  if (!url) return null;
  const m = url.match(/github\.com\/([^/\s]+)\/([^/\s#?]+)/);
  return m ? `${m[1]}/${m[2]}` : null;
};

/* ================= 连接器实现 ================= */

/** claudeskills.info：公开 API，中文语义好 */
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
    extra: { installs: r.install_count ?? r.installs ?? null },
  }));
}

/** agentskill.sh：带质量分 / 热榜分 / 安装量 */
export async function searchAgentskill(query, limit) {
  const url = `https://agentskill.sh/api/skills?q=${encodeURIComponent(query)}&limit=${limit}&page=1`;
  const data = await fetchJson(url);
  return (data.data || []).map((r) => normalize({
    platform: 'agentskill',
    platform_id: r.slug || r._id,
    name: r.name || r.slug,
    description: r.description,
    category: r.category,
    stars: r.githubStars,
    source_repo: r.githubOwner && r.githubRepo ? `${r.githubOwner}/${r.githubRepo}` : null,
    source_url: r.repositoryUrl || (r.githubOwner ? `https://github.com/${r.githubOwner}/${r.githubRepo}` : null),
    raw: r,
    query,
    extra: {
      installs: r.installCount ?? null,
      hot: r.hotScore ?? null,
      quality: r.contentQualityScore || null,
      security: r.securityScore ?? null,
      path: r.githubPath || null,
    },
  }));
}

/** skillmd.com：逐条公开安全扫描结论 + 安装量 */
export async function searchSkillmd(query, limit) {
  const url = `https://skillmd.com/api/search?q=${encodeURIComponent(query)}&limit=${limit}`;
  const data = await fetchJson(url);
  return (data.items || []).map((r) => normalize({
    platform: 'skillmd',
    platform_id: r.slug,
    name: r.title || r.slug,
    description: r.description,
    category: r.category,
    stars: r.repo_stars,
    source_repo: extractRepo(`https://github.com/${r.slug}`),
    source_url: `https://skillmd.com/skills/${r.slug}`,
    raw: r,
    query,
    extra: {
      installs: r.install_count ?? null,
      verdict: r.verdict || null,
      agents: r.agents || null,
      type: r.type || null,
    },
  }));
}

/** SkillsMP：覆盖最广；无 key 时每天 50 次配额 */export async function searchSkillsMp(query, limit) {
  const headers = config.SkillsMpKey ? { Authorization: `Bearer ${config.SkillsMpKey}` } : {};
  const url = `https://skillsmp.com/api/v1/skills/search?q=${encodeURIComponent(query)}&limit=${limit}`;
  const data = await fetchJson(url, { headers, retries: 0 });
  const skills = data?.data?.skills || data?.skills || [];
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
    extra: { installs: r.installCount ?? null },
  }));
}

/** skills.sh（Vercel）：必须带 Vercel OIDC，只有部署在 Vercel 上才有 */
export async function searchSkillsSh(query, limit) {
  const token = process.env.VERCEL_OIDC_TOKEN || '';
  if (!token) throw new Error('需 Vercel OIDC（本地不可用）');
  const url = `https://skills.sh/api/v1/skills/search?q=${encodeURIComponent(query)}&limit=${limit}`;
  const data = await fetchJson(url, { headers: { Authorization: `Bearer ${token}` }, retries: 0 });
  if (data?.error) throw new Error(data.message || data.error);
  const items = data?.skills || data?.data?.skills || data?.results || [];
  return items.map((r) => normalize({
    platform: 'skillssh',
    platform_id: r.id || r.slug || r.name,
    name: r.name || r.slug,
    description: r.description,
    category: r.category || null,
    stars: r.stars ?? r.githubStars,
    source_repo: r.repo || extractRepo(r.url || r.repositoryUrl),
    source_url: r.url || r.repositoryUrl,
    raw: r,
    query,
    extra: { installs: r.installs ?? r.installCount ?? null },
  }));
}

/** ClawHub：OpenClaw 生态的技能注册中心（clawhub.com 会 307 到 clawhub.ai） */
export async function searchClawhub(query, limit) {
  const url = `https://clawhub.ai/api/search?q=${encodeURIComponent(query)}&limit=${limit}`;
  const data = await fetchJson(url);
  return (data.results || []).map((r) => normalize({
    platform: 'clawhub',
    platform_id: r.id || r.install?.reference,
    name: r.displayName || r.slug,
    description: r.summary || r.description || '',
    category: (r.categories || [])[0] || null,
    stars: 0,
    source_repo: extractRepo(r.links?.source) || extractRepo(r.install?.sourceUrl),
    source_url: r.canonicalUrl ? `https://clawhub.ai${r.canonicalUrl}` : 'https://clawhub.ai',
    raw: r,
    query,
    extra: {
      downloads: r.downloads ?? null,
      score: r.score ?? null,
      trust: r.trust?.level || r.trust?.score || r.trust?.tier || null,
      official: !!r.official,
      owner: r.ownerHandle || r.owner?.handle || null,
    },
  }));
}

/** 腾讯 SkillHub：api.skillhub.cn 公开搜索接口，带中文描述与安装量 */
export async function searchSkillhub(query, limit) {
  const url = `https://api.skillhub.cn/api/v1/search?q=${encodeURIComponent(query)}&limit=${limit}`;
  const data = await fetchJson(url);
  return (data.results || data.data || []).map((r) => normalize({
    platform: 'skillhub',
    platform_id: r.slug || r.name,
    name: r.displayName || r.name,
    description: r.description_zh || r.description || r.summary,
    category: r.category,
    stars: r.stars,
    source_repo: null,
    source_url: r.homepage || `https://skillhub.cn/skills/${r.namespace || r.owner_name || ''}/${r.slug || r.name}`,
    raw: r,
    query,
    extra: {
      downloads: r.downloads ?? null,
      installs: r.installs ?? null,
      score: r.score ?? null,
      version: r.version || null,
      publisher: r.publisher || r.owner_name || null,
      zh: r.description_zh ? true : false,
    },
  }));
}

/** CocoLoop（当贝 / Molili 技能商店，国内 OpenClaw 用户首选） */
export async function searchCocoloop(query, limit) {
  const url = `https://api.cocoloop.cn/api/v1/store/skills?page=1&page_size=${limit}&keyword=${encodeURIComponent(query)}&sort=downloads`;
  const data = await fetchJson(url);
  const items = data?.data?.items || [];
  return items.map((r) => normalize({
    platform: 'cocoloop',
    platform_id: r.id,
    name: r.name,
    description: r.brief || r.subtitle,
    category: r.category,
    stars: Number(r.github_stars) || 0,
    source_repo: null,
    source_url: `https://hub.cocoloop.cn/skills/${r.id}`,
    raw: r,
    query,
    extra: {
      downloads: r.downloads ?? null,
      favorites: r.favorites ?? null,
      security: r.security_level || null,
      credibility: r.source_credibility || null,
      icon: r.icon || null,
      download_url: r.download_url || null,
    },
  }));
}

/**
 * Skillselion：独立索引，公开 API 无需 key（v3 新增，唯一值得写连接器的源）
 * 独家信号：installs / installsLastDay / repoPushedAt / riskLevel / qualityTier
 * 注意：搜索只吃英文/拉丁词，中文查询返回 0 条 —— 所以领域包的中英检索式都要跑
 */
export async function searchSkillselion(query, limit) {
  const url = `https://skillselion.com/api/v1/listings?q=${encodeURIComponent(query)}&limit=${limit}`;
  const data = await fetchJson(url);
  return (data.items || []).map((r) => {
    const m = /^skill:([^#]+)#(.+)$/.exec(r.id || '');
    const repo = r.repo || m?.[1] || null;
    const path = r.skillDir || m?.[2] || null;
    return normalize({
      platform: 'skillselion',
      platform_id: r.id || `${repo}#${r.name}`,
      name: r.name,
      description: r.summary || r.description,
      category: r.verticalCategory || r.category,
      stars: r.stars,
      source_repo: repo,
      source_url: repo ? `https://github.com/${repo}` : 'https://skillselion.com',
      raw: { id: r.id, stage: r.stage, tool: r.tool, category: r.category, qualityTier: r.qualityTier },
      query,
      extra: {
        installs: r.installs ?? null,
        installsLastDay: r.installsLastDay ?? 0,
        pushedAt: r.repoPushedAt || null,
        path,
        verdict: r.riskLevel || null,
        quality: r.qualityTier || null,
        official: !!r.officialVendor,
        stage: r.stage || null,
      },
    });
  });
}

/* ================= 注册表 ================= */

export const CONNECTORS = [
  { id: 'claudeskills', fn: searchClaudeSkills },
  { id: 'agentskill', fn: searchAgentskill },
  { id: 'skillmd', fn: searchSkillmd },
  { id: 'clawhub', fn: searchClawhub },
  { id: 'skillhub', fn: searchSkillhub },
  { id: 'cocoloop', fn: searchCocoloop },
  { id: 'skillsmp', fn: searchSkillsMp },
  { id: 'skillselion', fn: searchSkillselion },
  // 需要运行时注入的凭据，没有就跳过（不当作失败）
  { id: 'skillssh', fn: searchSkillsSh, needs: 'VERCEL_OIDC_TOKEN' },
];

const connectorName = (id) => PLATFORMS.find((p) => p.api === id)?.name || id;

/**
 * 并行查询多个平台
 * @returns {{results:Array, platforms:Array, errors:string[], raw:number, ms:number}}
 */
export async function searchPlatforms(query, { limit = 12, ids = null, relevantOnly = false } = {}) {
  const wanted = CONNECTORS.filter((c) => !ids || ids.includes(c.id));
  const targets = wanted.filter((c) => !c.needs || process.env[c.needs]);
  // 凭据缺失的平台不报错，单独标记为 skipped，前端显示「未启用」
  const skipped = wanted.filter((c) => c.needs && !process.env[c.needs])
    .map((c) => ({ id: c.id, name: connectorName(c.id), ok: false, skipped: true, count: 0, kept: 0, ms: 0, error: `未配置 ${c.needs}` }));
  const started = Date.now();

  const settled = await Promise.allSettled(targets.map(async (c) => {
    const t0 = Date.now();
    const items = await c.fn(query, limit);
    return { id: c.id, items, ms: Date.now() - t0 };
  }));

  const results = [];
  const platforms = [];
  const errors = [];
  let raw = 0;

  settled.forEach((s, i) => {
    const c = targets[i];
    if (s.status === 'fulfilled') {
      const kept = relevantOnly
        ? s.value.items.filter((it) => looksRelevant(`${it.name} ${it.description}`))
        : s.value.items;
      raw += s.value.items.length;
      results.push(...kept);
      platforms.push({ id: c.id, name: connectorName(c.id), ok: true, count: s.value.items.length, kept: kept.length, ms: s.value.ms });
    } else {
      const msg = String(s.reason?.message || s.reason || '未知错误');
      errors.push(`${connectorName(c.id)}: ${msg}`);
      platforms.push({ id: c.id, name: connectorName(c.id), ok: false, count: 0, kept: 0, ms: 0, error: msg });
    }
  });

  results.sort((a, b) => (b.stars || 0) - (a.stars || 0));

  return { results, platforms: [...platforms, ...skipped], errors, raw, ms: Date.now() - started };
}

/** 采集脚本用：跑全部已接入平台 + 领域过滤 */
export async function aggregateSearch(query, limit = config.aggregate.resultLimit, { relevantOnly = true } = {}) {
  const { results, errors, raw } = await searchPlatforms(query, { limit, relevantOnly });
  for (const e of errors) console.warn(`  ! ${e}`);
  return { results, errors, raw };
}
