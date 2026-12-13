import { NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '@/lib/config.mjs';
import { getCatalogItem } from '@/lib/queries.mjs';
import { db } from '@/lib/db.mjs';

const exec = promisify(execFile);
export const dynamic = 'force-dynamic';

export async function POST(_req, { params }) {
  const { id } = await params;
  try {
    const skill = await getCatalogItem(id);
    if (!skill?.source_repo) return NextResponse.json({ ok: false, error: '该条目无 GitHub 来源仓库' }, { status: 400 });
    const [owner, repo] = skill.source_repo.split('/');
    if (!owner || !repo) return NextResponse.json({ ok: false, error: '来源仓库格式异常' }, { status: 400 });

    const repoDir = path.join(config.localSkillsDir, `${owner}__${repo}`);
    fs.mkdirSync(config.localSkillsDir, { recursive: true });
    if (!fs.existsSync(path.join(repoDir, '.git'))) {
      await exec('git', ['clone', '--depth', '1', `https://github.com/${owner}/${repo}.git`, repoDir], { timeout: 120000 });
    }
    await db.execute({ sql: 'UPDATE catalog_items SET local_path=?, is_starred=1 WHERE id=?', args: [repoDir, id] });
    return NextResponse.json({ ok: true, local_path: repoDir, source_repo: skill.source_repo });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e.message).slice(0, 500) }, { status: 500 });
  }
}
