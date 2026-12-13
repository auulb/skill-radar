/**
 * GitHub 侧发现源
 *  1) github.com/trending —— 官方趋势页，带「今日新增 star」
 *  2) githot.dev/archive  —— 趋势榜历史快照（可回补错过的日期）
 * 两个源都只读 HTML，解析成统一结构后落库。
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36 skill-radar/0.2';

async function fetchText(url, timeoutSec = 20) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutSec * 1000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

const num = (s) => Number(String(s || '').replace(/[, ]/g, '')) || 0;
const deTag = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
/** 趋势榜里偶尔混进成人内容仓库，直接丢掉，别出现在站点上 */
const ADULT = /(porn|hentai|nsfw|18\+|\bxxx\b|onlyfans|\bjav\b)/i;

/**
 * 解析 github.com/trending
 * @returns {Array<{full_name,owner,repo,description,language,stars,stars_today,rank}>}
 */
export function parseTrending(html) {
  const out = [];
  const blocks = html.split('<article class="Box-row">').slice(1);
  blocks.forEach((b, i) => {
    // 标题里的 <a> 带一堆 data-hydro-click 属性，href 不一定紧跟标签名
    const head = b.match(/<h2 class="h3 lh-condensed"[^>]*>\s*<a [^>]*?href="\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)"/);
    if (!head) return;
    const [, owner, repo] = head;
    const desc = b.match(/<p class="col-9[^"]*"[^>]*>\s*([^<]*)/);
    const lang = b.match(/itemprop="programmingLanguage">([^<]+)/);
    // 总 star 数是 stargazers 链接里 </svg> 之后的数字（前面 16 是 svg 尺寸，别匹配错）
    const stars = b.match(/href="\/[^"]+\/stargazers"[\s\S]{0,1200}?<\/svg>\s*([\d,]+)\s*<\/a>/);
    const today = b.match(/([\d,]+)\s+stars?\s+(?:today|this week|this month)/);
    if (ADULT.test(`${owner}/${repo} ${desc?.[1] || ''}`)) return;
    out.push({
      full_name: `${owner}/${repo}`,
      owner,
      repo,
      description: desc ? desc[1].trim() : null,
      language: lang ? lang[1].trim() : null,
      stars: num(stars?.[1]),
      stars_today: num(today?.[1]),
      rank: i + 1,
    });
  });
  return out;
}

/** 抓 GitHub Trending（daily / weekly / monthly） */
export async function fetchTrending(since = 'daily') {
  const html = await fetchText(`https://github.com/trending?since=${encodeURIComponent(since)}`);
  return parseTrending(html);
}

/**
 * 解析 githot.dev 日榜归档
 * 页面文本形如：「1 4d mksglu / context-mode JavaScript · ⭐ Stars: 37.3k」
 * @returns {Array<{full_name,owner,repo,language,stars,rank}>}
 */
export function parseGithot(html) {
  const text = deTag(html);
  const re = /(\d{1,2})\s+(?:\d+d\s+)?([A-Za-z0-9_.-]+)\s*\/\s*([A-Za-z0-9_.-]+)\s*([A-Za-z+#. ]{0,20}?)\s*·\s*⭐\s*Stars:\s*([\d.]+)(k?)/g;
  const out = [];
  const seen = new Set();
  let m;
  while ((m = re.exec(text)) !== null) {
    const [, rank, owner, repo, lang, starsNum, k] = m;
    const full = `${owner}/${repo}`;
    if (ADULT.test(full)) continue;
    if (seen.has(full)) continue;
    seen.add(full);
    out.push({
      full_name: full,
      owner,
      repo,
      language: (lang || '').trim() || null,
      stars: Math.round(parseFloat(starsNum) * (k ? 1000 : 1)) || 0,
      rank: Number(rank) || out.length + 1,
    });
  }
  return out;
}

/** 抓 githot 某天的日榜（date: YYYY-MM-DD） */
export async function fetchGithotDaily(date) {
  const html = await fetchText(`https://githot.dev/archive/daily/${date}`);
  return parseGithot(html);
}
