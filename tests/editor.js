// Automated tests for the teacher editor (editor.html). Run with `npm test`.
const playwright = require("playwright");
const engine = playwright[["chromium", "firefox", "webkit"].includes(process.env.BROWSER) ? process.env.BROWSER : "chromium"];   // BROWSER=webkit npm test also runs the editor in WebKit
const assert = require("assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { start } = require("../scripts/serve.js");
const ER = require("../src/shared.js");

const SHOTS = path.join(__dirname, "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "escape-editor-"));
// After a solve the game waits for the player: "Go through the door" (#onward) moves on.
const door = async (game, heading) => { await game.click("#onward"); await game.locator("#stage h2", { hasText: heading }).waitFor(); };

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✔ ${name}`); }
  catch (e) { failed++; console.log(`  ✘ ${name}\n      ${String(e.stack || e).split("\n").slice(0, 4).join("\n      ")}`); }
}

const QUIZ_TEXT = `Q: Who wrote Democracy and Education?
A: John Dewey | Dewey
Source: Test source p. 1
Verified: yes

Q: Which philosophy is built around the "Great Books"?
- Essentialism
* Perennialism
- Existentialism
Source: Test source p. 2
Verified: yes`;

async function openEditor(browser, base) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("dialog", d => { page.errors.push("native dialog: " + d.message()); d.dismiss(); });   // the editor asks on its own slips now
  await page.goto(base + "/editor.html?mode=advanced");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  return page;
}
async function download(page, clickSelector) {
  // Exporting a draft asks first on an in-app slip ("Export anyway"); a teacher would press it, so the helper does too.
  const [dl] = await Promise.all([page.waitForEvent("download"), (async () => {
    await page.click(clickSelector); await page.waitForTimeout(50);
    // up to two slips: the exit password (changed sample or none yet), then the unchecked-items one
    for (let i = 0; i < 2; i++) { if (!(await page.locator(".modal #ask-ok").count())) break; await page.click("#ask-ok"); await page.waitForTimeout(50); }
  })()]);
  const file = path.join(TMP, dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}
// New blank escape room with one quiz room filled from QUIZ_TEXT, everything verified.
async function makeQuizRoom(page) {
  await page.click("#btn-new"); await page.click("#new-blank");
  await page.fill("text=Escape room title >> xpath=.. >> input", "Chapter 3 Review");
  await page.click("#nav .item:has-text('Finish & grading')");
  await page.fill("text=Exit password >> xpath=.. >> input", "MANN1837");
  await page.click("#nav .item:has-text('1.')");
  await page.click("text=Edit all questions as text");
  await page.fill("#quiz-text", QUIZ_TEXT);
  await page.click("text=Use this text");
  // New questions come back un-checked; tick them the way the teacher would.
  for (const box of await page.locator(".entry .verify label.chk").all()) await box.click();
}

(async () => {
  const server = await start(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await engine.launch();
  // every page starts as a returning visitor: the first-visit accessibility prompt is tested in tests/a11y-prompt.js
  const plainPage = browser.newPage.bind(browser);
  browser.newPage = async (...a) => { const p = await plainPage(...a); await p.addInitScript(require("./skip-ask.js")); return p; };
  console.log("\nEscape room editor tests\n");

  await test("opens with the sample content, all 45 items unchecked", async () => {
    const page = await openEditor(browser, base);
    assert.match(await page.textContent("#meter"), /0 \/ 45 checked/);
    assert.equal(await page.locator("#nav .item:has-text('to check')").count(), 5);
    await page.click("#nav .item:has-text('1.')");
    assert.match(await page.textContent("#answer-key"), /Lock combination: LEARN/);
    await page.screenshot({ path: path.join(SHOTS, "editor-room.png") });
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("checking an item counts it; editing it afterwards un-checks it", async () => {
    const page = await openEditor(browser, base);
    await page.click("#nav .item:has-text('1.')");
    const first = page.locator(".entry").first();
    await first.locator("text=I checked this is correct").click();
    assert.match(await page.textContent("#meter"), /1 \/ 45/);
    await first.locator("textarea").first().fill("Changed clue text");
    assert.match(await page.textContent("#meter"), /0 \/ 45/);
    assert.equal(await first.locator(".verify input[type=checkbox]").isChecked(), false);
    await page.close();
  });

  await test("changing a code word updates the lock combination", async () => {
    const page = await openEditor(browser, base);
    await page.click("#nav .item:has-text('1.')");
    await page.click("#tab-lock");
    await page.fill("text=Code word (optional) >> xpath=.. >> input", "STUDY");
    assert.match(await page.textContent("#answer-key"), /Lock combination: STUDY/);
    await page.close();
  });

  await test("quiz questions can be written as plain text", async () => {
    const page = await openEditor(browser, base);
    await makeQuizRoom(page);
    assert.equal(await page.locator(".entry").count(), 2);
    assert.match(await page.textContent("#meter"), /2 \/ 2 checked/);
    await page.screenshot({ path: path.join(SHOTS, "editor-quiz.png"), fullPage: true });
    await page.close();
  });

  await test("problems are shown instead of exporting a broken game", async () => {
    const page = await openEditor(browser, base);
    await page.click("#btn-new"); await page.click("#new-blank");   // blank question has no answer
    await page.click("#btn-preview");
    assert.match(await page.textContent(".overlay"), /needs at least one accepted answer/);
    await page.close();
  });

  await test("exported game plays: quiz lock, exit password, no draft notice when all checked", async () => {
    const page = await openEditor(browser, base);
    await makeQuizRoom(page);
    await page.click("#btn-export");
    const file = await download(page, "#export-html");
    assert.equal(path.basename(file), "Chapter-3-Review.html");
    const html = fs.readFileSync(file, "utf8");
    assert.equal(ER.configFromHtml(html).meta.title, "Chapter 3 Review");

    const game = await browser.newPage();
    const errors = []; game.on("pageerror", e => errors.push(e.message));
    await game.goto("file://" + file);
    assert.equal(await game.isHidden("#draft"), true, "draft notice should be hidden");
    await game.click("#begin");
    await game.fill("input[name=q0]", "dewey");
    await game.check("input[name=q1][value='0']");                    // wrong choice
    await game.click("#try");
    assert.match(await game.textContent("#msg"), /1 of 2 answers are correct/);
    await game.check("input[name=q1][value='1']");
    await game.click("#try"); await door(game, "You Escaped");
    assert.match(await game.textContent("#stage"), /You Escaped!/);
    assert.equal(await game.textContent("#exit-password"), "MANN1837");
    assert.deepEqual(errors, []);
    await game.close(); await page.close();
  });

  await test("Export: “Copy class link” makes a link that holds the escape room and plays ", async () => {
    const page = await openEditor(browser, base);
    await makeQuizRoom(page);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.click("#btn-export");
    assert.match(await page.locator(".slip h3").first().textContent(), /^Class link/, "the link comes first");
    await page.click("#export-link");
    await page.locator("#export-link-text").waitFor();
    const link = await page.inputValue("#export-link-text");
    assert.ok(link.startsWith(base + "/play.html#play=1."));
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), link, "copied");
    const cfg = await ER.fromLink(link);
    assert.equal(cfg.meta.title, "Chapter 3 Review"); assert.equal(cfg.finish.exitPassword, "MANN1837");
    assert.deepEqual(cfg, ER.cleanConfig(await page.evaluate(() => JSON.parse(JSON.stringify(cfg)))), "the link holds exactly what is in the editor");
    assert.equal(await page.locator("#export-qr svg").count(), 1, "a short link gets a QR code");
    const game = await browser.newPage();
    const errors = []; game.on("pageerror", e => errors.push(e.message));
    await game.goto(link); await game.click("#begin");
    assert.equal(await game.isHidden("#draft"), true, "everything was checked, so no Draft notice");
    await game.fill("input[name=q0]", "dewey"); await game.check("input[name=q1][value='1']");
    await game.click("#try"); await door(game, "You Escaped");
    assert.equal(await game.textContent("#exit-password"), "MANN1837");
    assert.deepEqual(errors, []); assert.deepEqual(page.errors, []);
    await game.close(); await page.close();
  });

  await test("SCORM export is a valid package containing the game", async () => {
    const page = await openEditor(browser, base);
    await makeQuizRoom(page);
    await page.click("#btn-export");
    const file = await download(page, "#export-scorm");
    assert.equal(path.basename(file), "Chapter-3-Review-SCORM.zip");
    const listing = execFileSync("unzip", ["-l", file]).toString();
    assert.match(listing, /imsmanifest\.xml/); assert.match(listing, /index\.html/);
    execFileSync("unzip", ["-tq", file]);
    const manifest = execFileSync("unzip", ["-p", file, "imsmanifest.xml"]).toString();
    assert.match(manifest, /<title>Chapter 3 Review<\/title>/);
    const inner = execFileSync("unzip", ["-p", file, "index.html"]).toString();
    assert.equal(ER.configFromHtml(inner).rooms[0].questions.length, 2);
    await page.close();
  });

  await test("accuracy grading sends a lower score to the LMS after a wrong try", async () => {
    const page = await openEditor(browser, base);
    await makeQuizRoom(page);
    await page.click("#nav .item:has-text('Finish & grading')");
    await page.click("#tab-grading");
    await page.click(".field[data-key=mode] label:has(input[value=deductions])");
    await page.click("#btn-export");
    const file = await download(page, "#export-html");
    const game = await browser.newPage();
    await game.addInitScript(() => { window.__scorm = {}; window.API = { LMSInitialize: () => "true", LMSCommit: () => "true", LMSFinish: () => "true",
      LMSGetValue: () => "", LMSSetValue: (k, v) => { window.__scorm[k] = v; return "true"; } }; });
    await game.goto("file://" + file);
    await game.click("#begin");
    await game.fill("input[name=q0]", "nope"); await game.check("input[name=q1][value='1']");
    await game.click("#try");                                         // 1 wrong try = -2 points
    await game.fill("input[name=q0]", "John Dewey"); await game.click("#try"); await door(game, "You Escaped");
    const s = await game.evaluate(() => window.__scorm);
    assert.equal(s["cmi.core.score.raw"], "98");
    assert.match(await game.textContent("#stage"), /Score: 98%/);
    await game.close(); await page.close();
  });

  await test("an exported game file can be reopened in the editor", async () => {
    const page = await openEditor(browser, base);
    await makeQuizRoom(page);
    await page.click("#btn-export");
    const file = await download(page, "#export-html");
    await page.keyboard.press("Escape");
    await page.click("#btn-new"); await page.click("#new-sample");
    assert.match(await page.textContent("#meter"), /\/ 45/);
    await page.setInputFiles("#file", file);
    // opening replaces what is on the bench, so a slip asks first; Esc backs out and nothing changes
    await page.locator(".modal[role=alertdialog]").waitFor();
    assert.match(await page.textContent(".modal h2"), /Open “Chapter 3 Review”\?/);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".modal").count(), 0);
    assert.match(await page.textContent("#meter"), /\/ 45/);
    await page.setInputFiles("#file", file);
    await page.click("#ask-ok");
    await page.waitForFunction(() => /2 \/ 2/.test(document.querySelector("#meter").textContent));
    assert.match(await page.textContent("#nav"), /New question room/);
    await page.close();
  });

  await test("review sheet lists every answer", async () => {
    const page = await openEditor(browser, base);
    await page.click("#btn-review");
    const frame = page.frameLocator(".overlay iframe");
    const text = await frame.locator("body").textContent();
    for (const s of ["LEARN", "9154", "DEWEY1916", "Progressivism", "Paideia"]) assert.ok(text.includes(s), `review sheet is missing ${s}`);
    await page.screenshot({ path: path.join(SHOTS, "editor-review.png") });
    await page.close();
  });

  await test("student preview: jump between rooms, show answers, exit", async () => {
    const page = await openEditor(browser, base);
    await page.click("#btn-preview");
    const frame = page.frameLocator(".preview iframe");
    assert.equal(await frame.locator("#doors .door").count(), 5);
    assert.match(await frame.locator("#stage h2").textContent(), /Door Clicks Shut/);   // starts at the intro
    await page.click(".pbar button[data-room='2']");
    await frame.locator("#stage h2:has-text('Room 2')").waitFor();
    assert.equal(await page.getAttribute(".pbar button[data-room='2']", "aria-current"), "step");
    assert.equal(await frame.locator("#teacher-key").count(), 0, "answers hidden by default");
    await page.click("text=Show answers");
    assert.match(await frame.locator("#teacher-key").textContent(), /Lock combination: 9154/);
    await page.click(".pbar button[aria-label='Next room']");
    await frame.locator("#stage h2:has-text('Room 3')").waitFor();
    assert.match(await frame.locator("#teacher-key").textContent(), /1837/, "answers stay on when moving rooms");
    await page.screenshot({ path: path.join(SHOTS, "editor-preview.png") });
    await frame.locator("#stage").focus();                              // focus inside the student view
    await page.keyboard.press("Escape");
    await page.locator(".preview").waitFor({ state: "detached", timeout: 3000 });   // Esc exits the preview
    await page.click("#nav .item:has-text('4.')");
    await page.click("#preview-room");                                   // 'Preview this room' opens at that room
    await page.frameLocator(".preview iframe").locator("#stage h2:has-text('Room 4')").waitFor();
    await page.click("#preview-exit");
    assert.equal(await page.locator(".preview").count(), 0);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("answers never appear in exported games", async () => {
    const page = await openEditor(browser, base);
    await page.click("#btn-export");
    const file = await download(page, "#export-html");
    const cfg = ER.configFromHtml(fs.readFileSync(file, "utf8"));
    assert.equal(cfg.__preview, undefined);
    const game = await browser.newPage();
    await game.goto("file://" + file);
    await game.evaluate(() => window.postMessage({ er: "key", on: true }, "*"));    // a student can't switch the key on
    await game.click("#begin"); await game.waitForTimeout(200);
    assert.equal(await game.locator("#teacher-key").count(), 0);
    await game.close(); await page.close();
  });

  await test("hints: off by default, max two, warn on give-aways, unlock only after wrong tries", async () => {
    const page = await openEditor(browser, base);
    await page.click("#nav .item:has-text('1.')");
    await page.click("#tab-hints");
    assert.equal(await page.isChecked("#hints-toggle"), false);
    await page.click("label.switch:has(#hints-toggle)");
    assert.equal(await page.locator("text=Hint 1: a gentle nudge").count(), 1);
    assert.equal(await page.locator("text=Hint 2: a stronger nudge").count(), 1);
    assert.equal(await page.locator("text=Hint 3").count(), 0);
    const hint2 = page.locator("text=Hint 2: a stronger nudge >> xpath=.. >> textarea");
    await hint2.fill("The answer is LEARN.");
    assert.match(await page.textContent("#hint-warnings"), /Hint 2 may give away the answer: it contains the lock combination/);
    await hint2.fill("Start with the descriptions you're surest about.");
    assert.equal((await page.textContent("#hint-warnings")).trim(), "");

    await page.click("#btn-export");
    const file = await download(page, "#export-html");
    const game = await browser.newPage();
    await game.goto("file://" + file);
    await game.click("#begin");
    assert.equal(await game.isDisabled("#hint-btn"), true, "hint 1 is locked on arrival");
    assert.match(await game.textContent("#hint-note"), /after 1 more wrong try/);
    await game.fill("#answer", "xxxxx"); await game.click("#try");
    assert.equal(await game.isDisabled("#hint-btn"), false, "hint 1 unlocks after 1 wrong try");
    await game.click("#hint-btn");
    assert.equal(await game.locator("#hints .hint").count(), 1);
    assert.equal(await game.isDisabled("#hint-btn"), true, "hint 2 still locked");
    assert.match(await game.textContent("#hint-note"), /after 2 more wrong tries/);
    for (let i = 0; i < 2; i++) { await game.fill("#answer", "yyyyy"); await game.click("#try"); }
    await game.waitForFunction(() => document.querySelector("#hint-btn").getAttribute("aria-disabled") !== "true");   // the second hint unlocks a moment after the third wrong try
    // the wrong-try message scrolls smoothly into view; a click while the page is still moving can miss
    await game.waitForFunction(() => new Promise(ok => { const v = document.querySelector("#view"), a = v.scrollTop; setTimeout(() => ok(v.scrollTop === a), 150); }));
    await game.click("#hint-btn");
    await game.waitForFunction(() => document.querySelectorAll("#hints .hint").length === 2, null, { timeout: 3000 });   // drawn a moment after the press
    assert.equal(await game.locator("#hints .hint").count(), 2);
    assert.match(await game.textContent("#hints"), /surest about/);
    assert.equal(await game.isDisabled("#hint-btn"), true);
    assert.equal(await game.textContent("#hintCount"), "2");
    await game.close(); await page.close();
  });

  await test("turning hints on without writing any is caught", async () => {
    const page = await openEditor(browser, base);
    await page.click("#btn-new"); await page.click("#new-blank");
    await page.click("#nav .item:has-text('1.')");
    await page.click("text=Edit all questions as text");
    await page.fill("#quiz-text", "Q: 2+2?\nA: 4");
    await page.click("text=Use this text");
    await page.click("#tab-hints");
    await page.click("label.switch:has(#hints-toggle)");
    await page.click("#btn-preview");
    assert.match(await page.textContent(".overlay"), /hints are turned on, but no hint has been written/);
    await page.close();
  });

  await test("answer key shows quiz answers and updates while typing", async () => {
    const page = await openEditor(browser, base);
    await makeQuizRoom(page);
    const key = await page.textContent("#answer-key");
    assert.match(key, /John Dewey \/ Dewey/); assert.match(key, /Perennialism/);
    await page.locator("text=Accepted answers >> xpath=.. >> input").first().fill("J. Dewey");
    assert.match(await page.textContent("#answer-key"), /J\. Dewey/);
    await page.close();
  });

  await test("questions changed in text mode come back un-checked", async () => {
    const page = await openEditor(browser, base);
    await makeQuizRoom(page);
    assert.match(await page.textContent("#meter"), /2 \/ 2 checked/);
    await page.click("text=Edit all questions as text");
    const ta = page.locator("#quiz-text");
    await ta.fill((await ta.inputValue()).replace("A: John Dewey | Dewey", "A: Horace Mann"));
    await page.click("text=Use this text");
    assert.match(await page.textContent("#meter"), /1 \/ 2 checked/, "the edited question is un-checked, the untouched one stays checked");
    await page.close();
  });

  await test("deleting a choice keeps the same correct answer and un-checks the question", async () => {
    const page = await openEditor(browser, base);
    await makeQuizRoom(page);                       // Q2 choices: Essentialism, *Perennialism, Existentialism
    await page.click("button[aria-label='Delete choice 1'] >> nth=0");
    assert.match(await page.textContent("#answer-key"), /Perennialism/);
    assert.doesNotMatch(await page.textContent("#answer-key"), /→\s*Existentialism/);
    assert.match(await page.textContent("#meter"), /1 \/ 2 checked/);
    await page.click("button[aria-label='Delete choice 1'] >> nth=0");   // delete the correct one itself
    await page.click("#btn-preview");
    assert.match(await page.textContent(".overlay"), /mark which choice is correct/);
    await page.close();
  });

  await test("text view marks the right choice when a blank choice comes first", async () => {
    const page = await openEditor(browser, base);
    await makeQuizRoom(page);
    await page.getByRole("textbox", { name: "Choice 1", exact: true }).first().fill("");          // blank before the correct choice
    await page.click("text=Edit all questions as text");
    const text = await page.inputValue("#quiz-text");
    assert.match(text, /\* Perennialism/); assert.match(text, /- Existentialism/);
    await page.close();
  });

  await test("removing a sorting category makes its items pick a new answer", async () => {
    const page = await openEditor(browser, base);
    await page.click("#nav .item:has-text('4.')");
    await page.click("text=Add category");
    await page.locator("text=Category 3 >> xpath=.. >> input[type=text]").fill("Mixed");
    await page.locator(".entry").first().locator(".rotary label:has(input[value='2'])").click();      // the new 3rd category
    await page.locator(".entry").first().locator("label.chk").click();
    await page.click("button:has-text('Remove') >> nth=2");                       // remove "Mixed"
    // it is an answer, so the editor asks first on its own slip: Cancel has the keyboard, not the destructive button
    assert.match(await page.textContent(".modal[role=alertdialog]"), /is the answer for 1 item/);
    assert.equal(await page.evaluate(() => document.activeElement.id), "ask-cancel");
    await page.click("#ask-ok");
    await page.click("#btn-preview");
    assert.match(await page.textContent(".overlay"), /item 1: pick its correct category/);
    await page.close();
  });

  await test("moving another room above keeps you on the room you're editing", async () => {
    const page = await openEditor(browser, base);
    await page.click("#nav .item:has-text('2.')");
    await page.click("button[aria-label='Move room 3 up']");
    assert.match(await page.textContent("main h2"), /The Portrait Gallery/);
    await page.close();
  });

  await test("empty or incomplete answers don't count as wrong tries", async () => {
    const page = await openEditor(browser, base);
    await page.click("#nav .item:has-text('1.')");
    await page.click("#tab-hints");
    await page.click("label.switch:has(#hints-toggle)");
    await page.click("#nav .item:has-text('Finish & grading')");
    await page.click("#tab-grading");
    await page.click(".field[data-key=mode] label:has(input[value=deductions])");
    await page.click("#btn-export");
    const file = await download(page, "#export-html");
    const game = await browser.newPage();
    await game.addInitScript(() => { window.__scorm = {}; window.API = { LMSInitialize: () => "true", LMSCommit: () => "true", LMSFinish: () => "true",
      LMSGetValue: () => "", LMSSetValue: (k, v) => { window.__scorm[k] = v; return "true"; } }; });
    await game.goto("file://" + file);
    await game.click("#begin");
    await game.click("#try");                                                     // nothing typed
    assert.match(await game.textContent("#msg"), /Type the code first/);
    assert.equal(await game.isDisabled("#hint-btn"), true, "an empty try doesn't unlock a hint");
    await game.fill("#answer", "xxxxx"); await game.click("#try");
    assert.equal(await game.isDisabled("#hint-btn"), false, "a real wrong try does unlock it");
    await game.close();

    await page.keyboard.press("Escape");                                         // close the export window
    await page.click("#nav .item:has-text('4.')");
    await page.click("#preview-room");
    const f = page.frameLocator(".preview iframe");
    await f.locator("#stage h2:has-text('Room 4')").waitFor();
    await f.locator("#try").click();
    assert.match(await f.locator("#msg").textContent(), /Choose a category for every item first/);
    assert.equal(await f.locator("#stage.shake").count(), 0, "no wrong-try shake for an incomplete answer");
    await page.close();
  });

  await test("the look of a matching room can be changed, and the preview follows", async () => {
    const page = await openEditor(browser, base);
    await page.click("#nav .item:has-text('1.')");
    await page.click("#tab-lock");
    assert.equal(await page.inputValue("#look-row input:checked"), "books", "the sample library uses books");
    assert.match(await page.textContent("#look-help"), /book spine/);
    await page.click("#preview-room");
    let f = page.frameLocator(".preview iframe");
    await f.locator("#stage h2:has-text('Room 1')").waitFor();
    assert.equal(await f.locator(".shelf .vol").count(), 10);
    await page.click("#preview-exit");
    await page.click("#look-row label:has(input[value=portraits])");
    assert.match(await page.textContent("#look-help"), /framed portrait/);
    assert.equal(await page.evaluate(() => cfg.rooms[0].look), "portraits");
    assert.equal(await page.evaluate(() => ER.reviewStatus(cfg).verified), 0, "changing the look never marks anything as checked");
    await page.click("#preview-room");
    f = page.frameLocator(".preview iframe");
    await f.locator(".gallery .portrait").first().waitFor();
    assert.equal(await f.locator(".gallery .portrait").count(), 10);
    assert.equal(await f.locator(".shelf").count(), 0);
    assert.deepEqual((await f.locator(".plate b").allTextContents()).sort(), ["A", "B", "C", "D", "E", "F", "G", "L", "N", "R"]);
    await page.screenshot({ path: path.join(SHOTS, "editor-preview-look.png") });
    await page.click("#preview-exit");
    await page.click("#look-row label:has(input[value=cards])");
    await page.click("#preview-room");
    f = page.frameLocator(".preview iframe");
    await f.locator(".mcard").first().waitFor();
    assert.equal(await f.locator(".mcard").count(), 10);
    await page.click("#preview-exit");
    // A new matching room starts with plain cards, and the choice survives export and reopening.
    await page.click("#look-row label:has(input[value=books])");
    await page.click("#btn-export");
    const file = await download(page, "#export-html");
    assert.equal(ER.configFromHtml(fs.readFileSync(file, "utf8")).rooms[0].look, "books");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("phone: the cabinet is a drawer that opens from the brass handle and closes when a room is chosen", async () => {
    const page = await openEditor(browser, base);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#nav").waitFor({ state: "hidden" });              // the cabinet is put away on a phone
    const top = await page.locator("main h2").evaluate(el => el.getBoundingClientRect().top);
    assert.ok(top < 160, `the page starts straight away, not under a list of rooms (heading at ${top}px)`);
    assert.equal(await page.getAttribute("#cabinet-handle", "aria-expanded"), "false");
    await page.click("#cabinet-handle");
    await page.locator("#nav").waitFor({ state: "visible" });
    assert.equal(await page.getAttribute("#cabinet-handle", "aria-expanded"), "true");
    await page.screenshot({ path: path.join(SHOTS, "editor-phone-cabinet.png") });
    await page.click("#nav .item:has-text('3.')");
    await page.locator("#nav").waitFor({ state: "hidden" });
    assert.equal(await page.getAttribute("#cabinet-handle", "aria-expanded"), "false");
    assert.match(await page.textContent("main h2"), /The History Hall/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scrolling");
    await page.screenshot({ path: path.join(SHOTS, "editor-phone-room.png") });
    await page.click("#cabinet-handle");                                  // Esc also puts it away
    await page.locator("#nav").waitFor({ state: "visible" });
    await page.keyboard.press("Escape");
    await page.locator("#nav").waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 1280, height: 900 });             // on a desktop the cabinet is always there
    await page.locator("#nav").waitFor({ state: "visible" });
    assert.equal(await page.isVisible("#cabinet-handle"), false);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("help sits behind ⓘ marks that open from the keyboard", async () => {
    const page = await openEditor(browser, base);
    assert.equal(await page.locator("main p.help, main small").count(), 0, "no helper paragraphs on the page");
    const mark = page.locator("main button.i[aria-label='Help: Completion code prefix']");
    assert.equal(await page.locator(".pop:visible").count(), 0);
    await page.focus("text=Course >> xpath=.. >> input");
    await page.keyboard.press("Tab");                                     // Tab reaches the next ⓘ, which shows its slip
    assert.equal(await mark.evaluate(el => el === document.activeElement), true);
    await page.locator(".pop:visible").waitFor();
    assert.match(await page.textContent(".pop:visible"), /Starts each student's completion code/);
    assert.equal(await mark.getAttribute("aria-expanded"), "true");
    assert.equal(await page.getAttribute(".pop:visible", "id"), await mark.getAttribute("aria-describedby"));
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".pop:visible").count(), 0, "Esc puts it away");
    assert.equal(await mark.getAttribute("aria-expanded"), "false");
    await page.keyboard.press("Enter");                                   // Enter opens it again and pins it
    assert.equal(await page.locator(".pop:visible").count(), 1);
    await page.keyboard.press("Tab");
    assert.equal(await page.locator(".pop:visible").count(), 0, "moving on closes it");
    await mark.hover();                                                   // and it works with a mouse
    assert.equal(await page.locator(".pop:visible").count(), 1);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("the not-checked warning is one line on a pinned note that unfolds", async () => {
    const page = await openEditor(browser, base);
    assert.match(await page.textContent("#draft-line"), /45 of 45 items not checked yet/);
    assert.equal(await page.isVisible("#draft-note-more"), false, "the long explanation starts folded");
    assert.equal(await page.getAttribute("#draft-note", "aria-expanded"), "false");
    assert.ok((await page.locator(".note").boundingBox()).height < 90, "the folded note is small");
    await page.focus("#draft-note"); await page.keyboard.press("Enter");
    assert.equal(await page.isVisible("#draft-note-more"), true);
    assert.equal(await page.getAttribute("#draft-note", "aria-expanded"), "true");
    assert.match(await page.textContent("#draft-note-more"), /written with AI help/);
    await page.click("#draft-note");
    assert.equal(await page.isVisible("#draft-note-more"), false);
    await page.click("#nav .item:has-text('1.')");                        // the count follows the seals
    await page.locator(".entry .verify label.chk").first().click();
    await page.waitForFunction(() => /44 of 45/.test(document.querySelector("#draft-line").textContent));
    await makeQuizRoom(page);                                             // everything checked: no note at all
    await page.locator(".note").waitFor({ state: "detached" });
    await page.close();
  });

  await test("the answer key is a sealed envelope; a new room is added from the cabinet", async () => {
    const page = await openEditor(browser, base);
    await page.click("#nav .item:has-text('2.')");
    assert.equal(await page.isVisible("#answer-key .keycard"), false, "the envelope starts sealed");
    await page.focus("#answer-key summary"); await page.keyboard.press("Enter");
    assert.equal(await page.isVisible("#answer-key .keycard"), true);
    assert.match(await page.textContent("#answer-key .keycard"), /Lock combination: 9154/);
    await page.screenshot({ path: path.join(SHOTS, "editor-answer-key.png") });
    await page.click("#add-room");
    assert.equal(await page.locator("#add-menu button[data-type]").count(), 8);
    await page.click("#add-menu button[data-type=ordering]");
    assert.equal(await page.locator("#nav .item:has-text('6.')").count(), 1);
    assert.match(await page.textContent("main h2"), /New timeline room/);
    assert.equal(await page.evaluate(() => cfg.rooms[5].type), "ordering");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("a cipher room: messages and the wheel are edited in Advanced mode, with the code shown, the answer key and the answer sheet", async () => {
    const page = await openEditor(browser, base);
    await page.click("#add-room"); await page.click("#add-menu button[data-type=cipher]");
    assert.match(await page.textContent("main h2"), /New cipher room/);
    assert.deepEqual(await page.locator("[role=tab]").allTextContents(), ["Messages", "Wheel", "Room text", "Hints"]);
    await page.getByRole("textbox", { name: "Secret message (in plain words)" }).fill("Children learn by doing.");
    await page.getByRole("textbox", { name: "Accepted answers" }).fill("Dewey | John Dewey");
    await page.locator("[role=tab]", { hasText: "Wheel" }).click();
    await page.getByRole("textbox", { name: "Wheel setting" }).fill("2");
    assert.match(await page.textContent("#cipher-sample"), /set to 2, students see the first message as: Ejknftgp ngctp da fqkpi\./);
    await page.focus("#answer-key summary"); await page.keyboard.press("Enter");
    assert.match(await page.textContent("#answer-key .keycard"), /turn it 2 places[\s\S]*Children learn by doing\.[\s\S]*Dewey \/ John Dewey/);
    const r = await page.evaluate(() => cfg.rooms.length - 1);
    assert.deepEqual(await page.evaluate(() => ER.validate(cfg)), [], "the room is ready to play");
    assert.equal(await page.evaluate(r => cfg.rooms[r].messages[0].verified, r), false, "nothing is marked checked");
    await page.click("#btn-review");
    const sheet = (await page.frameLocator(".overlay iframe").locator("body").textContent()).replace(/\s+/g, " ");
    assert.match(sheet, /Cipher wheel: students turn it 2 places.*Children learn by doing\..*In code: Ejknftgp ngctp da fqkpi\..*Answer: Dewey \| John Dewey/);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("accessibility check: every rule flags what it should and leaves fair wording alone", async () => {
    const page = await openEditor(browser, base);
    const check = cfg => page.evaluate(c => a11yCheck(c), cfg);
    const rules = async cfg => (await check(cfg)).map(n => n.rule).sort();
    const quiz = (over = {}) => ({ type: "quiz", title: "The Strongbox", story: "Answer every slip to open the box.", hintsEnabled: true, hints: ["Look again at chapter 3."],
      questions: [{ prompt: "Who wrote Democracy and Education?", kind: "short", answers: "John Dewey | Dewey" }], ...over });
    const matching = (n, over = {}) => ({ type: "matching", title: "The Library", story: "Match each clue to a book.", hintsEnabled: true, hints: ["Find one key idea in each clue."], codeStyle: "letters",
      cards: Array.from({ length: n }, (_, i) => ({ term: "Term " + (i + 1), clue: "Clue number " + (i + 1), icon: "", code: "" })), ...over });
    const make = (rooms, over = {}) => ({ meta: { title: "Chapter 3" }, intro: { heading: "Locked in", story: "Solve every room to leave." }, finish: { exitPassword: "MANN1837", instructions: "" }, rooms, ...over });
    const story = s => make([quiz({ story: s })]);

    assert.deepEqual(await rules(make([quiz(), matching(5)])), [], "well-made content gets no notes");

    // missing title, story and instructions
    assert.deepEqual(await rules(make([quiz({ title: "", story: " " })], { meta: { title: "" }, intro: { story: "" } })), ["missing-text", "missing-text", "missing-text", "missing-text"]);
    // directions that depend on colour, position, shape, hearing, one input device, or hurrying
    assert.deepEqual(await rules(story("Open the red book to begin.")), ["colour"]);
    assert.deepEqual(await rules(story("The answers are marked in green.")), ["colour"]);
    assert.deepEqual(await rules(story("Brown v. Board of Education ended the idea that Black students and white students could be kept apart.")), [], "colour words used as names are left alone");
    assert.deepEqual(await rules(story("Read the card on the left, then the one in the top-right corner.")), ["position"]);
    assert.deepEqual(await rules(story("Start with the first shelf.")), ["position"]);
    assert.deepEqual(await rules(story("Every child has the right to an education, and Mann said so first.")), [], "“the right to” is not a direction");
    assert.deepEqual(await rules(story("Press the round button.")), ["shape"]);
    assert.deepEqual(await rules(story("When you hear the chime, move on.")), ["sound"]);
    assert.deepEqual(await rules(story("The door clicks shut behind you.")), [], "a sound in the story is not an instruction");
    assert.deepEqual(await rules(story("Click on each book, then drag the cards into place.")), ["device"]);
    assert.deepEqual(await rules(story("Choose each book, then put the cards in order.")), []);
    assert.deepEqual(await rules(story("You have 10 minutes. Hurry!")), ["time"]);
    assert.deepEqual(await rules(story("DO NOT OPEN THIS DOOR until every lock is undone.")), ["caps"]);
    assert.deepEqual(await rules(story("NCLB and IDEA changed what schools must report.")), [], "abbreviations are not shouting");
    // the dial lock: one dial per clue
    assert.deepEqual(await rules(make([matching(8)])), []);
    const long = await check(make([matching(9)]));
    assert.deepEqual(long.map(n => n.rule), ["long-code"]);
    assert.match(long[0].text, /9 dials/); assert.equal(long[0].page, 0); assert.equal(long[0].where, "Room 1 · Lock");
    assert.deepEqual(await rules(make([matching(13, { cards: matching(13).cards.map((c, i) => i < 8 ? c : { ...c, clue: "" }) })])), ["many-items"], "decoys don't lengthen the lock, but 13 cards is a lot");
    // emoji or symbols as the only meaning
    const sym = await check(make([matching(3, { cards: [{ term: "", icon: "🔬", clue: "Clue one" }, { term: "📚", icon: "", clue: "Clue two" }, { term: "Dewey", icon: "🍎", clue: "Clue three" }] })]));
    assert.deepEqual(sym.map(n => [n.rule, n.where, n.tab]), [["symbol-only", "Room 1 · Card 1", "items"], ["symbol-only", "Room 1 · Card 2", "items"]], "an icon beside a name in words is fine");
    assert.deepEqual(await rules(make([quiz({ questions: [{ prompt: "Which is right?", kind: "choice", choices: ["✔", "Perennialism"], correct: 1 }] })])), ["symbol-only"]);
    // very long reading
    const clue = "Truth is universal and unchanging. ".repeat(10);
    const heavy = await check(make([matching(2, { cards: [{ term: "Perennialism", clue }, { term: "Essentialism", clue: "Short clue" }] })]));
    assert.deepEqual(heavy.map(n => [n.rule, n.where]), [["long-text", "Room 1 · Card 1 · Clue"]]);
    assert.deepEqual(await rules(story("Read this carefully. ".repeat(180))), ["long-text", "reading-load"]);
    // quiz answers a student can actually match
    const answers = a => rules(make([quiz({ questions: [{ prompt: "Who?", kind: "short", answers: a }] })]));
    assert.deepEqual(await answers(""), ["answer-list"]);
    assert.deepEqual(await answers("John Dewey"), ["answer-list"], "one accepted answer of two words: other fair spellings are needed");
    assert.deepEqual(await answers("John Dewey | Dewey"), []);
    assert.deepEqual(await answers("Dewey"), []);
    assert.deepEqual(await answers("Education is not preparation for life; education is life itself"), ["answer-list"], "too long to type exactly");
    assert.deepEqual(await rules(make([quiz({ questions: [{ prompt: "Which?", kind: "choice", choices: ["Essentialism", "Perennialism", "All of the above"], correct: 2 }] })])), ["above"]);
    assert.deepEqual(await rules(make([quiz({ questions: [{ prompt: "Which?", kind: "choice", choices: ["A", "B", "C", "D", "E", "F", "G"], correct: 2 }] })])), ["many-items"]);
    // hints, long lists, look-alike characters
    assert.deepEqual(await rules(make([quiz({ hintsEnabled: false })])), ["no-hints"]);
    assert.deepEqual(await rules(make([quiz({ hintsEnabled: true, hints: ["", ""] })])), ["no-hints"]);
    assert.deepEqual(await rules(make([{ type: "reflection", title: "The Mirror", story: "Choose what fits you.", profiles: [], questions: [{ prompt: "Which fits?", options: [{ text: "Order" }, { text: "Freedom" }] }] }])), [], "a reflection room has no hints to miss");
    const items = n => Array.from({ length: n }, (_, i) => ({ text: "Event " + (i + 1) }));
    assert.deepEqual(await rules(make([{ type: "ordering", title: "Timeline", story: "Put these in order, oldest first.", hintsEnabled: true, hints: ["Start with the oldest."], items: items(9) }])), ["many-items"]);
    assert.deepEqual(await rules(make([{ type: "ordering", title: "Timeline", story: "Put these in order, oldest first.", hintsEnabled: true, hints: ["Start with the oldest."], items: items(8) }])), []);
    assert.deepEqual(await rules(make([{ type: "sorting", title: "Sort", story: "Stamp each slip.", hintsEnabled: true, hints: ["Who decides?"], categories: ["Traditional", "👍"], items: [{ text: "Desks in rows", category: 0 }] }])), ["symbol-only"]);
    assert.deepEqual(await rules(make([quiz()], { finish: { exitPassword: "ROOM101" } })), ["look-alike"]);
    assert.deepEqual(await rules(make([quiz()], { finish: { exitPassword: "DEWEY1916" } })), []);
    // every note is written for a teacher: where it is, what to do, and which page and tab to open
    const all = await check(make([quiz({ title: "", story: "Click on the red book on the left. HURRY UP NOW PLEASE EVERYONE.", hintsEnabled: false }), matching(10)], { intro: { story: "" } }));
    assert.equal(all.length >= 8, true);
    for (const n of all) { assert.match(n.where, /\S/); assert.equal(n.text.length > 40, true); assert.equal(typeof n.tab, "string"); assert.equal(n.page === "intro" || typeof n.page === "number", true); }
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("accessibility check: a page of notes that jump to the spot, a count on the drawer, on the answer sheet, never blocking", async () => {
    const page = await openEditor(browser, base);
    const count = await page.evaluate(() => a11yCheck(cfg).length);
    assert.equal(count > 0, true, "the sample has some advice (hints are off in four rooms)");
    assert.match(await page.textContent("#nav .item:has-text('Accessibility check') .mark"), new RegExp(`${count} notes`));
    await page.click("#nav .item:has-text('Accessibility check')");
    assert.equal(await page.textContent("main h2"), "Accessibility check");
    assert.match(await page.textContent("#a11y-summary"), new RegExp(`^${count} notes on what you have written\\. These are advice, not errors`));
    assert.equal(await page.locator(".notes li").count(), count);
    assert.equal(await page.locator("#answer-key, #preview-room").count(), 0);
    // a note about room 1's hints opens room 1 on its Hints tab, with the keyboard on the heading
    await page.locator(".notes li[data-rule='no-hints'] button.where").first().click();
    assert.equal(await page.textContent("main h2"), "The Library");
    assert.equal(await page.getAttribute("#tab-hints", "aria-selected"), "true");
    assert.equal(await page.evaluate(() => document.activeElement.id), "page-title");
    // writing a problem adds a note; fixing it takes the note away
    await page.click("#tab-text");
    await page.fill("text=Story / instructions >> xpath=.. >> textarea", "Click on the red book on the left.");
    await page.click("#nav .item:has-text('Accessibility check')");
    assert.equal(await page.locator(".notes li").count(), count + 3);
    assert.deepEqual(await page.$$eval(".notes li", els => els.map(e => e.dataset.rule).filter(r => ["colour", "position", "device"].includes(r)).sort()).then(l => l.slice(0, 3)), ["colour", "device", "position"]);
    assert.match(await page.textContent(".notes li[data-rule='colour']"), /“the red book”.*colour-blind/s);
    await page.click("#tab-byhand");
    assert.match(await page.textContent("#panel"), /can't see the picture/);
    // the answer sheet carries the same notes
    await page.click("#btn-review");
    const sheet = page.frameLocator(".overlay iframe");
    assert.equal(await sheet.locator("#a11y h2").textContent(), "Before you publish Accessibility check");
    assert.equal(await sheet.locator("#a11y ul.notes").first().locator("li").count() > 0, true);
    assert.match(await sheet.locator("#a11y").textContent(), new RegExp(`${count + 3} notes on what is written`));
    assert.match(await sheet.locator("#a11y").textContent(), /“the red book”/);
    assert.equal(await sheet.locator("html").getAttribute("lang"), "en");
    assert.equal(await sheet.locator("[role=img][aria-label='Not yet checked']").count(), 45);
    await page.keyboard.press("Escape");
    // advice never blocks: preview still opens, and the export folder only mentions the notes
    await page.click("#btn-export");
    assert.match(await page.textContent("#export-a11y"), new RegExp(`${count + 3} notes`));
    assert.equal(await page.isEnabled("#export-html"), true);
    await page.click("#export-a11y button");
    assert.equal(await page.textContent("main h2"), "Accessibility check");
    await page.click("#btn-preview"); await page.frameLocator(".preview iframe").locator("#begin").waitFor();
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("Quick Paste, Undo after edit, batch citation stamper, password suggester, and Explain round-trip", async () => {
    const page = await openEditor(browser, base);
    await page.click("#nav .item:has-text('1.')");
    const before = await page.locator("#panel .entry").count();
    await page.click("#adv-paste-cards summary");
    await page.fill("#adv-paste-cards-ta", "Froebel | 1782 | First kindergarten\nPiaget | [extra]\nVerified: yes");
    assert.match(await page.textContent("#adv-paste-cards .pfold-count"), /Ready to add 2 cards/);
    await page.click("#adv-paste-cards-add");
    assert.equal(await page.locator("#panel .entry").count(), before + 2);
    // Edit a card after pasting: Undo must still remain available and remove only the 2 pasted cards
    await page.fill("#panel .entry >> nth=0 >> input[type=text] >> nth=0", "Essentialism edited");
    await page.click("#adv-paste-cards-undo");
    assert.equal(await page.locator("#panel .entry").count(), before);

    // Batch source stamp & explicit human-confirmed batch check
    await page.click("#adv-src-matching summary");
    await page.fill("#adv-src-matching-src", "Ornstein & Levine, Ch. 6");
    await page.click("#adv-src-matching-apply");
    await page.locator("label.wchk:has(#adv-src-matching-ack)").click();
    await page.click("#adv-src-matching-mark");
    await page.waitForFunction(() => /10 \/ 45/.test(document.querySelector("#meter").textContent));

    // Suggest password on Finish & grading
    await page.click("#nav .item:has-text('Finish')");
    await page.click("#adv-pw-suggest");
    const pw = await page.inputValue("[data-key=exitPassword] input");
    assert.ok(pw && pw !== "DEWEY1916" && !/[0O1IL]/.test(pw), `unexpected suggested password: ${pw}`);

    // Explain round-trip in Quiz text mode
    await page.click("#add-room");
    await page.click("#add-menu button[data-type=quiz]");
    await page.fill("#panel .entry textarea >> nth=0", "Who wrote Emile?");
    await page.fill("#panel .entry [data-key=answers] input", "Rousseau");
    await page.fill("#panel .entry [data-key=explain] textarea", "Published in 1762.");
    await page.click("text=Edit all questions as text");
    assert.match(await page.inputValue("#quiz-text"), /Explain: Published in 1762\./);
    await page.click("text=Use this text");
    assert.equal(await page.inputValue("#panel .entry [data-key=explain] textarea"), "Published in 1762.");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("universal 40-step Undo / Redo: toolbar buttons, keyboard shortcut, and history reset on new escape room", async () => {
    const page = await openEditor(browser, base);
    assert.equal(await page.isDisabled("#btn-undo"), true, "Undo starts disabled");
    assert.equal(await page.isDisabled("#btn-redo"), true, "Redo starts disabled");
    await page.click("#nav .item:has-text('1.')");
    await page.click("#tab-text");
    const titleInput = page.locator("text=Room title >> xpath=.. >> input");
    await titleInput.fill("Renamed Library");
    assert.equal(await page.textContent("#page-title"), "Renamed Library");
    assert.equal(await page.isDisabled("#btn-undo"), false);
    await page.click("#btn-undo");
    assert.equal(await page.textContent("#page-title"), "The Library");
    assert.equal(await page.isDisabled("#btn-redo"), false);
    await page.waitForFunction(() => /Undid last change\./.test(document.getElementById("live").textContent));
    await page.click("#btn-redo");
    assert.equal(await page.textContent("#page-title"), "Renamed Library");
    await page.waitForFunction(() => /Redid change\./.test(document.getElementById("live").textContent));
    // Structural edit + Ctrl+Z / Ctrl+Shift+Z when not inside a text field
    await page.click("#add-room");
    await page.click("#add-menu button[data-type=quiz]");
    assert.equal(await page.evaluate(() => cfg.rooms.length), 6);
    await page.focus("#page-title");
    await page.keyboard.press("Control+z");
    assert.equal(await page.evaluate(() => cfg.rooms.length), 5);
    await page.keyboard.press("Control+Shift+z");
    assert.equal(await page.evaluate(() => cfg.rooms.length), 6);
    // Starting a new escape room clears undo history cleanly
    await page.click("#btn-new"); await page.click("#new-blank");
    assert.equal(await page.isDisabled("#btn-undo"), true, "new escape room starts with clean undo history");
    assert.equal(await page.isDisabled("#btn-redo"), true);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("duplicate room resets every copied item to unchecked, and Move room up / down reorders rooms", async () => {
    const page = await openEditor(browser, base);
    await page.click("#nav .item:has-text('1.')");
    assert.equal(await page.isDisabled("#room-up"), true, "first room cannot move up");
    assert.equal(await page.isDisabled("#room-down"), false);
    // Check two cards in Room 1 before duplicating
    const boxes = page.locator(".entry .verify label.chk");
    await boxes.nth(0).click();
    await boxes.nth(1).click();
    assert.match(await page.textContent("#meter"), /2 \/ 45 checked/);
    // Duplicate Room 1
    await page.click("#room-dup");
    assert.equal(await page.evaluate(() => cfg.rooms.length), 6);
    assert.equal(await page.textContent("#page-title"), "The Library (copy)");
    assert.equal(await page.evaluate(() => document.activeElement.id), "page-title");
    assert.equal(await page.evaluate(() => cfg.rooms[1].cards.every(c => c.verified === false)), true, "every copied card starts unchecked");
    assert.match(await page.textContent("#meter"), /2 \/ 55 checked/);
    await page.waitForFunction(() => /Duplicated room\. Every copied item starts unchecked\./.test(document.getElementById("live").textContent));
    // Move Room 2 down to Room 3, then back up to Room 2
    await page.click("#room-down");
    assert.equal(await page.evaluate(() => cfg.rooms[2].title), "The Library (copy)");
    assert.equal(await page.evaluate(() => document.activeElement.id), "room-down");
    await page.waitForFunction(() => /Moved The Library \(copy\) to Room 3 of 6\./.test(document.getElementById("live").textContent));
    await page.click("#room-up");
    assert.equal(await page.evaluate(() => cfg.rooms[1].title), "The Library (copy)");
    assert.equal(await page.evaluate(() => document.activeElement.id), "room-up");
    await page.waitForFunction(() => /Moved The Library \(copy\) to Room 2 of 6\./.test(document.getElementById("live").textContent));
    // Undo removes the moves and duplication cleanly
    await page.click("#btn-undo");
    assert.equal(await page.evaluate(() => cfg.rooms[2].title), "The Library (copy)");
    await page.click("#btn-undo");
    await page.click("#btn-undo");
    assert.equal(await page.evaluate(() => cfg.rooms.length), 5);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("Suggest gentle hints generates zero-spoiler nudges with 0 hintWarnings and confirms before replacing", async () => {
    const page = await openEditor(browser, base);
    await page.click("#nav .item:has-text('1.')");
    await page.click("#tab-hints");
    // Room 1 already has saved sample hints, so Suggest gentle hints asks before replacing
    await page.click("#suggest-hints");
    await page.locator(".modal[role=alertdialog]").waitFor();
    assert.match(await page.textContent(".modal h2"), /Replace current hints\?/);
    await page.click("#ask-ok");
    assert.equal(await page.isChecked("#hints-toggle"), true);
    const h1 = await page.inputValue("text=Hint 1: a gentle nudge >> xpath=.. >> textarea");
    const h2 = await page.inputValue("text=Hint 2: a stronger nudge >> xpath=.. >> textarea");
    assert.ok(h1.length > 20 && h2.length > 20, "both hints populated");
    assert.equal((await page.textContent("#hint-warnings")).trim(), "", "zero hint warnings in UI");
    assert.deepEqual(await page.evaluate(() => ER.hintWarnings(cfg.rooms[0])), [], "ER.hintWarnings returns 0 warnings");
    await page.waitForFunction(() => /Suggested two gentle hints/.test(document.getElementById("live").textContent));
    // On a blank quiz room (no existing hints), Suggest gentle hints fills immediately with no dialog
    await page.click("#add-room");
    await page.click("#add-menu button[data-type=quiz]");
    await page.fill("#panel .entry textarea >> nth=0", "Who wrote Democracy and Education?");
    await page.fill("#panel .entry [data-key=answers] input", "John Dewey | Dewey");
    await page.click("#tab-hints");
    await page.click("#suggest-hints");
    assert.equal(await page.locator(".modal").count(), 0, "no confirm dialog when hints are blank");
    assert.equal(await page.isChecked("#hints-toggle"), true);
    assert.deepEqual(await page.evaluate(() => ER.hintWarnings(cfg.rooms[cfg.rooms.length - 1])), []);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("Export: Copy LMS student post (no password leaked) and Download Moodle GIFT quiz (.txt)", async () => {
    const page = await openEditor(browser, base);
    await makeQuizRoom(page);
    await page.evaluate(() => { meta.pwOld = "OLDPASS7"; saveMeta(); });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.click("#btn-export");
    await page.click("#copy-lms-post");
    await page.waitForFunction(() => /Copied\./.test(document.querySelector(".lms-pack .done").textContent));
    const post = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(post, /Chapter 3 Review/);
    assert.match(post, /1 room/);
    assert.match(post, /\[Paste your class link or attach the game file here\]/);
    assert.match(post, /Works with keyboard, screen readers, high contrast, and read aloud; no account required\./);
    assert.doesNotMatch(post, /MANN1837/, "LMS student post must never reveal the exit password");
    assert.doesNotMatch(post, /OLDPASS7/, "LMS student post must never reveal an old password");
    // Once a class link is made, Copy LMS student post includes it automatically
    await page.click("#export-link");
    await page.locator("#export-link-text").waitFor();
    await page.click("#copy-lms-post");
    const postWithLink = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(postWithLink, /play\.html#play=1\./);
    // Download Moodle GIFT quiz (.txt)
    const giftFile = await download(page, "#download-gift");
    assert.equal(path.basename(giftFile), "Chapter-3-Review-exit-quiz.gift.txt");
    const gift = fs.readFileSync(giftFile, "utf8");
    assert.match(gift, /::Chapter 3 Review - Exit password::/);
    assert.match(gift, /Type the exit password from the certificate at the end of the escape room\./);
    assert.match(gift, /=MANN1837/);
    assert.match(gift, /=OLDPASS7/, "old password included as a second accepted answer");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("Printable paper packet is 100% student-safe (zero answers, passwords, or cipher plaintexts)", async () => {
    const page = await openEditor(browser, base);
    // Add a quiz room and a cipher room alongside the 5 sample rooms so every room type is tested in the packet
    await page.evaluate(() => {
      cfg.finish.exitPassword = "TOPSECRET99";
      meta.pwOld = "OLDPW88";
      cfg.rooms.push({
        type: "quiz", title: "The Strongbox", story: "Answer every slip.", reference: "",
        questions: [
          { prompt: "Who wrote Emile?", kind: "short", answers: "Jean-Jacques Rousseau | UNIQUEANS7", explain: "SECRETEXPLAIN1", choices: ["", "", "", ""], correct: 0, source: "", verified: false },
          { prompt: "Great Books philosophy?", kind: "choice", answers: "", explain: "SECRETEXPLAIN2", choices: ["Essentialism", "Perennialism", "Progressivism"], correct: 1, source: "", verified: false }
        ]
      });
      cfg.rooms.push({
        type: "cipher", title: "Telegraph Desk", story: "Decode the wire.", shift: 4, reference: "",
        messages: [{ text: "SECRETPLAINTEXTMESSAGE", answers: "CIPHERANS42", source: "", verified: false }]
      });
      changed({ immediate: true });
    });
    await page.click("#btn-export");
    await page.click("#btn-paper-packet");
    const frame = page.frameLocator(".overlay iframe");
    await frame.locator("h1").waitFor();
    const html = await page.locator(".overlay iframe").evaluate(f => f.srcdoc);
    const text = await frame.locator("body").textContent();
    // Must contain student-facing content
    assert.match(text, /Escape the Old Schoolhouse/);
    assert.match(text, /Name:/);
    assert.match(text, /The Library/);
    assert.match(text, /Who wrote Emile\?/);
    assert.match(text, new RegExp(ER.caesar("SECRETPLAINTEXTMESSAGE", 4)));
    // Must NEVER reveal exit password, old password, answers, lock codes, explanations, or cipher plaintext
    for (const secret of ["TOPSECRET99", "OLDPW88", "UNIQUEANS7", "SECRETEXPLAIN1", "SECRETEXPLAIN2", "SECRETPLAINTEXTMESSAGE", "CIPHERANS42", "Lock combination: LEARN", "Lock combination: 9154"]) {
      assert.equal(html.includes(secret), false, `paper packet leaked: ${secret}`);
    }
    assert.equal(await page.locator("#paper-print").count(), 1);
    await page.keyboard.press("Escape");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("live playtime badge updates when a room is added or removed", async () => {
    const page = await openEditor(browser, base);
    const before = await page.textContent("#adv-time-badge");
    assert.match(before, /About \d+–\d+ min · 5 rooms/);
    await page.click("#add-room");
    await page.click("#add-menu button[data-type=quiz]");
    const afterAdd = await page.textContent("#adv-time-badge");
    assert.match(afterAdd, /6 rooms/);
    assert.notEqual(afterAdd, before);
    await page.click("#btn-undo");
    assert.match(await page.textContent("#adv-time-badge"), /5 rooms/);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("Accessibility check one-click Auto-Fix fixes look-alike, caps, and device notes cleanly with Undo", async () => {
    const page = await openEditor(browser, base);
    await page.evaluate(() => {
      cfg.finish.exitPassword = "ROOM101";
      cfg.rooms[0].story = "Click on the card carefully. DO NOT OPEN THIS DOOR YET.";
      cfg.rooms[0].cards[0].clue = "Click the book to begin.";
      cfg.rooms[0].cards[0].verified = true;
      changed({ immediate: true });
    });
    await page.click("#nav .item:has-text('Accessibility check')");
    assert.ok(await page.locator(".notes .a11y-fix").count() >= 3, "fixable notes show one-click fix buttons");
    assert.equal(await page.locator("#a11y-fix-all").count(), 1, "Fix all button shown for 2+ safe notes");
    // Single fix on look-alike exit password first
    await page.locator(".notes li[data-rule='look-alike'] .a11y-fix").click();
    assert.notEqual(await page.evaluate(() => cfg.finish.exitPassword), "ROOM101");
    assert.equal(await page.locator(".notes li[data-rule='look-alike']").count(), 0);
    // Batch fix remaining caps & device notes
    await page.click("#a11y-fix-all");
    assert.equal(await page.locator(".notes .a11y-fix").count(), 0, "all safe notes fixed");
    assert.equal(await page.evaluate(() => cfg.rooms[0].cards[0].verified), false, "edited item reset to unchecked");
    assert.doesNotMatch(await page.evaluate(() => cfg.rooms[0].story), /\bClick on\b/);
    assert.doesNotMatch(await page.evaluate(() => cfg.rooms[0].story), /DO NOT OPEN THIS DOOR/);
    // Undo restores the batch fix cleanly
    await page.click("#btn-undo");
    assert.match(await page.evaluate(() => cfg.rooms[0].story), /Click on/);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("Copy a room from another escape room copies rooms with every item unchecked", async () => {
    const page = await openEditor(browser, base);
    // Save a second escape room in localStorage library with a verified question
    await page.evaluate(() => {
      saveNow();
      const id = newId();
      const other = {
        schema: 1, meta: { title: "Biology Unit 2" }, intro: { heading: "Lab", story: "Solve it." },
        scoring: { mode: "completion" }, finish: { exitPassword: "CELL24" },
        rooms: [{ type: "quiz", title: "Cell Organelles", story: "Answer all.", questions: [{ prompt: "Powerhouse of the cell?", kind: "short", answers: "Mitochondria", source: "Ch. 2", verified: true }] }]
      };
      lsSet(keyOf(id), JSON.stringify(other));
      lib.list.push({ id, title: "Biology Unit 2", created: Date.now(), updated: Date.now() });
      writeLib();
      render();
    });
    const before = await page.evaluate(() => cfg.rooms.length);
    await page.click("#add-room");
    await page.click("#btn-import-room");
    await page.locator(".overlay h2:has-text('Copy a room from another escape room')").waitFor();
    assert.match(await page.textContent(".overlay"), /Biology Unit 2/);
    assert.match(await page.textContent(".overlay"), /Escape the Old Schoolhouse/);
    await page.locator(".overlay button:has-text('Copy room')").first().click();
    assert.equal(await page.evaluate(() => cfg.rooms.length), before + 1);
    assert.equal(await page.textContent("#page-title"), "Cell Organelles");
    assert.equal(await page.evaluate(() => cfg.rooms[cfg.rooms.length - 1].questions[0].verified), false, "copied items always start unchecked");
    await page.waitForFunction(() => /Copied Cell Organelles\. Every item starts unchecked\./.test(document.getElementById("live").textContent));
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("Classroom presets (Supportive / UDL and Exam review) configure hints, timer, and grading with Undo", async () => {
    const page = await openEditor(browser, base);
    assert.equal(await page.locator("#preset-standard, #preset-supportive, #preset-review").count(), 3);
    assert.equal(await page.getAttribute("#preset-standard", "aria-pressed"), "true");
    await page.click("#preset-supportive");
    assert.equal(await page.getAttribute("#preset-supportive", "aria-pressed"), "true");
    assert.equal(await page.evaluate(() => cfg.defaults?.clockHidden), true, "Supportive mode hides clock by default");
    assert.equal(await page.evaluate(() => cfg.rooms.filter(r => ER.HINT_ROOMS.includes(r.type)).every(r => r.hintsEnabled && ER.hintWarnings(r).length === 0)), true, "every hintable room has hints on with 0 hintWarnings");
    assert.equal(await page.evaluate(() => ER.reviewStatus(cfg).verified), 0, "presets never auto-verify items");
    // Undo restores previous state cleanly
    await page.click("#btn-undo");
    assert.notEqual(await page.evaluate(() => cfg.defaults?.clockHidden), true);
    // Exam review preset switches to accuracy grading
    await page.click("#preset-review");
    assert.equal(await page.getAttribute("#preset-review", "aria-pressed"), "true");
    assert.equal(await page.evaluate(() => cfg.scoring.mode), "deductions");
    assert.equal(await page.evaluate(() => cfg.scoring.wrongPenalty), 2);
    assert.equal(await page.evaluate(() => cfg.scoring.hintPenalty), 5);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("Study Guide → Multi-Room Generator drafts and imports multiple unchecked rooms with Undo", async () => {
    const page = await openEditor(browser, base);
    const before = await page.evaluate(() => cfg.rooms.length);
    await page.click("#add-room");
    await page.click("#btn-study-guide");
    await page.locator("#adv-sg-ta").waitFor();
    const notes = [
      "# Key Theories",
      "Pragmatism: Learning grows from solving real problems in experience.",
      "Humanism: Education nurtures personal growth and self-actualization.",
      "",
      "## Timeline",
      "1762: Rousseau publishes Emile.",
      "1916: Dewey publishes Democracy and Education.",
      "",
      "## Review Questions",
      "Q: Who wrote Emile?",
      "A: Jean-Jacques Rousseau | Rousseau"
    ].join("\n");
    await page.fill("#adv-sg-ta", notes);
    await page.locator("#adv-sg-preview").waitFor();
    assert.match(await page.textContent("#adv-sg-preview"), /Drafted 3 rooms/);
    await page.click("#adv-sg-add");
    assert.equal(await page.evaluate(() => cfg.rooms.length), before + 3);
    assert.equal(await page.evaluate(b => cfg.rooms.slice(b).every(r => ER.reviewItems({ rooms: [r] }).every(x => x.item.verified === false)), before), true, "every imported item starts unchecked");
    // One Undo removes the entire imported batch
    await page.click("#btn-undo");
    assert.equal(await page.evaluate(() => cfg.rooms.length), before);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("Global Find & Jump (#btn-find + Ctrl+K) and Next unchecked room (#btn-next-unchecked)", async () => {
    const page = await openEditor(browser, base);
    // Next unchecked cycles through rooms with unchecked items
    await page.click("#btn-next-unchecked");
    assert.equal(await page.textContent("#page-title"), "The Library");
    await page.click("#btn-next-unchecked");
    assert.equal(await page.textContent("#page-title"), "The Portrait Gallery");
    // Open Global Find via #btn-find, search for a thinker, and jump straight to that room
    await page.click("#btn-find");
    await page.locator("#find-query").waitFor();
    await page.fill("#find-query", "Freire");
    await page.locator(".find-results button").first().waitFor();
    assert.ok(await page.locator(".find-results button").count() >= 1);
    await page.locator(".find-results button").first().click();
    assert.equal(await page.locator(".overlay").count(), 0, "clicking a result closes the Find folder");
    assert.match(await page.textContent("#page-title"), /The Library|The History Hall/);
    // Open Global Find via Ctrl+K and filter by Unchecked
    await page.keyboard.press("Control+k");
    await page.locator("#find-query").waitFor();
    await page.click("#find-filter-unchecked");
    assert.equal(await page.getAttribute("#find-filter-unchecked", "aria-pressed"), "true");
    assert.ok(await page.locator(".find-results button").count() >= 1);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".overlay").count(), 0);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("authoring all 6 quiz question kinds (truefalse, multi, number, blank) + ordering axis labels: answer key, answer sheet, student-safe paper packet, and playable export", async () => {
    const page = await openEditor(browser, base);
    await page.click("#btn-new"); await page.click("#new-blank");
    await page.fill("text=Escape room title >> xpath=.. >> input", "Dynamic Quiz Test");
    await page.click("#nav .item:has-text('Finish & grading')");
    await page.fill("text=Exit password >> xpath=.. >> input", "DYNAMIC6");
    await page.click("#nav .item:has-text('1.')");

    // Shuffle choices toggle
    assert.equal(await page.isChecked("#quiz-shuffle-choices"), false);
    await page.click("label.switch:has(#quiz-shuffle-choices)");
    assert.equal(await page.evaluate(() => cfg.rooms[0].shuffleChoices), true);

    // Q1: Short answer
    const q1 = page.locator("#panel .entry").nth(0);
    await q1.locator("[data-key=prompt] textarea").fill("Who wrote Emile?");
    await q1.locator("[data-key=answers] input").fill("Rousseau");

    // Q2: Multiple choice
    await page.click("[data-add=question]");
    const q2 = page.locator("#panel .entry").nth(1);
    await q2.locator("[data-key=kind] label", { hasText: "Multiple choice" }).click();
    await q2.locator("[data-key=prompt] textarea").fill("Great Books philosophy?");
    await q2.locator(".choice input[type=text]").nth(0).fill("Essentialism");
    await q2.locator(".choice input[type=text]").nth(1).fill("Perennialism");
    await q2.locator(".choice").nth(1).locator("label.ring").click();

    // Q3: True / False
    await page.click("[data-add=question]");
    const q3 = page.locator("#panel .entry").nth(2);
    await q3.locator("[data-key=kind] label", { hasText: "True / False" }).click();
    await q3.locator("[data-key=prompt] textarea").fill("John Dewey championed learning by doing.");
    await q3.locator("[data-key=tfCorrect] label", { hasText: "False" }).click();
    assert.equal(await page.evaluate(() => cfg.rooms[0].questions[2].tfCorrect), false);
    await q3.locator("[data-key=tfCorrect] label", { hasText: "True" }).click();
    assert.equal(await page.evaluate(() => cfg.rooms[0].questions[2].tfCorrect), true);

    // Q4: Select all (multi)
    await page.click("[data-add=question]");
    const q4 = page.locator("#panel .entry").nth(3);
    await q4.locator("[data-key=kind] label", { hasText: "Select all" }).click();
    await q4.locator("[data-key=prompt] textarea").fill("Which thinkers favored child-centered learning?");
    await q4.locator(".choice input[type=text]").nth(0).fill("Dewey");
    await q4.locator(".choice input[type=text]").nth(1).fill("Montessori");
    await q4.locator(".choice input[type=text]").nth(2).fill("Strict Drill");
    await q4.locator("button[aria-label='Delete choice 4']").click();
    await q4.locator(".choice").nth(1).locator("label.wchk").click();
    assert.deepEqual(await page.evaluate(() => cfg.rooms[0].questions[3].correctSet), [0, 1]);

    // Q5: Number with tolerance and unit
    await page.click("[data-add=question]");
    const q5 = page.locator("#panel .entry").nth(4);
    await q5.locator("[data-key=kind] label", { hasText: "Number" }).click();
    await q5.locator("[data-key=prompt] textarea").fill("How many minutes are in one hour?");
    await q5.locator("[data-key=numAnswer] input").fill("60");
    await q5.locator("[data-key=tolerance] input").fill("2");
    await q5.locator("[data-key=unit] input").fill("min");

    // Q6: Fill in blank (cloze)
    await page.click("[data-add=question]");
    const q6 = page.locator("#panel .entry").nth(5);
    await q6.locator("[data-key=kind] label", { hasText: "Fill in blank" }).click();
    assert.match(await q6.locator(".blank-preview").textContent(), /No \[\[blanks\]\] yet/);
    await q6.locator(".insert-blank").click();
    assert.match(await q6.locator("[data-key=prompt] textarea").inputValue(), /\[\[answer\]\]/);
    await q6.locator("[data-key=prompt] textarea").fill("John Dewey wrote [[UNIQUECLOZE1|UC1]] about [[UNIQUECLOZE2]].");
    assert.match(await q6.locator(".blank-preview").textContent(), /2 blanks ready: UNIQUECLOZE1, UNIQUECLOZE2/);

    // Plain-text quiz round-trip preserves all 6 kinds
    await page.click("text=Edit all questions as text");
    const quizTxt = await page.inputValue("#quiz-text");
    assert.match(quizTxt, /TF: True/);
    assert.match(quizTxt, /\* Dewey[\s\S]*\* Montessori/);
    assert.match(quizTxt, /A: 60 ± 2 min/);
    assert.match(quizTxt, /\[\[UNIQUECLOZE1\|UC1\]\]/);
    await page.click("text=Use this text");
    assert.deepEqual(await page.evaluate(() => cfg.rooms[0].questions.map(q => q.kind)), ["short", "choice", "truefalse", "multi", "number", "blank"]);

    // Room 2: Ordering with dynamic axis labels
    await page.click("#add-room");
    await page.click("#add-menu button[data-type=ordering]");
    await page.click("button:has-text('Cause → Effect')");
    assert.equal(await page.evaluate(() => cfg.rooms[1].startLabel), "Cause");
    assert.equal(await page.evaluate(() => cfg.rooms[1].endLabel), "Effect");
    await page.locator("#panel .entry").nth(0).locator("[data-key=text] textarea").fill("Common school advocacy");
    await page.locator("#panel .entry").nth(0).locator("[data-key=label] input").fill("1837");
    await page.locator("#panel .entry").nth(1).locator("[data-key=text] textarea").fill("Public schools expand");
    await page.locator("#panel .entry").nth(1).locator("[data-key=label] input").fill("1852");

    // Accessibility check rules on new kinds
    const blankMany = await page.evaluate(() => a11yCheck({
      meta: { title: "T" }, intro: { story: "S" }, finish: { exitPassword: "PASS2" },
      rooms: [{ type: "quiz", title: "Q", story: "Answer all.", hintsEnabled: true, hints: ["Think carefully."],
        questions: [{ kind: "blank", prompt: "[[a]] [[b]] [[c]] [[d]] [[e]]" }] }]
    }).map(n => n.rule));
    assert.ok(blankMany.includes("many-items"), "more than 4 blanks flagged as many-items");

    // Suggest gentle hints works on mixed 6-kind quiz & custom-label ordering with 0 hintWarnings
    await page.click("#tab-hints");
    await page.click("#suggest-hints");
    assert.deepEqual(await page.evaluate(() => ER.hintWarnings(cfg.rooms[1])), []);
    await page.click("#nav .item:has-text('1.')");
    await page.click("#tab-hints");
    await page.click("#suggest-hints");
    assert.deepEqual(await page.evaluate(() => ER.hintWarnings(cfg.rooms[0])), []);

    // Answer key envelope lists answers for all 6 kinds
    await page.click("#tab-items");
    await page.focus("#answer-key summary"); await page.keyboard.press("Enter");
    const keyText = await page.textContent("#answer-key .keycard");
    for (const expected of ["Rousseau", "Perennialism", "True", "Dewey", "Montessori", "60", "UNIQUECLOZE1", "UNIQUECLOZE2"]) {
      assert.ok(keyText.includes(expected), `answer key missing ${expected}`);
    }

    // Answer sheet prints all new kinds accurately
    await page.click("#btn-review");
    const sheetText = (await page.frameLocator(".overlay iframe").locator("body").textContent()).replace(/\s+/g, " ");
    for (const expected of ["True", "Dewey (correct)", "Montessori (correct)", "60 ± 2 min", "UNIQUECLOZE1", "UNIQUECLOZE2", "Cause → Effect"]) {
      assert.ok(sheetText.includes(expected), `answer sheet missing ${expected}`);
    }
    await page.keyboard.press("Escape");

    // Paper packet is 100% student-safe (ZERO answers leaked!)
    await page.click("#btn-export");
    await page.click("#btn-paper-packet");
    const pktFrame = page.frameLocator(".overlay iframe");
    await pktFrame.locator("h1").waitFor();
    const pktHtml = await page.locator(".overlay iframe").evaluate(f => f.srcdoc);
    const pktText = await pktFrame.locator("body").textContent();
    assert.match(pktText, /True/);
    assert.match(pktText, /False/);
    assert.match(pktText, /Select all that apply/);
    assert.match(pktText, /min/);
    assert.match(pktText, /________/);
    assert.match(pktText, /Cause → Effect/);
    for (const secret of ["UNIQUECLOZE1", "UNIQUECLOZE2", "UC1", "[[", "DYNAMIC6", "60 ± 2", "(correct)", "Rousseau"]) {
      assert.equal(pktHtml.includes(secret), false, `paper packet leaked: ${secret}`);
    }
    await page.keyboard.press("Escape");

    // Exported game plays and unlocks with all 6 question kinds + ordering room
    await page.click("#btn-export");
    const file = await download(page, "#export-html");
    const game = await browser.newPage();
    const gErrors = []; game.on("pageerror", e => gErrors.push(e.message));
    await game.goto("file://" + file);
    await game.click("#begin");
    const slips = game.locator("#qf .slip");
    await slips.nth(0).locator("input").fill("Rousseau");
    await slips.nth(1).locator("label", { hasText: "Perennialism" }).click();
    await slips.nth(2).locator("label", { hasText: "True" }).click();
    await slips.nth(3).locator("label", { hasText: "Dewey" }).click();
    await slips.nth(3).locator("label", { hasText: "Montessori" }).click();
    await slips.nth(4).locator("input").fill("61");
    await slips.nth(5).locator("input").nth(0).fill("UNIQUECLOZE1");
    await slips.nth(5).locator("input").nth(1).fill("UNIQUECLOZE2");
    await game.click("#try");
    await door(game, "Room 2");
    const firstOrder = await game.locator("#order li .t").first().textContent();
    if (!firstOrder.includes("Common school advocacy")) {
      await game.locator("#order li").first().getByRole("button", { name: "Move down" }).click();
    }
    await game.click("#try");
    await door(game, "You Escaped");
    assert.equal(await game.textContent("#exit-password"), "DYNAMIC6");
    assert.deepEqual(gErrors, []);
    assert.deepEqual(page.errors, []);
    await game.close(); await page.close();
  });

  await test("Room types #7 (pairs) & #8 (passage) + 4th look (specimens): authoring, answer key, answer sheet, student-safe paper packet, and playable export", async () => {
    const page = await openEditor(browser, base);
    await page.click("#btn-new"); await page.click("#new-blank");
    await page.fill("text=Escape room title >> xpath=.. >> input", "Museum Archive");
    await page.click("#nav .item:has-text('Finish & grading')");
    await page.fill("text=Exit password >> xpath=.. >> input", "SPECIMEN8");

    // Delete initial blank quiz room so Rooms 1..3 are specimens, pairs, passage
    await page.click("button[aria-label^='Delete room 1']");
    await page.click("#ask-ok");

    // Room 1: Matching room with 4th look (Museum specimens)
    await page.click("#add-room");
    await page.click("#add-menu button[data-type=matching]");
    await page.locator("#panel .entry").nth(0).locator("[data-key=term] input").fill("Trilobite");
    await page.locator("#panel .entry").nth(0).locator("[data-key=clue] textarea").fill("Ancient fossil arthropod");
    await page.locator("#panel .entry").nth(1).locator("[data-key=term] input").fill("Ammonite");
    await page.locator("#panel .entry").nth(1).locator("[data-key=clue] textarea").fill("Coiled marine shell");
    await page.click("#tab-lock");
    await page.locator("#look-row label", { hasText: "Museum specimens" }).click();
    assert.equal(await page.evaluate(() => cfg.rooms[0].look), "specimens");
    assert.match(await page.textContent("#look-help"), /specimen plaque/);
    const specCode = await page.evaluate(() => ER.matching(cfg.rooms[0]).answer);

    // Room 2: Match the pairs
    await page.click("#add-room");
    await page.click("#add-menu button[data-type=pairs]");
    assert.match(await page.textContent("main h2"), /New pairs room/);
    await page.locator("[data-key=leftHeading] input").fill("Thinker");
    await page.locator("[data-key=rightHeading] input").fill("Core idea");
    const pairData = [["Dewey", "Learning by doing"], ["Montessori", "Prepared environment"], ["Freire", "Problem-posing"]];
    for (let i = 0; i < pairData.length; i++) {
      await page.locator("#panel .entry").nth(i).locator("[data-key=left] input").fill(pairData[i][0]);
      await page.locator("#panel .entry").nth(i).locator("[data-key=right] input").fill(pairData[i][1]);
    }
    await page.focus("#answer-key summary"); await page.keyboard.press("Enter");
    const pairsKey = await page.textContent("#answer-key .keycard");
    assert.match(pairsKey, /Dewey → Learning by doing/);
    assert.match(pairsKey, /Freire → Problem-posing/);
    await page.click("#tab-hints");
    await page.click("#suggest-hints");
    assert.deepEqual(await page.evaluate(() => ER.hintWarnings(cfg.rooms[1])), []);

    // Room 3: Fill-in-the-blanks manuscript (passage) with Word Bank + decoys
    await page.click("#add-room");
    await page.click("#add-menu button[data-type=passage]");
    assert.match(await page.textContent("main h2"), /New manuscript room/);
    assert.match(await page.textContent(".blank-preview"), /No \[\[blanks\]\] yet/);
    await page.click(".insert-blank");
    assert.match(await page.inputValue("[data-key=passage] textarea"), /\[\[answer\]\]/);
    await page.fill("[data-key=passage] textarea", "In [[1916]], John Dewey argued that schools should nurture [[democracy]].");
    assert.match(await page.textContent(".blank-preview"), /2 blanks ready: 1916, democracy/);
    assert.equal(await page.isChecked("#passage-wordbank"), true);
    await page.fill("[data-key=decoys] textarea", "Behaviorism, Scholasticism");
    assert.deepEqual(await page.evaluate(() => cfg.rooms[2].decoys), ["Behaviorism", "Scholasticism"]);
    const passageKey = await page.textContent("#answer-key .keycard");
    assert.match(passageKey, /Blank 1: 1916/);
    assert.match(passageKey, /Blank 2: democracy/);
    await page.click("#tab-hints");
    await page.click("#suggest-hints");
    assert.deepEqual(await page.evaluate(() => ER.hintWarnings(cfg.rooms[2])), []);

    // Accessibility check rules for pairs (>8) & passage (>10 blanks, 0 blanks)
    const a11yRules = await page.evaluate(() => a11yCheck({
      meta: { title: "T" }, intro: { story: "S" }, finish: { exitPassword: "PASS2" },
      rooms: [
        { type: "pairs", title: "P", story: "Match.", hintsEnabled: true, hints: ["Start sure."],
          pairs: Array.from({ length: 9 }, (_, i) => ({ left: `L${i}`, right: `R${i}` })) },
        { type: "passage", title: "M", story: "Fill.", hintsEnabled: true, hints: ["Read first."],
          passage: Array.from({ length: 11 }, (_, i) => `[[w${i}]]`).join(" "), wordBank: true, decoys: [] }
      ]
    }).map(n => n.rule));
    assert.equal(a11yRules.filter(r => r === "many-items").length, 2, "flags >8 pairs and >10 passage blanks");

    // Answer sheet shows specimens, pairs, and completed manuscript + decoys
    await page.click("#btn-review");
    const sheetText = (await page.frameLocator(".overlay iframe").locator("body").textContent()).replace(/\s+/g, " ");
    for (const s of ["museum specimen plaques", "Dewey → Learning by doing", "Montessori → Prepared environment", "1916", "democracy", "Behaviorism, Scholasticism"]) {
      assert.ok(sheetText.includes(s), `answer sheet missing ${s}`);
    }
    await page.keyboard.press("Escape");

    // Paper packet is 100% student-safe (no [[brackets]], no exit password, shuffled right column & Word Bank)
    await page.click("#btn-export");
    await page.click("#btn-paper-packet");
    const pktFrame = page.frameLocator(".overlay iframe");
    await pktFrame.locator("h1").waitFor();
    const pktHtml = await page.locator(".overlay iframe").evaluate(f => f.srcdoc);
    const pktText = await pktFrame.locator("body").textContent();
    assert.match(pktText, /Thinker/);
    assert.match(pktText, /Core idea/);
    assert.match(pktText, /Word Bank/);
    assert.match(pktText, /Behaviorism/);
    assert.match(pktText, /________/);
    for (const secret of ["[[", "SPECIMEN8", "Lock combination: " + specCode]) {
      assert.equal(pktHtml.includes(secret), false, `paper packet leaked: ${secret}`);
    }
    await page.keyboard.press("Escape");

    // Exported game plays cleanly through Specimens → Pairs → Passage (Word Bank) to certificate
    await page.click("#btn-export");
    const file = await download(page, "#export-html");
    const game = await browser.newPage();
    const gErrors = []; game.on("pageerror", e => gErrors.push(e.message));
    await game.goto("file://" + file);
    await game.click("#begin");
    await game.locator(".specimens .specimen").first().waitFor();
    assert.equal(await game.locator(".specimens .specimen").count(), 2, "specimen cards rendered");
    await game.fill("#answer", specCode);
    await game.click("#try");
    await door(game, "Room 2");
    for (let i = 0; i < 3; i++) await game.click(`.pair-opt[data-i="${i}"][data-v="${i}"]`);
    await game.click("#try");
    await door(game, "Room 3");
    assert.equal(await game.locator(".wb-chip").count(), 4, "2 blank answers + 2 decoys in Word Bank");
    await game.click('.wb-chip[data-word="1916"]');
    await game.click('.wb-chip[data-word="democracy"]');
    await game.click("#try");
    await door(game, "You Escaped");
    assert.equal(await game.textContent("#exit-password"), "SPECIMEN8");
    assert.deepEqual(gErrors, []);
    assert.deepEqual(page.errors, []);
    await game.close(); await page.close();
  });

  await test("Starter room template gallery (#btn-templates): discipline filters, STEM & Mixed 6-kind rooms start unchecked, Undo removes cleanly, and mix summary updates", async () => {
    const page = await openEditor(browser, base);
    assert.match(await page.textContent("#settings-mix-summary"), /5 rooms/);

    const before = await page.evaluate(() => cfg.rooms.length);
    await page.click("#add-room");
    assert.equal(await page.locator("#add-menu button[data-type]").count(), 8, "still 8 room types in add menu");
    await page.click("#btn-templates");
    await page.locator(".overlay h2:has-text('Starter room templates')").waitFor();
    assert.match(await page.textContent(".overlay"), /zero pre-filled facts\. All items start unchecked/);
    assert.equal(await page.locator(".overlay button.tpl-tag").count(), 7, "All + 6 discipline filter buttons");

    // Filter by STEM/Math
    await page.locator(".overlay button.tpl-tag", { hasText: "STEM/Math" }).click();
    assert.equal(await page.locator(".overlay button.tpl-tag", { hasText: "STEM/Math" }).getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator(".overlay button[data-template='stem-check']").count(), 1);
    assert.equal(await page.locator(".overlay button[data-template='mixed-review']").count(), 1);
    assert.equal(await page.locator(".overlay button[data-template='reading-check']").count(), 0, "non-STEM template hidden");

    // Add STEM & Math problem check
    await page.click(".overlay button[data-template='stem-check']");
    assert.equal(await page.locator(".overlay").count(), 0, "overlay closes after adding");
    assert.equal(await page.evaluate(() => cfg.rooms.length), before + 1);
    assert.equal(await page.textContent("#page-title"), "STEM & Math problem check");
    assert.deepEqual(await page.evaluate(() => cfg.rooms[cfg.rooms.length - 1].questions.map(q => q.kind)), ["number", "number", "multi", "blank"]);
    assert.equal(await page.evaluate(() => cfg.rooms[cfg.rooms.length - 1].questions.every(q => q.verified === false)), true, "every STEM slot starts unchecked");

    // Add Mixed-format strongbox (all 6 question kinds)
    await page.click("#add-room");
    await page.click("#btn-templates");
    await page.locator(".overlay button[data-template='mixed-review']").waitFor();
    await page.click(".overlay button[data-template='mixed-review']");
    assert.equal(await page.evaluate(() => cfg.rooms.length), before + 2);
    assert.equal(await page.textContent("#page-title"), "Mixed-format strongbox");
    assert.deepEqual(await page.evaluate(() => cfg.rooms[cfg.rooms.length - 1].questions.map(q => q.kind)), ["short", "choice", "truefalse", "multi", "number", "blank"]);
    assert.equal(await page.evaluate(() => cfg.rooms[cfg.rooms.length - 1].questions.every(q => q.verified === false)), true, "every mixed-format slot starts unchecked");

    // Export folder displays dynamic room & question variety mix summary
    await page.click("#btn-export");
    assert.match(await page.textContent("#export-mix-summary"), /7 rooms/);
    await page.keyboard.press("Escape");

    // Undo cleanly removes each added template room
    await page.click("#btn-undo");
    assert.equal(await page.evaluate(() => cfg.rooms.length), before + 1);
    await page.click("#btn-undo");
    assert.equal(await page.evaluate(() => cfg.rooms.length), before);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("the editor asks for nothing from the internet and its fonts are built in", async () => {
    const page = await browser.newPage();
    const outside = [];
    page.on("request", r => { const u = r.url(); if (!u.startsWith(base) && !/^(data|blob|about):/.test(u)) outside.push(u); });
    await page.goto(base + "/editor.html?mode=advanced");
    await page.click("#btn-review"); await page.keyboard.press("Escape");
    await page.click("#btn-preview"); await page.frameLocator(".preview iframe").locator("#begin").waitFor();
    assert.deepEqual(outside, []);
    assert.equal(await page.evaluate(async () => { await document.fonts.ready; return ["Atkinson Hyperlegible", "Fraunces Soft"].every(f => document.fonts.check(`16px "${f}"`, "Abc")); }), true);
    await page.close();
  });

  await browser.close();
  server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
})();
