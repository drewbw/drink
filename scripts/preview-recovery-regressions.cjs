const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const ts = require('typescript');
const React = require('react');
const { create, act } = require('react-test-renderer');
global.IS_REACT_ACT_ENVIRONMENT = true;

const root = fs.mkdtempSync(path.resolve('.codex-audit/preview-receiver-test-'));
const previous = process.env.EXPO_PUBLIC_PREVIEW_REVISION;
const receive = require('./preview-revision-middleware.cjs')((_req, res) => { res.statusCode = 404; res.end(); }, root);
function request(body, enabled = true) {
  if (enabled) process.env.EXPO_PUBLIC_PREVIEW_REVISION = 'test-preview'; else delete process.env.EXPO_PUBLIC_PREVIEW_REVISION;
  const req = new EventEmitter(); req.url = '/_drink2/preview-ready'; req.method = 'POST';
  const res = { statusCode: 200, end() {} }; receive(req, res);
  req.emit('data', JSON.stringify(body)); req.emit('end'); return res.statusCode;
}
try {
  assert.equal(request({ revision: 'test-preview', phase: 'opened' }, false), 404);
  assert.equal(request({ revision: 'old-preview', phase: 'opened' }), 400);
  assert.equal(request({ revision: 'test-preview', phase: 'unknown' }), 400);
  assert.equal(request({ revision: 'test-preview', phase: 'opened', extra: 'x'.repeat(600) }), 400);
  assert.equal(request({ revision: 'test-preview', phase: 'opened', account: 'must not be stored' }), 204);
  assert.equal(request({ revision: 'test-preview', phase: 'continued' }), 204);
  const receipts = fs.readFileSync(path.join(root, '.codex-audit/preview-client-receipts.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(receipts.map(row => row.phase), ['opened', 'continued']);
  assert.deepEqual(Object.keys(receipts[0]).sort(), ['phase', 'receivedAt', 'revision']);
  console.log('PASS preview receipts require the current revision, reject invalid data and store no identity fields');
} finally {
  if (previous === undefined) delete process.env.EXPO_PUBLIC_PREVIEW_REVISION; else process.env.EXPO_PUBLIC_PREVIEW_REVISION = previous;
  const file = path.join(root, '.codex-audit/preview-client-receipts.jsonl');
  if (fs.existsSync(file)) fs.unlinkSync(file);
  if (fs.existsSync(path.dirname(file))) fs.rmdirSync(path.dirname(file));
  fs.rmdirSync(root);
}

(async () => {
  const helper = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/motionFrameReport.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: helper.exports, URL });
  const calls = [], exports = {};
  const deps = { react: React, 'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': { Pressable: 'Pressable', View: 'View', Text: 'Text', StyleSheet: { create: value => value } },
    'expo-constants': { __esModule: true, default: { expoConfig: { hostUri: '192.168.1.217:8083' } } },
    '../lib/motionFrameReport': helper.exports };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/PreviewLaunchGate.tsx', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText,
    { exports, require: name => deps[name], process: { env: {} }, setTimeout, clearTimeout, AbortController,
      fetch: async (url, options) => { calls.push({ url, body: JSON.parse(options.body) }); return { status: 204 }; } });
  let tree; await act(async () => { tree = create(React.createElement(exports.PreviewLaunchGate, { revision: 'test-preview' }, React.createElement('AppContent'))); });
  assert.equal(tree.root.findAllByType('AppContent').length, 0);
  assert.ok(tree.root.findAllByType('Text').some(node => node.children.includes('LIVE PREVIEW B')));
  assert.equal(calls[0].url, 'http://192.168.1.217:8083/_drink2/preview-ready');
  await act(async () => tree.root.findByType('Pressable').props.onPress());
  assert.equal(tree.root.findAllByType('AppContent').length, 1);
  assert.deepEqual(calls.map(call => call.body.phase), ['opened', 'continued']);
  await act(async () => tree.unmount());
  console.log('PASS startup marker precedes app content and reports opening and continuing without account data');
  console.log('PREVIEW_RECOVERY_REGRESSIONS_OK 2 passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
