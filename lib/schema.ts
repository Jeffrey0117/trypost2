// Drizzle 的表定義: 排程發文用到的三張表。表本身還是 lib/db.ts 的 initDB 建的 (CREATE TABLE + 補欄位),
// 這裡只告訴 Drizzle 欄位長怎樣, 讓查詢有型別。欄位要跟 initDB 一致; 其他表還在用手寫 SQL。
import { customType, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { PostKind } from './post-media';
import type { ScriptPlatform } from './script-platforms';

/** A list of strings stored as JSON text. A broken value reads as an empty list instead of throwing. */
const stringList = customType<{ data: string[]; driverData: string }>({
  dataType: () => 'text',
  toDriver: value => JSON.stringify(value),
  fromDriver: value => {
    try {
      const parsed: unknown = JSON.parse(value || '[]');
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  },
});

export const threadsAccounts = sqliteTable('threads_accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerId: text('owner_id').notNull(),
  platform: text('platform').$type<'threads' | 'instagram' | 'youtube' | ScriptPlatform>().notNull().default('threads'),
  threadsUserId: text('threads_user_id').notNull(),
  username: text('username').notNull(),
  encryptedToken: text('encrypted_token').notNull(),
  expiresAt: integer('expires_at'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  persona: text('persona').notNull().default(''),
  displayName: text('display_name').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  postSlots: text('post_slots').notNull().default(''),
  statsError: text('stats_error').notNull().default(''),
  queueGap: integer('queue_gap').notNull().default(0),
  quietStart: integer('quiet_start').notNull().default(60),
  quietEnd: integer('quiet_end').notNull().default(480),
});

export type PostStatus = 'scheduled' | 'publishing' | 'posted' | 'failed' | 'unknown' | 'cancelled';

export const scheduledPosts = sqliteTable('scheduled_posts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  accountId: integer('account_id').notNull(),
  text: text('text').notNull(),
  scheduledAt: integer('scheduled_at').notNull(),
  status: text('status').$type<PostStatus>().notNull().default('scheduled'),
  threadsId: text('threads_id'),
  threadsUrl: text('threads_url'),
  error: text('error'),
  attemptedAt: integer('attempted_at'),
  createdAt: integer('created_at').notNull(),
  postedAt: integer('posted_at'),
  media: stringList('media').notNull().default([]),
  kind: text('kind').$type<PostKind>().notNull().default('post'),
  /** 1 = 排隊中 (time follows the account's 發文時段), 0 = fixed time */
  queued: integer('queued').notNull().default(0),
  /** 串文: own follow-up comments (Threads) */
  replies: stringList('replies').notNull().default([]),
  replyError: text('reply_error'),
  publishSentAt: integer('publish_sent_at'),
  /** 轉發: when it was reposted from 成效 (NULL = never) */
  repostedAt: integer('reposted_at'),
  /** 腳本發文 (Dcard) only: these sites want a title and a board */
  title: text('title').notNull().default(''),
  board: text('board').notNull().default(''),
});

// 腳本發文 (lib/script-*.ts): browser profiles, which account is signed in where, and who holds which post.
export const scriptProfiles = sqliteTable('script_profiles', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerId: text('owner_id').notNull(),
  name: text('name').notNull(),
  /** SHA-256 of the 連線碼; NULL = revoked */
  tokenHash: text('token_hash'),
  lastSeenAt: integer('last_seen_at'),
  createdAt: integer('created_at').notNull(),
});

export const scriptAccounts = sqliteTable('script_accounts', {
  accountId: integer('account_id').primaryKey(),
  profileId: integer('profile_id').notNull(),
});

export const scriptJobs = sqliteTable('script_jobs', {
  postId: integer('post_id').primaryKey(),
  profileId: integer('profile_id').notNull(),
  /** changes on every claim, so an old tab cannot report on a post that was sent out again */
  claim: text('claim').notNull(),
  stage: text('stage').notNull(),
  claimedAt: integer('claimed_at').notNull(),
  beatAt: integer('beat_at').notNull(),
});

export const media = sqliteTable('media', {
  name: text('name').primaryKey(),
  ownerId: text('owner_id').notNull(),
  createdAt: integer('created_at').notNull(),
  duration: real('duration'),
});

// 自動回覆: rules (per account, optionally one post), the log of every comment a rule handled, and every comment read.
export const autoReplyRules = sqliteTable('auto_reply_rules', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerId: text('owner_id').notNull(),
  accountId: integer('account_id').notNull(),
  // stored as 1 / 0; Drizzle turns it into true / false
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  keywords: stringList('keywords').notNull().default([]),
  replies: stringList('replies').notNull().default([]),
  dmText: text('dm_text').notNull().default(''),
  oncePerUser: integer('once_per_user', { mode: 'boolean' }).notNull().default(true),
  lastError: text('last_error'),
  /** Only comments made after this are answered (set again when the rule is switched back on). */
  activeSince: integer('active_since').notNull(),
  createdAt: integer('created_at').notNull(),
  /** A rule for one post (made from the composer): scheduled_posts.id; null = every recent post. */
  postId: integer('post_id'),
});

export type ReplyStatus = 'pending' | 'skipped' | 'sent' | 'partial' | 'failed';

/** UNIQUE(rule_id, comment_id) in initDB: a comment is handled once per rule. */
export const autoReplyLog = sqliteTable('auto_reply_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ruleId: integer('rule_id').notNull(),
  commentId: text('comment_id').notNull(),
  commenter: text('commenter').notNull(),
  commentText: text('comment_text').notNull().default(''),
  status: text('status').$type<ReplyStatus>().notNull(),
  error: text('error'),
  createdAt: integer('created_at').notNull(),
});

/** PRIMARY KEY (account_id, comment_id) in initDB. */
export const seenComments = sqliteTable('seen_comments', {
  accountId: integer('account_id').notNull(),
  commentId: text('comment_id').notNull(),
  commentedAt: integer('commented_at').notNull(),
  seenAt: integer('seen_at').notNull(),
});

// 矩陣頁: a brand per row of matrix_brands, and what was saved for each of its platforms.
export const matrixBrands = sqliteTable('matrix_brands', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerId: text('owner_id').notNull(),
  name: text('name').notNull(),
  createdAt: integer('created_at').notNull(),
});

/** PRIMARY KEY (brand_id, name) in initDB; account_id is set to NULL when that PooPi account is removed. */
export const matrixEntries = sqliteTable('matrix_entries', {
  brandId: integer('brand_id').notNull(),
  name: text('name').notNull(),
  /** custom platforms only: their official link ('' for catalog rows) */
  link: text('link').notNull().default(''),
  custom: integer('custom', { mode: 'boolean' }).notNull().default(false),
  status: text('status').notNull().default('待確認'),
  handle: text('handle').notNull().default(''),
  url: text('url').notNull().default(''),
  accountId: integer('account_id'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

// 成效: one follower count per account per Taipei day (PRIMARY KEY (account_id, day)), and the numbers of each post we published.
export const accountFollowers = sqliteTable('account_followers', {
  accountId: integer('account_id').notNull(),
  day: text('day').notNull(),
  followers: integer('followers').notNull(),
  recordedAt: integer('recorded_at').notNull(),
}, t => [primaryKey({ columns: [t.accountId, t.day] })]);

export const postMetrics = sqliteTable('post_metrics', {
  postId: integer('post_id').primaryKey(),
  views: integer('views').notNull().default(0),
  likes: integer('likes').notNull().default(0),
  comments: integer('comments').notNull().default(0),
  shares: integer('shares').notNull().default(0),
  saves: integer('saves').notNull().default(0),
  fetchedAt: integer('fetched_at').notNull(),
});

/** Browsers that asked for push notifications; keys is the browser's JSON. */
export const pushSubscriptions = sqliteTable('push_subscriptions', {
  endpoint: text('endpoint').primaryKey(),
  ownerId: text('owner_id').notNull(),
  keys: text('keys').notNull(),
  createdAt: integer('created_at').notNull(),
});

// 收藏: other people's Threads posts kept to learn from, note, answer by hand, or turn into an own post.
export const savedPosts = sqliteTable('saved_posts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerId: text('owner_id').notNull(),
  url: text('url').notNull(),
  author: text('author').notNull().default(''),
  text: text('text').notNull().default(''),
  note: text('note').notNull().default(''),
  replyDraft: text('reply_draft').notNull().default(''),
  createdAt: integer('created_at').notNull(),
});

// 海巡: words ready to copy into a comment while reading Threads by hand (lib/snippets.ts)
export const snippets = sqliteTable('snippets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerId: text('owner_id').notNull(),
  accountId: integer('account_id').notNull(),
  topic: text('topic').notNull().default(''),
  text: text('text').notNull(),
  copies: integer('copies').notNull().default(0),
  copiedAt: integer('copied_at'),
  createdAt: integer('created_at').notNull(),
});

// 圖卡: an X post (+ replies) sent over by the XCard userscript; data = the carousel JSON (lib/cards.ts)
export const cards = sqliteTable('cards', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerId: text('owner_id').notNull(),
  sourceUrl: text('source_url').notNull().default(''),
  author: text('author').notNull().default(''),
  data: text('data').notNull(),
  status: text('status').$type<'new' | 'writing' | 'ready' | 'error'>().notNull().default('new'),
  error: text('error').notNull().default(''),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

// 內容庫 (lib/library*.ts): posts written ahead, tagged, and moved into scheduled_posts by the refill job.
export type LibraryStatus = 'ready' | 'hold';
export type ContentType = 'evergreen' | 'timely';
export const libraryItems = sqliteTable('library_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerId: text('owner_id').notNull(),
  /** which account it goes out on; NULL when that account was removed */
  accountId: integer('account_id'),
  /** the id in the imported file, e.g. POST-0001 */
  code: text('code').notNull().default(''),
  text: text('text').notNull(),
  /** normalized text, hashed: equal = the same post */
  textKey: text('text_key').notNull(),
  media: stringList('media').notNull().default([]),
  /** 接在底下的留言 (Threads), as in scheduled_posts */
  replies: stringList('replies').notNull().default([]),
  topic: text('topic').notNull().default(''),
  strategies: stringList('strategies').notNull().default([]),
  series: text('series').notNull().default(''),
  seriesNumber: integer('series_number'),
  emotion: text('emotion').notNull().default(''),
  contentType: text('content_type').$type<ContentType>().notNull().default('evergreen'),
  source: text('source').notNull().default(''),
  /** YYYY-MM-DD, Taipei */
  verifiedAt: text('verified_at').notNull().default(''),
  expiresAt: text('expires_at').notNull().default(''),
  status: text('status').$type<LibraryStatus>().notNull().default('ready'),
  /** why it is on hold, when the system put it there */
  problem: text('problem').notNull().default(''),
  /** scheduled_posts.id once it is in the queue */
  postId: integer('post_id'),
  /** the research material it was written from (library_materials.id) */
  materialId: integer('material_id'),
  /** 'import' | 'ai' */
  origin: text('origin').$type<'import' | 'ai'>().notNull().default('import'),
  /** what this post does with its material, in a few words (AI writing) */
  angle: text('angle').notNull().default(''),
  /** the 12 quality checks as JSON (lib/library-ai.ts → Checks); '' = never checked */
  checks: text('checks').notNull().default(''),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export type MaterialKind = 'github' | 'package' | 'doc' | 'knowledge' | 'person' | 'video' | 'book' | 'case' | 'interview' | 'revenue' | 'tool' | 'experience' | 'product';
// 研究素材庫 (lib/materials.ts): what posts are written from, so ideas do not come from nowhere.
export const libraryMaterials = sqliteTable('library_materials', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerId: text('owner_id').notNull(),
  kind: text('kind').$type<MaterialKind>().notNull().default('knowledge'),
  title: text('title').notNull(),
  url: text('url').notNull().default(''),
  notes: text('notes').notNull().default(''),
  topic: text('topic').notNull().default(''),
  contentType: text('content_type').$type<ContentType>().notNull().default('evergreen'),
  /** YYYY-MM-DD, Taipei */
  verifiedAt: text('verified_at').notNull().default(''),
  expiresAt: text('expires_at').notNull().default(''),
  /** '' | 'writing' | 'error' | 'done' — the last AI writing run */
  aiStatus: text('ai_status').notNull().default(''),
  /** what that run said (how many written, or why it failed) */
  aiNote: text('ai_note').notNull().default(''),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/** form = 發文形式: how a post is built (picture + covered answer…), as opposed to a strategy, how it is told */
export type TermKind = 'topic' | 'strategy' | 'series' | 'form';
/** UNIQUE(owner_id, kind, name) in initDB. */
export const libraryTerms = sqliteTable('library_terms', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerId: text('owner_id').notNull(),
  kind: text('kind').$type<TermKind>().notNull(),
  name: text('name').notNull(),
  note: text('note').notNull().default(''),
  createdAt: integer('created_at').notNull(),
});

/** 自動補貨 per account. No row = off. */
export const libraryRefill = sqliteTable('library_refill', {
  accountId: integer('account_id').primaryKey(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  perDay: integer('per_day').notNull().default(15),
  /** failures before this do not count toward stopping */
  enabledSince: integer('enabled_since').notNull().default(0),
  /** why it stopped itself */
  note: text('note').notNull().default(''),
});
