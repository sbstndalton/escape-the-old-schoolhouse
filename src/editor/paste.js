/* Pure, zero-dependency overworked-teacher automation helpers:
   - Omni Quick Paste parsers for Cards, Quiz, Cipher messages, Timeline ordering, and Sorting slips
     (handles Excel/Google Sheets quoted TSV, RFC-4180 CSV, Moodle GIFT, Quizlet, pipe/colon lists, and Word Q:/A: blocks).
   - Accuracy guardrails: NEVER sets verified: true; ignores any "Verified:" line; never silently guesses decoys.
   - Blank starter room blueprints (structure only, zero fabricated course facts).
   - Look-alike-free collegiate exit-password suggester and deterministic room-story drafter. */

export const stripBom = s => String(s ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
const isVerifiedCell = l => /^\s*verified\s*:/i.test(String(l || "").trim());
const isExtraMark = s => /^[\[(]?\s*(extra|decoy)\s*[\])]?$/i.test(String(s || "").trim());

const HEADER_CELL_RE = /^(?:terms?|names?|cards?|words?|concepts?|persons?|thinkers?|details?|dates?|subtitles?|clues?|definitions?|descriptions?|questions?|prompts?|answers?|correct|explain|explanations?|feedback|messages?|secret message|items?|events?|steps?|statements?|slips?|labels?|years?|eras?|categor(?:y|ies)|groups?|stamps?|sources?|notes?|left|right|partners?|match(?:es)?|pairs?)$/i;
function isHeaderRow(cols){
  const filled = (cols || []).map(c => String(c || "").trim()).filter(Boolean);
  return filled.length >= 2 && filled.every(c => HEADER_CELL_RE.test(c));
}

/* Parse delimiter-separated values (TSV or RFC-4180 CSV) with quoted multi-line cells into { rows, unclosedQuote }. */
function parseDelimited(raw, sep){
  const text = stripBom(raw);
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"' && !cell) {
      q = true;
    } else if (ch === sep) {
      row.push(cell.trim()); cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = []; cell = "";
    } else {
      cell += ch;
    }
  }
  if (q) {
    // Unclosed quote: fall back to literal delimiter/newline splitting so nothing is swallowed.
    const lit = text.split("\n").map(l => l.split(sep).map(c => c.trim())).filter(r => r.some(Boolean));
    return { rows: lit.filter(r => !(r.length === 1 && isVerifiedCell(r[0]))), unclosedQuote: true };
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return { rows: rows.filter(r => !(r.length === 1 && isVerifiedCell(r[0]))), unclosedQuote: false };
}

/* Parse TSV (with RFC-4180 quoted multi-line cells from Excel/Sheets) into { rows, unclosedQuote }. */
export function parseTsv(raw){
  return parseDelimited(raw, "\t");
}

/* Parse RFC-4180 CSV (with quoted commas, escaped "", and multi-line cells) into { rows, unclosedQuote }. */
export function parseCsv(raw){
  return parseDelimited(raw, ",");
}

/* ---------- Format detectors ---------- */
const CHOICE_RE = /^(\*?)\s*(?:([*-])\s+(?:[A-Ha-h][.)]\s+)?|([A-Ha-h])[.)]\s+)(.*)$/;

function hasQuizBlocks(text){
  if (!text || text.includes("\t")) return false;
  const lines = text.split("\n");
  return lines.some(l => /^\s*q\d*\s*[:.)]/i.test(l))
    || lines.some(l => !/^\s*c\.\s*\d/i.test(l) && /^\s*(?:\*?\s*[A-Ha-h][.)]\s+|\*\s+\S)/.test(l))
    || (lines.some(l => /^\s*-\s+\S/.test(l)) && /\n\s*\n/.test(text));
}

/* Detect Moodle GIFT quiz syntax (ignoring // comments). */
export function isGift(raw){
  const text = stripBom(raw).trim();
  if (!text || text.includes("\t")) return false;
  const body = text.split("\n").filter(l => !/^\s*\/\//.test(l)).join("\n");
  // Match an unescaped { ... } answer block containing = / ~, True/False, or numeric # answer.
  const re = /(?<!\\)\{([\s\S]*?)(?<!\\)\}/g;
  let m;
  while ((m = re.exec(body))) {
    const inner = m[1].trim();
    if (!inner) continue;
    if (/^(?:T|TRUE|F|FALSE)(?:\s*#[\s\S]*)?$/i.test(inner)) return true;
    if (/^#\s*(?:=\s*)?(?:%[^%]+%\s*)?[+-]?(?:\d+\.?\d*|\.\d+)(?:\s*(?::\s*\d*\.?\d+|\.\.\s*[+-]?(?:\d+\.?\d*|\.\d+)))?(?:\s*#[\s\S]*)?$/.test(inner)) return true;
    if (/(?<!\\)[=~]/.test(inner)) return true;
  }
  return false;
}

function hasClozeBlank(s){
  const str = String(s || "");
  const re = /\[\[([^\[\]]+)\]\]/g;
  let m;
  while ((m = re.exec(str))) {
    if (m[1].split("|").some(x => x.trim())) return true;
  }
  return false;
}

function findPipeOutsideCloze(line){
  let inCloze = false;
  for (let i = 0; i < line.length; i++) {
    if (!inCloze && line[i] === "[" && line[i + 1] === "[") { inCloze = true; i++; continue; }
    if (inCloze && line[i] === "]" && line[i + 1] === "]") { inCloze = false; i++; continue; }
    if (!inCloze && line[i] === "|") return i;
  }
  return -1;
}

const NUM_TOL_RE = /^\s*([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[+-]?\.\d+)\s*(?:±|\+\/-|\+-)\s*(\d*\.?\d+)(?:\s+(.+?))?\s*$/;
function parseNumericAnswerLine(rawAns){
  const m = String(rawAns || "").match(NUM_TOL_RE);
  if (!m) return null;
  const tol = Number(m[2]);
  if (!Number.isFinite(tol) || tol < 0) return null;
  return { numAnswer: m[1].trim(), tolerance: tol, unit: (m[3] || "").trim() };
}

/* Detect RFC-4180 CSV without mangling prose sentences that happen to contain commas. */
export function looksLikeCsv(raw){
  const text = stripBom(raw).trim();
  if (!text || text.includes("\t") || !text.includes(",")) return false;
  if (isGift(text) || hasQuizBlocks(text)) return false;

  const lines = text.split("\n").map(l => l.trim()).filter(l => l && !isVerifiedCell(l));
  if (!lines.length) return false;

  // Quoted CSV fields (e.g. "Dewey, John","1859-1952","Clue") are unambiguous even on 1 line.
  const hasQuotedCsv = /(?:^|\n)\s*"(?:[^"]|"")*"\s*,|,\s*"(?:[^"]|"")*"\s*(?:,|\n|$)/.test(text);
  if (hasQuotedCsv) {
    const parsed = parseCsv(text);
    return parsed.rows.length >= 1 && parsed.rows.some(r => r.length >= 2);
  }

  // Unquoted CSV requires at least 2 lines so a single prose sentence with commas is never split.
  if (lines.length < 2) return false;

  // If lines use "|" before the first comma, treat as pipe-separated (commas belong inside text).
  const pipeFirst = lines.filter(l => {
    const pi = l.indexOf("|"), ci = l.indexOf(",");
    return pi >= 0 && (ci < 0 || pi < ci);
  }).length;
  if (pipeFirst >= Math.ceil(lines.length / 2)) return false;

  // If lines use "Term: definition, with commas", treat as colon-separated, not CSV.
  const colonFirst = lines.filter(l => /^[^,]{1,90}:\s+/.test(l)).length;
  if (colonFirst >= Math.ceil(lines.length / 2)) return false;

  const parsed = parseCsv(text);
  const rows = parsed.rows;
  if (rows.length < 2 || rows.some(r => r.length < 2 || r.length > 8)) return false;

  // Require consistent column count across at least 80% of rows.
  const counts = new Map();
  for (const r of rows) counts.set(r.length, (counts.get(r.length) || 0) + 1);
  let modeCount = 0, modeCols = 0;
  for (const [k, v] of counts) { if (v > modeCount) { modeCount = v; modeCols = k; } }
  if (modeCols < 2 || modeCount / rows.length < 0.8) return false;

  // Guard 2-column unquoted lines against prose sentences with one interior comma
  // (e.g. "Rousseau publishes Emile, arguing that children learn.").
  if (modeCols === 2) {
    const CLAUSE_START_RE = /^(?:who|which|that|where|when|while|and|but|or|yet|so|because|although|though|arguing|claiming|stating|showing|calling|explaining|describing|leading|making|using|including)\b/;
    const proseLike = rows.filter(r => {
      const c0 = r[0] || "", c1 = r[1] || "";
      const words0 = (c0.match(/\S+/g) || []).length;
      if (c0.endsWith("?")) return false;
      return (words0 >= 3 && /^[a-z]/.test(c1) && /[.!]$/.test(c1))
        || (words0 >= 2 && CLAUSE_START_RE.test(c1));
    }).length;
    if (proseLike >= Math.ceil(rows.length / 2)) return false;
  }

  return true;
}

/* Identify the pasted text format for a calm live badge inside Quick Paste. */
export function detectPasteFormat(raw){
  const text = stripBom(raw).trim();
  if (!text) return null;
  if (text.includes("\t")) return { id: "tsv", label: "Detected: Spreadsheet (TSV)" };
  if (isGift(text)) return { id: "gift", label: "Detected: Moodle GIFT" };
  if (looksLikeCsv(text)) return { id: "csv", label: "Detected: CSV file" };
  if (hasQuizBlocks(text)) return { id: "qa", label: "Detected: Word / Q&A list" };
  const lines = text.split("\n").map(l => l.trim()).filter(l => l && !isVerifiedCell(l));
  if (lines.some(hasClozeBlank)) return { id: "cloze", label: "Detected: Fill-in-the-blank list" };
  if (lines.some(l => l.includes("|"))) return { id: "pipe", label: "Detected: Pipe-separated list" };
  if (lines.some(l => /^[^:]{1,90}:\s+/.test(l))) return { id: "colon", label: "Detected: Colon-separated list" };
  return { id: "lines", label: "Detected: Plain line list" };
}

/* Split a single non-TSV/CSV line on | first, otherwise on ": " (never splitting dates like 1859-1952 or 1859–1952). */
function splitLine(line){
  const l = line.trim();
  if (!l || isVerifiedCell(l)) return null;
  if (l.includes("|")) return l.split("|").map(x => x.trim());
  const colon = l.match(/^([^:]{1,90}):\s+(.*)$/);
  if (colon) return [colon[1].trim(), colon[2].trim()];
  return [l];
}

export function parseRows(raw){
  const text = stripBom(raw).trim();
  if (!text) return { rows: [], warnings: [], format: null };
  const warnings = [];
  if (text.includes("\t")) {
    const t = parseTsv(text);
    if (t.unclosedQuote) warnings.push("Found an unclosed quote mark — treated quotes literally.");
    return { rows: t.rows, warnings, format: "tsv" };
  }
  if (looksLikeCsv(text)) {
    const c = parseCsv(text);
    if (c.unclosedQuote) warnings.push("Found an unclosed quote mark — treated quotes literally.");
    return { rows: c.rows, warnings, format: "csv" };
  }
  return { rows: text.split("\n").map(splitLine).filter(Boolean), warnings, format: "lines" };
}

function dropSpreadsheetHeader(rows, format){
  if ((format === "tsv" || format === "csv") && rows.length >= 2 && isHeaderRow(rows[0])) {
    return rows.slice(1);
  }
  return rows;
}

function stripVerifiedCols(cols, warnings, rowNum){
  const kept = [];
  let dropped = false;
  for (const c of cols) {
    if (isVerifiedCell(c)) dropped = true;
    else kept.push(c);
  }
  if (dropped) warnings.push(`Line ${rowNum}: ignored “Verified:” note — pasted items always start unchecked.`);
  return kept;
}

/* ---------- 1. Matching cards ---------- */
export function parseCards(raw, opts = {}){
  const cap = opts.codeStyle === "numbers" ? 9 : 26;
  const existing = opts.existing || 0;
  const seen = new Set((opts.existingTerms || []).map(t => String(t || "").trim().toLowerCase()).filter(Boolean));
  const { rows: rawRows, warnings, format } = parseRows(raw);
  const rows = dropSpreadsheetHeader(rawRows, format);
  const items = [];
  let skippedCap = 0;

  rows.forEach((rawCols, idx) => {
    const cols = stripVerifiedCols(rawCols, warnings, idx + 1);
    if (!cols.length) return;
    if (cols.length > 3 && cols.slice(3).some(Boolean)) {
      warnings.push(`Line ${idx + 1}: had ${cols.length} columns — used the first 3 (Name, Detail, Clue).`);
    }
    let term = cols[0] || "", detail = "", clue = "", decoy = false;
    if (cols.length >= 3) {
      detail = cols[1] || "";
      clue = cols[2] || "";
    } else if (cols.length === 2) {
      clue = cols[1] || "";
    }
    if (isExtraMark(clue)) { clue = ""; decoy = true; }
    else if (/\s*\[(?:extra|decoy)\]\s*$/i.test(term)) { term = term.replace(/\s*\[(?:extra|decoy)\]\s*$/i, "").trim(); clue = ""; decoy = true; }
    else if (/\s*\[(?:extra|decoy)\]\s*$/i.test(clue)) { clue = ""; decoy = true; }
    if (!term) return;

    if (existing + items.length >= cap) { skippedCap++; return; }
    const norm = term.toLowerCase();
    if (seen.has(norm)) warnings.push(`Duplicate card name “${term}” — review or merge after adding.`);
    seen.add(norm);
    items.push({ term, detail, icon: "", clue, code: "", decoy, source: "", verified: false });
  });
  if (skippedCap) warnings.push(`A room with ${opts.codeStyle === "numbers" ? "number" : "letter"} codes holds at most ${cap} cards. ${skippedCap} extra ${skippedCap === 1 ? "line was" : "lines were"} left out.`);
  return { items, warnings };
}

/* ---------- 2. Quiz questions (including Moodle GIFT) ---------- */
function unescapeGift(s){
  return String(s ?? "")
    .replace(/\\n/g, " ")
    .replace(/\\([=~#{}:\[\]])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function splitUnescaped(str, char){
  const out = [];
  let cur = "", esc = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (esc) { cur += "\\" + ch; esc = false; }
    else if (ch === "\\") esc = true;
    else if (ch === char) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  if (esc) cur += "\\";
  out.push(cur);
  return out;
}

function parseGift(text){
  const items = [], warnings = [];
  const rawLines = text.split("\n");
  const chunks = [];
  let cur = [], depth = 0, seenBlock = false, verifiedIgnored = false;

  const flush = () => {
    if (cur.length) { chunks.push(cur.join("\n")); cur = []; depth = 0; seenBlock = false; }
  };

  for (const rawLine of rawLines) {
    const l = rawLine.trim();
    if (/^\/\//.test(l)) {
      if (/verified\s*:/i.test(l)) verifiedIgnored = true;
      continue;
    }
    if (isVerifiedCell(l)) { verifiedIgnored = true; continue; }
    if (!l) {
      if (depth === 0) flush();
      else cur.push("");
      continue;
    }
    if (depth === 0 && seenBlock) {
      flush();
    }
    cur.push(rawLine);
    let esc = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (esc) { esc = false; continue; }
      if (ch === "\\") { esc = true; continue; }
      if (ch === "{") depth++;
      else if (ch === "}" && depth > 0) { depth--; if (depth === 0) seenBlock = true; }
    }
  }
  flush();

  if (verifiedIgnored) warnings.push("Ignored “Verified:” line — pasted items always start unchecked.");

  chunks.forEach((chunk, idx) => {
    // Strip optional ::Title:: and optional [html]/[markdown]/[plain]/[moodle] format tag.
    let work = chunk.trim();
    work = work.replace(/^::(?:\\:|[^:])*::\s*/, "");
    work = work.replace(/^\[(?:html|moodle|plain|markdown)\]\s*/i, "");

    // Locate first unescaped { ... } answer block.
    let openAt = -1, closeAt = -1, esc = false, d = 0;
    for (let i = 0; i < work.length; i++) {
      const ch = work[i];
      if (esc) { esc = false; continue; }
      if (ch === "\\") { esc = true; continue; }
      if (ch === "{") { if (d === 0) openAt = i; d++; }
      else if (ch === "}") { d--; if (d === 0 && openAt >= 0) { closeAt = i; break; } }
    }
    if (openAt < 0 || closeAt < 0) return;

    const before = unescapeGift(work.slice(0, openAt));
    const after = unescapeGift(work.slice(closeAt + 1));
    const prompt = after ? `${before} ______ ${after}`.replace(/\s+/g, " ").trim() : before;
    let body = work.slice(openAt + 1, closeAt).trim();

    // Extract optional general feedback after ####
    let generalExplain = "";
    const genMatch = body.match(/(?:^|[^\\])####([\s\S]*)$/);
    if (genMatch) {
      generalExplain = unescapeGift(genMatch[1]);
      body = body.slice(0, genMatch.index + (genMatch[0].startsWith("#") ? 0 : 1)).trim();
    }

    // True / False: {T}, {TRUE}, {F}, {FALSE} with optional #feedback -> native truefalse
    const tfMatch = body.match(/^(T|TRUE|F|FALSE)(?:\s*#([\s\S]*))?$/i);
    if (tfMatch) {
      const isTrue = /^t/i.test(tfMatch[1]);
      const fbParts = tfMatch[2] ? splitUnescaped(tfMatch[2], "#").map(unescapeGift).filter(Boolean) : [];
      const explain = generalExplain || fbParts[fbParts.length - 1] || "";
      items.push({
        prompt,
        kind: "truefalse",
        tfCorrect: isTrue,
        answers: "",
        choices: ["", "", "", ""],
        correct: 0,
        explain,
        source: "",
        verified: false
      });
      return;
    }

    // Numeric: {#42:2}, {#3.14:0.05}, {#42}, {#10..20} -> native number
    if (body.startsWith("#")) {
      const fbParts = splitUnescaped(body.slice(1).trim(), "#");
      let expr = (fbParts[0] || "").trim();
      const numFb = fbParts.length > 1 ? unescapeGift(fbParts.slice(1).join("#")) : "";
      expr = expr.replace(/^=\s*/, "").replace(/^%(-?\d+(?:\.\d+)?)%\s*/, "").trim();
      let numAnswer = "", tolerance = 0;
      const rangeM = expr.match(/^([+-]?(?:\d+\.?\d*|\.\d+))\s*\.\.\s*([+-]?(?:\d+\.?\d*|\.\d+))$/);
      const tolM = expr.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(?:\s*:\s*(\d*\.?\d+))?$/);
      if (rangeM) {
        const lo = Number(rangeM[1]), hi = Number(rangeM[2]);
        if (Number.isFinite(lo) && Number.isFinite(hi)) {
          numAnswer = String(Number(((lo + hi) / 2).toFixed(10)));
          tolerance = Number((Math.abs(hi - lo) / 2).toFixed(10));
        }
      } else if (tolM) {
        numAnswer = tolM[1];
        tolerance = tolM[2] !== undefined ? Number(tolM[2]) : 0;
      }
      if (numAnswer !== "") {
        const explain = generalExplain || numFb || "";
        items.push({
          prompt,
          kind: "number",
          numAnswer,
          tolerance: Number.isFinite(tolerance) && tolerance >= 0 ? tolerance : 0,
          unit: "",
          answers: "",
          choices: ["", "", "", ""],
          correct: 0,
          explain,
          source: "",
          verified: false
        });
      }
      return;
    }

    // Parse = and ~ answer tokens inside { ... }.
    const tokens = [];
    let curTok = null;
    esc = false;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (esc) { if (curTok) curTok.raw += "\\" + ch; esc = false; continue; }
      if (ch === "\\") { esc = true; continue; }
      if (ch === "=" || ch === "~") {
        if (curTok) tokens.push(curTok);
        curTok = { marker: ch, raw: "" };
      } else if (curTok) {
        curTok.raw += ch;
      }
    }
    if (curTok) tokens.push(curTok);
    if (!tokens.length) return;

    const parsedOpts = tokens.map(tok => {
      const parts = splitUnescaped(tok.raw, "#");
      let val = parts[0] || "";
      const feedback = parts.length > 1 ? unescapeGift(parts.slice(1).join("#")) : "";
      let isCorrect = tok.marker === "=";
      const pct = val.match(/^\s*%(-?\d+(?:\.\d+)?)%\s*/);
      if (pct) {
        if (Number(pct[1]) > 0) isCorrect = true;
        val = val.slice(pct[0].length);
      }
      return { marker: tok.marker, isCorrect, text: unescapeGift(val), feedback };
    }).filter(o => o.text);

    if (!parsedOpts.length) return;

    const hasDistractor = parsedOpts.some(o => o.marker === "~");
    if (hasDistractor) {
      const choices = parsedOpts.map(o => o.text);
      const correctIdxs = parsedOpts.map((o, i) => o.isCorrect ? i : -1).filter(i => i >= 0);
      if (correctIdxs.length >= 2) {
        const explain = generalExplain || parsedOpts[correctIdxs[0]]?.feedback || parsedOpts.find(o => o.feedback)?.feedback || "";
        items.push({ prompt, kind: "multi", answers: "", choices, correct: correctIdxs[0], correctSet: correctIdxs, explain, source: "", verified: false });
      } else {
        const correct = correctIdxs.length ? correctIdxs[0] : 0;
        if (!correctIdxs.length) warnings.push(`GIFT item ${idx + 1} had no = correct choice marked (defaulted to choice 1 — please check).`);
        const explain = generalExplain || parsedOpts[correct]?.feedback || parsedOpts.find(o => o.feedback)?.feedback || "";
        items.push({ prompt, kind: "choice", answers: "", choices, correct, explain, source: "", verified: false });
      }
    } else {
      const answers = parsedOpts.map(o => o.text).join(" | ");
      const explain = generalExplain || parsedOpts.find(o => o.feedback)?.feedback || "";
      items.push({ prompt, kind: "short", answers, choices: ["", "", "", ""], correct: 0, explain, source: "", verified: false });
    }
  });

  return { items, warnings };
}

export function parseQuiz(raw){
  const text = stripBom(raw).trim();
  if (!text) return { items: [], warnings: [] };

  // 1. Moodle GIFT format
  if (isGift(text)) {
    return parseGift(text);
  }

  const items = [], warnings = [];

  // 2. Block Q:/A: or multiple-choice format (supports Word "1. Question" + "A) / *C)" as well as "- / *")
  if (hasQuizBlocks(text)) {
    // Split on blank lines, AND also split consecutive Word numbered questions ("1. ...\nA) ...\n2. ...") with no blank line between them.
    const blocks = [];
    let cur = [], seenAnswer = false;
    for (const rawLine of text.split("\n")) {
      const l = rawLine.trim();
      if (!l) {
        if (cur.length) { blocks.push(cur.join("\n")); cur = []; seenAnswer = false; }
        continue;
      }
      const startsNewQ = seenAnswer && (/^\d+[.)]\s+\S/.test(l) || /^q\d*\s*[:.)]\s*/i.test(l));
      if (startsNewQ) {
        blocks.push(cur.join("\n")); cur = [l]; seenAnswer = false;
      } else {
        cur.push(l);
        if (/^a\s*:\s*/i.test(l) || CHOICE_RE.test(l)) seenAnswer = true;
      }
    }
    if (cur.length) blocks.push(cur.join("\n"));
    blocks.forEach((block, idx) => {
      const q = { prompt: "", kind: "short", answers: "", choices: [], correct: -1, explain: "", source: "", verified: false };
      let hasA = false, unitLine = "", tolLine = "";
      const starIdxs = [];
      block.split("\n").forEach(line => {
        const l = line.trim();
        if (!l) return;
        if (isVerifiedCell(l)) { warnings.push(`Item ${idx + 1}: ignored “Verified:” line — pasted items always start unchecked.`); return; }
        let m;
        if ((m = l.match(/^q\d*\s*[:.)]\s*(.*)$/i))) q.prompt = m[1].trim();
        else if ((m = l.match(/^a\s*:\s*(.*)$/i))) { q.answers = m[1].trim(); hasA = true; }
        else if ((m = l.match(CHOICE_RE))) {
          const isStar = m[1] === "*" || m[2] === "*";
          if (isStar) {
            starIdxs.push(q.choices.length);
            if (q.correct < 0) q.correct = q.choices.length;
          }
          q.choices.push(m[4].trim());
        }
        else if ((m = l.match(/^unit\s*:\s*(.*)$/i))) unitLine = m[1].trim();
        else if ((m = l.match(/^tolerance\s*:\s*(.*)$/i))) tolLine = m[1].trim();
        else if ((m = l.match(/^explain\s*:\s*(.*)$/i))) q.explain = m[1].trim();
        else if ((m = l.match(/^source\s*:\s*(.*)$/i))) q.source = m[1].trim();
        else {
          const clean = !q.prompt ? l.replace(/^\d+[.)]\s+/, "").trim() : l;
          q.prompt = q.prompt ? q.prompt + " " + clean : clean;
        }
      });
      if (!q.prompt && !q.choices.length && !hasA) return;
      const explicitMulti = /\[multi\]|\(select all(?:\s+that\s+apply)?\)/i.test(q.prompt);
      if (/\[multi\]/i.test(q.prompt)) q.prompt = q.prompt.replace(/\s*\[multi\]\s*/gi, " ").trim();

      if (q.choices.length) {
        if (starIdxs.length >= 2 || (explicitMulti && starIdxs.length >= 1)) {
          q.kind = "multi";
          q.correctSet = [...starIdxs];
          q.correct = starIdxs[0];
        } else {
          q.kind = "choice";
          if (q.correct < 0) { q.correct = 0; warnings.push(`Item ${idx + 1} had no * correct choice marked (defaulted to choice 1 — please check).`); }
        }
      } else if (hasClozeBlank(q.prompt)) {
        q.kind = "blank";
        q.choices = ["", "", "", ""];
        q.correct = 0;
        q.answers = "";
      } else if (hasA) {
        const numTol = parseNumericAnswerLine(q.answers);
        if (numTol) {
          q.kind = "number";
          q.numAnswer = numTol.numAnswer;
          q.tolerance = tolLine && Number.isFinite(Number(tolLine)) && Number(tolLine) >= 0 ? Number(tolLine) : numTol.tolerance;
          q.unit = unitLine || numTol.unit;
          q.answers = "";
          q.choices = ["", "", "", ""];
          q.correct = 0;
        } else if ((unitLine || tolLine) && /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$|^[+-]?\.\d+$/.test(q.answers.trim())) {
          q.kind = "number";
          q.numAnswer = q.answers.trim();
          q.tolerance = tolLine && Number.isFinite(Number(tolLine)) && Number(tolLine) >= 0 ? Number(tolLine) : 0;
          q.unit = unitLine;
          q.answers = "";
          q.choices = ["", "", "", ""];
          q.correct = 0;
        } else if (/^(?:true|false)$/i.test(q.answers.trim())) {
          q.kind = "truefalse";
          q.tfCorrect = /^true$/i.test(q.answers.trim());
          q.answers = "";
          q.choices = ["", "", "", ""];
          q.correct = 0;
        } else {
          q.kind = "short";
          q.choices = ["", "", "", ""];
          q.correct = 0;
        }
      } else {
        q.kind = "short";
        q.choices = ["", "", "", ""];
        q.correct = 0;
      }

      if (!q.prompt) warnings.push(`Item ${idx + 1} is missing a question line.`);
      if (q.kind === "short" && !q.answers) warnings.push(`Item ${idx + 1} has no answer yet — you can fill it in after adding.`);
      items.push(q);
    });
    return { items, warnings };
  }

  // 3. Row format: TSV, CSV (Question, Answer, Explain) or line with " | "
  let rows, format = "lines";
  if (text.includes("\t")) {
    const t = parseTsv(text);
    if (t.unclosedQuote) warnings.push("Found an unclosed quote mark — treated quotes literally.");
    rows = t.rows;
    format = "tsv";
  } else if (looksLikeCsv(text)) {
    const c = parseCsv(text);
    if (c.unclosedQuote) warnings.push("Found an unclosed quote mark — treated quotes literally.");
    rows = c.rows;
    format = "csv";
  } else {
    rows = text.split("\n").map(l => l.trim()).filter(l => l && !isVerifiedCell(l)).map(l => {
      if (hasClozeBlank(l)) {
        const outPipe = findPipeOutsideCloze(l);
        return outPipe >= 0 ? [l.slice(0, outPipe).trim(), "", l.slice(outPipe + 1).trim()] : [l];
      }
      if (l.includes("|")) {
        const i = l.indexOf("|");
        return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
      }
      const m = l.match(/^([^?]+\?)\s+(.+)$/);
      if (m) return [m[1].trim(), m[2].trim()];
      return [l];
    });
  }
  rows = dropSpreadsheetHeader(rows, format);
  rows.forEach((rawCols, idx) => {
    const cols = stripVerifiedCols(rawCols, warnings, idx + 1);
    const prompt = (cols[0] || "").replace(/^\d+[.)]\s+/, "").trim(), answers = cols[1] || "", explain = cols[2] || "";
    if (!prompt) return;
    if (hasClozeBlank(prompt)) {
      items.push({ prompt, kind: "blank", answers: "", choices: ["", "", "", ""], correct: 0, explain: explain || "", source: "", verified: false });
      return;
    }
    const numTol = parseNumericAnswerLine(answers);
    if (numTol) {
      items.push({ prompt, kind: "number", numAnswer: numTol.numAnswer, tolerance: numTol.tolerance, unit: numTol.unit, answers: "", choices: ["", "", "", ""], correct: 0, explain, source: "", verified: false });
      return;
    }
    if (/^(?:true|false)$/i.test(answers.trim())) {
      items.push({ prompt, kind: "truefalse", tfCorrect: /^true$/i.test(answers.trim()), answers: "", choices: ["", "", "", ""], correct: 0, explain, source: "", verified: false });
      return;
    }
    if (!answers) warnings.push(`Question ${idx + 1} has no answer yet — you can add one after pasting.`);
    items.push({ prompt, kind: "short", answers, choices: ["", "", "", ""], correct: 0, explain, source: "", verified: false });
  });
  return { items, warnings };
}

/* ---------- 3. Cipher secret messages ---------- */
export function parseMessages(raw){
  const text = stripBom(raw).trim();
  if (!text) return { items: [], warnings: [] };
  const items = [], warnings = [];
  let rows, format = "lines";
  if (text.includes("\t")) {
    const t = parseTsv(text);
    if (t.unclosedQuote) warnings.push("Found an unclosed quote mark — treated quotes literally.");
    rows = t.rows;
    format = "tsv";
  } else if (looksLikeCsv(text)) {
    const c = parseCsv(text);
    if (c.unclosedQuote) warnings.push("Found an unclosed quote mark — treated quotes literally.");
    rows = c.rows;
    format = "csv";
  } else {
    rows = text.split("\n").map(l => l.trim()).filter(l => l && !isVerifiedCell(l)).map(l => {
      if (l.includes("|")) {
        const i = l.indexOf("|");
        return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
      }
      const colon = l.match(/^([^:]{3,140}):\s+(.*)$/);
      if (colon) return [colon[1].trim(), colon[2].trim()];
      return [l];
    });
  }
  rows = dropSpreadsheetHeader(rows, format);
  rows.forEach((rawCols, idx) => {
    const cols = stripVerifiedCols(rawCols, warnings, idx + 1);
    const msg = cols[0] || "", answers = cols[1] || "";
    if (!msg) return;
    if (!/[A-Za-z]/.test(msg)) warnings.push(`Message ${idx + 1} has no A–Z letters to shift.`);
    if (!answers) warnings.push(`Message ${idx + 1} has no answer yet.`);
    items.push({ text: msg, answers, source: "", verified: false });
  });
  return { items, warnings };
}

/* ---------- 4. Timeline ordering items ---------- */
export function parseOrdering(raw){
  const { rows: rawRows, warnings, format } = parseRows(raw);
  const rows = dropSpreadsheetHeader(rawRows, format);
  const items = [];
  rows.forEach((rawCols, idx) => {
    const cols = stripVerifiedCols(rawCols, warnings, idx + 1);
    const text = (cols[0] || "").replace(/^\d+[.)]\s+/, "").trim();
    const label = (cols[1] || "").trim();
    if (!text) return;
    items.push({ text, label, source: "", verified: false });
  });
  return { items, warnings };
}

/* ---------- 5. Sorting slips ---------- */
export function parseSorting(raw, categories = []){
  const { rows: rawRows, warnings, format } = parseRows(raw);
  const rows = dropSpreadsheetHeader(rawRows, format);
  const cats = (categories || []).map(c => String(c || "").trim().toLowerCase());
  const items = [];
  rows.forEach((rawCols, idx) => {
    const cols = stripVerifiedCols(rawCols, warnings, idx + 1);
    const text = (cols[0] || "").trim(), rawCat = (cols[1] || "").trim();
    if (!text) return;
    let cat = -1;
    if (rawCat) {
      const low = rawCat.toLowerCase();
      const num = /^\d+$/.test(low) ? Number(low) - 1 : -1;
      if (num >= 0 && num < cats.length) {
        cat = num;
      } else {
        const exact = cats.findIndex(c => c && c === low);
        if (exact >= 0) {
          cat = exact;
        } else {
          const pref = cats.map((c, j) => (c && (c.startsWith(low) || low.startsWith(c)) ? j : -1)).filter(j => j >= 0);
          if (pref.length === 1) cat = pref[0];
          else if (pref.length > 1) warnings.push(`Line ${idx + 1}: “${rawCat}” matches more than one category — pick one after adding.`);
          else warnings.push(`Line ${idx + 1}: couldn't match category “${rawCat}” — pick one after adding.`);
        }
      }
    }
    items.push({ text, category: cat, source: "", verified: false });
  });
  return { items, warnings };
}

/* ---------- 5b. Match-the-pairs items ---------- */
function splitPairLine(line){
  const l = line.trim();
  if (!l || isVerifiedCell(l)) return null;
  if (l.includes("|")) return l.split("|").map(x => x.trim());
  const arrow = l.match(/^(.+?)\s*(?:->|=>|→)\s*(.+)$/);
  if (arrow) return [arrow[1].trim(), arrow[2].trim()];
  const colon = l.match(/^([^:]{1,90}):\s+(.*)$/);
  if (colon) return [colon[1].trim(), colon[2].trim()];
  return [l];
}

export function parsePairs(raw, opts = {}){
  const text = stripBom(raw).trim();
  if (!text) return { items: [], warnings: [] };
  const warnings = [];
  let rows, format = "lines";
  if (text.includes("\t")) {
    const t = parseTsv(text);
    if (t.unclosedQuote) warnings.push("Found an unclosed quote mark — treated quotes literally.");
    rows = t.rows;
    format = "tsv";
  } else if (looksLikeCsv(text)) {
    const c = parseCsv(text);
    if (c.unclosedQuote) warnings.push("Found an unclosed quote mark — treated quotes literally.");
    rows = c.rows;
    format = "csv";
  } else {
    rows = text.split("\n").map(splitPairLine).filter(Boolean);
  }
  rows = dropSpreadsheetHeader(rows, format);
  const seen = new Set((opts.existingLefts || []).map(x => String(x || "").trim().toLowerCase()).filter(Boolean));
  const items = [];
  rows.forEach((rawCols, idx) => {
    const cols = stripVerifiedCols(rawCols, warnings, idx + 1);
    if (!cols.length) return;
    if (cols.length > 2 && cols.slice(2).some(Boolean)) {
      warnings.push(`Line ${idx + 1}: had ${cols.length} columns — used the first 2 (Left, Right).`);
    }
    const left = (cols[0] || "").replace(/^\d+[.)]\s+/, "").trim();
    const right = (cols[1] || "").trim();
    if (!left) return;
    const norm = left.toLowerCase();
    if (seen.has(norm)) warnings.push(`Duplicate left item “${left}” — review or merge after adding.`);
    seen.add(norm);
    if (!right) warnings.push(`Pair ${idx + 1} (“${left}”) is missing a right partner — you can fill it in after adding.`);
    items.push({ left, right, source: "", verified: false });
  });
  return { items, warnings };
}

/* ---------- 6. Starter blank room blueprints (structure only, zero fabricated facts) ---------- */
const blankCardSlot = (decoy = false) => ({ term: "", detail: "", icon: "", clue: "", code: "", decoy, source: "", verified: false });
const blankQuestionSlot = (kind = "short") => ({
  prompt: "",
  kind,
  answers: "",
  choices: ["", "", "", ""],
  correct: 0,
  ...(kind === "truefalse" ? { tfCorrect: true } : {}),
  ...(kind === "multi" ? { correctSet: [] } : {}),
  ...(kind === "number" ? { numAnswer: "", tolerance: 0, unit: "" } : {}),
  explain: "",
  source: "",
  verified: false
});
const blankOrderSlot = () => ({ text: "", label: "", source: "", verified: false });
const blankSortSlot = (category = 0) => ({ text: "", category, source: "", verified: false });
const blankCipherSlot = () => ({ text: "", answers: "", source: "", verified: false });
const blankPairSlot = () => ({ left: "", right: "", source: "", verified: false });
const blankPassageStarter = () => ({ passage: "", wordBank: true, decoys: ["", ""], source: "", verified: false });

export const SHAPES = {
  matching: {
    label: "5-card matching set (4 clues + 1 decoy slot)",
    build: () => [blankCardSlot(false), blankCardSlot(false), blankCardSlot(false), blankCardSlot(false), blankCardSlot(true)],
    more: [
      {
        id: "vocab-6-2",
        label: "6-term vocab match + 2 decoys",
        build: () => [
          blankCardSlot(false), blankCardSlot(false), blankCardSlot(false),
          blankCardSlot(false), blankCardSlot(false), blankCardSlot(false),
          blankCardSlot(true), blankCardSlot(true)
        ]
      }
    ]
  },
  quiz: {
    label: "Bell-ringer 3-question check (blank slots)",
    build: () => [0, 1, 2].map(() => blankQuestionSlot("short")),
    more: [
      {
        id: "mixed-5",
        label: "5-question mixed check (3 short + 2 multiple choice)",
        build: () => [
          blankQuestionSlot("short"), blankQuestionSlot("short"), blankQuestionSlot("short"),
          blankQuestionSlot("choice"), blankQuestionSlot("choice")
        ]
      },
      {
        id: "mixed-6",
        label: "Mixed question strongbox (6 kinds)",
        build: () => ["short", "choice", "truefalse", "multi", "number", "blank"].map(k => blankQuestionSlot(k))
      }
    ]
  },
  ordering: {
    label: "5-step process / timeline (blank slots)",
    build: () => [0, 1, 2, 3, 4].map(() => blankOrderSlot()),
    more: [
      {
        id: "timeline-7",
        label: "7-event timeline (blank slots)",
        build: () => [0, 1, 2, 3, 4, 5, 6].map(() => blankOrderSlot())
      }
    ]
  },
  sorting: {
    label: "2-column compare & sort (6 blank slips)",
    build: () => [0, 1, 0, 1, 0, 1].map(cat => blankSortSlot(cat)),
    more: [
      {
        id: "quick-4",
        label: "4-slip quick sort (blank slots)",
        build: () => [0, 1, 0, 1].map(cat => blankSortSlot(cat))
      }
    ]
  },
  cipher: {
    label: "3-clue cipher dispatch (blank slots)",
    build: () => [0, 1, 2].map(() => blankCipherSlot()),
    more: []
  },
  pairs: {
    label: "5-pair match set (blank slots)",
    build: () => [0, 1, 2, 3, 4].map(() => blankPairSlot()),
    more: [
      {
        id: "pairs-8",
        label: "8-pair match set (blank slots)",
        build: () => Array.from({ length: 8 }, () => blankPairSlot())
      }
    ]
  },
  passage: {
    label: "Blank manuscript with word bank",
    build: () => blankPassageStarter(),
    more: []
  }
};

/* ---------- 7. Look-alike-free collegiate exit-password suggester (no 0/O/1/I/L) ---------- */
const PW_WORDS = ["CAMPUS", "STUDY", "CHAPTER", "CRAFT", "SPARK", "BADGE", "BENCH", "KEYPAD", "DRAFT", "DESK", "CHARTA", "BEACON", "HARBOR", "SUMMIT", "GARDEN", "MUSEUM", "VOYAGE", "PARADE", "BRIDGE", "CEDAR", "QUARTZ", "ANCHOR"].filter(w => !/[0O1IL]/.test(w));
const PW_DIGITS = "23456789";
let pwCursor = 0;
export function suggestFriendlyPassword(avoid = []){
  const ban = new Set(["DEWEY1916", ...avoid.map(x => String(x || "").trim().toUpperCase())]);
  for (let tries = 0; tries < 60; tries++) {
    const w = PW_WORDS[(pwCursor + tries) % PW_WORDS.length];
    const d1 = PW_DIGITS[(pwCursor * 3 + tries * 5 + 2) % PW_DIGITS.length];
    const d2 = PW_DIGITS[(pwCursor * 7 + tries * 3 + 5) % PW_DIGITS.length];
    const cand = `${w}${d1}${d2}`;
    if (!ban.has(cand)) { pwCursor = (pwCursor + tries + 1) % PW_WORDS.length; return cand; }
  }
  return "STUDY47";
}

/* ---------- 8. Deterministic collegiate room-story drafter ---------- */
export function draftRoomStory(room){
  const t = room?.type || "quiz";
  if (t === "matching") {
    const noun = room.look === "books" ? "books on the shelf"
      : room.look === "portraits" ? "framed portraits on the wall"
      : room.look === "specimens" ? "specimens in the display case"
      : "cards in the drawer";
    return `Review the ${noun}, then match each clue to the right one. Enter the matched codes in clue order on the padlock to move on.`;
  }
  if (t === "quiz") return "Answer every question in the strongbox to unlock the next door. You can check your answers as many times as you need.";
  if (t === "cipher") return "The messages on the desk are in code. Turn the cipher wheel until they read clearly, then enter the answer each message points to.";
  if (t === "ordering") return "Arrange the cards along the timeline in the right order, starting with the earliest at the top, then check the lock.";
  if (t === "sorting") return "Read each observation slip and stamp it with the category it belongs to. Once every slip is sorted, check the lock.";
  if (t === "pairs") return "Match each item on the left to its partner on the right, then check the lock to move on.";
  if (t === "passage") return room.wordBank
    ? "Read the manuscript carefully and fill in each blank using the word bank, then check the lock."
    : "Read the manuscript carefully and fill in every blank, then check the lock.";
  return "Read each prompt and choose the response that fits your own perspective best. There are no wrong answers in this room.";
}
