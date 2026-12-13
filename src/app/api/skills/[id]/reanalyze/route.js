import { NextResponse } from 'next/server';
import { config } from '@/lib/config.mjs';
import { getCatalogItem } from '@/lib/queries.mjs';
import { db } from '@/lib/db.mjs';
import { analyzeSkill, estimateCost } from '@/lib/llm.mjs';

export const dynamic = 'force-dynamic';

export async function POST(_req, { params }) {
  const { id } = await params;
  try {
    const skill = await getCatalogItem(id);
    if (!skill) return NextResponse.json({ ok: false, error: 'not found' }, { status: 404 });
    if (!config.llm.apiKey) return NextResponse.json({ ok: false, error: '未配置 LLM_API_KEY' }, { status: 400 });

    const { summary, tokensIn, tokensOut } = await analyzeSkill({
      name: skill.name, content: skill.description || '',
    });
    await db.execute({
      sql: `UPDATE catalog_items SET one_liner=?, capabilities=?, tools_used=?, content_type=?,
            skill_quality=?, analyzed_at=datetime('now') WHERE id=?`,
      args: [summary.one_liner, summary.capabilities, summary.tools_used,
             summary.content_type, summary.skill_quality, id],
    });
    await db.execute({
      sql: `INSERT INTO run_logs (kind, started_at, finished_at, items_new, status, detail)
            VALUES ('analyze', datetime('now'), datetime('now'), 1, 'success', ?)`,
      args: [`LLM 花费约 ¥${estimateCost(tokensIn, tokensOut).toFixed(4)}`],
    });
    return NextResponse.json({ ok: true, summary });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e.message).slice(0, 500) }, { status: 500 });
  }
}
