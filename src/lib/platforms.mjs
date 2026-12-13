/**
 * 平台矩阵：所有已知的 Agent Skill 平台 + GitHub 发现源
 * 调研/实测时间：2026-12-13（curl 实测，status 字段区分「API 直连」与「仅跳转」）
 *
 * 字段说明
 *  - search: 人在浏览器里用的搜索地址，{q} 会被替换为关键词
 *  - api:    能真正在后端调用的连接器 id（null = 只能跳转）
 *  - group:  skills（技能平台）| github（GitHub 发现源）
 */

export const PLATFORMS = [
  {
    id: 'claudeskills',
    name: 'claudeskills.info',
    home: 'https://claudeskills.info',
    search: 'https://claudeskills.info/skills?q={q}',
    api: 'claudeskills',
    scale: '~25 万',
    region: 'global',
    group: 'skills',
    note: '公开搜索 API，支持中文语义检索，返回 stars + 来源仓库',
    status: 'api',
  },
  {
    id: 'agentskill',
    name: 'agentskill.sh',
    home: 'https://agentskill.sh',
    search: 'https://agentskill.sh/?q={q}',
    api: 'agentskill',
    scale: '~11 万',
    region: 'global',
    group: 'skills',
    note: '带内容质量分/热榜分/安装量，命中率高',
    status: 'api',
  },
  {
    id: 'skillmd',
    name: 'SkillMD',
    home: 'https://skillmd.com',
    search: 'https://skillmd.com/search?q={q}',
    api: 'skillmd',
    scale: '113 万+',
    region: 'global',
    group: 'skills',
    note: '逐条公开第三方安全扫描结论（verdict），带安装量',
    status: 'api',
  },
  {
    id: 'clawhub',
    name: 'ClawHub',
    home: 'https://clawhub.ai',
    search: 'https://clawhub.ai/search?q={q}',
    api: 'clawhub',
    scale: 'OpenClaw 生态',
    region: 'global',
    group: 'skills',
    note: 'OpenClaw 官方技能注册中心，带 trust / 下载量（clawhub.com 会 307 到 clawhub.ai）',
    status: 'api',
  },
  {
    id: 'skillhub',
    name: '腾讯 SkillHub',
    home: 'https://skillhub.cn',
    search: 'https://skillhub.cn/search?q={q}',
    api: 'skillhub',
    scale: '国内',
    region: 'cn',
    group: 'skills',
    note: '中文检索、三线审核、TRACE 评测；api.skillhub.cn 公开搜索接口',
    status: 'api',
  },
  {
    id: 'cocoloop',
    name: 'CocoLoop',
    home: 'https://hub.cocoloop.cn',
    search: 'https://hub.cocoloop.cn/skills?keyword={q}',
    api: 'cocoloop',
    scale: '5000+ 国内',
    region: 'cn',
    group: 'skills',
    note: '当贝 / Molili 技能商店，CLS 安全评级 + 国内 CDN，OpenClaw 一键装',
    status: 'api',
  },
  {
    id: 'skillsmp',
    name: 'SkillsMP',
    home: 'https://skillsmp.com',
    search: 'https://skillsmp.com/?q={q}',
    api: 'skillsmp',
    scale: '400 万+',
    region: 'global',
    group: 'skills',
    note: '全网抓取型索引，覆盖最广；无 Key 时每天 50 次配额',
    status: 'api',
  },
  {
    id: 'skillssh',
    name: 'skills.sh (Vercel)',
    home: 'https://skills.sh',
    search: 'https://skills.sh/search?q={q}',
    api: 'skillssh',
    scale: '9 万+',
    region: 'global',
    group: 'skills',
    note: '事实标准，有真实安装量遥测；API 需 Vercel OIDC（部署在 Vercel 时才可用）',
    status: 'api',
  },
  {
    id: 'lobehub',
    name: 'LobeHub Skills',
    home: 'https://lobehub.com/skills',
    search: 'https://lobehub.com/skills?q={q}',
    api: null,
    scale: '33 万+',
    region: 'global',
    group: 'skills',
    note: '中英双语，UI 友好；暂无公开搜索 API',
    status: 'link',
  },
  {
    id: 'skillsdirectory',
    name: 'Skills Directory',
    home: 'https://skillsdirectory.com',
    search: 'https://skillsdirectory.com/?q={q}',
    api: null,
    scale: '71 万+',
    region: 'global',
    group: 'skills',
    note: '120 条检测模式安全评级',
    status: 'link',
  },
  {
    id: 'officialskills',
    name: 'OfficialSkills',
    home: 'https://officialskills.sh',
    search: 'https://officialskills.sh/?q={q}',
    api: null,
    scale: '660 厂商官方',
    region: 'global',
    group: 'skills',
    note: '只收厂商官方 skill，质量标杆',
    status: 'link',
  },
  {
    id: 'agenticskills',
    name: 'AgenticSkills',
    home: 'https://agenticskills.io',
    search: 'https://agenticskills.io/?q={q}',
    api: null,
    scale: '193 编辑精选',
    region: 'global',
    group: 'skills',
    note: '编辑精选，质量优先',
    status: 'link',
  },
  {
    id: 'clawhub-cn',
    name: 'ClawHub 中国镜像',
    home: 'https://clawhubcn.com',
    search: 'https://clawhubcn.com/search?q={q}',
    api: null,
    scale: '国内',
    region: 'cn',
    group: 'skills',
    note: 'ClawHub 国内镜像，npm/pnpm 切源',
    status: 'link',
  },
  {
    id: 'zhipu-agentmore',
    name: '智谱 AgentMore',
    home: 'https://agentmore.zhipuai.cn',
    search: 'https://agentmore.zhipuai.cn/search?q={q}',
    api: null,
    scale: '国内',
    region: 'cn',
    group: 'skills',
    note: '官方严选 + 聚合，零 Token 一键安装',
    status: 'link',
  },

  /* ---------- GitHub 侧发现源 ---------- */
  {
    id: 'github-search',
    name: 'GitHub 搜索',
    home: 'https://github.com/search?q=skill&type=repositories',
    search: 'https://github.com/search?q={q}&type=repositories&s=stars&o=desc',
    api: 'github-search',
    scale: '全站',
    region: 'global',
    group: 'github',
    note: '按 star 排序的仓库检索，作为自动发现源',
    status: 'api',
  },
  {
    id: 'github-trending',
    name: 'GitHub Trending',
    home: 'https://github.com/trending',
    search: 'https://github.com/trending?since=daily',
    api: 'github-trending',
    scale: '日/周/月',
    region: 'global',
    group: 'github',
    note: '官方趋势页，带「今日新增 star」，是发现新项目最快的信号',
    status: 'api',
  },
  {
    id: 'githot',
    name: 'Githot 归档',
    home: 'https://githot.dev',
    search: 'https://githot.dev/archive',
    api: 'githot',
    scale: '日/周/月归档',
    region: 'global',
    group: 'github',
    note: '趋势榜历史快照，用来回补「错过的那几天」',
    status: 'api',
  },
];

export const platformById = (id) => PLATFORMS.find((p) => p.id === id) || null;

/** 把 {q} 模板替换为关键词 */
export function searchUrlOf(platform, q = '') {
  if (!platform?.search) return platform?.home || '#';
  return platform.search.replace('{q}', encodeURIComponent(q.trim()));
}

export const API_PLATFORMS = PLATFORMS.filter((p) => p.group === 'skills' && p.api);
export const LINK_PLATFORMS = PLATFORMS.filter((p) => p.group === 'skills' && !p.api);

/* ---------- 仓库分类：把「非 skill 仓库」从榜单里摘出去 ---------- */

const NOISE = /(porn|hentai|nsfw|18\+|\bxxx\b|onlyfans|\bjav\b|成人|色情)/i;
const SKILLISH = /(skill|claude|codex|agentkit|openclaw|copilot|prompt|storyboard|seedance|短剧|分镜|剧本|awesome)/i;

/**
 * 粗分类：只决定这块仓库算不算「skills 相关」。
 * 返回 'discovered'（疑似 skill 仓库）或 'other'（趋势榜里蹭热度的普通项目）。
 * 人工种子仓库的 group 不受影响。
 */
export function classifyRepo({ full_name = '', description = '' }) {
  const hay = `${full_name} ${description || ''}`;
  if (NOISE.test(hay)) return 'other';
  return SKILLISH.test(hay) ? 'discovered' : 'other';
}

/* ---------- GitHub 自动发现用的检索式 ---------- */
export const DISCOVERY_QUERIES = [
  'topic:claude-skills',
  'topic:agent-skills',
  'topic:claude-code-skills',
  'topic:skills',
  '"claude skills"',
  '"agent skills"',
  'awesome claude skills',
  'awesome agent skills',
  'SKILL.md',
  '"skill collection" claude',
];

/* ---------- 垂直领域（短剧）专属发现式 ---------- */
export const VERTICAL_QUERIES = [
  'seedance',
  '即梦',
  '短剧',
  'storyboard skill',
  'short drama ai',
  'video prompt skill',
];
