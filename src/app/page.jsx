'use client';
import { useEffect, useState, useCallback, useMemo } from 'react';

const PLATFORM_LABEL = {
  claudeskills: 'claudeskills.info',
  agentskill: 'agentskill.sh',
  skillmd: 'SkillMD',
  clawhub: 'ClawHub',
  skillhub: '腾讯 SkillHub',
  cocoloop: 'CocoLoop',
  skillsmp: 'SkillsMP',
  skillssh: 'skills.sh',
};

const GROUP_LABEL = {
  official: '官方',
  framework: '技能框架',
  awesome: 'awesome 合集',
  zh: '中文生态',
  vertical: '短剧/视频',
  discovered: '自动发现',
  other: '非 skill 仓库',
};

const BOARD_LABEL = { today: '今日趋势', stars: '总星榜', growth: '增长榜' };
const PERIOD_LABEL = { day: '日', week: '周', month: '月' };

const fmtStars = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0));
const fmtNum = (n) => (n >= 10000 ? `${(n / 10000).toFixed(1)}万` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n ?? 0));
const withQ = (tpl, q) => (tpl || '#').replace('{q}', encodeURIComponent((q || '').trim()));

export default function Home() {
  const [tab, setTab] = useState('search'); // search | library | github | monitor
  const [q, setQ] = useState('短剧');

  /* ---- 平台矩阵 ---- */
  const [platforms, setPlatforms] = useState([]);
  const [apiCount, setApiCount] = useState(0);
  const [picked, setPicked] = useState([]); // 选中的 API 平台 id；空 = 全部

  /* ---- 跨平台搜索结果 ---- */
  const [rt, setRt] = useState(null); // { results, platforms, errors, raw, ms }
  const [relevant, setRelevant] = useState(false);
  const [searching, setSearching] = useState(false);

  /* ---- 库内检索 ---- */
  const [filters, setFilters] = useState({ platform: '', type: '', minQuality: '', starred: '', sort: 'stars' });
  const [data, setData] = useState({ catalog: [], repoSkills: [], total: 0 });
  const [libQ, setLibQ] = useState('短剧');
  const [libLoading, setLibLoading] = useState(false);

  /* ---- GitHub 榜单 ---- */
  const [ghBoard, setGhBoard] = useState('today');
  const [ghPeriod, setGhPeriod] = useState('week');
  const [ghGroup, setGhGroup] = useState('');
  const [gh, setGh] = useState(null);
  const [ghLoading, setGhLoading] = useState(false);

  const [stats, setStats] = useState(null);
  const [detail, setDetail] = useState(null);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(''), 2800); };

  /* ---------------- 数据加载 ---------------- */

  const loadPlatforms = useCallback(async () => {
    try {
      const r = await fetch('/api/platforms');
      const d = await r.json();
      if (d.ok) { setPlatforms(d.platforms || []); setApiCount(d.apiCount || 0); }
    } catch { /* 忽略 */ }
  }, []);

  const loadStats = useCallback(async () => {
    try { const r = await fetch('/api/stats'); const d = await r.json(); if (d.ok) setStats(d); } catch {}
  }, []);

  const runSearch = useCallback(async (keyword = q) => {
    if (!keyword.trim()) return;
    setSearching(true);
    try {
      const qs = new URLSearchParams({ q: keyword, limit: '12', relevant: relevant ? '1' : '0' });
      if (picked.length) qs.set('platforms', picked.join(','));
      const r = await fetch(`/api/search/realtime?${qs}`);
      const d = await r.json();
      if (d.ok) setRt(d); else flash(`搜索失败：${d.error}`);
    } catch { flash('搜索失败'); }
    setSearching(false);
  }, [q, relevant, picked]);

  const loadLibrary = useCallback(async () => {
    setLibLoading(true);
    const qs = new URLSearchParams({ ...filters, ...(libQ ? { q: libQ } : {}) });
    try {
      const r = await fetch(`/api/skills?${qs}`);
      const d = await r.json();
      setData({ catalog: d.catalog || [], repoSkills: d.repoSkills || [], total: d.total || 0 });
    } catch { flash('加载失败'); }
    setLibLoading(false);
  }, [filters, libQ]);

  const loadGithub = useCallback(async () => {
    setGhLoading(true);
    try {
      const qs = new URLSearchParams({ board: ghBoard, period: ghPeriod, group: ghGroup });
      const r = await fetch(`/api/github/board?${qs}`);
      const d = await r.json();
      if (d.ok) setGh(d); else flash(`加载榜单失败：${d.error}`);
    } catch { flash('加载榜单失败'); }
    setGhLoading(false);
  }, [ghBoard, ghPeriod, ghGroup]);

  useEffect(() => { loadPlatforms(); loadStats(); }, [loadPlatforms, loadStats]);
  useEffect(() => { if (tab === 'search' && !rt) runSearch(q); }, [tab, rt, runSearch]); // eslint-disable-line
  useEffect(() => { if (tab === 'library') loadLibrary(); }, [tab, loadLibrary]);
  useEffect(() => { if (tab === 'github') loadGithub(); }, [tab, loadGithub]);

  useEffect(() => { if (tab === 'github') loadGithub(); }, [ghBoard, ghPeriod, ghGroup]); // eslint-disable-line

  /* ---------------- 交互 ---------------- */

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

  const togglePick = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  /* ---------------- 派生数据 ---------------- */

  const skillPlatforms = useMemo(() => platforms.filter((p) => p.group === 'skills'), [platforms]);
  const githubSources = useMemo(() => platforms.filter((p) => p.group === 'github'), [platforms]);

  const grouped = useMemo(() => {
    if (!rt?.results) return [];
    const map = new Map();
    for (const it of rt.results) {
      if (!map.has(it.platform)) map.set(it.platform, []);
      map.get(it.platform).push(it);
    }
    const order = (rt.platforms || []).map((p) => p.id);
    return [...map.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  }, [rt]);

  const statusOf = (pid) => (rt?.platforms || []).find((p) => p.id === pid) || null;

  /* ---------------- 渲染 ---------------- */

  const PlatformCard = ({ p }) => (
    <a className={`plat-card ${p.live ? 'live' : 'link'}`} href={withQ(p.search, q)} target="_blank" rel="noreferrer"
      title={p.api && !p.live ? `${p.note}（当前环境不可直连）` : p.note}>
      <div className="plat-top">
        <span className="plat-name">{p.name}</span>
        <span className={`dot ${p.live ? 'on' : 'off'}`} />
      </div>
      <div className="plat-meta">{p.scale} · {p.region === 'cn' ? '国内' : '海外'}</div>
      <div className="plat-note">{p.note}</div>
      <div className="plat-foot">{p.live ? 'API 直连' : '点击跳转搜索'} {q ? `· 搜「${q}」↗` : '↗'}</div>
    </a>
  );

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>短剧 Skill <span>雷达</span><i className="ver">v0.02</i></h1>
          <div className="subtitle">{platforms.length} 个平台入口 · {apiCount} 个 API 直连 · GitHub 仓库池 {stats?.github?.repos ?? '—'} 个</div>
        </div>
        <nav className="tabs">
          <button className={tab === 'search' ? 'active' : ''} onClick={() => setTab('search')}>跨平台搜索</button>
          <button className={tab === 'library' ? 'active' : ''} onClick={() => setTab('library')}>库内检索</button>
          <button className={tab === 'github' ? 'active' : ''} onClick={() => setTab('github')}>GitHub 榜单</button>
          <button className={tab === 'monitor' ? 'active' : ''} onClick={() => setTab('monitor')}>监控面板</button>
        </nav>
      </header>

      {/* ================= 跨平台搜索 ================= */}
      {tab === 'search' && (
        <>
          <div className="panel search-panel">
            <div className="search-row">
              <input type="text" value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') runSearch(); }}
                placeholder="一个词搜遍所有平台：短剧 / 剧本 / 分镜 / 即梦 / Seedance…" />
              <button className="btn" onClick={() => runSearch()} disabled={searching}>
                {searching ? '搜索中…' : '全部平台一起搜'}
              </button>
            </div>
            <div className="hint">
              已接入 API 的平台会直接返回结果；其余平台点卡片即带着关键词跳到它自己的搜索页。
              {rt && <span> · 本轮 {rt.raw} 条原始命中，耗时 {rt.ms}ms</span>}
            </div>
            <div className="filters" style={{ marginTop: 10 }}>
              <label><input type="checkbox" checked={relevant} onChange={(e) => setRelevant(e.target.checked)} /> 只看短剧领域相关</label>
              <span className="muted" style={{ fontSize: 12 }}>API 直连：</span>
              {skillPlatforms.filter((p) => p.live).map((p) => (
                <label key={p.id} className="chip-check">
                  <input type="checkbox" checked={picked.includes(p.api)} onChange={() => togglePick(p.api)} />
                  {p.name}
                </label>
              ))}
              {picked.length > 0 && <button className="mini-btn" onClick={() => setPicked([])}>清空选择</button>}
            </div>
          </div>

          {/* 平台矩阵 */}
          <div className="panel">
            <div className="panel-head">
              <h2>全部平台（{platforms.length}）</h2>
              <span className="muted">点卡片 = 到该平台搜索「{q || '…'}」</span>
            </div>
            <div className="plat-grid">
              {skillPlatforms.map((p) => <PlatformCard key={p.id} p={p} />)}
            </div>
            <div className="sub-head">GitHub 发现源</div>
            <div className="plat-grid">
              {githubSources.map((p) => <PlatformCard key={p.id} p={p} />)}
            </div>
          </div>

          {/* 结果 */}
          <div className="panel">
            <div className="panel-head">
              <h2>搜索结果</h2>
              {(rt?.platforms || []).length > 0 && (
                <div className="plat-stats">
                  {rt.platforms.map((s) => (
                    <span key={s.id} className={`chip ${s.skipped ? 'skip' : s.ok ? 'ok' : 'err'}`} title={s.error || ''}>
                      {PLATFORM_LABEL[s.id] || s.id} {s.skipped ? '未启用' : s.ok ? `${s.count} 条` : `失败：${s.error}`}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {searching && <div className="empty">正在并行查询各平台…</div>}
            {!searching && rt && rt.results.length === 0 && (
              <div className="empty">没有命中。试试别的关键词，或直接点上面的平台卡片去它们站内搜。</div>
            )}
            {!searching && grouped.map(([pid, items]) => (
              <section key={pid} className="plat-result">
                <div className="plat-result-head">
                  <b>{PLATFORM_LABEL[pid] || pid}</b>
                  <span className="muted">{statusOf(pid)?.count ?? items.length} 条 · {statusOf(pid)?.ms ?? 0}ms</span>
                  <a className="mini-link" href={withQ(skillPlatforms.find((p) => p.api === pid)?.search, q)} target="_blank" rel="noreferrer">去该平台搜 ↗</a>
                </div>
                <div className="skill-grid">
                  {items.map((s, i) => (
                    <div key={`${pid}${i}`} className="skill-card">
                      <div className="row1">
                        <div>
                          <div className="repo">{s.name}</div>
                          <div className="path">
                            {s.stars ? `★ ${fmtStars(s.stars)}` : '—'}
                            {s.extra?.downloads ? ` · ⤓ ${fmtNum(s.extra.downloads)}` : ''}
                            {s.extra?.installs ? ` · 装 ${fmtNum(s.extra.installs)}` : ''}
                            {s.source_repo ? ` · ${s.source_repo}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="one-liner">{(s.description || '').slice(0, 130)}</div>
                      <div className="chips">
                        {s.category && <span className="chip">{s.category}</span>}
                        {s.extra?.security && <span className="chip quality">安全 {s.extra.security}</span>}
                        {s.extra?.verdict && <span className="chip quality">扫描 {s.extra.verdict}</span>}
                        {s.extra?.quality ? <span className="chip quality">质量 {s.extra.quality}</span> : null}
                        {s.extra?.official && <span className="chip tool">官方</span>}
                      </div>
                      {s.source_url && <a className="mini-link" href={s.source_url} target="_blank" rel="noreferrer">打开 ↗</a>}
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      )}

      {/* ================= 库内检索 ================= */}
      {tab === 'library' && (
        <>
          <div className="panel search-panel">
            <div className="search-row">
              <input type="text" value={libQ} onChange={(e) => setLibQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') loadLibrary(); }}
                placeholder="在已落库的快照里检索…" />
              <button className="btn" onClick={loadLibrary} disabled={libLoading}>{libLoading ? '检索中…' : '检索库内'}</button>
            </div>
            <div className="filters">
              <select value={filters.platform} onChange={(e) => setFilters((f) => ({ ...f, platform: e.target.value }))}>
                <option value="">全部平台</option>
                {stats?.platforms?.map((p) => <option key={p.platform} value={p.platform}>{PLATFORM_LABEL[p.platform] || p.platform} ({p.n})</option>)}
              </select>
              <select value={filters.type} onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value }))}>
                <option value="">全部类型</option>
                {['剧本', '分镜', '视频prompt', '角色设定', '文案', '其他'].map((x) => <option key={x}>{x}</option>)}
              </select>
              <select value={filters.minQuality} onChange={(e) => setFilters((f) => ({ ...f, minQuality: e.target.value }))}>
                <option value="">全部质量</option>{[5, 4, 3].map((x) => <option key={x} value={x}>≥ {x} 分</option>)}
              </select>
              <select value={filters.sort} onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value }))}>
                <option value="stars">按 Stars</option><option value="quality">按质量分</option><option value="seen">按入库时间</option>
              </select>
              <label><input type="checkbox" checked={filters.starred === '1'} onChange={(e) => setFilters((f) => ({ ...f, starred: e.target.checked ? '1' : '' }))} /> 只看收藏</label>
            </div>
          </div>
          <div className="result-head">共 {data.total} 条 · 平台快照 {data.catalog.length} · GitHub 合集条目 {data.repoSkills.length}</div>
          {libLoading ? <div className="empty">加载中…</div> : data.catalog.length === 0 && data.repoSkills.length === 0 ? (
            <div className="empty">暂无数据。先跑 <code>npm run aggregate</code> 采集。</div>
          ) : (
            <>
              <div className="skill-grid">
                {data.catalog.map((s) => (
                  <div key={`c${s.id}`} className="skill-card" onClick={() => openDetail(s.id)}>
                    <div className="row1">
                      <div><div className="repo">{s.name}</div><div className="path">★ {fmtStars(s.stars)} · {s.source_repo || '无来源'}</div></div>
                      <button className={`star-btn ${s.is_starred ? 'on' : ''}`} onClick={(e) => toggleStar(e, s)}>{s.is_starred ? '★' : '☆'}</button>
                    </div>
                    <div className="one-liner">{s.one_liner || (s.description || '').slice(0, 100)}</div>
                    <div className="chips">
                      <span className="chip platform">{PLATFORM_LABEL[s.platform] || s.platform}</span>
                      {s.skill_quality && <span className="chip quality">质量 {s.skill_quality}</span>}
                      {s.content_type && <span className="chip">{s.content_type}</span>}
                      {s.capabilities?.slice(0, 3).map((c) => <span key={c} className="chip">{c}</span>)}
                      {s.tools_used?.slice(0, 2).map((c) => <span key={c} className="chip tool">{c}</span>)}
                    </div>
                  </div>
                ))}
              </div>
              {data.repoSkills.length > 0 && (
                <div className="panel" style={{ marginTop: 20 }}>
                  <h2>GitHub 合集监控命中（{data.repoSkills.length}）</h2>
                  <div className="repo-list">
                    {data.repoSkills.slice(0, 50).map((s) => (
                      <div key={s.id} className="version">
                        <a href={s.skill_url} target="_blank" rel="noreferrer">{s.owner}/{s.repo} · {s.skill_name}</a>
                        <span>{(s.description || '').slice(0, 60)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* ================= GitHub 榜单 ================= */}
      {tab === 'github' && (
        <>
          <div className="panel search-panel">
            <div className="filters">
              <div className="seg">
                {Object.entries(BOARD_LABEL).map(([k, v]) => (
                  <button key={k} className={ghBoard === k ? 'active' : ''} onClick={() => setGhBoard(k)}>{v}</button>
                ))}
              </div>
              {ghBoard === 'growth' && (
                <div className="seg">
                  {Object.entries(PERIOD_LABEL).map(([k, v]) => (
                    <button key={k} className={ghPeriod === k ? 'active' : ''} onClick={() => setGhPeriod(k)}>{v}榜</button>
                  ))}
                </div>
              )}
              <select value={ghGroup} onChange={(e) => setGhGroup(e.target.value)}>
                <option value="">全部分组</option>
                {Object.entries(GROUP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <span className="muted" style={{ fontSize: 12 }}>
                {ghBoard === 'today' && gh?.day ? `趋势日：${gh.day}` : ''}
                {ghBoard === 'growth' && gh?.snapshots ? `快照 ${gh.snapshots.n || 0} 天 · 基准 ${gh.rows?.[0]?.base_day || '—'}` : ''}
              </span>
            </div>
            <div className="hint">
              {ghBoard === 'today' && '来自 github.com/trending 与 githot.dev 归档的当日趋势，按今日新增 star 排序。'}
              {ghBoard === 'stars' && '仓库池里按总 star 排序 —— 高星不等于高价值，配合增长榜看新项目。'}
              {ghBoard === 'growth' && '用每日 star 快照做差分（与「GitHub 增长趋势报告」同一算法），需要至少两天的快照才会出现增长。'}
            </div>
          </div>

          {ghLoading && <div className="empty">加载中…</div>}
          {!ghLoading && gh?.needMoreSnapshots && (
            <div className="empty">
              增长榜还需要至少两天的 star 快照（当前 {gh.snapshots?.n || 0} 天）。
              每天跑一次 <code>npm run discover</code> 即可累积；今天先看「今日趋势」或「总星榜」。
            </div>
          )}
          {!ghLoading && !gh?.needMoreSnapshots && gh?.rows?.length === 0 && <div className="empty">暂无数据，先跑 <code>npm run discover</code>。</div>}
          {!ghLoading && gh?.rows?.length > 0 && (
            <div className="panel">
              <div className="board">
                <div className="board-head">
                  <span>#</span><span>仓库</span>
                  <span>{ghBoard === 'growth' ? '增长' : ghBoard === 'today' ? '今日 +' : '总 Stars'}</span>
                  <span>说明</span>
                </div>
                {gh.rows.map((r, i) => (
                  <div className="board-row" key={r.full_name}>
                    <span className="rank">{i + 1}</span>
                    <span className="repo-cell">
                      <a href={r.url} target="_blank" rel="noreferrer">{r.full_name}</a>
                      <span className="chips">
                        {r.group_name && <span className={`chip g-${r.group_name}`}>{GROUP_LABEL[r.group_name] || r.group_name}</span>}
                        {r.language && <span className="chip">{r.language}</span>}
                        {r.source === 'githot' && <span className="chip">githot</span>}
                      </span>
                    </span>
                    <span className="num">
                      {ghBoard === 'growth'
                        ? <b className={r.growth > 0 ? 'up' : 'flat'}>+{r.growth}</b>
                        : <b>+{fmtNum(ghBoard === 'today' ? (r.stars_today || r.stars) : r.stars)}</b>}
                      {ghBoard === 'growth' && <span className="muted"> / {fmtStars(r.stars)}</span>}
                    </span>
                    <span className="desc">{(r.description || '').slice(0, 110)}</span>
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
              <div className="one-liner">{detail.one_liner || '未分析'}</div>
              <div className="chips" style={{ marginTop: 8 }}>
                {detail.skill_quality && <span className="chip quality">质量 {detail.skill_quality}/5</span>}
                {detail.content_type && <span className="chip">{detail.content_type}</span>}
                {detail.capabilities?.map((c) => <span key={c} className="chip">{c}</span>)}
                {detail.tools_used?.map((c) => <span key={c} className="chip tool">{c}</span>)}
              </div>
            </section>
            <section><h3>原始描述</h3><pre>{detail.description || '（无）'}</pre></section>
            <section><h3>来源</h3><div className="meta">查询词：{detail.query || '—'} · 首次入库 {detail.first_seen_at?.slice(0, 10)}</div></section>
          </div>
        </>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
