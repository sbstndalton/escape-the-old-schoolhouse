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
      return {
        names,
        status,
        getReadOnly: getDef?.annotations?.readOnlyHint,
        removeDestructive: removeDef?.annotations?.destructiveHint
      };
    });
    assert.equal(info.status.webmcpAvailable, true);
    for (const name of [
      "snapshot", "query", "act",
      "get_escape_room", "draft_escape_room_meta", "upsert_room",
      "remove_room", "check_escape_room", "open_teacher_review", "undo_assistant_draft"
    ]) {
      assert.ok(info.names.includes(name), `missing WebMCP tool: ${name}`);
    }
    assert.equal(info.getReadOnly, true);
    assert.equal(info.removeDestructive, true);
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

  await browser.close();
  srv.close();
  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
})();
