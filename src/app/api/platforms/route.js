import { NextResponse } from 'next/server';
import { PLATFORMS } from '@/lib/platforms.mjs';
import { warmupConnectors } from '@/lib/connectors/index.mjs';

export const dynamic = 'force-dynamic';

/** 平台矩阵：给前端渲染「所有平台」卡片 + 跳转搜索链接 */
export async function GET() {
  // 这个接口在页面挂载时就调，顺手把慢源的 DNS/TLS 焐热，等用户真去搜时 agentskill 才不至于超时
  warmupConnectors();
  const platforms = PLATFORMS.map((p) => ({
    id: p.id,
    name: p.name,
    home: p.home,
    search: p.search,
    api: p.api,
    tier: p.tier,
    layer: p.layer || null,
    scale: p.scale,
    region: p.region,
    group: p.group,
    note: p.note,
    // live = 本次搜索真的会去调它（tier=api 稳定直连；flaky 能连但可能超时 / 429）
    live: !!p.api,
  }));
  return NextResponse.json({
    ok: true,
    total: platforms.length,
    apiCount: platforms.filter((p) => p.group === 'skills' && p.live).length,
    linkCount: platforms.filter((p) => p.group === 'skills' && p.tier === 'link').length,
    platforms,
  });
}