// The app's mark: a paper plane (send) with a dot (scheduled). Same drawing as app/icon.svg, the favicon.
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#18181b" />
      <path d="M7 15.2 24.5 7.5 19.2 25l-3.6-7.6z" fill="#fff" />
      <path d="M15.6 17.4 24.5 7.5" stroke="#18181b" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="24.5" cy="24.5" r="3.2" fill="#f2a65a" />
    </svg>
  );
}
