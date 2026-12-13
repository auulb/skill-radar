/**
 * 入库翻译：把英文说明压成中文短句，落进 description_zh（原文保留在 description）
 *
 * 为什么要在「入库时」就翻，而不是等用户点开：
 *   我们面向中文客户，榜单 / 清单里每一行都是英文说明，等于让用户先做一遍阅读翻译题。
 *   一次性翻完落库，之后所有页面 0 token 展示；同一段文字只花一次 token（translations 表永久缓存）。
 *
 * 覆盖对象
 *   github_repos   仓库说明（总星榜 / Skill 聚合榜 / 单 Skill 榜的「说明」列）
 *   repo_skills    awesome 合集 README 里解析出来的清单条目说明（仓库抽屉里的每一行）
 *
 * 用法
 *   npm run translate                     # 全量补齐（只翻缺 description_zh 且原文是外文的）
 *   npm run translate -- --only=repos     # 只翻仓库说明
 *   npm run translate -- --limit=200      # 先跑 200 条试试
 *   npm run translate -- --concurrency=2  # 限流降速
 *   npm run translate -- --dry            # 只统计不调用
 */
import { initDb, db, startRunLog, finishRunLog, getTranslations, saveTranslations } from '../src/lib/db.mjs';
import { translateBatch, estimateCost } from '../src/lib/llm.mjs';
import { config } from '../src/lib/config.mjs';

const arg = (name, fallback = null) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.split('=')[1];
  return process.argv.includes(`--${name}`) ? true : fallback;
};

const ONLY = arg('only', '') || '';           // repos | skills | ''
const LIMIT = Number(arg('limit', 0)) || 0;
const CONCURRENCY = Math.max(1, Math.min(Number(arg('concurrency', 4)) || 4, 8));
const BATCH = Math.max(4, Math.min(Number(arg('batch', 32)) || 32, 60));
const DRY = arg('dry', false) === true;

/* 有汉字就算「已经是中文」，不再翻（混排的英文夹中文也保留原文，硬翻反而更糟） */
const CJK = /[\u3400-\u9FFF\uF900-\uFAFF]/;
const needsZh = (s) => typeof s === 'string' && s.trim().length >= 4 && !CJK.test(s);

const log = (...a) => console.log(...a);

await initDb();

const logId = await startRunLog('translate');
const stats = { items_new: 0, items_upd: 0, items_seen: 0, errors: 0 };

/* ---------- 1. 收集待翻条目 ---------- */

/** 每条候选：[{ kind, key, text, apply(zh) }] */
const targets = [];

if (!ONLY || ONLY === 'repos') {
  const res = await db.execute(
    "SELECT full_name, description FROM github_repos WHERE description IS NOT NULL AND description != '' AND description_zh IS NULL"
  );
  for (const r of res.rows) {
    if (!needsZh(r.description)) continue;
    targets.push({
      kind: 'repo',
      key: r.full_name,
      text: r.description,
      apply: async (zh) => {
        await db.execute({ sql: 'UPDATE github_repos SET description_zh=? WHERE full_name=?', args: [zh, r.full_name] });
      },
    });
  }
}

if (!ONLY || ONLY === 'skills') {
  const res = await db.execute(
    "SELECT id, description FROM repo_skills WHERE description IS NOT NULL AND description != '' AND description_zh IS NULL"
  );
  for (const r of res.rows) {
    if (!needsZh(r.description)) continue;
    targets.push({
      kind: 'skill',
      key: `skill#${r.id}`,
      text: r.description,
      apply: async (zh) => {
        await db.execute({ sql: 'UPDATE repo_skills SET description_zh=? WHERE id=?', args: [zh, r.id] });
      },
    });
  }
}

const picked = LIMIT ? targets.slice(0, LIMIT) : targets;
stats.items_seen = picked.length;
log(`待翻条目 ${picked.length} 条（仓库 ${picked.filter((t) => t.kind === 'repo').length} · 合集条目 ${picked.filter((t) => t.kind === 'skill').length}）`);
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

/* ---------- 3. 并发批翻 ---------- */

let tokensIn = 0;
let tokensOut = 0;
let doneBatches = 0;
const totalBatches = Math.ceil(todo.length / BATCH);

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
      if (attempt === 1) { stats.errors++; console.warn(`  ! 批次失败：${e.message}`); return 0; }
      await new Promise((r2) => setTimeout(r2, 1200));
    }
  }
  return 0;
}

async function worker(queue) {
  while (queue.length) {
    const batch = queue.shift();
    const n = await runBatch(batch);
    doneBatches++;
    if (doneBatches % 5 === 0 || doneBatches === totalBatches) {
      log(`  ${doneBatches}/${totalBatches} 批 · 已翻 ${stats.items_upd} 条 · token ${tokensIn}+${tokensOut}`);
    }
    await new Promise((r) => setTimeout(r, 120));
    void n;
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker(queue)));

/* ---------- 4. 收尾 ---------- */

const cost = estimateCost(tokensIn, tokensOut);
await finishRunLog(logId, stats, stats.errors ? 'partial' : 'success',
  `条目 ${stats.items_upd}/${stats.items_seen} · token ${tokensIn}+${tokensOut} · ≈¥${cost.toFixed(3)}`);

log('\n=== 完成 ===');
log(`翻译落库 ${stats.items_upd} 条 · 失败批次 ${stats.errors} · token ${tokensIn}+${tokensOut} ≈ ¥${cost.toFixed(3)}`);
