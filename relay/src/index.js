/* global WebSocketPair */
/* =========================================================================
 *  studio listen along: the relay
 *
 *  A Cloudflare Worker with one Durable Object per session. The session's
 *  queue and timeline live HERE, not in anyone's app, so everyone sees the
 *  same thing at once and the session survives the host leaving.
 *
 *  The timeline is one anchor: song `now` is at `pos` ms at server time `at`,
 *  playing or not. Every change (play, pause, seek, skip, the next song
 *  starting) is a new anchor stamped a little in the FUTURE (LEAD), so every
 *  app has heard about it before the moment it describes and they all act on
 *  the same instant instead of whenever their message happened to arrive.
 *
 *  Routes
 *    GET  /api/time            server clock, for each app's offset estimate
 *    POST /api/session         { name } → { code } a new session
 *    GET  /api/session/:code   does it exist (for the join page)
 *    GET  /ws/:code?cid=&name= the session's live connection (WebSocket)
 *    GET  /join/:code          the invite page: opens Studio, or offers it
 *
 *  Sockets use the hibernation API, so an idle session costs nothing: the
 *  object sleeps between messages and its state is kept in storage.
 * ========================================================================= */

import { handleSocial, User, Directory } from './social.js';

export { User, Directory };

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I
const MAX_QUEUE = 500;
const MAX_HISTORY = 100;
const MAX_MEMBERS = 50;
/* How far ahead a change is stamped. Long enough that everyone has it before
   it happens, short enough that pressing pause still feels immediate. */
const LEAD_MIN = 180;
const LEAD_MAX = 900;
/* The next song is announced this long before the current one ends, so every
   app has it loaded and starts it on the exact millisecond. */
const PREPARE_MS = 4000;
const HOST_GRACE_MS = 20_000;     // a dropped host keeps the role this long
const MAX_CHAT = 80;              // messages kept, so people joining later see them
const CHAT_GAP_MS = 350;          // one message per person this often, at most
const EMPTY_TTL_MS = 30 * 60_000; // nobody connected: the session ends

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store', ...extra },
});

function newCode() {
  const b = new Uint8Array(6);
  crypto.getRandomValues(b);
  let s = '';
  for (const x of b) s += CODE_ALPHABET[x % CODE_ALPHABET.length];
  return `${s.slice(0, 3)}-${s.slice(3)}`;
}

export function normCode(c) {
  const s = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length === 6 ? `${s.slice(0, 3)}-${s.slice(3)}` : '';
}

const clean = (s, n = 200) => String(s ?? '').slice(0, n);

/** A song as it travels: enough for any app to find its own copy. */
function cleanSong(s) {
  if (!s || typeof s !== 'object') return null;
  const title = clean(s.title, 300).trim();
  if (!title) return null;
  return {
    title,
    artist: clean(s.artist, 300),
    album: clean(s.album, 300),
    durationMs: Math.max(0, Math.min(6 * 3600_000, Number(s.durationMs) || 0)),
    spotifyId: /^[A-Za-z0-9]{22}$/.test(String(s.spotifyId || '')) ? s.spotifyId : '',
    art: /^https:\/\//.test(String(s.art || '')) ? clean(s.art, 500) : '',
    explicit: !!s.explicit,
  };
}

function joinPage(code, origin) {
  const deep = `studio://join/${code}`;
  const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Listen Along on Studio</title>
<meta property="og:title" content="Listen along on Studio">
<meta property="og:description" content="Join session ${esc(code)} and hear the same music at the same time.">
<style>
:root{color-scheme:dark}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0d;color:#f4f4f6;font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
.c{width:min(380px,calc(100vw - 32px));text-align:center}
h1{font-size:22px;margin:0 0 6px}
p{margin:0 0 22px;color:#a6a6ae}
.code{display:inline-block;margin:0 0 22px;padding:8px 14px;border-radius:10px;background:#18181c;border:1px solid #2a2a30;font:700 20px/1 ui-monospace,Menlo,monospace;letter-spacing:.08em}
a.b{display:block;padding:12px;border-radius:10px;background:#f4f4f6;color:#0b0b0d;font-weight:700;text-decoration:none;margin-bottom:10px}
a.g{display:block;padding:12px;border-radius:10px;border:1px solid #2a2a30;color:#f4f4f6;text-decoration:none}
small{display:block;margin-top:18px;color:#6e6e76}
</style></head><body><div class="c">
<h1>Listen along</h1>
<p>Someone invited you to listen to music together in Studio.</p>
<div class="code">${esc(code)}</div>
<a class="b" href="${deep}">Open in Studio</a>
<a class="g" href="https://github.com/ihatebray/studio/releases/latest">Get Studio</a>
<small>No Studio yet? Install it, then come back to this link.</small>
</div><script>setTimeout(function(){location.href=${JSON.stringify(deep)}},150)</script></body></html>`;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const parts = url.pathname.split('/').filter(Boolean);

    if (req.method === 'OPTIONS') {
      return new Response(null, { headers: {
        'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,PUT,DELETE', 'access-control-allow-headers': 'content-type,x-studio-uid,x-studio-did,x-studio-ts,x-studio-sig',
      } });
    }
    if (parts[0] === 'api' && parts[1] === 'time') {
      return json({ t: Date.now() });
    }
    if (parts[0] === 'api' && parts[1] === 'session' && req.method === 'POST') {
      // A fresh code, retried on the rare collision with a live session.
      for (let i = 0; i < 5; i += 1) {
        const code = newCode();
        const stub = env.SESSION.get(env.SESSION.idFromName(code));
        const r = await stub.fetch(`https://do/create?code=${code}`, { method: 'POST' });
        if (r.status === 200) return json({ code });
      }
      return json({ error: 'Couldn’t start a session. Try again.' }, 503);
    }
    if (parts[0] === 'api' && parts[1] === 'session' && parts[2]) {
      const code = normCode(parts[2]);
      if (!code) return json({ ok: false }, 404);
      const stub = env.SESSION.get(env.SESSION.idFromName(code));
      return stub.fetch(`https://do/info?code=${code}`);
    }
    if (parts[0] === 'ws' && parts[1]) {
      const code = normCode(parts[1]);
      if (!code) return new Response('Bad code', { status: 400 });
      if (req.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      const stub = env.SESSION.get(env.SESSION.idFromName(code));
      return stub.fetch(new Request(`https://do/ws?code=${code}&${url.searchParams}`, req));
    }
    if (parts[0] === 'join' && parts[1]) {
      const code = normCode(parts[1]);
      if (!code) return new Response('Not found', { status: 404 });
      return new Response(joinPage(code, url.origin), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    // Accounts, profiles and friends (social.js).
    const social = await handleSocial(req, env, url, parts);
    if (social) return social;
    return new Response('Studio listen along relay', { headers: { 'content-type': 'text/plain' } });
  },
};

/* ========================================================== the session */

export class Session {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.s = null; // loaded lazily: the object may have just woken up
  }

  async load() {
    if (!this.s) this.s = (await this.ctx.storage.get('s')) || null;
    return this.s;
  }

  async save() {
    await this.ctx.storage.put('s', this.s);
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/create') {
      await this.load();
      if (this.s && !this.s.ended) return json({ error: 'taken' }, 409);
      const now = Date.now();
      this.s = {
        code: url.searchParams.get('code'),
        created: now,
        ended: false,
        hostId: '',
        hostGoneAt: 0,
        settings: { add: 'all', skip: 'all' },
        queue: [],
        history: [],
        now: null,           // { qid, song, by, pos, at, playing }
        next: null,          // { qid, at }: announced, starts at `at`
        seq: 1,
        emptySince: now,
        names: {},           // cid → last name, for "added by"
        rtts: {},            // cid → round trip ms, for LEAD
        chat: [],            // { id, cid, name, text, at } and { id, kind, name, title, at }
      };
      await this.save();
      await this.schedule();
      return json({ ok: true });
    }

    await this.load();
    if (url.pathname === '/info') {
      if (!this.s || this.s.ended) return json({ ok: false }, 404);
      return json({
        ok: true, code: this.s.code, listeners: this.members().length,
        title: this.s.now?.song?.title || '', host: this.s.names?.[this.s.hostId] || '',
      });
    }

    if (url.pathname === '/ws') {
      if (!this.s || this.s.ended) return new Response('This session has ended.', { status: 404 });
      const cid = clean(url.searchParams.get('cid'), 64).replace(/[^A-Za-z0-9_-]/g, '');
      const name = clean(url.searchParams.get('name'), 40).trim() || 'Listener';
      if (!cid) return new Response('Missing id', { status: 400 });
      if (this.members().length >= MAX_MEMBERS && !this.members().some((m) => m.cid === cid)) {
        return new Response('This session is full.', { status: 403 });
      }
      // Already here (a reconnect): no "joined" line for it.
      const wasHere = this.members().some((m) => m.cid === cid);
      // The same app reconnecting replaces its old socket.
      for (const ws of this.ctx.getWebSockets()) {
        if (ws.deserializeAttachment()?.cid === cid) { try { ws.close(4000, 'replaced'); } catch { /* gone */ } }
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ cid, name, joined: Date.now() });
      this.s.names[cid] = name;
      if (!wasHere && this.s.hostId) this.note({ kind: 'join', name });
      if (!this.s.hostId) this.s.hostId = cid;          // whoever made it, first in
      if (this.s.hostId === cid) this.s.hostGoneAt = 0; // the host is back in time
      this.s.emptySince = 0;
      await this.save();
      await this.schedule();
      // Everyone, the newcomer included, gets the new member list.
      this.broadcastState([server]);
      this.send(server, { t: 'welcome', cid, state: { ...this.view(), chat: this.s.chat || [] } });
      return new Response(null, { status: 101, webSocket: client });
    }
    return new Response('Not found', { status: 404 });
  }

  /* ---------------------------------------------------------- members */

  members() {
    const out = [];
    const seen = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (!a?.cid || seen.has(a.cid)) continue;
      seen.add(a.cid);
      out.push({ cid: a.cid, name: a.name, joined: a.joined, host: a.cid === this.s?.hostId });
    }
    return out.sort((x, y) => (Number(y.host) - Number(x.host)) || (x.joined - y.joined));
  }

  isHost(cid) { return !!cid && cid === this.s.hostId; }

  can(cid, what) {
    if (this.isHost(cid)) return true;
    return this.s.settings[what] !== 'host';
  }

  /* ----------------------------------------------------------- timing */

  lead() {
    const rtts = Object.values(this.s.rtts || {}).filter((n) => n > 0);
    const worst = rtts.length ? Math.max(...rtts) : 150;
    return Math.round(Math.max(LEAD_MIN, Math.min(LEAD_MAX, worst * 0.75 + 120)));
  }

  /** Where the playing song is at server time t, ms. */
  posAt(t) {
    const n = this.s.now;
    if (!n) return 0;
    const p = n.playing ? n.pos + (t - n.at) : n.pos;
    return Math.max(0, p);
  }

  /** Server time the playing song runs out, or 0. */
  endAt() {
    const n = this.s.now;
    if (!n || !n.playing || !n.song.durationMs) return 0;
    return n.at + (n.song.durationMs - n.pos);
  }

  /** Every deadline this session has, the alarm set for the first. */
  async schedule() {
    const s = this.s;
    if (!s || s.ended) { await this.ctx.storage.deleteAlarm(); return; }
    const times = [];
    const end = this.endAt();
    if (end) {
      if (!s.next && s.queue.length) times.push(end - PREPARE_MS);
      times.push(end);
    }
    if (s.hostGoneAt) times.push(s.hostGoneAt + HOST_GRACE_MS);
    if (s.emptySince) times.push(s.emptySince + EMPTY_TTL_MS);
    if (!times.length) { await this.ctx.storage.deleteAlarm(); return; }
    await this.ctx.storage.setAlarm(Math.max(Date.now() + 10, Math.min(...times)));
  }

  async alarm() {
    await this.load();
    const s = this.s;
    if (!s || s.ended) return;
    const t = Date.now();

    if (s.emptySince && t >= s.emptySince + EMPTY_TTL_MS) {
      await this.ctx.storage.deleteAll();
      this.s = null;
      return;
    }
    if (s.hostGoneAt && t >= s.hostGoneAt + HOST_GRACE_MS) {
      const next = this.members()[0];
      s.hostId = next ? next.cid : '';
      s.hostGoneAt = 0;
    }
    const end = this.endAt();
    if (end && !s.next && s.queue.length && t >= end - PREPARE_MS - 50) {
      // Announce the next song with the exact moment it starts.
      s.next = { qid: s.queue[0].qid, at: end };
    }
    if (end && t >= end - 30) this.advance(end);
    await this.save();
    await this.schedule();
    this.broadcastState();
  }

  /** The current song is over at server time `at`: start the next one then. */
  advance(at) {
    const s = this.s;
    if (s.now) {
      s.history.unshift({ qid: s.now.qid, song: s.now.song, by: s.now.by });
      s.history = s.history.slice(0, MAX_HISTORY);
    }
    const item = s.queue.shift();
    s.next = null;
    if (!item) {
      // Out of songs: stay on the last one, stopped at its end.
      if (s.now) s.now = { ...s.now, pos: s.now.song.durationMs || this.posAt(at), at, playing: false };
      return;
    }
    s.now = { qid: item.qid, song: item.song, by: item.by, pos: 0, at, playing: true };
  }

  /* ------------------------------------------------------------- chat */

  /** A chat line (a message or what happened), kept and sent to everyone. */
  note(entry) {
    const s = this.s;
    if (!s.chat) s.chat = [];
    const msg = { id: `m${s.seq++}`, at: Date.now(), ...entry };
    s.chat.push(msg);
    if (s.chat.length > MAX_CHAT) s.chat.splice(0, s.chat.length - MAX_CHAT);
    this.broadcast({ t: 'chat', msg });
    return msg;
  }

  /* --------------------------------------------------------- messages */

  view() {
    const s = this.s;
    return {
      code: s.code,
      hostId: s.hostId,
      settings: s.settings,
      members: this.members(),
      queue: s.queue,
      history: s.history.slice(0, 30),
      now: s.now,
      next: s.next,
      lead: this.lead(),
      serverTime: Date.now(),
    };
  }

  send(ws, msg) {
    try { ws.send(JSON.stringify(msg)); } catch { /* closing */ }
  }

  broadcastState(skip = []) {
    const msg = JSON.stringify({ t: 'state', state: this.view() });
    for (const ws of this.ctx.getWebSockets()) {
      if (skip.includes(ws)) continue;
      try { ws.send(msg); } catch { /* closing */ }
    }
  }

  broadcast(obj) {
    const msg = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch { /* closing */ } }
  }

  async webSocketMessage(ws, raw) {
    await this.load();
    const s = this.s;
    const me = ws.deserializeAttachment() || {};
    if (!s || s.ended) { this.send(ws, { t: 'ended' }); try { ws.close(4001, 'ended'); } catch { /* gone */ } return; }
    let m;
    try { m = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const t = Date.now();
    const deny = (what) => this.send(ws, { t: 'denied', what });
    let changed = false;

    switch (m.t) {
      case 'rtt': {
        const v = Number(m.ms);
        if (v > 0 && v < 5000) { s.rtts[me.cid] = Math.round(v); }
        // Not worth a broadcast; the next change carries the new lead.
        await this.save();
        return;
      }
      case 'play':
      case 'pause': {
        if (!s.now) return;
        if (!this.can(me.cid, 'skip')) return deny('control');
        const want = m.t === 'play';
        if (s.now.playing === want) return;
        const at = t + this.lead();
        let pos = this.posAt(at);
        // Play at the very end starts the song over.
        if (want && s.now.song.durationMs && pos >= s.now.song.durationMs - 250) pos = 0;
        s.now = { ...s.now, pos, at, playing: want };
        s.next = null;
        changed = true;
        break;
      }
      case 'seek': {
        if (!s.now) return;
        if (!this.can(me.cid, 'skip')) return deny('control');
        const at = t + this.lead();
        const max = s.now.song.durationMs || Infinity;
        s.now = { ...s.now, pos: Math.max(0, Math.min(max, Number(m.pos) || 0)), at };
        s.next = null;
        changed = true;
        break;
      }
      case 'next': {
        if (!this.can(me.cid, 'skip')) return deny('skip');
        if (!s.queue.length && !s.now) return;
        this.advance(t + this.lead());
        changed = true;
        break;
      }
      case 'prev': {
        if (!this.can(me.cid, 'skip')) return deny('skip');
        const at = t + this.lead();
        if (s.now && (this.posAt(at) > 3000 || !s.history.length)) {
          s.now = { ...s.now, pos: 0, at, playing: true };
        } else if (s.history.length) {
          const back = s.history.shift();
          if (s.now) s.queue.unshift({ qid: s.now.qid, song: s.now.song, by: s.now.by });
          s.now = { qid: back.qid, song: back.song, by: back.by, pos: 0, at, playing: true };
        }
        s.next = null;
        changed = true;
        break;
      }
      case 'jump': {
        // Play a queued song now; the ones before it stay queued.
        if (!this.can(me.cid, 'skip')) return deny('skip');
        const i = s.queue.findIndex((x) => x.qid === m.qid);
        if (i < 0) return;
        const [item] = s.queue.splice(i, 1);
        if (s.now) {
          s.history.unshift({ qid: s.now.qid, song: s.now.song, by: s.now.by });
          s.history = s.history.slice(0, MAX_HISTORY);
        }
        s.now = { qid: item.qid, song: item.song, by: item.by, pos: 0, at: t + this.lead(), playing: true };
        s.next = null;
        changed = true;
        break;
      }
      case 'add': {
        if (!this.can(me.cid, 'add')) return deny('add');
        const songs = (Array.isArray(m.songs) ? m.songs : []).map(cleanSong).filter(Boolean);
        if (!songs.length) return;
        const room = MAX_QUEUE - s.queue.length;
        const items = songs.slice(0, Math.max(0, room)).map((song) => ({ qid: `q${s.seq++}`, song, by: me.cid }));
        if (!items.length) return deny('full');
        if (m.where === 'next') s.queue.unshift(...items);
        else s.queue.push(...items);
        this.note(items.length === 1
          ? { kind: 'add', name: me.name, title: items[0].song.title, artist: items[0].song.artist }
          : { kind: 'add', name: me.name, count: items.length });
        // Nothing playing yet, or the queue had run out: the first one starts.
        const ranOut = s.now && !s.now.playing && s.now.song.durationMs && s.now.pos >= s.now.song.durationMs - 250;
        if (!s.now || (ranOut && !m.play && m.where !== 'next')) {
          if (s.queue.length > items.length) {
            // Songs were already waiting: the session was paused, leave it so.
          } else {
            const [first] = s.queue.splice(s.queue.findIndex((x) => x.qid === items[0].qid), 1);
            if (s.now) s.history.unshift({ qid: s.now.qid, song: s.now.song, by: s.now.by });
            s.now = { qid: first.qid, song: first.song, by: first.by, pos: 0, at: t + this.lead(), playing: true };
          }
        } else if (m.play) {
          // "Play now": straight to the first added.
          const first = s.queue.findIndex((x) => x.qid === items[0].qid);
          if (first >= 0) {
            const [item] = s.queue.splice(first, 1);
            s.history.unshift({ qid: s.now.qid, song: s.now.song, by: s.now.by });
            s.now = { qid: item.qid, song: item.song, by: item.by, pos: 0, at: t + this.lead(), playing: true };
          }
        }
        s.next = null;
        changed = true;
        break;
      }
      case 'seed': {
        /* The host's own music, carried in when a session starts: the song
           playing, from where it is, and what was queued after it. Only into
           an empty session, so a late or repeated seed can't clobber it. */
        if (!this.isHost(me.cid)) return deny('seed');
        if (s.now || s.queue.length) return;
        const songs = (Array.isArray(m.songs) ? m.songs : []).map(cleanSong).filter(Boolean).slice(0, MAX_QUEUE);
        if (!songs.length) return;
        const [first, ...rest] = songs.map((song) => ({ qid: `q${s.seq++}`, song, by: me.cid }));
        const max = first.song.durationMs || Infinity;
        const at = t + this.lead();
        // The position was read when the seed was sent; carry it to `at`.
        const pos = Math.max(0, Math.min(max, (Number(m.pos) || 0) + (m.playing ? at - t + Math.min(1500, s.rtts[me.cid] || 0) / 2 : 0)));
        s.now = { qid: first.qid, song: first.song, by: first.by, pos, at, playing: !!m.playing };
        s.queue = rest;
        s.next = null;
        changed = true;
        break;
      }
      case 'remove': {
        const i = s.queue.findIndex((x) => x.qid === m.qid);
        if (i < 0) return;
        if (!this.isHost(me.cid) && s.queue[i].by !== me.cid) return deny('remove');
        s.queue.splice(i, 1);
        s.next = null;
        changed = true;
        break;
      }
      case 'move': {
        if (!this.isHost(me.cid) && !this.can(me.cid, 'add')) return deny('move');
        const i = s.queue.findIndex((x) => x.qid === m.qid);
        if (i < 0) return;
        const [item] = s.queue.splice(i, 1);
        const to = Math.max(0, Math.min(s.queue.length, Number(m.to) || 0));
        s.queue.splice(to, 0, item);
        s.next = null;
        changed = true;
        break;
      }
      case 'clear': {
        if (!this.isHost(me.cid)) return deny('clear');
        s.queue = [];
        s.next = null;
        changed = true;
        break;
      }
      case 'settings': {
        if (!this.isHost(me.cid)) return deny('settings');
        const v = m.settings || {};
        if (v.add === 'all' || v.add === 'host') s.settings.add = v.add;
        if (v.skip === 'all' || v.skip === 'host') s.settings.skip = v.skip;
        changed = true;
        break;
      }
      case 'host': {
        // Hand the role to someone else.
        if (!this.isHost(me.cid)) return deny('host');
        if (!this.members().some((x) => x.cid === m.cid)) return;
        s.hostId = m.cid;
        changed = true;
        break;
      }
      case 'kick': {
        if (!this.isHost(me.cid) || m.cid === me.cid) return deny('kick');
        for (const sock of this.ctx.getWebSockets()) {
          if (sock.deserializeAttachment()?.cid === m.cid) {
            this.send(sock, { t: 'kicked' });
            try { sock.close(4002, 'removed'); } catch { /* gone */ }
          }
        }
        changed = true;
        break;
      }
      case 'chat': {
        const text = clean(m.text, 400).replace(/\s+/g, ' ').trim();
        if (!text) return;
        if (!s.lastChat) s.lastChat = {};
        if (t - (s.lastChat[me.cid] || 0) < CHAT_GAP_MS) return;
        s.lastChat[me.cid] = t;
        this.note({ cid: me.cid, name: me.name, text });
        await this.save();
        return;
      }
      case 'react': {
        const e = clean(m.emoji, 8);
        if (e) this.broadcast({ t: 'react', cid: me.cid, name: me.name, emoji: e, at: t });
        return;
      }
      case 'end': {
        if (!this.isHost(me.cid)) return deny('end');
        s.ended = true;
        await this.save();
        await this.ctx.storage.deleteAlarm();
        for (const sock of this.ctx.getWebSockets()) {
          this.send(sock, { t: 'ended' });
          try { sock.close(4001, 'ended'); } catch { /* gone */ }
        }
        return;
      }
      default:
        return;
    }
    if (changed) {
      await this.save();
      await this.schedule();
      this.broadcastState();
    }
  }

  async webSocketClose(ws) {
    await this.gone(ws);
  }

  async webSocketError(ws) {
    await this.gone(ws);
  }

  async gone(ws) {
    await this.load();
    const s = this.s;
    if (!s || s.ended) return;
    const a = ws.deserializeAttachment() || {};
    const still = this.ctx.getWebSockets().filter((x) => x !== ws && x.readyState === 1);
    const stillHere = still.some((x) => x.deserializeAttachment()?.cid === a.cid);
    if (!stillHere) {
      delete s.rtts[a.cid];
      if (a.name) this.note({ kind: 'leave', name: a.name });
      if (a.cid === s.hostId) s.hostGoneAt = Date.now();
    }
    if (!still.length) s.emptySince = Date.now();
    await this.save();
    await this.schedule();
    const msg = JSON.stringify({ t: 'state', state: { ...this.view(), members: this.members().filter((m) => m.cid !== a.cid || stillHere) } });
    for (const x of still) { try { x.send(msg); } catch { /* closing */ } }
  }
}
