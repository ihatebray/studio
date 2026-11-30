import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import {
  parseQuery, providerQuery, passesScopes, scoreEntity,
  slskQuality, groupSlskFiles, matchFilesToTracks, trackKey,
  describeCoverage, groupReleases, rankSources, leadCredit, releaseKey, normStrict,
  creditMatchesArtist, creditIncludesArtist,
  isSongSizedRelease, sameSongFamily, classifyRelease,
  fmtSize, fmtSpeed, normLoose, normTitle,
} from '../lib/instantSearch.js';
import { api, fmtMs, fmtSec, titleCase } from '../lib/format.js';
import { parseSpotifyLink } from '../lib/spotifyLink.js';
import { PauseIcon, PlayIcon } from './sharedUI.jsx';
import { PlayingBars, useRowDrag } from './home/common.jsx';
import { coverAt } from '../lib/coverUrl.js';
import { usePlaybackTime, useProgressFill } from '../lib/playbackClock.js';
import { pageWash, recordDeep, recordWashSource, sampleCoverTheme } from '../lib/coverTheme.js';
import { AnimatedGradientBg } from './VisualEffects.jsx';
import { activeLyricIndex } from '../lib/mediaUtils.js';
import VolumeControl from './VolumeControl.jsx';
import { SoulseekResults, SoulseekFolder, SoulseekStyles } from './SoulseekSearch.jsx';
import { hasPlaceholderTitles } from '../lib/placeholderTitles.js';

/* =========================================================================
 *  studio — instant search
 *
 *  A palette that resolves as you type and DRILLS rather than dead-ends.
 *  Three levels, one keystroke apart in either direction:
 *
 *    results  →  album   →  (a track's sources, expanded in place)
 *             →  artist  →  album → …
 *
 *  The premise is that a search result is a place you can go, not a row you
 *  can only act on. Picking an album shows its real tracklist; picking an
 *  artist shows their catalogue. The search is never lost — it's the frame
 *  underneath, and Esc walks back to it with the same row still selected.
 *
 *  Results arrive in three waves so the panel is useful before the network
 *  is: the library filters synchronously as you type, Spotify lands in a few
 *  hundred milliseconds, and Soulseek takes as long as it takes. Each wave
 *  paints on arrival rather than the whole panel waiting for the slowest.
 *
 *  What this component does NOT own: downloading, playback, the library, or
 *  the artist page. Those are all props — this decides what's on screen and
 *  hands the verbs back to StudioHome, which already has them.
 * ========================================================================= */


/* 320, not 190. Each search costs a handful of iTunes requests against a
   ~20/min ceiling, so the debounce is a rate-limit control as much as a
   responsiveness one: at 190ms, typing "Juice WRLD" fired several full
   searches and spent most of the minute's budget before the word was
   finished. A third of a second is still below the pause most people take
   between words, so it costs little in felt latency and saves most of the
   wasted searches. */
const DEBOUNCE_MS = 180;
/* Persisted so someone who wants lossless says so once, not every session. */
const QUALITY_KEY = 'studio:searchQuality';
const MAX_ARTISTS = 4;
/* Raised from 12. With singles (1-track) no longer taking slots, we can show
   more actual albums/EPs without overwhelming the panel. 24 gives a solid
   overview while still leaving room to drill into the full artist page. */
const MAX_ALBUMS = 50;
/* Upstream, spotifySearchTracks caps at SPOTIFY_SEARCH_MAX_TRACKS (20) because
   each page of 10 is its own request and client-credentials 429s bite fast. A
   downstream cap of 10 on top of that was throwing away half of what had
   already been paid for. This number is free; the upstream one is not.

   Neither makes the Songs section a CATALOGUE — /v1/search?type=track ranks by
   relevance and returns what it feels like, which is why the count differs per
   artist. Enumerating an artist properly happens in the artist frame. */
const MAX_SONGS = 24;
const MAX_FOLDERS = 4;

/* ---- The library confidence ladder -------------------------------------
   One score, three rungs, so "search my library too" isn't a mode with a
   switch — it's how sure the library is that it already answered you.

     >= CERTAIN     the query NAMES one song you own. Don't search at all.
     >= CONFIDENT   every query word is present in something you own. Pin it
                    above the network in a fixed-height band.
     below that     a weak match. It merges into Songs and competes on
                    relevance like anything else.

   That bottom rung is load-bearing. Pinning owned rows without a floor is
   how one song called "Drunk Dial" ends up above Beyoncé when you searched
   "drunk in love". The band is for confident matches; the tail still has to
   earn its place. */
const CERTAIN = 100;
const CONFIDENT = 70;
/* Rows per band page. Fixed, so a query like "you" that matches forty things
   you own can't push the rest of the panel off the bottom of the screen. */
const BAND = 8;   /* Brief: show six to eight rows and let the arrows run past
                     the bottom, rather than paging three at a time. */

/* Expanding a discography is one request per release. Pooled and capped
   because a client-credentials token is rate-limited on a rolling request
   count, not on bandwidth — the failure mode is a 429 that takes out the
   whole panel, not a slow list. */
const EXPAND_CONCURRENCY = 4;
const EXPAND_MAX_RELEASES = 60;
/* How many songs the artist frame leads with. A chart, not a catalogue —
   the releases underneath are the catalogue. */
const ARTIST_TOP_SONGS = 10;

/* ------------------------------------------------------------------ icons */
const Ico = {
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.6-3.6" /></>,
  chevron: <path d="M9 6l6 6-6 6" />,
  back: <path d="M19 12H5M11 18l-6-6 6-6" />,
  folder: <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />,
  note: <path d="M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" />,
  check: <path d="M20 6L9 17l-5-5" />,
  spark: <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  shuffle: <path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />,
  edit: <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" />,
};

/* ---- Scope chips ---------------------------------------------------------
   The query is two things: committed scope tokens (artist:, album:, year:,
   is:) shown as chips, and the free text in the field. `raw` — what every
   other part of this file reads — is just the two joined, so parseQuery and
   everything downstream see exactly the string they always did.

   Before this, the chips were a READ-ONLY echo of tokens that were still
   sitting in the input as text, so every scope showed twice, and removing
   one ran the value through `new RegExp` unescaped: "artist:A$AP", anything
   with brackets, and every is:new / is:mine (whose chip shows the normalised
   value, not what was typed) either threw or silently matched nothing. */
const RECENT_KEY = 'studio:recentSearches';
const RECENT_MAX = 8;
const TOKEN_RE = /(^|\s)(artist|album|year|is):("[^"]*"|[^\s"]\S*)(?=\s)/gi;
const TOKEN_ALL_RE = /(^|\s)(artist|album|year|is):("[^"]*"|[^\s"]\S*)/gi;

const quoteScope = (v) => (/\s/.test(v) ? `"${String(v).replace(/"/g, '')}"` : v);

/** A token parseQuery actually honours — "year:abc" or "is:foo" stay text. */
function validToken(tok) {
  return parseQuery(tok).scopes.length > 0;
}
/** The key a chip replaces: artist/album/year hold one value, is: stacks. */
function tokenSlot(tok) {
  const sc = parseQuery(tok).scopes[0];
  if (!sc) return tok;
  return sc.key === 'is' ? `is:${sc.value}` : sc.key;
}
/**
 * Pull scope tokens out of a string. `all` treats every token as finished
 * (for strings set in code — a seed, a recent search); otherwise a token only
 * commits once it's followed by whitespace, so "artist:ke" stays editable
 * text until the space that says it's done.
 */
function splitScopes(str, all = false) {
  const chips = [];
  const re = all ? TOKEN_ALL_RE : TOKEN_RE;
  re.lastIndex = 0;
  const text = String(str || '').replace(re, (whole, lead, key, value) => {
    const tok = `${key.toLowerCase()}:${value}`;
    if (!validToken(tok)) return whole;
    chips.push(tok);
    return lead;
  });
  return { chips, text: all ? text.replace(/\s+/g, ' ').trim() : text.replace(/^\s+/, '').replace(/\s{2,}/g, ' ') };
}
function mergeChips(prev, add) {
  const out = [...prev];
  for (const tok of add) {
    const slot = tokenSlot(tok);
    const at = out.findIndex((t) => tokenSlot(t) === slot);
    if (at >= 0) out[at] = tok; else out.push(tok);
  }
  return out;
}

function loadRecents() {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(0, RECENT_MAX) : [];
  } catch { return []; }
}

/* Starting points for an empty box. Prefix scopes drop the key into the
   field and wait for a value; the is: ones are complete on their own. */
const FILTER_HINTS = [
  ['artist:', 'Only this artist'],
  ['album:', 'Only this album'],
  ['year:', 'Only this release year'],
  ['is:missing', 'Songs you don’t have'],
  ['is:lossless', 'FLAC and other lossless files'],
  ['is:owned', 'Include songs you own'],
];

/* A playlist's songs in the order picked at the top of its list: its own
   order (no sort), or by title, lead artist, album or length, either way.
   Songs that tie keep their place in the playlist. */
const SORT_BY = {
  title: (t) => t.title || '',
  artist: (t) => String(t.artists || '').split(/,(?=\s)/)[0].trim(),
  album: (t) => t.album || '',
  time: (t) => Number(t.durationMs) || 0,
};
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export function sortPlaylistRows(rows, sort) {
  const key = sort && SORT_BY[sort.by];
  if (!key) return rows;
  return rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => {
    const x = key(a);
    const y = key(b);
    const c = typeof x === 'number' ? x - y : collator.compare(x, y);
    return c ? c * (sort.dir < 0 ? -1 : 1) : i - j;
  }).map(([r]) => r);
}

/* A playlist's songs matching what's typed in its search box: every word
   somewhere in the title, the artists or the album. */
export function filterPlaylistRows(rows, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((t) => {
    const hay = `${t.title || ''} ${t.artists || ''} ${t.album || ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/* A playlist window's Sort menu: its own order, or by title, artist, album
   or length. Picking the sort it's already on turns it around. */
const SORT_OPTIONS = [['order', 'Playlist Order'], ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['time', 'Length']];
function SortMenu({ sort, onPick }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const down = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); };
  }, [open]);
  const by = sort?.by || 'order';
  const label = SORT_OPTIONS.find(([v]) => v === by)?.[1] || 'Playlist Order';
  const arrow = (dir) => <Svg size={11} w={2.4}><path d={dir > 0 ? 'M12 19V5M6 11l6-6 6 6' : 'M12 5v14M6 13l6 6 6-6'} /></Svg>;
  return (
    <div className="isx-sortwrap" ref={ref}>
      <button type="button" className={`isx-ghost is-big isx-playbtn isx-sortbtn${open ? ' is-open' : ''}`} onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu" aria-expanded={open} title={`Sort: ${label}`}>
        <Svg size={13} w={2}><path d="M4 6h11M4 12h7M4 18h4M17 8v12M14 17l3 3 3-3" /></Svg>
        <span className="isx-btnlabel">Sort: {label}</span>
        {sort ? <span className="isx-btnlabel isx-sortdir">{arrow(sort.dir)}</span> : null}
      </button>
      {open ? (
        <div className="isx-sortmenu" role="menu">
          {SORT_OPTIONS.map(([v, l]) => {
            const on = v === by;
            return (
              <button key={v} type="button" role="menuitemradio" aria-checked={on} className={on ? 'is-on' : ''}
                onClick={() => {
                  onPick(v === 'order' ? null : on && sort ? { by: v, dir: -sort.dir } : { by: v, dir: 1 });
                  if (v === 'order' || !on) setOpen(false);
                }}>
                <span>{l}</span>
                {on && sort ? arrow(sort.dir) : on ? <Svg d={Ico.check} size={12} w={2.4} /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/* How long a playlist runs: "31 min", "1 hr 12 min". */
function runTime(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${Math.max(1, m)} min`;
  return m % 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${Math.floor(m / 60)} hr`;
}

/* The playing song's lyrics in a playlist: a small card floating over its
   songs, with the line being sung between the ones either side of it (click
   one to jump there), or the words as they are when they aren't timed. Drag
   it by its top to put it anywhere in the view; it stays where it's left.
   Its own component, so the clock ticking redraws only this. */
const CARD_KEY = 'studio:lyricsCard';
function LyricsCard({ lyrics, onSeek, hasSong, onClose }) {
  const now = usePlaybackTime();
  const synced = lyrics?.synced?.length ? lyrics.synced : null;
  const plain = !synced && lyrics?.plain ? lyrics.plain : null;
  /* The line being sung. It only steps back for a real seek: a report a
     moment late would otherwise light the line before again for an instant. */
  const raw = synced ? activeLyricIndex(synced, now) : -1;
  const held = useRef({ idx: -1, time: 0, lines: null });
  let idx = raw;
  if (held.current.lines === synced && raw < held.current.idx && held.current.time - now < 0.5) idx = held.current.idx;
  held.current = { idx, time: Math.max(now, idx === held.current.idx ? held.current.time : 0), lines: synced };

  /* Every line is in one column that slides so the line being sung sits in
     the middle of the card. The lines all keep one size and weight (only
     their color changes), so nothing reflows as the song moves on, and the
     card stays the same height whatever the words. */
  const viewRef = useRef(null);
  const lineRefs = useRef([]);
  const [offset, setOffset] = useState(0);
  useLayoutEffect(() => {
    const view = viewRef.current;
    const el = lineRefs.current[Math.max(0, idx)];
    if (!view || !el) return;
    setOffset(Math.round(view.clientHeight / 2 - (el.offsetTop + el.offsetHeight / 2)));
  }, [idx, synced]);

  /* Where it sits: its distance from the view's bottom-right corner, kept
     inside the view as it's dragged and when the window is resized. */
  const ref = useRef(null);
  const [pos, setPos] = useState(() => {
    try { const v = JSON.parse(localStorage.getItem(CARD_KEY) || 'null'); return v && Number.isFinite(v.r) && Number.isFinite(v.b) ? v : { r: 14, b: 14 }; } catch { return { r: 14, b: 14 }; }
  });
  const clamp = useCallback((p) => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return p;
    const maxR = Math.max(8, host.clientWidth - el.offsetWidth - 8);
    const maxB = Math.max(8, host.clientHeight - el.offsetHeight - 8);
    return { r: Math.min(maxR, Math.max(8, p.r)), b: Math.min(maxB, Math.max(8, p.b)) };
  }, []);
  useLayoutEffect(() => {
    const host = ref.current?.parentElement;
    if (!host) return undefined;
    const fit = () => setPos((p) => { const c = clamp(p); return c.r === p.r && c.b === p.b ? p : c; });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(host);
    ro.observe(ref.current); // its own height changes with the lines in it
    return () => ro.disconnect();
  }, [clamp]);
  const startDrag = (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    const sx = e.clientX;
    const sy = e.clientY;
    const from = pos;
    let last = from;
    const move = (ev) => { last = clamp({ r: from.r - (ev.clientX - sx), b: from.b - (ev.clientY - sy) }); setPos(last); };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      try { localStorage.setItem(CARD_KEY, JSON.stringify(last)); } catch { /* kept for this session only */ }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div ref={ref} className="isx-lycard" style={{ right: pos.r, bottom: pos.b }} role="region" aria-label="Lyrics">
      <div className="isx-lycard-hd" onPointerDown={startDrag} title="Drag to move">
        <span>Lyrics</span>
        <button type="button" className="isx-winbtn" onClick={onClose} title="Close" aria-label="Close lyrics">
          <Svg size={12} w={2.2}><path d="M6 6l12 12M18 6L6 18" /></Svg>
        </button>
      </div>
      {synced ? (
        <div className="isx-lycard-view" ref={viewRef}>
          <div className="isx-lycard-col" style={{ transform: `translateY(${offset}px)` }}>
            {synced.map((l, i) => (
              <div key={i} ref={(el) => { lineRefs.current[i] = el; }}
                className={`isx-lyl${i === idx ? ' is-cur' : i < idx ? ' is-past' : ''}`}
                onClick={onSeek ? () => onSeek(l.time) : undefined}>
                {l.text || '♪'}
              </div>
            ))}
          </div>
        </div>
      ) : plain ? (
        <div className="isx-lycard-view is-plain">{plain}</div>
      ) : (
        <div className="isx-lycard-view is-empty">
          {!hasSong ? 'Play a song to see its lyrics.' : lyrics?.instrumental ? 'Instrumental' : lyrics ? 'No lyrics for this song.' : 'Looking for lyrics…'}
        </div>
      )}
    </div>
  );
}

/* The song playing, along the bottom of a playlist: the Now Playing bar's
   controls in one row, with the lyrics button beside the volume. Its own
   component, so the clock ticking redraws only this. */
function MiniPlayer({ mini, lyricsOpen = false, onToggleLyrics = null }) {
  const now = usePlaybackTime();
  const { track, art, playing, duration, onToggle, onPrev, onNext, onSeek,
    shuffleOn, repeat = 'off', onToggleShuffle, onToggleRepeat,
    volume = 1, onSetVolume, gainBoost = 1, onSetGainBoost, getGainReduction } = mini;
  const dur = Number(duration) || 0;
  // Dragging the scrubber shows where it would land, and seeks on release.
  const [scrub, setScrub] = useState(null);
  const fracAt = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  };
  const shown = scrub != null ? scrub * dur : now;
  const fillRef = useRef(null);
  useProgressFill(fillRef, dur, playing, scrub);
  const seekProps = {
    role: 'slider', 'aria-label': 'Seek', tabIndex: 0,
    'aria-valuemin': 0, 'aria-valuemax': Math.round(dur), 'aria-valuenow': Math.round(shown),
    onPointerDown: onSeek && dur ? (e) => { e.currentTarget.setPointerCapture(e.pointerId); setScrub(fracAt(e)); } : undefined,
    onPointerMove: (e) => { if (scrub != null) setScrub(fracAt(e)); },
    onPointerUp: (e) => { if (scrub == null) return; onSeek(fracAt(e) * dur); setScrub(null); },
    onPointerCancel: () => setScrub(null),
  };
  return (
    <div className="isx-mini">
      {/* The progress is a line along the top edge, to keep it one row. */}
      <div className="isx-mini-line" {...seekProps}><i ref={fillRef} /></div>
      <div className="isx-mini-song">
        <span className="isx-mini-art" style={{ backgroundImage: art ? `url("${coverAt(art, 120)}")` : 'none' }} />
        <div style={{ minWidth: 0 }}>
          <div className="isx-mini-t">{track.title}</div>
          <div className="isx-mini-a">{track.artist}</div>
        </div>
      </div>
      <div className="sth-npbar-mid isx-mini-mid">
        <div className="sth-npbar-transport">
          <span className="sth-npbar-t st-num isx-mini-time" style={{ textAlign: 'right' }}>{fmtSec(shown) || '0:00'}</span>
          {onToggleShuffle ? (
            <button type="button" className={`sth-npbtn is-toggle${shuffleOn ? ' is-on' : ''}`} onClick={onToggleShuffle}
              title={shuffleOn ? 'Shuffle on' : 'Shuffle off'} aria-label="Shuffle" aria-pressed={!!shuffleOn}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 3h5v5" /><path d="M4 20L21 3" /><path d="M21 16v5h-5" /><path d="M15 15l6 6" /><path d="M4 4l5 5" />
              </svg>
            </button>
          ) : null}
          {onPrev ? (
            <button type="button" className="sth-npbtn" onClick={onPrev} title="Previous" aria-label="Previous">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            </button>
          ) : null}
          <button type="button" className="sth-npbar-play" onClick={onToggle} title={playing ? 'Pause' : 'Play'} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <PauseIcon size={17} /> : <PlayIcon size={17} />}
          </button>
          {onNext ? (
            <button type="button" className="sth-npbtn" onClick={onNext} title="Next" aria-label="Next">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
            </button>
          ) : null}
          {onToggleRepeat ? (
            <button type="button" className={`sth-npbtn is-toggle${repeat !== 'off' ? ' is-on' : ''}`} onClick={onToggleRepeat}
              title={repeat === 'one' ? 'Repeat this song' : repeat === 'all' ? 'Repeat queue' : 'Repeat off'}
              aria-label={repeat === 'one' ? 'Repeat: this song' : repeat === 'all' ? 'Repeat: queue' : 'Repeat: off'} aria-pressed={repeat !== 'off'}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="17 1 21 5 17 9" /><path d="M3 11V9a4 4 0 0 1 4-4h14" />
                <polyline points="7 23 3 19 7 15" /><path d="M21 13v2a4 4 0 0 1-4 4H3" />
                {repeat === 'one' ? <text x="12" y="15" textAnchor="middle" fontSize="9" fontWeight="700" fill="currentColor" stroke="none">1</text> : null}
              </svg>
            </button>
          ) : null}
          <span className="sth-npbar-t st-num isx-mini-time">{fmtSec(dur)}</span>
        </div>
      </div>
      <div className="isx-mini-right">
        {onToggleLyrics ? (
          <button type="button" className={`sth-npbtn is-toggle isx-mini-lyr${lyricsOpen ? ' is-on' : ''}`} onClick={onToggleLyrics}
            title="Lyrics" aria-label="Lyrics" aria-pressed={lyricsOpen}>
            {/* The Now Playing bar's lyrics icon: a speech bubble with quote marks. */}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M6.6 4.5h10.8a3 3 0 0 1 3 3v6.6a3 3 0 0 1-3 3H12l-3.9 3.4v-3.4H6.6a3 3 0 0 1-3-3V7.5a3 3 0 0 1 3-3z" /><path fill="currentColor" stroke="none" d="M9.90 8.30A1.30 1.30 0 0 1 11.20 9.60C11.20 11.20 10.30 12.40 8.80 13.00L8.50 12.50C9.40 12.00 9.80 11.40 9.90 10.90A1.30 1.30 0 0 1 9.90 8.30Z M14.30 8.30A1.30 1.30 0 0 1 15.60 9.60C15.60 11.20 14.70 12.40 13.20 13.00L12.90 12.50C13.80 12.00 14.20 11.40 14.30 10.90A1.30 1.30 0 0 1 14.30 8.30Z" />
            </svg>
          </button>
        ) : null}
        {onSetVolume ? (
          <VolumeControl volume={volume} onSetVolume={onSetVolume} width={72}
            boost={gainBoost} onSetBoost={onSetGainBoost} getGainReduction={getGainReduction} />
        ) : null}
      </div>
    </div>
  );
}

function Svg({ d, size = 15, w = 2, children, style }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" style={style} aria-hidden>
      {children || d}
    </svg>
  );
}

/* ------------------------------------------------------------- small bits */

const LOOKS = [['auto', 'Auto', 'Follow your settings'], ['dark', 'Dark'], ['color', 'Color'], ['full', 'Full Color'], ['immerse', 'Immerse']];

/** An album's look as one button showing the current pick, which opens the
 *  five choices underneath. (Five buttons across the top competed with the
 *  album's own name.) */
function LookMenu({ value, onPick }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const down = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    // Esc closes this first, not the whole album view.
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', down, true);
    window.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('mousedown', down, true); window.removeEventListener('keydown', key, true); };
  }, [open]);
  const current = LOOKS.find(([v]) => v === value) || LOOKS[0];
  return (
    <div className="isx-lookpick" ref={wrap}>
      <button type="button" className={`isx-lookbtn${open ? ' on' : ''}`} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Look: ${current[1]}`} onClick={() => setOpen((o) => !o)}>
        <Svg size={14} w={1.9}><circle cx="13.5" cy="6.5" r="1.3" /><circle cx="17.5" cy="10.5" r="1.3" /><circle cx="8.5" cy="7.5" r="1.3" /><circle cx="6.5" cy="12.5" r="1.3" /><path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.4-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.3A4.7 4.7 0 0 0 22 10.6C22 5.8 17.5 2 12 2z" /></Svg>
        <span>{current[1]}</span>
        <Svg size={12} w={2.2}><path d="m6 9 6 6 6-6" /></Svg>
      </button>
      {open ? (
        <div className="isx-lookmenu" role="menu" aria-label="Album look">
          {LOOKS.map(([v, label, sub]) => (
            <button key={v} type="button" role="menuitemradio" aria-checked={value === v} className={value === v ? 'on' : ''}
              onClick={() => { onPick(v); setOpen(false); }}>
              <span className="ck">{value === v ? <Svg size={14} w={2.4}><path d="M20 6 9 17l-5-5" /></Svg> : null}</span>
              <span className="tx"><b>{label}</b>{sub ? <small>{sub}</small> : null}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function QualityBadge({ q }) {
  // Nothing known about the file: no badge.
  if (!q || !q.label) return null;
  const style = q.lossless
    ? { background: 'rgba(140,220,160,0.14)', color: 'rgb(140,220,160)', boxShadow: 'inset 0 0 0 1px rgba(140,220,160,0.22)' }
    : q.tier >= 4 ? { background: 'rgba(var(--st-acc-rgb),0.14)', color: 'rgb(var(--st-acc-rgb))', boxShadow: 'inset 0 0 0 1px rgba(var(--st-acc-rgb),0.22)' }
      : { background: 'rgba(var(--st-fg-rgb),0.07)', color: 'rgba(var(--st-fg-rgb),0.55)' };
  return <span className="isx-badge" style={style}>{q.label}</span>;
}

function SlotTag({ free }) {
  return (
    <span className="isx-avail" style={{ color: free ? 'rgba(140,220,160,0.9)' : 'rgba(240,190,120,0.85)' }}>
      <span className="isx-dot" style={{ background: free ? 'rgb(140,220,160)' : 'rgb(240,190,120)' }} />
      {free ? 'Free slot' : 'Queued'}
    </span>
  );
}

/** In your library: a green tick, the same one the artist page uses. */
function OwnedMark() {
  return (
    <span className="isx-owned is-mark" title="In your library" aria-label="In your library">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
    </span>
  );
}

/** Download affordance for one row. Mirrors FindGetBtn's states exactly so a
 *  download looks the same wherever you started it. With no label it's a
 *  round + (↻ after a failure); a label ("Save all") keeps its words.
 *  Rows are buttons themselves, and a button can't hold another, so inside
 *  one it's a span acting as a button; `inRow={false}` makes it a real one. */
function GetBtn({ dl, progress, label = null, solid = false, big = false, onGrab, width = 92, inRow = true }) {
  const Tag = inRow ? 'span' : 'button';
  const tagProps = inRow ? { role: 'button' } : { type: 'button' };
  if (dl === 'busy') {
    const pct = typeof progress?.pct === 'number' ? progress.pct : null;
    const text = progress?.phase === 'processing' ? 'Processing…' : pct != null ? `${Math.round(pct * 100)}%` : 'Saving…';
    return (
      <div className="isx-prog" style={{ width }} title={text}>
        <div className="isx-prog-bar"><i style={{ width: pct != null ? `${Math.round(pct * 100)}%` : '35%' }} /></div>
        <span>{text}</span>
      </div>
    );
  }
  if (dl === 'done') return <OwnedMark />;
  const retry = dl === 'failed';
  if (!label) {
    return (
      <Tag {...tagProps} className="isx-get is-icon"
        title={retry ? 'Try again' : 'Save to your library'} aria-label={retry ? 'Try saving again' : 'Save to your library'}
        onClick={(e) => { e.stopPropagation(); onGrab?.(); }}>
        {retry ? (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6" /></svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        )}
      </Tag>
    );
  }
  return (
    <Tag {...tagProps}
      className={`isx-get${solid ? ' is-solid' : ''}${big ? ' is-big' : ''}`}
      onClick={(e) => { e.stopPropagation(); onGrab?.(); }}>
      {retry ? 'Retry' : label}
    </Tag>
  );
}

/* A song row's cover on hover (or keyboard focus): the play icon, so it's
   clear a click plays the song rather than saving it. */
const playOver = <span className="isx-artplay" aria-hidden><PlayIcon size={15} /></span>;

/* ========================================================================= */

export default function InstantSearch({
  open = false,
  onClose,
  /* Library — used for the instant tier and for ownership marks. */
  library = [],
  alreadyOwned,           // (title, artists, album?, spotifyId?) → you have this song
  coverFor,
  /* Download plumbing, all owned by StudioHome. */
  dlState = {},
  dlProgress = {},
  onGetSpotifyTrack,      // (spotifyRow) — the YouTube route
  onGetSlskFile,          // (peerRow)    — a real file from a peer
  onGetSlskAlbum,         // (folder)     — a whole folder
  /* Navigation out of the palette. */
  onPlayTrack,            // (libraryTrack)
  onPlaySpotifyRows,      // (spotifyRows, index) → play them, saved or not (your copies from the library)
  onOpenArtist,           // (artist)  → push the full profile page
  /* (artistRef, nav) → the artist view, rendered INSIDE the panel as the
     artist frame. StudioHome supplies it (it owns the library and download
     plumbing the view needs); `nav` lets the view move within the panel —
     another artist, a release, a new search — or leave for the full page. */
  renderArtist,
  onOpenLibraryAlbum,     // (libTrack) → your album page, for owned songs Spotify can't place
  libAlbumOf = null,      // (libTrack) → your album as a record's `album`, to open here
  onOpenAlbum,            // (album)   → push the full album page (optional)
  seed = '',              // preload the query when something else opens this
  nowPlaying = null,      // { id, isRow(spotifyRow), playing }: the song playing, to mark its row
  onTogglePlay = null,    // pause or resume the song playing, when its row is clicked again
  onSongMenu,             // (event, { track } | { row }) → the song menu (right-click)
  onSpotifyLink,          // (text) → open a pasted Spotify link instead of searching for it
  onFilterLibrary,        // (queryString) → narrow the library table and go there
  /* { album } → open straight onto a record, from outside search (Home, a
     Spotify link, a countdown). A new object each time it should open. The
     record can be any list of songs: `album.load()` supplies them (a
     playlist, Liked Songs, a mix) and `album.collection` marks one that
     isn't an album. Back and Esc on it close the panel. */
  record = null,
  /* { albumId, tracks }: the songs of a record as they are now, for one
     that can change while it's open (your playlist). */
  liveRecord = null,
  /* The song playing ({ track, art, playing, duration, onToggle, onPrev,
     onNext, onSeek }), for the mini player along a playlist's bottom. */
  mini = null,
  /* The playing song's lyrics ({ synced, plain, instrumental }; null while
     they're looked for), for a playlist's lyrics panel. */
  lyrics = null,
  /* How an album looks until you pick another in it: 'dark', 'color',
     'full' or 'immerse' (StudioHome, from your settings). */
  look = 'color',
  /* (album) → this playlist into a window of its own: the Pop Out button
     in a playlist's top bar. */
  onPopOut = null,
  /* The view is a playlist's own window (PlaylistWindow.jsx): it fills the
     window, its top bar moves the window, and `windowBar` (pin, back into
     the app, minimize, close) ends that bar. */
  windowed = false,
  windowBar = null,
}) {
  /* ---------------------------------------------------------------- state */
  // A preview started from the panel ends with the panel.
  const [chips, setChips] = useState([]);
  const [text, setText] = useState('');
  const raw = useMemo(() => (chips.length ? `${chips.join(' ')} ${text}` : text), [chips, text]);
  /* Everything that SETS the query from code (seed, recents, "drop the
     filters", Shift+Tab) goes through here and gets its scopes split out. */
  const setRaw = useCallback((full) => {
    const r = splitScopes(full, true);
    setChips(r.chips);
    setText(r.text);
  }, []);
  const onTextChange = useCallback((v) => {
    const r = splitScopes(v, false);
    if (r.chips.length) {
      setChips((c) => mergeChips(c, r.chips));
      setText(r.text);
    } else {
      setText(v);
    }
  }, []);
  const removeChip = useCallback((i) => {
    setChips((c) => c.filter((_, k) => k !== i));
  }, []);
  const parsed = useMemo(() => parseQuery(raw), [raw]);

  const [recents, setRecents] = useState(loadRecents);
  const saveRecents = useCallback((next) => {
    setRecents(next);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  }, []);
  /* Recorded when a search is USED (a row acted on), not on every debounce —
     otherwise "ke", "kes", "kesh" each land in the list. */
  const rememberQuery = useCallback((q) => {
    const v = String(q || '').replace(/\s+/g, ' ').trim();
    if (v.length < 2) return;
    setRecents((prev) => {
      const next = [v, ...prev.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, RECENT_MAX);
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);
  const hasQuery = !!(parsed.text || parsed.artist || parsed.album);

  /* Which page of the library band is showing. Reset with the cursor. */
  const [bandPage, setBandPage] = useState(0);
  /* The exact query the user pressed "search anyway" on. Storing the QUERY
     rather than a boolean means it expires by itself the moment they type
     something else — no reset effect, and no window where a stale override
     fires a request for a query that didn't need one. */
  const [forceFor, setForceFor] = useState('');

  /* ---- Rung 1: the query names something you already have ----------------
     scoreEntity already handles both phrasings. "keshi - drunk" parses to an
     artist scope and scores the title at 100; bare "keshi drunk" goes
     through bestSplitScore and lands at 112 once both halves clear. Either
     way, CERTAIN means the query wasn't a DESCRIPTION of a song — it was
     that song's name, and the song is on this machine.

     Searching anyway isn't neutral here: it spends a round trip, then
     reshuffles the panel under the cursor to offer you a copy of a file you
     are already holding. */
  const localCertainty = useMemo(() => {
    if (!hasQuery) return null;
    /* These scopes are questions ABOUT the network — "what am I missing",
       "what exists in lossless". Owning a copy answers neither. */
    if (parsed.missingOnly || parsed.losslessOnly) return null;
    /* One bare word is never specific enough. "drunk" hitting a song you own
       doesn't mean you meant that song; it means you typed one word. */
    const words = String(parsed.text || '').trim().split(/\s+/).filter(Boolean);
    if (!parsed.artist && !parsed.album && words.length < 2) return null;

    const scored = library
      .filter((t) => passesScopes(parsed, { artist: t.artist, album: t.album, title: t.title }))
      .map((t) => ({ t, s: scoreEntity(parsed, 'track', { title: t.title, artists: t.artist }) }))
      .sort((a, b) => b.s - a.s);

    const top = scored[0];
    if (!top || top.s < CERTAIN) return null;
    /* A second pressing of the same recording doesn't make this ambiguous —
       a runner-up only counts as a rival if it's a DIFFERENT song. */
    const rival = scored.some((x) => x.s >= CERTAIN
      && !sameSongFamily(top.t.title, top.t.artist, x.t.title, x.t.artist));
    return rival ? null : { track: top.t };
  }, [library, parsed, hasQuery]);

  /* "Search anyway" is scoped to the query it was granted for. */
  /* The certainty gate (skip the network when the query names a song you
     own, and show only that song) is off: search always searches, and owned
     songs sit in the Songs list marked as yours rather than above it. */
  const certain = null;
  void localCertainty; void forceFor;
  const certainId = certain?.track?.id || '';

  /* Each wave lands in its own slot so a slow one can't blank a fast one. */
  const [spotify, setSpotify] = useState({ artists: [], albums: [], songs: [] });
  const [slsk, setSlsk] = useState({ rows: [], folders: [] });
  const [phase, setPhase] = useState({ spotify: 'idle', slsk: 'idle' }); // idle|busy|done|error
  /* The query whose search has fully answered (artists, albums and songs
     all in, or failed). The list only changes to a query's results once
     this says so: see `items`. */
  const [answeredFor, setAnsweredFor] = useState(null);
  /* Which of the three searches have answered, and for which query: an
     artist search doesn't wait on the album search (the slowest), since
     the artist's discography is its Albums & EPs. */
  const [landed, setLanded] = useState({ q: null, artists: false, albums: false, songs: false });
  const [errorNote, setErrorNote] = useState('');

  /* ---- Quality mode ------------------------------------------------------
     'fast'  — Spotify only. Every Get goes through YouTube, which always
               works and starts immediately. Soulseek is never touched unless
               you ask for it on a specific thing.
     'best'  — Soulseek is also checked in the background, and rows UPGRADE in
               place when it answers.

     Default is 'fast' on purpose. Soulseek routinely takes five to ten
     seconds, and a search box that appears to still be working is a search
     box people walk away from. The upgrade is worth waiting for; the wait is
     not worth imposing on someone who just wants the song. */
  const [quality, setQuality] = useState(() => {
    try { return localStorage.getItem(QUALITY_KEY) === 'best' ? 'best' : 'fast'; } catch { return 'fast'; }
  });
  const setQualityMode = useCallback((m) => {
    setQuality(m);
    try { localStorage.setItem(QUALITY_KEY, m); } catch { /* ignore */ }
  }, []);

  /* Where the box searches: Spotify (your library and Spotify, as
     always) or Soulseek on its own, straight from other people's shares,
     with folders you can open. Kept between opens. */
  const [slskMode, setSlskModeState] = useState(() => {
    try { return localStorage.getItem('studio:searchSource') === 'soulseek'; } catch { return false; }
  });
  const setSlskMode = useCallback((on) => {
    setSlskModeState(!!on);
    try { localStorage.setItem('studio:searchSource', on ? 'soulseek' : 'all'); } catch { /* ignore */ }
  }, []);

  /* The drill stack. [] is the results list; each push is a frame. */
  const [stack, setStack] = useState([]);
  const frame = stack[stack.length - 1] || null;
  const artistViews = useRef(new WeakMap());   // artist frame → where its page was left

  /* How an album looks: Dark (the panel as it is), Color (the cover's color
     across the top), Full Color (all of it) or Immerse (the cover's moving
     colors). Auto is whatever your settings give the rest of the app; a pick
     made here is kept. */
  const [lookPick, setLookPick] = useState(() => { try { return localStorage.getItem('studio:albumLook') || 'auto'; } catch { return 'auto'; } });
  const pickLook = useCallback((v) => {
    setLookPick(v);
    try { localStorage.setItem('studio:albumLook', v); } catch { /* kept for this session only */ }
  }, []);

  // Opened onto a record from outside search: that record is the whole trail.
  useEffect(() => {
    if (!record?.album) return;
    setStack([{ kind: 'album', album: record.album, root: true, focusId: record.focusId || null }]);
    setExpandedTrack(null);
    setExpandedSong(null);
  }, [record]);

  const [cursor, setCursor] = useState(0);
  /* Whether the cursor's row is highlighted. The pointer moves the cursor,
     so leaving the list (or the window) takes the highlight away with it:
     it isn't a hover any more. The arrow keys bring it back. */
  const [showCursor, setShowCursor] = useState(true);
  const keyedRef = useRef(false); // the keyboard moved it last
  const hideHoverCursor = useCallback(() => { if (!keyedRef.current) setShowCursor(false); }, []);
  useEffect(() => {
    if (!open) return undefined;
    document.documentElement.addEventListener('mouseleave', hideHoverCursor);
    window.addEventListener('blur', hideHoverCursor);
    return () => {
      document.documentElement.removeEventListener('mouseleave', hideHoverCursor);
      window.removeEventListener('blur', hideHoverCursor);
    };
  }, [open, hideHoverCursor]);
  const [expandedTrack, setExpandedTrack] = useState(null); // album track with its sources open
  const [expandedSong, setExpandedSong] = useState(null);   // results-list song, ditto

  /* Per-frame data, cached across pushes so backing out and in is instant. */
  const [albumData, setAlbumData] = useState({});   // albumId → { tracks, busy }
  const [artistData, setArtistData] = useState({}); // artistId → { albums, top, busy }
  /* artistId → { started, tracks[], done, total } — every track on every
     release, which is the only way to answer "what of theirs don't I have".
     Track search can't: it ranks by relevance and stops at 20. */
  const [artistTracks, setArtistTracks] = useState({});
  /* On-demand Soulseek lookups, one per thing asked about. Keyed and cached
     so asking twice costs one search. */
  const [songProbes, setSongProbes] = useState({});   // songId  → { busy, sources[], done }
  const [albumProbes, setAlbumProbes] = useState({}); // albumId → { busy, match, folders, done }

  const inputRef = useRef(null);
  const listRef = useRef(null);
  const reqRef = useRef(0);
  /* probeAlbum needs the tracklist AFTER its own await, by which point the
     `albumData` it closed over is stale — the tracklist may well have landed
     during the peer search. A ref reads the current one. */
  const albumDataRef = useRef({});
  useEffect(() => { albumDataRef.current = albumData; }, [albumData]);
  /* A playlist (yours, Spotify's, Liked Songs, a mix) has its own design in
     this view and only two looks, Dark and Immerse, kept apart from the
     albums' pick. Until one is picked it's Immerse when the app is. */
  const plView = frame?.kind === 'album' && !!frame.album.collection
    && (!!frame.album.playlist || ['playlist', 'liked', 'mix'].includes(frame.album.context?.kind));
  const [plLookPick, setPlLookPick] = useState(() => {
    try { const v = localStorage.getItem('studio:playlistLook'); return v === 'dark' || v === 'immerse' ? v : null; } catch { return null; }
  });
  const pickPlLook = useCallback((v) => {
    setPlLookPick(v);
    try { localStorage.setItem('studio:playlistLook', v); } catch { /* kept for this session only */ }
  }, []);
  const plLook = plLookPick || (look === 'immerse' ? 'immerse' : 'dark');
  /* How each playlist's songs are sorted (sortPlaylistRows), kept per
     playlist; its window shares it. */
  const [plSorts, setPlSorts] = useState(() => {
    try { return JSON.parse(localStorage.getItem('studio:playlistSort') || '{}') || {}; } catch { return {}; }
  });
  const plSort = plView ? plSorts[frame.album.albumId] || null : null;
  const writeSort = useCallback((pick) => {
    const id = frame?.album?.albumId;
    if (!id) return;
    setPlSorts((m) => {
      const next = pick(m[id]);
      const n = { ...m };
      if (next) n[id] = next; else delete n[id];
      try { localStorage.setItem('studio:playlistSort', JSON.stringify(n)); } catch { /* kept for this session only */ }
      return n;
    });
  }, [frame?.album?.albumId]);
  // A column sorts up, then down, then goes back to the playlist's order.
  const sortBy = useCallback((by) => writeSort((cur) => (
    by === 'order' ? null : !cur || cur.by !== by ? { by, dir: 1 } : cur.dir > 0 ? { by, dir: -1 } : null
  )), [writeSort]);
  const setSortTo = useCallback((next) => writeSort(() => next), [writeSort]);
  /* What's typed in a playlist window's search box, narrowing its songs. */
  const [plQuery, setPlQuery] = useState('');
  useEffect(() => { setPlQuery(''); }, [frame?.album?.albumId]);
  const albumLook = frame?.kind === 'album' ? (plView ? plLook : lookPick === 'auto' ? look : lookPick) : null;
  /* A playlist's cover: the one it was given, or else four of its songs'
     albums in a square (one when it has fewer), as its page always showed. */
  const plTiles = useMemo(() => {
    if (!plView) return [];
    if (frame.album.albumArtUrl) return [frame.album.albumArtUrl];
    const seen = [];
    for (const t of albumData[frame.album.albumId]?.tracks || []) {
      if (t.albumArtUrl && !seen.includes(t.albumArtUrl)) seen.push(t.albumArtUrl);
      if (seen.length === 4) break;
    }
    return seen.length === 4 ? seen : seen.slice(0, 1);
  }, [plView, frame, albumData]);
  /* A playlist's Immerse takes its colors from the song playing, and from
     the playlist's cover while nothing plays. */
  const plSongArt = plView ? mini?.art || '' : '';
  // The open album's colors, read from its cover.
  const lookArt = frame?.kind === 'album' ? (plView ? plSongArt || plTiles[0] || '' : frame.album.albumArtUrl || '') : '';
  const lookKey = plView && !plSongArt ? plTiles.slice(0, 3).join('\n') : lookArt;
  const [lookTheme, setLookTheme] = useState(null);
  useEffect(() => {
    if (!lookKey) { setLookTheme(null); return undefined; }
    let live = true;
    Promise.all(lookKey.split('\n').map((src) => sampleCoverTheme(src).catch(() => null))).then(([t, ...more]) => {
      if (!live || !t) return;
      const wash = pageWash(recordWashSource(t));
      const shadeOf = (w, k) => w.split(',').map((n) => Math.round(Number(n) * k)).join(', ');
      const others = more.filter(Boolean).map((x) => pageWash(recordWashSource(x)));
      setLookTheme({
        src: lookKey, wash, deep: recordDeep(t),
        mid: others[0] ? shadeOf(others[0], 0.9) : shadeOf(wash, 0.82),
        low: others[1] ? shadeOf(others[1], 0.7) : others[0] ? shadeOf(others[0], 0.6) : shadeOf(wash, 0.6),
        base: shadeOf(wash, 0.42),
      });
    }).catch(() => { if (live) setLookTheme(null); });
    return () => { live = false; };
  }, [lookKey]);
  /* A playlist keeps the last song's colors until the next song's are read,
     so Immerse fades from one to the other instead of dropping to dark in
     between. */
  const lookColors = lookTheme && (lookTheme.src === lookKey || (plView && lookKey)) ? lookTheme : null;
  /* Your playlist as it changes while it's open: songs moved, removed or
     added, a new name or cover. */
  useEffect(() => {
    if (!liveRecord?.albumId) return;
    const { albumId, tracks, name, albumArtUrl } = liveRecord;
    setAlbumData((m) => (m[albumId] ? { ...m, [albumId]: { tracks, busy: false } } : m));
    setStack((st) => (st.some((f) => f.kind === 'album' && f.album.albumId === albumId && (f.album.name !== name || f.album.albumArtUrl !== albumArtUrl))
      ? st.map((f) => (f.kind === 'album' && f.album.albumId === albumId ? { ...f, focusId: null, album: { ...f.album, name, albumArtUrl } } : f))
      : st));
  }, [liveRecord]);
  /* Editing a playlist happens right here: its name in place of the title,
     its cover, and a minus on each song. */
  const [plEdit, setPlEdit] = useState(false);
  const [plName, setPlName] = useState('');
  const plNameSkip = useRef(false);
  useEffect(() => { setPlEdit(false); }, [frame?.album?.albumId]);
  // Dragging a song to a new place, in a playlist that can be reordered.
  /* A playlist's lyrics panel: open or not, kept (the window shares it). */
  const [lyrOpen, setLyrOpen] = useState(() => { try { return localStorage.getItem('studio:playlistLyrics') === '1'; } catch { return false; } });
  const toggleLyrics = useCallback(() => setLyrOpen((o) => {
    try { localStorage.setItem('studio:playlistLyrics', o ? '0' : '1'); } catch { /* kept for this session only */ }
    return !o;
  }), []);
  // Not while sorted: the rows on screen aren't the playlist's order then.
  const plDrag = useRowDrag(plView && !plSort && !plQuery.trim() ? frame.album.move || null : null);

  /* ------------------------------------------------------- open / reset */
  useEffect(() => {
    if (!open) return undefined;
    /* A seed means something else started this search — a Discover tile, an
       artist page — so it replaces whatever was in the box. An empty seed
       leaves the last query alone, which is what re-opening expects. */
    if (seed) { setRaw(seed); setForceFor(''); }
    /* Re-opening keeps the last query, selected — typing replaces it, an
       arrow key keeps it. Before, the caret landed at the end and a new
       search meant clearing the old one by hand first. */
    const t = setTimeout(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      if (!seed) el.select();
    }, 20);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seed]);

  /* Closing plays out before the panel goes: it stays on screen, as it was,
     for its exit, and unmounts when that animation ends (the timer is only
     a backstop, for when animations don't run). */
  const [present, setPresent] = useState(open);
  useEffect(() => {
    if (open) { setPresent(true); return undefined; }
    const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => setPresent(false), still ? 0 : 600);
    return () => clearTimeout(t);
  }, [open]);
  const onPanelAnimEnd = (e) => { if (!open && e.target === e.currentTarget) setPresent(false); };

  /* Back from a release to the artist page it was opened from. The panel
     takes the page's size at once, so the page lays out at its own width
     and opens exactly where you left it; what animates is a mask, growing
     from the release panel's outline out to the full panel while the page
     fades in. Nothing resizes or reflows on the way. */
  const panelRef = useRef(null);
  const panelRect = useRef(null);
  useEffect(() => {
    const el = panelRef.current;
    if (!present || !el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => { panelRect.current = el.getBoundingClientRect(); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [present]);
  /* Whether this frame was reached by going back (the stack got shorter),
     noted once per frame change and kept while it shows, so redraws (a song
     starting, say) never replay the way-back animation. Going back, not
     whether a page has been left before: StrictMode's test unmount leaves
     a saved spot behind on a first visit too. */
  const navRef = useRef({ frame: null, len: 0, back: false });
  if (navRef.current.frame !== frame) {
    navRef.current = { frame, len: stack.length, back: stack.length < navRef.current.len };
  }
  const cameBack = navRef.current.back;
  const backTo = cameBack && frame?.kind === 'artist' && !!renderArtist ? frame : null;
  useLayoutEffect(() => {
    const el = panelRef.current;
    const from = panelRect.current;
    if (!el) return;
    const to = el.getBoundingClientRect();
    panelRect.current = to;
    if (!backTo || !from || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const inset = [from.top - to.top, to.right - from.right, to.bottom - from.bottom, from.left - to.left].map((v) => Math.max(0, v));
    if (inset.every((v) => v < 2)) return;
    el.animate([
      { clipPath: `inset(${inset.map((v) => `${v}px`).join(' ')} round 18px)` },
      { clipPath: 'inset(0px 0px 0px 0px round 18px)' },
    ], { duration: 340, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }, [backTo]);

  useEffect(() => {
    if (open || present) return;
    // Closing forgets the drill position but keeps the query, so re-opening
    // lands you back where you were reading rather than on a blank field.
    // Once it's gone, so the exit doesn't show the results flashing back.
    setStack([]);
    setExpandedTrack(null);
    setExpandedSong(null);
    setCursor(0);
    setShowCursor(true);
  }, [open, present]);

  /* ------------------------------------------------------------- search */
  useEffect(() => {
    if (!open) return undefined;
    const q = parsed;
    /* Nothing to ask, or nothing worth asking — see localCertainty. The
       Soulseek mode does its own searching. */
    if (!hasQuery || certain || slskMode) {
      /* Bumping the counter orphans anything already in flight. Without it,
         the search fired at "keshi drun" lands underneath the answer for
         "keshi drunk" and the panel fills with results it deliberately
         decided not to ask for. */
      reqRef.current += 1;
      setSpotify({ artists: [], albums: [], songs: [] });
      setSlsk({ rows: [], folders: [] });
      setPhase({ spotify: 'idle', slsk: 'idle' });
      setErrorNote('');
      setAnsweredFor(raw);
      return undefined;
    }

    const req = ++reqRef.current;
    const forRaw = raw;
    const noteLanded = (field) => setLanded((l) => (l.q === forRaw ? { ...l, [field]: true } : { q: forRaw, artists: false, albums: false, songs: false, [field]: true }));
    const timer = setTimeout(async () => {
      /* Soulseek only reports 'busy' when it's actually going to run. In fast
         mode it stays idle, so nothing in the chrome suggests the panel is
         still waiting on something — because it isn't. */
      setPhase({ spotify: 'busy', slsk: quality === 'best' ? 'busy' : 'idle' });
      setErrorNote('');

      const sq = providerQuery(q, 'spotify');
      const kq = providerQuery(q, 'soulseek');

      if (api()?.spotifySearch) {
        /* Three independent searches, three independent arrivals.
         *
         * These used to be joined with Promise.all, so nothing appeared until
         * the slowest finished — and the slowest is albums, which verifies its
         * results against the store before returning. Artists and songs were
         * typically ready long before, sitting in a resolved promise waiting
         * for a section the user might not even be looking at. Landing each
         * one as it arrives doesn't make the search faster, it makes it feel
         * roughly as fast as its quickest part rather than its slowest.
         *
         * Each guards on `req` so a superseded search can't paint over a newer
         * one, and `pending` tracks completion across all three so the busy
         * indicator still clears exactly once. */
        let pending = 3;
        const settle = () => {
          pending -= 1;
          if (pending === 0 && reqRef.current === req) {
            setPhase((p) => ({ ...p, spotify: 'done' }));
            setAnsweredFor(forRaw);
          }
        };
        const land = (field) => (rows) => {
          if (reqRef.current !== req) return;
          setSpotify((s) => ({ ...s, [field]: Array.isArray(rows) ? rows : [] }));
          noteLanded(field);
          settle();
        };
        /* Every provider in the chain failed (main.js already tried the Client
           ID, the signed-in account and iTunes). Say why instead of showing
           "Nothing matched", which reads as "no such music". */
        const fail = (field) => (e) => {
          if (reqRef.current !== req) return;
          noteLanded(field);
          setPhase((p) => ({ ...p, spotify: 'error' }));
          const msg = String(e?.message || e || '');
          setErrorNote(/429|rate.?limit/i.test(msg)
            ? 'Spotify and the fallback providers are rate-limiting searches right now. Wait a minute and try again.'
            : `Search failed${msg ? `: ${msg.replace(/^Error invoking remote method '[^']+':\s*/, '')}` : ''}.`);
          settle();
        };

        api().spotifySearch(sq).then(land('songs'), fail('songs'));

        if (api().spotifySearchArtists) {
          api().spotifySearchArtists(q.artist || sq).then(land('artists'), fail('artists'));
        } else { noteLanded('artists'); settle(); }

        if (api().spotifySearchAlbums) {
          api().spotifySearchAlbums(sq).then(land('albums'), fail('albums'));
        } else { noteLanded('albums'); settle(); }
      } else {
        setPhase((p) => ({ ...p, spotify: 'error' }));
        setErrorNote('Spotify search needs credentials. Add them in Settings.');
        setAnsweredFor(forRaw);
      }

      /* The background pass. Only in Best mode, and only ever ADDITIVE — when
         it answers, rows gain a lossless badge where one exists. It never
         reorders the list and never gates a Get, so landing late is harmless
         rather than disruptive. */
      if (quality === 'best' && api()?.soulseekSearch) {
        api().soulseekSearch(kq).then((res) => {
          if (reqRef.current !== req) return;
          if (res?.ok === false) { setPhase((p) => ({ ...p, slsk: 'error' })); return; }
          setSlsk({
            rows: Array.isArray(res?.results) ? res.results : [],
            folders: Array.isArray(res?.albums) ? res.albums : [],
          });
          setPhase((p) => ({ ...p, slsk: 'done' }));
        }).catch(() => {
          if (reqRef.current !== req) return;
          setPhase((p) => ({ ...p, slsk: 'error' }));
        });
      }
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, raw, hasQuery, certainId, slskMode]);

  /* ------------------------------------------------- tier 0: the library */
  /* The library has no section of its own any more — it merges into `songs`
     below, so an owned track and a downloadable one sit in one ranked list
     and a song appears exactly once. The count that used to live here is now
     rendered by the Songs header ("N already yours"), which is the only place
     it was ever read. */

  /* ------------------------------------------- library-aware artist facts */
  const libraryArtistCounts = useMemo(() => {
    const m = new Map();
    for (const t of library) {
      const k = normLoose(t.artist);
      if (!k) continue;
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  }, [library]);

  /* --------------------------------------------------------- result sets */
  const artists = useMemo(() => {
    const ranked = spotify.artists
      .map((a) => ({
        ...a,
        inLibraryCount: libraryArtistCounts.get(normLoose(a.name)) || 0,
        _score: scoreEntity(parsed, 'artist', {
          name: a.name,
          inLibraryCount: libraryArtistCounts.get(normLoose(a.name)) || 0,
        }),
      }))
      .filter((a) => a._score >= 40)
      .sort((a, b) => b._score - a._score
        || (Number(b.followers) || 0) - (Number(a.followers) || 0));
    /* Typed a name outright? Then that IS the answer, and everything else in
       the list is a substring accident. This runs before the weight test
       because it needs no popularity signal at all — which is the whole point:
       "dance gavin dance" resolves to one artist on the strength of the name
       matching, whether or not the provider can tell us how big either act is.

       Strict before loose. normLoose strips punctuation, so on its own it
       calls "Slayr" and "Slay-R" the same artist and then the weight tiebreak
       hands the page to whichever has more records — the wrong one, with the
       right one's songs mixed in. When something matches the query exactly as
       typed, that's the artist; the near-miss only wins if nothing does. */
    const qStrict = normStrict(parsed.artist || parsed.text);
    const qName = normLoose(parsed.artist || parsed.text);
    if (qName.length >= 2) {
      const strict = ranked.filter((a) => normStrict(a.name) === qStrict);
      if (strict.length) return strict.slice(0, MAX_ARTISTS);
      const exact = ranked.filter((a) => normLoose(a.name) === qName);
      if (exact.length) return exact.slice(0, MAX_ARTISTS);
    }

    /* Same name, different weight. When the top hit is an exact-name match
       with real audience data behind it, the query means THAT artist — a
       namesake with a fraction of the audience is a coincidence of
       spelling, not a candidate. Runner-ups survive only if they'd
       plausibly be meant too (within ~20% of the top act's weight).
     *
     * `weight` is not just followers any more. iTunes has no follower count
     * and hardcodes null, so the gate below was reading `!Number(null)` as
     * true on every single search and returning early — the cull hadn't run
     * at all since Spotify stopped being the default provider. Catalogue size
     * is the proxy that survives the switch: it's coarser than followers, but
     * it's the same shape of claim (a big act has more records than their
     * namesake) and it's a number both providers can produce. */
    const weight = (a) => Number(a.followers) || Number(a.releaseCount) || 0;
    const top = ranked[0];
    if (!top || top._score < 120 || !weight(top)) {
      return ranked.slice(0, MAX_ARTISTS);
    }
    const floor = weight(top) * 0.2;
    return ranked
      .filter((a) => a === top || weight(a) >= floor)
      .slice(0, MAX_ARTISTS);
  }, [spotify.artists, parsed, libraryArtistCounts]);

  /* ---- Artist portraits --------------------------------------------------
     Fetched AFTER the rows are on screen, deliberately.

     The iTunes musicArtist entity has no artwork field at all, so a photo has
     to be found elsewhere — the artist's Apple Music page, or Deezer
     corroborated against their release titles. Both are slow: an HTML document
     and a two-request verification respectively. Resolving them inside the
     search made every artist row wait on its own photograph, which is a poor
     trade when the row is perfectly readable without one.

     So rows arrive with a sleeve (always correct, just not a face) and the
     portrait swaps in when it lands. The provider caches by artist id, so this
     is one fetch per artist ever, not one per search. */
  const [artistPhotos, setArtistPhotos] = useState({});
  useEffect(() => {
    const a = api();
    if (!a?.artistPortrait && !a?.artistHeaderImage) return undefined;
    const want = artists.filter((x) => x.id && x.name && artistPhotos[x.id] === undefined);
    if (!want.length) return undefined;
    let cancelled = false;
    (async () => {
      const got = await Promise.all(want.map(async (x) => {
        if (a.artistPortrait) {
          const r = await a.artistPortrait(x.id, x.name, x.viewUrl).catch(() => null);
          if (r?.url) return r.url;
        }
        /* TheAudioDB last: name-searched AND user-contributed, so it can return
           both the wrong artist and, worse, a right artist with a stranger's
           photo. Only worth asking when nothing better exists. */
        if (a.artistHeaderImage) {
          const r = await a.artistHeaderImage(x.name, x.id).catch(() => null);
          if (r?.thumb) return r.thumb;
        }
        return null;
      }));
      if (cancelled) return;
      setArtistPhotos((m) => {
        const next = { ...m };
        want.forEach((x, i) => { next[x.id] = got[i]; });
        return next;
      });
    })();
    return () => { cancelled = true; };
  }, [artists, artistPhotos]);

  /* One rule for every place an artist gets a picture, so a row and the frame
     it opens can't disagree about what the artist looks like. */
  const artistImage = useCallback(
    (a) => artistPhotos[a?.id] || a?.image || a?.coverImage || '',
    [artistPhotos],
  );

  /* ---- Artist lock -------------------------------------------------------
     When the WHOLE query is exactly an artist's name, the search stops being
     a text match and becomes "show me this artist".

     Without this, searching "slayr" ranks by title relevance, so five
     unrelated one-track singles that happen to be *called* "Slayr" score 100
     and bury the actual artist's records, which mostly don't contain the word
     at all. Title relevance is the wrong question once we know the query is a
     name.

     Deliberately strict: the normalised query must EQUAL the artist's name.
     "keshi gabriel" doesn't lock, because there the album title genuinely is
     half the query and title matching is exactly what's wanted. */
  const artistLock = useMemo(() => {
    const q = normLoose(parsed.artist || parsed.text);
    if (!q || q.length < 2) return null;
    /* Several acts can share the exact name — for "keshi", Deezer returns
       a 1.6k-fan impostor next to the real one. The audience decides who
       the query means: lock onto the most-followed spelling match, never
       merely the first. */
    const weight = (a) => Number(a?.followers) || Number(a?.releaseCount) || 0;
    /* Strict first, for the same reason the list above prefers it: locking
       onto the loosely-matching namesake filters the whole result set to the
       wrong artist, which is worse than not locking at all. */
    const qs = normStrict(parsed.artist || parsed.text);
    let best = null;
    for (const a of artists) {
      if (normStrict(a.name) !== qs) continue;
      if (!best || weight(a) > weight(best)) best = a;
    }
    if (best) return best;
    for (const a of artists) {
      if (normLoose(a.name) !== q) continue;
      if (!best || weight(a) > weight(best)) best = a;
    }
    return best;
  }, [artists, parsed.artist, parsed.text]);

  /* ---- Implied artist ----------------------------------------------------
     "drake iceman" isn't an artist's name and isn't a bare title — it's an
     artist PLUS something, and the artist results already know who: an
     exact-name match sitting at the head or tail of the query. Naming that
     artist changes what the other sections owe you: records credited to
     them are answers; rows merely containing both words are noise wearing
     the query. Strict like artistLock: whole-name hits only, edge of the
     query only (head or tail), never a middle fragment or substring. */
  const impliedLock = useMemo(() => {
    if (parsed.artist || artistLock) return null;
    const words = String(parsed.text || '').trim().split(/\s+/).filter(Boolean);
    if (words.length < 2) return null;
    for (const a of artists) {
      if (a._score < 120) continue;
      const n = normLoose(a.name);
      if (!n || n.length < 2) continue;
      for (let i = 1; i < words.length; i += 1) {
        if (normLoose(words.slice(0, i).join(' ')) === n) return a;   // "drake iceman"
        if (normLoose(words.slice(i).join(' ')) === n) return a;      // "iceman drake"
      }
    }
    return null;
  }, [artists, parsed.artist, parsed.text, artistLock]);

  /* One name for credit checks downstream — a real lock wins, an implied
     one fills in. */
  const effectiveLock = artistLock || impliedLock;

  /* Their real discography. /artists/{id}/albums is authoritative and
     complete; album SEARCH is neither, which is the whole problem above. */
  const [discog, setDiscog] = useState({});   // artistId → albums[]
  const [topTracks, setTopTracks] = useState({});  // artistId → tracks[]

  /* Warm BOTH halves of the artist frame, not just the releases.
   *
   * The discography was prefetched here and the songs weren't, so opening an
   * artist painted the Releases list instantly and then sat there for a beat
   * with an empty Top songs header above it — the two sections were racing
   * from different starting lines. Top songs is also the slower fetch of the
   * two (a ranking search plus a batched read of their releases), so it's the
   * one that most needs the head start.
   *
   * Fired on LOCK, which happens as soon as a search resolves to one artist —
   * typically several hundred milliseconds before the click that opens them. */
  const warmArtist = useCallback((id, name) => {
    if (!id) return;
    if (!discog[id] && api()?.spotifyArtistAlbums) {
      api().spotifyArtistAlbums(id)
        .then((albs) => setDiscog((m) => (m[id] ? m : { ...m, [id]: Array.isArray(albs) ? albs : [] })))
        // Failed is an answer too (no discography: the search's albums stand).
        .catch(() => setDiscog((m) => (m[id] ? m : { ...m, [id]: [] })));
    }
    if (!topTracks[id] && api()?.spotifyArtistTopTracks) {
      api().spotifyArtistTopTracks(id, name)
        .then((t) => setTopTracks((m) => (m[id] ? m : { ...m, [id]: Array.isArray(t) ? t : [] })))
        .catch(() => {});
    }
  }, [discog, topTracks]);

  useEffect(() => {
    if (!artistLock?.id) return;
    warmArtist(artistLock.id, artistLock.name);
  }, [artistLock?.id, artistLock?.name, warmArtist]);

  /* Also warm when an artist frame opens (clicking an artist that isn't the
     locked one) — a cache hit if the lock already covered them. */
  useEffect(() => {
    if (frame?.kind !== 'artist') return;
    warmArtist(frame.artist.id, frame.artist.name);
  }, [frame?.kind, frame?.artist?.id, frame?.artist?.name, warmArtist]);

  const lockedDiscog = artistLock ? discog[artistLock.id] : null;

  /** Is this record actually credited to the locked (or implied) artist?
      Lead-credit EQUALITY, not substring: "Keshia Chanté" contains the
      letters of Keshi, and a loose includes() handed her catalogue the
      locked-artist bonus and a seat in his discography. The lead credit —
      who the record is BY, guests stripped — must be the artist itself. */
  const creditedToLock = useCallback((artistsStr) => {
    if (!effectiveLock) return true;
    /* creditMatchesArtist, not leadCredit — see creditMatchesArtist. This
       comparison used to decompose the credit, so "Sleeping With Sirens"
       reduced to "Sleeping", never matched its own name, and every album the
       band has took the -70 penalty below and fell out of the results. */
    return creditMatchesArtist(artistsStr, effectiveLock.name);
  }, [effectiveLock]);
  const albums = useMemo(() => {
    const fromSearch = spotify.albums
      /* Albums and EPs — two tracks and up. One-track releases are singles,
         and the Songs section below is already showing them; an album row for
         one drills into a tracklist of itself.
         An unknown count (0) still passes: see isSongSizedRelease. */
      .filter((a) => !isSongSizedRelease(a))
      .filter((a) => passesScopes(parsed, { artist: a.artists, album: a.name, year: a.releaseDate }))
      .map((a) => {
        let s = scoreEntity(parsed, 'album', a);
        /* Locked (typed the name outright or an edge of the query named
           one) but the discography hasn't landed yet — hold the line in
           the meantime so the wrong albums don't flash up and then
           reshuffle. Under an implied lock this is what buries the tribute
           singles: not credited to that artist, not competing. */
        if (effectiveLock) s += creditedToLock(a.artists) ? 60 : -70;
        return { ...a, _score: s };
      })
      .filter((a) => a._score >= 45)
      .sort((a, b) => b._score - a._score);
    /* Typed an artist's name: their albums and EPs are their discography
       (newest first), not whichever albums the search happened to turn up,
       which are mostly albums of songs that matched the words. It's the
       whole list: nothing from the album search joins it later, so the
       answer doesn't change after it's shown. */
    if (artistLock && lockedDiscog?.length) {
      return lockedDiscog
        .filter((a) => a?.albumId && !isSongSizedRelease(a))
        .map((a) => ({ ...a, albumType: a.albumType || a.albumGroup || '' }))
        .slice(0, MAX_ALBUMS);
    }
    return fromSearch.slice(0, MAX_ALBUMS);
  }, [spotify.albums, parsed, effectiveLock, creditedToLock, artistLock, lockedDiscog]);

  /* Songs merge the two sources: Spotify supplies the metadata, Soulseek the
     file. Where both know a song, one row shows the good title AND the real
     file — which is the pairing the old two-source toggle made impossible. */
  const slskGroups = useMemo(() => groupSlskFiles(slsk.rows), [slsk.rows]);

  const songs = useMemo(() => {
    const byTitle = new Map();
    for (const g of slskGroups) byTitle.set(normLoose(g.title), g);

    /* ---- One list, not two -------------------------------------------
       A song you own and a song you don't are the same song in different
       states, so they belong in one list where each row offers the verb
       that fits it. Splitting them into "your library" and "to download"
       is what made a song you own appear twice — once as a row you can
       play, once as a row wearing a tick telling you not to
       press it. The badge was an apology for the duplicate. */
    const rows = new Map();   // dedupe key → row
    const keyOf = (title, artist) => `${normTitle(title)}|${normLoose(artist).slice(0, 24)}`;

    /* sameSongFamily — "is this the same recording, another pressing?" —
       now lives in instantSearch.js, because the certainty gate above needs
       the identical rule and two copies of a sameness test drift. */

    /* Library first, so an owned song claims its key and a catalogue row for
       the same recording merges into it rather than the other way round. */
    const ownedRows = [];   // visible owned titles, for duplicate suppression
    for (const t of library) {
      if (!passesScopes(parsed, { artist: t.artist, album: t.album, title: t.title })) continue;
      const s = scoreEntity(parsed, 'track', { title: t.title, artists: t.artist });
      if (s < 40) continue;
      ownedRows.push({ title: t.title, artist: t.artist, album: t.album });
      rows.set(keyOf(t.title, t.artist), {
        kind: 'song',
        id: `lib:${t.id}`,
        libTrack: t,
        spotify: null,
        slsk: null,
        owned: true,
        /* A mild lift, not a categorical one. You chose to own this, which
           is weak evidence you meant it — but not enough to bury the rest. */
        _score: s + 8,
      });
    }

    /* Your copy and a catalogue row are one song only on the same album: the
       same title from a live set or another record is a different song, and
       both show. (No album on the catalogue row: same song, as before.) */
    const albumOf = (x) => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const sameAlbum = (libAlbum, r) => !r.album || albumOf(libAlbum) === albumOf(r.album);

    /* One song can come back several times: from the artist's own album and
       from compilations ("Various Artists", playlist-style albums the artist
       only appears on). Whichever Spotify listed first used to win, so a
       search for an artist's song could show a compilation copy. Each song
       now keeps its best copy: the artist's own release first, then the most
       played. The album list from the same search says who an album is by. */
    const albumBy = new Map(spotify.albums.map((a) => [a.albumId, a.artists || '']));
    const ownRelease = (r) => {
      const by = albumBy.get(r.albumId);
      if (by == null || !by) return true; // unknown: don't penalize
      if (/^various artists$/i.test(by.trim())) return false;
      const lead = normLoose(leadCredit(r.artists));
      return !lead || normLoose(by).includes(lead);
    };
    const copyRank = (r) => (ownRelease(r) ? 1000 : 0) + (Number(r.popularity) || 0);
    const bestCopy = new Map();
    for (const r of spotify.songs) {
      const k = keyOf(r.title, r.artists);
      const cur = bestCopy.get(k);
      if (!cur || copyRank(r) > copyRank(cur)) bestCopy.set(k, r);
    }
    for (const r of spotify.songs) {
      if (bestCopy.get(keyOf(r.title, r.artists)) !== r) continue;
      if (!passesScopes(parsed, { artist: r.artists, album: r.album, title: r.title })) continue;
      const s = scoreEntity(parsed, 'track', r);
      if (s < 40) continue;
      let k = keyOf(r.title, r.artists);
      let existing = rows.get(k);
      if (existing?.libTrack && !sameAlbum(existing.libTrack.album, r)) {
        k = `${k}|${albumOf(r.album)}`;
        existing = rows.get(k);
      }
      if (existing) {
        // Same recording — attach the catalogue metadata to the owned row.
        existing.spotify = r;
        existing.slsk = existing.slsk || byTitle.get(normLoose(r.title)) || null;
        continue;
      }
      /* You already own this song — same base title, same lead credit.
         One row is the answer; a shelf of streaming duplicates isn't
         options, it's noise. */
      if (ownedRows.some((o) => sameSongFamily(o.title, o.artist, r.title, r.artists) && sameAlbum(o.album, r))) continue;
      rows.set(k, {
        kind: 'song',
        id: r.spotifyId,
        libTrack: null,
        spotify: r,
        slsk: byTitle.get(normLoose(r.title)) || null,
        owned: alreadyOwned?.(r.title, r.artists, r.album || undefined, r.spotifyId) || false,
        /* Same lock as the albums above: on a bare artist-name query, a song
           BY them beats a song merely CALLED their name. Demoted rather than
           dropped — a guest credit that didn't make it into the artists
           string is a real thing, and shouldn't vanish. */
        _score: s + ((artistLock || impliedLock) ? (creditedToLock(r.artists) ? 45 : -55) : 0),
      });
    }

    // Network-only finds: bootlegs, regional releases, things Spotify dropped.
    for (const g of slskGroups) {
      const k = keyOf(g.title, g.artist);
      if (rows.has(k)) continue;
      /* A copy you own makes network mirrors of it redundant too. */
      if (ownedRows.some((o) => sameSongFamily(o.title, o.artist, g.title, g.artist))) continue;
      const s = scoreEntity(parsed, 'track', { title: g.title, artists: g.artist });
      if (s < 48) continue;
      rows.set(k, {
        kind: 'song', id: `g:${g.key}`, libTrack: null, spotify: null, slsk: g,
        owned: false, networkOnly: true, _score: s - 6,
      });
    }

    let all = [...rows.values()];
    if (parsed.missingOnly) all = all.filter((x) => !x.owned);
    if (parsed.ownedOnly) all = all.filter((x) => x.owned);
    if (parsed.losslessOnly) all = all.filter((x) => x.slsk?.best?._q?.lossless);
    /* Pure relevance order. An older rule reserved slots for unowned rows
       and evicted yours to fill them — the opposite of what a search owes
       you once you own the thing: your copy IS the result, full stop. */
    all.sort((a, b) => b._score - a._score);

    /* `all` is handed back whole because the band pages through it — the cap
       only ever applied to what the merged Songs section shows. */
    return { list: all.slice(0, MAX_SONGS), all };
  }, [spotify.songs, spotify.albums, slskGroups, library, parsed, alreadyOwned, artistLock, impliedLock, creditedToLock]);

  const folders = useMemo(() => (
    slsk.folders
      .map((f) => ({
        ...f,
        _q: slskQuality(f.ext, f.bitrate),
        _score: scoreEntity(parsed, 'folder', {
          name: f.displayName, lossless: slskQuality(f.ext, f.bitrate).lossless, slots: f.slots,
        }),
      }))
      .filter((f) => (parsed.losslessOnly ? f._q.lossless : true))
      .sort((a, b) => b._score - a._score)
      .slice(0, MAX_FOLDERS)
  ), [slsk.folders, parsed]);

  /* ---- Rung 2: the band --------------------------------------------------
     Confident library matches, pinned above the network at a fixed height.

     Pinning fixes something that isn't about preference: the library tier is
     synchronous and Spotify lands ~300ms later, so today the top row can
     change UNDER THE CURSOR mid-typing as network rows leapfrog owned ones
     on score. A pinned band keeps the top of the panel still while
     everything below it is still settling.

     Paged rather than scrolled, and paged by ROWS rather than tiles: songs
     are identified by text, not by cover art, so a horizontal strip of forty
     thumbnails for "you" trades vertical space for an unreadable row. */
  const band = useMemo(() => {
    if (frame || certain) return { rows: [], shown: [], total: 0, pages: 1, page: 0, from: 0, to: 0 };
    const rows = songs.all.filter((x) => x.owned && x._score >= CONFIDENT);
    const pages = Math.max(1, Math.ceil(rows.length / BAND));
    const page = Math.min(bandPage, pages - 1);
    return {
      rows,
      shown: rows.slice(page * BAND, page * BAND + BAND),
      total: rows.length,
      pages,
      page,
      from: rows.length ? page * BAND + 1 : 0,
      to: Math.min(rows.length, page * BAND + BAND),
    };
  }, [songs.all, frame, certain, bandPage]);

  const pageBand = useCallback((dir) => {
    setBandPage((p) => {
      const n = band.pages;
      if (n < 2) return 0;
      return ((Math.min(p, n - 1) + (dir > 0 ? 1 : n - 1)) % n);
    });
  }, [band.pages]);

  /* ------------------------------------------------ the linear item list */
  /* Keyboard navigation needs one flat, ordered array; sections are derived
     from it at render time by watching `group` change. Building it the other
     way round — sections owning their rows — is what makes arrow keys in a
     grouped list turn into a special case per group. */
  const liveItems = useMemo(() => {
    // Soulseek draws its own list, and Enter mustn't act on rows nobody can see.
    if (frame?.kind === 'slsk' || (slskMode && !frame)) return [];
    if (frame?.kind === 'album') {
      const d = albumData[frame.album.albumId] || {};
      const all = plView ? filterPlaylistRows(d.tracks || [], plQuery) : d.tracks || [];
      const tracks = plSort ? sortPlaylistRows(all, plSort) : all;
      const list = [];
      tracks.forEach((t, i) => {
        const key = trackKey(t, i);
        list.push({ key: `t:${key}`, group: frame.album.collection ? 'Songs' : 'Tracklist', kind: 'albumtrack', data: { track: t, index: i, tKey: key } });
        if (expandedTrack === key) {
          const srcs = albumProbes[frame.album.albumId]?.match?.sources?.get(key) || [];
          srcs.forEach((s, si) => {
            list.push({ key: `s:${key}:${s.id}`, group: 'Tracklist', kind: 'source', data: { source: s, track: t, index: si } });
          });
        }
      });
      return list;
    }

    if (frame?.kind === 'artist' && renderArtist) return []; // the embedded view has no rows
    if (frame?.kind === 'artist') {
      const d = artistData[frame.artist.id] || {};
      /* Merge search results (spotify.albums) with discography for consistency
         with Results frame. Search finds orphaned releases under duplicate
         artist entities; discography provides dates/track counts. Dedup by title. */
      const byId = new Map();
      const byName = new Map();
      const put = (a) => {
        /* releaseKey, NOT normTitle — see releaseKey. normTitle strips the
           parenthetical, so the two Coachella weekends and every deluxe edition
           collapsed into a single row here even after itunesClient started
           returning them separately. This dedupe was undoing that fix. */
        const nk = releaseKey(a.name);
        const dupe = byId.get(a.albumId) || (nk ? byName.get(nk) : null);
        if (dupe) {
          if (!dupe.releaseDate && a.releaseDate) dupe.releaseDate = a.releaseDate;
          if (!dupe.totalTracks && a.totalTracks) dupe.totalTracks = a.totalTracks;
          return;
        }
        const rec = { ...a };
        byId.set(rec.albumId, rec);
        if (nk) byName.set(nk, rec);
      };
      const discogAlbums = discog[frame.artist.id] || d.albums || [];
      for (const a of discogAlbums) put(a);
      /* Merge search results to catch releases the endpoint misses.
         Credit-checked, because spotify.albums holds the results for whatever
         is in the search box, which is not necessarily this artist — without
         the check, opening an artist from a two-name query staples the other
         act's records onto their page. Lead credit only: a guest feature is
         not their album. */
      /* Strict, so a same-name act's records can't be merged onto this page
         through the search-results side door. */
      for (const a of spotify.albums) {
        if (!creditMatchesArtist(a.artists, frame.artist.name)) continue;
        put(a);
      }
      /* This list was built and then dropped on the floor — every section
         below read `discogAlbums` instead, so the merge above did nothing and
         releases the artist-lookup missed stayed missing. */
      const mergedAlbums = [...byId.values()];
      const ex = artistTracks[frame.artist.id] || {};
      const list = [];

      /* No "In your library" section here, deliberately. Opening an artist is
         asking what they HAVE that you don't — songs you already own are the
         one thing you can't act on from this frame, so listing them costs
         rows and answers nothing. The count still appears in the hero, which
         is where a fact you can't click belongs. */

      /* Releases means RECORDS — albums and EPs. Nothing else.
         The singles bucket is deliberately dropped: a one-track single is a
         song wearing a cover, and a row that opens into a tracklist of one
         thing isn't a record you browse. Nothing is lost by dropping them,
         because expandArtist walks every release including singles, so their
         tracks are already sitting in Songs below — this only stops the same
         recording appearing twice in two different shapes.

         EPs stay with albums rather than going to Songs. An EP has its own
         identity and its own running order; opening one is a real thing to
         want, and flattening it would leave those tracks reachable only as
         loose songs. The line is "is this a record" — 2+ tracks qualifies. */
      /* Same floor the results frame uses: 1-track releases are singles.
         Applied BEFORE groupReleases so a single can't slip through by being
         labelled "album" by the provider. */
      /* Releases the expansion pass opened and found nothing in — see the
         `dead` note in expandArtist. Belt and braces now that itunesClient
         verifies collections before returning them; this still catches the
         case where a release has tracks but none of them are the artist's. */
      const dead = new Set(ex.dead || []);

      /* ---- Top songs, and only top songs ------------------------------
         This section used to try to be the artist's ENTIRE catalogue, built by
         opening every release one at a time. It was slow enough that it was
         still filling in while you read it — which is why it looked like "only
         a handful" of songs — and a complete song list is the wrong shape for
         this frame anyway: the releases below are how you find a deep cut, and
         a thousand-row list is how you fail to.

         Above the releases, deliberately. Someone opening an artist wants the
         song they half-remember first and the shelf second; making them scroll
         a discography to reach the hits inverts that. */
      const seenTop = new Set();
      /* Prefetched copy wins when it's there — it was started at lock time and
         has usually landed before the frame opens, whereas d.top starts on
         click. Same data either way. */
      (topTracks[frame.artist.id] || d.top || [])
        .filter((t) => {
          if (!t?.spotifyId) return false;
          /* Credited at all, not necessarily first.
             These rows are already restricted to the artist's own releases by
             the provider, so this is a backstop against a mismatched row
             rather than the primary filter — and insisting on LEAD credit here
             quietly deleted half of every collaborative album, since those
             list some tracks as "A & B" and others as "B & A". */
          if (!creditIncludesArtist(t.artists, frame.artist.name)) return false;
          /* Owned songs STAY. They were filtered out, which is why a
             well-covered artist showed four top songs and a thin one showed
             ten — the section silently became "top songs you're missing" and
             stopped being a recognisable list of their hits. The row already
             renders a tick instead of a Get button, so an owned track
             costs nothing to show and its absence was the confusing part. */
          const k = normLoose(t.title);
          if (!k || seenTop.has(k)) return false;
          seenTop.add(k);
          return true;
        })
        .slice(0, ARTIST_TOP_SONGS)
        .forEach((t) => list.push({ key: `tt:${t.spotifyId}`, group: 'Top songs', kind: 'toptrack', data: t }));

      const g = groupReleases(
        mergedAlbums.filter((a) => !isSongSizedRelease(a) && !dead.has(a.albumId)),
      );
      const releases = [...g.albums, ...g.eps]
        .sort((x, y) => String(y.releaseDate || '').localeCompare(String(x.releaseDate || '')));
      releases.forEach((a) => list.push({ key: `a:${a.albumId}`, group: 'Releases', kind: 'release', data: a }));

      if (g.appearsOn.length) {
        g.appearsOn.slice(0, 4).forEach((a) => list.push({ key: `a:${a.albumId}`, group: 'Appears on', kind: 'release', data: a }));
      }
      return list;
    }

    /* Results frame. */
    const list = [];

    /* Empty box: recent searches are hidden for now (they'll be back in a
       later version with a better look). They're still saved as you search,
       so nothing is lost when they return; to show them again, push them
       here: recents.forEach((q) => list.push({ key: `rc:${q}`, group:
       'Recent', kind: 'recent', data: { q } })). */
    if (!hasQuery) return list;

    /* Rung 1. Nothing was searched, so there is nothing else to show — just
       the song, and an explicit way to search anyway. The escape hatch is
       not optional: skipping the network SILENTLY, on the one occasion
       someone wanted a better copy of a song they own, is indistinguishable
       from the search being broken. */
    if (certain) {
      const row = songs.all.find((x) => x.libTrack?.id === certain.track.id);
      if (row) list.push({ key: `sg:${row.id}`, group: 'In your library', kind: 'song', data: row });
      list.push({ key: 'act:anyway', group: 'More', kind: 'action', data: { action: 'anyway' } });
      return list;
    }

    /* Rung 2, and it sits ABOVE artists and albums rather than above the
       network only. Something you already have is the most complete answer
       the panel can give — it needs no download and no round trip — so it
       outranks a catalogue entry for the same thing by definition. The whole
       band is claimed, not just the visible page, or page two's rows turn up
       a second time under Songs. */
    /* No "In your library" band at the top — results are the catalogue, and
       the songs you own appear in Songs with a Play verb instead. */
    const banded = new Set();

    artists.forEach((a) => list.push({ key: `ar:${a.id}`, group: 'Artists', kind: 'artist', data: a }));
    albums.forEach((a) => list.push({ key: `al:${a.albumId}`, group: 'Albums & EPs', kind: 'album', data: a }));

    songs.list.filter((s) => !banded.has(s.id)).forEach((s) => {
      list.push({ key: `sg:${s.id}`, group: 'Songs', kind: 'song', data: s });
      if (expandedSong === s.id) {
        const p = songProbes[s.id];
        (p?.sources || []).slice(0, 6).forEach((src, si) => {
          list.push({
            key: `ss:${s.id}:${src.id}`, group: 'Songs',
            kind: 'source', data: { source: src, index: si },
          });
        });
      }
    });
    /* The old "N more of yours" expander lived here. The band replaces it:
       same information, better shape — a pager that shows those rows rather
       than a row that promises them. */
    folders.forEach((f) => list.push({ key: `fd:${f.id}`, group: 'Album folders', kind: 'folder', data: f }));
    if (hasQuery) {
      /* The bridge back to the table.
         Playing from here is a one-shot: it acts and the palette closes. But
         some work needs the query to PERSIST — narrowing to eight tracks and
         retagging them one by one. That's a filtered table, not an overlay,
         and this is the row that hands the query over to one. */
      if (onFilterLibrary && band.total) {
        list.push({
          key: 'act:filter',
          group: 'More',
          kind: 'action',
          data: { action: 'filter', n: band.total },
        });
      }
      /* The same words, asked of Soulseek directly: every folder and file
         people share for it, not only the copies of songs found above. */
      if (api()?.soulseekSearchLive && !frame) {
        list.push({ key: 'act:slsk', group: 'More', kind: 'action', data: { action: 'slsk' } });
      }
      /* 'full' — "open the full results page" — is gone with the page it
         opened. The palette IS the results page now. */
      if (parsed.artist || parsed.album || parsed.year) {
        list.push({ key: 'act:wide', group: 'More', kind: 'action', data: { action: 'wide' } });
      }
    }
    return list;
  }, [frame, plView, plSort, plQuery, albumData, albumProbes, artistData, artistTracks, topTracks, discog, spotify.albums,
    expandedTrack, expandedSong, songProbes,
    artists, albums, songs, folders, hasQuery, parsed, certain, band, alreadyOwned, onFilterLibrary, recents, renderArtist, slskMode]);

  /* Instant means one complete answer, not a list that fills in. Results
     for what you've typed show only once everything for it is in: the
     artists, albums and songs searches, and, when the search names an
     artist, their whole discography (Albums & EPs is that list). Until then
     the last complete answer stays on screen, so nothing flashes, grows or
     reshuffles while you type. A discography that hasn't come after 2.5 s
     isn't waited for. Inside an album or artist view the list is live. */
  const [lockGaveUp, setLockGaveUp] = useState(null);
  useEffect(() => {
    if (!artistLock?.id || lockedDiscog != null) return undefined;
    const id = artistLock.id;
    const t = setTimeout(() => setLockGaveUp(id), 2500);
    return () => clearTimeout(t);
  }, [artistLock?.id, lockedDiscog]);
  const lockPending = !!artistLock && lockedDiscog == null && !!api()?.spotifyArtistAlbums && lockGaveUp !== artistLock.id;
  const lockAnswered = !!artistLock && lockedDiscog != null && lockedDiscog.length > 0
    && landed.q === raw && landed.artists && landed.songs;
  const ready = !!frame || !hasQuery || (answeredFor === raw && !lockPending) || lockAnswered;
  const lastAnswer = useRef([]);
  if (ready) lastAnswer.current = hasQuery || frame ? liveItems : [];
  const items = ready ? liveItems : lastAnswer.current;
  const waiting = !ready;

  /* Cursor never points past the end, and a re-search puts it back on top.
     A search shows it on its first result (Enter acts on that); an album,
     playlist or artist opens with nothing highlighted. */
  useEffect(() => { setCursor(0); setShowCursor(!stack.length); setBandPage(0); }, [raw, stack.length]);

  /* A song's link opens its album with that song picked out: the cursor
     lands on it (and scrolls to it) once the tracklist is in. */
  const focusedFrame = useRef(null);
  useEffect(() => {
    if (frame?.kind !== 'album' || !frame.focusId || focusedFrame.current === frame) return;
    if (!albumData[frame.album.albumId]?.tracks) return;
    focusedFrame.current = frame;
    const i = items.findIndex((x) => x.kind === 'albumtrack' && (x.data.track.spotifyId === frame.focusId
      || (!!x.data.track.libTrack && `lib:${x.data.track.libTrack.id}` === frame.focusId)));
    if (i >= 0) { setCursor(i); setShowCursor(true); }
  }, [frame, albumData, items]);

  /* Emptying the box means "start over", and a drilled frame has to go with it.
     The stack was only ever cleared on close, so clearing the query left the
     album tracklist sitting there over an empty search field with no crumb to
     back out of — the rows outlived the search that produced them, and the only
     way out was to close the panel entirely. */
  useEffect(() => {
    // A record opened from outside (`record`) was never a search's result.
    if (hasQuery || !stack.length || stack[0].root) return;
    setStack([]);
    setExpandedTrack(null);
    setExpandedSong(null);
  }, [hasQuery, stack]);
  useEffect(() => {
    if (cursor >= items.length) setCursor(Math.max(0, items.length - 1));
  }, [items.length, cursor]);

  /* How many rows the Releases section is showing, shared with the hero so the
     header and the list can't quote different numbers. Derived from `items`
     rather than recomputed, because a second derivation is a second thing to
     keep in sync. */
  const artistReleaseCount = useMemo(
    () => (frame?.kind === 'artist' ? items.filter((i) => i.group === 'Releases').length : 0),
    [frame?.kind, items],
  );

  const current = items[cursor] || null;

  /* Keep the KEYBOARD-selected row in view — and ONLY the keyboard-selected
     one. This used to run on every cursor change, which made scrolling
     actively hostile to a mouse: the wheel drags rows past a stationary
     pointer, the pointer lands on a new row, that sets the cursor, and this
     scrolled the list back to where it started. The list fought the wheel.
     The arrow keys set nav.current; a pointer move clears it. */
  const nav = useRef(false);
  useEffect(() => {
    if (!nav.current) return;
    nav.current = false;
    const el = listRef.current?.querySelector('[data-cursor="1"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [cursor, items.length]);

  /* ------------------------------------------------------- frame loading */
  /**
   * The tracklist. Catalogue only, so the album peek is on screen and usable
   * in ~300ms — a real tracklist with a working Get on every row, before any
   * peer has been contacted.
   */
  const loadAlbum = useCallback(async (album, { force = false } = {}) => {
    const id = album.albumId;
    if (albumData[id]?.tracks && !force) return;
    setAlbumData((m) => ({ ...m, [id]: { ...(m[id] || {}), busy: true } }));
    let tracks = [];
    let empty = false;
    let error = '';
    try {
      const res = album.load ? { tracks: await album.load() } : await api()?.spotifyGetAlbumTracks?.(id);
      tracks = Array.isArray(res?.tracks) ? res.tracks : [];
      empty = !!res?.empty;
    } catch (e) {
      const msg = String(e?.message || e || '');
      error = /429|rate.?limit/i.test(msg)
        ? 'Spotify is rate-limiting requests right now, so this tracklist couldn\u2019t load. Try again in a minute.'
        : 'This tracklist couldn\u2019t load.';
    }
    /* Failures aren't cached as "loaded", so opening the record again retries. */
    setAlbumData((m) => ({ ...m, [id]: error ? { error, busy: false } : { tracks, empty, busy: false } }));
  }, [albumData]);

  /**
   * "Is there a better file for this record?"
   *
   * A separate, explicit step. In Best mode it fires as soon as the tracklist
   * lands; in Fast mode nothing happens until you press the button, so the
   * wait is always something you chose with a spinner you can see.
   */
  const probeAlbum = useCallback(async (album) => {
    const id = album.albumId;
    if (albumProbes[id]?.busy || albumProbes[id]?.done) return;
    setAlbumProbes((m) => ({ ...m, [id]: { busy: true } }));

    /* Scoped to THIS record. The original query was probably the artist's
       name, which returns their whole catalogue rather than one album's
       files — so the extra round trip buys a genuinely better answer. */
    let rows = [];
    let folders = [];
    try {
      const res = await api()?.soulseekSearch?.(`${album.artists} ${album.name}`.trim());
      if (res?.ok !== false) {
        rows = Array.isArray(res?.results) ? res.results : [];
        folders = Array.isArray(res?.albums) ? res.albums : [];
      }
    } catch { /* the coverage line reports the miss */ }

    // Anything the background pass already returned for this album counts too.
    const extra = slsk.rows.filter((r) => normLoose(r.folder || '').includes(normLoose(album.name)));
    const seen = new Set();
    const dedup = [...rows, ...extra].filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));

    const tracks = albumDataRef.current[id]?.tracks || [];
    const match = matchFilesToTracks(tracks, dedup, { albumName: album.name, artistName: album.artists });
    setAlbumProbes((m) => ({ ...m, [id]: { busy: false, done: true, match, folders } }));
  }, [albumProbes, slsk.rows]);

  /**
   * The same question for one song. One keystroke, one scoped search, the
   * per-peer list expands underneath. This is the escape hatch that makes
   * Fast mode safe to default to: wanting lossless for one track costs a
   * deliberate second, not eight seconds on every search you ever run.
   */
  const probeSong = useCallback(async (song) => {
    const id = song.id;
    if (songProbes[id]?.busy || songProbes[id]?.done) return;
    setSongProbes((m) => ({ ...m, [id]: { busy: true, sources: [] } }));
    const title = song.spotify?.title || song.slsk?.title || '';
    const artist = song.spotify?.artists || song.slsk?.artist || '';
    let sources = [];
    try {
      const res = await api()?.soulseekSearch?.(`${artist} ${title}`.trim());
      if (res?.ok !== false) {
        const groups = groupSlskFiles(Array.isArray(res?.results) ? res.results : []);
        const want = normLoose(title);
        const hit = groups.find((g) => normLoose(g.title) === want)
          || groups.find((g) => normLoose(g.title).includes(want));
        sources = hit ? rankSources(hit.sources) : [];
      }
    } catch { /* empty list reads as "nobody has it" */ }
    setSongProbes((m) => ({ ...m, [id]: { busy: false, done: true, sources } }));
  }, [songProbes]);

  const loadArtist = useCallback(async (artist) => {
    const id = artist.id;
    if (artistData[id]?.albums) return;
    setArtistData((m) => ({ ...m, [id]: { ...(m[id] || {}), busy: true } }));

    /* Two arrivals, not one. Promise.all held the albums hostage to the
       slower top-tracks call, so the whole frame waited on its slowest half
       even though the two sections render independently. */
    const put = (patch) => setArtistData((m) => ({ ...m, [id]: { ...(m[id] || {}), ...patch } }));

    const albums = api()?.spotifyArtistAlbums
      ? api().spotifyArtistAlbums(id).then((a) => (Array.isArray(a) ? a : [])).catch(() => [])
      : Promise.resolve([]);
    const top = api()?.spotifyArtistTopTracks
      ? api().spotifyArtistTopTracks(id, artist.name).then((t) => (Array.isArray(t) ? t : [])).catch(() => [])
      : Promise.resolve([]);

    albums.then((a) => put({ albums: a }));
    top.then((t) => put({ top: t }));
    await Promise.allSettled([albums, top]);
    put({ busy: false });
  }, [artistData]);

  /**
   * Every song an artist has, by walking their releases.
   *
   * One request per release, so it's pooled at EXPAND_CONCURRENCY and capped
   * at EXPAND_MAX_RELEASES — a client-credentials token gets 429'd on a
   * rolling request count, and an artist with 200 entries would otherwise
   * fire 200 calls the moment you pressed →.
   *
   * Rows land as they arrive rather than all at the end, because the first
   * album's worth of songs is useful long before the last one's, and a list
   * that fills in reads as working where a spinner reads as stuck.
   */
  const expandArtist = useCallback(async (artist, releases) => {
    const id = artist.id;
    if (artistTracks[id]?.started) return;

    /* Compilations and appears_on are other people's records — they'd bury a
       discography in greatest-hits duplicates and one-off features. They keep
       their own section as releases you can open. */
    const want = (releases || []).filter((r) => {
      const g = String(r.albumGroup || '').toLowerCase();
      return g !== 'appears_on' && g !== 'compilation';
    }).slice(0, EXPAND_MAX_RELEASES);

    setArtistTracks((m) => ({
      ...m,
      [id]: { started: true, tracks: [], dead: [], done: 0, total: want.length },
    }));
    if (!want.length) return;

    /* Dedupe across releases: the same song on the album, on its own single,
       and on the deluxe edition is ONE song. */
    const seen = new Set();
    const keyOf = (t) => `${normTitle(t.title)}|${normLoose(leadCredit(t.artists)).slice(0, 24)}`;

    /* THEIR songs, not songs they turn up on.
     *
     * A soundtrack or a label compilation is filed under every contributing
     * artist, so walking it pulls in seventeen tracks by other people plus the
     * one that's actually theirs. albumGroup can't catch this — iTunes reports
     * these as ordinary albums credited to the artist you looked up — but the
     * TRACK credits can: on a record that's really theirs they lead every row,
     * and on a compilation they lead one. Lead credit, so "keshi" still matches
     * "keshi, Guest" but not "Someone Else (feat. keshi)". */
    const wantLead = normLoose(leadCredit(artist.name));
    const isTheirs = (t) => !wantLead || normLoose(leadCredit(t.artists)) === wantLead;

    let next = 0;
    const worker = async () => {
      for (;;) {
        const i = next;
        next += 1;
        if (i >= want.length) return;
        const rel = want[i];
        let tracks = [];
        let empty = false;
        try {
          const res = await api()?.spotifyGetAlbumTracks?.(rel.albumId);
          tracks = Array.isArray(res?.tracks) ? res.tracks : [];
          empty = !!res?.empty;
        } catch { /* one release missing is not the whole list failing */ }
        const fresh = [];
        for (const t of tracks) {
          if (!t?.spotifyId) continue;
          if (!isTheirs(t)) continue;
          const k = keyOf(t);
          if (seen.has(k)) continue;
          seen.add(k);
          fresh.push({ ...t, _releaseDate: rel.releaseDate || '' });
        }
        /* Two ways a release earns a place on the hidden list, and both are
           things we can only learn by opening it:
             - the provider says it has no playable tracks at all (video
               albums, Apple-side collections);
             - it has tracks, but none of them are this artist's — which is
               what a soundtrack looks like from inside.
           Either way the row would open onto nothing worth reading, and a row
           that does that is worse than no row. */
        const dead = empty || (tracks.length > 0 && !tracks.some(isTheirs));
        setArtistTracks((m) => {
          const cur = m[id] || { started: true, tracks: [], done: 0, total: want.length, dead: [] };
          return {
            ...m,
            [id]: {
              ...cur,
              tracks: [...cur.tracks, ...fresh],
              dead: dead ? [...(cur.dead || []), rel.albumId] : (cur.dead || []),
              done: cur.done + 1,
            },
          };
        });
      }
    };
    await Promise.all(Array.from({ length: Math.min(EXPAND_CONCURRENCY, want.length) }, worker));
  }, [artistTracks]);

  /* A countdown open when its album comes out: its tracklist is asked for
     again at that moment, so Spotify's "Track 1", "Track 2"… turn into the
     real titles in front of you. Once more two minutes later only if some
     are still hidden. Nothing in between. */
  const loadAlbumRef = useRef(loadAlbum);
  loadAlbumRef.current = loadAlbum;
  useEffect(() => {
    const album = frame?.kind === 'album' ? frame.album : null;
    const cd = album?.context?.countdown;
    if (!cd) return undefined;
    const at = cd.releaseAt ? Date.parse(cd.releaseAt) : new Date(`${cd.releaseDate}T00:00:00`).getTime();
    const wait = at - Date.now();
    if (!Number.isFinite(at) || wait <= 0 || wait > 24 * 24 * 60 * 60 * 1000) return undefined;
    let again = null;
    const first = setTimeout(() => {
      loadAlbumRef.current(album, { force: true });
      again = setTimeout(() => {
        if (hasPlaceholderTitles(albumDataRef.current[album.albumId]?.tracks)) loadAlbumRef.current(album, { force: true });
      }, 2 * 60 * 1000);
    }, wait + 3000);
    return () => { clearTimeout(first); clearTimeout(again); };
  }, [frame?.kind, frame?.album?.albumId]);

  useEffect(() => {
    if (frame?.kind === 'album') {
      loadAlbum(frame.album);
      /* Best mode goes looking straight away; Fast mode waits to be asked.
         Either way the tracklist above is already on screen and every row's
         Get already works — the probe only decides whether that Get pulls a
         peer's file or goes through YouTube. */
      if (quality === 'best' && !frame.album.collection && !frame.album.lib) probeAlbum(frame.album);
    }
    if (frame?.kind === 'artist' && !renderArtist) loadArtist(frame.artist);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame?.kind, frame?.album?.albumId, frame?.artist?.id, quality]);

  /* ---- Discography trace -------------------------------------------------
     Turn on with  localStorage.setItem('studio:traceReleases', '1')  and
     reopen an artist. Off by default and costs nothing when off.

     Exists because "the album isn't on the artist page" has at least five
     possible causes and they are indistinguishable from the outside: the
     provider never returned it; the size floor ate it; classifyRelease filed
     it under singles or appearsOn; or it IS in Releases and something later
     hid it. The table names which one, per row, so the next fix is aimed at
     the stage that actually dropped it instead of the one that looks
     likeliest. */
  useEffect(() => {
    if (frame?.kind !== 'artist') return;
    let on = false;
    try { on = !!localStorage.getItem('studio:traceReleases'); } catch { /* ignore */ }
    if (!on) return;
    const albs = artistData[frame.artist.id]?.albums;
    if (!albs) return;

    const rowsOut = albs.map((a) => {
      const lone = isSongSizedRelease(a);
      const { bucket, reason } = classifyRelease(a);
      const shown = !lone && (bucket === 'albums' || bucket === 'eps');
      return {
        name: a.name,
        group: a.albumGroup || '(none)',
        tracks: a.totalTracks || 0,
        date: a.releaseDate || '(none)',
        bucket: lone ? 'DROPPED' : bucket,
        why: lone ? `song-sized: ${a.totalTracks} track(s)` : reason,
        inReleases: shown ? 'yes' : 'NO',
      };
    });

    /* eslint-disable no-console */
    console.groupCollapsed(
      `[releases] ${frame.artist.name} — ${albs.length} fetched, `
      + `${rowsOut.filter((r) => r.inReleases === 'yes').length} shown`,
    );
    console.table(rowsOut);
    const hidden = rowsOut.filter((r) => r.inReleases === 'NO');
    if (hidden.length) {
      console.log('Not in Releases:');
      console.table(hidden);
    }
    console.log('If a record you expect is absent from BOTH tables, the '
      + 'provider never returned it — nothing here can surface it.');
    console.groupEnd();
    /* eslint-enable no-console */
  }, [frame?.kind, frame?.artist?.id, frame?.artist?.name, artistData]);

  /* The expansion pass is gone from the default path.
   *
   * It opened every release the artist has — up to sixty requests — purely to
   * build a complete song list that the frame no longer shows. Top songs come
   * from one request, the releases below are the way to reach anything deeper,
   * and phantom releases are now filtered in itunesClient before they're ever
   * returned, which was the other thing this walk was buying.
   *
   * expandArtist itself is kept: `dead` still catches a release whose tracks
   * exist but belong to other people, and the hero's owned-count wants it.
   * Turn it on with  localStorage.setItem('studio:expandArtist', '1')  if you
   * want the old behaviour back while comparing. */
  useEffect(() => {
    if (frame?.kind !== 'artist') return;
    let on = false;
    try { on = !!localStorage.getItem('studio:expandArtist'); } catch { /* ignore */ }
    if (!on) return;
    const albs = discog[frame.artist.id] || artistData[frame.artist.id]?.albums;
    if (albs) expandArtist(frame.artist, albs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame?.kind, frame?.artist?.id, artistData, discog]);

  /* ------------------------------------------------------------ actions */
  const push = useCallback((f) => { setStack((s) => [...s, f]); setExpandedTrack(null); setExpandedSong(null); }, []);
  const pop = useCallback(() => {
    if (expandedTrack) { setExpandedTrack(null); return; }
    if (expandedSong) { setExpandedSong(null); return; }
    // A record opened from outside search has no results to go back to.
    if (stack.length === 1 && stack[0].root) { onClose?.(); return; }
    if (stack.length) { setStack((s) => s.slice(0, -1)); return; }
    onClose?.();
  }, [expandedTrack, expandedSong, stack, onClose]);

  /** Files found for a catalogue track — empty until the album is probed. */
  const sourcesFor = useCallback((tKey) => {
    if (frame?.kind !== 'album') return [];
    return albumProbes[frame.album.albumId]?.match?.sources?.get(tKey) || [];
  }, [frame, albumProbes]);

  /** The download key a row will report under, so its progress renders. */
  const dlKeyFor = useCallback((track, source) => (
    track?.spotifyId ? `s:${track.spotifyId}` : source ? `t:${source.id}` : ''
  ), []);

  /**
   * Get one track — which is now Save.
   *
   * A catalogue track with a Spotify ID is saved as a streamed library row
   * (nothing downloaded). A peer's file is only fetched when one was picked
   * explicitly, or when Spotify has no copy of the track at all.
   */
  const getTrack = useCallback((track, tKey, explicitSource) => {
    if (explicitSource) return onGetSlskFile?.(explicitSource);
    if (track?.spotifyId) return onGetSpotifyTrack?.(track);
    const src = sourcesFor(tKey)[0];
    if (src) return onGetSlskFile?.(src);
    return null;
  }, [sourcesFor, onGetSlskFile, onGetSpotifyTrack]);

  /* A record's songs, filled in from the record where a row leaves it out
     (an album's tracklist doesn't repeat its own name and cover), as they're
     played. */
  const recordRows = useCallback((a) => (albumData[a.albumId]?.tracks || []).map((t) => ({
    ...t, album: t.album || a.name || '', albumId: t.albumId || a.albumId, albumArtUrl: t.albumArtUrl || a.albumArtUrl || '',
  })), [albumData]);
  const playRecord = useCallback((a, index = 0, shuffle = false) => {
    // A sorted playlist plays in the order it shows.
    const mine = a === frame?.album && plView;
    const shown = mine ? filterPlaylistRows(recordRows(a), plQuery) : recordRows(a);
    const rows = mine && plSort ? sortPlaylistRows(shown, plSort) : shown;
    // Your album plays as your library does (StudioHome's libAlbumRecord).
    if (a.play) { if (rows.length) a.play(rows, index, shuffle); return; }
    /* An album found in search has no page it came from, so it's its own
       source: the bar links back to it here. */
    const source = a.context ? null : { kind: 'album', id: a.albumId, name: a.name, image: a.albumArtUrl || null, sub: a.artists ? `Album · ${a.artists}` : '' };
    if (rows.length) onPlaySpotifyRows?.(rows, index, { shuffle, context: a.context || null, source });
  }, [recordRows, onPlaySpotifyRows, plSort, plQuery, plView, frame]);

  const getAlbumMissing = useCallback((album) => {
    const d = albumData[album.albumId];
    if (!d?.tracks) return;
    for (const [i, t] of d.tracks.entries()) {
      if (t.notOut || t.libTrack || alreadyOwned?.(t.title, t.artists || album.artists, album.name || undefined, t.spotifyId)) continue;
      getTrack(t, trackKey(t, i));
    }
  }, [albumData, alreadyOwned, getTrack]);

  /* A song row's album, opened in the panel. Owned songs PLAY on click, so
     without this there was no way from search to the rest of a record you
     have one song from. Spotify's album ID when the row has one (the panel's
     tracklist, with Get for the rest); otherwise your own album page;
     otherwise a search for the record. */
  const openSongAlbum = useCallback((s) => {
    const sp = s?.spotify;
    if (sp?.albumId) {
      push({
        kind: 'album',
        album: {
          albumId: sp.albumId, name: sp.album || '', artists: sp.artists || '',
          albumArtUrl: sp.albumArtUrl || '', releaseDate: sp.releaseDate || '', totalTracks: null,
        },
      });
      return;
    }
    const own = s?.libTrack && libAlbumOf ? libAlbumOf(s.libTrack) : null;
    if (own) { push({ kind: 'album', album: own, focusId: `lib:${s.libTrack.id}` }); return; }
    if (s?.libTrack && onOpenLibraryAlbum) { onOpenLibraryAlbum(s.libTrack); return; }
    const album = s?.libTrack?.album || sp?.album || '';
    const artist = String(s?.libTrack?.artist || sp?.artists || '').split(/,(?=\s)/)[0].trim();
    if (album) { setStack([]); setRaw(`${artist} ${album}`.trim()); setForceFor(''); }
  }, [push, libAlbumOf, onOpenLibraryAlbum, setRaw]);

  const openSongArtist = useCallback((s) => {
    const name = String(s?.libTrack?.artist || s?.spotify?.artists || s?.slsk?.artist || '').split(/,(?=\s)/)[0].trim();
    if (!name) return;
    const data = { id: s?.spotify?.primaryArtistId || null, name };
    if (renderArtist) push({ kind: 'artist', artist: data });
    else if (onOpenArtist) { onOpenArtist(data); onClose?.(); }
  }, [push, renderArtist, onOpenArtist, onClose]);

  /** A CLICK — do the obvious thing for the row that was clicked. */
  /* A search result's + : saved through Spotify when it's there (streamed,
     nothing downloaded), else a peer's file. */
  const saveSong = useCallback((data) => {
    const probed = songProbes[data.id]?.sources?.[0];
    if (data.spotify) onGetSpotifyTrack?.(data.spotify);
    else if (probed) onGetSlskFile?.(probed);
    else if (data.slsk?.best) onGetSlskFile?.(data.slsk.best);
  }, [songProbes, onGetSpotifyTrack, onGetSlskFile]);

  const activate = useCallback((item, mod = false) => {
    if (!item) return;
    const { kind, data } = item;

    if (kind === 'recent') {
      setRaw(data.q);
      setForceFor('');
      inputRef.current?.focus();
      return;
    }
    if (hasQuery) rememberQuery(raw);

    if (kind === 'artist') {
      /* Artists open their full page — the Spotify-built one — rather than
         a cut-down frame inside the panel. The in-panel frame is only the
         fallback when there's no page to open to. */
      /* The artist view opens right here in the panel when StudioHome
         provides it; otherwise the full page; otherwise the old frame. */
      if (renderArtist) { push({ kind: 'artist', artist: data }); return; }
      if (onOpenArtist) { onOpenArtist(data); onClose?.(); return; }
      push({ kind: 'artist', artist: data });
      return;
    }
    if (kind === 'album' || kind === 'release') {
      if (mod && onOpenAlbum) { onOpenAlbum(data); onClose?.(); return; }
      push({ kind: 'album', album: data });
      return;
    }
    /* Songs play, saved or not, and the panel stays open so you can keep
       looking. Saving is the + (saveSong). */
    if (kind === 'song') {
      if (data.libTrack) { onPlayTrack?.(data.libTrack); return; }
      if (data.spotify && onPlaySpotifyRows) { onPlaySpotifyRows([data.spotify], 0); return; }
      // Only a peer's file to be had: there's nothing to play until it's got.
      saveSong(data);
      return;
    }
    // A folder opens to show every song in it. Save All on the row still grabs it outright.
    if (kind === 'folder') { push({ kind: 'slsk', folder: data }); return; }
    // Listed but not out yet: nothing to play or save.
    if (kind === 'albumtrack' && data?.track?.notOut) return;
    if (kind === 'albumtrack') {
      /* The album from this song on, the way an album page plays. */
      const a = frame?.album || {};
      // The song already playing: pause or resume it rather than starting it over.
      if (onTogglePlay && nowOf(data.track.libTrack || null, { ...data.track, album: data.track.album || a.name })) { onTogglePlay(); return; }
      if (a.play || (data.track.spotifyId && onPlaySpotifyRows)) { playRecord(a, data.index); return; }
      const owned = alreadyOwned?.(data.track.title, data.track.artists || a.artists, a.name || undefined, data.track.spotifyId);
      if (!owned) getTrack(data.track, data.tKey);
      return;
    }
    if (kind === 'toptrack') {
      // The artist's top songs, from this one on.
      const tops = items.filter((x) => x.kind === 'toptrack').map((x) => x.data);
      if (onPlaySpotifyRows) { onPlaySpotifyRows(tops, Math.max(0, tops.indexOf(data))); return; }
      const owned = alreadyOwned?.(data.title, data.artists, data.album || undefined, data.spotifyId);
      if (!owned) onGetSpotifyTrack?.(data);
      return;
    }
    if (kind === 'source') { onGetSlskFile?.(data.source); return; }
    if (kind === 'action') {
      if (data.action === 'wide') { setRaw(parsed.text || parsed.artist || parsed.album); }
      /* Override the certainty gate for THIS query. Scoped to the exact
         string so it lapses on its own as soon as you type something else. */
      if (data.action === 'anyway') { setForceFor(raw); }
      if (data.action === 'slsk') { setSlskMode(true); inputRef.current?.focus(); }
      if (data.action === 'filter') {
        /* The raw string, scopes and all — libRows matches on plain text, so
           the plain text is what it gets. */
        onFilterLibrary?.(parsed.text || parsed.artist || parsed.album || raw.trim());
        onClose?.();
      }
    }
  }, [push, onOpenArtist, onOpenAlbum, onClose, onPlayTrack, onPlaySpotifyRows, onGetSlskFile, onGetSpotifyTrack, saveSong, nowPlaying, onTogglePlay,
    onGetSlskAlbum, alreadyOwned, getTrack, frame, albumData, items, parsed, raw, onFilterLibrary, hasQuery, rememberQuery, setRaw, renderArtist, playRecord]);

  /** Right arrow — go deeper, when there is a deeper. */
  const drill = useCallback((item) => {
    if (!item) return;
    if (item.kind === 'artist') {
      if (renderArtist) { push({ kind: 'artist', artist: item.data }); return; }
      if (onOpenArtist) { onOpenArtist(item.data); onClose?.(); return; }
      push({ kind: 'artist', artist: item.data });
      return;
    }
    if (item.kind === 'album' || item.kind === 'release') { push({ kind: 'album', album: item.data }); return; }
    if (item.kind === 'albumtrack') {
      // A playlist or mix isn't a record on the network to look through.
      if (frame?.album?.collection) return;
      const id = frame?.album?.albumId;
      /* Asking about one track is asking about the record — probe it if it
         hasn't been, then open this track's sources when they arrive. */
      if (id && !albumProbes[id]?.done && !albumProbes[id]?.busy) probeAlbum(frame.album);
      setExpandedTrack(expandedTrack === item.data.tKey ? null : item.data.tKey);
      return;
    }
    if (item.kind === 'song') {
      /* The Fast-mode escape hatch: one keystroke asks the network about one
         song. The row shows a spinner and the peer list opens underneath —
         a wait you asked for, on a thing you pointed at. */
      /* Owned songs have no sources to look for — → opens their album. */
      if (item.data.owned) { openSongAlbum(item.data); return; }
      const id = item.data.id;
      if (expandedSong === id) { setExpandedSong(null); return; }
      setExpandedSong(id);
      probeSong(item.data);
    }
  }, [push, sourcesFor, expandedTrack, expandedSong, probeSong, probeAlbum, albumProbes, frame, onOpenArtist, onClose, renderArtist, openSongAlbum]);

  /* ---------------------------------------------------------- keyboard */
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      // A field with keys of its own (a playlist's name being edited).
      if (e.target?.closest?.('[data-own-keys]')) return;
      if (e.key === 'Escape') { e.preventDefault(); pop(); return; }
      /* The embedded artist view is a scrolling page with its own buttons:
         arrows scroll it and Enter presses what's focused. Only Esc (above)
         and ← walk back out. */
      if (frame?.kind === 'artist' && renderArtist) {
        const tag = e.target?.tagName;
        if (e.key === 'ArrowLeft' && tag !== 'INPUT' && tag !== 'TEXTAREA') { e.preventDefault(); pop(); }
        return;
      }
      if (e.key === 'ArrowDown') { e.preventDefault(); nav.current = true; keyedRef.current = true; setShowCursor(true); setCursor((c) => (showCursor ? Math.min(items.length - 1, c + 1) : c)); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); nav.current = true; keyedRef.current = true; setShowCursor(true); setCursor((c) => (showCursor ? Math.max(0, c - 1) : c)); return; }
      if (e.key === 'ArrowRight') {
        // Only steal the arrow when the caret is at the end of the field,
        // otherwise moving through what you typed becomes impossible.
        const el = inputRef.current;
        if (el && document.activeElement === el && el.selectionStart < el.value.length) return;
        e.preventDefault();
        /* Inside the band, → turns the page. It cycles rather than stopping
           at the end because ← can't be paired with it here: the caret sits
           at the end of what you just typed, so ArrowLeft is spoken for by
           the input until you've walked back through the whole query. The
           chevrons in the section header go both ways for the mouse.

           Nothing is lost by taking the key: drill() on a song opens the
           "better?" peer probe, and that affordance is unowned-only — the
           band is entirely owned rows, so → had no target there. */
        if (!stack.length && current?.group === 'In your library' && band.pages > 1) { pageBand(1); return; }
        drill(current); return;
      }
      if (e.key === 'ArrowLeft') {
        const el = inputRef.current;
        if (el && document.activeElement === el && el.selectionStart > 0) return;
        if (!stack.length && !expandedTrack && !expandedSong) return;
        e.preventDefault(); pop(); return;
      }
      /* Brief, Instant search palette: Enter plays (acts on) the highlighted
         row — no palette anyone has used behaves otherwise — and filtering
         the library moves to Tab. The footer hints say so. */
      /* Enter ACTS — plays what you own, gets what you don't, opens an
         artist or record, runs an action row. It was wired to drill(), the
         → handler: an owned song on Enter started a Soulseek probe instead
         of playing, and "Search anyway" / "Filter your library" did nothing
         at all, because drill() has no branch for action rows. Ctrl/Cmd+Enter
         leaves for the full artist or album page, same as the ↗ button. */
      if (e.key === 'Enter') {
        if (!current || !showCursor) return;
        e.preventDefault();
        activate(current, e.ctrlKey || e.metaKey);
        return;
      }
      if (e.key === 'Tab') {
        // Shift+Tab on an artist row still accepts the name as a scope — the
        // fastest way to say "this name is the artist, search inside it".
        if (e.shiftKey && current?.kind === 'artist') {
          e.preventDefault();
          // Quoted when it has spaces — `artist:Lil Wayne` scoped to "Lil"
          // and searched for "Wayne".
          setRaw(`artist:${quoteScope(current.data.name)}`);
          inputRef.current?.focus();
          return;
        }
        if (!onFilterLibrary || !band.total) return;
        e.preventDefault();
        onFilterLibrary(parsed.text || parsed.artist || parsed.album || raw.trim());
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, items.length, current, drill, activate, setRaw, pop, stack.length, expandedTrack, expandedSong, frame, renderArtist,
    band.pages, band.total, pageBand, onFilterLibrary, parsed, raw, onClose, showCursor]);

  if (!open && !present) return null;

  /* ============================================================ rendering */

  const busyNote = phase.spotify === 'busy' ? 'Searching' : '';

  /* What Enter will do to the highlighted row, for the footer. The old hint
     said "↵ play" over rows Enter would download, open or run. */
  const enterVerb = (() => {
    const c = current;
    if (!c) return null;
    switch (c.kind) {
      case 'recent': return 'search';
      case 'artist': case 'album': case 'release': return 'open';
      case 'song': return c.data.owned ? 'play' : 'save';
      case 'albumtrack': return c.data.track.libTrack || alreadyOwned?.(c.data.track.title, c.data.track.artists || frame?.album?.artists, frame?.album?.name || undefined, c.data.track.spotifyId) ? null : 'save';
      case 'toptrack': return alreadyOwned?.(c.data.title, c.data.artists, c.data.album || undefined, c.data.spotifyId) ? null : 'save';
      case 'folder': return 'save all';
      case 'source': return 'save this file';
      case 'action': return c.data.action === 'filter' ? 'filter' : 'search';
      default: return null;
    }
  })();
  const canOpenPage = current && (current.kind === 'album' || current.kind === 'release') && !!onOpenAlbum;

  const expandProgress = (() => {
    if (frame?.kind !== 'artist') return null;
    const ex = artistTracks[frame.artist.id];
    if (!ex?.started || !ex.total) return null;
    return { done: ex.done, total: ex.total, finished: ex.done >= ex.total };
  })();

  /* The playing song's row: your copy by id, a Spotify row by the same
     test every other list uses (streamed, or your copy of it). null when
     this isn't it, else whether it's playing or paused. */
  const nowOf = (libTrack, row) => {
    if (!nowPlaying) return null;
    const hit = (libTrack && libTrack.id === nowPlaying.id) || (!!row?.spotifyId && !!nowPlaying.isRow?.(row));
    return hit ? { playing: !!nowPlaying.playing } : null;
  };
  const nowOver = (now) => (
    <span className="isx-artplay is-now" aria-hidden><PlayingBars color="#fff" playing={now.playing} /></span>
  );

  /* --- one results row per kind ------------------------------------------ */
  function renderItem(item, i) {
    const on = i === cursor && showCursor;
    // `key` goes on each row directly: React won't take it from a spread.
    const common = {
      type: 'button',
      className: `isx-row isx-in${on ? ' is-on' : ''}`,
      /* Staggered entrance. Results arrive in three independent waves now
         (songs, artists, albums land separately), so without this a section
         materialises mid-read as a hard jump. A short rise with a per-row
         delay reads as the list assembling rather than snapping into place,
         and it gives the eye something to follow to the row it wants.

         The delay is capped and computed from position WITHIN the visible
         list: uncapped, row forty would wait most of a second to appear, and
         a stagger long enough to notice waiting is worse than none. */
      style: { animationDelay: `${Math.min(i, 12) * 22}ms` },
      'data-cursor': on ? '1' : undefined,
      /* mousemove, not mouseenter. A wheel scroll drags rows past a still
         pointer and fires mouseenter on each one, so the highlight strobes
         down the list as you scroll. mousemove only fires when the pointer
         itself actually moves. */
      onMouseMove: () => { nav.current = false; keyedRef.current = false; setCursor(i); setShowCursor(true); },
      onClick: () => activate(item),
    };
    const chev = <Svg d={Ico.chevron} size={15} w={2.2} style={{ flexShrink: 0, color: 'rgba(var(--st-fg-rgb),0.3)' }} />;

    if (item.kind === 'recent') {
      const q = item.data.q;
      const sc = parseQuery(q);
      return (
        <button key={item.key} {...common}>
          <div className="isx-glyph is-small"><Svg d={Ico.clock} size={15} w={1.8} /></div>
          <div className="isx-mid isx-recent">
            {sc.scopes.map((x) => (
              <span key={`${x.key}:${x.value}`} className="isx-token is-static"><span className="k">{x.key}</span>{x.value}</span>
            ))}
            {splitScopes(q, true).text ? <span className="isx-nm">{splitScopes(q, true).text}</span> : null}
          </div>
          <span
            role="button" tabIndex={-1} className="isx-open"
            onClick={(e) => { e.stopPropagation(); saveRecents(recents.filter((x) => x !== q)); }}
            title="Remove from recent searches" aria-label={`Remove ${q} from recent searches`}
          >
            <Svg d={Ico.x} size={12} w={2.2} />
          </span>
        </button>
      );
    }

    if (item.kind === 'artist') {
      const a = item.data;
      return (
        <button key={item.key} {...common}>
          <div className="isx-art is-round" style={{ backgroundImage: artistImage(a) ? `url("${artistImage(a)}")` : 'none' }} />
          <div className="isx-mid">
            <div className="isx-nm">{a.name}</div>
            <div className="isx-meta">
              <span className="isx-mi">Artist</span>
              {a.genres?.length ? <span className="isx-mi">{a.genres.slice(0, 2).join(' · ')}</span> : null}
              {a.inLibraryCount ? <span className="isx-mi">{a.inLibraryCount} in your library</span> : null}
            </div>
          </div>
          <span className="isx-kb">Artist Page</span>
          {chev}
        </button>
      );
    }

    if (item.kind === 'album' || item.kind === 'release') {
      const a = item.data;
      const year = String(a.releaseDate || '').slice(0, 4);
      return (
        <button key={item.key} {...common}>
          <div className="isx-art" style={{ backgroundImage: a.albumArtUrl ? `url("${a.albumArtUrl}")` : 'none' }} />
          <div className="isx-mid">
            <div className="isx-nm">{a.name}</div>
            <div className="isx-meta">
              <span className="isx-mi">{a.artists}</span>
              {year ? <span className="isx-mi">{year}</span> : null}
              {a.totalTracks ? <span className="isx-mi">{a.totalTracks} song{a.totalTracks === 1 ? '' : 's'}</span> : null}
            </div>
          </div>
          <span className="isx-kb">Tracklist</span>
          <span
            role="button" tabIndex={-1} className="isx-open"
            onClick={(e) => { e.stopPropagation(); activate(item, true); }}
            title="Go to the album page" aria-label="Go to the album page"
          >
            <Svg size={12} w={2.2}><path d="M7 17L17 7M9 7h8v8" /></Svg>
          </span>
          {chev}
        </button>
      );
    }

    if (item.kind === 'song') {
      const s = item.data;
      const title = s.libTrack?.title || s.spotify?.title || s.slsk?.title;
      const artist = s.libTrack?.artist || s.spotify?.artists || s.slsk?.artist || '';
      const album = s.libTrack?.album || s.spotify?.album || '';
      const art = (s.libTrack ? coverFor?.(s.libTrack) : null) || s.spotify?.albumArtUrl || s.libTrack?.coverArt;
      const probe = songProbes[s.id];
      const best = probe?.sources?.[0] || s.slsk?.best || null;
      const key = best ? `t:${best.id}` : `s:${s.spotify?.spotifyId}`;
      const isOpen = expandedSong === s.id;
      const dur = s.libTrack?.duration ? fmtSec(s.libTrack.duration) : fmtMs(s.spotify?.durationMs);
      // Plays (your copy, or streamed); only a peer's file has to be got first.
      const canPlay = !!(s.libTrack || (s.spotify && onPlaySpotifyRows));
      const now = nowOf(s.libTrack, s.spotify);
      const over = now ? nowOver(now) : canPlay ? playOver : null;
      return (
        <button key={item.key} {...common} onClick={(e) => { e.stopPropagation(); activate(item); }}
          onContextMenu={onSongMenu && (s.libTrack || s.spotify) ? (e) => onSongMenu(e, s.libTrack ? { track: s.libTrack } : { row: s.spotify }) : undefined}>
          {art
            ? <div className="isx-art" style={{ backgroundImage: `url("${art}")` }}>{over}</div>
            : <div className="isx-glyph"><Svg d={Ico.note} size={17} w={1.8} />{over}</div>}
          <div className="isx-mid">
            <div className="isx-nm">{title}</div>
            <div className="isx-meta">
              {best && !s.owned ? <QualityBadge q={best._q} /> : null}
              {artist ? (
                <span className="isx-mi is-link" role="link" tabIndex={-1}
                  title={`Open ${String(artist).split(/,(?=\s)/)[0]}`}
                  onClick={(e) => { e.stopPropagation(); openSongArtist(s); }}>{artist}</span>
              ) : null}
              {album ? (
                <span className="isx-mi is-link" role="link" tabIndex={-1}
                  title={`Open ${album}`}
                  onClick={(e) => { e.stopPropagation(); openSongAlbum(s); }}>{album}</span>
              ) : null}
              {s.networkOnly ? <span className="isx-mi">not on Spotify</span> : null}
              {probe?.busy ? <span className="isx-probing">looking for a better file…</span> : null}
              {probe?.done && !probe.sources.length ? <span className="isx-mi">nobody is sharing this</span> : null}
              {best && !s.owned && probe?.sources?.length ? <span className="isx-mi">{probe.sources.length} source{probe.sources.length === 1 ? '' : 's'}</span> : null}
              {best && !s.owned ? <SlotTag free={!!best.slots} /> : null}
            </div>
          </div>
          {dur ? <span className="isx-dur">{dur}</span> : null}
          {/* One verb per row, decided by the row's own state. Owned plays
              and carries the library tick every list uses; not-owned gets. */}
          {s.owned ? (
            <>
              {album ? (
                <span className={`isx-better${on ? ' is-shown' : ''}`} title="Open the album (→)"
                  onClick={(e) => { e.stopPropagation(); openSongAlbum(s); }}>
                  Album
                  <Svg d={Ico.chevron} size={11} w={2.4} />
                </span>
              ) : null}
              <OwnedMark />
            </>
          ) : (
            <>
              {!probe && !s.networkOnly ? (
                <span className={`isx-better${on ? ' is-shown' : ''}`}
                  title="Look for a lossless file (→)"
                  onClick={(e) => { e.stopPropagation(); setExpandedSong(s.id); probeSong(s); }}>
                  <Svg d={Ico.spark} size={13} w={2} />
                  better?
                </span>
              ) : null}
              <GetBtn dl={dlState[key]} progress={dlProgress[key]} onGrab={() => saveSong(s)} />
            </>
          )}
          {isOpen ? <Svg d={Ico.chevron} size={13} w={2.2} style={{ flexShrink: 0, color: 'rgba(var(--st-acc-rgb),0.7)', transform: 'rotate(90deg)' }} /> : null}
        </button>
      );
    }

    if (item.kind === 'folder') {
      const f = item.data;
      const key = `ssa:${f.id}`;
      return (
        <button key={item.key} {...common} title="Open this folder to see every song in it">
          <div className="isx-glyph"><Svg d={Ico.folder} size={17} w={1.8} /></div>
          <div className="isx-mid">
            <div className="isx-nm" style={{ fontSize: 12.5 }}>{f.displayName}</div>
            <div className="isx-meta">
              <QualityBadge q={f._q} />
              <span className="isx-mi">{f.trackCount} files</span>
              {f.totalSize ? <span className="isx-mi">{fmtSize(f.totalSize)}</span> : null}
              <SlotTag free={!!f.slots} />
            </div>
          </div>
          <GetBtn dl={dlState[key]} progress={dlProgress[key]} label="Save All"
            onGrab={() => onGetSlskAlbum?.(f)} width={100} />
        </button>
      );
    }

    if (item.kind === 'albumtrack') {
      const { track, tKey } = item.data;
      const srcs = sourcesFor(tKey);
      const best = srcs[0];
      const owned = !!track.libTrack || alreadyOwned?.(track.title, track.artists || frame?.album?.artists, frame?.album?.name || undefined, track.spotifyId);
      const key = dlKeyFor(track, best);
      const isOpen = expandedTrack === tKey;
      return (
        <button key={item.key} {...common} className={`isx-trk isx-in${frame?.album?.collection ? ' has-art' : ''}${plView ? ` is-pl${plDrag.cls(item.data.index)}` : ''}${on ? ' is-on' : ''}${isOpen ? ' is-open' : ''}${track.notOut ? ' is-locked' : ''}${dlState[key] === 'busy' ? ' is-saving' : ''}`}
          {...(plView && track.libTrack ? plDrag.props(item.data.index, track.libTrack.id) : null)}
          onContextMenu={onSongMenu && track.libTrack ? (e) => onSongMenu(e, { track: track.libTrack, playlistId: frame?.album?.playlistId || null })
            : onSongMenu && track.spotifyId ? (e) => onSongMenu(e, { row: { ...track, album: track.album || frame?.album?.name || '', albumId: track.albumId || frame?.album?.albumId, artists: track.artists || frame?.album?.artists || '' } }) : undefined}
          {...(track.notOut ? { onClick: undefined, 'aria-disabled': true, title: 'Not out yet' } : null)}>
          {(() => {
            /* The song playing shows its bars, the highlighted row included;
               hovering it offers pause (or play while paused), which is what
               a click on it does. */
            const now = track.notOut ? null : nowOf(track.libTrack || null, { ...track, album: track.album || frame?.album?.name });
            return (
              <span className={`isx-n${(track.libTrack || (track.spotifyId && onPlaySpotifyRows)) && !track.notOut ? ' can-play' : ''}${now ? ' is-now' : ''}`}>
                {now ? <span className="num"><PlayingBars playing={now.playing} /></span>
                  : <span className="num">{frame?.album?.collection ? item.data.index + 1 : (track.trackNumber || item.data.index + 1)}</span>}
                <span className="pl">{now?.playing ? <PauseIcon size={11} /> : <PlayIcon size={11} />}</span>
              </span>
            );
          })()}
          {/* A playlist's songs come from many records: each shows its own
              cover. An album's all share the one in the header. */}
          {frame?.album?.collection ? (
            <span className="isx-tart" style={{ backgroundImage: track.albumArtUrl ? `url("${coverAt(track.albumArtUrl, 120)}")` : 'none' }} />
          ) : null}
          {/* Title over credits: the lead artist, then anyone featured. Each
              name opens that artist in the panel. */}
          <span className="isx-tcell">
            {/* Dimmed when you have it, except in your own album: there every
                song is yours, and the ones you don't have are the ones to see. */}
            <span className={`isx-tt${owned && !frame?.album?.lib ? ' is-have' : ''}${frame?.album?.lib && !owned ? ' is-have' : ''}`}>{track.title}</span>
            {(() => {
              const names = String(track.artists || frame?.album?.artists || '')
                .split(/,(?=\s)/).map((x) => x.trim()).filter(Boolean);
              if (!names.length) return null;
              // Your album: only a song by someone other than the album's artist says who.
              if (frame?.album?.lib && String(track.artists || '').toLowerCase() === String(frame.album.artists || '').toLowerCase()) return null;
              const [lead, ...feat] = names;
              const link = (n) => (
                <span key={n} className="isx-tartist" role="link" tabIndex={-1} title={`Open ${n}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (renderArtist) push({ kind: 'artist', artist: { id: null, name: n } });
                    else if (onOpenArtist) { onOpenArtist({ name: n }); onClose?.(); }
                  }}>{n}</span>
              );
              return (
                <span className="isx-tcred">
                  {link(lead)}
                  {feat.length ? (
                    <>
                      <span className="isx-tfeat">feat.</span>
                      {feat.map((n, k) => (
                        <React.Fragment key={n}>{k ? ', ' : null}{link(n)}</React.Fragment>
                      ))}
                    </>
                  ) : null}
                </span>
              );
            })()}
          </span>
          {/* A playlist's songs come from many albums: each says which, and
              opens it. */}
          {plView ? (
            <span className="isx-talb">
              {track.album && (track.libTrack ? libAlbumOf : track.albumId) ? (
                <span className="isx-tartist" role="link" tabIndex={-1} title={`Open ${track.album}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    const own = track.libTrack ? libAlbumOf(track.libTrack) : null;
                    if (own) push({ kind: 'album', album: own, focusId: `lib:${track.libTrack.id}` });
                    else if (track.albumId) push({ kind: 'album', album: { albumId: track.albumId, name: track.album, artists: track.artists || '', albumArtUrl: track.albumArtUrl || '' } });
                  }}>{track.album}</span>
              ) : track.album || null}
            </span>
          ) : null}
          <span className="isx-tq">
            {/* Unprobed shows nothing rather than "not on the network" — we
                haven't looked, and claiming otherwise is a lie the old copy
                told on every row of every album. */}
            {best ? <QualityBadge q={best._q} /> : null}
            {!best && albumProbes[frame?.album?.albumId]?.done && !owned
              ? <span className="isx-none">no file found</span> : null}
            {srcs.length > 1 ? <span className="isx-srcct">{srcs.length}</span> : null}
          </span>
          <span className="isx-dur">{fmtMs(track.durationMs)}</span>
          <span className="isx-ta">
            {plView && plEdit && frame.album.editor?.remove && track.libTrack ? (
              <span role="button" tabIndex={-1} className="isx-rm" title="Remove from Playlist" aria-label="Remove from Playlist"
                onClick={(e) => { e.stopPropagation(); frame.album.editor.remove(track.libTrack.id); }}>
                <Svg size={14} w={2}><circle cx="12" cy="12" r="8.5" /><path d="M8.5 12h7" /></Svg>
              </span>
            ) : track.notOut
              ? (
                <span className="isx-owned is-mark" style={{ color: 'rgba(var(--st-fg-rgb), 0.4)' }} aria-label="Not out yet">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
                </span>
              )
              : owned
              ? (frame?.album?.lib ? null : <OwnedMark />)
              : (best || track.spotifyId)
                ? (
                  <GetBtn dl={dlState[key]} progress={dlProgress[key]}
                    onGrab={() => getTrack(track, tKey)} />
                )
                : null}
          </span>
        </button>
      );
    }

    if (item.kind === 'source') {
      const s = item.data.source;
      const key = `t:${s.id}`;
      return (
        <div key={item.key} className="isx-srcwrap">
          <button type="button"
            className={`isx-src${on ? ' is-on' : ''}`}
            data-cursor={on ? '1' : undefined}
            onMouseMove={() => { nav.current = false; keyedRef.current = false; setCursor(i); setShowCursor(true); }}
            onClick={() => onGetSlskFile?.(s)}>
            <span className="isx-pick" />
            <span className="isx-mid">
              <span className="isx-srchead">
                <QualityBadge q={s._q} />
                <b>{s.user}</b>
                <SlotTag free={!!s.slots} />
                <span className="isx-mi">{fmtSize(s.size)}</span>
                {fmtSpeed(s.speed) ? <span className="isx-mi">{fmtSpeed(s.speed)}</span> : null}
                {item.data.index === 0 ? <span className="isx-default">Default</span> : null}
              </span>
              <span className="isx-path">{s.filePath}</span>
            </span>
            <GetBtn dl={dlState[key]} progress={dlProgress[key]} onGrab={() => onGetSlskFile?.(s)} />
          </button>
        </div>
      );
    }

    if (item.kind === 'toptrack') {
      const t = item.data;
      const owned = alreadyOwned?.(t.title, t.artists, t.album || undefined, t.spotifyId);
      const key = `s:${t.spotifyId}`;
      return (
        <button key={item.key} {...common} onContextMenu={onSongMenu && t.spotifyId ? (e) => onSongMenu(e, { row: t }) : undefined}>
          <div className="isx-art" style={{ backgroundImage: t.albumArtUrl ? `url("${t.albumArtUrl}")` : 'none' }}>
            {(() => { const now = nowOf(null, t); return now ? nowOver(now) : onPlaySpotifyRows ? playOver : null; })()}
          </div>
          <div className="isx-mid">
            <div className="isx-nm">{t.title}</div>
            <div className="isx-meta"><span className="isx-mi">{t.album}</span></div>
          </div>
          <span className="isx-dur">{fmtMs(t.durationMs)}</span>
          {owned
            ? <OwnedMark />
            : <GetBtn dl={dlState[key]} progress={dlProgress[key]} onGrab={() => onGetSpotifyTrack?.(t)} />}
        </button>
      );
    }

    if (item.kind === 'action') {
      const act = item.data.action;
      if (act === 'filter') {
        return (
          <button key={item.key} {...common}>
            <div className="isx-glyph"><Svg d={Ico.note} size={16} w={1.8} /></div>
            <div className="isx-mid">
              <div className="isx-nm">Filter your library to “{(parsed.text || raw).trim()}”</div>
              <div className="isx-meta">
                <span className="isx-mi">
                  {item.data.n} {item.data.n === 1 ? 'match' : 'matches'} · stays filtered so you can work the rows
                </span>
              </div>
            </div>
            <span className="isx-kb">Filter List</span>
          </button>
        );
      }
      if (act === 'slsk') {
        return (
          <button key={item.key} {...common}>
            <div className="isx-glyph"><Svg d={Ico.folder} size={16} w={1.8} /></div>
            <div className="isx-mid">
              <div className="isx-nm">Search Soulseek for “{raw.trim()}”</div>
              <div className="isx-meta">
                <span className="isx-mi">every folder and file people share, often in lossless</span>
              </div>
            </div>
            <span className="isx-kb">Soulseek</span>
          </button>
        );
      }
      if (act === 'anyway') {
        return (
          <button key={item.key} {...common}>
            <div className="isx-glyph"><Svg d={Ico.search} size={16} w={2} /></div>
            <div className="isx-mid">
              <div className="isx-nm">Search anyway for “{raw.trim()}”</div>
              <div className="isx-meta">
                <span className="isx-mi">other pressings, live takes, a lossless rip</span>
              </div>
            </div>
            <span className="isx-kb">↵</span>
          </button>
        );
      }
      /* Only 'wide' reaches here now. The other half of this branch offered
         "open full results", which pointed at the Find page — gone, along
         with the ⌘↵ badge that advertised it. */
      return (
        <button key={item.key} {...common}>
          <div className="isx-glyph"><Svg d={Ico.search} size={16} w={2} /></div>
          <div className="isx-mid">
            <div className="isx-nm">Drop the filters and search everything</div>
            <div className="isx-meta">
              <span className="isx-mi">Removes every scope you set</span>
            </div>
          </div>
        </button>
      );
    }

    return null;
  }

  /* A playlist's column head that sorts by it, with an arrow while it does. */
  function sortHead(by, label, name = null) {
    const on = by !== 'order' && plSort?.by === by;
    const title = by === 'order' ? 'Playlist order' : `Sort by ${name || label}`;
    return (
      <span role="button" tabIndex={-1} className={`isx-sort${on ? ' is-on' : ''}`} title={title} aria-label={title}
        onClick={(e) => { e.stopPropagation(); sortBy(by); }}>
        {label}
        {on && by !== 'order' ? (
          <Svg size={10} w={2.6}><path d={plSort.dir > 0 ? 'M12 19V5M6 11l6-6 6 6' : 'M12 5v14M6 13l6 6 6-6'} /></Svg>
        ) : null}
      </span>
    );
  }

  /* --- section-aware list ------------------------------------------------ */
  function renderList() {
    const out = [];
    let last = null;
    items.forEach((item, i) => {
      if (item.group !== last && plView) {
        // A playlist's songs get column heads: they have more to tell apart.
        last = item.group;
        out.push(
          /* A button like the rows, so it lays out exactly as they do. */
          <button type="button" tabIndex={-1} className="isx-trk is-pl isx-plhead isx-in" key="plhead">
            <span className="isx-n">{sortHead('order', '#')}</span><span />
            <span className="isx-sortcell">{sortHead('title', 'Title')}<span className="isx-sortsl">/</span>{sortHead('artist', 'Artist')}</span>
            <span>{sortHead('album', 'Album')}</span>
            <span className="isx-dur">{sortHead('time', <Svg size={12} w={2}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Svg>, 'Length')}</span><span />
          </button>,
        );
      }
      if (item.group !== last) {
        last = item.group;
        const count = items.filter((x) => x.group === item.group).length;
        /* The Songs header carries the ownership split, which is the one fact
           the merged list can no longer say by having two sections. */
        const ownedIn = item.group === 'Songs'
          ? items.filter((x) => x.group === 'Songs' && x.kind === 'song' && x.data.owned).length : 0;
        /* The band's own count would read as "3" — the page size, not the
           answer — so it's suppressed in favour of the range below. */
        const isBand = item.group === 'In your library';
        out.push(
          <div className="isx-sec isx-in" key={`sec:${item.group}`}>
            {item.group}
            {item.group === 'Recent' ? (
              <button type="button" className="isx-secbtn" onClick={() => saveRecents([])}>Clear</button>
            ) : null}
            {count > 2 && !isBand && item.group !== 'Recent' ? <span className="ct">{count}</span> : null}
            {isBand && certain
              ? <span className="isx-secnote">you already have this, so it didn’t search</span> : null}
            {/* A result count, not a pager: the prev/next chevrons and the
                "1–3 of 6" counter are gone (brief). */}
            {isBand && band.total > BAND ? (
              <span className="isx-secnote">{band.total} in your library</span>
            ) : null}
            {item.group === 'Songs' && ownedIn
              ? <span className="isx-secnote">{ownedIn} in your library</span> : null}
            {/* A catalogue walk arrives release by release. Saying how far in
                it is turns a list that keeps growing from something that
                looks unstable into something that looks like progress. */}
            {item.group === 'Top songs' && frame?.kind === 'artist' && expandProgress && !expandProgress.finished
              ? (
                <span className="isx-secnote">
                  <span className="isx-spin" style={{ marginRight: 6, verticalAlign: -1 }} />
                  {expandProgress.done} of {expandProgress.total} releases
                </span>
              ) : null}
            {/* Say why the list is what it is. A locked search silently
                swapping "albums matching your text" for "this artist's
                records" would be the right answer arrived at invisibly. */}
            {item.group === 'Albums & EPs' && artistLock
              ? <span className="isx-secnote">{artistLock.name}’s releases{lockedDiscog ? '' : ' · loading'}</span> : null}
          </div>,
        );
      }
      out.push(renderItem(item, i));
    });

    /* Placeholders for a section still in flight.
       Only while the provider is genuinely working and only when the section
       has nothing yet — a skeleton under real rows would suggest more is
       coming when the list may already be complete. */
    if (hasQuery && phase.spotify === 'busy' && !frame) {
      const pending = [];
      if (!artists.length) pending.push(['Artists', 1]);
      if (!albums.length) pending.push(['Albums & EPs', 3]);
      if (!songs.list.length) pending.push(['Songs', 4]);
      for (const [label, n] of pending) {
        out.push(
          <div className="isx-sec isx-in" key={`skelsec:${label}`}><span>{label}</span></div>,
        );
        for (let k = 0; k < n; k += 1) {
          out.push(
            <div className="isx-skel" key={`skel:${label}:${k}`} aria-hidden="true">
              <div className="sk-art" />
              <div className="sk-lines"><div className="sk-a" /><div className="sk-b" /></div>
            </div>,
          );
        }
      }
    }
    return out;
  }

  /* --- the header of a drilled frame ------------------------------------- */
  function renderHero() {
    if (frame?.kind === 'artist' && renderArtist) return null; // the view has its own hero
    if (frame?.kind === 'slsk') return null; // so does a Soulseek folder
    if (frame?.kind === 'album') {
      const a = frame.album;
      const d = albumData[a.albumId] || {};
      const probe = albumProbes[a.albumId] || {};
      const cov = probe.match?.coverage;
      /* The provider answered and there is nothing in this release. Falling
         back to the record's own trackCount here is what produced "Get the 27
         you're missing" above an empty tracklist: the count came off the
         collection row, the tracks never existed. A count we can't show rows
         for is not a count worth printing. */
      const noTracks = Array.isArray(d.tracks) && d.tracks.length === 0 && !d.busy;
      const total = noTracks ? 0 : (d.tracks?.length || a.totalTracks || 0);
      // Songs not out yet can't be got, so they don't count as missing.
      const notOutCount = (d.tracks || []).filter((t) => t.notOut).length;
      const ownedCount = (d.tracks || []).filter((t) => !t.notOut && (t.libTrack || alreadyOwned?.(t.title, t.artists || a.artists, a.name || undefined, t.spotifyId))).length;
      const missing = total - notOutCount - ownedCount;
      const year = String(a.releaseDate || '').slice(0, 4);
      // What the artist page calls it: a one-song single, a longer EP.
      const kind = a.label || (/single/i.test(a.albumType || '') ? ((total || a.totalTracks || 1) > 1 ? 'EP' : 'Single')
        : /compilation/i.test(a.albumType || '') ? 'Compilation' : 'Album');
      const unmatched = probe.match?.unmatched?.length || 0;
      const playable = a.play ? (d.tracks || []).some((t) => !t.notOut)
        : onPlaySpotifyRows && (d.tracks || []).some((t) => t.spotifyId && !t.notOut);
      /* Playing from this record: Play turns into Pause (and pauses rather
         than starting over), like a playlist page's. */
      const nowHere = (d.tracks || []).map((t) => nowOf(t.libTrack || null, t)).find(Boolean) || null;
      const showPause = !!nowHere?.playing;
      const playBtns = playable ? (
        <>
          <button type="button" className="isx-ghost is-big isx-playbtn" onClick={() => (nowHere && onTogglePlay ? onTogglePlay() : playRecord(a))}>
            {showPause ? <PauseIcon size={13} /> : <PlayIcon size={13} />}<span className="isx-btnlabel">{showPause ? 'Pause' : 'Play'}</span>
          </button>
          <button type="button" className="isx-ghost is-big isx-playbtn" title="Shuffle" onClick={() => playRecord(a, 0, true)}>
            <Svg d={Ico.shuffle} size={13} w={2} /><span className="isx-btnlabel">Shuffle</span>
          </button>
        </>
      ) : null;
      if (plView) {
        /* A playlist: its cover, who made it and how long it runs. Edit
           Playlist edits it right here. */
        const tracks = d.tracks || [];
        const ms = tracks.reduce((sum, t) => sum + (Number(t.durationMs) || 0), 0);
        const by = String(a.artists || '').trim();
        const ed = a.editor || null;
        const canEdit = !!(ed && (ed.rename || ed.setCover || ed.remove || ed.del));
        const editing = plEdit && canEdit;
        const commitName = () => {
          const n = plName.trim();
          if (n && n !== a.name) ed?.rename?.(n);
        };
        const pickCover = (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          const rd = new FileReader();
          rd.onload = () => ed.setCover(String(rd.result));
          rd.readAsDataURL(f);
        };
        const trash = <Svg size={13} w={2}><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" /></Svg>;
        /* A playlist's own window: its cover and name are in the top bar, so
           in place of a header there's one row of tools: play, shuffle and
           edit, then a search box and the sort. Editing turns the row into
           the cover, the name and the rest of the edits. */
        if (windowed) {
          return editing ? (
            <div className="isx-pltool is-edit">
              {ed.setCover ? (
                <label className="isx-tbcover" title={a.albumArtUrl ? 'Replace Cover' : 'Add Cover'}
                  style={{ backgroundImage: plTiles[0] ? `url("${coverAt(plTiles[0], 120)}")` : 'none' }}>
                  <span className="isx-tbcover-ic"><Svg size={15} w={1.9}><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="M21 16l-5-5-8 8" /></Svg></span>
                  <input type="file" accept="image/*" hidden onChange={pickCover} />
                </label>
              ) : null}
              {ed.rename ? (
                <input className="isx-tbname" data-own-keys="" value={plName} aria-label="Playlist name" autoFocus
                  onChange={(e) => setPlName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') { plNameSkip.current = true; setPlName(a.name); e.currentTarget.blur(); }
                  }}
                  onBlur={() => { if (plNameSkip.current) { plNameSkip.current = false; return; } commitName(); }} />
              ) : <span className="isx-tbsp" />}
              {ed.setCover && a.albumArtUrl ? (
                <button type="button" className="isx-ghost is-big isx-playbtn" title="Remove Cover" onClick={() => ed.setCover(null)}>
                  <Svg size={13} w={2}><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M5 19L19 5" /></Svg><span className="isx-btnlabel">Remove Cover</span>
                </button>
              ) : null}
              {ed.del ? (
                <button type="button" className="isx-ghost is-big isx-playbtn isx-danger" title="Delete Playlist" onClick={ed.del}>
                  {trash}<span className="isx-btnlabel">Delete Playlist</span>
                </button>
              ) : null}
              <button type="button" className="isx-ghost is-big isx-playbtn" title="Done" onClick={() => setPlEdit(false)}>
                <Svg d={Ico.check} size={13} w={2.2} /><span className="isx-btnlabel">Done</span>
              </button>
            </div>
          ) : (
            <div className="isx-pltool">
              {playBtns}
              {canEdit ? (
                <button type="button" className="isx-ghost is-big isx-playbtn" title="Edit Playlist" onClick={() => { setPlName(a.name); setPlEdit(true); }}>
                  <Svg d={Ico.edit} size={12} w={2} /><span className="isx-btnlabel">Edit</span>
                </button>
              ) : null}
              <span className="isx-tbsp" />
              <div className="isx-tbsearch">
                <Svg d={Ico.search} size={13} w={2.2} />
                <input data-own-keys="" value={plQuery} placeholder={`Search in ${a.name}`} aria-label={`Search in ${a.name}`}
                  onChange={(e) => setPlQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); if (plQuery) setPlQuery(''); else e.currentTarget.blur(); } }} />
                {plQuery ? (
                  <button type="button" className="isx-tbclear" title="Clear" aria-label="Clear search" onClick={() => setPlQuery('')}>
                    <Svg size={11} w={2.4}><path d="M6 6l12 12M18 6L6 18" /></Svg>
                  </button>
                ) : null}
              </div>
              <SortMenu sort={plSort} onPick={setSortTo} />
            </div>
          );
        }
        return (
          <div className="isx-peek is-album is-playlist">
            <div className="isx-peekhero">
              <div className={`isx-plcover${plTiles.length === 4 ? ' is-mosaic' : ''}`}>
                {plTiles.length === 4
                  ? plTiles.map((u) => <span key={u} style={{ backgroundImage: `url("${coverAt(u, 160)}")` }} />)
                  : <span style={{ backgroundImage: plTiles[0] ? `url("${coverAt(plTiles[0], 300)}")` : 'none' }} />}
                {editing && ed.setCover ? (
                  <label className="isx-plcover-edit">
                    <Svg size={20} w={1.8}><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="M21 16l-5-5-8 8" /></Svg>
                    <span>{a.albumArtUrl ? 'Replace Cover' : 'Add Cover'}</span>
                    <input type="file" accept="image/*" hidden onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      const rd = new FileReader();
                      rd.onload = () => ed.setCover(String(rd.result));
                      rd.readAsDataURL(f);
                    }} />
                  </label>
                ) : null}
              </div>
              <div className="isx-mid">
                <div className="isx-eyebrow">{kind}{by ? ` · By ${by}` : ''}</div>
                {editing && ed.rename ? (
                  <input className="isx-peektitle isx-titlein" data-own-keys="" value={plName} aria-label="Playlist name" autoFocus
                    onChange={(e) => setPlName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') { plNameSkip.current = true; setPlName(a.name); e.currentTarget.blur(); }
                    }}
                    onBlur={() => { if (plNameSkip.current) { plNameSkip.current = false; return; } commitName(); }} />
                ) : <h3 className="isx-peektitle">{a.name}</h3>}
                <div className="isx-peeksub">
                  {total ? `${total} ${total === 1 ? 'song' : 'songs'}` : ''}{total && ms ? ` · ${runTime(ms)}` : ''}
                </div>
                {editing ? (
                  <div className="isx-peekacts is-edit">
                    <button type="button" className="isx-ghost is-big isx-playbtn" onClick={() => setPlEdit(false)}><Svg d={Ico.check} size={13} w={2.2} /> Done</button>
                    {ed.setCover && a.albumArtUrl ? <button type="button" className="isx-ghost is-big isx-playbtn" onClick={() => ed.setCover(null)}>Remove Cover</button> : null}
                    {ed.del ? (
                      <button type="button" className="isx-ghost is-big isx-playbtn isx-danger" onClick={ed.del}>
                        <Svg size={13} w={2}><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" /></Svg> Delete Playlist
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <div className="isx-peekacts">
                    {playBtns}
                    {canEdit ? (
                      <button type="button" className="isx-ghost is-big isx-playbtn" title="Edit Playlist" onClick={() => { setPlName(a.name); setPlEdit(true); }}>
                        <Svg d={Ico.edit} size={12} w={2} /><span className="isx-btnlabel">Edit Playlist</span>
                      </button>
                    ) : a.edit ? <button type="button" className="isx-ghost is-big isx-playbtn" onClick={a.edit}><Svg d={Ico.edit} size={12} w={2} /> Edit Playlist</button> : null}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      }
      return (
        <div className="isx-peek is-album">
          <div className="isx-peekhero">
            <div className="isx-peekart" style={{ backgroundImage: a.albumArtUrl ? `url("${a.albumArtUrl}")` : 'none' }} />
            <div className="isx-mid">
              <div className="isx-eyebrow">{kind}{year ? ` · ${year}` : ''}</div>
              <h3 className="isx-peektitle">{a.name}</h3>
              <div className="isx-peeksub">
                {a.artists}{total ? ` · ${total} ${total === 1 ? 'song' : 'songs'}` : ''}{ownedCount && !(a.lib && ownedCount === total) ? ` · ${ownedCount} of ${total} in your library` : ''}
              </div>
              <div className="isx-peekacts">
                {noTracks && a.collection ? null : noTracks ? (
                  <span className="isx-owned" style={{ fontSize: 12, opacity: 0.72 }}>
                    This release has no playable songs. It’s a video or
                    compilation entry the catalog lists without audio.
                  </span>
                ) : missing > 0 && a.context?.kind !== 'playlist' ? (
                  <GetBtn inRow={false} big solid width={190} label={`Save the ${missing} You’re Missing`} onGrab={() => getAlbumMissing(a)} />
                ) : null}
                {playBtns}
                {a.edit ? <button type="button" className="isx-ghost is-big isx-playbtn" onClick={a.edit}><Svg d={Ico.edit} size={12} w={2} /> Edit Info</button> : null}
                {onOpenAlbum && !a.collection ? <button type="button" className="isx-ghost is-big" onClick={() => { onOpenAlbum(a); onClose?.(); }}>Open Album Page</button> : null}
              </div>
            </div>
          </div>
          {/* Only once Soulseek is being asked (Best, or → on a track): while
              it looks, then what it found. Unasked, nothing sits here. */}
          {probe.busy ? (
            <div className="isx-cov is-busy">
              <span className="isx-spin" />
              Asking the network about this record. This usually takes a few seconds.
            </div>
          ) : cov ? (
            <div className="isx-cov">
              <Svg d={Ico.check} size={14} w={2.2} style={{ color: cov.have === cov.total ? 'rgb(140,220,160)' : 'rgba(240,190,120,0.9)', flexShrink: 0 }} />
              <span>{describeCoverage(cov, probe.folders?.length || 0)}</span>
              {unmatched ? (
                <span className="isx-unmatched">
                  {unmatched} file{unmatched === 1 ? '' : 's'} didn’t match any song
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      );
    }

    if (frame?.kind === 'artist') {
      const a = frame.artist;
      const d = artistData[a.id] || {};
      const ex = artistTracks[a.id] || {};
      /* The number of ROWS below, not the number of records the provider
         mentioned. The raw discography count includes every single, every
         one-track release and everything filed under Appears on — so the hero
         read "97 releases" over a list of 22 and looked like 75 were missing,
         when in fact the list was showing exactly what it means to show. Two
         numbers that disagree are a bug report waiting to happen even when
         both are correct. */
      const total = artistReleaseCount;
      /* The frame's whole question, answered in the header. "12 of 187 in
         your library" is the same fact the removed section spelled out over
         twelve rows you couldn't press. */
      const known = (ex.tracks || []).length;
      const owned = (ex.tracks || []).filter((t) => alreadyOwned?.(t.title, t.artists, t.album || undefined, t.spotifyId)).length;
      const missing = known - owned;
      /* Only claimed when the expansion pass actually ran. It's opt-in now, so
         the default frame says how many releases there are and stops — a count
         of songs "not yours yet" that was really a count of songs fetched so
         far was worse than no count, because it kept changing while you read
         it and settled on a number that meant nothing. */
      const songLine = known ? ` · ${missing} of ${known} song${known === 1 ? '' : 's'} not yours yet` : '';
      return (
        <div className="isx-peek">
          <div className="isx-peekhero">
            <div className="isx-peekart is-round" style={{ backgroundImage: artistImage(a) ? `url("${artistImage(a)}")` : 'none' }} />
            <div className="isx-mid">
              <div className="isx-eyebrow">Artist</div>
              <h3 className="isx-peektitle">{a.name}</h3>
              <div className="isx-peeksub">
                {total ? `${total} release${total === 1 ? '' : 's'}` : d.busy ? 'Loading discography…' : 'No releases found'}
                {songLine}
                {a.genres?.length ? ` · ${a.genres.slice(0, 2).join(', ')}` : ''}
              </div>
            </div>
          </div>
        </div>
      );
    }
    return null;
  }

  /* Embedded artist view. Everything it does stays in the panel — another
     artist or a release pushes a frame (so the crumb and Esc walk back), a
     search replaces the stack — except the explicit "Open full page". */
  const embedArtist = frame?.kind === 'artist' && !!renderArtist;
  // Soulseek's views: its search mode, or a folder opened from anywhere.
  const slskSurface = frame?.kind === 'slsk' || (slskMode && !stack.length);
  const artistNav = {
    openArtist: (a) => push({ kind: 'artist', artist: { id: a.id || null, name: a.name, image: a.image || null } }),
    openAlbum: (r) => push({
      kind: 'album',
      album: {
        albumId: r.albumId, name: r.name, artists: r.artists || frame?.artist?.name || '',
        albumArtUrl: r.albumArtUrl || '', releaseDate: r.releaseDate || '', totalTracks: r.totalTracks || null,
        albumType: r.type || r.group || '',
      },
    }),
    // Your album, from the artist's page.
    openRecord: (album) => push({ kind: 'album', album }),
    search: (q) => { setStack([]); setRaw(q); setForceFor(''); setTimeout(() => inputRef.current?.focus(), 0); },
    openPage: onOpenArtist ? () => { onOpenArtist(frame.artist); onClose?.(); } : null,
    close: onClose,
    // Where you left this artist's page, kept on its frame for the way back.
    viewState: embedArtist ? artistViews.current.get(frame) || null : null,
    onViewState: embedArtist ? ((f) => (v) => { artistViews.current.set(f, v); })(frame) : null,
  };
  /* Back to an artist page you left: the panel takes the page's size at
     once rather than growing into it, so the page draws at its own width
     straight away, exactly where you left it, and fades in. */
  const artistBack = embedArtist && cameBack;

  const winTracks = plView ? albumData[frame.album.albumId]?.tracks || [] : [];
  const winLength = winTracks.reduce((sum, t) => sum + (Number(t.durationMs) || 0), 0);
  /* A playlist's own window: the look on the left, its name in the middle,
     the window's buttons on the right, on one line at any width. */
  const winCrumb = stack.length && windowed ? (
    <div className="isx-crumb is-win">
      <div className="isx-winside">
        {stack.length > 1 ? (
          <button type="button" className="isx-back" onClick={pop} title="Back (Esc)" aria-label="Back">
            <Svg d={Ico.back} size={13} w={2.4} />
          </button>
        ) : null}
        {plView ? (
          <div className="isx-lookseg" role="radiogroup" aria-label="Playlist look">
            {[['dark', 'Dark'], ['immerse', 'Immerse']].map(([v, label]) => (
              <button key={v} type="button" role="radio" aria-checked={plLook === v} className={plLook === v ? 'on' : ''}
                onClick={() => pickPlLook(v)}>{label}</button>
            ))}
          </div>
        ) : null}
      </div>
      {/* The name with a small cover beside it, as a Discord server's title has. */}
      <div className="isx-wintitle">
        {frame?.kind === 'album' ? (
          <span className="isx-wintitle-art" aria-hidden style={{
            backgroundImage: (plView ? plTiles[0] : frame.album.albumArtUrl) ? `url("${coverAt(plView ? plTiles[0] : frame.album.albumArtUrl, 80)}")` : 'none',
          }} />
        ) : null}
        <span className="isx-wintitle-t">{frame?.kind === 'album' ? frame.album.name : frame?.artist?.name}</span>
        {plView && winTracks.length ? (
          <span className="isx-wintitle-m">
            {winTracks.length} {winTracks.length === 1 ? 'song' : 'songs'}
            {winLength ? ` · ${runTime(winLength)}` : ''}
          </span>
        ) : null}
      </div>
      <div className="isx-winside is-end">{windowBar}</div>
    </div>
  ) : null;
  const crumb = winCrumb || (stack.length ? (
    <div className="isx-crumb">
      {/* A window's own playlist has nothing to go back to. */}
      {windowed && stack.length === 1 && stack[0].root ? null : (
        <button type="button" className="isx-back" onClick={pop} title="Back (Esc)" aria-label="Back">
          <Svg d={Ico.back} size={13} w={2.4} />
        </button>
      )}
      <div className="isx-path-bc">
        {stack.map((f, i) => {
          const label = f.kind === 'album' ? f.album.name : f.kind === 'slsk' ? f.folder.displayName : f.artist.name;
          return (
            <React.Fragment key={i}>
              {i > 0 ? <span className="sl">/</span> : null}
              {i === stack.length - 1
                ? <b>{label}</b>
                /* Clickable. A trail you can only walk back one Esc at a
                   time isn't a trail, and Esc is the only way a mouse had. */
                : (
                  <button type="button" className="isx-crumb-b"
                    onClick={() => setStack((st) => st.slice(0, i + 1))}
                    title={`Back to ${label}`}>{label}</button>
                )}
            </React.Fragment>
          );
        })}
      </div>
      <div style={{ flex: 1 }} />
      {plView ? (
        <div className="isx-segrow">
          <div className="isx-lookseg" role="radiogroup" aria-label="Playlist look">
            {[['dark', 'Dark'], ['immerse', 'Immerse']].map(([v, label]) => (
              <button key={v} type="button" role="radio" aria-checked={plLook === v} className={plLook === v ? 'on' : ''}
                onClick={() => pickPlLook(v)}>{label}</button>
            ))}
          </div>
          {onPopOut && !windowed ? (
            <button type="button" className="isx-winbtn" style={{ marginLeft: 6 }} onClick={() => onPopOut(frame.album)}
              title="Pop Out" aria-label="Pop out into its own window">
              <Svg size={15} w={1.9}><rect x="3" y="7" width="14" height="14" rx="3" /><path d="M14 3h7v7M21 3l-9 9" /></Svg>
            </button>
          ) : null}
        </div>
      ) : frame?.kind === 'album' ? (
        <LookMenu value={lookPick} onPick={pickLook} />
      ) : null}
    </div>
  ) : null);

  /* Hints describe MOVEMENT and the one submit key. No "↵ play" or
     "↵ get" — Enter doesn't do those any more, and a hint for a binding
     that doesn't exist is worse than no hint. Acting on a row is a click,
     which needs no legend. */
  const filterHint = onFilterLibrary && band.total ? [['Tab', 'filter the list']] : [];

  const enterHint = enterVerb ? [['↵', enterVerb]] : [];
  const pageHint = canOpenPage ? [['Ctrl ↵', 'open page']] : [];
  const albumHint = current?.kind === 'song' && current.data?.owned ? [['→', 'album']] : [];
  /* Every song on this album is already yours: nothing to download, so the
     footer leaves out Sources and the download Quality. */
  const albumFullyOwned = frame?.kind === 'album' && !frame.album.collection && (() => {
    const ts = albumData[frame.album.albumId]?.tracks || [];
    return ts.length > 0 && ts.every((t) => t.libTrack
      || alreadyOwned?.(t.title, t.artists || frame.album.artists, frame.album.name || undefined, t.spotifyId));
  })();
  const footHints = embedArtist
    ? [['Esc', 'back']]
    : frame?.kind === 'album'
    ? [['↑↓', 'move'], ...enterHint, ...(frame.album.collection || albumFullyOwned ? [] : [['→', 'sources']]), ['Esc', stack.length === 1 && frame.root ? 'close' : 'back']]
    : frame?.kind === 'artist'
      ? [['↑↓', 'move'], ...enterHint, ...pageHint, ['Esc', 'back']]
      : items.length
        ? [['↑↓', 'move'], ...enterHint, ...albumHint, ...pageHint, ...filterHint]
        : [];

  const listBody = embedArtist ? (
          <div className="isx-artistbody">
            {renderArtist(
              { name: frame.artist.name, spotifyId: frame.artist.id, image: artistImage(frame.artist) },
              artistNav,
            )}
          </div>
        ) : (
        <div className="isx-body" ref={listRef} onMouseLeave={hideHoverCursor}>
          {!hasQuery && !stack.length ? (
            <div className="isx-start">
              {/* What search covers, in two short lines, and the filters as
                  tokens: hover one for what it does, click to add it. Recent
                  searches follow underneath. */}
              <div className="isx-hello">
                <span className="isx-hello-ic"><Svg d={Ico.search} size={16} w={2.2} /></span>
                <div className="isx-hello-t">Search Spotify</div>
                <div className="isx-hello-l">Find any song, album or artist, plus anything already in your library.</div>
                <div className="isx-hello-l is-dim">Add a filter to narrow it down.</div>
                <div className="isx-toks">
                  {FILTER_HINTS.map(([tok, desc]) => (
                    <button key={tok} type="button" className="isx-tok-f" data-tip={desc} aria-label={`${tok} ${desc}`}
                      onClick={() => {
                        if (tok.endsWith(':')) {
                          // A prefix: drop it in and wait for the value.
                          setText((t) => `${t && !/\s$/.test(t) ? `${t} ` : t}${tok}`);
                        } else {
                          setChips((c) => mergeChips(c, [tok]));
                        }
                        inputRef.current?.focus();
                      }}>
                      {tok}
                    </button>
                  ))}
                </div>
              </div>
              {items.length ? renderList() : null}
            </div>
          ) : items.length ? (
            renderList()
          ) : waiting || phase.spotify === 'busy' || albumData[frame?.album?.albumId]?.busy || artistData[frame?.artist?.id]?.busy ? (
            <div className="isx-empty"><div className="isx-emptyhint">Looking…</div></div>
          ) : frame?.kind === 'album' ? (
            <div className="isx-empty">
              <div className="isx-emptytitle">
                {albumData[frame.album.albumId]?.error ? 'Couldn\u2019t load this release'
                  : plView && plQuery.trim() && albumData[frame.album.albumId]?.tracks?.length ? <>No songs here match “{plQuery.trim()}”.</>
                    : frame.album.collection ? (frame.album.empty || 'Nothing to play here yet.') : 'No songs listed for this release'}
              </div>
              {albumData[frame.album.albumId]?.error || !frame.album.collection
                ? <div className="isx-emptyhint">{albumData[frame.album.albumId]?.error || 'Spotify returned an empty tracklist.'}</div> : null}
              {albumData[frame.album.albumId]?.error ? (
                <button type="button" className="isx-ghost" style={{ marginTop: 12 }}
                  onClick={() => { setAlbumData((m) => { const n = { ...m }; delete n[frame.album.albumId]; return n; }); loadAlbum(frame.album); }}>
                  Try Again
                </button>
              ) : null}
            </div>
          ) : (
            <div className="isx-empty">
              <div className="isx-emptytitle">{phase.spotify === 'error' && errorNote ? 'Search didn\u2019t go through' : <>Nothing matched “{parsed.text || parsed.artist || parsed.album}”.</>}</div>
              <div className="isx-emptyhint">
                {errorNote || 'Try fewer words. Peers match on the whole phrase, so a shorter query usually returns more.'}
              </div>
            </div>
          )}
        </div>
        );

  return (
    <>
      <style>{STYLES}</style>
      <SoulseekStyles />
      {windowed ? null : <div className={`isx-scrim${open ? '' : ' is-leaving'}`} onClick={onClose} />}
      <div className={`isx-panel${windowed ? ' is-windowed' : ''}${open ? '' : ' is-leaving'}${stack.length || (slskMode && hasQuery) ? ' is-wide' : ''}${embedArtist ? ' is-artist' : ''}${artistBack ? ' is-back' : ''}${albumLook && albumLook !== 'dark' && lookColors ? ' has-look' : ''}`} role="dialog" aria-label="Search" ref={panelRef} onAnimationEnd={onPanelAnimEnd}>
        {albumLook && albumLook !== 'dark' && lookColors ? (
          <div className={`isx-look is-${albumLook}`} aria-hidden style={albumLook === 'color'
            ? { background: `linear-gradient(180deg, rgba(${lookColors.wash},0.9) 0%, rgba(${lookColors.wash},0.5) 200px, rgba(${lookColors.wash},0.14) 420px, rgba(${lookColors.wash},0) 640px)` }
            : albumLook === 'full'
              ? { background: `linear-gradient(180deg, rgba(255,255,255,0.05) 0%, rgba(0,0,0,0) 30%, rgba(0,0,0,0.3) 100%), rgb(${lookColors.wash})` }
              : { background: `rgb(${lookColors.base})` }}>
            {albumLook === 'immerse' ? (
              <>
                <AnimatedGradientBg field accent={lookColors.wash} mid={lookColors.mid} wash={lookColors.low}
                  coverUrl={lookArt} isPlaying={!!nowPlaying?.playing} vignette={false} brightness={1} />
                <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0.06) 0%, rgba(0,0,0,0.22) 45%, rgba(0,0,0,0.32) 100%)' }} />
              </>
            ) : null}
          </div>
        ) : null}
        {crumb}

        {!stack.length ? (
          <div className="isx-top">
            {busyNote
              ? <span className="isx-spin isx-topspin" aria-label="Searching" />
              : <Svg d={Ico.search} size={17} w={2.1} style={{ flexShrink: 0, color: 'rgba(var(--st-fg-rgb), 0.55)' }} />}
            <div className="isx-field" onClick={() => inputRef.current?.focus()}>
              {chips.map((tok, i) => {
                const sc = parseQuery(tok).scopes[0];
                if (!sc) return null;
                return (
                  <span key={`${tok}:${i}`} className="isx-token">
                    <span className="k">{sc.key}</span>{sc.value}
                    <button type="button" className="isx-tokx" title="Remove this filter" aria-label={`Remove ${sc.key} ${sc.value}`}
                      onClick={(e) => { e.stopPropagation(); removeChip(i); inputRef.current?.focus(); }}>
                      <Svg d={Ico.x} size={10} w={2.6} />
                    </button>
                  </span>
                );
              })}
              <input
                ref={inputRef}
                className="isx-input"
                value={text}
                onChange={(e) => onTextChange(e.target.value)}
                onKeyDown={(e) => {
                  /* Backspace at the very start pulls the last chip back into
                     the field as text, so it can be edited rather than only
                     deleted. */
                  const el = e.currentTarget;
                  if (e.key === 'Backspace' && chips.length && el.selectionStart === 0 && el.selectionEnd === 0) {
                    e.preventDefault();
                    const last = chips[chips.length - 1];
                    setChips((c) => c.slice(0, -1));
                    setText(`${last}${text ? ` ${text}` : ''}`);
                  }
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData?.getData('text') || '';
                  if (!onSpotifyLink || !parseSpotifyLink(pasted)) return;
                  e.preventDefault();
                  onSpotifyLink(pasted);
                }}
                placeholder={chips.length ? 'Add words…' : slskMode ? 'Search Soulseek for an artist, album or song' : 'Search songs, albums and artists'}
                spellCheck={false}
                aria-label="Search"
              />
            </div>
            {/* Never skip the network silently — the chip is what separates
                "we decided not to search" from "the search is broken". */}
            {certain ? (
              <span className="isx-have"><Svg d={Ico.check} size={13} w={2.6} />In Your Library</span>
            ) : null}
            {raw.trim() ? (
              <button type="button" className="isx-clear" title="Clear" aria-label="Clear search"
                onClick={() => { setChips([]); setText(''); setForceFor(''); inputRef.current?.focus(); }}>
                <Svg d={Ico.x} size={12} w={2.4} />
              </button>
            ) : null}
            {api()?.soulseekSearchLive ? (
              <div className="isx-lookseg isx-srcseg" role="radiogroup" aria-label="Search where">
                <button type="button" role="radio" aria-checked={!slskMode} className={!slskMode ? 'on' : ''}
                  title="Search Spotify" onClick={() => { setSlskMode(false); inputRef.current?.focus(); }}>Spotify</button>
                <button type="button" role="radio" aria-checked={slskMode} className={slskMode ? 'on' : ''}
                  title="Other people’s shares on Soulseek, with folders you can open" onClick={() => { setSlskMode(true); inputRef.current?.focus(); }}>Soulseek</button>
              </div>
            ) : null}
            <button type="button" className="isx-escbtn" onClick={onClose} title="Close (Esc)" aria-label="Close search">Esc</button>
          </div>
        ) : null}

        {/* A playlist: its songs, with its lyrics card floating over them
            while it's open. */}
        {plView ? (
          <div className="isx-plmain">
            <div className="isx-plcol">{renderHero()}{listBody}</div>
            {lyrOpen ? <LyricsCard lyrics={lyrics} onSeek={mini?.onSeek} hasSong={!!mini} onClose={toggleLyrics} /> : null}
          </div>
        ) : frame?.kind === 'slsk' ? (
          <SoulseekFolder key={frame.folder.id} folder={frame.folder}
            dlState={dlState} dlProgress={dlProgress}
            onGetFile={onGetSlskFile} onGetFolder={onGetSlskAlbum}
            onOpenCopy={(c) => setStack((st) => [...st.slice(0, -1), { kind: 'slsk', folder: c }])} />
        ) : slskMode && !stack.length ? (
          <SoulseekResults query={raw}
            dlState={dlState} dlProgress={dlProgress}
            onGetFile={onGetSlskFile}
            onOpenFolder={(f) => push({ kind: 'slsk', folder: f })}
            onPickQuery={(q) => { setRaw(q); inputRef.current?.focus(); }} />
        ) : (
          <>
            {renderHero()}
            {listBody}
          </>
        )}

        {plView ? (mini ? <div className="isx-foot is-mini"><MiniPlayer mini={mini} lyricsOpen={lyrOpen} onToggleLyrics={toggleLyrics} /></div> : null) : slskSurface ? null : (
        <div className="isx-foot">
          {footHints.map(([k, label]) => (
            <span key={k}><kbd>{k}</kbd>{titleCase(label)}</span>
          ))}
          {!hasQuery && !stack.length && !footHints.length ? (
            <span className="isx-footnote">
              {quality === 'best' ? 'Best also checks Soulseek for lossless copies' : <><kbd>→</kbd>on a song looks for a lossless copy</>}
            </span>
          ) : null}
          <div style={{ flex: 1 }} />
          {phase.slsk === 'busy' ? <span className="isx-footnote"><span className="isx-spin" />checking Soulseek</span> : null}
          {/* The one global setting worth having in reach. Fast is the default
              and the honest one: Spotify's catalog, YouTube's files, no
              waiting. Best is for people who'd rather wait than re-encode. */}
          {!albumFullyOwned ? (
            <>
              <span className="isx-footnote" style={{ marginRight: -8 }}>Quality</span>
              <div className="isx-qtoggle" role="radiogroup" aria-label="Download quality">
                <button type="button" role="radio" aria-checked={quality === 'fast'}
                  className={quality === 'fast' ? 'on' : ''}
                  title="Spotify catalog, downloaded through YouTube. Instant."
                  onClick={() => setQualityMode('fast')}>Fast</button>
                <button type="button" role="radio" aria-checked={quality === 'best'}
                  className={quality === 'best' ? 'on' : ''}
                  title="Also checks Soulseek for lossless. Slower, better files."
                  onClick={() => setQualityMode('best')}>Best</button>
              </div>
            </>
          ) : null}
        </div>
        )}
      </div>
    </>
  );
}

/* =========================================================================
 *  Styles
 *
 *  Every colour resolves from the four variables StudioHome puts on its root
 *  (--st-bg-rgb / --st-fg-rgb / --st-sub-rgb / --st-acc-rgb), so the palette
 *  takes the cover's accent and the current theme without being told.
 * ========================================================================= */
const STYLES = `
.isx-scrim { position: fixed; inset: 0; z-index: 90; background: rgba(0,0,0,0.6);
  backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); animation: isxFade 0.22s ease both; }
.isx-scrim.is-leaving { animation: isxFadeOut 0.2s ease both; pointer-events: none; }
/* Centred on the window, under the top bar's search. --isx-shift can move
   it off that line; the clamp keeps a 16px margin on both sides whatever the
   panel's width. */
.isx-panel { position: fixed; top: 84px; z-index: 91;
  --isx-w: min(720px, calc(100vw - 80px));
  width: var(--isx-w);
  left: clamp(calc(var(--isx-w) / 2 + 16px), calc(50% + var(--isx-shift, 0px)), calc(100vw - var(--isx-w) / 2 - 16px));
  transform: translateX(-50%); border-radius: 18px; overflow: hidden;
  border: 1px solid rgba(var(--st-fg-rgb), 0.13); background: rgba(15,15,17,0.975);
  box-shadow: 0 40px 100px rgba(0,0,0,0.75); display: flex; flex-direction: column;
  max-height: calc(100vh - 180px);
  transition: width 0.22s cubic-bezier(0.22,1,0.3,1);
  transform-origin: 50% 0; animation: isxIn 0.28s cubic-bezier(0.2,0.8,0.2,1) both; }
/* Out: quicker than in, easing away, so closing feels immediate. */
.isx-panel.is-leaving { animation: isxOut 0.17s cubic-bezier(0.4,0,1,1) both; pointer-events: none; }
.isx-panel.is-wide { --isx-w: min(880px, calc(100vw - 60px)); }
.isx-mi.is-link { cursor: pointer; border-radius: 3px; }
.isx-mi.is-link:hover { color: var(--st-text); text-decoration: underline; text-underline-offset: 2px; }
/* The artist view is a page, so the panel becomes page-sized while it's up:
   near full width, a fixed height the view scrolls inside. */
.isx-panel.is-artist { --isx-w: min(1120px, calc(100vw - 48px)); top: 56px; height: calc(100vh - 112px); max-height: none; }
.isx-artistbody { flex: 1; min-height: 0; display: flex; position: relative; }
.isx-panel.is-back { transition: none; }
.isx-panel.is-back .isx-artistbody { animation: isxBackIn 300ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
@keyframes isxBackIn { from { opacity: 0; transform: scale(0.985); } to { opacity: 1; transform: none; } }
@keyframes isxFade { from { opacity: 0 } to { opacity: 1 } }
@keyframes isxIn { from { opacity: 0; transform: translateX(-50%) translateY(-10px) scale(0.98) } to { opacity: 1; transform: translateX(-50%) } }
@keyframes isxOut { from { opacity: 1; transform: translateX(-50%) } to { opacity: 0; transform: translateX(-50%) translateY(-6px) scale(0.985) } }
@keyframes isxFadeOut { from { opacity: 1 } to { opacity: 0 } }

.isx-top { display: flex; align-items: center; gap: 10px; padding: 12px 18px; min-height: 58px; flex-shrink: 0;
  border-bottom: 1px solid rgba(var(--st-fg-rgb), 0.07); }
/* Chips and the input share one wrapping row, so a long scope list grows the
   bar downward instead of squeezing the text you're typing to nothing. */
.isx-field { flex: 1; min-width: 0; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; cursor: text; }
.isx-input { flex: 1; min-width: 120px; border: none; outline: none; background: transparent; padding: 4px 0;
  font-family: inherit; font-size: 15.5px; font-weight: 600; color: var(--st-text); }
.isx-topspin { width: 15px; height: 15px; margin: 0 1px; }
.isx-clear { width: 24px; height: 24px; flex-shrink: 0; display: flex; align-items: center; justify-content: center;
  border-radius: 50%; border: none; cursor: pointer; background: rgba(var(--st-fg-rgb), 0.08); color: rgba(var(--st-fg-rgb), 0.6); }
.isx-clear:hover { background: rgba(var(--st-fg-rgb), 0.16); color: #fff; }
.isx-escbtn { flex-shrink: 0; height: 24px; padding: 0 8px; border-radius: 6px; cursor: pointer; font-family: inherit;
  font-size: 10.5px; font-weight: 700; letter-spacing: 0.02em; border: 1px solid rgba(var(--st-fg-rgb), 0.12);
  background: transparent; color: rgba(var(--st-fg-rgb), 0.42); }
.isx-escbtn:hover { color: #fff; background: rgba(var(--st-fg-rgb), 0.08); }
.isx-tokx { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; margin: 0 -3px 0 1px;
  padding: 0; border: none; border-radius: 4px; cursor: pointer; background: transparent; color: inherit; opacity: 0.6; }
.isx-tokx:hover { opacity: 1; background: rgba(var(--st-acc-rgb), 0.25); }
.isx-token.is-static { cursor: default; padding: 2px 7px; font-size: 11px; }
.isx-recent { display: flex; align-items: center; gap: 7px; min-width: 0; }
.isx-glyph.is-small { width: 32px; height: 32px; border-radius: 8px; }
.isx-secbtn { margin-left: auto; border: none; background: none; padding: 0; cursor: pointer; font-family: inherit;
  font-size: 10.5px; font-weight: 650; letter-spacing: 0; text-transform: none; color: rgba(var(--st-fg-rgb), 0.35); }
.isx-secbtn:hover { color: #fff; }

/* ---- empty box ---- */
/* Everything in here sits on the same 18px inset as the search icon, the
   esc button and the Quality toggle, cards included. */
.isx-start { padding-bottom: 6px; }
/* The empty panel: centered, starting just under the search bar. */
.isx-hello { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 14px 16px 10px; }
.isx-hello-ic { width: 36px; height: 36px; border-radius: 11px; display: flex; align-items: center; justify-content: center; margin-bottom: 10px;
  background: rgba(var(--st-fg-rgb), 0.05); border: 1px solid rgba(var(--st-fg-rgb), 0.08); color: rgba(var(--st-fg-rgb), 0.75); }
.isx-hello-t { font-size: 15px; font-weight: 800; color: var(--st-text); }
.isx-hello-l { margin-top: 4px; font-size: 12.5px; line-height: 1.5; color: rgba(var(--st-sub-rgb), 0.5); }
.isx-hello-l.is-dim { margin-top: 2px; color: rgba(var(--st-sub-rgb), 0.38); }
.isx-toks { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 14px; }
.isx-tok-f { position: relative; height: 28px; padding: 0 10px; border-radius: 7px; cursor: pointer; font-family: inherit; font-size: 11.5px; font-weight: 800;
  color: var(--st-text); background: rgba(var(--st-fg-rgb), 0.05); border: 1px solid rgba(var(--st-fg-rgb), 0.08);
  transition: background 0.14s ease, border-color 0.14s ease; }
.isx-tok-f:hover, .isx-tok-f:focus-visible { background: rgba(var(--st-fg-rgb), 0.09); border-color: rgba(var(--st-fg-rgb), 0.2); }
.isx-tok-f::after { content: attr(data-tip); position: absolute; left: 50%; bottom: calc(100% + 6px); transform: translate(-50%, 3px);
  white-space: nowrap; padding: 5px 8px; border-radius: 6px; font-size: 11px; font-weight: 600; pointer-events: none;
  background: rgb(34,34,38); color: rgba(255,255,255,0.85); box-shadow: 0 8px 20px rgba(0,0,0,0.45);
  opacity: 0; transition: opacity 0.12s ease, transform 0.12s ease; }
.isx-tok-f:hover::after, .isx-tok-f:focus-visible::after { opacity: 1; transform: translate(-50%, 0); }
.isx-hello-hint { margin-top: 10px; font-size: 11px; color: rgba(var(--st-sub-rgb), 0.32); }
[data-dark] .isx-hello-ic, [data-dark] .isx-tok-f { background: rgb(21,21,24); border-color: rgba(255,255,255,0.07); }
[data-dark] .isx-tok-f:hover { background: rgb(28,28,32); border-color: rgba(255,255,255,0.18); }
@media (prefers-reduced-motion: reduce) { .isx-tok-f::after { transition: none; } }
.isx-intro { padding: 16px 10px 6px; }
.isx-intro .isx-emptyhint { margin-top: 4px; line-height: 1.5; }
.isx-start .isx-sec { padding: 16px 10px 8px; }
.isx-filters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding: 0 10px; }
.isx-filter { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; min-width: 0; padding: 10px 12px;
  border-radius: 10px; cursor: pointer; font-family: inherit; text-align: left;
  border: 1px solid rgba(var(--st-fg-rgb), 0.07); background: rgba(var(--st-fg-rgb), 0.03); color: inherit;
  transition: background 0.14s ease, border-color 0.14s ease; }
.isx-filter:hover { background: rgba(var(--st-acc-rgb), 0.1); border-color: rgba(var(--st-acc-rgb), 0.3); }
.isx-filter-k { font-size: 12px; font-weight: 750; color: rgb(var(--st-acc-rgb)); }
.isx-filter-d { font-size: 11px; color: rgba(var(--st-sub-rgb), 0.45); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.isx-tip { padding: 14px 10px 2px; font-size: 11.5px; line-height: 1.5; color: rgba(var(--st-sub-rgb), 0.38); }
.isx-input::placeholder { color: rgba(var(--st-fg-rgb), 0.28); font-weight: 500; }
.isx-token { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; max-width: 260px;
  padding: 4px 7px 4px 8px; border-radius: 7px; white-space: nowrap; overflow: hidden; font-family: inherit; font-size: 11.5px; font-weight: 700;
  background: rgba(var(--st-acc-rgb), 0.16); color: rgb(var(--st-acc-rgb)); border: 1px solid rgba(var(--st-acc-rgb), 0.3); }
.isx-token .k { opacity: 0.6; font-weight: 800; font-size: 10px; letter-spacing: 0.04em; text-transform: uppercase; }

.isx-crumb { display: flex; align-items: center; gap: 9px; padding: 11px 18px; flex-shrink: 0;
  border-bottom: 1px solid rgba(var(--st-fg-rgb), 0.07); background: rgba(var(--st-fg-rgb), 0.02); }
.isx-back { width: 26px; height: 26px; border-radius: 8px; flex-shrink: 0; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  border: 1px solid rgba(var(--st-fg-rgb), 0.12); background: rgba(var(--st-fg-rgb), 0.05); color: rgba(var(--st-fg-rgb), 0.7); }
.isx-back:hover { background: rgba(var(--st-fg-rgb), 0.1); color: #fff; }
.isx-path-bc { display: flex; align-items: center; gap: 7px; min-width: 0; font-size: 12px; font-weight: 650; color: rgba(var(--st-fg-rgb), 0.45); }
.isx-path-bc b { color: var(--st-text); font-weight: 700; }
.isx-path-bc .sl { color: rgba(var(--st-fg-rgb), 0.22); }
/* ↗ — leave the panel for the real page. Both of its actions were ⌘↵-only,
   so a mouse could not reach them at all. Shown on hover and on the
   highlighted row rather than as permanent chrome on every line. */
.isx-open { display: flex; align-items: center; justify-content: center; flex-shrink: 0;
  width: 24px; height: 24px; border-radius: 7px; cursor: pointer;
  color: rgba(var(--st-fg-rgb), 0.5); background: transparent;
  opacity: 0; transition: opacity 0.14s ease, background 0.14s ease, color 0.14s ease; }
.isx-row:hover .isx-open, .isx-row.is-on .isx-open { opacity: 1; }
.isx-open:hover { background: rgba(var(--st-fg-rgb), 0.14); color: #fff; }
.isx-crumb-b { border: none; background: none; padding: 0; font: inherit; font-size: inherit;
  color: inherit; cursor: pointer; }
.isx-crumb-b:hover { color: #fff; text-decoration: underline; text-underline-offset: 2px; }
.isx-lookpick { position: relative; flex-shrink: 0; }
.isx-lookbtn { display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0 10px; border-radius: 8px; cursor: pointer;
  font: inherit; font-size: 12.5px; font-weight: 600; color: rgba(var(--st-fg-rgb), 0.85);
  background: rgba(var(--st-fg-rgb), 0.06); border: 1px solid rgba(var(--st-fg-rgb), 0.12); }
.isx-lookbtn:hover, .isx-lookbtn.on { background: rgba(var(--st-fg-rgb), 0.1); color: var(--st-text); }
.isx-panel.has-look .isx-lookbtn { background: rgba(0,0,0,0.18); border-color: rgba(255,255,255,0.12); color: rgba(255,255,255,0.9); }
.isx-lookmenu { position: absolute; z-index: 20; top: calc(100% + 6px); right: 0; width: 210px; padding: 6px; box-sizing: border-box;
  border-radius: 12px; background: var(--surface, #141416); border: 1px solid rgba(var(--st-fg-rgb), 0.1);
  box-shadow: 0 18px 40px rgba(0,0,0,0.5); animation: stFadeUp 0.12s ease both; }
.isx-lookmenu button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px; border: none; border-radius: 8px;
  background: transparent; cursor: pointer; font: inherit; text-align: left; color: rgba(var(--st-fg-rgb), 0.92); }
.isx-lookmenu button:hover { background: rgba(var(--st-fg-rgb), 0.06); }
.isx-lookmenu button.on { background: rgba(var(--st-fg-rgb), 0.08); }
.isx-lookmenu .ck { width: 14px; display: inline-flex; flex-shrink: 0; }
.isx-lookmenu .tx b { display: block; font-size: 13px; font-weight: 600; }
.isx-lookmenu .tx small { display: block; font-size: 11.5px; color: rgba(var(--st-sub-rgb), 0.5); margin-top: 2px; }
.isx-lookseg { display: inline-flex; padding: 2px; border-radius: 8px; flex-shrink: 0;
  background: rgba(var(--st-fg-rgb), 0.06); border: 1px solid rgba(var(--st-fg-rgb), 0.08); }
.isx-lookseg button { border: none; background: transparent; cursor: pointer; font: inherit; font-size: 11px; font-weight: 700;
  padding: 3px 9px; border-radius: 6px; color: rgba(var(--st-fg-rgb), 0.55); white-space: nowrap; transition: background .12s ease, color .12s ease; }
.isx-lookseg button:hover { color: var(--st-text); }
.isx-lookseg button.on { background: rgba(var(--st-fg-rgb), 0.14); color: var(--st-text); }
/* An album's look: a layer under everything in the panel. */
.isx-look { position: absolute; inset: 0; z-index: 0; pointer-events: none; overflow: hidden; border-radius: inherit; }
.isx-panel.has-look > :not(.isx-look) { position: relative; z-index: 1; }
/* The top bar over the tracklist, so the Look menu opens on top of it. */
.isx-panel.has-look > .isx-crumb { z-index: 5; }
.isx-panel.has-look .isx-crumb { background: transparent; border-bottom-color: rgba(255,255,255,0.08); }
.isx-panel.has-look .isx-foot { background: transparent; border-top-color: rgba(255,255,255,0.08); }
.isx-panel.has-look .isx-eyebrow { color: rgba(255,255,255,0.72); }
.isx-panel.has-look .isx-peeksub { color: rgba(255,255,255,0.7); }
.isx-panel.has-look .isx-lookseg { background: rgba(0,0,0,0.18); border-color: rgba(255,255,255,0.1); }

.isx-body { flex: 1; min-height: 0; overflow-y: auto; padding: 6px 8px 12px;
  scrollbar-width: thin; scrollbar-color: rgba(var(--st-fg-rgb), 0.13) transparent; }
.isx-body::-webkit-scrollbar { width: 6px; }
.isx-body::-webkit-scrollbar-thumb { background: rgba(var(--st-fg-rgb), 0.13); border-radius: 999px; }

.isx-sec { padding: 12px 10px 6px; display: flex; align-items: center; gap: 8px;
  font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: rgba(var(--st-fg-rgb), 0.3); }
.isx-sec .ct { letter-spacing: 0; font-weight: 700; color: rgba(var(--st-fg-rgb), 0.2); }
.isx-secnote { margin-left: auto; letter-spacing: 0; text-transform: none; font-size: 10.5px; font-weight: 600; color: rgba(var(--st-fg-rgb), 0.24); }

/* ---- Entrances --------------------------------------------------------
   Results land in three independent waves, so rows appear mid-read. These
   soften that into something that looks deliberate.

   The "both" fill-mode matters: without it a row is fully visible for the
   length of its own delay, then jumps to opacity 0 to start animating —
   a flicker that's worse than no animation at all. */
@keyframes isx-rise {
  from { opacity: 0; transform: translateY(6px); }
  to   { opacity: 1; transform: none; }
}
.isx-in { animation: isx-rise 190ms cubic-bezier(.22,.61,.36,1) both; }

/* Artwork resolves after its row — album covers from cache, artist portraits
   from a page fetch that deliberately runs late. Fading the image in stops
   that from reading as a second, unrelated flash of movement. */
@keyframes isx-artin { from { opacity: 0; } to { opacity: 1; } }
.isx-art, .isx-peekart { animation: isx-artin 260ms ease both; }

/* Placeholder rows for a section whose results haven't arrived. A shape in
   the right place tells you something is coming and roughly how much, which
   a spinner doesn't; it also stops the list height jumping when rows land. */
@keyframes isx-shimmer { from { background-position: -320px 0; } to { background-position: 320px 0; } }
.isx-skel { display: flex; align-items: center; gap: 11px; padding: 8px 10px; border-radius: 10px; }
.isx-skel > * { border-radius: 6px;
  background: linear-gradient(90deg, rgba(255,255,255,.045) 0%, rgba(255,255,255,.10) 50%, rgba(255,255,255,.045) 100%);
  background-size: 320px 100%; animation: isx-shimmer 1.15s linear infinite; }
.isx-skel .sk-art { width: 42px; height: 42px; border-radius: 9px; flex-shrink: 0; }
.isx-skel .sk-lines { flex: 1; display: flex; flex-direction: column; gap: 6px; }
.isx-skel .sk-a { height: 11px; width: 46%; }
.isx-skel .sk-b { height: 9px; width: 28%; opacity: .7; }

/* Anyone who has asked the OS for less motion gets none of it. The stagger is
   a nicety; withholding content from someone who finds movement unpleasant is
   not a trade worth making. */
@media (prefers-reduced-motion: reduce) {
  .isx-in, .isx-art, .isx-peekart { animation: none; }
  .isx-skel > * { animation: none; }
}

.isx-row { display: flex; align-items: center; gap: 11px; width: 100%; padding: 8px 10px; border-radius: 10px;
  border: none; background: transparent; color: inherit; text-align: left; cursor: pointer; font-family: inherit; }
.isx-row.is-on { background: rgba(var(--st-acc-rgb), 0.13); }
.isx-mid { min-width: 0; flex: 1; }
.isx-art { width: 42px; height: 42px; border-radius: 9px; flex-shrink: 0; background-size: cover; background-position: center;
  background-color: rgba(var(--st-fg-rgb), 0.06); box-shadow: 0 0 0 1px rgba(var(--st-fg-rgb), 0.08); }
.isx-art.is-round { border-radius: 50%; }
.isx-glyph { width: 42px; height: 42px; border-radius: 9px; flex-shrink: 0; display: flex; align-items: center; justify-content: center;
  background: rgba(var(--st-fg-rgb), 0.05); border: 1px solid rgba(var(--st-fg-rgb), 0.09); color: rgba(var(--st-fg-rgb), 0.45); }
.isx-nm { font-size: 13px; font-weight: 650; color: var(--st-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.isx-meta { display: flex; align-items: center; gap: 7px; margin-top: 3px; min-width: 0; font-size: 10.5px; color: rgba(var(--st-sub-rgb), 0.45); }
.isx-meta > span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.isx-mi + .isx-mi::before { content: '·'; margin-right: 7px; color: rgba(var(--st-sub-rgb), 0.3); font-weight: 700; }
.isx-kb { flex-shrink: 0; font-size: 10px; font-weight: 700; color: rgba(var(--st-fg-rgb), 0.32); }
.isx-dur { flex-shrink: 0; font-size: 11.5px; color: rgba(var(--st-sub-rgb), 0.45); font-variant-numeric: tabular-nums; }
.isx-trk.is-locked { cursor: default; }
.isx-trk.is-locked > .isx-n, .isx-trk.is-locked > .isx-tcell, .isx-trk.is-locked > .isx-dur { opacity: 0.45; }
.isx-owned { flex-shrink: 0; font-size: 10.5px; font-weight: 650; color: rgba(140,220,160,0.85); white-space: nowrap; }

.isx-badge { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; font-size: 9.5px; font-weight: 800;
  letter-spacing: 0.05em; padding: 3px 7px; border-radius: 6px; text-transform: uppercase; white-space: nowrap; }
.isx-avail { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; font-size: 10.5px; font-weight: 650; white-space: nowrap; }
.isx-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }

.isx-get { flex-shrink: 0; cursor: pointer; white-space: nowrap; font-family: inherit; padding: 5px 13px; border-radius: 8px;
  display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; line-height: normal; user-select: none;
  font-size: 11px; font-weight: 700; border: 1px solid rgba(var(--st-acc-rgb), 0.4);
  background: rgba(var(--st-acc-rgb), 0.16); color: rgb(var(--st-acc-rgb)); }
.isx-get:hover { background: rgba(var(--st-acc-rgb), 0.26); }
.isx-get.is-solid { background: rgb(var(--st-acc-rgb)); border-color: transparent; color: var(--st-acc-ink, #0d0f1c); }
.isx-get.is-big { padding: 9px 16px; border-radius: 10px; font-size: 12px; }
.isx-get.is-icon { width: 28px; height: 28px; padding: 0; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; }
.isx-owned.is-mark { width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center; color: rgba(140,220,160,0.9); }
.isx-ghost { flex-shrink: 0; cursor: pointer; white-space: nowrap; font-family: inherit; padding: 5px 12px; border-radius: 8px;
  font-size: 11px; font-weight: 700; border: 1px solid rgba(var(--st-fg-rgb), 0.14);
  background: rgba(var(--st-fg-rgb), 0.05); color: rgba(var(--st-fg-rgb), 0.8); }
.isx-playbtn { display: inline-flex; align-items: center; gap: 7px; }
.isx-ghost:hover { background: rgba(var(--st-fg-rgb), 0.1); color: #fff; }
.isx-ghost.is-big { padding: 9px 14px; border-radius: 10px; font-size: 12px; }
.isx-prog { display: flex; flex-direction: column; gap: 4px; flex-shrink: 0; }
.isx-prog-bar { height: 5px; border-radius: 999px; background: rgba(var(--st-fg-rgb), 0.12); overflow: hidden; }
.isx-prog-bar i { display: block; height: 100%; border-radius: 999px; background: rgb(var(--st-acc-rgb)); transition: width 0.24s ease; }
.isx-prog span { font-size: 9.5px; font-weight: 650; color: rgba(var(--st-sub-rgb), 0.5); font-variant-numeric: tabular-nums; }

/* ---- peek hero ---- */
.isx-peek { padding: 16px 16px 2px; flex-shrink: 0; }
.isx-peek.is-album { padding: 20px 20px 8px; }
.isx-peek.is-album .isx-peekhero { gap: 22px; align-items: center; }
.isx-peek.is-album .isx-peekart { width: 140px; height: 140px; }
.isx-peek.is-album .isx-eyebrow { font-size: 10.5px; }
.isx-peek.is-album .isx-peektitle { font-size: 30px; }
.isx-peek.is-album .isx-peeksub { font-size: 13.5px; }
.isx-peek.is-album .isx-peekacts { margin-top: 16px; gap: 10px; }
.isx-peek.is-album .isx-ghost.is-big, .isx-peek.is-album .isx-get.is-big { padding: 10px 16px; font-size: 13px; }
/* Play, Shuffle and Edit Info read as one set: the same width, whatever the word. */
.isx-peek.is-album .isx-playbtn { min-width: 116px; justify-content: center; }
.isx-peekhero { display: flex; gap: 18px; align-items: flex-start; }
.isx-peekart { width: 112px; height: 112px; border-radius: 12px; flex-shrink: 0; background-size: cover; background-position: center;
  background-color: rgba(var(--st-fg-rgb), 0.06); box-shadow: 0 12px 34px rgba(0,0,0,0.55); }
.isx-peekart.is-round { border-radius: 50%; }
.isx-eyebrow { font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: rgb(var(--st-acc-rgb)); }
.isx-peektitle { margin: 7px 0 0; font-size: 24px; font-weight: 800; letter-spacing: -0.025em; color: var(--st-text); line-height: 1.08; }
.isx-peeksub { font-size: 12.5px; color: rgba(var(--st-sub-rgb), 0.5); margin-top: 8px; }
.isx-peekacts { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; margin-top: 14px; }
.isx-cov { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; margin-top: 14px; padding: 10px 12px; border-radius: 11px;
  background: rgba(var(--st-fg-rgb), 0.035); border: 1px solid rgba(var(--st-fg-rgb), 0.07);
  font-size: 11.5px; color: rgba(var(--st-fg-rgb), 0.55); }
.isx-cov.is-busy { animation: stPulse 1.3s ease infinite; }
.isx-unmatched { margin-left: auto; font-size: 11px; font-weight: 650; color: rgba(240,190,120,0.8); }

/* ---- tracklist ---- */
/* An album's songs, sized like the app's other song lists (a little under a
   full page's, as this is a panel), not like search results: those stay
   dense so a long list of them scans at a glance. */
.isx-trk.has-art { grid-template-columns: 30px 42px minmax(0,1fr) auto 52px 32px; }
.isx-tart { width: 42px; height: 42px; border-radius: 6px; background: rgba(var(--st-fg-rgb), 0.08) center/cover no-repeat; }
.isx-trk { display: grid; grid-template-columns: 30px minmax(0,1fr) auto 52px 32px; gap: 12px; align-items: center;
  width: 100%; min-height: 44px; padding: 7px 12px; border-radius: 10px; border: none; background: transparent; color: inherit;
  text-align: left; cursor: pointer; font-family: inherit; }
.isx-trk.is-on { background: rgba(var(--st-acc-rgb), 0.13); }
.isx-trk .isx-dur { text-align: right; font-size: 13px; }
/* The action column fits the + and the tick. While a song saves, its wider
   progress bar grows left over the length, which steps aside for it. */
.isx-trk.is-saving .isx-dur { visibility: hidden; }
.isx-trk.is-open { background: rgba(var(--st-acc-rgb), 0.09); }
.isx-n { text-align: center; font-size: 13px; color: rgba(var(--st-fg-rgb), 0.32); font-variant-numeric: tabular-nums; }
.isx-tt { min-width: 0; font-size: 14.5px; font-weight: 600; color: var(--st-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.isx-tt.is-have { font-weight: 500; color: rgba(var(--st-text-rgb), 0.48); }
.isx-tcell { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.isx-tcell .isx-tt { display: block; }
.isx-tcred { min-width: 0; font-size: 12.5px; font-weight: 550; color: rgba(var(--st-sub-rgb), 0.5);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.isx-tartist { cursor: pointer; }
.isx-tartist:hover { color: var(--st-text); text-decoration: underline; text-underline-offset: 2px; }
.isx-tfeat { margin: 0 4px; color: rgba(var(--st-sub-rgb), 0.35); }
.isx-tq { display: flex; align-items: center; gap: 6px; justify-content: flex-end; }
/* A playlist: title, then the album each song is from. */
.isx-trk.is-pl { grid-template-columns: 30px 42px minmax(0,1.3fr) minmax(0,1fr) 52px 32px; }
.isx-trk.is-pl > .isx-tq { display: none; }
.isx-talb { min-width: 0; font-size: 12.5px; font-weight: 550; color: rgba(var(--st-sub-rgb), 0.5); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.isx-plhead { pointer-events: none; min-height: 0; padding-top: 10px; padding-bottom: 8px; cursor: default; font-size: 10.5px; font-weight: 800; letter-spacing: 0.12em;
  text-transform: uppercase; color: rgba(var(--st-sub-rgb), 0.42); border-bottom: 1px solid rgba(var(--st-fg-rgb), 0.07);
  border-radius: 0; margin-bottom: 4px; }
.isx-plhead > .isx-n { font-size: 11px; letter-spacing: 0; color: inherit; }
.isx-sort { pointer-events: auto; display: inline-flex; align-items: center; gap: 4px; cursor: pointer; border-radius: 4px; transition: color 0.12s ease; }
.isx-sort:hover, .isx-sort.is-on { color: var(--st-text); }
.isx-sortsl { margin: 0 6px; opacity: 0.5; }
.isx-sortcell { display: flex; align-items: center; min-width: 0; }
.isx-panel.has-look .isx-sort:hover, .isx-panel.has-look .isx-sort.is-on { color: #fff; }
.isx-plhead > .isx-dur { display: flex; justify-content: flex-end; color: inherit; }
.isx-trk.is-dragged { opacity: 0.4; }
.isx-trk.is-drop-before { box-shadow: inset 0 2px 0 rgb(var(--st-acc-rgb)); }
.isx-trk.is-drop-after { box-shadow: inset 0 -2px 0 rgb(var(--st-acc-rgb)); }
/* A playlist's cover: the one it was given, or four of its albums. */
.isx-plcover { position: relative; width: 140px; height: 140px; flex-shrink: 0; border-radius: 12px; overflow: hidden;
  background: rgba(var(--st-fg-rgb), 0.06); box-shadow: 0 12px 34px rgba(0,0,0,0.55); }
.isx-plcover > span { position: absolute; inset: 0; background: center/cover no-repeat; }
.isx-plcover.is-mosaic { display: grid; grid-template-columns: 1fr 1fr; }
.isx-plcover.is-mosaic > span { position: static; }
.isx-plcover-edit { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px;
  background: rgba(0,0,0,0.5); color: #fff; font-size: 11.5px; font-weight: 700; cursor: pointer; transition: background 0.15s ease; }
.isx-plcover-edit:hover { background: rgba(0,0,0,0.62); }
.isx-titlein { display: block; width: 100%; max-width: 520px; margin-top: 4px; padding: 2px 8px; margin-left: -9px; border-radius: 8px;
  border: 1px solid rgba(var(--st-fg-rgb), 0.2); background: rgba(var(--st-fg-rgb), 0.06); font-family: inherit; outline: none; }
.isx-titlein:focus { border-color: rgba(var(--st-fg-rgb), 0.4); }
.isx-ghost.isx-danger { color: rgb(240, 120, 120); }
.isx-rm { display: inline-flex; padding: 4px; border-radius: 7px; color: rgba(var(--st-fg-rgb), 0.5); cursor: pointer; }
.isx-rm:hover { color: rgb(240, 120, 120); background: rgba(240, 120, 120, 0.12); }
/* The mini player in place of the hints: the bar's three columns, in one
   row, the progress a line along the top edge. */
.isx-foot.is-mini { position: relative; min-height: 0; padding-top: 9px; padding-bottom: 8px; }
.isx-mini { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 16px; width: 100%; }
.isx-mini-song { display: flex; align-items: center; gap: 12px; min-width: 0; }
.isx-mini-art { width: 36px; height: 36px; border-radius: 6px; flex-shrink: 0; background: rgba(255,255,255,0.08) center/cover no-repeat; }
.isx-mini-t { font-size: 13.5px; font-weight: 700; color: var(--st-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.isx-mini-a { font-size: 12px; font-weight: 550; color: rgba(var(--st-sub-rgb), 0.6); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.isx-mini-mid .sth-npbar-transport { gap: 6px; }
.isx-mini-right { display: flex; align-items: center; justify-content: flex-end; gap: 2px; min-width: 0; }
.isx-mini-time { width: 36px; font-size: 11px; }
/* A playlist's songs, with its lyrics card floating over them. */
.isx-plmain { flex: 1 1 auto; min-height: 0; display: flex; position: relative; }
.isx-plcol { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; container: isxcol / inline-size; }
.isx-lycard { position: absolute; z-index: 4; width: min(320px, calc(100% - 16px)); padding: 10px 14px 14px; border-radius: 14px;
  background: rgba(18, 18, 20, 0.94); border: 1px solid rgba(255, 255, 255, 0.1); box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
  animation: isxCardIn 0.24s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
.isx-panel.has-look .isx-lycard { background: rgba(10, 8, 10, 0.5); border-color: rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(18px) saturate(1.2); -webkit-backdrop-filter: blur(18px) saturate(1.2); }
@keyframes isxCardIn { from { opacity: 0; transform: translateY(8px) scale(0.98); } to { opacity: 1; transform: none; } }
.isx-lycard-hd { display: flex; align-items: center; justify-content: space-between; margin: 0 -6px 6px 0; cursor: grab;
  font-size: 10.5px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(255, 255, 255, 0.5); }
.isx-lycard-hd:active { cursor: grabbing; }
.isx-lycard-hd .isx-winbtn { width: 24px; height: 24px; }
.isx-lycard-view { position: relative; height: 240px; overflow: hidden;
  -webkit-mask-image: linear-gradient(180deg, transparent 0, #000 22%, #000 78%, transparent 100%);
  mask-image: linear-gradient(180deg, transparent 0, #000 22%, #000 78%, transparent 100%); }
.isx-lycard-col { display: flex; flex-direction: column; gap: 10px; will-change: transform;
  transition: transform 0.6s cubic-bezier(0.22, 1, 0.36, 1); }
.isx-lyl { font-size: 16px; font-weight: 750; line-height: 1.35; color: rgba(255, 255, 255, 0.34); cursor: pointer;
  transition: color 0.45s ease; }
.isx-lyl.is-past { color: rgba(255, 255, 255, 0.22); }
.isx-lyl.is-cur { color: #fff; }
.isx-lyl:not(.is-cur):hover { color: rgba(255, 255, 255, 0.62); }
.isx-lycard-view.is-plain { overflow-y: auto; -webkit-mask-image: none; mask-image: none; white-space: pre-line;
  font-size: 13.5px; font-weight: 600; line-height: 1.6; color: rgba(255, 255, 255, 0.85); padding-right: 4px; }
.isx-lycard-view.is-empty { display: flex; align-items: center; justify-content: center; text-align: center;
  -webkit-mask-image: none; mask-image: none; font-size: 13px; font-weight: 600; color: rgba(255, 255, 255, 0.55); }
@media (prefers-reduced-motion: reduce) { .isx-lycard, .isx-lycard-col { animation: none; transition: none; } }

/* The progress line on the footer's top edge, thicker under the pointer. */
.isx-mini-line { position: absolute; left: 0; right: 0; top: -6px; height: 12px; cursor: pointer; touch-action: none; z-index: 1; }
.isx-mini-line::before, .isx-mini-line i { content: ''; position: absolute; left: 0; top: 5px; height: 2px; transition: height 0.12s ease, top 0.12s ease; }
.isx-mini-line::before { right: 0; background: rgba(255,255,255,0.14); }
.isx-mini-line i { background: var(--accent-line, #fff); }
.isx-mini-line:hover::before, .isx-mini-line:hover i { top: 4px; height: 4px; }
.isx-none { font-size: 10.5px; color: rgba(var(--st-sub-rgb), 0.3); white-space: nowrap; }
.isx-srcct { font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 999px;
  background: rgba(var(--st-fg-rgb), 0.08); color: rgba(var(--st-fg-rgb), 0.4); }
.isx-ta { text-align: right; display: flex; justify-content: flex-end; align-items: center; gap: 8px; }

/* ---- per-peer sources ---- */
.isx-srcwrap { margin: 2px 12px 8px 49px; }
.isx-src { display: flex; align-items: flex-start; gap: 12px; width: 100%; padding: 9px 10px; border-radius: 9px;
  border: none; background: rgba(var(--st-fg-rgb), 0.03); color: inherit; text-align: left; cursor: pointer;
  font-family: inherit; margin-bottom: 4px; }
.isx-src.is-on { background: rgba(var(--st-acc-rgb), 0.11); }
.isx-pick { width: 15px; height: 15px; border-radius: 50%; flex-shrink: 0; margin-top: 3px; border: 1.5px solid rgba(var(--st-fg-rgb), 0.22); }
.isx-src.is-on .isx-pick { border-color: rgb(var(--st-acc-rgb)); box-shadow: inset 0 0 0 3.5px rgb(var(--st-acc-rgb)); }
.isx-srchead { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.isx-srchead b { font-size: 12px; font-weight: 650; color: var(--st-text); }
.isx-default { font-size: 9.5px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: rgb(var(--st-acc-rgb)); }
.isx-path { display: block; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px;
  color: rgba(var(--st-sub-rgb), 0.3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  direction: rtl; text-align: left; margin-top: 4px; }

/* ---- states ---- */
.isx-empty { padding: 42px 20px; text-align: center; }
.isx-emptytitle { font-size: 14px; font-weight: 650; color: rgba(var(--st-text-rgb), 0.85); }
.isx-emptyhint { font-size: 12px; color: rgba(var(--st-sub-rgb), 0.4); margin-top: 9px; line-height: 1.7; }
.isx-emptyhint b { color: rgba(var(--st-fg-rgb), 0.62); font-weight: 700; }
.isx-intro .isx-emptytitle { font-size: 14.5px; font-weight: 750; }

.isx-foot { display: flex; align-items: center; gap: 16px; padding: 10px 18px; min-height: 48px; flex-shrink: 0;
  border-top: 1px solid rgba(var(--st-fg-rgb), 0.07); font-size: 11px; color: rgba(var(--st-sub-rgb), 0.35); }
.isx-foot kbd { font-family: inherit; font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 5px;
  background: rgba(var(--st-fg-rgb), 0.08); color: rgba(var(--st-fg-rgb), 0.55); margin-right: 6px; }
.isx-footnote { display: inline-flex; align-items: center; gap: 7px; color: rgba(var(--st-sub-rgb), 0.4); }

/* Band pager. Lives in the section header rather than as a row of its own,
   so the band stays a fixed three rows and costs no extra cursor stop. */

/* "You have this" — the chip that keeps a deliberately skipped search from
   reading as a broken one. */
.isx-have { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; white-space: nowrap;
  font-size: 11px; font-weight: 650; color: rgba(140,220,160,0.9); }

/* Quality toggle — the segmented control studio uses everywhere else. */
.isx-qtoggle { display: inline-flex; gap: 2px; padding: 2px; border-radius: 9px; flex-shrink: 0;
  background: rgba(var(--st-fg-rgb), 0.06); border: 1px solid rgba(var(--st-fg-rgb), 0.07); }
.isx-qtoggle button { border: none; cursor: pointer; font-family: inherit; padding: 4px 11px; border-radius: 7px;
  font-size: 10.5px; font-weight: 700; background: transparent; color: rgba(var(--st-fg-rgb), 0.42); }
.isx-qtoggle button:hover { color: rgba(var(--st-fg-rgb), 0.8); }
.isx-qtoggle button.on { background: rgba(var(--st-fg-rgb), 0.14); color: #fff; }

/* "better?" — the per-song upgrade. Hidden until the row is the one you're
   on, so eight rows don't each shout about a thing most people won't want. */
.isx-better { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; cursor: pointer;
  padding: 4px 9px; border-radius: 7px; font-size: 10.5px; font-weight: 700;
  color: rgba(var(--st-fg-rgb), 0.45); background: rgba(var(--st-fg-rgb), 0.05);
  opacity: 0; transition: opacity 0.13s ease, color 0.13s ease, background 0.13s ease; }
.isx-better.is-shown { opacity: 1; }
.isx-better:hover { color: rgb(var(--st-acc-rgb)); background: rgba(var(--st-acc-rgb), 0.14); }
.isx-probing { color: rgba(var(--st-acc-rgb), 0.8); animation: stPulse 1.3s ease infinite; }

/* Owned rows play like every list's rows: the play icon over the cover
   (.isx-artplay) on the highlighted row. */
/* A hairline in the "owned" green, so the split is legible while scanning
   without every second row carrying a text badge. */
.isx-art, .isx-glyph { position: relative; }
.isx-artplay { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; border-radius: inherit;
  background: rgba(0, 0, 0, 0.5); color: #fff; opacity: 0; transition: opacity 0.12s ease; }
.isx-row:hover .isx-artplay, .isx-row.is-on .isx-artplay, .isx-artplay.is-now { opacity: 1; }
/* No cover: the play icon takes the note's place rather than sitting on it. */
.isx-glyph .isx-artplay { background: none; }
.isx-row:hover .isx-glyph:has(.isx-artplay) > svg, .isx-row.is-on .isx-glyph:has(.isx-artplay) > svg { opacity: 0; }
.isx-n .pl { display: none; color: var(--st-text); }
.isx-n.can-play .pl { justify-content: center; }
.isx-trk:hover .isx-n.can-play .num, .isx-trk.is-on .isx-n.can-play .num { display: none; }
.isx-trk:hover .isx-n.can-play .pl, .isx-trk.is-on .isx-n.can-play .pl { display: inline-flex; }
/* The playing row keeps its bars while it's only the highlighted row, and
   swaps to pause under the pointer. */
.isx-trk.is-on:not(:hover) .isx-n.is-now .num { display: inline-flex; justify-content: center; }
.isx-trk.is-on:not(:hover) .isx-n.is-now .pl { display: none; }

.isx-spin { width: 11px; height: 11px; flex-shrink: 0; border-radius: 50%; display: inline-block;
  border: 1.6px solid rgba(var(--st-fg-rgb), 0.15); border-top-color: rgb(var(--st-acc-rgb));
  animation: isxSpin 0.7s linear infinite; }
@keyframes isxSpin { to { transform: rotate(360deg); } }

/* ---- Dark mode ----------------------------------------------------------
   The same dark the rest of the app uses: the panel is the page's own
   #0a0a0b (DARK.page), like the Now Playing bar, library and side panel,
   with cards one step up and white-at-alpha edges. The cover accent stays on the
   things you act on (Get, Play, filter chips you've added) but not on the
   furniture, so a blue or orange cover doesn't tint the whole box. */
[data-dark] .isx-scrim { background: rgba(0,0,0,0.66); }
[data-dark] .isx-panel { background: var(--st-dark-float, rgb(10,10,11)); border-color: rgba(255,255,255,0.08);
  box-shadow: 0 40px 100px rgba(0,0,0,0.8), 0 0 0 1px rgba(0,0,0,0.6); }
[data-dark] .isx-top, [data-dark] .isx-crumb { border-bottom-color: rgba(255,255,255,0.06); }
[data-dark] .isx-crumb { background: rgba(255,255,255,0.015); }
[data-dark] .isx-foot { border-top-color: rgba(255,255,255,0.06); }
[data-dark] .isx-escbtn { border-color: rgba(255,255,255,0.1); color: rgba(255,255,255,0.45); }
[data-dark] .isx-filter { background: rgb(21,21,24); border-color: rgba(255,255,255,0.06); }
[data-dark] .isx-filter:hover { background: rgb(28,28,32); border-color: rgba(255,255,255,0.12); }
[data-dark] .isx-filter-k { color: #fff; }
[data-dark] .isx-filter-d { color: rgba(255,255,255,0.42); }
[data-dark] .isx-sec { color: rgba(255,255,255,0.32); }
[data-dark] .isx-emptytitle { color: #fff; }
[data-dark] .isx-emptyhint, [data-dark] .isx-tip { color: rgba(255,255,255,0.42); }
[data-dark] .isx-row.is-on, [data-dark] .isx-trk.is-on, [data-dark] .isx-src.is-on { background: rgba(255,255,255,0.07); }
[data-dark] .isx-trk.is-open { background: rgba(255,255,255,0.045); }
[data-dark] .isx-art, [data-dark] .isx-peekart { background-color: rgb(21,21,24); }
[data-dark] .isx-glyph { background: rgb(21,21,24); border-color: rgba(255,255,255,0.07); }
[data-dark] .isx-cov { background: rgb(21,21,24); border-color: rgba(255,255,255,0.06); }
[data-dark] .isx-qtoggle { background: rgb(21,21,24); border-color: rgba(255,255,255,0.06); }
[data-dark] .isx-qtoggle button.on { background: #fff; color: #0A0A0B; }
[data-dark] .isx-foot kbd { background: rgb(28,28,32); color: rgba(255,255,255,0.6); }
[data-dark] .isx-ghost { background: rgb(21,21,24); border-color: rgba(255,255,255,0.1); }
[data-dark] .isx-ghost:hover { background: rgb(28,28,32); }
[data-dark] .isx-better { background: rgb(21,21,24); }
[data-dark] .isx-srcct { background: rgb(28,28,32); }

@media (max-width: 820px) {
  .isx-panel, .isx-panel.is-wide { --isx-w: calc(100vw - 32px); top: 70px; }
  .isx-trk { grid-template-columns: 26px minmax(0,1fr) 48px 30px; }
  .isx-trk.has-art, .isx-trk.is-pl { grid-template-columns: 26px 42px minmax(0,1fr) 48px 30px; }
  .isx-talb, .isx-plhead > span:nth-child(4) { display: none; }
  .isx-tq { display: none; }
  .isx-filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (prefers-reduced-motion: reduce) { .isx-panel, .isx-scrim { animation: none; } }
/* An album's look (Color, Full Color, Immerse), in any mode. Everything on
   it is a tint of white or black over the color, never a solid fill: Dark
   mode's near-black fills read as dark blocks on top of a color. Last in the
   sheet so it wins over Dark mode's rules. */
/* The color runs to the panel's edge. A border would sit outside the area
   the panel clips its contents to, leaving a ring of the panel's own dark
   between the color and the edge: so the border's 1px becomes padding (the
   panel stays exactly the same size) and a faint highlight drawn over the
   color takes its place. */
.isx-panel.has-look { border-width: 0; padding: 1px; background: rgb(12,12,14); }
.isx-panel.has-look::after { content: ''; position: absolute; inset: 0; z-index: 2; border-radius: inherit; pointer-events: none;
  box-shadow: inset 0 0 0 1px rgba(255,255,255,0.07); }
.isx-panel.has-look .isx-ghost { background: rgba(255,255,255,0.1); border-color: rgba(255,255,255,0.16); color: #fff; }
.isx-panel.has-look .isx-ghost:hover { background: rgba(255,255,255,0.17); border-color: rgba(255,255,255,0.26); }
.isx-panel.has-look .isx-foot kbd { background: rgba(255,255,255,0.12); color: rgba(255,255,255,0.78); }
.isx-panel.has-look [data-dark] .isx-crumb, [data-dark] .isx-panel.has-look .isx-crumb { background: transparent; }
.isx-panel.has-look .isx-foot { color: rgba(255,255,255,0.5); }
.isx-panel.has-look .isx-qtoggle { background: rgba(0,0,0,0.18); border-color: rgba(255,255,255,0.1); }
.isx-panel.has-look .isx-qtoggle button { color: rgba(255,255,255,0.6); }
.isx-panel.has-look .isx-qtoggle button.on { background: rgba(255,255,255,0.16); color: #fff; }
.isx-panel.has-look .isx-back { background: rgba(255,255,255,0.08); border-color: rgba(255,255,255,0.16); color: rgba(255,255,255,0.85); }
.isx-panel.has-look .isx-peekart { background-color: rgba(255,255,255,0.08); }
.isx-panel.has-look .isx-cov { background: rgba(0,0,0,0.18); border-color: rgba(255,255,255,0.1); color: rgba(255,255,255,0.7); }
.isx-panel.has-look .isx-better, .isx-panel.has-look .isx-srcct { background: rgba(255,255,255,0.12); }
.isx-panel.has-look .isx-trk.is-on, .isx-panel.has-look .isx-src.is-on { background: rgba(255,255,255,0.1); }
.isx-panel.has-look .isx-trk.is-open { background: rgba(255,255,255,0.06); }
.isx-panel.has-look .isx-sec { color: rgba(255,255,255,0.45); }
.isx-panel.has-look .isx-plhead { color: rgba(255,255,255,0.45); border-bottom-color: rgba(255,255,255,0.1); }
.isx-panel.has-look .isx-plcover { background-color: rgba(255,255,255,0.08); }
.isx-panel.has-look .isx-mini-a { color: rgba(255,255,255,0.62); }
.isx-panel.has-look .isx-titlein { border-color: rgba(255,255,255,0.25); background: rgba(0,0,0,0.18); }
/* The color stops at the panel's rounded edge. Its moving layers are drawn
   apart from the page, and a rounded overflow clip alone let their square
   corners show past the border. */
.isx-look { clip-path: inset(0 round 18px); transition: background-color 0.8s ease; }
/* Small square buttons at the end of the top bar: Pop Out, and a playlist
   window's own controls. */
.isx-winbtn { width: 28px; height: 28px; flex-shrink: 0; border: none; border-radius: 8px; background: transparent; cursor: pointer;
  display: flex; align-items: center; justify-content: center; color: rgba(var(--st-fg-rgb), 0.6);
  transition: background 0.14s ease, color 0.14s ease; }
.isx-winbtn:hover { background: rgba(var(--st-fg-rgb), 0.1); color: var(--st-text); }
.isx-winbtn.is-on { background: rgba(var(--st-fg-rgb), 0.14); color: var(--st-text); }
.isx-winbtn.is-close:hover { background: rgb(196, 43, 28); color: #fff; }
.isx-panel.has-look .isx-winbtn { color: rgba(255,255,255,0.72); }
.isx-panel.has-look .isx-winbtn:hover, .isx-panel.has-look .isx-winbtn.is-on { background: rgba(255,255,255,0.14); color: #fff; }
.isx-panel.has-look .isx-winbtn.is-close:hover { background: rgb(196, 43, 28); }
.isx-winsep { width: 1px; height: 18px; margin: 0 4px; flex-shrink: 0; background: rgba(var(--st-fg-rgb), 0.12); }
.isx-panel.has-look .isx-winsep { background: rgba(255,255,255,0.16); }
/* A playlist's own window: the view fills it edge to edge, and its top bar
   is what you drag the window by (its buttons and switches still click). */
.isx-panel.is-windowed { top: 0; left: 0; width: 100vw; height: 100vh; max-height: none; transform: none; border-radius: 0;
  border: none; box-shadow: none; animation: none; transition: none; }
.isx-panel.is-windowed .isx-look { clip-path: none; }
.isx-panel.is-windowed .isx-crumb { -webkit-app-region: drag; }
.isx-panel.is-windowed .isx-crumb button, .isx-panel.is-windowed .isx-crumb .isx-lookseg, .isx-panel.is-windowed .isx-crumb .isx-lookpick { -webkit-app-region: no-drag; }
.isx-segrow { display: flex; align-items: center; min-width: 0; }
.isx-path-bc { flex-shrink: 1; }
.isx-path-bc b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.isx-crumb.is-win { display: grid; grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr); column-gap: 12px; }
.isx-winside { display: flex; align-items: center; gap: 6px; }
.isx-winside.is-end { justify-content: flex-end; gap: 2px; }
.isx-wintitle { min-width: 0; display: flex; align-items: center; justify-content: center; gap: 8px;
  font-size: 13.5px; font-weight: 700; color: var(--st-text); }
.isx-wintitle-art { width: 20px; height: 20px; flex-shrink: 0; border-radius: 6px; background: rgba(255, 255, 255, 0.1) center/cover no-repeat;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35); }
.isx-wintitle-t { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.isx-wintitle-m { flex-shrink: 0; font-size: 12px; font-weight: 600; color: rgba(var(--st-fg-rgb), 0.55); }
.isx-panel.has-look .isx-wintitle-m { color: rgba(255, 255, 255, 0.6); }
@container isxwin (max-width: 640px) { .isx-wintitle-m { display: none; } }
/* A playlist window's row of tools, in place of a header. */
.isx-pltool { display: flex; align-items: center; gap: 8px; padding: 12px 18px 10px; flex-shrink: 0; min-width: 0; }
.isx-pltool .isx-ghost.is-big { height: 36px; padding: 0 14px; font-size: 12.5px; flex-shrink: 0; }
.isx-tbsp { flex: 1; min-width: 8px; }
.isx-tbsearch { display: flex; align-items: center; gap: 8px; width: clamp(150px, 34cqw, 280px); min-width: 0; height: 36px; padding: 0 8px 0 11px;
  border-radius: 9px; border: 1px solid rgba(var(--st-fg-rgb), 0.12); background: rgba(var(--st-fg-rgb), 0.05); color: rgba(var(--st-fg-rgb), 0.5); }
.isx-tbsearch:focus-within { border-color: rgba(var(--st-fg-rgb), 0.3); }
.isx-tbsearch input { flex: 1; min-width: 0; border: none; outline: none; background: transparent; font: inherit; font-size: 13px; font-weight: 600; color: var(--st-text); }
.isx-tbsearch input::placeholder { color: rgba(var(--st-fg-rgb), 0.45); }
.isx-tbclear { display: grid; place-items: center; width: 22px; height: 22px; border: none; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; }
.isx-tbclear:hover { background: rgba(var(--st-fg-rgb), 0.1); color: var(--st-text); }
.isx-panel.has-look .isx-tbsearch { background: rgba(0, 0, 0, 0.18); border-color: rgba(255, 255, 255, 0.14); color: rgba(255, 255, 255, 0.6); }
.isx-panel.has-look .isx-tbsearch input::placeholder { color: rgba(255, 255, 255, 0.5); }
.isx-sortwrap { position: relative; flex-shrink: 0; }
.isx-sortdir { display: inline-flex; margin-left: -2px; }
.isx-sortmenu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 10; min-width: 180px; padding: 5px; border-radius: 12px;
  background: var(--surface, #0f0f11); border: 1px solid var(--border, rgba(255, 255, 255, 0.1)); box-shadow: 0 18px 44px rgba(0, 0, 0, 0.55);
  animation: isxCardIn 0.14s ease both; }
.isx-sortmenu button { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px;
  border: none; border-radius: 8px; background: transparent; color: rgba(255, 255, 255, 0.82); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; text-align: left; }
.isx-sortmenu button:hover { background: rgba(255, 255, 255, 0.07); color: #fff; }
.isx-sortmenu button.is-on { color: #fff; font-weight: 700; }
/* Editing: the cover (click to change it) and the name, in the same row. */
.isx-tbcover { position: relative; width: 36px; height: 36px; flex-shrink: 0; border-radius: 8px; cursor: pointer; overflow: hidden;
  background: rgba(var(--st-fg-rgb), 0.08) center/cover no-repeat; }
.isx-tbcover-ic { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(0, 0, 0, 0.45); color: #fff; opacity: 0.85; transition: opacity 0.14s ease; }
.isx-tbcover:hover .isx-tbcover-ic { opacity: 1; background: rgba(0, 0, 0, 0.6); }
.isx-tbname { flex: 1; min-width: 0; height: 36px; padding: 0 12px; border-radius: 9px; border: 1px solid rgba(var(--st-fg-rgb), 0.24);
  background: rgba(var(--st-fg-rgb), 0.06); color: var(--st-text); font: inherit; font-size: 15px; font-weight: 750; outline: none; }
.isx-tbname:focus { border-color: rgba(var(--st-fg-rgb), 0.42); }
.isx-panel.has-look .isx-tbname { background: rgba(0, 0, 0, 0.18); border-color: rgba(255, 255, 255, 0.25); }
/* Narrow: the buttons are their icons and the search box takes the room. */
@container isxcol (max-width: 600px) {
  .isx-pltool { gap: 6px; padding: 10px 12px 8px; }
  .isx-pltool .isx-btnlabel { display: none; }
  .isx-pltool .isx-ghost.is-big { width: 36px; padding: 0; justify-content: center; }
  .isx-pltool .isx-tbsp { display: none; }
  .isx-tbsearch { flex: 1; width: auto; }
  .isx-pltool.is-edit .isx-tbname { font-size: 14px; }
}
.isx-btnlabel { display: inline; }
/* A window can be any size: it lays itself out by its own width. The cover,
   the name and the buttons scale with it rather than jumping between sizes,
   and the buttons stay on one line. */
.isx-panel.is-windowed { container: isxwin / inline-size; }
.isx-panel.is-windowed .isx-plcover { width: clamp(92px, 24cqw, 150px); height: auto; aspect-ratio: 1; }
.isx-panel.is-windowed .isx-peek.is-album .isx-peektitle { font-size: clamp(22px, 5.6cqw, 32px); }
.isx-panel.is-windowed .isx-peek.is-album .isx-peekacts { flex-wrap: nowrap; }
.isx-panel.is-windowed .isx-peek.is-album .isx-peekacts.is-edit { flex-wrap: wrap; }
.isx-panel.is-windowed .isx-peek.is-album .isx-playbtn { min-width: 0; }
.isx-panel.is-windowed .isx-peek.is-album .isx-ghost.is-big { padding: 9px clamp(11px, 2.6cqw, 16px); }
.isx-panel.is-windowed .isx-foot.is-mini { padding-top: 10px; padding-bottom: 10px; }
@container isxwin (max-width: 700px) {
  .isx-mini { gap: 10px; }
  .isx-mini-right .stv-boost { display: none; }
  .isx-mini-right .sth-vol { width: 56px !important; }
}
/* The playlist's own column (its songs, and its header) by its own width:
   the window's, or what's left beside the lyrics. */
@container isxcol (max-width: 640px) {
  .isx-talb, .isx-plhead > span:nth-child(4) { display: none; }
  .isx-trk.is-pl { grid-template-columns: 30px 42px minmax(0,1fr) 52px 32px; }
}
@container isxcol (max-width: 560px) {
  .isx-peek.is-album { padding: 16px 16px 6px; }
  .isx-peek.is-album .isx-peekhero { gap: 16px; }
  .isx-peek.is-album .isx-peekacts { gap: 8px; margin-top: 12px; }
  .isx-btnlabel { display: none; }
}
@container isxwin (max-width: 560px) {
  .isx-mini-time { display: none; }
  .isx-mini .sth-npbtn.is-toggle:not(.isx-mini-lyr) { display: none; }
}
`;
