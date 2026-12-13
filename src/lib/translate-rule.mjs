/**
 * 「这条描述要不要翻成中文」的唯一判定（v0.07）
 *
 * 为什么单独抽一个文件：存量补翻（scripts/translate.mjs）、每周增量、残留审计
 * （scripts/audit-zh.mjs）三处必须用同一份定义。历史上这三处各写一套，结果
 * 「脚本认为已经翻了、审计认为还欠着」——那 34 条纯英文在库里躺了一个月没人发现。
 *
 * v0.06 的旧规则是「有汉字就算中文」，导致下面这类描述被永久跳过：
 *   Use when the user asks to "script this short video", "write a TikTok / Reels script"
 * 汉字只有几个标点/引号，视觉上仍是英文，但 CJK.test() 直接判定「已是中文」。
 * v0.07 改成「英文词为主即需翻」。
 */

const CJK_TEST = /[\u3400-\u9FFF\uF900-\uFAFF]/;
const CJK_ALL = /[\u3400-\u9FFF\uF900-\uFAFF]/g;
const EN_TEST = /[A-Za-z]{3,}/;
const EN_ALL = /[A-Za-z]{3,}/g;

/** 汉字占比低于它 → 零星术语/引号，整体仍算英文 */
export const CJK_RATIO_MAX = 0.08;
/** 英文词数门槛 → 少于它说明英文只是产品名，不构成句子 */
export const EN_WORDS_MIN = 6;
/** 太短的串（★、emoji、单个缩写）不值得花 token */
const MIN_LEN = 4;

/** 汉字占比 */
export function cjkRatio(s = '') {
  const t = String(s);
  return (t.match(CJK_ALL) || []).length / Math.max(1, t.length);
}

/** 英文单词（3 字母以上）个数 */
export function enWords(s = '') {
  return (String(s).match(EN_ALL) || []).length;
}

/**
 * 需要中文译文 → true
 *   纯英文（无汉字）                    → 需要
 *   汉字占比 < 8% 且英文词 ≥ 6          → 需要（旧规则漏掉的那批）
 *   真混排（术语保留，占比 ≥ 8%）       → 不需要
 *   无英文单词                          → 不需要
 */
export function needsZh(s) {
  if (typeof s !== 'string') return false;
  const t = s.trim();
  if (t.length < MIN_LEN) return false;
  if (!EN_TEST.test(t)) return false;          // 没有英文单词，不用翻
  if (!CJK_TEST.test(t)) return true;          // 纯英文
  return cjkRatio(t) < CJK_RATIO_MAX && enWords(t) >= EN_WORDS_MIN;
}

/**
 * 送翻的文本：取首句，上限 max 字符。
 *
 * 依据：catalog 侧描述 p50 300 字符、p90 790、最长 2690，但输出恒定只有 40 汉字，
 * 喂全文换不到更完整的中文，只换来更贵的输入。首句 p50 仅 114 字符、p90 219，
 * 已足够说明这个 skill 干什么。实测输入 token 从 19.2 万降到 6.2 万。
 */
export function firstSentence(s, max = 220) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  /* 只认「句号 + 空白/结尾」，避免切开 2.0 / v1.5 / e.g 这类 */
  const m = head.match(/^[\s\S]*?[.。!！?？](?=\s|$)/);
  if (m && m[0].trim().length >= 12) return m[0].trim();
  return head.trim();
}
