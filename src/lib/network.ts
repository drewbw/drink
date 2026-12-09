const nativeFetch = globalThis.fetch.bind(globalThis);

export function withTimeout<T>(work: PromiseLike<T>, milliseconds = 15_000, message = 'The connection took too long. Please try again.'): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), milliseconds);
    Promise.resolve(work).then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

export function isNetworkFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /network request failed|failed to fetch|fetch failed|load failed|network.*lost|timed?\s*out|connection took too long/i.test(message);
}

/**
 * How long an upload of this size may take. A fixed 45 s cut off any large file on a slow uplink (25 MB needs
 * 4.4 Mbps), and the retry then sent every byte again. Allows for 1 Mbps on top of the base wait.
 */
export const uploadDeadline = (bytes: number) => 45_000 + Math.ceil(Math.max(0, bytes) / 125);
function bodyBytes(body: unknown) {
  const value = body as { byteLength?: unknown; size?: unknown } | null | undefined;
  const bytes = typeof value?.byteLength === 'number' ? value.byteLength : typeof value?.size === 'number' ? value.size : 0;
  return Number.isFinite(bytes) ? bytes : 0;
}

/** One deadline covers retries AND the response body. Abort also releases native connections. */
export const reliableFetch: typeof globalThis.fetch = async (input, init) => {
  const request = typeof input === 'string' || input instanceof URL ? null : input;
  const url = request?.url ?? String(input);
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
  const safe = method === 'GET' || method === 'HEAD';
  // The AI bar scan reads a whole shelf in one model call (a packed one can take a minute or more).
  const timeout = /\/functions\/v1\/scan-bar-stock\b/.test(url) ? 140_000
    : /\/storage\/v1\/object\//.test(url) && !safe ? uploadDeadline(bodyBytes(init?.body)) : 12_000;
  const controller = new AbortController();
  const callerSignal = init?.signal ?? request?.signal;
  let timer: ReturnType<typeof setTimeout>;
  let abortListener: () => void;
  const aborted = new Promise<never>((_, reject) => {
    abortListener = () => {
      controller.abort();
      const error = new Error(callerSignal?.aborted ? 'Request cancelled.' : 'The connection took too long. Please try again.');
      error.name = 'AbortError';
      reject(error);
    };
    callerSignal?.addEventListener('abort', abortListener, { once: true });
    timer = setTimeout(abortListener, timeout);
    if (callerSignal?.aborted) abortListener();
  });
  const perform = async () => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        if (controller.signal.aborted) { const error = new Error('Request cancelled.'); error.name = 'AbortError'; throw error; }
        const response = await nativeFetch(input, { ...init, signal: controller.signal });
        if (safe && attempt === 0 && [502, 503, 504, 520].includes(response.status)) {
          await response.arrayBuffer();
          await new Promise((resolve) => setTimeout(resolve, 300));
          continue;
        }
        // Supabase reads bodies after fetch resolves; buffer API JSON inside the same deadline.
        if ((/\/(rest|auth|functions)\/v1\//.test(url) || response.headers.get('content-type')?.includes('application/json')) && method !== 'HEAD' && ![204, 205, 304].includes(response.status)) {
          const body = await response.text();
          return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
        }
        return response;
      } catch (error) {
        if (controller.signal.aborted || !safe || attempt >= 1 || !isNetworkFailure(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  };
  try {
    return await Promise.race([aborted, perform()]);
  } finally {
    clearTimeout(timer!);
    callerSignal?.removeEventListener('abort', abortListener!);
  }
};
