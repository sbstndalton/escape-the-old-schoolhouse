/* The answer sheet and the teacher card: plain, printable pages (strings), shown in a folder in an iframe and printed from there. */
import { S, ER, contrastOn, readableOn, sampleUnchecked, unbacked } from "./store.js";
import { a11yCheck, a11yGroups, A11Y_BY_HAND } from "./check.js";
import { QUIZ_Q, ROOM_KIND, deliveryWords } from "./words.js";
export function answerSheetHtml(){
  const E = ER.esc, F = ER.fmt;
  const chk = it => `<span class="ck${it.verified ? " on" : ""}" role="img" aria-label="${it.verified ? "Checked" : "Not yet checked"}"></span>`;
  const src = it => it.source ? `<div class="src">Source: ${E(it.source)}</div>` : `<div class="src none">Source: <span aria-hidden="true">________________________</span><span class="sr">not written yet</span></div>`;
  const rooms = S.cfg.rooms.map((r, i) => {
    let body = "";
    if (r.type === "matching") { const m = ER.matching(r);
      body = `<p><strong>Lock combination:</strong> <code>${E(m.answer)}</code> · Cards shown as: ${({ books: "books on a shelf", portraits: "framed portraits", specimens: "museum specimen plaques" })[ER.look(r)] || "plain cards"}</p><ol>${r.cards.map(c => `<li>${chk(c)} <strong>${F(c.term)}</strong>${c.detail ? ` (${F(c.detail)})` : ""}, code <code>${E(m.code[r.cards.indexOf(c)])}</code><br>${c.clue ? "Clue: " + F(c.clue) : "<em>Decoy card (no clue)</em>"}${src(c)}</li>`).join("")}</ol>`; }
    if (r.type === "quiz") body = `<ol>${r.questions.map(q => {
      const kind = q.kind || "short";
      if (kind === "choice") {
        const opts = (q.choices || []).map((c, j) => [c, j]).filter(([c]) => String(c).trim())
          .map(([c, j]) => j === q.correct ? `<u><strong>${F(c)}</strong></u> (correct)` : F(c)).join(" · ");
        return `<li>${chk(q)} ${F(q.prompt)}<br><strong>Answer:</strong> ${opts}${src(q)}</li>`;
      }
      if (kind === "truefalse") {
        return `<li>${chk(q)} ${F(q.prompt)}<br><strong>Answer:</strong> <u><strong>${q.tfCorrect === false ? "False" : "True"}</strong></u>${src(q)}</li>`;
      }
      if (kind === "multi") {
        const set = new Set((q.correctSet || []).map(Number));
        const opts = (q.choices || []).map((c, j) => [c, j]).filter(([c]) => String(c).trim())
          .map(([c, j]) => set.has(j) ? `<u><strong>${F(c)}</strong></u> (correct)` : F(c)).join(" · ");
        return `<li>${chk(q)} ${F(q.prompt)} <em>(select all that apply)</em><br><strong>Answers:</strong> ${opts}${src(q)}</li>`;
      }
      if (kind === "number") {
        const nVal = String(q.numAnswer ?? "").trim(), tol = Number(q.tolerance), unit = String(q.unit ?? "").trim();
        const out = nVal + (Number.isFinite(tol) && tol > 0 ? ` ± ${tol}` : "") + (unit ? ` ${unit}` : "");
        return `<li>${chk(q)} ${F(q.prompt)}<br><strong>Answer:</strong> <u><strong>${E(out || "?")}</strong></u>${src(q)}</li>`;
      }
      if (kind === "blank") {
        const inline = String(q.prompt ?? "").split(/(\[\[[^\[\]]+?\]\])/g).map(seg => {
          const m = seg.match(/^\[\[([^\[\]]+?)\]\]$/);
          if (!m) return F(seg);
          const alts = m[1].split("|").map(s => s.trim()).filter(Boolean);
          if (!alts.length) return F(seg);
          return `<u><strong>${E(alts[0])}</strong></u>${alts.length > 1 ? ` <em>(${E(alts.slice(1).join(" / "))})</em>` : ""}`;
        }).join("");
        return `<li>${chk(q)} ${inline}${src(q)}</li>`;
      }
      return `<li>${chk(q)} ${F(q.prompt)}<br><strong>Answer:</strong> ${E(q.answers)}${src(q)}</li>`;
    }).join("")}</ol>`;
    if (r.type === "cipher") body = `<p><strong>Cipher wheel:</strong> students turn it ${ER.cipherShift(r)} places to read the messages.</p><ol>${(r.messages || []).map(m => `<li>${chk(m)} ${F(m.text)}<br>In code: <code>${E(ER.caesar(m.text, ER.cipherShift(r)))}</code><br><strong>Answer:</strong> ${E(m.answers)}${src(m)}</li>`).join("")}</ol>`;
    if (r.type === "ordering") {
      const sl = String(r.startLabel || "").trim(), el = String(r.endLabel || "").trim();
      const head = sl || el ? `Correct order (${E(sl || "first")} → ${E(el || "last")}):` : "Correct order:";
      body = `<p>${head}</p><ol>${r.items.map(it => `<li>${chk(it)} ${F(it.text)}${it.label ? ` <strong>(${F(it.label)})</strong>` : ""}${src(it)}</li>`).join("")}</ol>`;
    }
    if (r.type === "sorting") body = `<ol>${r.items.map(it => `<li>${chk(it)} ${F(it.text)} → <strong>${E(r.categories[it.category] || "?")}</strong>${src(it)}</li>`).join("")}</ol>`;
    if (r.type === "pairs") {
      const lh = E(r.leftHeading || "Left"), rh = E(r.rightHeading || "Right");
      body = `<p><strong>Columns:</strong> ${lh} → ${rh}</p><ol>${(r.pairs || []).map(p => `<li>${chk(p)} <strong>${F(p.left)}</strong> → <u><strong>${F(p.right)}</strong></u>${src(p)}</li>`).join("")}</ol>`;
    }
    if (r.type === "passage") {
      const inline = String(r.passage ?? "").split(/(\[\[[^\[\]]+?\]\])/g).map(seg => {
        const m = seg.match(/^\[\[([^\[\]]+?)\]\]$/);
        if (!m) return F(seg);
        const alts = m[1].split("|").map(s => s.trim()).filter(Boolean);
        if (!alts.length) return F(seg);
        return `<u><strong>${E(alts[0])}</strong></u>${alts.length > 1 ? ` <em>(${E(alts.slice(1).join(" / "))})</em>` : ""}`;
      }).join("").replace(/\n\s*\n/g, "</p><p>").replace(/\n/g, "<br>");
      const decs = (r.decoys || []).map(d => String(d || "").trim()).filter(Boolean);
      const bankNote = r.wordBank
        ? `<p><strong>Word Bank:</strong> on${decs.length ? ` · Extra distractors: ${decs.map(E).join(", ")}` : ""}</p>`
        : `<p><strong>Word Bank:</strong> off (students type each blank)</p>`;
      body = `<div>${chk(r)} <strong>Manuscript</strong></div><p>${inline}</p>${bankNote}${src(r)}`;
    }
    if (r.type === "reflection") body = `<p>Results:</p><ol>${r.profiles.map(p => `<li>${chk(p)} <strong>${E(p.name)}</strong>: ${F(p.desc)}${p.who ? `<br>Thinkers: ${F(p.who)}` : ""}${p.next ? `<br>Next step: ${F(p.next)}` : ""}${src(p)}</li>`).join("")}</ol>
      <p>Questions:</p><ol>${r.questions.map(q => `<li>${chk(q)} ${F(q.prompt)}<ul>${(q.options||[]).map(o => `<li>${F(o.text)} → ${E((r.profiles.find(p => p.key === o.profile) || {}).name || "?")}</li>`).join("")}</ul>${src(q)}</li>`).join("")}</ol>`;
    const hints = (r.hints || []).filter(x => String(x).trim()).length ? `<p class="hints"><strong>Hints${r.hintsEnabled ? "" : " (switched off)"}:</strong></p><ol class="hints">${r.hints.filter(x => String(x).trim()).map(x => `<li>${F(x)}</li>`).join("")}</ol>` : "";
    return `<section><h2><span>Room ${i+1}</span> ${E(r.title || "Untitled")}</h2>${r.story ? `<p class="story">${F(r.story)}</p>` : ""}${r.reference ? `<p>Reference shown to students: ${F(r.reference)}</p>` : ""}${body}${hints}</section>`;
  }).join("");
  const st = ER.reviewStatus(S.cfg);
  const notes = a11yCheck(S.cfg), groups = a11yGroups(notes);
  const check = `<section id="a11y"><h2><span>Before you publish</span> Accessibility check</h2>` + (notes.length
    ? `<p>${notes.length} ${notes.length === 1 ? "note" : "notes"} on what is written. These are advice, not errors.</p>` + [...groups].map(([title, items]) => `<h3>${E(title)}</h3><ul class="notes">${items.map(n => `<li><strong>${E(n.where.replace(/^Room \d+ · /, ""))}</strong>${n.quote ? ` <em>“${E(n.quote)}”</em>` : ""}<br>${E(n.text)}</li>`).join("")}</ul>`).join("")
    : `<p>Nothing flagged in what is written.</p>`) + `<h3>By hand</h3><ul class="notes">${A11Y_BY_HAND.map(x => `<li>${E(x)}</li>`).join("")}</ul></section>`;
  const fonts = document.getElementById("fonts")?.textContent || "";
  const hc = contrastOn(), big = readableOn();
  const READ = `"Atkinson Hyperlegible",Verdana,"Segoe UI","Helvetica Neue","DejaVu Sans",Arial,sans-serif`;
  const HEAD = big ? READ : `"Fraunces Soft",Georgia,serif`, CAPS = READ;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Answer sheet: ${E(S.cfg.meta.title)}</title><style>${fonts}</style><style>
    html{color-scheme:light}
    body{font-family:${READ};max-width:44rem;margin:2rem auto 3rem;padding:0 1.5rem;color:${hc ? "#000" : "#1b140d"};background:${hc ? "#fff" : "#f4ecd8"};line-height:${big ? 1.7 : 1.6};font-size:${big ? "1.15rem" : "1.02rem"}${big ? ";letter-spacing:.02em;word-spacing:.06em" : ""}}
    h1{font-family:${HEAD};font-weight:400;font-size:2rem;line-height:1.2;margin:0 0 .5rem;padding-bottom:.6rem;border-bottom:3px double currentColor}
    h2{font-family:${HEAD};font-weight:400;font-size:1.45rem;line-height:1.25;margin:2.4rem 0 .5rem;padding-bottom:.25rem;border-bottom:1px solid currentColor;break-after:avoid}
    h2 span{font-family:${CAPS};font-size:.95rem;letter-spacing:.14em;display:block}
    h3{font-family:${CAPS};font-weight:400;font-size:1.05rem;letter-spacing:.1em;margin:1.4rem 0 .2rem;break-after:avoid}
    ol{padding-left:1.7rem} li{margin:.7rem 0;break-inside:avoid} ul li{margin:.3rem 0} ul.notes{padding-left:1.2rem} ul.notes li{margin:.6rem 0}
    .ck{display:inline-block;width:.95em;height:.95em;border:2px solid currentColor;vertical-align:-.12em;margin-right:.25em;position:relative}
    .ck.on::after{content:"";position:absolute;left:.2em;top:-.2em;width:.36em;height:.8em;border:solid ${hc ? "#000" : "#7d1717"};border-width:0 3px 3px 0;transform:rotate(40deg)}
    .src{font-size:.92rem;color:${hc ? "#000" : "#3d3124"};margin-top:.15rem}
    .story{font-style:italic;color:${hc ? "#000" : "#3d3124"}} .hints{font-size:.95rem;color:${hc ? "#000" : "#3d3124"}}
    .sr{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
    code{font-family:"Special Elite",ui-monospace,Menlo,Consolas,"Courier New",monospace;font-size:1.05em;letter-spacing:.08em;text-decoration:underline;text-underline-offset:.2em}
    strong{font-weight:${big || hc ? 700 : 400};text-decoration:underline;text-underline-offset:.18em} u{text-decoration-style:double}
    :focus-visible{outline:3px solid currentColor;outline-offset:2px}
    @media print{body{margin:0;max-width:none;padding:0;font-size:10.5pt;background:none}}</style></head><body><main>
    <h1>Answer sheet: ${E(S.cfg.meta.title)}</h1>
    <p>${S.cfg.meta.course ? E(S.cfg.meta.course) + " · " : ""}${st.verified} of ${st.total} items checked · an empty box means not yet checked · ${notes.length} accessibility ${notes.length === 1 ? "note" : "notes"} (at the end)<br>
    Exit password: <code>${E(S.cfg.finish?.exitPassword || "(none)")}</code> · Grading: ${S.cfg.scoring?.mode === "deductions" ? "accuracy" : "completion"}</p>
    <p><em>Check every item against your textbook or sources.${sampleUnchecked(S.cfg) ? " The sample content was written with AI help and can contain mistakes." : ""} Mark items as checked in the editor.</em></p>
    ${rooms}${check}</main></body></html>`;
}
/* The teacher card: one printed page about one escape room (its name, rooms, exit password, last backup, and how to
   change it later), so the password can still be found a month on. Offered on the guided steps' Done page. */
export function teacherCardHtml(){
  const E = ER.esc, day = t => new Date(t).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const pw = String(S.cfg.finish?.exitPassword || "").trim(), st = ER.reviewStatus(S.cfg), d = S.meta.delivery || {}, L = S.meta.link;
  const hc = contrastOn(), big = readableOn();
  const READ = big ? `"Atkinson Hyperlegible",Verdana,"Segoe UI","Helvetica Neue","DejaVu Sans",Arial,sans-serif` : `Georgia,"Iowan Old Style","Palatino Linotype","Book Antiqua","DejaVu Serif","Times New Roman",serif`;
  const row = (k, v) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`;
  const backup = S.meta.backupAt ? `${day(S.meta.backupAt)}${unbacked() ? " (you have changed it since: download a new backup)" : ""}` : "No backup downloaded yet";
  const link = L && L.url ? `<br>Class link made on ${day(L.at)}${L.rev !== S.meta.rev ? " (you have changed the escape room since: make a new link)" : ""}` : "";
  const site = E(ER.SITE);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Teacher card: ${E(S.cfg.meta?.title || "Untitled")}</title><style>
    html{color-scheme:light}
    body{font-family:${READ};max-width:44rem;margin:1.5rem auto 2.5rem;padding:0 1.5rem;color:${hc ? "#000" : "#1b140d"};background:#fff;line-height:${big ? 1.65 : 1.5};font-size:${big ? "1.12rem" : "1.02rem"}${big ? ";letter-spacing:.02em;word-spacing:.06em" : ""}}
    h1{font-size:1.7rem;line-height:1.2;margin:0 0 .3rem}
    .sub{margin:0 0 1rem;padding-bottom:.6rem;border-bottom:3px double currentColor}
    h2{font-size:1.2rem;margin:1.3rem 0 .4rem;padding-bottom:.15rem;border-bottom:1px solid currentColor}
    table{border-collapse:collapse;width:100%} th,td{text-align:left;vertical-align:top;padding:.4rem .5rem;border-bottom:1px solid #6b5a44}
    th{width:11rem;font-weight:700}
    code{font-family:ui-monospace,Menlo,Consolas,"Courier New",monospace;font-size:1.25em;font-weight:700;letter-spacing:.08em}
    ol{margin:.2rem 0;padding-left:1.5rem} li{margin:.15rem 0}
    .warn{font-weight:700}
    @page{margin:14mm}
    @media print{body{margin:0;max-width:none;padding:0;font-size:11pt}}</style></head><body><main>
    <h1>Teacher card: ${E(S.cfg.meta?.title || "Untitled")}</h1>
    <p class="sub">${S.cfg.meta?.course ? E(S.cfg.meta.course) + " · " : ""}Printed on ${day(Date.now())}. <span class="warn">Keep it away from students: it has the exit password.</span></p>
    <table><tbody>
    ${row("Exit password", pw ? `<code>${E(pw)}</code>${S.meta.pwOld && S.meta.pwOld !== pw ? `<br>Changed on ${day(S.meta.pwAt)}. Before that it was <code>${E(S.meta.pwOld)}</code>: keep it as a second correct answer in your quiz.` : ""}` : "Not chosen yet")}
    ${row("Quiz question", E(QUIZ_Q) + "<br>The answer is the exit password. Set the quiz to ignore capital letters.")}
    ${row("Rooms", `<ol>${S.cfg.rooms.map(r => `<li>${E(r.title || "Untitled")} (${E(ROOM_KIND[r.type] || r.type)})</li>`).join("")}</ol>`)}
    ${row("How students get it", E(deliveryWords() || "Not chosen yet") + link)}
    ${row("Facts checked", `${st.verified} of ${st.total}`)}
    ${row("Last backup", backup)}
    </tbody></table>
    <h2>Where your work is</h2>
    <p>Saved only in the browser you made it in. Your backup file${d.where === "link" ? " or your class link" : ""} brings it back on any computer.</p>
    <h2>How to change it later</h2>
    <ol>
      <li>Go to ${site} and choose “Open one I saved before”. (In the browser you made it in, it is also under “Your escape rooms”.)</li>
      <li>Choose your backup file${d.where === "link" ? " or paste your class link" : ""}, and make the change.</li>
      <li>${d.where === "link" ? "Make a new class link and share it instead of the old one: the old link keeps opening the old version." : "Download it again and replace the old file in your course."}</li>
      <li>To change the exit password, open it and choose “Change the exit password”. Then change the answer in your quiz, and keep the old password as a second correct answer.</li>
    </ol>
    <p>All the steps: the quick-start guide at ${site}guide.html</p>
    </main></body></html>`;
}

/* ---------- LMS ready-to-paste student assignment post ----------
   Builds a clean, classroom-ready blurb for Canvas, Moodle, or Google Classroom. Never reveals the exit password. */
export function lmsAssignmentText({ linkUrl } = {}){
  const cfg = S.cfg || {}, meta = cfg.meta || {}, rooms = cfg.rooms || [];
  const title = String(meta.title || "Escape Room").trim() || "Escape Room";
  const course = String(meta.course || "").trim();
  const outcome = String(meta.learningOutcome || "").trim();
  const n = rooms.length;
  const est = ER.estimateTime(cfg);
  const url = String(linkUrl || "").trim();
  const header = course ? `${title} (${course})` : title;
  const lines = [
    header,
    `${n} ${n === 1 ? "room" : "rooms"} · Estimated time: about ${est.minMinutes}–${est.maxMinutes} minutes (${est.pacing}, no time limit)`
  ];
  if (outcome) lines.push("", `Learning goal: ${outcome}`);
  lines.push(
    "",
    "How to complete this activity:",
    url ? `1. Open the escape room: ${url}` : "1. Open the escape room: [Paste your class link or attach the game file here]",
    `2. Work through all ${n} ${n === 1 ? "room" : "rooms"}. You can try as many times as you need.`,
    "3. When you escape, copy the exit password shown on your certificate.",
    "4. Submit that exit password in the one-question exit-password quiz in this course to record your grade.",
    "",
    "Accessibility & privacy: Works with keyboard, screen readers, high contrast, and read aloud; no account required."
  );
  return lines.join("\n");
}

/* ---------- Moodle GIFT 1-question exit-password quiz (.txt) ----------
   Valid UTF-8 Moodle GIFT Short Answer question (case-insensitive by default in Moodle).
   Automatically includes S.meta.pwOld as a second accepted answer when the teacher changed the password. */
const giftEsc = s => String(s ?? "").replace(/([\\~=#{}:])/g, "\\$1");
export function moodleGiftQuiz(){
  const title = String(S.cfg.meta?.title || "Escape Room").replace(/\s+/g, " ").trim() || "Escape Room";
  const pw = String(S.cfg.finish?.exitPassword || "").trim();
  const old = String(S.meta.pwOld || "").trim();
  const answers = [];
  if (pw) answers.push(pw);
  if (old && old.toLowerCase() !== pw.toLowerCase()) answers.push(old);
  const answerLines = answers.map(a => `  =${giftEsc(a)}`).join("\n");
  return [
    `// Moodle GIFT exit-password quiz: ${title}`,
    "// Import in Moodle: Question bank -> Import -> GIFT format",
    "// Moodle Short Answer questions imported from GIFT ignore capital letters by default.",
    "",
    `::${giftEsc(title + " - Exit password")}::${giftEsc(QUIZ_Q)} {`,
    answerLines || "  =PASSWORD",
    "}",
    ""
  ].join("\n");
}

/* ---------- Printable paper escape room / offline station packet ----------
   100% student-safe: NEVER prints answers, exit passwords, old passwords, correct-choice marks,
   cipher plaintexts, quiz explanations, ordering reveal labels, or teacher accessibility notes. */
export function paperPacketHtml(){
  const E = ER.esc, F = ER.fmt, P = ER.paras;
  const cfg = S.cfg || {}, meta = cfg.meta || {}, intro = cfg.intro || {}, rooms = cfg.rooms || [];
  const title = String(meta.title || "Escape Room").trim() || "Escape Room";
  const course = String(meta.course || "").trim();
  const outcome = String(meta.learningOutcome || "").trim();
  const est = ER.estimateTime(cfg);
  const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

  const roomsHtml = rooms.map((r, i) => {
    let body = "";
    if (r.type === "matching") {
      const m = ER.matching(r);
      const clueLabel = j => m.numbers ? String.fromCharCode(65 + j) : String(j + 1);
      const cardsGrid = `<ul class="cardgrid">${m.display.map(c =>
        `<li><span class="code">${E(m.code[c.k])}</span> <strong>${F(c.term)}</strong>${c.detail ? ` <span class="det">(${F(c.detail)})</span>` : ""}</li>`).join("")}</ul>`;
      const cluesList = `<ol class="clues">${m.answerCards.map((c, j) =>
        `<li><span class="clbl">Clue ${clueLabel(j)}:</span> ${F(c.clue)}</li>`).join("")}</ol>`;
      const boxes = `<div class="lockrow" aria-label="Lock combination: ${m.answer.length} blank spaces"><span class="ltag">${E(r.lockLabel || "Lock combination")}:</span>${Array.from({ length: m.answer.length }, () => `<span class="lbox" aria-hidden="true"></span>`).join("")}</div>`;
      body = `<h3>Cards &amp; codes</h3>${cardsGrid}<h3>${E(r.cluesHeading || "Clues")}</h3><p class="dir">Match each clue to one card above. Write the matching codes in clue order to unlock the door.</p>${cluesList}${boxes}`;
    } else if (r.type === "quiz") {
      const orderChoices = (list, seed) => r.shuffleChoices && list.length > 1
        ? ER.scramble(list.length, (r.title || "") + seed).map(idx => list[idx])
        : list;
      body = `<ol class="qlist">${(r.questions || []).map(q => {
        const kind = q.kind || "short";
        if (kind === "choice") {
          const choices = orderChoices((q.choices || []).filter(c => String(c || "").trim()), q.prompt || "");
          return `<li><div class="qp">${F(q.prompt)}</div><ul class="opts">${choices.map(c =>
            `<li><span class="circ" aria-hidden="true">○</span> ${F(c)}</li>`).join("")}</ul></li>`;
        }
        if (kind === "truefalse") {
          return `<li><div class="qp">${F(q.prompt)}</div><div class="sopts"><span class="sopt"><span class="circ" aria-hidden="true">○</span> True</span><span class="sopt"><span class="circ" aria-hidden="true">○</span> False</span></div></li>`;
        }
        if (kind === "multi") {
          const choices = orderChoices((q.choices || []).filter(c => String(c || "").trim()), q.prompt || "");
          return `<li><div class="qp">${F(q.prompt)} <em>(Select all that apply)</em></div><ul class="opts">${choices.map(c =>
            `<li><span class="sq" aria-hidden="true">☐</span> ${F(c)}</li>`).join("")}</ul></li>`;
        }
        if (kind === "number") {
          const unit = String(q.unit || "").trim();
          return `<li><div class="qp">${F(q.prompt)}</div><div class="wline">Answer: <span class="rule" aria-hidden="true"></span>${unit ? ` <span class="unit">${E(unit)}</span>` : ""}</div></li>`;
        }
        if (kind === "blank") {
          const safe = typeof ER.clozePlain === "function"
            ? ER.clozePlain(q.prompt, "blank")
            : String(q.prompt ?? "").replace(/\[\[[^\[\]]+?\]\]/g, "________");
          return `<li><div class="qp">${F(safe)}</div></li>`;
        }
        return `<li><div class="qp">${F(q.prompt)}</div><div class="wline">Answer: <span class="rule" aria-hidden="true"></span></div></li>`;
      }).join("")}</ol>`;
    } else if (r.type === "ordering") {
      const items = r.items || [];
      const order = ER.scramble(items.length, (r.title || "") + items.map(it => it.text).join("|"));
      const sl = String(r.startLabel || "").trim(), el = String(r.endLabel || "").trim();
      const axis = sl || el ? `<p class="dir"><strong>${E(sl || "First")} → ${E(el || "Last")}</strong></p>` : "";
      const dir = sl || el
        ? `Number each item from 1 (${E(sl || "first")}) to ${items.length} (${E(el || "last")}) in the boxes below.`
        : `Number each item from 1 (first) to ${items.length} (last) in the boxes below.`;
      body = `${axis}<p class="dir">${dir}</p><ul class="ordlist">${order.map(idx => {
        const it = items[idx] || {};
        return `<li><span class="rbox" aria-hidden="true"></span><span>${F(it.text)}</span></li>`;
      }).join("")}</ul>`;
    } else if (r.type === "sorting") {
      const cats = (r.categories || []).map(c => String(c || "").trim()).filter(Boolean);
      body = `<p class="dir">Check the right category for each item below. Categories: <strong>${cats.map(E).join(" · ")}</strong>.</p><ol class="sortlist">${(r.items || []).map(it =>
        `<li><div class="stxt">${F(it.text)}</div><div class="sopts">${cats.map(c =>
          `<span class="sopt"><span class="sq" aria-hidden="true">☐</span> ${E(c)}</span>`).join("")}</div></li>`).join("")}</ol>`;
    } else if (r.type === "cipher") {
      const shift = ER.cipherShift(r);
      const strip = `<div class="alpha" aria-label="Reference alphabet A to Z">${ALPHABET.map(ch => `<span>${ch}</span>`).join("")}</div>`;
      body = `<p class="dir">Each message below is written in a Caesar cipher (every letter A–Z is shifted by the same number of places). Decode the message, then write the answer it points to.</p>${strip}<ol class="clist">${(r.messages || []).map(m =>
        `<li><div class="codeblock">${E(ER.caesar(m.text, shift))}</div><div class="wline">Decoded message: <span class="rule" aria-hidden="true"></span></div><div class="wline">Answer: <span class="rule" aria-hidden="true"></span></div></li>`).join("")}</ol>`;
    } else if (r.type === "pairs") {
      const pairs = r.pairs || [];
      const order = ER.scramble(pairs.length, (r.title || "") + pairs.map(p => (p.left || "") + "|" + (p.right || "")).join("||"));
      const lh = E(r.leftHeading || "Left"), rh = E(r.rightHeading || "Right");
      const leftCol = `<ol class="ordlist">${pairs.map((p, idx) =>
        `<li><span class="rbox" aria-hidden="true"></span><span><strong>${idx + 1}.</strong> ${F(p.left)}</span></li>`).join("")}</ol>`;
      const rightCol = `<ul class="cardgrid">${order.map((origIdx, j) => {
        const letter = String.fromCharCode(65 + j);
        return `<li><span class="code">${letter}</span> ${F((pairs[origIdx] || {}).right)}</li>`;
      }).join("")}</ul>`;
      body = `<p class="dir">Write the matching letter from <strong>${rh}</strong> in the box next to each item in <strong>${lh}</strong>.</p><h3>${lh}</h3>${leftCol}<h3>${rh}</h3>${rightCol}`;
    } else if (r.type === "passage") {
      const safe = typeof ER.clozePlain === "function"
        ? ER.clozePlain(r.passage, "blank")
        : String(r.passage ?? "").replace(/\[\[[^\[\]]+?\]\]/g, "________");
      let bankHtml = "";
      if (r.wordBank) {
        const words = typeof ER.passageBank === "function"
          ? ER.passageBank(r)
          : (() => {
              const fromBlanks = [...String(r.passage ?? "").matchAll(/\[\[([^\[\]]+?)\]\]/g)]
                .map(m => m[1].split("|")[0].trim()).filter(Boolean);
              const all = [...fromBlanks, ...(r.decoys || []).map(d => String(d || "").trim()).filter(Boolean)];
              return ER.scramble(all.length, (r.title || "") + all.join("|")).map(idx => all[idx]);
            })();
        if (words.length) {
          bankHtml = `<h3>Word Bank</h3><ul class="cardgrid">${words.map(w => `<li>${E(w)}</li>`).join("")}</ul>`;
        }
      }
      body = `<p class="dir">Fill in each blank in the manuscript below.${r.wordBank ? " Use words from the Word Bank." : ""}</p>${P(safe)}${bankHtml}`;
    } else if (r.type === "reflection") {
      body = `<p class="dir">There are no wrong answers. Circle the option that fits your view best for each question.</p><ol class="qlist">${(r.questions || []).map(q =>
        `<li><div class="qp">${F(q.prompt)}</div><ul class="opts">${(q.options || []).map(o =>
          `<li><span class="circ" aria-hidden="true">○</span> ${F(o.text)}</li>`).join("")}</ul></li>`).join("")}</ol>`;
    }
    return `<section class="room"><h2><span>Room ${i + 1}</span> ${E(r.title || "Untitled")}</h2>${r.story ? P(r.story, "story") : ""}${r.reference ? `<p class="ref"><strong>Reading reference:</strong> ${F(r.reference)}</p>` : ""}${body}</section>`;
  }).join("");

  const fonts = document.getElementById("fonts")?.textContent || "";
  const hc = contrastOn(), big = readableOn();
  const READ = `"Atkinson Hyperlegible",Verdana,"Segoe UI","Helvetica Neue","DejaVu Sans",Arial,sans-serif`;
  const HEAD = big ? READ : `"Fraunces Soft",Georgia,serif`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Paper packet: ${E(title)}</title><style>${fonts}</style><style>
    html{color-scheme:light}
    body{font-family:${READ};max-width:46rem;margin:1.8rem auto 3rem;padding:0 1.5rem;color:${hc ? "#000" : "#1b140d"};background:${hc ? "#fff" : "#f4ecd8"};line-height:${big ? 1.7 : 1.55};font-size:${big ? "1.14rem" : "1.02rem"}${big ? ";letter-spacing:.02em;word-spacing:.06em" : ""}}
    .cover{padding-bottom:1rem;border-bottom:3px double currentColor;margin-bottom:1.5rem}
    h1{font-family:${HEAD};font-weight:700;font-size:1.9rem;line-height:1.2;margin:0 0 .35rem}
    .meta{margin:0 0 .8rem;font-size:.95rem;color:${hc ? "#000" : "#3d3124"}}
    .student{display:flex;flex-wrap:wrap;gap:.75rem 1.8rem;margin:.8rem 0 1rem;font-weight:700}
    .student span{flex:1 1 13rem;display:flex;align-items:baseline;gap:.4rem}
    .student .fill{flex:1;border-bottom:1.5px solid currentColor;min-width:8rem;height:1.1em}
    .outcome{margin:.6rem 0;padding:.55rem .8rem;border:1.5px solid currentColor;background:${hc ? "#fff" : "#fbf8f1"}}
    .intro h2{margin:.9rem 0 .3rem;font-size:1.2rem;border:0;padding:0}
    .room{margin:1.8rem 0 0;padding-top:.4rem;break-inside:avoid-page}
    h2{font-family:${HEAD};font-weight:700;font-size:1.4rem;line-height:1.25;margin:0 0 .5rem;padding-bottom:.25rem;border-bottom:1.5px solid currentColor;break-after:avoid}
    h2 span{font-family:${READ};font-size:.82rem;letter-spacing:.12em;text-transform:uppercase;display:block}
    h3{font-family:${READ};font-weight:700;font-size:1rem;letter-spacing:.04em;text-transform:uppercase;margin:1.1rem 0 .4rem;break-after:avoid}
    .story{font-style:italic;color:${hc ? "#000" : "#3d3124"}}
    .ref{font-size:.94rem;color:${hc ? "#000" : "#3d3124"}}
    .dir{margin:.4rem 0 .65rem;font-size:.95rem;color:${hc ? "#000" : "#3d3124"}}
    .cardgrid{list-style:none;padding:0;margin:.4rem 0 .9rem;display:grid;grid-template-columns:repeat(auto-fill,minmax(13.5rem,1fr));gap:.45rem .8rem}
    .cardgrid li{padding:.4rem .55rem;border:1.5px solid currentColor;border-radius:3px;background:${hc ? "#fff" : "#fbf8f1"};break-inside:avoid}
    .code{display:inline-block;min-width:1.45em;text-align:center;font-weight:700;padding:.05em .3em;margin-right:.35rem;border:1.5px solid currentColor;font-family:ui-monospace,Menlo,Consolas,monospace}
    .det{font-size:.92rem;color:${hc ? "#000" : "#3d3124"}}
    .clues,.qlist,.sortlist,.clist{padding-left:1.5rem;margin:.4rem 0 .9rem}
    .clues li,.qlist li,.sortlist li,.clist li{margin:.65rem 0;break-inside:avoid}
    .clbl{font-weight:700}
    .lockrow{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem;margin:.85rem 0 .4rem;padding:.55rem .75rem;border:1.5px solid currentColor;background:${hc ? "#fff" : "#fbf8f1"};break-inside:avoid}
    .ltag{font-weight:700;margin-right:.3rem}
    .lbox{display:inline-block;width:2rem;height:2.1rem;border:2px solid currentColor;background:#fff}
    .qp{margin-bottom:.35rem}
    .opts{list-style:none;padding-left:.4rem;margin:.25rem 0 .4rem}
    .opts li{margin:.25rem 0}
    .circ{display:inline-block;width:1.15em;font-weight:700}
    .wline{display:flex;align-items:baseline;gap:.5rem;margin:.55rem 0 .25rem;font-size:.95rem}
    .wline .rule{flex:1;border-bottom:1.5px solid currentColor;height:1.1em}
    .ordlist{list-style:none;padding:0;margin:.5rem 0 .9rem}
    .ordlist li{display:flex;align-items:flex-start;gap:.65rem;margin:.55rem 0;break-inside:avoid}
    .rbox{flex:none;width:1.9rem;height:1.9rem;border:2px solid currentColor;background:#fff;margin-top:.05rem}
    .stxt{margin-bottom:.3rem}
    .sopts{display:flex;flex-wrap:wrap;gap:.35rem 1.2rem;font-size:.95rem}
    .sopt{display:inline-flex;align-items:center;gap:.3rem}
    .sq{font-size:1.1em}
    .alpha{display:grid;grid-template-columns:repeat(13,1fr);gap:.2rem;margin:.5rem 0 .9rem;text-align:center;font-family:ui-monospace,Menlo,Consolas,monospace;font-weight:700;font-size:.92rem}
    .alpha span{border:1px solid currentColor;padding:.2rem 0;background:#fff}
    .codeblock{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:1.02rem;letter-spacing:.05em;padding:.45rem .65rem;border:1.5px solid currentColor;background:#fff;margin-bottom:.4rem;overflow-wrap:anywhere}
    .donebox{margin:2rem 0 0;padding:.8rem 1rem;border:2px solid currentColor;background:${hc ? "#fff" : "#fbf8f1"};font-weight:700;break-inside:avoid}
    :focus-visible{outline:3px solid currentColor;outline-offset:2px}
    @page{margin:14mm}
    @media print{body{margin:0;max-width:none;padding:0;font-size:10.5pt;background:none}.cardgrid li,.outcome,.lockrow,.donebox{background:#fff}}</style></head><body><main>
    <header class="cover">
      <h1>${E(title)}</h1>
      <p class="meta">${course ? E(course) + " · " : ""}${E(est.label)} · Student paper packet</p>
      <div class="student"><span>Name: <span class="fill" aria-hidden="true"></span></span><span>Date: <span class="fill" aria-hidden="true"></span></span></div>
      ${outcome ? `<p class="outcome"><strong>Learning goal:</strong> ${F(outcome)}</p>` : ""}
      ${intro.heading || intro.story ? `<div class="intro">${intro.heading ? `<h2>${E(intro.heading)}</h2>` : ""}${intro.story ? P(intro.story) : ""}</div>` : ""}
      <p class="dir">Work through each room in order. Write your answers directly on this packet and check your work with your teacher when you finish.</p>
    </header>
    ${roomsHtml}
    <div class="donebox">Finished all ${rooms.length} ${rooms.length === 1 ? "room" : "rooms"}? Bring this completed packet to your teacher for your exit credit.</div>
    </main></body></html>`;
}
