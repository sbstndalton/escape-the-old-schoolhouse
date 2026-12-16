/* Pure, zero-dependency overworked-teacher automation helpers:
   - Omni Quick Paste parsers for Cards, Quiz, Cipher messages, Timeline ordering, and Sorting slips
     (handles Excel/Google Sheets quoted TSV, pipe-separated, colon-separated, and Q:/A: blocks).
   - Accuracy guardrails: NEVER sets verified: true; ignores any "Verified:" line; never silently guesses decoys.
   - Blank starter room blueprints (structure only, zero fabricated course facts).
   - Look-alike-free collegiate exit-password suggester and deterministic room-story drafter. */

export const stripBom = s => String(s ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
const isVerifiedCell = l => /^\s*verified\s*:/i.test(String(l || "").trim());
const isExtraMark = s => /^[\[(]?\s*(extra|decoy)\s*[\])]?$/i.test(String(s || "").trim());

/* Parse TSV (with RFC-4180 quoted multi-line cells from Excel/Sheets) into { rows, unclosedQuote }. */
export function parseTsv(raw){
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
    } else if (ch === "\t") {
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
    // Unclosed quote: fall back to literal tab/newline splitting so nothing is swallowed.
    const lit = text.split("\n").map(l => l.split("\t").map(c => c.trim())).filter(r => r.some(Boolean));
    return { rows: lit.filter(r => !(r.length === 1 && isVerifiedCell(r[0]))), unclosedQuote: true };
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return { rows: rows.filter(r => !(r.length === 1 && isVerifiedCell(r[0]))), unclosedQuote: false };
}

/* Split a single non-TSV line on | first, otherwise on ": " (never splitting dates like 1859-1952 or 1859–1952). */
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
  if (!text) return { rows: [], warnings: [] };
  const warnings = [];
  if (text.includes("\t")) {
    const t = parseTsv(text);
    if (t.unclosedQuote) warnings.push("Found an unclosed quote mark — treated quotes literally.");
    return { rows: t.rows, warnings };
  }
  return { rows: text.split("\n").map(splitLine).filter(Boolean), warnings };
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
  const { rows, warnings } = parseRows(raw);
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

/* ---------- 2. Quiz questions ---------- */
const CHOICE_RE = /^(\*?)\s*(?:([*-])\s+|([A-Ha-h])[.)]\s+)(.*)$/;
export function parseQuiz(raw){
  const text = stripBom(raw).trim();
  if (!text) return { items: [], warnings: [] };
  const items = [], warnings = [];

  // Block Q:/A: or multiple-choice format (supports Word "1. Question" + "A) / *C)" as well as "- / *")
  const lines = text.split("\n");
  const hasBlocks = !text.includes("\t") && (
    lines.some(l => /^\s*q\d*\s*[:.)]/i.test(l))
    || lines.some(l => /^\s*(?:\*?\s*[A-Ha-h][.)]\s+|\*\s+\S)/.test(l))
    || (lines.some(l => /^\s*-\s+\S/.test(l)) && /\n\s*\n/.test(text))
  );
  if (hasBlocks) {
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
      let hasA = false, starCount = 0;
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
            starCount++;
            if (q.correct < 0) q.correct = q.choices.length;
          }
          q.choices.push(m[4].trim());
        }
        else if ((m = l.match(/^explain\s*:\s*(.*)$/i))) q.explain = m[1].trim();
        else if ((m = l.match(/^source\s*:\s*(.*)$/i))) q.source = m[1].trim();
        else {
          const clean = !q.prompt ? l.replace(/^\d+[.)]\s+/, "").trim() : l;
          q.prompt = q.prompt ? q.prompt + " " + clean : clean;
        }
      });
      if (!q.prompt && !q.choices.length && !hasA) return;
      q.kind = q.choices.length ? "choice" : "short";
      if (q.kind === "short") { q.choices = ["", "", "", ""]; q.correct = 0; }
      if (!q.prompt) warnings.push(`Item ${idx + 1} is missing a question line.`);
      if (q.kind === "short" && !q.answers) warnings.push(`Item ${idx + 1} has no answer yet — you can fill it in after adding.`);
      if (q.kind === "choice" && starCount > 1) warnings.push(`Item ${idx + 1} marked ${starCount} choices with * — kept the first one; please check.`);
      if (q.kind === "choice" && q.correct < 0) { q.correct = 0; warnings.push(`Item ${idx + 1} had no * correct choice marked (defaulted to choice 1 — please check).`); }
      items.push(q);
    });
    return { items, warnings };
  }

  // Row format: TSV (Question \t Answer \t Explain) or line with " | "
  let rows;
  if (text.includes("\t")) {
    const t = parseTsv(text);
    if (t.unclosedQuote) warnings.push("Found an unclosed quote mark — treated quotes literally.");
    rows = t.rows;
  } else {
    rows = text.split("\n").map(l => l.trim()).filter(l => l && !isVerifiedCell(l)).map(l => {
      if (l.includes("|")) {
        const i = l.indexOf("|");
        return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
      }
      const m = l.match(/^([^?]+\?)\s+(.+)$/);
      if (m) return [m[1].trim(), m[2].trim()];
      return [l];
    });
  }
  rows.forEach((rawCols, idx) => {
    const cols = stripVerifiedCols(rawCols, warnings, idx + 1);
    const prompt = (cols[0] || "").replace(/^\d+[.)]\s+/, "").trim(), answers = cols[1] || "", explain = cols[2] || "";
    if (!prompt) return;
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
  let rows;
  if (text.includes("\t")) {
    const t = parseTsv(text);
    if (t.unclosedQuote) warnings.push("Found an unclosed quote mark — treated quotes literally.");
    rows = t.rows;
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
  const { rows, warnings } = parseRows(raw);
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
  const { rows, warnings } = parseRows(raw);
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

/* ---------- 6. Starter blank room blueprints (structure only, zero fabricated facts) ---------- */
export const SHAPES = {
  matching: { label: "5-card matching set (4 clues + 1 decoy slot)", build: () => [
    { term: "", detail: "", icon: "", clue: "", code: "", decoy: false, source: "", verified: false },
    { term: "", detail: "", icon: "", clue: "", code: "", decoy: false, source: "", verified: false },
    { term: "", detail: "", icon: "", clue: "", code: "", decoy: false, source: "", verified: false },
    { term: "", detail: "", icon: "", clue: "", code: "", decoy: false, source: "", verified: false },
    { term: "", detail: "", icon: "", clue: "", code: "", decoy: true, source: "", verified: false }
  ] },
  quiz: { label: "3-question checkpoint (blank slots)", build: () => [0, 1, 2].map(() => ({ prompt: "", kind: "short", answers: "", choices: ["", "", "", ""], correct: 0, explain: "", source: "", verified: false })) },
  ordering: { label: "5-step timeline (blank slots)", build: () => [0, 1, 2, 3, 4].map(() => ({ text: "", label: "", source: "", verified: false })) },
  sorting: { label: "4-slip sort (blank slots)", build: () => [0, 1, 2, 3].map(() => ({ text: "", category: 0, source: "", verified: false })) }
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
    const noun = room.look === "books" ? "books on the shelf" : room.look === "portraits" ? "framed portraits on the wall" : "cards in the drawer";
    return `Review the ${noun}, then match each clue to the right one. Enter the matched codes in clue order on the padlock to move on.`;
  }
  if (t === "quiz") return "Answer every question in the strongbox to unlock the next door. You can check your answers as many times as you need.";
  if (t === "cipher") return "The messages on the desk are in code. Turn the cipher wheel until they read clearly, then enter the answer each message points to.";
  if (t === "ordering") return "Arrange the cards along the timeline in the right order, starting with the earliest at the top, then check the lock.";
  if (t === "sorting") return "Read each observation slip and stamp it with the category it belongs to. Once every slip is sorted, check the lock.";
  return "Read each prompt and choose the response that fits your own perspective best. There are no wrong answers in this room.";
}
