import { NextResponse } from 'next/server';
import { aggregateSearch } from '@/lib/connectors/index.mjs';

export const dynamic = 'force-dynamic';

/** 实时跨聚合平台搜索（不落库，用于即时查询新词） */
export async function GET(request) {
  const url = new URL(request.url);
  const q = url.searchParams.get('q') || '';
  const limit = Number(url.searchParams.get('limit') || 12);
  if (!q) return NextResponse.json({ ok: false, error: '缺少 q' }, { status: 400 });
  try {
    const { results, errors } = await aggregateSearch(q, Math.min(limit, 30));
    return NextResponse.json({ ok: true, count: results.length, results, errors });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
