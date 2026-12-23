/* =========================================================================
 *  studio — New Releases
 *
 *  Every album, EP and single from the last two months by the artists you
 *  follow (in Studio, and on Spotify less any you've hidden), as rows of
 *  covers: Albums, Singles and EPs, and what's Coming Soon.
 *
 *  A release's songs open one of two ways (Settings → Library):
 *    'below'  a panel unfolds under the row, in the cover's color
 *    'side'   the panel slides out from behind the cover, along the row
 *  A one-song release has nothing to open, so clicking it plays it.
 *
 *  Following is a small menu: a search and an A to Z list.
 *
 *  Everything that moves here shares one curve (EASE): the panels, the covers
 *  they push along, and the scrolling that keeps an opened release in view.
 * ========================================================================= */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  useStudioFollows, useHiddenArtists, followArtist, unfollowArtist, setArtistHidden,
} from '../../lib/studioFollows.js';
import { ago, cx, fmtMs } from '../../lib/format.js';
import { BoundedMap } from '../../lib/boundedMap.js';
import { ArtistLinks, PauseIcon } from '../sharedUI.jsx';
import { PlayingBars } from './common.jsx';
import {
  Art, CSS as SHARED_CSS, FeedError, Icon, LimitBanner, Note, SaveButton,
  cdKey, countdownAlbum, countdownPanelItem, loadCollection, releaseTime, releaseWhen,
  useCountdowns, useCoverTint, useFeed, useShelfPrefs,
} from '../MySpotify.jsx';

/* ---------------------------------------------------------------- motion */

const MOVE_MS = 460;
const EASE = [0.4, 0, 0.1, 1];

/** EASE as a function, for scrolling in step with the CSS transitions. */
function ease(x) {
  let lo = 0; let hi = 1; let t = x;
  for (let i = 0; i < 18; i += 1) {
    t = (lo + hi) / 2;
    const at = 3 * (1 - t) * (1 - t) * t * EASE[0] + 3 * (1 - t) * t * t * EASE[2] + t * t * t;
    if (at < x) lo = t; else hi = t;
  }
  return 3 * (1 - t) * (1 - t) * t * EASE[1] + 3 * (1 - t) * t * t * EASE[3] + t * t * t;
}

const slides = new WeakMap(); // element → its running slide
/** Scroll `el` to `to`. A newer slide, or scrolling it yourself, takes over. */
function slide(el, prop, to) {
  slides.get(el)?.();
  if (Math.abs(el[prop] - to) < 1) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { el[prop] = to; return; }
  const from = el[prop];
  const t0 = performance.now();
  let raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    el.removeEventListener('wheel', stop);
    el.removeEventListener('pointerdown', stop);
    slides.delete(el);
  };
  const step = (now) => {
    const k = Math.min(1, Math.max(0, (now - t0) / MOVE_MS));
    el[prop] = from + (to - from) * ease(k);
    if (k < 1) raf = requestAnimationFrame(step); else stop();
  };
  slides.set(el, stop);
  el.addEventListener('wheel', stop, { passive: true });
  el.addEventListener('pointerdown', stop);
  raf = requestAnimationFrame(step);
}

/** True while open, and for `ms` after closing so it can animate out. */
function useLinger(open, ms) {
  const [on, setOn] = useState(open);
  useEffect(() => {
    if (open) { setOn(true); return undefined; }
    const t = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(t);
  }, [open, ms]);
  return open || on;
}

function useWidth(ref) {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setW(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/* ----------------------------------------------------------------- style */

const CURVE = `${MOVE_MS}ms cubic-bezier(${EASE.join(', ')})`;
const CSS = `
.nr-scroll { position: absolute; inset: 0; overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; overflow-anchor: none; }
.nr { --pad: 32px; --gap: 18px; display: flex; flex-direction: column; gap: 18px; padding: 24px var(--pad) 44px; box-sizing: border-box; min-height: 100%; }
.nr.is-narrow { --pad: 24px; --gap: 16px; padding-top: 18px; }
.nr-rows { position: relative; display: flex; flex-direction: column; gap: 30px; }
.nr-rows > .msp-note { margin-top: 48px; }

/* refresh and Following, level with the first row's title */
.nr-tools { position: absolute; top: -5px; right: -12px; z-index: 6; display: flex; align-items: center; gap: 2px; }
.nr-tools .st-icon-btn { width: 36px; height: 36px; }
.nr-fbtn { display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 13px; border: none; border-radius: var(--r-ctl-m, 10px); background: transparent; cursor: pointer;
  color: var(--text-dim); font: inherit; font-size: 13.5px; font-weight: 700; transition: background 0.14s ease, color 0.14s ease; }
.nr-fbtn:hover, .nr-fbtn[aria-expanded="true"] { background: rgba(var(--st-fg-rgb), 0.09); color: var(--st-text, #fff); }

/* a row of covers */
.nr-row { position: relative; }
.nr-h { display: flex; align-items: center; gap: 12px; height: 26px; margin-bottom: 14px; }
.nr-h h3 { margin: 0; font-size: 20px; line-height: 26px; font-weight: 700; letter-spacing: -0.012em; color: var(--st-text, var(--text)); }
.nr-h .nr-unhide { padding: 0; border: none; background: none; cursor: pointer; font: inherit; font-size: 12.5px; font-weight: 600; color: var(--text-faint); }
.nr-h .nr-unhide:hover { color: var(--st-text, #fff); }
.nr-arrows { position: absolute; right: 0; top: -3px; display: flex; gap: 2px; opacity: 0; transition: opacity 0.16s ease; }
.nr-rows > .nr-tools + .nr-row .nr-arrows { right: 154px; }
.nr-row:hover .nr-arrows, .nr-arrows:focus-within { opacity: 1; }
.nr-shelf { display: flex; gap: var(--gap); overflow-x: auto; overflow-y: hidden; scrollbar-width: none; margin: 0 calc(var(--pad) * -1); padding: 0 var(--pad); }
.nr-shelf::-webkit-scrollbar { display: none; }
.nr-tile { flex: 0 0 var(--w); min-width: 0; transition: flex-basis ${CURVE}; }
.nr-tile.is-open { flex-basis: calc(var(--w) + var(--x)); }

/* The cover sits on top of its songs' panel and keeps its own shape the whole
   way: the panel lies under it, the same size, and slides out from beneath. */
.nr-slv { position: relative; height: var(--w); }
.nr-box { position: relative; z-index: 1; width: var(--w); height: var(--w); }
.nr-open { display: block; width: 100%; height: 100%; padding: 0; border: none; background: none; border-radius: var(--r-art, 8px); cursor: pointer; }
.nr-open .msp-art { display: block; width: 100%; height: 100%; border-radius: var(--r-art, 8px); }
.nr-tk { position: absolute; inset: 0; border-radius: var(--r-art, 8px); overflow: hidden; background: rgb(var(--k, 27, 27, 30)); transition: background-color 0.2s ease; }
.nr-tk-in { position: absolute; left: var(--w); top: 0; width: var(--x); height: 100%; box-sizing: border-box; padding: 8px; display: grid; grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr); gap: 0 6px; align-content: safe center; overflow-y: auto; scrollbar-width: thin; opacity: 0; transition: opacity 0.3s ease 0.06s; animation: nrIn 0.22s ease; }
.is-open .nr-tk-in { opacity: 1; }
@keyframes nrIn { from { opacity: 0; } }

.nr-cap { display: flex; gap: 12px; padding-top: 10px; }
.nr-cap-t { width: var(--w); flex: none; min-width: 0; }
.nr-cap .t, .nr-cap .a, .nr-cap .d { display: block; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nr-cap .t { padding: 0; border: none; background: none; text-align: left; cursor: pointer; font: inherit; font-size: 14px; font-weight: 700; color: var(--st-text, var(--text)); }
.nr-cap .a { margin-top: 1px; font-size: 13px; color: var(--text-dim); }
.nr-cap .d { margin-top: 2px; font-size: 12.5px; color: var(--text-faint); }
.nr-cap .nr-act { margin-left: auto; opacity: 0; pointer-events: none; transition: opacity 0.16s ease, background 0.14s ease; }
.is-open > .nr-cap .nr-act { opacity: 1; pointer-events: auto; transition: opacity 0.24s ease 0.2s, background 0.14s ease; }

/* on the cover: play, and save for a one-song release */
.nr-g { position: absolute; bottom: 8px; width: 32px; height: 32px; padding: 0; border: none; border-radius: 9px; display: flex; align-items: center; justify-content: center; cursor: pointer;
  background: rgba(12,12,14,0.58); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); color: #fff;
  opacity: 0; transform: translateY(4px); transition: opacity 0.16s ease, transform 0.2s cubic-bezier(0.22,1,0.36,1), background 0.14s ease; }
.nr-g:hover { background: rgba(12,12,14,0.8); }
.nr-g.is-play { right: 8px; }
.nr-g.is-save { left: 8px; }
.nr-g.is-x { left: auto; right: 8px; bottom: auto; top: 8px; width: 26px; height: 26px; border-radius: 8px; transform: none; }
.nr-box:hover .nr-g, .nr-g:focus-visible, .nr-g:focus-within, .nr-g.is-on { opacity: 1; transform: none; }

/* a song */
.nr-s { display: flex; align-items: center; min-width: 0; border-radius: 7px; color: rgba(255,255,255,0.9); transition: background 0.12s ease; }
.nr-s:hover, .nr-s:focus-within { background: rgba(255,255,255,0.1); }
.nr-s-b { flex: 1; min-width: 0; height: 100%; display: grid; grid-template-columns: 20px minmax(0, 1fr) auto; align-items: center; gap: 8px; padding: 0 0 0 8px; border: none; background: none;
  cursor: pointer; text-align: left; font: inherit; font-size: 13.5px; font-weight: 600; color: inherit; }
.nr-s .n { display: flex; align-items: center; justify-content: center; font-size: 12.5px; color: rgba(255,255,255,0.62); font-variant-numeric: tabular-nums; }
.nr-s .n .pl { display: none; color: #fff; }
.nr-s:hover .n .pl { display: flex; }
.nr-s:hover .n .num { display: none; }
.nr-s .nm { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nr-s .nm small { margin-left: 8px; font-size: 12px; font-weight: 500; color: rgba(255,255,255,0.6); }
.nr-s .e { display: inline-block; margin-right: 6px; padding: 0 4px; border-radius: 3px; font-size: 9px; font-weight: 800; line-height: 14px; background: rgba(255,255,255,0.18); color: rgba(255,255,255,0.8); vertical-align: 1px; }
.nr-s time { font-size: 12.5px; color: rgba(255,255,255,0.62); font-variant-numeric: tabular-nums; }
.nr-s.is-on { color: #fff; }
.nr-s.is-on .nm { font-weight: 700; }
.nr-s.is-off { opacity: 0.45; }
.nr-s.is-off .nr-s-b { cursor: default; }
.nr-tight .nr-s time { display: none; }
.nr .msp-save { width: 30px; height: 100%; min-height: 24px; flex: none; border: none; border-radius: 7px; background: none; opacity: 1; color: rgba(255,255,255,0.6); }
.nr .msp-save:hover { background: none; color: #fff; }
.nr .msp-save.is-saved { color: rgb(143,220,164); }
.nr .msp-save.is-saved svg { animation: nrPop 0.24s cubic-bezier(0.22,1,0.36,1); }
@keyframes nrPop { from { transform: scale(0.5); opacity: 0; } }
.nr .nr-g .msp-save { width: 100%; color: #fff; }
.nr-wait { height: 12px; margin: auto 8px; border-radius: 6px; background: rgba(255,255,255,0.1); animation: nrWait 1.1s ease-in-out infinite alternate; }
@keyframes nrWait { to { opacity: 0.45; } }
.nr-err { padding: 10px; font-size: 13px; color: rgba(255,255,255,0.8); }
.nr-act { display: inline-flex; align-items: center; gap: 7px; height: 32px; padding: 0 10px; border: none; border-radius: var(--r-ctl-s, 8px); background: none; cursor: pointer; white-space: nowrap;
  font: inherit; font-size: 13px; font-weight: 700; color: rgba(255,255,255,0.88); transition: background 0.14s ease, color 0.14s ease; }
.nr-act:hover { background: rgba(255,255,255,0.1); color: #fff; }
.nr-act:disabled { opacity: 0.45; cursor: default; background: none; }
.nr-act.is-done, .nr-act.is-done:hover { color: rgb(143,220,164); background: none; opacity: 1; }

/* the songs, unfolded under their row */
.nr-dw { height: 0; overflow: hidden; transition: height ${CURVE}; }
.nr-dw-in { position: relative; padding-top: 18px; }
.nr-notch { position: absolute; left: 0; top: 10px; width: 18px; height: 18px; border-radius: 4px 0 0 0; background: rgb(var(--k, 27, 27, 30)); transform: translateX(var(--nx, 40px)) rotate(45deg);
  transition: transform ${CURVE}, background-color ${CURVE}, opacity 0.16s ease; }
.nr-dw.is-live .nr-notch { transition: background-color ${CURVE}, opacity 0.16s ease; }
.nr-pan { position: relative; border-radius: var(--r-panel, 14px); overflow: hidden; background: rgb(var(--k, 27, 27, 30)); transition: background-color ${CURVE}; }
[data-dark] .nr-pan, [data-dark] .nr-notch { background: #18181b; }
[data-dark] .nr-tk { background: #1b1b1e; }
.nr-pan-in { padding: 18px 14px 14px; animation: nrIn 0.28s ease 0.05s both; }
.nr-pan-h { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; padding: 0 0 12px 10px; }
.nr-pan-t { flex: 1 1 200px; min-width: 0; }
.nr-pan-t b { display: block; font-size: 22px; line-height: 1.2; font-weight: 700; letter-spacing: -0.018em; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nr-pan-t span { display: block; margin-top: 2px; font-size: 13.5px; font-weight: 600; color: rgba(255,255,255,0.74); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nr-pan-a { display: flex; align-items: center; gap: 2px; }
.nr-list { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 0 14px; }
.nr-list .nr-s-b { grid-template-columns: 24px minmax(0, 1fr) auto; padding-left: 6px; font-size: 14px; }
.nr-list .msp-save { width: 36px; }

/* Following */
.nr-menu { position: absolute; top: calc(100% + 6px); right: 0; width: 288px; border-radius: var(--r-ctl-l, 12px); overflow: hidden; background: var(--surface); border: 1px solid var(--border);
  box-shadow: 0 22px 60px rgba(0,0,0,0.7); animation: nrMenu 0.2s cubic-bezier(0.22,1,0.36,1); }
.nr-menu.is-out { opacity: 0; pointer-events: none; transition: opacity 0.13s ease-in; }
@keyframes nrMenu { from { opacity: 0; transform: translateY(-6px); } }
.nr-find { display: flex; align-items: center; gap: 10px; height: 46px; padding: 0 14px; color: var(--text-faint); border-bottom: 1px solid var(--border); cursor: text; }
.nr-find input { flex: 1; min-width: 0; border: none; outline: none; background: none; padding: 0; font: inherit; font-size: 14px; font-weight: 600; color: var(--text); }
.nr-find input::placeholder { color: var(--text-faint); }
.nr-people { max-height: 324px; overflow-y: auto; padding: 6px; scrollbar-width: thin; }
.nr.is-narrow .nr-people { max-height: 286px; }
.nr-p { display: flex; align-items: center; gap: 6px; height: 46px; padding: 0 6px 0 8px; border-radius: 9px; transition: background 0.12s ease; }
.nr-p:hover { background: rgba(255,255,255,0.07); }
.nr-p .who { flex: 1; min-width: 0; height: 100%; display: flex; align-items: center; gap: 12px; padding: 0; border: none; background: none; cursor: pointer; text-align: left; font: inherit; font-size: 14px; font-weight: 600; color: var(--text); transition: opacity 0.16s ease; }
.nr-p .who > span:last-child { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nr-p .msp-art { width: 32px; height: 32px; flex: none; }
.nr-p.is-no .who { opacity: 0.7; }
.nr-p .st-icon-btn { width: 32px; height: 32px; }
.nr-p .no { display: none; }
.nr-p .st-icon-btn:hover .yes { display: none; }
.nr-p .st-icon-btn:hover .no { display: flex; }
.nr-p .yes { display: flex; }
.nr-none { padding: 16px 10px; font-size: 13.5px; color: var(--text-dim); }
@media (prefers-reduced-motion: reduce) { .nr *, .nr { transition: none !important; animation: none !important; } }
`;

/* ------------------------------------------------------------- releases */

const isAlbum = (r) => r.type === 'album' || r.type === 'compilation';
const kindOf = (r) => (r.type === 'single' ? (r.totalTracks > 3 ? 'EP' : 'Single') : r.type === 'compilation' ? 'Compilation' : r.type === 'ep' ? 'EP' : 'Album');
const itemOf = (r) => ({ kind: 'album', id: r.albumId, name: r.name, sub: `${kindOf(r)} · ${r.artists}`, image: r.albumArtUrl || r.thumbUrl, label: kindOf(r) });
/** "Fri, Dec 18", with the year when it isn't this one. */
function dayOf(at) {
  const d = at instanceof Date ? at : new Date(`${at}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric',
    ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
  });
}

/* Tracklists opened here, kept for the session. */
const tracksCache = new BoundedMap(80);
const inFlight = new Map();
function tracksOf(r) {
  if (tracksCache.has(r.albumId)) return Promise.resolve(tracksCache.get(r.albumId));
  if (!inFlight.has(r.albumId)) {
    inFlight.set(r.albumId, loadCollection(itemOf(r))
      .then((rows) => { tracksCache.set(r.albumId, rows || []); return rows || []; })
      .finally(() => inFlight.delete(r.albumId)));
  }
  return inFlight.get(r.albumId);
}

/** A release's songs, fetched once `on`. */
function useTracks(release, on) {
  const id = release?.albumId;
  const [got, setGot] = useState({ id: null, rows: null, err: null });
  useEffect(() => {
    if (!on || !release || tracksCache.has(id)) return undefined;
    let live = true;
    tracksOf(release).then(
      (rows) => { if (live) setGot({ id, rows, err: null }); },
      (e) => { if (live) setGot({ id, rows: null, err: String(e?.message || e) }); },
    );
    return () => { live = false; };
  }, [id, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return { rows: tracksCache.get(id) || (got.id === id ? got.rows : null), err: got.id === id ? got.err : null };
}

/** The panel's color: the cover's own, holding the last one while a new
 *  cover is read so it never flashes grey between two albums. */
function useTint(url) {
  const tint = useCoverTint(url);
  const last = useRef(null);
  if (tint) last.current = tint;
  return tint || last.current;
}

/* --------------------------------------------------------------- pieces */

function Song({ row, i, rows, release, bridge }) {
  const on = bridge.isCurrent(row);
  const context = itemOf(release);
  const play = () => { if (!row.notOut) bridge.playRows(rows, i, { context }); };
  return (
    <div className={cx('nr-s', on && 'is-on', row.notOut && 'is-off')}
      onContextMenu={(e) => bridge.openMenu?.(e, { ...row, album: row.album || release.name, albumId: row.albumId || release.albumId })}>
      <button type="button" className="nr-s-b" onClick={play} title={row.notOut ? 'Not out yet' : row.title}>
        <span className="n">{on ? <PlayingBars playing={bridge.isPlaying} /> : <><span className="num">{i + 1}</span><span className="pl">{Icon.play(11)}</span></>}</span>
        <span className="nm">
          {row.explicit ? <span className="e">E</span> : null}{row.title}
          {row.artists && row.artists !== release.artists ? <small>{row.artists}</small> : null}
        </span>
        <time>{fmtMs(row.durationMs)}</time>
      </button>
      {row.notOut ? null : <SaveButton state={bridge.saveState(row)} onSave={() => bridge.saveRow(row)} />}
    </div>
  );
}

function Songs({ release, rows, err, bridge }) {
  if (err) return <div className="nr-err">{err}</div>;
  if (!rows) return Array.from({ length: Math.max(1, release.totalTracks || 4) }, (_, i) => <span key={i} className="nr-wait" />);
  if (!rows.length) return <div className="nr-err">No songs to show yet.</div>;
  return rows.map((row, i) => <Song key={`${row.spotifyId}:${i}`} row={row} i={i} rows={rows} release={release} bridge={bridge} />);
}

function SaveAll({ rows, bridge }) {
  const able = (rows || []).filter((r) => !r.notOut);
  const left = able.filter((r) => !bridge.saveState(r));
  const done = able.length > 0 && !left.length;
  return (
    <button type="button" className={cx('nr-act', done && 'is-done')} disabled={!left.length} onClick={() => left.forEach((r) => bridge.saveRow(r))}>
      {done ? Icon.check(14) : Icon.plus(13)} {done ? 'Saved' : 'Save All'}
    </button>
  );
}

/* Save for a one-song release, on its cover. Until its song has been
   fetched, whether you have it is judged by its name (the song is named for
   the single); the song itself is fetched when you save. */
function SingleSave({ release, bridge }) {
  const [busy, setBusy] = useState(false);
  const row = tracksCache.get(release.albumId)?.[0];
  const state = busy ? 'busy' : bridge.saveState(row || { title: release.name, artists: release.artists, album: release.name });
  const save = () => {
    setBusy(true);
    tracksOf(release).then((rows) => { if (rows[0]) bridge.saveRow(rows[0]); }).catch(() => {}).finally(() => setBusy(false));
  };
  return <span className={cx('nr-g is-save', state && 'is-on')}><SaveButton state={state} onSave={save} /></span>;
}

function Caption({ name, onName, artists, detail, children }) {
  return (
    <div className="nr-cap">
      <div className="nr-cap-t">
        <button type="button" className="t" title={name} onClick={onName}>{name}</button>
        <span className="a">{artists}</span>
        <span className="d">{detail}</span>
      </div>
      {children}
    </div>
  );
}

/** One release. `side`: its songs slide out from behind it when `open`. */
function Tile({ r, w, room, gap, open, side, bridge, onToggle }) {
  const one = r.totalTracks === 1;
  const sideOpen = side && open;
  const showing = useLinger(sideOpen, MOVE_MS + 20);
  const [near, setNear] = useState(false); // hovered: read the cover's color ahead of the click
  const { rows, err } = useTracks(r, open);
  const tint = useTint(!one && (near || showing) ? r.thumbUrl || r.albumArtUrl : null);
  const current = (rows || []).some((x) => bridge.isCurrent(x));
  const ref = useRef(null);

  const n = rows?.length || r.totalTracks || 4;
  /* Two columns past six songs, three past fourteen when they fit. */
  const cols = n > 14 && room - w >= 720 ? 3 : n > 6 ? 2 : 1;
  const x = Math.max(200, Math.min([0, 300, 540, 760][cols], room - w));

  /* Bring the whole of it into view along the row, allowing for another
     release in the row closing at the same time. */
  useEffect(() => {
    const el = ref.current;
    const shelf = el?.parentElement;
    if (!sideOpen || !shelf) return;
    const at = [...shelf.children].indexOf(el) * (w + gap);
    const end = at + w + x - room;
    if (at < shelf.scrollLeft) slide(shelf, 'scrollLeft', at);
    else if (end > shelf.scrollLeft) slide(shelf, 'scrollLeft', Math.min(at, end));
  }, [sideOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const play = async () => {
    if (current && bridge.togglePlay) { bridge.togglePlay(); return; }
    try {
      const list = await tracksOf(r);
      if (list.length) bridge.playRows(list, 0, { context: itemOf(r) });
    } catch { if (!one && !open) onToggle(r.albumId); }
  };
  /* A one-song release is a song, so right-click gives the song menu, once
     its song is fetched, where you clicked. */
  const menu = async (e) => {
    if (!one) { bridge.openItemMenu?.(e, itemOf(r)); return; }
    e.preventDefault();
    const at = { clientX: e.clientX, clientY: e.clientY, preventDefault() {}, stopPropagation() {} };
    try {
      const row = (await tracksOf(r))[0];
      if (row) bridge.openMenu?.(at, { ...row, album: row.album || r.name, albumId: row.albumId || r.albumId });
    } catch { /* nothing to show */ }
  };
  const act = one ? play : () => onToggle(r.albumId);
  const paused = current && !bridge.isPlaying;
  return (
    <div ref={ref} className={cx('nr-tile', sideOpen && 'is-open')} data-release={r.albumId} style={{ '--x': `${x}px`, ...(tint ? { '--k': tint } : null) }}>
      <div className="nr-slv" onPointerEnter={() => setNear(true)} onPointerLeave={() => setNear(false)}>
        {showing ? (
          <div className="nr-tk">
            <div className={cx('nr-tk-in', cols > 1 && x / cols < 220 && 'nr-tight')} style={{ gridTemplateRows: `repeat(${Math.ceil(n / cols)}, minmax(26px, 36px))` }}>
              <Songs release={r} rows={rows} err={err} bridge={bridge} />
            </div>
          </div>
        ) : null}
        <div className="nr-box" onContextMenu={menu}>
          <button type="button" className="nr-open" onClick={act} aria-expanded={one ? undefined : open} aria-label={`${one ? 'Play' : 'Songs on'} ${r.name} by ${r.artists}`}>
            <Art src={r.albumArtUrl || r.thumbUrl} px={w > 180 ? 640 : 300} />
          </button>
          {one ? <SingleSave release={r} bridge={bridge} /> : null}
          <button type="button" className={cx('nr-g is-play', current && 'is-on')} onClick={play}
            title={current && !paused ? 'Pause' : 'Play'} aria-label={`${current && !paused ? 'Pause' : 'Play'} ${r.name}`}>
            {current && !paused ? <PauseIcon size={13} /> : Icon.play(13)}
          </button>
        </div>
      </div>
      <Caption name={r.name} onName={act} detail={`${isAlbum(r) && r.type === 'album' ? '' : `${kindOf(r)} · `}${dayOf(r.releaseDate)}`}
        artists={<ArtistLinks names={r.artists} ids={r.artistIds} onOpen={bridge.onOpenArtist} />}>
        {showing ? <SaveAll rows={rows} bridge={bridge} /> : null}
      </Caption>
    </div>
  );
}

/** The songs, unfolded under the row. It stays put when you pick another
 *  release in the same row: the color, the pointer and the songs change. */
function Drawer({ r, open, shelf, w, bridge, onClose }) {
  const outer = useRef(null);
  const inner = useRef(null);
  const [h, setH] = useState(0);
  const [nx, setNx] = useState(null); // where the pointer is, or null while its cover is scrolled away
  const [live, setLive] = useState(false); // following the row as it scrolls, so no easing
  const { rows, err } = useTracks(r, open);
  const tint = useTint(r.thumbUrl || r.albumArtUrl);
  const width = useWidth(inner);

  useLayoutEffect(() => {
    const el = inner.current;
    void outer.current.offsetHeight; // settle at zero first, so opening has somewhere to start from
    const read = () => setH(el.offsetHeight);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const point = useCallback(() => {
    const tile = shelf.current?.querySelector(`[data-release="${r.albumId}"]`);
    if (!tile || !outer.current) return;
    const box = outer.current.getBoundingClientRect();
    const at = tile.getBoundingClientRect().left - box.left + w / 2 - 9;
    setNx(at < 8 || at > box.width - 26 ? null : Math.max(16, Math.min(box.width - 34, at)));
  }, [r.albumId, shelf, w]);
  useLayoutEffect(() => { point(); }, [point, width]);
  useEffect(() => {
    const el = shelf.current;
    if (!el) return undefined;
    let t = 0;
    const move = () => { setLive(true); point(); clearTimeout(t); t = setTimeout(() => setLive(false), 120); };
    el.addEventListener('scroll', move, { passive: true });
    return () => { el.removeEventListener('scroll', move); clearTimeout(t); };
  }, [point, shelf]);

  /* Bring all of it into view as it opens, allowing for one above that's
     closing, and never pushing its own cover off the top. */
  useLayoutEffect(() => {
    const page = outer.current?.closest('.nr-scroll');
    const tile = shelf.current?.querySelector(`[data-release="${r.albumId}"]`);
    if (!open || !page || !tile) return;
    let above = 0;
    for (const d of page.querySelectorAll('.nr-dw:not(.is-open)')) {
      if (d.compareDocumentPosition(outer.current) & Node.DOCUMENT_POSITION_FOLLOWING) above += d.offsetHeight;
    }
    const zero = page.getBoundingClientRect().top - page.scrollTop + above;
    const top = tile.getBoundingClientRect().top - zero;
    const end = outer.current.getBoundingClientRect().top - zero + inner.current.offsetHeight + 14;
    slide(page, 'scrollTop', Math.max(0, Math.min(top - 12, Math.max(end - page.clientHeight, page.scrollTop - above))));
  }, [r.albumId, open]); // eslint-disable-line react-hooks/exhaustive-deps

  const n = rows?.length || r.totalTracks || 4;
  const cols = width >= 900 && n > 10 ? 3 : width >= 500 && n > 3 ? 2 : 1;
  const mins = Math.round((rows || []).reduce((a, x) => a + (x.durationMs || 0), 0) / 60000);
  const context = itemOf(r);
  return (
    <div ref={outer} className={cx('nr-dw', open && 'is-open', live && 'is-live')} style={{ height: open ? h : 0, ...(tint ? { '--k': tint } : null), ...(nx != null ? { '--nx': `${nx}px` } : null) }}>
      <div ref={inner} className="nr-dw-in">
        <i className="nr-notch" aria-hidden style={{ opacity: nx == null ? 0 : 1 }} />
        <section className="nr-pan" aria-label={`Songs on ${r.name}`}>
          <div key={r.albumId} className="nr-pan-in">
            <div className="nr-pan-h">
              <div className="nr-pan-t">
                <b title={r.name}>{r.name}</b>
                <span>{r.artists} · {n} song{n === 1 ? '' : 's'}{mins ? ` · ${mins} min` : ''}</span>
              </div>
              <div className="nr-pan-a">
                <button type="button" className="nr-act" disabled={!rows?.length} onClick={() => bridge.playRows(rows, 0, { context })}>{Icon.play(11)} Play</button>
                <button type="button" className="nr-act" disabled={!rows?.length} onClick={() => bridge.playRows(rows, 0, { shuffle: true, context })}>{Icon.shuffle(14)} Shuffle</button>
                <SaveAll rows={rows} bridge={bridge} />
                <button type="button" className="st-icon-btn is-sm" onClick={onClose} title="Close" aria-label="Close">{Icon.close(13)}</button>
              </div>
            </div>
            <div className="nr-list" style={{ gridTemplateRows: `repeat(${Math.ceil(n / cols)}, 38px)` }}>
              <Songs release={r} rows={rows} err={err} bridge={bridge} />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

/** A titled row of covers, scrolled sideways, with its arrows. */
function Shelf({ title, w, extra = null, shelf, count, children, after = null }) {
  const room = useWidth(shelf);
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const el = shelf.current;
    if (el) setMore(el.scrollWidth > el.clientWidth + 4);
  }, [room, count, w, shelf]);
  const go = (dir) => {
    const el = shelf.current;
    slide(el, 'scrollLeft', Math.max(0, Math.min(el.scrollWidth - el.clientWidth, el.scrollLeft + dir * el.clientWidth * 0.8)));
  };
  return (
    <section className="nr-row" aria-label={title} style={{ '--w': `${w}px` }}>
      <div className="nr-h"><h3>{title}</h3>{extra}</div>
      {more ? (
        <div className="nr-arrows">
          <button type="button" className="st-icon-btn is-sm" onClick={() => go(-1)} aria-label={`Scroll ${title} back`}><span style={{ display: 'flex', transform: 'rotate(90deg)' }}>{Icon.chevron(16)}</span></button>
          <button type="button" className="st-icon-btn is-sm" onClick={() => go(1)} aria-label={`Scroll ${title} forward`}><span style={{ display: 'flex', transform: 'rotate(-90deg)' }}>{Icon.chevron(16)}</span></button>
        </div>
      ) : null}
      <div className="nr-shelf" ref={shelf}>{children}</div>
      {after}
    </section>
  );
}

function ReleaseRow({ title, items, w, pad, gap, openId, side, bridge, onToggle }) {
  const shelf = useRef(null);
  const room = useWidth(shelf) - pad * 2;
  const cur = side ? null : items.find((r) => r.albumId === openId) || null;
  const last = useRef(null);
  if (cur) last.current = cur;
  const unfolded = useLinger(!!cur, MOVE_MS + 20);
  return (
    <Shelf title={title} w={w} shelf={shelf} count={items.length}
      after={unfolded && last.current ? <Drawer r={cur || last.current} open={!!cur} shelf={shelf} w={w} bridge={bridge} onClose={() => onToggle(null)} /> : null}>
      {items.map((r) => (
        <Tile key={r.albumId} r={r} w={w} room={room} gap={gap} open={openId === r.albumId} side={side} bridge={bridge} onToggle={onToggle} />
      ))}
    </Shelf>
  );
}

/** Albums on the way (countdowns.js), less any already in the rows above.
 *  The same list, and the same artists hidden, as Home's countdowns. */
function ComingSoon({ w, releases, bridge }) {
  const { items } = useCountdowns();
  const prefs = useShelfPrefs();
  const shelf = useRef(null);
  const ids = useMemo(() => new Set(releases.map((r) => r.albumId)), [releases]);
  const names = useMemo(() => new Set(releases.map((r) => `${r.name}|${r.artists}`.toLowerCase())), [releases]);
  const list = items
    .filter((x) => !ids.has(x.albumId) && !names.has(`${x.name}|${x.artistName}`.toLowerCase()))
    .sort((a, b) => releaseTime(a) - releaseTime(b));
  const shown = list.filter((x) => prefs.shown(cdKey(x.artistId)));
  const hidden = [...new Set(list.filter((x) => !prefs.shown(cdKey(x.artistId))).map((x) => cdKey(x.artistId)))];
  const keys = shown.map((x) => x.key).join('|');
  // Fetched ahead, so opening one is instant.
  useEffect(() => { shown.forEach((x) => countdownAlbum(x)); }, [keys]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list.length) return null;
  return (
    <Shelf title="Coming Soon" w={w} shelf={shelf} count={shown.length}
      extra={hidden.length ? <button type="button" className="nr-unhide" onClick={() => prefs.setMany(hidden, true)}>Show {hidden.length} Hidden</button> : null}>
      {shown.map((x) => {
        const out = releaseTime(x) <= Date.now();
        const open = () => bridge.openRecord?.(countdownPanelItem(x, out, releaseWhen(x)));
        return (
          <div key={x.key} className="nr-tile">
            <div className="nr-box">
              <button type="button" className="nr-open" onClick={open} aria-label={`Open ${x.name} by ${x.artistName}`}><Art src={x.coverUrl} px={300} /></button>
              <button type="button" className="nr-g is-x" onClick={() => prefs.set(cdKey(x.artistId), false)} title="Hide" aria-label={`Hide what’s coming from ${x.artistName}`}>{Icon.close(11)}</button>
            </div>
            <Caption name={x.name} onName={open} detail={`${kindOf(x)} · ${out ? 'Out Now' : dayOf(new Date(releaseTime(x)))}`}
              artists={<ArtistLinks names={x.artistName} ids={[x.artistId]} onOpen={bridge.onOpenArtist} />} />
          </div>
        );
      })}
    </Shelf>
  );
}

/* ------------------------------------------------------------- following
 * Everyone New Releases checks, A to Z, and a search that finds anyone else.
 * Unfollowing someone followed on Spotify only leaves them out of Studio:
 * Spotify itself is never changed. A row stays where it is after you press
 * it, so pressing it again puts it back.
 * ------------------------------------------------------------------------ */
const ARTIST_ID = /^[0-9A-Za-z]{22}$/;
function FollowingMenu({ out, follows, onSpotify, hidden, bridge, onClose }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState({ q: '', list: [] });
  const input = useRef(null);
  const followIds = useMemo(() => new Set(follows.map((a) => a.id)), [follows]);
  const spotifyIds = useMemo(() => new Set(onSpotify.map((a) => a.id)), [onSpotify]);
  const hiddenIds = useMemo(() => new Set(hidden.map((a) => a.id)), [hidden]);
  const isOn = (a) => followIds.has(a.id) || (spotifyIds.has(a.id) && !hiddenIds.has(a.id));

  // Everyone seen followed since this opened, so a row you turn off stays.
  const seen = useRef(new Map());
  for (const a of [...follows, ...onSpotify]) if (isOn(a) && !seen.current.has(a.id)) seen.current.set(a.id, a);

  useEffect(() => { input.current?.focus({ preventScroll: true }); }, []);
  const needle = q.trim().toLowerCase();
  useEffect(() => {
    if (needle.length < 2) return undefined;
    let live = true;
    const t = setTimeout(async () => {
      const list = await window.electronAPI?.spotifySearchArtists?.(needle).catch(() => []);
      if (live) setHits({ q: needle, list: (list || []).filter((a) => ARTIST_ID.test(a.id || '')).slice(0, 8) });
    }, 320);
    return () => { live = false; clearTimeout(t); };
  }, [needle]);

  const mine = [...seen.current.values()]
    .filter((a) => String(a.name || '').toLowerCase().includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name));
  const found = needle.length > 1 && hits.q === needle ? hits.list.filter((a) => !mine.some((m) => m.id === a.id)) : [];
  const searching = needle.length > 1 && hits.q !== needle;
  const toggle = (a) => {
    if (isOn(a)) {
      if (followIds.has(a.id)) unfollowArtist(a);
      if (spotifyIds.has(a.id)) setArtistHidden(a, true);
    } else if (spotifyIds.has(a.id)) setArtistHidden(a, false);
    else followArtist({ id: a.id, name: a.name, image: a.image });
  };
  const row = (a) => {
    const on = isOn(a);
    return (
      <div key={a.id} className={cx('nr-p', !on && 'is-no')}>
        <button type="button" className="who" title={a.name} onClick={() => { onClose(); bridge.onOpenArtist?.({ name: a.name, spotifyId: a.id, image: a.image }); }}>
          <Art src={a.image} round px={120} /><span>{a.name}</span>
        </button>
        <button type="button" className="st-icon-btn" onClick={() => toggle(a)} title={on ? 'Unfollow' : 'Follow'} aria-label={`${on ? 'Unfollow' : 'Follow'} ${a.name}`}>
          {on ? <><span className="yes">{Icon.check(15)}</span><span className="no">{Icon.close(14)}</span></> : Icon.plus(15)}
        </button>
      </div>
    );
  };
  return (
    <div className={cx('nr-menu', out && 'is-out')} role="dialog" aria-label="Following">
      <label className="nr-find">
        {Icon.search(15)}
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Artists" spellCheck={false} />
      </label>
      <div className="nr-people">
        {mine.map(row)}
        {found.map(row)}
        {!mine.length && !found.length ? (
          <div className="nr-none">{searching ? 'Searching…' : needle ? 'No artist found' : 'No one yet. Search to follow an artist.'}</div>
        ) : null}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- page */

function Skeleton({ w }) {
  return (
    <div className="nr-row" style={{ '--w': `${w}px` }}>
      <div className="nr-h"><span className="msp-sk" style={{ width: 96, height: 18 }} /></div>
      <div className="nr-shelf" style={{ overflow: 'hidden' }}>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="nr-tile">
            <span className="msp-sk" style={{ display: 'block', width: w, height: w, borderRadius: 8 }} />
            <span className="msp-sk" style={{ display: 'block', width: '70%', height: 12, marginTop: 12 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function NewReleases({ bridge, songs = 'below' }) {
  const side = songs === 'side';
  const { data, error, loading, refresh, limitedUntil } = useFeed('releases');
  const follows = useStudioFollows();
  const hidden = useHiddenArtists();
  const [openId, setOpenId] = useState(null);
  const [menu, setMenu] = useState(false);
  const menuShowing = useLinger(menu, 140);
  const tools = useRef(null);
  const page = useRef(null);
  const width = useWidth(page);
  const narrow = width > 0 && width < 1000;
  const toggle = useCallback((id) => setOpenId((was) => (id && id !== was ? id : null)), []);
  useEffect(() => { setOpenId(null); }, [side]);

  /* Who's checked. The last check lists every artist it looked at; your
     Studio follows and Spotify follows (less the hidden ones) decide which
     of their releases show, so unfollowing or hiding is instant. */
  const checked = data?.artists || null;
  const onSpotify = useMemo(() => (checked || []).filter((a) => a.onSpotify ?? a.source === 'spotify'), [checked]);
  const active = useMemo(() => {
    const ids = new Set(follows.map((a) => a.id));
    const off = new Set(hidden.map((a) => a.id));
    for (const a of onSpotify) if (!off.has(a.id)) ids.add(a.id);
    return ids;
  }, [follows, onSpotify, hidden]);

  /* Following someone new needs a check for their releases; unfollowing
     doesn't (the list just filters). Once per change, a moment after it. */
  const followKey = follows.map((a) => a.id).join(',');
  const checkedFor = useRef(followKey);
  useEffect(() => {
    if (!data || checkedFor.current === followKey) return undefined;
    const known = new Set((checked || []).map((a) => a.id));
    if (!follows.some((a) => !known.has(a.id))) { checkedFor.current = followKey; return undefined; }
    const t = setTimeout(() => { checkedFor.current = followKey; refresh(); }, 1200);
    return () => clearTimeout(t);
  }, [followKey, data, checked, follows, refresh]);

  const releases = useMemo(() => {
    const known = checked ? new Set(checked.map((a) => a.id)) : null; // null: an older check without its artist list
    return (data?.releases || [])
      .filter((r) => !known || (r.artistIds || []).some((id) => active.has(id)) || !(r.artistIds || []).some((id) => known.has(id)))
      .sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate)));
  }, [data, checked, active]);
  const albums = useMemo(() => releases.filter(isAlbum), [releases]);
  const singles = useMemo(() => releases.filter((r) => !isAlbum(r)), [releases]);

  useEffect(() => {
    const key = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (menu) setMenu(false); else setOpenId(null);
    };
    const press = (e) => { if (menu && !tools.current?.contains(e.target)) setMenu(false); };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', press);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', press); };
  }, [menu]);

  const row = { pad: narrow ? 24 : 32, gap: narrow ? 16 : 18, openId, side, bridge, onToggle: toggle };
  const big = narrow ? 184 : 208;
  const small = narrow ? 150 : 172;
  return (
    <div className="msp-root">
      <style>{SHARED_CSS}{CSS}</style>
      <div className="nr-scroll" ref={page}
        onClick={(e) => { if (openId && !e.target.closest('button, a, input, .nr-tile, .nr-dw, .nr-menu')) setOpenId(null); }}>
        <div className={cx('nr', narrow && 'is-narrow')}>
          {data && limitedUntil ? <LimitBanner until={limitedUntil} /> : null}
          {data?.partial && !(limitedUntil > Date.now()) ? <div className="msp-banner">Spotify slowed Studio down part way, so {data.artistsTotal - data.artistsChecked} artists weren’t checked this time. Refresh to fill them in.</div> : null}
          {error && data && error.step !== 'ratelimit' ? <div className="msp-banner">Showing the last check. {error.error || ''}</div> : null}

          <div className="nr-rows">
            <div className="nr-tools" ref={tools}>
              <button type="button" className="st-icon-btn" onClick={refresh} disabled={loading} aria-label="Refresh"
                title={data?.fetchedAt ? `Checked ${ago(data.fetchedAt)}. Refresh` : 'Refresh'}>
                <span className={loading ? 'st-spin' : ''} style={{ display: 'flex' }}>{Icon.refresh(15)}</span>
              </button>
              <button type="button" className="nr-fbtn" aria-expanded={menu} aria-haspopup="dialog" onClick={() => setMenu((v) => !v)}>{Icon.people(16)} Following</button>
              {menuShowing ? <FollowingMenu out={!menu} follows={follows} onSpotify={onSpotify} hidden={hidden} bridge={bridge} onClose={() => setMenu(false)} /> : null}
            </div>
            {!data && !error ? <><Skeleton w={big} /><Skeleton w={small} /></> : null}
            {albums.length ? <ReleaseRow title="Albums" items={albums} w={big} {...row} /> : null}
            {singles.length ? <ReleaseRow title="Singles and EPs" items={singles} w={small} {...row} /> : null}
            {error && !data ? <FeedError error={error} onRetry={refresh} onConnect={bridge.onConnect} /> : null}
            {data && !releases.length ? (
              <Note icon={Icon.spark(24)} title="Nothing new yet"
                body={`None of the artists you follow has released anything in the last ${data.windowDays} days. Follow more and their new music shows up here.`}
                action={<button type="button" className="st-btn st-btn-primary" onClick={() => setMenu(true)}>Follow Artists</button>} />
            ) : null}
            {data ? <ComingSoon w={small} releases={releases} bridge={bridge} /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
