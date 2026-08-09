/**
 * Supabase rejects with a PostgrestError — a plain `{ message, details, hint, code }` object, not an
 * Error subclass. Every `error instanceof Error` check therefore misses it, throws away the sentence
 * Postgres already wrote, and reports a connection problem instead of the real reason.
 */
export function errorText(error: unknown, fallback = 'Check your connection and try again.') {
  const source = error as { message?: unknown; details?: unknown; code?: unknown } | null | undefined;
  const message = typeof source?.message === 'string' ? source.message.trim() : '';
  const details = typeof source?.details === 'string' ? source.details.trim() : '';
  const text = message || details;
  if (!text) return fallback;
  if (text.includes('Could not find the function')) return 'This needs the latest database update.';
  if (text.includes('JSON object requested')) return fallback;
  // Network failures surface as a bare fetch error, which means nothing to the person holding it.
  if (/^(Network request failed|Failed to fetch|Load failed)$/i.test(text)) return fallback;
  return text;
}

/** True when the message came back from a specific check inside one of the database functions. */
export function errorSays(error: unknown, fragment: string) {
  return errorText(error, '').toLowerCase().includes(fragment.toLowerCase());
}
