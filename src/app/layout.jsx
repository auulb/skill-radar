import './globals.css';

export const metadata = {
  title: '短剧 Skill 雷达',
  description: '监控 GitHub 上的短剧剧本创作 / 即梦 / Seedance 相关 Agent Skill',
};

export const viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f8f9fb' },
    { media: '(prefers-color-scheme: dark)', color: '#09090b' },
  ],
};

/* 首屏解析前就把 data-theme 定下来，避免亮/暗闪烁（FOUC）。
   规则：localStorage 有记录就用它；没有就跟系统偏好；最后兜底亮色。 */
const THEME_INIT = `(function(){try{
var k='skill-radar-theme';
var s=localStorage.getItem(k);
var t=(s==='light'||s==='dark')?s:(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
document.documentElement.setAttribute('data-theme',t);
}catch(e){document.documentElement.setAttribute('data-theme','light');}})();`;

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
