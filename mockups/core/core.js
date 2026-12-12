/* Shared core for the "Mother Bat's Journey" mockups (v3).
   Everything stop-specific comes from data/journey.json; this file only knows how to draw it.
   v4: a real map. MapLibre GL (vendored, offline) draws Natural Earth boundaries (data/geo/geo.js);
   stops are real lon/lat (stop.geo in journey.json). Roosts are soft halos, never pins.

   The journey is one number, p, running over "scenes":
     0            overview: the whole corridor
     1..n         outbound stops (the bat travels between them)
     n+1          return begins (pup joins)
     n+2          home: back at the mating cave
     n+3          final: all partners, impact, call to action
   Each mockup only decides how the viewer moves p (scroll, buttons, timeline).
   Two views of the same journey: "top" (top-down ink map) and "pov" (bat's-eye). */
(() => {
  "use strict";

  const script = document.currentScript;
  const ROOT = (script && script.dataset.root) || "../../";
  const params = new URLSearchParams(location.search);
  const LANG = params.get("lang") || "en";
  const DEBUG = params.has("debug") || params.has("positions");
  // test hook (local server only): hold the page's load event so a headless screenshot waits for the map
  if (params.has("holdms") && location.protocol.startsWith("http")) document.write(`<img src="/__sleep?ms=${+params.get("holdms")}" alt="" style="display:none">`);
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const BAT_CUT = [1415, 191, 86, 60]; // one bat out of bats.webp (same sprite main.js uses)

  // ---------- small helpers ----------
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const T = (o) => (o && (o[LANG] || o.en)) || "";
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
    return el;
  }
  const tag = (label, kind = "ph", title) => h("span", { class: `flag flag-${kind}`, title }, label);
  const todo = (what = "copy to come") => h("span", { class: "todo" }, what);
  const textOr = (o, what) => (T(o) ? T(o) : todo(what));
  // append, skipping null/false (Element.append would print "null")
  const app = (el, ...kids) => el.append(...kids.flat().filter((x) => x != null && x !== false));

  async function loadJourney() {
    if (location.protocol === "file:" && window.JOURNEY) return window.JOURNEY; // opened from disk
    try {
      const r = await fetch(ROOT + "data/journey.json", { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } catch (e) {
      if (window.JOURNEY) return window.JOURNEY; // opened from disk: use data/journey.js
      throw e;
    }
  }

  // ---------- real geography (lon/lat, Web Mercator) ----------
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  function km(a, b) { // haversine, [lon, lat]
    const dLa = rad(b[1] - a[1]), dLo = rad(b[0] - a[0]);
    const s = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLo / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(s));
  }
  const mx = (lon) => (lon + 180) / 360;
  const my = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + rad(lat) / 2)) / Math.PI) / 2;
  const unx = (x) => x * 360 - 180;
  const uny = (y) => deg(Math.atan(Math.sinh(Math.PI * (1 - 2 * y))));
  function ring(lon, lat, rKm, steps = 96) {
    const out = [];
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * 2 * Math.PI;
      out.push([lon + (rKm * Math.sin(a)) / (111.32 * Math.cos(rad(lat))), lat + (rKm * Math.cos(a)) / 110.57]);
    }
    return out;
  }
  function pip(lon, lat, geom) { // point in (multi)polygon, outer rings
    const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
    for (const poly of polys) {
      const r = poly[0];
      let c = false;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i], [xj, yj] = r[j];
        if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c;
      }
      if (c) return true;
    }
    return false;
  }

  // Route: centripetal Catmull-Rom through the stops in Mercator space (no overshoot loops),
  // sampled densely once into a lookup table: distance (km) -> position and heading.
  function buildRoute(lls) {
    const P = lls.map(([lon, lat]) => [mx(lon), my(lat)]);
    const pts = [], legStart = [0];
    const tj = (a, b) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.5) || 1e-9;
    for (let i = 0; i < P.length - 1; i++) {
      const p1 = P[i], p2 = P[i + 1];
      const p0 = i > 0 ? P[i - 1] : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
      const p3 = i < P.length - 2 ? P[i + 2] : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
      const t0 = 0, t1 = t0 + tj(p0, p1), t2 = t1 + tj(p1, p2), t3 = t2 + tj(p2, p3);
      const N = 160;
      for (let j = i === 0 ? 0 : 1; j <= N; j++) {
        const t = t1 + ((t2 - t1) * j) / N;
        const L = (a, b, ta, tb) => [((tb - t) / (tb - ta)) * a[0] + ((t - ta) / (tb - ta)) * b[0], ((tb - t) / (tb - ta)) * a[1] + ((t - ta) / (tb - ta)) * b[1]];
        const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
        const B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
        pts.push(L(B1, B2, t1, t2));
      }
      legStart.push(pts.length - 1);
    }
    const ll = pts.map(([x, y]) => [unx(x), uny(y)]);
    const cum = [0];
    for (let i = 1; i < ll.length; i++) cum.push(cum[i - 1] + km(ll[i - 1], ll[i]));
    return { pts, ll, cum, total: cum[cum.length - 1], legKm: legStart.map((i) => cum[i]) };
  }
  function routeAt(R, d) { // -> {m:[x,y] mercator, ll:[lon,lat]}
    d = clamp(d, 0, R.total);
    let lo = 0, hi = R.cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (R.cum[mid] < d) lo = mid; else hi = mid; }
    const t = (d - R.cum[lo]) / Math.max(1e-9, R.cum[hi] - R.cum[lo]);
    const m = [lerp(R.pts[lo][0], R.pts[hi][0], t), lerp(R.pts[lo][1], R.pts[hi][1], t)];
    return { m, ll: [unx(m[0]), uny(m[1])] };
  }
  function bearingAt(R, d) { // degrees clockwise from north
    const a = routeAt(R, d - 25).m, b = routeAt(R, d + 25).m;
    return deg(Math.atan2(b[0] - a[0], -(b[1] - a[1])));
  }
  const angDiff = (a, b) => ((((b - a) % 360) + 540) % 360) - 180;

  // ===================================================================
  async function create(opts) {
    const data = await loadJourney();
    const GEO = window.GEO;
    const stops = [...data.stops].sort((a, b) => a.order - b.order);
    const n = stops.length;
    const LL = (s) => [s.geo.lon, s.geo.lat];
    const label = (s) => T(s.mapLabel) || T(s.name) || "name to come";

    const outRoute = buildRoute(stops.map(LL));
    const skip = new Set(data.return.skipStopIds || []);
    const backStops = [...stops].reverse().filter((s) => !skip.has(s.id));
    const backRoute = buildRoute(backStops.map(LL));

    const scenes = [
      { kind: "overview", label: "Start" },
      ...stops.map((s, i) => ({ kind: "stop", stop: s, index: i, label: String(i + 1) })),
      { kind: "return", label: "Return" },
      { kind: "home", label: "Home" },
      { kind: "final", label: "Network" },
    ];
    const LAST = scenes.length - 1;
    const sceneAt = (p, tol = 0.06) => { const k = Math.round(p); return Math.abs(p - k) <= tol ? k : null; };
    const sceneName = (k) => {
      const sc = scenes[k];
      if (!sc) return "";
      if (sc.kind === "stop") return `Stop ${sc.index + 1}: ${label(sc.stop)}`;
      return { overview: "The whole corridor", return: "The return", home: "Home", final: "The network" }[sc.kind];
    };

    // ---------- the map (MapLibre, offline: every source is inline GeoJSON, no tiles, no glyphs) ----------
    const mapEl = opts.map;
    mapEl.classList.add("jmap");
    const glEl = h("div", { class: "jgl" });
    mapEl.append(glEl);
    const INK = "rgba(255,255,255,";
    const haloFeatures = [];
    stops.forEach((s, i) => {
      const r = s.geo.haloKm;
      [[1, 0.05], [0.88, 0.05], [0.76, 0.055], [0.64, 0.06], [0.52, 0.065], [0.4, 0.07], [0.28, 0.075], [0.16, 0.08]].forEach(([f, a]) =>
        haloFeatures.push({ type: "Feature", properties: { idx: i, a }, geometry: { type: "Polygon", coordinates: [ring(s.geo.lon, s.geo.lat, r * f)] } }));
    });
    const extras = stops.flatMap((s, i) => (s.geo.extraAreas || []).map((x) => ({ ...x, idx: i })));
    const extraFeatures = extras.map((x) => ({ type: "Feature", properties: { idx: x.idx }, geometry: { type: "Polygon", coordinates: [ring(x.lon, x.lat, x.haloKm)] } }));
    const lineFC = (R) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: R.ll } });
    const grat = { type: "FeatureCollection", features: [] };
    for (let lat = 12; lat <= 38; lat++) grat.features.push({ type: "Feature", properties: { k: lat % 5 === 0 }, geometry: { type: "LineString", coordinates: Array.from({ length: 33 }, (_, i) => [-120 + i, lat]) } });
    for (let lon = -120; lon <= -88; lon++) grat.features.push({ type: "Feature", properties: { k: lon % 5 === 0 }, geometry: { type: "LineString", coordinates: Array.from({ length: 27 }, (_, i) => [lon, 12 + i]) } });

    const style = {
      version: 8,
      sources: {
        a1: { type: "geojson", data: GEO.admin1 },
        a0: { type: "geojson", data: GEO.admin0 },
        coast: { type: "geojson", data: GEO.coast },
        rivers: { type: "geojson", data: GEO.rivers },
        grat: { type: "geojson", data: grat },
        halos: { type: "geojson", data: { type: "FeatureCollection", features: haloFeatures } },
        extra: { type: "geojson", data: { type: "FeatureCollection", features: extraFeatures } },
        rout: { type: "geojson", data: lineFC(outRoute), lineMetrics: true },
        rback: { type: "geojson", data: lineFC(backRoute), lineMetrics: true },
        ranges: { type: "geojson", data: (window.CUES && window.CUES.ranges) || { type: "FeatureCollection", features: [] } },
        ...(window.RELIEF ? { relief: { type: "image", url: window.RELIEF.url, coordinates: window.RELIEF.coordinates } } : {}),
      },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": "#1a1173" } },
        { id: "land", type: "fill", source: "a0", paint: { "fill-color": "rgba(0,0,0,0)" } },
        // V5: real terrain. Natural Earth shaded relief (lit slopes white, shaded slopes black, flat = transparent)
        ...(window.RELIEF ? [{ id: "relief", type: "raster", source: "relief", paint: { "raster-opacity": 0.5, "raster-fade-duration": 0, "raster-resampling": "linear" } }] : []),
        // mountain ranges as hachures, positioned from the Natural Earth range polygons (not drawn by hand)
        { id: "ranges", type: "fill", source: "ranges", paint: { "fill-pattern": "hachure", "fill-opacity": 0.4 } },
        { id: "grat", type: "line", source: "grat", layout: { visibility: DEBUG ? "visible" : "none" }, paint: { "line-color": ["case", ["get", "k"], "rgba(255,210,90,.55)", "rgba(255,210,90,.22)"], "line-width": 0.8 } },
        { id: "rivers", type: "line", source: "rivers", paint: { "line-color": "rgba(160,185,255,.5)", "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.6, 8, 1.4] } },
        { id: "a1", type: "line", source: "a1", paint: { "line-color": INK + ".32)", "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.5, 8, 1.1], "line-dasharray": [3, 2] } },
        { id: "a0", type: "line", source: "a0", paint: { "line-color": INK + ".55)", "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.9, 8, 1.6] } },
        { id: "coast", type: "line", source: "coast", paint: { "line-color": INK + ".85)", "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1, 8, 2] } },
        { id: "halos", type: "fill", source: "halos", paint: { "fill-color": "#ffffff", "fill-opacity": ["get", "a"], "fill-antialias": false } },
        { id: "halo-hatch", type: "fill", source: "halos", filter: ["==", ["get", "a"], 0.05], paint: { "fill-pattern": "hatch", "fill-opacity": 0 } },
        { id: "extra-fill", type: "fill", source: "extra", paint: { "fill-color": "#ffffff", "fill-opacity": 0.05 } },
        { id: "extra-line", type: "line", source: "extra", paint: { "line-color": INK + ".75)", "line-width": 1.4, "line-dasharray": [3, 3] } },
        { id: "rout-base", type: "line", source: "rout", layout: { "line-cap": "round" }, paint: { "line-color": INK + ".7)", "line-width": 1.8, "line-dasharray": [2, 2.5] } },
        { id: "rout-casing", type: "line", source: "rout", layout: { "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 7, "line-blur": 3, "line-opacity": 0 } },
        { id: "rback", type: "line", source: "rback", layout: { "line-cap": "round" }, paint: { "line-width": 2.6, "line-offset": -5, "line-gradient": ["step", ["line-progress"], "rgba(255,179,183,0)", 0.5, "rgba(255,179,183,0)"] } },
        { id: "rout", type: "line", source: "rout", layout: { "line-cap": "round" }, paint: { "line-width": 3.2, "line-gradient": ["step", ["line-progress"], "rgba(232,50,59,0)", 0.5, "rgba(232,50,59,0)"] } },
      ],
    };
    const map = new maplibregl.Map({
      container: glEl, style, interactive: false, attributionControl: false, fadeDuration: 0,
      center: [-104.5, 25.5], zoom: 4, maxPitch: 75, pixelRatio: Math.min(devicePixelRatio || 1, 2),
      renderWorldCopies: false,
    });
    { // diagonal hatching (Atlas look): where halos overlap, the hatching doubles up
      const c = document.createElement("canvas"); c.width = c.height = 12;
      const g = c.getContext("2d"); g.strokeStyle = "rgba(214,235,255,.9)"; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(-3, 15); g.lineTo(15, -3); g.moveTo(-3, 3); g.lineTo(3, -3); g.moveTo(9, 15); g.lineTo(15, 9); g.stroke();
      map.on("styleimagemissing", () => {});
      map.addImage("hatch", g.getImageData(0, 0, 12, 12));
      // hachure: small ridge marks (^) for mountain ranges
      const c2 = document.createElement("canvas"); c2.width = 22; c2.height = 16;
      const g2 = c2.getContext("2d"); g2.strokeStyle = "rgba(255,255,255,.95)"; g2.lineWidth = 1.1; g2.lineJoin = "round";
      g2.beginPath(); g2.moveTo(2, 7); g2.lineTo(5.5, 3); g2.lineTo(9, 7); g2.moveTo(13, 15); g2.lineTo(16.5, 11); g2.lineTo(20, 15); g2.stroke();
      map.addImage("hachure", g2.getImageData(0, 0, 22, 16));
    }
    await new Promise((res) => (map.loaded() ? res() : map.once("load", res)));

    // ---------- screen overlays: labels, bat, pup, POV furniture ----------
    const sky = h("div", { class: "pov-sky", "aria-hidden": "true" });
    const povScenes = h("div", { class: "pov-scenes", "aria-hidden": "true" });
    const povCache = {};
    let sceneMode = params.get("scene") === "illustrated" ? "illustrated" : "photo";
    const photosOf = (s) => ((s.pov && s.pov.images) || []).filter((x) => x.src);
    // Commissioned illustrations drop in here with no code change: illustrations/<stop-id>.svg|png|webp
    const slot = {};
    stops.forEach((s) => {
      const tryExt = (k) => {
        const ext = ["svg", "png", "webp"][k];
        if (!ext) { slot[s.id] = null; return; }
        const im = new Image();
        im.onload = () => { slot[s.id] = ROOT + `illustrations/${s.id}.${ext}`; Object.keys(povCache).forEach((key) => { if (key.startsWith(stops.indexOf(s) + ":illustrated")) { povCache[key].remove(); delete povCache[key]; } }); };
        im.onerror = () => tryExt(k + 1);
        im.src = ROOT + `illustrations/${s.id}.${ext}`;
      };
      tryExt(0);
    });
    const sceneInfo = (i, mode) => { // what is on screen for stop i: used for the credit line and the Review drawer
      const s = stops[i], ph = photosOf(s);
      if (mode === "photo" && ph.length) return { kind: "photo", photos: ph };
      if (slot[s.id]) return { kind: "commissioned", src: slot[s.id] };
      return { kind: "drawn", noPhoto: mode === "photo" && !(s.photos || []).some((x) => !x.isPlaceholder) };
    };
    const povScene = (i) => {
      if (i == null) return null;
      const key = `${i}:${sceneMode}`;
      if (!povCache[key]) {
        const s = stops[i], info = sceneInfo(i, sceneMode);
        let el;
        if (info.kind === "photo") {
          el = h("div", { class: "pov-scene photo" }, h("div", { class: "pov-layer", "data-depth": "0.3" },
            info.photos.map((im, j) => h("img", { src: ROOT + im.src, alt: "", decoding: "async", class: j ? "seq" : "seq on", "data-j": j }))));
          el.seq = [...el.querySelectorAll("img.seq")];
        } else if (info.kind === "commissioned") {
          el = h("div", { class: "pov-scene photo" }, h("div", { class: "pov-layer", "data-depth": "0.3" }, h("img", { src: info.src, alt: "", decoding: "async" })));
        } else el = window.POVScenes && window.POVScenes.build(s.pov && s.pov.scene, i + 1);
        if (!el) el = h("div", { class: "pov-scene" });
        el.layers = [...el.querySelectorAll(".pov-layer")].map((l) => ({ el: l, depth: +l.dataset.depth }));
        povScenes.append(el);
        povCache[key] = el;
      }
      return povCache[key];
    };
    // Photo / Illustrated switch (bottom right, near the info panel) + one small credit line for the scene
    const sceneBar = h("div", { class: "jscene", role: "group", "aria-label": "Landscape: photo or illustrated" });
    const sPhoto = h("button", { type: "button", "data-m": "photo" }, "Photo"), sIll = h("button", { type: "button", "data-m": "illustrated" }, "Illustrated");
    const sceneCredit = h("p", { class: "jscene-cr" });
    sceneBar.append(sPhoto, sIll);
    const sceneSync = () => [sPhoto, sIll].forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === sceneMode)));
    [sPhoto, sIll].forEach((b) => b.addEventListener("click", () => { sceneMode = b.dataset.m; sceneSync(); creditKey = ""; }));
    sceneSync();
    let creditKey = "";
    const WING = `<svg viewBox="0 0 600 420"><path class="mem" d="M0 420 L0 0 Q60 90 150 110 Q190 190 280 200 Q320 280 410 290 Q450 370 600 420 Z"/>
      <path class="bone" d="M0 420 L150 110 M0 420 L280 200 M0 420 L410 290"/></svg>`;
    const wingL = h("div", { class: "pov-wing l", "aria-hidden": "true" }), wingR = h("div", { class: "pov-wing r", "aria-hidden": "true" });
    wingL.innerHTML = wingR.innerHTML = WING;

    // mini-map: a static SVG of the corridor in the same projection
    const MB = { x0: mx(-115), x1: mx(-94), y0: my(35.5), y1: my(16) };
    const MS = 200 / (MB.x1 - MB.x0);
    const mp = ([lon, lat]) => [((mx(lon) - MB.x0) * MS).toFixed(1), ((my(lat) - MB.y0) * MS).toFixed(1)];
    const pathOf = (coords, step = 1) => coords.filter((_, i) => i % step === 0 || i === coords.length - 1).map((c, i) => (i ? "L" : "M") + mp(c).join(" ")).join("");
    const miniH = ((MB.y1 - MB.y0) * MS).toFixed(0);
    const countries = GEO.admin0.features.filter((f) => ["MEX", "USA"].includes(f.properties.a3))
      .flatMap((f) => f.geometry.coordinates.map((poly) => pathOf(poly[0], 6) + "Z")).join("");
    const mini = h("div", { class: "pov-mini", "aria-hidden": "true" });
    mini.innerHTML = `<svg viewBox="0 0 200 ${miniH}"><rect width="200" height="${miniH}" class="sea"/><path class="land" d="${countries}"/>
      <path class="mr" d="${pathOf(outRoute.ll, 4)}"/>${stops.map((s) => { const [x, y] = mp(LL(s)); return `<circle cx="${x}" cy="${y}" r="3.2" class="ms"/>`; }).join("")}
      <path class="mrb" d="${pathOf(backRoute.ll, 4)}"/>
      <circle class="mp" r="2.6" cx="-9" cy="-9"/><circle class="mb" r="4" cx="-9" cy="-9"/></svg><span>Her journey</span>`;
    const miniBat = mini.querySelector(".mb"), miniPup = mini.querySelector(".mp");

    const labelsEl = h("div", { class: "jlabels", "aria-hidden": "true" });
    const STATE_LABELS = ["Morelos", "Hidalgo", "San Luis Potosí", "Nuevo León", "Coahuila", "Chihuahua", "Zacatecas", "Texas", "New Mexico", "Arizona", "Sonora"];
    const stateLabels = GEO.admin1.features.filter((f) => STATE_LABELS.includes(f.properties.name)).map((f) => {
      const el = h("div", { class: "jstate" }, f.properties.name);
      labelsEl.append(el);
      return { el, ll: [f.properties.lon, f.properties.lat] };
    });
    const fmt = (v, pos, neg) => `${Math.abs(v).toFixed(2)}° ${v >= 0 ? pos : neg}`;
    const stopLabels = stops.map((s, i) => {
      const el = h("div", { class: "jlabel" },
        h("span", { class: "num" }),
        h("span", { class: "nm" }, label(s), s.geo.status === "TO CONFIRM" ? h("em", { class: "tbc" }, " · position TO CONFIRM") : null),
        DEBUG ? h("span", { class: "xy" }, `${fmt(s.geo.lat, "N", "S")}, ${fmt(s.geo.lon, "E", "W")} · halo ${s.geo.haloKm} km`) : null);
      labelsEl.append(el);
      return el;
    });
    const extraLabels = extras.map((x) => { const el = h("div", { class: "jstate extra" }, x.label); labelsEl.append(el); return { el, ll: [x.lon, x.lat - (x.haloKm / 110.57) * 0.55] }; });
    // ---- environment cues from Natural Earth (data/geo/cues.js): which ones appear is decided here, from the route ----
    const distToRoute = (ll) => { let d = Infinity; for (let i = 0; i < outRoute.ll.length; i += 2) d = Math.min(d, km(ll, outRoute.ll[i])); return d; };
    const distToStop = (ll) => Math.min(...stops.map((s) => km(ll, LL(s))));
    const FRAME = { w: -112, e: -97, s: 18, n: 34 }; // the corridor frame (same box as the opening view)
    const inFrame = (c) => c.lon >= FRAME.w && c.lon <= FRAME.e && c.lat >= FRAME.s && c.lat <= FRAME.n;
    const cueAll = ((window.CUES && window.CUES.labels) || []).filter((c) => !/diablo/i.test(c.name)).map((c) => ({ ...c, dRoute: distToRoute([c.lon, c.lat]), dStop: distToStop([c.lon, c.lat]) }));
    // cities within 150 km of her route; a city within 30 km of a bigger one is dropped (it would always collide); at most 8
    const cueCities = cueAll.filter((c) => c.kind === "city" && c.dRoute <= 150).sort((a, b) => a.rank - b.rank || a.dRoute - b.dRoute)
      .reduce((acc, c) => (acc.some((d) => km([c.lon, c.lat], [d.lon, d.lat]) < 30) ? acc : [...acc, c]), []).slice(0, 8);
    const cuePeaks = cueAll.filter((c) => c.kind === "peak" && c.dStop <= 60);
    const cueAreas = cueAll.filter((c) => (c.kind === "range" || c.kind === "region" || c.kind === "water") && inFrame(c) && (c.kind !== "region" || c.dRoute <= 150));
    const PRI = { water: 1, range: 2, city: 3, region: 4, peak: 5 };
    const cues = [...cueAreas, ...cueCities, ...cuePeaks].map((c) => {
      // fewer labels in the wide opening view, more when zoomed in
      c.minZoom = c.kind === "range" ? 0 : c.kind === "water" ? (c.name === "Rio Grande" ? 5.6 : 0) : c.kind === "city" ? (c.rank <= 4 ? 0 : 6) : c.kind === "region" ? 5.2 : 6.4;
      c.pri = PRI[c.kind] * 10 + c.rank;
      c.el = h("div", { class: `jcue ${c.kind}` }, c.kind === "city" || c.kind === "peak" ? h("i", {}) : null, h("span", {}, c.name));
      labelsEl.append(c.el);
      return c;
    }).sort((a, b) => a.pri - b.pri);
    window.__cues = cues.map(({ name, kind, lat, lon, source, dRoute, dStop, minZoom }) => ({ name, kind, lat, lon, source, kmFromRoute: Math.round(dRoute), kmFromNearestStop: Math.round(dStop), minZoom }));
    const gratLabels = [];
    if (DEBUG) {
      for (let lat = 15; lat <= 35; lat++) { const el = h("div", { class: "jgrat lat" }, `${lat}° N`); labelsEl.append(el); gratLabels.push({ el, lat }); }
      for (let lon = -116; lon <= -92; lon += 2) { const el = h("div", { class: "jgrat lon" }, `${-lon}° W`); labelsEl.append(el); gratLabels.push({ el, lon }); }
    }
    const bat = h("div", { class: "jbat", "aria-hidden": "true" });
    const pup = h("div", { class: "jbat pup", "aria-hidden": "true" });
    const Lr = window.LAYERS && window.LAYERS.layers, L = Lr || {};
    [bat, pup].forEach((b) => {
      if (!Lr) return;
      const l = Lr.bats, [x, y, w, hh] = BAT_CUT;
      b.style.backgroundImage = `url("${ROOT + l.src}")`;
      b.style.backgroundSize = `${(l.w / w) * 100}% ${(l.h / hh) * 100}%`;
      b.style.backgroundPosition = `${((x - l.x) / (l.w - w)) * 100}% ${((y - l.y) / (l.h - hh)) * 100}%`;
    });
    const draftList = [
      "Pup appears at stop 6 for the story. Confirm with BCI biologists.",
      "A calendar-aligned track needs one date per stop from BCI. The doc gives overlapping windows.",
      "FONT PLACEHOLDER: batcon.org uses Foundry Gridnik and ITC Avant Garde Gothic (licensed). Free stand-ins until BCI sends or permits the files.",
      "Aguacatitla: which of 3 places in Hidalgo; how a non-migratory colony fits the story.",
      "Sierra La Mojonera: no official CONANP outline found; halo is approximate.",
      "Stops 4 and 6 and the northern Chihuahua area: region centres placed by the designer.",
      "Photos: public-use rights; \u201cRuben Galicia / Garcia\u201d credit spelling; empty SDG file needs re-uploading.",
      "Stops 2, 4, 5, 6: no BCI photos yet (scenes are illustrated examples, not BCI).",
      "Partner logos: placeholders until the \u2018Partner list and logos\u2019 folder arrives.",
      "Return months: only Sierra La Mojonera has one in the doc (\u201cSeptember on their way back\u201d).",
    ];
    const draft = h("div", { class: "jdraft", title: "This is a draft: text, photos, fonts, partner logos and some positions are still to confirm." }, "Draft");
    mapEl.append(draft);
    mapEl.append(sky, labelsEl, povScenes, wingL, wingR, bat, pup, mini, sceneBar, sceneCredit);

    // ---------- look: Ink or Atlas (two visual identities, same data and camera) ----------
    const THEMES = window.JOURNEY_THEMES;
    let look = params.get("look") === "ink" ? "ink" : "atlas", TH = THEMES[look];
    const lookListeners = [];
    function setLook(l) {
      look = l === "ink" ? "ink" : "atlas"; TH = THEMES[look];
      document.body.classList.toggle("look-atlas", look === "atlas");
      document.body.classList.toggle("look-ink", look === "ink");
      const P2 = (id, k, v) => map.setPaintProperty(id, k, v);
      P2("bg", "background-color", TH.bg); P2("land", "fill-color", TH.land);
      P2("a1", "line-color", TH.admin1); P2("a1", "line-dasharray", TH.admin1Dash); P2("a0", "line-color", TH.admin0);
      P2("coast", "line-color", TH.coast); P2("rivers", "line-color", TH.rivers);
      P2("halo-hatch", "fill-opacity", TH.haloHatch); P2("extra-line", "line-color", TH.extra);
      P2("rout-base", "line-color", TH.routeBase); P2("rout-base", "line-dasharray", TH.routeBaseDash);
      P2("rout-casing", "line-opacity", TH.routeCasing); P2("rout", "line-width", TH.routeWidth);
      if (window.RELIEF) { P2("relief", "raster-opacity", TH.relief); P2("relief", "raster-brightness-max", TH.reliefMax); }
      P2("ranges", "fill-opacity", TH.ranges);
      cueSized = false;
      outF = -1; backF = -1; activeHalo = -2;
      const u = new URL(location.href);
      if (look === "ink") u.searchParams.set("look", "ink"); else u.searchParams.delete("look");
      history.replaceState(null, "", u);
      lookListeners.forEach((f) => f(look));
    }

    // ---------- view: top-down or bat POV (two camera settings on the same map) ----------
    // V5: Bat POV only. One top-down moment: the opening corridor view (and the end). Between stops the camera
    // lifts toward top-down and zooms out so the viewer sees where she is, then dips back into her view on arrival.
    const view = "pov";
    mapEl.classList.add("pov"); document.body.classList.add("view-pov");
    const setView = () => {};
    function vmAt(p) {
      p = clamp(p, 0, LAST);
      if (p < 1) return smooth(p);
      if (p > LAST - 1) return 1 - smooth(p - (LAST - 1));
      if (p > 1 && p < n) return 1 - 0.55 * Math.sin(Math.PI * (p - Math.floor(p)));
      if (p > n + 1 && p < n + 2) return 1 - 0.6 * Math.sin(Math.PI * (p - n - 1));
      return 1;
    }

    // ---------- where she is, for a journey value p ----------
    function batAt(p) {
      p = clamp(p, 0, LAST);
      if (p <= 1) return { R: outRoute, d: 0, leg: "out", outKm: 0, backKm: 0, k: 1 };
      if (p <= n) {
        const k = Math.floor(p), u = p - k;
        const i = Math.min(k - 1, n - 2);
        const d = p >= n ? outRoute.total : lerp(outRoute.legKm[i], outRoute.legKm[i + 1], smooth(u));
        return { R: outRoute, d, leg: "out", outKm: d, backKm: 0, travelling: u > 0 && p < n, u, from: i, to: i + 1, pup: p > n - 0.12 ? clamp((p - (n - 0.12)) / 0.12) : 0 };
      }
      if (p <= n + 1) return { R: backRoute, d: 0, leg: "turn", outKm: outRoute.total, backKm: 0, pup: 1 };
      if (p <= n + 2) {
        const u = p - n - 1, d = backRoute.total * smooth(u);
        return { R: backRoute, d, leg: "back", outKm: outRoute.total, backKm: d, pup: 1, travelling: u > 0 && u < 1, u };
      }
      return { R: backRoute, d: backRoute.total, leg: "home", outKm: outRoute.total, backKm: backRoute.total, pup: 1 };
    }
    // zoom that shows a stop's halo at a readable size inside the focus area
    function stopZoom(s, F, pov) {
      const pxPerKm = (Math.min(F.w, F.h) * (pov ? 0.6 : 0.5)) / (2 * s.geo.haloKm);
      const z = Math.log2((pxPerKm * 40075 * Math.cos(rad(s.geo.lat))) / 512);
      return pov ? clamp(z, 6.6, 8.8) : clamp(z, 5.4, 8.6);
    }
    const stopIdxAtBack = (dist) => { // nearest return-route stop index into `stops`
      let best = 0, bd = Infinity;
      backStops.forEach((s, j) => { const dd = Math.abs(backRoute.legKm[j] - dist); if (dd < bd) { bd = dd; best = stops.indexOf(s); } });
      return best;
    };
    let fitKey = "", fit = null;
    function overviewCam(F) { // the corridor only: 18–34° N, 112–97° W, fitted to the focus area
      const x0 = mx(-112), x1 = mx(-97), y0 = my(34), y1 = my(18);
      const zoom = Math.log2(Math.min((F.w - 40) / (x1 - x0), (F.h - 40) / (y1 - y0)) / 512);
      return { zoom, m: [(x0 + x1) / 2, (y0 + y1) / 2] };
    }
    function camAt(p, F, pov) { // -> {m:[x,y], zoom}
      const b = batAt(p);
      const pos = routeAt(b.R, b.d).m;
      const sZ = (i) => stopZoom(stops[i], F, pov);
      let zoom;
      if (b.leg === "out" && b.travelling) {
        zoom = lerp(sZ(b.from), sZ(b.to), smooth(b.u)) - (pov ? 1.9 : 1.6) * Math.sin(Math.PI * b.u);
      } else if (b.leg === "back" && b.travelling) {
        zoom = lerp(sZ(n - 1), sZ(0), smooth(b.u)) - (pov ? 1.4 : 2.0) * Math.sin(Math.PI * b.u);
      } else if (b.leg === "out") zoom = sZ(Math.max(0, Math.round(clamp(p, 1, n)) - 1));
      else if (b.leg === "turn") zoom = sZ(n - 1);
      else zoom = sZ(0);
      // overview at both ends of the journey
      let t = 1;
      if (p < 1) t = smooth(p);
      else if (p > LAST - 1) t = 1 - smooth(p - (LAST - 1));
      if (t < 1) {
        const o = overviewCam(F);
        const oz = pov ? o.zoom + 1.2 : o.zoom;
        return { m: [lerp(o.m[0], pos[0], t), lerp(o.m[1], pos[1], t)], zoom: lerp(oz, zoom, t), bat: pos, b };
      }
      return { m: pos, zoom, bat: pos, b };
    }

    // ---------- one rAF loop drives everything ----------
    const AT = clamp(+(params.get("at") || 0), 0, LAST); // ?at=4 opens at stop 4 (4.5 = halfway to stop 5)
    let Pt = AT, Pc = AT, Pv = 0, VM = 1, heading = 0, lastNow = performance.now();
    let snapH = true, lastBat = [0, 0], lastFace = 1, outF = -1, backF = -1, activeHalo = -2, lastCamKey = "", cueSized = false, arrivedAt = 0, arrivedK = -1;
    const ticks = [];
    const perf = { on: params.has("perf"), running: false, d: [], w: [] };
    function setP(p) { if (!perf.running) Pt = clamp(p, 0, LAST); }
    function spring(x, v, target, omega, dt) { // critically damped
      const f = 1 + 2 * dt * omega, oo = omega * omega, hoo = dt * oo, hhoo = dt * hoo;
      const det = 1 / (f + hhoo);
      return [(f * x + dt * v + hhoo * target) * det, (v + hoo * (target - x)) * det];
    }
    const proj = (ll) => map.project(ll);

    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - lastNow) / 1000); lastNow = now;
      if (perf.running) { perf.d.push(dt * 1000); Pt = clamp(((now - perf.t0) / 1000) * perf.rate, 0, LAST); if (Pt >= LAST) perfDone(); }
      ticks.forEach((f) => f(now));
      // smooth the journey value: the camera eases after any jump (scroll, drag, click)
      const sdt = Math.min(0.25, (now - (frame.last || now)) / 1000); frame.last = now; // implicit spring: stable even if frames are slow
      if (reduceMotion) { Pc = Pt; Pv = 0; } else [Pc, Pv] = spring(Pc, Pv, Pt, 5.5, sdt);
      if (Math.abs(Pc - Pt) < 1e-4 && Math.abs(Pv) < 1e-4) { Pc = Pt; Pv = 0; }
      VM = vmAt(Pc);
      const P = Pc, vm = clamp(VM);
      const F = opts.focus();
      const W = mapEl.clientWidth || innerWidth, H = mapEl.clientHeight || innerHeight;

      const top = camAt(P, F, false), low = vm > 0 ? camAt(P, F, true) : top;
      const b = top.b;
      // heading: low-pass filtered route bearing
      if (b.travelling || b.leg === "out" || b.leg === "back") {
        const hd = bearingAt(b.R, b.d + (b.leg === "out" && !b.travelling && P >= n ? -1 : 0));
        heading += reduceMotion || snapH ? angDiff(heading, hd) : angDiff(heading, hd) * Math.min(1, dt * 1.6);
      }
      snapH = false;
      const m = [lerp(top.m[0], low.m[0], vm), lerp(top.m[1], low.m[1], vm)];
      const zoom = lerp(top.zoom, low.zoom, vm);
      const pitch = 66 * vm, bearing = heading * vm;
      const padTop = F.y + F.h * 0.46 * vm;
      const padding = { left: F.x, right: Math.max(0, W - F.x - F.w), top: padTop, bottom: Math.max(0, H - F.y - F.h) };
      const center = [unx(m[0]), uny(m[1])];
      const camKey = `${center[0].toFixed(5)},${center[1].toFixed(5)},${zoom.toFixed(4)},${pitch.toFixed(2)},${bearing.toFixed(2)},${padding.left},${padding.right},${padTop.toFixed(1)},${padding.bottom}`;
      const moved = camKey !== lastCamKey;
      if (moved) { lastCamKey = camKey; map.jumpTo({ center, zoom, pitch, bearing, padding }); }

      // travelled route (only re-written when it changes visibly)
      const of = b.outKm / outRoute.total, bf = b.backKm / backRoute.total;
      if (Math.abs(of - outF) > 0.0015 || (of >= 1) !== (outF >= 1)) {
        outF = of;
        map.setPaintProperty("rout", "line-gradient", of >= 0.9999 ? ["step", ["line-progress"], TH.route, 0.99999, TH.route]
          : ["step", ["line-progress"], TH.route, Math.max(1e-5, of), "rgba(0,0,0,0)"]);
      }
      if (Math.abs(bf - backF) > 0.0015 || (bf >= 1) !== (backF >= 1)) {
        backF = bf;
        map.setPaintProperty("rback", "line-gradient", bf <= 0 ? ["step", ["line-progress"], "rgba(255,179,183,0)", 0.5, "rgba(255,179,183,0)"]
          : bf >= 0.9999 ? ["step", ["line-progress"], TH.routeBack, 0.99999, TH.routeBack] : ["step", ["line-progress"], TH.routeBack, Math.max(1e-5, bf), "rgba(0,0,0,0)"]);
      }
      const at = sceneAt(P);
      const act = at != null && at >= 1 && at <= n ? at - 1 : -1;
      if (act !== activeHalo) {
        activeHalo = act; lastCamKey = "";
        map.setPaintProperty("halos", "fill-color", ["case", ["==", ["get", "idx"], act], TH.haloActive, TH.halo]);
        map.setPaintProperty("halos", "fill-opacity", ["case", ["==", ["get", "idx"], act], ["*", ["get", "a"], 2.0], ["get", "a"]]);
      }

      // labels follow the map (transform only)
      const inF = (q, m2 = 0) => q.x > F.x - m2 && q.x < F.x + F.w + m2 && q.y > F.y + (vm > 0.5 ? F.h * 0.3 : -m2) && q.y < F.y + F.h + m2;
      if (moved) {
        stopLabels.forEach((el, i) => {
          const s = stops[i], q = proj([s.geo.lon, s.geo.lat - (s.geo.haloKm / 110.57) * 0.6 * (1 - vm)]);
          el.style.transform = `translate(${q.x}px, ${q.y}px) translate(-50%, 6px)`;
          el.style.opacity = inF(q, 40) ? "" : 0;
          el._q = q;
        });
        stateLabels.forEach(({ el, ll }) => { const q = proj(ll); el.style.transform = `translate(${q.x}px, ${q.y}px) translate(-50%, -50%)`; el.style.opacity = vm > 0.4 || !inF(q) ? 0 : ""; });
        extraLabels.forEach(({ el, ll }, j) => { const q = proj(ll); el.style.transform = `translate(${q.x}px, ${q.y}px) translate(-50%, -50%)`; el.style.opacity = inF(q, 20) && act === extras[j].idx ? "" : 0; });
        placeCues(zoom, F, vm);
        if (DEBUG) gratLabels.forEach(({ el, lat, lon }) => {
          if (lat != null) { const q = proj([unx(m[0]), lat]); el.style.transform = `translate(${F.x + 6}px, ${q.y}px) translate(0, -50%)`; el.style.opacity = q.y > F.y && q.y < F.y + F.h ? "" : 0; }
          else { const q = proj([lon, uny(m[1])]); el.style.transform = `translate(${q.x}px, ${F.y + 6}px) translate(-50%, 0)`; el.style.opacity = q.x > F.x + 40 && q.x < F.x + F.w ? "" : 0; }
        });
      }
      mapEl.classList.toggle("returning", P > n);
      draft.style.transform = `translate(${F.x + 12}px, ${F.y + 12}px)`;

      // POV furniture: sky, wings, mini-map
      sky.style.opacity = vm;
      Object.assign(sky.style, { left: "0px", top: `${F.y}px`, width: `${W}px`, height: `${F.h * 0.42}px` });
      const pov = vm > 0.5;
      const phone = document.body.classList.contains("phone");
      const miniW = Math.round(phone ? clamp(W * 0.12, 84, 118) : clamp(W * 0.14, 150, 280));
      mini.style.width = `${miniW}px`;
      const miniHpx = mini.offsetHeight || miniW * 1.1;
      mini.style.transform = `translate(${12}px, ${F.y + F.h - miniHpx - 12}px)`;
      mini.style.opacity = P > LAST - 0.5 ? 0 : 1;
      miniRect = { x: 12, y: F.y + F.h - miniHpx - 12, w: miniW, h: miniHpx };
      { const [bx, by] = mp([unx(top.bat[0]), uny(top.bat[1])]); miniBat.setAttribute("cx", bx); miniBat.setAttribute("cy", by);
        const pv = b.pup > 0; miniPup.style.opacity = pv ? clamp(b.pup) : 0;
        if (pv) { const q = b.leg === "back" ? routeAt(backRoute, Math.max(0, b.backKm - 45)).ll : [unx(top.bat[0]) - 0.45, uny(top.bat[1]) - 0.25]; const [px2, py2] = mp(q); miniPup.setAttribute("cx", px2); miniPup.setAttribute("cy", py2); } }
      if (vm > 0.01) {
        const ww = Math.min(F.w * 0.26, 340);
        const flying = b.travelling || P < 1;
        const wf = reduceMotion ? 0 : Math.sin((now / 1000) * (flying ? 4.2 : 1.4) * Math.PI);
        const dy = (flying ? 3 : 1.5) * wf;
        wingL.style.width = wingR.style.width = `${ww}px`;
        const wx0 = miniRect.x + miniRect.w + 16, wx1 = opts.povFullWidth ? W : F.x + F.w;
        wingL.style.transform = `translate(${wx0}px, ${F.y + F.h - ww * 0.7 + 4 + dy}px)`;
        wingR.style.transform = `translate(${wx1 - ww}px, ${F.y + F.h - ww * 0.7 + 4 + dy}px) scaleX(-1)`;
        wingL.style.opacity = wingR.style.opacity = vm;
      } else { wingL.style.opacity = wingR.style.opacity = 0; }

      // arrival: the stop's landscape panorama dissolves in (POV only)
      const kNear = Math.round(P), dist = Math.abs(P - kNear);
      const sIdx = kNear >= 1 && kNear <= n ? kNear - 1 : kNear === n + 1 ? n - 1 : kNear === n + 2 ? 0 : null;
      for (const [i, el] of Object.entries(povCache)) if ((+i !== sIdx || vm <= 0.01) && el.style.opacity !== "0") el.style.opacity = 0;
      let panoO = 0;
      if (sIdx != null && vm > 0.01) {
        const el = povScene(sIdx);
        const o = (reduceMotion ? (dist < 0.08 ? 1 : 0) : 1 - clamp((dist - 0.03) / 0.14)) * vm;
        el.style.opacity = o; panoO = o;
        if (opts.povFullWidth) Object.assign(povScenes.style, { left: "0px", top: `${F.y}px`, width: `${W}px`, height: `${F.h}px` });
        else Object.assign(povScenes.style, { left: `${F.x}px`, top: `${F.y}px`, width: `${F.w}px`, height: `${F.h}px` });
        if (dist < 0.05 && arrivedK !== kNear) { arrivedK = kNear; arrivedAt = now; }
        if (dist > 0.2) arrivedK = -1;
        if (el.seq && el.seq.length > 1) { // e.g. Mojonera: day, dusk, sunset ridge, night (one step every 4.5 s while she is there)
          const j = arrivedK === kNear && !reduceMotion ? Math.min(el.seq.length - 1, Math.floor((now - arrivedAt) / 4500)) : 0;
          if (el.seqJ !== j) { el.seqJ = j; el.seq.forEach((im, q) => im.classList.toggle("on", q <= j)); creditKey = ""; } // later photos fade in on top of earlier ones
        }
        if (o > 0) {
          const dir = P >= kNear ? -1 : 1;
          el.style.transform = reduceMotion ? "" : `translateY(${dist * 60}px) scale(${1 + dist * 0.6})`;
          el.layers.forEach(({ el: l, depth }) => {
            const drift = reduceMotion ? 0 : Math.sin(now / 9000 + depth * 3) * depth * 22;
            l.style.transform = `translate3d(${drift + dir * dist * depth * 900}px,0,0)`;
          });
        }
      }
      const under = panoO > 0.3;
      stopLabels.forEach((el, i) => { el.classList.toggle("on", act === i); el.classList.toggle("under", under); });
      extraLabels.forEach(({ el }) => el.classList.toggle("under", under));
      stateLabels.forEach(({ el }) => el.classList.toggle("under", under));
      labelsEl.classList.toggle("under", under);
      // switch + credit: bottom right, only while a landscape is on screen
      const showScene = sIdx != null && panoO > 0.05;
      sceneBar.style.opacity = sceneCredit.style.opacity = showScene ? 1 : 0;
      sceneBar.style.pointerEvents = showScene ? "" : "none";
      { const ph = document.body.classList.contains("phone"), bx = ph ? 10 : 14;
        sceneBar.style.transform = `translate(${W - bx - (sceneBar.offsetWidth || 170)}px, ${F.y + F.h - (ph ? 34 : 62)}px)`;
        sceneCredit.style.transform = `translate(${W - bx - (sceneCredit.offsetWidth || 200)}px, ${F.y + F.h - (ph ? 34 + 6 : 62 + 6) - (sceneCredit.offsetHeight || 18)}px)`; }
      if (showScene) {
        const el = povCache[`${sIdx}:${sceneMode}`], info = sceneInfo(sIdx, sceneMode), key = `${sIdx}:${sceneMode}:${el && el.seqJ}:${info.kind}`;
        if (key !== creditKey) {
          creditKey = key; sceneCredit.innerHTML = "";
          if (info.kind === "photo") { const im = info.photos[(el && el.seqJ) || 0]; app(sceneCredit, `Photo: ${im.credit || "credit needed"}`); }
          else if (info.kind === "commissioned") app(sceneCredit, "Illustration: commissioned by BCI");
          else app(sceneCredit, info.noPhoto ? "No BCI photo yet · Illustrated example landscape, not BCI · draft" : "Illustrated scene · draft");
        }
      }
      // bat + pup: screen space, natural size
      let size = clamp(Math.min(innerWidth, innerHeight * 1.5) * 0.045, 34, 72);
      const bq = proj([unx(top.bat[0]), uny(top.bat[1])]);
      let batScreen = [bq.x, bq.y];
      if (pov) { size *= 1.35; batScreen = [bq.x, bq.y - size * 0.6]; }
      const ahead = routeAt(b.R, b.d + 30).ll, behind = routeAt(b.R, b.d - 30).ll;
      const dx = proj(ahead).x - proj(behind).x;
      if (!pov && Math.abs(dx) > 0.5) lastFace = dx > 0 ? 1 : -1;
      const face = pov ? 1 : lastFace;
      const flying = b.travelling || (P > 0 && P < 1) || (P > LAST - 1 && P < LAST) || pov;
      const flap = reduceMotion ? 1 : flying ? 0.45 + 0.55 * Math.abs(Math.cos((now / 1000) * 7 * Math.PI)) : 0.9 + 0.1 * Math.sin(now / 500);
      const bob = reduceMotion ? 0 : Math.sin(now / 420) * size * 0.06;
      const place2 = (el, xy, sz, fc, fl, extra = 0) => {
        el.style.width = `${sz}px`;
        el.style.height = `${sz * (60 / 86)}px`;
        el.style.transform = `translate(${xy[0] - sz / 2}px, ${xy[1] - sz * 0.35 + bob + extra}px) scale(${fc}, ${fl})`;
      };
      const inFinal = P > LAST - 0.5;
      bat.style.opacity = inFinal ? 0 : "";
      place2(bat, batScreen, size, face, flap);
      lastBat = batScreen;
      const showPup = b.pup > 0 && !inFinal;
      pup.style.opacity = showPup ? clamp(b.pup) : 0;
      if (showPup) {
        let pxy;
        if (pov) pxy = [batScreen[0] - size * 0.85, batScreen[1] + size * 0.4];
        else if (b.leg === "back") { const q = proj(routeAt(backRoute, Math.max(0, b.backKm - 70)).ll); pxy = [q.x, q.y]; }
        else pxy = [batScreen[0] - size * 0.9 * lastFace, batScreen[1] + size * 0.4];
        const pf = reduceMotion ? 1 : 0.45 + 0.55 * Math.abs(Math.cos((now / 1000) * 7 * Math.PI + Math.PI / 2)); // out of phase with hers
        place2(pup, pxy, size * 0.55, face, pf, bob * -0.5);
      }
      if (opts.onFrame) opts.onFrame(P);
      if (perf.running) perf.w.push(performance.now() - now);
    }
    let miniRect = { x: 0, y: 0, w: 0, h: 0 };
    // cue labels: zoom-gated, then greedy collision by priority (stops first, then water, ranges, cities, regions, peaks)
    function placeCues(zoom, F, vm) {
      if (!cueSized && document.fonts && document.fonts.status === "loaded") { cues.forEach((c) => { c.w = c.el.offsetWidth; c.h = c.el.offsetHeight; }); cueSized = true; }
      const bs = 70, taken = [miniRect, { x: lastBat[0] - bs / 2, y: lastBat[1] - bs / 2, w: bs, h: bs }];
      stopLabels.forEach((el, i) => { if (el.style.opacity !== "0" && el._q) { const w = el.classList.contains("on") ? 260 : 30; taken.push({ x: el._q.x - w / 2, y: el._q.y + 2, w, h: 28 }); } });
      const PAD = 6, hit = (a) => taken.some((b) => a.x - PAD < b.x + b.w && b.x < a.x + a.w + PAD && a.y - PAD < b.y + b.h && b.y < a.y + a.h + PAD);
      for (const c of cues) {
        let show = zoom >= c.minZoom + (vm > 0.6 ? 0.6 : 0);
        let q;
        if (show) {
          q = proj([c.lon, c.lat]);
          show = q.x > F.x + 10 && q.x < F.x + F.w - 10 && q.y > F.y + (vm > 0.5 ? F.h * 0.32 : 10) && q.y < F.y + F.h - 10;
        }
        if (show) {
          const w = c.w || 80, hh = c.h || 14, dot = c.kind === "city" || c.kind === "peak";
          const box = { x: dot ? q.x - 4 : q.x - w / 2, y: q.y - hh / 2, w, h: hh };
          if (hit(box)) show = false; else { taken.push(box); c.el.style.transform = `translate(${box.x}px, ${box.y}px)`; }
        }
        c.el.style.opacity = show ? "" : 0;
      }
      // state names are the lowest priority: hidden where they would touch any of the above
      stateLabels.forEach((st) => {
        if (st.el.style.opacity === "0") return;
        if (!st.w && cueSized) { st.w = st.el.offsetWidth; st.h = st.el.offsetHeight; }
        const q = proj(st.ll), w = st.w || 90, hh = st.h || 14, box = { x: q.x - w / 2, y: q.y - hh / 2, w, h: hh };
        if (hit(box)) st.el.style.opacity = 0; else taken.push(box);
      });
    }
    requestAnimationFrame(frame);
    addEventListener("resize", () => { fitKey = ""; lastCamKey = ""; map.resize(); });

    // ---------- ?debug=1: graticule, lat/lon, polygon checks, route length ----------
    const checks = (() => {
      const byName = (nm) => GEO.admin1.features.find((f) => f.properties.name === nm);
      const rows = stops.map((s, i) => {
        const inside = (s.geo.expectIn || []).map((nm) => ({ nm, ok: !!byName(nm) && pip(s.geo.lon, s.geo.lat, byName(nm).geometry) }));
        const xs = (s.geo.extraAreas || []).map((x) => ({ nm: x.expectIn, ok: pip(x.lon, x.lat, byName(x.expectIn).geometry), extra: true }));
        return { i, s, inside: [...inside, ...xs], ok: inside.every((x) => x.ok) && xs.every((x) => x.ok) };
      });
      let maxLat = -90, dip = 0;
      outRoute.ll.forEach(([, lat]) => { maxLat = Math.max(maxLat, lat); dip = Math.max(dip, (maxLat - lat) * 110.57); });
      const stopsNorth = stops.every((s, i) => i === 0 || s.geo.lat > stops[i - 1].geo.lat);
      const mi = outRoute.total / 1.609344;
      const straight = km(LL(stops[0]), LL(stops[4] || stops[n - 1])) / 1.609344;
      const backIds = backStops.map((s) => stops.indexOf(s) + 1);
      return { rows, dip, stopsNorth, mi, km: outRoute.total, straight, backIds, backMi: backRoute.total / 1.609344 };
    })();
    if (DEBUG) {
      const c = checks;
      const panel = h("details", { class: "jdebug", open: true },
        h("summary", { class: "k" }, "?debug=1 · geography checks (click to fold)"),
        h("table", {}, h("tr", {}, ["#", "Stop", "Lat, lon", "Must fall inside", "Result"].map((t) => h("th", {}, t))),
          c.rows.map((r) => h("tr", {},
            h("td", {}, String(r.i + 1)), h("td", {}, label(r.s)),
            h("td", {}, `${r.s.geo.lat.toFixed(4)}, ${r.s.geo.lon.toFixed(4)}`),
            h("td", {}, r.inside.map((x) => `${x.nm}${x.extra ? " (dashed area)" : ""}`).join(" + "), r.s.geo.polygonNote ? h("div", { class: "nt" }, r.s.geo.polygonNote) : null),
            h("td", { class: r.ok ? "pass" : "fail" }, r.ok ? "PASS" : "FAIL", r.s.geo.status === "TO CONFIRM" ? h("div", { class: "nt" }, "position TO CONFIRM") : null)))),
        h("p", {}, `Route (outbound, along the drawn curve): ${Math.round(c.mi)} mi (${Math.round(c.km)} km). `,
          h("span", { class: c.mi >= 700 && c.mi <= 1000 ? "pass" : "warn" }, c.mi >= 700 && c.mi <= 1000 ? "inside 700–1,000 mi" : "outside the brief's 700–1,000 mi range: see note")),
        h("p", {}, `Straight line, stop 1 → stop 5: ${Math.round(c.straight)} mi.`),
        h("p", {}, "Runs north: ", h("span", { class: c.stopsNorth && c.dip < 15 ? "pass" : "fail" }, c.stopsNorth && c.dip < 15 ? "PASS" : "FAIL"), ` (each stop north of the last; largest southward wiggle on the curve ${c.dip.toFixed(1)} km)`),
        h("p", {}, "Return order: ", c.backIds.join(" → "), " ", h("span", { class: c.backIds.join() === "6,5,4,3,1" ? "pass" : "fail" }, c.backIds.join() === "6,5,4,3,1" ? "PASS (skips 2)" : "FAIL"), ` · ${Math.round(c.backMi)} mi`));
      document.body.append(panel);
    }
    window.__journeyChecks = checks;

    // ---------- ?perf=1: run the whole journey and record frame times ----------
    function perfStart() { perf.running = true; perf.d = []; perf.w = []; perf.t0 = performance.now(); perf.rate = +(params.get("rate") || 0.25); Pt = 0; Pc = 0; }
    function perfDone() {
      perf.running = false;
      const d = perf.d.slice(5).sort((a, b) => a - b);
      const q = (x) => d[Math.min(d.length - 1, Math.floor(x * d.length))];
      const r = { view, w: innerWidth, h: innerHeight, dpr: devicePixelRatio, frames: d.length, p50: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), p99: +q(0.99).toFixed(2), worst: +d[d.length - 1].toFixed(2), over20: d.filter((x) => x > 20).length, ua: navigator.userAgent };
      const w = perf.w.slice(5).sort((a, b) => a - b), qw = (x) => +w[Math.min(w.length - 1, Math.floor(x * w.length))].toFixed(2);
      Object.assign(r, { scriptP50: qw(0.5), scriptP95: qw(0.95), scriptWorst: qw(0.9999) });
      window.__perf = r;
      document.body.append(h("pre", { class: "jperf" }, JSON.stringify(r, null, 1)));
      if (location.protocol.startsWith("http")) fetch("/__perf", { method: "POST", body: JSON.stringify({ path: location.pathname + location.search, ...r }) }).catch(() => {});
    }
    if (perf.on) setTimeout(perfStart, 2500);

    // ===================================================================
    // Content renderers (shared by all mockups)
    // ===================================================================
    const timingLine = (s) => h("span", { class: "when" }, "Timeline (doc): ", h("q", {}, s.timeline.docText || "to confirm"), " ", tag(s.timeline.confirmed ? "confirmed" : "estimate", "ph", "Presence of the species at this site, from Janani's doc. Not confirmed by BCI."));

    function photoStrip(photos, name) {
      return h("div", { class: "photos" },
        photos.slice(0, 3).map((ph, i) =>
          h("figure", {},
            h("img", { src: ROOT + ph.src, alt: T(ph.alt) || `${ph.isPlaceholder ? "Placeholder photo" : "Photo"} ${i + 1} for ${name}`, loading: "lazy",
              tabindex: "0", role: "button", "data-credit": ph.credit || "", title: "Click to enlarge" }),
            h("figcaption", {},
              ph.isPlaceholder ? tag("placeholder") : null,
              ph.credit ? h("span", { class: "credit" }, `Photo: ${ph.credit}`) : tag("credit needed", "warn")))));
    }
    function catTags(stop) {
      const wrap = h("div", { class: "cats" }, h("p", { class: "label" }, "Who's working here ", tag("draft", "draft", "Categories from the doc's 'Actors' lines. Not confirmed by BCI.")));
      if (!stop.actorCategories.length) {
        wrap.append(todo(stop.actorsStatus ? "categories TO CONFIRM" : "categories not stated in the doc"));
        return wrap;
      }
      wrap.append(h("div", { class: "cat-row" }, stop.actorCategories.map((id) => {
        const c = data.categories[id];
        return h("button", { type: "button", class: "cat-tag", "aria-label": `${T(c.title)}: open details`, onclick: (e) => { e.stopPropagation(); openCategory(id); } }, h("span", {}, T(c.title)));
      })));
      if (stop.actorsDocText) wrap.append(h("p", { class: "doc-actors" }, "Doc: ", h("q", {}, stop.actorsDocText)));
      return wrap;
    }
    const photoBtn = (k) => h("button", { type: "button", class: "btn-line photo-btn", onclick: (e) => openDrawer(k, e.currentTarget) }, "See 3 photos · who's here");

    function stopCard(stop, i) {
      const opt = stop.storyOptional;
      return h("article", { class: "jcard" },
        h("p", { class: "kicker" }, T(stop.roleLine) || stop.role || ""),
        h("h2", {}, T(stop.name) || h("span", { class: "todo big" }, "name to come"), stop.nameDraft ? [" ", h("span", { class: "dflag", title: stop.nameStatus || "" }, "Draft")] : null),
        stop.nameStatus ? h("p", { class: "note small" }, stop.nameStatus) : null,
        h("p", { class: "meta" }, T(stop.region) ? h("span", {}, T(stop.region)) : null, timingLine(stop)),
        h("p", { class: "story" }, textOr(stop.story, "story: copy to come")),
        photoStrip(stop.photos, T(stop.name)),
        opt && T(opt) ? (opt.approved ? h("p", { class: "story opt" }, T(opt)) : h("p", { class: "note small" }, tag("1 optional line", "draft"), " marked 'Add?' in the doc, hidden until approved")) : null,
        h("div", { class: "more" },
          T(stop.pullQuote) ? h("blockquote", {}, `“${T(stop.pullQuote)}”`, h("cite", {}, stop.pullQuote.attribution || todo("attribution needed"))) : null,
          T(stop.support) ? h("p", { class: "support" }, T(stop.support)) : null,
          h("div", { class: "two" },
            T(stop.faces) ? h("section", {}, h("h3", {}, "What she faces"), h("p", {}, T(stop.faces))) : null,
            T(stop.peopleDo) ? h("section", {}, h("h3", {}, "Who is helping"), h("p", {}, T(stop.peopleDo)),
              T(stop.detail) ? h("p", { class: "detail" }, T(stop.detail)) : null) : null)),
        catTags(stop));
    }
    function overviewCard() {
      return h("article", { class: "jcard intro" },
        h("p", { class: "kicker" }, T(data.meta.species)),
        h("h2", {}, T(data.meta.title)),
        data.prologue.lines.slice(0, 1).map((l) => h("p", { class: "story" }, textOr(l))),
        photoStrip(data.prologue.photos, "the prologue"),
        data.prologue.lines.slice(1).map((l) => h("p", { class: "story" }, textOr(l))),
        h("p", { class: "disclaimer" }, T(data.meta.disclaimer)));
    }
    function returnCard() {
      const season = T(data.return.season);
      const skipped = (data.return.skipStopIds || []).map((id) => T(stops.find((s) => s.id === id)?.name)).join(", ");
      return h("article", { class: "jcard" },
        h("p", { class: "kicker" }, "The return"),
        h("h2", {}, "Following the agaves south"),
        data.return.lines.map((l) => {
          const parts = T(l).split("{season}");
          return h("p", { class: "story" }, parts[0], parts.length > 1 ? (season || todo("season to come (doc: 'At the end of ?')")) : null, parts[1] || "");
        }),
        h("p", { class: "note" }, `She traces the route back but skips ${skipped || "the 2nd stop"}.`),
        h("p", { class: "note small" }, "Return timing: only Sierra La Mojonera has a month in the doc (", h("q", {}, "September on their way back"), "). ", tag("TO CONFIRM", "warn"), " for every other stop."));
    }
    function homeCard() {
      return h("article", { class: "jcard" },
        h("p", { class: "kicker" }, "Home"),
        h("h2", {}, T(stops[0].name), stops[0].nameDraft ? [" ", h("span", { class: "dflag", title: stops[0].nameStatus || "" }, "Draft")] : null),
        h("p", { class: "story" }, textOr(data.return.closing)));
    }
    function cardFor(k) {
      const sc = scenes[k];
      if (!sc) return null;
      if (sc.kind === "overview") return overviewCard();
      if (sc.kind === "stop") return stopCard(sc.stop, sc.index);
      if (sc.kind === "return") return returnCard();
      if (sc.kind === "home") return homeCard();
      return null;
    }
    const litFor = (k) => (scenes[k] && scenes[k].kind === "stop" ? scenes[k].stop.actorCategories : []);
    const setLit = () => {}; // v3: illustrations live beside the partner banner, not on the map

    // ---------- photo + "who's here" drawer (one click from the banner) ----------
    const drawer = h("div", { class: "jdrawer frame", role: "dialog", "aria-modal": "false", "aria-label": "Photos and who's here", hidden: true });
    document.body.append(drawer);
    let drawerK = null, drawerFrom = null;
    function openDrawer(k, from) {
      const sc = scenes[k];
      if (!sc || (sc.kind !== "stop" && sc.kind !== "overview")) return;
      if (drawerK === k && !drawer.hidden) return closeDrawer();
      drawerK = k; drawerFrom = from;
      drawer.innerHTML = "";
      const close = h("button", { type: "button", class: "close-x", "aria-label": "Close photos", onclick: closeDrawer });
      if (sc.kind === "stop") {
        const s = sc.stop;
        app(drawer, close, h("p", { class: "kicker" }, `Stop ${sc.index + 1} · ${label(s)}`),
          photoStrip(s.photos, T(s.name)),
          T(s.photoNote) ? h("p", { class: "note small" }, T(s.photoNote)) : null,
          h("p", { class: "folders" }, "Photo folders: ", s.photoFolders.length ? s.photoFolders.join(" · ") : todo("none named in the doc")),
          catTags(s));
      } else {
        app(drawer, close, h("p", { class: "kicker" }, "Prologue"), photoStrip(data.prologue.photos, "the prologue"),
          h("p", { class: "folders" }, "Photo folders: ", data.prologue.photoFolders.join(" · ")));
      }
      drawer.hidden = false;
      const r = from.getBoundingClientRect(), dw = Math.min(620, innerWidth - 24);
      drawer.style.width = `${dw}px`;
      drawer.style.left = `${clamp(r.left, 12, innerWidth - dw - 12)}px`;
      if (r.top > innerHeight / 2) { drawer.style.top = ""; drawer.style.bottom = `${innerHeight - r.top + 10}px`; }
      else { drawer.style.bottom = ""; drawer.style.top = `${r.bottom + 10}px`; }
      close.focus({ preventScroll: true });
    }
    function closeDrawer() {
      if (drawer.hidden) return;
      drawer.hidden = true; drawerK = null;
      if (drawerFrom && document.contains(drawerFrom)) drawerFrom.focus({ preventScroll: true });
    }
    addEventListener("keydown", (e) => { if (e.key === "Escape" && !drawer.hidden && !modal.classList.contains("open")) closeDrawer(); });
    addEventListener("pointerdown", (e) => {
      if (!drawer.hidden && !drawer.contains(e.target) && !e.target.closest?.(".photo-btn, .jmodal")) closeDrawer();
    });

    // ---------- partner banner, with the category illustrations beside it ----------
    function chip(pt) {
      const ph = !pt.name || pt.name === "PLACEHOLDER";
      return h("li", { class: "chip" + (ph ? " ph" : "") },
        h("span", { class: "logo" }, pt.logo ? h("img", { src: ROOT + pt.logo, alt: "" }) : "logo"),
        h("span", { class: "nm" }, ph ? "Partner (PLACEHOLDER)" : pt.name));
    }
    function artFor(id) {
      const c = data.categories[id], l = L[c.art];
      return h("button", { type: "button", class: "pb-art", title: `${T(c.title)} (draft tag)`, "aria-label": `${T(c.title)}: open details (draft tag)`, onclick: () => openCategory(id) },
        h("img", { src: ROOT + l.src, alt: "" }), h("span", {}, T(c.title)));
    }
    function renderBanner(el, k) {
      const sc = k == null ? null : scenes[k];
      if (el._k === k) return;
      el._k = k;
      if (drawerK != null && drawerK !== k) closeDrawer();
      el.innerHTML = "";
      el.classList.add("jbanner");
      el.classList.toggle("final", !!(sc && sc.kind === "final"));
      if (sc && sc.kind === "stop") {
        const s = sc.stop;
        const arts = h("div", { class: "pb-arts" }, s.actorCategories.map(artFor),
          s.actorCategories.length ? tag("draft", "draft", "Categories not confirmed by BCI") : todo(s.actorsStatus ? "categories TO CONFIRM" : "categories not in doc"));
        el.append(arts, h("p", { class: "pb-label" }, `At ${label(s)}, working with`),
          h("ul", {}, s.partners.map(chip)));
      } else if (sc && sc.kind === "final") {
        el.append(h("p", { class: "pb-label" }, `All ${data.network.partnerCount} partners`),
          h("ul", {}, data.network.overarchingPartners.map(chip), stops.flatMap((s) => s.partners).map(chip)));
      } else {
        app(el, h("p", { class: "pb-label" }, `Agave Restoration Network · ${data.network.partnerCount} partners`),
          h("ul", {}, data.network.overarchingPartners.map(chip)));
      }
    }

    // ---------- timeline (V5): one thin track for one mother bat ----------
    // Outbound line left to right with stops 1..6; the return line underneath runs back right to left and skips stop 2.
    // The handle is an ordered position, not a calendar: the only dates shown are the doc's own words for the active stop.
    function renderTrack(el, { onSeek, onToggle }) {
      el.classList.add("jtrack");
      const playBtn = h("button", { type: "button", class: "tl-play", "aria-label": "Play" }, h("span", { class: "ico" }));
      const box = h("div", { class: "jt-box" });
      const xs = stops.map((_, i) => 4 + (i / (n - 1)) * 92); // percent
      const out = h("div", { class: "jt-line out" }), back = h("div", { class: "jt-line back" });
      const fillO = h("div", { class: "jt-fill out" }), fillB = h("div", { class: "jt-fill back" });
      box.append(out, back, fillO, fillB);
      // no numbers: each stop is a dot labelled with when the species is there (the doc's months).
      // Short form from the doc's windows; the active stop shows the doc's exact words.
      const shortMonths = (s) => s.timeline.windows.map((w) => `${w.approximateEdges ? "~" : ""}${MONTHS[w.startMonth - 1]}–${MONTHS[w.endMonth - 1]}`).join(", ") || "to confirm";
      const docMonths = (s) => s.timeline.chipText || s.timeline.docText;
      const mLabels = stops.map((s, i) => {
        box.append(h("span", { class: "jt-dot", style: `left:${xs[i]}%`, title: `${label(s)}: ${s.timeline.docText} (doc)` }));
        const m = h("span", { class: "jt-month" + (i === 0 ? " first" : i === n - 1 ? " last" : ""), style: `left:${xs[i]}%` }, shortMonths(s));
        box.append(m); return m;
      });
      backStops.forEach((s) => { const i = stops.indexOf(s); box.append(h("i", { class: "jt-bdot", style: `left:${xs[i]}%` })); });
      const marker = h("div", { class: "jt-bat", "aria-hidden": "true" }), pupM = h("div", { class: "jt-pup", "aria-hidden": "true" });
      const chip = h("div", { class: "jt-chip", "aria-live": "polite", hidden: true });
      const range = h("input", { type: "range", min: 0, max: LAST, step: 0.001, value: 0, class: "jt-range", "aria-label": "Her journey, stop by stop" });
      box.append(marker, pupM, chip, range);
      el.append(playBtn, box);
      // where the marker sits for a journey value p: [x %, line 0 = outbound / 1 = return]
      const backXs = backStops.map((s) => xs[stops.indexOf(s)]);
      function pos(p) {
        p = clamp(p, 0, LAST);
        if (p <= 1) return [xs[0], 0];
        if (p <= n) { const k = Math.floor(p), u = p - k; return k >= n ? [xs[n - 1], 0] : [lerp(xs[k - 1], xs[k], smooth(u)), 0]; }
        if (p <= n + 1) return [xs[n - 1], smooth(p - n)];
        const d = backRoute.total * smooth(clamp(p - n - 1)), L = backRoute.legKm;
        let j = 0; while (j < L.length - 2 && L[j + 1] < d) j++;
        return [lerp(backXs[j], backXs[j + 1], clamp((d - L[j]) / Math.max(1e-9, L[j + 1] - L[j]))), 1];
      }
      const chipFor = (p) => {
        const k = sceneAt(p, 0.08), sc = k == null ? null : scenes[k];
        if (sc && sc.kind === "stop") { const t = sc.stop.timeline; return t.chipText || t.docText; }
        if (p > n + 1 && p < n + 2) { // the return: only Mojonera has a month in the doc
          const m = stops.find((s) => s.returnTimeline && s.returnTimeline.docText);
          if (m && Math.abs(pos(p)[0] - xs[stops.indexOf(m)]) < 3) return m.returnTimeline.docText;
        }
        return "";
      };
      range.addEventListener("input", () => onSeek(+range.value));
      playBtn.addEventListener("click", () => onToggle());
      let dragging = false, chipT = undefined;
      range.addEventListener("pointerdown", () => (dragging = true));
      addEventListener("pointerup", () => (dragging = false));
      return {
        update(p, playing) {
          if (!dragging && document.activeElement !== range) range.value = p;
          range.setAttribute("aria-valuetext", sceneName(Math.round(p)));
          const [x, line] = pos(p);
          marker.style.left = `${x}%`; marker.style.top = `${lerp(22, 35, line)}px`;
          const pv = batAt(p).pup || 0;
          pupM.style.opacity = pv && p < LAST - 0.5 ? clamp(pv) : 0;
          pupM.style.left = `calc(${x}% + ${line > 0.5 ? 11 : -11}px)`; pupM.style.top = `${lerp(22, 35, line) + 3}px`;
          const of = p <= n ? (p <= 1 ? 0 : (pos(p)[0] - xs[0]) / (xs[n - 1] - xs[0])) : 1;
          fillO.style.left = `${xs[0]}%`; fillO.style.width = `${of * (xs[n - 1] - xs[0])}%`;
          const bx = p > n + 1 ? x : xs[n - 1];
          fillB.style.left = `${bx}%`; fillB.style.width = `${xs[n - 1] - bx}%`;
          const at = sceneAt(p, 0.08);
          el.querySelectorAll(".jt-dot").forEach((d, i) => d.classList.toggle("on", at === i + 1));
          const t = chipFor(p);
          if (t !== chipT) {
            chipT = t;
            mLabels.forEach((m, i) => {
              const s = stops[i], on = at === i + 1, back = !on && t && s.returnTimeline && t === s.returnTimeline.docText;
              m.textContent = on ? docMonths(s) : back ? t : shortMonths(s);
              m.classList.toggle("on", on || !!back);
            });
            // a long expanded label (stop 6's doc wording) hides the neighbours it would cover
            mLabels.forEach((m) => (m.style.visibility = ""));
            mLabels.filter((m) => m.classList.contains("on")).forEach((m) => {
              const r = m.getBoundingClientRect();
              mLabels.forEach((o) => { if (o === m) return; const q = o.getBoundingClientRect(); if (q.left < r.right + 8 && r.left < q.right + 8) o.style.visibility = "hidden"; });
            });
          }
          playBtn.classList.toggle("playing", !!playing);
          playBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
        },
      };
    }
    const renderTimeline = renderTrack;

    // ---------- partner strip (V5 section 6): one strip, under the timeline, scrolled by the viewer, never moving, no links ----------
    function renderPartners(el) {
      el.classList.add("jpartners");
      const seen = new Set();
      const all = [...data.network.overarchingPartners.map((pt) => ({ ...pt, over: true })), ...stops.flatMap((s) => s.partners)]
        .filter((pt) => { const k = pt.name && pt.name !== "PLACEHOLDER" ? pt.name : null; if (!k) return true; if (seen.has(k)) return false; seen.add(k); return true; });
      const list = h("ul", { class: "jp-list", tabindex: "0", "aria-label": "Partners (scroll sideways)" },
        all.map((pt) => {
          const ph = !pt.name || pt.name === "PLACEHOLDER";
          return h("li", { class: "jp-tile" + (pt.over ? " over" : "") + (ph ? " ph" : "") },
            h("span", { class: "logo" }, pt.logo ? h("img", { src: ROOT + pt.logo, alt: pt.name }) : "logo"),
            h("span", { class: "nm" }, ph ? "Partner" : pt.name));
        }));
      const arrow = (dir) => h("button", { type: "button", class: `jp-arrow ${dir < 0 ? "l" : "r"}`, "aria-label": dir < 0 ? "Scroll partners left" : "Scroll partners right",
        onclick: () => list.scrollBy({ left: dir * list.clientWidth * 0.8, behavior: reduceMotion ? "auto" : "smooth" }) }, dir < 0 ? "‹" : "›");
      list.addEventListener("wheel", (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && list.scrollWidth > list.clientWidth) { e.preventDefault(); list.scrollLeft += e.deltaY; }
      }, { passive: false });
      el.append(h("p", { class: "jp-label" }, `${data.network.partnerCount} partners`), arrow(-1), list, arrow(1));
    }

    // ---------- final screen ----------
    function renderFinal(el) {
      el.innerHTML = "";
      el.append(h("div", { class: "jfinal-in" },
        h("p", { class: "kicker" }, "The network behind her"),
        h("h2", {}, textOr(data.network.transition)),
        h("div", { class: "fcols" },
          h("section", {},
            h("h3", {}, `Impact so far `, h("small", {}, `(${data.impact.asOf})`)),
            h("ul", { class: "nums" }, data.impact.items.map((it) => h("li", {}, h("b", {}, it.value), h("span", {}, T(it.label))))),
            h("h3", {}, "2035 goals"),
            h("ul", { class: "nums goals" }, data.goals2035.items.map((it) => h("li", {}, h("b", {}, it.value), h("span", {}, T(it.label))))),
            h("p", { class: "other" }, T(data.meta.otherSpeciesLine) || todo("one line on the other nectar-feeding species: copy to come"))),
          h("section", { class: "fright" },
            h("h3", {}, `${data.network.partnerCount} partners`),
            h("p", { class: "sub" }, "All partners are listed in the strip below."),
            h("a", { class: "btn-red cta", href: data.cta.url || "#", onclick: (e) => { if (!data.cta.url) e.preventDefault(); } }, T(data.cta.label)),
            data.cta.url ? null : h("p", { class: "cta-note" }, "Link to come (donate or get-involved page)."),
            h("p", { class: "disclaimer" }, T(data.meta.disclaimer))))));
    }

    // ---------- photo lightbox: click any photo to see it large (Esc / click to close, arrows to step) ----------
    const lb = h("div", { class: "jlightbox", role: "dialog", "aria-modal": "true", "aria-label": "Photo", hidden: true });
    const lbImg = h("img", { alt: "" }), lbCap = h("p", { class: "cap" });
    const lbPrev = h("button", { type: "button", class: "nav prev", "aria-label": "Previous photo" }, "‹");
    const lbNext = h("button", { type: "button", class: "nav next", "aria-label": "Next photo" }, "›");
    const lbClose = h("button", { type: "button", class: "close-x", "aria-label": "Close photo" });
    lb.append(lbClose, lbPrev, h("figure", {}, lbImg, lbCap), lbNext);
    document.body.append(lb);
    let lbSet = [], lbI = 0, lbFrom = null;
    function lbShow(i) {
      lbI = (i + lbSet.length) % lbSet.length;
      const im = lbSet[lbI];
      lbImg.src = im.currentSrc || im.src; lbImg.alt = im.alt;
      lbCap.textContent = [im.alt, im.dataset.credit ? `Photo: ${im.dataset.credit}` : ""].filter(Boolean).join(" · ");
      lbPrev.hidden = lbNext.hidden = lbSet.length < 2;
    }
    function lbOpen(img) {
      lbSet = [...img.closest(".photos").querySelectorAll("img")]; lbFrom = img;
      lbShow(lbSet.indexOf(img)); lb.hidden = false; lbClose.focus({ preventScroll: true });
    }
    function lbCloseFn() { if (lb.hidden) return; lb.hidden = true; if (lbFrom && document.contains(lbFrom)) lbFrom.focus({ preventScroll: true }); }
    document.addEventListener("click", (e) => { const im = e.target.closest?.(".photos img"); if (im) { e.stopPropagation(); lbOpen(im); } });
    document.addEventListener("keydown", (e) => {
      const im = e.target.closest?.(".photos img");
      if (im && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); lbOpen(im); return; }
      if (lb.hidden) return;
      if (e.key === "Escape") { e.stopPropagation(); lbCloseFn(); }
      if (e.key === "ArrowRight") { e.stopPropagation(); e.preventDefault(); lbShow(lbI + 1); }
      if (e.key === "ArrowLeft") { e.stopPropagation(); e.preventDefault(); lbShow(lbI - 1); }
    }, true);
    lbClose.addEventListener("click", lbCloseFn);
    lbPrev.addEventListener("click", () => lbShow(lbI - 1));
    lbNext.addEventListener("click", () => lbShow(lbI + 1));
    lb.addEventListener("click", (e) => { if (e.target === lb) lbCloseFn(); });

    // ---------- category modal (existing act2.js text) ----------
    const modal = h("div", { class: "jmodal", role: "dialog", "aria-modal": "true", "aria-hidden": "true", "aria-labelledby": "jm-title" });
    document.body.append(modal);
    let lastFocus = null;
    function openCategory(id) {
      const c = data.categories[id], l = L[c.art];
      lastFocus = document.activeElement;
      modal.innerHTML = "";
      const close = h("button", { type: "button", class: "close-x", "aria-label": "Close", onclick: closeCategory });
      modal.append(h("div", { class: "jmodal-in frame" },
        h("span", { class: "corner tl" }), h("span", { class: "corner tr" }), h("span", { class: "corner bl" }), h("span", { class: "corner br" }),
        close,
        l ? h("img", { class: "art", src: ROOT + l.src, alt: "" }) : null,
        h("h2", { id: "jm-title" }, T(c.title)),
        h("p", {}, T(c.text)),
        h("p", { class: "note" }, tag("draft", "draft"), " Category tag from the doc's 'Actors' line, not confirmed by BCI. Text from the current map.")));
      modal.classList.add("open");
      modal.setAttribute("aria-hidden", "false");
      close.focus();
    }
    function closeCategory() {
      modal.classList.remove("open");
      modal.setAttribute("aria-hidden", "true");
      if (lastFocus) lastFocus.focus({ preventScroll: true });
    }
    modal.addEventListener("click", (e) => { if (e.target === modal) closeCategory(); });
    addEventListener("keydown", (e) => { if (e.key === "Escape" && modal.classList.contains("open")) closeCategory(); });

    // ---------- header: title, the Look switch (Atlas default, Ink), Review ----------
    function renderHeader(el, text) {
      el.classList.add("jheader");
      const lAtlas = h("button", { type: "button", "data-l": "atlas" }, "Atlas");
      const lInk = h("button", { type: "button", "data-l": "ink" }, "Ink");
      const ltog = h("div", { class: "vtoggle ltoggle", role: "group", "aria-label": "Look" }, h("span", { class: "lk" }, "Look"), lAtlas, lInk);
      const lsync = () => [lInk, lAtlas].forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.l === look)));
      [lInk, lAtlas].forEach((b) => b.addEventListener("click", () => setLook(b.dataset.l)));
      lookListeners.push(lsync);
      lsync();
      el.append(h("p", { class: "mk" }, h("b", {}, T(data.meta.title)), h("span", { class: "sub" }, text)), ltog);
    }
    setView(view);
    setLook(look);

    const api = {
      data, stops, scenes, LAST, n, reduceMotion, sceneAt, sceneName,
      setP, getP: () => Pc, getTarget: () => Pt, onTick: (f) => ticks.push(f), snap: () => { Pc = Pt; Pv = 0; snapH = true; }, getBat: () => lastBat, map, checks, setLit, litFor, cardFor, getView: () => view, setView, setLook, getLook: () => look,
      renderBanner, renderTimeline, renderTrack, renderPartners, renderFinal, renderHeader, getSceneMode: () => sceneMode, openCategory, openDrawer, h, tag,
    };
    window.__journey = api; // for testing from the console
    if (params.has("selftest")) setTimeout(() => console.info("JOURNEY_SELFTEST", location.protocol, "mapLoaded=" + map.loaded(), "P=" + Pc.toFixed(2), "canvas=" + map.getCanvas().width + "x" + map.getCanvas().height, "routeMi=" + Math.round(checks.mi)), 4000);
    return api;
  }

  window.JourneyCore = { create };
})();
