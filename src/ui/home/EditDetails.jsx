import React, { useRef, useState } from 'react';
import { coverAt } from '../../lib/coverUrl.js';
import { Dialog } from './common.jsx';

/* A playlist's Edit Details: its cover, name and description. Nothing
   changes until Save. Click the cover to choose an image, or drop one on it;
   without one of its own a playlist shows the covers inside it. */

const CSS = `
.ped { display: grid; grid-template-columns: 172px minmax(0,1fr); gap: 18px; padding-top: 2px; }
.ped-cover { position: relative; display: block; width: 172px; height: 172px; border-radius: 10px; overflow: hidden; cursor: pointer; background: rgba(var(--st-fg-rgb), .07) center / cover no-repeat; box-shadow: 0 0 0 1px rgba(var(--st-fg-rgb), .08); }
.ped-cover.is-four { display: grid; grid-template-columns: 1fr 1fr; }
.ped-cover.is-four i { background: center / cover no-repeat; }
.ped-cover input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.ped-veil { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; font-size: 12.5px; font-weight: 700; color: #fff; background: rgba(0,0,0,.55); opacity: 0; transition: opacity .15s ease; }
.ped-cover:hover .ped-veil, .ped-cover:has(:focus-visible) .ped-veil, .ped-cover.is-drop .ped-veil, .ped-cover.is-bare .ped-veil { opacity: 1; }
.ped-cover.is-bare .ped-veil { background: transparent; }
.ped-cover.is-drop { box-shadow: 0 0 0 2px #fff; }
.ped-fields { display: flex; flex-direction: column; height: 172px; }
.ped-fields .st-eyebrow { display: block; margin-bottom: 6px; }
.ped-fields input { flex: none; margin-bottom: 12px; font-size: 14px; }
.ped-fields textarea { flex: 1; min-height: 0; resize: none; line-height: 1.45; font-size: 13.5px; }
.ped-bad { margin-top: 10px; color: rgb(245,160,160); }
@media (max-width: 560px) { .ped { grid-template-columns: 1fr; } .ped-cover { justify-self: center; } }
`;

/** An image file as a square JPEG, cropped to its middle, at most 900px. */
export function squareImage(file, max = 900) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      URL.revokeObjectURL(url);
      const side = Math.min(im.naturalWidth, im.naturalHeight);
      if (!side) { reject(new Error('empty')); return; }
      const c = document.createElement('canvas');
      c.width = Math.min(max, side);
      c.height = c.width;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      // A transparent PNG on the app's dark rather than on black.
      g.fillStyle = '#0a0a0b';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(im, (im.naturalWidth - side) / 2, (im.naturalHeight - side) / 2, side, side, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.92));
    };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
    im.src = url;
  });
}

export default function EditDetails({ playlist, covers = [], onSave, onClose }) {
  const [name, setName] = useState(playlist.name || '');
  const [desc, setDesc] = useState(playlist.description || '');
  const [art, setArt] = useState(playlist.coverArt || null);
  const [drop, setDrop] = useState(false);
  const [bad, setBad] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef(null);

  const take = async (f) => {
    if (!f) return;
    try { setArt(await squareImage(f)); setBad(''); } catch { setBad('That file couldn’t be read as an image.'); }
  };
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const r = await onSave({
      name: name.trim(),
      description: desc.trim(),
      ...(art !== (playlist.coverArt || null) ? { coverArt: art } : {}),
    });
    setBusy(false);
    if (r && r.ok === false) setBad('Couldn’t save that. Try again.');
    else onClose();
  };
  const four = !art && covers.length === 4;
  const shown = art || (!four ? covers[0] : null);
  return (
    <Dialog title="Edit Details" width={540} onClose={onClose} busy={busy}
      start={art ? <button type="button" className="st-dlg-btn is-secondary" onClick={() => setArt(null)}>Remove Cover</button> : null}
      actions={[
        { label: 'Cancel', onClick: onClose },
        { label: 'Save', kind: 'glass', disabled: !name.trim() || busy, onClick: save },
      ]}>
      <style>{CSS}</style>
      <div className="ped">
        <label className={`ped-cover${four ? ' is-four' : ''}${drop ? ' is-drop' : ''}${!shown && !four ? ' is-bare' : ''}`} title="Choose Image"
          style={shown ? { backgroundImage: `url("${shown.startsWith('data:') ? shown : coverAt(shown, 640)}")` } : undefined}
          onDragOver={(e) => { e.preventDefault(); setDrop(true); }}
          onDragLeave={() => setDrop(false)}
          onDrop={(e) => { e.preventDefault(); setDrop(false); take(e.dataTransfer.files?.[0]); }}>
          {four ? covers.map((u) => <i key={u} style={{ backgroundImage: `url("${coverAt(u, 300)}")` }} />) : null}
          <span className="ped-veil">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="M21 16l-5-5-8 8" /></svg>
            Choose Image
          </span>
          <input ref={file} type="file" accept="image/*" aria-label="Choose Image" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; take(f); }} />
        </label>
        <div className="ped-fields">
          <label className="st-eyebrow" htmlFor="ped-name">Name</label>
          <input id="ped-name" className="st-dlg-input" autoFocus maxLength={200} spellCheck={false} value={name}
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
          <label className="st-eyebrow" htmlFor="ped-desc">Description</label>
          <textarea id="ped-desc" className="st-dlg-input" maxLength={300} placeholder="Optional" value={desc} onChange={(e) => setDesc(e.target.value)} />
        </div>
      </div>
      {bad ? <div className="ped-bad" role="alert">{bad}</div> : null}
    </Dialog>
  );
}
