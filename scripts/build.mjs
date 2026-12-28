#!/usr/bin/env node
// Builds the static site in public/ from src/:
//   index.html, <lang>/index.html                 home page per language
//   <id>/, <lang>/<id>/                           a landing page per searched-for service (land: true)
//   assets/app.<hash>.js, assets/app.<hash>.css   app code and styles, shared and cached by every page
//   assets/share/                                 the shared share dialog, copied verbatim from 1ms-shell (not built)
//   sitemap.xml, robots.txt, llms.txt, _headers   SEO and security headers (CSP)
//   services.json                                 the list for the command-line tool (github.com/yt1988/https-latency-test-cli)
// Usage: node scripts/build.mjs          write the files
//        node scripts/build.mjs --check  exit 1 if anything is out of date, or the app code does not parse (CI)
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";
import { fillIn, isPlural, serviceName } from "../src/lib.mjs";
import KO from "../src/i18n/ko.mjs";
import { CATS, SERVICES, PACKS, PACK_OF, SCALE, ZONES, USES, SUBS, TG_DC_OF, UNLOCK, pos } from "../src/services.mjs";

// Browsers: ?. and ?? are syntax errors before Safari 13.1 and Chrome 80, and a syntax error stops the whole script,
// so the bundles are built down to ES2019.
const TARGET = "es2019";
const SITE = (process.env.SITE_URL || "https://1ms.dog").replace(/\/+$/, "");
const pub = new URL("../public/", import.meta.url), src = new URL("../src/", import.meta.url);
// language, URL folder, og:locale, default local pack before the exit country is known; the first is the root
export const LANGS = [["en", "", "en_US", "na"], ["zh-CN", "zh-cn", "zh_CN", "cn"], ["zh-TW", "zh-tw", "zh_TW", "tw"], ["ja", "ja", "ja_JP", "jp"],
  ["ko", "ko", "ko_KR", "kr"], ["es", "es", "es_ES", "latam"], ["fr", "fr", "fr_FR", "eu"], ["de", "de", "de_DE", "eu"], ["pt", "pt", "pt_BR", "latam"],
  ["ru", "ru", "ru_RU", "ru"]];
// Runs before first paint: apply the saved theme. A compare link (/c/<a>/<b>) shows the compare view instead of the
// test: the class swaps them (the Worker reserves the view's height, src/worker.js). On the English root, send
// visitors to their language's page (a saved choice first, then the browser languages); crawlers and English readers stay.
const PREPAINT = `(function(){var d=document.documentElement,th=null,s=null;try{th=localStorage.getItem("1ms:theme");s=localStorage.getItem("1ms:lang")}catch(e){}if(th==="light"||th==="dark")d.setAttribute("data-theme",th);if(/[/]c[/][^/]+[/][^/]+[/]?$/.test(location.pathname))d.classList.add("cmp");if(!d.hasAttribute("data-root"))return;var P=JSON.parse(d.getAttribute("data-paths")||"{}"),l=null;try{var q=new URLSearchParams(location.search).get("lang");if(P[q])l=q}catch(e){}if(!l&&P[s])l=s;for(var ls=navigator.languages||[navigator.language||"en"],i=0;!l&&!s&&i<ls.length;i++){var x=String(ls[i]).toLowerCase(),b=x.split("-")[0];l=b==="zh"?(/tw|hk|mo|hant/.test(x)?"zh-TW":"zh-CN"):P[b]?b:null}if(l&&l!=="en"){var r=location.pathname.match(/[/](r[/][^/]+|c[/][^/]+[/][^/]+)[/]?$/);location.replace(P[l]+(r?r[0].slice(1):"")+location.hash)}})();`;

const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// JSON in a single-quoted attribute: the quotes stay literal (no &quot;), only `&` and `'` need escaping; every
// page carries the ten language paths, and the ~200 bytes saved keep the Spanish/German/French/Portuguese home pages
// under the 30 KB budget (#186 item 2)
const jsonAttr = v => JSON.stringify(v).replace(/&/g, "&amp;").replace(/'/g, "&#39;").replace(/</g, "&lt;");
const fill = (s, v) => fillIn(s, v, KO.josa_fin);
// a group name can start or end in Latin ("CDN", "AI") inside Chinese or Japanese text: put a space at that boundary
const CJK = "\u3040-\u30ff\u3400-\u9fff";
const spaced = s => s.replace(new RegExp(`([${CJK}])([A-Za-z0-9])`, "g"), "$1 $2").replace(new RegExp(`([A-Za-z0-9])([${CJK}])`, "g"), "$1 $2");
const hash = s => createHash("sha256").update(s).digest("hex").slice(0, 10);
const sha = s => createHash("sha256").update(s).digest("base64");

// Windows sometimes holds a just-written file for a moment (antivirus, the preview server): retry before failing
async function writeRetry(url, text) {
  for (let i = 0; ; i++) {
    try { return await writeFile(url, text); }
    catch (e) { if (i >= 4 || !["UNKNOWN", "EBUSY", "EPERM"].includes(e.code)) throw e; await new Promise(r => setTimeout(r, 150 * (i + 1))); }
  }
}

// The command-line tool (github.com/yt1988/https-latency-test-cli): the install line on the home page's card. Its
// installers and release files come through this site's Worker (src/worker.js: /i, /i.ps1, /dl/*); the dialog with
// every way to run it is filled in by src/app.js when it opens (the HTML stays under its size budget).
const cliCmd = `curl -fsSL ${SITE}/i | sh`;

async function loadI18n() {
  const out = {};
  for (const f of (await readdir(new URL("i18n/", src))).filter(f => f.endsWith(".mjs")))
    out[f.slice(0, -4)] = (await import(new URL("i18n/" + f, src).href + "?" + Date.now())).default;
  return out;
}

export async function build({ check = false } = {}) {
  const I = await loadI18n(), en = I.en;
  const langs = LANGS.filter(([l]) => I[l]);
  const tpl = await readFile(new URL("page.html", src), "utf8");
  // each service's icon, downloaded once by scripts/icons.mjs into public/assets/svc/ (none: the space stays empty)
  const ICONS = JSON.parse(await readFile(new URL("icons.json", src), "utf8"));

  const svc = { list: SERVICES.map(({ via, origin, ...s }) => s), packs: PACKS, packOf: PACK_OF, scale: SCALE, cats: CATS, uses: USES, subs: SUBS, tgDcOf: TG_DC_OF, unlock: UNLOCK };
  // src/lib.mjs (the pure logic the tests import) and the vendored egress core go inside the app's scope, at its
  // /* @lib */ marker. The core's `export` keywords and lib's one import line come off for the browser build.
  const core = (await readFile(new URL("egress.js", src), "utf8")).replace(/^export /gm, "");
  const lib = (await readFile(new URL("lib.mjs", src), "utf8")).replace(/^export /gm, "").replace(/^import .*;\n/gm, "");
  const appSrc = await readFile(new URL("app.js", src), "utf8");
  if (!appSrc.includes("/* @lib */")) throw new Error("src/app.js has no /* @lib */ marker");
  // the lanes are colored by speed zone, at the same log-scale positions the page puts the balls
  const pct = ms => (pos(ms) * 100).toFixed(1) + "%", Z = ZONES.map(pct);
  const bands = `linear-gradient(90deg, var(--t1) 0 ${Z[0]}, var(--t2) ${Z[0]} ${Z[1]}, var(--t3) ${Z[1]} ${Z[2]}, var(--t4) ${Z[2]} ${Z[3]}, var(--t5) ${Z[3]} 100%)`;
  const cssFull = (await Promise.all(["fonts.css", "base.css", "style.css", "layout.css"].map(f => readFile(new URL(f, src), "utf8")))).join("\n") + `\n.field, .slane { --bands: ${bands}; }\n`;
  // Each service's favicon before its name in the field rows lives in its own stylesheet, loaded by app.js only when
  // the field is near the viewport: 84 background images in the blocking CSS delayed the first screen and the exit
  // checks on phones (a service page's heading icon comes from --svc on <body>, so it needs no extra request).
  const iconRules = [
    ...Object.entries(ICONS).map(([id, f]) => `#t-${id} .nm::before { background-image: url("/assets/svc/${f}"); }`),
    ...(ICONS.telegram ? [1, 2, 3, 4, 5].map(n => `#t-tg-dc${n} .nm::before { background-image: url("/assets/svc/${ICONS.telegram}"); }`) : []),
  ].join("\n") + "\n";
  const iconsCss = (await transform(iconRules, { loader: "css", minify: true, legalComments: "none" })).code;
  const iconsName = `svc.${hash(iconsCss)}.css`;
  const appFull = `const SVC = ${JSON.stringify(svc)};\nconst SVC_CSS = ${JSON.stringify("/assets/" + iconsName)};\n` + appSrc.replace("/* @lib */", () => core + "\n" + lib);
  new Function(appFull);                                                // must parse
  // minified with esbuild (pinned version, so the output, and its hash, only changes when the source does)
  const js = (await transform(appFull, { loader: "js", minify: true, target: TARGET, legalComments: "none" })).code;
  const css = (await transform(cssFull, { loader: "css", minify: true, legalComments: "none" })).code;
  const app = js;
  const jsName = `app.${hash(app)}.js`, cssName = `app.${hash(css)}.css`;

  // Landing pages per language: each market searches latency for different services (GitHub and Docker Hub in
  // China, YouTube and Discord in Russia, WhatsApp and console gaming in Latin America…), set by `land` in its strings.
  const landOf = l => (I[l].land || en.land).filter(id => SERVICES.some(x => x.id === id));
  // Group pages: one per category (/ai/, /video/…) and one per region (/region/jp/…), in every language. They test
  // just that group, and the home page's category headings and every footer link to them.
  const GROUP_SUBS = [...CATS, ...Object.keys(PACKS).map(p => "region/" + p)];
  const groupOf = sub => {
    if (CATS.includes(sub)) return { kind: "cat", id: sub, members: SERVICES.filter(x => x.cat === sub) };
    const m = /^region\/(\w+)$/.exec(sub || "");
    return m && PACKS[m[1]] ? { kind: "region", id: m[1], members: PACKS[m[1]] } : null;
  };
  // Every service has its own page (the field links each name to it), local packs included, and all of them are indexed
  // in every language: a service's page is what a search for "<service> latency / slow / down" should find, and each
  // page carries its own facts (its peers, the edge network that answers it), so they are not copies. Group pages, the
  // status page and the home page are indexed too.
  const ALL = [...SERVICES, ...Object.values(PACKS).flat()].filter((x, i, a) => a.findIndex(y => y.id === x.id) === i);
  const packOfService = id => Object.keys(PACKS).find(p => PACKS[p].some(x => x.id === id));
  const indexed = (l, sub) => !sub || sub === "status" || GROUP_SUBS.includes(sub) || ALL.some(x => x.id === sub);
  // a landing page's own preview card is drawn only for the services a language searches for (scripts/assets.mjs);
  // the other service pages share the language's card
  const cardOf = (l, sub) => landOf(l).includes(sub);
  // every page is indexed in every language, so its hreflang lists all of them
  const altsOf = sub => langs.filter(([l]) => indexed(l, sub));
  const path = (slug, sub) => "/" + (slug ? slug + "/" : "") + (sub ? sub + "/" : "");
  const RUNTIME_SKIP = new Set(["docs", "seo_title", "seo_desc", "seo_kw", "og_sub", "lede", "lp_title", "lp_desc", "lp_desc_nintendo", "lp_desc_github", "lp_intro", "lp_h1", "lp_kw", "lp_peers", "lp_via", "lp_via_same", "land", "lg_title", "lg_desc", "lg_desc_na", "lg_desc_kr", "lg_h1", "lg_kw", "lg_intro", "lg_about", "lg_region", "sm_cats", "sm_regions", "grp_best", "grp_worst", "sitemap_h", "sm_item", "cta_h", "cta_d", "cta_btn", "one_med", "one_cold", "one_jit",
    "name", "h1", "lang_label", "faq_h", "pack", "exit_h", "test_mine", "r_title_one", "r_title_other", "r_one"]);
  // static text the page already shows, and region names (only the server-rendered picker uses them)
  const runtimeKey = k => !RUNTIME_SKIP.has(k) && !k.startsWith("pk_") && !k.startsWith("a_") && !k.startsWith("ss_");
  const pages = [], stringFiles = {};
  for (const [lang, slug, locale, defPack] of langs) {
    const d = I[lang], T = k => d[k] ?? en[k] ?? k;
    const sn = x => serviceName(x, lang);
    // The strings the browser code needs live in a small per-language script under /assets/ (cached for a year,
    // served without passing through the site's HTML rewriting), not inline in every page.
    // a plural form only where the language has it (otherwise the page falls back to key_other, not to English)
    const keys = [...Object.keys(en).filter(k => !isPlural(k, en) || k in d), ...Object.keys(d).filter(k => isPlural(k, en) && !(k in en))];
    const strings = Object.fromEntries(keys.filter(runtimeKey).map(k => [k, T(k)]));
    const sjs = `window.L1MS=${JSON.stringify(strings).replace(/</g, "\\u003c")};\n`;
    const sName = `l.${lang.toLowerCase()}.${hash(sjs)}.js`;
    stringFiles["assets/" + sName] = sjs;
    // a group's name in this language: the category's, or "popular sites in <region>"
    const gName = g => g.kind === "cat" ? T("cat_" + g.id) : fill(T("lg_region"), { r: T("pk_" + g.id) });
    for (const sub of ["", ...ALL.map(x => x.id), ...GROUP_SUBS]) {
      const s = sub ? ALL.find(x => x.id === sub) || null : null, g = s ? null : groupOf(sub), idx = indexed(lang, sub);
      const gn = g ? gName(g) : "", gList = g ? g.members.map(sn) : [];
      const url = SITE + path(slug, sub);
      const title = s ? fill(T("lp_title"), { s: sn(s) }) : g ? spaced(fill(T("lg_title"), { g: gn, list: gList.slice(0, 4).join(T("v_join")) })) : T("seo_title");
      // a page with its own wording (lp_desc_<id>, lg_desc_<id>): the shared template's length follows the name, and a
      // search result for one service should say why that service is worth timing, not only repeat the template
      const own = s ? "lp_desc_" + s.id : g ? "lg_desc_" + g.id : "", ownS = own && own in en ? fill(T(own), { s: s ? sn(s) : "", g: gn, list: gList.join(T("v_join")) }) : "";
      const desc = ownS ? (g ? spaced(ownS) : ownS) : s ? fill(T("lp_desc"), { s: sn(s) }) : g ? spaced(fill(T("lg_desc"), { g: gn, list: gList.join(T("v_join")) })) : T("seo_desc");
      const h1 = s ? fill(T("lp_h1"), { s: sn(s) }) : g ? spaced(fill(T("lg_h1"), { g: gn })) : T("h1");
      // hreflang lists the languages where this page is indexed; x-default is the English one when it is
      const alts = altsOf(sub).map(([l, sl]) => `<link rel="alternate" hreflang="${l}" href="${SITE + path(sl, sub)}">`).join("\n") +
        (indexed("en", sub) ?`\n<link rel="alternate" hreflang="x-default" href="${SITE + path("", sub)}">` : "");
      const docs = d.docs || en.docs;
      const og = `${SITE}/og/${lang.toLowerCase()}${s && cardOf(lang, sub) ? "/" + sub : ""}.png`;   // an indexed service with its own card
      const graph = [
        { "@type": "WebSite", "@id": SITE + "/#site", name: "1ms.dog", url: SITE + "/", inLanguage: langs.map(([l]) => l) },
        { "@type": "WebApplication", name: s || g ? h1 : "1ms.dog", url, applicationCategory: "UtilitiesApplication",
          operatingSystem: "Any", browserRequirements: "Requires JavaScript", description: desc, inLanguage: lang, isAccessibleForFree: true,
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, isPartOf: { "@id": SITE + "/#site" } },
      ];
      // No FAQPage markup: Google shows FAQ rich results only for government and health sites since 2023, and the
      // answers are already in the page (help dialog); a second copy would only make every page bigger.
      if (s || g) graph.push({ "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "1ms.dog", item: SITE + path(slug, "") },
        { "@type": "ListItem", position: 2, name: s ? sn(s) : gn, item: url }] });
      const head = [
        `<title>${esc(title)}</title>`,
        `<meta name="description" content="${esc(desc)}">`,
        `<meta name="keywords" content="${esc(s ? fill(T("lp_kw"), { s: sn(s) }) : g ? fill(T("lg_kw"), { g: gn, list: gList.join(", ") }) : T("seo_kw"))}">`,
        // Baidu: don't transcode the page for mobile; it serves phones and desktops alike
        ...(lang === "zh-CN" ? [`<meta http-equiv="Cache-Control" content="no-transform">`, `<meta http-equiv="Cache-Control" content="no-siteapp">`, `<meta name="applicable-device" content="pc,mobile">`] : []),
        `<meta name="robots" content="${idx ? "index" : "noindex"}, follow, max-image-preview:large">`,
        `<meta name="application-name" content="1ms.dog">`,
        `<meta name="theme-color" content="#f6f6f7" media="(prefers-color-scheme: light)">`,
        `<meta name="theme-color" content="#1c1c1c" media="(prefers-color-scheme: dark)">`,
        `<link rel="canonical" href="${url}">`, alts,
        `<link rel="icon" href="/favicon.ico" sizes="any">`, `<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">`, `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
        `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="1ms.dog">`,
        `<meta property="og:title" content="${esc(title)}">`, `<meta property="og:description" content="${esc(desc)}">`, `<meta property="og:url" content="${url}">`,
        `<meta property="og:image" content="${og}">`, `<meta property="og:image:width" content="1200">`, `<meta property="og:image:height" content="630">`,
        `<meta property="og:locale" content="${locale}">`, ...altsOf(sub).filter(([l]) => l !== lang).map(([, , loc]) => `<meta property="og:locale:alternate" content="${loc}">`),
        `<meta name="twitter:card" content="summary_large_image">`, `<meta name="twitter:title" content="${esc(title)}">`, `<meta name="twitter:description" content="${esc(desc)}">`,
        `<meta name="twitter:image" content="${og}">`,
        `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c")}</script>`,
      ].join("\n");

      // every service is in the HTML, so crawlers and no-JS readers see what is tested. Local favorites come first.
      const row = x => `<li class="row${s && x.id === s.id ? " hot" : ""}" id="t-${x.id}">${x.dc ? `<span class="nm">${esc(sn(x))}</span>` : `<a class="nm" href="${path(slug, x.id)}"${x.short ? ` title="${esc(sn(x))}"` : ""}>${esc(x.short || sn(x))}</a>`}<span class="trk"><i class="tail"></i><i class="b"></i></span><b class="ms">–</b></li>`;
      const order = s ? [s.cat, ...CATS.filter(c => c !== s.cat)] : CATS;
      const packOpts = Object.keys(PACKS).map(p => `<option value="${p}"${p === defPack ? " selected" : ""}>${esc(T("pk_" + p))}</option>`).join("");
      const local = `<div class="grp"><h2>${esc(T("cat_local"))}<label class="sel"><span class="sr">${esc(T("pack"))}</span><select id="pack">${packOpts}</select></label></h2><ul id="localRows">${PACKS[defPack].map(row).join("")}</ul></div>`;
      // on the home page each category heading links to that category's own page
      const cats = order.map(c => `<div class="grp"><h2><a href="${path(slug, c)}">${esc(T("cat_" + c))}</a></h2><ul>${SERVICES.filter(x => x.cat === c).map(row).join("")}</ul></div>`);
      // a group page shows only its own services
      // A group page has one short list: it takes the full width (longer lanes, easier to compare), with the
      // speed-zone limits marked under it at the same log-scale positions as the balls.
      const scale = `<div class="scale" aria-hidden="true">${ZONES.map((z, i) => `<span style="left:${(pos(z) * 100).toFixed(1)}%">${z}${i === ZONES.length - 1 ? " ms" : ""}</span>`).join("")}</div>`;
      // a service page with parts (Telegram's data centers) lists them the same way
      const subs = s && SUBS[s.id];
      const groups = g ? `<div class="grp solo"><h2>${esc(gn)}</h2><ul>${g.members.map(row).join("")}</ul>${scale}</div>`
        : subs ? `<div class="grp solo"><h2>${esc(T("sub_" + s.id))}</h2><ul>${subs.map(row).join("")}</ul>${scale}</div>` : [local, ...cats].join("\n");
      const axis = ["zoom", "sprint", "trot", "stroll", "nap"].map((k, i) => `<span class="c${i + 1}"><i></i><b>${esc(T("tier_" + k))}</b>${i < 4 ? "≤ " + ZONES[i] : "> " + ZONES[3]} ms</span>`).join("") +
        `<span class="cx"><i></i><b>${esc(T("tier_lost"))}</b></span>`;
      // the uses row is in the HTML from the start, so it already takes its space while the test runs
      const uses = USES.map(([k]) => `<span class="use">${esc(T("use_" + k))}<b>…</b></span>`).join("");
      // A landing page's own facts: what it is compared with, and which edge network answers (with the other services on
      // it: slow there too means the route to that network, not this service). That makes every landing page different.
      // The intro stays in the hero; the facts are the first answer in the "?" dialog (background stays off the page,
      // and the dialog is in the HTML, so crawlers still read it). [question, answer as HTML]
      let intro = "", about = null;
      if (s) {
        const join = list => list.join(T("v_join"));
        // compared with the same category, or for a local favorite, the rest of its region's pack
        const peers = (s.cat === "local" ? PACKS[packOfService(s.id)] : SERVICES.filter(x => x.cat === s.cat)).filter(x => x.id !== s.id).map(sn);
        const same = s.via ? SERVICES.filter(x => x.via === s.via && x.id !== s.id).map(sn) : [];
        const facts = [fill(T("lp_peers"), { s: sn(s), cat: T("cat_" + s.cat), list: join(peers) })];
        if (s.via) facts.push(fill(T(same.length ? "lp_via_same" : "lp_via"), { s: sn(s), via: s.via, list: join(same) }));
        intro = `<p class="intro">${esc(fill(T("lp_intro"), { s: sn(s) }))}</p>`;
        about = [fill(T("lp_h1"), { s: sn(s) }), facts.map(esc).join(" ")];
      }
      if (g) {
        intro = `<p class="intro">${esc(fill(T("lg_intro"), { n: g.members.length, g: gn, list: gList.join(T("v_join")) }))}</p>`;
        // links to the members' own pages, where this language has one
        const own = g.members.filter(x => landOf(lang).includes(x.id));
        if (own.length) about = [h1, `${esc(T("lg_about"))} ${own.map(x => `<a href="${path(slug, x.id)}">${esc(fill(T("sm_item"), { s: sn(x) }))}</a>`).join(T("v_join"))}`];
      }
      // help dialog: in the HTML (crawlers read it), one answer shown at a time; a landing page's facts come first
      const qa = [...(about ? [about] : []), ...docs.map(([q, a]) => [q, esc(a)])];
      const helpNav = qa.map(([q], i) => `<button type="button" role="tab" data-hq="${i}" aria-selected="${i === 0}">${esc(q)}</button>`).join("");
      const helpC = qa.map(([q, a], i) => `<article data-hqb="${i}"${i ? " hidden" : ""}><h3>${esc(q)}</h3><p>${a}</p></article>`).join("");
      // a long-tail page reads as a page, not only as a result panel: its own facts and four general answers stay
      // visible under the call to action, in the same words as the help dialog (a search visitor and a crawler read
      // them without opening it): how latency is measured, why it differs from ping, what the speeds mean, where the
      // data goes. The home page keeps the answers in the dialog only (30 KB HTML budget).
      const FAQ_DOCS = [2, 3, 4, 5];
      let faq = "";
      if (s || g) {
        const items = [...(about ? [about] : []), ...FAQ_DOCS.map(i => [docs[i][0], esc(docs[i][1])])];
        faq = `<section class="faq card" aria-labelledby="faqH">\n      <h2 id="faqH">${esc(T("faq_h"))}</h2>\n      ` +
          items.map(([q, a]) => `<div class="qa"><h3>${esc(q)}</h3><p>${a}</p></div>`).join("\n      ") + `\n    </section>`;
      }
      const langOpts = langs.map(([l]) => `<option value="${l}"${l === lang ? " selected" : ""}>${esc(I[l].name)}</option>`).join("");
      const paths = Object.fromEntries(langs.map(([l, sl]) => [l, path(sl, sub)]));
      const data = { lang, paths, pack: defPack, spot: s ? s.id : null, set: g ? { kind: g.kind, id: g.id, name: gn } : null };
      // footer sitemap: this language's home and every single-service page, with anchor texts people search for
      const sitemapNav = `<b>${esc(T("sitemap_h"))}</b><a href="${path(slug, "")}"${sub ? "" : ' aria-current="page"'}>${esc(T("cta_btn"))}</a>` +
        `<a href="${path(slug, "status")}">${esc(T("ss_link"))}</a>` +
        landOf(lang).map(id => { const x = SERVICES.find(v => v.id === id);
          return `<a href="${path(slug, id)}"${id === sub ? ' aria-current="page"' : ""}>${esc(fill(T("sm_item"), { s: sn(x) }))}</a>`; }).join("") +
        `<i class="br"></i><b>${esc(T("sm_cats"))}</b>` + CATS.map(c => `<a href="${path(slug, c)}"${c === sub ? ' aria-current="page"' : ""}>${esc(T("cat_" + c))}</a>`).join("") +
        `<i class="br"></i><b>${esc(T("sm_regions"))}</b>` + Object.keys(PACKS).map(p => `<a href="${path(slug, "region/" + p)}"${"region/" + p === sub ? ' aria-current="page"' : ""}>${esc(T("pk_" + p))}</a>`).join("");

      // <!--v:full,grp--> … <!--/v-->: kept on the pages whose variant is listed (home: full, service: one, group: grp)
      // "sub": a service page that also lists the service's parts, so it keeps the field
      const modes = [s ? "one" : g ? "grp" : "full", ...(subs ? ["sub"] : [])];
      const variant = t0 => t0.replace(/<!--v:([\w,]+)-->\n?([\s\S]*?)<!--\/v-->\n?/g, (m, list, body) => list.split(",").some(v => modes.includes(v)) ? body : "");
      let html = variant(tpl)
        .replace(/(<(\w+)\b[^>]*\sdata-i="(\w+)"[^>]*>)([^<]*)(<\/\2>)/g, (m, open, tag, k, inner, close) => open + esc(T(k)) + close)
        .replace("{{waitText}}", esc(s ? fill(T("v_one_wait"), { s: sn(s) }) : g ? fill(T("v_grp_wait"), { g: gn }) : T("v_wait"))).replace("{{sitemap}}", sitemapNav).replace("{{autoOn}}", s || g ? " checked" : "")
        .replace("{{lang}}", lang).replace("{{pathsAttr}}", jsonAttr(paths)).replace("{{rootAttr}}", slug || sub ? "" : " data-root")
        .replace("{{bodyAttr}}", s && ICONS[s.id] ? ` data-svc="${s.id}" style="--svc:url(/assets/svc/${ICONS[s.id]})"` : "")
        .replace("{{prepaint}}", PREPAINT).replace("{{head}}", head).replace("{{css}}", cssName).replace("{{js}}", jsName).replace("{{strings}}", sName)
        .split("{{homeHref}}").join(path(slug, "")).replace("{{langOpts}}", langOpts)
        // the exit list links to EgressLens (which IP each site sees), in the same language
        .replace("{{h1}}", esc(h1)).replace("{{intro}}", intro).replace("{{uses}}", uses)
        .replace("{{cliCmd}}", esc(cliCmd))
        .replace("{{axis}}", axis).replace("{{groups}}", groups).replace("{{helpNav}}", helpNav).replace("{{helpC}}", helpC)
        .replace("{{faq}}", faq)
        .replace(/\{\{a:(\w+)\}\}/g, (_, k) => esc(T(k))).replace("{{data}}", JSON.stringify(data).replace(/</g, "\\u003c"));
      if (/\{\{\w+\}\}/.test(html)) throw new Error("unfilled placeholder in " + path(slug, sub) + ": " + /\{\{\w+\}\}/.exec(html)[0]);
      html = html.replace(/^[ \t]+/gm, "");   // line indentation only: keeps inline whitespace, saves ~560 bytes on the long home pages
      pages.push({ file: (slug ? slug + "/" : "") + (sub ? sub + "/" : "") + "index.html", url, lang, sub, html, idx });
    }
  }

  // The status page, per language (/status/, /<lang>/status/): every service as measured from 1ms.dog's server in Tokyo,
  // filled in the browser from /baseline.json by src/status.js. The table is in the HTML (crawlers and no-JS readers see
  // what is listed); the numbers change every hour, so they never are.
  const stLib = lib, stSrc = await readFile(new URL("status.js", src), "utf8");
  const stJs = (await transform(stSrc.replace("/* @lib */", () => stLib), { loader: "js", minify: true, target: TARGET, legalComments: "none" })).code;
  const stName = `status.${hash(stJs)}.js`;
  stringFiles["assets/" + stName] = stJs;
  // the header and the help dialog are the home page's own (src/page.html), so the controls sit where they do on every page
  const stIcon = id => ICONS[id] ? `<img src="/assets/svc/${ICONS[id]}" width="16" height="16" alt="" loading="lazy">` : `<i></i>`;
  const stHeader = /<header class="top">[\s\S]*?<\/header>/.exec(tpl)[0], stHelp = /<div class="scrim" id="help" hidden>[\s\S]*?\n<\/div>\n/.exec(tpl)[0];
  const stGroups = [...CATS.map(c => ["cat_" + c, SERVICES.filter(x => x.cat === c)]), ...Object.keys(PACKS).map(p => ["pk_" + p, PACKS[p], p])];
  for (const [lang, slug, locale] of langs) {
    const d = I[lang], T = k => d[k] ?? en[k] ?? k, sn = x => serviceName(x, lang);
    const url = SITE + path(slug, "status"), n = ALL.length;
    const title = fill(T("ss_title"), { n }), desc = fill(T("ss_desc"), { n });
    const alts = langs.map(([l, sl]) => `<link rel="alternate" hreflang="${l}" href="${SITE + path(sl, "status")}">`).join("\n") + `\n<link rel="alternate" hreflang="x-default" href="${SITE + path("", "status")}">`;
    const og = `${SITE}/og/${lang.toLowerCase()}.png`;
    const head = [`<title>${esc(title)}</title>`, `<meta name="description" content="${esc(desc)}">`, `<meta name="robots" content="index, follow, max-image-preview:large">`,
      `<meta name="theme-color" content="#f6f6f7" media="(prefers-color-scheme: light)">`, `<meta name="theme-color" content="#1c1c1c" media="(prefers-color-scheme: dark)">`,
      `<link rel="canonical" href="${url}">`, alts,
      `<link rel="icon" href="/favicon.ico" sizes="any">`, `<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">`, `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
      `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="1ms.dog">`, `<meta property="og:title" content="${esc(title)}">`,
      `<meta property="og:description" content="${esc(desc)}">`, `<meta property="og:url" content="${url}">`, `<meta property="og:image" content="${og}">`,
      `<meta property="og:locale" content="${locale}">`, `<meta name="twitter:card" content="summary_large_image">`].join("\n");
    // a local pack's name is the region's; its services' own pages exist in every language. A favorite several packs
    // share (LINE) is one service and one measurement, so it is listed once: the first region that has it.
    const seenStatus = new Set();
    const rows = stGroups.map(([k, list]) => `<tbody><tr class="gh"><th colspan="5" scope="colgroup">${esc(k.startsWith("pk_") ? fill(T("lg_region"), { r: T(k) }) : T(k))}</th></tr>` +
      list.filter(x => !seenStatus.has(x.id) && seenStatus.add(x.id)).map(x => `<tr data-id="${x.id}"><th scope="row"><a href="${path(slug, x.id)}">${stIcon(x.id)}${esc(sn(x))}</a></th><td class="now cx">–</td><td class="sp"></td><td class="u24 cx">–</td><td class="u7 cx">–</td></tr>`).join("") + "</tbody>").join("\n");
    const st = { lang, scale: SCALE, L: Object.fromEntries(["ss_updated", "ss_stale", "ss_err", "ss_down", "ss_none", "ss_outrow", "josa_fin"].map(k => [k, T(k)])) };
    // help: what this page is first, then the home page's answers
    const qa = [[T("ss_h1"), esc(T("ss_intro"))], ...(d.docs || en.docs).map(([q, a]) => [q, esc(a)])];
    const helpNav = qa.map(([q], i) => `<button type="button" role="tab" data-hq="${i}" aria-selected="${i === 0}">${esc(q)}</button>`).join("");
    const helpC = qa.map(([q, a], i) => `<article data-hqb="${i}"${i ? " hidden" : ""}><h3>${esc(q)}</h3><p>${a}</p></article>`).join("");
    const langOpts = langs.map(([l]) => `<option value="${l}"${l === lang ? " selected" : ""}>${esc(I[l].name)}</option>`).join("");
    const common = x => x.replace(/(<(\w+)\b[^>]*\sdata-i="(\w+)"[^>]*>)([^<]*)(<\/\2>)/g, (m, open, tag, k, inner, close) => open + esc(T(k)) + close)
      .split("{{homeHref}}").join(path(slug, "")).replace("{{langOpts}}", langOpts).replace("{{helpNav}}", helpNav).replace("{{helpC}}", helpC)
      .replace(/\{\{a:(\w+)\}\}/g, (_, k) => esc(T(k)));
    st.paths = Object.fromEntries(langs.map(([l, sl]) => [l, path(sl, "status")]));
    Object.assign(st.L, Object.fromEntries(["th_system", "th_light", "th_dark"].map(k => [k, T(k)])));
    const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<script>${PREPAINT}</script>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${head}
<link rel="preload" href="/assets/fonts/geist-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/${cssName}">
</head>
<body>
<div class="app status">
  ${common(stHeader)}
  <main>
    <section class="card st-hero">
      <h1>${esc(T("ss_h1"))}</h1>
      <p class="intro">${esc(desc)}</p>
      <div class="st-acts"><p class="st-meta" id="stMeta" aria-live="polite">…</p><a class="btn pri" href="${path(slug, "")}">${esc(T("ss_mine"))}</a></div>
    </section>
    <section class="card st-list">
      <table id="stTable">
        <thead><tr><th scope="col">${esc(T("ss_svc"))}</th><th scope="col" class="now">${esc(T("ss_now"))}</th><th scope="col" class="sp">${esc(T("ss_24h"))}</th><th scope="col" class="u24" title="${esc(T("ss_upt"))}"><span class="lg">${esc(T("ss_upt"))} </span>${esc(T("ss_up24"))}</th><th scope="col" class="u7">${esc(T("ss_up7"))}</th></tr></thead>
${rows}
      </table>
    </section>
    <section class="card st-outs">
      <h2>${esc(T("ss_out"))}</h2>
      <ul id="stOut"><li class="none">…</li></ul>
    </section>
  </main>
</div>

${common(stHelp)}
<script type="application/json" id="st">${JSON.stringify(st).replace(/</g, "\\u003c")}</script>
<script src="/assets/${stName}" defer></script>
</body>
</html>
`;
    if (/\{\{[\w:]+\}\}/.test(html)) throw new Error("unfilled placeholder in the status page: " + /\{\{[\w:]+\}\}/.exec(html)[0]);
    pages.push({ file: (slug ? slug + "/" : "") + "status/index.html", url, lang, sub: "status", html, idx: true, status: true });
  }

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n` +
    pages.filter(p => p.idx).map(p => `  <url>\n    <loc>${p.url}</loc>\n    <priority>${!p.sub ? "1.0" : groupOf(p.sub) ? "0.8" : "0.7"}</priority>\n` +
      altsOf(p.sub).map(([l, s]) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${SITE + path(s, p.sub)}"/>`).join("\n") +
      (indexed("en", p.sub) ? `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE + path("", p.sub)}"/>` : "") + `\n  </url>`).join("\n") + "\n</urlset>\n";
  const robots = `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`;
  const llms = `# 1ms.dog

> Free browser tool: shows the visitor's exit IP (IPv4, IPv6, ISP/ASN, city, nearest Cloudflare edge, proxy/VPN/WebRTC
> hints) and times real HTTPS round trips from their browser to ${SERVICES.length} major services plus a local pack
> chosen by exit country. Everything runs client-side; no results are sent to 1ms.dog.

- Home: ${SITE}/ (also ${langs.slice(1).map(([, s]) => "/" + s + "/").join(", ")})
- Service pages: every one of the ${ALL.length} services has its own page in every language: ${ALL.map(x => `${SITE}/${x.id}/`).join(", ")}
- Group pages: ${GROUP_SUBS.map(g => `${SITE}/${g}/`).join(", ")}
- Service status from Tokyo (latency and uptime of every service, measured every hour by 1ms.dog's server in Tokyo): ${SITE}/status/ (data: ${SITE}/baseline.json)
- Services tested: ${SERVICES.map(s => serviceName(s, "en")).join(", ")}
- Speed grades (median HTTPS round trip): 1ms dog < 2 ms, Zoomies ≤ 30, Sprint ≤ 80, Trot ≤ 150, Stroll ≤ 300, Nap > 300, Not back = no connection in 5 s
`;

  // The command-line tool measures the same URLs: it reads this list on every run (and keeps a copy built in)
  const strip = ({ id, name, cat, url, m, raw, origin }) => ({ id, name, cat, url, ...(m && { m }), ...(raw && { raw }), ...(origin && { origin }) });
  const cliList = JSON.stringify({
    version: 1, services: SERVICES.map(strip), packs: Object.fromEntries(Object.entries(PACKS).map(([k, v]) => [k, v.map(strip)])),
    packOf: PACK_OF, langPack: Object.fromEntries(LANGS.map(([l, , , p]) => [l, p])),
    uses: USES.map(([use, ids, good, ok]) => ({ use, ids, good, ok })),
    telegram: SUBS.telegram.map(({ dc, city, cc, url }) => ({ dc, city, cc, url })), telegramOf: TG_DC_OF,
  }, null, 1) + "\n";

  // The only inline script is the pre-paint snippet, identical on every page: one hash covers the site.
  // connect-src / img-src allow any https host: the test fetches the services from the browser.
  // style-src needs 'unsafe-inline' for the tile colors (style="--c") and the inlined shiba's own <style>.
  const csp = ["default-src 'self'", `script-src 'self' 'sha256-${sha(PREPAINT)}'`, "style-src 'self' 'unsafe-inline'",
    "font-src 'self'", "img-src 'self' data: blob: https:", "connect-src 'self' https:", "manifest-src 'self'",
    "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join("; ");
  const headers = `# Generated by scripts/build.mjs
/*
  Content-Security-Policy: ${csp}
  Referrer-Policy: strict-origin-when-cross-origin
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Cross-Origin-Opener-Policy: same-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()
/assets/*
  Cache-Control: public, max-age=604800
/assets/share/*
  ! Cache-Control
  Cache-Control: public, max-age=0, must-revalidate
/assets/app.*
  ! Cache-Control
  Cache-Control: public, max-age=31536000, immutable
/assets/l.*
  ! Cache-Control
  Cache-Control: public, max-age=31536000, immutable
/assets/fonts/*
  ! Cache-Control
  Cache-Control: public, max-age=31536000, immutable
/flags/*
  Cache-Control: public, max-age=2592000
/og/*
  Cache-Control: public, max-age=604800
/llms.txt
  Access-Control-Allow-Origin: *
  Content-Type: text/plain; charset=utf-8
/services.json
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=3600
`;

  const files = { ["assets/" + jsName]: app, ["assets/" + cssName]: css, ["assets/" + iconsName]: iconsCss, ...stringFiles, "sitemap.xml": sitemap, "robots.txt": robots, "llms.txt": llms, "services.json": cliList, "_headers": headers };
  for (const p of pages) files[p.file] = p.html;

  const stale = [];
  for (const [name, text] of Object.entries(files)) {
    const url = new URL(name, pub);
    const current = await readFile(url, "utf8").catch(() => null);
    if (current === text) continue;
    if (check) { stale.push(name); continue; }
    await mkdir(new URL(".", url), { recursive: true });
    await writeRetry(url, text);
  }
  // pages no longer built (a landing page a language dropped, say): only index.html files, never assets
  const walk = async dir => (await readdir(new URL(dir, pub), { withFileTypes: true })).flatMap(e => e.isDirectory() ? [dir + e.name + "/"] : []);
  const dirs = [""];
  for (let i = 0; i < dirs.length; i++) if (!/^(assets|flags|og)\//.test(dirs[i])) dirs.push(...await walk(dirs[i]));
  for (const d of dirs) {
    const f = d + "index.html";
    if (files[f] || !(await readFile(new URL(f, pub)).catch(() => null))) continue;
    if (check) stale.push(f + " (old)"); else await rm(new URL(f, pub));
  }
  // old bundles
  const old = (await readdir(new URL("assets/", pub))).filter(f => /^(app|qr|status|svc|l\.[a-z-]+)\.[0-9a-f]+\.(js|css)$/.test(f) && !files["assets/" + f]);
  if (check && old.length) stale.push(...old.map(f => f + " (old)"));
  else for (const f of old) await rm(new URL("assets/" + f, pub));
  return { stale, pages: pages.length, sizes: { html: Math.max(...pages.map(p => p.html.length)), js: app.length, css: css.length } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  const r = await build({ check });
  if (check && r.stale.length) { console.error("out of date (run npm run build):\n  " + r.stale.join("\n  ")); process.exit(1); }
  console.log(`${r.pages} pages · largest HTML ${(r.sizes.html / 1024).toFixed(1)} KB · JS ${(r.sizes.js / 1024).toFixed(1)} KB · CSS ${(r.sizes.css / 1024).toFixed(1)} KB`);
}
