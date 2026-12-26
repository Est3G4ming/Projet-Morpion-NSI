/*
 * EFFET LIBRE — prototype 3D de coup franc sur mobile (Three.js).
 * Jeu original : tracez la trajectoire du ballon d'un seul geste sur le terrain,
 * glissez pendant la course pour donner un effet, ou activez le lob.
 *
 * Politique publicitaire :
 *   - aucune publicité à la fin d'un niveau réussi ;
 *   - aucune publicité pour recommencer le match (gratuit, illimité) ;
 *   - une publicité seulement pour « Recommencer le niveau » pendant un match.
 *
 * Unités : mètres. Axe X = largeur du terrain, Y = hauteur, Z = profondeur (but en z = 0).
 */
import * as THREE from 'three';

// ---------- Constantes du terrain ----------
const GOAL_HALF = 3.66;           // demi-largeur des buts (7,32 m)
const GOAL_H = 2.44;              // hauteur des buts
const GOAL_DEPTH = 2.0;           // profondeur du filet
const GOAL_Z = 0;                 // ligne de but
const SPOT = { x: 0, z: 20 };     // point du coup franc
const BR = 0.11;                  // rayon du ballon
const DEF_R = 0.42;               // rayon de collision d'un joueur
const WALL_Z = 10.85;             // mur à 9,15 m
const KEEPER_Z = 0.9;             // position du gardien devant la ligne
const KEEPER_REACH_X = 1.0;       // portée latérale des gants
const KEEPER_REACH_H = 2.2;       // portée verticale (saut compris)
const SHOTS = 3;

// keeper : vitesse du gardien (m/s) ; reaction : délai de réaction (s) ;
// error : marge d'erreur du plongeon (m) ; shot : vitesse de base du ballon (m/s) ;
// defs : joueurs du mur (amp/f/ph = mouvement latéral).
const LEVELS = [
  { name: 'Coup franc',  keeper: 4.2, reaction: 0.45, error: 0.0, shot: 24, defs: [] },
  { name: 'Le mur',      keeper: 4.8, reaction: 0.40, error: 0.25, shot: 25,
    defs: [{ x: -0.8 }, { x: 0 }, { x: 0.8 }] },
  { name: 'Gardien vif', keeper: 5.8, reaction: 0.30, error: 0.4, shot: 26,
    defs: [{ x: -2.2 }, { x: 2.2 }] },
  { name: 'Mur mouvant', keeper: 6.2, reaction: 0.25, error: 0.5, shot: 27,
    defs: [{ x: -2.0, amp: 1.1, f: 1.7, ph: 0 }, { x: 2.0, amp: 1.1, f: 1.7, ph: 0 }] },
  { name: 'Lucarne',     keeper: 7.2, reaction: 0.20, error: 0.7, shot: 28,
    defs: [{ x: -1.7 }, { x: 0, amp: 0.6, f: 2.1, ph: 1 }, { x: 1.7 }] },
];

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

// =====================================================================
// 1. RENDU : renderer, scène, lumières
// =====================================================================
const canvas = $('gl');
if (!canvas) throw new Error("canvas #gl introuvable (page HTML ancienne ?)");
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (err) {
  throw new Error('WebGL indisponible (' + (err && err.message ? err.message : err) + ')');
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = makeSkyTexture();
scene.fog = new THREE.Fog(0xbcd9ef, 110, 260);

const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 400);

scene.add(new THREE.HemisphereLight(0xcfe9ff, 0x2d6b2d, 0.9));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.0);
sun.position.set(-14, 34, 26);
sun.target.position.set(0, 0, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 120 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);
const fill = new THREE.DirectionalLight(0xbfd8ff, 0.35);
fill.position.set(18, 12, -6);
scene.add(fill);

// =====================================================================
// 2. DÉCOR : terrain, buts, tribunes, panneaux, projecteurs
// =====================================================================
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(600, 600),
  new THREE.MeshStandardMaterial({ color: 0x2b7a3d, roughness: 1 }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.03;
ground.receiveShadow = true;
scene.add(ground);

const pitch = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 40),
  new THREE.MeshStandardMaterial({ map: makePitchTexture(), roughness: 0.85 }),
);
pitch.rotation.x = -Math.PI / 2;
pitch.position.set(0, 0.005, 14);   // couvre x ∈ [-30,30], z ∈ [-6,34]
pitch.receiveShadow = true;
scene.add(pitch);

buildGoal();
buildStands();
buildAdBoard();
buildFloodlights();

// --- Ballon ---
const ballMesh = new THREE.Mesh(
  new THREE.SphereGeometry(BR, 32, 24),
  new THREE.MeshStandardMaterial({ map: makeBallTexture(), roughness: 0.35 }),
);
ballMesh.castShadow = true;
scene.add(ballMesh);

// --- Traînée (pool de sphères) ---
const TRAIL_N = 14;
const trailMeshes = Array.from({ length: TRAIL_N }, () => {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(BR * 0.7, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }),
  );
  scene.add(m);
  return m;
});

// --- Gardien et joueurs du mur ---
const keeperFig = makeFigure({ shirt: 0xffd23f, shorts: 0x1b2a3a, socks: 0x1b2a3a, gloves: true });
scene.add(keeperFig.group);
let defFigs = [];

// --- Particules (confettis, étincelles) ---
const particles = [];
const confettiGeo = new THREE.BoxGeometry(0.14, 0.04, 0.09);
const sparkGeo = new THREE.SphereGeometry(0.05, 6, 6);

function buildGoal() {
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.05 });
  const addBar = (geo, x, y, z, rx, ry, rz) => {
    const m = new THREE.Mesh(geo, white);
    m.position.set(x, y, z);
    m.rotation.set(rx || 0, ry || 0, rz || 0);
    m.castShadow = true;
    scene.add(m);
    return m;
  };
  const postGeo = new THREE.CylinderGeometry(0.06, 0.06, GOAL_H, 14);
  const barGeo = new THREE.CylinderGeometry(0.06, 0.06, GOAL_HALF * 2, 14);
  const depthGeo = new THREE.CylinderGeometry(0.04, 0.04, GOAL_DEPTH, 10);
  addBar(postGeo, -GOAL_HALF, GOAL_H / 2, 0);
  addBar(postGeo, GOAL_HALF, GOAL_H / 2, 0);
  addBar(barGeo, 0, GOAL_H, 0, 0, 0, Math.PI / 2);
  // Structure arrière
  addBar(depthGeo, -GOAL_HALF, 0.04, -GOAL_DEPTH / 2, Math.PI / 2, 0, 0);
  addBar(depthGeo, GOAL_HALF, 0.04, -GOAL_DEPTH / 2, Math.PI / 2, 0, 0);
  addBar(depthGeo, -GOAL_HALF, GOAL_H, -GOAL_DEPTH / 2, Math.PI / 2, 0, 0);
  addBar(depthGeo, GOAL_HALF, GOAL_H, -GOAL_DEPTH / 2, Math.PI / 2, 0, 0);
  addBar(barGeo, 0, GOAL_H, -GOAL_DEPTH, 0, 0, Math.PI / 2);
  addBar(barGeo, 0, 0.04, -GOAL_DEPTH, 0, 0, Math.PI / 2);

  // Filet (fond, côtés, toit)
  const netMat = () => new THREE.MeshBasicMaterial({
    map: makeNetTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false,
  });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_HALF * 2, GOAL_H), netMat());
  back.position.set(0, GOAL_H / 2, -GOAL_DEPTH);
  const sideL = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_DEPTH, GOAL_H), netMat());
  sideL.rotation.y = Math.PI / 2;
  sideL.position.set(-GOAL_HALF, GOAL_H / 2, -GOAL_DEPTH / 2);
  const sideR = sideL.clone();
  sideR.position.x = GOAL_HALF;
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_HALF * 2, GOAL_DEPTH), netMat());
  roof.rotation.x = Math.PI / 2;
  roof.position.set(0, GOAL_H, -GOAL_DEPTH / 2);
  scene.add(back, sideL, sideR, roof);
}

function buildStands() {
  const tierMat = new THREE.MeshStandardMaterial({ color: 0x33445c, roughness: 0.95 });
  const tierH = 0.9, tierD = 2.2;
  const crowdGeo = new THREE.BoxGeometry(0.22, 0.4, 0.22);
  const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const palette = [0xe63946, 0xf1faee, 0x457b9d, 0xffd23f, 0x2a9d8f, 0x9b5de5, 0xff7f50, 0x3a86ff];
  const crowdCount = 2600;
  const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdCount);
  const m = new THREE.Matrix4();
  const col = new THREE.Color();
  let idx = 0;
  const placeCrowd = (x0, x1, z0, z1, y) => {
    const n = Math.floor(crowdCount / 6);
    for (let k = 0; k < n && idx < crowdCount; k++, idx++) {
      m.makeTranslation(rand(x0, x1), y + 0.25, rand(z0, z1));
      crowd.setMatrixAt(idx, m);
      crowd.setColorAt(idx, col.set(pick(palette)));
    }
  };

  for (let i = 0; i < 6; i++) {
    const y = i * tierH + tierH / 2;
    // Tribune derrière les buts
    const back = new THREE.Mesh(new THREE.BoxGeometry(190, tierH, tierD), tierMat);
    const zb = -9 - i * tierD;
    back.position.set(0, y, zb);
    back.receiveShadow = true;
    scene.add(back);
    placeCrowd(-90, 90, zb - 0.6, zb + 0.6, i * tierH + tierH / 2 - 0.2);
    // Tribunes latérales
    for (const side of [-1, 1]) {
      const sd = new THREE.Mesh(new THREE.BoxGeometry(tierD, tierH, 46), tierMat);
      sd.position.set(side * (31 + i * tierD), y, 15);
      sd.receiveShadow = true;
      scene.add(sd);
      const xc = side * (31 + i * tierD);
      placeCrowd(xc - 0.6, xc + 0.6, -8, 38, i * tierH + tierH / 2 - 0.2);
    }
  }
  crowd.instanceMatrix.needsUpdate = true;
  crowd.instanceColor.needsUpdate = true;
  crowd.count = idx;
  scene.add(crowd);

  // Toit léger au-dessus de la tribune arrière
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(200, 0.4, 26),
    new THREE.MeshStandardMaterial({ color: 0x1d2a3c, roughness: 0.8 }),
  );
  roof.position.set(0, 7.5, -18);
  scene.add(roof);
}

function buildAdBoard() {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#0f1d30';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffd23f';
  g.font = '900 72px system-ui, sans-serif';
  g.textBaseline = 'middle';
  let x = 0;
  const label = 'EFFET LIBRE  ✦  COUP FRANC  ✦  ';
  while (x < c.width) {
    g.fillText(label, x, 66);
    x += g.measureText(label).width;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 0.9),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }),
  );
  board.position.set(0, 0.45, -6.3);
  board.receiveShadow = true;
  scene.add(board);
}

function buildFloodlights() {
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x9aa6b5, roughness: 0.5, metalness: 0.4 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff7e0, emissive: 0xfff1c4, emissiveIntensity: 2.2 });
  for (const [x, z] of [[-44, -20], [44, -20], [-44, 42], [44, 42]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 30, 10), poleMat);
    pole.position.set(x, 15, z);
    pole.castShadow = true;
    scene.add(pole);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(6, 1.4, 3), lampMat);
    lamp.position.set(x, 30, z);
    lamp.lookAt(0, 0, 10);
    scene.add(lamp);
  }
}

// --- Textures générées en canvas (aucun fichier externe) ---
function makeSkyTexture() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, '#5ea6e0');
  grd.addColorStop(0.6, '#bfe0f5');
  grd.addColorStop(1, '#f1f7fb');
  g.fillStyle = grd;
  g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePitchTexture() {
  const c = document.createElement('canvas');
  c.width = 1200; c.height = 800;          // 20 px par mètre, x ∈ [-30,30], z ∈ [-6,34]
  const g = c.getContext('2d');
  const P = 20;
  const X = x => (x + 30) * P;
  const Z = z => (z + 6) * P;
  // Tontes en bandes alternées
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#3d9b4a' : '#46ad55';
    g.fillRect(0, Z(-6 + i * 5), c.width, 5 * P);
  }
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 0.14 * P;
  g.strokeRect(X(-20.16), Z(0), 40.32 * P, 16.5 * P);     // surface de réparation
  g.strokeRect(X(-9.16), Z(0), 18.32 * P, 5.5 * P);       // petite surface
  g.beginPath();                                          // ligne de but
  g.moveTo(0, Z(0)); g.lineTo(c.width, Z(0));
  g.stroke();
  g.beginPath();                                          // point de penalty
  g.arc(X(0), Z(11), 0.25 * P, 0, Math.PI * 2);
  g.fillStyle = '#ffffff';
  g.fill();
  const a1 = Math.atan2(5.5, Math.sqrt(9.15 * 9.15 - 5.5 * 5.5));
  g.beginPath();                                          // arc de la surface
  g.arc(X(0), Z(11), 9.15 * P, a1, Math.PI - a1);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function makeNetTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 2.5;
  g.beginPath();
  for (let i = 0; i <= 64; i += 16) {
    g.moveTo(i, 0); g.lineTo(i, 64);
    g.moveTo(0, i); g.lineTo(64, i);
  }
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBallTexture() {
  // Projection équirectangulaire : motif de pastilles sombres sur fond blanc
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#f4f4f4';
  g.fillRect(0, 0, c.width, c.height);
  const spots = [];
  for (let k = 0; k < 6; k++) spots.push([k * 60, 0]);
  for (let k = 0; k < 3; k++) spots.push([30 + k * 120, 40], [90 + k * 120, -40]);
  g.fillStyle = '#1b1d24';
  for (const [lon, lat] of spots) {
    const cx = (lon + 180) / 360 * c.width;
    const cy = (90 - lat) / 180 * c.height;
    g.beginPath();
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + k * Math.PI * 2 / 5;
      const r = 42;
      const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
      k ? g.lineTo(px, py) : g.moveTo(px, py);
    }
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// --- Joueurs modélisés en primitives ---
function makeFigure(o) {
  const group = new THREE.Group();   // position au sol
  const root = new THREE.Group();    // rotation (inclinaison, plongeon)
  group.add(root);
  const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 });
  const shirt = mat(o.shirt), shorts = mat(o.shorts), socks = mat(o.socks);
  const skin = mat(0xf0c39a), hair = mat(0x2b1d14);
  const glove = mat(0xff4d5a);
  const add = (geo, m, x, y, z) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    root.add(mesh);
    return mesh;
  };
  add(new THREE.CapsuleGeometry(0.09, 0.55, 4, 10), socks, -0.12, 0.42, 0);   // jambes
  add(new THREE.CapsuleGeometry(0.09, 0.55, 4, 10), socks, 0.12, 0.42, 0);
  add(new THREE.BoxGeometry(0.5, 0.22, 0.3), shorts, 0, 0.92, 0);            // short
  add(new THREE.CapsuleGeometry(0.19, 0.42, 6, 12), shirt, 0, 1.2, 0);       // torse
  add(new THREE.SphereGeometry(0.13, 16, 12), skin, 0, 1.8, 0);              // tête
  const h = add(new THREE.SphereGeometry(0.135, 16, 10), hair, 0, 1.86, -0.02);
  h.scale.set(1, 0.55, 1);
  const arm = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.3, 1.45, 0);
    root.add(pivot);
    const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.42, 4, 8), shirt);
    a.position.y = -0.27;
    a.castShadow = true;
    pivot.add(a);
    if (o.gloves) {
      const g = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), glove);
      g.position.y = -0.55;
      pivot.add(g);
    }
    return pivot;
  };
  const armL = arm(-1), armR = arm(1);
  armL.rotation.z = -0.25;
  armR.rotation.z = 0.25;
  return { group, root, armL, armR };
}

// =====================================================================
// 3. ÉTAT DU JEU
// =====================================================================
const AIM_POS = new THREE.Vector3(0, 4.3, 27);
const AIM_LOOK = new THREE.Vector3(0, 0.5, 12);

const S = {
  gen: 0,
  mode: 'menu',          // 'menu' | 'play'
  levelIdx: 0,
  shots: SHOTS,
  passed: [],
  phase: 'aim',          // 'aim' | 'flight' | 'over'
  time: 0,
  ball: null,
  keeper: null,
  draw: null,            // tracé en cours
  banner: null,
  flash: 0,
  lob: false,
  camPos: AIM_POS.clone(),
  camLook: AIM_LOOK.clone(),
};

function newBall() {
  return {
    x: SPOT.x, z: SPOT.z, h: BR, prevZ: SPOT.z,
    offX: 0, curlV: 0,
    guide: null, idx: 0, s: 0, speed: 0, t: 0, lob: false,
    result: null, resultT: 0, done: false,
    vx: 0, vz: 0, vh: 0,
    curling: false, curlLastX: 0,
    trail: [], trailT: 0,
  };
}
function newKeeper() {
  return { x: 0, vx: 0, target: 0, bias: 0, lean: 0, up: 0 };
}
function resetBall() {
  S.ball = newBall();
  S.draw = null;
  S.phase = 'aim';
  S.keeper.target = 0;
}

// ---------- Trajectoire : lissage et rééchantillonnage (plan x/z) ----------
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
    if (dd >= 0.1) pts.push({ x: sm[i].x, y: sm[i].y, d: a.d + dd });
  }
  const last = pts[pts.length - 1];
  const endDist = Math.hypot(sm[n - 1].x - last.x, sm[n - 1].y - last.y);
  if (endDist > 0.01) pts.push({ x: sm[n - 1].x, y: sm[n - 1].y, d: last.d + endDist });

  const len = pts[pts.length - 1].d;
  if (len < 0.5) return null;
  const e = pts[pts.length - 1];
  const b = pts[Math.max(0, pts.length - 5)];
  const dx = e.x - b.x, dy = e.y - b.y;
  const dl = Math.hypot(dx, dy) || 1;
  return { pts, len, dir: { x: dx / dl, y: dy / dl } };
}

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

function defPositions() {
  return LEVELS[S.levelIdx].defs.map(d => ({
    x: d.amp ? d.x + d.amp * Math.sin(d.f * S.time + (d.ph || 0)) : d.x,
    z: WALL_Z,
  }));
}

// ---------- Lancement du tir ----------
function launch() {
  const d = S.draw;
  S.draw = null;
  if (!d || d.world.length < 2 || d.slen < 30) return;    // geste trop court
  const dur = Math.max(80, performance.now() - d.t0);
  const avg = d.slen / dur;                               // px/ms : vitesse du geste
  const power = clamp((avg - 0.25) / 1.1, 0, 1);
  const raw = [{ x: SPOT.x, y: SPOT.z }].concat(d.world.map(p => ({ x: p.x, y: p.z })));
  const g = buildGuide(raw);
  if (!g) return;

  const lv = LEVELS[S.levelIdx];
  const b = S.ball;
  b.guide = g;
  b.idx = 0; b.s = 0; b.t = 0;
  b.lob = S.lob;
  b.speed = lv.shot * (0.8 + 0.45 * power);
  S.keeper.bias = rand(-lv.error, lv.error);
  S.shots--;
  S.phase = 'flight';
  updateHud();
  sfx.kick(power);
}

// Hauteur du ballon en fonction de la progression vers le but (0 = pied, 1 = ligne)
function heightAt(b) {
  const p = clamp((SPOT.z - b.z) / (SPOT.z - GOAL_Z), 0, 1.3);
  const h = b.lob ? (8.6 * p - 6.9 * p * p) : 0.6 * p * (1 - p);
  return Math.max(BR, BR + h);
}

// ---------- Résultat du tir ----------
function setResult(r) {
  const b = S.ball;
  b.result = r;
  b.resultT = 0;
  if (r === 'goal') {
    sfx.goal();
    S.flash = 1;
    spawnConfetti();
    banner({ big: 'BUT !', color: '#ffd23f', dur: 1.7 });
  } else if (r === 'saved') {
    sfx.save();
    spawnSparks(b.x, b.h, b.z, 18);
    b.vx = rand(-1, 1); b.vz = 3; b.vh = 3;
    banner({ big: 'Arrêt !', color: '#ffffff', dur: 1.0 });
  } else if (r === 'blocked') {
    sfx.blocked();
    b.vx = rand(-1.5, 1.5); b.vz = 3; b.vh = 1.5;
    banner({ big: 'Dans le mur !', color: '#ffb0a0', dur: 1.0 });
  } else if (r === 'over') {
    sfx.post();
    banner({ big: 'Au-dessus !', color: '#ffe38a', dur: 1.0 });
  } else if (r === 'wide') {
    sfx.post();
    banner({ big: 'À côté !', color: '#ffe38a', dur: 1.0 });
  }
}

function updateBall(dt) {
  const b = S.ball;
  b.t += dt;

  if (b.result === null) {
    b.s += b.speed * dt;
    b.curlV *= Math.exp(-dt * 1.4);
    b.offX = clamp(b.offX + b.curlV * dt, -2.0, 2.0);
    const p = guideAt(b);
    const nx = p.x + b.offX, nz = p.y;
    if (dt > 0) {
      b.vx += ((nx - b.x) / dt - b.vx) * 0.35;
      b.vz += ((nz - b.z) / dt - b.vz) * 0.35;
    }
    b.prevZ = b.z;
    b.x = nx; b.z = nz;
    b.h = heightAt(b);

    // Collision avec le mur (le ballon passe par-dessus s'il est assez haut)
    for (const d of defPositions()) {
      if (Math.hypot(b.x - d.x, b.z - d.z) < DEF_R + BR && b.h < 1.85) {
        setResult('blocked');
        break;
      }
    }
    // Franchissement de la ligne de but
    if (b.result === null && b.prevZ > GOAL_Z && b.z <= GOAL_Z) {
      if (Math.abs(b.x) > GOAL_HALF) setResult('wide');
      else if (b.h > GOAL_H) setResult('over');
      else if (Math.abs(b.x - S.keeper.x) < KEEPER_REACH_X && b.h < KEEPER_REACH_H) setResult('saved');
      else setResult('goal');
    }
    if (b.result === null && (Math.abs(b.x) > 45 || b.z > 42 || b.z < -8 || b.t > 6)) setResult('wide');

    b.trailT += dt;
    if (b.trailT > 0.03) {
      b.trailT = 0;
      b.trail.push({ x: b.x, h: b.h, z: b.z });
      if (b.trail.length > TRAIL_N) b.trail.shift();
    }
  } else {
    // Après l'impact : inertie, rebond, filet
    b.resultT += dt;
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    const k = b.result === 'goal' ? 12 : 3.5;
    b.vx *= Math.exp(-dt * k);
    b.vz *= Math.exp(-dt * k);
    if (b.result === 'goal') {
      if (b.z < -GOAL_DEPTH + 0.2) { b.z = -GOAL_DEPTH + 0.2; b.vz = 0; }
    }
    b.vh -= 9.8 * dt;
    b.h += b.vh * dt;
    if (b.h < BR) {
      b.h = BR;
      b.vh = b.vh < -1 ? -b.vh * 0.4 : 0;
    }
    if (b.result === 'goal' && b.z > GOAL_Z - 0.2) { /* reste dans le filet */ }
  }

  const wait = b.result === 'goal' ? 1.5 : 1.0;
  if (b.result !== null && !b.done && b.resultT >= wait) {
    b.done = true;
    finishShot();
  }
}

function updateKeeper(dt) {
  const k = S.keeper, b = S.ball, lv = LEVELS[S.levelIdx];
  if (b.result === null && b.t >= lv.reaction && b.vz < -1) {
    // Anticipation du point d'arrivée sur la ligne de but
    const tg = (b.z - KEEPER_Z) / (-b.vz);
    const px = b.x + b.vx * tg;
    k.target = clamp(px + k.bias, -GOAL_HALF + 0.4, GOAL_HALF - 0.4);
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
  if (S.ball.result === 'goal') {
    S.passed[S.levelIdx] = true;
    S.phase = 'over';
    updateHud();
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

// =====================================================================
// 4. BOUCLE : mise à jour, synchronisation 3D, caméra
// =====================================================================
function update(dt) {
  S.time += dt;
  if (S.flash > 0) S.flash = Math.max(0, S.flash - dt * 1.5);
  if (S.banner) {
    S.banner.t += dt;
    if (S.banner.t >= S.banner.dur) S.banner = null;
  }
  updateParticles(dt);

  if (S.mode === 'play') {
    if (S.phase === 'flight') {
      updateBall(dt);
      updateKeeper(dt);
    } else {
      S.keeper.target = 0;
      moveKeeper(S.keeper, dt, LEVELS[S.levelIdx].keeper * 0.8);
    }
    const hint = $('hint');
    let t = '';
    if (S.phase === 'aim') t = S.lob ? 'Glissez depuis le ballon : tir en lob' : 'Glissez depuis le ballon pour tracer le tir';
    else if (S.phase === 'flight' && S.ball.result === null && S.ball.t < 1.3) t = 'Glissez à gauche ou à droite : effet !';
    if (hint.textContent !== t) hint.textContent = t;
  }

  syncScene(dt);
  updateCamera(dt);
}

function syncScene(dt) {
  const b = S.ball, k = S.keeper;
  const play = S.mode === 'play';
  ballMesh.visible = play;
  keeperFig.group.visible = play;
  for (const f of defFigs) f.group.visible = play;

  ballMesh.position.set(b.x, b.h, b.z);
  // Roulement : rotation autour de l'axe perpendiculaire à la vitesse
  const sp = Math.hypot(b.vx, b.vz);
  if (sp > 0.01 && dt > 0) {
    const axis = new THREE.Vector3(-b.vz, 0, b.vx).normalize();
    ballMesh.rotateOnWorldAxis(axis, (sp * dt) / BR);
  }

  // Traînée
  for (let i = 0; i < TRAIL_N; i++) {
    const m = trailMeshes[i];
    const pt = b.trail[i];
    if (pt && play && b.result === null) {
      const f = (i + 1) / TRAIL_N;
      m.position.set(pt.x, pt.h, pt.z);
      m.material.opacity = f * 0.35;
      const curl = b.curlV;
      m.material.color.set(curl > 0.5 ? 0xffa03c : curl < -0.5 ? 0x50dcff : 0xffffff);
      m.scale.setScalar(0.6 + f * 0.6);
      m.visible = true;
    } else {
      m.visible = false;
    }
  }

  // Gardien : déplacement, inclinaison et bras levés pour le plongeon
  keeperFig.group.position.set(k.x, 0, KEEPER_Z);
  const targetLean = clamp(k.vx / 7, -1, 1) * 0.9;
  k.lean += (targetLean - k.lean) * Math.min(1, dt * 8);
  const targetUp = Math.abs(k.vx) > 2.5 ? 1 : 0;
  k.up += (targetUp - k.up) * Math.min(1, dt * 6);
  keeperFig.root.rotation.z = -k.lean;
  keeperFig.armL.rotation.z = -0.25 - k.up * 1.9;
  keeperFig.armR.rotation.z = 0.25 + k.up * 1.9;
  keeperFig.group.position.y = 0;

  // Joueurs du mur
  const pos = defPositions();
  pos.forEach((p, i) => {
    const f = defFigs[i];
    if (!f) return;
    f.group.position.set(p.x, 0, p.z);
    f.group.rotation.y = Math.PI;   // face au tireur (z négatif -> on regarde vers le but)
    f.root.rotation.z = 0;
  });

  // Particules : leur mesh suit la liste
  for (const p of particles) p.mesh.position.set(p.x, p.y, p.z);
}

function updateCamera(dt) {
  let pos, look, speed;
  if (S.phase === 'aim') {
    pos = AIM_POS; look = AIM_LOOK; speed = 6;
  } else {
    const b = S.ball;
    pos = new THREE.Vector3(b.x * 0.5, 3.1, b.z + 9);
    look = new THREE.Vector3(b.x * 0.4, 1.0, b.z - 7);
    speed = 3.5;
  }
  const a = 1 - Math.exp(-dt * speed);
  S.camPos.lerp(pos, a);
  S.camLook.lerp(look, a);
  camera.position.copy(S.camPos);
  camera.lookAt(S.camLook);
}

// =====================================================================
// 5. PARTICULES
// =====================================================================
function spawnConfetti() {
  const cols = [0xffd23f, 0xff5a5f, 0x4dd0ff, 0xffffff, 0x7bed9f];
  for (let i = 0; i < 110; i++) {
    const mesh = new THREE.Mesh(confettiGeo, new THREE.MeshStandardMaterial({ color: pick(cols), roughness: 0.5 }));
    mesh.castShadow = false;
    scene.add(mesh);
    particles.push({
      mesh, x: rand(-2, 2), y: rand(1.5, 2.5), z: rand(-1.5, 0.5),
      vx: rand(-2.5, 2.5), vy: rand(2, 7), vz: rand(-1, 2.5), g: 9, life: rand(1.6, 2.6), max: 2.6,
      spin: rand(-8, 8),
    });
  }
}
function spawnSparks(x, y, z, n) {
  for (let i = 0; i < n; i++) {
    const mesh = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    scene.add(mesh);
    const a = rand(0, Math.PI * 2), v = rand(1.5, 4);
    particles.push({
      mesh, x, y, z, vx: Math.cos(a) * v, vy: rand(1, 4), vz: Math.sin(a) * v,
      g: 9, life: rand(0.4, 0.8), max: 0.8,
    });
  }
}
function updateParticles(dt) {
  for (const p of particles) {
    p.life -= dt;
    p.vy -= p.g * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.y < 0.02) { p.y = 0.02; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; }
    if (p.spin) p.mesh.rotation.y += p.spin * dt;
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    if (particles[i].life <= 0) {
      const m = particles[i].mesh;
      scene.remove(m);
      if (m.material) m.material.dispose();
      particles.splice(i, 1);
    }
  }
}

// =====================================================================
// 6. OVERLAY 2D : tracé du joueur et trajectoire projetée
// =====================================================================
const fx = $('fx');
const fxCtx = fx.getContext('2d');
const tmpV = new THREE.Vector3();
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitPt = new THREE.Vector3();

function toScreen(x, y, z) {
  tmpV.set(x, y, z).project(camera);
  return { x: (tmpV.x + 1) / 2 * window.innerWidth, y: (1 - tmpV.y) / 2 * window.innerHeight };
}
function screenToGround(px, py) {
  ndc.set(px / window.innerWidth * 2 - 1, -(py / window.innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.ray.intersectPlane(groundPlane, hitPt) ? { x: hitPt.x, z: hitPt.z } : null;
}

function drawOverlay() {
  fxCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  if (S.mode !== 'play') return;
  const b = S.ball;
  if (S.draw && S.draw.screen.length > 1) {
    const pts = S.draw.screen;
    fxCtx.save();
    fxCtx.lineCap = 'round';
    fxCtx.lineJoin = 'round';
    fxCtx.shadowColor = 'rgba(255,255,255,0.8)';
    fxCtx.shadowBlur = 12;
    fxCtx.strokeStyle = 'rgba(255,255,255,0.95)';
    fxCtx.lineWidth = 4;
    fxCtx.setLineDash([12, 7]);
    fxCtx.beginPath();
    pts.forEach((p, i) => (i ? fxCtx.lineTo(p.x, p.y) : fxCtx.moveTo(p.x, p.y)));
    fxCtx.stroke();
    fxCtx.setLineDash([]);
    const e = pts[pts.length - 1], q = pts[Math.max(0, pts.length - 5)];
    const a = Math.atan2(e.y - q.y, e.x - q.x);
    fxCtx.fillStyle = '#ffffff';
    fxCtx.beginPath();
    fxCtx.moveTo(e.x + Math.cos(a) * 12, e.y + Math.sin(a) * 12);
    fxCtx.lineTo(e.x + Math.cos(a + 2.5) * 10, e.y + Math.sin(a + 2.5) * 10);
    fxCtx.lineTo(e.x + Math.cos(a - 2.5) * 10, e.y + Math.sin(a - 2.5) * 10);
    fxCtx.fill();
    fxCtx.restore();
  } else if (S.phase === 'aim') {
    const c = toScreen(b.x, BR, b.z);
    const pulse = Math.sin(S.time * 4) * 4;
    fxCtx.strokeStyle = 'rgba(255,255,255,0.8)';
    fxCtx.lineWidth = 3;
    fxCtx.beginPath();
    fxCtx.arc(c.x, c.y, 34 + pulse, 0, Math.PI * 2);
    fxCtx.stroke();
  }
  if (S.phase === 'flight' && b.guide && b.result === null) {
    fxCtx.save();
    fxCtx.strokeStyle = 'rgba(255,255,255,0.3)';
    fxCtx.lineWidth = 2;
    fxCtx.setLineDash([4, 8]);
    fxCtx.beginPath();
    b.guide.pts.forEach((p, i) => {
      const s = toScreen(p.x + b.offX * 0, 0.02, p.y);
      i ? fxCtx.lineTo(s.x, s.y) : fxCtx.moveTo(s.x, s.y);
    });
    fxCtx.stroke();
    fxCtx.restore();
  }
}

// =====================================================================
// 7. BANNIÈRES, HUD, MENUS, PUBLICITÉ, SONS
// =====================================================================
const bannerEl = document.createElement('div');
bannerEl.id = 'banner';
document.body.appendChild(bannerEl);
bannerEl.style.cssText = 'position:fixed;left:0;right:0;top:40%;text-align:center;pointer-events:none;z-index:4;font-weight:900;text-shadow:0 3px 10px rgba(0,0,0,.6);display:none';

function banner(opts) {
  S.banner = { big: opts.big, small: opts.small || '', color: opts.color || '#fff', dur: opts.dur || 1.2, t: 0 };
}

function renderBanner() {
  const b = S.banner;
  if (!b) { bannerEl.style.display = 'none'; return; }
  const k = b.t / b.dur;
  const a = k < 0.15 ? k / 0.15 : k > 0.8 ? (1 - k) / 0.2 : 1;
  const sc = 0.85 + 0.15 * Math.min(1, k / 0.15);
  bannerEl.style.display = 'block';
  bannerEl.style.opacity = String(clamp(a, 0, 1));
  bannerEl.style.transform = `scale(${sc})`;
  const small = b.small ? `<div style="font-size:15px;letter-spacing:2px;opacity:.85;margin-bottom:4px">${b.small.toUpperCase()}</div>` : '';
  bannerEl.innerHTML = `${small}<div style="font-size:44px;color:${b.color}">${b.big}</div>`;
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
  $('lobBtn').hidden = true;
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
    'Pendant la course, glissez à gauche ou à droite pour donner un effet. ' +
    'Le bouton Lob envoie le ballon en hauteur, au-dessus du mur. ' +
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
  $('lobBtn').hidden = false;
  startLevel(0);
}

function startLevel(i) {
  S.gen++;
  S.levelIdx = i;
  S.shots = SHOTS;
  S.keeper = newKeeper();
  setupDefenders(LEVELS[i].defs.length);
  S.camPos.copy(AIM_POS);
  S.camLook.copy(AIM_LOOK);
  resetBall();
  updateHud();
  banner({ big: LEVELS[i].name, small: `Niveau ${i + 1} / ${LEVELS.length}`, color: '#ffffff', dur: 1.8 });
}

function setupDefenders(n) {
  for (const f of defFigs) scene.remove(f.group);
  defFigs = [];
  for (let i = 0; i < n; i++) {
    const f = makeFigure({ shirt: 0x2a63d6, shorts: 0xffffff, socks: 0x2a63d6 });
    f.group.traverse(o => { if (o.isMesh) o.castShadow = true; });
    scene.add(f.group);
    defFigs.push(f);
  }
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

// Publicité : UNIQUEMENT pour recommencer un niveau pendant le match.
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

// Sons synthétisés (aucun fichier externe)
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

// =====================================================================
// 8. ENTRÉES (souris et tactile)
// =====================================================================
function screenPos(e) { return { sx: e.clientX, sy: e.clientY }; }

canvas.addEventListener('pointerdown', e => {
  audioInit();
  if (S.mode !== 'play') return;
  const { sx, sy } = screenPos(e);
  const b = S.ball;
  if (S.phase === 'aim' && !S.draw) {
    const c = toScreen(b.x, BR, b.z);
    if (Math.hypot(c.x - sx, c.y - sy) < 90) {
      S.draw = { world: [], screen: [{ x: sx, y: sy }], slen: 0, len: 0, t0: performance.now(), lastW: null, lastS: { x: sx, y: sy } };
      canvas.setPointerCapture(e.pointerId);
    }
  } else if (S.phase === 'flight' && b.result === null && b.t < 1.3) {
    b.curling = true;
    b.curlLastX = sx;
    canvas.setPointerCapture(e.pointerId);
  }
});

canvas.addEventListener('pointermove', e => {
  if (S.mode !== 'play') return;
  const { sx, sy } = screenPos(e);
  if (S.draw) {
    const d = S.draw;
    const ds = Math.hypot(sx - d.lastS.x, sy - d.lastS.y);
    if (ds >= 4) {
      d.slen += ds;
      d.lastS = { x: sx, y: sy };
      d.screen.push({ x: sx, y: sy });
    }
    const w = screenToGround(sx, sy);
    if (w) {
      const last = d.lastW || { x: SPOT.x, z: SPOT.z };
      const dw = Math.hypot(w.x - last.x, w.z - last.z);
      if (dw >= 0.12) {
        d.len += dw;
        d.world.push(w);
        d.lastW = w;
      }
    }
  } else if (S.ball.curling) {
    const b = S.ball;
    const dx = sx - b.curlLastX;
    b.curlLastX = sx;
    b.curlV = clamp(b.curlV + dx * 0.04, -6, 6);
  }
});

function endPointer() {
  if (S.draw) launch();
  S.ball.curling = false;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

$('lobBtn').addEventListener('click', e => {
  e.stopPropagation();
  S.lob = !S.lob;
  $('lobBtn').textContent = `Lob : ${S.lob ? 'oui' : 'non'}`;
  $('lobBtn').classList.toggle('on', S.lob);
});

// =====================================================================
// 9. MISE EN PAGE ET BOUCLE PRINCIPALE
// =====================================================================
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  fx.width = Math.round(w * dpr);
  fx.height = Math.round(h * dpr);
  fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);

S.ball = newBall();
S.keeper = newKeeper();
resize();
camera.position.copy(AIM_POS);
camera.lookAt(AIM_LOOK);
updateHud();
showMenu();
const bootEl = $('boot');
if (bootEl) bootEl.hidden = true;

let last = performance.now();
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now;
  update(dt);
  renderer.render(scene, camera);
  drawOverlay();
  renderBanner();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
