/*
 * EFFET LIBRE — prototype de jeu de coup franc sur mobile.
 * Jeu original : tracez la trajectoire du ballon d'un seul geste,
 * puis glissez pendant la course pour donner un effet.
 *
 * Politique publicitaire (voir README.md) :
 *   - aucune publicité à la fin d'un niveau réussi ;
 *   - aucune publicité pour recommencer le match (gratuit, illimité) ;
 *   - une publicité seulement pour « Recommencer le niveau » dans le match.
 */
(() => {
'use strict';

// ---------- Constantes du terrain (coordonnées logiques 360 x 640) ----------
const W = 360, H = 640;
const GOAL = { l: 100, r: 260, y: 64, netY: 30 };
const GOAL_CX = (GOAL.l + GOAL.r) / 2;
const KEEPER_Y = 86;
const KEEPER_REACH = 27;          // rayon d'arrêt du gardien (gant + ballon)
const SPOT = { x: 180, y: 520 };  // point de coup franc
const BR = 9;                     // rayon du ballon
const DR = 13;                    // rayon d'un défenseur
const SHOTS = 3;                  // tirs par niveau

// Niveaux : keeper = vitesse du gardien (px/s), reaction = délai avant qu'il réagisse (s),
// error = marge d'erreur de son plongeon (px), shot = vitesse de base du ballon (px/s).
// defs : défenseurs ; amp/f/ph les font bouger (amplitude, fréquence, phase).
const LEVELS = [
  { name: 'Coup franc',   keeper: 115, reaction: 0.45, error: 0,  shot: 520, defs: [] },
  { name: 'Le mur',       keeper: 135, reaction: 0.40, error: 8,  shot: 520,
    defs: [{ x: 150, y: 370 }, { x: 180, y: 360 }, { x: 210, y: 370 }] },
  { name: 'Gardien vif',  keeper: 165, reaction: 0.30, error: 14, shot: 540,
    defs: [{ x: 118, y: 360 }, { x: 242, y: 360 }] },
  { name: 'Mur mouvant',  keeper: 175, reaction: 0.25, error: 18, shot: 550,
    defs: [{ x: 150, y: 370, amp: 50, f: 1.8, ph: 0 }, { x: 210, y: 370, amp: 50, f: 1.8, ph: 0 }] },
  { name: 'Lucarne',      keeper: 195, reaction: 0.20, error: 24, shot: 570,
    defs: [{ x: 132, y: 360 }, { x: 180, y: 340, amp: 30, f: 2.2, ph: 1 }, { x: 228, y: 360 }] },
];

const $ = id => document.getElementById(id);
const canvas = $('pitch');
const ctx = canvas.getContext('2d');

// ---------- Utilitaires ----------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------- Etat ----------
const S = {
  gen: 0,              // jeton pour annuler les transitions programmées
  mode: 'menu',        // 'menu' | 'play'
  levelIdx: 0,
  shots: SHOTS,
  passed: [],          // niveaux réussis dans le match
  phase: 'aim',        // 'aim' | 'flight' | 'over'
  time: 0,
  ball: null,
  keeper: null,
  draw: null,          // tracé en cours { pts, len, t0 }
  particles: [],
  banner: null,
  flash: 0,
  stands: [],
};

function newBall() {
  return {
    x: SPOT.x, y: SPOT.y, prevY: SPOT.y,
    offX: 0, curlV: 0,            // décalage latéral et vitesse de l'effet
    guide: null, idx: 0, s: 0, speed: 0, power: 0, t: 0,
    result: null, resultT: 0, done: false,
    vel: { x: 0, y: 0 }, angle: 0,
    trail: [], trailT: 0,
    curling: false, curlLastX: 0,
  };
}
function newKeeper() {
  return { x: GOAL_CX, vx: 0, target: GOAL_CX, bias: 0 };
}
function resetBall() {
  S.ball = newBall();
  S.draw = null;
  S.phase = 'aim';
  S.keeper.target = GOAL_CX;
}

// ---------- Trajectoire : lissage et rééchantillonnage du tracé ----------
function buildGuide(raw) {
  const n = raw.length;
  if (n < 2) return null;
  const sm = raw.map((_, i) => {
    let sx = 0, sy = 0, c = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) {
      sx += raw[j].x; sy += raw[j].y; c++;
    }
    return { x: sx / c, y: sy / c };
  });
  sm[0] = { x: raw[0].x, y: raw[0].y };
  sm[n - 1] = { x: raw[n - 1].x, y: raw[n - 1].y };

  const pts = [{ x: sm[0].x, y: sm[0].y, d: 0 }];
  for (let i = 1; i < n; i++) {
    const a = pts[pts.length - 1];
    const dd = Math.hypot(sm[i].x - a.x, sm[i].y - a.y);
    if (dd >= 3) pts.push({ x: sm[i].x, y: sm[i].y, d: a.d + dd });
  }
  const last = pts[pts.length - 1];
  const endDist = Math.hypot(sm[n - 1].x - last.x, sm[n - 1].y - last.y);
  if (endDist > 0.5) pts.push({ x: sm[n - 1].x, y: sm[n - 1].y, d: last.d + endDist });

  const len = pts[pts.length - 1].d;
  if (len < 5) return null;
  const e = pts[pts.length - 1];
  const b = pts[Math.max(0, pts.length - 5)];
  let dx = e.x - b.x, dy = e.y - b.y;
  const dl = Math.hypot(dx, dy) || 1;
  return { pts, len, dir: { x: dx / dl, y: dy / dl } };
}

// Position du ballon sur le tracé à l'abscisse curviligne b.s (extrapolée après le tracé).
function guideAt(b) {
  const g = b.guide, s = b.s;
  if (s >= g.len) {
    const e = g.pts[g.pts.length - 1];
    return { x: e.x + g.dir.x * (s - g.len), y: e.y + g.dir.y * (s - g.len) };
  }
  while (b.idx < g.pts.length - 2 && g.pts[b.idx + 1].d < s) b.idx++;
  const a = g.pts[b.idx], c = g.pts[b.idx + 1];
  const k = (s - a.d) / Math.max(1e-6, c.d - a.d);
  return { x: a.x + (c.x - a.x) * k, y: a.y + (c.y - a.y) * k };
}

function defX(d) {
  return d.amp ? d.x + d.amp * Math.sin(d.f * S.time + (d.ph || 0)) : d.x;
}
function currentDefenders() {
  return LEVELS[S.levelIdx].defs.map(d => ({ x: defX(d), y: d.y }));
}

// ---------- Lancement du tir ----------
function launch() {
  const d = S.draw;
  S.draw = null;
  if (!d || d.pts.length < 2 || d.len < 30) return;   // geste trop court : rien
  const dur = Math.max(80, performance.now() - d.t0);
  const avg = d.len / dur;                             // px/ms : vitesse du geste
  const power = clamp((avg - 0.25) / 1.1, 0, 1);
  const raw = [{ x: SPOT.x, y: SPOT.y }].concat(d.pts);
  const g = buildGuide(raw);
  if (!g) return;

  const lv = LEVELS[S.levelIdx];
  const b = S.ball;
  b.guide = g;
  b.idx = 0; b.s = 0; b.t = 0;
  b.power = power;
  b.speed = lv.shot * (0.8 + 0.45 * power);
  S.keeper.bias = rand(-lv.error, lv.error);
  S.shots--;
  S.phase = 'flight';
  updateHud();
  sfx.kick(power);
}

// ---------- Mise à jour ----------
function setResult(r) {
  const b = S.ball;
  b.result = r;
  b.resultT = 0;
  if (r === 'goal') {
    sfx.goal();
    S.flash = 1;
    confetti();
  } else if (r === 'saved') {
    sfx.save();
    burst(b.x, b.y, '#ffffff', 16);
    b.vel.x = (b.x - S.keeper.x) * 3 + rand(-40, 40);
    b.vel.y = 140;
    banner({ big: 'Arrêt !', color: '#ffffff', dur: 1.0 });
  } else if (r === 'blocked') {
    sfx.blocked();
    b.vel.x = rand(-90, 90);
    b.vel.y = 120;
    banner({ big: 'Dans le mur !', color: '#ffb0a0', dur: 1.0 });
  } else if (r === 'wide') {
    sfx.post();
    banner({ big: 'À côté !', color: '#ffe38a', dur: 1.0 });
  }
}

function updateBall(dt) {
  const b = S.ball;
  b.t += dt;
  b.angle += (b.speed / BR) * 0.3 * dt + Math.abs(b.curlV) * 0.01 * dt;

  if (b.result === null) {
    b.s += b.speed * dt;
    b.curlV *= Math.exp(-dt * 1.6);
    b.offX = clamp(b.offX + b.curlV * dt, -90, 90);

    const p = guideAt(b);
    const nx = p.x + b.offX, ny = p.y;
    if (dt > 0) {
      b.vel.x += ((nx - b.x) / dt - b.vel.x) * 0.3;
      b.vel.y += ((ny - b.y) / dt - b.vel.y) * 0.3;
    }
    b.prevY = b.y;
    b.x = nx; b.y = ny;

    // Collision avec les défenseurs
    for (const d of currentDefenders()) {
      if (Math.hypot(b.x - d.x, b.y - d.y) < BR + DR) {
        setResult('blocked');
        break;
      }
    }
    // Franchissement de la ligne de but
    if (b.result === null && b.prevY > GOAL.y && b.y <= GOAL.y) {
      if (b.x <= GOAL.l || b.x >= GOAL.r) setResult('wide');
      else if (Math.abs(b.x - S.keeper.x) < KEEPER_REACH) setResult('saved');
      else setResult('goal');
    }
    // Sortie du terrain
    if (b.result === null && (b.x < -40 || b.x > W + 40 || b.y < -40 || b.y > H + 40 || b.t > 6)) {
      setResult('wide');
    }
  } else {
    // Après l'impact : le ballon ralentit (ou rebondit)
    b.resultT += dt;
    const k = b.result === 'goal' ? 10 : 3;
    b.x += b.vel.x * dt;
    b.y += b.vel.y * dt;
    b.vel.x *= Math.exp(-dt * k);
    b.vel.y *= Math.exp(-dt * k);
    if (b.result === 'goal') b.y = Math.max(GOAL.netY + 10, b.y);
  }

  b.trailT += dt;
  if (b.trailT > 0.02) {
    b.trailT = 0;
    b.trail.push({ x: b.x, y: b.y });
    if (b.trail.length > 16) b.trail.shift();
  }

  const wait = b.result === 'goal' ? 1.5 : 1.0;
  if (b.result !== null && !b.done && b.resultT >= wait) {
    b.done = true;
    finishShot();
  }
}

function updateKeeper(dt) {
  const k = S.keeper, b = S.ball, lv = LEVELS[S.levelIdx];
  if (b.result === null && b.t >= lv.reaction && b.vel.y < -30) {
    // Le gardien anticipe le point d'arrivée de la balle sur la ligne de but
    const tg = (b.y - GOAL.y) / (-b.vel.y);
    const px = b.x + b.vel.x * tg;
    k.target = clamp(px + k.bias, GOAL.l + 14, GOAL.r - 14);
  }
  moveKeeper(k, dt, lv.keeper);
}

function moveKeeper(k, dt, speed) {
  const diff = k.target - k.x;
  const step = clamp(diff, -speed * dt, speed * dt);
  k.x += step;
  k.vx = dt > 0 ? step / dt : 0;
}

function finishShot() {
  const b = S.ball;
  if (b.result === 'goal') {
    S.passed[S.levelIdx] = true;
    S.phase = 'over';
    updateHud();
    banner({ big: 'BUT !', color: '#ffd23f', dur: 1.7 });
    schedule(1.8, () => {
      if (S.levelIdx < LEVELS.length - 1) startLevel(S.levelIdx + 1);
      else matchEnd();
    });
  } else if (S.shots > 0) {
    resetBall();
    updateHud();
  } else {
    S.phase = 'over';
    schedule(0.7, levelFailed);
  }
}

function update(dt) {
  S.time += dt;
  if (S.flash > 0) S.flash = Math.max(0, S.flash - dt * 1.5);
  if (S.banner) {
    S.banner.t += dt;
    if (S.banner.t >= S.banner.dur) S.banner = null;
  }
  updateParticles(dt);

  if (S.mode !== 'play') return;
  if (S.phase === 'flight') {
    updateBall(dt);
    updateKeeper(dt);
  } else {
    S.keeper.target = GOAL_CX;
    moveKeeper(S.keeper, dt, LEVELS[S.levelIdx].keeper * 0.8);
    if (S.phase === 'aim') S.ball.angle += dt * 1.2;
  }

  const hint = $('hint');
  let t = '';
  if (S.phase === 'aim') t = 'Glissez depuis le ballon pour tracer le tir';
  else if (S.phase === 'flight' && S.ball.result === null && S.ball.t < 1.3) t = 'Glissez à gauche ou à droite : effet !';
  if (hint.textContent !== t) hint.textContent = t;
}

// ---------- Rendu ----------
function render() {
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  ctx.clearRect(0, 0, W, H);

  drawStands();
  drawPitch();
  drawGoal();

  if (S.mode === 'play') {
    drawDefenders();
    drawKeeper();
    drawGuides();
    drawTrail();
    drawBall();
  }
  drawParticles();
  if (S.flash > 0) {
    ctx.fillStyle = `rgba(255,240,180,${S.flash * 0.35})`;
    ctx.fillRect(0, 0, W, H);
  }
  drawBanner();
}

function drawStands() {
  ctx.fillStyle = '#17283a';
  ctx.fillRect(0, 0, W, 30);
  for (const s of S.stands) {
    ctx.fillStyle = s.c;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#0c1826';
  ctx.fillRect(0, 28, W, 3);
}

function drawPitch() {
  for (let y = 30; y < H; y += 52) {
    ctx.fillStyle = (Math.floor(y / 52) % 2) ? '#2e9a4b' : '#35a853';
    ctx.fillRect(0, y, W, 52);
  }
  const g = ctx.createRadialGradient(W / 2, H * 0.45, 120, W / 2, H / 2, H * 0.8);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,20,10,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 3;
  ctx.strokeRect(40, GOAL.y, W - 80, 236);         // surface de réparation
  ctx.strokeRect(110, GOAL.y, 140, 56);            // petite surface
  ctx.beginPath();
  ctx.moveTo(14, GOAL.y); ctx.lineTo(W - 14, GOAL.y); // ligne de but
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W / 2, 300, 55, 0.18 * Math.PI, 0.82 * Math.PI); // arc de la surface
  ctx.stroke();
}

function drawGoal() {
  // Filet
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(GOAL.l, GOAL.netY, GOAL.r - GOAL.l, GOAL.y - GOAL.netY);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = GOAL.l; x <= GOAL.r; x += 8) { ctx.moveTo(x, GOAL.netY); ctx.lineTo(x, GOAL.y); }
  for (let y = GOAL.netY; y <= GOAL.y; y += 8) { ctx.moveTo(GOAL.l, y); ctx.lineTo(GOAL.r, y); }
  ctx.stroke();
  // Poteaux et barre
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(GOAL.l, GOAL.y);
  ctx.lineTo(GOAL.l, GOAL.netY);
  ctx.lineTo(GOAL.r, GOAL.netY);
  ctx.lineTo(GOAL.r, GOAL.y);
  ctx.stroke();
}

function drawDefenders() {
  for (const d of currentDefenders()) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(d.x + 3, d.y + 5, DR, DR * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2a63d6';
    ctx.strokeStyle = '#0b1f4d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(d.x, d.y, DR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f2c9a0';
    ctx.beginPath();
    ctx.arc(d.x, d.y - 1, 5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawKeeper() {
  const k = S.keeper;
  const tilt = clamp(k.vx / 500, -0.5, 0.5);
  const ext = clamp(Math.abs(k.vx) / 200, 0, 1);
  ctx.save();
  ctx.translate(k.x, KEEPER_Y);
  // Ombre
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(3, 6, 17, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(tilt);
  // Bras / gants
  const gx = 20 + ext * 8;
  ctx.fillStyle = '#ff5a5f';
  ctx.strokeStyle = '#6b1d22';
  ctx.lineWidth = 1.5;
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(sx * gx, -4 - (sx * Math.sign(k.vx)) * ext * 6, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // Corps
  ctx.fillStyle = '#ffd23f';
  ctx.strokeStyle = '#7a5a00';
  ctx.beginPath();
  ctx.roundRect(-13, -10, 26, 20, 8);
  ctx.fill();
  ctx.stroke();
  // Tête
  ctx.fillStyle = '#f2c9a0';
  ctx.beginPath();
  ctx.arc(0, -13, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawGuides() {
  if (S.draw && S.draw.pts.length > 1) {
    const pts = S.draw.pts;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(255,255,255,0.7)';
    ctx.shadowBlur = 10;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 6]);
    ctx.beginPath();
    ctx.moveTo(SPOT.x, SPOT.y);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    // Pointe de flèche
    const e = pts[pts.length - 1], b = pts[Math.max(0, pts.length - 4)];
    const a = Math.atan2(e.y - b.y, e.x - b.x);
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(e.x + Math.cos(a) * 9, e.y + Math.sin(a) * 9);
    ctx.lineTo(e.x + Math.cos(a + 2.5) * 8, e.y + Math.sin(a + 2.5) * 8);
    ctx.lineTo(e.x + Math.cos(a - 2.5) * 8, e.y + Math.sin(a - 2.5) * 8);
    ctx.fill();
    ctx.restore();
  } else if (S.phase === 'aim') {
    const pulse = Math.sin(S.time * 4) * 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(S.ball.x, S.ball.y, 24 + pulse, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Trajectoire restante, en pointillés discrets pendant le tir
  const b = S.ball;
  if (S.phase === 'flight' && b.guide && b.result === null) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 8]);
    ctx.beginPath();
    const pts = b.guide.pts;
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    ctx.restore();
  }
}

function drawTrail() {
  const b = S.ball;
  if (b.trail.length < 2) return;
  const col = b.curlV > 20 ? '255,160,60' : b.curlV < -20 ? '80,220,255' : '255,255,255';
  ctx.lineCap = 'round';
  for (let i = 1; i < b.trail.length; i++) {
    const a = b.trail[i - 1], c = b.trail[i];
    const k = i / b.trail.length;
    ctx.strokeStyle = `rgba(${col},${k * 0.45})`;
    ctx.lineWidth = BR * 1.6 * k;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();
  }
}

function drawBall() {
  const b = S.ball;
  // Ombre
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(b.x + 3, b.y + 5, BR * 0.95, BR * 0.6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(b.x, b.y);
  // Halo quand l'effet est actif
  if (Math.abs(b.curlV) > 40) {
    ctx.fillStyle = b.curlV > 0 ? 'rgba(255,160,60,0.35)' : 'rgba(80,220,255,0.35)';
    ctx.beginPath();
    ctx.arc(0, 0, BR + 6, 0, Math.PI * 2);
    ctx.fill();
  }
  // Corps
  ctx.fillStyle = '#fbfbfb';
  ctx.beginPath();
  ctx.arc(0, 0, BR, 0, Math.PI * 2);
  ctx.fill();
  // Motif tournant (pastilles sombres sur une sphère)
  for (let i = 0; i < 5; i++) {
    const a = b.angle + i * (Math.PI * 2 / 5);
    const z = Math.cos(a);
    if (z < -0.1) continue;
    const px = Math.sin(a) * BR * 0.7;
    const r = BR * (0.22 + 0.2 * z);
    ctx.fillStyle = `rgba(25,25,30,${0.55 + 0.4 * z})`;
    ctx.beginPath();
    ctx.arc(px, 0, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Ombrage sphérique
  const g = ctx.createRadialGradient(-3, -3, 1, 0, 0, BR);
  g.addColorStop(0, 'rgba(255,255,255,0.5)');
  g.addColorStop(0.7, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, BR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBanner() {
  const b = S.banner;
  if (!b) return;
  const k = b.t / b.dur;
  const a = k < 0.15 ? k / 0.15 : k > 0.8 ? (1 - k) / 0.2 : 1;
  const sc = 0.85 + 0.15 * Math.min(1, k / 0.15);
  ctx.save();
  ctx.globalAlpha = clamp(a, 0, 1);
  ctx.translate(W / 2, H * 0.42);
  ctx.scale(sc, sc);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (b.small) {
    ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText(b.small.toUpperCase(), 0, -34);
  }
  ctx.font = '900 42px system-ui, sans-serif';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.strokeText(b.big, 0, 0);
  ctx.fillStyle = b.color;
  ctx.fillText(b.big, 0, 0);
  ctx.restore();
}

// ---------- Particules ----------
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), v = rand(60, 220);
    S.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 300, life: rand(0.4, 0.8), max: 0.8, c: color, s: rand(1.5, 3), rect: false });
  }
}
function confetti() {
  const cols = ['#ffd23f', '#ff5a5f', '#4dd0ff', '#ffffff', '#7bed9f'];
  for (let i = 0; i < 90; i++) {
    S.particles.push({
      x: rand(GOAL.l, GOAL.r), y: GOAL.y - 4,
      vx: rand(-160, 160), vy: rand(-280, -60), g: 420,
      life: rand(1.2, 1.8), max: 1.8, c: pick(cols), s: rand(5, 9),
      rect: true, rot: rand(0, 6), spin: rand(-6, 6),
    });
  }
}
function updateParticles(dt) {
  for (const p of S.particles) {
    p.life -= dt;
    p.vy += p.g * dt;
    p.vx *= Math.exp(-dt * 1.2);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
  S.particles = S.particles.filter(p => p.life > 0 && p.y < H + 20);
}
function drawParticles() {
  for (const p of S.particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.c;
    if (p.rect) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot + S.time * p.spin);
      ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.s, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// ---------- Bannières et menus ----------
function banner(opts) {
  S.banner = { big: opts.big, small: opts.small || '', color: opts.color || '#fff', dur: opts.dur || 1.2, t: 0 };
}

function updateHud() {
  $('hLevel').textContent = `Niveau ${S.levelIdx + 1}/${LEVELS.length} · ${LEVELS[S.levelIdx].name}`;
  $('hShots').textContent = '●'.repeat(S.shots) + '○'.repeat(SHOTS - S.shots);
  $('hGoals').textContent = `Buts ${S.passed.filter(Boolean).length}/${LEVELS.length}`;
}

function showOverlay(title, text, buttons) {
  $('oTitle').textContent = title;
  $('oText').textContent = text;
  const box = $('oBtns');
  box.innerHTML = '';
  for (const b of buttons) {
    const el = document.createElement('button');
    el.textContent = b.label;
    if (b.primary) el.className = 'primary';
    if (b.note) {
      const s = document.createElement('small');
      s.textContent = b.note;
      el.appendChild(s);
    }
    el.onclick = b.onClick;
    box.appendChild(el);
  }
  $('overlay').hidden = false;
}
function hideOverlay() { $('overlay').hidden = true; }

function schedule(sec, fn) {
  const g = S.gen;
  setTimeout(() => { if (g === S.gen) fn(); }, sec * 1000);
}

function showMenu() {
  S.gen++;
  S.mode = 'menu';
  $('hud').hidden = true;
  $('hint').hidden = true;
  showOverlay('EFFET LIBRE',
    'Un coup franc, une ligne, un effet. Tracez la trajectoire du ballon pour marquer.',
    [
      { label: 'Jouer', primary: true, onClick: startMatch },
      { label: 'Comment jouer', onClick: showHowTo },
    ]);
}

function showHowTo() {
  showOverlay('Comment jouer',
    'Glissez depuis le ballon pour tracer sa trajectoire : un geste rapide donne un tir puissant. ' +
    'Pendant la course, glissez à gauche ou à droite pour donner un effet et faire dévier le ballon. ' +
    `Vous avez ${SHOTS} tirs par niveau.`,
    [{ label: 'Retour', primary: true, onClick: showMenu }]);
}

function startMatch() {
  S.gen++;
  S.mode = 'play';
  S.passed = [];
  hideOverlay();
  $('hud').hidden = false;
  $('hint').hidden = false;
  startLevel(0);
}

function startLevel(i) {
  S.gen++;
  S.levelIdx = i;
  S.shots = SHOTS;
  S.keeper = newKeeper();
  S.phase = 'aim';
  resetBall();
  updateHud();
  banner({ big: LEVELS[i].name, small: `Niveau ${i + 1} / ${LEVELS.length}`, color: '#ffffff', dur: 1.8 });
}

function levelFailed() {
  S.mode = 'play';
  showOverlay('Niveau raté',
    `Vos ${SHOTS} tirs sont épuisés. Recommencez ce niveau, ou tout le match.`,
    [
      {
        label: 'Recommencer le niveau',
        note: 'Courte publicité',
        onClick: () => {
          Ads.showRewarded().then(() => {
            hideOverlay();
            startLevel(S.levelIdx);
          });
        },
      },
      { label: 'Recommencer le match', primary: true, note: 'Gratuit, sans publicité', onClick: startMatch },
      { label: 'Menu', onClick: showMenu },
    ]);
}

function matchEnd() {
  const n = S.passed.filter(Boolean).length;
  S.phase = 'over';
  showOverlay('Match terminé',
    n === LEVELS.length ? 'Parfait : vous avez réussi tous les niveaux !'
                        : `Vous marquez ${n} but(s) sur ${LEVELS.length} niveaux.`,
    [
      { label: 'Nouveau match', primary: true, onClick: startMatch },
      { label: 'Menu', onClick: showMenu },
    ]);
}

// ---------- Publicité : UNIQUEMENT pour recommencer un niveau pendant le match ----------
// Démo : à remplacer par le SDK publicitaire réel (AdMob, Google Ad Manager…).
const Ads = {
  showRewarded() {
    return new Promise(resolve => {
      const el = $('ad'), btn = $('adBtn');
      let left = 5;
      btn.disabled = true;
      btn.textContent = `Continuer dans ${left} s`;
      el.hidden = false;
      const iv = setInterval(() => {
        left--;
        if (left > 0) {
          btn.textContent = `Continuer dans ${left} s`;
        } else {
          clearInterval(iv);
          btn.disabled = false;
          btn.textContent = 'Continuer';
        }
      }, 1000);
      btn.onclick = () => {
        el.hidden = true;
        resolve();
      };
    });
  },
};

// ---------- Sons (synthétisés, aucun fichier externe) ----------
let actx = null, master = null;
function audioInit() {
  if (actx) return;
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    master = actx.createGain();
    master.gain.value = 0.6;
    master.connect(actx.destination);
  } catch (e) { actx = null; }
}
function tone(f, dur, vol, type, slide) {
  if (!actx) return;
  const o = actx.createOscillator(), g = actx.createGain();
  const t = actx.currentTime;
  o.type = type || 'sine';
  o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g);
  g.connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}
function noise(dur, freq, vol, q) {
  if (!actx) return;
  const len = Math.floor(actx.sampleRate * dur);
  const buf = actx.createBuffer(1, len, actx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = actx.createBufferSource();
  src.buffer = buf;
  const f = actx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q || 0.8;
  const g = actx.createGain();
  const t = actx.currentTime;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f);
  f.connect(g);
  g.connect(master);
  src.start(t);
}
const sfx = {
  kick(p) { noise(0.08, 1200, 0.5 * (0.6 + p * 0.4), 1); tone(160, 0.12, 0.35, 'sine', 0.4); },
  post() { tone(900, 0.25, 0.2, 'triangle', 0.8); },
  save() { tone(140, 0.2, 0.5, 'sine', 0.5); noise(0.12, 500, 0.3); },
  blocked() { tone(220, 0.15, 0.35, 'triangle', 0.6); },
  goal() {
    noise(1.8, 900, 0.35, 0.6);
    tone(2400, 0.35, 0.25, 'triangle');
    setTimeout(() => tone(2000, 0.5, 0.25, 'triangle'), 400);
  },
};

// ---------- Entrées (souris et tactile) ----------
function toField(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
}

canvas.addEventListener('pointerdown', e => {
  audioInit();
  if (S.mode !== 'play') return;
  const p = toField(e);
  if (S.phase === 'aim' && !S.draw && dist(p, S.ball) < 70) {
    S.draw = { pts: [{ x: p.x, y: p.y }], len: 0, t0: performance.now() };
    canvas.setPointerCapture(e.pointerId);
  } else if (S.phase === 'flight' && S.ball.result === null && S.ball.t < 1.3) {
    S.ball.curling = true;
    S.ball.curlLastX = p.x;
    canvas.setPointerCapture(e.pointerId);
  }
});

canvas.addEventListener('pointermove', e => {
  if (S.mode !== 'play') return;
  const p = toField(e);
  if (S.draw) {
    const last = S.draw.pts[S.draw.pts.length - 1];
    const d = dist(p, last);
    if (d >= 3) {
      S.draw.len += d;
      S.draw.pts.push(p);
    }
  } else if (S.ball.curling) {
    const dx = p.x - S.ball.curlLastX;
    S.ball.curlLastX = p.x;
    S.ball.curlV = clamp(S.ball.curlV + dx * 14, -420, 420);
  }
});

function endPointer() {
  if (S.draw) launch();
  S.ball.curling = false;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

// ---------- Mise en page ----------
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = Math.floor(W * s) + 'px';
  canvas.style.height = Math.floor(H * s) + 'px';
  canvas.width = Math.round(W * s * dpr);
  canvas.height = Math.round(H * s * dpr);
}
window.addEventListener('resize', resize);

// ---------- Démarrage ----------
S.ball = newBall();
S.keeper = newKeeper();
S.stands = Array.from({ length: 240 }, () => ({
  x: rand(0, W), y: rand(2, 26), r: rand(1.5, 2.6),
  c: pick(['#e63946', '#f1faee', '#457b9d', '#ffd23f', '#2a9d8f', '#9b5de5']),
}));
resize();
updateHud();
showMenu();

let last = performance.now();
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
})();
