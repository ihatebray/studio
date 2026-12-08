/* The Soloist setup card's sheet. Scoped under .sls, every class with the
   sls- prefix, so nothing reaches the rest of Studio or comes in from it. */
export const SOLOIST_CSS = `
.sls{position:fixed;inset:0;z-index:310;pointer-events:none;color:#fff;
  --sls-line:rgba(255,255,255,.09);--sls-dim:rgba(255,255,255,.64);--sls-faint:rgba(255,255,255,.42);
  --sls-green:#1ed760;--sls-amber:#ffb84d;--sls-red:#ff8a80;
  --sls-spring:cubic-bezier(.34,1.45,.5,1);--sls-ease:cubic-bezier(.22,1,.36,1)}
.sls *{box-sizing:border-box;min-width:0}
.sls :where(button,input){font:inherit;color:inherit}
.sls button{cursor:pointer}
.sls a{color:#fff;font-weight:800;text-decoration:underline;text-underline-offset:3px;text-decoration-color:rgba(255,255,255,.35);cursor:pointer}
.sls a:hover{text-decoration-color:#fff}
.sls-dim{position:absolute;inset:0;background:rgba(0,0,0,.66);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);opacity:0;transition:opacity .35s ease}
.sls.on .sls-dim{opacity:1;pointer-events:auto}
.sls-card{position:absolute;left:50%;top:50%;width:min(520px,calc(100vw - 32px));max-height:calc(100vh - 40px);overflow-y:auto;overflow-x:hidden;
  background:#0c0c0e;border:1px solid rgba(255,255,255,.1);border-radius:22px;box-shadow:0 40px 100px rgba(0,0,0,.6);text-align:center;
  transform:translate(-50%,-46%) scale(.96);opacity:0;transition:transform .5s var(--sls-spring),opacity .3s ease}
.sls.on .sls-card{transform:translate(-50%,-50%);opacity:1;pointer-events:auto}
.sls-inner{padding:30px 36px 26px;overflow:hidden;transition:height .45s var(--sls-ease)}
.sls-x{position:absolute;right:14px;top:14px;width:30px;height:30px;border-radius:9px;border:0;background:rgba(255,255,255,.06);display:grid;place-items:center;color:var(--sls-dim);z-index:2}
.sls-x:hover{color:#fff;background:rgba(255,255,255,.1)}

.sls-segs{display:flex;gap:6px;justify-content:center;height:4px;margin-bottom:22px;transition:opacity .3s}
.sls-segs.hide{opacity:0}
.sls-segs i{width:30px;height:4px;border-radius:2px;background:rgba(255,255,255,.12);overflow:hidden;position:relative}
.sls-segs i::after{content:'';position:absolute;inset:0;background:#fff;transform:scaleX(0);transform-origin:0 50%;transition:transform .55s var(--sls-ease)}
.sls-segs i.on::after{transform:none}
.sls-segs i.bad::after{transform:none;background:var(--sls-red)}

.sls-link{display:flex;align-items:center;justify-content:center;margin-bottom:22px}
.sls-tile{width:64px;height:64px;border-radius:18px;display:grid;place-items:center;flex:none}
.sls-tile.st{background:linear-gradient(160deg,#2c2c2f,#141416);box-shadow:inset 0 1px 0 rgba(255,255,255,.08);animation:slsInL .8s var(--sls-spring) .05s both}
.sls-tile.sp{background:var(--sls-green);animation:slsInR .8s var(--sls-spring) .12s both}
.sls-card.done .sls-tile.sp{animation:slsInR .8s var(--sls-spring) .12s both,slsBreathe 2.6s ease-in-out 1s infinite}
@keyframes slsInL{from{opacity:0;transform:translateX(-40px) rotate(-8deg)}}
@keyframes slsInR{from{opacity:0;transform:translateX(40px) rotate(8deg)}}
@keyframes slsBreathe{50%{transform:scale(1.05)}}
.sls-logo line{stroke:#fff;stroke-width:11;stroke-linecap:round}
.sls-track{position:relative;width:96px;height:4px;margin:0 12px;border-radius:2px;
  background:radial-gradient(circle,rgba(255,255,255,.28) 1.4px,transparent 1.6px) 0 50%/9px 4px repeat-x;animation:slsDots 1.2s linear infinite}
@keyframes slsDots{to{background-position:9px 50%}}
.sls-fill{position:absolute;inset:0;border-radius:2px;background:var(--sls-green);transform:scaleX(0);transform-origin:0 50%;transition:transform .6s var(--sls-ease);box-shadow:0 0 12px rgba(30,215,96,.55)}
.sls-pk{position:absolute;top:50%;left:0;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:var(--sls-green);box-shadow:0 0 14px var(--sls-green);opacity:0}
.sls-link.busy .sls-pk{animation:slsPk 1.1s ease-in-out infinite}
.sls-link.busy .sls-pk.b{animation-direction:reverse;background:#fff;box-shadow:0 0 14px #fff}
@keyframes slsPk{0%{left:0;opacity:0}15%,85%{opacity:1}100%{left:100%;opacity:0}}
.sls-knot{position:absolute;left:50%;top:50%;width:26px;height:26px;margin:-13px;border-radius:50%;display:grid;place-items:center;font-size:13px;font-weight:900;
  transform:scale(0);transition:transform .45s var(--sls-spring),background .3s;box-shadow:0 0 0 5px #0c0c0e}
.sls-link.warn .sls-knot{transform:scale(1);background:var(--sls-amber);color:#2a1a05}
.sls-link.bad .sls-knot{transform:scale(1);background:var(--sls-red);color:#2a0c09;animation:slsShake .45s ease}
.sls-link.ok .sls-fill{transform:none}
.sls-link.ok .sls-track{animation:none;background:none}
.sls-link.ok .sls-knot{transform:scale(1);background:var(--sls-green);transition-delay:.35s}
@keyframes slsShake{20%{transform:translateX(-5px)}40%{transform:translateX(5px)}60%{transform:translateX(-3px)}80%{transform:translateX(2px)}}

.sls h4{margin:0;font-size:27px;line-height:1.12;letter-spacing:-.02em;font-weight:900;transition:color .3s}
.sls h4.bad{color:var(--sls-red)}
.sls-sub{margin:8px auto 0;max-width:410px;color:var(--sls-dim);font-size:14.5px;font-weight:600;line-height:1.5}
.sls-area{margin-top:20px;text-align:left}
.sls-area ol{margin:0 0 14px;padding-left:20px;color:rgba(255,255,255,.86);font-size:14px;font-weight:600;line-height:1.6}
.sls-area ol li{animation:slsRise .5s var(--sls-spring) both}
.sls-area ol li:nth-child(2){animation-delay:.07s}
.sls-area ol li:nth-child(3){animation-delay:.14s}
.sls-area p{margin:0 0 12px;font-size:14px;color:rgba(255,255,255,.86);font-weight:600;line-height:1.55}
.sls-area p.sls-fine{margin:12px 0 0;font-size:12.5px;color:var(--sls-faint);text-align:center}
.sls-k{display:inline-block;padding:0 5px;border-radius:5px;background:rgba(255,255,255,.1);color:#fff;font-weight:800;font-size:.92em}
.sls-inp{display:flex;gap:8px}
.sls-inp input{flex:1;background:#0b0b0c;border:1px solid var(--sls-line);border-radius:11px;padding:12px 13px;font:600 14px/1 ui-monospace,Menlo,monospace;color:#fff;outline:none;transition:border-color .2s,box-shadow .3s}
.sls-inp input:focus{border-color:rgba(255,255,255,.4)}
.sls-inp input.bad{border-color:rgba(255,138,128,.7);animation:slsShake .45s ease}
.sls-inp input.ok{border-color:rgba(30,215,96,.7);box-shadow:0 0 0 4px rgba(30,215,96,.12)}
.sls-msg{min-height:22px;margin-top:8px;font-size:13px;font-weight:800;text-align:left}
.sls-msg.center{text-align:center;margin-top:12px}
.sls-msg.ok{color:#7be0a8}
.sls-msg.bad{color:var(--sls-red)}

.sls-btn{border:0;border-radius:11px;background:#fff;color:#111;font-weight:900;font-size:14px;padding:11px 16px;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:8px;transition:transform .2s var(--sls-spring),opacity .2s}
.sls .sls-btn{color:#111}
.sls-btn:hover{transform:scale(1.03)}
.sls-btn:active{transform:scale(.97)}
.sls-btn[disabled]{opacity:.4;pointer-events:none}
.sls-btn.lg{font-size:15.5px;padding:13px 28px;border-radius:12px;min-width:210px}
.sls-ghost{border:0;background:none;color:var(--sls-dim);font-weight:800;font-size:13.5px;padding:8px 12px;border-radius:9px}
.sls .sls-ghost{color:var(--sls-dim)}
.sls-ghost:hover{background:rgba(255,255,255,.06)}
.sls .sls-ghost:hover{color:#fff}
.sls-ctas{margin-top:22px;display:flex;flex-direction:column;align-items:center;gap:2px}
.sls-ctas.tight{margin-top:8px}
.sls-spin{width:14px;height:14px;border-radius:50%;border:2.3px solid currentColor;border-right-color:transparent;animation:slsSpin .75s linear infinite;flex:none}
@keyframes slsSpin{to{transform:rotate(360deg)}}

.sls-prog{height:6px;border-radius:3px;background:rgba(255,255,255,.08);overflow:hidden;position:relative}
.sls-prog i{display:block;height:100%;width:0;background:#fff;border-radius:3px;transition:width .12s linear;position:relative;overflow:hidden}
.sls-prog i::after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);transform:translateX(-100%);animation:slsShim 1.1s linear infinite}
@keyframes slsShim{to{transform:translateX(100%)}}
.sls-mb{display:flex;justify-content:space-between;margin-top:7px;font-size:12.5px;color:var(--sls-faint);font-weight:700;font-variant-numeric:tabular-nums}
.sls-chk{margin:16px 0 0;padding:0;list-style:none;display:grid;gap:9px}
.sls-chk li{display:flex;align-items:center;gap:10px;font-size:14px;font-weight:700;color:var(--sls-faint);transition:color .3s}
.sls-chk li i{width:20px;height:20px;border-radius:50%;flex:none;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.18);display:grid;place-items:center;transition:background .3s}
.sls-chk li.go{color:#fff}
.sls-chk li.go i{box-shadow:none;border:2px solid #fff;border-right-color:transparent;animation:slsSpin .8s linear infinite}
.sls-chk li.ok{color:#fff}
.sls-chk li.ok i{background:var(--sls-green);box-shadow:none;animation:slsPop .45s var(--sls-spring)}
@keyframes slsPop{from{transform:scale(.3)}}
.sls-chk svg path,.sls-knot svg path{stroke-dasharray:30;stroke-dashoffset:30;animation:slsDraw .4s ease .1s forwards}
@keyframes slsDraw{to{stroke-dashoffset:0}}

.sls-devs{border:1px solid var(--sls-line);border-radius:13px;padding:5px;background:#0f0f11}
.sls-dv{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:9px;font-size:14px;font-weight:800;color:var(--sls-faint);transition:background .3s,color .3s,outline-color .3s}
.sls-dv small{margin-left:auto;font-size:11.5px;font-weight:800}
.sls-dv.hl{color:#fff;background:rgba(30,215,96,.08);outline:1.5px solid rgba(30,215,96,.55);animation:slsRing 1.8s ease-in-out infinite}
.sls-dv.hl small{color:var(--sls-green)}
.sls-dv.picked{background:var(--sls-green);color:#06210f;outline:0;animation:none}
.sls-dv.picked small{color:#06210f}
@keyframes slsRing{50%{outline-color:rgba(30,215,96,.15)}}
.sls-wait{display:flex;align-items:center;justify-content:center;gap:9px;margin-top:12px;font-size:13.5px;font-weight:800;color:var(--sls-dim)}
.sls-wait.ok{color:#7be0a8}

.sls-tips{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px}
.sls-tip{background:#141416;border:1px solid var(--sls-line);border-radius:12px;padding:10px 12px;font-size:12.5px;color:var(--sls-dim);font-weight:600;line-height:1.45;animation:slsRise .5s var(--sls-spring) both}
.sls-tip:nth-child(2){animation-delay:.08s}
.sls-tip:nth-child(3){animation-delay:.16s}
.sls-tip:nth-child(4){animation-delay:.24s}
.sls-tip b{display:block;color:#fff;font-size:13px;font-weight:900}

.sls-swap{animation:slsSwapIn .45s var(--sls-ease) both}
.sls-swap.back{animation-name:slsSwapBack}
@keyframes slsSwapIn{from{opacity:0;transform:translateX(26px)}}
@keyframes slsSwapBack{from{opacity:0;transform:translateX(-26px)}}
@keyframes slsRise{from{opacity:0;transform:translateY(8px)}}
@media (max-width:520px){.sls-inner{padding:26px 20px 22px}.sls-tips{grid-template-columns:1fr}.sls-btn.lg{min-width:0;width:100%}}
@media (prefers-reduced-motion:reduce){.sls *,.sls *::before,.sls *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}}
`;
