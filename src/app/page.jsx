'use client';
import { useEffect, useState, useCallback } from 'react';

const PLATFORM_LABEL = { claudeskills: 'claudeskills.info', skillsmp: 'SkillsMP' };

export default function Home() {
  const [tab, setTab] = useState('library'); // library | realtime | monitor
  const [q, setQ] = useState('短剧');
  const [filters, setFilters] = useState({ platform: '', tag: '', type: '', minQuality: '', starred: '', sort: 'stars' });
  const [data, setData] = useState({ catalog: [], repoSkills: [], total: 0 });
  const [realtime, setRealtime] = useState([]);
  const [stats, setStats] = useState(null);
  const [detail, setDetail] = useState(null);
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(''), 2800); };

  const loadStats = useCallback(async () => {
    try { const r = await fetch('/api/stats'); const d = await r.json(); if (d.ok) setStats(d); } catch {}
  }, []);

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams({ ...filters, ...(q ? { q } : {}) });
    try {
      const r = await fetch(`/api/skills?${qs}`);
      const d = await r.json();
      setData({ catalog: d.catalog || [], repoSkills: d.repoSkills || [], total: d.total || 0 });
    } catch { flash('加载失败'); }
    setLoading(false);
  }, [filters, q]);

  const loadRealtime = async () => {
    if (!q.trim()) return;
    setLoading(true);
    try {
      const r = await fetch(`/api/search/realtime?q=${encodeURIComponent(q)}&limit=20`);
      const d = await r.json();
      setRealtime(d.results || []);
      if (d.errors?.length) flash(`部分平台失败：${d.errors[0]}`);
    } catch { flash('实时搜索失败'); }
    setLoading(false);
  };

  useEffect(() => { loadStats(); }, [loadStats]);
  useEffect(() => { if (tab === 'library') loadLibrary(); }, [tab, loadLibrary]);
  useEffect(() => { if (tab === 'realtime') loadRealtime(); }, [tab]); // eslint-disable-line

  const updateFilter = (k, v) => setFilters((f) => ({ ...f, [k]: v }));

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

  const fmtStars = (n) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0);

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>短剧 Skill <span>雷达</span><i className="ver">v0.01</i></h1>
          <div className="subtitle">聚合搜索 · 不爬全量 · 大平台走 API · GitHub 高星合集做监控</div>
        </div>
        <nav className="tabs">
          <button className={tab === 'library' ? 'active' : ''} onClick={() => setTab('library')}>库内检索</button>
          <button className={tab === 'realtime' ? 'active' : ''} onClick={() => setTab('realtime')}>实时聚合</button>
          <button className={tab === 'monitor' ? 'active' : ''} onClick={() => setTab('monitor')}>监控面板</button>
        </nav>
      </header>

      {(tab === 'library' || tab === 'realtime') && (
        <div className="panel search-panel">
          <div className="search-row">
            <input type="text" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { tab === 'library' ? loadLibrary() : loadRealtime(); } }}
              placeholder="搜索剧本 / 短剧 / 即梦 / Seedance / 分镜…" />
            <button className="btn" onClick={tab === 'library' ? loadLibrary : loadRealtime} disabled={loading}>
              {loading ? '搜索中…' : tab === 'library' ? '检索库内' : '跨平台搜索'}
            </button>
          </div>
          {tab === 'library' && (
            <div className="filters">
              <select value={filters.platform} onChange={(e) => updateFilter('platform', e.target.value)}>
                <option value="">全部平台</option>
                {stats?.platforms?.map((p) => <option key={p.platform} value={p.platform}>{PLATFORM_LABEL[p.platform] || p.platform} ({p.n})</option>)}
              </select>
              <select value={filters.type} onChange={(e) => updateFilter('type', e.target.value)}>
                <option value="">全部类型</option>
                {['剧本', '分镜', '视频prompt', '角色设定', '文案', '其他'].map((x) => <option key={x}>{x}</option>)}
              </select>
              <select value={filters.minQuality} onChange={(e) => updateFilter('minQuality', e.target.value)}>
                <option value="">全部质量</option>{[5, 4, 3].map((x) => <option key={x} value={x}>≥ {x} 分</option>)}
              </select>
              <select value={filters.sort} onChange={(e) => updateFilter('sort', e.target.value)}>
                <option value="stars">按 Stars</option><option value="quality">按质量分</option><option value="seen">按入库时间</option>
              </select>
              <label><input type="checkbox" checked={filters.starred === '1'} onChange={(e) => updateFilter('starred', e.target.checked ? '1' : '')} /> 只看收藏</label>
            </div>
          )}
          {tab === 'realtime' && <div className="hint">实时调用各平台搜索 API，不落库。要把结果存入库用于监控，先跑 <code>npm run aggregate</code>。</div>}
        </div>
      )}

      {tab === 'library' && (
        <>
          <div className="result-head">共 {data.total} 条 · 聚合结果 {data.catalog.length} · GitHub 合集条目 {data.repoSkills.length}</div>
          {loading ? <div className="empty">加载中…</div> : data.catalog.length === 0 && data.repoSkills.length === 0 ? (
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
                  <h2>GitHub awesome 合集监控命中（{data.repoSkills.length}）</h2>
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

      {tab === 'realtime' && (
        <>
          <div className="result-head">实时返回 {realtime.length} 条（已按领域相关性过滤）</div>
          <div className="skill-grid">
            {realtime.map((s, i) => (
              <div key={`r${i}`} className="skill-card">
                <div className="row1"><div><div className="repo">{s.name}</div><div className="path">★ {fmtStars(s.stars)} · {s.source_repo || '无来源'}</div></div></div>
                <div className="one-liner">{(s.description || '').slice(0, 110)}</div>
                <div className="chips"><span className="chip platform">{PLATFORM_LABEL[s.platform] || s.platform}</span></div>
                {s.source_url && <a className="mini-link" href={s.source_url} target="_blank" rel="noreferrer">打开来源 ↗</a>}
              </div>
            ))}
          </div>
        </>
      )}

      {tab === 'monitor' && stats && (
        <>
          <div className="stats-grid">
            <div className="stat-card"><div className="label">聚合快照</div><div className="value accent">{stats.catalog.total}</div><div className="foot">已分析 {stats.catalog.analyzed} · 待分析 {stats.catalog.pending}</div></div>
            <div className="stat-card"><div className="label">GitHub 合集条目</div><div className="value accent2">{stats.repoSkills}</div><div className="foot">来自 awesome 仓库 README</div></div>
            <div className="stat-card"><div className="label">监控仓库</div><div className="value">{stats.watches.checked}/{stats.watches.total}</div><div className="foot">已检查 / 清单总数</div></div>
            <div className="stat-card"><div className="label">已收藏</div><div className="value">{stats.catalog.starred}</div><div className="foot">标记后才 clone</div></div>
          </div>
          <div className="panel">
            <h2>平台覆盖</h2>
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
                <span>原始/相关 {r.items_seen} · 新增 {r.items_new} · 错误 {r.errors} · {r.finished_at?.slice(0, 16)}</span>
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
