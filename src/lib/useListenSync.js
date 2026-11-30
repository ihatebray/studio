/* =========================================================================
 *  studio — listen along: keeping this app's playback in time
 *
 *  While you're in a session, App's queue is the session's song and nothing
 *  else, and this drives the player toward the relay's timeline:
 *
 *    - A change (play, pause, seek, the next song) is stamped a moment
 *      ahead, so it's carried out on that moment, not when it arrived.
 *    - Small drift is pulled in by playing a fraction of a percent fast or
 *      slow, too little to hear, never by jumping.
 *    - A big gap (a dropped connection, a slow start) is a seek, aimed a
 *      little past the target to cover how long the seek itself takes.
 *
 *  How long a start or a seek takes differs by computer and by source (a
 *  file starts in milliseconds, a Spotify song can take half a second), so
 *  both are learned: whatever is left over after each one adjusts the next.
 * ========================================================================= */

import { useEffect, useRef } from 'react';
import {
  useListen, inSession, serverNow, expectedMs, resolveSong, listenState, setLocalStatus, setSyncOffset,
} from './listenAlong.js';
import { preloadStreamed, spotifyIdOf } from './spotifyMediaElement.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Does the active element hold this track (and not the one before it)? */
function holds(el, track) {
  if (!el || !track) return false;
  const sid = spotifyIdOf(track);
  if (sid) return !!el.isSpotify && el.id === sid;
  if (el.isSpotify) return false;
  // Compared by the file it plays, not the URL's spelling of it.
  try {
    const p = new URL(el.src).searchParams.get('path');
    if (p != null) return p === track.filePath;
  } catch { /* not a playback URL */ }
  const want = window.electronAPI?.getPlaybackUrl?.(track.filePath);
  return !!want && el.src === want;
}

function setRate(el, r, tune) {
  if (!el) return;
  if (Math.abs((tune.rate || 1) - r) < 0.0002 && Math.abs((el.playbackRate || 1) - r) < 0.0002) return;
  tune.rate = r;
  try {
    // A plain speed change (a few cents of pitch at most) is cleaner than
    // the time stretching Chromium does to keep pitch.
    if (!el.isSpotify) el.preservesPitch = r === 1;
    el.playbackRate = r;
  } catch { /* ignore */ }
}

export function useListenSync({ audioRef, library, setQueue, setCurrentIndex, holdRef }) {
  const st = useListen();
  const active = inSession() && !!st.session;
  const now = st.session?.now || null;
  const next = st.session?.next || null;
  const libRef = useRef(library);
  libRef.current = library;
  const cur = useRef({ qid: null, track: null });
  const tune = useRef({
    startLead: { sp: 400, local: 30 },
    seekLead: { sp: 250, local: 15 },
    lastMove: 0,
    learn: null,      // 'startLead' | 'seekLead' after a move, until measured
    rate: 1,
    timer: null,
    primed: '',
  });

  // While in a session the load effect only loads: starting is ours to do.
  useEffect(() => {
    holdRef.current = active;
    if (!active) {
      setRate(audioRef.current, 1, tune.current);
      cur.current = { qid: null, track: null };
      setSyncOffset(null);
    }
  }, [active]);

  // The session's song, found and loaded.
  useEffect(() => {
    if (!active) return;
    const el = audioRef.current;
    if (!now) {
      cur.current = { qid: null, track: null };
      /* Nothing in the session yet. The host keeps their own music (it goes
         in as they start it); someone joining an empty session is paused. */
      const ls = listenState();
      if (ls.seedPending || ls.session?.hostId === ls.me) return;
      if (el && !el.paused) { try { el.pause(); } catch { /* ignore */ } }
      setLocalStatus({ playable: true });
      return;
    }
    if (cur.current.qid === now.qid && cur.current.track) return;
    const track = resolveSong(now.song, libRef.current, { canStream: !!window.electronAPI?.spotifyPlayerLoad });
    cur.current = { qid: now.qid, track };
    if (!track) {
      if (el && !el.paused) { try { el.pause(); } catch { /* ignore */ } }
      setLocalStatus({ playable: false });
      return;
    }
    setLocalStatus({ playable: true });
    tune.current.learn = null;
    tune.current.primed = '';
    setQueue([track]);
    setCurrentIndex(0);
  }, [active, now?.qid, library.length, st.seedPending]);

  // The next song, fetched ahead so it starts on the dot.
  useEffect(() => {
    if (!active || !next) return;
    const item = (listenState().session?.queue || []).find((q) => q.qid === next.qid);
    const t = item ? resolveSong(item.song, libRef.current) : null;
    if (t && spotifyIdOf(t)) preloadStreamed(t);
  }, [active, next?.qid]);

  // The loop.
  useEffect(() => {
    if (!active) return undefined;
    const T = tune.current;
    const tick = () => {
      const n = listenState().session?.now;
      const el = audioRef.current;
      const track = cur.current.track;
      if (!n || !el || cur.current.qid !== n.qid || !track || !holds(el, track)) { setSyncOffset(null); return; }
      const kind = el.isSpotify ? 'sp' : 'local';
      const t = serverNow();
      const anchor = `${n.qid}:${n.at}`;

      /* Scheduled ahead: line up for it, then act on the moment itself. A
         start begins early by however long this source takes to get going. */
      const starting = n.playing && (el.paused || el.ended);
      const actAt = n.at - (starting ? T.startLead[kind] : 0);
      if (t < actAt) {
        if (starting && T.primed !== anchor) {
          T.primed = anchor;
          try { el.currentTime = n.pos / 1000; } catch { /* ignore */ }
        }
        clearTimeout(T.timer);
        T.timer = setTimeout(tick, Math.max(1, actAt - t));
        return;
      }

      const exp = expectedMs(n, t);
      const pos = (kind === 'sp' ? el.truePosition() : el.currentTime) * 1000;
      if (!n.playing) {
        if (t < n.at) return;
        if (!el.paused) { try { el.pause(); } catch { /* ignore */ } }
        setRate(el, 1, T);
        if (Math.abs(pos - exp) > 300) { try { el.currentTime = exp / 1000; } catch { /* ignore */ } }
        setSyncOffset(0);
        return;
      }
      const dur = n.song.durationMs || (Number.isFinite(el.duration) ? el.duration * 1000 : Infinity);
      if (exp >= dur - 40) return; // its end: the relay moves everyone on

      if (starting) {
        /* Where the song will be once this source is actually sounding. A
           resume from where it's paused needs no seek (a Spotify seek is a
           re-buffer, an audible stutter): the speed nudge takes up the rest. */
        const target = Math.min(dur, expectedMs(n, t + T.startLead[kind]));
        if (Math.abs(pos - target) > 400) { try { el.currentTime = target / 1000; } catch { /* ignore */ } }
        el.play()?.catch?.(() => {});
        T.lastMove = Date.now();
        T.learn = 'startLead';
        return;
      }
      // After a start or seek, give the position time to settle (a Spotify
      // song's position comes in reports every half second).
      if (Date.now() - T.lastMove < (kind === 'sp' ? 1600 : 450)) return;

      const err = exp - pos; // + : we're behind
      if (T.learn) {
        T[T.learn][kind] = clamp(T[T.learn][kind] + err * 0.6, 0, kind === 'sp' ? 2000 : 400);
        T.learn = null;
      }
      setSyncOffset(Math.round(-err));
      if (Math.abs(err) > (kind === 'sp' ? 160 : 80)) {
        setRate(el, 1, T);
        try { el.currentTime = Math.min(dur, exp + T.seekLead[kind]) / 1000; } catch { /* ignore */ }
        T.lastMove = Date.now();
        T.learn = 'seekLead';
        return;
      }
      if (Math.abs(err) < 5) setRate(el, 1, T);
      else if (Math.abs(err) > 10 || T.rate !== 1) setRate(el, 1 + clamp(err / 8000, -0.005, 0.005), T);
    };
    const id = setInterval(tick, 150);
    tick();
    return () => {
      clearInterval(id);
      clearTimeout(T.timer);
    };
  }, [active]);
}
