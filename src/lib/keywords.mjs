/**
 * 种子关键词词表（三组）
 * 结构词用于筛 SKILL.md 文件；业务词/工具词用于定位仓库。
 * 二期可搬到数据库表由 UI 维护。
 */

export const FORMAT_WORDS = [
  'SKILL.md',
  'claude skill',
  'agent skill',
  'anthropic skill',
];

export const DOMAIN_WORDS = [
  '短剧',
  '剧本',
  '微短剧',
  '分镜',
  '竖屏剧',
  'script writing',
  'screenplay',
  'storyboard',
  'TikTok drama',
  'short drama',
];

export const TOOL_WORDS = [
  '即梦',
  'Jimeng',
  'Seedance',
  'seedance skill',
  '字节跳动 视频生成',
  'volcengine seedance',
];

/** 组装成 GitHub 搜索查询：优先高精度组合，再补宽召回 */
export function buildQueries() {
  const queries = new Set();
  for (const t of TOOL_WORDS) {
    queries.add(`${t} skill in:name,description,readme`);
  }
  for (const d of DOMAIN_WORDS) {
    queries.add(`${d} SKILL.md in:readme`);
    queries.add(`${d} skill in:name,description`);
  }
  for (const f of FORMAT_WORDS.slice(1)) {
    queries.add(`${f} script OR drama OR screenplay in:readme`);
  }
  return [...queries];
}

/** 判定仓库描述/README 是否与短剧创作领域相关（粗筛，关键词命中即入候选） */
const HINTS = [...DOMAIN_WORDS, ...TOOL_WORDS].map((w) => w.toLowerCase());

export function looksRelevant(text = '') {
  const t = text.toLowerCase();
  return HINTS.some((h) => t.includes(h));
}
