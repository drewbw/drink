/** Retry temporary transport/server failures only; validation and account errors need user action. */
export function retryableMomentError(error: unknown) {
  const value = error as { status?: number; statusCode?: number | string; message?: string } | null;
  const status = Number(value?.status ?? value?.statusCode);
  return [408, 425, 429, 500, 502, 503, 504, 520, 522, 524].includes(status) || /network|failed to fetch|fetch failed|load failed|connection|timed?\s*out|took too long|response lost|temporarily unavailable|upload is incomplete/i.test(value?.message ?? String(error));
}
export async function retryMomentUpload<T>(work: () => Promise<T>, wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await work(); }
    catch (error) {
      if (attempt >= 2 || !retryableMomentError(error)) throw error;
      await wait(attempt === 0 ? 800 : 2000);
    }
  }
}
