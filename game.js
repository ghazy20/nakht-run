function startGame(host) {

/* ============================================================
   NAKHT — temple side-run prototype
   ============================================================ */

'use strict';
var HOST = host;

var VH = 720;                 // virtual height of the play field
var GY = 470;                 // screen y of the ground surface
var TILE = 80;                // floor tile width (world px)
var BASE_SPEED = 430;         // full run speed
var JOG_SPEED = 215;          // intro jog toward the gate
var GRAV = 2750;
var JUMP_V = 1050;
var HOLD_FACTOR = 0.60;       // gravity while holding the jump
var COYOTE = 0.09;
var BUFFER = 0.13;
var WORLD_LEN = 18000;
var GATE_X = 620;
var STRIDE = 150;             // world px per full run cycle
var CPS = [0, 4500, 9000, 13500];
var GT = 31;                  // ground image row that is the surface

var cv = document.getElementById('c');
var ctx = cv.getContext('2d');
var VW = 1280, SCALE = 1, DPR = 1;

function resize() {
  var w = HOST.clientWidth || window.innerWidth, h = HOST.clientHeight || window.innerHeight;
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.round(w * DPR); cv.height = Math.round(h * DPR);
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  SCALE = h / VH;
  VW = w / SCALE;
  HOST.classList.toggle('portrait', w < h * 0.9);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });

/* ---------------- assets ---------------- */
var A = {};
var READY = false;
var KEYS = ['sky', 'temple', 'ground', 'column', 'obelisk', 'palm', 'sphinx',
  'anubis', 'pharaoh', 'guardian', 'rock', 'fallen', 'brazier', 'scarab'];
var pending = KEYS.length;
KEYS.forEach(function (k) {
  var im = new Image();
  im.onload = im.onerror = function () { if (--pending === 0) { READY = true; boot(); } };
  im.src = window.__ASSETS[k];
  A[k] = im;
});

/* ---------------- small helpers ---------------- */
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function rnd(seed) { var s = seed >>> 0; return function () { s = (s + 0x6D2B79F5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ---------------- state ---------------- */
var S = {
  state: 'ready',      // ready | intro | run | dead | done
  time: 0, t: 0,
  camX: 0, shake: 0, shakeT: 0,
  deaths: 0, cp: 0, cpFlash: 0,
  flash: 0, reveal: 0, ramp: 0,
  gateOpen: 0, hudMsg: '', hudMsgT: 0,
  auto: 0, bot: false, frames: 0, causes: {}
};

var P = {
  x: 140, y: 0, vy: 0, onGround: true, phase: 0,
  coyote: 0, buffer: 0, holding: false, speed: JOG_SPEED,
  dead: false, fallVy: 0, alive: true, dustT: 0, lean: 0
};

/* ---------------- level ---------------- */
var L = { base: null, tiles: null, hz: [], props: [], arrows: [], parts: [], chunks: [], edge: 0, n: 0 };

function tileIndex(wx) { return Math.floor(wx / TILE); }
function solidAt(wx) {
  var i = tileIndex(wx);
  if (i < 0) return true;
  if (i >= L.n) return true;
  var s = L.tiles[i];
  return s === 0 || s === 1;
}

function buildLevel() {
  var R = rnd(0x5EED1234);
  var n = Math.ceil(WORLD_LEN / TILE) + 6;
  L.n = n;
  L.base = new Uint8Array(n); L.base.fill(1);
  L.tiles = new Uint8Array(n); L.tiles.fill(1);
  L.fallT = new Float32Array(n);
  L.hz = []; L.props = []; L.arrows = []; L.parts = []; L.chunks = [];

  var x = GATE_X + 980;
  var i = 0;
  var plan = [
    'gap', 'fire', 'rock', 'scarab', 'gap', 'column', 'arrows',
    'crumble', 'soldierArcher', 'gap', 'fire', 'soldierRun', 'rock',
    'gap', 'scarab', 'column', 'arrows', 'crumble', 'fire', 'soldierRun',
    'gap', 'rock', 'soldierArcher', 'scarab', 'column', 'fire', 'gap',
    'arrows', 'crumble', 'soldierRun', 'rock', 'gap', 'scarab', 'fire',
    'column', 'soldierArcher', 'arrows', 'gap', 'crumble', 'rock',
    'soldierRun', 'gap', 'fire', 'scarab', 'column', 'arrows', 'soldierArcher',
    'gap', 'rock', 'crumble', 'fire', 'gap', 'scarab', 'soldierRun',
    'column', 'arrows', 'rock', 'gap'
  ];

  var diff = 0;
  function leadOf(t) {
    if (t === 'column') return 1250;
    if (t === 'rock') return 1050;
    if (t === 'soldierArcher') return 1250;
    if (t === 'arrows') return 900;
    if (t === 'scarab') return 660;
    if (t === 'crumble') return 460;
    return 0;
  }
  for (var k = 0; k < plan.length; k++) {
    var type = plan[k];
    var near = 0;
    for (var c = 0; c < CPS.length; c++) if (CPS[c] > x) { near = CPS[c]; break; }
    var need = leadOf(type) + 420;
    if (near && near - x < need) x = near + need;
    if (x > WORLD_LEN - 1100) break;

    if (type === 'gap') {
      var g = (diff > 0.55 && R() > 0.45) ? 3 : 2;
      var ti = tileIndex(x);
      for (var t = 0; t < g; t++) { if (L.base[ti + t]) L.base[ti + t] = 0; }
      x += g * TILE + 600 + R() * 120;
    } else if (type === 'crumble') {
      L.hz.push({ type: 'crumble', x: x, lead: 460, warn: 0.45, tiles: 2, state: 'idle', t: 0 });
      x += 2 * TILE + 560 + R() * 120;
    } else if (type === 'fire') {
      L.hz.push({ type: 'fire', x: x, period: 2.1, phase: R() * 2.1, warn: 0.55, dur: 0.78, h: 108, state: 'idle' });
      x += 620 + R() * 130;
    } else if (type === 'rock') {
      L.hz.push({ type: 'rock', x: x, lead: 1050, warn: 0.85, state: 'idle', t: 0, ry: -900, landed: false });
      x += 640 + R() * 130;
    } else if (type === 'column') {
      L.hz.push({ type: 'column', x: x, lead: 1250, warn: 0.8, h: 210, top: 58, state: 'idle', t: 0, ang: 0, landed: false });
      x += 640 + R() * 130;
    } else if (type === 'scarab') {
      L.hz.push({ type: 'scarab', x: x, lead: 660, warn: 0.55, state: 'idle', t: 0 });
      x += 620 + R() * 130;
    } else if (type === 'arrows') {
      L.hz.push({ type: 'arrows', x: x, lead: 900, warn: 0.5, state: 'idle', t: 0, shot: 0 });
      x += 640 + R() * 130;
    } else if (type === 'soldierRun') {
      x += 160;
      L.hz.push({ type: 'soldierRun', x: x, state: 'idle', t: 0, sx: x, alive: false });
      x += 780 + R() * 130;
    } else if (type === 'soldierArcher') {
      L.hz.push({ type: 'soldierArcher', x: x, lead: 1250, warn: 0.5, state: 'idle', t: 0, cool: 0 });
      x += 680 + R() * 130;
    }
    diff = Math.min(1, diff + 0.045);
  }

  /* scenery props on two parallax planes */
  var xp = -300;
  var kinds = ['column', 'obelisk', 'palm', 'sphinx', 'anubis', 'pharaoh', 'brazier'];
  while (xp < WORLD_LEN + 1200) {
    var kind = kinds[Math.floor(R() * kinds.length)];
    var far = R() < 0.45;
    L.props.push({
      k: kind, x: xp, par: far ? 0.45 : 0.66, far: far,
      s: far ? 0.20 + R() * 0.10 : 0.34 + R() * 0.16,
      flip: R() < 0.5, y: far ? 18 : 8 + R() * 10
    });
    xp += (far ? 260 : 380) + R() * 420;
  }
}

function resetWorld(cpX) {
  L.tiles.set(L.base);
  L.arrows.length = 0; L.parts.length = 0; L.chunks.length = 0;
  for (var i = 0; i < L.hz.length; i++) {
    var h = L.hz[i];
    h.state = 'idle'; h.t = 0; h.landed = false; h.shot = 0; h.alive = false;
    h.sx = h.x; h.sy = 0; h.svy = 0; h.svx = 0; h.ang = 0; h.cool = 0; h.life = 0;
    h.ry = -900; h.fired = false; h.spawned = false; h.done = false; h.on = false; h.warnOn = false;
    if (h.type === 'crumble') for (var t = 0; t < h.tiles; t++) L.tiles[tileIndex(h.x) + t] = 0;
  }
  L.edge = cpX - 620;
  P.x = cpX; P.y = 0; P.vy = 0; P.onGround = true; P.dead = false; P.alive = true;
  P.speed = cpX <= GATE_X ? JOG_SPEED : BASE_SPEED;
  P.phase = 0; P.lean = 0;
  S.camX = Math.max(0, P.x - VW / 3);
  S.flash = 0; S.shake = 0; S.shakeT = 0;
}

/* ---------------- input ---------------- */
var touchJump = false;
function pressJump() {
  P.buffer = BUFFER; P.holding = true; touchJump = true;
}
function releaseJump() {
  P.holding = false;
  if (P.vy > 430) P.vy = 430;
}
window.addEventListener('keydown', function (e) {
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW' || e.key === ' ') {
    e.preventDefault();
    if (!e.repeat) pressJump();
  }
  if (e.code === 'KeyR') { S.deaths++; die(); }
});
window.addEventListener('keyup', function (e) {
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW' || e.key === ' ') releaseJump();
});
function bindPointer(el) {
  el.addEventListener('pointerdown', function (e) { e.preventDefault(); pressJump(); if (S.state === 'ready') startGame(); }, { passive: false });
  el.addEventListener('pointerup', function (e) { e.preventDefault(); releaseJump(); }, { passive: false });
  el.addEventListener('pointercancel', function () { releaseJump(); });
  el.addEventListener('pointerleave', function () { releaseJump(); });
}
bindPointer(cv);

/* ---------------- fx ---------------- */
function burst(x, y, n, col, spd) {
  spd = spd || 240;
  for (var i = 0; i < n; i++) {
    L.parts.push({
      x: x + (Math.random() - 0.5) * 30, y: y + (Math.random() - 0.5) * 30,
      vx: (Math.random() - 0.5) * spd, vy: Math.random() * spd * 0.9,
      life: 0, max: 0.5 + Math.random() * 0.7,
      size: 2 + Math.random() * 5, col: col || 'rgba(214,176,120,1)',
      g: 900
    });
  }
}
function shake(a, t) { S.shake = Math.max(S.shake, a); S.shakeT = Math.max(S.shakeT, t); }
function impact(x, y) {
  burst(x, y, 26, 'rgba(206,168,116,1)', 320);
  shake(12, 0.35);
  sfx('boom');
}
function breakTiles(wx, n) {
  var i0 = tileIndex(wx - n * TILE / 2);
  for (var k = 0; k < n; k++) {
    var i = i0 + k;
    if (i >= 0 && i < L.n && L.tiles[i] !== 3) {
      if (L.tiles[i] === 0 || L.tiles[i] === 1) spawnChunk(i);
      L.tiles[i] = 2; L.fallT[i] = 0;
    }
  }
}
function spawnChunk(i) {
  for (var k = 0; k < 2; k++) {
    L.chunks.push({
      wx: i * TILE + Math.random() * TILE, y: -Math.random() * 40,
      vx: (Math.random() - 0.5) * 90, vy: 60 + Math.random() * 90,
      rot: 0, vr: (Math.random() - 0.5) * 5, life: 0,
      sw: 26 + Math.random() * 40, sh: 18 + Math.random() * 26,
      sx: Math.floor(Math.random() * 900)
    });
  }
}

/* ---------------- player ---------------- */
function supportHeight(x, fromY) {
  var best = solidAt(x) ? 0 : -9999;
  for (var i = 0; i < L.hz.length; i++) {
    var h = L.hz[i];
    if (h.type === 'column' && h.landed && x >= h.x - h.h && x <= h.x &&
        h.top <= fromY + 6 && h.top > best) best = h.top;
  }
  return best;
}

function hitPlayer(x0, x1, y0, y1) {
  return (P.x + 17 > x0) && (P.x - 17 < x1) && (P.y + 164 > y0) && (P.y < y1);
}

function die(cause) {
  if (S.state === 'dead' || S.state === 'done') return;
  S.state = 'dead'; S.t = 0; S.deaths++; P.dead = true;
  S.causes[cause] = (S.causes[cause] || 0) + 1; S.lastCause = cause + '@' + Math.round(P.x);
  shake(16, 0.4); S.flash = 0.5;
  burst(P.x, P.y + 90, 22, 'rgba(40,26,16,1)', 300);
  sfx('hit');
  showDead(cause);
}

function updatePlayer(dt) {
  if (S.state === 'ready' || S.state === 'dead' || S.state === 'done') {
    if (S.state === 'ready') P.phase += dt * 0.35;
    return;
  }
  var target = (S.state === 'intro') ? JOG_SPEED : BASE_SPEED;
  P.speed = lerp(P.speed, target, 1 - Math.pow(0.0001, dt));
  P.x += P.speed * dt;
  P.phase += (P.speed / STRIDE) * dt;

  /* jump */
  P.buffer = Math.max(0, P.buffer - dt);
  P.coyote = Math.max(0, P.coyote - dt);
  if (P.buffer > 0 && (P.onGround || P.coyote > 0)) {
    P.vy = JUMP_V; P.onGround = false; P.coyote = 0; P.buffer = 0;
    sfx('jump');
    burst(P.x, P.y + 4, 5, 'rgba(216,186,140,1)', 120);
  }

  /* gravity */
  var g = (P.vy < 0 && P.holding) ? GRAV * HOLD_FACTOR : GRAV;
  var prevY = P.y;
  P.vy -= g * dt;
  P.y += P.vy * dt;

  var sup = supportHeight(P.x, prevY);
  if (P.vy <= 0 && P.y <= sup) {
    if (!P.onGround) {
      if (P.vy < -420) { burst(P.x, sup + 2, 6, 'rgba(214,180,132,1)', 140); sfx('land'); }
      P.onGround = true; P.coyote = COYOTE;
    }
    P.y = sup; P.vy = 0;
  } else {
    P.onGround = false;
    if (P.y < -300) { die('pit'); return; }
  }
  if (P.onGround) P.lean = lerp(P.lean, 1, dt * 6); else P.lean = lerp(P.lean, 0.3, dt * 4);

  /* footstep dust */
  if (P.onGround) {
    P.dustT += dt;
    if (P.dustT > 0.17) {
      P.dustT = 0;
      L.parts.push({
        x: P.x - 14, y: 2, vx: -40 - Math.random() * 60, vy: 10 + Math.random() * 30,
        life: 0, max: 0.5 + Math.random() * 0.4, size: 3 + Math.random() * 4,
        col: 'rgba(222,192,146,1)', g: 60
      });
    }
  }

  /* checkpoints */
  for (var i = 1; i < CPS.length; i++) {
    if (P.x > CPS[i] && S.cp < CPS[i]) {
      S.cp = CPS[i]; S.cpFlash = 1; S.hudMsg = 'نقطة حفظ'; S.hudMsgT = 1.4; sfx('cp');
    }
  }
  if (P.x > WORLD_LEN - 320 && S.state === 'run') { S.state = 'done'; S.t = 0; showFinish(); }

  /* gate */
  if (S.state === 'intro') {
    var d = (P.x - (GATE_X - 260)) / 300;
    S.gateOpen = clamp(d, 0, 1);
    if (P.x > GATE_X + 150) {
      S.state = 'run'; S.flash = 0.7; S.reveal = 0.001;
      shake(9, 0.5); sfx('gate');
      S.hudMsg = 'الفناء اتفتح — اجري'; S.hudMsgT = 1.8;
      burst(P.x, 120, 30, 'rgba(255,220,160,1)', 380);
    }
  }
  if (S.reveal > 0) S.reveal = Math.min(1, S.reveal + dt * 1.4);
}

/* ---------------- hazards ---------------- */
function updateHazards(dt) {
  var px = P.x;
  for (var i = 0; i < L.hz.length; i++) {
    var h = L.hz[i];
    if (h.x < px - 1500 || h.x > px + 2800) continue;

    if (h.type === 'fire') {
      var c = (S.time + h.phase) % h.period;
      h.on = c < h.dur;
      h.warnOn = !h.on && c > h.period - h.warn;
      if (hitPlayer(h.x - 34, h.x + 34, 0, 62)) die('fire');
      if (h.on && hitPlayer(h.x - 42, h.x + 42, 0, h.h)) die('fire');

    } else if (h.type === 'rock') {
      if (!h.fired && px > h.x - h.lead) { h.fired = true; h.t = 0; }
      if (h.fired) {
        h.t += dt;
        if (h.t > h.warn && !h.landed) {
          var ft = h.t - h.warn;
          h.ry = -900 + 0.5 * 2700 * ft * ft;
          if (h.ry >= 0) {
            h.landed = true; h.ry = 0;
            impact(h.x, 10); breakTiles(h.x, 2); shake(16, 0.45);
          } else if (hitPlayer(h.x - 56, h.x + 56, h.ry, h.ry + 130)) die('rock');
        }
      }

    } else if (h.type === 'column') {
      if (!h.fired && px > h.x - h.lead) { h.fired = true; h.t = 0; }
      if (h.fired) {
        h.t += dt;
        if (h.t > h.warn && !h.landed) {
          h.ang = Math.min(1, (h.t - h.warn) / 0.34) * (Math.PI / 2);
          if (h.ang >= Math.PI / 2) {
            h.landed = true; impact(h.x - 40, 12); shake(13, 0.4);
          } else {
            for (var s = 0.25; s <= 1; s += 0.25) {
              var cx = h.x - Math.sin(h.ang) * h.h * s;
              var cy = Math.cos(h.ang) * h.h * s;
              if (hitPlayer(cx - 24, cx + 24, cy - 24, cy + 24)) {
                S.dbg = 'sweep ang' + h.ang.toFixed(2) + ' t' + h.t.toFixed(2) + ' hx' + Math.round(h.x) + ' px' + Math.round(P.x) + ' py' + Math.round(P.y);
                die('column'); break;
              }
            }
          }
        }
        if (h.landed && P.x > h.x - h.h && P.x < h.x && P.y < h.top - 22) {
          S.dbg = 'colSide y' + Math.round(P.y) + ' vy' + Math.round(P.vy) + ' onG' + P.onGround + ' hold' + P.holding + ' hx' + Math.round(h.x);
          die('column');
        }
      }

    } else if (h.type === 'scarab') {
      if (!h.fired && px > h.x - h.lead) { h.fired = true; h.t = 0; }
      if (h.fired) {
        h.t += dt;
        if (h.t > h.warn && !h.spawned) {
          h.spawned = true; h.sx = h.x; h.sy = 0; h.svy = 470; h.svx = 95; h.life = 0;
          burst(h.x, 6, 10, 'rgba(206,176,128,1)', 180);
        }
        if (h.spawned) {
          h.life += dt;
          h.svy -= 2300 * dt; h.sy += h.svy * dt; h.sx += h.svx * dt;
          if (h.sy <= 0 && h.svy < 0) { h.sy = 0; h.svy = Math.max(240, Math.abs(h.svy) * 0.55); }
          if (hitPlayer(h.sx - 26, h.sx + 26, h.sy, h.sy + 42)) {
            S.dbg = 'scarab dx' + Math.round(h.sx - P.x) + ' py' + Math.round(P.y) + ' sy' + Math.round(h.sy) + ' onG' + P.onGround + ' life' + h.life.toFixed(2);
            die('scarab');
          }
          if (h.life > 3.6 || h.sx < px - 12) h.spawned = false;
        }
      }

    } else if (h.type === 'arrows') {
      if (!h.fired && px > h.x - h.lead) { h.fired = true; h.t = 0; }
      if (h.fired) {
        h.t += dt;
        if (h.t > h.warn && !h.shot) {
          h.shot = true;
          L.arrows.push({ x: h.x, y: 102, vx: -660, life: 0 });
          sfx('arrow');
        }
      }

    } else if (h.type === 'soldierRun') {
      if (!h.alive && px > h.x - 1550 && px < h.x) { h.alive = true; h.sx = h.x; }
      if (h.alive) {
        h.sx -= 250 * dt;
        if (hitPlayer(h.sx - 30, h.sx + 30, 0, 150)) die('soldier');
        if (h.sx < px - 760) h.alive = false;
      }

    } else if (h.type === 'soldierArcher') {
      if (px > h.x - h.lead && px < h.x + 260) {
        h.t += dt;
        if (h.t > h.warn && !h.shot) {
          h.shot = true;
          L.arrows.push({ x: h.x - 26, y: 102, vx: -620, life: 0 });
          sfx('arrow');
        }
      }
      if (hitPlayer(h.x - 28, h.x + 28, 0, 150)) die('soldier');

    } else if (h.type === 'crumble') {
      if (!h.fired && px > h.x - h.lead) { h.fired = true; h.t = 0; }
      if (h.fired && !h.done) {
        h.t += dt;
        var i0 = tileIndex(h.x);
        if (h.t < h.warn) {
          for (var t = 0; t < h.tiles; t++) if (L.tiles[i0 + t] === 0) L.tiles[i0 + t] = 1;
        } else {
          for (var t2 = 0; t2 < h.tiles; t2++) {
            if (L.tiles[i0 + t2] !== 3) { spawnChunk(i0 + t2); L.tiles[i0 + t2] = 2; L.fallT[i0 + t2] = 0; }
          }
          h.done = true; shake(6, 0.25); sfx('crumble');
        }
      }
    }
  }

  /* arrows */
  for (var a = L.arrows.length - 1; a >= 0; a--) {
    var ar = L.arrows[a];
    ar.x += ar.vx * dt; ar.life += dt;
    if (ar.x < px - 900 || ar.life > 4) { L.arrows.splice(a, 1); continue; }
    if (hitPlayer(ar.x - 22, ar.x + 22, ar.y - 8, ar.y + 8)) { die('arrow'); return; }
  }
}

function updateTiles(dt) {
  /* collapse wave behind the runner */
  if (S.state === 'run' || S.state === 'intro') {
    if (S.reveal > 0) {
      L.edge += BASE_SPEED * 0.94 * dt;
      var i = tileIndex(L.edge);
      if (i >= 0 && i < L.n && (L.tiles[i] === 0 || L.tiles[i] === 1)) {
        spawnChunk(i);
        L.tiles[i] = 2; L.fallT[i] = 0;
      }
      if (Math.random() < dt * 8) {
        L.parts.push({
          x: L.edge + Math.random() * TILE, y: 0, vx: -60, vy: 40,
          life: 0, max: 0.6, size: 3, col: 'rgba(210,178,130,1)', g: 400
        });
      }
    }
  }
  var from = Math.max(0, tileIndex(S.camX) - 2);
  var to = Math.min(L.n - 1, tileIndex(S.camX + VW) + 2);
  for (var i2 = from; i2 <= to; i2++) {
    if (L.tiles[i2] === 2) {
      L.fallT[i2] += dt;
      if (L.fallT[i2] > 1.1) L.tiles[i2] = 3;
    }
  }
  /* chunks */
  for (var c = L.chunks.length - 1; c >= 0; c--) {
    var ch = L.chunks[c];
    ch.vy -= 1900 * dt; ch.y += ch.vy * dt; ch.wx += ch.vx * dt; ch.rot += ch.vr * dt;
    ch.life += dt;
    if (ch.y < -700 || ch.life > 3) L.chunks.splice(c, 1);
  }
  /* particles */
  for (var p = L.parts.length - 1; p >= 0; p--) {
    var pt = L.parts[p];
    pt.vy -= (pt.g || 800) * dt;
    pt.x += pt.vx * dt; pt.y += pt.vy * dt;
    pt.life += dt;
    if (pt.life > pt.max) L.parts.splice(p, 1);
  }
}

/* ---------------- drawing ---------------- */
function sx(wx, par) { return wx - S.camX * (par === undefined ? 1 : par); }
function sy(wy) { return GY - wy; }

function drawSky() {
  var k = 0.78, w = A.sky.width * k, h = A.sky.height * k;
  var x = -S.camX * 0.02 - 40, y = GY - 25 - 660 * k;
  /* fallback wash so wide screens never show a gap */
  var gr = ctx.createLinearGradient(0, 0, 0, GY);
  gr.addColorStop(0, '#7fa9c9'); gr.addColorStop(0.55, '#e8c99a'); gr.addColorStop(1, '#f0d3a4');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, VW, GY + 10);
  ctx.drawImage(A.sky, x, y, w, h);
  if (x + w < VW) ctx.drawImage(A.sky, x + w - 2, y, w, h);
  if (x > 0) ctx.drawImage(A.sky, x - w + 2, y, w, h);
}

function drawTemple() {
  var k = 0.64, w = A.temple.width * k, h = A.temple.height * k;
  var off = S.camX * 0.3;
  var base = GY - 4;
  var start = Math.floor(off / w) - 1;
  for (var i = start; i * w - off < VW + w; i++) {
    ctx.drawImage(A.temple, i * w - off, base - h, w, h);
  }
  var hz = ctx.createLinearGradient(0, base - h, 0, base);
  hz.addColorStop(0, 'rgba(246,214,168,0.42)');
  hz.addColorStop(0.55, 'rgba(246,206,152,0.22)');
  hz.addColorStop(1, 'rgba(240,196,140,0.10)');
  ctx.fillStyle = hz;
  ctx.fillRect(0, base - h, VW, h);
}

function drawProps(far) {
  for (var i = 0; i < L.props.length; i++) {
    var p = L.props[i];
    if (p.far !== far) continue;
    var x = sx(p.x, p.par);
    if (x < -700 || x > VW + 700) continue;
    var img = A[p.k];
    var w = img.width * p.s, h = img.height * p.s;
    ctx.save();
    ctx.globalAlpha = far ? 0.55 : 0.95;
    ctx.translate(x, GY + p.y);
    if (p.flip) ctx.scale(-1, 1);
    ctx.drawImage(img, -w / 2, -h, w, h);
    ctx.restore();
  }
}

function groundSlice(wx, w, dy, rot, alpha) {
  var u = ((wx % 1600) + 1600) % 1600;
  var flip = u >= 800;
  var srcX = flip ? (1600 - u - w) : u;
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha = alpha;
  var x = sx(wx);
  if (rot) {
    ctx.translate(x + w / 2, GY - GT + dy + 120);
    ctx.rotate(rot);
    ctx.translate(-w / 2, -120);
  } else {
    ctx.translate(x, GY - GT + dy);
  }
  if (flip) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(A.ground, srcX, 0, w, A.ground.height, 0, 0, w, A.ground.height);
  ctx.restore();
}

function drawPit() {
  var i0 = tileIndex(S.camX) - 1, i1 = tileIndex(S.camX + VW) + 1;
  for (var i = i0; i <= i1; i++) {
    if (i < 0 || i >= L.n) continue;
    if (L.tiles[i] === 3) {
      var x = sx(i * TILE);
      var g = ctx.createLinearGradient(0, GY - 20, 0, GY + 340);
      g.addColorStop(0, '#120a05'); g.addColorStop(0.5, '#0a0503'); g.addColorStop(1, '#000000');
      ctx.fillStyle = g;
      ctx.fillRect(x - 1, GY - 24, TILE + 2, VH);
      ctx.fillStyle = 'rgba(90,60,34,0.35)';
      ctx.fillRect(x - 1, GY - 24, TILE + 2, 10);
    }
  }
}

function drawGround() {
  var i0 = Math.max(0, tileIndex(S.camX) - 1), i1 = Math.min(L.n - 1, tileIndex(S.camX + VW) + 1);
  for (var i = i0; i <= i1; i++) {
    var st = L.tiles[i];
    if (st === 3) continue;
    if (st === 2) {
      var t = L.fallT[i];
      groundSlice(i * TILE, TILE, 40 + t * t * 620, t * 0.5 * (i % 2 ? 1 : -1), Math.max(0, 1 - t * 0.7));
    } else if (st === 1) {
      groundSlice(i * TILE, TILE, Math.sin(S.time * 40 + i) * 1.6, 0);
    } else {
      groundSlice(i * TILE, TILE, 0, 0);
    }
  }
  /* soft shadow under the lip of the platform */
  var g = ctx.createLinearGradient(0, GY - 6, 0, GY + 26);
  g.addColorStop(0, 'rgba(30,16,6,0.45)'); g.addColorStop(1, 'rgba(30,16,6,0)');
  ctx.fillStyle = g; ctx.fillRect(0, GY - 6, VW, 32);
}

function drawGate() {
  var gx = sx(GATE_X), k = 0.36;
  var cw = A.column.width * k, ch = A.column.height * k;
  /* doorway darkness */
  ctx.fillStyle = 'rgba(8,5,3,0.94)';
  ctx.fillRect(gx - 6, GY - 292, 182, 292);
  /* doors */
  var o = S.gateOpen * 86;
  ctx.save();
  ctx.fillStyle = '#2a1c10';
  ctx.fillRect(gx + 4 - o, GY - 288, 86, 288);
  ctx.fillRect(gx + 92 + o, GY - 288, 86, 288);
  ctx.strokeStyle = 'rgba(198,150,86,0.55)'; ctx.lineWidth = 2;
  for (var d = 0; d < 4; d++) {
    ctx.strokeRect(gx + 12 - o, GY - 272 + d * 70, 70, 60);
    ctx.strokeRect(gx + 100 + o, GY - 272 + d * 70, 70, 60);
  }
  ctx.restore();
  /* columns + lintel */
  ctx.drawImage(A.column, gx - cw + 8, GY - ch, cw, ch);
  ctx.drawImage(A.column, gx + 178, GY - ch, cw, ch);
  var lx = gx - cw + 4, lw = cw * 2 + 182, ly = GY - ch - 44;
  var lg = ctx.createLinearGradient(0, ly, 0, ly + 46);
  lg.addColorStop(0, '#c79a5e'); lg.addColorStop(0.35, '#a87a44'); lg.addColorStop(1, '#6b4a26');
  ctx.fillStyle = lg;
  ctx.fillRect(lx, ly, lw, 46);
  ctx.fillStyle = 'rgba(255,236,196,0.35)';
  ctx.fillRect(lx, ly, lw, 4);
  ctx.fillStyle = 'rgba(30,16,6,0.5)';
  ctx.fillRect(lx, ly + 40, lw, 7);
  ctx.strokeStyle = 'rgba(60,34,14,0.35)'; ctx.lineWidth = 1;
  for (var e = 0; e < 6; e++) {
    ctx.beginPath(); ctx.moveTo(lx + 26 + e * (lw - 52) / 5, ly + 10);
    ctx.lineTo(lx + 26 + e * (lw - 52) / 5, ly + 36); ctx.stroke();
  }
  /* torches */
  ctx.drawImage(A.brazier, gx - cw - 2, GY - 92, 42, 92);
  ctx.drawImage(A.brazier, gx + 188, GY - 92, 42, 92);
}

/* ---- the runner ---- */
function limb(x1, y1, x2, y2, x3, y3, w1, w2) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.lineWidth = w1; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  ctx.lineWidth = w2; ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x3, y3); ctx.stroke();
}
function ik(ax, ay, bx, by, l1, l2, bend) {
  var dx = bx - ax, dy = by - ay;
  var d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.6);
  var base = Math.atan2(dy, dx);
  var cosv = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  var a = Math.acos(clamp(cosv, -1, 1));
  var th = base + bend * a;
  return { x: ax + l1 * Math.cos(th), y: ay + l1 * Math.sin(th) };
}

function heroGeom(phase, air, vy) {
  var g = {};
  var hipY = 92, shY = 147, leanX = 13;
  var bob = air ? 0 : Math.sin(phase * Math.PI * 4) * 2.2;
  g.hip = { x: 0, y: hipY + bob };
  g.sh = { x: leanX, y: shY + bob };
  g.head = { x: leanX + 7, y: shY + 16 + bob, r: 11.5 };

  function foot(ph) {
    ph = ((ph % 1) + 1) % 1;
    if (ph < 0.5) { var u = ph / 0.5; return { x: 42 - 84 * u, y: 0 }; }
    var u2 = (ph - 0.5) / 0.5, e = u2 * u2 * (3 - 2 * u2);
    return { x: -42 + 84 * e, y: 36 * Math.sin(Math.PI * u2) };
  }
  var f1 = foot(phase), f2 = foot(phase + 0.5);
  if (air) {
    var k = clamp(vy, -500, 500);
    f1 = { x: 30, y: 30 + k * 0.012 };
    f2 = { x: -38, y: 6 - k * 0.008 };
  }
  g.f1 = f1; g.f2 = f2;
  g.k1 = ik(g.hip.x, g.hip.y, f1.x, f1.y, 52, 52, -1);
  g.k2 = ik(g.hip.x, g.hip.y, f2.x, f2.y, 52, 52, -1);

  function hand(ph, air2) {
    if (air2) return { x: g.sh.x + 26, y: g.sh.y - 30 };
    var ang = -0.45 + 0.95 * Math.sin(ph * Math.PI * 2);
    return { x: g.sh.x + Math.sin(ang) * 62, y: g.sh.y - Math.cos(ang) * 62 };
  }
  g.h1 = hand(phase + 0.5, air);
  g.h2 = hand(phase, air);
  if (air) g.h2 = { x: g.sh.x - 34, y: g.sh.y - 8 };
  g.e1 = ik(g.sh.x, g.sh.y, g.h1.x, g.h1.y, 33, 31, 1);
  g.e2 = ik(g.sh.x, g.sh.y, g.h2.x, g.h2.y, 33, 31, 1);
  return g;
}

function drawHero(x, yFeet, phase, air, vy, alpha) {
  var g = heroGeom(phase, air, vy);
  ctx.save();
  ctx.translate(x, yFeet);
  ctx.scale(1, -1);
  if (alpha !== undefined) ctx.globalAlpha = alpha;
  ctx.strokeStyle = 'rgba(255,196,120,0.28)';
  ctx.fillStyle = 'rgba(255,196,120,0.28)';
  body(g, 6);
  ctx.strokeStyle = '#0a0705'; ctx.fillStyle = '#0a0705';
  body(g, 0);
  ctx.restore();

  function body(gg, extra) {
    var fl = Math.sin(phase * Math.PI * 2) * 10;
    ctx.lineCap = 'round';
    ctx.lineWidth = 5 + extra;
    ctx.beginPath();
    ctx.moveTo(gg.sh.x - 2, gg.sh.y + 2);
    ctx.quadraticCurveTo(-22, gg.sh.y - 4 + fl * 0.6, -44, gg.sh.y - 16 - fl);
    ctx.quadraticCurveTo(-60, gg.sh.y - 26 - fl * 0.4, -72, gg.sh.y - 14 + fl * 0.7);
    ctx.stroke();
    limb(gg.hip.x, gg.hip.y, gg.k2.x, gg.k2.y, gg.f2.x, gg.f2.y, 12 + extra, 9 + extra);
    footWedge(gg.f2);
    limb(gg.sh.x, gg.sh.y, gg.e2.x, gg.e2.y, gg.h2.x, gg.h2.y, 8.5 + extra, 7 + extra);
    ctx.lineWidth = 3.5 + extra;
    ctx.beginPath();
    ctx.moveTo(gg.h2.x - 2, gg.h2.y - 2);
    ctx.lineTo(gg.h2.x - 26, gg.h2.y - 30);
    ctx.stroke();
    ctx.lineWidth = 21 + extra;
    ctx.beginPath(); ctx.moveTo(gg.hip.x, gg.hip.y); ctx.lineTo(gg.sh.x, gg.sh.y); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-7 - extra / 2, gg.hip.y + 6);
    ctx.lineTo(14 + extra / 2, gg.hip.y + 1);
    ctx.lineTo(9 + extra / 2, gg.hip.y - 26);
    ctx.lineTo(-13 - extra / 2, gg.hip.y - 20);
    ctx.closePath(); ctx.fill();
    limb(gg.hip.x, gg.hip.y, gg.k1.x, gg.k1.y, gg.f1.x, gg.f1.y, 13 + extra, 10 + extra);
    footWedge(gg.f1);
    ctx.beginPath();
    ctx.moveTo(gg.head.x - 1, gg.head.y + 13);
    ctx.lineTo(gg.head.x - 17, gg.head.y + 4);
    ctx.lineTo(gg.head.x - 12, gg.head.y - 12);
    ctx.lineTo(gg.head.x + 1, gg.head.y - 8);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(gg.head.x, gg.head.y, gg.head.r + extra / 2, 0, Math.PI * 2); ctx.fill();
    limb(gg.sh.x, gg.sh.y, gg.e1.x, gg.e1.y, gg.h1.x, gg.h1.y, 9 + extra, 7.5 + extra);
  }
  function footWedge(f) {
    ctx.beginPath();
    ctx.moveTo(f.x - 3, f.y + 4);
    ctx.lineTo(f.x + 13, f.y + 1);
    ctx.lineTo(f.x + 11, f.y - 4);
    ctx.lineTo(f.x - 4, f.y - 3);
    ctx.closePath(); ctx.fill();
  }
}

function drawPlayer() {
  if (S.state === 'dead') {
    ctx.save();
    ctx.globalAlpha = 0.85;
    drawHero(sx(P.x), sy(P.y) - 4, 0.25, true, 0);
    ctx.restore();
    return;
  }
  var h = Math.max(0, P.y);
  var a = clamp(0.42 - h / 700, 0.08, 0.42);
  ctx.save();
  ctx.globalAlpha = a; ctx.fillStyle = '#180d05';
  ctx.beginPath();
  ctx.ellipse(sx(P.x), GY + 3, 32 - clamp(h / 30, 0, 16), 7 - clamp(h / 120, 0, 3), 0, 0, Math.PI * 2);
  ctx.fill(); ctx.restore();
  drawHero(sx(P.x), sy(P.y), P.phase, !P.onGround, P.vy, 1);
}

/* ---------------- hazards & actors drawing ---------------- */
function flame(x, base, hgt, t) {
  var w = 34 + Math.sin(t * 22) * 4;
  var g = ctx.createLinearGradient(0, GY - base - hgt, 0, GY - base);
  g.addColorStop(0, 'rgba(255,246,190,0.05)');
  g.addColorStop(0.25, 'rgba(255,196,60,0.55)');
  g.addColorStop(0.7, 'rgba(255,120,20,0.8)');
  g.addColorStop(1, 'rgba(190,50,0,0.9)');
  ctx.save();
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - w / 2, GY - base);
  ctx.quadraticCurveTo(x - w * 0.55 + Math.sin(t * 9) * 6, GY - base - hgt * 0.55, x + Math.sin(t * 13) * 8, GY - base - hgt);
  ctx.quadraticCurveTo(x + w * 0.55 + Math.cos(t * 7) * 6, GY - base - hgt * 0.5, x + w / 2, GY - base);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,240,190,0.5)';
  ctx.beginPath();
  ctx.ellipse(x, GY - base - hgt * 0.18, w * 0.22, hgt * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawHazards() {
  for (var i = 0; i < L.hz.length; i++) {
    var h = L.hz[i];
    var x = sx(h.x);
    if (x < -600 || x > VW + 600) continue;

    if (h.type === 'fire') {
      var bh = 78, bw = A.brazier.width * bh / A.brazier.height;
      ctx.drawImage(A.brazier, x - bw / 2, GY - bh, bw, bh);
      if (h.warnOn) {
        ctx.save();
        ctx.globalAlpha = 0.5 + Math.sin(S.time * 40) * 0.3;
        ctx.fillStyle = 'rgba(255,190,90,1)';
        ctx.beginPath(); ctx.arc(x, GY - bh - 4, 5, 0, 6.3); ctx.fill();
        ctx.restore();
      }
      if (h.on) flame(x, bh - 6, h.h - bh, S.time);

    } else if (h.type === 'rock') {
      if (h.fired) {
        var pr = clamp(1 - (-h.ry) / 900, 0, 1);
        if (!h.landed) {
          ctx.save();
          ctx.globalAlpha = 0.25 + pr * 0.35;
          ctx.fillStyle = '#2a1608';
          ctx.beginPath(); ctx.ellipse(x, GY + 2, 30 + pr * 40, 9 + pr * 8, 0, 0, 6.3); ctx.fill();
          ctx.restore();
          var rs = 128, y = sy(h.ry);
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate((1 - pr) * 1.2);
          ctx.drawImage(A.rock, -rs / 2, -rs / 2, rs, rs * 0.81);
          ctx.restore();
        } else {
          ctx.save(); ctx.globalAlpha = 0.8;
          ctx.drawImage(A.rock, x - 50, GY - 34, 100, 81);
          ctx.restore();
        }
      }

    } else if (h.type === 'column') {
      var chh = h.h, cww = A.column.width * chh / A.column.height;
      if (!h.landed) {
        ctx.save();
        ctx.translate(x, GY);
        var wob = h.fired && h.t < h.warn ? Math.sin(S.time * 34) * 0.02 : 0;
        ctx.rotate(-h.ang + wob);
        ctx.drawImage(A.column, -cww / 2, -chh, cww, chh);
        ctx.restore();
        if (h.fired && h.t < h.warn) {
          ctx.save(); ctx.globalAlpha = 0.6;
          ctx.fillStyle = 'rgba(240,200,140,1)';
          ctx.beginPath(); ctx.arc(x, GY - 20, 4 + Math.sin(S.time * 30) * 2, 0, 6.3); ctx.fill();
          ctx.restore();
        }
      } else {
        ctx.save();
        ctx.translate(x - h.h, GY);
        ctx.rotate(-Math.PI / 2);
        ctx.drawImage(A.column, 0, 0, h.top, h.h);
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = 0.25; ctx.fillStyle = '#2a1608';
        ctx.beginPath(); ctx.ellipse(x - h.h / 2, GY + 3, h.h * 0.55, 7, 0, 0, 6.3); ctx.fill();
        ctx.restore();
      }

    } else if (h.type === 'scarab') {
      if (h.fired && h.t < h.warn) {
        var m = h.t / h.warn;
        ctx.save();
        ctx.fillStyle = 'rgba(120,86,44,0.9)';
        ctx.beginPath(); ctx.ellipse(x, GY + 2, 12 + m * 22, 4 + m * 6, 0, 0, 6.3); ctx.fill();
        ctx.restore();
      }
      if (h.spawned) {
        var ss = 56;
        ctx.save();
        ctx.translate(sx(h.sx), sy(h.sy + 20));
        ctx.rotate(h.svx * 0.0015);
        ctx.drawImage(A.scarab, -ss / 2, -ss / 2, ss, ss * 1.15);
        ctx.restore();
      }

    } else if (h.type === 'arrows') {
      /* wall slit */
      ctx.save();
      ctx.fillStyle = 'rgba(10,6,3,0.85)';
      ctx.fillRect(x - 5, GY - 128, 10, 46);
      ctx.strokeStyle = 'rgba(190,150,96,0.5)'; ctx.lineWidth = 2;
      ctx.strokeRect(x - 6, GY - 129, 12, 48);
      if (h.fired && h.t < h.warn) {
        ctx.globalAlpha = 0.6 + Math.sin(S.time * 45) * 0.4;
        ctx.fillStyle = 'rgba(255,230,170,1)';
        ctx.beginPath(); ctx.arc(x, GY - 105, 4, 0, 6.3); ctx.fill();
      }
      ctx.restore();

    } else if (h.type === 'crumble') {
      if (h.fired && h.t < h.warn) {
        ctx.save();
        ctx.globalAlpha = 0.55 + Math.sin(S.time * 34) * 0.25;
        ctx.strokeStyle = '#3a2410'; ctx.lineWidth = 2;
        for (var c = 0; c < 3; c++) {
          ctx.beginPath();
          ctx.moveTo(x + 12 + c * 40, GY - 4);
          ctx.lineTo(x + 22 + c * 40, GY - 22);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }
}

function drawSoldiers() {
  for (var i = 0; i < L.hz.length; i++) {
    var h = L.hz[i];
    if (h.type === 'soldierRun' && h.alive) {
      var x = sx(h.sx);
      if (x < -200 || x > VW + 200) continue;
      var hh = 152, ww = A.guardian.width * hh / A.guardian.height;
      ctx.save();
      ctx.filter = 'brightness(0.22) contrast(1.15)';
      ctx.translate(x, GY);
      ctx.scale(-1, 1);
      var bob = Math.sin(S.time * 12) * 3;
      ctx.drawImage(A.guardian, -ww / 2, -hh + bob, ww, hh);
      ctx.restore();
      /* eyes */
      ctx.save();
      ctx.globalAlpha = 0.8; ctx.fillStyle = 'rgba(255,150,60,1)';
      ctx.beginPath(); ctx.arc(x - 4, GY - hh + 22, 2.4, 0, 6.3); ctx.fill();
      ctx.restore();
    } else if (h.type === 'soldierArcher') {
      var x2 = sx(h.x);
      if (x2 < -200 || x2 > VW + 200) continue;
      var hh2 = 150, ww2 = A.pharaoh.width * hh2 / A.pharaoh.height;
      ctx.save();
      ctx.filter = 'brightness(0.22) contrast(1.15)';
      ctx.translate(x2, GY);
      ctx.scale(-1, 1);
      ctx.drawImage(A.pharaoh, -ww2 / 2, -hh2, ww2, hh2);
      ctx.restore();
      if (h.t > 0 && h.t < h.warn) {
        ctx.save();
        ctx.globalAlpha = 0.5 + Math.sin(S.time * 40) * 0.4;
        ctx.fillStyle = 'rgba(255,235,180,1)';
        ctx.beginPath(); ctx.arc(x2 - 18, GY - 104, 4, 0, 6.3); ctx.fill();
        ctx.restore();
      }
    }
  }
}

function drawArrows() {
  for (var i = 0; i < L.arrows.length; i++) {
    var a = L.arrows[i], x = sx(a.x), y = sy(a.y);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,220,160,0.25)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x + 70, y); ctx.lineTo(x + 14, y); ctx.stroke();
    ctx.strokeStyle = '#241608'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x + 26, y); ctx.lineTo(x - 18, y); ctx.stroke();
    ctx.fillStyle = '#241608';
    ctx.beginPath(); ctx.moveTo(x - 26, y); ctx.lineTo(x - 12, y - 6); ctx.lineTo(x - 12, y + 6); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

function drawChunks() {
  for (var i = 0; i < L.chunks.length; i++) {
    var c = L.chunks[i];
    var x = sx(c.wx);
    if (x < -200 || x > VW + 200) continue;
    ctx.save();
    ctx.globalAlpha = clamp(1.4 - c.life * 0.4, 0, 1);
    ctx.translate(x, GY - 40 - c.y);
    ctx.rotate(c.rot);
    ctx.drawImage(A.ground, c.sx, 40, c.sw, c.sh, -c.sw / 2, -c.sh / 2, c.sw, c.sh);
    ctx.restore();
  }
}

function drawParticles() {
  for (var i = 0; i < L.parts.length; i++) {
    var p = L.parts[i];
    var a = 1 - p.life / p.max;
    ctx.save();
    ctx.globalAlpha = clamp(a, 0, 1) * 0.85;
    ctx.fillStyle = p.col;
    ctx.beginPath(); ctx.arc(sx(p.x), GY - p.y, p.size * (0.6 + a * 0.6), 0, 6.3); ctx.fill();
    ctx.restore();
  }
}

function drawForeground() {
  var off = S.camX * 1.16;
  for (var i = 0; i < L.fg.length; i++) {
    var f = L.fg[i];
    var x = f.x - off;
    if (x < -500 || x > VW + 500) continue;
    var img = A[f.k];
    var w = img.width * f.s, h = img.height * f.s;
    ctx.save();
    ctx.filter = 'brightness(0.30) contrast(1.1)';
    ctx.translate(x, VH + 54);
    if (f.flip) ctx.scale(-1, 1);
    ctx.drawImage(img, -w / 2, -h, w, h);
    ctx.restore();
  }
}

function drawOverlayFx() {
  /* warm grade */
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = 'rgba(255,168,74,0.10)';
  ctx.fillRect(0, 0, VW, VH);
  ctx.restore();
  /* vignette */
  var g = ctx.createRadialGradient(VW * 0.5, VH * 0.5, VH * 0.35, VW * 0.5, VH * 0.5, VH * 0.95);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(20,8,0,0.55)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, VW, VH);
  /* gate reveal glow */
  if (S.reveal > 0 && S.reveal < 1) {
    ctx.save();
    ctx.globalAlpha = 0.5 * (1 - S.reveal);
    var rg = ctx.createRadialGradient(VW / 3, GY - 120, 40, VW / 3, GY - 120, VH);
    rg.addColorStop(0, 'rgba(255,232,180,0.9)'); rg.addColorStop(1, 'rgba(255,180,80,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, VW, VH);
    ctx.restore();
  }
  if (S.flash > 0) {
    ctx.fillStyle = 'rgba(255,225,180,' + (S.flash * 0.55) + ')';
    ctx.fillRect(0, 0, VW, VH);
  }
  /* death tint */
  if (S.state === 'dead') {
    ctx.fillStyle = 'rgba(120,20,10,' + clamp(S.t * 0.5, 0, 0.35) + ')';
    ctx.fillRect(0, 0, VW, VH);
  }
}

function drawFinishGate() {
  var fx = sx(WORLD_LEN - 320);
  if (fx < -300 || fx > VW + 300) return;
  ctx.save();
  var g = ctx.createLinearGradient(fx - 90, 0, fx + 90, 0);
  g.addColorStop(0, 'rgba(255,220,150,0.15)'); g.addColorStop(0.5, 'rgba(255,235,190,0.55)');
  g.addColorStop(1, 'rgba(255,220,150,0.15)');
  ctx.fillStyle = g;
  ctx.fillRect(fx - 90, GY - 420, 180, 420);
  ctx.fillStyle = 'rgba(8,5,3,0.9)';
  ctx.fillRect(fx - 60, GY - 300, 120, 300);
  ctx.restore();
}

function render() {
  ctx.setTransform(DPR * SCALE, 0, 0, DPR * SCALE, 0, 0);
  ctx.clearRect(0, 0, VW, VH);
  var shx = 0, shy = 0;
  if (S.shakeT > 0) { shx = (Math.random() - 0.5) * S.shake; shy = (Math.random() - 0.5) * S.shake; }
  ctx.save();
  ctx.translate(shx, shy);
  drawSky();
  drawTemple();
  drawProps(true);
  drawProps(false);
  drawFinishGate();
  drawPit();
  drawGround();
  drawGate();
  drawHazards();
  drawSoldiers();
  drawArrows();
  drawChunks();
  drawPlayer();
  drawParticles();
  drawForeground();
  ctx.restore();
  drawOverlayFx();
}

/* ---------------- audio ---------------- */
var AC = null, muted = false;
function initAudio() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
  if (AC && AC.state === 'suspended') AC.resume();
}
function env(node, vol, dur) {
  var g = AC.createGain();
  g.gain.setValueAtTime(0.0001, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(vol, AC.currentTime + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + dur);
  node.connect(g); g.connect(AC.destination);
  return g;
}
function sfx(kind) {
  if (!AC || muted) return;
  var t = AC.currentTime;
  if (kind === 'jump') {
    var o = AC.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(320, t); o.frequency.exponentialRampToValueAtTime(620, t + 0.12);
    env(o, 0.05, 0.16); o.start(t); o.stop(t + 0.18);
  } else if (kind === 'land') {
    var o2 = AC.createOscillator(); o2.type = 'sine';
    o2.frequency.setValueAtTime(150, t); o2.frequency.exponentialRampToValueAtTime(70, t + 0.1);
    env(o2, 0.06, 0.12); o2.start(t); o2.stop(t + 0.14);
  } else if (kind === 'boom' || kind === 'crumble') {
    var b = AC.createBuffer(1, 4410, 44100), d = b.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    var src = AC.createBufferSource(); src.buffer = b;
    var f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = kind === 'boom' ? 420 : 900;
    src.connect(f); env(f, 0.14, 0.35); src.start(t);
  } else if (kind === 'hit') {
    var o3 = AC.createOscillator(); o3.type = 'sawtooth';
    o3.frequency.setValueAtTime(220, t); o3.frequency.exponentialRampToValueAtTime(50, t + 0.4);
    env(o3, 0.1, 0.45); o3.start(t); o3.stop(t + 0.5);
  } else if (kind === 'arrow') {
    var o4 = AC.createOscillator(); o4.type = 'triangle';
    o4.frequency.setValueAtTime(1200, t); o4.frequency.exponentialRampToValueAtTime(400, t + 0.18);
    env(o4, 0.03, 0.2); o4.start(t); o4.stop(t + 0.22);
  } else if (kind === 'cp' || kind === 'gate') {
    var o5 = AC.createOscillator(); o5.type = 'sine';
    o5.frequency.setValueAtTime(kind === 'cp' ? 660 : 300, t);
    o5.frequency.exponentialRampToValueAtTime(kind === 'cp' ? 990 : 600, t + 0.25);
    env(o5, 0.06, 0.4); o5.start(t); o5.stop(t + 0.42);
  }
}

/* ---------------- hud & screens ---------------- */
var elDist = document.getElementById('dist');
var elTries = document.getElementById('tries');
var elStart = document.getElementById('start');
var elDead = document.getElementById('dead');
var elFinish = document.getElementById('finish');
var elMsg = document.getElementById('msg');
var elSound = document.getElementById('sound');
var hudTick = 0;

function startGame() {
  initAudio();
  elStart.classList.add('hide');
  resetWorld(140);
  S.state = 'intro'; S.deaths = 0; S.cp = 0; S.t = 0;
}
function showDead(cause) {
  elDead.classList.remove('hide');
}
function hideDead() { elDead.classList.add('hide'); }
function showFinish() { elFinish.classList.remove('hide'); }
function respawn() {
  hideDead();
  resetWorld(S.cp);
  S.state = S.cp > GATE_X ? 'run' : 'intro';
  S.reveal = S.cp > GATE_X ? 1 : 0;
}
elSound.addEventListener('click', function (e) {
  e.stopPropagation();
  muted = !muted;
  elSound.textContent = muted ? '🔇' : '🔊';
});
elDead.addEventListener('pointerdown', function (e) {
  e.preventDefault();
  if (S.state === 'dead') respawn();
}, { passive: false });
elStart.addEventListener('pointerdown', function (e) {
  e.preventDefault();
  if (S.state === 'ready') startGame();
}, { passive: false });
document.getElementById('again').addEventListener('pointerdown', function (e) {
  e.preventDefault();
  elFinish.classList.add('hide');
  startGame();
}, { passive: false });

/* ---------------- loop ---------------- */
function step(dt) {
  S.time += dt; S.t += dt;
  if (S.shakeT > 0) { S.shakeT -= dt; if (S.shakeT <= 0) S.shake = 0; }
  S.flash = Math.max(0, S.flash - dt * 1.7);
  S.cpFlash = Math.max(0, S.cpFlash - dt * 1.2);
  S.hudMsgT = Math.max(0, S.hudMsgT - dt);

  if (S.state === 'dead') {
    if (S.t > 0.95) respawn();
  } else if (S.state === 'intro' || S.state === 'run') {
    updatePlayer(dt);
    if (S.state !== 'dead') updateHazards(dt);
  }
  updateTiles(dt);

  if (S.state !== 'ready') S.camX = Math.max(0, P.x - VW / 3);

  hudTick += dt;
  if (hudTick > 0.1) {
    hudTick = 0;
    elDist.textContent = Math.floor(P.x / 40) + ' م';
    elTries.textContent = 'محاولة ' + (S.deaths + 1);
    elMsg.textContent = S.hudMsgT > 0 ? S.hudMsg : '';
    elMsg.style.opacity = S.hudMsgT > 0 ? 1 : 0;
  }
}

var lastT = 0;
function frame(ts) {
  if (!lastT) lastT = ts;
  var dt = (ts - lastT) / 1000;
  lastT = ts;
  if (dt > 0.05) dt = 0.05;
  if (!S.freeze) step(dt);
  render();
  requestAnimationFrame(frame);
}

/* ---------------- bot (headless testing) ---------------- */
function botStep() {
  if (S.state !== 'run' && S.state !== 'intro') return;
  if (!P.onGround) return;
  var px = P.x;
  var gap = 9999;
  for (var d = 30; d < 320; d += 8) { if (!solidAt(px + d)) { gap = d; break; } }
  if (gap < 80) { pressJump(); return; }
  for (var i = 0; i < L.hz.length; i++) {
    var h = L.hz[i], dx = h.x - px;
    if (dx < -140 || dx > 1000) continue;
    var jt = 0;
    if (h.type === 'fire') jt = 165;
    else if (h.type === 'rock') jt = 205;
    else if (h.type === 'column') jt = 275;
    else if (h.type === 'scarab') jt = 0;
    else if (h.type === 'soldierArcher') jt = 175;
    else if (h.type === 'crumble') jt = 105;
    if (jt && dx < jt && dx > 15) { pressJump(); return; }
  }
  for (var a = 0; a < L.arrows.length; a++) {
    var d2 = L.arrows[a].x - px;
    if (d2 > 0 && d2 < 330) { pressJump(); return; }
  }
  for (var j = 0; j < L.hz.length; j++) {
    var s = L.hz[j];
    if (s.type === 'soldierRun' && s.alive && s.sx - px < 230 && s.sx - px > 10) { pressJump(); return; }
    if (s.type === 'scarab' && s.spawned && s.sx - px < 240 && s.sx - px > 10) { pressJump(); return; }
  }
}

/* ---------------- boot ---------------- */
function boot() {
  resize();
  buildLevel();
  L.fallT = new Float32Array(L.n);
  L.fg = [];
  var R = rnd(77);
  for (var x = 200; x < WORLD_LEN; x += 520 + R() * 700) {
    L.fg.push({ k: R() < 0.5 ? 'fallen' : 'rock', x: x, s: 0.5 + R() * 0.35, flip: R() < 0.5 });
  }
  resetWorld(140);
  S.state = 'ready';

  var q = new URLSearchParams(location.search);
  if (q.get('dump')) {
    var d0 = +q.get('dump'), out = [];
    for (var i2 = 0; i2 < L.hz.length; i2++) {
      var h2 = L.hz[i2];
      if (Math.abs(h2.x - d0) < 1400) out.push(h2.type + '@' + Math.round(h2.x));
    }
    for (var t2 = Math.floor((d0 - 1400) / TILE); t2 < (d0 + 1400) / TILE; t2++) {
      if (!L.base[t2]) out.push('gap@' + (t2 * TILE));
    }
    document.title = 'DUMP ' + out.join(' ');
    return;
  }
  if (q.get('x')) { P.x = +q.get('x'); S.camX = Math.max(0, P.x - VW / 3); }
  if (q.get('auto')) {
    S.bot = true; S.state = 'run'; S.reveal = 1; S.cp = CPS[1];
    elStart.classList.add('hide');
    if (q.get('x')) { P.x = +q.get('x'); }
    var n = +q.get('auto');
    for (var f = 0; f < n; f++) {
      if (S.bot) botStep();
      step(1 / 60);
      if (S.state === 'dead' && S.t > 0.95) respawn();
    }
    S.freeze = true;
    document.title = 'auto ' + n + ' x=' + Math.round(P.x) + ' d=' + S.deaths + ' ' + JSON.stringify(S.causes) + ' last=' + S.lastCause + ' ' + (S.dbg||'');
    requestAnimationFrame(frame);
    return;
  }
  requestAnimationFrame(frame);
}

}

startGame(document.getElementById("game-root"));
