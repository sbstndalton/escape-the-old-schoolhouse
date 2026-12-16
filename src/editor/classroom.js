/* Classroom Automation Engine (pure, zero-dependency, offline & deterministic):
   - canAutoFix(note) & autoFixA11yNote(cfg, note): safe 1-click fixes for common accessibility advisories
     (look-alike characters, ALL-CAPS runs, mouse-only device phrasing). Always resets verified: false on edited items.
   - parseStudyGuideToRooms(raw): deterministic study-guide / lecture-notes parser proposing a structured
     multi-room draft ({ rooms, summary, warnings }) where every single item starts unchecked (verified: false). */

import { stripBom, parseQuiz, parsePairs, suggestFriendlyPassword, draftRoomStory } from "./paste.js";

/* ===================== 1. Safe 1-click Accessibility Auto-Fixes ===================== */
const AUTO_FIX_RULES = new Set(["look-alike", "caps", "device"]);

export function canAutoFix(note){
  return !!(note && typeof note === "object" && AUTO_FIX_RULES.has(note.rule));
}

const LOOK_ALIKE_MAP = { "0": "8", "1": "7", "O": "C", "o": "c", "I": "H", "l": "k" };
const CLEAR_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ".split("");
const CLEAR_DIGITS = "23456789".split("");

function replaceLookAlikes(str){
  return String(str ?? "").replace(/[01OolI]/g, ch => LOOK_ALIKE_MAP[ch] || ch);
}

const PRESERVED_ACRONYMS = new Set([
  "LMS", "PDF", "URL", "HTML", "SCORM", "DNA", "RNA", "USA", "US", "UK", "UN", "EU",
  "BCE", "CE", "AD", "BC", "FAQ", "STEM", "STEAM", "IEP", "ELL", "ESL", "GPA", "SAT",
  "ACT", "IQ", "EQ", "ADHD", "UDL", "APA", "MLA", "DIY", "TV", "AI", "IT", "ID", "OK",
  "NASA", "WHO", "UNESCO", "OECD", "FERPA", "IDEA", "ADA", "NCLB", "ESSA", "ZPD",
  "PBS", "NPR", "BBC", "NYC", "DC", "PR", "QR", "CSV", "TSV", "GIFT"
]);

/* Convert shouting ALL-CAPS runs (>= 4 consecutive uppercase words) into sentence case while keeping short acronyms. */
function fixAllCapsText(input){
  const text = String(input ?? "");
  if (!text) return text;
  // Match a run of uppercase words (allowing single-letter I/A inside a run) that has at least 4 words of length >= 2.
  const RUN_RE = /\b[A-Z]{2,}(?:['’][A-Z]+)?\b(?:[\s,;:!?'’.\-—–]+\b[A-Z]+(?:['’][A-Z]+)?\b){3,}/g;
  return text.replace(RUN_RE, (match, offset) => {
    const tokens = match.match(/[A-Z]+(?:['’][A-Z]+)?|[^A-Z]+/g) || [];
    const multiCount = tokens.filter(t => /^[A-Z]{2,}/.test(t)).length;
    if (multiCount < 4) return match;
    const before = text.slice(0, offset);
    let sentenceStart = !before.trim() || /[.!?\n]\s*$/.test(before);
    return tokens.map(tok => {
      if (!/^[A-Z]/.test(tok)) {
        if (/[.!?\n]/.test(tok)) sentenceStart = true;
        return tok;
      }
      if (tok === "I" || /^I['’][A-Z]+$/.test(tok)) {
        sentenceStart = false;
        return "I" + tok.slice(1).toLowerCase();
      }
      if (PRESERVED_ACRONYMS.has(tok)) {
        sentenceStart = false;
        return tok;
      }
      const lower = tok.toLowerCase();
      const out = sentenceStart ? lower[0].toUpperCase() + lower.slice(1) : lower;
      sentenceStart = false;
      return out;
    }).join("");
  });
}

function matchCase(orig, rep){
  if (!orig || !rep) return rep;
  if (orig === orig.toUpperCase() && /[A-Z]/.test(orig)) return rep.toUpperCase();
  if (orig[0] === orig[0].toUpperCase() && orig[0] !== orig[0].toLowerCase()) {
    return rep[0].toUpperCase() + rep.slice(1);
  }
  return rep;
}

/* Replace mouse/touch-only phrasing with device-neutral words while keeping natural grammar and case. */
function fixDeviceText(input){
  let s = String(input ?? "");
  if (!s) return s;
  const rules = [
    [/\b(?:right|double)[- ]clicking(?:\s+on)?\b/gi, m => matchCase(m, "opening")],
    [/\b(?:right|double)[- ]click(?:\s+on)?\b/gi, m => matchCase(m, "open")],
    [/\bhovering\s+(?:over|on)\b/gi, m => matchCase(m, "selecting")],
    [/\bhover\s+(?:over|on)\b/gi, m => matchCase(m, "select")],
    [/\bclicking\s+on\b/gi, m => matchCase(m, "choosing")],
    [/\bclick\s+on\b/gi, m => matchCase(m, "choose")],
    [/\bclick\s+here\b/gi, m => matchCase(m, "select this")],
    [/\bclicking(\s+(?:the|a|an|each|every|any|here|to|and|or|it|them))\b/gi, (m, rest) => matchCase(m, "choosing") + rest],
    [/\bclick(\s+(?:the|a|an|each|every|any|to|and|or|it|them))\b/gi, (m, rest) => matchCase(m, "choose") + rest],
    [/\btapping\s+on\b/gi, m => matchCase(m, "choosing")],
    [/\btap\s+on\b/gi, m => matchCase(m, "choose")],
    [/\btapping(\s+(?:the|a|an|each|every|any|here|to|it|them))\b/gi, (m, rest) => matchCase(m, "choosing") + rest],
    [/\btap(\s+(?:the|a|an|each|every|any|here|to|it|them))\b/gi, (m, rest) => matchCase(m, "choose") + rest],
    [/\b(?:dragging|swiping)(\s+(?:the|a|an|each|every|it|them|and|to|left|right|up|down))\b/gi, (m, rest) => matchCase(m, "moving") + rest],
    [/\b(?:drag|swipe)(\s+(?:the|a|an|each|every|it|them|and|to|left|right|up|down))\b/gi, (m, rest) => matchCase(m, "move") + rest],
    [/\bwith\s+(?:a|the|your)\s+mouse\b/gi, m => matchCase(m, "using your keyboard or pointer")],
    [/\b(?:your|the)\s+mouse\b/gi, m => matchCase(m, "your keyboard or pointer")]
  ];
  for (const [re, fn] of rules) s = s.replace(re, fn);
  return s;
}

function applyTextTransform(obj, key, transform, itemToUnverify){
  if (!obj || typeof obj[key] !== "string") return false;
  const before = obj[key];
  const after = transform(before);
  if (after === before) return false;
  obj[key] = after;
  if (itemToUnverify && typeof itemToUnverify === "object") itemToUnverify.verified = false;
  return true;
}

export function autoFixA11yNote(cfg, note){
  if (!cfg || typeof cfg !== "object" || !canAutoFix(note)) {
    return { changed: false, summary: "This note needs a manual edit." };
  }
  const rule = note.rule;
  const page = note.page;
  const where = String(note.where || "");

  /* --- Rule 1: look-alike characters (O/0/I/l/1) --- */
  if (rule === "look-alike") {
    if (page === "finish" || /exit password/i.test(where)) {
      cfg.finish = cfg.finish || {};
      const before = String(cfg.finish.exitPassword || "");
      let after = replaceLookAlikes(before);
      if (!after || after.toUpperCase() === "DEWEY1916" || (after === before && /[01OolI]/.test(before))) {
        after = suggestFriendlyPassword([before]);
      }
      if (after === before) {
        return { changed: false, summary: "The exit password has no look-alike characters to swap." };
      }
      cfg.finish.exitPassword = after;
      return { changed: true, summary: `Updated exit password from “${before}” to “${after}” (no look-alike characters).` };
    }
    if (typeof page === "number" && Array.isArray(cfg.rooms) && cfg.rooms[page]) {
      const room = cfg.rooms[page];
      const updates = [];
      if (typeof room.codeWord === "string" && /[01OolI]/.test(room.codeWord)) {
        const before = room.codeWord;
        let after = replaceLookAlikes(before);
        if (after.toUpperCase() === "DEWEY1916") after = after.replace(/D/i, "K");
        if (after !== before) {
          room.codeWord = after;
          updates.push(`code word “${before}” → “${after}”`);
        }
      }
      const cards = Array.isArray(room.cards) ? room.cards : [];
      const used = new Set(cards.map(c => String(c?.code || "").trim().toUpperCase()).filter(Boolean));
      const pool = (room.codeStyle === "numbers" ? CLEAR_DIGITS : CLEAR_LETTERS).filter(ch => !used.has(ch));
      let fixedCards = 0;
      for (const card of cards) {
        if (!card || typeof card.code !== "string" || !/[01OolI]/.test(card.code)) continue;
        const raw = card.code;
        let next = replaceLookAlikes(raw);
        if (next.length === 1 && used.has(next.toUpperCase()) && pool.length) {
          next = pool.shift();
        }
        if (next !== raw) {
          card.code = next;
          card.verified = false;
          used.add(next.toUpperCase());
          fixedCards++;
        }
      }
      if (fixedCards) updates.push(`${fixedCards} card ${fixedCards === 1 ? "code" : "codes"}`);
      if (!updates.length) return { changed: false, summary: "No look-alike lock characters found to swap." };
      return { changed: true, summary: `Swapped look-alike characters in Room ${page + 1} (${updates.join(", ")}).` };
    }
    return { changed: false, summary: "Could not locate the look-alike field." };
  }

  /* --- Rules 2 & 3: caps & device wording --- */
  const transform = rule === "caps" ? fixAllCapsText : fixDeviceText;
  const label = rule === "caps" ? "Converted ALL-CAPS phrasing to sentence case" : "Replaced device-specific wording with accessible phrasing";
  let hits = 0;
  let unverified = 0;

  const edit = (obj, key, item) => {
    const wasVerified = !!(item && item.verified === true);
    if (applyTextTransform(obj, key, transform, item)) {
      hits++;
      if (wasVerified) unverified++;
    }
  };

  if (page === "intro" && cfg.intro) {
    if (/heading/i.test(where)) edit(cfg.intro, "heading");
    else if (/story/i.test(where)) edit(cfg.intro, "story");
    else { edit(cfg.intro, "heading"); edit(cfg.intro, "story"); }
  } else if (page === "finish" && cfg.finish) {
    edit(cfg.finish, "instructions");
    if (!hits) edit(cfg.finish, "certificateLine");
  } else if (typeof page === "number" && Array.isArray(cfg.rooms) && cfg.rooms[page]) {
    const room = cfg.rooms[page];
    const hintM = where.match(/Hint\s+(\d+)/i);
    const cardM = where.match(/Card\s+(\d+)/i);
    const qM = where.match(/Question\s+(\d+)/i);
    const msgM = where.match(/Message\s+(\d+)/i);
    const itemM = where.match(/Item\s+(\d+)/i);
    const pairM = where.match(/Pair\s+(\d+)/i);

    if (/story/i.test(where)) {
      edit(room, "story");
    } else if (/reference/i.test(where)) {
      edit(room, "reference");
    } else if (/passage|manuscript/i.test(where)) {
      edit(room, "passage", room);
      if (Array.isArray(room.decoys)) room.decoys.forEach((_, idx) => edit(room.decoys, idx, room));
    } else if (/decoy/i.test(where) && Array.isArray(room.decoys)) {
      room.decoys.forEach((_, idx) => edit(room.decoys, idx, room));
    } else if (hintM && Array.isArray(room.hints)) {
      edit(room.hints, Number(hintM[1]) - 1);
    } else if (cardM && Array.isArray(room.cards)) {
      const c = room.cards[Number(cardM[1]) - 1];
      if (c) {
        if (/clue/i.test(where)) edit(c, "clue", c);
        else { edit(c, "term", c); edit(c, "clue", c); }
      }
    } else if (qM && Array.isArray(room.questions)) {
      const q = room.questions[Number(qM[1]) - 1];
      if (q) {
        edit(q, "prompt", q);
        if (Array.isArray(q.choices)) q.choices.forEach((_, idx) => edit(q.choices, idx, q));
        if (Array.isArray(q.options)) q.options.forEach(o => edit(o, "text", q));
      }
    } else if (msgM && Array.isArray(room.messages)) {
      const m = room.messages[Number(msgM[1]) - 1];
      if (m) edit(m, "text", m);
    } else if (pairM && Array.isArray(room.pairs)) {
      const p = room.pairs[Number(pairM[1]) - 1];
      if (p) { edit(p, "left", p); edit(p, "right", p); }
    } else if (itemM && Array.isArray(room.items)) {
      const it = room.items[Number(itemM[1]) - 1];
      if (it) edit(it, "text", it);
    }

    // Fallback: if `where` was generic or didn't hit, scan the room safely.
    if (!hits) {
      edit(room, "story");
      edit(room, "reference");
      edit(room, "startLabel");
      edit(room, "endLabel");
      edit(room, "leftHeading");
      edit(room, "rightHeading");
      edit(room, "passage", room.type === "passage" ? room : null);
      if (Array.isArray(room.decoys)) room.decoys.forEach((_, idx) => edit(room.decoys, idx, room.type === "passage" ? room : null));
      if (Array.isArray(room.hints)) room.hints.forEach((_, i) => edit(room.hints, i));
      if (Array.isArray(room.cards)) room.cards.forEach(c => { edit(c, "term", c); edit(c, "clue", c); });
      if (Array.isArray(room.questions)) room.questions.forEach(q => {
        edit(q, "prompt", q);
        if (Array.isArray(q.choices)) q.choices.forEach((_, idx) => edit(q.choices, idx, q));
        if (Array.isArray(q.options)) q.options.forEach(o => edit(o, "text", q));
      });
      if (Array.isArray(room.messages)) room.messages.forEach(m => edit(m, "text", m));
      if (Array.isArray(room.pairs)) room.pairs.forEach(p => { edit(p, "left", p); edit(p, "right", p); });
      if (Array.isArray(room.items)) room.items.forEach(it => edit(it, "text", it));
    }
  }

  if (!hits) return { changed: false, summary: "No matching text needed changing." };
  const suffix = unverified ? ` (${unverified} edited ${unverified === 1 ? "item" : "items"} reset to unchecked.)` : ".";
  return { changed: true, summary: `${label} in ${where || (typeof page === "number" ? `Room ${page + 1}` : String(page))}${suffix}` };
}

/* ===================== 2. Deterministic Study-Guide → Multi-Room Parser ===================== */
const isVerifiedLine = l => /^\s*verified\s*:/i.test(String(l || "").trim());

const BULLET_LEAD_RE = /^(?:[-*•▪▸‣◦–—]\s+|\d+[.)]\s+)/;
const DATE_EXPR = "(?:(?:c\\.?\\s*)?\\d{3,4}(?:\\s*[–—-]\\s*(?:c\\.?\\s*)?\\d{2,4})?(?:\\s*(?:BCE|BC|CE|AD))?|(?:c\\.?\\s*)?\\d{1,4}(?:\\s*[–—-]\\s*\\d{1,4})?\\s*(?:BCE|BC|CE|AD))";
const DATE_LEAD_RE = new RegExp(`^(?:[-*•▪▸‣◦–—]\\s+|\\d+[.)]\\s+)?(?:\\*\\*|__)?(${DATE_EXPR})(?:\\*\\*|__)?\\s*(?:[:|–—-]|\\t)\\s*(.+)$`, "i");
const DATE_TRAIL_RE = new RegExp(`^(?:[-*•▪▸‣◦–—]\\s+|\\d+[.)]\\s+)?(.+?)\\s*\\((${DATE_EXPR})\\)\\s*$`, "i");
const TIMELINE_HEADING_RE = /\b(timeline|chronolog|history|dates?|events?|sequence|order|steps?|process)\b/i;
const SORT_HEADING_RE = /\b(sort|compare|contrast|categor|group|vs\.?|versus|classify|distinguish)\b/i;
const QUIZ_HEADING_RE = /\b(quiz|questions?|review|check|test|exam|practice|q\s*&\s*a)\b/i;
const PAIRS_HEADING_RE = /\b(pairs?|match(?:ing)?\s+the\s+pairs?|pair\s+match)\b/i;
const countClozeTokens = s => {
  const re = /\[\[([^\[\]]+)\]\]/g;
  let m, n = 0;
  while ((m = re.exec(String(s || "")))) {
    if (m[1].split("|").some(x => x.trim())) n++;
  }
  return n;
};

function stripBoldWrap(s){
  return String(s ?? "")
    .trim()
    .replace(/^\*{2}(.+?)\*{2}$/, "$1")
    .replace(/^__(.+?)__$/, "$1")
    .trim();
}

function parseSortYear(label){
  const str = String(label || "");
  const m = str.match(/(\d{1,4})/);
  if (!m) return null;
  const num = Number(m[1]);
  return /\b(?:BCE|BC)\b/i.test(str) ? -num : num;
}

function makeMatchingRoom(title, cards){
  const room = {
    type: "matching",
    title: title || "Key Concepts",
    story: "",
    reference: "",
    look: "cards",
    codeStyle: "letters",
    codeWord: "",
    cluesHeading: "Clues",
    lockLabel: "Lock",
    successMessage: "The lock opens!",
    failMessage: "The lock won't budge. Check each clue again.",
    hintsEnabled: false,
    hints: [],
    cards: cards.map(c => ({ term: c.term, detail: c.detail || "", icon: "", clue: c.clue, code: "", decoy: false, source: "", verified: false }))
  };
  room.story = draftRoomStory(room);
  return room;
}

function makeOrderingRoom(title, items){
  const room = {
    type: "ordering",
    title: title || "Historical Timeline",
    story: "",
    reference: "",
    lockLabel: "Order lock",
    successMessage: "Everything is in order. The lock opens!",
    hintsEnabled: false,
    hints: [],
    items: items.map(it => ({ text: it.text, label: it.label || "", source: "", verified: false }))
  };
  room.story = draftRoomStory(room);
  return room;
}

function makeSortingRoom(title, categories, items){
  const room = {
    type: "sorting",
    title: title || "Compare and Sort",
    story: "",
    reference: "",
    categories: [...categories],
    lockLabel: "Sorting lock",
    successMessage: "All sorted. The lock opens!",
    hintsEnabled: false,
    hints: [],
    items: items.map(it => ({ text: it.text, category: it.category, source: "", verified: false }))
  };
  room.story = draftRoomStory(room);
  return room;
}

function makePairsRoom(title, pairs){
  const room = {
    type: "pairs",
    title: title || "Match the Pairs",
    story: "",
    reference: "",
    leftHeading: "Items",
    rightHeading: "Matches",
    lockLabel: "Pairs lock",
    successMessage: "Every pair is matched. The lock opens!",
    failMessage: "Some pairs don't match yet. Check them again.",
    hintsEnabled: false,
    hints: [],
    pairs: pairs.map(p => ({ left: p.left, right: p.right, source: "", verified: false }))
  };
  room.story = draftRoomStory(room);
  return room;
}

function makePassageRoom(title, passage){
  const room = {
    type: "passage",
    title: title || "Fill-in-the-Blanks Manuscript",
    story: "",
    reference: "",
    passage: String(passage || "").trim(),
    wordBank: true,
    decoys: [],
    source: "",
    verified: false,
    lockLabel: "Manuscript lock",
    successMessage: "The manuscript is complete. The lock opens!",
    failMessage: "Some blanks aren't right yet. Re-read the passage.",
    hintsEnabled: false,
    hints: []
  };
  room.story = draftRoomStory(room);
  return room;
}

const QUIZ_KINDS = new Set(["short", "choice", "truefalse", "multi", "number", "blank"]);
function makeQuizRoom(title, questions){
  const room = {
    type: "quiz",
    title: title || "Review Questions",
    story: "",
    reference: "",
    lockLabel: "Question lock",
    successMessage: "Every answer is right. The lock opens!",
    hintsEnabled: false,
    hints: [],
    questions: questions.map(q => {
      const kind = QUIZ_KINDS.has(q.kind) ? q.kind : "short";
      const out = {
        prompt: q.prompt || "",
        kind,
        answers: q.answers || "",
        choices: Array.isArray(q.choices) ? q.choices : ["", "", "", ""],
        correct: Number.isInteger(q.correct) ? q.correct : 0,
        explain: q.explain || "",
        source: "",
        verified: false
      };
      if (kind === "truefalse") out.tfCorrect = typeof q.tfCorrect === "boolean" ? q.tfCorrect : true;
      else if (kind === "multi") out.correctSet = Array.isArray(q.correctSet) ? [...q.correctSet] : [];
      else if (kind === "number") {
        out.numAnswer = q.numAnswer !== undefined && q.numAnswer !== null ? String(q.numAnswer) : "";
        out.tolerance = typeof q.tolerance === "number" && Number.isFinite(q.tolerance) && q.tolerance >= 0 ? q.tolerance : 0;
        out.unit = String(q.unit || "");
      }
      return out;
    })
  };
  room.story = draftRoomStory(room);
  return room;
}

function isMarkdownHeading(line){
  return /^#{1,4}\s+\S/.test(line);
}

function isPartHeading(line){
  return /^(?:part|section|unit|room|module|chapter|topic)\s+\d+\s*[:.\-–—]\s*\S/i.test(line);
}

function isBoldHeading(line){
  // Standalone bold/underline section heading like "**Timeline**" or "__Key Vocabulary:__" (no trailing definition).
  const m = line.match(/^(?:\*\*([^*\n]{2,60})\*\*|__([^_\n]{2,60})__):?\s*$/);
  if (!m) return false;
  const inner = (m[1] || m[2] || "").trim();
  return !/[:|—–]\s+\S/.test(inner);
}

function isSetextUnderline(line){
  return /^(?:={3,}|-{3,})\s*$/.test(line);
}

function isStandaloneColonHeading(line){
  // e.g. "KEY TERMS:" or "Review Questions:" (short label ending in :, no content after :)
  const clean = stripBoldWrap(line.replace(/:\s*$/, ""));
  return /:\s*$/.test(line) && /^[A-Za-z][A-Za-z0-9 &/(),'-]{1,55}$/.test(clean);
}

function cleanHeading(line){
  return stripBoldWrap(
    line
      .replace(/^#{1,4}\s+/, "")
      .replace(/\s*#+\s*$/, "")
      .replace(/^(?:part|section|unit|room|module|chapter|topic)\s+\d+\s*[:.\-–—]\s*/i, "")
      .replace(/:\s*$/, "")
      .trim()
  ).replace(/:\s*$/, "").trim();
}

function isCategoryListLine(line, preferSort){
  const clean = line.replace(/^(?:[-*•▪▸‣◦–—]\s+)/, "").trim();
  const m = clean.match(/^([^:]{2,50}):\s+(.+)$/);
  if (!m) return null;
  const cat = stripBoldWrap(m[1]), rhs = m[2].trim();
  if (/^(?:q\d*|a|explain|source|verified|note|hint)$/i.test(cat)) return null;
  if (new RegExp(`^${DATE_EXPR}$`, "i").test(cat)) return null;
  const sep = rhs.includes(";") ? ";" : ",";
  if (!rhs.includes(sep)) return null;
  const parts = rhs.split(sep).map(x => x.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  // Sorting items are short phrases, not long prose sentences with periods.
  const avgWords = parts.reduce((s, p) => s + (p.match(/\S+/g) || []).length, 0) / parts.length;
  const maxLen = Math.max(...parts.map(p => p.length));
  const hasSentencePeriod = parts.some(p => /[.!?]\s+\S/.test(p));
  if (hasSentencePeriod || maxLen > 80 || (!preferSort && avgWords > 7)) return null;
  return { category: cat, items: parts };
}

function isQuizLineStart(line){
  if (DATE_LEAD_RE.test(line) || /^\s*c\.\s*\d/i.test(line)) return false;
  return /^\s*q\d*\s*[:.)]\s*/i.test(line)
    || /^\s*\*?\s*[A-Ha-h][.)]\s+\S/.test(line)
    || /^\s*a\s*:\s*/i.test(line)
    || /(?<!\\)\{[\s\S]*?(?:[=~#]|\b(?:T|TRUE|F|FALSE)\b)[\s\S]*?(?<!\\)\}/.test(line)
    || /\[\[[^\[\]]*\S[^\[\]]*\]\]/.test(line);
}

/* Split raw text into headed sections while preserving bulleted category groups inside a section. */
function splitStudySections(lines){
  const sections = [];
  let cur = { title: "", lines: [] };

  const pushCur = () => {
    if (cur.lines.some(l => l.trim())) sections.push(cur);
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    // Setext underline heading ("Timeline\n--------")
    if (trimmed && i + 1 < lines.length && isSetextUnderline(lines[i + 1].trim()) && trimmed.length <= 65 && !/[:|—–]\s+\S/.test(trimmed)) {
      pushCur();
      cur = { title: cleanHeading(trimmed), lines: [] };
      i++;
      continue;
    }
    if (isMarkdownHeading(trimmed) || isPartHeading(trimmed)) {
      pushCur();
      cur = { title: cleanHeading(trimmed), lines: [] };
      continue;
    }
    if (isBoldHeading(trimmed) || isStandaloneColonHeading(trimmed)) {
      // Distinguish a section heading ("Timeline:\n1762: ...") from a bulleted sorting category ("Traditional:\n- Desk rows\nProgressive:\n- Projects").
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      const next = (lines[j] || "").trim();
      const nextIsSimpleBullet = /^[-*•▪▸‣◦]\s+[^:—–]+$/.test(next) && !DATE_LEAD_RE.test(next);
      if (!nextIsSimpleBullet) {
        pushCur();
        cur = { title: cleanHeading(trimmed), lines: [] };
        continue;
      }
    }
    cur.lines.push(raw);
  }
  pushCur();
  return sections;
}

/* Parse a single section into zero or more structured rooms (matching, ordering, sorting, quiz, pairs, passage). */
function parseSection(sec, warnings){
  const heading = sec.title || "";
  const preferTimeline = TIMELINE_HEADING_RE.test(heading);
  const preferSort = SORT_HEADING_RE.test(heading);
  const preferQuiz = QUIZ_HEADING_RE.test(heading);
  const preferPairs = PAIRS_HEADING_RE.test(heading);

  const quizBlocks = [];
  const timelineItems = [];
  const sortGroups = [];
  const glossaryCards = [];
  const pairItems = [];
  const passageTexts = [];

  // Split section into paragraph-level blocks (blank-line separated), also keeping line-level parsing.
  const lines = sec.lines;

  // Pass 0a: Under an explicit "Pairs" / "Match the Pairs" heading, parse directly with parsePairs.
  if (preferPairs) {
    const cleanBody = lines.map(l => l.replace(BULLET_LEAD_RE, "").trim()).filter(Boolean).join("\n");
    const parsed = parsePairs(cleanBody);
    parsed.warnings.forEach(w => warnings.push(w));
    const complete = parsed.items.filter(p => p.left && p.right);
    if (complete.length >= 2) {
      return [makePairsRoom(heading, complete)];
    }
    if (complete.length === 1) {
      warnings.push(`Found only 1 complete pair in “${heading}” — a pairs room needs at least 2 pairs.`);
    }
  }

  // Pass 0b: Outside a Quiz heading, detect paragraphs with 2+ [[...]] cloze tokens as Fill-in-the-blanks manuscripts.
  const consumed = new Set();
  if (!preferQuiz) {
    let i = 0;
    while (i < lines.length) {
      if (!lines[i].trim()) { i++; continue; }
      const idxs = [];
      const buf = [];
      while (i < lines.length && lines[i].trim()) {
        idxs.push(i);
        buf.push(lines[i].trim());
        i++;
      }
      const para = buf.join(" ");
      if (countClozeTokens(para) >= 2 && !/^\s*q\d*\s*[:.)]/i.test(buf[0])) {
        passageTexts.push(para);
        idxs.forEach(k => consumed.add(k));
      }
    }
  }

  // Pass 1: Detect bulleted category blocks inside this section (e.g. "Traditional:\n- item 1\n- item 2\nProgressive:\n- item 3")
  const bulletCats = [];
  for (let i = 0; i < lines.length; i++) {
    if (consumed.has(i)) continue;
    const t = lines[i].trim();
    if (!isStandaloneColonHeading(t) && !isBoldHeading(t)) continue;
    const catName = cleanHeading(t);
    const items = [];
    const idxs = [i];
    let j = i + 1;
    while (j < lines.length) {
      const nt = lines[j].trim();
      if (!nt) { j++; break; }
      if (/^[-*•▪▸‣◦]\s+\S/.test(nt) && !DATE_LEAD_RE.test(nt) && !/^[-*•▪▸‣◦]\s+[^:—–]{1,50}(?::|\s+[—–])\s+/.test(nt)) {
        items.push(nt.replace(/^[-*•▪▸‣◦]\s+/, "").trim());
        idxs.push(j);
        j++;
      } else {
        break;
      }
    }
    if (items.length >= 2) {
      bulletCats.push({ category: catName, items, idxs });
      i = j - 1;
    }
  }
  if (bulletCats.length >= 2 && bulletCats.length <= 4) {
    for (const bc of bulletCats) {
      sortGroups.push({ category: bc.category, items: bc.items });
      bc.idxs.forEach(idx => consumed.add(idx));
    }
  }

  // Pass 2: Extract Q:/A:, multiple-choice, and Moodle GIFT blocks.
  let idx = 0;
  while (idx < lines.length) {
    if (consumed.has(idx)) { idx++; continue; }
    const l = lines[idx].trim();
    if (!l) { idx++; continue; }

    // Look ahead for a quiz block: Q:/A:, GIFT {=..}, or numbered question followed by A)/- /* choices.
    const nextNonEmpty = (() => {
      for (let k = idx + 1; k < lines.length; k++) if (lines[k].trim()) return lines[k].trim();
      return "";
    })();
    const startsNumberedMc = /^\d+[.)]\s+\S/.test(l) && /^\s*(?:\*?\s*[A-Ha-h][.)]\s+|[*-]\s+\S)/.test(nextNonEmpty);
    const startsPlainMc = l.endsWith("?") && /^\s*(?:\*?\s*[A-Ha-h][.)]\s+|\*\s+\S)/.test(nextNonEmpty);
    const startsGift = /(?<!\\)\{/.test(l) && (/[=~#]|\b(?:T|TRUE|F|FALSE)\b/i.test(l) || lines.slice(idx, idx + 8).some(x => /[=~#}]/.test(x)));

    if (isQuizLineStart(l) || startsNumberedMc || startsPlainMc || startsGift) {
      const buf = [lines[idx]];
      consumed.add(idx);
      let j = idx + 1;
      let braceDepth = (l.match(/\{/g) || []).length - (l.match(/\}/g) || []).length;
      while (j < lines.length && !consumed.has(j)) {
        const nl = lines[j].trim();
        if (!nl && braceDepth <= 0) break;
        // Stop before a new dated timeline line or glossary heading if we already have an answer line.
        const hasAns = buf.some(b => /^\s*a\s*:\s*/i.test(b) || /^\s*(?:\*?\s*[A-Ha-h][.)]\s+|\*\s+\S)/.test(b) || /\}/.test(b));
        if (hasAns && braceDepth <= 0 && !/^\s*(?:a|explain|source|q\d*)\s*[:.)]/i.test(nl) && !/^\s*(?:\*?\s*[A-Ha-h][.)]\s+|[*-]\s+\S)/.test(nl) && !/^\d+[.)]\s+\S/.test(nl)) {
          break;
        }
        buf.push(lines[j]);
        consumed.add(j);
        braceDepth += (nl.match(/\{/g) || []).length - (nl.match(/\}/g) || []).length;
        j++;
      }
      quizBlocks.push(buf.join("\n"));
      idx = j;
      continue;
    }
    idx++;
  }

  // Pass 3: Inspect remaining unconsumed lines for timeline, category lists, quiz lines, and glossary pairs.
  const candidateSortLines = [];
  const otherLines = [];
  for (let i = 0; i < lines.length; i++) {
    if (consumed.has(i)) continue;
    const l = lines[i].trim();
    if (!l || isVerifiedLine(l)) continue;

    // Dated timeline line: "1762: Event" or "c. 375 BCE — Event"
    let m;
    if ((m = l.match(DATE_LEAD_RE))) {
      timelineItems.push({ label: m[1].trim(), text: m[2].trim(), year: parseSortYear(m[1]), origIdx: timelineItems.length });
      continue;
    }
    if (preferTimeline && (m = l.match(DATE_TRAIL_RE))) {
      timelineItems.push({ label: m[2].trim(), text: m[1].trim(), year: parseSortYear(m[2]), origIdx: timelineItems.length });
      continue;
    }

    // Inline category list: "Traditional: Desk rows, Timed drills, Lecture notes"
    const catList = isCategoryListLine(l, preferSort);
    if (catList) {
      candidateSortLines.push({ ...catList, rawLine: l });
      continue;
    }

    otherLines.push(l);
  }

  // Promote inline category lines to a sorting room if there are 2–4 categories (or explicitly under a Sort/Compare heading).
  if (candidateSortLines.length >= 2 && candidateSortLines.length <= 4) {
    for (const cs of candidateSortLines) sortGroups.push({ category: cs.category, items: cs.items });
  } else {
    // Otherwise treat them as normal glossary lines so nothing is lost.
    for (const cs of candidateSortLines) otherLines.push(cs.rawLine);
  }

  // Parse remaining lines as quiz lines (under a Quiz heading or with "?" + separator) or Term: Definition glossary cards.
  for (const l of otherLines) {
    const clean = l.replace(BULLET_LEAD_RE, "").trim();
    if (!clean) continue;

    // Question-mark line with pipe/tab/answer (e.g. "Who wrote Emile? | Rousseau")
    if ((preferQuiz || clean.includes("?")) && /^[^?]+\?\s*(?:[|\t:]\s*|\s{2,})(.+)$/.test(clean)) {
      quizBlocks.push(clean);
      continue;
    }

    // Glossary pair: Term | Def, Term\tDef, Term: Def, Term — Def, Term – Def, Term - Def
    let term = "", clue = "";
    if (clean.includes("\t")) {
      const parts = clean.split("\t").map(x => x.trim());
      term = stripBoldWrap(parts[0] || "");
      clue = parts.length >= 3 ? parts[2] : (parts[1] || "");
    } else if (clean.includes("|")) {
      const parts = clean.split("|").map(x => x.trim());
      term = stripBoldWrap(parts[0] || "");
      clue = parts.length >= 3 ? parts[2] : (parts[1] || "");
    } else {
      const colon = clean.match(/^([^:]{1,80}):\s+(.+)$/);
      const emDash = !colon ? clean.match(/^([^—–]{1,80})\s+[—–]\s+(.+)$/) : null;
      const spHyphen = !colon && !emDash ? clean.match(/^([^\n]{2,75})\s+-\s+(.+)$/) : null;
      if (colon) { term = stripBoldWrap(colon[1]); clue = colon[2].trim(); }
      else if (emDash) { term = stripBoldWrap(emDash[1]); clue = emDash[2].trim(); }
      else if (spHyphen) { term = stripBoldWrap(spHyphen[1]); clue = spHyphen[2].trim(); }
    }
    if (term && clue && !/^(?:q\d*|a|explain|source|verified)$/i.test(term)) {
      glossaryCards.push({ term, clue });
    }
  }

  // Assemble rooms from extracted groups.
  const rooms = [];

  if (glossaryCards.length) {
    // Keep at most 8 clues per matching room so the combination padlock stays keyboard/screen-reader friendly.
    const MAX_PER_ROOM = 8;
    const chunks = [];
    for (let i = 0; i < glossaryCards.length; i += MAX_PER_ROOM) {
      chunks.push(glossaryCards.slice(i, i + MAX_PER_ROOM));
    }
    chunks.forEach((chunk, ci) => {
      const baseTitle = heading && !TIMELINE_HEADING_RE.test(heading) && !QUIZ_HEADING_RE.test(heading) && !SORT_HEADING_RE.test(heading)
        ? heading
        : "Key Concepts";
      const title = chunks.length > 1 ? `${baseTitle} (Part ${ci + 1})` : baseTitle;
      rooms.push(makeMatchingRoom(title, chunk));
    });
    if (chunks.length > 1) {
      warnings.push(`Split ${glossaryCards.length} matching terms into ${chunks.length} rooms of up to 8 clues so each padlock stays easy to use.`);
    }
  }

  if (timelineItems.length >= 2) {
    const allHaveYears = timelineItems.every(it => it.year !== null);
    let ordered = [...timelineItems];
    if (allHaveYears) {
      const sorted = [...timelineItems].sort((a, b) => a.year - b.year || a.origIdx - b.origIdx);
      const changedOrder = sorted.some((it, i) => it !== timelineItems[i]);
      if (changedOrder) {
        ordered = sorted;
        warnings.push(`Ordered ${ordered.length} timeline events chronologically by date — double-check the dates before sharing.`);
      }
    }
    const title = heading && TIMELINE_HEADING_RE.test(heading) ? heading : (heading || "Historical Timeline");
    rooms.push(makeOrderingRoom(title, ordered));
  } else if (timelineItems.length === 1) {
    warnings.push(`Found only 1 dated timeline line (“${timelineItems[0].label}”) — a timeline room needs at least 2 events.`);
  }

  if (sortGroups.length >= 2) {
    const capped = sortGroups.slice(0, 4);
    if (sortGroups.length > 4) {
      warnings.push(`Found ${sortGroups.length} sorting categories — kept the first 4 so the stamps stay clear.`);
    }
    const categories = capped.map(g => g.category);
    const items = [];
    capped.forEach((g, ci) => {
      g.items.forEach(text => items.push({ text, category: ci }));
    });
    if (items.length) {
      const title = heading && SORT_HEADING_RE.test(heading) ? heading : (heading || "Compare and Sort");
      rooms.push(makeSortingRoom(title, categories, items));
    }
  }

  if (quizBlocks.length) {
    const allQs = [];
    let skippedNoAns = 0;
    for (const blk of quizBlocks) {
      const parsed = parseQuiz(blk);
      parsed.warnings.forEach(w => warnings.push(w));
      for (const q of parsed.items) {
        if (!q || !String(q.prompt || "").trim()) continue;
        if (q.kind === "choice") {
          const validChoices = (q.choices || []).filter(c => String(c || "").trim());
          if (validChoices.length < 2) { skippedNoAns++; continue; }
          if (!(q.correct >= 0 && q.correct < q.choices.length && String(q.choices[q.correct] || "").trim())) q.correct = 0;
          allQs.push(q);
        } else if (q.kind === "truefalse") {
          if (typeof q.tfCorrect !== "boolean") { skippedNoAns++; continue; }
          allQs.push(q);
        } else if (q.kind === "multi") {
          const choices = Array.isArray(q.choices) ? q.choices : [];
          const validChoices = choices.filter(c => String(c || "").trim());
          const validSet = (Array.isArray(q.correctSet) ? q.correctSet : []).filter(i => Number.isInteger(i) && i >= 0 && i < choices.length && String(choices[i] || "").trim());
          if (validChoices.length < 2 || !validSet.length) { skippedNoAns++; continue; }
          q.correctSet = [...new Set(validSet)];
          allQs.push(q);
        } else if (q.kind === "number") {
          if (q.numAnswer === undefined || q.numAnswer === null || !String(q.numAnswer).trim()) { skippedNoAns++; continue; }
          allQs.push(q);
        } else if (q.kind === "blank") {
          if (!/\[\[[^\[\]]*\S[^\[\]]*\]\]/.test(q.prompt)) { skippedNoAns++; continue; }
          allQs.push(q);
        } else {
          if (!String(q.answers || "").split("|").some(a => a.trim())) { skippedNoAns++; continue; }
          allQs.push(q);
        }
      }
    }
    if (skippedNoAns) {
      warnings.push(`Skipped ${skippedNoAns} incomplete ${skippedNoAns === 1 ? "question" : "questions"} with no answer yet so every drafted room is ready to play.`);
    }
    if (allQs.length) {
      const title = heading && QUIZ_HEADING_RE.test(heading) ? heading : (heading || "Review Questions");
      rooms.push(makeQuizRoom(title, allQs));
    }
  }

  if (pairItems.length >= 2) {
    rooms.push(makePairsRoom(heading || "Match the Pairs", pairItems));
  }

  if (passageTexts.length) {
    rooms.push(makePassageRoom(heading || "Fill-in-the-Blanks Manuscript", passageTexts.join("\n\n")));
  }

  return rooms;
}

/* Defense-in-depth invariant: force verified: false on every single item in every proposed room. */
function enforceUnverified(rooms){
  for (const r of rooms) {
    if (r && r.type === "passage") r.verified = false;
    for (const listKey of ["cards", "questions", "items", "messages", "pairs", "profiles"]) {
      if (!Array.isArray(r[listKey])) continue;
      for (const it of r[listKey]) {
        if (it && typeof it === "object") it.verified = false;
      }
    }
  }
  return rooms;
}

export function parseStudyGuideToRooms(raw){
  const text = stripBom(raw).trim();
  if (!text) {
    return {
      rooms: [],
      summary: "Paste a study guide or lecture notes to draft rooms.",
      warnings: []
    };
  }
  const warnings = [];
  const rawLines = text.split("\n");
  const filteredLines = [];
  let ignoredVerified = false;
  for (const l of rawLines) {
    if (isVerifiedLine(l)) { ignoredVerified = true; continue; }
    filteredLines.push(l);
  }
  if (ignoredVerified) {
    warnings.push("Ignored “Verified:” line — all drafted items start unchecked for you to review.");
  }

  const sections = splitStudySections(filteredLines);
  const rooms = [];
  for (const sec of sections) {
    rooms.push(...parseSection(sec, warnings));
  }

  enforceUnverified(rooms);

  if (!rooms.length) {
    return {
      rooms: [],
      summary: "No structured study-guide items found yet. Try Term: definition lines, YYYY: Event timeline lines, Q:/A: questions, or Category: item1, item2 lists.",
      warnings
    };
  }

  let totalItems = 0;
  const byType = new Map();
  for (const r of rooms) {
    byType.set(r.type, (byType.get(r.type) || 0) + 1);
    totalItems += (r.cards?.length || 0) + (r.questions?.length || 0) + (r.items?.length || 0) + (r.messages?.length || 0) + (r.pairs?.length || 0) + (r.type === "passage" ? 1 : 0);
  }
  const breakdown = [...byType.entries()].map(([t, n]) => `${n} ${t}`).join(", ");
  const summary = `Drafted ${rooms.length} ${rooms.length === 1 ? "room" : "rooms"} (${breakdown}) with ${totalItems} unchecked ${totalItems === 1 ? "item" : "items"}.`;
  return { rooms, summary, warnings };
}

/* ===================== 3. Classroom Preset Profiles & UDL Defaults ===================== */
const HINT_ROOM_SET = new Set(["matching", "quiz", "ordering", "sorting", "cipher", "pairs", "passage"]);

export const CLASSROOM_PRESETS = [
  {
    id: "standard",
    name: "Standard classroom",
    summary: "Completion credit, hints on demand after 1 and 3 tries, clock visible.",
    details: "Best for everyday class sessions: students earn full credit on completion, optional hints unlock after 1 and 3 tries, and the pocket-watch timer is visible (with no time limit)."
  },
  {
    id: "supportive",
    name: "Supportive / UDL mode",
    summary: "Hints on in every room, clock hidden by default, completion credit.",
    details: "Designed for lower anxiety and universal access: completion credit, clock starts hidden (students can toggle it anytime), and zero-spoiler starter hints are turned on after 1 and 2 tries."
  },
  {
    id: "review",
    name: "Exam review / accuracy",
    summary: "Accuracy score (−2 wrong try, −5 hint, 50% floor), delayed hints, clock visible.",
    details: "Best for graded exam prep: accuracy scoring rewards careful first attempts, hints unlock after 2 and 4 tries, and the timer starts visible."
  }
];

const ZERO_SPOILER_HINTS = {
  matching: [
    "Look for one defining idea or keyword in each clue, then match it to the right entry before setting the dials.",
    "Start with the clues you feel surest about, jot each matched code in clue order, and skip decoys that no clue describes."
  ],
  quiz: [
    "Re-read each prompt carefully and check your reading notes for the core concept it describes.",
    "Answer the prompts you are surest about first, then use the feedback counter to narrow down any remaining ones."
  ],
  ordering: [
    "Anchor the earliest and latest events first, then arrange the middle steps between them.",
    "Look for cause-and-effect clues — which idea or milestone had to happen before the next one responded to it?"
  ],
  sorting: [
    "Compare the categories side by side and ask which core principle each observation slip illustrates.",
    "Stamp the clearest examples first, then compare any tricky slips against the ones you are sure about."
  ],
  cipher: [
    "Turn the cipher wheel a few steps at a time while watching short everyday words until the text reads naturally.",
    "Once the wheel decodes the first message clearly, every message in the room uses that same wheel setting."
  ],
  pairs: [
    "Start with the pairs you are surest about so fewer unmatched partners remain.",
    "Look for one distinctive clue or keyword in each left item and match it to the best partner on the right."
  ],
  passage: [
    "Read the full sentence before and after each blank to check both meaning and grammar.",
    "Fill the blanks you are most certain of first, then re-read the manuscript to narrow down the rest."
  ]
};

export function applyClassroomPreset(cfg, presetId, { suggestHints } = {}){
  const preset = CLASSROOM_PRESETS.find(p => p.id === presetId) || null;
  if (!cfg || typeof cfg !== "object" || !preset) {
    return { changed: false, preset: null, summary: "Unknown classroom preset." };
  }
  cfg.scoring = (cfg.scoring && typeof cfg.scoring === "object") ? cfg.scoring : {};
  cfg.hintRules = (cfg.hintRules && typeof cfg.hintRules === "object") ? cfg.hintRules : {};
  cfg.classroomPreset = preset.id;

  if (preset.id === "standard") {
    cfg.scoring.mode = "completion";
    cfg.hintRules.first = 1;
    cfg.hintRules.second = 3;
    cfg.defaults = { clockHidden: false };
    return {
      changed: true,
      preset,
      summary: "Applied Standard classroom preset: completion credit, hints after 1 and 3 tries, and clock visible."
    };
  }

  if (preset.id === "supportive") {
    cfg.scoring.mode = "completion";
    cfg.hintRules.first = 1;
    cfg.hintRules.second = 2;
    cfg.defaults = { clockHidden: true };
    let enabledRooms = 0;
    let filledSlots = 0;
    for (const room of (Array.isArray(cfg.rooms) ? cfg.rooms : [])) {
      if (!room || !HINT_ROOM_SET.has(room.type)) continue;
      room.hintsEnabled = true;
      enabledRooms++;
      const existing = Array.isArray(room.hints) ? room.hints.slice(0, 2) : [];
      while (existing.length < 2) existing.push("");
      const custom = typeof suggestHints === "function" ? suggestHints(room) : null;
      const fallback = ZERO_SPOILER_HINTS[room.type] || ZERO_SPOILER_HINTS.quiz;
      for (let i = 0; i < 2; i++) {
        if (!String(existing[i] || "").trim()) {
          const cand = Array.isArray(custom) && String(custom[i] || "").trim() ? String(custom[i]).trim() : fallback[i];
          if (cand) { existing[i] = cand; filledSlots++; }
        }
      }
      room.hints = existing;
    }
    const hintNote = enabledRooms
      ? ` Hints enabled in ${enabledRooms} ${enabledRooms === 1 ? "room" : "rooms"}${filledSlots ? ` (${filledSlots} starter ${filledSlots === 1 ? "nudge" : "nudges"} added to blank slots)` : ""}.`
      : "";
    return {
      changed: true,
      preset,
      summary: `Applied Supportive / UDL mode: completion credit, clock hidden by default (students can toggle it anytime).${hintNote}`
    };
  }

  // preset.id === "review"
  cfg.scoring.mode = "deductions";
  cfg.scoring.hintPenalty = 5;
  cfg.scoring.wrongPenalty = 2;
  cfg.scoring.minScore = 50;
  cfg.hintRules.first = 2;
  cfg.hintRules.second = 4;
  cfg.defaults = { clockHidden: false };
  return {
    changed: true,
    preset,
    summary: "Applied Exam review / accuracy preset: −2 per wrong try, −5 per hint (50% floor), hints after 2 and 4 tries."
  };
}

/* ===================== 4. Global Search & Jump-to-Unchecked Engine ===================== */
function makeExcerpt(text, terms){
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const MAX = 115;
  if (clean.length <= MAX) return clean;
  if (terms && terms.length) {
    const low = clean.toLowerCase();
    const pos = low.indexOf(terms[0]);
    if (pos > 32) {
      const start = Math.max(0, pos - 28);
      const slice = clean.slice(start, start + MAX);
      return "…" + slice + (start + MAX < clean.length ? "…" : "");
    }
  }
  return clean.slice(0, MAX - 1) + "…";
}

function collectSearchEntries(cfg){
  const entries = [];
  if (!cfg || typeof cfg !== "object") return entries;
  const s = v => String(v == null ? "" : v).trim();
  const push = (id, page, tab, where, parts, verified = null) => {
    const joined = parts.map(s).filter(Boolean).join(" · ");
    if (!joined) return;
    entries.push({ id, page, tab, where, text: joined, verified });
  };

  const meta = cfg.meta || {};
  push("settings-meta", "settings", "about", "Settings · Title & course", [meta.title, meta.course, meta.codePrefix, meta.learningOutcome]);

  const intro = cfg.intro || {};
  push("intro-text", "intro", "intro", "Story & intro", [intro.heading, intro.story]);

  const finish = cfg.finish || {};
  push("finish-cert", "finish", "cert", "Finish & certificate", [finish.exitPassword, finish.certificateLine, finish.instructions]);

  const rooms = Array.isArray(cfg.rooms) ? cfg.rooms : [];
  rooms.forEach((room, r) => {
    if (!room || typeof room !== "object") return;
    const R = `Room ${r + 1}${s(room.title) ? ` (${s(room.title)})` : ""}`;
    push(`r${r}-text`, r, "text", `${R} · Room text`, [room.title, room.story, room.debrief, room.reference, room.lockLabel, room.successMessage, room.failMessage, room.startLabel, room.endLabel]);
    (Array.isArray(room.hints) ? room.hints : []).forEach((h, hi) => {
      push(`r${r}-h${hi}`, r, "hints", `${R} · Hint ${hi + 1}`, [h]);
    });

    if (room.type === "matching") {
      (Array.isArray(room.cards) ? room.cards : []).forEach((c, ci) => {
        if (!c || typeof c !== "object") return;
        push(`r${r}-c${ci}`, r, "items", `${R} · Card ${ci + 1}${s(c.term) ? ` (${s(c.term)})` : ""}`, [c.term, c.detail, c.clue, c.code, c.source], c.verified === true);
      });
    } else if (room.type === "quiz") {
      (Array.isArray(room.questions) ? room.questions : []).forEach((q, qi) => {
        if (!q || typeof q !== "object") return;
        const choices = (q.kind === "choice" || q.kind === "multi") && Array.isArray(q.choices) ? q.choices : [];
        const tfText = q.kind === "truefalse" ? (q.tfCorrect === true ? "True" : q.tfCorrect === false ? "False" : "") : "";
        const numParts = q.kind === "number" ? [q.numAnswer, q.unit] : [];
        push(`r${r}-q${qi}`, r, "items", `${R} · Question ${qi + 1}`, [q.prompt, q.answers, tfText, ...choices, ...numParts, q.explain, q.source], q.verified === true);
      });
    } else if (room.type === "ordering") {
      (Array.isArray(room.items) ? room.items : []).forEach((it, ii) => {
        if (!it || typeof it !== "object") return;
        push(`r${r}-o${ii}`, r, "items", `${R} · Event ${ii + 1}`, [it.text, it.label, it.source], it.verified === true);
      });
    } else if (room.type === "sorting") {
      const cats = Array.isArray(room.categories) ? room.categories : [];
      if (cats.some(s)) push(`r${r}-cats`, r, "items", `${R} · Categories`, cats);
      (Array.isArray(room.items) ? room.items : []).forEach((it, ii) => {
        if (!it || typeof it !== "object") return;
        const catName = cats[it.category] || "";
        push(`r${r}-s${ii}`, r, "items", `${R} · Slip ${ii + 1}`, [it.text, catName, it.source], it.verified === true);
      });
    } else if (room.type === "cipher") {
      (Array.isArray(room.messages) ? room.messages : []).forEach((m, mi) => {
        if (!m || typeof m !== "object") return;
        push(`r${r}-m${mi}`, r, "items", `${R} · Message ${mi + 1}`, [m.text, m.answers, m.source], m.verified === true);
      });
    } else if (room.type === "pairs") {
      if (s(room.leftHeading) || s(room.rightHeading)) {
        push(`r${r}-phead`, r, "items", `${R} · Column headings`, [room.leftHeading, room.rightHeading]);
      }
      (Array.isArray(room.pairs) ? room.pairs : []).forEach((p, pi) => {
        if (!p || typeof p !== "object") return;
        push(`r${r}-pr${pi}`, r, "items", `${R} · Pair ${pi + 1}`, [p.left, p.right, p.source], p.verified === true);
      });
    } else if (room.type === "passage") {
      const decoys = Array.isArray(room.decoys) ? room.decoys : [];
      push(`r${r}-pass`, r, "items", `${R} · Manuscript`, [room.passage, ...decoys, room.source], room.verified === true);
    } else if (room.type === "reflection") {
      (Array.isArray(room.profiles) ? room.profiles : []).forEach((p, pi) => {
        if (!p || typeof p !== "object") return;
        push(`r${r}-p${pi}`, r, "profiles", `${R} · Profile ${pi + 1}${s(p.name) ? ` (${s(p.name)})` : ""}`, [p.name, p.who, p.desc, p.next, p.source], p.verified === true);
      });
      (Array.isArray(room.questions) ? room.questions : []).forEach((q, qi) => {
        if (!q || typeof q !== "object") return;
        const opts = Array.isArray(q.options) ? q.options.map(o => o && o.text) : [];
        push(`r${r}-rq${qi}`, r, "questions", `${R} · Question ${qi + 1}`, [q.prompt, ...opts, q.source], q.verified === true);
      });
    }
  });

  return entries;
}

export function searchEscapeRoom(cfg, { query = "", filter = "all", a11yNotes = [] } = {}){
  const terms = String(query || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matchesTerms = (where, text) => {
    if (!terms.length) return true;
    const hay = `${where} ${text}`.toLowerCase();
    return terms.every(t => hay.includes(t));
  };

  if (filter === "a11y") {
    const notes = Array.isArray(a11yNotes) ? a11yNotes : [];
    const results = [];
    notes.forEach((n, idx) => {
      if (!n || typeof n !== "object") return;
      const page = n.page !== undefined ? n.page : (typeof n.room === "number" ? (n.room >= 0 ? n.room : "intro") : "settings");
      const tab = n.tab || "text";
      const where = String(n.where || (typeof page === "number" ? `Room ${page + 1}` : String(page)));
      const body = [n.quote, n.text, n.message].filter(Boolean).join(" — ");
      if (!matchesTerms(where, body)) return;
      results.push({
        id: `a11y-${idx}`,
        page,
        tab,
        where,
        excerpt: makeExcerpt(body, terms),
        verified: null
      });
    });
    return { matches: results.slice(0, 60), total: results.length };
  }

  const all = collectSearchEntries(cfg);
  const filtered = [];
  for (const e of all) {
    if (filter === "unchecked" && e.verified !== false) continue;
    if (!matchesTerms(e.where, e.text)) continue;
    filtered.push({
      id: e.id,
      page: e.page,
      tab: e.tab,
      where: e.where,
      excerpt: makeExcerpt(e.text, terms),
      verified: e.verified
    });
  }
  return { matches: filtered.slice(0, 60), total: filtered.length };
}

function countRoomUnchecked(room){
  if (!room || typeof room !== "object") return 0;
  let count = 0;
  const checkList = list => {
    if (!Array.isArray(list)) return;
    for (const it of list) if (it && typeof it === "object" && it.verified !== true) count++;
  };
  if (room.type === "matching") checkList(room.cards);
  else if (room.type === "quiz") checkList(room.questions);
  else if (room.type === "ordering" || room.type === "sorting") checkList(room.items);
  else if (room.type === "cipher") checkList(room.messages);
  else if (room.type === "pairs") checkList(room.pairs);
  else if (room.type === "passage") { if (room.verified !== true) count++; }
  else if (room.type === "reflection") { checkList(room.profiles); checkList(room.questions); }
  return count;
}

export function nextUncheckedLocation(cfg, currentSel){
  const rooms = Array.isArray(cfg?.rooms) ? cfg.rooms : [];
  if (!rooms.length) return null;
  const counts = rooms.map(countRoomUnchecked);
  const totalUnchecked = counts.reduce((a, b) => a + b, 0);
  if (totalUnchecked === 0) return null;

  const hasRoomSel = typeof currentSel === "number" && currentSel >= 0 && currentSel < rooms.length;
  const start = hasRoomSel ? (currentSel + 1) % rooms.length : 0;
  for (let step = 0; step < rooms.length; step++) {
    const idx = (start + step) % rooms.length;
    if (counts[idx] > 0) {
      return {
        roomIndex: idx,
        roomTitle: String(rooms[idx]?.title || "").trim() || `Room ${idx + 1}`,
        uncheckedCount: counts[idx],
        totalUnchecked
      };
    }
  }
  return null;
}
