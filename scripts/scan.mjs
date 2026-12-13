import crypto from 'node:crypto';
import { config } from '../src/lib/config.mjs';
import { initDb, upsertSkill, startScanLog, finishScanLog, db } from '../src/lib/db.mjs';
import { buildQueries, looksRelevant } from '../src/lib/keywords.mjs';
import { searchRepos, findSkillFiles, fetchFileContent, sleep } from '../src/lib/github.mjs';

const MOCK = process.argv.includes('--mock');
const LIMIT = (() => {
  const i = process.argv.indexOf('--limit');
  return i >= 0 ? parseInt(process.argv[i + 1], 10) : config.scan.maxReposPerRun;
})();

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ===== Mock 数据：无 token 时验证全链路 =====
const MOCK_REPOS = [
  {
    full_name: 'demo-studio/short-drama-skills',
    html_url: 'https://github.com/demo-studio/short-drama-skills',
    description: '短剧剧本创作 Agent Skills，支持分镜生成与即梦对接',
    default_branch: 'main',
    pushed_at: new Date().toISOString(),
    stargazers_count: 42,
  },
  {
    full_name: 'ai-creator/seedance-script-kit',
    html_url: 'https://github.com/ai-creator/seedance-script-kit',
    description: 'Seedance 视频生成 prompt skill 集合',
    default_branch: 'main',
    pushed_at: new Date().toISOString(),
    stargazers_count: 18,
  },
];
const MOCK_SKILL = (name) => `---\nname: ${name}\ndescription: 短剧剧本创作技能，支持分镜与视频生成 prompt\n---\n\n# ${name}\n\n根据主题生成短剧剧本大纲，输出分镜脚本，并调用即梦/Seedance 生成视频。\n\n## 步骤\n1. 分析主题与目标受众\n2. 生成 3 幕式剧本结构\n3. 拆分为 8-12 个分镜\n4. 输出视频生成 prompt\n`;

async function mockScan(logId) {
  const stats = { repos_seen: 0, repos_new: 0, files_seen: 0, inserted: 0, updated: 0, unchanged: 0, errors: 0 };
  for (const repo of MOCK_REPOS.slice(0, LIMIT)) {
    const [owner, name] = repo.full_name.split('/');
    const files = [`skills/${name}/SKILL.md`];
    stats.repos_seen++;
    stats.repos_new++;
    for (const f of files) {
      stats.files_seen++;
      const content = MOCK_SKILL(name);
      const r = await upsertSkill({
        owner, repo: name, skill_path: f, repo_url: repo.html_url,
        content, content_hash: sha256(content), pushed_at: repo.pushed_at,
        source_query: 'mock',
      });
      stats[r]++;
      console.log(`  [mock] ${r.padEnd(9)} ${owner}/${name}/${f}`);
    }
    await sleep(50);
  }
  await finishScanLog(logId, stats, 'success', 'mock 数据，仅用于验证链路');
  return stats;
}

async function realScan(logId) {
  const queries = buildQueries();
  const stats = { repos_seen: 0, repos_new: 0, files_seen: 0, inserted: 0, updated: 0, unchanged: 0, errors: 0 };
  const seenRepos = new Set();

  // 已入库仓库的 pushed_at（用于增量轮询）
  const known = await db.execute('SELECT owner, repo, pushed_at FROM skills WHERE is_current=1');
  const knownMap = new Map(known.rows.map((r) => [`${r.owner}/${r.repo}`, r.pushed_at]));

  for (const q of queries) {
    if (stats.repos_seen >= LIMIT) break;
    console.log(`\n[query] ${q}`);
    for (let page = 1; page <= config.scan.maxPagesPerQuery; page++) {
      let repos;
      try {
        repos = await searchRepos(q, page);
      } catch (e) {
        console.error('  搜索失败:', e.message);
        stats.errors++;
        break;
      }
      if (!repos.length) break;
      for (const repo of repos) {
        if (stats.repos_seen >= LIMIT) break;
        const key = repo.full_name;
        if (seenRepos.has(key)) continue;
        seenRepos.add(key);
        stats.repos_seen++;

        const [owner, name] = key.split('/');
        const branch = repo.default_branch || 'main';

        // 增量：已入库且 pushed_at 未变则跳过（除非首次）
        if (knownMap.has(key) && knownMap.get(key) === repo.pushed_at) {
          console.log(`  skip  ${key} (pushed_at 未变)`);
          await sleep(config.scan.requestDelayMs);
          continue;
        }
        if (!knownMap.has(key)) stats.repos_new++;

        let files;
        try {
          files = await findSkillFiles(owner, name, branch);
        } catch (e) {
          console.error(`  tree 失败 ${key}:`, e.message);
          stats.errors++;
          await sleep(config.scan.requestDelayMs);
          continue;
        }
        if (!files.length) { await sleep(config.scan.requestDelayMs); continue; }

        for (const f of files) {
          stats.files_seen++;
          let content;
          try {
            content = await fetchFileContent(owner, name, f, branch);
          } catch (e) {
            console.error(`  拉取失败 ${key}/${f}:`, e.message);
            stats.errors++;
            continue;
          }
          if (!content) continue;
          if (!looksRelevant(`${repo.description || ''} ${content.slice(0, 1500)}`)) {
            console.log(`  skip  ${key}/${f} (领域不相关)`);
            continue;
          }
          const r = await upsertSkill({
            owner, repo: name, skill_path: f, repo_url: repo.html_url,
            content, content_hash: sha256(content), pushed_at: repo.pushed_at,
            source_query: q,
          });
          stats[r]++;
          console.log(`  ${r.padEnd(9)} ${key}/${f}`);
        }
        await sleep(config.scan.requestDelayMs);
      }
      await sleep(config.scan.requestDelayMs);
    }
  }
  await finishScanLog(logId, stats, 'success');
  return stats;
}

await initDb();
if (!MOCK && !config.githubToken) {
  console.error('未配置 GITHUB_TOKEN。请复制 .env.example 为 .env 并填写，或用 npm run scan -- --mock 验证链路。');
  process.exit(1);
}
const logId = await startScanLog();
console.log(`=== 开始扫描 ${MOCK ? '[MOCK]' : ''} (log #${logId}) ===`);
let stats;
try {
  stats = MOCK ? await mockScan(logId) : await realScan(logId);
} catch (e) {
  await finishScanLog(logId, { repos_seen: 0, repos_new: 0, files_seen: 0, inserted: 0, updated: 0, unchanged: 0, errors: 1 }, 'failed', e.message);
  throw e;
}
console.log('\n=== 扫描完成 ===', stats);
