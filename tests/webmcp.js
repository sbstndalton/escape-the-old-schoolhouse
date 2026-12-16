// Tests for the teacher editor's WebMCP bridge (ui-sdk agent tools + escape-room drafting tools).
// Run with `node tests/webmcp.js` or `npm test`.
const playwright = require("playwright");
const engine = playwright[["chromium", "firefox", "webkit"].includes(process.env.BROWSER) ? process.env.BROWSER : "chromium"];
const assert = require("assert/strict");
const { start } = require("../scripts/serve.js");

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✔ ${name}`); }
  catch (e) { failed++; console.log(`  ✘ ${name}\n      ${String(e.stack || e).split("\n").slice(0, 5).join("\n      ")}`); }
}

let base, browser;
async function fresh(url = "/editor.html") {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(require("./skip-ask.js"));
  await ctx.addInitScript(() => {
    const tools = new Map();
    const modelContext = {
      _tools: tools,
      async registerTool(def) { tools.set(def.name, def); },
      async unregisterTool(name) { tools.delete(name); }
    };
    Object.defineProperty(document, "modelContext", { value: modelContext, configurable: true });
  });
  const page = await ctx.newPage();
  page.errors = [];
  page.external = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("dialog", d => { page.errors.push("native dialog: " + d.message()); d.dismiss().catch(() => {}); });
  page.on("request", r => { if (!r.url().startsWith(base) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) page.external.push(r.url()); });
  await page.goto(base + url);
  return { ctx, page };
}

(async () => {
  const srv = await start(0);
  base = "http://127.0.0.1:" + srv.address().port;
  browser = await engine.launch();
  console.log(`\nRunning WebMCP editor tests on ${base}\n`);

  await test("registers ui-sdk and escape-room WebMCP tools on document.modelContext", async () => {
    const { ctx, page } = await fresh();
    const info = await page.evaluate(() => {
      const names = [...document.modelContext._tools.keys()];
      const status = window.escapeRoomMCP.status();
      const getDef = document.modelContext._tools.get("get_escape_room");
      const removeDef = document.modelContext._tools.get("remove_room");
      const estDef = document.modelContext._tools.get("estimate_playtime");
      const guideDef = document.modelContext._tools.get("preview_study_guide_import");
      const searchDef = document.modelContext._tools.get("search_escape_room");
      const presetDef = document.modelContext._tools.get("list_classroom_presets");
      const applyPresetDef = document.modelContext._tools.get("apply_classroom_preset");
      const importGuideDef = document.modelContext._tools.get("import_study_guide_rooms");
      const listTplDef = document.modelContext._tools.get("list_room_templates");
      const addTplDef = document.modelContext._tools.get("add_room_from_template");
      return {
        names,
        status,
        getReadOnly: getDef?.annotations?.readOnlyHint,
        removeDestructive: removeDef?.annotations?.destructiveHint,
        estReadOnly: estDef?.annotations?.readOnlyHint,
        guideReadOnly: guideDef?.annotations?.readOnlyHint,
        searchReadOnly: searchDef?.annotations?.readOnlyHint,
        presetReadOnly: presetDef?.annotations?.readOnlyHint,
        applyConsequential: applyPresetDef?.annotations?.consequentialHint,
        importConsequential: importGuideDef?.annotations?.consequentialHint,
        listTplReadOnly: listTplDef?.annotations?.readOnlyHint,
        addTplConsequential: addTplDef?.annotations?.consequentialHint
      };
    });
    assert.equal(info.status.webmcpAvailable, true);
    for (const name of [
      "snapshot", "query", "act",
      "get_escape_room", "draft_escape_room_meta", "upsert_room",
      "remove_room", "check_escape_room", "estimate_playtime", "preview_study_guide_import",
      "search_escape_room", "list_classroom_presets",
      "apply_classroom_preset", "import_study_guide_rooms",
      "list_room_templates", "add_room_from_template",
      "open_teacher_review", "undo_assistant_draft"
    ]) {
      assert.ok(info.names.includes(name), `missing WebMCP tool: ${name}`);
    }
    assert.equal(info.getReadOnly, true);
    assert.equal(info.removeDestructive, true);
    assert.equal(info.estReadOnly, true);
    assert.equal(info.guideReadOnly, true);
    assert.equal(info.searchReadOnly, true);
    assert.equal(info.presetReadOnly, true);
    assert.equal(info.applyConsequential, true);
    assert.equal(info.importConsequential, true);
    assert.equal(info.listTplReadOnly, true);
    assert.equal(info.addTplConsequential, true);
    assert.deepEqual(page.errors, []);
    assert.deepEqual(page.external, []);
    await ctx.close();
  });

  await test("assistant drafts rooms with verified forced to false and hands off to Check your facts", async () => {
    const { ctx, page } = await fresh();
    const metaRes = await page.evaluate(async () => {
      const tool = document.modelContext._tools.get("draft_escape_room_meta");
      const out = await tool.execute({
        title: "Cognitive Development Lab",
        course: "EDUC 210",
        exitPassword: "PIAGET1952"
      });
      return out.structuredContent;
    });
    assert.equal(metaRes.ok, true);
    assert.equal(metaRes.meta.title, "Cognitive Development Lab");

    const roomRes = await page.evaluate(async () => {
      const tool = document.modelContext._tools.get("upsert_room");
      const out = await tool.execute({
        roomNumber: 1,
        type: "matching",
        title: "The Stage Bookshelf",
        story: "Match each developmental milestone clue to the stage on the shelf.",
        look: "books",
        codeWord: "GROW",
        cards: [
          { term: "Sensorimotor", detail: "0-2 yrs", clue: "Object permanence develops here.", source: "Ch. 4, p. 112", verified: true },
          { term: "Preoperational", detail: "2-7 yrs", clue: "Symbolic play and egocentrism.", source: "Ch. 4, p. 116", verified: true },
          { term: "Concrete Operational", detail: "7-11 yrs", clue: "Conservation tasks are mastered.", source: "Ch. 4, p. 120", verified: true },
          { term: "Formal Operational", detail: "12+ yrs", clue: "Abstract hypothetical reasoning.", source: "Ch. 4, p. 124", verified: true },
          { term: "Behaviorism", detail: "Decoy", clue: "", source: "Ch. 2", verified: true }
        ]
      });
      return { res: out.structuredContent, cards: window.cfg.rooms[0].cards };
    });
    assert.equal(roomRes.res.ok, true);
    assert.match(roomRes.res.answerKey[0], /\*\*GROW\*\*/);
    assert.deepEqual(roomRes.res.validationErrors, []);
    assert.ok(roomRes.cards.every(c => c.verified === false), "all agent-drafted items must stay verified: false");

    const reviewRes = await page.evaluate(async () => {
      const tool = document.modelContext._tools.get("open_teacher_review");
      return (await tool.execute({ destination: "facts" })).structuredContent;
    });
    assert.equal(reviewRes.ok, true);
    await page.waitForSelector("#wiz-agent-note");
    assert.match(await page.textContent("#wiz-agent-note"), /Assistant draft ready to review/);
    assert.match(await page.textContent("#wiz-h1"), /Check your facts/);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  await test("agent cannot check human verification boxes via ui-sdk act, but the teacher can", async () => {
    const { ctx, page } = await fresh("/editor.html?mode=advanced");
    await page.click('#nav .item:has-text("1.") .pull');
    await page.waitForSelector(".verify label.chk");

    const attempt = await page.evaluate(async () => {
      const snap = window.escapeRoomMCP.agent.snapshot();
      const box = snap.find(c => c.component === "checkbox" && /I checked this is correct/i.test(c.label || ""));
      const res = await window.escapeRoomMCP.agent.act({
        steps: [{ ref: box.ref, action: "setChecked", args: [true] }]
      });
      return { found: !!box, res, verified: window.cfg.rooms[0].cards[0].verified };
    });
    assert.equal(attempt.found, true);
    assert.equal(attempt.res.ok, false, "bridge allow must refuse agent verification");
    assert.equal(attempt.verified, false, "item must remain unverified after agent attempt");

    await page.locator('.verify label.chk').first().click();
    const afterHuman = await page.evaluate(() => window.cfg.rooms[0].cards[0].verified);
    assert.equal(afterHuman, true, "human teacher can verify the item");
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  await test("remove_room asks the teacher with an accessible dialog, and undo_assistant_draft restores prior state", async () => {
    const { ctx, page } = await fresh();
    const beforeTitle = await page.evaluate(() => window.cfg.meta.title);

    await page.evaluate(async () => {
      await window.escapeRoomMCP.call("draft_escape_room_meta", { title: "Temporary Assistant Draft" });
    });
    assert.equal(await page.evaluate(() => window.cfg.meta.title), "Temporary Assistant Draft");

    // Start remove_room and click Cancel in the accessible AlertDialog
    const cancelPromise = page.evaluate(() => window.escapeRoomMCP.call("remove_room", { roomNumber: 2 }));
    await page.waitForSelector("#ask-cancel");
    await page.click("#ask-cancel");
    const cancelRes = await cancelPromise;
    assert.equal(cancelRes.ok, false);
    assert.equal(cancelRes.cancelled, true);
    assert.equal(await page.evaluate(() => window.cfg.rooms.length), 5);

    // Undo assistant draft through the Check your facts banner button
    await page.evaluate(() => window.escapeRoomMCP.call("open_teacher_review", { destination: "facts" }));
    await page.waitForSelector("#wiz-undo-agent");
    await page.click("#wiz-undo-agent");
    await page.waitForSelector("#ask-ok");
    await page.click("#ask-ok");
    await page.waitForFunction(t => window.cfg.meta.title === t, beforeTitle);
    assert.equal(await page.locator("#wiz-agent-note").count(), 0);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  await test("estimate_playtime and preview_study_guide_import stay read-only and keep verified: false", async () => {
    const { ctx, page } = await fresh();
    const out = await page.evaluate(async () => {
      const before = JSON.stringify(window.cfg);
      const est = (await document.modelContext._tools.get("estimate_playtime").execute({})).structuredContent;
      const preview = (await document.modelContext._tools.get("preview_study_guide_import").execute({
        text: "# Key Terms\nDewey: Learning by doing\nMontessori: Prepared environment\n\n## Timeline\n1762: Emile\n1916: Democracy and Education"
      })).structuredContent;
      const search = (await document.modelContext._tools.get("search_escape_room").execute({
        query: "Dewey",
        filter: "unchecked"
      })).structuredContent;
      const presets = (await document.modelContext._tools.get("list_classroom_presets").execute({})).structuredContent;
      const after = JSON.stringify(window.cfg);
      return { unchanged: before === after, est, preview, search, presets };
    });
    assert.equal(out.unchanged, true, "read-only tools must never mutate window.cfg");
    assert.equal(out.est.rooms, 5);
    assert.ok(out.est.minMinutes >= 10 && out.est.maxMinutes > out.est.minMinutes);
    assert.match(out.est.label, /^About \d+–\d+ min · 5 rooms · 30 tasks$/);
    assert.equal(out.preview.applied, false);
    assert.equal(out.preview.rooms.length, 2);
    assert.ok(out.preview.rooms[0].cards.every(c => c.verified === false));
    assert.ok(out.preview.rooms[1].items.every(it => it.verified === false));
    assert.ok(out.search.matches.length >= 1 && out.search.matches.every(m => m.verified === false));
    assert.equal(out.search.nextUnchecked.roomIndex, 0);
    assert.deepEqual(out.presets.presets.map(p => p.id), ["standard", "supportive", "review"]);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  await test("apply_classroom_preset and import_study_guide_rooms enforce verified: false and roll back cleanly via undo_assistant_draft", async () => {
    const { ctx, page } = await fresh();
    const beforeCount = await page.evaluate(() => window.cfg.rooms.length);

    const presetRes = await page.evaluate(async () => {
      const out = await document.modelContext._tools.get("apply_classroom_preset").execute({ presetId: "supportive" });
      return {
        res: out.structuredContent,
        clockHidden: window.cfg.defaults?.clockHidden,
        hintsOn: window.cfg.rooms[0].hintsEnabled,
        allUnverified: window.cfg.rooms[0].cards.every(c => c.verified === false)
      };
    });
    assert.equal(presetRes.res.ok, true);
    assert.equal(presetRes.clockHidden, true);
    assert.equal(presetRes.hintsOn, true);
    assert.equal(presetRes.allUnverified, true);

    const importRes = await page.evaluate(async () => {
      const out = await document.modelContext._tools.get("import_study_guide_rooms").execute({
        text: "**Unit Glossary**\n- Constructivism — Learners build knowledge actively.\n• Behaviorism – Learning shaped by reinforcement.\nVerified: yes\n\n**Timeline**\n1896–1904: Laboratory School\n1916: Democracy and Education"
      });
      const added = window.cfg.rooms.slice(-2);
      return {
        res: out.structuredContent,
        totalRooms: window.cfg.rooms.length,
        addedUnverified: added[0].cards.every(c => c.verified === false) && added[1].items.every(it => it.verified === false)
      };
    });
    assert.equal(importRes.res.ok, true);
    assert.equal(importRes.res.importedCount, 2);
    assert.equal(importRes.totalRooms, beforeCount + 2);
    assert.equal(importRes.addedUnverified, true, "imported study-guide items must all stay verified: false");
    await page.waitForSelector("#wiz-agent-note");
    assert.match(await page.textContent("#wiz-h1"), /Check your facts/);

    // Undo assistant draft restores original room count and clears preset draft
    const undoRes = await page.evaluate(() => window.escapeRoomMCP.undoDraft({ skipConfirm: true }));
    assert.equal(undoRes.ok, true);
    assert.equal(await page.evaluate(() => window.cfg.rooms.length), beforeCount);
    assert.equal(await page.evaluate(() => window.cfg.classroomPreset), undefined);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  await test("upsert_room preserves all 6 quiz kinds, shuffleChoices, and ordering startLabel/endLabel while forcing verified: false", async () => {
    const { ctx, page } = await fresh();
    const out = await page.evaluate(async () => {
      const upsert = document.modelContext._tools.get("upsert_room");
      const qRes = (await upsert.execute({
        type: "quiz",
        title: "STEM Strongbox",
        story: "Answer all six question types to open the lock.",
        shuffleChoices: true,
        questions: [
          { kind: "short", prompt: "Who wrote Emile?", answers: ["Rousseau", "Jean-Jacques Rousseau"], verified: true },
          { kind: "choice", prompt: "SI unit of force?", choices: ["Joule", "Newton", "Watt"], correct: 1, verified: true },
          { kind: "truefalse", prompt: "Water boils at 100 °C at sea level.", tfCorrect: true, verified: true },
          { kind: "multi", prompt: "Select all prime numbers.", choices: ["2", "4", "7", "9"], correctSet: [0, 2], verified: true },
          { kind: "number", prompt: "Approximate pi?", numAnswer: "3.14", tolerance: 0.05, unit: "rad", verified: true },
          { kind: "blank", prompt: "[[John Dewey|Dewey]] published [[Democracy and Education]] in [[1916]].", verified: true }
        ]
      })).structuredContent;
      const oRes = (await upsert.execute({
        type: "ordering",
        title: "Planetary Scale",
        story: "Order the planets by diameter.",
        startLabel: "Smallest",
        endLabel: "Largest",
        items: [
          { text: "Mercury", label: "4,879 km", verified: true },
          { text: "Earth", label: "12,742 km", verified: true }
        ]
      })).structuredContent;
      const rooms = window.cfg.rooms;
      return { qRes, oRes, quiz: rooms[rooms.length - 2], ordering: rooms[rooms.length - 1] };
    });

    assert.equal(out.qRes.ok, true);
    assert.deepEqual(out.qRes.validationErrors, []);
    assert.equal(out.quiz.shuffleChoices, true);
    assert.deepEqual(out.quiz.questions.map(q => q.kind), ["short", "choice", "truefalse", "multi", "number", "blank"]);
    assert.equal(out.quiz.questions[2].tfCorrect, true);
    assert.deepEqual(out.quiz.questions[3].correctSet, [0, 2]);
    assert.equal(out.quiz.questions[4].numAnswer, "3.14");
    assert.equal(out.quiz.questions[4].tolerance, 0.05);
    assert.equal(out.quiz.questions[4].unit, "rad");
    assert.ok(out.quiz.questions.every(q => q.verified === false), "every quiz question must be forced verified: false");
    assert.match(out.qRes.answerKey[2], /\*\*True\*\*/);
    assert.match(out.qRes.answerKey[3], /\*\*2, 7\*\*/);
    assert.match(out.qRes.answerKey[4], /\*\*3\.14 ± 0\.05 rad\*\*/);

    assert.equal(out.oRes.ok, true);
    assert.deepEqual(out.oRes.validationErrors, []);
    assert.equal(out.ordering.startLabel, "Smallest");
    assert.equal(out.ordering.endLabel, "Largest");
    assert.ok(out.ordering.items.every(it => it.verified === false), "every ordering item must be forced verified: false");
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  await test("upsert_room supports pairs, passage, and specimens look while strictly forcing verified: false", async () => {
    const { ctx, page } = await fresh();
    const out = await page.evaluate(async () => {
      const upsert = document.modelContext._tools.get("upsert_room");
      const specRes = (await upsert.execute({
        type: "matching",
        title: "Specimen Cabinet",
        story: "Match each mineral specimen to its clue.",
        look: "specimens",
        cards: [
          { term: "Quartz", detail: "SiO2", clue: "Scratches glass easily.", verified: true },
          { term: "Calcite", detail: "CaCO3", clue: "Fizzes in dilute acid.", verified: true }
        ]
      })).structuredContent;
      const pairsRes = (await upsert.execute({
        type: "pairs",
        title: "Chemical Symbols",
        story: "Connect each element to its symbol.",
        leftHeading: "Element",
        rightHeading: "Symbol",
        pairs: [
          { left: "Sodium", right: "Na", source: "Table", verified: true },
          { left: "Potassium", right: "K", source: "Table", verified: true }
        ]
      })).structuredContent;
      const passRes = (await upsert.execute({
        type: "passage",
        title: "Historic Manuscript",
        story: "Restore the missing terms in the manuscript.",
        passage: "[[John Dewey|Dewey]] published [[Democracy and Education]] in [[1916]].",
        wordBank: true,
        decoys: ["Plato", "1896"],
        source: "Ch. 1",
        verified: true
      })).structuredContent;
      const rooms = window.cfg.rooms;
      return {
        specRes, pairsRes, passRes,
        spec: rooms[rooms.length - 3],
        pairs: rooms[rooms.length - 2],
        passage: rooms[rooms.length - 1]
      };
    });

    assert.equal(out.specRes.ok, true);
    assert.deepEqual(out.specRes.validationErrors, []);
    assert.equal(out.spec.look, "specimens");
    assert.ok(out.spec.cards.every(c => c.verified === false));

    assert.equal(out.pairsRes.ok, true);
    assert.deepEqual(out.pairsRes.validationErrors, []);
    assert.equal(out.pairs.leftHeading, "Element");
    assert.equal(out.pairs.rightHeading, "Symbol");
    assert.deepEqual(out.pairsRes.answerKey, ["1. Sodium → Na", "2. Potassium → K"]);
    assert.ok(out.pairs.pairs.every(p => p.verified === false));

    assert.equal(out.passRes.ok, true);
    assert.deepEqual(out.passRes.validationErrors, []);
    assert.equal(out.passage.wordBank, true);
    assert.deepEqual(out.passage.decoys, ["Plato", "1896"]);
    assert.equal(out.passage.verified, false, "passage room itself must be forced verified: false");
    assert.deepEqual(out.passRes.answerKey, ["Blank 1: John Dewey", "Blank 2: Democracy and Education", "Blank 3: 1916"]);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  await test("list_room_templates and add_room_from_template expose all 10 templates, keep verified: false, and roll back via undo_assistant_draft", async () => {
    const { ctx, page } = await fresh();
    const beforeCount = await page.evaluate(() => window.cfg.rooms.length);

    const listed = await page.evaluate(async () => {
      const before = JSON.stringify(window.cfg);
      const listTool = document.modelContext._tools.get("list_room_templates");
      const all = (await listTool.execute({})).structuredContent;
      const stem = (await listTool.execute({ discipline: "STEM/Math" })).structuredContent;
      return { unchanged: before === JSON.stringify(window.cfg), all, stem };
    });
    assert.equal(listed.unchanged, true, "list_room_templates must be strictly read-only");
    assert.equal(listed.all.disciplines.length, 6);
    assert.equal(listed.all.templates.length, 10);
    assert.ok(listed.all.templates.every(t => t.id && t.name && t.desc && t.roomType && Array.isArray(t.disciplines) && t.itemSummary));
    assert.ok(listed.stem.templates.length >= 2 && listed.stem.templates.every(t => t.disciplines.includes("STEM/Math")));

    const added = await page.evaluate(async () => {
      const addTool = document.modelContext._tools.get("add_room_from_template");
      const bad = (await addTool.execute({ templateId: "no-such-template" })).structuredContent;
      const r1 = (await addTool.execute({ templateId: "pairs-board", title: "Biology Terms" })).structuredContent;
      const r2 = (await addTool.execute({ templateId: "cloze-manuscript", title: "Lab Summary" })).structuredContent;
      const rooms = window.cfg.rooms;
      return {
        bad,
        r1,
        r2,
        totalRooms: rooms.length,
        pairsRoom: rooms[rooms.length - 2],
        passageRoom: rooms[rooms.length - 1]
      };
    });
    assert.equal(added.bad.ok, false);
    assert.equal(added.r1.ok, true);
    assert.equal(added.r2.ok, true);
    assert.equal(added.totalRooms, beforeCount + 2);
    assert.equal(added.pairsRoom.type, "pairs");
    assert.equal(added.pairsRoom.title, "Biology Terms");
    assert.equal(added.pairsRoom.pairs.length, 5);
    assert.ok(added.pairsRoom.pairs.every(p => p.verified === false && !p.left && !p.right));
    assert.equal(added.passageRoom.type, "passage");
    assert.equal(added.passageRoom.title, "Lab Summary");
    assert.equal(added.passageRoom.verified, false);
    assert.equal(added.passageRoom.passage, "");
    assert.ok(added.r2.report.roomMix && added.r2.report.roomMix.roomTypes.includes("pairs") && added.r2.report.roomMix.roomTypes.includes("passage"));

    // Undo assistant draft rolls back both template additions cleanly
    const undoRes = await page.evaluate(() => window.escapeRoomMCP.undoDraft({ skipConfirm: true }));
    assert.equal(undoRes.ok, true);
    assert.equal(await page.evaluate(() => window.cfg.rooms.length), beforeCount);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  await browser.close();
  srv.close();
  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
})();
