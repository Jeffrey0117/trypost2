'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Loader2 } from 'lucide-react';

export default function LoginPage() {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    const res = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    if (res.ok) router.push('/dashboard');
    else setError(res.status === 429 ? '嘗試太多次，稍後再試' : '密碼不對');
    setLoading(false);
  };

  return (
    <main className="brutal-login flex items-center justify-center">
      <section className="brutal-login__panel w-full max-w-sm p-8">
        <h1 className="brutal-login__title text-xl">Threads 排程</h1>
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="password" className="mb-2 block text-sm">密碼</label>
            <div className="brutal-password-field">
              <input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-3 py-2.5 pr-12" maxLength={1024} required />
              <button type="button" className="brutal-password-toggle" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? '隱藏密碼' : '顯示密碼'} aria-pressed={showPassword}>
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          {error && <p role="alert" aria-live="assertive" className="text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={loading} className="flex w-full items-center justify-center gap-2 py-2.5">{loading && <Loader2 className="h-4 w-4 animate-spin" />}登入</button>
        </form>
      </section>
    </main>
  );
}
