/* =========================================================================
 *  studio — profiles, friends and chat
 *
 *  Nothing here takes over the window. Two buttons in the top bar:
 *    - people: the friends list drops down under it, grouped Listening,
 *      Online and Offline, with requests at the top and the add box. A
 *      friend's chat button turns the list into your conversation;
 *    - your picture: your own card, as friends see it. Its Menu (Bloom)
 *      holds your status, sharing, friend code, Edit Profile and Account
 *      and Security. Editing and account settings fade in on the card
 *      itself, with no new screen.
 *  A friend's card pops out beside the list. View Profile opens their full
 *  profile as a panel down the right side.
 *
 *  Everything comes from the store in lib/social.js.
 * ========================================================================= */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  useSocial, signIn, cancelSignIn, signOut, deleteAccount, dismissWelcome, clearNotice, saveProfile, setStatus,
  sendRequest, acceptRequest, declineRequest, cancelRequest, removeFriend, blockUser, unblockUser, removeComputer,
  viewProfile, cachedView, prefetchViews, uploadPicture, removePicture, publishStats, publicArt, socialState,
  myDot, dotOf, unreadTotal, openChat, loadChat, sendMessage, dropFailed, clearIncoming,
  REACTIONS, reactTo, clearReaction,
} from '../../lib/social.js';
import heartGif from '../../assets/react/heart.gif';
import fireGif from '../../assets/react/fire.gif';
import pleadingGif from '../../assets/react/pleading.gif';
import cryingGif from '../../assets/react/crying.gif';
import { playNotify } from '../../lib/notifySound.js';
import { LISTEN_ALONG, joinSession, savedName } from '../../lib/listenAlong.js';
import { useToast } from '../Toasts.jsx';
import { StudioColorPicker } from '../home/Settings.jsx';
import { MENU_SURFACE, MenuItem } from '../home/common.jsx';
import { ago } from '../../lib/format.js';

const SPRING = 'cubic-bezier(.34,1.45,.64,1)';
const CSS = `
.ssc-ib { position: relative; width: 34px; height: 34px; border-radius: 10px; border: none; cursor: pointer; padding: 0;
  display: flex; align-items: center; justify-content: center; background: transparent; color: rgba(var(--st-fg-rgb), 0.5);
  transition: background .16s ease, color .16s ease; -webkit-app-region: no-drag; }
.ssc-ib:hover, .ssc-ib.on { background: rgba(var(--st-fg-rgb), 0.08); color: #fff; }
.ssc-ib .ssc-n { position: absolute; top: 3px; right: 2px; min-width: 16px; height: 16px; padding: 0 4px; box-sizing: border-box; border-radius: 6px;
  font-size: 9.5px; font-weight: 800; line-height: 16px; text-align: center; background: var(--accent); color: var(--accent-ink);
  animation: sscBadge 5s cubic-bezier(.3,.7,.4,1) infinite; transform-origin: 50% 100%; }
/* Drops in with a bounce when it appears, then bounces again every five seconds while something is waiting. */
@keyframes sscBadge {
  0% { transform: translateY(-9px) scale(.6); opacity: 0; } 5% { transform: translateY(0) scale(1.12, .86); opacity: 1; }
  8% { transform: translateY(-5px) scale(.95, 1.06); } 11% { transform: translateY(0) scale(1.05, .95); } 14%, 100% { transform: none; opacity: 1; }
}
.ssc-me { width: 38px; }
.ssc-layer { position: fixed; inset: 0; z-index: 95; pointer-events: none; }
.ssc-layer > * { pointer-events: auto; }
.ssc-surf { -webkit-app-region: no-drag; border-radius: 14px; background: var(--surface, #0A0A0B); border: 1px solid rgba(255,255,255,.1);
  box-shadow: 0 22px 60px rgba(0,0,0,.55); color: #fff; animation: sscIn .22s cubic-bezier(.22,1,.36,1) both; }
@keyframes sscIn { from { opacity: 0; transform: translateY(-6px) scale(.98); } }
/* Opening and closing. Everything here opens from the buttons at the top
   right, so it grows out of that corner and tucks back into it. Moving
   between the friends list, a chat and a card is one surface staying put:
   only what's inside slides (ssc-slide-in, ssc-slide-back). */
.ssc-layer > .ssc-surf, .ssc-layer > .ssc-own { transform-origin: 100% 0; }
.ssc-layer > .ssc-surf, .ssc-layer > .ssc-own, .ssc-layer > .ssc-dlg { animation: sscOpen .26s cubic-bezier(.22,1,.36,1) both; }
@keyframes sscOpen { from { opacity: 0; transform: translateY(-8px) scale(.96); } }
.ssc-layer.is-nav > .ssc-surf { animation: none; }
.ssc-layer.is-nav > .ssc-card { animation: sscTint .3s ease both; }
@keyframes sscTint { from { background-color: #0A0A0B; } }
.ssc-layer.is-closing > * { pointer-events: none; }
.ssc-layer.is-closing > .ssc-surf, .ssc-layer.is-closing > .ssc-own, .ssc-layer.is-closing > .ssc-dlg { animation: sscClose .16s cubic-bezier(.4,0,1,1) both; }
@keyframes sscClose { to { opacity: 0; transform: translateY(-6px) scale(.96); } }
.ssc-layer.is-closing > .ssc-scrim { animation: sscFadeOut .16s ease both; }
.ssc-cmove { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.ssc-panel { position: fixed; width: 352px; display: flex; flex-direction: column; overflow: hidden; }
.ssc-in { flex: 1; min-width: 0; height: 34px; border-radius: 9px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.04);
  color: #fff; font: inherit; font-size: 13px; padding: 0 10px; outline: none; box-sizing: border-box; }
.ssc-in:focus { border-color: rgba(255,255,255,.4); }
select.ssc-in { flex: none; width: auto; padding: 0 6px; }
.ssc-btn { height: 34px; padding: 0 12px; border-radius: 9px; border: 0; background: #fff; color: #111; font: inherit; font-weight: 800; font-size: 13px;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap; cursor: pointer; transition: transform .15s; }
.ssc-btn:active:not(:disabled) { transform: scale(.96); }
.ssc-btn:disabled { opacity: .45; cursor: default; }
.ssc-btn.g { background: rgba(255,255,255,.09); color: #fff; }
.ssc-btn.g:hover:not(:disabled) { background: rgba(255,255,255,.14); }
.ssc-btn.acc { background: var(--cacc, var(--accent)); color: var(--cacc-ink, var(--accent-ink)); }
.ssc-btn.bad { background: rgba(243,114,114,.18); color: #f88; }
.ssc-btn.sm { height: 28px; font-size: 12px; padding: 0 10px; }
.ssc-btn.ic { width: 32px; padding: 0; }
.ssc-err { margin: 0 12px 8px; font-size: 12px; color: #f88; }
.ssc-list { overflow-y: auto; padding: 0 8px 10px; flex: 1; min-height: 0; }
.ssc-empty { padding: 18px 16px; text-align: center; color: rgba(255,255,255,.6); font-size: 13px; line-height: 1.5; }
.ssc-empty b { display: block; color: #fff; font-size: 15px; margin-bottom: 4px; }
.ssc-eq { display: inline-flex; gap: 2px; align-items: flex-end; height: 10px; flex: none; }
.ssc-eq i { width: 2.5px; border-radius: 1px; background: #3ddc84; animation: sscEq .9s ease-in-out infinite; }
.ssc-eq i:nth-child(2) { animation-delay: -.3s; } .ssc-eq i:nth-child(3) { animation-delay: -.6s; }
@keyframes sscEq { 0%,100% { height: 3px; } 50% { height: 10px; } }

/* pictures and the status dot: a dot, a moon, a bar, a ring */
.ssc-av { position: relative; display: inline-block; flex: none; }
.ssc-av > img, .ssc-av > canvas, .ssc-av > .ini { display: block; width: 100%; height: 100%; border-radius: 31%; object-fit: cover; background: #222; box-sizing: border-box; }
.ssc-av > .ini { display: grid; place-items: center; font-weight: 900; color: #fff; }
.ssc-av > img, .ssc-av > canvas, .ssc-av > .ini { -webkit-mask: var(--cut, none); mask: var(--cut, none); }
.ssc-dot { position: absolute; display: block; }
.ssc-dot svg, .ssc-sti svg { display: block; width: 100%; height: 100%; overflow: visible; }
.ssc-dot em { display: none; }
.st-on { --c: #23a55a; } .st-away { --c: #f0b232; } .st-dnd { --c: #f23f43; } .st-off { --c: #80848e; }
.ssc-sti { position: relative; display: inline-block; width: 12px; height: 12px; flex: none; }
/* Lively, on your card: online beats, away rocks with drifting z's, do not disturb shakes its head, invisible breathes */
.ssc-av.big .st-on svg { animation: sscBeat 2.4s ease-in-out infinite; }
.ssc-av.big .st-away svg { animation: sscRock 3.2s ease-in-out infinite; transform-origin: 50% 50%; }
.ssc-av.big .st-away em { display: block; position: absolute; right: -2px; top: -4px; font: 900 11px/1 inherit; font-style: normal; color: #ffe1a0; opacity: 0; pointer-events: none; text-shadow: 0 1px 3px rgba(0,0,0,.6); animation: sscZz 2.4s ease-out infinite; }
.ssc-av.big .st-away em:nth-of-type(2) { animation-delay: .8s; }
.ssc-av.big .st-away em:nth-of-type(3) { animation-delay: 1.6s; }
.ssc-av.big .st-dnd svg { animation: sscNope 3.2s ease-in-out infinite; }
.ssc-av.big .st-off svg { animation: sscFade 2.8s ease-in-out infinite; }
@keyframes sscBeat { 0%, 100% { scale: 1; } 12% { scale: 1.18; } 24% { scale: .97; } 36% { scale: 1.1; } 52% { scale: 1; } }
@keyframes sscRock { 0%, 100% { rotate: -14deg; } 50% { rotate: 12deg; } }
@keyframes sscZz { 0% { opacity: 0; transform: translate(0, 0) scale(.5); } 20% { opacity: 1; } 100% { opacity: 0; transform: translate(70%, -210%) scale(1.15); } }
@keyframes sscNope { 0%, 66%, 100% { translate: 0; rotate: 0deg; } 70% { translate: -12% 0; rotate: -9deg; } 76% { translate: 12% 0; rotate: 9deg; } 82% { translate: -7% 0; rotate: -5deg; } 88% { translate: 4% 0; rotate: 2deg; } 94% { translate: 0; rotate: 0deg; } }
@keyframes sscFade { 0%, 100% { opacity: 1; } 50% { opacity: .5; } }

/* a friend's card and full profile */
.ssc-cardwrap { background: var(--ctint, var(--cbg, #121114)); min-height: 100%; position: relative; }
.ssc-card::-webkit-scrollbar, .ssc-osc::-webkit-scrollbar, .ssc-efm::-webkit-scrollbar, .ssc-alist::-webkit-scrollbar { width: 0; height: 0; display: none; }
.ssc-card { position: fixed; width: 352px; display: flex; flex-direction: column; overflow: hidden; border-radius: 16px; background: var(--ctint, var(--cbg, #121114)); }
.ssc-ban { position: relative; height: 118px; background: var(--cacc, #333); overflow: hidden; }
.ssc-ban > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.ssc-ban .auto { position: absolute; inset: -24px; background-size: cover; background-position: center; filter: blur(18px) saturate(1.4); transform: scale(1.1); }
.ssc-cav { position: absolute; left: 14px; top: 72px; z-index: 2; --ring: var(--cbg, #121114); }
.ssc-cav .ssc-av > img, .ssc-cav .ssc-av > .ini, .ssc-cav .ssc-av > canvas { border: 5px solid var(--cbg, #121114); }

.ssc-bub { position: absolute; z-index: 3; left: 104px; top: 98px; max-width: 214px; padding: 8px 12px; border-radius: 16px; background: var(--bub, #1b1a1f); color: #fff; font: inherit; font-size: 13px; font-weight: 700; line-height: 1.3; text-align: left; box-shadow: 0 6px 18px rgba(0,0,0,.35); border: 0; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.ssc-bub::before { content: ''; position: absolute; left: -7px; bottom: -3px; width: 12px; height: 12px; border-radius: 50%; background: inherit; }
button.ssc-bub { cursor: pointer; }
.ssc-bub.edit { display: block; overflow: visible; -webkit-line-clamp: unset; padding: 6px 10px; width: 214px; outline: 2px solid rgba(255,255,255,.35); }
.ssc-bub.edit input { width: 100%; border: 0; outline: none; background: none; color: #fff; font: inherit; font-size: 13px; font-weight: 700; padding: 2px 0; }
.ssc-bub.edit input::placeholder { color: rgba(255,255,255,.45); }
.ssc-bub.edit small { position: absolute; left: 8px; top: calc(100% + 5px); font-size: 11px; font-weight: 700; color: rgba(255,255,255,.55); white-space: nowrap; }
.ssc-bub.add { color: rgba(255,255,255,.62); outline: 1px dashed rgba(255,255,255,.3); }
.ssc-bub.add:hover { color: #fff; }
.ssc-body { padding: 46px 16px 16px; }
.ssc-body h3 { margin: 0; font-size: 21px; font-weight: 900; letter-spacing: -.02em; line-height: 1.15; overflow-wrap: anywhere; }
.ssc-hd { font-size: 13px; color: rgba(255,255,255,.6); }
.ssc-about { margin: 10px 0 0; font-size: 13.5px; color: rgba(255,255,255,.82); overflow-wrap: anywhere; white-space: pre-line; }
.ssc-box { margin-top: 12px; padding: 12px; border-radius: 12px; background: rgba(0,0,0,.28); }
.ssc-box h4 { margin: 0 0 9px; font-size: 11px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: rgba(255,255,255,.6); display: flex; align-items: center; gap: 7px; }
.ssc-np { display: grid; grid-template-columns: 56px minmax(0,1fr); gap: 11px; align-items: center; }
.ssc-np > img, .ssc-np > .ph { width: 56px; height: 56px; border-radius: 8px; object-fit: cover; background: rgba(255,255,255,.08); }
.ssc-np b { display: block; font-size: 14.5px; font-weight: 900; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssc-np span { display: block; font-size: 12.5px; color: rgba(255,255,255,.6); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssc-bar { grid-column: 1 / -1; display: grid; grid-template-columns: auto minmax(0,1fr) auto; gap: 8px; align-items: center; font-size: 11px; color: rgba(255,255,255,.6); font-variant-numeric: tabular-nums; }
.ssc-bar i { height: 4px; border-radius: 2px; background: rgba(255,255,255,.15); overflow: hidden; }
.ssc-bar i b { display: block; height: 100%; background: #fff; }
.ssc-acts { grid-column: 1 / -1; display: flex; gap: 6px; margin-top: 2px; }
.ssc-acts .ssc-btn { flex: 1; height: 32px; }
.ssc-pins { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 8px; }
.ssc-pins img, .ssc-pins .ph { width: 100%; aspect-ratio: 1; border-radius: 7px; display: block; object-fit: cover; background: rgba(255,255,255,.08); }
.ssc-pins span { display: block; margin-top: 4px; font-size: 11.5px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssc-rep { display: grid; grid-template-columns: 36px minmax(0,1fr) auto; gap: 10px; align-items: center; padding: 4px 0; }
.ssc-rep.n { grid-template-columns: 14px 36px minmax(0,1fr) auto; }
.ssc-rep > em:first-child { font-style: normal; font-size: 12px; font-weight: 900; color: rgba(255,255,255,.45); text-align: center; }
.ssc-rep img, .ssc-rep .ph { width: 36px; height: 36px; border-radius: 6px; object-fit: cover; background: rgba(255,255,255,.08); }
.ssc-rep b { display: block; font-size: 13px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssc-rep span { display: block; font-size: 12px; color: rgba(255,255,255,.6); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssc-rep em { font-style: normal; font-size: 12px; font-weight: 800; color: rgba(255,255,255,.6); white-space: nowrap; }
.ssc-yr { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 8px; }
.ssc-yr b { display: block; font-size: 17px; font-weight: 900; letter-spacing: -.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssc-yr span { font-size: 11px; color: rgba(255,255,255,.6); font-weight: 700; }
.ssc-arts { display: grid; grid-template-columns: repeat(5, minmax(0,1fr)); gap: 8px; text-align: center; }
.ssc-arts img, .ssc-arts .ph { width: 100%; aspect-ratio: 1; border-radius: 50%; display: block; object-fit: cover; background: rgba(255,255,255,.08); }
.ssc-arts span { display: block; margin-top: 4px; font-size: 11px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssc-foot { display: flex; align-items: center; gap: 6px; margin-top: 12px; flex-wrap: wrap; }
.ssc-foot small { margin-right: auto; color: rgba(255,255,255,.42); font-size: 12px; }
.ssc-row { display: flex; gap: 6px; align-items: center; }
.ssc-x { position: absolute; right: 10px; top: 10px; z-index: 3; width: 32px; height: 32px; border-radius: 9px; border: 0; background: rgba(0,0,0,.55); color: #fff; display: grid; place-items: center; cursor: pointer; }
.ssc-x.l { left: 10px; right: auto; }
.ssc-cmove > .ssc-cscroll { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; }
.ssc-cmove > .ssc-cscroll::-webkit-scrollbar { display: none; }
.ssc-cmove > .ssc-foot { flex: none; margin: 0; padding: 10px 12px; background: rgba(0,0,0,.22); border-top: 1px solid rgba(255,255,255,.06); }
.ssc-sendsub { padding: 6px; color: var(--st-text, #fff); }
.ssc-sendsub .lab { padding: 4px 8px 2px; font-size: 10.5px; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; color: rgba(var(--st-fg-rgb), .45); }
.ssc-sendsub .rec { display: grid; grid-template-columns: repeat(4, 1fr); gap: 2px; padding: 4px 0 6px; }
.ssc-sendsub .rec button { border: 0; background: none; border-radius: 10px; padding: 7px 0 5px; display: flex; flex-direction: column; align-items: center; gap: 5px; cursor: pointer;
  font: inherit; font-size: 11.5px; font-weight: 700; color: rgba(var(--st-fg-rgb), .85); min-width: 0; --ring: var(--surface); }
.ssc-sendsub .rec button span.n { max-width: 100%; padding: 0 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssc-sendsub .rec button:hover { background: rgba(var(--st-fg-rgb), .08); }
.ssc-sendsub input { width: 100%; height: 32px; box-sizing: border-box; margin: 2px 0 4px; padding: 0 10px; border-radius: 8px; border: 1px solid rgba(var(--st-fg-rgb), .12); background: rgba(var(--st-fg-rgb), .05); color: inherit; font: inherit; font-size: 13px; outline: none; }
.ssc-sendsub .one { width: 100%; display: flex; align-items: center; gap: 10px; padding: 5px 6px; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; font-size: 13.5px; font-weight: 700; cursor: pointer; text-align: left; --ring: var(--surface); }
.ssc-sendsub .one:hover { background: rgba(var(--st-fg-rgb), .08); }
.ssc-scrim { position: fixed; inset: 0; z-index: 140; background: rgba(0,0,0,.6); animation: sscFade2 .2s ease both; }
@keyframes sscFade2 { from { opacity: 0; } }
.ssc-dlg { position: fixed; z-index: 141; left: 50%; top: 50%; translate: -50% -50%; width: min(560px, calc(100vw - 32px)); max-height: calc(100vh - 48px);
  display: grid; overflow: hidden; border-radius: 18px; background: #121114; border: 1px solid rgba(255,255,255,.1); box-shadow: 0 30px 90px rgba(0,0,0,.7); color: #fff; }
.ssc-form { overflow-y: auto; padding: 20px 22px; display: flex; flex-direction: column; gap: 16px; }
.ssc-form h2 { margin: 0; font-size: 22px; font-weight: 900; letter-spacing: -.02em; }
.ssc-dlgacts { display: flex; gap: 8px; justify-content: flex-end; align-items: center; padding-top: 4px; }
.ssc-signin { width: 340px; padding: 20px; }
.ssc-signin h3 { margin: 0 0 6px; font-size: 19px; font-weight: 900; }
.ssc-signin p { margin: 0 0 14px; font-size: 13.5px; color: rgba(255,255,255,.68); line-height: 1.5; }
.ssc-discord { background: #5865f2; color: #fff; }
.ssc-tick { display: flex; gap: 10px; align-items: flex-start; font-size: 13.5px; line-height: 1.4; margin: 0 0 14px; cursor: pointer; }
.ssc-tick input { margin-top: 2px; accent-color: #3ddc84; }

/* ---- your own card ---- */
.ssc-own { position: fixed; width: 352px; display: flex; flex-direction: column; overflow: hidden; border-radius: 16px; background: var(--ctint, var(--cbg)); border: 1px solid rgba(255,255,255,.1);
  box-shadow: 0 24px 70px rgba(0,0,0,.6); color: #fff; -webkit-app-region: no-drag; animation: sscIn .22s cubic-bezier(.22,1,.36,1) both; --ring: var(--cbg); }
.ssc-stack { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.ssc-osc { flex: 1; min-height: 0; overflow-y: auto; position: relative; }
.ssc-own .ssc-cav { cursor: pointer; }
.ssc-own .ssc-cav:hover .ssc-dot { transform: scale(1.12); }
.ssc-own .ssc-dot { transition: transform .3s ${SPRING}; }
.ssc-mbar { flex: none; position: relative; z-index: 3; padding: 4px 6px; background: rgba(0,0,0,.3); border-top: 1px solid rgba(255,255,255,.07); --ring: #17151a; }
.ssc-mt { position: relative; width: 100%; height: 28px; border: 0; border-radius: 8px; background: none; display: flex; align-items: center; justify-content: center; gap: 6px; color: rgba(255,255,255,.62); font: inherit; font-weight: 800; font-size: 12px; cursor: pointer; }
.ssc-mt:hover { color: #fff; }
.ssc-mt .cv { display: grid; transition: transform .5s ${SPRING}; }
.ssc-mt.on .cv { transform: rotate(180deg); }
.ssc-mt.halo::after { content: ''; position: absolute; inset: 0; border-radius: 8px; animation: sscHalo .7s ease-out; }
@keyframes sscHalo { from { box-shadow: 0 0 0 0 rgba(255,255,255,.35); } to { box-shadow: 0 0 0 14px rgba(255,255,255,0); } }
.ssc-mt.gulp { animation: sscGulp .45s ease-out both; }
@keyframes sscGulp { 0%, 100% { transform: none; } 35% { transform: scale(1.16); } 65% { transform: scale(.94); } 85% { transform: scale(1.03); } }
.ssc-mt.land { animation: sscLand .5s ease-out both; }
@keyframes sscLand { 0%, 100% { transform: none; } 30% { transform: scale(1.08, .78); } 60% { transform: scale(.96, 1.08); } }
.ssc-bl { position: absolute; left: 6px; right: 6px; bottom: calc(100% + 6px); z-index: 5; padding: 4px; border-radius: 14px; background: var(--surface, #0a0a0b); border: 1px solid var(--border, rgba(255,255,255,.1)); box-shadow: 0 22px 60px rgba(0,0,0,.7); }
.ssc-bl.opening { animation: sscBlIn .6s cubic-bezier(.2,.9,.25,1) both; }
@keyframes sscBlIn { from { clip-path: circle(0px at 50% calc(100% + 24px)); } to { clip-path: circle(150% at 50% calc(100% + 24px)); } }
.ssc-bl > * { transform-origin: 50% 100%; }
.ssc-bl.opening > * { animation: sscRowIn .55s ${SPRING} both; animation-delay: calc(120ms + var(--i) * 35ms); }
@keyframes sscRowIn { from { opacity: 0; transform: translateY(12px) scale(.7); } to { opacity: 1; transform: none; } }
.ssc-bl.closing > * { animation: sscRowOut .2s cubic-bezier(.55,0,.75,.2) both; animation-delay: calc(var(--j) * 18ms); }
@keyframes sscRowOut { from { opacity: 1; transform: none; } to { opacity: 0; transform: translateY(30px) scale(.5); } }
.ssc-bl.closing { transform-origin: 50% calc(100% + 20px); animation: sscShrink .34s cubic-bezier(.5,0,.75,.3) .06s both; }
@keyframes sscShrink { 0% { transform: none; opacity: 1; } 18% { transform: scale(1.03); opacity: 1; } 78% { opacity: 1; } 100% { transform: scale(.3, .08); opacity: 0; } }
.ssc-shd { position: absolute; inset: 0; z-index: 2; pointer-events: none; background: linear-gradient(180deg, rgba(0,0,0,0) 30%, rgba(5,4,8,.55)); animation: sscFade2 .3s ease both; }
.ssc-shd.closing { animation: sscFadeOut .4s ease .05s both; }
@keyframes sscFadeOut { to { opacity: 0; } }
.ssc-mi { width: 100%; min-height: 36px; display: flex; align-items: center; gap: 10px; padding: 0 10px; border: 0; border-radius: 8px; background: none; text-align: left; font: inherit; font-size: 13.5px; font-weight: 700; color: rgba(255,255,255,.88); cursor: pointer; transition: background .15s, transform .15s; box-sizing: border-box; }
.ssc-mi:hover, .ssc-mi.hot { background: rgba(var(--st-fg-rgb, 255,255,255), .08); color: #fff; }
.ssc-mi:active { transform: scale(.97); }
.ssc-mi small { margin-left: auto; color: rgba(255,255,255,.45); font-weight: 700; font-size: 12px; }
.ssc-mi .chev { margin-left: auto; opacity: .55; display: grid; }
.ssc-mi.copied { color: #3ddc84; }
.ssc-mi.tall { padding: 7px 10px; align-items: flex-start; }
.ssc-mi.tall .ssc-sti { margin-top: 4px; }
.ssc-mi.tall span span { display: block; font-size: 12px; font-weight: 600; color: rgba(255,255,255,.5); }
.ssc-mi .ck { margin-left: auto; margin-top: 2px; display: grid; }
.ssc-sep { height: 1px; margin: 5px 6px; background: rgba(255,255,255,.08); }
.ssc-tog { margin-left: auto; width: 30px; height: 18px; border-radius: 6px; background: rgba(255,255,255,.2); position: relative; flex: none; transition: background .2s; }
.ssc-tog::after { content: ''; position: absolute; left: 3px; top: 3px; width: 12px; height: 12px; border-radius: 3px; background: #fff; transition: transform .3s ${SPRING}, width .15s; }
.ssc-tog.on { background: #3ddc84; }
.ssc-tog.on::after { transform: translateX(12px); }
*:active > .ssc-tog::after { width: 16px; }
*:active > .ssc-tog.on::after { transform: translateX(8px); }
.ssc-flyout { position: fixed; z-index: 6; width: 272px; padding: 6px; border-radius: 14px; background: var(--surface, #0a0a0b); border: 1px solid var(--border, rgba(255,255,255,.1)); box-shadow: 0 22px 60px rgba(0,0,0,.7); color: #fff;
  animation: sscPop .3s cubic-bezier(.2,.9,.3,1.15) both; transform-origin: 100% 50%; -webkit-app-region: no-drag; }
@keyframes sscPop { from { opacity: 0; transform: scale(.88) translateX(10px); } }
.ssc-cst { padding: 4px 6px 4px; }
.ssc-seg4 { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 3px; padding: 3px; border-radius: 9px; background: rgba(0,0,0,.35); }
.ssc-seg4 button { height: 26px; border: 0; border-radius: 7px; background: none; font: inherit; font-size: 11.5px; font-weight: 800; color: rgba(255,255,255,.65); cursor: pointer; white-space: nowrap; }
.ssc-seg4 button:hover { color: #fff; }
.ssc-seg4 button.on { background: #fff; color: #111; }
.ssc-cst small { display: block; margin: 8px 0 5px; font-size: 11px; font-weight: 800; color: rgba(255,255,255,.5); }
.ssc-cst > span { display: block; font-size: 11px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: rgba(255,255,255,.5); margin: 2px 0 6px; }
.ssc-link { border: 0; background: none; padding: 0; color: rgba(255,255,255,.62); font: inherit; font-size: 12.5px; font-weight: 800; cursor: pointer; }
.ssc-link:hover { color: #fff; }
.ssc-link.bad { color: #f88; }

/* the card becomes the editor: fades through, quickly */
.ssc-efm { position: absolute; inset: 0; z-index: 1; overflow-y: auto; padding: 13px 14px 12px; background: var(--ctint, var(--cbg)); box-sizing: border-box; }
.ssc-own.ph-in .ssc-osc { animation: sscVOut .18s ease-in .06s both; }
.ssc-own.ph-in .ssc-efm { animation: sscFadeIn .18s ease-out .14s both; }
.ssc-own.ph-in .ssc-efm > * { animation: sscSecIn .34s cubic-bezier(.2,.9,.3,1.15) both; animation-delay: calc(160ms + var(--k, 0) * 22ms); }
.ssc-own.ph-out .ssc-efm { animation: sscFOut .16s ease-in both; }
.ssc-own.ph-out .ssc-osc { animation: sscVIn .3s cubic-bezier(.2,.9,.3,1.15) .06s both; }
@keyframes sscVOut { to { opacity: 0; transform: translateY(-16px) scale(.97); } }
@keyframes sscVIn { from { opacity: 0; transform: translateY(-16px) scale(.97); } }
@keyframes sscFadeIn { from { opacity: 0; } }
@keyframes sscFOut { to { opacity: 0; transform: translateY(18px); } }
@keyframes sscSecIn { from { opacity: 0; transform: translateY(16px); } }
.ssc-ebar { flex: none; position: relative; z-index: 3; }
.ssc-ebar-in { display: flex; gap: 8px; padding: 8px; background: rgba(0,0,0,.35); border-top: 1px solid rgba(255,255,255,.08); }
.ssc-ebar-in .ssc-btn { flex: 1; }
.ssc-ebar-in.grow .ssc-btn { animation: sscBarGrow .34s ${SPRING} .1s both; }
.ssc-ebar-in.grow .ssc-btn:first-child { transform-origin: 100% 50%; } .ssc-ebar-in.grow .ssc-btn:last-child { transform-origin: 0 50%; }
.ssc-ebar-in.shrink .ssc-btn { animation: sscBarShrink .16s ease-in both; }
.ssc-ebar-in.shrink .ssc-btn:first-child { transform-origin: 100% 50%; } .ssc-ebar-in.shrink .ssc-btn:last-child { transform-origin: 0 50%; }
@keyframes sscBarGrow { from { opacity: 0; transform: scaleX(.2); } }
@keyframes sscBarShrink { to { opacity: 0; transform: scaleX(.2); } }
.ssc-eh { margin: 0 0 6px; font-size: 17px; font-weight: 900; letter-spacing: -.01em; }
.ssc-fl { display: block; margin-top: 7px; }
.ssc-fl > span:first-child { display: flex; justify-content: space-between; font-size: 10.5px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: rgba(255,255,255,.55); margin-bottom: 4px; }
.ssc-fl > span:first-child small { font-weight: 700; letter-spacing: 0; text-transform: none; color: rgba(255,255,255,.45); font-size: 11px; }
.ssc-fbox { display: block; width: 100%; height: 34px; padding: 0 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,.16); background: rgba(0,0,0,.32); color: #fff; font: inherit; font-size: 13.5px; font-weight: 600; outline: none; box-sizing: border-box; transition: border-color .15s, background .15s, box-shadow .15s; }
.ssc-fbox:hover { border-color: rgba(255,255,255,.28); }
.ssc-fbox:focus { border-color: rgba(255,255,255,.6); background: rgba(0,0,0,.45); box-shadow: 0 0 0 3px rgba(255,255,255,.08); }
.ssc-fbox.bad { border-color: #f77; }
.ssc-fbox:focus-visible, .ssc-in:focus-visible { outline: none; }
.ssc-srch { position: relative; flex: none; }
.ssc-srch svg { position: absolute; left: 11px; top: 50%; translate: 0 -50%; color: rgba(255,255,255,.45); pointer-events: none; }
.ssc-srch .ssc-fbox { height: 36px; padding-left: 34px; background: rgba(255,255,255,.06); border-color: transparent; font-size: 13.5px; }
.ssc-srch .ssc-fbox:focus { background: rgba(255,255,255,.09); border-color: rgba(255,255,255,.22); box-shadow: none; }
textarea.ssc-fbox { height: 48px; padding: 7px 10px; resize: none; line-height: 1.4; }
.ssc-pre { position: relative; display: block; }
.ssc-pre i { position: absolute; left: 10px; top: 50%; translate: 0 -50%; font-style: normal; font-weight: 700; color: rgba(255,255,255,.5); pointer-events: none; }
.ssc-pre .ssc-fbox { padding-left: 24px; }
.ssc-ferr { display: block; font-style: normal; font-size: 11px; font-weight: 700; color: #f88; margin-top: 2px; }
.ssc-row2 { display: grid; grid-template-columns: minmax(0,1.2fr) minmax(0,1fr); gap: 8px; }
.ssc-ebn { position: relative; height: 62px; margin-bottom: 20px; }
.ssc-ebn-img { position: absolute; inset: 0; border-radius: 12px; background-size: cover; background-position: center; overflow: hidden; }
.ssc-ebn-img .auto { position: absolute; inset: -20px; background-size: cover; background-position: center; filter: blur(16px) saturate(1.4); }
.ssc-ebn-ch { position: absolute; right: 8px; top: 8px; display: flex; gap: 5px; }
.ssc-chip { position: relative; display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border-radius: 9px; background: rgba(0,0,0,.6); border: 1px solid rgba(255,255,255,.2); font: inherit; font-size: 12px; font-weight: 800; color: #fff; overflow: hidden; cursor: pointer; }
.ssc-chip:hover { background: rgba(0,0,0,.78); }
.ssc-chip input, .ssc-eav input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.ssc-eav { position: absolute; left: 10px; bottom: -18px; width: 46px; height: 46px; border-radius: 15px; border: 4px solid var(--cbg); background: var(--cbg) center / cover; overflow: hidden; cursor: pointer; }
.ssc-eav b { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(0,0,0,.45); color: #fff; }
.ssc-eav .ini2 { position: absolute; inset: 0; display: grid; place-items: center; font-weight: 900; font-size: 18px; }
.ssc-avx { position: absolute; left: 52px; bottom: -16px; width: 20px; height: 20px; border-radius: 6px; border: 0; background: rgba(0,0,0,.75); color: #fff; display: grid; place-items: center; padding: 0; cursor: pointer; }
.ssc-seg3 { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 3px; padding: 3px; border-radius: 9px; background: rgba(0,0,0,.35); margin-bottom: 4px; }
.ssc-seg3 button { height: 28px; border: 0; border-radius: 7px; background: none; font: inherit; font-size: 12px; font-weight: 800; color: rgba(255,255,255,.65); cursor: pointer; }
.ssc-seg3 button.on { background: #fff; color: #111; }
.ssc-crow { display: flex; align-items: center; gap: 8px; margin-top: 4px; min-height: 26px; }
.ssc-crow .tlab { width: 46px; flex: none; font-size: 11.5px; font-weight: 800; color: rgba(255,255,255,.55); }
.ssc-sws { display: flex; gap: 5px; flex-wrap: wrap; align-items: center; }
.ssc-sws > button { position: relative; width: 22px; height: 22px; border-radius: 7px; border: 2px solid transparent; padding: 0; cursor: pointer; box-sizing: border-box; }
.ssc-sws button.on { border-color: #fff; }

.ssc-small { font-size: 12px; color: rgba(255,255,255,.6); }
.ssc-epins { display: flex; gap: 8px; align-items: center; }
.ssc-epin { position: relative; width: 52px; height: 52px; flex: none; }
.ssc-epin img { width: 52px; height: 52px; border-radius: 8px; display: block; object-fit: cover; background: rgba(255,255,255,.06); }
.ssc-epin .swap { position: absolute; inset: 0; border: 0; border-radius: 8px; background: rgba(0,0,0,.4); color: #fff; display: grid; place-items: center; cursor: pointer; opacity: .85; }
.ssc-epin .swap:hover { opacity: 1; background: rgba(0,0,0,.55); }
.ssc-epin.sel { outline: 2px solid #fff; outline-offset: 2px; border-radius: 8px; }
.ssc-epin .x { position: absolute; right: -6px; top: -6px; width: 20px; height: 20px; border-radius: 50%; border: 2px solid #141217; background: #fff; color: #111; display: grid; place-items: center; padding: 0; cursor: pointer; opacity: 0; transform: scale(.7); transition: opacity .15s, transform .2s ${SPRING}; }
.ssc-epin:hover .x, .ssc-epin:focus-within .x { opacity: 1; transform: none; }
.ssc-epin.add { border: 1.5px dashed rgba(255,255,255,.3); border-radius: 8px; background: none; color: rgba(255,255,255,.6); font-size: 22px; cursor: pointer; box-sizing: border-box; }
.ssc-epin.add:hover { color: #fff; border-color: rgba(255,255,255,.6); }
.ssc-srow { display: flex; width: 100%; align-items: center; justify-content: space-between; height: 28px; padding: 0 2px; border: 0; border-bottom: 1px solid rgba(255,255,255,.08); background: none; color: #fff; font: inherit; font-size: 13px; font-weight: 700; text-align: left; cursor: pointer; }
.ssc-srow:last-child { border-bottom: 0; }
.ssc-albs { position: fixed; z-index: 6; width: 290px; max-height: 380px; display: flex; flex-direction: column; overflow: hidden; padding: 8px; border-radius: 14px; background: var(--surface, #0a0a0b); border: 1px solid var(--border, rgba(255,255,255,.1)); box-shadow: 0 22px 60px rgba(0,0,0,.7); color: #fff; animation: sscPop .3s cubic-bezier(.2,.9,.3,1.15) both; -webkit-app-region: no-drag; }
.ssc-albs h6 { margin: 4px 6px 10px; font-size: 11px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: rgba(255,255,255,.45); }
.ssc-alist { overflow-y: auto; min-height: 0; margin-top: 8px; }
.ssc-pr { width: 100%; display: grid; grid-template-columns: 38px minmax(0,1fr) auto; gap: 10px; align-items: center; padding: 5px 6px; border: 0; border-radius: 9px; background: none; text-align: left; color: #fff; font: inherit; cursor: pointer; }
.ssc-pr:hover:not(:disabled) { background: rgba(255,255,255,.07); }
.ssc-pr:disabled { opacity: .45; cursor: default; }
.ssc-pr img, .ssc-pr .ph { width: 38px; height: 38px; border-radius: 6px; object-fit: cover; background: rgba(255,255,255,.06); display: block; }
.ssc-pr b { display: block; font-size: 13px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssc-pr span { display: block; font-size: 12px; color: rgba(255,255,255,.55); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssc-pr em { font-style: normal; font-size: 11px; font-weight: 800; color: rgba(255,255,255,.55); display: inline-flex; gap: 5px; align-items: center; }
.ssc-pr em.now { color: #3ddc84; }
.ssc-arow { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 10px; background: rgba(0,0,0,.28); margin-bottom: 6px; font-size: 13px; }
.ssc-arow > div { min-width: 0; }
.ssc-arow b { display: block; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssc-arow small { display: block; font-size: 12px; color: rgba(255,255,255,.55); }
.ssc-arow em { font-style: normal; font-size: 11px; font-weight: 800; color: #3ddc84; margin-left: 6px; }
.ssc-saved { position: absolute; z-index: 9; left: 50%; bottom: 52px; translate: -50% 0; padding: 7px 12px; border-radius: 9px; background: #3ddc84; color: #06210f; font-weight: 900; font-size: 13px; display: flex; gap: 6px; align-items: center; pointer-events: none; animation: sscSaved 1.6s cubic-bezier(.2,.9,.3,1.2) both; }
@keyframes sscSaved { 0% { opacity: 0; transform: translateY(10px) scale(.9); } 15% { opacity: 1; transform: none; } 80% { opacity: 1; } 100% { opacity: 0; } }

/* ---- friends and chat: one floating card ---- */
.ssf-head { flex: none; display: flex; align-items: center; gap: 6px; padding: 12px 12px 10px 16px; border-bottom: 1px solid rgba(255,255,255,.07); }
.ssf-head h3 { margin: 0 auto 0 0; font-size: 17px; font-weight: 800; letter-spacing: -.01em; }
.ssf-hb { width: 32px; height: 32px; flex: none; border-radius: 9px; border: 0; padding: 0; background: rgba(255,255,255,.08); color: #fff; display: grid; place-items: center; cursor: pointer; transition: background .15s, color .15s, transform .15s; }
.ssf-hb:hover { background: rgba(255,255,255,.16); }
.ssf-hb:active { transform: scale(.92); }
.ssf-add { flex: none; position: relative; display: flex; align-items: center; margin: 10px 12px 2px; }
.ssf-add .s { position: absolute; left: 11px; display: flex; color: rgba(255,255,255,.42); pointer-events: none; }
.ssf-add input { width: 100%; height: 36px; box-sizing: border-box; padding: 0 70px 0 34px; border-radius: 10px; border: 1px solid rgba(255,255,255,.1); background: rgba(255,255,255,.05); color: #fff; font: inherit; font-size: 13.5px; outline: none; transition: border-color .15s, background .15s; }
.ssf-add input::placeholder { color: rgba(255,255,255,.42); }
.ssf-add input:focus { border-color: rgba(255,255,255,.3); background: rgba(255,255,255,.08); }
.ssf-add button { position: absolute; right: 4px; height: 28px; padding: 0 12px; border-radius: 7px; border: 0; background: #fff; color: #111; font: inherit; font-size: 12.5px; font-weight: 800; cursor: pointer; animation: sscIn .18s ease both; }
.ssf-add button:disabled { opacity: .5; cursor: default; }
.ssf-scroll { flex: 1; min-height: 0; overflow-y: auto; padding-bottom: 8px; scrollbar-width: none; }
.ssf-scroll::-webkit-scrollbar { display: none; }
.ssf-lab { display: flex; justify-content: space-between; margin: 14px 16px 4px; font-size: 11px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; color: rgba(255,255,255,.45); }
.ssf-req { margin: 2px 8px 4px; padding: 10px; border-radius: 12px; background: rgba(255,255,255,.05); display: grid; grid-template-columns: 38px minmax(0,1fr); gap: 8px 10px; align-items: center; }
.ssf-req p { margin: 0; font-size: 13px; color: rgba(255,255,255,.65); line-height: 1.35; }
.ssf-req p b { color: #fff; }
.ssf-req .acts { grid-column: 2; display: flex; gap: 6px; }
.ssf-row { position: relative; display: grid; grid-template-columns: 38px minmax(0,1fr); gap: 11px; align-items: center; margin: 0 6px; padding: 7px 8px; border-radius: 11px; cursor: pointer; outline: none; transition: background .12s; --hov: color-mix(in srgb, var(--surface, #0a0a0b) 93%, #fff); }
.ssf-row:hover, .ssf-row:focus-visible { background: var(--hov); }
.ssf-av { display: block; border: 0; padding: 0; background: none; border-radius: 12px; cursor: pointer; transition: transform .2s ${SPRING}; }
.ssf-av:hover { transform: scale(1.06); }
.ssf-nm { display: flex; align-items: center; gap: 6px; font-size: 14.5px; font-weight: 700; line-height: 1.25; min-width: 0; }
.ssf-nm span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssf-dot { width: 8px; height: 8px; flex: none; border-radius: 50%; background: #fff; animation: sscIn .3s ${SPRING} both; }
.ssf-l2 { display: flex; align-items: center; gap: 5px; font-size: 12.5px; color: rgba(255,255,255,.58); min-width: 0; margin-top: 1px; }
.ssf-l2 span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssf-row.unread .ssf-l2 { color: #fff; font-weight: 700; }
.ssf-row.off .ssf-av, .ssf-row.off .ssf-nm { opacity: .55; }
.ssf-hov { position: absolute; right: 8px; top: 50%; translate: 0 -50%; display: flex; gap: 4px; padding-left: 18px; background: linear-gradient(90deg, transparent, var(--hov) 16px);
  opacity: 0; transform: translateX(6px); pointer-events: none; transition: opacity .14s, transform .22s ${SPRING}; }
.ssf-row:hover .ssf-hov, .ssf-row:focus-within .ssf-hov { opacity: 1; transform: none; pointer-events: auto; }
.ssf-hov .ssf-hb { background: rgba(255,255,255,.12); }
.ssf-hov .ssf-hb:hover { background: #fff; color: #111; }
.ssc-slide-in { animation: sscSlideIn .32s cubic-bezier(.2,.9,.3,1) both; }
.ssc-slide-back { animation: sscSlideBack .32s cubic-bezier(.2,.9,.3,1) both; }
@keyframes sscSlideIn { from { opacity: 0; transform: translateX(30px); } }
@keyframes sscSlideBack { from { opacity: 0; transform: translateX(-30px); } }
@keyframes sscMsgIn { from { opacity: 0; transform: translateY(10px) scale(.94); } }
@keyframes sscPick { from { opacity: 0; transform: scale(.9) translateY(8px); } }
.ssf-chat { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.ssf-chead { flex: none; display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,.07); }
.ssf-who { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; padding: 3px; margin: -3px 0; border: 0; border-radius: 10px; background: none; color: #fff; font: inherit; text-align: left; cursor: pointer; transition: background .12s; }
.ssf-who:hover { background: rgba(255,255,255,.06); }
.ssf-who b { display: block; font-size: 15px; font-weight: 800; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssf-who small { display: flex; align-items: center; gap: 5px; font-size: 12px; color: rgba(255,255,255,.55); min-width: 0; }
.ssf-who small span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssf-thread { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px 6px; display: flex; flex-direction: column; scrollbar-width: none; }
.ssf-thread::-webkit-scrollbar { display: none; }
.ssf-day { align-self: center; margin: 8px 0 2px; font-size: 10.5px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; color: rgba(255,255,255,.38); }
.ssf-grp { display: grid; grid-template-columns: 26px minmax(0,1fr); gap: 8px; margin-top: 10px; align-items: start; }
.ssf-grp.me { grid-template-columns: minmax(0,1fr); }
.ssf-stack { display: flex; flex-direction: column; gap: 3px; align-items: flex-start; min-width: 0; }
.ssf-grp.me .ssf-stack { align-items: flex-end; }
.ssf-nm2 { margin: 0 0 1px 2px; font-size: 11.5px; font-weight: 700; color: rgba(255,255,255,.5); }
.ssf-nm2 time { margin-left: 6px; font-weight: 600; color: rgba(255,255,255,.32); }
.ssf-item { display: flex; flex-direction: column; gap: 3px; align-items: flex-start; max-width: 90%; animation: sscMsgIn .35s cubic-bezier(.2,.9,.3,1.2) both; }
.ssf-grp.me .ssf-item { align-items: flex-end; }
.ssf-item.pending { opacity: .55; }
.ssf-bb { max-width: 100%; padding: 7px 11px; border-radius: 14px; background: rgba(255,255,255,.09); font-size: 13.5px; line-height: 1.4; overflow-wrap: anywhere; white-space: pre-wrap; }
.ssf-grp.me .ssf-bb { background: #f5f5f6; color: #111; font-weight: 500; }
.ssc-failed { font-size: 11.5px; font-weight: 700; color: #f88; display: flex; gap: 8px; align-items: center; }
.ssc-failed button { border: 0; background: none; padding: 0; color: #fff; font: inherit; font-weight: 800; cursor: pointer; text-decoration: underline; }
.ssf-more { align-self: center; margin: 4px 0; }
.ssf-song { width: 268px; max-width: 100%; box-sizing: border-box; display: grid; grid-template-columns: 52px minmax(0,1fr) auto; gap: 10px; align-items: center; padding: 7px 8px 7px 7px;
  border-radius: 13px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.08); transition: border-color .25s, box-shadow .25s; }
.ssf-grp.me .ssf-song { background: rgba(255,255,255,.1); }
.ssf-song.playing { border-color: rgba(61,220,132,.6); box-shadow: 0 0 0 3px rgba(61,220,132,.14); }
.ssf-song .cv { position: relative; width: 52px; height: 52px; padding: 0; border: 0; border-radius: 8px; overflow: hidden; background: rgba(255,255,255,.08); cursor: pointer; }
.ssf-song .cv img, .ssf-song .cv .ph { width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 0; }
.ssf-song .cv .ov { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(0,0,0,.45); color: #fff; opacity: 0; transition: opacity .18s; }
.ssf-song .cv:hover .ov, .ssf-song.playing .cv .ov { opacity: 1; }
.ssf-song .cv .ssc-eq { height: 16px; gap: 3px; }
.ssf-song .cv .ssc-eq i { width: 3.5px; background: #fff; animation-name: sscEqBig; }
@keyframes sscEqBig { 0%, 100% { height: 4px; } 50% { height: 16px; } }
.ssf-song .meta small { display: block; font-size: 10px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: rgba(255,255,255,.42); }
.ssf-song .meta b { display: block; font-size: 13.5px; font-weight: 800; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssf-song .meta span { display: block; font-size: 12px; color: rgba(255,255,255,.6); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssf-grp.me .ssf-song .meta small { color: rgba(255,255,255,.5); }
.ssf-sa { display: flex; gap: 4px; }
/* Reactions under a song: still until they're hovered or just arrived. */
.ssf-rx { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; max-width: 268px; min-height: 0; }
.ssf-grp.me .ssf-rx { justify-content: flex-end; }
.ssf-rx-c { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 8px 0 4px; border-radius: 13px; cursor: pointer; font: inherit; font-size: 12px; font-weight: 800; color: rgba(255,255,255,.8);
  background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.1); transition: background .15s, border-color .15s, transform .15s; animation: sscRxIn .4s cubic-bezier(.2,.9,.3,1.4) both; }
.ssf-rx-c:hover { background: rgba(255,255,255,.13); }
.ssf-rx-c.solo { padding: 0 4px; }
.ssf-grp.me .ssf-rx-add, .ssf-grp.me .ssf-rx-pick { order: -1; }
.ssf-rx-c.mine { background: rgba(255,255,255,.16); border-color: rgba(255,255,255,.42); color: #fff; }
.ssf-rx-c:active { transform: scale(.92); }
.ssf-rx-c img, .ssf-rx-p img { width: 20px; height: 20px; display: block; pointer-events: none; }
.ssf-rx-add { width: 26px; height: 26px; border-radius: 13px; border: 1px dashed rgba(255,255,255,.22); background: none; color: rgba(255,255,255,.55); display: grid; place-items: center; cursor: pointer; padding: 0;
  opacity: 0; transition: opacity .15s, color .15s, border-color .15s; }
.ssf-item:hover .ssf-rx-add, .ssf-rx-add.open, .ssf-rx-add:focus-visible { opacity: 1; }
.ssf-rx-add:hover, .ssf-rx-add.open { color: #fff; border-color: rgba(255,255,255,.5); }
.ssf-rx-pick { display: inline-flex; gap: 2px; padding: 3px; border-radius: 16px; background: rgba(20,20,22,.96); border: 1px solid rgba(255,255,255,.12); box-shadow: 0 8px 24px rgba(0,0,0,.45); animation: sscRxIn .25s cubic-bezier(.2,.9,.3,1.3) both; }
.ssf-rx-p { width: 32px; height: 32px; border-radius: 12px; border: 0; background: none; display: grid; place-items: center; cursor: pointer; padding: 0; transition: background .12s, transform .15s; }
.ssf-rx-p img { width: 26px; height: 26px; }
.ssf-rx-p:hover { background: rgba(255,255,255,.1); transform: scale(1.12); }
.ssf-rx-p.mine { background: rgba(255,255,255,.14); }
@keyframes sscRxIn { from { opacity: 0; transform: scale(.4); } }
@media (prefers-reduced-motion: reduce) { .ssf-rx-c, .ssf-rx-pick { animation: none; } }
.ssf-sq { width: 30px; height: 30px; flex: none; border-radius: 9px; border: 0; padding: 0; background: rgba(255,255,255,.1); color: #fff; display: grid; place-items: center; cursor: pointer; transition: background .15s, color .15s, transform .15s; }
.ssf-sq:hover:not(:disabled) { background: rgba(255,255,255,.18); }
.ssf-sq.w { background: #fff; color: #111; }
.ssf-sq.w:hover:not(:disabled) { background: #e8e8ea; }
.ssf-sq:active:not(:disabled) { transform: scale(.9); }
.ssf-sq:disabled { opacity: .4; cursor: default; }
.ssf-sq.done { color: #3ddc84; opacity: 1; }
.ssf-sq.busy { animation: sscBusy .8s ease-in-out infinite alternate; }
@keyframes sscBusy { to { opacity: .45; } }
.ssf-sq.on { background: #fff; color: #111; }
.ssf-cmp { flex: none; position: relative; padding: 8px 10px 10px; }
.ssf-cin { display: flex; align-items: center; gap: 6px; padding: 5px; border-radius: 13px; border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.03); transition: border-color .15s; }
.ssf-cin:focus-within { border-color: rgba(255,255,255,.28); }
.ssf-cin input { flex: 1; min-width: 0; height: 30px; border: 0; background: none; outline: none; padding: 0 6px; color: #fff; font: inherit; font-size: 13.5px; }
.ssf-cin input::placeholder { color: rgba(255,255,255,.38); }
.ssf-stg { display: flex; align-items: center; gap: 10px; margin: 0 0 8px; padding: 6px; border-radius: 12px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.1); animation: sscMsgIn .25s cubic-bezier(.2,.9,.3,1.2) both; }
.ssf-stg img, .ssf-stg .ph { width: 34px; height: 34px; flex: none; border-radius: 6px; object-fit: cover; display: block; }
.ssf-stg div { flex: 1; min-width: 0; line-height: 1.25; }
.ssf-stg b { display: block; font-size: 13px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssf-stg span { font-size: 12px; color: rgba(255,255,255,.55); }
.ssf-pick { position: absolute; left: 10px; right: 10px; bottom: calc(100% + 2px); z-index: 5; max-height: 340px; display: flex; flex-direction: column; padding: 8px; border-radius: 14px;
  background: var(--surface, #0a0a0b); border: 1px solid rgba(255,255,255,.1); box-shadow: 0 22px 60px rgba(0,0,0,.7); transform-origin: 22px 100%; animation: sscPick .22s ${SPRING} both; }
.ssf-pick .ssf-add { margin: 0 0 4px; }
.ssf-pick .ssf-add input { padding-right: 10px; }
.ssf-pick h6 { margin: 6px 6px 4px; font-size: 10.5px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; color: rgba(255,255,255,.42); }
.ssf-pick .lst { min-height: 0; overflow-y: auto; scrollbar-width: none; }
.ssf-pr { width: 100%; display: grid; grid-template-columns: 36px minmax(0,1fr) auto; gap: 10px; align-items: center; padding: 5px 6px; border: 0; border-radius: 9px; background: none; text-align: left; color: #fff; font: inherit; cursor: pointer; }
.ssf-pr:hover { background: rgba(255,255,255,.07); }
.ssf-pr img, .ssf-pr .ph { width: 36px; height: 36px; border-radius: 6px; object-fit: cover; display: block; background: rgba(255,255,255,.06); }
.ssf-pr b { display: block; font-size: 13.5px; font-weight: 700; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssf-pr div > span { display: block; font-size: 12px; color: rgba(255,255,255,.55); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ssf-pr em { font-style: normal; font-size: 11px; font-weight: 800; color: #3ddc84; display: inline-flex; gap: 5px; align-items: center; }
.ssc-failed { font-size: 11.5px; font-weight: 700; color: #f88; display: flex; gap: 8px; align-items: center; }
.ssc-failed button { border: 0; background: none; padding: 0; color: #fff; font: inherit; font-weight: 800; cursor: pointer; text-decoration: underline; }
@media (prefers-reduced-motion: reduce) {
  .ssc-surf, .ssc-own, .ssc-layer > *, .ssc-eq i, .ssc-scrim, .ssc-bl, .ssc-bl > *, .ssc-efm, .ssc-efm > *, .ssc-osc, .ssf-item, .ssf-grp, .ssf-pick, .ssf-stg, .ssf-hov, .ssf-song .ssc-eq i, .ssc-flyout, .ssc-albs,
  .ssc-av.big .ssc-dot b, .ssc-av.big .ssc-dot b::before, .ssc-av.big .ssc-dot b::after, .ssc-mt, .ssc-ebar-in .ssc-btn, .ssc-slide-in, .ssc-slide-back, .ssc-ib .ssc-n { animation: none !important; }
}
`;
let cssIn = false;
function useCss() {
  useEffect(() => {
    if (cssIn) return;
    cssIn = true;
    const el = document.createElement('style');
    el.setAttribute('data-studio', 'social');
    el.textContent = CSS;
    document.head.appendChild(el);
  }, []);
}

/* ---- small parts ---------------------------------------------------- */

const ico = (d, w = 16, sw = 2) => <svg width={w} height={w} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>;
const ICON = {
  people: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>,
  addp: ico(<><circle cx="10" cy="8" r="4" /><path d="M3 21v-1a6 6 0 0 1 6-6h2M19 14v6M16 17h6" /></>, 16, 2.2),
  prof: ico(<><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" /></>, 16, 2.2),
  pause: <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden><rect x="5" y="4" width="5" height="16" rx="1" /><rect x="14" y="4" width="5" height="16" rx="1" /></svg>,
  playL: <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M7 4v16l13-8z" /></svg>,
  note: ico(<><path d="M9 17V5l10-2v12" /><circle cx="6.5" cy="17" r="2.5" /><circle cx="16.5" cy="15" r="2.5" /></>, 16, 2.2),
  person: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" /></svg>,
  x: ico(<path d="M6 6l12 12M18 6L6 18" />, 14, 2.6),
  check: ico(<path d="M5 12l5 5 9-10" />, 14, 2.8),
  more: <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>,
  up: ico(<path d="M6 15l6-6 6 6" />, 14, 2.4),
  chev: ico(<path d="M9 6l6 6-6 6" />, 14, 2.4),
  back: ico(<path d="M15 6l-6 6 6 6" />, 18, 2.4),
  pen: ico(<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />),
  copy: ico(<><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></>),
  shield: ico(<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />),
  music: ico(<><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></>),
  cam: ico(<><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>),
  swap: ico(<path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />, 18, 2.2),
  chat: ico(<path d="M4 5h16v11H9l-5 4z" />),
  plus: ico(<path d="M12 5v14M5 12h14" />, 18, 2.6),
  send: <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M3.4 20.6 21 12 3.4 3.4 3.4 10l12.6 2-12.6 2z" /></svg>,
  play: <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M7 4v16l13-8z" /></svg>,
  search: ico(<><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>, 15, 2.2),
  queue: ico(<path d="M3 6h13M3 12h13M3 18h8M18 15v6M15 18h6" />, 14, 2.4),
  discord: <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18 18 0 0 0-5.6 0L8.6 3a19.6 19.6 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18a19.8 19.8 0 0 0 6 3l1.3-2.1a12.8 12.8 0 0 1-2-1l.5-.4a14 14 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1L18 21a19.7 19.7 0 0 0 6-3c.5-5.1-.8-9.6-3.7-13.6ZM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z" /></svg>,
};
const Eq = () => <span className="ssc-eq" aria-hidden><i /><i /><i /></span>;

const WHEEL = 'conic-gradient(from 90deg, #ff5b5b, #ffd34d, #5be08a, #4dc8ff, #8a6bff, #ff5bd1, #ff5b5b)';
const COLS = ['#ff4f8b', '#7b5cff', '#2c7be5', '#0f8f7c', '#ff5a2c', '#c4822b'];
const hash = (s) => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const initialOf = (n) => (String(n || '?').trim().match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase();
const lum = (hex) => { const m = /^#([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0; const n = parseInt(m[1], 16); return (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 255000; };
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const fmtInt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const toHex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const sameSong = (a, b) => !!a && !!b && String(a.title).toLowerCase() === String(b.title).toLowerCase() && String(a.artist).toLowerCase() === String(b.artist).toLowerCase();
const spotifyIdOf = (t) => (/^spotify:track:/.test(String(t?.filePath || '')) ? String(t.filePath).slice(14) : '');

/* A colour for a profile with none chosen: the average of its banner or
   picture (the relay serves both with CORS, so they can be read). */
const autoCache = new Map();
function useAutoColour(url) {
  const [c, setC] = useState(() => (url ? autoCache.get(url) || '' : ''));
  useEffect(() => {
    if (!url) { setC(''); return undefined; }
    if (autoCache.has(url)) { setC(autoCache.get(url)); return undefined; }
    let dead = false;
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        const cv = document.createElement('canvas'); cv.width = cv.height = 12;
        const g = cv.getContext('2d'); g.drawImage(im, 0, 0, 12, 12);
        const d = g.getImageData(0, 0, 12, 12).data;
        let r = 0, gg = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) { const w = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) + 20; r += d[i] * w; gg += d[i + 1] * w; b += d[i + 2] * w; n += w; }
        const hx = toHex(r / n, gg / n, b / n);
        autoCache.set(url, hx);
        if (!dead) setC(hx);
      } catch { /* unreadable: stays default */ }
    };
    im.src = url;
    return () => { dead = true; };
  }, [url]);
  return c;
}
/* Colours taken from your banner and picture, for quick picks. */
const palCache = new Map();
function sampleColours(url) {
  return new Promise((res) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        const cv = document.createElement('canvas'); cv.width = cv.height = 24;
        const g = cv.getContext('2d'); g.drawImage(im, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data;
        const buckets = new Map();
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], gg = d[i + 1], b = d[i + 2];
          const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
          if (mx < 36) continue;
          const k = `${Math.round(r / 52)},${Math.round(gg / 52)},${Math.round(b / 52)}`;
          const e = buckets.get(k) || { r: 0, g: 0, b: 0, n: 0, s: 0 };
          e.r += r; e.g += gg; e.b += b; e.n += 1; e.s += (mx - mn) / mx;
          buckets.set(k, e);
        }
        res([...buckets.values()].map((e) => ({ hex: toHex(e.r / e.n, e.g / e.n, e.b / e.n), w: e.n * (0.4 + e.s / e.n) })));
      } catch { res([]); }
    };
    im.onerror = () => res([]);
    im.src = url;
  });
}
const colourGap = (a, b) => { const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); const x = p(a), y = p(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
function usePalette(urls) {
  const key = urls.filter(Boolean).join('|');
  const [p, setP] = useState(() => palCache.get(key) || []);
  useEffect(() => {
    if (!key) { setP([]); return undefined; }
    if (palCache.has(key)) { setP(palCache.get(key)); return undefined; }
    let dead = false;
    Promise.all(key.split('|').map(sampleColours)).then((lists) => {
      const out = [];
      for (const c of lists.flat().sort((a, b) => b.w - a.w)) { if (out.every((o) => colourGap(o, c.hex) > 64)) out.push(c.hex); if (out.length >= 6) break; }
      palCache.set(key, out);
      if (!dead) setP(out);
    });
    return () => { dead = true; };
  }, [key]);
  return p;
}
/* ---- the card's colour, as picked ------------------------------------------
 * The card is painted in the colour you pick, exactly, as long as white text
 * reads on it. Only a colour too light for that is darkened, and only as far
 * as it needs, in OKLCH: lightness changes while hue and saturation stay, so
 * a pale yellow becomes a deeper yellow rather than olive. (Mixing it with
 * near-black in sRGB, as the card used to, darkened every colour to about a
 * fifth and pulled its hue toward that black's.) */
const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linToSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function hexToOklch(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => srgbToLin(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s;
  return { L, C: Math.hypot(A, B), H: Math.atan2(B, A) };
}
function oklchToRgb({ L, C, H }) {
  const A = C * Math.cos(H); const B = C * Math.sin(H);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const inGamut = (rgb) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);
function oklchToHex(c) {
  // Out of sRGB at this lightness: keep the hue and lightness, ease off the
  // saturation until it fits.
  let lo = 0; let hi = c.C; let rgb = oklchToRgb(c);
  if (!inGamut(rgb)) {
    for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (inGamut(oklchToRgb({ ...c, C: mid }))) lo = mid; else hi = mid; }
    rgb = oklchToRgb({ ...c, C: lo });
  }
  return `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, linToSrgb(v))) * 255).toString(16).padStart(2, '0')).join('')}`;
}
/* The lightest a card gets: white text and the card's faint white details
   still read on it. */
const CARD_MAX_L = 0.56;
/** The colour itself when white text reads on it; otherwise the same hue and
 *  saturation, only as much darker as it needs. `atMost` caps it lower. */
function cardShade(hex, atMost = CARD_MAX_L) {
  const c = hexToOklch(hex);
  if (!c) return hex;
  return c.L <= atMost ? hex : oklchToHex({ ...c, L: atMost });
}
/** The card's colours: one colour, or two that fade top to bottom. */
function cardColours(card, auto) {
  const a = card?.acc || auto || '#5b5b66';
  const two = !!(card?.acc && card?.acc2);
  const bg = cardShade(a);
  const c = hexToOklch(a);
  return {
    '--cacc': a, '--cacc-ink': lum(a) > 0.6 ? '#111' : '#fff', '--cbg': bg,
    '--ctint': two ? `linear-gradient(180deg, ${bg}, ${cardShade(card.acc2)})` : bg,
    // The status bubble: the same colour, a step deeper than the card.
    '--bub': c ? oklchToHex({ ...c, L: Math.min(c.L, CARD_MAX_L) * 0.72 }) : bg,
  };
}

/* A picture that holds still until you point at it: GIF avatars in a list
   would otherwise all play at once. Open cards always play. */
/* Whether a picture moves: a GIF with more than one frame, an animated WebP or
   an APNG. Only those get a still frame; everything else is shown as itself. */
const motionCache = new Map();
function isAnimated(src) {
  if (!motionCache.has(src)) {
    motionCache.set(src, fetch(src).then((r) => r.arrayBuffer()).then((buf) => {
      const b = new Uint8Array(buf);
      const has = (s, from = 0, to = b.length) => { for (let i = from; i < to - s.length; i += 1) { let ok = true; for (let k = 0; k < s.length; k += 1) if (b[i + k] !== s.charCodeAt(k)) { ok = false; break; } if (ok) return true; } return false; };
      if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) { // GIF: count image blocks after a graphic control block
        let n = 0; for (let i = 0; i < b.length - 3 && n < 2; i += 1) if (b[i] === 0x21 && b[i + 1] === 0xf9 && b[i + 2] === 0x04) n += 1;
        return n > 1;
      }
      if (has('WEBP', 8, 12)) return has('ANIM', 12, Math.min(b.length, 64));
      if (b[0] === 0x89 && b[1] === 0x50) return has('acTL', 8, Math.min(b.length, 256));
      return false;
    }).catch(() => false));
  }
  return motionCache.get(src);
}
function Still({ src, play, alt = '' }) {
  const cv = useRef(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(false);
    if (!src) return undefined;
    let dead = false;
    isAnimated(src).then((moves) => {
      if (dead || !moves) return;
      const im = new Image();
      im.onload = () => {
        const c = cv.current;
        if (dead || !c) return;
        // Drawn at the size it shows at, in device pixels, and shrunk smoothly, so the still looks like the picture.
        const box = c.parentElement?.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const w = Math.max(1, Math.round((box?.width || 64) * dpr)), h = Math.max(1, Math.round((box?.height || 64) * dpr));
        let src2 = im, sw = im.naturalWidth || w, sh = im.naturalHeight || h;
        // Halve big pictures in steps first: one big jump down is what made the still look sharp and blotchy.
        while (sw / 2 >= w && sh / 2 >= h) {
          const t = document.createElement('canvas'); t.width = Math.round(sw / 2); t.height = Math.round(sh / 2);
          const tx = t.getContext('2d'); tx.imageSmoothingQuality = 'high'; tx.drawImage(src2, 0, 0, t.width, t.height);
          src2 = t; sw = t.width; sh = t.height;
        }
        c.width = w; c.height = h;
        try {
          const x = c.getContext('2d');
          x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
          // object-fit: cover, as the picture itself is shown
          const s = Math.max(w / sw, h / sh), dw = sw * s, dh = sh * s;
          x.drawImage(src2, (w - dw) / 2, (h - dh) / 2, dw, dh);
          setReady(true);
        } catch { /* ignore */ }
      };
      im.src = src;
    });
    return () => { dead = true; };
  }, [src]);
  // Both stay mounted, so the still frame survives pointing in and out.
  return (
    <>
      <img src={src} alt={alt} draggable={false} style={!play && ready ? { display: 'none' } : undefined} />
      <canvas ref={cv} style={play || !ready ? { display: 'none' } : undefined} />
    </>
  );
}

/* Discord's status shapes: a dot, a moon, a dot with a bar, a ring. Cut out
   of a solid circle, so they sit on any background. */
const MARK_IDS = { away: 'ssc-m-away', dnd: 'ssc-m-dnd', off: 'ssc-m-off' };
let marksIn = false;
function useMarks() {
  useEffect(() => {
    if (marksIn) return;
    marksIn = true;
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    el.setAttribute('width', '0'); el.setAttribute('height', '0'); el.setAttribute('aria-hidden', 'true');
    el.style.position = 'absolute';
    el.innerHTML = `<defs>
      <mask id="ssc-m-away" maskContentUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5" fill="#fff"/><circle cx=".25" cy=".25" r=".375" fill="#000"/></mask>
      <mask id="ssc-m-dnd" maskContentUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5" fill="#fff"/><rect x=".125" y=".375" width=".75" height=".25" rx=".125" fill="#000"/></mask>
      <mask id="ssc-m-off" maskContentUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5" fill="#fff"/><circle cx=".5" cy=".5" r=".25" fill="#000"/></mask></defs>`;
    document.body.appendChild(el);
  }, []);
}
const Mark = ({ st }) => (
  <svg viewBox="0 0 10 10" aria-hidden><rect width="10" height="10" rx="5" fill="var(--c)" mask={MARK_IDS[st] ? `url(#${MARK_IDS[st]})` : undefined} /></svg>
);

/** A picture with its status dot. dot: on, away, dnd, off, or nothing. */
function Avatar({ card, dot, size = 40, play = true, ring, big }) {
  useMarks();
  const bg = COLS[hash(card?.uid || card?.name) % COLS.length];
  // Like Discord: the dot sits in a notch cut from the picture, so it needs no ring.
  const ds = Math.max(10, Math.round(size * (big ? 0.22 : 0.3)));
  const inset = big ? Math.round(size * 0.1) : 0;
  const gap = Math.max(2, Math.round(ds * 0.22));
  const cx = inset + ds / 2 - (big ? 0 : 1);
  const cut = dot ? `radial-gradient(circle at calc(100% - ${cx}px) calc(100% - ${cx}px), transparent ${ds / 2 + gap}px, #000 ${ds / 2 + gap + 0.5}px)` : undefined;
  return (
    <span className={`ssc-av${big ? ' big' : ''}`} style={{ width: size, height: size, ...(cut ? { '--cut': cut } : null), ...(ring ? { '--ring': ring } : null) }}>
      {card?.avatar ? <Still src={card.avatar} play={play} /> : <span className="ini" style={{ background: card?.acc || bg, fontSize: size * 0.42 }}>{initialOf(card?.name)}</span>}
      {dot ? <i className={`ssc-dot st-${dot}`} style={{ width: ds, height: ds, right: cx - ds / 2, bottom: cx - ds / 2 }}><Mark st={dot} />{big && dot === 'away' ? <><em>z</em><em>z</em><em>z</em></> : null}</i> : null}
    </span>
  );
}
const Sti = ({ st }) => <span className={`ssc-sti st-${st}`}><Mark st={st} /></span>;

function Ph({ className }) { return <span className={`ph ${className || ''}`} aria-hidden />; }
const Img = ({ src, className }) => (src ? <img className={className} src={src} alt="" draggable={false} /> : <Ph className={className} />);

/* Where a playing song is now, from when it was reported. */
function useProgress(pres) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (pres?.state !== 'on') return undefined;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [pres?.state]);
  if (pres?.state !== 'on') return null;
  const len = pres.song?.durationMs || 0;
  const pos = Math.min(len || Infinity, (pres.pos || 0) + (Date.now() - (pres.at || Date.now())));
  return { pos, len };
}

const customOf = (card) => (card?.custom && (!card.customUntil || card.customUntil > Date.now()) ? card.custom : '');
const dotWord = (d) => ({ on: 'Online', away: 'Away', dnd: 'Do Not Disturb', off: 'Offline' }[d]);
function lineFor(f) {
  const p = f.pres || {};
  const d = dotOf(p);
  if (p.state === 'on' && p.along) return <span>Listening along with {p.along}</span>;
  if (p.state === 'on' && p.song) return <><Eq /><span>{p.song.title} · {p.song.artist}</span></>;
  // A custom status is for while they're around. Otherwise, with nothing playing, nothing shows.
  if (d !== 'off' && customOf(f.card)) return <span>{customOf(f.card)}</span>;
  return null;
}

/* ---- a friend's card ---------------------------------------------- */

function NowBox({ pres, onSearch, onAlong }) {
  const prog = useProgress(pres);
  if (!pres) return null;
  if (pres.state === 'on' && pres.song) {
    const s = pres.song;
    return (
      <div className="ssc-box">
        <h4>{pres.along ? `Listening Along with ${pres.along}` : 'Listening Now'} <Eq /></h4>
        <div className="ssc-np">
          <Img src={s.art} />
          <div style={{ minWidth: 0 }}><b>{s.title}</b><span>{s.artist}</span>{s.album ? <span>{s.album}</span> : null}</div>
          {prog && prog.len ? <div className="ssc-bar"><span>{clock(prog.pos)}</span><i><b style={{ width: `${Math.min(100, (prog.pos / prog.len) * 100)}%` }} /></i><span>{clock(prog.len)}</span></div> : null}
          <div className="ssc-acts">
            {LISTEN_ALONG && pres.session ? <button type="button" className="ssc-btn acc" onClick={() => onAlong?.(pres.session)}>Join Listen Along</button> : null}
            <button type="button" className={`ssc-btn ${pres.session ? 'g' : 'acc'}`} onClick={() => onSearch?.(`${s.title} ${s.artist}`)}>Find This Song</button>
          </div>
        </div>
      </div>
    );
  }
  if (pres.last?.song) {
    const s = pres.last.song;
    return <div className="ssc-box"><h4>Last Played · {ago(pres.last.at)}</h4><div className="ssc-np"><Img src={s.art} /><div style={{ minWidth: 0 }}><b>{s.title}</b><span>{s.artist}</span></div></div></div>;
  }
  return null;
}

function Banner({ card }) {
  if (card?.banner) return <div className="ssc-ban"><img src={card.banner} alt="" draggable={false} /></div>;
  // No banner: their picture, blurred, in its place.
  return <div className="ssc-ban">{card?.avatar ? <div className="auto" style={{ backgroundImage: `url("${card.avatar}")` }} /> : null}</div>;
}

function PinsBox({ pins }) {
  if (!pins?.length) return null;
  return <div className="ssc-box"><h4>Pinned Records</h4><div className="ssc-pins">{pins.map((p, i) => <div key={i}><Img src={p.art} /><span title={`${p.name} · ${p.artist}`}>{p.name}</span></div>)}</div></div>;
}

/** A friend's card. `view` adds the profile's extra parts when loaded. */
function CardBody({ card, pres, about, pins, tops, onSearch, onAlong, children }) {
  const auto = useAutoColour(card?.banner || card?.avatar);
  const custom = customOf(card);
  return (
    <div style={cardColours(card, auto)} className="ssc-cardwrap">
      <Banner card={card} />
      <span className="ssc-cav"><Avatar card={card} dot={pres ? dotOf(pres) : null} size={80} big /></span>
      {custom ? <div className="ssc-bub">{custom}</div> : null}
      <div className="ssc-body">
        <h3>{card?.name}</h3>
        <div className="ssc-hd">@{card?.handle}</div>
        {about ? <p className="ssc-about">{about}</p> : null}
        <NowBox pres={pres} onSearch={onSearch} onAlong={onAlong} />
        <PinsBox pins={pins} />
        {tops?.length ? <div className="ssc-box"><h4>Top Songs This Month</h4>{tops.map((x, i) => <div className="ssc-rep n" key={i}><em>{i + 1}</em><Img src={x.art} /><div style={{ minWidth: 0 }}><b>{x.title}</b><span>{x.artist}</span></div><em>{fmtInt(x.plays)} plays</em></div>)}</div> : null}
        {children}
      </div>
    </div>
  );
}

/* One spot for everything social: the top right corner of the page, just
   inside it. With Lyrics or the Queue up the page ends before that panel, so
   the panel stays clear. */
const SPOT_W = 352;
function spotRect() {
  const W = window.innerWidth, H = window.innerHeight;
  const page = document.querySelector('.sth-scroll');
  const r = page?.getBoundingClientRect();
  const bar = document.querySelector('.sth-topbar');
  const barBottom = bar ? bar.getBoundingClientRect().bottom : 0;
  if (!r || r.width < SPOT_W + 40 || r.height < 300) {
    const q = (friendsBtn() || meBtn())?.getBoundingClientRect();
    const top = (q ? q.bottom : 56) + 8;
    return { right: Math.min(W - 12, q ? q.right : W - 12), top, h: Math.max(320, Math.min(640, H - top - 16)) };
  }
  const top = Math.max(r.top + 10, barBottom + 8);
  return { right: r.right - 10, top, h: Math.max(320, Math.min(640, Math.min(r.bottom, H) - 10 - top)) };
}
function useSpot() {
  const [sp, setSp] = useState(spotRect);
  useEffect(() => {
    let seen = null;
    const ro = new ResizeObserver(() => f());
    function f() {
      const page = document.querySelector('.sth-scroll');
      if (page !== seen) { if (seen) ro.unobserve(seen); if (page) ro.observe(page); seen = page; }
      setSp((o) => { const n = spotRect(); return o.right === n.right && o.top === n.top && o.h === n.h ? o : n; });
    }
    f();
    window.addEventListener('resize', f);
    const t = setInterval(f, 400); // a page change swaps the page out from under the observer
    return () => { ro.disconnect(); window.removeEventListener('resize', f); clearInterval(t); };
  }, []);
  return sp;
}
const spotStyle = (sp) => ({ right: Math.max(12, window.innerWidth - sp.right), top: sp.top, height: sp.h });

/* ---- the whole thing ---------------------------------------------- */

// { panel, card: { uid, from }, chat, back, me, edit, welcome }: one layer, one spot, so only one thing is ever open.
const ui = { open: null, subs: new Set(), editing: false };
const hangs = (o) => !!o && !o.welcome;
const setUi = (v) => {
  const was = hangs(ui.open);
  ui.open = typeof v === 'function' ? v(ui.open) : v;
  ui.subs.forEach((f) => f());
  // With the top bar on hover in compact mode, it stays down while any of this is open.
  if (was !== hangs(ui.open)) window.dispatchEvent(new CustomEvent('studio:social', { detail: { open: hangs(ui.open) } }));
};
function useUi() { const [, b] = useState(0); useEffect(() => { const f = () => b((n) => n + 1); ui.subs.add(f); return () => ui.subs.delete(f); }, []); return ui.open; }
const friendsBtn = () => document.querySelector('[data-ssc-friends]');
const meBtn = () => document.querySelector('[data-ssc-me]');
/** Open a conversation from anywhere: the friends list drops down, already on it. */
export function openConversation(uid) { setUi({ panel: true, chat: uid }); }

export function FriendsButton() {
  useCss();
  const s = useSocial();
  const open = useUi();
  const btn = useRef(null);
  const n = (s.self?.incoming?.length || 0) + unreadTotal();
  const on = open?.panel;
  return (
    <button ref={btn} data-ssc-friends type="button" className={`ssc-ib${on ? ' on' : ''}`} title="Friends" aria-label={n ? `Friends, ${n} new` : 'Friends'} aria-expanded={!!on}
      onClick={() => setUi((o) => (o?.panel ? null : { panel: true }))}>
      {ICON.people}{n ? <span className="ssc-n">{n}</span> : null}
    </button>
  );
}

export function MeButton() {
  useCss();
  const s = useSocial();
  const open = useUi();
  const btn = useRef(null);
  const me = s.self;
  const on = open?.me;
  return (
    <button ref={btn} data-ssc-me type="button" className={`ssc-ib ssc-me${on ? ' on' : ''}`} title={me ? 'Your profile' : 'Sign in to Studio'} aria-label={me ? 'Your profile' : 'Sign in to Studio'} aria-expanded={!!on}
      onClick={() => setUi((o) => (o?.me ? null : { me: true }))}>
      {me ? <Avatar card={me.card} dot={myDot()} size={28} ring="rgb(var(--st-bg-rgb, 0,0,0))" /> : ICON.person}
    </button>
  );
}

/** Everything that floats: mounted once, in StudioHome. */
export function SocialLayer({ onSearch, discordPresenceEnabled, onSetDiscordPresenceEnabled, library, playEvents, coverFor, onPlaySong, onTogglePlay }) {
  useCss();
  const s = useSocial();
  const open = useUi();
  const pushToast = useToast();

  // Notices from the relay become toasts. Do Not Disturb keeps friends quiet.
  useEffect(() => {
    if (!s.notice) return;
    const quiet = myDot() === 'dnd' && (s.notice.kind === 'request' || s.notice.kind === 'accepted');
    if (!quiet) pushToast?.({ message: s.notice.text, kind: s.notice.kind === 'security' ? 'warning' : 'info' });
    if (!quiet && s.notice.kind === 'request') playNotify('request');
    clearNotice();
  }, [s.notice, pushToast]);
  // A message while its conversation isn't open.
  useEffect(() => {
    const m = s.incoming;
    if (!m) return;
    clearIncoming();
    if (myDot() === 'dnd') return;
    const f = s.self?.friends?.find((x) => x.uid === m.uid);
    const name = f?.card?.name || 'A friend';
    playNotify(m.msg.song ? 'song' : 'message');
    const text = m.msg.song ? `${name} sent you ${m.msg.song.title}${m.msg.text ? `: ${m.msg.text}` : ''}` : `${name}: ${m.msg.text}`;
    pushToast?.({ message: text.length > 140 ? `${text.slice(0, 139)}…` : text, kind: 'info', action: { label: 'Reply', onClick: () => openConversation(m.uid) } });
  }, [s.incoming, s.self, pushToast]);
  // A friend reacting to a song while that chat isn't open.
  useEffect(() => {
    const r = s.reaction;
    if (!r) return;
    clearReaction();
    if (myDot() === 'dnd') return;
    const f = s.self?.friends?.find((x) => x.uid === r.uid);
    const name = f?.card?.name || 'A friend';
    const msg = s.chats[r.uid]?.msgs?.find((x) => x.id === r.id);
    const title = msg?.song?.title;
    playNotify('message', { soft: true });
    pushToast?.({ message: `${name} reacted ${REACT_EMOJI[r.emoji] || ''} to ${title || 'your song'}`.replace(/\s+/g, ' '), kind: 'info', action: { label: 'Open', onClick: () => openConversation(r.uid) } });
  }, [s.reaction, s.self, s.chats, pushToast]);
  // Signing in opens your card at the welcome.
  useEffect(() => { if (s.welcome) setUi({ welcome: true }); }, [s.welcome]);

  useStatsSync({ library, playEvents, coverFor, on: !!s.self });
  /* Friends' profiles, loaded ahead of time (and again whenever the friends
     list opens), so a card's pins and top songs are there when it opens. */
  const friendIds = (s.self?.friends || []).map((x) => x.uid).join(',');
  useEffect(() => {
    if (!friendIds) return undefined;
    const t = setTimeout(() => prefetchViews(friendIds.split(',')), 2500);
    return () => clearTimeout(t);
  }, [friendIds]);
  const panelOpen = !!open?.panel;
  useEffect(() => { if (panelOpen && friendIds) prefetchViews(friendIds.split(',')); }, [panelOpen, friendIds]);

  useEffect(() => {
    if (!open || open.welcome) return undefined;
    const down = (e) => {
      if (e.target.closest?.('.ssc-surf, .ssc-ib, .ssc-dlg, .ssc-scrim, .ssc-own, .ssc-flyout, .ssc-albs, [data-rowmenu]')) return;
      if (ui.editing) return; // half-finished edits aren't thrown away by a stray click
      setUi(null);
    };
    const key = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      setUi((o) => (o?.card ? cardBack(o.card) : o?.chat ? { panel: true, back: true } : null));
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key); };
  }, [open]);

  const onAlong = useCallback(async (code) => {
    setUi(null);
    // Listen Along shows its own panel and any error.
    await joinSession(code, savedName() || socialState().self?.card?.name || 'Listener').catch(() => null);
  }, []);
  const search = useCallback((q) => { setUi(null); onSearch?.(q); }, [onSearch]);

  /* Closing plays out before anything unmounts: what was open stays on screen
     for the length of the close, then goes. Opening again partway through
     picks the same surface back up. */
  const [last, setLast] = useState(open);
  useEffect(() => {
    if (open) { setLast(open); return undefined; }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setLast(null); return undefined; }
    const t = setTimeout(() => setLast(null), 170);
    return () => clearTimeout(t);
  }, [open]);
  /* Moving between the friends list, a chat and a friend's card is one
     surface staying where it is, not something closing and opening again.
     Decided once per change of what's open, so later renders don't flip it
     and replay the opening. */
  const step = useRef({ open: null, nav: false });
  if (step.current.open !== open) {
    const fam = (o) => !!o && (!!o.panel || !!o.card);
    step.current = { open, nav: fam(open) && fam(step.current.open) };
  }
  const view = open || last;
  if (!view) return null;
  const shut = !open;
  return createPortal(
    <div className={`ssc-layer${shut ? ' is-closing' : ''}${!shut && step.current.nav ? ' is-nav' : ''}`} aria-hidden={shut || undefined}>
      {view.panel && !view.card ? <FriendsPanel chat={view.chat} back={view.back} onPlaySong={onPlaySong} onTogglePlay={onTogglePlay} onSearch={search} library={library} playEvents={playEvents} coverFor={coverFor} /> : null}
      {view.card ? <FriendCard key={view.card.uid} uid={view.card.uid} from={view.card.from} onSearch={search} onAlong={onAlong} /> : null}
      {view.me ? (s.self ? <OwnCard startEdit={view.edit} library={library} coverFor={coverFor} /> : <SignInCard />) : null}
      {view.welcome ? <Welcome discordPresenceEnabled={discordPresenceEnabled} onSetDiscordPresenceEnabled={onSetDiscordPresenceEnabled} /> : null}
    </div>,
    document.body,
  );
}

/* ---- send a song from its menu ---- */
const CHEV_R = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.5, flexShrink: 0 }}><path d="M9 6l6 6-6 6" /></svg>;
/** Send to Friend in a song's menu: the friends you've talked to most recently first, as pictures, one click to send. */
export function SendToFriendItem({ track, coverFor, accentRgb, subOnLeft, open, onOpen, onDone }) {
  useCss();
  const s = useSocial();
  const pushToast = useToast();
  const [q, setQ] = useState('');
  const me = s.self;
  if (!me || !me.friends?.length || !track) return null;
  const lastAt = (f) => s.chats?.[f.uid]?.msgs?.slice(-1)[0]?.at || 0;
  const list = [...me.friends].sort((a, b) => lastAt(b) - lastAt(a) || String(a.card?.name).localeCompare(String(b.card?.name)));
  const needle = q.trim().toLowerCase();
  const rest = needle ? list.filter((f) => `${f.card?.name} ${f.card?.handle}`.toLowerCase().includes(needle)) : list.slice(4);
  const send = async (f) => {
    onDone();
    const sid = spotifyIdOf(track);
    const art = await publicArt({ title: track.title, artist: track.artist, album: track.album, cover: (coverFor ? coverFor(track) : null) || track.coverArt || '', spotifyId: sid }).catch(() => '');
    const r = await sendMessage(f.uid, { song: { title: track.title || 'Unknown song', artist: track.artist || '', album: track.album || '', durationMs: Math.round((track.duration || 0) * 1000), spotifyId: sid, art } });
    pushToast?.(r?.ok
      ? { message: `Sent ${track.title || 'that song'} to ${f.card?.name || 'your friend'}`, action: { label: 'Open Chat', onClick: () => openConversation(f.uid) } }
      : { message: r?.error || 'Couldn’t send that song.', kind: 'error' });
  };
  return (
    <div style={{ position: 'relative' }} onMouseEnter={onOpen}>
      <MenuItem accentRgb={accentRgb} onClick={onOpen} icon={<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />} label="Send to Friend" trailing={CHEV_R} />
      {open ? (
        <div data-rowmenu="" className="ssc-sendsub sth-libscroll" onWheel={(e) => e.stopPropagation()}
          style={{ position: 'absolute', top: -6, [subOnLeft ? 'right' : 'left']: 'calc(100% + 9px)', width: 252, maxHeight: 360, overflowY: 'auto', ...MENU_SURFACE, animation: 'stFadeUp 0.12s ease both' }}>
          <div className="lab">Send to</div>
          {!needle ? (
            <div className="rec">
              {list.slice(0, 4).map((f) => (
                <button key={f.uid} type="button" title={`Send to ${f.card?.name}`} onClick={() => send(f)}>
                  <Avatar card={f.card} dot={dotOf(f.pres || {})} size={40} play={false} /><span className="n">{f.card?.name}</span>
                </button>
              ))}
            </div>
          ) : null}
          {list.length > 4 ? <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search friends" aria-label="Search friends" spellCheck={false} /> : null}
          {rest.map((f) => (
            <button key={f.uid} type="button" className="one" onClick={() => send(f)}>
              <Avatar card={f.card} dot={dotOf(f.pres || {})} size={28} play={false} /><span>{f.card?.name}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ---- friends list ---- */
function FriendsPanel({ chat, back, onPlaySong, onTogglePlay, onSearch, library, playEvents, coverFor }) {
  const s = useSocial();
  const me = s.self;
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const addRef = useRef(null);
  const style = spotStyle(useSpot());
  if (!me) {
    return (
      <div className="ssc-surf ssc-panel" style={{ ...style, height: 'auto' }}>
        <div className="ssf-head"><h3>Friends</h3><button type="button" className="ssf-hb" title="Close" aria-label="Close" onClick={() => setUi(null)}>{ICON.x}</button></div>
        <div className="ssc-empty" style={{ paddingTop: 14 }}><b>See what your friends are playing</b>Sign in with Discord to make a profile, add friends, and see what they’re listening to.</div>
        <div style={{ padding: '0 14px 16px' }}><SignInButton /></div>
      </div>
    );
  }
  if (chat && me.friends.some((f) => f.uid === chat)) {
    return (
      <div className="ssc-surf ssc-panel" style={style} role="dialog" aria-label="Conversation">
        <ChatView key={chat} uid={chat} onBack={() => setUi({ panel: true, back: true })} onPlaySong={onPlaySong} onTogglePlay={onTogglePlay} onSearch={onSearch} library={library} playEvents={playEvents} coverFor={coverFor} />
      </div>
    );
  }
  const add = async (e) => {
    e.preventDefault();
    if (!q.trim() || busy) return;
    setBusy(true); setMsg('');
    const r = await sendRequest(q.trim());
    setBusy(false);
    if (r.ok) { setMsg(''); setQ(''); } else setMsg(r.error || 'Couldn’t send that request.');
  };
  const unread = me.unread || {};
  const groups = [
    ['Listening', me.friends.filter((f) => f.pres?.state === 'on')],
    ['Online', me.friends.filter((f) => f.pres?.state === 'idle')],
    ['Offline', me.friends.filter((f) => !f.pres || f.pres.state === 'off')],
  ];
  // New messages first, then by name.
  const order = (a, b) => (unread[b.uid] || 0) - (unread[a.uid] || 0) || String(a.card?.name).localeCompare(String(b.card?.name));
  return (
    <div className="ssc-surf ssc-panel" style={style} role="dialog" aria-label="Friends">
      <div className={back ? 'ssc-slide-back' : ''} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
        <div className="ssf-head">
          <h3>Friends</h3>
          {s.status === 'offline' ? <span className="ssc-hd">Reconnecting…</span> : null}
          <button type="button" className="ssf-hb" title="Add Friend" aria-label="Add Friend" onClick={() => addRef.current?.focus()}>{ICON.addp}</button>
          <button type="button" className="ssf-hb" title="Close" aria-label="Close" onClick={() => setUi(null)}>{ICON.x}</button>
        </div>
        <form className="ssf-add" onSubmit={add}>
          <span className="s">{ICON.search}</span>
          <input ref={addRef} value={q} onChange={(e) => { setQ(e.target.value); setMsg(''); }} placeholder="Handle or friend code" aria-label="Add a friend by handle or friend code" autoComplete="off" spellCheck={false} />
          {q.trim() ? <button type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add'}</button> : null}
        </form>
        {msg ? <p className="ssc-err" style={{ margin: '6px 14px 0' }}>{msg}</p> : null}
        <div className="ssf-scroll">
          {me.incoming.length ? <div className="ssf-lab"><span>Requests</span><span>{me.incoming.length}</span></div> : null}
          {me.incoming.map((r) => (
            <div className="ssf-req" key={r.uid}>
              <Avatar card={r.card} size={38} />
              <p><b>{r.card?.name}</b> @{r.card?.handle} wants to be friends</p>
              <div className="acts"><button type="button" className="ssc-btn sm" onClick={() => acceptRequest(r.uid)}>Accept</button><button type="button" className="ssc-btn sm g" onClick={() => declineRequest(r.uid)}>Ignore</button><button type="button" className="ssc-btn sm g" onClick={() => blockUser(r.uid)}>Block</button></div>
            </div>
          ))}
          {me.outgoing.length ? <div className="ssf-lab"><span>Sent</span><span>{me.outgoing.length}</span></div> : null}
          {me.outgoing.map((r) => (
            <div className="ssf-req" key={r.uid}>
              <Avatar card={r.card} size={38} />
              <p>Waiting on <b>{r.card?.name || 'them'}</b> @{r.card?.handle}</p>
              <div className="acts"><button type="button" className="ssc-btn sm g" onClick={() => cancelRequest(r.uid)}>Cancel</button></div>
            </div>
          ))}
          {groups.map(([label, list]) => (list.length ? (
            <React.Fragment key={label}>
              <div className="ssf-lab"><span>{label}</span><span>{list.length}</span></div>
              {list.sort(order).map((f) => <FriendRow key={f.uid} f={f} unread={unread[f.uid] || 0} />)}
            </React.Fragment>
          ) : null))}
          {!me.friends.length && !me.incoming.length && !me.outgoing.length ? (
            <div className="ssc-empty"><b>No friends yet</b>Add someone by their handle, or share your friend code: <b style={{ display: 'inline', fontSize: 13 }}>{me.code}</b></div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/* A friend: click to chat, their picture for their card. Pointing at them shows Message and Profile. */
function FriendRow({ f, unread }) {
  const [hot, setHot] = useState(false);
  const d = dotOf(f.pres || {});
  const last = useSocial().chats[f.uid]?.msgs?.slice(-1)[0];
  const name = f.card?.name || '';
  const chatNow = () => setUi({ panel: true, chat: f.uid });
  const card = (e) => { e.stopPropagation(); setUi({ panel: true, card: { uid: f.uid, from: 'list' } }); };
  const line = unread && last && last.from === f.uid ? <span>{last.song ? `Sent ${last.song.title}` : last.text}</span> : lineFor(f);
  return (
    <div className={`ssf-row${d === 'off' ? ' off' : ''}${unread ? ' unread' : ''}`} role="button" tabIndex={0} aria-label={`Message ${name}`}
      onClick={chatNow} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) chatNow(); }}
      onPointerEnter={() => setHot(true)} onPointerLeave={() => setHot(false)}>
      <button type="button" className="ssf-av" title={`${name}’s Profile`} aria-label={`${name}’s profile`} onClick={card}><Avatar card={f.card} dot={d} size={38} play={hot} /></button>
      <div style={{ minWidth: 0 }}>
        <div className="ssf-nm"><span>{name}</span>{unread ? <i className="ssf-dot" /> : null}</div>
        {line ? <div className="ssf-l2">{line}</div> : null}
      </div>
      <span className="ssf-hov">
        <button type="button" className="ssf-hb" title="Message" aria-label={`Message ${name}`} onClick={(e) => { e.stopPropagation(); chatNow(); }}>{ICON.chat}</button>
        <button type="button" className="ssf-hb" title="Profile" aria-label={`${name}’s profile`} onClick={card}>{ICON.prof}</button>
      </span>
    </div>
  );
}

const cardBack = (c) => (c?.from === 'chat' ? { panel: true, chat: c.uid } : { panel: true, back: true });
function FriendCard({ uid, from, onSearch, onAlong }) {
  const s = useSocial();
  const f = s.self?.friends?.find((x) => x.uid === uid);
  const style = spotStyle(useSpot());
  const [menu, setMenu] = useState(false);
  // The last loaded copy straight away, then the fresh one.
  const [view, setView] = useState(() => cachedView(uid));
  useEffect(() => {
    let dead = false;
    setView(cachedView(uid));
    viewProfile(uid).then((r) => { if (!dead && r.ok) setView(r); });
    return () => { dead = true; };
  }, [uid]);
  if (!f) return null;
  const tops = view?.stats?.rep || [];
  return (
    <div className="ssc-surf ssc-card" style={style} role="dialog" aria-label={`${f.card?.name}’s profile`}>
      <div className="ssc-cmove ssc-slide-in">
      <button type="button" className="ssc-x l" title="Back" aria-label="Back" onClick={() => setUi(cardBack({ uid, from }))}>{ICON.back}</button>
      <div className="ssc-cscroll">
        <CardBody card={f.card} pres={f.pres} about={view?.about} pins={view?.pins} tops={tops} onSearch={onSearch} onAlong={onAlong}>
          {menu ? (
            <div className="ssc-foot">
              <small>Friends since {new Date(f.since).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</small>
              <button type="button" className="ssc-btn g sm" onClick={() => { removeFriend(f.uid); setUi({ panel: true }); }}>Remove Friend</button>
              <button type="button" className="ssc-btn bad sm" onClick={() => { blockUser(f.uid); setUi({ panel: true }); }}>Block</button>
            </div>
          ) : null}
        </CardBody>
      </div>
      <div className="ssc-foot">
        <button type="button" className="ssc-btn" style={{ flex: 1 }} onClick={() => setUi({ panel: true, chat: f.uid })}>{ICON.chat}Message</button>
        <button type="button" className="ssc-btn g ic" aria-label="More" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>{ICON.more}</button>
      </div>
      </div>
    </div>
  );
}

const DAY = 86_400_000;
function dayLabel(at) {
  const d = new Date(at); const t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((t.getTime() - new Date(d).setHours(0, 0, 0, 0)) / DAY);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== t.getFullYear() ? { year: 'numeric' } : {}) });
}
const timeOf = (at) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/* The four reactions a song can get, each an animation that plays while
   it's hovered, or for a moment when it arrives, and holds still otherwise. */
const REACT_GIFS = { heart: heartGif, fire: fireGif, pleading: pleadingGif, crying: cryingGif };
const REACT_NAMES = { heart: 'Love', fire: 'Fire', pleading: 'Pleading', crying: 'Crying' };
export const REACT_EMOJI = { heart: '❤️', fire: '🔥', pleading: '🥺', crying: '😭' };
const stills = new Map();
/** The first frame of a reaction's animation, to show while it rests. */
function useStill(key) {
  const [src, setSrc] = useState(() => stills.get(key) || '');
  useEffect(() => {
    if (stills.has(key)) { setSrc(stills.get(key)); return undefined; }
    let alive = true;
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        const url = c.toDataURL('image/png');
        stills.set(key, url);
        if (alive) setSrc(url);
      } catch { /* shows the animation instead */ }
    };
    img.src = REACT_GIFS[key];
    return () => { alive = false; };
  }, [key]);
  return src;
}
function ReactImg({ k, live }) {
  const still = useStill(k);
  return <img src={live || !still ? REACT_GIFS[k] : still} alt="" draggable={false} />;
}

function Reactions({ reacts, me, friendName, onReact, canReact }) {
  const [open, setOpen] = useState(false);
  const [hot, setHot] = useState(null);       // the chip under the mouse
  const [fresh, setFresh] = useState({});     // just arrived: animate for a moment
  const wrap = useRef(null);
  const prev = useRef(reacts || {});
  useEffect(() => {
    const was = prev.current || {};
    prev.current = reacts || {};
    const grew = REACTIONS.filter((k) => (reacts?.[k]?.length || 0) > (was[k]?.length || 0));
    if (!grew.length) return undefined;
    setFresh((f) => ({ ...f, ...Object.fromEntries(grew.map((k) => [k, true])) }));
    const t = setTimeout(() => setFresh((f) => { const n = { ...f }; grew.forEach((k) => delete n[k]); return n; }), 2600);
    return () => clearTimeout(t);
  }, [reacts]);
  useEffect(() => {
    if (!open) return undefined;
    const down = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  const list = REACTIONS.filter((k) => reacts?.[k]?.length);
  if (!list.length && !canReact) return null;
  const who = (k) => {
    const ids = reacts?.[k] || [];
    const names = ids.map((id) => (id === me ? 'You' : friendName || 'Them'));
    return `${names.join(' and ')} reacted ${REACT_NAMES[k]}`;
  };
  return (
    <div className="ssf-rx" ref={wrap}>
      {list.map((k) => {
        const mine = (reacts[k] || []).includes(me);
        return (
          <button key={k} type="button" className={`ssf-rx-c${mine ? ' mine' : ''}${reacts[k].length > 1 ? '' : ' solo'}`} title={who(k)} aria-label={`${who(k)}. ${mine ? 'Take yours back' : 'React too'}`}
            disabled={!canReact} onMouseEnter={() => setHot(k)} onMouseLeave={() => setHot(null)}
            onClick={() => onReact(k, !mine)}>
            <ReactImg k={k} live={hot === k || fresh[k]} />{reacts[k].length > 1 ? reacts[k].length : null}
          </button>
        );
      })}
      {canReact ? (
        open ? (
          <span className="ssf-rx-pick" role="menu" aria-label="React">
            {REACTIONS.map((k) => {
              const mine = (reacts?.[k] || []).includes(me);
              return (
                <button key={k} type="button" role="menuitem" className={`ssf-rx-p${mine ? ' mine' : ''}`} title={REACT_NAMES[k]} aria-label={`${REACT_NAMES[k]}${mine ? ', yours' : ''}`}
                  onClick={() => { onReact(k, !mine); setOpen(false); }}>
                  <ReactImg k={k} live />
                </button>
              );
            })}
          </span>
        ) : (
          <button type="button" className="ssf-rx-add" title="React" aria-label="React" onClick={() => setOpen(true)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" /><path d="M9 9.5h.01M15 9.5h.01" />
            </svg>
          </button>
        )
      ) : null}
    </div>
  );
}

function SongCard({ song, mine, onPlaySong, onTogglePlay }) {
  const s = useSocial();
  const [busy, setBusy] = useState('');
  const [queued, setQueued] = useState(false);
  const current = sameSong(s.myNow?.song, song);
  const playing = current && s.myNow?.playing;
  const go = async (how) => {
    if (busy) return;
    // The song that's on already: play and pause it, rather than starting it over.
    if (how === 'play' && current && onTogglePlay) { onTogglePlay(); return; }
    setBusy(how);
    const ok = await onPlaySong?.(song, how).catch(() => false);
    setBusy('');
    if (ok && how === 'queue') setQueued(true);
  };
  const sub = [song.artist, song.album].filter(Boolean).join(' · ');
  return (
    <div className={`ssf-song${playing ? ' playing' : ''}`}>
      <button type="button" className="cv" onClick={() => go('play')} aria-label={playing ? 'Pause' : `Play ${song.title}`}><Img src={song.art} /><i className="ov">{playing ? <Eq /> : ICON.playL}</i></button>
      <div className="meta" style={{ minWidth: 0 }}><small>{mine ? 'You sent' : 'Sent you'}</small><b title={song.title}>{song.title}</b><span title={sub}>{sub}</span></div>
      <div className="ssf-sa">
        <button type="button" className={`ssf-sq w${busy === 'play' ? ' busy' : ''}`} title={playing ? 'Pause' : busy === 'play' ? 'Finding it…' : 'Play'} aria-label={playing ? 'Pause' : 'Play'} onClick={() => go('play')} disabled={busy === 'play'}>{playing ? ICON.pause : ICON.play}</button>
        <button type="button" className={`ssf-sq${queued ? ' done' : ''}${busy === 'queue' ? ' busy' : ''}`} title={queued ? 'Added to Queue' : 'Add to Queue'} aria-label={queued ? 'Added to queue' : 'Add to queue'} onClick={() => go('queue')} disabled={queued || busy === 'queue'}>{queued ? ICON.check : ICON.queue}</button>
      </div>
    </div>
  );
}

function ChatView({ uid, onBack, onPlaySong, onTogglePlay, library, playEvents, coverFor }) {
  const s = useSocial();
  const pushToast = useToast();
  const f = s.self?.friends?.find((x) => x.uid === uid);
  const chat = s.chats[uid] || { msgs: [] };
  const [text, setText] = useState('');
  const [attach, setAttach] = useState(false);
  const [staged, setStaged] = useState(null); // { song } or { track }: sent with your note, or on its own
  const [q, setQ] = useState('');
  const th = useRef(null);
  const inp = useRef(null);
  const stick = useRef(true);
  useEffect(() => { openChat(uid); inp.current?.focus(); return () => openChat(''); }, [uid]);
  const n = chat.msgs.length;
  useLayoutEffect(() => { const el = th.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [n, uid]);
  // What you might send: what you're playing, then what you played lately, or a search of your library.
  const recent = useMemo(() => {
    const byId = new Map((library || []).map((t) => [t.id, t]));
    const out = []; const seen = new Set();
    for (let i = (playEvents || []).length - 1; i >= 0 && out.length < 30; i -= 1) {
      const t = byId.get(playEvents[i]?.id); if (!t || seen.has(t.id)) continue; seen.add(t.id); out.push(t);
    }
    return out.length ? out : (library || []).slice(0, 30);
  }, [library, playEvents]);
  const found = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return recent;
    return (library || []).filter((t) => `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(k)).slice(0, 40);
  }, [q, library, recent]);
  // Messages in runs: one picture and name per run from the same person, a few minutes apart.
  const rows = useMemo(() => {
    const out = []; let g = null;
    chat.msgs.forEach((m, k) => {
      const prev = chat.msgs[k - 1];
      if (!prev || dayLabel(prev.at) !== dayLabel(m.at)) { g = null; out.push({ day: dayLabel(m.at), key: `d-${m.id}` }); }
      const mine = m.from !== uid;
      if (!g || g.mine !== mine || m.at - g.last > 5 * 60_000) { g = { mine, at: m.at, last: m.at, items: [], key: m.id }; out.push(g); }
      g.items.push(m); g.last = m.at;
    });
    return out;
  }, [chat.msgs, uid]);
  if (!f) return null;
  const p = f.pres || {};
  const d = dotOf(p);
  const name = f.card?.name || '';
  const songOf = async (t) => {
    const sid = spotifyIdOf(t);
    const art = await publicArt({ title: t.title, artist: t.artist, album: t.album, cover: (coverFor ? coverFor(t) : null) || t.coverArt || '', spotifyId: sid }).catch(() => '');
    return { title: t.title || 'Unknown song', artist: t.artist || '', album: t.album || '', durationMs: Math.round((t.duration || 0) * 1000), spotifyId: sid, art };
  };
  const send = async (e) => {
    e?.preventDefault();
    const words = text.trim();
    if (!words && !staged) return;
    const st = staged;
    setText(''); setStaged(null); setAttach(false); stick.current = true;
    const song = st ? (st.song || await songOf(st.track)) : null;
    await sendMessage(uid, { text: words, song });
    inp.current?.focus();
  };
  const stage = (x) => { setStaged(x); setAttach(false); setQ(''); inp.current?.focus(); };
  const now = s.myNow?.song;
  const onScroll = (e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; };
  const shown = staged ? (staged.song || { title: staged.track.title, artist: staged.track.artist, art: coverFor ? coverFor(staged.track) : staged.track.coverArt }) : null;
  return (
    <div className="ssf-chat ssc-slide-in">
      <div className="ssf-chead">
        <button type="button" className="ssf-hb" title="Back to Friends" aria-label="Back to friends" onClick={onBack}>{ICON.back}</button>
        <button type="button" className="ssf-who" title={`${name}’s Profile`} aria-label={`${name}’s profile`} onClick={() => setUi({ panel: true, card: { uid, from: 'chat' } })}>
          <Avatar card={f.card} dot={d} size={34} />
          <span style={{ minWidth: 0 }}><b>{name}</b><small>{p.state === 'on' && p.song ? <><Eq /><span>{p.song.title} · {p.song.artist}</span></> : <span>{customOf(f.card) && d !== 'off' ? customOf(f.card) : dotWord(d)}</span>}</small></span>
        </button>
        <button type="button" className="ssf-hb" title="Close" aria-label="Close" onClick={() => setUi(null)}>{ICON.x}</button>
      </div>
      <div className="ssf-thread" ref={th} onScroll={onScroll}>
        {chat.more ? <button type="button" className="ssc-btn g sm ssf-more" onClick={() => { stick.current = false; loadChat(uid, true); }}>Load Earlier</button> : null}
        {!chat.msgs.length && chat.loaded ? <div className="ssc-empty" style={{ margin: 'auto 0' }}><b>No messages yet</b>Say hi, or press the note to send {name} a song.</div> : null}
        {!chat.loaded && chat.loading ? <div className="ssc-empty" style={{ margin: 'auto 0' }}>Loading…</div> : null}
        {chat.error ? <p className="ssc-err" style={{ margin: 'auto 0' }}>{chat.error}</p> : null}
        {rows.map((g) => (g.day ? <div className="ssf-day" key={g.key}>{g.day}</div> : (
          <div className={`ssf-grp${g.mine ? ' me' : ''}`} key={g.key}>
            {g.mine ? null : <Avatar card={f.card} size={26} />}
            <div className="ssf-stack">
              {g.mine ? null : <div className="ssf-nm2">{name}<time>{timeOf(g.at)}</time></div>}
              {g.items.map((m) => (
                <div className={`ssf-item${m.pending ? ' pending' : ''}`} key={m.id} title={timeOf(m.at)}>
                  {m.song ? <SongCard song={m.song} mine={g.mine} onPlaySong={onPlaySong} onTogglePlay={onTogglePlay} /> : null}
                  {m.song ? (
                    <Reactions reacts={m.reacts} me={s.self?.uid} friendName={name} canReact={!m.pending && !m.failed && !String(m.id).startsWith('tmp-')}
                      onReact={(k, on) => { reactTo(uid, m.id, k, on).then((r) => { if (r && !r.ok && r.error) pushToast?.({ message: r.error, kind: 'error' }); }); }} />
                  ) : null}
                  {m.text ? <div className="ssf-bb">{m.text}</div> : null}
                  {m.failed ? <span className="ssc-failed">{m.failed}<button type="button" onClick={() => { dropFailed(uid, m.id); sendMessage(uid, { text: m.text || '', song: m.song || null }); }}>Retry</button><button type="button" onClick={() => dropFailed(uid, m.id)}>Remove</button></span> : null}
                </div>
              ))}
            </div>
          </div>
        )))}
      </div>
      <form className="ssf-cmp" onSubmit={send}>
        {attach ? (
          <div className="ssf-pick">
            <div className="ssf-add"><span className="s">{ICON.search}</span><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your songs" aria-label="Search your songs" autoComplete="off" spellCheck={false}
              onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAttach(false); inp.current?.focus(); } }} /></div>
            {!q.trim() ? <h6>Recently Played</h6> : null}
            <div className="lst">
              {now && !q.trim() ? (
                <button type="button" className="ssf-pr" onClick={() => stage({ song: { title: now.title, artist: now.artist, album: now.album, durationMs: now.durationMs, spotifyId: now.spotifyId, art: now.art } })}>
                  <Img src={now.art} /><div style={{ minWidth: 0 }}><b>{now.title}</b><span>{now.artist}</span></div><em><Eq />Playing</em>
                </button>
              ) : null}
              {found.filter((t) => !now || q.trim() || !sameSong(now, t)).map((t) => (
                <button type="button" className="ssf-pr" key={t.id} onClick={() => stage({ track: t })}>
                  <Img src={coverFor ? coverFor(t) : t.coverArt} /><div style={{ minWidth: 0 }}><b>{t.title}</b><span>{t.artist}</span></div><span />
                </button>
              ))}
              {!found.length ? <div className="ssc-empty">Nothing in your library matches that.</div> : null}
            </div>
          </div>
        ) : null}
        {shown ? (
          <div className="ssf-stg"><Img src={shown.art} /><div><b>{shown.title}</b><span>{shown.artist}</span></div>
            <button type="button" className="ssf-sq" title="Remove" aria-label="Remove the song" onClick={() => { setStaged(null); inp.current?.focus(); }}>{ICON.x}</button></div>
        ) : null}
        <div className="ssf-cin">
          <button type="button" className={`ssf-sq${attach ? ' on' : ''}`} title="Send a Song" aria-label="Send a song" aria-expanded={attach} onClick={() => { setAttach((a) => !a); setQ(''); }}>{ICON.note}</button>
          <input ref={inp} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder={shown ? 'Add a note, or just send it' : `Message ${name}`} aria-label={`Message ${name}`} autoComplete="off"
            onKeyDown={(e) => { if (e.key === 'Escape' && (attach || staged)) { e.preventDefault(); e.stopPropagation(); if (attach) setAttach(false); else setStaged(null); } }} />
          <button type="submit" className="ssf-sq w" title="Send" aria-label="Send" disabled={!text.trim() && !staged}>{ICON.send}</button>
        </div>
      </form>
    </div>
  );
}

/* ---- you ---- */
const MODES = [['online', 'Online', '', 'on'], ['away', 'Away', 'Set on its own after 10 minutes away', 'away'], ['dnd', 'Do Not Disturb', 'No pop ups from friends', 'dnd'], ['invisible', 'Invisible', 'You look offline, and can still see everyone', 'off']];
const CLEARS = [['1h', '1 Hour', 3600_000], ['4h', '4 Hours', 4 * 3600_000], ['today', 'Today', 0], ['never', 'Never', -1]];
const untilFor = (k) => { const c = CLEARS.find((x) => x[0] === k); if (!c || c[2] < 0) return 0; if (c[2]) return Date.now() + c[2]; const d = new Date(); d.setHours(24, 0, 0, 0); return d.getTime(); };
const W = (ms) => new Promise((r) => setTimeout(r, ms));

/** Albums in your library, for pinning. */
function useAlbums(library, coverFor) {
  return useMemo(() => {
    const m = new Map();
    for (const t of library || []) {
      if (!t?.album) continue;
      const artist = String(t.artist || '').split(/,\s|\s&\s|\sfeat\.?\s/i)[0];
      const k = `${t.album}::${artist}`.toLowerCase();
      if (!m.has(k)) m.set(k, { name: t.album, artist, cover: coverFor ? coverFor(t) : t.coverArt });
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [library, coverFor]);
}

function draftOf(me) {
  const p = me.profile;
  return {
    name: p.name || '', handle: p.handle || '', about: p.about || '',
    mode: p.acc ? (p.acc2 ? 'two' : 'one') : 'auto', acc: p.acc || '', acc2: p.acc2 || '',
    pins: (p.pins || []).slice(0, 3), show: { now: p.show?.now !== false, pins: p.show?.pins !== false, rep: p.show?.rep !== false },
    ban: { url: me.card.banner || '', file: null, gone: false }, av: { url: me.card.avatar || '', file: null, gone: false },
  };
}

/**
 * Your own card. Menu (Bloom) opens out of the bar; Edit Profile and Account
 * and Security fade the card itself into a form, with Cancel and Save where
 * the menu was. startEdit opens straight into editing (from the welcome).
 */
function OwnCard({ startEdit, library, coverFor }) {
  const s = useSocial();
  const me = s.self;
  const pushToast = useToast();
  const cardRef = useRef(null);
  const sp = useSpot();
  const [menu, setMenu] = useState('closed'); // closed | opening | open | closing
  const [mtFx, setMtFx] = useState('');
  const [phase, setPhase] = useState('view'); // view | in | on | out
  const [form, setForm] = useState('edit'); // edit | account
  const [barFx, setBarFx] = useState('');
  const [stOpen, setStOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [albAt, setAlbAt] = useState(-1);
  const [albQ, setAlbQ] = useState('');
  const [custom, setCustom] = useState(me.status.custom || '');
  const [clearIn, setClearIn] = useState('today');
  const [confirm, setConfirm] = useState('');
  const [did, setDid] = useState('');
  const alive = useRef(true);
  // Set on every mount: StrictMode mounts, unmounts and mounts again.
  useEffect(() => { alive.current = true; return () => { alive.current = false; ui.editing = false; }; }, []);
  useEffect(() => { window.electronAPI?.accountStatus?.().then((st) => setDid(st?.did || '')).catch(() => {}); }, []);
  const albums = useAlbums(library, coverFor);
  const editing = phase !== 'view';
  useEffect(() => { ui.editing = editing; }, [editing]);

  // Pictures picked while editing show here, and are only sent on Save.
  const banUrl = d ? (d.ban.gone ? '' : d.ban.url) : me.card.banner;
  const avUrl = d ? (d.av.gone ? '' : d.av.url) : me.card.avatar;
  const autoC = useAutoColour(banUrl || avUrl);
  const palette = usePalette([banUrl, avUrl]);
  const look = d ? { ...me.card, avatar: avUrl, banner: banUrl, acc: d.mode === 'auto' ? '' : d.acc, acc2: d.mode === 'two' ? d.acc2 : '' } : me.card;
  const vars = cardColours(look, autoC);
  const dot = myDot();
  const show = me.profile.show || {};
  const now = me.status.share !== false && dot !== 'off' && show.now !== false ? s.myNow : null;
  const rep = show.rep !== false ? (s.myStats?.rep || []) : [];
  const pins = show.pins !== false ? (me.profile.pins || []) : [];
  const myCustom = customOf(me.card);

  /* ---- the menu ---- */
  const openMenu = () => { setMenu('opening'); setMtFx('halo'); setTimeout(() => { if (!alive.current) return; setMenu((m) => (m === 'opening' ? 'open' : m)); setMtFx(''); }, 700); };
  const closeMenu = async () => {
    setStOpen(false); setMenu('closing'); setMtFx('');
    await W(420); if (!alive.current) return;
    setMenu('closed'); setMtFx('gulp');
    setTimeout(() => alive.current && setMtFx(''), 500);
  };
  const toggleMenu = () => { if (menu === 'open' || menu === 'opening') closeMenu(); else if (menu === 'closed') openMenu(); };
  const [bubEdit, setBubEdit] = useState(false);
  const bubOn = useRef(false);
  const startBub = () => { setCustom(customOf(me.card) || ''); setStOpen(false); bubOn.current = true; setBubEdit(true); };
  const commitBub = () => {
    if (!bubOn.current) return;
    bubOn.current = false;
    setBubEdit(false);
    const v = custom.trim();
    if (v !== (customOf(me.card) || '')) setStatus({ custom: v, until: v ? untilFor(clearIn) : 0 });
  };
  const statusMenu = () => { if (menu === 'closed') { openMenu(); setTimeout(() => alive.current && setStOpen(true), 380); } else setStOpen((o) => !o); };

  /* ---- editing: everything happens at once, so it's quick ---- */
  const begin = useCallback(async (which) => {
    setForm(which); setStOpen(false); setErr(''); setConfirm(''); setAlbAt(-1);
    setD(which === 'edit' ? draftOf(me) : null);
    setMenu((m) => (m === 'closed' ? 'closed' : 'closing'));
    setPhase('in'); setBarFx('grow');
    await W(400); if (!alive.current) return;
    setMenu('closed'); setBarFx('');
    await W(300); if (!alive.current) return;
    setPhase((p) => (p === 'in' ? 'on' : p));
  }, [me]);
  const end = async (didSave) => {
    setAlbAt(-1);
    setPhase('out'); setBarFx('shrink');
    await W(230); if (!alive.current) return;
    setPhase('view'); setBarFx(''); setMtFx('land'); setD(null); setErr(''); setBusy(false);
    if (didSave) { setSaved(true); setTimeout(() => alive.current && setSaved(false), 1600); }
    setTimeout(() => alive.current && setMtFx(''), 600);
  };
  const started = useRef(false);
  useEffect(() => { if (startEdit && !started.current) { started.current = true; begin('edit'); } }, [startEdit, begin]);
  useEffect(() => {
    const key = (e) => {
      if (e.key !== 'Escape' || document.querySelector('[data-colour-picker]')) return;
      if (albAt >= 0) { setAlbAt(-1); e.preventDefault(); return; }
      if (stOpen) { setStOpen(false); e.preventDefault(); return; }
      if (phase === 'on' || phase === 'in') { e.preventDefault(); end(false); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });

  /* ---- the form ---- */
  const setDraft = (patch) => setD((x) => ({ ...x, ...patch }));
  const nameErr = d && !d.name.trim() ? 'Your name can’t be empty' : '';
  const handleErr = d && d.handle.length < 2 ? 'At least 2 characters' : '';
  const pick = (kind, e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { setErr('Pictures can be PNG, JPG, WebP or GIF.'); return; }
    const max = kind === 'ban' ? 4 : 2;
    if (file.size > max * 1048576) { setErr(`That picture is over ${max} MB.`); return; }
    setErr('');
    setD((x) => { const was = x[kind]; if (was.file && was.url.startsWith('blob:')) URL.revokeObjectURL(was.url); return { ...x, [kind]: { url: URL.createObjectURL(file), file, gone: false } }; });
  };
  const drop = (kind) => setD((x) => ({ ...x, [kind]: { url: '', file: null, gone: true } }));
  const save = async () => {
    if (busy || nameErr || handleErr) return;
    setBusy(true); setErr('');
    for (const [k, kind] of [['ban', 'banner'], ['av', 'avatar']]) {
      const x = d[k];
      if (x.gone && (kind === 'banner' ? me.card.banner : me.card.avatar)) { const r = await removePicture(kind); if (!r.ok) { setErr(r.error || 'Couldn’t remove that picture.'); setBusy(false); return; } }
      else if (x.file) { const r = await uploadPicture(kind, x.file); if (!r.ok) { setErr(r.error || 'Couldn’t upload that picture.'); setBusy(false); return; } }
    }
    const r = await saveProfile({
      name: d.name.trim(), handle: d.handle, about: d.about,
      acc: d.mode === 'auto' ? '' : (d.acc || autoC || ''), acc2: d.mode === 'two' ? (d.acc2 || d.acc || autoC || '') : '',
      pins: d.pins, show: { ...me.profile.show, now: d.show.now, pins: d.show.pins, rep: d.show.rep },
    });
    if (!alive.current) return;
    if (!r.ok) { setErr(r.error || 'Couldn’t save your profile.'); setBusy(false); return; }
    for (const k of ['ban', 'av']) if (d[k].file && d[k].url.startsWith('blob:')) URL.revokeObjectURL(d[k].url);
    end(true);
  };
  const setMode = (mode) => setD((x) => ({ ...x, mode, acc: x.acc || autoC || palette[0] || '#7b5cff', acc2: x.acc2 || palette[1] || '#7b5cff' }));
  const pinAlbum = async (a) => {
    const i = albAt;
    setAlbAt(-1); setAlbQ('');
    const art = await publicArt({ artist: a.artist, album: a.name, cover: a.cover }).catch(() => '');
    setD((x) => { const list = [...x.pins]; list[i] = { name: a.name, artist: a.artist, art }; return { ...x, pins: list.filter(Boolean).slice(0, 3) }; });
  };
  const shownAlbums = useMemo(() => { const q = albQ.trim().toLowerCase(); return (q ? albums.filter((a) => `${a.name} ${a.artist}`.toLowerCase().includes(q)) : albums).slice(0, 120); }, [albums, albQ]);

  /* ---- what floats beside the card ---- */
  const cr = cardRef.current?.getBoundingClientRect();
  const sideLeft = cr ? Math.max(12, cr.left - 284) : 12;
  const sideTop = (h) => (cr ? Math.max(12, Math.min(window.innerHeight - h - 12, cr.bottom - h - 50)) : 80);

  const swatches = (k) => (
    <div className="ssc-sws">
      {palette.map((c) => <button key={c} type="button" className={d[k] === c ? 'on' : ''} style={{ background: c }} aria-label={`Colour ${c}`} title={c} onClick={() => setDraft({ [k]: c })} />)}
      <StudioColorPicker value={/^#[0-9a-f]{6}$/i.test(d[k]) ? d[k] : '#7b5cff'} onChange={(hex) => setDraft({ [k]: hex })} title="Any colour" size={22}
        buttonStyle={palette.includes(d[k]) ? { background: WHEEL, boxShadow: 'none' } : { boxShadow: 'inset 0 0 0 2px #fff' }} />
    </div>
  );
  const editForm = d ? (
    <div className="ssc-efm" key="f">
      <h3 className="ssc-eh" style={{ '--k': 0 }}>Edit Profile</h3>
      <div className="ssc-ebn" style={{ '--k': 1 }}>
        <div className="ssc-ebn-img" style={banUrl ? { backgroundImage: `url("${banUrl}")` } : { background: 'var(--cbg)' }}>{!banUrl && avUrl ? <div className="auto" style={{ backgroundImage: `url("${avUrl}")` }} /> : null}</div>
        <div className="ssc-ebn-ch">
          <label className="ssc-chip">{ICON.cam}{banUrl ? 'Change' : 'Add Banner'}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => pick('ban', e)} /></label>
          {banUrl ? <button type="button" className="ssc-chip" title="Remove banner" aria-label="Remove banner" onClick={() => drop('ban')}>{ICON.x}</button> : null}
        </div>
        <label className="ssc-eav" style={avUrl ? { backgroundImage: `url("${avUrl}")` } : undefined} title="Change picture">
          {avUrl ? null : <span className="ini2">{initialOf(d.name)}</span>}<b>{ICON.cam}</b>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => pick('av', e)} aria-label="Change picture" />
        </label>
        {avUrl ? <button type="button" className="ssc-avx" title="Remove picture" aria-label="Remove picture" onClick={() => drop('av')}>{ICON.x}</button> : null}
      </div>
      <div className="ssc-row2" style={{ '--k': 2 }}>
        <label className="ssc-fl"><span>Display Name</span><input className={`ssc-fbox${nameErr ? ' bad' : ''}`} value={d.name} maxLength={32} onChange={(e) => setDraft({ name: e.target.value })} autoFocus />{nameErr ? <em className="ssc-ferr">{nameErr}</em> : null}</label>
        <label className="ssc-fl"><span>Handle</span><span className="ssc-pre"><i>@</i><input className={`ssc-fbox${handleErr ? ' bad' : ''}`} value={d.handle} maxLength={20} spellCheck={false} onChange={(e) => setDraft({ handle: e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, '') })} /></span>{handleErr ? <em className="ssc-ferr">{handleErr}</em> : null}</label>
      </div>
      <label className="ssc-fl" style={{ '--k': 3 }}><span>About <small>{d.about.length}/160</small></span><textarea className="ssc-fbox" value={d.about} maxLength={160} onChange={(e) => setDraft({ about: e.target.value })} /></label>
      <div className="ssc-fl" style={{ '--k': 4 }}>
        <span>Card Colour</span>
        <div className="ssc-seg3">{[['auto', 'Auto'], ['one', 'One Colour'], ['two', 'Two Tone']].map(([k, n]) => <button key={k} type="button" className={d.mode === k ? 'on' : ''} onClick={() => setMode(k)}>{n}</button>)}</div>
        {d.mode === 'auto' ? <div className="ssc-crow"><span className="tlab">Auto</span><span className="ssc-sws"><button type="button" className="on" style={{ background: autoC || '#5b5b66' }} tabIndex={-1} aria-hidden /></span><span className="ssc-small">From your {banUrl ? 'banner' : 'picture'}</span></div> : null}
        {d.mode !== 'auto' ? <div className="ssc-crow"><span className="tlab">{d.mode === 'two' ? 'Top' : 'Colour'}</span>{swatches('acc')}</div> : null}
        {d.mode === 'two' ? <div className="ssc-crow"><span className="tlab">Bottom</span>{swatches('acc2')}</div> : null}
      </div>
      <div className="ssc-fl" style={{ '--k': 5 }}>
        <span>Pinned Records <small>{d.pins.length}/3</small></span>
        <div className="ssc-epins">
          {d.pins.map((p, i) => (
            <div key={`${p.name}-${i}`} className={`ssc-epin${albAt === i ? ' sel' : ''}`}>
              <Img src={p.art} />
              <button type="button" className="swap" title={`Swap ${p.name}`} aria-label={`Swap ${p.name}`} onClick={() => { setAlbQ(''); setAlbAt(albAt === i ? -1 : i); }}>{ICON.swap}</button>
              <button type="button" className="x" title="Unpin" aria-label={`Unpin ${p.name}`} onClick={() => { setAlbAt(-1); setDraft({ pins: d.pins.filter((_, k) => k !== i) }); }}>{ICON.x}</button>
            </div>
          ))}
          {d.pins.length < 3 ? <button type="button" className={`ssc-epin add${albAt === d.pins.length ? ' sel' : ''}`} title="Pin a record" aria-label="Pin a record" onClick={() => { setAlbQ(''); setAlbAt(albAt === d.pins.length ? -1 : d.pins.length); }}>+</button> : null}
          <span className="ssc-small">{d.pins.length ? 'Click to swap, × to unpin' : 'Pin up to three albums'}</span>
        </div>
      </div>
      <div className="ssc-fl" style={{ '--k': 6 }}>
        <span>Show on Your Card</span>
        {[['now', 'Listening Now'], ['pins', 'Pinned Records'], ['rep', 'Top Songs This Month']].map(([k, n]) => (
          <button key={k} type="button" className="ssc-srow" role="switch" aria-checked={d.show[k]} onClick={() => setDraft({ show: { ...d.show, [k]: !d.show[k] } })}><span>{n}</span><span className={`ssc-tog${d.show[k] ? ' on' : ''}`} /></button>
        ))}
      </div>
      {err ? <p className="ssc-err" style={{ margin: '8px 0 0' }}>{err}</p> : null}
    </div>
  ) : null;

  const devices = (me.devices || []).slice().sort((a, b) => (b.seen || 0) - (a.seen || 0));
  const privacy = [['recent', 'Recently Played on Your Profile'], ['stats', 'Year Stats and Top Artists']];
  const accountForm = (
    <div className="ssc-efm" key="a">
      <h3 className="ssc-eh" style={{ '--k': 0 }}>Account and Security</h3>
      <div className="ssc-fl" style={{ '--k': 1 }}><span>Signed In With</span><div className="ssc-arow">{ICON.discord}<div style={{ flex: 1 }}><b>Discord, as @{me.discord?.username}</b></div></div></div>
      <div className="ssc-fl" style={{ '--k': 2 }}>
        <span>Computers</span>
        {devices.map((x) => (
          <div className="ssc-arow" key={x.did}>
            <div><b>{x.name}{x.did === did ? <em>This Computer</em> : null}</b><small>Last used {ago(x.seen)}</small></div>
            {x.did === did ? <button type="button" className="ssc-btn g sm" onClick={async () => { await signOut(); setUi(null); }}>Sign Out</button>
              : <button type="button" className="ssc-btn g sm" onClick={() => removeComputer(x.did)}>Remove</button>}
          </div>
        ))}
        <span className="ssc-small">Don’t recognise one? Remove it, and it’s signed out at once.</span>
      </div>
      <div className="ssc-fl" style={{ '--k': 3 }}>
        <span>Privacy</span>
        {privacy.map(([k, n]) => { const on = me.profile.show?.[k] !== false; return <button key={k} type="button" className="ssc-srow" role="switch" aria-checked={on} onClick={() => saveProfile({ show: { ...me.profile.show, [k]: !on } })}><span>{n}</span><span className={`ssc-tog${on ? ' on' : ''}`} /></button>; })}
        <button type="button" className="ssc-srow" role="switch" aria-checked={!!me.profile.findByDiscord} onClick={() => saveProfile({ findByDiscord: !me.profile.findByDiscord })}><span>Find Me by My Discord Name</span><span className={`ssc-tog${me.profile.findByDiscord ? ' on' : ''}`} /></button>
      </div>
      {me.blocked?.length ? (
        <div className="ssc-fl" style={{ '--k': 4 }}><span>Blocked</span>{me.blocked.map((b) => <div className="ssc-arow" key={b.uid}><div><b>{b.name || 'Someone'}</b><small>Blocked {ago(b.at)}</small></div><button type="button" className="ssc-btn g sm" onClick={() => unblockUser(b.uid)}>Unblock</button></div>)}</div>
      ) : null}
      {me.events?.length ? (
        <div className="ssc-fl" style={{ '--k': 5 }}><span>Recent Activity</span>{me.events.slice(0, 4).map((e, i) => <div className="ssc-small" key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '2px 0' }}><span>{e.text}</span><span style={{ opacity: .6, whiteSpace: 'nowrap' }}>{ago(e.at)}</span></div>)}</div>
      ) : null}
      <div className="ssc-fl" style={{ '--k': 6 }}>
        <span>Delete Account</span>
        <span className="ssc-small" style={{ display: 'block', marginBottom: 6 }}>Removes your profile, pictures, friends and messages from Studio’s server, and signs out every computer. It can’t be undone. Type your handle to confirm.</span>
        <div className="ssc-row"><input className="ssc-fbox" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={me.profile.handle} aria-label="Type your handle to confirm" />
          <button type="button" className="ssc-btn bad" disabled={busy || confirm.trim().replace(/^@/, '') !== me.profile.handle} onClick={async () => { setBusy(true); const r = await deleteAccount(); setBusy(false); if (r.ok) setUi(null); else setErr(r.error || 'Couldn’t delete your account.'); }}>Delete</button></div>
      </div>
      {err ? <p className="ssc-err" style={{ margin: '8px 0 0' }}>{err}</p> : null}
    </div>
  );

  const rowsList = [
    <button key="st" type="button" className={`ssc-mi${stOpen ? ' hot' : ''}`} onClick={() => setStOpen((o) => !o)}><Sti st={dot} />{MODES.find((m) => m[0] === me.status.mode)?.[1] || 'Online'}{me.status.auto && me.status.mode === 'online' ? <small>Away for now</small> : null}<span className="chev">{ICON.chev}</span></button>,
    <button key="sh" type="button" className="ssc-mi" role="switch" aria-checked={me.status.share !== false} onClick={() => setStatus({ share: me.status.share === false })}>{ICON.music}Share What I’m Playing<span className={`ssc-tog${me.status.share !== false ? ' on' : ''}`} /></button>,
    <div key="sep" className="ssc-sep" />,
    <button key="ed" type="button" className="ssc-mi" onClick={() => begin('edit')}>{ICON.pen}Edit Profile</button>,
    <button key="cp" type="button" className={`ssc-mi${copied ? ' copied' : ''}`} onClick={() => { navigator.clipboard?.writeText(me.code).then(() => { setCopied(true); setTimeout(() => alive.current && setCopied(false), 1400); }).catch(() => pushToast?.({ message: `Your friend code is ${me.code}` })); }}>{copied ? ICON.check : ICON.copy}{copied ? 'Copied' : 'Copy Friend Code'}<small>{me.code}</small></button>,
    <button key="ac" type="button" className="ssc-mi" onClick={() => begin('account')}>{ICON.shield}Account and Security</button>,
  ];
  const bloom = menu === 'closed' ? null : (
    <div className={`ssc-bl ${menu}`}>{rowsList.map((r, k) => React.cloneElement(r, { style: { '--i': rowsList.length - 1 - k, '--j': k } }))}</div>
  );
  const view = (
    <div className="ssc-osc" key="v">
      <Banner card={look} />
      <span className="ssc-cav" role="button" tabIndex={0} title="Change your status" onClick={statusMenu} onKeyDown={(e) => { if (e.key === 'Enter') statusMenu(); }}><Avatar card={look} dot={dot} size={80} big /></span>
      {bubEdit ? (
        <div className="ssc-bub edit">
          <input autoFocus value={custom} maxLength={80} placeholder="What’s on your mind?" aria-label="Custom status" onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitBub(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); bubOn.current = false; setCustom(me.status.custom || ''); setBubEdit(false); } }}
            onBlur={commitBub} />
          <small>Enter to set{custom.trim() ? `, clears ${CLEARS.find((c) => c[0] === clearIn)[1].toLowerCase()}` : ''}</small>
        </div>
      ) : myCustom ? <button type="button" className="ssc-bub" title="Change your custom status" onClick={startBub}>{myCustom}</button> : <button type="button" className="ssc-bub add" onClick={startBub}>+ Add Status</button>}
      <div className="ssc-body">
        <h3>{me.card.name}</h3>
        <div className="ssc-hd">@{me.card.handle}</div>
        {me.profile.about ? <p className="ssc-about">{me.profile.about}</p> : null}
        {now?.song ? <div className="ssc-box"><h4>Listening Now {now.playing ? <Eq /> : null}</h4><div className="ssc-np"><Img src={now.song.art} /><div style={{ minWidth: 0 }}><b>{now.song.title}</b><span>{now.song.artist}</span>{now.song.album ? <span>{now.song.album}</span> : null}</div></div></div> : null}
        <PinsBox pins={pins} />
        {rep.length ? <div className="ssc-box"><h4>Top Songs This Month</h4>{rep.map((x, i) => <div className="ssc-rep n" key={i}><em>{i + 1}</em><Img src={x.art} /><div style={{ minWidth: 0 }}><b>{x.title}</b><span>{x.artist}</span></div><em>{fmtInt(x.plays)} plays</em></div>)}</div> : null}
      </div>
    </div>
  );
  const formEl = form === 'edit' ? editForm : accountForm;
  const stack = phase === 'view' ? [view] : phase === 'on' ? [formEl] : [view, formEl];
  const bar = phase === 'view' ? (
    <div className="ssc-mbar">
      {bloom}
      <button type="button" className={`ssc-mt ${mtFx}${menu === 'opening' || menu === 'open' ? ' on' : ''}`} aria-expanded={menu === 'open' || menu === 'opening'} onClick={toggleMenu}>
        <span className="cv">{ICON.up}</span><span>{menu === 'opening' || menu === 'open' ? 'Fold Away' : 'Menu'}</span>
      </button>
    </div>
  ) : (
    <div className="ssc-ebar">
      {phase === 'in' ? bloom : null}
      {form === 'edit' ? (
        <div className={`ssc-ebar-in ${barFx}`}><button type="button" className="ssc-btn g" onClick={() => end(false)} disabled={busy}>Cancel</button><button type="button" className="ssc-btn" onClick={save} disabled={busy || !!nameErr || !!handleErr}>{busy ? 'Saving…' : 'Save'}</button></div>
      ) : (
        <div className={`ssc-ebar-in ${barFx}`}><button type="button" className="ssc-btn" onClick={() => end(false)}>Done</button></div>
      )}
    </div>
  );

  return (
    <>
      <div ref={cardRef} className={`ssc-own ph-${phase}`} style={{ ...vars, ...spotStyle(sp) }} role="dialog" aria-label="Your profile"
        onPointerDown={(e) => { if (menu === 'open' && !e.target.closest('.ssc-bl, .ssc-mt')) closeMenu(); }}>
        <div className="ssc-stack">{stack}</div>
        {menu !== 'closed' && phase === 'view' ? <div className={`ssc-shd ${menu === 'closing' ? 'closing' : ''}`} /> : null}
        {bar}
        {saved ? <div className="ssc-saved">{ICON.check}Saved</div> : null}
      </div>
      {stOpen && phase === 'view' ? (
        <div className="ssc-flyout" style={{ left: sideLeft, top: sideTop(380) }} role="menu" aria-label="Status">
          {MODES.map(([k, n, sub, st]) => (
            <button key={k} type="button" className="ssc-mi tall" onClick={() => { setStatus({ mode: k }); setStOpen(false); }}>
              <Sti st={st} /><span>{n}{sub ? <span>{sub}</span> : null}</span>{me.status.mode === k ? <span className="ck">{ICON.check}</span> : null}
            </button>
          ))}
          <div className="ssc-sep" />
          <div className="ssc-cst">
            <span>Custom Status</span>
            <div className="ssc-row">
              <input className="ssc-fbox" value={custom} maxLength={80} placeholder="What’s on your mind?" aria-label="Custom status" onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { setStatus({ custom: custom.trim(), until: custom.trim() ? untilFor(clearIn) : 0 }); setStOpen(false); } }} />
            </div>
            <small>Clear After</small>
            <div className="ssc-seg4" role="radiogroup" aria-label="Clear after">{CLEARS.map(([k, n]) => <button key={k} type="button" role="radio" aria-checked={clearIn === k} className={clearIn === k ? 'on' : ''} onClick={() => setClearIn(k)}>{n}</button>)}</div>
            <div className="ssc-row" style={{ marginTop: 8, justifyContent: 'space-between' }}>
              {myCustom ? <button type="button" className="ssc-link bad" onClick={() => { setCustom(''); setStatus({ custom: '', until: 0 }); setStOpen(false); }}>Clear Status</button> : <span />}
              <button type="button" className="ssc-btn sm" onClick={() => { setStatus({ custom: custom.trim(), until: custom.trim() ? untilFor(clearIn) : 0 }); setStOpen(false); }}>Set Status</button>
            </div>
          </div>
        </div>
      ) : null}
      {albAt >= 0 && d ? (
        <div className="ssc-albs" style={{ left: sideLeft, top: sideTop(380) }}>
          <h6>{d.pins[albAt] ? 'Swap This Record' : 'Pin a Record'}</h6>
          <div className="ssc-srch">{ICON.search}<input className="ssc-fbox" autoFocus value={albQ} placeholder="Search your albums" aria-label="Search your albums" autoComplete="off" spellCheck={false} onChange={(e) => setAlbQ(e.target.value)} /></div>
          <div className="ssc-alist">
            {shownAlbums.map((a, i) => {
              const pinned = d.pins.some((p) => p.name.toLowerCase() === a.name.toLowerCase() && String(p.artist).toLowerCase() === String(a.artist).toLowerCase());
              return <button key={i} type="button" className="ssc-pr" disabled={pinned} onClick={() => pinAlbum(a)}><Img src={a.cover} /><div style={{ minWidth: 0 }}><b>{a.name}</b><span>{a.artist}</span></div>{pinned ? <em>Pinned</em> : <span />}</button>;
            })}
            {!shownAlbums.length ? <div className="ssc-empty">{albums.length ? 'No albums match that.' : 'Albums in your library show up here.'}</div> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

function SignInButton() {
  const s = useSocial();
  if (s.status === 'signing') {
    return (
      <>
        <p style={{ margin: '0 0 10px', fontSize: 13, color: 'rgba(255,255,255,.7)' }}>Finish signing in with Discord in your browser. Studio will pick it up from there.</p>
        <button type="button" className="ssc-btn g" style={{ width: '100%' }} onClick={() => cancelSignIn()}>Cancel</button>
      </>
    );
  }
  return (
    <>
      <button type="button" className="ssc-btn ssc-discord" style={{ width: '100%', height: 40 }} onClick={() => signIn()}>{ICON.discord}Sign In with Discord</button>
      {s.error ? <p className="ssc-err" style={{ margin: '8px 0 0' }}>{s.error}</p> : null}
    </>
  );
}

function SignInCard() {
  const sp = useSpot();
  return (
    <div className="ssc-surf ssc-signin" style={{ position: 'fixed', right: Math.max(12, window.innerWidth - sp.right), top: sp.top }} role="dialog" aria-label="Sign in to Studio">
      <h3>Your Studio Profile</h3>
      <p>Sign in with Discord to make a profile, add friends, and see what they’re playing. Studio only asks Discord who you are. Your name, picture and everything else on your profile are yours to change.</p>
      <SignInButton />
    </div>
  );
}

function Welcome({ discordPresenceEnabled, onSetDiscordPresenceEnabled }) {
  const s = useSocial();
  const [rp, setRp] = useState(true);
  const me = s.self;
  const done = (edit) => {
    if (rp && !discordPresenceEnabled) onSetDiscordPresenceEnabled?.(true);
    dismissWelcome();
    setUi(edit ? { me: true, edit: true } : null);
  };
  if (!me) return null;
  return (
    <>
      <div className="ssc-scrim" />
      <div className="ssc-dlg" role="dialog" aria-label="Signed in">
        <div className="ssc-form">
          <h2>{s.welcome?.isNew ? `Welcome to Studio, ${me.card.name}` : `Welcome back, ${me.card.name}`}</h2>
          <p style={{ margin: 0, color: 'rgba(255,255,255,.7)', fontSize: 14, lineHeight: 1.5 }}>
            {s.welcome?.isNew ? `Your profile is ready as @${me.card.handle}. It started with your Discord name and picture, and you can change any of it.` : 'This computer is signed in. Your profile, friends and messages are all here.'}
          </p>
          {!discordPresenceEnabled ? (
            <label className="ssc-tick"><input type="checkbox" checked={rp} onChange={(e) => setRp(e.target.checked)} /><span>Show what you’re playing on your Discord profile<br /><span style={{ color: 'rgba(255,255,255,.5)', fontSize: 12.5 }}>Needs the Discord app open on this computer. You can turn it off in Settings.</span></span></label>
          ) : null}
          <div className="ssc-dlgacts">
            <button type="button" className="ssc-btn g" onClick={() => done(false)}>Done</button>
            <button type="button" className="ssc-btn" onClick={() => done(true)}>Edit Profile</button>
          </div>
        </div>
      </div>
    </>
  );
}

/* ---- a friend's full profile ---- */

/* ---- your month and year, for your profile ---- */
function useStatsSync({ library, playEvents, coverFor, on }) {
  const latest = useRef({ library, playEvents, coverFor });
  latest.current = { library, playEvents, coverFor };
  useEffect(() => {
    if (!on) return undefined;
    let dead = false;
    const run = async () => {
      const { library: lib = [], playEvents: ev = [], coverFor: cf } = latest.current;
      const now = Date.now();
      const month = now - 30 * 86_400_000;
      const yearStart = new Date(new Date().getFullYear(), 0, 1).getTime();
      /* Two records of what you played: the library's plays (your own files
         and saved songs), and Studio's listening history, which has every
         Spotify song, saved or not. Spotify songs are counted from the
         history only, so a saved one isn't counted twice. */
      const listens = (await window.electronAPI?.listensSince?.(yearStart).catch(() => null)) || [];
      if (dead || (!ev.length && !listens.length)) return;
      const byId = new Map(lib.map((t) => [t.id, t]));
      const bySid = new Map();
      for (const t of lib) { const sid = spotifyIdOf(t); if (sid && !bySid.has(sid)) bySid.set(sid, t); }
      const songN = new Map(); const songOf = new Map(); const artN = new Map(); const artYear = new Map();
      let minutes = 0;
      const days = new Set();
      const primary = (a) => String(a || '').split(/,\s|\s&\s|\sfeat\.?\s|\sft\.?\s/i)[0].trim();
      const count = (at, key, song, artist, ms) => {
        if (at >= month) {
          songN.set(key, (songN.get(key) || 0) + 1);
          if (!songOf.has(key)) songOf.set(key, song);
          const a = primary(artist); if (a) artN.set(a, (artN.get(a) || 0) + 1);
        }
        if (at >= yearStart) {
          minutes += (Number(ms) || 0) / 60000;
          const a = primary(artist); if (a) artYear.set(a, (artYear.get(a) || 0) + 1);
          const d = new Date(at); days.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
        }
      };
      for (const e of ev) {
        const t = byId.get(e.id);
        if (!t || spotifyIdOf(t)) continue;
        count(e.at, `t:${t.id}`, { t }, t.artist, Number(e.ms) > 0 ? e.ms : (t.duration || 0) * 1000);
      }
      for (const e of listens) {
        if (!e?.id) continue;
        const t = bySid.get(e.id);
        count(e.at, `s:${e.id}`, t ? { t, sid: e.id } : { e }, t?.artist || e.artists, e.ms || (t?.duration || 0) * 1000);
      }
      // Longest run of days in a row this year.
      let streak = 0, inRow = 0;
      for (let d = new Date(yearStart); d.getTime() <= now; d.setDate(d.getDate() + 1)) {
        if (days.has(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`)) { inRow += 1; streak = Math.max(streak, inRow); } else inRow = 0;
      }
      const topSongs = [...songN.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      const rep = await Promise.all(topSongs.map(async ([key, plays]) => {
        const { t, sid, e } = songOf.get(key);
        if (t) {
          const art = await publicArt({ title: t.title, artist: t.artist, album: t.album, cover: (cf ? cf(t) : null) || t.coverArt || '', spotifyId: sid || spotifyIdOf(t) });
          return { title: t.title, artist: t.artist, album: t.album, art, plays };
        }
        const art = await publicArt({ title: e.title, artist: e.artists, album: e.album, cover: e.art || '', spotifyId: e.id });
        return { title: e.title, artist: e.artists, album: e.album, art, plays };
      }));
      if (dead) return;
      const topArts = [...artN.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n]) => n);
      const imgs = topArts.length ? ((await window.electronAPI?.artistImages?.(topArts).catch(() => null))?.images || {}) : {};
      const arts = topArts.map((n) => ({ name: n, img: /^https:\/\//.test(String(imgs[n.toLowerCase()] || '')) ? imgs[n.toLowerCase()] : '' }));
      const top = [...artYear.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
      if (!dead) publishStats({ rep, arts, year: { minutes: Math.round(minutes), top, streak, y: new Date().getFullYear() } });
      // Pinned records saved before covers could be sent: find theirs in the library.
      const pins = socialState().self?.profile?.pins || [];
      if (!dead && pins.some((x) => !x.art)) {
        const filled = await Promise.all(pins.map(async (x) => {
          if (x.art) return x;
          const t = lib.find((y) => String(y.album || '').toLowerCase() === String(x.name || '').toLowerCase() && primary(y.artist).toLowerCase() === String(x.artist || '').toLowerCase())
            || lib.find((y) => String(y.album || '').toLowerCase() === String(x.name || '').toLowerCase());
          const art = t ? await publicArt({ artist: x.artist, album: x.name, cover: (cf ? cf(t) : null) || t.coverArt || '' }) : '';
          return { ...x, art };
        }));
        if (!dead && filled.some((x, i) => x.art && !pins[i].art)) saveProfile({ pins: filled });
      }
    };
    const first = setTimeout(run, 1500);
    const every = setInterval(run, 25 * 60_000);
    return () => { dead = true; clearTimeout(first); clearInterval(every); };
  }, [on]);
}
