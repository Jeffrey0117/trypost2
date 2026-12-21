import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./dark-base.css";
import "./dark.css";

// Android: when the keyboard opens the page itself gets shorter, so the phone writing toolbar rides on top of it.
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };

export const metadata: Metadata = {
  title: "PooPi 撲比發文",
  description: "PooPi 撲比發文：Threads / Instagram / YouTube 排程發文",
  // Google Search Console's ownership check (the OAuth review needs the home page verified): the code from its HTML-tag method.
  ...(process.env.GOOGLE_SITE_VERIFICATION ? { verification: { google: process.env.GOOGLE_SITE_VERIFICATION } } : {}),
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
