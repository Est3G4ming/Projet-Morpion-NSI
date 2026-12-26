/*
 * EFFET LIBRE — coup franc 3D (Three.js), vue à la troisième personne.
 * Jeu original : personnages, ballon, terrain, niveaux et sons créés pour ce projet.
 *
 * Règles de tir :
 *   - on trace la trajectoire au doigt, directement sur le terrain ;
 *   - la vitesse du ballon = la vitesse du doigt sur le terrain (SPEED_FACTOR) ;
 *   - la courbe du tracé donne l'effet (ça peut partir à droite puis revenir à gauche) ;
 *   - un coup de poignet vers le haut en fin de geste donne un tir en l'air (lob).
 *
 * Politique publicitaire :
 *   - aucune publicité à la fin d'un niveau réussi ;
 *   - aucune publicité pour recommencer le match (gratuit, illimité) ;
 *   - une publicité seulement pour « Recommencer le niveau » pendant un match.
 *
 * Unités : mètres. X = largeur, Y = hauteur, Z = longueur du terrain.
 * Le but attaqué est en z = 0 ; le tireur se tient face au but (vers -z).
 */
import * as THREE from 'three';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

// ---------- Dimensions réglementaires (terrain de 105 x 68 m) ----------
const PITCH_HX = 34;              // demi-largeur (68 m)
const PITCH_LEN = 105;            // longueur
const GOAL_HALF = 3.66;           // buts de 7,32 m de large
const GOAL_H = 2.44;              // et 2,44 m de haut
const NET_DEPTH = 2.2;            // profondeur du filet
const GOAL_Z = 0;
const SPOT = { x: 0, z: 20 };     // coup franc à 20 m
const BR = 0.11;                  // ballon de taille 5 : rayon ≈ 11 cm
const WALL_Z = SPOT.z - 9.15;     // mur à 9,15 m du ballon
const WALL_GAP = 0.8;             // écart entre deux joueurs du mur
const PLAYER_R = 0.28;            // rayon de collision d'un joueur
const KEEPER_Z = 0.7;             // gardien sur sa ligne
const KEEPER_REACH_X = 0.95;      // gants debout
const KEEPER_DIVE_X = 1.7;        // portée en plongeon
const KEEPER_REACH_H = 2.3;       // main tendue
const KEEPER_JUMP_H = 2.85;       // saut
const SHOTS = 3;

// Réglage de la vitesse : 1 = le ballon va à la vitesse réelle du doigt sur le terrain.
const SPEED_FACTOR = 1.0;
const DRAG = 0.16;                // décroissance de la vitesse du ballon (1/s)
const MIN_SPEED = 5;              // m/s
const MAX_SPEED = 120;            // m/s

// keeper : vitesse du gardien (m/s) ; reaction : délai de réaction (s) ;
// error : marge d'erreur (m) ; wall : nombre de joueurs dans le mur ; moving : mur qui bouge.
const LEVELS = [
  { name: 'Coup franc',  wall: 0, keeper: 4.6, reaction: 0.45, error: 0.0 },
  { name: 'Le mur',      wall: 3, keeper: 5.2, reaction: 0.40, error: 0.2 },
  { name: 'Gardien vif', wall: 4, keeper: 6.2, reaction: 0.32, error: 0.35 },
  { name: 'Mur mouvant', wall: 4, moving: true, keeper: 6.8, reaction: 0.26, error: 0.45 },
  { name: 'Lucarne',     wall: 5, moving: true, keeper: 7.8, reaction: 0.20, error: 0.6 },
];

// =====================================================================
// 1. RENDU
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
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.background = makeSkyTexture();
scene.fog = new THREE.Fog(0xbcd9ef, 150, 330);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);

scene.add(new THREE.HemisphereLight(0xdcefff, 0x2f6d33, 0.85));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.1);
sun.position.set(-18, 40, 30);
sun.target.position.set(0, 0, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 60, bottom: -60, near: 1, far: 150 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);
const fill = new THREE.DirectionalLight(0xbfd8ff, 0.4);
fill.position.set(20, 14, -10);
scene.add(fill);

// =====================================================================
// 2. TERRAIN, BUTS, STADE
// =====================================================================
const pitchTex = makePitchTexture();
const pitchMat = new THREE.MeshStandardMaterial({ map: pitchTex, roughness: 0.9 });
const pitch = new THREE.Mesh(new THREE.PlaneGeometry(80, 121), pitchMat);
pitch.rotation.x = -Math.PI / 2;
pitch.position.set(0, 0.004, 52.5);          // x ∈ [-40,40], z ∈ [-8,113]
pitch.receiveShadow = true;
scene.add(pitch);

const outside = new THREE.Mesh(
  new THREE.PlaneGeometry(900, 900),
  new THREE.MeshStandardMaterial({ color: 0x2f6f3a, roughness: 1 }),
);
outside.rotation.x = -Math.PI / 2;
outside.receiveShadow = true;
scene.add(outside);

const grassU = { uTime: { value: 0 } };
buildGoal(GOAL_Z);
buildStadium();
buildBoards();
buildFloodlights();
buildGrass();

// =====================================================================
// 2b. GAZON : sol procédural (pas de limite de résolution) + brins 3D près de la caméra
// =====================================================================
const GRASS_GLSL_COMMON = `
  float gHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float gNoise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = gHash(i), b = gHash(i + vec2(1.0, 0.0));
    float c = gHash(i + vec2(0.0, 1.0)), d = gHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float gFbm(vec2 p){
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * gNoise(p); p *= 2.03; a *= 0.5; }
    return v;
  }
`;

function buildGrass() {
  // 1) Terrain : couleur de gazon à plusieurs échelles (taches, touffes, brins), antialiasé.
  pitchMat.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec2 vGrassXZ;\n' + sh.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n  vGrassXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = 'varying vec2 vGrassXZ;\n' + GRASS_GLSL_COMMON + sh.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      float patch = gFbm(vGrassXZ * 0.35);
      float tuft  = gNoise(vGrassXZ * 9.0);
      float blade = gNoise(vGrassXZ * 60.0);
      float fine  = gNoise(vGrassXZ * 240.0);
      // Fondu anti-aliasing : les détails trop petits pour l'écran ne scintillent pas
      float px = length(fwidth(vGrassXZ)) * 240.0;
      float fineFade = 1.0 - smoothstep(0.25, 0.9, px);
      vec3 hueA = vec3(0.20, 0.42, 0.13), hueB = vec3(0.30, 0.52, 0.18);
      vec3 base = mix(hueA, hueB, patch);
      float detail = 0.82 + 0.14 * tuft + 0.08 * blade + 0.06 * (fine - 0.5) * fineFade;
      diffuseColor.rgb *= base * detail / max(0.001, dot(base, vec3(0.333)));
      diffuseColor.rgb *= mix(vec3(0.9), vec3(1.0), patch);`);
  };
  pitchMat.roughness = 0.85;

  // 2) Brins 3D : lamelles effilées, plus denses près du tireur, animées par le vent.
  const BLADES = 26000;
  const bladeGeo = new THREE.BufferGeometry();
  const segs = 3;
  const verts = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const w = 0.0016 * (1 - t * 0.9);      // largeur effilée (1,6 mm à la base)
    verts.push(-w, t * 0.05, 0, w, t * 0.05, 0);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  bladeGeo.setIndex(idx);
  const bladeMat = new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide });
  bladeMat.onBeforeCompile = sh => {
    sh.uniforms.uTime = grassU.uTime;
    sh.vertexShader = 'uniform float uTime;\nvarying float vBlade;\n' + GRASS_GLSL_COMMON + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vBlade = position.y / 0.05;
      float wx = instanceMatrix[3].x, wz = instanceMatrix[3].z;
      float gust = gFbm(vec2(wx, wz) * 0.15 + uTime * 0.35);
      float sway = (gust - 0.4) * 0.5 + 0.12 * sin(uTime * 2.3 + wx * 1.7 + wz * 1.3);
      transformed.x += vBlade * vBlade * sway * 0.03;
      transformed.z += vBlade * vBlade * sway * 0.012;`);
    sh.fragmentShader = 'varying float vBlade;\n' + sh.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      diffuseColor.rgb *= mix(vec3(0.10, 0.26, 0.07), vec3(0.42, 0.74, 0.22), vBlade);`);
  };
  const blades = new THREE.InstancedMesh(bladeGeo, bladeMat, BLADES);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), e = new THREE.Euler();
  for (let i = 0; i < BLADES; i++) {
    // Densité plus forte dans la zone de jeu autour du tireur
    const x = rand(-14, 14), z = rand(-2, 30);
    e.set(rand(-0.35, 0.35), rand(0, Math.PI * 2), rand(-0.35, 0.35));
    q.setFromEuler(e);
    const h = rand(0.7, 1.35);
    sc.set(rand(0.8, 1.2), h, 1);
    m.compose(new THREE.Vector3(x, 0, z), q, sc);
    blades.setMatrixAt(i, m);
  }
  blades.instanceMatrix.needsUpdate = true;
  blades.frustumCulled = false;
  scene.add(blades);
}

// =====================================================================
// 3. BALLON (vrai motif : pentagones noirs sur fond blanc)
// =====================================================================
const ballMesh = new THREE.Mesh(makeBallGeometry(), new THREE.MeshStandardMaterial({
  vertexColors: true, roughness: 0.38, metalness: 0.0,
}));
ballMesh.castShadow = true;
scene.add(ballMesh);

function makeBallGeometry() {
  const geo = new THREE.SphereGeometry(BR, 64, 48);
  const pos = geo.attributes.position, n = pos.count;
  // Centres des 12 pentagones = directions des sommets d'un icosaèdre
  const phi = (1 + Math.sqrt(5)) / 2;
  const dirs = [];
  for (const a of [-1, 1]) for (const b of [-phi, phi]) {
    dirs.push([0, a, b], [a, b, 0], [b, 0, a]);
  }
  const centres = dirs.map(v => new THREE.Vector3(...v).normalize());
  const colors = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  const cosR = Math.cos(0.44), cosE = Math.cos(0.5);
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let best = -1;
    for (const c of centres) best = Math.max(best, v.dot(c));
    // Bord doux du pentagone
    const k = best >= cosR ? 1 : best <= cosE ? 0 : (best - cosE) / (cosR - cosE);
    const g = 0.96 - 0.9 * k;   // blanc -> noir
    colors[i * 3] = g; colors[i * 3 + 1] = g; colors[i * 3 + 2] = g * 1.02;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

// Traînée (pool de sphères)
const TRAIL_N = 14;
const trailMeshes = Array.from({ length: TRAIL_N }, () => {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(BR * 0.6, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }),
  );
  scene.add(m);
  return m;
});

// =====================================================================
// 4. JOUEURS : squelette articulé (bassin, jambes, bras) pour des poses réalistes
// =====================================================================
function makePlayer(o) {
  const root = new THREE.Group();
  const M = (c, r = 0.7) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const mats = {
    shirt: M(o.shirt), shorts: M(o.shorts), socks: M(o.socks),
    skin: M(o.skin ?? 0xd9a27a, 0.55), hair: M(o.hair ?? 0x2a1d14, 0.85),
    boot: M(0x161616, 0.35), glove: M(o.glove ?? 0xffffff, 0.6), eye: M(0x111111, 0.4),
  };
  const mk = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    return m;
  };
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.92;
  root.add(pelvis);
  pelvis.add(mk(new THREE.CapsuleGeometry(0.17, 0.1, 4, 12), mats.shorts, 0, 0, 0));
  // Torse et tête
  const torso = new THREE.Group();
  pelvis.add(torso);
  torso.add(mk(new THREE.CapsuleGeometry(0.18, 0.34, 8, 18), mats.shirt, 0, 0.3, 0));
  torso.add(mk(new THREE.CylinderGeometry(0.055, 0.06, 0.1, 12), mats.skin, 0, 0.6, 0));
  const head = new THREE.Group();
  head.position.y = 0.78;
  torso.add(head);
  head.add(mk(new THREE.SphereGeometry(0.11, 20, 16), mats.skin, 0, 0, 0));
  const hair = mk(new THREE.SphereGeometry(0.117, 20, 14), mats.hair, 0, 0.04, -0.012);
  hair.scale.set(1, 0.62, 1.05);
  head.add(hair);
  head.add(mk(new THREE.SphereGeometry(0.014, 8, 6), mats.eye, -0.04, 0.0, 0.1));
  head.add(mk(new THREE.SphereGeometry(0.014, 8, 6), mats.eye, 0.04, 0.0, 0.1));
  // Jambes
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.1, -0.02, 0);
    pelvis.add(hip);
    hip.add(mk(new THREE.CapsuleGeometry(0.085, 0.3, 6, 12), mats.shorts, 0, -0.2, 0));
    const knee = new THREE.Group();
    knee.position.y = -0.38;
    hip.add(knee);
    knee.add(mk(new THREE.CapsuleGeometry(0.068, 0.28, 6, 12), mats.socks, 0, -0.2, 0));
    knee.add(mk(new THREE.BoxGeometry(0.12, 0.08, 0.26), mats.boot, 0, -0.44, 0.05));
    legs.push({ hip, knee });
  }
  // Bras
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(s * 0.24, 0.5, 0);
    pelvis.add(sh);
    sh.add(mk(new THREE.CapsuleGeometry(0.058, 0.24, 6, 10), mats.shirt, 0, -0.16, 0));
    const el = new THREE.Group();
    el.position.y = -0.3;
    sh.add(el);
    el.add(mk(new THREE.CapsuleGeometry(0.05, 0.22, 6, 10), mats.skin, 0, -0.13, 0));
    el.add(mk(new THREE.SphereGeometry(0.068, 12, 10), o.gloves ? mats.glove : mats.skin, 0, -0.29, 0));
    arms.push({ sh, el, side: s });
  }
  return { root, pelvis, torso, head, legs, arms };
}

// Pose : angles des hanches, genoux, épaules (z = écartement, x = avant/arrière)
function pose(p, s = {}) {
  p.legs.forEach((L, i) => {
    const q = (s.legs && s.legs[i]) || {};
    L.hip.rotation.set(q.hip || 0, 0, q.hipZ || 0);
    L.knee.rotation.x = q.knee || 0.04;
  });
  p.arms.forEach((A, i) => {
    const q = (s.arms && s.arms[i]) || {};
    const out = A.side * (q.out ?? 0.14);
    A.sh.rotation.set(q.fwd || 0, 0, out);
    A.el.rotation.x = q.el ?? -0.35;
  });
  p.root.rotation.set(s.lean || 0, s.yaw || 0, s.roll || 0);
  p.root.position.set(s.x || 0, s.y || 0, s.z || 0);
  p.torso.rotation.x = s.torso || 0;
  p.head.rotation.x = s.look || 0;
}
const POSE_IDLE = { legs: [{ hip: 0, knee: 0.04 }, { hip: 0, knee: 0.04 }], arms: [{}, {}] };
const POSE_UP = { arms: [{ out: 2.8, el: 0.1 }, { out: 2.8, el: 0.1 }] };

// Kicker (joueur qu'on contrôle) : face au but, dos à la caméra
const kicker = makePlayer({ shirt: 0x2a63d6, shorts: 0xffffff, socks: 0x2a63d6, hair: 0x3a2716 });
kicker.root.position.set(SPOT.x - 0.02, 0, SPOT.z + 1.1);
kicker.root.rotation.y = Math.PI;
scene.add(kicker.root);

// Mur (défenseurs) et gardien
let wallFigs = [];
const keeperFig = makePlayer({
  shirt: 0xffd23f, shorts: 0x1b2a3a, socks: 0x1b2a3a, gloves: true, glove: 0x39ff88, hair: 0x6b4a2b,
});
scene.add(keeperFig.root);

// Joueurs d'ambiance (coéquipiers et adversaires, positions de jeu réalistes)
const ambient = [];
const ambientSpots = [
  { x: -14, z: 17, yaw: Math.PI, shirt: 0x2a63d6, shorts: 0xffffff, socks: 0x2a63d6 },
  { x: 13, z: 19, yaw: Math.PI, shirt: 0x2a63d6, shorts: 0xffffff, socks: 0x2a63d6 },
  { x: -9, z: 6.5, yaw: 0, shirt: 0xd62a2a, shorts: 0x1b1b1b, socks: 0xd62a2a },
  { x: 7, z: 5.5, yaw: 0, shirt: 0xd62a2a, shorts: 0x1b1b1b, socks: 0xd62a2a },
  { x: -4, z: 2.2, yaw: 0, shirt: 0xd62a2a, shorts: 0x1b1b1b, socks: 0xd62a2a },
  { x: 0, z: 26, yaw: Math.PI, shirt: 0x2a63d6, shorts: 0xffffff, socks: 0x2a63d6 },
  { x: -22, z: 34, yaw: Math.PI, shirt: 0xd62a2a, shorts: 0x1b1b1b, socks: 0xd62a2a },
  { x: 22, z: 36, yaw: Math.PI, shirt: 0xd62a2a, shorts: 0x1b1b1b, socks: 0xd62a2a },
];
for (const sp of ambientSpots) {
  const f = makePlayer(sp);
  f.root.position.set(sp.x, 0, sp.z);
  f.root.rotation.y = sp.yaw;
  f.base = { x: sp.x, z: sp.z, yaw: sp.yaw };
  f.cur = { x: sp.x, z: sp.z };
  f.prevPos = { x: sp.x, z: sp.z };
  f.runner = sp.z < 20 && sp.z > 15 || sp.z > 30;   // les attaquants qui montent dans la surface
  f.runTo = { x: sp.x * 0.45, z: 12 + (sp.x > 0 ? 1.5 : 0) };
  scene.add(f.root);
  ambient.push(f);
}

function setupWall(n) {
  for (const f of wallFigs) scene.remove(f.root);
  wallFigs = [];
  for (let i = 0; i < n; i++) {
    const f = makePlayer({ shirt: 0xd62a2a, shorts: 0x1b1b1b, socks: 0xd62a2a, hair: pick([0x2a1d14, 0x0f0a07, 0xc89a5a]) });
    scene.add(f.root);
    wallFigs.push(f);
  }
}

// =====================================================================
// 5. DÉCOR : buts, stade fermé (aucun trou), panneaux, projecteurs, textures
// =====================================================================
function buildGoal(z0) {
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
  const bar = (len, r, x, y, z, ry, rx) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 16), white);
    m.position.set(x, y, z);
    if (ry) m.rotation.y = ry;
    if (rx) m.rotation.x = rx;
    m.castShadow = true;
    scene.add(m);
  };
  // Poteaux et barre (diamètre 12 cm)
  bar(GOAL_H, 0.06, -GOAL_HALF, GOAL_H / 2, z0);
  bar(GOAL_H, 0.06, GOAL_HALF, GOAL_H / 2, z0);
  bar(GOAL_HALF * 2, 0.06, 0, GOAL_H, z0, 0, 0);
  scene.children[scene.children.length - 1].rotation.z = Math.PI / 2;
  // Structure arrière
  const backBar = (x, y) => bar(NET_DEPTH, 0.04, x, y, z0 - NET_DEPTH / 2, 0, Math.PI / 2);
  backBar(-GOAL_HALF, 0.04); backBar(GOAL_HALF, 0.04);
  backBar(-GOAL_HALF, GOAL_H); backBar(GOAL_HALF, GOAL_H);
  // Filet : maille de 15 cm, sans trous (fond, côtés, toit, sol)
  const netMat = (w, h) => {
    const t = makeNetTexture();
    t.repeat.set(w / 0.15, h / 0.15);
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false, alphaTest: 0.05 });
  };
  const addNet = (geo, x, y, z, ry, rx) => {
    const m = new THREE.Mesh(geo.geo, netMat(geo.w, geo.h));
    m.position.set(x, y, z);
    if (ry) m.rotation.y = ry;
    if (rx) m.rotation.x = rx;
    scene.add(m);
  };
  addNet({ geo: new THREE.PlaneGeometry(GOAL_HALF * 2, GOAL_H), w: GOAL_HALF * 2, h: GOAL_H }, 0, GOAL_H / 2, z0 - NET_DEPTH);
  addNet({ geo: new THREE.PlaneGeometry(NET_DEPTH, GOAL_H), w: NET_DEPTH, h: GOAL_H }, -GOAL_HALF, GOAL_H / 2, z0 - NET_DEPTH / 2, Math.PI / 2);
  addNet({ geo: new THREE.PlaneGeometry(NET_DEPTH, GOAL_H), w: NET_DEPTH, h: GOAL_H }, GOAL_HALF, GOAL_H / 2, z0 - NET_DEPTH / 2, Math.PI / 2);
  addNet({ geo: new THREE.PlaneGeometry(GOAL_HALF * 2, NET_DEPTH), w: GOAL_HALF * 2, h: NET_DEPTH }, 0, GOAL_H, z0 - NET_DEPTH / 2, 0, Math.PI / 2);
  // Filet au sol (derrière la ligne)
  addNet({ geo: new THREE.PlaneGeometry(GOAL_HALF * 2, NET_DEPTH), w: GOAL_HALF * 2, h: NET_DEPTH }, 0, 0.01, z0 - NET_DEPTH / 2, 0, -Math.PI / 2);
}

// Anneau plein (4 blocs) : aucun espace par lequel on voit le ciel
function solidRing(xi, xo, zi0, zo0, zi1, zo1, h, mat, y0 = 0) {
  const box = (x0, x1, z0, z1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, h, z1 - z0), mat);
    m.position.set((x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2);
    m.receiveShadow = true;
    m.castShadow = true;
    scene.add(m);
  };
  box(-xo, -xi, zo0, zo1);                 // côté gauche
  box(xi, xo, zo0, zo1);                   // côté droit
  box(-xi, xi, zo0, zi0);                  // fond
  box(-xi, xi, zi1, zo1);                  // avant
}

function buildStadium() {
  const seatColours = [0xe63946, 0xf1faee, 0x457b9d, 0xffd23f, 0x2a9d8f, 0x9b5de5, 0xff7f50, 0x3a86ff, 0x1d3557];
  const tierMat = new THREE.MeshStandardMaterial({ color: 0x3b4a60, roughness: 0.95 });
  const stepH = 0.9, stepW = 2.2;
  const rings = [];
  // Gradins : chaque anneau est plus haut et plus éloigné (plein, sans trou)
  for (let i = 0; i < 8; i++) {
    const xi = 40 + i * stepW, zi0 = -12 - i * stepW, zi1 = 117 + i * stepW;
    const xo = xi + stepW, zo0 = zi0 - stepW, zo1 = zi1 + stepW;
    solidRing(xi, xo, zi0, zo0, zi1, zo1, stepH * (i + 1), tierMat);
    rings.push({ xi, xo, zi0, zo0, zi1, zo1, h: stepH * (i + 1) });
  }
  // Mur extérieur et toit
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x1b2433, roughness: 0.8 });
  const xo = 40 + 8 * stepW + 1, zi0 = -12 - 8 * stepW - 1, zi1 = 117 + 8 * stepW + 1;
  solidRing(xo, xo + 1.2, zi0 - 1.2, zi0, zi1, zi1 + 1.2, 26, wallMat);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x222c3d, roughness: 0.7, side: THREE.DoubleSide });
  solidRing(38, xo + 1.2, zi0 - 1.2, zi0 - 1.2, zi1 + 1.2, zi1 + 1.2, 0.5, roofMat, 27);
  // Toit : deux bandes latérales + bandes avant/arrière pour fermer l'anneau
  const roofRing = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), roofMat);
  roofRing.visible = false;
  scene.add(roofRing);

  // Public : petites figurines colorées réparties sur tous les gradins
  const count = 4200;
  const crowd = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.26, 0.42, 0.22),
    new THREE.MeshStandardMaterial({ roughness: 0.9 }),
    count,
  );
  const m = new THREE.Matrix4(), col = new THREE.Color();
  let k = 0;
  for (let n = 0; n < count * 3 && k < count; n++) {
    const r = rings[Math.floor(Math.random() * rings.length)];
    const x = rand(-r.xo, r.xo), z = rand(r.zo0, r.zo1);
    const inBand = Math.abs(x) >= r.xi && (z <= r.zi0 || z >= r.zi1 || Math.abs(x) >= r.xi);
    const zInside = z >= r.zi0 && z <= r.zi1;
    if (!inBand || (Math.abs(x) < r.xi && zInside)) continue;
    m.makeTranslation(x, r.h + 0.3, z);
    crowd.setMatrixAt(k, m);
    crowd.setColorAt(k, col.set(pick(seatColours)));
    k++;
  }
  crowd.count = k;
  crowd.instanceMatrix.needsUpdate = true;
  if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
  scene.add(crowd);
}

function buildBoards() {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#0f1d30';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffd23f';
  g.font = '900 72px system-ui, sans-serif';
  g.textBaseline = 'middle';
  const label = 'EFFET LIBRE  ✦  COUP FRANC  ✦  ';
  let x = 0;
  while (x < c.width) { g.fillText(label, x, 66); x += g.measureText(label).width; }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
  // Panneau derrière le but (sur la largeur du terrain)
  const board = new THREE.Mesh(new THREE.PlaneGeometry(68, 0.9), mat);
  board.position.set(0, 0.45, -6.2);
  board.receiveShadow = true;
  scene.add(board);
  // Panneaux latéraux
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(105, 0.9), mat);
    side.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2;
    side.position.set(s * 35.2, 0.45, 52.5);
    scene.add(side);
  }
}

function buildFloodlights() {
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x9aa6b5, roughness: 0.5, metalness: 0.4 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff7e0, emissive: 0xfff1c4, emissiveIntensity: 2.4 });
  for (const [x, z] of [[-56, -24], [56, -24], [-56, 128], [56, 128]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 40, 10), poleMat);
    pole.position.set(x, 20, z);
    pole.castShadow = true;
    scene.add(pole);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(7, 1.6, 3.4), lampMat);
    lamp.position.set(x, 38, z);
    lamp.lookAt(0, 0, 50);
    scene.add(lamp);
  }
}

function makeSkyTexture() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, '#4f94d6');
  grd.addColorStop(0.6, '#bfe0f5');
  grd.addColorStop(1, '#eef6fb');
  g.fillStyle = grd;
  g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Terrain au 1/12 m : x ∈ [-40,40], z ∈ [-8,113]
function makePitchTexture() {
  const P = 12;
  const c = document.createElement('canvas');
  c.width = 80 * P; c.height = 121 * P;
  const g = c.getContext('2d');
  const X = x => (x + 40) * P;
  const Z = z => (z + 8) * P;
  // Tontes alternées
  for (let z = -8, i = 0; z < 113; z += 8.4, i++) {
    g.fillStyle = i % 2 ? '#3a9247' : '#44a653';
    g.fillRect(0, Z(z), c.width, 8.4 * P);
  }
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 0.12 * P;
  const rect = (x0, z0, x1, z1) => g.strokeRect(X(x0), Z(z0), (x1 - x0) * P, (z1 - z0) * P);
  rect(-34, 0, 34, 105);                         // limites du terrain
  g.beginPath(); g.moveTo(X(-34), Z(52.5)); g.lineTo(X(34), Z(52.5)); g.stroke();   // ligne médiane
  g.beginPath(); g.arc(X(0), Z(52.5), 9.15 * P, 0, Math.PI * 2); g.stroke();       // rond central
  g.beginPath(); g.arc(X(0), Z(52.5), 0.2 * P, 0, Math.PI * 2); g.fill();
  for (const end of [0, 1]) {
    const zl = end ? 105 : 0, dir = end ? -1 : 1;
    const zPen = zl + dir * 16.5, zGA = zl + dir * 5.5, zSpot = zl + dir * 11;
    rect(-20.16, Math.min(zl, zPen), 20.16, Math.max(zl, zPen));    // surface de réparation
    rect(-9.16, Math.min(zl, zGA), 9.16, Math.max(zl, zGA));        // petite surface
    g.beginPath(); g.arc(X(0), Z(zSpot), 0.25 * P, 0, Math.PI * 2); g.fill();
    // Arc de la surface (hors de la surface)
    const a1 = Math.atan2(5.5, Math.sqrt(9.15 * 9.15 - 5.5 * 5.5));
    g.beginPath();
    if (!end) g.arc(X(0), Z(zSpot), 9.15 * P, a1, Math.PI - a1);
    else g.arc(X(0), Z(zSpot), 9.15 * P, -Math.PI + a1, -a1);
    g.stroke();
  }
  // Quarts de cercle des corners
  for (const [x, z, a0] of [[-34, 0, 0], [34, 0, Math.PI / 2], [34, 105, Math.PI], [-34, 105, -Math.PI / 2]]) {
    g.beginPath(); g.arc(X(x), Z(z), 1 * P, a0, a0 + Math.PI / 2); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function makeNetTexture() {
  // Une maille par tuile (les répétitions dessinent le filet)
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 0); g.lineTo(64, 64);
  g.moveTo(64, 0); g.lineTo(0, 64);
  g.moveTo(0, 0); g.lineTo(0, 64); g.moveTo(0, 0); g.lineTo(64, 0);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// =====================================================================
// 6. ÉTAT ET PHYSIQUE DU TIR
// =====================================================================
const AIM_CAM = { pos: new THREE.Vector3(1.9, 2.5, 27.0), look: new THREE.Vector3(0, 1.0, 9) };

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
  draw: null,
  banner: null,
  flash: 0,
  camPos: AIM_CAM.pos.clone(),
  camLook: AIM_CAM.look.clone(),
  celebrate: 0,
};

function newBall() {
  return {
    x: SPOT.x, z: SPOT.z, h: BR,
    guide: null, idx: 0, s: 0, v: 0, speed: 0, t: -0.12,   // t < 0 : pied pas encore au contact
    A: 0.5, B: 0.5,                                 // paramètres de hauteur (voir heightAt)
    cross: null,                                    // point de passage prédit sur la ligne
    result: null, resultT: 0, done: false,
    vx: 0, vz: 0, vh: 0,
    trail: [], trailT: 0,
  };
}
function newKeeper() {
  return { x: 0, vx: 0, target: 0, bias: 0, jump: 0, jumping: false, dive: 0, lean: 0 };
}
function resetBall() {
  S.ball = newBall();
  S.draw = null;
  S.phase = 'aim';
  S.keeper.target = 0;
}

// Trajectoire : lissage et rééchantillonnage du tracé dans le plan (x, z)
function buildGuide(raw) {
  const n = raw.length;
  if (n < 2) return null;
  const sm = raw.map((_, i) => {
    let sx = 0, sy = 0, c = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { sx += raw[j].x; sy += raw[j].z; c++; }
    return { x: sx / c, z: sy / c };
  });
  sm[0] = { x: raw[0].x, z: raw[0].z };
  sm[n - 1] = { x: raw[n - 1].x, z: raw[n - 1].z };
  const pts = [{ x: sm[0].x, z: sm[0].z, d: 0 }];
  for (let i = 1; i < n; i++) {
    const a = pts[pts.length - 1];
    const dd = Math.hypot(sm[i].x - a.x, sm[i].z - a.z);
    if (dd >= 0.08) pts.push({ x: sm[i].x, z: sm[i].z, d: a.d + dd });
  }
  const last = pts[pts.length - 1];
  const endDist = Math.hypot(sm[n - 1].x - last.x, sm[n - 1].z - last.z);
  if (endDist > 0.01) pts.push({ x: sm[n - 1].x, z: sm[n - 1].z, d: last.d + endDist });
  const len = pts[pts.length - 1].d;
  if (len < 0.5) return null;
  const e = pts[pts.length - 1];
  const b = pts[Math.max(0, pts.length - 5)];
  const dx = e.x - b.x, dz = e.z - b.z, dl = Math.hypot(dx, dz) || 1;
  return { pts, len, dir: { x: dx / dl, z: dz / dl } };
}

// Position sur le tracé à l'abscisse s (extrapolée au-delà du tracé)
function guideAt(g, s, hint) {
  if (s >= g.len) {
    const e = g.pts[g.pts.length - 1];
    const k = s - g.len;
    return { x: e.x + g.dir.x * k, z: e.z + g.dir.z * k };
  }
  let i = hint.idx;
  while (i < g.pts.length - 2 && g.pts[i + 1].d < s) i++;
  hint.idx = i;
  const a = g.pts[i], c = g.pts[i + 1];
  const k = (s - a.d) / Math.max(1e-6, c.d - a.d);
  return { x: a.x + (c.x - a.x) * k, z: a.z + (c.z - a.z) * k };
}

// Hauteur du ballon : parabole calée sur le mur et sur la ligne de but.
// Tir au sol : A = B = 0.5 (le ballon reste bas). Tir en l'air : arc qui passe le mur.
function heightAt(z, shot) {
  const p = clamp((SPOT.z - z) / (SPOT.z - GOAL_Z), 0, 1.4);
  return Math.max(BR, BR + shot.A * p - shot.B * p * p);
}
function lobParams(L) {
  if (L <= 0) return { A: 0.5, B: 0.5 };
  const goalH = 1.2 + 1.0 * L;                       // hauteur à la ligne de but
  const B = (2.6 - BR - 0.46 * (goalH - BR)) / 0.2484; // passe le mur (2,6 m) à ~46 % du trajet
  const A = (goalH - BR) + B;
  return { A, B };
}

// Point de passage sur la ligne de but, calculé dès le tir (pour le gardien)
function predictCross(g, shot) {
  // Même intégration que le tir réel (vitesse qui décroît), pour que le gardien anticipe juste
  const hint = { idx: 0 };
  let s = 0, v = shot.speed, t = shot.delay;
  const dt = 0.005;
  while (s < g.len + 60) {
    const p = guideAt(g, s, hint);
    if (p.z <= GOAL_Z) return { x: p.x, h: heightAt(p.z, shot), t };
    s += v * dt; t += dt;
    v *= Math.exp(-DRAG * dt);
  }
  return null;
}

// Coup de poignet vers le haut en fin de geste = tir en l'air
function lobStrength(d, avgScreenSpeed) {
  const tEnd = d.samples[d.samples.length - 1].t;
  const win = d.samples.filter(q => q.t >= tEnd - 0.08);
  if (win.length < 2 || avgScreenSpeed <= 0) return 0;
  const a = win[0], b = win[win.length - 1];
  const dt = Math.max(0.02, b.t - a.t);
  const vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
  const sp = Math.hypot(vx, vy);
  if (sp < 1.4 * avgScreenSpeed) return 0;
  if (vy > -0.8 * sp) return 0;      // il faut un vrai mouvement vers le haut de l'écran
  return clamp((sp - 1.4 * avgScreenSpeed) / (1.2 * avgScreenSpeed), 0, 1);
}

// ---------- Lancement du tir ----------
function launch() {
  const d = S.draw;
  S.draw = null;
  if (!d || d.world.length < 2 || d.wlen < 0.8) return;
  const dur = Math.max(0.05, (d.tLast - d.t0) / 1000);
  const worldSpeed = d.wlen / dur;                         // vitesse réelle du doigt (m/s)
  const screenSpeed = d.slen / dur;
  const speed = clamp(worldSpeed * SPEED_FACTOR, MIN_SPEED, MAX_SPEED);
  const L = lobStrength(d, screenSpeed);

  const raw = [{ x: SPOT.x, z: SPOT.z }].concat(d.world);
  const g = buildGuide(raw);
  if (!g) return;

  const b = S.ball;
  b.guide = g;
  b.idx = 0; b.s = 0; b.t = -0.12;
  b.speed = speed;
  b.v = speed;
  const lp = lobParams(L);
  b.A = lp.A; b.B = lp.B;
  b.lob = L;
  const lv = LEVELS[S.levelIdx];
  S.keeper.bias = rand(-lv.error, lv.error);
  b.cross = predictCross(g, { A: b.A, B: b.B, speed, delay: 0.12 });
  S.shots--;
  S.phase = 'flight';
  kicker.kickT = 0;
  updateHud();
  sfx.kick(clamp(speed / 60, 0.2, 1));
  if (L > 0.05) banner({ big: 'Tir en l\u2019air', color: '#ffffff', dur: 0.9 });
}

// ---------- Résultat ----------
function setResult(r) {
  const b = S.ball;
  b.result = r;
  b.resultT = 0;
  if (r === 'goal') {
    sfx.goal();
    S.flash = 1;
    S.celebrate = 2.0;
    spawnConfetti();
    banner({ big: 'BUT !', color: '#ffd23f', dur: 1.7 });
  } else if (r === 'saved') {
    sfx.save();
    spawnSparks(b.x, b.h, b.z, 18);
    b.vx = rand(-1, 1); b.vz = 3; b.vh = 3;
    banner({ big: 'Arrêt !', color: '#ffffff', dur: 1.0 });
  } else if (r === 'blocked') {
    sfx.blocked();
    b.vx = rand(-2, 2); b.vz = 4; b.vh = 2;
    banner({ big: 'Dans le mur !', color: '#ffb0a0', dur: 1.0 });
  } else if (r === 'over') {
    sfx.post();
    banner({ big: 'Au-dessus !', color: '#ffe38a', dur: 1.0 });
  } else if (r === 'wide') {
    sfx.post();
    banner({ big: 'À côté !', color: '#ffe38a', dur: 1.0 });
  }
}

function wallPositions() {
  const lv = LEVELS[S.levelIdx];
  const n = lv.wall;
  const off = lv.moving ? 0.9 * Math.sin(S.time * 1.6) : 0;
  const out = [];
  for (let i = 0; i < n; i++) out.push({ x: (i - (n - 1) / 2) * WALL_GAP + off, z: WALL_Z });
  return out;
}

function updateBall(dt) {
  const b = S.ball;
  b.t += dt;
  if (b.t < 0) { kickerLegs(b.t); return; }

  if (b.result === null) {
    b.s += b.v * dt;
    b.v *= Math.exp(-DRAG * dt);
    const prevZ = b.z;
    const hint = { idx: b.idx };
    const p = guideAt(b.guide, b.s, hint);
    b.idx = hint.idx;
    const nx = p.x, nz = p.z;
    if (dt > 0) {
      b.vx += ((nx - b.x) / dt - b.vx) * 0.4;
      b.vz += ((nz - b.z) / dt - b.vz) * 0.4;
    }
    b.x = nx; b.z = nz;
    b.h = heightAt(b.z, b);

    // Mur : le ballon est arrêté par un joueur s'il est bas
    for (const w of wallPositions()) {
      if (Math.hypot(b.x - w.x, b.z - w.z) < PLAYER_R + BR && b.h < 1.9) { setResult('blocked'); break; }
    }
    // Ligne de but
    if (b.result === null && prevZ > GOAL_Z && b.z <= GOAL_Z) {
      if (Math.abs(b.x) > GOAL_HALF) setResult('wide');
      else if (b.h > GOAL_H) setResult('over');
      else {
        const k = S.keeper;
        const reachX = k.dive > 0.3 ? KEEPER_DIVE_X : KEEPER_REACH_X;
        const reachH = k.jumping ? KEEPER_JUMP_H : KEEPER_REACH_H;
        if (Math.abs(b.x - k.x) < reachX && b.h < reachH) setResult('saved');
        else setResult('goal');
      }
    }
    if (b.result === null && (Math.abs(b.x) > 60 || b.z > 60 || b.z < -10 || b.t > 6)) setResult('wide');

    b.trailT += dt;
    if (b.trailT > 0.03) {
      b.trailT = 0;
      b.trail.push({ x: b.x, h: b.h, z: b.z });
      if (b.trail.length > TRAIL_N) b.trail.shift();
    }
  } else {
    b.resultT += dt;
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    const kd = b.result === 'goal' ? 12 : 3.5;
    b.vx *= Math.exp(-dt * kd);
    b.vz *= Math.exp(-dt * kd);
    if (b.result === 'goal' && b.z < -NET_DEPTH + 0.25) { b.z = -NET_DEPTH + 0.25; b.vz = 0; }
    b.vh -= 9.8 * dt;
    b.h += b.vh * dt;
    if (b.h < BR) { b.h = BR; b.vh = b.vh < -1 ? -b.vh * 0.45 : 0; }
  }

  const wait = b.result === 'goal' ? 1.6 : 1.0;
  if (b.result !== null && !b.done && b.resultT >= wait) {
    b.done = true;
    finishShot();
  }
}

// Le pied du tireur frappe le ballon : mouvement de jambe
function kickerLegs(t) {
  const k = -t;   // 0.12 s avant le contact
  const f = clamp(1 - k / 0.12, 0, 1);
  pose(kicker, {
    legs: [{ hip: 0.05, knee: 0.1 }, { hip: -0.2 - 1.0 * f, knee: 0.9 * (1 - f) + 0.1 }],
    arms: [{ fwd: 0.2, out: 0.3 }, { fwd: -0.2, out: 0.3 }],
    yaw: Math.PI,
  });
}

function updateKeeper(dt) {
  const k = S.keeper, b = S.ball, lv = LEVELS[S.levelIdx];
  // Anticipation : le gardien part vers le point de passage prédit, après son temps de réaction
  if (b.result === null && b.t >= lv.reaction && b.cross) {
    k.target = clamp(b.cross.x + k.bias, -GOAL_HALF + 0.3, GOAL_HALF - 0.3);
    // Saut si le ballon arrive haut et que le gardien est assez proche
    const timeLeft = b.cross.t - b.t;
    if (!k.jumping && b.cross.h > 1.8 && timeLeft < 0.5 && Math.abs(k.x - b.cross.x) < 2.2) {
      k.jumping = true;
      k.jumpT = 0;
    }
  }
  const diff = k.target - k.x;
  const step = clamp(diff, -lv.keeper * dt, lv.keeper * dt);
  k.x += step;
  k.vx = dt > 0 ? step / dt : 0;
  k.dive = clamp(Math.abs(k.vx) / 4, 0, 1) * (Math.abs(diff) > 0.3 ? 1 : 0.5);
  if (k.jumping) {
    k.jumpT += dt;
    k.jump = Math.sin(clamp(k.jumpT / 0.7, 0, 1) * Math.PI) * 0.45;
    if (k.jumpT > 0.7) { k.jumping = false; k.jump = 0; }
  }
}

function finishShot() {
  if (S.ball.result === 'goal') {
    S.passed[S.levelIdx] = true;
    S.phase = 'over';
    updateHud();
    schedule(2.0, () => {
      if (S.levelIdx < LEVELS.length - 1) startLevel(S.levelIdx + 1);
      else matchEnd();
    });
  } else if (S.shots > 0) {
    resetBall();
    updateHud();
  } else {
    S.phase = 'over';
    schedule(0.8, levelFailed);
  }
}

// =====================================================================
// 7. BOUCLE : mise à jour, pose des personnages, caméra
// =====================================================================
function update(dt) {
  S.time += dt;
  if (S.flash > 0) S.flash = Math.max(0, S.flash - dt * 1.5);
  if (S.celebrate > 0) S.celebrate = Math.max(0, S.celebrate - dt);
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
      const lv = LEVELS[S.levelIdx];
      const diff = S.keeper.target - S.keeper.x;
      const step = clamp(diff, -lv.keeper * 0.8 * dt, lv.keeper * 0.8 * dt);
      S.keeper.x += step;
      S.keeper.vx = dt > 0 ? step / dt : 0;
    }
    if (kicker.kickT !== undefined) kicker.kickT += dt;
    const hint = $('hint');
    let t = '';
    if (S.phase === 'aim') t = 'Glissez depuis le ballon : la vitesse du doigt donne la vitesse du tir';
    else if (S.phase === 'flight' && S.ball.result === null) t = '';
    if (hint.textContent !== t) hint.textContent = t;
  }

  animateFigures(dt);
  syncBallAndKeeper(dt);
  updateCamera(dt);
}

function animateFigures(dt) {
  const t = S.time;
  // Kicker : respiration et appui pendant l'attente
  if (S.phase === 'aim' && (kicker.kickT === undefined || kicker.kickT > 1.2)) {
    pose(kicker, {
      legs: [{ hip: 0.04, knee: 0.08 }, { hip: -0.04, knee: 0.1 }],
      arms: [{ fwd: 0.1, out: 0.25 }, { fwd: 0.1, out: 0.25 }],
      yaw: Math.PI, y: 0.01 * Math.sin(t * 2.2), torso: 0.03 * Math.sin(t * 2.2),
    });
  }
  // Wall
  const wp = wallPositions();
  wallFigs.forEach((f, i) => {
    const p = wp[i];
    if (!p) return;
    const jump = false;   // les joueurs du mur ne sautent pas (saut réservé au gardien)
    pose(f, {
      legs: [{ hip: 0.05 * Math.sin(t * 2 + i), knee: 0.08 }, { hip: -0.05 * Math.sin(t * 2 + i), knee: 0.08 }],
      arms: [{ fwd: 0.2, out: 0.5 }, { fwd: 0.2, out: 0.5 }],
      x: p.x, z: p.z, yaw: 0, y: jump ? 0.3 : 0.01 * Math.sin(t * 2 + i),
    });
    f.root.position.set(p.x, f.root.position.y, p.z);
  });
  // Ambiance : les attaquants montent dans la surface après le tir, les autres restent en place
  const running = S.phase === 'flight' && S.ball.t > 0;
  ambient.forEach((f, i) => {
    const celebrating = S.celebrate > 0 && i < 2;
    if (running && f.runner) {
      f.cur.x += (f.runTo.x - f.cur.x) * Math.min(1, dt * 1.6);
      f.cur.z += (f.runTo.z - f.cur.z) * Math.min(1, dt * 1.6);
    }
    const moveX = f.cur.x - f.prevPos.x, moveZ = f.cur.z - f.prevPos.z;
    const speed = Math.hypot(moveX, moveZ) / Math.max(dt, 1e-3);
    f.prevPos = { x: f.cur.x, z: f.cur.z };
    const amp = clamp(speed / 5, 0, 1);        // amplitude de la foulée selon la vitesse
    const ph = t * 9 + i;
    const stride = amp * 0.7;
    pose(f, {
      legs: [
        { hip: stride * Math.sin(ph), knee: 0.08 + amp * 0.9 * Math.max(0, -Math.sin(ph)) },
        { hip: -stride * Math.sin(ph), knee: 0.08 + amp * 0.9 * Math.max(0, Math.sin(ph)) },
      ],
      arms: celebrating ? [POSE_UP.arms[0], POSE_UP.arms[1]] : [
        { fwd: -stride * 0.6 * Math.sin(ph), out: 0.25 },
        { fwd: stride * 0.6 * Math.sin(ph), out: 0.25 },
      ],
      yaw: running && f.runner ? Math.atan2(f.runTo.x - f.cur.x, -(f.runTo.z - f.cur.z)) : f.base.yaw,
      x: f.cur.x, z: f.cur.z, y: 0.01 * Math.sin(t * 2 + i),
    });
  });
}

function syncBallAndKeeper(dt) {
  const b = S.ball, k = S.keeper;
  const play = S.mode === 'play';
  ballMesh.visible = play;
  kicker.root.visible = play;
  keeperFig.root.visible = play;
  for (const f of wallFigs) f.root.visible = play;
  for (const f of ambient) f.root.visible = play;

  ballMesh.position.set(b.x, b.h, b.z);
  const sp = Math.hypot(b.vx, b.vz) + (b.t > 0 && b.result === null ? b.speed : 0);
  if (sp > 0.01 && dt > 0 && b.t > 0) {
    const dir = b.result === null ? b.guide.dir : { x: b.vx / Math.max(1e-6, Math.hypot(b.vx, b.vz)), z: b.vz / Math.max(1e-6, Math.hypot(b.vx, b.vz)) };
    const axis = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    ballMesh.rotateOnWorldAxis(axis, (sp * dt) / BR);
  }

  for (let i = 0; i < TRAIL_N; i++) {
    const m = trailMeshes[i];
    const pt = b.trail[i];
    if (pt && play && b.result === null && b.t > 0) {
      const f = (i + 1) / TRAIL_N;
      m.position.set(pt.x, pt.h, pt.z);
      m.material.opacity = f * 0.3;
      m.scale.setScalar(0.6 + f * 0.6);
      m.visible = true;
    } else {
      m.visible = false;
    }
  }

  // Gardien : déplacement, plongeon (corps couché) et saut (bras levés)
  const dir = Math.sign(k.vx);
  const lean = clamp(k.vx / 7, -1, 1) * 0.35;
  pose(keeperFig, {
    legs: [{ hip: -0.15 * (k.jump > 0 ? 1 : 0), knee: 0.25 }, { hip: -0.15 * (k.jump > 0 ? 1 : 0), knee: 0.25 }],
    arms: [{ out: 0.6 + k.dive * 2.2 + (k.jump > 0 ? 1.2 : 0), fwd: 0.4, el: -0.2 }, { out: 0.6 + k.dive * 2.2 + (k.jump > 0 ? 1.2 : 0), fwd: 0.4, el: -0.2 }],
    x: k.x, z: KEEPER_Z, yaw: 0, y: k.jump * 1.0,
    roll: -dir * k.dive * 1.1, lean: 0.12 + k.dive * 0.0,
  });
  keeperFig.root.position.set(k.x, k.jump, KEEPER_Z);
  void lean;

  for (const p of particles) p.mesh.position.set(p.x, p.y, p.z);
}

function updateCamera(dt) {
  let pos, look, speed;
  if (S.phase === 'aim' || S.phase === 'over' && S.ball.result === null) {
    pos = AIM_CAM.pos; look = AIM_CAM.look; speed = 6;
  } else {
    const b = S.ball;
    const lift = Math.min(b.h, 4) * 0.35;
    pos = new THREE.Vector3(b.x * 0.4 + 1.6, 2.5 + lift, Math.max(b.z, 0) + 8.0);
    look = new THREE.Vector3(b.x * 0.5, 1.0 + b.h * 0.5, Math.max(b.z, 0) - 6.0);
    speed = 3.2;
  }
  const a = 1 - Math.exp(-dt * speed);
  S.camPos.lerp(pos, a);
  S.camLook.lerp(look, a);
  camera.position.copy(S.camPos);
  camera.lookAt(S.camLook);
}

// =====================================================================
// 8. PARTICULES
// =====================================================================
const particles = [];
const confettiGeo = new THREE.BoxGeometry(0.14, 0.04, 0.09);
const sparkGeo = new THREE.SphereGeometry(0.05, 6, 6);

function spawnConfetti() {
  const cols = [0xffd23f, 0xff5a5f, 0x4dd0ff, 0xffffff, 0x7bed9f];
  for (let i = 0; i < 110; i++) {
    const mesh = new THREE.Mesh(confettiGeo, new THREE.MeshStandardMaterial({ color: pick(cols), roughness: 0.5 }));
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
    particles.push({ mesh, x, y, z, vx: Math.cos(a) * v, vy: rand(1, 4), vz: Math.sin(a) * v, g: 9, life: rand(0.4, 0.8), max: 0.8 });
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
// 9. OVERLAY 2D : tracé du doigt et trajectoire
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
    const c = toScreen(SPOT.x, BR, SPOT.z);
    const pulse = Math.sin(S.time * 4) * 4;
    fxCtx.strokeStyle = 'rgba(255,255,255,0.8)';
    fxCtx.lineWidth = 3;
    fxCtx.beginPath();
    fxCtx.arc(c.x, c.y, 30 + pulse, 0, Math.PI * 2);
    fxCtx.stroke();
  }
  if (S.phase === 'flight' && b.guide && b.result === null && b.t > 0) {
    fxCtx.save();
    fxCtx.strokeStyle = 'rgba(255,255,255,0.3)';
    fxCtx.lineWidth = 2;
    fxCtx.setLineDash([4, 8]);
    fxCtx.beginPath();
    b.guide.pts.forEach((p, i) => {
      const s = toScreen(p.x, 0.02, p.z);
      if (i) fxCtx.lineTo(s.x, s.y); else fxCtx.moveTo(s.x, s.y);
    });
    fxCtx.stroke();
    fxCtx.restore();
  }
}

// =====================================================================
// 10. HUD, BANNIÈRES, MENUS, PUBLICITÉ, SONS, ENTRÉES
// =====================================================================
const bannerEl = document.createElement('div');
bannerEl.style.cssText = 'position:fixed;left:0;right:0;top:38%;text-align:center;pointer-events:none;z-index:4;font-weight:900;text-shadow:0 3px 10px rgba(0,0,0,.6);display:none';
document.body.appendChild(bannerEl);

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
  $('hLevel').textContent = `Coup franc ${S.levelIdx + 1}/${LEVELS.length} · ${LEVELS[S.levelIdx].name}`;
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
    'Glissez depuis le ballon pour tracer sa trajectoire. La vitesse de votre doigt donne la vitesse du ballon : ' +
    'un geste rapide part très vite. La courbe de votre tracé donne l\u2019effet : le ballon peut partir à droite puis revenir. ' +
    'Pour un tir en l\u2019air, finissez le geste par un coup de poignet vers le haut.',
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

function resetAmbient() {
  for (const f of ambient) {
    f.cur = { x: f.base.x, z: f.base.z };
    f.prevPos = { x: f.base.x, z: f.base.z };
  }
}

function startLevel(i) {
  S.gen++;
  resetAmbient();
  S.levelIdx = i;
  S.shots = SHOTS;
  S.keeper = newKeeper();
  setupWall(LEVELS[i].wall);
  S.camPos.copy(AIM_CAM.pos);
  S.camLook.copy(AIM_CAM.look);
  resetBall();
  updateHud();
  banner({ big: LEVELS[i].name, small: `Coup franc ${i + 1} / ${LEVELS.length}`, color: '#ffffff', dur: 1.8 });
}

function levelFailed() {
  S.mode = 'play';
  showOverlay('Niveau raté',
    `Vos ${SHOTS} tirs sont épuisés. Recommencez ce coup franc, ou tout le match.`,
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
    n === LEVELS.length ? 'Parfait : vous avez réussi tous les coups francs !'
                        : `Vous marquez ${n} but(s) sur ${LEVELS.length} coups francs.`,
    [
      { label: 'Nouveau match', primary: true, onClick: startMatch },
      { label: 'Menu', onClick: showMenu },
    ]);
}

// Publicité : UNIQUEMENT pour recommencer un niveau pendant le match.
// Démo : à remplacer par le SDK publicitaire réel.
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
      btn.onclick = () => { el.hidden = true; resolve(); };
    });
  },
};

// Sons synthétisés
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
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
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
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q || 0.8;
  const g = actx.createGain();
  const t = actx.currentTime;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t);
}
const sfx = {
  kick(p) { noise(0.07, 1400, 0.5 * (0.6 + p * 0.4), 1); tone(150, 0.12, 0.35, 'sine', 0.4); },
  post() { tone(900, 0.25, 0.2, 'triangle', 0.8); },
  save() { tone(140, 0.2, 0.5, 'sine', 0.5); noise(0.12, 500, 0.3); },
  blocked() { tone(220, 0.15, 0.35, 'triangle', 0.6); },
  goal() {
    noise(1.8, 900, 0.35, 0.6);
    tone(2400, 0.35, 0.25, 'triangle');
    setTimeout(() => tone(2000, 0.5, 0.25, 'triangle'), 400);
  },
};

// Entrées : le geste est mesuré en mètres sur le terrain et en pixels à l'écran
canvas.addEventListener('pointerdown', e => {
  audioInit();
  if (S.mode !== 'play' || S.phase !== 'aim' || S.draw) return;
  const c = toScreen(SPOT.x, BR, SPOT.z);
  if (Math.hypot(c.x - e.clientX, c.y - e.clientY) > 110) return;
  const now = performance.now();
  S.draw = {
    world: [], screen: [{ x: e.clientX, y: e.clientY }],
    samples: [{ x: e.clientX, y: e.clientY, t: 0 }],
    slen: 0, wlen: 0, t0: now, tLast: now,
    lastS: { x: e.clientX, y: e.clientY }, lastW: { x: SPOT.x, z: SPOT.z },
  };
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', e => {
  if (S.mode !== 'play' || !S.draw) return;
  const d = S.draw;
  const sx = e.clientX, sy = e.clientY;
  const ds = Math.hypot(sx - d.lastS.x, sy - d.lastS.y);
  if (ds < 3) return;
  const now = performance.now();
  d.slen += ds;
  d.lastS = { x: sx, y: sy };
  d.screen.push({ x: sx, y: sy });
  d.samples.push({ x: sx, y: sy, t: (now - d.t0) / 1000 });
  d.tLast = now;
  const w = screenToGround(sx, sy);
  if (w) {
    const dw = Math.hypot(w.x - d.lastW.x, w.z - d.lastW.z);
    if (dw >= 0.1) {
      d.wlen += dw;
      d.world.push(w);
      d.lastW = w;
    }
  }
});

function endPointer() {
  if (S.draw) launch();
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

// =====================================================================
// 11. MISE EN PAGE ET BOUCLE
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
setupWall(0);
resize();
camera.position.copy(AIM_CAM.pos);
camera.lookAt(AIM_CAM.look);
kicker.kickT = undefined;
updateHud();
showMenu();
const bootEl = $('boot');
if (bootEl) bootEl.hidden = true;

let last = performance.now();
// Régulation de qualité : si l'appareil descend sous ~50 FPS, on baisse la résolution du rendu.
let emaDt = 1 / 60, slowFor = 0, pixelScale = 1;
function adaptQuality(dt) {
  emaDt += (dt - emaDt) * 0.05;
  slowFor = emaDt > 1 / 50 ? slowFor + dt : Math.max(0, slowFor - dt);
  if (slowFor > 2 && pixelScale > 0.6) {
    slowFor = 0;
    pixelScale = Math.max(0.6, pixelScale - 0.2);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * pixelScale);
    resize();
  }
}
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now;
  grassU.uTime.value = S.time;
  adaptQuality(dt);
  update(dt);
  renderer.render(scene, camera);
  drawOverlay();
  renderBanner();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
