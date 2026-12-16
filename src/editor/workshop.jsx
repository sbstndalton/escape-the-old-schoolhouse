/* Advanced mode ("the Curator's workshop"): the top rail, the cabinet of drawers, and the page on the blotter. */
import { useState, useRef, useEffect, useLayoutEffect } from "react";
import { Tabs, TabsList, TabsTab, TabsPanel } from "@ui-sdk/react/tabs";
import { Collapsible, CollapsibleTrigger, CollapsiblePanel } from "@ui-sdk/react/collapsible";
import { S, ER, SAMPLE, clone, load, changed, pushUndoPoint, undo, redo, canUndo, canRedo, rerender, say, saveWords, download, gameHtml, slug, backedUp, prefSet, PREF, contrastOn, readableOn, applyDisplay,
  sampleUnchecked, isHttp } from "./store.js";
import { Icon, Tip, Toggle } from "./controls.jsx";
import { ask, tell, toast, overlay, closeFolder, modalOpen, modalClose, modals, openDialog } from "./layers.jsx";
import { a11yCheck } from "./check.js";
import { searchEscapeRoom, nextUncheckedLocation } from "./classroom.js";
import { StudyGuideImporter } from "./automate.jsx";
import { lmsAssignmentText, moodleGiftQuiz } from "./sheets.js";
import { TYPES, pageFor, roomStatus, roomMixLabel } from "./rooms.jsx";
import { DISCIPLINE_TAGS, listTemplates, buildTemplateRoom } from "./templates.js";
import { ROOM_KIND } from "./words.js";
import { backup, blankConfig, startEscapeRoom, openPreview, openAnswerSheet, openPaperPacket, readyToDownload, makeClassLink, linkFresh, copyText, LinkNotes, askA11y } from "./actions.jsx";
import { wizGo, hashFor, guideLink } from "./wizard.jsx";

/* ---------- the save line: where the work is (the cabinet's foot, and the guided steps' top bar) ---------- */
export function SaveStatus({ id, cls }){
  const [a, b] = saveWords(), fresh = !S.stored && !S.meta.failed;
  const was = useRef(fresh), had = useRef(null);
  had.current = document.activeElement && document.activeElement.id;
  useLayoutEffect(() => {        // the button that had the keyboard is swapped for the other one: the keyboard follows
    if (was.current !== fresh && (had.current === id + (fresh ? "-backup" : "-open"))) document.getElementById(id + (fresh ? "-open" : "-backup"))?.focus();
    was.current = fresh;
  });
  return <div className={cls} id={id}>
    <p className="line" id={id + "-line"}><span>{a}</span> <span>{b}</span></p>
    <button type="button" className="cut" id={id + "-open"} hidden={!fresh} onClick={() => document.getElementById("file").click()}><Icon name="folder" />Open your saved file</button>
    <button type="button" className="cut" id={id + "-backup"} hidden={fresh} onClick={backup}><Icon name="save" />Download a backup</button>
    <Tip text="Your work is saved in this browser, on this computer only, as you type. Another browser or computer won't have it, and clearing your browsing history removes it. A backup is one file you keep: it plays as the game in any browser, and you can open it here to keep working." about="saving" />
  </div>;
}

/* ---------- choosing a drawer ---------- */
export function choose(key){
  S.sel = key; closeCabinet(); rerender();
  const m = document.getElementById("main"); m.scrollTop = 0; if (getComputedStyle(m).overflowY === "visible") scrollTo(0, 0);
  document.getElementById("page-title").focus({ preventScroll: true });      // the new page's heading is read out
}

/* ---------- phone: the cabinet slides out from the brass handle ----------
   While it is out it is a dialog: the bench behind it is inert, Tab stays in the cabinet, and Esc, the Close button,
   the dark bench, or choosing a drawer puts it away. */
let cabModal = null;
export function openCabinet(){
  S.cabOpen = true; rerender();
  cabModal = modalOpen(document.getElementById("nav"), () => closeCabinet(true), document.getElementById("cabinet-handle"));
  (document.querySelector("#nav .item.sel .pull") || document.querySelector("#nav .pull")).focus();
}
export function closeCabinet(focusHandle){
  if (!S.cabOpen) return;
  S.cabOpen = false; S.addOpen = false; rerender();
  if (cabModal) { modalClose(cabModal, false); cabModal = null; }
  if (focusHandle) document.getElementById("cabinet-handle").focus();
}
export const benchMq = matchMedia("(max-width:51.25em)");
benchMq.addEventListener && benchMq.addEventListener("change", () => { closeCabinet(false); closeTools(); });
/* The file list behind the three dots (phones): a disclosure. Opening it moves to its first entry; Esc or leaving closes it. */
export const closeTools = () => { if (S.toolsOpen) { S.toolsOpen = false; rerender(); } };
document.addEventListener("pointerdown", e => { if (S.toolsOpen && !e.target.closest("#tools,#btn-more")) closeTools(); });
/* Esc: the add-a-room list first, then the top layer that is not ui-sdk's (the cabinet, the accessibility prompt), then the file list. */
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || e.defaultPrevented || openDialog() || document.querySelector(".pop:not([hidden])")) return;
  if (S.addOpen) { S.addOpen = false; rerender(); document.getElementById("add-room").focus(); e.preventDefault(); return; }
  const top = modals[modals.length - 1];
  if (top) { e.preventDefault(); top.onEsc(); return; }
  if (S.toolsOpen) { closeTools(); document.getElementById("btn-more").focus(); }
});

/* ---------- the top rail ---------- */
function exportFolder(){
  const notes = a11yCheck(S.cfg).length;
  const est = ER.estimateTime(S.cfg), mix = roomMixLabel(S.cfg);
  overlay({ title: "Export", body: L => <div className="sheet">
    <h2>Export for students</h2>
    <p className="time-badge mix-summary" id="export-mix-summary" style={{ whiteSpace: "normal", maxWidth: "100%", margin: ".25rem 0 .4rem" }}>
      <Icon name="clock" /><span style={{ minWidth: 0 }}>{`${est.label} · ${mix}`}</span>
    </p>
    <div className="slips">
      <div className="slip"><div className="to">To: anywhere, as a link</div><h3>Class link<Tip text="The whole escape room, packed into one web address. Paste it into Moodle, Canvas, Google Classroom or an email; students click it and play. Nothing is uploaded. If you change the escape room, copy a new link: the old one keeps the old version. The link also opens again in this editor." about="Class link" /></h3>
        <button id="export-link" className="stamp" onClick={async e => {
          const btn = e.currentTarget, url = await makeClassLink(); if (!url) return;
          L.link = url; rerender();
          copyText(url, btn, "The class link");      // "Copied." is written beside the button and announced (no toast: it would cover the buttons below)
        }}><Icon name="link" />Copy class link</button><span className="done" />
        <div id="export-link-box" className="linkbox" hidden={!L.link}>{L.link ? <>
          <label className="lbl" htmlFor="export-link-text">Your class link</label>
          <textarea id="export-link-text" className="wlink" readOnly rows={3} spellCheck="false" value={L.link} onFocus={ev => ev.target.select()} />
          <LinkNotes url={L.link} pre="export" /></> : null}</div></div>
      <div className="slip"><div className="to">To: Moodle or Canvas gradebook</div><h3>SCORM package<Tip text="Moodle: Add an activity → SCORM package. Canvas: SCORM tool. Upload the zip without unzipping it." about="SCORM package" /></h3>
        <button id="export-scorm" className="stamp" onClick={async () => { if (await readyToDownload()) { download(`${slug()}-SCORM.zip`, ER.scorm(gameHtml(), S.cfg.meta.title), "application/zip"); toast("SCORM package downloaded."); } }}><Icon name="save" />Download SCORM .zip</button></div>
      <div className="slip"><div className="to">To: anywhere, as one file</div><h3>Web page<Tip text="Double-click it, upload it as a Moodle or Canvas file, or put it on a website. Pair it with the exit password and an LMS quiz for credit. You can also reopen this file in the editor later." about="Web page" /></h3>
        <button id="export-html" className="stamp" onClick={async () => { if (await readyToDownload()) { download(`${slug()}.html`, gameHtml(), "text/html"); backedUp(); toast("Game file downloaded. It is also your backup: open it here to keep working."); } }}><Icon name="save" />Download game .html</button></div>
    </div>
    <section className="lms-pack" aria-labelledby="export-lms-h">
      <h3 id="export-lms-h">Classroom shortcuts</h3>
      <p className="typed">Copy ready-made student instructions for Canvas, Moodle, or Google Classroom, download a one-question Moodle GIFT quiz, or print an offline student paper packet.</p>
      <div className="copy">
        <button type="button" className="stamp" id="copy-lms-post" onClick={e => copyText(lmsAssignmentText({ linkUrl: L.link || (linkFresh() ? S.meta.link.url : "") }), e.currentTarget, "The LMS student post")}><Icon name="copy" />Copy LMS student post</button>
        <button type="button" className="stamp" id="download-gift" onClick={async () => { if (await readyToDownload("gift")) { download(`${slug()}-exit-quiz.gift.txt`, moodleGiftQuiz(), "text/plain;charset=utf-8"); toast("Moodle GIFT quiz downloaded. Import it in your Moodle Question bank."); } }}><Icon name="save" />Download Moodle GIFT quiz (.txt)</button>
        <button type="button" className="stamp" id="btn-paper-packet" onClick={openPaperPacket}><Icon name="print" />Print paper packet (no answers)</button>
        <span className="done" />
      </div>
    </section>
    <p className="typed" id="export-a11y">{notes ? `The accessibility check has ${notes} ${notes === 1 ? "note" : "notes"} on what you wrote. ` : "The accessibility check has nothing to flag. "}
      {notes ? <button className="inkline" onClick={() => { closeFolder(); setTimeout(() => choose("a11y")); }}>Read the notes</button> : null}</p>
  </div> });
}
function newFolder(){
  const start = async (next, said) => { await startEscapeRoom(next, false); closeFolder(); rerender(); toast(said); setTimeout(() => document.getElementById("page-title").focus()); };
  overlay({ title: "New", body: () => <div className="sheet">
    <h2>Start a new escape room</h2>
    <p className="typed" id="new-warning">The escape room you have open now stays in this browser. To go back to it, choose Guided steps, then “Your escape rooms”.</p>
    <div className="actions">
      <button className="stamp" id="new-blank" aria-describedby="new-warning" onClick={() => start(blankConfig(), "Started a blank escape room.")}>Blank (one question room)</button>
      <button className="stamp" id="new-sample" aria-describedby="new-warning" onClick={() => start(clone(SAMPLE), "Loaded the sample escape room.")}>Copy of the sample (Old Schoolhouse)</button>
    </div></div> });
}
async function openFile(e){
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const text = await f.text();
    const raw = /\.html?$/i.test(f.name) ? ER.configFromHtml(text) : JSON.parse(text);
    if (!raw || !Array.isArray(raw.rooms)) throw new Error("This file doesn't contain an escape room.");
    const next = ER.cleanConfig(raw);
    if (!(await ask(`Open “${next.meta?.title || f.name}”?`, ["It is added to the escape rooms in this browser. The one you have open now stays there too."], { ok: "Open it", cancel: "Keep what I have" }))) return;
    await startEscapeRoom(next, true); toast("Opened " + f.name);
    if (S.mode === "wizard") wizGo(hashFor("hub")); else { rerender(); document.getElementById("page-title").focus(); }
  } catch (err) { tell("That file couldn't be opened", [err.message, "Choose a project file (.json) saved from this editor, or a game file (.html) exported from it."]); }
}
function FindSheet(){
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const inputRef = useRef(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);
  const a11yNotes = filter === "a11y" ? a11yCheck(S.cfg) : [];
  const { matches, total } = searchEscapeRoom(S.cfg, { query, filter, a11yNotes });
  const jump = m => {
    const target = typeof m.page === "number" ? S.cfg.rooms[m.page] : m.page;
    const tab = m.tab === "profiles" ? "items" : m.tab;
    if (target != null && tab) S.tabOf.set(target, tab);
    closeFolder();
    choose(m.page);
    setTimeout(() => document.getElementById("page-title")?.focus({ preventScroll: true }));
    say(`Opened ${m.where}.`);
  };
  const filters = [["all", "All"], ["unchecked", "Unchecked"], ["a11y", "Accessibility notes"]];
  return <div className="sheet" style={{ overflow: "auto", flex: 1, minHeight: 0 }}>
    <h2>Find in this escape room</h2>
    <div className="find-bar">
      <label htmlFor="find-query" className="sr">Search escape room</label>
      <input ref={inputRef} id="find-query" type="search" value={query} autoComplete="off"
        placeholder="Search titles, clues, questions, answers, or sources…"
        onChange={e => setQuery(e.target.value)} />
      <span className="find-count" role="status" aria-live="polite">{total === 1 ? "1 match" : `${total} matches`}</span>
    </div>
    <div className="inline-act" role="group" aria-label="Filter results" style={{ marginTop: ".35rem", marginBottom: ".65rem" }}>
      {filters.map(([k, lbl]) => <button key={k} type="button" id={"find-filter-" + k} className={filter === k ? "plate" : "stamp"}
        aria-pressed={filter === k ? "true" : "false"} onClick={() => setFilter(k)}>{lbl}</button>)}
    </div>
    {matches.length ? <ul className="wlist find-results" aria-label="Search results">{matches.map(m => <li key={m.id} style={{ padding: ".45rem 0" }}>
      <button type="button" className="inkline" style={{ textAlign: "left", whiteSpace: "normal", display: "inline-flex", flexWrap: "wrap", gap: ".25rem .45rem" }} onClick={() => jump(m)}>
        <Icon name="right" /><b>{m.where}</b>
        {m.verified === false ? <span className="rpill">Unchecked</span> : m.verified === true ? <span className="rpill ok">Checked</span> : null}
      </button>
      {m.excerpt ? <p className="typed" style={{ margin: ".18rem 0 0 1.4rem", fontSize: ".9rem" }}>{m.excerpt}</p> : null}
    </li>)}</ul>
      : <p className="typed" id="find-empty">No matching items found.</p>}
  </div>;
}
export function findFolder(){
  overlay({ title: "Find in this escape room", wide: true, body: () => <FindSheet /> });
}
export function TemplateGallery({ onPick }){
  const [tag, setTag] = useState("All");
  const list = listTemplates({ discipline: tag === "All" ? null : tag });
  return <>
    <p className="typed">Every starter template is a blank structure — zero pre-filled facts. All items start unchecked.</p>
    <div className="tpl-tags" role="group" aria-label="Filter templates by subject">
      {["All", ...DISCIPLINE_TAGS].map(d => {
        const on = tag === d;
        return <button key={d} type="button" className={"tpl-tag" + (on ? " on" : "")} aria-pressed={on ? "true" : "false"}
          onClick={() => { setTag(d); say(`Showing ${d === "All" ? "all" : d} starter templates.`); }}>{d}</button>;
      })}
    </div>
    <div className="tpl-grid">
      {list.map(t => <article key={t.id} className="tpl-card">
        <span className="tpl-meta">{`${ROOM_KIND[t.roomType] || t.roomType}${t.slotSummary ? ` · ${t.slotSummary}` : ""}`}</span>
        <b>{t.name}</b>
        <p>{t.desc}</p>
        <div className="tpl-tags" aria-label="Subjects">
          {t.disciplines.map(d => <span key={d} className="tpl-tag">{d}</span>)}
        </div>
        <button type="button" className="stamp" data-template={t.id} onClick={() => onPick(t)}>
          <Icon name="plus" />Add this room<span className="sr">{`: ${t.name}`}</span>
        </button>
      </article>)}
    </div>
  </>;
}
export function templateGalleryFolder(){
  const pick = t => {
    const built = buildTemplateRoom(t.id);
    if (!built) return;
    pushUndoPoint();
    for (const listKey of ["cards", "questions", "items", "messages", "profiles", "pairs"]) {
      if (Array.isArray(built[listKey])) built[listKey].forEach(it => { if (it && typeof it === "object") it.verified = false; });
    }
    if ("verified" in built) built.verified = false;
    if (ER.HINT_ROOMS.includes(built.type) && (!Array.isArray(built.hints) || built.hints.length < 2)) {
      built.hints = Array.isArray(built.hints) ? built.hints.slice(0, 2) : [];
      while (built.hints.length < 2) built.hints.push("");
    }
    ER.reviewItems({ rooms: [built] }).forEach(x => { x.item.verified = false; });
    S.cfg.rooms.push(built);
    changed({ immediate: true });
    closeFolder();
    choose(S.cfg.rooms.length - 1);
    setTimeout(() => document.getElementById("page-title")?.focus({ preventScroll: true }));
    say(`Added ${t.name}. Every item starts unchecked.`);
  };
  overlay({
    title: "Starter room templates",
    wide: true,
    body: () => <div className="sheet" style={{ overflow: "auto", flex: 1, minHeight: 0 }}>
      <h2>Starter room templates</h2>
      <TemplateGallery onPick={pick} />
    </div>
  });
}
function studyGuideFolder(){
  const onImport = rooms => {
    if (!Array.isArray(rooms) || !rooms.length) return;
    pushUndoPoint();
    const firstIdx = S.cfg.rooms.length;
    const clean = rooms.map(r => {
      const copy = clone(r);
      for (const listKey of ["cards", "questions", "items", "messages", "profiles", "pairs"]) {
        if (Array.isArray(copy[listKey])) copy[listKey].forEach(it => { if (it && typeof it === "object") it.verified = false; });
      }
      if ("verified" in copy) copy.verified = false;
      ER.reviewItems({ rooms: [copy] }).forEach(x => { x.item.verified = false; });
      return copy;
    });
    S.cfg.rooms.push(...clean);
    changed({ immediate: true });
    closeFolder();
    choose(firstIdx);
    setTimeout(() => document.getElementById("page-title")?.focus({ preventScroll: true }));
    say(`Added ${clean.length} ${clean.length === 1 ? "room" : "rooms"} from your notes. Every item starts unchecked.`);
  };
  overlay({
    title: "Build rooms from a study guide",
    wide: true,
    body: () => <div className="sheet" style={{ overflow: "auto", flex: 1, minHeight: 0 }}>
      <h2>Build rooms from a study guide</h2>
      <StudyGuideImporter id="adv-sg" onImport={onImport} />
    </div>
  });
}
function Header(){
  const st = ER.reviewStatus(S.cfg);
  const tool = (id, ic, label, onClick, title, disabled) => <button type="button" className="cut" id={id} title={title} disabled={disabled} onClick={() => { closeTools(); onClick(); }}><Icon name={ic} />{label}</button>;
  const doUndo = () => { if (!undo()) return; if (!canUndo() && canRedo()) document.getElementById("btn-redo")?.focus(); };
  const doRedo = () => { if (!redo()) return; if (!canRedo() && canUndo()) document.getElementById("btn-undo")?.focus(); };
  return <header>
    <button id="cabinet-handle" aria-controls="nav" aria-expanded={String(S.cabOpen)} aria-haspopup="dialog" aria-label="Rooms: open the cabinet of rooms"
      onClick={() => S.cabOpen ? closeCabinet(true) : openCabinet()}>Rooms</button>
    <h1>The Curator’s Workshop <span className="sr">(escape room editor)</span></h1>
    <p className="plate meter" id="meter" title="Items you have checked against your sources"><b>{st.verified}</b> / <b>{st.total}</b> <span className="w">checked</span></p>
    <span className="spacer" />
    <div className={"tools" + (S.toolsOpen ? " open" : "")} id="tools"
      onBlur={e => { if (S.toolsOpen && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget.id !== "btn-more") closeTools(); }}>
      {tool("btn-undo", "undo", "Undo", doUndo, "Undo last change (Ctrl+Z)", !canUndo())}
      {tool("btn-redo", "redo", "Redo", doRedo, "Redo change (Ctrl+Shift+Z)", !canRedo())}
      {tool("btn-new", "page", "New…", newFolder)}
      {tool("btn-find", "search", "Find…", findFolder, "Find in this escape room (Ctrl+K)")}
      {tool("btn-open", "folder", "Open…", () => document.getElementById("file").click())}
      {tool("btn-save", "save", "Save project", () => { download(`${slug()}-project.json`, JSON.stringify(S.cfg, null, 2), "application/json"); toast("Project saved. Open it again with Open…"); })}
      {tool("btn-review", "sheet", "Answer sheet", openAnswerSheet, "Every room with its answers, for checking against your sources")}
      {tool("btn-guided", "back", "Guided steps", () => wizGo(hashFor(S.stored ? "hub" : "welcome")), "Back to the guided steps and the list of what is left to do")}
    </div>
    <div className="run">
      <button className="plate" id="btn-preview" title="Preview as student" onClick={() => openPreview(typeof S.sel === "number" ? S.sel + 1 : 0)}><Icon name="play" /><span className="w">Preview as student</span></button>
      <button className="plate" id="btn-export" title="Export" onClick={exportFolder}><Icon name="export" /><span className="w">Export</span></button>
      <button id="btn-more" aria-controls="tools" aria-expanded={String(S.toolsOpen)} aria-label="File: undo, redo, new, open, save, answer sheet"
        onClick={() => { S.toolsOpen = !S.toolsOpen; rerender(); if (S.toolsOpen) document.querySelector("#tools button:not(:disabled)")?.focus(); }}><Icon name="more" /></button>
    </div>
    <input type="file" id="file" accept=".json,.html,.htm" hidden aria-label="Open a project or an exported game" onChange={openFile} />
  </header>;
}

/* ---------- the cabinet ---------- */
function Drawer({ k, ic, label, mark, acts }){
  const on = S.sel === k;
  return <div className={"item" + (on ? " sel" : "")} onClick={e => { if (!e.target.closest(".acts")) choose(k); }}>
    <button className="pull" aria-current={on ? "page" : undefined}><span className="holder"><Icon name={ic} /><span className="t">{label}</span>{mark || null}</span></button>
    {acts || <span className="knob" aria-hidden="true" />}
  </div>;
}
function importRoomFolder(){
  const sources = [];
  const others = [...(S.lib.list || [])].filter(e => e.id !== S.curId).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  for (const e of others) {
    const c = load(e.id);
    if (c && Array.isArray(c.rooms) && c.rooms.length) {
      sources.push({ key: "lib:" + e.id, title: c.meta?.title || e.title || "Untitled", kind: "Saved in this browser", rooms: c.rooms });
    }
  }
  if (Array.isArray(SAMPLE.rooms) && SAMPLE.rooms.length) {
    sources.push({ key: "sample", title: SAMPLE.meta?.title || "Escape the Old Schoolhouse", kind: "Built-in sample", rooms: SAMPLE.rooms });
  }
  const copyIn = orig => {
    if (!orig) return;
    pushUndoPoint();
    const copy = clone(orig);
    for (const listKey of ["cards", "questions", "items", "messages", "profiles", "pairs"]) {
      if (Array.isArray(copy[listKey])) copy[listKey].forEach(it => { if (it && typeof it === "object") it.verified = false; });
    }
    if ("verified" in copy) copy.verified = false;
    ER.reviewItems({ rooms: [copy] }).forEach(x => { x.item.verified = false; });
    S.cfg.rooms.push(copy);
    changed({ immediate: true });
    closeFolder();
    choose(S.cfg.rooms.length - 1);
    setTimeout(() => document.getElementById("page-title")?.focus({ preventScroll: true }));
    say(`Copied ${copy.title || "Untitled"}. Every item starts unchecked.`);
  };
  overlay({
    title: "Copy a room",
    body: () => <div className="sheet">
      <h2>Copy a room from another escape room</h2>
      <p className="typed">Pick a room below to add a copy to this escape room. Every copied item starts unchecked so you can verify it for this class.</p>
      {sources.map(src => <section key={src.key} style={{ marginTop: "1rem", paddingTop: ".8rem", borderTop: "1px solid var(--rule)" }}>
        <h3 style={{ margin: "0 0 .45rem", fontSize: "1.02rem" }}>{src.title} <span style={{ fontWeight: 400, fontSize: ".88rem", color: "var(--ink-2)" }}>({src.kind})</span></h3>
        <ul className="wlist" style={{ marginTop: ".35rem" }}>{src.rooms.map((rm, idx) => {
          const t = TYPES[rm.type], count = ER.reviewItems({ rooms: [rm] }).length;
          return <li key={idx} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: ".45rem .85rem", padding: ".55rem 0" }}>
            <div><b>{rm.title || "Untitled"}</b> <span className="kind">({t ? t.name : rm.type}{count ? ` · ${count} ${count === 1 ? "item" : "items"}` : ""})</span></div>
            <button type="button" className="stamp" data-import-room={`${src.key}:${idx}`} onClick={() => copyIn(rm)}><Icon name="copy" />Copy room<span className="sr">{`: ${rm.title || "Untitled"} from ${src.title}`}</span></button>
          </li>;
        })}</ul>
      </section>)}
    </div>
  });
}
function Cabinet(){
  const cfg = S.cfg, notes = a11yCheck(cfg).length, est = ER.estimateTime(cfg), reviewSt = ER.reviewStatus(cfg);
  const moveUp = r => { pushUndoPoint(); [cfg.rooms[r-1], cfg.rooms[r]] = [cfg.rooms[r], cfg.rooms[r-1]]; if (S.sel === r) S.sel = r - 1; else if (S.sel === r - 1) S.sel = r; changed({ immediate: true });
    const b = document.querySelector(`#nav [aria-label="Move room ${r} up"]`); (b && !b.disabled ? b : document.querySelectorAll("#nav .item .pull")[r + 1])?.focus(); say(`Room ${r+1} moved up. It is now room ${r}.`); };
  const del = async (room, r) => {
    if (!(await ask(`Delete room ${r+1}?`, [`“${room.title || "Untitled"}” and everything in it will be removed.`, "You can undo this with Undo."], { ok: "Delete room", danger: true }))) return;
    pushUndoPoint(); cfg.rooms.splice(r, 1); S.sel = "settings"; changed({ immediate: true });
    (S.cabOpen ? document.getElementById("add-room") : document.getElementById("page-title")).focus(); say(`Room ${r+1} deleted.`);
  };
  const jumpUnchecked = () => {
    const loc = nextUncheckedLocation(S.cfg, S.sel);
    if (!loc) { say("Every item is checked."); return; }
    const targetRoom = S.cfg.rooms[loc.roomIndex];
    if (targetRoom) S.tabOf.set(targetRoom, "items");
    choose(loc.roomIndex);
    say(`Room ${loc.roomIndex + 1}: ${loc.roomTitle} has ${loc.uncheckedCount} unchecked ${loc.uncheckedCount === 1 ? "item" : "items"}.`);
  };
  return <nav id="nav" aria-label="Cabinet of rooms"><div id="cab" {...(S.cabOpen ? { role: "dialog", "aria-modal": "true", "aria-label": "Cabinet of rooms" } : {})}>
    <button id="cabinet-close" className="cut" onClick={() => closeCabinet(true)}><Icon name="x" />Close the cabinet</button>
    <Drawer k="settings" ic="gear" label="Settings" /><Drawer k="intro" ic="page" label="Story & intro" />
    <h2 className="bay">Rooms</h2>
    <p className="time-badge" id="adv-time-badge" style={{ whiteSpace: "normal", maxWidth: "100%", margin: ".25rem 0 .2rem" }}><Icon name="clock" /><span style={{ minWidth: 0 }}>{`${est.label} (${est.pacing})`}</span></p>
    {reviewSt.unverified > 0 ? <button type="button" className="stamp" id="btn-next-unchecked" style={{ whiteSpace: "normal", width: "100%", justifyContent: "center", fontSize: ".88rem", padding: ".26rem .65rem", margin: ".05rem 0 .25rem" }} onClick={jumpUnchecked}><Icon name="right" />Next unchecked room</button> : null}
    {cfg.rooms.map((room, r) => {
      const st = roomStatus(r);
      const mark = st.total ? <span className={"mark" + (st.left ? "" : " ok")} title={`${st.total - st.left} of ${st.total} checked`}>
        {st.left ? <><span aria-hidden="true">{`${st.total - st.left}/${st.total}`}</span><span className="sr">{` ${st.left} to check`}</span></> : <><Icon name="tick" /><span className="sr"> all checked</span></>}</span> : null;
      return <Drawer key={r} k={r} ic={TYPES[room.type]?.icon || "door"} label={`${r+1}. ${room.title || "Untitled"}`} mark={mark} acts={<span className="acts">
        <button className="stud" title="Move up" aria-label={`Move room ${r+1} up`} disabled={r === 0} onClick={() => moveUp(r)}><Icon name="up" /></button>
        <button className="stud" title="Delete room" aria-label={`Delete room ${r+1}: ${room.title || "Untitled"}`} onClick={() => del(room, r)}><Icon name="x" /></button></span>} />;
    })}
    <button id="add-room" aria-expanded={String(S.addOpen)} aria-controls={S.addOpen ? "add-menu" : undefined} onClick={() => {
      S.addOpen = !S.addOpen; rerender();
      if (S.addOpen) { document.getElementById("add-menu").scrollIntoView({ block: "nearest" }); document.querySelector("#add-menu button").focus(); } else document.getElementById("add-room").focus(); }}><Icon name="plus" />Add a room</button>
    {S.addOpen ? <div className="addmenu" id="add-menu" role="group" aria-label="Kinds of room">{Object.entries(TYPES).map(([k, t]) =>
      <button key={k} data-type={k} onClick={() => { pushUndoPoint(); S.addOpen = false; cfg.rooms.push(t.blank()); changed({ immediate: true }); choose(cfg.rooms.length - 1); say(`Room ${cfg.rooms.length} added: ${t.name}.`); }}><Icon name={t.icon} /><b>{t.name}</b><span>{t.desc}</span></button>)}
      <button type="button" id="btn-templates" onClick={() => { S.addOpen = false; closeCabinet(false); rerender(); templateGalleryFolder(); }}><Icon name="library" /><b>Choose from starter templates…</b><span>Pick a blank room layout by subject (STEM, Science Lab, Humanities, Languages, History, Exit Tickets).</span></button>
      <button type="button" id="btn-import-room" onClick={() => { S.addOpen = false; closeCabinet(false); rerender(); importRoomFolder(); }}><Icon name="library" /><b>Copy a room from another escape room…</b><span>Reuse a room from your saved escape rooms or the sample. Every copied item starts unchecked.</span></button>
      <button type="button" id="btn-study-guide" onClick={() => { S.addOpen = false; closeCabinet(false); rerender(); studyGuideFolder(); }}><Icon name="type" /><b>Build rooms from a study guide…</b><span>Paste lecture notes, glossaries, timelines, or Q&amp;A blocks to draft multiple rooms at once.</span></button></div> : null}
    <h2 className="bay">End</h2><Drawer k="finish" ic="rosette" label="Finish & grading" />
    <Drawer k="a11y" ic="eye" label="Accessibility check" mark={<span className={"mark adv" + (notes ? "" : " ok")} title={notes ? `${notes} ${notes === 1 ? "note" : "notes"} to read` : "Nothing flagged"}>
      {notes ? <><span aria-hidden="true">{String(notes)}</span><span className="sr">{` ${notes} ${notes === 1 ? "note" : "notes"}`}</span></> : <><Icon name="tick" /><span className="sr"> nothing flagged</span></>}</span>} />
    <h2 className="bay footbay">Display</h2>
    <div id="display-toggles" role="group" aria-label="Display">
      <div className="opt"><Toggle id="contrast-toggle" label="High contrast" on={contrastOn()} onChange={on => { prefSet(PREF.contrast, on ? "on" : "off"); applyDisplay(); say(`High contrast ${contrastOn() ? "on" : "off"}.`); }} /></div>
      <div className="opt"><Toggle id="readable-toggle" label="Readable text" on={readableOn()} onChange={on => { prefSet(PREF.readable, on ? "on" : "off"); applyDisplay(); say(`Readable text ${on ? "on" : "off"}.`); }} /></div>
      <button type="button" className="cut" id="a11y-options" aria-haspopup="dialog" onClick={e => askA11y(e.currentTarget)}>Accessibility options</button>
    </div>
    <h2 className="bay">This browser</h2>
    {guideLink("adv-guide", "cut")}
    <SaveStatus id="save-status" cls="foot save" />
  </div></nav>;
}

/* ---------- the page on the blotter ---------- */
function DraftNote({ st }){
  if (!st.unverified) return null;
  return <Collapsible className="note" open={S.noteOpen} onOpenChange={o => { S.noteOpen = o; rerender(); }}>
    <CollapsibleTrigger id="draft-note"><span id="draft-line">{`${st.unverified} of ${st.total} items not checked yet.`}</span><span className="more">{S.noteOpen ? "fold" : "why?"}</span></CollapsibleTrigger>
    <CollapsiblePanel id="draft-note-more" render={<p />}>
      {sampleUnchecked(S.cfg) ? "Everything in the sample was written with AI help and may contain mistakes. " : null}
      Check each item against your textbook or sources, then press its seal (“I checked this is correct”). Students see a “Draft” notice until every item is checked. The Answer sheet lists everything with the answers, ready to print.
    </CollapsiblePanel>
  </Collapsible>;
}
/* Teacher-only answer key for the room being edited: a sealed envelope that opens to a card. Refreshed as you type. */
function AnswerKey({ room }){
  const lines = ER.answerKey(room);
  return <details className="answerkey" id="answer-key" open={S.keyOpen} onToggle={e => { S.keyOpen = e.currentTarget.open; }}>
    <summary><span className="lbl">Answer key</span><span className="act" aria-hidden="true" /></summary>
    <div className="keycard"><div className="only">For your eyes only</div>
      <ul dangerouslySetInnerHTML={{ __html: lines.map(l => `<li>${ER.fmt(l)}</li>`).join("") || "<li>Nothing to answer yet.</li>" }} /></div>
  </details>;
}
const TITLES = { settings: "Settings", intro: "Story & intro", finish: "Finish & grading", a11y: "Accessibility check" };
export const pageTitle = () => {
  if (typeof S.sel === "number" && !S.cfg.rooms[S.sel]) S.sel = "settings";
  const page = { title: typeof S.sel === "number" ? S.cfg.rooms[S.sel].title || "Untitled" : TITLES[S.sel] };
  return `${page.title}${typeof S.sel === "number" ? ` (room ${S.sel + 1})` : ""} · ${S.cfg.meta?.title || "Untitled"} · Escape Room Editor`;
};
function moveRoom(r, dir){
  const rooms = S.cfg.rooms, next = r + dir;
  if (next < 0 || next >= rooms.length) return;
  pushUndoPoint();
  [rooms[r], rooms[next]] = [rooms[next], rooms[r]];
  S.sel = next;
  changed({ immediate: true });
  const pref = dir < 0 ? ["room-up", "room-down", "room-dup"] : ["room-down", "room-up", "room-dup"];
  const target = pref.map(id => document.getElementById(id)).find(el => el && !el.disabled);
  target?.focus();
  say(`Moved ${rooms[next].title || "Untitled"} to Room ${next + 1} of ${rooms.length}.`);
}
function duplicateRoom(r){
  const rooms = S.cfg.rooms, orig = rooms[r];
  if (!orig) return;
  pushUndoPoint();
  const copy = clone(orig);
  copy.title = `${String(orig.title || "Untitled").trim()} (copy)`;
  for (const listKey of ["cards", "questions", "items", "messages", "profiles"]) {
    if (Array.isArray(copy[listKey])) copy[listKey].forEach(it => { if (it && typeof it === "object") it.verified = false; });
  }
  ER.reviewItems({ rooms: [copy] }).forEach(x => { x.item.verified = false; });
  rooms.splice(r + 1, 0, copy);
  S.sel = r + 1;
  changed({ immediate: true });
  document.getElementById("page-title")?.focus({ preventScroll: true });
  say("Duplicated room. Every copied item starts unchecked.");
}
function Page(){
  if (typeof S.sel === "number" && !S.cfg.rooms[S.sel]) S.sel = "settings";
  const st = ER.reviewStatus(S.cfg);
  const page = pageFor(S.sel);
  const cur = page.tabs.find(t => t.id === S.tabOf.get(page.key)) || page.tabs[0];
  const pkey = (typeof page.key === "string" ? page.key : "room" + S.cfg.rooms.indexOf(page.key)) + ":" + cur.id;
  const body = <>{cur.help ? <div className="tab-lead">{cur.help}</div> : null}{cur.body}</>;
  return <main id="main" tabIndex={-1}><div className="blotter">
    <div className="head">
      <div className="kicker"><Icon name={page.icon} /><span id="page-kicker">{page.kicker}</span>{page.help ? <Tip text={page.help} about={page.title} /> : null}</div>
      <h2 id="page-title" tabIndex={-1} aria-describedby="page-kicker">{page.title}</h2>
      {page.room ? <div className="room-tools" role="group" aria-label="Room actions">
        <button type="button" className="stamp" id="room-up" disabled={page.r === 0} onClick={() => moveRoom(page.r, -1)}><Icon name="up" />Move room up</button>
        <button type="button" className="stamp" id="room-down" disabled={page.r === S.cfg.rooms.length - 1} onClick={() => moveRoom(page.r, 1)}><Icon name="down" />Move room down</button>
        <button type="button" className="stamp" id="room-dup" onClick={() => duplicateRoom(page.r)}><Icon name="copy" />Duplicate room</button>
      </div> : null}</div>
    <div className="loose"><DraftNote st={st} />{page.room ? <AnswerKey room={page.room} /> : null}
      {page.room ? <button className="plate" id="preview-room" onClick={() => openPreview(page.r + 1)}><Icon name="play" />Preview this room</button> : null}</div>
    {page.tabs.length > 1
      ? <Tabs className="leaf" value={cur.id} onValueChange={v => { if (v != null) { S.tabOf.set(page.key, v); rerender(); } }}>
          <TabsList className="tabs" aria-label={page.title}>{page.tabs.map(t => <TabsTab key={t.id} id={"tab-" + t.id} value={t.id} aria-controls="panel">{t.label}</TabsTab>)}</TabsList>
          <TabsPanel key={pkey} value={cur.id} className="paper" id="panel">{body}</TabsPanel>
        </Tabs>
      : <div className="leaf"><div className="paper" id="panel" key={pkey}>{body}</div></div>}
  </div></main>;
}

export function Workshop(){
  return <>
    <Header />
    <Cabinet />
    {S.mode === "advanced" ? <Page /> : <main id="main" tabIndex={-1} />}
  </>;
}
export const skipText = () => S.mode === "wizard" ? ["Skip to the question", "#wiz-main"] : ["Skip to the editing area", "#main"];
export { isHttp };
