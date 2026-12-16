/* Advanced mode's pages: one per part of the escape room, each a set of index tabs { id, label, help?, body }. */
import { useState, useRef, Fragment } from "react";
import { RadioGroup, Radio } from "@ui-sdk/react/radio";
import { Checkbox } from "@ui-sdk/react/checkbox";
import { S, ER, changed, pushUndoPoint, rerender, say, grow, nextId } from "./store.js";
import { Icon, Tip, useTipId, Field, Select, Toggle, VerifyRow, ListEditor, unverify, objKey } from "./controls.jsx";
import { ask, toast } from "./layers.jsx";
import { a11yCheck, a11yGroups, A11Y_BY_HAND, suggestRoomHints } from "./check.js";
import { canAutoFix, autoFixA11yNote, CLASSROOM_PRESETS, applyClassroomPreset } from "./classroom.js";
import { choose } from "./workshop.jsx";
import * as PASTE from "./paste.js";
const { parseCards, parseQuiz, parseMessages, parseOrdering, parseSorting, suggestFriendlyPassword, draftRoomStory } = PASTE;
import { PasteFold, RoomSourceBar, BlueprintBar } from "./automate.jsx";

/* ===================== Room types ===================== */
export function blankQuestion(kind = "short"){
  return {
    prompt: "", kind, answers: "", choices: ["", "", "", ""], correct: 0,
    tfCorrect: true, correctSet: [0], numAnswer: "", tolerance: 0, unit: "",
    explain: "", source: "", verified: false
  };
}
export function clozeBlanks(text){
  const s = String(text ?? "");
  if (typeof ER.parseCloze === "function") {
    const p = ER.parseCloze(s);
    return (p?.blanks || []).map(b => {
      const inner = typeof b === "string" ? b
        : typeof b?.answers === "string" ? b.answers
        : Array.isArray(b?.answers) ? b.answers.join("|")
        : Array.isArray(b?.accepted) ? b.accepted.join("|")
        : typeof b?.raw === "string" ? b.raw.replace(/^\[\[|\]\]$/g, "")
        : String(b?.text ?? "");
      const alts = inner.split("|").map(x => x.trim()).filter(Boolean);
      return { raw: inner, primary: alts[0] || "", alts };
    }).filter(b => b.alts.length > 0);
  }
  const out = [], re = /\[\[([^\[\]]+?)\]\]/g; let m;
  while ((m = re.exec(s))) {
    const alts = m[1].split("|").map(x => x.trim()).filter(Boolean);
    if (alts.length) out.push({ raw: m[1], primary: alts[0], alts });
  }
  return out;
}
export function insertBlankToken(q, el, onUnverify = unverify, key = "prompt"){
  const cur = String(q[key] ?? "");
  if (el && typeof el.selectionStart === "number") {
    const a = el.selectionStart, b = el.selectionEnd;
    const sel = cur.slice(a, b).trim(), inner = sel || "answer";
    const padL = a > 0 && !/[\s(\[]$/.test(cur.slice(0, a)) && !sel ? " " : "";
    q[key] = cur.slice(0, a) + padL + `[[${inner}]]` + cur.slice(b);
    onUnverify(q); changed();
    requestAnimationFrame(() => {
      if (!el.isConnected) return;
      el.focus();
      const start = a + padL.length + 2;
      el.setSelectionRange(start, start + inner.length);
      grow(el);
    });
    return;
  }
  q[key] = (cur ? cur + " " : "") + "[[answer]]";
  onUnverify(q); changed();
}
export function parseDecoyList(raw){
  return String(raw ?? "").split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
}
export function parsePairsSafe(raw){
  if (typeof PASTE.parsePairs === "function") return PASTE.parsePairs(raw);
  const { rows, warnings } = PASTE.parseRows(raw);
  const items = [];
  rows.forEach(cols => {
    if (cols.length >= 2 && cols[0] && cols[1]) items.push({ left: cols[0], right: cols[1], source: "", verified: false });
  });
  return { items, warnings };
}
export function formatNumberAnswer(q){
  const n = String(q?.numAnswer ?? "").trim();
  if (!n) return "";
  const tol = Number(q?.tolerance);
  const unit = String(q?.unit ?? "").trim();
  return n + (Number.isFinite(tol) && tol > 0 ? ` ± ${tol}` : "") + (unit ? ` ${unit}` : "");
}
export function seedQuestionKind(q, prev, next){
  if (next === "choice") {
    if (!Array.isArray(q.choices) || q.choices.length < 2) q.choices = ["", "", "", ""];
    if (prev === "multi" && Array.isArray(q.correctSet) && q.correctSet.length) q.correct = Number(q.correctSet[0]) || 0;
    else if (!(q.correct >= 0 && q.correct < q.choices.length)) q.correct = 0;
  } else if (next === "multi") {
    if (!Array.isArray(q.choices) || q.choices.length < 2) q.choices = ["", "", "", ""];
    if (prev === "choice" && q.correct >= 0 && q.correct < q.choices.length) q.correctSet = [q.correct];
    else if (!Array.isArray(q.correctSet)) q.correctSet = [0];
  } else if (next === "truefalse") {
    if (typeof q.tfCorrect !== "boolean") q.tfCorrect = true;
  } else if (next === "number") {
    if (q.numAnswer == null) q.numAnswer = "";
    if (q.tolerance == null || q.tolerance === "") q.tolerance = 0;
    if (q.unit == null) q.unit = "";
  } else if (next === "short") {
    if (q.answers == null) q.answers = "";
  }
}
export function quizPreviewOf(q){
  const prompt = q.prompt || "(no prompt)";
  if (q.kind === "choice") return <><b>{prompt}</b>{` (${(q.choices || []).length} choices)`}</>;
  if (q.kind === "multi") return <><b>{prompt}</b>{` (select all, ${(q.choices || []).length} choices)`}</>;
  if (q.kind === "truefalse") return <><b>{prompt}</b>{` → ${q.tfCorrect === false ? "False" : "True"}`}</>;
  if (q.kind === "number") {
    const ans = formatNumberAnswer(q);
    return <><b>{prompt}</b>{ans ? ` → ${ans}` : ""}</>;
  }
  if (q.kind === "blank") {
    const bs = clozeBlanks(q.prompt);
    const shown = typeof ER.clozePlain === "function" ? ER.clozePlain(prompt, "blank") : prompt.replace(/\[\[[^\[\]]+?\]\]/g, "________");
    return <><b>{shown}</b>{bs.length ? ` (${bs.length} ${bs.length === 1 ? "blank" : "blanks"})` : ""}</>;
  }
  return <><b>{prompt}</b>{q.answers ? ` → ${q.answers}` : ""}</>;
}
export function blankCard(){ return { term: "", detail: "", icon: "", clue: "", code: "", source: "", verified: false }; }
function blankOrder(){ return { text: "", label: "", source: "", verified: false }; }
function blankSort(){ return { text: "", category: 0, source: "", verified: false }; }
export function blankMessage(){ return { text: "", answers: "", source: "", verified: false }; }
export function blankPair(){ return { left: "", right: "", source: "", verified: false }; }
function blankProfile(k){ return { key: k || ("P" + Date.now().toString(36)), name: "", who: "", desc: "", next: "", source: "", verified: false }; }
export const TYPES = {
  quiz:       { icon: "key", name: "Question lock", desc: "Short-answer, multiple-choice, true/false, select-all, number, or fill-in-the-blank questions. All must be right to open the lock.",
                blank: () => ({ type: "quiz", title: "New question room", story: "", reference: "", lockLabel: "Question lock", successMessage: "Every answer is right. The lock opens!", hints: [], questions: [blankQuestion()] }) },
  matching:   { icon: "lock", name: "Matching code", desc: "Cards with codes and clues. Students match each clue to a card and enter the codes as the lock combination.",
                blank: () => ({ type: "matching", title: "New matching room", story: "", reference: "", look: "cards", codeStyle: "letters", codeWord: "", cluesHeading: "Clues", lockLabel: "Lock", successMessage: "The lock opens!", failMessage: "The lock won't budge. Check each clue again.", hints: [], cards: [blankCard(), blankCard()] }) },
  ordering:   { icon: "glass", name: "Put in order", desc: "Students arrange items in the correct order (timelines, steps in a process).",
                blank: () => ({ type: "ordering", title: "New timeline room", story: "", reference: "", lockLabel: "Order lock", successMessage: "Everything is in order. The lock opens!", hints: [], items: [blankOrder(), blankOrder()] }) },
  sorting:    { icon: "trays", name: "Sort into groups", desc: "Students put each item into the right category.",
                blank: () => ({ type: "sorting", title: "New sorting room", story: "", reference: "", categories: ["Group A", "Group B"], lockLabel: "Sorting lock", successMessage: "All sorted. The lock opens!", hints: [], items: [blankSort()] }) },
  cipher:     { icon: "wheel", name: "Secret message", desc: "A message in code. Students turn a cipher wheel until it reads, then type the answer it points to.",
                blank: () => ({ type: "cipher", title: "New cipher room", story: "", reference: "", shift: 3 + Math.floor(Math.random() * 20), lockLabel: "Cipher lock", successMessage: "Every answer is right. The lock opens!", failMessage: "", hints: [], messages: [blankMessage()] }) },
  pairs:      { icon: "pairs", name: "Match the pairs", desc: "Two-column switchboard: students connect each item on the left to its partner on the right (terms, causes, equations, translations).",
                blank: () => ({ type: "pairs", title: "New pairs room", story: "", reference: "", leftHeading: "Term", rightHeading: "Match", lockLabel: "Switchboard lock", successMessage: "Every pair is connected. The lock opens!", failMessage: "", hints: [], pairs: [blankPair(), blankPair(), blankPair()] }) },
  passage:    { icon: "scroll", name: "Fill-in-the-blanks manuscript", desc: "A paragraph or primary source with [[missing words]] and an optional Word Bank. Great for readings, lab procedures, and languages.",
                blank: () => ({ type: "passage", title: "New manuscript room", story: "", reference: "", passage: "", wordBank: true, decoys: [], source: "", verified: false, lockLabel: "Manuscript lock", successMessage: "Every blank is filled. The lock opens!", failMessage: "", hints: [] }) },
  reflection: { icon: "mirror", name: "Reflection survey", desc: "No wrong answers. Each choice counts toward a result profile, shown on the certificate.",
                blank: () => ({ type: "reflection", title: "New reflection room", story: "", reference: "", buttonLabel: "Continue", successMessage: "Done!", resultHeading: "Your result", resultNote: "", hints: [], profiles: [blankProfile("A"), blankProfile("B")], questions: [] }) }
};

function HintWarnings({ room }){
  return <div id="hint-warnings">{ER.hintWarnings(room).map((w, i) => <div key={i} className="inknote" role="status">{w.message + " Try pointing students toward how to find it instead."}</div>)}</div>;
}
function hintsTab(room){
  if (!ER.HINT_ROOMS.includes(room.type)) return null;      // reflection rooms have no wrong answers
  if (!Array.isArray(room.hints)) room.hints = [];
  if (room.hints.length > 2) room.hints.length = 2; while (room.hints.length < 2) room.hints.push("");
  const rules = ER.hintRules(S.cfg);
  const kept = (room.hints || []).some(x => String(x).trim());
  const suggestHints = async () => {
    if (kept && !(await ask("Replace current hints?", ["This will replace your current hint text with two gentle, spoiler-free nudges you can edit."], { ok: "Replace hints" }))) return;
    pushUndoPoint();
    const [h1, h2] = suggestRoomHints(room);
    room.hintsEnabled = true;
    room.hints[0] = h1;
    room.hints[1] = h2;
    changed({ immediate: true });
    say("Suggested two gentle hints. Read and adjust them for your class.");
  };
  return { id: "hints", label: "Hints",
    help: `Up to two hints. Hint 1 unlocks after ${rules.first} wrong ${rules.first === 1 ? "try" : "tries"} in this room, and hint 2 after ${Math.max(rules.first, rules.second)} (change this in Settings). Write hints that point students toward how to find the answer, not the answer itself.`,
    body: <>
      <Toggle id="hints-toggle" label="Hints in this room" on={room.hintsEnabled} onChange={on => { room.hintsEnabled = on; changed({ immediate: true }); say(on ? "Hints are on in this room." : "Hints are off in this room."); }} />
      <div className="inline-act"><button type="button" className="stamp" id="suggest-hints" onClick={suggestHints}><Icon name="spark" />Suggest gentle hints</button></div>
      {room.hintsEnabled ? <>
        <Field label="Hint 1: a gentle nudge" obj={room.hints} k={0} type="textarea" rows={2} hint={`Unlocks after ${rules.first} wrong ${rules.first === 1 ? "try" : "tries"}. Point toward how to think, not the answer.`} placeholder="e.g. Look for one key idea in each description…" />
        <Field label="Hint 2: a stronger nudge" obj={room.hints} k={1} type="textarea" rows={2} hint={`Unlocks after ${Math.max(rules.first, rules.second)} wrong tries.`} placeholder="e.g. Start with the ones you're surest about…" />
        <HintWarnings room={room} />
      </> : <p className="typed">No hints in this room.{kept ? " Your saved hints are kept." : ""}</p>}
    </> };
}
function roomTextTab(room){
  const draftStory = async () => {
    if (String(room.story || "").trim() && !(await ask("Replace what students read?", ["This will replace the current story text with a short starting sentence you can edit."], { ok: "Replace text" }))) return;
    room.story = draftRoomStory(room); changed(); say("Added a starting sentence.");
  };
  return { id: "text", label: "Room text", body: <>
    <Field label="Room title" obj={room} k="title" />
    <Field label="Story / instructions" obj={room} k="story" type="textarea" rows={3} hint="Shown first when students enter. Use **bold** and *italics*." help="What students read when they enter. Use **bold** and *italics*." />
    <div className="inline-act"><button type="button" className="inkline" id="adv-story-draft" onClick={draftStory}><Icon name="pencil" />Draft a starting sentence</button></div>
    <Field label="Why it matters (optional)" obj={room} k="debrief" type="textarea" rows={3} hint="Optional recap and closing reflection shown after students unlock the room." help="Shown in a short recap after students open the lock: what the room was about and why it matters. A closing question for them to think about works well. Use **bold** and *italics*." />
    <Field label="Reading reference shown to students" obj={room} k="reference" hint="Optional textbook chapter or page range students can consult." placeholder="e.g. Review: Chapter 4, pages 88–102" help="Optional. Tells students where to look things up." />
    <div className="row">
      {room.type === "reflection" ? null : <Field label="Lock label" obj={room} k="lockLabel" />}
      <Field label="Message when solved" obj={room} k="successMessage" />
    </div></> };
}

const LOOK_HELP = {
  cards: "Each card is a plain tile with its code on a brass badge.",
  books: "Each card is a book spine with its code in gilt, and clues are index cards. Best for short names (up to about 25 letters).",
  portraits: "Each card is a framed portrait above a brass plate with its code, and clues are index cards. The frame shows the card's icon, or initials if it has none.",
  specimens: "Each card is a framed natural-history specimen plaque with brass pins and its code badge. Great for science, history, and art."
};
function matchingTabs(room){
  const looks = ER.LOOKS || ["cards", "books", "portraits", "specimens"];
  const look = looks.includes(room.look) ? room.look : "cards";
  return [
    { id: "items", label: "Cards & clues", help: "Each card is a term or person. Give it a clue to make it part of the answer. A card with no clue is a decoy. Students see cards in A–Z order and clues in the order you list them.",
      body: <>
        <BlueprintBar id="adv-bp-matching" type="matching" list={room.cards} />
        <PasteFold id="adv-paste-cards" noun="card" plural="cards" targetList={room.cards}
          hint="Paste one card per line from a table, spreadsheet, or notes (Term | Clue, or Term | Detail | Clue). Add [extra] to make a decoy card."
          example={"Progressivism | Dewey, 1916 | Learning by doing through real problems\nPerennialism | [extra]"}
          parse={raw => parseCards(raw, { codeStyle: room.codeStyle, existing: room.cards.length, existingTerms: room.cards.map(c => c.term) })}
          previewOf={c => <><b>{c.term}</b>{c.detail ? ` (${c.detail})` : ""}{c.decoy ? " — extra decoy card" : c.clue ? `: ${c.clue.slice(0, 70)}${c.clue.length > 70 ? "…" : ""}` : " — no clue yet"}</>} />
        <RoomSourceBar id="adv-src-matching" roomLabel={room.title || "this room"} items={room.cards} collapsible />
        <ListEditor list={room.cards} noun="Card" blank={blankCard} item={c => <>
        <div className="row"><Field label="Name on card" obj={c} k="term" item={c} /><Field label="Small detail" obj={c} k="detail" placeholder="e.g. dates" item={c} />
          <Field label="Icon" obj={c} k="icon" narrow placeholder="e.g. ★" help="Optional. One emoji or symbol shown on the card and in a portrait frame." /><Field label="Fixed code" obj={c} k="code" narrow placeholder="e.g. L" help="Optional. Overrides the automatic letter or number for this card." item={c} /></div>
        <Field label="Clue" obj={c} k="clue" type="textarea" rows={2} item={c} hint="Leave blank to make this card a decoy." placeholder="e.g. The thinker who…" />
      </>} /></> },
    { id: "lock", label: "Lock", help: "The lock combination (in the answer key envelope) is worked out from the cards: the codes of the clue cards, in clue order.",
      body: <>
        <div className="row">
          <Select label="Code on each card" obj={room} k="codeStyle" options={[["letters", "Letters A–Z"], ["numbers", "Numbers 1–9"]]} />
          {room.codeStyle !== "numbers" ? <Field label="Code word (optional)" obj={room} k="codeWord" hint="One letter per clue (e.g. LEARN), or leave blank for automatic letters." help="One letter per clue, for example LEARN. Leave blank for automatic letters." /> : null}</div>
        <div id="look-row">
          <Select label="Look of the cards" obj={room} k="look" options={[["cards", "Plain cards", "cards"], ["books", "Books on a shelf", "books"], ["portraits", "Framed portraits", "portraits"], ["specimens", "Museum specimens", "specimen"]]}
            fallback="cards" hint={LOOK_HELP[look]} help={["This changes the picture only, not the puzzle. ", LOOK_HELP[look]]} /></div>
        <p className="sr" id="look-help" role="status">{LOOK_HELP[look]}</p>
        {room.look === "books" && ER.look(room) !== "books" ? <div className="inknote">One of your names is longer than 48 characters, so students see plain cards for now.</div> : null}
        <div className="row"><Field label="Clues heading" obj={room} k="cluesHeading" /><Field label="Message for a wrong code" obj={room} k="failMessage" /></div>
      </> },
    roomTextTab(room), hintsTab(room) ];
}

function Choices({ q }){
  const [name] = useState(() => nextId("c"));
  const tid = useTipId();
  q.choices = q.choices || [];
  const addChoice = e => {
    const box = e.currentTarget.closest(".entry"), at = [...document.querySelectorAll("#panel .entry")].indexOf(box);
    q.choices.push(""); changed();
    const now = document.querySelectorAll("#panel .entry")[at]; [...(now ? now.querySelectorAll(".choice input[type=text]") : [])].pop()?.focus();
  };
  return <RadioGroup className="field choices" aria-labelledby={name + "l"} aria-describedby={tid} name={name}
    value={q.correct >= 0 && q.correct < q.choices.length ? String(q.correct) : null}
    onValueChange={v => { if (v == null) return; q.correct = Number(v); if (q.verified) say("You changed this item, so its seal is lifted. Check it again."); q.verified = false; changed(); }}>
    <div className="lblrow"><span className="lbl" id={name + "l"}>Choices</span><Tip text="Ring the correct one." about="Choices" id={tid} /></div>
    {q.choices.map((c, j) => { const id = name + "i" + j; return <div className="choice" key={j}>
      <label className="ring" title="Correct answer"><Radio className="ctl" value={String(j)} aria-label={`Choice ${j + 1} is the correct answer`} /><span aria-hidden="true"><Icon name="tick" /></span></label>
      <label className="n" htmlFor={id}><span className="sr">Choice </span>{String(j + 1)}<span aria-hidden="true">.</span></label>
      <input type="text" id={id} value={c ?? ""} autoComplete="off" onChange={e => { q.choices[j] = e.target.value; unverify(q); changed(); }} />
      <button className="glyph red" title="Delete choice" aria-label={`Delete choice ${j + 1}`} onClick={() => {
        q.choices.splice(j, 1); if (j < q.correct) q.correct--; else if (j === q.correct) q.correct = -1; q.verified = false; changed(); say(`Choice ${j + 1} deleted.`); }}><Icon name="x" /></button>
    </div>; })}
    <div><button className="inkline" onClick={addChoice}><Icon name="plus" />Add choice</button></div>
  </RadioGroup>;
}
const QUIZ_KIND_OPTS = [
  ["short", "Short answer"],
  ["choice", "Multiple choice"],
  ["truefalse", "True / False"],
  ["multi", "Select all"],
  ["number", "Number"],
  ["blank", "Fill in blank"]
];
function TrueFalsePick({ q }){
  const proxy = { tfCorrect: q.tfCorrect === false ? "false" : "true" };
  return <Select label="Correct answer" obj={proxy} k="tfCorrect"
    options={[["true", "True"], ["false", "False"]]} item={q}
    onPick={v => { q.tfCorrect = v === "true"; }} />;
}
function MultiChoices({ q }){
  const [name] = useState(() => nextId("mc"));
  const tid = useTipId();
  q.choices = q.choices || ["", "", "", ""];
  if (!Array.isArray(q.correctSet)) q.correctSet = [0];
  const toggle = (j, on) => {
    const set = new Set((q.correctSet || []).map(Number).filter(n => n >= 0 && n < q.choices.length));
    if (on) set.add(j); else set.delete(j);
    q.correctSet = [...set].sort((a, b) => a - b);
    unverify(q); changed();
    say(`Choice ${j + 1} ${on ? "marked as a correct answer" : "unmarked"}.`);
  };
  const delChoice = j => {
    q.choices.splice(j, 1);
    q.correctSet = (q.correctSet || []).map(Number)
      .filter(idx => idx !== j && idx >= 0 && idx <= q.choices.length)
      .map(idx => idx > j ? idx - 1 : idx);
    q.verified = false; changed(); say(`Choice ${j + 1} deleted.`);
  };
  const addChoice = e => {
    const box = e.currentTarget.closest(".entry"), at = [...document.querySelectorAll("#panel .entry")].indexOf(box);
    q.choices.push(""); changed();
    const now = document.querySelectorAll("#panel .entry")[at]; [...(now ? now.querySelectorAll(".choice input[type=text]") : [])].pop()?.focus();
  };
  return <div className="field choices" role="group" aria-labelledby={name + "l"} aria-describedby={tid}>
    <div className="lblrow"><span className="lbl" id={name + "l"}>Choices (select every right answer)</span><Tip text="Check every choice that is a right answer." about="Choices" id={tid} /></div>
    {q.choices.map((c, j) => {
      const id = name + "i" + j, checked = (q.correctSet || []).includes(j);
      return <div className="choice" key={j}>
        <label className="wchk" title="Correct answer" style={{ minHeight: "2rem" }}>
          <Checkbox className="ctl" checked={checked} onCheckedChange={on => toggle(j, on === true)} aria-label={`Choice ${j + 1} is a correct answer`} />
          <span className="box" aria-hidden="true"><Icon name="tick" /></span>
        </label>
        <label className="n" htmlFor={id}><span className="sr">Choice </span>{String(j + 1)}<span aria-hidden="true">.</span></label>
        <input type="text" id={id} value={c ?? ""} autoComplete="off" onChange={e => { q.choices[j] = e.target.value; unverify(q); changed(); }} />
        <button type="button" className="glyph red" title="Delete choice" aria-label={`Delete choice ${j + 1}`} onClick={() => delChoice(j)}><Icon name="x" /></button>
      </div>;
    })}
    <div><button type="button" className="inkline" onClick={addChoice}><Icon name="plus" />Add choice</button></div>
  </div>;
}
function BlankEditor({ q }){
  const wrapRef = useRef(null);
  const blanks = clozeBlanks(q.prompt);
  return <div ref={wrapRef}>
    <Field label="Sentence with [[blanks]]" obj={q} k="prompt" type="textarea" rows={2} item={q}
      hint="Wrap each missing answer in double brackets, e.g. John Dewey published [[Democracy and Education]] in [[1916]]. Use | for alternates: [[1916|nineteen sixteen]]." />
    <div className="inline-act">
      <button type="button" className="inkline insert-blank" onClick={() => insertBlankToken(q, wrapRef.current?.querySelector("textarea"), unverify)}><Icon name="plus" />Insert [[blank]]</button>
    </div>
    {blanks.length
      ? <p className="typed blank-preview" role="status">{`${blanks.length} ${blanks.length === 1 ? "blank" : "blanks"} ready: ${blanks.map(b => b.primary).join(", ")}`}</p>
      : <div className="inknote blank-preview" role="status">No [[blanks]] yet. Wrap at least one missing answer in [[double brackets]].</div>}
  </div>;
}
/* Plain-text quiz format:
   Q: question            A: answer | other accepted answer
   - wrong choice         * correct choice (two or more * = Select all)
   TF: True | False       A: 42 ± 2 cm (Number)      [[blank]] in Q: (Fill in blank)
   Source: …              Verified: yes          (blank line between questions) */
function quizToText(qs){
  return qs.map(q => {
    const kind = q.kind || "short";
    const lines = [`Q: ${q.prompt}`];
    if (kind === "choice") {
      (q.choices || []).map((c, j) => [c, j]).filter(([c]) => String(c).trim())
        .forEach(([c, j]) => lines.push(`${j === q.correct ? "*" : "-"} ${c}`));
    } else if (kind === "multi") {
      const set = new Set((q.correctSet || []).map(Number));
      const kept = (q.choices || []).map((c, j) => [c, j]).filter(([c]) => String(c).trim());
      if (kept.filter(([, j]) => set.has(j)).length <= 1) lines.push("Type: multi");
      kept.forEach(([c, j]) => lines.push(`${set.has(j) ? "*" : "-"} ${c}`));
    } else if (kind === "truefalse") {
      lines.push(`TF: ${q.tfCorrect === false ? "False" : "True"}`);
    } else if (kind === "number") {
      const tol = Number(q.tolerance), tolOut = Number.isFinite(tol) && tol > 0 ? tol : 0;
      const unit = String(q.unit ?? "").trim();
      lines.push(`A: ${String(q.numAnswer ?? "").trim()} ± ${tolOut}${unit ? " " + unit : ""}`);
    } else if (kind === "blank") {
      // Prompt carries [[blanks]] directly; no separate A: line needed.
    } else {
      lines.push(`A: ${q.answers}`);
    }
    if (q.explain) lines.push(`Explain: ${q.explain}`);
    if (q.source) lines.push(`Source: ${q.source}`);
    if (q.verified) lines.push("Verified: yes");
    return lines.join("\n");
  }).join("\n\n");
}
function parseNumberLine(raw){
  const m = String(raw || "").trim().match(/^([+-]?\d+(?:\.\d+)?)\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?)(?:\s+(.*))?$/);
  if (!m) return null;
  return { numAnswer: m[1], tolerance: Number(m[2]), unit: (m[3] || "").trim() };
}
function textToQuiz(text){
  const out = [], problems = [];
  text.replace(/\r/g, "").split(/\n\s*\n/).map(b => b.trim()).filter(Boolean).forEach((block, n) => {
    const q = blankQuestion(); q.choices = []; q.correctSet = [];
    let hasA = false, hasTF = false, explicitKind = "", starIdxs = [];
    block.split("\n").forEach(line => {
      const l = line.trim(); let m;
      if ((m = l.match(/^q\s*[:)]\s*(.*)$/i))) q.prompt = m[1];
      else if ((m = l.match(/^type\s*:\s*(.*)$/i))) explicitKind = m[1].trim().toLowerCase();
      else if ((m = l.match(/^tf\s*:\s*(true|t|false|f)\s*$/i))) { hasTF = true; q.tfCorrect = /^t/i.test(m[1]); }
      else if ((m = l.match(/^a\s*[:)]\s*(.*)$/i))) { q.answers = m[1]; hasA = true; }
      else if ((m = l.match(/^([*-])\s+(.*)$/))) { if (m[1] === "*") starIdxs.push(q.choices.length); q.choices.push(m[2]); }
      else if ((m = l.match(/^explain\s*:\s*(.*)$/i))) q.explain = m[1];
      else if ((m = l.match(/^source\s*:\s*(.*)$/i))) q.source = m[1];
      else if (/^verified\s*:\s*(yes|y|true|✔|✓)\s*$/i.test(l)) q.verified = true;
      else if (l) q.prompt = q.prompt ? q.prompt + " " + l : l;
    });
    const numParsed = hasA ? parseNumberLine(q.answers) : null;
    if (hasTF || explicitKind === "truefalse" || explicitKind === "tf") {
      q.kind = "truefalse";
      if (!hasTF && hasA) q.tfCorrect = !/^(false|f)$/i.test(q.answers.trim());
    } else if (q.choices.length) {
      if (starIdxs.length > 1 || explicitKind === "multi" || explicitKind === "select-all") {
        q.kind = "multi";
        q.correctSet = starIdxs;
      } else {
        q.kind = "choice";
        q.correct = starIdxs.length ? starIdxs[0] : -1;
      }
    } else if (numParsed || explicitKind === "number") {
      q.kind = "number";
      if (numParsed) { q.numAnswer = numParsed.numAnswer; q.tolerance = numParsed.tolerance; q.unit = numParsed.unit; }
      else if (hasA) { q.numAnswer = q.answers.trim(); q.tolerance = 0; q.unit = ""; }
      q.answers = "";
    } else if (!hasA && (clozeBlanks(q.prompt).length > 0 || explicitKind === "blank")) {
      q.kind = "blank";
    } else {
      q.kind = "short";
    }
    if (!q.choices.length) q.choices = ["", "", "", ""];
    if (!q.prompt) problems.push(`Question ${n+1} has no "Q:" line.`);
    if (q.kind === "short" && !hasA) problems.push(`Question ${n+1} has no "A:" answer line or choices.`);
    if (q.kind === "choice" && !starIdxs.length) problems.push(`Question ${n+1}: mark the correct choice with * instead of -.`);
    if (q.kind === "multi" && !starIdxs.length) problems.push(`Question ${n+1}: mark at least one correct choice with * instead of -.`);
    if (q.kind === "number" && (!String(q.numAnswer).trim() || !Number.isFinite(Number(q.numAnswer)))) problems.push(`Question ${n+1}: enter a valid number after "A:".`);
    if (q.kind === "blank" && !clozeBlanks(q.prompt).length) problems.push(`Question ${n+1}: wrap at least one missing answer in [[double brackets]].`);
    out.push(q);
  });
  return { questions: out, problems };
}
function QuizText({ room }){
  const [problems, setProblems] = useState([]);
  const use = () => {
    const ta = document.getElementById("quiz-text");
    const { questions, problems } = textToQuiz(ta.value);
    const trimChoices = c => JSON.stringify((c || []).filter(x => String(x).trim()));
    const same = (a, b) => {
      const ak = a.kind || "short", bk = b.kind || "short";
      if (a.prompt !== b.prompt || ak !== bk || (a.explain || "") !== (b.explain || "")) return false;
      if (ak === "choice") return a.correct === b.correct && trimChoices(a.choices) === trimChoices(b.choices);
      if (ak === "multi") return JSON.stringify(a.correctSet || []) === JSON.stringify(b.correctSet || []) && trimChoices(a.choices) === trimChoices(b.choices);
      if (ak === "truefalse") return (a.tfCorrect !== false) === (b.tfCorrect !== false);
      if (ak === "number") return String(a.numAnswer ?? "").trim() === String(b.numAnswer ?? "").trim() && Number(a.tolerance || 0) === Number(b.tolerance || 0) && String(a.unit ?? "").trim() === String(b.unit ?? "").trim();
      if (ak === "blank") return true;
      return a.answers === b.answers;
    };
    questions.forEach(q => { if (q.verified) q.verified = room.questions.some(old => old.verified && same(q, old)); });
    setProblems(problems);
    if (problems.length) { rerender(); ta.focus(); return; }
    room.questions = questions; S.quizText.delete(room); changed(); toast(`Saved ${questions.length} questions.`);
  };
  return <div>
    <details className="crib"><summary>How to type the questions</summary>
      <pre>{"One question per paragraph, with a blank line between questions.\nQuestions you add or change here come back without their seal;\npress the seal in the form view after checking them.\n\n" +
        "Q: Who wrote Democracy and Education (1916)?\nA: John Dewey | Dewey\nSource: Ch. 3, p. 45\n\nQ: Which philosophy focuses on the \"Great Books\"?\n- Essentialism\n* Perennialism\n- Existentialism\n\nQ: Dewey argued that school should mirror democratic life.\nTF: True\n\nQ: Which thinkers favored child-centered learning?\n* John Dewey\n* Maria Montessori\n- Strict Drill\n\nQ: In what year was Democracy and Education published?\nA: 1916 ± 1 CE\n\nQ: John Dewey published [[Democracy and Education]] in [[1916]].\nVerified: yes"}</pre></details>
    <div className="field"><label htmlFor="quiz-text">Questions as text</label>
      <textarea className="mono" id="quiz-text" rows={12} defaultValue={quizToText(room.questions)} spellCheck="false" onInput={e => grow(e.target)}
        aria-invalid={problems.length ? "true" : undefined} aria-describedby={problems.length ? "quiz-text-errors" : undefined} /></div>
    <div id="quiz-text-errors">{problems.length ? <div className="errors" role="alert">Please fix:<ul>{problems.map((p, i) => <li key={i}>{p}</li>)}</ul></div> : null}</div>
    <div className="actions"><button className="stamp" onClick={use}><Icon name="tick" />Use this text</button></div>
  </div>;
}
function quizTabs(room){
  const asText = S.quizText.has(room);
  return [
    { id: "items", label: "Questions", help: "Students must get every question right to open the lock. They're told how many are right, not which ones.",
      body: <>
        <div className="actions" style={{ marginTop: 0 }}>
          <button className="inkline" onClick={() => { asText ? S.quizText.delete(room) : S.quizText.add(room); rerender(); }}><Icon name={asText ? "back" : "type"} />{asText ? "Back to form view" : "Edit all questions as text"}</button></div>
        {asText ? <QuizText room={room} /> : <>
          <BlueprintBar id="adv-bp-quiz" type="quiz" list={room.questions} />
          <PasteFold id="adv-paste-quiz" noun="question" plural="questions" targetList={room.questions}
            hint="Paste rows from Excel/Sheets (Question, Tab, Answer) or Q:/A: blocks. Multiple choice uses - for choices and * for the right one."
            example={"Who wrote Democracy and Education (1916)? | John Dewey | Dewey\n\nQ: Which philosophy centers on the Great Books?\n- Essentialism\n* Perennialism"}
            parse={parseQuiz}
            previewOf={quizPreviewOf} />
          <RoomSourceBar id="adv-src-quiz" roomLabel={room.title || "this room"} items={room.questions} collapsible />
          <div className="inline-act" style={{ marginBottom: ".65rem" }}>
            <Toggle id="quiz-shuffle-choices" label="Shuffle answer choices for students" on={!!room.shuffleChoices}
              onChange={on => { room.shuffleChoices = on; changed({ immediate: true }); say(on ? "Answer choices will be shuffled for students." : "Answer choices will stay in your order."); }} />
          </div>
          <ListEditor list={room.questions} noun="Question" blank={() => blankQuestion()} item={q => {
            const kind = q.kind || "short";
            return <>
              {kind === "blank" ? null : <Field label={kind === "truefalse" ? "Statement" : "Question"} obj={q} k="prompt" type="textarea" rows={2} item={q} />}
              <Select label="Answer type" obj={q} k="kind" options={QUIZ_KIND_OPTS} fallback="short" item={q} onPick={v => seedQuestionKind(q, kind, v)} />
              {kind === "choice" ? <Choices q={q} />
                : kind === "truefalse" ? <TrueFalsePick q={q} />
                : kind === "multi" ? <MultiChoices q={q} />
                : kind === "number" ? <div className="row">
                    <Field label="Correct number" obj={q} k="numAnswer" placeholder="e.g. 1916 or 3.14" item={q} />
                    <Field label="Allowed tolerance (±)" obj={q} k="tolerance" placeholder="e.g. 0 or 0.05" hint="0 for an exact match." item={q} />
                    <Field label="Unit (optional)" obj={q} k="unit" placeholder="e.g. cm, °C, %" item={q} />
                  </div>
                : kind === "blank" ? <BlankEditor q={q} />
                : <Field label="Accepted answers" obj={q} k="answers" item={q} hint="Separate accepted spellings with | (e.g. John Dewey | Dewey). Case and accents are ignored." help="Separate different acceptable answers with |  for example  John Dewey | Dewey. Capitals, accents and punctuation are ignored." />}
              <Field label="Why that is right (optional)" obj={q} k="explain" type="textarea" rows={2} hint="Shown in the recap after students unlock the room." help="Shown in the recap after students solve the room, so they see the reason, not only the answer." />
            </>;
          }} /></>}
      </> },
    roomTextTab(room), hintsTab(room) ];
}

function cipherTabs(room){
  room.messages = room.messages || [];
  const first = (room.messages.find(m => String(m.text || "").trim()) || {}).text, shift = ER.cipherShift(room);
  return [
    { id: "items", label: "Messages", help: "Write each message in plain words, as a clue: the game puts it in code. Students turn the cipher wheel until it reads, then type the answer it points to. Every answer must be right to open the lock.",
      body: <>
        <PasteFold id="adv-paste-cipher" noun="message" plural="messages" targetList={room.messages}
          hint="Paste one message per line as Message | Answer (or copy two columns from a spreadsheet)."
          example={"This thinker said schools should be small democracies | John Dewey | Dewey"}
          parse={parseMessages}
          previewOf={m => <><b>{m.text}</b>{m.answers ? ` → ${m.answers}` : ""}</>} />
        <RoomSourceBar id="adv-src-cipher" roomLabel={room.title || "this room"} items={room.messages} collapsible />
        <ListEditor list={room.messages} noun="Message" blank={blankMessage} item={m => <>
        <Field label="Secret message (in plain words)" obj={m} k="text" type="textarea" rows={2} item={m} hint="Write the clue in plain words; the game shifts the letters automatically." placeholder="e.g. This thinker said children learn by doing." />
        <Field label="Accepted answers" obj={m} k="answers" item={m} hint="Separate accepted spellings with | (e.g. John Dewey | Dewey). Case and accents are ignored." help="The answer the message points to. Separate different acceptable answers with |  for example  John Dewey | Dewey. Capitals, accents and punctuation are ignored." />
      </>} /></> },
    { id: "wheel", label: "Wheel", help: "The wheel setting is how many places along the alphabet every letter is moved. Students don't need to know it: they turn the wheel until the messages read.",
      body: <>
        <div className="row"><Field label="Wheel setting" obj={room} k="shift" narrow help="Any whole number from 1 to 25. Only the letters A to Z move; accented letters, numbers and punctuation stay as they are." /></div>
        <p className="typed" id="cipher-sample">{first ? <>{`With the wheel set to ${shift}, students see the first message as: `}<b>{ER.caesar(first, shift)}</b></> : "Write a message, and you will see here how it looks in code."}</p>
        <div className="row"><Field label="Message for a wrong answer" obj={room} k="failMessage" placeholder="e.g. Not yet. Read the messages again." /></div>
      </> },
    roomTextTab(room), hintsTab(room) ];
}

const ORDER_PRESETS = [
  ["Earliest", "Latest"],
  ["First step", "Last step"],
  ["Smallest", "Largest"],
  ["Cause", "Effect"]
];
function orderingTabs(room){
  return [
    { id: "items", label: "Items in order", help: "List these in the right order (first at the top). Students see them shuffled. The label (like a year) is revealed after they solve it.",
      body: <>
        <div className="row">
          <Field label="Start label (optional)" obj={room} k="startLabel" placeholder="e.g. Earliest, First step, Smallest" />
          <Field label="End label (optional)" obj={room} k="endLabel" placeholder="e.g. Latest, Last step, Largest" />
        </div>
        <div className="inline-act" role="group" aria-label="Order label presets" style={{ marginBottom: ".65rem" }}>
          {ORDER_PRESETS.map(([start, end]) => {
            const on = String(room.startLabel || "").trim() === start && String(room.endLabel || "").trim() === end;
            return <button key={start} type="button" className={on ? "plate" : "stamp"} aria-pressed={on ? "true" : "false"}
              onClick={() => { pushUndoPoint(); room.startLabel = start; room.endLabel = end; changed({ immediate: true }); say(`Order labels set to ${start} to ${end}.`); }}>
              {`${start} → ${end}`}
            </button>;
          })}
        </div>
        <BlueprintBar id="adv-bp-order" type="ordering" list={room.items} />
        <PasteFold id="adv-paste-order" noun="item" plural="items" targetList={room.items}
          hint="Paste events in the right order, one per line (Event | Year or label)."
          example={"Common School Movement | 1837\nBrown v. Board of Education | 1954"}
          parse={parseOrdering}
          previewOf={it => <><b>{it.text}</b>{it.label ? ` (${it.label})` : ""}</>} />
        <RoomSourceBar id="adv-src-order" roomLabel={room.title || "this room"} items={room.items} collapsible />
        <ListEditor list={room.items} noun="Item" blank={blankOrder} item={it => <div className="row">
        <div className="grow3"><Field label="Item" obj={it} k="text" type="textarea" rows={2} item={it} /></div>
        <div className="grow1"><Field label="Label shown after solving" obj={it} k="label" item={it} hint="Revealed once solved (e.g. a year)." placeholder="e.g. 1916 (optional)" /></div></div>} /></> },
    roomTextTab(room), hintsTab(room) ];
}

function sortingTabs(room){
  room.categories = room.categories || [];
  const remove = async (c, j) => {
    const used = room.items.filter(it => it.category === j).length;
    if (used && !(await ask(`Remove category ${j+1}?`, [`“${c || "Category " + (j + 1)}” is the answer for ${used} ${used === 1 ? "item" : "items"}. They will need a new answer.`], { ok: "Remove category", danger: true }))) return;
    room.categories.splice(j, 1); room.items.forEach(it => { if (it.category === j) { it.category = -1; it.verified = false; } else if (it.category > j) it.category--; }); changed();
    document.querySelector("#panel .actions .inkline")?.focus(); say(`Category ${j+1} removed.`);
  };
  return [
    { id: "items", label: "Groups & items", body: <>
      <h3 style={{ marginTop: ".2rem" }}>Categories</h3>
      {room.categories.map((c, j) => <div className="row" key={j}><Field label={`Category ${j+1}`} obj={room.categories} k={j} />
        {room.categories.length > 2 ? <button className="inkline red" aria-label={`Remove category ${j+1}`} onClick={() => remove(c, j)}>Remove</button> : null}</div>)}
      <div className="actions">
        {room.categories.length < 5
          ? <button type="button" className="inkline" onClick={() => { room.categories.push(""); changed(); [...document.querySelectorAll("#panel .row > .field input")].filter(i => i.closest(".ledger") == null).pop()?.focus(); }}><Icon name="plus" />Add category</button>
          : <p className="typed" style={{ margin: 0 }}>Maximum of 5 categories reached. Two to four categories work best for most students.</p>}
      </div>
      <h3>Items to sort</h3>
      <BlueprintBar id="adv-bp-sort" type="sorting" list={room.items} />
      <PasteFold id="adv-paste-sort" noun="item" plural="items" targetList={room.items}
        hint="Paste one slip per line as Item | Category name (or category number, e.g. 1 or 2)."
        example={`Desks in rows facing the board | ${room.categories[0] || "Group A"}\nStudents plan a community project | ${room.categories[1] || "Group B"}`}
        parse={raw => parseSorting(raw, room.categories)}
        previewOf={it => <><b>{it.text}</b>{it.category >= 0 ? ` → ${room.categories[it.category]}` : " (pick category)"}</>} />
      <RoomSourceBar id="adv-src-sort" roomLabel={room.title || "this room"} items={room.items} collapsible />
      <ListEditor list={room.items} noun="Item" blank={blankSort} item={it => <div className="row">
        <div className="grow3"><Field label="Item" obj={it} k="text" type="textarea" rows={2} item={it} /></div>
        <div className="grow1"><Select label="Correct category" obj={it} k="category" options={room.categories.map((c, j) => [j, c || `Category ${j+1}`])} number item={it} /></div></div>} />
    </> },
    roomTextTab(room), hintsTab(room) ];
}

function reflectionTabs(room){
  const profOpts = () => room.profiles.map(p => [p.key, p.name || "(unnamed result)"]);
  return [
    { id: "items", label: "Results", help: "The result with the most matching answers is shown on the certificate.",
      body: <ListEditor list={room.profiles} noun="Result" blank={() => blankProfile()} item={p => <>
        <div className="row"><Field label="Result name" obj={p} k="name" item={p} /><Field label="Thinkers to explore" obj={p} k="who" item={p} /></div>
        <Field label="Description" obj={p} k="desc" type="textarea" rows={2} item={p} />
        <Field label="Next step" obj={p} k="next" type="textarea" rows={2} item={p} />
      </>} /> },
    { id: "questions", label: "Questions", help: "Each option counts toward one result.",
      body: <ListEditor list={room.questions} noun="Question" blank={() => ({ prompt: "", options: [{ text: "", profile: "" }, { text: "", profile: "" }], source: "", verified: false })} item={q => {
        q.options = q.options || [];
        return <>
          <Field label="Question" obj={q} k="prompt" item={q} />
          {q.options.map((o, j) => <div className="row" key={objKey(o)}>
            <div className="grow3"><Field label={`Option ${j+1}`} obj={o} k="text" item={q} /></div>
            <div className="grow1"><Select label="Counts toward" obj={o} k="profile" options={profOpts()} item={q} /></div>
            <button className="glyph red" title="Delete option" aria-label={`Delete option ${j+1}`} onClick={() => { q.options.splice(j, 1); changed(); }}><Icon name="x" /></button></div>)}
          <div className="actions"><button className="inkline" onClick={() => { q.options.push({ text: "", profile: "" }); changed(); }}><Icon name="plus" />Add option</button></div>
        </>;
      }} /> },
    { id: "result", label: "Result screen", body: <>
      <div className="row"><Field label="Result heading" obj={room} k="resultHeading" /><Field label="Button label" obj={room} k="buttonLabel" /></div>
      <Field label="Note under the result" obj={room} k="resultNote" type="textarea" rows={2} /></> },
    roomTextTab(room) ];
}

/* ===================== Pages ===================== */
export function roomMixLabel(cfg){
  if (typeof ER.roomMix === "function") {
    const m = ER.roomMix(cfg);
    if (m && m.label) return m.label;
  }
  const rooms = (cfg && cfg.rooms) || [];
  if (!rooms.length) return "No rooms yet";
  const rTypes = new Set(rooms.map(r => r.type).filter(Boolean));
  const qKinds = new Set();
  rooms.forEach(r => { if (r.type === "quiz") (r.questions || []).forEach(q => qKinds.add(q.kind || "short")); });
  const parts = [
    `${rooms.length} ${rooms.length === 1 ? "room" : "rooms"}`,
    `${rTypes.size} puzzle ${rTypes.size === 1 ? "type" : "types"}`
  ];
  if (qKinds.size) parts.push(`${qKinds.size} question ${qKinds.size === 1 ? "format" : "formats"}`);
  return parts.join(" · ");
}
function pageSettings(){
  const cfg = S.cfg; cfg.meta = cfg.meta || {}; cfg.hintRules = cfg.hintRules || { first: 1, second: 3 };
  const est = ER.estimateTime(cfg), mix = roomMixLabel(cfg);
  const curPreset = cfg.classroomPreset || (cfg.scoring?.mode === "deductions" ? "review" : cfg.defaults?.clockHidden ? "supportive" : "standard");
  const pickPreset = p => {
    pushUndoPoint();
    const res = applyClassroomPreset(cfg, p.id, { suggestHints: suggestRoomHints });
    if (!res.changed) return;
    changed({ immediate: true });
    say(res.summary);
  };
  return { key: "settings", icon: "gear", kicker: "Workshop ledger", title: "Settings", help: "Make one escape room per chapter or unit, and save each as its own file.", tabs: [
    { id: "about", label: "Particulars", body: <>
      <p className="time-badge mix-summary" id="settings-mix-summary" style={{ whiteSpace: "normal", maxWidth: "100%", margin: "0 0 .65rem" }}>
        <Icon name="clock" /><span style={{ minWidth: 0 }}>{`${est.label} · ${mix}`}</span>
      </p>
      <Field label="Escape room title" obj={cfg.meta} k="title" hint="Shown on the opening screen, the certificate, and downloaded file names." />
      <div className="row"><Field label="Course" obj={cfg.meta} k="course" placeholder="e.g. EDU 216" hint="Optional course number printed on the certificate." />
        <Field label="Completion code prefix" obj={cfg.meta} k="codePrefix" hint="Short letters or numbers placed at the start of each student's code." help="Letters or numbers. Starts each student's completion code." /></div>
      <Field label="Learning outcome shown to students" obj={cfg.meta} k="learningOutcome" type="textarea" rows={2} hint="Optional — shown on the opening screen so students see what the activity covers." />
      <h3>Classroom presets</h3>
      <p className="typed">One-click defaults for grading, hints, and the timer. Existing teacher-written hints and checked seals are never overwritten.</p>
      <div className="preset-grid" role="group" aria-label="Classroom presets">
        {CLASSROOM_PRESETS.map(p => {
          const on = curPreset === p.id;
          return <button key={p.id} type="button" id={"preset-" + p.id} className={"preset-card" + (on ? " on" : "")} aria-pressed={on ? "true" : "false"} onClick={() => pickPreset(p)}>
            <b>{p.name}{on ? " (Active)" : ""}</b>
            <span>{p.summary}</span>
          </button>;
        })}
      </div></> },
    { id: "hintrules", label: "Hint rules", help: "Hints are off unless you turn them on in a room. When they're on, students must try first: a hint stays locked until they've made this many wrong tries in that room, counted from entering the room.",
      body: <div className="row">
        <Field label="Hint 1 unlocks after … wrong tries" obj={cfg.hintRules} k="first" type="number" min={0} max={20} />
        <Field label="Hint 2 unlocks after … wrong tries" obj={cfg.hintRules} k="second" type="number" min={0} max={20} /></div> } ] };
}
function pageIntro(){
  const cfg = S.cfg; cfg.intro = cfg.intro || {};
  return { key: "intro", icon: "page", kicker: "The first screen", title: "Story & intro", help: "The first screen students see. The “How to play” box is added automatically.", tabs: [
    { id: "intro", label: "Opening", body: <><Field label="Heading" obj={cfg.intro} k="heading" />
      <Field label="Story" obj={cfg.intro} k="story" type="textarea" rows={7} help="Leave a blank line between paragraphs. Use **bold** and *italics*." /></> } ] };
}
function pageFinish(){
  const cfg = S.cfg; cfg.finish = cfg.finish || {}; cfg.scoring = cfg.scoring || { mode: "completion" };
  const deductions = cfg.scoring.mode === "deductions";
  return { key: "finish", icon: "rosette", kicker: "The way out", title: "Finish & grading", tabs: [
    { id: "cert", label: "Certificate", body: <>
      <Field label="Exit password" obj={cfg.finish} k="exitPassword" hint="Same for every student: shown on their certificate to type into your Moodle or Canvas quiz." help="The same for every student: they type it into a one-question quiz in Moodle or Canvas. If it is empty, or still the sample's on changed content, you are asked for one when you export." />
      <div className="inline-act"><button type="button" className="inkline" id="adv-pw-suggest" onClick={() => {
        cfg.finish.exitPassword = suggestFriendlyPassword([cfg.finish.exitPassword]); S.meta.pwOk = cfg.finish.exitPassword; changed(); say(`Suggested password: ${cfg.finish.exitPassword}.`);
      }}><Icon name="key" />Suggest an easy-to-type password</button></div>
      <Field label="Certificate line" obj={cfg.finish} k="certificateLine" hint="Printed right after the student's name on the certificate." help="Printed after the student's name." />
      <Field label="Instructions under the certificate" obj={cfg.finish} k="instructions" type="textarea" rows={2} /></> },
    { id: "grading", label: "Grading", help: "This is the grade sent to Moodle or Canvas by the SCORM version. The plain HTML version can't send grades; use the exit password with an LMS quiz instead.",
      body: <>
        <Select label="Grading" obj={cfg.scoring} k="mode" hint="Applies to SCORM packages. Class links and HTML files use the exit-password quiz instead." options={[["completion", "Completion: 100% for finishing"], ["deductions", "Accuracy: points off for hints and wrong tries"]]} />
        {deductions ? <div className="row">
          <Field label="Points off per hint" obj={cfg.scoring} k="hintPenalty" type="number" min={0} max={100} />
          <Field label="Points off per wrong try" obj={cfg.scoring} k="wrongPenalty" type="number" min={0} max={100} />
          <Field label="Lowest possible score" obj={cfg.scoring} k="minScore" type="number" min={0} max={100} help="What a student gets for finishing, however many hints and tries it took." /></div> : null}
      </> } ] };
}
function pairsTabs(room){
  room.pairs = room.pairs || [];
  return [
    { id: "items", label: "Pairs", help: "List each left item with its matching partner on the right. Students see the right column shuffled and connect each pair.",
      body: <>
        <BlueprintBar id="adv-bp-pairs" type="pairs" list={room.pairs} />
        <PasteFold id="adv-paste-pairs" noun="pair" plural="pairs" targetList={room.pairs}
          hint="Paste one pair per line as Left | Right (or copy two columns from Excel, Google Sheets, or Quizlet)."
          example={"Progressivism | John Dewey\nPrepared environment | Maria Montessori"}
          parse={parsePairsSafe}
          previewOf={p => <><b>{p.left || "(no left item)"}</b>{p.right ? ` ↔ ${p.right}` : ""}</>} />
        <RoomSourceBar id="adv-src-pairs" roomLabel={room.title || "this room"} items={room.pairs} collapsible />
        <div className="row">
          <Field label="Left column heading" obj={room} k="leftHeading" placeholder="e.g. Term, Cause, Equation" />
          <Field label="Right column heading" obj={room} k="rightHeading" placeholder="e.g. Match, Effect, Solution" />
        </div>
        <ListEditor list={room.pairs} noun="Pair" blank={blankPair} item={p => <div className="row">
          <div className="grow1"><Field label="Left item" obj={p} k="left" item={p} /></div>
          <div className="grow1"><Field label="Matching partner" obj={p} k="right" item={p} /></div>
        </div>} />
        <div className="row"><Field label="Message for a wrong match" obj={room} k="failMessage" placeholder="e.g. Some connections don't match yet. Check each pair again." /></div>
      </> },
    roomTextTab(room), hintsTab(room) ];
}

function PassageEditor({ room }){
  const wrapRef = useRef(null);
  const [decoyId] = useState(() => nextId("dec"));
  const [decoyRaw, setDecoyRaw] = useState(() => (room.decoys || []).join("\n"));
  room.decoys = Array.isArray(room.decoys) ? room.decoys : [];
  const joined = room.decoys.join("\n");
  if (parseDecoyList(decoyRaw).join("\n") !== joined) setDecoyRaw(joined);
  const blanks = clozeBlanks(room.passage);
  const bankOn = room.wordBank !== false;
  return <div ref={wrapRef}>
    <Field label="Manuscript text with [[blanks]]" obj={room} k="passage" type="textarea" rows={6} item={room}
      hint="Wrap each missing word or phrase in double brackets, e.g. John Dewey published [[Democracy and Education]] in [[1916]]. Use | for alternates." />
    <div className="inline-act">
      <button type="button" className="inkline insert-blank" onClick={() => insertBlankToken(room, wrapRef.current?.querySelector("textarea"), unverify, "passage")}><Icon name="plus" />Insert [[blank]]</button>
    </div>
    {blanks.length
      ? <p className="typed blank-preview" role="status">{`${blanks.length} ${blanks.length === 1 ? "blank" : "blanks"} ready: ${blanks.map(b => b.primary).join(", ")}`}</p>
      : <div className="inknote blank-preview" role="status">No [[blanks]] yet. Wrap at least one missing word in [[double brackets]].</div>}
    <div className="inline-act" style={{ marginTop: ".75rem" }}>
      <Toggle id="passage-wordbank" label="Show a clickable Word Bank for students" on={bankOn}
        onChange={on => { room.wordBank = on; unverify(room); changed({ immediate: true }); say(on ? "Word Bank switched on." : "Word Bank switched off."); }} />
    </div>
    {bankOn ? <div className="field" data-key="decoys">
      <label htmlFor={decoyId}>Extra distractor words (optional, one per line or comma-separated)</label>
      <div className="fhint" id={decoyId + "-h"}>Added to the Word Bank as extra choices that do not fit any blank.</div>
      <textarea id={decoyId} rows={2} value={decoyRaw} aria-describedby={decoyId + "-h"} placeholder="e.g. Behaviorism, Scholasticism"
        onChange={e => { const v = e.target.value; setDecoyRaw(v); room.decoys = parseDecoyList(v); grow(e.target); unverify(room); changed(); }} />
    </div> : null}
    <VerifyRow item={room} name="Manuscript" />
    <div className="row"><Field label="Message for a wrong answer" obj={room} k="failMessage" placeholder="e.g. Some blanks need another look." /></div>
  </div>;
}
function passageTabs(room){
  return [
    { id: "items", label: "Manuscript", help: "Write a paragraph or primary source with [[missing words]] in double brackets. Students fill every blank—either by choosing from a Word Bank or typing.",
      body: <PassageEditor key={objKey(room)} room={room} /> },
    roomTextTab(room), hintsTab(room) ];
}

function pageRoom(r){
  const room = S.cfg.rooms[r]; const t = TYPES[room.type];
  const make = { matching: matchingTabs, quiz: quizTabs, ordering: orderingTabs, sorting: sortingTabs, reflection: reflectionTabs, cipher: cipherTabs, pairs: pairsTabs, passage: passageTabs }[room.type];
  return { key: room, room, r, icon: t ? t.icon : "door", kicker: `Room ${r+1} · ${t ? t.name : room.type}`, title: room.title || "Untitled", help: t ? t.desc : "",
    tabs: make ? make(room).filter(Boolean) : [{ id: "none", label: "Room", body: <p className="typed">This room type can't be edited here.</p> }] };
}
function a11yGo(n){ const key = typeof n.page === "number" ? S.cfg.rooms[n.page] : n.page; if (key != null && n.tab) S.tabOf.set(key, n.tab); choose(n.page); }
function pageA11y(){
  const notes = a11yCheck(S.cfg), groups = a11yGroups(notes);
  const fixable = notes.filter(canAutoFix);
  const fixOne = note => {
    pushUndoPoint();
    const res = autoFixA11yNote(S.cfg, note);
    if (!res.changed) { say(res.summary); return; }
    changed({ immediate: true });
    say(res.summary);
  };
  const fixAll = () => {
    pushUndoPoint();
    let fixed = 0;
    for (let pass = 0; pass < 3; pass++) {
      const batch = a11yCheck(S.cfg).filter(canAutoFix);
      if (!batch.length) break;
      let any = false;
      for (const n of batch) {
        const res = autoFixA11yNote(S.cfg, n);
        if (res.changed) { fixed++; any = true; }
      }
      if (!any) break;
    }
    if (!fixed) { say("No safe wording notes needed changing."); return; }
    changed({ immediate: true });
    say(`Fixed ${fixed} ${fixed === 1 ? "note" : "notes"}. Review the updated text and re-check any edited items.`);
  };
  return { key: "a11y", icon: "eye", kicker: "Before you publish", title: "Accessibility check",
    help: "This reads what you wrote and points out things that often shut students out: directions that depend on colour or position, very long locks, missing instructions, heavy reading. It can't judge everything, and it never blocks you.",
    tabs: [ { id: "notes", label: "Notes", body: <>
        <p className="typed" id="a11y-summary">{notes.length
          ? `${notes.length} ${notes.length === 1 ? "note" : "notes"} on what you have written. These are advice, not errors: nothing here stops you previewing or exporting.`
          : "Nothing flagged in what you have written. This check only looks for common problems, so the By hand tab is still worth a read."}</p>
        {fixable.length >= 2 ? <div className="inline-act"><button type="button" className="stamp" id="a11y-fix-all" onClick={fixAll}><Icon name="spark" />{`Fix all ${fixable.length} safe wording notes`}</button></div> : null}
        {[...groups].map(([title, items]) => <Fragment key={title}><h3>{title}</h3><ul className="notes">{items.map((n, i) => <li key={i} data-rule={n.rule}>
          <div className="inline-act" style={{ margin: 0 }}>
            <button type="button" className="inkline where" onClick={() => a11yGo(n)}><Icon name="right" />{n.where.replace(/^Room \d+ · /, "")}</button>
            {canAutoFix(n) ? <button type="button" className="inkline a11y-fix" onClick={() => fixOne(n)}><Icon name="spark" />{n.rule === "look-alike" ? "Fix characters" : "Fix wording"}<span className="sr">{` (${n.where})`}</span></button> : null}
          </div>
          <p>{n.quote ? <span className="quote">{`“${n.quote}” `}</span> : null}{n.text}</p></li>)}</ul></Fragment>)}
      </> },
      { id: "byhand", label: "By hand", help: "Things no automatic check can see.", body: <><p className="typed">Worth a look before you share the game:</p><ul className="plain">{A11Y_BY_HAND.map((x, i) => <li key={i}>{x}</li>)}</ul></> } ] };
}
export const PAGES = { settings: pageSettings, intro: pageIntro, finish: pageFinish, a11y: pageA11y };
export const pageFor = sel => typeof sel === "number" ? pageRoom(sel) : PAGES[sel]();
export function roomStatus(r){ const items = ER.reviewItems({ rooms: [S.cfg.rooms[r]] }); const left = items.filter(x => x.item.verified !== true).length; return { left, total: items.length }; }
