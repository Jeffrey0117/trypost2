import { ExternalLink } from 'lucide-react';
import { PlatformMark } from './channel-avatar';

// Where an account accepts a tester invite. Open in another window while logged in as that account.
export const INVITE_PAGES = [
  { platform: 'threads' as const, label: '接受 Threads 測試邀請', href: 'https://www.threads.com/settings/website_permissions' },
  { platform: 'instagram' as const, label: '接受 Instagram 測試邀請', href: 'https://www.instagram.com/accounts/manage_access/' },
];

export function InviteLinks() {
  return (
    <div className="invite-links">
      {INVITE_PAGES.map(page => (
        <a key={page.platform} href={page.href} target="_blank" rel="noopener noreferrer" className="invite-link">
          <PlatformMark platform={page.platform} size={16} />{page.label}<ExternalLink className="h-3.5 w-3.5" />
        </a>
      ))}
    </div>
  );
}
