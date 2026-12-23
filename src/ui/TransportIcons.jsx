import React, { useLayoutEffect, useRef } from 'react';

/* Shuffle, Repeat and Play / Pause, with their animations. One set for every
   player in the app: the Now Playing bar, a playlist's page and popped-out
   playlist windows.

   Shuffle's two arrows trade lanes. Repeat's arrow runs a lap around its
   loop, and Repeat One opens a break in the top line for the 1. Play splits
   into the two bars of Pause. Each frame is written straight to the SVG, so
   React draws them once and stays out of the way. With reduced motion they
   just switch. */

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const r3 = (n) => +n.toFixed(3);

/** A spring from 0 to 1. t in ms, w its speed, z how quickly it settles. */
const spring = (t, w, z) => {
  if (t <= 0) return 0;
  const s = t / 1000;
  const d = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * s) * (Math.cos(d * s) + ((z * w) / d) * Math.sin(d * s));
};

/** Calls frame(ms) until ms is up, then end(). A new run replaces the last. */
function run(ref, ms, frame, end) {
  cancelAnimationFrame(ref.current);
  if (calm()) { end(); return; }
  const from = performance.now();
  const step = () => {
    const t = performance.now() - from;
    if (t >= ms) { end(); return; }
    frame(t);
    ref.current = requestAnimationFrame(step);
  };
  frame(0);
  ref.current = requestAnimationFrame(step);
}

/** True from the second render on, when value differs from the last one. */
function useChange(value, fn) {
  const last = useRef(value);
  useLayoutEffect(() => {
    if (last.current === value) return;
    const before = last.current;
    last.current = value;
    fn(before);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
}

/* ------------------------------------------------------------- Shuffle */

const SHUFFLE_LINES = 'M1.7 18.24H3.11C4.36 18.24 5.89 17.4 6.94 16.14L12.97 8.95C14.13 7.55 15.8 6.62 17.13 6.62H21.01M1.7 5.76H3.11C4.36 5.76 5.89 6.6 6.94 7.86L8.66 9.91M12.18 14.11L12.97 15.05C14.13 16.45 15.8 17.38 17.13 17.38H21.01';
const SHUFFLE_HEADS = 'M18.32 3.93L21.01 6.62L18.32 9.31M18.32 14.69L21.01 17.38L18.32 20.07';

/** The still icon, for menus and buttons that draw a 24-grid path. */
export const ShufflePath = () => (
  <>
    <path strokeLinecap="butt" d={SHUFFLE_LINES} />
    <path strokeLinejoin="miter" d={SHUFFLE_HEADS} />
  </>
);

const REST = {
  // Drawn for the size: lighter lines on the bar's small one.
  small: { box: 18, k: 16 / 68.747, w: 1.42, lines: 'M1 13.84H2.09C3.06 13.84 4.26 13.19 5.07 12.22L9.75 6.63C10.66 5.55 11.95 4.82 12.99 4.82H16M1 4.16H2.09C3.06 4.16 4.26 4.81 5.07 5.78L6.41 7.37M9.14 10.64L9.75 11.37C10.66 12.46 11.95 13.18 12.99 13.18H16', heads: 'M13.91 2.74L16 4.82L13.91 6.91M13.91 11.09L16 13.18L13.91 15.26' },
  large: { box: 24, k: 20.6 / 68.747, w: 1.81, lines: SHUFFLE_LINES, heads: SHUFFLE_HEADS },
};
const still = (a) => `<g fill="none" stroke="currentColor" stroke-width="${a.w}"><path d="${a.lines}"/><path d="${a.heads}" stroke-linecap="round" stroke-miterlimit="8"/></g>`;
const REST_HTML = { small: { __html: still(REST.small) }, large: { __html: still(REST.large) } };

/* One line's shape: x, and how far it is from its right end's height (0) to
   its left end's (1). */
const LINE = [[50.075, 1], [54.767, 1], [58.945, 1], [64.069, 0.928], [67.577, 0.82], [87.675, 0.2], [91.573, 0.08], [97.136, 0], [101.583, 0]];
const TIP = 114.508;
const HEAD = 8.967;
const L_TOP = 63.225; const L_LOW = 104.858; const R_TOP = 66.092; const R_LOW = 101.992;
const linePath = (l, r, tip) => {
  const p = LINE.map(([x, u]) => `${r3(x)} ${r3(r + u * (l - r))}`);
  return `M${p[0]}L${p[1]}C${p[2]} ${p[3]} ${p[4]}L${p[5]}C${p[6]} ${p[7]} ${p[8]}L${r3(tip)} ${r3(r)}`;
};
const headPath = (r, tip) => `M${r3(tip - HEAD)} ${r3(r - HEAD)}L${r3(tip)} ${r3(r)}L${r3(tip - HEAD)} ${r3(r + HEAD)}`;
let maskN = 0;

export function ShuffleIcon({ on = false, size = 18 }) {
  const kind = size > 18 ? 'large' : 'small';
  const art = REST[kind];
  const host = useRef(null);
  const raf = useRef(0);
  useLayoutEffect(() => () => cancelAnimationFrame(raf.current), []);
  useChange(on, () => {
    const el = host.current;
    if (!el) return;
    maskN += 1;
    const id = `st-shuf-${maskN}`;
    const w = r3(art.w / art.k);
    const rest = () => { el.innerHTML = still(art); };
    if (calm()) return;
    el.innerHTML = `<g transform="translate(${art.box / 2} ${art.box / 2}) scale(${art.k}) translate(-84.449 -84.042)" fill="none" stroke="currentColor" stroke-width="${w}" stroke-miterlimit="8"><mask id="${id}" maskUnits="userSpaceOnUse" x="30" y="30" width="110" height="110"><path d="M30 30h110v110H30z" fill="#fff" stroke="none"/><path stroke="#000"/></mask><path mask="url(#${id})"/><path stroke-linecap="round"/><path/><path stroke-linecap="round"/></g>`;
    const [, cut, underLine, underHead, overLine, overHead] = el.querySelectorAll('path');
    run(raf, 860, (t) => {
      const first = spring(t, 11.5, 0.6);
      const second = spring(t - 95, 11.5, 0.6);
      // On: the arrow ends go first and the left ends follow. Off: the other way.
      const pr = on ? first : second;
      const pl = on ? second : first;
      const tip = TIP - 5 * Math.sin(Math.PI * Math.min(1, Math.max(0, pr)));
      const a = { l: L_LOW + (L_TOP - L_LOW) * pl, r: R_TOP + (R_LOW - R_TOP) * pr };
      const b = { l: L_TOP + (L_LOW - L_TOP) * pl, r: R_LOW + (R_TOP - R_LOW) * pr };
      const over = a.l > b.l ? a : b;
      const under = over === a ? b : a;
      const d = linePath(over.l, over.r, tip);
      overLine.setAttribute('d', d);
      overHead.setAttribute('d', headPath(over.r, tip));
      underLine.setAttribute('d', linePath(under.l, under.r, tip));
      underHead.setAttribute('d', headPath(under.r, tip));
      // The gap where they cross closes as the crossing slides off an end.
      const crossing = (a.l - b.l) * (a.r - b.r) < 0;
      const near = Math.min(Math.abs(a.l - b.l) / 41.6, Math.abs(a.r - b.r) / 35.9);
      cut.setAttribute('d', d);
      cut.setAttribute('stroke-width', crossing ? r3(17.6 * Math.min(1, near * 1.6)) : 0);
    }, rest);
  });
  return (
    <svg width={size} height={size} viewBox={`0 0 ${art.box} ${art.box}`} aria-hidden style={{ overflow: 'visible' }}>
      <g ref={host} dangerouslySetInnerHTML={REST_HTML[kind]} />
    </svg>
  );
}

/* -------------------------------------------------------------- Repeat */

const LOOP_FROM = 'M43.977 84.023';
const LOOP = 'H41.164A12.164 12.164 0 0 1 29 71.859V48.234A12.164 12.164 0 0 1 41.164 36.07H76.836A12.164 12.164 0 0 1 89 48.234V71.859A12.164 12.164 0 0 1 76.836 84.023H43.977';
const GAP = 11.39;       // between the line's end and the arrow's tip
const BREAK = 25;        // in the top line, for the 1
const ONE_Y = 38.6;

/** The arrow and the line it pulls, q laps from where they rest. */
function drawLap(svg, q) {
  const p = svg.querySelector('[data-line]');
  if (!svg.lapLen) svg.lapLen = p.getTotalLength() / 3;
  const L = svg.lapLen;
  const s = L + q * L;
  p.setAttribute('stroke-dasharray', `${r3(L - GAP)} 9999`);
  p.setAttribute('stroke-dashoffset', r3(-s));
  const e = s + L - GAP;
  const c = p.getPointAtLength(e);
  const a = p.getPointAtLength(e - 1.6);
  const b = p.getPointAtLength(e + 1.6);
  svg.querySelector('[data-arrow]').setAttribute('transform', `translate(${r3(c.x)} ${r3(c.y)}) rotate(${r3((Math.atan2(a.y - b.y, a.x - b.x) * 180) / Math.PI)})`);
}
/** The 1 and the break it sits in, from nothing (0) to in place (1). */
function drawOne(svg, v) {
  const w = BREAK * Math.max(0, Math.min(1.12, v));
  const gap = svg.querySelector('[data-break]');
  gap.setAttribute('x', r3(59 - w / 2));
  gap.setAttribute('width', r3(w));
  svg.querySelector('[data-one]').setAttribute('transform', v < 0.3 ? 'scale(0)' : `translate(59 ${r3(ONE_Y - (1 - v) * 9)}) scale(${r3(v)})`);
}
let repN = 0;

/** mode: 'off' | 'all' | 'one' */
export function RepeatIcon({ mode = 'off', size = 18 }) {
  const ref = useRef(null);
  const raf = useRef(0);
  const id = useRef('');
  if (!id.current) { repN += 1; id.current = `st-rep-${repN}`; }
  const settle = () => { if (ref.current) { drawLap(ref.current, 0); drawOne(ref.current, mode === 'one' ? 1 : 0); } };
  useLayoutEffect(() => { settle(); return () => cancelAnimationFrame(raf.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useChange(mode, (before) => {
    const svg = ref.current;
    if (!svg) return;
    run(raf, mode === 'off' ? 640 : 1050, (t) => {
      if (mode === 'all') { drawLap(svg, spring(t, 7.6, 0.8)); drawOne(svg, 0); }
      else if (mode === 'one') { drawLap(svg, spring(t, 8.8, 0.8)); drawOne(svg, spring(t - 250, 15, 0.55)); }
      else { drawLap(svg, -spring(t, 9.5, 0.95)); drawOne(svg, before === 'one' ? Math.max(0, 1 - t / 110) : 0); }
    }, settle);
  });
  return (
    <svg ref={ref} width={size} height={size} viewBox="0 0 18 18" fill="none" aria-hidden style={{ overflow: 'visible' }}>
      <g transform="translate(9 9) scale(.24242) translate(-59 -64.4)" stroke="currentColor" strokeWidth="5.86" strokeMiterlimit="8">
        <mask id={id.current} maskUnits="userSpaceOnUse" x="0" y="0" width="120" height="120">
          <path d="M0 0h120v120H0z" fill="#fff" stroke="none" />
          <rect data-break="" y="26" height="20" fill="#000" stroke="none" />
        </mask>
        {/* Three laps of the loop, so a dash can start and end anywhere on it. */}
        <path data-line="" mask={`url(#${id.current})`} d={LOOP_FROM + LOOP + LOOP + LOOP} />
        <path data-arrow="" strokeLinecap="round" d="M8.969 -8.969L0 0L8.969 8.969" />
        <g data-one=""><path strokeLinecap="round" strokeLinejoin="round" d="M-3.6 -6.2L2.2 -10V10" /></g>
      </g>
    </svg>
  );
}

/* -------------------------------------------------------- Play / Pause */

/* PlayIcon's triangle and PauseIcon's bars (sharedUI.jsx) as the same two
   halves: m is 0 for play, 1 for pause. */
const between = (a, b, m) => a + (b - a) * m;
const glyphWidth = (m) => r3(between(4, 2.8, Math.max(0, Math.min(1, m))));
function glyphPath(m) {
  const x0 = between(8, 7.4, m); const x1 = between(12.75, 8.6, m);
  const x2 = between(12.75, 15.4, m); const x3 = between(17.5, 16.6, m);
  const y0 = between(6.5, 5.4, m); const y3 = between(12, 5.4, m);
  const y = (x) => y0 + ((y3 - y0) * (x - x0)) / (x3 - x0);
  const part = (a, b) => `M${r3(a)} ${r3(y(a))}L${r3(b)} ${r3(y(b))}L${r3(b)} ${r3(24 - y(b))}L${r3(a)} ${r3(24 - y(a))}Z`;
  // One solid shape, until the gap down the middle is open.
  return x2 - x1 < glyphWidth(m) ? part(x0, x3) : part(x0, x1) + part(x2, x3);
}

export function PlayPauseIcon({ playing = false, size = 21 }) {
  const ref = useRef(null);
  const raf = useRef(0);
  const at = useRef(playing ? 1 : 0);
  const first = useRef(at.current);
  const draw = (m, scale) => {
    const svg = ref.current;
    if (!svg) return;
    at.current = m;
    svg.firstElementChild.setAttribute('d', glyphPath(m));
    svg.setAttribute('stroke-width', glyphWidth(m));
    svg.style.transform = scale === 1 ? '' : `scale(${r3(scale)})`;
  };
  useLayoutEffect(() => () => cancelAnimationFrame(raf.current), []);
  useChange(playing, () => {
    // From wherever it is, so a quick second press turns it around.
    const from = at.current;
    const to = playing ? 1 : 0;
    run(raf, 560,
      (t) => draw(from + (to - from) * (1 - Math.exp(-0.025 * t) * (1 + 0.025 * t)), 1 - 0.34 * Math.exp(-t / 110) * Math.sin(t / 62)),
      () => draw(to, 1));
  });
  return (
    <svg ref={ref} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" stroke="currentColor"
      strokeWidth={glyphWidth(first.current)} strokeLinejoin="round" aria-hidden>
      <path d={glyphPath(first.current)} />
    </svg>
  );
}
