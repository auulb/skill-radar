import { NextResponse } from 'next/server';
import { searchPlatforms } from '@/lib/connectors/index.mjs';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * 实时跨平台搜索（不落库）
 * 参数：
 *   q         关键词（必填）
 *   limit     每个平台取多少条（默认 12，上限 30）
 *   platforms 指定平台 id，逗号分隔（默认全部已接入平台）
 *   relevant  1 = 只保留短剧领域相关（默认 0，返回全量）
 */
export async function GET(request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const limit = Math.min(Number(url.searchParams.get('limit') || 12), 30);
  const ids = (url.searchParams.get('platforms') || '').split(',').map((s) => s.trim()).filter(Boolean);
  const relevantOnly = url.searchParams.get('relevant') === '1';

  if (!q) return NextResponse.json({ ok: false, error: '缺少 q' }, { status: 400 });

  try {
    const { results, platforms, errors, raw, ms } = await searchPlatforms(q, {
      limit,
      ids: ids.length ? ids : null,
      relevantOnly,
    });
    return NextResponse.json({
      ok: true,
      q,
      count: results.length,
      raw,
      ms,
      platforms,
      errors,
      results,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
