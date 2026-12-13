'use client';
import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { clusterWall } from '@/lib/domain.mjs';

const PLATFORM_LABEL = {
  claudeskills: 'claudeskills',
  agentskill: 'agentskill',
  skillmd: 'SkillMD',
  clawhub: 'ClawHub',
  skillhub: 'SkillHub',
  cocoloop: 'CocoLoop',
  skillsmp: 'SkillsMP',
  skillssh: 'skills.sh',
  skillselion: 'Skillselion',
  'claude-marketplaces': 'Claude Marketplaces',
  smithery: 'Smithery',
  xia345: 'xia345',
  'coze-skills': '扣子',
  'kimi-claw': 'Kimi Claw',
  agensi: 'Agensi',
  lingji: '灵玑',
  'red-skill': 'Red Skill',
};

const GROUP_LABEL = {
  official: '官方',
  framework: '框架/体系',
  awesome: '合集索引',
  tracker: '聚合跟踪',
  single: '单体技能仓',
  material: '素材/案例',
  other: '非 skill',
  zh: '中文生态',
  vertical: '短剧/视频',
  discovered: '自动发现',
};

const BOARD_LABEL = { stars: '总星榜', aggregate: 'Skill 聚合榜', single: '单 Skill 榜' };

const ROLE_LABEL = { official: '官方', framework: '框架/体系', awesome: '合集索引', tracker: '聚合跟踪', single: '单体技能仓', material: '素材/案例', other: '非 skill' };

const fmtStars = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0));
const fmtNum = (n) => (n >= 10000 ? `${(n / 10000).toFixed(1)}万` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n ?? 0));
const withQ = (tpl, q) => (tpl || '#').replace('{q}', encodeURIComponent((q || '').trim()));

/** 上游描述里带着 &amp; 之类的实体，展示前还原一次（纯展示处理，不改库） */
const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'", '&nbsp;': ' ' };
const txt = (s) => String(s ?? '').replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (m) => ENT[m] ?? m);

/** v0.06：库里的说明统一先取中文（description_zh），没译文再退回原文，前端不用到处挑字段 */
const descOf = (o, max = 0) => {
  const s = txt(o?.description_zh || o?.description || '');
  return max ? s.slice(0, max) : s;
};

/** 输入是「关键词」还是「一句想法」——决定 placeholder，也提示用户零 LLM 也能用 */
const IDEA_RE = /我想|我想做|帮我|能不能|有没有|怎么|如何|想要|希望|求个|需要一|给我|适合|推荐|做一个|搞个|做个/i;
const looksIdea = (s = '') => IDEA_RE.test(s) || (s.match(/[\u4e00-\u9fa5]/g) || []).length > 12;

const THEME_KEY = 'skill-radar-theme';

/** 顶栏右侧的主题开关：亮色显示月亮，暗色显示太阳（图标由 CSS 按 data-theme 切换） */
function ThemeToggle() {
  const [theme, setTheme] = useState(null);

  useEffect(() => {
    setTheme(document.documentElement.getAttribute('data-theme') || 'light');
    document.documentElement.classList.add('theme-ready');
  }, []);

  const toggle = () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* 隐私模式忽略 */ }
    setTheme(next);
  };

  const isDark = theme === 'dark';
  return (
    <button type="button" className="icon-btn" onClick={toggle}
      aria-label={isDark ? '切换到亮色模式' : '切换到暗色模式'} aria-pressed={!!isDark}
      title={isDark ? '当前暗色 · 点击切亮色' : '当前亮色 · 点击切暗色'}>
      <svg className="icon-sun" width="15" height="15" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" />
        <path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" />
        <path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" />
      </svg>
      <svg className="icon-moon" width="15" height="15" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
      </svg>
    </button>
  );
}

/**
 * 分页条（v0.08）：首页 / 上页 / 页码窗口 / 下页 / 末页 + 跳页。
 * 页码窗口最多 9 格，始终把当前页圈在中间，页数多了也不会把顶栏撑开。
 */
function Pager({ page, pages, total, pageSize, onPage, unit = '条' }) {
  const [jump, setJump] = useState('');
  if (pages <= 1) {
    return <div className="pager"><span className="pager-info">共 {total} {unit} · 单页装得下</span></div>;
  }
  const nums = [];
  const start = Math.max(1, Math.min(page - 4, pages - 8));
  const end = Math.min(pages, start + 8);
  for (let i = start; i <= end; i++) nums.push(i);

  const go = (p) => { const n = Math.min(Math.max(1, Number(p) || 1), pages); if (n !== page) onPage(n); };
  const doJump = () => { go(jump); setJump(''); };

  return (
    <div className="pager">
      <span className="pager-info">
        共 {total} {unit} · 每页 {pageSize} · 第 <b>{page}</b> / {pages} 页
      </span>
      <div className="pager-btns">
        <button onClick={() => go(1)} disabled={page === 1} title="第一页">«</button>
        <button onClick={() => go(page - 1)} disabled={page === 1}>‹ 上页</button>
        {start > 1 && <span className="pager-gap">…</span>}
        {nums.map((n) => (
          <button key={n} className={n === page ? 'active' : ''} onClick={() => go(n)}>{n}</button>
        ))}
        {end < pages && <span className="pager-gap">…</span>}
        <button onClick={() => go(page + 1)} disabled={page === pages}>下页 ›</button>
        <button onClick={() => go(pages)} disabled={page === pages} title="最后一页">»</button>
      </div>
      <div className="pager-jump">
        <input type="text" inputMode="numeric" value={jump} placeholder="页码"
          onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => { if (e.key === 'Enter') doJump(); }} />
        <button onClick={doJump} disabled={!jump}>跳转</button>
      </div>
    </div>
  );
}

export default function Home() {
  const [tab, setTab] = useState('search'); // search | library | github | monitor

  /* ---- 流式搜索 ---- */
  const [q, setQ] = useState('分镜');
  const [plan, setPlan] = useState(null);
  const [sections, setSections] = useState([]);
  const [zhMap, setZhMap] = useState({});
  const [streaming, setStreaming] = useState(false);
  const [doneInfo, setDoneInfo] = useState(null);
  const [searchedQ, setSearchedQ] = useState('');
  const abortRef = useRef(null);
  const wall = useMemo(() => clusterWall().filter((c) => c.key !== 'other'), []);

  /* ---- 平台矩阵 ---- */
  const [platforms, setPlatforms] = useState([]);
  const [apiCount, setApiCount] = useState(0);
  const [linkCount, setLinkCount] = useState(0);

  /* ---- 库内检索（v0.08：两段分区 + 服务端分页） ---- */
  const [filters, setFilters] = useState({ platform: '', type: '', minQuality: '', starred: '', sort: 'stars' });
  const [libQ, setLibQ] = useState('');
  const [libSeg, setLibSeg] = useState('catalog');   // catalog = 平台快照（先），repo = 合集条目（后）
  const [libPage, setLibPage] = useState(1);
  const [libSize, setLibSize] = useState(200);       // 默认 200：只渲染当页，不拉全表
  const [lib, setLib] = useState(null);              // { segment,page,pageSize,total,pages,totals,rows }
  const [libLoading, setLibLoading] = useState(false);
  const [libQSent, setLibQSent] = useState('');      // 已提交的搜索词：列表 / 导出 / 命中提示都跟它走，不跟输入框走

  /* ---- GitHub 榜单 ---- */
  const [ghBoard, setGhBoard] = useState('stars');
  const [gh, setGh] = useState(null);
  const [ghLoading, setGhLoading] = useState(false);

  const [stats, setStats] = useState(null);
  const [repoView, setRepoView] = useState(null); // 点仓库展开的清单
  const [repoQ, setRepoQ] = useState('');
  const [repoCluster, setRepoCluster] = useState('');
  const [repoShowOff, setRepoShowOff] = useState(false);
  const [detail, setDetail] = useState(null);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(''), 2800); };

  /* ---------------- 数据加载 ---------------- */

  const loadPlatforms = useCallback(async () => {
    try {
      const r = await fetch('/api/platforms');
      const d = await r.json();
      if (d.ok) { setPlatforms(d.platforms || []); setApiCount(d.apiCount || 0); setLinkCount(d.linkCount || 0); }
    } catch { /* 忽略 */ }
  }, []);

  const loadStats = useCallback(async () => {
    try { const r = await fetch('/api/stats'); const d = await r.json(); if (d.ok) setStats(d); } catch {}
  }, []);

  /* libQ 的镜像：loadLibrary 从这里读搜索词，避免每敲一个字都触发整页重拉 */
  const libQRef = useRef('');
  useEffect(() => { libQRef.current = libQ; }, [libQ]);
  const loadLibrary = useCallback(async (over = {}) => {
    /* 搜索词走 ref：否则 libQ 进 deps 会让「每敲一个字」都重拉一页 1000 条。
       现在只有回车 / 点检索才改结果集，筛选器、翻页、换段才自动重拉。 */
    const q = String(over.q ?? libQRef.current).trim();
    setLibLoading(true);
    const qs = new URLSearchParams({
      ...filters,
      segment: libSeg,
      page: String(over.page ?? libPage),
      pageSize: String(libSize),
    });
    if (q) qs.set('q', q);
    try {
      const r = await fetch(`/api/skills?${qs}`);
      const d = await r.json();
      if (d.ok) { setLib(d); setLibQSent(q); } else flash(`加载失败：${d.error}`);
    } catch { flash('加载失败'); }
    setLibLoading(false);
  }, [filters, libSeg, libPage, libSize]);

  /* 段切换 / 翻页 / 改筛选都要回到第 1 页 */
  const goSeg = useCallback((s) => { setLibSeg(s); setLibPage(1); }, []);
  const goPage = useCallback((p) => setLibPage(p), []);
  const applyFilter = useCallback((patch) => { setFilters((f) => ({ ...f, ...patch })); setLibPage(1); }, []);

  const loadGithub = useCallback(async () => {
    setGhLoading(true);
    try {
      const qs = new URLSearchParams({ board: ghBoard, limit: '120' });
      const r = await fetch(`/api/github/board?${qs}`);
      const d = await r.json();
      if (d.ok) setGh(d); else flash(`加载榜单失败：${d.error}`);
    } catch { flash('加载榜单失败'); }
    setGhLoading(false);
  }, [ghBoard]);

  /* ---------------- 流式搜索 ---------------- */

  const handleEvent = useCallback((ev) => {
    if (ev.type === 'plan') { setPlan(ev); return; }
    if (ev.type === 'platform') {
      setSections((prev) => [...prev.filter((s) => s.id !== ev.id), ev]);
      return;
    }
    if (ev.type === 'refine') {
      const byUid = new Map(ev.items.map((r) => [r.uid, r]));
      setSections((prev) => prev.map((sec) => ({
        ...sec,
        items: (sec.items || []).map((it) => {
          const r = byUid.get(it.uid);
          return r ? { ...it, ...r } : it;
        }),
      })));
      return;
    }
    if (ev.type === 'zh') { setZhMap(ev.map || {}); return; }
    if (ev.type === 'done') { setDoneInfo(ev); setStreaming(false); return; }
    if (ev.type === 'error') { flash(`搜索出错：${ev.error}`); setStreaming(false); }
  }, []);

  const runSearch = useCallback(async (keyword) => {
    const term = String(keyword ?? q).trim();
    if (!term) return;
    setQ(term);
    setSearchedQ(term);
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStreaming(true);
    setPlan(null);
    setSections([]);
    setZhMap({});
    setDoneInfo(null);

    try {
      const res = await fetch(`/api/search/stream?q=${encodeURIComponent(term)}&limit=8`, { signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line) continue;
          try { handleEvent(JSON.parse(line)); } catch { /* 半行，等下一次 */ }
        }
      }
    } catch (e) {
      if (e.name !== 'AbortError') flash(`搜索失败：${e.message}`);
      setStreaming(false);
    }
  }, [q, handleEvent]);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { loadPlatforms(); loadStats(); }, [loadPlatforms, loadStats]);
  useEffect(() => { runSearch('分镜'); }, []); // eslint-disable-line
  useEffect(() => { if (tab === 'library') loadLibrary(); }, [tab, loadLibrary]);
  useEffect(() => { if (tab === 'github') loadGithub(); }, [tab, loadGithub]);
  useEffect(() => { if (tab === 'github') loadGithub(); }, [ghBoard]); // eslint-disable-line

  /* 分页状态写进地址栏（可分享 / 刷新不丢页）；带 ?lib=1 的链接直接进库内检索 */
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const p = new URLSearchParams(window.location.search);
    if (!p.get('lib')) return;
    setTab('library');
    if (p.get('seg') === 'repo') setLibSeg('repo');
    if (['200', '500', '1000'].includes(p.get('ps'))) setLibSize(Number(p.get('ps')));
    if (p.get('page')) setLibPage(Math.max(1, Number(p.get('page')) || 1));
    if (p.get('q')) setLibQ(p.get('q'));
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || tab !== 'library') return;
    const u = new URL(window.location.href);
    u.searchParams.set('lib', '1');
    u.searchParams.set('seg', libSeg);
    u.searchParams.set('page', String(libPage));
    u.searchParams.set('ps', String(libSize));
    if (libQSent) u.searchParams.set('q', libQSent);
    else u.searchParams.delete('q');
    window.history.replaceState(null, '', u);
  }, [tab, libSeg, libPage, libSize, libQSent]);

  useEffect(() => {
    if (tab === 'library') window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [libPage, libSeg]); // eslint-disable-line

  /* ---------------- 交互 ---------------- */

  const openRepo = async (fullName) => {
    setRepoQ('');
    setRepoCluster('');
    setRepoShowOff(false);
    setRepoView({ loading: true, repo: { full_name: fullName, url: `https://github.com/${fullName}` }, inventory: [], clusters: [], copies: [] });
    try {
      const r = await fetch(`/api/github/repo?full_name=${encodeURIComponent(fullName)}&limit=800`);
      const d = await r.json();
      if (d.ok) setRepoView(d);
      else { flash(`打不开：${d.error}`); setRepoView(null); }
    } catch { flash('打不开仓库'); setRepoView(null); }
  };

  const openDetail = async (id) => {
    const r = await fetch(`/api/skills/${id}`);
    const d = await r.json();
    if (d.ok) setDetail(d.skill);
  };
  const toggleStar = async (e, skill) => {
    e.stopPropagation();
    const r = await fetch(`/api/skills/${skill.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_starred: skill.is_starred ? 0 : 1 }),
    });
    const d = await r.json();
    if (d.ok) { flash(skill.is_starred ? '已取消收藏' : '已收藏'); loadLibrary(); loadStats(); if (detail?.id === skill.id) setDetail(d.skill); }
  };
  const doClone = async () => {
    if (!detail) return; setBusy(true);
    const r = await fetch(`/api/skills/${detail.id}/clone`, { method: 'POST' });
    const d = await r.json(); setBusy(false);
    flash(d.ok ? `已 clone 到 ${d.local_path}` : `失败：${d.error}`);
    if (d.ok) setDetail({ ...detail, local_path: d.local_path });
  };
  const doReanalyze = async () => {
    if (!detail) return; setBusy(true);
    const r = await fetch(`/api/skills/${detail.id}/reanalyze`, { method: 'POST' });
    const d = await r.json(); setBusy(false);
    if (d.ok) { flash('重新分析完成'); openDetail(detail.id); loadLibrary(); loadStats(); }
    else flash(`失败：${d.error}`);
  };

  /* ---------------- 派生数据 ---------------- */

  const skillPlatforms = useMemo(() => platforms.filter((p) => p.group === 'skills'), [platforms]);
  const githubSources = useMemo(() => platforms.filter((p) => p.group === 'github'), [platforms]);
  /* 平台卡片按可用性分三档展示（数组顺序已经是排好的，这里只是切段） */
  const skillApi = useMemo(() => skillPlatforms.filter((p) => p.tier === 'api'), [skillPlatforms]);
  const skillFlaky = useMemo(() => skillPlatforms.filter((p) => p.tier === 'flaky'), [skillPlatforms]);
  const skillLink = useMemo(() => skillPlatforms.filter((p) => p.tier !== 'api' && p.tier !== 'flaky'), [skillPlatforms]);
  const totalKept = useMemo(() => sections.reduce((n, s) => n + (s.items?.length || 0), 0), [sections]);
  /* 结果分组按健康度排：有内容的在前，整段回空 / 超时的沉到最后（用户提的「配额耗尽的排后面」） */
  const orderedSections = useMemo(() => {
    const bad = (s) => (s.unavailable || s.timeout ? 1 : 0);
    return [...sections].sort((a, b) => bad(a) - bad(b));
  }, [sections]);
  /* 库内检索：两段总数（不管当前在哪一段都要有，页头要写清楚 14069 = 11417 + 2652） */
  const libTotals = lib?.totals || { all: 0, catalog: 0, repo: 0 };
  const libRows = lib?.rows || [];
  const libPageNow = lib?.page || 1;
  const libPages = lib?.pages || 1;
  const libTotal = lib?.total || 0;
  /* 导出：跟随当前条件（含已提交的搜索词），不分页、不设上限——一颗按钮装下全部命中行。
     空筛选值不进 URL，免得导出的 query string 里挂一串 platform=&type=。 */
  const exportHref = useMemo(() => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
    if (libQSent) qs.set('q', libQSent);
    const s = qs.toString();
    return `/api/skills/export${s ? `?${s}` : ''}`;
  }, [filters, libQSent]);

  const showIdeaPlaceholder = looksIdea(q);

  /* ---------------- 渲染 ---------------- */

  const PlatformCard = ({ p }) => {
    const href = p.search ? withQ(p.search, searchedQ || q) : (p.home || '#');
    const foot = p.tier === 'api' ? 'API 直连' : p.tier === 'flaky' ? 'API 直连 · 易限流/超时' : '点击跳转搜索';
    return (
      <a className={`plat-card ${p.live ? 'live' : 'link'} ${p.tier === 'flaky' ? 'flaky' : ''}`}
        href={href} target="_blank" rel="noreferrer" title={p.note}>
        <div className="plat-top">
          <span className="plat-name">{p.name}</span>
          <span className={`dot ${p.live ? 'on' : 'off'}`} />
        </div>
        <div className="plat-meta">{p.scale} · {p.region === 'cn' ? '国内' : '海外'}{p.layer ? ` · ${p.layer}` : ''}</div>
        <div className="plat-note">{p.note}</div>
        <div className="plat-foot">
          {foot}{p.search && searchedQ ? ` · 搜「${searchedQ}」↗` : ' ↗'}
        </div>
      </a>
    );
  };

  const ResultCard = ({ it }) => {
    const zh = zhMap[it.uid];
    const plats = it.platforms || [it.platform];
    const riskBad = it.risk && /critical|high/i.test(it.risk);
    return (
      <div className="skill-card">
        <div className="row1">
          <div>
            <div className="repo">{it.name}</div>
            <div className="path">
              {it.repo || '—'}
              {it.stars ? ` · ★ ${fmtStars(it.stars)}` : ''}
              {it.installs ? ` · ⤓ ${fmtNum(it.installs)}` : ''}
              {it.installsLastDay ? ` · 今日 +${it.installsLastDay}` : ''}
            </div>
          </div>
          {it.risk && <span className={`chip ${riskBad ? 'err' : ''}`}>风险 {it.risk}</span>}
        </div>
        <div className="one-liner">{zh || txt(it.description) || '（无描述）'}</div>
        <div className="chips">
          {it.clusterLabel && it.clusterLabel !== '其他' && <span className="chip platform">{it.clusterLabel}</span>}
          {plats.slice(0, 3).map((p) => <span key={p} className="chip">{PLATFORM_LABEL[p] || p}</span>)}
          {plats.length > 3 && <span className="chip">+{plats.length - 3}</span>}
          {zh && <span className="chip tool">已译</span>}
        </div>
        {it.url && <a className="mini-link" href={it.url} target="_blank" rel="noreferrer">打开 ↗</a>}
      </div>
    );
  };

  return (
    <>
      <header className="topbar">
        <div className="shell topbar-inner">
          <div className="topbar-left">
            <div className="brand">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"
                style={{ color: 'var(--accent)' }} aria-hidden="true">
                <path d="M12 12 19.5 4.5" />
                <path d="M20.5 11.5a8.5 8.5 0 1 1-8-8" />
                <path d="M16.5 11.5a4.5 4.5 0 1 1-4-4" />
              </svg>
              <span>Skill 雷达</span>
              <span className="brand-sub">· 短剧</span>
              <i className="ver">v0.08.0</i>
            </div>
          </div>
          <div className="topbar-right">
            <nav className="tabs">
              <button className={tab === 'search' ? 'active' : ''} onClick={() => setTab('search')}>搜索</button>
              <button className={tab === 'library' ? 'active' : ''} onClick={() => setTab('library')}>库内检索</button>
              <button className={tab === 'github' ? 'active' : ''} onClick={() => setTab('github')}>GitHub 榜单</button>
              <button className={tab === 'monitor' ? 'active' : ''} onClick={() => setTab('monitor')}>监控面板</button>
            </nav>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="shell app">
      {/* ================= 搜索（v3 首屏） ================= */}
      {tab === 'search' && (
        <>
          <div className="panel hero">
            <div className="kicker">
              <span>短剧垂直</span><span className="sep">/</span>
              <span>{platforms.length} 个入口</span><span className="sep">/</span>
              <span>去重后按来源分组</span>
            </div>
            <h1 className="hero-title">Skills 聚合搜索</h1>
            <div className="hero-sub">
              一次输入，同时查 claudeskills / SkillMD / ClawHub / SkillsMP / 腾讯 SkillHub / CocoLoop / agentskill / Skillselion；
              各平台重复的只留一份。
            </div>
            <div className="search-row">
              <svg className="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
              </svg>
              <input type="text" value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') runSearch(); }}
                placeholder={showIdeaPlaceholder
                  ? '直接说你想做什么，比如「竖屏短剧的分镜，角色要前后一致」'
                  : '一个词就够：分镜 / 剧本 / 即梦 / Seedance …'} />
              <button className="btn" onClick={() => runSearch()} disabled={streaming}>
                {streaming ? '搜索中…' : '搜索'}
              </button>
            </div>

            <div className="cluster-wall">
              <span className="wall-label">或点一个意图簇：</span>
              {wall.map((c) => (
                <button key={c.key} className="cluster-chip" onClick={() => runSearch(c.queries[0] || c.label)}>
                  {c.label}
                </button>
              ))}
            </div>

            {plan && (
              <div className="signal">
                <span className={`badge ${plan.llm ? 'llm' : 'zero'}`}
                  title={plan.llm ? '本次触发了一次小模型调用做双语扩写' : '规则扩写，零 token 消耗'}>
                  {plan.llm ? 'LLM ON' : 'ZERO TOKEN'}
                </span>
                <span className="muted">检索式</span>
                {plan.queries.map((x) => <span key={x} className="q-chip">{x}</span>)}
                {doneInfo && (
                  <span className="muted stat">
                    命中 {doneInfo.raw} → 去重后 {doneInfo.kept}（吃掉 {doneInfo.deduped} 条重复）· {doneInfo.ms}ms
                    {(doneInfo.tokens?.in + doneInfo.tokens?.out) > 0
                      ? ` · token ${doneInfo.tokens.in}+${doneInfo.tokens.out}`
                      : ' · 0 token'}
                  </span>
                )}
                {plan.llmError && <span className="chip err">LLM 失败已退化：{plan.llmError}</span>}
              </div>
            )}
          </div>

          {streaming && sections.length === 0 && <div className="empty">正在并行查询各平台…</div>}

          {orderedSections.map((sec) => {
            const dead = sec.unavailable || sec.timeout;
            const plat = skillPlatforms.find((p) => p.api === sec.id);
            /* 整段回空（配额 429 / 被风控 / 超时）：折叠成一行，不让它在结果里假装成一个空板块 */
            if (dead && !sec.items?.length) {
              return (
                <div key={sec.id} className="plat-result slim">
                  <b>{sec.name}</b>
                  <span className="chip skip">{sec.timeout ? '超时未返回' : '本轮不可用'}</span>
                  {sec.error && <span className="muted">{sec.error}</span>}
                  {plat && <a className="mini-link" href={withQ(plat.search, searchedQ)} target="_blank" rel="noreferrer">去该平台搜 ↗</a>}
                </div>
              );
            }
            return (
              <section key={sec.id} className="plat-result">
                <div className="plat-result-head">
                  <b>{sec.name}</b>
                  {sec.late ? <span className="chip">迟到补位</span> : null}
                  {sec.error && <span className="chip err">部分失败：{sec.error}</span>}
                  <span className="muted">
                    {sec.kept ?? 0}/{sec.count ?? 0} 条{sec.ms ? ` · ${sec.ms}ms` : ''}
                    {sec.count > sec.kept ? ` · 其余 ${sec.count - sec.kept} 条与前面重复` : ''}
                  </span>
                  {sec.items?.length > 0 && (
                    <a className="mini-link" href={withQ(plat?.search, searchedQ)}
                      target="_blank" rel="noreferrer">去该平台搜 ↗</a>
                  )}
                </div>
                {sec.items?.length > 0 && (
                  <div className="skill-grid">
                    {sec.items.map((it) => <ResultCard key={`${sec.id}:${it.uid}`} it={it} />)}
                  </div>
                )}
              </section>
            );
          })}

          {!streaming && doneInfo && totalKept === 0 && (
            <div className="empty">
              没有命中。换个说法，或点上面的意图簇；也可以直接用下面全部平台的入口去站内搜。
            </div>
          )}

          {/* v0.06：不用点开，全部入口直接摊在页面上；按可用性分档，点哪张卡就直接去对应站点搜 */}
          <section className="panel matrix-open">
            <div className="matrix-head">
              <h2>全部 {platforms.length} 个平台入口</h2>
              <span className="muted">
                {apiCount} 个能直连 · {linkCount} 个只能跳转 · 点卡片直接打开对应站点的「{searchedQ || q}」搜索页
              </span>
            </div>

            <div className="sub-head">能直连 · 搜索会真的去查它们</div>
            <div className="plat-grid">
              {skillApi.map((p) => <PlatformCard key={p.id} p={p} />)}
            </div>

            <div className="sub-head">能连但不稳 · 易超时 / 配额耗尽（结果里排最后）</div>
            <div className="plat-grid">
              {skillFlaky.map((p) => <PlatformCard key={p.id} p={p} />)}
            </div>

            <div className="sub-head">只能跳转 · 点进去用它的站内搜（含闲鱼）</div>
            <div className="plat-grid">
              {skillLink.map((p) => <PlatformCard key={p.id} p={p} />)}
            </div>

            <div className="sub-head">GitHub 发现源</div>
            <div className="plat-grid">
              {githubSources.map((p) => <PlatformCard key={p.id} p={p} />)}
            </div>
          </section>
        </>
      )}

      {/* ================= 库内检索（v0.08：两段分区 + 服务端分页 + 全量导出） ================= */}
      {tab === 'library' && (
        <>
          <div className="panel search-panel">
            <div className="search-row">
              <svg className="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
              </svg>
              <input type="text" value={libQ}
                onChange={(e) => { setLibQ(e.target.value); setLibPage(1); }}
                onKeyDown={(e) => { if (e.key === 'Enter') loadLibrary(); }}
                placeholder="留空即列出全部已落库记录，输入词则缩小范围…" />
              <button className="btn" onClick={loadLibrary} disabled={libLoading}>{libLoading ? '检索中…' : '检索库内'}</button>
            </div>
            <div className="filters">
              <select value={filters.platform} onChange={(e) => applyFilter({ platform: e.target.value })}>
                <option value="">全部平台</option>
                {stats?.platforms?.map((p) => <option key={p.platform} value={p.platform}>{PLATFORM_LABEL[p.platform] || p.platform} ({p.n})</option>)}
              </select>
              <select value={filters.type} onChange={(e) => applyFilter({ type: e.target.value })}>
                <option value="">全部类型</option>
                {['剧本', '分镜', '视频prompt', '角色设定', '文案', '其他'].map((x) => <option key={x}>{x}</option>)}
              </select>
              <select value={filters.minQuality} onChange={(e) => applyFilter({ minQuality: e.target.value })}>
                <option value="">全部质量</option>{[5, 4, 3].map((x) => <option key={x} value={x}>≥ {x} 分</option>)}
              </select>
              <select value={filters.sort} onChange={(e) => applyFilter({ sort: e.target.value })}>
                <option value="stars">按 Stars</option><option value="quality">按质量分</option><option value="seen">按入库时间</option>
              </select>
              <label><input type="checkbox" checked={filters.starred === '1'}
                onChange={(e) => applyFilter({ starred: e.target.checked ? '1' : '' })} /> 只看收藏</label>
              {/* v0.08：筛选器只管平台快照——合集条目没有平台/类型/质量/收藏这些字段 */}
              <span className="muted" style={{ fontSize: 12 }}>平台 / 类型 / 质量 / 收藏 只作用于平台快照</span>
            </div>
          </div>

          <div className="lib-bar">
            <div className="seg">
              <button className={libSeg === 'catalog' ? 'active' : ''} onClick={() => goSeg('catalog')}>
                平台快照 · {libTotals.catalog}
              </button>
              <button className={libSeg === 'repo' ? 'active' : ''} onClick={() => goSeg('repo')}>
                合集条目 · {libTotals.repo}
              </button>
            </div>
            <div className="lib-bar-right">
              <span className="muted">每页</span>
              <select value={libSize} onChange={(e) => { setLibSize(Number(e.target.value)); setLibPage(1); }}>
                {[200, 500, 1000].map((n) => <option key={n} value={n}>{n} 条</option>)}
              </select>
              {/* 一颗按钮：跟随当前条件，一次装下全部命中行（不分页、不设上限） */}
              <a className="btn ghost" href={exportHref} download title="按当前条件导出全部命中行，不分页">
                导出 Excel（{libTotals.all} 条）
              </a>
            </div>
          </div>

          <div className="result-head">
            共 {libTotals.all} 条 · 合集条目 {libTotals.repo} · 平台快照 {libTotals.catalog}
            {libQSent ? ` · 命中「${libQSent}」` : ''} · 当前看 {libSeg === 'catalog' ? '平台快照' : '合集条目'}
          </div>

          {libLoading && !lib ? <div className="empty">加载中…</div> : libTotal === 0 ? (
            <div className="empty">
              {libQSent ? `「${libQSent}」在当前条件下没有命中，换个词或清空筛选器。` : '暂无数据，先跑 npm run aggregate 采集。'}
            </div>
          ) : (
            <>
              <div className="skill-grid">
                {libRows.map((s) => (s.kind === 'repo' ? (
                  /* 合集条目：11417 条，点开看它所在的仓库清单 */
                  <div key={`r${s.id}`} className="skill-card" onClick={() => openRepo(`${s.owner}/${s.repo}`)}
                    title="点开看这个仓库的清单">
                    <div className="row1">
                      <div>
                        <div className="repo">{s.skill_name}</div>
                        <div className="path">{s.owner}/{s.repo} · ★ {fmtStars(s.repo_stars)}</div>
                      </div>
                      <span className="chip">合集</span>
                    </div>
                    <div className="one-liner">{descOf(s, 120) || '（无描述）'}</div>
                    <div className="chips">
                      <span className="chip platform">README 清单</span>
                      {s.description_zh ? <span className="chip tool">已译</span> : null}
                    </div>
                    {s.skill_url && (
                      <a className="mini-link" href={s.skill_url} target="_blank" rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}>打开 ↗</a>
                    )}
                  </div>
                ) : (
                  <div key={`c${s.id}`} className="skill-card" onClick={() => openDetail(s.id)}>
                    <div className="row1">
                      <div><div className="repo">{s.name}</div><div className="path">★ {fmtStars(s.stars)} · {s.source_repo || '无来源'}</div></div>
                      <button className={`star-btn ${s.is_starred ? 'on' : ''}`} onClick={(e) => toggleStar(e, s)}>{s.is_starred ? '★' : '☆'}</button>
                    </div>
                    {/* v0.07：LLM 摘要 > 入库译文 > 原文截断。1184 条既没摘要也没译文的
                        卡片此前直接把英文原文怼给用户，现在译文补上了就优先用它 */}
                    <div className="one-liner">{txt(s.one_liner) || descOf(s, 100)}</div>
                    <div className="chips">
                      <span className="chip platform">{PLATFORM_LABEL[s.platform] || s.platform}</span>
                      {s.skill_quality && <span className="chip quality">质量 {s.skill_quality}</span>}
                      {s.content_type && <span className="chip">{s.content_type}</span>}
                      {s.capabilities?.slice(0, 3).map((c) => <span key={c} className="chip">{c}</span>)}
                      {s.tools_used?.slice(0, 2).map((c) => <span key={c} className="chip tool">{c}</span>)}
                    </div>
                  </div>
                )))}
              </div>
              <Pager page={libPageNow} pages={libPages} total={libTotal}
                pageSize={lib?.pageSize || libSize} onPage={goPage} />
            </>
          )}
        </>
      )}

      {/* ================= GitHub 榜单（v3：总星榜 / Skill 聚合榜 / 单 Skill 榜） ================= */}
      {tab === 'github' && (
        <>
          <div className="panel search-panel">
            <div className="filters">
              <div className="seg">
                {Object.entries(BOARD_LABEL).map(([k, v]) => (
                  <button key={k} className={ghBoard === k ? 'active' : ''} onClick={() => setGhBoard(k)}>{v}</button>
                ))}
              </div>
              <span className="muted" style={{ fontSize: 12 }}>
                {gh?.counts ? `仓库池：聚合 ${(gh.counts.awesome || 0) + (gh.counts.tracker || 0)} · 单体 ${gh.counts.single || 0} · 官方 ${gh.counts.official || 0} · 框架 ${gh.counts.framework || 0} · 非 skill ${gh.counts.other || 0}` : ''}
              </span>
            </div>
            <div className="hint">
              {ghBoard === 'stars' && '所有 skill 相关仓库按总 star 排序。高星不等于高价值，但它是「先看靠谱的」最快的入口。'}
              {ghBoard === 'aggregate' && '聚合仓库 = 清单仓库：awesome 合集 + 榜单型跟踪仓。它们的 README 本身就是一份 skill 目录，每日定时拉取（npm run watch）只对它们做。'}
              {ghBoard === 'single' && '单体技能仓 = 一个仓里的一组同域技能，直接 clone 就能用。'}
            </div>
          </div>

          {ghLoading && <div className="empty">加载中…</div>}
          {!ghLoading && gh?.rows?.length === 0 && <div className="empty">暂无数据，先跑 <code>npm run discover</code>。</div>}
          {!ghLoading && gh?.rows?.length > 0 && (
            <div className="panel">
              <div className="board">
                <div className="board-head">
                  <span>#</span><span>仓库</span><span>Stars</span><span>说明 / 收录</span>
                </div>
                {gh.rows.map((r, i) => (
                  <div className="board-row clickable" key={r.full_name} onClick={() => openRepo(r.full_name)} title="点开看它里面的清单">
                    <span className="rank">{i + 1}</span>
                    <span className="repo-cell">
                      <a href={r.url} target="_blank" rel="noreferrer">{r.full_name}</a>
                      <span className="chips">
                        <span className={`chip role-${r.role}`}>{ROLE_LABEL[r.role] || r.role}</span>
                        {r.language && <span className="chip">{r.language}</span>}
                        {r.skill_copies > 0 && <span className="chip quality">已收录 {r.skill_copies}</span>}
                        {r.inventory > 0 && <span className="chip tool">清单 {r.inventory}</span>}
                      </span>
                    </span>
                    <span className="num"><b>{fmtNum(r.stars)}</b></span>
                    <span className="desc" title={descOf(r)}>{descOf(r, 110)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* ================= 监控面板 ================= */}
      {tab === 'monitor' && stats && (
        <>
          <div className="stats-grid">
            {/* v0.08：库内条目总量放在第一位，跟库内检索页的「共 N 条」同一个口径（实际值相加，不写死） */}
            <div className="stat-card"><div className="label">库内条目总量</div><div className="value accent">{(stats.catalog.total || 0) + (stats.repoSkills || 0)}</div><div className="foot">合集 {stats.repoSkills} · 快照 {stats.catalog.total}</div></div>
            <div className="stat-card"><div className="label">平台快照</div><div className="value accent">{stats.catalog.total}</div><div className="foot">已分析 {stats.catalog.analyzed} · 待分析 {stats.catalog.pending}</div></div>
            <div className="stat-card"><div className="label">GitHub 仓库池</div><div className="value accent2">{stats.github?.repos ?? 0}</div><div className="foot">趋势命中 {stats.github?.trending ?? 0} · 快照 {stats.github?.snapshotDays ?? 0} 天</div></div>
            <div className="stat-card"><div className="label">README 监控</div><div className="value">{stats.watches.checked}/{stats.watches.total}</div><div className="foot">已检查 / 清单总数</div></div>
            <div className="stat-card"><div className="label">合集条目</div><div className="value">{stats.repoSkills}</div><div className="foot">来自 awesome 仓库 README</div></div>
          </div>
          <div className="panel">
            <h2>仓库池分组</h2>
            <div className="tag-cloud">
              {(stats.github?.groups || []).map((g) => <span key={g.group_name} className="tag">{GROUP_LABEL[g.group_name] || g.group_name} · {g.n}</span>)}
              {(stats.github?.groups || []).length === 0 && <span className="muted">暂无</span>}
            </div>
          </div>
          <div className="panel">
            <h2>平台覆盖（已落库）</h2>
            <div className="tag-cloud">
              {stats.platforms.map((p) => <span key={p.platform} className="tag">{PLATFORM_LABEL[p.platform] || p.platform} · {p.n}</span>)}
              {stats.platforms.length === 0 && <span className="muted">暂无</span>}
            </div>
          </div>
          <div className="panel">
            <h2>最近运行</h2>
            {stats.lastRuns.map((r) => (
              <div key={r.id} className="version">
                <span>{r.kind} · {r.status}</span>
                <span>扫描 {r.items_seen} · 新增 {r.items_new} · 错误 {r.errors} · {r.finished_at?.slice(0, 16)}</span>
              </div>
            ))}
            {stats.lastRuns.length === 0 && <div className="muted">暂无运行记录</div>}
          </div>
          {stats.topTags.length > 0 && <div className="panel"><h2>高频能力标签</h2><div className="tag-cloud">{stats.topTags.map((t) => <span className="tag" key={t.name}>{t.name} · {t.count}</span>)}</div></div>}
        </>
      )}

      {/* ---------- 仓库抽屉：点开看清单 ---------- */}
      {repoView && (
        <>
          <div className="drawer-mask" onClick={() => setRepoView(null)} />
          <div className="drawer">
            <button className="close" onClick={() => setRepoView(null)}>×</button>
            <h2>{repoView.repo?.full_name}</h2>
            <div className="meta">
              {repoView.repo?.role ? `${ROLE_LABEL[repoView.repo.role] || repoView.repo.role} · ` : ''}
              {repoView.repo?.stars ? `★ ${fmtNum(repoView.repo.stars)} · ` : ''}
              清单 {repoView.inventoryCount ?? 0} 条
              {(repoView.offDomainCount || 0) > 0
                ? `（短剧相关 ${(repoView.inventoryCount || 0) - repoView.offDomainCount} / 无关 ${repoView.offDomainCount}）`
                : ''}
              · 各平台收录 {repoView.copyCount ?? 0} 条
            </div>
            {(repoView.repo?.description_zh || repoView.repo?.description) && (
              <div className="hint">{descOf(repoView.repo)}</div>
            )}
            <div className="actions">
              <a className="btn ghost" href={repoView.repo?.url} target="_blank" rel="noreferrer">去 GitHub 看 ↗</a>
            </div>

            {repoView.loading ? <div className="empty">加载中…</div> : (
              (repoView.inventoryCount === 0 && repoView.copyCount === 0) ? (
                <div className="empty">
                  这个仓库目前没有任何收录内容 —— 可能是新项目，也可能只是个空壳。点上面去 GitHub 亲眼看看。
                </div>
              ) : (
                <>
                  {repoView.inventoryCount > 0 && (
                    <div className="drawer-tools">
                      <input type="text" value={repoQ} onChange={(e) => setRepoQ(e.target.value)}
                        placeholder="在清单里筛：分镜 / 配音 / seedance…" />
                      <div className="tag-cloud">
                        <span className={`tag ${repoCluster === '' ? 'active' : ''}`} onClick={() => setRepoCluster('')}>
                          {repoShowOff ? '全部' : '短剧相关'} {repoShowOff
                            ? repoView.inventoryCount
                            : (repoView.inventoryCount || 0) - (repoView.offDomainCount || 0)}
                        </span>
                        {(repoView.clusters || []).map((c) => (
                          <span key={c.key} className={`tag ${repoCluster === c.key ? 'active' : ''}`}
                            onClick={() => setRepoCluster(c.key)}>{c.label} {c.n}</span>
                        ))}
                        {(repoView.offDomainCount || 0) > 0 && (
                          <span className={`tag ${repoShowOff ? 'active' : ''}`} onClick={() => setRepoShowOff((v) => !v)}
                            title="这个仓库里跟短剧无关的条目（多为纯编码 skill）">
                            {repoShowOff ? '✓ ' : '+ '}与短剧无关 {repoView.offDomainCount}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {repoView.inventoryCount > 0 && (() => {
                    const kw = repoQ.trim().toLowerCase();
                    const list = repoView.inventory.filter((it) => {
                      if (!repoShowOff && it.offDomain) return false;
                      if (repoCluster && it.cluster !== repoCluster) return false;
                      if (!kw) return true;
                      return `${it.skill_name} ${it.description_zh || ''} ${it.description || ''}`.toLowerCase().includes(kw);
                    });
                    return (
                      <section>
                        <h3>仓库清单（{list.length}{list.length !== repoView.inventoryCount ? ` / ${repoView.inventoryCount}` : ''}）</h3>
                        <div className="inv-list">
                          {list.slice(0, 200).map((it, i) => (
                            <div className="inv-row" key={`${it.skill_url || it.skill_name}-${i}`}>
                              <a href={it.skill_url || '#'} target="_blank" rel="noreferrer">{it.skill_name}</a>
                              <span>{descOf(it, 110).replace(/^[\s:：\-—|]+/, '')}</span>
                              <span className="chip">{it.offDomain ? '非短剧' : it.clusterLabel}</span>
                            </div>
                          ))}
                        </div>
                        {list.length > 200 && <div className="muted" style={{ marginTop: 10 }}>只显示前 200 条，用上面的输入框或簇标签收窄。</div>}
                        {list.length === 0 && <div className="muted">没有匹配的条目。</div>}
                      </section>
                    );
                  })()}

                  {repoView.copyCount > 0 && (
                    <section>
                      <h3>各平台收录（{repoView.copyCount}）</h3>
                      <div className="repo-list">
                        {repoView.copies.slice(0, 60).map((c, i) => (
                          <div className="version" key={`${c.platform}-${i}`}>
                            <a href={c.source_url || '#'} target="_blank" rel="noreferrer">{c.name}</a>
                            <span>{PLATFORM_LABEL[c.platform] || c.platform} · ✓ {fmtNum(c.stars)} ★</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )
            )}
          </div>
        </>
      )}

      {detail && (
        <>
          <div className="drawer-mask" onClick={() => setDetail(null)} />
          <div className="drawer">
            <button className="close" onClick={() => setDetail(null)}>×</button>
            <h2>{detail.name}</h2>
            <div className="meta">{detail.source_repo || '无来源'} · ★ {fmtStars(detail.stars)} · {PLATFORM_LABEL[detail.platform] || detail.platform}</div>
            <div className="actions">
              <button className="btn ghost" onClick={() => toggleStar({ stopPropagation() {} }, detail)}>{detail.is_starred ? '★ 已收藏' : '☆ 收藏'}</button>
              <button className="btn" onClick={doClone} disabled={busy}>{detail.local_path ? '已 clone' : 'clone 来源仓库'}</button>
              <button className="btn ghost" onClick={doReanalyze} disabled={busy}>重新分析</button>
              {detail.source_url && <a className="btn ghost" href={detail.source_url} target="_blank" rel="noreferrer">打开来源</a>}
            </div>
            {detail.local_path && <div className="meta">本地：{detail.local_path}</div>}
            <section><h3>LLM 摘要</h3>
              <div className="one-liner">{txt(detail.one_liner) || '未分析'}</div>
              <div className="chips" style={{ marginTop: 8 }}>
                {detail.skill_quality && <span className="chip quality">质量 {detail.skill_quality}/5</span>}
                {detail.content_type && <span className="chip">{detail.content_type}</span>}
                {detail.capabilities?.map((c) => <span key={c} className="chip">{c}</span>)}
                {detail.tools_used?.map((c) => <span key={c} className="chip tool">{c}</span>)}
              </div>
            </section>
            <section><h3>原始描述</h3><pre>{txt(detail.description) || '（无）'}</pre></section>
            <section><h3>来源</h3><div className="meta">查询词：{detail.query || '—'} · 首次入库 {detail.first_seen_at?.slice(0, 10)}</div></section>
          </div>
        </>
      )}
      {toast && <div className="toast">{toast}</div>}
      </main>
    </>
  );
}
