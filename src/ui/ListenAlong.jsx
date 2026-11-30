import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePlaybackTime } from '../lib/playbackClock.js';
import { activeLyricIndex } from '../lib/mediaUtils.js';
import { MENU_SURFACE, Modal } from './home/common.jsx';
import {
  useListen, inSession, isHost, can, listenAvailable, savedName, saveName, parseInvite,
  startSession, joinSession, leaveSession, endSession, clearListenError, syncOffsetMs, expectedMs,
  sessionJump, sessionRemove, sessionMove, sessionClear, sessionSettings, sessionKick, sessionMakeHost, sessionReact,
  sessionChat, sessionSeek, setChatOpen, recentSessions, checkSession,
} from '../lib/listenAlong.js';

/* =========================================================================
 *  studio — Listen Along
 *
 *  One floating panel, three shapes:
 *
 *    Start or join   two cards: start a session with what you're playing,
 *                    or type a friend's six character code. Sessions you've
 *                    been in that are still live can be rejoined in a click.
 *    Compact         the session at a glance: who's here, Up Next, Lyrics
 *                    and Chat in tabs.
 *    Hangout         the big view: the cover and the lyrics everyone is
 *                    hearing on one side, chat, the queue and people on the
 *                    other.
 *
 *  ListenStrip sits above the Now Playing bar while you're in a session, so
 *  it feels shared with the panel closed too.
 *
 *  Songs are added from anywhere in Studio: while you're in a session, Play,
 *  Add to Queue and Play Next all add to everyone's queue.
 * ========================================================================= */

const POS_KEY = 'studio:listenPanelPos';
const WIDE_KEY = 'studio:listenWide';
const TAB_KEY = 'studio:listenTab';
const WTAB_KEY = 'studio:listenWideTab';
const REACTIONS = ['🔥', '❤️', '😂', '😮', '👏'];
const AV_COLORS = ['#f25c54', '#3a86ff', '#06d6a0', '#ffd166', '#c77dff', '#ff8fab', '#4cc9f0', '#f4a261'];

function loadPos() {
  try { const v = JSON.parse(localStorage.getItem(POS_KEY) || 'null'); return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : null; } catch { return null; }
}
function readKey(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } }
function writeKey(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } }

const fmt = (ms) => {
  const s = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function Ico({ d, size = 14, w = 2 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
  );
}
const I = {
  copy: <><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  back: <path d="M19 12H5M11 18l-6-6 6-6" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  play: <path d="M7 4v16l13-8z" />,
  crown: <path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z" />,
  grip: <><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></>,
  grow: <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />,
  shrink: <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" />,
  headphones: <><path d="M3 18v-6a9 9 0 0 1 18 0v6" /><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z" /></>,
  key: <><circle cx="7.5" cy="15.5" r="4.5" /><path d="M10.7 12.3L21 2M17 6l3 3M14 9l2 2" /></>,
};

/** The panel's ± ms readout, refreshed twice a second. */
function useSyncReadout(active) {
  const [v, setV] = useState(null);
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setV(syncOffsetMs()), 500);
    return () => clearInterval(id);
  }, [active]);
  return v;
}

/** The session song's progress, ticking while it plays. */
function useProgress(now) {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!now?.playing) return undefined;
    const id = setInterval(() => bump((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [now?.qid, now?.at, now?.playing]);
  return now ? expectedMs(now) : 0;
}

function Art({ src, size = 40, radius }) {
  return <span className="lsa-art" style={{ width: size, height: size, borderRadius: radius, backgroundImage: src ? `url("${src}")` : 'none' }} />;
}

/** A person: their initial on a color of their own, the same everywhere. */
function colorOf(cid) {
  let h = 0;
  for (const ch of String(cid || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AV_COLORS[h % AV_COLORS.length];
}
function Avatar({ cid, name, size = 22, ring = true }) {
  const ch = String(name || '?').trim().charAt(0).toUpperCase() || '?';
  const bg = colorOf(cid || name);
  const light = ['#06d6a0', '#ffd166', '#4cc9f0', '#f4a261'].includes(bg);
  return (
    <span className={`lsa-av${ring ? '' : ' no-ring'}`} title={name}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.46), background: bg, color: light ? '#0b0b0d' : '#fff' }}>{ch}</span>
  );
}
function AvatarStack({ members, max = 4, size = 22 }) {
  const list = members || [];
  return (
    <span className="lsa-stack">
      {list.slice(0, max).map((m) => <Avatar key={m.cid} cid={m.cid} name={m.name} size={size} />)}
      {list.length > max ? <span className="lsa-av lsa-more" style={{ width: size, height: size }}>+{list.length - max}</span> : null}
    </span>
  );
}

/** "Jordan", "Jordan and Sam", "Jordan, Sam and 2 others" */
function namesLine(names) {
  if (!names.length) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  const rest = names.length - 2;
  return `${names[0]}, ${names[1]} and ${rest} ${rest === 1 ? 'other' : 'others'}`;
}

/* ---------------------------------------------------------------- lyrics */

/** The session song's lyrics, following the music: the line being sung
 *  stays put and lights up. Click a line to go there (when you're allowed
 *  to seek). `big` is the Hangout's larger type. */
function SessionLyrics({ lyrics, now, art, canSeek, bare = false, big = false }) {
  const t = usePlaybackTime();
  const synced = lyrics?.synced?.length ? lyrics.synced : null;
  const plain = !synced && lyrics?.plain ? lyrics.plain : null;
  const raw = synced ? activeLyricIndex(synced, t) : -1;
  const held = useRef({ idx: -1, time: 0, lines: null });
  let idx = raw;
  if (held.current.lines === synced && raw < held.current.idx && held.current.time - t < 0.5) idx = held.current.idx;
  held.current = { idx, time: Math.max(t, idx === held.current.idx ? held.current.time : 0), lines: synced };

  const viewRef = useRef(null);
  const lineRefs = useRef([]);
  const [offset, setOffset] = useState(0);
  useLayoutEffect(() => {
    const view = viewRef.current;
    const el = lineRefs.current[Math.max(0, idx)];
    if (!view || !el) return;
    setOffset(Math.round(view.clientHeight * (big ? 0.3 : 0.42) - (el.offsetTop + el.offsetHeight / 2)));
  }, [idx, synced, big]);

  return (
    <div className={`lsa-lyrics${big ? ' is-big' : ''}`}>
      {now && !bare ? (
        <div className="lsa-lyhead">
          <Art src={art} size={34} />
          <div className="lsa-mid">
            <div className="lsa-nm is-sm">{now.song.title}</div>
            <div className="lsa-sub">{now.song.artist}</div>
          </div>
        </div>
      ) : null}
      {!now ? (
        <div className="lsa-lyempty">Lyrics show here once a song is playing.</div>
      ) : synced ? (
        <div className="lsa-lyview" ref={viewRef}>
          <div className="lsa-lycol" style={{ transform: `translateY(${offset}px)` }}>
            {synced.map((l, i) => (
              <div key={i} ref={(el) => { lineRefs.current[i] = el; }}
                className={`lsa-lyl${i === idx ? ' is-cur' : i < idx ? ' is-past' : ''}${canSeek ? ' can-seek' : ''}`}
                onClick={canSeek ? () => sessionSeek(l.time * 1000) : undefined}>
                {l.text || '♪'}
              </div>
            ))}
          </div>
        </div>
      ) : plain ? (
        <div className="lsa-lyview is-plain">{plain}</div>
      ) : (
        <div className="lsa-lyempty">
          {lyrics?.instrumental ? 'Instrumental' : lyrics ? 'No lyrics for this song.' : 'Looking for lyrics…'}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ chat */

function chatLine(m) {
  if (m.kind === 'join') return `${m.name} joined`;
  if (m.kind === 'leave') return `${m.name} left`;
  if (m.kind === 'add') return m.count ? `${m.name} added ${m.count} songs` : `${m.name} added ${m.title}${m.artist ? ` by ${m.artist}` : ''}`;
  return '';
}

function SessionChat({ chat, me }) {
  const [text, setText] = useState('');
  const listRef = useRef(null);
  const stick = useRef(true);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chat.length]);
  const send = () => { if (sessionChat(text)) setText(''); };
  return (
    <div className="lsa-chat">
      <div className="lsa-chatlist" ref={listRef}
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
        {chat.length ? chat.map((m, i) => {
          if (m.kind) return <div key={m.id} className="lsa-note">{chatLine(m)}</div>;
          const prev = chat[i - 1];
          const cont = prev && !prev.kind && prev.cid === m.cid && m.at - prev.at < 120_000;
          const mine = m.cid === me;
          return (
            <div key={m.id} className={`lsa-msg${mine ? ' is-me' : ''}${cont ? ' is-cont' : ''}`}>
              {cont || mine ? null : <Avatar cid={m.cid} name={m.name} size={22} ring={false} />}
              <div className="lsa-msgbody">
                {cont ? null : <div className="lsa-msgname">{mine ? 'You' : m.name}</div>}
                <div className="lsa-msgtext">{m.text}</div>
              </div>
            </div>
          );
        }) : <div className="lsa-lyempty">Say hi. Messages here are seen by everyone in the session.</div>}
      </div>
      <div className="lsa-chatin">
        <div className="lsa-reacts">
          {REACTIONS.map((e) => (
            <button key={e} type="button" className="lsa-react" onClick={() => sessionReact(e)} aria-label={`React ${e}`}>{e}</button>
          ))}
        </div>
        <div className="lsa-row">
          <input className="lsa-input" value={text} maxLength={400} placeholder="Message everyone"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <button type="button" className="lsa-btn is-solid" disabled={!text.trim()} onClick={send}>Send</button>
        </div>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- queue */

function UpNext({ st, artOf, withNow = false, pos = 0 }) {
  const s = st.session;
  const host = isHost();
  const canAdd = can('add');
  const canControl = can('skip');
  const queue = s.queue || [];
  const now = s.now;
  const [drag, setDrag] = useState(null);
  const nameOf = (cid) => (cid === st.me ? 'You' : s.members?.find((m) => m.cid === cid)?.name || 'Someone');
  return (
    <div className="lsa-scroll">
      {withNow ? (
        <>
          <div className="lsa-sec">Now Playing</div>
          {now ? (
            <div className="lsa-now">
              <Art src={artOf(now.song)} size={48} />
              <div className="lsa-mid">
                <div className="lsa-nm">{now.song.title}</div>
                <div className="lsa-sub">{now.song.artist}</div>
                <div className="lsa-by">
                  {st.local.playable ? `Added by ${nameOf(now.by)}` : 'Not on Spotify or in your library, so it’s silent for you'}
                </div>
              </div>
              <span className="lsa-time">{fmt(pos)}{now.song.durationMs ? ` / ${fmt(now.song.durationMs)}` : ''}</span>
            </div>
          ) : (
            <div className="lsa-empty">Nothing yet. Play any song in Studio and it starts for everyone.</div>
          )}
        </>
      ) : null}
      <div className="lsa-sec">
        Up Next {queue.length ? <span className="lsa-ct">{queue.length}</span> : null}
        {host && queue.length ? <button type="button" className="lsa-link" onClick={sessionClear}>Clear</button> : null}
      </div>
      {queue.length ? queue.map((q, i) => {
        const mine = q.by === st.me;
        return (
          <div key={q.qid}
            className={`lsa-q${drag?.over === i ? ' is-over' : ''}${drag?.qid === q.qid ? ' is-drag' : ''}${i === 0 ? ' is-next' : ''}`}
            draggable={canAdd}
            onDragStart={(e) => { setDrag({ qid: q.qid, over: i }); e.dataTransfer.effectAllowed = 'move'; }}
            onDragOver={(e) => { if (drag) { e.preventDefault(); if (drag.over !== i) setDrag({ ...drag, over: i }); } }}
            onDrop={(e) => { e.preventDefault(); if (drag && drag.qid !== q.qid) sessionMove(drag.qid, i); setDrag(null); }}
            onDragEnd={() => setDrag(null)}>
            {canAdd ? <span className="lsa-grip"><Ico d={I.grip} size={12} /></span> : null}
            <Art src={artOf(q.song)} size={36} />
            <div className="lsa-mid">
              <div className="lsa-nm is-sm">{q.song.title}</div>
              <div className="lsa-sub">{q.song.artist}</div>
            </div>
            <span className="lsa-qacts">
              {canControl ? (
                <button type="button" className="lsa-ic" title="Play Now" aria-label="Play now" onClick={() => sessionJump(q.qid)}><Ico d={I.play} size={11} w={2.4} /></button>
              ) : null}
              {host || mine ? (
                <button type="button" className="lsa-ic" title="Remove" aria-label="Remove" onClick={() => sessionRemove(q.qid)}><Ico d={I.x} size={11} w={2.4} /></button>
              ) : null}
            </span>
            <span title={`Added by ${nameOf(q.by)}`}><Avatar cid={q.by} name={nameOf(q.by)} size={20} ring={false} /></span>
          </div>
        );
      }) : (
        <div className="lsa-empty">
          {canAdd
            ? 'Add songs from anywhere in Studio. Play, Add to Queue and Play Next all add here for everyone.'
            : 'Only the host can add songs in this session.'}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- people */

function People({ st }) {
  const s = st.session;
  const host = isHost();
  return (
    <div className="lsa-scroll">
      <div className="lsa-sec">Listening <span className="lsa-ct">{s.members?.length || 0}</span></div>
      {(s.members || []).map((m) => (
        <div key={m.cid} className="lsa-person-row">
          <Avatar cid={m.cid} name={m.name} size={30} ring={false} />
          <div className="lsa-mid">
            <div className="lsa-nm is-sm">{m.cid === st.me ? `${m.name} (You)` : m.name}</div>
            <div className="lsa-sub">{m.host ? 'Host' : 'Listening'}</div>
          </div>
          {m.host ? <span className="lsa-crown"><Ico d={I.crown} size={12} w={2.2} /></span> : null}
          {host && m.cid !== st.me ? (
            <span className="lsa-qacts is-shown">
              <button type="button" className="lsa-btn is-sm" onClick={() => sessionMakeHost(m.cid)}>Make Host</button>
              <button type="button" className="lsa-btn is-sm is-danger" onClick={() => sessionKick(m.cid)}>Remove</button>
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function Settings({ s }) {
  return (
    <div className="lsa-scroll" style={{ paddingTop: 8 }}>
      <div className="lsa-set">
        <span>Who Can Add Songs</span>
        <div className="lsa-seg">
          {[['all', 'Everyone'], ['host', 'Only Me']].map(([v, l]) => (
            <button key={v} type="button" className={s.settings?.add === v ? 'on' : ''} onClick={() => sessionSettings({ add: v })}>{l}</button>
          ))}
        </div>
      </div>
      <div className="lsa-set">
        <span>Who Can Pause and Skip</span>
        <div className="lsa-seg">
          {[['all', 'Everyone'], ['host', 'Only Me']].map(([v, l]) => (
            <button key={v} type="button" className={s.settings?.skip === v ? 'on' : ''} onClick={() => sessionSettings({ skip: v })}>{l}</button>
          ))}
        </div>
      </div>
      <div className="lsa-empty" style={{ paddingTop: 10 }}>To make someone host or remove them, open People.</div>
    </div>
  );
}

/* ---------------------------------------------------------- start or join */

function CodeBoxes({ value, onChange, onDone, autoFocus }) {
  const ref = useRef(null);
  const chars = value.replace(/[^A-Z0-9]/g, '').slice(0, 6);
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]);
  return (
    <div className="lsa-codeboxes" onClick={() => ref.current?.focus()}>
      {/* One real input under six drawn boxes: typing, pasting and deleting
          all just work, with or without the dash. */}
      <input ref={ref} className="lsa-codeinput" value={chars} aria-label="Session code" spellCheck={false} autoComplete="off"
        onChange={(e) => {
          const v = (parseInvite(e.target.value) || e.target.value).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
          onChange(v);
          if (v.length === 6) onDone?.(v);
        }} />
      {Array.from({ length: 6 }).map((_, i) => (
        <React.Fragment key={i}>
          {i === 3 ? <span className="lsa-codedash">-</span> : null}
          <span className={`lsa-codebox${i === Math.min(chars.length, 5) ? ' is-at' : ''}${chars[i] ? ' is-full' : ''}`}>{chars[i] || ''}</span>
        </React.Fragment>
      ))}
    </div>
  );
}

function StartOrJoin({ st }) {
  const [name, setName] = useState(() => savedName());
  const [editName, setEditName] = useState(() => !savedName());
  const [code, setCode] = useState('');
  const [recent, setRecent] = useState([]);
  const nameRef = useRef(null);
  const busy = st.status === 'connecting';
  const nameOk = name.trim().length > 0;

  // Sessions you were in that are still going, newest first.
  useEffect(() => {
    let alive = true;
    const list = recentSessions().slice(0, 4);
    Promise.all(list.map(async (r) => ({ ...r, live: await checkSession(r.code) }))).then((rows) => {
      if (alive) setRecent(rows.filter((r) => r.live));
    });
    return () => { alive = false; };
  }, []);

  const needName = () => { if (nameOk) { saveName(name.trim()); return false; } setEditName(true); setTimeout(() => nameRef.current?.focus(), 0); return true; };
  const start = () => { if (!needName()) startSession(name.trim()); };
  const join = (c) => { if (!needName()) joinSession(c, name.trim()); };

  return (
    <div className="lsa-start">
      <div className="lsa-who">
        {editName ? (
          <label className="lsa-namefield">
            <span>Your Name</span>
            <input ref={nameRef} className="lsa-input" value={name} maxLength={40} placeholder="What friends see" autoFocus={!savedName()}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => { if (nameOk) { saveName(name.trim()); setEditName(false); } }}
              onKeyDown={(e) => { if (e.key === 'Enter' && nameOk) { saveName(name.trim()); setEditName(false); } }} spellCheck={false} />
          </label>
        ) : (
          <span>You’ll show up as <b>{name}</b> · <button type="button" className="lsa-link is-inline" onClick={() => { setEditName(true); setTimeout(() => nameRef.current?.focus(), 0); }}>Change</button></span>
        )}
      </div>
      <div className="lsa-cards">
        <div className="lsa-card is-start">
          <span className="lsa-cardic"><Ico d={I.headphones} size={20} w={1.8} /></span>
          <div className="lsa-cardt">Start a Session</div>
          <div className="lsa-cardd">What you’re playing keeps going. Friends join with a code and hear it in perfect sync.</div>
          <button type="button" className="lsa-btn is-solid is-wide is-tall" disabled={busy} onClick={start}>
            {busy && !code ? 'Starting…' : 'Start'}
          </button>
        </div>
        <div className="lsa-card">
          <span className="lsa-cardic"><Ico d={I.key} size={20} w={1.8} /></span>
          <div className="lsa-cardt">Join a Friend</div>
          <div className="lsa-cardd">Type the code they sent you.</div>
          <CodeBoxes value={code} onChange={(v) => { setCode(v); if (st.status === 'error') clearListenError(); }} onDone={join} />
          <div className="lsa-cardhint">
            {busy && code.length === 6 ? 'Joining…' : st.error && (st.status === 'error' || st.status === 'ended') ? <span className="lsa-err">{st.error}</span> : 'Joins as soon as all six are in.'}
          </div>
        </div>
      </div>
      {recent.length ? (
        <div className="lsa-recent">
          <div className="lsa-sec" style={{ padding: '0 2px 8px' }}>Recent Sessions</div>
          {recent.map((r) => (
            <div key={r.code} className="lsa-recentrow">
              <Avatar cid={r.live.host || r.host || r.code} name={r.live.host || r.host || r.code} size={28} ring={false} />
              <div className="lsa-mid">
                <div className="lsa-nm is-sm">{r.live.host || r.host ? `${r.live.host || r.host}’s session` : `Session ${r.code}`}</div>
                <div className="lsa-sub">Live now{r.live.title ? ` · ${r.live.title}` : ''} · {r.live.listeners} listening</div>
              </div>
              <button type="button" className="lsa-btn is-sm" disabled={busy} onClick={() => join(r.code)}>Rejoin</button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ================================================================ panel */

export default function ListenAlongPanel({ anchor, onClose, artFor = null, lyrics = null }) {
  const st = useListen();
  const live = inSession() && !!st.session;
  const s = st.session;
  const host = isHost();
  const [view, setView] = useState('main'); // main | settings
  const [wide, setWideState] = useState(() => readKey(WIDE_KEY, '0') === '1');
  const setWide = (v) => { setWideState(v); writeKey(WIDE_KEY, v ? '1' : '0'); };
  const [tab, setTabState] = useState(() => readKey(TAB_KEY, 'queue'));
  const setTab = (v) => { setTabState(v); writeKey(TAB_KEY, v); };
  const [wtab, setWtabState] = useState(() => readKey(WTAB_KEY, 'chat'));
  const setWtab = (v) => { setWtabState(v); writeKey(WTAB_KEY, v); };
  const [copied, setCopied] = useState(false);
  const offset = useSyncReadout(live);
  const pos = useProgress(s?.now);
  const isWide = live && wide;


  const width = isWide ? Math.min(900, window.innerWidth - 24) : live ? 360 : Math.min(620, window.innerWidth - 24);
  const height = isWide ? Math.min(620, window.innerHeight - 24) : live ? Math.min(600, window.innerHeight - 40) : null;

  /* A floating card, not a menu: the app stays usable while it's open, and
     it can be dragged anywhere by its top bar. Where you leave it is kept. */
  const panelRef = useRef(null);
  const clampPos = (p, w = width) => {
    const h = panelRef.current?.offsetHeight || height || 300;
    return {
      x: Math.max(8, Math.min(p.x, window.innerWidth - w - 8)),
      y: Math.max(8, Math.min(p.y, window.innerHeight - Math.min(h, 160) - 8)),
    };
  };
  const [place, setPlace] = useState(() => {
    const saved = loadPos();
    if (saved) return saved;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    return { x: Math.max(8, (anchor?.x ?? vw - 24) - 380), y: Math.max(8, (anchor?.y ?? vh - 90) - 8 - 560) };
  });
  // Opened as the Hangout from the strip: full size, sitting just above the bar.
  useEffect(() => {
    if (!anchor?.wide) return;
    setWide(true);
    if (anchor.above == null) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(900, vw - 24);
    const h = Math.min(620, vh - 24);
    setPlace({ x: Math.max(8, vw - w - 16), y: Math.max(8, vh - anchor.above - 12 - h) });
  }, [anchor?.n]);
  // Growing or shrinking keeps it on screen.
  useLayoutEffect(() => { setPlace((p) => clampPos(p, width)); }, [width, height]);
  useEffect(() => {
    const onResize = () => setPlace((p) => clampPos(p));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [width]);
  const startDrag = (e) => {
    if (e.button !== 0 || e.target.closest('button, input, a')) return;
    e.preventDefault();
    const sx = e.clientX - place.x;
    const sy = e.clientY - place.y;
    let last = place;
    const move = (ev) => { last = clampPos({ x: ev.clientX - sx, y: ev.clientY - sy }); setPlace(last); };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      writeKey(POS_KEY, JSON.stringify(last));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const artOf = (song) => (artFor ? artFor(song) : null) || song?.art || '';
  useEffect(() => { if (!host && view === 'settings') setView('main'); }, [host, view]);
  // Chat seen while it's showing; unread counts only otherwise.
  const chatShowing = live && view === 'main' && (isWide ? wtab === 'chat' : tab === 'chat');
  useEffect(() => {
    setChatOpen(chatShowing);
    return () => setChatOpen(false);
  }, [chatShowing]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(st.code); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* ignore */ }
  };
  const inSync = offset == null ? null : Math.abs(offset) <= 30;
  const others = (s?.members || []).filter((m) => m.cid !== st.me);
  const nameOf = (cid) => (cid === st.me ? 'You' : s?.members?.find((m) => m.cid === cid)?.name || 'Someone');
  const unreadBadge = st.unread ? <span className="lsa-badge">{st.unread > 9 ? '9+' : st.unread}</span> : null;

  const sync = (
    <span className={`lsa-sync${st.status === 'reconnecting' || inSync === false || !st.local.playable ? ' is-warn' : ''}`}
      title={offset == null ? '' : `${offset > 0 ? '+' : ''}${offset} ms from the session`}>
      <i />
      {st.status === 'reconnecting' ? 'Reconnecting' : !st.local.playable ? 'Can’t Play This One' : inSync === false ? 'Catching Up' : 'In Sync'}
    </span>
  );

  let body;
  if (!listenAvailable()) {
    body = <div className="lsa-pad"><p className="lsa-text">Listen Along isn’t set up in this version of Studio yet.</p></div>;
  } else if (!live) {
    body = <StartOrJoin st={st} />;
  } else if (view === 'settings') {
    body = <Settings s={s} />;
  } else if (isWide) {
    const now = s.now;
    const art = now ? artOf(now.song) : '';
    body = (
      <div className="lsa-hang">
        <div className="lsa-stage">
          <div className="lsa-stagebg" style={{ backgroundImage: art ? `url("${art}")` : 'none' }} />
          <div className="lsa-hero">
            <Art src={art} size={128} radius={12} />
            <div className="lsa-mid">
              <div className="lsa-eyebrow">{now ? `Now Playing${now.by ? ` · Added by ${nameOf(now.by)}` : ''}` : 'Nothing Playing Yet'}</div>
              <div className="lsa-herot">{now ? now.song.title : 'Play any song in Studio'}</div>
              <div className="lsa-heros">{now ? now.song.artist : 'It starts for everyone.'}</div>
              {now ? (
                <div className="lsa-heroprog">
                  <span>{fmt(pos)}</span>
                  <span className="lsa-bar2"><i style={{ width: `${now.song.durationMs ? Math.min(100, (pos / now.song.durationMs) * 100) : 0}%` }} /></span>
                  <span>{now.song.durationMs ? fmt(now.song.durationMs) : ''}</span>
                </div>
              ) : null}
              {!st.local.playable ? <div className="lsa-warn">Not on Spotify or in your library, so it’s silent for you.</div> : null}
            </div>
          </div>
          <SessionLyrics lyrics={lyrics} now={now} art={art} canSeek={can('skip')} bare big />
          {st.reactions.length ? (
            <div className="lsa-floats is-stage" aria-live="polite">
              {st.reactions.map((r) => <span key={r.id} className="lsa-float"><b>{r.emoji}</b>{r.name}</span>)}
            </div>
          ) : null}
        </div>
        <div className="lsa-side">
          <div className="lsa-tabs" role="tablist">
            {[['chat', 'Chat'], ['queue', 'Up Next'], ['people', 'People']].map(([v, l]) => (
              <button key={v} type="button" role="tab" aria-selected={wtab === v} className={wtab === v ? 'on' : ''} onClick={() => setWtab(v)}>
                {l}
                {v === 'chat' && wtab !== 'chat' ? unreadBadge : null}
                {v === 'queue' && s.queue?.length ? <span className="lsa-tabct">{s.queue.length}</span> : null}
                {v === 'people' ? <span className="lsa-tabct">{s.members?.length || 0}</span> : null}
              </button>
            ))}
          </div>
          {wtab === 'chat' ? <SessionChat chat={st.chat} me={st.me} />
            : wtab === 'people' ? <People st={st} />
              : <UpNext st={st} artOf={artOf} />}
        </div>
      </div>
    );
  } else {
    body = (
      <>
        <div className="lsa-pad lsa-head">
          <div className="lsa-invite">
            <span className="lsa-codelbl">Code</span>
            <span className="lsa-code">{st.code}</span>
            <button type="button" className="lsa-btn is-sm" onClick={copy}>
              <Ico d={I.copy} size={12} /> {copied ? 'Copied' : 'Copy Code'}
            </button>
          </div>
          <div className="lsa-headpeople">
            <AvatarStack members={s.members} max={6} />
            <span className="lsa-sub">{others.length ? `You and ${namesLine(others.map((m) => m.name))}` : 'Just you so far. Share the code.'}</span>
            <span className="lsa-headbtns">
              <button type="button" className="lsa-btn is-sm" onClick={leaveSession}>Leave</button>
              {host ? <button type="button" className="lsa-btn is-sm is-danger" onClick={endSession} title="Ends the session for everyone">End Session</button> : null}
            </span>
          </div>
        </div>
        <div className="lsa-tabs" role="tablist">
          {[['queue', 'Up Next'], ['lyrics', 'Lyrics'], ['chat', 'Chat']].map(([v, l]) => (
            <button key={v} type="button" role="tab" aria-selected={tab === v} className={tab === v ? 'on' : ''} onClick={() => setTab(v)}>
              {l}
              {v === 'chat' && tab !== 'chat' ? unreadBadge : null}
              {v === 'queue' && s.queue?.length ? <span className="lsa-tabct">{s.queue.length}</span> : null}
            </button>
          ))}
        </div>
        {tab === 'lyrics' ? <SessionLyrics lyrics={lyrics} now={s.now} art={s.now ? artOf(s.now.song) : ''} canSeek={can('skip')} />
          : tab === 'chat' ? <SessionChat chat={st.chat} me={st.me} />
            : <UpNext st={st} artOf={artOf} withNow pos={pos} />}
        {tab !== 'chat' ? (
          <div className="lsa-foot">
            <div className="lsa-reacts">
              {REACTIONS.map((e) => (
                <button key={e} type="button" className="lsa-react" onClick={() => sessionReact(e)} aria-label={`React ${e}`}>{e}</button>
              ))}
            </div>
          </div>
        ) : null}
        {st.reactions.length ? (
          <div className="lsa-floats" aria-live="polite">
            {st.reactions.map((r) => <span key={r.id} className="lsa-float"><b>{r.emoji}</b>{r.name}</span>)}
          </div>
        ) : null}
      </>
    );
  }

  return (
    <Modal>
      <div ref={panelRef} className={`lsa-panel${isWide ? ' is-wide' : ''}`} role="dialog" aria-label="Listen Along"
        style={{ position: 'fixed', zIndex: 300, left: place.x, top: place.y, width, ...MENU_SURFACE, padding: 0, animation: 'none', ...(height ? { height } : null) }}>
        {/* The top bar: drag it to move the panel. */}
        <div className="lsa-bar" onPointerDown={startDrag}>
          {view === 'settings' ? (
            <button type="button" className="lsa-ic is-flat" title="Back" aria-label="Back" onClick={() => setView('main')}><Ico d={I.back} size={13} w={2.2} /></button>
          ) : null}
          <span className="lsa-title">{view === 'settings' ? 'Session Settings' : 'Listen Along'}</span>
          {live && view === 'main' ? sync : null}
          <span style={{ flex: 1 }} />
          {isWide && view === 'main' ? (
            <>
              <AvatarStack members={s.members} max={4} />
              <span className="lsa-barnote">{s.members?.length || 1} listening</span>
              <button type="button" className="lsa-btn is-sm" onClick={copy} title="Copy the code">{st.code} · {copied ? 'Copied' : 'Copy'}</button>
              <span className="lsa-barsep" />
              <button type="button" className="lsa-btn is-sm" onClick={leaveSession}>Leave</button>
              {host ? <button type="button" className="lsa-btn is-sm is-danger" onClick={endSession} title="Ends the session for everyone">End Session</button> : null}
              <span className="lsa-barsep" />
            </>
          ) : null}
          {live && view === 'main' ? (
            <button type="button" className="lsa-ic is-flat" title={isWide ? 'Smaller' : 'Hangout'} aria-label={isWide ? 'Make smaller' : 'Open the Hangout'}
              onClick={() => setWide(!isWide)}><Ico d={isWide ? I.shrink : I.grow} size={13} w={2} /></button>
          ) : null}
          {live && host && view === 'main' ? (
            <button type="button" className="lsa-ic is-flat" title="Session Settings" aria-label="Session settings" onClick={() => setView('settings')}><Ico d={I.gear} size={14} w={1.8} /></button>
          ) : null}
          <button type="button" className="lsa-ic is-flat" title="Close" aria-label="Close" onClick={onClose}><Ico d={I.x} size={13} w={2.2} /></button>
        </div>
        {body}
      </div>
      <style>{CSS}</style>
    </Modal>
  );
}

/* ========================================================== the strip */

/**
 * Above the Now Playing bar while you're in a session: who you're with,
 * the latest thing said (or who added the song), and the way back in. Kept
 * to its content's width, so it covers as little of the page as it can.
 */
/** The strip's height, so the shell can leave it a row of its own. */
export const LISTEN_STRIP_H = 38;

export function ListenStrip({ onOpen }) {
  const st = useListen();
  const s = st.session;
  const [, bump] = useState(0);
  // The latest message shows for a while, then gives way to the song's credit.
  const last = [...(st.chat || [])].reverse().find((m) => !m.kind);
  const fresh = last && Date.now() - (last.at || 0) < 20_000 && last.cid !== st.me;
  useEffect(() => {
    if (!fresh) return undefined;
    const t = setTimeout(() => bump((n) => n + 1), 20_500 - (Date.now() - (last.at || 0)));
    return () => clearTimeout(t);
  }, [last?.id, fresh]);
  if (!inSession() || !s) return null;
  const others = (s.members || []).filter((m) => m.cid !== st.me);
  const nameOf = (cid) => (cid === st.me ? 'you' : s.members?.find((m) => m.cid === cid)?.name || 'someone');
  const offset = syncOffsetMs();
  const warn = st.status === 'reconnecting' || !st.local.playable || (offset != null && Math.abs(offset) > 30);
  return (
    <div className="lsa-strip">
      <span className={`lsa-sync${warn ? ' is-warn' : ''}`}><i />{st.status === 'reconnecting' ? 'Reconnecting' : 'Listening Along'}</span>
      {others.length ? (
        <>
          <span className="lsa-strip-dim">with</span>
          <AvatarStack members={others} max={3} size={20} />
          <b>{namesLine(others.map((m) => m.name))}</b>
        </>
      ) : <span className="lsa-strip-dim">Code {st.code} · waiting for friends</span>}
      {fresh || s.now ? <span className="lsa-strip-dim lsa-strip-sep">·</span> : null}
      {fresh ? (
        <span className="lsa-strip-msg">{others.length > 1 ? <b>{last.name} </b> : null}“{last.text}”</span>
      ) : s.now ? (
        <span className="lsa-strip-dim lsa-strip-msg">{s.now.song.title} · added by {nameOf(s.now.by)}</span>
      ) : null}
      <span className="lsa-strip-btns">
        <button type="button" className="lsa-btn is-sm" onClick={onOpen}>
          Open Hangout{st.unread ? <span className="lsa-badge">{st.unread > 9 ? '9+' : st.unread}</span> : null}
        </button>
        <button type="button" className="lsa-btn is-sm is-danger" onClick={leaveSession}>Leave</button>
      </span>
      {st.reactions.length ? (
        <span className="lsa-floats is-strip" aria-live="polite">
          {st.reactions.map((r) => <span key={r.id} className="lsa-float"><b>{r.emoji}</b>{r.name}</span>)}
        </span>
      ) : null}
      <style>{CSS}</style>
    </div>
  );
}

/** The Now Playing bar's button: who's listening, at a glance. */
export function ListenAlongIcon({ size = 17 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="9" cy="8" r="3.2" /><path d="M3 20a6 6 0 0 1 12 0" /><path d="M16.5 5.5a4.5 4.5 0 0 1 0 6M19 3a8 8 0 0 1 0 11" />
    </svg>
  );
}

const CSS = `
.lsa-panel { display: flex; flex-direction: column; max-height: min(620px, calc(100vh - 40px)); overflow: hidden; color: var(--st-text); font-size: 13px; }
.lsa-pad { padding: 14px 14px 12px; }
.lsa-head { border-bottom: 1px solid rgba(var(--st-fg-rgb), 0.08); padding-top: 12px; padding-bottom: 12px; }
.lsa-bar { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 14px; cursor: grab; user-select: none;
  border-bottom: 1px solid rgba(var(--st-fg-rgb), 0.08); }
.lsa-bar:active { cursor: grabbing; }
.lsa-title { font-size: 13.5px; font-weight: 800; }
.lsa-ic.is-flat { border-color: transparent; background: transparent; color: rgba(var(--st-fg-rgb), 0.55); }
.lsa-ic.is-flat:hover { background: rgba(var(--st-fg-rgb), 0.1); color: var(--st-text); }
.lsa-codelbl { font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(var(--st-fg-rgb), 0.35); }
.lsa-text { margin: 6px 0 12px; font-size: 12.5px; line-height: 1.5; color: rgba(var(--st-sub-rgb), 0.6); }
.lsa-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 10px; }
.lsa-field .lsa-input { flex: none; width: 100%; }
.lsa-field > span { font-size: 11px; font-weight: 700; color: rgba(var(--st-sub-rgb), 0.55); }
.lsa-input { flex: 1; min-width: 0; height: 34px; padding: 0 11px; border-radius: 8px; font: inherit; font-size: 13px; color: var(--st-text);
  background: rgba(var(--st-fg-rgb), 0.04); border: 1px solid rgba(var(--st-fg-rgb), 0.12); outline: none; box-sizing: border-box; }
.lsa-input:focus { border-color: rgba(var(--st-acc-rgb), 0.6); }
.lsa-row { display: flex; gap: 8px; }
.lsa-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 13px; border-radius: 8px; cursor: pointer;
  font: inherit; font-size: 12px; font-weight: 700; white-space: nowrap; color: rgba(var(--st-fg-rgb), 0.85);
  background: rgba(var(--st-fg-rgb), 0.06); border: 1px solid rgba(var(--st-fg-rgb), 0.12); }
.lsa-btn:hover:not([disabled]) { background: rgba(var(--st-fg-rgb), 0.11); color: var(--st-text); }
.lsa-btn[disabled] { opacity: 0.5; cursor: default; }
.lsa-btn.is-solid { background: rgb(var(--st-acc-rgb)); border-color: transparent; color: var(--st-acc-ink, #0d0f1c); }
.lsa-btn.is-solid:hover:not([disabled]) { filter: brightness(1.08); background: rgb(var(--st-acc-rgb)); color: var(--st-acc-ink, #0d0f1c); }
.lsa-btn.is-wide { width: 100%; }
.lsa-btn.is-sm { height: 26px; padding: 0 9px; font-size: 11px; border-radius: 7px; }
.lsa-btn.is-danger { color: rgb(240,130,120); }
.lsa-or { display: flex; align-items: center; gap: 10px; margin: 14px 0 10px; font-size: 11px; color: rgba(var(--st-sub-rgb), 0.4); }
.lsa-or::before, .lsa-or::after { content: ''; flex: 1; height: 1px; background: rgba(var(--st-fg-rgb), 0.08); }
.lsa-err { margin-top: 10px; font-size: 12px; color: rgb(240,140,130); }
.lsa-sync { margin-left: auto; margin-right: 4px; display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; color: rgba(140,220,160,0.95); }
.lsa-sync i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; box-shadow: 0 0 0 3px rgba(140,220,160,0.15); }
.lsa-sync.is-warn { color: rgba(240,190,120,0.95); }
.lsa-sync.is-warn i { box-shadow: 0 0 0 3px rgba(240,190,120,0.15); }
.lsa-invite { display: flex; align-items: center; gap: 8px; }
.lsa-code { font-size: 17px; font-weight: 800; line-height: 1; letter-spacing: 0.08em; font-variant-numeric: tabular-nums; margin-right: auto; }
.lsa-people { display: flex; flex-wrap: wrap; gap: 6px 12px; margin-top: 12px; }
.lsa-person { position: relative; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; min-width: 0; }
.lsa-pname { max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lsa-av { width: 22px; height: 22px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
  font-size: 10.5px; font-weight: 800; background: rgba(var(--st-fg-rgb), 0.1); color: var(--st-text); }
.lsa-av.is-host { background: rgba(var(--st-acc-rgb), 0.25); color: rgb(var(--st-acc-rgb)); }
.lsa-crown { color: rgb(var(--st-acc-rgb)); display: inline-flex; }
.lsa-pmenu { position: absolute; top: calc(100% + 4px); left: 0; z-index: 2; display: flex; flex-direction: column; padding: 4px; border-radius: 9px;
  background: var(--surface-raised, var(--surface)); border: 1px solid var(--border); box-shadow: 0 12px 30px rgba(0,0,0,0.5); }
.lsa-pmenu button { border: none; background: none; text-align: left; padding: 6px 10px; border-radius: 6px; cursor: pointer; font: inherit; font-size: 12px; color: var(--st-text); white-space: nowrap; }
.lsa-pmenu button:hover { background: rgba(var(--st-fg-rgb), 0.08); }
.lsa-pmenu button.is-danger { color: rgb(240,130,120); }
.lsa-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 8px 10px; scrollbar-width: thin; }
.lsa-sec { display: flex; align-items: center; gap: 8px; padding: 12px 6px 6px; font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(var(--st-fg-rgb), 0.35); }
.lsa-ct { letter-spacing: 0; color: rgba(var(--st-fg-rgb), 0.25); }
.lsa-link { margin-left: auto; border: none; background: none; padding: 0; cursor: pointer; font: inherit; font-size: 11px; font-weight: 650; letter-spacing: 0; text-transform: none; color: rgba(var(--st-fg-rgb), 0.45); }
.lsa-link:hover { color: var(--st-text); }
.lsa-art { flex-shrink: 0; border-radius: 6px; background-color: rgba(var(--st-fg-rgb), 0.08); background-size: cover; background-position: center; }
.lsa-now { display: flex; align-items: center; gap: 11px; padding: 4px 6px; }
.lsa-mid { flex: 1; min-width: 0; }
.lsa-nm { font-size: 13.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lsa-nm.is-sm { font-size: 12.5px; font-weight: 650; }
.lsa-sub { font-size: 11.5px; color: rgba(var(--st-sub-rgb), 0.55); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }
.lsa-by { font-size: 11px; color: rgba(var(--st-sub-rgb), 0.4); margin-top: 3px; }
.lsa-time { flex-shrink: 0; font-size: 11px; color: rgba(var(--st-sub-rgb), 0.45); font-variant-numeric: tabular-nums; }
.lsa-empty { padding: 6px 6px 4px; font-size: 12px; line-height: 1.5; color: rgba(var(--st-sub-rgb), 0.45); }
.lsa-q { display: flex; align-items: center; gap: 9px; padding: 5px 6px; border-radius: 8px; }
.lsa-q:hover { background: rgba(var(--st-fg-rgb), 0.05); }
.lsa-q.is-drag { opacity: 0.4; }
.lsa-q.is-over { box-shadow: inset 0 2px 0 rgb(var(--st-acc-rgb)); }
.lsa-grip { color: rgba(var(--st-fg-rgb), 0.25); cursor: grab; display: inline-flex; margin-right: -3px; }
.lsa-qacts { display: inline-flex; gap: 4px; opacity: 0; transition: opacity 0.12s ease; }
.lsa-q:hover .lsa-qacts { opacity: 1; }
.lsa-ic { width: 26px; height: 26px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
  border: 1px solid rgba(var(--st-fg-rgb), 0.1); background: rgba(var(--st-fg-rgb), 0.05); color: rgba(var(--st-fg-rgb), 0.75); }
.lsa-ic:hover { background: rgba(var(--st-fg-rgb), 0.12); color: var(--st-text); }
.lsa-set { display: flex; align-items: center; gap: 10px; padding: 5px 6px; font-size: 12px; }
.lsa-set > span { flex: 1; color: rgba(var(--st-sub-rgb), 0.7); }
.lsa-seg { display: inline-flex; padding: 2px; border-radius: 8px; background: rgba(var(--st-fg-rgb), 0.06); border: 1px solid rgba(var(--st-fg-rgb), 0.08); }
.lsa-seg button { border: none; background: transparent; cursor: pointer; font: inherit; font-size: 11px; font-weight: 700; padding: 4px 9px; border-radius: 6px; color: rgba(var(--st-fg-rgb), 0.55); }
.lsa-seg button.on { background: rgba(var(--st-fg-rgb), 0.14); color: var(--st-text); }
.lsa-foot { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-top: 1px solid rgba(var(--st-fg-rgb), 0.08); }
.lsa-reacts { display: inline-flex; gap: 2px; }
.lsa-react { width: 28px; height: 28px; border-radius: 8px; border: none; background: transparent; cursor: pointer; font-size: 15px; line-height: 1; }
.lsa-react:hover { background: rgba(var(--st-fg-rgb), 0.08); }
.lsa-floats { position: absolute; right: 12px; bottom: 58px; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; pointer-events: none; }
.lsa-float { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px 5px 7px; border-radius: 9px; font-size: 11.5px; font-weight: 650;
  background: var(--surface-raised, var(--surface)); border: 1px solid var(--border); box-shadow: 0 8px 20px rgba(0,0,0,0.4); animation: lsaFloat 4s ease both; }
.lsa-float b { font-size: 16px; }
@keyframes lsaFloat { 0% { opacity: 0; transform: translateY(8px); } 10% { opacity: 1; transform: none; } 80% { opacity: 1; } 100% { opacity: 0; transform: translateY(-14px); } }
@media (prefers-reduced-motion: reduce) { .lsa-float { animation: none; } }
.lsa-tabs { display: flex; gap: 2px; padding: 8px 10px 0; border-bottom: 1px solid rgba(var(--st-fg-rgb), 0.08); }
.lsa-tabs button { position: relative; display: inline-flex; align-items: center; gap: 6px; border: none; background: transparent; cursor: pointer;
  font: inherit; font-size: 12px; font-weight: 700; padding: 7px 10px 9px; color: rgba(var(--st-fg-rgb), 0.5); border-bottom: 2px solid transparent; margin-bottom: -1px; }
.lsa-tabs button:hover { color: var(--st-text); }
.lsa-tabs button.on { color: var(--st-text); border-bottom-color: rgb(var(--st-acc-rgb)); }
.lsa-tabct { font-size: 10.5px; color: rgba(var(--st-fg-rgb), 0.35); }
.lsa-badge { min-width: 15px; height: 15px; padding: 0 4px; box-sizing: border-box; border-radius: 8px; font-size: 9.5px; font-weight: 800; line-height: 15px; text-align: center;
  background: rgb(var(--st-acc-rgb)); color: var(--st-acc-ink, #0d0f1c); }
.lsa-lyrics { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.lsa-lyhead { display: flex; align-items: center; gap: 10px; padding: 10px 14px 6px; }
.lsa-lyview { position: relative; flex: 1; min-height: 0; overflow: hidden; padding: 0 18px;
  -webkit-mask-image: linear-gradient(180deg, transparent 0, #000 14%, #000 80%, transparent 100%); mask-image: linear-gradient(180deg, transparent 0, #000 14%, #000 80%, transparent 100%); }
.lsa-lyview.is-plain { overflow-y: auto; white-space: pre-wrap; font-size: 14px; line-height: 1.7; color: rgba(var(--st-fg-rgb), 0.8); padding: 14px 18px; -webkit-mask-image: none; mask-image: none; }
.lsa-lycol { transition: transform 0.45s cubic-bezier(0.22, 1, 0.36, 1); will-change: transform; }
.lsa-lyl { font-size: 18px; font-weight: 800; line-height: 1.35; padding: 7px 0; color: rgba(var(--st-fg-rgb), 0.28); transition: color 0.3s ease; letter-spacing: -0.01em; }
.lsa-lyl.is-past { color: rgba(var(--st-fg-rgb), 0.42); }
.lsa-lyl.is-cur { color: var(--st-text); }
.lsa-lyl.can-seek { cursor: pointer; }
.lsa-lyl.can-seek:hover { color: rgba(var(--st-fg-rgb), 0.7); }
.lsa-lyl.is-cur.can-seek:hover { color: var(--st-text); }
.lsa-lyempty { padding: 24px 18px; font-size: 12.5px; line-height: 1.5; color: rgba(var(--st-sub-rgb), 0.45); text-align: center; }
.lsa-chat { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.lsa-chatlist { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 12px 6px; display: flex; flex-direction: column; gap: 2px; scrollbar-width: thin; }
.lsa-note { align-self: center; margin: 6px 0; font-size: 11px; color: rgba(var(--st-sub-rgb), 0.42); text-align: center; }
.lsa-msg { max-width: 84%; align-self: flex-start; margin-top: 6px; }
.lsa-msg.is-cont { margin-top: 0; }
.lsa-msg.is-me { align-self: flex-end; text-align: right; }
.lsa-msgname { font-size: 10.5px; font-weight: 700; color: rgba(var(--st-sub-rgb), 0.5); margin: 0 4px 3px; }
.lsa-msgtext { display: inline-block; padding: 7px 11px; border-radius: 12px; font-size: 13px; line-height: 1.4; text-align: left; overflow-wrap: anywhere; user-select: text;
  background: rgba(var(--st-fg-rgb), 0.08); color: var(--st-text); }
.lsa-msg.is-me .lsa-msgtext { background: rgba(var(--st-acc-rgb), 0.22); }
.lsa-chatin { padding: 8px 12px 4px; border-top: 1px solid rgba(var(--st-fg-rgb), 0.08); display: flex; flex-direction: column; gap: 6px; }
@media (prefers-reduced-motion: reduce) { .lsa-lycol { transition: none; } }


.lsa-panel.is-wide { max-height: none; }
.lsa-bar .lsa-sync { margin-left: 4px; margin-right: 0; }
.lsa-av { border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-weight: 800; flex-shrink: 0; box-shadow: 0 0 0 2px var(--surface); }
.lsa-av.no-ring { box-shadow: none; }
.lsa-stack { display: inline-flex; }
.lsa-stack .lsa-av + .lsa-av { margin-left: -6px; }
.lsa-more { background: rgba(var(--st-fg-rgb), 0.16); color: var(--st-text); font-size: 9.5px; }
.lsa-headpeople { display: flex; align-items: center; gap: 10px; margin-top: 12px; min-width: 0; }
.lsa-headpeople .lsa-sub { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lsa-barnote { font-size: 11.5px; font-weight: 600; color: rgba(var(--st-sub-rgb), 0.6); margin-right: 4px; white-space: nowrap; }
.lsa-start { padding: 14px 16px 16px; }
.lsa-who { font-size: 12.5px; color: rgba(var(--st-sub-rgb), 0.6); margin-bottom: 12px; }
.lsa-who b { color: var(--st-text); }
.lsa-namefield { display: flex; flex-direction: column; gap: 6px; }
.lsa-namefield > span { font-size: 11px; font-weight: 700; }
.lsa-namefield .lsa-input { flex: none; width: 100%; max-width: 280px; }
.lsa-link.is-inline { margin: 0; font-size: inherit; color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.lsa-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media (max-width: 660px) { .lsa-cards { grid-template-columns: 1fr; } }
.lsa-card { display: flex; flex-direction: column; padding: 16px; border-radius: 12px; border: 1px solid rgba(var(--st-fg-rgb), 0.09); background: rgba(var(--st-fg-rgb), 0.02); }
.lsa-card.is-start { background: linear-gradient(160deg, rgba(var(--st-acc-rgb), 0.16), rgba(var(--st-acc-rgb), 0.02) 70%); border-color: rgba(var(--st-acc-rgb), 0.22); }
.lsa-cardic { width: 36px; height: 36px; border-radius: 10px; display: flex; align-items: center; justify-content: center; background: rgba(var(--st-fg-rgb), 0.07); color: var(--st-text); }
.lsa-card.is-start .lsa-cardic { background: rgba(var(--st-acc-rgb), 0.2); color: rgb(var(--st-acc-rgb)); }
.lsa-cardt { font-size: 15px; font-weight: 800; margin-top: 12px; }
.lsa-cardd { font-size: 12.5px; line-height: 1.5; color: rgba(var(--st-sub-rgb), 0.6); margin-top: 5px; flex: 1; }
.lsa-btn.is-tall { height: 38px; margin-top: 14px; font-size: 13px; }
.lsa-cardhint { font-size: 11.5px; color: rgba(var(--st-sub-rgb), 0.42); margin-top: 10px; min-height: 16px; }
.lsa-cardhint .lsa-err { margin: 0; }
.lsa-codeboxes { position: relative; display: flex; align-items: center; gap: 6px; margin-top: 14px; cursor: text; }
.lsa-codeinput { position: absolute; inset: 0; opacity: 0; width: 100%; height: 100%; border: none; padding: 0; font-size: 16px; cursor: text; }
.lsa-codebox { width: 38px; height: 48px; border-radius: 9px; display: flex; align-items: center; justify-content: center; font-size: 20px; font-weight: 800;
  border: 1px solid rgba(var(--st-fg-rgb), 0.14); background: rgba(var(--st-fg-rgb), 0.04); transition: border-color 0.12s ease, box-shadow 0.12s ease; }
.lsa-codeboxes:focus-within .lsa-codebox.is-at { border-color: rgb(var(--st-acc-rgb)); box-shadow: 0 0 0 3px rgba(var(--st-acc-rgb), 0.2); }
.lsa-codedash { color: rgba(var(--st-fg-rgb), 0.3); font-weight: 800; }
.lsa-recent { margin-top: 16px; }
.lsa-recentrow { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(var(--st-fg-rgb), 0.08); margin-bottom: 6px; }
.lsa-hang { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 330px; }
.lsa-stage { position: relative; display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
.lsa-stagebg { position: absolute; inset: -60px; background-size: cover; background-position: center; filter: blur(60px) saturate(1.4); opacity: 0.45; }
.lsa-stage::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,0,0,0.12), rgba(0,0,0,0.42)); pointer-events: none; }
.lsa-stage > *:not(.lsa-stagebg) { position: relative; z-index: 1; }
.lsa-stage > .lsa-floats { position: absolute; }
.lsa-hero { display: flex; gap: 18px; align-items: center; padding: 24px 26px 8px; }
.lsa-hero .lsa-art { box-shadow: 0 14px 34px rgba(0,0,0,0.5); }
.lsa-eyebrow { font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(255,255,255,0.65); }
.lsa-herot { font-size: 28px; font-weight: 900; letter-spacing: -0.02em; line-height: 1.12; margin-top: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lsa-heros { font-size: 14px; color: rgba(255,255,255,0.72); margin-top: 3px; }
.lsa-heroprog { display: flex; align-items: center; gap: 10px; margin-top: 12px; max-width: 360px; font-size: 11px; color: rgba(255,255,255,0.6); font-variant-numeric: tabular-nums; }
.lsa-bar2 { flex: 1; height: 4px; border-radius: 2px; background: rgba(255,255,255,0.18); overflow: hidden; }
.lsa-bar2 i { display: block; height: 100%; background: #fff; transition: width 0.5s linear; }
.lsa-warn { margin-top: 10px; font-size: 12px; color: rgba(240,190,120,0.95); }
.lsa-lyrics.is-big .lsa-lyview { padding: 0 26px; }
.lsa-lyrics.is-big .lsa-lyl { font-size: 24px; padding: 6px 0; }
.lsa-chatin { padding-bottom: 12px; }
.lsa-headbtns { margin-left: auto; display: inline-flex; gap: 6px; flex-shrink: 0; }
.lsa-barsep { width: 1px; height: 18px; background: rgba(var(--st-fg-rgb), 0.12); margin: 0 2px; flex-shrink: 0; }
.lsa-side { display: flex; flex-direction: column; min-height: 0; border-left: 1px solid rgba(var(--st-fg-rgb), 0.08); }
.lsa-floats.is-stage { left: 26px; right: auto; bottom: 24px; align-items: flex-start; }
.lsa-person-row { display: flex; align-items: center; gap: 10px; padding: 7px 6px; border-radius: 8px; }
.lsa-person-row:hover { background: rgba(var(--st-fg-rgb), 0.04); }
.lsa-qacts.is-shown { opacity: 1; }
.lsa-q.is-next { background: rgba(var(--st-acc-rgb), 0.07); }
.lsa-msg { display: flex; gap: 8px; align-items: flex-end; }
.lsa-msg.is-me { flex-direction: row-reverse; }
.lsa-msg.is-cont:not(.is-me) { padding-left: 30px; }
.lsa-msgbody { min-width: 0; }
.lsa-strip { position: fixed; z-index: 29; left: var(--np-bar-left, 238px); bottom: calc(var(--gutter, 16px) + 86px + var(--gap, 12px));
  max-width: calc(100vw - var(--np-bar-left, 238px) - 24px); display: flex; align-items: center; gap: 9px; height: 38px; padding: 0 6px 0 14px;
  border-radius: 11px; background: var(--surface, #1b1b1f); border: 1px solid var(--border, rgba(255,255,255,0.1)); box-shadow: 0 10px 30px rgba(0,0,0,0.45);
  font-size: 12px; color: var(--st-text); animation: stFadeUp 0.2s ease both; }
.lsa-strip .lsa-sync { margin: 0; white-space: nowrap; }
.lsa-strip-dim { color: rgba(var(--st-sub-rgb), 0.55); white-space: nowrap; }
.lsa-strip-msg { min-width: 0; max-width: 340px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: rgba(var(--st-sub-rgb), 0.7); }
.lsa-strip-msg b { color: var(--st-text); font-weight: 700; }
.lsa-strip > b { white-space: nowrap; font-weight: 700; }
.lsa-strip-sep { margin: 0 -2px; }
.lsa-strip-btns { display: inline-flex; gap: 6px; margin-left: 4px; flex-shrink: 0; }
.lsa-strip .lsa-badge { margin-left: 6px; }
.lsa-floats.is-strip { position: absolute; left: 10px; right: auto; bottom: calc(100% + 8px); align-items: flex-start; }
@media (max-width: 900px) { .lsa-strip-msg { display: none; } }
`;
