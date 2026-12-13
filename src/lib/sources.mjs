/**
 * 聚合平台 + GitHub 高星合集仓库清单
 * 调研时间：2026-12-13。数字为调研时自报/API 值，仅供排序参考。
 * 设计原则：不抓大平台全量，只调搜索 API / 只读 README。
 */

/** 聚合搜索平台（大平台，走搜索 API，不抓取） */
export const AGGREGATORS = [
  {
    id: 'claudeskills',
    name: 'claudeskills.info',
    url: 'https://claudeskills.info',
    searchApi: 'https://claudeskills.info/api/v1/search?q={q}&limit={limit}',
    auth: 'none',              // 已实测：公开无需认证
    scale: '~25万',
    note: '公开 API，支持中文语义搜索，返回 stars + 来源 repo。首选。',
    enabled: true,
  },
  {
    id: 'skillsmp',
    name: 'SkillsMP',
    url: 'https://skillsmp.com',
    searchApi: 'https://skillsmp.com/api/v1/skills/search?q={q}&limit={limit}',
    semanticApi: 'https://skillsmp.com/api/v1/skills/ai-search?q={q}',
    auth: 'apikey',            // SKILLSMP_API_KEY
    scale: '400万+ SKILL.md',
    note: '全网抓取型索引，覆盖最广。需申请 API Key。',
    enabled: false,
  },
  {
    id: 'skillshub',
    name: 'skills.sh (Vercel)',
    url: 'https://skills.sh',
    searchApi: 'https://skills.sh/api/v1/skills/search?q={q}&limit={limit}',
    auth: 'vercel-oidc',       // 部署在 Vercel 才能用
    scale: '9万+',
    note: '事实标准，有真实安装量遥测。API 需 Vercel OIDC。',
    enabled: false,
  },
  {
    id: 'lobehub',
    name: 'LobeHub Skills',
    url: 'https://lobehub.com/skills',
    searchApi: 'https://lobehub.com/skills/skill.md?q={q}',
    auth: 'none',
    scale: '33万+',
    note: '中英双语，UI 友好。API 形态待验证（有给 Agent 读的 skill.md 入口）。',
    enabled: false,
  },
  {
    id: 'agentskill',
    name: 'agentskill.sh',
    url: 'https://agentskill.sh',
    auth: 'none',
    scale: '11万+',
    note: '按角色分类，带安全/质量评分。API 待验证。',
    enabled: false,
  },
  {
    id: 'skillmd',
    name: 'SkillMD',
    url: 'https://skillmd.com',
    auth: 'none',
    scale: '113万+',
    note: '逐条公开第三方安全扫描结果。API 待验证。',
    enabled: false,
  },
  {
    id: 'skilldirectory',
    name: 'Skills Directory',
    url: 'https://skillsdirectory.com',
    auth: 'none',
    scale: '71万+',
    note: '120 条检测模式安全评级。API 待验证。',
    enabled: false,
  },
  {
    id: 'tencent-skillhub',
    name: '腾讯 SkillHub',
    url: 'https://skillhub.cn',
    auth: 'none',
    scale: '国内',
    note: '中文检索、三线审核、TRACE 评测。国内网络首选。API 待验证。',
    enabled: false,
  },
  {
    id: 'clawhub-cn',
    name: 'ClawHub 中国镜像',
    url: 'https://clawhubcn.com',
    auth: 'none',
    scale: '国内',
    note: 'ClawHub 国内镜像，npm/pnpm 切源。',
    enabled: false,
  },
  {
    id: 'zhipu-agentmore',
    name: '智谱 AgentMore Skills',
    url: 'https://agentmore.zhipuai.cn',
    auth: 'none',
    scale: '国内',
    note: '官方严选+聚合，零 Token 一键安装。',
    enabled: false,
  },
  {
    id: 'officialskills',
    name: 'OfficialSkills',
    url: 'https://officialskills.sh',
    auth: 'none',
    scale: '660 厂商官方',
    note: '只收厂商官方 skill，质量高。',
    enabled: false,
  },
  {
    id: 'agenticskills',
    name: 'AgenticSkills',
    url: 'https://agenticskills.io',
    auth: 'none',
    scale: '193 编辑精选',
    note: '编辑精选，质量优先。',
    enabled: false,
  },
];

/** GitHub 高星 awesome / skills 合集仓库（监控对象，只读 README，几百个量级） */
export const WATCH_REPOS = [
  // —— 官方/标准（质量标杆）——
  { owner: 'anthropics', repo: 'skills', stars: 189982, group: 'official' },
  { owner: 'anthropics', repo: 'claude-plugins-official', stars: 46514, group: 'official' },
  { owner: 'vercel-labs', repo: 'skills', stars: 38721, group: 'official' },
  { owner: 'vercel-labs', repo: 'agent-skills', stars: 33746, group: 'official' },
  { owner: 'agentskills', repo: 'agentskills', stars: 27089, group: 'official' },
  { owner: 'openai', repo: 'plugins', stars: 7801, group: 'official' },
  { owner: 'bytedance', repo: 'agentkit-samples', stars: 502, group: 'official', note: '含 seedance-prompt skill' },

  // —— 高星技能合集 / awesome（核心监控对象）——
  { owner: 'mattpocock', repo: 'skills', stars: 318976, group: 'awesome' },
  { owner: 'obra', repo: 'superpowers', stars: 314749, group: 'awesome' },
  { owner: 'garrytan', repo: 'gstack', stars: 140859, group: 'awesome' },
  { owner: 'addyosmani', repo: 'agent-skills', stars: 114281, group: 'awesome' },
  { owner: 'ComposioHQ', repo: 'awesome-claude-skills', stars: 79090, group: 'awesome' },
  { owner: 'hesreallyhim', repo: 'awesome-claude-code', stars: 57575, group: 'awesome' },
  { owner: 'K-Dense-AI', repo: 'scientific-agent-skills', stars: 56542, group: 'awesome' },
  { owner: 'VoltAgent', repo: 'awesome-openclaw-skills', stars: 53640, group: 'awesome' },
  { owner: 'sickn33', repo: 'agentic-awesome-skills', stars: 49391, group: 'awesome' },
  { owner: 'VoltAgent', repo: 'awesome-agent-skills', stars: 36992, group: 'awesome' },
  { owner: 'alirezarezvani', repo: 'claude-skills', stars: 29500, group: 'awesome' },
  { owner: 'VoltAgent', repo: 'awesome-claude-code-subagents', stars: 26436, group: 'awesome' },
  { owner: 'muratcankoylan', repo: 'Agent-Skills-for-Context-Engineering', stars: 18324, group: 'awesome' },
  { owner: 'composio-community', repo: 'awesome-codex-skills', stars: 17261, group: 'awesome' },
  { owner: 'travisvn', repo: 'awesome-claude-skills', stars: 15747, group: 'awesome' },
  { owner: 'Jeffallan', repo: 'claude-skills', stars: 12283, group: 'awesome' },
  { owner: 'BehiSecc', repo: 'awesome-claude-skills', stars: 10380, group: 'awesome' },
  { owner: 'gamedev-skills', repo: 'awesome-gamedev-agent-skills', stars: 7910, group: 'awesome' },
  { owner: 'tech-leads-club', repo: 'agent-skills', stars: 7149, group: 'awesome' },
  { owner: 'heilcheng', repo: 'awesome-agent-skills', stars: 6361, group: 'awesome' },
  { owner: 'libukai', repo: 'awesome-agent-skills', stars: 5215, group: 'awesome', note: '中英双语' },
  { owner: 'OliverSu333', repo: 'awesome-claude-code-skills', stars: 4700, group: 'awesome', note: '1350+ 清单' },
  { owner: 'ComposioHQ', repo: 'awesome-claude-plugins', stars: 1300, group: 'awesome' },
  { owner: 'flaqai', repo: 'awesome_claude_code_skills', stars: 800, group: 'awesome', note: '含中文专区' },
  { owner: 'helloianneo', repo: 'awesome-claude-code-skills', stars: 540, group: 'awesome' },

  // —— 中文技能合集 ——
  { owner: 'JimLiu', repo: 'baoyu-skills', stars: 0, group: 'zh' },
  { owner: 'op7418', repo: 'guizang-ppt-skill', stars: 0, group: 'zh' },
  { owner: 'alchaincyf', repo: 'nuwa-skill', stars: 0, group: 'zh' },
  { owner: 'BofanZhou', repo: 'Awesome-agent-skills-zh', stars: 0, group: 'zh' },
  { owner: 'songguoxs', repo: 'seedance-prompt-skill', stars: 3064, group: 'vertical', note: '即梦/Seedance 短剧视频 prompt' },
];

/** 搜索词表：剧本创作 + 即梦 + Seedance + 视频生成 */
export const SEARCH_QUERIES = [
  '短剧', '短剧剧本', '剧本创作', '分镜', '分镜脚本',
  '即梦', 'Seedance', '即梦 视频生成', 'seedance prompt',
  'screenplay', 'storyboard', 'short drama', 'video prompt',
  'TikTok drama', 'script writing', '视频提示词', '竖屏剧',
];
