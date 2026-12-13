/**
 * 入库翻译：把英文说明压成一句中文，落进 description_zh（原文保留在 description）
 *
 * 为什么要在「入库时」就翻，而不是等用户点开：
 *   我们面向中文客户，榜单 / 清单里每一行都是英文说明，等于让用户先做一遍阅读翻译题。
 *   一次性翻完落库，之后所有页面 0 token 展示；同一段文字只花一次 token（translations 表永久缓存）。
 *
 * 覆盖对象（v0.07 补上 catalog）
 *   github_repos   仓库说明（总星榜 / Skill 聚合榜 / 单 Skill 榜的「说明」列）
 *   repo_skills    awesome 合集 README 里解析出来的清单条目说明（仓库抽屉里的每一行）
 *   catalog_items  各平台搜索快照的说明（搜索结果卡片）——v0.06 之前这张表从没被翻过，
 *                  1233 条纯英文全靠 page.jsx 的兜底把原文怼给用户
 *
 * token 最小化（v0.07）
 *   ① 送翻前取首句 + 上限 220 字符（输出恒定 40 汉字，喂全文换不到更多中文）
 *   ② 输出改 {"zh":[...]} + response_format=json_object，避免整批解析失败后整批重试
 *   ③ BATCH 32→16，max_tokens 放宽到 80n+60，不再紧贴天花板被截断
 *   ④ --max-tokens 预算闸：到顶就停手记 partial，条件带 description_zh IS NULL，下周天然续跑
 *
 * 用法
 *   npm run translate                      # 全量补齐（只翻缺 description_zh 且英文为主的）
 *   npm run translate -- --only=catalog     # 只翻平台快照
 *   npm run translate -- --limit=200        # 先跑 200 条试试（三类轮转，不会偏科）
 *   npm run translate -- --concurrency=2    # 限流降速
 *   npm run translate -- --max-tokens=200000  # 本次预算上限（默认 20 万 token ≈ ¥0.2）
 *   npm run translate -- --dry              # 只统计不调用
 */
import {
  initDb, db, startRunLog, finishRunLog, getTranslations, saveTranslations,
} from '../src/lib/db.mjs';
import { translateBatch, estimateCost } from '../src/lib/llm.mjs';
import { needsZh } from '../src/lib/translate-rule.mjs';
import { config } from '../src/lib/config.mjs';

const arg = (name, fallback = null) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.split('=')[1];
  return process.argv.includes(`--${name}`) ? true : fallback;
};

const ONLY = arg('only', '') || '';           // repos | skills | catalog | ''
const LIMIT = Number(arg('limit', 0)) || 0;
const CONCURRENCY = Math.max(1, Math.min(Number(arg('concurrency', 4)) || 4, 8));
const BATCH = Math.max(4, Math.min(Number(arg('batch', 16)) || 16, 40));
const BUDGET = Math.max(0, Number(arg('max-tokens', process.env.TRANSLATE_MAX_TOKENS || 200000)) || 0);
const DRY = arg('dry', false) === true;

const log = (...a) => console.log(...a);

await initDb();

const logId = await startRunLog('translate');
const stats = { items_new: 0, items_upd: 0, items_seen: 0, errors: 0 };

/* ---------- 1. 收集待翻条目 ---------- */

/** 每条候选：{ kind, key, text, seen, apply(zh) }；seen 用于「最旧未翻优先」 */
const buckets = { repos: [], skills: [], catalog: [] };

if (!ONLY || ONLY === 'repos') {
  const res = await db.execute(
    "SELECT full_name, description, first_seen_at FROM github_repos WHERE description IS NOT NULL AND description != '' AND description_zh IS NULL"
  );
  for (const r of res.rows) {
    if (!needsZh(r.description)) continue;
    buckets.repos.push({
      kind: 'repo',
      key: r.full_name,
      text: r.description,
      seen: r.first_seen_at || '',
      apply: async (zh) => {
        await db.execute({ sql: 'UPDATE github_repos SET description_zh=? WHERE full_name=?', args: [zh, r.full_name] });
      },
    });
  }
}

if (!ONLY || ONLY === 'skills') {
  const res = await db.execute(
    "SELECT id, description, first_seen_at FROM repo_skills WHERE description IS NOT NULL AND description != '' AND description_zh IS NULL"
  );
  for (const r of res.rows) {
    if (!needsZh(r.description)) continue;
    buckets.skills.push({
      kind: 'skill',
      key: `skill#${r.id}`,
      text: r.description,
      seen: r.first_seen_at || '',
      apply: async (zh) => {
        await db.execute({ sql: 'UPDATE repo_skills SET description_zh=? WHERE id=?', args: [zh, r.id] });
      },
    });
  }
}

if (!ONLY || ONLY === 'catalog') {
  const res = await db.execute(
    "SELECT id, platform, name, description, first_seen_at FROM catalog_items WHERE description IS NOT NULL AND description != '' AND description_zh IS NULL"
  );
  for (const r of res.rows) {
    if (!needsZh(r.description)) continue;
    buckets.catalog.push({
      kind: 'catalog',
      key: `${r.platform}#${r.id}`,
      text: r.description,
      seen: r.first_seen_at || '',
      apply: async (zh) => {
        await db.execute({ sql: 'UPDATE catalog_items SET description_zh=? WHERE id=?', args: [zh, r.id] });
      },
    });
  }
}

/* 每类内部最旧优先；跨类轮转合并，保证 --limit 不会让某一类永远排不上
   （v0.06 的 bug：targets 顺序是 repos → skills，加了 catalog 之后 --limit 会把 catalog 饿死） */
for (const k of Object.keys(buckets)) buckets[k].sort((a, b) => String(a.seen).localeCompare(String(b.seen)));
const targets = [];
for (let i = 0; ; i++) {
  let added = false;
  for (const k of ['repos', 'skills', 'catalog']) {
    if (buckets[k][i]) { targets.push(buckets[k][i]); added = true; }
  }
  if (!added) break;
}

const picked = LIMIT ? targets.slice(0, LIMIT) : targets;
stats.items_seen = picked.length;
log(`待翻条目 ${picked.length} 条（仓库 ${picked.filter((t) => t.kind === 'repo').length}`
  + ` · 合集条目 ${picked.filter((t) => t.kind === 'skill').length}`
  + ` · 平台快照 ${picked.filter((t) => t.kind === 'catalog').length}）`);
if (!config.llm.apiKey) {
  await finishRunLog(logId, stats, 'failed', '未配置 LLM_API_KEY');
  throw new Error('未配置 LLM_API_KEY，无法翻译');
}
if (DRY || !picked.length) {
  await finishRunLog(logId, stats, 'success', `dry-run：待翻 ${picked.length} 条`);
  log('（dry-run 或无待翻条目，结束）');
  process.exit(0);
}

/* ---------- 2. 先吃缓存，再按去重后的原文分批 ---------- */

const byText = new Map();
for (const t of picked) {
  if (!byText.has(t.text)) byText.set(t.text, []);
  byText.get(t.text).push(t);
}
const texts = [...byText.keys()];
log(`去重后原文 ${texts.length} 段（重复 ${picked.length - texts.length} 处可直接复用译文）`);

const cached = await getTranslations(texts);
let fromCache = 0;
for (const [text, entries] of byText) {
  const zh = cached.get(text);
  if (!zh) continue;
  for (const e of entries) await e.apply(zh);
  stats.items_upd += entries.length;
  fromCache += entries.length;
}
log(`缓存命中 ${fromCache} 条，仍需调用 LLM ${texts.length - cached.size} 段`);

const todo = texts.filter((t) => !cached.has(t));

/* ---------- 3. 并发批翻（带 token 预算闸） ---------- */

let tokensIn = 0;
let tokensOut = 0;
let doneBatches = 0;
let budgetHit = false;
const totalBatches = Math.ceil(todo.length / BATCH);
const spent = () => tokensIn + tokensOut;

const batches = [];
for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
/* 注意：queue 必须是同一个数组实例交给所有 worker，否则每个 worker 都会把整份清单跑一遍 */
const queue = [...batches];

async function runBatch(batch) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await translateBatch(batch);
      tokensIn += r.tokensIn;
      tokensOut += r.tokensOut;
      const updated = [];
      batch.forEach((src, i) => {
        const zh = r.list[i];
        if (!zh) return;
        for (const e of byText.get(src) || []) updated.push({ src, zh, entry: e });
      });
      for (const u of updated) await u.entry.apply(u.zh);
      const saves = [...new Map(updated.map((u) => [u.src, u.zh]))].map(([src, zh]) => ({ src, zh }));
      await saveTranslations(saves);
      stats.items_upd += updated.length;
      return updated.length;
    } catch (e) {
      /* 失败重试是这里最贵的操作：整批输入 token 会白烧两遍，所以只重试一次 */
      if (attempt === 1) { stats.errors++; console.warn(`  ! 批次失败：${e.message}`); return 0; }
      await new Promise((r2) => setTimeout(r2, 1200));
    }
  }
  return 0;
}

async function worker(q) {
  while (q.length && !budgetHit) {
    if (BUDGET && spent() >= BUDGET) { budgetHit = true; break; }
    const batch = q.shift();
    const n = await runBatch(batch);
    doneBatches++;
    if (doneBatches % 5 === 0 || doneBatches === totalBatches) {
      log(`  ${doneBatches}/${totalBatches} 批 · 已翻 ${stats.items_upd} 条 · token ${tokensIn}+${tokensOut}`);
    }
    if (BUDGET && spent() >= BUDGET) { budgetHit = true; break; }
    await new Promise((r) => setTimeout(r, 120));
    void n;
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker(queue)));

/* ---------- 4. 收尾 ---------- */

const cost = estimateCost(tokensIn, tokensOut);
const remaining = queue.flat().length;
const detail = [
  `条目 ${stats.items_upd}/${stats.items_seen}`,
  `token ${tokensIn}+${tokensOut}`,
  `≈¥${cost.toFixed(3)}`,
  budgetHit ? `预算闸触发（上限 ${BUDGET}），剩余 ${remaining} 段下次续跑` : '',
].filter(Boolean).join(' · ');

await finishRunLog(logId, stats, budgetHit || stats.errors ? 'partial' : 'success', detail);

log('\n=== 完成 ===');
log(`翻译落库 ${stats.items_upd} 条 · 失败批次 ${stats.errors} · token ${tokensIn}+${tokensOut} ≈ ¥${cost.toFixed(3)}`);
if (budgetHit) log(`预算闸触发：本次上限 ${BUDGET} token，剩余 ${remaining} 段下次运行自动续上（条件带 description_zh IS NULL）`);
