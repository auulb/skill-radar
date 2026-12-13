/**
 * 译文错位定点修复（v0.07 一次性维护脚本）
 *
 * 背景：v0.06 到 v0.07 首轮，翻译的输出协议是「裸数组」，模型少返回一条时，
 * 后面的译文会整体前移一格，张冠李戴地写进别人的记录（实测 catalog 首轮出现
 * 「产品动效视频」被写成「Vocaloid 手绘风歌词 MV」）。协议已改成下标作 key，
 * 结构上不会再错位；这个脚本负责清理已经写坏的存量。
 *
 * 判定（两道闸同时命中才覆盖，避免误伤正常的不同表述）
 *   闸一：原文里有 ≥2 个英文专有词，但现有译文里一个都没出现 → 高度疑似别人家的译文
 *   闸二：用安全协议重翻一次，与现有译文的汉字 2-gram Jaccard < 0.34 → 语义都对不上
 *
 * 用法
 *   npm run repair:zh                  # 全表扫描候选并修复
 *   npm run repair:zh -- --dry         # 只统计候选，不调用模型
 *   npm run repair:zh -- --only=catalog
 */
import { initDb, db, getTranslations, saveTranslations } from '../src/lib/db.mjs';
import { translateBatch, estimateCost } from '../src/lib/llm.mjs';
import { firstSentence } from '../src/lib/translate-rule.mjs';
import { config } from '../src/lib/config.mjs';

const arg = (name, fallback = null) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.split('=')[1];
  return process.argv.includes(`--${name}`) ? true : fallback;
};
const ONLY = arg('only', '') || '';
const DRY = arg('dry', false) === true;
const BATCH = 8;
const JAC_MAX = 0.34;

const TOKEN = /[A-Za-z][A-Za-z0-9.-]{2,}/g;
const tokensOf = (s) => new Set((String(s).match(TOKEN) || []).map((t) => t.toLowerCase()));
const sharedTokens = (en, zh) => {
  const z = String(zh).toLowerCase();
  let n = 0;
  for (const t of tokensOf(en)) if (z.includes(t)) n++;
  return n;
};
const bigrams = (s) => {
  const t = String(s).replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
  const set = new Set();
  for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2));
  return set;
};
const jaccard = (a, b) => {
  const A = bigrams(a); const B = bigrams(b);
  if (!A.size || !B.size) return 1;
  let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return n / (A.size + B.size - n);
};

await initDb();

const TABLES = [
  {
    name: 'catalog_items',
    sql: "SELECT id, name AS label, description, description_zh FROM catalog_items WHERE description_zh IS NOT NULL AND description IS NOT NULL AND description != ''",
    set: 'UPDATE catalog_items SET description_zh=? WHERE id=?',
  },
  {
    name: 'repo_skills',
    sql: "SELECT id, skill_name AS label, description, description_zh FROM repo_skills WHERE description_zh IS NOT NULL AND description IS NOT NULL AND description != ''",
    set: 'UPDATE repo_skills SET description_zh=? WHERE id=?',
  },
  {
    name: 'github_repos',
    sql: "SELECT full_name AS id, full_name AS label, description, description_zh FROM github_repos WHERE description_zh IS NOT NULL AND description IS NOT NULL AND description != ''",
    set: 'UPDATE github_repos SET description_zh=? WHERE full_name=?',
  },
];

/* ---------- 1. 挑候选 ---------- */
const candidates = [];
for (const t of TABLES) {
  if (ONLY && ONLY !== t.name) continue;
  const rows = (await db.execute(t.sql)).rows;
  for (const r of rows) {
    if (tokensOf(r.description).size < 2) continue;         // 原文没有专有词，无法判断
    if (sharedTokens(r.description, r.description_zh) > 0) continue; // 闸一未过
    candidates.push({ table: t, ...r });
  }
  console.log(`${t.name}: ${rows.length} 条已译，其中候选 ${candidates.filter((c) => c.table === t).length} 条`);
}

if (!candidates.length) { console.log('无候选，结束'); process.exit(0); }
if (DRY) { console.log(`dry-run：候选 ${candidates.length} 条，未调用模型`); process.exit(0); }
if (!config.llm.apiKey) throw new Error('未配置 LLM_API_KEY');

/* ---------- 2. 安全协议重翻 + 双闸判定 ---------- */
let fixed = 0;
let tokensIn = 0;
let tokensOut = 0;
let bad = 0;

for (let i = 0; i < candidates.length; i += BATCH) {
  const chunk = candidates.slice(i, i + BATCH);
  /* 走一次翻译缓存：同一段原文如果之前被错位污染过，缓存里就是错的，
     所以这里直接用 firstSentence 后的原文当键，命中与否都要和现有译文比对 */
  const sources = chunk.map((c) => firstSentence(c.description, 220));
  let list = [];
  try {
    const r = await translateBatch(chunk.map((c) => c.description));
    list = r.list;
    tokensIn += r.tokensIn;
    tokensOut += r.tokensOut;
  } catch (e) {
    console.warn(`  ! 批次失败：${e.message}`);
    continue;
  }

  for (let k = 0; k < chunk.length; k++) {
    const c = chunk[k];
    const fresh = list[k];
    if (!fresh) continue;
    /* 闸二：新翻的也和旧的对不上，说明旧的那条确实不是这条记录的 */
    if (jaccard(c.description_zh, fresh) >= JAC_MAX) continue;
    await db.execute({ sql: c.table.set, args: [fresh, c.id] });
    /* 缓存里那条错的译文一并覆盖掉，否则以后某次重翻会把它捞回来 */
    await saveTranslations([{ src: c.description, zh: fresh }]);
    fixed++;
    if (fixed <= 10) {
      console.log(`  ✔ ${c.table.name}/${c.label}\n     旧: ${c.description_zh}\n     新: ${fresh}`);
    }
  }
  bad = i + BATCH;
  process.stdout.write(`\r  已处理 ${Math.min(bad, candidates.length)}/${candidates.length} 候选 · 修复 ${fixed} · token ${tokensIn}+${tokensOut}`);
}
console.log('');
const cost = estimateCost(tokensIn, tokensOut);
console.log(`\n=== 修复完成 ===\n候选 ${candidates.length} · 确认错位并覆盖 ${fixed} 条 · token ${tokensIn}+${tokensOut} ≈ ¥${cost.toFixed(3)}`);
