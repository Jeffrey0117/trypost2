// YouTube on a throwaway database with Google faked: the refresh token is traded for an access token, the video goes
// up with a resumable upload (title = first line, description = the text), only videos are accepted,
// and a quota error says so. Run: npm run test:youtube
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp2-yt-'));
process.env.THREADS_DATA_DIR = root;
process.env.TOKEN_ENCRYPTION_KEY = 'test-key-test-key-test-key-12345';
process.env.GOOGLE_CLIENT_ID = 'cid';
process.env.GOOGLE_CLIENT_SECRET = 'csecret';

interface Call { url: string; method: string; headers: Record<string, string>; body: unknown }
const calls: Call[] = [];
let quotaGone = false;

globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const url = String(input);
  const headers = Object.fromEntries(new Headers(init?.headers).entries());
  calls.push({ url, method: init?.method ?? 'GET', headers, body: init?.body });
  const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...extra } });
  if (url.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'access-1', expires_in: 3599 });
  if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/videos')) {
    if (quotaGone) return json({ error: { message: 'quota', errors: [{ reason: 'quotaExceeded' }] } }, 403);
    return json({}, 200, { Location: 'https://upload.example/session-1' });
  }
  if (url === 'https://upload.example/session-1') return json({ id: 'vid123', status: { privacyStatus: 'private' } });
  return json({ error: { message: 'unexpected ' + url } }, 500);
}) as typeof fetch;

async function main() {
  const { youtubeTitle, youtubeDescription } = await import('../lib/youtube-publish');
  assert.equal(youtubeTitle('\n  第一行 <b>\n第二行'), '第一行 b');
  assert.equal([...youtubeTitle('字'.repeat(150))].length, 100);
  assert.equal(youtubeTitle(''), 'Shorts');
  assert.ok(Buffer.byteLength(youtubeDescription('字'.repeat(3000))) <= 5000, 'description is capped by bytes');

  const { initDB, getDb } = await import('../lib/db');
  const { encrypt } = await import('../lib/threads-api');
  const { publishPost } = await import('../lib/meta-publish');
  const { validatePostInput } = await import('../lib/manual-posts');
  initDB();
  const db = getDb();
  const now = Date.now();
  db.prepare("INSERT INTO threads_accounts (owner_id, platform, threads_user_id, username, encrypted_token, created_at, updated_at) VALUES ('me', 'youtube', 'UC1', 'chan', ?, ?, ?)")
    .run(encrypt('refresh-1'), now, now);
  const media = path.join(root, 'media');
  fs.mkdirSync(media, { recursive: true });
  const video = 'a'.repeat(32) + '.mp4';
  fs.writeFileSync(path.join(media, video), Buffer.from('fake video bytes'));

  // only a video goes to YouTube
  assert.match((validatePostInput({ accountId: 1, text: 'hi', scheduledAt: null, platform: 'youtube', mediaCount: 0 }) as { error: string }).error, /只能發影片/);
  assert.match((validatePostInput({ accountId: 1, text: 'hi', scheduledAt: null, platform: 'youtube', mediaCount: 1, videoSeconds: 0 }) as { error: string }).error, /只能發影片/);
  assert.ok(!('error' in validatePostInput({ accountId: 1, text: 'hi', scheduledAt: null, platform: 'youtube', mediaCount: 1, videoSeconds: 30 })));

  const out = await publishPost(1, '標題這行\n說明第二行', [video]);
  assert.deepEqual(out, { posted: true, threadsId: 'vid123', url: 'https://www.youtube.com/shorts/vid123' });
  const tokenCall = calls[0];
  assert.match(String(tokenCall.body), /grant_type=refresh_token/);
  assert.match(String(tokenCall.body), /refresh_token=refresh-1/);
  const start = calls[1];
  assert.equal(start.headers.authorization, 'Bearer access-1');
  assert.equal(start.headers['x-upload-content-length'], String('fake video bytes'.length));
  const meta = JSON.parse(String(start.body));
  assert.equal(meta.snippet.title, '標題這行');
  assert.equal(meta.snippet.description, '標題這行\n說明第二行');
  assert.equal(meta.status.privacyStatus, 'public');
  assert.equal(calls[2].method, 'PUT');

  // no video: nothing is uploaded
  calls.length = 0;
  const none = await publishPost(1, 'text only', []);
  assert.equal(none.posted, false);
  assert.ok(!calls.some(c => c.url.includes('/upload/')));

  quotaGone = true;
  const quota = await publishPost(1, 'x', [video]);
  assert.match(quota.posted ? '' : quota.error, /額度用完/);

  // A restart mid-send: never reached the final upload → sent again automatically; reached it → flagged, not resent.
  quotaGone = false;
  const { publishDuePosts } = await import('../lib/manual-posts');
  const old = Date.now() - 31 * 60_000;
  const add = db.prepare("INSERT INTO scheduled_posts (account_id, text, media, scheduled_at, status, attempted_at, publish_sent_at, created_at) VALUES (1, ?, ?, ?, 'publishing', ?, ?, ?)");
  const safe = Number(add.run('cut before upload', JSON.stringify([video]), old, old, null, old).lastInsertRowid);
  const sent = Number(add.run('cut during upload', JSON.stringify([video]), old, old, old, old).lastInsertRowid);
  await publishDuePosts();
  const st = (id: number) => db.prepare('SELECT status, error, publish_sent_at FROM scheduled_posts WHERE id = ?').get(id) as { status: string; error: string | null; publish_sent_at: number | null };
  assert.equal(st(safe).status, 'posted', 'nothing had gone out: retried and posted');
  assert.ok(st(safe).publish_sent_at, 'the commit point is recorded');
  assert.equal(st(sent).status, 'unknown', 'the upload had started: not resent');
  assert.match(st(sent).error ?? '', /YouTube 確認/, 'says which platform to check');

  db.close();
  console.log('ok youtube');
}
main()
  .catch(error => { console.error(error instanceof Error ? error.stack : error); process.exitCode = 1; })
  .finally(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* db still open after a failure */ } });
