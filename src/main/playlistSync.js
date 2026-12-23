/* =========================================================================
 *  studio — Auto Sync: songs you add to a playlist on Spotify show up here
 *
 *  For playlists brought over from Spotify. It only ever adds:
 *    - a song that's new on Spotify joins the playlist and the library;
 *    - a song you took out in Studio stays out, and one taken out on Spotify
 *      stays in Studio;
 *    - a song you already have (a file, or saved before) is used as it is,
 *      rather than saved a second time;
 *    - nothing is changed on Spotify.
 *
 *  Each playlist remembers the Spotify songs it has already dealt with
 *  (`seen`), which is how a song you removed isn't brought back. A song that
 *  couldn't be saved isn't marked, so the next sync tries it again.
 *
 *  Playlists imported before this kept no link to Spotify. They're matched
 *  once to the one in your Spotify library with the same name and mostly the
 *  same songs. What's missing from those is only added when Spotify says it
 *  was added after the import; anything it can't date waits for Sync Now.
 *
 *  Everything it talks to is passed in (see main.js), so it can be tested
 *  without an account.
 * ========================================================================= */

export const LIKED = 'liked';
const MATCH_SHARE = 0.6;                       // of your songs, to call two playlists the same
const RELINK_MS = 3 * 24 * 60 * 60 * 1000;     // how long "no match" is believed
const READ_MS = 25 * 60 * 1000;                // between full reads when Spotify won't say if it changed
const READ_BIG_MS = 6 * 60 * 60 * 1000;
const BIG = 1000;
const SAVE_BATCH = 50;
const GAP_MS = 300;                            // between playlists

const plain = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
const nameKey = (s) => plain(s).replace(/\s+/g, ' ').trim();
/* "Song (feat. X) - 2011 Remaster" and "Song" are the same song here. A live
   or remixed version isn't: that stays part of its title. */
const titleKey = (s) => plain(s)
  .replace(/[([](?:feat|ft|with)\b[^)\]]*[)\]]/g, ' ')
  .replace(/\s-\s(?:\d{4}\s)?remaster(?:ed)?(?:\s\d{4})?\s*$/g, ' ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const artistKey = (s) => plain(String(s || '').split(/\s*(?:,(?=\s)|&|\bfeat\.?\b|\bft\.?\b)\s*/i)[0]).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const songKey = (title, artist) => { const t = titleKey(title); return t ? `${artistKey(artist)}::${t}` : ''; };

/** The library, to look a Spotify song up in: by id, else by name and length. */
export function libraryIndex(tracks, sidOf) {
  const bySid = new Map();
  const byKey = new Map();
  for (const t of tracks || []) {
    const sid = sidOf(t);
    if (sid) bySid.set(sid, t);
    const k = songKey(t.title, t.artist);
    if (k) { if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(t); }
  }
  return {
    find(row) {
      const own = bySid.get(row.spotifyId);
      if (own) return own;
      const secs = (Number(row.durationMs) || 0) / 1000;
      return (byKey.get(songKey(row.title, row.artists)) || []).find((t) => {
        const d = Number(t.duration) || 0;
        return !d || !secs || Math.abs(d - secs) <= 3;
      }) || null;
    },
  };
}

export function createPlaylistSync({
  signedIn,        // () → bool
  playlists,       // async () → [{ id, name, createdAt (s), spotifyId, sync }]
  trackIds,        // async (playlistId) → [trackId]
  library,         // async () → tracks
  sidOf,           // (track) → its Spotify id or null
  readSongs,       // async (spotifyId) → rows, every one
  stamp,           // async (spotifyId) → a string that changes with the playlist, or null
  addedDates,      // async (spotifyId) → Map(spotifyId of song → ms), or null
  myPlaylists,     // async () → [{ id, kind, name }]
  saveSongs,       // async (rows) → { ok, tracks: [{ id, filePath }] }
  addToPlaylist,   // async (playlistId, trackIds) → { ok }
  saveState,       // async (playlistId, { spotifyId?, sync })
  takeOut,         // async (playlistId, trackIds)
  forgetSongs,     // async (trackIds): out of the library
  now = () => Date.now(),
  pause = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  let running = null;

  const songsOf = (rows) => {
    const got = new Set();
    return (rows || []).filter((r) => r?.spotifyId && !r.notOut && !got.has(r.spotifyId) && got.add(r.spotifyId));
  };

  /** Match a playlist from before Auto Sync to the one it came from. */
  async function link(pl, ctx, force) {
    const old = pl.sync || {};
    if (!force && old.noMatchAt && now() - old.noMatchAt < RELINK_MS) return null;
    if (!ctx.mine) ctx.mine = await myPlaylists();
    const key = nameKey(pl.name);
    const same = (ctx.mine || []).filter((m) => m?.id && nameKey(m.name) === key);
    const ids = new Set(await trackIds(pl.id));
    const own = (await ctx.tracks()).filter((t) => ids.has(t.id));
    let best = null;
    for (const m of own.length ? same : []) {
      const sid = m.kind === 'liked' ? LIKED : m.id;
      const rows = songsOf(await readSongs(sid));
      const there = libraryIndex(rows.map((r) => ({ title: r.title, artist: r.artists, duration: (r.durationMs || 0) / 1000, sid: r.spotifyId })), (t) => t.sid);
      const share = own.filter((t) => there.find({ spotifyId: sidOf(t), title: t.title, artists: t.artist, durationMs: (t.duration || 0) * 1000 })).length / own.length;
      if (share >= MATCH_SHARE && (!best || share > best.share)) best = { sid, rows, share };
    }
    if (!best) { await saveState(pl.id, { sync: { ...old, noMatchAt: now() } }); return null; }
    const lib = await ctx.index();
    const missing = best.rows.filter((r) => { const t = lib.find(r); return !t || !ids.has(t.id); });
    const dates = missing.length ? await addedDates(best.sid).catch(() => null) : null;
    const since = (Number(pl.createdAt) || 0) * 1000;
    const fresh = new Set(missing.filter((r) => (dates?.get(r.spotifyId) || 0) > since).map((r) => r.spotifyId));
    const sync = {
      seen: best.rows.map((r) => r.spotifyId).filter((id) => !fresh.has(id)),
      // Taken out in Studio, or added on Spotify since? Without a date there's no telling.
      unsure: missing.filter((r) => !dates?.get(r.spotifyId)).map((r) => r.spotifyId),
    };
    await saveState(pl.id, { spotifyId: best.sid, sync });
    return { ...pl, spotifyId: best.sid, sync, rows: best.rows };
  }

  async function one(pl0, ctx, force) {
    let pl = pl0;
    const out = { id: pl.id, name: pl.name, added: [], saved: [] };
    if (!pl.spotifyId) {
      pl = await link(pl, ctx, force);
      if (!pl) return { ...out, unlinked: true };
    }
    const st = pl.sync || {};
    const seen = new Set(st.seen || []);
    const mark = await stamp(pl.spotifyId).catch(() => null);
    if (!force && !pl.rows) {
      if (mark && mark === st.stamp) return out;
      if (!mark && now() - (st.readAt || 0) < (seen.size > BIG ? READ_BIG_MS : READ_MS)) return out;
    }
    const rows = pl.rows || songsOf(await readSongs(pl.spotifyId));
    const unsure = new Set(force ? st.unsure || [] : []);
    const ids = new Set(await trackIds(pl.id));
    const lib = await ctx.index();

    const want = [];           // in Spotify's order: { sid, id, title } once it has a library row
    const toSave = [];
    for (const r of rows) {
      if (seen.has(r.spotifyId) && !unsure.has(r.spotifyId)) continue;
      const t = lib.find(r);
      if (t && ids.has(t.id)) { seen.add(r.spotifyId); continue; }
      const w = { sid: r.spotifyId, id: t?.id || null, title: r.title || t?.title || '' };
      want.push(w);
      if (!t) toSave.push(r);
    }
    for (let i = 0; i < toSave.length; i += SAVE_BATCH) {
      const res = await saveSongs(toSave.slice(i, i + SAVE_BATCH));
      const got = new Map((res?.tracks || []).map((t) => [sidOf(t), t.id]));
      for (const w of want) if (!w.id && got.get(w.sid)) { w.id = got.get(w.sid); out.saved.push(w.id); }
    }
    if (out.saved.length) ctx.forget();
    const add = want.filter((w) => w.id && !ids.has(w.id));
    if (add.length) {
      const r = await addToPlaylist(pl.id, add.map((w) => w.id));
      if (r && r.ok === false) throw new Error(r.error || 'Couldn’t add the songs.');
    }
    for (const w of want) if (w.id) seen.add(w.sid);
    out.added = add.map((w) => ({ id: w.id, title: w.title }));
    out.failed = want.length - want.filter((w) => w.id).length;
    await saveState(pl.id, {
      sync: {
        seen: [...seen], unsure: force ? [] : st.unsure || [], readAt: now(),
        // Something didn't save: read it all again next time.
        stamp: out.failed ? '' : mark || '',
      },
    });
    return out;
  }

  async function runAll({ ids = null, force = false } = {}) {
    if (!signedIn()) return { ok: false, step: 'signin', results: [] };
    let tracks = null;
    let index = null;
    const ctx = {
      mine: null,
      tracks: async () => { if (!tracks) tracks = await library(); return tracks; },
      index: async () => { if (!index) index = libraryIndex(await ctx.tracks(), sidOf); return index; },
      forget: () => { tracks = null; index = null; },
    };
    const only = ids ? new Set(ids) : null;
    const list = (await playlists()).filter((p) => !only || only.has(p.id));
    const results = [];
    for (const [i, pl] of list.entries()) {
      if (i) await pause(GAP_MS);
      try { results.push(await one(pl, ctx, force)); } catch (e) {
        results.push({ id: pl.id, name: pl.name, added: [], saved: [], error: String(e?.message || e) });
      }
    }
    return { ok: true, results };
  }

  return {
    /** One at a time: a second ask waits for the first. */
    run(opts) {
      const next = (running || Promise.resolve()).catch(() => {}).then(() => runAll(opts));
      running = next;
      return next;
    },
    /** Undo: the songs leave the playlists they joined, and the library too
     *  when the sync is what put them there and nothing else has them since.
     *  They count as dealt with, so the next sync leaves them out. */
    async undo(results) {
      for (const r of results) await takeOut(r.id, (r.added || []).map((t) => t.id));
      const kept = new Set((await library()).filter((t) => t.isFavorite).map((t) => t.id));
      for (const p of await playlists()) for (const id of await trackIds(p.id)) kept.add(id);
      const gone = [...new Set(results.flatMap((r) => r.saved || []))].filter((id) => !kept.has(id));
      if (gone.length) await forgetSongs(gone);
      return { ok: true, gone: gone.length };
    },
    /** A fresh import: these songs are already in. */
    seed: (id, sids) => saveState(id, { sync: { seen: [...new Set(sids)], unsure: [], readAt: now(), stamp: '' } }),
  };
}
