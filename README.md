# 短剧 Skill 雷达（聚合版）

> **版本 v0.01** · 线上预览：https://skill-radar-delta.vercel.app

**核心思路：不爬全量。** 大平台几万个 skill 走**搜索 API**（聚合检索），GitHub 只监控几百个高星 awesome 合集仓库的 README（它们是别人整理好的索引），两者结果落库快照 → LLM 打标签 → Web UI 统一检索。

## 为什么这样设计

一开始的方案是全 GitHub 爬 SKILL.md，但 Reality check：
- GitHub Code Search API 限流严、单查询最多 1000 条，"全站搜遍"工程上不现实；
- 大平台（SkillsMP 400 万、LobeHub 33 万、腾讯 SkillHub…）本身有现成搜索 API，抓取既违规又浪费；
- **awesome 合集仓库是现成的高质量索引**——盯住 `obra/superpowers`(314k★)、`ComposioHQ/awesome-claude-skills`(79k★) 这类仓库的 README，等于借别人的整理成果。

于是架构变成三引擎：**聚合搜索 + 仓库监控 + 快照落库**。

## 快速开始

```bash
npm install
cp .env.example .env          # 可选：填 LLM_API_KEY 才有 AI 摘要；聚合搜索无需 key
npm run db:init

# 采集（claudeskills.info 公开 API 无需 token，开箱即用）
npm run aggregate:search      # 16 个查询词 × 平台，落库快照
npm run aggregate:watch       # 监控 awesome 仓库 README（37 个种子仓库）

npm run analyze               # LLM 打标签（需 LLM_API_KEY）
npm run dev                   # http://localhost:3000
```

单个查询验证：`node scripts/aggregate.mjs --mode=aggregate --q=短剧 --limit=8`

## 聚合平台（src/lib/sources.mjs 有完整清单）

| 平台 | 规模 | API | 状态 |
|---|---|---|---|
| **claudeskills.info** | ~25 万 | 公开 API `/api/v1/search`，支持中文语义 | ✅ 已接入，首选 |
| **SkillsMP** | 400 万+ SKILL.md | `/api/v1/skills/search`，实测无 key 可搜 | ✅ 已接入 |
| skills.sh (Vercel) | 9 万+ | 搜索 API 需 Vercel OIDC | ⏸ 待接入 |
| LobeHub Skills | 33 万+ | 有 Agent 入口 skill.md | ⏸ 待验证 |
| agentskill.sh / SkillMD / Skills Directory / SkillHub(腾讯) / 扣子 / 智谱 AgentMore / OfficialSkills / AgenticSkills… | — | 形态各异 | 📋 已调研，见 sources.mjs |

新增连接器：在 `src/lib/connectors/index.mjs` 实现 `search(query,limit)` 标准化函数，注册到 `CONNECTORS` 即可。

## GitHub 监控仓库（37 个种子）

官方标杆：`anthropics/skills`(189k★)、`vercel-labs/skills`(38k★)、`bytedance/agentkit-samples`(含 seedance)
高星合集：`mattpocock/skills`(318k★)、`obra/superpowers`(314k★)、`addyosmani/agent-skills`(114k★)、`ComposioHQ/awesome-claude-skills`(79k★)、`VoltAgent/awesome-agent-skills`(37k★)、`sickn33/agentic-awesome-skills`(49k★)…
中文合集：`libukai/awesome-agent-skills`、`BofanZhou/Awesome-agent-skills-zh`、`JimLiu/baoyu-skills`…
垂直：`songguoxs/seedance-prompt-skill`(3k★，即梦/Seedance)

**监控方式**：每次只 `GET raw.githubusercontent.com/{owner}/{repo}/HEAD/README.md`（1 次请求/仓库），正则解析出 GitHub 链接+描述，按领域词表过滤后落库。不抓文件树、不抓单个 skill 内容。README hash 变化才重新解析。

## 数据流

```
查询词表(16) × 聚合平台(2) ──搜索 API──> 原始结果
                                    │ 领域相关性过滤（短剧/剧本/即梦/Seedance/分镜…）
                                    ▼
awesome 仓库(37) ──README──> 解析链接 ──过滤──> 仓库条目 ──┐
                                                          ▼
                                              catalog_items / repo_skills（快照落库）
                                                          │ 去重(platform+id) / 版本hash
                                                          ▼
                                              LLM 打标签（可选，跟随主体）
                                                          ▼
                                              Web UI 三视图：库内检索 / 实时聚合 / 监控面板
```

## 三个界面

- **库内检索**：搜索已落库快照，按平台/类型/质量分/收藏筛选，看详情、clone、重新分析。
- **实时聚合**：直接调各平台 API 即时搜索（不落库），用于试探新关键词。
- **监控面板**：聚合快照数、仓库条目数、监控仓库覆盖、平台分布、高频标签、最近运行与花费。

## 去重与版本

- 聚合结果：`UNIQUE(platform, platform_id)`，重复命中只更新 `last_seen_at`；`content_hash = sha256(name|description)` 变化才触发重新分析。
- 仓库条目：`UNIQUE(owner, repo, skill_name)`。

## 二期（可选）

Vercel 部署 + Turso（`DATABASE_URL` 换 `libsql://` 即可，数据层不变）+ GitHub Actions 定时跑 `aggregate`。skills.sh 的 OIDC 认证在 Vercel 环境下才能用，届时接入即可。

## 验收清单（建议与老板书面确认）

- [ ] 跨平台聚合搜索命中短剧/剧本/即梦/Seedance 相关 skill
- [ ] 大平台不抓取，仅走搜索 API
- [ ] awesome 仓库只读 README 做监控，几百个量级
- [ ] 结果去重落库，快照可刷新，LLM 打中文标签
- [ ] Web UI 三视图 + 收藏 + clone
