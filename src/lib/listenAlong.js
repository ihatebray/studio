/* =========================================================================
 *  studio — listen along: the session, as this app sees it
 *
 *  One session at a time, kept outside React so App (which plays) and the
 *  panel (which shows it) read the same thing. The relay (relay/) owns the
 *  queue and the timeline; this keeps a copy, sends what you do, and knows
 *  what time it is on the relay's clock, which is what "in sync" is measured
 *  against.
 *
 *  The timeline is one anchor: song `now` is at `pos` ms at relay time `at`.
 *  expectedMs() turns that into where the song should be this instant.
 * ========================================================================= */

import { useEffect, useState } from 'react';
import { LISTEN_RELAY_URL } from '../listenRelay.js';
import { spotifyIdOf } from './spotifyMediaElement.js';
import { songKey } from './instantSearch.js';

const ID_KEY = 'studio:listenId';
const NAME_KEY = 'studio:listenName';

const api = () => (typeof window !== 'undefined' ? window.electronAPI : null);

function relayUrl() {
  try { return (localStorage.getItem('studio:relayUrl') || LISTEN_RELAY_URL || '').replace(/\/+$/, ''); } catch { return LISTEN_RELAY_URL; }
}
/* Listen Along is off while it gets a new design: no button in the bar, no
   joining from a friend's card, and nothing here starts a session. Turn it
   back on with this one switch. */
export const LISTEN_ALONG = false;
export function listenAvailable() { return LISTEN_ALONG && !!relayUrl(); }

function myId() {
  try {
    let v = localStorage.getItem(ID_KEY);
    if (!v) {
      v = `c${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem(ID_KEY, v);
    }
    return v;
  } catch { return `c${Math.random().toString(36).slice(2, 12)}`; }
}
/* Sessions you've been in, for one-click rejoining while they're live. */
const RECENT_KEY = 'studio:listenRecent';
export function recentSessions() {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return (Array.isArray(v) ? v : []).filter((r) => r?.code && Date.now() - (r.at || 0) < 12 * 3600_000);
  } catch { return []; }
}
function rememberSession(code, host) {
  if (!code) return;
  try {
    const list = [{ code, host: host || '', at: Date.now() }, ...recentSessions().filter((r) => r.code !== code)].slice(0, 5);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch { /* ignore */ }
}
/** Is a session still going: { ok, listeners, title, host } or null. */
export async function checkSession(code) {
  if (!relayUrl() || !code) return null;
  try {
    const r = await fetch(`${relayUrl()}/api/session/${code}`, { cache: 'no-store' });
    const j = await r.json();
    return j?.ok ? j : null;
  } catch { return null; }
}

export function savedName() { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } }
export function saveName(n) { try { localStorage.setItem(NAME_KEY, String(n || '').trim().slice(0, 40)); } catch { /* ignore */ } }

/** "K7M-4QX", "k7m4qx", or any invite link → "K7M-4QX". */
export function parseInvite(text) {
  const s = String(text || '').trim();
  const link = /(?:studio:\/\/join\/|\/join\/)([A-Za-z0-9]{3}-?[A-Za-z0-9]{3})\b/.exec(s);
  const raw = link ? link[1] : (/^[A-Za-z0-9]{3}-?[A-Za-z0-9]{3}$/.test(s) ? s : '');
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 6 ? `${c.slice(0, 3)}-${c.slice(3)}` : '';
}

/* ---------------------------------------------------------------- store */

const store = {
  status: 'idle',      // idle | connecting | live | reconnecting | ended | error
  code: '',
  me: myId(),
  session: null,       // the relay's view: members, queue, now, next, settings…
  error: '',
  reactions: [],       // recent { id, name, emoji }
  local: { playable: true }, // can this app play the session's song
  seedPending: false,  // a session just started: your music goes into it
  chat: [],            // messages and what happened, oldest first
  unread: 0,           // chat lines since the panel's chat was last looked at
};
let chatOpen = false;
/** The panel says when its chat is showing, so lines there aren't unread. */
export function setChatOpen(open) {
  chatOpen = !!open;
  if (chatOpen && store.unread) set({ unread: 0 });
}
const subs = new Set();
function emit() { for (const fn of subs) { try { fn(store); } catch { /* ignore */ } } }
function set(patch) { Object.assign(store, patch); emit(); }

export function listenState() { return store; }
export function setLocalStatus(local) {
  if (local.playable === store.local.playable) return;
  set({ local: { ...store.local, ...local } });
}
/* How far this app is from the session's timeline right now, ms (+ ahead).
   Read on demand by the panel; changes too often to be worth an emit. */
let syncOffset = null;
export function setSyncOffset(v) { syncOffset = v; }
export function syncOffsetMs() { return syncOffset; }
export function onListen(fn) { subs.add(fn); return () => subs.delete(fn); }
export function useListen() {
  const [, bump] = useState(0);
  useEffect(() => onListen(() => bump((n) => n + 1)), []);
  return store;
}
export const inSession = () => store.status === 'live' || store.status === 'reconnecting';
export const isHost = () => !!store.session && store.session.hostId === store.me;
export function can(what) {
  const s = store.session;
  if (!s) return false;
  if (s.hostId === store.me) return true;
  return s.settings?.[what] !== 'host';
}

/* ---------------------------------------------------------------- clock */

/* Relay time = our Date.now() + offset. Measured against /api/time: of a
   batch of round trips the quickest says the most (the least time for the
   network to be lopsided), so that one's offset is taken. */
let offset = 0;
let offsetKnown = false;
let rtt = 150;
const samples = [];
let clockTimer = null;

async function sample() {
  const t0 = Date.now();
  const r = await fetch(`${relayUrl()}/api/time`, { cache: 'no-store' });
  const { t } = await r.json();
  const t1 = Date.now();
  return { rtt: t1 - t0, offset: t - (t0 + t1) / 2, at: t1 };
}

async function measureClock(n = 6) {
  for (let i = 0; i < n; i += 1) {
    try {
      const s = await sample();
      samples.push(s);
    } catch { /* a dropped one doesn't matter */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  // The last few minutes' worth: the network changes, and so can the clock.
  while (samples.length > 24) samples.shift();
  if (!samples.length) return;
  const best = [...samples].sort((a, b) => a.rtt - b.rtt).slice(0, 3);
  offset = best.reduce((x, s) => x + s.offset, 0) / best.length;
  const rtts = samples.map((s) => s.rtt).sort((a, b) => a - b);
  rtt = rtts[Math.floor(rtts.length / 2)];
  offsetKnown = true;
  sendRaw({ t: 'rtt', ms: rtt });
}

export function serverNow() { return Date.now() + offset; }
export function clockReady() { return offsetKnown; }

/** Where the session's song should be right now, ms (null: nothing playing). */
export function expectedMs(now = store.session?.now, t = serverNow()) {
  if (!now) return null;
  const p = now.playing && t >= now.at ? now.pos + (t - now.at) : now.pos;
  const d = now.song?.durationMs || Infinity;
  return Math.max(0, Math.min(d, p));
}

/* ------------------------------------------------------------- network */

let ws = null;
let wantCode = '';
let wantName = '';
let retries = 0;
let retryTimer = null;

function sendRaw(msg) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(msg)); return true; } catch { /* closing */ }
  }
  return false;
}

function connect() {
  clearTimeout(retryTimer);
  const base = relayUrl().replace(/^http/, 'ws');
  const url = `${base}/ws/${wantCode}?cid=${encodeURIComponent(store.me)}&name=${encodeURIComponent(wantName)}`;
  let sock;
  try { sock = new WebSocket(url); } catch (e) { set({ status: 'error', error: String(e?.message || e) }); return; }
  ws = sock;
  let welcomed = false;
  sock.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t === 'chat' && m.msg) {
      const mine = m.msg.cid === store.me;
      set({ chat: [...store.chat.slice(-119), m.msg], unread: chatOpen || mine || m.msg.kind ? store.unread : store.unread + 1 });
      return;
    }
    if (m.t === 'welcome' || m.t === 'state') {
      if (m.t === 'welcome') {
        welcomed = true;
        retries = 0;
        if (Array.isArray(m.state?.chat)) set({ chat: m.state.chat });
      }
      set({ status: 'live', code: wantCode, session: m.state, error: '', ...(m.state?.now ? { seedPending: false } : null) });
      if (m.t === 'welcome') {
        const h = (m.state?.members || []).find((x) => x.cid === m.state.hostId);
        rememberSession(wantCode, h && h.cid !== store.me ? h.name : '');
      }
    } else if (m.t === 'ended') {
      finish('ended', 'The session has ended.');
    } else if (m.t === 'kicked') {
      finish('ended', 'You were removed from the session.');
    } else if (m.t === 'denied') {
      const what = { control: 'Only the host can pause or seek in this session.', skip: 'Only the host can skip in this session.', add: 'Only the host can add songs in this session.', remove: 'You can only remove songs you added.', full: 'The queue is full.' }[m.what];
      if (what) set({ error: what });
    } else if (m.t === 'react') {
      const r = { id: `${m.at}-${m.cid}`, name: m.name, emoji: m.emoji };
      set({ reactions: [...store.reactions.slice(-6), r] });
      setTimeout(() => set({ reactions: store.reactions.filter((x) => x.id !== r.id) }), 4000);
    }
  };
  sock.onclose = (ev) => {
    if (ws !== sock) return;
    ws = null;
    if (!wantCode) return;
    if (ev.code === 4001) { finish('ended', 'The session has ended.'); return; }
    if (ev.code === 4002) { finish('ended', 'You were removed from the session.'); return; }
    if (ev.code === 4000) return; // replaced by a newer connection from this app
    if (!welcomed && retries === 0 && store.status === 'connecting') {
      finish('error', 'Couldn’t join. Check the code, or the session may have ended.');
      return;
    }
    // Dropped: keep the session on screen and keep trying.
    retries += 1;
    set({ status: 'reconnecting' });
    retryTimer = setTimeout(connect, Math.min(10_000, 800 * 2 ** Math.min(retries, 4)));
  };
}

function finish(status, error = '') {
  wantCode = '';
  clearTimeout(retryTimer);
  clearInterval(clockTimer);
  clockTimer = null;
  try { ws?.close(1000); } catch { /* gone */ }
  ws = null;
  set({ status, error, seedPending: false, session: status === 'idle' ? null : store.session, ...(status === 'idle' ? { chat: [], unread: 0 } : null) });
}

async function begin(code, name) {
  wantCode = code;
  wantName = String(name || savedName() || 'Listener').trim().slice(0, 40);
  retries = 0;
  set({ status: 'connecting', code, error: '', session: null, chat: [], unread: 0 });
  samples.length = 0;
  offsetKnown = false;
  measureClock(8).catch(() => {});
  clearInterval(clockTimer);
  clockTimer = setInterval(() => { measureClock(2).catch(() => {}); }, 20_000);
  connect();
}

/* ------------------------------------------------------------- actions */

export async function startSession(name) {
  if (!listenAvailable()) { set({ status: 'error', error: 'Listen Along isn’t set up in this build.' }); return; }
  set({ status: 'connecting', error: '' });
  try {
    const r = await fetch(`${relayUrl()}/api/session`, { method: 'POST' });
    const j = await r.json();
    if (!j?.code) throw new Error(j?.error || 'Couldn’t start a session.');
    await begin(j.code, name);
    // What you're listening to carries into the session (App sends it).
    set({ seedPending: true });
    setTimeout(() => { if (store.seedPending) set({ seedPending: false }); }, 12_000);
  } catch (e) {
    set({ status: 'error', error: navigator.onLine === false ? 'You’re offline.' : String(e?.message || e) });
  }
}

export async function joinSession(codeOrLink, name) {
  const code = parseInvite(codeOrLink);
  if (!code) { set({ status: 'error', error: 'That doesn’t look like a session code.' }); return; }
  if (!listenAvailable()) { set({ status: 'error', error: 'Listen Along isn’t set up in this build.' }); return; }
  if (inSession() && store.code === code) return;
  if (inSession()) leaveSession();
  await begin(code, name);
}

export function leaveSession() {
  finish('idle');
}
export function endSession() {
  sendRaw({ t: 'end' });
  finish('idle');
}
export function clearListenError() { set({ error: '', status: store.status === 'error' || store.status === 'ended' ? 'idle' : store.status }); }

export const sessionPlay = () => sendRaw({ t: 'play' });
export const sessionPause = () => sendRaw({ t: 'pause' });
export const sessionSeek = (ms) => sendRaw({ t: 'seek', pos: Math.max(0, Math.round(ms)) });
export const sessionNext = () => sendRaw({ t: 'next' });
export const sessionPrev = () => sendRaw({ t: 'prev' });
export const sessionJump = (qid) => sendRaw({ t: 'jump', qid });
export const sessionRemove = (qid) => sendRaw({ t: 'remove', qid });
export const sessionMove = (qid, to) => sendRaw({ t: 'move', qid, to });
export const sessionClear = () => sendRaw({ t: 'clear' });
export const sessionSettings = (settings) => sendRaw({ t: 'settings', settings });
export const sessionKick = (cid) => sendRaw({ t: 'kick', cid });
export const sessionMakeHost = (cid) => sendRaw({ t: 'host', cid });
export const sessionReact = (emoji) => sendRaw({ t: 'react', emoji });
export const sessionChat = (text) => {
  const v = String(text || '').trim().slice(0, 400);
  return v ? sendRaw({ t: 'chat', text: v }) : false;
};

/**
 * Start an empty session with your own music. The song playing goes first and
 * fast (its Spotify lookup gets at most a moment), from `getPos()` ms and
 * playing or not per `getPlaying()`, both read at the last moment. The rest
 * of what you had queued follows on its own once that's in.
 */
export async function sessionSeed(tracks, { getPos = () => 0, getPlaying = () => true } = {}) {
  const list = (tracks || []).filter(Boolean);
  if (!list.length) { set({ seedPending: false }); return false; }
  const quick = (t) => Promise.race([songFromTrack(t), new Promise((r) => setTimeout(() => r(basicSong(t)), 1200))]);
  const first = await quick(list[0]);
  const playing = !!getPlaying();
  if (!first || !sendRaw({ t: 'seed', songs: [first], pos: Math.max(0, Math.round(getPos() || 0)), playing })) {
    set({ seedPending: false });
    return false;
  }
  /* A relay from before seeding ignores it. Then the same thing is done with
     what every relay understands: add the song (it starts), jump to where you
     are by the time that lands, and pause if you weren't playing. */
  const landed = () => new Promise((resolve) => {
    if (store.session?.now) { resolve(true); return; }
    const off = onListen((st) => { if (st.session?.now) { off(); clearTimeout(timer); resolve(true); } });
    const timer = setTimeout(() => { off(); resolve(false); }, 1500);
  });
  if (!(await landed()) && inSession() && !store.session?.now) {
    sendRaw({ t: 'add', songs: [first] });
    const lead = store.session?.lead || 250;
    sendRaw({ t: 'seek', pos: Math.max(0, Math.round((getPos() || 0) + rtt / 2 + lead)) });
    if (!getPlaying()) sendRaw({ t: 'pause' });
    await landed();
  }
  if (!store.session?.now) { set({ seedPending: false }); return false; }
  // Up Next: the rest of your queue, looked up properly, in the background.
  if (list.length > 1) sessionAdd(list.slice(1, 31));
  return true;
}

/** A song's basic details, no lookups: what a slow search falls back to. */
function basicSong(t) {
  const title = String(t?.title || '').trim();
  if (!title) return null;
  return {
    title,
    artist: String(t.artist || t.artists || ''),
    album: String(t.album || ''),
    durationMs: Math.round((Number(t.duration) || 0) * 1000) || Number(t.durationMs) || 0,
    spotifyId: spotifyIdOf(t) || t.spotifyId || '',
    art: httpsArt(t.coverArt) || httpsArt(t.albumArtUrl),
    explicit: !!t.explicit,
  };
}

/** Add library rows or Spotify-playable tracks to the shared queue. */
export async function sessionAdd(tracks, { where = 'end', play = false } = {}) {
  const list = (Array.isArray(tracks) ? tracks : [tracks]).filter(Boolean).slice(0, 200);
  const songs = (await Promise.all(list.map(songFromTrack))).filter(Boolean);
  if (!songs.length) return 0;
  sendRaw({ t: 'add', songs, where, play });
  return songs.length;
}

/* ---------------------------------------------------------------- songs */

const httpsArt = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : '');
const sidCache = new Map();

/**
 * A song as it travels between apps. A Spotify id is what lets everyone
 * play the exact same recording, so a local file without one gets it looked
 * up here, once, by the person adding it: title and artist matching, and the
 * length within a few seconds so a live or radio version isn't taken for it.
 */
export async function songFromTrack(t) {
  if (!t) return null;
  const title = String(t.title || '').trim();
  if (!title) return null;
  const artist = String(t.artist || t.artists || '');
  const durationMs = Math.round((Number(t.duration) || 0) * 1000) || Number(t.durationMs) || 0;
  let spotifyId = spotifyIdOf(t) || t.spotifyId || '';
  let art = httpsArt(t.coverArt) || httpsArt(t.albumArtUrl);
  /* Covers in your library are stored on your computer, so the cover that
     travels is Spotify's. One search finds the id for a file and the cover
     for either. */
  if ((!spotifyId || !art) && api()?.spotifySearch) {
    const key = songKey(title, artist);
    const ck = `${key}|${spotifyId}`;
    if (sidCache.has(ck)) {
      const c = sidCache.get(ck);
      spotifyId = spotifyId || c.spotifyId;
      art = art || c.art;
    } else {
      try {
        const rows = await Promise.race([api().spotifySearch(`${artist} ${title}`.trim()), new Promise((r) => setTimeout(() => r([]), 4000))]);
        const list = Array.isArray(rows) ? rows : [];
        const hit = spotifyId
          ? list.find((r) => r.spotifyId === spotifyId) || list.find((r) => songKey(r.title, r.artists) === key)
          : list.find((r) => songKey(r.title, r.artists) === key
            && (!durationMs || !r.durationMs || Math.abs(r.durationMs - durationMs) < 4000));
        if (hit) {
          spotifyId = spotifyId || hit.spotifyId || '';
          art = art || httpsArt(hit.albumArtUrl);
        }
        sidCache.set(ck, { spotifyId, art });
      } catch { /* no id or cover: the people who have the file still hear it */ }
    }
  }
  return { title, artist, album: String(t.album || ''), durationMs, spotifyId: spotifyId || '', art: art || '', explicit: !!t.explicit };
}

/**
 * This app's copy of a session song, or null. A Spotify id plays through
 * Spotify (the very same recording as everyone else's), your own copy of
 * that id first; with no id, your file of the same song.
 */
export function resolveSong(song, library, { canStream = true } = {}) {
  if (!song) return null;
  const lib = Array.isArray(library) ? library : [];
  if (song.spotifyId) {
    const mine = lib.find((t) => spotifyIdOf(t) === song.spotifyId && !t.streamOnly);
    if (mine) return mine;
  }
  /* Your own file of the same song next: it starts instantly and needs no
     Spotify Premium. The length has to agree, so a live or radio version of
     it isn't taken for the one everyone else is hearing. */
  const key = songKey(song.title, song.artist);
  const files = lib.filter((t) => t?.filePath && !spotifyIdOf(t) && songKey(t.title, t.artist) === key);
  const near = (t) => !song.durationMs || !t.duration || Math.abs(t.duration * 1000 - song.durationMs) < 3000;
  const file = files.find(near) || null;
  if (file) return file;
  if (song.spotifyId && canStream) {
    return {
      id: `spotify:track:${song.spotifyId}`,
      filePath: `spotify:track:${song.spotifyId}`,
      title: song.title,
      artist: song.artist,
      album: song.album,
      coverArt: song.art || null,
      duration: (song.durationMs || 0) / 1000,
      explicit: !!song.explicit,
      streamOnly: true,
    };
  }
  return null;
}
