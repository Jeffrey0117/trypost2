import type { Metadata } from 'next';
import Link from 'next/link';
import { APP_NAME, PublicPage } from '../public-page';

export const metadata: Metadata = { title: `服務條款 Terms of Service · ${APP_NAME}` };

export default function Terms() {
  return (
    <PublicPage>
      <h1 className="pub__title">服務條款 Terms of Service</h1>
      <p className="pub__muted">最後更新 Last updated: 2026-12-06</p>
      <ol>
        <li>{APP_NAME} 代你把你準備的內容，發到你自己連結的帳號。你要對發佈的內容負責，並遵守各平台的規定。 The Service publishes content you prepare to accounts you connect. You are responsible for that content and for following each platform&apos;s rules.</li>
        <li>使用 YouTube 功能，即表示你同意 <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">YouTube 服務條款 YouTube Terms of Service</a>。 Using the YouTube features means you agree to the YouTube Terms of Service.</li>
        <li>各平台可能拒絕、延遲或限制發文（例如額度用完），本服務會顯示結果，但無法保證每篇都發出。 Platforms may refuse, delay or limit posts (for example when a quota is used up); the Service shows the result but cannot guarantee every post goes out.</li>
        <li>你可以隨時移除連結的帳號，或停止使用本服務。 You can remove connected accounts or stop using the Service at any time.</li>
        <li>資料怎麼處理，請見 <Link href="/privacy">隱私權政策 Privacy Policy</Link>。 How data is handled is described in the Privacy Policy.</li>
      </ol>
    </PublicPage>
  );
}
