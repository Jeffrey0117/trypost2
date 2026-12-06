import Link from 'next/link';
import { cookies } from 'next/headers';
import { CalendarClock, Layers, MessageCircleReply, MessagesSquare, BarChart3 } from 'lucide-react';
import { PlatformMark } from './dashboard/channel-avatar';
import { APP_NAME, PublicPage } from './public-page';

// Public home page, laid out like a product landing page: big promise + button, the networks, one block per
// thing it does (picture left/right in turn), the button again. Readable without signing in — Google's OAuth
// review reads it, so the app name and a plain description of what it does stay on it.
export const dynamic = 'force-dynamic';

const FEATURES = [
  {
    icon: CalendarClock, title: '排隊，不用算時間',
    text: '設好每隔幾小時發一篇、半夜幾點不發。新寫的自動接在最後面，刪掉一篇後面自己補上。',
    en: 'A queue per account: one post every N hours, quiet hours respected, new posts go to the end.',
    art: 'queue',
  },
  {
    icon: Layers, title: '一篇，發三個地方',
    text: '同一段字、同一支片，勾 Threads、Instagram、YouTube 一起排。影片在 IG 是 Reels，在 YouTube 是 Shorts。',
    en: 'Publish the same post or video to Threads, Instagram and YouTube at once.',
    art: 'platforms',
  },
  {
    icon: MessagesSquare, title: '串文，一次寫完',
    text: '主文底下接著寫留言，發出去之後一則接一則往下串。重點留在留言裡，越看越深。',
    en: 'Write the follow-up comments with the post; they go out as a chain under it.',
    art: 'thread',
  },
  {
    icon: MessageCircleReply, title: '留言，自動回',
    text: '有人留言就照你設好的話回，IG 還能順手私訊。你在睡覺，它在顧場。',
    en: 'Auto-reply to comments on your posts, with an optional Instagram DM.',
    art: 'reply',
  },
  {
    icon: BarChart3, title: '發了沒、成效如何，一眼看完',
    text: '每篇有沒有發出去、失敗卡在哪、看了幾次按了幾個讚，都在同一頁。',
    en: 'See what went out, what failed and how each post did, on one page.',
    art: 'stats',
  },
] as const;

type Art = (typeof FEATURES)[number]['art'];

export default async function Home() {
  const signedIn = Boolean((await cookies()).get('auth-token')?.value);
  const start = signedIn ? '/dashboard' : '/login';
  return (
    <PublicPage wide>
      <section className="lp-hero">
        <p className="lp-kicker">{APP_NAME}</p>
        <h1>寫完就丟著，<br />時間到它自己發。</h1>
        <p className="lp-sub">Threads、Instagram、YouTube 排在同一條隊伍。你只管寫。</p>
        <p className="lp-en">{APP_NAME} schedules your posts and videos to your own Threads, Instagram and YouTube accounts.</p>
        <div className="lp-cta">
          <Link href={start} className="lp-btn">{signedIn ? '進入後台' : '開始用'}</Link>
          <a href="#features" className="lp-btn lp-btn--ghost">看能做什麼</a>
        </div>
        <div className="lp-nets" aria-label="支援的平台">
          <span><PlatformMark platform="threads" size={22} />Threads</span>
          <span><PlatformMark platform="instagram" size={22} />Instagram</span>
          <span><PlatformMark platform="youtube" size={22} />YouTube</span>
        </div>
        <div className="lp-shot"><ArtQueue big /></div>
      </section>

      <section id="features" className="lp-features">
        {FEATURES.map((f, i) => (
          <article key={f.title} className={`lp-feature${i % 2 ? ' lp-feature--flip' : ''}`}>
            <div className="lp-feature__text">
              <f.icon className="lp-feature__icon" strokeWidth={1.8} />
              <h2>{f.title}</h2>
              <p>{f.text}</p>
              <p className="lp-en">{f.en}</p>
            </div>
            <div className="lp-feature__art"><FeatureArt art={f.art} /></div>
          </article>
        ))}
      </section>

      <section className="lp-end">
        <h2>先排一篇看看。</h2>
        <p className="lp-sub">連上帳號、寫一篇、按加入排程。剩下的它來。</p>
        <Link href={start} className="lp-btn">{signedIn ? '進入後台' : '開始用'}</Link>
      </section>
    </PublicPage>
  );
}

// The pictures are drawings of the real screens with grey bars for text — no made-up posts.
function FeatureArt({ art }: { art: Art }) {
  if (art === 'queue') return <ArtDay />;
  if (art === 'platforms') return <ArtPlatforms />;
  if (art === 'thread') return <ArtThread />;
  if (art === 'reply') return <ArtReply />;
  return <ArtStats />;
}

const Bar = ({ w, strong = false }: { w: number; strong?: boolean }) => <i className={`lp-bar${strong ? ' lp-bar--strong' : ''}`} style={{ width: `${w}%` }} />;

function ArtQueue({ big = false }: { big?: boolean }) {
  const rows = big ? ['21:00', '18:00', '15:00', '12:00'] : ['18:00', '15:00', '12:00'];
  return (
    <div className="lp-card">
      <div className="lp-card__head"><b>排程中</b><span className="lp-dot">{rows.length}</span><small>每隔 3 小時 · 01:00–08:00 不發</small></div>
      {rows.map((t, i) => (
        <div key={t} className="lp-row">
          <small>{t}<em>排隊</em></small>
          <Bar w={[82, 64, 74, 58][i]} strong /><Bar w={[56, 70, 40, 66][i]} />
        </div>
      ))}
    </div>
  );
}

function ArtPlatforms() {
  return (
    <div className="lp-card lp-stack">
      {(['threads', 'instagram', 'youtube'] as const).map(p => (
        <div key={p} className="lp-row lp-row--net">
          <PlatformMark platform={p} size={26} />
          <div><Bar w={70} strong /><Bar w={45} /></div>
          <small>今天 20:00</small>
        </div>
      ))}
    </div>
  );
}

function ArtThread() {
  return (
    <div className="lp-card lp-thread">
      {[0, 1, 2].map(i => (
        <div key={i} className={`lp-thread__item${i ? ' is-reply' : ''}`}>
          <span className="lp-avatar" />
          <div><Bar w={i ? 60 : 86} strong /><Bar w={i ? 75 : 68} />{!i && <Bar w={52} />}</div>
        </div>
      ))}
    </div>
  );
}

function ArtReply() {
  return (
    <div className="lp-card lp-chat">
      <div className="lp-bubble"><Bar w={80} /><Bar w={50} /></div>
      <div className="lp-bubble lp-bubble--me"><Bar w={85} strong /><Bar w={60} strong /></div>
      <small className="lp-chat__note">自動回覆 · 剛剛</small>
    </div>
  );
}

function ArtStats() {
  const bars = [38, 52, 44, 70, 58, 86, 64];
  return (
    <div className="lp-card">
      <div className="lp-card__head"><b>成效</b><small>近 7 天</small></div>
      <div className="lp-chart">{bars.map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</div>
      <div className="lp-stats"><span><b>已發出</b><Bar w={40} strong /></span><span><b>失敗</b><Bar w={20} /></span></div>
    </div>
  );
}

// One day: a post every 3 hours, none in the quiet hours (01:00–08:00, shaded).
function ArtDay() {
  const posts = [9, 12, 15, 18, 21, 24];
  return (
    <div className="lp-card">
      <div className="lp-card__head"><b>每隔 3 小時</b><small>01:00–08:00 不發</small></div>
      <div className="lp-day">
        <span className="lp-day__quiet" style={{ left: `${(1 / 24) * 100}%`, width: `${(7 / 24) * 100}%` }}>不發</span>
        {posts.map(h => <i key={h} style={{ left: `${(h / 24) * 100}%` }} />)}
      </div>
      <div className="lp-day__axis"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>
    </div>
  );
}
