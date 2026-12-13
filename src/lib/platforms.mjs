/**
 * 平台矩阵：所有已知的 Agent Skill 平台 + GitHub 发现源
 * 调研/实测时间：2026-12-13（curl + node 实测，tier 字段区分「API 直连 / 易限流 / 仅跳转 / 待核实」）
 *
 * v0.06 排序原则：**按可用性排**。能稳定出数据的排前面，容易超时 / 配额耗尽 / 需要特殊凭据的
 * 沉到后面，只能跳转的再往后，入口本身没核实过的垫底。数组顺序 = 卡片展示顺序，
 * ATTRIBUTION_ORDER 是同一套判断在「搜索归属」里的投影。
 *
 * 字段说明
 *  - search: 人在浏览器里用的搜索地址，{q} 会被替换为关键词（null = 该站没有可用的搜索路径，退回 home）
 *  - api:    能真正在后端调用的连接器 id（null = 只能跳转）
 *  - tier:   api（稳定直连）| flaky（能连但易超时/限流/被风控）| link（只能跳转）| verify（入口未核实）
 *  - group:  skills（技能平台）| github（GitHub 发现源）
 */

export const PLATFORMS = [
  /* ---------- 一、稳定 API 直连（搜索主力，排前面） ---------- */
  {
    id: 'claudeskills',
    name: 'claudeskills.info',
    home: 'https://claudeskills.info',
    search: 'https://claudeskills.info/skills?q={q}',
    api: 'claudeskills',
    tier: 'api',
    scale: '~25 万',
    region: 'global',
    group: 'skills',
    note: '公开搜索 API，支持中文语义检索，返回 stars + 来源仓库',
  },
  {
    id: 'skillmd',
    name: 'SkillMD',
    home: 'https://skillmd.com',
    search: 'https://skillmd.com/search?q={q}',
    api: 'skillmd',
    tier: 'api',
    scale: '113 万+',
    region: 'global',
    group: 'skills',
    note: '逐条公开第三方安全扫描结论（verdict），带安装量',
  },
  {
    id: 'skillhub',
    name: '腾讯 SkillHub',
    home: 'https://skillhub.cn',
    search: 'https://skillhub.cn/search?q={q}',
    api: 'skillhub',
    tier: 'api',
    scale: '国内',
    region: 'cn',
    group: 'skills',
    note: '中文检索、三线审核、TRACE 评测；api.skillhub.cn 公开搜索接口',
  },
  {
    id: 'clawhub',
    name: 'ClawHub',
    home: 'https://clawhub.ai',
    search: 'https://clawhub.ai/search?q={q}',
    api: 'clawhub',
    tier: 'api',
    scale: 'OpenClaw 生态',
    region: 'global',
    group: 'skills',
    note: 'OpenClaw 官方技能注册中心，带 trust / 下载量（clawhub.com 会 307 到 clawhub.ai）',
  },
  {
    id: 'cocoloop',
    name: 'CocoLoop',
    home: 'https://hub.cocoloop.cn',
    search: 'https://hub.cocoloop.cn/skills?keyword={q}',
    api: 'cocoloop',
    tier: 'api',
    scale: '5000+ 国内',
    region: 'cn',
    group: 'skills',
    note: '当贝 / Molili 技能商店，CLS 安全评级 + 国内 CDN，OpenClaw 一键装',
  },

  /* ---------- 二、能连但不稳（沉到中间偏后，失败时前端不展示成「死链」） ---------- */
  {
    id: 'agentskill',
    name: 'agentskill.sh',
    home: 'https://agentskill.sh',
    search: 'https://agentskill.sh/?q={q}',
    api: 'agentskill',
    tier: 'flaky',
    scale: '~11 万',
    region: 'global',
    group: 'skills',
    note: '带内容质量分/热榜分/安装量；接口对 Node 的 fetch 会挂住，已改走原生 https 客户端',
  },
  {
    id: 'skillselion',
    name: 'Skillselion',
    home: 'https://skillselion.com',
    search: 'https://skillselion.com/skills?q={q}',
    api: 'skillselion',
    tier: 'flaky',
    layer: 'L3',
    scale: '8.3 万 listing',
    region: 'global',
    group: 'skills',
    note: '唯一持续公布普查口径（CSV/API）的独立索引；带 installs / installsLastDay / riskLevel。只吃英文词，且部分云机房出口会被 403',
  },
  {
    id: 'skillsmp',
    name: 'SkillsMP',
    home: 'https://skillsmp.com',
    search: 'https://skillsmp.com/?q={q}',
    api: 'skillsmp',
    tier: 'flaky',
    scale: '400 万+',
    region: 'global',
    group: 'skills',
    note: '全网抓取型索引，覆盖最广；无 Key 时每天 50 次配额，批量采集会大面积 429',
  },

  /* ---------- 三、只能跳转（站内有搜索，点卡片直接搜） ---------- */
  {
    id: 'lobehub',
    name: 'LobeHub Skills',
    home: 'https://lobehub.com/skills',
    search: 'https://lobehub.com/skills?q={q}',
    api: null,
    tier: 'link',
    scale: '33 万+',
    region: 'global',
    group: 'skills',
    note: '中英双语，UI 友好；暂无公开搜索 API',
  },
  {
    id: 'skillsdirectory',
    name: 'Skills Directory',
    home: 'https://skillsdirectory.com',
    search: 'https://skillsdirectory.com/?q={q}',
    api: null,
    tier: 'link',
    scale: '71 万+',
    region: 'global',
    group: 'skills',
    note: '120 条检测模式安全评级',
  },
  {
    id: 'officialskills',
    name: 'OfficialSkills',
    home: 'https://officialskills.sh',
    search: 'https://officialskills.sh/?q={q}',
    api: null,
    tier: 'link',
    scale: '660 厂商官方',
    region: 'global',
    group: 'skills',
    note: '只收厂商官方 skill，质量标杆',
  },
  {
    id: 'agenticskills',
    name: 'AgenticSkills',
    home: 'https://agenticskills.io',
    search: 'https://agenticskills.io/?q={q}',
    api: null,
    tier: 'link',
    scale: '193 编辑精选',
    region: 'global',
    group: 'skills',
    note: '编辑精选，质量优先',
  },
  {
    id: 'clawhub-cn',
    name: 'ClawHub 中国镜像',
    home: 'https://clawhubcn.com',
    search: 'https://clawhubcn.com/search?q={q}',
    api: null,
    tier: 'link',
    scale: '国内',
    region: 'cn',
    group: 'skills',
    note: 'ClawHub 国内镜像，npm/pnpm 切源',
  },
  {
    id: 'zhipu-agentmore',
    name: '智谱 AgentMore',
    home: 'https://agentmore.zhipuai.cn',
    search: 'https://agentmore.zhipuai.cn/search?q={q}',
    api: null,
    tier: 'link',
    scale: '国内',
    region: 'cn',
    group: 'skills',
    note: '官方严选 + 聚合，零 Token 一键安装',
  },
  {
    id: 'claude-marketplaces',
    name: 'Claude Marketplaces',
    home: 'https://claudemarketplaces.com',
    search: 'https://claudemarketplaces.com/search?q={q}',
    api: null, tier: 'link', layer: 'L3',
    scale: '2.3 万+', region: 'global', group: 'skills',
    note: '按安装量与 star 排序，可筛官方 / 千次安装；顶部是赞助位。API 已关闭（返回 410 local-only）',
  },
  {
    id: 'smithery',
    name: 'Smithery',
    home: 'https://smithery.ai',
    search: 'https://smithery.ai/search?q={q}',
    api: null, tier: 'link', layer: 'L3',
    scale: '2.5 万+', region: 'global', group: 'skills',
    note: 'MCP Server 为主、技能为辅；公开搜索 API 已不可用（实测 500），只能站内搜',
  },
  {
    id: 'xia345',
    name: 'xia345 导航 / 觅游',
    home: 'https://xia345.com',
    search: 'https://xia345.com/search?q={q}',
    api: null, tier: 'link', layer: 'L3',
    scale: '4 万+ Skill（觅游）', region: 'cn', group: 'skills',
    note: '美团系资源导航；无搜索 API，适合当「入口地图」用',
  },
  {
    id: 'skillssh',
    name: 'skills.sh (Vercel)',
    home: 'https://skills.sh',
    search: 'https://skills.sh/search?q={q}',
    api: null,
    tier: 'link',
    scale: '9 万+',
    region: 'global',
    group: 'skills',
    note: '事实标准，有真实安装量遥测；API 强制 Vercel OIDC（401），本机与 CI 都拿不到，只留站内搜入口',
  },
  {
    id: 'coze-skills',
    name: '扣子技能商店',
    home: 'https://www.coze.cn',
    search: null,
    api: null, tier: 'link', layer: 'L4',
    scale: '国内', region: 'cn', group: 'skills',
    note: '国内唯一支持技能交易的商店；只给首页入口，站内搜索路径未确认',
  },
  {
    id: 'kimi-claw',
    name: 'Kimi Claw 技能库',
    home: 'https://kimi.com',
    search: null,
    api: null, tier: 'link', layer: 'L2',
    scale: '国内', region: 'cn', group: 'skills',
    note: '网页端一键部署 + 技能库；免费，入口路径待确认',
  },
  {
    id: 'agensi',
    name: 'Agensi',
    home: 'https://www.agensi.io',
    search: 'https://www.agensi.io/search?q={q}',
    api: null, tier: 'link', layer: 'L4',
    scale: '3.5 万+ 付费', region: 'global', group: 'skills',
    note: '交易层：买断 $5–49 / 订阅 $19–49 每月，创作者分成 70%。卖的是运行时不是文件',
  },
  {
    id: 'lingji',
    name: '灵玑社区（通明湖）',
    home: 'https://linkee.ac.cn/',
    search: null,
    api: null, tier: 'link', layer: 'L2',
    scale: '1300+ 技能 / 30 家单位', region: 'cn', group: 'skills',
    note: '通明湖中心灵玑 OS 的公共托管平台，技能全过凝思安全检测；无公开搜索 API，点卡片进社区自己翻',
  },
  {
    id: 'red-skill',
    name: '小红书 Red Skill',
    home: 'https://www.xiaohongshu.com',
    search: 'https://www.xiaohongshu.com/search_result?keyword={q}',
    api: null, tier: 'link', layer: 'L2',
    scale: '内测', region: 'cn', group: 'skills',
    note: '把 Skill 当内容品类运营（赚流量与广告）；内测中无技能专区，点卡片直接搜小红书站内内容',
  },
  {
    id: 'xianyu',
    name: '闲鱼',
    home: 'https://www.goofish.com',
    search: 'https://www.goofish.com/search?q={q}',
    api: null, tier: 'link', layer: 'L4',
    scale: '现成交付 / 代做服务', region: 'cn', group: 'skills',
    note: '没有技能市场，但有人在卖现成的 skill 包、提示词包和代做服务；点卡片直接搜闲鱼站内',
  },

  /* ---------- 四、GitHub 侧发现源 ---------- */
  {
    id: 'github-search',
    name: 'GitHub 搜索',
    home: 'https://github.com/search?q=skill&type=repositories',
    search: 'https://github.com/search?q={q}&type=repositories&s=stars&o=desc',
    api: 'github-search',
    tier: 'api',
    scale: '全站',
    region: 'global',
    group: 'github',
    note: '按 star 排序的仓库检索，作为自动发现源',
  },
  {
    id: 'github-trending',
    name: 'GitHub Trending',
    home: 'https://github.com/trending',
    search: 'https://github.com/trending?since=daily',
    api: 'github-trending',
    tier: 'api',
    scale: '日/周/月',
    region: 'global',
    group: 'github',
    note: '官方趋势页，带「今日新增 star」，是发现新项目最快的信号',
  },
  {
    id: 'githot',
    name: 'Githot 归档',
    home: 'https://githot.dev',
    search: 'https://githot.dev/archive',
    api: 'githot',
    tier: 'api',
    scale: '日/周/月归档',
    region: 'global',
    group: 'github',
    note: '趋势榜历史快照，用来回补「错过的那几天」',
  },
];

export const platformById = (id) => PLATFORMS.find((p) => p.id === id) || null;

/** 把 {q} 模板替换为关键词；没有 search 就退回 home（保证每张卡片都能点） */
export function searchUrlOf(platform, q = '') {
  if (platform?.search) return platform.search.replace('{q}', encodeURIComponent(q.trim()));
  return platform?.home || '#';
}

export const API_PLATFORMS = PLATFORMS.filter((p) => p.group === 'skills' && p.api);
export const LINK_PLATFORMS = PLATFORMS.filter((p) => p.group === 'skills' && !p.api);
/** 入口未核实：卡片要灰掉，不给用户点（别用假链接骗点击） */
export const VERIFY_PLATFORMS = PLATFORMS.filter((p) => p.tier === 'verify');

/**
 * 归属序：同一个 skill 被多个平台收录时，谁赢得「出现在哪个 section」。
 * v0.06 起按可用性重排：稳定的中文源在前，易超时 / 配额用尽的沉到最后。
 * 注意这只是「归属」——卡片字段仍然跨源择优（中文优先）。
 */
export const ATTRIBUTION_ORDER = [
  'claudeskills',
  'skillmd',
  'skillhub',
  'clawhub',
  'cocoloop',
  'agentskill',   // 慢，冷启动可能十几秒
  'skillselion',  // 只吃英文词，部分机房 403
  'skillsmp',     // 配额用尽时整段空手而归
];

/** 归属序里越靠前越优先；不在表里的排最后 */
export const attributionRank = (id) => {
  const i = ATTRIBUTION_ORDER.indexOf(id);
  return i === -1 ? ATTRIBUTION_ORDER.length + 1 : i;
};

/* ---------- 仓库层的「角色」轴（与技能层的意图簇分离） ---------- */

export const ROLES = {
  official: '官方',
  framework: '框架/体系',
  awesome: '合集索引',
  tracker: '聚合跟踪（信号源）',
  single: '单体技能仓',
  material: '素材/案例',
  other: '非 skill 仓库',
};

const OFFICIAL_OWNERS = /^(anthropics?|google|google-labs|openai|vercel-labs|vercel|github|microsoft|bytedance|tencent|alibaba|alibabacloud|obsidianmd|agentskills|cloudflare|heygen|remotion-dev|supabase|expo)$/i;
const ROLE_NOISE = /(porn|hentai|nsfw|18\+|onlyfans|\bjav\b|成人|色情)/i;

/**
 * 仓库角色（v3 替代原来混轴的 group_name）
 * 顺序即优先级：官方 > 聚合跟踪 > 合集 > 素材 > 框架 > 单体 > 非 skill
 * 规则刻意写窄：宁可漏判成 single，也不要错判成 awesome（awesome 一错就是 100 个仓库进错格）。
 * 下划线/连字符先换成空格，否则 `\bfeed\b` 匹配不到 `skills_feed`。
 */
export function classifyRole({ full_name = '', description = '' } = {}) {
  const owner = String(full_name).split('/')[0] || '';
  const hay = `${full_name} ${description || ''}`.toLowerCase().replace(/[_\-/]+/g, ' ');
  if (ROLE_NOISE.test(hay)) return 'other';
  if (OFFICIAL_OWNERS.test(owner)) return 'official';
  if (/star history|trending repo|githot|榜单|排行榜|日报|周报|aggregator of skills|aggregated skills|skills aggregat|daily digest|feed of skills/.test(hay)) return 'tracker';
  if (/awesome|curated list|collection of|list of|index of|合集|清单|导航站|目录站/.test(hay)) return 'awesome';
  if (/案例|examples?|samples?|prompt library|提示词库|样片|素材库|case stud/.test(hay)) return 'material';
  if (/frameworks?|methodolog|workflow system|suite of skills|体系|方法论|全流程/.test(hay)) return 'framework';
  // 完全没有 skill 生态信号的项目（客户端、低代码平台、算法库）不能算 skill 仓
  if (!/skill|agent|claude|codex|copilot|prompt|mcp|插件|技能/.test(hay)) return 'other';
  return 'single';
}

/* ---------- 仓库分类：把「非 skill 仓库」从榜单里摘出去 ---------- */

const NOISE = /(porn|hentai|nsfw|18\+|\bxxx\b|onlyfans|\bjav\b|成人|色情)/i;
const SKILLISH = /(skill|claude|codex|agentkit|openclaw|copilot|prompt|storyboard|seedance|短剧|分镜|剧本|awesome)/i;

/**
 * 粗分类：只决定这块仓库算不算「skills 相关」。
 * 返回 'discovered'（疑似 skill 仓库）或 'other'（趋势榜里蹭热度的普通项目）。
 * 人工种子仓库的 group 不受影响。
 *
 * @deprecated v3 起用 classifyRole()（六角色轴）。这个函数只用于历史数据兼容，
 *             新代码不要再用——它看到 claude 就放行，把客户端/低代码平台都放进来了。
 */
export function classifyRepo({ full_name = '', description = '' }) {
  const hay = `${full_name} ${description || ''}`;
  if (ROLE_NOISE.test(hay)) return 'other';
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
