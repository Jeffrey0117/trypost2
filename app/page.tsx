import Link from 'next/link';
import { APP_NAME, PublicPage } from './public-page';

// Public home page: what the app is, readable without signing in (Google's OAuth review checks this page).
// A signed-in visitor is sent straight to /dashboard by proxy.ts.
// Rendered per request so GOOGLE_SITE_VERIFICATION (root layout) takes effect after a restart, without a rebuild.
export const dynamic = 'force-dynamic';

export default function Home() {
  return (
    <PublicPage>
      <h1 className="pub__title">{APP_NAME}</h1>
      <p className="pub__lead">寫好貼文和影片，排好時間，自動發到你自己的 Threads、Instagram 和 YouTube 頻道。</p>
      <p className="pub__lead pub__en">{APP_NAME} (PooPi) is a scheduling tool for creators: write a post or upload a video once, pick a time, and it is published to your own Threads, Instagram and YouTube accounts.</p>

      <h2>能做什麼 What it does</h2>
      <ul>
        <li>排程發文：選時間，或加入排程自動排隊。 Schedule posts for a chosen time or add them to a queue.</li>
        <li>一次發到多個平台：同一篇文、同一支片發到 Threads、Instagram、YouTube。 Publish the same post or video to several of your accounts.</li>
        <li>YouTube：把你選的影片上傳到你自己的頻道，第一行當標題。 YouTube: uploads the videos you choose to your own channel, with the first line as the title.</li>
        <li>看每篇的發送結果與成效。 See whether each post went out and how it performed.</li>
      </ul>

      <h2>怎麼使用 How it works</h2>
      <ol>
        <li>登入後，在「帳號管理」連結你自己的帳號或頻道（透過各平台官方授權）。 Sign in, then connect your own accounts through each platform&apos;s official sign-in.</li>
        <li>寫貼文、放圖或影片，選要發到哪些帳號與時間。 Write the post, add media, choose accounts and a time.</li>
        <li>時間到了自動發出。 It is published automatically at that time.</li>
      </ol>
      <p>{APP_NAME} 只會在你按下發文或排程後，代你發到你自己連結的帳號，不會讀取或發佈其他內容。 It only publishes what you schedule, to the accounts you connected. See the <Link href="/privacy">Privacy Policy</Link>.</p>
      <p><Link href="/login" className="pub__cta">開始使用 Get started</Link></p>
    </PublicPage>
  );
}
