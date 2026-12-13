import { NextResponse } from 'next/server';
import { getRepoDetail } from '@/lib/queries.mjs';

export const dynamic = 'force-dynamic';

/** 仓库详情：点聚合仓/技能仓展开它里面的清单（repo_skills + catalog 反查） */
export async function GET(request) {
  const url = new URL(request.url);
  const full = (url.searchParams.get('full_name') || '').trim();
  const limit = Number(url.searchParams.get('limit') || 400);
  if (!full) return NextResponse.json({ ok: false, error: '缺少 full_name' }, { status: 400 });
  try {
    const data = await getRepoDetail(full, { limit });
    if (!data) return NextResponse.json({ ok: false, error: 'full_name 格式不对' }, { status: 400 });
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
