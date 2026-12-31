# Design notes and their technical reasons

What isn't obvious from the code: why things work the way they do, and what was measured to get there.

## The Tokyo baseline

`httpslatency baseline` (the CLI repository) measures every service from a server in Tokyo, the same way the page
does: one request to connect, then timed requests on the same connection, median. The page uses its `summary.json`
(`BASELINE` in `src/worker.js`, served as `/baseline.json`) in three places:

- **A mark on each lane** at the server's 24-hour median: a fixed point to read the ball against. Far right of the
  mark means the delay is on the visitor's route; slow from Tokyo too means the service.
- **The status page** (`/status/`): every service's latency now, a 24-hour line, uptime over 24 hours and 7 days,
  outages.
- **Route links**: a slow service is compared with its Tokyo time (below).

Why a server and not the Worker: a Worker can't split DNS, TCP and TLS times, its requests to services on Cloudflare
take Cloudflare's own network, and it runs near the visitor, so it is no fixed point.

The server needs no credentials for the site: it publishes static files read-only and the Worker fetches them (fresh
for a minute, the last good copy kept a week), so a dead server only means numbers that stop updating. Writing into
the site's storage (D1, KV) would have needed a Cloudflare token on the server.

## The round trip to a fixed place

After a full run the page sends 15 tiny text frames, one at a time, to an echo server over a WebSocket (`ECHO` in
`src/app.js`) and shows their median and jitter, the first frame not counted. It runs after the services so it never
shares the connection with their timing. The server greets with `{"v":1,"pop":"…"}` and echoes text frames verbatim
(up to 64 bytes, 60 messages or 30 seconds a connection, only from the site's origins). The privacy answer says that
this happens.

## First paint: the font preload is on trial (2026-11-19)

The page preloads `geist-latin.woff2` (29 KB). A lab A/B said removing it was faster: cold cache, 1440×900, 4× CPU,
variants interleaved, at Slow 4G (150 ms RTT, 200 KB/s) FCP was 964 ms with the preload and 756 ms without it, LCP
964 → 904 ms; at a 3G-like profile (400 ms RTT, 50 KB/s) 1,840 → 1,556 ms FCP and 2,156 → 1,748 ms LCP. The reason:
the preload runs at high priority beside the 12 KB render-blocking stylesheet, and with `font-display: swap` first
paint does not need the font. The dog image is not the bottleneck in the lab either: blocking it moves LCP to the h1
at about the same time.

It was removed on 2026-11-17 (`058e3f369`), and the field's p75 LCP then rose for three days: 2,164 ms before the
change → 2,512 → 2,720 ms (2026-11-19), with `#dogImg` the LCP element in 77% of desktop loads. The lab and the field
disagree, so the preload is back from 2026-11-19 to read 48 hours of p75 before deciding anything else (#132 item 1).
The dog's animation and its `fetchpriority` stay as they are; only the first frame became a still (see "The dog",
#179 item 3, approved 2026-12-12).

## Mobile first paint and layout stability (2026-12-28)

The 12-28 traffic snapshot put the home page's mobile first screen at h1 p75 ≈ 2.3 s (56% of the mobile load), and
`/facebook/` was in the top nine pages (141 visits). On phones the h1 is the LCP element, and it waited for the
render-blocking stylesheet while two high-priority preloads (the 29 KB Geist Latin font and the 10.7 KB still dog)
and the shell's tag-gateway script competed for the same slow connection. The 84 service favicon background images
in the stylesheet also started 84 requests at CSS parse time, and the exit row's height changed on mobile from the
56 px placeholder to 93 px (IPv4 + IPv6 wrap to two lines), shifting the summary.

Changes:

- The still-dog and font preloads now carry `media="(min-width: 721px)"`: desktop keeps both preloads exactly as
  before (#186, the still-dog preload decision is untouched), phones skip them. The font preload remains on trial
  for desktop as above; this only stops it competing on phones.
- `#dogImg` yields to the stylesheet with `fetchpriority="low"` (no `loading="lazy"`): the desktop preload keeps
  `fetchpriority="high"` and still starts the still early, while on a phone the image is discovered in the body but
  does not race the stylesheet; the desktop LCP is still the dog. A 2026-12-31 re-check of the desktop 1440×900
  mirror (including the shell-injected `/metrics/` script) compared the pre-P0 page, `loading="lazy"` +
  `fetchpriority="high"`, and `fetchpriority="low"`: pre-P0 LCP median 1,896–1,912 ms, lazy 1,768–1,780 ms, low
  1,788–1,792 ms; phone h1 LCP was 1,392–1,396 ms for both lazy and low (vs 1,452 ms without either). The lazy
  attribute was not the cause of the 2.1 s field p75 (the pre-P0 page was slower in the same mirror), and removing
  it avoids any browser's lazy-loading delay on the desktop LCP image while keeping the phone win.
- Service favicons moved out of the blocking CSS into `assets/svc.<hash>.css`; `src/app.js` injects it only when the
  `.field` is within 300 px of the viewport. A service page's single heading icon comes from `--svc` on `<body>`, so
  `/facebook/` and other service pages need no extra stylesheet or image request at all.
- On phones the exit row and its placeholder both reserve 93 px, and the exit header's EgressLens link is invisible
  (not `display:none`) until `app.js` gives it an `href`, so the link appearing no longer changes the header height.
  The dark ACCENT block in `src/base.css` was malformed (an extra `{` and `: };`), so dark mode kept the light
  `--ink`/`--ink-fg`; it is valid CSS again, which also gives the v12 share banner the theme's ink foreground.
- Long-tail pages got contextual links under the result without new HTML: check and speed everywhere, EgressLens on
  every service and group page (the AI page for ChatGPT/Claude/Grok/Copilot), and the unlock check on every covered
  service page and on groups with any covered service (`l_unlock` in all 10 languages). The home HTML stays within
  its 30 KB budget by stripping only line indentation at build time.

Measured on a local streaming mirror of the live shell HTML with the repository's `public/` assets, 375×667,
400 ms RTT / 400 kbps, 4× CPU, cold cache, three interleaved rounds (before → after, medians). The first pass below
served the HTML saved without a browser UA, so it did not carry the gateway's `/metrics/` script; the 2026-12-31
desktop check added it (the absolute numbers move, the relative result holds: home h1 LCP in the mirror with
`/metrics/` is ~1.39 s for the current page, ~1.74 s live):

- home `/zh-cn/`: FCP 1,964 → 1,120 ms, h1 LCP 2,036 → 1,184 ms, CLS 0.20 → 0.004, load 10.26 → 3.66 s.
- `/zh-cn/facebook/`: FCP 1,996 → 1,120 ms, LCP 1,996 → 1,172 ms, CLS 0.024 → 0.
- desktop 1440×900 home (with `/metrics/`): pre-P0 1,896–1,912 ms → current (`fetchpriority="low"`, desktop
  preload high) 1,788–1,792 ms.

The old-kernel pass also added call-site fallbacks in `src/app.js` and `src/lib.mjs` for `Promise.allSettled`,
`Object.fromEntries`, `Array.prototype.flat`, `Intl.PluralRules`, `Intl.DisplayNames` and a missing `AbortController`
(a fake signal is marked and dropped before `fetch`, as the shell does). A browser run with those APIs deleted still
rendered the exits, finished `/facebook/` and a full home test, and produced a share link; `npm test` also forbids
the removed APIs in the built bundles. `npm run legacy` passes.

## Which exit is the proxy

The label comes from the network's name, not from the route: an exit whose organization matches the hosting/VPS/cloud
list in `src/lib.mjs` (`DC_RE`) reads as Proxy, anything else as Direct. Nothing in the browser proves which line is
the visitor's own, so the list is the evidence used. Fastnet Data, a US hoster, was missing (2026-11-17): a visitor
whose split-tunnel proxy exits there saw two "Direct" exits. Add a provider when a report shows the same. The device
timezone is deliberately not part of the label (it is not proof of location); it only adds the note under the list
when no exit is in the timezone's country.

## Route and ping links

A slow service's time is followed by two icons: a route icon links to Route Trace (`<meta name="trace">`) and a ping
icon to Global Ping (`<meta name="ping">`, 18 locations, packet loss included), each with the host the page timed
filled in. Shown when the service didn't answer, or is past 150 ms **and** over twice the Tokyo median and 50 ms
more (the line `httpslatency --compare` also marks): slow here, not slow everywhere. Without the baseline, past
150 ms is enough. Both sit inside the time's column, which is wide enough for the number and both links, so the
field's lanes keep their width.

## The installer and release mirror

`/i`, `/i.ps1` and `/dl/…` serve the command-line tool's releases from GitHub: `curl -fsSL https://1ms.dog/i | sh`
works where GitHub is slow or blocked, and the installers and the tool's self-update ask the mirror before GitHub.
GitHub itself answers 5xx or drops a connection for a minute now and then (2026-11-09 07:39 UTC: five 502s in 90
seconds turned the weekly `check` red on every install route). So these routes are not allowed to fail just because
GitHub did:

- the ask for the newest release (`/releases/latest`, a HEAD) is tried twice, a second apart; a 4xx is not retried;
- the version is kept for 10 minutes, and the last version GitHub gave is kept for a week: when both asks fail, that
  older tag is served, and `/i` still installs that release from GitHub;
- a release file is fetched once and kept immutable; if that fetch fails while the tag is known, the client is sent
  to GitHub's copy of the same file (the documented installers follow redirects);
- with no tag ever seen, `/v` answers 503 with a sentence saying GitHub is the problem (the outage the weekly
  `check` must see), while `/i` and `/i.ps1` answer 200 with a short script that says so and exits 1 (or throws):
  a 5xx would make `curl -fsSL … | sh` write nothing, and `sh` would then exit 0 on empty input, looking like a
  successful install that installed nothing. `/dl/latest/<file>` points at GitHub's own `latest/download/` (which
  needs no tag).

## Long-tail pages: visible answers

A service, category or region page tests one thing, so outside the result panel it was only the intro and a call to
action: about 600 characters of visible text on `/zh-cn/chatgpt/` when Bing started sending traffic there
(2026-12-15, 23 visits in a day). The help dialog already holds the answers, but a search visitor and a crawler
don't open it. Since #187 item 2 (2026-12-16) every long-tail page (the `one,grp` variant) ends its `<main>` with
a visible `<section class="faq card">` holding the page's own facts (peers, edge network) and four general
questions from `docs` (how latency is measured, why it differs from ping, what the dog speeds mean, where the
data goes), in the same words as the dialog. On group pages the result field comes before this block; a service
page has no field, so the answers sit right under the call to action. No new copy and no `FAQPage` markup: the
strings are reused, so all 10 languages stay in sync automatically, and the home page keeps the dialog only
because its HTML is at the 30 KB budget. The result links (`#vLinks`, rendered by `src/app.js`) add the exit view and
the unlock check where they apply, so service and group pages link to the related tools without adding HTML bytes. The largest long-tail page is 24.8 KB after the block; `npm test` pins
the block, its four fixed answers and the home page's exemption.

## Service favicons on field rows and service pages

- The icons already downloaded for the status page (`/assets/svc/`, `scripts/icons.mjs`, by the brand's own domain;
  the generic 16 px globe is refused) are reused as each service's favicon: before its name in every field row
  (home, category, region and Telegram's parts) and before a service page's heading (2026-12-18). The row icons are
  CSS `::before` backgrounds keyed by the row's existing id (`#t-<id>`) and the service page's `<body data-svc="<id>">`,
  so no markup or image tags are added to the 30 KB HTML budget; the dynamically redrawn local-pack rows get the
  same icon from CSS. Since 2026-12-28 the row rules live in a separate `assets/svc.<hash>.css` loaded when the field
  nears the viewport (the heading rule uses `--svc` on `<body>`), so they no longer compete with the first screen.
  Careem has no icon and keeps an empty 16 px so names line up; the five Telegram data-centre
  rows use Telegram's icon. The name column widened from 100 to 112 px on field rows and 150 to 200 px on group
  pages (120 px on phones) so the longest localized names still fit beside the icon.
- The icon library was audited on 2026-12-18: Google's favicon cache served several stale or wrong assets (Bilibili's
  old pink icon with a "WEB" ribbon, WeChat's old single speech bubble, Grab's old green app tile, Talabat's old
  maroon app icon, Azure's Microsoft squares, and nothing for Careem). `scripts/icons.mjs` now maps the CDN-hosted
  services (douyin, niconico, naver, lazada, grab, talabat) to their brand domain, and `SOURCE` pins the brand's
  current artwork for those services: Bilibili's blue TV favicon, WeChat's two-bubble logo from wechat.com, Grab's
  green wordmark from grab.com, Talabat's orange wordmark (kept in `scripts/icon-sources/talabat.svg` because
  talabat.com blocks plain fetches), Careem's favicon, and Azure's blue A logo. WhatsApp's vector icon and larger
  Shopee/TikTok artwork replace blurry 23–32 px copies. `SOURCE` icons are rendered to 64×64 transparent PNGs (wide
  wordmarks are centred). The stale LINE icon entries and files were removed, and `npm test` checks every service has
  an icon file and a CSS rule.

## The status page

- Same header and help dialog as every page. Its HTML is about 36 KB (84 rows plus the help), so its own budget is
  40 KB; the other pages keep 30 KB (the help dialog's answers are the biggest part).
- Service icons are downloaded once at build time (`scripts/icons.mjs`, Google's favicon service, by the brand's own
  domain; the generic 16 px globe is refused) and served from the site: opening the page asks nothing of the
  services or a favicon service. Copilot's icon comes from elsewhere (the favicon service gives Bing's).
- The 24-hour line is scaled to each service's own range (at least 10 ms or a fifth of its median tall), so a steady
  service is flat and a jump shows; a dotted base line keeps the column readable before a day has filled it.

## Service URLs

- A URL must be answered by the service's edge: favicons, `generate_204`, `/cdn-cgi/trace` for services on
  Cloudflare, robots.txt. A URL answered by the application server adds its work to the time (Gemini's favicon took
  430 ms of server time).
- `raw: true` drops the cache-busting query where it makes the CDN go back to its origin every time (Nintendo's
  favicon on Fastly: about 200 ms of S3 time until it was made raw).
- Services change headers without notice: Careem's favicon started sending `Cross-Origin-Resource-Policy:
  same-origin`, so the browser dropped it and the page showed it as not back; it is timed on its Cloudflare trace
  instead. The daily `verify --far` catches these.

## Exit checks

- The rules are not this repository's: `src/egress.js` is a verbatim copy of the shell's `src/egress.js` (VERSION 7,
  commit `414073e`), and the shell's `docs/egress-contract.md` is the source. Change the rules there and re-vendor;
  do not edit the tables here.
- Two anchors answer which route an exit takes (`path`: `cn`, `intl`, `both`, `other`, `unknown-path`). Whether the
  exit itself is direct or a proxy (`kind`) comes from its own network (organization, ASN, VPN name, WARP). The two
  are kept apart on purpose: a direct exit can still follow neither anchor, and an anchor matching does not make a
  proxy direct. The page shows only `kind` (直连 / 代理); `path` stays on the group as evidence. An exit with no
  organization or ASN is `unknown` and gets no label, never 直连.
- Where the anchors live is deploy-time data, not repository content (the shell's `docs/tool-contract.md` §2): the
  page reads `<meta name="ms-anchors" content="cn=…;intl=…">`, which the site's front Worker injects for every tool
  page (the shell's `src/fragments.js`, from its own Worker variables). This repository's Worker does not rewrite
  pages and the build does not carry the value; the repo holds no probe address. With no meta both probe checks
  reject at once: the panel still shows every exit the other checks saw, with no path evidence. CI and local builds
  run that fallback, and the tests cover it.
- The anchors take the page token the shell signs into `<meta name="ms-auth">` (docs/tool-contract.md "端点鉴权"):
  `Authorization: Bearer …` on those two requests only. A token within a minute of expiry is refreshed from
  `/_ms/token` before measuring, and any 401 does the same and retries exactly once; a second failure (or no token)
  leaves that probe unavailable, like the no-meta case. Without the meta no header is sent at all.
- The third-party checks (`ip.sb`, `ipinfo.io`, `ipip.net`, Cloudflare, the IPv4-only and IPv6-only hosts, WebRTC)
  still run and feed the same grouping, so the panel keeps showing every exit it can see.
- The mainland anchor is requested only when the visitor is likely in mainland China: the site's edge (`/_ms/me`)
  says CN, or the device's timezone is CN (a proxy can hide the first but not the clock). For anyone else the
  request would be a cross-border wait that usually cannot answer, so it is skipped and the panel is not held for
  its timeout (2.5 s when it is asked). Measured on a simulated US visitor: no request to the probe, panel filled in
  about a second instead of waiting for it.
- Cloudflare's network is a proxy exit whether WARP is on or off (its ASN 13335 is in the shared table, and an
  organization named Cloudflare matches the list too); WARP only changes the reason, `warp` instead of `dc`.
- VERSION 7 (`414073e`) carries the IANA timezone table (each zone keeps the country of its place, not of its link target) and the rules the page relies on: the IPv4-only and IPv6-only checks are marked
  `stack: true` so the core compares them with the reference exit of their own family (a dual-stack line is not
  "split" just because its two addresses differ), WebRTC is compared by network rather than by exact address, and
  the page keeps no tables of its own.

## The dog

- An inline SVG animated with SMIL; its speed follows the result (`dogSpeed()` changes the animations' durations).
  Moods are classes on the stage, and its colors stay the same in every mood.
- Motion comes from a rig of nested groups (body, flip, head, tail, shadow; ears cut out of the head with a mask and
  redrawn from it) with squash and stretch, rolls, belly up, tilts, chomps, sniffs, eyes that follow the pointer.
- Pivots use `transform-box: view-box` with origins in the part's own coordinates; `fill-box` drifted.
- The SVG shows past its own frame (`overflow: visible`) so a roll or belly up isn't cut off.
- On phones the road is as wide as the dog and under its feet; `touch-action: manipulation` on the dog keeps repeated
  taps from zooming iOS Safari.
- The dog's element is looked up once: an ad blocker can take it off the page, and the pointer-following must then do
  nothing instead of throwing.
- The first frame is a still, not the animation (#179 item 3, 2026-12-12): `#dogImg` points at `assets/shiba-still.webp`,
  a 480×270 WebP of the same drawing (10 KB against the animated SVG's 18 KB on the wire), and `inlineDog()` fetches
  and inlines `shiba-run.svg` after the image loads, so the dog starts running once the page is up. The still is the
  largest element on most desktop loads, so its transfer is the LCP: at 400 ms RTT / 400 kbps the median fell from
  2,812 ms to about 2,000 ms (a small local mirror serving both variants, brotli on, 4× CPU); at 4G (150 ms /
  1.6 Mbps) LCP was already about 900 ms after the shell moved its head scripts behind the stylesheet (2026-12-12,
  shell `9b71c22`). A raster smaller than the SVG is the point: the SVG itself is 158 KB raw and 13.6–17.8 KB
  compressed, and svgo saved nothing (its paths are the bulk), so stripping SMIL from it does not help.
- A visitor who set "reduce motion", or whose connection reports a data saver (`navigator.connection.saveData`),
  keeps that still: `queueDogRig()` returns before fetching the animated SVG, so no 18 KB download, no inlining and
  no SMIL (#180). The CSS already stops the remaining animations under `prefers-reduced-motion`.
- The still is preloaded from the head (#186 item 2, 2026-12-15): `<link rel="preload"
  href="/assets/shiba-still.webp" as="image" fetchpriority="high">` sits beside the font preload, before the
  render-blocking stylesheet, so the request starts before `#dogImg` is reached in the body. Streaming local mirror
  of the live page, interleaved A/B (1440×900, 400 ms RTT / 400 kbps, 4× CPU, cold cache, 6 rounds per variant):
  LCP median 1,712 → 1,578 ms, the image request moved from 724 ms to 458 ms. At 375×667 the LCP is `h1` and the
  preload made no difference. The image itself, the animated SVG handoff and the `reduced-motion` / `saveData`
  branches stay as they are; RUM desktop p75 is read for a week. The `data-paths` JSON attribute moved to single
  quotes (~200 bytes saved per page) so the four longest home pages stay under the 30 KB HTML budget.
- The balls that come back are squares built from `width` + `padding-bottom`, not `aspect-ratio`: in Safari 27 an
  absolutely positioned element whose `left` and `bottom` animate and whose height is `auto` ignores the ratio and
  stretches to the container's height, so the balls became tall ellipses flying over the dog (seen on 2026-11-23).
  The padding percentage resolves against the container's width, so the box stays square in every browser.

## Icons the page builds itself

Dark Reader (and similar extensions) replaces every `<svg>` with an image loaded from its serialized `outerHTML` as
`data:image/svg+xml`. A DOM namespace is not an attribute, so the serialization of a parsed element has no `xmlns`, and
the standalone document then fails to decode (#146). The shell's front Worker adds `xmlns` to the svgs already in the
HTML; the ones the page's scripts build at runtime (the external-link icon, the route and Global Ping icons, the
GitHub mark in the command-line dialog, and the status page's 24-hour lines) must carry it themselves, as must the
compare page's share button, which this repository's Worker writes into the HTML. `npm test` fails on a runtime `<svg`
without it, and the Worker test checks the compare page's.

## A page's script must start without the network

The script draws the result links and the exit panel before any request answers. A throw in that first pass leaves
the page on "finding your exit IP" forever: nothing measures, no result, no share button, and the same in every
language. On 2026-12-06 `/disneyplus/` did exactly that (#169): the sentence for the "unlock check" link looked the
service up in the global list, but Disney+ is only in a regional pack, the lookup found nothing and `serviceName` read
`.names` of `undefined`. ESPN, Target and the other local favorites had the same latent bug, waiting on the same
"does this service have an unlock page" branch.

So a service is looked up by id across the global list **and** the packs (`byId` in `src/app.js`), and `npm test`
starts every page's script against a synthetic DOM (`test/smoke.mjs`) with a network that never answers: the home,
group and status pages in both markets, and every service page — global and local — in two languages. The test fails
if the script throws or if the result links are not drawn. Running the script in a real browser (`npm run dev`) is
still the fuller check for anything that needs layout or painting.

## Words

- A local brand whose name is written in another script carries `names` in `src/services.mjs` for all 10 languages
  (百度 / Baidu / ビリビリ), and every place that prints a service's name reads it through `serviceName`
  (`src/lib.mjs`): pages and titles, the status page, share previews, the share card and the compare view. `npm test`
  fails if a non-Latin name has no `names`, or if any language is missing. The Chinese and Japanese pages keep the
  brands' own writing.

- Counted lines use the language's plural forms (`key_one`, `key_few`, `key_many`, `key_other`, picked with
  `Intl.PluralRules`); the build ships a form only to the languages that have it.
