// Test harness for our disposable emulator only; never selects a physical phone.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const adb = 'C:/Users/broad/AppData/Local/Android/Sdk/platform-tools/adb.exe';
const serial = 'emulator-5556';
const port = process.env.MOMENTS_EXPO_PORT ?? '8081';
const run = (...args) => execFileSync(adb, ['-s', serial, ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 20000 });
const [command, value] = process.argv.slice(2);
const decode = (text) => text.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&apos;/g, "'");
function dump() {
  run('shell', 'uiautomator', 'dump', '/sdcard/moments-window.xml');
  const xml = run('shell', 'cat', '/sdcard/moments-window.xml');
  fs.mkdirSync('.codex-audit', { recursive: true });
  fs.writeFileSync('.codex-audit/moments-window.xml', xml);
  return [...xml.matchAll(/<node\b([^>]+)>?/g)].map((match) => Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((attr) => [attr[1], decode(attr[2])])));
}
if (command === 'dump') console.log(JSON.stringify(dump().filter((node) => node.text || node['content-desc']).map((node) => ({ text: node.text, label: node['content-desc'], bounds: node.bounds })), null, 2));
else if (command === 'tap') {
  const nodes = dump();
  const area = (node) => { const b = node.bounds.match(/\d+/g).map(Number); return (b[2] - b[0]) * (b[3] - b[1]); };
  const node = nodes.filter((node) => node.text === value || node['content-desc'] === value).sort((a,b) => area(a)-area(b))[0];
  if (!node) throw Error('No visible test control matched: ' + value);
  const bounds = node.bounds.match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
  run('shell', 'input', 'tap', String(Math.floor((+bounds[1] + +bounds[3]) / 2)), String(Math.floor((+bounds[2] + +bounds[4]) / 2)));
  console.log('Tapped', value);
} else if (command === 'screenshot') {
  if (!/^[a-z0-9-]+$/.test(value)) throw Error('Invalid screenshot name');
  const file = path.resolve(`docs/qa/moments-${value}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, execFileSync(adb, ['-s', serial, 'exec-out', 'screencap', '-p'], { stdio: ['pipe', 'pipe', 'pipe'], timeout: 20000, maxBuffer: 16 * 1024 * 1024 }));
  console.log(file);
} else if (command === 'login') {
  const fixture = JSON.parse(fs.readFileSync('.codex-audit/moments-fixture.json', 'utf8'));
  const session = fixture.users[Number(value) || 0].session;
  const link = `drink2://auth/callback#access_token=${encodeURIComponent(session.access_token)}&refresh_token=${encodeURIComponent(session.refresh_token)}`;
  try { run('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', `'${link}'`, 'com.drink2.mobile'); }
  catch { throw Error('The disposable QA sign-in could not open. Session data was not logged.'); }
  console.log('Disposable QA sign-in opened');
} else if (command === 'open') {
  run('reverse', `tcp:${port}`, `tcp:${port}`);
  run('shell', 'pm', 'grant', 'com.drink2.mobile', 'android.permission.CAMERA');
  run('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', `exp+drink2://expo-development-client/?url=${encodeURIComponent(`http://127.0.0.1:${port}`)}`, 'com.drink2.mobile');
  console.log('Opened local development client');
} else throw Error('Use dump, tap, screenshot, login or open');
