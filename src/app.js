// 1ms.dog home: finds every exit the visitor's traffic leaves from (local and proxy), then times HTTPS round trips to
// the services in src/services.mjs, all from the browser. Nothing is sent to 1ms.dog. The build prepends `const SVC`.
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const D = JSON.parse($("#data").textContent);
  // a shared result opens at <page>r/<code>, two compared at <page>c/<a>/<b> (src/lib.mjs); the page itself is the path before it
  const RLINK = /\/r\/([^/]+)\/?$/.exec(location.pathname), CLINK = /\/c\/([^/]+)\/([^/]+)\/?$/.exec(location.pathname), XLINK = RLINK || CLINK;
  const PAGE = XLINK ? location.pathname.slice(0, XLINK.index + 1) : location.pathname.replace(/\/?$/, "/");
  const L = window.L1MS || {}, LANG = D.lang;                  // strings: /assets/l.<lang>.<hash>.js, loaded first
  const t = (k, v) => v ? fillIn(L[k] ?? k, v, L.josa_fin) : L[k] ?? k;
  const tn = (k, n, v) => t(pluralKey(L, k, n, LANG), v);   // a counted line, in the right plural form
  const nm = svc => serviceName(svc, LANG);                  // a service's name in this page's language (src/lib.mjs)
  // Every service page has one of its own; a local favorite (Disney+, ESPN, LINE…) is only in a regional pack, not in
  // the global list, so a lookup in SVC.list alone finds nothing (that crashed /disneyplus/ on 2026-12-06, #169).
  const byId = id => [...SVC.list, ...PACK_SERVICES].find(s => s.id === id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Small call-site fallbacks for browsers that lack newer built-ins (Safari 11/12, Chrome < 76): the bundle is
  // built to ES2019 syntax, but missing functions still throw at the call site (docs/decisions.md).
  const fromEntries = pairs => { const o = {}; for (const p of pairs) o[p[0]] = p[1]; return o; };
  const settleAll = ps => Promise.all(ps.map(p => Promise.resolve(p).then(v => ({ status: "fulfilled", value: v }), e => ({ status: "rejected", reason: e }))));
  const PACK_SERVICES = [].concat(...Object.values(SVC.packs));
  // AbortController is missing before Safari 12.1 / Chrome 66; a fake signal is marked so fetch calls below drop it
  // instead of failing the AbortSignal type check (the shell does the same on 1ms.dog, this covers self-hosted copies).
  const newCtl = () => {
    if (typeof AbortController === "function") return new AbortController();
    let aborted = false; const ls = [];
    const signal = { __msFake: 1, get aborted() { return aborted; }, addEventListener(t, f) { if (t === "abort") ls.push(f); }, removeEventListener(t, f) { const i = ls.indexOf(f); if (i >= 0) ls.splice(i, 1); } };
    return { signal, abort() { if (aborted) return; aborted = true; for (const f of ls.slice()) { try { f(); } catch (e) {} } } };
  };
  const doFetch = (u, o) => {
    if (o && o.signal && o.signal.__msFake) { const c = {}; for (const k in o) if (k !== "signal") c[k] = o[k]; o = c; }
    return fetch(u, o);
  };
  // Service favicons (84 background images) load only when the field is near the viewport, so they do not compete
  // with the first screen or the exit checks on phones; a service page's heading icon comes from --svc on <body>.
  const loadIcons = () => {
    if (typeof SVC_CSS !== "string" || !SVC_CSS || document.getElementById("svcCss")) return;
    const l = document.createElement("link"); l.rel = "stylesheet"; l.id = "svcCss"; l.href = SVC_CSS; document.head.appendChild(l);
  };
  const fieldEl = $(".field");
  if (fieldEl) {
    if (window.IntersectionObserver) {
      const io = new window.IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { loadIcons(); io.disconnect(); } }, { rootMargin: "300px 0px" });
      io.observe(fieldEl);
    } else loadIcons();
  }
  // A visitor who asked for less motion, or for fewer downloads, keeps the still dog: the running animation is
  // decoration, and the animated SVG is 18 KB on the wire (#180)
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  // Connection Checkup (check.1ms.dog; 1ms-shell docs/checkup.md) frames the home page with ?embed=checkup. Only when
  // the framing page is the one the shell names in <meta name="check">: anything else opens as the normal page.
  const CHECK = (() => {
    const m = document.querySelector('meta[name="check"]');
    if (D.spot || D.set || !m || window.parent === window || new URLSearchParams(location.search).get("embed") !== "checkup") return null;
    try { const o = new URL(m.content).origin; return new URL(document.referrer).origin === o ? o : null; } catch (e) { return null; }
  })();
  const post = msg => { if (CHECK) window.parent.postMessage({ ms: "checkup", v: 1, tool: "home", ...msg }, CHECK); };
  if (CHECK) {
    document.documentElement.classList.add("embed");          // layout.css hides all but the exits, numbers and services
    const b = document.createElement("base"); b.target = "_blank"; document.head.append(b);   // links leave the frame
  }
  // embedded, the page changes no preference (the checkup's run isn't the visitor choosing anything)
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { if (!CHECK) try { localStorage.setItem(k, v); } catch (e) {} } };
  const K = { theme: "1ms:theme", lang: "1ms:lang", pack: "1ms:pack", mask: "1ms:mask", auto: "1ms:auto", hist: "1ms:hist" };
  const country = cc => { try { return regionName(cc, LANG); } catch (e) { return cc; } };
  const flag = cc => /^[A-Z]{2}$/.test(cc || "") ? `<img class="flag" src="/flags/${flagCode(cc)}.svg" alt="" width="20" height="15">` : "";
  /* @lib */
  const bust = u => u + (u.includes("?") ? "&" : "?") + "_1ms=" + Math.random().toString(36).slice(2, 10);
  // Built to ES2019 syntax, but a missing function still throws: AbortSignal.timeout (Safari 16, Chrome 103) and
  // Promise.any (Safari 14, Chrome 85) would stop the exit check on older browsers, so they are written out here
  const timeout = ms => { const c = newCtl(); setTimeout(() => c.abort(), ms); return c.signal; };
  const anyOf = ps => new Promise((ok, no) => { let left = ps.length; if (!left) no(); for (const p of ps) Promise.resolve(p).then(ok, () => { if (!--left) no(); }); });

  /* ---------- theme and language (synced across the 1ms.dog tools) ---------- */
  const thBtn = $("#theme"), TH = ["system", "light", "dark"];
  const applyTheme = th => {
    if (th === "light" || th === "dark") document.documentElement.setAttribute("data-theme", th); else document.documentElement.removeAttribute("data-theme");
    thBtn.dataset.th = th; thBtn.title = t("th_" + th); thBtn.setAttribute("aria-label", t("th_" + th));
  };
  applyTheme(TH.includes(store.get(K.theme)) ? store.get(K.theme) : "system");
  thBtn.onclick = () => { const n = TH[(TH.indexOf(thBtn.dataset.th) + 1) % 3]; store.set(K.theme, n); applyTheme(n); };
  $("#lang").onchange = e => { const l = e.target.value; store.set(K.lang, l); location.href = D.paths[l] + (RLINK ? "r/" + RLINK[1] : CLINK ? "c/" + CLINK[1] + "/" + CLINK[2] : location.hash); };

  /* ---------- speed zones (tiers and helpers: src/lib.mjs) ---------- */
  const pos = ms => posOf(ms, SVC.scale);

  /* ---------- the dog ---------- */
  const stage = $("#stage"), bubble = $("#bubble");
  let dogSvg = null, durs = [];
  const say = (k, v) => { bubble.textContent = t(k, v); bubble.classList.remove("pop"); void bubble.offsetWidth; bubble.classList.add("pop"); };
  // The running shiba is a SMIL animation. Inlined (instead of the <img>) it can run faster, slower or stop to match
  // the mood. If anything fails the <img> stays: the dog still runs, at one speed.
  // Let the first image finish before fetching/parsing a second copy for the interactive rig.
  const dogImg = $("#dogImg");
  let dogQueued = false;
  function queueDogRig() {
    if (dogQueued) return;
    dogQueued = true;
    if (calm || saveData) return;                            // the still stays: no fetch, no SMIL
    requestAnimationFrame(() => setTimeout(inlineDog, 0));
  }
  dogImg.addEventListener("load", queueDogRig, { once: true });
  dogImg.addEventListener("error", queueDogRig, { once: true });
  if (dogImg.complete) queueDogRig();
  function inlineDog() {
    doFetch("/assets/shiba-run.svg").then(r => { if (!r.ok) throw new Error("dog image"); return r.text(); }).then(x => {
      const svg = new DOMParser().parseFromString(x, "image/svg+xml").documentElement;
      if (svg.nodeName !== "svg") return;
      svg.setAttribute("viewBox", "150 20 700 420");
      svg.removeAttribute("width"); svg.removeAttribute("height"); svg.setAttribute("aria-hidden", "true");
      const node = document.importNode(svg, true);
      $("#dogImg").replaceWith(node);
      dogSvg = node;
      try { rig(node); stage.classList.add("rigged"); } catch (e) {}
      durs =[...node.querySelectorAll("animate, animateTransform, animateMotion")].map(a => [a, parseFloat(a.getAttribute("dur")) || 0.76]);
      setMood(stage.dataset.mood);
    }).catch(() => {});
  }
  function dogSpeed(f) {                                     // 1 = the drawing's own gallop
    stage.style.setProperty("--spd", (0.76 / (f || 1)).toFixed(3) + "s");
    if (!dogSvg) return;
    if (!f) { dogSvg.pauseAnimations(); return; }
    for (const [a, d] of durs) a.setAttribute("dur", (d / f).toFixed(3) + "s");
    dogSvg.unpauseAnimations();
  }
  const SPEED = { sniff: 0.6, idle: 0.35, run: 1.15, legend: 2.6, zoom: 1.7, sprint: 1.25, trot: 0.85, stroll: 0.5, nap: 0, lost: 0, far: 1, odd: 0.85 };
  function setMood(m) { stage.dataset.mood = m; dogSpeed(SPEED[m] ?? 1); }
  // The rig: wrappers around the drawing's parts so each moves on its own and turns around its own joint (the body
  // squashes and stretches over its feet, flips over its middle, the head lags behind on its neck, the tail wags at
  // its root, the shadow shrinks when the dog is in the air), the two ears cut out of the head along their outline so
  // they can flop, and extra expressions drawn in the head's own coordinates. Every move is a class on the stage
  // (src/layout.css, "the dog's rig"). Points are in the drawing's units.
  const EAR_FAR = [[928, 350], [932, 290], [955, 240], [995, 215], [1040, 222], [1080, 255], [1108, 300], [1112, 342]];
  const EAR_NEAR = [[1192, 300], [1200, 262], [1222, 240], [1250, 240], [1280, 262], [1305, 300], [1320, 340], [1250, 338], [1195, 318]];
  const pts = (p, k = 1) => { const cx = p.reduce((a, q) => a + q[0], 0) / p.length, cy = p.reduce((a, q) => a + q[1], 0) / p.length; return p.map(([x, y]) => `${(cx + (x - cx) * k).toFixed(0)},${(cy + (y - cy) * k).toFixed(0)}`).join(" "); };
  const star = (cx, cy, r) => "M" + Array.from({ length: 10 }, (_, i) => { const a = Math.PI / 5 * i - Math.PI / 2, d = i % 2 ? r * 0.45 : r; return `${(cx + d * Math.cos(a)).toFixed(0)} ${(cy + d * Math.sin(a)).toFixed(0)}`; }).join("L") + "Z";
  const spiral = (cx, cy, r) => "M" + Array.from({ length: 40 }, (_, i) => { const a = i * 0.45, d = r * i / 40; return `${(cx + d * Math.cos(a)).toFixed(0)} ${(cy + d * Math.sin(a)).toFixed(0)}`; }).join("L");
  const EYES = [[1185, 440, 50], [1338, 482, 30]];             // the eyes' centers and sizes, for the drawn-over ones
  const FACE_SVG = '<g class="f-blush" fill="#ff6f86" opacity=".5"><ellipse cx="1150" cy="552" rx="42" ry="21"/><ellipse cx="1394" cy="562" rx="24" ry="15"/></g>' +
    '<g class="f-happy" fill="none" stroke="#2a100a" stroke-width="16" stroke-linecap="round">' + EYES.map(([x, y, r]) => `<path d="M${x - r} ${y + r * 0.35}Q${x} ${y - r * 0.9} ${x + r} ${y + r * 0.35}"/>`).join("") + "</g>" +
    '<g class="f-stars" fill="#ffd84a" stroke="#2a100a" stroke-width="8" stroke-linejoin="round">' + EYES.map(([x, y, r]) => `<path d="${star(x, y, r * 1.05)}"/>`).join("") + "</g>" +
    '<g class="f-dizzy" fill="none" stroke="#2a100a" stroke-width="9" stroke-linecap="round">' + EYES.map(([x, y, r]) => `<path d="${spiral(x, y, r)}"/>`).join("") + "</g>" +
    '<g class="f-tongue"><path d="M1246 590C1244 646 1302 654 1304 592Z" fill="#ff7a8a" stroke="#2a100a" stroke-width="10" stroke-linejoin="round"/><path d="M1275 598V628" stroke="#d94d63" stroke-width="7" stroke-linecap="round"/></g>' +
    '<g class="f-sweat"><path d="M1118 318C1100 352 1094 370 1110 382S1138 372 1130 352Z" fill="#9bd9ff" stroke="#2a100a" stroke-width="7"/></g>';
  // the hard hat (an Easter egg below)
  const HELMET_SVG = '<g id="helmet"><path d="M1010 330C1010 196 1320 196 1320 330Z" fill="#f6c343" stroke="#2a100a" stroke-width="14" stroke-linejoin="round"/>' +
    '<path d="M1165 208V326M1090 228 1105 326M1240 228 1225 326" stroke="#d99a1e" stroke-width="12" stroke-linecap="round"/><rect x="975" y="316" width="380" height="30" rx="15" fill="#f6c343" stroke="#2a100a" stroke-width="14"/></g>';
  function rig(svg) {
    const NS = "http://www.w3.org/2000/svg", q = s => svg.querySelector(s);
    // a part turning around (x, y) in its own units (with transform-box: view-box an origin in px is a point in the
    // part's own coordinates, so it stays put while the part's contents move)
    const pivot = (g, x, y) => { g.style.transformOrigin = `${x}px ${y}px`; return g; };
    const wrap = (el, cls, x, y) => { const g = document.createElementNS(NS, "g"); g.setAttribute("class", cls); el.before(g); g.append(el); return pivot(g, x, y); };
    const head = q("#original-1ms-doge-mascot");
    (q("defs") || svg).insertAdjacentHTML("beforeend", '<mask id="ears-out" maskUnits="userSpaceOnUse" x="-3000" y="-3000" width="8000" height="8000">' +
      `<rect x="-3000" y="-3000" width="8000" height="8000" fill="#fff"/><polygon points="${pts(EAR_FAR)}"/><polygon points="${pts(EAR_NEAR)}"/></mask>` +
      `<clipPath id="ear-far-cut"><polygon points="${pts(EAR_FAR, 1.04)}"/></clipPath><clipPath id="ear-near-cut"><polygon points="${pts(EAR_NEAR, 1.04)}"/></clipPath>`);
    // the head without its ears, then each ear drawn again from the same head through its own outline
    const art = document.createElementNS(NS, "g"), holed = document.createElementNS(NS, "g");
    art.id = "head-art"; art.append(...head.childNodes); holed.setAttribute("mask", "url(#ears-out)"); holed.append(art); head.append(holed);
    head.insertAdjacentHTML("beforeend", '<g class="ear ear-far"><use href="#head-art" clip-path="url(#ear-far-cut)"/></g><g class="ear ear-near"><use href="#head-art" clip-path="url(#ear-near-cut)"/></g>' + FACE_SVG + HELMET_SVG);
    pivot(head.querySelector(".ear-far"), 1020, 346); pivot(head.querySelector(".ear-near"), 1256, 336);
    wrap(q("#tail"), "rig-tail", 0, 0);
    wrap(q("#head-group"), "rig-head", 673, 300);
    wrap(wrap(q("#dog-runner"), "rig-flip", 500, 340), "rig-body", 500, 446);
    const shadow = q("#scene > g"); if (shadow) wrap(shadow, "rig-shadow", 480, 468);
  }
  // a class on the stage for one move, restarted if it is already running
  const act = (c, ms) => { stage.classList.remove(c); void stage.offsetWidth; stage.classList.add(c); clearTimeout(act[c]); act[c] = setTimeout(() => stage.classList.remove(c), ms); };
  const soon = (f, ms) => setTimeout(f, ms);
  // Comic marks around the dog (hearts, ?, !, dizzy stars, dust, smoke, sniffs), laid over the drawing's box
  const fxBox = document.createElement("span"); fxBox.className = "fx"; fxBox.setAttribute("aria-hidden", "true"); stage.append(fxBox);
  const MARK = { heart: "♥", q: "?", bang: "!", stars: "★", sniff: "~", dust: "", smoke: "" };
  function fx(kind, n = 1) {
    if (calm || document.hidden) return;
    for (let i = 0; i < n; i++) {
      const m = document.createElement("i"); m.className = "fx-" + kind; m.textContent = MARK[kind];
      m.style.setProperty("--i", i); m.style.setProperty("--n", n); m.style.setProperty("--r", (Math.random() * 2 - 1).toFixed(2));
      m.onanimationend = () => m.remove(); fxBox.append(m);
    }
  }
  const speedBack = () => setMood(stage.dataset.mood);       // the gallop back to the mood's own speed
  // a pet: a hop, a head tilt, a wag, a roll or belly up, never the same twice in a row; five quick ones: 1ms mode
  let pets = 0, petT = 0, petLast = "", held = false;
  const PETS = {
    hop: ["pet", 700, "mood_pet", () => soon(() => fx("dust", 3), 520)],
    tilt: ["tilt", 1000, "mood_tilt", () => fx("q")],
    wag: ["wag", 1500, "mood_wag", () => fx("heart", 2)],
    roll: ["roll", 1000, "mood_roll", () => {
      dogSpeed(3); soon(() => fx("dust", 3), 880);
      soon(() => { speedBack(); act("dizzy", 1600); fx("stars", 3); if (!RUN) say("mood_dizzy"); }, 1000);
    }],
    belly: ["belly", 2600, "mood_belly", () => { dogSpeed(1.6); soon(() => fx("dust", 3), 420); soon(() => fx("heart", 3), 1000); soon(() => { fx("dust", 2); speedBack(); }, 2350); }],
  };
  $("#dog").onclick = () => {
    if (held) { held = false; return; }                      // the end of a chin scratch, not a pet
    const now = Date.now(); pets = now - petT < 600 ? pets + 1 : 1; petT = now;
    if (pets >= 5) {                                           // 1ms mode: a shaking sprint, then it overheats and flops
      pets = 0; act("pet", 700); stage.classList.add("turbo"); say("mood_turbo"); dogSpeed(4);
      soon(() => { stage.classList.remove("turbo"); speedBack(); act("flop", 1900); fx("smoke", 4); fx("dust", 3); say("mood_flop"); }, 2600);
      soon(() => say(moodKey()), 4600);
      return;
    }
    const kinds = Object.keys(PETS).filter(k => k !== petLast);
    const k = pets > 1 ? "hop" : kinds[Math.floor(Math.random() * kinds.length)], [c, ms, line, more] = PETS[k];
    petLast = k; act(c, ms); more();
    if (!RUN) { clearTimeout(lineT); say(line); }
  };
  // a long press is a chin scratch: eyes happy, cheeks pink, tail going, hearts, until let go
  let holdT = 0, heartT = 0;
  const unhold = () => { clearTimeout(holdT); clearInterval(heartT); if (stage.classList.contains("chin")) soon(() => stage.classList.remove("chin"), 300); };
  $("#dog").addEventListener("pointerdown", () => {
    clearTimeout(holdT);
    holdT = setTimeout(() => { held = true; stage.classList.add("chin"); clearTimeout(lineT); say("mood_chin"); fx("heart"); heartT = setInterval(() => fx("heart"), 600); }, 450);
  });
  for (const e of ["pointerup", "pointerleave", "pointercancel"]) $("#dog").addEventListener(e, unhold);
  $("#dog").addEventListener("contextmenu", e => e.preventDefault());
  // A ball rolls back to the dog for every service that answers, in its speed zone's color, and the dog snaps it up
  const balls = document.createElement("span"); balls.className = "balls"; balls.setAttribute("aria-hidden", "true"); stage.append(balls);
  function ballBack(md) {
    if (calm || md == null || document.hidden || balls.childElementCount > 5) return;
    const b = document.createElement("i"); b.className = "ball " + tierOf(md)[1];
    b.onanimationend = () => { b.remove(); if (!/\b(roll|belly|flop)\b/.test(stage.className)) act("chomp", 300); };
    balls.append(b);
  }
  // the reactions to a run compared with the last one
  const REACT = { happy: () => { act("happy", 1700); fx("heart", 3); soon(() => fx("dust", 2), 700); }, sad: () => { act("sad", 2000); fx("bang"); } };
  // a line said a moment after the verdict's own (a run or a pet cancels it)
  let lineT = 0;
  const later = (k, v, c) => { clearTimeout(lineT); lineT = setTimeout(() => { if (RUN) return; say(k, v); if (c) REACT[c](); }, 3000); };
  // after a run: how this run compares with the last one on this browser, else the fastest or slowest service by name
  function afterLine(prev) {
    const now = lastSum && lastSum.md;
    if (prev != null && now != null && Math.abs(now - prev) >= 20) {
      if (now <= prev * 0.7) return later("mood_faster", { a: fmt(prev), b: fmt(now) }, "happy");
      if (now >= prev * 1.4) return later("mood_slower", { a: fmt(prev), b: fmt(now) }, "sad");
    }
    const done = allServices().filter(s => R.get(s.id) && R.get(s.id).st === "done").map(s => [nm(s), median(R.get(s.id).s)]);
    if (done.length < 3) return;
    const lost = done.filter(d => d[1] == null), ok = done.filter(d => d[1] != null).sort((a, b) => a[1] - b[1]);
    const pick = a => a[Math.floor(Math.random() * a.length)];
    if (lost.length && Math.random() < 0.5) return later("mood_miss", { s: pick(lost)[0] });
    const best = ok[0], worst = ok[ok.length - 1];
    if (!best) return;
    if (worst[1] >= 200 && (best[1] >= 30 || Math.random() < 0.5)) return later("mood_worst", { s: worst[0], ms: fmt(worst[1]) });
    later(best[1] < 30 ? "mood_best" : "mood_best2", { s: best[0], ms: fmt(best[1]) });
  }
  // Easter eggs, kept in this browser: a hard hat once any service answers within 2 ms, a yawn late at night, a sigh
  // after more than ten runs in a day
  const HELMET = "1ms:helmet", RUNS = "1ms:runs";
  if (store.get(HELMET)) stage.classList.add("helmet");
  function helmetFor(md) {
    if (md == null || md > 2 || stage.classList.contains("helmet")) return;
    store.set(HELMET, "1"); stage.classList.add("helmet"); act("pet", 500); clearTimeout(lineT); say("mood_helmet");
  }
  const late = () => { const h = new Date().getHours(); return h >= 0 && h < 5; };
  function runsToday() {
    const d = new Date().toDateString();
    let c = {}; try { c = JSON.parse(store.get(RUNS) || "{}"); } catch (e) {}
    const n = c.d === d ? c.n + 1 : 1; store.set(RUNS, JSON.stringify({ d, n }));
    return n;
  }
  // The eyes and head follow the mouse; on a touch screen they look where the finger lands, for a moment
  // The dog's element is kept, not looked up each time: a visitor can take it off the page (an ad blocker's "hide
  // element" did, 16 errors in a minute, yt1988/1ms-shell#83), and then there is nothing to follow
  if (!calm) {
    const dogEl = $("#dog");
    let aim = null, raf = 0, lookT = 0;
    const look = () => {
      raf = 0;
      if (!aim || !dogEl.isConnected) { stage.style.setProperty("--ex", "0px"); stage.style.setProperty("--ey", "0px"); stage.style.setProperty("--look", "0deg"); return; }
      const r = dogEl.getBoundingClientRect(), w = Math.min(r.width, r.height * 16 / 9);
      const hx = r.left + r.width / 2 + w * 0.3, hy = r.top + r.height * 0.4, dx = aim[0] - hx, dy = aim[1] - hy, d = Math.hypot(dx, dy) || 1;
      const f = Math.min(1, d / 300);
      stage.style.setProperty("--ex", (dx / d * 14 * f).toFixed(1) + "px");
      stage.style.setProperty("--ey", (dy / d * 10 * f).toFixed(1) + "px");
      stage.style.setProperty("--look", (Math.max(-1, Math.min(1, dy / 400)) * 6).toFixed(1) + "deg");
    };
    const to = p => { aim = p; if (!raf) raf = requestAnimationFrame(look); };
    // the mouse resting near the nose for a moment: the dog leans over and sniffs it
    let sniffT = 0, sniffSaid = 0;
    const near = p => { if (!p || !dogEl.isConnected) return false; const r = dogEl.getBoundingClientRect(), w = Math.min(r.width, r.height * 16 / 9); return p && Math.hypot(p[0] - (r.left + r.width / 2 + w * 0.47), p[1] - (r.top + r.height * 0.55)) < Math.max(40, w * 0.35); };
    const sniffCheck = p => {
      if (!near(p)) { clearTimeout(sniffT); sniffT = 0; return; }
      if (sniffT) return;
      sniffT = setTimeout(() => {
        if (/(roll|belly|flop|chin)/.test(stage.className)) return;
        act("sniffing", 1400); fx("sniff", 3);
        if (!RUN && Date.now() - sniffSaid > 30000) { sniffSaid = Date.now(); clearTimeout(lineT); say("mood_sniffp"); }
      }, 900);
    };
    addEventListener("pointermove", e => { if (e.pointerType === "mouse") { to([e.clientX, e.clientY]); sniffCheck([e.clientX, e.clientY]); } }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => to(null));
    addEventListener("pointerdown", e => { if (e.pointerType === "mouse") return; to([e.clientX, e.clientY]); clearTimeout(lookT); lookT = setTimeout(() => to(null), 2000); }, { passive: true });
  }

  /* ---------- exits ---------- */
  // A rule-based proxy picks the route by destination, so one IP check only shows the exit for its own host. We ask
  // checks in different places at once (a site in mainland China, Cloudflare, two independent geo services, IPv4-only
  // and IPv6-only hosts, WebRTC over UDP) and group what they see by network: usually one exit, often a local one
  // plus a proxy. Every check answers CORS, so this works from the static page.

  const getJ = (u, ms = 5000) => doFetch(bust(u), { cache: "no-store", credentials: "omit", signal: timeout(ms) }).then(r => r.ok ? r.json() : Promise.reject());
  const firstIp = (list, f) => anyOf(list.map(([u, k]) => getJ(u).then(j => j[k] && fam(j[k]) === f ? { ip: j[k] } : Promise.reject())));
  // each check → { ip, geo? }, geo = { cc, city, asn, org }
  // The shell answers /_ms/me on every 1ms.dog host from what Cloudflare knows of this connection (no third party, not
  // cached; 1ms-shell docs/tool-contract.md), so the direct exit and its network come from there first. Self-hosted
  // copies get a 404 and rely on the others. The others still run: each is another site, and a proxy that routes by
  // site shows up as a different exit there, as does the other address family.
  // The two anchors are deploy-time data, not page content (docs/tool-contract.md §2): the site's front Worker
  // injects <meta name="ms-anchors"> for every tool page when this deployment has them. Without it both probes are
  // simply unavailable and the panel shows whatever the other checks saw.
  const ANCH = readAnchors();
  // The page token the shell signs into <meta name="ms-auth"> (docs/tool-contract.md "端点鉴权"): sent with the two
  // anchor requests only, refreshed from /_ms/token when near expiry or after a 401, and left out when absent.
  const authToken = () => { const m = document.querySelector('meta[name="ms-auth"]'); return (m && m.getAttribute("content")) || ""; };
  const setAuth = v => {
    let m = document.querySelector('meta[name="ms-auth"]');
    if (!m) { m = document.createElement("meta"); m.setAttribute("name", "ms-auth"); document.head.append(m); }
    m.setAttribute("content", v);
  };
  const refreshAuth = () => doFetch("/_ms/token", { cache: "no-store", signal: timeout(3000) })
    .then(r => r.ok ? r.json() : null).then(j => { const v = (j && j.token) || ""; if (v) setAuth(v); return v; }).catch(() => "");
  const anchorJ = (url, ms) => anchorJSON(url, {
    token: authToken(),
    request: (u, headers) => doFetch(bust(u), { cache: "no-store", credentials: "omit", signal: timeout(ms), headers }),
    refresh: refreshAuth,
  });
  // What the site's own edge says about this connection, asked once: the direct exit's geo and whether the
  // mainland anchor is worth a request.
  const own = doFetch("/_ms/me", { cache: "no-store", signal: timeout(3000) }).then(r => r.ok ? r.json() : Promise.reject()).catch(() => null);
  const CHECKS = [
    // Our own two anchors: a mainland domain no split-tunnel list carries and the overseas probe. They say which
    // path an exit takes; the direct/proxy verdict still comes from the exit's own network. The mainland one is
    // skipped for visitors outside China (src/lib.mjs cnVisitor): a cross-border request there only holds the panel.
    ["probe cn", () => !ANCH.cn ? Promise.reject() : own.then(j => cnVisitor(j && j.country, TZ) ? anchorJ(ANCH.cn, 2500).then(k => k.ip ? { ip: k.ip } : Promise.reject()) : Promise.reject())],
    ["probe intl", () => !ANCH.intl ? Promise.reject() : anchorJ(ANCH.intl, 6000).then(j => j.ip ? { ip: j.ip } : Promise.reject())],
    ["1ms.dog", () => own.then(j => j && j.ip ? { ip: j.ip, geo: j.country ? { cc: j.country, city: j.city, asn: j.asn, org: j.org } : null } : Promise.reject())],
    ["ipip.net", () => getJ("https://myip.ipip.net/json").then(j => ({ ip: j.data.ip }))],
    ["Cloudflare", () => getJ("https://speed.cloudflare.com/meta", 6000).then(j => ({ ip: j.clientIp, geo: { cc: j.country, city: j.city, asn: j.asn, org: j.asOrganization } }))],
    ["ip.sb", () => getJ("https://api.ip.sb/geoip").then(j => ({ ip: j.ip, geo: { cc: j.country_code, city: j.city, asn: j.asn, org: j.isp || j.asn_organization } }))],
    ["ipinfo.io", () => getJ("https://ipinfo.io/json").then(j => ({ ip: j.ip, geo: { cc: j.country, city: j.city, asn: asnNum(j.org), org: String(j.org || "").replace(/^AS\d+\s*/, "") } }))],
    ["IPv4", () => firstIp([["https://ipv4-check-perf.radar.cloudflare.com/", "ip_address"], ["https://api4.ipify.org/?format=json", "ip"], ["https://v4.ident.me/json", "ip"]], 4)],
    ["IPv6", () => firstIp([["https://ipv6-check-perf.radar.cloudflare.com/", "ip_address"], ["https://api6.ipify.org/?format=json", "ip"], ["https://v6.ident.me/json", "ip"]], 6)],
    ["WebRTC", () => stunIPs().then(ips => ips.length ? ips.map(ip => ({ ip })) : Promise.reject())],
  ];
  async function stunIPs() {
    if (!window.RTCPeerConnection) return [];
    let pc;
    try {
      pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] });
      pc.createDataChannel("x");
      const ips = new Set();
      const done = new Promise(res => {
        pc.onicecandidate = e => {
          if (!e.candidate) return res();
          const c = e.candidate.candidate || "", p = c.split(" ");
          if (/ typ srflx /.test(c) && p[4]) ips.add(p[4]);
        };
        setTimeout(res, 3000);
      });
      await pc.setLocalDescription(await pc.createOffer());
      await done;
      return [...ips];
    } catch (e) { return []; } finally { try { pc && pc.close(); } catch (e) {} }
  }

  const TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return ""; } })();
  const NET = { seen: [], geo: {}, warp: "off", done: false, groups: [] };
  const masked = () => store.get(K.mask) === "1";
  const eye = $("#eye");
  const applyMask = () => { $("#exits").classList.toggle("masked", masked()); eye.textContent = t(masked() ? "show" : "hide"); };
  eye.onclick = () => { store.set(K.mask, masked() ? "0" : "1"); applyMask(); };
  applyMask();

  async function checkExits() {
    // this site's own Cloudflare trace says whether WARP carries the traffic
    doFetch("/cdn-cgi/trace", { cache: "no-store", signal: timeout(5000) }).then(r => r.ok ? r.text() : "")
      .then(x => { NET.warp = (/^warp=(\w+)/m.exec(x) || [])[1] || "off"; }).catch(() => {});
    // An address only a geo-less check saw (ipip.net, IPv4/IPv6-only hosts, WebRTC) is looked up right away; until
    // its network is known it isn't shown, so it never appears as an exit of its own and then merges into another.
    const lookups = [], looked = new Set();
    // progress: checks and lookups answered, out of those started
    const prog = NET.prog = { d: 0, n: CHECKS.length }, tick = () => { prog.d++; renderExits(); };
    const lookup = ip => {
      if (looked.has(ip) || looked.size >= 5) return;
      looked.add(ip); prog.n++;
      lookups.push(getJ("https://api.ip.sb/geoip/" + encodeURIComponent(ip)).then(j => {
        NET.geo[ip] = { cc: j.country_code, city: j.city, asn: j.asn, org: j.isp || j.asn_organization };
        group();
      }).catch(() => {}).finally(tick));
    };
    renderExits();
    await settleAll(CHECKS.map(([name, f]) => f().finally(tick).then(res => {
      for (const r of [].concat(res)) {
        if (!r || !r.ip) continue;
        NET.seen.push({ ip: r.ip, by: name });
        if (r.geo && r.geo.cc) NET.geo[r.ip] = r.geo;
      }
      for (const { ip } of NET.seen) if (!geoOf(NET.geo, ip)) lookup(ip);
      group(); renderExits();
    })));
    await settleAll(lookups);
    NET.done = true; group(); renderExits();
    if (NET.groups[0] && NET.groups[0].cc) pickPack(NET.groups[0].cc);
  }
  const group = () => {
    const anchors = {};                                       // what the probes saw, when they answered
    for (const s of NET.seen) { if (s.by === "probe cn") anchors.cn = s.ip; else if (s.by === "probe intl") anchors.intl = s.ip; }
    NET.groups = exitGroups(NET.seen, NET.geo, NET.warp, anchors);
  };
  let tipEl;
  function tip(el) {
    const show = () => {
      if (!tipEl) {
        tipEl = document.body.appendChild(Object.assign(document.createElement("div"), { className: "tip" }));
        addEventListener("scroll", () => tipEl.classList.remove("on"), { passive: true });
      }
      tipEl.textContent = el.getAttribute("aria-label");
      const r = el.getBoundingClientRect(), w = tipEl.offsetWidth;
      tipEl.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px";
      tipEl.style.top = r.bottom + 6 + "px";
      tipEl.classList.add("on");
    };
    const hide = () => tipEl && tipEl.classList.remove("on");
    el.addEventListener("mouseenter", show); el.addEventListener("focus", show);
    el.addEventListener("mouseleave", hide); el.addEventListener("blur", hide);
  }
  // Links to the other 1ms.dog tools, in this page's language. The shell names each tool's address in
  // <meta name="<id>">; without it (a copy hosted elsewhere) there is no link.
  const LANG_DIR = LANG === "en" ? "/" : "/" + LANG.toLowerCase() + "/";     // every tool uses the same language folders
  const toolHref = (id, p = "") => { const m = document.querySelector(`meta[name="${id}"]`), h = m && m.content.replace(/\/+$/, ""); return h ? h + LANG_DIR + p : ""; };
  // a sentence link to another tool ends in the external-link icon (the shared one, docs/tool-contract.md in 1ms-shell).
  // `cls` draws the same icon in the command-line dialog under its own class; the xmlns is there because Dark Reader
  // reloads each <svg> as its own document, where a serialized element carries no namespace (see docs/design.md).
  const extIcon = cls => `<svg${cls ? ` class="${cls}"` : ""} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M12 10v3.5H2.5V4H6"/></svg>`;
  const EXT = extIcon("");
  const toolA = (id, p, txt, cls, title) => { const h = toolHref(id, p); return h ? `<a${cls ? ` class="${cls}"` : ""} href="${esc(h)}" target="_blank" rel="noopener"${title ? ` title="${esc(title)}"` : ""}>${esc(txt)}</a>` : esc(txt); };
  for (const a of document.querySelectorAll("a[data-tool]")) { const h = toolHref(a.dataset.tool); if (h) { a.href = h; a.hidden = false; } }
  const ext = (id, p, txt) => `<a class="ext" href="${esc(toolHref(id, p))}" target="_blank" rel="noopener">${esc(txt)}${EXT}</a>`;
  // each exit address links to its quality check (IP quality test), its AS number to the AS lookup
  const ipLink = ip => toolA("ipqs", "?ip=" + encodeURIComponent(ip), ip, "q", t("ipqs_t"));
  const asLink = n => toolA("asn", "AS" + n, "AS" + n, "q", t("asn_t"));
  // under the exits: the IPv6 test (worded by whether an IPv6 exit showed up) and what else sites can see
  function renderExLinks() {
    const v6 = NET.groups.some(g => g.ips.some(ip => fam(ip) === 6));
    const l = [toolHref("ipv6") && ext("ipv6", "", t(v6 ? "l_v6" : "l_v6_none")), toolHref("who") && ext("who", "", t("l_who"))].filter(Boolean);
    const el = $("#exLinks"); el.innerHTML = l.join(""); el.hidden = !l.length;
  }
  // under the verdict: every page to the full checkup (not inside the checkup's own frame), an AI service's page to
  // the IP that AI services see (EgressLens checks these), a service the unlock check covers to its page there, every
  // page to the speed test
  const EGRESS_AI = ["chatgpt", "claude", "grok", "copilot"];
  function renderVLinks() {
    const groupList = !D.spot && D.set ? (D.set.kind === "cat" ? SVC.list.filter(s => s.cat === D.set.id) : SVC.packs[D.set.id]) : null;
    const groupUnlock = groupList && groupList.some(s => SVC.unlock[s.id]);
    const l = [!CHECK && toolHref("check") && ext("check", "", t("l_check")),
      D.spot && EGRESS_AI.includes(D.spot) && toolHref("egress") && ext("egress", "chatgpt-ip/", t("l_ai", { s: nm(byId(D.spot)) })),
      // every service page and group page links the exit view and, where relevant, the unlock check
      D.spot && !EGRESS_AI.includes(D.spot) && toolHref("egress") && ext("egress", "", t("egress_link")),
      groupList && toolHref("egress") && ext("egress", "", t("egress_link")),
      D.spot && SVC.unlock[D.spot] && toolHref("unlock") && ext("unlock", SVC.unlock[D.spot] + "/", t("unlock_one", { s: nm(byId(D.spot)) })),
      groupUnlock && toolHref("unlock") && ext("unlock", "", t("l_unlock")),
      toolHref("speed") && ext("speed", "", t("l_speed"))].filter(Boolean);
    const el = $("#vLinks"); el.innerHTML = l.join(""); el.hidden = !l.length;
  }
  renderVLinks();
  function renderExits() {
    // Answers show as they arrive, but only in the one row drawn from the start: the first exit found fills it right
    // away (the placeholder is a real row's height). Further rows, merging and ordering wait for every check and
    // lookup, so the list changes height at most once (adding a row per answer pushed the page down several times).
    const pg = $("#exProg"), P = NET.prog;
    if (pg) pg.textContent = !NET.done && P ? `${P.d}/${P.n}` : "";
    const G = NET.done ? NET.groups : NET.groups.slice(0, 1), ul = $("#exList");
    if (!NET.done && !G.length) return;
    if (!G.length) { ul.innerHTML = `<li class="ex sk-row">${NET.done ? esc(t("no_net")) : `<span class="sk-t">${esc(t("sniff"))}</span>`}</li>`; return; }
    ul.innerHTML = G.map(g => {
      const where = [g.city, g.cc && country(g.cc)].filter(Boolean).join(", ");
      const ips = [4, 6].map(f => [f, g.ips.filter(ip => fam(ip) === f)]).map(([f, l]) => l.length ? `<span><em>IPv${f}</em>${l.map(ipLink).join(" · ")}</span>` : "").join("");
      const org = g.org ? `<span class="o">${esc(g.org)}</span>` + (g.asn ? "<span>·</span>" + asLink(g.asn) : "") : "";
      // which checks saw this exit: a small "!" after the network, hovering (or focusing) it shows the list
      const by = g.by.length ? `<span class="src" tabindex="0" role="img" aria-label="${esc(t("seen_by", { list: g.by.join(", ") }))}">!</span>` : "";
      const kind = g.kind || (g.proxy ? "proxy" : "direct");
      const tag = `<span class="kind ${kind === "proxy" ? "proxy" : kind === "unknown" ? "unknown" : "local"}">${esc(t(kind === "proxy" ? "k_proxy" : kind === "unknown" ? "k_unknown" : "k_local"))}</span>`;
      return `<li class="ex">${tag}` +
        `<span class="where">${flag(g.cc)}<b>${esc(where || "?")}</b>${org ? `<span class="m">${org}</span>` : ""}${by}</span>` +
        `<span class="ips">${ips}</span></li>`;
    }).join("");
    ul.querySelectorAll(".src").forEach(tip);
    if (NET.done) renderExLinks();
    renderNote();
  }
  function renderNote() {
    const G = NET.groups, main = G[0], notes = [];
    if (!NET.done || !main) return;
    const tzc = tzCountry(TZ);
    if (tzc && main.cc && tzc !== main.cc && !G.some(g => g.cc === tzc) && !(tzc === "CN" && ["HK", "MO"].includes(main.cc))) notes.push(t("r_tz", { a: esc(country(tzc)), b: esc(country(main.cc)) }));
    if (NET.hidden) notes.push(NET.hidden);
    const el = $("#exNote"); el.innerHTML = notes.join("<br>"); el.hidden = !notes.length;
  }
  // Services normally unreachable from these countries answering means that traffic takes an exit none of the checks
  // saw (a proxy rule for those hosts only)
  const WALLED = { CN: ["google", "youtube", "x", "facebook", "instagram", "telegram", "discord", "wikipedia", "chatgpt", "reddit"], IR: ["youtube", "x", "facebook", "instagram", "telegram"] };
  function hiddenExit() {
    if (!NET.done || NET.hidden || NET.groups.some(g => g.proxy)) return;   // a proxy exit is already shown
    const cc = (NET.groups[0] || {}).cc;
    if (!WALLED[cc]) return;
    const got = WALLED[cc].filter(id => { const r = R.get(id); return r && median(r.s) != null; }).map(id => nm(byId(id)));
    if (got.length < 2) return;
    NET.hidden = t("r_proxied", { list: esc(got.slice(0, 4).join(", ")), c: esc(country(cc)) });
    renderNote();
  }

  /* ---------- the field ---------- */
  const PACKS = SVC.packs, PACK_OF = SVC.packOf;
  let pack = D.pack;
  const rowHtml = s => `<li class="row" id="t-${s.id}"><a class="nm" href="${D.paths[LANG]}${s.id}/">${esc(nm(s))}</a><span class="trk"><i class="tail"></i><i class="b"></i></span><b class="ms">–</b></li>`;
  // a single-service page (/chatgpt/, /zh-cn/dockerhub/…) tests only that service, more thoroughly
  const ONE = D.spot ? [...SVC.list, ...PACK_SERVICES].find(s => s.id === D.spot) : null, ONE_N = 10;
  // a group page (/ai/, /region/jp/…) tests just that category's or region's services
  const GRP = D.set ? { ...D.set, list: D.set.kind === "cat" ? SVC.list.filter(s => s.cat === D.set.id) : PACKS[D.set.id] } : null, GRP_N = 5;
  const SUBS = ONE && SVC.subs[ONE.id] || [];                  // a service page's parts: Telegram's data centers
  const allServices = () => ONE ? [ONE, ...SUBS] : GRP ? GRP.list : [...(PACKS[pack] || []), ...SVC.list];
  function showPack(p) { pack = p; $("#localRows").innerHTML = PACKS[p].map(rowHtml).join(""); $("#pack").value = p; markBase(); }
  // The Tokyo baseline: 1ms.dog's server in Tokyo measures every service every hour (/baseline.json, from the
  // Worker). Each lane gets a thin mark where that server's 24-hour median sits: a fixed point to compare the ball
  // with. Far right of the mark means the delay is on the visitor's route; slow from Tokyo too means the service.
  let BASE = null;
  function markBase() {
    if (!BASE) return;
    for (const li of document.querySelectorAll(".row[id^='t-']")) {
      const b = BASE[li.id.slice(2)], trk = li.querySelector(".trk");
      if (!b || !trk) continue;
      const ms = b.med24 ?? (b.last && !b.last.err ? b.last.ms : null);
      let k = trk.querySelector(".tk");
      if (!k) { k = document.createElement("i"); k.className = "tk"; trk.prepend(k); }
      k.classList.toggle("down", ms == null);
      k.style.left = (ms == null ? 100 : pos(ms) * 100).toFixed(1) + "%";
      trk.title = ms == null ? t("tko_down") : t("tko_tip", { ms: fmt(ms), up: b.up24 ?? "–" });
    }
    // its legend, made here rather than sent in every page's HTML: it links to the status page
    if (!$("#tkoLeg") && $(".axis")) $(".axis").insertAdjacentHTML("beforeend", `<a class="tko" id="tkoLeg" href="${$(".brand").getAttribute("href")}status/"><i></i><b>${esc(t("tko_leg"))}</b></a>`);
  }
  if ($(".field")) doFetch("/baseline.json").then(r => r.ok ? r.json() : null).then(j => {
    if (!j || !j.services || !Object.keys(j.services).length || Date.now() - Date.parse(j.at) > 864e5) return;   // a day old: none
    BASE = j.services; markBase();
    allServices().forEach(paintRow);                          // rows already back: their route link follows the baseline
  }).catch(() => {});
  if (!ONE && !GRP) { const saved = store.get(K.pack); if (saved && PACKS[saved] && saved !== pack) showPack(saved); }
  function pickPack(cc) { const p = PACK_OF[cc]; if (!ONE && !GRP && !store.get(K.pack) && p && p !== pack) setPack(p, false); }
  function setPack(p, user) {
    if (!PACKS[p]) return;
    if (user) store.set(K.pack, p);
    showPack(p);
    for (const s of PACKS[p]) R.delete(s.id);
    if (RUN && RUN.full) { RUN.q.unshift(...PACKS[p]); RUN.n += PACKS[p].length; }   // joins the run in progress
    else if (!RUN && LAST_DONE) runList(PACKS[p], 3, false);
  }
  if ($("#pack")) $("#pack").onchange = e => setPack(e.target.value, true);

  /* ---------- probing ---------- */
  // Same method as Me2Cloud: one uncounted request opens DNS + TCP + TLS, then each timed request reuses that
  // connection. no-cors with no custom headers is a simple request: no preflight, no cookies, no referrer.
  const R = new Map();          // id → { w, s: [], st }
  const TIMEOUT = 4000, WARM_TIMEOUT = 5000, GAP = 120, CONC = 8;
  // The edge node that answered, as each network writes it (src/services.mjs: pop), down to its airport code; Wikimedia
  // names a cache host whose first digit is the data center
  try { performance.setResourceTimingBufferSize(3000); } catch (e) {}   // the default 250 fills up during a full test
  const WMF = { cp1: "IAD", cp2: "DFW", cp3: "AMS", cp4: "SFO", cp5: "SIN", cp6: "MRS", cp7: "GRU" };
  const POP = {
    trace: async r => /\bcolo=([A-Z]{3})\b/.exec(await r.text())?.[1],
    wmf: async (r, u) => { await r.blob(); const e = performance.getEntriesByName(u).pop(), h = e && e.serverTiming.find(x => x.name === "host"); return h && WMF[h.description.slice(0, 3)]; },
    "x-served-by": async r => /([A-Z]{3})\s*$/.exec(r.headers.get("x-served-by") || "")?.[1],
    "x-amz-cf-pop": async r => /^[A-Z]{3}/.exec(r.headers.get("x-amz-cf-pop") || "")?.[0],
  };
  // where each code is, for the badge's hint (unknown codes show without a country)
  const POP_CC = {};
  for (const g of ("JP:NRT,HND,TYO,OSA,KIX,ITM,FUK,OKA,CTS,NGO TW:TPE,KHH,TSA HK:HKG MO:MFM KR:ICN,SEL,GMP,PUS CN:PEK,PKX,SHA,PVG,CAN,SZX,CTU,CKG,HGH,NKG,TSN,WUH,XIY,CGO,TAO,SJW,FOC,XMN,KMG,NNG,CSX,HFE,SHE,DLC,TNA,TYN,LHW,HAK " +
    "SG:SIN,QPG MY:KUL,JHB,PEN TH:BKK,CNX ID:CGK,SUB,DPS PH:MNL,CEB VN:SGN,HAN,DAD KH:PNH MM:RGN IN:BOM,DEL,MAA,BLR,HYD,CCU,AMD,COK,NAG,PNQ,KNU BD:DAC PK:KHI,LHE,ISB LK:CMB NP:KTM " +
    "AU:SYD,MEL,BNE,PER,ADL,CBR NZ:AKL,CHC GU:GUM AE:DXB,AUH,FJR QA:DOH SA:RUH,JED,DMM BH:BAH KW:KWI OM:MCT IL:TLV,HFA TR:IST,ADB,ESB JO:AMM IQ:BGW,EBL IR:THR KZ:ALA,NQZ UZ:TAS GE:TBS AM:EVN AZ:GYD " +
    "US:IAD,DCA,IAH,DFW,DAL,LAX,SJC,SFO,SEA,ORD,ATL,MIA,EWR,JFK,LGA,BOS,DEN,PHX,MSP,DTW,PHL,PDX,SLC,LAS,SAN,MCI,STL,CLT,BNA,AUS,TPA,MCO,JAX,IND,CMH,CLE,PIT,RIC,RDU,BUF,OMA,OKC,MEM,SMF,BWI,HNL,ANC,SAT,ABQ,FSD,BGR,ORF " +
    "CA:YYZ,YUL,YVR,YYC,YEG,YOW,YWG,YHZ,YXE MX:MEX,QRO,GDL,MTY BR:GRU,GIG,FOR,POA,CWB,BSB,SSA,REC,BEL,CNF,VCP AR:EZE,COR CL:SCL CO:BOG,MDE PE:LIM EC:UIO,GYE UY:MVD PY:ASU BO:LPB VE:CCS CR:SJO PA:PTY GT:GUA DO:SDQ PR:SJU " +
    "GB:LHR,LGW,LCY,MAN,EDI,LON IE:DUB,ORK FR:CDG,ORY,PAR,MRS,LYS,BOD NL:AMS DE:FRA,MUC,TXL,BER,HAM,DUS,STR,CGN,HHN BE:BRU LU:LUX CH:ZRH,GVA AT:VIE IT:MXP,LIN,FCO,PMO ES:MAD,BCN,AGP PT:LIS,OPO " +
    "DK:CPH SE:ARN,GOT NO:OSL FI:HEL IS:KEF PL:WAW,KRK CZ:PRG SK:BTS HU:BUD RO:OTP,CLJ BG:SOF GR:ATH,SKG HR:ZAG RS:BEG SI:LJU UA:KBP,HRK,ODS LT:VNO LV:RIX EE:TLL MD:KIV CY:LCA MT:MLA " +
    "RU:SVO,DME,LED,KJA,VVO,OVB,SVX,KZN ZA:JNB,CPT,DUR EG:CAI NG:LOS,ABV KE:NBO MA:CMN,RAK TN:TUN DZ:ALG GH:ACC SN:DKR ET:ADD TZ:DAR UG:EBB RW:KGL MU:MRU AO:LAD MZ:MPM").split(" ")) {
    const [cc, codes] = g.split(":"); for (const c of codes.split(",")) POP_CC[c] = cc;
  }
  async function probe(s, timeout, signal, cors) {
    const t0 = performance.now();
    if (s.m === "IMG") return new Promise(res => {
      const img = new Image(); let done = false;
      const fin = v => { if (done) return; done = true; clearTimeout(tm); img.onload = img.onerror = null; res(v); };
      img.onload = img.onerror = () => fin(performance.now() - t0);
      const tm = setTimeout(() => fin(null), timeout);
      signal.addEventListener("abort", () => fin(null), { once: true });
      img.referrerPolicy = "no-referrer"; img.src = s.raw ? s.url : bust(s.url);
    });
    const ctl = newCtl(), stop = () => ctl.abort(), tm = setTimeout(stop, timeout);
    signal.addEventListener("abort", stop);
    let ms = null, pop = null;
    try {
      // a service whose node can be read goes in cors mode: still a simple request (GET or HEAD, no custom
      // headers), so no preflight and the same single round trip
      const u = s.raw ? s.url : bust(s.url);
      const r = await doFetch(u, { method: s.m || "GET", mode: cors ? "cors" : "no-cors", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: ctl.signal });
      ms = performance.now() - t0;
      if (cors) pop = await POP[s.pop](r, u).catch(() => null);
    } catch (e) {}
    clearTimeout(tm); signal.removeEventListener("abort", stop);
    return cors ? { ms, pop } : ms;
  }
  // one sample: the time, and the node when this service can show it (when the host stops allowing cors, the
  // service is timed as before and just loses its badge)
  async function sample(s, r, timeout, signal) {
    if (!s.pop || s.popUrl || r.noPop) return probe(s, timeout, signal);
    const v = await probe(s, timeout, signal, true);
    if (v.ms == null && !signal.aborted) { const w = await probe(s, timeout, signal); if (w != null) r.noPop = true; return w; }
    if (v.pop) { r.pop = v.pop; paintPop(s); }
    return v.ms;
  }
  // the node from a sibling URL on the same edge network, once, while the timed requests run
  async function sidePop(s, r) {
    try {
      const u = s.popUrl, x = await doFetch(u, { mode: "cors", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: timeout(WARM_TIMEOUT) });
      const p = await POP[s.pop](x, u);
      if (p && R.get(s.id) === r) { r.pop = p; paintPop(s); }
    } catch (e) {}
  }
  function paintPop(s) {
    const r = R.get(s.id), nm = document.querySelector(`#t-${s.id} .nm`);
    if (nm) {
      let b = nm.querySelector(".pop");
      if (!r || !r.pop) { if (b) b.remove(); }
      else {
        if (!b) { b = document.createElement("span"); b.className = "dc pop"; b.tabIndex = 0; b.setAttribute("role", "img"); nm.prepend(b); tip(b); }
        b.textContent = r.pop; b.setAttribute("aria-label", t("pop_t", { pop: r.pop + (POP_CC[r.pop] ? " · " + country(POP_CC[r.pop]) : "") }));
      }
    }
    if (ONE && s === ONE) paintOne();
  }
  // Telegram: the data center most accounts in the visitor's region are on (src/services.mjs: TG_DC), chosen when
  // the probe starts and named next to the result
  const TG = SVC.list.find(s => s.id === "telegram");
  // where each data center is, in the page's language (English keeps the city)
  const dcPlace = d => LANG === "en" ? d.city : country(d.cc);
  for (const d of SVC.subs.telegram) { d.name = `DC${d.dc} · ${dcPlace(d)}`; const el = document.querySelector(`#t-${d.id} .nm`); if (el) el.textContent = d.name; }
  function tgDc() {
    const d = SVC.subs.telegram.find(x => x.dc === (SVC.tgDcOf[pack] || 2));
    TG.url = d.url;
    const nm = document.querySelector("#t-telegram .nm"); if (!nm) return;
    let b = nm.querySelector(".dc");
    if (!b) { b = document.createElement("span"); b.className = "dc"; b.tabIndex = 0; b.setAttribute("role", "img"); nm.appendChild(b); tip(b); }
    b.textContent = "DC" + d.dc; b.setAttribute("aria-label", t("tg_dc_t", { dc: "DC" + d.dc, city: dcPlace(d) }));
  }
  async function runOne(s, n, signal) {
    if (s === TG) tgDc();
    const r = { w: null, s: [], st: "run" }; R.set(s.id, r); paintRow(s); paintPop(s);
    if (s.popUrl) sidePop(s, r);
    r.w = await sample(s, r, WARM_TIMEOUT, signal);
    let fails = r.w == null ? 2 : 0;                          // no connection at all: lost, no second wait
    while (r.s.length < n && !signal.aborted && fails < 2) {
      await sleep(GAP + Math.random() * 80);
      if (signal.aborted) break;
      const v = await sample(s, r, TIMEOUT, signal);
      if (signal.aborted) break;
      r.s.push(v == null ? null : Math.round(v * 10) / 10);
      fails = v == null ? fails + 1 : 0;
      if (ONE) { paintOne(); ballBack(v); }                   // a single service shows every sample as it lands
    }
    r.st = signal.aborted ? "stop" : "done";
    paintRow(s);                                              // the ball flies out once, when the result is in
    if (r.st === "done") { const md = median(r.s); if (!ONE) ballBack(md); helmetFor(md); }
  }
  const jitter = a => { let d = 0; for (let i = 1; i < a.length; i++) d += Math.abs(a[i] - a[i - 1]); return d / (a.length - 1); };
  // A service's route is worth a look when it didn't answer, or it is past a trot (150 ms) and well behind what the
  // Tokyo server measures for it (over twice that and 50 ms more, as `httpslatency --compare` marks it): slow here,
  // not slow everywhere. Without the baseline, past a trot is enough.
  const SLOW_MS = 150;
  const slowRoute = (id, md) => {
    if (md == null) return true;
    if (md <= SLOW_MS) return false;
    const b = BASE && BASE[id], tk = b ? b.med24 ?? (b.last && !b.last.err ? b.last.ms : null) : null;
    return tk == null || (md > tk * 2 && md - tk > 50);
  };
  const RT_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="3.5" cy="12.5" r="1.5"/><circle cx="12.5" cy="3.5" r="1.5"/><path d="M5 12.5h4.5a2.5 2.5 0 0 0 0-5h-3a2.5 2.5 0 0 1 0-5H11"/></svg>';
  // Global Ping's icon (the five bars of its page): how the service answers from 18 places, packet loss included
  const PG_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 13v-3M5 13V8M8 13V5M11 13V9M14 13V7"/></svg>';
  function paintRow(s) {
    const el = document.getElementById("t-" + s.id); if (!el) return;
    const r = R.get(s.id), hot = D.spot === s.id ? " hot" : "";
    const b = el.querySelector(".b"), tail = el.querySelector(".tail"), ms = el.querySelector(".ms");
    if (!r || r.st === "run") {
      el.className = "row" + (r ? " run" : "") + hot; b.style.transform = ""; tail.style.transform = ""; ms.textContent = r ? "…" : "–"; el.title = ""; return;
    }
    const md = median(r.s), [tk, cls] = tierOf(md);
    el.className = "row " + (md == null ? "lost" : "done " + cls) + hot;
    const p = md == null ? 100 : pos(md) * 100;
    b.style.transform = `translateX(${p}%)`; tail.style.transform = md == null ? "" : `scaleX(${p / 100})`;
    ms.textContent = md == null ? "✕" : fmt(md);
    // slow or not back: links to trace the route to that same host and to ping it from 18 places (Route Trace and
    // Global Ping fill the target in; the visitor starts the test)
    if (slowRoute(s.id, md)) {
      const host = encodeURIComponent(new URL(s.url).hostname), tools = [];
      const rt = toolHref("trace", "?t=" + host), pg = toolHref("ping", "?t=" + host);
      if (rt) tools.push(`<a class="rt" href="${esc(rt)}" target="_blank" rel="noopener" title="${esc(t("rt_go", { s: nm(s) }))}" aria-label="${esc(t("rt_go", { s: nm(s) }))}">${RT_ICON}</a>`);
      if (pg) tools.push(`<a class="pg" href="${esc(pg)}" target="_blank" rel="noopener" title="${esc(t("pg_go", { s: nm(s) }))}" aria-label="${esc(t("pg_go", { s: nm(s) }))}">${PG_ICON}</a>`);
      if (tools.length) ms.insertAdjacentHTML("beforeend", tools.join(""));
    }
    const ok = r.s.filter(x => x != null);
    el.title = [nm(s) + " · " + t("tier_" + tk), r.w != null ? `${t("d_cold")} ${fmt(r.w)} ms` : "",
      ok.length ? `${t("d_samples")}: ${ok.map(fmt).join(" · ")} ms` : "", ok.length > 1 ? `${t("d_jit")} ±${fmt(jitter(ok))} ms` : ""].filter(Boolean).join("\n");
  }

  let RUN = null, LAST_DONE = false;
  async function runList(list, n, full) {
    if (RUN) RUN.ctl.abort();
    const q = list.slice(), ctl = newCtl(), run = RUN = { ctl, q, full, n: list.length, d: 0 };
    if (D.spot) q.sort((a, b) => (b.id === D.spot) - (a.id === D.spot));
    if (full) { clearTimeout(lineT); setMood("run"); say(runsToday() > 10 && Math.random() < 0.5 ? "mood_tired" : "mood_run"); setBusy(true); }
    const worker = async () => { while (q.length && !ctl.signal.aborted) { const s = q.shift(); await runOne(s, SUBS.includes(s) ? GRP_N : n, ctl.signal); run.d++; if (median(R.get(s.id).s) != null) run.ok = true; progress(run); blocked(run); } };
    await Promise.all(Array.from({ length: CONC }, worker));
    if (RUN !== run) return;
    RUN = null; LAST_DONE = true; setBusy(false); progress(null);
    summarize(!ctl.signal.aborted);
    if (full && !ctl.signal.aborted) saveRun();
    if (full && !ctl.signal.aborted && !ONE && !GRP && !CHECK) tokyoTrip();
    if (CHECK && full && !ctl.signal.aborted) EXITS.then(checkupResult);
  }
  // After a full run (so it never shares the line with the services' timing): a few tiny messages to the echo server
  // named in <meta name="ms-egress"> (`ws=`), over a WebSocket (it greets, then echoes each text frame), one at a time,
  // the first not counted. A round trip to one fixed place, for comparing routes; nothing is logged there. Silent when
  // the tag is absent (self-hosted) or it can't connect.
  const ECHO = endpoints("ms-egress").ws || "", TRIPS = 15;
  function tokyoTrip() {
    if (!ECHO || !window.WebSocket || !$("#exNote")) return;
    let el = $("#exTyo");
    if (!el) { el = document.createElement("p"); el.className = "ex-note tyo"; el.id = "exTyo"; el.hidden = true; $("#exNote").after(el); }
    let ws, rtt = [], sent = 0, at = 0;
    const end = () => { clearTimeout(stop); try { ws.close(); } catch (e) {} };
    const stop = setTimeout(end, 10000);
    const next = () => { if (sent > TRIPS) return show(); at = performance.now(); ws.send("p" + sent++); };
    const show = () => {
      end();
      const r = rtt.slice(1);
      if (r.length < 5) return;
      const md = median(r), jit = r.slice(1).reduce((a, v, i) => a + Math.abs(v - r[i]), 0) / (r.length - 1);
      el.textContent = t("tyo_line", { ms: fmt(md), jit: fmt(jit) }); el.hidden = false;
    };
    try { ws = new WebSocket(ECHO); } catch (e) { return; }
    ws.onmessage = e => {
      if (typeof e.data !== "string") return;
      if (e.data[0] === "{") return next();                   // the greeting
      if (e.data !== "p" + (sent - 1)) return;
      rtt.push(performance.now() - at);
      setTimeout(next, 100);
    };
    ws.onerror = end;
  }
  // Embedded in the checkup: when the first services all fail (an ad blocker stopping every probe, or no network at
  // all), say so at once instead of running out the timeouts; an error means no result follows (docs/checkup.md)
  const BLOCKED_AFTER = 10;
  function blocked(run) {
    if (!CHECK || !run.full || run.ok || run.d < BLOCKED_AFTER || run.ctl.signal.aborted) return;
    post({ type: "error", text: t("e_blocked") });
    run.ctl.abort();
  }
  function progress(run) {
    $("#prog i").style.width = run && !ONE ? (100 * run.d / run.n).toFixed(1) + "%" : "0";
    if (!run || ONE) return;
    $("#vHead").textContent = t("running", { d: run.d, n: run.n });
    if (run.full && !run.ctl.signal.aborted) post({ type: "progress", done: run.d, total: run.n, text: $("#vHead").textContent });
    paintStats();                                             // the three numbers move while the balls come back
  }
  function setBusy(b) { $("#run span").textContent = t(b ? "stop" : "run"); if ($("#deep")) $("#deep").disabled = b; paintCmpBtn(); }
  let lastSum = null;
  // the share button next to the verdict works once there is a result to share
  const paintShare = () => { if ($("#share")) $("#share").disabled = !lastSum; };
  const moodKey = () => lastSum ? "mood_" + lastSum.mood : RUN ? "mood_run" : "mood_sniff";
  // the stats row: local favorites, global services, and the overall median with how many came back
  function paintStats() {
    if (ONE) return paintOne();
    if (GRP) return paintGroup();
    const cell = (id, sg) => {
      const el = $(id), [tk, cls] = tierOf(sg.md);
      el.querySelector("b").innerHTML = sg.md != null ? `${fmt(sg.md)}<small>ms</small>` : sg.n ? "✕" : "–";
      el.querySelector("b").className = sg.md != null ? cls : "cx";
      return [el, tk, sg];
    };
    for (const [el, tk, sg] of [cell("#stLocal", segment(PACKS[pack] || [])), cell("#stGlobal", segment(SVC.list))])
      el.querySelector("i").textContent = sg.md != null ? t("tier_" + tk) : sg.n ? t("tier_lost") : "";
    const [el, , all] = cell("#stAll", segment(allServices()));
    el.querySelector("i").textContent = all.n ? tn("back", all.ok, { ok: all.ok, n: all.n }) : "";
    return all;
  }
  function summarize() {
    if (ONE) return summarizeOne();
    if (GRP) return summarizeGroup();
    // The overall median only describes this sample of services. The verdict, which splits local favorites,
    // global services and failures, decides the headline and what the dog says.
    const all = paintStats(), v = verdict();
    lastSum = { md: all.md, ok: all.ok, n: all.n, tier: tierOf(all.md)[0], mood: v.mood, v }; paintShare();
    setMood(v.mood); say("mood_" + v.mood);
    if (!sharedOn) afterLine(prevMd());
    hiddenExit();
    renderVerdict(v);
  }

  /* ---------- verdict: where it's fast, where it's slow, what that means ---------- */
  const USES = SVC.uses;                                      // see src/services.mjs
  // the finished services among a list, as a segment (median, how many answered, which didn't)
  function segment(list) {
    const svcs = list.filter(s => s && R.get(s.id) && R.get(s.id).st === "done");
    return segmentOf(svcs.map(s => median(R.get(s.id).s)), svcs.map(nm));
  }
  // which side the slowness is on (src/lib.mjs: diagnose), plus each everyday use
  function verdict() {
    const local = segment(PACKS[pack] || []), global = segment(SVC.list);
    const uses = USES.map(([k, ids, good, ok]) => {
      const sg = segment(ids.map(id => byId(id)));
      return sg.n ? { k, ids, md: sg.md, lost: sg.lost, st: useStatus(sg, good, ok) } : null;
    }).filter(Boolean);
    return { ...diagnose(local, global), local, global, lost: [...local.lost, ...global.lost], uses };
  }
  // headline: the diagnosis in a few words; detail: what it means, plus what didn't answer (numbers are in the stats)
  const verdictHead = v => t(v.key.replace("v_", "vh_"));
  function verdictText(v) {
    let s = t(v.key);
    if (v.lost.length) s += " " + t("v_fail", { list: v.lost.slice(0, 4).join(t("v_join")) + (v.lost.length > 4 ? "…" : "") });
    return s;
  }
  function renderVerdict(v) {
    if (ONE) { $("#vHead").textContent = t("running_one", { s: nm(ONE), d: 0, n: ONE_N }); $("#vText").textContent = t("v_one_wait", { s: nm(ONE) }); return; }
    if (GRP) { $("#vHead").textContent = t("running", { d: 0, n: GRP.list.length }); $("#vText").textContent = t("v_grp_wait", { g: GRP.name }); return; }
    $("#vHead").textContent = v ? verdictHead(v) : t("running", { d: 0, n: allServices().length });
    // while testing, the same lines hold placeholders, so nothing moves when the verdict arrives
    $("#vText").textContent = v ? verdictText(v) : t("v_wait");
    // each use names the services it is judged on, and points at them in the field (hover, focus or tap)
    const based = u => u.ids.map(id => nm(byId(id))).join(t("v_join")) + (u.md != null ? ` · ${fmt(u.md)} ms` : "") +
      (u.lost.length ? ` · ${t("tier_lost")}: ${u.lost.join(t("v_join"))}` : "");
    $("#vUses").innerHTML = v ? v.uses.map(u => `<button type="button" class="use s-${u.st}" data-ids="${u.ids.join(",")}" title="${esc(based(u))}" aria-label="${esc(t("use_" + u.k) + " " + t("st_" + u.st) + ": " + based(u))}">${esc(t("use_" + u.k))}<b>${esc(t("st_" + u.st))}</b></button>`).join("")
      : USES.map(([k]) => `<span class="use">${esc(t("use_" + k))}<b>…</b></span>`).join("");
  }
  let pinned = null;
  const mark = ids => document.querySelectorAll(".row").forEach(r => r.classList.toggle("hl", !!ids && ids.includes(r.id.slice(2))));
  const useOf = e => e.target.closest && e.target.closest("button.use");
  const usesEl = $("#vUses") || document.createElement("div");   // absent on a single-service page
  usesEl.addEventListener("mouseover", e => { const b = useOf(e); if (b) mark(b.dataset.ids.split(",")); });
  usesEl.addEventListener("mouseout", e => { if (useOf(e)) mark(pinned); });
  usesEl.addEventListener("focusin", e => { const b = useOf(e); if (b) mark(b.dataset.ids.split(",")); });
  usesEl.addEventListener("focusout", () => mark(pinned));
  usesEl.addEventListener("click", e => {                     // a tap pins the highlight (phones have no hover)
    const b = useOf(e); if (!b) return;
    const ids = b.dataset.ids.split(",");
    pinned = pinned && pinned.join() === ids.join() ? null : ids;
    document.querySelectorAll("button.use").forEach(x => x.setAttribute("aria-pressed", x === b && !!pinned));
    mark(pinned || ids);
  });

  /* ---------- a group (category or region) ---------- */
  // the group's median, and its fastest and slowest service
  function paintGroup() {
    const sg = segment(GRP.list), done = GRP.list.filter(s => R.get(s.id) && R.get(s.id).st === "done");
    const meds = done.map(s => [s, median(R.get(s.id).s)]).filter(([, m]) => m != null).sort((a, b) => a[1] - b[1]);
    const cell = (id, v, sub) => {
      const b = $(id + " b"), [, c] = tierOf(v);
      b.innerHTML = v != null ? `${fmt(v)}<small>ms</small>` : sg.n ? "✕" : "–"; b.className = v != null ? c : "cx";
      $(id + " i").textContent = sub;
    };
    cell("#stMed", sg.md, sg.n ? tn("back", sg.ok, { ok: sg.ok, n: sg.n }) : "");
    cell("#stBest", meds.length ? meds[0][1] : null, meds.length ? nm(meds[0][0]) : "");
    cell("#stWorst", meds.length > 1 ? meds[meds.length - 1][1] : null, meds.length > 1 ? nm(meds[meds.length - 1][0]) : "");
    return sg;
  }
  function summarizeGroup() {
    const sg = paintGroup(), gr = grade(sg), [tk] = tierOf(sg.md);
    $("#vHead").textContent = gr === "blocked" ? t("vh_grp_lost", { g: GRP.name }) : t("vh_grp", { g: GRP.name, tier: t("tier_" + tk) });
    let text = t("v_grp_" + gr, { g: GRP.name });
    if (sg.lost.length && gr !== "blocked") text += " " + t("v_fail", { list: sg.lost.join(t("v_join")) });
    $("#vText").textContent = text;
    const mood = gr === "blocked" ? "lost" : tk;
    lastSum = { md: sg.md, ok: sg.ok, n: sg.n, tier: tk, mood }; paintShare();
    setMood(mood); say("mood_" + mood); if (!sharedOn) afterLine(null);
  }

  /* ---------- a single service ---------- */
  function paintOne() {
    const r = R.get(ONE.id) || { s: [], w: null, st: "" }, ok = r.s.filter(v => v != null), md = median(ok), [tk, cls] = tierOf(md);
    const cell = (id, v, sub, c, pre = "") => {
      const b = $(id + " b");
      b.innerHTML = v != null ? `${pre}${fmt(v)}<small>ms</small>` : r.st === "done" ? "✕" : "–"; b.className = v != null ? c || "" : "cx";
      $(id + " i").textContent = sub;
    };
    cell("#stMed", md, (md != null ? t("tier_" + tk) : r.st === "done" ? t("tier_lost") : "") + (r.pop ? " · " + t("pop_s", { pop: r.pop }) : ""), cls);
    cell("#stCold", r.w, r.w != null ? "DNS + TCP + TLS" : "");
    cell("#stJit", ok.length > 1 ? jitter(ok) : null, ok.length ? tn("one_samples", ok.length, { n: ok.length }) : "", "", "±");
    // every sample is a ball on the lane, the median a bigger one
    const at = v => (pos(v) * 100).toFixed(1) + "%";
    $("#dots").innerHTML = ok.map(v => `<i class="${tierOf(v)[1]}" style="left:${at(v)}"></i>`).join("") + (md != null ? `<b class="${cls}" style="left:${at(md)}"></b>` : "");
    if (r.st === "run") { $("#vHead").textContent = t("running_one", { s: nm(ONE), d: r.s.length, n: ONE_N }); $("#prog i").style.width = (100 * r.s.length / ONE_N) + "%"; }
    return { md, ok: ok.length ? 1 : 0, n: 1 };
  }
  function summarizeOne() {
    const r = R.get(ONE.id), ok = r ? r.s.filter(v => v != null) : [], md = median(ok), [tk] = tierOf(md);
    paintOne();
    const key = md == null ? "lost" : md <= 80 ? "fast" : md <= 150 ? "ok" : md <= 300 ? "slow" : "far";
    $("#vHead").textContent = md == null ? t("vh_one_lost", { s: nm(ONE) }) : t("vh_one", { s: nm(ONE), tier: t("tier_" + tk) });
    $("#vText").textContent = t("v_one_" + key, { s: nm(ONE) });
    const mood = md == null ? "lost" : tk;
    lastSum = { md, ok: ok.length ? 1 : 0, n: 1, tier: tk, mood }; paintShare();
    setMood(mood); say("mood_" + mood);
    $("#prog i").style.width = "0";
  }

  /* ---------- controls ---------- */
  const start = n => { if (ONE) n = ONE_N; if (GRP) n = GRP_N; for (const s of allServices()) { R.delete(s.id); paintRow(s); } lastSum = null; paintShare(); renderVerdict(null); paintStats(); runList(allServices(), n, true); };
  $("#run").onclick = () => { if (RUN) { RUN.ctl.abort(); return; } leaveShared(); start(3); };
  if ($("#deep")) { $("#deep").title = t("deep_t"); $("#deep").onclick = () => { leaveShared(); start(10); }; }

  /* ---------- dialogs ---------- */
  const $$ = s => [...document.querySelectorAll(s)];
  function openDlg(id) { $("#" + id).hidden = false; document.documentElement.style.overflow = "hidden"; $("#" + id + " [data-close]").focus(); }
  function closeDlg() { $$(".scrim").forEach(s => { s.hidden = true; }); document.documentElement.style.overflow = ""; }
  $$("[data-close]").forEach(b => { b.onclick = closeDlg; });
  $$(".scrim").forEach(s => s.addEventListener("click", e => { if (e.target === s) closeDlg(); }));
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeDlg(); });
  // help: one answer at a time; a picker with previous / next on phones
  let helpIdx = 0;
  const helpN = $$("#helpNav [data-hq]").length;
  $("#helpSel").innerHTML = $$("#helpNav [data-hq]").map((b, i) => `<option value="${i}">${i + 1} / ${helpN} · ${esc(b.textContent)}</option>`).join("");
  function showHelp(i) {
    helpIdx = Math.max(0, Math.min(helpN - 1, i));
    $$("#helpNav [data-hq]").forEach(b => b.setAttribute("aria-selected", +b.dataset.hq === helpIdx));
    $$("#helpC [data-hqb]").forEach(a => { a.hidden = +a.dataset.hqb !== helpIdx; });
    $("#helpSel").value = helpIdx;
    $$("[data-hstep]").forEach(b => { b.disabled = helpIdx + +b.dataset.hstep < 0 || helpIdx + +b.dataset.hstep >= helpN; });
    $("#helpC").scrollTop = 0;
  }
  $("#helpBtn").onclick = () => { showHelp(helpIdx); openDlg("help"); };
  // the command-line card (home page): its dialog, filled in on first open with every way to run the tool (the site
  // comes from the card's install line, so a self-hosted copy hands out its own). Each command line is its own copy
  // button: a click copies it, and its mark turns to a tick for a moment
  function cliBody() {
    const site = /^curl -fsSL (\S+)\/i/.exec($(".cli code").textContent)[1], ext = extIcon("ext");
    const marks = [...$$(".cli .cmdline svg")].map(x => x.outerHTML).join("");
    const line = (cmd, note) => `<button class="cmdline" type="button" data-copy title="${esc(t("copy"))}"><code>${esc(cmd)}</code>${marks}</button>` + (note ? `<span class="note">${esc(t(note))}</span>` : "");
    const sec = (h, body) => `<section class="rblk"><b>${esc(t(h))}</b>${body}</section>`, win = `${site}/dl/latest/httpslatency-windows-amd64.exe`;
    return sec("cli_install", line(`curl -fsSL ${site}/i | sh`, "cli_install_s")) + sec("cli_once", line(`curl -fsSL ${site}/i | sh -s -- run`)) +
      sec("cli_wget", line(`wget -qO- ${site}/i | sh`)) +
      sec("cli_opts", line("httpslatency -c ai,video,game", "cli_o_cat") + line("httpslatency -s chatgpt,github -n 10", "cli_o_svc") +
        line("httpslatency -6", "cli_o_v6") + line("httpslatency --json > latency.json", "cli_o_json")) +
      sec("cli_win", line(`irm ${site}/i.ps1 | iex`, "cli_win_s") + `<a class="dl" href="${esc(win)}">httpslatency-windows-amd64.exe ↓</a>`) +
      `<a class="cli-gh" href="${esc($(".cli-gh").href)}" target="_blank" rel="noopener noreferrer"><svg class="gh-ic" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" aria-hidden="true"><use href="#ghMark"/></svg>${esc(t("cli_src"))}${ext}</a>`;
  }
  $$("[data-cli]").forEach(b => { b.onclick = () => { if (!$("#cliB").firstChild) $("#cliB").innerHTML = cliBody(); openDlg("cli"); }; });
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-copy]");
    if (!b || !navigator.clipboard) return;
    navigator.clipboard.writeText(b.querySelector("code").textContent).then(() => {
      b.classList.add("done"); b.title = t("copied");
      setTimeout(() => { b.classList.remove("done"); b.title = t("copy"); }, 1200);
    }, () => {});
  });
  $$("#helpNav [data-hq]").forEach(b => { b.onclick = () => showHelp(+b.dataset.hq); });
  $("#helpSel").onchange = e => showHelp(+e.target.value);
  $$("[data-hstep]").forEach(b => { b.onclick = () => showHelp(helpIdx + +b.dataset.hstep); });

  /* ---------- share: the shared dialog (/assets/share/, from 1ms-shell), a link that carries the result ---------- */
  // The link carries no IP address (format and parsing: src/lib.mjs). City and network go in only when the visitor
  // ticks the dialog's box; the country always does, since it says which sites were local.
  const whereOf = g => g ? [g.city, g.cc && country(g.cc)].filter(Boolean).join(", ") : "";
  const exitsFor = show => show ? NET.groups : NET.groups.map(g => ({ ...g, city: "", org: "", asn: null }));
  const resultCode = show => encodeShare({ ts: SHARED && sharedOn ? SHARED.ts : Date.now(), pack, groups: exitsFor(show),
    res: fromEntries(allServices().filter(s => R.get(s.id) && R.get(s.id).st === "done").map(s => [s.id, median(R.get(s.id).s)])) });
  if ($("#share")) $("#share").onclick = async () => {
    if (!lastSum) return;
    const mod = await import("/assets/share/share.js?v=12").catch(() => null);
    if (!mod) { window.msShareDown && window.msShareDown(); return; }
    const { share } = mod;
    const s = lastSum, card = cardLayout();
    share({
      // the header names what was tested (a group or one service); the home page's name is 1ms.dog, already the host there
      lang: LANG, name: ONE ? nm(ONE) : GRP ? GRP.name : "", file: "1ms-dog",
      show: ["city", "isp"], never: ["ip", "colo"], canShow: NET.groups.some(g => g.city || g.org || g.asn),
      link: show => location.origin + PAGE + "r/" + resultCode(show),
      home: location.origin + PAGE,
      text: show => tn("share_text", s.n, { ok: s.ok, n: s.n, where: whereOf(exitsFor(show)[0]) || "?", ms: s.md != null ? fmt(s.md) : "–", tier: t("tier_" + s.tier) }),
      height: card.height, draw: card.draw,
      ts: SHARED && sharedOn ? SHARED.ts : Date.now(),
    }).open();
  };

  // "Report a problem" (the shell's dialog, opened from the footer) attaches what the visitor saw, the same way a
  // share link holds it: country and local/proxy per exit, no address, city or network; each service's samples
  window.msReport = () => {
    const s = lastSum, done = allServices().filter(x => R.get(x.id) && R.get(x.id).st !== "run");
    return {
      summary: s ? tn("share_text", s.n, { ok: s.ok, n: s.n, where: whereOf(exitsFor(false)[0]) || "?", ms: s.md != null ? fmt(s.md) : "–", tier: t("tier_" + s.tier) })
        : $("#vHead").textContent,
      data: { page: PAGE, lang: LANG, pack, shared: !!(SHARED && sharedOn), link: done.length ? location.origin + PAGE + "r/" + resultCode(false) : null,
        exits: NET.groups.map(g => ({ cc: g.cc, proxy: g.proxy })),
        results: fromEntries(done.map(x => { const r = R.get(x.id); return [x.id, { md: median(r.s), cold: r.w == null ? null : Math.round(r.w), s: r.s, pop: r.pop || undefined }]; })) },
    };
  };

  // The card's middle: the same picture as the page (dog, headline, the three numbers, exits, every ball at its
  // distance), in the page's theme. A group page draws its one group full width, a single service its samples.
  // The dialog draws the frame (logo, QR code, date) around it, between kit.top and kit.bottom.
  const img = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  function cardLayout() {
    let L = null;
    // measured first, for the card's height; the exits depend on the share box (city and network, or not)
    const height = (m, kit) => {
      const { W, P, top: T, F } = kit, list = allServices().filter(s => R.get(s.id) && R.get(s.id).st === "done");
      const groups = (ONE ? (SUBS.length ? [{ name: t("sub_" + ONE.id), items: SUBS }] : []) : GRP ? [{ name: GRP.name, items: GRP.list }] : [{ name: t("cat_local"), items: PACKS[pack] }, ...SVC.cats.map(c => ({ name: t("cat_" + c), items: SVC.list.filter(s => s.cat === c) }))])
        .map(g => ({ name: g.name, items: g.items.filter(s => list.includes(s)) })).filter(g => g.items.length);
      // three columns (one on a group page), filled in order, about equally tall
      const NC = GRP || ONE ? 1 : 3, RH = 26, GH = 34, total = groups.reduce((a, g) => a + GH + g.items.length * RH, 0), cols = Array.from({ length: NC }, () => []);
      let ci = 0, hcol = 0;
      for (const g of groups) { const h = GH + g.items.length * RH; if (hcol && hcol + h / 2 > total / NC && ci < NC - 1) { ci++; hcol = 0; } cols[ci].push(g); hcol += h; }
      const oneH = ONE ? 80 : 0, colH = oneH + Math.max(0, ...cols.map(c => c.reduce((a, g) => a + GH + g.items.length * RH, 0)));
      // Same order as the page: headline, what it means, the three numbers, exits, then every ball.
      // The headline and its detail stay clear of the dog on the right. The card is also the link preview, shrunk to
      // about half into 1200×630, so the headline and the three numbers are drawn big enough to read there.
      const lines = (s0, font, w) => { m.font = font; return wrap(m, s0, w); };
      const head = lastSum.v ? verdictHead(lastSum.v) : $("#vHead").textContent, detail = lastSum.v ? verdictText(lastSum.v) : $("#vText").textContent;
      const hLines = head ? lines(head, `700 60px ${F}`, W - P * 2 - 250) : [];
      const dLines = detail ? lines(detail, `400 28px ${F}`, W - P * 2 - 250) : [];
      const hTop = T + 58, dTop = hTop + (hLines.length - 1) * 70 + 56, sTop = Math.max(dTop + dLines.length * 40 + 14, T + 170), SH = 144;
      const exits = exitsFor(kit.show).slice(0, 3), eTop = sTop + SH + 46, top = eTop + exits.length * 40 - 18;
      L = { groups, cols, NC, RH, GH, oneH, hLines, dLines, hTop, dTop, sTop, SH, exits, eTop, top };
      return top + colH + 30 + 70;
    };
    const draw = async (x, kit) => {
      const { W, P, F, M, v, clip, fit } = kit, { cols, NC, RH, GH, oneH, hLines, dLines, hTop, dTop, sTop, SH, exits, eTop, top } = L;
      const C = { bg: v("bg"), panel: v("panel"), line: v("line"), fg: v("fg"), muted: v("muted"), c0: v("t0"), c1: v("t1"), c2: v("t2"), c3: v("t3"), c4: v("t4"), c5: v("t5"), cx: v("muted"), gold: v("ink"), warn: v("warn") };
      try { x.drawImage(await img("/assets/shiba-run.svg"), 150, 20, 700, 420, W - P - 220, kit.top, 220, 132); } catch (e) {}
      x.textBaseline = "alphabetic";
      x.fillStyle = C.fg; x.font = `700 60px ${F}`; hLines.forEach((l, i) => x.fillText(l, P, hTop + i * 70));
      x.fillStyle = C.muted; x.font = `400 28px ${F}`; dLines.forEach((l, i) => x.fillText(l, P, dTop + i * 40));
      // the three numbers
      const s = lastSum, v0 = s.v, cw3 = (W - P * 2 - 2 * 16) / 3;
      const cells = v0 ? [[t("seg_local"), v0.local, ""], [t("seg_global"), v0.global, ""], [t("med"), { md: s.md }, tn("back", s.ok, { ok: s.ok, n: s.n })]].map(([label, sg, sub]) => {
        const md = sg ? sg.md : null, [tk, k] = tierOf(md);
        return { label, num: md != null ? fmt(md) : "✕", ms: md != null, k, sub: sub || (md != null ? t("tier_" + tk) : t("tier_lost")) };
      }) : [...document.querySelectorAll("#sum .stat")].map(el => {          // group and service pages: their stats as shown
        const b = el.querySelector("b");
        return { label: el.querySelector("em").textContent, num: b.firstChild ? b.firstChild.textContent : "–", ms: !!b.querySelector("small"), k: C[b.className] ? b.className : "fg", sub: el.querySelector("i").textContent };
      });
      cells.forEach((cl, i) => {
        const cx0 = P + i * (cw3 + 16);
        x.fillStyle = C.panel === C.bg ? C.line + "55" : C.panel; roundRect(x, cx0, sTop, cw3, SH, 14); x.fill();
        x.fillStyle = C.muted; x.font = `400 24px ${F}`; x.fillText(cl.label, cx0 + 22, sTop + 40);
        x.fillStyle = C[cl.k]; x.font = `600 70px ${M}`; x.fillText(cl.num, cx0 + 22, sTop + 116);
        const nw = x.measureText(cl.num).width;
        // the line after the number: a smaller font first, then two lines, never "…" (kit.fit)
        const sub = (cl.ms ? "ms  " : "") + cl.sub, sw = cw3 - 54 - nw;
        x.fillStyle = C.muted; fit(x, sub, sw, 24, 16, 400);
        if (x.measureText(sub).width <= sw) x.fillText(sub, cx0 + 22 + nw + 10, sTop + 116);
        else wrap(x, sub, sw).slice(0, 2).forEach((l, j, a) => x.fillText(l, cx0 + 22 + nw + 10, sTop + 116 - (a.length - 1 - j) * 20));
      });
      // exits, without IPs
      let y = eTop;
      for (const g of exits) {
        const kind = g.kind || (g.proxy ? "proxy" : "direct");
        const k = t(kind === "proxy" ? "k_proxy" : kind === "unknown" ? "k_unknown" : "k_local");
        const col = kind === "proxy" ? C.warn : kind === "unknown" ? C.muted : C.c1;
        x.font = `600 18px ${F}`; const kw = x.measureText(k).width + 20;
        x.fillStyle = col + "30"; roundRect(x, P, y - 22, kw, 30, 7); x.fill();
        x.fillStyle = col; x.fillText(k, P + 10, y);
        let xx = P + kw + 12;
        if (g.cc) { try { const f = await img(`/flags/${flagCode(g.cc)}.svg`); x.drawImage(f, xx, y - 19, 32, 24); xx += 42; } catch (e) {} }
        // the place in full (smaller if it must be), then the network: by its number alone if the name doesn't fit
        const w = whereOf(g) || "?"; x.fillStyle = C.fg; fit(x, w, W - P - xx, 22, 16, 600); x.fillText(w, xx, y);
        xx += x.measureText(w).width + 14;
        const net = [g.org, g.asn && "AS" + g.asn].filter(Boolean).join(" · "), room = W - P - xx;
        x.fillStyle = C.muted; x.font = `400 20px ${F}`;
        if (x.measureText(net).width <= room) x.fillText(net, xx, y); else if (g.asn) x.fillText(clip(x, "AS" + g.asn, room), xx, y);
        y += 40;
      }
      // the field: a single service's samples on one lane, the median the big ball
      if (ONE) {
        const r = R.get(ONE.id), ok = r ? r.s.filter(v => v != null) : [], md = median(ok), [, k] = tierOf(md), l0 = P + 200, l1 = W - P - 90, cy = top + 40;
        x.fillStyle = C.fg; fit(x, nm(ONE), 188, 22, 16, 600); x.fillText(clip(x, nm(ONE), 188), P, cy + 8);
        x.fillStyle = C.line; x.fillRect(l0, cy - 2, l1 - l0, 4);
        for (const v of ok) { x.beginPath(); x.arc(l0 + (l1 - l0) * pos(v), cy, 7, 0, Math.PI * 2); x.fillStyle = C[tierOf(v)[1]] + "88"; x.fill(); }
        if (md != null) { x.beginPath(); x.arc(l0 + (l1 - l0) * pos(md), cy, 12, 0, Math.PI * 2); x.fillStyle = C[k]; x.fill(); }
        x.fillStyle = md == null ? C.muted : C[k]; x.font = `600 24px ${M}`; x.textAlign = "right"; x.fillText(md == null ? "✕" : fmt(md), W - P, cy + 8); x.textAlign = "left";
      }
      const cw = (W - P * 2 - 40 * (NC - 1)) / NC, laneX = NC === 1 ? 200 : 136, msW = 60;
      cols.forEach((col, i) => {
        let yy = top + oneH + 20; const x0 = P + i * (cw + 40);
        for (const g of col) {
          x.fillStyle = C.muted; x.font = `600 15px ${F}`; x.fillText(g.name.toUpperCase(), x0, yy + 22); yy += GH;   // the title sits clear of the row above
          for (const sv of g.items) {
            const md = median(R.get(sv.id).s), [, k] = tierOf(md), l0 = x0 + laneX, l1 = x0 + cw - msW - 10, cy = yy + 6;
            x.fillStyle = C.fg; x.font = `400 18px ${F}`; x.fillText(clip(x, sv.short || nm(sv), laneX - 12), x0, yy + 12);
            x.fillStyle = C.line; x.fillRect(l0, cy - 1.5, l1 - l0, 3);
            const px = md == null ? l1 : l0 + (l1 - l0) * pos(md);
            if (md != null) { x.fillStyle = C[k] + "99"; x.fillRect(l0, cy - 1.5, px - l0, 3); }
            x.beginPath(); x.arc(px, cy, 7, 0, Math.PI * 2);
            if (md == null) { x.strokeStyle = C.muted; x.lineWidth = 2; x.stroke(); } else { x.fillStyle = C[k]; x.fill(); }
            x.fillStyle = md == null ? C.muted : C[k]; x.font = `600 18px ${M}`; x.textAlign = "right"; x.fillText(md == null ? "✕" : fmt(md), x0 + cw, yy + 12); x.textAlign = "left";
            yy += RH;
          }
        }
      });
    };
    return { height, draw };
  }
  function roundRect(x, l, t0, w, h, r) { x.beginPath(); x.moveTo(l + r, t0); x.arcTo(l + w, t0, l + w, t0 + h, r); x.arcTo(l + w, t0 + h, l, t0 + h, r); x.arcTo(l, t0 + h, l, t0, r); x.arcTo(l, t0, l + w, t0, r); x.closePath(); }
  // lines that fit width w: break at spaces, or anywhere in CJK text
  function wrap(x, s, w) {
    const out = []; let line = "";
    for (const tok of s.match(/[　-鿿가-힯＀-￯]|[^\s　-鿿가-힯＀-￯]+\s*|\s+/g) || []) {
      if (line && x.measureText(line + tok).width > w) { out.push(line.trimEnd()); line = tok.trimStart(); } else line += tok;
    }
    if (line.trim()) out.push(line.trimEnd());
    return out;
  }

  /* ---------- a shared result ---------- */
  // Opening a shared link shows that result and doesn't test until the visitor asks for their own. The banner above
  // it is the shared one (/assets/share/share.js: received); the visitor's own test, once done, offers the comparison
  // of the two in that banner (compare mode below)
  const SHARED = parseShare(RLINK ? RLINK[1] : location.hash, PACKS);
  let RCV = null;
  async function showShared(S) {
    if (!ONE && !GRP && S.pack !== pack) showPack(S.pack);
    NET.groups = S.groups; NET.done = true; renderExits(); $("#eye").hidden = true;
    for (const s of allServices()) if (s.id in S.res) { R.set(s.id, { w: null, s: S.res[s.id] == null ? [] : [S.res[s.id]], st: "done" }); paintRow(s); }
    summarize(false);
    const { received } = await import("/assets/share/share.js?v=12");
    RCV = received({ lang: LANG, ts: S.ts, at: $(".hero"), test: () => { VS = encodeShare(SHARED); leaveShared(); start(3); } });
  }
  let sharedOn = false;
  function leaveShared() {
    if (!sharedOn) return;
    sharedOn = false; $("#shared").hidden = true; $("#eye").hidden = false;
    history.replaceState(null, "", PAGE + location.search);
    NET.groups = []; NET.seen = []; NET.geo = {}; NET.done = false; NET.hidden = null; renderExits();
    checkExits().catch(() => {});
  }
  $("#testMine").onclick = () => { leaveCompare(); leaveShared(); start(3); };

  /* ---------- compare mode: two results side by side (/c/<a>/<b>) ---------- */
  // The view, each row's change and the headline are the shared compare mode (/assets/share/compare.js, from
  // 1ms-shell; the Worker writes the preview title with the same words); this page gives it the rows (src/lib.mjs:
  // diffShares). The second result comes from this browser's own earlier run, or from testing right after opening
  // someone else's result. Links carry what the share box allows (city and network only when ticked).
  let HIST = ONE || GRP ? [] : parseHist(store.get(K.hist)), VS = null;
  const cmpBtn = $("#cmpBtn");
  const bareCode = c => { const S = parseShare(c, PACKS); return S ? encodeShare(bare(S)) : c; };
  const cmpLink = (a, b) => PAGE + "c/" + a + "/" + b;
  // each finished home run is kept in this browser (newest first): the newest and the one before it can be compared
  // the overall median of this browser's last home run, when it tested the same services (the dog reacts to the change)
  const prevMd = () => { if (ONE || GRP || !HIST.length) return null; const S = parseShare(HIST[0], PACKS); return S && S.pack === pack ? segmentOf(Object.values(S.res), []).md : null; };
  function saveRun() {
    if (ONE || GRP || CHECK || sharedOn || !lastSum) return;
    const code = resultCode(true);
    HIST = addHist(HIST, code); store.set(K.hist, JSON.stringify(HIST));
    if (VS) { const a = VS; VS = null; if (RCV) RCV.done(cmpLink(a, bareCode(code))); }   // after testing beside a shared result
    paintCmpBtn();
  }
  function paintCmpBtn() {
    if (!cmpBtn) return;
    cmpBtn.disabled = !!RUN || sharedOn || HIST.length < 2;
    cmpBtn.title = t(HIST.length < 2 ? "cmp_none" : "cmp");
  }
  if (cmpBtn) cmpBtn.onclick = () => { if (HIST.length >= 2) location.href = cmpLink(bareCode(HIST[1]), bareCode(HIST[0])); };

  const CMPS = CLINK && !CHECK && $("#cmpBox") ? [parseShare(CLINK[1], PACKS), parseShare(CLINK[2], PACKS)] : null;
  let cmpOn = false, CV = null, CS = null;
  const names = fromEntries([...SVC.list, ...PACK_SERVICES].map(s => [s.id, nm(s)]));
  // the same input the Worker gives it (src/worker.js compareView)
  const cmpView = compare => {
    const side = S => ({ ts: S.ts, sub: show => exitsText(show ? S.groups : bare(S).groups, country, t) });
    const d = diffShares(CS[0], CS[1], { names, services: SVC.list, packs: PACKS, cats: SVC.cats, uses: SVC.uses, label: t });
    return compare({ lang: LANG, a: side(CS[0]), b: side(CS[1]), ...d, words: "speed" });
  };
  async function showCompare() {
    cmpOn = true;
    // a side that is this visitor's own result has its city and network in this browser: shown here, and the share
    // box can add them to the link
    CS = CMPS.map(S => ownOf(HIST, S, PACKS) || S);
    const { compare } = await import("/assets/share/compare.js?v=3");
    CV = cmpView(compare);
    if ($("#cmpHead")) CV.renderHead($("#cmpHead"));          // in the visitor's time zone, with their own side's city
    await CV.render($("#cmpView"));
  }
  // the head and the share button are in the banner only on a compare page: the Worker puts them there (src/worker.js)
  if ($("#cmpShare")) $("#cmpShare").onclick = async () => {
    if (!CV) return;
    const mod = await import("/assets/share/share.js?v=12").catch(() => null);
    if (!mod) { window.msShareDown && window.msShareDown(); return; }
    const { share } = mod;
    const code = (S, show) => encodeShare(show ? S : bare(S));
    share({
      lang: LANG, name: $("h1").textContent, file: "1ms-dog-compare",
      show: ["city", "isp"], never: ["ip", "colo"], canShow: CS.some(S => S.groups.some(g => g.city || g.org || g.asn)),
      link: show => location.origin + cmpLink(code(CS[0], show), code(CS[1], show)),
      home: location.origin + PAGE, text: () => CV.text, height: CV.height, draw: CV.draw,
      foot: () => [t("cmp_h")], ts: CS[1].ts,
    }).open();
  };
  // back to the test: the page as it is without a compare link
  function leaveCompare() {
    if (!cmpOn && !document.documentElement.classList.contains("cmp")) return;
    cmpOn = false; document.documentElement.classList.remove("cmp");
    if (CLINK) history.replaceState(null, "", PAGE + location.search);
    if (!NET.done && !NET.prog) checkExits().catch(() => {});
  }

  /* ---------- run on open, or wait for a click (the choice is remembered in this browser) ---------- */
  const autoBox = $("#auto");
  // home tests 40+ services at once, so it waits for a click unless the visitor turned auto-run on; a service or group page is a few requests and runs unless turned off
  autoBox.checked = ONE || GRP ? store.get(K.auto) !== "0" : store.get(K.auto) === "1";
  autoBox.onchange = () => store.set(K.auto, autoBox.checked ? "1" : "0");
  // with the switch off, the exit check still runs (a few small requests); the 40-service test waits for "Start"
  function waitForClick() {
    if (RUN || lastSum) return;
    $("#vHead").textContent = t("vh_manual"); $("#vText").textContent = ONE ? t("v_one_wait", { s: nm(ONE) }) : GRP ? t("v_grp_wait", { g: GRP.name }) : t("v_manual");
    setMood("idle");
    if (late()) { say("mood_late"); act("yawn", 1800); } else say("mood_idle");
  }

  /* ---------- Connection Checkup: the result, for the report (fields and facts: 1ms-shell docs/checkup.md) ---------- */
  let EXITS = Promise.resolve();
  const KEY_MS = ["google", "youtube", "netflix", "chatgpt", "claude", "gemini", "github", "telegram", "discord", "steam", "cloudflare"];
  function checkupResult() {
    const v = lastSum.v, r1 = x => x == null ? null : Math.round(x * 10) / 10, ms = x => x != null ? fmt(x) + " ms" : "✕";
    const done = allServices().filter(s => R.get(s.id) && R.get(s.id).st === "done"), med = s => median(R.get(s.id).s);
    // what didn't answer first, then the everyday uses that are blocked or slow, then the ones that are fine
    const findings = [...(v.lost.length ? [{ level: "bad", text: t("v_fail", { list: v.lost.slice(0, 4).join(t("v_join")) + (v.lost.length > 4 ? "…" : "") }) }] : []),
      ...v.uses.filter(u => u.st === "blocked").map(u => ({ level: "bad", text: t("use_" + u.k) + " · " + t("st_" + u.st) })),
      ...v.uses.filter(u => u.st === "slow").map(u => ({ level: "warn", text: t("use_" + u.k) + " · " + t("st_" + u.st) })),
      ...v.uses.filter(u => u.st === "great" || u.st === "ok").map(u => ({ level: "ok", text: t("use_" + u.k) + " · " + t("st_" + u.st) }))].slice(0, 4);
    post({ type: "result", lang: LANG, path: PAGE + "r/" + resultCode(false), grade: null, score: null, headline: verdictHead(v),
      stats: [{ label: t("seg_local"), value: ms(v.local.md) }, { label: t("seg_global"), value: ms(v.global.md) },
        { label: t("med"), value: ms(lastSum.md) }, { label: t("e_back"), value: lastSum.ok + "/" + lastSum.n }],
      findings,
      facts: { median: r1(lastSum.md), localMedian: r1(v.local.md), globalMedian: r1(v.global.md),
        unreachable: done.filter(s => med(s) == null).map(s => s.id),
        ms: fromEntries(KEY_MS.map(id => done.find(s => s.id === id)).filter(Boolean).map(s => [s.id, r1(med(s))])) } });
  }
  // the report sizes the frame to the content
  if (CHECK && window.ResizeObserver) {
    let last = 0;
    new ResizeObserver(() => { const h = Math.ceil($(".app").getBoundingClientRect().height); if (h !== last) post({ type: "size", height: last = h }); }).observe($(".app"));
  }

  /* ---------- go ---------- */
  setMood("sniff");
  paintCmpBtn();
  if (CMPS && CMPS[0] && CMPS[1]) showCompare();
  else if (SHARED && !CHECK) { leaveCompare(); sharedOn = true; showShared(SHARED).catch(() => {}); }
  else {
    leaveCompare();                                           // a compare link that doesn't read: the plain page
    const exitP = EXITS = checkExits().catch(() => {});
    // the exits pick the local pack; give them a moment, then the dog starts fetching either way (the checkup always runs)
    if (autoBox.checked || CHECK) Promise.race([exitP, sleep(1500)]).then(() => start(3));
    else exitP.then(waitForClick);
  }
})();
