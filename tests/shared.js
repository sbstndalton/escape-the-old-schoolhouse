// Quick checks of src/shared.js that don't need a browser. Run with `npm test`.
const assert = require("assert/strict");
const ER = require("../src/shared.js");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ✔ " + name); };
console.log("\nShared logic tests\n");
t("answers ignore case, accents, apostrophes and letters like ø", () => {
  assert.equal(ER.norm("Émile"), "emile");
  assert.equal(ER.norm("Søren Kierkegaard"), "soren kierkegaard");
  assert.equal(ER.norm("Plato’s Republic"), ER.norm("Platos republic"));
  assert.ok(ER.accepted("John Dewey | Dewey").includes(ER.norm("  dewey! ")));
});
t("a fixed card code with a space still makes a solvable lock", () => {
  const m = ER.matching({ codeStyle: "letters", cards: [{ term: "a", clue: "x", code: "X Y" }, { term: "b", clue: "y" }] });
  assert.equal(m.answer, "XYA");
  assert.ok(!/\s/.test(m.answer));
});
t("hint check flags the lock code as a whole word only", () => {
  const room = { type: "matching", codeWord: "LEARN", cards: "ABCDE".split("").map(x => ({ term: x, clue: x })) };
  room.hints = ["learning by doing"]; assert.equal(ER.hintWarnings(room).length, 0);
  room.hints = ["The code is LEARN."]; assert.equal(ER.hintWarnings(room).length, 1);
});
t("the recap after a solved room: each type lists its own right answers, with the reason, and nothing it shouldn't", () => {
  const m = ER.recap({ type: "matching", cards: [{ term: "Essentialism", clue: "Teach the basics. Keep order." }, { term: "Decoy", clue: "", decoy: true }] });
  assert.deepEqual(m, [{ term: "Essentialism", text: "Teach the basics." }], "matching: described cards only, first sentence of the clue");
  const q = ER.recap({ type: "quiz", questions: [{ kind: "short", prompt: "Who?", answers: "Dewey | John Dewey", explain: "He wrote it in 1916" }, { kind: "choice", prompt: "Which?", choices: ["a", "b"], correct: 1 }] });
  assert.deepEqual(q, [{ term: "Who?", text: "Dewey / John Dewey. He wrote it in 1916" }, { term: "Which?", text: "b" }], "quiz: the right answers and the optional explanation");
  assert.deepEqual(ER.recap({ type: "ordering", items: [{ text: "First", label: "1762" }, { text: "Second" }] }), [{ term: "1762", text: "First" }, { term: "", text: "Second" }]);
  assert.deepEqual(ER.recap({ type: "sorting", categories: ["A", "B", "Empty"], items: [{ text: "x", category: 0 }, { text: "y", category: 1 }, { text: "z", category: 0 }] }),
    [{ term: "A", text: "x z" }, { term: "B", text: "y" }], "sorting: grouped by category, empty groups left out");
  assert.deepEqual(ER.recap({ type: "cipher", messages: [{ text: "Hello", answers: "Hi|Hey" }] }), [{ term: "Hello", text: "Hi" }]);
  assert.deepEqual(ER.recap({ type: "reflection" }), [], "reflection: no right answers to show");
  assert.deepEqual(ER.recap({ type: "quiz", questions: "nope" }), [], "odd content gives an empty recap, not an error");
  assert.deepEqual(ER.cleanConfig({ rooms: [{ type: "quiz", debrief: "why", questions: [{ prompt: "p", explain: "e" }] }] }).rooms[0].questions[0].explain, "e", "explain and debrief survive a class link");
  assert.equal(ER.cleanConfig({ rooms: [{ debrief: "why" }] }).rooms[0].debrief, "why");
});
t("cipher rooms: letters move round the alphabet and back, everything else stays, and the checks know the room", () => {
  assert.equal(ER.caesar("Abc, xyz! Émile 1916", 3), "Def, abc! Éploh 1916", "only A-Z and a-z move; case, accents, digits and punctuation stay");
  for (const k of [1, 3, 13, 25]) assert.equal(ER.caesar(ER.caesar("Learning by doing.", k), -k), "Learning by doing.");
  assert.equal(ER.cipherShift({ shift: "7" }), 7); assert.equal(ER.cipherShift({}), 3); assert.equal(ER.cipherShift({ shift: 40 }), 3);
  const room = { type: "cipher", title: "c", shift: 4, messages: [{ text: "Children learn by doing.", answers: "Dewey|John Dewey" }] };
  assert.deepEqual(ER.validate({ meta: { title: "x" }, rooms: [room] }), []);
  const bad = ER.validate({ meta: { title: "x" }, rooms: [{ type: "cipher", title: "c", shift: 26, messages: [{ text: "1916", answers: "" }] }] }).join(" ");
  assert.match(bad, /needs some letters/); assert.match(bad, /needs at least one accepted answer/); assert.match(bad, /whole number from 1 to 25/);
  assert.match(ER.validate({ meta: { title: "x" }, rooms: [{ type: "cipher", title: "c", messages: [] }] }).join(" "), /at least one secret message/);
  assert.deepEqual(ER.reviewItems({ rooms: [room] }).map(x => x.list), ["messages"]);
  assert.match(ER.answerKey(room).join("\n"), /turn it \*\*4\*\* places[\s\S]*John Dewey/);
  assert.ok(ER.HINT_ROOMS.includes("cipher"));
  assert.equal(ER.hintWarnings({ ...room, hints: ["The answer is Dewey."] }).length, 1, "a hint that gives the answer away is flagged");
  const d = ER.a11yDescribe(room, { turn: 4 });
  assert.equal(d[0].list[0], "Glmphvir pievr fc hsmrk.", "the description lists the message in code");
  assert.equal(d[1].list[0], "Children learn by doing.", "and what it reads at the wheel's setting");
  assert.match(ER.a11yHow(room), /“Turn back” and “Turn forward”[\s\S]*“Check answers”/);
  const clean = ER.cleanConfig({ rooms: [{ type: "cipher", shift: "9", messages: [{ text: "a", answers: "b", __x: 1 }] }, { type: "cipher", shift: "<b>" }] });
  assert.equal(clean.rooms[0].shift, 9, "the wheel setting stays a number in a class link"); assert.equal(clean.rooms[1].shift, undefined, "and a setting that isn't a number is dropped");
  assert.deepEqual(clean.rooms[0].messages, [{ text: "a", answers: "b" }]);
});
t("validate catches a sorting item with no category and a blank correct choice", () => {
  const base = { meta: { title: "x" } };
  assert.ok(ER.validate({ ...base, rooms: [{ type: "sorting", title: "s", categories: ["A", "B"], items: [{ text: "i", category: -1 }] }] }).some(e => /pick its correct category/.test(e)));
  assert.ok(ER.validate({ ...base, rooms: [{ type: "quiz", title: "q", questions: [{ prompt: "p", kind: "choice", choices: ["a", "b"], correct: -1 }] }] }).some(e => /mark which choice is correct/.test(e)));
});
t("a matching room's look falls back to plain cards; portrait initials skip small words", () => {
  assert.equal(ER.look({}), "cards");
  assert.equal(ER.look({ look: "nonsense" }), "cards");
  assert.equal(ER.look({ look: "portraits", cards: [{ term: "x".repeat(80) }] }), "portraits");
  assert.equal(ER.look({ look: "books", cards: [{ term: "Essentialism" }] }), "books");
  assert.equal(ER.look({ look: "books", cards: [{ term: "x".repeat(49) }] }), "cards");
  assert.equal(ER.initials("Jean-Jacques Rousseau"), "JJR");
  assert.equal(ER.initials("George S. Counts"), "GSC");
  assert.equal(ER.initials("**Maria** de la Cruz"), "MC");
  assert.equal(ER.initials("Élise von Stein"), "ÉS");
  assert.equal(ER.initials(""), "?");
});
t("a11yDescribe lists a room as text in reading order; a11yHow says how to work each lock", () => {
  const room = { type: "matching", title: "Shelf", look: "books", story: "Find the word.", codeWord: "AB", cardsHeading: "", cards: [{ term: "Zeta", clue: "first clue" }, { term: "Alpha", clue: "second clue", detail: "1900" }] };
  const d = ER.a11yDescribe(room);
  assert.deepEqual(d.map(p => p.h), ["The note", "2 books on the shelf", "Clues", "The lock"]);
  assert.deepEqual(d[1].list, ["Code **B**: Alpha (1900)", "Code **A**: Zeta"]);
  assert.deepEqual(d[2].list, ["Clue 1: first clue", "Clue 2: second clue"]);
  assert.match(d[3].text.join(" "), /2 dials.*arrow keys, or type the whole code in the box\. Then press “Pull the shackle”/);
  assert.ok(!JSON.stringify(d).includes("AB"), "the description never contains the answer");
  const sort = { type: "sorting", categories: ["Old", "New"], items: [{ text: "one", category: 0 }, { text: "two", category: 1 }] };
  assert.deepEqual(ER.a11yDescribe(sort, { picks: [1, null] })[1].list, ["one (stamped **New**)", "two (not stamped yet)"]);
  const order = { type: "ordering", title: "T", items: [{ text: "a" }, { text: "b" }, { text: "c" }] };
  assert.deepEqual(ER.a11yDescribe(order, { order: [2, 0, 1] })[0].list, ["c", "a", "b"]);
  for (const type of ["matching", "quiz", "ordering", "sorting", "reflection"]) assert.ok(ER.a11yHow({ type }).length > 20, type);
  assert.equal(ER.a11yHow({ type: "other" }), "");
});
t("a11yCheck gives teachers advisory notes about content that is hard to use", () => {
  const cfg = { intro: {}, rooms: [
    { type: "matching", title: "m", codeWord: "ABCDEFGHIJ", cards: "ABCDEFGHIJ".split("").map(x => ({ term: x, clue: "the red one on the left" })) },
    { type: "quiz", title: "q", story: "s", questions: [{ kind: "short", prompt: "p", answers: "Dewey" }, { kind: "short", prompt: "p", answers: "Dewey|John Dewey" }] }] };
  const notes = ER.a11yCheck(cfg), text = notes.map(n => n.room + ": " + n.message).join("\n");
  assert.match(text, /-1: The opening page has no story/);
  assert.match(text, /0: This room has no story/);
  assert.match(text, /0: The lock code has 10 characters/);
  assert.match(text, /0: Some text uses the word "red"/);
  assert.match(text, /1: Question 1 accepts only one typed answer/);
  assert.doesNotMatch(text, /Question 2/);
  assert.deepEqual(ER.a11yCheck({ intro: { story: "x" }, rooms: [{ type: "quiz", story: "s", questions: [{ kind: "choice", prompt: "p", choices: ["a", "b"], correct: 0 }] }] }), []);
});
t("dynamic question kinds: Q_KINDS, parseCloze, clozePlain, parseNum, checkNumber, checkQuestion", () => {
  assert.deepEqual(ER.Q_KINDS, ["short", "choice", "truefalse", "multi", "number", "blank"]);

  // parseCloze & clozePlain
  const cloze = ER.parseCloze("[[John Dewey | Dewey]] published [[Democracy and Education]] in [[1916]].");
  assert.equal(cloze.blanks.length, 3);
  assert.deepEqual(cloze.blanks[0], { index: 0, answers: "John Dewey | Dewey", raw: "[[John Dewey | Dewey]]" });
  assert.deepEqual(cloze.blanks[2], { index: 2, answers: "1916", raw: "[[1916]]" });
  assert.equal(cloze.parts.length, 6);
  assert.equal(ER.clozePlain("[[John Dewey | Dewey]] published [[Democracy and Education]] in [[1916]].", "answer"), "John Dewey published Democracy and Education in 1916.");
  assert.equal(ER.clozePlain("[[John Dewey | Dewey]] published [[Democracy and Education]] in [[1916]].", "blank"), "________ published ________ in ________.");
  assert.equal(ER.clozePlain("[[John Dewey | Dewey]] published [[Democracy and Education]] in [[1916]].", "spoken"), "blank 1 published blank 2 in blank 3.");
  // Empty / whitespace-only [[ ]] treated as plain text
  const emptyCloze = ER.parseCloze("Keep [[ ]] and [[ | ]] plain, fill [[ok]].");
  assert.equal(emptyCloze.blanks.length, 1);
  assert.equal(emptyCloze.parts[0].type, "text");
  assert.equal(emptyCloze.parts[0].text, "Keep [[ ]] and [[ | ]] plain, fill ");
  assert.equal(ER.clozePlain("Keep [[ ]] plain.", "blank"), "Keep [[ ]] plain.");

  // parseNum & checkNumber
  assert.equal(ER.parseNum("1,916"), 1916);
  assert.equal(ER.parseNum(" +3.14 "), 3.14);
  assert.equal(ER.parseNum("-0.5"), -0.5);
  assert.equal(ER.parseNum("-.25"), -0.25);
  assert.equal(ER.parseNum("42."), 42);
  assert.equal(ER.parseNum("−7"), -7);
  assert.equal(ER.parseNum(0), 0);
  assert.equal(ER.parseNum("-0"), 0);
  for (const bad of ["", "   ", "abc", "+-5", "1e5", "Infinity", null, undefined, true, false, {}, NaN, Infinity]) {
    assert.equal(ER.parseNum(bad), null, "reject " + String(bad));
  }
  assert.equal(ER.checkNumber("42", 42), true);
  assert.equal(ER.checkNumber("1,916", "1916"), true);
  assert.equal(ER.checkNumber("3.19", "3.14", 0.05), true);
  assert.equal(ER.checkNumber("3.09", "3.14", "0.05"), true);
  assert.equal(ER.checkNumber("3.20", "3.14", 0.05), false);
  assert.equal(ER.checkNumber("40", "42", -5), false, "negative tolerance clamped to 0");
  assert.equal(ER.checkNumber("nope", "42", 5), false);

  // checkQuestion across all 6 kinds
  assert.equal(ER.checkQuestion({ kind: "short", answers: "Dewey | John Dewey" }, "  JOHN DEWEY! "), true);
  assert.equal(ER.checkQuestion({ prompt: "Fallback", answers: "Plato" }, "plato"), true);
  assert.equal(ER.checkQuestion({ kind: "choice", choices: ["A", "B"], correct: 1 }, 1), true);
  assert.equal(ER.checkQuestion({ kind: "choice", choices: ["A", "B"], correct: 1 }, "1"), true);
  assert.equal(ER.checkQuestion({ kind: "choice", choices: ["A", "B"], correct: 1 }, ""), false);
  assert.equal(ER.checkQuestion({ kind: "choice", choices: ["A", "B"], correct: 1 }, true), false);
  assert.equal(ER.checkQuestion({ kind: "truefalse", tfCorrect: true }, true), true);
  assert.equal(ER.checkQuestion({ kind: "truefalse", tfCorrect: true }, "true"), true);
  assert.equal(ER.checkQuestion({ kind: "truefalse", tfCorrect: false }, "false"), true);
  assert.equal(ER.checkQuestion({ kind: "truefalse", tfCorrect: false }, ""), false);
  assert.equal(ER.checkQuestion({ kind: "truefalse", tfCorrect: false }, null), false);
  assert.equal(ER.checkQuestion({ kind: "truefalse", tfCorrect: false }, "nonsense"), false);
  assert.equal(ER.checkQuestion({ kind: "multi", choices: ["A", "B", "C", "D"], correctSet: [0, 2] }, [2, 0]), true);
  assert.equal(ER.checkQuestion({ kind: "multi", choices: ["A", "B", "C", "D"], correctSet: [0, 2] }, ["0", "2", "0"]), true);
  assert.equal(ER.checkQuestion({ kind: "multi", choices: ["A", "B", "C", "D"], correctSet: [0, 2] }, [0]), false);
  assert.equal(ER.checkQuestion({ kind: "multi", choices: ["A", "B", "C", "D"], correctSet: [0, 2] }, [0, 1, 2]), false);
  assert.equal(ER.checkQuestion({ kind: "multi", choices: ["A", "", "C"], correctSet: [1] }, [1]), false, "blank choice index ignored");
  assert.equal(ER.checkQuestion({ kind: "number", numAnswer: "42", tolerance: 2, unit: "cm" }, "43.5"), true);
  assert.equal(ER.checkQuestion({ kind: "number", numAnswer: "42", tolerance: 2, unit: "cm" }, "45"), false);
  assert.equal(ER.checkQuestion({ kind: "blank", prompt: "[[Dewey|John Dewey]] wrote in [[1916]]." }, ["john dewey", "1916"]), true);
  assert.equal(ER.checkQuestion({ kind: "blank", prompt: "[[Dewey|John Dewey]] wrote in [[1916]]." }, ["dewey"]), false);
  assert.equal(ER.checkQuestion({ kind: "blank", prompt: "No blanks here." }, []), false);
});
t("validate, answerKey, recap, hintWarnings, a11y, and estimateTime support all 6 quiz kinds and custom ordering labels", () => {
  const mixedRoom = {
    type: "quiz",
    title: "Cross-Discipline Check",
    story: "Solve every question in the strongbox.",
    shuffleChoices: true,
    questions: [
      { kind: "short", prompt: "Who wrote Emile?", answers: "Rousseau | Jean-Jacques Rousseau", explain: "Published 1762" },
      { kind: "choice", prompt: "Capital of France?", choices: ["Lyon", "Paris"], correct: 1 },
      { kind: "truefalse", prompt: "Water boils at 100 °C at sea level.", tfCorrect: true, explain: "Standard atmospheric pressure" },
      { kind: "multi", prompt: "Select all prime numbers.", choices: ["2", "4", "7", "9"], correctSet: [0, 2] },
      { kind: "number", prompt: "Approximate value of pi?", numAnswer: "3.14", tolerance: 0.05, unit: "rad" },
      { kind: "blank", prompt: "[[John Dewey|Dewey]] published [[Democracy and Education]] in [[1916]].", explain: "Landmark text" }
    ]
  };
  const customOrder = {
    type: "ordering",
    title: "Scale",
    story: "Arrange the planets.",
    startLabel: "Smallest",
    endLabel: "Largest",
    items: [{ text: "Mercury", label: "2,440 km" }, { text: "Earth", label: "6,371 km" }]
  };
  assert.deepEqual(ER.validate({ meta: { title: "Multi" }, rooms: [mixedRoom, customOrder] }), []);

  // Validation catches invalid states for each new kind
  const badQuiz = {
    meta: { title: "Bad" },
    rooms: [{
      type: "quiz",
      title: "Broken",
      questions: [
        { kind: "truefalse", prompt: "Missing bool" },
        { kind: "multi", prompt: "Too few", choices: ["Only one"], correctSet: [0] },
        { kind: "multi", prompt: "None marked", choices: ["A", "B"], correctSet: [] },
        { kind: "number", prompt: "Bad num", numAnswer: "not-a-num", tolerance: -1 },
        { kind: "blank", prompt: "No blanks [[ ]] here" }
      ]
    }]
  };
  const errs = ER.validate(badQuiz).join("\n");
  assert.match(errs, /True or False/);
  assert.match(errs, /at least 2 choices/);
  assert.match(errs, /at least one correct choice/);
  assert.match(errs, /valid numeric answer/);
  assert.match(errs, /tolerance must be 0 or a positive number/);
  assert.match(errs, /\[\[blank\]\]/);

  // answerKey
  const key = ER.answerKey(mixedRoom);
  assert.match(key[2], /\*\*True\*\*/);
  assert.match(key[3], /\*\*2, 7\*\*/);
  assert.match(key[4], /\*\*3\.14 ± 0\.05 rad\*\*/);
  assert.match(key[5], /________ published ________ in ________\.  →  \*\*1\. John Dewey \/ Dewey; 2\. Democracy and Education; 3\. 1916\*\*/);
  assert.equal(ER.answerKey({ type: "quiz", questions: [{ kind: "number", prompt: "Count?", numAnswer: 42, tolerance: 0 }] })[0], "1. Count?  →  **42**");

  // recap
  const rec = ER.recap(mixedRoom);
  assert.equal(rec[2].text, "True. Standard atmospheric pressure");
  assert.equal(rec[3].text, "2, 7");
  assert.equal(rec[4].text, "3.14 ± 0.05 rad");
  assert.deepEqual(rec[5], { term: "John Dewey published Democracy and Education in 1916.", text: "Landmark text" });

  // hintWarnings: catches spoilers, avoids false positives
  assert.equal(ER.hintWarnings({ type: "quiz", questions: [{ kind: "truefalse", prompt: "Sky is blue.", tfCorrect: true }], hints: ["The statement is true."] }).length, 1);
  assert.equal(ER.hintWarnings({ type: "quiz", questions: [{ kind: "truefalse", prompt: "Sky is blue.", tfCorrect: true }], hints: ["Check whether this is true or false in your notes."] }).length, 0);
  assert.equal(ER.hintWarnings({ type: "quiz", questions: [{ kind: "multi", prompt: "Pick", choices: ["Mitosis", "Meiosis", "Osmosis"], correctSet: [0, 1] }], hints: ["Look closely at Mitosis."] }).length, 1);
  assert.equal(ER.hintWarnings({ type: "quiz", questions: [{ kind: "number", prompt: "Pi?", numAnswer: "3.14", tolerance: 0.05 }], hints: ["Try 3.14 here."] }).length, 1);
  assert.equal(ER.hintWarnings({ type: "quiz", questions: [{ kind: "number", prompt: "Two plus two?", numAnswer: "4" }], hints: ["Check Chapter 4 of the book."] }).length, 0);
  assert.equal(ER.hintWarnings({ type: "quiz", questions: [{ kind: "number", prompt: "Two plus two?", numAnswer: "4" }], hints: ["The answer is 4."] }).length, 1);
  assert.equal(ER.hintWarnings({ type: "quiz", questions: [{ kind: "blank", prompt: "[[Dewey]] wrote in [[1916]]." }], hints: ["Published in 1916."] }).length, 1);
  assert.equal(ER.hintWarnings({ type: "quiz", questions: [{ kind: "blank", prompt: "[[Dewey]] wrote in [[1916]]." }], hints: ["Think back to our early twentieth-century reading."] }).length, 0);

  // a11yDescribe & a11yHow & a11yCheck
  const desc = ER.a11yDescribe(mixedRoom);
  assert.match(desc[1].list[2], /True or False\./);
  assert.match(desc[1].list[3], /Select all that apply\. Choices: 2; 4; 7; 9\./);
  assert.match(desc[1].list[4], /Enter a number \(rad\)\./);
  assert.match(desc[1].list[5], /blank 1 published blank 2 in blank 3\. Fill in all 3 blanks\./);
  assert.ok(!JSON.stringify(desc).includes("3.14") && !JSON.stringify(desc).includes("1916"), "a11yDescribe never leaks numeric or cloze answers");
  assert.match(ER.a11yHow(mixedRoom), /select all that apply.*fill in every blank/i);

  const ordDesc = ER.a11yDescribe(customOrder, { order: [1, 0] });
  assert.match(ordDesc[1].text[0], /Smallest.*Largest/);
  assert.match(ER.a11yHow(customOrder), /from Smallest to Largest/);

  // a11yCheck should NOT falsely flag single-answer warning on truefalse/multi/number/blank
  assert.deepEqual(ER.a11yCheck({ intro: { story: "Intro." }, rooms: [mixedRoom] }), []);

  // estimateTime: 20s truefalse, 45s multi, 40s number, 25s/blank blank, 35s short/choice
  const tTf = ER.estimateTime({ rooms: [{ type: "quiz", questions: Array.from({ length: 12 }, () => ({ kind: "truefalse", prompt: "S", tfCorrect: true })) }] });
  const tMulti = ER.estimateTime({ rooms: [{ type: "quiz", questions: Array.from({ length: 12 }, () => ({ kind: "multi", prompt: "S", choices: ["A", "B"], correctSet: [0] })) }] });
  const tBlank = ER.estimateTime({ rooms: [{ type: "quiz", questions: Array.from({ length: 6 }, () => ({ kind: "blank", prompt: "[[a]] [[b]] [[c]]" })) }] });
  assert.ok(tMulti.minMinutes > tTf.minMinutes, `multi (${tMulti.minMinutes}m) should take longer than truefalse (${tTf.minMinutes}m)`);
  assert.ok(tBlank.minMinutes >= 6, `6x3 blanks should scale by blank count: ${tBlank.minMinutes}`);
});
t("Macro-Cycle 2: specimens look, pairs room, passage room, and ER.passageBank work across all shared helpers", () => {
  // 4th matching look: specimens
  assert.deepEqual(ER.LOOKS, ["cards", "books", "portraits", "specimens"]);
  assert.equal(ER.look({ look: "specimens", cards: [{ term: "x".repeat(60) }] }), "specimens");
  const specRoom = { type: "matching", title: "Cabinet", look: "specimens", story: "Examine the specimens.", cards: [{ term: "Quartz", clue: "Hard mineral." }, { term: "Calcite", clue: "Fizzes in acid." }] };
  assert.match(ER.a11yHow(specRoom), /specimens/);
  assert.match(ER.a11yDescribe(specRoom)[1].h, /specimens in the case/);

  // HINT_ROOMS includes pairs & passage
  assert.ok(ER.HINT_ROOMS.includes("pairs"));
  assert.ok(ER.HINT_ROOMS.includes("passage"));

  // Room Type #7: pairs
  const pairsRoom = {
    type: "pairs",
    title: "Element Symbols",
    story: "Connect each element to its symbol.",
    leftHeading: "Element",
    rightHeading: "Symbol",
    pairs: [
      { left: "Sodium", right: "Na", source: "Periodic Table", verified: false },
      { left: "Potassium", right: "K", source: "Periodic Table", verified: false },
      { left: "Oxygen", right: "O2", source: "Periodic Table", verified: false }
    ]
  };
  assert.deepEqual(ER.validate({ meta: { title: "Chem" }, rooms: [pairsRoom] }), []);
  const badPairs = ER.validate({ meta: { title: "Chem" }, rooms: [{ type: "pairs", title: "Bad", pairs: [{ left: "", right: "" }] }] }).join("\n");
  assert.match(badPairs, /at least 2 pairs/);
  assert.match(badPairs, /left item is empty/);
  assert.match(badPairs, /right partner is empty/);
  assert.deepEqual(ER.reviewItems({ rooms: [pairsRoom] }).map(x => [x.room, x.list, x.i]), [[0, "pairs", 0], [0, "pairs", 1], [0, "pairs", 2]]);
  assert.deepEqual(ER.answerKey(pairsRoom), ["1. Sodium → Na", "2. Potassium → K", "3. Oxygen → O2"]);
  assert.deepEqual(ER.recap(pairsRoom), [{ term: "Sodium", text: "Na" }, { term: "Potassium", text: "K" }, { term: "Oxygen", text: "O2" }]);
  assert.equal(ER.hintWarnings({ ...pairsRoom, hints: ["Match Sodium with Na."] }).length, 1);
  assert.equal(ER.hintWarnings({ ...pairsRoom, hints: ["Remember the Latin name for Sodium."] }).length, 0);
  assert.equal(ER.a11yHow(pairsRoom), "Match each item on the left to its partner on the right, then press the button on the lock.");
  const pDesc = ER.a11yDescribe(pairsRoom, { chosen: [1, null, null] });
  assert.equal(pDesc[1].h, "3 items in Element");
  assert.match(pDesc[1].list[0], /Sodium \(matched with \*\*K\*\*\)/);
  assert.match(pDesc[1].list[1], /Potassium \(not matched yet\)/);
  assert.equal(pDesc[2].h, "3 available matches in Symbol");
  assert.equal(pDesc[2].list.length, 3);
  const pEst = ER.estimateTime({ rooms: [pairsRoom] });
  assert.equal(pEst.tasks, 3);

  // Room Type #8: passage & ER.passageBank
  const passageRoom = {
    type: "passage",
    title: "Dewey's Thesis",
    story: "Restore the missing words.",
    passage: "[[John Dewey | Dewey]] published [[Democracy and Education]] in [[1916]] during his years at [[Columbia]].",
    wordBank: true,
    decoys: ["Plato", "columbia", "  ", "1896"],
    source: "Ch. 2",
    verified: false
  };
  const bank = ER.passageBank(passageRoom);
  assert.equal(bank.length, 6, "4 unique blanks + 2 unique non-empty decoys (case-insensitive dedupe dropped 'columbia')");
  assert.deepEqual([...bank].sort(), ["1896", "1916", "Columbia", "Democracy and Education", "John Dewey", "Plato"]);
  assert.deepEqual(ER.passageBank(passageRoom), bank, "passageBank is deterministic");
  assert.deepEqual(ER.validate({ meta: { title: "Lit" }, rooms: [passageRoom] }), []);
  assert.match(ER.validate({ meta: { title: "Lit" }, rooms: [{ type: "passage", title: "Empty", passage: "No blanks [[ ]] here." }] }).join("\n"), /at least one \[\[blank\]\]/);
  const pRev = ER.reviewItems({ rooms: [passageRoom] });
  assert.equal(pRev.length, 1);
  assert.equal(pRev[0].room, 0);
  assert.equal(pRev[0].list, "passage");
  assert.equal(pRev[0].i, 0);
  assert.equal(pRev[0].item, passageRoom);
  assert.deepEqual(ER.answerKey(passageRoom), ["Blank 1: John Dewey", "Blank 2: Democracy and Education", "Blank 3: 1916", "Blank 4: Columbia"]);
  assert.deepEqual(ER.recap(passageRoom), [{ term: "Dewey's Thesis", text: "John Dewey published Democracy and Education in 1916 during his years at Columbia." }]);
  assert.equal(ER.hintWarnings({ ...passageRoom, hints: ["It was published in 1916."] }).length, 1);
  assert.equal(ER.hintWarnings({ ...passageRoom, hints: ["Check the chronology from our first week of readings."] }).length, 0);
  assert.equal(ER.a11yHow(passageRoom), "Fill each blank in the manuscript by typing or choosing a word from the word bank, then press the button on the lock.");
  assert.equal(ER.a11yHow({ ...passageRoom, wordBank: false }), "Fill each blank in the manuscript, then press the button on the lock.");
  const mDesc = ER.a11yDescribe(passageRoom);
  assert.match(mDesc[1].text[0], /blank 1 published blank 2 in blank 3 during his years at blank 4\./);
  assert.deepEqual(mDesc[2].list, bank);
  const mDescNoBank = ER.a11yDescribe({ ...passageRoom, wordBank: false });
  assert.ok(!JSON.stringify(mDescNoBank).includes("1916"), "no word bank -> zero answers in a11yDescribe");
  const mEst = ER.estimateTime({ rooms: [passageRoom] });
  assert.equal(mEst.tasks, 4);
});
const SAMPLE = require("../content/foundations-of-education.json");
t("Macro-Cycle 3: ER.roomMix reports deterministic room types, question formats, and teacher summary label", () => {
  assert.deepEqual(ER.roomMix(null), { rooms: 0, roomTypes: [], questionKinds: [], label: "0 rooms" });
  const sampleMix = ER.roomMix(SAMPLE);
  assert.deepEqual(sampleMix, {
    rooms: 5,
    roomTypes: ["matching", "ordering", "sorting", "reflection"],
    questionKinds: [],
    label: "5 rooms (4 puzzle types)"
  });

  const mixed = ER.roomMix({
    rooms: [
      { type: "matching", title: "Specimens", look: "specimens" },
      { type: "pairs", title: "Pairs" },
      { type: "passage", title: "Manuscript" },
      {
        type: "quiz",
        title: "Strongbox 1",
        questions: [
          { kind: "short", prompt: "a" },
          { kind: "choice", prompt: "b" },
          { kind: "truefalse", prompt: "c" },
          { kind: "unknown-kind", prompt: "fallback-to-short" }
        ]
      },
      {
        type: "quiz",
        title: "Strongbox 2",
        questions: [
          { kind: "multi", prompt: "d" },
          { kind: "number", prompt: "e" },
          { kind: "blank", prompt: "[[f]]" }
        ]
      }
    ]
  });
  assert.deepEqual(mixed, {
    rooms: 5,
    roomTypes: ["matching", "pairs", "passage", "quiz"],
    questionKinds: ["short", "choice", "truefalse", "multi", "number", "blank"],
    label: "5 rooms (4 puzzle types · 6 question formats)"
  });

  const single = ER.roomMix({ rooms: [{ type: "quiz", questions: [{ kind: "number" }] }] });
  assert.equal(single.label, "1 room (1 puzzle type · 1 question format)");
  assert.deepEqual(ER.roomMix(SAMPLE), sampleMix, "deterministic");
});
t("estimateTime gives realistic deterministic classroom ranges, word/task counts, and pacing labels", () => {
  const sampleEst = ER.estimateTime(SAMPLE);
  assert.equal(sampleEst.rooms, 5);
  assert.equal(sampleEst.tasks, 30);
  assert.ok(sampleEst.words > 600 && sampleEst.words < 2000, "sample words: " + sampleEst.words);
  assert.ok(sampleEst.minMinutes >= 10 && sampleEst.maxMinutes > sampleEst.minMinutes, `range ${sampleEst.minMinutes}-${sampleEst.maxMinutes}`);
  assert.equal(sampleEst.label, `About ${sampleEst.minMinutes}–${sampleEst.maxMinutes} min · 5 rooms · 30 tasks`);
  assert.equal(sampleEst.pacing, "Full class period");
  assert.deepEqual(ER.estimateTime(SAMPLE), sampleEst, "deterministic");

  // Half-class activity (9–20 min): first 3 rooms of the sample
  const halfClass = ER.estimateTime({ intro: SAMPLE.intro, rooms: SAMPLE.rooms.slice(0, 3) });
  assert.equal(halfClass.rooms, 3);
  assert.equal(halfClass.tasks, 16);
  assert.equal(halfClass.pacing, "Half-class activity");

  // Empty / minimal bell-ringer floors at 2–4 min and uses singular grammar
  const empty = ER.estimateTime(null);
  assert.equal(empty.minMinutes, 2);
  assert.equal(empty.maxMinutes, 4);
  assert.equal(empty.pacing, "Quick bell-ringer");
  assert.equal(empty.label, "About 2–4 min · 0 rooms · 0 tasks");

  const bell = ER.estimateTime({ intro: { story: "Quick warm-up." }, rooms: [{ type: "quiz", title: "Warm-up", story: "Answer one question.", questions: [{ kind: "short", prompt: "Who wrote Emile?", answers: "Rousseau" }] }] });
  assert.equal(bell.minMinutes, 2);
  assert.equal(bell.maxMinutes, 4);
  assert.equal(bell.pacing, "Quick bell-ringer");
  assert.equal(bell.label, "About 2–4 min · 1 room · 1 task");

  // Cipher + larger multi-room scaling covers Full class period and Multi-session / homework
  const cipherRoom = { type: "cipher", title: "Telegraph", story: "Decode.", messages: Array.from({ length: 6 }, (_, i) => ({ text: `Secret message number ${i + 1} to decode.`, answers: "ans" })) };
  const fullClass = ER.estimateTime({ rooms: [cipherRoom, cipherRoom, cipherRoom, cipherRoom, cipherRoom] });
  assert.equal(fullClass.rooms, 5);
  assert.equal(fullClass.tasks, 30);
  assert.equal(fullClass.pacing, "Full class period");

  const huge = ER.estimateTime({ rooms: Array.from({ length: 12 }, () => cipherRoom) });
  assert.equal(huge.pacing, "Multi-session / homework");
  assert.ok(huge.minMinutes > 40);
});

/* ---------- class links ---------- */
const SITE = "https://sbstndalton.github.io/escape-the-old-schoolhouse/play.html";
const at = async (name, fn) => { await fn(); n++; console.log("  ✔ " + name); };
const kindOf = async p => { try { await p; return "opened"; } catch (e) { return e.kind || e.message; } };
const linkOf = async obj => "#play=1." + Buffer.from(require("zlib").deflateRawSync(Buffer.from(typeof obj === "string" ? obj : JSON.stringify(obj)))).toString("base64url");
(async () => {
  await at("a class link round-trips the sample exactly, starts with #play=1. and is about 7.3 KB", async () => {
    const link = await ER.toLink(SAMPLE, SITE);
    assert.ok(link.startsWith(SITE + "#play=1."), link.slice(0, 80));
    assert.match(link.slice(SITE.length), /^#play=1\.[A-Za-z0-9_-]+$/, "only characters that survive email and course systems");
    assert.ok(link.length > 6000 && link.length < 8500, "length " + link.length);
    assert.deepEqual(await ER.fromLink(link), SAMPLE);
    assert.deepEqual(ER.cleanConfig(SAMPLE), SAMPLE, "cleaning a valid escape room changes nothing");
    // zlib in Node reads it too, so the format is plain deflate-raw
    const data = link.split("#play=1.")[1];
    assert.deepEqual(JSON.parse(require("zlib").inflateRawSync(Buffer.from(data, "base64url"))), SAMPLE);
  });
  await at("a link is found in whatever a person pastes: the address, the code, a sentence, angle brackets", async () => {
    const link = await ER.toLink(SAMPLE, SITE), code = link.split("#play=")[1];
    for (const pasted of [link, "  " + link + "  ", `Here is the escape room: ${link}.`, `<${link}>`, code, "#play=" + code, link.replace("#play=1.", "#play=1%2E")])
      assert.deepEqual(await ER.fromLink(pasted), SAMPLE, pasted.slice(0, 60));
    assert.equal(ER.hasLink("https://example.com/"), false);
    assert.equal(await kindOf(ER.fromLink("https://example.com/page")), "not-link");
    assert.equal(await kindOf(ER.fromLink("")), "not-link");
  });
  await at("a cut-off or damaged link says so plainly, wherever it was cut", async () => {
    const link = await ER.toLink(SAMPLE, SITE), cut = [SITE.length + 8, SITE.length + 20, 200, 1000, 3000, 6000, link.length - 40, link.length - 3, link.length - 1];
    for (const at of cut) assert.equal(await kindOf(ER.fromLink(link.slice(0, at))), "incomplete", "cut at " + at);
    assert.equal(await kindOf(ER.fromLink(link.slice(0, 3000) + "AAAAAAAAAAAAAAA")), "incomplete");
    assert.equal(await kindOf(ER.fromLink(link.replace("#play=1.", "#play=2."))), "newer");
    assert.equal(await kindOf(ER.fromLink(SITE + "#play=")), "incomplete");
    assert.equal(await kindOf(ER.fromLink(await linkOf("not json at all"))), "incomplete");
    assert.equal(await kindOf(ER.fromLink(await linkOf([1, 2, 3]))), "invalid");
    assert.equal(await kindOf(ER.fromLink(await linkOf({ meta: { title: "x" }, rooms: [] }))), "invalid", "validated: an escape room needs a room");
    assert.match(ER.LINK_WORDS.incomplete, /^This class link is incomplete\. Ask your teacher to send it again\.$/);
  });
  await at("link content is untrusted: __preview and odd shapes are dropped, numbers stay numbers, sizes are capped", async () => {
    const bad = JSON.parse(JSON.stringify(SAMPLE));
    Object.assign(bad, { __preview: true, __proto__x: 1, constructor: "x" });
    bad["__proto__"] = { polluted: true };
    bad.scoring = { mode: "deductions", wrongPenalty: "<img src=x onerror=alert(1)>", hintPenalty: "5", minScore: { a: 1 } };
    bad.meta.title = { toString: "<b>" }; bad.rooms[0].cards = "not a list"; bad.rooms[1].hints = [{ x: 1 }, "<script>alert(1)</script>", 7];
    bad.rooms[2].items[0].text = "x".repeat(200000); bad.rooms[3].type = "constructor";
    const c = ER.cleanConfig(JSON.parse(JSON.stringify(bad).replace('"__proto__x"', '"__proto__"')));
    assert.equal(c.__preview, undefined); assert.equal(Object.getPrototypeOf(c), Object.prototype); assert.equal({}.polluted, undefined);
    assert.equal(c.constructor, Object, "an own 'constructor' key is dropped");
    assert.equal(c.scoring.wrongPenalty, undefined, "a penalty that isn't a number is dropped"); assert.equal(c.scoring.hintPenalty, 5); assert.equal(c.scoring.minScore, undefined);
    assert.equal(c.meta.title, undefined, "a title that isn't text is dropped");
    assert.deepEqual(c.rooms[0].cards, []); assert.deepEqual(c.rooms[1].hints, ["", "<script>alert(1)</script>", "7"], "texts stay texts (the game escapes them)");
    assert.equal(c.rooms[2].items[0].text.length, 50000);
    // nesting deeper than the format goes is cut off; huge lists are capped
    const deep = JSON.parse('{"rooms":[{"cards":['.repeat(400) + "]}]}".repeat(400));
    assert.equal(JSON.stringify(ER.cleanConfig(deep)).length < 200, true, "deep nesting is cut off");
    assert.ok(["incomplete", "invalid"].includes(await kindOf(ER.fromLink(await linkOf('{"rooms":' + "[".repeat(200000) + "]".repeat(200000) + "}")))), "very deep nesting can't break it");
    assert.equal(ER.cleanConfig({ rooms: Array.from({ length: 5000 }, () => ({ type: "quiz" })) }).rooms.length, 500);
    assert.throws(() => ER.cleanConfig("x")); assert.throws(() => ER.cleanConfig(null));

    // classroomPreset and defaults are strictly allowlisted and sanitized
    const withPreset = JSON.parse(JSON.stringify(SAMPLE));
    withPreset.classroomPreset = "supportive";
    withPreset.defaults = { clockHidden: true };
    const linkPreset = await ER.toLink(withPreset, SITE);
    const backPreset = await ER.fromLink(linkPreset);
    assert.equal(backPreset.classroomPreset, "supportive");
    assert.deepEqual(backPreset.defaults, { clockHidden: true });

    const hostilePreset = JSON.parse('{"classroomPreset":"<script>alert(1)</script>","defaults":{"clockHidden":1,"evil":"<img src=x>","__proto__":{"pollutedPreset":true},"constructor":"x"},"rooms":[]}');
    const cleanPreset = ER.cleanConfig(hostilePreset);
    assert.equal(cleanPreset.classroomPreset, undefined, "unknown classroomPreset is dropped");
    assert.deepEqual(cleanPreset.defaults, { clockHidden: true }, "only boolean clockHidden survives in defaults");
    assert.deepEqual(Object.keys(cleanPreset.defaults), ["clockHidden"]);
    assert.equal({}.pollutedPreset, undefined);
    assert.equal(ER.cleanConfig({ classroomPreset: "review", defaults: ["bad"], rooms: [] }).defaults, undefined, "array defaults dropped");
    assert.equal(ER.cleanConfig({ classroomPreset: "standard", defaults: "bad", rooms: [] }).defaults, undefined, "string defaults dropped");

    // Dynamic question fields & ordering labels round-trip cleanly and drop arbitrary/hostile keys
    const dynCfg = {
      meta: { title: "Dynamic STEM" },
      rooms: [
        {
          type: "quiz", title: "Lab", shuffleChoices: true,
          questions: [
            { kind: "truefalse", prompt: "Water is H2O.", tfCorrect: true, verified: false },
            { kind: "multi", prompt: "Primes", choices: ["2", "3", "4"], correctSet: [0, 1], verified: false },
            { kind: "number", prompt: "Boiling point", numAnswer: "100", tolerance: 0.5, unit: "°C", verified: false },
            { kind: "blank", prompt: "[[Dewey]] in [[1916]].", verified: false }
          ]
        },
        { type: "ordering", title: "Steps", startLabel: "First", endLabel: "Last", items: [{ text: "A" }, { text: "B" }] }
      ]
    };
    const dynBack = await ER.fromLink(await ER.toLink(dynCfg, SITE));
    assert.deepEqual(dynBack, dynCfg, "all 6 question kinds, shuffleChoices, and ordering labels round-trip identically");

    const dirtyDyn = ER.cleanConfig({
      arbitraryRoot: "drop me",
      rooms: [{
        type: "quiz", title: "Dirty", shuffleChoices: "<script>", arbitraryRoom: 123, startLabel: 999, endLabel: "Valid End",
        questions: [
          { kind: "<script>", prompt: "p", answers: "a", arbitraryQ: true, tfCorrect: "true", correctSet: ["<x>", -1, 1.5, 2, "0", 2], numAnswer: "<script>", tolerance: -5, unit: { bad: 1 } },
          { kind: "number", prompt: "ok", numAnswer: "3.14", tolerance: "0.05", unit: "m" }
        ]
      }]
    });
    assert.equal(dirtyDyn.arbitraryRoot, undefined);
    assert.equal(dirtyDyn.rooms[0].arbitraryRoom, undefined);
    assert.equal(dirtyDyn.rooms[0].shuffleChoices, undefined);
    assert.equal(dirtyDyn.rooms[0].startLabel, undefined);
    assert.equal(dirtyDyn.rooms[0].endLabel, "Valid End");
    const dq0 = dirtyDyn.rooms[0].questions[0];
    assert.equal(dq0.kind, "short", "unknown kind falls back to short");
    assert.equal(dq0.arbitraryQ, undefined);
    assert.equal(dq0.tfCorrect, undefined);
    assert.deepEqual(dq0.correctSet, [2, 0]);
    assert.equal(dq0.numAnswer, undefined);
    assert.equal(dq0.tolerance, undefined);
    assert.equal(dq0.unit, undefined);
    assert.equal(dirtyDyn.rooms[0].questions[1].numAnswer, "3.14");
    assert.equal(dirtyDyn.rooms[0].questions[1].tolerance, 0.05);
    assert.equal(dirtyDyn.rooms[0].questions[1].unit, "m");

    // Macro-Cycle 2: pairs, passage, and specimens round-trip cleanly through class links & cleanConfig
    const c2Cfg = {
      meta: { title: "Macro-Cycle 2" },
      rooms: [
        { type: "matching", title: "Display", look: "specimens", cards: [{ term: "Quartz", clue: "Mineral", verified: false }] },
        { type: "pairs", title: "Elements", leftHeading: "Name", rightHeading: "Symbol", pairs: [{ left: "Gold", right: "Au", source: "Table", verified: false }, { left: "Silver", right: "Ag", source: "Table", verified: false }] },
        { type: "passage", title: "Manuscript", passage: "[[Dewey]] wrote in [[1916]].", wordBank: true, decoys: ["Plato"], source: "Ch. 1", verified: false }
      ]
    };
    const c2Back = await ER.fromLink(await ER.toLink(c2Cfg, SITE));
    assert.deepEqual(c2Back, c2Cfg, "specimens, pairs, and passage round-trip identically");
    const dirtyC2 = ER.cleanConfig({
      rooms: [
        { type: "pairs", leftHeading: 123, rightHeading: "OK", evil: 1, pairs: [{ left: "A", right: "B", evilPair: 1 }] },
        { type: "passage", passage: "[[A]]", wordBank: "yes", verified: "yes", decoys: ["x", 9, { bad: 1 }] }
      ]
    });
    assert.equal(dirtyC2.rooms[0].leftHeading, undefined);
    assert.equal(dirtyC2.rooms[0].rightHeading, "OK");
    assert.equal(dirtyC2.rooms[0].evil, undefined);
    assert.deepEqual(dirtyC2.rooms[0].pairs, [{ left: "A", right: "B" }]);
    assert.equal(dirtyC2.rooms[1].wordBank, undefined, "non-boolean wordBank dropped");
    assert.equal(dirtyC2.rooms[1].verified, undefined, "non-boolean verified dropped");
    assert.deepEqual(dirtyC2.rooms[1].decoys, ["x", "9", ""]);
  });
  await at("a link that unpacks to something huge is refused (a 'zip bomb')", async () => {
    const big = await linkOf({ meta: { title: "x" }, rooms: [{ type: "quiz", title: "q", questions: [{ kind: "short", prompt: "p", answers: "a" }] }], pad: " ".repeat(30 * 1024 * 1024) });
    assert.ok(big.length < 60000, "the link itself is small: " + big.length);
    assert.equal(await kindOf(ER.fromLink(big)), "too-big");
    assert.equal(await kindOf(ER.fromLink("#play=1." + "A".repeat(2100000))), "too-big");
  });
  await at("without CompressionStream a link is still made (uncompressed) and read; a compressed one says the browser is too old", async () => {
    const keep = [globalThis.CompressionStream, globalThis.DecompressionStream], small = { meta: { title: "Tiny" }, rooms: [{ type: "quiz", title: "Q", questions: [{ kind: "short", prompt: "Who?", answers: "Dewey" }] }] };
    const zipped = await ER.toLink(small, SITE);
    try {
      globalThis.CompressionStream = undefined; globalThis.DecompressionStream = undefined;
      const plain = await ER.toLink(small, SITE);
      assert.ok(plain.length > zipped.length);
      assert.deepEqual(await ER.fromLink(plain), small);
      assert.equal(await kindOf(ER.fromLink(zipped)), "old-browser");
      assert.equal(await kindOf(ER.fromLink(plain.slice(0, plain.length - 10))), "incomplete");
    } finally { [globalThis.CompressionStream, globalThis.DecompressionStream] = keep; }
    assert.deepEqual(await ER.fromLink(await ER.toLink(small, SITE)), small);
  });
  await at("QR codes: the right size, finder squares in three corners, none when the link is too long, and they decode", async () => {
    const q = ER.qr("https://example.com/");
    assert.equal(q.size, q.version * 4 + 17);
    for (const [x, y] of [[0, 0], [q.size - 7, 0], [0, q.size - 7]]) { assert.equal(q.dark(x, y), true); assert.equal(q.dark(x + 1, y + 1), false); assert.equal(q.dark(x + 3, y + 3), true); }
    assert.equal(ER.qr("x".repeat(3000)), null); assert.equal(ER.qr("x".repeat(2000), { maxVersion: 25 }), null);
    assert.match(ER.qrSvg("hello", { label: "QR <code>" }), /^<svg [^>]*role="img" aria-label="QR &lt;code&gt;"/);
    let jsQR = null; try { jsQR = require("jsqr"); } catch (e) {}
    if (!jsQR) return console.log("      (jsqr isn't installed, so the codes weren't decoded)");
    const small = await ER.toLink({ meta: { title: "Tiny" }, rooms: [{ type: "quiz", title: "Q", questions: [{ kind: "short", prompt: "Who?", answers: "Dewey" }] }] }, SITE);
    for (const text of ["A", "https://example.com/", small, "é and ü: " + "z".repeat(600), "q".repeat(2900)]) {
      const c = ER.qr(text), s = 3, w = (c.size + 8) * s, px = new Uint8ClampedArray(w * w * 4);
      for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, d = c.dark(Math.floor(x / s) - 4, Math.floor(y / s) - 4); px[i] = px[i + 1] = px[i + 2] = d ? 0 : 255; px[i + 3] = 255; }
      const r = jsQR(px, w, w); assert.ok(r, "decodes (version " + c.version + ")"); assert.equal(r.data, text);
    }
  });
  await at("the test class link in SCREEN-READER-TESTS.md opens the escape room the script describes", async () => {
    const doc = require("fs").readFileSync(require("path").join(__dirname, "..", "SCREEN-READER-TESTS.md"), "utf8");
    const links = [...new Set(doc.match(/https:\/\/\S+?#play=[\w.-]+/g) || [])];
    assert.equal(links.length, 1, "one test link");
    assert.ok(links[0].startsWith(SITE + "#play=1."));
    const c = await ER.fromLink(links[0]);
    assert.equal(c.meta.title, "Screen reader test"); assert.equal(c.finish.exitPassword, "LISTEN42");
    const room = c.rooms[0];
    assert.equal(room.type, "quiz"); assert.equal(room.hintsEnabled, true); assert.equal(room.hints[0], "Read each question again slowly.");
    assert.equal(room.questions[0].prompt, "What is 2 + 2? Type the number."); assert.ok(ER.accepted(room.questions[0].answers).includes("4"));
    assert.equal(room.questions[1].prompt, "Which of these is a color?"); assert.equal(room.questions[1].choices[room.questions[1].correct], "Blue");
    assert.ok(room.questions.every(q => q.verified === false), "nothing in it is marked as checked");
  });
  console.log(`\n${n} passed, 0 failed.`);
})().catch(e => { console.error("  ✘ " + e.stack); process.exit(1); });
