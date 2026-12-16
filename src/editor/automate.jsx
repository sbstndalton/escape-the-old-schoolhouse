/* Calm, zero-popup automation controls for time-crunched faculty:
   - PasteFold: inline <details> bulk paste + .csv/.tsv/.txt file loader from Word/Excel/Sheets/Quizlet/Moodle GIFT
     with live format detection, live preview, and Undo that survives minor edits.
   - RoomSourceBar: per-room citation stamper + explicit human-confirmed batch check (collapsible in Advanced mode; refused during agent drafts).
   - BlueprintBar: blank structural starter presets for genuinely empty rooms (zero fabricated facts, never wipes teacher text). */
import { useState, useRef } from "react";
import { Checkbox } from "@ui-sdk/react/checkbox";
import { S, ER, changed, say } from "./store.js";
import { Icon } from "./controls.jsx";
import { ask } from "./layers.jsx";
import { SHAPES, detectPasteFormat } from "./paste.js";
import { parseStudyGuideToRooms } from "./classroom.js";
import { ROOM_KIND } from "./words.js";

const lastPaste = new WeakMap();
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

const isItemBlank = it => {
  if (!it || typeof it !== "object") return true;
  if (it.verified || it.decoy === true || (it.kind && it.kind !== "short") || (typeof it.category === "number" && it.category > 0)) return false;
  for (const k of ["term", "detail", "icon", "clue", "code", "prompt", "answers", "numAnswer", "unit", "explain", "text", "label", "left", "right", "source"]) {
    if (String(it[k] || "").trim()) return false;
  }
  if (Array.isArray(it.choices) && it.choices.some(c => String(c || "").trim())) return false;
  if (Array.isArray(it.correctSet) && it.correctSet.length > 0) return false;
  return true;
};

export function PasteFold({ id, title = "Paste a list instead", hint, example, parse, noun, plural, targetList, previewOf, onAfterAdd }){
  const [raw, setRaw] = useState("");
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState("");
  const [fileErr, setFileErr] = useState("");
  const fileRef = useRef(null);
  const hasRaw = open && raw.trim().length > 0;
  const detected = hasRaw ? detectPasteFormat(raw) : null;
  const parsed = hasRaw ? parse(raw) : { items: [], warnings: [] };
  const undo = lastPaste.get(targetList);
  const present = undo ? undo.added.filter(it => targetList.includes(it)) : [];
  const canUndo = present.length > 0;

  const onFile = async e => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      const msg = `“${file.name}” is too large to import (over 2 MB). Export a smaller .csv, .tsv, or .txt file instead.`;
      setFileErr(msg);
      say(msg);
      return;
    }
    try {
      const text = await file.text();
      setFileErr("");
      setFileName(file.name);
      setRaw(text);
      say(`Loaded ${file.name}. Review the preview before adding.`);
    } catch (err) {
      const msg = `Could not read “${file.name}”. Try saving it as plain .csv, .tsv, or .txt.`;
      setFileErr(msg);
      say(msg);
    }
  };

  const doAdd = () => {
    if (!parsed.items.length) return;
    const removedStarter = [];
    if (targetList.length === 1 && isItemBlank(targetList[0])) {
      removedStarter.push(...targetList.splice(0, 1));
    }
    const added = parsed.items.map(it => ({ ...it, verified: false }));
    targetList.push(...added);
    changed();
    lastPaste.set(targetList, { added, removedStarter });
    setRaw("");
    setFileName("");
    setFileErr("");
    setOpen(false);
    say(`Added ${added.length} ${added.length === 1 ? noun : plural}. Every pasted item starts unchecked.`);
    onAfterAdd && onAfterAdd(added.length);
    queueMicrotask(() => (document.getElementById(id + "-undo") || document.querySelector(`#${id} summary`))?.focus());
  };

  const doUndo = () => {
    const u = lastPaste.get(targetList);
    if (!u) return;
    const set = new Set(u.added);
    let removed = 0;
    for (let i = targetList.length - 1; i >= 0; i--) {
      if (set.has(targetList[i])) { targetList.splice(i, 1); removed++; }
    }
    if (!targetList.length && u.removedStarter.length) targetList.push(...u.removedStarter);
    lastPaste.delete(targetList);
    changed();
    say(`Undid last paste (${removed} ${removed === 1 ? noun : plural} removed).`);
    onAfterAdd && onAfterAdd(0);
  };

  return <div className="pfold-wrap">
    <details className="pfold" id={id} open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary><Icon name="type" /><span>{title}</span></summary>
      <div className="pfold-body">
        {hint ? <p className="pfold-hint">{hint}</p> : null}
        {example ? <pre className="pfold-eg">{example}</pre> : null}
        <div className="inline-act" style={{ marginTop: 0, marginBottom: ".45rem" }}>
          <input ref={fileRef} type="file" id={id + "-file-in"} accept=".csv,.tsv,.txt" hidden tabIndex={-1} aria-hidden="true" onChange={onFile} />
          <button type="button" className="inkline" id={id + "-file"} onClick={() => fileRef.current?.click()}>
            <Icon name="folder" />Load .csv / .tsv / .txt file
          </button>
          {fileName ? <span className="pfold-hint" style={{ margin: 0 }}>{fileName}</span> : null}
        </div>
        {fileErr ? <div className="inknote" role="alert">{fileErr}</div> : null}
        <label className="pfold-lbl" htmlFor={id + "-ta"}>Paste rows or lines</label>
        <textarea id={id + "-ta"} className="pfold-ta" rows={5} spellCheck="false" value={raw}
          placeholder="Paste from Word, Excel, Google Sheets, Quizlet, CSV, or Moodle GIFT…"
          onChange={e => { setRaw(e.target.value); if (fileName && !e.target.value) setFileName(""); }} />
        {detected ? <p className="pfold-hint" id={id + "-fmt"} role="status" style={{ marginTop: ".4rem", marginBottom: 0 }}>
          <strong>{detected.label}</strong>
        </p> : null}
        {parsed.warnings.map((w, i) => <div key={i} className="inknote">{w}</div>)}
        {parsed.items.length ? <div className="pfold-prev-box">
          <p className="pfold-count"><strong>{`Ready to add ${parsed.items.length} ${parsed.items.length === 1 ? noun : plural}`}</strong>{" (all start unchecked):"}</p>
          <ol className="pfold-prev">{parsed.items.slice(0, 6).map((it, i) => <li key={i}>{previewOf(it)}</li>)}</ol>
          {parsed.items.length > 6 ? <p className="pfold-more">{`…and ${parsed.items.length - 6} more.`}</p> : null}
        </div> : null}
        <div className="pfold-acts">
          <button type="button" className="stamp" id={id + "-add"} disabled={!parsed.items.length} onClick={doAdd}>
            <Icon name="plus" />{parsed.items.length ? `Add ${parsed.items.length} ${parsed.items.length === 1 ? noun : plural}` : `Add ${plural}`}
          </button>
          {raw ? <button type="button" className="inkline" onClick={() => { setRaw(""); setFileName(""); setFileErr(""); }}>Clear</button> : null}
        </div>
      </div>
    </details>
    {canUndo ? <p className="pfold-undo"><button type="button" className="inkline" id={id + "-undo"} onClick={doUndo}>
      <Icon name="restart" />{`Undo last paste (${present.length} ${present.length === 1 ? noun : plural})`}
    </button></p> : null}
  </div>;
}

export function RoomSourceBar({ id, roomLabel, items, collapsible = false, onDone }){
  const [src, setSrc] = useState("");
  const [ack, setAck] = useState(false);
  const unchecked = items.filter(it => it.verified !== true);
  if (!unchecked.length) return null;
  const trimmed = src.trim();
  const blankUnchecked = unchecked.filter(it => !String(it.source || "").trim());
  const matchingUnchecked = trimmed ? unchecked.filter(it => String(it.source || "").trim() === trimmed) : [];
  const agentActive = () => !!(S.agentDraft && S.agentDraft.count);

  const applySource = () => {
    const t = src.trim();
    if (!t || agentActive()) return;
    const blanks = items.filter(it => it.verified !== true && !String(it.source || "").trim());
    if (!blanks.length) return;
    blanks.forEach(it => { it.source = t; });
    changed();
    say(`Filled source “${t}” on ${blanks.length} unchecked ${blanks.length === 1 ? "item" : "items"} in ${roomLabel}.`);
    onDone && onDone();
  };

  const markChecked = () => {
    const t = src.trim();
    if (!ack || !t || agentActive()) return;
    const targets = items.filter(it => it.verified !== true && String(it.source || "").trim() === t);
    if (!targets.length) return;
    targets.forEach(it => { it.verified = true; });
    setAck(false);
    changed();
    const st = ER.reviewStatus(S.cfg);
    say(`Marked ${targets.length} ${targets.length === 1 ? "item" : "items"} checked in ${roomLabel}. ${st.verified} of ${st.total} checked overall.`);
    onDone && onDone();
  };

  const inner = <>
    <div className="srcbar-row">
      <div className="srcbar-field">
        <label htmlFor={id + "-src"}>{`Same source for unchecked items in ${roomLabel}`}</label>
        <input type="text" id={id + "-src"} value={src} autoComplete="off" placeholder="e.g. Textbook ch. 3, pp. 42–48"
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); applySource(); } }}
          onChange={e => { setSrc(e.target.value); setAck(false); }} />
      </div>
      <button type="button" className="stamp" id={id + "-apply"} disabled={!trimmed || !blankUnchecked.length || agentActive()} onClick={applySource}>
        {blankUnchecked.length ? `Apply to ${blankUnchecked.length} blank` : "All have a source"}
      </button>
    </div>
    {!trimmed && blankUnchecked.length > 0 ? <div className="srcbar-hint">Type a chapter or page source first, then apply it to blank items in this room.</div> : null}
    {trimmed && matchingUnchecked.length > 0 && !agentActive() ? <div className="srcbar-batch">
      <label className="wchk">
        <Checkbox id={id + "-ack"} className="ctl" checked={ack} onCheckedChange={(c, d) => { if (d?.source === "agent") { d.cancel(); return; } setAck(c === true); }} />
        <span className="box" aria-hidden="true"><Icon name="tick" /></span>
        <span>{`I checked these ${matchingUnchecked.length} ${matchingUnchecked.length === 1 ? "item" : "items"} (“${trimmed}”)`}</span>
      </label>
      <div className="inline-act" style={{ margin: 0 }}>
        <button type="button" className="stamp" id={id + "-mark"} disabled={!ack} onClick={markChecked}>
          <Icon name="tick" />{`Mark ${matchingUnchecked.length} checked`}
        </button>
        {!ack ? <span className="srcbar-hint" style={{ margin: 0 }}>Tick the box first to enable.</span> : null}
      </div>
    </div> : null}
  </>;

  if (collapsible) {
    return <details className="pfold srcfold" id={id}>
      <summary><Icon name="sheet" /><span>{`Same source & batch check (${unchecked.length})`}</span></summary>
      <div className="pfold-body">{inner}</div>
    </details>;
  }
  return <div className="srcbar" id={id} role="region" aria-label={`Quick source stamp for ${roomLabel}`}>{inner}</div>;
}

export function BlueprintBar({ id, type, list, onApply }){
  const shape = SHAPES[type];
  if (!shape || !Array.isArray(list)) return null;
  if (list.length > 2 || !list.every(isItemBlank)) return null;
  const applyPreset = async (buildFn) => {
    if (list.some(it => !isItemBlank(it)) && !(await ask("Replace empty starter slots?", ["This replaces the current starter slots with blank slots."], { ok: "Replace slots" }))) return;
    list.splice(0, list.length, ...buildFn().map(it => ({ ...it, verified: false })));
    changed();
    say(`Added ${list.length} blank slots.`);
    onApply && onApply();
  };
  return <div className="bbar" id={id}>
    <span className="bbar-lbl">Empty room?</span>
    <button type="button" className="inkline" id={id + "-go"} onClick={() => applyPreset(shape.build)}>
      <Icon name="plus" />{`Fill with ${shape.label}`}
    </button>
    {(shape.more || []).map(p => (
      <button key={p.id} type="button" className="inkline" id={`${id}-go-${p.id}`} onClick={() => applyPreset(p.build)}>
        <Icon name="plus" />{p.label}
      </button>
    ))}
  </div>;
}

function roomItemSummary(room){
  if (!room) return "";
  if (room.type === "matching") {
    const n = (room.cards || []).length;
    return `${n} ${n === 1 ? "card" : "cards"}`;
  }
  if (room.type === "quiz") {
    const n = (room.questions || []).length;
    return `${n} ${n === 1 ? "question" : "questions"}`;
  }
  if (room.type === "ordering") {
    const n = (room.items || []).length;
    return `${n} ${n === 1 ? "event" : "events"}`;
  }
  if (room.type === "sorting") {
    const n = (room.items || []).length;
    const g = (room.categories || []).length;
    return `${n} ${n === 1 ? "slip" : "slips"} · ${g} ${g === 1 ? "group" : "groups"}`;
  }
  if (room.type === "cipher") {
    const n = (room.messages || []).length;
    return `${n} ${n === 1 ? "message" : "messages"}`;
  }
  if (room.type === "pairs") {
    const n = (room.pairs || []).length;
    return `${n} ${n === 1 ? "pair" : "pairs"}`;
  }
  if (room.type === "passage") {
    const n = ER.parseCloze(room.passage).blanks.length;
    return `${n} ${n === 1 ? "blank" : "blanks"}`;
  }
  const n = (room.questions || []).length;
  return `${n} ${n === 1 ? "prompt" : "prompts"}`;
}

function cloneUncheckedRooms(rooms){
  return rooms.map(r => {
    const copy = JSON.parse(JSON.stringify(r));
    if (copy.type === "passage") copy.verified = false;
    for (const k of ["cards", "questions", "items", "messages", "pairs", "profiles"]) {
      if (!Array.isArray(copy[k])) continue;
      for (const it of copy[k]) {
        if (it && typeof it === "object") it.verified = false;
      }
    }
    return copy;
  });
}

export function StudyGuideImporter({ id = "sg-import", onImport }){
  const [raw, setRaw] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileErr, setFileErr] = useState("");
  const [deselected, setDeselected] = useState({});
  const fileRef = useRef(null);

  const hasRaw = raw.trim().length > 0;
  const draft = hasRaw ? parseStudyGuideToRooms(raw) : { rooms: [], summary: "", warnings: [] };
  const selectedRooms = draft.rooms.filter((_, i) => !deselected[i]);
  const estimate = selectedRooms.length ? ER.estimateTime({ rooms: selectedRooms }) : null;

  const onFile = async e => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      const msg = `“${file.name}” is too large to import (over 2 MB). Save a smaller .txt, .md, .csv, or .tsv file instead.`;
      setFileErr(msg);
      say(msg);
      return;
    }
    try {
      const text = await file.text();
      setFileErr("");
      setFileName(file.name);
      setDeselected({});
      setRaw(text);
      say(`Loaded ${file.name}. Choose which proposed rooms to add.`);
    } catch (err) {
      const msg = `Could not read “${file.name}”. Try saving it as plain text (.txt or .md).`;
      setFileErr(msg);
      say(msg);
    }
  };

  const toggleRoom = (idx, checked) => {
    setDeselected(prev => {
      const next = { ...prev };
      if (checked) delete next[idx];
      else next[idx] = true;
      return next;
    });
  };

  const doImport = () => {
    if (!selectedRooms.length) return;
    const ready = cloneUncheckedRooms(selectedRooms);
    onImport && onImport(ready);
    setRaw("");
    setFileName("");
    setFileErr("");
    setDeselected({});
    say(`Added ${ready.length} ${ready.length === 1 ? "room" : "rooms"} from your study guide. Every imported item starts unchecked.`);
  };

  return <div className="pfold sg-import" id={id} role="region" aria-labelledby={id + "-h"}>
    <div className="pfold-body">
      <p className="pfold-lbl" id={id + "-h"} style={{ display: "flex", alignItems: "center", gap: ".45rem", marginTop: 0 }}>
        <Icon name="type" /><span>Draft rooms from a study guide or lecture notes</span>
      </p>
      <p className="pfold-hint">
        Paste headings, <code>Term: definition</code> glossaries, <code>YYYY: Event</code> timelines, <code>Category: item1, item2</code> lists, <code>Q:/A:</code> blocks, or Moodle GIFT.
      </p>
      <pre className="pfold-eg">{`# Key Terms
- Term — Short clue or definition
## Timeline
1896–1904: Event on the timeline
## Compare
Group A: Example 1, Example 2
Group B: Example 3, Example 4`}</pre>
      <div className="pfold-acts" style={{ marginTop: 0, marginBottom: ".5rem" }}>
        <input ref={fileRef} type="file" id={id + "-file-in"} accept=".txt,.md,.csv,.tsv" hidden tabIndex={-1} aria-hidden="true" onChange={onFile} />
        <button type="button" className="pfold-upload" id={id + "-file"} onClick={() => fileRef.current?.click()}>
          <Icon name="upload" />Load .txt / .md notes
        </button>
        {fileName ? <span className="pfold-hint" style={{ margin: 0 }}>{fileName}</span> : null}
      </div>
      {fileErr ? <div className="inknote" role="alert">{fileErr}</div> : null}
      <label className="pfold-lbl" htmlFor={id + "-ta"}>Study guide or notes text</label>
      <textarea id={id + "-ta"} className="pfold-ta" rows={6} spellCheck="false" value={raw}
        placeholder="Paste notes from Google Docs, Word, PowerPoint, Markdown, or Moodle GIFT…"
        onChange={e => { setRaw(e.target.value); setDeselected({}); if (fileName && !e.target.value) setFileName(""); }} />
      {draft.warnings.map((w, i) => <div key={i} className="inknote">{w}</div>)}
      {hasRaw && !draft.rooms.length ? <p className="pfold-hint" role="status" style={{ marginTop: ".5rem", marginBottom: 0 }}>{draft.summary}</p> : null}
      {draft.rooms.length ? <div className="sg-preview pfold-prev-box" id={id + "-preview"}>
        <p className="pfold-count" role="status">
          <strong>{draft.summary}</strong>{` (${selectedRooms.length} of ${draft.rooms.length} selected)`}
        </p>
        {estimate ? <p className="pfold-hint" id={id + "-est"} style={{ display: "flex", alignItems: "center", gap: ".35rem", marginBottom: ".45rem" }}>
          <Icon name="clock" /><span>{`${estimate.label} · ${estimate.pacing}`}</span>
        </p> : null}
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {draft.rooms.map((room, i) => {
            const checked = !deselected[i];
            return <li key={i} style={{ margin: ".15rem 0" }}>
              <label className="wchk">
                <Checkbox id={`${id}-r${i}`} className="ctl" checked={checked} onCheckedChange={c => toggleRoom(i, c === true)} />
                <span className="box" aria-hidden="true"><Icon name="tick" /></span>
                <span>
                  <strong>{room.title || `Room ${i + 1}`}</strong>
                  {` — ${ROOM_KIND[room.type] || room.type} (${roomItemSummary(room)})`}
                </span>
              </label>
            </li>;
          })}
        </ul>
        <p className="pfold-hint" style={{ marginTop: ".45rem", marginBottom: 0 }}>
          Every imported item starts unchecked so you can verify it against your sources.
        </p>
      </div> : null}
      <div className="pfold-acts">
        <button type="button" className="stamp" id={id + "-add"} disabled={!selectedRooms.length} onClick={doImport}>
          <Icon name="plus" />{selectedRooms.length ? `Add ${selectedRooms.length} selected ${selectedRooms.length === 1 ? "room" : "rooms"}` : "Add selected rooms"}
        </button>
        {draft.rooms.length > 0 && selectedRooms.length < draft.rooms.length ? (
          <button type="button" className="inkline" id={id + "-all"} onClick={() => setDeselected({})}>Select all</button>
        ) : null}
        {raw ? <button type="button" className="inkline" id={id + "-clear"} onClick={() => { setRaw(""); setFileName(""); setFileErr(""); setDeselected({}); }}>Clear</button> : null}
      </div>
    </div>
  </div>;
}
