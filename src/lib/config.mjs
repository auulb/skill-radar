import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '../..');

/* 打包后的服务端代码 import.meta.url 会指向构建产物目录，
   相对路径一律以进程工作目录（项目根 / Vercel 的 /var/task）为准。 */
export const APP_CWD = process.cwd();

dotenv.config({ path: path.join(ROOT, '.env') });

function resolveDbUrl(raw) {
  if (!raw) return `file:${path.join(APP_CWD, 'data', 'skills.db')}`;
  if (raw.startsWith('file:')) {
    let p = raw.slice(5);
    if (!path.isAbsolute(p)) p = path.resolve(APP_CWD, p);
    return `file:${p}`;
  }
  return raw; // libsql:// (Turso 二期)
}

function intEnv(name, fallback) {
  const v = parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(v) ? v : fallback;
}

export const config = {
  githubToken: process.env.GITHUB_TOKEN || '',
  databaseUrl: resolveDbUrl(process.env.DATABASE_URL),
  llm: {
    baseUrl: process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1',
    apiKey: process.env.LLM_API_KEY || '',
    model: process.env.LLM_MODEL || 'deepseek-chat',
  },
  SkillsMpKey: process.env.SKILLSMP_API_KEY || '',
  aggregate: {
    resultLimit: intEnv('RESULT_LIMIT', 20),
    requestDelayMs: intEnv('REQUEST_DELAY_MS', 600),
    // 聚合平台逐个尝试失败不中断，超时秒数
    timeoutSec: intEnv('FETCH_TIMEOUT_SEC', 15),
  },
  watch: {
    maxReposPerRun: intEnv('MAX_REPOS_PER_RUN', 60),
    requestDelayMs: intEnv('WATCH_REQUEST_DELAY_MS', 800),
  },
  localSkillsDir: path.resolve(ROOT, process.env.LOCAL_SKILLS_DIR || './local-skills'),
};
