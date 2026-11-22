// Stayovers seen this session. They have their own Home card and never replace the party you were
// in as the "resume" target. Kept import-free so resume logic stays testable without SDKs.
const crashPads = new Set<string>();

export function rememberCrashPad(eventId: string) { crashPads.add(eventId); }
export function isKnownCrashPad(eventId: string) { return crashPads.has(eventId); }
