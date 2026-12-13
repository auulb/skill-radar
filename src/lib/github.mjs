import { config } from './config.mjs';

const API = 'https://api.github.com';

function headers() {
  const h = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'skill-radar/0.1',
  };
  if (config.githubToken) h.Authorization = `Bearer ${config.githubToken}`;
  return h;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function request(path, { retries = 2 } = {}) {
  const url = path.startsWith('http') ? path : `${API}${path}`;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, { headers: headers() });
    if (res.status === 200) return await res.json();
    if (res.status === 403 || res.status === 429) {
      const reset = Number(res.headers.get('x-ratelimit-reset') || 0);
      const waitMs = reset ? Math.max(reset * 1000 - Date.now(), 1000) : 5000 * (attempt + 1);
      console.warn(`  [rate-limit] ${res.status}，等待 ${Math.round(waitMs / 1000)}s 后重试 (${attempt + 1}/${retries})`);
      if (attempt < retries) { await sleep(Math.min(waitMs, 60000)); continue; }
    }
    if (res.status === 404) return null;
    if (attempt < retries) { await sleep(1000 * (attempt + 1)); continue; }
    const body = await res.text().catch(() => '');
    throw new Error(`GitHub ${res.status} ${path} :: ${body.slice(0, 200)}`);
  }
}

/** 搜索仓库 */
export async function searchRepos(query, page = 1, perPage = 100) {
  const data = await request(`/search/repositories?q=${encodeURIComponent(query)}&sort=updated&order=desc&per_page=${perPage}&page=${page}`);
  return data?.items ?? [];
}

/** 递归列出仓库文件树，找出所有 SKILL.md（大小写不敏感，文件名恰好为 skill.md） */
export async function findSkillFiles(owner, repo, defaultBranch) {
  const data = await request(`/repos/${owner}/${repo}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`);
  if (!data?.tree) return [];
  return data.tree
    .filter((n) => n.type === 'blob' && /^skill\.md$/i.test(n.path.split('/').pop()))
    .map((n) => n.path);
}

/** 拉 SKILL.md 原文 */
export async function fetchFileContent(owner, repo, filePath, branch) {
  const data = await request(`/repos/${owner}/${repo}/contents/${filePath.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`);
  if (!data?.content) return null;
  return Buffer.from(data.content, 'base64').toString('utf8');
}

export { sleep, request };
