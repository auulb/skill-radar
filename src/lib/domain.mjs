/**
 * 领域包（domain pack）—— v3 的第一个地基
 *
 * 背景：这个站是「全网 Skill 基础设施，只服务短剧这一个垂直场景」。
 * 「短剧」不是一个关键词，而是一组意图：剧本 / 分镜 / 生成 prompt / 角色一致性 /
 * 配音 / 剪辑 / 投放 / 其他。所以领域是一等公民，收在这一个文件里，可版本化。
 *
 * 三条铁律（v3 设计决策）：
 *  1. 8 个簇固定枚举，带版本号。LLM 只能「映射到已有簇」，不允许发明新簇。
 *  2. 分类 ≠ 评级。这里只判断「它属于哪一类」，不判断好坏。
 *  3. 归簇优先用规则（0 token），LLM 只是可选增强。
 */

export const DOMAIN = {
  id: 'short-drama',
  label: '短剧',
  version: 'v3.0',

  /** 生态实体名：这些是短剧领域最强的召回信号（比「短剧」这个词本身更强） */
  entities: [
    '即梦', 'Seedance', '可灵', 'Kling', 'Runway', 'Veo', 'Sora', 'Pika',
    '剪映', 'CapCut', 'Midjourney', 'ElevenLabs', 'Suno', 'HeyGen', '海螺', 'Vidu',
  ],

  /** 负向词：命中即排除（只放确定不属于本领域的强信号，别放弱的） */
  negatives: ['招聘', '求职', '简历模板', 'kubernetes', 'blockchain', 'crypto', '炒币', '量化交易'],

  /**
   * 8 个意图簇（固定枚举，顺序即展示顺序）
   *  - words：规则归簇用的词表（中文用 includes，英文用词边界匹配）
   *  - queries：点这个簇等于发起的检索式（0 token 扩写）
   */
  clusters: [
    {
      key: 'script',
      label: '剧本与故事',
      words: ['剧本', '脚本', '大纲', '台词', '故事', '情节', '改编', '小说', '人物小传', '世界观', '冲突', '结尾', '钩子设计',
        'screenplay', 'script', 'story', 'plot', 'outline', 'dialogue', 'narrative', 'screenwriting', 'storyline', 'beat sheet'],
      queries: ['短剧 剧本', '短剧剧本 创作', '剧本创作', '分集大纲', '台词 生成', 'screenplay', 'short drama script'],
    },
    {
      key: 'storyboard',
      label: '分镜与镜头语言',
      words: ['分镜', '镜头', '运镜', '景别', '构图', '机位', '转场', '故事板', '场记', '调度',
        'storyboard', 'shot list', 'camera', 'framing', 'animatic', 'continuity', 'cinematography', 'shot'],
      queries: ['短剧 分镜', '分镜脚本', '分镜 生成', 'storyboard', 'storyboard creation', 'shot list'],
    },
    {
      key: 'gen-prompt',
      label: '图像/视频生成 prompt',
      words: ['提示词', '图生视频', '文生视频', '出图', '生成图', '生成视频', '视频生成', '首帧', '尾帧', '关键帧',
        'prompt', 'text-to-video', 'image-to-video', 't2v', 'i2v', 'video generation', 'image generation', 'seedance', '即梦'],
      queries: ['即梦 提示词', 'Seedance prompt', '视频提示词', 'video prompt', 'text to video prompt', 'image to video'],
    },
    {
      key: 'character',
      label: '角色与一致性',
      words: ['角色', '人设', '一致性', '参考图', '换脸', '口型', '三视图', '数字人', '数字分身', '演员',
        'character', 'consistency', 'reference image', 'identity', 'lip sync', 'face swap', 'avatar'],
      queries: ['角色 一致性', '角色设定', '参考图 一致性', 'character consistency', 'lip sync'],
    },
    {
      key: 'audio',
      label: '配音与音频',
      words: ['配音', '音效', '配乐', '旁白', '语音合成', '音色', '背景音乐', '声音克隆',
        'tts', 'voice', 'audio', 'sound', 'music', 'dubbing', 'narration', 'voice clone'],
      queries: ['配音 生成', 'AI 配音', '音效 生成', 'tts', 'voice clone', 'background music'],
    },
    {
      key: 'post',
      label: '剪辑与本地化',
      words: ['剪辑', '字幕', '翻译', '后期', '混剪', '成片', '封面', '缩略图', '转写', '压制', '对齐',
        'subtitle', 'caption', 'edit', 'editing', 'remix', 'thumbnail', 'translate', 'transcribe', 'ffmpeg'],
      queries: ['剪辑 自动化', '字幕 生成', '字幕 翻译', '视频剪辑 skill', 'subtitle', 'video editing'],
    },
    {
      key: 'growth',
      label: '投放与运营',
      words: ['投放', '运营', '标题', '爆款', '涨粉', '选题', '素材管理', '数据复盘', '分发', '账号矩阵', '变现',
        'hook', 'title', 'growth', 'marketing', 'seo', 'ads', 'distribution', 'analytics'],
      queries: ['短剧 投放', '短视频 标题', '爆款 选题', '素材管理', 'marketing skill', 'content calendar'],
    },
    {
      key: 'other',
      label: '其他',
      words: [],
      queries: [],
    },
  ],
};

export const OTHER_CLUSTER = 'other';
export const clusterByKey = (key) => DOMAIN.clusters.find((c) => c.key === key) || null;
/** 簇的稳定序号（落库用，0..7），新增簇只能往后加，不能插队 */
export const clusterIndex = (key) => DOMAIN.clusters.findIndex((c) => c.key === key);

/* ================= 文本匹配：中文 includes / 英文词边界 ================= */

const isAscii = (s) => /^[\x20-\x7E]+$/.test(s);
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const MATCHERS = new Map();
function matcherOf(term) {
  if (MATCHERS.has(term)) return MATCHERS.get(term);
  const t = term.toLowerCase();
  const m = isAscii(t)
    ? new RegExp(`(^|[^a-z0-9])${escRe(t)}([^a-z0-9]|$)`, 'i')
    : null;
  MATCHERS.set(term, { t, m });
  return MATCHERS.get(term);
}

function hits(text, term) {
  const { t, m } = matcherOf(term);
  if (m) return m.test(text);
  return text.includes(t);
}

/* ================= 规则归簇（0 token） ================= */

/**
 * 给一段文本（name + description）归簇。
 * 打分：命中一个词 +1；ASCII 多词短语（含空格）再 +1；命中生态实体额外 +0.5（用于打破平局）
 * @returns {{key:string, index:number, label:string, score:number, matched:string[]}}
 */
export function clusterOf(text = '') {
  const t = ` ${String(text).toLowerCase()} `;
  let best = { key: OTHER_CLUSTER, index: clusterIndex(OTHER_CLUSTER), label: '其他', score: 0, matched: [] };

  for (const c of DOMAIN.clusters) {
    if (!c.words.length) continue;
    const matched = c.words.filter((w) => hits(t, w));
    if (!matched.length) continue;
    let score = matched.length;
    for (const w of matched) if (w.includes(' ') || w.includes('-')) score += 1;
    if (score > best.score) best = { key: c.key, index: clusterIndex(c.key), label: c.label, score, matched };
  }

  if (best.score > 0) {
    const ent = DOMAIN.entities.filter((e) => hits(t, e));
    if (ent.length) best.score += Math.min(ent.length, 3) * 0.5;
  }
  return best;
}

/**
 * 名称 + 描述分开打分：名称命中权重 ×2。
 * 因为 `storyboard-creation` 的描述里常出现 "story"（会误判成剧本簇），
 * 而名称本身已经足够说明它属于分镜簇。
 */
export function clusterOfSkill(name = '', description = '') {
  const a = clusterOf(name);
  const b = clusterOf(description);
  const aScore = a.score * 2;
  if (aScore > 0 && aScore >= b.score) return { ...a, score: aScore };
  return b;
}

/** 是否属于本领域（负向词一票否决 + 至少命中一个簇词或实体） */export function inDomain(text = '') {
  const t = ` ${String(text).toLowerCase()} `;
  if (DOMAIN.negatives.some((w) => hits(t, w))) return false;
  if (DOMAIN.entities.some((e) => hits(t, e))) return true;
  return clusterOf(text).score > 0;
}

/** 语言判定：中文字符占比 */
export function guessLang(text = '') {
  const s = String(text || '');
  if (!s.trim()) return null;
  const cjk = (s.match(/[\u4e00-\u9fa5]/g) || []).length;
  const letters = (s.match(/[a-zA-Z]/g) || []).length;
  if (cjk === 0 && letters === 0) return null;
  const ratio = cjk / (cjk + letters / 2 || 1);
  if (cjk >= 4 && ratio > 0.5) return 'zh';
  if (cjk > 0 && letters > 0) return 'mixed';
  return letters > 0 ? 'en' : null;
}

/* ================= 输入分流：一个输入框，没有开关 ================= */

const IDEA_SIGNS = /我想|我想做|帮我|能不能|有没有|怎么|如何|想要|希望|求个|需要一|给我|适合|推荐|做一个|搞个|做个/i;

/** 判定一句话是「关键词」还是「想法」——决定走 0 token 规则扩写还是 LLM 映射 */
export function classifyInput(input = '') {
  const s = String(input).trim();
  const cjk = (s.match(/[\u4e00-\u9fa5]/g) || []).length;
  const words = (s.match(/[a-zA-Z0-9-]+/g) || []).length;
  const len = cjk + words;
  const isIdea = IDEA_SIGNS.test(s) || cjk > 12 || words > 6;
  return { isIdea, len, cjk, words };
}

/**
 * 一次输入 → 一组检索式 + 命中的簇。全规则，0 token。
 * @returns {{mode:'rule'|'idea', queries:string[], clusters:Array, matched:boolean, tokens:0, reason:string}}
 */
export function planQuery(input = '') {
  const raw = String(input).trim();
  if (!raw) return { mode: 'rule', queries: [], clusters: [], matched: false, tokens: 0, reason: '空输入' };

  const { isIdea } = classifyInput(raw);
  const c = clusterOf(raw);
  const exec = clusterOf(raw + ' ' + DOMAIN.entities.join(' ')); // 实体兜底（如「即梦」直接命生成簇）
  const hit = c.score > 0 ? c : exec;

  const queries = [];
  const push = (q) => { if (q && !queries.includes(q)) queries.push(q); };
  // 想法模式下原句不是检索式（拿去 LIKE 只会全是噪音），只在没有簇命中时兜底保留
  if (!isIdea || hit.score === 0) push(raw);
  if (hit.score > 0) for (const q of clusterByKey(hit.key).queries) push(q);

  // 英文检索式必须进前两条：Skillselion / skills.sh / skillsmp 这些索引只吃英文，
  // 全中文检索式会让它们全军覆没（实测：中文「分镜」在 Skillselion 返回 0 条）。
  const asciiAt = queries.findIndex((x) => /^[\x20-\x7E]+$/.test(x));
  if (asciiAt > 1) {
    const [en] = queries.splice(asciiAt, 1);
    queries.splice(1, 0, en);
  }

  return {
    mode: isIdea ? 'idea' : 'rule',
    queries: queries.slice(0, 7),
    clusters: hit.score > 0 ? [{ key: hit.key, label: hit.label, score: hit.score, matched: hit.matched }] : [],
    matched: hit.score > 0,
    fallbackRaw: isIdea && hit.score > 0 ? raw : null,
    tokens: 0,
    reason: isIdea ? '长句/想法：已按关键词以外的簇检索式展开（0 token）' : '关键词：规则扩写',
  };
}

/** 簇墙：给首屏直接渲染用 */
export function clusterWall() {
  return DOMAIN.clusters.map((c) => ({ key: c.key, label: c.label, queries: c.queries.slice(0, 4) }));
}
