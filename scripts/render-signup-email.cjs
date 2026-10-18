'use strict';

const fs = require('node:fs');
const RECIPIENT = 'wycherleydrew@gmail.com';
const escapeHtml = value => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const cleanText = (value, max) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/gu, ' ').trim().slice(0, max) : '';

function renderSignupEmail(job) {
  if (!job || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(job.id || '')) throw new Error('A signup job UUID is required');
  if (!['signup', 'test'].includes(job.kind)) throw new Error('Unknown signup job kind');
  if (job.to && job.to !== RECIPIENT) throw new Error('Signup alert recipient cannot change');
  if (!Number.isSafeInteger(job.total_users) || job.total_users < 0) throw new Error('Invalid registered-user count');
  const reference = 'DRINK2SIGNUP' + job.id.toLowerCase().replace(/-/g, '');
  if (job.reference && job.reference !== reference) throw new Error('Signup alert reference does not match its job');
  const name = cleanText(job.display_name, 120) || 'New user';
  const rawHandle = cleanText(job.handle, 80).replace(/^@+/, '');
  const handle = rawHandle ? '@' + rawHandle : 'Handle not set';
  const total = job.total_users.toLocaleString('en-NZ');
  const test = job.kind === 'test';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>drink2 — new signup</title></head>
<body style="margin:0;padding:0;background:#ffffff;color:#161615;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><td align="center" style="padding:32px 20px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:420px;border-collapse:collapse;text-align:left">
<tr><td colspan="2" style="padding:0 0 24px;border-bottom:1px solid #deded9"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-size:23px;font-weight:800;letter-spacing:-1.3px;line-height:1">drink2</td>
<td align="right" style="font-size:10px;font-weight:600;letter-spacing:1.4px;color:#7b7b76">${test ? 'TEST' : 'NEW SIGNUP'}</td>
</tr></table></td></tr>
<tr><td width="50%" valign="top" style="padding:28px 18px 26px 0">
<p style="margin:0 0 9px;font-size:54px;line-height:1;font-weight:500;letter-spacing:-2.5px">+1</p>
<p style="margin:0;font-size:10px;font-weight:600;letter-spacing:1.5px;color:#7b7b76">NEW USER</p>
</td><td width="50%" valign="top" style="padding:28px 0 26px 18px">
<p style="margin:0 0 9px;font-size:54px;line-height:1;font-weight:500;letter-spacing:-2.5px;overflow-wrap:anywhere">${total}</p>
<p style="margin:0;font-size:10px;font-weight:600;letter-spacing:1.5px;color:#7b7b76">TOTAL USERS</p>
</td></tr>
<tr><td colspan="2" style="border-top:1px solid #eeeee9;padding:23px 0 0">
<p style="margin:0 0 6px;font-size:21px;line-height:1.35;font-weight:600;letter-spacing:-.5px;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(name)}</p>
<p style="margin:0;font-size:14px;line-height:1.5;color:#7b7b76;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(handle)}</p>
${test ? '<p style="margin:22px 0 0;font-size:11px;line-height:1.5;color:#92928d">Preview only · no account created.</p>' : ''}
</td></tr></table>
</td></tr></table>
<div aria-hidden="true" style="display:none!important;max-height:0;max-width:0;overflow:hidden;font-size:0;line-height:0;mso-hide:all">${reference}</div>
</body></html>`;
  return { to: RECIPIENT, subject: `${test ? '[TEST] ' : ''}drink2 — ${name}`, payload: { mime_type: 'text/html', charset: 'UTF-8', body: { content: html } } };
}

module.exports = { renderSignupEmail };

if (require.main === module) {
  try {
    if (process.argv.length !== 4 || process.argv[2] !== '--input') throw new Error('Usage: node scripts/render-signup-email.cjs --input <job.json>');
    process.stdout.write(JSON.stringify(renderSignupEmail(JSON.parse(fs.readFileSync(process.argv[3], 'utf8').replace(/^\uFEFF/, '')))));
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}
