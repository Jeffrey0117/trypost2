import type { Metadata } from "next";
import "./globals.css";
import "./dark-base.css";
import "./dark.css";

export const metadata: Metadata = {
  title: "PooPi 撲比發文",
  description: "PooPi 撲比發文：Threads / Instagram 排程發文",
};

interface LayoutProps {
  children: React.ReactNode;
}

// 外觀 (淺色 / 深色) is remembered per browser; applied before the first paint so dark mode doesn't flash white.
const THEME_BOOT = "try{if(localStorage.getItem('tp2-theme')==='dark')document.documentElement.dataset.theme='dark'}catch(e){}";

export default function RootLayout({ children }: LayoutProps) {
  return (
    <html lang="zh-Hant-TW" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
