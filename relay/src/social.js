/* global WebSocketPair */
/* =========================================================================
 *  studio relay: accounts, profiles and friends
 *
 *  Accounts
 *    You sign in with Discord once per computer. Discord only answers "who
 *    is this"; the account belongs to the permanent Discord user ID, never
 *    the username, and everything on the profile is your own to change.
 *    At sign-in each computer registers its own key pair (P-256): the
 *    private half never leaves that computer, and from then on every request
 *    it makes is signed with it. Discord isn't asked again until you sign in
 *    on another computer.
 *
 *  Objects
 *    Directory   one instance: Discord ID, handle, friend code and Discord
 *                name (if you allow it) → account; sign-ins in progress.
 *    User        one per account: the profile, pictures, computers, friends,
 *                requests, and what you're playing. Your friends' cards and
 *                presence are kept here too, pushed by their objects as they
 *                change, so opening the app is one read.
 *
 *  Routes (all JSON unless noted)
 *    GET  /api/config                    { discordClientId }
 *    POST /api/auth/start  { pub, name } → { state, url }   (open url in a browser)
 *    GET  /auth/discord/callback         Discord sends the browser here
 *    POST /api/auth/claim  { state, sig } → { uid, did, isNew } once the browser is done
 *    *    /api/me/<op>                   signed by a computer of the account
 *    GET  /api/me/ws?uid=&did=           live updates (WebSocket, challenge signed)
 *    GET  /img/<uid>/<kind>/<v>          a profile picture or banner (public, cached)
 *
 *  A signed request carries x-studio-uid, x-studio-did, x-studio-ts and
 *  x-studio-sig: an ECDSA P-256 / SHA-256 signature (raw r||s, base64url) of
 *  "METHOD\nPATH\nTS\nSHA256(body) hex".
 * ========================================================================= */

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOGIN_TTL = 10 * 60_000;
const SKEW = 5 * 60_000;
const MAX_FRIENDS = 300;
const MAX_DEVICES = 10;
const REQ_PER_HOUR = 30;
const CHUNK = 120 * 1024;
const IMG_MAX = { avatar: 2 * 1024 * 1024, banner: 4 * 1024 * 1024 };
const MAX_EVENTS = 30;
const MAX_RECENT = 10;
const MAX_MSGS = 300;      // kept per conversation, oldest dropped first
const MSG_PAGE = 50;
const MSG_RATE = 40;       // messages a minute, across every conversation
const REACT_RATE = 60;     // reactions a minute
/* The reactions a song in a chat can get (the app has an animation for each). */
const REACTIONS = new Set(['heart', 'fire', 'pleading', 'crying']);
/* Covers for what friends see (now playing, pinned records, on repeat):
   small copies of the covers Studio shows, kept per person, oldest unused
   ones dropped past the cap. */
const ART_MAX = 400 * 1024;
const ART_KEEP = 80;

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => { const t = String(s || '').replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4)); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i); return out; };
const hexOf = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256hex = async (bytes) => hexOf(await crypto.subtle.digest('SHA-256', bytes));
const rand = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; };
const randCode = (n) => [...rand(n)].map((x) => ALPHA[x % ALPHA.length]).join('');
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n);
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' } });
const err = (status, error) => json({ ok: false, error }, status);
const httpsUrl = (u) => (/^https:\/\/[^\s"'<>]{1,500}$/.test(String(u || '')) ? String(u) : '');
const hexColour = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c).toLowerCase() : '');
const normHandle = (h) => String(h || '').trim().replace(/^@/, '').toLowerCase();
const validHandle = (h) => /^[a-z0-9_.]{2,20}$/.test(h) && !/^\.|\.$|\.\./.test(h);
const normCodeQ = (q) => { const s = String(q || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4)}` : ''; };

async function importPub(jwk) {
  return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
}
async function verifySig(jwk, data, sig) {
  try {
    const key = await importPub(jwk);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64u(sig), typeof data === 'string' ? enc.encode(data) : data);
  } catch { return false; }
}
const validJwk = (j) => j && j.kty === 'EC' && j.crv === 'P-256' && /^[A-Za-z0-9_-]{43}$/.test(j.x || '') && /^[A-Za-z0-9_-]{43}$/.test(j.y || '');

/* A song as friends see it. */
function cleanSong(s) {
  if (!s || typeof s !== 'object') return null;
  const title = clean(s.title, 200).trim();
  if (!title) return null;
  return {
    title, artist: clean(s.artist, 200), album: clean(s.album, 200),
    art: httpsUrl(s.art), durationMs: Math.max(0, Math.min(6 * 3600_000, Number(s.durationMs) || 0)),
    spotifyId: /^[A-Za-z0-9]{22}$/.test(String(s.spotifyId || '')) ? s.spotifyId : '',
  };
}

const page = (title, body) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0d;color:#f4f4f6;font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}.c{width:min(400px,calc(100vw - 32px));text-align:center}h1{font-size:22px;margin:0 0 8px}p{margin:0;color:#a6a6ae}</style>
</head><body><div class="c">${body}</div></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ===================================================== the Worker's part */

const ME_OPS = new Set(['state', 'profile', 'status', 'now', 'stats', 'img', 'art', 'request', 'accept', 'decline', 'cancel', 'remove', 'block', 'unblock', 'view', 'devices', 'account', 'msg', 'react', 'msgs', 'read']);

export async function handleSocial(req, env, url, parts) {
  const dir = () => env.DIR.get(env.DIR.idFromName('dir'));
  const user = (uid) => env.USER.get(env.USER.idFromName(uid));

  if (parts[0] === 'api' && parts[1] === 'config') return json({ ok: true, discordClientId: env.DISCORD_CLIENT_ID || '' });

  if (parts[0] === 'api' && parts[1] === 'auth' && parts[2] === 'start' && req.method === 'POST') {
    if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) return err(503, 'Discord sign-in isn’t set up on this relay yet.');
    const b = await req.json().catch(() => ({}));
    if (!validJwk(b.pub)) return err(400, 'Bad key.');
    const r = await dir().fetch('https://d/login/start', { method: 'POST', body: JSON.stringify({ pub: b.pub, name: clean(b.name, 60) }) });
    const { state } = await r.json();
    const auth = new URL('https://discord.com/oauth2/authorize');
    auth.searchParams.set('client_id', env.DISCORD_CLIENT_ID);
    auth.searchParams.set('response_type', 'code');
    auth.searchParams.set('scope', 'identify');
    auth.searchParams.set('redirect_uri', `${url.origin}/auth/discord/callback`);
    auth.searchParams.set('state', state);
    auth.searchParams.set('prompt', 'none');
    return json({ ok: true, state, url: auth.toString() });
  }

  if (parts[0] === 'auth' && parts[1] === 'discord' && parts[2] === 'callback') {
    return discordCallback(url, env, dir, user);
  }

  if (parts[0] === 'api' && parts[1] === 'auth' && parts[2] === 'claim' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    return dir().fetch('https://d/login/claim', { method: 'POST', body: JSON.stringify({ state: String(b.state || ''), sig: String(b.sig || '') }) });
  }

  if (parts[0] === 'api' && parts[1] === 'me' && parts[2] === 'ws') {
    if (req.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const uid = String(url.searchParams.get('uid') || '');
    if (!/^[a-z0-9]{16}$/.test(uid)) return new Response('Bad account', { status: 400 });
    return user(uid).fetch(new Request(`https://u/ws?did=${encodeURIComponent(url.searchParams.get('did') || '')}`, req));
  }

  if (parts[0] === 'api' && parts[1] === 'me' && ME_OPS.has(parts[2])) {
    const uid = String(req.headers.get('x-studio-uid') || '');
    if (!/^[a-z0-9]{16}$/.test(uid)) return err(401, 'Not signed in.');
    const rest = parts.slice(3).map(encodeURIComponent).join('/');
    // The signature covers the public path; the object checks it against that.
    return user(uid).fetch(new Request(`https://u/x/${parts[2]}${rest ? `/${rest}` : ''}${url.search}`, {
      method: req.method, headers: { ...Object.fromEntries(req.headers), 'x-studio-path': url.pathname + url.search }, body: req.method === 'GET' ? undefined : await req.arrayBuffer(),
    }));
  }

  if (parts[0] === 'art' && parts.length === 3) {
    const [, uid, h] = parts;
    if (!/^[a-z0-9]{16}$/.test(uid) || !/^[a-f0-9]{24}$/.test(h)) return new Response('Not found', { status: 404 });
    const cache = caches.default;
    const hit = await cache.match(req);
    if (hit) return hit;
    const res = await user(uid).fetch(`https://u/art?h=${h}`);
    if (res.status === 200) await cache.put(req, res.clone());
    return res;
  }
  if (parts[0] === 'img' && parts.length === 4) {
    const [, uid, kind, v] = parts;
    if (!/^[a-z0-9]{16}$/.test(uid) || !(kind in IMG_MAX) || !/^[a-z0-9]{1,16}$/.test(v)) return new Response('Not found', { status: 404 });
    const cache = caches.default;
    const hit = await cache.match(req);
    if (hit) return hit;
    const res = await user(uid).fetch(`https://u/img?kind=${kind}&v=${v}`);
    if (res.status === 200) await cache.put(req, res.clone());
    return res;
  }
  return null;
}

async function discordCallback(url, env, dir, user) {
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  const fail = (why) => page('Sign-in didn’t finish', `<h1>Sign-in didn’t finish</h1><p>${esc(why)} Go back to Studio and try again.</p>`);
  if (url.searchParams.get('error')) {
    // prompt=none can't skip the screen on a first visit: ask properly.
    if (url.searchParams.get('error') === 'consent_required' || url.searchParams.get('error') === 'interaction_required') {
      const again = new URL('https://discord.com/oauth2/authorize');
      for (const [k, v] of [['client_id', env.DISCORD_CLIENT_ID], ['response_type', 'code'], ['scope', 'identify'], ['redirect_uri', `${url.origin}/auth/discord/callback`], ['state', state]]) again.searchParams.set(k, v);
      return Response.redirect(again.toString(), 302);
    }
    return fail('Discord didn’t confirm the sign-in.');
  }
  const pending = await (await dir().fetch(`https://d/login/get?state=${encodeURIComponent(state)}`)).json();
  if (!pending?.ok) return fail('This sign-in link has expired.');

  let me;
  try {
    const tok = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: `${url.origin}/auth/discord/callback` }),
    }).then((r) => r.json());
    if (!tok?.access_token) return fail('Discord didn’t confirm the sign-in.');
    me = await fetch('https://discord.com/api/users/@me', { headers: { authorization: `Bearer ${tok.access_token}` } }).then((r) => r.json());
    // Done with Discord: the token isn't kept.
    fetch('https://discord.com/api/oauth2/token/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, token: tok.access_token }) }).catch(() => {});
  } catch { return fail('Couldn’t reach Discord.'); }
  if (!/^\d{15,22}$/.test(String(me?.id || ''))) return fail('Discord didn’t confirm the sign-in.');

  let uid = (await (await dir().fetch(`https://d/discord?id=${me.id}`)).json()).uid;
  const isNew = !uid;
  if (isNew) uid = [...rand(16)].map((x) => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('');
  const r = await user(uid).fetch('https://u/int/signin', { method: 'POST', body: JSON.stringify({ uid, isNew, discord: me, pub: pending.pub, name: pending.name, origin: url.origin }) });
  const out = await r.json();
  if (!out.ok) return fail(out.error || 'Couldn’t sign in.');
  if (isNew) await dir().fetch('https://d/discord/set', { method: 'POST', body: JSON.stringify({ id: me.id, uid }) });
  await dir().fetch('https://d/login/done', { method: 'POST', body: JSON.stringify({ state, uid, did: out.did, isNew }) });
  return page('Signed in to Studio', `<h1>You’re signed in</h1><p>Welcome${isNew ? '' : ' back'}, ${esc(me.global_name || me.username || '')}. Head back to Studio, it’s ready.</p>`);
}

/* ======================================================= the directory */

export class Directory {
  constructor(ctx) { this.ctx = ctx; this.st = ctx.storage; }

  async fetch(req) {
    const url = new URL(req.url);
    const p = url.pathname;
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const now = Date.now();

    if (p === '/login/start') {
      const state = b64u(rand(24));
      await this.st.put(`p:${state}`, { pub: body.pub, name: body.name, created: now });
      return json({ ok: true, state });
    }
    if (p === '/login/get') {
      const rec = await this.st.get(`p:${url.searchParams.get('state')}`);
      if (!rec || now - rec.created > LOGIN_TTL || rec.uid) return json({ ok: false });
      return json({ ok: true, pub: rec.pub, name: rec.name });
    }
    if (p === '/login/done') {
      const k = `p:${body.state}`;
      const rec = await this.st.get(k);
      if (rec) await this.st.put(k, { ...rec, uid: body.uid, did: body.did, isNew: !!body.isNew });
      return json({ ok: true });
    }
    if (p === '/login/claim') {
      // Only the computer that started it can collect it: it signs the state.
      const k = `p:${body.state}`;
      const rec = await this.st.get(k);
      if (!rec || now - rec.created > LOGIN_TTL) { if (rec) await this.st.delete(k); return json({ ok: false, error: 'expired' }, 404); }
      if (!(await verifySig(rec.pub, `claim:${body.state}`, body.sig))) return json({ ok: false, error: 'bad signature' }, 403);
      if (!rec.uid) return json({ ok: true, pending: true });
      await this.st.delete(k);
      return json({ ok: true, uid: rec.uid, did: rec.did, isNew: rec.isNew });
    }
    if (p === '/discord') return json({ uid: (await this.st.get(`d:${url.searchParams.get('id')}`)) || null });
    if (p === '/discord/set') { await this.st.put(`d:${body.id}`, body.uid); return json({ ok: true }); }

    if (p === '/handle/claim') {
      // Atomic here: one Directory, one request at a time.
      const h = normHandle(body.handle);
      if (!validHandle(h)) return json({ ok: false, error: 'Handles are 2 to 20 letters, numbers, dots or underscores.' });
      const owner = await this.st.get(`h:${h}`);
      if (owner && owner !== body.uid) return json({ ok: false, error: 'That handle is taken.' });
      if (body.old && normHandle(body.old) !== h && (await this.st.get(`h:${normHandle(body.old)}`)) === body.uid) await this.st.delete(`h:${normHandle(body.old)}`);
      await this.st.put(`h:${h}`, body.uid);
      return json({ ok: true, handle: h });
    }
    if (p === '/handle/free') {
      // The first free handle from a starting point: name, name1, name2…
      const base = (normHandle(body.base).replace(/[^a-z0-9_.]/g, '').replace(/^\.+|\.+$/g, '') || 'listener').slice(0, 16);
      for (let i = 0; i < 50; i += 1) {
        const h = i ? `${base}${i < 10 ? i : Math.floor(Math.random() * 9000) + 1000}` : base;
        if (validHandle(h) && !(await this.st.get(`h:${h}`))) { await this.st.put(`h:${h}`, body.uid); return json({ ok: true, handle: h }); }
      }
      return json({ ok: false });
    }
    if (p === '/code/new') {
      for (;;) { const c = `${randCode(4)}-${randCode(4)}`; if (!(await this.st.get(`c:${c}`))) { await this.st.put(`c:${c}`, body.uid); return json({ ok: true, code: c }); } }
    }
    if (p === '/dname') {
      const k = `n:${normHandle(body.name)}`;
      if (body.on) await this.st.put(k, body.uid);
      else if ((await this.st.get(k)) === body.uid) await this.st.delete(k);
      return json({ ok: true });
    }
    if (p === '/resolve') {
      const q = String(url.searchParams.get('q') || '');
      const code = normCodeQ(q);
      const uid = (code && (await this.st.get(`c:${code}`))) || (await this.st.get(`h:${normHandle(q)}`)) || (await this.st.get(`n:${normHandle(q)}`)) || null;
      return json({ uid });
    }
    if (p === '/forget') {
      for (const k of [`h:${normHandle(body.handle)}`, `c:${body.code}`, `d:${body.discordId}`, `n:${normHandle(body.dname)}`]) {
        if ((await this.st.get(k)) === body.uid) await this.st.delete(k);
      }
      return json({ ok: true });
    }
    return json({ ok: false }, 404);
  }
}

/* ============================================================ a person */

export class User {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.u = null; this.f = null; this.seen = new Map(); }

  async load() {
    if (!this.u) {
      this.u = (await this.ctx.storage.get('u')) || null; this.f = (await this.ctx.storage.get('f')) || {};
      // Private Listening became Online with sharing turned off.
      const st = this.u?.status;
      if (st?.mode === 'private') { st.mode = 'online'; st.share = false; }
    }
    return this.u;
  }
  async save() { await this.ctx.storage.put({ u: this.u, f: this.f }); }
  dir() { return this.env.DIR.get(this.env.DIR.idFromName('dir')); }
  peer(uid) { return this.env.USER.get(this.env.USER.idFromName(uid)); }
  async tell(uid, path, body) {
    try { const r = await this.peer(uid).fetch(`https://u/int/${path}`, { method: 'POST', body: JSON.stringify({ from: this.u.uid, ...body }) }); return await r.json(); } catch { return null; }
  }
  async chat(uid) { return (await this.ctx.storage.get(`c:${uid}`)) || []; }
  /* A reaction on a song in a chat: msg.reacts is { emoji: [uid, …] }.
     Several per person, each emoji once. Returns the message's reactions,
     or null when there's no such song message. */
  async react(withUid, id, emoji, who, on) {
    const list = await this.chat(withUid);
    const msg = list.find((x) => x.id === id);
    if (!msg || !msg.song) return null;
    const reacts = { ...(msg.reacts || {}) };
    const set = new Set(reacts[emoji] || []);
    if (on) set.add(who); else set.delete(who);
    if (set.size) reacts[emoji] = [...set]; else delete reacts[emoji];
    if (Object.keys(reacts).length) msg.reacts = reacts; else delete msg.reacts;
    await this.ctx.storage.put(`c:${withUid}`, list);
    return msg.reacts || {};
  }
  async forgetChat(uid) { await this.ctx.storage.delete(`c:${uid}`); if (this.u?.unread) delete this.u.unread[uid]; }
  event(kind, text) { this.u.events = [{ kind, text, at: Date.now() }, ...(this.u.events || [])].slice(0, MAX_EVENTS); }

  /* ---- what other people see ---- */
  imgUrl(kind) { const m = this.u.images?.[kind]; return m ? `${this.u.origin}/img/${this.u.uid}/${kind}/${m.v}` : null; }
  card() {
    const p = this.u.profile;
    return { uid: this.u.uid, name: p.name, handle: p.handle, avatar: this.imgUrl('avatar'), banner: this.imgUrl('banner'), acc: p.acc || '', acc2: p.acc ? p.acc2 || '' : '', custom: this.customNow(), customUntil: this.customNow() ? this.u.status.until || 0 : 0 };
  }
  customNow() { const s = this.u.status; return s.custom && (!s.until || s.until > Date.now()) ? s.custom : ''; }
  /* Connected right now. A socket that's closing still shows up in the list
     while its close is handled, so that one is left out. */
  live() { return this.ctx.getWebSockets().some((ws) => ws !== this.closing && ws.readyState === 1 && ws.deserializeAttachment()?.authed); }
  sharing() { const s = this.u.status; return s.mode !== 'invisible' && s.share !== false && this.u.profile.show.now !== false; }
  /* state: on (playing something they share), idle (around), off.
     st: the dot. online, away (chosen, or set by the app after 10 minutes
     without using the computer) or dnd. */
  presence() {
    const s = this.u.status;
    const last = this.sharing() && this.u.last ? { song: this.u.last.song, at: this.u.last.at } : null;
    if (s.mode === 'invisible' || !this.live()) return { state: 'off', last, seen: s.mode === 'invisible' ? 0 : this.u.seen || 0 };
    const st = s.mode === 'dnd' ? 'dnd' : s.mode === 'away' || s.auto ? 'away' : 'online';
    const n = this.u.now;
    if (n && n.playing && this.sharing()) return { state: 'on', st, song: n.song, pos: n.pos, at: n.at, playing: true, along: n.along || '', session: n.session || '' };
    return { state: 'idle', st, last };
  }
  async fanout(kind) {
    const body = kind === 'card' ? { card: this.card() } : { pres: this.presence() };
    const ids = Object.keys(this.f);
    // Friends' objects are separate; ask them all at once.
    for (let i = 0; i < ids.length; i += 25) await Promise.all(ids.slice(i, i + 25).map((id) => this.tell(id, kind, body)));
  }
  push(msg) {
    const s = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment()?.authed) { try { ws.send(s); } catch { /* closing */ } }
  }
  friendList() {
    return Object.entries(this.f).map(([uid, x]) => ({ uid, since: x.since, card: x.card, pres: x.pres || { state: 'off' } }));
  }
  selfView() {
    const u = this.u;
    return {
      uid: u.uid, code: u.code, card: this.card(), profile: u.profile, status: u.status,
      discord: { username: u.discord.username },
      devices: Object.entries(u.devices).map(([did, d]) => ({ did, name: d.name, added: d.added, seen: d.seen })),
      events: u.events || [],
      friends: this.friendList(),
      incoming: Object.entries(u.incoming || {}).map(([uid, x]) => ({ uid, at: x.at, card: x.card })),
      outgoing: Object.entries(u.outgoing || {}).map(([uid, x]) => ({ uid, at: x.at, card: x.card })),
      blocked: Object.entries(u.blocked || {}).map(([uid, x]) => ({ uid, at: x.at, name: x.name })),
      unread: Object.fromEntries(Object.entries(u.unread || {}).filter(([id, n]) => n > 0 && this.f[id])),
    };
  }

  /* ---- signatures ---- */
  async signed(req) {
    /* Why a request was refused matters to the app: an unknown computer is
       signed out, a wrong clock just needs correcting. */
    const did = req.headers.get('x-studio-did') || '';
    const dev = this.u?.devices?.[did];
    if (!dev) return { fail: 'gone' };
    const ts = Number(req.headers.get('x-studio-ts')) || 0;
    if (Math.abs(Date.now() - ts) > SKEW) return { fail: 'time' };
    const sig = req.headers.get('x-studio-sig') || '';
    if (this.seen.has(sig)) return { fail: 'sig' };
    const body = new Uint8Array(await req.arrayBuffer());
    const msg = `${req.method}\n${req.headers.get('x-studio-path')}\n${ts}\n${await sha256hex(body)}`;
    if (!(await verifySig(dev.pub, msg, sig))) return { fail: 'sig' };
    this.seen.set(sig, ts);
    if (this.seen.size > 500) for (const [k, t] of this.seen) if (Date.now() - t > SKEW) this.seen.delete(k);
    dev.seen = Date.now();
    return { did, body };
  }

  async fetch(req) {
    const url = new URL(req.url);
    const p = url.pathname;
    await this.load();
    if (p.startsWith('/int/')) return this.internal(p.slice(5), await req.json().catch(() => ({})));
    if (p === '/img') return this.serveImage(url.searchParams.get('kind'), url.searchParams.get('v'));
    if (p === '/art') return this.serveArt(url.searchParams.get('h'));
    if (p === '/ws') return this.socket(req, url);
    if (p.startsWith('/x/')) {
      const auth = this.u ? await this.signed(req) : { fail: 'gone' };
      if (auth.fail) return json({ ok: false, error: 'Not signed in.', reason: auth.fail, now: Date.now() }, 401);
      return this.op(p.slice(3).split('/'), req, auth, url);
    }
    return err(404, 'Not found');
  }

  /* ---- sign-in on a computer ---- */
  async signin(b) {
    const d = b.discord;
    const did = [...rand(10)].map((x) => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('');
    const now = Date.now();
    if (!this.u) {
      if (!b.isNew) return { ok: false, error: 'That account couldn’t be found.' };
      this.u = {
        uid: b.uid, created: now, origin: b.origin,
        discord: { id: d.id, username: d.username || '' },
        profile: { name: clean(d.global_name || d.username || 'Listener', 32), handle: '', about: '', acc: d.accent_color ? `#${Number(d.accent_color).toString(16).padStart(6, '0')}` : '', pins: [], show: { now: true, pins: true, rep: true, recent: true, stats: true }, findByDiscord: false },
        code: '', images: {}, devices: {}, status: { mode: 'online', share: true, auto: false, custom: '', until: 0 },
        now: null, last: null, recent: [], stats: null, events: [], incoming: {}, outgoing: {}, blocked: {}, rate: [], seen: 0,
      };
      this.f = {};
      const h = await (await this.dir().fetch('https://d/handle/free', { method: 'POST', body: JSON.stringify({ base: d.username, uid: b.uid }) })).json();
      this.u.profile.handle = h.handle || '';
      this.u.code = (await (await this.dir().fetch('https://d/code/new', { method: 'POST', body: JSON.stringify({ uid: b.uid }) })).json()).code;
      // The Discord picture and banner to start with; yours to change.
      const cdn = (kind, hash, size) => `https://cdn.discordapp.com/${kind}/${d.id}/${hash}.${String(hash).startsWith('a_') ? 'gif' : 'png'}?size=${size}`;
      if (d.avatar) await this.storeImage('avatar', await fetch(cdn('avatars', d.avatar, 512)).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null));
      if (d.banner) await this.storeImage('banner', await fetch(cdn('banners', d.banner, 1024)).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null));
    }
    if (Object.keys(this.u.devices).length >= MAX_DEVICES) {
      // The longest-unused computer makes room.
      const oldest = Object.entries(this.u.devices).sort((a, c) => (a[1].seen || a[1].added) - (c[1].seen || c[1].added))[0];
      if (oldest) delete this.u.devices[oldest[0]];
    }
    this.u.origin = b.origin;
    this.u.discord.username = d.username || this.u.discord.username;
    this.u.devices[did] = { name: clean(b.name, 60) || 'A computer', pub: b.pub, added: now, seen: now };
    this.event('signin', `Signed in on ${clean(b.name, 60) || 'a computer'}`);
    await this.save();
    this.push({ t: 'security', text: `New sign-in on ${clean(b.name, 60) || 'a computer'}`, self: this.selfView() });
    return { ok: true, did };
  }

  /* ---- pictures ---- */
  async storeImage(kind, buf) {
    if (!buf || !(kind in IMG_MAX)) return { ok: false, error: 'No picture.' };
    const bytes = new Uint8Array(buf);
    if (bytes.length > IMG_MAX[kind]) return { ok: false, error: `That picture is over ${IMG_MAX[kind] / 1048576} MB.` };
    const type = bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png'
      : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg'
        : bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 ? 'image/gif'
          : bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50 ? 'image/webp' : '';
    if (!type) return { ok: false, error: 'Pictures can be PNG, JPG, WebP or GIF.' };
    const old = this.u.images[kind];
    const v = Date.now().toString(36);
    const n = Math.ceil(bytes.length / CHUNK);
    const puts = {};
    for (let i = 0; i < n; i += 1) puts[`i:${kind}:${v}:${i}`] = bytes.slice(i * CHUNK, (i + 1) * CHUNK);
    const keys = Object.keys(puts);
    for (let i = 0; i < keys.length; i += 100) await this.ctx.storage.put(Object.fromEntries(keys.slice(i, i + 100).map((k) => [k, puts[k]])));
    this.u.images[kind] = { v, type, n, size: bytes.length };
    if (old) await this.ctx.storage.delete(Array.from({ length: old.n }, (_, i) => `i:${kind}:${old.v}:${i}`));
    return { ok: true };
  }
  async serveImage(kind, v) {
    const m = this.u?.images?.[kind];
    if (!m || m.v !== v) return new Response('Not found', { status: 404 });
    const parts = await this.ctx.storage.get(Array.from({ length: m.n }, (_, i) => `i:${kind}:${v}:${i}`));
    const out = new Uint8Array(m.size);
    let o = 0;
    for (let i = 0; i < m.n; i += 1) { const c = parts.get(`i:${kind}:${v}:${i}`); if (!c) return new Response('Not found', { status: 404 }); out.set(c, o); o += c.length; }
    return new Response(out, { headers: { 'content-type': m.type, 'cache-control': 'public, max-age=31536000, immutable', 'access-control-allow-origin': '*' } });
  }

  /* ---- covers ---- */
  async storeArt(buf) {
    const bytes = new Uint8Array(buf || []);
    if (!bytes.length || bytes.length > ART_MAX) return { ok: false, error: 'That cover is too big.' };
    const type = bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg'
      : bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50 ? 'image/webp' : '';
    if (!type) return { ok: false, error: 'Covers can be JPG, PNG or WebP.' };
    const h = (await sha256hex(bytes)).slice(0, 24);
    const art = this.u.art || (this.u.art = {});
    if (!art[h]) {
      const n = Math.ceil(bytes.length / CHUNK);
      const puts = {};
      for (let i = 0; i < n; i += 1) puts[`a:${h}:${i}`] = bytes.slice(i * CHUNK, (i + 1) * CHUNK);
      await this.ctx.storage.put(puts);
      art[h] = { n, size: bytes.length, type, used: Date.now() };
      const keys = Object.keys(art);
      if (keys.length > ART_KEEP) {
        // The longest unused go; anything pinned is kept.
        const pinned = new Set((this.u.profile.pins || []).map((x) => String(x.art || '').split('/').pop()));
        const drop = keys.filter((k) => !pinned.has(k) && k !== h).sort((a, b) => art[a].used - art[b].used).slice(0, keys.length - ART_KEEP);
        for (const k of drop) { await this.ctx.storage.delete(Array.from({ length: art[k].n }, (_, i) => `a:${k}:${i}`)); delete art[k]; }
      }
    } else art[h].used = Date.now();
    return { ok: true, url: `${this.u.origin}/art/${this.u.uid}/${h}` };
  }
  async serveArt(h) {
    const m = this.u?.art?.[h];
    if (!m) return new Response('Not found', { status: 404 });
    const parts = await this.ctx.storage.get(Array.from({ length: m.n }, (_, i) => `a:${h}:${i}`));
    const out = new Uint8Array(m.size);
    let o = 0;
    for (let i = 0; i < m.n; i += 1) { const c = parts.get(`a:${h}:${i}`); if (!c) return new Response('Not found', { status: 404 }); out.set(c, o); o += c.length; }
    return new Response(out, { headers: { 'content-type': m.type, 'cache-control': 'public, max-age=31536000, immutable', 'access-control-allow-origin': '*' } });
  }

  /* ---- live connection ---- */
  socket(req, url) {
    if (req.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const did = String(url.searchParams.get('did') || '');
    if (!this.u?.devices?.[did]) return new Response('Not signed in', { status: 401 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    const nonce = b64u(rand(24));
    // The challenge goes out when the app says it's listening ({ t: 'start' }).
    server.serializeAttachment({ did, authed: false, nonce });
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, raw) {
    await this.load();
    let m; try { m = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    const a = ws.deserializeAttachment() || {};
    if (!a.authed) {
      if (m?.t === 'start' && a.nonce) { ws.send(JSON.stringify({ t: 'challenge', nonce: a.nonce })); return; }
      const dev = this.u?.devices?.[a.did];
      if (m?.t !== 'auth' || !dev || !(await verifySig(dev.pub, `ws:${this.u.uid}:${a.did}:${a.nonce}`, m.sig))) { try { ws.close(4401, 'not signed in'); } catch { /* gone */ } return; }
      const wasLive = this.live();
      ws.serializeAttachment({ ...a, authed: true });
      dev.seen = Date.now();
      await this.save();
      ws.send(JSON.stringify({ t: 'hello', self: this.selfView() }));
      if (!wasLive) await this.fanout('pres');
      return;
    }
    if (m?.t === 'ping') ws.send(JSON.stringify({ t: 'pong', at: Date.now() }));
  }
  async webSocketClose(ws) { await this.left(ws); }
  async webSocketError(ws) { await this.left(ws); }
  async left(ws) {
    await this.load();
    if (!this.u || !ws.deserializeAttachment()?.authed) return;
    this.closing = ws;
    try {
      if (this.live()) return;
      this.u.seen = Date.now();
      if (this.u.now?.playing) this.u.last = { song: this.u.now.song, at: Date.now() };
      this.u.now = null;
      await this.save();
      await this.fanout('pres');
    } finally { this.closing = null; }
  }

  /* ---- from friends' objects ---- */
  async internal(op, b) {
    if (op === 'signin') return json(await this.signin(b));
    if (!this.u) return json({ ok: false, gone: true });
    const from = String(b.from || '');
    const now = Date.now();
    switch (op) {
      case 'request': {
        if (this.u.blocked[from]) return json({ ok: true }); // looks the same, goes nowhere
        if (this.f[from]) return json({ ok: true, already: true, card: this.card() });
        if (Object.keys(this.u.incoming).length >= 200) return json({ ok: false, error: 'They have too many requests waiting.' });
        this.u.incoming[from] = { at: now, card: b.card };
        await this.save();
        this.push({ t: 'self', self: this.selfView(), note: { kind: 'request', name: b.card?.name } });
        return json({ ok: true, card: this.card() });
      }
      case 'accepted': {
        if (!this.u.outgoing[from]) return json({ ok: false });
        delete this.u.outgoing[from];
        this.f[from] = { since: now, card: b.card, pres: b.pres };
        await this.save();
        this.push({ t: 'self', self: this.selfView(), note: { kind: 'accepted', name: b.card?.name } });
        return json({ ok: true, card: this.card(), pres: this.presence() });
      }
      case 'cancel': delete this.u.incoming[from]; await this.save(); this.push({ t: 'self', self: this.selfView() }); return json({ ok: true });
      case 'unfriend': delete this.f[from]; delete this.u.incoming[from]; delete this.u.outgoing[from]; await this.forgetChat(from); await this.save(); this.push({ t: 'self', self: this.selfView() }); return json({ ok: true });
      case 'msg': {
        // Only friends can write, and only what a friend's app could send.
        if (!this.f[from] || this.u.blocked[from]) return json({ ok: false, error: 'You’re not friends any more.' });
        const msg = b.msg;
        if (!msg || msg.from !== from) return json({ ok: false });
        const list = await this.chat(from);
        if (!list.some((x) => x.id === msg.id)) list.push(msg);
        await this.ctx.storage.put(`c:${from}`, list.slice(-MAX_MSGS));
        this.u.unread = this.u.unread || {};
        this.u.unread[from] = (this.u.unread[from] || 0) + 1;
        await this.save();
        this.push({ t: 'msg', uid: from, msg, unread: this.u.unread[from] });
        return json({ ok: true });
      }
      case 'react': {
        if (!this.f[from] || this.u.blocked[from]) return json({ ok: false, error: 'You’re not friends any more.' });
        if (!REACTIONS.has(b.emoji)) return json({ ok: false });
        const reacts = await this.react(from, String(b.id || ''), b.emoji, from, !!b.on);
        if (!reacts) return json({ ok: false, error: 'That song isn’t in your chat any more.' });
        this.push({ t: 'react', uid: from, id: b.id, reacts, by: from, emoji: b.emoji, on: !!b.on });
        return json({ ok: true });
      }
      case 'card': if (this.f[from]) { this.f[from].card = b.card; await this.save(); this.push({ t: 'card', uid: from, card: b.card }); } return json({ ok: true });
      case 'pres': if (this.f[from]) { this.f[from].pres = b.pres; await this.save(); this.push({ t: 'pres', uid: from, pres: b.pres }); } return json({ ok: true });
      case 'view': {
        const viewer = String(b.viewer || '');
        if (viewer !== this.u.uid && !this.f[viewer]) return json({ ok: false, error: 'Only friends can see this profile.' });
        const sh = this.u.profile.show;
        const pres = this.presence();
        return json({
          ok: true, card: this.card(), about: this.u.profile.about, pins: sh.pins !== false ? this.u.profile.pins : [], pres,
          since: viewer === this.u.uid ? this.u.created : this.f[viewer]?.since,
          recent: sh.recent !== false && this.u.status.mode !== 'invisible' && this.u.status.share !== false ? this.u.recent : [],
          stats: sh.stats !== false || sh.rep !== false ? { ...(sh.stats !== false ? { year: this.u.stats?.year || null, arts: this.u.stats?.arts || [] } : {}), ...(sh.rep !== false ? { rep: this.u.stats?.rep || [] } : {}) } : null,
        });
      }
      default: return json({ ok: false }, 404);
    }
  }

  /* ---- the signed-in app ---- */
  async op(parts, req, auth, url) {
    const [op, arg] = parts;
    const m = req.method;
    let b = {};
    if (m !== 'GET' && !((op === 'img' || op === 'art') && m === 'PUT')) { try { b = JSON.parse(new TextDecoder().decode(auth.body) || '{}'); } catch { b = {}; } }
    const u = this.u;
    const done = async (extra = {}) => { await this.save(); return json({ ok: true, self: this.selfView(), ...extra }); };

    switch (op) {
      case 'state': await this.save(); return json({ ok: true, self: this.selfView() });

      case 'profile': {
        if (m !== 'PUT') break;
        const p = u.profile;
        if (typeof b.name === 'string') p.name = clean(b.name, 32).trim() || p.name;
        if (typeof b.about === 'string') p.about = clean(b.about, 160);
        if (b.acc !== undefined) p.acc = hexColour(b.acc);
        if (b.acc2 !== undefined) p.acc2 = hexColour(b.acc2);
        if (Array.isArray(b.pins)) p.pins = b.pins.slice(0, 3).map((x) => ({ name: clean(x?.name, 120), artist: clean(x?.artist, 120), art: httpsUrl(x?.art) })).filter((x) => x.name);
        if (b.show && typeof b.show === 'object') for (const k of ['now', 'pins', 'rep', 'recent', 'stats']) if (typeof b.show[k] === 'boolean') p.show[k] = b.show[k];
        if (typeof b.handle === 'string' && normHandle(b.handle) !== p.handle) {
          const r = await (await this.dir().fetch('https://d/handle/claim', { method: 'POST', body: JSON.stringify({ handle: b.handle, old: p.handle, uid: u.uid }) })).json();
          if (!r.ok) return err(409, r.error);
          p.handle = r.handle;
        }
        if (typeof b.findByDiscord === 'boolean' && b.findByDiscord !== p.findByDiscord) {
          p.findByDiscord = b.findByDiscord;
          await this.dir().fetch('https://d/dname', { method: 'POST', body: JSON.stringify({ name: u.discord.username, uid: u.uid, on: p.findByDiscord }) });
        }
        await this.save();
        await this.fanout('card');
        await this.fanout('pres');
        return done();
      }

      case 'img': {
        if (!(arg in IMG_MAX)) break;
        if (m === 'PUT') { const r = await this.storeImage(arg, auth.body); if (!r.ok) return err(400, r.error); }
        else if (m === 'DELETE') { const old = u.images[arg]; if (old) { await this.ctx.storage.delete(Array.from({ length: old.n }, (_, i) => `i:${arg}:${old.v}:${i}`)); delete u.images[arg]; } }
        else break;
        await this.save();
        await this.fanout('card');
        return done();
      }

      case 'status': {
        if (m !== 'PUT') break;
        const before = JSON.stringify(u.status);
        if (b.mode === 'private') { u.status.mode = 'online'; u.status.share = false; }
        else if (['online', 'away', 'dnd', 'invisible'].includes(b.mode)) u.status.mode = b.mode;
        if (typeof b.share === 'boolean') u.status.share = b.share;
        if (typeof b.auto === 'boolean') u.status.auto = b.auto;
        const cardBefore = JSON.stringify(this.card());
        if (typeof b.custom === 'string') { u.status.custom = clean(b.custom, 80).trim(); u.status.until = Math.max(0, Number(b.until) || 0); }
        await this.save();
        // Going away on its own is only the dot: friends' cards stay as they are.
        if (JSON.stringify(this.card()) !== cardBefore) await this.fanout('card');
        if (JSON.stringify(u.status) !== before) await this.fanout('pres');
        return done();
      }

      case 'now': {
        if (m !== 'PUT') break;
        const song = cleanSong(b.song);
        const was = u.now;
        if (!song) { if (was?.playing) u.last = { song: was.song, at: Date.now() }; u.now = null; }
        else {
          const same = was && was.song.title === song.title && was.song.artist === song.artist;
          if (!same && this.sharing()) {
            u.recent = [{ song, at: Date.now() }, ...(u.recent || []).filter((r) => !(r.song.title === song.title && r.song.artist === song.artist))].slice(0, MAX_RECENT);
          }
          if (!b.playing && was?.playing) u.last = { song, at: Date.now() };
          u.now = { song, pos: Math.max(0, Number(b.pos) || 0), at: Date.now(), playing: !!b.playing, along: clean(b.along, 40), session: /^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(String(b.session || '')) ? b.session : '' };
          if (b.playing) u.last = { song, at: Date.now() };
        }
        await this.save();
        await this.fanout('pres');
        return json({ ok: true });
      }

      case 'art': {
        if (m !== 'PUT') break;
        const r = await this.storeArt(auth.body);
        if (!r.ok) return err(400, r.error);
        await this.save();
        return json({ ok: true, url: r.url });
      }

      case 'stats': {
        if (m !== 'PUT') break;
        const songs = (xs, n) => (Array.isArray(xs) ? xs : []).slice(0, n).map((x) => ({ ...cleanSong(x), plays: Math.max(0, Number(x?.plays) || 0) })).filter((x) => x.title);
        u.stats = {
          rep: songs(b.rep, 5),
          arts: (Array.isArray(b.arts) ? b.arts : []).slice(0, 5).map((x) => ({ name: clean(x?.name, 120), img: httpsUrl(x?.img) })).filter((x) => x.name),
          year: b.year ? { minutes: Math.max(0, Number(b.year.minutes) || 0), top: clean(b.year.top, 120), streak: Math.max(0, Number(b.year.streak) || 0), y: Number(b.year.y) || 0 } : null,
          at: Date.now(),
        };
        await this.save();
        return json({ ok: true });
      }

      case 'request': {
        if (m !== 'POST') break;
        const now = Date.now();
        u.rate = (u.rate || []).filter((t) => now - t < 3_600_000);
        if (u.rate.length >= REQ_PER_HOUR) return err(429, 'That’s a lot of requests. Try again in a while.');
        u.rate.push(now);
        const q = clean(b.q, 64).trim();
        if (!q) return err(400, 'Type a handle or friend code.');
        const target = (await (await this.dir().fetch(`https://d/resolve?q=${encodeURIComponent(q)}`)).json()).uid;
        if (!target) return err(404, `Nobody goes by ${q.startsWith('@') ? q : `@${normHandle(q)}`}.`);
        if (target === u.uid) return err(400, 'That’s you.');
        if (this.f[target]) return err(409, 'You’re already friends.');
        if (Object.keys(this.f).length >= MAX_FRIENDS) return err(409, `You can have up to ${MAX_FRIENDS} friends.`);
        if (u.blocked[target]) return err(409, 'You’ve blocked them. Unblock them first.');
        if (u.incoming[target]) return this.op(['accept', target], req, auth, url);
        const r = await this.tell(target, 'request', { card: this.card() });
        if (!r?.ok) return err(409, r?.error || 'Couldn’t send that request.');
        if (r.already) { this.f[target] = this.f[target] || { since: now, card: r.card, pres: { state: 'off' } }; return done(); }
        u.outgoing[target] = { at: now, card: r.card || null };
        return done();
      }
      case 'accept': {
        const from = arg || b.uid;
        const inc = u.incoming[from];
        if (!inc) return err(404, 'That request isn’t there any more.');
        if (Object.keys(this.f).length >= MAX_FRIENDS) return err(409, `You can have up to ${MAX_FRIENDS} friends.`);
        delete u.incoming[from];
        const r = await this.tell(from, 'accepted', { card: this.card(), pres: this.presence() });
        if (!r?.ok) { await this.save(); return err(409, 'They cancelled that request.'); }
        this.f[from] = { since: Date.now(), card: r.card || inc.card, pres: r.pres || { state: 'off' } };
        return done();
      }
      case 'decline': delete u.incoming[b.uid]; return done();
      case 'cancel': delete u.outgoing[b.uid]; await this.tell(b.uid, 'cancel', {}); return done();
      case 'remove': delete this.f[b.uid]; await this.forgetChat(b.uid); await this.tell(b.uid, 'unfriend', {}); return done();

      case 'msg': {
        if (m !== 'POST') break;
        const to = String(b.to || '');
        if (!this.f[to]) return err(403, 'You can only message friends.');
        const text = clean(b.text, 1000).trim();
        const song = cleanSong(b.song);
        if (!text && !song) return err(400, 'That message is empty.');
        const t = Date.now();
        u.msgRate = (u.msgRate || []).filter((x) => t - x < 60_000);
        if (u.msgRate.length >= MSG_RATE) return err(429, 'Slow down a little, then try again.');
        u.msgRate.push(t);
        const msg = { id: `${t.toString(36)}${Math.random().toString(36).slice(2, 8)}`, from: u.uid, at: t, ...(text ? { text } : {}), ...(song ? { song } : {}) };
        const r = await this.tell(to, 'msg', { msg });
        if (!r?.ok) { await this.save(); return err(409, r?.error || 'That didn’t send. Try again.'); }
        const list = await this.chat(to);
        list.push(msg);
        await this.ctx.storage.put(`c:${to}`, list.slice(-MAX_MSGS));
        await this.save();
        // Your other computers see it too.
        this.push({ t: 'msg', uid: to, msg, unread: u.unread?.[to] || 0 });
        return json({ ok: true, msg });
      }
      case 'react': {
        if (m !== 'POST') break;
        const to = String(b.to || '');
        if (!this.f[to]) return err(403, 'You can only react in a chat with a friend.');
        const emoji = String(b.emoji || '');
        if (!REACTIONS.has(emoji)) return err(400, 'That reaction isn’t one Studio has.');
        const id = String(b.id || '');
        const on = b.on !== false;
        const t = Date.now();
        u.reactRate = (u.reactRate || []).filter((x) => t - x < 60_000);
        if (u.reactRate.length >= REACT_RATE) return err(429, 'Slow down a little, then try again.');
        u.reactRate.push(t);
        if (!(await this.chat(to)).some((x) => x.id === id && x.song)) return err(404, 'That song isn’t in this chat any more.');
        // Theirs first, so both copies only ever change together.
        const r = await this.tell(to, 'react', { id, emoji, on });
        if (!r?.ok) { await this.save(); return err(409, r?.error || 'That reaction didn’t go through. Try again.'); }
        const reacts = await this.react(to, id, emoji, u.uid, on);
        await this.save();
        // Your other computers see it too.
        this.push({ t: 'react', uid: to, id, reacts, by: u.uid, emoji, on });
        return json({ ok: true, reacts });
      }
      case 'msgs': {
        if (m !== 'GET' || !arg) break;
        if (!this.f[arg]) return err(403, 'You can only message friends.');
        const before = Number(url.searchParams.get('before')) || Infinity;
        const all = (await this.chat(arg)).filter((x) => x.at < before);
        return json({ ok: true, msgs: all.slice(-MSG_PAGE), more: all.length > MSG_PAGE });
      }
      case 'read': {
        if (m !== 'POST') break;
        const who = String(b.uid || '');
        if (u.unread?.[who]) { u.unread[who] = 0; await this.save(); }
        this.push({ t: 'read', uid: who });
        return json({ ok: true });
      }
      case 'block': {
        const who = String(b.uid || '');
        const name = this.f[who]?.card?.name || u.incoming[who]?.card?.name || u.outgoing[who]?.card?.name || '';
        delete this.f[who]; delete u.incoming[who]; delete u.outgoing[who];
        await this.forgetChat(who);
        u.blocked[who] = { at: Date.now(), name };
        await this.tell(who, 'unfriend', {});
        return done();
      }
      case 'unblock': delete u.blocked[b.uid]; return done();

      case 'view': {
        if (!arg) break;
        if (arg === u.uid) return this.internal('view', { viewer: u.uid });
        if (!this.f[arg]) return err(403, 'Only friends can see this profile.');
        const r = await this.tell(arg, 'view', { viewer: u.uid });
        return json(r || { ok: false, error: 'Couldn’t load that profile.' });
      }

      case 'devices': {
        if (m !== 'DELETE' || !arg) break;
        const dev = u.devices[arg];
        if (!dev) return err(404, 'That computer isn’t signed in.');
        delete u.devices[arg];
        this.event('signout', arg === auth.did ? `Signed out on ${dev.name}` : `Removed ${dev.name}`);
        for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment()?.did === arg) { try { ws.send(JSON.stringify({ t: 'signedout' })); ws.close(4403, 'removed'); } catch { /* gone */ } }
        await this.save();
        this.push({ t: 'self', self: this.selfView() });
        return json({ ok: true });
      }

      case 'account': {
        if (m !== 'DELETE') break;
        // Everyone forgets you, then you're gone.
        const all = [...Object.keys(this.f), ...Object.keys(u.incoming), ...Object.keys(u.outgoing)];
        for (const id of new Set(all)) await this.tell(id, 'unfriend', {});
        await this.dir().fetch('https://d/forget', { method: 'POST', body: JSON.stringify({ uid: u.uid, handle: u.profile.handle, code: u.code, discordId: u.discord.id, dname: u.discord.username }) });
        for (const ws of this.ctx.getWebSockets()) { try { ws.send(JSON.stringify({ t: 'signedout' })); ws.close(4403, 'deleted'); } catch { /* gone */ } }
        await this.ctx.storage.deleteAll();
        this.u = null; this.f = {};
        return json({ ok: true });
      }
      default:
    }
    return err(400, 'Not something this relay does.');
  }
}
