const fs = require('node:fs');
const path = require('node:path');

module.exports = (next, root) => (req, res) => {
  const revision = process.env.EXPO_PUBLIC_PREVIEW_REVISION;
  if (!revision || req.url !== '/_drink2/preview-ready') return next(req, res);
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
  let body = '', oversized = false;
  req.on('data', (chunk) => { if (body.length + chunk.length > 512) oversized = true; else body += chunk; });
  req.on('end', () => {
    try {
      const data = JSON.parse(body);
      if (oversized || data.revision !== revision || !['opened', 'continued'].includes(data.phase)) throw Error('Invalid preview receipt');
      const file = path.join(root, '.codex-audit', 'preview-client-receipts.jsonl');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (fs.existsSync(file) && fs.statSync(file).size > 100000) fs.writeFileSync(file, '');
      fs.appendFileSync(file, JSON.stringify({ revision, phase: data.phase, receivedAt: new Date().toISOString() }) + '\n');
      res.statusCode = 204; res.end();
    } catch { res.statusCode = 400; res.end(); }
  });
};
