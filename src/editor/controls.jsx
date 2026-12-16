/* The drawn controls of the workshop. Each is a real control (a native field, or a ui-sdk radio, checkbox, switch or
   tooltip) under the drawing, so names, states and the keyboard are the browser's and ui-sdk's, not ours. */
import { useState } from "react";
import { Tooltip, TooltipTrigger, TooltipContent } from "@ui-sdk/react/tooltip";
import { RadioGroup, Radio } from "@ui-sdk/react/radio";
import { Checkbox } from "@ui-sdk/react/checkbox";
import { Switch } from "@ui-sdk/react/switch";
import { S, ER, changed, rerender, say, grow, nextId } from "./store.js";
import { ask } from "./layers.jsx";

/* Collegiate archival 24x24 optical-grid icons (crisp 1.75px strokes, subtle duotone washes, zero external fetches). */
export const ICONS = {
  link: '<path d="M10.2 13.8a3.8 3.8 0 0 1 0-5.4l3-3a3.8 3.8 0 0 1 5.4 5.4l-1.5 1.5M13.8 10.2a3.8 3.8 0 0 1 0 5.4l-3 3a3.8 3.8 0 0 1-5.4-5.4l1.5-1.5"/>',
  gear: '<circle cx="12" cy="12" r="3" fill="currentColor" fill-opacity=".14"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/><circle cx="12" cy="12" r="6.8"/>',
  page: '<path d="M6 3.5h8.5L18 7v13.5H6z" fill="currentColor" fill-opacity=".1"/><path d="M14.5 3.5V7H18M9 10.5h6M9 14h6M9 17.2h3.8"/>',
  key: '<circle cx="7.5" cy="12" r="4" fill="currentColor" fill-opacity=".14"/><circle cx="7.5" cy="12" r="1.2" fill="currentColor" stroke="none"/><path d="M11.5 12h9M16.5 12v3.5M19.8 12v2.5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor" fill-opacity=".14"/><path d="M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7M12 14.8v2.4"/><circle cx="12" cy="14.5" r="1" fill="currentColor" stroke="none"/>',
  glass: '<path d="M6.5 3.5h11M6.5 20.5h11M8 3.5c0 4.8 8 5.2 8 8.5s-8 3.7-8 8.5M16 3.5c0 4.8-8 5.2-8 8.5s8 3.7 8 8.5"/><path d="M9.6 18.5c1-1.3 3.8-1.3 4.8 0" fill="currentColor" fill-opacity=".2"/>',
  trays: '<rect x="3.5" y="8" width="7.2" height="11" rx="1.2" fill="currentColor" fill-opacity=".12"/><rect x="13.3" y="8" width="7.2" height="11" rx="1.2" fill="currentColor" fill-opacity=".12"/><path d="M5.5 8V5.5h3.2V8M15.3 8V5.5h3.2V8M5.8 12h2.6M15.6 12h2.6"/>',
  mirror: '<ellipse cx="12" cy="9.8" rx="5.6" ry="6.8" fill="currentColor" fill-opacity=".12"/><path d="M12 16.6v2.6M8 21c.8-1.4 2.1-2 4-2s3.2.6 4 2M9.8 7.5c.7-1.1 1.6-1.7 2.6-1.9"/>',
  rosette: '<circle cx="12" cy="9.2" r="5.5" fill="currentColor" fill-opacity=".14"/><circle cx="12" cy="9.2" r="2.2"/><path d="M9.2 14 7.8 21l4.2-2.2 4.2 2.2-1.4-7"/>',
  door: '<path d="M6.5 20.5V8a5.5 5.5 0 0 1 11 0v12.5" fill="currentColor" fill-opacity=".12"/><path d="M4 20.5h16M9.5 20.5V8.3l5.5 1.8v10.4"/><circle cx="13.2" cy="14" r=".8" fill="currentColor" stroke="none"/>',
  info: '<path d="M12 11v6M12 7v.4"/>',
  up: '<path d="M12 18V6M7.2 10.6 12 5.8l4.8 4.8"/>',
  down: '<path d="M12 6v12M7.2 13.4 12 18.2l4.8-4.8"/>',
  left: '<path d="M14.5 6.2 8.7 12l5.8 5.8"/>',
  right: '<path d="M9.5 6.2 15.3 12l-5.8 5.8"/>',
  back: '<path d="M19 12H5.5M10.5 7 5.5 12l5 5"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  tick: '<path d="M5 12.6l4.4 4.5L19 6.8"/>',
  play: '<path d="M8 5.8 18.2 12 8 18.2z" fill="currentColor" fill-opacity=".2"/>',
  eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" fill="currentColor" fill-opacity=".1"/><circle cx="12" cy="12" r="2.8" fill="currentColor" fill-opacity=".22"/>',
  print: '<path d="M7 8.5V4h10v4.5M7 16H4.5v-7.5h15V16H17"/><rect x="7" y="13" width="10" height="7" rx="1" fill="currentColor" fill-opacity=".12"/><path d="M9.5 16.5h5"/>',
  folder: '<path d="M3.5 7.5a1.5 1.5 0 0 1 1.5-1.5h4.5l2 2H19a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z" fill="currentColor" fill-opacity=".12"/><path d="M3.5 11h17"/>',
  save: '<path d="M12 4.2v10M8.2 10.4 12 14.2l3.8-3.8M4.5 16v3.5h15V16"/>',
  export: '<path d="M12 14.2V4.2M8.2 8 12 4.2 15.8 8M4.5 12v7.5h15V12"/>',
  sheet: '<rect x="5.5" y="3.5" width="13" height="17" rx="1.5" fill="currentColor" fill-opacity=".1"/><path d="M8.5 8.2l1.6 1.6 3-3.2M8.5 13.5h7M8.5 16.8h4.8"/>',
  restart: '<path d="M5.2 13.5a7 7 0 1 0 1.8-6.3M5 4v3.6h3.6"/>',
  more: '<circle cx="5.5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  pencil: '<path d="M4.5 19.5 6 14.5 15.8 4.7a2 2 0 0 1 2.8 2.8L8.8 17.3z" fill="currentColor" fill-opacity=".14"/><path d="M13.8 6.7l3.5 3.5M6 14.5l2.8 2.8"/>',
  type: '<rect x="3.5" y="6.5" width="17" height="11" rx="2" fill="currentColor" fill-opacity=".12"/><path d="M7 10h1.5M11.2 10h1.6M15.5 10H17M7.5 14h9"/>',
  cards: '<rect x="3.5" y="4.5" width="7.2" height="6.2" rx="1" fill="currentColor" fill-opacity=".12"/><rect x="13.3" y="4.5" width="7.2" height="6.2" rx="1" fill="currentColor" fill-opacity=".12"/><rect x="3.5" y="13.3" width="7.2" height="6.2" rx="1" fill="currentColor" fill-opacity=".12"/><rect x="13.3" y="13.3" width="7.2" height="6.2" rx="1" fill="currentColor" fill-opacity=".12"/>',
  books: '<path d="M4.5 5h3.8v14.5H4.5zM8.3 7h3.4v12.5H8.3zM11.7 5h3.8v14.5h-3.8z" fill="currentColor" fill-opacity=".12"/><path d="M16.2 7.5l3-.8 2.1 12-3 .8zM3.5 19.5h17"/>',
  wheel: '<circle cx="12" cy="13" r="7.5" fill="currentColor" fill-opacity=".1"/><circle cx="12" cy="13" r="4"/><path d="M12 5.5v2M12 18.5v2M4.5 13h2M17.5 13h2M10.2 2h3.6L12 4.3z"/><circle cx="12" cy="13" r="1" fill="currentColor" stroke="none"/>',
  portraits: '<path d="M9 4l3-2 3 2"/><rect x="4.5" y="4" width="15" height="14.5" rx="1.2" fill="currentColor" fill-opacity=".12"/><circle cx="12" cy="9.5" r="2"/><path d="M8.2 16c.6-2.2 1.9-3.2 3.8-3.2s3.2 1 3.8 3.2M9.5 21h5"/>',
  undo: '<path d="M8.5 6.5 4.5 10.5l4 4"/><path d="M5 10.5h9a4.75 4.75 0 0 1 0 9.5h-3.5"/>',
  redo: '<path d="M15.5 6.5 19.5 10.5l-4 4"/><path d="M19 10.5h-9a4.75 4.75 0 0 0 0 9.5h3.5"/>',
  copy: '<rect x="9" y="8.5" width="11" height="12" rx="1.4" fill="currentColor" fill-opacity=".12"/><path d="M15 8.5V5.2A1.2 1.2 0 0 0 13.8 4H5.2A1.2 1.2 0 0 0 4 5.2v9.6A1.2 1.2 0 0 0 5.2 16H9"/><path d="M12 13h5M12 16.5h3.5"/>',
  spark: '<path d="M12 3.5c.8 4.6 3.9 7.7 8.5 8.5-4.6.8-7.7 3.9-8.5 8.5-.8-4.6-3.9-7.7-8.5-8.5 4.6-.8 7.7-3.9 8.5-8.5z" fill="currentColor" fill-opacity=".16"/><path d="M18.6 4.2v3M17.1 5.7h3M5.4 17v2.4M4.2 18.2h2.4"/>',
  upload: '<path d="M4.5 15.5v4h15v-4" fill="currentColor" fill-opacity=".12"/><path d="M12 14.5v-10M8 8.5l4-4 4 4M4.5 15.5v4h15v-4"/>',
  clock: '<path d="M9.8 3h4.4M12 3v2.4M17.6 6.8l1.2-1.2"/><circle cx="12" cy="13.2" r="7.3" fill="currentColor" fill-opacity=".12"/><path d="M12 9.2v4l2.8 1.8"/>',
  packet: '<path d="M7 3.5h8.5L19 7v11.5H7z" fill="currentColor" fill-opacity=".12"/><path d="M15.5 3.5V7H19M10 10.5h6M10 13.8h4.5M5 7v13.5h11.5"/>',
  wrench: '<path d="M19.8 6.8a4.5 4.5 0 0 1-5.9 5.6l-6.6 6.6a2 2 0 1 1-2.8-2.8l6.6-6.6a4.5 4.5 0 0 1 5.7-5.8L14.3 6.3l3 3z" fill="currentColor" fill-opacity=".14"/><circle cx="6" cy="17.6" r=".7" fill="currentColor" stroke="none"/>',
  library: '<rect x="4" y="3.5" width="16" height="17" rx="1.4" fill="currentColor" fill-opacity=".1"/><path d="M4 12h16M8 3.5V12M12 3.5V12M15.8 5.2l1.8 6.8M8 12v8.5M12.5 12v8.5M16 12v8.5"/>',
  search: '<circle cx="10.6" cy="10.6" r="6.3" fill="currentColor" fill-opacity=".12"/><path d="M15.2 15.2 20 20M8.2 8.2a3.4 3.4 0 0 1 4.2-.5"/>',
  pairs: '<circle cx="6.2" cy="7.5" r="2.7" fill="currentColor" fill-opacity=".15"/><circle cx="17.8" cy="16.5" r="2.7" fill="currentColor" fill-opacity=".15"/><circle cx="6.2" cy="16.5" r="2.7" fill="currentColor" fill-opacity=".1"/><circle cx="17.8" cy="7.5" r="2.7" fill="currentColor" fill-opacity=".1"/><path d="M8.9 7.5c3.6 0 2.6 9 6.2 9M8.9 16.5h2.2M12.9 7.5h2.2"/>',
  scroll: '<path d="M9.5 4.5h8a2 2 0 0 1 2 2v1H17v10a2.5 2.5 0 0 1-2.5 2.5h-8a2 2 0 0 1-2-2v-1H7v-10a2.5 2.5 0 0 1 2.5-2.5z" fill="currentColor" fill-opacity=".12"/><path d="M17.5 4.5a2 2 0 0 0-2 2v1M6.5 20a2 2 0 0 0 2-2v-1M9.6 9.8h4.8M9.6 13h4.8M9.6 16.2h3.2"/>',
  specimen: '<rect x="3.5" y="4" width="17" height="16" rx="1.5" fill="currentColor" fill-opacity=".1"/><path d="M3.5 7.5h17"/><circle cx="11.2" cy="13.2" r="3.4" fill="currentColor" fill-opacity=".14"/><path d="M13.8 15.8 16.8 18.5M6.5 5.8h.4M17.1 5.8h.4"/>',
  hash: '<rect x="4" y="4" width="16" height="16" rx="2" fill="currentColor" fill-opacity=".1"/><path d="M9.8 7.2 8.4 16.8M15.6 7.2l-1.4 9.6M7.2 10.2h9.8M6.8 14h9.8"/>',
  brackets: '<rect x="5" y="5" width="14" height="14" rx="1.5" fill="currentColor" fill-opacity=".08" stroke="none"/><path d="M8.5 5.5H5v13h3.5M15.5 5.5H19v13h-3.5M8.5 15.2h7"/>'
};
export const Icon = ({ name }) => {
  const svg = typeof name === "string" && Object.prototype.hasOwnProperty.call(ICONS, name) ? ICONS[name] : "";
  return svg ? <span className="icw" aria-hidden="true"><svg className="ic" viewBox="0 0 24 24" focusable="false" dangerouslySetInnerHTML={{ __html: svg }} /></span> : null;
};

/* A small ⓘ that shows a slip of help: a ui-sdk tooltip. It opens on hover and on keyboard focus, stays while the
   pointer is on the mark or on the slip itself, pins on a press (toggleable), and Esc puts it away without moving the
   pointer or the focus (WCAG 1.4.13). The slip is always in the page, so the mark's description is read at once. */
export function Tip({ text, about, id }){
  const [own] = useState(() => nextId("tip"));
  const [open, setOpen] = useState(false);
  const pid = id || own;
  return <span className="tip">
    <Tooltip toggleable delay={0} closeDelay={350} open={open} onOpenChange={setOpen}>
      <TooltipTrigger className="i" aria-label={"Help: " + about} aria-expanded={String(open)}><Icon name="info" /></TooltipTrigger>
      <TooltipContent id={pid} className="pop" side="bottom" align="start" sideOffset={4} collisionPadding={8} render={<span />}>{text}</TooltipContent>
    </Tooltip>
  </span>;
}
/* Some fields need the slip's id before the slip is drawn (to describe the field by it). */
export function useTipId(){ const [id] = useState(() => nextId("tip")); return id; }

/* Mark an item unchecked; its seal lifts on the next draw. */
export function unverify(item){
  if (!item || !item.verified) return; item.verified = false;
  say("You changed this item, so its seal is lifted. Check it again when you have finished.");
}

/* A typed label over a ruled line, bound to obj[key]. {type, help, hint, rows, placeholder, item (editing it un-verifies the item), onChange, narrow} */
export function Field({ label, obj, k, type, help, hint, rows, placeholder, item, onChange, narrow, min, max }){
  const [id] = useState(() => nextId("f"));
  const tid = useTipId();
  const hid = id + "-h";
  const area = type === "textarea";
  const input = e => {
    obj[k] = type === "number" ? Number(e.target.value) : e.target.value;
    if (area) grow(e.target);
    if (item) unverify(item);
    onChange && onChange(e);
    changed();
  };
  const desc = [hint ? hid : null, help ? tid : null].filter(Boolean).join(" ") || undefined;
  const common = { id, placeholder, autoComplete: "off", "aria-describedby": desc, onChange: input };
  return <div className={"field" + (narrow ? " narrow" : "")} data-key={String(k)}>
    <label htmlFor={id}>{label}</label>
    {help ? <Tip text={help} about={label} id={tid} /> : null}
    {hint ? <div className="fhint" id={hid}>{hint}</div> : null}
    {area ? <textarea {...common} rows={rows} value={obj[k] ?? ""} />
      : type === "number" ? <input {...common} type="number" min={min} max={max} defaultValue={obj[k] ?? ""} />
      : <input {...common} type="text" value={obj[k] ?? ""} />}
  </div>;
}

/* A brass selector: one of a few positions is switched in. A ui-sdk radio group underneath. options: [value, text, icon?] */
export function Select({ label, obj, k, options, help, hint, fallback, number, item, onPick }){
  const [lid] = useState(() => nextId("s"));
  let cur = obj[k] ?? fallback ?? "";
  if (!options.some(([v]) => String(v) === String(cur)) && fallback != null) cur = fallback;     // missing or unknown value: show the default
  return <RadioGroup className="field pick" data-key={String(k)} aria-labelledby={lid + "l"} aria-describedby={hint ? lid + "h" : undefined} name={lid} value={String(cur)}
    onValueChange={v => {
      if (v == null) return;
      obj[k] = number ? Number(v) : v;
      if (item && item.verified) { item.verified = false; say("You changed this item, so its seal is lifted. Check it again."); }
      onPick && onPick(v);
      changed();
    }}>
    <div className="lblrow"><span className="lbl" id={lid + "l"}>{label}</span>{help ? <Tip text={help} about={label} /> : null}</div>
    {hint ? <div className="fhint" id={lid + "h"}>{hint}</div> : null}
    <div className="rotary">{options.map(([v, t, ic]) => <label key={String(v)}>
      <Radio className="sr" value={String(v)} render={<button value={String(v)} />} />
      <span>{ic ? <Icon name={ic} /> : null}{t}</span>
    </label>)}</div>
  </RadioGroup>;
}

/* A brass two-way switch (a ui-sdk switch underneath). */
export function Toggle({ id, label, on, onChange, describedby, state = true, keep }){
  return <label className="switch">
    <Switch id={id} className="ctl" checked={!!on} aria-describedby={describedby} onCheckedChange={v => onChange(v)} {...(keep ? { "data-keep": "" } : {})} />
    <span className="track" aria-hidden="true" /><span className="sl">{label}</span>{state ? <span className="state" aria-hidden="true" /> : null}
  </label>;
}

/* Source + the wax seal ("I checked this is correct") on every gradable item. */
export function VerifyRow({ item, name }){
  return <div className="verify">
    <Field label="Source" obj={item} k="source" placeholder="e.g. Textbook ch. 3, p. 45" />
    <label className="chk">
      <Checkbox className="ctl" checked={item.verified === true} onCheckedChange={(c, d) => {
        if (d?.source === "agent") { d.cancel(); return; }
        item.verified = c === true; changed();
        const st = ER.reviewStatus(S.cfg); say(`${name || "Item"} ${item.verified ? "marked as checked" : "is no longer marked as checked"}. ${st.verified} of ${st.total} checked.`);
      }} />
      <span className="spot" aria-hidden="true"><span className="wax"><Icon name="tick" /></span></span>
      <span className="w">I checked this is correct{name ? <span className="sr">{` (${name})`}</span> : null}</span>
    </label>
  </div>;
}

/* Ledger of entries: number in the margin, with move / delete marks; add at the foot. */
const keyFor = new WeakMap(); let keyN = 0;
export const objKey = o => { if (o && typeof o === "object") { if (!keyFor.has(o)) keyFor.set(o, "k" + (++keyN)); return keyFor.get(o); } return String(o); };
export function ListEditor({ list, item: renderItem, noun, blank, gradable = true, id }){
  const lower = noun.toLowerCase(), lid = id || lower.replace(/\W+/g, "-");
  // After a move the keyboard stays with the entry that moved, so it can be moved again.
  const move = (i, d) => {
    [list[i + d], list[i]] = [list[i], list[i + d]]; changed();
    const entry = document.querySelectorAll(`[data-ledger="${lid}"] > .entry`)[i + d];
    const btns = entry ? entry.querySelectorAll(".gut button") : [];
    const b = [btns[d < 0 ? 0 : 1], btns[d < 0 ? 1 : 0]].find(x => x && !x.disabled); if (b) b.focus();
    say(`${noun} ${i + 1} moved ${d < 0 ? "up" : "down"}. It is now ${lower} ${i + d + 1} of ${list.length}.`);
  };
  const del = async (it, i) => {
    const name = `${noun} ${i + 1}`, what = String(it.term || it.prompt || it.text || it.name || "").trim();
    if (!(await ask(`Delete ${lower} ${i + 1}?`, [what ? `“${what.length > 90 ? what.slice(0, 90) + "…" : what}”` : null, "This can't be undone."], { ok: `Delete ${lower}`, danger: true }))) return;
    list.splice(i, 1); changed();
    const left = document.querySelectorAll(`[data-ledger="${lid}"] > .entry`);
    (left.length ? left[Math.min(i, left.length - 1)].querySelector(".gut button.red") : document.querySelector(`[data-add="${lid}"]`))?.focus();
    say(`${name} deleted. ${list.length} left.`);
  };
  return <>
    <div className="ledger" data-ledger={lid}>{list.map((it, i) => {
      const name = `${noun} ${i + 1}`;
      return <div key={objKey(it)} className={"entry" + (gradable && it.verified ? " verified" : "")} role="group" aria-label={name}>
        <div className="gut">
          <div className="gut-id"><strong>{noun} <b>{i + 1}</b></strong>{gradable && it.verified ? <span className="vtag" aria-hidden="true"><Icon name="tick" />Checked</span> : null}</div>
          <div className="gut-acts">
            <button className="glyph" title="Move up" aria-label={`Move ${noun} ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" /></button>
            <button className="glyph" title="Move down" aria-label={`Move ${noun} ${i + 1} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)}><Icon name="down" /></button>
            <button className="glyph red" title="Delete" aria-label={`Delete ${noun} ${i + 1}`} onClick={() => del(it, i)}><Icon name="x" /></button>
          </div>
        </div>
        <div className="body">{renderItem(it, i)}{gradable ? <VerifyRow item={it} name={name} /> : null}</div>
      </div>;
    })}</div>
    <div className="actions"><button className="stamp" data-add={lid} onClick={() => {
      list.push(blank()); changed();
      const added = [...document.querySelectorAll(`[data-ledger="${lid}"] > .entry`)].pop();
      added?.querySelector(".body input,.body textarea")?.focus(); say(`${noun} ${list.length} added.`);
    }}><Icon name="plus" />{`Add ${lower}`}</button></div>
  </>;
}
export { rerender };
