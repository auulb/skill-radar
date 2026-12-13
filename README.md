# 短剧 Skill 雷达（聚合版）

> **版本 v0.08.0** · 线上预览：https://skill-radar-delta.vercel.app

**核心思路：不爬全量。** 大平台几万个 skill 走**搜索 API**（聚合检索），GitHub 侧只读 README / 趋势页 / 星标快照，两者结果落库 → LLM 打标签 → Web UI 统一检索与发现。

## v0.08 做了什么（库内检索：翻得动 11417 条 + 一键导出）

v0.07 的库内检索看起来「能用」，实际是个假分页：`searchAll` 对两张表各 `LIMIT 500` 硬截，前端再把 repo 条目 `slice(0, 50)` 只画 50 行，页头那句「共 N 条」只是**两次截断长度之和**。库里 `repo_skills` 有 11417 条、`catalog_items` 有 2652 条，用户永远只能看到其中 1000 条、且不知道自己少看了什么。

1. **口径对齐**：「11417」是监控面板的「合集条目」（awesome README 解析出的清单行），跟平台快照不是同一张表。库内检索改成**两段分区**（先平台快照 2652、后合集条目 11417），页头写全 `共 14069 条 · 合集条目 11417 · 平台快照 2652`，监控面板同步加一格「库内条目总量」，两个页面数字再也不会互相打脸。
2. **真分页**：`/api/skills` 换成服务端 `LIMIT/OFFSET`，页大小 200/500/1000（默认 **200**，11417 → 58 页），带首页 / 末页 / 页码窗口 / 跳页，状态写进地址栏（`?lib=1&seg=repo&page=7&ps=200` 可直接分享）。页大小不是「一次查多少」，而是「一次只查当页」——`LIMIT 200 OFFSET 0` 只吐 200 行，不扫全表；导出才走不带 LIMIT 的全量查询，两者共用同一套 WHERE。实测每页查询 30–48ms。
3. **先修正确性，再谈分页**：这里踩了个真坑——`repo_skills.stars` **11417 条全是 0**，按它排序等于随机；`first_seen_at` 只有 8401 个不同值（批量入库同秒），只按它排再配 `OFFSET`，**页与页之间必然重复漏条**。所以：所有排序一律以 `id ASC` 收尾，合集条目改按「所属仓库 star 降序 → 条目名字母序 → id」，既能翻页稳定，又能让同一仓库的条目聚在一起不被拆散。
4. **空查询 = 全量**：默认搜索词从「短剧」改成空，进页面第一屏就是第 1 页的第 1000 条，检索框只用来缩小范围，不再是「准入条件」。
5. **筛选器分区生效**：平台 / 类型 / 质量 / 收藏这四个字段 `repo_skills` 根本没有，硬套只会得到 0 行 → 明确只作用于平台快照，界面上写清楚。
6. **一键导出 Excel**：一颗按钮、跟随当前条件、一次装下**全部命中行**（不分页、不设上限）。服务端用 `exceljs` 出真 `.xlsx`（全库 14069 行 ≈ 2.1MB、160ms 查完 + 1~2s 生成），单 sheet + 12 列并集（来源类型 / 平台 / 仓库 / 名称 / 描述 / 中文描述 / 链接 / 星标 / 质量分 / 类型 / 能力标签 / 入库时间）+ 冻结首行 + 自动筛选。行顺序与页面一致：快照在前、合集在后。
7. **取舍记录**：默认 200 条/页按卡片网格渲染（没上虚拟滚动），单页 DOM 量可控；选 1000 时仍按翻页展开，帧率会掉但不影响正确性——要提速只需把合集段换成行列表，数据层不用动。

## v0.07 做了什么（补齐 catalog 中文 + 打通中文检索 + token 最小化）

v0.06 只翻了 `github_repos` / `repo_skills`，**`catalog_items` 这张表从来没被翻过**——搜索结果卡片里 1233 条纯英文描述全靠兜底把原文怼给用户。更糟的是 `searchAll` 的 WHERE 子句里根本没有 `description_zh`，意味着库里 9004 条既存译文**检索价值为零**：用户搜「视频生成」，SQL 只在英文 `description` 上做 LIKE，一条都命中不了。

1. **判定规则换血**：v0.06 是「有汉字就算中文」，导致 `Use when the user asks to "script this short video"...` 这类只夹了几个标点的纯英文描述被永久跳过（那 34 条在库里躺了一个月）。改成「**英文词为主即需翻**」：`无汉字` 或 `汉字占比<8% 且英文词≥6`。判定抽成 `src/lib/translate-rule.mjs` 单一真源，存量补翻 / 每周增量 / 残留审计三处共用，不再各写一套。
2. **补上第三张表**：`catalog_items` 加 `description_zh`（走 `ADD_COLUMNS` 幂等迁移，不重建库），`npm run translate` 新增 `catalog` target。基线审计：1283 条平台快照 + 120 条合集条目 + 11 条仓库说明 = **1414 条待翻**。
3. **打通中文检索**：`queries.mjs` 两处 WHERE 加 `description_zh`（参数个数同步 +1），前端 `page.jsx` 卡片兜底顺序改成 `one_liner → description_zh → 原文截断`。实测用译文片段「官方片组」能搜到只靠英文描述永远搜不到的那一条。
4. **token 最小化**（一次性从 ¥0.19 降到 ¥0.06）：
   - **送翻前取首句 + 上限 220 字符**：catalog 描述 p50 300 字符、最长 2690，但输出恒定只有 40 汉字，喂全文换不到更完整的中文，只换来更贵的输入（输入 token 19.2 万 → 6.2 万）。
   - **输出改 `{"zh":[...]}` + `response_format: json_object`**：原来要求裸数组，模型加一句「以下是结果」就整批解析失败 → 整批重试 → 那批输入 token 白烧两遍。
   - **`BATCH` 32→16、`max_tokens` 80n+60**：原来 32 条 × 40 汉字紧贴 1600 天花板，输出一被截断就是整批报废。
   - **`--max-tokens` 预算闸**（默认 20 万，CI 通过 `TRANSLATE_MAX_TOKENS` 传）：到顶停手记 `partial`，条件带 `description_zh IS NULL`，下周天然续跑。
   - 顺手修 bug：`--limit` 原来是 `targets.slice()` 且顺序是 repos→skills，加 catalog 后会把它饿死 → 改成三类**轮转合并**、类内按 `first_seen_at` 最旧优先。
5. **译文不再被丢弃（stale-but-usable）**：v0.06 是「描述变了就置空等补翻」，代价是上游改一个小写字母，中文立刻消失、页面退回英文最长 7 天，同一段文案还被反复重翻。改成**保留旧译文**，宁可滞后一次改版也不让页面闪英文。要纠错就定点 `UPDATE ... SET description_zh=NULL WHERE ...`。
6. **CI 从「假绿」改成会说话**：这个仓库此前**一个 secret 都没配**，`LLM_API_KEY` 缺失 → `translate` 步骤每次都抛错 → `continue-on-error: true` 吞掉 → Actions 天天绿勾但英文照旧。现在补了 4 条 secret，并新增 `scripts/audit-zh.mjs`：零 token（纯 SQL + 本地正则）、`if: always()`、结果写进 Step Summary、残留>0 打 `::warning::`，`npm run audit:zh` 也能本地跑。
7. **范围外的明确决定**：`skills` 表 1131 条纯英文**这次不翻**——`grep "FROM skills"` 全仓只在弃用的 `scan.mjs` 里出现过，两条搜索路径（`/api/search/stream` 打实时 API、`/api/skills` 查 catalog+repo_skills）都不读它，翻了没有任何用户可见收益，留到 v3 统一表真正启用时一起做。
8. **首轮跑完发现并修掉的隐性错位**：模型在一批里少返回一条时，裸数组协议会让后面的译文**整体前移一格**，把 A 的中文写进 B 的记录。实测抓到「产品动效视频」被写成「Vocaloid 手绘风歌词 MV」。两步处理：
   - **结构上根治**：输出协议从 `{"zh":["...","..."]}` 改成 `{"zh":{"0":"...","1":"..."}}`，**下标作 key**，缺谁就是缺谁，物理上不可能错位；解析失败一律留空等下轮重翻，绝不写入疑似错位的数据。
   - **清理存量**：新增 `scripts/repair-zh.mjs`（`npm run repair:zh`），两道闸定位——① 原文有 ≥2 个英文专有词但译文一个都没出现；② 安全协议重翻后与旧译文汉字 2-gram Jaccard < 0.34。双闸同时命中才覆盖，并同步纠正 `translations` 缓存。2154 个候选里确认并修复 **305 条**，¥0.163。
   - 修复后 `npm run audit:zh` 三表覆盖 100%、`RESIDUAL=0`。

## v0.06 做了什么（可用性排序 + 说明中文化）

用户报的 4 个搜索页问题 + 3 个榜单问题，逐条修：

1. **三个「看起来没接通」的源，按体检结果分别处理**：
   - `skills.sh`：API 强制 Vercel OIDC（实测 401 `authentication_required`），本机和 CI 都拿不到令牌 → **摘掉连接器**，只保留「点进去站内搜」的卡片，不再出现在搜索结果里假装失败。
   - `agentskill.sh`：接口本身是活的（800ms 返回 200），但 **Node 的全局 fetch 会把它挂死**（TLS 连上了、响应永远读不完），换 `node:https` + keep-alive 后正常。顺带在模块加载时预热 DNS/TLS，冷启动不再整段超时。
   - `Skillselion`：本机并发压测 10 个请求全 200，部署侧遇到的 403 大概率是机房出口被风控 → 失败时自动换原生 https 再试一次，仍失败则**折叠成一行**「本轮不可用」。
   - 另外发现 `SkillsMP` 无 key 每天 50 次配额已被打满（429），同样折叠成一行。
2. **排序按可用性来**：`ATTRIBUTION_ORDER` 改成「稳定的中文源在前，慢的 / 会限流的沉到最后」；搜索结果里**整段回空的源自动沉到最底**，不占一张空卡片。这就是「配额耗尽的排后面」。
3. **平台矩阵不再折叠**：原先要点头开 `全部 26 个平台入口`，现在直接摊在页面上，按「能直连 / 能连但不稳 / 只能跳转 / GitHub 发现源」四段排列，点哪张卡就直接去对应站点的搜索页。
4. **搜索页撤掉台账**：入口平台 / 仓库池 / 已落库 / 合集条目那四格统计条从搜索页拿掉，搜索页只留聚合搜索本身（数字挪到「监控面板」）。
5. **补上点不动的入口**：灵玑社区查到了真官网 `linkee.ac.cn`（通明湖中心 2026-12-01 发布，1300+ 技能、30+ 贡献方）；小红书 Red Skill 改成跳站内搜索；**新增第 27 个入口「闲鱼」**，卡片式，点进去直接在闲鱼搜 skill 包 / 代做服务。
6. **榜单说明中文化**：`github_repos` / `repo_skills` 新增 `description_zh`，`npm run translate` 批量把英文说明压成中文短句（原文保留在 `description`，译文进 `translations` 表永久缓存，同段文字只花一次 token）。**入库时就翻**，不是等用户点开：本周回填 9700+ 条，约 ¥0.3。三张榜（总星榜 / Skill 聚合榜 / 单 Skill 榜）与仓库抽屉里的清单条目全部显示中文。
7. 校验位：`12,558 + 9,907` token 的抽样回填 → 译文质量见库；批次并发用同一个队列（踩过「每个 worker 各跑一份清单、token 翻三倍」的坑）。
8. **0.06.1 补丁**：① 榜单说明列原先在 `≤860px` 被 `display:none` 隐藏（看着像把描述删了）→ 窄屏改成换行铺满、两行截断，永不隐藏；② Skillselion 在 Vercel 出口实测 403，从实时搜索摘掉（`offlineOnly`），只保留站内搜入口卡片，批量采集照旧吃它。

## v0.05 做了什么（视觉层重做 + 亮暗双主题）

只动展示层：检索式、去重、落库、LLM 调用这些业务逻辑一行没改。

1. **亮暗双主题**：首访跟随系统，顶栏最右一颗按钮手动切（亮色显月亮、暗色显太阳），选择存 `localStorage`，刷新后沿用。首屏解析前有内联脚本先定 `data-theme`，不闪白也不闪黑。亮色 `#f8f9fb` 纸白、暗色 `#09090b` 近黑，都不是纯白纯黑。
2. **配色收敛成三档**：黑灰文字 + 一个蓝（只给链接和可点的地方）+ 一个琥珀黄（只给需要注意的）。原先的红（429 / 超时）一并转黄，绿（在线态、已译、增长）整体撤掉，统计条的大数字统一回正文色。
3. **排版语言**：sticky 58px 毛玻璃顶栏、1200 / 32px 容器、`gap:1px` 缝隙式 4 格台账（分割线由边框色漏出）、等宽字体接管数字与 chip / 路径 / 区头小标签、卡片 hover 只做边框加粗 + 上浮 1px、主按钮反相（黑底白字，不做彩色大按钮）。
4. **文案去概念化**：首屏标题改「Skills 聚合搜索」，副标题直接列聚合了哪些站点，不再写"一个想法进去"这类主张。
5. **顺手修的**：描述里 `&amp;` 之类的实体字面量、台账数字千分位、图标从 emoji 换成 15px 描边 SVG（`⚡ 零 LLM 消耗` → 等宽标签 `ZERO TOKEN`）。

> 设计语言参考 [openface.co](https://openface.co/)：纸白/近黑双主题、1px 极细边框、等宽数字、缝隙式分隔、无反相彩色大按钮、只留 0.12–0.16s 的颜色过渡。

## v0.04 做了什么（v3 第一轮）

产品从「多平台搜索聚合器」重做成「**一个想法进去，一屏分类结果出来，全程不点第二下**」。

1. **首屏 = 一个输入框 + 8 个意图簇**。没有开关：短词走规则扩写（0 token），长句/想法才可能触发一次小 LLM 调用。结果页顶部明写 `⚡ 零 LLM 消耗` 还是 `🧠 LLM 增强`，连同检索式、命中数、吃掉多少重复、耗时、token 一起摊开。
2. **流式搜索**（`/api/search/stream`，NDJSON）：所有平台并行发出，但按**归属序**依次渲染，先到者赢归属，后来者只贡献 badge；慢平台有「迟到补位」，不会被丢弃。
3. **跨平台去重**：身份 = `owner/repo#path`（`src/lib/identity.mjs`）。实测一次「分镜」：90 条原始 → 去重后 30 条。
4. **双语检索**：中文进 → 一次小 LLM 调用生成英文检索式（英文索引更精确）→ 结果批量英译中，**翻译结果落 `translations` 表永久缓存**，同段文字只花一次 token。中文优先从别处的中文副本里白拿。
5. **领域包**（`src/lib/domain.mjs`）：8 个意图簇固定枚举 + 16 个生态实体 + 负向词，规则归簇 0 token。分类 ≠ 评级：不判断好坏，只归类，排序权交给外部热度。
6. **GitHub 栏改成三个榜**：总星榜 / **Skill 聚合榜**（awesome 合集 + 跟踪型）/ **单 Skill 榜**。点任意仓库 → 右侧抽屉展开它的清单（按簇分组，还能切换「与短剧无关的 N 条」）。
7. **每日拉取只对聚合榜**（`npm run watch`）：74 个聚合仓全部注册，拉 README 解析清单落 `repo_skills` —— 从 12 条变成 862 条。
8. **补采集四个空簇**：角色/配音/剪辑/投放原先只有个位数，用领域包的检索式补齐后分别为 197 / 435 / 270 / 221。

### 新信息源
- ✅ **Skillselion**（`/api/v1/listings`，公开无需 key，带 installs / installsLastDay / repoPushedAt / riskLevel）
- 🔗 新增 8 个跳转入口：Claude Marketplaces / Smithery / xia345·觅游 / 扣子技能商店 / Kimi Claw / Agensi / 灵玑社区 / 小红书 Red Skill

### 已知取舍
- 单 Skill 榜里混进了少量 agent 运行时（`hermes-agent` 之类），属于可接受的噪音。
- SkillsMP 无 key 每天 50 次配额，跑批量采集时会大面积 429。
- `next dev` 在某些沙箱环境会被文件保护拦住，本地开发不受影响。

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
npm run watch                 # 聚合榜仓库每日拉 README（清单）
npm run backfill              # 规则回填 uid / 簇 / 语言 / 角色（0 token）
npm run analyze               # LLM 打标签（可选，需 LLM_API_KEY）
npm run dev                   # http://localhost:3000
```

单个查询验证：`node scripts/aggregate.mjs --mode=aggregate --q=短剧 --limit=8`
按簇补采集：`node scripts/aggregate.mjs --mode=aggregate --clusters=audio,post --limit=15`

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
- **库内检索**：检索已落库的全部记录，分两段（平台快照 / 合集条目）各自分页，每页 200/500/1000 条（默认 200），空查询即全量；按平台/类型/质量分/收藏筛选（只作用于平台快照），看详情、clone、重新分析；一颗按钮导出当前条件下全部命中行的 Excel。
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
