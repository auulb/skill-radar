# 短剧 Skill 雷达（聚合版）

> **版本 v0.02** · 线上预览：https://skill-radar-delta.vercel.app

**核心思路：不爬全量。** 大平台几万个 skill 走**搜索 API**（聚合检索），GitHub 侧只读 README / 趋势页 / 星标快照，两者结果落库 → LLM 打标签 → Web UI 统一检索与发现。

## v0.02 做了什么

1. **平台矩阵**：12 个 skills 平台 + 3 个 GitHub 发现源全部在页面上列出来，点一下带着关键词跳到该平台自己的搜索页。
2. **搜索框对接所有平台**：一次输入并行打到 6~7 个平台的搜索 API，结果按平台分组展示，每组右上角可「去该平台搜」。
3. **GitHub 仓库池扩容 + 增长榜**：种子仓库 37 → 85，加 GitHub 搜索自动发现、Trending / Githot 趋势抓取、每日 star 快照差分（和「GitHub 增长趋势报告」同一套算法）。

## 平台矩阵（src/lib/platforms.mjs）

| 平台 | 规模 | 状态 | 接口 / 入口 |
|---|---|---|---|
| **claudeskills.info** | ~25 万 | ✅ API | `claudeskills.info/api/v1/search` 公开，中文语义好 |
| **agentskill.sh** | ~11 万 | ✅ API | `agentskill.sh/api/skills`，带质量分/热榜分/安装量 |
| **SkillMD** | 113 万+ | ✅ API | `skillmd.com/api/search`，带安全扫描 verdict |
| **ClawHub** | OpenClaw 生态 | ✅ API | `clawhub.ai/api/search`（clawhub.com 会 307 到 .ai） |
| **腾讯 SkillHub** | 国内 | ✅ API | `api.skillhub.cn/api/v1/search`，带中文描述 |
| **CocoLoop** | 5000+ 国内 | ✅ API | `api.cocoloop.cn/api/v1/store/skills`，CLS 安全评级 |
| **SkillsMP** | 400 万+ | ⚠️ 配额 | `skillsmp.com/api/v1/skills/search`，无 key 每天 50 次 |
| **skills.sh (Vercel)** | 9 万+ | ⚠️ OIDC | 需 Vercel OIDC，只有部署在 Vercel 上才可能直连 |
| LobeHub / Skills Directory / OfficialSkills / AgenticSkills / ClawHub 镜像 / 智谱 AgentMore | 33 万 ~ 660 厂商 | 🔗 跳转 | 无公开搜索 API，卡片点击直接去站内搜 |

新增连接器：在 `src/lib/connectors/index.mjs` 写一个 `searchXxx(query, limit)` 返回标准化数组，注册进 `CONNECTORS` 即可；平台元数据写在 `platforms.mjs`。

## GitHub 侧（仓库池 / 趋势 / 增长）

四路信号合到一个仓库池（`github_repos`）：

| 信号 | 来源 | 落表 |
|---|---|---|
| 人工种子 | `sources.mjs` 的 `WATCH_REPOS`（85 个：官方 / 技能框架 / awesome 合集 / 中文生态 / 短剧视频垂直） | `github_repos` + `watch_repos` |
| 自动发现 | GitHub Search API（`topic:claude-skills`、`awesome agent skills`、`seedance`、`短剧`…） | `github_repos(group=discovered/vertical)` |
| 趋势榜 | `github.com/trending` 日/周/月 + `githot.dev/archive` 回补 | `github_trending`（带今日新增 star） |
| 增长差分 | 每日 `repo_stars_daily` 快照 | 增长榜 = 最新 star − 周期起点 star |

榜单算法参考了 GitHub 增长趋势日报的做法：**高星不等于高价值，star 增长差分才是发现新 skill 的信号**。

```bash
npm run discover               # 种子 + 搜索发现 + 趋势 + 星标快照（全流程）
npm run discover -- --days=7   # Githot 回补最近 7 天
npm run discover -- --skip-snapshot
```

## 快速开始

```bash
npm install
cp .env.example .env          # 可选：LLM_API_KEY（AI 摘要）、GITHUB_TOKEN（提高速率）
npm run db:init

npm run discover              # GitHub 仓库池 + 趋势 + 快照
npm run aggregate:search      # 17 个查询词 × 各平台，落库快照
npm run analyze               # LLM 打标签（需 LLM_API_KEY）
npm run dev                   # http://localhost:3000
```

单个查询验证：`node scripts/aggregate.mjs --mode=aggregate --q=短剧 --limit=8`

## 数据流

```
17 个查询词 × 平台(6~7 个 API) ──搜索──> 原始结果 ──领域过滤──> catalog_items
GitHub 种子(85) + Search 发现 ─┐
github.com/trending ──────────┼─> github_repos / github_trending / repo_stars_daily
githot.dev 归档 ──────────────┤
每日 star 快照 ───────────────┘
        ▼
Web UI 四视图：跨平台搜索 / 库内检索 / GitHub 榜单 / 监控面板
```

## 四个界面

- **跨平台搜索**：一个词并行搜所有 API 平台，结果按平台分组；下方平台矩阵可点卡片直达各平台站内搜索；可勾选只搜某几个平台、只看短剧领域相关。
- **库内检索**：检索已落库快照，按平台/类型/质量分/收藏筛选，看详情、clone、重新分析。
- **GitHub 榜单**：今日趋势 / 总星榜 / 增长榜（日·周·月），可按分组（官方、技能框架、awesome 合集、中文生态、短剧视频、自动发现）过滤。
- **监控面板**：平台快照数、仓库池规模、快照天数、README 监控覆盖、平台分布、最近运行。

## 去重与版本

- 聚合结果：`UNIQUE(platform, platform_id)`，重复命中只更新 `last_seen_at`；`content_hash = sha256(name|description)` 变化才触发重新分析。
- 仓库池：`full_name` 主键，`sources` 累积来源（watch / search / trending / githot），人工分的组不会被自动发现覆盖。
- 星标快照：`(full_name, day)` 唯一，同日多次运行覆盖为最新值。

## 部署

- 线上：Vercel（`next build`，`DATABASE_URL` 缺省时把仓库里的 `data/skills.db` 复制到 `/tmp` 只读使用）
- 想持久化写入（收藏 / 重新分析）：把 `DATABASE_URL` 换成 Turso `libsql://xxx.turso.io?authToken=xxx`，数据层代码不用改。
- 定时刷新：GitHub Actions 里跑 `npm run discover && npm run aggregate`，或接 Vercel Cron。

## 已知限制

- 写操作在 Vercel 上不跨实例持久化（临时目录），收藏/重新分析只在当前实例有效。
- SkillsMP 无 key 时每天 50 次配额；skills.sh 需要 Vercel OIDC，本地跑必然失败（UI 会显示「失败：需 Vercel OIDC」）。
- 部分平台（LobeHub、Skills Directory 等）只有站内搜索，暂无公开 API，只能跳转。
