#!/usr/bin/env node
// The tile gate: decodes every committed surface tile (src/textures/*.webp) and fails (exit 1) when
//   - a tile is missing, the wrong size, or over its byte budget, or the tiles together pass 115 KB
//     (the goal is 112 KB, so play.html stays under 800 KB and the SCORM zip under 750 KB);
//   - a greyscale multiply tile leaves its luminance range (it may never brighten: multiply only darkens);
//   - a tile has a seam: the step across its wrap-around edge must look like any step inside it;
//   - worst-case contrast fails on a surface it serves: every pixel of the tile is composited over the colour
//     token exactly as CSS does it (background-blend-mode:multiply, per sRGB channel; plus any light overlay the
//     scene CSS lays over it), and the text that can sit there must keep 7:1 (reading) or 4.5:1 (labels)
//     against the darkest AND the lightest result. Brass is a colour tile: dark ink must keep 4.5:1 on its
//     darkest pixel (the brass floor), although the Brass Rule keeps text on a flat --plate face anyway.
//
//   node scripts/check-tiles.js           check, print the table, exit 0 or 1
//   node scripts/check-tiles.js --json    the same as JSON
// Needs ffmpeg or Playwright Chromium (WebP decode). Deterministic: no clocks, no randomness.
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const DIR = path.join(root, "src/textures");
const KB = 1024;
const TOTAL_MAX = 115 * KB, TOTAL_GOAL = 112 * KB;
const READ = 7, LABEL = 4.5;

// Colour tokens (src/tokens.css, the room walls in src/game.html, BOOK_COLORS and PAINT in src/art.js, the front page doors).
const T = {
  parch: "#f5efe2", cream: "#faf5ea", spine: "#fff8e8", ink: "#161b26", redink: "#802226",
  oxblood: "#7e282b", botanical: "#1c4d46", teal: "#236b61", plate: "#e4b653",
};
const DOORS = ["#742629", "#1c4a43", "#1d4b44", "#482742", T.oxblood, T.botanical];
const WAINSCOTS = ["#102624", "#2b1527", "#131c36", "#2d200e", "#351716", "#0e2730", "#192817", "#181734", "#141e2f", "#241830"];
const BOOKS = ["#8e2b22", "#145a54", "#2b4a8f", "#6e430f", "#5c2f72", "#1d5a31"];
const GROUNDS = ["#e7dcc4", "#dcd8c8", "#e5d5c7", "#d6dccd", "#efe7d4"];

// Each tile: its size, byte budget, kind, luminance range (grey multiply tiles), and the surfaces it serves:
// [surface colour, text colour, "reading" | "label", light overlay {white alpha} the CSS adds on top, if any].
const TILES = {
  "oak-h": { w: 512, h: 256, budget: 18 * KB, range: [0.70, 1.00], on: [...DOORS, ...WAINSCOTS].map(c => [c, T.parch, "label", 0.07]) },
  "oak-v": { w: 256, h: 512, budget: 18 * KB, range: [0.70, 1.00], on: DOORS.map(c => [c, T.parch, "label", 0.07]) },
  brass: { w: 256, h: 256, budget: 16 * KB, colour: true, on: [[null, T.ink, "label"]] },
  leather: { w: 256, h: 256, budget: 10 * KB, range: [0.80, 1.00], on: BOOKS.map(c => [c, T.spine, "reading"]) },
  canvas: { w: 128, h: 128, budget: 5 * KB, range: [0.82, 1.00], on: GROUNDS.map(c => [c, T.ink, "reading"]) },
  slate: { w: 512, h: 256, budget: 14 * KB, range: [0.78, 1.00], on: [[T.botanical, T.parch, "label"], ["#1f3f35", T.parch, "label"]] },
  baize: { w: 128, h: 128, budget: 5 * KB, range: [0.85, 1.00], on: [["#1f6f68", T.parch, "label"], [T.botanical, T.parch, "label"]] },
  brick: { w: 512, h: 256, budget: 22 * KB, range: [0.55, 1.00], on: [["#4a2220", T.parch, "reading", 0.04], ["#4a2220", T.spine, "reading", 0.04], ["#1d293e", T.parch, "reading", 0.04]] },
};

const lin = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const relLum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);

function hasFfmpeg() {
  if (process.env.CHECK_TILES_NO_FFMPEG) return false;
  return spawnSync("ffprobe", ["-version"]).status === 0 && spawnSync("ffmpeg", ["-version"]).status === 0;
}

function decode(file, colour) {
  const probe = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]).toString().trim().split(",");
  const w = +probe[0], h = +probe[1];
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", colour ? "rgb24" : "gray", "-"], { maxBuffer: 1 << 28 });
  return { w, h, c: colour ? 3 : 1, data: raw };
}

async function decodeWithPlaywright(items) {
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const out = {};
    for (const { id, file, colour } of items) {
      const b64 = fs.readFileSync(file).toString("base64");
      const res = await page.evaluate(async ({ src, colour }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const w = img.naturalWidth, h = img.naturalHeight;
        const cv = document.createElement("canvas");
        cv.width = w; cv.height = h;
        const ctx = cv.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const rgba = ctx.getImageData(0, 0, w, h).data;
        const n = w * h;
        const buf = new Uint8Array(colour ? n * 3 : n);
        if (colour) {
          for (let i = 0; i < n; i++) { buf[i * 3] = rgba[i * 4]; buf[i * 3 + 1] = rgba[i * 4 + 1]; buf[i * 3 + 2] = rgba[i * 4 + 2]; }
        } else {
          // Match BT.601 luma used by ffmpeg -pix_fmt gray
          for (let i = 0; i < n; i++) buf[i] = Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]);
        }
        return { w, h, c: colour ? 3 : 1, b64: btoa(Array.from(buf, b => String.fromCharCode(b)).join("")) };
      }, { src: `data:image/webp;base64,${b64}`, colour });
      out[id] = { w: res.w, h: res.h, c: res.c, data: Buffer.from(res.b64, "base64") };
    }
    return out;
  } finally {
    await browser.close();
  }
}
// Seam score: the mean step across the wrap-around edge, divided by the largest mean step across any line
// inside the tile (for every column boundary, and every row boundary). A pattern whose mortar line or weave gap
// happens to fall on the edge scores at or under 1.0, because the same step occurs inside; a real seam is a step
// that occurs nowhere inside, and scores well above 1. Differences under 1.5 levels of 255 are invisible and
// are ignored (WebP's encoder does not wrap, so it can move edge pixels by a level or two).
function seam(img) {
  const v = (x, y) => { let s = 0; for (let ch = 0; ch < img.c; ch++) s += img.data[(y * img.w + x) * img.c + ch]; return s / img.c; };
  const floor = 1.5;
  const cols = [], rows = [];
  for (let x = 0; x < img.w; x++) { let s = 0; for (let y = 0; y < img.h; y++) s += Math.abs(v((x + 1) % img.w, y) - v(x, y)); cols.push(s / img.h); }
  for (let y = 0; y < img.h; y++) { let s = 0; for (let x = 0; x < img.w; x++) s += Math.abs(v(x, (y + 1) % img.h) - v(x, y)); rows.push(s / img.w); }
  const edgeX = cols.pop(), edgeY = rows.pop();
  const score = (edge, inner) => edge <= floor ? 0 : edge / Math.max(floor, ...inner);
  return { x: score(edgeX, cols), y: score(edgeY, rows) };
}

async function check() {
  const rows = [], fails = [], warns = [];
  let total = 0;
  const present = [];
  for (const [id, t] of Object.entries(TILES)) {
    const file = path.join(DIR, `${id}.webp`);
    if (!fs.existsSync(file)) { fails.push(`${id}: src/textures/${id}.webp is missing`); continue; }
    present.push({ id, t, file, colour: !!t.colour });
  }
  const useFfmpeg = hasFfmpeg();
  const decoded = useFfmpeg ? null : await decodeWithPlaywright(present);
  for (const { id, t, file, colour } of present) {
    const bytes = fs.statSync(file).size; total += bytes;
    const img = useFfmpeg ? decode(file, colour) : decoded[id];
    const row = { id, size: `${img.w}x${img.h}`, bytes, budget: t.budget };
    if (img.w !== t.w || img.h !== t.h) fails.push(`${id}: ${img.w}x${img.h}, should be ${t.w}x${t.h}`);
    if (bytes > t.budget) fails.push(`${id}: ${bytes} bytes, over its ${t.budget}-byte budget`);

    // Luminance per pixel (grey value for multiply tiles; relative luminance for brass).
    const n = img.w * img.h;
    const L = new Float64Array(n);
    for (let i = 0; i < n; i++) L[i] = t.colour ? relLum([img.data[i * 3] / 255, img.data[i * 3 + 1] / 255, img.data[i * 3 + 2] / 255]) : img.data[i] / 255;
    const sorted = Float64Array.from(L).sort();
    const pct = p => sorted[Math.min(n - 1, Math.round(p * (n - 1)))];
    let mean = 0; for (const v of L) mean += v; mean /= n;
    row.L = { min: +sorted[0].toFixed(3), p1: +pct(0.01).toFixed(3), mean: +mean.toFixed(3), p99: +pct(0.99).toFixed(3), max: +sorted[n - 1].toFixed(3) };
    if (t.range) {
      const [lo, hi] = t.range;
      // WebP's lossy encoder can ring a few levels past the baked range at sharp edges: 0.02 of slack below; none above 1.0.
      if (pct(0.005) < lo - 0.02) fails.push(`${id}: 0.5th-percentile luminance ${pct(0.005).toFixed(3)} is below its range floor ${lo}`);
      if (sorted[n - 1] > hi + 1e-9) fails.push(`${id}: brightens (max ${sorted[n - 1].toFixed(3)} > ${hi})`);
    }
    const sm = seam(img);
    row.seam = { x: +sm.x.toFixed(2), y: +sm.y.toFixed(2) };
    if (sm.x > 1.1 || sm.y > 1.1) fails.push(`${id}: seam across the wrap edge (x ${sm.x.toFixed(2)}, y ${sm.y.toFixed(2)}; at most 1.0 is seamless)`);

    // Worst-case contrast over every surface it serves.
    row.contrast = [];
    for (const [surface, text, kind, overlay = 0] of t.on) {
      const need = kind === "reading" ? READ : LABEL;
      const tl = relLum(hex(text));
      let lo = Infinity, hi = -Infinity;
      const base = surface ? hex(surface) : null;
      // Composite only the tile's extremes and percentiles: luminance is monotonic in the grey value for a
      // fixed base, so the darkest and lightest grey give the darkest and lightest result.
      const greys = t.colour ? null : [sorted[0], sorted[n - 1]];
      const samples = t.colour ? [sorted[0], sorted[n - 1]] : greys.map(g => {
        const rgb = base.map(c => c * g).map(c => c + (1 - c) * overlay);
        return relLum(rgb);
      });
      for (const s of samples) { lo = Math.min(lo, s); hi = Math.max(hi, s); }
      const worst = Math.min(ratio(tl, lo), ratio(tl, hi));
      const entry = { surface: surface || "tile", text, kind, overlay, worst: +worst.toFixed(2), need };
      row.contrast.push(entry);
      if (worst < need) fails.push(`${id}: ${text} on ${surface || "the tile"} falls to ${worst.toFixed(2)}:1 (needs ${need}:1 for ${kind})`);
    }
    rows.push(row);
  }
  if (total > TOTAL_MAX) fails.push(`all tiles: ${total} bytes, over the ${TOTAL_MAX}-byte budget`);
  else if (total > TOTAL_GOAL) warns.push(`all tiles: ${total} bytes, over the ${TOTAL_GOAL}-byte goal`);
  return { rows, total, fails, warns };
}

async function main() {
  const r = await check();
  if (process.argv.includes("--json")) { console.log(JSON.stringify(r, null, 2)); process.exit(r.fails.length ? 1 : 0); }
  console.log("tile       size      bytes   budget   L min / mean / max     seam x/y   worst contrast");
  for (const row of r.rows) {
    const worst = row.contrast.reduce((m, c) => (c.worst / c.need < m.worst / m.need ? c : m), row.contrast[0]);
    console.log(`${row.id.padEnd(9)}  ${row.size.padEnd(8)} ${String(row.bytes).padStart(6)}  ${String(row.budget).padStart(6)}   ${row.L.min.toFixed(3)} / ${row.L.mean.toFixed(3)} / ${row.L.max.toFixed(3)}    ${row.seam.x.toFixed(2)}/${row.seam.y.toFixed(2)}   ${worst.worst}:1 (${worst.text} on ${worst.surface}, needs ${worst.need})`);
  }
  console.log(`total      ${r.total} bytes (${(r.total / KB).toFixed(1)} KB; budget ${TOTAL_MAX / KB} KB, goal ${TOTAL_GOAL / KB} KB)`);
  for (const w of r.warns) console.log("warning: " + w);
  if (r.fails.length) { console.error("\nTile gate FAILED:\n- " + r.fails.join("\n- ")); process.exit(1); }
  console.log("Tile gate passed.");
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { check, seam, decode, TILES };
