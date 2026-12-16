/* Unit tests for src/editor/paste.js (overworked-teacher Quick Paste & automation helpers). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

// Load ESM paste.js cleanly in Node without requiring package type:module
const src = fs.readFileSync(path.join(__dirname, "../src/editor/paste.js"), "utf8")
  .replace(/export\s+const\s+/g, "const ")
  .replace(/export\s+function\s+/g, "function ")
  + "\nmodule.exports = { stripBom, parseTsv, parseRows, parseCards, parseQuiz, parseMessages, parseOrdering, parseSorting, SHAPES, suggestFriendlyPassword, draftRoomStory };";
const mod = { exports: {} };
vm.runInNewContext(src, { module: mod, exports: mod.exports });
const P = mod.exports;

let pass = 0, fail = 0;
function test(name, fn){
  try { fn(); console.log("  ✔", name); pass++; }
  catch (e) { console.error("  ✘", name, "\n   ", e.message); fail++; }
}

console.log("\nQuick Paste & automation unit tests\n");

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
});

test("Word numbered multiple choice A)/B)/*C) with or without blank lines and duplicate * warning work cleanly", () => {
  const raw = "1. Which theorist coined the Zone of Proximal Development?\nA) Jean Piaget\n*B) Lev Vygotsky\nC) John Dewey\n2. Which two?\n*A) First\n*B) Second";
  const r = P.parseQuiz(raw);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].prompt, "Which theorist coined the Zone of Proximal Development?");
  assert.equal(r.items[0].kind, "choice");
  assert.deepEqual(r.items[0].choices, ["Jean Piaget", "Lev Vygotsky", "John Dewey"]);
  assert.equal(r.items[0].correct, 1);
  assert.equal(r.items[1].prompt, "Which two?");
  assert.equal(r.items[1].correct, 0);
  assert.ok(r.warnings.some(w => /marked 2 choices with \*/.test(w)));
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

console.log(`\n${pass} passed, ${fail} failed.`);
if (fail) process.exit(1);
