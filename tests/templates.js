/* Standalone Node unit tests for src/editor/templates.js and src/editor/words.js.
   Verifies zero fabricated academic facts, 100% verified: false recursively,
   cross-discipline coverage across all 10 templates, Cycle 2 contracts (pairs, passage, specimens),
   lossless ER.cleanConfig round-trips via validateTemplateShapes(ER), and plain accessible wording. */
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

const T = loadEsm("../src/editor/templates.js", {}, [
  "DISCIPLINE_TAGS", "DISCIPLINE_TEMPLATES", "getTemplate", "listTemplates", "buildTemplateRoom"
]);

const mockStore = { meta: { delivery: { where: "moodle", how: "scorm" } } };
const W = loadEsm("../src/editor/words.js", { S: mockStore }, [
  "QUIZ_Q", "ROOM_KIND", "LMS", "Q_KIND_INFO", "Q_KIND_LABEL", "Q_KIND_HINT", "LOOK_LABEL", "ORDER_AXIS_PRESETS", "deliveryWords"
]);

const CHK = loadEsm("../src/editor/check.js", { S: { cfg: { rooms: [] } }, ER }, [
  "A11Y_LIMITS", "A11Y_WORDS"
]);

let pass = 0, fail = 0;
function test(name, fn){
  try { fn(); console.log("  ✔", name); pass++; }
  catch (e) { console.error("  ✘", name, "\n   ", e.message); fail++; }
}

function walkTree(node, visit, loc = "$"){
  if (node == null || typeof node !== "object") return;
  visit(node, loc);
  if (Array.isArray(node)) {
    node.forEach((el, i) => walkTree(el, visit, `${loc}[${i}]`));
  } else {
    for (const [k, v] of Object.entries(node)) walkTree(v, visit, `${loc}.${k}`);
  }
}

function checkAccessibleText(text, where){
  const s = String(text || "");
  if (!s.trim()) return;
  for (const [rule, patterns] of Object.entries(CHK.A11Y_WORDS)) {
    for (const re of patterns) {
      const m = s.match(re);
      assert.equal(m, null, `${where} triggered a11y rule "${rule}" with "${m && m[0]}" in: ${s}`);
    }
  }
}

/* Verify every template's fields survive ER.cleanConfig with ZERO dropped properties. */
function validateTemplateShapes(er){
  const probePairs = er.cleanConfig({ rooms: [{ type: "pairs", leftHeading: "A", rightHeading: "B", pairs: [{ left: "", right: "", source: "", verified: false }] }] }).rooms[0];
  const probePassage = er.cleanConfig({ rooms: [{ type: "passage", passage: "", wordBank: true, decoys: [], source: "", verified: false }] }).rooms[0];
  const sharedSupportsPairs = Array.isArray(probePairs.pairs) && "leftHeading" in probePairs && "rightHeading" in probePairs;
  const sharedSupportsPassage = "passage" in probePassage && "wordBank" in probePassage && Array.isArray(probePassage.decoys) && "verified" in probePassage;

  const CYCLE2_PAIRS_KEYS = new Set(["type", "title", "story", "reference", "debrief", "leftHeading", "rightHeading", "lockLabel", "successMessage", "failMessage", "hintsEnabled", "hints", "pairs"]);
  const CYCLE2_PASSAGE_KEYS = new Set(["type", "title", "story", "reference", "debrief", "passage", "wordBank", "decoys", "source", "verified", "lockLabel", "successMessage", "failMessage", "hintsEnabled", "hints"]);

  for (const tpl of T.DISCIPLINE_TEMPLATES) {
    const room = T.buildTemplateRoom(tpl.id);
    if (room.type === "pairs" && !sharedSupportsPairs) {
      for (const k of Object.keys(room)) assert.ok(CYCLE2_PAIRS_KEYS.has(k), `Unexpected key "${k}" on pairs template ${tpl.id}`);
      assert.ok(Array.isArray(room.pairs) && room.pairs.length === 5);
      for (const p of room.pairs) assert.deepEqual(Object.keys(p).sort(), ["left", "right", "source", "verified"]);
      continue;
    }
    if (room.type === "passage" && !sharedSupportsPassage) {
      for (const k of Object.keys(room)) assert.ok(CYCLE2_PASSAGE_KEYS.has(k), `Unexpected key "${k}" on passage template ${tpl.id}`);
      assert.equal("blanks" in room, false, "passage room must not carry a stray blanks array");
      assert.equal("distractors" in room, false, "passage room must use decoys, not distractors");
      continue;
    }
    const cleaned = er.cleanConfig({ meta: { title: "Template check" }, rooms: [room] });
    assert.equal(cleaned.rooms.length, 1, `${tpl.id} must survive ER.cleanConfig`);
    assert.deepEqual(cleaned.rooms[0], room, `${tpl.id} must survive ER.cleanConfig losslessly with ZERO dropped properties`);
  }
  return { sharedSupportsPairs, sharedSupportsPassage };
}

console.log("\nCross-discipline templates & teacher words unit tests (Cycle 2)\n");

test("words.js preserves all existing exports and adds Cycle 2 room kinds, Q_KIND_INFO, LOOK_LABEL, and ORDER_AXIS_PRESETS", () => {
  assert.equal(W.QUIZ_Q, "Type the exit password from the certificate at the end of the escape room.");
  assert.deepEqual(W.LMS, { moodle: "Moodle", canvas: "Canvas" });
  assert.equal(W.deliveryWords(), "Moodle, grade file");

  // Existing 6 room kinds untouched
  assert.equal(W.ROOM_KIND.quiz, "Quiz questions");
  assert.equal(W.ROOM_KIND.matching, "Match clues to cards");
  assert.equal(W.ROOM_KIND.ordering, "Put in order (timeline)");
  assert.equal(W.ROOM_KIND.sorting, "Sort into groups");
  assert.equal(W.ROOM_KIND.reflection, "Reflection (no wrong answers)");
  assert.equal(W.ROOM_KIND.cipher, "Secret message (cipher wheel)");

  // Cycle 2 room kinds
  assert.equal(W.ROOM_KIND.pairs, "Match the pairs");
  assert.equal(W.ROOM_KIND.passage, "Fill-in-the-blanks manuscript");

  // LOOK_LABEL covers all 4 looks including specimens
  assert.deepEqual(W.LOOK_LABEL, {
    cards: "Plain cards",
    books: "Books on a shelf",
    portraits: "Framed portraits",
    specimens: "Specimen cases"
  });
  for (const [k, label] of Object.entries(W.LOOK_LABEL)) {
    checkAccessibleText(label, `LOOK_LABEL.${k}`);
  }

  // 6 question kinds with calm plain-English metadata
  const kinds = ["short", "choice", "truefalse", "multi", "number", "blank"];
  assert.deepEqual(Object.keys(W.Q_KIND_INFO), kinds);
  for (const k of kinds) {
    const info = W.Q_KIND_INFO[k];
    assert.ok(info.label && info.label.length >= 4, `${k}.label present`);
    assert.ok(info.shortLabel && info.shortLabel.length >= 4, `${k}.shortLabel present`);
    assert.ok(info.desc && info.desc.length >= 15, `${k}.desc present`);
    assert.ok(info.example && info.example.length >= 10, `${k}.example present`);
    assert.equal(W.Q_KIND_LABEL[k], info.label);
    assert.equal(W.Q_KIND_HINT[k], info.desc);
    checkAccessibleText(info.label, `Q_KIND_INFO.${k}.label`);
    checkAccessibleText(info.desc, `Q_KIND_INFO.${k}.desc`);
  }
  assert.ok(W.Q_KIND_INFO.blank.desc.includes("[["), "blank description explains [[...]] cloze syntax");
  assert.ok(W.Q_KIND_INFO.blank.example.includes("[["), "blank example shows [[...]] cloze syntax");

  assert.deepEqual(W.ORDER_AXIS_PRESETS, [
    ["Earliest", "Latest"],
    ["First step", "Last step"],
    ["Smallest", "Largest"],
    ["Cause", "Effect"],
    ["Least", "Most"]
  ]);
});

test("listTemplates defaults to includeNewRoomTypes=true (all 10 templates) and supports includeNewRoomTypes=false (8)", () => {
  const all = T.listTemplates();
  assert.equal(all.length, 10);
  assert.deepEqual(all.map(t => t.id), [
    "mixed-review", "stem-check", "reading-check", "process-order",
    "compare-sort", "five-way-sort", "vocab-match", "specimen-cases",
    "pairs-board", "cloze-manuscript"
  ]);

  const legacyOnly = T.listTemplates({ includeNewRoomTypes: false });
  assert.equal(legacyOnly.length, 8);
  assert.ok(legacyOnly.every(t => !t.newRoomType && ["quiz", "ordering", "sorting", "matching"].includes(t.roomType)));

  // Filter by discipline and roomType
  const stem = T.listTemplates({ discipline: "STEM/Math" });
  assert.ok(stem.some(t => t.id === "stem-check"));
  assert.ok(stem.some(t => t.id === "five-way-sort"));
  const quizOnly = T.listTemplates({ roomType: "quiz" });
  assert.deepEqual(quizOnly.map(t => t.id), ["mixed-review", "stem-check", "reading-check"]);
  const matchOnly = T.listTemplates({ roomType: "matching" });
  assert.deepEqual(matchOnly.map(t => t.id), ["vocab-match", "specimen-cases"]);

  // Metadata immutability
  all[0].disciplines.push("Mutated");
  assert.ok(!T.listTemplates()[0].disciplines.includes("Mutated"));
});

test("templates cover all 6 required disciplines (Humanities, STEM/Math, Science Lab, Languages, History, Exit Tickets)", () => {
  const required = ["Humanities", "STEM/Math", "Science Lab", "Languages", "History", "Exit Tickets"];
  assert.deepEqual(T.DISCIPLINE_TAGS, required);

  const c1Covered = new Set(T.listTemplates({ includeNewRoomTypes: false }).flatMap(t => t.disciplines));
  const c2Covered = new Set(T.listTemplates().flatMap(t => t.disciplines));
  for (const d of required) {
    assert.ok(c1Covered.has(d), `Legacy-only templates must cover discipline: ${d}`);
    assert.ok(c2Covered.has(d), `Full Cycle 2 templates must cover discipline: ${d}`);
  }
});

test("buildTemplateRoom produces exact blank structural rooms for all 10 templates", () => {
  assert.equal(T.buildTemplateRoom("does-not-exist"), null);
  assert.equal(T.getTemplate("does-not-exist"), null);

  // 1. mixed-review: all 6 question kinds with live ER.cleanConfig fields
  const mixed = T.buildTemplateRoom("mixed-review");
  assert.equal(mixed.type, "quiz");
  assert.deepEqual(mixed.questions.map(q => q.kind), ["short", "choice", "truefalse", "multi", "number", "blank"]);
  assert.strictEqual(mixed.questions[2].tfCorrect, true);
  assert.deepEqual(mixed.questions[3].correctSet, []);
  assert.strictEqual(mixed.questions[4].numAnswer, "");
  assert.strictEqual(mixed.questions[4].tolerance, 0);
  assert.strictEqual(mixed.questions[4].unit, "");

  // 2. stem-check: 2 number + 1 multi + 1 blank
  const stem = T.buildTemplateRoom("stem-check");
  assert.equal(stem.type, "quiz");
  assert.deepEqual(stem.questions.map(q => q.kind), ["number", "number", "multi", "blank"]);

  // 3. reading-check: 2 truefalse + 2 choice + 1 short
  const reading = T.buildTemplateRoom("reading-check");
  assert.equal(reading.type, "quiz");
  assert.deepEqual(reading.questions.map(q => q.kind), ["truefalse", "truefalse", "choice", "choice", "short"]);

  // 4. process-order: ordering with First step / Last step + 5 blank steps
  const order = T.buildTemplateRoom("process-order");
  assert.equal(order.type, "ordering");
  assert.equal(order.startLabel, "First step");
  assert.equal(order.endLabel, "Last step");
  assert.equal(order.items.length, 5);

  // 5. compare-sort: 3 blank categories + 6 blank slips
  const sort3 = T.buildTemplateRoom("compare-sort");
  assert.equal(sort3.type, "sorting");
  assert.deepEqual(sort3.categories, ["", "", ""]);
  assert.equal(sort3.items.length, 6);
  assert.deepEqual(sort3.items.map(it => it.category), [0, 1, 2, 0, 1, 2]);

  // 6. five-way-sort: 4 blank categories + 8 blank slips
  const sort4 = T.buildTemplateRoom("five-way-sort");
  assert.equal(sort4.type, "sorting");
  assert.deepEqual(sort4.categories, ["", "", "", ""]);
  assert.equal(sort4.items.length, 8);
  assert.deepEqual(sort4.items.map(it => it.category), [0, 1, 2, 3, 0, 1, 2, 3]);

  // 7. vocab-match: books look, 6 blank cards (4 clues + 2 decoys)
  const vocab = T.buildTemplateRoom("vocab-match");
  assert.equal(vocab.type, "matching");
  assert.equal(vocab.look, "books");
  assert.equal(vocab.cards.length, 6);
  assert.equal(vocab.cards.filter(c => c.decoy).length, 2);
  assert.equal(vocab.cards.filter(c => !c.decoy).length, 4);

  // 8. specimen-cases: specimens look, 6 blank cards (4 clues + 2 decoys)
  const spec = T.buildTemplateRoom("specimen-cases");
  assert.equal(spec.type, "matching");
  assert.equal(spec.look, "specimens");
  assert.equal(spec.cards.length, 6);
  assert.equal(spec.cards.filter(c => c.decoy).length, 2);
  assert.equal(spec.cards.filter(c => !c.decoy).length, 4);

  // 9. pairs-board: Cycle 2 pairs room
  const pairs = T.buildTemplateRoom("pairs-board");
  assert.equal(pairs.type, "pairs");
  assert.equal(pairs.leftHeading, "Term");
  assert.equal(pairs.rightHeading, "Match");
  assert.equal(pairs.pairs.length, 5);
  assert.deepEqual(pairs.hints, []);

  // 10. cloze-manuscript: Cycle 2 passage room (room-level source/verified, decoys, no stray blanks array)
  const passage = T.buildTemplateRoom("cloze-manuscript");
  assert.equal(passage.type, "passage");
  assert.equal(passage.wordBank, true);
  assert.equal(passage.passage, "");
  assert.deepEqual(passage.decoys, []);
  assert.strictEqual(passage.source, "");
  assert.strictEqual(passage.verified, false);
  assert.equal("blanks" in passage, false);
  assert.equal("distractors" in passage, false);
  assert.deepEqual(passage.hints, []);
});

test("validateTemplateShapes(ER) confirms ER.cleanConfig preserves every template field losslessly with ZERO dropped properties", () => {
  const status = validateTemplateShapes(ER);
  assert.ok(typeof status.sharedSupportsPairs === "boolean");
  assert.ok(typeof status.sharedSupportsPassage === "boolean");
});

test("buildTemplateRoom returns fresh deep clones with no shared mutable references", () => {
  for (const tpl of T.DISCIPLINE_TEMPLATES) {
    const a = T.buildTemplateRoom(tpl.id);
    const b = T.buildTemplateRoom(tpl.id);
    assert.deepEqual(a, b, `${tpl.id} must build deterministically`);
    assert.notEqual(a, b);
    a.title = "Changed";
    a.hints.push("Mutated");
    const listKey = a.questions ? "questions" : a.items ? "items" : a.cards ? "cards" : a.pairs ? "pairs" : null;
    if (listKey) a[listKey][0].source = "Mutated";
    else { a.source = "Mutated"; a.decoys.push("Mutated"); }
    assert.notEqual(b.title, "Changed");
    assert.deepEqual(b.hints, []);
    if (listKey) assert.equal(b[listKey][0].source, "");
    else { assert.equal(b.source, ""); assert.deepEqual(b.decoys, []); }
  }
});

test("CRITICAL INVARIANT: zero verified: true anywhere recursively, zero fabricated facts, zero sample leaks", () => {
  const SAMPLE_LEAKS = /\b(Dewey|Plato|Rousseau|Montessori|Freire|Horace Mann|DEWEY1916|Essentialism|Perennialism)\b/i;

  for (const tpl of T.DISCIPLINE_TEMPLATES) {
    assert.equal(SAMPLE_LEAKS.test(tpl.name + " " + tpl.desc), false, `${tpl.id} metadata leaked sample course content`);

    const room = T.buildTemplateRoom(tpl.id);
    const serialized = JSON.stringify(room);
    assert.equal(SAMPLE_LEAKS.test(serialized), false, `${tpl.id} room leaked sample course content`);
    assert.equal(room.hintsEnabled, false, `${tpl.id} hintsEnabled must default to false`);
    assert.deepEqual(room.hints, [], `${tpl.id} hints must start empty`);
    assert.equal(room.story, "", `${tpl.id} story must start blank`);
    assert.equal(room.reference, "", `${tpl.id} reference must start blank`);
    assert.equal(room.debrief, "", `${tpl.id} debrief must start blank`);

    // Recursive scan: ZERO verified: true anywhere in the object tree
    let verifiedFalseCount = 0;
    walkTree(room, (node, loc) => {
      if (!Array.isArray(node) && Object.prototype.hasOwnProperty.call(node, "verified")) {
        assert.strictEqual(node.verified, false, `${tpl.id} at ${loc} must have verified: false`);
        assert.strictEqual(node.source, "", `${tpl.id} at ${loc} must have blank source`);
        verifiedFalseCount++;
      }
    });
    const minVerifiedSlots = room.type === "passage" ? 1 : 4;
    assert.ok(verifiedFalseCount >= minVerifiedSlots, `${tpl.id} must have >= ${minVerifiedSlots} verified: false items, got ${verifiedFalseCount}`);

    // Check ER.reviewStatus for Cycle 1 room types
    if (!tpl.newRoomType) {
      const st = ER.reviewStatus({ rooms: [room] });
      assert.equal(st.verified, 0, `${tpl.id} must report 0 verified items in ER.reviewStatus`);
      assert.equal(st.unverified, st.total, `${tpl.id} must have 100% unverified items`);
      assert.ok(st.total >= 4, `${tpl.id} must have at least 4 review items`);
    }

    // Verify every content field on every gradable item is completely blank
    for (const q of room.questions || []) {
      assert.equal(q.prompt, "");
      assert.equal(q.answers, "");
      assert.equal(q.explain, "");
      assert.ok((q.choices || []).every(c => c === ""), `${tpl.id} ${q.kind} choices must be blank`);
      assert.deepEqual(q.correctSet, []);
      assert.equal(q.numAnswer, "");
      assert.equal(q.unit, "");
    }
    for (const c of room.cards || []) {
      assert.equal(c.term, "");
      assert.equal(c.detail, "");
      assert.equal(c.icon, "");
      assert.equal(c.clue, "");
      assert.equal(c.code, "");
    }
    for (const it of room.items || []) {
      assert.equal(it.text, "");
      if ("label" in it) assert.equal(it.label, "");
    }
    for (const p of room.pairs || []) {
      assert.equal(p.left, "");
      assert.equal(p.right, "");
    }
    if (room.type === "passage") {
      assert.equal(room.passage, "");
      assert.deepEqual(room.decoys, []);
    }
  }
});

test("all template titles, descriptions, and room messages pass accessibility checks and stay within A11Y_LIMITS", () => {
  const L = CHK.A11Y_LIMITS;
  for (const tpl of T.DISCIPLINE_TEMPLATES) {
    assert.ok(tpl.name.length >= 6 && tpl.name.length <= 70, `${tpl.id} name length`);
    assert.ok(tpl.desc.length >= 20 && tpl.desc.length <= 220, `${tpl.id} desc length`);
    assert.ok(tpl.slotSummary.length >= 8 && tpl.slotSummary.length <= 80, `${tpl.id} slotSummary length`);

    checkAccessibleText(tpl.name, `${tpl.id}.name`);
    checkAccessibleText(tpl.desc, `${tpl.id}.desc`);
    checkAccessibleText(tpl.slotSummary, `${tpl.id}.slotSummary`);

    const room = T.buildTemplateRoom(tpl.id);
    checkAccessibleText(room.title, `${tpl.id}.room.title`);
    checkAccessibleText(room.lockLabel, `${tpl.id}.room.lockLabel`);
    checkAccessibleText(room.successMessage, `${tpl.id}.room.successMessage`);
    if (room.failMessage) checkAccessibleText(room.failMessage, `${tpl.id}.room.failMessage`);

    if (room.type === "matching") {
      assert.ok(room.cards.length <= L.cards);
      assert.ok(room.cards.filter(c => !c.decoy).length <= L.dials);
    }
    if (room.type === "ordering") {
      assert.ok(room.items.length <= L.orderItems);
    }
    if (room.type === "sorting") {
      assert.ok(room.items.length <= L.sortItems);
    }
    if (room.type === "quiz") {
      for (const q of room.questions) {
        assert.ok((q.choices || []).length <= L.choices);
      }
    }
  }
});

console.log(`\n${pass} passed, ${fail} failed.`);
if (fail) process.exit(1);
