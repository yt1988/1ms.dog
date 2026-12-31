import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const app = await readFile(new URL("../src/app.js", import.meta.url), "utf8");
const scheduling = app.slice(app.indexOf('  const dogImg = $("#dogImg");'), app.indexOf("  function inlineDog()"));

test("the first dog image keeps its reserved size and yields to the stylesheet; the desktop preload gives it high priority", async () => {
  const html = await readFile(new URL("../src/page.html", import.meta.url), "utf8");
  const image = html.match(/<img[^>]*id="dogImg"[^>]*>/)[0];
  for (const attr of ['width="960"', 'height="540"', 'fetchpriority="low"', 'decoding="async"']) assert.ok(image.includes(attr));
  assert.ok(!image.includes("loading="), "no lazy loading on the LCP image: the desktop preload starts it, phones let CSS go first via low priority");
});


test("the head preloads the still dog with high priority before the stylesheet (#186)", async () => {
  const html = await readFile(new URL("../src/page.html", import.meta.url), "utf8");
  const head = html.slice(0, html.indexOf("</head>"));
  const preload = '<link rel="preload" href="/assets/shiba-still.webp" as="image" fetchpriority="high" media="(min-width: 721px)">';
  assert.ok(head.includes(preload), "the still dog is preloaded from the head on desktop");
  assert.ok(head.indexOf(preload) < head.indexOf('rel="stylesheet"'), "the preload comes before the render-blocking stylesheet");
  // phones paint h1 first: the still and the font preloads do not compete with the stylesheet there
  assert.ok(head.includes('href="/assets/fonts/geist-latin.woff2" as="font" type="font/woff2" crossorigin media="(min-width: 721px)"'));
});

test("the dog's first frame is a small still; the animated SVG replaces it after load (#179)", async () => {
  const html = await readFile(new URL("../src/page.html", import.meta.url), "utf8");
  const image = html.match(/<img[^>]*id="dogImg"[^>]*>/)[0];
  assert.match(image, /src="\/assets\/shiba-still\.webp"/);
  const still = await readFile(new URL("../public/assets/shiba-still.webp", import.meta.url));
  assert.ok(still.length < 16 * 1024, "the still is " + still.length + " bytes; it should stay a small raster");
  assert.match(app, /doFetch\("\/assets\/shiba-run\.svg"\)/, "inlineDog still fetches the animated SVG");
});

for (const complete of [false, true]) test(`dog rig is queued once after load/error or an already complete image (${complete})`, () => {
  const events = {}, frames = [], timers = [];
  let calls = 0;
  vm.runInNewContext(scheduling, {
    $: () => ({ complete, addEventListener: (name, fn) => { events[name] = fn; } }),
    requestAnimationFrame: fn => frames.push(fn), setTimeout: fn => timers.push(fn), inlineDog: () => calls++, calm: false, saveData: false,
  });
  assert.equal(frames.length, complete ? 1 : 0);
  events.load(); events.error(); events.load();
  assert.equal(frames.length, 1);
  assert.equal(calls, 0);
  frames[0](); assert.equal(calls, 0);
  assert.equal(timers.length, 1); timers[0](); assert.equal(calls, 1);
});


// a visitor who asked for less motion, or turned on a data saver, keeps the still: no fetch, no inline, no SMIL (#180)
for (const [why, flags] of [["reduced motion", { calm: true }], ["a data saver", { saveData: true }]]) test(`the still dog stays under ${why}`, () => {
  const events = {}, frames = [], timers = [];
  let calls = 0;
  vm.runInNewContext(scheduling, {
    $: () => ({ complete: true, addEventListener: (name, fn) => { events[name] = fn; } }),
    requestAnimationFrame: fn => frames.push(fn), setTimeout: fn => timers.push(fn), inlineDog: () => calls++, calm: false, saveData: false, ...flags,
  });
  events.load(); events.error(); events.load();
  assert.equal(frames.length, 0, why + ": nothing is queued");
  assert.equal(calls, 0, why + ": the animated SVG is not inlined");
});

test("failed dog fetch leaves the existing image in place", async () => {
  const inline = app.slice(app.indexOf("  function inlineDog()"), app.indexOf("  function dogSpeed(f)"));
  for (const fetch of [async () => { throw new Error("offline"); }, async () => ({ ok: false })]) {
    let replaced = false;
    vm.runInNewContext(inline + "\ninlineDog();", { doFetch: fetch, $: () => ({ replaceWith: () => { replaced = true; } }) });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(replaced, false);
  }
});
