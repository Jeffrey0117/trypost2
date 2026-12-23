import * as cron from 'node-cron';
import type { ScheduledTask } from 'node-cron';
import { getSetting, setSetting, logAudit } from './db';
import { publishDuePosts } from './manual-posts';
import { refreshExpiringTokens } from './accounts';
import { refreshAllProfiles } from './profiles';
import { runAutoReplies } from './auto-reply-runner';
import { refreshInsights } from './insights';
import { refillAll } from './library-refill';

// The timed jobs, started once per server (instrumentation.ts):
// - every minute: publish the posts whose time has come
// - every 3 minutes: auto-reply to comments
// - every 10 minutes: 內容庫自動補貨 (keeps the next two days filled)
// - hourly: follower counts and post numbers
// - daily 04:17: keep account tokens alive, refresh names and pictures
// 急停 (kill_switch) pauses publishing and auto-reply; the jobs keep running and check it each time.

const SCHEDULER_STARTED_KEY = '__threadsAutoPosterSchedulerStarted';
const DEFAULT_TIMEZONE = 'Asia/Taipei';

let cronJobs: ScheduledTask[] = [];

function timezone(): string {
  const stored = getSetting('timezone') || '';
  try {
    if (stored) { new Intl.DateTimeFormat('en-US', { timeZone: stored }); return stored; }
  } catch { /* not a real time zone: fall back */ }
  return DEFAULT_TIMEZONE;
}

export function ensureSchedulerRunning() {
  if (cronJobs.length === 0) startScheduler();
}

export function startScheduler() {
  const runtime = globalThis as typeof globalThis & { [SCHEDULER_STARTED_KEY]?: boolean };
  if (runtime[SCHEDULER_STARTED_KEY]) return;
  runtime[SCHEDULER_STARTED_KEY] = true;
  for (const job of cronJobs) job.stop();
  cronJobs = [];

  const tz = timezone();
  cronJobs.push(cron.schedule('* * * * *', () => { void publishDuePosts(); }, { timezone: tz }));
  void publishDuePosts();
  cronJobs.push(cron.schedule('17 4 * * *', () => { void refreshExpiringTokens().then(refreshAllProfiles); }, { timezone: tz }));
  void refreshExpiringTokens().then(refreshAllProfiles);
  // today's follower row is overwritten; each post's numbers refresh every 6 h
  cronJobs.push(cron.schedule('23 * * * *', () => { void refreshInsights(); }, { timezone: tz }));
  void refreshInsights();
  cronJobs.push(cron.schedule('*/3 * * * *', () => { if (getSetting('kill_switch') !== 'true') void runAutoReplies(); }, { timezone: tz }));
  cronJobs.push(cron.schedule('*/10 * * * *', () => { refillAll(); }, { timezone: tz }));
  refillAll();
  logAudit('scheduler_started', `timezone=${tz}`);
}

/** 急停 on/off. Returns the new state. */
export function toggleKillSwitch(): boolean {
  const next = getSetting('kill_switch') !== 'true';
  setSetting('kill_switch', String(next));
  logAudit('kill_switch', `set to ${next}`);
  return next;
}
