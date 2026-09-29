import Link from "next/link";

export function MartiniIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 40 40">
      <path d="M6 10h28L20 25 6 10Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="2.5" />
      <path d="M20 25v8m-9 0h18" stroke="currentColor" strokeLinecap="round" strokeWidth="2.5" />
      <circle cx="25.5" cy="14" fill="currentColor" r="2.3" />
    </svg>
  );
}

export function Brand() {
  return (
    <Link aria-label="DRINK2 home" className="brand" href="/">
      <span className="brand-symbol"><MartiniIcon /></span>
      <span className="wordmark">DRINK2</span>
    </Link>
  );
}
