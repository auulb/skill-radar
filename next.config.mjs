/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  distDir: '.next-radar',
  // libsql 依赖原生 binding，交给 Node 直接加载，避免被 webpack 打包破坏
  serverExternalPackages: ['@libsql/client'],
  // 把种子数据库一并打进 serverless 产物，运行时再复制到可写目录
  outputFileTracingIncludes: {
    '/api/**/*': ['./data/skills.db'],
    '/api/*': ['./data/skills.db'],
  },
};

export default nextConfig;
