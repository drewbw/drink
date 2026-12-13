const fs = require('node:fs');
const path = require('node:path');

module.exports = function motionAuditMiddleware(next, root) {
  const destination = path.join(root, '.codex-audit', 's25-motion-frames.jsonl');
  // `done` goes on down the chain: Metro calls it for a URL it does not serve, and without it that request took the
  // whole preview server down.
  return (req, res, done) => {
    if (req.url !== '/_drink2/motion-frames' || process.env.EXPO_PUBLIC_MOTION_AUDIT !== '1') return next(req, res, done);
    if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
    let body = '', oversized = false;
    req.on('data', (chunk) => { if (body.length + chunk.length > 8192) oversized = true; else body += chunk; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        if (!oversized && data.type === 'connection' && ['ui-thread', 'compatibility'].includes(data.driver) && typeof data.reduced === 'boolean' && data.revision === 's25-check-2') {
          const connectionPath = path.join(root, '.codex-audit', 's25-motion-connections.jsonl');
          fs.mkdirSync(path.dirname(connectionPath), { recursive: true });
          if (fs.existsSync(connectionPath) && fs.statSync(connectionPath).size > 1_000_000) fs.writeFileSync(connectionPath, '');
          fs.appendFileSync(connectionPath, JSON.stringify({ receivedAt: new Date().toISOString(), driver: data.driver, reduced: data.reduced, revision: data.revision }) + '\n');
          res.statusCode = 204; return res.end();
        }
        if (!oversized && data.type === 'meter' && typeof data.screen === 'string' && data.screen.length <= 40 && ['frames', 'medianMs', 'p95Ms', 'maxMs', 'missed', 'loops'].every((key) => typeof data[key] === 'number' && Number.isFinite(data[key]) && data[key] >= 0 && data[key] <= 100_000)) {
          const meterPath = path.join(root, '.codex-audit', 's25-frame-meter.jsonl');
          fs.mkdirSync(path.dirname(meterPath), { recursive: true });
          if (fs.existsSync(meterPath) && fs.statSync(meterPath).size > 2_000_000) fs.writeFileSync(meterPath, '');
          fs.appendFileSync(meterPath, JSON.stringify({ receivedAt: new Date().toISOString(), screen: data.screen, frames: data.frames, medianMs: data.medianMs, p95Ms: data.p95Ms, maxMs: data.maxMs, missed: data.missed, loops: data.loops, ...Object.fromEntries(['jsLag', 'bottleMs', 'bottleDraws', 'bottlesSeen', 'bottleFails'].filter((key) => typeof data[key] === 'number' && Number.isFinite(data[key])).map((key) => [key, data[key]])) }) + '\n');
          res.statusCode = 204; return res.end();
        }
        if (oversized || !['opening', 'closing'].includes(data.phase) || !Array.isArray(data.intervals) || data.intervals.length < 1 || data.intervals.length > 240 || !data.intervals.every(value => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 10_000)) throw Error('Invalid frame report');
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        if (fs.existsSync(destination) && fs.statSync(destination).size > 1_000_000) fs.writeFileSync(destination, '');
        fs.appendFileSync(destination, JSON.stringify({ receivedAt: new Date().toISOString(), phase: data.phase, intervals: data.intervals }) + '\n');
        res.statusCode = 204; res.end();
      } catch { res.statusCode = 400; res.end(); }
    });
  };
};
