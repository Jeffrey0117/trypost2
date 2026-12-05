import * as webpush from 'web-push';
import { getDb, getSetting, setSetting } from './db';

// Browser push notifications: the owner opts in per browser, and gets told when something needs them
// (a post failed, auto-reply needs re-authorising). Keys are generated once and kept in settings.

function vapidKeys(): { publicKey: string; privateKey: string } {
  const stored = getSetting('vapid_keys');
  if (stored) return JSON.parse(stored);
  const keys = webpush.generateVAPIDKeys();
  setSetting('vapid_keys', JSON.stringify(keys));
  return keys;
}

export function pushPublicKey(): string {
  return vapidKeys().publicKey;
}

export interface PushSubscriptionInput { endpoint: string; keys: { p256dh: string; auth: string } }

export function parseSubscription(value: unknown): PushSubscriptionInput | null {
  const v = value as PushSubscriptionInput | null;
  if (!v || typeof v.endpoint !== 'string' || !/^https:\/\//.test(v.endpoint) || v.endpoint.length > 1000) return null;
  if (typeof v.keys?.p256dh !== 'string' || typeof v.keys?.auth !== 'string') return null;
  return { endpoint: v.endpoint, keys: { p256dh: v.keys.p256dh, auth: v.keys.auth } };
}

export function saveSubscription(ownerId: string, sub: PushSubscriptionInput): void {
  getDb().prepare(`INSERT INTO push_subscriptions (endpoint, owner_id, keys, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET owner_id = excluded.owner_id, keys = excluded.keys`).run(sub.endpoint, ownerId, JSON.stringify(sub.keys), Date.now());
}

export function removeSubscription(ownerId: string, endpoint: string): void {
  getDb().prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND owner_id = ?').run(endpoint, ownerId);
}

export function hasSubscription(ownerId: string, endpoint: string): boolean {
  return Boolean(getDb().prepare('SELECT 1 FROM push_subscriptions WHERE endpoint = ? AND owner_id = ?').get(endpoint, ownerId));
}

/** Best effort: never throws. Subscriptions the browser has dropped (404/410) are removed. */
export async function notifyOwner(ownerId: string, message: { title: string; body: string; url?: string }): Promise<void> {
  try {
    const rows = getDb().prepare('SELECT endpoint, keys FROM push_subscriptions WHERE owner_id = ?').all(ownerId) as { endpoint: string; keys: string }[];
    if (rows.length === 0) return;
    const keys = vapidKeys();
    const subject = process.env.APP_PUBLIC_URL || 'https://localhost';
    const payload = JSON.stringify({ ...message, url: message.url || '/dashboard' });
    await Promise.all(rows.map(async row => {
      try {
        await webpush.sendNotification({ endpoint: row.endpoint, keys: JSON.parse(row.keys) }, payload, { vapidDetails: { subject, ...keys }, TTL: 24 * 3600 });
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) getDb().prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(row.endpoint);
      }
    }));
  } catch {
    // Notifications must never break publishing or auto-reply.
  }
}

/** Owner of an account (accounts carry owner_id). */
export function accountOwner(accountId: number): string | null {
  const row = getDb().prepare('SELECT owner_id FROM threads_accounts WHERE id = ?').get(accountId) as { owner_id: string } | undefined;
  return row?.owner_id ?? null;
}
