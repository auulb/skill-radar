import { NextResponse } from 'next/server';
import { searchAll } from '@/lib/queries.mjs';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const filters = Object.fromEntries(url.searchParams.entries());
  try {
    const data = await searchAll(filters);
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
