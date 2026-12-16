#!/usr/bin/env node
// Enforces hard offline/SCORM output size ceilings after `npm run build`.
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");

const MAX_BYTES = 500 * 1024 * 1024;
const LIMITS = [
  ["index.html", MAX_BYTES],
  ["play.html", MAX_BYTES],
  ["EscapeRoom_SCORM.zip", MAX_BYTES],
  ["editor.html", MAX_BYTES],
  ["guide.html", MAX_BYTES],
  ["accessibility.html", MAX_BYTES]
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
