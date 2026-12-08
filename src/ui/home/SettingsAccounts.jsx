/* Settings, Accounts: Spotify and Soulseek as grouped rows, with what each
   needs right in its row. */

import React, { useEffect, useState } from 'react';
import { Group, Menu, Row } from './SettingsKit.jsx';
import soulseekIcon from '../../assets/soulseek.png';

/* Spotify's mark, for an account with no profile picture. */
const SpotifyMark = () => (
  <svg className="sth-pr-ic" viewBox="0 0 24 24" aria-hidden="true"><path fill="#1ed760" d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" /></svg>
);

const api = () => (typeof window !== 'undefined' ? window.electronAPI : null);
const Note = ({ msg }) => (msg ? <div role="status" className={`sth-pr-note${msg.ok ? ' ok' : ' bad'}`}>{msg.text}</div> : null);

/** Spotify: the account, copied links and the developer keys. */
export function SpotifyGroup({ theme, setThemeKey, onPreviewLinkCard, onSaved, onKeysStatus }) {
  const a = api();
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [steps, setSteps] = useState(null);
  const [testing, setTesting] = useState(false);
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [keys, setKeys] = useState(false);
  const [saving, setSaving] = useState(false);
  const [keyMsg, setKeyMsg] = useState(null);
  useEffect(() => {
    if (!a?.spotifyPartnerState) return undefined;
    a.spotifyPartnerState().then(setSt).catch(() => setSt({ connected: false }));
    const off = a.onSpotifyPartnerChanged?.((next) => { setBusy(false); setSt(next); setErr(next?.error ? String(next.error) : ''); });
    return () => off?.();
  }, [a]);
  useEffect(() => {
    a?.spotifyGetCredsState?.().then((s) => { setKeys(!!s?.configured); onKeysStatus?.(!!s?.configured); }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const product = st?.product ? `${st.product[0].toUpperCase()}${st.product.slice(1)}` : '';
  const saveKeys = async (e) => {
    e.preventDefault();
    if (!id.trim() || !secret.trim() || saving) return;
    setSaving(true); setKeyMsg(null);
    const res = await a?.spotifySetCredentials?.({ clientId: id.trim(), clientSecret: secret.trim() }).catch((x) => ({ ok: false, error: String(x?.message || x) }));
    if (res?.ok) { setKeys(true); onKeysStatus?.(true); setId(''); setSecret(''); setKeyMsg({ ok: true, text: 'Keys saved.' }); onSaved?.(); }
    else setKeyMsg({ ok: false, text: res?.error || 'Couldn’t save the keys.' });
    setSaving(false);
  };

  return (
    <Group head="Spotify" k="spotify"
      foot="Your sign-in plays Spotify songs and fills My Spotify. Developer Keys are optional, a backup for search when your sign-in is busy.">
      <Row k="spotify-account"
        icon={st?.connected && st.image ? <img className="sth-pr-ic sth-pr-av" src={st.image} alt="" draggable={false} /> : <SpotifyMark />}
        label={st?.connected && st.displayName ? st.displayName : 'Spotify'}
        sub={st?.connected ? (product ? `${product} account` : 'Signed in') : busy ? 'Finish in the browser tab that opened' : 'Not signed in'}>
        {st?.connected ? (
          <>
            <button type="button" className="st-btn st-btn-outline" disabled={testing}
              onClick={async () => {
                setTesting(true); setSteps(null);
                const r = await a.spotifyPartnerDiagnose().catch((x) => ({ ok: false, error: String(x) }));
                setSteps(r?.ok ? r.data : [{ step: 'Test', ok: false, detail: r?.error || 'failed' }]);
                setTesting(false);
              }}>{testing ? 'Testing…' : 'Test'}</button>
            <button type="button" className="st-btn st-btn-outline" onClick={async () => { await a.spotifyPartnerSignOut(); setSteps(null); }}>Sign Out</button>
          </>
        ) : (
          <button type="button" className="st-btn st-btn-primary" disabled={busy}
            onClick={async () => {
              setErr(''); setSteps(null); setBusy(true);
              const r = await a.spotifyPartnerSignIn().catch((x) => ({ ok: false, error: String(x) }));
              if (!r?.ok) { setBusy(false); setErr(r?.error || 'Couldn’t start sign-in.'); }
            }}>{busy ? 'Waiting…' : 'Sign In'}</button>
        )}
      </Row>
      {err ? <Note msg={{ ok: false, text: err }} /> : null}
      {steps ? (
        <div className="sth-pr-note sth-acct-steps">
          {steps.map((x) => (
            <div key={x.step}><span className={x.ok ? 'ok' : 'bad'}>{x.ok ? '✓' : '×'}</span><b>{x.step}</b><span>{x.detail}</span></div>
          ))}
        </div>
      ) : null}
      <Row k="links" label="Copied Spotify Links">
        <Menu label="Copied Spotify Links" value={theme.linkWatch === false ? 'off' : (theme.linkCard || 'slim')}
          onPick={(v) => {
            if (v === 'off') { setThemeKey('linkWatch', false); return; }
            setThemeKey('linkWatch', true); setThemeKey('linkCard', v); onPreviewLinkCard?.(v);
          }}
          options={[
            ['off', 'Off', null, 'Copied links are left alone'],
            ['slim', 'Slim', null, 'A small card'],
            ['strip', 'Strip', null, 'A wide strip'],
            ['capsule', 'Capsule', null, 'A rounded card'],
            ['large', 'Large', null, 'Adds the album, year and length'],
          ]} />
      </Row>
      <Row k="devkeys" label="Developer Keys" sub={keys ? 'Saved. New ones replace them.' : 'Optional'}>
        <form onSubmit={saveKeys} style={{ display: 'contents' }}>
          <input className="st-input" placeholder="Client ID" value={id} onChange={(e) => setId(e.target.value)} spellCheck={false} aria-label="Client ID" />
          <input className="st-input" placeholder="Client Secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} spellCheck={false} aria-label="Client Secret" />
          <button type="submit" className="st-btn st-btn-outline" disabled={!id.trim() || !secret.trim() || saving}>{saving ? 'Saving…' : 'Save'}</button>
        </form>
      </Row>
      <Note msg={keyMsg} />
    </Group>
  );
}

/** Soulseek: saved login with Test and Change, or the login to fill in. */
export function SoulseekGroup({ onStatus }) {
  const a = api();
  const [configured, setConfigured] = useState(null);
  const [editing, setEditing] = useState(false);
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    a?.soulseekGetCredsState?.().then((s) => { setConfigured(!!s?.configured); onStatus?.(!!s?.configured); }).catch(() => setConfigured(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (e) => {
    e.preventDefault();
    if (!user.trim() || !pass || busy) return;
    setBusy(true); setMsg(null);
    const res = await a?.soulseekSetCredentials?.({ username: user.trim(), password: pass }).catch((x) => ({ ok: false, error: String(x?.message || x) }));
    if (res?.ok === false) setMsg({ ok: false, text: res.error || 'Couldn’t save.' });
    else { setConfigured(true); onStatus?.(true); setPass(''); setEditing(false); setMsg({ ok: true, text: 'Login saved.' }); }
    setBusy(false);
  };
  const test = async () => {
    setTesting(true); setMsg(null);
    const res = await a?.soulseekTest?.().catch((x) => ({ ok: false, error: String(x?.message || x) }));
    setMsg(res?.ok ? { ok: true, text: 'Connected. Soulseek is ready.' } : { ok: false, text: res?.error || 'Connection failed. Check the login.' });
    setTesting(false);
  };
  const showForm = configured === false || editing;
  return (
    <Group head="Soulseek" k="soulseek" foot="A second download source, often higher quality. Pick any name and the account is made the first time you log in.">
      <Row k="soulseek-account" icon={<img className="sth-pr-ic" src={soulseekIcon} alt="" draggable={false} />}
        label="Soulseek" sub={configured ? 'Login saved' : 'Not set up'}>
        {configured ? (
          <>
            <button type="button" className="st-btn st-btn-outline" disabled={testing} onClick={test}>{testing ? 'Testing…' : 'Test'}</button>
            <button type="button" className="st-btn st-btn-outline" onClick={() => setEditing((v) => !v)}>{editing ? 'Cancel' : 'Change…'}</button>
          </>
        ) : null}
      </Row>
      {showForm ? (
        <div className="sth-pr-sub">
          <Row k="soulseek-login" label="Login">
            <form onSubmit={save} style={{ display: 'contents' }}>
              <input className="st-input" placeholder="Username" value={user} onChange={(e) => setUser(e.target.value)} spellCheck={false} aria-label="Soulseek username" />
              <input className="st-input" placeholder="Password" type="password" value={pass} onChange={(e) => setPass(e.target.value)} spellCheck={false} aria-label="Soulseek password" />
              <button type="submit" className="st-btn st-btn-outline" disabled={!user.trim() || !pass || busy}>{busy ? 'Saving…' : 'Save'}</button>
            </form>
          </Row>
        </div>
      ) : null}
      <Note msg={msg} />
    </Group>
  );
}

export const ACCT_CSS = `
.sth-pr-ic { object-fit: cover; }
.sth-pr-av { border-radius: 50%; background: rgba(var(--st-fg-rgb), 0.08); }
.sth-acct-steps { display: grid; gap: 5px; padding-top: 2px; }
.sth-acct-steps div { display: grid; grid-template-columns: 14px 140px minmax(0, 1fr); gap: 8px; align-items: baseline; font-weight: 500; }
.sth-acct-steps .ok { color: #8cdca0; font-weight: 800; }
.sth-acct-steps .bad { color: var(--danger, #ff8b8b); font-weight: 800; }
.sth-acct-steps b { color: var(--text); font-weight: 700; }
.sth-acct-steps span:last-child { color: var(--text-faint); overflow-wrap: anywhere; }
`;
