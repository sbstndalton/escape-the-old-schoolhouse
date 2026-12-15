#!/usr/bin/env node
// Enforces hard offline/SCORM output size ceilings after `npm run build`.
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");

const LIMITS = [
  ["index.html", 320 * 1024],
  ["play.html", 800 * 1024],
  ["EscapeRoom_SCORM.zip", 750 * 1024],
  ["editor.html", 1740 * 1024],
  ["guide.html", 260 * 1024],
  ["accessibility.html", 260 * 1024]
];

let bad = 0;
console.log("Output size check:");
for (const [file, maxBytes] of LIMITS) {
  const p = path.join(root, file);
  if (!fs.existsSync(p)) { console.error(`  ✖ missing ${file}`); bad++; continue; }
  const sz = fs.statSync(p).size;
  const kb = (sz / 1024).toFixed(1), maxKb = (maxBytes / 1024).toFixed(0);
  const ok = sz <= maxBytes;
  console.log(`  ${ok ? "✔" : "✖"} ${file.padEnd(22)} ${kb.padStart(7)} KB / ${maxKb} KB`);
  if (!ok) bad++;
}
if (bad) process.exit(1);
