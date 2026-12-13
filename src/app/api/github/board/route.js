import { NextResponse } from 'next/server';
import { getGithubBoard } from '@/lib/queries.mjs';

export const dynamic = 'force-dynamic';

/** GitHub 榜单：stars（总星）/ aggregate（Skill 聚合榜）/ single（单 Skill 榜） */
export async function GET(request) {
  const url = new URL(request.url);
  const board = url.searchParams.get('board') || 'stars';
  const role = url.searchParams.get('role') || '';
  const limit = Number(url.searchParams.get('limit') || 120);
  try {
    const data = await getGithubBoard({ board, role, limit });
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
