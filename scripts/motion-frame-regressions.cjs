const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { EventEmitter } = require('node:events');
const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/motionFrameReport.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: mod.exports, URL });
const { summarizeMotionFrames, localMotionAuditUrl } = mod.exports;
const report = summarizeMotionFrames({ phase: 'opening', intervals: Array(40).fill(1000 / 120) });
assert.ok(Math.abs(report.averageFps - 120) < .001);
assert.equal(report.framesOver120HzBudget, 0);
assert.equal(summarizeMotionFrames({ phase: 'closing', intervals: [8.33, 8.34, 8.33, 33.34] }).framesOver120HzBudget, 1);
assert.equal(summarizeMotionFrames({ phase: 'closing', intervals: [16.66, 16.67] }).framesOver120HzBudget, 2);
assert.equal(summarizeMotionFrames({ phase: 'opening', intervals: [NaN, Infinity, 0, -1] }), null);
assert.equal(localMotionAuditUrl('192.168.1.217:8081'), 'http://192.168.1.217:8081/_drink2/motion-frames');
assert.equal(localMotionAuditUrl('192.168.1.217:8083'), 'http://192.168.1.217:8083/_drink2/motion-frames');
assert.equal(localMotionAuditUrl('example.com:8083'), null);
for (const host of ['example.com:8081', '192.168.1.217:443', '192.168.1.217:8081@evil.com', 'not a URL']) assert.equal(localMotionAuditUrl(host), null);
console.log('PASS interval summaries distinguish 120 Hz cadence, missed frames and invalid samples');
console.log('PASS the probe sends reports only to the local Expo preview');

const root = fs.mkdtempSync(path.join(path.resolve('.codex-audit'), 'motion-receiver-'));
const oldAuditValue = process.env.EXPO_PUBLIC_MOTION_AUDIT;
const receive = require('./motion-audit-middleware.cjs')((req, res) => { res.statusCode = 404; res.end(); }, root);
function request(body, enabled = true) {
  process.env.EXPO_PUBLIC_MOTION_AUDIT = enabled ? '1' : '0';
  const req = new EventEmitter(); req.method = 'POST'; req.url = '/_drink2/motion-frames';
  let status;
  const res = { statusCode: 200, end() { status = this.statusCode; } };
  receive(req, res);
  req.emit('data', JSON.stringify(body)); req.emit('end');
  return status;
}
try {
  assert.equal(request({ phase: 'opening', intervals: [8.33, 8.34] }, false), 404);
  assert.equal(request({ phase: 'opening', intervals: [8.33, 8.34] }), 204);
  assert.equal(request({ phase: 'opening', intervals: [8.33, -1] }), 400);
  assert.equal(request({ phase: 'opening', intervals: Array(241).fill(8.33) }), 400);
  assert.equal(request({ type: 'connection', driver: 'ui-thread', reduced: false, revision: 's25-check-2' }), 204);
  assert.equal(request({ type: 'connection', driver: 'invalid', reduced: false, revision: 's25-check-2' }), 400);
  const connection = JSON.parse(fs.readFileSync(path.join(root, '.codex-audit', 's25-motion-connections.jsonl'), 'utf8'));
  assert.deepEqual(Object.keys(connection).sort(), ['driver', 'receivedAt', 'reduced', 'revision']);
  const record = JSON.parse(fs.readFileSync(path.join(root, '.codex-audit', 's25-motion-frames.jsonl'), 'utf8'));
  assert.deepEqual(Object.keys(record).sort(), ['intervals', 'phase', 'receivedAt']);
  console.log('PASS receiver rejects invalid reports and remains disabled outside the audit preview');
} finally {
  if (oldAuditValue === undefined) delete process.env.EXPO_PUBLIC_MOTION_AUDIT; else process.env.EXPO_PUBLIC_MOTION_AUDIT = oldAuditValue;
  fs.unlinkSync(path.join(root, '.codex-audit', 's25-motion-frames.jsonl'));
  fs.unlinkSync(path.join(root, '.codex-audit', 's25-motion-connections.jsonl'));
  fs.rmdirSync(path.join(root, '.codex-audit')); fs.rmdirSync(root);
}
const React = require('react');
const { create, act } = require('react-test-renderer');
global.IS_REACT_ACT_ENVIRONMENT = true;
(async () => {
  let tick, active = false;
  const sent = [];
  const exports = {};
  const dependencies = {
    react: React,
    'expo-constants': { __esModule: true, default: { expoConfig: { hostUri: '192.168.1.217:8081' } } },
    '../lib/motionFrameReport': mod.exports,
    'react-native-worklets': { scheduleOnRN: (callback, ...args) => callback(...args), scheduleOnUI: (callback, ...args) => callback(...args) },
    'react-native-reanimated': {
      useSharedValue: (initial) => React.useRef({ value: initial, modify(fn) { this.value = fn(this.value); } }).current,
      useFrameCallback: (callback) => { tick = callback; return React.useRef({ setActive(value) { active = value; } }).current; },
    },
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/ModalFrameProbe.tsx', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports, require: name => dependencies[name], URL, fetch: async (url, request) => { sent.push({ url, body: JSON.parse(request.body) }); } });
  const progress = { value: .5 };
  let tree;
  await act(async () => { tree = create(React.createElement(exports.ModalFrameProbe, { progress, phase: 'opening', enabled: true })); });
  assert.equal(active, true);
  for (let frame = 0; frame < 49; frame++) tick({ timestamp: 1000 + frame * 1000 / 120 });
  progress.value = 1; tick({ timestamp: 1000 + 49 * 1000 / 120 });
  assert.equal(sent.length, 1); assert.equal(active, false);
  assert.equal(sent[0].body.intervals.length, 49);
  assert.ok(Math.abs(summarizeMotionFrames(sent[0].body).averageFps - 120) < .001);
  await act(async () => tree.unmount()); assert.equal(sent.length, 1);
  progress.value = .5;
  await act(async () => { tree = create(React.createElement(exports.ModalFrameProbe, { progress, phase: 'closing', enabled: true })); });
  for (let frame = 0; frame < 16; frame++) tick({ timestamp: 2000 + frame * 1000 / 60 });
  await act(async () => tree.unmount());
  assert.equal(sent.length, 2); assert.equal(sent[1].body.phase, 'closing'); assert.equal(active, false);
  assert.ok(Math.abs(summarizeMotionFrames(sent[1].body).averageFps - 60) < .001);
  progress.value = .5;
  await act(async () => { tree = create(React.createElement(exports.ModalFrameProbe, { progress, phase: 'opening', enabled: true })); });
  tick({ timestamp: 3000 }); tick({ timestamp: 3008.33 });
  progress.value = 1; tick({ timestamp: 3208.33 });
  assert.equal(summarizeMotionFrames(sent.at(-1).body).framesOver120HzBudget, 1);
  assert.ok(summarizeMotionFrames(sent.at(-1).body).maxMs >= 199.99, 'a terminal frame stall must not disappear from the report');
  await act(async () => tree.unmount());
  console.log('PASS the UI probe reports one batch, stops when settled, and flushes a closing window before unmount');
  console.log('MOTION_FRAME_REGRESSIONS_OK 4 passed');
})().catch(error => { console.error(error); process.exit(1); });
