// Drizzle 的表定義: 排程發文用到的三張表。表本身還是 lib/db.ts 的 initDB 建的 (CREATE TABLE + 補欄位),
// 這裡只告訴 Drizzle 欄位長怎樣, 讓查詢有型別。欄位要跟 initDB 一致; 其他表還在用手寫 SQL。
import { customType, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { PostKind } from './post-media';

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
  platform: text('platform').$type<'threads' | 'instagram' | 'youtube'>().notNull().default('threads'),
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
});

export const media = sqliteTable('media', {
  name: text('name').primaryKey(),
  ownerId: text('owner_id').notNull(),
  createdAt: integer('created_at').notNull(),
  duration: real('duration'),
});
