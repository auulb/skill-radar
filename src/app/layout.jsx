import './globals.css';

export const metadata = {
  title: '短剧 Skill 雷达',
  description: '监控 GitHub 上的短剧剧本创作 / 即梦 / Seedance 相关 Agent Skill',
};

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
