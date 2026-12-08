/* Settings for accounts whose Spotify songs play through Soloist: Spotify
   Quality and Autoplay under Playback, the key and Soloist itself under
   Accounts. Everyone else never sees these. */

import React, { useEffect, useRef, useState } from 'react';
import { SetToggle } from '../home/Settings.jsx';
import { Group, Menu, Row } from '../home/SettingsKit.jsx';
import { openSoloistSetup } from './SoloistSetup.jsx';

const api = () => (typeof window !== 'undefined' ? window.electronAPI : null);

/** Soloist's state, kept current. null until it answers. */
export function useSoloistState() {
  const [st, setSt] = useState(null);
  useEffect(() => {
    const a = api();
    if (!a?.soloistState) return undefined;
    let alive = true;
    a.soloistState().then((s) => { if (alive) setSt(s); }).catch(() => {});
    const off = a.onSoloistState?.((s) => { if (alive) setSt(s); });
    return () => { alive = false; off?.(); };
  }, []);
  return st;
}

const CSS = `
.sls-key{font:600 12.5px ui-monospace,Menlo,monospace;color:rgba(var(--st-fg-rgb),.55)}
.sls-ok{color:var(--success,#7be0b0);font-size:13px;font-weight:600}
.sls-pick{display:inline-block;width:14px;height:14px;flex:none;background:rgb(var(--st-acc-rgb,255,255,255));-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E") center/contain no-repeat}
.sls-warn{color:#ffb84d}
`;

const QUALITY = {
  normal: ['Normal', 'About 96 kbps'],
  high: ['High', 'About 160 kbps'],
  vhigh: ['Very High', 'About 320 kbps'],
  lossless: ['Lossless', 'Up to 24-bit, 44.1 kHz'],
};

/** What's playing right now, as Soloist reported it. */
function streamText(s) {
  if (!s?.codec) return '';
  const codec = s.codec === 'flac' ? 'FLAC' : s.codec === 'vorbis' ? 'Ogg Vorbis' : s.codec.toUpperCase();
  const parts = [codec];
  if (s.codec === 'flac') {
    if (s.sampleRate) parts.push(`${(s.sampleRate / 1000).toFixed(1).replace(/\.0$/, '')} kHz`);
  } else if (s.bitrate) {
    const kbps = s.bitrate >= 10000 ? Math.round(s.bitrate / 1000) : Math.round(s.bitrate);
    parts.push(`${kbps} kbps`);
  }
  return parts.join(', ');
}

/** Settings, Playback: which player plays Spotify songs. Both play
 *  everything on the account; switching moves the song across. */
export function SpotifyPlayerGroup({ st }) {
  const [busy, setBusy] = useState('');
  if (!st?.supported) return null;
  const ready = st.hasKey && st.installed && st.paired;
  let refused = false;
  try { refused = Date.now() - Number(localStorage.getItem('studio:spotifyRefusedAt') || 0) < 3 * 24 * 3600 * 1000; } catch { /* ignore */ }
  const pick = async (to) => {
    if (busy) return;
    if (to === 'soloist') {
      if (st.active) return;
      // Not set up yet (or never picked in a Spotify app): the setup guide.
      if (!ready) { openSoloistSetup(st.hasKey ? 'dl' : 'key'); return; }
      setBusy('soloist');
      try { await api()?.soloistActivate?.(); } finally { setBusy(''); }
    } else {
      if (!st.active) return;
      setBusy('builtin');
      try { await api()?.soloistDeactivate?.(); } finally { setBusy(''); }
    }
  };
  return (
    <Group head="Spotify Player" k="player"
      foot="Both play everything on your account. Switching keeps the song playing and your place in it.">
      <style>{CSS}</style>
      <Row k="player-builtin" label="Studio’s Player" onClick={() => pick('builtin')}
        sub={refused && !st.active ? <span className="sls-warn">Spotify isn’t letting it play on this account right now</span> : 'Built in. Up to 320 kbps, with volume boost past 100%'}>
        {busy === 'builtin' ? <span className="sth-pr-val">Switching…</span> : !st.active ? <span className="sls-pick" aria-label="In use" /> : null}
      </Row>
      <Row k="player-soloist" label="Soloist" onClick={() => pick('soloist')}
        sub={ready ? 'Spotify’s own player. Lossless, and your phone sees it as a device' : 'Spotify’s own player. Needs a free key from Spotify, about 3 minutes to set up'}>
        {busy === 'soloist' ? <span className="sth-pr-val">Switching…</span>
          : st.active ? <span className="sls-pick" aria-label="In use" />
            : !ready ? <span className="sth-pr-val">Set Up…</span> : null}
      </Row>
    </Group>
  );
}

/** Settings, Playback: Spotify on Soloist, under the rest. */
export function SoloistAudio({ st }) {
  const [note, setNote] = useState('');
  const t = useRef(null);
  useEffect(() => () => clearTimeout(t.current), []);
  const said = (text) => {
    setNote(text);
    clearTimeout(t.current);
    t.current = setTimeout(() => setNote(''), 3600);
  };
  if (!st?.active) return null;
  const q = QUALITY[st.quality] ? st.quality : 'lossless';
  const now = streamText(st.stream);
  return (
    <Group head="Spotify on Soloist" k="soloist-audio"
      foot={note || 'Autoplay plays similar songs when your queue ends. It follows Spotify’s own Autoplay, so if you don’t like it, turn it off in your Spotify settings in the app or web player.'}>
      <style>{CSS}</style>
      <Row k="quality" label="Spotify Quality" sub={now ? `Now playing: ${now}` : QUALITY[q][1]}>
        <Menu label="Spotify Quality" value={q}
          options={Object.entries(QUALITY).map(([id, [label, note2]]) => [id, label, null, note2])}
          onPick={async (v) => {
            const r = await api()?.soloistSetQuality?.(v);
            if (r?.ok) said('Saved. Soloist switches over the next time the music is paused.');
          }} />
      </Row>
      <Row k="autoplay" label="Autoplay">
        <SetToggle label="Autoplay" on={!!st.autoplay}
          onToggle={async () => {
            const r = await api()?.soloistSetAutoplay?.(!st.autoplay);
            if (r?.ok) said(st.autoplay ? 'Autoplay is off. Music stops when your queue ends.' : 'Autoplay is on. Spotify’s own Autoplay has to be on too.');
          }} />
      </Row>
    </Group>
  );
}

function statusText(st) {
  switch (st.status) {
    case 'ready': return 'Running';
    case 'pairing': return 'Waiting to be picked in a Spotify app';
    case 'starting': return 'Starting…';
    case 'downloading': return 'Downloading from Spotify…';
    case 'error': return st.failure?.message || 'Stopped';
    default: return 'Starts when you play a Spotify song';
  }
}

/** Settings, Accounts: the Soloist key and Soloist itself. */
export function SoloistConnection({ st }) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (!st?.hasKey) return null;
  return (
    <Group head="Soloist" k="soloist"
      foot={st.active
        ? `Spotify’s own player, which plays your Spotify songs. ${st.expires ? `This copy works for ${st.expires.count} more ${st.expires.unit}, then Studio gets the next one.` : 'Studio keeps it up to date.'}`
        : 'Switch to it any time under Playback, Spotify Player. Your key stays saved.'}>
      <style>{CSS}</style>
      <Row k="soloist-key" label="Soloist Key" sub="Kept on this computer only">
        {st.keyHint ? <span className="sls-key">{st.keyHint}</span> : null}
        <button type="button" className="st-btn st-btn-outline" onClick={() => openSoloistSetup('key')}>Change…</button>
      </Row>
      {st.active ? (
        <Row k="soloist-status" label="Soloist" sub={st.status === 'ready' ? 'Spotify apps show it as Studio' : null}>
          <span className={st.status === 'ready' ? 'sls-ok' : 'sth-pr-val'}>{statusText(st)}</span>
          <button type="button" className="st-btn st-btn-outline" disabled={busy}
            onClick={async () => {
              setBusy(true);
              try { await api()?.soloistRestart?.(); } finally { setBusy(false); }
            }}>
            {busy ? 'Restarting…' : 'Restart'}
          </button>
        </Row>
      ) : (
        <Row k="soloist-status" label="Soloist" sub={confirm ? 'Forgets the key and deletes the download. You can set it up again any time.' : 'Not in use. Studio’s player plays Spotify songs'}>
          {confirm ? (
            <>
              <button type="button" className="st-btn st-btn-outline" onClick={() => setConfirm(false)}>Cancel</button>
              <button type="button" className="st-btn st-btn-danger" disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try { await api()?.soloistRemove?.(); } finally { setBusy(false); setConfirm(false); }
                }}>{busy ? 'Removing…' : 'Remove'}</button>
            </>
          ) : (
            <button type="button" className="st-btn st-btn-outline" onClick={() => setConfirm(true)}>Remove…</button>
          )}
        </Row>
      )}
    </Group>
  );
}
