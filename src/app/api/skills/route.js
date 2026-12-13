import { NextResponse } from 'next/server';
import { searchLibrary } from '@/lib/queries.mjs';

export const dynamic = 'force-dynamic';

/**
 * 库内检索（v0.08 分页版）
 * 查询参数：q / platform / type / minQuality / starred / sort / segment(catalog|repo) / page / pageSize
 * 返回：{ segment, page, pageSize, total, pages, totals:{all,catalog,repo}, rows }
 */
export async function GET(request) {
  const url = new URL(request.url);
  const filters = Object.fromEntries(url.searchParams.entries());
  try {
    const data = await searchLibrary(filters);
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
