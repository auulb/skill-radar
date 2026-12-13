/**
 * Skill 唯一身份（v3 去重的地基）
 *
 * 问题：同一个 skill 被 5 个平台各收录一次，893 条里只有 411 个真实身份（54% 重复）。
 * 解法：不再用 (platform, platform_id) 当身份，改用「仓库 + 目录路径」，
 *       没有仓库时退化为「名字 slug」，并显式标注可信度，方便 UI 提示。
 *
 * uid 形态：
 *   repo 形态   owner/repo#path/to/skill
 *   repo 兜底   owner/repo#name:storyboard-creation
 *   无 repo     name:storyboard-creation
 */

const REPO_RE = /github\.com\/([^/\s]+)\/([^/\s#?]+)/i;

/** 从任意 URL 里抽 owner/repo */
export function repoFromUrl(url) {
  if (!url) return null;
  const m = String(url).match(REPO_RE);
  if (!m) return null;
  return `${m[1]}/${m[2].replace(/\.git$/i, '')}`;
}

/** 从 GitHub URL 里抽目录路径：/blob/main/skills/x/SKILL.md → skills/x */
export function pathFromUrl(url) {
  if (!url) return null;
  const m = String(url).match(/github\.com\/[^/]+\/[^/]+\/(?:blob|tree)\/[^/]+\/(.+?)(?:\/SKILL\.md)?$/i);
  if (!m) return null;
  return m[1].replace(/\/SKILL\.md$/i, '').replace(/^\/+|\/+$/g, '') || null;
}

/** 归一化路径：去扩展名、去重斜杠、小写（GitHub 路径大小写敏感，但去重时按不敏感更稳） */
function normPath(p) {
  if (!p) return null;
  const s = String(p)
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/\/?SKILL\.md$/i, '')
    .replace(/^\/+|\/+$/g, '');
  return s ? s.toLowerCase() : null;
}

/** 名字 slug：小写、字母数字连字符 */
export function slug(name = '') {
  return String(name)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/**
 * 计算一个 catalog 条目的唯一身份
 * @param {{source_repo?:string, source_url?:string, name?:string, extra?:object}} item
 * @returns {{uid:string, repo:string|null, path:string|null, kind:'repo-path'|'repo-name'|'name'}}
 */
export function skillIdentity(item = {}) {
  const repo = (item.source_repo || repoFromUrl(item.source_url) || '').toLowerCase().replace(/\.git$/i, '') || null;
  const path = normPath(item.extra?.path || pathFromUrl(item.source_url) || null);
  const nm = slug(item.name || '');
  if (repo && path) return { uid: `${repo}#${path}`, repo, path, kind: 'repo-path' };
  if (repo && nm) return { uid: `${repo}#name:${nm}`, repo, path: null, kind: 'repo-name' };
  return { uid: `name:${nm || 'unknown'}`, repo: null, path: null, kind: 'name' };
}
