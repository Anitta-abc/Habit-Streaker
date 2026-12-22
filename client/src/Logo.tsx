import { useId } from 'react';

/**
 * Bluestreak mark: a check (habit done) with a spark (the streak keeps going),
 * on a blue rounded square. `light` is for use on blue backgrounds.
 */
export function LogoMark({ size = 34, light = false }: { size?: number; light?: boolean }) {
  const gradientId = useId();
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#60a5fa" />
          <stop offset="0.55" stopColor="#2563eb" />
          <stop offset="1" stopColor="#1e3a8a" />
        </linearGradient>
      </defs>
      {light
        ? <rect x="0.75" y="0.75" width="46.5" height="46.5" rx="13" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.4)" strokeWidth="1.5" />
        : <rect width="48" height="48" rx="13" fill={`url(#${gradientId})`} />}
      <path d="M12.5 25.5 20 33 35.5 16.5" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M38 5.5 39.5 9.5 43.5 11 39.5 12.5 38 16.5 36.5 12.5 32.5 11 36.5 9.5Z" fill={light ? '#fff' : '#bfdbfe'} />
    </svg>
  );
}

/** Mark + wordmark, used in the sidebar and on the sign-in screen. */
export function Brand({ light = false, className = '' }: { light?: boolean; className?: string }) {
  return (
    <div className={`brand ${light ? 'light' : ''} ${className}`.trim()}>
      <LogoMark light={light} />
      <span className="wordmark">Blue<span>streak</span></span>
    </div>
  );
}
