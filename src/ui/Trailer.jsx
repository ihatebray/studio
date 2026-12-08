import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import trailerSrc from '../assets/trailer-0.1.4.mp4';

/* =========================================================================
 *  studio — the 0.1.4 trailer
 *
 *  Plays once, on the first launch after updating to 0.1.4, before What's
 *  New. The whole window, the video letterboxed on black, with Skip (or Esc)
 *  to leave early. It fades into What's New when it ends. If the video
 *  can't play for any reason, it steps straight aside.
 * ========================================================================= */

export const TRAILER_VERSION = '0.1.4';

const CSS = `
.sttr { position: fixed; inset: 0; z-index: 330; background: #000; display: flex; align-items: center; justify-content: center;
  animation: sttrIn .5s ease both; transition: opacity .45s ease; }
.sttr.is-out { opacity: 0; pointer-events: none; }
@keyframes sttrIn { from { opacity: 0; } }
@keyframes sttrShow { to { opacity: 1; } }
.sttr video { width: 100%; height: 100%; object-fit: contain; display: block; background: #000; }
.sttr-drag { position: absolute; top: 0; left: 0; right: 0; height: 52px; -webkit-app-region: drag; }
.sttr-skip { position: absolute; top: 14px; right: 16px; -webkit-app-region: no-drag; height: 34px; padding: 0 16px; border-radius: 10px;
  border: 1px solid rgba(255,255,255,.16); background: rgba(20,20,22,.6); color: rgba(255,255,255,.88); font: inherit; font-size: 13.5px; font-weight: 700;
  cursor: pointer; -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); opacity: 0; animation: sttrShow .4s ease 1.2s forwards;
  transition: background .15s ease, color .15s ease; }
.sttr-skip:hover { background: rgba(255,255,255,.14); color: #fff; }
.sttr-bar { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: rgba(255,255,255,.08); }
.sttr-bar i { display: block; height: 100%; background: rgba(255,255,255,.55); transform-origin: 0 50%; transform: scaleX(0); }
`;

export default function Trailer({ onDone }) {
  const [out, setOut] = useState(false);
  const videoRef = useRef(null);
  const barRef = useRef(null);
  const doneRef = useRef(false);

  const finish = useCallback((fade = true) => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (!fade) { onDone?.(); return; }
    setOut(true);
    setTimeout(() => onDone?.(), 450);
  }, [onDone]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); finish(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [finish]);

  /* The progress line, drawn from the video's own clock. */
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = videoRef.current; const bar = barRef.current;
      if (v && bar && v.duration > 0) bar.style.transform = `scaleX(${Math.min(1, v.currentTime / v.duration)})`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  /* Autoplay is allowed here (the video has no sound), but if the play
     request is refused all the same, skip ahead rather than sit on black. */
  useEffect(() => {
    const v = videoRef.current;
    v?.play?.().catch(() => finish(false));
  }, [finish]);

  return createPortal(
    <div className={`sttr${out ? ' is-out' : ''}`} role="dialog" aria-label="Studio 0.1.4 trailer">
      <style>{CSS}</style>
      <video ref={videoRef} src={trailerSrc} muted playsInline preload="auto"
        onEnded={() => finish()} onError={() => finish(false)} />
      <div className="sttr-drag" aria-hidden />
      <button type="button" className="sttr-skip" onClick={() => finish()}>Skip</button>
      <div className="sttr-bar" aria-hidden><i ref={barRef} /></div>
    </div>,
    document.body,
  );
}
