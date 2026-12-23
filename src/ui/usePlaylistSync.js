import { useCallback, useEffect, useRef, useState } from 'react';

/* =========================================================================
 *  studio — Auto Sync, the part you see
 *
 *  Says when playlists brought over from Spotify are checked for new songs
 *  (the work is main/playlistSync.js), and tells you what came of it in a
 *  toast, on whatever page you're on:
 *    - when Studio opens, always, including when there was nothing new;
 *    - every half hour and when you open a playlist, when songs came in;
 *    - for Sync Now in a playlist's menu, always.
 *  New songs wear a NEW tag until you've been to their playlist.
 * ========================================================================= */

const FIRST_MS = 12_000;            // after Studio opens: the player signs in first
const EVERY_MS = 30 * 60_000;
const OPEN_MS = 2 * 60_000;         // reopening a playlist doesn't check it again right away
const RETRY_MS = 60_000;
const FRESH_KEY = 'studio:plFresh';

const api = () => (typeof window !== 'undefined' ? window.electronAPI : null);
const loadFresh = () => {
  try { const v = JSON.parse(localStorage.getItem(FRESH_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
};
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
/** "Peach Season, Good Bones and 2 more" */
export const someOf = (names, max = 2) => (names.length <= max + 1 ? list(names) : `${names.slice(0, max).join(', ')} and ${names.length - max} more`);

/** What to say about a sync, or null for nothing. why: 'launch' | 'auto' | 'now' */
export function syncNews(r, why) {
  const now = why === 'now';
  if (!r?.ok) {
    if (r?.step === 'signin') return now ? { message: 'Sign in to Spotify in Settings to sync your playlists.', kind: 'warning' } : null;
    return now ? { message: 'Couldn’t sync right now. Try again in a moment.', kind: 'error', detail: r?.error || '' } : null;
  }
  const linked = r.results.filter((x) => !x.unlinked);
  const got = linked.filter((x) => x.added.length);
  const failed = linked.filter((x) => x.error);
  const missed = linked.reduce((n, x) => n + (x.failed || 0), 0);
  const later = missed ? `${missed} ${missed === 1 ? 'song' : 'songs'} couldn’t be added. Studio will try again next time.` : '';
  if (got.length) {
    const total = got.reduce((n, x) => n + x.added.length, 0);
    const lines = got.map((x) => `${x.name}: ${x.added.map((t) => t.title).join(', ')}`);
    return {
      kind: 'success', undo: got,
      message: got.length === 1
        ? `Added ${someOf(got[0].added.map((t) => t.title))} to ${got[0].name}`
        : `Added ${total} new songs to ${someOf(got.map((x) => x.name))}`,
      detail: [...lines, later].filter(Boolean).join('\n'),
    };
  }
  if (now) {
    const x = r.results[0];
    if (!x) return null;
    if (x.unlinked) return { message: `${x.name} doesn’t match a playlist on your Spotify, so there’s nothing to sync.`, kind: 'info' };
    if (x.error) return { message: `Couldn’t sync ${x.name}. Try again in a moment.`, kind: 'error', detail: x.error };
    return { message: later ? `${x.name}: ${later}` : `${x.name} is up to date with Spotify`, kind: later ? 'warning' : 'success' };
  }
  if (why !== 'launch' || !linked.length) return null;
  if (failed.length === linked.length) return { message: 'Couldn’t sync your playlists. Studio will try again soon.', kind: 'warning', detail: failed[0].error };
  const done = linked.filter((x) => !x.error);
  return { message: done.length === 1 ? `${done[0].name} is up to date with Spotify` : `${done.length} playlists are up to date with Spotify`, kind: 'success' };
}

export default function usePlaylistSync({ on, openId, pushToast, refresh }) {
  const [fresh, setFresh] = useState(loadFresh);
  const [busy, setBusy] = useState(null); // the playlist Sync Now is on
  useEffect(() => { try { localStorage.setItem(FRESH_KEY, JSON.stringify(fresh)); } catch { /* ignore */ } }, [fresh]);
  const live = useRef({});
  live.current = { on, pushToast, refresh };
  const checked = useRef(new Map()); // playlist id → when

  const drop = useCallback((id, ids = null) => setFresh((f) => {
    if (!f[id]) return f;
    const rest = ids ? f[id].filter((t) => !ids.includes(t)) : [];
    const { [id]: _gone, ...others } = f;
    return rest.length ? { ...others, [id]: rest } : others;
  }), []);

  const run = useCallback(async (why, ids = null) => {
    const a = api();
    if (!a?.playlistSyncRun) return null;
    const r = await a.playlistSyncRun({ ids, force: why === 'now' }).catch((e) => ({ ok: false, error: String(e?.message || e), results: [] }));
    const got = (r?.results || []).filter((x) => x.added.length);
    for (const x of r?.results || []) checked.current.set(x.id, Date.now());
    if (got.length) {
      setFresh((f) => {
        const next = { ...f };
        for (const x of got) next[x.id] = [...new Set([...(next[x.id] || []), ...x.added.map((t) => t.id)])];
        return next;
      });
    }
    // A playlist matched for the first time is worth reading again too.
    if (r?.ok) await live.current.refresh?.();
    return r;
  }, []);

  const tell = useCallback((r, why) => {
    const news = syncNews(r, why);
    if (!news) return;
    const { undo, ...toast } = news;
    live.current.pushToast?.({
      ...toast, source: 'Auto Sync', log: true, dedupeKey: 'playlist-sync', durationMs: undo ? 9000 : 5000,
      action: undo ? {
        label: 'Undo',
        onClick: async () => {
          const res = await api()?.playlistSyncUndo?.(undo).catch(() => null);
          if (!res?.ok) { live.current.pushToast?.({ message: 'Couldn’t undo that.', kind: 'error' }); return; }
          for (const x of undo) drop(x.id, x.added.map((t) => t.id));
          live.current.refresh?.();
        },
      } : null,
    });
  }, [drop]);

  /* When Studio opens, then every half hour. Spotify may still be signing in
     or the connection coming up, so the first check gets a few tries. */
  useEffect(() => {
    if (!on) return undefined;
    let dead = false;
    let timer = null;
    let first = true;
    let tries = 0;
    const step = async () => {
      const why = first ? 'launch' : 'auto';
      const r = await run(why);
      if (dead) return;
      const linked = (r?.results || []).filter((x) => !x.unlinked);
      const nothing = !r?.ok || (linked.length > 0 && linked.every((x) => x.error));
      if (first && nothing && tries < 3) { tries += 1; timer = setTimeout(step, RETRY_MS); return; }
      first = false;
      tell(r, why);
      timer = setTimeout(step, EVERY_MS);
    };
    timer = setTimeout(step, FIRST_MS);
    return () => { dead = true; clearTimeout(timer); };
  }, [on, run, tell]);

  // Opening a playlist checks that one.
  useEffect(() => {
    if (!on || !openId || Date.now() - (checked.current.get(openId) || 0) < OPEN_MS) return undefined;
    let dead = false;
    // Not before the first round, which covers it.
    if (!checked.current.size) return undefined;
    checked.current.set(openId, Date.now());
    run('auto', [openId]).then((r) => { if (!dead) tell(r, 'auto'); });
    return () => { dead = true; };
  }, [on, openId, run, tell]);

  const syncNow = useCallback(async (id) => {
    setBusy(id);
    try { tell(await run('now', [id]), 'now'); } finally { setBusy(null); }
  }, [run, tell]);

  return { fresh, seen: drop, syncNow, busy };
}
