import { NextResponse } from 'next/server';
import { PLATFORMS } from '@/lib/platforms.mjs';

export const dynamic = 'force-dynamic';

/** 平台矩阵：给前端渲染「所有平台」卡片 + 跳转搜索链接 */
export async function GET() {
  const hasOidc = !!process.env.VERCEL_OIDC_TOKEN;
  // skills.sh 的 OIDC 只有部署在 Vercel 上的运行时才有效，本地一律当不可用
  const onVercel = process.env.VERCEL === '1';
  const platforms = PLATFORMS.map((p) => ({
    id: p.id,
    name: p.name,
    home: p.home,
    search: p.search,
    api: p.api,
    scale: p.scale,
    region: p.region,
    group: p.group,
    note: p.note,
    status: p.status,
    // skills.sh 只有带 Vercel OIDC 的运行环境才能直连
    live: p.api === 'skillssh' ? hasOidc && onVercel : !!p.api,
  }));
  return NextResponse.json({
    ok: true,
    total: platforms.length,
    apiCount: platforms.filter((p) => p.group === 'skills' && p.live).length,
    platforms,
  });
}
