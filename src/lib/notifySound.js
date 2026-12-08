/* The little sound when a friend sends you something. Made with Web Audio
   rather than shipped as files, so it costs nothing to load and plays the
   same everywhere. Two to pick from in Settings: Chime (the default) and
   Sparkle, or Off. Messages, songs and friend requests each have their own
   version: a song adds a note, a request rises. */

const KEY = 'studio:notifySound';
export const NOTIFY_SOUNDS = [['chime', 'Chime'], ['sparkle', 'Sparkle'], ['off', 'Off']];

export function getNotifySound() {
  try { const v = localStorage.getItem(KEY); return NOTIFY_SOUNDS.some(([k]) => k === v) ? v : 'chime'; } catch { return 'chime'; }
}
export function setNotifySound(v) {
  try { localStorage.setItem(KEY, v); } catch { /* ignore */ }
}

let ctx = null;
let last = 0;
const VOLUME = 0.55;

function tone(ac, { f, t = 0, dur, type = 'sine', g = 0.2, soft }) {
  const now = ac.currentTime + t;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, now);
  const peak = g * VOLUME * (soft ? 0.45 : 1);
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), now + 0.006);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(amp).connect(ac.destination);
  osc.start(now);
  osc.stop(now + dur + 0.03);
}

const PLAY = {
  // Two soft bell notes; a song adds a third, a request rises instead of falling.
  chime(ac, kind, soft) {
    const n = kind === 'request' ? [987.8, 1318.5] : [1318.5, 987.8];
    tone(ac, { f: n[0], type: 'triangle', dur: 0.55, g: 0.2, soft });
    tone(ac, { f: n[1], t: 0.12, type: 'triangle', dur: 0.7, g: 0.17, soft });
    if (kind === 'song') tone(ac, { f: 1975.5, t: 0.24, type: 'triangle', dur: 0.8, g: 0.12, soft });
  },
  // A quick run of bright notes.
  sparkle(ac, kind, soft) {
    const n = kind === 'request' ? [1046.5, 1568, 2093] : kind === 'song' ? [1046.5, 1318.5, 1568, 2093] : [1318.5, 1568, 2093];
    n.forEach((f, i) => tone(ac, { f, t: i * 0.065, type: 'triangle', dur: 0.3, g: 0.11, soft }));
  },
};

/**
 * Play the chosen sound. kind: 'message' | 'song' | 'request'. soft: the
 * quieter version, for a message landing in the chat you already have open.
 * Things that arrive within a second of each other only sound once.
 */
export function playNotify(kind = 'message', { soft = false, sound = getNotifySound(), force = false } = {}) {
  if (sound === 'off' || !PLAY[sound]) return;
  const now = Date.now();
  if (!force && now - last < 1000) return;
  last = now;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    PLAY[sound](ctx, kind, soft);
  } catch { /* no audio, no sound */ }
}
