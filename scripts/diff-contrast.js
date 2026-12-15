#!/usr/bin/env node
// Compares two `node tests/a11y-game.js --report <file>` JSON reports and flags any
// measured contrast drop larger than MAX_DROP (default 0.3).
// Usage: node scripts/diff-contrast.js claude-output/contrast-baseline.json claude-output/contrast-r3.json
const fs = require("fs");

const [aPath, bPath] = process.argv.slice(2);
if (!aPath || !bPath) {
  console.error("Usage: node scripts/diff-contrast.js <before.json> <after.json>");
  process.exit(2);
}
const MAX_DROP = Number(process.env.MAX_CONTRAST_DROP || 0.3);
const A = JSON.parse(fs.readFileSync(aPath, "utf8"));
const B = JSON.parse(fs.readFileSync(bPath, "utf8"));

const flatten = r => {
  const m = new Map();
  for (const [variant, entries] of Object.entries(r.contrast || {})) {
    for (const [label, info] of Object.entries(entries || {})) {
      m.set(`${variant} | ${label}`, info);
    }
  }
  return m;
};

const mA = flatten(A), mB = flatten(B);
const drops = [];
let improved = 0, steady = 0, added = 0;

for (const [k, b] of mB) {
  const a = mA.get(k);
  if (!a) { added++; continue; }
  const vA = Number(a.ratio), vB = Number(b.ratio);
  if (!Number.isFinite(vA) || !Number.isFinite(vB)) continue;
  const delta = vB - vA;
  if (delta < -MAX_DROP) drops.push({ key: k, before: vA, after: vB, delta, kind: b.kind });
  else if (delta > 0.05) improved++;
  else steady++;
}

console.log(`Contrast diff (${aPath} -> ${bPath}): ${mB.size} entries (${improved} improved, ${steady} steady, ${added} new, ${drops.length} drops > ${MAX_DROP})`);
if (drops.length) {
  for (const d of drops.sort((x, y) => x.delta - y.delta)) {
    console.error(`  DROP ${d.delta.toFixed(2)}: ${d.key} (${d.before.toFixed(2)} -> ${d.after.toFixed(2)}, kind=${d.kind || "?"})`);
  }
  process.exit(1);
}
console.log("  ✔ No contrast drop > " + MAX_DROP);
