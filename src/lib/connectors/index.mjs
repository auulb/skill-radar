import crypto from 'node:crypto';
import https from 'node:https';
import zlib from 'node:zlib';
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

/* ---------- 原生 https 客户端（v0.06） ----------
 * agentskill.sh 会挂住 Node 的全局 fetch（undici）：TCP/TLS 都连上了，但响应永远读不完，
 * 最后只能靠 AbortController 掐断 —— 表现就是「超时未返回」。curl / node:https 同地址 800ms 就有数据。
 * 所以对这类站点走原生 https，并复用 keep-alive，避免每次搜索都重新握一次 TLS。 */
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 8 });

function fetchJsonHttps(url, { headers = {}, timeoutSec = 15 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({
      hostname: u.hostname,
      port: u.port || 443,
      path: `${u.pathname}${u.search}`,
      method: 'GET',
      agent: httpsAgent,
      headers: {
        'User-Agent': UA,
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate, br',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        ...headers,
      },
    }, (res) => {
      if (res.statusCode >= 400) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      let stream = res;
      if (enc === 'gzip') stream = res.pipe(zlib.createGunzip());
      else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
      else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
      const chunks = [];
      stream.on('data', (c) => chunks.push(c));
      stream.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(new Error('响应不是合法 JSON')); }
      });
      stream.on('error', reject);
    });
    req.setTimeout(timeoutSec * 1000, () => req.destroy(new Error(`超时 ${timeoutSec}s`)));
    req.on('error', reject);
    req.end();
  });
}

/* 冷启动预热：进程刚起来时第一次 DNS + TLS 要好几秒，慢源会因此整段被判「超时未返回」。
   模块加载时先各打一次 limit=1 的空查询，把 keep-alive 连接池和 DNS 缓存都焐热；
   失败完全不影响主流程。构建阶段跳过，免得 next build 时白打两次请求。 */
let warmedUp = false;
export function warmupConnectors() {
  if (warmedUp || process.env.NEXT_PHASE === 'phase-production-build') return;
  warmedUp = true;
  for (const u of [
    'https://agentskill.sh/api/skills?q=storyboard&limit=1&page=1',
    'https://skillselion.com/api/v1/listings?q=storyboard&limit=1',
  ]) fetchJsonHttps(u, { timeoutSec: 9 }).catch(() => { /* 预热失败无所谓 */ });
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

/** agentskill.sh：带质量分 / 热榜分 / 安装量。注意：必须走原生 https，全局 fetch 会挂死（见 fetchJsonHttps 注释） */
export async function searchAgentskill(query, limit) {
  const url = `https://agentskill.sh/api/skills?q=${encodeURIComponent(query)}&limit=${limit}&page=1`;
  const data = await fetchJsonHttps(url, { timeoutSec: 12 });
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

/** skills.sh（Vercel）：API 强制 Vercel OIDC（401），本机 / CI / 未开 OIDC 的部署一律拿不到。
 *  v0.06 起不再当数据源（CONNECTORS 里已移除），只保留站内搜入口卡片，见 platforms.mjs。 */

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
  let data;
  try {
    data = await fetchJson(url, { retries: 0 });
  } catch (e) {
    // 部分云机房出口会被站点的风控挡成 403（不同 TLS 指纹结果不同，实测本机并发 10 个请求全 200）。
    // 这种失败换原生 https 再试一次，仍失败才如实报错 —— 前端会把「整段回空」折叠成一行不可用提示。
    if (!/403|429|aborted|terminated|fetch failed|超时|时间/i.test(String(e.message))) throw e;
    data = await fetchJsonHttps(url, { timeoutSec: 10 });
  }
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

/**
 * v0.06：按可用性排序（与 ATTRIBUTION_ORDER 一致）。
 * skillssh 已摘掉 —— 它的 API 强制 Vercel OIDC，从来没有真正通过数据，只留跳转卡片。
 * 没有「needs 凭据才启用」的连接器了：拿不到凭据的源不该以「未启用」的残骸出现在结果里。
 */
export const CONNECTORS = [
  { id: 'claudeskills', fn: searchClaudeSkills },
  { id: 'skillmd', fn: searchSkillmd },
  { id: 'skillhub', fn: searchSkillhub },
  { id: 'clawhub', fn: searchClawhub },
  { id: 'cocoloop', fn: searchCocoloop },
  { id: 'agentskill', fn: searchAgentskill },
  { id: 'skillsmp', fn: searchSkillsMp },
  /* 只给离线采集用：Vercel 出口对它 403，放进实时搜索只会每次多一条「本轮不可用」。
     批量采集（npm run aggregate，跑在 CI / 本机）仍然吃它，配额与风控都宽松得多。 */
  { id: 'skillselion', fn: searchSkillselion, offlineOnly: true },
];

warmupConnectors();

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
