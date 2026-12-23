import { InviteLinks } from '../invite-links';

// The owner's own cheat sheet. Short on purpose.
const META_APPS = 'https://developers.facebook.com/apps/';

export default function HelpPage() {
  return (
    <div className="p-6">
      <h1>說明</h1>
      <div className="help">
        <section className="bg-white">
          <h2>加一個新帳號（Threads 或 IG）</h2>
          <ol>
            <li>到 <a href={META_APPS} target="_blank" rel="noopener noreferrer">Meta 後台</a> → 你的 App → 應用程式角色 → 角色 → 新增人員。</li>
            <li>選「Threads 測試人員」或「Instagram 測試人員」，打那個帳號的名稱。</li>
            <li>另開一個視窗，用那個帳號登入，按下面對應的連結，按接受：
              <InviteLinks />
            </li>
            <li>回這裡，左邊「頻道」旁的 <b>+</b> → 選平台 → 登入那個帳號授權。</li>
          </ol>
          <p className="help__note">要連第二個帳號前，先在同一個瀏覽器把 Threads / IG 切成那個帳號。IG 必須是專業帳號（商業或創作者）。</p>
        </section>

        <section className="bg-white">
          <h2>發文</h2>
          <ol>
            <li>左上「發布貼文」。</li>
            <li>點上面的頭像選要發的帳號，可以 Threads、IG 一起選。</li>
            <li>打字，圖片用「圖片」按鈕或直接 Ctrl+V 貼上。</li>
            <li>右上選「立即發」或「排程」，按送出。</li>
          </ol>
          <p className="help__note">月曆點某一天 = 直接排那天。左邊點某個帳號 = 只看那個帳號的貼文。</p>
        </section>

        <section className="bg-white">
          <h2>內容庫：寫好一大批，自動慢慢發</h2>
          <ol>
            <li>「匯入」丟 .md（格式寫在那頁下面），看過一遍，選帳號，放進內容庫。</li>
            <li>「內容庫」點正文改字和標籤；勾起來可以一次改很多篇。</li>
            <li>右上「自動補貨」打開帳號，佇列就一直保持兩天份。</li>
          </ol>
          <p className="help__note">開著補貨時，「加入排程」會排在那兩天的文後面；要插隊就自己選時間。連續 3 篇發失敗會自動停。</p>
        </section>

        <section className="bg-white">
          <h2>規則</h2>
          <ul>
            <li>Threads：500 字、最多 20 張圖，可以只有字。</li>
            <li>IG：一定要有圖、最多 10 張、2200 字。直式截圖會自動補白邊。</li>
            <li>圖片只收 JPG / PNG，每張 8MB 內。</li>
          </ul>
        </section>

        <section className="bg-white">
          <h2>出問題</h2>
          <ul>
            <li>貼文變紅「失敗」：到清單看原因，按「重新發」。</li>
            <li>「不確定有沒有發出」：發到一半斷線，先去 Threads / IG 看有沒有出現，沒有再重發。</li>
            <li>連帳號時說沒接受邀請：上面第 3 步沒做，或用錯帳號接受。</li>
            <li>授權 60 天，每天自動續，不用管。帳號頁看得到到期日。</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
