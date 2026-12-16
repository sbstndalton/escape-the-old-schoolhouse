/* Calm, zero-popup automation controls for time-crunched faculty:
   - PasteFold: inline <details> bulk paste from Word/Excel/Sheets/Quizlet with live preview & Undo that survives minor edits.
   - RoomSourceBar: per-room citation stamper + explicit human-confirmed batch check (collapsible in Advanced mode; refused during agent drafts).
   - BlueprintBar: blank structural starter presets for genuinely empty rooms (zero fabricated facts, never wipes teacher text). */
import { useState } from "react";
import { Checkbox } from "@ui-sdk/react/checkbox";
import { S, ER, changed, say } from "./store.js";
import { Icon } from "./controls.jsx";
import { ask } from "./layers.jsx";
import { SHAPES } from "./paste.js";

const lastPaste = new WeakMap();

const isItemBlank = it => {
  if (!it || typeof it !== "object") return true;
  if (it.verified || it.decoy === true || it.kind === "choice" || (typeof it.category === "number" && it.category > 0)) return false;
  for (const k of ["term", "detail", "icon", "clue", "code", "prompt", "answers", "explain", "text", "label", "source"]) {
    if (String(it[k] || "").trim()) return false;
  }
  if (Array.isArray(it.choices) && it.choices.some(c => String(c || "").trim())) return false;
  return true;
};

export function PasteFold({ id, title = "Paste a list instead", hint, example, parse, noun, plural, targetList, previewOf, onAfterAdd }){
  const [raw, setRaw] = useState("");
  const [open, setOpen] = useState(false);
  const parsed = open && raw.trim() ? parse(raw) : { items: [], warnings: [] };
  const undo = lastPaste.get(targetList);
  const present = undo ? undo.added.filter(it => targetList.includes(it)) : [];
  const canUndo = present.length > 0;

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
        <label className="pfold-lbl" htmlFor={id + "-ta"}>Paste rows or lines</label>
        <textarea id={id + "-ta"} className="pfold-ta" rows={5} spellCheck="false" value={raw}
          placeholder="Paste directly from Word, Excel, Google Sheets, or Quizlet…"
          onChange={e => setRaw(e.target.value)} />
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
          {raw ? <button type="button" className="inkline" onClick={() => setRaw("")}>Clear</button> : null}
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
  if (!shape) return null;
  if (list.length > 2 || !list.every(isItemBlank)) return null;
  return <div className="bbar" id={id}>
    <span className="bbar-lbl">Empty room?</span>
    <button type="button" className="inkline" id={id + "-go"} onClick={async () => {
      if (list.some(it => !isItemBlank(it)) && !(await ask("Replace empty starter slots?", ["This replaces the current starter slots with blank slots."], { ok: "Replace slots" }))) return;
      list.splice(0, list.length, ...shape.build());
      changed();
      say(`Added ${list.length} blank slots.`);
      onApply && onApply();
    }}><Icon name="plus" />{`Fill with ${shape.label}`}</button>
  </div>;
}
