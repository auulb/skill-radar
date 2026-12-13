import { NextResponse } from 'next/server';
import { getGithubBoard } from '@/lib/queries.mjs';

export const dynamic = 'force-dynamic';

/** GitHub 榜单：today（趋势）/ stars（总星）/ growth（增长） */
export async function GET(request) {
  const url = new URL(request.url);
  const board = url.searchParams.get('board') || 'today';
  const period = url.searchParams.get('period') || 'week';
  const group = url.searchParams.get('group') || '';
  const limit = Number(url.searchParams.get('limit') || 60);
  try {
    const data = await getGithubBoard({ board, period, group, limit });
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
