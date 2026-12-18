#!/usr/bin/env node
// Downloads each service's icon once into public/assets/svc/<id>.<ext> and lists them in src/icons.json, so the status
// page, the field rows and a service page's heading show them from this site: no request to the services or to a
// favicon service when someone opens a page. Run when a service is added and commit the output.
// Source: Google's favicon service at build time, by the brand's own domain (the timed URL is often a CDN host whose
// icon isn't the brand's); an icon it doesn't know comes back as its generic 16 px globe, which is refused. A service
// with no icon keeps the space empty (Careem), and rerunning keeps an icon it can't fetch again.
//
// SOURCE entries bypass Google: its cache serves stale logos (Bilibili's old pink icon with a "WEB" ribbon, WeChat's
// old single speech bubble, Grab's old app tile, Talabat's old maroon app icon, Azure's Microsoft squares). Those come
// from the brand's own current asset instead (official SVG is rendered to a 64px square PNG; wide wordmarks are centred
// on a transparent square). talabat's logo sits behind Cloudflare and is kept in icon-sources/; update it by hand.
// Usage: node scripts/icons.mjs [id …]
import { mkdir, readFile, readdir, writeFile, rm } from "node:fs/promises";
import { Resvg } from "@resvg/resvg-js";
import { SERVICES, PACKS } from "../src/services.mjs";

const out = new URL("../public/assets/svc/", import.meta.url), list = new URL("../src/icons.json", import.meta.url);
await mkdir(out, { recursive: true });
// the brand's domain, where the timed host isn't it
const DOMAIN = {
  gemini: "gemini.google.com", wikipedia: "wikipedia.org", spotify: "spotify.com", x: "x.com", instagram: "instagram.com", whatsapp: "whatsapp.com",
  telegram: "telegram.org", npm: "npmjs.com", dockerhub: "hub.docker.com", steam: "store.steampowered.com", epic: "epicgames.com",
  akamai: "akamai.com", cloudfront: "aws.amazon.com", "google-cdn": "cloud.google.com", fastly: "fastly.com", azure: "azure.microsoft.com",
  kakao: "kakaocorp.com", coupang: "coupang.com", flipkart: "flipkart.com", deepseek: "deepseek.com", "yahoo-tw": "tw.yahoo.com",
  playstation: "playstation.com", zalando: "zalando.de", careem: "careem.com", line: "line.me",
  douyin: "douyin.com", niconico: "nicovideo.jp", naver: "naver.com", lazada: "lazada.sg", grab: "grab.com", talabat: "talabat.com",
};
// current brand artwork, fetched straight from the service instead of Google's cache (see the header)
const SOURCE = {
  bilibili: "https://i0.hdslb.com/bfs/static/jinkela/long/images/favicon.ico",
  wechat: "https://newres.wechat.com/t/fed_upload/08b92997-2415-408f-b706-442ed4ede518/OTE0YTAw.png",
  grab: "https://assets.grab.com/wp-content/uploads/media/grab_logo.png",
  careem: "https://careem.com/favicon.ico",
  azure: "https://cdn-dynmedia-1.microsoft.com/is/content/microsoftcorp/acom_social_icon_azure",
  whatsapp: "https://static.whatsapp.net/rsrc.php/y1/r/FJbTMJqMap7.svg",
  shopee: "https://deo.shopeemobile.com/shopee/shopee-pcmall-live-sg/assets/icon_favicon_1_96.47b45a82b9b054b7.png",
  tiktok: "https://www.tiktok.com/apple-touch-icon.png",
};
const SOURCE_FILE = { talabat: new URL("./icon-sources/talabat.svg", import.meta.url) };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

function kind(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { ext: "png", w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.length > 8 && b.readUInt32BE(0) === 0x00000100) {
    // the largest frame: an .ico lists every size (16 x 16 first, 256 last)
    let w = 0;
    for (let i = 0, n = b.readUInt16LE(4); i < n; i++) w = Math.max(w, b[6 + i * 16] || 256);
    return { ext: "ico", w };
  }
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return { ext: "jpg", w: 64 };
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return { ext: "webp", w: 64 };
  if (b.length > 6 && b.toString("latin1", 0, 3) === "GIF") return { ext: "gif", w: b.readUInt16LE(6) };
  return null;
}
// an icon is stored as 64×64 PNG: scale to fit (svg or raster), centre on a transparent square
const SIZE = 64;
const fitBox = (w, h) => { const k = Math.min(SIZE / w, SIZE / h); return { x: (SIZE - w * k) / 2, y: (SIZE - h * k) / 2, w: w * k, h: h * k }; };
function svgSize(svg) {
  const vb = /viewBox\s*=\s*"\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/i.exec(svg);
  if (vb) return { w: +vb[1], h: +vb[2] };
  const w = /\bwidth\s*=\s*"([\d.]+)/i.exec(svg), h = /\bheight\s*=\s*"([\d.]+)/i.exec(svg);
  return w && h ? { w: +w[1], h: +h[1] } : null;
}
function renderSvg(svg, size) {
  return new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
}
function svgToSquare(text) {
  const box = svgSize(text) || { w: SIZE, h: SIZE }, b = fitBox(box.w, box.h);
  const inner = text.replace(/^\s*(?:<\?xml[^>]*>\s*)?<svg\b[^>]*>/i, "").replace(/<\/svg>\s*$/i, "");
  const outer = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}"><svg x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" viewBox="0 0 ${box.w} ${box.h}">${inner}</svg></svg>`;
  return renderSvg(outer, SIZE);
}
function pngToSquare(buf, w, h) {
  // a square PNG small enough is kept as it is; everything else goes through the SVG renderer at 64 px
  if (w === h && w <= SIZE) return null;
  const b = fitBox(w, h);
  const outer = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}"><image href="data:image/png;base64,${buf.toString("base64")}" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" preserveAspectRatio="none"/></svg>`;
  return renderSvg(outer, SIZE);
}

const ALL = [...SERVICES, ...Object.values(PACKS).flat()].filter((x, i, a) => a.findIndex(y => y.id === x.id) === i);
const icons = JSON.parse(await readFile(list, "utf8").catch(() => "{}"));
const only = process.argv.slice(2);
let bad = 0;
for (const s of ALL.filter(s => !only.length || only.includes(s.id))) {
  const domain = DOMAIN[s.id] || new URL(s.url).host;
  let got = null, why = "";
  try {
    if (SOURCE[s.id] || SOURCE_FILE[s.id]) {
      const r = SOURCE_FILE[s.id] ? null : await fetch(SOURCE[s.id], { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15000) });
      const b = SOURCE_FILE[s.id] ? await readFile(SOURCE_FILE[s.id]) : Buffer.from(await r.arrayBuffer());
      if (r && !r.ok) throw new Error(String(r.status));
      const ct = r ? r.headers.get("content-type") || "" : "";
      if (/svg/i.test(ct) || /^\s*(?:<\?xml[^>]*>\s*)?<svg\b/i.test(b.toString("utf8", 0, 200))) {
        got = { b: svgToSquare(b.toString("utf8")), k: { ext: "png", w: SIZE } };
      } else {
        const k = kind(b);
        if (!k || k.w <= 16) throw new Error(k ? `${k.w} px ${k.ext}` : "not an image");
        const sq = k.ext === "png" ? pngToSquare(b, k.w, k.h) : null;
        got = sq ? { b: sq, k: { ext: "png", w: SIZE } } : { b, k };
      }
    } else {
      const r = await fetch(`https://www.google.com/s2/favicons?domain=${domain}&sz=64`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15000) });
      const b = Buffer.from(await r.arrayBuffer()), k = kind(b);
      if (r.ok && k && k.w > 16) got = { b, k };
      else why = `${r.status}, ${k ? k.w + " px " + k.ext : "not an image"}`;
    }
  } catch (e) { why = e.message; }
  if (!got) { console.log(`✖ ${s.id} (${domain}) ${why}`); bad++; continue; }
  if (icons[s.id] && icons[s.id] !== `${s.id}.${got.k.ext}`) await rm(new URL(icons[s.id], out)).catch(() => {});
  icons[s.id] = `${s.id}.${got.k.ext}`;
  await writeFile(new URL(icons[s.id], out), got.b);
  console.log(`✓ ${s.id} (${domain}) ${got.k.w}px ${got.k.ext} ${got.b.length} B`);
}
const kept = Object.fromEntries(ALL.filter(s => icons[s.id]).map(s => [s.id, icons[s.id]]));
await writeFile(list, JSON.stringify(kept, null, 1) + "\n");
// drop icon files of services that no longer exist (line-tw, line-sea)
const used = new Set(Object.values(kept));
for (const f of await readdir(out)) if (!used.has(f)) await rm(new URL(f, out));
if (bad) process.exitCode = 1;

