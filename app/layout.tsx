import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Threads 排程",
  description: "Threads 排程發文後台",
};

interface LayoutProps {
  children: React.ReactNode;
}

export default function RootLayout({ children }: LayoutProps) {
  return (
    <html lang="zh-Hant-TW">
      <body>{children}</body>
    </html>
  );
}
