/* The first-launch flow's sheet. Everything is scoped under .ob so none of
   it reaches the rest of Studio, and every class carries the ob- prefix so
   nothing from the app's own sheets lands on it either. */
export const ONB_CSS = `
.ob{position:fixed;inset:0;z-index:100;overflow:hidden;background:#0a0a0b;color:#fff;
  --ob-line:rgba(255,255,255,.09);--ob-card:#121214;--ob-dim:rgba(255,255,255,.62);--ob-faint:rgba(255,255,255,.4);
  --ob-green:#1ed760;--ob-blurple:#5865F2;--ob-ease:cubic-bezier(.22,1,.36,1);--ob-spring:cubic-bezier(.34,1.45,.5,1);
  transition:opacity .45s ease}
.ob.is-leaving{opacity:0}
.ob *{box-sizing:border-box}
.ob :where(button,input){font:inherit;color:inherit}
.ob button{cursor:pointer}
.ob-drag{position:absolute;top:0;left:0;right:0;height:52px;z-index:20;-webkit-app-region:drag}
.ob-back{position:absolute;left:18px;top:9px;z-index:21;width:34px;height:34px;border-radius:10px;border:0;background:rgba(255,255,255,.06);
  display:grid;place-items:center;opacity:0;pointer-events:none;transition:opacity .3s,background .15s;-webkit-app-region:no-drag}
.ob-back.show{opacity:1;pointer-events:auto}
.ob-back:hover{background:rgba(255,255,255,.12)}
.ob-prog{position:absolute;left:50%;top:22px;transform:translateX(-50%);display:flex;gap:6px;z-index:21;opacity:0;transition:opacity .4s;pointer-events:none}
.ob-prog.show{opacity:1}
.ob-prog span{width:34px;height:4px;border-radius:2px;background:rgba(255,255,255,.12);overflow:hidden;position:relative}
.ob-prog span::after{content:'';position:absolute;inset:0;background:#fff;transform:scaleX(0);transform-origin:0 50%;transition:transform .5s var(--ob-ease)}
.ob-prog span.done::after{transform:none}

.ob-scr{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:safe center;padding:70px 60px 54px;overflow-y:auto;overflow-x:hidden;animation:obIn .6s var(--ob-ease) both}
.ob-scr.rev{animation-name:obInR}
.ob-scr.out{animation:obOut .38s var(--ob-ease) both;pointer-events:none}
.ob-scr.out.rev{animation-name:obOutR}
@keyframes obIn{from{opacity:0;transform:translateX(40px)}}
@keyframes obInR{from{opacity:0;transform:translateX(-40px)}}
@keyframes obOut{to{opacity:0;transform:translateX(-40px);filter:blur(6px)}}
@keyframes obOutR{to{opacity:0;transform:translateX(40px);filter:blur(6px)}}
.ob-a{animation:obRise .7s var(--ob-spring) both;animation-delay:var(--d,0s)}
@keyframes obRise{from{opacity:0;transform:translateY(18px) scale(.98);filter:blur(4px)}to{opacity:1;transform:none;filter:none}}
@keyframes obFade{from{opacity:0}}
.ob h2{margin:0;font-size:40px;line-height:1.08;letter-spacing:-.025em;font-weight:800;text-align:center}
.ob-sub{margin:12px auto 0;max-width:500px;text-align:center;color:var(--ob-dim);font-size:16px;font-weight:600;line-height:1.5}
.ob-cta{margin-top:28px;border:0;border-radius:12px;background:#fff;color:#111 !important;font-weight:800;font-size:16px;padding:14px 30px;min-width:220px;transition:transform .2s var(--ob-spring),opacity .2s}
.ob-cta:hover{transform:scale(1.03)}
.ob-cta:active{transform:scale(.97)}
.ob-cta:disabled{opacity:.35;pointer-events:none}
.ob-ghost{border:0;background:transparent;color:var(--ob-dim) !important;font-weight:800;font-size:14px;margin-top:12px;padding:8px 14px;border-radius:9px}
.ob-ghost:hover{color:#fff !important;background:rgba(255,255,255,.06)}
.ob-err{margin-top:12px;font-size:13px;font-weight:700;color:#ff9a9a;text-align:center;max-width:460px}
.ob-hint{margin-top:10px;font-size:13px;font-weight:700;color:var(--ob-faint);text-align:center;max-width:460px}
.ob-spin{width:16px;height:16px;border-radius:50%;border:2.4px solid currentColor;border-right-color:transparent;animation:obSpin .7s linear infinite;flex:none}
@keyframes obSpin{to{transform:rotate(360deg)}}

/* One soft, neutral light from above, like a lamp over a desk. */
.ob-light{position:absolute;inset:0;pointer-events:none;background:radial-gradient(52% 46% at 50% -6%,rgba(255,244,236,.085),transparent 72%),linear-gradient(180deg,rgba(255,255,255,.012),transparent 40%);animation:obFade 1.6s ease .3s both}

/* ---- Hello ---- */
.ob-stagebox{position:relative;width:100%;height:150px;flex:none;display:grid;place-items:center}
.ob-icon{position:absolute;width:112px;height:112px;border-radius:30px;background:linear-gradient(160deg,#2c2c2f,#141416);box-shadow:0 30px 60px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.08);display:grid;place-items:center;z-index:2}
.ob-icon .ob-bars{display:flex;gap:9px;align-items:center;height:58px}
.ob-icon .ob-bars i{width:11px;height:58px;border-radius:6px;background:#fff;display:block;transform-origin:50% 50%}
.ob-icon .ob-bars i:nth-child(1){height:36px}
.ob-icon .ob-bars i:nth-child(3){height:26px;margin-top:14px}
.ob-icon.intro{cursor:default;animation:obIconHello 2.4s .15s both}
@keyframes obIconHello{0%{opacity:0;transform:translateY(40px) scale(.4) rotate(-12deg);animation-timing-function:cubic-bezier(.34,1.45,.5,1)}30%{opacity:1;transform:translateY(40px) scale(1.15);animation-timing-function:linear}58%{transform:translateY(40px) scale(1.15);animation-timing-function:cubic-bezier(.22,1,.36,1)}100%{opacity:1;transform:none}}
.ob-icon.intro .ob-bars i{animation:obBeat .42s ease-in-out .75s 2 alternate}
.ob-icon.intro .ob-bars i:nth-child(2){animation-delay:.89s}
.ob-icon.intro .ob-bars i:nth-child(3){animation-delay:1.03s}
.ob-icon.intro.tap .ob-bars i{animation:obBeat .3s ease-in-out 2 alternate}
.ob-icon.intro.tap .ob-bars i:nth-child(2){animation-delay:.08s}
.ob-icon.intro.tap .ob-bars i:nth-child(3){animation-delay:.16s}
@keyframes obBeat{to{transform:scaleY(1.12)}}
.ob-word{position:relative;margin:26px 0 0;font-size:84px;font-weight:800;letter-spacing:-.045em;line-height:1;display:flex}
.ob-word span{display:inline-block;cursor:default;animation:obLetter .9s var(--ob-spring) both;animation-delay:calc(1.6s + var(--i) * .06s)}
/* A letter that has hopped keeps its landed state: without this, its
   entrance played again from invisible each time a hop ended. */
.ob-word span.landed{animation:none}
.ob-word span.hop{animation:obHop .62s var(--ob-spring) both}
.ob-word span.hop2{animation:obHop2 .62s var(--ob-spring) both}
@keyframes obLetter{from{opacity:0;transform:translateY(30px) scale(.7);filter:blur(10px)}to{opacity:1;transform:none;filter:none}}
@keyframes obHop{0%{transform:none}30%{transform:translateY(-18px) scale(1.08,.94)}55%{transform:translateY(0) scale(.94,1.06)}75%{transform:translateY(-4px)}100%{transform:none}}
@keyframes obHop2{0%{transform:none}35%{transform:translateY(-7px)}70%{transform:translateY(1px)}100%{transform:none}}
/* A small tip beside the wordmark once it has landed: Hover Me, with a
   caret pointing at the letters. It nudges toward them now and then, and
   goes once you hover. */
.ob-note{font-style:normal;position:absolute;left:calc(100% + 18px);top:50%;display:flex;align-items:center;gap:7px;padding:7px 11px 7px 9px;border-radius:9px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.14);color:rgba(255,255,255,.88);font-size:13px;font-weight:800;line-height:1;letter-spacing:0;white-space:nowrap;pointer-events:none;opacity:0;transform:translateY(-50%);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);animation:obNoteIn .6s var(--ob-spring) 2.9s both,obNoteNudge 2.6s ease-in-out 3.8s infinite}
.ob-note::before{content:'';position:absolute;left:-5px;top:50%;width:8px;height:8px;margin-top:-4px;background:#28282c;border-left:1px solid rgba(255,255,255,.14);border-bottom:1px solid rgba(255,255,255,.14);transform:rotate(45deg)}
.ob-note.bye{animation:obNoteOut .3s ease forwards}
@keyframes obNoteIn{from{opacity:0;transform:translate(14px,-50%)}to{opacity:1;transform:translate(0,-50%)}}
@keyframes obNoteNudge{0%,70%,100%{opacity:1;transform:translate(0,-50%)}80%{opacity:1;transform:translate(-6px,-50%)}90%{opacity:1;transform:translate(0,-50%)}}
@keyframes obNoteOut{from{opacity:1;transform:translate(0,-50%)}to{opacity:0;transform:translate(10px,-50%) scale(.9)}}
.ob-tag{margin-top:14px;font-size:19px;font-weight:700;color:var(--ob-dim);text-align:center}

/* ---- Welcome ---- */
.ob-feats{margin-top:30px;display:grid;gap:20px;width:min(560px,100%)}
.ob-feat{display:grid;grid-template-columns:48px 1fr;gap:16px;align-items:center}
.ob-tile{width:48px;height:48px;border-radius:13px;display:grid;place-items:center;color:#111;box-shadow:0 8px 24px var(--sh,rgba(0,0,0,.4));animation:obPop .7s var(--ob-spring) both;animation-delay:calc(var(--d,0s) + .08s)}
@keyframes obPop{from{transform:scale(.3) rotate(-20deg);opacity:0}}
.ob-feat b{display:block;font-size:16.5px;font-weight:800}
.ob-feat span{display:block;color:var(--ob-dim);font-size:14.5px;font-weight:600;line-height:1.45}

/* ---- Spotify ---- */
.ob-link{display:flex;align-items:center;margin-bottom:34px}
.ob-app{width:108px;height:108px;border-radius:28px;display:grid;place-items:center;flex:none;box-shadow:0 24px 50px rgba(0,0,0,.55)}
.ob-app.st{background:linear-gradient(160deg,#2c2c2f,#141416);box-shadow:0 24px 50px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.08);animation:obInL .9s var(--ob-spring) .1s both}
.ob-app.sp{background:var(--ob-green);animation:obInR2 .9s var(--ob-spring) .2s both}
@keyframes obInL{from{opacity:0;transform:translateX(-60px) rotate(-8deg)}}
@keyframes obInR2{from{opacity:0;transform:translateX(60px) rotate(8deg)}}
.ob-logo{width:112px;height:112px;display:block;overflow:visible}
.ob-logo line{stroke:#fff;stroke-width:11;stroke-linecap:round}
.ob-track{position:relative;width:170px;height:4px;margin:0 14px;border-radius:2px;background:radial-gradient(circle,rgba(255,255,255,.28) 1.4px,transparent 1.6px) 0 50%/10px 4px repeat-x;animation:obDots 1.2s linear infinite,obFade .6s ease .5s both}
@keyframes obDots{to{background-position:10px 50%}}
.ob-pk{position:absolute;top:50%;left:0;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:var(--ob-green);box-shadow:0 0 16px var(--ob-green),0 0 4px #fff;opacity:0}
.ob-link.wait .ob-pk{animation:obPacket 1.1s ease-in-out infinite}
.ob-link.wait .ob-pk:nth-child(2){animation-direction:reverse;background:#fff;box-shadow:0 0 16px #fff}
@keyframes obPacket{0%{left:0;opacity:0}15%{opacity:1}85%{opacity:1}100%{left:100%;opacity:0}}
.ob-fill{position:absolute;inset:0;border-radius:2px;background:var(--ob-green);transform:scaleX(0);transform-origin:0 50%;transition:transform .6s var(--ob-ease);box-shadow:0 0 14px rgba(30,215,96,.6)}
.ob-link.ok .ob-fill{transform:none}
.ob-link.ok .ob-track{animation:none;background:none}
.ob-knot{position:absolute;left:50%;top:50%;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:var(--ob-green);display:grid;place-items:center;transform:scale(0);transition:transform .5s var(--ob-spring) .45s;box-shadow:0 0 0 6px #0a0a0b}
.ob-link.ok .ob-knot{transform:scale(1)}
.ob-btn{border:0;border-radius:12px;font-weight:800;font-size:16px;padding:14px 26px;min-width:240px;display:inline-flex;align-items:center;justify-content:center;gap:10px;transition:transform .2s var(--ob-spring),background .3s}
.ob-btn:hover{transform:scale(1.03)}
.ob-btn:disabled{pointer-events:none}
.ob-btn.g{background:var(--ob-green);color:#06210f !important}
.ob-btn.d{background:var(--ob-blurple);color:#fff !important}
.ob-acct{display:flex;align-items:center;gap:22px;background:var(--ob-card);border:1px solid var(--ob-line);border-radius:16px;padding:14px 20px 14px 14px;animation:obRise .6s var(--ob-spring) both}
.ob-acct .me{display:flex;align-items:center;gap:11px}
.ob-acct .me.split{padding-right:22px;border-right:1px solid var(--ob-line)}
.ob-acct .me i{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-weight:800;font-size:17px;color:#3a1320;background:linear-gradient(135deg,#ffcfa8,#ff86b4)}
.ob-acct .me b{display:block;font-weight:800;font-size:15px}
.ob-acct .me small{display:block;color:var(--ob-green);font-weight:800;font-size:12.5px}
.ob-stat b{display:block;font-size:22px;font-weight:800;font-variant-numeric:tabular-nums;line-height:1.1}
.ob-stat small{color:var(--ob-faint);font-weight:800;font-size:12px;white-space:nowrap}

/* ---- Playlists ---- */
.ob-grid{margin-top:24px;display:grid;grid-template-columns:repeat(4,138px);gap:16px 20px;max-height:min(420px,calc(100vh - 330px));overflow-y:auto;overflow-x:hidden;padding:6px 8px 4px;margin-left:-8px;margin-right:-8px}
.ob-pl{position:relative;border:0;background:transparent;padding:0;text-align:left;animation:obRise .6s var(--ob-spring) both;animation-delay:calc(.25s + var(--i) * .05s)}
.ob-pl .ob-cv{width:138px;height:138px;border-radius:10px;overflow:hidden;display:block;background:rgba(255,255,255,.07);box-shadow:0 10px 30px rgba(0,0,0,.5);transition:transform .35s var(--ob-spring),box-shadow .3s}
.ob-pl .ob-cv img{width:100%;height:100%;object-fit:cover;display:block}
.ob-pl:hover .ob-cv{transform:translateY(-4px)}
.ob-pl.sel .ob-cv{box-shadow:0 0 0 3px #fff,0 16px 40px rgba(0,0,0,.6)}
.ob-pl b{display:block;margin-top:8px;font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ob-pl small{display:block;color:var(--ob-faint);font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ob-tick{position:absolute;right:8px;top:8px;width:26px;height:26px;border-radius:50%;background:#fff;color:#111;display:grid;place-items:center;transform:scale(0);transition:transform .4s var(--ob-spring)}
.ob-pl.sel .ob-tick{transform:scale(1)}
.ob-pl .ob-plst{position:absolute;left:8px;right:8px;top:104px;padding:4px 8px;border-radius:7px;background:rgba(10,10,11,.78);font-size:12px;font-weight:800;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.ob-pl .ob-plst.ok{color:#8ff0b5}
.ob-pl .ob-plst.bad{color:#ff9a9a}
.ob-pl.ph .ob-cv{animation:obPulse 1.4s ease-in-out infinite}
@keyframes obPulse{50%{opacity:.5}}
.ob-pl.gone{animation:none;transition:transform .7s var(--ob-ease),opacity .7s;opacity:0;pointer-events:none}
.ob-done-msg{font-size:18px;font-weight:800;margin-top:24px;display:flex;align-items:center;gap:8px;animation:obRise .5s var(--ob-spring) both}

/* ---- Make it yours ----
   The screen is the preview: its background follows the look you pick.
   Cover Colors fills it with the cover's color, Dark leaves it plain,
   Immerse is Studio's own moving gradient from the cover. */
.ob-scr.look{padding-top:clamp(80px,13vh,130px);justify-content:flex-start}
.ob-lbg{position:absolute;inset:0;pointer-events:none;z-index:0}
.ob-lbg > i{position:absolute;inset:0;opacity:0;transition:opacity .8s ease,background-color 1.4s ease}
.ob-lbg.cover .t-cover,.ob-lbg.immerse .t-imm{opacity:1}
.ob-lbg .t-imm{overflow:hidden;background:#000}
.ob-lbg .t-imm .scrim{position:absolute;inset:0;background:rgba(0,0,0,.34)}
.ob-scr.look > :not(.ob-lbg){position:relative;z-index:1}
.ob-dock{margin-top:30px;display:flex;gap:10px;padding:10px;border-radius:20px;background:rgba(14,14,16,.55);border:1px solid rgba(255,255,255,.1);-webkit-backdrop-filter:blur(18px) saturate(1.3);backdrop-filter:blur(18px) saturate(1.3);box-shadow:0 20px 50px rgba(0,0,0,.35);animation:obDockUp .8s var(--ob-spring) .3s both}
@keyframes obDockUp{from{opacity:0;transform:translateY(30px)}}
.ob-th{border:0;background:transparent;padding:8px 8px 6px;border-radius:14px;display:grid;justify-items:center;gap:8px;width:126px;transition:background .2s}
.ob-th:hover{background:rgba(255,255,255,.06)}
.ob-th i{position:relative;display:block;width:96px;height:62px;border-radius:10px;overflow:hidden;outline:2px solid transparent;outline-offset:3px;transition:outline-color .25s,background-color 1.4s ease;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12)}
.ob-th.on i{outline-color:#fff}
.ob-th b{font-size:13.5px;font-weight:800;color:rgba(255,255,255,.7);transition:color .2s}
.ob-th.on b{color:#fff}
.ob-th i.t-d{background:linear-gradient(180deg,#1b1b1e,#0b0b0c)}
.ob-th i.t-i{background:#000}
.ob-th i.t-i::before{content:'';position:absolute;inset:-20%;background:radial-gradient(45% 55% at 30% 40%,var(--la),transparent 70%),radial-gradient(45% 50% at 72% 64%,color-mix(in srgb,var(--la) 55%,#8f6bff),transparent 70%);filter:blur(8px);animation:obSwirl 8s ease-in-out infinite alternate}
@keyframes obSwirl{to{transform:rotate(18deg) scale(1.12)}}
.ob-th i::after{content:'';position:absolute;left:8px;right:8px;bottom:6px;height:7px;border-radius:3px;background:rgba(0,0,0,.35)}
.ob-desc{max-width:560px;width:100%;min-height:50px;margin:20px 0 0;text-align:center;color:rgba(255,255,255,.86);font-size:16.5px;font-weight:650;line-height:1.5}
.ob-desc.swap{animation:obDescIn .4s var(--ob-ease) both}
@keyframes obDescIn{from{opacity:0;transform:translateY(5px)}}
.ob-more{margin:56px 0 0;text-align:center;color:rgba(255,255,255,.5);font-size:13px;font-weight:700}
.ob-scr.look .ob-cta{margin-top:22px}

/* ---- Friends ---- */
.ob-fr{display:grid;grid-template-columns:330px 300px;gap:30px;align-items:center;margin-top:26px}
.ob-pcard{border-radius:16px;overflow:hidden;background:#1a1420;border:1px solid var(--ob-line);box-shadow:0 30px 70px rgba(0,0,0,.5);animation:obCardIn 1s var(--ob-spring) .2s both}
@keyframes obCardIn{from{opacity:0;transform:translateY(30px) rotate(-3deg) scale(.92)}}
.ob-banner{height:96px;background:linear-gradient(120deg,#ff9d6e,#ff86b4 55%,#8f6bff);background-size:200% 200%;animation:obBanner 8s ease-in-out infinite alternate}
.ob-banner img{width:100%;height:100%;object-fit:cover;display:block}
@keyframes obBanner{to{background-position:100% 50%}}
.ob-pbody{padding:0 18px 18px;margin-top:-36px}
.ob-av{width:72px;height:72px;border-radius:50%;border:5px solid #1a1420;background:linear-gradient(135deg,#ffcfa8,#ff86b4);display:grid;place-items:center;font-weight:800;font-size:26px;color:#3a1320;position:relative;animation:obPop .8s var(--ob-spring) .6s both}
.ob-av img{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block}
.ob-av::after{content:'';position:absolute;right:-1px;bottom:3px;width:16px;height:16px;border-radius:50%;background:#3ddc84;border:3px solid #1a1420}
.ob-pname{margin-top:8px;font-size:21px;font-weight:800;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ob-phandle{color:var(--ob-faint);font-size:13px;font-weight:800}
.ob-pstat{margin-top:10px;display:inline-block;background:rgba(255,255,255,.08);border-radius:8px;padding:5px 10px;font-size:12.5px;font-weight:800}
.ob-now{margin-top:12px;display:flex;gap:10px;align-items:center;background:rgba(0,0,0,.25);border-radius:10px;padding:8px}
.ob-now img{width:42px;height:42px;border-radius:6px;display:block;flex:none}
.ob-now b{display:block;font-size:13px;font-weight:800}
.ob-now small{display:flex;align-items:center;font-size:12px;color:var(--ob-dim);font-weight:700}
.ob-eq{display:inline-flex;gap:2px;align-items:flex-end;height:11px;margin-right:5px;flex:none}
.ob-eq i{width:2.5px;border-radius:1px;background:#3ddc84;animation:obEq .9s ease-in-out infinite}
.ob-eq i:nth-child(2){animation-delay:-.3s}
.ob-eq i:nth-child(3){animation-delay:-.6s}
@keyframes obEq{0%,100%{height:3px}50%{height:11px}}
.ob-flist{display:grid;gap:10px}
.ob-frow{display:flex;gap:11px;align-items:center;background:var(--ob-card);border:1px solid var(--ob-line);border-radius:12px;padding:9px 12px;animation:obSlideIn .6s var(--ob-spring) both;animation-delay:calc(.8s + var(--i) * .12s)}
@keyframes obSlideIn{from{opacity:0;transform:translateX(30px)}}
.ob-fav{width:36px;height:36px;border-radius:50%;flex:none;display:grid;place-items:center;font-weight:800;font-size:14px;color:#111}
.ob-frow b{display:block;font-size:14px;font-weight:800}
.ob-frow small{display:flex;align-items:center;font-size:12px;color:var(--ob-dim);font-weight:700;white-space:nowrap;overflow:hidden}
.ob-frow small em{font-style:normal;overflow:hidden;text-overflow:ellipsis}
.ob-song{margin-left:auto;width:30px;height:30px;border-radius:6px;display:block;flex:none}
.ob-dcbox{display:flex;flex-direction:column;align-items:center;margin-top:26px;width:min(400px,100%)}
.ob-toggle{display:flex;align-items:center;gap:12px;background:var(--ob-card);border:1px solid var(--ob-line);border-radius:12px;padding:12px 14px;animation:obRise .6s var(--ob-spring) both;width:100%;text-align:left}
.ob-toggle b{font-size:14px;font-weight:800;display:block}
.ob-toggle small{font-size:12.5px;color:var(--ob-faint);font-weight:700}
.ob-sw{margin-left:auto;width:42px;height:24px;border-radius:12px;background:var(--ob-blurple);position:relative;border:0;flex:none;transition:background .25s}
.ob-sw::after{content:'';position:absolute;top:3px;left:21px;width:18px;height:18px;border-radius:50%;background:#fff;transition:left .25s var(--ob-spring)}
.ob-sw.off{background:rgba(255,255,255,.18)}
.ob-sw.off::after{left:3px}

/* ---- Extras ---- */
.ob-xl{margin-top:28px;width:min(560px,100%);display:grid;gap:10px}
.ob-x{background:var(--ob-card);border:1px solid var(--ob-line);border-radius:14px;padding:14px 16px}
.ob-xh{display:flex;gap:14px;align-items:center}
.ob-xh .ob-tile{width:40px;height:40px;border-radius:11px;flex:none}
.ob-xh b{display:block;font-size:15.5px;font-weight:800}
.ob-xh small{display:block;color:var(--ob-dim);font-size:13.5px;font-weight:600;line-height:1.4}
.ob-xb{margin-left:auto;border:1px solid var(--ob-line);background:transparent;border-radius:9px;padding:7px 14px;font-weight:800;font-size:13.5px;white-space:nowrap;flex:none}
.ob-xb:hover{background:rgba(255,255,255,.06)}
.ob-xb.ok{color:#3ddc84 !important;pointer-events:none}
.ob-xf{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;margin-top:12px;animation:obRise .45s var(--ob-spring) both}
.ob-xf.one{grid-template-columns:1fr auto}
.ob-xf input{background:#0b0b0c;border:1px solid var(--ob-line);border-radius:9px;padding:9px 11px;font-size:14px;color:#fff;outline:none;min-width:0;user-select:text}
.ob-xf input:focus{border-color:rgba(255,255,255,.35)}
.ob-xf button{border:0;border-radius:9px;background:#fff;color:#111 !important;font-weight:800;padding:0 14px;display:inline-flex;align-items:center;gap:8px}
.ob-xf button:disabled{opacity:.4;pointer-events:none}
.ob-xerr{margin-top:8px;font-size:12.5px;font-weight:700;color:#ff9a9a}

/* ---- All set ---- */
.ob-yay{position:relative;width:112px;height:112px;margin-bottom:30px}
.ob-yay .ob-icon{position:relative;animation:obIconIn .8s var(--ob-spring) .1s both}
@keyframes obIconIn{from{opacity:0;transform:scale(.4) rotate(-12deg)}}

@media (max-width:860px){.ob-grid{grid-template-columns:repeat(3,138px)}.ob-fr{grid-template-columns:300px}.ob-flist{display:none}.ob-word{font-size:64px}.ob-note{display:none}}
@media (prefers-reduced-motion:reduce){.ob *,.ob *::before,.ob *::after{animation-duration:.01ms !important;animation-iteration-count:1 !important;transition-duration:.01ms !important}}
`;
