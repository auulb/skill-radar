import { runSearch } from '@/lib/search-stream.mjs';
import { warmupConnectors } from '@/lib/connectors/index.mjs';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * 流式跨平台搜索（NDJSON，一行一个事件）
 *   q        关键词或一句想法（必填）
 *   limit    每个平台最多展示几条（默认 8，上限 20）
 *   llm      0 = 强制零 LLM；默认允许（没有 LLM_API_KEY 时自动退化）
 *   platforms 指定平台 id，逗号分隔
 *
 * 事件类型：plan → platform* → refine → zh? → done
 */
export async function GET(request) {
  warmupConnectors(); // 慢源预热，跟本次搜索并行跑
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const limit = Math.max(1, Math.min(Number(url.searchParams.get('limit') || 8), 20));
  const allowLlm = url.searchParams.get('llm') !== '0';
  const picked = (url.searchParams.get('platforms') || '').split(',').map((s) => s.trim()).filter(Boolean);

  if (!q) {
    return new Response(JSON.stringify({ ok: false, error: '缺少 q' }), {
      status: 400, headers: { 'Content-Type': 'application/json' },
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const ev of runSearch({ q, limit, allowLlm, picked })) {
          controller.enqueue(encoder.encode(`${JSON.stringify(ev)}\n`));
        }
      } catch (e) {
        controller.enqueue(encoder.encode(`${JSON.stringify({ type: 'error', error: String(e?.message || e) })}\n`));
      } finally {
        try { controller.close(); } catch { /* 已关闭 */ }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
