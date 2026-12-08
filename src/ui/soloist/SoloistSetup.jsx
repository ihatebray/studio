/* =========================================================================
 *  Soloist setup card
 *
 *  Only for accounts Spotify won't let the built-in player play on. It
 *  opens the first time Spotify refuses a song, walks through the key, the
 *  download and picking Studio once in a Spotify app, and comes back on its
 *  own for a Soloist problem later (a key that stopped working, Soloist
 *  closing, the music moving to a phone).
 *
 *  Everything real happens in the main process (soloist.js). This only
 *  shows where things are at.
 * ========================================================================= */

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SOLOIST_CSS } from './soloistStyles.js';

const DASH = 'https://developer.spotify.com/dashboard';
const GUIDE = 'https://developer.spotify.com/documentation/soloist';
const WEB = 'https://open.spotify.com';

const api = () => (typeof window !== 'undefined' ? window.electronAPI : null);
const openLink = (e, url) => { e.preventDefault(); api()?.openExternal?.(url); };
const A = ({ href, children }) => <a href={href} onClick={(e) => openLink(e, href)}>{children}</a>;

/** Open the card from anywhere (Settings: Change key). */
export function openSoloistSetup(step = 'key') {
  window.dispatchEvent(new CustomEvent('studio:soloist-setup', { detail: { step } }));
}

const Tick = ({ c = '#06210f', s = 12 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);
const SpotifyMark = ({ s = 32 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="#06210f" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M5.5 9.2c4.2-1.5 9-1 12.8 1.1" /><path d="M6.6 12.8c3.4-1 7-.7 10 .9" /><path d="M7.6 16.2c2.6-.7 5.1-.5 7.3.7" />
  </svg>
);
const PcIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>
);
const PhoneIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2.5" /></svg>
);

/* Studio's mark as three strokes, so on the last step it can move like a level meter. */
const BARS = [[36, 46, 36, 66], [56, 32.5, 56, 79.5], [76, 55.5, 76, 70.5]];
function Logo({ live }) {
  const ref = useRef(null);
  useEffect(() => {
    const lines = ref.current ? [...ref.current.querySelectorAll('line')] : [];
    const set = (l, [x1, y1, x2, y2]) => { l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2); };
    lines.forEach((l, i) => set(l, BARS[i]));
    if (!live || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    let raf = 0;
    const t0 = performance.now() + 700;
    const sp = [1.7, 1.3, 2.1];
    const ph = [0, 1.1, 2.3];
    const f = (now) => {
      const t = Math.max(0, now - t0) / 1000;
      if (now >= t0) {
        lines.forEach((l, i) => {
          const cx = BARS[i][0];
          const h = 10 + 19 * (0.5 + 0.5 * Math.sin(t * sp[i] * Math.PI + ph[i]));
          set(l, [cx, 56 - h, cx, 56 + h]);
        });
      }
      raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [live]);
  return (
    <svg ref={ref} className="sls-logo" width="40" height="40" viewBox="0 0 112 112" aria-hidden="true">
      {BARS.map((b, i) => <line key={i} x1={b[0]} y1={b[1]} x2={b[2]} y2={b[3]} />)}
    </svg>
  );
}

/* Studio and Spotify, joined by a line: waiting, busy, refused (!) or connected (tick). */
function Link({ state, live }) {
  return (
    <div className={`sls-link ${state}`}>
      <span className="sls-tile st"><Logo live={live} /></span>
      <span className="sls-track">
        <span className="sls-pk" /><span className="sls-pk b" /><span className="sls-fill" />
        <span className="sls-knot">{state === 'ok' ? <Tick s={13} /> : state === 'bad' || state === 'warn' ? '!' : null}</span>
      </span>
      <span className="sls-tile sp"><SpotifyMark /></span>
    </div>
  );
}

function Segs({ n, bad }) {
  return (
    <div className={`sls-segs${n < 0 ? ' hide' : ''}`}>
      {[0, 1, 2].map((i) => <i key={i} className={bad && i === n ? 'bad' : (i < n || (i === n && !bad)) ? 'on' : ''} />)}
    </div>
  );
}

const fmtMB = (b) => Math.max(0, Math.round((b || 0) / (1024 * 1024)));

const PROBLEMS = {
  key: { seg: 0, t: 'That key didn’t work', s: 'Spotify didn’t accept it. Check you copied all of it, from the same Spotify account you use in Studio.' },
  premium: { seg: 0, t: 'This needs Premium', s: 'Spotify only gives Soloist keys to Premium accounts. Everything else in Studio keeps working, and your own music plays as normal.' },
  download: { seg: 1, t: 'The download stopped', s: 'Studio couldn’t reach Spotify’s download. Check your internet, then try again.' },
  expired: { seg: -1, t: 'Soloist needs an update', s: 'This copy of Soloist has expired and Studio couldn’t get the new one from Spotify. Check your internet, then try again.' },
  start: { seg: 1, t: 'Soloist didn’t start', s: '' },
  stopped: { seg: -1, t: 'Soloist stopped', s: 'It closed unexpectedly, and Studio already tried starting it again. Your music is paused, not lost.' },
  elsewhere: { seg: -1, t: 'Playing on another device', s: 'Spotify moved your music to another device, like your phone. Bring it back here and it carries on from the same spot.' },
};

export default function SoloistSetup({ open, onOpen, onClose, onPlay }) {
  const [st, setSt] = useState(null);
  const [screen, setScreen] = useState('refused');
  const [back, setBack] = useState(false);
  const [problem, setProblem] = useState(null);
  const [problemText, setProblemText] = useState('');
  const [view, setView] = useState(0); // bumps on every screen change, for the slide in
  // Opened from Settings (switching to Soloist), not by Spotify refusing a song.
  const [fromSettings, setFromSettings] = useState(false);

  const openRef = useRef(open);
  openRef.current = open;

  /* Soloist's state from the main process, and the problems that bring
     this card back once it's in use. */
  const prevRef = useRef({ failure: null, elsewhere: false });
  useEffect(() => {
    const a = api();
    if (!a?.soloistState) return undefined;
    let alive = true;
    const take = (s) => {
      if (!alive || !s) return;
      setSt(s);
      const prev = prevRef.current;
      prevRef.current = { failure: s.failure?.code || null, elsewhere: !!s.elsewhere };
      if (!s.active) return;
      const code = s.failure?.code || null;
      if (code && code !== prev.failure) {
        const p = code === 'key' ? 'key' : code === 'expired' ? 'expired' : code === 'download' ? 'download' : 'stopped';
        setProblem(p);
        setProblemText(s.failure?.message || '');
        setView((v) => v + 1);
        onOpen?.();
      } else if (s.elsewhere && !prev.elsewhere) {
        setProblem('elsewhere');
        setView((v) => v + 1);
        onOpen?.();
      }
    };
    a.soloistState().then(take).catch(() => {});
    const off = a.onSoloistState?.(take);
    return () => { alive = false; off?.(); };
  }, [onOpen]);

  /* Settings asks for a step (Change key). */
  useEffect(() => {
    const on = (e) => {
      setProblem(null);
      setBack(false);
      setFromSettings(true);
      setScreen(e?.detail?.step || 'key');
      setView((v) => v + 1);
      onOpen?.();
    };
    window.addEventListener('studio:soloist-setup', on);
    return () => window.removeEventListener('studio:soloist-setup', on);
  }, [onOpen]);

  /* Closed: a problem it showed is over, and a finished setup starts from
     the top if it's ever opened again. */
  useEffect(() => {
    if (open) return undefined;
    const t = setTimeout(() => {
      if (openRef.current) return;
      setProblem(null);
      setFromSettings(false);
      setScreen((s) => (s === 'done' ? 'refused' : s));
    }, 400);
    return () => clearTimeout(t);
  }, [open]);

  const go = useCallback((s, isBack = false) => {
    setProblem(null);
    setBack(isBack);
    setScreen(s);
    setView((v) => v + 1);
  }, []);
  const fail = useCallback((p, text = '') => {
    setProblem(p);
    setProblemText(text);
    setBack(false);
    setView((v) => v + 1);
  }, []);
  const close = useCallback(() => onClose?.(), [onClose]);

  useEffect(() => {
    if (!open) return undefined;
    const k = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, close]);

  /* The card glides from the old content's height to the new one's. */
  const innerRef = useRef(null);
  const lastH = useRef(0);
  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return undefined;
    const from = lastH.current;
    el.style.height = 'auto';
    const to = el.offsetHeight;
    lastH.current = to;
    if (!open || !from || from === to) return undefined;
    el.style.height = `${from}px`;
    void el.offsetHeight;
    el.style.height = `${to}px`;
    const t = setTimeout(() => { el.style.height = 'auto'; }, 480);
    return () => clearTimeout(t);
  }, [view, open]);
  // Content that grows within a step (a message under the key) is followed too.
  useEffect(() => {
    const el = innerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => { if (el.style.height === 'auto' || !el.style.height) lastH.current = el.offsetHeight; });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  let body;
  if (problem) {
    body = <ProblemView key={`p${view}`} problem={problem} text={problemText} go={go} close={close} onPlay={onPlay} />;
  } else if (screen === 'key') {
    body = <KeyStep key={`k${view}`} back={back} go={go} fail={fail} onBack={st?.active || fromSettings ? close : () => go('refused', true)} />;
  } else if (screen === 'dl') {
    body = <DownloadStep key={`d${view}`} back={back} st={st} go={go} fail={fail} />;
  } else if (screen === 'allow') {
    body = <AllowStep key={`a${view}`} back={back} go={go} />;
  } else if (screen === 'pick') {
    body = <PickStep key={`c${view}`} back={back} st={st} go={go} />;
  } else if (screen === 'done') {
    body = <DoneStep key={`o${view}`} close={close} onPlay={onPlay} />;
  } else {
    body = <RefusedStep key={`r${view}`} back={back} go={go} close={close} />;
  }

  return (
    <div className={`sls${open ? ' on' : ''}`} aria-hidden={!open}>
      <style>{SOLOIST_CSS}</style>
      <div className="sls-dim" onClick={close} />
      <div className={`sls-card${screen === 'done' && !problem ? ' done' : ''}`} role="dialog" aria-modal="true" aria-label="Set Up Soloist">
        <button className="sls-x" type="button" aria-label="Close" onClick={close}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
        <div className="sls-inner" ref={innerRef}>{open ? body : null}</div>
      </div>
    </div>
  );
}

function Swap({ back, children }) {
  return <div className={`sls-swap${back ? ' back' : ''}`}>{children}</div>;
}

function RefusedStep({ back, go, close }) {
  return (
    <Swap back={back}>
      <Segs n={-1} />
      <Link state="warn" />
      <h4>Spotify won’t play here yet</h4>
      <p className="sls-sub">Spotify isn’t letting Studio’s built-in player play songs on this account. Soloist, Spotify’s own player, fixes it in about 3 minutes. It needs Premium.</p>
      <div className="sls-ctas">
        <button className="sls-btn lg" type="button" onClick={() => go('key')}>Set Up Soloist</button>
        <button className="sls-ghost" type="button" onClick={close}>Not Now</button>
      </div>
    </Swap>
  );
}

function KeyStep({ back, go, fail, onBack }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { ok, text }
  const [link, setLink] = useState('');
  const [shake, setShake] = useState(0);
  const inputRef = useRef(null);
  const timer = useRef(null);
  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 500);
    return () => { clearTimeout(t); clearTimeout(timer.current); };
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const v = value.trim();
    setMsg(null);
    if (!v) { setShake((n) => n + 1); setMsg({ ok: false, text: 'Paste your key first.' }); return; }
    setBusy(true);
    setLink('busy');
    const a = api();
    try {
      const ps = await a?.spotifyPartnerState?.().catch?.(() => null);
      const product = String(ps?.product || '').toLowerCase();
      if (product && product !== 'premium') { fail('premium'); return; }
      const r = await a?.soloistSetKey?.(v);
      if (!r?.ok) {
        setBusy(false);
        setLink('bad');
        setShake((n) => n + 1);
        setMsg({ ok: false, text: r?.error || 'That key couldn’t be saved.' });
        return;
      }
      setLink('ok');
      setMsg({ ok: true, text: 'Saved. Spotify checks it in the next step.' });
      timer.current = setTimeout(() => go('dl'), 1100);
    } catch (err) {
      setBusy(false);
      setLink('bad');
      setMsg({ ok: false, text: String(err?.message || err) });
    }
  };

  const saved = msg?.ok;
  return (
    <Swap back={back}>
      <Segs n={0} />
      <Link state={link} />
      <h4>Make your Soloist key</h4>
      <p className="sls-sub">The key tells Spotify this Soloist is yours. It takes a minute on Spotify’s site.</p>
      <div className="sls-area">
        <ol>
          <li>Open the <A href={DASH}>Spotify for Developers dashboard</A> and log in with the same Spotify account you use in Studio.</li>
          <li>Accept the terms if it asks, then find <span className="sls-k">Soloist API Key</span> and create a key. <A href={GUIDE}>Spotify’s Soloist Guide</A></li>
          <li>Copy the key and paste it here. Keep it private, like a password.</li>
        </ol>
        <form className="sls-inp" onSubmit={submit}>
          <input
            ref={inputRef}
            key={`i${shake}`}
            className={msg ? (msg.ok ? 'ok' : 'bad') : ''}
            value={value}
            onChange={(e) => { setValue(e.target.value); if (msg && !msg.ok) { setMsg(null); setLink(''); } }}
            placeholder="Paste your key"
            spellCheck={false}
            autoComplete="off"
            aria-label="Soloist key"
            disabled={saved}
          />
          <button className="sls-btn" type="submit" disabled={busy && !saved} style={saved ? { pointerEvents: 'none' } : undefined}>
            {saved ? <><Tick c="#111" s={14} />Saved</> : busy ? <><span className="sls-spin" />Checking</> : 'Save'}
          </button>
        </form>
        <div className={`sls-msg${msg ? (msg.ok ? ' ok' : ' bad') : ''}`}>{msg?.text || ''}</div>
      </div>
      <div className="sls-ctas tight">
        <button className="sls-ghost" type="button" onClick={onBack}>Back</button>
      </div>
    </Swap>
  );
}

function DownloadStep({ back, st, go, fail }) {
  const [stage, setStage] = useState(0); // 0 download, 1 start, 2 check, 3 done
  const [prog, setProg] = useState({ received: 0, total: 0 });
  const [link, setLink] = useState('busy');
  const alive = useRef(true);
  const stRef = useRef(st);
  stRef.current = st;

  useEffect(() => {
    alive.current = true;
    const a = api();
    const off = a?.onSoloistProgress?.((p) => { if (alive.current && p) setProg({ received: p.received || 0, total: p.total || 0 }); });
    const timers = [];
    const wait = (ms) => new Promise((r) => { timers.push(setTimeout(r, ms)); });
    (async () => {
      const s0 = (await a?.soloistState?.().catch?.(() => null)) || stRef.current;
      if (!alive.current) return;
      if (!s0?.supported) { fail('start', 'Spotify doesn’t make Soloist for this computer.'); return; }
      if (!s0.installed) {
        const r = await a?.soloistInstall?.();
        if (!alive.current) return;
        if (!r?.ok) { fail('download'); return; }
      } else {
        setProg({ received: 1, total: 1 });
        await wait(500);
        if (!alive.current) return;
      }
      setStage(1);
      await wait(350);
      const started = a?.soloistStart?.();
      await wait(600);
      if (!alive.current) return;
      setStage(2);
      const r = await started;
      if (!alive.current) return;
      if (!r?.ok) {
        if (r?.code === 'key') fail('key');
        else if (r?.code === 'expired' || r?.code === 'download') fail('download');
        else fail('start', r?.error || 'Soloist closed as it started. Try again.');
        return;
      }
      setStage(3);
      setLink('ok');
      await wait(1000);
      if (!alive.current) return;
      const s1 = await a?.soloistState?.().catch?.(() => null);
      if (!alive.current) return;
      go(s1?.canControl ? 'pick' : 'allow');
    })();
    return () => { alive.current = false; off?.(); timers.forEach(clearTimeout); };
  }, [go, fail]);

  const pct = prog.total > 0 ? Math.min(100, (prog.received / prog.total) * 100) : stage > 0 ? 100 : 0;
  const items = ['Download from Spotify', 'Start Soloist with your key', 'Spotify checks your key'];
  const total = prog.total > 1 ? `${fmtMB(Math.min(prog.received, prog.total))} of ${fmtMB(prog.total)} MB` : stage > 0 ? 'Downloaded' : prog.received > 1 ? `${fmtMB(prog.received)} MB` : 'Starting…';
  return (
    <Swap back={back}>
      <Segs n={1} />
      <Link state={link} />
      <h4>Getting Soloist</h4>
      <p className="sls-sub">Studio downloads it straight from Spotify and keeps it up to date, so you never have to.</p>
      <div className="sls-area">
        <div className="sls-prog"><i style={{ width: `${pct}%` }} /></div>
        <div className="sls-mb"><span>Soloist from Spotify</span><span>{total}</span></div>
        <ul className="sls-chk">
          {items.map((t, j) => (
            <li key={t} className={j < stage ? 'ok' : j === stage ? 'go' : ''}><i>{j < stage ? <Tick s={11} /> : null}</i>{t}</li>
          ))}
        </ul>
      </div>
      <div className="sls-ctas tight">
        <button className="sls-ghost" type="button" onClick={() => go('key', true)}>Back</button>
      </div>
    </Swap>
  );
}

/* The Spotify sign-in from before Soloist doesn't allow lining up the next
   song on it. One more OK fixes that (songs then follow on without a gap). */
function AllowStep({ back, go }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const allow = async () => {
    const a = api();
    setBusy(true);
    setMsg('');
    try {
      await a?.spotifyPartnerSignIn?.();
      const s = await a?.soloistState?.();
      if (s?.canControl) { go('pick'); return; }
      setMsg('Spotify didn’t give the OK. Try again, or skip it for now.');
    } catch (e) {
      setMsg(String(e?.message || e));
    }
    setBusy(false);
  };
  return (
    <Swap back={back}>
      <Segs n={1} />
      <Link state="ok" />
      <h4>One more OK from Spotify</h4>
      <p className="sls-sub">Sign in to Spotify once more and allow playback control, so Studio can line up your next song on Soloist and songs follow on without a gap.</p>
      <div className="sls-msg bad center">{msg}</div>
      <div className="sls-ctas">
        <button className="sls-btn lg" type="button" disabled={busy} onClick={allow}>
          {busy ? <><span className="sls-spin" />Waiting for Spotify</> : 'Allow in Spotify'}
        </button>
        <button className="sls-ghost" type="button" onClick={() => go('pick')}>Skip</button>
      </div>
    </Swap>
  );
}

function PickStep({ back, st, go }) {
  const [picked, setPicked] = useState(false);
  const ready = st?.status === 'ready';
  useEffect(() => {
    if (!ready || picked) return undefined;
    const t = setTimeout(async () => {
      setPicked(true);
      try { await api()?.soloistActivate?.(); } catch { /* shown by state */ }
    }, st?.paired ? 900 : 300);
    return () => clearTimeout(t);
  }, [ready, picked, st?.paired]);
  useEffect(() => {
    if (!picked) return undefined;
    const t = setTimeout(() => go('done'), 1400);
    return () => clearTimeout(t);
  }, [picked, go]);
  const name = st?.deviceName || 'Studio';
  return (
    <Swap back={back}>
      <Segs n={2} />
      <Link state={picked ? 'ok' : 'busy'} />
      <h4>Pick Studio once in Spotify</h4>
      <p className="sls-sub">Spotify wants you to choose Studio the first time, like picking a speaker. After that, Studio does it for you.</p>
      <div className="sls-area">
        <p>Open Spotify on your phone, computer or the <A href={WEB}>web player</A>. Tap the devices button beside the volume and pick this one:</p>
        <div className="sls-devs">
          <div className="sls-dv"><PhoneIcon />Your phone<small>Listening on</small></div>
          <div className={`sls-dv${picked ? ' picked' : ' hl'}`}><PcIcon />{name}<small>{picked ? 'Connected' : 'Pick this'}</small></div>
        </div>
        <div className={`sls-wait${picked ? ' ok' : ''}`}>
          {picked ? <><Tick c="#7be0a8" s={15} />Found it. {name} is connected.</> : <><span className="sls-spin" />Waiting for you to pick it…</>}
        </div>
        {!picked ? <p className="sls-fine">Use a Spotify app on the same Wi-Fi as this computer. If Windows asks whether Soloist can use networks, choose Allow so Spotify can find it.</p> : null}
      </div>
      <div className="sls-ctas tight">
        <button className="sls-ghost" type="button" onClick={() => go('dl', true)}>Back</button>
      </div>
    </Swap>
  );
}

function DoneStep({ close, onPlay }) {
  const toSettings = () => {
    close();
    window.dispatchEvent(new CustomEvent('studio:open-settings', { detail: { cat: 'audio' } }));
  };
  return (
    <Swap>
      <Segs n={3} />
      <Link state="ok" live />
      <h4>You’re all set</h4>
      <p className="sls-sub">Spotify songs play through Soloist now. Use Studio exactly like before.</p>
      <div className="sls-area">
        <div className="sls-tips">
          <div className="sls-tip"><b>Just Press Play</b>Studio starts Soloist when it opens and closes it when you quit.</div>
          <div className="sls-tip"><b>Your Phone Sees It</b>It shows up as Studio in Spotify’s devices, so you can skip from there too.</div>
          <div className="sls-tip"><b>Lossless</b>On from the start. Change the quality in Settings under Audio.</div>
          <div className="sls-tip"><b>Autoplay</b>Off in Studio, so music stops when your queue ends. Turn it on in Settings under Audio.</div>
        </div>
      </div>
      <div className="sls-ctas">
        <button className="sls-btn lg" type="button" onClick={() => { close(); onPlay?.(); }}>Start Listening</button>
        <button className="sls-ghost" type="button" onClick={toSettings}>Change in Settings</button>
      </div>
    </Swap>
  );
}

function ProblemView({ problem, text, go, close, onPlay }) {
  const p = PROBLEMS[problem] || PROBLEMS.stopped;
  const [busy, setBusy] = useState(false);
  const restart = async () => {
    setBusy(true);
    try { await api()?.soloistRestart?.(); } catch { /* shown by state */ }
    close();
  };
  let actions;
  if (problem === 'key') {
    actions = <>
      <button className="sls-btn lg" type="button" onClick={() => go('key')}>Paste It Again</button>
      <button className="sls-ghost" type="button" onClick={(e) => openLink(e, DASH)}>Open the Dashboard</button>
    </>;
  } else if (problem === 'premium') {
    actions = <button className="sls-btn lg" type="button" onClick={close}>OK</button>;
  } else if (problem === 'download' || problem === 'expired' || problem === 'start') {
    actions = <>
      <button className="sls-btn lg" type="button" onClick={() => go('dl')}>Try Again</button>
      <button className="sls-ghost" type="button" onClick={close}>Later</button>
    </>;
  } else if (problem === 'elsewhere') {
    actions = <>
      <button className="sls-btn lg" type="button" onClick={() => { close(); onPlay?.(); }}>Play Here</button>
      <button className="sls-ghost" type="button" onClick={close}>Leave It There</button>
    </>;
  } else {
    actions = <>
      <button className="sls-btn lg" type="button" disabled={busy} onClick={restart}>{busy ? <><span className="sls-spin" />Restarting</> : 'Restart Soloist'}</button>
      <button className="sls-ghost" type="button" onClick={close}>Not Now</button>
    </>;
  }
  return (
    <Swap>
      <Segs n={p.seg} bad />
      <Link state="bad" />
      <h4 className="bad">{p.t}</h4>
      <p className="sls-sub">{problem === 'start' ? (text || 'Soloist closed as it started. Try again.') : p.s}</p>
      <div className="sls-ctas">{actions}</div>
    </Swap>
  );
}
