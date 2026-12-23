/* =========================================================================
 *  studio — your account, profile and friends, as this app sees them
 *
 *  One store outside React, like listen along's, so the top bar buttons, the
 *  friends list and the cards all read the same thing. Signing, the key and
 *  the sign-in itself live in the main process (account.js); this keeps the
 *  live connection to the relay, the latest view of you and your friends,
 *  and sends what you're playing.
 *
 *  status: checking | out | signing | connecting | live | offline
 * ========================================================================= */

import { useEffect, useState } from 'react';
import { LISTEN_RELAY_URL } from '../listenRelay.js';
import { playNotify } from './notifySound.js';

const api = () => (typeof window !== 'undefined' ? window.electronAPI : null);
export function relayUrl() {
  try { return (localStorage.getItem('studio:relayUrl') || LISTEN_RELAY_URL || '').replace(/\/+$/, ''); } catch { return LISTEN_RELAY_URL; }
}

const store = { status: 'checking', self: null, error: '', welcome: null, notice: null, relay: '', myNow: null, myStats: null, chats: {}, chatWith: '', incoming: null, reaction: null };
const subs = new Set();
function emit() { for (const fn of subs) { try { fn(store); } catch { /* ignore */ } } }
function set(patch) { Object.assign(store, patch); emit(); }
export const socialState = () => store;
export function onSocial(fn) { subs.add(fn); return () => subs.delete(fn); }
export function useSocial() {
  const [, bump] = useState(0);
  useEffect(() => { start(); return onSocial(() => bump((n) => n + 1)); }, []);
  return store;
}
export const signedIn = () => !!store.self;

/* ---------------------------------------------------------- connection */

let started = false;
let ws = null;
let retry = 0;
let retryT = 0;
let pingT = 0;

async function start() {
  if (started) return;
  started = true;
  api()?.onAccountSignedOut?.(() => { closeSocket(); set({ status: 'out', self: null, myStats: null, notice: { kind: 'out', text: 'This computer was signed out of Studio.' } }); });
  const st = await api()?.accountStatus?.().catch(() => null);
  if (!st?.signedIn) { set({ status: 'out' }); return; }
  set({ relay: st.relay });
  await refresh();
  openSocket(st);
}

export async function refresh() {
  const r = await call('GET', '/api/me/state');
  if (r.ok && r.self) {
    set({ self: r.self, error: '' });
    loadSavedStats();
    // Your own card's pictures, loaded before it's opened.
    warmImages({ pins: r.self.profile?.pins, stats: { rep: store.myStats?.rep }, card: r.self.card });
  }
  else if (r.offline && store.status !== 'live') set({ status: 'offline' });
  return r;
}

function closeSocket() {
  clearTimeout(retryT); clearInterval(pingT); clearInterval(awayT);
  if (ws) { try { ws.onclose = null; ws.close(); } catch { /* gone */ } }
  ws = null;
}

function openSocket(st) {
  closeSocket();
  const base = String(st.relay || relayUrl()).replace(/^http/, 'ws');
  set({ status: store.self ? 'connecting' : 'connecting' });
  let sock;
  try { sock = new WebSocket(`${base}/api/me/ws?uid=${encodeURIComponent(st.uid)}&did=${encodeURIComponent(st.did)}`); } catch { scheduleRetry(st); return; }
  ws = sock;
  sock.onopen = () => { try { sock.send(JSON.stringify({ t: 'start' })); } catch { /* closing */ } };
  sock.onmessage = async (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'challenge') {
      const sig = await api()?.accountWsSign?.(m.nonce).catch(() => null);
      if (sig && ws === sock) sock.send(JSON.stringify({ t: 'auth', sig }));
      return;
    }
    if (m.t === 'hello') {
      retry = 0;
      set({ status: 'live', self: m.self, error: '' });
      clearInterval(pingT);
      pingT = setInterval(() => { try { sock.send(JSON.stringify({ t: 'ping' })); } catch { /* closing */ } }, 50_000);
      resendNow();
      watchAway();
      // Anything sent while this computer was away.
      for (const uid of Object.keys(store.chats)) if (store.chats[uid].loaded) loadChat(uid);
      return;
    }
    if (m.t === 'self') { set({ self: m.self, ...(m.note ? { notice: noteFor(m.note) } : {}) }); return; }
    if (m.t === 'security') { set({ self: m.self, notice: { kind: 'security', text: m.text } }); return; }
    if (m.t === 'card' || m.t === 'pres') {
      if (!store.self) return;
      const friends = store.self.friends.map((f) => (f.uid === m.uid ? { ...f, ...(m.t === 'card' ? { card: m.card } : { pres: m.pres }) } : f));
      set({ self: { ...store.self, friends } });
      return;
    }
    if (m.t === 'msg') { gotMessage(m); return; }
    if (m.t === 'react') { gotReaction(m); return; }
    if (m.t === 'read') { setUnread(m.uid, 0); return; }
    if (m.t === 'signedout') { closeSocket(); await api()?.accountSignOut?.().catch(() => {}); set({ status: 'out', self: null, myStats: null }); }
  };
  sock.onclose = (e) => {
    if (ws !== sock) return;
    ws = null; clearInterval(pingT);
    if (e.code === 4403 || e.code === 4401) { set({ status: 'out', self: null, myStats: null }); return; }
    set({ status: 'offline' });
    scheduleRetry(st);
  };
  sock.onerror = () => { /* onclose follows */ };
}

/* Away on its own after 10 minutes without the keyboard or mouse, and back
   when you return. Only from Online: a status you chose stays as it is. */
const AWAY_AFTER = 600;
let awayT = 0;
function watchAway() {
  clearInterval(awayT);
  const check = async () => {
    const me = store.self;
    if (!me || store.status !== 'live') return;
    const idle = Number(await api()?.accountIdle?.().catch(() => 0)) || 0;
    const want = me.status.mode === 'online' && idle >= AWAY_AFTER;
    if (want !== !!me.status.auto) setStatus({ auto: want });
  };
  check();
  awayT = setInterval(check, 20_000);
}

function scheduleRetry(st) {
  clearTimeout(retryT);
  const wait = Math.min(30_000, 1500 * 2 ** retry) + Math.random() * 600;
  retry += 1;
  retryT = setTimeout(() => openSocket(st), wait);
}

function noteFor(n) {
  if (n.kind === 'request') return { kind: 'request', text: `${n.name || 'Someone'} wants to be friends` };
  if (n.kind === 'accepted') return { kind: 'accepted', text: `${n.name || 'They'} accepted your friend request` };
  return null;
}
export const clearNotice = () => set({ notice: null });

/* ---------------------------------------------------------------- chat */

/** Your status as the dot shows it: on, away, dnd or off. */
export function myDot() {
  const st = store.self?.status;
  if (!st || store.status !== 'live' || st.mode === 'invisible') return 'off';
  if (st.mode === 'dnd') return 'dnd';
  if (st.mode === 'away' || st.auto) return 'away';
  return 'on';
}
/** A friend's dot: on, away, dnd or off. */
export function dotOf(pres) {
  if (!pres || pres.state === 'off' || !pres.state) return 'off';
  return pres.st === 'dnd' ? 'dnd' : pres.st === 'away' ? 'away' : 'on';
}

function setUnread(uid, n) {
  if (!store.self) return;
  const unread = { ...(store.self.unread || {}) };
  if (n) unread[uid] = n; else delete unread[uid];
  set({ self: { ...store.self, unread } });
}
export const unreadTotal = () => Object.values(store.self?.unread || {}).reduce((a, n) => a + (n || 0), 0);

function putMsgs(uid, list, patch = {}) {
  const was = store.chats[uid] || { msgs: [], loaded: false, more: false };
  const byId = new Map(was.msgs.map((x) => [x.id, x]));
  for (const x of list) byId.set(x.id, { ...byId.get(x.id), ...x });
  const msgs = [...byId.values()].sort((a, b) => a.at - b.at);
  set({ chats: { ...store.chats, [uid]: { ...was, ...patch, msgs } } });
}
let seq = 0;
function gotMessage(m) {
  putMsgs(m.uid, [m.msg]);
  const mine = m.msg.from === store.self?.uid;
  if (mine) return;
  // Already in that chat: it just lands, with the quieter sound.
  if (store.chatWith === m.uid) { setUnread(m.uid, 0); markRead(m.uid); if (myDot() !== 'dnd') playNotify(m.msg.song ? 'song' : 'message', { soft: true }); return; }
  setUnread(m.uid, m.unread || 1);
  seq += 1;
  set({ incoming: { uid: m.uid, msg: m.msg, n: seq } });
}

/** The conversation you're looking at: it's marked read as messages come in. */
export function openChat(uid) {
  set({ chatWith: uid || '' });
  if (!uid) return;
  if (!store.chats[uid]?.loaded) loadChat(uid);
  if (store.self?.unread?.[uid]) { setUnread(uid, 0); markRead(uid); }
}
export async function loadChat(uid, older = false) {
  const c = store.chats[uid];
  if (c?.loading) return;
  putMsgs(uid, [], { loading: true });
  const before = older && c?.msgs?.length ? c.msgs[0].at : 0;
  const r = await call('GET', `/api/me/msgs/${uid}${before ? `?before=${before}` : ''}`);
  if (r.ok) putMsgs(uid, r.msgs || [], { loaded: true, loading: false, more: !!r.more, error: '' });
  else putMsgs(uid, [], { loading: false, error: r.error || 'Couldn’t load your messages.' });
}
export function markRead(uid) { call('POST', '/api/me/read', { uid }); }

/** Send words, a song, or both. It shows straight away, then settles. */
export async function sendMessage(uid, { text = '', song = null } = {}) {
  const tmp = { id: `tmp-${Date.now()}-${(seq += 1)}`, from: store.self?.uid, at: Date.now(), pending: true, ...(text ? { text } : {}), ...(song ? { song } : {}) };
  putMsgs(uid, [tmp]);
  const r = await call('POST', '/api/me/msg', { to: uid, text, song });
  const c = store.chats[uid];
  const rest = (c?.msgs || []).filter((x) => x.id !== tmp.id);
  set({ chats: { ...store.chats, [uid]: { ...c, msgs: rest } } });
  if (r.ok && r.msg) putMsgs(uid, [r.msg]);
  else putMsgs(uid, [{ ...tmp, pending: false, failed: r.error || 'Didn’t send.' }]);
  return r;
}
export function dropFailed(uid, id) {
  const c = store.chats[uid]; if (!c) return;
  set({ chats: { ...store.chats, [uid]: { ...c, msgs: c.msgs.filter((x) => x.id !== id) } } });
}
export const clearIncoming = () => set({ incoming: null });

/* ---- Reactions on songs in a chat --------------------------------------
 * msg.reacts is { emoji: [uid, …] }: several per person, each emoji once. */
export const REACTIONS = ['heart', 'fire', 'pleading', 'crying'];
function setReacts(uid, id, reacts) {
  const c = store.chats[uid];
  if (!c?.msgs?.some((x) => x.id === id)) return;
  set({ chats: { ...store.chats, [uid]: { ...c, msgs: c.msgs.map((x) => (x.id === id ? { ...x, reacts: reacts || {} } : x)) } } });
}
function gotReaction(m) {
  setReacts(m.uid, m.id, m.reacts);
  // A friend's reaction while that chat isn't open: a quiet word about it.
  if (m.by !== store.self?.uid && m.on && store.chatWith !== m.uid) {
    seq += 1;
    set({ reaction: { uid: m.uid, id: m.id, emoji: m.emoji, n: seq } });
  }
}
export const clearReaction = () => set({ reaction: null });
/** Add or take back your reaction on a song in the chat with uid. */
export async function reactTo(uid, id, emoji, on) {
  const msg = store.chats[uid]?.msgs?.find((x) => x.id === id);
  const me = store.self?.uid;
  if (!msg || !me || !REACTIONS.includes(emoji)) return { ok: false };
  const before = msg.reacts || {};
  const users = new Set(before[emoji] || []);
  if (on) users.add(me); else users.delete(me);
  const next = { ...before };
  if (users.size) next[emoji] = [...users]; else delete next[emoji];
  setReacts(uid, id, next);
  const r = await call('POST', '/api/me/react', { to: uid, id, emoji, on });
  setReacts(uid, id, r.ok && r.reacts ? r.reacts : before);
  return r;
}

async function call(method, path, body) {
  const r = await api()?.accountCall?.(method, path, body).catch(() => null);
  return r || { ok: false, offline: true, error: 'Couldn’t reach Studio’s server.' };
}
/* Every change comes back with the new you; the store takes it. */
async function act(method, path, body) {
  const r = await call(method, path, body);
  if (r.ok && r.self) set({ self: r.self, error: '' });
  return r;
}

/* ---------------------------------------------------------- signing in */

export async function signIn() {
  if (store.status === 'signing') return { ok: false };
  set({ status: 'signing', error: '' });
  const r = await api()?.accountSignIn?.(relayUrl()).catch(() => null);
  if (!r?.ok) { set({ status: 'out', error: r?.canceled ? '' : (r?.error || 'Sign-in didn’t finish.') }); return r || { ok: false }; }
  const st = await api().accountStatus();
  set({ relay: st.relay, welcome: { isNew: r.isNew } });
  await refresh();
  openSocket(st);
  return r;
}
export const cancelSignIn = () => api()?.accountCancelSignIn?.();
export const dismissWelcome = () => set({ welcome: null });

export async function signOut() {
  closeSocket();
  await api()?.accountSignOut?.().catch(() => {});
  lastNowKey = '';
  views.clear();
  set({ status: 'out', self: null, myStats: null, error: '', chats: {}, chatWith: '' });
}
export async function deleteAccount() {
  const r = await api()?.accountDelete?.().catch(() => null);
  if (r?.ok) { closeSocket(); set({ status: 'out', self: null, myStats: null }); }
  return r || { ok: false, error: 'Couldn’t reach Studio’s server.' };
}

/* ------------------------------------------------------------- changes */

export const saveProfile = (fields) => act('PUT', '/api/me/profile', fields);
export const setStatus = (fields) => act('PUT', '/api/me/status', fields);
export const sendRequest = (q) => act('POST', '/api/me/request', { q });
export const acceptRequest = (uid) => act('POST', `/api/me/accept/${uid}`, {});
export const declineRequest = (uid) => act('POST', '/api/me/decline', { uid });
export const cancelRequest = (uid) => act('POST', '/api/me/cancel', { uid });
export const removeFriend = (uid) => act('POST', '/api/me/remove', { uid });
export const blockUser = (uid) => act('POST', '/api/me/block', { uid });
export const unblockUser = (uid) => act('POST', '/api/me/unblock', { uid });
export const removeComputer = async (did) => { const r = await call('DELETE', `/api/me/devices/${did}`); if (r.ok) await refresh(); return r; };
/* A friend's profile (about, pins, top songs), kept from the last time it
   was loaded so a card shows it the moment it opens, then refreshed. The
   friends list asks for everyone's ahead of time, pictures included. */
const views = new Map(); // uid -> { r, at }
const viewing = new Map(); // uid -> pending request
export const cachedView = (uid) => views.get(uid)?.r || null;
export function viewProfile(uid) {
  if (viewing.has(uid)) return viewing.get(uid);
  const p = call('GET', `/api/me/view/${uid}`).then((r) => {
    viewing.delete(uid);
    if (r.ok) { views.set(uid, { r, at: Date.now() }); warmImages(r); }
    return r;
  });
  viewing.set(uid, p);
  return p;
}
/** Loads the profiles of these friends that weren't loaded in the last few
 *  minutes, a few at a time. */
export async function prefetchViews(uids) {
  const due = (uids || []).filter((u) => u && !viewing.has(u) && Date.now() - (views.get(u)?.at || 0) > 3 * 60_000);
  for (let i = 0; i < due.length; i += 4) await Promise.all(due.slice(i, i + 4).map((u) => viewProfile(u).catch(() => null)));
}
const warmed = new Set();
function warmImages(r) {
  const urls = [...(r.pins || []).map((x) => x?.art), ...(r.stats?.rep || []).map((x) => x?.art), r.card?.banner, r.card?.avatar];
  for (const u of urls) {
    if (!u || warmed.has(u) || warmed.size > 400) continue;
    warmed.add(u);
    const img = new Image(); img.decoding = 'async'; img.src = u;
  }
}

/** A picture from a file the user chose. Sizes are checked here first so a
 *  too-big GIF says so at once, and again on the server. */
export async function uploadPicture(kind, file) {
  const max = kind === 'banner' ? 4 : 2;
  if (!file) return { ok: false };
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return { ok: false, error: 'Pictures can be PNG, JPG, WebP or GIF.' };
  if (file.size > max * 1048576) return { ok: false, error: `That picture is over ${max} MB.` };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const r = await api()?.accountUpload?.(kind, bytes, file.type).catch(() => null);
  if (r?.ok && r.self) set({ self: r.self });
  return r || { ok: false, error: 'Couldn’t reach Studio’s server.' };
}
export const removePicture = (kind) => act('DELETE', `/api/me/img/${kind}`);

/* ------------------------------------------------- what you're playing */

let lastNowKey = '';
let lastNow = null;
let nowT = 0;
/**
 * The song you're playing, for your friends. Sent when the song, play state
 * or listen along session changes (a seek doesn't need it: friends work the
 * position out from when it started). null when nothing is loaded.
 */
export function publishNow(now) {
  lastNow = now;
  if (!store.self) return;
  const key = now ? `${now.song?.title}|${now.song?.artist}|${now.playing ? 1 : 0}|${now.session || ''}|${now.song?.art ? 1 : 0}` : 'none';
  if (key === lastNowKey) return;
  if (key !== store.myNowKey) set({ myNow: now, myNowKey: key });
  clearTimeout(nowT);
  // Skipping through songs sends only where you landed.
  nowT = setTimeout(() => {
    lastNowKey = key;
    call('PUT', '/api/me/now', now ? { song: now.song, pos: now.pos || 0, playing: !!now.playing, along: now.along || '', session: now.session || '' } : { song: null });
  }, 700);
}
function resendNow() { lastNowKey = ''; if (lastNow !== undefined) publishNow(lastNow); }

let lastStats = '';
let statsAt = 0;
/* Your last stats, kept on this computer, so your own card has your top
   songs the moment it opens instead of after they're worked out again. */
const STATS_KEY = 'studio:myStats';
function loadSavedStats() {
  if (store.myStats || !store.self) return;
  try {
    const v = JSON.parse(localStorage.getItem(STATS_KEY) || 'null');
    if (v?.uid === store.self.uid && v.stats) set({ myStats: v.stats });
  } catch { /* nothing saved */ }
}
/** Your month and year so far, for your profile. At most every 20 minutes. */
export function publishStats(stats) {
  if (!store.self || !stats) return;
  set({ myStats: stats });
  try { localStorage.setItem(STATS_KEY, JSON.stringify({ uid: store.self.uid, stats })); } catch { /* storage full or off */ }
  const key = JSON.stringify(stats);
  if (key === lastStats && Date.now() - statsAt < 6 * 3600_000) return;
  if (Date.now() - statsAt < 20 * 60_000 && lastStats) return;
  lastStats = key; statsAt = Date.now();
  call('PUT', '/api/me/stats', stats);
}

/* The relay's Discord application, for Rich Presence with no setup. */
const DCID_KEY = 'studio:relayDiscordId';
export function relayDiscordId() { try { return localStorage.getItem(DCID_KEY) || ''; } catch { return ''; } }
export function useRelayDiscordId() {
  const [id, setId] = useState(relayDiscordId);
  useEffect(() => {
    let dead = false;
    fetch(`${relayUrl()}/api/config`, { cache: 'no-store' }).then((r) => r.json()).then((j) => {
      const v = /^\d{15,22}$/.test(String(j?.discordClientId || '')) ? j.discordClientId : '';
      if (dead) return;
      try { if (v) localStorage.setItem(DCID_KEY, v); else localStorage.removeItem(DCID_KEY); } catch { /* ignore */ }
      setId(v);
    }).catch(() => {});
    return () => { dead = true; };
  }, []);
  return id;
}

/* A cover friends can load: Studio's own covers are files on this computer,
   so those are looked up online by artist, album and title instead. */
const artCache = new Map();
export function publicArt({ title = '', artist = '', album = '', cover = '', spotifyId = '' } = {}) {
  if (/^https:\/\//.test(String(cover))) return Promise.resolve(cover);
  const k = `${cover}|${artist}|${album}|${title}`.toLowerCase();
  if (artCache.has(k)) return artCache.get(k);
  /* The cover Studio shows, as a small copy on your relay: exactly what you
     see, for local files and covers you set too. Only with no cover at all
     is it looked up online. */
  const mine = cover && store.self && api()?.accountArt ? Promise.resolve(api().accountArt(cover)).catch(() => '') : Promise.resolve('');
  const p = mine.then((u) => (/^https:\/\//.test(String(u || '')) ? u
    : Promise.resolve(api()?.discordLookupArtwork?.({ title, artist, album, spotifyId }))
      .then((r) => (/^https:\/\//.test(String(r?.url || '')) ? r.url : ''))
      .catch(() => '')));
  // A miss is asked again next time, rather than remembered.
  p.then((u) => { if (!u) artCache.delete(k); });
  artCache.set(k, p);
  return p;
}
