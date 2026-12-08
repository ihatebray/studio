import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { presetById, getStoredFontId, loadGoogleFontForPreset } from '../../lib/uiFonts.js';
import { api } from '../../lib/format.js';
import { importSpotifyPlaylist } from '../playlistImport.js';
import { AnimatedGradientBg } from '../VisualEffects.jsx';
import { useSocial, signIn as socialSignIn, cancelSignIn, dismissWelcome } from '../../lib/social.js';
import { ONB_CSS } from './onboardingStyles.js';

/* =========================================================================
 *  studio — first launch
 *
 *  One idea per screen: hello, what Studio is, Spotify, your playlists, the
 *  look, friends, the optional extras, and done. Every screen does the real
 *  thing (signs in, imports, saves the setting) rather than describing it.
 *  Screens slide in the direction you're going, and each one is mounted
 *  fresh when you arrive so its entrance plays again.
 * ========================================================================= */

const SCR = ['hello', 'welcome', 'spotify', 'playlists', 'look', 'friends', 'extras', 'done'];
/* The screens that ask for something: these get the progress bar. */
const FIRST_STEP = 2;
const STEP_COUNT = 5;

/* ---- Sample covers ------------------------------------------------------
   Drawn, not real records: the look preview and the friends card need art
   before anything is in your library. */
const PALS = [['#ff9d6e', '#ffcfa8', '#3a1426'], ['#8f6bff', '#c8b4ff', '#160d38'], ['#4fd1ae', '#a8f0dc', '#06261d'], ['#ff86b4', '#ffc4d8', '#33081e'], ['#5aa9ff', '#b8dcff', '#0a1a33'], ['#ffd45a', '#fff0b8', '#2e2206'], ['#ff6a5a', '#ffb8a8', '#300d0a'], ['#9be15d', '#dff7c4', '#10240a'], ['#e86bff', '#f6c4ff', '#2a0933'], ['#5ae0ff', '#c4f4ff', '#06262e'], ['#ffa24a', '#ffd9b0', '#2e1606'], ['#7a8cff', '#cfd5ff', '#0f1433']];
const KINDS = ['sun', 'stripes', 'rings', 'waves', 'grid', 'orb', 'arch', 'split'];
const rnd = (seed) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
function coverSvg(n) {
  const p = PALS[n % PALS.length];
  const k = KINDS[(n * 5 + 3) % KINDS.length];
  const r = rnd(n * 97 + 13);
  const id = `g${n}`;
  let art = '';
  if (k === 'sun') art = `<circle cx="${40 + r() * 20}" cy="${38 + r() * 20}" r="${18 + r() * 10}" fill="${p[1]}"/><rect y="70" width="100" height="30" fill="${p[2]}" opacity=".7"/>`;
  else if (k === 'stripes') for (let i = 0; i < 7; i++) art += `<rect x="-20" y="${i * 16}" width="140" height="7" fill="${p[1]}" opacity="${0.3 + i * 0.09}" transform="rotate(-18 50 50)"/>`;
  else if (k === 'rings') for (let i = 5; i > 0; i--) art += `<circle cx="50" cy="50" r="${i * 9}" fill="none" stroke="${p[1]}" stroke-width="3" opacity="${0.25 + i * 0.13}"/>`;
  else if (k === 'waves') for (let i = 0; i < 6; i++) art += `<path d="M0 ${30 + i * 11} Q25 ${22 + i * 11} 50 ${30 + i * 11} T100 ${30 + i * 11}" stroke="${p[1]}" stroke-width="3" fill="none" opacity="${0.35 + i * 0.1}"/>`;
  else if (k === 'grid') { for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) art += `<rect x="${12 + x * 20}" y="${12 + y * 20}" width="14" height="14" rx="3" fill="${p[1]}" opacity="${r() * 0.7 + 0.2}"/>`; }
  else if (k === 'orb') art = `<defs><radialGradient id="${id}o" cx=".35" cy=".3"><stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="${p[1]}"/><stop offset="1" stop-color="${p[0]}"/></radialGradient></defs><circle cx="50" cy="55" r="30" fill="url(#${id}o)"/>`;
  else if (k === 'arch') art = `<path d="M22 100V52a28 28 0 0 1 56 0v48" fill="${p[1]}" opacity=".85"/><path d="M36 100V56a14 14 0 0 1 28 0v44" fill="${p[2]}"/>`;
  else art = `<path d="M0 0L100 100H0z" fill="${p[1]}" opacity=".8"/><circle cx="72" cy="30" r="12" fill="${p[2]}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p[0]}"/><stop offset="1" stop-color="${p[2]}"/></linearGradient></defs><rect width="100" height="100" fill="url(#${id})"/>${art}</svg>`;
}
const coverCache = new Map();
function coverUrl(n) {
  if (!coverCache.has(n)) coverCache.set(n, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(coverSvg(n))}`);
  return coverCache.get(n);
}
const hexRgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
const scaleRgb = (c, f) => c.map((v) => Math.round(v * f)).join(', ');

/* ---- The logo as three strokes -------------------------------------------
   Moving it means moving the stroke ends, so the caps stay round at every
   height (scaling a rounded bar squashes its ends). BARS is the icon as it
   ships; CHECK is the same three strokes folded into a tick. */
const BARS = [[36, 46, 36, 66], [56, 32.5, 56, 79.5], [76, 55.5, 76, 70.5]];
const CHECK = [[33, 58, 47, 72], [47, 72, 79, 40], [79, 40, 79, 40]];
function setLine(l, [x1, y1, x2, y2]) {
  l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2);
}
function Logo({ svgRef, size = 112 }) {
  return (
    <svg ref={svgRef} className="ob-logo" viewBox="0 0 112 112" style={{ width: size, height: size }} aria-hidden>
      {BARS.map((b, i) => <line key={i} x1={b[0]} y1={b[1]} x2={b[2]} y2={b[3]} />)}
    </svg>
  );
}
/* The bars moving like a level meter, for as long as `on` holds. */
function useLiveBars(svgRef, on) {
  useEffect(() => {
    const lines = svgRef.current ? [...svgRef.current.querySelectorAll('line')] : [];
    lines.forEach((l, i) => setLine(l, BARS[i]));
    if (!on || !lines.length) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const t0 = performance.now(); const sp = [1.7, 1.3, 2.1]; const ph = [0, 1.1, 2.3];
    let raf = 0;
    const f = (now) => {
      const t = (now - t0) / 1000;
      lines.forEach((l, i) => { const cx = BARS[i][0]; const h = 10 + 19 * (0.5 + 0.5 * Math.sin(t * sp[i] * Math.PI + ph[i])); setLine(l, [cx, 56 - h, cx, 56 + h]); });
      raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f);
    return () => { cancelAnimationFrame(raf); lines.forEach((l, i) => setLine(l, BARS[i])); };
  }, [svgRef, on]);
}

const Check = ({ size = 14, color = '#111', w = 3.4 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);

/* =========================================================================
 *  Screens
 * ========================================================================= */

const RAMP = ['#ffffff', '#fff1e2', '#ffd9bd', '#ffc0ae', '#ffa8b8', '#ff9ec4'];

function Hello({ onNext }) {
  const wordRef = useRef(null);
  const iconRef = useRef(null);
  const [noteGone, setNoteGone] = useState(false);
  /* Hover a letter and it hops, its neighbours a little after it. */
  const kick = (el, cls) => {
    if (!el || el.classList.contains('hop')) return;
    el.classList.remove('hop', 'hop2');
    el.classList.add('landed');
    void el.offsetWidth; // restart the animation
    el.classList.add(cls);
    el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
  };
  const hop = (i) => {
    setNoteGone(true);
    const letters = wordRef.current ? [...wordRef.current.querySelectorAll('span')] : [];
    kick(letters[i], 'hop');
    setTimeout(() => { kick(letters[i - 1], 'hop2'); kick(letters[i + 1], 'hop2'); }, 70);
  };
  const tap = () => {
    const ic = iconRef.current; if (!ic) return;
    ic.classList.remove('tap'); void ic.offsetWidth; ic.classList.add('tap');
    setTimeout(() => ic.classList.remove('tap'), 700);
  };
  return (
    <>
      <div className="ob-light" aria-hidden />
      <div className="ob-stagebox" aria-hidden>
        <div className="ob-icon intro" ref={iconRef} onMouseEnter={tap}><div className="ob-bars"><i /><i /><i /></div></div>
      </div>
      <h1 className="ob-word" aria-label="studio" ref={wordRef}>
        {'studio'.split('').map((c, i) => (
          <span key={i} aria-hidden onMouseEnter={() => hop(i)}
            style={{ '--i': i, color: RAMP[i], textShadow: `0 0 40px ${RAMP[i]}55` }}>{c}</span>
        ))}
        <i className={`ob-note${noteGone ? ' bye' : ''}`} aria-hidden>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="#fff"><path d="M5 3l14 8.2-6.1 1.3 3.6 6.6-2.6 1.4-3.6-6.6L5.6 18z" /></svg>
          Hover Me
        </i>
      </h1>
      <div className="ob-tag ob-a" style={{ '--d': '2.05s' }}>All your music, in one place that feels like yours.</div>
      <button type="button" className="ob-cta ob-a" style={{ '--d': '2.25s' }} onClick={onNext}>Get Started</button>
    </>
  );
}

const FEATS = [
  ['One Library', 'Your Spotify songs, playlists and the music on your computer, together.', ['#ffcfa8', '#ff9d6e'], <><path d="M9 18V5.5l11-2V16" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></>],
  ['Synced Lyrics', 'Lyrics that follow along word by word. Spot a mistake? Fix it.', ['#a8f0dc', '#4fd1ae'], <path d="M4 6h16M4 11h12M4 16h8" />],
  ['Colors From the Cover', 'Every song changes the app to match its cover.', ['#c8b4ff', '#8f6bff'], <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16" /></>],
  ['Friends and Listen Along', 'See what friends are playing, send them songs and listen in sync.', ['#ffc4d8', '#ff86b4'], <><circle cx="9" cy="9" r="3.2" /><circle cx="16.5" cy="10.5" r="2.5" /><path d="M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5M14.5 15.2c2.4-.4 4.6.8 5.5 3.8" /></>],
  ['New Releases', 'Follow your favorite artists and count down to their next album.', ['#fff0b8', '#ffc44a'], <path d="M12 3.6l2.6 5.3 5.8.85-4.2 4.1 1 5.75L12 16.9l-5.2 2.7 1-5.75-4.2-4.1 5.8-.85z" />],
];

function Welcome({ onNext }) {
  return (
    <>
      <h2 className="ob-a" style={{ '--d': '.05s' }}>Welcome to Studio</h2>
      <div className="ob-feats">
        {FEATS.map(([t, b, c, ic], i) => (
          <div key={t} className="ob-feat ob-a" style={{ '--d': `${0.2 + i * 0.12}s` }}>
            <div className="ob-tile" style={{ background: `linear-gradient(135deg, ${c[0]}, ${c[1]})`, '--sh': `${c[1]}55`, '--d': `${0.2 + i * 0.12}s` }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#111" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ic}</svg>
            </div>
            <div><b>{t}</b><span>{b}</span></div>
          </div>
        ))}
      </div>
      <button type="button" className="ob-cta ob-a" style={{ '--d': '.95s' }} onClick={onNext}>Continue</button>
    </>
  );
}

/* A number that counts up from zero when it first shows. */
function CountUp({ to }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!Number.isFinite(to)) return undefined;
    const t0 = performance.now(); let raf = 0;
    const f = (now) => { const k = Math.min(1, (now - t0) / 1100); setN(Math.round(to * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{n.toLocaleString('en-US')}</>;
}

function SpotifyScreen({ sp, lists, onNext, onSkip }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [helper, setHelper] = useState(null);
  const [live, setLive] = useState(false);
  const logoRef = useRef(null);
  const connected = !!sp?.connected;
  useLiveBars(logoRef, live);

  useEffect(() => { api()?.spotifyPlayerState?.().then(setHelper).catch(() => {}); }, []);
  useEffect(() => {
    if (!connected) { setLive(false); return undefined; }
    setBusy(false);
    const t = setTimeout(() => setLive(true), 700);
    return () => clearTimeout(t);
  }, [connected]);
  useEffect(() => { if (sp?.error) { setBusy(false); setErr(String(sp.error)); } }, [sp?.error]);

  const signIn = async () => {
    const a = api();
    if (!a?.spotifyPartnerSignIn) return;
    setErr(''); setBusy(true);
    const r = await a.spotifyPartnerSignIn().catch((e) => ({ ok: false, error: String(e?.message || e) }));
    if (!r?.ok) { setBusy(false); setErr(r?.error || 'Couldn’t start sign-in.'); }
  };

  const premium = /premium/i.test(String(sp?.product || ''));
  const plCount = Array.isArray(lists) ? lists.filter((x) => x.kind === 'playlist').length : null;
  const likedSub = Array.isArray(lists) ? lists.find((x) => x.kind === 'liked')?.sub : null;
  const likedCount = likedSub ? Number(String(likedSub).match(/(\d[\d,]*)/)?.[1]?.replace(/,/g, '')) : NaN;
  const name = sp?.displayName || 'Signed In';

  return (
    <>
      <div className={`ob-link${busy && !connected ? ' wait' : ''}${connected ? ' ok' : ''}`}>
        <div className="ob-app st"><Logo svgRef={logoRef} size={108} /></div>
        <div className="ob-track">
          <span className="ob-pk" /><span className="ob-pk" /><span className="ob-fill" />
          <span className="ob-knot"><Check size={18} color="#06210f" w={3.2} /></span>
        </div>
        <div className="ob-app sp">
          <svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="#06210f" strokeWidth="2.3" strokeLinecap="round"><path d="M5.5 9.2c4.2-1.5 9-1 12.8 1.1" /><path d="M6.6 12.8c3.4-1 7-.7 10 .9" /><path d="M7.6 16.2c2.6-.7 5.1-.5 7.3.7" /></svg>
        </div>
      </div>
      <h2 className="ob-a" style={{ '--d': '.35s' }}>Connect Spotify</h2>
      <p className="ob-sub ob-a" style={{ '--d': '.45s' }}>Studio uses your Spotify account to play songs and fill in My Spotify, artist pages and search. Playing songs needs Premium.</p>
      <div className="ob-a" style={{ '--d': '.6s', display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: 26 }}>
        {connected ? (
          <>
            <div className="ob-acct">
              <div className={`me${plCount != null ? ' split' : ''}`}>
                <i>{(name[0] || 'S').toUpperCase()}</i>
                <div><b>{name}</b><small>{sp.product ? `Spotify ${sp.product.charAt(0).toUpperCase()}${sp.product.slice(1)}` : 'Spotify'}</small></div>
              </div>
              {Number.isFinite(likedCount) ? <div className="ob-stat"><b><CountUp to={likedCount} /></b><small>Liked Songs</small></div> : null}
              {plCount != null ? <div className="ob-stat"><b><CountUp to={plCount} /></b><small>{plCount === 1 ? 'Playlist' : 'Playlists'}</small></div> : null}
            </div>
            {sp.product && !premium ? <div className="ob-hint">Songs play once you’re on Premium. Everything else works now.</div> : null}
            <button type="button" className="ob-cta" style={{ animation: 'obRise .6s var(--ob-spring) .5s both' }} onClick={onNext}>Continue</button>
          </>
        ) : (
          <>
            <button type="button" className="ob-btn g" onClick={signIn} disabled={busy || !api()?.spotifyPartnerSignIn}>
              {busy ? <><span className="ob-spin" />Waiting for Spotify…</> : 'Sign In with Spotify'}
            </button>
            {busy ? <div className="ob-hint">Finish in the browser tab that opened, then come back here.</div> : null}
            <button type="button" className="ob-ghost" onClick={onSkip}>Not Now</button>
          </>
        )}
        {err && !connected ? <div className="ob-err" role="status">{err}</div> : null}
        {helper && helper.installed === false ? (
          <div className="ob-hint">The playback helper isn’t built yet. In the Studio folder, run npm run setup:spotify, then restart Studio. Everything else works without it.</div>
        ) : null}
      </div>
    </>
  );
}

function PlaylistsScreen({ lists, listsErr, onNext, onCreatePlaylist, onAddTracksToPlaylist, onImported }) {
  const [sel, setSel] = useState(() => new Set());
  const [phase, setPhase] = useState('pick'); // pick | adding | done
  const [status, setStatus] = useState({});
  const [made, setMade] = useState(0);
  const gridRef = useRef(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const toggle = (id) => {
    if (phase !== 'pick') return;
    setSel((s0) => { const s1 = new Set(s0); if (s1.has(id)) s1.delete(id); else s1.add(id); return s1; });
  };

  const add = async () => {
    const a = api();
    const picked = (lists || []).filter((x) => sel.has(x.id));
    if (!picked.length) return;
    setPhase('adding');
    let n = 0;
    const added = new Set();
    for (const item of picked) {
      try {
        const say = (text, kind = '') => setStatus((m) => ({ ...m, [item.id]: { text, kind } }));
        if (await importSpotifyPlaylist(a, item, { onCreatePlaylist, onAddTracksToPlaylist, say })) { n += 1; added.add(item.id); }
      } catch (e) {
        setStatus((m) => ({ ...m, [item.id]: { text: 'Failed', kind: 'bad' } }));
        console.warn('[setup] playlist import failed:', item.name, e);
      }
    }
    onImported?.();
    setMade(n);
    /* The ones you picked gather in the middle, the rest fade away. */
    const g = gridRef.current;
    if (g && n) {
      const gr = g.getBoundingClientRect();
      g.querySelectorAll('.ob-pl').forEach((b) => {
        const id = b.dataset.id;
        if (added.has(id)) {
          const r = b.getBoundingClientRect();
          const dx = (gr.left + gr.width / 2) - (r.left + r.width / 2);
          const dy = (gr.top + Math.min(gr.height, 200) / 2) - (r.top + r.height / 2);
          b.style.animation = 'none';
          b.style.transition = 'transform .7s cubic-bezier(.22,1,.36,1)';
          b.style.transform = `translate(${dx}px, ${dy}px) rotate(${((Number(b.dataset.i) % 3) - 1) * 6}deg) scale(.8)`;
        } else b.classList.add('gone');
      });
    }
    setPhase('done');
    if (n) timer.current = setTimeout(onNext, 1700);
  };

  const loading = lists === null;
  const shown = loading ? Array.from({ length: 8 }, (_, i) => ({ id: `ph${i}`, ph: true })) : lists;
  const count = sel.size;
  return (
    <>
      <h2 className="ob-a" style={{ '--d': '.05s' }}>Bring your playlists</h2>
      <p className="ob-sub ob-a" style={{ '--d': '.15s' }}>Choose which playlists to bring over. Each one keeps its name, cover and songs, and plays through your Spotify account.</p>
      {listsErr ? <div className="ob-err">{listsErr}</div> : null}
      {!loading && !listsErr && !lists.length ? <div className="ob-hint">There are no playlists on this Spotify account yet.</div> : null}
      {shown.length ? (
        <div className="ob-grid" ref={gridRef}>
          {shown.map((x, i) => {
            const st = status[x.id];
            return (
              <button key={x.id} type="button" data-id={x.id} data-i={i} style={{ '--i': Math.min(i, 12) }}
                className={`ob-pl${x.ph ? ' ph' : ''}${sel.has(x.id) ? ' sel' : ''}`}
                onClick={() => !x.ph && toggle(x.id)} aria-pressed={sel.has(x.id)} disabled={x.ph}>
                <span className="ob-cv">{x.image ? <img src={x.image} alt="" draggable={false} /> : null}</span>
                <span className="ob-tick"><Check /></span>
                {st ? <span className={`ob-plst ${st.kind}`}>{st.text}</span> : null}
                <b>{x.ph ? ' ' : x.name}</b>
                <small>{x.ph ? ' ' : x.sub}</small>
              </button>
            );
          })}
        </div>
      ) : null}
      {phase === 'done' ? (
        made ? (
          <div className="ob-done-msg"><Check size={22} color="#1ed760" w={3} />Added {made} {made === 1 ? 'Playlist' : 'Playlists'}</div>
        ) : (
          <>
            <div className="ob-err">Nothing could be added this time. You can try again later from My Spotify.</div>
            <button type="button" className="ob-cta" onClick={onNext}>Continue</button>
          </>
        )
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <button type="button" className="ob-cta ob-a" style={{ '--d': '.7s' }} disabled={!count || phase === 'adding'} onClick={add}>
            {phase === 'adding' ? 'Adding…' : count ? `Add ${count} ${count === 1 ? 'Playlist' : 'Playlists'}` : 'Choose a Playlist'}
          </button>
          {/* Stays in the layout while adding, so the grid doesn't jump. */}
          <button type="button" className="ob-ghost ob-a" style={{ '--d': '.8s', visibility: phase === 'pick' ? 'visible' : 'hidden' }} onClick={onNext} tabIndex={phase === 'pick' ? 0 : -1}>Not Now</button>
        </div>
      )}
    </>
  );
}

/* ---- Make it yours ---- */
const LOOKS = [
  ['cover', 'Cover Colors', 'The whole app takes on the color of the album playing, and changes with every song.'],
  ['dark', 'Dark', 'Black and gray everywhere, whatever is playing. Calm, and easy on the eyes at night.'],
  ['immerse', 'Immerse', 'A slow, moving gradient made from the cover sits behind the whole app while you listen.'],
];
/* The songs the background cycles through: a sample cover and its color. */
const BGP = [4, 3, 2, 1, 0];

function readLook() {
  try {
    const t = JSON.parse(localStorage.getItem('studio:theme') || '{}');
    if (t.darkMode) return 'dark';
    if (localStorage.getItem('studio:npAnimatedBg') === '1') return 'immerse';
  } catch { /* first launch */ }
  return 'cover';
}
/* The same settings Settings and the menu change: Dark Mode in the theme,
   Immerse in its own key. Cover Colors is the cover's color everywhere it
   can go: white accent, the Now Playing bar, the side panel matching the
   bar, library pages and album and playlist pages, with the color strip
   left to the bar's menu. */
function saveLook(look) {
  try {
    const t = JSON.parse(localStorage.getItem('studio:theme') || '{}');
    t.darkMode = look === 'dark';
    if (look === 'cover') {
      Object.assign(t, { barSurface: 'cover', colourStripHover: false, panelSurface: 'bar', pageSurface: 'coverFull', detailMode: 'cover' });
      localStorage.setItem('studio:accentMode', 'white');
    } else if (t.pageSurface !== 'colour') t.pageSurface = 'coverFull';
    localStorage.setItem('studio:theme', JSON.stringify(t));
    localStorage.setItem('studio:npAnimatedBg', look === 'immerse' ? '1' : '0');
  } catch { /* storage unavailable: Settings still has it */ }
}

function LookScreen({ onNext }) {
  const [look, setLook] = useState(readLook);
  const [bgi, setBgi] = useState(0);
  const [swap, setSwap] = useState(0);
  useEffect(() => {
    if (look === 'dark') return undefined;
    const t = setInterval(() => setBgi((i) => (i + 1) % BGP.length), 4200);
    return () => clearInterval(t);
  }, [look]);
  const n = BGP[bgi];
  const p = PALS[n % PALS.length];
  const acc = hexRgb(p[0]);
  const pick = (v) => { if (v === look) return; setLook(v); saveLook(v); setSwap((k) => k + 1); };
  useEffect(() => { saveLook(look); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const desc = LOOKS.find((x) => x[0] === look)[2];
  const coverBg = `color-mix(in srgb, ${p[0]} 46%, #0b0b0e)`;
  return (
    <>
      <div className={`ob-lbg ${look}`} aria-hidden>
        <i className="t-cover" style={{ backgroundColor: coverBg }} />
        <i className="t-imm">
          {look === 'immerse' ? (
            <AnimatedGradientBg field accent={scaleRgb(acc, 1)} mid={scaleRgb(acc, 0.72)} wash={scaleRgb(acc, 0.42)}
              coverUrl={coverUrl(n)} isPlaying vignette={false} />
          ) : null}
          <span className="scrim" />
        </i>
      </div>
      <h2 className="ob-a" style={{ '--d': '.05s' }}>Make it yours</h2>
      <p className="ob-sub ob-a" style={{ '--d': '.15s' }}>Pick a look. The window shows you how it feels.</p>
      <div className="ob-dock" role="radiogroup" aria-label="Look" style={{ '--la': p[0] }}>
        {LOOKS.map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={look === id} className={`ob-th${look === id ? ' on' : ''}`} onClick={() => pick(id)}>
            <i className={id === 'cover' ? 't-c' : id === 'dark' ? 't-d' : 't-i'} style={id === 'cover' ? { backgroundColor: coverBg } : undefined} />
            <b>{label}</b>
          </button>
        ))}
      </div>
      <p key={swap} className={`ob-desc${swap ? ' swap' : ' ob-a'}`} style={swap ? undefined : { '--d': '.45s' }}>{desc}</p>
      <p className="ob-more ob-a" style={{ '--d': '.6s' }}>More options are located in Settings.</p>
      <button type="button" className="ob-cta" onClick={onNext}>Continue</button>
    </>
  );
}

/* ---- Friends ---- */
const FR = [
  ['Lex', '#ffc4d8', 'Change (In the House of Flies)', 'Deftones', 11, true],
  ['Jaime', '#a8f0dc', 'Listening along with you', '', 12, false],
  ['Connor', '#c8b4ff', 'Online', '', null, false],
  ['Dusty', '#fff0b8', 'Away', '', null, false],
];
const DiscordMark = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="#fff" aria-hidden><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.5 0L8.6 3a19.7 19.7 0 0 0-4.9 1.4C.5 9 -.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3c.5-.6.9-1.3 1.2-2a13 13 0 0 1-1.9-.9l.4-.3a14.2 14.2 0 0 0 12.1 0l.4.3c-.6.4-1.2.7-1.9.9.4.7.8 1.4 1.2 2a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.5-13.7zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z" /></svg>
);

function FriendsScreen({ discord, onNext }) {
  const s = useSocial();
  const card = s.self?.card || null;
  const signing = s.status === 'signing';
  const name = card?.name || 'You';
  const skip = () => { if (signing) cancelSignIn(); onNext(); };
  /* Signing in here does what the welcome after a sign-in does (showing
     what you play on Discord starts on, and the switch below turns it off),
     so that welcome isn't shown again once setup ends. */
  const signIn = async () => {
    const r = await socialSignIn();
    if (!r?.ok) return;
    dismissWelcome();
    if (discord && !discord.enabled) discord.onSetEnabled?.(true);
  };
  return (
    <>
      <h2 className="ob-a" style={{ '--d': '.05s' }}>Listen with friends</h2>
      <p className="ob-sub ob-a" style={{ '--d': '.15s' }}>Sign in with Discord to make a profile, add friends, send each other songs and use Listen Along.</p>
      <div className="ob-fr">
        <div className="ob-pcard">
          <div className="ob-banner">{card?.banner ? <img src={card.banner} alt="" draggable={false} /> : null}</div>
          <div className="ob-pbody">
            <div className="ob-av" key={card ? 'me' : 'sample'}>
              {card?.avatar ? <img src={card.avatar} alt="" draggable={false} /> : (name[0] || 'Y').toUpperCase()}
            </div>
            <div className="ob-pname">{name}</div>
            <div className="ob-phandle">@{card?.handle || 'yourname'}</div>
            <div className="ob-pstat">{card ? 'Online' : 'Your Profile'}</div>
            <div className="ob-now">
              <img src={coverUrl(11)} alt="" draggable={false} />
              <div><b>Fragile at the Hinges</b><small><span className="ob-eq"><i /><i /><i /></span>Playing Now</small></div>
            </div>
          </div>
        </div>
        <div className="ob-flist" aria-hidden>
          {FR.map(([n, c, l, a, cv, eq], i) => (
            <div key={n} className="ob-frow" style={{ '--i': i }}>
              <div className="ob-fav" style={{ background: c }}>{n[0]}</div>
              <div style={{ minWidth: 0 }}>
                <b>{n}</b>
                <small>{eq ? <span className="ob-eq"><i /><i /><i /></span> : null}<em>{l}{a ? ` · ${a}` : ''}</em></small>
              </div>
              {cv != null ? <img className="ob-song" src={coverUrl(cv)} alt="" draggable={false} /> : null}
            </div>
          ))}
        </div>
      </div>
      <div className="ob-dcbox">
        {card ? (
          <>
            {discord ? (
              <button type="button" className="ob-toggle" onClick={() => discord.onSetEnabled?.(!discord.enabled)} aria-pressed={!!discord.enabled}>
                <div><b>Share What I’m Playing on Discord</b><small>Shows the song and its cover on your Discord profile.</small></div>
                <span className={`ob-sw${discord.enabled ? '' : ' off'}`} aria-hidden />
              </button>
            ) : null}
            <button type="button" className="ob-cta" style={{ animation: 'obRise .6s var(--ob-spring) .15s both' }} onClick={onNext}>Continue</button>
          </>
        ) : (
          <>
            <button type="button" className="ob-btn d ob-a" style={{ '--d': '1.2s' }} onClick={signIn} disabled={signing}>
              {signing ? <><span className="ob-spin" />Waiting for Discord…</> : <><DiscordMark />Sign In with Discord</>}
            </button>
            {signing ? <div className="ob-hint">Finish in the browser tab that opened, then come back here.</div> : null}
            {s.error ? <div className="ob-err" role="status">{s.error}</div> : null}
            <button type="button" className="ob-ghost ob-a" style={{ '--d': '1.3s' }} onClick={skip}>Not Now</button>
          </>
        )}
      </div>
    </>
  );
}

/* ---- Extras ---- */
const XS = [
  { id: 'slsk', title: 'Soulseek', sub: 'Find rare songs, often in higher quality.', color: '#4fd1ae', fields: ['Username', 'Password'],
    icon: <><path d="M12 3v12" /><path d="M7 10l5 5 5-5" /><path d="M5 20h14" /></> },
  { id: 'keys', title: 'Backup Search', sub: 'A free Spotify developer app that keeps search working when Spotify is busy.', color: '#8f6bff', fields: ['Client ID', 'Client Secret'],
    icon: <><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></> },
  { id: 'twitch', title: 'Twitch Requests', sub: 'Let viewers request songs from your chat with !sr.', color: '#a970ff', fields: ['Channel'],
    icon: <><path d="M5 5h14v9l-4 4h-4l-3 3v-3H5z" /><path d="M11 9v3M15 9v3" /></> },
];

function readTwitch() {
  try { const t = JSON.parse(localStorage.getItem('studio:theme') || '{}'); return !!(t.streamerMode && String(t.twitchChannel || '').trim()); } catch { return false; }
}

function Extra({ x, done, onDone, delay }) {
  const [open, setOpen] = useState(false);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const two = x.fields.length > 1;
  const ready = !!a.trim() && (!two || !!b);

  const save = async () => {
    if (!ready || busy) return;
    const ea = api();
    setBusy(true); setErr('');
    try {
      if (x.id === 'slsk') {
        const r = await ea?.soulseekSetCredentials?.({ username: a.trim(), password: b });
        if (r?.ok === false) throw new Error(r.error || 'Couldn’t save that login.');
        const t = await ea?.soulseekTest?.();
        if (!t?.ok) throw new Error(t?.error || 'Saved, but Soulseek didn’t accept that login. Try another username.');
      } else if (x.id === 'keys') {
        const r = await ea?.spotifySetCredentials?.({ clientId: a.trim(), clientSecret: b.trim() });
        if (!r?.ok) throw new Error(r?.error || 'Couldn’t save those keys.');
      } else {
        const t = JSON.parse(localStorage.getItem('studio:theme') || '{}');
        t.streamerMode = true;
        t.twitchChannel = a.trim().replace(/^#/, '');
        localStorage.setItem('studio:theme', JSON.stringify(t));
      }
      setOpen(false);
      onDone();
    } catch (e) {
      setErr(String(e?.message || e));
    }
    setBusy(false);
  };

  return (
    <div className="ob-x ob-a" style={{ '--d': delay }}>
      <div className="ob-xh">
        <div className="ob-tile" style={{ background: x.color, '--sh': `${x.color}44` }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#111" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">{x.icon}</svg>
        </div>
        <div style={{ minWidth: 0 }}><b>{x.title}</b><small>{x.sub}</small></div>
        <button type="button" className={`ob-xb${done ? ' ok' : ''}`} onClick={() => { setOpen((v) => !v); setErr(''); }} tabIndex={done ? -1 : 0}>
          {done ? 'Connected' : open ? 'Cancel' : 'Set Up'}
        </button>
      </div>
      {open && !done ? (
        <>
          <form className={`ob-xf${two ? '' : ' one'}`} onSubmit={(e) => { e.preventDefault(); save(); }}>
            <input value={a} onChange={(e) => setA(e.target.value)} placeholder={x.fields[0]} aria-label={x.fields[0]} spellCheck={false} autoFocus />
            {two ? <input value={b} onChange={(e) => setB(e.target.value)} type="password" placeholder={x.fields[1]} aria-label={x.fields[1]} spellCheck={false} /> : null}
            <button type="submit" disabled={!ready || busy}>{busy ? <span className="ob-spin" style={{ width: 13, height: 13 }} /> : null}Save</button>
          </form>
          {err ? <div className="ob-xerr" role="status">{err}</div> : null}
        </>
      ) : null}
    </div>
  );
}

function ExtrasScreen({ onNext, onKeysSaved }) {
  const [done, setDone] = useState({ slsk: false, keys: false, twitch: readTwitch() });
  useEffect(() => {
    const a = api();
    a?.soulseekGetCredsState?.().then((st) => setDone((d) => ({ ...d, slsk: !!st?.configured }))).catch(() => {});
    a?.spotifyGetCredsState?.().then((st) => setDone((d) => ({ ...d, keys: !!st?.configured }))).catch(() => {});
  }, []);
  return (
    <>
      <h2 className="ob-a" style={{ '--d': '.05s' }}>A few extras</h2>
      <p className="ob-sub ob-a" style={{ '--d': '.15s' }}>All optional, and nothing breaks without them. You can set them up any time in Settings under Connections.</p>
      <div className="ob-xl">
        {XS.map((x, i) => <Extra key={x.id} x={x} done={done[x.id]} delay={`${0.25 + i * 0.1}s`} onDone={() => { setDone((d) => ({ ...d, [x.id]: true })); if (x.id === 'keys') onKeysSaved?.(); }} />)}
      </div>
      <button type="button" className="ob-cta ob-a" style={{ '--d': '.7s', marginTop: 28 }} onClick={onNext}>Continue</button>
    </>
  );
}

/* ---- All set ---- */
const backOut = (t) => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
function DoneScreen({ onStart }) {
  const logoRef = useRef(null);
  const run = useRef(0);
  const lastPlay = useRef(0);
  /* The logo's bars fold into a tick and back. */
  const play = useCallback(() => {
    const lines = logoRef.current ? [...logoRef.current.querySelectorAll('line')] : [];
    if (!lines.length) return;
    const id = ++run.current;
    lastPlay.current = Date.now();
    const draw = (g, third) => { lines.forEach((l, i) => setLine(l, g[i])); lines[2].style.opacity = third; };
    const morph = (from, to, ms, fadeOut) => new Promise((res) => {
      const t0 = performance.now();
      const f = (now) => {
        if (id !== run.current) { res(false); return; }
        const k = Math.min(1, (now - t0) / ms); const e = backOut(k);
        draw(from.map((a, i) => a.map((v, j) => v + (to[i][j] - v) * e)), fadeOut ? 1 - k : k);
        if (k < 1) requestAnimationFrame(f); else res(true);
      };
      requestAnimationFrame(f);
    });
    (async () => {
      if (!(await morph(BARS, CHECK, 520, true))) return;
      await new Promise((r) => setTimeout(r, 1500));
      if (id === run.current) await morph(CHECK, BARS, 520, false);
    })();
  }, []);
  useEffect(() => {
    const t = setTimeout(play, 850);
    return () => { clearTimeout(t); run.current += 1; };
  }, [play]);
  return (
    <>
      <div className="ob-light" aria-hidden />
      <div className="ob-yay">
        <div className="ob-icon" onMouseEnter={() => { if (Date.now() - lastPlay.current > 2600) play(); }}><Logo svgRef={logoRef} /></div>
      </div>
      <h2 className="ob-a" style={{ '--d': '.45s' }}>You’re all set</h2>
      <p className="ob-sub ob-a" style={{ '--d': '.55s' }}>Anything you skipped is waiting in Settings.</p>
      <button type="button" className="ob-cta ob-a" style={{ '--d': '.7s' }} onClick={onStart}>Start Listening</button>
    </>
  );
}

/* =========================================================================
 *  The flow
 * ========================================================================= */

export default function Onboarding({ onComplete, onSpotifyCredsSaved, onCreatePlaylist, onAddTracksToPlaylist, onImported, discord = null }) {
  const [idx, setIdx] = useState(0);
  const [leaving, setLeaving] = useState(null); // { i, rev }
  const [rev, setRev] = useState(false);
  const [closing, setClosing] = useState(false);
  const leaveT = useRef(0);
  useEffect(() => () => clearTimeout(leaveT.current), []);

  /* Onboarding runs before the rest of the app mounts, so it sets the
     stored font itself rather than waiting on App's font effect. */
  const fontStack = useMemo(() => {
    const preset = presetById(getStoredFontId());
    try { loadGoogleFontForPreset(preset); } catch { /* offline: the stack falls back */ }
    return preset.stack;
  }, []);

  /* The Spotify sign-in, followed for the whole flow: it decides whether
     the playlists screen has anything to show. */
  const [sp, setSp] = useState(null);
  useEffect(() => {
    const a = api();
    if (!a?.spotifyPartnerState) { setSp({ connected: false }); return undefined; }
    a.spotifyPartnerState().then((s) => setSp(s || { connected: false })).catch(() => setSp({ connected: false }));
    return a.onSpotifyPartnerChanged?.((next) => setSp(next || { connected: false }));
  }, []);
  const connected = !!sp?.connected;
  const [lists, setLists] = useState(null);
  const [listsErr, setListsErr] = useState('');
  useEffect(() => {
    if (!connected) return undefined;
    let live = true;
    api()?.spotifyFeedMyPlaylists?.().then((r) => {
      if (!live) return;
      if (r?.ok) { setLists(r.data || []); setListsErr(''); } else { setLists([]); setListsErr(r?.error || 'Couldn’t load your playlists.'); }
    }).catch(() => { if (live) { setLists([]); setListsErr('Couldn’t load your playlists.'); } });
    return () => { live = false; };
  }, [connected]);

  const idxRef = useRef(0);
  const go = useCallback((n) => {
    const cur = idxRef.current;
    if (n === cur || n < 0 || n >= SCR.length) return;
    const r = n < cur;
    idxRef.current = n;
    clearTimeout(leaveT.current);
    setLeaving({ i: cur, rev: r });
    setRev(r);
    setIdx(n);
    leaveT.current = setTimeout(() => setLeaving(null), 400);
  }, []);
  /* Without Spotify there are no playlists to bring, so that screen is
     stepped over both ways. */
  const step = useCallback((dir) => {
    let n = idx + dir;
    if (SCR[n] === 'playlists' && !connected) n += dir;
    go(n);
  }, [idx, connected, go]);
  const next = useCallback(() => step(1), [step]);
  const back = useCallback(() => step(-1), [step]);

  const finish = useCallback(() => {
    if (closing) return;
    setClosing(true);
    setTimeout(() => onComplete?.({ section: connected ? 'sp-home' : 'library' }), 450);
  }, [closing, connected, onComplete]);

  const render = (name) => {
    switch (name) {
      case 'hello': return <Hello onNext={next} />;
      case 'welcome': return <Welcome onNext={next} />;
      case 'spotify': return <SpotifyScreen sp={sp} lists={lists} onNext={next} onSkip={next} />;
      case 'playlists': return <PlaylistsScreen lists={lists} listsErr={listsErr} onNext={next} onCreatePlaylist={onCreatePlaylist} onAddTracksToPlaylist={onAddTracksToPlaylist} onImported={onImported} />;
      case 'look': return <LookScreen onNext={next} />;
      case 'friends': return <FriendsScreen discord={discord} onNext={next} />;
      case 'extras': return <ExtrasScreen onNext={next} onKeysSaved={onSpotifyCredsSaved} />;
      default: return <DoneScreen onStart={finish} />;
    }
  };

  const inSteps = idx >= FIRST_STEP && idx < FIRST_STEP + STEP_COUNT;
  return (
    <div className={`ob${closing ? ' is-leaving' : ''}`} style={{ fontFamily: fontStack }}>
      <style>{ONB_CSS}</style>
      {/* Frameless window: the strip along the top is what you drag it by. */}
      <div className="ob-drag" aria-hidden />
      <button type="button" className={`ob-back${idx > 0 && idx < SCR.length - 1 ? ' show' : ''}`} onClick={back} aria-label="Back">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
      </button>
      <div className={`ob-prog${inSteps ? ' show' : ''}`} aria-hidden>
        {Array.from({ length: STEP_COUNT }, (_, i) => <span key={i} className={i <= idx - FIRST_STEP ? 'done' : ''} />)}
      </div>
      {SCR.map((name, i) => {
        const isLeaving = leaving && leaving.i === i && i !== idx;
        if (i !== idx && !isLeaving) return null;
        const cls = isLeaving ? `out${leaving.rev ? ' rev' : ''}` : (rev ? 'rev' : '');
        return (
          <section key={name} className={`ob-scr ${name} ${cls}`} aria-hidden={isLeaving || undefined}>
            {render(name)}
          </section>
        );
      })}
    </div>
  );
}
