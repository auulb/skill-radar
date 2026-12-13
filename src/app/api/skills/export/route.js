import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { libraryExportRows } from '@/lib/queries.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/* 单 sheet + 12 列并集。两表字段不同，用不上的地方留空，
   靠「来源类型」列区分行从哪来（v0.08 决定，不做双 sheet）。 */
const HEADERS = [
  { header: '来源类型', key: 'kind', width: 12 },
  { header: '平台', key: 'platform', width: 14 },
  { header: '仓库', key: 'repo', width: 34 },
  { header: '名称', key: 'name', width: 34 },
  { header: '描述', key: 'description', width: 60 },
  { header: '中文描述', key: 'description_zh', width: 60 },
  { header: '链接', key: 'url', width: 46 },
  { header: '星标', key: 'stars', width: 10 },
  { header: '质量分', key: 'quality', width: 8 },
  { header: '类型', key: 'type', width: 12 },
  { header: '能力标签', key: 'tags', width: 26 },
  { header: '入库时间', key: 'first_seen_at', width: 20 },
];

const parseArr = (v) => {
  try { return v ? JSON.parse(v) : []; } catch { return []; }
};

function catalogRow(r) {
  return {
    kind: '平台快照',
    platform: r.platform || '',
    repo: r.source_repo || '',
    name: r.name || '',
    description: r.description || '',
    description_zh: r.description_zh || '',
    url: r.source_url || '',
    stars: Number(r.stars || 0),
    quality: r.skill_quality == null ? '' : Number(r.skill_quality),
    type: r.content_type || '',
    tags: parseArr(r.capabilities).join(', '),
    first_seen_at: r.first_seen_at || '',
  };
}

function repoRow(r) {
  return {
    kind: '合集条目',
    platform: '',
    repo: r.owner && r.repo ? `${r.owner}/${r.repo}` : '',
    name: r.skill_name || '',
    description: r.description || '',
    description_zh: r.description_zh || '',
    url: r.skill_url || '',
    stars: Number(r.repo_stars || 0),
    quality: '',
    type: '',
    tags: '',
    first_seen_at: r.first_seen_at || '',
  };
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/**
 * 导出 Excel：一颗按钮、跟随当前条件、一次装下全部命中行（不分页、不设上限）。
 * 顺序与页面一致：平台快照在前，合集条目在后。
 */
export async function GET(request) {
  const url = new URL(request.url);
  const filters = Object.fromEntries(url.searchParams.entries());

  try {
    const data = await libraryExportRows(filters);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Skill 雷达';
    wb.created = new Date();
    const ws = wb.addWorksheet('库内检索', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = HEADERS;

    for (const r of data.catalog) ws.addRow(catalogRow(r));
    for (const r of data.repo) ws.addRow(repoRow(r));

    const head = ws.getRow(1);
    head.font = { bold: true };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F3F6' } };
    head.alignment = { vertical: 'middle' };
    head.height = 22;

    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: HEADERS.length } };

    const buf = await wb.xlsx.writeBuffer();
    const name = `skill-radar-library-${stamp()}.xlsx`;

    return new Response(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${name}"`,
        'Content-Length': String(buf.byteLength ?? buf.length),
        'Cache-Control': 'no-store',
        'X-Export-Rows': String(data.totals.all),
      },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
