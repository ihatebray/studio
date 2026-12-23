import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatTime, formatTotalMs } from '../../lib/mediaUtils.js';
import { coverAt } from '../../lib/coverUrl.js';
import { ExplicitBadge, HiResImg } from '../sharedUI.jsx';
import { PlayPauseIcon, ShuffleIcon } from '../TransportIcons.jsx';
import { PlayingBars, useRowDrag } from './common.jsx';
import { RowPlayButton } from './Library.jsx';
import { RowHeart, TrackRows, isAllCaps } from './RecordPage.jsx';
import ScrollJump from './ScrollJump.jsx';

/* A playlist's page.

   A strip of the covers inside it runs across the top and fades into the
   page. With a cover of its own the picture stands on the left, sharp, over a
   blurred copy of itself. Under that: Play, Shuffle (the player's own switch)
   and the ··· menu, then the songs. Drag a song to move it; its ··· has the
   rest, taking it out included.

   The strip carries the color; the page under it is the app's own dark, your
   Fixed color, or clear over the Immerse field. The strip fades itself out
   rather than fading to a color, so it works over all three. */

const CSS = `
.pp { position: relative; timeline-scope: --pp; flex: 1; min-width: 0; min-height: 0; height: 100%; overflow: hidden; color: #fff; container-type: inline-size; }
.pp-scroll { position: absolute; inset: 0; overflow-y: auto; overflow-x: hidden; scroll-timeline: --pp block; }
.pp button { font: inherit; }
.pp-strip { position: relative; height: 310px; overflow: hidden; }
.pp-strip.is-low { height: 230px; }
/* Behind the scroller, so it runs the full width, under the scrollbar too. It
   follows the scroll on its own (a scroll timeline), without any script. */
.pp-band { position: absolute; top: 0; left: 0; right: 0; height: 310px; overflow: hidden; animation: ppUp linear both; animation-timeline: --pp; animation-range: 0 310px; -webkit-mask-image: linear-gradient(#000 30%, rgba(0,0,0,.52) 62%, transparent 98%); mask-image: linear-gradient(#000 30%, rgba(0,0,0,.52) 62%, transparent 98%); }
.pp-band::after { content: ''; position: absolute; inset: 0; background: linear-gradient(rgba(0,0,0,.08), rgba(0,0,0,.42) 55%, rgba(0,0,0,.6)); }
@keyframes ppUp { to { transform: translateY(-310px); } }
.pp-tiles { display: flex; height: 100%; }
.pp-tiles span { height: 100%; aspect-ratio: 1; flex: none; margin-right: -1px; background: center / cover no-repeat; }
.pp-blur { position: absolute; inset: -60px; background: center 58% / cover no-repeat; filter: blur(34px) saturate(1.25); }
.pp-over { position: absolute; left: 34px; right: 34px; bottom: 26px; display: flex; align-items: flex-end; gap: 28px; }
.pp-cover { width: 216px; aspect-ratio: 1; flex: none; border-radius: 12px; overflow: hidden; box-shadow: 0 18px 46px rgba(0,0,0,.42); }
.pp-cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
.pp-text { flex: 1; min-width: 0; }
.pp-title { margin: 0 0 8px; font-size: clamp(34px, 6cqw, 68px); font-weight: 800; letter-spacing: -.026em; line-height: 1.08; text-shadow: 0 2px 24px rgba(0,0,0,.35);
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; padding-bottom: .06em; overflow-wrap: anywhere; }
.pp-title.is-long { font-size: clamp(28px, 4.2cqw, 48px); }
.pp-desc { margin: 0 0 7px; max-width: 70ch; font-size: 15px; font-weight: 500; line-height: 1.4; color: rgba(255,255,255,.82); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.pp-sub { font-size: 14px; font-weight: 600; color: rgba(255,255,255,.9); font-variant-numeric: tabular-nums; }
.pp-sub button { padding: 0; border: 0; background: none; color: #fff; font-weight: 700; cursor: pointer; text-decoration: underline; text-decoration-color: rgba(255,255,255,.4); text-underline-offset: 3px; }
.pp-sub button:hover { text-decoration-color: #fff; }
.pp-acts { display: flex; align-items: center; gap: 6px; margin-top: 18px; }
/* The play square every cover has, at the page's size. */
.pp-play { width: 48px; height: 48px; margin-right: 8px; flex: none; display: grid; place-items: center; padding: 0; border-radius: 12px; cursor: pointer; color: #fff;
  background: rgba(12,12,14,.58); border: 1px solid rgba(255,255,255,.16); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); transition: background .14s ease, border-color .14s ease; }
.pp-play:hover:not(:disabled) { background: rgba(40,40,44,.72); border-color: rgba(255,255,255,.26); }
.pp-play:disabled { opacity: .5; cursor: default; }
.pp-ib { position: relative; width: 42px; height: 42px; flex: none; display: grid; place-items: center; padding: 0; border: 0; background: none; cursor: pointer; color: rgba(255,255,255,.72); transition: color .14s ease; }
.pp-ib:hover, .pp-ib[aria-expanded="true"] { color: #fff; }
.pp-ib.is-shuffle { color: #8a8a8e; }
.pp-ib.is-shuffle:hover { color: #cfcfd2; }
.pp-ib.is-shuffle.is-on { color: #fff; }
.pp-ib.is-shuffle.is-on::after { content: ''; position: absolute; left: 50%; bottom: 1px; width: 5px; height: 5px; margin-left: -2.5px; border-radius: 50%; background: #fff; animation: sthDot .42s cubic-bezier(.3,1.7,.5,1) both; }
.pp button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
/* Once the buttons have scrolled away: its name and the same buttons, small. */
.pp-bar { position: sticky; top: 0; height: 0; z-index: 5; }
.pp-bar > div { height: 58px; display: flex; align-items: center; gap: 12px; padding: 0 30px; background: rgb(var(--pp-page)); box-shadow: inset 0 -1px 0 rgba(255,255,255,.08); opacity: 0; transform: translateY(-8px); pointer-events: none; visibility: hidden; transition: opacity .18s ease, transform .22s ease, visibility .18s; }
.pp.is-immerse .pp-bar > div { background: rgba(10,10,11,.72); -webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px); }
.pp-bar.is-stuck > div { opacity: 1; transform: none; pointer-events: auto; visibility: visible; }
.pp-bar i { width: 36px; height: 36px; flex: none; border-radius: 6px; background: rgba(255,255,255,.08) center / cover no-repeat; }
.pp-bar b { flex: 1; min-width: 0; font-size: 17px; font-weight: 700; letter-spacing: -.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pp-bar .pp-play { width: 36px; height: 36px; border-radius: 10px; margin-right: 4px; }
.pp-bar .pp-ib { width: 36px; height: 36px; }
.pp-back { position: absolute; z-index: 6; top: 14px; left: 14px; width: 34px; height: 34px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 10px; cursor: pointer; color: #fff; background: rgba(12,12,14,.58); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); }
.pp-back:hover { background: rgba(40,40,44,.72); }
.pp-list { padding: 4px 24px 32px; }
.pp-list .sth-lrow { grid-template-columns: 38px minmax(0,2.2fr) minmax(0,1.3fr) 32px 50px 36px; padding: 0 10px; height: 54px; border-radius: 9px; }
.pp-list .sth-lrow:hover { background: rgba(255,255,255,.05); }
.pp-list .sth-lrow.is-playing { background: rgba(255,255,255,.08); }
.pp-list .sth-lrow-num, .pp-list .sth-lrow-dim { color: rgba(255,255,255,.62); }
.pp-song { display: flex; align-items: center; gap: 12px; min-width: 0; }
.pp-song > span { width: 40px; height: 40px; flex: none; border-radius: 6px; background: rgba(255,255,255,.08) center / cover no-repeat; }
.pp-song > div { min-width: 0; }
.pp-t { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 14.5px; font-weight: 700; }
.pp-t b { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pp-a { margin-top: 2px; font-size: 13px; color: rgba(255,255,255,.62); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pp-new { flex: none; height: 16px; padding: 0 5px; border-radius: 4px; background: rgba(255,255,255,.2); font-size: 10px; font-weight: 700; line-height: 16px; }
.pp-more { width: 36px; height: 36px; display: grid; place-items: center; padding: 0; border: 0; background: none; cursor: pointer; color: rgba(255,255,255,.72); opacity: 0; }
.pp-more:hover { color: #fff; }
.sth-lrow:hover .pp-more, .pp-more:focus-visible { opacity: 1; }
.pp-empty { padding: 26px 10px; font-size: 14px; color: rgba(255,255,255,.62); }
.sth-lrow.is-found { animation: ppFound 1.9s ease-out; }
@keyframes ppFound { from { background: rgba(255,255,255,.24); } }
@container (max-width: 700px) {
  .pp-list { padding-inline: 12px; }
  .pp-list .sth-lrow { grid-template-columns: 32px minmax(0,1fr) 32px 46px 36px; }
  .pp-list .sth-lcol-album { display: none; }
  .pp-over { left: 20px; right: 20px; gap: 18px; }
  .pp-cover { width: 150px; }
}
@media (prefers-reduced-motion: reduce) { .pp-scroll *, .pp-scroll *::after { animation: none !important; transition: none !important; } }
`;

const More = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden><path d="M5 12h.01M12 12h.01M19 12h.01" /></svg>
);

export default function PlaylistPage({
  id, data,                 // { title, description, art, customArt, tracks }
  page = '10, 10, 11',      // the page's color, "r, g, b"
  immerse = false,
  accUI,
  fresh = null,             // Set of track ids Auto Sync just brought in
  onSeen = null,            // they've been shown
  focusId = null,           // a song to go to when it opens
  currentTrack, isPlaying, onPlayTrack, onTogglePlay,
  shuffleOn = false, onToggleShuffle = null,
  playFrom = null, coverFor,
  onToggleFavorite, onMoveSong = null, openRowMenu, openMenu,
  onBack = null,            // Compact has no sidebar to leave by
}) {
  const { tracks } = data;
  const drag = useRowDrag(onMoveSong);
  const scrollRef = useRef(null);

  /* The covers inside it, each once. Three or more make the strip; fewer
     stand in as its cover, as one of your own does. */
  const covers = useMemo(() => {
    const seen = [];
    for (const t of tracks) {
      const a = coverFor(t);
      if (a && !seen.includes(a)) seen.push(a);
      if (seen.length === 12) break;
    }
    return seen;
  }, [tracks, coverFor]);
  const cover = data.customArt ? data.art : covers.length < 3 ? covers[0] || null : null;
  const tiles = cover || !covers.length ? null : Array.from({ length: 12 }, (_, i) => covers[i % covers.length]);

  const ms = useMemo(() => tracks.reduce((n, t) => n + (Number(t.duration) || 0) * 1000, 0), [tracks]);
  const freshHere = useMemo(() => (fresh?.size ? tracks.filter((t) => fresh.has(t.id)).length : 0), [fresh, tracks]);
  // The tags go once you've been here and left.
  const seenRef = useRef(null);
  seenRef.current = freshHere ? onSeen : null;
  useEffect(() => () => seenRef.current?.(id), [id]);

  const playingHere = !!currentTrack && tracks.some((t) => t.id === currentTrack.id);
  const showPause = playingHere && isPlaying;
  const playAt = (i) => onPlayTrack?.(tracks[i], tracks, 'list', playFrom);
  const play = () => {
    if (playingHere && onTogglePlay) { onTogglePlay(); return; }
    // With Shuffle on, starting it is a shuffled start too.
    if (tracks.length) playAt(shuffleOn ? Math.floor(Math.random() * tracks.length) : 0);
  };

  /* Go to a song, wherever it is in the list: long lists only draw the rows
     near the screen, so it's scrolled to by place first, then marked. */
  const goTo = (i) => {
    const sc = scrollRef.current;
    const list = sc?.querySelector('.pp-rows');
    if (!list || i < 0) return;
    const rows = list.querySelectorAll(':scope > .sth-lrow');
    const pitch = rows.length > 1 ? rows[1].offsetTop - rows[0].offsetTop : 54;
    const top = list.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop + i * pitch;
    sc.scrollTo({ top: Math.max(0, top - sc.clientHeight * 0.4), behavior: 'auto' });
    setFound(tracks[i]?.id || null);
  };
  const [found, setFound] = useState(null);
  useEffect(() => {
    if (!found) return undefined;
    const t = setTimeout(() => setFound(null), 2000);
    return () => clearTimeout(t);
  }, [found]);
  useLayoutEffect(() => {
    if (focusId) goTo(tracks.findIndex((t) => t.id === focusId));
  }, [focusId]); // eslint-disable-line react-hooks/exhaustive-deps

  const actsRef = useRef(null);
  const [stuck, setStuck] = useState(false);
  useLayoutEffect(() => {
    const sc = scrollRef.current;
    if (!sc) return undefined;
    const check = () => setStuck(actsRef.current.getBoundingClientRect().bottom < sc.getBoundingClientRect().top + 50);
    check();
    sc.addEventListener('scroll', check, { passive: true });
    return () => sc.removeEventListener('scroll', check);
  }, []);

  const buttons = (small) => {
    const tab = small && !stuck ? -1 : 0;
    return (
      <>
        <button type="button" className="pp-play" disabled={!tracks.length} tabIndex={tab} onClick={play} title={showPause ? 'Pause' : 'Play'} aria-label={`${showPause ? 'Pause' : 'Play'} ${data.title}`}>
          <PlayPauseIcon playing={showPause} size={small ? 15 : 19} />
        </button>
        {onToggleShuffle ? (
          <button type="button" className={`pp-ib is-shuffle${shuffleOn ? ' is-on' : ''}`} tabIndex={tab} onClick={onToggleShuffle} aria-pressed={!!shuffleOn} aria-label="Shuffle" title={shuffleOn ? 'Shuffle On' : 'Shuffle Off'}>
            <ShuffleIcon on={!!shuffleOn} size={small ? 20 : 24} />
          </button>
        ) : null}
        <button type="button" className="pp-ib" tabIndex={tab} title="More" aria-label={`More for ${data.title}`} aria-haspopup="menu"
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu({ x: small ? r.right - 280 : r.left, y: r.bottom + 6 }); }}>
          <More size={small ? 19 : 22} />
        </button>
      </>
    );
  };

  const n = tracks.length;
  const thumb = cover || covers[0];
  return (
    <div className={`pp${immerse ? ' is-immerse' : ''}`} style={{ '--pp-page': page, background: immerse ? 'transparent' : `rgb(${page})` }}>
      <style>{CSS}</style>
      {onBack ? (
        <button type="button" className="pp-back" onClick={onBack} title="Back" aria-label="Back" style={stuck ? { display: 'none' } : undefined}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 6l-6 6 6 6" /></svg>
        </button>
      ) : null}
      {cover || tiles ? (
        <div className="pp-band" aria-hidden>
          {cover
            ? <div className="pp-blur" style={{ backgroundImage: `url("${coverAt(cover, 300)}")` }} />
            : <div className="pp-tiles">{tiles.map((u, i) => <span key={i} style={{ backgroundImage: `url("${coverAt(u, 640)}")` }} />)}</div>}
        </div>
      ) : null}
      <div className="pp-scroll sth-libscroll" ref={scrollRef}>
        <div className={`pp-bar${stuck ? ' is-stuck' : ''}`} aria-hidden={!stuck}>
          <div>
            <i style={thumb ? { backgroundImage: `url("${coverAt(thumb, 120)}")` } : undefined} />
            <b>{data.title}</b>
            <ScrollJump scrollRef={scrollRef} watch={n} size={36} />
            {buttons(true)}
          </div>
        </div>
        <header className={`pp-strip${cover || tiles ? '' : ' is-low'}`}>
          <div className="pp-over">
            {cover ? <div className="pp-cover"><HiResImg src={cover} /></div> : null}
            <div className="pp-text">
              <h1 className={`pp-title${data.title.length > 26 ? ' is-long' : ''}`} style={isAllCaps(data.title) ? { letterSpacing: '-.01em' } : undefined}>{data.title}</h1>
              {data.description ? <p className="pp-desc">{data.description}</p> : null}
              <div className="pp-sub">
                {n} {n === 1 ? 'song' : 'songs'}{ms ? ` · ${formatTotalMs(ms)}` : ''}
                {freshHere ? <> · <button type="button" onClick={() => goTo(tracks.findIndex((t) => fresh.has(t.id)))}>{freshHere} new</button></> : null}
              </div>
              <div className="pp-acts" ref={actsRef}>{buttons(false)}</div>
            </div>
          </div>
        </header>
        <div className="pp-list">
          <TrackRows count={n} className="pp-rows"
            empty={<div className="pp-empty">Nothing in this playlist yet. Add songs from any song’s menu.</div>}
            renderRow={(i) => {
              const t = tracks[i];
              const playing = currentTrack?.id === t.id;
              const art = coverFor(t);
              return (
                <div key={t.id} className={`sth-lrow${playing ? ' is-playing' : ''}${found === t.id ? ' is-found' : ''}${drag.cls(i)}`}
                  {...drag.props(i, t.id)}
                  onDoubleClick={() => playAt(i)} onContextMenu={(e) => openRowMenu(e, t)}>
                  <div className="sth-lrow-n">
                    {playing
                      ? <span style={{ display: 'inline-flex', justifyContent: 'center' }}><PlayingBars acc={accUI} playing={isPlaying} /></span>
                      : <span className="sth-lrow-num">{i + 1}</span>}
                    <RowPlayButton playing={playing} isPlaying={isPlaying} title={t.title} onPlay={() => playAt(i)} onTogglePlay={onTogglePlay} />
                  </div>
                  <div className="pp-song">
                    <span style={art ? { backgroundImage: `url("${coverAt(art, 120)}")` } : undefined} />
                    <div>
                      <div className="pp-t">
                        <b style={playing ? { color: `rgb(${accUI})` } : undefined}>{t.title}</b>
                        {t.explicit ? <ExplicitBadge /> : null}
                        {fresh?.has(t.id) ? <span className="pp-new">NEW</span> : null}
                      </div>
                      <div className="pp-a">{t.artist}</div>
                    </div>
                  </div>
                  <div className="sth-lrow-dim sth-lcol-album">{t.album}</div>
                  <div>{onToggleFavorite ? <RowHeart track={t} color={accUI} onToggle={onToggleFavorite} /> : null}</div>
                  <div className="sth-lrow-dim st-num" style={{ textAlign: 'right' }}>{formatTime(t.duration)}</div>
                  <button type="button" className="pp-more" title="More" aria-label={`More for ${t.title}`} aria-haspopup="menu"
                    onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); openRowMenu(e, t, { x: r.right - 260, y: r.bottom + 4 }); }}>
                    <More size={18} />
                  </button>
                </div>
              );
            }} />
        </div>
      </div>
    </div>
  );
}
