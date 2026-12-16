/* Unit tests for src/editor/paste.js and src/editor/classroom.js (overworked-teacher Quick Paste & classroom automation). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ER = require("../src/shared.js");

function loadEsm(relPath, deps, exportNames){
  let code = fs.readFileSync(path.join(__dirname, relPath), "utf8");
  code = code.replace(/^\s*import\s+[\s\S]*?;\s*$/gm, "");
  code = code.replace(/export\s+const\s+/g, "const ").replace(/export\s+function\s+/g, "function ");
  code += `\nmodule.exports = { ${exportNames.join(", ")} };`;
  const mod = { exports: {} };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, ...deps });
  return mod.exports;
}

const P = loadEsm("../src/editor/paste.js", {}, [
  "stripBom", "parseTsv", "parseCsv", "isGift", "looksLikeCsv", "detectPasteFormat",
  "parseRows", "parseCards", "parseQuiz", "parseMessages", "parseOrdering", "parseSorting", "parsePairs",
  "SHAPES", "suggestFriendlyPassword", "draftRoomStory"
]);

const C = loadEsm("../src/editor/classroom.js", P, [
  "canAutoFix", "autoFixA11yNote", "parseStudyGuideToRooms",
  "CLASSROOM_PRESETS", "applyClassroomPreset", "searchEscapeRoom", "nextUncheckedLocation"
]);

const CHK = loadEsm("../src/editor/check.js", { S: { cfg: { rooms: [] } }, ER }, [
  "a11yCheck", "A11Y_WORDS"
]);

let pass = 0, fail = 0;
function test(name, fn){
  try { fn(); console.log("  ✔", name); pass++; }
  catch (e) { console.error("  ✘", name, "\n   ", e.message); fail++; }
}

console.log("\nQuick Paste & classroom automation unit tests\n");

test("strips UTF-8 BOM and CRLF, handles quoted multi-line Excel TSV", () => {
  const raw = '\uFEFF"John Dewey"\t"1859–1952"\t"Learning by doing.\nLine two."\r\n"Maria Montessori"\t"1870–1952"\t"Prepared environment"\r\n';
  const r = P.parseCards(raw);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].term, "John Dewey");
  assert.equal(r.items[0].detail, "1859–1952");
  assert.equal(r.items[0].clue, "Learning by doing.\nLine two.");
  assert.equal(r.items[0].verified, false);
});

test("never guesses decoys from blank clues; honours explicit [extra] marker", () => {
  const r = P.parseCards("Dewey | Learning by doing\nPlato |\nRousseau | [extra]\nVerified: yes");
  assert.equal(r.items.length, 3);
  assert.equal(r.items[0].decoy, false);
  assert.equal(r.items[1].decoy, false);
  assert.equal(r.items[1].clue, "");
  assert.equal(r.items[2].decoy, true);
  assert.equal(r.items[2].clue, "");
  assert.ok(r.items.every(x => x.verified === false));
});

test("enforces 9-card number cap and 26-card letter cap with clear warnings", () => {
  const lines = Array.from({ length: 12 }, (_, i) => `Term ${i + 1} | Clue ${i + 1}`).join("\n");
  const r = P.parseCards(lines, { codeStyle: "numbers", existing: 2 });
  assert.equal(r.items.length, 7);
  assert.ok(r.warnings.some(w => /at most 9/.test(w)));
});

test("never splits hyphenated or en-dash dates when using colon separator", () => {
  const r = P.parseCards("John Dewey (1859–1952): Pragmatism and democratic classrooms");
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].term, "John Dewey (1859–1952)");
  assert.equal(r.items[0].clue, "Pragmatism and democratic classrooms");
});

test("quiz parser supports Q:/A:, multiple choice with *, Explain:, and ignores Verified: yes", () => {
  const raw = "Q: Who wrote Democracy and Education?\nA: John Dewey | Dewey\nExplain: Published in 1916.\nVerified: yes\n\nQ: Great Books focus?\n- Essentialism\n* Perennialism\nVerified: yes";
  const r = P.parseQuiz(raw);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].kind, "short");
  assert.equal(r.items[0].answers, "John Dewey | Dewey");
  assert.equal(r.items[0].explain, "Published in 1916.");
  assert.equal(r.items[0].verified, false);
  assert.equal(r.items[1].kind, "choice");
  assert.equal(r.items[1].correct, 1);
  assert.equal(r.items[1].verified, false);
});

test("quiz parser supports TSV rows preserving | inside answers", () => {
  const r = P.parseQuiz("Who founded kindergarten?\tFriedrich Froebel | Froebel\tGermany, 1837");
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].answers, "Friedrich Froebel | Froebel");
  assert.equal(r.items[0].explain, "Germany, 1837");
  assert.equal(r.items[0].verified, false);
});

test("ordering strips leading numbers and preserves optional reveal label", () => {
  const r = P.parseOrdering("1. Common School Movement | 1837\n2) Brown v. Board | 1954");
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].text, "Common School Movement");
  assert.equal(r.items[0].label, "1837");
  assert.equal(r.items[1].text, "Brown v. Board");
});

test("sorting matches categories by name or 1-based index and flags unknowns", () => {
  const r = P.parseSorting("Quiet rows | Traditional\nProject work | 2\nMystery item | Unknown", ["Traditional", "Progressive"]);
  assert.equal(r.items.length, 3);
  assert.equal(r.items[0].category, 0);
  assert.equal(r.items[1].category, 1);
  assert.equal(r.items[2].category, -1);
  assert.equal(r.warnings.length, 1);
});

test("suggestFriendlyPassword avoids DEWEY1916 and ambiguous 0/O/1/I/L characters", () => {
  const seen = new Set();
  for (let i = 0; i < 15; i++) {
    const pw = P.suggestFriendlyPassword([...seen]);
    assert.ok(!/[0O1IL]/.test(pw), `ambiguous char in ${pw}`);
    assert.notEqual(pw, "DEWEY1916");
    seen.add(pw);
  }
  assert.equal(seen.size, 15);
});

test("SHAPES blueprints contain only blank unchecked items and draftRoomStory returns calm text", () => {
  assert.equal(P.SHAPES.matching.build().length, 5);
  assert.ok(P.SHAPES.matching.build().every(c => !c.term && !c.clue && c.verified === false));
  assert.ok(P.draftRoomStory({ type: "matching", look: "books" }).includes("books on the shelf"));
  // Check all expanded SHAPES + .more presets have zero fabricated text and verified: false
  for (const [key, shape] of Object.entries(P.SHAPES)) {
    const allPresets = [shape, ...(shape.more || [])];
    for (const preset of allPresets) {
      const built = preset.build();
      if (Array.isArray(built)) {
        assert.ok(built.length >= 3, `${key} preset should create at least 3 slots`);
        assert.ok(built.every(it => it.verified === false), `${key} preset must have verified: false`);
        assert.ok(built.every(it => !it.term && !it.clue && !it.prompt && !it.text && !it.answers && !it.left && !it.right), `${key} preset must have zero fabricated text`);
      } else {
        assert.equal(built.verified, false, `${key} starter must have verified: false`);
        assert.equal(built.passage, "", `${key} starter must have empty passage`);
        assert.ok(Array.isArray(built.decoys) && built.decoys.every(d => d === ""), `${key} starter decoys must be blank`);
      }
    }
  }
  assert.equal(P.SHAPES.cipher.build().length, 3);
  assert.equal(P.SHAPES.pairs.build().length, 5);
  assert.equal(P.SHAPES.passage.build().wordBank, true);
  assert.ok(P.draftRoomStory({ type: "matching", look: "specimens" }).includes("specimens"));
  assert.ok(P.draftRoomStory({ type: "pairs" }).includes("partner on the right"));
  assert.ok(P.draftRoomStory({ type: "passage", wordBank: true }).includes("word bank"));
});

test("Word numbered multiple choice A)/B)/*C) with or without blank lines and multi-select * choices work cleanly", () => {
  const raw = "1. Which theorist coined the Zone of Proximal Development?\nA) Jean Piaget\n*B) Lev Vygotsky\nC) John Dewey\n2. Which two?\n*A) First\n*B) Second";
  const r = P.parseQuiz(raw);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].prompt, "Which theorist coined the Zone of Proximal Development?");
  assert.equal(r.items[0].kind, "choice");
  assert.deepEqual(r.items[0].choices, ["Jean Piaget", "Lev Vygotsky", "John Dewey"]);
  assert.equal(r.items[0].correct, 1);
  assert.equal(r.items[1].prompt, "Which two?");
  assert.equal(r.items[1].kind, "multi");
  assert.deepEqual(r.items[1].choices, ["First", "Second"]);
  assert.deepEqual(r.items[1].correctSet, [0, 1]);
  assert.equal(r.warnings.length, 0);
});

test("strips inline Verified: columns, warns on extra columns, unclosed quotes, and ambiguous sorting prefixes", () => {
  const c = P.parseCards("Dewey | Verified: yes\nMontessori | 1870 | Prepared environment | Extra col");
  assert.equal(c.items[0].clue, "");
  assert.ok(c.warnings.some(w => /ignored “Verified:”/.test(w)));
  assert.ok(c.warnings.some(w => /had 4 columns/.test(w)));

  const q = P.parseCards('"Unclosed\tClue one\nNext\tClue two');
  assert.equal(q.items.length, 2);
  assert.ok(q.warnings.some(w => /unclosed quote/.test(w)));

  const s = P.parseSorting("Group project | P", ["Perennialism", "Progressivism"]);
  assert.equal(s.items[0].category, -1);
  assert.ok(s.warnings.some(w => /matches more than one category/.test(w)));
});

/* ---------- New Feature #8: RFC-4180 CSV, Moodle GIFT, and Format Detection ---------- */
test("RFC-4180 CSV parser handles quoted commas, escaped quotes, multi-line cells, and header rows without mangling prose", () => {
  const csv = '\uFEFFTerm,Detail,Clue\r\n"Dewey, John","1859–1952","Believed in ""learning by doing"", democracy, and inquiry."\r\n"Montessori, Maria","1870–1952","Designed a prepared\nenvironment"\r\n';
  const rawParsed = P.parseCsv(csv);
  assert.equal(rawParsed.rows.length, 3);
  assert.equal(rawParsed.unclosedQuote, false);
  assert.equal(rawParsed.rows[1][0], "Dewey, John");
  assert.equal(rawParsed.rows[1][2], 'Believed in "learning by doing", democracy, and inquiry.');

  const cards = P.parseCards(csv);
  assert.equal(cards.items.length, 2, "header row is skipped cleanly");
  assert.equal(cards.items[0].term, "Dewey, John");
  assert.equal(cards.items[0].detail, "1859–1952");
  assert.equal(cards.items[1].clue, "Designed a prepared\nenvironment");
  assert.ok(cards.items.every(c => c.verified === false));

  // Unquoted quiz CSV preserves "|" inside accepted answers
  const qCsv = "Question,Answer,Explain\nWho wrote Democracy and Education?,John Dewey | Dewey,Published 1916\nWho founded kindergarten?,Friedrich Froebel | Froebel,Germany 1837";
  const q = P.parseQuiz(qCsv);
  assert.equal(q.items.length, 2);
  assert.equal(q.items[0].answers, "John Dewey | Dewey");
  assert.equal(q.items[0].explain, "Published 1916");
  assert.ok(q.items.every(x => x.verified === false));

  // Prose sentences with commas must NOT be split as CSV!
  const prose = "Plato describes philosopher-kings, who rule the ideal city.\nRousseau publishes Emile, arguing that children learn through nature.";
  assert.equal(P.looksLikeCsv(prose), false);
  const ord = P.parseOrdering(prose);
  assert.equal(ord.items.length, 2);
  assert.equal(ord.items[0].text, "Plato describes philosopher-kings, who rule the ideal city.");
  assert.equal(ord.items[0].label, "");

  // Colon-separated lines with commas inside clues must NOT be mangled as CSV
  const colonCommas = "Dewey: Learning, doing, and democracy\nMontessori: Prepared environment, child-sized furniture";
  assert.equal(P.looksLikeCsv(colonCommas), false);
  const cc = P.parseCards(colonCommas);
  assert.equal(cc.items[0].term, "Dewey");
  assert.equal(cc.items[0].clue, "Learning, doing, and democracy");
});

test("parseQuiz natively parses Moodle GIFT (multiple choice, short answer, True/False, fill-in-the-blank, comments, feedback)", () => {
  const gift = `
// Foundations of Education Quiz (Moodle GIFT export)
// Verified: yes
::Great Books:: Which philosophy centers on enduring Great Books? {
  =Perennialism #Enduring works of Western civilization
  ~Essentialism #Focuses on core skills
  ~Progressivism
}

Who wrote Democracy and Education? { =John Dewey =Dewey #Published in 1916 }

::Lab School:: John Dewey opened the Laboratory School in Chicago. {TRUE #Opened in 1896}

Horace Mann led the {=common school =Common School Movement} movement in Massachusetts.
`;
  const r = P.parseQuiz(gift);
  assert.equal(r.items.length, 4);
  assert.equal(r.items[0].prompt, "Which philosophy centers on enduring Great Books?");
  assert.equal(r.items[0].kind, "choice");
  assert.deepEqual(r.items[0].choices, ["Perennialism", "Essentialism", "Progressivism"]);
  assert.equal(r.items[0].correct, 0);
  assert.equal(r.items[0].explain, "Enduring works of Western civilization");

  assert.equal(r.items[1].prompt, "Who wrote Democracy and Education?");
  assert.equal(r.items[1].kind, "short");
  assert.equal(r.items[1].answers, "John Dewey | Dewey");
  assert.equal(r.items[1].explain, "Published in 1916");

  assert.equal(r.items[2].kind, "truefalse");
  assert.equal(r.items[2].tfCorrect, true);
  assert.equal(r.items[2].explain, "Opened in 1896");

  assert.equal(r.items[3].prompt, "Horace Mann led the ______ movement in Massachusetts.");
  assert.equal(r.items[3].kind, "short");
  assert.equal(r.items[3].answers, "common school | Common School Movement");

  assert.ok(r.items.every(x => x.verified === false), "every GIFT question must start verified: false");
  assert.ok(r.warnings.some(w => /Verified:/i.test(w)));
});

test("detectPasteFormat reports accurate live format badges for TSV, CSV, Moodle GIFT, and Word Q&A", () => {
  assert.equal(P.detectPasteFormat(""), null);
  assert.equal(P.detectPasteFormat("Dewey\tLearning by doing").label, "Detected: Spreadsheet (TSV)");
  assert.equal(P.detectPasteFormat("Term,Clue\nDewey,Learning by doing").label, "Detected: CSV file");
  assert.equal(P.detectPasteFormat("::Q1:: Who? { =Dewey ~Plato }").label, "Detected: Moodle GIFT");
  assert.equal(P.detectPasteFormat("Q: Who wrote Emile?\nA: Rousseau").label, "Detected: Word / Q&A list");
  assert.equal(P.detectPasteFormat("Dewey | Learning by doing").label, "Detected: Pipe-separated list");
  assert.equal(P.detectPasteFormat("Dewey: Learning by doing").label, "Detected: Colon-separated list");
});

/* ---------- New Feature #9: Classroom Automation Engine (classroom.js) ---------- */
test("canAutoFix and autoFixA11yNote safely fix look-alike, caps, and device notes while resetting verified: false", () => {
  assert.equal(C.canAutoFix({ rule: "look-alike" }), true);
  assert.equal(C.canAutoFix({ rule: "caps" }), true);
  assert.equal(C.canAutoFix({ rule: "device" }), true);
  assert.equal(C.canAutoFix({ rule: "colour" }), false);
  assert.equal(C.canAutoFix(null), false);

  const cfg = {
    meta: { title: "Demo" },
    intro: { heading: "Welcome", story: "READ EVERY SINGLE CLUE AND UPLOAD YOUR PDF TO THE LMS BEFORE FINISHING." },
    finish: { exitPassword: "BIO01", instructions: "Click on the certificate or right-click to save it." },
    rooms: [
      {
        type: "matching",
        title: "Library",
        story: "Hover over a book, click on the card, drag the clue, or tap on your mouse.",
        codeStyle: "letters",
        codeWord: "O1L0",
        cards: [
          { term: "A", clue: "READ ALL OF THESE WORDS VERY CAREFULLY NOW.", code: "", verified: true },
          { term: "B", clue: "Click on this clue to begin.", code: "", verified: true },
          { term: "C", clue: "Third clue.", code: "", verified: true },
          { term: "D", clue: "Fourth clue.", code: "", verified: true }
        ]
      }
    ]
  };

  // Run real a11yCheck and auto-fix every fixable note
  const notes = CHK.a11yCheck(cfg);
  const fixable = notes.filter(C.canAutoFix);
  assert.ok(fixable.length >= 5, `expected >= 5 fixable notes, got ${fixable.length}`);

  for (const n of fixable) {
    const res = C.autoFixA11yNote(cfg, n);
    assert.equal(res.changed, true, `expected fix for ${n.rule} at ${n.where}`);
    assert.ok(res.summary.length > 5);
  }

  // Verify look-alike password & codeWord have no O/0/I/l/1 and never DEWEY1916
  assert.ok(!/[0O1Il]/.test(cfg.finish.exitPassword), `fixed pw still ambiguous: ${cfg.finish.exitPassword}`);
  assert.notEqual(cfg.finish.exitPassword, "DEWEY1916");
  assert.ok(!/[0O1Il]/.test(cfg.rooms[0].codeWord), `fixed codeWord still ambiguous: ${cfg.rooms[0].codeWord}`);
  assert.equal(cfg.rooms[0].codeWord.length, 4, "matching codeWord preserves clue count");

  // Verify ALL-CAPS sentence case preserved LMS and PDF acronyms
  assert.ok(cfg.intro.story.includes("PDF"), "kept PDF acronym");
  assert.ok(cfg.intro.story.includes("LMS"), "kept LMS acronym");
  assert.ok(cfg.intro.story.startsWith("Read every single clue"), cfg.intro.story);

  // Verify device wording was replaced cleanly
  assert.ok(!/\bclick\b|\bright-click\b|\bhover\b|\bdrag\b|\btap\b|\bmouse\b/i.test(cfg.rooms[0].story), cfg.rooms[0].story);
  assert.ok(!/\bclick\b|\bright-click\b/i.test(cfg.finish.instructions), cfg.finish.instructions);

  // Verify edited gradable items were reset to verified: false, untouched items preserved
  assert.equal(cfg.rooms[0].cards[0].verified, false, "edited card 1 reset to unchecked");
  assert.equal(cfg.rooms[0].cards[1].verified, false, "edited card 2 reset to unchecked");
  assert.equal(cfg.rooms[0].cards[2].verified, true, "untouched card 3 stayed verified");

  // Re-running a11yCheck must report ZERO remaining look-alike, caps, or device notes!
  const remaining = CHK.a11yCheck(cfg).filter(C.canAutoFix);
  assert.deepEqual(remaining, [], `unexpected remaining fixable notes: ${JSON.stringify(remaining)}`);
  assert.deepEqual(ER.validate(cfg), [], "config remains 100% valid after auto-fixes");
});

test("parseStudyGuideToRooms drafts valid multi-room structure with verified: false on every single item", () => {
  const guide = `
# Key Philosophies
Essentialism: Core knowledge and skills taught in an orderly classroom.
Perennialism: Enduring ideas from the Great Books of Western civilization.
Progressivism: Learning by doing through real problems and democratic life.
Verified: yes

## Historical Timeline
1968: Paulo Freire writes Pedagogy of the Oppressed.
c. 375 BCE: Plato describes education in The Republic.
1916: John Dewey publishes Democracy and Education.
1762: Rousseau publishes Emile.

## Compare Classrooms
Traditional: Desk rows, Lecture notes, Timed drills, Unit tests
Progressive: Class garden, Group projects, Student inquiry, Class meetings

## Review Questions
Q: Who opened the first Casa dei Bambini in Rome?
A: Maria Montessori | Montessori
Explain: Opened in 1907.

::Common School:: Who led the common school movement? {
  =Horace Mann #Massachusetts Board of Education, 1837
  ~Mortimer Adler
  ~George Counts
}
`;
  const draft = C.parseStudyGuideToRooms(guide);
  assert.equal(draft.rooms.length, 4);
  assert.deepEqual(draft.rooms.map(r => r.type), ["matching", "ordering", "sorting", "quiz"]);

  // Every room must pass ER.validate
  const errs = ER.validate({ meta: { title: "Study Guide Draft" }, rooms: draft.rooms });
  assert.deepEqual(errs, [], `draft validation errors: ${errs.join("; ")}`);

  // Timeline must be sorted chronologically (375 BCE -> 1762 -> 1916 -> 1968)
  assert.deepEqual(draft.rooms[1].items.map(it => it.label), ["c. 375 BCE", "1762", "1916", "1968"]);

  // Sorting room must have 2 categories and 8 items
  assert.deepEqual(draft.rooms[2].categories, ["Traditional", "Progressive"]);
  assert.equal(draft.rooms[2].items.length, 8);

  // Quiz room must have both Q:/A: and Moodle GIFT questions
  assert.equal(draft.rooms[3].questions.length, 2);
  assert.equal(draft.rooms[3].questions[0].kind, "short");
  assert.equal(draft.rooms[3].questions[1].kind, "choice");
  assert.equal(draft.rooms[3].questions[1].correct, 0);

  // CRITICAL INVARIANT: EVERY item in EVERY room must have verified === false
  const review = ER.reviewItems({ rooms: draft.rooms });
  assert.ok(review.length >= 17, `expected >= 17 items, got ${review.length}`);
  assert.ok(review.every(x => x.item.verified === false), "EVERY parsed item must have verified: false");
  assert.ok(draft.warnings.some(w => /Verified:/i.test(w)));
  assert.match(draft.summary, /Drafted 4 rooms/);

  // Deterministic
  assert.deepEqual(C.parseStudyGuideToRooms(guide), draft);
});

test("parseStudyGuideToRooms splits > 8 matching terms into accessible rooms and supports bulleted sorting categories", () => {
  const tenTerms = Array.from({ length: 10 }, (_, i) => `Concept ${i + 1}: Definition number ${i + 1} for class study.`).join("\n");
  const d1 = C.parseStudyGuideToRooms(tenTerms);
  assert.equal(d1.rooms.length, 2);
  assert.equal(d1.rooms[0].cards.length, 8);
  assert.equal(d1.rooms[1].cards.length, 2);
  assert.ok(ER.reviewItems({ rooms: d1.rooms }).every(x => x.item.verified === false));

  const bulleted = `## Classroom Sorting\nTraditional:\n- Straight rows\n- Timed drills\nProgressive:\n- Hands-on lab\n- Student inquiry`;
  const d2 = C.parseStudyGuideToRooms(bulleted);
  assert.equal(d2.rooms.length, 1);
  assert.equal(d2.rooms[0].type, "sorting");
  assert.deepEqual(d2.rooms[0].categories, ["Traditional", "Progressive"]);
  assert.equal(d2.rooms[0].items.length, 4);
  assert.ok(d2.rooms[0].items.every(it => it.verified === false));
});

/* ---------- New Feature #15: Classroom Presets & UDL Defaults ---------- */
test("CLASSROOM_PRESETS and applyClassroomPreset configure standard, supportive/UDL, and review safely without overwriting teacher hints or verifying items", () => {
  assert.deepEqual(C.CLASSROOM_PRESETS.map(p => p.id), ["standard", "supportive", "review"]);
  assert.ok(C.CLASSROOM_PRESETS.every(p => p.name && p.summary && p.details));

  const sample = JSON.parse(fs.readFileSync(path.join(__dirname, "../content/foundations-of-education.json"), "utf8"));
  // Keep one custom teacher hint in Room 1 slot 0, clear slot 1 and Room 2 hints to verify preservation + blank fill
  sample.rooms[0].hints = ["Teacher custom nudge.", ""];
  sample.rooms[1].hints = [];
  sample.rooms[2].hints = [];
  sample.rooms[3].hints = [];
  sample.rooms[4].hintsEnabled = false;

  const sup = C.applyClassroomPreset(sample, "supportive");
  assert.equal(sup.changed, true);
  assert.equal(sample.classroomPreset, "supportive");
  assert.equal(sample.scoring.mode, "completion");
  assert.deepEqual(sample.hintRules, { first: 1, second: 2 });
  assert.deepEqual(sample.defaults, { clockHidden: true });
  assert.equal(sample.rooms[0].hintsEnabled, true);
  assert.equal(sample.rooms[0].hints[0], "Teacher custom nudge.", "never overwrites teacher-written hint");
  assert.ok(sample.rooms[0].hints[1].length > 15, "fills blank hint slot with starter nudge");
  assert.equal(sample.rooms[1].hintsEnabled, true);
  assert.equal(sample.rooms[1].hints.length, 2);
  assert.equal(sample.rooms[4].hintsEnabled, false, "reflection room never enables hints");

  // Built-in starter hints must pass ER.hintWarnings with zero spoiler flags!
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(ER.hintWarnings(sample.rooms[i]), [], `Room ${i + 1} starter hints must not give away answers`);
  }
  // Must NEVER set verified: true
  assert.ok(ER.reviewItems(sample).every(x => x.item.verified === false));
  assert.deepEqual(ER.validate(sample), []);

  // Custom suggestHints callback is honoured for blank slots
  const withCustom = {
    meta: { title: "Custom" },
    rooms: [{ type: "cipher", title: "Telegraph", story: "Decode.", shift: 3, messages: [{ text: "Hello world.", answers: "world", verified: false }], hints: ["", ""] }]
  };
  C.applyClassroomPreset(withCustom, "supportive", { suggestHints: () => ["Custom nudge 1.", "Custom nudge 2."] });
  assert.deepEqual(withCustom.rooms[0].hints, ["Custom nudge 1.", "Custom nudge 2."]);

  // Review preset
  const rev = C.applyClassroomPreset(sample, "review");
  assert.equal(rev.changed, true);
  assert.equal(sample.classroomPreset, "review");
  assert.equal(sample.scoring.mode, "deductions");
  assert.equal(sample.scoring.hintPenalty, 5);
  assert.equal(sample.scoring.wrongPenalty, 2);
  assert.equal(sample.scoring.minScore, 50);
  assert.deepEqual(sample.hintRules, { first: 2, second: 4 });
  assert.deepEqual(sample.defaults, { clockHidden: false });

  // Standard preset
  const std = C.applyClassroomPreset(sample, "standard");
  assert.equal(std.changed, true);
  assert.equal(sample.classroomPreset, "standard");
  assert.equal(sample.scoring.mode, "completion");
  assert.deepEqual(sample.hintRules, { first: 1, second: 3 });
  assert.deepEqual(sample.defaults, { clockHidden: false });

  // Unknown preset returns changed: false
  assert.equal(C.applyClassroomPreset(sample, "nonsense").changed, false);
});

/* ---------- New Feature #17: Global Search & Jump-to-Unchecked Engine ---------- */
test("searchEscapeRoom searches all sections, supports unchecked and a11y filters, and caps cleanly at 60", () => {
  const sample = JSON.parse(fs.readFileSync(path.join(__dirname, "../content/foundations-of-education.json"), "utf8"));
  // Multi-word search across settings, rooms, cards, timeline, reflection
  const dewey = C.searchEscapeRoom(sample, { query: "Dewey 1916" });
  assert.ok(dewey.matches.length >= 1);
  assert.ok(dewey.matches.some(m => m.page === 1 && /Portrait Gallery/i.test(m.where)));

  const pw = C.searchEscapeRoom(sample, { query: "DEWEY1916" });
  assert.ok(pw.matches.some(m => m.page === "finish" && m.tab === "cert"));

  // Mark every item verified except Room 3 item 0 and verify unchecked filter
  for (const x of ER.reviewItems(sample)) x.item.verified = true;
  sample.rooms[2].items[0].verified = false;
  const unchk = C.searchEscapeRoom(sample, { filter: "unchecked" });
  assert.equal(unchk.total, 1);
  assert.equal(unchk.matches[0].page, 2);
  assert.equal(unchk.matches[0].verified, false);

  // a11y filter surfaces notes accurately (including rooms with hints off)
  const notes = CHK.a11yCheck(sample);
  const a11yRes = C.searchEscapeRoom(sample, { filter: "a11y", a11yNotes: notes });
  assert.equal(a11yRes.total, notes.length);
  assert.ok(a11yRes.matches.length > 0);
  const filteredA11y = C.searchEscapeRoom(sample, { query: "hints", filter: "a11y", a11yNotes: notes });
  assert.ok(filteredA11y.matches.length >= 1 && filteredA11y.matches.every(m => /hints/i.test(m.where + " " + m.excerpt)));

  // 60-match cap with accurate total
  const huge = {
    meta: { title: "Huge" },
    rooms: [{
      type: "quiz",
      title: "Big Quiz",
      questions: Array.from({ length: 80 }, (_, i) => ({ kind: "short", prompt: `Needle question ${i + 1}`, answers: "ans", verified: false }))
    }]
  };
  const capped = C.searchEscapeRoom(huge, { query: "Needle" });
  assert.equal(capped.matches.length, 60);
  assert.equal(capped.total, 80);
});

test("nextUncheckedLocation wraps cleanly around rooms and returns null when everything is verified", () => {
  const cfg = {
    rooms: [
      { type: "quiz", title: "Room A", questions: [{ prompt: "q1", verified: false }] },
      { type: "quiz", title: "Room B", questions: [{ prompt: "q2", verified: true }] },
      { type: "quiz", title: "Room C", questions: [{ prompt: "q3", verified: false }, { prompt: "q4", verified: false }] }
    ]
  };
  assert.deepEqual(C.nextUncheckedLocation(cfg, "settings"), { roomIndex: 0, roomTitle: "Room A", uncheckedCount: 1, totalUnchecked: 3 });
  assert.deepEqual(C.nextUncheckedLocation(cfg, 0), { roomIndex: 2, roomTitle: "Room C", uncheckedCount: 2, totalUnchecked: 3 });
  assert.deepEqual(C.nextUncheckedLocation(cfg, 2), { roomIndex: 0, roomTitle: "Room A", uncheckedCount: 1, totalUnchecked: 3 });

  // Only current room unchecked -> returns current room
  cfg.rooms[0].questions[0].verified = true;
  assert.deepEqual(C.nextUncheckedLocation(cfg, 2), { roomIndex: 2, roomTitle: "Room C", uncheckedCount: 2, totalUnchecked: 2 });

  // All verified -> null
  cfg.rooms[2].questions.forEach(q => { q.verified = true; });
  assert.equal(C.nextUncheckedLocation(cfg, 0), null);
  assert.equal(C.nextUncheckedLocation({ rooms: [] }, 0), null);
});

/* ---------- Macro-Cycle 3: Real-world messy Google Docs / Word / PowerPoint / Markdown study guides ---------- */
test("parseStudyGuideToRooms handles messy bullets (em-dash, en-dash, *, numbered), bold/underline headings, BCE/CE/AD & year ranges, and always passes ER.validate", () => {
  const messy = `
**Key Philosophies**
- **Essentialism** — Core knowledge and basic skills taught in an orderly classroom.
• Progressivism – Learning by doing in a democratic classroom.
* Perennialism: Enduring ideas from the Great Books.
1. Existentialism: Individual freedom and personal meaning.
▪ John Dewey (1859–1952) - Pragmatism and active inquiry.

**Timeline**
- **1896–1904**: John Dewey leads the University of Chicago Laboratory School.
• c. 428–348 BCE — Plato teaches at the Academy in Athens.
* 1907 AD: Maria Montessori opens the first Casa dei Bambini.
1. 65 CE - Quintilian teaches rhetoric in Rome.

Compare Classrooms
------------------
**Traditional:**
• Straight desk rows
• Timed multiplication drills
**Progressive:**
• Community research projects
• Student-designed experiments

### Review Questions
Q: Who wrote Democracy and Education?
A: John Dewey | Dewey
Q: Unfinished question with no answer yet?
`;
  const draft = C.parseStudyGuideToRooms(messy);
  assert.equal(draft.rooms.length, 4);
  assert.deepEqual(draft.rooms.map(r => r.type), ["matching", "ordering", "sorting", "quiz"]);

  // Matching room stripped bullets and bold wrappers cleanly without losing dates in parentheses
  assert.equal(draft.rooms[0].title, "Key Philosophies");
  assert.deepEqual(draft.rooms[0].cards.map(c => c.term), [
    "Essentialism", "Progressivism", "Perennialism", "Existentialism", "John Dewey (1859–1952)"
  ]);

  // Ordering room handled BCE range, CE, year range, and AD sorted chronologically
  assert.equal(draft.rooms[1].title, "Timeline");
  assert.deepEqual(draft.rooms[1].items.map(it => it.label), [
    "c. 428–348 BCE", "65 CE", "1896–1904", "1907 AD"
  ]);

  // Setext heading + bold bulleted categories parsed into sorting room
  assert.equal(draft.rooms[2].title, "Compare Classrooms");
  assert.deepEqual(draft.rooms[2].categories, ["Traditional", "Progressive"]);
  assert.equal(draft.rooms[2].items.length, 4);

  // Incomplete answerless question was skipped with a warning so the quiz room still passes ER.validate
  assert.equal(draft.rooms[3].questions.length, 1);
  assert.ok(draft.warnings.some(w => /incomplete question/i.test(w)));

  // Every proposed room passes ER.validate cleanly, has lockLabel & successMessage, and has verified: false on EVERY item
  assert.deepEqual(ER.validate({ meta: { title: "Messy Notes" }, rooms: draft.rooms }), []);
  assert.ok(draft.rooms.every(r => r.lockLabel && r.successMessage && r.story));
  assert.ok(ER.reviewItems({ rooms: draft.rooms }).every(x => x.item.verified === false));
});

/* ---------- Dynamic Questions Macro-Cycle 1: All 6 quiz kinds in paste.js & classroom.js ---------- */
test("parseQuiz natively parses Moodle GIFT truefalse, numeric {#val:tol}, range {#a..b}, and multi-select ~%50%", () => {
  assert.equal(P.isGift("Earth orbits the Sun. {T}"), true);
  assert.equal(P.isGift("Boiling point in C? {#100:0.5}"), true);
  assert.equal(P.isGift("Approximate pi? {#3.14:0.05}"), true);

  const gift = `
// All dynamic GIFT kinds
Earth is flat. {F #Actually an oblate spheroid.}

::Pi:: Approximate pi to two decimals. {#3.14:0.05 #Close to 3.14159}

::Count:: How many meters? {#42:2}

::Range:: Pick a number between 10 and 20. {#10..20}

::Primes:: Select all prime numbers. {
  ~%50%2
  ~%50%3
  ~%-50%4
  ~%-50%9
}
`;
  const r = P.parseQuiz(gift);
  assert.equal(r.items.length, 5);
  assert.equal(r.items[0].kind, "truefalse");
  assert.equal(r.items[0].tfCorrect, false);
  assert.equal(r.items[0].explain, "Actually an oblate spheroid.");

  assert.equal(r.items[1].kind, "number");
  assert.equal(r.items[1].numAnswer, "3.14");
  assert.equal(r.items[1].tolerance, 0.05);
  assert.equal(r.items[1].explain, "Close to 3.14159");

  assert.equal(r.items[2].kind, "number");
  assert.equal(r.items[2].numAnswer, "42");
  assert.equal(r.items[2].tolerance, 2);

  assert.equal(r.items[3].kind, "number");
  assert.equal(r.items[3].numAnswer, "15");
  assert.equal(r.items[3].tolerance, 5);

  assert.equal(r.items[4].kind, "multi");
  assert.deepEqual(r.items[4].choices, ["2", "3", "4", "9"]);
  assert.deepEqual(r.items[4].correctSet, [0, 1]);

  assert.ok(r.items.every(it => it.verified === false), "every parsed GIFT item starts verified: false");
  assert.deepEqual(ER.validate({ meta: { title: "GIFT" }, rooms: [{ type: "quiz", title: "STEM", questions: r.items }] }), []);
});

test("parseQuiz natively parses Q:/A: numeric (± / +-), truefalse, multi, and [[cloze]] without corrupting | inside blanks", () => {
  const qa = `
Q: Measure the rod length.
A: 42 ± 2 cm
Explain: Within 2 cm of 42.

Q: Approximate gravity.
A: 9.8 +- 0.1 m/s^2

Q: Water freezes at 0 °C at sea level.
A: True

Q: Select all gas giants.
* A) Jupiter
- B) Mars
* C) Saturn
- D) Mercury

Q: [[John Dewey | Dewey]] published [[Democracy and Education]] in [[1916]].
Explain: Landmark text.
`;
  const r = P.parseQuiz(qa);
  assert.equal(r.items.length, 5);
  assert.equal(r.items[0].kind, "number");
  assert.equal(r.items[0].numAnswer, "42");
  assert.equal(r.items[0].tolerance, 2);
  assert.equal(r.items[0].unit, "cm");
  assert.equal(r.items[0].explain, "Within 2 cm of 42.");

  assert.equal(r.items[1].kind, "number");
  assert.equal(r.items[1].numAnswer, "9.8");
  assert.equal(r.items[1].tolerance, 0.1);
  assert.equal(r.items[1].unit, "m/s^2");

  assert.equal(r.items[2].kind, "truefalse");
  assert.equal(r.items[2].tfCorrect, true);

  assert.equal(r.items[3].kind, "multi");
  assert.deepEqual(r.items[3].choices, ["Jupiter", "Mars", "Saturn", "Mercury"]);
  assert.deepEqual(r.items[3].correctSet, [0, 2]);

  assert.equal(r.items[4].kind, "blank");
  assert.equal(r.items[4].prompt, "[[John Dewey | Dewey]] published [[Democracy and Education]] in [[1916]].");
  assert.equal(r.items[4].explain, "Landmark text.");
  assert.ok(r.items.every(it => it.verified === false));
  assert.deepEqual(ER.validate({ meta: { title: "QA" }, rooms: [{ type: "quiz", title: "Mix", questions: r.items }] }), []);

  // Plain-line cloze with | alternatives must NOT split inside [[...]]
  const plainCloze = "[[John Dewey | Dewey]] led the [[Laboratory School | Lab School]] in Chicago.\nThe [[mitochondria]] produces [[ATP]].";
  assert.equal(P.detectPasteFormat(plainCloze).id, "cloze");
  const rc = P.parseQuiz(plainCloze);
  assert.equal(rc.items.length, 2);
  assert.equal(rc.items[0].kind, "blank");
  assert.equal(rc.items[0].prompt, "[[John Dewey | Dewey]] led the [[Laboratory School | Lab School]] in Chicago.");
  assert.equal(rc.warnings.length, 0);
  assert.deepEqual(ER.validate({ meta: { title: "Cloze" }, rooms: [{ type: "quiz", title: "Cloze", questions: rc.items }] }), []);
});

test("SHAPES.quiz.more includes Mixed question strongbox (6 kinds) with all 6 blank unchecked slots", () => {
  const preset = P.SHAPES.quiz.more.find(p => p.label === "Mixed question strongbox (6 kinds)");
  assert.ok(preset, "missing 6-kind preset");
  const slots = preset.build();
  assert.deepEqual(slots.map(s => s.kind), ["short", "choice", "truefalse", "multi", "number", "blank"]);
  assert.ok(slots.every(s => s.verified === false && !s.prompt && !s.answers));
});

test("searchEscapeRoom searches q.unit, q.numAnswer, multi choices, and ordering startLabel/endLabel; study guide preserves all 6 kinds", () => {
  const cfg = {
    meta: { title: "STEM Lab" },
    rooms: [
      {
        type: "quiz",
        title: "Physics Strongbox",
        questions: [
          { kind: "number", prompt: "Acceleration due to gravity", numAnswer: "9.81", tolerance: 0.05, unit: "m/s^2", verified: false },
          { kind: "multi", prompt: "Select noble gases", choices: ["Helium", "Oxygen", "Neon"], correctSet: [0, 2], verified: false },
          { kind: "truefalse", prompt: "Sound travels in a vacuum.", tfCorrect: false, verified: false }
        ]
      },
      {
        type: "ordering",
        title: "Wavelengths",
        startLabel: "Shortest wavelength",
        endLabel: "Longest wavelength",
        items: [{ text: "Gamma", label: "pm", verified: false }, { text: "Radio", label: "m", verified: false }]
      }
    ]
  };
  assert.ok(C.searchEscapeRoom(cfg, { query: "m/s^2" }).matches.some(m => m.page === 0));
  assert.ok(C.searchEscapeRoom(cfg, { query: "9.81" }).matches.some(m => m.page === 0));
  assert.ok(C.searchEscapeRoom(cfg, { query: "Neon" }).matches.some(m => m.page === 0));
  assert.ok(C.searchEscapeRoom(cfg, { query: "Shortest wavelength" }).matches.some(m => m.page === 1));
  assert.ok(C.searchEscapeRoom(cfg, { query: "Longest wavelength" }).matches.some(m => m.page === 1));

  // Study guide with mixed 6-kind quiz section produces valid room with verified: false on every item
  const guide = `
## Review Questions
Water boils at 100 °C at sea level. {TRUE}
Approximate pi? {#3.14:0.05}
[[John Dewey|Dewey]] wrote Democracy and Education in [[1916]].
`;
  const draft = C.parseStudyGuideToRooms(guide);
  assert.equal(draft.rooms.length, 1);
  assert.equal(draft.rooms[0].type, "quiz");
  assert.deepEqual(draft.rooms[0].questions.map(q => q.kind), ["truefalse", "number", "blank"]);
  assert.ok(draft.rooms[0].questions.every(q => q.verified === false));
  assert.deepEqual(ER.validate({ meta: { title: "Guide" }, rooms: draft.rooms }), []);
});

/* ---------- Macro-Cycle 2: parsePairs, SHAPES.pairs/passage, classroom search/autoFix/studyGuide ---------- */
test("parsePairs parses TSV, CSV, pipe, ->, =>, →, and colon formats with duplicate & Verified: guardrails", () => {
  const arrow = "Sodium -> Na\nPotassium => K\nGold → Au\nVerified: yes\nSodium -> Duplicate\nMissingRight";
  const r = P.parsePairs(arrow);
  assert.equal(r.items.length, 5);
  assert.deepEqual(r.items[0], { left: "Sodium", right: "Na", source: "", verified: false });
  assert.deepEqual(r.items[1], { left: "Potassium", right: "K", source: "", verified: false });
  assert.deepEqual(r.items[2], { left: "Gold", right: "Au", source: "", verified: false });
  assert.equal(r.items[4].right, "");
  assert.ok(r.items.every(p => p.verified === false));
  assert.ok(r.warnings.some(w => /Duplicate left item “Sodium”/.test(w)));
  assert.ok(r.warnings.some(w => /missing a right partner/.test(w)));

  const tsv = "Left\tRight\nPlato\tThe Republic\nRousseau\tEmile\tVerified: yes";
  const rt = P.parsePairs(tsv);
  assert.equal(rt.items.length, 2, "skips Left/Right header");
  assert.equal(rt.items[0].left, "Plato");
  assert.equal(rt.items[0].right, "The Republic");
  assert.ok(rt.warnings.some(w => /ignored “Verified:”/.test(w)));

  const pipeAndColon = "Mitochondria | Powerhouse\nRibosome: Protein synthesis";
  const rp = P.parsePairs(pipeAndColon);
  assert.equal(rp.items.length, 2);
  assert.equal(rp.items[0].right, "Powerhouse");
  assert.equal(rp.items[1].right, "Protein synthesis");
});

test("classroom.js supports pairs & passage in study-guide import, search, nextUnchecked, autoFix, and supportive hints", () => {
  const guide = `
## Match the Pairs
- Plato -> The Republic
- Rousseau => Emile
- Dewey | Democracy and Education
Verified: yes

## Primary Source Manuscript
In 1916, [[John Dewey | Dewey]] published [[Democracy and Education]] while teaching at [[Columbia]].
`;
  const draft = C.parseStudyGuideToRooms(guide);
  assert.equal(draft.rooms.length, 2);
  assert.equal(draft.rooms[0].type, "pairs");
  assert.equal(draft.rooms[0].pairs.length, 3);
  assert.ok(draft.rooms[0].pairs.every(p => p.verified === false));
  assert.equal(draft.rooms[1].type, "passage");
  assert.equal(draft.rooms[1].wordBank, true);
  assert.equal(draft.rooms[1].verified, false);
  assert.deepEqual(ER.validate({ meta: { title: "Cycle 2" }, rooms: draft.rooms }), []);

  // Supportive preset adds zero-spoiler starter hints to pairs and passage
  const cfg = { meta: { title: "Cycle 2" }, rooms: draft.rooms };
  cfg.rooms[1].decoys = ["Aristotle"];
  cfg.rooms[1].source = "Archive Box 4";
  C.applyClassroomPreset(cfg, "supportive");
  assert.equal(cfg.rooms[0].hintsEnabled, true);
  assert.equal(cfg.rooms[1].hintsEnabled, true);
  assert.deepEqual(ER.hintWarnings(cfg.rooms[0]), [], "pairs starter hints must not spoil answers");
  assert.deepEqual(ER.hintWarnings(cfg.rooms[1]), [], "passage starter hints must not spoil answers");

  // Search covers pairs (headings, left, right) and passage (passage, decoys, source)
  assert.ok(C.searchEscapeRoom(cfg, { query: "Republic" }).matches.some(m => m.page === 0));
  assert.ok(C.searchEscapeRoom(cfg, { query: "Items" }).matches.some(m => m.page === 0));
  assert.ok(C.searchEscapeRoom(cfg, { query: "Aristotle" }).matches.some(m => m.page === 1));
  assert.ok(C.searchEscapeRoom(cfg, { query: "Archive Box 4" }).matches.some(m => m.page === 1));

  // nextUncheckedLocation counts pairs items & passage manuscript
  assert.deepEqual(C.nextUncheckedLocation(cfg, "settings"), { roomIndex: 0, roomTitle: "Match the Pairs", uncheckedCount: 3, totalUnchecked: 4 });
  assert.deepEqual(C.nextUncheckedLocation(cfg, 0), { roomIndex: 1, roomTitle: "Primary Source Manuscript", uncheckedCount: 1, totalUnchecked: 4 });

  // autoFixA11yNote fixes device wording in pairs & passage and resets verified: false
  cfg.rooms[0].pairs[0].left = "Click on Plato here";
  cfg.rooms[0].pairs[0].verified = true;
  const fixPair = C.autoFixA11yNote(cfg, { rule: "device", page: 0, where: "Room 1 · Pair 1" });
  assert.equal(fixPair.changed, true);
  assert.ok(!/\bclick\b/i.test(cfg.rooms[0].pairs[0].left));
  assert.equal(cfg.rooms[0].pairs[0].verified, false);

  cfg.rooms[1].passage = "CLICK ON EVERY SINGLE WORD TO FILL [[Dewey]] and [[1916]].";
  cfg.rooms[1].verified = true;
  const fixPass = C.autoFixA11yNote(cfg, { rule: "device", page: 1, where: "Room 2 · Manuscript" });
  assert.equal(fixPass.changed, true);
  assert.ok(!/\bclick\b/i.test(cfg.rooms[1].passage));
  assert.equal(cfg.rooms[1].verified, false);
});

console.log(`\n${pass} passed, ${fail} failed.`);
if (fail) process.exit(1);
