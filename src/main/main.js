// First: picks the data folder (studio-dev for npm start) and takes the one-copy lock.
import { isFirstInstance } from './appIdentity.js';
import { app, BrowserWindow, ipcMain, dialog, protocol, net, shell, nativeImage, session } from 'electron';

// ── Text rendering quality ─────────────────────────────────────────
// Force sub-pixel font rendering so text stays crisp inside
// backdrop-filter or GPU-composited layers. Without this, Chromium
// may fall back to grayscale antialiasing which looks blurry on LCD
// displays, especially on Windows with display scaling.
app.commandLine.appendSwitch('enable-lcd-text', 'true');
app.commandLine.appendSwitch('enable-gpu-rasterization');

// Squirrel.Windows install/update/uninstall hooks. When Squirrel runs
// any of these lifecycle events (install, first-run, update, uninstall),
// it spawns the app with a special arg like --squirrel-firstrun or
// --squirrel-updated. If we don't quit immediately on these events,
// the spawned instance hangs around and a SECOND copy of the app gets
// launched after the update — which is the "new instance opens by
// itself after the download finishes" bug.
//
// `electron-squirrel-startup` handles all four lifecycle events
// (--squirrel-install, --squirrel-updated, --squirrel-uninstall,
// --squirrel-obsolete) by creating/removing shortcuts and quitting
// the spawned process. This MUST be the first thing in main.js, before
// any IPC handlers or window code — if we don't return early, we'll
// double-launch on every install/update.
//
// In dev (`npm start`) it always returns false so this is a no-op.
// eslint-disable-next-line global-require
if (require('electron-squirrel-startup')) {
  app.quit();
  // Returning here at the top level only works under CJS bundling.
  // For ESM-style imports we explicitly skip the rest by checking
  // app.isQuitting later in createWindow if needed, but app.quit()
  // fires before anything else gets a chance to run.
}

import path from 'path';
import fs from 'fs';
import { registerPlaylistWindows } from './playlistWindows.js';
import { ensureLibraryOpen, loadAllTracks, loadAlbumCovers, setAlbumCover, loadArtistHeaders, setArtistHeader, clearArtistHeader, loadArtistImageCache, setArtistImageCache, loadCoverColours, setCoverColour, setAlbumCoversBulk, upsertTracks, removeTracksByIds, clearAllLibraryData, updateTrackMetadata, updateAlbumMetadata, loadAllPlaylists, loadPlaylistSync, savePlaylistSync, loadPlaylistTrackIds, createPlaylist, updatePlaylist, deletePlaylist, renamePlaylist, removeTrackFromPlaylist, reorderPlaylistTracks, addTracksToPlaylist, removeTracksFromPlaylist, closeLibraryDb, isPlaybackPathAllowed, loadCachedLyrics, saveCachedLyrics, deleteCachedLyrics, setTrackFavorite, recordTrackPlay, loadPlayEvents, getStatsHealth, getLibraryOverview, clearAllStats, loadFollowedArtistOverrides, addFollowedArtist, excludeFollowedArtist, clearFollowedArtistOverride, setItunesArtistIdForArtist, loadCachedReleases, upsertArtistReleases } from './libraryDb.js';
import { analyzeSamples, themeFromAnalysis } from '../lib/coverTheme.js';
import { analyseCover } from '../lib/coverColour.js';
import { spotifyCredentialsConfigured, saveSpotifyCredentials, spotifySearchTracks, spotifySearchAlbums, spotifyGetAlbumTracks, spotifyGetTrack, spotifyGetArtist, getSpotifyAccessToken, buildAuthorizeUrl, generatePkcePair, generateOAuthState, exchangeAuthCode, loadUserToken, clearUserToken, hasUserToken, getValidUserToken, SPOTIFY_OAUTH_PORT, spotifyArtistByName, spotifySearchArtists, spotifyArtistTopTracks, spotifyArtistAlbums } from './spotifyClient.js';
import {
  itunesSearchTracks,
  itunesSongsForCover,
  itunesSearchAlbums,
  itunesSearchArtists,
  itunesGetAlbumTracks,
  itunesGetArtistAlbums,
  itunesGetArtistTopTracks,
  itunesCrossCheck,
  itunesSearchArtist,
  itunesAudioCacheSnapshot,
  itunesCacheChangeCount,
  itunesAudioCacheRestore,
  itunesPortraitSnapshot,
  itunesPortraitRestore,
  itunesGetArtistPortrait,
  itunesResponseCacheSnapshot,
  itunesResponseCacheRestore,
  ITUNES_ID_PREFIX,
} from './itunesClient.js';
import http from 'http';
import { downloadYoutubeAudioById, searchCandidatesForPicker } from './ytdlpImport.js';
import { saveSoulseekCredentials, soulseekCredentialsConfigured, soulseekStatus, soulseekTestConnection, soulseekDisconnect, soulseekSearch, soulseekDownload, soulseekCancelDownload, soulseekSearchLive, soulseekCancelLiveSearch, soulseekBrowseFolder } from './soulseekClient.js';
import { resolveCoverFilePath, colorFilePath, mimeForCoverPath, storeCoverFromDataUri, mirroredFrom } from './coverArtStore.js';
import * as discordPresence from './discordPresence.js';
import { fetchGeniusCredits } from './geniusCredits.js';
import { registerSoloistIpc } from './soloist.js';
import { registerSpotifyPlayerIpc, prepareForReload, helperSearch, helperAlbum, helperArtist, helperDiscography, helperPathfinder, helperLyrics, helperIsCurrent } from './spotifyPlayer.js';
import { likedTracks, playlistTracks, registerSpotifyFeedIpc } from './spotifyFeed.js';
import { LIKED, createPlaylistSync } from './playlistSync.js';
import { registerSpotifyLinkIpc } from './spotifyLinks.js';
import { registerFollowsIpc } from './follows.js';
import { registerCountdownsIpc, releaseMomentFor, onCountdownRelease } from './countdowns.js';
import { hasPlaceholderTitles } from '../lib/placeholderTitles.js';
import { registerListeningIpc } from './listening.js';
import { registerAccountIpc, artFor as accountArt } from './account.js';
import { registerLoudnessIpc } from './loudness.js';
import { playablePath } from './convertAudio.js';
import { notice } from './notices.js';
import { initUpdater } from './updater.js';
import { SPOTIFY_PATH_PREFIX, saveSpotifyTrack, saveSpotifyRows, isStreamedPath, repairStreamedRows, retryPlaceholderRows, refetchMetadata } from './spotifyLibrary.js';
import {
  registerSpotifyPartnerIpc, partnerState, albumTracks as partnerAlbumTracks, searchCatalogue as partnerSearch,
  searchFast as partnerSearchFast, artistTopTracksFast, artistAlbumsFast, artistInfoFast, setDiscographySource, setPathfinderSource,
  libraryItems, playlistStamp, playlistDates,
} from './spotifyPartner.js';
import { BoundedMap } from '../lib/boundedMap.js';

// Artist pages' discography: the helper's session, not the Web API.
setDiscographySource(helperDiscography);
// Every Pathfinder query (home feed, artist overviews, library): the helper's
// session and tokens, as Sonora sends them.
setPathfinderSource(helperPathfinder);

/* Search fallback chain: Client ID → signed-in Spotify account → iTunes.
   The account has its own rate-limit bucket, so when the Client ID is
   limited it usually still answers with real Spotify results (and IDs the
   artist page and tracklists can use); iTunes stays the floor. Returns null
   when the account isn't connected or can't answer, so callers fall through. */
/* First stop for search when the account is connected: the web player's own
   search (Pathfinder), one request for all three result kinds, shared by
   the three searches InstantSearch sends per query. The routes below it
   (Client ID, public Web API) are the ones with small rate budgets. */
/* Search through the playback helper's librespot session, as Sonora does
   (studio-spotify/src/search.rs): the search context plus one batched
   metadata read, on the client's own endpoints rather than any Web API
   quota. The three searches per query share one helper call. */
const helperSearches = new BoundedMap(200); // lowercased query → { at, promise }
async function viaHelper(kind, q) {
  if (!partnerState().connected) return null;
  const key = String(q || '').trim().toLowerCase();
  let hit = helperSearches.get(key);
  if (!hit || Date.now() - hit.at > 10 * 60 * 1000) {
    hit = { at: Date.now(), promise: helperSearch(q) };
    helperSearches.set(key, hit);
    hit.promise.catch(() => helperSearches.delete(key));
    if (helperSearches.size > 300) helperSearches.delete(helperSearches.keys().next().value);
  }
  try {
    const rows = (await hit.promise)?.[kind];
    return Array.isArray(rows) && rows.length ? rows : null;
  } catch (e) {
    const why = String(e?.message || e);
    console.warn(`[search:${kind}] helper route failed:`, why);
    notice({
      key: 'helper-search', kind: 'info', source: 'Search',
      title: 'Search is using a slower route',
      detail: /signed in/i.test(why)
        ? 'Spotify search normally runs through the playback helper, which isn’t signed in yet, so results came from Spotify’s Web API or Apple Music. Sign in under Settings → Connections if this keeps happening.'
        : `Spotify search normally runs through the playback helper, which couldn’t answer (${why}), so results came from Spotify’s Web API or Apple Music. Those routes have tighter rate limits.`,
      repeatAfterMs: 15 * 60 * 1000,
    });
    return null;
  }
}

/* An artist's releases and top songs come back from the helper together; the
   search panel asks for both at once, so they share one request. */
const helperArtists = new BoundedMap(300); // id → { at, promise }
function helperArtistCached(id) {
  let hit = helperArtists.get(id);
  if (!hit || Date.now() - hit.at > 60 * 60 * 1000) {
    hit = { at: Date.now(), promise: helperArtist(id) };
    helperArtists.set(id, hit);
    hit.promise.catch(() => helperArtists.delete(id));
    if (helperArtists.size > 200) helperArtists.delete(helperArtists.keys().next().value);
  }
  return hit.promise;
}

/* When the web player has no search query to find (the scan comes up
   empty), stop trying for an hour and say so once, not on every keystroke. */
let pathfinderSearchOffUntil = 0;
async function viaPathfinder(kind, q) {
  if (!partnerState().connected || Date.now() < pathfinderSearchOffUntil) return null;
  try {
    const rows = await partnerSearchFast(kind, q);
    return Array.isArray(rows) && rows.length ? rows : null;
  } catch (e) {
    if (e?.step === 'hash') {
      pathfinderSearchOffUntil = Date.now() + 60 * 60 * 1000;
      console.info('[search] the web player search query isn’t available; using the helper and the Web API for an hour');
    } else {
      console.warn(`[search:${kind}] web player route failed:`, e?.message || e);
    }
    return null;
  }
}

async function viaAccount(kind, q) {
  if (!partnerState().connected) return null;
  try {
    const rows = await partnerSearch(kind, q);
    return Array.isArray(rows) && rows.length ? rows : null;
  } catch (e) {
    console.warn(`[search:${kind}] account route failed:`, e?.message || e);
    return null;
  }
}

/* Full Spotify account (artist pages with play counts, your Spotify library).
   Separate from the Client ID / Secret flow above, which keeps powering search
   and metadata whether or not this is connected. */
registerSpotifyPartnerIpc(ipcMain);
/* Spotify playback: the studio-spotify helper (librespot). Started on first
   use, signed in with the account above. */
registerSpotifyPlayerIpc(ipcMain);
registerSoloistIpc(ipcMain);
registerSpotifyFeedIpc(ipcMain);
registerSpotifyLinkIpc(ipcMain);
registerFollowsIpc(ipcMain);
registerCountdownsIpc(ipcMain);
registerListeningIpc(ipcMain);
registerAccountIpc(ipcMain);
registerLoudnessIpc(ipcMain);

/* Save: Get's replacement. Adds the track to the library as a streamed row
   (spotify:track:<id>, played by the helper) and hearts it on Spotify.
   Nothing is downloaded. */
/* Setup's playlist import: a batch of Spotify rows saved as streamed songs
   in one go, then every window told the library changed. */
ipcMain.handle('library:saveSpotifyMany', async (_e, metas) => {
  try {
    const res = await saveSpotifyRows(Array.isArray(metas) ? metas : []);
    if (res?.ok && res.tracks?.length) {
      for (const w of BrowserWindow.getAllWindows()) {
        try { w.webContents.send('library:changed', { reason: 'save', count: res.tracks.length }); } catch { /* closing */ }
      }
    }
    return res;
  } catch (e) { return { ok: false, error: String(e?.message || e), tracks: [], failed: [] }; }
});

ipcMain.handle('library:saveSpotify', async (_e, meta) => {
  try {
    const res = await saveSpotifyTrack(meta);
    const title = res?.track?.title || meta?.title || 'The song';
    // Saved while every metadata source was refusing: try again shortly.
    if (res?.ok && (res.track?.album === 'Unknown Album' || !res.track?.coverArt || !(res.track?.duration > 0))) {
      scheduleMetadataRepair(60_000);
      notice({
        key: 'save-incomplete', kind: 'warning', source: 'Save',
        title: `Saved “${title}” without its album details`,
        detail: 'Spotify and Apple Music both refused the lookup, so it went into your library with a missing album, cover or length. Studio fills those in by itself within a few minutes once Spotify answers again.',
        repeatAfterMs: 2 * 60 * 1000,
      });
    } else if (res?.ok && res.fromItunes) {
      notice({
        key: 'save-itunes', kind: 'info', source: 'Save',
        title: `Saved “${title}” with Apple Music details`,
        detail: 'Spotify didn’t answer the details lookup (usually a rate limit), so its album and cover came from Apple Music. They can differ slightly from Spotify’s; use Refetch metadata on the song to redo them later.',
        repeatAfterMs: 5 * 60 * 1000,
      });
    }
    return res;
  } catch (e) { return { ok: false, error: String(e?.message || e), noPicker: true }; }
});

/* Saved tracks missing an album, cover or length get looked up again in the
   background (spotifyLibrary.repairStreamedRows): shortly after launch, every
   15 minutes, and a minute after a Save that came out short. The renderer
   reloads the library when anything was filled in. */
let repairTimer = null;
function scheduleMetadataRepair(delayMs) {
  clearTimeout(repairTimer);
  repairTimer = setTimeout(async () => {
    repairTimer = null;
    await repairStreamedRows({
      onFixed: (n) => {
        for (const w of BrowserWindow.getAllWindows()) {
          try { w.webContents.send('library:changed', { reason: 'metadata', count: n }); } catch { /* closing */ }
        }
      },
    });
  }, delayMs);
  if (typeof repairTimer.unref === 'function') repairTimer.unref();
}
app.whenReady().then(() => {
  scheduleMetadataRepair(20_000);
  const every = setInterval(() => { if (!repairTimer) scheduleMetadataRepair(0); }, 15 * 60_000);
  if (typeof every.unref === 'function') every.unref();
  /* The moment a followed artist's album comes out, songs saved from it
     while it counted down (as Spotify's "Track 1", "Track 2"…) are looked up
     and renamed. Once more two minutes later, only for any Spotify hadn't
     filled in yet. Nothing runs between releases. */
  onCountdownRelease(() => {
    retryPlaceholderRows();
    scheduleMetadataRepair(0);
    const again = setTimeout(() => { retryPlaceholderRows(); if (!repairTimer) scheduleMetadataRepair(0); }, 2 * 60_000);
    if (typeof again.unref === 'function') again.unref();
  });
});

/* Metadata editor → Refetch: fresh catalogue details as pending edits. */
ipcMain.handle('library:refetchTrackMetadata', async (_e, trackId) => {
  try {
    const track = (await loadAllTracks()).find((t) => t.id === trackId);
    return await refetchMetadata(track);
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'studio-media',
    privileges: {
      standard: true,
      secure: true,
      stream: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
  {
    scheme: 'studio-cover',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

const AUDIO_EXT = new Set(['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.wma', '.opus', '.webm']);

const MIME_TYPES = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac',
  '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.wma': 'audio/x-ms-wma', '.opus': 'audio/opus', '.webm': 'audio/webm',
};

async function handleStudioMediaRequest(request) {
  await ensureLibraryOpen();

  let u;
  try {
    u = new URL(request.url);
  } catch {
    return new Response('Bad URL', { status: 400 });
  }

  const encoded = u.searchParams.get('path');
  if (!encoded) return new Response('Missing path', { status: 400 });

  let filePath;
  try {
    filePath = decodeURIComponent(encoded);
  } catch {
    return new Response('Bad encoding', { status: 400 });
  }

  filePath = path.normalize(filePath);
  if (!path.isAbsolute(filePath)) return new Response('Path not absolute', { status: 400 });

  if (!isPlaybackPathAllowed(filePath)) {
    return new Response('Not in library', { status: 403 });
  }

  const ext = path.extname(filePath).toLowerCase();
  if (!AUDIO_EXT.has(ext)) return new Response('Unsupported extension', { status: 403 });

  /* Everything here is async. These reads used to be synchronous, on the
     main process, so every song start and every cover blocked it (and with
     it every IPC call) for as long as the disk took. */
  let stat;
  try {
    stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) return new Response('Not a file', { status: 404 });
  } catch {
    return new Response('Not found', { status: 404 });
  }

  const fileSize = stat.size;
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const rangeHeader = request.headers.get('range');

  // Handle Range requests for seeking support
  if (rangeHeader) {
    const match = rangeHeader.match(/bytes=(\d+)-(\d*)/);
    if (match) {
      const start = parseInt(match[1], 10);
      /* The whole range asked for. Answering a shorter piece than asked
         plays fine in a browser, but through this custom scheme Electron's
         player took the short answer for the end of the file and moved on to
         the next song partway through. */
      if (!(start >= 0) || start >= fileSize) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${fileSize}` } });
      }
      const asked = match[2] ? parseInt(match[2], 10) : fileSize - 1;
      const end = Math.min(asked, fileSize - 1);
      const chunkSize = end - start + 1;

      const buf = Buffer.alloc(chunkSize);
      const fh = await fs.promises.open(filePath, 'r');
      try {
        await fh.read(buf, 0, chunkSize, start);
      } finally {
        await fh.close();
      }

      return new Response(buf, {
        status: 206,
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(chunkSize),
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
        },
      });
    }
  }

  // Full file response with Accept-Ranges so the browser knows it can seek
  const buf = await fs.promises.readFile(filePath);
  return new Response(buf, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(fileSize),
      'Accept-Ranges': 'bytes',
    },
  });
}

/** Serve cover-art images from the userData cover-cache folder. */
async function handleStudioCoverRequest(request) {
  // `?for=color`: the copy colors are read from (coverArtStore.colorFilePath).
  const filePath = /[?&]for=color\b/.test(request.url) ? await colorFilePath(request.url) : resolveCoverFilePath(request.url);
  if (!filePath) return new Response('Bad cover URL', { status: 400 });
  /* Async: opening the album grid asks for hundreds of covers at once, and
     reading them synchronously stalled the main process until all were in. */
  let buf;
  try {
    buf = await fs.promises.readFile(filePath);
  } catch {
    return new Response('Not found', { status: 404 });
  }
  return new Response(buf, {
    status: 200,
    headers: {
      'Content-Type': mimeForCoverPath(filePath),
      // The bytes actually read: a cover upgraded in place can change size.
      'Content-Length': String(buf.length),
      'Cache-Control': 'public, max-age=31536000, immutable',
      /* The scheme is registered corsEnabled, so Chromium runs a CORS check on
         it — and without this header the check FAILS. Displaying an <img> or a
         CSS background doesn't care, so covers looked fine; anything reading
         pixels does, because that needs crossOrigin="anonymous". So sampling a
         user-uploaded artist image errored out and fell back to the neutral
         grey theme, and only uploaded images were affected. */
      'Access-Control-Allow-Origin': '*',
    },
  });
}

let mainWindow;

/** Vite+Forge emits preload next to main (`.vite/build/preload.js`); older templates used `../preload/preload.js`. */
function resolvePreloadPath() {
  const sibling = path.join(__dirname, 'preload.js');
  const legacy = path.join(__dirname, '..', 'preload', 'preload.js');
  if (fs.existsSync(sibling)) return sibling;
  if (fs.existsSync(legacy)) return legacy;
  return sibling;
}

// Resolve the icon from the project root so it works both in dev
// (npm start / electron-forge dev) and in a packaged build.
// macOS prefers .icns, Windows .ico — both fall back to .png gracefully.
function appIconPath() {
  return (() => {
    const fs = require('fs');
    const names =
      process.platform === 'darwin' ? ['icon.icns', 'icon.png']
      : process.platform === 'win32' ? ['icon.ico', 'icon.png']
      : ['icon.png'];
    const roots = [
      path.join(app.getAppPath(), 'src', 'assets'),   // npm start (dev)
      path.join(__dirname, 'assets'),                 // bundled next to main.js
      process.resourcesPath ? path.join(process.resourcesPath, 'assets') : '',
      process.resourcesPath || '',                    // packaged extraResource
    ];
    for (const root of roots) {
      if (!root) continue;
      for (const name of names) {
        const p = path.join(root, name);
        if (fs.existsSync(p)) return p;
      }
    }
    return null; // fall back to the executable's own icon
  })();
}

/** What every Studio window shares: the icon and how its page runs. */
function sharedWindowOptions() {
  const iconPath = appIconPath();
  return {
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: resolvePreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      // On by default: loads dictionaries and checks every text field. A
      // music player's search box doesn't need it.
      spellcheck: false,
      /* FaceDetector, which the Poster layout uses to keep a face in the part
         of a cover it shows (coverFocus.js). It works where the system offers
         face detection (Windows and macOS) and is simply absent elsewhere. */
      enableBlinkFeatures: 'ShapeDetection',
    },
  };
}

/** Loads the app's page into a window, with `query` on its URL. */
function loadPage(win, query = null) {
  const qs = query ? new URLSearchParams(query).toString() : '';
  // MAIN_WINDOW_VITE_DEV_SERVER_URL is set by electron-forge vite plugin
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) win.loadURL(qs ? `${MAIN_WINDOW_VITE_DEV_SERVER_URL}?${qs}` : MAIN_WINDOW_VITE_DEV_SERVER_URL);
  else win.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`), query ? { query } : undefined);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    title: 'studio',
    width: 1400,
    height: 776,
    minWidth: 1000,
    minHeight: 600,
    frame: false,
    backgroundColor: '#000000',
    ...sharedWindowOptions(),
  });

  // Leaving the window, and every half minute, settings go to disk.
  mainWindow.on('blur', flushStorage);
  const flushTimer = setInterval(flushStorage, 30_000);
  mainWindow.on('closed', () => clearInterval(flushTimer));
  // Popped-out playlists play from this window, so they go with it.
  mainWindow.on('close', closePlaylistWindows);

  const pushMaximized = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('window:maximized', mainWindow.isMaximized());
  };
  mainWindow.on('maximize', pushMaximized);
  mainWindow.on('unmaximize', pushMaximized);

  loadPage(mainWindow);
  // Auto-open devtools in dev mode, undocked to the right so the app
  // window keeps its layout.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) mainWindow.webContents.openDevTools({ mode: 'detach' });

  // Explicit F12 / Ctrl+Shift+I / Cmd+Option+I handler as a safety net. Some
  // Electron builds drop the default menu (which normally provides these),
  // so we re-bind them via webContents.on('before-input-event').
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const k = (input.key || '').toLowerCase();
    const mod = input.control || input.meta;
    if (k === 'f12' || (mod && input.shift && k === 'i')) {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    } else if (mod && k === 'r') {
      // Same as the reload button: Ctrl+R reloads what changed,
      // Ctrl+Shift+R restarts the whole app.
      event.preventDefault();
      reloadApp(mainWindow.webContents, { full: input.shift });
    }
  });
}

/* =========================================================================
 *  Reload / restart (the button beside Settings, Ctrl+R, Ctrl+Shift+R)
 *
 *  Does the least that picks up what changed:
 *    - only the screens changed → reload the window (Vite serves the new
 *      code), restarting the Spotify helper too if its binary was rebuilt;
 *    - the main process or preload was rebuilt (under `npm start` Forge
 *      rebuilds them on save but keeps running the old ones) → restart the
 *      whole app. `full` forces that.
 * ========================================================================= */
const fileMtime = (p) => { try { return fs.statSync(p).mtimeMs; } catch { return 0; } };
const bootMtimes = { main: fileMtime(__filename), preload: fileMtime(resolvePreloadPath()) };
let restarting = false;

function mainProcessRebuilt() {
  return fileMtime(__filename) > bootMtimes.main || fileMtime(resolvePreloadPath()) > bootMtimes.preload;
}

function restartApp() {
  if (restarting) return;
  restarting = true;
  const trigger = process.env.STUDIO_RESTART_FILE;
  if (!app.isPackaged && trigger) {
    /* Under `npm start`: ask Forge to restart us, as typing "rs" in its
       terminal does (vite.main.config.mjs watches this file). Relaunching
       ourselves would end Forge, and the dev server with it. Forge stops
       the old process with SIGTERM, which skips the quit events, so they
       run here first: the library database is saved, the helper stopped. */
    const noop = { preventDefault() {} };
    flushStorage();
    app.emit('before-quit', noop);
    app.emit('will-quit', noop);
    try {
      fs.writeFileSync(trigger, String(Date.now()));
      return;
    } catch (e) {
      console.warn('[reload] could not ask Forge to restart:', String(e?.message || e));
    }
  }
  flushStorage();
  app.relaunch();
  app.exit(0);
}

function reloadApp(contents, { full = false } = {}) {
  if (full || mainProcessRebuilt()) {
    restartApp();
    return { mode: 'restart' };
  }
  const helper = prepareForReload();
  contents.reloadIgnoringCache();
  return { mode: 'reload', helper };
}

ipcMain.handle('app:reload', (e, opts) => reloadApp(e.sender, opts || {}));

/* One Studio at a time (appIdentity.js): a second launch hands over to the
   window that's already open and quits, rather than running on a blank,
   throwaway copy of the settings. */
if (!isFirstInstance) {
  console.log('[studio] already running; bringing that window forward instead.');
  app.quit();
}
app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

/* Settings are written to disk by Chromium when it gets round to it; ask
   for it now at the moments that matter, so a quit or crash can't take the
   last changes with it. */
function flushStorage() {
  try { session.defaultSession?.flushStorageData(); } catch { /* ignore */ }
}

/* A copy of the window's settings (everything under studio:) in a plain
   file beside it. The window's own storage can come back empty after an
   update: the installer closing Studio while that storage was being written
   leaves it damaged, and Chromium wipes it on the next start, which showed
   setup again and lost every setting. The preload restores from this copy
   when that happens, before the page reads anything (see preload.js). */
const settingsBackupFile = () => path.join(app.getPath('userData'), 'settings-backup.json');
ipcMain.on('settings:loadBackup', (e) => {
  try { e.returnValue = JSON.parse(fs.readFileSync(settingsBackupFile(), 'utf8')); } catch { e.returnValue = null; }
});
ipcMain.on('settings:saveBackup', (_e, text) => {
  if (typeof text !== 'string' || text.length > 16 * 1024 * 1024) return;
  try { JSON.parse(text); } catch { return; }
  const file = settingsBackupFile();
  try {
    fs.writeFileSync(`${file}.tmp`, text);
    fs.renameSync(`${file}.tmp`, file);
  } catch (err) { console.warn('[settings] couldn’t save the backup:', String(err?.message || err)); }
});

app.whenReady().then(async () => {
  if (!isFirstInstance) return;
  protocol.handle('studio-media', handleStudioMediaRequest);
  protocol.handle('studio-cover', handleStudioCoverRequest);
  /* Open the library and the window side by side: the window spends its
     first moments loading the interface, which no longer waits on reading
     the database first. Every library call awaits the open itself. */
  ensureLibraryOpen().catch((e) => console.error('library db init failed', e));
  createWindow();

  // Updates from GitHub Releases (updater.js). Only checks in a packaged
  // build, and never holds up the launch.
  initUpdater();
});

app.on('before-quit', () => {
  flushStorage();
  closeLibraryDb();
  // Cleanly tear down the Discord presence connection. Without this,
  // Discord may take ~30s to notice the app went away and the stale
  // "Listening to Immerse" status would linger on the user's profile.
  discordPresence.disconnect().catch(() => { /* ignore */ });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

/**
 * True if an error from a Spotify call looks like a rate-limit (429).
 * Spotify's Dev-Mode rate-limit windows can last hours, so when we see
 * this we stop hitting Spotify and fall back to iTunes.
 */
function isRateLimitError(e) {
  const msg = String(e?.message || e || '');
  return msg.includes('429') || /rate.?limit/i.test(msg);
}

/**
 * Tell the renderer we've switched off Spotify. The UI shows a toast so
 * the user understands why search or metadata is coming from a different
 * source. `provider` is 'itunes'; `reason` is 'ratelimit',
 * 'nocreds' or 'spotifyerror'.
 *
 * We debounce this so a burst of fallbacks (e.g. importing 30 playlist
 * tracks while Spotify is rate-limited) only notifies once per minute
 * rather than 30 times.
 */
/* Search or song details came from Apple Music (iTunes) instead of Spotify.
   One notice per reason, at most every 15 minutes (a bulk import can fall
   back hundreds of times). */
function emitFallbackNotice(provider, reason) {
  const detail = {
    nocreds: 'No Spotify Client ID is set in Settings, and your signed-in account couldn’t answer, so results and song details came from Apple Music. They can differ slightly from Spotify’s.',
    ratelimit: 'Spotify is rate-limiting lookups right now, so results and song details came from Apple Music instead. They can differ slightly from Spotify’s; Studio goes back to Spotify once the limit clears.',
  }[reason] || 'Spotify didn’t answer a lookup, so results and song details came from Apple Music instead. If this keeps happening, check Settings → Connections.';
  notice({
    key: `fallback-${provider}-${reason}`, kind: 'info', source: 'Metadata',
    title: reason === 'ratelimit' ? 'Using Apple Music while Spotify is rate-limited' : 'Using Apple Music for song details',
    detail,
    repeatAfterMs: 15 * 60 * 1000,
  });
}

/**
 * Provider-agnostic track cross-check used by all import/download paths.
 *
 * The chain, in order of metadata quality:
 *   1. Spotify — richest, but a client-credentials app runs out of
 *                rate-limit headroom fast.
 *   2. iTunes  — no auth, ~20 req/min, real catalogue API: full
 *                release dates, track/disc numbers, genres, 600px art.
 *
 * `target` = { title, artist, album?, durationMs? }. Pass the file's real
 * decoded duration as durationMs whenever available — it's the strongest
 * matching signal at every tier, separating the studio cut from the
 * live/remix/edit versions sharing a title.
 *
 * Returns a track-shaped object or null if no provider had a confident
 * match. Null is a fine outcome: wrong tags are worse than no tags.
 */
async function crossCheckMetadata(target) {
  const title = String(target?.title || '').trim();
  if (!title) return null;

  // --- Tier 1: Spotify, when creds exist. ---
  if (spotifyCredentialsConfigured()) {
    try {
      const cand = await spotifyCrossCheck(target);
      if (cand) return cand;
      // No Spotify match — fall through for a second opinion.
    } catch (e) {
      // Any Spotify error (rate-limit, bad credentials, network) → notify
      // and fall through. Rate-limit gets a more specific toast reason.
      emitFallbackNotice('itunes', isRateLimitError(e) ? 'ratelimit' : 'spotifyerror');
    }
  } else {
    emitFallbackNotice('itunes', 'nocreds');
  }

  // --- Tier 2: iTunes. ---
  try {
    return await itunesCrossCheck(target);
  } catch {
    return null;
  }
}

ipcMain.handle('app:getVersion', () => app.getVersion());

/* What's new: which version's notes were last shown, in
   userData/last-whats-new.json. The notes themselves are src/changelog.js. */
function lastWhatsNewPath() {
  return path.join(app.getPath('userData'), 'last-whats-new.json');
}

ipcMain.handle('whatsnew:getLastSeen', () => {
  try {
    const raw = fs.readFileSync(lastWhatsNewPath(), 'utf8');
    const j = JSON.parse(raw);
    return { ok: true, version: String(j?.version || '') };
  } catch {
    // First launch ever, or file deleted — return empty.
    return { ok: true, version: '' };
  }
});

ipcMain.handle('whatsnew:setLastSeen', (_e, version) => {
  try {
    fs.mkdirSync(path.dirname(lastWhatsNewPath()), { recursive: true });
    fs.writeFileSync(
      lastWhatsNewPath(),
      JSON.stringify({ version: String(version || '') }),
      'utf8',
    );
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});

function newTrackId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Load Spotify CDN artwork into a data URL for library storage (same as embedded ID3 art). */
async function fetchSpotifyCoverAsDataUrl(imageUrl) {
  if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) return null;
  const res = await fetch(imageUrl);
  if (!res.ok) return null;
  const ct = res.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg';
  if (!ct.startsWith('image/')) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 1_500_000) return null;
  return `data:${ct};base64,${buf.toString('base64')}`;
}

/**
 * Try to extract a year from a filename. Looks for 4-digit years inside
 * parentheses or brackets — a common pattern for music releases:
 *   "Song (2018).mp3", "Album [2007] - Track 01.mp3"
 * Anywhere in the filename. Returns the first valid year (1900-2099)
 * or null.
 */
function yearFromFilename(filename) {
  if (typeof filename !== 'string') return null;
  // Look for 4 digits inside (parens) or [brackets]
  const m = filename.match(/[\(\[](\d{4})[\)\]]/);
  if (m) {
    const y = Number(m[1]);
    if (y >= 1900 && y <= 2099) return y;
  }
  // Stand-alone 4 digits surrounded by separators (e.g. "Album - 2007 -")
  const m2 = filename.match(/(?:^|[^\d])(\d{4})(?:[^\d]|$)/);
  if (m2) {
    const y = Number(m2[1]);
    if (y >= 1900 && y <= 2099) return y;
  }
  return null;
}

/**
 * Try to extract a track number from a filename. Common patterns:
 *   "01 - Title.mp3"   →  1
 *   "01. Title.mp3"    →  1
 *   "1-01 Title.mp3"   →  1   (the "01" after the disc number)
 *   "Track 5.mp3"      →  5
 * Returns null if no plausible track number can be parsed.
 */
function trackNumberFromFilename(filename) {
  if (typeof filename !== 'string') return null;
  // Strip extension
  const base = filename.replace(/\.[^.]+$/, '');
  // Disc-track form: "1-01" → take the second part
  const dt = base.match(/^\d+\s*[-_]\s*(\d{1,3})\b/);
  if (dt) {
    const n = Number(dt[1]);
    if (n > 0 && n < 999) return n;
  }
  // Leading digits at start of filename
  const lead = base.match(/^(\d{1,3})(?:[\s._-]|$)/);
  if (lead) {
    const n = Number(lead[1]);
    if (n > 0 && n < 999) return n;
  }
  // "Track NN" anywhere
  const labeled = base.match(/\btrack\s+(\d{1,3})\b/i);
  if (labeled) {
    const n = Number(labeled[1]);
    if (n > 0 && n < 999) return n;
  }
  return null;
}

/**
 * Sanity-check a track number from tags. Real track numbers are 1-999.
 * Anything outside that range is almost always corrupted ID3v1 data
 * being misread (the most common offender: ID3v1 stores track number
 * in a single byte at offset 125, but if that byte coincidentally
 * contains other data the parser will read junk like 63 (= '?' = 0x3F).
 */
function validTrackNumber(n) {
  return Number.isInteger(n) && n >= 1 && n <= 999;
}

/**
 * Pull a year out of music-metadata's `common` object, falling through
 * the various places a year might live. music-metadata's unified
 * `common.year` is the preferred source but it's only populated if
 * specific tag frames were present; many files store the year in
 * alternative locations like ORIGINALYEAR or RELEASEDATE.
 */
function resolveYearFromCommon(common) {
  // Direct year field
  if (Number.isInteger(common.year) && common.year > 1900 && common.year < 2100) {
    return common.year;
  }
  // Original year (TORY / TXXX:ORIGINALYEAR / etc.)
  if (Number.isInteger(common.originalyear) && common.originalyear > 1900 && common.originalyear < 2100) {
    return common.originalyear;
  }
  // ISO date strings: "2023-04-15" or "2023" or "2023-04"
  for (const key of ['releasedate', 'date', 'originaldate']) {
    const v = common[key];
    if (typeof v === 'string' && v.length >= 4) {
      const m = v.match(/^(\d{4})/);
      if (m) {
        const y = Number(m[1]);
        if (y > 1900 && y < 2100) return y;
      }
    }
  }
  return null;
}

/**
 * Pull a genre out of music-metadata's `common.genre`, falling through
 * to native tag frames if the unified field is empty. Strips numeric
 * ID3v1 genre codes (e.g. "(13)" prefix) so they don't appear in UI.
 */
function resolveGenreFromCommon(common) {
  const arr = Array.isArray(common.genre) ? common.genre : (common.genre ? [common.genre] : []);
  const cleaned = arr
    .map((g) => (typeof g === 'string' ? g : ''))
    // Strip leading "(NN)" — ID3v1-numeric prefixes that some tools
    // leave at the start of TCON frames during conversion.
    .map((g) => g.replace(/^\(\d+\)\s*/, '').trim())
    .filter(Boolean);
  if (cleaned.length > 0) return cleaned.join(', ');
  return '';
}

/**
 * Choose the best embedded image from a tag's picture list.
 *
 * `picture[0]` is NOT reliably the cover. ID3's APIC type 1 is defined as a
 * 32x32 "file icon", and plenty of taggers write that first, ahead of the
 * real artwork — take index 0 blindly and you render a 32px thumbnail
 * upscaled everywhere, which looks like badly blurred cover art.
 *
 * Preference order: an explicitly-typed front cover, then simply the largest
 * image by byte count (a reliable proxy for resolution among the small set of
 * images a tag actually carries).
 */
function pickBestPicture(pictures) {
  const list = pictures.filter((p) => p && p.data && p.data.length);
  if (!list.length) return pictures[0];

  const isFront = (p) => {
    const t = String(p.type || '').toLowerCase();
    return t.includes('front') || t === 'cover (front)';
  };
  // Skip the 32x32 icon types outright — they're never the artwork.
  const isIcon = (p) => {
    const t = String(p.type || '').toLowerCase();
    return t.includes('icon');
  };

  const usable = list.filter((p) => !isIcon(p));
  const pool = usable.length ? usable : list;

  const fronts = pool.filter(isFront);
  const candidates = fronts.length ? fronts : pool;
  return candidates.reduce((best, p) => (p.data.length > best.data.length ? p : best), candidates[0]);
}

function pictureToDataUrl(pic) {
  if (!pic || !pic.data) return null;
  return `data:${pic.format};base64,${pic.data.toString('base64')}`;
}

async function parseAudioFileToTrack(filePath) {
  const filename = path.basename(filePath, path.extname(filePath));
  try {
    const mm = await import('music-metadata');
    const metadata = await mm.parseFile(filePath);
    const common = metadata.common || {};

    let coverArt = null;
    if (common.picture && common.picture.length > 0) {
      coverArt = pictureToDataUrl(pickBestPicture(common.picture));
    }

    const artistRaw = common.artist;
    const artist = Array.isArray(artistRaw) ? artistRaw.join(', ') : (artistRaw || '');

    const genre = resolveGenreFromCommon(common);
    const year = resolveYearFromCommon(common) ?? yearFromFilename(filename);

    // Track number — prefer the tag if it's sane, else fall back to
    // filename parsing. Anything outside 1-999 is rejected as corrupted
    // (the "track number = 63 for everything" issue is ID3v1 corruption).
    const tagTrack = common.track?.no;
    const trackNumber = validTrackNumber(tagTrack)
      ? tagTrack
      : trackNumberFromFilename(filename);

    const trackTotal = validTrackNumber(common.track?.of) ? common.track.of : null;
    const discNumber = validTrackNumber(common.disk?.no) ? common.disk.no : null;

    return {
      title: common.title || filename,
      artist,
      album: common.album || '',
      duration: metadata.format?.duration || 0,
      coverArt,
      filePath,
      genre,
      year: year != null ? year : null,
      trackNumber: trackNumber != null ? trackNumber : null,
      trackTotal: trackTotal != null ? trackTotal : null,
      discNumber: discNumber != null ? discNumber : null,
    };
  } catch {
    // Even on parse failure, try to derive what we can from the filename.
    return {
      title: filename,
      artist: '',
      album: '',
      duration: 0,
      coverArt: null,
      filePath,
      genre: '',
      year: yearFromFilename(filename),
      trackNumber: trackNumberFromFilename(filename),
      trackTotal: null,
      discNumber: null,
    };
  }
}

// --- IPC HANDLERS ---

/**
 * Open a URL in the user's default browser. Used by the Track tab's
 * "Open on YouTube" link and any other "send the user out of the app"
 * affordance. Validates the URL scheme so a spoofed file:// or
 * javascript: URL can't be smuggled through.
 */
ipcMain.handle('shell:openExternal', async (event, url) => {
  if (typeof url !== 'string') return { ok: false, error: 'invalid url' };
  let parsed;
  try { parsed = new URL(url); } catch { return { ok: false, error: 'invalid url' }; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'unsafe protocol' };
  }
  try {
    await shell.openExternal(url);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});

/* ---------- Discord rich presence ---------------------------------- */

ipcMain.handle('discord:connect', async (event, appId) => {
  return await discordPresence.connect(appId);
});

ipcMain.handle('discord:disconnect', async () => {
  return await discordPresence.disconnect();
});

ipcMain.handle('discord:setActivity', async (event, payload) => {
  return await discordPresence.setActivity(payload);
});

ipcMain.handle('discord:status', async () => {
  return discordPresence.status();
});

/* ---------- Genius song credits (stage "Credits" card) -------------- */
// Same public Genius API the lyrics fallback scrapes — search the song,
// verify title+artist, pull writer/producer/performance credits. Cached
// per artist|title in geniusCredits.js.
/* Artist search: Spotify → Deezer, same chain as track/album search.
   This path was left out when the Deezer fallback landed, so a rate-limited
   or unconfigured Spotify returned [] here and instant search silently lost
   its entire Artists section while songs and albums kept working. */
/* Typed an artist's name outright: the search panel will want their whole
   discography next (it IS Albums & EPs then), so it starts now rather than
   after the panel has the artist and asks. Same match the panel uses, an
   exact name. */
const normArtistName = (n) => String(n || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function headStartDiscography(query, rows) {
  const want = normArtistName(query);
  const hit = want && Array.isArray(rows) ? rows.find((a) => a?.id && normArtistName(a.name) === want) : null;
  if (hit) artistAlbumsFor(hit.id).catch(() => {});
}
ipcMain.handle('spotify:searchArtists', async (_event, q) => {
  const rows = await searchArtistsFor(q);
  headStartDiscography(String(q || '').trim(), rows);
  return rows;
});
async function searchArtistsFor(q) {
  const query = String(q || '').trim();
  if (!query) return [];
  const cached = getSearchCache('artists', query);
  if (cached) return cached;

  /* The fallback path is now the EXPENSIVE one — resolving which iTunes entity
     is really the artist, and borrowing artwork off their newest release,
     costs a lookup per candidate. Caching it matters more here than it did for
     Spotify, where one search answered everything. Every return below goes
     through this so a keystroke-by-keystroke search doesn't re-resolve. */
  const remember = (rows) => {
    if (Array.isArray(rows) && rows.length) setSearchCache('artists', query, rows);
    return Array.isArray(rows) ? rows : [];
  };

  /* Spotify's own artist search (the web player's query) first: it finds
     artists by name. The helper's list is only the artists of the songs it
     found, so for a word that's also a popular song title ("juno") it held
     the singers of those songs, which then fell out of the Artists section
     for not matching, leaving one artist or none. Its artists still follow
     (an artist only reachable through a song), and stand in whenever the
     web player's query isn't available. Both are asked at once: the helper
     search is the one songs and albums use, so it's shared, not extra. */
  /* One row per name. Spotify has fan and impostor profiles under a big
     artist's exact name ("Metro Boomin" three times, each showing the real
     one's photo, since portraits are found by name). The first is the one
     Spotify ranks highest, the real artist; the rest are dropped. */
  const [pf, hs] = await Promise.all([viaPathfinder('artists', query), viaHelper('artists', query)]);
  if (pf || hs) {
    const seen = new Set();
    const named = new Set();
    return remember([...(pf || []), ...(hs || [])].filter((a) => {
      const name = String(a?.name || '').trim().toLowerCase();
      if (!a?.id || seen.has(a.id) || named.has(name)) return false;
      seen.add(a.id);
      named.add(name);
      return true;
    }));
  }

  if (spotifyCredentialsConfigured()) {
    try {
      const r = await spotifySearchArtists(query);
      if (Array.isArray(r) && r.length) return remember(r);
      const acct = await viaAccount('artists', query);
      if (acct) return remember(acct);
      emitFallbackNotice('itunes', 'ratelimit');
      return remember(await itunesSearchArtists(query));
    } catch (e) {
      console.error('[spotify:searchArtists]', e);
      const acct = await viaAccount('artists', query);
      if (acct) return remember(acct);
      emitFallbackNotice('itunes', isRateLimitError(e) ? 'ratelimit' : 'spotifyerror');
      return remember(await itunesSearchArtists(query));
    }
  }
  const acct = await viaAccount('artists', query);
  if (acct) return remember(acct);
  emitFallbackNotice('itunes', 'nocreds');
  return remember(await itunesSearchArtists(query));
}

ipcMain.handle('spotify:artistTopTracks', async (_event, id, name) => {
  /* Fallback-provider artists carry a prefixed ID from the artist-search
     mapper; Spotify has never heard of it, so route back to the provider.
     (Second arg is the artist's display name, not a limit.) */
  const cacheKey = `${id}|${name}`;
  const cached = getArtistTopTracksCache(cacheKey);
  if (cached) return cached;

  if (String(id || '').startsWith(ITUNES_ID_PREFIX)) {
    /* Strip the prefix — the client filters tracks by numeric artistId, which
       is what separates same-name acts, and a prefixed string reads as NaN and
       silently disables that check.
       Cached like the Spotify path: this branch used to return before the
       cache was ever consulted, so every visit to an artist re-earned the
       ranking search and the batched catalogue read. */
    const rows = await itunesGetArtistTopTracks(
      String(id).slice(ITUNES_ID_PREFIX.length), name, 10,
    );
    if (Array.isArray(rows) && rows.length) setArtistTopTracksCache(cacheKey, rows);
    return rows;
  }
  if (partnerState().connected) {
    try {
      const rows = (await helperArtistCached(id)).topTracks || [];
      if (rows.length) { setArtistTopTracksCache(cacheKey, rows); return rows; }
    } catch (e) { console.warn('[spotify:artistTopTracks] helper route failed:', e?.message || e); }
    try {
      const rows = await artistTopTracksFast(id);
      if (rows.length) { setArtistTopTracksCache(cacheKey, rows); return rows; }
    } catch (e) { console.warn('[spotify:artistTopTracks] web player route failed:', e?.message || e); }
  }
  try {
    const data = await spotifyArtistTopTracks(id, name);
    if (data?.length) setArtistTopTracksCache(cacheKey, data);
    return data;
  } catch (e) { console.error('[spotify:artistTopTracks]', e); return []; }
});

/* A discography is up to ten paginated requests, and it's the same answer
   every time — an artist's back catalogue doesn't change hourly. Caching it
   is the difference between one lookup per artist and one per page open. */
const artistAlbumsCache = new BoundedMap(200); // artistId -> { at, data }
const ARTIST_ALBUMS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7d

/* Search caching — every keystroke was hitting Spotify. Persist to disk so
   restarts don't re-burn the rate limit. */
/* Bump when the SHAPE or the FILTERING of cached provider results changes.
   These caches live on disk for 30 days, so without a version a fix to the
   iTunes client is invisible to anyone who already searched — the bad rows are
   served from the file and the code that would have filtered them never runs.
   Every "it's still broken after the fix" report starts here. */
const PROVIDER_CACHE_VERSION = 2;

/* The JSON caches below are written in the background, a couple of seconds
   after the last change, instead of rewritten synchronously on every new
   entry (the search cache was rewritten on every new search, i.e. while
   typing). A write in flight is followed, not overlapped, and anything
   still waiting is written synchronously on quit. */
const cacheWriters = new Set();
function cacheWriter(filePath, snapshot, delayMs = 2500) {
  let timer = null;
  let chain = Promise.resolve();
  const body = () => { try { return JSON.stringify(snapshot()); } catch { return null; } };
  const run = () => {
    timer = null;
    const text = body();
    if (text == null) return;
    const tmp = `${filePath}.tmp`;
    chain = chain
      .then(() => fs.promises.writeFile(tmp, text))
      .then(() => fs.promises.rename(tmp, filePath))
      .catch(() => { /* a cache; the next change tries again */ });
  };
  const w = {
    schedule() { if (!timer) { timer = setTimeout(run, delayMs); timer.unref?.(); } },
    flushSync() {
      if (!timer) return;
      clearTimeout(timer); timer = null;
      const text = body();
      if (text != null) { try { fs.writeFileSync(filePath, text); } catch { /* ignore */ } }
    },
  };
  cacheWriters.add(w);
  return w;
}
app.on('will-quit', () => { for (const w of cacheWriters) w.flushSync(); });

/* Expired entries were never removed, so these files only ever grew (and
   every rewrite paid for that). Drop what's past its TTL and keep at most
   `max` of the newest. Entries are { at, data }. */
function pruneCacheMap(map, ttlMs, max) {
  if (!map || typeof map !== 'object') return map;
  const now = Date.now();
  const keep = Object.entries(map).filter(([k, v]) => k !== 'v' && v && typeof v === 'object' && Number.isFinite(v.at) && now - v.at < ttlMs);
  keep.sort((a, b) => b[1].at - a[1].at);
  const out = Object.fromEntries(keep.slice(0, max));
  if ('v' in map) out.v = map.v;
  return out;
}

const SEARCH_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30d
const searchCachePath = path.join(app.getPath('userData'), 'spotify-search-cache.json');
let searchCache = { v: PROVIDER_CACHE_VERSION, tracks: {}, albums: {}, artists: {} };
try {
  const raw = fs.readFileSync(searchCachePath, 'utf8');
  const parsed = JSON.parse(raw);
  if (parsed?.v === PROVIDER_CACHE_VERSION) searchCache = parsed;
} catch { /* fresh */ }
for (const type of ['tracks', 'albums', 'artists']) searchCache[type] = pruneCacheMap(searchCache[type] || {}, SEARCH_CACHE_TTL_MS, 2000);
/* Saved artist searches are dropped when how they're made changes, so an
   old answer doesn't stay for 30 days: 2, Spotify's own artist search
   (they held only the artists of the songs found, often one); 3, one row
   per name (namesake profiles showed the same artist several times). Songs
   and albums are kept. */
const ARTIST_SEARCH_VERSION = 3;
if (searchCache.artistsV !== ARTIST_SEARCH_VERSION) {
  searchCache.artists = {};
  searchCache.artistsV = ARTIST_SEARCH_VERSION;
}
const searchCacheWriter = cacheWriter(searchCachePath, () => searchCache);
/* Discographies are kept on disk too, so an artist searched before has the
   whole answer at once after a restart. A day, not the week they're kept
   in memory: a release out since then shows by the next day. */
const ARTIST_ALBUMS_DISK_TTL_MS = 24 * 60 * 60 * 1000;
const artistAlbumsPath = path.join(app.getPath('userData'), 'artist-albums-cache.json');
try {
  const saved = JSON.parse(fs.readFileSync(artistAlbumsPath, 'utf8'));
  if (saved?.v === PROVIDER_CACHE_VERSION && saved.entries && typeof saved.entries === 'object') {
    for (const [id, e] of Object.entries(saved.entries)) {
      if (e && Array.isArray(e.data) && Date.now() - e.at < ARTIST_ALBUMS_DISK_TTL_MS) artistAlbumsCache.set(id, e);
    }
  }
} catch { /* fresh */ }
const artistAlbumsWriter = cacheWriter(artistAlbumsPath, () => ({ v: PROVIDER_CACHE_VERSION, entries: Object.fromEntries(artistAlbumsCache.entries()) }));
function persistSearchCache() { searchCacheWriter.schedule(); }
function getSearchCache(type, key) {
  const entry = searchCache[type]?.[key.toLowerCase()];
  if (entry && Date.now() - entry.at < SEARCH_CACHE_TTL_MS) return entry.data;
  return undefined;
}
function setSearchCache(type, key, data) {
  searchCache.v = PROVIDER_CACHE_VERSION;
  if (!searchCache[type]) searchCache[type] = {};
  searchCache[type][key.toLowerCase()] = { at: Date.now(), data };
  persistSearchCache();
}

/* Album tracks cache — full tracklist with ISRCs, positions. Persistent. */
const ALBUM_TRACKS_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30d
const albumTracksCachePath = path.join(app.getPath('userData'), 'spotify-album-tracks-cache.json');
let albumTracksCache = {};
try {
  const raw = fs.readFileSync(albumTracksCachePath, 'utf8');
  const parsed = JSON.parse(raw);
  // See PROVIDER_CACHE_VERSION — a cached tracklist from an older client
  // predates the duplicate-row and video-fallback fixes.
  if (parsed?.v === PROVIDER_CACHE_VERSION) albumTracksCache = parsed;
} catch { /* fresh */ }
albumTracksCache = pruneCacheMap(albumTracksCache, ALBUM_TRACKS_TTL_MS, 1500);
albumTracksCache.v = PROVIDER_CACHE_VERSION;
const albumTracksCacheWriter = cacheWriter(albumTracksCachePath, () => albumTracksCache);
function persistAlbumTracksCache() { albumTracksCacheWriter.schedule(); }
function getAlbumTracksCache(id) {
  const entry = albumTracksCache[id];
  if (entry && Date.now() - entry.at < ALBUM_TRACKS_TTL_MS) return entry.data;
  return undefined;
}
function setAlbumTracksCache(id, data) {
  albumTracksCache[id] = { at: Date.now(), data };
  persistAlbumTracksCache();
}

/* Artist top tracks cache. Persistent. */
const ARTIST_TOP_TRACKS_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30d
const artistTopTracksCachePath = path.join(app.getPath('userData'), 'spotify-artist-top-tracks-cache.json');
let artistTopTracksCache = {};
try {
  const raw = fs.readFileSync(artistTopTracksCachePath, 'utf8');
  const parsed = JSON.parse(raw);
  if (parsed?.v === PROVIDER_CACHE_VERSION) artistTopTracksCache = parsed;
} catch { /* fresh */ }
artistTopTracksCache = pruneCacheMap(artistTopTracksCache, ARTIST_TOP_TRACKS_TTL_MS, 1500);
artistTopTracksCache.v = PROVIDER_CACHE_VERSION;
const artistTopTracksCacheWriter = cacheWriter(artistTopTracksCachePath, () => artistTopTracksCache);
function persistArtistTopTracksCache() { artistTopTracksCacheWriter.schedule(); }
function getArtistTopTracksCache(key) {
  const entry = artistTopTracksCache[key];
  if (entry && Date.now() - entry.at < ARTIST_TOP_TRACKS_TTL_MS) return entry.data;
  return undefined;
}
function setArtistTopTracksCache(key, data) {
  artistTopTracksCache[key] = { at: Date.now(), data };
  persistArtistTopTracksCache();
}

/* Artist info cache (genres, image, followers). Persistent. */
const ARTIST_INFO_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30d
const artistInfoCachePath = path.join(app.getPath('userData'), 'spotify-artist-info-cache.json');
let artistInfoCache = {};
try {
  const raw = fs.readFileSync(artistInfoCachePath, 'utf8');
  const parsed = JSON.parse(raw);
  if (parsed?.v === PROVIDER_CACHE_VERSION) artistInfoCache = parsed;
} catch { /* fresh */ }
artistInfoCache = pruneCacheMap(artistInfoCache, ARTIST_INFO_TTL_MS, 3000);
artistInfoCache.v = PROVIDER_CACHE_VERSION;
const artistInfoCacheWriter = cacheWriter(artistInfoCachePath, () => artistInfoCache);

/* Which iTunes collections actually contain audio. Permanent facts — a
   release's contents don't change — so this survives restarts. Without it
   every cold start re-earns the verification requests for the same artists,
   which is the slowest part of the first search after launch. */
const itunesAudioCachePath = path.join(app.getPath('userData'), 'itunes-audio-cache.json');
try {
  const raw = fs.readFileSync(itunesAudioCachePath, 'utf8');
  const parsed = JSON.parse(raw);
  if (parsed?.v === PROVIDER_CACHE_VERSION) itunesAudioCacheRestore(parsed.ids);
  if (parsed?.v === PROVIDER_CACHE_VERSION) itunesPortraitRestore(parsed.portraits);
  /* The raw response cache. Persisting it is the single biggest reduction in
     requests: iTunes allows ~20/min, and re-earning yesterday's answers on
     every launch is how a cold start walks straight into a 403. */
  if (parsed?.v === PROVIDER_CACHE_VERSION) itunesResponseCacheRestore(parsed.responses);
} catch { /* fresh */ }

const itunesCacheWriter = cacheWriter(itunesAudioCachePath, () => ({
  v: PROVIDER_CACHE_VERSION,
  ids: itunesAudioCacheSnapshot(),
  /* Artist portraits ride along in the same file. Each one costs an HTML
     fetch of an Apple Music page, so re-earning them every launch is the
     most expensive thing a cold start could do. */
  portraits: itunesPortraitSnapshot(),
  responses: itunesResponseCacheSnapshot(),
}), 0);
/* Checked once a minute rather than per lookup, and written only when
   something was added since the last write. It used to be rewritten every
   minute whatever happened, all 500 stored responses of it. */
let itunesCacheWritten = itunesCacheChangeCount();
function persistItunesAudioCache() {
  const n = itunesCacheChangeCount();
  if (n === itunesCacheWritten) return;
  itunesCacheWritten = n;
  itunesCacheWriter.schedule();
}
setInterval(persistItunesAudioCache, 60 * 1000).unref?.();
app.on('will-quit', () => { persistItunesAudioCache(); itunesCacheWriter.flushSync(); });
function persistArtistInfoCache() { artistInfoCacheWriter.schedule(); }
function getArtistInfoCache(name) {
  const entry = artistInfoCache[name.toLowerCase()];
  if (entry && Date.now() - entry.at < ARTIST_INFO_TTL_MS) return entry.data;
  return undefined;
}
function setArtistInfoCache(name, data) {
  artistInfoCache[name.toLowerCase()] = { at: Date.now(), data };
  persistArtistInfoCache();
}

/* An artist's discography. One request at a time per artist: the search's
   head start (spotify:searchArtists) and the panel asking a moment later
   share it. */
const artistAlbumsInflight = new Map();
function rememberArtistAlbums(id, data) {
  artistAlbumsCache.set(id, { at: Date.now(), data });
  artistAlbumsWriter.schedule();
}
function artistAlbumsFor(id) {
  if (!id) return Promise.resolve([]);
  /* iTunes-sourced artist (from the searchArtists fallback): fetch the
     discography from iTunes instead of handing Spotify an ID it rejects. */
  if (String(id).startsWith(ITUNES_ID_PREFIX)) {
    return itunesGetArtistAlbums(id.slice(ITUNES_ID_PREFIX.length));
  }
  const hit = artistAlbumsCache.get(id);
  if (hit && Date.now() - hit.at < ARTIST_ALBUMS_TTL_MS) return Promise.resolve(hit.data);
  if (artistAlbumsInflight.has(id)) return artistAlbumsInflight.get(id);
  const run = (async () => {
    if (partnerState().connected) {
      try {
        const rows = (await helperArtistCached(id)).albums || [];
        if (rows.length) { rememberArtistAlbums(id, rows); return rows; }
      } catch (e) { console.warn('[spotify:artistAlbums] helper route failed:', e?.message || e); }
      try {
        const rows = await artistAlbumsFast(id);
        if (rows.length) { rememberArtistAlbums(id, rows); return rows; }
      } catch (e) { console.warn('[spotify:artistAlbums] account route failed:', e?.message || e); }
    }
    try {
      const data = await spotifyArtistAlbums(id);
      /* Only a non-empty result is cached. An empty list here usually means the
         run was rate-limited rather than that the artist has no records, and
         caching that would hide the section for a week. */
      if (Array.isArray(data) && data.length) rememberArtistAlbums(id, data);
      return data;
    } catch (e) { console.error('[spotify:artistAlbums]', e); return []; }
  })().finally(() => artistAlbumsInflight.delete(id));
  artistAlbumsInflight.set(id, run);
  return run;
}
ipcMain.handle('spotify:artistAlbums', (_event, id) => artistAlbumsFor(id));

ipcMain.handle('spotify:artistInfo', async (_event, name) => {
  const cached = getArtistInfoCache(name);
  if (cached) return cached;
  try {
    /* Both iTunes routes below return the same shape spotifyArtistByName does,
       so the artist page doesn't branch on provider.

       This used to be a comment saying "for now, fall through to Spotify" over
       an empty block — which meant that with no Spotify credentials the handler
       returned null, the page got no profile, and because loadRemote() bails on
       a missing profile.id the whole "not in your library" section stayed empty
       too. One dead branch took out three features. */
    if (String(name).startsWith(ITUNES_ID_PREFIX)) {
      const artistId = Number(String(name).slice(ITUNES_ID_PREFIX.length));
      const albums = await itunesLookupArtistAlbumsLocal(artistId, 200);
      const art = albums.find((a) => a.albumArtUrl)?.albumArtUrl || '';
      const data = {
        id: `${ITUNES_ID_PREFIX}${artistId}`,
        name: albums[0]?.artists || '',
        genres: albums[0]?.genre ? [albums[0].genre] : [],
        followers: null,
        releaseCount: albums.length,
        image: art,
        imageUrl: art,
        provider: 'itunes',
      };
      if (data.name) setArtistInfoCache(name, data);
      return data;
    }

    if (partnerState().connected) {
      // Found through the helper's search (Pathfinder has no search query to use).
      const data = await artistInfoFast(name, (n) => viaHelper('artists', n))
        .catch((e) => { console.warn('[spotify:artistInfo] account route failed:', e?.message || e); return null; });
      if (data) { setArtistInfoCache(name, data); return data; }
    }
    if (spotifyCredentialsConfigured()) {
      const data = await spotifyArtistByName(name);
      if (data) { setArtistInfoCache(name, data); return data; }
      emitFallbackNotice('itunes', 'spotifyerror');
    } else {
      emitFallbackNotice('itunes', 'nocreds');
    }

    const hit = await itunesSearchArtistLocal(name);
    if (hit) setArtistInfoCache(name, hit);
    return hit;
  } catch (e) { console.error('[spotify:artistInfo]', e); return null; }
});

ipcMain.handle('genius:credits', async (_event, params) => {
  try { return await fetchGeniusCredits(params || {}); }
  catch (e) { return { ok: false, error: String(e?.message || e) }; }
});

/**
 * Look up a public cover-art URL for a track when the Spotify URL isn't
 * available — for example, tracks imported back when albumArtUrl wasn't
 * populated, or tracks where Spotify's search row didn't carry an image.
 *
 * Spotify songs ask Spotify's public link preview first (one request, the
 * right cover by definition). Everything else, or a Spotify song the
 * preview can't answer, gets ONE iTunes song search, under the shared iTunes
 * budget. We only return a URL when artist, title AND album (when known)
 * all match after normalization. Without that tight gate the API happily
 * returns "Greatest Hits", deluxe editions, karaoke versions, or unrelated
 * tracks with the same title, and that wrong cover ends up on Discord.
 * Better to show the fallback asset than the wrong album.
 *
 * Answers are remembered across launches (see below). A busy or refused
 * request is not an answer: it isn't remembered, so it's asked again.
 *
 * Only used by the Discord-presence path. The on-disk artwork the UI
 * shows isn't affected — Discord needs a public URL its media proxy can
 * fetch, and that's a separate concern from what the library renders.
 */
/* Covers found for Discord, remembered across launches (userData), so a song
   is looked up once, ever. Keys:
     sp:<spotify id>            a Spotify song's own cover
     al:<first artist>|<album>  any cover found for that album: the rest of
                                its songs need no request at all
     song:<artist>|<album>|<title>  the iTunes answer, a miss included (a
                                miss is asked again after a few days)
   Value: { url, at }; url '' is a miss. */
const COVER_CACHE_FILE = 'discord-cover-lookups.json';
const COVER_CACHE_MAX = 5000;
const COVER_MISS_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const coverLookupCache = new Map();
let coverCacheLoaded = false;
let coverCacheTimer = null;
function loadCoverCache() {
  if (coverCacheLoaded) return;
  coverCacheLoaded = true;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), COVER_CACHE_FILE), 'utf8'));
    for (const [k, v] of Object.entries(raw || {})) {
      if (v && typeof v.url === 'string' && Number.isFinite(v.at)) coverLookupCache.set(k, v);
    }
  } catch { /* first run, or unreadable: start empty */ }
}
function knownCover(key) {
  if (!key) return undefined;
  loadCoverCache();
  const v = coverLookupCache.get(key);
  if (!v) return undefined;
  if (!v.url && Date.now() - v.at > COVER_MISS_TTL_MS) { coverLookupCache.delete(key); return undefined; }
  return v.url;
}
function rememberCover(key, url) {
  if (!key) return;
  loadCoverCache();
  coverLookupCache.delete(key);
  coverLookupCache.set(key, { url, at: Date.now() });
  while (coverLookupCache.size > COVER_CACHE_MAX) coverLookupCache.delete(coverLookupCache.keys().next().value);
  if (coverCacheTimer) return;
  coverCacheTimer = setTimeout(() => {
    coverCacheTimer = null;
    fs.promises.writeFile(path.join(app.getPath('userData'), COVER_CACHE_FILE), JSON.stringify(Object.fromEntries(coverLookupCache)), 'utf8').catch(() => { /* next save tries again */ });
  }, 3000);
}

/**
 * Normalize an artist/album/title for fuzzy equality:
 *   - lowercase
 *   - strip parentheticals (deluxe edition, remastered, feat.…)
 *   - strip "feat. X" / "ft. X" hanging off the end
 *   - drop punctuation
 *   - collapse whitespace
 *
 * The point isn't perfect string matching, it's catching the cases
 * where the fallback provider's record differs from Spotify's in stylistic ways that
 * shouldn't disqualify a match (e.g. "Song (feat. Artist)" vs "Song").
 */
function normalizeForMatch(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')        // drop parentheticals/brackets
    .replace(/\b(feat|ft|featuring)\.?\s.+$/i, ' ')  // trailing feat. clause
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')        // strip punctuation (Unicode-safe)
    .replace(/\s+/g, ' ')
    .trim();
}

/** True if `a` and `b` look like the same thing after normalization. */
function fuzzyEq(a, b) {
  const na = normalizeForMatch(a);
  const nb = normalizeForMatch(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  // Tolerate one side being a prefix of the other when both are
  // reasonably long — e.g. album "Born to Die" vs "Born to Die – The
  // Paradise Edition" should match. We DON'T allow this for the artist
  // field, because "Drake" being a prefix of "Drake Bell" would let
  // wrong artists through; the caller passes `strict: true` there.
  if (na.length >= 4 && nb.length >= 4) {
    if (na.startsWith(nb) || nb.startsWith(na)) return true;
  }
  return false;
}

/* A Spotify song's cover from Spotify's public link preview: one quick
   request, no sign-in, and it's the right cover by definition. One at a
   time, a moment apart, so a run of skips can't burst at it. */
let spotifyCoverChain = Promise.resolve();
function spotifyTrackCover(id) {
  const run = async () => {
    const page = `https://open.spotify.com/track/${encodeURIComponent(id)}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const res = await net.fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(page)}`, { signal: ctrl.signal });
      if (res.status === 404) return { url: '' };
      if (!res.ok) return { url: '', busy: true };
      const j = await res.json();
      const u = String(j?.thumbnail_url || '');
      return { url: /^https:\/\//i.test(u) ? u : '' };
    } catch { return { url: '', busy: true }; } finally { clearTimeout(timer); }
  };
  const p = spotifyCoverChain.then(run);
  spotifyCoverChain = p.then(() => new Promise((r) => setTimeout(r, 250)));
  return p;
}

const coverLookupsInFlight = new Map(); // first cache key → Promise

ipcMain.handle('discord:lookupArtwork', async (event, query) => {
  try {
    const artist = String(query?.artist || '').trim();
    const album = String(query?.album || '').trim();
    const title = String(query?.title || '').trim();
    const spotifyId = String(query?.spotifyId || '').trim();
    // "A, B" / "A & B" / "A feat. B": the first name is the one every
    // catalogue agrees on.
    const firstArtist = artist.split(/\s*(?:,|&|;|\bx\b|\bfeat\.?|\bft\.?|\bwith\b)\s*/i)[0].trim() || artist;
    const n = normalizeForMatch;
    const spKey = spotifyId ? `sp:${spotifyId}` : '';
    const albumKey = album && firstArtist ? `al:${n(firstArtist)}|${n(album)}` : '';
    const songKey = artist && title ? `song:${n(artist)}|${n(album)}|${n(title)}` : '';

    // Already known: no request at all.
    for (const k of [spKey, albumKey, songKey]) {
      const u = knownCover(k);
      if (u) return { ok: true, url: u };
    }
    if (!spotifyId && knownCover(songKey) === '') return { ok: false, url: '' };

    const flightKey = spKey || songKey;
    if (!flightKey) return { ok: false, url: '' };
    if (coverLookupsInFlight.has(flightKey)) return await coverLookupsInFlight.get(flightKey);

    const work = (async () => {
      if (spotifyId) {
        const r = await spotifyTrackCover(spotifyId);
        if (r.url) {
          rememberCover(spKey, r.url);
          rememberCover(albumKey, r.url);
          return { ok: true, url: r.url };
        }
        if (r.busy) console.log(`[discord] Spotify cover preview unavailable for "${title}", trying iTunes`);
      }
      // Need at least artist + title to have any hope of a confident match.
      if (!artist || !title) return { ok: false, url: '' };
      if (knownCover(songKey) === '') return { ok: false, url: '' };

      let results;
      try {
        results = await itunesSongsForCover(`${firstArtist} ${title}`);
      } catch (e) {
        console.log(`[discord] iTunes busy for "${title}" by ${artist} (${String(e?.message || e)}), will try again later`);
        return { ok: false, url: '', retry: true };
      }

      // A row where artist AND title (AND album, when we have one) match
      // after normalization. Title alone is useless (lots of "Forever"s),
      // artist alone is useless (artists re-record songs), and without the
      // album gate the API happily returns greatest-hits, deluxe and
      // karaoke covers. Never results[0]: that's how wrong covers reach
      // Discord. Better the fallback than the wrong album.
      const match = results.find((r) => {
        if (!fuzzyEq(r.artists, artist) && !fuzzyEq(r.artists, firstArtist)) return false;
        if (!fuzzyEq(r.title, title)) return false;
        if (album && !fuzzyEq(r.album, album)) return false;
        return true;
      });
      const url = match?.albumArtUrl || '';
      rememberCover(songKey, url);
      if (!url) {
        console.log(`[discord] no iTunes cover match for "${title}" by ${artist}${album ? ` (album: ${album})` : ''}`);
        return { ok: false, url: '' };
      }
      rememberCover(albumKey, url);
      console.log(`[discord] iTunes cover matched for "${title}" by ${artist}: ${match.album}`);
      return { ok: true, url };
    })().finally(() => { coverLookupsInFlight.delete(flightKey); });
    coverLookupsInFlight.set(flightKey, work);
    return await work;
  } catch (e) {
    return { ok: false, url: '', error: String(e?.message || e) };
  }
});

ipcMain.handle('discord:resolveCoverUrl', async (event, { studioUrl } = {}) => {
  try {
    /* A saved copy of a Spotify (or iTunes) cover is shown straight from
       where it came from. Anything else is art you set, shown from the copy
       on your relay while you're signed in (account.js). */
    const mirror = mirroredFrom(String(studioUrl || ''));
    if (mirror) return { ok: true, url: mirror, mirror: true };
    const url = await accountArt(String(studioUrl || ''));
    return { ok: true, url: url || '' };
  } catch (e) {
    return { ok: false, url: '', error: String(e?.message || e) };
  }
});

ipcMain.handle('library:load', async () => loadAllTracks());

// Album display-art overrides — one object { albumKey: url }, loaded once
// with the library so grouping can prefer them without per-tile queries.
ipcMain.handle('albumCovers:load', async () => {
  try { return { ok: true, covers: await loadAlbumCovers() }; }
  catch (e) { return { ok: false, error: String(e?.message || e), covers: {} }; }
});

// Auto-pin a batch of album covers (first-seen art from import). Data-URI
// covers get persisted to stable studio-cover:// urls first. Existing pins
// are never overwritten. Returns the stable urls actually pinned so the
// renderer can mirror them into its map.
ipcMain.handle('albumCovers:setBulk', async (event, { entries } = {}) => {
  try {
    const prepared = [];
    const covers = {};
    for (const e of Array.isArray(entries) ? entries : []) {
      if (!e?.key || !e?.url) continue;
      const stable = String(e.url).startsWith('data:') ? storeCoverFromDataUri(e.url) : e.url;
      if (!stable) continue;
      prepared.push({ key: e.key, url: stable });
      covers[e.key] = stable;
    }
    const r = await setAlbumCoversBulk(prepared);
    return r.ok ? { ok: true, covers } : r;
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
});

// Set an album's display cover directly. `url` may be a data: URI fresh
// from the metadata editor (persisted via coverArtStore into a stable
// studio-cover:// url) or an already-stable url. Falsy url clears the
// override, letting album view fall back to track-derived art.
ipcMain.handle('albumCovers:set', async (event, { albumKey, url } = {}) => {
  try {
    if (!albumKey) return { ok: false, error: 'No album key.' };
    if (!url) {
      const r = await setAlbumCover(albumKey, null);
      return r.ok ? { ok: true, url: null } : r;
    }
    const stable = String(url).startsWith('data:') ? storeCoverFromDataUri(url) : url;
    if (!stable) return { ok: false, error: 'Could not store that image.' };
    const r = await setAlbumCover(albumKey, stable);
    return r.ok ? { ok: true, url: stable } : r;
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});


/* ---- Image theming ------------------------------------------------------
 * Sampling a remote image in the renderer is a race, not a computation.
 *
 * A card paints the photo as a CSS background; that response is cached WITHOUT
 * CORS approval. sampleCoverTheme then asks for the same URL with
 * crossOrigin="anonymous" and Chromium hands back the same cache entry, which
 * taints the canvas — getImageData throws and the theme degrades to neutral
 * grey. Whichever request lands first decides, so the same code produces
 * different colours run to run: right after a restart, wrong an hour later.
 *
 * Here there is no origin and no cache entry to poison. nativeImage decodes
 * the bytes and themeFromAverage does the same arithmetic the renderer would
 * have, so the result is identical — just deterministic.
 */
/* Keyed by sampler version as well as URL. The cache lives for the life of the
   main process, so changing how pixels are sampled would otherwise keep
   serving themes computed the old way until the app was restarted — and the
   renderer reloads far more often than main does. Bump this whenever the
   sampling or the reading changes. */
const SAMPLER_VERSION = 3;
const imageThemeCache = new BoundedMap(600); // `${SAMPLER_VERSION}:${url}` -> theme
const IMAGE_THEME_MAX = 400;

async function readImageBytes(url) {
  if (/^https?:/i.test(url)) {
    const res = await net.fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  if (url.startsWith('studio-cover://')) {
    const p2 = resolveCoverFilePath(url);
    if (!p2) throw new Error('Bad cover URL');
    return fs.promises.readFile(p2);
  }
  if (url.startsWith('data:image/')) {
    return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  }
  return fs.promises.readFile(url);
}

ipcMain.handle('images:sampleTheme', async (_event, url) => {
  const raw = String(url || '');
  if (!raw) return { ok: false };
  const key = `${SAMPLER_VERSION}:${raw}`;
  if (imageThemeCache.has(key)) return { ok: true, theme: imageThemeCache.get(key) };
  try {
    const buf = await readImageBytes(raw);
    /* Down to 48px first: averaging a 2000px photo reads four million pixels
       to produce three numbers. */
    /* Nearest-neighbour to a 64x64 grid, NOT nativeImage's smooth resize.
       Every smoothing kernel invents pixel values of its own, so main and the
       renderer produced slightly different palettes from the same cover —
       close enough that most readings landed within ~6/255, far enough that
       Auto's best-score flipped to a different cluster entirely. Picking
       original pixels at a fixed stride is the one downsample that two
       different runtimes can agree on exactly. */
    const img = nativeImage.createFromBuffer(buf);
    const { width: iw, height: ih } = img.getSize();
    if (!iw || !ih) return { ok: false };
    const bmp = img.toBitmap(); // BGRA, not RGBA
    /* 96, matching the renderer exactly. The two sides sampling at different
       sizes is not a small discrepancy: a small vivid region survives one grid
       and is averaged out of the other, so the same cover could yield two
       different colours depending on which process happened to read it. */
    const N = 96;
    const samples = [];
    for (let y = 0; y < N; y += 1) {
      // floor(y * ih / N), not (y + 0.5) — canvas nearest-neighbour maps a
      // destination pixel to the source pixel at its LEADING edge, and a
      // half-pixel offset picks a different source column on every one.
      const sy = Math.min(ih - 1, Math.floor(y * ih / N));
      for (let x = 0; x < N; x += 1) {
        const sx = Math.min(iw - 1, Math.floor(x * iw / N));
        const i = (sy * iw + sx) * 4;
        if (bmp[i + 3] < 30) continue;
        samples.push([bmp[i + 2], bmp[i + 1], bmp[i]]);
      }
    }
    if (!samples.length) return { ok: false };
    // Same analysis the renderer runs, so a theme can't depend on which side
    // sampled it.
    const theme = themeFromAnalysis({
      ...analyzeSamples(samples),
      perceptual: analyseCover(samples),
    });
    if (imageThemeCache.size >= IMAGE_THEME_MAX) {
      imageThemeCache.delete(imageThemeCache.keys().next().value);
    }
    imageThemeCache.set(key, theme);
    return { ok: true, theme };
  } catch (e) {
    console.error('[images:sampleTheme]', raw.slice(0, 80), e?.message || e);
    return { ok: false };
  }
});

/* Write out the EXACT bytes the sampler read, into Downloads (or a custom dir).
   Copying a path doesn't help when the artwork is embedded in the track and
   has no file of its own, and app-data folders are awkward to browse. This
   uses the same reader the sampler uses, so what lands in Downloads is
   byte-for-byte what produced the colours — which is the only way a comparison
   against the tuning lab means anything. */
ipcMain.handle('covers:export', async (_e, { url, name, dir, saveAs } = {}) => {
  try {
    const raw = String(url || '');
    if (!raw) return { ok: false, error: 'No cover.' };
    const buf = await readImageBytes(raw);
    const ext = (() => {
      if (raw.startsWith('data:image/png')) return 'png';
      if (raw.startsWith('data:image/webp')) return 'webp';
      const m = /\.(jpe?g|png|webp)(?:\?|$)/i.exec(raw);
      return m ? m[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
    })();
    let safe = (() => {
      const cleaned = String(name || '').replace(/[^\w\-. ]+/g, '_').replace(/_+/g, '_').slice(0, 60).trim();
      return /[a-z0-9]/i.test(cleaned) ? cleaned : 'cover';
    })();

    let targetDir;
    if (saveAs) {
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Export Cover Art',
        defaultPath: path.join(app.getPath('downloads'), `${safe}.${ext}`),
        filters: [
          { name: 'Images', extensions: ['jpg', 'png', 'webp'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      });
      if (result.canceled || !result.filePath) return { ok: false, error: 'Canceled' };
      targetDir = path.dirname(result.filePath);
      safe = path.basename(result.filePath, path.extname(result.filePath));
    } else {
      targetDir = dir && typeof dir === 'string' && dir.trim()
        ? dir.trim()
        : app.getPath('downloads');
      if (!fs.existsSync(targetDir)) {
        try { fs.mkdirSync(targetDir, { recursive: true }); }
        catch { return { ok: false, error: 'Invalid target directory.' }; }
      }
    }
    let out = path.join(targetDir, `${safe}.${ext}`);
    let i = 2;
    while (fs.existsSync(out)) { out = path.join(targetDir, `${safe} (${i}).${ext}`); i += 1; }
    fs.writeFileSync(out, buf);
    return { ok: true, path: out, bytes: buf.length };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});


/* ---- Per-cover colour overrides ---------------------------------------- */
ipcMain.handle('coverColours:load', async () => {
  try { return { ok: true, colours: await loadCoverColours() }; }
  catch (e) { return { ok: false, error: String(e?.message || e), colours: {} }; }
});
ipcMain.handle('coverColours:set', async (_e, { albumKey, rgb } = {}) => {
  try { return await setCoverColour(albumKey, rgb || null); }
  catch (e) { return { ok: false, error: String(e?.message || e) }; }
});

/* ---- Artist portraits ---------------------------------------------------
 * The Artists grid used to show album covers, because that's the only art a
 * local library has. These are the actual people.
 *
 * Batched on purpose. A library of a few hundred artists would otherwise fire
 * a few hundred lookups the moment the grid opens; instead the renderer asks
 * for the names it's about to show, cached answers come back immediately, and
 * only genuine misses hit the network — a few at a time, with misses
 * remembered so an artist nobody has a photo of is asked about once.
 */
const ARTIST_IMAGE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30d
const ARTIST_IMAGE_MISS_TTL_MS = 6 * 60 * 60 * 1000; // 6h
const ARTIST_IMAGE_CONCURRENCY = 4;

/* Misses recorded before this date are ignored outright.
 *
 * A cached "no photo exists" is only as good as the lookup that produced it.
 * Any run made while Spotify was misconfigured, offline, or matching too
 * strictly wrote a null for every artist — and a 3-day TTL then kept the grid
 * showing initials long after the underlying problem was fixed. Bumping this
 * constant alongside any change to how portraits are found retires those
 * answers instead of waiting them out. Hits are untouched: a photo that was
 * found is still a photo. */
const PORTRAIT_EPOCH = Date.UTC(2026, 7, 19);

/** One artist's portrait: Spotify's avatar, then TheAudioDB's thumbnail. */
async function fetchArtistPortrait(name) {
  /* Compared with punctuation and spacing removed. Tags and catalogues
     disagree constantly about these — "nothing,nowhere." against
     "nothing, nowhere.", "Tyler The Creator" against "Tyler, The Creator" —
     and an exact string test rejects the right artist over a comma. What it
     still won't do is accept a DIFFERENT name: "Juice WRLD" and "Juice Newton"
     stay far apart, so a search miss shows initials rather than a stranger. */
  const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const want = norm(name);
  if (!want) return null;

  try {
    const hits = await spotifySearchArtists(name);
    const match = hits.find((h) => norm(h.name) === want);
    if (match?.image) return match.image;
    /* Spotify ranks by popularity, so its top hit for an exact-ish query is
       usually right even when the strings differ — but only trust it when one
       name is wholly contained in the other, which rules out the "nearest
       famous artist" result a small artist otherwise gets. */
    const near = hits.find((h) => {
      const got = norm(h.name);
      return got && (got.startsWith(want) || want.startsWith(got)) && Math.abs(got.length - want.length) <= 4;
    });
    if (near?.image) return near.image;
  } catch (e) {
    console.error('[artists:images] spotify lookup failed', name, e?.message || e);
  }

  try {
    const url = `https://www.theaudiodb.com/api/v1/json/${AUDIODB_KEY}/search.php?s=${encodeURIComponent(name)}`;
    const j = await fetchJsonWithRetry(url, { retries: 1, timeoutMs: 6000 });
    const a = (Array.isArray(j?.artists) ? j.artists : [])[0];
    if (a && norm(a.strArtist) === want) return a.strArtistThumb || a.strArtistFanart || null;
  } catch { /* no portrait anywhere */ }
  return null;
}

ipcMain.handle('artists:images', async (_event, names) => {
  const list = (Array.isArray(names) ? names : [])
    .map((n) => String(n || '').trim())
    .filter(Boolean);
  if (!list.length) return { ok: true, images: {} };

  let cache = {};
  try { cache = await loadArtistImageCache(); } catch { cache = {}; }

  const images = {};
  const stale = [];
  const now = Date.now();
  for (const name of list) {
    const key = name.toLowerCase();
    const hit = cache[key];
    const ttl = hit && hit.url ? ARTIST_IMAGE_TTL_MS : ARTIST_IMAGE_MISS_TTL_MS;
    const usable = hit && now - hit.at < ttl && (hit.url || hit.at >= PORTRAIT_EPOCH);
    if (usable) { images[key] = hit.url; continue; }
    stale.push({ key, name });
  }

  const fetched = [];
  for (let i = 0; i < stale.length; i += ARTIST_IMAGE_CONCURRENCY) {
    const slice = stale.slice(i, i + ARTIST_IMAGE_CONCURRENCY);
    /* eslint-disable no-await-in-loop -- deliberate: batches run in series so
       the whole grid doesn't hit both APIs at once. */
    const got = await Promise.all(slice.map(async ({ key, name }) => {
      try { return { key, name, url: await fetchArtistPortrait(name) }; }
      catch { return { key, name, url: null }; }
    }));
    /* eslint-enable no-await-in-loop */
    for (const r of got) { images[r.key] = r.url; fetched.push(r); }
  }

  if (fetched.length) { try { await setArtistImageCache(fetched); } catch { /* cache is optional */ } }
  if (fetched.length) {
    const found = fetched.filter((f) => f.url).length;
    console.log(`[artists:images] ${found}/${fetched.length} portraits found`
      + (found < fetched.length
        ? ` — no match for: ${fetched.filter((f) => !f.url).map((f) => f.name || f.key).join(', ')}`
        : ''));
  }
  return { ok: true, images };
});

/* ---- Artist header overrides -------------------------------------------
 * The artist page fetches a header automatically, but the fetch is a guess:
 * it can pick the wrong artist, or a crop you'd never have chosen. These let
 * the guess be corrected and the correction stick.
 *
 * Images take the same route as album cover overrides — data URI in, written
 * to the cover cache, stable studio-cover:// url out — so an uploaded photo
 * survives restarts and doesn't sit in the database as base64.
 */
ipcMain.handle('artistHeaders:load', async () => {
  try { return { ok: true, headers: await loadArtistHeaders() }; }
  catch (e) { return { ok: false, error: String(e?.message || e), headers: {} }; }
});

ipcMain.handle('artistHeaders:set', async (_event, { artistKey, image, focusX, focusY, zoom } = {}) => {
  try {
    if (!artistKey) return { ok: false, error: 'No artist key.' };
    let stable = image || null;
    if (stable && String(stable).startsWith('data:')) {
      stable = storeCoverFromDataUri(stable);
      if (!stable) return { ok: false, error: 'Could not store that image.' };
    }
    const r = await setArtistHeader(artistKey, { image: stable, focusX, focusY, zoom });
    return r.ok ? { ok: true, image: stable } : r;
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});

ipcMain.handle('artistHeaders:clear', async (_event, { artistKey } = {}) => {
  try { return await clearArtistHeader(artistKey); }
  catch (e) { return { ok: false, error: String(e?.message || e) }; }
});

ipcMain.handle('library:addTracks', async (event, tracks) => upsertTracks(tracks));

ipcMain.handle('library:removeTracks', async (event, ids) => removeTracksByIds(Array.isArray(ids) ? ids : []));

/**
 * Clear the entire library. Two modes, selected by `deleteFiles`:
 *
 *   deleteFiles = false:
 *     Empty DB only. Audio files on disk are left alone. This is the safe
 *     default — user can re-import any folder they originally brought in.
 *
 *   deleteFiles = true:
 *     Empty DB AND move audio files to OS trash (recoverable). ONLY removes
 *     files located inside this app's `streaming-imports` folder — the place
 *     we download yt-dlp audio to. Files that the user imported from their
 *     own folders (via "+ Folder" / "+ Files") are NEVER touched, because
 *     those are the user's property. Those file paths are reported back as
 *     `skipped` so the UI can show an honest count.
 */
ipcMain.handle('library:clear', async (event, opts = {}) => {
  const deleteFiles = !!opts?.deleteFiles;
  /* Listening history used to survive a library wipe on purpose — play_events
     carries file_path and artist::title, so re-importing the same music
     reattached years of stats to the new rows. That is the right default for
     re-scanning a folder, and the wrong one for "clear my library", where the
     user is asking for an empty app and instead got a Stats page still
     reporting 4,000 plays of music they no longer have. Clearing stats is now
     the default; pass { clearStats: false } to keep the old behaviour. */
  const clearStats = opts?.clearStats !== false;
  try {
    await ensureLibraryOpen();
    const { ok, error, filePaths } = await clearAllLibraryData();
    if (!ok) return { ok: false, error: error || 'Failed to clear DB.' };
    if (clearStats) {
      try { await clearAllStats(); } catch (e) { console.error('[library:clear] stats reset failed:', e); }
    }

    const summary = { cleared: filePaths.length, deleted: 0, skipped: 0, failed: 0 };
    if (deleteFiles && filePaths.length) {
      // Only trash files that live inside the app's download folder. We DO
      // NOT touch user-imported files living elsewhere on disk.
      const appDownloadDir = path.join(app.getPath('userData'), 'streaming-imports');
      for (const fp of filePaths) {
        // Normalise to an absolute path so the startsWith check is reliable
        // across Windows/Mac/Linux path conventions.
        let absolute;
        try { absolute = path.resolve(fp); } catch { absolute = fp; }
        const inAppDir = absolute.startsWith(path.resolve(appDownloadDir));
        if (!inAppDir) {
          summary.skipped += 1;
          continue;
        }
        try {
          await shell.trashItem(absolute);
          summary.deleted += 1;
        } catch (e) {
          console.error('[library:clear] trashItem failed for', absolute, e?.message || e);
          summary.failed += 1;
        }
      }
    }
    return { ok: true, ...summary };
  } catch (e) {
    console.error('[library:clear]', e);
    return { ok: false, error: String(e?.message || e) };
  }
});

ipcMain.handle('library:updateTrack', async (event, { id, fields }) => {
  try {
    const summary = {};
    if (fields && typeof fields === 'object') {
      for (const k of Object.keys(fields)) {
        const v = fields[k];
        if (k === 'coverArt' && typeof v === 'string') {
          summary[k] = `${v.slice(0, 24)}…(${v.length} chars)`;
        } else {
          summary[k] = v;
        }
      }
    }
    console.log('[library:updateTrack]', id, summary);
    const r = await updateTrackMetadata(id, fields || {});
    console.log('[library:updateTrack] result:', r);
    return r;
  } catch (e) {
    console.error('[library:updateTrack] threw:', e);
    return { ok: false, error: String(e?.message || e) };
  }
});

ipcMain.handle('library:updateAlbum', async (event, { trackIds, fields }) => {
  try {
    const summary = {};
    if (fields && typeof fields === 'object') {
      for (const k of Object.keys(fields)) {
        const v = fields[k];
        if (k === 'coverArt' && typeof v === 'string') {
          summary[k] = `${v.slice(0, 24)}…(${v.length} chars)`;
        } else {
          summary[k] = v;
        }
      }
    }
    console.log('[library:updateAlbum]', (trackIds || []).length, 'tracks', summary);
    const r = await updateAlbumMetadata(trackIds || [], fields || {});
    console.log('[library:updateAlbum] result:', r);
    return r;
  } catch (e) {
    console.error('[library:updateAlbum] threw:', e);
    return { ok: false, error: String(e?.message || e) };
  }
});

/* ---------- Favorites / notes / play tracking ---------- */

ipcMain.handle('library:setFavorite', async (event, { id, isFavorite }) => {
  try { return await setTrackFavorite(id, !!isFavorite); }
  catch (e) { console.error('[library:setFavorite] threw:', e); return { ok: false, error: String(e?.message || e) }; }
});

ipcMain.handle('library:recordPlay', async (event, { id, listenedMs }) => {
  try { return await recordTrackPlay(id, listenedMs); }
  catch (e) { console.error('[library:recordPlay] threw:', e); return { ok: false }; }
});

/**
 * Load play events for the Stats tab's Day/Week/Month aggregates.
 * Pass `sinceMs` to limit to events newer than that; pass 0 / nothing
 * to load the full log (capped at 100k rows in the DB helper).
 */
ipcMain.handle('library:statsHealth', async () => {
  try { return await getStatsHealth(); }
  catch (e) { console.error('[library:statsHealth] threw:', e); return null; }
});

ipcMain.handle('library:overview', async () => {
  try { return await getLibraryOverview(); }
  catch (e) { console.error('[library:overview] threw:', e); return null; }
});

ipcMain.handle('library:loadPlayEvents', async (event, sinceMs) => {
  try { return await loadPlayEvents(sinceMs); }
  catch (e) { console.error('[library:loadPlayEvents] threw:', e); return []; }
});




/* ---------- Playlists ---------- */

ipcMain.handle('playlists:load', async () => {
  try {
    return await loadAllPlaylists();
  } catch (e) {
    console.error('[playlists:load] threw:', e);
    return [];
  }
});

ipcMain.handle('playlists:loadTrackIds', async (event, playlistId) => {
  try {
    return await loadPlaylistTrackIds(playlistId);
  } catch (e) {
    console.error('[playlists:loadTrackIds] threw:', e);
    return [];
  }
});

ipcMain.handle('playlists:create', async (event, fields) => {
  try {
    const summary = { ...fields };
    if (typeof summary.coverArt === 'string') {
      summary.coverArt = `${summary.coverArt.slice(0, 24)}…(${summary.coverArt.length} chars)`;
    }
    console.log('[playlists:create]', summary);
    const r = await createPlaylist(fields || {});
    console.log('[playlists:create] result:', r);
    return r;
  } catch (e) {
    console.error('[playlists:create] threw:', e);
    return { ok: false, error: String(e?.message || e) };
  }
});

ipcMain.handle('playlists:update', async (event, { id, fields }) => {
  try {
    const summary = { ...fields };
    if (typeof summary.coverArt === 'string') {
      summary.coverArt = `${summary.coverArt.slice(0, 24)}…(${summary.coverArt.length} chars)`;
    }
    console.log('[playlists:update]', id, summary);
    const r = await updatePlaylist(id, fields || {});
    console.log('[playlists:update] result:', r);
    return r;
  } catch (e) {
    console.error('[playlists:update] threw:', e);
    return { ok: false, error: String(e?.message || e) };
  }
});

ipcMain.handle('playlists:delete', async (event, id) => {
  try {
    console.log('[playlists:delete]', id);
    const r = await deletePlaylist(id);
    console.log('[playlists:delete] result:', r);
    return r;
  } catch (e) {
    console.error('[playlists:delete] threw:', e);
    return { ok: false, error: String(e?.message || e) };
  }
});

ipcMain.handle('playlists:rename', async (_e, { id, name } = {}) => {
  try { return await renamePlaylist(id, name); }
  catch (e) { return { ok: false, error: String(e?.message || e) }; }
});

ipcMain.handle('playlists:removeTrack', async (_e, { playlistId, trackId } = {}) => {
  try { return await removeTrackFromPlaylist(playlistId, trackId); }
  catch (e) { return { ok: false, error: String(e?.message || e) }; }
});

ipcMain.handle('playlists:reorder', async (_e, { playlistId, trackIds } = {}) => {
  try { return await reorderPlaylistTracks(playlistId, trackIds); }
  catch (e) { return { ok: false, error: String(e?.message || e) }; }
});

ipcMain.handle('playlists:addTracks', async (event, { playlistId, trackIds }) => {
  try {
    console.log('[playlists:addTracks]', playlistId, (trackIds || []).length, 'tracks');
    const r = await addTracksToPlaylist(playlistId, trackIds || []);
    console.log('[playlists:addTracks] result:', r);
    return r;
  } catch (e) {
    console.error('[playlists:addTracks] threw:', e);
    return { ok: false, error: String(e?.message || e) };
  }
});

/* Auto Sync (playlistSync.js): songs added to an imported playlist on
   Spotify join it here. The renderer says when; the work is done here. */
const playlistSync = createPlaylistSync({
  signedIn: () => !!partnerState().connected,
  playlists: loadPlaylistSync,
  trackIds: loadPlaylistTrackIds,
  library: loadAllTracks,
  sidOf: (t) => (isStreamedPath(t?.filePath) ? t.filePath.slice(SPOTIFY_PATH_PREFIX.length) : null),
  readSongs: (id) => (id === LIKED ? likedTracks(true) : playlistTracks(id, true)),
  stamp: playlistStamp,
  addedDates: playlistDates,
  myPlaylists: async () => ((await libraryItems()).items || []).filter((i) => i.kind === 'playlist' || i.kind === 'liked'),
  saveSongs: saveSpotifyRows,
  addToPlaylist: addTracksToPlaylist,
  saveState: savePlaylistSync,
  takeOut: removeTracksFromPlaylist,
  forgetSongs: removeTracksByIds,
});
const libraryChanged = (reason, count) => {
  for (const w of BrowserWindow.getAllWindows()) {
    try { w.webContents.send('library:changed', { reason, count }); } catch { /* closing */ }
  }
};
ipcMain.handle('playlistSync:run', async (_e, opts) => {
  try {
    const r = await playlistSync.run({ ids: Array.isArray(opts?.ids) ? opts.ids.map(String) : null, force: !!opts?.force });
    const saved = (r.results || []).reduce((n, x) => n + x.saved.length, 0);
    if (saved) libraryChanged('save', saved);
    return r;
  } catch (e) { return { ok: false, error: String(e?.message || e), results: [] }; }
});
ipcMain.handle('playlistSync:seed', async (_e, { id, songs } = {}) => {
  try { return await playlistSync.seed(String(id || ''), (songs || []).map(String)); } catch (e) { return { ok: false, error: String(e?.message || e) }; }
});
ipcMain.handle('playlistSync:undo', async (_e, results) => {
  try {
    const r = await playlistSync.undo(Array.isArray(results) ? results : []);
    if (r.gone) libraryChanged('remove', r.gone);
    return r;
  } catch (e) { return { ok: false, error: String(e?.message || e) }; }
});

ipcMain.handle('playlists:removeTracks', async (event, { playlistId, trackIds }) => {
  try {
    console.log('[playlists:removeTracks]', playlistId, (trackIds || []).length, 'tracks');
    const r = await removeTracksFromPlaylist(playlistId, trackIds || []);
    console.log('[playlists:removeTracks] result:', r);
    return r;
  } catch (e) {
    console.error('[playlists:removeTracks] threw:', e);
    return { ok: false, error: String(e?.message || e) };
  }
});

const AUDIO_EXTS = ['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.wma', '.opus', '.webm'];

/**
 * Collect audio files under `dir`, recursively.
 *
 * Depth-capped: a symlink that points at one of its own ancestors would
 * otherwise recurse until the stack blows, and a music folder nested twelve
 * deep is already pathological.
 */
function scanDirForAudio(dir, out = [], depth = 0) {
  if (depth > 12) return out;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) scanDirForAudio(full, out, depth + 1);
      else if (AUDIO_EXTS.includes(path.extname(entry.name).toLowerCase())) out.push(full);
    }
  } catch { /* unreadable directory — skip it rather than fail the whole import */ }
  return out;
}

ipcMain.handle('dialog:openFiles', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Music',
    filters: [
      { name: 'Audio Files', extensions: AUDIO_EXTS.map((e) => e.slice(1)) },
    ],
    properties: ['openFile', 'multiSelections'],
  });
  if (result.canceled) return [];
  return result.filePaths;
});

/**
 * Resolve an arbitrary list of dropped paths into audio files.
 *
 * A drag-and-drop gives us paths without telling us what they are, so each
 * one is stat'd: directories get scanned recursively, files are kept if the
 * extension matches. This is what lets you drop a whole album folder and a
 * couple of loose tracks in the same gesture.
 */
ipcMain.handle('import:resolvePaths', async (_e, paths) => {
  if (!Array.isArray(paths)) return [];
  const out = [];
  for (const p of paths) {
    if (typeof p !== 'string' || !p) continue;
    try {
      const st = fs.statSync(p);
      if (st.isDirectory()) scanDirForAudio(p, out);
      else if (AUDIO_EXTS.includes(path.extname(p).toLowerCase())) out.push(p);
    } catch { /* vanished or permission denied — skip */ }
  }
  // Same file reachable two ways (dropped loose AND inside a dropped folder).
  return [...new Set(out)];
});

ipcMain.handle('dialog:openFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Folder',
    properties: ['openDirectory'],
  });
  if (result.canceled) return [];
  return scanDirForAudio(result.filePaths[0]);
});

// Streamed (Saved) rows have no file to read.
ipcMain.handle('file:getMetadata', async (event, filePath) => (isStreamedPath(filePath) ? null : parseAudioFileToTrack(filePath)));

/* Importing a file: its details, with a FLAC copy in its place when it's
   WMA or Apple Lossless, which Studio can't play (convertAudio.js). */
ipcMain.handle('file:importTrack', async (event, filePath) => {
  const track = await parseAudioFileToTrack(filePath);
  const playable = await playablePath(filePath);
  return playable === filePath ? track : { ...track, filePath: playable };
});


ipcMain.handle('spotify:credsState', () => ({ configured: spotifyCredentialsConfigured() }));


ipcMain.handle('spotify:setCreds', (event, { clientId, clientSecret }) => {
  if (!clientId || !clientSecret) return { ok: false, error: 'Client ID and Client Secret are required.' };
  saveSpotifyCredentials({ clientId: String(clientId), clientSecret: String(clientSecret) });
  return { ok: true };
});

/* =========================================================================
 *  Spotify User OAuth (PKCE)
 *
 *  Flow:
 *    1. Renderer calls 'spotify:beginUserAuth'.
 *    2. Main starts a one-shot loopback HTTP server on 127.0.0.1:8888,
 *       generates a PKCE verifier/challenge + state, opens the browser
 *       to Spotify's authorize URL, and returns.
 *    3. User logs in on accounts.spotify.com and approves. Spotify
 *       redirects their browser to http://127.0.0.1:8888/callback?code=…
 *    4. Our loopback server receives that, exchanges the code for tokens
 *       (PKCE: no Client Secret needed), saves them, replies to the
 *       browser with a small "you can close this tab" page, then shuts
 *       down. Renderer is notified via 'spotify:userAuthChanged'.
 *
 *  The server only lives for one request (or 5 minutes, whichever comes
 *  first). If the user cancels in their browser, the timeout cleans up.
 * ========================================================================= */

// Module-scoped so a second 'beginUserAuth' call while one is pending
// can cleanly tear down the previous attempt. Without this, port 8888
// would be stuck until the timeout fired.
let pendingOAuth = null;

function teardownPendingOAuth(reason = 'superseded') {
  if (!pendingOAuth) return;
  try {
    if (pendingOAuth.server?.listening) pendingOAuth.server.close();
  } catch { /* ignore */ }
  if (pendingOAuth.timer) {
    try { clearTimeout(pendingOAuth.timer); } catch { /* ignore */ }
  }
  console.log('[spotify-oauth] teardown:', reason);
  pendingOAuth = null;
}

ipcMain.handle('spotify:beginUserAuth', async () => {
  try {
    if (!spotifyCredentialsConfigured()) {
      return {
        ok: false,
        error: 'Save your Spotify Client ID and Secret first, then connect your account.',
      };
    }
    // Cancel any previous pending attempt — only one in-flight at a time.
    teardownPendingOAuth('new attempt started');

    const { verifier, challenge } = generatePkcePair();
    const state = generateOAuthState();
    const authorizeUrl = buildAuthorizeUrl({ challenge, state });

    // Start the loopback server BEFORE we open the browser. If port
    // 8888 is already in use (e.g. user has another OAuth dev tool
    // running), surface that as a clear error instead of opening
    // a browser that will fail to redirect.
    const server = http.createServer((req, res) => {
      const send = (status, html) => {
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      };
      try {
        // Use a placeholder origin only to satisfy URL parsing — we
        // only care about the path + query.
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname !== '/callback') {
          send(404, '<h1>Not found</h1>');
          return;
        }
        const returnedState = url.searchParams.get('state');
        const code = url.searchParams.get('code');
        const errParam = url.searchParams.get('error');
        if (errParam) {
          send(400, `<h1>Spotify auth canceled</h1><p>${errParam}</p><p>You can close this tab.</p>`);
          teardownPendingOAuth(`spotify returned error: ${errParam}`);
          mainWindow?.webContents.send('spotify:userAuthChanged', {
            connected: false, error: errParam,
          });
          return;
        }
        if (!returnedState || returnedState !== state) {
          send(400, '<h1>State mismatch</h1><p>This may be a stale or hijacked redirect. Please try again from Immerse.</p>');
          teardownPendingOAuth('state mismatch');
          return;
        }
        if (!code) {
          send(400, '<h1>Missing code</h1>');
          teardownPendingOAuth('missing code');
          return;
        }
        // Exchange asynchronously, but reply to the browser BEFORE
        // awaiting the exchange — keeps the browser snappy and avoids
        // a "this page took too long to load" if Spotify's token
        // endpoint is slow.
        send(200, `
          <!doctype html>
          <html><head><meta charset="utf-8"><title>Immerse</title>
          <style>
            body { font-family: -apple-system, system-ui, sans-serif;
                   background: #0a0a0a; color: #fff;
                   display: flex; align-items: center; justify-content: center;
                   height: 100vh; margin: 0; }
            .card { text-align: center; max-width: 360px; padding: 24px; }
            h1 { font-size: 20px; margin: 0 0 12px; color: #1db954; }
            p { font-size: 14px; color: rgba(255,255,255,0.7); margin: 8px 0; }
          </style></head>
          <body><div class="card">
            <h1>Spotify connected \u2713</h1>
            <p>You can close this tab and return to Immerse.</p>
          </div></body></html>
        `);
        // Now exchange and notify the renderer.
        exchangeAuthCode({ code, verifier })
          .then((tok) => {
            console.log('[spotify-oauth] connected as', tok.displayName || tok.userId || '(unknown)');
            mainWindow?.webContents.send('spotify:userAuthChanged', {
              connected: true,
              displayName: tok.displayName || '',
              userId: tok.userId || '',
            });
          })
          .catch((e) => {
            console.error('[spotify-oauth] exchange failed:', e);
            mainWindow?.webContents.send('spotify:userAuthChanged', {
              connected: false,
              error: String(e?.message || e),
            });
          })
          .finally(() => teardownPendingOAuth('exchange complete'));
      } catch (e) {
        send(500, '<h1>Server error</h1>');
        console.error('[spotify-oauth] handler threw:', e);
        teardownPendingOAuth('handler threw');
      }
    });

    // Bind explicitly to 127.0.0.1 (not '0.0.0.0', not 'localhost').
    // Spotify only allows loopback addresses in this exact form, and
    // 'localhost' resolves to ::1 first on some Ubuntu setups which
    // causes the browser redirect to land somewhere we're not listening.
    await new Promise((resolve, reject) => {
      const onError = (err) => {
        server.removeListener('listening', onListening);
        if (err && err.code === 'EADDRINUSE') {
          reject(new Error(`Port ${SPOTIFY_OAUTH_PORT} is already in use. Close whatever is using it (often another OAuth tool) and try again.`));
        } else {
          reject(err);
        }
      };
      const onListening = () => {
        server.removeListener('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(SPOTIFY_OAUTH_PORT, '127.0.0.1');
    });

    // 5-minute safety timer — if the user wanders off or denies the
    // request silently, the server doesn't sit forever holding the port.
    const timer = setTimeout(() => {
      console.warn('[spotify-oauth] timed out waiting for callback');
      teardownPendingOAuth('timeout');
      mainWindow?.webContents.send('spotify:userAuthChanged', {
        connected: false, error: 'Authorization timed out. Please try again.',
      });
    }, 5 * 60 * 1000);

    pendingOAuth = { server, timer, verifier, state };

    // Open the user's default browser. Don't await — shell.openExternal
    // resolves only after the OS confirms it dispatched the URL, which
    // is fine, but on Linux it can be slow if xdg-open has to figure
    // out the default browser. We catch failures via the .catch below.
    shell.openExternal(authorizeUrl).catch((e) => {
      console.error('[spotify-oauth] openExternal failed:', e);
      teardownPendingOAuth('openExternal failed');
      mainWindow?.webContents.send('spotify:userAuthChanged', {
        connected: false,
        error: 'Could not open your browser. Copy this URL manually: ' + authorizeUrl,
      });
    });

    return { ok: true };
  } catch (e) {
    teardownPendingOAuth('beginUserAuth threw');
    return { ok: false, error: String(e?.message || e) };
  }
});

ipcMain.handle('spotify:userAuthState', () => {
  const tok = loadUserToken();
  if (!tok) return { connected: false };
  return {
    connected: true,
    displayName: tok.displayName || '',
    userId: tok.userId || '',
    expiresAt: tok.expiresAt || 0,
    scope: tok.scope || '',
  };
});


/**
 * Return the connected user's playlists (owned + followed). Used by the
 * Find tab's playlist picker. Requires the user OAuth token — the
 * client-credentials flow cannot read user-scoped endpoints.
 *
 * Paginates at 50/page (Spotify max for this endpoint). Returns up to
 * 500 playlists, which is plenty for any normal user.
 */
ipcMain.handle('spotify:getMyPlaylists', async () => {
  try {
    const token = await getValidUserToken();
    if (!token) {
      return {
        ok: false,
        error: 'Connect your Spotify account in Settings first.',
        needsAuth: true,
      };
    }
    const all = [];
    let url = 'https://api.spotify.com/v1/me/playlists?limit=50';
    let pageCount = 0;
    while (url && pageCount < 10) { // 10 pages * 50 = 500 playlists cap
      const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) {
        const txt = await r.text().catch(() => '');
        if (r.status === 401) {
          // Token went stale between getValidUserToken and the call.
          // Clear it so the next attempt forces a reconnect rather
          // than silently retrying with a dead token.
          clearUserToken();
          return { ok: false, error: 'Your Spotify session expired. Reconnect in Settings.', needsAuth: true };
        }
        return { ok: false, error: `Spotify /me/playlists error ${r.status}: ${txt.slice(0, 200)}` };
      }
      const data = await r.json();
      const items = Array.isArray(data.items) ? data.items : [];
      for (const p of items) {
        if (!p?.id) continue;
        all.push({
          id: p.id,
          name: p.name || 'Untitled',
          description: p.description || '',
          owner: p.owner?.display_name || p.owner?.id || '',
          ownerId: p.owner?.id || '',
          // Cover image: pick smallest (third image, typically 60-64px)
          // for picker thumbnails when present, otherwise fall back to
          // the largest. May be empty for brand-new playlists with no
          // tracks (Spotify generates covers from track art).
          imageUrl: p.images?.[2]?.url || p.images?.[1]?.url || p.images?.[0]?.url || '',
          // Total tracks: post-Feb-2026 lives under `items.total`;
          // pre-Feb apps still get `tracks.total`. Read either.
          totalTracks: p.items?.total ?? p.tracks?.total ?? 0,
          collaborative: !!p.collaborative,
          public: p.public !== false,
          spotifyUrl: p.external_urls?.spotify || '',
        });
      }
      url = data.next || null;
      pageCount++;
    }
    return { ok: true, playlists: all };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});

ipcMain.handle('spotify:search', async (event, query) => {
  const q = String(query || '').trim();
  if (!q) return [];
  const cached = getSearchCache('tracks', q);
  if (cached) return cached;
  const hs = await viaHelper('tracks', q);
  if (hs) { setSearchCache('tracks', q, hs); return hs; }
  const pf = await viaPathfinder('tracks', q);
  if (pf) { setSearchCache('tracks', q, pf); return pf; }
  // Spotify → Deezer. Deezer is the fallback because it needs no auth,
  // has ~25x Spotify's rate-limit headroom, and still carries real
  // release dates, track/disc numbers and ISRCs. The
  // renderer is notified via metadata:providerSwitched so it can show
  // which source the results came from.
  if (spotifyCredentialsConfigured()) {
    try {
      const r = await spotifySearchTracks(q);
      if (Array.isArray(r) && r.length) {
        setSearchCache('tracks', q, r);
        return r;
      }
      // Empty result — try the account, then iTunes, rather than returning nothing.
      const acct = await viaAccount('tracks', q);
      if (acct) { setSearchCache('tracks', q, acct); return acct; }
      const it = await itunesSearchTracks(q);
      return it.length ? it : r;
    } catch (e) {
      const acct = await viaAccount('tracks', q);
      if (acct) { setSearchCache('tracks', q, acct); return acct; }
      emitFallbackNotice('itunes', isRateLimitError(e) ? 'ratelimit' : 'spotifyerror');
      return itunesSearchTracks(q);
    }
  }
  const acct = await viaAccount('tracks', q);
  if (acct) { setSearchCache('tracks', q, acct); return acct; }
  emitFallbackNotice('itunes', 'nocreds');
  return itunesSearchTracks(q);
});

ipcMain.handle('spotify:searchAlbums', async (event, query) => {
  const q = String(query || '').trim();
  if (!q) return [];
  const cached = getSearchCache('albums', q);
  if (cached) return cached;
  const hs = await viaHelper('albums', q);
  if (hs) { setSearchCache('albums', q, hs); return hs; }
  const pf = await viaPathfinder('albums', q);
  if (pf) { setSearchCache('albums', q, pf); return pf; }
  if (spotifyCredentialsConfigured()) {
    try {
      const r = await spotifySearchAlbums(q);
      if (Array.isArray(r) && r.length) {
        setSearchCache('albums', q, r);
        return r;
      }
      const acct = await viaAccount('albums', q);
      if (acct) { setSearchCache('albums', q, acct); return acct; }
      const it = await itunesSearchAlbums(q);
      return it.length ? it : r;
    } catch (e) {
      const acct = await viaAccount('albums', q);
      if (acct) { setSearchCache('albums', q, acct); return acct; }
      emitFallbackNotice('itunes', isRateLimitError(e) ? 'ratelimit' : 'spotifyerror');
      return itunesSearchAlbums(q);
    }
  }
  const acct = await viaAccount('albums', q);
  if (acct) { setSearchCache('albums', q, acct); return acct; }
  emitFallbackNotice('itunes', 'nocreds');
  return itunesSearchAlbums(q);
});

ipcMain.handle('spotify:albumTracks', async (event, albumId) => {
  const id = String(albumId || '').trim();
  if (!id) return { album: '', artists: '', albumArtUrl: '', tracks: [] };
  // Fallback-provider albums carry a prefix on their ID (set in the
  // respective search mappers) so we can route them back to the provider
  // that produced them instead of Spotify's album endpoint.
  if (id.startsWith(ITUNES_ID_PREFIX)) {
    return itunesGetAlbumTracks(id.slice(ITUNES_ID_PREFIX.length));
  }
  const cached = getAlbumTracksCache(id);
  /* Until Spotify fills an album in, it lists the songs it's still hiding
     as "Track 1", "Track 2"… A copy saved before the release moment, or one
     still showing those, is asked for again (and replaces the old copy), so
     the real titles show the moment Spotify has them. */
  if (cached && albumIsSettled(id, cached, albumTracksCache[id]?.at)) return cached;
  const pre = preReleaseAlbums.get(id);
  if (pre && !savedBeforeRelease(id, pre) && Date.now() - pre.at < EMPTY_ALBUM_TTL_MS) return pre.data;
  /* An album with no songs yet (one still counting down) is remembered for
     a while too, or every open walks all three routes again to learn the
     same nothing. */
  const empty = emptyAlbums.get(id);
  if (empty && !savedBeforeRelease(id, empty) && Date.now() - empty.at < EMPTY_ALBUM_TTL_MS) return empty.data;
  /* With the full Spotify account connected, its token goes first — it isn't
     held to Developer Mode's quota — and the Client ID route is the fallback.
     Either way a failure in one doesn't blank the tracklist. */
  let data = null;
  let helperAnswered = false;
  if (partnerState().connected) {
    // The helper's session first (no Web API quota), then the account's Web API.
    try { data = await helperAlbum(id); helperAnswered = !!(data && (data.album || data.name)); } catch (e) { console.warn('[spotify:albumTracks] helper route failed:', e?.message || e); }
    /* The helper found the album and it has no songs: that's the answer
       (an album not out yet), not a failure for the other routes to retry. */
    if (!data?.tracks?.length && !helperAnswered) {
      try { data = await partnerAlbumTracks(id); } catch (e) { console.warn('[spotify:albumTracks] account route failed:', e?.message || e); }
    }
  }
  if (!data?.tracks?.length && !helperAnswered) {
    try { data = await spotifyGetAlbumTracks(id); } catch (e) {
      if (!data) throw e;
    }
  }
  if (data?.tracks?.length && !albumIsOut(id, data.releaseDate)) {
    /* Not out yet. The helper marks the songs still held back (notOut) and
       hands over the released copy of any that are already out as singles.
       Kept only briefly, since songs get revealed on the way to release
       day. (No Web API call here: its shared rate limit tripped, and its
       is_playable said no to singles that were already out.) */
    const held = data.tracks.filter((t) => t.notOut).length;
    console.log(`[spotify:albumTracks] ${id} not out yet (${data.releaseDate || 'no date'}): ${data.tracks.length - held} of ${data.tracks.length} songs playable`);
    preReleaseAlbums.set(id, { at: Date.now(), data });
    return data;
  }
  // Out: every song plays, whatever a stale flag says.
  if (data?.tracks?.some((t) => t.notOut)) data = { ...data, tracks: data.tracks.map((t) => ({ ...t, notOut: false })) };
  /* Out, but Spotify still has its placeholder titles up: not kept, so the
     next look (the release-moment refresh's follow-up, or opening it again)
     gets the real ones. */
  if (data?.tracks?.length && albumIsSettled(id, data)) setAlbumTracksCache(id, data);
  else if (data && !data.tracks?.length) emptyAlbums.set(id, { at: Date.now(), data });
  return data;
});
const EMPTY_ALBUM_TTL_MS = 10 * 60 * 1000;
const emptyAlbums = new Map();
const preReleaseAlbums = new Map();
/** When an album comes out for you: the exact moment its countdown gave,
 *  else midnight of its release day where you are, which is when Spotify
 *  puts it out. (By UTC's date it read as out from the evening before in
 *  the Americas, while Spotify still had its songs hidden.) */
function releaseAt(id, date) {
  const exact = releaseMomentFor(id);
  if (exact != null) return exact;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
}
/** Out for certain: its release moment has come, or a year gone by.
 *  Anything less sure (a date ahead, just a year, no date) keeps the
 *  helper's per-song notOut marks and is checked again in 10 minutes. */
function albumIsOut(id, date) {
  const at = releaseAt(id, date);
  if (at != null) return Date.now() >= at;
  const d = String(date || '');
  return /^\d{4}/.test(d) && Number(d.slice(0, 4)) < new Date().getFullYear();
}
/** A cache entry from before the album came out, now that it has. */
function savedBeforeRelease(id, entry) {
  const at = releaseAt(id, entry?.data?.releaseDate);
  return at != null && Date.now() >= at && Number(entry.at) < at;
}
/** A tracklist that can be kept for the month: out, saved after it came
 *  out, and with every title filled in. */
function albumIsSettled(id, data, savedAt = Date.now()) {
  if (!data?.tracks?.length || hasPlaceholderTitles(data.tracks)) return false;
  if (!albumIsOut(id, data.releaseDate)) return false;
  const at = releaseAt(id, data.releaseDate);
  return at == null || Number(savedAt) >= at;
}



// Session-scoped caches for Spotify enrichment lookups. When the user
// imports a whole album (or re-runs an album sync), every track shares
// the same album metadata and most share the same primary artist —
// caching these avoids hammering Spotify with redundant requests.
// All maps are reset on process restart; that's fine because they're a
// network optimization, not state we need to persist.
const spotifyTrackCache = new BoundedMap(3000);   // trackId  → mapped track row or null
const spotifyArtistCache = new BoundedMap(1000);  // artistId → mapped artist row or null

async function getCachedSpotifyTrack(trackId) {
  if (!trackId) return null;
  if (spotifyTrackCache.has(trackId)) return spotifyTrackCache.get(trackId);
  const data = await spotifyGetTrack(trackId);
  spotifyTrackCache.set(trackId, data);
  return data;
}

async function getCachedSpotifyArtist(artistId) {
  if (!artistId) return null;
  if (spotifyArtistCache.has(artistId)) return spotifyArtistCache.get(artistId);
  const data = await spotifyGetArtist(artistId);
  spotifyArtistCache.set(artistId, data);
  return data;
}

/**
 * Normalize a Spotify-style ISO release-date string ("2023-04-15",
 * "2023-04", or "2023") into a 4-digit year. Returns null when the
 * input doesn't carry one.
 */
function yearFromReleaseDate(s) {
  if (typeof s !== 'string' || s.length < 4) return null;
  const m = s.match(/^(\d{4})/);
  if (!m) return null;
  const y = Number(m[1]);
  return Number.isFinite(y) && y >= 1000 && y <= 9999 ? y : null;
}

/**
 * Pick a single primary genre from Spotify's artist.genres list. Spotify
 * returns broad descriptors like ["pop punk", "emo", "metalcore"] — we
 * take the first one (Spotify's primary classification) and title-case
 * it for display. Returns '' when the list is empty.
 *
 * Title case for "pop punk" → "Pop Punk", "rap" → "Rap", "dance pop"
 * → "Dance Pop". Common lowercased connectors like "and" stay lowercase.
 */
function pickPrimaryGenre(genres) {
  if (!Array.isArray(genres) || genres.length === 0) return '';
  const raw = String(genres[0] || '').trim();
  if (!raw) return '';
  const connectors = new Set(['and', 'of', 'the', 'a', 'an']);
  return raw
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => {
      if (i > 0 && connectors.has(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}


/**
 * Import a track from a specific YouTube video ID, bypassing tier matching.
 * Used by the manual-pick modal: when an automatic import fails and the
 * user picks one of the surfaced candidates, we call this with the video ID
 * plus the original Spotify/iTunes metadata (so the imported track gets
 * the right title, artist, album art, track number, explicit flag, etc.).
 */
/**
 * Search YouTube for candidates without downloading. Used when the
 * "Always show video picker" setting is on — every import opens the picker
 * first regardless of whether tier matching would have succeeded.
 */
ipcMain.handle('youtube:searchCandidates', async (event, { artists, title, customQuery } = {}) => {
  try {
    const cleanCustom = String(customQuery || '').trim();
    // Either a default search (artists+title required) or a custom query
    // (just the query string). Custom takes precedence when provided.
    if (!cleanCustom && !title) return { ok: false, error: 'Missing title.' };
    const candidates = await searchCandidatesForPicker({
      artists: String(artists || '').trim(),
      title: String(title || '').trim(),
      customQuery: cleanCustom,
    });
    return { ok: true, candidates };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});

ipcMain.handle('import:fromYoutubeId', async (event, { videoId, meta } = {}) => {
  try {
    if (!videoId || typeof videoId !== 'string') {
      return { ok: false, error: 'Missing video ID.' };
    }
    await ensureLibraryOpen();
    const title = String(meta?.title || '').trim();
    const artists = String(meta?.artists || '').trim();
    const album = String(meta?.album || '').trim();
    const albumArtUrl = String(meta?.albumArtUrl || '').trim();
    const durationMs = Number(meta?.durationMs);
    const spotifyIdRaw = String(meta?.spotifyId || '').trim();
    const realSpotifyId = spotifyIdRaw && !spotifyIdRaw.includes(':') ? spotifyIdRaw : '';

    // Same enrichment pattern as import:fromSpotifyYoutube — see comment
    // there for the rationale. The two handlers diverge only in HOW the
    // audio is downloaded (search-query vs explicit video ID); the
    // metadata pipeline is identical.
    let trackNumber = Number.isFinite(Number(meta?.trackNumber)) && Number(meta.trackNumber) > 0
      ? Number(meta.trackNumber) : null;
    let discNumber = Number.isFinite(Number(meta?.discNumber)) && Number(meta.discNumber) > 0
      ? Number(meta.discNumber) : null;
    let explicitMeta = typeof meta?.explicit === 'boolean' ? meta.explicit : null;
    let year = (() => {
      const y = Number(meta?.year);
      return Number.isFinite(y) && y >= 1000 && y <= 9999 ? Math.floor(y) : null;
    })();
    let genre = typeof meta?.genre === 'string' ? meta.genre.trim() : '';

    const needsEnrichment = !!realSpotifyId && (
      trackNumber == null
      || discNumber == null
      || explicitMeta == null
      || year == null
      || !genre
    );
    if (needsEnrichment) {
      try {
        const enriched = await getCachedSpotifyTrack(realSpotifyId);
        if (enriched) {
          if (trackNumber == null && enriched.trackNumber) trackNumber = enriched.trackNumber;
          if (discNumber == null && enriched.discNumber) discNumber = enriched.discNumber;
          if (explicitMeta == null) explicitMeta = enriched.explicit;
          if (year == null) year = yearFromReleaseDate(enriched.releaseDate);
          if (!genre && enriched.primaryArtistId) {
            const artistData = await getCachedSpotifyArtist(enriched.primaryArtistId);
            genre = pickPrimaryGenre(artistData?.genres);
          }
        }
      } catch (e) {
        console.log('[import] spotify enrichment failed (non-fatal):', String(e?.message || e));
      }
    }

    if (!title) return { ok: false, error: 'Missing title.' };

    const filePath = await downloadYoutubeAudioById(videoId);
    const parsed = await parseAudioFileToTrack(filePath);
    const durationFromFile = typeof parsed.duration === 'number' && parsed.duration > 0 ? parsed.duration : 0;
    const durationFromSpotify = Number.isFinite(durationMs) && durationMs > 0 ? durationMs / 1000 : 0;
    const duration = durationFromFile > 0 ? durationFromFile : durationFromSpotify;

    let coverStored = null;
    if (albumArtUrl) {
      try {
        coverStored = (await fetchSpotifyCoverAsDataUrl(albumArtUrl)) || albumArtUrl;
      } catch {
        coverStored = albumArtUrl;
      }
    }

    const fileGenre = String(parsed.genre || '').trim();
    const useFileGenre = !genre && fileGenre && fileGenre.toLowerCase() !== 'music';

    const track = {
      id: newTrackId(),
      filePath: parsed.filePath,
      duration,
      title,
      artist: artists || 'Unknown Artist',
      album: album || 'Unknown Album',
      // Keep a remote URL for Discord RPC dynamic artwork when available.
      // UI artwork still uses coverArt (which may be a stored data URL).
      coverArtUrl: albumArtUrl || coverStored,
      coverArt: coverStored,
      trackNumber: trackNumber != null ? trackNumber : (parsed.trackNumber ?? null),
      discNumber: discNumber != null ? discNumber : (parsed.discNumber ?? null),
      year: year != null ? year : (parsed.year ?? null),
      genre: genre || (useFileGenre ? fileGenre : ''),
      explicit: explicitMeta,
    };
    await upsertTracks([track]);
    return { ok: true, track };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});

/* =========================================================================
 *  Soulseek integration
 *
 *  Handlers exposed to the renderer for the Soulseek tab:
 *    soulseek:credsState  — { configured }
 *    soulseek:getCreds    — { username, password }
 *    soulseek:setCreds    — persist creds
 *    soulseek:status      — { state, configured, error }
 *    soulseek:test        — proactively open the connection
 *    soulseek:disconnect  — drop the connection
 *    soulseek:search      — { ok, results, albums }
 *    soulseek:download    — single-file download + Spotify metadata cross-check
 *    soulseek:downloadAlbum — multi-file sequential download (same user/folder)
 *    soulseek:cancelDownload — cancel an in-flight download (real cancel,
 *                              destroys the stream)
 *
 *  Progress events stream back on 'soulseek:downloadProgress':
 *    { id, state: 'downloading'|'done'|'failed',
 *      bytes, totalBytes, pct, throughputBps, error?, track?, label? }
 *
 *  For album downloads, progress is per-track keyed by the track's row id,
 *  plus an aggregate 'soulseek:albumProgress' event with overall %.
 *
 *  Metadata Cross-Check
 *  --------------------
 *  After a Soulseek file lands, we parse its embedded tags. If Spotify
 *  credentials are configured, we then search Spotify for "title + artist"
 *  and, if there's a confident match, overwrite our metadata with
 *  Spotify's canonical values (title, artist, album, year, track number,
 *  cover art). Tags from a random Soulseek share are often wrong, partial,
 *  or formatted weirdly; Spotify gives consistent metadata across the
 *  library. If Spotify isn't configured or doesn't match, we keep the
 *  embedded tags.
 * ========================================================================= */

// Throttle progress emissions per-download. Every chunk that arrives
// fires onProgress, which on a fast download (1MB/s+) can be 30-100
// events per second. That floods IPC and forces React to re-evaluate
// memoization shallow-compares constantly. We rate-limit to ~5/sec per
// download, which is visually identical for a progress bar (the human
// eye doesn't notice the difference past ~10 Hz) and ~95% less render
// work. Terminal states ('done' / 'failed') always pass through
// immediately — they're rare and the renderer needs them to update
// button labels.
const lastProgressEmitAt = new Map(); // id → last emit timestamp
const PROGRESS_EMIT_INTERVAL_MS = 200;

function emitSoulseekProgress(payload) {
  if (payload && payload.id && payload.state === 'downloading') {
    const now = Date.now();
    const last = lastProgressEmitAt.get(payload.id) || 0;
    if (now - last < PROGRESS_EMIT_INTERVAL_MS) return;
    lastProgressEmitAt.set(payload.id, now);
  } else if (payload && payload.id) {
    // Terminal state — clear the throttle entry. Lets a subsequent
    // restart of the same row download cleanly.
    lastProgressEmitAt.delete(payload.id);
  }
  try {
    mainWindow?.webContents.send('soulseek:downloadProgress', payload);
  } catch { /* window may be closed */ }
}

function emitSoulseekAlbumProgress(payload) {
  try {
    mainWindow?.webContents.send('soulseek:albumProgress', payload);
  } catch { /* window may be closed */ }
}


ipcMain.handle('soulseek:credsState', () => ({ configured: soulseekCredentialsConfigured() }));
ipcMain.handle('soulseek:setCreds', (event, { username, password }) => {
  if (!username || !password) {
    return { ok: false, error: 'Username and password are required.' };
  }
  saveSoulseekCredentials({ username: String(username), password: String(password) });
  return { ok: true };
});
ipcMain.handle('soulseek:status', () => soulseekStatus());
ipcMain.handle('soulseek:test', async () => soulseekTestConnection());
ipcMain.handle('soulseek:disconnect', () => soulseekDisconnect());

/* ---------- Album art lookup ----------
 *
 * Soulseek's search protocol doesn't return cover art. To render real
 * album thumbnails in the search results, we batch-look-up Spotify for
 * each unique album in the results. Caching by (artist + name) keeps
 * repeated searches fast and avoids burning the Spotify rate limit
 * (~180 req/min on free tier).
 *
 * The handler takes a list of { key, query } pairs where `key` is an
 * opaque identifier the renderer uses to match results back, and
 * `query` is what to look up (typically the album folder name).
 *
 * Returns { artByKey: { [key]: imageUrl | null } }. Misses (no match
 * found, or Spotify not configured) come back as null so the renderer
 * keeps its gradient placeholder.
 */

 // normalized query → imageUrl | null



ipcMain.handle('soulseek:search', async (event, query) => {
  try {
    const q = String(query || '').trim();
    if (!q) return { ok: true, results: [], albums: [] };
    const { results, albums } = await soulseekSearch(q, { filter: true });
    return { ok: true, results, albums };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});

/* The Soulseek search mode: answers stream back on 'soulseek:searchUpdate'
   as { searchId, results, folders, peers, fileCount, done } while peers
   reply, and the call resolves with the last of them. */
ipcMain.handle('soulseek:searchLive', async (event, params = {}) => {
  const searchId = String(params.searchId || '');
  const query = String(params.query || '').trim();
  const sender = event.sender;
  const send = (snap) => {
    try { if (!sender.isDestroyed()) sender.send('soulseek:searchUpdate', snap); } catch { /* window gone */ }
  };
  try {
    const last = await soulseekSearchLive(query, {
      searchId, onUpdate: send, artist: String(params.artist || ''), rest: String(params.rest || ''),
    });
    return { ok: true, ...last };
  } catch (e) {
    const error = String(e?.message || e);
    send({ searchId, error, done: true, results: [], folders: [], peers: 0, fileCount: 0 });
    return { ok: false, searchId, error };
  }
});

ipcMain.handle('soulseek:cancelSearch', (event, searchId) => soulseekCancelLiveSearch(searchId));

/* Everything in one peer's folder, not only the files a search matched. */
ipcMain.handle('soulseek:folder', async (event, params = {}) => {
  try {
    return await soulseekBrowseFolder({ user: params.user, folder: params.folder });
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});

ipcMain.handle('soulseek:cancelDownload', (event, id) => {
  const ok = soulseekCancelDownload(String(id || ''));
  return { ok };
});

/* ---------- Helpers for metadata cross-check ---------- */

/** Trivial string normalisation for fuzzy comparison. */
function normalizeTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')   // drop (feat. ...) and [Bonus Track] noise
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Try to match a parsed audio file against Spotify. Returns the canonical
 * metadata if confident, else null. Confidence rules: normalised title
 * must be a substring of (or equal to) the Spotify track's normalised
 * title in either direction, AND the artist must overlap (one of our
 * artist tokens appears in their artist tokens, or vice versa).
 *
 * Among matching candidates, prefer one with `explicit: true`. This
 * matters because Spotify often returns BOTH versions of a song (the
 * original explicit and a clean radio edit) and the renderer's logic
 * used to stop at the first hit — which was often the radio edit,
 * causing songs the user definitely has the explicit version of to
 * end up flagged clean. Bias toward explicit, since:
 *   1. Most pirated/downloaded files are the explicit version (radio
 *      edits are rarer in the wild).
 *   2. The "explicit" flag in the library is intended as a *capability
 *      indicator* ("this song exists with explicit content") rather
 *      than a per-file confirmation. Marking E for a song that has an
 *      explicit version is correct in the common case.
 *
 * If Spotify isn't configured or the search errors, returns null silently.
 */
async function spotifyCrossCheck({ title, artist, album }) {
  if (!spotifyCredentialsConfigured()) return null;
  const titleQ = (title || '').trim();
  const artistQ = (artist || '').trim();
  if (!titleQ) return null;

  // Build a Spotify search. Prefer "track + artist" since title-only
  // matches return too many cover versions.
  const q = artistQ ? `${titleQ} ${artistQ}` : titleQ;
  let candidates;
  try {
    candidates = await spotifySearchTracks(q);
  } catch (e) {
    // Re-throw rate-limit errors so callers (e.g. the rescan loop) can
    // back off explicitly. Every other error is "this track couldn't
    // be looked up" and should fall through to null — we don't want to
    // bail the entire rescan because one track had a weird title.
    const msg = String(e?.message || e);
    if (msg.includes('429')) throw e;
    return null;
  }
  if (!Array.isArray(candidates) || !candidates.length) return null;

  const myTitle = normalizeTitle(titleQ);
  const myArtist = normalizeTitle(artistQ);
  const myArtistTokens = new Set(myArtist.split(' ').filter(Boolean));

  // Collect EVERY matching candidate (within the top 5), not just the
  // first. Then pick: explicit-version preferred, otherwise the first
  // match.
  const matches = [];
  for (const cand of candidates.slice(0, 5)) {
    const candTitle = normalizeTitle(cand.title || cand.name || '');
    const candArtist = normalizeTitle(cand.artists || cand.artist || '');
    const candArtistTokens = new Set(candArtist.split(' ').filter(Boolean));
    if (!candTitle) continue;

    const titleMatches = candTitle === myTitle
      || candTitle.includes(myTitle)
      || myTitle.includes(candTitle);
    if (!titleMatches) continue;

    // Artist overlap check. Skip if we had no artist tag and the title
    // is short (too risky to match without artist).
    let artistMatches = !artistQ;
    if (!artistMatches) {
      for (const t of myArtistTokens) {
        if (t.length >= 3 && candArtistTokens.has(t)) { artistMatches = true; break; }
      }
      if (!artistMatches) {
        for (const t of candArtistTokens) {
          if (t.length >= 3 && myArtistTokens.has(t)) { artistMatches = true; break; }
        }
      }
    }
    if (!artistMatches) continue;

    matches.push(cand);
  }

  if (matches.length === 0) return null;

  // Prefer the explicit version when multiple candidates pass.
  const explicitMatch = matches.find((c) => c.explicit === true);
  if (explicitMatch) return explicitMatch;

  // Otherwise fall back to the first match (preserves prior behavior
  // for songs where no explicit version exists).
  return matches[0];
}

/**
 * Run a downloaded Soulseek file through the full save pipeline:
 *   parse tags → optional Spotify cross-check → assemble track → upsert.
 * Returns { ok, track } on success.
 */
async function ingestSoulseekFile({ downloadedPath, originalFilename }) {
  const parsed = await parseAudioFileToTrack(downloadedPath);
  parsed.filePath = await playablePath(downloadedPath, { replace: true });
  const duration = typeof parsed.duration === 'number' && parsed.duration > 0
    ? parsed.duration : 0;

  // Filename fallback for missing tags.
  const filenameFallback = (originalFilename || path.basename(downloadedPath))
    .replace(/\.[^.]+$/, '')
    .replace(/^\d+[\s.\-_]+/, '')
    .replace(/[_]+/g, ' ')
    .trim();

  let title = (parsed.title || '').trim() || filenameFallback || 'Unknown Title';
  let artist = (parsed.artist || '').trim() || 'Unknown Artist';
  let album = (parsed.album || '').trim() || 'Unknown Album';
  let trackNumber = parsed.trackNumber ?? null;
  let discNumber = parsed.discNumber ?? null;
  let year = parsed.year ?? null;
  let coverArt = parsed.coverArt || null;
  let coverArtUrl = parsed.coverArtUrl || null;
  // Explicit flag. Read from the file's own tags first, but Soulseek-
  // sourced MP3/FLAC almost never has a usable explicit tag (ID3 has
  // no standard frame for it). The Spotify cross-check below overrides
  // this with the canonical answer per download — that's cheap (one
  // API call already running for cover/metadata anyway) and avoids
  // requiring the user to mark every soulseek download manually.
  //
  // The bulk rescan that hit Spotify per library track is gone (it was
  // the rate-limit risk in v1.0.5); manual control via the metadata
  // editor handles anything the cross-check misses.
  let explicit = typeof parsed.explicit === 'boolean' ? parsed.explicit : null;

  // Metadata cross-check. Tries Spotify first, falls back to iTunes
  // when Spotify is unconfigured or rate-limited. We pass the file's
  // real decoded duration — it's the strongest signal for the iTunes
  // matcher (separates the real track from live/remix versions).
  try {
    const cand = await crossCheckMetadata({
      title, artist, album,
      durationMs: duration > 0 ? Math.round(duration * 1000) : undefined,
    });
    if (cand) {
      title = (cand.title || cand.name || title).trim();
      artist = (cand.artists || cand.artist || artist).trim();
      album = (cand.album || album).trim();
      if (cand.trackNumber != null) trackNumber = cand.trackNumber;
      if (cand.discNumber != null) discNumber = cand.discNumber;
      if (cand.year != null) year = cand.year;
      // Explicit flag from whichever provider matched. Spotify gives a
      // boolean; iTunes gives true/false/null. Files almost never carry
      // a usable explicit tag of their own, so the provider value wins
      // when present.
      if (typeof cand.explicit === 'boolean') explicit = cand.explicit;
      const art = cand.albumArtUrl || cand.imageUrl;
      if (art) {
        const dataUrl = await fetchSpotifyCoverAsDataUrl(art);
        if (dataUrl) { coverArt = dataUrl; coverArtUrl = art; }
      }
    }
  } catch {
    // Cross-check is best-effort; never let it block a save.
  }

  const track = {
    id: newTrackId(),
    filePath: parsed.filePath,
    duration,
    title,
    artist,
    album,
    coverArt,
    coverArtUrl,
    trackNumber,
    discNumber,
    year,
    genre: parsed.genre || '',
    explicit,
  };

  const res = await upsertTracks([track]);
  if (!res.ok) return { ok: false, error: res.error || 'Could not save to library.' };
  return { ok: true, track };
}

/* ---------- Single-file download ---------- */

ipcMain.handle('soulseek:download', async (event, params = {}) => {
  const id = String(params.id || '');
  const user = String(params.user || '').trim();
  const filePath = String(params.filePath || '');
  const size = Number(params.size) || 0;
  const filename = String(params.filename || '').trim();

  if (!user || !filePath) {
    return { ok: false, error: 'Missing user or file path.' };
  }

  const outDir = path.join(app.getPath('userData'), 'streaming-imports');

  try {
    await ensureLibraryOpen();
    emitSoulseekProgress({ id, state: 'downloading', pct: 0, throughputBps: 0 });

    const downloadedPath = await soulseekDownload({
      id,
      user,
      filePath,
      size,
      outDir,
      onProgress: ({ bytes, totalBytes, pct, throughputBps }) => {
        emitSoulseekProgress({ id, state: 'downloading', bytes, totalBytes, pct, throughputBps });
      },
    });

    const ingest = await ingestSoulseekFile({ downloadedPath, originalFilename: filename });
    if (!ingest.ok) {
      emitSoulseekProgress({ id, state: 'failed', error: ingest.error });
      return { ok: false, error: ingest.error };
    }
    emitSoulseekProgress({ id, state: 'done', pct: 1, track: ingest.track });
    return { ok: true, track: ingest.track };
  } catch (e) {
    const msg = String(e?.message || e);
    emitSoulseekProgress({ id, state: 'failed', error: msg });
    return { ok: false, error: msg };
  }
});

/* ---------- Album download ---------- */

ipcMain.handle('soulseek:downloadAlbum', async (event, params = {}) => {
  const albumId = String(params.albumId || '');
  const tracks = Array.isArray(params.tracks) ? params.tracks : [];
  if (!albumId || !tracks.length) {
    return { ok: false, error: 'Missing album info.' };
  }

  const outDir = path.join(app.getPath('userData'), 'streaming-imports');

  try {
    await ensureLibraryOpen();
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }

  const total = tracks.length;
  let completed = 0;
  const successes = [];
  const failures = [];

  emitSoulseekAlbumProgress({
    albumId, state: 'downloading', completed: 0, total,
    currentFile: tracks[0]?.filename || '',
  });

  // Sequential download. Going parallel within a single Soulseek user
  // doesn't help (peers cap per-connection bandwidth, not total) and
  // increases the chance of "no slots" rejections mid-album.
  for (const t of tracks) {
    const id = String(t.id || '');
    const user = String(t.user || '').trim();
    const filePath = String(t.filePath || '');
    if (!user || !filePath) {
      failures.push({ id, error: 'Missing user or file path.' });
      completed++;
      emitSoulseekAlbumProgress({ albumId, state: 'downloading', completed, total, currentFile: t.filename || '' });
      continue;
    }

    emitSoulseekProgress({ id, state: 'downloading', pct: 0, throughputBps: 0 });
    emitSoulseekAlbumProgress({
      albumId, state: 'downloading', completed, total,
      currentFile: t.filename || soulseekBasenameLocal(filePath),
    });

    try {
      const downloadedPath = await soulseekDownload({
        id,
        user,
        filePath,
        size: Number(t.size) || 0,
        outDir,
        onProgress: ({ bytes, totalBytes, pct, throughputBps }) => {
          emitSoulseekProgress({ id, state: 'downloading', bytes, totalBytes, pct, throughputBps });
        },
      });
      const ingest = await ingestSoulseekFile({
        downloadedPath,
        originalFilename: t.filename || '',
      });
      if (ingest.ok) {
        successes.push(ingest.track);
        emitSoulseekProgress({ id, state: 'done', pct: 1, track: ingest.track });
      } else {
        failures.push({ id, error: ingest.error });
        emitSoulseekProgress({ id, state: 'failed', error: ingest.error });
      }
    } catch (e) {
      const msg = String(e?.message || e);
      failures.push({ id, error: msg });
      emitSoulseekProgress({ id, state: 'failed', error: msg });
      // If this track failed because the user went offline, don't keep
      // hammering — bail the rest of the album.
      if (/offline|unreach|not exist/i.test(msg)) {
        emitSoulseekAlbumProgress({
          albumId, state: 'failed', completed, total,
          error: `User went offline mid-album. ${successes.length} of ${total} tracks saved.`,
        });
        return {
          ok: successes.length > 0,
          tracks: successes,
          failures,
          partial: true,
          error: `User went offline. Got ${successes.length} of ${total} tracks.`,
        };
      }
    }
    completed++;
  }

  emitSoulseekAlbumProgress({
    albumId, state: 'done', completed, total,
    successCount: successes.length, failCount: failures.length,
  });
  return {
    ok: successes.length > 0,
    tracks: successes,
    failures,
    partial: failures.length > 0,
  };
});

// Local copy of soulseekBasename — soulseekClient exports it but it's
// only used in error messages here, and re-importing it pollutes the
// top-of-file. Mini duplicate is fine.
function soulseekBasenameLocal(p) {
  const norm = String(p || '').replace(/\\/g, '/');
  const i = norm.lastIndexOf('/');
  return i === -1 ? norm : norm.slice(i + 1);
}

/* =========================================================================
 *  Spotify playlist import
 *
 *  Two handlers:
 *    spotify:fetchPlaylist  — parse a URL/ID, fetch metadata + track list
 *                             from Spotify, return shape ready for review
 *    playlist:importBatch   — loop through a chosen track list, importing
 *                             each via the existing yt-dlp pipeline or
 *                             Soulseek search. Emits progress on
 *                             'playlist:importProgress' channel.
 *
 *  Conflict detection happens BEFORE import starts: we check the library
 *  for existing tracks with the same title+artist and return them to the
 *  renderer for review. The user can then choose to skip / redownload /
 *  selectively import on a per-track basis from the renderer side.
 *
 *  We don't create an Immerse playlist on the user's behalf — they just
 *  end up with N new tracks in their library. The renderer can offer a
 *  playlist-creation affordance separately if desired.
 * ========================================================================= */

/**
 * Parse a Spotify playlist URL or raw ID, return the 22-char playlist ID
 * or null if not parseable. Accepts:
 *   - https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M
 *   - https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc
 *   - spotify:playlist:37i9dQZF1DXcBWIGoYBM5M
 *   - 37i9dQZF1DXcBWIGoYBM5M (raw ID)
 */
function parseSpotifyPlaylistId(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  // Already a bare 22-char base62 ID
  if (/^[a-zA-Z0-9]{22}$/.test(s)) return s;
  // URL form
  const urlMatch = s.match(/playlist[/:]([a-zA-Z0-9]{22})/);
  if (urlMatch) return urlMatch[1];
  return null;
}

ipcMain.handle('spotify:fetchPlaylist', async (event, input) => {
  try {
    if (!spotifyCredentialsConfigured()) {
      return { ok: false, error: 'Spotify is not configured. Add Client ID and Secret in Settings.' };
    }
    const playlistId = parseSpotifyPlaylistId(input);
    if (!playlistId) {
      return { ok: false, error: 'Could not parse a Spotify playlist URL or ID from your input.' };
    }
    // Prefer the user OAuth token if available — the /v1/playlists/{id}/tracks
    // endpoint was locked down for client-credentials apps in Nov 2024 and
    // now 403s. We fall back to client-credentials only if no user token is
    // stored, so the user gets a helpful "connect your Spotify account"
    // error rather than a silent 403.
    let token = null;
    let usingUserToken = false;
    if (hasUserToken()) {
      token = await getValidUserToken();
      usingUserToken = !!token;
    }
    if (!token) {
      token = await getSpotifyAccessToken();
    }

    // Country/market parameter. Spotify enforces market restrictions
    // on playlist contents — without a market hint, playlists where
    // every track is region-locked will 403. Client-credentials tokens
    // don't support `from_token`, so we hardcode 'US' as the broadest
    // catalog. If the user's specific playlist still 403s with US,
    // it's a genuinely region-locked playlist and we surface that.
    const MARKET = 'US';

    // Fetch playlist metadata (name, owner, image).
    // Note: as of the Feb 2026 dev-mode changes, the `tracks` field on
    // the playlist metadata response was renamed to `items`. The old
    // `tracks(total)` still works for Extended Quota apps but returns
    // nothing for new dev-mode apps, so we ask for both and read
    // whichever comes back populated.
    const metaUrl = new URL(`https://api.spotify.com/v1/playlists/${playlistId}`);
    metaUrl.searchParams.set('fields', 'name,description,owner(display_name),images,items(total),tracks(total)');
    metaUrl.searchParams.set('market', MARKET);
    const metaRes = await fetch(metaUrl.toString(), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!metaRes.ok) {
      const txt = await metaRes.text().catch(() => '');
      if (metaRes.status === 404) {
        return { ok: false, error: 'Playlist not found. Make sure the URL is correct and the playlist is public.' };
      }
      if (metaRes.status === 403) {
        if (!usingUserToken) {
          return {
            ok: false,
            error: 'Spotify blocked access (403). Reading playlist contents requires a user login \u2014 open Settings \u2192 Spotify API and click "Connect Spotify account", then try again.',
          };
        }
        return {
          ok: false,
          error: 'Spotify blocked access (403). As of Feb 2026, you can only fetch playlists you own or collaborate on. Pick one of yours from the list, not someone else\'s.',
        };
      }
      return { ok: false, error: `Spotify API error ${metaRes.status}: ${txt.slice(0, 200)}` };
    }
    const meta = await metaRes.json();

    // Fetch the playlist's items (formerly "tracks"). Spotify paginates
    // at 100 per page; we loop until we have everything. For huge
    // playlists (1000+ tracks) this could take ~5-10 requests but the
    // user probably wants to know what they're importing before we
    // proceed.
    //
    // Important shape notes (Feb 2026):
    //   - Endpoint renamed from /playlists/{id}/tracks → /playlists/{id}/items.
    //   - Each playlist-item's payload field was renamed `track` → `item`;
    //     the legacy `track` field still appears in Extended Quota responses
    //     and is marked deprecated. We read `item` first, then `track`.
    //   - is_local lives on the PLAYLIST-ITEM wrapper (item.is_local),
    //     NOT on the inner track. Putting it inside item(...) makes
    //     Spotify return an empty items array.
    //   - The fields filter is sent via URLSearchParams so parens and
    //     commas are encoded correctly.
    //   - market=US is required to avoid 403s on region-restricted
    //     playlists.
    const tracks = [];
    const fieldsParam = 'items(is_local,item(id,name,artists(name),album(name,images,release_date),duration_ms,explicit,track_number,disc_number),track(id,name,artists(name),album(name,images,release_date),duration_ms,explicit,track_number,disc_number)),next';
    const firstUrl = new URL(`https://api.spotify.com/v1/playlists/${playlistId}/items`);
    firstUrl.searchParams.set('limit', '50');
    firstUrl.searchParams.set('fields', fieldsParam);
    firstUrl.searchParams.set('market', MARKET);
    let next = firstUrl.toString();
    let pageCount = 0;
    while (next && pageCount < 40) { // safety cap at 2000 tracks (50/page * 40)
      const r = await fetch(next, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) {
        const txt = await r.text().catch(() => '');
        // First-page failure surfaces to the user; later-page failures
        // just stop pagination and return what we have so far.
        if (pageCount === 0) {
          if (r.status === 403) {
            return {
              ok: false,
              error: 'Spotify blocked access to this playlist\'s contents (403). Dev-mode apps can only read playlists owned by or collaborated with the connected user. Pick one of your own playlists.',
            };
          }
          return { ok: false, error: `Spotify items API error ${r.status}: ${txt.slice(0, 200)}` };
        }
        break;
      }
      const data = await r.json();
      const items = Array.isArray(data.items) ? data.items : [];
      for (const wrap of items) {
        // is_local is on the wrapper, NOT the inner track. Skip
        // user-uploaded local files with no streamable Spotify
        // metadata.
        if (wrap?.is_local) continue;
        // Read the new `item` field first; fall back to legacy `track`
        // for Extended Quota apps that still return the pre-Feb-2026
        // shape.
        const t = wrap?.item || wrap?.track;
        if (!t || !t.id) continue;
        tracks.push({
          spotifyId: t.id,
          title: t.name || '',
          artists: (t.artists || []).map((a) => a.name).filter(Boolean).join(', '),
          album: t.album?.name || '',
          albumArtUrl: t.album?.images?.[0]?.url || '',
          releaseDate: t.album?.release_date || '',
          durationMs: t.duration_ms || 0,
          explicit: t.explicit ?? null,
          trackNumber: t.track_number ?? null,
          discNumber: t.disc_number ?? null,
        });
      }
      next = data.next || null;
      pageCount++;
    }

    return {
      ok: true,
      playlist: {
        id: playlistId,
        name: meta.name || 'Untitled playlist',
        description: meta.description || '',
        owner: meta.owner?.display_name || '',
        imageUrl: meta.images?.[0]?.url || '',
        totalTracks: meta.items?.total ?? meta.tracks?.total ?? tracks.length,
        tracks,
      },
    };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});

/**
 * Detect tracks in the import batch that already exist in the library.
 * Matching is fuzzy on normalized title+artist — this catches the
 * "I have this song already" case across Spotify ID changes, slight
 * spelling variations, etc.
 */
async function findLibraryConflicts(tracks) {
  await ensureLibraryOpen();
  // Pull the library's title+artist pairs once, build a set for O(1)
  // lookup. Re-use the same normalization the rest of the app uses
  // (lower-case, alpha-num only).
  const normalize = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  const allTracks = await loadAllTracks();
  const existing = new Map(); // normKey → libraryTrack
  for (const t of allTracks) {
    const key = `${normalize(t.title)}||${normalize(t.artist)}`;
    if (!existing.has(key)) existing.set(key, t);
  }
  const conflicts = [];
  for (const t of tracks) {
    const key = `${normalize(t.title)}||${normalize(t.artists)}`;
    const match = existing.get(key);
    if (match) {
      conflicts.push({ spotifyId: t.spotifyId, existingId: match.id, title: t.title, artist: t.artists });
    }
  }
  return conflicts;
}

ipcMain.handle('playlist:detectConflicts', async (event, tracks) => {
  try {
    if (!Array.isArray(tracks) || !tracks.length) return { ok: true, conflicts: [] };
    const conflicts = await findLibraryConflicts(tracks);
    return { ok: true, conflicts };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});

function emitPlaylistProgress(payload) {
  try { mainWindow?.webContents.send('playlist:importProgress', payload); } catch { /* window closed */ }
}

/**
 * Import a batch of tracks. `source` is either 'ytdlp' (default — use
 * the existing yt-dlp pipeline) or 'soulseek' (search Soulseek, take
 * the top result, download). Sequential — parallel imports would
 * thrash yt-dlp's rate limiting and saturate the Soulseek server
 * connection.
 *
 * Emits per-track 'playlist:importProgress' events:
 *   { spotifyId, state: 'starting'|'done'|'failed'|'skipped', error? }
 *
 * Returns a summary at the end:
 *   { ok, completed, failed, skipped, importedTracks }
 */
ipcMain.handle('playlist:importBatch', async (event, params = {}) => {
  const tracks = Array.isArray(params.tracks) ? params.tracks : [];
  const source = params.source === 'soulseek' ? 'soulseek' : 'ytdlp';
  if (!tracks.length) return { ok: false, error: 'No tracks to import.' };

  /* Indexed, not pushed. With tracks importing concurrently, completion
     order is arrival order — pushing would hand the playlist back shuffled
     relative to what the user chose. Slots keep the original order no matter
     who finishes first. */
  const completedAt = new Array(tracks.length);
  const failed = [];
  const skipped = [];

  /* One track, start to finish. Lifted verbatim out of the old sequential
     `for` loop so per-track behaviour is untouched — the only edits are
     `continue` becoming `return`, which means the same thing here. */
  const importOne = async (t, i) => {
    if (t.skip) {
      skipped.push({ spotifyId: t.spotifyId, reason: 'User chose to skip (conflict).' });
      emitPlaylistProgress({ spotifyId: t.spotifyId, state: 'skipped', index: i, total: tracks.length });
      return;
    }
    emitPlaylistProgress({ spotifyId: t.spotifyId, state: 'starting', index: i, total: tracks.length });

    try {
      if (source === 'soulseek') {
        // Soulseek path: search for "artist title", take the best
        // result, download via the existing soulseekDownload helper.
        // We can't reuse the IPC handler directly (would re-emit
        // soulseek progress events into the renderer), so we use the
        // underlying function.
        const q = `${t.artists} ${t.title}`.trim();
        const searchRes = await soulseekSearch(q, { filter: true });
        const best = Array.isArray(searchRes?.results) ? searchRes.results[0] : null;
        if (!best) {
          failed.push({ spotifyId: t.spotifyId, error: 'No Soulseek match found.' });
          emitPlaylistProgress({ spotifyId: t.spotifyId, state: 'failed', error: 'No Soulseek match', index: i, total: tracks.length });
          return;
        }
        const outDir = path.join(app.getPath('userData'), 'streaming-imports');
        const downloadedPath = await soulseekDownload({
          user: best.user, filePath: best.filePath, size: best.size, outDir,
        });
        const parsed = await parseAudioFileToTrack(downloadedPath);
        parsed.filePath = await playablePath(downloadedPath, { replace: true });
        const duration = typeof parsed.duration === 'number' && parsed.duration > 0 ? parsed.duration : 0;
        let coverStored = null;
        if (t.albumArtUrl) {
          try { coverStored = (await fetchSpotifyCoverAsDataUrl(t.albumArtUrl)) || t.albumArtUrl; }
          catch { coverStored = t.albumArtUrl; }
        }
        // Explicit flag from the Spotify playlist data. If Spotify
        // didn't supply one (null), try the cross-check (which falls
        // back to iTunes) using the file's real duration to disambiguate
        // versions. This catches tracks Spotify left unflagged.
        let plExplicit = typeof t.explicit === 'boolean' ? t.explicit : null;
        if (plExplicit === null) {
          try {
            const cand = await crossCheckMetadata({
              title: t.title || parsed.title || '',
              artist: t.artists || parsed.artist || '',
              album: t.album || parsed.album || '',
              durationMs: duration > 0 ? Math.round(duration * 1000) : undefined,
            });
            if (cand && typeof cand.explicit === 'boolean') plExplicit = cand.explicit;
          } catch { /* leave null */ }
        }
        const track = {
          id: newTrackId(),
          filePath: parsed.filePath,
          duration,
          title: t.title || (parsed.title || ''),
          artist: t.artists || (parsed.artist || 'Unknown Artist'),
          album: t.album || (parsed.album || 'Unknown Album'),
          coverArt: coverStored || parsed.coverArt || null,
          coverArtUrl: t.albumArtUrl || null,
          trackNumber: t.trackNumber ?? null,
          discNumber: t.discNumber ?? null,
          year: t.releaseDate ? Number((t.releaseDate || '').slice(0, 4)) || null : null,
          genre: parsed.genre || '',
          explicit: plExplicit,
        };
        const res = await upsertTracks([track]);
        if (!res.ok) {
          failed.push({ spotifyId: t.spotifyId, error: res.error || 'Could not save.' });
          emitPlaylistProgress({ spotifyId: t.spotifyId, state: 'failed', error: res.error, index: i, total: tracks.length });
          return;
        }
        completedAt[i] = track;
        emitPlaylistProgress({ spotifyId: t.spotifyId, state: 'done', track, index: i, total: tracks.length });
      } else {
        /* Spotify source: Save, not download. The row streams through the
           studio-spotify helper and the track is hearted on Spotify. */
        const res = await saveSpotifyTrack(t);
        if (!res.ok) {
          failed.push({ spotifyId: t.spotifyId, error: res.error || 'Could not save.' });
          emitPlaylistProgress({ spotifyId: t.spotifyId, state: 'failed', error: res.error, index: i, total: tracks.length });
          return;
        }
        completedAt[i] = res.track;
        emitPlaylistProgress({ spotifyId: t.spotifyId, state: 'done', track: res.track, index: i, total: tracks.length });
      }
    } catch (e) {
      const msg = String(e?.message || e);
      failed.push({ spotifyId: t.spotifyId, error: msg });
      emitPlaylistProgress({ spotifyId: t.spotifyId, state: 'failed', error: msg, index: i, total: tracks.length });
    }
  };

  /* Import several at once.
   *
   * A 100-track playlist done strictly one at a time is mostly spent waiting
   * on the network: yt-dlp fetches, then ffmpeg transcodes, and while either
   * runs nothing else is happening. Running a few in parallel overlaps one
   * track's download with another's transcode.
   *
   * Soulseek stays at 1. It is a single peer connection with per-transfer
   * state in soulseekClient, not independent processes, so parallel requests
   * there are a different problem from parallel yt-dlp spawns — and this
   * change is meant to speed up playlists, not to reopen that.
   *
   * Three, not ten. Each yt-dlp also spawns an ffmpeg, so this is CPU-bound
   * as much as network-bound, and YouTube starts throttling a host that opens
   * too many at once — past a point more workers make a playlist slower.
   *
   * Search and album downloads do not come through here and are untouched.
   */
  const CONCURRENCY = source === 'soulseek' ? 1 : 3;
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(CONCURRENCY, tracks.length) },
    async () => {
      for (;;) {
        const i = cursor;
        cursor += 1;
        if (i >= tracks.length) return;
        // Each worker pulls the next index; importOne never throws (it owns
        // its own try/catch), so one bad track cannot kill a worker and
        // silently reduce throughput for the rest of the run.
        await importOne(tracks[i], i);
      }
    },
  );
  await Promise.all(workers);

  const completed = completedAt.filter((x) => x);
  // Any saved while metadata lookups were refusing get filled in shortly.
  if (source !== 'soulseek' && completed.length) scheduleMetadataRepair(60_000);

  return {
    ok: true,
    completed: completed.length,
    failed: failed.length,
    skipped: skipped.length,
    importedTracks: completed,
    failures: failed,
    skips: skipped,
  };
});

function windowFromEvent(e) {
  return BrowserWindow.fromWebContents(e.sender) || mainWindow;
}
ipcMain.on('window:minimize', (e) => windowFromEvent(e)?.minimize());
ipcMain.on('window:maximize', (e) => {
  const w = windowFromEvent(e);
  if (!w) return;
  if (w.isMaximized()) w.unmaximize();
  else w.maximize();
});
ipcMain.handle('window:isMaximized', (e) => !!windowFromEvent(e)?.isMaximized());
ipcMain.on('window:close', (e) => windowFromEvent(e)?.close());

/* Playlists popped out of the app into windows of their own
   (playlistWindows.js). */
const closePlaylistWindows = registerPlaylistWindows({
  getMainWindow: () => mainWindow,
  openWindow: loadPage,
  windowOptions: sharedWindowOptions,
});

/** The key a song's lyrics are saved under: the song, plus its Spotify
 *  version when it has one (clean and explicit share the rest). */
function lyricsKeyFor(artist, title, spotifyId = null) {
  const base = `${String(artist || '').toLowerCase().trim()}|${String(title || '').toLowerCase().trim()}`;
  return /^[0-9A-Za-z]{22}$/.test(String(spotifyId || '')) ? `${base}|sp:${spotifyId}` : base;
}
/** [mm:ss.xx] for a time in ms. */
function lrcStamp(ms) {
  const t = Math.max(0, Number(ms) || 0) / 1000;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}`;
}

/* A local file's Spotify version, for Spotify's lyrics: found by searching
   the title and artist, and taken only when the title and lead artist match
   and the length is within 3 seconds. Where Spotify has a clean and an
   explicit version, the file's own explicit flag picks (explicit when the
   file doesn't say: what's downloaded mostly is). Remembered per song. */
const spotifyVersionCache = new BoundedMap(500);
const versionNorm = (x) => String(x || '').toLowerCase()
  .replace(/\s*[([](?:feat|ft|with)\.?[^)\]]*[)\]]/g, '')
  .replace(/\s+-\s+(?:remaster(?:ed)?|\d{4} remaster).*$/i, '')
  .replace(/[^\p{L}\p{N}]+/gu, '');
/** Every Spotify version of a song: same title and lead artist, length
 *  within 3 seconds (a clean and an explicit one, usually). */
async function spotifyVersionsOf({ title, artist, duration }) {
  const t = versionNorm(title);
  const lead = versionNorm(String(artist || '').split(/,|&|\bfeat\.?|\bft\.?|\bx\b/i)[0]);
  if (!t || !lead) return [];
  const key = `${t}|${lead}|${Math.round(Number(duration) || 0)}`;
  if (spotifyVersionCache.has(key)) return spotifyVersionCache.get(key);
  const r = await helperSearch(`${String(artist || '').split(',')[0]} ${title}`);
  const dur = Number(duration) || 0;
  const fits = (r?.tracks || []).filter((x) => x?.spotifyId && versionNorm(x.title) === t
    && versionNorm(String(x.artists || '').split(', ')[0]) === lead
    && (!dur || !x.durationMs || Math.abs(x.durationMs / 1000 - dur) <= 3));
  spotifyVersionCache.set(key, fits);
  return fits;
}
async function resolveSpotifyVersion({ title, artist, duration, explicit }) {
  const fits = await spotifyVersionsOf({ title, artist, duration });
  const wantExplicit = explicit !== false;
  return (fits.find((x) => !!x.explicit === wantExplicit) || fits[0])?.spotifyId || null;
}

/** In-memory lyrics cache keyed by "artist|title" — hot layer over persistent DB. */
const lyricsCache = new BoundedMap(300);

/* The automatic lyrics fetch. `peek` looks without touching the cache in
   either direction (the lyrics browser uses it to try Genius without
   replacing what's saved for the song). */
async function fetchLyrics({ title, artist, album, duration, provider, force, peek = false, spotifyId = null, explicit = null } = {}) {
  // Saved plain lyrics being re-checked: kept if nothing better turns up.
  let stalePlain = null;
  /* LRCLIB couldn't be asked properly (timed out, rate-limited, down,
     offline), as opposed to having nothing for the song. Genius's words
     found then aren't saved for good: the next launch asks LRCLIB again. */
  let lrclibTrouble = false;
  try {
    /* Keyed by the song, and by its Spotify version when it has one: a clean
       and an explicit version share a title and artist but not their words. */
    const legacyKey = `${(artist || '').toLowerCase().trim()}|${(title || '').toLowerCase().trim()}`;
    const sid = /^[0-9A-Za-z]{22}$/.test(String(spotifyId || '')) ? String(spotifyId) : null;
    const cacheKey = lyricsKeyFor(artist, title, sid);
    // Placeholder metadata must be treated as ABSENT, not matched literally.
    // The scanner writes 'Unknown Artist'/'Unknown Album' for any file with no
    // ID3 tags (very common for Soulseek + yt-dlp imports). Passing those
    // through meant /api/get sent artist_name=Unknown Artist (guaranteed 404),
    // and scoreMatch's artist gate rejected EVERY candidate outright because
    // "unknown"/"artist" share no word with the real artist name. Net effect:
    // untagged files could never resolve lyrics, silently.
    const PLACEHOLDER_META = /^(unknown artist|unknown album|unknown|various artists|va|untitled)$/i;
    const hadPlaceholderArtist = PLACEHOLDER_META.test(String(artist || '').trim());
    if (hadPlaceholderArtist) artist = '';
    if (PLACEHOLDER_META.test(String(album || '').trim())) album = '';

    // ---- Diagnostics -----------------------------------------------------
    // Set STUDIO_LYRICS_DEBUG=0 to silence. Output goes to the terminal
    // running `npm start` (main-process stdout), NOT the DevTools console.
    const LYRICS_DEBUG = process.env.STUDIO_LYRICS_DEBUG !== '0';
    const t0 = Date.now();
    const dbg = (...a) => { if (LYRICS_DEBUG) console.log('[lyrics]', ...a); };
    dbg('─'.repeat(60));
    dbg('REQUEST', JSON.stringify({
      title, artist, album, duration, provider, force: !!force,
      placeholderArtistStripped: hadPlaceholderArtist,
    }));
    dbg('cacheKey', JSON.stringify(cacheKey));

    // The "force" flag bypasses both caches and clears any stale entry,
    // ensuring the next fetch goes all the way out to LRClib/Genius.
    // Used by the renderer's "Refetch lyrics" affordance to recover
    // from junky cached results (e.g. the Genius "Contributors" leak
    // that was cached before the scraper was fixed).
    if (peek) {
      dbg('peek=true → not reading or writing the cache');
    } else if (force) {
      dbg('force=true → clearing memory + DB cache');
      lyricsCache.delete(cacheKey);
      try {
        await ensureLibraryOpen();
        await deleteCachedLyrics(cacheKey);
      } catch { /* ignore — we'll just refetch anyway */ }
    } else {
      /* Your own pick is for the song, however it plays (its Spotify version
         or a local copy, saved before or after lyrics knew versions): it
         wins over anything fetched. */
      if (sid && lyricsCache.get(legacyKey)?.source === 'user') {
        dbg('HIT memory cache → your pick for the song');
        return lyricsCache.get(legacyKey);
      }
      // 1) In-memory hot cache (survives within session)
      if (lyricsCache.has(cacheKey)) {
        const memHit = lyricsCache.get(cacheKey);
        dbg('HIT memory cache →', memHit.syncedLyrics ? 'synced'
          : memHit.plainLyrics ? 'plain' : memHit.instrumental ? 'instrumental' : 'EMPTY (miss cached this session)');
        return memHit;
      }

      // 2) Persistent DB cache (survives across restarts)
      await ensureLibraryOpen();
      let dbCached = await loadCachedLyrics(cacheKey);
      if (sid && dbCached?.source !== 'user') {
        const old = await loadCachedLyrics(legacyKey).catch(() => null);
        if (old?.source === 'user') dbCached = old;
      }
      // An all-null row is a NEGATIVE result written by an older build (or a
      // failed fetch). Treat it as a miss so it self-heals on the next play
      // instead of permanently pinning the track to "no lyrics".
      const isEmptyRow = dbCached
        && !dbCached.syncedLyrics && !dbCached.plainLyrics && !dbCached.instrumental;
      /* Genius lyrics saved before the scraper learned to drop the song's
         "About" blurb start with it, ending in "Read More". Treat those as
         a miss so they're fetched again, clean. */
      const isGeniusBlurb = dbCached && !dbCached.syncedLyrics
        && dbCached.plainLyrics && String(dbCached.plainLyrics).split('\n').slice(0, 12).some((l) => /\bRead More\s*$/i.test(l));
      /* Synced lyrics always win, so saved words without timing get another
         look at LRCLIB, at most once a day: Genius's (used when LRCLIB was
         slow, down or missed the match), and older saves that don't say
         where they came from. A version you picked yourself is left alone. */
      /* With a Spotify version and the account signed in, Spotify's lyrics
         may have them synced: looked at again after an hour, not a day. */
      const ageS = Date.now() / 1000 - (dbCached?.fetchedAt || 0);
      const recheck = dbCached && !isEmptyRow && !isGeniusBlurb
        && !dbCached.syncedLyrics && !dbCached.instrumental && dbCached.source !== 'user' && dbCached.source !== 'spotify'
        && (!dbCached.source || ageS > 24 * 3600 || (!!sid && partnerState().connected && ageS > 3600));
      if (dbCached && !isEmptyRow && !isGeniusBlurb && !recheck) {
        const hit = { ok: true, ...dbCached };
        dbg('HIT db cache →', hit.syncedLyrics ? 'synced' : hit.plainLyrics ? 'plain' : 'instrumental', `(${hit.source || 'unknown source'})`);
        lyricsCache.set(cacheKey, hit);
        return hit;
      }
      if (recheck) {
        stalePlain = { ok: true, ...dbCached };
        dbg(`db has plain lyrics (${dbCached.source || 'unknown source'}) → checking LRCLIB for synced`);
      }
      if (!stalePlain) dbg(dbCached ? (isGeniusBlurb ? 'db row is an old Genius blurb → refetching' : 'db row exists but is EMPTY (poisoned) → refetching') : 'no db row → fetching');
    }

    // 3) Network fetch — accuracy-first strategy
    const headers = { 'User-Agent': `studio v${app.getVersion()} (https://github.com/ihatebray/studio)` };

    // Per-request timeout wrapper. Without this, a slow LRClib or
    // Genius response can block the whole fetch chain — we've seen
    // 20-second total fetch times in the wild because each upstream
    // stage waits indefinitely. The default is generous (10s) since
    // LRClib's search endpoint can legitimately take 4-7s on a cold
    // fuzzy query; individual call sites can override per-stage.
    const fetchWithTimeout = (url, opts = {}, ms = 10000) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), ms);
      const started = Date.now();
      dbg('  HTTP →', url);
      return net.fetch(url, { ...opts, signal: ctrl.signal })
        .then((res) => {
          dbg(`  HTTP ← ${res.status} ${res.statusText || ''} (${Date.now() - started}ms)`);
          return res;
        })
        .catch((err) => {
          // This is the branch that was invisible before: aborts, DNS
          // failures, TLS errors and offline all landed here and were
          // swallowed by each stage's `catch { return null; }`.
          const aborted = err?.name === 'AbortError';
          dbg(`  HTTP ✗ ${aborted ? `TIMEOUT after ${ms}ms` : `ERROR ${err?.name || ''}: ${err?.message || err}`} (${Date.now() - started}ms)`);
          throw err;
        })
        .finally(() => clearTimeout(timer));
    };
    const fmt = (r) => ({
      ok: true,
      syncedLyrics: r.syncedLyrics || null,
      plainLyrics: r.plainLyrics || null,
      instrumental: !!r.instrumental,
      source: r.__source || 'lrclib',
    });
    const none = { ok: true, syncedLyrics: null, plainLyrics: null, instrumental: false };

    const normalizeStr = (s) => (s || '')
      .toLowerCase()
      .replace(/\(.*?\)|\[.*?\]/g, ' ')        // strip parenthetical (Live), [Remastered], etc.
      // yt-dlp titles often carry a DASH-suffixed tag that the bracket
      // stripper above misses: "Song - Official Video". Left in place it
      // dragged the word-overlap ratio under the 0.7 gate and the real
      // match got rejected.
      .replace(/\s+-\s+(official|lyric|lyrics|audio|video|visualizer|hd|hq|mv|music video|full song|explicit).*$/i, ' ')
      .replace(/feat\.?|featuring|ft\.?/gi, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    /**
     * Score a result for how well its (title, artist, duration) matches what
     * we asked for. Higher score = better match. Returns 0 if it fails the
     * basic sanity checks (likely a totally different song).
     *
     *   - Title equality is the dominant signal. Loose substring matching is
     *     dangerous because "Love" matches "Love Me Now". We require either
     *     exact normalized equality OR mutual word-set containment with at
     *     least 80% word overlap.
     *   - Artist must share at least one significant word with what we asked
     *     for. Single short words like "the" don't count.
     *   - Duration within 5s = +3, within 15s = +1, > 30s away = -2 penalty.
     */
    let lastReject = '';
    const scoreMatch = (r) => {
      lastReject = '';
      if (!r) { lastReject = 'null result'; return 0; }
      const rTitle = normalizeStr(r.trackName || r.name || '');
      const rArtist = normalizeStr(r.artistName || r.artist || '');
      let qTitle = normalizeStr(title);
      const qArtist = normalizeStr(artist);
      /* A free-text search ("slayr Wrap It Up") arrives as the title with no
         artist. Take the result's artist name out of it before comparing
         titles, or the extra word sinks an exact match. */
      if (!qArtist && rArtist) {
        const words = new Set(rArtist.split(' ').filter(Boolean));
        const rest = qTitle.split(' ').filter((w) => !words.has(w)).join(' ');
        if (rest && rest !== qTitle) qTitle = rest;
      }
      if (!rTitle || !qTitle) { lastReject = `empty title (query="${qTitle}" result="${rTitle}")`; return 0; }

      // Title check — exact equality is the strongest signal
      let titleScore = 0;
      if (rTitle === qTitle) {
        titleScore = 10;
      } else {
        // Word-set check — what fraction of one's words appear in the other?
        const rWords = new Set(rTitle.split(' ').filter((w) => w.length > 2));
        const qWords = new Set(qTitle.split(' ').filter((w) => w.length > 2));
        if (qWords.size === 0 || rWords.size === 0) { lastReject = `no words >2 chars (query="${qTitle}" result="${rTitle}")`; return 0; }
        let overlap = 0;
        for (const w of qWords) if (rWords.has(w)) overlap += 1;
        const ratio = overlap / Math.max(qWords.size, rWords.size);
        if (ratio < 0.7) { lastReject = `title overlap ${ratio.toFixed(2)} < 0.70 ("${qTitle}" vs "${rTitle}")`; return 0; }
        titleScore = Math.round(ratio * 8);
      }

      // Artist check — must share at least one significant (≥3 char) word
      let artistScore = 0;
      if (qArtist) {
        const rArtistWords = new Set(rArtist.split(' ').filter((w) => w.length >= 3));
        const qArtistWords = qArtist.split(' ').filter((w) => w.length >= 3);
        const hasOverlap = qArtistWords.some((w) => rArtistWords.has(w));
        if (!hasOverlap) { lastReject = `artist mismatch ("${qArtist}" vs "${rArtist}")`; return 0; }
        artistScore = 3;
      }

      // Duration sanity
      let durationScore = 0;
      const rDur = Number(r.duration) || 0;
      const qDur = Number(duration) || 0;
      if (qDur > 0 && rDur > 0) {
        const diff = Math.abs(rDur - qDur);
        if (diff <= 5) durationScore = 3;
        else if (diff <= 15) durationScore = 1;
        else if (diff > 30) durationScore = -2;  // probably wrong version
      }

      // Bonus for having synced lyrics — strongly prefer synced over plain.
      // A +8 bonus ensures that a synced result will almost always beat a
      // plain-only result unless the title/artist match is drastically worse.
      const syncedBonus = r.syncedLyrics ? 8 : 0;

      return titleScore + artistScore + durationScore + syncedBonus;
    };

    /**
     * LRClib's /api/get expects exact metadata. Returns the canonical result
     * if present, otherwise null.
     */
    const tryLrclibExact = async () => {
      try {
        const p = new URLSearchParams();
        if (title) p.set('track_name', String(title));
        if (artist) p.set('artist_name', String(artist));
        if (album) p.set('album_name', String(album));
        if (typeof duration === 'number' && duration > 0) p.set('duration', String(Math.round(duration)));
        dbg('STAGE /api/get params:', p.toString());
        const res = await fetchWithTimeout(`https://lrclib.net/api/get?${p}`, { headers }, 10000);
        if (!res.ok) {
          if (res.status !== 404) lrclibTrouble = true;
          dbg(`  /api/get → no match (status ${res.status})`);
          return null;
        }
        const data = await res.json();
        if (data && (data.syncedLyrics || data.plainLyrics)) {
          dbg(`  /api/get → HIT (${data.syncedLyrics ? 'synced' : 'plain'})`);
          return { ...data, __source: 'lrclib' };
        }
        dbg('  /api/get → row found but no lyrics', JSON.stringify({ instrumental: data?.instrumental }));
        return null;
      } catch (e) { lrclibTrouble = true; dbg('  /api/get threw:', e?.message || e); return null; }
    };

    /**
     * LRClib's /api/search returns up to 30 results. We score each, take the
     * best one, and reject if even the best doesn't pass the threshold.
     * Threshold: ≥ 8 (a typical good match scores 12-18; a bad one scores 0-3).
     */
    const tryLrclibSearch = async (q) => {
      try {
        dbg('STAGE /api/search q=', JSON.stringify(q));
        const res = await fetchWithTimeout(`https://lrclib.net/api/search?${new URLSearchParams({ q })}`, { headers }, 10000);
        if (!res.ok) { lrclibTrouble = true; dbg(`  /api/search → status ${res.status}`); return null; }
        const data = await res.json();
        if (!Array.isArray(data) || data.length === 0) { dbg('  /api/search → 0 results from LRClib'); return null; }
        dbg(`  /api/search → ${data.length} results, scoring (threshold 8):`);
        const scored = data.map((r) => {
          const score = scoreMatch(r);
          return { r, score, why: lastReject };
        });
        scored.sort((a, b) => b.score - a.score);
        for (const s2 of scored.slice(0, 5)) {
          dbg(`    ${String(s2.score).padStart(3)} ${s2.score >= 8 ? 'PASS  ' : 'REJECT'} `
            + `"${s2.r.trackName}" — "${s2.r.artistName}" [${s2.r.duration}s]`
            + `${s2.r.syncedLyrics ? ' +synced' : s2.r.plainLyrics ? ' +plain' : ' (no lyrics)'}`
            + `${s2.why ? '  ← ' + s2.why : ''}`);
        }
        const best = scored[0];
        if (!best || best.score < 8) { dbg(`  /api/search → best score ${best?.score ?? 'n/a'} below threshold 8, rejecting all`); return null; }
        // If the best result has no synced lyrics, check whether any
        // synced result scores within 4 points of the best — prefer it.
        if (!best.r.syncedLyrics) {
          const bestSynced = scored.find((s) => s.r.syncedLyrics && s.score >= best.score - 4 && s.score >= 8);
          if (bestSynced) return { ...bestSynced.r, __source: 'lrclib' };
        }
        dbg(`  /api/search → picked "${best.r.trackName}" (score ${best.score})`);
        return { ...best.r, __source: 'lrclib' };
      } catch (e) { lrclibTrouble = true; dbg('  /api/search threw:', e?.message || e); return null; }
    };

    /**
     * Genius fallback — plain lyrics only, no sync. Uses the public search
     * endpoint (no API key required for read access). We only fetch a song
     * page if its title/artist clearly match what we asked for.
     *
     * Note: Genius scrapes lyrics from a rendered page, which is brittle and
     * slower than LRClib. We only invoke this when LRClib finds nothing AND
     * the user explicitly opted in via the provider setting.
     */
    const tryGenius = async () => {
      try {
        const q = `${artist || ''} ${title || ''}`.trim();
        if (!q) return null;
        const searchUrl = `https://genius.com/api/search/multi?q=${encodeURIComponent(q)}`;
        const sres = await fetchWithTimeout(searchUrl, { headers }, 5000);
        if (!sres.ok) return null;
        const sjson = await sres.json();
        const sections = sjson?.response?.sections || [];
        const songSection = sections.find((s) => s.type === 'song');
        const hits = songSection?.hits || [];
        if (!hits.length) return null;

        // Score each hit, take the best
        const scored = hits.map((h) => {
          const r = {
            trackName: h.result?.title,
            artistName: h.result?.primary_artist?.name,
            duration: 0,                        // Genius doesn't expose duration
            plainLyrics: null,                  // we'll fetch the page if this wins
          };
          return { r, score: scoreMatch(r), url: h.result?.url };
        });
        scored.sort((a, b) => b.score - a.score);
        const best = scored[0];
        if (!best || best.score < 6 || !best.url) return null;

        // Fetch the song page and extract lyrics. Genius wraps lyrics
        // in one or more <div data-lyrics-container="true">…</div>
        // blocks. There are usually 2-3 of these per page (verse/chorus
        // groups), and they each contain nested <div>s for section
        // headers like "[Verse 1]". A naive non-greedy regex would cut
        // off at the first nested </div>, so we extract by walking the
        // HTML and counting div depth.
        const pageRes = await fetchWithTimeout(best.url, { headers }, 6000);
        if (!pageRes.ok) return null;
        const html = await pageRes.text();

        // Find every lyrics-container opening tag, then for each one
        // walk forward through the HTML counting <div> opens and
        // </div> closes until depth returns to 0 — that's the matching
        // close tag. Concatenate the contents of every container.
        //
        // Genius has TWO HTML structures in the wild: the modern one
        // uses `data-lyrics-container="true"`, the older one uses a
        // class starting with "Lyrics__Container". We try modern first,
        // then fall back to legacy if nothing matched.
        const collectFragments = (containerOpenRegex) => {
          const out = [];
          let openMatch;
          containerOpenRegex.lastIndex = 0;
          while ((openMatch = containerOpenRegex.exec(html)) !== null) {
            let depth = 1;
            let i = openMatch.index + openMatch[0].length;
            const start = i;
            const tagRegex = /<\/?div\b[^>]*>/gi;
            tagRegex.lastIndex = i;
            while (depth > 0) {
              const m = tagRegex.exec(html);
              if (!m) { depth = 0; i = html.length; break; }
              if (m[0].startsWith('</')) depth -= 1;
              else depth += 1;
              i = m.index + (depth === 0 ? 0 : m[0].length);
            }
            out.push(html.slice(start, i));
            containerOpenRegex.lastIndex = i;
          }
          return out;
        };

        let fragments = collectFragments(/<div[^>]*data-lyrics-container="true"[^>]*>/gi);
        if (fragments.length === 0) {
          // Legacy structure — class starts with "Lyrics__Container".
          fragments = collectFragments(/<div[^>]*class="[^"]*Lyrics__Container[^"]*"[^>]*>/gi);
        }
        if (fragments.length === 0) return null;

        /* Genius now puts a header inside the lyrics container: the
           contributor count, translations, and the song's "About" blurb
           ending in "Read More". It marks that block (and its annotation
           furniture) data-exclude-from-selection="true", meaning "not part
           of the lyrics", so drop every such element, nested divs and all,
           before turning the rest into text. */
        const dropExcluded = (frag) => {
          let out = frag;
          for (let guard = 0; guard < 50; guard += 1) {
            const open = /<(div|span|section|header|aside)\b[^>]*(data-exclude-from-selection="true"|class="[^"]*(LyricsHeader|SongDescription|Lyrics__Header)[^"]*")[^>]*>/i.exec(out);
            if (!open) break;
            const tag = open[1].toLowerCase();
            const tagRe = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi');
            tagRe.lastIndex = open.index + open[0].length;
            let depth = 1; let end = out.length;
            for (let m = tagRe.exec(out); m; m = tagRe.exec(out)) {
              depth += m[0].startsWith('</') ? -1 : 1;
              if (depth === 0) { end = m.index + m[0].length; break; }
            }
            out = out.slice(0, open.index) + out.slice(end);
          }
          return out;
        };
        fragments = fragments.map(dropExcluded);

        // Convert each fragment to plain text. The extracted HTML
        // typically contains <br> (line breaks), <a> (annotation
        // links), <i>/<b> (emphasis), and <div> (section headers).
        // We strip all tags, decode common HTML entities, normalize
        // whitespace, and drop the empty lines that come from header
        // boundaries.
        let plain = fragments
          .map((frag) => frag
            .replace(/<br\s*\/?>/gi, '\n')
            // Section headers like "[Verse 1]" sit inside their own
            // <div>; turning the closing </div> into a newline keeps
            // them on their own line in the final output.
            .replace(/<\/(div|p)>/gi, '\n')
            .replace(/<[^>]+>/g, '')
          )
          .join('\n')
          .replace(/&amp;/g, '&')
          .replace(/&quot;/g, '"')
          .replace(/&#x27;/g, "'")
          .replace(/&#39;/g, "'")
          .replace(/&apos;/g, "'")
          .replace(/&nbsp;/g, ' ')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .join('\n');

        // Strip Genius's contributors / title header that appears at
        // the START of the lyrics container. Modern Genius pages
        // include this metadata block INSIDE the same container as
        // the lyrics, so the scraper picks it up by accident:
        //
        //   3 Contributors
        //   Translations
        //   Português / Español / Français
        //   343 Guilty Spark Lyrics
        //   <actual lyrics start>
        //
        // Walk past consecutive lines at the top that match known
        // header patterns. Stop the moment we hit a line that doesn't
        // match — that's where the real lyrics begin.
        const headerPatterns = [
          /^\d+\s+Contributors?\b/i,
          /^Translations?\b/i,
          /^Read More\b/i,
          /\bLyrics$/i,                  // "Song Title Lyrics" header
          /^[A-Z][a-zçéãíáúñ]+(\s*\/\s*[A-Z][a-zçéãíáúñ]+)+$/i,  // "Português / Español / Français"
        ];
        const lines = plain.split('\n');
        let headerEnd = 0;
        // Skip up to ~10 consecutive header lines at the top.
        while (headerEnd < lines.length && headerEnd < 10
               && headerPatterns.some((re) => re.test(lines[headerEnd]))) {
          headerEnd += 1;
        }
        if (headerEnd > 0) {
          plain = lines.slice(headerEnd).join('\n');
        }

        // Sanity-check the result. Real lyrics are at minimum a
        // verse — typically 200+ characters. If after stripping the
        // header we have almost nothing left, the page didn't contain
        // real lyrics (likely a stub or annotation page).
        if (!plain || plain.length < 60) return null;
        // Final safety net: if the entire remaining content STILL leads
        // with "N Contributors", the strip didn't work and the result
        // is junk — refuse it rather than display the leak.
        if (/^\d+\s+Contributors?\b/i.test(plain)) return null;

        return {
          trackName: best.r.trackName,
          artistName: best.r.artistName,
          syncedLyrics: null,
          plainLyrics: plain,
          instrumental: false,
          __source: 'genius',
        };
      } catch { return null; }
    };

    // Provider selection. Default: 'lrclib' (synced + plain from LRClib).
    // 'lrclib+genius' falls back to Genius when LRClib has nothing.
    // 'genius' skips LRClib entirely (faster when the user knows they
    // want Genius for the genre they're listening to — e.g. game OSTs
    // that LRClib rarely has).
    /* 'genius' alone (LRCLIB skipped) is only for the lyrics browser's own
       Genius lookup (peek); a song's lyrics always ask LRCLIB first. */
    let selectedProvider = String(provider || 'lrclib').toLowerCase();
    if (selectedProvider === 'genius' && !peek) selectedProvider = 'lrclib+genius';
    const tryLrclibFirst = selectedProvider !== 'genius';
    const tryGeniusAfter = selectedProvider.includes('genius');

    /* LRCLIB: its exact match and a search at once, then (no timing yet) the
       broad search the lyrics browser uses. */
    const lrclibStage = async () => {
      let result = null;

      if (tryLrclibFirst) {
        // Strategy: race LRClib exact AND search in parallel, returning
        // the FIRST acceptable result rather than waiting for all to
        // finish. The exact-match endpoint is usually fastest (~300ms)
        // and most accurate when it hits — short-circuiting on its
        // success means a typical successful fetch resolves in well
        // under a second. The searches still run in the background
        // (their results discarded) but no longer block the response.
        //
        // "Acceptable" is tiered: a synced result wins instantly,
        // a plain result wins if no synced result has shown up by the
        // time another stage resolves. If everything resolves with no
        // hit, we fall through to Genius (when enabled).
        const q1 = `${artist || ''} ${title || ''}`.trim();
        // Note: we drop the secondary "title-only" search variant — in
        // practice the artist+title query handles ~99% of cases and the
        // extra call only adds latency without adding many real hits.

        result = await new Promise((resolve) => {
          let pending = 2; // exact + one search
          let bestPlain = null; // remember any plain hit while waiting for synced

          const tryResolve = (r) => {
            if (r?.syncedLyrics) {
              resolve(r);
              return true;
            }
            if (r?.plainLyrics && !bestPlain) {
              bestPlain = r;
            }
            return false;
          };

          const onDone = () => {
            pending -= 1;
            if (pending === 0) resolve(bestPlain || null);
          };

          tryLrclibExact().then((r) => {
            if (!tryResolve(r)) onDone();
          }).catch(onDone);

          if (q1.length > 0) {
            tryLrclibSearch(q1).then((r) => {
              if (!tryResolve(r)) onDone();
            }).catch(onDone);
          } else {
            onDone();
          }
        });
      }

      /* No timing yet: search LRCLIB the way the lyrics browser does (the
         title with "(feat. …)", "[…]" and "- Remastered" trimmed, three
         searches at once) and take a synced version of this same song: same
         title, same artist, length within 10 seconds. Synced lyrics come
         before any plain ones, LRCLIB's or Genius's. */
      if (tryLrclibFirst && !result?.syncedLyrics && (title || '').trim()) {
        dbg('STAGE broad LRCLIB search (no synced lyrics yet)');
        const broad = await lrclibCandidates({ title, artist, duration }).catch(() => null);
        if (!broad || broad.anyFailed) lrclibTrouble = true;
        /* A remix, live take or sped-up edit has other timing: only when the
           song playing is one too. */
        const VARIANT = /\b(remix|live|sped ?up|slowed|reverb|acoustic|instrumental|karaoke|cover|demo|edit|mix)\b/i;
        const sameSong = (c) => c.titleExact && c.artistMatch && (c.durDiff == null || c.durDiff <= 10)
          && (!VARIANT.test(c.trackName) || VARIANT.test(String(title || '')));
        const synced = broad?.candidates.find((c) => c.hasSynced && sameSong(c));
        const plain = !result ? broad?.candidates.find((c) => c.hasPlain && sameSong(c)) : null;
        const pick = synced || plain;
        dbg('  broad →', synced ? `synced: ${synced.trackName} — ${synced.artistName}` : plain ? 'plain only' : 'nothing new');
        if (pick) {
          result = {
            trackName: pick.trackName, artistName: pick.artistName,
            syncedLyrics: pick.syncedLyrics, plainLyrics: pick.plainLyrics, instrumental: false, __source: 'lrclib',
          };
        }
      }
      return result;
    };

    /* Spotify: its own lyrics for this exact version (the song's Spotify id,
       or the one found for a local file by title, artist and length). */
    const spotifyStage = async () => {
      if (!tryLrclibFirst || !partnerState().connected || !helperIsCurrent()) return null;
      const id = sid || await resolveSpotifyVersion({ title, artist, duration, explicit }).catch(() => null);
      if (!id) { dbg('  spotify → no Spotify version found'); return null; }
      const data = await helperLyrics(id).catch((e) => { dbg('  spotify lyrics failed:', e?.message || e); return null; });
      if (!data?.lines?.length) { dbg('  spotify → none'); return null; }
      const lines = data.lines.map((l) => ({ t: Number(l.t) || 0, words: String(l.words || '').trim() }));
      dbg('  spotify →', data.synced ? `synced (${lines.length} lines)` : 'plain');
      return {
        syncedLyrics: data.synced ? lines.map((l) => `[${lrcStamp(l.t)}] ${l.words}`).join('\n') : null,
        plainLyrics: lines.map((l) => l.words).join('\n'),
        instrumental: false, __source: 'spotify',
      };
    };

    /* Both at once, and the first synced answer that's good enough wins:
       Spotify's (the exact version) straight away; LRCLIB's after Spotify
       has had at most another second and a half to answer. Plain words only
       when neither has timing, Spotify's first. */
    let result = null;
    {
      const spP = spotifyStage().catch(() => null);
      const lrP = tryLrclibFirst ? lrclibStage().catch(() => null) : Promise.resolve(null);
      const first = await Promise.race([spP.then((r) => ({ who: 'spotify', r })), lrP.then((r) => ({ who: 'lrclib', r }))]);
      let sp = null; let lr = null;
      if (first.who === 'spotify') {
        sp = first.r;
        if (!sp?.syncedLyrics) lr = await lrP;
      } else {
        lr = first.r;
        sp = lr?.syncedLyrics ? await Promise.race([spP, new Promise((r) => setTimeout(() => r(null), 1500))]) : await spP;
      }
      result = (sp?.syncedLyrics && sp) || (lr?.syncedLyrics && lr) || (sp?.plainLyrics && sp) || lr || null;
      dbg('PICK', result ? `${result.__source} ${result.syncedLyrics ? 'synced' : 'plain'}` : 'nothing from Spotify or LRCLIB');
    }

    // Genius fallback — only if user opted in AND LRClib found nothing
    // (or LRClib was skipped entirely via 'genius' provider).
    if (!result && tryGeniusAfter) {
      dbg('STAGE genius fallback');
      result = await tryGenius();
      dbg('  genius →', result ? 'HIT (plain)' : 'nothing');
    } else if (!result) {
      dbg(`no result and Genius NOT enabled (provider="${selectedProvider}") — set provider to "lrclib+genius" to add the fallback`);
    }

    /* A re-check that found nothing (or only Genius again, offline, LRCLIB
       down) keeps what was saved and waits another day. */
    const final = result ? fmt(result) : stalePlain ? { ...stalePlain } : none;
    dbg('RESULT',
      final.syncedLyrics ? `synced (${String(final.syncedLyrics).split('\n').length} lines)`
      : final.plainLyrics ? `plain (${String(final.plainLyrics).length} chars)`
      : final.instrumental ? 'instrumental'
      : 'NOTHING FOUND',
      `source=${final.source || 'n/a'} total=${Date.now() - t0}ms`);

    // In-memory cache always gets the result (including misses) so we don't
    // hammer the network repeatedly within one session.
    if (peek) return final;
    // A Genius stand-in (LRCLIB had trouble) isn't kept even for the session.
    const standIn = final.source === 'genius' && lrclibTrouble;
    if (standIn) final.temporary = true; // the window doesn't keep it either
    if (!standIn) lyricsCache.set(cacheKey, final);
    if (lyricsCache.size > 500) lyricsCache.delete(lyricsCache.keys().next().value);

    // Only PERSIST real hits. Writing a miss to the DB was making every
    // transient failure (offline, timeout, LRClib 5xx/rate-limit) permanent:
    // the row came back as a cache hit forever after and the track never
    // refetched. Misses now live only in memory, so they retry next launch.
    const isHit = !!(final.syncedLyrics || final.plainLyrics || final.instrumental);
    const geniusStandIn = standIn;
    if (geniusStandIn) dbg('LRCLIB had trouble → Genius shown for now, not saved; LRCLIB is asked again next launch');
    if (isHit && !geniusStandIn) saveCachedLyrics(cacheKey, final).catch(() => {});

    return final;
  } catch (e) {
    console.error('[lyrics] HANDLER THREW:', e);
    return { ok: false, error: String(e?.message || e) };
  }
}
ipcMain.handle('lyrics:fetch', (event, params) => fetchLyrics(params || {}));

ipcMain.handle('lyrics:save', async (event, { title, artist, syncedLyrics, plainLyrics, spotifyId = null }) => {
  try {
    const data = {
      ok: true,
      syncedLyrics: syncedLyrics || null,
      plainLyrics: plainLyrics || null,
      instrumental: false,
      // Your pick: never swapped out by the daily check for synced lyrics.
      source: 'user',
    };
    /* Saved for the song, and for this Spotify version too, so the pick
       holds whether the song plays from Spotify or a local copy. */
    const keys = [...new Set([lyricsKeyFor(artist, title, null), lyricsKeyFor(artist, title, spotifyId)])];
    await ensureLibraryOpen();
    for (const key of keys) {
      lyricsCache.set(key, data);
      await saveCachedLyrics(key, data);
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
});

/**
 * lyrics:searchAll — every version LRCLIB has, for the lyrics browser.
 *
 * It used to run one keyword search ("artist title") and ignore what was
 * typed into the browser's search box, so a song LRCLIB files differently
 * (a "feat." in the title, a renamed artist, a remaster suffix) came back
 * empty however it was searched. Now:
 *   - typed text is searched as keywords and as a title;
 *   - otherwise three searches run at once: title + artist as fields, the
 *     two as keywords, and the title alone, with "(feat. …)", "[…]" and
 *     " - Remastered …" trimmed off first;
 *   - results are merged by id and scored against the song;
 *   - when LRCLIB has nothing, Genius is asked for plain lyrics (without
 *     touching what's saved for the song);
 *   - an error is only reported when every search failed, in words.
 */
const LRCLIB_HEADERS = { 'User-Agent': `studio v${app.getVersion()} (https://github.com/ihatebray/studio)` };
const lyricTitle = (t) => String(t || '')
  .replace(/\s*[([](?:feat|ft|with|prod)\.?[^)\]]*[)\]]/gi, '')
  .replace(/\s+[-–—]\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|live|radio edit|single version|mono|stereo|deluxe|bonus)\b.*$/i, '')
  .replace(/\s*\[[^\]]*\]\s*/g, ' ')
  .replace(/\s+/g, ' ').trim();
const lyricArtist = (a) => String(a || '').split(/,(?=\s)|&| feat\.? | ft\.? | x /i)[0].trim();

async function lrclibSearch(params, ms = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await net.fetch(`https://lrclib.net/api/search?${new URLSearchParams(params)}`, { headers: LRCLIB_HEADERS, signal: ctrl.signal });
    if (!res.ok) throw new Error(res.status === 429 ? 'LRCLIB is rate-limiting; try again in a minute' : `LRCLIB answered ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('LRCLIB took too long to answer');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** Every version LRCLIB has for a song, scored against it, best first (at
 *  most 30). Shared by the lyrics browser and the automatic lookup, so the
 *  automatic one finds what the browser would. Each candidate also says how
 *  it matched (titleExact, artistMatch, durDiff) for the lookup's stricter
 *  pick. */
async function lrclibCandidates({ title, artist, duration, customQuery } = {}) {
  const typed = String(customQuery || '').trim();
  const t = lyricTitle(title);
  const a = lyricArtist(artist);
  const searches = typed
    ? [{ q: typed }, { track_name: typed }]
    : [
      ...(t && a ? [{ track_name: t, artist_name: a }] : []),
      ...(t || a ? [{ q: `${a} ${t}`.trim() }] : []),
      ...(t ? [{ q: t }] : []),
    ];
  if (!searches.length) return { typed, candidates: [], allFailed: false, error: '', query: '' };
  console.log('[lyrics:searchAll]', searches.map((p) => JSON.stringify(p)).join(' | '));

  const settled = await Promise.allSettled(searches.map((p) => lrclibSearch(p)));
  const byId = new Map();
  for (const r of settled) {
    if (r.status !== 'fulfilled') continue;
    for (const row of r.value) {
      if (!row || !(row.syncedLyrics || row.plainLyrics)) continue;
      const key = row.id != null ? `id:${row.id}` : `${row.trackName}|${row.artistName}|${row.albumName}|${row.duration}`;
      if (!byId.has(key)) byId.set(key, row);
    }
  }
  const failures = settled.filter((r) => r.status === 'rejected').map((r) => String(r.reason?.message || r.reason));
  console.log('[lyrics:searchAll]', byId.size, 'unique results', failures.length ? `(${failures.length} searches failed: ${failures[0]})` : '');

  /* Scored against what was asked: the typed words if any, else the song. */
  const norm = (s) => String(s || '').toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/feat\.?|featuring|ft\.?/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const qTitle = norm(typed || t);
  const qArtist = typed ? '' : norm(a);
  const words = (s) => new Set(s.split(' ').filter((w) => w.length > 1));
  const qWords = words(qTitle);
  const candidates = [...byId.values()].map((r) => {
    const rTitle = norm(r.trackName || r.name);
    const rArtist = norm(r.artistName || r.artist);
    let score = 0;
    if (rTitle && rTitle === qTitle) score += 10;
    else if (qWords.size) {
      const hay = words(typed ? `${rTitle} ${rArtist}` : rTitle);
      let hit = 0;
      for (const w of qWords) if (hay.has(w)) hit += 1;
      score += Math.round((hit / qWords.size) * 8);
    }
    if (qArtist && rArtist && (rArtist.includes(qArtist) || qArtist.includes(rArtist))) score += 4;
    const rDur = Number(r.duration) || 0;
    const qDur = Number(duration) || 0;
    if (!typed && qDur > 0 && rDur > 0) {
      const diff = Math.abs(rDur - qDur);
      if (diff <= 3) score += 4;
      else if (diff <= 10) score += 1;
      else if (diff > 30) score -= 3;
    }
    if (r.syncedLyrics) score += 6;
    return {
      titleExact: !!rTitle && rTitle === qTitle,
      artistMatch: !qArtist || (!!rArtist && (rArtist.includes(qArtist) || qArtist.includes(rArtist))),
      durDiff: qDur > 0 && rDur > 0 ? Math.abs(rDur - qDur) : null,
      id: r.id ?? null,
      trackName: r.trackName || '',
      artistName: r.artistName || '',
      albumName: r.albumName || '',
      duration: rDur,
      hasSynced: !!r.syncedLyrics,
      hasPlain: !!r.plainLyrics,
      syncedLyrics: r.syncedLyrics || null,
      plainLyrics: r.plainLyrics || null,
      source: 'lrclib',
      score,
    };
  }).sort((x, y) => y.score - x.score).slice(0, 30);
  return { typed, candidates, anyFailed: failures.length > 0, allFailed: !!failures.length && failures.length === settled.length, error: failures[0] || '', query: typed || `${a} ${t}`.trim() };
}

/* ---- The lyrics browser ---------------------------------------------- *
 * Every version of a song's lyrics, as one row per set of words:
 *   - Spotify's, for each Spotify version of the song (clean and explicit
 *     are separate tracks with their own words), first;
 *   - LRCLIB's, searched the same way whether or not anything was typed;
 *   - Genius's plain words only when nothing else has this song.
 * Rows are split into the song itself and other results (same words in the
 * title, another song), so a different song never sits among its versions.
 * Versions with the same words are one row, whatever their timing.
 * Each row says whether it's explicit or clean when the words tell. */
const LYRIC_STAMP = /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g;
const PROFANE = /\b(?:motherfuck\w*|fuck\w*|shit(?!ake)\w*|bitch\w*|nigga\w*|niggas?|pussy|dick(?:s|head)?|cunt\w*|asshole\w*)\b/i;
const MASKED = /\b[a-z]{1,3}\*+[a-z]{0,4}\b|\*{3,}|[a-z]-{2,}[a-z]?\b/i;
function lyricRating(text) {
  const t = String(text || '').replace(LYRIC_STAMP, '');
  if (MASKED.test(t)) return 'clean';
  if (PROFANE.test(t)) return 'explicit';
  return null;
}
/** The words, without timing, punctuation or case: what makes two versions the same. */
function lyricWords(text) {
  return String(text || '').replace(LYRIC_STAMP, '').split('\n')
    .map((l) => l.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim())
    .filter((l) => l && l !== '♪').join('\n');
}

async function spotifyLyricVersions({ title, artist, duration, spotifyId, explicit }) {
  if (!partnerState().connected || !helperIsCurrent()) return [];
  const sid = /^[0-9A-Za-z]{22}$/.test(String(spotifyId || '')) ? String(spotifyId) : null;
  const fits = await spotifyVersionsOf({ title, artist, duration }).catch(() => []);
  const list = [];
  if (sid) list.push({ id: sid, explicit: fits.find((f) => f.spotifyId === sid)?.explicit ?? explicit ?? null, album: '', durationMs: 0 });
  for (const f of fits) if (!list.some((x) => x.id === f.spotifyId)) list.push({ id: f.spotifyId, explicit: !!f.explicit, album: f.album || '', durationMs: f.durationMs || 0 });
  const rows = await Promise.all(list.slice(0, 3).map(async (v) => {
    const data = await helperLyrics(v.id).catch(() => null);
    if (!data?.lines?.length) return null;
    const lines = data.lines.map((l) => ({ t: Number(l.t) || 0, words: String(l.words || '').trim() }));
    return {
      id: `spotify:${v.id}`, spotifyId: v.id, source: 'spotify',
      trackName: title || '', artistName: artist || '', albumName: v.album,
      duration: v.durationMs ? v.durationMs / 1000 : Number(duration) || 0,
      hasSynced: !!data.synced, hasPlain: true,
      syncedLyrics: data.synced ? lines.map((l) => `[${lrcStamp(l.t)}] ${l.words}`).join('\n') : null,
      plainLyrics: lines.map((l) => l.words).join('\n'),
      rating: v.explicit === true ? 'explicit' : v.explicit === false ? 'clean' : null,
      thisSong: true, current: v.id === sid,
    };
  }));
  return rows.filter(Boolean);
}

ipcMain.handle('lyrics:searchAll', async (event, { title, artist, duration, customQuery, spotifyId = null, explicit = null } = {}) => {
  try {
    const typedRaw = String(customQuery || '').trim();
    const defaultQuery = `${lyricArtist(artist)} ${lyricTitle(title)}`.trim();
    // The prefilled words searched again are the same search, not a typed one.
    const typed = typedRaw && typedRaw.toLowerCase() !== defaultQuery.toLowerCase() ? typedRaw : '';
    const [lr, sp] = await Promise.all([
      lrclibCandidates({ title, artist, duration, customQuery: typed }),
      typed ? Promise.resolve([]) : spotifyLyricVersions({ title, artist, duration, spotifyId, explicit }).catch(() => []),
    ]);
    const norm = (x) => String(x || '').toLowerCase()
      .replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/feat\.?|featuring|ft\.?/gi, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    const songTitle = norm(lyricTitle(title));
    const songArtist = norm(lyricArtist(artist));
    /* Everyone credited on the song ("A, B & C feat. D"), for Other Results:
       without a typed search those are other versions by them (live, remix,
       another title), never another artist's song with the same name. */
    const songArtists = String(artist || '').split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bwith\b|\bx\b)\s*/i).map(norm).filter(Boolean);
    const byTheseArtists = (c) => {
      const credit = norm(c.artistName);
      return !!credit && songArtists.some((a) => credit.includes(a) || a.includes(credit));
    };
    const isThisSong = (c) => !!songTitle && norm(c.trackName) === songTitle
      && (!songArtist || (!!norm(c.artistName) && (norm(c.artistName).includes(songArtist) || songArtist.includes(norm(c.artistName)))));

    const all = [...sp, ...lr.candidates.map((c) => ({ ...c, thisSong: isThisSong(c), rating: null }))];

    /* Nothing for this song anywhere: Genius may have the words. */
    if (!all.some((c) => c.thisSong) && title) {
      const g = await fetchLyrics({ title, artist, duration, provider: 'genius', peek: true }).catch(() => null);
      if (g?.plainLyrics) {
        all.push({
          id: `genius:${norm(`${artist} ${title}`)}`, source: 'genius',
          trackName: title || '', artistName: artist || '', albumName: '',
          duration: 0, hasSynced: false, hasPlain: true, syncedLyrics: null, plainLyrics: g.plainLyrics,
          thisSong: true, rating: null,
        });
      }
    }

    /* One row per set of words: Spotify's first, then synced, then the
       length nearest the song. */
    const dur = Number(duration) || 0;
    const rank = (c) => (c.source === 'spotify' ? 0 : 2) - (c.hasSynced ? 1 : 0);
    const gap = (c) => (dur && c.duration ? Math.abs(c.duration - dur) : 999);
    const groups = new Map();
    for (const c of all) {
      const words = lyricWords(c.syncedLyrics || c.plainLyrics);
      if (!words) continue;
      const key = `${c.thisSong ? 's' : 'o'}|${words}`;
      const g = groups.get(key);
      if (!g) { groups.set(key, { ...c, copies: 1, sources: [c.source] }); continue; }
      g.copies += 1;
      if (!g.sources.includes(c.source)) g.sources.push(c.source);
      const better = rank(c) < rank(g) || (rank(c) === rank(g) && gap(c) < gap(g));
      if (better) groups.set(key, { ...c, copies: g.copies, sources: g.sources, rating: c.rating || g.rating });
    }
    const rows = [...groups.values()].map((c) => ({ ...c, rating: c.rating || lyricRating(c.syncedLyrics || c.plainLyrics) }));
    /* The song's versions: where one has the explicit words and another
       doesn't, the other is the clean one. */
    const song = rows.filter((c) => c.thisSong);
    if (song.some((c) => c.rating === 'explicit')) for (const c of song) if (!c.rating) c.rating = 'clean';
    const order = (a, b) => rank(a) - rank(b) || gap(a) - gap(b) || (b.score || 0) - (a.score || 0);
    song.sort(order);
    const other = rows.filter((c) => !c.thisSong && (typed || byTheseArtists(c)))
      .sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 15);

    if (!song.length && !other.length && lr.allFailed) return { ok: false, error: lr.error, song: [], other: [], candidates: [] };
    return { ok: true, song, other, candidates: [...song, ...other], query: typed || defaultQuery };
  } catch (e) {
    console.error('[lyrics:searchAll] error:', e);
    return { ok: false, error: String(e?.message || e), song: [], other: [], candidates: [] };
  }
});

/* =========================================================================
 *  iTunes "new releases" tracker
 *
 *  We use the iTunes Search API:
 *    - search(entity='musicArtist') → artistId for a name
 *    - lookup(id=artistId, entity='album') → the artist's albums
 *
 *  iTunes is the right provider for this specifically because its album
 *  records carry a REAL release date ("2019-03-29T07:00:00Z"), a track
 *  count and a genre. A "released in the last 30 days" window is only
 *  answerable against a source that knows the day, not just the year.
 *
 *  Rate limits are undocumented but roughly 20 req/min per IP, so we
 *  pace refreshes and cache results in the DB.
 * ========================================================================= */

const ITUNES_RATE_DELAY_MS = 500; // Conservative delay between artist refreshes

// Session-scoped status so the renderer can show "Refreshing…" UI
let releasesRefreshInFlight = false;
let releasesAutoRefreshLastRunAt = 0;
const RELEASES_AUTO_REFRESH_COOLDOWN_MS = 5 * 60 * 1000; // applies ONLY to auto-refresh
// Last refresh's per-artist outcome, so the renderer can surface a debug view

async function itunesSearchArtistLocal(name) {
  try {
    return await itunesSearchArtist(name);
  } catch (error) {
    console.error('[itunes] Artist search error:', error);
    return null;
  }
}

async function itunesLookupArtistAlbumsLocal(artistId, limit = 25) {
  try {
    return await itunesGetArtistAlbums(artistId, limit);
  } catch (error) {
    console.error('[itunes] Artist albums error:', error);
    return [];
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/**
 * Run an async mapper over a list with a bounded number of workers in flight,
 * preserving input order. This is the main refresh speed-up: followed artists
 * are fetched several at a time instead of strictly one-after-another, so total
 * time no longer scales linearly with how many artists you follow.
 */
async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  const n = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: n }, () => worker()));
  return results;
}
/* iTunes throttles at roughly 20 requests/minute per IP, and each artist
   costs one or two calls. Five-wide (the value used against YouTube Music,
   which has far more headroom) will trip that throttle and start returning
   403s partway through a refresh, so this drops to 2. */
const RELEASES_REFRESH_CONCURRENCY = 2;

// ---------------------------------------------------------------------------
// iTunes artist search — backs the follow-artist picker (NewReleasesTab).
// iTunes throttles around 20 req/min, so calls are cached briefly.
// ---------------------------------------------------------------------------

async function fetchJsonWithRetry(url, { retries = 3, timeoutMs = 9000 } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await net.fetch(url, { headers: { 'User-Agent': 'Immerse/1.0' }, signal: ctrl.signal });
      clearTimeout(timer);
      if (res.status === 403 || res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`);
        if (attempt < retries) { await sleep(450 * Math.pow(2, attempt) + Math.random() * 250); continue; }
        throw lastErr;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      clearTimeout(timer);
      lastErr = e;
      if (attempt < retries) { await sleep(450 * Math.pow(2, attempt) + Math.random() * 250); continue; }
      throw lastErr;
    }
  }
  throw lastErr || new Error('fetch failed');
}

// iTunes returns artworkUrl100 (100x100); itunesClient upgrades the size
// token in the URL to 600x600 before handing records back, so nothing
// here needs to touch artwork sizing.



// The iTunes Search API's base; the lookups below were written against a
// constant that was never declared.
const ITUNES_API = 'https://itunes.apple.com';


 // qLower -> { at, data }


/* ---------------------------------------------------------------------------
 *  Artist header images.
 *
 *  Spotify's Web API only exposes an artist's AVATAR — square, 640px at best.
 *  The wide banner you see at the top of a Spotify artist page is a separate
 *  asset (2660x1140) that they never put in the public API, which is why
 *  stretching the avatar across a full-width header looks soft and cropped:
 *  it's the wrong picture for the job, upscaled ~2.6x.
 *
 *  TheAudioDB is a community artwork database (the one Kodi and friends use)
 *  and it carries exactly the missing asset — landscape art meant to sit
 *  behind a title. Free tier, key '123', 30 requests a minute, which one
 *  header lookup per artist page visit stays well inside.
 *
 *  Entirely optional: no key to configure, and every failure path returns
 *  null so the page falls back to the Spotify avatar it uses today.
 * ------------------------------------------------------------------------- */
const AUDIODB_KEY = '123';
const artistHeaderCache = new BoundedMap(600); // lowercased name -> { at, url }
const ARTIST_HEADER_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14d — artwork is stable

/* Portraits are resolved AFTER search results are on screen, never during a
   search — an Apple Music page is a full HTML document and putting it on the
   critical path made the artist section wait on a decoration. */
ipcMain.handle('artists:portrait', async (_e, artistId, name, viewUrl) => {
  try {
    const id = String(artistId || '');
    const num = id.startsWith(ITUNES_ID_PREFIX) ? id.slice(ITUNES_ID_PREFIX.length) : id;
    const url = await itunesGetArtistPortrait(num, name, viewUrl);
    return { ok: true, url: url || null };
  } catch {
    return { ok: true, url: null };
  }
});

ipcMain.handle('artists:headerImage', async (_e, name, artistId) => {
  const raw = String(name || '').trim();
  if (!raw) return { ok: true, url: null, thumb: null };
  const key = `${raw.toLowerCase()}|${artistId || ''}`;

  const hit = artistHeaderCache.get(key);
  if (hit && Date.now() - hit.at < ARTIST_HEADER_TTL_MS) {
    return { ok: true, url: hit.url, thumb: hit.thumb ?? null };
  }

  const miss = () => {
    artistHeaderCache.set(key, { at: Date.now(), url: null, thumb: null });
    return { ok: true, url: null, thumb: null };
  };

  try {
    const url = `https://www.theaudiodb.com/api/v1/json/${AUDIODB_KEY}/search.php?s=${encodeURIComponent(raw)}`;
    const j = await fetchJsonWithRetry(url, { retries: 2, timeoutMs: 7000 });
    const list = Array.isArray(j?.artists) ? j.artists : [];

    /* Name has to actually match. A search miss returns the nearest thing
       rather than nothing, and hanging someone else's face at the top of the
       page is worse than showing no photo at all. */
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const byName = list.filter((a) => norm(a?.strArtist) === norm(raw));
    if (!byName.length) return miss();

    /* A NAME IS NOT AN IDENTITY.
     *
     * The check above only establishes that TheAudioDB knows *an* artist by
     * this name — and for short, handle-style names it very often knows a
     * different one. That's how a stranger's photo ended up over slayr's page:
     * the name matched exactly, and nothing else was ever asked.
     *
     * So the candidate has to corroborate against the discography we already
     * know is the right artist's. One shared release title is enough — two
     * different acts sharing a name AND a record title is vanishingly rare,
     * whereas sharing just a name is common. If we can't corroborate, we
     * return nothing and the caller falls back to the artist's own cover art,
     * which is unglamorous but is guaranteed to be theirs.
     *
     * Skipped only when the caller gave us no id to check against, which
     * preserves the old behaviour for callers that can't supply one. */
    let matched = null;
    if (!artistId) {
      matched = byName.length === 1 ? byName[0] : null;
    } else {
      const mine = await itunesGetArtistAlbums(
        String(artistId).startsWith(ITUNES_ID_PREFIX)
          ? String(artistId).slice(ITUNES_ID_PREFIX.length)
          : artistId,
        60,
      ).catch(() => []);
      const titles = new Set(mine.map((a) => norm(a.name)).filter(Boolean));

      if (titles.size) {
        for (const cand of byName) {
          const albUrl = `https://www.theaudiodb.com/api/v1/json/${AUDIODB_KEY}/album.php?i=${encodeURIComponent(cand.idArtist)}`;
          // eslint-disable-next-line no-await-in-loop
          const aj = await fetchJsonWithRetry(albUrl, { retries: 1, timeoutMs: 7000 }).catch(() => null);
          const theirs = Array.isArray(aj?.album) ? aj.album : [];
          if (theirs.some((al) => titles.has(norm(al?.strAlbum)))) { matched = cand; break; }
        }
      } else if (byName.length === 1) {
        /* No discography to check against — nothing to corroborate with, so
           accept only when there's a single unambiguous candidate. */
        matched = byName[0];
      }
    }
    if (!matched) return miss();

    /* Preference is about SHAPE first, resolution second — the band is wide
       and short, so a 1000px banner already framed that way beats a 1280px
       16:9 still that still has to lose its top and bottom. Fanart is the
       fallback because it's the field most artists actually have filled in. */
    const picked = matched
      ? (matched.strArtistWideThumb
        || matched.strArtistFanart
        || matched.strArtistBanner
        || matched.strArtistFanart2
        || null)
      : null;

    /* The SQUARE portrait, kept separate rather than folded into the chain
       above. Both are "an image of this artist", but they're cut for different
       holes: `url` fills a wide page header, `thumb` fills a round avatar. Put
       a portrait in the header and it crops to a chin; put a banner in the
       avatar and it crops to an ear. The iTunes fallback can only ever supply
       a record sleeve, so this is the one place a real face comes from. */
    const thumb = matched ? (matched.strArtistThumb || matched.strArtistLogo || null) : null;

    artistHeaderCache.set(key, { at: Date.now(), url: picked, thumb });
    return { ok: true, url: picked, thumb };
  } catch (e) {
    // Cache the miss too — a service that's down shouldn't be retried on
    // every page open for the rest of the session.
    artistHeaderCache.set(key, { at: Date.now(), url: null, thumb: null });
    return { ok: true, url: null, thumb: null };
  }
});

 // artistId -> { at, data }
 // 12h


/**
 * Refresh releases for a list of artist names. Resolves each artist's iTunes
 * artistId on first call (and caches it), then fetches their recent albums and
 * upserts the results into the cache.
 *
 * @param artistNames - normalised artist names (one per artist)
 * @param knownIds    - Map<string, number> of already-resolved iTunes artistIds
 * @returns           - { upserted, failures, resolved } for debugging
 */
async function refreshReleasesForArtists(artistNames, knownIds) {
  const failures = [];
  const resolved = [];
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  // Matches the 60-day prune horizon in upsertArtistReleases.
  const storeCutoff = Date.now() - 60 * 24 * 60 * 60 * 1000;
  const startedAt = Date.now();

  console.log('[releases] refresh starting for', artistNames.length, 'artists');

  // Per-artist work, run several at a time via mapWithConcurrency. Returns a
  // partial result rather than throwing, so one artist's failure can't abort
  // the batch.
  async function processArtist(name) {
    const out = { releases: [], resolvedEntry: null, failure: null };
    try {
      let itunesArtistId = knownIds.get(name.toLowerCase()) ?? null;
      let wasResolved = false;
      if (!itunesArtistId) {
        const artist = await itunesSearchArtistLocal(name);
        if (!artist?.artistId) {
          console.log(`[releases]   "${name}" → NOT FOUND on iTunes`);
          out.failure = { name, reason: 'not found on iTunes' };
          return out;
        }
        itunesArtistId = artist.artistId;
        wasResolved = true;
        console.log(`[releases]   "${name}" → iTunes ID ${itunesArtistId} (matched as "${artist.artistName}")`);
        await setItunesArtistIdForArtist(name, itunesArtistId);
        // Pace ourselves: iTunes throttles around 20 req/min per IP.
        await sleep(ITUNES_RATE_DELAY_MS);
      }
      const albums = await itunesLookupArtistAlbumsLocal(itunesArtistId, 25);
      let recentCount = 0;
      for (const a of albums) {
        /* Field names come from itunesGetArtistAlbums, which returns a
           NORMALISED album (itunesCollectionId / name / artists /
           albumArtUrl), not the raw iTunes row (collectionId /
           collectionName / artistName / artworkUrl).
           This block used to read the raw names. Every one of them came back
           undefined, so collectionId was NaN, and upsertArtistReleases
           skipped the row — silently, and while still reporting ok:true with
           a count of everything it had been handed. Nothing has been written
           to the cache since that client was normalised, which is why the
           feed has been empty regardless of how many real releases existed.
           If these names ever drift again the upsert now logs it. */
        const releaseDate = String(a.releaseDate || '');
        const releaseMs = releaseDate ? new Date(releaseDate).getTime() : 0;
        if (releaseMs >= cutoff) recentCount += 1;
        /* Only keep what could ever be shown.
           This used to push the artist's whole discography — up to 25 albums
           each — and upsertArtistReleases then deleted everything older than
           60 days inside the same transaction. Across a few hundred followed
           artists that's thousands of rows inserted and immediately thrown
           away, followed by a full database export to disk. Filtering here
           turns a refresh from thousands of writes into a few dozen.
           STORE_WINDOW matches the prune horizon, not the 30-day display
           window: a release can age past 30 days between refreshes and must
           still be in the cache to be pruned on schedule rather than
           re-fetched. */
        if (releaseMs < storeCutoff) continue;
        out.releases.push({
          itunesArtistId,
          collectionId: a.itunesCollectionId,
          collectionName: String(a.name || ''),
          /* iTunes' own credit, falling back to the followed name. A collab
             is credited to both artists, and storing the true credit is what
             lets the renderer show "A & B" rather than relabelling it as
             whichever half you happen to follow. */
          artistName: String(a.artists || name),
          releaseDate,
          artworkUrl: a.albumArtUrl || '',
          trackCount: Number(a.trackCount) || Number(a.totalTracks) || 0,
        });
      }
      out.resolvedEntry = { name, itunesArtistId, albumCount: albums.length, recentCount, resolvedThisRun: wasResolved };
      if (recentCount > 0) {
        console.log(`[releases]   "${name}" → ${albums.length} albums total, ${recentCount} in last 30d`);
      } else if (albums.length === 0) {
        console.log(`[releases]   "${name}" → NO albums on iTunes (ID ${itunesArtistId} may be wrong)`);
      }
    } catch (e) {
      console.error('[releases] fetch failed for', name, e?.message || e);
      out.failure = { name, reason: String(e?.message || e) };
    }
    return out;
  }

  const outcomes = await mapWithConcurrency(artistNames, RELEASES_REFRESH_CONCURRENCY, processArtist);

  const allReleases = [];
  for (const o of outcomes) {
    if (o.releases.length) allReleases.push(...o.releases);
    if (o.resolvedEntry) resolved.push(o.resolvedEntry);
    if (o.failure) failures.push(o.failure);
  }

  if (allReleases.length) {
    await upsertArtistReleases(allReleases);
  }
  const recentTotal = resolved.reduce((s, r) => s + r.recentCount, 0);
  const newlyResolved = resolved.filter((r) => r.resolvedThisRun).length;
  /* Timing and shape in the log, because "the refresh is slow" is otherwise
     unattributable between three very different costs: one iTunes request
     per artist at concurrency 2, an extra request plus a rate-limit sleep
     for each artist being resolved for the first time, and the database
     write at the end. */
  const secs = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`[releases] refresh done in ${secs}s — ${resolved.length}/${artistNames.length} artists, ${newlyResolved} newly resolved, ${allReleases.length} rows stored, ${recentTotal} recent, ${failures.length} failures`);

  return { upserted: allReleases.length, resolved, failures };
}

/**
 * iTunes may list multiple editions of the same album — which could show up
 * as duplicate cards on the homepage / Discover / command-center release
 * rows. Collapse to one entry per (artist, album name), preferring the
 * fullest edition (track count), then the newest. First-seen order is preserved
 * so the cache's newest-first sort holds.
 */
function dedupeReleases(list) {
  const seen = new Map(); // groupKey → index in out
  const out = [];
  for (const r of list || []) {
    const key = `${r.itunesArtistId || String(r.artistName || '').toLowerCase()}::${String(r.collectionName || '').trim().toLowerCase()}`;
    const at = seen.get(key);
    if (at == null) { seen.set(key, out.length); out.push(r); continue; }
    const cur = out[at];
    const better = (Number(r.trackCount) || 0) - (Number(cur.trackCount) || 0)
      || (new Date(r.releaseDate || 0).getTime() - new Date(cur.releaseDate || 0).getTime());
    if (better > 0) out[at] = r;
  }
  return out;
}

/** Load current cached releases (within last 30 days). */
ipcMain.handle('releases:loadCached', async () => {
  try {
    await ensureLibraryOpen();
    return { ok: true, releases: dedupeReleases(await loadCachedReleases({ withinDays: 30 })) };
  } catch (e) {
    console.error('[releases:loadCached]', e);
    return { ok: false, error: String(e?.message || e), releases: [] };
  }
});

/**
 * Refresh releases for a provided list of artist names (renderer computes the
 * list by combining auto-followed library artists + manual overrides). Main
 * returns after fetching completes, so the renderer can re-load the cache.
 *
 * `mode` is 'auto' (startup background refresh, subject to cooldown) or
 * 'manual' (user pressed the refresh button, always runs unless already busy).
 */
ipcMain.handle('releases:refresh', async (event, { artistNames, mode = 'manual' } = {}) => {
  if (releasesRefreshInFlight) {
    return { ok: false, error: 'Refresh already in progress' };
  }
  if (mode === 'auto') {
    const now = Date.now();
    if (now - releasesAutoRefreshLastRunAt < RELEASES_AUTO_REFRESH_COOLDOWN_MS) {
      return { ok: true, skipped: true, reason: 'Auto-refresh cooldown' };
    }
  }
  if (!Array.isArray(artistNames) || !artistNames.length) {
    return { ok: true, skipped: true, reason: 'No artists to refresh' };
  }
  releasesRefreshInFlight = true;
  try {
    await ensureLibraryOpen();
    // Look up existing ID cache so we skip search calls when we already know
    const overrides = await loadFollowedArtistOverrides();
    const knownIds = new Map();
    for (const o of overrides) {
      if (o.itunesArtistId) knownIds.set(o.artistName.toLowerCase(), o.itunesArtistId);
    }
    const result = await refreshReleasesForArtists(artistNames, knownIds);
    if (mode === 'auto') releasesAutoRefreshLastRunAt = Date.now();
    return { ok: true, mode, ...result };
  } catch (e) {
    console.error('[releases:refresh]', e);
    return { ok: false, error: String(e?.message || e) };
  } finally {
    releasesRefreshInFlight = false;
  }
});


/** Get current follow-overrides (manual adds + manual excludes). */
ipcMain.handle('releases:loadOverrides', async () => {
  try {
    return { ok: true, overrides: await loadFollowedArtistOverrides() };
  } catch (e) {
    console.error('[releases:loadOverrides]', e);
    return { ok: false, error: String(e?.message || e), overrides: [] };
  }
});

ipcMain.handle('releases:addArtist', async (event, artistName, itunesArtistId = null) => {
  try { return await addFollowedArtist(artistName, itunesArtistId); }
  catch (e) { return { ok: false, error: String(e?.message || e) }; }
});

ipcMain.handle('releases:excludeArtist', async (event, artistName) => {
  try { return await excludeFollowedArtist(artistName); }
  catch (e) { return { ok: false, error: String(e?.message || e) }; }
});

ipcMain.handle('releases:clearOverride', async (event, artistName) => {
  try { return await clearFollowedArtistOverride(artistName); }
  catch (e) { return { ok: false, error: String(e?.message || e) }; }
});

/**
 * Fetch all tracks for a given iTunes collection (album). Returns track
 * metadata shaped for the importer: title, artistName, trackTimeMillis,
 * trackNumber. Used by the New Releases tab to download an album directly.
 */
ipcMain.handle('releases:lookupAlbumTracks', async (event, collectionId) => {
  const id = Number(collectionId);
  if (!Number.isFinite(id)) return { ok: false, error: 'Invalid collectionId' };
  try {
    const q = new URLSearchParams({
      id: String(id),
      entity: 'song',
      limit: '200',
    });
    const res = await net.fetch(`${ITUNES_API}/lookup?${q}`, {
      headers: { 'User-Agent': 'Immerse/1.0' },
    });
    if (!res.ok) throw new Error(`iTunes lookup ${res.status}`);
    const json = await res.json();
    const rows = Array.isArray(json?.results) ? json.results : [];
    const tracks = rows
      .filter((r) => r.wrapperType === 'track' && r.kind === 'song')
      .map((r) => {
        // iTunes uses string enum: 'explicit' | 'cleaned' | 'notExplicit'.
        // Map to boolean for consistency with Spotify's flag.
        let explicit = null;
        if (r.trackExplicitness === 'explicit') explicit = true;
        else if (r.trackExplicitness === 'notExplicit' || r.trackExplicitness === 'cleaned') explicit = false;
        return {
          trackId: Number(r.trackId),
          trackName: String(r.trackName || ''),
          artistName: String(r.artistName || ''),
          collectionName: String(r.collectionName || ''),
          trackNumber: Number(r.trackNumber) || 0,
          trackTimeMillis: Number(r.trackTimeMillis) || 0,
          artworkUrl: String(r.artworkUrl100 || '').replace(/100x100bb\.jpg$/i, '1200x1200bb.jpg'),
          previewUrl: String(r.previewUrl || ''), // 30s m4a clip from iTunes, for in-app preview
          // iTunes omits/false-flags isStreamable on tracks that aren't released
          // yet (e.g. unreleased songs on a pre-order album). Treat missing as
          // available; only an explicit false means "not yet available".
          isStreamable: r.isStreamable !== false,
          explicit,
        };
      })
      .sort((a, b) => a.trackNumber - b.trackNumber);
    return { ok: true, tracks };
  } catch (e) {
    console.error('[releases:lookupAlbumTracks]', e);
    return { ok: false, error: String(e?.message || e) };
  }
});
