export default function Logo({ small }) {
  return (
    <span className="flex items-center gap-2.5">
      <svg viewBox="0 0 48 48" className={small ? 'h-8 w-8' : 'h-10 w-10'} fill="none" aria-hidden="true">
        <path d="M24 3L41 10.5V23.5C41 34.2 33.7 41.8 24 45C14.3 41.8 7 34.2 7 23.5V10.5L24 3Z" stroke="#F59E0B" strokeWidth="2.8" fill="#0B1120" />
        <polygon points="24,14.5 32.5,24 24,33.5 15.5,24" fill="#F59E0B" />
        <circle cx="24" cy="24" r="2.6" fill="#0F172A" />
      </svg>
      <span className="leading-none">
        <span className="block text-base font-extrabold tracking-tight" style={{ fontFamily: 'var(--font-display)' }}>STOREFRONT VAULT</span>
        <span className="text-[11px] font-semibold tracking-wider text-amber-700 dark:text-amber-400">UK SOVEREIGN CUSTODY</span>
      </span>
    </span>
  );
}
