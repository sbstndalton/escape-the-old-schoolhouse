// Automated play-through of the web version. Run with `npm test`.
// Screenshots of every room are saved to tests/screenshots/ for a visual check.
const { chromium } = require("playwright");
const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");
const { start } = require("../scripts/serve.js");

const SHOTS = path.join(__dirname, "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });

const TIMELINE_ORDER = ["Plato", "Rousseau", "Horace", "Montessori", "Dewey", "Freire", "Adler"];
const OBSERVATIONS = [0, 1, 0, 1, 0, 1, 0, 1]; // 0 = Traditional, 1 = Progressive
// Nothing moves on by itself after a solve: the player presses "Go through the door" (#onward), and the next
// screen appears within about 150 ms. door() presses it and waits for the new heading.
async function door(page, heading) {
  await page.click("#onward");
  await page.locator("#stage h2", { hasText: heading }).waitFor();
}

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✔ ${name}`); }
  catch (e) { failed++; console.log(`  ✘ ${name}\n      ${e.message.split("\n").join("\n      ")}`); }
}

async function newPage(browser, base, { scorm = false, viewport = { width: 1000, height: 900 }, reducedMotion = "no-preference", init = null } = {}) {
  const page = await browser.newPage({ viewport, reducedMotion });
  await page.addInitScript(require("./skip-ask.js"));            // a returning visitor: the first-visit prompt is tested in tests/a11y-prompt.js
  if (init) await page.addInitScript(init);
  page.errors = [];
  page.externalRequests = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") page.errors.push(m.text()); });
  await page.route("**/*", route => {
    const u = route.request().url();
    if (u.startsWith(base) || u.startsWith("data:")) return route.continue();
    page.externalRequests.push(u); return route.abort();
  });
  if (scorm) {
    await page.addInitScript(() => {
      window.__scorm = {};
      window.API = {
        LMSInitialize: () => "true", LMSCommit: () => "true", LMSFinish: () => "true",
        LMSGetValue: k => (k === "cmi.core.student_name" ? "Doe, Jane" : k === "cmi.core.lesson_status" ? "not attempted" : ""),
        LMSSetValue: (k, v) => { window.__scorm[k] = v; return "true"; },
      };
    });
  }
  await page.goto(base + "/play.html");
  return page;
}

async function solveTimeline(page) {
  const rank = s => TIMELINE_ORDER.findIndex(k => s.includes(k));
  for (let pass = 0; pass < 8; pass++) {
    for (let i = 0; i < 6; i++) {
      const t = await page.$$eval("#order li .t", els => els.map(e => e.textContent));
      if (rank(t[i]) > rank(t[i + 1])) await page.locator("#order li").nth(i).getByRole("button", { name: "Move down" }).click();
    }
  }
}

async function playThrough(page, shotPrefix) {
  // The page itself never scrolls (the room scrolls inside the scene when it is taller than the window), so a
  // plain screenshot shows the top of each room. Wait for the doors to finish parting first.
  const shot = async n => { if (!shotPrefix) return; await page.waitForTimeout(900); await page.screenshot({ path: path.join(SHOTS, `${shotPrefix}-${n}.png`) }); };
  await shot("0-intro");
  await page.fill("#pname", (await page.inputValue("#pname")) || "Test Student");
  await page.click("#begin");
  await shot("1-library");
  await page.fill("#answer", "learn"); await page.click("#try"); await door(page, "Room 2");
  await shot("2-gallery");
  await page.fill("#answer", "9154"); await page.click("#try"); await door(page, "Room 3");
  await shot("3-timeline");
  await solveTimeline(page); await page.click("#try");
  assert.match(await page.textContent("#msg"), /lock drops open/);
  await door(page, "Room 4");
  await shot("4-observation");
  for (let i = 0; i < 8; i++) await page.click(`.seg button[data-i="${i}"][data-v="${OBSERVATIONS[i]}"]`);
  await page.click("#try"); await door(page, "Room 5");
  await shot("5-mirror");
  // The mirror asks one question at a time. Nothing moves on by itself: the plate goes to the next question,
  // and on the last one it finishes.
  for (let i = 0; i < 6; i++) { await page.locator(`input[name=q${i}]`).nth(2).check(); await page.click("#try"); }
  await door(page, "You Escaped");
  await shot("6-escaped");
}

(async () => {
  const server = await start(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  console.log("Escape the Old Schoolhouse: web tests\n");

  await test("full play-through reaches the certificate with the exit password", async () => {
    const page = await newPage(browser, base);
    await playThrough(page, "desktop");
    const text = await page.textContent("#stage");
    assert.match(text, /You Escaped!/);
    assert.match(text, /DEWEY1916/);
    assert.match(text, /Your reflection: Progressivism/);
    assert.match(await page.textContent("#draft-more"), /45 of 45 items haven't been checked/);
    assert.deepEqual(page.errors, [], "page had JavaScript errors");
    await page.close();
  });

  await test("SCORM: fills student name and reports completed + score 100", async () => {
    const page = await newPage(browser, base, { scorm: true });
    assert.equal(await page.inputValue("#pname"), "Jane Doe");
    await playThrough(page);
    const s = await page.evaluate(() => window.__scorm);
    assert.equal(s["cmi.core.lesson_status"], "completed");
    assert.equal(s["cmi.core.score.raw"], "100");
    assert.match(s["cmi.core.session_time"], /^\d{4}:\d{2}:\d{2}$/);
    await page.close();
  });

  await test("wrong answers are rejected with feedback", async () => {
    const page = await newPage(browser, base);
    await page.click("#begin");
    await page.fill("#answer", "wrong"); await page.click("#try");
    assert.match(await page.textContent("#msg"), /won't budge/);
    await page.fill("#answer", "learn"); await page.click("#try"); await door(page, "Room 2");
    await page.fill("#answer", "1234"); await page.click("#try");
    assert.match(await page.textContent("#msg"), /ERROR/);
    await page.close();
  });

  await test("teaching extras: Crumb answers each try, a solved room shows its recap, and the certificate has stamps and a one-minute paper", async () => {
    const page = await newPage(browser, base);
    await page.click("#begin");
    assert.equal(await page.locator("#quip").isVisible(), false, "no Crumb line before a try");
    await page.fill("#answer", "wrong"); await page.click("#try");
    assert.match(await page.textContent("#quip"), /Professor Crumb[\s\S]*Not yet/, "a wrong try gets a growth-minded line");
    assert.equal(await page.locator("#debrief").count(), 0, "no recap before the room is solved");
    await page.fill("#answer", "learn"); await page.click("#try"); await page.locator("#onward").waitFor();
    const recap = await page.textContent("#debrief");
    assert.match(recap, /What you just unlocked/); assert.match(recap, /Essentialism/); assert.match(recap, /Why it matters\./);
    assert.doesNotMatch(recap, /Idealism/, "decoys are not in the recap");
    assert.equal(await page.evaluate(() => document.activeElement.id), "onward", "focus is still on the door plate");
    await page.waitForFunction(() => /A short recap of what you unlocked is on the page\./.test(document.querySelector("#live").textContent));   // say() writes a moment after it empties the region
    assert.equal(await page.locator("#debrief .listen").count(), 1, "the recap can be read aloud");
    await page.close();
    const end = await newPage(browser, base);
    await playThrough(end);
    const stamps = await end.locator(".passport li b").allTextContents();
    assert.ok(stamps.length >= 1 && stamps.includes("Self-reliant"), "a hint-free run earns Self-reliant: " + stamps);
    await end.fill("#minute-paper", "Dewey, and: why 1916?");
    assert.equal(await end.textContent("#mp-print"), "One-minute paper: Dewey, and: why 1916?");
    await end.close();
  });

  await test("no hints appear unless the teacher turns them on", async () => {
    const page = await newPage(browser, base);
    await page.click("#begin");
    assert.equal(await page.locator("#hint-btn").count(), 0);
    await page.fill("#answer", "wrong"); await page.click("#try");
    assert.equal(await page.locator("#hint-btn").count(), 0);
    assert.doesNotMatch(await page.textContent("#stage"), /hint/i);
    await page.close();
  });

  await test("works on a phone-sized screen without sideways scrolling", async () => {
    const page = await newPage(browser, base, { viewport: { width: 390, height: 844 } });
    await playThrough(page, "phone");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `page is ${overflow}px wider than the screen`);
    await page.close();
  });

  await test("makes no requests outside the game (fully offline)", async () => {
    const page = await newPage(browser, base);
    await playThrough(page);
    assert.deepEqual(page.externalRequests, []);
    await page.close();
  });

  await test("books and portraits show every code as text, and the rooms still solve", async () => {
    const page = await newPage(browser, base);
    await page.click("#begin");
    const clean = t => t.replace(/\s+/g, " ").trim();
    // Room 1 is drawn as books on a shelf
    await page.locator(".shelf").waitFor();
    assert.equal(await page.locator(".shelf .vol").count(), 10);                 // five that the clues describe and five decoys
    assert.deepEqual((await page.locator(".vol .letter b").allTextContents()).sort(), ["A", "B", "C", "D", "E", "F", "G", "L", "N", "R"]);
    const books = (await page.locator(".shelf > li").allTextContents()).map(clean);
    assert.ok(books.includes("Code L: Essentialism"), `screen-reader text for a book, got: ${books.join(" | ")}`);
    assert.equal(await page.locator("ol.clues .icard").count(), 5, "clues are index cards");
    assert.match(clean(await page.locator(".icard").first().textContent()), /^Clue 1 ?All students should master/);
    assert.equal(await page.locator(".vol .band:not([aria-hidden=true])").count(), 0, "decoration is hidden from screen readers");
    await page.fill("#answer", "learn"); await page.click("#try");
    assert.equal(await page.locator(".lock.unlocked").count(), 1, "the padlock opens");
    await door(page, "Room 2");
    // Room 2 is drawn as framed portraits with brass plates
    assert.equal(await page.locator(".gallery .portrait").count(), 8);
    assert.deepEqual((await page.locator(".plate b").allTextContents()).sort(), ["1", "2", "3", "4", "5", "7", "8", "9"]);
    const dewey = clean(await page.locator(".portrait", { hasText: "John Dewey" }).textContent());
    assert.match(dewey, /John Dewey.*Code (No\. ?)?9$/);
    assert.equal(await page.locator(".portrait .gilt[aria-hidden=true]").count(), 8);
    await page.fill("#answer", "9154"); await page.click("#try");
    await door(page, "Room 3");
    // Every portrait is signed with the sitter's initials; an unknown look, or a very long name on a book, falls back to plain cards
    await page.evaluate(() => go(2));
    await page.locator(".portrait", { hasText: "John Dewey" }).locator(".sitter i", { hasText: /^JD$/ }).waitFor();
    await page.evaluate(() => { ROOMS[0].look = "something-else"; go(1); });
    await page.locator(".mcard").first().waitFor();
    assert.equal(await page.locator(".mcard").count(), 10);
    assert.equal(await page.locator("ol.clues li").count(), 5);
    await page.evaluate(() => { ROOMS[0].look = "books"; ROOMS[0].cards[0].term = "A very long name that could never fit on the spine of a book"; go(1); });
    await page.locator(".mcard").first().waitFor();
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("a wrong answer moves only the lock, and the certificate gets a seal and one burst of confetti", async () => {
    const page = await newPage(browser, base);
    assert.equal(await page.getAttribute("html", "data-motion"), "on");
    await page.click("#begin");
    await page.fill("#answer", "wrong"); await page.click("#try");
    assert.equal(await page.locator(".lock.nope").count(), 1);
    assert.equal(await page.locator("#stage.shake").count(), 0, "the board itself doesn't shake");
    assert.equal(await page.evaluate(() => document.activeElement.id), "try", "focus stays where the student was");
    await page.evaluate(() => { S.player = "Test Student"; go(ROOMS.length + 1); });
    await page.locator(".cert .seal").waitFor();
    assert.equal(await page.getAttribute(".cert .seal", "aria-hidden"), "true");
    await page.locator("#confetti").waitFor({ state: "attached", timeout: 3000 });
    await page.locator("#confetti").waitFor({ state: "detached", timeout: 5000 });   // it cleans up after itself
    assert.equal(await page.evaluate(() => document.activeElement.tagName + ":" + document.activeElement.textContent), "H2:You Escaped!", "focus moves to the new screen's heading");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("reduced motion: the whole game plays with no animation at all", async () => {
    const page = await newPage(browser, base, { reducedMotion: "reduce" });
    assert.equal(await page.getAttribute("html", "data-motion"), "off");
    assert.equal(await page.isDisabled("#motion-toggle"), true);
    assert.equal(await page.getAttribute("#motion-toggle", "aria-checked"), "false");
    assert.equal(await page.evaluate(() => document.querySelector("#motion-why").hidden), false, "the notebook says why the switch can't be turned on");
    await page.click("#begin");
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0, "nothing animates when a room opens");
    await page.fill("#answer", "wrong"); await page.click("#try");
    assert.match(await page.textContent("#msg"), /won't budge/);
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0, "nothing animates on a wrong try");
    await page.fill("#answer", "learn"); await page.click("#try");
    assert.equal(await page.locator(".lock.unlocked").count(), 1, "the lock still shows as open");
    assert.equal(await page.locator(".sparks").count(), 0);
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0, "nothing animates when a lock opens");
    await page.evaluate(() => go(0));
    await playThrough(page, "reduced");
    assert.match(await page.textContent("#stage"), /DEWEY1916/);
    assert.equal(await page.locator("#confetti").count(), 0);
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0, "nothing animates on the certificate");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("the Motion switch in the notebook turns animation off, remembers it, and works without browser storage", async () => {
    const page = await newPage(browser, base);
    await page.click("#watch");                                    // the pocket watch opens the notebook (pause menu)
    await page.click("#motion-toggle");
    assert.equal(await page.getAttribute("#motion-toggle", "aria-checked"), "false");
    assert.equal(await page.textContent("#motion-toggle .st"), "off", "the state is also written out");
    assert.equal(await page.getAttribute("html", "data-motion"), "off");
    await page.keyboard.press("Escape");
    assert.equal(await page.isHidden("#pause"), true, "Esc closes the notebook");
    await page.click("#begin");
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    await page.reload();
    assert.equal(await page.getAttribute("html", "data-motion"), "off", "the choice is remembered");
    await page.keyboard.press("Escape");                           // Esc opens it too
    await page.click("#motion-toggle");
    assert.equal(await page.getAttribute("html", "data-motion"), "on");
    await page.close();
    // Some LMS frames block storage: the game and the button must still work.
    const blocked = await newPage(browser, base, { init: () => {
      Object.defineProperty(window, "localStorage", { get(){ throw new Error("storage is blocked"); } });
    } });
    assert.equal(await blocked.getAttribute("html", "data-motion"), "on");
    await blocked.click("#watch");
    await blocked.click("#motion-toggle");
    assert.equal(await blocked.getAttribute("html", "data-motion"), "off");
    await blocked.click("#sound-toggle-2");                        // the sound switch must not need storage either
    await blocked.click("#resume");
    await blocked.click("#begin");
    await blocked.fill("#answer", "learn"); await blocked.click("#try");
    await door(blocked, "Room 2");
    assert.deepEqual(blocked.errors, []);
    await blocked.close();
  });

  await test("the combination lock opens from the keyboard alone: arrows, typing and Enter", async () => {
    const page = await newPage(browser, base);
    await page.click("#begin");
    await page.locator("#stage h2:has-text('Room 1')").waitFor();
    const dial = page.locator(".dial");
    assert.equal(await dial.count(), 5, "one dial per character");
    await dial.first().focus();
    for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowUp");      // blank, A, B ... L
    assert.equal(await dial.first().getAttribute("aria-valuetext"), "L, 12 of 26");
    await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowDown");
    assert.equal(await page.inputValue("#answer"), "L", "the text field follows the dials");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.type("earn");                                        // typing sets a dial and moves to the next
    assert.equal(await page.inputValue("#answer"), "LEARN");
    assert.deepEqual(await dial.evaluateAll(els => els.map(e => e.querySelectorAll(".strip i")[1].textContent)), ["L", "E", "A", "R", "N"]);
    await page.keyboard.press("Enter");
    assert.equal(await page.locator(".lock.unlocked").count(), 1);
    assert.equal(await page.evaluate(() => document.activeElement.id), "onward", "focus moves to the door plate");
    await page.keyboard.press("Enter");
    await page.locator("#stage h2:has-text('Room 2')").waitFor();
    // and the other way round: typing in the field turns the dials; a click on a dial's stud turns it one notch
    await page.fill("#answer", "91");
    assert.deepEqual(await dial.evaluateAll(els => els.map(e => e.getAttribute("aria-valuetext"))), ["9", "1", "blank", "blank"]);
    await page.locator(".dial").nth(2).locator(".nub").first().click();
    assert.equal(await page.inputValue("#answer"), "910");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("papers open in the examine view and go back with Esc, the close button or a click outside", async () => {
    const page = await newPage(browser, base);
    await page.click("#begin");
    await page.locator("#stage h2:has-text('Room 1')").waitFor();
    assert.equal(await page.isHidden("#examine"), true);
    const card = page.locator(".icard").first();
    await card.click();
    assert.equal(await page.isVisible("#examine"), true);
    assert.equal(await page.getAttribute("#examine", "role"), "dialog");
    assert.match(await page.textContent("#examine"), /Clue 1.*E\. D\. Hirsch Jr\./s, "the whole clue is readable up close");
    assert.equal(await page.evaluate(() => document.activeElement.className), "x", "focus moves to the close button");
    await page.keyboard.press("Escape");
    assert.equal(await page.isHidden("#examine"), true);
    assert.equal(await page.isHidden("#pause"), true, "that Esc only put the paper back");
    assert.equal(await page.evaluate(() => document.activeElement.matches(".icard > button.no")), true, "focus returns to the card's button");
    await page.locator(".vol").first().click();                            // a book tips out and shows its catalogue card
    assert.match(await page.textContent("#examine"), /Code [A-Z]/);
    await page.mouse.click(8, 8);                                           // click outside
    assert.equal(await page.isHidden("#examine"), true);
    await page.locator(".story").click();
    assert.match(await page.textContent("#examine"), /5-letter word/);
    await page.click("#examine .x");
    assert.equal(await page.isHidden("#examine"), true);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("sorting: pick up a slip and press a rubber stamp, or use the slip's own boxes", async () => {
    const page = await newPage(browser, base);
    await page.click("#begin");
    await page.evaluate(() => go(4));
    await page.locator("#stage h2:has-text('Room 4')").waitFor();
    assert.equal(await page.locator(".stamp").count(), 2, "one stamp per category");
    await page.locator(".ev .pick").nth(2).click();
    assert.equal(await page.locator(".ev.sel").getAttribute("data-i"), "2");
    await page.click(".stamp[data-v='0']");
    assert.equal(await page.getAttribute(".seg button[data-i='2'][data-v='0']", "aria-pressed"), "true", "the slip takes the ink");
    assert.equal(await page.getAttribute(".seg button[data-i='2'][data-v='1']", "aria-pressed"), "false");
    assert.equal(await page.locator(".ev.sel").getAttribute("data-i"), "3", "the next unstamped slip is picked up");
    await page.click(".stamp[data-v='1']");
    assert.equal(await page.locator(".seg button.on").count(), 2);
    await page.click(".stamp[data-v='0']");                                 // slip 5, stamped wrong on purpose
    await page.click(".seg button[data-i='4'][data-v='1']");                // then corrected with its own box
    assert.equal(await page.locator(".seg button[data-i='4'].on").count(), 1, "a slip holds one stamp at a time");
    await page.click("#try");
    assert.match(await page.textContent("#msg"), /Choose a category for every item first/);
    for (const i of [0, 1, 4, 5, 6, 7]) await page.click(`.seg button[data-i="${i}"][data-v="${OBSERVATIONS[i]}"]`);
    await page.click("#try");
    assert.equal(await page.locator(".lock.unlocked").count(), 1);
    assert.equal(await page.textContent("#counter span"), "8");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("sound: the mute button is remembered, and the game runs with no Web Audio at all", async () => {
    const page = await newPage(browser, base);
    assert.equal(await page.getAttribute("#sound-toggle", "aria-checked"), "false", "sound starts off for quiet classrooms");
    assert.equal(await page.getAttribute("#sound-toggle", "role"), "switch");
    assert.equal(await page.evaluate(() => typeof SND.play), "function");
    await page.click("#sound-toggle");
    assert.equal(await page.getAttribute("#sound-toggle", "aria-checked"), "true");
    assert.equal(await page.getAttribute("#sound-toggle", "title"), "Sound is on");
    await page.reload();
    assert.equal(await page.getAttribute("#sound-toggle", "aria-checked"), "true", "the choice is remembered");
    await page.click("#watch");
    assert.equal(await page.getAttribute("#sound-toggle-2", "aria-checked"), "true");
    assert.equal(await page.textContent("#sound-toggle-2 .st"), "on");
    await page.click("#sound-toggle-2");                                     // the notebook has the same switch
    assert.equal(await page.getAttribute("#sound-toggle", "aria-checked"), "false");
    await page.click("#resume");
    await page.click("#begin");
    await page.fill("#answer", "learn"); await page.click("#try");
    await door(page, "Room 2");
    assert.deepEqual(page.errors, []);
    await page.close();
    for (const init of [() => { window.AudioContext = undefined; window.webkitAudioContext = undefined; },
                        () => { window.AudioContext = window.webkitAudioContext = function(){ throw new Error("audio is blocked"); }; }]) {
      const mute = await newPage(browser, base, { init });
      await mute.click("#begin");
      await mute.fill("#answer", "wrong"); await mute.click("#try");
      await mute.locator(".dial").first().focus(); await mute.keyboard.type("learn"); await mute.keyboard.press("Enter");
      await mute.keyboard.press("Enter");                                  // focus is on "Go through the door"
      await mute.locator("#stage h2:has-text('Room 2')").waitFor();
      assert.deepEqual(mute.errors, [], "no errors without audio");
      await mute.close();
    }
  });

  await test("the notebook (pause menu) opens from the watch, stops the clock and keeps the keyboard inside", async () => {
    const page = await newPage(browser, base);
    await page.click("#begin");
    await page.locator("#stage h2:has-text('Room 1')").waitFor();
    assert.equal(await page.locator("#doors .door").count(), 5, "one key per room");
    assert.equal(await page.locator("#doors .door.current").count(), 1);
    await page.click("#watch");
    assert.equal(await page.isVisible("#pause"), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), "resume");
    const t0 = await page.textContent("#p-time");
    await page.waitForTimeout(1300);
    assert.equal(await page.evaluate(() => fmtTime(elapsed())), t0, "the clock stands still while the notebook is open");
    for (let i = 0; i < 6; i++) { await page.keyboard.press("Tab"); assert.equal(await page.evaluate(() => !!document.activeElement.closest("#pause")), true, "Tab stays in the notebook"); }
    await page.click("#restart");
    assert.match(await page.textContent("#restart"), /Press again/, "starting over asks first");
    await page.keyboard.press("Escape");
    assert.equal(await page.isHidden("#pause"), true);
    assert.match(await page.textContent("#stage h2"), /Room 1/, "still in the room");
    const name = await page.textContent("#draft");
    await page.click("#draft");                                              // the pencilled note unfolds
    assert.equal(await page.getAttribute("#draft", "aria-expanded"), "true");
    assert.equal(await page.isVisible("#draft-more"), true);
    assert.equal(await page.getAttribute("#draft", "aria-controls"), "draft-more");
    assert.equal(await page.textContent("#draft"), name, "the note keeps the same name when it unfolds");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("a wide desktop window and a short LMS frame: the page never scrolls, and the room scrolls inside the scene when it must", async () => {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 1100, height: 620 }]) {
      const page = await newPage(browser, base, { viewport });
      await playThrough(page, viewport.width === 1440 ? "wide" : null);
      const o = await page.evaluate(() => ({ x: document.documentElement.scrollWidth - innerWidth, y: document.documentElement.scrollHeight - innerHeight }));
      assert.ok(o.x <= 1 && o.y <= 1, `page scrolls by ${o.x} x ${o.y}px at ${viewport.width}x${viewport.height}`);
      assert.equal(await page.evaluate(() => { const v = document.querySelector("#view"); return v.scrollWidth <= v.clientWidth + 1 && getComputedStyle(v).overflowY === "auto"; }), true, "the room scrolls up and down only");
      assert.match(await page.textContent("#stage"), /DEWEY1916/);
      assert.deepEqual(page.errors, []);
      await page.close();
    }
  });

  await test("progress auto-saves after solving Room 1 and resumes cleanly across reloads", async () => {
    const page = await newPage(browser, base);
    assert.equal(await page.locator("#resume-bar").count(), 0, "no resume bar on a fresh visit");
    await page.fill("#pname", "Ada Lovelace");
    await page.click("#begin");
    await page.locator("#stage h2:has-text('Room 1')").waitFor();
    await page.fill("#answer", "wrong"); await page.click("#try");
    await page.fill("#answer", "learn"); await page.click("#try");
    await page.locator("#onward").waitFor();
    await page.reload();
    await page.locator("#resume-bar").waitFor();
    assert.match(await page.textContent("#resume-bar"), /Saved progress:\s*Room 2 of 5/);
    assert.equal(await page.inputValue("#pname"), "Ada Lovelace", "student name is preserved");
    await page.click("#resume-continue");
    await page.locator("#stage h2:has-text('Room 2')").waitFor();
    assert.equal(await page.locator("#doors .door.open").count(), 1, "Room 1 key shows solved");
    assert.equal(await page.locator("#doors .door.current").count(), 1, "Room 2 key is current");
    assert.equal(await page.evaluate(() => S.player), "Ada Lovelace");
    assert.equal(await page.evaluate(() => S.wrong), 1, "wrong try count is restored");
    await page.waitForFunction(() => /Resumed at Room 2 of 5/.test(document.querySelector("#live").textContent));
    // Start over clears saved progress, removes #resume-bar, and focuses #begin
    await page.reload();
    await page.locator("#resume-bar").waitFor();
    await page.click("#resume-fresh");
    assert.equal(await page.locator("#resume-bar").count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.id), "begin");
    await page.waitForFunction(() => /Saved progress cleared/.test(document.querySelector("#live").textContent));
    await page.reload();
    assert.equal(await page.locator("#resume-bar").count(), 0, "cleared progress stays gone");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("matching clue check-off toggles state without opening the examine view, and ? opens the notebook outside inputs", async () => {
    const page = await newPage(browser, base);
    await page.click("#begin");
    await page.locator("#stage h2:has-text('Room 1')").waitFor();
    const card = page.locator(".icard").first();
    const btn = card.locator(".clue-done");
    assert.equal(await btn.getAttribute("aria-pressed"), "false");
    assert.equal(await card.getAttribute("data-done"), null);
    await btn.click();
    assert.equal(await btn.getAttribute("aria-pressed"), "true");
    assert.equal(await card.getAttribute("data-done"), "true");
    assert.equal(await btn.textContent(), "Done");
    assert.equal(await page.isHidden("#examine"), true, "checking off a clue never opens examine view");
    await page.waitForFunction(() => /Clue 1 marked done/.test(document.querySelector("#live").textContent));
    await btn.click();
    assert.equal(await btn.getAttribute("aria-pressed"), "false");
    assert.equal(await card.getAttribute("data-done"), null);
    assert.equal(await btn.textContent(), "Mark done");
    assert.equal(await page.isHidden("#examine"), true);
    await page.waitForFunction(() => /Clue 1 unmarked/.test(document.querySelector("#live").textContent));
    // ? shortcut: ignored while typing in an input, opens Notebook otherwise
    await page.focus("#answer");
    await page.keyboard.press("?");
    assert.equal(await page.isHidden("#pause"), true, "? inside a text field does not open the notebook");
    await page.focus("#describe");
    await page.keyboard.press("?");
    assert.equal(await page.isVisible("#pause"), true, "? outside an input opens the notebook");
    assert.match(await page.textContent("#pause"), /Press \? for notebook/);
    await page.keyboard.press("Escape");
    assert.equal(await page.isHidden("#pause"), true);
    // Partial progress feedback marks right vs try again with text + icon and clears when edited
    await page.evaluate(() => go(4));
    await page.locator("#stage h2:has-text('Room 4')").waitFor();
    for (let i = 0; i < 8; i++) await page.click(`.seg button[data-i="${i}"][data-v="0"]`);
    await page.click("#try");
    assert.match(await page.textContent("#msg"), /4 of 8 are in the correct category — look again at the slips marked to try again/);
    assert.equal(await page.locator(".ev[data-check='ok'] .chk-tag[data-state='ok']").count(), 4);
    assert.equal(await page.locator(".ev[data-check='no'] .chk-tag[data-state='no']").count(), 4);
    await page.click(`.seg button[data-i="1"][data-v="1"]`);
    assert.equal(await page.locator(".ev[data-i='1'] .chk-tag").count(), 0, "editing a slip clears its stale check tag");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("notebook scratchpad persists across rooms and reloads, and clears on Start over", async () => {
    const page = await newPage(browser, base);
    await page.click("#begin");
    await page.locator("#stage h2:has-text('Room 1')").waitFor();
    await page.click("#watch");
    assert.equal(await page.evaluate(() => document.querySelector("#scratch-box").open), false, "scratchpad starts closed");
    await page.click("#scratch-box summary");
    assert.equal(await page.evaluate(() => document.querySelector("#scratch-box").open), true);
    await page.fill("#scratchpad", "Essentialism = L; check Dewey later");
    await page.keyboard.press("Escape");
    await page.fill("#answer", "learn"); await page.click("#try");
    await door(page, "Room 2");
    await page.click("#watch");
    assert.equal(await page.inputValue("#scratchpad"), "Essentialism = L; check Dewey later", "notes stay across rooms");
    await page.keyboard.press("Escape");
    await page.reload();
    await page.locator("#resume-bar").waitFor();
    await page.click("#resume-continue");
    await page.locator("#stage h2:has-text('Room 2')").waitFor();
    await page.click("#watch");
    assert.equal(await page.inputValue("#scratchpad"), "Essentialism = L; check Dewey later", "notes survive reload and resume");
    // Restart clears notes and saved progress
    await page.click("#restart");
    await page.click("#restart");
    await page.locator("#begin").waitFor();
    assert.equal(await page.locator("#resume-bar").count(), 0);
    await page.click("#watch");
    assert.equal(await page.inputValue("#scratchpad"), "", "notes are cleared after Start over");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("certificate study sheet, print button, cipher keyboard jumps, and default hidden clock", async () => {
    const page = await newPage(browser, base);
    // Cipher wheel PageUp / PageDown / End / Home shortcuts
    await page.evaluate(() => {
      ROOMS[0] = { type: "cipher", title: "Telegraph", story: "Decode.", shift: 5, messages: [{ text: "Children learn by doing.", answers: "Dewey" }] };
      go(1);
    });
    await page.locator("#wheel").waitFor();
    await page.focus("#wheel");
    await page.keyboard.press("PageUp");
    assert.equal(await page.textContent("#turned"), "5");
    assert.equal(await page.getAttribute("#wheel", "aria-valuenow"), "5");
    await page.keyboard.press("End");
    assert.equal(await page.textContent("#turned"), "25");
    await page.keyboard.press("PageDown");
    assert.equal(await page.textContent("#turned"), "20");
    await page.keyboard.press("Home");
    assert.equal(await page.textContent("#turned"), "0");
    await page.close();

    // Certificate study sheet, #print-cert, #copy-pw, and #journey-line
    const cert = await newPage(browser, base, { init: () => {
      window.__copied = null;
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: t => { window.__copied = t; return Promise.resolve(); } } });
    } });
    await playThrough(cert);
    assert.equal(await cert.textContent("#exit-password"), "DEWEY1916");
    assert.equal(await cert.isVisible("#copy-pw"), true, "Copy exit password button is shown");
    await cert.click("#copy-pw");
    assert.equal(await cert.evaluate(() => window.__copied), "DEWEY1916", "copies plain exit password");
    assert.equal(await cert.textContent("#copy-pw-st"), "Copied.");
    await cert.waitForFunction(() => /Exit password copied\./.test(document.querySelector("#live").textContent));
    // Your journey summary shows solved rooms, hints, and elapsed time when clock is visible, and omits time when clock is hidden
    const jOn = await cert.textContent("#journey-line");
    assert.match(jOn, /Your journey:\s*All 5 rooms unlocked · no hints used · \d{2}:\d{2}/);
    await cert.click("#watch");
    await cert.click("#clock-toggle");
    await cert.keyboard.press("Escape");
    const jOff = await cert.textContent("#journey-line");
    assert.equal(jOff.trim(), "Your journey: All 5 rooms unlocked · no hints used", "elapsed time is omitted when clock is hidden");
    assert.equal(await cert.isVisible("#print-cert"), true, "Print certificate & study sheet button is shown");
    assert.match(await cert.textContent("#print-cert"), /Print certificate & study sheet/);
    assert.equal(await cert.evaluate(() => document.querySelector("#study-review").open), false, "study sheet starts closed");
    await cert.click("#study-review summary");
    const studyText = await cert.textContent("#study-review");
    for (const kw of ["Room 1: The Library", "Essentialism", "Room 2: The Portrait Gallery", "John Dewey", "Room 3: The History Hall", "Plato", "Room 4: The Observation Room", "Traditional", "Room 5: The Mirror", "Progressivism", "Why it matters."]) {
      assert.ok(studyText.includes(kw), `study sheet should include "${kw}"`);
    }
    assert.deepEqual(cert.errors, []);
    await cert.close();

    // Teacher-configured default clockHidden hides clock unless student overrides
    const hiddenClock = await newPage(browser, base);
    await hiddenClock.evaluate(() => { CFG.defaults = { clockHidden: true }; renderPref(PREF.clock); });
    assert.equal(await hiddenClock.getAttribute("html", "data-clock"), "off", "clock defaults to hidden when teacher sets clockHidden");
    assert.equal(await hiddenClock.isHidden("#timer"), true);
    await hiddenClock.click("#watch");
    assert.equal(await hiddenClock.getAttribute("#clock-toggle", "aria-checked"), "true");
    await hiddenClock.click("#clock-toggle");
    assert.equal(await hiddenClock.getAttribute("html", "data-clock"), "on", "student can turn clock back on");
    assert.equal(await hiddenClock.isVisible("#timer"), true);
    assert.deepEqual(hiddenClock.errors, []);
    await hiddenClock.close();
  });

  await test("quiz: all 6 question kinds, shuffleChoices, tolerance numbers, inline blanks, and ordering custom axis labels", async () => {
    const page = await newPage(browser, base);
    await page.evaluate(() => {
      S.player = "Quiz Explorer";
      startTimer();
      ROOMS[0] = {
        type: "quiz",
        title: "The Six-Fold Strongbox",
        story: "Six distinct archival slips guard this strongbox.",
        lockLabel: "Six-Fold Lock",
        shuffleChoices: true,
        debrief: "Every classroom question format locks together cleanly.",
        questions: [
          { kind: "short", prompt: "Who wrote *Democracy and Education*?", answers: "Dewey|John Dewey" },
          { kind: "choice", prompt: "Which philosophy emphasizes a common core?", choices: ["Essentialism", "Existentialism", "Progressivism", "Reconstructionism"], correct: 0 },
          { kind: "truefalse", prompt: "John Dewey promoted learning by doing.", tfCorrect: true },
          { kind: "multi", prompt: "Select the progressive classroom practices.", choices: ["Project-based learning", "Silent rote drills", "Student-led inquiry", "Punitive copying"], correctSet: [0, 2] },
          { kind: "number", prompt: "What is the target measurement?", numAnswer: 42, tolerance: 1, unit: "cm <safe>" },
          { kind: "blank", prompt: "John [[Dewey|J. Dewey]] published *Democracy and Education* in [[1916]]." }
        ]
      };
      ROOMS[1] = {
        type: "ordering",
        title: "Lesson Sequence",
        story: "Arrange the teaching steps from start to finish.",
        startLabel: "First step",
        endLabel: "Last step",
        items: [
          { text: "Plan the lesson", label: "Step 1" },
          { text: "Teach the class", label: "Step 2" },
          { text: "Reflect on learning", label: "Step 3" }
        ]
      };
      go(1);
    });
    await page.locator("#qf").waitFor();

    // All 6 question kinds rendered with proper semantics & escaping
    assert.equal(await page.locator("#qf .slip").count(), 6);
    assert.equal(await page.locator(".tf-group[role=radiogroup]").count(), 1);
    assert.equal(await page.locator(".tf-group input[type=radio][name=q2]").count(), 2);
    assert.equal(await page.locator("input[type=checkbox][name=q3]").count(), 4);
    assert.match(await page.textContent(".slip[data-kind=multi] .multi-note"), /Select all that apply\./);
    assert.equal(await page.textContent(".num-unit"), "cm <safe>", "unit text is rendered safely as text");
    assert.equal(await page.locator(".num-unit safe").count(), 0, "unit HTML is escaped");
    assert.equal(await page.locator(".cloze-in[name=q5_b0]").count(), 1);
    assert.equal(await page.locator(".cloze-in[name=q5_b1]").count(), 1);

    // shuffleChoices deterministically reorders DOM presentation while preserving true original value indices
    const q1DomVals = await page.$$eval("input[name=q1]", els => els.map(e => +e.value));
    assert.deepEqual([...q1DomVals].sort((a, b) => a - b), [0, 1, 2, 3]);
    assert.notDeepEqual(q1DomVals, [0, 1, 2, 3], "shuffleChoices reorders presentation order");
    assert.equal(await page.locator("label:has(input[name=q1][value='0']) .lt").textContent(), "Essentialism");
    assert.equal(await page.locator("label:has(input[name=q3][value='0']) .lt").textContent(), "Project-based learning");
    assert.equal(await page.locator("label:has(input[name=q3][value='2']) .lt").textContent(), "Student-led inquiry");

    // Incomplete submission is blocked without counting wrong tries
    await page.fill("input[name=q0]", "Dewey");
    await page.check("input[name=q1][value='1']");
    await page.check("input[name=q2][value='true']");
    await page.check("input[name=q3][value='0']");
    await page.fill("input[name=q4]", "forty-two");
    await page.fill("input[name=q5_b0]", "J. Dewey");
    // Leave q5_b1 blank
    await page.click("#try");
    assert.match(await page.textContent("#msg"), /Answer every question first/);
    assert.equal(await page.evaluate(() => S.wrong), 0, "incomplete try does not count as wrong");

    // Non-numeric input in number question gives helpful message without counting wrong tries
    await page.fill("input[name=q5_b1]", "1900");
    await page.click("#try");
    assert.match(await page.textContent("#msg"), /Enter a number for Question 5/);
    assert.equal(await page.evaluate(() => S.wrong), 0, "non-numeric nudge does not count as wrong");

    // Wrong attempt shows accurate partial count & .chk-tag badges, and editing clears stale tags
    await page.fill("input[name=q4]", "50");
    await page.click("#try");
    assert.equal(await page.evaluate(() => S.wrong), 1);
    assert.match(await page.textContent("#msg"), /2 of 6 answers are correct/);
    assert.equal(await page.locator(".slip[data-check='ok'] .chk-tag[data-state='ok']").count(), 2);
    assert.equal(await page.locator(".slip[data-check='no'] .chk-tag[data-state='no']").count(), 4);
    await page.check("input[name=q3][value='2']");
    assert.equal(await page.locator(".slip[data-kind=multi] .chk-tag").count(), 0, "toggling a checkbox clears its stale check tag");
    await page.fill("input[name=q5_b1]", "1916");
    assert.equal(await page.locator(".slip[data-kind=blank] .chk-tag").count(), 0, "editing a blank clears its stale check tag");

    // Correct answers across all 6 kinds (including tolerance 41.5 and alternate cloze "J. Dewey"); Enter inside .num-in submits cleanly
    await page.check("input[name=q1][value='0']");
    await page.fill("input[name=q4]", "41.5");
    await page.focus("input[name=q4]");
    await page.keyboard.press("Enter");
    await page.locator("#onward").waitFor();
    assert.equal(await page.locator(".lock.unlocked").count(), 1);
    assert.equal(await page.textContent("#counter span"), "6");
    const debrief = await page.textContent("#debrief");
    assert.match(debrief, /What you just unlocked/);
    assert.match(debrief, /Why it matters\./);
    assert.equal(await page.evaluate(() => document.activeElement.id), "onward");

    // Ordering custom axis labels shown when set, omitted when unset
    await door(page, "Room 2");
    assert.equal(await page.textContent(".ord-top .ord-end"), "First step");
    assert.equal(await page.textContent(".ord-bot .ord-end"), "Last step");
    await page.evaluate(() => go(3));
    await page.locator("#stage h2:has-text('Room 3')").waitFor();
    assert.equal(await page.locator(".ord-ends").count(), 0, "default ordering room has no extra endpoint headers");
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await test("Cycle 2 rooms: pairs switchboard, passage manuscript with word bank, specimens look, and 5-category sorting", async () => {
    const page = await newPage(browser, base);
    await page.evaluate(() => {
      S.player = "Archive Explorer";
      startTimer();
      ROOMS = [
        {
          type: "pairs",
          title: "The Switchboard",
          story: "Connect each educational thinker with their signature work.",
          leftHeading: "Thinkers",
          rightHeading: "Key works",
          lockLabel: "Switchboard lock",
          debrief: "Connecting thinkers to their foundational texts anchors course ideas.",
          pairs: [
            { left: "John Dewey", right: "Democracy and Education" },
            { left: "Maria Montessori", right: "Casa dei Bambini" },
            { left: "Paulo Freire", right: "Pedagogy of the Oppressed" }
          ]
        },
        {
          type: "passage",
          title: "The Scriptorium",
          story: "Restore the missing terms in this archival manuscript.",
          lockLabel: "Scriptorium lock",
          wordBank: true,
          decoys: ["Behaviorism", "Scholasticism"],
          debrief: "Active reconstruction of key passages deepens recall.",
          passage: "John [[Dewey]] argued that schools are miniature [[democracies|communities]].\n\nMeanwhile, [[Montessori]] designed prepared environments for young learners."
        },
        {
          type: "matching",
          title: "The Specimen Hall",
          look: "specimens",
          story: "Inspect each museum specimen case and match the clues in order.",
          lockLabel: "Specimen lock",
          codeWord: "CAT",
          cards: [
            { term: "Essentialism", detail: "Core knowledge", icon: "🏛️", clue: "Emphasizes a common core of essential skills." },
            { term: "Progressivism", detail: "Learning by doing", icon: "🧭", clue: "Centers on inquiry and active experience." },
            { term: "Perennialism", detail: "Enduring ideas", icon: "📜", clue: "Focuses on timeless Great Books." },
            { term: "Decoy Specimen", detail: "Unrelated exhibit", icon: "🪨", clue: "", decoy: true }
          ]
        },
        {
          type: "sorting",
          title: "Five-Drawer Archive",
          story: "Stamp each classroom note into one of the five philosophies.",
          lockLabel: "Archive lock",
          categories: ["Essentialism", "Progressivism", "Perennialism", "Existentialism", "Reconstructionism"],
          items: [
            { text: "Master foundational reading and arithmetic.", category: 0 },
            { text: "Run a student-led community garden project.", category: 1 },
            { text: "Lead a Socratic seminar on Plato's Republic.", category: 2 },
            { text: "Invite learners to choose their own artistic inquiry.", category: 3 },
            { text: "Examine local civic policy and propose reforms.", category: 4 }
          ]
        }
      ];
      go(1);
    });

    // --- 1) Pairs room ---
    await page.locator(".switchboard").waitFor();
    assert.equal(await page.getAttribute("html", "data-type"), "pairs");
    assert.equal(await page.locator(".pair-chip").count(), 3);
    assert.equal(await page.locator(".pair-row").count(), 3);
    // Incomplete submission blocked without counting a wrong try
    await page.click("#try");
    assert.match(await page.textContent("#msg"), /Match every item before trying the lock/);
    assert.equal(await page.evaluate(() => S.wrong), 0);
    // Pair row 0 correctly via direct .pair-opt; test Escape disarming an armed .pair-chip without opening #pause
    await page.click(".pair-opt[data-i='0'][data-v='0']");
    await page.click(".pair-chip[data-p='2']");
    assert.equal(await page.getAttribute(".pair-chip[data-p='2']", "aria-pressed"), "true");
    await page.keyboard.press("Escape");
    assert.equal(await page.getAttribute(".pair-chip[data-p='2']", "aria-pressed"), "false", "Escape disarms armed partner chip");
    assert.equal(await page.isHidden("#pause"), true, "Escape while disarming does not open the notebook");
    await page.waitForFunction(() => /Cleared selected partner\./.test(document.querySelector("#live").textContent));
    // Re-arm partner chip and pair row 1 & 2 swapped (testing both .pair-opt AND .pair-chip + row click)
    await page.click(".pair-chip[data-p='2']");
    assert.equal(await page.getAttribute(".pair-chip[data-p='2']", "aria-pressed"), "true");
    await page.locator(".pair-row[data-i='1'] .pair-left").click();
    await page.click(".pair-opt[data-i='2'][data-v='1']");
    // Describe this room reflects current pairings
    await page.click("#describe");
    const pairDesc = (await page.textContent("#examine")).replace(/\s+/g, " ");
    assert.match(pairDesc, /John Dewey \(matched with Democracy and Education\)/);
    assert.match(pairDesc, /Maria Montessori \(matched with Pedagogy of the Oppressed\)/);
    await page.keyboard.press("Escape");
    // Wrong attempt shows partial count + .chk-tag badges
    await page.click("#try");
    assert.equal(await page.evaluate(() => S.wrong), 1);
    assert.match(await page.textContent("#msg"), /1 of 3 pairs right/);
    assert.equal(await page.locator(".pair-row[data-check='ok'] .chk-tag[data-state='ok']").count(), 1);
    assert.equal(await page.locator(".pair-row[data-check='no'] .chk-tag[data-state='no']").count(), 2);
    // Clear removes match and clears stale .chk-tag
    await page.click(".pair-clear[data-i='1']");
    assert.equal(await page.locator(".pair-row[data-i='1'] .chk-tag").count(), 0);
    assert.match(await page.textContent(".pair-row[data-i='1'] .pair-picked"), /Not matched yet/);
    // Fix pairs and unlock
    await page.click(".pair-opt[data-i='1'][data-v='1']");
    await page.click(".pair-opt[data-i='2'][data-v='2']");
    await page.click("#try");
    await page.locator("#onward").waitFor();
    assert.equal(await page.locator(".lock.unlocked").count(), 1);
    assert.equal(await page.textContent("#counter span"), "3");
    assert.match(await page.textContent("#debrief"), /Democracy and Education/);
    assert.match(await page.textContent("#debrief"), /Why it matters\./);

    // --- 2) Passage room with word bank + decoys ---
    await door(page, "Room 2");
    await page.locator(".manuscript").waitFor();
    assert.equal(await page.getAttribute("html", "data-type"), "passage");
    assert.equal(await page.locator(".word-bank .wb-chip").count(), 5, "3 answers + 2 decoys in word bank");
    assert.equal(await page.locator(".manuscript .cloze-in").count(), 3);
    // Incomplete submission blocked without counting wrong try
    const wrongBeforePassage = await page.evaluate(() => S.wrong);
    await page.click("#try");
    assert.match(await page.textContent("#msg"), /Fill every blank before trying the lock/);
    assert.equal(await page.evaluate(() => S.wrong), wrongBeforePassage);
    // Click word-bank chips to fill blanks (1 right, 2 wrong/decoy)
    await page.click('.wb-chip[data-word="Dewey"]');
    assert.equal(await page.inputValue("#p0"), "Dewey");
    assert.equal(await page.getAttribute('.wb-chip[data-word="Dewey"]', "data-used"), "true");
    await page.click('.wb-chip[data-word="Behaviorism"]');
    await page.click('.wb-chip[data-word="Scholasticism"]');
    await page.click("#try");
    assert.equal(await page.evaluate(() => S.wrong), wrongBeforePassage + 1);
    assert.match(await page.textContent("#msg"), /1 of 3 blanks right/);
    assert.equal(await page.locator(".cloze-in[data-check='ok']").count(), 1);
    assert.equal(await page.locator(".cloze-in[data-check='no']").count(), 2);
    assert.equal(await page.locator(".pb-tag[data-state='ok']").count(), 1);
    assert.equal(await page.locator(".pb-tag[data-state='no']").count(), 2);
    // Editing blank 2 clears its stale check state; focusing blank 3 and clicking chip fills blank 3; Enter submits cleanly
    await page.fill("#p1", "communities");
    assert.equal(await page.getAttribute("#p1", "data-check"), null);
    await page.focus("#p2");
    await page.click('.wb-chip[data-word="Montessori"]');
    assert.equal(await page.inputValue("#p2"), "Montessori");
    await page.focus("#p2");
    await page.keyboard.press("Enter");
    await page.locator("#onward").waitFor();
    assert.equal(await page.locator(".lock.unlocked").count(), 1);
    assert.equal(await page.textContent("#counter span"), "3");
    assert.match(await page.textContent("#debrief"), /What you just unlocked/);
    assert.match(await page.textContent("#debrief"), /Why it matters\./);

    // --- 3) Matching room with specimens look ---
    await door(page, "Room 3");
    await page.locator(".specimens").waitFor();
    assert.equal(await page.getAttribute("html", "data-look"), "specimens");
    assert.equal(await page.locator(".specimens .specimen > button").count(), 4);
    const specText = (await page.locator(".specimens .specimen > button").allTextContents()).join(" ");
    assert.match(specText, /Essentialism/);
    assert.match(specText, /Code\s+C/);
    // Examine specimen & mark decoy, plus right-click decoy toggle on another specimen
    await page.locator(".specimens .specimen > button").first().click();
    await page.locator("#examine .sheet").waitFor();
    await page.click("#ex-decoy");
    assert.equal(await page.getAttribute("#ex-decoy", "aria-pressed"), "true");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".specimen > button.decoy").count(), 1);
    await page.locator(".specimens .specimen > button").nth(3).click({ button: "right" });
    assert.equal(await page.locator(".specimen > button.decoy").count(), 2, "right-click toggles decoy on specimen");
    await page.fill("#answer", "CAT");
    await page.click("#try");
    await page.locator("#onward").waitFor();
    assert.equal(await page.locator(".lock.unlocked").count(), 1);

    // --- 4) 5-category sorting room ---
    await door(page, "Room 4");
    await page.locator(".stamps").waitFor();
    assert.equal(await page.locator(".stamp").count(), 5, "all 5 category rubber stamps render");
    assert.equal(await page.locator(".ev").first().locator(".seg button").count(), 5, "each slip has 5 category boxes");
    const stampInks = await page.$$eval(".stamp", els => els.map(e => e.style.getPropertyValue("--sc")));
    assert.equal(new Set(stampInks).size, 5, "all 5 stamps get distinct archival inks");
    for (let i = 0; i < 5; i++) await page.click(`.seg button[data-i="${i}"][data-v="${i}"]`);
    await page.click("#try");
    await page.locator("#onward").waitFor();
    assert.equal(await page.locator(".lock.unlocked").count(), 1);
    assert.equal(await page.textContent("#counter span"), "5");

    // --- 5) Victory certificate study sheet renders pairs & passage recaps cleanly ---
    await door(page, "You Escaped");
    await page.click("#study-review summary");
    const studySheet = await page.textContent("#study-review");
    for (const kw of ["Room 1: The Switchboard", "John Dewey — Democracy and Education", "Room 2: The Scriptorium", "miniature democracies", "Room 3: The Specimen Hall", "Room 4: Five-Drawer Archive"]) {
      assert.ok(studySheet.includes(kw), `study sheet should include "${kw}"`);
    }

    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await browser.close();
  server.close();
  console.log(`\n${passed} passed, ${failed} failed. Screenshots: tests/screenshots/`);
  process.exit(failed ? 1 : 0);
})();
