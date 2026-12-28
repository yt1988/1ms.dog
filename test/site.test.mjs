// Checks the built site against the page contract (structure the 1ms.dog site relies on) and the SEO basics. Run `npm run build` first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { LANGS } from "../scripts/build.mjs";
import { CATS, SERVICES, PACKS, PACK_OF } from "../src/services.mjs";
import { fillIn, isPlural, serviceName } from "../src/lib.mjs";

const pub = new URL("../public/", import.meta.url);
const page = p => readFile(new URL(p + "index.html", pub), "utf8");
// every page the sitemap lists, as a path relative to the site root
const sitemap = await readFile(new URL("sitemap.xml", pub), "utf8");
const locs = [...sitemap.matchAll(/<loc>https:\/\/1ms\.dog\/([^<]*)<\/loc>/g)].map(m => m[1]);
const isStatus = p => /(^|\/)status\/$/.test(p);
const pages = locs.filter(p => !isStatus(p)), statusPages = locs.filter(isStatus);
const altsOf = p => [...sitemap.split("<url>").find(u => u.includes(`<loc>https://1ms.dog/${p}</loc>`)).matchAll(/hreflang="([^"]+)"/g)].map(m => m[1]);

test("every language has every string", async () => {
  const en = (await import("../src/i18n/en.mjs")).default;
  for (const f of await readdir(new URL("../src/i18n/", import.meta.url))) {
    const d = (await import("../src/i18n/" + f)).default;
    const missing = Object.keys(en).filter(k => !(k in d) && !isPlural(k, en));   // plural forms only where the language has them
    for (const id of d.land) assert.ok(SERVICES.some(s => s.id === id), f + ": no service " + id);
    assert.deepEqual(missing, [], f + " is missing keys");
    assert.equal(d.docs.length, en.docs.length, f + " FAQ length");
  }
});

test("pages follow the page contract", async () => {
  for (const p of pages) {
    const h = await page(p);
    assert.match(h, /^<!doctype html>\n<html lang="[a-zA-Z-]+"/, p);
    assert.match(h, /<head>\n<meta charset="utf-8">\n<script>/, p + ": charset first, pre-paint script right after");
    assert.ok(h.length < 30 * 1024, p + " is " + h.length + " bytes; HTML is parsed at the edge on every visit");
    assert.doesNotMatch(h, /\{\{\w+\}\}/, p);
  }
});

test("pages carry SEO tags", async () => {
  for (const p of pages) {
    const h = await page(p);
    assert.match(h, new RegExp(`<link rel="canonical" href="https://1ms\.dog/${p.replace(/\//g, "\/")}">`), p);
    // hreflang in the page matches the sitemap, and every listed alternate exists
    const alts = [...h.matchAll(/hreflang="([^"]+)" href="https:\/\/1ms\.dog\/([^"]*)"/g)];
    assert.deepEqual(alts.map(m => m[1]), altsOf(p), p + " hreflang");
    for (const [, , path] of alts) assert.ok(pages.includes(path), p + " → missing alternate " + path);
    // every page's preview image exists (landing pages have their own: og/<lang>/<service>.png)
    const img = /<meta property="og:image" content="https:\/\/1ms\.dog\/(og\/[a-z-]+(?:\/[a-z-]+)?\.png)">/.exec(h);
    assert.ok(img, p + ": og:image");
    assert.ok(await readFile(new URL(img[1], pub)).catch(() => null), p + ": missing " + img[1]);
    assert.match(h, /<script type="application\/ld\+json">/, p);
    assert.equal((h.match(/<h1>/g) || []).length, 1, p + " one h1");
  }
});

test("the descriptions Bing called short now sit in the band, and a service or region page says its own thing", async () => {
  // A search snippet shows about 150–160 characters of an English description and 75–85 of a Chinese one; shorter
  // reads thin (Bing Webmaster flagged these five), longer is cut. Each page's wording is its own: a page must not
  // just repeat the shared template with the name swapped.
  const band = { en: [150, 160], "zh-CN": [75, 85], "zh-TW": [75, 85] };
  const dec = s => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
  const en = (await import("../src/i18n/en.mjs")).default, ko = (await import("../src/i18n/ko.mjs")).default;
  const fill = (s, v) => fillIn(s, v, ko.josa_fin);
  const spaced = s => s.replace(/([぀-ヿ㐀-鿿])([A-Za-z0-9])/g, "$1 $2").replace(/([A-Za-z0-9])([぀-ヿ㐀-鿿])/g, "$1 $2");
  for (const [lang, slug] of LANGS) {
    const d = (await import(`../src/i18n/${lang}.mjs`)).default, T = k => d[k] ?? en[k], pre = slug ? slug + "/" : "";
    const desc = async p => dec(/<meta name="description" content="([^"]*)">/.exec(await page(pre + p))[1]);
    // the status page: the server in Tokyo, the numbers and what they are for
    const s = await desc("status/");
    if (band[lang]) assert.ok([...s].length >= band[lang][0] && [...s].length <= band[lang][1], lang + "/status/ " + [...s].length + " chars");
    // a service page runs 10 round trips from your browser and separates your network from the service
    for (const id of ["nintendo", "github"]) {
      const one = await desc(id + "/");
      if (band[lang]) assert.ok([...one].length >= band[lang][0] && [...one].length <= band[lang][1], lang + "/" + id + "/ " + [...one].length + " chars");
      const name = serviceName([...SERVICES, ...Object.values(PACKS).flat()].find(x => x.id === id), lang);
      assert.notEqual(one, fill(T("lp_desc"), { s: name }), lang + "/" + id + "/ repeats the shared service template");
    }
    // a region page names its sites and who it is for; each region reads differently
    const regions = {};
    for (const r of ["na", "kr"]) {
      const one = await desc("region/" + r + "/");
      if (band[lang]) assert.ok([...one].length >= band[lang][0] && [...one].length <= band[lang][1], lang + "/region/" + r + "/ " + [...one].length + " chars");
      const list = PACKS[r].map(x => serviceName(x, lang)).join(T("v_join")), g = fill(T("lg_region"), { r: T("pk_" + r) });
      assert.notEqual(one, spaced(fill(T("lg_desc"), { g, list })), lang + "/region/" + r + "/ repeats the shared region template");
      assert.ok(one.includes(PACKS[r][0] && serviceName(PACKS[r][0], lang)), lang + "/region/" + r + "/ does not name its sites");
      regions[r] = one;
    }
    assert.notEqual(regions.na, regions.kr, lang + ": the two regions share one description");
  }
});

test("home, service and group pages each get their own layout; every footer links the pages of its language", async () => {
  const en = (await import("../src/i18n/en.mjs")).default, langOfSlug = new Map(LANGS.map(([l, s]) => [s, l])), landCache = new Map();
  for (const p of pages) {
    const h = await page(p), data = JSON.parse(/<script type="application\/json" id="data">([^<]*)<\/script>/.exec(h)[1]);
    const one = !!data.spot, grp = !!data.set;
    assert.equal(h.includes('id="stMed"'), one || grp, p + ": service or group result");
    assert.equal(h.includes('id="slane"'), one, p + ": the samples lane only on service pages");
    assert.equal(h.includes('id="groups"'), !one || data.spot === "telegram", p + ": the field on home and group pages, and on a service page with parts (Telegram's data centers)");
    assert.equal(h.includes('id="stLocal"'), !one && !grp, p + ": local/global split only on home pages");
    assert.doesNotMatch(h, /<!--\/?v[:-]/, p + ": variant markers left in the page");
    assert.doesNotMatch(h, /class="about"/, p + ": background text lives in the help dialog, not under the field");
    assert.match(h, /<meta name="robots" content="index, follow/, p + ": indexed pages say index");
    // the footer sitemap: this language's home, the status page, every category, every region and the services that
    // language searches for (the whole service list would push every page past its size budget; the pages are
    // discoverable through sitemap.xml and, for local favorites, their region's page); every link opens a page that exists
    const lang = (p.match(/^(zh-cn|zh-tw|ja|ko|es|fr|de|pt|ru)\//) || ["", ""])[1], prefix = lang ? lang + "/" : "";
    const langName = langOfSlug.get(lang);
    if (!landCache.has(langName)) landCache.set(langName, (await import(`../src/i18n/${langName}.mjs`)).default.land || en.land);
    const nav = /<nav class="sitemap"[^>]*>([\s\S]*?)<\/nav>/.exec(h)[1];
    const required = ["", "status/", ...CATS.map(c => c + "/"), ...Object.keys(PACKS).map(r => "region/" + r + "/"), ...landCache.get(langName).map(id => id + "/")];
    for (const q of required) assert.ok(nav.includes(`href="/${prefix}${q}"`), p + ": footer misses /" + prefix + q);
    for (const [, href] of nav.matchAll(/href="([^"]+)"/g))
      assert.ok([...pages, ...statusPages].includes(href.slice(1)), p + ": footer links " + href + ", which is not a page");
  }
});

test("every service has its own indexed page in every language, with its own title and h1, in the sitemap and llms.txt", async () => {
  const byId = Object.fromEntries([...SERVICES, ...Object.values(PACKS).flat()].map(s => [s.id, s]));
  const all = Object.keys(byId);
  const en = (await import("../src/i18n/en.mjs")).default, ko = (await import("../src/i18n/ko.mjs")).default;
  const fill = (s, v) => fillIn(s, v, ko.josa_fin);                       // the same fill the build uses
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const llms = await readFile(new URL("llms.txt", pub), "utf8");
  for (const id of all) assert.ok(llms.includes(`https://1ms.dog/${id}/`), "llms.txt misses " + id);
  for (const [lang, slug] of LANGS) {
    const d = (await import(`../src/i18n/${lang}.mjs`)).default, T = k => d[k] ?? en[k];
    const nameOf = Object.fromEntries(all.map(id => [id, serviceName(byId[id], lang)]));
    const distinct = new Set(Object.values(nameOf));
    const titles = new Map(), h1s = new Map();
    for (const id of all) {
      const p = (slug ? slug + "/" : "") + id + "/", h = await page(p);
      assert.match(h, /<meta name="robots" content="index, follow, max-image-preview:large">/, p + ": indexed");
      assert.ok(pages.includes(p), p + ": in the sitemap");
      const title = fill(T("lp_title"), { s: nameOf[id] }), h1 = fill(T("lp_h1"), { s: nameOf[id] });
      assert.ok(h.includes(`<title>${esc(title)}</title>`), p + ": its own title");
      assert.ok(h.includes(`<h1>${esc(h1)}</h1>`), p + ": its own h1");
      assert.ok(title.includes(nameOf[id]), p + ": its title names its service");
      // the title and h1 are the only thing that tells two service pages apart: two services must not share one
      for (const [seen, map] of [[title, titles], [h1, h1s]]) {
        const other = map.get(seen);
        assert.equal(other, undefined, p + ": its title/h1 repeats " + other + "'s");
        map.set(seen, id);
      }
    }
    assert.equal(titles.size, distinct.size, lang + ": one title per service name");
    assert.equal(h1s.size, distinct.size, lang + ": one h1 per service name");
  }
});

test("the field links every global service and this language's local pack; a region page links its whole pack", async () => {
  for (const [lang, slug, , defPack] of LANGS) {
    const prefix = slug ? slug + "/" : "";
    const home = await page(prefix);
    for (const s of SERVICES) assert.ok(home.includes(`href="/${prefix}${s.id}/"`), lang + ": the field misses " + s.id);
    for (const s of PACKS[defPack]) assert.ok(home.includes(`href="/${prefix}${s.id}/"`), lang + ": the field misses local " + s.id);
    for (const pack of Object.keys(PACKS)) {
      const region = await page(prefix + "region/" + pack + "/");
      for (const s of PACKS[pack]) assert.ok(region.includes(`href="/${prefix}${s.id}/"`), lang + "/region/" + pack + " misses " + s.id);
    }
  }
});

test("every service and pack is in the page and the local packs cover their countries", async () => {
  const h = await page("");
  for (const s of SERVICES) assert.ok(h.includes(`id="t-${s.id}"`), s.id);
  for (const p of Object.values(PACK_OF)) assert.ok(PACKS[p], p);
  // the pack switches once the exit country is known; a different length would move the page
  assert.equal(new Set(Object.values(PACKS).map(p => p.length)).size, 1, "every local pack has the same length");
  // ids are unique where a page or a row is keyed by one: among the global services and within each pack. A local
  // favorite several regions share (LINE: Taiwan, Japan, Southeast Asia) is the same object in each pack, so it gets
  // one page and one row at a time, and must never be a copy.
  assert.equal(new Set(SERVICES.map(s => s.id)).size, SERVICES.length, "global service ids are unique");
  const owners = new Map();
  for (const [pack, list] of Object.entries(PACKS)) {
    assert.equal(new Set(list.map(s => s.id)).size, list.length, "pack " + pack + " repeats an id");
    for (const s of list) {
      const before = owners.get(s.id);
      if (before) assert.equal(before, s, s.id + " is copied into two packs instead of shared");
      else owners.set(s.id, s);
    }
  }
  // removed service pages: the old ids are redirects in the Worker now, not pages
  for (const gone of ["line-tw/index.html", "line-sea/index.html"]) assert.ok(!pages.includes(gone), gone + " is still built");
});

test("the status page: one per language, every service listed, its script and data, linked from every page's footer", async () => {
  assert.equal(statusPages.length, LANGS.length);
  const all = [...SERVICES, ...Object.values(PACKS).flat()].map(s => s.id).filter((x, i, a) => a.indexOf(x) === i);
  for (const p of statusPages) {
    const h = await page(p);
    for (const id of all) assert.ok(h.includes(`data-id="${id}"`), p + ": lists " + id);
    const listed = [...h.matchAll(/data-id="([\w-]+)"/g)].map(m => m[1]);
    assert.equal(new Set(listed).size, listed.length, p + ": a service is listed once (a shared favorite is one row)");
    assert.match(h, /<script src="\/assets\/status\.[0-9a-f]+\.js" defer><\/script>/, p + ": its script");
    const st = JSON.parse(/<script type="application\/json" id="st">([^<]*)<\/script>/.exec(h)[1]);
    assert.ok(st.L.ss_outrow && st.scale, p + ": strings and scale for the script");
    assert.equal((h.match(/hreflang=/g) || []).length >= LANGS.length + 1, true, p + ": alternates");
    assert.equal((h.match(/<h1>/g) || []).length, 1, p + " one h1");
    // the site's header (language, help, GitHub, theme, in that order) and its help dialog, as on every page
    assert.match(h, /<select id="lang">[\s\S]*?id="helpBtn"[\s\S]*?github\.com\/yt1988\/1ms\.dog[\s\S]*?id="theme"/, p + ": header controls");
    assert.ok(h.includes('id="help" hidden') && h.includes('data-hq="1"'), p + ": help dialog");
    assert.ok(h.length < 40 * 1024, p + " is " + h.length + " bytes");
    assert.match(h, /<img src="\/assets\/svc\/chatgpt\.png" width="16" height="16" alt="" loading="lazy">/, p + ": service icons");
  }
  const home = await page("");
  assert.ok(/<nav class="sitemap"[^>]*>[\s\S]*?href="\/status\/"/.test(home), "home footer links the status page");
  const csp = await readFile(new URL("../public/_headers", import.meta.url), "utf8");
  assert.match(csp, /connect-src 'self' https:;/, "the CSP allows the page's measurements; the front Worker adds the echo origin");
});

test("long-tail pages show their key answers on the page, in the same words as the help dialog (#187)", async () => {
  const en = (await import("../src/i18n/en.mjs")).default;
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const langOfSlug = new Map(LANGS.map(([l, s]) => [s, l]));
  const docKeys = [2, 3, 4, 5];
  const serviceIds = new Set([...SERVICES, ...Object.values(PACKS).flat()].map(x => x.id));
  const seen = new Set();
  let checked = 0;
  for (const p of pages) {
    const m = /^(?:([a-z-]+)\/)?(?:region\/([a-z]+)|([a-z0-9-]+))\/$/.exec(p);
    if (!m) continue;                                   // home and status pages
    const sub = m[2] ? "region/" + m[2] : m[3];
    if (!m[2] && !serviceIds.has(sub) && !CATS.includes(sub)) continue;   // language homes and other non-long-tail pages
    if (seen.has(sub)) continue;                        // one language per page kind is enough for the shape
    seen.add(sub);
    const slug = m[1] || "", lang = langOfSlug.get(slug) || "en";
    const h = await page(p);
    const block = /<section class="faq card" aria-labelledby="faqH">[\s\S]*?<\/section>/.exec(h);
    assert.ok(block, p + ": no visible FAQ block");
    const d = (await import(`../src/i18n/${lang}.mjs`)).default, docs = d.docs || en.docs;
    for (const i of docKeys) {
      assert.ok(block[0].includes(`<h3>${esc(docs[i][0])}</h3>`), p + ": FAQ misses question " + i);
      assert.ok(block[0].includes(`<p>${esc(docs[i][1])}</p>`), p + ": FAQ misses answer " + i);
    }
    assert.match(block[0], /<h2 id="faqH">[^<]+<\/h2>/, p + ": FAQ heading");
    checked++;
  }
  assert.ok(checked >= 20, "checked " + checked + " page kinds");
  // the home page keeps its answers in the help dialog only: its HTML is at the 30 KB budget
  assert.ok(!(await page("")).includes('class="faq'), "home page must not carry the visible FAQ block");
});

test("every service row and service page carries its favicon, and group results come before the FAQ (#)", async () => {
  const icons = JSON.parse(await readFile(new URL("../src/icons.json", import.meta.url), "utf8"));
  const serviceIds = [...new Set([...SERVICES, ...Object.values(PACKS).flat()].map(x => x.id))];
  assert.deepEqual(Object.keys(icons).sort(), serviceIds.sort(), "every service, and only a current service, has an icon");
  const home = await page("");
  const href = /<link rel="stylesheet" href="(\/assets\/app\.[0-9a-f]+\.css)">/.exec(home)[1];
  const css = await readFile(new URL(href.slice(1), pub), "utf8");
  const svcCssFile = (await readdir(new URL("assets/", pub))).find(f => /^svc\.[0-9a-f]+\.css$/.test(f));
  assert.ok(svcCssFile, "the service icon stylesheet is missing");
  const iconCss = await readFile(new URL("assets/" + svcCssFile, pub), "utf8");
  const appFile = (await readdir(new URL("assets/", pub))).find(f => /^app\.[0-9a-f]+\.js$/.test(f));
  assert.ok((await readFile(new URL("assets/" + appFile, pub), "utf8")).includes(`/assets/${svcCssFile}`), "app.js does not point at the icon stylesheet");
  for (const [id, f] of Object.entries(icons)) {
    assert.ok(await readFile(new URL("assets/svc/" + f, pub)).catch(() => null), "missing icon file " + f);
    assert.ok(iconCss.includes(`#t-${id} .nm:before`), "no row icon rule for " + id);
    assert.ok(iconCss.includes(`/assets/svc/${f}`), "icon file not referenced: " + f);
  }
  assert.ok(css.includes('.row .nm:before{content:""'), "the base row icon slot is missing");
  assert.ok(css.includes("body[data-svc] .hero h1:before{content:\"\""), "the heading icon slot is missing");
  assert.ok(css.includes("background-image:var(--svc)"), "the heading icon does not use the body's --svc");
  for (const n of [1, 2, 3, 4, 5]) assert.ok(iconCss.includes(`#t-tg-dc${n} .nm:before`), "Telegram part icon missing: " + n);
  for (const [lang, slug] of LANGS) {
    const pre = slug ? slug + "/" : "";
    assert.match(await page(pre + "chatgpt/"), /<body data-svc="chatgpt" style="--svc:url\(\/assets\/svc\/chatgpt\.png\)">/, lang + ": service page has no data-svc/--svc");
    assert.match(await page(pre + "careem/"), /<body data-svc="careem" style="--svc:url\(\/assets\/svc\/careem\.ico\)">/, lang + "/careem/: service page has no data-svc/--svc");
    const grp = await page(pre + "ai/");
    assert.ok(grp.indexOf('<section class="field card"') >= 0 &&
      grp.indexOf('<section class="field card"') < grp.indexOf('<section class="faq card"'), lang + "/ai/: the result field must come before the FAQ");
    const one = await page(pre + "chatgpt/");
    assert.ok(one.indexOf('class="cta card"') < one.indexOf('<section class="faq card"'), lang + "/chatgpt/: the FAQ must come after the call to action");
  }
});

test("the built scripts parse in older browsers: no optional chaining or nullish coalescing (ES2019)", async () => {
  const dir = new URL("assets/", pub);
  for (const f of (await readdir(dir)).filter(f => /^(app|status|l\.[a-z-]+)\.[0-9a-f]+\.js$/.test(f))) {
    const s = await readFile(new URL(f, dir), "utf8");
    assert.doesNotMatch(s, /\?\?|\?\.(?![0-9])/, f + " has ?. or ??");
    // syntax is rewritten by the build, missing functions aren't: these throw before Safari 16 / 14, Chrome 103 / 85
    assert.doesNotMatch(s, /AbortSignal\.timeout|Promise\.any/, f + " calls a function older browsers lack");
    // and these are missing before Safari 12.1 / 13 / 14.1, Chrome 73 / 76 / 81: call-site fallbacks only
    assert.doesNotMatch(s, /Promise\.allSettled|Object\.fromEntries|\.flat\(|\.flatMap\(/, f + " calls a missing API without a call-site fallback");
  }
});

test("every icon the scripts build at runtime carries its namespace", async () => {
  // Dark Reader re-loads each <svg> as its own data:image/svg+xml document, and a serialized element has no xmlns
  // (the namespace is not an attribute): such an icon fails to decode and disappears. The shell's front Worker adds
  // xmlns to the svgs already in the HTML; the ones these scripts create are only ever right if they say it here.
  const dir = new URL("assets/", pub);
  for (const f of (await readdir(dir)).filter(f => /^(app|status)\.[0-9a-f]+\.js$/.test(f))) {
    const s = (await readFile(new URL(f, dir), "utf8")).replace(/\\"/g, '"');
    for (let i = s.indexOf("<svg"); i >= 0; i = s.indexOf("<svg", i + 1)) {
      const tag = s.slice(i, s.indexOf(">", i) + 1);
      assert.match(tag, / xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, f + ": an svg without xmlns: " + tag.slice(0, 60));
    }
  }
});
