import * as webpush from 'web-push';
import { and, eq, sql } from 'drizzle-orm';
import { getOrm, getSetting, setSetting } from './db';
import { pushSubscriptions as s, threadsAccounts } from './schema';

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

/** The same browser signing in as someone else moves to them. */
export function saveSubscription(ownerId: string, sub: PushSubscriptionInput): void {
  getOrm().insert(s).values({ endpoint: sub.endpoint, ownerId, keys: JSON.stringify(sub.keys), createdAt: Date.now() })
    .onConflictDoUpdate({ target: s.endpoint, set: { ownerId: sql`excluded.owner_id`, keys: sql`excluded.keys` } })
    .run();
}

const ownSubscription = (ownerId: string, endpoint: string) => and(eq(s.endpoint, endpoint), eq(s.ownerId, ownerId));

export function removeSubscription(ownerId: string, endpoint: string): void {
  getOrm().delete(s).where(ownSubscription(ownerId, endpoint)).run();
}

export function hasSubscription(ownerId: string, endpoint: string): boolean {
  return Boolean(getOrm().select({ endpoint: s.endpoint }).from(s).where(ownSubscription(ownerId, endpoint)).get());
}

/** Best effort: never throws. Subscriptions the browser has dropped (404/410) are removed. */
export async function notifyOwner(ownerId: string, message: { title: string; body: string; url?: string }): Promise<void> {
  try {
    const rows = getOrm().select({ endpoint: s.endpoint, keys: s.keys }).from(s).where(eq(s.ownerId, ownerId)).all();
    if (rows.length === 0) return;
    const keys = vapidKeys();
    const subject = process.env.APP_PUBLIC_URL || 'https://localhost';
    const payload = JSON.stringify({ ...message, url: message.url || '/dashboard' });
    await Promise.all(rows.map(async row => {
      try {
        await webpush.sendNotification({ endpoint: row.endpoint, keys: JSON.parse(row.keys) }, payload, { vapidDetails: { subject, ...keys }, TTL: 24 * 3600 });
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) getOrm().delete(s).where(eq(s.endpoint, row.endpoint)).run();
      }
    }));
  } catch {
    // Notifications must never break publishing or auto-reply.
  }
}

/** Owner of an account (accounts carry owner_id). */
export function accountOwner(accountId: number): string | null {
  return getOrm().select({ ownerId: threadsAccounts.ownerId }).from(threadsAccounts).where(eq(threadsAccounts.id, accountId)).get()?.ownerId ?? null;
}
