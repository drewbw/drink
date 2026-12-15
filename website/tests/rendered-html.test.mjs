import assert from "node:assert/strict";
import test from "node:test";

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${path}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${path}`, { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("renders the drink2 homepage", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<title>drink2 — Your party, on tap\.<\/title>/);
  assert.ok(html.includes('<h1 id="hm-title">Your party, on tap.</h1>'));
  assert.match(html, /Every drink,/);
  assert.match(html, /No app\?/);
  assert.match(html, /Google Play/);
  assert.match(html, /href="https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.drink2\.mobile"[^>]*>.*?Get it on Google Play<\/a>/s);
  assert.doesNotMatch(html, /coming soon/i);
  assert.match(html, /href="\/privacy"/);
  assert.match(html, /href="\/terms"/);
});

test("renders production legal pages", async () => {
  const [privacy, terms] = await Promise.all([render("/privacy"), render("/terms")]);
  assert.equal(privacy.status, 200);
  assert.equal(terms.status, 200);
  assert.match(await privacy.text(), /Privacy policy/);
  assert.match(await terms.text(), /Terms of use/);
});
