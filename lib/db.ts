import { DatabaseSync } from 'node:sqlite';
import { drizzle, type NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';
import path from 'path';
import fs from 'fs';

// turbopackIgnore: the build must not trace the live database folder (its .db-shm is locked while PooPi runs; 2026-12-08 a deploy died on it).
const dataDir = process.env.THREADS_DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), 'data');
const dbPath = path.join(/* turbopackIgnore: true */ dataDir, 'app.db');
fs.mkdirSync(dataDir, { recursive: true });
export const DATA_DIR = dataDir;

let db: DatabaseSync;
let isInitialized = false;

export function getDb(): DatabaseSync {
  if (!db) {
    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  }
  return db;
}

export function initDB() {
  if (isInitialized) return;
  const d = getDb();

  d.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tokens (
      id TEXT PRIMARY KEY,
      service TEXT NOT NULL,
      encrypted_token TEXT NOT NULL,
      expires_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      pillar TEXT NOT NULL,
      source_type TEXT NOT NULL,
      last_checked INTEGER,
      approved INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS content_pillars (
      slug TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      weight INTEGER NOT NULL DEFAULT 1,
      locale TEXT NOT NULL DEFAULT 'id',
      source_policy TEXT NOT NULL DEFAULT 'any',
      promo_eligible INTEGER NOT NULL DEFAULT 0,
      position INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS content_compositions (
      slug TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      locale TEXT NOT NULL DEFAULT 'id',
      post_type TEXT NOT NULL DEFAULT 'any',
      hook_rule TEXT NOT NULL,
      structure_rule TEXT NOT NULL,
      cta_rule TEXT NOT NULL,
      max_length INTEGER NOT NULL DEFAULT 500,
      mode TEXT NOT NULL DEFAULT 'standalone',
      hashtag_policy TEXT NOT NULL,
      source_link_policy TEXT NOT NULL,
      prompt_text TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS source_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id INTEGER NOT NULL,
      data TEXT NOT NULL,
      fetched_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS content_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      topic_hash TEXT NOT NULL,
      pillar TEXT NOT NULL,
      topic TEXT NOT NULL,
      link TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS source_reservations (
      source_url TEXT PRIMARY KEY,
      schedule_id INTEGER NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schedule (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slot_time INTEGER NOT NULL,
      pillar TEXT NOT NULL,
      post_type TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      UNIQUE(slot_time)
    );

    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      schedule_id INTEGER,
      content TEXT,
      replies TEXT,
      pillar TEXT,
      post_type TEXT,
      source_urls TEXT,
      quality_status TEXT,
      quality_reasons TEXT,
      threads_id TEXT,
      threads_url TEXT,
      status TEXT DEFAULT 'draft',
      created_at INTEGER NOT NULL,
      posted_at INTEGER,
      retry_count INTEGER DEFAULT 0,
      FOREIGN KEY (schedule_id) REFERENCES schedule(id)
    );

    CREATE TABLE IF NOT EXISTS metrics (
      post_id INTEGER PRIMARY KEY,
      views INTEGER DEFAULT 0,
      likes INTEGER DEFAULT 0,
      replies INTEGER DEFAULT 0,
      reposts INTEGER DEFAULT 0,
      quotes INTEGER DEFAULT 0,
      shares INTEGER DEFAULT 0,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (post_id) REFERENCES posts(id)
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      details TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_credentials (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      password_hash TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reply_targets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_type TEXT NOT NULL CHECK (target_type IN ('account', 'keyword', 'topic', 'community_bundle', 'free')),
      label TEXT NOT NULL,
      value TEXT,
      config_json TEXT NOT NULL DEFAULT '{}',
      enabled INTEGER NOT NULL DEFAULT 1,
      weight INTEGER NOT NULL DEFAULT 1,
      last_scanned_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reply_candidates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_id INTEGER,
      target_thread_id TEXT NOT NULL UNIQUE,
      root_thread_id TEXT,
      parent_reply_thread_id TEXT,
      target_username TEXT NOT NULL,
      target_permalink TEXT,
      target_text TEXT NOT NULL,
      target_topic_tag TEXT,
      target_posted_at INTEGER,
      target_type TEXT NOT NULL,
      target_query TEXT,
      discovered_at INTEGER NOT NULL,
      relevance_score INTEGER,
      selection_reason TEXT,
      risk_flags TEXT NOT NULL DEFAULT '[]',
      generated_reply TEXT,
      edited_reply TEXT,
      reply_language TEXT,
      reply_mechanism TEXT,
      reply_reason TEXT,
      quality_score INTEGER,
      quality_status TEXT,
      quality_reasons TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'discovered',
      reviewed_at INTEGER,
      scheduled_at INTEGER,
      publishing_started_at INTEGER,
      reply_thread_id TEXT,
      reply_permalink TEXT,
      published_at INTEGER,
      last_error TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (target_id) REFERENCES reply_targets(id)
    );

    CREATE TABLE IF NOT EXISTS reply_metrics (
      candidate_id INTEGER PRIMARY KEY,
      views INTEGER,
      likes INTEGER,
      replies INTEGER,
      reposts INTEGER,
      quotes INTEGER,
      shares INTEGER,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (candidate_id) REFERENCES reply_candidates(id)
    );

    CREATE TABLE IF NOT EXISTS reply_metric_snapshots (
      candidate_id INTEGER NOT NULL,
      checkpoint TEXT NOT NULL CHECK (checkpoint IN ('1h', '24h', '7d')),
      views INTEGER,
      likes INTEGER,
      replies INTEGER,
      reposts INTEGER,
      quotes INTEGER,
      shares INTEGER,
      captured_at INTEGER NOT NULL,
      PRIMARY KEY (candidate_id, checkpoint),
      FOREIGN KEY (candidate_id) REFERENCES reply_candidates(id)
    );

    CREATE INDEX IF NOT EXISTS idx_reply_candidates_status_time ON reply_candidates(status, scheduled_at, discovered_at);
    CREATE INDEX IF NOT EXISTS idx_reply_candidates_target_account ON reply_candidates(target_username, published_at);
    CREATE INDEX IF NOT EXISTS idx_reply_candidates_published_at ON reply_candidates(published_at);
    CREATE INDEX IF NOT EXISTS idx_reply_candidates_target_discovered ON reply_candidates(target_id, discovered_at);
    CREATE INDEX IF NOT EXISTS idx_reply_targets_enabled_weight ON reply_targets(enabled, weight);
  `);

  const legacyUsers = d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'").get() as { name: string } | undefined;
  if (legacyUsers) {
    const legacy = d.prepare('SELECT password_hash FROM users ORDER BY rowid LIMIT 1').get() as { password_hash: string } | undefined;
    if (legacy?.password_hash) d.prepare('INSERT OR IGNORE INTO admin_credentials (id, password_hash) VALUES (1, ?)').run(legacy.password_hash);
    d.exec('DROP TABLE users');
  }

  for (const migration of [
    'ALTER TABLE schedule ADD COLUMN retry_at INTEGER',
    'ALTER TABLE schedule ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE schedule ADD COLUMN last_error TEXT',
    'ALTER TABLE source_snapshots ADD COLUMN sha256 TEXT',
    'ALTER TABLE source_snapshots ADD COLUMN expires_at INTEGER',
    'ALTER TABLE posts ADD COLUMN reply_ids TEXT',
    'ALTER TABLE metrics ADD COLUMN quotes INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE metrics ADD COLUMN shares INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE metric_snapshots ADD COLUMN quotes INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE metric_snapshots ADD COLUMN shares INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE post_attributes ADD COLUMN topic_tag TEXT',
    'ALTER TABLE post_attributes ADD COLUMN composition_slug TEXT',
    'ALTER TABLE reply_candidates ADD COLUMN root_thread_id TEXT',
    'ALTER TABLE reply_candidates ADD COLUMN parent_reply_thread_id TEXT',
  ]) {
    try { d.exec(migration); } catch {}
  }

  d.exec(`
    CREATE TABLE IF NOT EXISTS source_health (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id INTEGER NOT NULL,
      checked_at INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('live', 'transient', 'dead', 'redirect', 'snapshot')),
      http_status INTEGER,
      content_bytes INTEGER,
      error_kind TEXT,
      FOREIGN KEY (source_id) REFERENCES sources(id)
    );
    CREATE INDEX IF NOT EXISTS idx_source_snapshots_fresh ON source_snapshots(source_id, expires_at DESC);
    CREATE INDEX IF NOT EXISTS idx_source_health_recent ON source_health(source_id, checked_at DESC);
    CREATE INDEX IF NOT EXISTS idx_content_history_link_time ON content_history(link, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_content_history_created_at ON content_history(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sources_pillar_approved ON sources(pillar, approved);
    CREATE INDEX IF NOT EXISTS idx_content_pillars_enabled_position ON content_pillars(enabled, position);
    CREATE INDEX IF NOT EXISTS idx_content_compositions_enabled_position ON content_compositions(enabled, position);
    CREATE INDEX IF NOT EXISTS idx_audit_log_action_time ON audit_log(action, created_at DESC);
    CREATE TABLE IF NOT EXISTS post_attributes (
      post_id INTEGER PRIMARY KEY,
      hook_mechanism TEXT,
      content_format TEXT,
      cta_mechanism TEXT,
      paragraph_count INTEGER,
      length_chars INTEGER,
      posting_hour INTEGER,
      promotion_flag INTEGER NOT NULL DEFAULT 0,
      source_domains TEXT,
      source_count INTEGER NOT NULL DEFAULT 0,
      source_claims TEXT,
      primary_source_url TEXT,
      topic_tag TEXT,
      FOREIGN KEY (post_id) REFERENCES posts(id)
    );
    CREATE TABLE IF NOT EXISTS metric_snapshots (
      post_id INTEGER NOT NULL,
      checkpoint TEXT NOT NULL CHECK (checkpoint IN ('1h', '24h', '7d')),
      views INTEGER NOT NULL DEFAULT 0,
      likes INTEGER NOT NULL DEFAULT 0,
      replies INTEGER NOT NULL DEFAULT 0,
      reposts INTEGER NOT NULL DEFAULT 0,
      quotes INTEGER NOT NULL DEFAULT 0,
      shares INTEGER NOT NULL DEFAULT 0,
      captured_at INTEGER NOT NULL,
      PRIMARY KEY (post_id, checkpoint),
      FOREIGN KEY (post_id) REFERENCES posts(id)
    );
    CREATE TABLE IF NOT EXISTS asset_plans (
      post_id INTEGER PRIMARY KEY,
      asset_type TEXT NOT NULL,
      rationale TEXT NOT NULL,
      alt_text_draft TEXT NOT NULL,
      topic_candidate TEXT,
      experiment_status TEXT NOT NULL DEFAULT 'planned',
      FOREIGN KEY (post_id) REFERENCES posts(id)
    );
  `);

  // ponytail: snapshots are transient fallback cache, so expired and identical entries have no retention value.
  d.prepare('DELETE FROM source_snapshots WHERE expires_at IS NOT NULL AND expires_at <= ?').run(Date.now());
  d.exec(`DELETE FROM source_snapshots
    WHERE sha256 IS NOT NULL AND id NOT IN (
      SELECT MIN(id) FROM source_snapshots WHERE sha256 IS NOT NULL GROUP BY source_id, sha256
    )`);
  d.exec('CREATE UNIQUE INDEX IF NOT EXISTS source_snapshots_one_hash ON source_snapshots(source_id, sha256) WHERE sha256 IS NOT NULL');

  // ponytail: keep the first active post; detached duplicates remain auditable but cannot be republished by a schedule.
  d.exec(`
    UPDATE posts SET schedule_id = NULL
    WHERE id IN (
      SELECT duplicate_post.id FROM posts duplicate_post
      JOIN (
        SELECT schedule_id, MIN(id) AS keep_id
        FROM posts
        WHERE schedule_id IS NOT NULL AND status IN ('scheduled', 'publishing', 'posted', 'posted_unverified', 'failed', 'publish_unknown')
        GROUP BY schedule_id HAVING COUNT(*) > 1
      ) duplicates ON duplicates.schedule_id = duplicate_post.schedule_id
      WHERE duplicate_post.id <> duplicates.keep_id
    );
    CREATE UNIQUE INDEX IF NOT EXISTS posts_one_active_per_schedule
      ON posts(schedule_id)
      WHERE schedule_id IS NOT NULL AND status IN ('scheduled', 'publishing', 'posted', 'posted_unverified', 'failed', 'publish_unknown');
  `);

  const defaultSettings: [string, string][] = [
    ['posts_per_day', '3'],
    ['active_hours_start', '8'],
    ['active_hours_end', '20'],
    ['active_days', JSON.stringify([1,2,3,4,5,6,0])],
    ['timezone', 'Asia/Taipei'],
    ['pillar_weights', JSON.stringify({ umkm: 25, ai: 20, github: 20, security: 15, 'ai-news-update': 10, 'programmer-quotes': 10 })],
    ['promo_ratio', '0.2'],
    ['promo_offer', 'konsultasi kebutuhan website'],
    ['promo_reason', 'agar pembaca tahu langkah perbaikan website yang paling prioritas'],
    ['ui_locale', 'id'],
    ['content_locale', 'id'],

    ['posting_mode', 'approval'],
    ['kill_switch', 'false'],
    ['content_agent_enabled', 'true'],
    ['hermes_provider', 'openai-compatible'],
    ['hermes_model', 'default'],
    ['hermes_profile', 'default'],
    ['source_snapshot_ttl_ms', '900000'],
    ['minimum_post_gap_minutes', '20'],
    ['reply_agent_enabled', 'false'],
    ['reply_posting_mode', 'approval'],
    ['reply_daily_max', '10'],
    ['reply_unique_accounts_daily_max', '10'],
    ['reply_per_account_daily_max', '1'],
    ['reply_account_policy', 'once'],
    ['reply_min_gap_minutes', '15'],
    ['reply_active_hours_start', '8'],
    ['reply_active_hours_end', '20'],
    ['reply_active_days', JSON.stringify([1,2,3,4,5,6,0])],
    ['reply_discovery_interval_minutes', '15'],
    ['reply_max_post_age_hours', '48'],
    ['reply_relevance_threshold', '80'],
    ['reply_language_mode', 'match_target'],
    ['reply_auto_score_threshold', '90'],
    ['reply_auto_mode_approved', 'false'],
  ];

  const insertStmt = d.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of defaultSettings) {
    insertStmt.run(key, value);
  }
  initPublishingTables(d);
  purgeDemoDataOnce(d);
  isInitialized = true;
}

function initPublishingTables(d: DatabaseSync): void {
  // v1 of threads_accounts had no owner. It never held data in production; rebuild it when empty.
  const cols = d.prepare("SELECT name FROM pragma_table_info('threads_accounts')").all() as { name: string }[];
  if (cols.length && !cols.some(c => c.name === 'owner_id')) {
    const rows = (d.prepare('SELECT count(*) c FROM threads_accounts').get() as { c: number }).c;
    if (rows > 0) throw new Error('threads_accounts 有舊資料沒有 owner_id，需要手動搬移');
    d.exec('DROP TABLE threads_accounts');
  }
  d.exec(`
    CREATE TABLE IF NOT EXISTS threads_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'threads',
      threads_user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      encrypted_token TEXT NOT NULL,
      expires_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(owner_id, platform, threads_user_id)
    );
    CREATE TABLE IF NOT EXISTS scheduled_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      text TEXT NOT NULL,
      scheduled_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled',
      threads_id TEXT,
      threads_url TEXT,
      error TEXT,
      attempted_at INTEGER,
      created_at INTEGER NOT NULL,
      posted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_scheduled_posts_due ON scheduled_posts(status, scheduled_at);
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      keys TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS seen_comments (
      account_id INTEGER NOT NULL,
      comment_id TEXT NOT NULL,
      commented_at INTEGER NOT NULL,
      seen_at INTEGER NOT NULL,
      PRIMARY KEY (account_id, comment_id)
    );
    CREATE TABLE IF NOT EXISTS auto_reply_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id TEXT NOT NULL,
      account_id INTEGER NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      keywords TEXT NOT NULL DEFAULT '[]',
      replies TEXT NOT NULL DEFAULT '[]',
      dm_text TEXT NOT NULL DEFAULT '',
      once_per_user INTEGER NOT NULL DEFAULT 1,
      last_error TEXT,
      active_since INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auto_reply_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_id INTEGER NOT NULL,
      comment_id TEXT NOT NULL,
      commenter TEXT NOT NULL,
      comment_text TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      error TEXT,
      created_at INTEGER NOT NULL,
      UNIQUE(rule_id, comment_id)
    );
    CREATE TABLE IF NOT EXISTS media (
      name TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);
  migrateAccountsAddPlatform(d);
  const accountCols = d.prepare("SELECT name FROM pragma_table_info('threads_accounts')").all() as { name: string }[];
  if (!accountCols.some(c => c.name === 'persona')) d.exec("ALTER TABLE threads_accounts ADD COLUMN persona TEXT NOT NULL DEFAULT ''");
  if (!accountCols.some(c => c.name === 'avatar_url')) d.exec("ALTER TABLE threads_accounts ADD COLUMN display_name TEXT NOT NULL DEFAULT ''; ALTER TABLE threads_accounts ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''");
  const mediaCols = d.prepare("SELECT name FROM pragma_table_info('media')").all() as { name: string }[];
  if (!mediaCols.some(c => c.name === 'duration')) d.exec('ALTER TABLE media ADD COLUMN duration REAL');
  const postCols = d.prepare("SELECT name FROM pragma_table_info('scheduled_posts')").all() as { name: string }[];
  if (!postCols.some(c => c.name === 'media')) d.exec("ALTER TABLE scheduled_posts ADD COLUMN media TEXT NOT NULL DEFAULT '[]'");
  // 'post' (feed / Reel / Threads) or 'story' (IG 限時動態)
  // 一天幾篇、幾點: "12:00,20:00"; empty = defaults
  // 成效: why insights can't be read (usually "needs 重新授權"); cleared on the next successful read / reconnect
  // An auto-reply rule can be for ONE post (set from the composer): post_id = scheduled_posts.id
  const ruleCols = d.prepare("SELECT name FROM pragma_table_info('auto_reply_rules')").all() as { name: string }[];
  if (!ruleCols.some(c => c.name === 'post_id')) d.exec('ALTER TABLE auto_reply_rules ADD COLUMN post_id INTEGER');
  if (!accountCols.some(c => c.name === 'stats_error')) d.exec("ALTER TABLE threads_accounts ADD COLUMN stats_error TEXT NOT NULL DEFAULT ''");
  d.exec(`
    CREATE TABLE IF NOT EXISTS account_followers (
      account_id INTEGER NOT NULL,
      day TEXT NOT NULL,
      followers INTEGER NOT NULL,
      recorded_at INTEGER NOT NULL,
      PRIMARY KEY (account_id, day)
    );
    CREATE TABLE IF NOT EXISTS post_metrics (
      post_id INTEGER PRIMARY KEY,
      views INTEGER NOT NULL DEFAULT 0,
      likes INTEGER NOT NULL DEFAULT 0,
      comments INTEGER NOT NULL DEFAULT 0,
      shares INTEGER NOT NULL DEFAULT 0,
      saves INTEGER NOT NULL DEFAULT 0,
      fetched_at INTEGER NOT NULL
    );
  `);
  if (!accountCols.some(c => c.name === 'post_slots')) d.exec("ALTER TABLE threads_accounts ADD COLUMN post_slots TEXT NOT NULL DEFAULT ''");
  // 每隔 N 分鐘 mode (0 = the daily 發文時段) and the hours it never posts in (minutes of day, Taipei; start == end = none)
  if (!accountCols.some(c => c.name === 'queue_gap')) d.exec('ALTER TABLE threads_accounts ADD COLUMN queue_gap INTEGER NOT NULL DEFAULT 0');
  if (!accountCols.some(c => c.name === 'quiet_start')) d.exec('ALTER TABLE threads_accounts ADD COLUMN quiet_start INTEGER NOT NULL DEFAULT 60');
  if (!accountCols.some(c => c.name === 'quiet_end')) d.exec('ALTER TABLE threads_accounts ADD COLUMN quiet_end INTEGER NOT NULL DEFAULT 480');
  // 排隊中: time comes from the account's 發文時段 and is re-flowed when those change (0 = a fixed time you picked)
  if (!postCols.some(c => c.name === 'queued')) d.exec('ALTER TABLE scheduled_posts ADD COLUMN queued INTEGER NOT NULL DEFAULT 0');
  if (!postCols.some(c => c.name === 'kind')) d.exec("ALTER TABLE scheduled_posts ADD COLUMN kind TEXT NOT NULL DEFAULT 'post'");
  // 串文: the author's own follow-up comments (JSON array, Threads only), and which one failed if any
  if (!postCols.some(c => c.name === 'replies')) d.exec("ALTER TABLE scheduled_posts ADD COLUMN replies TEXT NOT NULL DEFAULT '[]'");
  if (!postCols.some(c => c.name === 'reply_error')) d.exec('ALTER TABLE scheduled_posts ADD COLUMN reply_error TEXT');
  // When the final, irreversible publish request was sent (NULL = it never got that far, so a retry cannot double-post).
  if (!postCols.some(c => c.name === 'publish_sent_at')) d.exec('ALTER TABLE scheduled_posts ADD COLUMN publish_sent_at INTEGER');
  // 轉發 (成效 → 表現最好的): when we reposted it, so it is not sent twice
  if (!postCols.some(c => c.name === 'reposted_at')) d.exec('ALTER TABLE scheduled_posts ADD COLUMN reposted_at INTEGER');
  // 腳本發文 (lib/script-*.ts)
  if (!postCols.some(c => c.name === 'title')) d.exec("ALTER TABLE scheduled_posts ADD COLUMN title TEXT NOT NULL DEFAULT ''");
  if (!postCols.some(c => c.name === 'board')) d.exec("ALTER TABLE scheduled_posts ADD COLUMN board TEXT NOT NULL DEFAULT ''");
  d.exec(`
    CREATE TABLE IF NOT EXISTS script_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      token_hash TEXT UNIQUE,
      last_seen_at INTEGER,
      created_at INTEGER NOT NULL,
      UNIQUE(owner_id, name)
    );
    CREATE TABLE IF NOT EXISTS script_accounts (
      account_id INTEGER PRIMARY KEY,
      profile_id INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS script_jobs (
      post_id INTEGER PRIMARY KEY,
      profile_id INTEGER NOT NULL,
      claim TEXT NOT NULL,
      stage TEXT NOT NULL,
      claimed_at INTEGER NOT NULL,
      beat_at INTEGER NOT NULL
    );
  `);
  // 矩陣頁 (lib/matrix.ts)
  d.exec(`
    CREATE TABLE IF NOT EXISTS matrix_brands (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(owner_id, name)
    );
    CREATE TABLE IF NOT EXISTS matrix_entries (
      brand_id INTEGER NOT NULL REFERENCES matrix_brands(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      link TEXT NOT NULL DEFAULT '',
      custom INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT '待確認',
      handle TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      account_id INTEGER REFERENCES threads_accounts(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (brand_id, name)
    );
  `);
  // 收藏 (lib/saved-posts.ts)
  d.exec(`
    CREATE TABLE IF NOT EXISTS saved_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id TEXT NOT NULL,
      url TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      reply_draft TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      UNIQUE(owner_id, url)
    );
  `);
  // 海巡 (lib/snippets.ts)
  d.exec(`
    CREATE TABLE IF NOT EXISTS snippets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id TEXT NOT NULL,
      account_id INTEGER NOT NULL REFERENCES threads_accounts(id) ON DELETE CASCADE,
      topic TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL,
      copies INTEGER NOT NULL DEFAULT 0,
      copied_at INTEGER,
      created_at INTEGER NOT NULL,
      UNIQUE(account_id, text)
    );
  `);
  // 圖卡 (lib/cards.ts): X posts sent over by the XCard userscript, turned into carousels
  d.exec(`
    CREATE TABLE IF NOT EXISTS cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id TEXT NOT NULL,
      source_url TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT '',
      data TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new',
      error TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cards_owner ON cards(owner_id, created_at);
  `);
  // 內容庫 (lib/library*.ts)
  d.exec(`
    CREATE TABLE IF NOT EXISTS library_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id TEXT NOT NULL,
      account_id INTEGER REFERENCES threads_accounts(id) ON DELETE SET NULL,
      code TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL,
      text_key TEXT NOT NULL,
      media TEXT NOT NULL DEFAULT '[]',
      topic TEXT NOT NULL DEFAULT '',
      strategies TEXT NOT NULL DEFAULT '[]',
      series TEXT NOT NULL DEFAULT '',
      series_number INTEGER,
      emotion TEXT NOT NULL DEFAULT '',
      content_type TEXT NOT NULL DEFAULT 'evergreen',
      source TEXT NOT NULL DEFAULT '',
      verified_at TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ready',
      problem TEXT NOT NULL DEFAULT '',
      post_id INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_library_owner ON library_items(owner_id, text_key);
    CREATE INDEX IF NOT EXISTS idx_library_waiting ON library_items(account_id, status, post_id);
    CREATE TABLE IF NOT EXISTS library_terms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      UNIQUE(owner_id, kind, name)
    );
    CREATE TABLE IF NOT EXISTS library_refill (
      account_id INTEGER PRIMARY KEY REFERENCES threads_accounts(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 0,
      per_day INTEGER NOT NULL DEFAULT 15,
      enabled_since INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT ''
    );
  `);
  // 研究素材庫 (lib/materials.ts) + what AI writing adds to a library post (lib/library-ai.ts)
  d.exec(`
    CREATE TABLE IF NOT EXISTS library_materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'knowledge',
      title TEXT NOT NULL,
      url TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      topic TEXT NOT NULL DEFAULT '',
      content_type TEXT NOT NULL DEFAULT 'evergreen',
      verified_at TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL DEFAULT '',
      ai_status TEXT NOT NULL DEFAULT '',
      ai_note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_materials_owner ON library_materials(owner_id, id);
  `);
  const itemCols = d.prepare("SELECT name FROM pragma_table_info('library_items')").all() as { name: string }[];
  if (!itemCols.some(c => c.name === 'material_id')) {
    d.exec(`ALTER TABLE library_items ADD COLUMN material_id INTEGER;
      ALTER TABLE library_items ADD COLUMN origin TEXT NOT NULL DEFAULT 'import';
      ALTER TABLE library_items ADD COLUMN angle TEXT NOT NULL DEFAULT '';
      ALTER TABLE library_items ADD COLUMN checks TEXT NOT NULL DEFAULT ''`);
  }
  if (!itemCols.some(c => c.name === 'replies')) d.exec("ALTER TABLE library_items ADD COLUMN replies TEXT NOT NULL DEFAULT '[]'");
}

// threads_accounts now also holds Instagram accounts (threads_user_id = the platform's user id).
// The uniqueness key must include the platform, which SQLite can only change by rebuilding the table; ids are kept.
function migrateAccountsAddPlatform(d: DatabaseSync): void {
  const cols = d.prepare("SELECT name FROM pragma_table_info('threads_accounts')").all() as { name: string }[];
  if (cols.some(c => c.name === 'platform')) return;
  d.exec('BEGIN');
  try {
    d.exec(`
    CREATE TABLE threads_accounts_v3 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'threads',
      threads_user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      encrypted_token TEXT NOT NULL,
      expires_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(owner_id, platform, threads_user_id)
    );
    INSERT INTO threads_accounts_v3 (id, owner_id, platform, threads_user_id, username, encrypted_token, expires_at, created_at, updated_at)
      SELECT id, owner_id, 'threads', threads_user_id, username, encrypted_token, expires_at, created_at, updated_at FROM threads_accounts;
    DROP TABLE threads_accounts;
    ALTER TABLE threads_accounts_v3 RENAME TO threads_accounts;
  `);
    d.exec('COMMIT');
  } catch (error) {
    d.exec('ROLLBACK');
    throw error;
  }
}

// The upstream project shipped sample topics, writing styles and auto-generated slots. They are not the owner's data.
function purgeDemoDataOnce(d: DatabaseSync): void {
  const done = d.prepare("SELECT value FROM settings WHERE key = 'demo_data_purged'").get() as { value: string } | undefined;
  if (done) return;
  d.exec("DELETE FROM content_pillars; DELETE FROM content_compositions; DELETE FROM schedule WHERE NOT EXISTS (SELECT 1 FROM posts WHERE posts.schedule_id = schedule.id);");
  d.prepare("INSERT INTO settings (key, value) VALUES ('demo_data_purged', '1')").run();
}

export function getSetting(key: string): string | null {
  const d = getDb();
  const row = d.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | null;
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  const d = getDb();
  d.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value);
}

export function getAllSettings(): Record<string, string> {
  const d = getDb();
  const rows = d.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  return Object.fromEntries(rows.map((r: {key: string; value: string}) => [r.key, r.value]));
}

export function logAudit(action: string, details?: string, database?: DatabaseSync): void {
  const d = database ?? getDb();
  d.prepare('INSERT INTO audit_log (action, details, created_at) VALUES (?, ?, ?)')
    .run(action, details ?? null, Date.now());
}

export default getDb;

// Drizzle 用同一條連線: 改成 Drizzle 的模組 (目前是排程發文 lib/manual-posts.ts) 和還在手寫 SQL 的模組共用一個資料庫。
let orm: NodeSQLiteDatabase | undefined;
export function getOrm(): NodeSQLiteDatabase {
  if (!orm) orm = drizzle({ client: getDb() });
  return orm;
}
