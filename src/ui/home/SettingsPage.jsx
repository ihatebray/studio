import React, { useEffect, useState } from 'react';
import { ago } from '../../lib/format.js';
import { CompactVizPicker } from '../CompactVisualizer.jsx';
import { ToastPositionPicker } from '../Toasts.jsx';
import { hexToRgb, PlayingBars, rgbToHex } from './common.jsx';
import { INDICATOR_STYLES, setIndicatorStyle, useIndicatorStyle } from '../../lib/playingIndicator.js';
import { NP_BAR_DEFAULT, THEME_DEFAULTS } from './constants.js';
import { FontPicker } from './FontSettings.jsx';
import { ACCT_CSS, SoulseekGroup, SpotifyGroup } from './SettingsAccounts.jsx';
import { Check, Disclose, Group, KIT_CSS, Menu, Row } from './SettingsKit.jsx';
import { SetSeg, SetToggle, StudioColorPicker } from './Settings.jsx';
import { checkForUpdate, installUpdate, useUpdate } from '../updates.js';
import Changelog from '../Changelog.jsx';
import { BlockedSongsControl, BlockedSongsManager, countText as blockedCount } from './BlockedSongs.jsx';
import { openShortcuts } from './Shortcuts.jsx';
import { getNotifySound, NOTIFY_SOUNDS, playNotify, setNotifySound } from '../../lib/notifySound.js';
import { SoloistAudio, SoloistConnection, SpotifyPlayerGroup, useSoloistState } from '../soloist/SoloistSettings.jsx';

export default function SettingsPage({
  onPreviewLinkCard,
  twitchStatus = 'off',
  onSetSrBlocked,
  pushToast,
  tour = false,
  onEndTour,
  uiFontId,
  onSetUiFontId,
  accentFixed,
  accentMode,
  clearing,
  clearingAll,
  compactMode,
  compactTopBar,
  compactViz,
  compactVizCover,
  connState,
  discordHideWhenPaused,
  discordPresenceDetail,
  discordPresenceEnabled,
  discordStatus,
  listDensity,
  npAnimatedBg,
  npBarColor,
  npWashTheme,
  onClearEverything,
  onClearLibrary,
  onReplayOnboarding,
  onSetDiscordHideWhenPaused,
  onSetDiscordPresenceDetail,
  onSetDiscordPresenceEnabled,
  onSetTransitionMode,
  normalization,
  onSetNormalization,
  onSpotifyCredsSaved,
  pickAccentFixed,
  pickAccentMode,
  pickCompactMode,
  pickCompactTopBar,
  pickCompactViz,
  pickListDensity,
  pickNpBarColor,
  rawAccent,
  setCat,
  setClearAllConfirm,
  setClearConfirm,
  setConnState,
  setDiscordPresenceDetailSafely,
  setSetCat,
  setThemeKey,
  showDateAdded,
  showPlayCounts,
  theme,
  toggleCompactVizCover,
  toggleDateAdded,
  toggleNpAnimatedBg,
  toggleShowPlayCounts,
  transitionMode,
}) {
  /* Six sections. Older pages (from links around the app or a saved
     choice) open the section their settings moved to. */
  const LEGACY = { colour: 'look', font: 'look', layout: 'library', audio: 'playback', system: 'about', connections: 'accounts', discord: 'social' };
  const cat = LEGACY[setCat] || (SECTIONS.some(([id]) => id === setCat) ? setCat : 'look');
  const indicator = useIndicatorStyle();
  const [tourStep, setTourStep] = useState(0);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [notifySound, setNotifySoundState] = useState(getNotifySound);
  const [open, setOpen] = useState({});
  const toggle = (id) => setOpen((o) => ({ ...o, [id]: !o[id] }));
  const [query, setQuery] = useState('');
  const blocked = Array.isArray(theme.srBlocked) ? theme.srBlocked : [];
  const tourCat = tour ? TOUR[tourStep]?.cat : null;
  useEffect(() => { if (tourCat) setSetCat(tourCat); }, [tourCat]); // eslint-disable-line react-hooks/exhaustive-deps
  const dark = !!theme.darkMode;
  const soloist = useSoloistState();
  const onSoloist = !!soloist?.active;
  const { status: upd } = useUpdate();
  const ACCENT_SWATCHES = [['255, 122, 89', 'Coral'], ['120, 170, 255', 'Blue'], ['123, 224, 176', 'Mint'], ['214, 150, 255', 'Violet']];

  /* The theme: three looks, or Custom with every part picked by hand.
     Cover Colors is the same set setup applies. */
  const COVER_LOOK = { barSurface: 'cover', panelSurface: 'bar', pageSurface: 'coverFull', detailMode: 'cover', colourStripHover: false };
  const isCoverLook = Object.entries(COVER_LOOK).every(([k, v]) => theme[k] === v);
  const look = dark ? 'dark' : npAnimatedBg ? 'immerse' : isCoverLook ? 'cover' : 'custom';
  const pickLook = (v) => {
    if (v === 'dark') { setThemeKey('darkMode', true); return; }
    if (dark) setThemeKey('darkMode', false);
    if (v === 'immerse') { if (!npAnimatedBg) toggleNpAnimatedBg(); return; }
    if (npAnimatedBg) toggleNpAnimatedBg();
    if (v === 'cover') { Object.entries(COVER_LOOK).forEach(([k, val]) => setThemeKey(k, val)); return; }
    // Custom starts from what's set, with every part open to change.
    if (isCoverLook) setThemeKey('colourStripHover', true);
    setOpen((o) => ({ ...o, fine: true }));
  };
  const pal = (npWashTheme?.palette || []).filter(Boolean);
  const LOOKS = [
    ['cover', 'Cover Colors', pal.length >= 2 ? `linear-gradient(160deg, rgb(${pal[0]}), rgb(${pal[pal.length - 1]}))` : 'linear-gradient(160deg, #ff86b4, #33081e)'],
    ['dark', 'Dark', '#0a0a0b'],
    ['immerse', 'Immerse', pal.length ? `radial-gradient(circle at 30% 30%, rgb(${pal[0]}), rgb(${pal[pal.length - 1]}) 60%, #0a0a0b)` : 'radial-gradient(circle at 30% 30%, #ff86b4, #5a2a8a 60%, #120818)'],
    ['custom', 'Custom', 'linear-gradient(90deg, #1d3557 50%, #2b2034 50%)'],
  ];
  const LOOK_NOTE = {
    cover: 'Cover Colors takes every part of Studio from the song’s cover art.',
    dark: 'Dark keeps Studio black and white, whatever is playing.',
    immerse: 'Immerse puts a slow moving glow from the cover behind the bar, side panel and library.',
    custom: 'Custom lets you pick the color behind each part of Studio under Fine-Tune.',
  };

  /* Find a Setting: every row by name, plus the words people use for it. */
  const q = query.trim().toLowerCase();
  const results = q ? SEARCH.filter(([t, , words]) => `${t} ${words}`.toLowerCase().includes(q)) : [];
  const jumpRef = React.useRef(null);
  const jump = ([, to, , needs, k]) => {
    jumpRef.current = k;
    if (needs === 'fine') { if (look !== 'custom') pickLook('custom'); setOpen((o) => ({ ...o, fine: true })); }
    if (needs === 'compact' && !compactMode) jumpRef.current = 'window';
    if (needs === 'danger') setOpen((o) => ({ ...o, danger: true }));
    if (needs === 'twitch' && !theme.streamerMode) jumpRef.current = 'twitch-on';
    if (needs === 'discord' && !discordPresenceEnabled) jumpRef.current = 'rp';
    setQuery('');
    setSetCat(to);
  };
  const bodyRef = React.useRef(null);
  useEffect(() => {
    const want = jumpRef.current;
    if (!want || q || !bodyRef.current) return;
    const el = bodyRef.current.querySelector(`[data-k="${want}"]`);
    if (!el) return;
    jumpRef.current = null;
    el.scrollIntoView({ block: 'center' });
    el.classList.remove('sth-flash');
    void el.offsetWidth;
    el.classList.add('sth-flash');
  });
  useEffect(() => { if (bodyRef.current && !jumpRef.current) bodyRef.current.scrollTop = 0; }, [cat, tour, tourStep]);

  const navBtn = (id, label, icon) => (
    <button key={id} type="button" className={`sth-set-navi${cat === id && !q ? ' on' : ''}${tour && TOUR[tourStep]?.mark && tourCat === id ? ' is-tour' : ''}`} aria-current={cat === id ? 'page' : undefined} onClick={() => { setQuery(''); setSetCat(id); }} title={label}>
      <svg viewBox="0 0 24 24" aria-hidden>{icon}</svg><span className="t">{label}</span>
    </button>
  );

  const discordState = !discordPresenceEnabled ? 'off' : discordHideWhenPaused ? 'playing' : 'always';
  const pickDiscord = (v) => {
    if (v === 'off') { onSetDiscordPresenceEnabled(false); return; }
    if (!discordPresenceEnabled) onSetDiscordPresenceEnabled(true);
    onSetDiscordHideWhenPaused?.(v === 'playing');
  };
  const twitchSub = !theme.streamerMode ? 'Off'
    : twitchStatus === 'listening' ? `Listening to twitch.tv/${String(theme.twitchChannel || '').trim().replace(/^#/, '')}`
      : twitchStatus === 'reconnecting' ? 'Reconnecting…'
        : twitchStatus === 'connecting' ? 'Connecting…' : 'Add your channel to start';
  const discordSub = !discordPresenceEnabled ? null
    : discordStatus?.unavailable ? 'This build is missing the Discord module'
      : discordStatus?.connected ? 'Connected' : 'Waiting for the Discord desktop app';
  const NORM = {
    off: 'Songs play at the volume they were made at.',
    quiet: 'Loud songs come down to a level that suits a quiet room.',
    normal: 'Loud songs come down to match the rest, the same level as Spotify.',
    loud: 'Songs are evened out at the loudest level that still keeps them even.',
  };
  const updSub = {
    checking: 'Checking for a new version…',
    downloading: `Downloading Studio ${upd.version} in the background…`,
    ready: `Studio ${upd.version} is ready`,
    available: `Studio ${upd.version} is out`,
    none: `Up to date${upd.checkedAt ? `, checked ${ago(upd.checkedAt)}` : ''}`,
    error: upd.error || 'Couldn’t check for updates',
  }[upd.state] || 'Studio checks every hour';

  return (
    <div className="sth-set-wrap sth-set2">
      <style>{KIT_CSS}{SET_CSS}{ACCT_CSS}</style>
      <nav className="sth-set-rail" aria-label="Settings sections">
        <input className="sth-set-find" type="search" placeholder="Find a Setting" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a setting"
          onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) jump(results[0]); if (e.key === 'Escape') setQuery(''); }} />
        {navBtn('look', 'Look', <><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18" /></>)}
        {navBtn('playback', 'Playback', <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 0 1 0 6" /><path d="M18.5 6.5a8 8 0 0 1 0 11" /></>)}
        {navBtn('library', 'Library', <path d="M4 6h16M4 12h16M4 18h10" />)}
        {navBtn('social', 'Social', <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6" /></>)}
        {navBtn('accounts', 'Accounts', <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>)}
        {navBtn('about', 'About', <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></>)}
      </nav>

      <div className="sth-set-body" ref={bodyRef}>
        <div className="sth-set-col">
        {tour ? <SettingsTour step={tourStep} setStep={setTourStep} onEnd={onEndTour} /> : null}

        {q ? (
          <Group head={results.length ? `${results.length} ${results.length === 1 ? 'Match' : 'Matches'}` : 'No Matches'}
            foot={results.length ? null : 'Nothing by that name. Try a word like volume, theme or Discord.'}>
            {results.map((r) => (
              <Row key={`${r[1]}-${r[4]}`} label={r[0]} onClick={() => jump(r)}>
                <span className="sth-pr-val">{SECTIONS.find(([id]) => id === r[1])[1]}</span>
                <svg className="sth-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
              </Row>
            ))}
          </Group>
        ) : null}

        {!q && cat === 'look' ? (
          <>
            <Group head="Theme" k="theme" foot={LOOK_NOTE[look]}>
              <div className="sth-looks" role="radiogroup" aria-label="Theme">
                {LOOKS.map(([id, name, bg]) => (
                  <button key={id} type="button" role="radio" aria-checked={look === id} className={`sth-look${look === id ? ' on' : ''}`} onClick={() => pickLook(id)}>
                    <span className="pv" style={{ background: bg }}><s /><i /></span>
                    <span className="nm">{name}</span>
                  </button>
                ))}
              </div>
              {look === 'custom' ? (
                <Disclose k="fine" label="Fine-Tune" value="Bar, Panel, Pages" open={open.fine} onToggle={() => toggle('fine')}>
                  <Row k="bar" label="Now Playing Bar">
                    {theme.barSurface === 'colour' ? <StudioColorPicker title="Now Playing Bar Color" value={npBarColor} onChange={pickNpBarColor} onReset={() => pickNpBarColor(NP_BAR_DEFAULT)} /> : null}
                    <SetSeg label="Now Playing Bar" value={theme.barSurface} onPick={(v) => setThemeKey('barSurface', v)} options={[['colour', 'Color'], ['cover', 'Cover Art']]} />
                  </Row>
                  <Row k="panel" label="Side Panel">
                    {theme.panelSurface === 'colour' ? <StudioColorPicker title="Panel Color" value={rgbToHex(theme.panelColour)}
                      onChange={(hex) => { const v = hexToRgb(hex); if (v) setThemeKey('panelColour', v); }} onReset={() => setThemeKey('panelColour', THEME_DEFAULTS.panelColour)} /> : null}
                    <Menu label="Side Panel" value={theme.panelSurface} onPick={(v) => setThemeKey('panelSurface', v)}
                      options={[['black', 'Black'], ['colour', 'Color'], ['cover', 'Cover Art'], ['bar', 'Match Bar', null, 'The same as the Now Playing bar']]} />
                  </Row>
                  <Row k="pages" label="Library Pages">
                    {theme.pageSurface === 'colour' ? <StudioColorPicker title="Library Page Color" value={rgbToHex(theme.pageColour)}
                      onChange={(hex) => { const v = hexToRgb(hex); if (v) setThemeKey('pageColour', v); }} onReset={() => setThemeKey('pageColour', THEME_DEFAULTS.pageColour)} /> : null}
                    <SetSeg label="Library Pages" value={theme.pageSurface === 'colour' ? 'colour' : 'coverFull'} onPick={(v) => setThemeKey('pageSurface', v)} options={[['coverFull', 'Cover Art'], ['colour', 'Color']]} />
                  </Row>
                  <Row k="detail" label="Album and Playlist Pages">
                    {theme.detailMode === 'fixed' ? <StudioColorPicker title="Page Color" value={rgbToHex(theme.detailColor)}
                      onChange={(hex) => { const v = hexToRgb(hex); if (v) setThemeKey('detailColor', v); }} /> : null}
                    <SetSeg label="Album and Playlist Pages" value={theme.detailMode} onPick={(v) => setThemeKey('detailMode', v)} options={[['cover', 'Cover Art'], ['fixed', 'Fixed']]} />
                  </Row>
                  <Row k="strip" label="Color Strip on Hover" sub="Hover the song in the bar to color its record">
                    <SetToggle label="Color Strip on Hover" on={theme.colourStripHover !== false} onToggle={() => setThemeKey('colourStripHover', theme.colourStripHover === false)} />
                  </Row>
                </Disclose>
              ) : null}
            </Group>
            <Group foot="Accent colors buttons, switches and the progress bar. Follow Cover Art matches the song playing.">
              <Row k="accent" label="Accent">
                {accentMode === 'fixed' ? (
                  <span role="radiogroup" aria-label="Fixed accent color" style={{ display: 'flex', gap: 6 }}>
                    {ACCENT_SWATCHES.map(([rgb, name]) => (
                      <button key={rgb} type="button" role="radio" aria-checked={accentFixed === rgb} aria-label={name} title={name}
                        onClick={() => pickAccentFixed(rgb)}
                        style={{ width: 22, height: 22, borderRadius: 6, border: 'none', cursor: 'pointer', background: `rgb(${rgb})`,
                          boxShadow: accentFixed === rgb ? '0 0 0 2px var(--surface), 0 0 0 4px #fff' : 'none' }} />
                    ))}
                  </span>
                ) : null}
                <Menu label="Accent" value={accentMode} onPick={pickAccentMode}
                  options={[['white', 'White'], ['artwork', 'Follow Cover Art'], ['fixed', 'Fixed', null, 'A color you pick']]} />
              </Row>
              <Row k="font" label="Font">
                <FontPicker uiFontId={uiFontId} onSetUiFontId={onSetUiFontId} />
              </Row>
            </Group>
          </>
        ) : null}

        {!q && cat === 'playback' ? (
          <>
            <SpotifyPlayerGroup st={soloist} />
            <Group foot={`Gapless removes the silence between songs. ${onSoloist ? 'Volume Normalization brings loud songs down to match the rest.' : NORM[normalization] || ''}`}>
              {onSetTransitionMode ? (
                <Row k="gapless" label="Gapless Playback">
                  <SetToggle label="Gapless Playback" on={transitionMode === 'gapless'} onToggle={() => onSetTransitionMode(transitionMode === 'gapless' ? 'none' : 'gapless')} />
                </Row>
              ) : null}
              {onSetNormalization ? (
                <Row k="norm" label="Volume Normalization">
                  {onSoloist ? (
                    /* Soloist's normalization is on or off, with no levels. */
                    <SetToggle label="Volume Normalization" on={normalization !== 'off'} onToggle={() => onSetNormalization(normalization === 'off' ? 'normal' : 'off')} />
                  ) : (
                    <Menu label="Volume Normalization" value={normalization} onPick={onSetNormalization}
                      options={[['off', 'Off'], ['quiet', 'Quiet'], ['normal', 'Normal', null, 'The same level as Spotify'], ['loud', 'Loud']]} />
                  )}
                </Row>
              ) : null}
            </Group>
            <SoloistAudio st={soloist} />
          </>
        ) : null}

        {!q && cat === 'library' ? (
          <>
            <Group foot="Auto-Follow follows an artist once you have more than 5 of their songs. With Home hidden, Studio opens on New Releases.">
              <Row k="follow" label="Auto-Follow Artists">
                <SetToggle label="Auto-Follow Artists" on={theme.autoFollow !== false} onToggle={() => setThemeKey('autoFollow', theme.autoFollow === false)} />
              </Row>
              <Row k="home" label="Home Page">
                <SetSeg label="Home Page" value={theme.showHome === false ? 'hide' : 'show'} onPick={(v) => setThemeKey('showHome', v === 'show')} options={[['show', 'Show'], ['hide', 'Hide']]} />
              </Row>
              <Row k="album" label="Album Songs">
                <SetSeg label="Album Songs" value={theme.albumSongs === 'full' ? 'full' : 'owned'} onPick={(v) => setThemeKey('albumSongs', v)} options={[['owned', 'Songs You Own'], ['full', 'Whole Album']]} />
              </Row>
              <Row k="newrel" label="New Release Songs">
                <SetSeg label="New Release Songs" value={theme.releaseSongs === 'side' ? 'side' : 'below'} onPick={(v) => setThemeKey('releaseSongs', v)} options={[['below', 'Open Below'], ['side', 'Open Sideways']]} />
              </Row>
            </Group>
            <Group head="Playlists" foot="Songs you add on Spotify to a playlist you imported show up in Studio too. Nothing is ever removed, and nothing changes on Spotify.">
              <Row k="autosync" label="Auto Sync">
                <SetToggle label="Auto Sync" on={theme.autoSync !== false} onToggle={() => setThemeKey('autoSync', theme.autoSync === false)} />
              </Row>
            </Group>
            <Group head="Lists" foot="Plays shows on album and artist pages. Plays are counted either way.">
              <Row k="density" label="Density">
                <SetSeg label="List Density" value={listDensity} onPick={pickListDensity} options={[['compact', 'Compact'], ['default', 'Default'], ['roomy', 'Roomy']]} />
              </Row>
              <Row k="columns" label="Columns">
                <span style={{ display: 'flex', gap: 16 }}>
                  <Check on={showDateAdded} onToggle={toggleDateAdded}>Date Added</Check>
                  <Check on={showPlayCounts} onToggle={toggleShowPlayCounts}>Plays</Check>
                </span>
              </Row>
              <Row k="indicator" label="Playing Indicator">
                <Menu label="Playing Indicator" value={indicator} onPick={setIndicatorStyle}
                  options={INDICATOR_STYLES.map(([id, name]) => [id, name, <PlayingBars key={id} kind={id} playing={indicator === id} />])} />
              </Row>
            </Group>
            <Group head="Window" foot="Ctrl+Shift+C switches the layout. Playing From shows the song’s playlist or album in the Now Playing bar.">
              <Row k="window" label="Window Layout">
                <SetSeg label="Window Layout" value={compactMode ? 'compact' : 'standard'} onPick={(v) => pickCompactMode(v === 'compact')} options={[['standard', 'Standard'], ['compact', 'Compact']]} />
              </Row>
              {compactMode ? (
                <div className="sth-pr-sub">
                  <Row k="topbar" label="Top Bar">
                    <SetSeg label="Top Bar" value={compactTopBar === 'hover' ? 'hover' : 'always'} onPick={pickCompactTopBar} options={[['always', 'Always Show'], ['hover', 'Show on Hover']]} />
                  </Row>
                  <Row k="viz" label="Bar Visualizer">
                    <CompactVizPicker value={compactViz} onPick={pickCompactViz} palette={npWashTheme?.palette} accent={rawAccent} coverColours={compactVizCover} />
                  </Row>
                  <Row k="vizcover" label="Colors From the Cover" sub="Off draws the visualizer in white">
                    <SetToggle label="Colors From the Cover" on={compactVizCover} onToggle={toggleCompactVizCover} />
                  </Row>
                </div>
              ) : null}
              <Row k="from" label="Playing From">
                <Menu label="Playing From" value={theme.npSource === false ? 'off' : theme.npSourceLayout === 'line' ? 'line' : 'artist'}
                  onPick={(v) => { setThemeKey('npSource', v !== 'off'); if (v !== 'off') setThemeKey('npSourceLayout', v); }}
                  options={[['off', 'Off'], ['artist', 'Beside Artist', null, 'Moves under the artists when both don’t fit'], ['line', 'Own Line']]} />
              </Row>
            </Group>
            {onClearLibrary || onClearEverything ? (
              <Group foot={open.danger ? 'Both ask before they do anything.' : null}>
                <Disclose k="danger" label="Danger Zone" value="" open={open.danger} onToggle={() => toggle('danger')}>
                  {onClearLibrary ? (
                    <Row k="clear" label="Clear Library" sub="Your listening history is kept">
                      <button type="button" className="st-btn st-btn-danger" disabled={clearing} onClick={() => setClearConfirm({ deleteFiles: false })}>{clearing ? 'Clearing…' : 'Clear Library…'}</button>
                    </Row>
                  ) : null}
                  {onClearEverything ? (
                    <Row k="wipe" label="Delete Everything" sub="Starts setup again">
                      <button type="button" className="st-btn st-btn-danger" disabled={clearingAll} onClick={() => setClearAllConfirm({ deleteFiles: false })}>{clearingAll ? 'Deleting…' : 'Delete Everything…'}</button>
                    </Row>
                  ) : null}
                </Disclose>
              </Group>
            ) : null}
          </>
        ) : null}

        {!q && cat === 'social' ? (
          <>
            {onSetDiscordPresenceEnabled ? (
              <Group head="Discord" foot={discordStatus?.lastError ? String(discordStatus.lastError) : 'Shows what you’re playing on your Discord profile. Needs the Discord desktop app.'}>
                <Row k="rp" label="Rich Presence" sub={discordSub}>
                  <Menu label="Rich Presence" value={discordState} onPick={pickDiscord}
                    options={[['off', 'Off'], ['always', 'Always'], ['playing', 'While Playing', null, 'Clears while paused']]} />
                </Row>
                {discordPresenceEnabled && onSetDiscordPresenceDetail ? (
                  <Row k="rpd" label="Show on Discord">
                    <Menu label="Show on Discord" value={discordPresenceDetail} onPick={setDiscordPresenceDetailSafely}
                      options={[['full', 'Title, Artist, Album'], ['basic', 'Title, Artist', null, 'The album still shows on the cover']]} />
                  </Row>
                ) : null}
              </Group>
            ) : null}
            <Group head="Notifications" foot="The sound plays when a friend sends you something. Quiet on Do Not Disturb.">
              <Row k="npos" label="Position">
                <ToastPositionPicker />
              </Row>
              <Row k="sound" label="Sound">
                <Menu label="Notification Sound" value={notifySound} options={NOTIFY_SOUNDS}
                  onPick={(v) => { setNotifySound(v); setNotifySoundState(v); if (v !== 'off') playNotify('message', { sound: v, force: true }); }} />
              </Row>
            </Group>
          </>
        ) : null}

        {!q && cat === 'accounts' ? (
          <>
            <SpotifyGroup theme={theme} setThemeKey={setThemeKey} onPreviewLinkCard={onPreviewLinkCard} onSaved={onSpotifyCredsSaved}
              onKeysStatus={(v) => setConnState((c2) => ({ ...c2, spotify: v }))} />
            <SoloistConnection st={soloist} />
            <SoulseekGroup onStatus={(v) => setConnState((c2) => ({ ...c2, soulseek: v }))} />
            <Group head="Twitch" foot="Viewers request songs in your chat with !sr and a song name or Spotify link. Studio only reads your chat and never posts.">
              <Row k="twitch-on" label="Song Requests" sub={twitchSub}>
                <SetToggle label="Song Requests" on={!!theme.streamerMode} onToggle={() => setThemeKey('streamerMode', !theme.streamerMode)} />
              </Row>
              {theme.streamerMode ? (
                <>
                  <Row k="channel" label="Channel">
                    <input className="st-input" placeholder="yourname" value={theme.twitchChannel || ''}
                      onChange={(e) => setThemeKey('twitchChannel', e.target.value)} spellCheck={false} aria-label="Twitch channel" />
                  </Row>
                  <Row k="who" label="Who Can Request" sub="You and your mods always can">
                    <Menu label="Who Can Request" value={theme.srWho || 'everyone'} onPick={(v) => setThemeKey('srWho', v)}
                      options={[['everyone', 'Everyone'], ['subs', 'Subs and VIPs'], ['mods', 'Mods Only']]} />
                  </Row>
                  <Row k="cooldown" label="Cooldown" sub="Between each viewer’s requests">
                    <Menu label="Cooldown" value={Number(theme.srCooldown ?? 60)} onPick={(v) => setThemeKey('srCooldown', v)}
                      options={[[0, 'None'], [30, '30 Sec'], [60, '1 Min'], [300, '5 Min']]} />
                  </Row>
                  <Row k="blocked" label="Blocked Songs" sub={blocked.length ? `Chat can’t request ${blockedCount(blocked)}` : 'None yet. Block a song from its menu too.'}>
                    <BlockedSongsControl list={blocked} onManage={() => setBlockedOpen(true)} />
                  </Row>
                </>
              ) : null}
            </Group>
            {blockedOpen ? (
              <BlockedSongsManager list={blocked} onChange={onSetSrBlocked} pushToast={pushToast} onClose={() => setBlockedOpen(false)} />
            ) : null}
          </>
        ) : null}

        {!q && cat === 'about' ? (
          <>
            <div className="sth-about">
              <span className="ic">
                <svg width="34" height="34" viewBox="0 0 112 112" aria-hidden="true"><g stroke="currentColor" strokeWidth="11" strokeLinecap="round"><line x1="36" y1="46" x2="36" y2="66" /><line x1="56" y1="32.5" x2="56" y2="79.5" /><line x1="76" y1="55.5" x2="76" y2="70.5" /></g></svg>
              </span>
              <b>Studio</b>
              <span>{upd.current ? `Version ${upd.current}` : ''}</span>
            </div>
            <Group foot="Studio checks for updates every hour. Running setup again keeps your accounts and library.">
              <Row k="updates" label="Updates" sub={updSub}>
                {upd.state === 'ready' || upd.state === 'available' ? (
                  <button type="button" className="st-btn st-btn-primary" onClick={() => { installUpdate(); }}>{upd.state === 'ready' ? 'Restart to Update' : 'Download'}</button>
                ) : (
                  <button type="button" className="st-btn st-btn-outline" disabled={upd.state === 'checking' || upd.state === 'downloading'} onClick={() => { checkForUpdate(); }}>
                    {upd.state === 'checking' ? 'Checking…' : 'Check Now'}
                  </button>
                )}
              </Row>
              <ChangelogRow />
              <Row k="shortcuts" label="Keyboard Shortcuts" sub="Press ? from anywhere">
                <button type="button" className="st-btn st-btn-outline" onClick={openShortcuts}>View…</button>
              </Row>
              {onReplayOnboarding ? (
                <Row k="setup" label="Run Setup Again">
                  <button type="button" className="st-btn st-btn-outline" onClick={onReplayOnboarding}>Start…</button>
                </Row>
              ) : null}
            </Group>
          </>
        ) : null}
        </div>
      </div>
    </div>
  );
}


const SECTIONS = [
  ['look', 'Look'],
  ['playback', 'Playback'],
  ['library', 'Library'],
  ['social', 'Social'],
  ['accounts', 'Accounts'],
  ['about', 'About'],
];

/* [name as shown, section, other words for it, what has to open first, row] */
const SEARCH = [
  ['Theme', 'look', 'dark immerse cover colors custom look background appearance', '', 'theme'],
  ['Fine-Tune', 'look', 'custom colors parts', 'fine', 'fine'],
  ['Now Playing Bar', 'look', 'bar color', 'fine', 'bar'],
  ['Side Panel', 'look', 'queue lyrics panel color', 'fine', 'panel'],
  ['Library Pages', 'look', 'page color background', 'fine', 'pages'],
  ['Album and Playlist Pages', 'look', 'page color', 'fine', 'detail'],
  ['Color Strip on Hover', 'look', 'record color', 'fine', 'strip'],
  ['Accent', 'look', 'color buttons', '', 'accent'],
  ['Font', 'look', 'typeface text my fonts add font', '', 'font'],
  ['Spotify Player', 'playback', 'soloist studio player switch built-in', '', 'player'],
  ['Gapless Playback', 'playback', 'silence crossfade', '', 'gapless'],
  ['Volume Normalization', 'playback', 'loudness volume level quiet loud', '', 'norm'],
  ['Spotify Quality', 'playback', 'lossless soloist bitrate', '', 'quality'],
  ['Autoplay', 'playback', 'soloist queue ends', '', 'autoplay'],
  ['Auto-Follow Artists', 'library', 'follow', '', 'follow'],
  ['Home Page', 'library', 'home hide', '', 'home'],
  ['Album Songs', 'library', 'whole album', '', 'album'],
  ['Auto Sync', 'library', 'spotify playlists sync new songs import resync', '', 'autosync'],
  ['New Release Songs', 'library', 'new releases open below sideways dropdown', '', 'newrel'],
  ['Density', 'library', 'rows compact roomy list', '', 'density'],
  ['Columns', 'library', 'date added plays play counts', '', 'columns'],
  ['Playing Indicator', 'library', 'bars', '', 'indicator'],
  ['Window Layout', 'library', 'compact standard', '', 'window'],
  ['Top Bar', 'library', 'compact hover', 'compact', 'topbar'],
  ['Bar Visualizer', 'library', 'compact visualizer', 'compact', 'viz'],
  ['Colors From the Cover', 'library', 'compact visualizer', 'compact', 'vizcover'],
  ['Playing From', 'library', 'source playlist album bar', '', 'from'],
  ['Clear Library', 'library', 'danger delete', 'danger', 'clear'],
  ['Delete Everything', 'library', 'danger reset', 'danger', 'wipe'],
  ['Rich Presence', 'social', 'discord status', '', 'rp'],
  ['Show on Discord', 'social', 'discord album', 'discord', 'rpd'],
  ['Notification Position', 'social', 'notifications toasts where', '', 'npos'],
  ['Notification Sound', 'social', 'notifications chime sparkle', '', 'sound'],
  ['Spotify', 'accounts', 'sign in sign out account test', '', 'spotify-account'],
  ['Copied Spotify Links', 'accounts', 'link card clipboard', '', 'links'],
  ['Developer Keys', 'accounts', 'spotify client id secret keys', '', 'devkeys'],
  ['Soloist Key', 'accounts', 'soloist key', '', 'soloist-key'],
  ['Soulseek', 'accounts', 'download login', '', 'soulseek-account'],
  ['Twitch Song Requests', 'accounts', 'twitch streamer mode !sr chat', '', 'twitch-on'],
  ['Twitch Channel', 'accounts', 'twitch', 'twitch', 'channel'],
  ['Blocked Songs', 'accounts', 'twitch block', 'twitch', 'blocked'],
  ['Updates', 'about', 'version update', '', 'updates'],
  ['Changelog', 'about', 'what’s new', '', 'changelog'],
  ['Keyboard Shortcuts', 'about', 'keys hotkeys', '', 'shortcuts'],
  ['Run Setup Again', 'about', 'onboarding replay', '', 'setup'],
];

const SET_CSS = `
.sth-set2 .sth-set-rail { width: 210px; flex: 0 0 210px; padding: 14px 10px; gap: 2px; background: rgba(0,0,0,0.16); border-right: 1px solid var(--border); }
.sth-set2 .sth-set-navi { height: auto; padding: 8px 10px; border-radius: 8px; font-size: 13.5px; font-weight: 700; gap: 10px; }
.sth-set2 .sth-set-navi svg { width: 16px; height: 16px; flex: 0 0 16px; stroke-width: 2; }
.sth-set-find { height: 34px; margin: 0 0 10px; padding: 0 10px; border-radius: 8px; box-sizing: border-box; width: 100%;
  background: rgba(var(--st-fg-rgb), 0.06); border: 1px solid var(--border); color: var(--text); font: inherit; font-size: 13px; font-weight: 600; outline: none; }
.sth-set-find::placeholder { color: rgba(var(--st-fg-rgb), 0.42); }
.sth-set-find:focus { border-color: rgba(var(--st-fg-rgb), 0.3); }
.sth-set2 .sth-set-body { padding: 26px 28px 48px; }
.sth-set-col { max-width: 660px; margin: 0 auto; }
.sth-flash { animation: sthFlash 1.6s ease; }
@keyframes sthFlash { 0%, 40% { background: rgba(var(--st-fg-rgb), 0.1); } 100% { background: transparent; } }
.sth-looks { display: flex; flex-wrap: wrap; gap: 18px; padding: 14px 14px 12px; }
.sth-look { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 0; border: 0; background: none; cursor: pointer; font: inherit; color: rgba(var(--st-fg-rgb), 0.62); }
.sth-look .pv { position: relative; display: block; width: 92px; height: 60px; border-radius: 8px; overflow: hidden; box-shadow: 0 0 0 1px rgba(var(--st-fg-rgb), 0.15); transition: box-shadow 140ms; }
.sth-look .pv s { position: absolute; left: 5px; top: 5px; bottom: 17px; width: 24%; border-radius: 3px; background: rgba(0,0,0,0.35); }
.sth-look .pv i { position: absolute; left: 5px; right: 5px; bottom: 5px; height: 8px; border-radius: 2px; background: rgba(255,255,255,0.25); }
.sth-look .nm { font-size: 12px; font-weight: 600; }
.sth-look:hover .pv { box-shadow: 0 0 0 1px rgba(var(--st-fg-rgb), 0.35); }
.sth-look.on { color: var(--st-text, var(--text)); }
.sth-look.on .pv { box-shadow: 0 0 0 2.5px var(--accent, #fff); }
.sth-looks + .sth-pr::before { content: ''; position: absolute; top: 0; left: 14px; right: 0; height: 1px; background: rgba(var(--st-fg-rgb), 0.07); }
.sth-about { display: flex; flex-direction: column; align-items: center; gap: 2px; margin: 8px 0 22px; text-align: center; }
.sth-about .ic { width: 64px; height: 64px; border-radius: 16px; margin-bottom: 8px; display: grid; place-items: center; color: #fff;
  background: linear-gradient(160deg, #2c2c2f, #141416); box-shadow: inset 0 1px 0 rgba(255,255,255,0.08), 0 8px 24px rgba(0,0,0,0.35); }
.sth-about b { font-size: 18px; font-weight: 800; color: var(--st-text, var(--text)); }
.sth-about > span:last-child { font-size: 13px; font-weight: 500; color: rgba(var(--st-fg-rgb), 0.55); }
`;

/* ------------------------------------------------------------------ tour
 * Shown once, right after setup: a small card in the corner walks through
 * each part of Settings, opening it and marking it in the list on the left.
 * Nothing is blocked, so anything can be changed along the way. */

/** About: what came with each version. */
function ChangelogRow() {
  const [shown, setShown] = useState(false);
  const { status: s } = useUpdate();
  return (
    <Row k="changelog" label="Changelog" sub="What changed in each version">
      <button type="button" className="st-btn st-btn-outline" onClick={() => setShown(true)}>View…</button>
      {shown ? <Changelog current={s.current} onClose={() => setShown(false)} /> : null}
    </Row>
  );
}



const TOUR = [
  { cat: 'look', mark: false, title: 'Make Studio Yours',
    body: 'A quick look at each part of Settings. Anything you change saves right away. Leave the tour whenever you like.' },
  { cat: 'look', mark: true, title: 'Look',
    points: [
      ['Theme', 'Cover Colors, Dark, Immerse, or Custom to pick each part'],
      ['Accent', 'the color of buttons, toggles and the progress bar'],
      ['Font', 'the font for the whole app, or add your own'],
    ] },
  { cat: 'playback', mark: true, title: 'Playback',
    points: [
      ['Gapless Playback', 'no silence between songs'],
      ['Volume Normalization', 'loud songs turned down to match the rest'],
    ] },
  { cat: 'library', mark: true, title: 'Library',
    points: [
      ['Auto-Follow Artists', 'artists with more than 5 songs in your library are followed for you'],
      ['Lists', 'row height, the Date Added and Plays columns, and the playing indicator'],
      ['Window', 'Standard or Compact, and where Playing From shows'],
    ] },
  { cat: 'social', mark: true, title: 'Social',
    points: [
      ['Discord', 'show what you’re playing on your profile'],
      ['Notifications', 'where they appear and the sound they make'],
    ] },
  { cat: 'accounts', mark: true, title: 'Accounts',
    points: [
      ['Spotify', 'your sign-in, which plays Spotify songs and fills My Spotify'],
      ['Soulseek', 'optional second source for rarer songs'],
      ['Twitch', 'let viewers request songs with !sr'],
    ] },
  { cat: 'about', mark: true, title: 'About',
    points: [
      ['Updates', 'your version, update checks, the changelog and shortcuts'],
      ['Run Setup Again', 'go through setup again and keep your library'],
    ] },
];

const TOUR_CSS = `
.sth-set-navi.is-tour { box-shadow: 0 0 0 2px rgba(var(--accent-rgb, 255,255,255), 0.85); animation: sthTourPulse 1.6s ease-in-out infinite; }
@keyframes sthTourPulse { 0%, 100% { box-shadow: 0 0 0 2px rgba(var(--accent-rgb, 255,255,255), 0.85); } 50% { box-shadow: 0 0 0 5px rgba(var(--accent-rgb, 255,255,255), 0.25); } }
.sth-tour { position: relative; margin: 0 0 26px; padding: 16px 18px 14px; border-radius: 14px; box-sizing: border-box;
  background: rgba(var(--st-fg-rgb), 0.05); box-shadow: inset 0 0 0 1px rgba(var(--st-fg-rgb), 0.1); animation: sthTourIn .28s cubic-bezier(0.22,1,0.36,1) both; }
@keyframes sthTourIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
.sth-tour-top { display: flex; align-items: center; gap: 4px; margin-bottom: 10px; }
.sth-tour-top i { width: 14px; height: 4px; border-radius: 2px; background: rgba(var(--st-fg-rgb), 0.18); }
.sth-tour-top i.on { width: 22px; background: rgb(var(--accent-rgb, 255,255,255)); }
.sth-tour-top i.done { background: rgba(var(--st-fg-rgb), 0.5); }
.sth-tour-skip { margin-left: auto; border: none; background: none; padding: 0; cursor: pointer; font: inherit; font-size: 12px; font-weight: 600; color: rgba(var(--st-sub-rgb), 0.55); }
.sth-tour-skip:hover { color: var(--st-text); }
.sth-tour b { display: block; font-size: 16px; font-weight: 800; color: var(--st-text); }
.sth-tour p { margin: 5px 0 14px; font-size: 13px; line-height: 1.55; color: rgba(var(--st-text-rgb), 0.72); }
.sth-tour ul { margin: 8px 0 14px; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: 7px 22px; }
.sth-tour li { position: relative; padding-left: 13px; font-size: 12.5px; line-height: 1.45; color: rgba(var(--st-text-rgb), 0.66); }
.sth-tour li::before { content: ''; position: absolute; left: 0; top: 7px; width: 5px; height: 5px; border-radius: 50%; background: rgba(var(--st-fg-rgb), 0.35); }
.sth-tour li strong { color: var(--st-text); font-weight: 700; }
.sth-tour-acts { display: flex; align-items: center; gap: 8px; }
.sth-tour-acts .n { font-size: 12px; font-weight: 600; color: rgba(var(--st-sub-rgb), 0.45); font-variant-numeric: tabular-nums; }
`;

function SettingsTour({ step, setStep, onEnd }) {
  const last = step >= TOUR.length - 1;
  const s = TOUR[step];
  return (
    <div className="sth-tour" role="dialog" aria-label="Settings tour">
      <style>{TOUR_CSS}</style>
      <div className="sth-tour-top">
        {TOUR.map((t, i) => <i key={t.title} className={i === step ? 'on' : i < step ? 'done' : ''} />)}
        <button type="button" className="sth-tour-skip" onClick={() => onEnd?.(false)}>{last ? 'Close' : 'Skip tour'}</button>
      </div>
      <b>{s.title}</b>
      {s.body ? <p>{s.body}</p> : null}
      {s.points ? (
        <ul>{s.points.map(([k, v]) => <li key={k}><strong>{k}</strong>: {v}</li>)}</ul>
      ) : null}
      <div className="sth-tour-acts">
        <span className="n">{step + 1} of {TOUR.length}</span>
        <span style={{ flex: 1 }} />
        {step > 0 ? <button type="button" className="st-btn st-btn-sm st-btn-ghost" onClick={() => setStep(step - 1)}>Back</button> : null}
        {last
          ? <button type="button" className="st-btn st-btn-sm st-btn-primary" onClick={() => onEnd?.(true)}>Start Listening</button>
          : <button type="button" className="st-btn st-btn-sm st-btn-primary" onClick={() => setStep(step + 1)}>{step === 0 ? 'Show me' : 'Next'}</button>}
      </div>
    </div>
  );
}
