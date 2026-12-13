/**
 * 归并层：归属（出现在哪个平台分组）与字段（卡片上显示什么）是两件事。
 *  - 归属：按 ATTRIBUTION_ORDER，先到者赢，其余平台只贡献 badge
 *  - 字段：跨源择优（中文优先 → 更长），热度取最大
 */
import { skillIdentity } from './identity.mjs';
import { clusterOfSkill, guessLang } from './domain.mjs';
import { attributionRank } from './platforms.mjs';

/** 给一条平台结果补上 uid / 簇 / 语言（0 token） */
export function decorate(item) {
  const ident = skillIdentity(item);
  const cl = clusterOfSkill(item.name || '', item.description || '');
  return {
    ...item,
    uid: ident.uid,
    repo: ident.repo,
    path: ident.path,
    identKind: ident.kind,
    cluster: cl.key,
    clusterLabel: cl.label,
    clusterScore: cl.score,
    lang: guessLang(item.description || item.name),
    installs: Number(item.extra?.installs ?? item.extra?.downloads ?? 0) || 0,
    installsLastDay: Number(item.extra?.installsLastDay ?? 0) || 0,
    pushedAt: item.extra?.pushedAt || null,
    risk: item.extra?.verdict || null,
  };
}

/**
 * 从一批结果里摘出「还没被前面平台认领」的条目
 * @param {Array} items 已 decorate 的条目
 * @param {Set<string>} claimed 全局已认领 uid
 * @param {number} limit 本平台要凑多少条（补位在调用方多取候选后由这里截断）
 */
export function claim(items, claimed, limit) {
  const out = [];
  const skipped = [];
  for (const it of items) {
    if (out.length >= limit) break;
    if (claimed.has(it.uid)) { skipped.push(it.uid); continue; }
    claimed.add(it.uid);
    out.push({ ...it, claimedBy: null });
  }
  return { items: out, skipped };
}

/** 字段择优：把 later 的更好字段合进 prev */
export function mergeBest(prev, next) {
  if (!prev) return next;
  const prevZh = prev.lang === 'zh';
  const nextZh = next.lang === 'zh';
  let description = prev.description;
  let lang = prev.lang;
  if (next.description && (!prev.description
      || (nextZh && !prevZh)
      || (nextZh === prevZh && next.description.length > prev.description.length))) {
    description = next.description;
    lang = next.lang;
  }
  const platforms = new Set([...(prev.platforms || [prev.platform]), ...(next.platforms || [next.platform])]);
  return {
    ...prev,
    description,
    lang,
    stars: Math.max(prev.stars || 0, next.stars || 0),
    installs: Math.max(prev.installs || 0, next.installs || 0),
    installsLastDay: Math.max(prev.installsLastDay || 0, next.installsLastDay || 0),
    pushedAt: prev.pushedAt || next.pushedAt,
    risk: prev.risk || next.risk,
    cluster: prev.cluster !== 'other' ? prev.cluster : next.cluster,
    clusterLabel: prev.cluster !== 'other' ? prev.clusterLabel : next.clusterLabel,
    platforms: [...platforms].sort((a, b) => attributionRank(a) - attributionRank(b)),
  };
}
