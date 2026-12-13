/**
 * 流式搜索编排（零 Next 依赖，可直接在 Node 里跑测试）
 *
 * 「并行请求 · 有序渲染 · 边走边去重」：
 *   1. 规则规划 → 想法模式可选一次小 LLM 调用（中文想法 → 英文检索式）
 *   2. 所有平台并行发出，但按 ATTRIBUTION_ORDER 依次 yield
 *   3. 先到的平台先赢归属，后来者只贡献 badge（claim）
 *   4. 收尾发 refine 补丁：跨源字段择优（中文优先）
 *   5. 首屏英文描述批量翻中文，带 DB 缓存（同段文字只花一次 token）
 */
import { CONNECTORS } from './connectors/index.mjs';
import { PLATFORMS, attributionRank } from './platforms.mjs';
import { planQuery } from './domain.mjs';
import { planQueries, translateBatch } from './llm.mjs';
import { config } from './config.mjs';
import { decorate, claim, mergeBest } from './merge.mjs';
import { getTranslations, saveTranslations } from './db.mjs';

export const QUERY_FANOUT = 2;          // 每次搜索最多跑几条检索式
export const PER_PLATFORM_DEADLINE = 2400; // 轮到某平台时最多等多久
export const LATE_GRACE = 2500;         // 迟到补位：慢平台额外等待上限（尾部再给一次机会，别让慢源直接消失）
/* 已知会慢 / 会限流的源（agentskill 冷启动、Skillselion 风控、SkillsMP 配额）排在最后，
   给它们更长的耐心：反正它们本来就不在前几屏，多等两秒好过整段消失 */
export const FLAKY_DEADLINE = 6500;
const FLAKY = new Set(['agentskill', 'skillsmp']);
const deadlineOf = (id) => (FLAKY.has(id) ? FLAKY_DEADLINE : PER_PLATFORM_DEADLINE);
const TRANSLATE_CAP = 24;               // 一次最多翻多少条

const nameOf = (id) => PLATFORMS.find((p) => p.api === id)?.name || id;

function withDeadline(p, ms) {
  return Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
}

async function runConnector(fn, queries, limit) {
  const t0 = Date.now();
  const settled = await Promise.allSettled(queries.map((q) => fn(q, limit)));
  const items = [];
  let error = null;
  for (const s of settled) {
    if (s.status === 'fulfilled') items.push(...s.value);
    else if (!error) error = String(s.reason?.message || s.reason || '未知错误');
  }
  if (!items.length && error) throw new Error(error);
  return { items, ms: Date.now() - t0, error };
}

/**
 * @param {{q:string, limit?:number, allowLlm?:boolean, picked?:string[]}} params
 * @yields {object} 事件：plan / platform / refine / zh / done / error
 */
export async function* runSearch({ q, limit = 8, allowLlm = true, picked = [] }) {
  const t0 = Date.now();
  let tokensIn = 0;
  let tokensOut = 0;

  /* ---------- 1. 规划 ---------- */
  const rule = planQuery(q);
  let plan = { mode: rule.mode, clusters: rule.clusters.map((c) => c.key), queries: rule.queries, llm: false };
  let llmError = null;

  if (allowLlm && config.llm.apiKey && rule.mode === 'idea') {
    try {
      const l = await planQueries(q);
      tokensIn += l.tokensIn; tokensOut += l.tokensOut;
      if (l.queries.length) {
        plan = { mode: 'idea', clusters: l.clusters.length ? l.clusters : plan.clusters, queries: l.queries, llm: true };
      }
    } catch (e) { llmError = e.message; }
  }

  const queries = (plan.llm ? plan.queries : rule.queries).slice(0, QUERY_FANOUT);
  yield {
    type: 'plan',
    q,
    mode: plan.mode,
    llm: plan.llm,
    llmError,
    clusters: plan.clusters,
    clusterLabels: plan.clusters,
    queries,
    intentRaw: rule.fallbackRaw || null,
    tokens: { in: tokensIn, out: tokensOut },
  };

  /* ---------- 2. 并行 + 有序 flush ---------- */
  /* offlineOnly 的源不参与实时搜索（例如 Skillselion：Vercel 出口被 403），只留给批量采集 */
  const targets = CONNECTORS.filter((c) => !c.offlineOnly && (!picked.length || picked.includes(c.id)) && (!c.needs || process.env[c.needs]));
  const skipped = CONNECTORS
    .filter((c) => !c.offlineOnly && c.needs && !process.env[c.needs])
    .map((c) => ({ type: 'platform', id: c.id, name: nameOf(c.id), ok: false, skipped: true, count: 0, items: [] }));

  const pending = new Map(targets.map((c) => [
    c.id,
    runConnector(c.fn, queries, limit * 2)
      .then((r) => ({ ...r, id: c.id }))
      .catch((e) => ({ id: c.id, items: [], ms: 0, error: e.message })),
  ]));

  const order = [...targets].sort((a, b) => attributionRank(a.id) - attributionRank(b.id));
  const claimed = new Set();
  const best = new Map();
  const settled = new Set();
  let rawTotal = 0;
  let keptTotal = 0;

  for (const s of skipped) yield s;

  for (const c of order) {
    const r = await withDeadline(pending.get(c.id), deadlineOf(c.id));
    if (!r) {
      yield { type: 'platform', id: c.id, name: nameOf(c.id), ok: false, timeout: true, unavailable: true, count: 0, items: [] };
      continue;
    }
    settled.add(c.id);
    rawTotal += r.items.length;
    const decorated = r.items.map(decorate);
    for (const it of decorated) {
      best.set(it.uid, mergeBest(best.get(it.uid), { ...it, platforms: [it.platform] }));
    }
    const { items } = claim(decorated, claimed, limit);
    keptTotal += items.length;
    yield {
      type: 'platform',
      id: c.id,
      name: nameOf(c.id),
      ok: !r.error || items.length > 0,
      error: r.error || null,
      /* 整段回空（配额 429 / 被风控 403 / 其它硬失败）：前端折叠成一行提示，不占一张大卡片 */
      unavailable: !items.length && !!r.error,
      ms: r.ms,
      count: decorated.length,
      kept: items.length,
      items: items.map((it) => ({
        uid: it.uid, name: it.name, description: it.description, url: it.source_url,
        repo: it.repo, stars: it.stars, installs: it.installs, installsLastDay: it.installsLastDay,
        lang: it.lang, cluster: it.cluster, clusterLabel: it.clusterLabel, risk: it.risk,
        extra: it.extra, platforms: [it.platform],
      })),
    };
  }

  /* ---------- 2b. 迟到补位：慢平台不再被直接丢弃 ---------- */
  const timedOut = order.filter((c) => !settled.has(c.id));
  for (const c of timedOut) {
    const r = await withDeadline(pending.get(c.id), LATE_GRACE);
    if (!r || !r.items?.length) continue;
    settled.add(c.id);
    rawTotal += r.items.length;
    const decorated = r.items.map(decorate);
    for (const it of decorated) best.set(it.uid, mergeBest(best.get(it.uid), { ...it, platforms: [it.platform] }));
    const { items } = claim(decorated, claimed, limit);
    keptTotal += items.length;
    yield {
      type: 'platform',
      id: c.id,
      name: nameOf(c.id),
      late: true,
      ok: true,
      error: r.error || null,
      ms: r.ms,
      count: decorated.length,
      kept: items.length,
      items: items.map((it) => ({
        uid: it.uid, name: it.name, description: it.description, url: it.source_url,
        repo: it.repo, stars: it.stars, installs: it.installs, installsLastDay: it.installsLastDay,
        lang: it.lang, cluster: it.cluster, clusterLabel: it.clusterLabel, risk: it.risk,
        extra: it.extra, platforms: [it.platform],
      })),
    };
  }

  /* ---------- 3. 字段择优补丁 ---------- */
  const refine = [];
  for (const uid of claimed) {
    const b = best.get(uid);
    if (!b) continue;
    refine.push({
      uid,
      description: b.description,
      lang: b.lang,
      stars: b.stars,
      installs: b.installs,
      installsLastDay: b.installsLastDay,
      platforms: b.platforms,
      cluster: b.cluster,
      clusterLabel: b.clusterLabel,
    });
  }
  yield { type: 'refine', items: refine };

  /* ---------- 4. 英文首屏 → 中文（带缓存） ---------- */
  if (allowLlm && config.llm.apiKey) {
    const need = refine.filter((r) => r.lang !== 'zh' && r.description);
    const uniq = [...new Map(need.map((r) => [r.description, r])).values()].slice(0, TRANSLATE_CAP);
    if (uniq.length) {
      try {
        const cached = await getTranslations(uniq.map((r) => r.description));
        const todo = uniq.filter((r) => !cached.has(r.description));
        const zhMap = {};
        for (const r of uniq) if (cached.has(r.description)) zhMap[r.uid] = cached.get(r.description);
        if (todo.length) {
          const t = await translateBatch(todo.map((r) => r.description));
          tokensIn += t.tokensIn; tokensOut += t.tokensOut;
          await saveTranslations(todo.map((r, i) => ({ src: r.description, zh: t.list[i] })).filter((x) => x.zh));
          todo.forEach((r, i) => { if (t.list[i]) zhMap[r.uid] = t.list[i]; });
        }
        yield { type: 'zh', map: zhMap, cached: uniq.length - todo.length, translated: todo.length };
      } catch (e) {
        yield { type: 'zh', map: {}, error: e.message };
      }
    }
  }

  yield {
    type: 'done',
    ms: Date.now() - t0,
    raw: rawTotal,
    kept: keptTotal,
    deduped: rawTotal - keptTotal,
    tokens: { in: tokensIn, out: tokensOut },
    llm: plan.llm,
  };
}
