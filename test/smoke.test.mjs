// Every page's script, started with no network: it must not throw and must draw its chrome (the links under the
// verdict) before anything has answered. /disneyplus/ broke this in all 10 languages on 2026-12-06 (#169): the
// "unlock check" link looked its service up in the global list only, found nothing for a local favorite, and the
// exception stopped the script before the exit panel or the test started. test/smoke.mjs is the synthetic DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { runPage } from "./smoke.mjs";
import { SERVICES, PACKS, SCALE, CATS, USES, SUBS, TG_DC_OF, UNLOCK } from "../src/services.mjs";
import { serviceName } from "../src/lib.mjs";

const root = new URL("../", import.meta.url);
const src = await readFile(new URL("src/app.js", root), "utf8");
const lib = (await readFile(new URL("src/lib.mjs", root), "utf8")).replace(/^export /gm, "").replace(/^import .*;\n/gm, "");
const core = (await readFile(new URL("src/egress.js", root), "utf8")).replace(/^export /gm, "");
const svc = { list: SERVICES.map(({ via, origin, ...s }) => s), packs: PACKS, scale: SCALE, cats: CATS, uses: USES, subs: SUBS, tgDcOf: TG_DC_OF, unlock: UNLOCK };
const PATH = { en: "", "zh-CN": "zh-cn/" };
// the shell's tool addresses (<meta name="<id>">): present here, so every branch that makes a link is taken
const META = Object.fromEntries(["check", "speed", "egress", "unlock", "ipv6", "who", "asn", "ipqs", "trace", "ping"].map(id => [id, { content: "https://" + id + ".1ms.dog" }]));
const strings = {};
for (const lang of Object.keys(PATH)) strings[lang] = (await import(`../src/i18n/${lang}.mjs`)).default;

function open(lang, data) {
  const { sandbox, calls, src: code } = runPage({ src, core, lib, svc, lang, strings: strings[lang], data, meta: META });
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return calls;
}
const page = (lang, { spot = null, set = null, pack = "na" } = {}) => ({
  lang, pack, spot, set, paths: Object.fromEntries(Object.entries(PATH).map(([l, s]) => [l, "/" + s + (spot ? spot + "/" : set ? (set.kind === "cat" ? set.id : "region/" + set.id) + "/" : "")])),
});

test("every page starts without throwing: the home, group and status pages in both markets", () => {
  for (const lang of Object.keys(PATH)) {
    for (const d of [page(lang, { pack: "na" }), page(lang, { pack: "cn" }), page(lang, { set: { kind: "cat", id: "ai", name: "AI" } }),
      page(lang, { set: { kind: "region", id: "kr", name: "Korea" } })]) {
      const path = d.paths[lang];
      assert.doesNotThrow(() => open(lang, d), lang + " " + path + " throws on open");
      // the links under the result are drawn at start, before any request: this is what stayed empty on /disneyplus/
      const calls = open(lang, d);
      assert.match(calls.html["#vLinks"] || "", /https:\/\/check\.1ms\.dog/, lang + " " + path + ": the result links are not drawn");
      if (d.set && (d.set.id === "ai" || d.set.id === "video" || d.set.id === "social"))
        assert.match(calls.html["#vLinks"] || "", /https:\/\/unlock\.1ms\.dog/, lang + " " + path + ": a group with unlock services links the unlock check");
      if (d.set) assert.match(calls.html["#vLinks"] || "", /https:\/\/egress\.1ms\.dog/, lang + " " + path + ": a group page links the exit view");
    }
  }
});

test("every service page starts and links the unlock check for the services it covers, locals included (#169)", () => {
  const all = [...SERVICES, ...Object.values(PACKS).flat()];
  for (const lang of Object.keys(PATH)) {
    for (const s of all) {
      const d = page(lang, { spot: s.id, pack: "na" });
      let calls;
      assert.doesNotThrow(() => { calls = open(lang, d); }, lang + " " + d.paths[lang] + " throws on open");
      const links = (calls.html["#vLinks"] || "").replace(/<svg[\s\S]*?<\/svg>/g, "");
      // a service the unlock check has a page for links it, with the service's own name in the sentence
      if (UNLOCK[s.id]) {
        const dir = lang === "en" ? "/" : "/" + lang.toLowerCase() + "/";            // every tool uses the page language's folder
        assert.ok(links.includes("https://unlock.1ms.dog" + dir + UNLOCK[s.id] + "/"), lang + " " + d.paths[lang] + ": no unlock link");
        assert.ok(links.includes(serviceName(s, lang)), lang + " " + d.paths[lang] + ": the unlock sentence does not name " + s.id);
      }
      // every service page links the exit view (AI services through their AI page); check is there too
      assert.match(links, /https:\/\/egress\.1ms\.dog/, lang + " " + d.paths[lang] + ": no egress link");
      assert.match(links, /https:\/\/check\.1ms\.dog/, lang + " " + d.paths[lang] + ": no check link");
    }
  }
});
