import { GOOGLE_PLAY_URL } from './PlayLink';

export function AppLink({ className = '', children = 'Get the app' }: { className?: string; children?: React.ReactNode }) {
  return <a className={`get-app ${className}`} href={GOOGLE_PLAY_URL} target="_blank" rel="noopener noreferrer">{children}<Icon name="external" size={18} /></a>;
}
export function AppInvite({ text }: { text: string }) {
  return <aside className="app-invite"><img className="app-icon" src="/drink2-logo.png" alt="" aria-hidden="true" /><div><strong>Better together, in DRINK2.</strong><p>{text}</p></div><AppLink /></aside>;
}
export function Icon({ name, size = 20 }: { name: 'orders' | 'top' | 'gallery' | 'plus' | 'close' | 'arrow' | 'external' | 'check' | 'camera'; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {name === 'orders' ? <><path d="M7 3h10l-1 8a4 4 0 0 1-8 0L7 3Zm5 12v6m-4 0h8M8 8h8" /></> : name === 'top' ? <><path d="M7 3h10v7a5 5 0 0 1-10 0V3Zm0 2H3v3a4 4 0 0 0 4 4m10-7h4v3a4 4 0 0 1-4 4m-5 3v6m-4 0h8" /></> : name === 'gallery' ? <><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="8" cy="9" r="1.5" /><path d="m4 18 6-6 4 4 3-3 4 4" /></> : name === 'plus' ? <path d="M12 5v14M5 12h14" /> : name === 'close' ? <path d="m6 6 12 12M6 18 18 6" /> : name === 'check' ? <path d="m5 12 4 4L19 6" /> : name === 'camera' ? <><path d="m8 5 2-2h4l2 2h4v15H4V5h4Z" /><circle cx="12" cy="12" r="4" /></> : name === 'external' ? <path d="M5 19 19 5M6 5h13v13" /> : <path d="M4 12h16m-6-6 6 6-6 6" />}
  </svg>;
}
