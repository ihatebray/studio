/* The pieces Settings is built from: grouped cards of rows, the way
   system settings lay things out. A row is a label on the left and one
   control on the right. What a group does is said once, under it. */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** A menu or list that floats over the page instead of sitting inside it,
 *  so opening one near the bottom never makes the page longer or asks you to
 *  scroll. It opens below its button when there's room, above when there
 *  isn't, and its list gets as tall as the window allows. */
export function Floating({ open, anchorRef, popRef, className, maxHeight = 380, minWidth = 0, role, label, onMouseLeave, children }) {
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    if (!open) { setPos(null); return undefined; }
    const place = () => {
      const r = anchorRef.current?.getBoundingClientRect();
      if (!r) return;
      const gap = 6;
      const pad = 12;
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const below = vh - r.bottom - gap - pad;
      const above = r.top - gap - pad;
      const up = below < Math.min(maxHeight, 260) && above > below;
      setPos({
        position: 'fixed',
        right: Math.max(pad, vw - r.right),
        left: 'auto',
        top: up ? 'auto' : r.bottom + gap,
        bottom: up ? vh - r.top + gap : 'auto',
        minWidth: Math.max(minWidth, r.width),
        maxHeight: Math.max(140, Math.min(maxHeight, up ? above : below)),
        overflowY: 'auto',
        zIndex: 2000,
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, anchorRef, maxHeight, minWidth]);
  if (!open || !pos || typeof document === 'undefined') return null;
  return createPortal(
    <div ref={popRef} role={role} aria-label={label} className={className} style={pos} onMouseLeave={onMouseLeave}>{children}</div>,
    document.body,
  );
}

/** Closes a floating menu on a click outside both it and its button, or Esc. */
export function useDismiss(open, setOpen, ...refs) {
  useEffect(() => {
    if (!open) return undefined;
    const down = (e) => { if (!refs.some((r) => r.current && r.current.contains(e.target))) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** A card of rows, with an optional heading above and a note below. */
export function Group({ head, foot, children, k }) {
  return (
    <section className="sth-pg" data-k={k}>
      {head ? <div className="sth-pg-h">{head}</div> : null}
      <div className="sth-pg-c">{children}</div>
      {foot ? <p className="sth-pg-f">{foot}</p> : null}
    </section>
  );
}

/** One setting: its name (and a short status under it), then its control. */
export function Row({ label, sub, icon, k, children, onClick }) {
  return (
    <div className={`sth-pr${onClick ? ' is-link' : ''}`} data-k={k} onClick={onClick}>
      {icon || null}
      <span className="lbl"><b>{label}</b>{sub ? <small>{sub}</small> : null}</span>
      <span className="ctl">{children}</span>
    </div>
  );
}

/** A row that opens the rows under it, in place. */
export function Disclose({ label, value, open, onToggle, k, children }) {
  return (
    <>
      <div className="sth-pr is-link" data-k={k} role="button" tabIndex={0} aria-expanded={!!open}
        onClick={onToggle} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}>
        <span className="lbl"><b>{label}</b></span>
        <span className="ctl"><span className="sth-pr-val">{value}</span><Chevron open={open} /></span>
      </div>
      {open ? <div className="sth-pr-sub">{children}</div> : null}
    </>
  );
}

function Chevron({ open }) {
  return (
    <svg className={`sth-chev${open ? ' open' : ''}`} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
  );
}

/** Studio's drop-down: the button shows the choice, the menu is the same
 *  one the library's sort menu uses. Options: [value, label, icon?, note?]. */
export function Menu({ value, options, onPick, label, width = 0 }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const pop = useRef(null);
  useDismiss(open, setOpen, wrap, pop);
  const cur = options.find(([v]) => v === value) || options[0];
  return (
    <div className="sth-menu" ref={wrap}>
      <button type="button" className="sth-menu-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${cur?.[1] || ''}`}
        style={width ? { minWidth: width } : undefined} onClick={() => setOpen((o) => !o)}>
        {cur?.[2] ? <span className="ic">{cur[2]}</span> : null}
        <span className="t">{cur?.[1]}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <Floating open={open} anchorRef={wrap} popRef={pop} role="listbox" label={label} className="sth-libsortmenu sth-menu-pop" minWidth={196}>
          {options.map(([v, l, icon, note]) => (
            <button key={String(v)} type="button" role="option" aria-selected={v === value}
              className={`sth-libsortitem${v === value ? ' is-on' : ''}`}
              onClick={() => { setOpen(false); if (v !== value) onPick(v); }}>
              {icon ? <span className="ic">{icon}</span> : null}
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block' }}>{l}</span>
                {note ? <span className="sth-menu-note">{note}</span> : null}
              </span>
            </button>
          ))}
      </Floating>
    </div>
  );
}

/** A check box with its name beside it. */
export function Check({ on, onToggle, children }) {
  return (
    <button type="button" role="checkbox" aria-checked={!!on} className={`sth-check${on ? ' on' : ''}`} onClick={onToggle}>
      <i />{children}
    </button>
  );
}

export const KIT_CSS = `
.sth-pg { margin: 0 0 22px; }
.sth-pg-h { margin: 0 0 7px 12px; font-size: 12.5px; font-weight: 700; color: rgba(var(--st-fg-rgb), 0.6); }
.sth-pg-c { border-radius: var(--r-panel, 12px); background: var(--surface-raised); border: 1px solid var(--border); }
.sth-pg-f { margin: 7px 12px 0; font-size: 12px; line-height: 1.45; font-weight: 500; color: rgba(var(--st-fg-rgb), 0.45); }
.sth-pr { position: relative; display: flex; align-items: center; gap: 16px; min-height: 46px; padding: 8px 14px; box-sizing: border-box; }
.sth-pr + .sth-pr::before, .sth-pr-sub::before, .sth-pr-sub + .sth-pr::before, .sth-pr-note + .sth-pr::before { content: ''; position: absolute; top: 0; left: 14px; right: 0; height: 1px; background: rgba(var(--st-fg-rgb), 0.07); }
.sth-pr .lbl { flex: 1; min-width: 0; }
.sth-pr .lbl b { display: block; font-size: 13.5px; font-weight: 600; color: var(--st-text, var(--text)); }
.sth-pr .lbl small { display: block; margin-top: 1px; font-size: 12px; font-weight: 500; color: rgba(var(--st-fg-rgb), 0.45); }
.sth-pr .ctl { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; flex-shrink: 0; max-width: 70%; }
.sth-pr-ic { width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; flex: none; font-size: 12px; font-weight: 800; color: #111; }
.sth-pr.is-link { cursor: pointer; }
.sth-pr.is-link:hover { background: rgba(var(--st-fg-rgb), 0.03); }
.sth-pr-val { font-size: 13px; font-weight: 500; color: rgba(var(--st-fg-rgb), 0.5); }
.sth-chev { color: rgba(var(--st-fg-rgb), 0.45); transition: transform 0.2s ease; }
.sth-chev.open { transform: rotate(90deg); }
.sth-pr-sub { position: relative; background: rgba(0, 0, 0, 0.12); }
.sth-pr-sub .sth-pr { padding-left: 30px; }
.sth-pr-sub .sth-pr + .sth-pr::before { left: 30px; }
.sth-pr-note { position: relative; padding: 0 14px 10px; font-size: 12px; font-weight: 600; }
.sth-pr-note.ok { color: var(--success, #7be0b0); }
.sth-pr-note.bad { color: var(--danger, #ff8b8b); }
.sth-pg-c > :first-child { border-top-left-radius: inherit; border-top-right-radius: inherit; }
.sth-pg-c > :last-child { border-bottom-left-radius: inherit; border-bottom-right-radius: inherit; }
.sth-menu { position: relative; flex-shrink: 0; }
.sth-menu-btn { display: flex; align-items: center; gap: 9px; height: 32px; padding: 0 11px 0 12px; min-width: 130px; border-radius: 8px; border: none; cursor: pointer;
  font: inherit; font-size: 13px; font-weight: 600; background: rgba(var(--st-fg-rgb), 0.08); color: var(--st-text, var(--text)); }
.sth-menu-btn:hover { background: rgba(var(--st-fg-rgb), 0.12); }
.sth-menu-btn .t { flex: 1; text-align: left; white-space: nowrap; }
.sth-menu-btn .ic, .sth-menu-pop .sth-libsortitem .ic { display: inline-flex; align-items: center; }
.sth-libsortmenu.sth-menu-pop { flex-wrap: nowrap; }
.sth-menu-note { display: block; font-size: 11.5px; font-weight: 500; color: rgba(var(--st-fg-rgb), 0.45); margin-top: 1px; }
.sth-pr .st-segs { display: inline-flex; width: auto; gap: 0; padding: 2px; border-radius: 8px; background: rgba(var(--st-fg-rgb), 0.08); border: 0; }
.sth-pr .st-segs button { height: 28px; padding: 0 12px; border-radius: 6px; font-size: 12.5px; font-weight: 600; color: rgba(var(--st-fg-rgb), 0.7); display: inline-flex; align-items: center; gap: 6px; }
.sth-pr .st-segs button.on { background: rgba(var(--st-fg-rgb), 0.18); color: var(--st-text, var(--text)); font-weight: 700; box-shadow: 0 1px 2px rgba(0,0,0,0.3); }
.sth-pr .st-input { width: 150px; height: 32px; padding: 0 10px; font-size: 12.5px; border-radius: 8px; }
.sth-pr .st-btn { height: 32px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; }
.sth-check { display: inline-flex; align-items: center; gap: 8px; border: 0; background: none; padding: 0; cursor: pointer; font: inherit; font-size: 13px; font-weight: 600; color: var(--st-text, var(--text)); }
.sth-check i { width: 16px; height: 16px; border-radius: 4px; background: rgba(var(--st-fg-rgb), 0.1); box-shadow: inset 0 0 0 1px rgba(var(--st-fg-rgb), 0.22); display: grid; place-items: center; }
.sth-check.on i { background: var(--accent, #fff); box-shadow: none; }
.sth-check.on i::after { content: ''; width: 7px; height: 4px; border: solid var(--accent-ink, #111); border-width: 0 0 2px 2px; transform: rotate(-45deg) translate(1px, -1px); }
`;
