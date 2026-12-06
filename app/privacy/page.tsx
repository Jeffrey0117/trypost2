import type { Metadata } from 'next';
import { APP_NAME, PublicPage } from '../public-page';

// Privacy policy, readable without signing in. Written to what the code actually stores (lib/db.ts) and
// to what Google's OAuth review and the YouTube API Services policies ask a policy to say.
export const metadata: Metadata = { title: `隱私權政策 Privacy Policy · ${APP_NAME}` };
// CONTACT_EMAIL is read at request time so it can be set in .env without a rebuild.
export const dynamic = 'force-dynamic';
const UPDATED = '2026-12-06';

export default function Privacy() {
  const contact = process.env.CONTACT_EMAIL?.trim();
  return (
    <PublicPage>
      <h1 className="pub__title">隱私權政策 Privacy Policy</h1>
      <p className="pub__muted">最後更新 Last updated: {UPDATED}</p>
      <p>{APP_NAME}（以下稱「本服務」）是一個排程發文工具，代你把你寫好的貼文與影片發到你自己連結的 Threads、Instagram 與 YouTube 帳號。本政策說明我們收集哪些資料、怎麼使用、怎麼保存，以及你如何刪除。</p>
      <p className="pub__en">{APP_NAME} (&quot;the Service&quot;) is a scheduling tool that publishes posts and videos you prepare to the Threads, Instagram and YouTube accounts you connect. This policy explains what data we collect, how we use and store it, and how you can delete it.</p>

      <h2>1. 我們收集的資料 Data we collect</h2>
      <ul>
        <li><b>登入資料 Sign-in:</b> 你登入本服務的帳號識別碼。 An identifier of your sign-in account.</li>
        <li><b>你連結的帳號 Connected accounts:</b> 帳號 ID、使用者名稱、顯示名稱、大頭貼網址，以及平台發給本服務的授權權杖（加密保存）。 Account ID, username, display name, profile picture URL, and the access/refresh token the platform issues to the Service (stored encrypted).</li>
        <li><b>YouTube（透過 Google 授權）YouTube via Google sign-in:</b> 你的頻道 ID、頻道名稱、頻道頭像，以及 Google 發的更新權杖（加密保存）。我們使用的權限只有：上傳影片（youtube.upload）與讀取你自己的頻道資料（youtube.readonly）。 Your channel ID, channel name, channel picture and the refresh token Google issues (stored encrypted). Scopes used: youtube.upload (upload videos) and youtube.readonly (read your own channel&apos;s basic details).</li>
        <li><b>你建立的內容 Content you create:</b> 貼文文字、你上傳的圖片與影片、排程時間、發送結果與貼文連結。 Post text, images and videos you upload, schedule times, publishing results and post links.</li>
        <li><b>成效與留言 Performance and comments:</b> 你在 Threads / Instagram 自己貼文的成效數字，以及你開啟自動回覆時，你貼文底下留言的 ID，用來避免重複回覆。 Metrics of your own Threads/Instagram posts, and the IDs of comments on your posts when you turn on auto-reply, so the same comment is not answered twice.</li>
      </ul>
      <p>我們不收集你的觀眾資料，不讀取你頻道或帳號上其他人的私人內容。 We do not collect data about your viewers and do not read other people&apos;s private content.</p>

      <h2>2. 我們怎麼使用 How we use it</h2>
      <ul>
        <li>只用來執行你要求的動作：在你指定的時間，把你選的內容發到你選的帳號。 Only to do what you ask: publish the content you chose, to the accounts you chose, at the time you chose.</li>
        <li>在介面上顯示你的帳號名稱、頭像、排程與結果。 To show your accounts, schedule and results in the dashboard.</li>
        <li>不用於廣告、不販售、不拿來訓練 AI 模型。 Not used for advertising, not sold, and not used to train AI models.</li>
      </ul>

      <h2>3. Google 使用者資料 Google user data</h2>
      <p>本服務對 Google API 取得之資訊的使用與轉移，遵守 <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">Google API Services User Data Policy</a>，包含其中的 Limited Use（有限使用）規定。</p>
      <p className="pub__en">The Service&apos;s use and transfer of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
      <p>本服務使用 YouTube API Services。使用本服務的 YouTube 功能，即表示你同意 <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">YouTube 服務條款 YouTube Terms of Service</a>；Google 如何處理你的資料，請見 <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google 隱私權政策 Google Privacy Policy</a>。</p>
      <p className="pub__en">The Service uses YouTube API Services. By using its YouTube features you agree to be bound by the YouTube Terms of Service. You can revoke the Service&apos;s access at any time on the <a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer">Google security settings page</a>.</p>

      <h2>4. 分享 Sharing</h2>
      <p>我們不把你的資料分享給第三方。內容只會送到你指定要發佈的平台（Meta 的 Threads / Instagram、Google 的 YouTube）。 We do not share your data with third parties. Content is only sent to the platform you publish to (Meta&apos;s Threads/Instagram, Google&apos;s YouTube).</p>

      <h2>5. 保存與安全 Storage and security</h2>
      <p>資料存放在本服務自己的伺服器，授權權杖以 AES-256 加密，連線一律走 HTTPS。 Data is stored on the Service&apos;s own server; tokens are encrypted with AES-256 and all traffic uses HTTPS.</p>

      <h2>6. 刪除與撤銷 Deletion and revoking access</h2>
      <ul>
        <li>在「帳號管理」按「移除」，該帳號的權杖會立即從資料庫刪除，排程中的貼文一併取消。 Press 移除 (Remove) in Accounts: the account&apos;s token is deleted immediately and its scheduled posts are cancelled.</li>
        <li>隨時可以到 <a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer">Google 帳號的第三方連線</a> 撤銷本服務的 YouTube 權限。 You can revoke YouTube access in your Google Account at any time.</li>
        <li>要刪除你的全部資料（含上傳的檔案與紀錄），請聯絡我們，我們會在 30 天內處理。 To delete all your data, including uploaded files and history, contact us; we handle requests within 30 days.</li>
      </ul>

      <h2>7. 聯絡 Contact</h2>
      <p>{contact ? <a href={`mailto:${contact}`}>{contact}</a> : '登入後在「帳號管理」可以直接移除帳號與權杖。'}</p>

      <h2>8. 變更 Changes</h2>
      <p>本政策若有修改，會更新本頁與上方日期。 If this policy changes, this page and the date above are updated.</p>
    </PublicPage>
  );
}
