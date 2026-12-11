/* Bat's-eye landscape scenes ("Illustrated" option, V5): drawn parallax scenes that highlight each stop's real landscape elements
   from the doc and photos. They are NOT the illustrations BCI has commissioned; those drop in at illustrations/<stop-id>.(svg|png|webp).
   Formerly: drawn parallax PLACEHOLDERS, one per landscape named in the doc.
   Each scene is a stack of SVG layers (sky, far ridge, mid ground, foreground plants, flowering agave).
   These are example landscapes, not the real roosts. Replace with BCI photos (journey.json stops[].pov.images).
   No new illustrations of partners or places: only generic terrain, trees, scrub, grass and agave. */
(() => {
  "use strict";
  const W = 2600, H = 1000;
  const rng = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const f = (v) => v.toFixed(1);
  const INK = 'stroke="rgba(255,255,255,.28)" stroke-width="2.2" stroke-linejoin="round"';

  // a noisy skyline from x=0 to W; returns the path (closed to the bottom) and a height lookup
  function ridge(r, base, amp, freq, fill, ink = true) {
    const ph = [r() * 6.3, r() * 6.3, r() * 6.3], pts = [];
    for (let x = -40; x <= W + 40; x += 30) {
      const y = base - amp * (0.55 * Math.sin(x * freq + ph[0]) + 0.3 * Math.sin(x * freq * 2.7 + ph[1]) + 0.15 * Math.sin(x * freq * 6.1 + ph[2]));
      pts.push([x, y + (r() - 0.5) * amp * 0.06]);
    }
    const top = pts.map((p, i) => `${i ? "L" : "M"}${f(p[0])} ${f(p[1])}`).join("");
    const at = (x) => {
      const i = Math.max(1, Math.min(pts.length - 1, Math.ceil((x + 40) / 30)));
      const a = pts[i - 1], b = pts[i], t = (x - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    };
    return {
      svg: `<path d="${top}L${W + 40} ${H}L-40 ${H}Z" fill="${fill}"/>` + (ink ? `<path d="${top}" fill="none" ${INK}/>` : ""),
      at,
    };
  }
  const pine = (x, y, h, fill) => {
    const w = h * 0.32;
    return `<path d="M${f(x)} ${f(y - h)}L${f(x + w * 0.7)} ${f(y - h * 0.55)}L${f(x + w * 0.35)} ${f(y - h * 0.55)}L${f(x + w)} ${f(y)}L${f(x - w)} ${f(y)}L${f(x - w * 0.35)} ${f(y - h * 0.55)}L${f(x - w * 0.7)} ${f(y - h * 0.55)}Z" fill="${fill}"/>`;
  };
  const roundTree = (x, y, h, fill, trunk) =>
    `<path d="M${f(x)} ${f(y)}V${f(y - h * 0.45)}" stroke="${trunk || fill}" stroke-width="${f(h * 0.08)}"/>` +
    `<ellipse cx="${f(x)}" cy="${f(y - h * 0.62)}" rx="${f(h * 0.36)}" ry="${f(h * 0.34)}" fill="${fill}"/>` +
    `<ellipse cx="${f(x - h * 0.2)}" cy="${f(y - h * 0.48)}" rx="${f(h * 0.24)}" ry="${f(h * 0.2)}" fill="${fill}"/>` +
    `<ellipse cx="${f(x + h * 0.22)}" cy="${f(y - h * 0.5)}" rx="${f(h * 0.22)}" ry="${f(h * 0.19)}" fill="${fill}"/>`;
  // a leafless, branching tree (dry-season tropical dry forest)
  const bareTree = (r, x, y, h, stroke) => {
    let d = `M${f(x)} ${f(y)}L${f(x)} ${f(y - h * 0.5)}`;
    const branch = (bx, by, len, ang, depth) => {
      const ex = bx + Math.cos(ang) * len, ey = by + Math.sin(ang) * len;
      d += `M${f(bx)} ${f(by)}L${f(ex)} ${f(ey)}`;
      if (depth > 0) { branch(ex, ey, len * 0.68, ang - 0.45 - r() * 0.2, depth - 1); branch(ex, ey, len * 0.68, ang + 0.45 + r() * 0.2, depth - 1); }
    };
    branch(x, y - h * 0.5, h * 0.3, -Math.PI / 2 - 0.4, 3);
    branch(x, y - h * 0.5, h * 0.3, -Math.PI / 2 + 0.4, 3);
    return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${f(Math.max(2, h * 0.03))}" stroke-linecap="round"/>`;
  };
  const bush = (x, y, s, fill) =>
    `<circle cx="${f(x - s * 0.5)}" cy="${f(y - s * 0.3)}" r="${f(s * 0.5)}" fill="${fill}"/><circle cx="${f(x + s * 0.4)}" cy="${f(y - s * 0.35)}" r="${f(s * 0.55)}" fill="${fill}"/><circle cx="${f(x)}" cy="${f(y - s * 0.6)}" r="${f(s * 0.55)}" fill="${fill}"/>`;
  const grass = (r, x, y, h, stroke) => {
    let d = "";
    for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (i - 2.5) * 0.22 + (r() - 0.5) * 0.15; d += `M${f(x)} ${f(y)}Q${f(x + Math.cos(a) * h * 0.4)} ${f(y - h * 0.6)} ${f(x + Math.cos(a) * h * 0.9)} ${f(y + Math.sin(a) * h)}`; }
    return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="3" stroke-linecap="round"/>`;
  };
  const prickly = (x, y, s, fill) =>
    `<ellipse cx="${f(x)}" cy="${f(y - s * 0.5)}" rx="${f(s * 0.3)}" ry="${f(s * 0.5)}" fill="${fill}"/><ellipse cx="${f(x + s * 0.35)}" cy="${f(y - s * 1.05)}" rx="${f(s * 0.24)}" ry="${f(s * 0.38)}" fill="${fill}" transform="rotate(25 ${f(x + s * 0.35)} ${f(y - s * 1.05)})"/><ellipse cx="${f(x - s * 0.3)}" cy="${f(y - s * 0.95)}" rx="${f(s * 0.22)}" ry="${f(s * 0.34)}" fill="${fill}" transform="rotate(-25 ${f(x - s * 0.3)} ${f(y - s * 0.95)})"/>`;
  // agave rosette; flowering ones send up a tall stalk with clusters of flowers
  function agave(r, x, y, s, leaf, flowering, flower = "#f2c14e") {
    let out = "";
    const n = 11;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI + (i / (n - 1)) * Math.PI;
      const len = s * (0.7 + 0.35 * Math.sin((i / (n - 1)) * Math.PI)) * (0.9 + r() * 0.2);
      const tip = [x + Math.cos(a) * len, y + Math.sin(a) * len * 0.95];
      const nx = -Math.sin(a) * s * 0.09, ny = Math.cos(a) * s * 0.09;
      out += `<path d="M${f(x + nx)} ${f(y + ny)}Q${f((x + tip[0]) / 2 + nx)} ${f((y + tip[1]) / 2 + ny)} ${f(tip[0])} ${f(tip[1])}Q${f((x + tip[0]) / 2 - nx)} ${f((y + tip[1]) / 2 - ny)} ${f(x - nx)} ${f(y - ny)}Z" fill="${leaf}" stroke="rgba(255,255,255,.22)" stroke-width="1.5"/>`;
    }
    if (flowering) {
      const top = y - s * 4.2, lean = (r() - 0.5) * s * 0.5;
      out += `<path d="M${f(x)} ${f(y - s * 0.2)}Q${f(x + lean * 0.3)} ${f((y + top) / 2)} ${f(x + lean)} ${f(top)}" stroke="#6b5a3a" stroke-width="${f(s * 0.09)}" fill="none"/>`;
      for (let j = 0; j < 6; j++) {
        const t = 0.35 + j * 0.11, by = y + (top - y) * t, bx = x + lean * t * t, side = j % 2 ? 1 : -1, arm = s * (0.55 - j * 0.05);
        const ex = bx + side * arm, ey = by - arm * 0.35;
        out += `<path d="M${f(bx)} ${f(by)}L${f(ex)} ${f(ey)}" stroke="#6b5a3a" stroke-width="${f(s * 0.04)}"/>`;
        out += `<circle cx="${f(ex)}" cy="${f(ey - s * 0.1)}" r="${f(s * 0.16)}" fill="${flower}"/><circle cx="${f(ex + side * s * 0.12)}" cy="${f(ey)}" r="${f(s * 0.12)}" fill="${flower}" opacity=".85"/>`;
      }
    }
    return out;
  }
  // yucca: a trunk topped with a spiky ball of narrow leaves (distinct from the low agave rosette)
  const yucca = (r, x, y, h, leaf, trunk = "#4a3b2a") => {
    let o = `<path d="M${f(x)} ${f(y)}L${f(x + (r() - 0.5) * 8)} ${f(y - h)}" stroke="${trunk}" stroke-width="${f(h * 0.07)}" stroke-linecap="round"/>`;
    for (let i = 0; i < 18; i++) { const a = -Math.PI / 2 + (i / 17 - 0.5) * Math.PI * 1.9; const L = h * (0.28 + r() * 0.08); o += `<path d="M${f(x)} ${f(y - h)}L${f(x + Math.cos(a) * L)} ${f(y - h + Math.sin(a) * L)}" stroke="${leaf}" stroke-width="${f(h * 0.025)}" stroke-linecap="round"/>`; }
    return o;
  };
  // dry hanging vines / roots draped over a rock lip, as in the cave-entrance photo
  const vines = (r, x0, x1, yTop, len, stroke) => {
    let d = "";
    for (let x = x0; x < x1; x += 22 + r() * 34) {
      const L = len * (0.3 + r() * 0.8), sway = (r() - 0.5) * 140;
      d += `M${f(x)} ${f(yTop + (r() - 0.5) * 30)}c${f(sway * 0.6)} ${f(L * 0.3)} ${f(-sway * 0.4)} ${f(L * 0.6)} ${f(sway * 0.5)} ${f(L)}`;
      if (r() < 0.45) d += `M${f(x + 6)} ${f(yTop + 10)}c${f(-sway * 0.5)} ${f(L * 0.25)} ${f(sway * 0.7)} ${f(L * 0.4)} ${f(-sway * 0.2)} ${f(L * 0.55)}`; // tangles
    }
    return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.7" stroke-linecap="round" opacity=".7"/>`;
  };
  const oak = (x, y, h, fill) => roundTree(x, y, h, fill, "#2b2418");
  const stars = (r, n) => {
    let s = "";
    for (let i = 0; i < n; i++) s += `<circle cx="${f(r() * W)}" cy="${f(r() * H * 0.38)}" r="${f(0.8 + r() * 1.8)}" fill="#fff" opacity="${(0.3 + r() * 0.6).toFixed(2)}"/>`;
    return s;
  };
  const scatter = (r, x0, x1, step, jitter, fn) => { let s = ""; for (let x = x0; x < x1; x += step * (0.6 + r() * 0.8)) s += fn(x + (r() - 0.5) * jitter); return s; };

  // ---- the six scenes (keys match journey.json stops[].pov.scene) ----
  const SCENES = {
    "cave-transition": (r) => {
      const far = ridge(r, 470, 150, 0.0026, "#28276b");
      const mid = ridge(r, 650, 80, 0.0034, "#3a355f");
      const fg = ridge(r, 930, 20, 0.003, "#1b1542");
      // wide, low arch in a rock face (wider than tall), a rock lip above it, hanging dry vines, green shrubs at the lower right
      const rock = `<path d="M560 ${H}L560 560Q640 330 1050 300Q1500 280 1800 360Q2050 440 2080 ${H}Z" fill="#2a2350" ${INK}/>` +
        `<path d="M590 ${H}L590 700Q610 600 680 560Q720 600 740 ${H}Z" fill="#2f4a3a" opacity=".55"/>` + // mossy rock at the left, as in the photo
        `<path d="M820 ${H}L830 690Q880 560 1180 540Q1520 530 1640 640Q1700 720 1720 ${H}Z" fill="#06031a"/>` +
        vines(r, 640, 1960, 320, 320, "#7a6748") + vines(r, 780, 1740, 520, 170, "#5e5038");
      return {
        sky: "linear-gradient(#120a52 0%, #3b2a86 42%, #b4607e 76%, #eea05e 100%)",
        layers: [
          [0.08, stars(r, 70)],
          [0.18, far.svg + scatter(r, 0, W, 34, 10, (x) => pine(x, far.at(x) + 8, 40 + r() * 30, "#1d1c58"))],
          [0.4, mid.svg + scatter(r, 0, W, 70, 30, (x) => bareTree(r, x, mid.at(x) + 30, 90 + r() * 60, "#2a2450"))],
          [0.75, rock + fg.svg + scatter(r, 1700, W, 90, 30, (x) => bush(x, fg.at(x) + 6, 34 + r() * 16, "#2f5a3a")) +
            scatter(r, 0, 560, 120, 40, (x) => bareTree(r, x, fg.at(x) + 4, 260 + r() * 80, "#3a2f55")) + agave(r, 300, 930, 60, "#3f6a66", false)],
        ],
      };
    },
    forest: (r) => {
      const far = ridge(r, 520, 120, 0.0025, "#2b3a73");
      const mid = ridge(r, 690, 80, 0.0032, "#22445a");
      const fg = ridge(r, 900, 25, 0.003, "#132a33");
      return {
        sky: "linear-gradient(#120a52 0%, #283a86 55%, #6a84b6 100%)",
        layers: [
          [0.08, stars(r, 50)],
          [0.18, far.svg + scatter(r, 0, W, 46, 10, (x) => roundTree(x, far.at(x) + 16, 54, "#24336a"))],
          [0.4, mid.svg + scatter(r, 0, W, 52, 20, (x) => (r() < 0.5 ? pine(x, mid.at(x) + 22, 120, "#1b3a4a") : roundTree(x, mid.at(x) + 22, 110, "#1f4351")))],
          [0.75, fg.svg + scatter(r, 0, W, 210, 60, (x) => roundTree(x, fg.at(x) + 10, 300 + r() * 120, "#102630", "#0b1c24")) + agave(r, 1300, 915, 60, "#3c6a62", false)],
        ],
      };
    },
    "desert-scrub": (r) => {
      const far = ridge(r, 600, 110, 0.0022, "#574a86");
      const mid = ridge(r, 760, 22, 0.002, "#94714f");
      const fg = ridge(r, 905, 18, 0.003, "#6f523d");
      let midExtra = "";
      // bare, eroded ground (left) and restored strips of young agave planted along the contour (right): a contrast, not a result
      for (let i = 0; i < 5; i++) { const x = 180 + i * 190 + r() * 60, y = mid.at(x) + 40 + r() * 40; midExtra += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(90 + r() * 60)}" ry="${f(14 + r() * 8)}" fill="#b89068"/><path d="M${f(x - 50)} ${f(y)}l30 4l20 -6l30 5" stroke="#7a5a40" stroke-width="2" fill="none"/>`; }
      for (let row = 0; row < 4; row++) for (let x = 1500 + row * 18; x < 2450; x += 46) midExtra += agave(r, x, mid.at(x) + 30 + row * 26, 12, "#4f7a5a", false);
      return {
        sky: "linear-gradient(#120a52 0%, #523586 42%, #c97468 78%, #f0b06a 100%)",
        layers: [
          [0.08, stars(r, 60)],
          [0.18, far.svg],
          [0.4, mid.svg + midExtra + scatter(r, 0, W, 90, 40, (x) => bush(x, mid.at(x) + 18, 16, "#66654a"))],
          [0.75, fg.svg + scatter(r, 0, W, 300, 80, (x) => yucca(r, x, fg.at(x) + 6, 170 + r() * 90, "#6f8a5a")) + agave(r, 1950, 915, 110, "#4b7563", false) + agave(r, 700, 920, 85, "#4b7563", false) + prickly(260, 905, 80, "#55704f") + scatter(r, 0, W, 150, 60, (x) => bush(x, fg.at(x) + 4, 26 + r() * 14, "#4f4a35"))],
        ],
      };
    },
    "lush-mountain-forest": (r) => {
      const far = ridge(r, 400, 250, 0.0042, "#25456f");
      const mid = ridge(r, 600, 160, 0.0036, "#1d4a4f");
      const fg = ridge(r, 880, 40, 0.0028, "#173f36");
      // high mountains: pine-oak forest, and agave rosettes growing on the forest floor between the pines
      const forestFloor = scatter(r, 0, W, 110, 40, (x) => (r() < 0.62 ? pine(x, fg.at(x) + 10, 330 + r() * 160, "#163b2f") : oak(x, fg.at(x) + 10, 230 + r() * 80, "#1f5240")));
      const agaves = [180, 560, 1020, 1390, 1820, 2280].map((x, k) => agave(r, x + (r() - 0.5) * 60, fg.at(x) + 50 + r() * 30, 95 + r() * 40, "#7fb59a", k === 2)).join("");
      return {
        sky: "linear-gradient(#120a52 0%, #284890 55%, #7ea3c6 100%)",
        layers: [
          [0.08, stars(r, 40)],
          [0.18, far.svg + scatter(r, 0, W, 22, 6, (x) => pine(x, far.at(x) + 10, 34 + r() * 14, "#1d3a5e"))],
          [0.4, mid.svg + scatter(r, 0, W, 30, 10, (x) => (r() < 0.6 ? pine(x, mid.at(x) + 18, 90 + r() * 40, "#174238") : oak(x, mid.at(x) + 18, 70, "#1f5a48")))],
          [0.75, fg.svg + forestFloor + agaves],
        ],
      };
    },
    "desert-scrub-pine-oak": (r) => {
      const far = ridge(r, 500, 210, 0.0028, "#47397a");
      const mid = ridge(r, 770, 26, 0.0018, "#9c7656");
      const fg = ridge(r, 905, 18, 0.003, "#7b583f");
      // pine-oak forest only on the higher slopes
      const forest = scatter(r, 0, W, 26, 8, (x) => (far.at(x) < 420 ? (r() < 0.5 ? pine(x, far.at(x) + 16, 44, "#24344f") : roundTree(x, far.at(x) + 16, 40, "#2b3d4c")) : ""));
      return {
        sky: "linear-gradient(#120a52 0%, #48318a 42%, #c06a5e 78%, #eca35e 100%)",
        layers: [
          [0.08, stars(r, 60)],
          [0.18, far.svg + forest],
          [0.4, mid.svg + scatter(r, 0, W, 80, 40, (x) => bush(x, mid.at(x) + 16, 15, "#6a6748"))],
          [0.75, fg.svg + agave(r, 700, 905, 80, "#4f7863", true) + agave(r, 2100, 910, 55, "#4f7863", false) + scatter(r, 0, W, 150, 60, (x) => bush(x, fg.at(x) + 4, 28 + r() * 16, "#544c36"))],
        ],
      };
    },
    "semi-desert-grassland": (r) => {
      const far = ridge(r, 590, 120, 0.0024, "#4a4790");
      const mid = ridge(r, 740, 45, 0.0019, "#b08e4e");
      const fg = ridge(r, 885, 22, 0.0026, "#9c7b40");
      return {
        sky: "linear-gradient(#120a52 0%, #393287 44%, #c4775e 80%, #f1b466 100%)",
        layers: [
          [0.08, stars(r, 60)],
          [0.18, far.svg],
          [0.4, mid.svg + scatter(r, 0, W, 26, 14, (x) => grass(r, x, mid.at(x) + 12 + r() * 30, 18, "#8c6e3c"))],
          [0.75, fg.svg + scatter(r, 0, W, 34, 20, (x) => grass(r, x, fg.at(x) + 10 + r() * 60, 40 + r() * 20, r() < 0.5 ? "#c9a75a" : "#7c6234")) +
            agave(r, 1650, 905, 75, "#5a7d66", true) + agave(r, 420, 912, 45, "#5a7d66", false) + agave(r, 1050, 900, 32, "#5a7d66", false) + agave(r, 2300, 910, 38, "#5a7d66", false)],
        ],
      };
    },
  };

  function build(kind, seed = 7) {
    const make = SCENES[kind];
    if (!make) return null;
    const r = rng(seed * 9973 + kind.length * 131);
    const sc = make(r);
    const el = document.createElement("div");
    el.className = "pov-scene";
    el.dataset.kind = kind;
    el.style.background = sc.sky;
    sc.layers.forEach(([depth, svg]) => {
      const layer = document.createElement("div");
      layer.className = "pov-layer";
      layer.dataset.depth = depth;
      layer.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${svg}</svg>`;
      el.append(layer);
    });
    return el;
  }

  window.POVScenes = { build, kinds: Object.keys(SCENES) };
})();
