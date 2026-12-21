const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
// Keep the current phone preview separate from the old Expo Go history/cache entry.
// --fresh-address serves the same preview on a second port: Expo Go keeps a copy of a non-development bundle per
// address, and a new address is the reliable way to make it fetch the current one.
const port = process.argv.includes('--fresh-address') ? 8085 : 8083;
const audit = process.argv.includes('--motion-audit') || process.argv.includes('--audit');
const clear = process.argv.includes('--clear');
const performance = process.argv.includes('--performance');
const previewCheck = process.argv.includes('--preview-check');
// Shows the "temporarily unavailable" page (src/components/ServiceUnavailable) on launch. Development builds only.
const previewUnavailable = process.argv.includes('--unavailable');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const addresses = Object.entries(os.networkInterfaces()).flatMap(([name, entries]) =>
    (entries || []).filter((entry) => entry.family === 'IPv4' && !entry.internal &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address))
      .map((entry) => ({ name, address: entry.address })));
  const preferred = addresses.filter((entry) => /wi-?fi|wireless/i.test(entry.name));
  const candidates = preferred.length ? preferred : addresses;
  const host = process.env.REACT_NATIVE_PACKAGER_HOSTNAME ||
    (candidates.length === 1 ? candidates[0].address : null);
  if (!host || !net.isIPv4(host)) throw new Error('Set REACT_NATIVE_PACKAGER_HOSTNAME to this computer\'s Wi-Fi IPv4 address.');
  await new Promise((resolve, reject) => {
    const check = net.createConnection({ host: '127.0.0.1', port });
    check.setTimeout(2000);
    check.once('connect', () => {
      check.destroy();
      reject(new Error(`Port ${port} is already in use. No existing server was stopped.`));
    });
    check.once('timeout', () => { check.destroy(); reject(new Error(`Could not check port ${port}.`)); });
    check.once('error', (error) => error.code === 'ECONNREFUSED' ? resolve() : reject(error));
  });

  const env = { ...process.env, REACT_NATIVE_PACKAGER_HOSTNAME: host };
  // Use the existing project network CA; certificate verification stays enabled.
  const ca = path.join(root, 'assets', 'certs', 'streamline3-ubt-root.pem');
  if (!env.NODE_EXTRA_CA_CERTS && fs.existsSync(ca)) env.NODE_EXTRA_CA_CERTS = ca;
  delete env.EXPO_OFFLINE;
  delete env.EXPO_PUBLIC_PREVIEW_REVISION;
  delete env.EXPO_PUBLIC_PREVIEW_HOST;
  if (previewUnavailable) env.EXPO_PUBLIC_PREVIEW_UNAVAILABLE = '1';
  else delete env.EXPO_PUBLIC_PREVIEW_UNAVAILABLE;
  if (previewCheck) {
    if (performance) throw new Error('The startup marker requires live development mode.');
    env.EXPO_PUBLIC_PREVIEW_REVISION = 'LIVE-B-20261106';
    env.EXPO_PUBLIC_PREVIEW_HOST = `${host}:${port}`;
  }
  if (audit) {
    env.EXPO_PUBLIC_MOTION_AUDIT = '1';
    env.EXPO_PUBLIC_MOTION_AUDIT_HOST = `${host}:${port}`;
  } else {
    delete env.EXPO_PUBLIC_MOTION_AUDIT;
    delete env.EXPO_PUBLIC_MOTION_AUDIT_HOST;
  }
  fs.mkdirSync(path.join(root, '.expo'), { recursive: true });
  const stdout = fs.openSync(path.join(root, '.expo', 'metro-phone.out.log'), 'w');
  const stderr = fs.openSync(path.join(root, '.expo', 'metro-phone.err.log'), 'w');
  const child = spawn(process.execPath, [path.join(root, 'node_modules', 'expo', 'bin', 'cli'),
    'start', '--go', '--lan', ...(performance ? ['--no-dev', '--minify'] : []), '--port', String(port), '--max-workers', '2', ...(clear ? ['--clear'] : [])],
  { cwd: root, env, detached: true, windowsHide: true, stdio: ['ignore', stdout, stderr] });
  child.once('error', (error) => { console.error(error.message); process.exitCode = 1; });
  let exited = false;
  child.once('exit', () => { exited = true; });
  child.unref();
  fs.closeSync(stdout); fs.closeSync(stderr);
  console.log(`Starting Expo Go ${performance ? 'performance' : 'live'} preview (PID ${child.pid}, motion audit ${audit ? 'enabled' : 'disabled'}). Logs: .expo/metro-phone.*.log`);
  for (let attempt = 0; attempt < 120; attempt++) {
    if (exited) throw new Error('Expo exited during startup. Inspect .expo/metro-phone.err.log.');
    try {
      const response = await fetch(`http://${host}:${port}/status`, { signal: AbortSignal.timeout(1500) });
      if (response.ok && (await response.text()).includes('packager-status:running')) {
        const manifest = await fetch(`http://${host}:${port}`, {
          headers: { accept: 'application/expo+json', 'expo-platform': 'android' },
          signal: AbortSignal.timeout(15000),
        });
        const data = await manifest.json();
        if (!manifest.ok || !data.launchAsset?.url) throw new Error(data.error || `Manifest HTTP ${manifest.status}`);
        const bundleUrl = new URL(data.launchAsset.url);
        if (bundleUrl.searchParams.get('dev') !== String(!performance)) throw new Error('Expo manifest returned the wrong JavaScript mode.');
        if (previewCheck) {
          const receipt = await fetch(`http://${host}:${port}/_drink2/preview-ready`, { signal: AbortSignal.timeout(4000) });
          if (receipt.status !== 405) throw new Error('Preview receipt endpoint is not active.');
        }
        if (audit) {
          const probe = await fetch(`http://${host}:${port}/_drink2/motion-frames`, { signal: AbortSignal.timeout(4000) });
          if (probe.status !== 405) throw new Error(`Motion audit receiver is not active (HTTP ${probe.status}).`);
        }
        if (clear) {
          console.log('Verifying the Android bundle against this checkout...');
          const verified = await require('./verify-expo-preview.cjs').verifyExpoPreview(root, `http://${host}:${port}`);
          console.log(`Verified ${verified.sources.length} current source files; Android bundle ${verified.bundleBytes} bytes.`);
        }
        console.log(`Ready: exp://${host}:${port} (Android manifest HTTP ${manifest.status})`);
        console.log('Open in Expo Go on the same Wi-Fi. This process keeps running after this command exits.');
        return;
      }
    } catch (error) {
      if (attempt === 119) throw error;
    }
    if (attempt > 0 && attempt % 20 === 0) console.log('Still starting Metro...');
    await pause(1000);
  }
  throw new Error('Expo did not become ready. Inspect .expo/metro-phone.err.log.');
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
