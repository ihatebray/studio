import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FONT_GROUPS, getAllPresets, loadFontPreview } from '../../lib/uiFonts.js';
import { addFontFiles, removeCustomFont } from '../../lib/customFonts.js';
import { Floating, useDismiss } from './SettingsKit.jsx';

/* Settings, Look: the font. Every option is drawn in its own face, so
   picking is by eye. Fonts you own (Modulus Pro and the like) are added as
   files and kept in the app, under My Fonts. */

/* ---- The compact picker (Settings, Look) --------------------------------
 * One row: the font in use, drawn in itself. Change opens a short list,
 * each font drawn in its own face, with a search, My Fonts, and adding
 * font files at the bottom. */

const PICK_CSS = `
.stf-pick { position: relative; display: inline-flex; }
.stf-pick-btn { display: flex; align-items: center; gap: 9px; height: 32px; padding: 0 11px 0 12px; min-width: 130px; border-radius: 8px; border: none; cursor: pointer;
  font-size: 14px; font-weight: 600; background: rgba(var(--st-fg-rgb), 0.08); color: var(--st-text, var(--text)); }
.stf-pick-btn:hover { background: rgba(var(--st-fg-rgb), 0.12); }
.stf-pick-btn .t { flex: 1; text-align: left; white-space: nowrap; }
.stf-pop { width: 280px; display: flex; flex-direction: column; overflow-y: hidden !important;
  padding: 5px; border-radius: var(--r-ctl-l, 12px); background: var(--surface); border: 1px solid var(--border);
  box-shadow: 0 22px 60px rgba(0, 0, 0, 0.7); animation: stFadeUp 0.13s ease both; box-sizing: border-box; }
.stf-pop input.st-input { display: block; box-sizing: border-box; margin: 2px 0 6px; width: 100%; height: 32px; flex: none; font-size: 13px; border-radius: 8px; padding: 0 10px; }
.stf-list { flex: 1; min-height: 0; overflow-y: auto; }
.stf-list h4 { margin: 8px 11px 4px; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: rgba(var(--st-fg-rgb), 0.45); }
.stf-opt { position: relative; display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 30px 7px 11px; border-radius: var(--r-ctl-s, 6px); border: 0; box-sizing: border-box;
  background: none; color: rgba(var(--st-fg-rgb), 0.9); font-size: 14.5px; text-align: left; cursor: pointer; transition: background 0.12s ease; }
.stf-opt:hover { background: rgba(var(--st-acc-rgb), 0.14); }
.stf-opt .nm { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.stf-opt.on::after { content: ''; position: absolute; right: 11px; top: 50%; margin-top: -7px; width: 14px; height: 14px; background: rgb(var(--st-acc-rgb));
  -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E") center/contain no-repeat;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E") center/contain no-repeat; }
.stf-opt .x { position: absolute; right: 6px; top: 50%; margin-top: -10px; width: 20px; height: 20px; border-radius: 6px; border: 0; background: none; color: rgba(var(--st-fg-rgb), 0.6);
  display: none; align-items: center; justify-content: center; cursor: pointer; }
.stf-opt:hover .x { display: flex; }
.stf-opt.on .x { right: 30px; }
.stf-opt .x:hover { color: #fff; background: rgba(var(--st-fg-rgb), 0.1); }
.stf-addf { margin: 6px 0 0; padding: 9px 11px 4px; border: 0; border-top: 1px solid rgba(var(--st-fg-rgb), 0.08); background: none; text-align: left; cursor: pointer;
  font-size: 13px; font-weight: 500; color: rgba(var(--st-fg-rgb), 0.6); }
.stf-addf:hover { color: var(--st-text, var(--text)); }
.stf-pop .stf-msg, .stf-pop .stf-empty { margin: 4px 11px; font-size: 12px; color: rgba(var(--st-fg-rgb), 0.55); }
`;

export function FontPicker({ uiFontId, onSetUiFontId }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const fileRef = useRef(null);
  const boxRef = useRef(null);
  const popRef = useRef(null);
  useDismiss(open, setOpen, boxRef, popRef);
  const presets = useMemo(() => getAllPresets(), [version]);
  const current = presets.find((p) => p.id === uiFontId) || presets.find((p) => !p.isCustom);
  useEffect(() => { if (open) presets.forEach((p) => loadFontPreview(p, p.label)); }, [open, presets]);
  useEffect(() => { if (current) loadFontPreview(current, current.label); }, [current]);
  const q = query.trim().toLowerCase();
  const shown = q ? presets.filter((p) => p.label.toLowerCase().includes(q)) : presets;
  const onFiles = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    setBusy(true); setMsg('');
    try {
      const { added, skipped } = await addFontFiles(files);
      setVersion((v) => v + 1);
      const parts = [];
      if (added.length) parts.push(`Added ${added.join(', ')}.`);
      if (skipped.length) parts.push(`Skipped ${skipped.map((s) => `${s.name} (${s.reason})`).join(', ')}.`);
      setMsg(parts.join(' '));
      if (added.length === 1) onSetUiFontId?.(`custom-${added[0].toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
    } catch (err) {
      setMsg(`Couldn’t add those files: ${err?.message || err}`);
    } finally { setBusy(false); }
  };
  const remove = async (p) => {
    await removeCustomFont(p.id);
    if (p.id === uiFontId) onSetUiFontId?.(presets.find((x) => !x.isCustom).id);
    setVersion((v) => v + 1);
  };
  return (
    <div className="stf-pick" ref={boxRef}>
      <style>{PICK_CSS}</style>
      <button type="button" className="stf-pick-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="t" style={{ fontFamily: current?.stack }}>{current?.label}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <Floating open={open} anchorRef={boxRef} popRef={popRef} className="stf-pop" role="listbox" label="Font" maxHeight={420} minWidth={280}>
          <input className="st-input" type="search" placeholder="Find a font" value={query} autoFocus
            onChange={(e) => setQuery(e.target.value)} aria-label="Find a font" />
          <div className="stf-list">
            {FONT_GROUPS.map((group) => {
              const list = shown.filter((p) => p.group === group);
              if (!list.length) return null;
              return (
                <div key={group}>
                  <h4>{group}</h4>
                  {list.map((p) => (
                    <div key={p.id} role="option" aria-selected={p.id === current?.id} tabIndex={0}
                      className={`stf-opt${p.id === current?.id ? ' on' : ''}`} style={{ fontFamily: p.stack }}
                      onClick={() => onSetUiFontId?.(p.id)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSetUiFontId?.(p.id); } }}>
                      <span className="nm">{p.label}</span>
                      {p.isCustom ? (
                        <button type="button" className="x" aria-label={`Remove ${p.label}`} title="Remove" onClick={(e) => { e.stopPropagation(); remove(p); }}>
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              );
            })}
            {q && !shown.length ? <div className="stf-empty">No font matches “{query}”.</div> : null}
          </div>
          <button type="button" className="stf-addf" disabled={busy} title="Pick all of a font’s files at once" onClick={() => fileRef.current?.click()}>
            {busy ? 'Adding…' : 'Add Font Files…'}
          </button>
          {msg ? <div className="stf-msg">{msg}</div> : null}
      </Floating>
      <input ref={fileRef} type="file" multiple accept=".woff2,.woff,.ttf,.otf" hidden onChange={onFiles} />
    </div>
  );
}
