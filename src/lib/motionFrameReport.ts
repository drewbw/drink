export type MotionFrameReport = { phase: 'opening' | 'closing'; intervals: number[] };

/** Frame intervals only. No account, media, captions, or device identifiers are collected. */
export function summarizeMotionFrames(report: MotionFrameReport) {
  const sorted = report.intervals.filter((value) => Number.isFinite(value) && value > 0 && value <= 10_000).slice(0, 240).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const elapsed = sorted.reduce((sum, value) => sum + value, 0);
  const median = sorted[Math.floor(sorted.length / 2)];
  return { phase: report.phase, samples: sorted.length, elapsedMs: elapsed, averageFps: 1000 * sorted.length / elapsed,
    medianMs: median, p95Ms: sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * .95) - 1)], maxMs: sorted.at(-1)!,
    framesOver120HzBudget: sorted.filter((value) => value > 12.5).length,
    framesOver60HzBudget: sorted.filter((value) => value > 25).length };
}

/** This audit is only sent to the local Expo preview, never to a hosted app backend. */
export function localMotionAuditUrl(hostUri?: string | null) {
  if (!hostUri) return null;
  try {
    const url = new URL(`http://${hostUri}`);
    const host = url.hostname;
    if (!['8081', '8083', '8085'].includes(url.port) || !(host === 'localhost' || host === '127.0.0.1' || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host))) return null;
    return `${url.origin}/_drink2/motion-frames`;
  } catch { return null; }
}
