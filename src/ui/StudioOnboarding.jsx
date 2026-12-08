import React, { useState, useEffect, useCallback } from 'react';
import { TOKENS_CSS } from '../lib/accentTokens.js';
import { api } from '../lib/format.js';

/* =========================================================================
 *  studio — shared motion sheet and the credential panels
 *
 *  The first-launch flow itself lives in onboarding/Onboarding.jsx. What's
 *  here is shared: the keyframes and base controls the whole app uses, and
 *  the Spotify keys and Soulseek login panels Settings shows under
 *  Connections.
 * ========================================================================= */


/** Shared keyframes + utility classes for the whole studio chrome. */
export function StudioMotionStyles() {
  return (
    <style>{`
      @keyframes stFadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
      @keyframes stFadeIn { from { opacity: 0; } to { opacity: 1; } }
      @keyframes stPulse { 0%,100% { opacity: 0.5; } 50% { opacity: 1; } }
      @keyframes stSpin { to { transform: rotate(360deg); } }
      @keyframes stPop { 0% { opacity: 0; transform: scale(0.5) rotate(-8deg); } 55% { opacity: 1; transform: scale(1.14) rotate(3deg); } 100% { opacity: 1; transform: scale(1) rotate(0); } }

      /* Base controls (.st-input, .st-btn) live in the shared token sheet,
         accentTokens.js, appended at the end of this sheet. */
      .st-link { color: rgba(255,255,255,0.65); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; background: none; border: none; font-size: 12px; padding: 0; }
      .st-link:hover { color: #fff; }

      @media (prefers-reduced-motion: reduce) {
        .st-btn:hover, .st-input:focus { transform: none; }
      }
    ${TOKENS_CSS}`}</style>
  );
}

/** Tiny inline spinner used by save/test buttons. */
function Spinner() {
  return (
    <span aria-hidden style={{
      display: 'inline-block', width: 12, height: 12, marginRight: 8, verticalAlign: -1,
      border: '2px solid rgba(0,0,0,0.25)', borderTopColor: 'currentColor',
      borderRadius: '50%', animation: 'stSpin 0.7s linear infinite',
    }} />
  );
}

/** Success check — gradient ring, tick drawn on rather than just faded in. */
function CheckGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}

/**
 * HowTo — a collapsible "where do I find this?" disclosure.
 *
 * These panels appear in two places: full size during onboarding, and
 * `compact` inside Settings. The steps used to render only in the full
 * version, so anyone who skipped setup and came back later — the people
 * most likely to need them — got two unlabelled inputs and no way to find
 * out what to type. Now both get the instructions; compact just folds them
 * away by default so the settings row stays short.
 */
function HowTo({ children, label = 'Where do I find these?', open: openDefault = false, hint = null }) {
  const [open, setOpen] = useState(openDefault);
  return (
    <div style={{ marginBottom: 14 }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6, padding: 0,
          background: 'none', border: 'none', cursor: 'pointer',
          color: 'rgba(255,255,255,0.78)', fontSize: 12.5, fontWeight: 700, width: '100%',
        }}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
          style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.18s ease' }}>
          <path d="M9 6l6 6-6 6" />
        </svg>
        {label}
        {hint ? <span style={{ marginLeft: 'auto', fontSize: 11.5, fontWeight: 500, color: 'var(--text-faint, #6F6F78)' }}>{hint}</span> : null}
      </button>
      {/* Grid-rows so it animates to whatever height the copy actually is. */}
      <div style={{
        display: 'grid', gridTemplateRows: open ? '1fr' : '0fr',
        opacity: open ? 1 : 0,
        transition: 'grid-template-rows 0.26s cubic-bezier(0.22,1,0.36,1), opacity 0.18s ease',
      }}>
        <div style={{ overflow: 'hidden' }}>
          <div style={{ paddingTop: 10 }}>{children}</div>
        </div>
      </div>
    </div>
  );
}

/** Numbered steps, styled once so every panel's instructions match. */
function Steps({ children }) {
  return (
    <ol style={{
      margin: 0, paddingLeft: 18, color: 'rgba(255,255,255,0.6)',
      fontSize: 12.5, lineHeight: 1.85,
      // Instructions you may want to copy out of. See Lit above.
      userSelect: 'text', WebkitUserSelect: 'text',
    }}>
      {children}
    </ol>
  );
}

/**
 * An inline value the user has to reproduce exactly.
 *
 * index.html sets `user-select: none` on <body> for the whole app, which is
 * right for a music player and wrong here: the redirect URI has to be typed
 * into Spotify character-for-character, and it could not even be selected.
 * These are selectable AND click-to-copy, because retyping
 * `http://127.0.0.1:8888/callback` by hand is exactly how setup fails.
 */
function Lit({ children }) {
  const [copied, setCopied] = useState(false);
  const text = String(children);
  const copy = () => {
    try {
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch { /* selection still works as a fallback */ }
  };
  return (
    <span
      role="button"
      tabIndex={0}
      onClick={copy}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); copy(); } }}
      title={copied ? 'Copied' : 'Click to copy'}
      style={{
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 11.5, color: copied ? '#a8f0dc' : 'rgba(255,255,255,0.85)',
        background: copied ? 'rgba(168,240,220,0.14)' : 'rgba(255,255,255,0.08)',
        borderRadius: 5, padding: '1px 5px', cursor: 'pointer', overflowWrap: 'anywhere',
        userSelect: 'text', WebkitUserSelect: 'text',
        transition: 'background 0.15s ease, color 0.15s ease',
      }}
    >{children}</span>
  );
}

/** Opens a URL in the real browser and reads as a link. */
function ExtLink({ href, children }) {
  return (
    <button type="button" className="st-link" onClick={() => api()?.openExternal?.(href)}>
      {children}
    </button>
  );
}

/* =========================================================================
 *  Credential panels (shared with the home settings sheet)
 * ========================================================================= */

/**
 * Spotify app credentials. Saving calls spotify:setCreds and reports back
 * via onSaved so the host can refresh anything keyed on creds state.
 */
export function SpotifyCredsPanel({ onSaved, onStatus, compact = false, onValidChange }) {
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { ok, text }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const st = await api()?.spotifyGetCredsState?.();
        if (!cancelled) { setConfigured(!!st?.configured); onStatus?.(!!st?.configured); }
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const save = useCallback(async () => {
    const id = clientId.trim(); const secret = clientSecret.trim();
    if (!id || !secret || busy) return;
    setBusy(true); setMsg(null);
    try {
      const res = await api()?.spotifySetCredentials?.({ clientId: id, clientSecret: secret });
      if (res?.ok) {
        setConfigured(true);
        onStatus?.(true);
        setMsg({ ok: true, text: 'Saved. Studio falls back to these when your sign-in can’t answer.' });
        onSaved?.();
      } else {
        setMsg({ ok: false, text: res?.error || 'Couldn’t save credentials.' });
      }
    } catch (e) {
      setMsg({ ok: false, text: String(e?.message || e) });
    }
    setBusy(false);
  }, [clientId, clientSecret, busy, onSaved]);

  return (
    <div>
      {/* Open during onboarding, folded in settings — but present in both. */}
      <HowTo open={false} label={compact ? 'Where do I find these?' : 'How do I get a client ID and secret?'} hint={compact ? null : '6 steps, about a minute'}>
        <Steps>
          <li>
            Open the <ExtLink href="https://developer.spotify.com/dashboard">Spotify Developer Dashboard</ExtLink>
            {' '}and log in with your Spotify account. The first time, accept the developer terms (and confirm your email if it asks).
          </li>
          <li>Click <Lit>Create app</Lit>. The name and description can be anything. Only you see them.</li>
          <li>Under Redirect URIs enter <Lit>http://127.0.0.1:8888/callback</Lit> and click Add. Spotify requires one even though Studio never uses it. It must be <Lit>127.0.0.1</Lit>. Spotify no longer accepts <Lit>localhost</Lit>.</li>
          <li>Under “Which API/SDKs are you planning to use?” tick <Lit>Web API</Lit>, agree to the terms, and click Save.</li>
          <li>On the app’s page, open <Lit>Settings</Lit>. Copy the <strong>Client ID</strong> shown under Basic Information.</li>
          <li>Click <Lit>View client secret</Lit> just below it and copy that too. Paste both here.</li>
        </Steps>
        <div style={{ marginTop: 10, fontSize: 11.5, color: 'rgba(255,255,255,0.45)', lineHeight: 1.6 }}>
          Lost them? They stay on that app’s Settings page, so you can copy them again any time (or reset the secret there).
          They’re stored on this machine only, and Studio uses them as a backup for search and song details when your Spotify sign-in can’t answer.
        </div>
      </HowTo>
      {configured && !msg && !compact ? (
        <div style={{ marginBottom: 12, fontSize: 12, color: 'var(--success, #7BE0B0)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <CheckGlyph /> Credentials already saved. Saving again replaces them.
        </div>
      ) : null}
      <div className="st-fields" style={{ maxWidth: compact ? 420 : 'none' }}>
        <label className="st-field">
          <span className="st-field-lbl">Client ID</span>
          <input className="st-input" placeholder="Paste your client ID" value={clientId}
            onChange={(e) => { setClientId(e.target.value); onValidChange?.(!!e.target.value.trim() && !!clientSecret.trim()); }} spellCheck={false} />
        </label>
        <label className="st-field">
          <span className="st-field-lbl">Client secret</span>
          <input className="st-input" placeholder="Paste your client secret" type="password" value={clientSecret}
            onChange={(e) => { setClientSecret(e.target.value); onValidChange?.(!!clientId.trim() && !!e.target.value.trim()); }} spellCheck={false} />
        </label>
      </div>
      {msg ? (
        <div role="status" style={{ marginTop: 10, fontSize: 12, color: msg.ok ? 'var(--success, #7BE0B0)' : 'var(--danger, #FF8B8B)' }}>{msg.text}</div>
      ) : null}
      <div style={{ marginTop: 16 }}>
        <button type="button" className={`st-btn st-btn-primary${compact ? '' : ' st-btn-block'}`} disabled={!clientId.trim() || !clientSecret.trim() || busy} onClick={save}>
          {busy ? <Spinner /> : null}
          {compact ? 'Save Credentials' : 'Save and Continue'}
        </button>
      </div>
    </div>
  );
}

/**
 * Soulseek login. Optional — saving stores creds; "Test connection" does a
 * real login round-trip so the user knows it works before they need it.
 */
export function SoulseekCredsPanel({ compact = false, onStatus, onSaved }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const st = await api()?.soulseekGetCredsState?.();
        if (!cancelled) { setConfigured(!!st?.configured); onStatus?.(!!st?.configured); }
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const save = useCallback(async () => {
    const u = username.trim();
    if (!u || !password || busy) return;
    setBusy(true); setMsg(null);
    try {
      const res = await api()?.soulseekSetCredentials?.({ username: u, password });
      if (res?.ok === false) setMsg({ ok: false, text: res.error || 'Couldn’t save.' });
      else { setConfigured(true); onStatus?.(true); onSaved?.(); setMsg({ ok: true, text: 'Saved.' }); }
    } catch (e) {
      setMsg({ ok: false, text: String(e?.message || e) });
    }
    setBusy(false);
  }, [username, password, busy]);

  const test = useCallback(async () => {
    if (testing) return;
    setTesting(true); setMsg(null);
    try {
      const res = await api()?.soulseekTest?.();
      if (res?.ok) setMsg({ ok: true, text: 'Connected. Soulseek is ready.' });
      else setMsg({ ok: false, text: res?.error || 'Connection failed. Check the login.' });
    } catch (e) {
      setMsg({ ok: false, text: String(e?.message || e) });
    }
    setTesting(false);
  }, [testing]);

  return (
    <div>
      <HowTo open={false} label={compact ? 'Where do I find these?' : 'What username should I use?'}>
        <Steps>
          <li>Soulseek has no signup page. Pick any username and password here and the account is created the first time you log in.</li>
          <li>If the name is already taken, the login fails, so try another. <Lit>Test Connection</Lit> below tells you either way.</li>
          <li>Nothing is shared from your machine unless you set up sharing in the official Soulseek client.</li>
        </Steps>
        <div style={{ marginTop: 10, fontSize: 11.5, color: 'rgba(255,255,255,0.4)', lineHeight: 1.6 }}>
          Optional. It is a second download source alongside YouTube, usually higher quality.
        </div>
      </HowTo>
      {configured && !msg && !compact ? (
        <div style={{ marginBottom: 12, fontSize: 12, color: 'var(--success, #7BE0B0)', display: 'flex', alignItems: 'center', gap: 6 }}><CheckGlyph /> Login already saved.</div>
      ) : null}
      <div className="st-fields" style={{ maxWidth: compact ? 420 : 'none' }}>
        <label className="st-field">
          <span className="st-field-lbl">Username</span>
          <input className="st-input" placeholder="Your Soulseek username" value={username} onChange={(e) => setUsername(e.target.value)} spellCheck={false} />
        </label>
        <label className="st-field">
          <span className="st-field-lbl">Password</span>
          <input className="st-input" placeholder="Your Soulseek password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} spellCheck={false} />
        </label>
      </div>
      {msg ? (
        <div role="status" style={{ marginTop: 10, fontSize: 12, color: msg.ok ? 'var(--success, #7BE0B0)' : 'var(--danger, #FF8B8B)' }}>{msg.text}</div>
      ) : null}
      <div style={{ marginTop: 16, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" className="st-btn st-btn-primary" disabled={!username.trim() || !password || busy} onClick={save}>
          {busy ? <Spinner /> : null}
          Save Login
        </button>
        <button type="button" className="st-btn st-btn-outline" disabled={testing || (!configured && (!username.trim() || !password))} onClick={test}>
          {testing ? <Spinner /> : null}
          Test Connection
        </button>
      </div>
    </div>
  );
}
