/* =========================================================================
 *  studio — Spotify Soloist (main process)
 *
 *  Soloist is Spotify's own headless player. Studio uses it for accounts
 *  where Spotify won't hand the built-in player (librespot, studio-spotify)
 *  the keys it needs to play songs. Spotify doesn't allow Soloist to be
 *  shipped inside other apps, so Studio downloads it from Spotify's own
 *  server the first time and keeps it up to date (builds stop working 90
 *  days after release).
 *
 *    renderer ──ipc──▶ spotifyPlayer.js ──▶ here ──WebSocket──▶ soloist.exe ──▶ speakers
 *
 *  It answers the same playback calls and sends the same events as the
 *  built-in player (spotifyPlayer.js forwards to it), so the player bar,
 *  queue, lyrics and shortcuts don't know which one is playing.
 *
 *  What Soloist offers (from its WebSocket API and how Spotify's own
 *  integrations use it):
 *    - start:   soloist -n <name> -k <key> -D <data> -C <cache> -z <MB> -i <volume> -w 127.0.0.1:0
 *    - control: {"type":"command","command":"play","uri":…} | play | pause |
 *               seek {position_ms} | set_volume {volume 0-100} | activate |
 *               get_state | get_auth_state
 *    - events:  auth_state, playback_state, track_changed, playback_changed,
 *               position_sync, device_changed, volume_changed, error
 *  Queueing the next song ahead (for a gapless change) goes through Spotify's
 *  Web API, aimed at Soloist's device, as any Spotify app does for a speaker.
 *  That needs the playback-control permission on the Spotify sign-in.
 *
 *  Soloist signs in only when someone picks it in a Spotify app once; it
 *  keeps that login in its data folder afterwards.
 * ========================================================================= */

import { spawn, execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { app, BrowserWindow, net, safeStorage } from 'electron';
import WebSocket from 'ws';
import { getAccessToken, partnerState, trackById, trackByIdPathfinder } from './spotifyPartner.js';

const CDN = 'https://soloist-builds.spotifycdn.com/';
const ARCHIVES = {
  'win32-x64': 'soloist_release_windows_x86_64.zip',
  'darwin-arm64': 'soloist_release_osx_arm64.tar.gz',
  'linux-x64': 'soloist_release_x86_64.tar.gz',
  'linux-arm64': 'soloist_release_arm64.tar.gz',
  'linux-arm': 'soloist_release_arm32.tar.gz',
};
const ARCHIVE = ARCHIVES[`${process.platform}-${process.arch}`] || null;
const BINARY = process.platform === 'win32' ? 'soloist.exe' : 'soloist';
const DEVICE_NAME = 'Studio';
const CACHE_MB = 2048;
const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;
const UPDATE_EVERY_MS = 12 * 60 * 60 * 1000;
const READY_WAIT_MS = 25_000;
/** Before the end of the last song Studio sent, Soloist is muted so whatever
 *  Spotify would play next (Autoplay, or a stray queued song) isn't heard
 *  while Studio stops it. */
const END_MUTE_MS = 350;
/* Spotify's quality levels in Soloist's preferences. */
export const QUALITY_LEVELS = { normal: 2, high: 3, vhigh: 4, lossless: 5 };

const root = () => path.join(app.getPath('userData'), 'soloist');
const dataDir = () => path.join(root(), 'data');
const cacheDir = () => path.join(root(), 'cache');
const binRoot = () => path.join(root(), 'bin');
const stateFile = () => path.join(root(), 'state.json');

/* ---- saved state ----------------------------------------------------- */

let saved = null;
function load() {
  if (saved) return saved;
  try { saved = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { saved = {}; }
  saved = { bin: null, etag: null, key: null, quality: 'lossless', normalize: true, autoplay: false, active: false, paired: false, ...saved };
  return saved;
}
function save() {
  try {
    fs.mkdirSync(root(), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify(saved, null, 2));
  } catch (e) { console.warn('[soloist] couldn’t save state:', e?.message || e); }
}

/* The key, encrypted with the system's own protection where it has one
   (Windows: DPAPI), so the file is no use on another computer. */
function readKey() {
  const k = load().key;
  if (!k?.data) return '';
  try {
    return k.enc ? safeStorage.decryptString(Buffer.from(k.data, 'base64')) : Buffer.from(k.data, 'base64').toString('utf8');
  } catch { return ''; }
}
function writeKey(value) {
  const v = String(value || '').trim();
  const enc = safeStorage.isEncryptionAvailable();
  load().key = v ? { enc, data: (enc ? safeStorage.encryptString(v) : Buffer.from(v, 'utf8')).toString('base64') } : null;
  save();
}
const keyLooksRight = (v) => v.length >= 8 && v.length <= 4096 && /^[\x21-\x7e]+$/.test(v);

/* ---- what the renderer sees ------------------------------------------ */

let status = 'off';        // off | downloading | starting | pairing | ready | error
let failure = null;        // { code, message }
let download = null;       // { received, total }
let expires = null;        // { count, unit }
let stream = {};           // { codec, sampleRate, bitrate } of the song playing
let elsewhere = false;     // Spotify moved the music to another device

function sendAll(channel, payload) {
  for (const w of BrowserWindow.getAllWindows()) {
    try { w.webContents.send(channel, payload); } catch { /* closing */ }
  }
}
export function soloistState() {
  const s = load();
  return {
    supported: !!ARCHIVE,
    installed: !!(s.bin && fs.existsSync(s.bin)),
    hasKey: !!readKey(),
    keyHint: (() => { const k = readKey(); return k ? `${k.slice(0, 4)}••••${k.slice(-4)}` : ''; })(),
    paired: !!s.paired,
    active: !!s.active,
    status,
    failure,
    download,
    expires,
    stream,
    elsewhere,
    quality: s.quality,
    normalize: s.normalize !== false,
    autoplay: !!s.autoplay,
    canControl: canControl(),
    deviceName: DEVICE_NAME,
  };
}
function changed() { sendAll('soloist:state', soloistState()); }
function fail(code, message) { failure = { code, message }; status = 'error'; changed(); }
/** Playback events, on the same channel and in the same shape as the
 *  built-in player's, so the player bar's stand-in element reads them. */
const emit = (ev) => { if (load().active) sendAll('spotifyPlayer:event', ev); };

/* Switching between Soloist and the built-in player. spotifyPlayer.js
   listens so the built-in one stops when Soloist takes over. */
const activeListeners = new Set();
export function onSoloistActiveChange(fn) { activeListeners.add(fn); return () => activeListeners.delete(fn); }
function setActive(on) {
  const s = load();
  if (!!s.active === !!on) return;
  s.active = !!on;
  save();
  for (const fn of activeListeners) { try { fn(!!on); } catch (e) { console.warn('[soloist] switch listener:', e?.message || e); } }
  if (on) { if (!proc) startSoloist(); } else {
    clearTimeout(endTimer); clearTimeout(adoptTimer);
    cur = null; queued = null; curPaused = true;
    stopSoloist();
  }
  changed();
}

/** Whether Spotify songs play through Soloist. */
export function soloistActive() {
  const s = load();
  return !!(s.active && s.bin && readKey());
}

/** The Spotify sign-in can queue songs on Soloist (playback control). */
function canControl() {
  const st = partnerState?.();
  return !!(st?.connected && st.canControl);
}

/* ---- download and updates -------------------------------------------- */

/** The binary in an unpacked archive, at most three folders down. */
function findBinary(dir, depth = 3) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  const hit = entries.find((e) => e.isFile() && e.name === BINARY);
  if (hit) return path.join(dir, hit.name);
  if (!depth) return null;
  for (const e of entries) if (e.isDirectory()) { const f = findBinary(path.join(dir, e.name), depth - 1); if (f) return f; }
  return null;
}

/* Windows 10 and later have bsdtar in System32, which reads zip. A GNU tar
   earlier on PATH (Git for Windows) can't, so the system one by full path. */
function tarPath() {
  if (process.platform === 'win32') return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  return ['/usr/bin/tar', '/bin/tar'].find((p) => fs.existsSync(p)) || 'tar';
}
const run = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { windowsHide: true, timeout: 120_000 }, (err, _out, errOut) => (err ? reject(new Error(String(errOut || err.message).trim())) : resolve()));
});

let installing = null;
/** Download the current build from Spotify, unpack it, and use it. */
export function installSoloist() {
  if (installing) return installing;
  installing = (async () => {
    if (!ARCHIVE) throw new Error('Spotify doesn’t publish Soloist for this computer.');
    const s = load();
    const dir = path.join(binRoot(), String(Date.now())); // a new folder per build: a running soloist.exe can't be replaced
    const archive = path.join(binRoot(), `.${ARCHIVE}`);
    fs.mkdirSync(dir, { recursive: true });
    const wasOff = status === 'off' || status === 'error';
    if (wasOff) { status = 'downloading'; failure = null; }
    download = { received: 0, total: 0 };
    changed();
    try {
      const res = await net.fetch(CDN + ARCHIVE, { cache: 'no-store' });
      if (!res.ok || !res.body) throw new Error(`Spotify’s download answered ${res.status}.`);
      const total = Number(res.headers.get('content-length')) || 0;
      if (total > MAX_ARCHIVE_BYTES) throw new Error('The download is far larger than Soloist should be.');
      download.total = total;
      let lastSent = 0;
      const counter = new TransformCounter((n) => {
        download.received = n;
        if (n > MAX_ARCHIVE_BYTES) throw new Error('The download is far larger than Soloist should be.');
        if (Date.now() - lastSent > 120) { lastSent = Date.now(); sendAll('soloist:progress', { ...download }); }
      });
      await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(archive));
      sendAll('soloist:progress', { ...download });
      await run(tarPath(), ['-xf', archive, '-C', dir]);
      const bin = findBinary(dir);
      if (!bin) throw new Error(`There was no ${BINARY} in Spotify’s download.`);
      if (process.platform !== 'win32') fs.chmodSync(bin, 0o755);
      const old = s.bin;
      s.bin = bin;
      s.etag = res.headers.get('etag') || null;
      save();
      removeOtherBuilds(dir, old && proc ? path.dirname(old) : null);
      return bin;
    } catch (e) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
      if (wasOff) fail('download', 'Studio couldn’t download Soloist from Spotify. Check your internet connection and try again.');
      throw e;
    } finally {
      try { fs.rmSync(archive, { force: true }); } catch { /* ignore */ }
      download = null;
      if (wasOff && status === 'downloading') status = 'off';
      changed();
      installing = null;
    }
  })();
  return installing;
}

/* A byte counter in the download's pipe. */
class TransformCounter extends Transform {
  constructor(onCount) { super(); this.n = 0; this.onCount = onCount; }
  _transform(chunk, _enc, done) {
    this.n += chunk.length;
    try { this.onCount(this.n); } catch (e) { done(e); return; }
    done(null, chunk);
  }
}

function removeOtherBuilds(keep, alsoKeep) {
  let entries = [];
  try { entries = fs.readdirSync(binRoot(), { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(binRoot(), e.name);
    if (!e.isDirectory() || p === keep || p === alsoKeep) continue;
    try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* still running: next time */ }
  }
}

/** A newer build on Spotify's server? Compared by the download's ETag, as
 *  Spotify's own Home Assistant add-on does. Swapped in while nothing plays. */
let pendingUpdate = false;
async function checkForUpdate() {
  const s = load();
  if (!ARCHIVE || !s.bin || installing) return;
  try {
    const res = await net.fetch(CDN + ARCHIVE, { method: 'HEAD', cache: 'no-store' });
    const etag = res.ok ? res.headers.get('etag') : null;
    if (!etag || etag === s.etag) return;
    await installSoloist();
    pendingUpdate = true;
    restartWhenIdle();
  } catch (e) { console.warn('[soloist] update check failed:', e?.message || e); }
}

/* ---- Soloist's preferences ------------------------------------------- *
 * Quality and Volume Normalization aren't start options. Soloist keeps them
 * in its preferences files (as Spotify's desktop app does), read when it
 * starts, so Studio writes them there and restarts it while nothing plays. */

function prefsFiles() {
  const settings = path.join(dataDir(), 'settings');
  const files = [path.join(settings, 'prefs')];
  try {
    for (const u of fs.readdirSync(path.join(settings, 'Users'), { withFileTypes: true })) {
      if (u.isDirectory()) files.push(path.join(settings, 'Users', u.name, 'prefs'));
    }
  } catch { /* no account yet */ }
  return files;
}
function writePrefs() {
  const s = load();
  const level = QUALITY_LEVELS[s.quality] || QUALITY_LEVELS.lossless;
  const want = {
    'audio.play_bitrate_enumeration': String(level),
    'audio.play_bitrate_non_metered_enumeration': String(level),
    'audio.play_bitrate_non_metered_migrated': 'true',
    'audio.normalize_v2': String(s.normalize !== false),
  };
  let wrote = 0;
  for (const file of prefsFiles()) {
    let text = '';
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') continue; }
    const kept = text.split(/\r?\n/).filter((l) => l && !Object.keys(want).some((k) => l.startsWith(`${k}=`)));
    const next = `${[...kept, ...Object.entries(want).map(([k, v]) => `${k}=${v}`)].join('\n')}\n`;
    if (next === text) continue;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.studio`, next);
      fs.renameSync(`${file}.studio`, file);
      wrote += 1;
    } catch (e) { console.warn('[soloist] couldn’t write preferences:', e?.message || e); }
  }
  return wrote;
}

/* ---- the process ------------------------------------------------------ */

let proc = null;
let ws = null;
let port = null;
let deviceId = null;
let loggedIn = false;
let everLoggedIn = false;
let sawLoginFailed = false;
let sawExpired = false;
let stopping = false;
let exits = [];
let restartTimer = null;
let readyWaiters = [];
let outputTail = [];

function redact(line) {
  const key = readKey();
  let out = key ? line.split(key).join('***') : line;
  out = out.replace(/(logged in as )\S+/g, '$1***');
  return out;
}

/** A Soloist left running by a Studio that didn't close properly would
 *  hold the data folder ("another session is running"). */
async function clearOrphan() {
  let pid = 0;
  try { pid = Number(fs.readFileSync(path.join(dataDir(), 'soloist.pid'), 'utf8').trim()); } catch { return; }
  if (!pid || (proc && proc.pid === pid)) return;
  const isSoloist = await new Promise((resolve) => {
    if (process.platform !== 'win32') { try { process.kill(pid, 0); resolve(true); } catch { resolve(false); } return; }
    execFile('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true }, (err, out) => resolve(!err && out.toLowerCase().includes(BINARY)));
  });
  if (!isSoloist) return;
  try { process.kill(pid); } catch { /* gone */ }
  await new Promise((r) => setTimeout(r, 600));
}

function onLog(raw) {
  const line = raw.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').trimEnd();
  if (!line) return;
  outputTail.push(redact(line));
  if (outputTail.length > 300) outputTail.splice(0, outputTail.length - 300);
  const text = line.includes('] ') && line.slice(0, line.indexOf('] ')).includes('[') ? line.slice(line.indexOf('] ') + 2) : line;
  let m;
  if (text.includes('ready, device_name=') && (m = text.match(/device_id=(\S+)/))) deviceId = m[1];
  else if ((m = text.match(/websocket server listening on \S*:(\d+)/))) { port = Number(m[1]); connectWs(); }
  else if (text.includes('waiting for login')) { loggedIn = false; if (status !== 'error') { status = 'pairing'; changed(); } }
  else if (text.includes('login failed')) sawLoginFailed = true;
  else if ((m = text.match(/client expires in\s+(\d+)\s+(\w+)/))) { expires = { count: Number(m[1]), unit: m[2] }; changed(); }
  else if (text.includes('client expired') || text.includes('build expired')) sawExpired = true;
  else if ((m = text.trim().match(/^codec:\s*(\S+)/))) stream = { ...stream, codec: m[1].toLowerCase() };
  else if ((m = text.trim().match(/^sample rate:\s*(\d+)/))) { stream = { ...stream, sampleRate: Number(m[1]) }; changed(); }
  else if ((m = text.match(/FileStreamer file average bitrate:\s*(\d+)/))) stream = { ...stream, bitrate: Number(m[1]) };
}

function lineReader(fn) {
  let buf = '';
  return (chunk) => {
    buf += chunk.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { fn(buf.slice(0, i)); buf = buf.slice(i + 1); }
  };
}

export async function startSoloist() {
  const s = load();
  const key = readKey();
  if (!s.bin || !fs.existsSync(s.bin)) { fail('missing', 'Soloist isn’t downloaded yet.'); return false; }
  if (!key) { fail('key', 'Soloist needs your key.'); return false; }
  if (proc) return true;
  clearTimeout(restartTimer);
  stopping = false;
  failure = null;
  status = 'starting';
  loggedIn = false;
  everLoggedIn = false;
  sawLoginFailed = false;
  sawExpired = false;
  port = null;
  deviceId = null;
  playingUri = null;
  queued = null;
  changed();
  await clearOrphan();
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.mkdirSync(cacheDir(), { recursive: true });
  writePrefs();
  const args = ['-n', DEVICE_NAME, '-k', key, '-D', dataDir(), '-C', cacheDir(), '-z', String(CACHE_MB),
    '-i', String(Math.round((volume ?? 1) * 100)), '-w', '127.0.0.1:0', '-v'];
  try {
    proc = spawn(s.bin, args, { cwd: path.dirname(s.bin), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    proc = null;
    fail('start', `Soloist couldn’t start (${e?.message || e}).`);
    return false;
  }
  const p = proc;
  p.stdout.on('data', lineReader(onLog));
  p.stderr.on('data', lineReader(onLog));
  p.on('error', (e) => { if (proc === p) { proc = null; fail(e?.code === 'ENOENT' ? 'missing' : 'start', `Soloist couldn’t start (${e?.message || e}).`); } });
  p.on('exit', (code) => onExit(p, code));
  return true;
}

function onExit(p, code) {
  if (proc !== p) return;
  proc = null;
  try { ws?.terminate(); } catch { /* gone */ }
  ws = null;
  port = null;
  loggedIn = false;
  for (const w of readyWaiters.splice(0)) w(false);
  if (stopping) { status = 'off'; changed(); return; }
  try { fs.writeFileSync(path.join(root(), 'soloist-output.log'), `${outputTail.join('\n')}\n`); } catch { /* ignore */ }
  if (cur && !curPaused) emit({ event: 'stopped', id: cur.id });
  if (code === 10 || sawExpired) {
    // This build has expired: get the current one and carry on.
    status = 'starting';
    changed();
    installSoloist().then(() => startSoloist()).catch(() => fail('expired', 'This copy of Soloist has expired and Studio couldn’t download the new one. Check your internet connection.'));
    return;
  }
  if (sawLoginFailed && !everLoggedIn) { fail('key', 'Spotify didn’t accept that Soloist key.'); return; }
  const now = Date.now();
  exits = exits.filter((t) => now - t < 10 * 60 * 1000);
  exits.push(now);
  const wait = [2000, 5000, 15000][exits.length - 1];
  if (wait == null) { fail('stopped', 'Soloist keeps closing. Studio stopped trying, so press Restart Soloist to try again.'); return; }
  status = 'starting';
  changed();
  restartTimer = setTimeout(() => { startSoloist(); }, wait);
}

export function stopSoloist() {
  stopping = true;
  clearTimeout(restartTimer);
  const p = proc;
  if (!p) { status = 'off'; changed(); return Promise.resolve(); }
  try { send({ command: 'pause' }); } catch { /* ignore */ }
  return new Promise((resolve) => {
    const t = setTimeout(() => { try { p.kill(); } catch { /* gone */ } resolve(); }, 900);
    p.once('exit', () => { clearTimeout(t); resolve(); });
  });
}

let restartRequested = false;
/** Settings and updates apply when Soloist starts: restart it once nothing
 *  is playing. */
function restartWhenIdle() {
  restartRequested = true;
  maybeRestart();
}
function maybeRestart() {
  if (!restartRequested || !proc || (cur && !curPaused)) return;
  restartRequested = false;
  pendingUpdate = false;
  stopSoloist().then(() => startSoloist());
}

/* ---- WebSocket ------------------------------------------------------- */

function connectWs(tries = 0) {
  if (!port || !proc) return;
  try { ws?.terminate(); } catch { /* ignore */ }
  const sock = new WebSocket(`ws://127.0.0.1:${port}`, { maxPayload: 4 * 1024 * 1024 });
  ws = sock;
  sock.on('open', () => {
    send({ command: 'get_auth_state' });
    send({ command: 'get_state' });
  });
  sock.on('message', (data) => { let m; try { m = JSON.parse(String(data)); } catch { return; } onMessage(m); });
  sock.on('error', () => { /* 'close' follows */ });
  sock.on('close', () => {
    if (ws !== sock) return;
    ws = null;
    if (proc && tries < 10) setTimeout(() => connectWs(tries + 1), 300);
  });
}
function send(body) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify({ type: 'command', ...body }));
  return true;
}

/** Wait until Soloist is running, signed in and its WebSocket is open. */
function whenReady(ms = READY_WAIT_MS) {
  if (proc && loggedIn && ws?.readyState === WebSocket.OPEN) return Promise.resolve(true);
  if (!proc) startSoloist();
  return new Promise((resolve) => {
    const t = setTimeout(() => { readyWaiters = readyWaiters.filter((w) => w !== done); resolve(false); }, ms);
    const done = (ok) => { clearTimeout(t); resolve(ok); };
    readyWaiters.push(done);
  });
}
function becameReady() {
  if (!(proc && loggedIn && ws?.readyState === WebSocket.OPEN)) return;
  for (const w of readyWaiters.splice(0)) w(true);
}

/* ---- playback ---------------------------------------------------------
 * cur: the song Studio asked for. Soloist reports by URI; events for any
 * other song are either the one Studio queued next (a natural advance) or
 * one Studio didn't send (Spotify's Autoplay, or a phone taking over). */

let cur = null;            // { id, uri, durationMs, wantPlay, seekTo }
let curPaused = true;
let playingUri = null;     // what Soloist says it's on
let anchor = null;         // { pos, ts, speed } in ms
let isActiveDevice = false;
let queued = null;         // { id, uri } sent to Spotify's queue for after cur
let volume = null;         // 0–1, the slider (already through Studio's curve)
let mutedForEnd = false;
let endTimer = null;
let adoptTimer = null;
/** How long a song Spotify's Autoplay started waits for Studio to take it. */
const ADOPT_WAIT_MS = 8000;

const uriOf = (id) => `spotify:track:${id}`;
const nowPos = () => (anchor ? anchor.pos + (curPaused ? 0 : Math.max(0, Date.now() - anchor.ts) * (anchor.speed || 1)) : 0);
/* A position report. Its time is taken as this computer's clock when it's
   close to it, and as now when it isn't (a clock of Soloist's own). */
function takePosition(p) {
  if (!p || !Number.isFinite(Number(p.position_ms))) return;
  const ts = Number(p.timestamp_ms);
  anchor = { pos: Number(p.position_ms), ts: Number.isFinite(ts) && Math.abs(ts - Date.now()) < 60_000 ? ts : Date.now(), speed: p.speed || 1 };
}
/* Soloist only says where it is when something changes. The player bar's
   clock stops a few seconds after the last word (so a stalled player never
   looks like it's playing), which froze the progress bar and the lyrics
   while the song played on. While a song plays, Studio says where it is
   twice a second, as the built-in player does. */
let ticker = null;
let pausedAt = 0;
function startTicker() {
  if (ticker) return;
  ticker = setInterval(() => {
    if (!cur || curPaused || playingUri !== cur.uri || cur.foreign) { clearInterval(ticker); ticker = null; return; }
    emit({ event: 'position', id: cur.id, positionMs: Math.round(nowPos()), atMs: Date.now() });
  }, 500);
}

function applyVolume() {
  if (volume == null || mutedForEnd) return;
  send({ command: 'set_volume', volume: Math.round(Math.min(1, Math.max(0, volume)) * 100) });
}
function armEndMute() {
  clearTimeout(endTimer);
  if (!cur || curPaused || queued || load().autoplay || !(cur.durationMs > 0)) return;
  const left = cur.durationMs - nowPos();
  if (left <= 0) return;
  endTimer = setTimeout(() => {
    if (!cur || curPaused || queued) return;
    mutedForEnd = true;
    send({ command: 'set_volume', volume: 0 });
  }, Math.max(0, left - END_MUTE_MS));
}
function unmute() { if (mutedForEnd) { mutedForEnd = false; applyVolume(); } }

function onMessage(m) {
  switch (m.type) {
    case 'auth_state': {
      const was = loggedIn;
      loggedIn = !!m.logged_in;
      isActiveDevice = !!m.is_active;
      if (loggedIn) {
        everLoggedIn = true;
        if (!load().paired) {
          load().paired = true;
          save();
          /* The account's own preferences file appears with the first login;
             Soloist reads quality and normalization at start, so it starts
             once more to pick them up. */
          if (writePrefs()) restartWhenIdle();
        }
        if (status !== 'error') status = 'ready';
        changed();
        becameReady();
      } else if (was) { status = 'pairing'; changed(); }
      return;
    }
    case 'playback_state':
      isActiveDevice = !!m.is_active;
      takePosition(m.position);
      onTrack(m.item?.uri || null);
      onStatus(m.status);
      becameReady();
      return;
    case 'track_changed':
      onTrack(m.item?.uri || null);
      if (cur && m.item?.uri === cur.uri && m.item.duration_ms > 0 && !(cur.durationMs > 0)) {
        cur.durationMs = m.item.duration_ms;
        emit({ event: 'track', id: cur.id, durationMs: cur.durationMs });
      }
      return;
    case 'playback_changed': onStatus(m.status); return;
    case 'position_sync':
      takePosition(m.position);
      if (cur && playingUri === cur.uri && anchor) {
        emit({ event: 'position', id: cur.id, positionMs: Math.round(nowPos()), atMs: Date.now() });
        armEndMute();
      }
      return;
    case 'device_changed': {
      const was = isActiveDevice;
      isActiveDevice = !!m.is_active;
      // Spotify moved the music to another device (a phone took over).
      if (was && !isActiveDevice && cur && !curPaused) {
        curPaused = true;
        emit({ event: 'paused', id: cur.id, positionMs: Math.round(nowPos()) });
        elsewhere = true;
        changed();
      }
      return;
    }
    case 'error':
      console.warn('[soloist] error:', m.message);
      if (cur && !curPaused && playingUri !== cur.uri) emit({ event: 'unavailable', id: cur.id, reason: String(m.message || '') });
      return;
    default:
  }
}

function onTrack(uri) {
  if (uri === playingUri) return;
  playingUri = uri;
  if (!cur || !uri) return;
  if (uri === cur.uri) {
    // The song Studio asked for has started.
    anchor = { pos: cur.seekTo > 0 ? cur.seekTo : 0, ts: Date.now(), speed: 1 };
    unmute();
    if (cur.seekTo > 0) { send({ command: 'seek', position_ms: cur.seekTo }); cur.seekTo = 0; }
    if (!cur.wantPlay) send({ command: 'pause' });
    return;
  }
  const endedId = cur.id;
  if (queued && uri === queued.uri) {
    // A natural advance into the song Studio queued: the player bar moves on.
    cur = { id: queued.id, uri, durationMs: 0, wantPlay: true, seekTo: 0, advanced: true };
    anchor = { pos: 0, ts: Date.now(), speed: 1 };
    queued = null;
    emit({ event: 'ended', id: endedId });
    return;
  }
  // A song Studio didn't send. Quiet until Studio says what happens next.
  mutedForEnd = true;
  send({ command: 'set_volume', volume: 0 });
  if (load().autoplay && uri.startsWith('spotify:track:')) {
    /* Autoplay is on. Studio plays its own next song if it has one, or
       takes this one into the queue (see soloistLoad), which turns the
       sound back on. If neither happens soon, it stops. */
    cur = { id: uri.split(':').pop(), uri, durationMs: 0, wantPlay: true, seekTo: 0, foreign: true };
    curPaused = false;
    emit({ event: 'autoplay', id: cur.id, endedId });
    clearTimeout(adoptTimer);
    const id = cur.id;
    adoptTimer = setTimeout(() => {
      if (cur?.foreign && cur.id === id) { send({ command: 'pause' }); curPaused = true; cur = null; }
    }, ADOPT_WAIT_MS);
    return;
  }

  send({ command: 'pause' });
  curPaused = true;
  cur = null;
  emit({ event: 'ended', id: endedId });
}

function onStatus(st) {
  if (!cur || playingUri !== cur.uri) return;
  if (st === 'playing') {
    const was = curPaused;
    // Resumed with no fresh report: carry on from where it paused, from now.
    if (was && anchor && anchor.ts <= pausedAt) anchor = { ...anchor, ts: Date.now() };
    curPaused = false;
    emit({ event: 'playing', id: cur.id, positionMs: Math.round(nowPos()), atMs: Date.now() });
    if (was) armEndMute();
    startTicker();
  } else if (st === 'buffering') {
    emit({ event: 'loading', id: cur.id, positionMs: Math.round(nowPos()) });
  } else if (st === 'paused' || st === 'idle') {
    const pos = nowPos();
    curPaused = true;
    pausedAt = Date.now();
    anchor = { pos, ts: pausedAt, speed: anchor?.speed || 1 };
    clearTimeout(endTimer);
    // Stopped at the very end with nothing after it: the song ended.
    if (cur.durationMs > 0 && pos >= cur.durationMs - 1500) {
      const id = cur.id;
      cur = null;
      emit({ event: 'ended', id });
    } else {
      cur.resumeAt = Math.round(pos);
      emit({ event: 'paused', id: cur.id, positionMs: Math.round(pos) });
    }
    maybeRestart();
  }
}

/* Spotify's Web API, for queueing the next song on Soloist's device. */
let apiBlockedUntil = 0;
async function webApi(method, p) {
  if (Date.now() < apiBlockedUntil) return false;
  const token = await getAccessToken().catch(() => null);
  if (!token) return false;
  const res = await net.fetch(`https://api.spotify.com/v1${p}`, { method, headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  if (!res) return false;
  if (res.status === 429) apiBlockedUntil = Date.now() + (Number(res.headers.get('retry-after')) || 30) * 1000;
  return res.ok;
}

/* ---- the calls spotifyPlayer.js forwards ------------------------------ */

export async function soloistLoad(id, opts = {}) {
  const uri = uriOf(id);
  if (elsewhere) { elsewhere = false; changed(); }
  clearTimeout(endTimer);
  // Already playing: the song Studio queued started by itself.
  if (cur?.advanced && cur.id === id && playingUri === uri) {
    cur.advanced = false;
    cur.durationMs = opts.durationMs || 0;
    curPaused = false;
    emit({ event: 'playing', id, positionMs: Math.round(nowPos()), atMs: Date.now() });
    armEndMute();
    startTicker();
    return { ok: true };
  }
  if (cur?.foreign && cur.id === id && playingUri === uri) {
    // Studio took Spotify's Autoplay song into the queue: from the top, with sound.
    clearTimeout(adoptTimer);
    cur.foreign = false;
    cur.durationMs = opts.durationMs || cur.durationMs;
    cur.wantPlay = opts.play !== false;
    send({ command: 'seek', position_ms: 0 });
    anchor = { pos: 0, ts: Date.now(), speed: 1 };
    unmute();
    if (!cur.wantPlay) send({ command: 'pause' });
    else { curPaused = false; emit({ event: 'playing', id, positionMs: 0, atMs: Date.now() }); armEndMute(); startTicker(); }
    return { ok: true };
  }
  cur = { id, uri, durationMs: opts.durationMs || 0, wantPlay: opts.play !== false, seekTo: Math.max(0, Math.round(opts.positionMs || 0)) };
  queued = null;
  curPaused = true;
  emit({ event: 'loading', id, positionMs: cur.seekTo });
  const ok = await whenReady();
  if (!ok || cur?.id !== id) {
    if (cur?.id === id) emit({ event: 'unavailable', id, transient: true, reason: failure?.message || 'Soloist isn’t ready' });
    return { ok: true };
  }
  mutedForEnd = false;
  applyVolume();
  if (!isActiveDevice) send({ command: 'activate' });
  playingUri = null; // the next track_changed for this URI counts as its start
  send({ command: 'play', uri });
  return { ok: true };
}

export async function soloistPreload(id) {
  if (!cur || !canControl() || !deviceId || queued?.id === id || cur.id === id) return { ok: true };
  const uri = uriOf(id);
  const ok = await webApi('POST', `/me/player/queue?uri=${encodeURIComponent(uri)}&device_id=${encodeURIComponent(deviceId)}`);
  if (ok) { queued = { id, uri }; clearTimeout(endTimer); }
  return { ok: true };
}

export async function soloistPlay() {
  if (elsewhere) { elsewhere = false; changed(); }
  if (!cur) return { ok: true };
  cur.wantPlay = true;
  if (!(await whenReady())) return { ok: true };
  unmute();
  if (!isActiveDevice) send({ command: 'activate' });
  if (playingUri !== cur.uri) {
    // Soloist restarted (a setting or an update) while paused: load the
    // song again where it stopped.
    cur.seekTo = cur.resumeAt || Math.round(nowPos());
    send({ command: 'play', uri: cur.uri });
  } else send({ command: 'play' });
  return { ok: true };
}
export function soloistPause() {
  if (cur) cur.wantPlay = false;
  clearTimeout(endTimer);
  send({ command: 'pause' });
  return { ok: true };
}
export function soloistStop() {
  clearTimeout(endTimer);
  send({ command: 'pause' });
  cur = null;
  queued = null;
  curPaused = true;
  maybeRestart();
  return { ok: true };
}
export function soloistSeek(ms) {
  if (cur) cur.seekTo = 0;
  anchor = { pos: Math.max(0, Math.round(ms || 0)), ts: Date.now(), speed: anchor?.speed || 1 };
  send({ command: 'seek', position_ms: Math.max(0, Math.round(ms || 0)) });
  if (cur) emit({ event: 'seeked', id: cur.id, positionMs: Math.max(0, Math.round(ms || 0)) });
  armEndMute();
  return { ok: true };
}
export function soloistVolume(v) {
  volume = Math.min(1, Math.max(0, Number(v) || 0));
  applyVolume();
  return { ok: true };
}
/** Volume Normalization: Soloist's own, on or off (it has no levels). */
export function soloistLeveling(on) {
  const s = load();
  if ((s.normalize !== false) === !!on) return { ok: true };
  s.normalize = !!on;
  if (!s.bin && !s.key) { changed(); return { ok: true }; } // not set up: remembered when it is
  save();
  if (s.bin && writePrefs()) restartWhenIdle();
  changed();
  return { ok: true };
}

/* ---- setup and settings (IPC) ---------------------------------------- */

export function registerSoloistIpc(ipcMain) {
  ipcMain.handle('soloist:state', () => soloistState());
  ipcMain.handle('soloist:setKey', async (_e, value) => {
    const v = String(value || '').trim();
    if (!keyLooksRight(v)) return { ok: false, error: 'That doesn’t look like a whole Soloist key. Copy all of it from the dashboard.' };
    writeKey(v);
    if (proc) { await stopSoloist(); }
    failure = null;
    if (status === 'error') status = 'off';
    changed();
    return { ok: true };
  });
  ipcMain.handle('soloist:install', async () => {
    try { await installSoloist(); return { ok: true }; } catch (e) { return { ok: false, error: String(e?.message || e) }; }
  });
  /* Start it and wait for it to say whether the key works: Soloist checks
     the key with Spotify as it starts, then waits to be picked in a Spotify
     app (or signs in straight away when it was picked before). */
  ipcMain.handle('soloist:start', async () => {
    const started = await startSoloist();
    if (!started) return { ok: false, error: failure?.message };
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      if (status === 'pairing' || status === 'ready') return { ok: true, status };
      if (status === 'error') return { ok: false, code: failure?.code, error: failure?.message };
      await new Promise((r) => setTimeout(r, 250));
    }
    return { ok: false, code: 'slow', error: 'Soloist took too long to start. Try again.' };
  });
  ipcMain.handle('soloist:activate', () => { setActive(true); return { ok: true }; });
  /* Back to the built-in player. The key and the download are kept, so
     switching back to Soloist is one click. */
  ipcMain.handle('soloist:deactivate', () => { setActive(false); return { ok: true }; });
  /* Remove Soloist: forget the key and its login, and delete the download. */
  ipcMain.handle('soloist:remove', async () => {
    setActive(false);
    await stopSoloist();
    const s = load();
    s.key = null; s.bin = null; s.etag = null; s.paired = false;
    save();
    for (const dir of [binRoot(), dataDir(), cacheDir()]) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { console.warn('[soloist] couldn’t remove', dir, e?.message || e); }
    }
    failure = null; status = 'off'; expires = null; stream = {};
    changed();
    return { ok: true };
  });
  ipcMain.handle('soloist:restart', async () => { exits = []; await stopSoloist(); await startSoloist(); return soloistState(); });
  ipcMain.handle('soloist:setQuality', (_e, q) => {
    if (!QUALITY_LEVELS[q]) return { ok: false };
    load().quality = q;
    save();
    if (writePrefs()) restartWhenIdle();
    changed();
    return { ok: true };
  });
  /* Name, artists and cover of a song Spotify's Autoplay chose, for the
     player bar and the queue. */
  ipcMain.handle('soloist:track', async (_e, id) => {
    const sid = String(id || '');
    if (!/^[A-Za-z0-9]{10,40}$/.test(sid)) return null;
    for (const look of [trackByIdPathfinder, trackById]) {
      try { const t = await look(sid); if (t?.title) return t; } catch { /* next */ }
    }
    return null;
  });
  ipcMain.handle('soloist:setAutoplay', (_e, on) => {
    load().autoplay = !!on;
    save();
    if (on) { clearTimeout(endTimer); unmute(); } else armEndMute();
    changed();
    return { ok: true };
  });

  app.on('before-quit', () => { if (proc) stopSoloist(); });

  /* Accounts on Soloist: start it in the background a few seconds after
     launch (so the first play doesn't wait), then look for a newer build
     now and every 12 hours. */
  app.whenReady().then(() => {
    const t = setTimeout(() => {
      if (!soloistActive()) return;
      startSoloist();
      checkForUpdate();
      setInterval(checkForUpdate, UPDATE_EVERY_MS).unref?.();
    }, 4000);
    t.unref?.();
  });
}
