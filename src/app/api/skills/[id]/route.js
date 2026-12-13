import { NextResponse } from 'next/server';
import { getCatalogItem, setStarred } from '@/lib/queries.mjs';

export const dynamic = 'force-dynamic';

export async function GET(_req, { params }) {
  const { id } = await params;
  try {
    const skill = await getCatalogItem(id);
    if (!skill) return NextResponse.json({ ok: false, error: 'not found' }, { status: 404 });
    return NextResponse.json({ ok: true, skill });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}

export async function PATCH(request, { params }) {
  const { id } = await params;
  const body = await request.json();
  try {
    let skill = null;
    if (typeof body.is_starred !== 'undefined') skill = await setStarred(id, body.is_starred);
    return NextResponse.json({ ok: true, skill });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
