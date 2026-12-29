/** @type {import('next').NextConfig} */
const isDevelopment = process.env.NODE_ENV === 'development';
// LetMeUse login SDK is loaded from its own origin and talks to its API.
const LETMEUSE = 'https://letmeuse.isnowfriend.com';
const scriptSource = `'self' 'unsafe-inline' ${LETMEUSE}${isDevelopment ? " 'unsafe-eval'" : ''}`;
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Content-Security-Policy', value: `default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; script-src ${scriptSource}; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' ${LETMEUSE}; font-src 'self' data:` },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
];

module.exports = {
  // Only the Docker image runs the standalone copy; `next start` never reads it.
  // Built next to a real ./data it also copies every uploaded picture and video (6.5 GB, 6 minutes).
  ...(process.env.BUILD_STANDALONE === '1' ? { output: 'standalone' } : {}),
  // a new value every build: open pages notice a deploy and reload (app/dashboard/auto-reload.tsx)
  env: { NEXT_PUBLIC_BUILD_STAMP: String(Date.now()) },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};
