import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "排程發文",
  description: "Threads / Instagram 排程發文",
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
