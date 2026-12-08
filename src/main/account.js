/* =========================================================================
 *  studio — your Studio account, on this computer (main process)
 *
 *  Signing in happens in your browser, with Discord, once per computer.
 *  Before it starts, this computer makes its own key pair. The relay keeps
 *  the public half; the private half stays here, encrypted with Windows' own
 *  protection (safeStorage), so a copy of the file is no use on another
 *  machine. Every request the app makes is signed with it, which is how the
 *  relay knows it's you without a password or a token that could leak.
 *
 *  The renderer never sees the key. It asks for signed requests (only to
 *  the account's own routes) and for the one signature the live connection
 *  needs, and nothing else.
 *
 *  Kept in studio-account.json: { relay, uid, did, pub, key: { enc, data } }.
 * ========================================================================= */

import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { app, BrowserWindow, nativeImage, net, powerMonitor, safeStorage, shell } from 'electron';
import { resolveCoverFilePath, mirroredFrom } from './coverArtStore.js';

const file = () => path.join(app.getPath('userData'), 'studio-account.json');
const CLAIM_EVERY = 2000;
const CLAIM_FOR = 10 * 60_000;

let acct = null; // { relay, uid, did, pub, priv (KeyObject) }
let skew = 0;    // the server's clock minus this computer's, learned when it says ours is off

function load() {
  if (acct) return acct;
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!raw?.uid || !raw?.did || !raw?.key?.data) return null;
    const pem = raw.key.enc === 'safe'
      ? safeStorage.decryptString(Buffer.from(raw.key.data, 'base64'))
      : Buffer.from(raw.key.data, 'base64').toString('utf8');
    acct = { relay: raw.relay, uid: raw.uid, did: raw.did, pub: raw.pub, priv: crypto.createPrivateKey(pem) };
    return acct;
  } catch (e) {
    console.error('[account] could not read this computer’s key', e?.message || e);
    return null;
  }
}

function save(a) {
  const pem = a.priv.export({ type: 'pkcs8', format: 'pem' });
  const safe = safeStorage.isEncryptionAvailable();
  if (!safe) console.warn('[account] secure storage unavailable here; the key is kept unencrypted');
  const key = safe ? { enc: 'safe', data: safeStorage.encryptString(pem).toString('base64') } : { enc: 'plain', data: Buffer.from(pem).toString('base64') };
  const tmp = `${file()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ relay: a.relay, uid: a.uid, did: a.did, pub: a.pub, key }), { mode: 0o600 });
  fs.renameSync(tmp, file());
  acct = a;
}

function forget() {
  acct = null;
  try { fs.unlinkSync(file()); } catch { /* not there */ }
}

const sign = (priv, msg) => crypto.sign('sha256', Buffer.from(msg), { key: priv, dsaEncoding: 'ieee-p1363' }).toString('base64url');
const doFetch = (url, opts) => (net?.fetch ? net.fetch(url, opts) : fetch(url, opts));
const computerName = () => {
  const n = String(os.hostname() || '').trim();
  return (n && n.toLowerCase() !== 'localhost' ? n : 'This computer').slice(0, 60);
};

/** A signed request to the account's own routes. */
async function call(method, p, body, raw, type, retried = false) {
  const a = load();
  if (!a) return { ok: false, status: 401, error: 'Not signed in.' };
  if (!/^\/api\/me\/[a-z]+(\/[A-Za-z0-9_-]+)?(\?before=\d{1,16})?$/.test(String(p))) return { ok: false, status: 400, error: 'Not an account route.' };
  const bytes = raw ? Buffer.from(raw) : body === undefined ? Buffer.alloc(0) : Buffer.from(JSON.stringify(body));
  const ts = String(Date.now() + skew);
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');
  const headers = {
    'x-studio-uid': a.uid, 'x-studio-did': a.did, 'x-studio-ts': ts,
    'x-studio-sig': sign(a.priv, `${method}\n${p}\n${ts}\n${hash}`),
    'content-type': type || 'application/json',
  };
  try {
    const r = await doFetch(`${a.relay}${p}`, { method, headers, body: method === 'GET' ? undefined : bytes });
    const j = await r.json().catch(() => ({}));
    // This computer's clock is off: sign again on the server's time.
    if (r.status === 401 && j.reason === 'time' && !retried && Number(j.now)) { skew = Number(j.now) - Date.now(); return call(method, p, body, raw, type, true); }
    // The relay no longer knows this computer (removed elsewhere, or the
    // account was deleted): sign out here too. Nothing else signs you out.
    if (r.status === 401 && j.reason === 'gone') { forget(); notifySignedOut(); }
    return { status: r.status, ...j, ok: r.ok && j.ok !== false };
  } catch (e) {
    return { ok: false, status: 0, offline: true, error: 'Couldn’t reach Studio’s server.' };
  }
}

function notifySignedOut() {
  for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('account:signedOut'); } catch { /* closed */ } }
}

let signing = null; // { cancel }

async function signIn(relayUrl) {
  const relay = String(relayUrl || '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(relay)) return { ok: false, error: 'No server set for Studio accounts.' };
  if (signing) signing.cancel();
  // A new key for this computer, kept only if the sign-in finishes.
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const pub = { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
  /* Not reaching the server and the server answering wrongly are different
     problems, so they say different things (and the detail goes to the log). */
  let r;
  try {
    r = await doFetch(`${relay}/api/auth/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pub, name: computerName() }) });
  } catch (e) {
    console.error('[account] sign-in start: no connection to', relay, e?.message || e);
    return { ok: false, error: 'Couldn’t reach Studio’s server. Check your connection and try again.' };
  }
  const text = await r.text().catch(() => '');
  let start = null;
  try { start = JSON.parse(text); } catch { /* not JSON: see below */ }
  if (!start) {
    console.error('[account] sign-in start: unexpected answer', r.status, text.slice(0, 300));
    // A relay from before accounts answers every unknown address with its name.
    if (/listen along relay/i.test(text)) return { ok: false, error: 'Sign-in isn’t on Studio’s server yet. It needs the latest relay deployed.' };
    return { ok: false, error: `Studio’s server had a problem starting sign-in (error ${r.status}).` };
  }
  if (!start.ok || !start.url) return { ok: false, error: start.error || 'Sign-in isn’t available right now.' };
  // Only Discord's own page, nothing else, opens in the browser.
  if (!/^https:\/\/discord\.com\/oauth2\/authorize\?/.test(start.url)) return { ok: false, error: 'The server sent an unexpected sign-in page.' };
  await shell.openExternal(start.url);

  return new Promise((resolve) => {
    let over = false;
    const t0 = Date.now();
    const finish = (v) => { if (over) return; over = true; signing = null; resolve(v); };
    signing = { cancel: () => finish({ ok: false, canceled: true }) };
    const tick = async () => {
      if (over) return;
      if (Date.now() - t0 > CLAIM_FOR) { finish({ ok: false, error: 'Sign-in timed out. Try again.' }); return; }
      try {
        const r = await doFetch(`${relay}/api/auth/claim`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state: start.state, sig: sign(privateKey, `claim:${start.state}`) }) });
        const j = await r.json().catch(() => ({}));
        if (j.uid && j.did) {
          save({ relay, uid: j.uid, did: j.did, pub, priv: privateKey });
          const w = BrowserWindow.getAllWindows()[0];
          if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
          finish({ ok: true, uid: j.uid, isNew: !!j.isNew });
          return;
        }
        if (r.status === 404) { finish({ ok: false, error: 'Sign-in expired. Try again.' }); return; }
      } catch { /* offline for a moment: keep trying */ }
      setTimeout(tick, CLAIM_EVERY);
    };
    setTimeout(tick, CLAIM_EVERY);
  });
}

/* ---- covers friends can see ----------------------------------------
   A cover Studio shows that friends can't load (a file on this computer, or
   one embedded in a song) goes up to the relay as a small copy, once. A
   saved copy of a Spotify or iTunes cover is shown from where it came from,
   so nothing is uploaded for those. */
const artFile = () => path.join(app.getPath('userData'), 'studio-art-cache.json');
let artCache = null;
const artInFlight = new Map();
function artMap() {
  if (artCache) return artCache;
  try { artCache = JSON.parse(fs.readFileSync(artFile(), 'utf8')) || {}; } catch { artCache = {}; }
  return artCache;
}
let artSaveT = 0;
function saveArtMap() {
  clearTimeout(artSaveT);
  artSaveT = setTimeout(() => { try { fs.writeFileSync(artFile(), JSON.stringify(artCache)); } catch { /* next time */ } }, 1500);
}
/** A public copy of a cover (Discord and friends can only load pictures
 *  from the web): a saved Spotify or iTunes cover is shown from where it
 *  came from, anything else goes up to your relay. '' when signed out. */
export async function artFor(src) {
  const s = String(src || '');
  if (/^https:\/\//.test(s)) return s;
  if (s.startsWith('studio-cover://')) {
    const remote = mirroredFrom(s);
    if (/^https:\/\//.test(String(remote || ''))) return remote;
  }
  const a = load();
  if (!a) return '';
  const key = `${a.uid}|${s.startsWith('data:') ? crypto.createHash('sha1').update(s).digest('hex') : s.split('?')[0]}`;
  const known = artMap()[key];
  if (known) return known;
  if (artInFlight.has(key)) return artInFlight.get(key);
  const work = (async () => {
    let img = null;
    if (s.startsWith('studio-cover://')) { const p = resolveCoverFilePath(s); if (p) img = nativeImage.createFromPath(p); }
    else if (s.startsWith('data:image/')) img = nativeImage.createFromDataURL(s);
    if (!img || img.isEmpty()) return '';
    const { width } = img.getSize();
    const small = width > 300 ? img.resize({ width: 300, quality: 'best' }) : img;
    const r = await call('PUT', '/api/me/art', undefined, small.toJPEG(86), 'image/jpeg');
    if (!r.ok || !r.url) return '';
    artMap()[key] = r.url;
    saveArtMap();
    return r.url;
  })().finally(() => artInFlight.delete(key));
  artInFlight.set(key, work);
  return work;
}

export function registerAccountIpc(ipcMain) {
  ipcMain.handle('account:art', (_e, src) => artFor(src).catch(() => ''));
  ipcMain.handle('account:status', () => {
    const a = load();
    return a ? { signedIn: true, uid: a.uid, did: a.did, relay: a.relay } : { signedIn: false };
  });
  ipcMain.handle('account:signIn', (_e, relay) => signIn(relay));
  ipcMain.handle('account:cancelSignIn', () => { signing?.cancel(); return true; });
  ipcMain.handle('account:call', (_e, { method, path: p, body } = {}) => call(String(method || 'GET').toUpperCase(), p, body));
  ipcMain.handle('account:upload', (_e, { kind, bytes, type } = {}) => {
    if (!['avatar', 'banner'].includes(kind) || !bytes) return { ok: false, error: 'No picture.' };
    return call('PUT', `/api/me/img/${kind}`, undefined, Buffer.from(bytes), type || 'application/octet-stream');
  });
  /* The live connection's proof: only ever this exact message, so the
     renderer can't get anything else signed. */
  ipcMain.handle('account:wsSign', (_e, nonce) => {
    const a = load();
    if (!a || !/^[A-Za-z0-9_-]{16,64}$/.test(String(nonce || ''))) return null;
    return sign(a.priv, `ws:${a.uid}:${a.did}:${nonce}`);
  });
  ipcMain.handle('account:signOut', async (_e, { everywhere } = {}) => {
    const a = load();
    if (a && !everywhere) await call('DELETE', `/api/me/devices/${a.did}`).catch(() => null);
    forget();
    return { ok: true };
  });
  ipcMain.handle('account:deleteAccount', async () => {
    const r = await call('DELETE', '/api/me/account');
    if (r.ok) forget();
    return r;
  });
  ipcMain.handle('account:forgetLocal', () => { forget(); return { ok: true }; });
  // Seconds since the keyboard or mouse was last used anywhere on the computer, for Away.
  ipcMain.handle('account:idle', () => { try { return powerMonitor.getSystemIdleTime(); } catch { return 0; } });
}
