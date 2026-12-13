/**
 * 种子仓库清单 + 领域检索词
 * 平台矩阵见 platforms.mjs（聚合平台 / 搜索入口 / API 落点都在那里）
 *
 * 这份清单是「人工确认过的高价值仓库」种子，运行 scripts/discover.mjs
 * 会在此基础上用 GitHub 搜索 + Trending + Githot 自动扩充仓库池。
 * stars 只是调研时的量级参考，运行时以 API/快照为准。
 */

export const WATCH_REPOS = [
  // ================= 官方 / 标准（质量标杆）=================
  { owner: 'anthropics', repo: 'skills', stars: 207475, group: 'official' },
  { owner: 'anthropics', repo: 'claude-plugins-official', stars: 49734, group: 'official' },
  { owner: 'vercel-labs', repo: 'skills', stars: 38721, group: 'official' },
  { owner: 'vercel-labs', repo: 'agent-skills', stars: 33746, group: 'official' },
  { owner: 'agentskills', repo: 'agentskills', stars: 27089, group: 'official' },
  { owner: 'google', repo: 'skills', stars: 26009, group: 'official' },
  { owner: 'google', repo: 'elephant-goldfish-model', stars: 26953, group: 'official' },
  { owner: 'openai', repo: 'plugins', stars: 7801, group: 'official' },
  { owner: 'github', repo: 'awesome-copilot', stars: 42079, group: 'official' },
  { owner: 'bytedance', repo: 'agentkit-samples', stars: 502, group: 'official', note: '含 seedance-prompt skill' },
  { owner: 'obsidianmd', repo: 'obsidian-skills', stars: 58400, group: 'official' },

  // ================= 技能框架 / 方法论 =================
  { owner: 'mattpocock', repo: 'skills', stars: 318976, group: 'framework' },
  { owner: 'obra', repo: 'superpowers', stars: 336923, group: 'framework' },
  { owner: 'DietrichGebert', repo: 'ponytail', stars: 210741, group: 'framework' },
  { owner: 'garrytan', repo: 'gstack', stars: 143791, group: 'framework' },
  { owner: 'addyosmani', repo: 'agent-skills', stars: 124405, group: 'framework' },
  { owner: 'Leonxlnx', repo: 'taste-skill', stars: 128736, group: 'framework' },
  { owner: 'pbakaus', repo: 'impeccable', stars: 125836, group: 'framework' },
  { owner: 'thedotmack', repo: 'claude-mem', stars: 122723, group: 'framework' },
  { owner: 'emilkowalski', repo: 'skills', stars: 65003, group: 'framework' },
  { owner: 'K-Dense-AI', repo: 'scientific-agent-skills', stars: 60382, group: 'framework' },
  { owner: 'wshobson', repo: 'agents', stars: 43520, group: 'framework' },
  { owner: 'virgiliojr94', repo: 'book-to-skill', stars: 40267, group: 'framework' },
  { owner: 'alirezarezvani', repo: 'claude-skills', stars: 31214, group: 'framework' },
  { owner: 'elementalsouls', repo: 'Claude-BugHunter', stars: 37906, group: 'framework' },
  { owner: 'heydamir', repo: 'unslop', stars: 29561, group: 'framework' },
  { owner: 'OthmanAdi', repo: 'planning-with-files', stars: 28537, group: 'framework' },
  { owner: 'mksglu', repo: 'context-mode', stars: 38011, group: 'framework' },
  { owner: 'nidhinjs', repo: 'prompt-master', stars: 16871, group: 'framework' },
  { owner: 'yusufkaraaslan', repo: 'Skill_Seekers', stars: 15496, group: 'framework' },
  { owner: 'Orchestra-Research', repo: 'AI-Research-SKILLs', stars: 15198, group: 'framework' },
  { owner: 'NevaMind-AI', repo: 'memU', stars: 14669, group: 'framework' },
  { owner: 'blader', repo: 'humanizer', stars: 79988, group: 'framework' },
  { owner: 'ayghri', repo: 'i-have-adhd', stars: 66232, group: 'framework' },
  { owner: 'coreyhaines31', repo: 'marketingskills', stars: 65994, group: 'framework' },
  { owner: 'mvanhorn', repo: 'last30days-skill', stars: 83903, group: 'framework' },
  { owner: 'cathrynlavery', repo: 'diagram-design', stars: 81748, group: 'framework' },
  { owner: 'tt-a1i', repo: 'archify', stars: 109072, group: 'framework' },
  { owner: 'titanwings', repo: 'distilly', stars: 27133, group: 'framework' },
  { owner: 'latent-spaces', repo: 'brag', stars: 24093, group: 'framework' },
  { owner: 'wanshuiyin', repo: 'Auto-claude-code-research-in-sleep', stars: 20789, group: 'framework' },

  // ================= awesome / 合集索引（核心监控对象）=================
  { owner: 'ComposioHQ', repo: 'awesome-claude-skills', stars: 81544, group: 'awesome' },
  { owner: 'VoltAgent', repo: 'awesome-openclaw-skills', stars: 54224, group: 'awesome' },
  { owner: 'sickn33', repo: 'agentic-awesome-skills', stars: 51409, group: 'awesome' },
  { owner: 'Shubhamsaboo', repo: 'awesome-llm-apps', stars: 147841, group: 'awesome' },
  { owner: 'hesreallyhim', repo: 'awesome-claude-code', stars: 59936, group: 'awesome' },
  { owner: 'VoltAgent', repo: 'awesome-agent-skills', stars: 38044, group: 'awesome' },
  { owner: 'composio-community', repo: 'awesome-codex-skills', stars: 17580, group: 'awesome' },
  { owner: 'travisvn', repo: 'awesome-claude-skills', stars: 16084, group: 'awesome' },
  { owner: 'gamedev-skills', repo: 'awesome-gamedev-agent-skills', stars: 14907, group: 'awesome' },
  { owner: 'Jeffallan', repo: 'claude-skills', stars: 12283, group: 'awesome' },
  { owner: 'BehiSecc', repo: 'awesome-claude-skills', stars: 10380, group: 'awesome' },
  { owner: 'tech-leads-club', repo: 'agent-skills', stars: 7149, group: 'awesome' },
  { owner: 'heilcheng', repo: 'awesome-agent-skills', stars: 6361, group: 'awesome' },
  { owner: 'libukai', repo: 'awesome-agent-skills', stars: 5215, group: 'awesome', note: '中英双语' },
  { owner: 'OliverSu333', repo: 'awesome-claude-code-skills', stars: 4700, group: 'awesome', note: '1350+ 清单' },
  { owner: 'ComposioHQ', repo: 'awesome-claude-plugins', stars: 1300, group: 'awesome' },
  { owner: 'flaqai', repo: 'awesome_claude_code_skills', stars: 800, group: 'awesome', note: '含中文专区' },
  { owner: 'helloianneo', repo: 'awesome-claude-code-skills', stars: 540, group: 'awesome' },

  // ================= 中文生态 =================
  { owner: 'JimLiu', repo: 'baoyu-skills', stars: 28387, group: 'zh' },
  { owner: 'op7418', repo: 'guizang-ppt-skill', stars: 31252, group: 'zh' },
  { owner: 'alchaincyf', repo: 'nuwa-skill', stars: 40328, group: 'zh' },
  { owner: 'alchaincyf', repo: 'huashu-design', stars: 32169, group: 'zh' },
  { owner: 'KKKKhazix', repo: 'khazix-skills', stars: 23666, group: 'zh' },
  { owner: 'freestylefly', repo: 'awesome-gpt-image-2', stars: 36626, group: 'zh', note: '提示词与案例库' },
  { owner: 'BofanZhou', repo: 'Awesome-agent-skills-zh', stars: 0, group: 'zh' },

  // ================= 垂直：短剧 / 视频 / 分镜 =================
  { owner: 'songguoxs', repo: 'seedance-prompt-skill', stars: 3064, group: 'vertical', note: '即梦/Seedance 短剧视频 prompt' },
  { owner: 'Vincentwei1021', repo: 'video-shotcraft', stars: 26723, group: 'vertical', note: 'AI 视频镜头语言 skill' },
  { owner: 'heygen-com', repo: 'hyperframes', stars: 99835, group: 'vertical', note: 'AI 视频剪辑' },
];

/** 搜索词表：剧本创作 + 即梦 + Seedance + 视频生成 */
export const SEARCH_QUERIES = [
  '短剧', '短剧剧本', '剧本创作', '分镜', '分镜脚本',
  '即梦', 'Seedance', '即梦 视频生成', 'seedance prompt',
  'screenplay', 'storyboard', 'short drama', 'video prompt',
  'TikTok drama', 'script writing', '视频提示词', '竖屏剧',
];
