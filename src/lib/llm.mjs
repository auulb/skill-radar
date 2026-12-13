import { config } from './config.mjs';
import { firstSentence } from './translate-rule.mjs';

const SYSTEM_PROMPT = `你是一个短剧创作工具生态的分析师。阅读给定的 SKILL.md 内容，输出严格的 JSON（不要 markdown 代码块，不要多余文字），字段如下：
{
  "one_liner": "30字以内中文，一句话说清这个 skill 干什么",
  "capabilities": ["能力标签数组，如 剧本大纲/分镜生成/TikTok文案/角色设定/视频prompt"],
  "tools_used": ["涉及的工具或平台，如 即梦/Seedance/OpenAI/ChatGPT/无"],
  "content_type": "内容类型，枚举：剧本/分镜/视频prompt/角色设定/文案/其他",
  "skill_quality": 1
}
skill_quality 为 1-5 整数，评估内容完整度与可执行性：1=空壳/占位，3=有基本结构，5=完整可直接使用。
只输出 JSON。`;

function parseJson(text) {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) t = t.slice(start, end + 1);
  return JSON.parse(t);
}

/** 调用 OpenAI 兼容 chat completions 接口分析单个 SKILL.md */
export async function analyzeSkill({ name, content }) {
  if (!config.llm.apiKey) throw new Error('未配置 LLM_API_KEY');
  const truncated = content.slice(0, 12000);
  const res = await fetch(`${config.llm.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.llm.apiKey}`,
    },
    body: JSON.stringify({
      model: config.llm.model,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `Skill 名称/路径: ${name}\n\n--- SKILL.md ---\n${truncated}` },
      ],
      temperature: 0.2,
      max_tokens: 800,
      response_format: { type: 'json_object' },
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`LLM ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = await res.json();
  const parsed = parseJson(data.choices?.[0]?.message?.content || '{}');
  const usage = data.usage || {};
  return {
    summary: {
      one_liner: String(parsed.one_liner || '').slice(0, 120),
      capabilities: JSON.stringify(Array.isArray(parsed.capabilities) ? parsed.capabilities : []),
      tools_used: JSON.stringify(Array.isArray(parsed.tools_used) ? parsed.tools_used : []),
      content_type: String(parsed.content_type || '其他').slice(0, 40),
      skill_quality: Math.max(1, Math.min(5, Number(parsed.skill_quality) || 1)),
    },
    tokensIn: usage.prompt_tokens || 0,
    tokensOut: usage.completion_tokens || 0,
  };
}

/** DeepSeek 定价（¥/百万 token，输入/输出不同），用于监控面板估算花费 */
export function estimateCost(tokensIn, tokensOut) {
  return (tokensIn * 1 / 1_000_000) + (tokensOut * 2 / 1_000_000);
}

/* ================= v3：双语检索（中文进 → 英文搜 → 中文出） ================= */

const PLAN_PROMPT = `你是短剧/短视频创作领域的检索式生成器。把用户的一句话映射到给定意图簇，并生成英文检索式。
意图簇 key：script(剧本故事) storyboard(分镜镜头) gen-prompt(图像视频生成prompt) character(角色一致性) audio(配音音频) post(剪辑本地化) growth(投放运营) other
只输出 JSON，无多余文字：{"clusters":["key"],"queries":["english query"]}
要求：queries 2~4 条，全英文小写，每条不超过 4 个词，按期望召回从高到低排序；不要中文，不要解释。`;

// v0.07：独立用一次一句话摘要。v0.06 的「输入是数组、输出是裸数组」有两个问题：
//   ① 模型加一句「以下是结果：」，整批 32 条解析失败 → 整批重试 → 输入 token 白烧两遍
//   ② 致命：模型少返回一条，后面的译文整体前移一格，张冠李戴地写进别人的记录
//      （实测 catalog 首轮就出现 3 条「产品动效视频」被写成「Vocaloid 歌词 MV」）。
// 所以输出必须是**下标作 key 的对象**：缺谁就是缺谁，结构上不可能错位。
const TRANSLATE_PROMPT = `把每条英文 skill 描述压成一句中文（不超过 40 个汉字），保留工具/产品原名（如 Seedance、Claude、MCP）。
忽略 "Use when the user asks to…" / "This skill should be used when…" 这类触发条件套话，直接说这个 skill 能做什么。
输入是 JSON 字符串数组，输出 JSON 对象，下标即输入位置，逐条对应：{"zh":{"0":"...","1":"..."}}
缺哪条就略过哪个键，**绝不允许改动键的顺序或把译文挪到别的下标**。只输出该 JSON，不要解释。`;

/** 通用 chat 调用（尽量少的 token；json=true 时强制 JSON 输出） */
async function chatJson({ system, user, maxTokens, temperature = 0, json = false }) {
  if (!config.llm.apiKey) throw new Error('未配置 LLM_API_KEY');
  const res = await fetch(`${config.llm.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.llm.apiKey}` },
    body: JSON.stringify({
      model: config.llm.model,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      temperature,
      max_tokens: maxTokens,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  const data = await res.json();
  const text = data.choices?.[0]?.message?.content || '';
  const usage = data.usage || {};
  return { text, tokensIn: usage.prompt_tokens || 0, tokensOut: usage.completion_tokens || 0 };
}

/**
 * 中文想法 → 簇 + 英文检索式（一次调用，≈200 token）
 * @returns {{clusters:string[], queries:string[], tokensIn:number, tokensOut:number}}
 */
export async function planQueries(input) {
  const { text, tokensIn, tokensOut } = await chatJson({
    system: PLAN_PROMPT,
    user: String(input).slice(0, 200),
    maxTokens: 200,
  });
  let parsed = {};
  try { parsed = JSON.parse(text.replace(/```(?:json)?/g, '').trim()); } catch { parsed = {}; }
  const clusters = Array.isArray(parsed.clusters) ? parsed.clusters.filter((c) => typeof c === 'string') : [];
  const queries = Array.isArray(parsed.queries)
    ? parsed.queries.filter((q) => typeof q === 'string' && q.trim()).map((q) => q.trim().slice(0, 60)).slice(0, 4)
    : [];
  return { clusters: clusters.slice(0, 3), queries, tokensIn, tokensOut };
}

/**
 * 批量英译中
 * 送翻前先取首句 + 上限 220 字符（见 translate-rule.mjs 的 firstSentence）：
 * 输出恒定只有 40 汉字，喂全文只换来更贵的输入。
 * 返回的 list 严格按输入下标对齐；模型漏掉的条目返回空串，绝不把别人的译文顺移过来。
 * @param {string[]} texts 英文描述
 * @returns {{list:string[], tokensIn:number, tokensOut:number}}
 */
export async function translateBatch(texts) {
  const arr = texts.map((t) => firstSentence(t, 220));
  const { text, tokensIn, tokensOut } = await chatJson({
    system: TRANSLATE_PROMPT,
    user: JSON.stringify(arr),
    /* 每条 40 汉字 ≈ 40 token；留足余量，输出被截断就是整批解析失败 */
    maxTokens: 80 * arr.length + 60,
    json: true,
  });
  const list = arr.map(() => '');
  try {
    const parsed = JSON.parse(text);
    const zh = parsed?.zh ?? parsed;
    if (Array.isArray(zh)) {
      /* 兜底：模型返回了数组。按值填不按位置填——位置语义不明，宁可留空。 */
      if (zh.length === arr.length) zh.forEach((v, i) => { list[i] = typeof v === 'string' ? v : ''; });
    } else if (zh && typeof zh === 'object') {
      for (const [k, v] of Object.entries(zh)) {
        const i = Number(k);
        if (Number.isInteger(i) && i >= 0 && i < list.length && typeof v === 'string') list[i] = v;
      }
    }
  } catch {
    /* 整段解析失败就全留空，让这些行下次运行重翻，绝不写入疑似错位的数据 */
  }
  return { list: list.map((v) => v.slice(0, 80)), tokensIn, tokensOut };
}
