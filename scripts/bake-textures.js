#!/usr/bin/env node
// Bakes the eight committed surface tiles in src/textures/*.webp.
//
//   node scripts/bake-textures.js            bake every tile, write previews, run the tile gate
//   node scripts/bake-textures.js oak-h      bake one (or several) by id
//   node scripts/bake-textures.js --graphs   only (re)write art/materials/*.sbs from the recipes below
//
// How a tile is made (deterministic: fixed seeds, fixed tool versions, no clocks):
//   1. A MaterialCraft graph is built from its recipe below and saved as art/materials/<graph>.sbs (the source).
//      Recipes use MaterialCraft's own library generators and PBR materials (sbs://…) plus atomic nodes:
//      directional_warp for grain flow, emboss with the light at 135° (top left, where the lantern hangs) for
//      relief, levels for range. `materialcraft-cli export` cooks the outputs to 16-bit PNG in .texture-build/.
//   2. Node finishes the map with wrap-around maths only (so every tile stays seamless): it mixes the outputs,
//      adds lambert relief from a height or normal map lit from 135°, resamples by whole factors, and maps the
//      luminance into the tile's range (multiply tiles never go above 1.0, so over a dark wall they only darken).
//   3. cwebp encodes it (grey tiles: one channel of detail; brass: colour), lowering quality until it fits its budget.
//   4. scripts/check-tiles.js gates sizes and contrast. Previews (2x2 / 3x3 tiled, and over their colour tokens)
//      go to claude-output/tile-previews/, which is not committed.
//
// The build never runs this: scripts/build.js only inlines the committed .webp files, because CI has no MaterialCraft.
// Needs: MaterialCraft (materialcraft-cli), ffmpeg (PNG decode/encode) and cwebp (Homebrew `webp`).
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const BUILD = path.join(root, ".texture-build");
const OUT = path.join(root, "src/textures");
const GRAPHS = path.join(root, "art/materials");
const PREVIEWS = path.join(root, "claude-output/tile-previews");
const MC = process.env.MATERIALCRAFT_CLI || "/Applications/MaterialCraft.app/Contents/MacOS/materialcraft-cli";
const CWEBP = process.env.CWEBP || "cwebp";
const LIGHT = 0.375;   // emboss light_angle in turns: 135°, the top-left key light shared by every room

function run(cmd, args, opts = {}) {
  try { return execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 30, ...opts }); }
  catch (e) { throw new Error(`${path.basename(cmd)} ${args.slice(0, 2).join(" ")} failed: ${String(e.stderr || e.message).trim().slice(0, 600)}`); }
}

/* ---------------------------------------------------------------- MaterialCraft graphs ---------------- */
// A recipe is a list of nodes; each gets the next id in the empty graph (1, 2, 3 …), in order.
//   { lib: "sbs://…#graph", set: { param: value }, seed }   a library generator or PBR material
//   { def: "emboss" | "directional_warp" | "levels" | "uniform" | …, set: { … }, in: { port: [nodeIndex, outPort?] } }
// and `out` names the outputs to cook: { name: [nodeIndex, outPort?] }.
const lib = (entry, set = {}, seed) => ({ lib: entry, set, seed });
const atom = (def, set = {}, inp = {}) => ({ def, set, in: inp });
const GREY = atom("uniform", { color: [0.5, 0.5, 0.5, 1], color_mode: false });
const relief = (h, intensity) => atom("emboss", { intensity, light_angle: LIGHT, highlight: [1, 1, 1, 1], shadow: [0, 0, 0, 1] }, { input: [0], height: Array.isArray(h) ? h : [h] });

const GRAPH = {
  // Quartersawn oak: long anisotropic streaks bent by a damask "figure" field (directional_warp), fine pores,
  // ray-fleck figure, and emboss relief. Two seeds give the horizontal and the vertical boards their own grain.
  oak: seed => [
    GREY,                                                                                                                                      // 1
    lib("sbs://noise_anisotropic_noise_v2.sbs#anisotropic_noise_v2", { X_Amount: 3, Y_Amount: 64, smoothness: 1, disorder: 0.02 }, seed),       // 2 streaks
    lib("sbs://grunge_damas.sbs#grunge_damas", {}, seed + 1),                                                                                  // 3 figure
    lib("sbs://noise_directional_noise_1_v2.sbs#directional_noise_1", { angle: 0 }, seed + 2),                                                 // 4 pores
    atom("blur", { intensity: 14 }, { input: [2] }),                                                                                           // 5 a soft flow field
    atom("directional_warp", { intensity: 7, angle: 0.25 }, { input: [1], intensity_input: [4] }),                                            // 6 grain bends with it
    relief(5, 2),                                                                                                                              // 7
  ],
  oakOut: { grain: [5], figure: [4], pores: [3], relief: [6] },

  // Weathered collegiate brick: MaterialCraft's own Bricks 001 PBR material (height, AO, normal, base colour).
  brick: () => [lib("sbs://materials/pbr/bricks_001.sbs#bricks_001", {}, 3)],
  brickOut: { height: [0, "height"], ao: [0, "ambient_occlusion"], normal: [0, "normal"], base: [0, "basecolor"] },

  // Cast, patinated brass: Metal 003 for the cast surface, galvanic mottling and clouds for tarnish, fine
  // polishing scratches, plus emboss relief of the casting.
  brass: () => [
    GREY,
    lib("sbs://materials/pbr/metal_003.sbs#metal_003", {}, 11),
    lib("sbs://grunge_galvanic_small.sbs#grunge_galvanic_small", {}, 12),
    lib("sbs://noise_clouds_2_v2.sbs#clouds_2", { scale: 2 }, 13),
    lib("sbs://grunge_scratches_fine.sbs#grunge_scratches_fine", {}, 14),
    relief([1, "height"], 5),
  ],
  brassOut: { height: [1, "height"], ao: [1, "ambient_occlusion"], galv: [2], tarnish: [3], scratch: [4], relief: [5] },

  // Pebble-grain calf: rounded cells for the pebbles, creases and clouds for wear, emboss for relief.
  leather: () => [
    GREY,
    lib("sbs://noise_cells_1_v2.sbs#cells_1", {}, 21),
    lib("sbs://noise_creased.sbs#creased", { scale: 2 }, 22),
    lib("sbs://noise_clouds_2_v2.sbs#clouds_2", { scale: 3 }, 23),
    relief(1, 4),
  ],
  leatherOut: { pebble: [1], crease: [2], mottle: [3], relief: [4] },

  // Oil canvas: MaterialCraft's weave generator (plain weave, 16 threads a tile), fibres along the threads,
  // cells for slubs in the yarn, emboss relief. Baked at 256 and halved, so each thread is 8 px.
  canvas: () => [
    GREY,
    lib("sbs://pattern_weave_generator.sbs#weave_generator", { weave: 1, tile_x: 8, tile_y: 8, shape: 0.6, gap: [0.05, 0.05] }, 31),
    lib("sbs://pattern_fibers_1.sbs#fibers_1", {}, 32),
    lib("sbs://noise_clouds_2_v2.sbs#clouds_2", { scale: 2 }, 33),
    relief([1, "Height"], 3),
  ],
  canvasOut: { weave: [1, "Height"], fibres: [2], mottle: [3], relief: [4] },

  // Green baize: messy fibres at two angles over fine gaussian fuzz, very soft.
  baize: () => [
    lib("sbs://noise_messy_fibers_1_v2.sbs#messy_fibers_1", { scale: 6, angle: 0.1, angle_random: 1 }, 41),
    lib("sbs://noise_messy_fibers_1_v2.sbs#messy_fibers_1", { scale: 9, angle: 0.6, angle_random: 1 }, 42),
    lib("sbs://noise_gaussian_noise_v2.sbs#gaussian_noise", { scale: 32 }, 43),
    lib("sbs://noise_clouds_2_v2.sbs#clouds_2", { scale: 2 }, 44),
  ],
  baizeOut: { f1: [0], f2: [1], fuzz: [2], mottle: [3] },

  // Chalkboard slate: clouds and moisture for the ghost of old chalk, fine grit; the eraser swirls are added
  // in Node, as arcs that wrap around the tile.
  slate: () => [
    lib("sbs://noise_clouds_2_v2.sbs#clouds_2", { scale: 3 }, 51),
    lib("sbs://noise_moisture_noise_2.sbs#moisture_noise_2", {}, 52),
    lib("sbs://noise_gaussian_noise_v2.sbs#gaussian_noise", { scale: 64 }, 53),
  ],
  slateOut: { clouds: [0], moist: [1], grit: [2] },
};

function buildGraph(name, nodes, outs, size) {
  fs.mkdirSync(GRAPHS, { recursive: true });
  fs.mkdirSync(BUILD, { recursive: true });
  const empty = path.join(BUILD, `empty-${size}.sbs`);
  if (!fs.existsSync(empty)) run(MC, ["new", "empty", empty, "--size", String(size), "--name", "material"]);
  const steps = [];
  const id = i => i + 1;
  nodes.forEach((n, i) => {
    const at = [i * 220, 0];
    if (n.lib) {
      steps.push({ id: "library.add", params: { entry: n.lib, at } });
      for (const [param, value] of Object.entries(n.set)) steps.push({ id: "graph.node.param", params: { id: id(i), param, value } });
      if (n.seed != null) steps.push({ id: "graph.node.base", params: { id: id(i), param: "randomseed", value: n.seed } });
    } else {
      steps.push({ id: "graph.node.add", params: { def: n.def, at, params: n.set } });
      for (const [toPort, [from, fromPort]] of Object.entries(n.in)) {
        steps.push({ id: "graph.connect", params: { from: id(from), ...(fromPort ? { fromPort } : {}), to: id(i), toPort } });
      }
    }
  });
  Object.entries(outs).forEach(([identifier, [from, port]], k) => {
    steps.push({ id: "graph.node.add", params: { def: "output", at: [nodes.length * 220, k * 120], params: { identifier }, connectFrom: { node: id(from), ...(port ? { port } : {}) } } });
  });
  const sbs = path.join(GRAPHS, `${name}.sbs`);
  const script = path.join(BUILD, `${name}.batch.json`);
  fs.writeFileSync(script, JSON.stringify({ open: empty, steps, save: sbs }, null, 1));
  run(MC, ["batch", script]);
  return sbs;
}

// Cook a graph's outputs at size×size and read them back as float planes (0..1).
// Uses the committed art/materials/<name>.sbs directly when present (pass --graphs to regenerate .sbs).
function cook(name, nodes, outs, size) {
  const existing = path.join(GRAPHS, `${name}.sbs`);
  const sbs = fs.existsSync(existing) ? existing : buildGraph(name, nodes, outs, size);
  const dir = path.join(BUILD, `${name}-${size}`);
  fs.rmSync(dir, { recursive: true, force: true });
  run(MC, ["export", sbs, dir, "--size", String(size), "--format", "png", "--depth", "16"]);
  const maps = {};
  for (const key of Object.keys(outs)) {
    const file = fs.readdirSync(dir).find(f => f.endsWith(`_${key}.png`));
    if (!file) throw new Error(`${name}: MaterialCraft wrote no ${key} output`);
    maps[key] = readPng(path.join(dir, file), key === "normal" || key === "base" ? 3 : 1);
  }
  return maps;
}

/* ---------------------------------------------------------------- image helpers (all wrap-around) ---------------- */
function readPng(file, channels) {
  const head = run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]).toString().trim().split(",");
  const w = +head[0], h = +head[1];
  const raw = run("ffmpeg", ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", channels === 3 ? "rgb48le" : "gray16le", "-"]);
  const n = w * h * channels;
  const data = new Float32Array(n);
  for (let i = 0; i < n; i++) data[i] = raw.readUInt16LE(i * 2) / 65535;
  return { w, h, c: channels, data };
}
const plane = (w, h, c = 1) => ({ w, h, c, data: new Float32Array(w * h * c) });
const at = (img, x, y, ch = 0) => img.data[((((y % img.h) + img.h) % img.h) * img.w + (((x % img.w) + img.w) % img.w)) * img.c + ch];
const map = (img, f) => { const o = plane(img.w, img.h); for (let i = 0; i < img.w * img.h; i++) o.data[i] = f(img.data[i], i); return o; };
const lum = img => { if (img.c === 1) return img; const o = plane(img.w, img.h); for (let i = 0; i < img.w * img.h; i++) o.data[i] = .2126 * img.data[i * 3] + .7152 * img.data[i * 3 + 1] + .0722 * img.data[i * 3 + 2]; return o; };
function stats(img) {
  const s = Float32Array.from(img.data).sort();
  const q = p => s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
  let m = 0; for (const v of s) m += v;
  return { min: s[0], max: s[s.length - 1], mean: m / s.length, q };
}
// Centre on the mean and scale to unit standard deviation-ish (robust: 2nd–98th percentile spread).
function norm(img) {
  const st = stats(img); const lo = st.q(.02), hi = st.q(.98), mid = st.q(.5), span = Math.max(1e-6, hi - lo);
  return map(img, v => (v - mid) / span);
}
function boxBlur(img, r) {
  if (r <= 0) return img;
  let cur = img;
  for (const horiz of [true, false]) {
    const o = plane(cur.w, cur.h);
    for (let y = 0; y < cur.h; y++) for (let x = 0; x < cur.w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += horiz ? at(cur, x + k, y) : at(cur, x, y + k);
      o.data[y * cur.w + x] = s / (2 * r + 1);
    }
    cur = o;
  }
  return cur;
}
// Lambert shading of a height field (x right, y down) lit from the top left at 135°, 1.0 = flat.
function lambertFromHeight(h, strength) {
  const o = plane(h.w, h.h);
  const L = [-1, -1, 1.25]; const ln = Math.hypot(...L); L[0] /= ln; L[1] /= ln; L[2] /= ln;
  for (let y = 0; y < h.h; y++) for (let x = 0; x < h.w; x++) {
    const dx = (at(h, x + 1, y) - at(h, x - 1, y)) * strength, dy = (at(h, x, y + 1) - at(h, x, y - 1)) * strength;
    const nx = -dx, ny = -dy, nz = 1, nl = Math.hypot(nx, ny, nz);
    o.data[y * h.w + x] = ((nx * L[0] + ny * L[1] + nz * L[2]) / nl) / L[2];
  }
  return o;
}
// The same from a tangent-space normal map (OpenGL: green points up, so flip it for y-down).
function lambertFromNormal(nm, strength) {
  const o = plane(nm.w, nm.h);
  const L = [-1, -1, 1.25]; const ln = Math.hypot(...L); L[0] /= ln; L[1] /= ln; L[2] /= ln;
  for (let i = 0; i < nm.w * nm.h; i++) {
    let nx = (nm.data[i * 3] * 2 - 1) * strength, ny = -(nm.data[i * 3 + 1] * 2 - 1) * strength, nz = nm.data[i * 3 + 2] * 2 - 1;
    const nl = Math.hypot(nx, ny, nz) || 1;
    o.data[i] = ((nx * L[0] + ny * L[1] + nz * L[2]) / nl) / L[2];
  }
  return o;
}
// Whole-factor box downscale (wrap-safe, since factor divides the size).
function shrink(img, fx, fy) {
  const o = plane(img.w / fx, img.h / fy, img.c);
  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) for (let ch = 0; ch < img.c; ch++) {
    let s = 0;
    for (let j = 0; j < fy; j++) for (let i = 0; i < fx; i++) s += img.data[((y * fy + j) * img.w + x * fx + i) * img.c + ch];
    o.data[(y * o.w + x) * img.c + ch] = s / (fx * fy);
  }
  return o;
}
const transpose = img => { const o = plane(img.h, img.w, img.c); for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) for (let ch = 0; ch < img.c; ch++) o.data[(x * o.w + y) * img.c + ch] = img.data[(y * img.w + x) * img.c + ch]; return o; };
const crop = (img, w, h) => { const o = plane(w, h, img.c); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let ch = 0; ch < img.c; ch++) o.data[(y * w + x) * img.c + ch] = img.data[(y * img.w + x) * img.c + ch]; return o; };
// Map luminance into [lo, hi]: the 0.5th percentile lands on lo and the 99.5th on hi; the tails are clamped.
function toRange(img, lo, hi, gamma = 1) {
  const st = stats(img); const a = st.q(.005), b = st.q(.995), span = Math.max(1e-6, b - a);
  return map(img, v => lo + (hi - lo) * Math.pow(Math.min(1, Math.max(0, (v - a) / span)), gamma));
}
// Mulberry32: the same seeded PRNG as scripts/synth-foley.js.
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function writePng(img, file) {
  const buf = Buffer.alloc(img.w * img.h * img.c);
  for (let i = 0; i < buf.length; i++) buf[i] = Math.max(0, Math.min(255, Math.round(img.data[i] * 255)));
  run("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", img.c === 3 ? "rgb24" : "gray", "-s", `${img.w}x${img.h}`, "-i", "-", "-frames:v", "1", file], { input: buf, stdio: ["pipe", "pipe", "pipe"] });
}
// WebP's lossy encoder does not wrap around, so it can move edge pixels by a few levels and leave a faint seam.
// The deblocking filter and spatial noise shaping make that worse, so both are off (-f 0 -sns 0). We search
// high quality first (98 down to 55), preferring ultra-clean wrap continuity (<= 0.85) before relaxing up to 1.0,
// while staying comfortably within each tile's byte target and the 112 KB total goal. Deterministic: same input, same choice.
function encodeWebp(img, id, target) {
  const { seam, decode } = require("./check-tiles.js");
  const png = path.join(BUILD, `${id}.png`);
  writePng(img, png);
  const out = path.join(OUT, `${id}.webp`);
  for (const maxSeam of [0.92, 1.0]) {
    for (let q = 98; q >= 55; q--) {
      run(CWEBP, ["-quiet", "-q", String(q), "-m", "6", "-f", "0", "-sns", "0", "-metadata", "none", png, "-o", out]);
      const size = fs.statSync(out).size;
      if (size > target) continue;
      const s = seam(decode(out, img.c === 3));
      if (s.x <= maxSeam && s.y <= maxSeam) return { q, size, seam: s };
    }
  }
  throw new Error(`${id}: no quality fits ${target} bytes without a seam`);
}

/* ---------------------------------------------------------------- the eight tiles ---------------- */
const KB = 1024;
const TILES = {
  "oak-h": { w: 512, h: 256, range: [0.70, 1.00], budget: 18 * KB, target: 13.5 * KB, make: () => oak(101, false) },
  "oak-v": { w: 256, h: 512, range: [0.70, 1.00], budget: 18 * KB, target: 13.5 * KB, make: () => oak(202, true) },
  brass: { w: 256, h: 256, colour: true, budget: 16 * KB, target: 12.5 * KB, make: brass },
  leather: { w: 256, h: 256, range: [0.80, 1.00], budget: 10 * KB, target: 9.8 * KB, make: leather },
  canvas: { w: 128, h: 128, range: [0.82, 1.00], budget: 5 * KB, target: 4.9 * KB, make: canvas },
  slate: { w: 512, h: 256, range: [0.78, 1.00], budget: 14 * KB, target: 11 * KB, make: slate },
  baize: { w: 128, h: 128, range: [0.85, 1.00], budget: 5 * KB, target: 4.5 * KB, make: baize },
  brick: { w: 512, h: 256, range: [0.55, 1.00], budget: 22 * KB, target: 21.8 * KB, make: brick },
};

// Wrap-safe subtle toroidal directional streaks (used for oak medullary flecks & brushed brass sheen).
function toroidalStreaks(w, h, count, lenMin, lenMax, rad, seed) {
  const rnd = mulberry32(seed);
  const p = plane(w, h);
  for (let n = 0; n < count; n++) {
    const x0 = rnd() * w, y0 = rnd() * h, len = lenMin + rnd() * (lenMax - lenMin), amp = 0.5 + rnd() * 0.5;
    for (let s = 0; s < len; s++) {
      const f = Math.sin(Math.PI * (s / len));
      const xi = ((Math.round(x0 + s) % w) + w) % w;
      for (let dy = -rad; dy <= rad; dy++) {
        const wy = 1 - Math.abs(dy) / (rad + 1);
        const yi = ((Math.round(y0 + dy) % h) + h) % h;
        p.data[yi * w + xi] = Math.max(p.data[yi * w + xi], f * wy * amp);
      }
    }
  }
  return boxBlur(p, 1);
}

function oak(seed, vertical) {
  const m = cook(`oak-${vertical ? "v" : "h"}`, GRAPH.oak(seed), GRAPH.oakOut, 512);
  const grain = norm(m.grain), fig = norm(m.figure), pores = norm(m.pores), rel = m.relief;
  const micro = lambertFromHeight(m.grain, 0.9);
  const flecks = toroidalStreaks(512, 512, 48, 14, 46, 2, seed + 77);
  // The warped streaks are the grain; pores, figure & subtle medullary flecks break up uniformity;
  // 135° emboss + lambert micro-relief catch the schoolhouse lantern along the latewood ridges.
  let L = map(grain, (g, i) => 0.66 * g + 0.11 * pores.data[i] + 0.06 * fig.data[i] + 0.30 * (rel.data[i] - 0.5) + 0.14 * (micro.data[i] - 1) + 0.09 * flecks.data[i]);
  L = toRange(L, 0, 1);
  // Boards are viewed from across a room: halve across the grain so the lines are fine.
  let img = shrink(L, 1, 2);                        // 512x256, grain runs along x
  if (vertical) img = transpose(img);               // 256x512, grain runs along y
  return img;
}
function brick() {
  const m = cook("brick", GRAPH.brick(), GRAPH.brickOut, 512);
  const shade = lambertFromNormal(m.normal, 1.75);
  const hShade = lambertFromHeight(m.height, 1.15);
  const base = norm(lum(m.base)), h = m.height, ao = m.ao;
  // Mortar is the lightest (it stays the wall's own colour); kiln-fired brick faces vary brick to brick;
  // AO deepens the mortar bed; combined normal + height 135° relief lights the top-left brick arrises.
  let L = map(h, (hv, i) => {
    const mortar = hv < 0.42 ? 1 : 0;
    const face = 0.84 + 0.23 * base.data[i];
    const lit = 0.85 + 0.11 * shade.data[i] + 0.04 * hShade.data[i];
    return (mortar ? 0.975 : face) * Math.pow(ao.data[i], 0.82) * lit;
  });
  L = toRange(L, 0, 1);
  // Six courses (the bond repeats every two, so the mortar lines tile at 256 too). The bricks' own colours do
  // not, so the first course cross-fades from the course that followed it in the 512 tile: row 0 then
  // continues row 255 exactly, and no seam is left.
  const out = crop(L, 512, 256), k = 43;
  for (let y = 0; y < k; y++) {
    const f = (y + 0.5) / k, s = f * f * (3 - 2 * f);
    for (let x = 0; x < 512; x++) out.data[y * 512 + x] = (1 - s) * L.data[(256 + y) * 512 + x] + s * out.data[y * 512 + x];
  }
  return out;
}
function brass() {
  const m = cook("brass", GRAPH.brass(), GRAPH.brassOut, 256);
  const h = norm(m.height), galv = norm(m.galv), tar = norm(m.tarnish), sc = norm(m.scratch);
  const tarS = boxBlur(tar, 9);                    // tarnish drifts in very gentle, broad antique clouds
  // Crisp horizontal brushed-metal micro-grain (single-row hairline streaks, wrap-safe)
  const rnd = mulberry32(1117);
  const brush = plane(256, 256);
  for (let n = 0; n < 240; n++) {
    const x0 = rnd() * 256, y0 = Math.floor(rnd() * 256), len = 24 + rnd() * 96, amp = (rnd() - 0.45) * 0.9;
    for (let s = 0; s < len; s++) {
      const f = Math.sin(Math.PI * (s / len));
      const xi = ((Math.round(x0 + s) % 256) + 256) % 256;
      brush.data[y0 * 256 + xi] += f * amp;
    }
  }
  const v = map(h, (hv, i) => 0.5 + 0.16 * (m.relief.data[i] - 0.5) * 2 + 0.03 * hv + 0.035 * galv.data[i] - 0.16 * tarS.data[i] + 0.11 * sc.data[i] + 0.09 * brush.data[i] + 0.04 * (m.ao.data[i] - 0.85));
  // Only the middle of the gradient: brass reads as one hand-burnished metal, keeping >6:1 contrast under dark ink.
  const t = toRange(v, 0.18, 0.88);
  // Gradient map: tarnished recess (warm antique olive-gold) → burnished body → sunlit high spot.
  const stops = [[0, [0.71, 0.57, 0.27]], [0.3, [0.81, 0.65, 0.30]], [0.65, [0.885, 0.72, 0.35]], [1, [0.96, 0.83, 0.50]]];
  const o = plane(t.w, t.h, 3);
  for (let i = 0; i < t.w * t.h; i++) {
    const x = t.data[i]; let k = 0; while (k < stops.length - 2 && x > stops[k + 1][0]) k++;
    const [p0, c0] = stops[k], [p1, c1] = stops[k + 1], f = (x - p0) / (p1 - p0);
    for (let ch = 0; ch < 3; ch++) o.data[i * 3 + ch] = c0[ch] + (c1[ch] - c0[ch]) * f;
  }
  return o;
}
function leather() {
  const m = cook("leather", GRAPH.leather(), GRAPH.leatherOut, 256);
  const peb = norm(m.pebble), cr = norm(m.crease), mo = norm(m.mottle);
  const micro = lambertFromHeight(m.pebble, 1.05);
  const L = map(peb, (p, i) => 1 + 0.76 * (m.relief.data[i] - 0.5) + 0.22 * (micro.data[i] - 1) + 0.22 * p - 0.09 * Math.max(0, cr.data[i]) - 0.11 * mo.data[i]);
  return toRange(L, 0, 1);
}
function canvas() {
  const m = cook("canvas", GRAPH.canvas(), GRAPH.canvasOut, 256);
  const w = norm(m.weave), f = norm(m.fibres), mo = norm(m.mottle);
  const micro = lambertFromHeight(m.weave, 0.85);
  const L = map(w, (wv, i) => 1 + 0.30 * wv + 0.78 * (m.relief.data[i] - 0.5) + 0.16 * (micro.data[i] - 1) + 0.11 * f.data[i] - 0.10 * mo.data[i]);
  return shrink(toRange(L, 0, 1), 2, 2);
}
function baize() {
  const m = cook("baize", GRAPH.baize(), GRAPH.baizeOut, 128);
  const a = norm(m.f1), b = norm(m.f2), fz = norm(m.fuzz), mo = norm(m.mottle);
  const nap = toroidalStreaks(128, 128, 42, 6, 18, 1, 4142);
  let L = map(a, (v, i) => 1 - 0.34 * Math.abs(v) - 0.29 * Math.abs(b.data[i]) - 0.24 * fz.data[i] - 0.10 * mo.data[i] + 0.08 * nap.data[i]);
  L = boxBlur(L, 1);                                // felt is fuzzy, never crisp
  return toRange(L, 0, 1);
}
function slate() {
  const m = cook("slate", GRAPH.slate(), GRAPH.slateOut, 512);
  const c = norm(m.clouds), mo = norm(m.moist), g = norm(m.grit);
  let L = map(c, (v, i) => 1 - 0.20 * v - 0.12 * mo.data[i] - 0.06 * g.data[i]);
  L = shrink(L, 1, 2);                              // 512x256
  // Subtle horizontal mineral slate cleavage + layered chalk-eraser swirls wrapping around tile edges.
  const cleav = toroidalStreaks(L.w, L.h, 36, 30, 110, 1, 5151);
  const rnd = mulberry32(5150);
  const sw = plane(L.w, L.h);
  for (let n = 0; n < 12; n++) {
    const cx = rnd() * L.w, cy = rnd() * L.h, r = 36 + rnd() * 74, a0 = rnd() * Math.PI * 2, len = 1.3 + rnd() * 2.4, width = 8 + rnd() * 11, wt = 0.35 + rnd() * 0.25;
    for (let s = 0; s < 360; s++) {
      const t = a0 + len * s / 360, x = cx + Math.cos(t) * r * 1.6, y = cy + Math.sin(t) * r * 0.7;
      for (let dy = -width; dy <= width; dy++) for (let dx = -width; dx <= width; dx++) {
        const d = Math.hypot(dx, dy) / width; if (d >= 1) continue;
        const xi = ((Math.round(x + dx) % L.w) + L.w) % L.w, yi = ((Math.round(y + dy) % L.h) + L.h) % L.h;
        sw.data[yi * L.w + xi] = Math.max(sw.data[yi * L.w + xi], (1 - d * d) * wt);
      }
    }
  }
  const swb = boxBlur(sw, 3);
  L = map(L, (v, i) => v + 0.24 * swb.data[i] + 0.04 * cleav.data[i]);
  return toRange(L, 0, 1);
}

/* ---------------------------------------------------------------- previews ---------------- */
// Tiled previews, grey and multiplied over the colour tokens each tile serves (sRGB multiply, like CSS).
const PREVIEW_OVER = {
  "oak-h": ["#742629", "#1c4a43", "#102624"], "oak-v": ["#742629", "#1d4b44", "#482742"],
  leather: ["#8e2b22", "#145a54", "#6e430f"], canvas: ["#e7dcc4", "#efe7d4"], slate: ["#1c4d46", "#1f3f35"],
  baize: ["#1c4d46", "#236b61"], brick: ["#4a2220", "#7e282b"], brass: [],
};
function hex(c) { return [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255); }
function previews(id, img) {
  fs.mkdirSync(PREVIEWS, { recursive: true });
  const tiled = (src, n) => { const o = plane(src.w * n, src.h * n, src.c); for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) for (let ch = 0; ch < src.c; ch++) o.data[(y * o.w + x) * src.c + ch] = src.data[((y % src.h) * src.w + (x % src.w)) * src.c + ch]; return o; };
  const n = img.w >= 512 || img.h >= 512 ? 2 : 3;
  writePng(tiled(img, n), path.join(PREVIEWS, `${id}-${n}x${n}.png`));
  for (const c of PREVIEW_OVER[id] || []) {
    const rgb = hex(c), t = tiled(img, n), o = plane(t.w, t.h, 3);
    for (let i = 0; i < t.w * t.h; i++) for (let ch = 0; ch < 3; ch++) o.data[i * 3 + ch] = rgb[ch] * t.data[i];
    writePng(o, path.join(PREVIEWS, `${id}-over-${c.slice(1)}.png`));
  }
}

/* ---------------------------------------------------------------- main ---------------- */
function main() {
  const args = process.argv.slice(2);
  try { run(MC, ["--version"]); } catch { console.error(`bake-textures: MaterialCraft is not available at ${MC} (set MATERIALCRAFT_CLI). The committed tiles are unchanged.`); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(BUILD, { recursive: true });
  if (args.includes("--graphs")) {
    for (const [name, nodes, outs, size] of [["oak-h", GRAPH.oak(101), GRAPH.oakOut, 512], ["oak-v", GRAPH.oak(202), GRAPH.oakOut, 512], ["brick", GRAPH.brick(), GRAPH.brickOut, 512],
      ["brass", GRAPH.brass(), GRAPH.brassOut, 256], ["leather", GRAPH.leather(), GRAPH.leatherOut, 256], ["canvas", GRAPH.canvas(), GRAPH.canvasOut, 128],
      ["baize", GRAPH.baize(), GRAPH.baizeOut, 128], ["slate", GRAPH.slate(), GRAPH.slateOut, 512]]) console.log("wrote", path.relative(root, buildGraph(name, nodes, outs, size)));
    return;
  }
  const ids = args.filter(a => !a.startsWith("-"));
  const todo = ids.length ? ids : Object.keys(TILES);
  for (const id of todo) {
    const t = TILES[id]; if (!t) throw new Error(`Unknown tile ${id}`);
    let img = t.make();
    if (img.w !== t.w || img.h !== t.h) throw new Error(`${id}: made ${img.w}x${img.h}, wanted ${t.w}x${t.h}`);
    if (!t.colour) img = toRange(img, t.range[0], t.range[1]);
    const { q, size } = encodeWebp(img, id, Math.min(t.target, t.budget));
    // Preview what ships: the decoded WebP, not the PNG it was made from.
    const dec = require("./check-tiles.js").decode(path.join(OUT, `${id}.webp`), !!t.colour);
    previews(id, { w: dec.w, h: dec.h, c: dec.c, data: Float32Array.from(dec.data, v => v / 255) });
    console.log(`${id.padEnd(8)} ${t.w}x${t.h}  q${q}  ${size} bytes`);
  }
  const total = fs.readdirSync(OUT).filter(f => f.endsWith(".webp")).reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0);
  console.log(`total    ${total} bytes (${(total / 1024).toFixed(1)} KB)`);
  execFileSync(process.execPath, [path.join(__dirname, "check-tiles.js")], { stdio: "inherit" });
}

if (require.main === module) main();
module.exports = { TILES };
