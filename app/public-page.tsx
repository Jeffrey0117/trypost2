import Link from 'next/link';
import { cookies } from 'next/headers';
import { BrandMark } from './dashboard/brand-mark';

// Shell for the pages anyone can read without signing in: the home page, the privacy policy and the terms.
export const APP_NAME = 'PooPi 撲比發文';

export async function PublicPage({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  // Signed in (the same cookie proxy.ts checks): the page stays readable, the button goes to the dashboard.
  const signedIn = Boolean((await cookies()).get('auth-token')?.value);
  return (
    <div className={`pub${wide ? ' pub--wide' : ''}`}>
      <header className="pub__head">
        <Link href="/" className="pub__brand"><BrandMark size={28} /><span>{APP_NAME}</span></Link>
        {signedIn
          ? <Link href="/dashboard" className="pub__login">進入後台 Dashboard</Link>
          : <Link href="/login" className="pub__login">登入 Sign in</Link>}
      </header>
      <main className="pub__main">{children}</main>
      <footer className="pub__foot">
        <Link href="/privacy">隱私權政策 Privacy Policy</Link>
        <Link href="/terms">服務條款 Terms of Service</Link>
      </footer>
    </div>
  );
}
