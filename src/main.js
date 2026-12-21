// 《星辉法典 Aetherfall》主逻辑：相机、输入、战斗、敌人 AI、波次流程、测试钩子
import * as THREE from 'three';
import { clamp, lerp, rand, randInt, choice, lerpAngle, TAU, easeOutCubic } from './utils.js';
import { buildWorld, resolveCollisions, clampToArena, ARENA_RADIUS } from './world.js';
import { BUILDERS, G, mat } from './models.js';
import { ParticleSystem, RingPool, PortalPool, createShieldBubble, makeGlow } from './vfx.js';
import { UI } from './ui.js';
import { audio } from './audio.js';
import { loadManifest, loadCharacter } from './assets.js';

const VERSION = '1.0.0';
const params = new URLSearchParams(location.search);

// ---------------- 渲染器 / 场景 / 相机 ----------------
const canvas = document.getElementById('game-canvas');
// 软件渲染（SwiftShader/llvmpipe）自适应：关抗锯齿、降分辨率，保证可玩帧率
const LOW_SPEC = (() => {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    return /swiftshader|llvmpipe|software/i.test(name);
  } catch { return false; }
})();
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOW_SPEC, powerPreference: 'high-performance' });
let pixelRatio = LOW_SPEC ? 0.85 : Math.min(window.devicePixelRatio || 1, 1.75);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.45;

const scene = new THREE.Scene();
let frustumSize = 28.5;
let frustumTarget = 28.5;
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 220);
const CAM_OFFSET = new THREE.Vector3(0.55, 1.06, 0.55).normalize().multiplyScalar(72); // yaw45° pitch≈53°
const camTarget = new THREE.Vector3(0, 0, 2);
let shake = 0;

function updateCameraFrustum() {
  const aspect = window.innerWidth / window.innerHeight;
  camera.left = (-frustumSize * aspect) / 2;
  camera.right = (frustumSize * aspect) / 2;
  camera.top = frustumSize / 2;
  camera.bottom = -frustumSize / 2;
  camera.updateProjectionMatrix();
}
updateCameraFrustum();
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  updateCameraFrustum();
});

const world = buildWorld(scene, { shadowMapSize: LOW_SPEC ? 1024 : 1536 });
const particles = new ParticleSystem(scene);
const rings = new RingPool(scene, 16);
const portals = new PortalPool(scene, 12);
const ui = new UI();

// 鼠标瞄准指示环
const aimRing = new THREE.Mesh(
  G.torus(0.42, 0.035, 28),
  mat(0x22d3ee, { emissive: 0x22d3ee, emissiveIntensity: 1.8 }),
);
aimRing.rotation.x = Math.PI / 2;
aimRing.position.y = 0.09;
aimRing.visible = false;
scene.add(aimRing);
const aimDot = makeGlow(0x22d3ee, 0.85, 0.8);
aimDot.position.y = 0.25;
aimDot.visible = false;
scene.add(aimDot);

// ---------------- 游戏状态 ----------------
const G_ = {
  phase: 'menu', // menu | playing | paused | victory | defeat
  wave: 0,
  time: 0,          // 本局用时
  globalTime: 0,    // 全局动画时钟
  kills: 0,
  casts: 0,
  damageDealt: 0,
  damageTaken: 0,
  spawnQueue: [],
  spawnTimer: 0,
  intermission: 0,
  boss: null,
  winTimer: -1,
  loseTimer: -1,
  fps: 60,
};
const enemies = [];
const pickups = [];

// 小零件不投阴影：阴影通道 draw call 减半，视觉几乎无差
function pruneShadowCasters(root) {
  root.traverse((o) => {
    if (!o.isMesh || !o.castShadow) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const r = o.geometry.boundingSphere.radius * Math.max(o.scale.x, o.scale.y, o.scale.z);
    if (r < 0.34) o.castShadow = false;
  });
}

// ---------------- 玩家 ----------------
const player = {
  group: new THREE.Group(),
  model: null,
  external: null,
  hp: 100, maxHp: 100, mp: 100, maxMp: 100,
  radius: 0.62,
  facing: Math.PI, // 朝向 -Z（屏幕上方）
  vel: new THREE.Vector3(),
  knock: new THREE.Vector3(),
  moving: false,
  sprinting: false,
  cd: { basic: 0, q: 0, e: 0, r: 0, dash: 0 },
  shieldHp: 0, shieldT: 0,
  iframeT: 0,
  dashT: 0, dashDir: new THREE.Vector3(0, 0, -1),
  castAnimT: 0, hurtT: 0, flashT: 0,
  dead: false, deathT: 0,
  animPhase: 0,
};
player.model = BUILDERS.mage();
player.model.group.scale.setScalar(1.12);
pruneShadowCasters(player.model.group);
player.group.add(player.model.group);
player.group.position.set(0, 0, 8);
scene.add(player.group);

const shieldBubble = createShieldBubble(1.25);
shieldBubble.position.y = 1.35;
player.group.add(shieldBubble);

const SKILLS = {
  basic: { cd: 0.32, cost: 0 },
  q: { cd: 7, cost: 25 },
  e: { cd: 6, cost: 20 },
  r: { cd: 22, cost: 40 },
  dash: { cd: 2.0, cost: 0 },
};

// ---------------- 输入 ----------------
const keys = new Set();
const mouseNDC = new THREE.Vector2(0, 0.25);
const mouseGround = new THREE.Vector3(0, 0, -4);
let hasMouse = false;
let mouseDown = false;
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

function updateMouseGround() {
  raycaster.setFromCamera(mouseNDC, camera);
  const hit = raycaster.ray.intersectPlane(groundPlane, new THREE.Vector3());
  if (hit) mouseGround.copy(hit);
}
canvas.addEventListener('mousemove', (e) => {
  mouseNDC.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  hasMouse = true;
  updateMouseGround();
});
canvas.addEventListener('mousedown', (e) => {
  audio.init();
  if (e.button === 0 && G_.phase === 'playing') {
    mouseDown = true;
    tryBasicAttack();
  }
});
window.addEventListener('mouseup', (e) => { if (e.button === 0) mouseDown = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('wheel', (e) => {
  if (G_.phase !== 'playing' && G_.phase !== 'paused') return;
  frustumTarget = clamp(frustumTarget + Math.sign(e.deltaY) * 2.6, 21, 47);
}, { passive: true });

window.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  audio.init();
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'Escape' || e.code === 'KeyP') togglePause();
  if (e.code === 'Enter') {
    if (G_.phase === 'menu') startGame();
    else if (G_.phase === 'victory' || G_.phase === 'defeat') startGame();
  }
  if (G_.phase !== 'playing') return;
  if (e.code === 'Space') tryDash();
  if (e.code === 'KeyQ') castSkill('q');
  if (e.code === 'KeyE') castSkill('e');
  if (e.code === 'KeyR') castSkill('r');
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

function toggleMute() {
  audio.setMuted(!audio.muted);
  ui.setMuted(audio.muted);
}
function togglePause() {
  if (G_.phase === 'playing') {
    G_.phase = 'paused';
    ui.showPause(true);
    audio.uiClick();
  } else if (G_.phase === 'paused') {
    G_.phase = 'playing';
    ui.showPause(false);
    audio.uiClick();
  }
}
document.getElementById('btn-start').addEventListener('click', () => { audio.init(); audio.uiClick(); startGame(); });
document.getElementById('btn-again').addEventListener('click', () => { audio.init(); audio.uiClick(); startGame(); });
document.getElementById('btn-resume').addEventListener('click', () => togglePause());
document.getElementById('btn-restart-pause').addEventListener('click', () => { audio.uiClick(); startGame(); });
document.getElementById('btn-mute').addEventListener('click', () => { audio.init(); toggleMute(); });
document.getElementById('btn-pause').addEventListener('click', () => togglePause());

// ---------------- 资产 manifest 替换（失败静默回退） ----------------
let manifestEntries = {};
loadManifest().then((manifest) => {
  if (!manifest) return;
  manifestEntries = manifest.characters || {};
  tryReplaceModel(player, 'mage');
  const crystalEntry = manifest.props?.crystal_cluster;
  if (crystalEntry?.url) world.replaceCrystals(crystalEntry).catch(() => {});
}).catch(() => {});

function tryReplaceModel(entity, key) {
  const entry = manifestEntries[key];
  if (!entry || !entry.url) return;
  const defaults = { mage: 2.35, skeleton: 2.3, warlock: 2.9, brute: 3.1, boss: 5.4 };
  loadCharacter(entry.url, {
    targetHeight: entry.targetHeight ?? defaults[key] ?? 2.2,
    rotationY: entry.rotationY ?? 0,
    flatShading: entry.flatShading ?? true,
    emissiveIntensity: entry.emissiveIntensity ?? 1,
    emissiveColor: entry.emissiveColor ?? null,
    roughness: entry.roughness ?? 0.85,
    castShadow: entry.castShadow ?? true,
  }).then((loaded) => {
    if (!loaded || entity.dead || entity.removed) return;
    entity.group.remove(entity.model.group);
    entity.group.add(loaded.group);
    entity.model = { group: loaded.group, parts: {}, mats: loaded.mats, height: loaded.height };
    entity.external = loaded;
  }).catch(() => {});
}

// ---------------- 投射物池 ----------------
const projectilePool = [];
for (let i = 0; i < 48; i++) {
  const group = new THREE.Group();
  const coreMat = mat(0xfb923c, { emissive: 0xea580c, emissiveIntensity: 2.6, roughness: 0.3 });
  const core = new THREE.Mesh(G.sph(0.30, 10, 8), coreMat);
  core.scale.set(1, 0.85, 1.5);
  group.add(core);
  const glow = makeGlow(0xfb923c, 2.1, 0.85);
  group.add(glow);
  group.visible = false;
  scene.add(group);
  projectilePool.push({
    group, core, coreMat, glow, active: false, friendly: true,
    pos: group.position, vel: new THREE.Vector3(), dmg: 10, life: 0, radius: 0.45, kind: 'fire',
  });
}
function spawnProjectile({ from, dir, speed, dmg, friendly, kind }) {
  const p = projectilePool.find((x) => !x.active) || projectilePool[0];
  p.active = true; p.friendly = friendly; p.dmg = dmg; p.kind = kind;
  p.life = 2.0;
  p.pos.copy(from);
  p.vel.copy(dir).multiplyScalar(speed);
  p.group.visible = true;
  p.group.rotation.y = Math.atan2(dir.x, dir.z);
  if (kind === 'fire') {
    p.coreMat.color.set(0xffc46b); p.coreMat.emissive.set(0xea580c);
    p.glow.material.color.set(0xfb923c);
    p.core.scale.set(1, 0.85, 1.6);
  } else { // shadow
    p.coreMat.color.set(0xd8b4fe); p.coreMat.emissive.set(0x9333ea);
    p.glow.material.color.set(0xa855f7);
    p.core.scale.set(0.85, 0.85, 1.35);
  }
  p.coreMat.userData.baseEmissive.copy(p.coreMat.emissive);
  return p;
}

// ---------------- 陨石池 ----------------
const meteorPool = [];
for (let i = 0; i < 14; i++) {
  const group = new THREE.Group();
  const rockMat = mat(0x7c4a2d, { emissive: 0xea580c, emissiveIntensity: 1.5, roughness: 0.9 });
  const rock = new THREE.Mesh(G.dode(0.85), rockMat);
  rock.castShadow = true;
  group.add(rock);
  const glow = makeGlow(0xfb923c, 4.4, 0.9);
  group.add(glow);
  group.visible = false;
  scene.add(group);
  meteorPool.push({ group, rock, active: false, x: 0, z: 0, t: 0, warn: 0.8, fall: 0.38, dmg: 50, radius: 4, friendly: true, ring: null, state: 'warn' });
}
function spawnMeteor(x, z, { warn = 0.8, dmg = 55, radius = 4.2, friendly = true } = {}) {
  const m = meteorPool.find((v) => !v.active) || meteorPool[0];
  const c = clampToArena(x, z, 1.5);
  m.active = true; m.x = c.x; m.z = c.z; m.t = 0; m.warn = warn;
  m.dmg = dmg; m.radius = radius; m.friendly = friendly; m.state = 'warn';
  m.group.visible = false;
  m.ring = rings.spawn(c.x, c.z, radius, friendly ? 0xfb923c : 0xef4444, warn, { fill: 1, alpha: 0.8, hold: true });
  if (friendly) audio.meteorWarn();
  return m;
}

// ---------------- 拾取光球池 ----------------
const pickupPool = [];
for (let i = 0; i < 20; i++) {
  const group = new THREE.Group();
  const coreMat = mat(0x4ade80, { emissive: 0x22c55e, emissiveIntensity: 2.2, roughness: 0.25 });
  const core = new THREE.Mesh(G.octa(0.30), coreMat);
  core.scale.y = 1.5;
  group.add(core);
  const glow = makeGlow(0x4ade80, 2.0, 0.8);
  group.add(glow);
  group.visible = false;
  scene.add(group);
  pickupPool.push({ group, core, coreMat, glow, active: false, kind: 'hp', life: 0, phase: rand(TAU) });
}
function spawnPickup(x, z, kind) {
  const p = pickupPool.find((v) => !v.active);
  if (!p) return;
  p.active = true; p.kind = kind; p.life = 15;
  p.group.visible = true;
  p.group.position.set(x, 0.85, z);
  if (kind === 'hp') {
    p.coreMat.color.set(0x86efac); p.coreMat.emissive.set(0x22c55e);
    p.glow.material.color.set(0x4ade80);
  } else {
    p.coreMat.color.set(0x7dd3fc); p.coreMat.emissive.set(0x0284c7);
    p.glow.material.color.set(0x38bdf8);
  }
  p.coreMat.userData.baseEmissive.copy(p.coreMat.emissive);
}

// ---------------- 敌人定义 ----------------
const ENEMY_DEFS = {
  skeleton: { hp: 58, speed: 3.55, radius: 0.58, dmg: 10, height: 2.3, color: 0xe7e2d4, knockResist: 0 },
  warlock: { hp: 48, speed: 3.1, radius: 0.58, dmg: 12, height: 2.9, color: 0xa855f7, knockResist: 0.1 },
  brute: { hp: 300, speed: 2.75, radius: 1.25, dmg: 20, height: 3.1, color: 0xfb923c, knockResist: 0.75 },
  boss: { hp: 1050, speed: 2.35, radius: 1.85, dmg: 22, height: 5.4, color: 0xa78bfa, knockResist: 0.95 },
};

function spawnPosition() {
  for (let i = 0; i < 14; i++) {
    const a = rand(TAU);
    const r = rand(17, 22.5);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.hypot(x - player.group.position.x, z - player.group.position.z) > 11) return { x, z };
  }
  const a = rand(TAU);
  return { x: Math.cos(a) * 20, z: Math.sin(a) * 20 };
}

function spawnEnemy(type, pos = null) {
  const def = ENEMY_DEFS[type];
  const p = pos || spawnPosition();
  const group = new THREE.Group();
  group.position.set(p.x, 0, p.z);
  const model = BUILDERS[type]();
  model.group.scale.setScalar(type === 'boss' ? 1.18 : 1.15);
  pruneShadowCasters(model.group);
  group.add(model.group);
  group.scale.setScalar(0.01);
  scene.add(group);
  const e = {
    type, def, group, model, external: null,
    hp: def.hp, maxHp: def.hp, radius: def.radius,
    state: 'spawning', spawnT: 0, spawnDur: type === 'boss' ? 1.5 : 0.85,
    vel: new THREE.Vector3(), knock: new THREE.Vector3(),
    facing: Math.atan2(player.group.position.x - p.x, player.group.position.z - p.z),
    slowT: 0, freezeT: 0, flashT: 0, dead: false, removed: false, deathT: 0,
    mode: 'chase', modeT: 0, attackCd: rand(0.4, 1.0), castCd: rand(1.2, 2.2),
    chargeCd: rand(1.5, 3), chargeDir: new THREE.Vector3(), strafeDir: Math.random() < 0.5 ? 1 : -1,
    strafeT: rand(2, 4), animPhase: rand(TAU), moving: false,
    abilityCd: 3.2, abilityIndex: 0, enraged: false, barrageT: -1,
    bar: null, portal: null, telegraph: null,
  };
  group.rotation.y = e.facing;
  const portalColor = type === 'boss' ? 0xa78bfa : type === 'brute' ? 0xfb923c : type === 'warlock' ? 0xa855f7 : 0x22d3ee;
  e.portal = portals.spawn(p.x, def.height * 0.52, p.z, def.height * 0.55, portalColor);
  audio.portal();
  particles.burst(new THREE.Vector3(p.x, 1.1, p.z), {
    count: type === 'boss' ? 70 : 26, color: portalColor, color2: 0xecfeff,
    speed: type === 'boss' ? 6 : 3.6, up: 3.4, life: 0.85, size: 0.34, gravity: 1.5, drag: 1.2,
  });
  if (type !== 'boss') {
    e.bar = ui.acquireBar(type === 'brute', type === 'brute' ? '石像蛮兽' : '');
    ui.setBar(e.bar, new THREE.Vector3(p.x, def.height + 0.62, p.z), 1);
  }
  if (type === 'brute') {
    const teleMat = new THREE.MeshBasicMaterial({
      color: 0xef4444, transparent: true, opacity: 0.30, depthWrite: false, side: THREE.DoubleSide,
    });
    e.telegraph = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1), teleMat);
    e.telegraph.rotation.x = -Math.PI / 2;
    e.telegraph.position.y = 0.08;
    e.telegraph.visible = false;
    e.telegraph.renderOrder = 5;
    scene.add(e.telegraph);
  }
  enemies.push(e);
  tryReplaceModel(e, type);
  return e;
}

function removeEnemy(e) {
  e.removed = true;
  scene.remove(e.group);
  if (e.bar) ui.releaseBar(e.bar);
  if (e.portal) portals.release(e.portal);
  if (e.telegraph) { scene.remove(e.telegraph); e.telegraph.material.dispose(); e.telegraph.geometry.dispose(); }
  const idx = enemies.indexOf(e);
  if (idx >= 0) enemies.splice(idx, 1);
  if (G_.boss === e) G_.boss = null;
}

function setFlash(entity, t) { entity.flashT = Math.max(entity.flashT, t); }
function applyFlash(entity, dt) {
  if (entity.flashT > 0) entity.flashT -= dt;
  const on = entity.flashT > 0;
  for (const m of entity.model.mats) {
    if (!m.emissive) continue;
    if (on) {
      m.emissive.setRGB(1, 1, 1);
      m.emissiveIntensity = entity.external ? 0.45 : 0.85; // Tripo 单材质整身闪白，强度减半
    } else if (m.userData.baseEmissive) {
      m.emissive.copy(m.userData.baseEmissive);
      m.emissiveIntensity = m.userData.baseIntensity ?? 1;
    }
  }
}

// ---------------- 伤害结算 ----------------
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

function damageEnemy(e, dmg, { crit = false, knockDir = null, knockForce = 0, kind = 'fire', silent = false } = {}) {
  if (e.dead || e.state === 'spawning') return 0;
  const dealt = Math.min(dmg, e.hp);
  e.hp -= dmg;
  G_.damageDealt += dealt;
  setFlash(e, 0.09);
  if (knockDir && knockForce > 0) {
    const f = knockForce * (1 - e.def.knockResist);
    e.knock.x += knockDir.x * f;
    e.knock.z += knockDir.z * f;
  }
  // 术士施法被打断
  if (e.type === 'warlock' && e.mode === 'windup' && dmg >= 8) {
    e.mode = 'chase';
    e.castCd = 1.4;
    ui.floatText(tmpV.set(e.group.position.x, e.def.height + 0.5, e.group.position.z), '打断!', 'arcane');
  }
  if (!silent) {
    const cls = crit ? 'crit' : kind === 'frost' ? 'frost' : kind === 'arcane' ? 'arcane' : '';
    ui.floatText(
      tmpV.set(e.group.position.x, e.def.height * 0.82 + 0.4, e.group.position.z),
      crit ? `${Math.round(dmg)}!` : String(Math.round(dmg)), cls,
    );
    audio.hit();
  }
  if (e.type === 'boss' && !e.enraged && e.hp <= e.maxHp * 0.5 && e.hp > 0) enrageBoss(e);
  if (e.hp <= 0) killEnemy(e);
  return dealt;
}

function killEnemy(e) {
  if (e.dead) return;
  e.dead = true;
  e.state = 'dying';
  e.deathT = 0;
  G_.kills++;
  audio.enemyDie();
  const pos = e.group.position;
  particles.burst(tmpV.set(pos.x, e.def.height * 0.5, pos.z), {
    count: e.type === 'boss' ? 160 : e.type === 'brute' ? 70 : 36,
    color: e.def.color, color2: 0xecfeff,
    speed: e.type === 'boss' ? 9 : 5, up: 4.5, life: 1.0, size: 0.38, gravity: -3.5, drag: 1.4,
  });
  rings.spawn(pos.x, pos.z, e.type === 'boss' ? 9 : 2.6, e.def.color, 0.6, { alpha: 0.9 });
  if (e.bar) { ui.releaseBar(e.bar); e.bar = null; }
  if (e.telegraph) e.telegraph.visible = false;
  if (e.external) e.external.play('death', { loop: false });

  // 掉落
  if (e.type === 'brute') {
    spawnPickup(pos.x - 0.8, pos.z, 'hp');
    spawnPickup(pos.x + 0.8, pos.z, 'mp');
  } else if (e.type !== 'boss') {
    const roll = Math.random();
    const hpNeed = player.hp < player.maxHp * 0.65;
    if (roll < (hpNeed ? 0.30 : 0.16)) spawnPickup(pos.x, pos.z, 'hp');
    else if (roll < (hpNeed ? 0.46 : 0.38)) spawnPickup(pos.x, pos.z, 'mp');
  }

  if (e.type === 'boss') {
    shake = Math.max(shake, 0.9);
    audio.explosion(true);
    audio.bossRoar();
    ui.banner('守望者陨落', '奥术核心已经碎裂', { dur: 3 });
    // 残余小怪一同消散
    for (const other of [...enemies]) {
      if (other !== e && !other.dead) { other.hp = 1; damageEnemy(other, 9999, { silent: true }); }
    }
    G_.winTimer = 1.3;
  }
}

function enrageBoss(e) {
  e.enraged = true;
  audio.bossRoar();
  shake = Math.max(shake, 0.55);
  ui.banner('守望者狂暴', '它的核心燃起了怒火', { danger: true, dur: 2.4 });
  const pos = e.group.position;
  rings.spawn(pos.x, pos.z, 8, 0xef4444, 0.7, { alpha: 1 });
  particles.burst(tmpV.set(pos.x, 2.6, pos.z), {
    count: 80, color: 0xef4444, color2: 0xa78bfa, speed: 7, up: 5, life: 0.9, size: 0.4, gravity: -2,
  });
  const parts = e.model.parts;
  if (parts.coreMat) {
    parts.coreMat.emissive.set(0xef4444);
    parts.coreMat.userData.baseEmissive.set(0xef4444);
    parts.coreMat.color.set(0xfecaca);
  }
  if (parts.coreGlow) parts.coreGlow.material.color.set(0xef4444);
}

function damagePlayer(amount, fromPos = null, knockForce = 0) {
  if (G_.phase !== 'playing' || player.dead || player.iframeT > 0) return false;
  let remaining = amount;
  if (player.shieldHp > 0) {
    const absorbed = Math.min(player.shieldHp, remaining);
    player.shieldHp -= absorbed;
    remaining -= absorbed;
    audio.shieldHit();
    ui.floatText(tmpV.set(player.group.position.x, 2.7, player.group.position.z),
      `护盾 -${Math.round(absorbed)}`, 'arcane');
    particles.burst(tmpV.set(player.group.position.x, 1.5, player.group.position.z), {
      count: 14, color: 0xa78bfa, speed: 3, up: 2, life: 0.45, size: 0.3, gravity: 0,
    });
    if (remaining <= 0) return true;
  }
  player.hp -= remaining;
  G_.damageTaken += remaining;
  player.hurtT = 0.35;
  setFlash(player, 0.12);
  ui.hurtFlash();
  audio.hurt();
  shake = Math.max(shake, 0.32);
  ui.floatText(tmpV.set(player.group.position.x, 2.7, player.group.position.z),
    `-${Math.round(remaining)}`, 'player-hurt');
  if (fromPos && knockForce > 0) {
    tmpV.subVectors(player.group.position, fromPos).setY(0);
    if (tmpV.lengthSq() > 0.001) {
      tmpV.normalize();
      player.knock.addScaledVector(tmpV, knockForce);
    }
  }
  if (player.hp <= 0) {
    player.hp = 0;
    player.dead = true;
    player.deathT = 0;
    G_.phase = 'defeat';
    G_.loseTimer = 1.3;
    audio.defeat();
    mouseDown = false;
    if (player.external) player.external.play('death', { loop: false });
  }
  return true;
}

function healPlayer(amount) {
  const healed = Math.min(amount, player.maxHp - player.hp);
  player.hp += healed;
  if (healed > 0.5) {
    ui.floatText(tmpV.set(player.group.position.x, 2.7, player.group.position.z),
      `+${Math.round(healed)}`, 'heal');
  }
  return healed;
}

// ---------------- 玩家技能 ----------------
function aimDirection() {
  tmpV2.subVectors(mouseGround, player.group.position).setY(0);
  if (tmpV2.lengthSq() < 0.6) {
    return new THREE.Vector3(Math.sin(player.facing), 0, Math.cos(player.facing));
  }
  return tmpV2.normalize().clone();
}

function tryBasicAttack() {
  if (G_.phase !== 'playing' || player.dead || player.cd.basic > 0) return false;
  player.cd.basic = SKILLS.basic.cd;
  G_.casts++;
  const dir = aimDirection();
  player.facing = Math.atan2(dir.x, dir.z);
  player.castAnimT = 0.30;
  const from = tmpV.copy(player.group.position).addScaledVector(dir, 0.85);
  from.y = 1.75;
  const crit = Math.random() < 0.16;
  spawnProjectile({
    from, dir, speed: 27, friendly: true, kind: 'fire',
    dmg: (17 + rand(0, 6)) * (crit ? 1.85 : 1),
  }).crit = crit;
  particles.spray(from, dir, { count: 7, color: 0xfb923c, speed: 5, spread: 0.5, life: 0.3, size: 0.28 });
  audio.shoot();
  if (player.external) player.external.play('cast', { loop: false, fade: 0.08 });
  return true;
}

function castSkill(key) {
  if (G_.phase !== 'playing' || player.dead) return false;
  const skill = SKILLS[key];
  if (!skill) return false;
  if (player.cd[key] > 0) return false;
  if (player.mp < skill.cost) { audio.denied(); return false; }
  player.mp -= skill.cost;
  player.cd[key] = skill.cd;
  G_.casts++;
  const pos = player.group.position;

  if (key === 'q') {
    // 冰霜新星
    player.castAnimT = 0.45;
    rings.spawn(pos.x, pos.z, 7.6, 0x7dd3fc, 0.62, { alpha: 1 });
    rings.spawn(pos.x, pos.z, 5.2, 0xbae6fd, 0.5, { alpha: 0.8 });
    particles.burst(tmpV.set(pos.x, 0.7, pos.z), {
      count: 90, color: 0x7dd3fc, color2: 0xecfeff, speed: 9.5, up: 3.2,
      life: 0.8, size: 0.36, gravity: -7, drag: 1.1,
    });
    audio.frost();
    shake = Math.max(shake, 0.18);
    for (const e of [...enemies]) {
      if (e.dead || e.state === 'spawning') continue;
      const d = Math.hypot(e.group.position.x - pos.x, e.group.position.z - pos.z);
      if (d <= 7.6 + e.radius) {
        tmpV2.subVectors(e.group.position, pos).setY(0).normalize();
        const crit = Math.random() < 0.16;
        damageEnemy(e, 34 * (crit ? 1.8 : 1), { crit, knockDir: tmpV2, knockForce: 5.5, kind: 'frost' });
        if (!e.dead) {
          e.slowT = 2.6;
          e.freezeT = Math.max(e.freezeT, e.type === 'boss' ? 0 : e.type === 'brute' ? 0.4 : 0.95);
          if (e.mode === 'windup' && e.type !== 'boss') e.mode = 'chase';
        }
      }
    }
  } else if (key === 'e') {
    // 奥术闪现
    const dir = aimDirection();
    player.facing = Math.atan2(dir.x, dir.z);
    const from = pos.clone();
    particles.burst(tmpV.set(from.x, 1.3, from.z), {
      count: 42, color: 0xa78bfa, color2: 0x22d3ee, speed: 3.4, up: 2.6, life: 0.65, size: 0.36, gravity: 1.2, drag: 1.6,
    });
    rings.spawn(from.x, from.z, 2.2, 0xa78bfa, 0.45, { alpha: 0.9 });
    pos.addScaledVector(dir, 8.6);
    resolveCollisions(pos, player.radius, world.colliders);
    // 路径残影粒子
    for (let i = 1; i <= 7; i++) {
      const t = i / 8;
      particles.spawn(
        lerp(from.x, pos.x, t), 1.25 + Math.sin(t * Math.PI) * 0.5, lerp(from.z, pos.z, t),
        rand(-0.4, 0.4), rand(0.2, 0.9), rand(-0.4, 0.4),
        { color: 0xa78bfa, life: 0.55, size: 0.55, gravity: 0, drag: 1 },
      );
    }
    particles.burst(tmpV.set(pos.x, 1.3, pos.z), {
      count: 36, color: 0x22d3ee, color2: 0xa78bfa, speed: 3.2, up: 2.6, life: 0.6, size: 0.36, gravity: 1.2, drag: 1.6,
    });
    rings.spawn(pos.x, pos.z, 2.4, 0x22d3ee, 0.45, { alpha: 0.9 });
    player.shieldHp = 34;
    player.shieldT = 2.0;
    player.iframeT = Math.max(player.iframeT, 0.22);
    player.castAnimT = 0.35;
    audio.blink();
  } else if (key === 'r') {
    // 星陨：5 颗陨石
    const target = clampToArena(mouseGround.x, mouseGround.z, 2);
    player.facing = Math.atan2(target.x - pos.x, target.z - pos.z);
    player.castAnimT = 0.6;
    spawnMeteor(target.x, target.z, { warn: 0.72, dmg: 62, radius: 4.4, friendly: true });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + rand(0.5);
      spawnMeteor(target.x + Math.cos(a) * 3.6, target.z + Math.sin(a) * 3.6,
        { warn: 0.9 + i * 0.17, dmg: 54, radius: 4.0, friendly: true });
    }
    particles.burst(tmpV.set(pos.x, 2.1, pos.z), {
      count: 34, color: 0xfb923c, color2: 0xfbbf24, speed: 2.6, up: 3.4, life: 0.7, size: 0.34, gravity: 2.2, drag: 1.2,
    });
  }
  if (player.external) player.external.play('cast', { loop: false, fade: 0.08 });
  return true;
}

function tryDash() {
  if (G_.phase !== 'playing' || player.dead || player.cd.dash > 0) return false;
  const moveDir = inputDirection();
  player.dashDir.copy(moveDir.lengthSq() > 0 ? moveDir : aimDirection());
  player.dashT = 0.19;
  player.cd.dash = SKILLS.dash.cd;
  player.iframeT = Math.max(player.iframeT, 0.34);
  audio.dash();
  return true;
}

// 相机相对移动方向（yaw 45°：屏幕上 = 世界 -X-Z，屏幕右 = +X-Z）
const CAM_FWD = new THREE.Vector2(-Math.SQRT1_2, -Math.SQRT1_2);
const CAM_RIGHT = new THREE.Vector2(Math.SQRT1_2, -Math.SQRT1_2);
function inputDirection() {
  let ix = 0, iy = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iy += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iy -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  const dir = new THREE.Vector3(
    CAM_FWD.x * iy + CAM_RIGHT.x * ix, 0,
    CAM_FWD.y * iy + CAM_RIGHT.y * ix,
  );
  if (dir.lengthSq() > 0) dir.normalize();
  return dir;
}

// ---------------- 波次流程 ----------------
const WAVE_DEFS = [
  { label: '第 1 波', sub: '亡灵苏醒', comp: [['skeleton', 5], ['warlock', 2]] },
  { label: '第 2 波', sub: '石像蛮兽逼近', comp: [['skeleton', 6], ['warlock', 3], ['brute', 1]] },
  { label: '第 3 波', sub: '守望者的爪牙', comp: [['skeleton', 7], ['warlock', 4], ['brute', 2]] },
];

function startWave(n) {
  G_.wave = n;
  G_.intermission = 0;
  if (n <= 3) {
    const def = WAVE_DEFS[n - 1];
    const queue = [];
    for (const [type, count] of def.comp) for (let i = 0; i < count; i++) queue.push(type);
    // 打乱但保证蛮兽不第一个出场
    for (let i = queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [queue[i], queue[j]] = [queue[j], queue[i]];
    }
    if (queue[0] === 'brute') { queue[0] = queue[queue.length - 1]; queue[queue.length - 1] = 'brute'; }
    G_.spawnQueue = queue;
    G_.spawnTimer = 0.7;
    ui.banner(def.label, def.sub, { dur: 2.6 });
    audio.horn(false);
  } else {
    G_.spawnQueue = [];
    ui.banner('奥术巨像 · 守望者', '击碎它的核心', { danger: true, dur: 3.2 });
    audio.horn(true);
    const boss = spawnEnemy('boss', { x: 0, z: -13 });
    G_.boss = boss;
    setTimeout(() => { if (G_.phase === 'playing') audio.bossRoar(); }, 900);
  }
}

function aliveEnemyCount() {
  return enemies.filter((e) => !e.dead).length + G_.spawnQueue.length;
}

function clearEntities() {
  for (const e of [...enemies]) removeEnemy(e);
  G_.boss = null;
  G_.spawnQueue = [];
  for (const p of projectilePool) { p.active = false; p.group.visible = false; }
  for (const m of meteorPool) {
    if (m.active && m.ring) rings.release(m.ring);
    m.active = false; m.group.visible = false; m.ring = null;
  }
  for (const p of pickupPool) { p.active = false; p.group.visible = false; }
}

function resetPlayer() {
  player.hp = player.maxHp;
  player.mp = player.maxMp;
  player.dead = false;
  player.deathT = 0;
  player.shieldHp = 0; player.shieldT = 0;
  player.iframeT = 0; player.dashT = 0; player.castAnimT = 0; player.hurtT = 0; player.flashT = 0;
  player.cd = { basic: 0, q: 0, e: 0, r: 0, dash: 0 };
  player.knock.set(0, 0, 0);
  player.group.position.set(0, 0, 8);
  player.facing = Math.PI;
  player.group.rotation.set(0, player.facing, 0);
  const parts = player.model.parts;
  if (parts.body) { parts.body.rotation.set(0, 0, 0); parts.body.position.y = 0; }
  shieldBubble.visible = false;
  mouseGround.set(0, 0, -4);
}

function startGame() {
  clearEntities();
  resetPlayer();
  G_.phase = 'playing';
  G_.time = 0; G_.kills = 0; G_.casts = 0;
  G_.damageDealt = 0; G_.damageTaken = 0;
  G_.winTimer = -1; G_.loseTimer = -1; G_.intermission = 0;
  frustumTarget = 28.5;
  camTarget.copy(player.group.position);
  ui.showGame();
  ui.setBoss(null);
  startWave(1);
}

function jumpToBoss() {
  clearEntities();
  G_.intermission = 0;
  G_.winTimer = -1;
  startWave(4);
}

function waveLabel() {
  if (G_.wave >= 4) return 'Boss 战';
  return `第 ${Math.max(1, G_.wave)} 波`;
}

function finishGame(victory) {
  G_.phase = victory ? 'victory' : 'defeat';
  mouseDown = false;
  ui.setBoss(null);
  ui.showResult(victory, {
    time: G_.time, kills: G_.kills,
    damageDealt: G_.damageDealt, damageTaken: G_.damageTaken,
    waveLabel: waveLabel(), casts: G_.casts,
  });
  if (victory) audio.victory();
}

// ---------------- 玩家更新 ----------------
function updatePlayer(dt) {
  const pos = player.group.position;
  for (const k of Object.keys(player.cd)) player.cd[k] = Math.max(0, player.cd[k] - dt);
  player.iframeT = Math.max(0, player.iframeT - dt);
  player.castAnimT = Math.max(0, player.castAnimT - dt);
  player.hurtT = Math.max(0, player.hurtT - dt);
  if (player.shieldT > 0) {
    player.shieldT -= dt;
    if (player.shieldT <= 0) player.shieldHp = 0;
  }
  player.mp = Math.min(player.maxMp, player.mp + 6.5 * dt);

  if (player.dead) {
    player.deathT += dt;
    const parts = player.model.parts;
    if (parts.body) {
      const t = Math.min(1, player.deathT * 1.6);
      parts.body.rotation.x = -easeOutCubic(t) * Math.PI / 2 * 0.94;
      parts.body.position.y = Math.sin(t * Math.PI) * 0.25;
    }
    shieldBubble.visible = false;
    return;
  }

  const moveDir = inputDirection();
  player.sprinting = keys.has('ShiftLeft') || keys.has('ShiftRight');
  player.moving = moveDir.lengthSq() > 0 || player.dashT > 0;

  if (player.dashT > 0) {
    player.dashT -= dt;
    pos.addScaledVector(player.dashDir, 27 * dt);
    particles.spawn(pos.x, 1.2, pos.z, rand(-0.5, 0.5), rand(0.1, 0.8), rand(-0.5, 0.5),
      { color: 0x22d3ee, life: 0.42, size: 0.6, gravity: 0, drag: 1 });
    particles.spawn(pos.x, 0.5, pos.z, rand(-0.5, 0.5), rand(0.4, 1.2), rand(-0.5, 0.5),
      { color: 0xa5f3fc, life: 0.38, size: 0.42, gravity: 0, drag: 1 });
  } else if (moveDir.lengthSq() > 0) {
    const speed = player.sprinting ? 9.6 : 7.0;
    pos.addScaledVector(moveDir, speed * dt);
    player.animPhase += dt * (player.sprinting ? 13 : 10.5);
  }
  // 击退衰减
  if (player.knock.lengthSq() > 0.01) {
    pos.addScaledVector(player.knock, dt);
    player.knock.multiplyScalar(Math.max(0, 1 - dt * 7));
  }
  resolveCollisions(pos, player.radius, world.colliders);

  // 朝向鼠标
  if (hasMouse || G_.phase === 'playing') {
    tmpV.subVectors(mouseGround, pos).setY(0);
    if (tmpV.lengthSq() > 1.2) {
      const targetFacing = Math.atan2(tmpV.x, tmpV.z);
      player.facing = lerpAngle(player.facing, targetFacing, Math.min(1, dt * 14));
    }
  }
  player.group.rotation.y = player.facing;

  if (mouseDown) tryBasicAttack();

  // 护盾气泡
  const shieldOn = player.shieldHp > 0 && player.shieldT > 0;
  shieldBubble.visible = shieldOn;
  if (shieldOn) {
    const u = shieldBubble.material.uniforms;
    u.uTime.value = G_.globalTime;
    u.uStrength.value = Math.min(1, u.uStrength.value + dt * 6) * clamp(player.shieldT / 0.45, 0.25, 1);
    shieldBubble.rotation.y += dt * 1.4;
  } else {
    shieldBubble.material.uniforms.uStrength.value = 0;
  }

  animateMage(dt);
  applyFlash(player, dt);
  if (player.external) {
    player.external.update(dt, player.moving ? 'run' : 'idle');
    if (player.castAnimT <= 0) player.external.play(player.moving ? 'run' : 'idle');
  }
}

function animateMage(dt) {
  const parts = player.model.parts;
  if (!parts.body) {
    // Tripo 静态模型（无骨骼）：整体 bob/摇摆/前倾/施法后坐掩盖僵硬感
    if (player.external && !player.external.hasAnimations) {
      const g = player.external.group;
      const t = G_.globalTime;
      const moving = player.moving;
      g.position.y = moving ? Math.abs(Math.sin(player.animPhase)) * 0.14 : Math.sin(t * 2.1) * 0.04 + 0.04;
      g.rotation.z = moving ? Math.sin(player.animPhase) * 0.07 : Math.sin(t * 1.7) * 0.02;
      g.rotation.x = player.dashT > 0 ? 0.34 : moving ? 0.12 : Math.sin(t * 1.4) * 0.02;
      if (player.castAnimT > 0) {
        const k = Math.sin((player.castAnimT / 0.45) * Math.PI);
        g.rotation.x -= 0.16 * k; // 施法后仰
        g.position.z = -0.12 * k;
        g.position.y += 0.05 * k;
      } else g.position.z = 0;
      player.group.visible = player.iframeT > 0 && player.dashT <= 0 ? Math.sin(t * 42) > -0.25 : true;
    }
    return;
  }
  const t = G_.globalTime;
  const moving = player.moving;
  // 浮动 + 法袍摆动
  const bob = moving
    ? Math.abs(Math.sin(player.animPhase)) * 0.13
    : Math.sin(t * 2.1) * 0.045 + 0.05;
  parts.body.position.y = bob;
  parts.body.rotation.z = moving ? Math.sin(player.animPhase) * 0.055 : Math.sin(t * 1.7) * 0.02;
  parts.body.rotation.x = player.dashT > 0 ? 0.38 : moving ? 0.10 : Math.sin(t * 1.4) * 0.02;
  if (parts.robe) {
    const flare = moving ? 1 + Math.sin(player.animPhase * 2) * 0.06 : 1 + Math.sin(t * 2.1) * 0.025;
    parts.robe.scale.set(flare, 1, flare);
  }
  if (parts.cape) parts.cape.rotation.x = 0.28 + (moving ? 0.38 + Math.sin(player.animPhase * 2) * 0.10 : Math.sin(t * 1.9) * 0.06);
  if (parts.scarfTail) parts.scarfTail.rotation.x = 0.35 + (moving ? 0.55 + Math.sin(player.animPhase * 2 + 1) * 0.16 : Math.sin(t * 2.3) * 0.10);
  if (parts.head) parts.head.rotation.y = Math.sin(t * 0.8) * 0.06;

  // 手臂：移动摆动 / 施法前指
  const swing = moving ? Math.sin(player.animPhase) * 0.55 : Math.sin(t * 2.1) * 0.08;
  parts.armL.rotation.x = swing;
  parts.armL.rotation.z = 0.25 + Math.sin(t * 1.8) * 0.05;
  if (player.castAnimT > 0) {
    const k = Math.sin((player.castAnimT / 0.45) * Math.PI);
    parts.armR.rotation.x = -1.45 * Math.min(1, k + 0.25);
    parts.armR.rotation.z = -0.1;
    parts.body.position.z = -0.10 * k; // 后坐
  } else {
    parts.armR.rotation.x = -swing * 0.8 - 0.25;
    parts.armR.rotation.z = -0.25;
    parts.body.position.z = 0;
  }
  // 水晶呼吸光
  if (parts.crystal) {
    parts.crystal.rotation.y += dt * 2.6;
    const pulse = 2.2 + Math.sin(t * 3.4) * 0.7 + (player.castAnimT > 0 ? 1.6 : 0);
    if (player.flashT <= 0) parts.crystalMat.emissiveIntensity = pulse;
    parts.staffGlow.material.opacity = 0.62 + Math.sin(t * 3.4) * 0.16;
  }
  // 无敌帧闪烁
  player.group.visible = player.iframeT > 0 && player.dashT <= 0
    ? Math.sin(t * 42) > -0.25
    : true;
}

// ---------------- 敌人 AI ----------------
function enemyMove(e, dirX, dirZ, speed, dt) {
  const slow = e.slowT > 0 ? 0.42 : 1;
  e.group.position.x += dirX * speed * slow * dt;
  e.group.position.z += dirZ * speed * slow * dt;
  e.moving = speed > 0.1;
  if (dirX !== 0 || dirZ !== 0) {
    const target = Math.atan2(dirX, dirZ);
    e.facing = lerpAngle(e.facing, target, Math.min(1, dt * 8));
  }
}

function updateEnemy(e, dt) {
  const pos = e.group.position;
  const pPos = player.group.position;
  applyFlash(e, dt);
  if (e.slowT > 0) e.slowT -= dt;

  if (e.state === 'spawning') {
    e.spawnT += dt;
    const t = clamp(e.spawnT / e.spawnDur, 0, 1);
    const s = easeOutCubic(t);
    e.group.scale.setScalar(Math.max(0.01, s));
    pos.y = (1 - s) * -0.4;
    updateEnemyBar(e);
    if (t >= 1) {
      e.state = 'active';
      e.group.scale.setScalar(1);
      pos.y = 0;
      if (e.portal) { portals.release(e.portal); e.portal = null; }
      rings.spawn(pos.x, pos.z, e.radius * 2.6, e.def.color, 0.45, { alpha: 0.8 });
    }
    return;
  }
  if (e.state === 'dying') {
    e.deathT += dt;
    const t = clamp(e.deathT / 0.5, 0, 1);
    e.group.scale.setScalar(Math.max(0.01, 1 - t * 0.85));
    pos.y = -t * 0.5;
    e.group.rotation.y += dt * 3.2;
    if (Math.random() < 0.6) {
      particles.spawn(pos.x + rand(-0.5, 0.5), rand(0.3, e.def.height * 0.7), pos.z + rand(-0.5, 0.5),
        rand(-0.6, 0.6), rand(1, 2.6), rand(-0.6, 0.6),
        { color: e.def.color, life: 0.6, size: 0.34, gravity: 1.5, drag: 1 });
    }
    if (t >= 1) removeEnemy(e);
    return;
  }

  // 冻结
  if (e.freezeT > 0) {
    e.freezeT -= dt;
    e.moving = false;
    if (Math.random() < 0.35) {
      particles.spawn(pos.x + rand(-0.6, 0.6), rand(0.2, e.def.height * 0.8), pos.z + rand(-0.6, 0.6),
        0, rand(0.2, 0.7), 0, { color: 0xbae6fd, life: 0.5, size: 0.3, gravity: 0 });
    }
    animateEnemy(e, dt, true);
    updateEnemyBar(e);
    return;
  }

  const dx = pPos.x - pos.x;
  const dz = pPos.z - pos.z;
  const dist = Math.hypot(dx, dz) || 0.001;
  const ux = dx / dist, uz = dz / dist;
  e.moving = false;
  e.attackCd -= dt;
  e.castCd -= dt;
  e.chargeCd -= dt;
  const canAct = G_.phase === 'playing' && !player.dead;

  if (e.type === 'skeleton') {
    if (e.mode === 'windup') {
      e.modeT -= dt;
      e.facing = lerpAngle(e.facing, Math.atan2(dx, dz), Math.min(1, dt * 6));
      if (e.modeT <= 0) {
        e.mode = 'recover'; e.modeT = 0.38;
        audio.swing();
        if (canAct && dist < 2.45) damagePlayer(e.def.dmg, pos, 4.5);
        if (e.external) e.external.play('attack', { loop: false, fade: 0.06 });
      }
    } else if (e.mode === 'recover') {
      e.modeT -= dt;
      if (e.modeT <= 0) e.mode = 'chase';
    } else if (canAct && dist < 1.85 && e.attackCd <= 0) {
      e.mode = 'windup'; e.modeT = 0.46;
      e.attackCd = 1.25;
    } else if (dist > 1.45) {
      enemyMove(e, ux, uz, e.def.speed, dt);
    } else {
      e.facing = lerpAngle(e.facing, Math.atan2(dx, dz), Math.min(1, dt * 8));
    }
  } else if (e.type === 'warlock') {
    e.strafeT -= dt;
    if (e.strafeT <= 0) { e.strafeT = rand(2.2, 4.2); e.strafeDir *= -1; }
    if (e.mode === 'windup') {
      e.modeT -= dt;
      e.facing = lerpAngle(e.facing, Math.atan2(dx, dz), Math.min(1, dt * 7));
      const parts = e.model.parts;
      if (parts.orb) parts.orb.scale.setScalar(1 + (0.62 - e.modeT) * 1.5);
      if (e.modeT <= 0) {
        e.mode = 'chase';
        e.castCd = rand(2.1, 2.7);
        if (parts.orb) parts.orb.scale.setScalar(1);
        if (canAct) {
          const lead = 0.32;
          tmpV.set(pPos.x + player.vel.x * lead - pos.x, 0, pPos.z + player.vel.z * lead - pos.z).normalize();
          const from = new THREE.Vector3(pos.x + tmpV.x * 0.7, 2.55, pos.z + tmpV.z * 0.7);
          spawnProjectile({ from, dir: tmpV.clone(), speed: 13.5, friendly: false, kind: 'shadow', dmg: e.def.dmg });
          audio.shadowBolt();
          particles.spray(from, tmpV, { count: 9, color: 0xa855f7, speed: 4, spread: 0.5, life: 0.35, size: 0.3 });
        }
        if (e.external) e.external.play('cast', { loop: false, fade: 0.06 });
      }
    } else {
      // 保持距离 + 横移走位
      let mx = 0, mz = 0;
      if (dist < 8.6) { mx -= ux; mz -= uz; }
      else if (dist > 13.5) { mx += ux; mz += uz; }
      mx += -uz * e.strafeDir * 0.75;
      mz += ux * e.strafeDir * 0.75;
      const ml = Math.hypot(mx, mz);
      if (ml > 0.05) enemyMove(e, mx / ml, mz / ml, e.def.speed, dt);
      e.facing = lerpAngle(e.facing, Math.atan2(dx, dz), Math.min(1, dt * 6));
      if (canAct && dist < 16.5 && e.castCd <= 0) {
        e.mode = 'windup'; e.modeT = 0.62;
      }
    }
  } else if (e.type === 'brute') {
    if (e.mode === 'chargeWindup') {
      e.modeT -= dt;
      e.facing = lerpAngle(e.facing, Math.atan2(dx, dz), Math.min(1, dt * 3.2));
      e.chargeDir.set(Math.sin(e.facing), 0, Math.cos(e.facing));
      // 预警带
      if (e.telegraph) {
        const len = 17;
        e.telegraph.visible = true;
        e.telegraph.scale.set(1, len, 1);
        e.telegraph.position.set(pos.x + e.chargeDir.x * len / 2, 0.08, pos.z + e.chargeDir.z * len / 2);
        e.telegraph.rotation.z = -e.facing;
        e.telegraph.material.opacity = 0.22 + Math.sin(G_.globalTime * 16) * 0.10;
      }
      if (Math.random() < 0.5) {
        particles.spawn(pos.x + rand(-0.9, 0.9), 0.15, pos.z + rand(-0.9, 0.9),
          rand(-0.5, 0.5), rand(0.6, 1.6), rand(-0.5, 0.5),
          { color: 0xfb923c, life: 0.45, size: 0.3, gravity: -2 });
      }
      if (e.modeT <= 0) {
        e.mode = 'charging'; e.modeT = 1.15;
        if (e.telegraph) e.telegraph.visible = false;
        audio.charge();
      }
    } else if (e.mode === 'charging') {
      e.modeT -= dt;
      const stepX = e.chargeDir.x * 16.5 * dt;
      const stepZ = e.chargeDir.z * 16.5 * dt;
      const nextX = pos.x + stepX, nextZ = pos.z + stepZ;
      let hitWall = Math.hypot(nextX, nextZ) > ARENA_RADIUS - 1.6;
      if (!hitWall) {
        for (const c of world.colliders) {
          if (Math.hypot(nextX - c.x, nextZ - c.z) < c.r + e.radius * 0.8) { hitWall = true; break; }
        }
      }
      if (hitWall) {
        e.mode = 'stun'; e.modeT = 1.8;
        e.chargeCd = 4.2;
        shake = Math.max(shake, 0.5);
        audio.explosion(false);
        ui.floatText(tmpV.set(pos.x, e.def.height + 0.6, pos.z), '眩晕!', 'crit');
        particles.burst(tmpV.set(pos.x, 1.2, pos.z), {
          count: 46, color: 0xfbbf24, color2: 0x94a3b8, speed: 5.5, up: 4, life: 0.8, size: 0.36, gravity: -6,
        });
        rings.spawn(pos.x, pos.z, 3.4, 0xfb923c, 0.5, { alpha: 0.9 });
      } else {
        pos.x = nextX; pos.z = nextZ;
        e.moving = true;
        e.animPhase += dt * 16;
        particles.spawn(pos.x - e.chargeDir.x * 1.2, 0.3, pos.z - e.chargeDir.z * 1.2,
          rand(-0.6, 0.6), rand(0.5, 1.8), rand(-0.6, 0.6),
          { color: 0x94a3b8, life: 0.55, size: 0.44, gravity: -1.5 });
        if (canAct && dist < e.radius + 1.15) {
          damagePlayer(26, pos, 11);
          e.mode = 'recover'; e.modeT = 0.9;
          e.chargeCd = 4.2;
        } else if (e.modeT <= 0) {
          e.mode = 'stun'; e.modeT = 1.0; // 冲锋落空硬直
          e.chargeCd = 4.2;
          ui.floatText(tmpV.set(pos.x, e.def.height + 0.6, pos.z), '落空!', '');
        }
      }
    } else if (e.mode === 'stun') {
      e.modeT -= dt;
      if (Math.random() < 0.3) {
        particles.spawn(pos.x + rand(-0.7, 0.7), e.def.height + 0.3, pos.z + rand(-0.7, 0.7),
          rand(-0.4, 0.4), rand(0.3, 0.9), rand(-0.4, 0.4),
          { color: 0xfbbf24, life: 0.55, size: 0.32, gravity: 0 });
      }
      if (e.modeT <= 0) e.mode = 'chase';
    } else if (e.mode === 'slamWindup') {
      e.modeT -= dt;
      if (e.modeT <= 0) {
        e.mode = 'recover'; e.modeT = 0.7;
        shake = Math.max(shake, 0.4);
        audio.explosion(false);
        rings.spawn(pos.x, pos.z, 3.6, 0xfb923c, 0.45, { alpha: 1 });
        particles.burst(tmpV.set(pos.x, 0.5, pos.z), {
          count: 42, color: 0xfb923c, color2: 0x94a3b8, speed: 6.5, up: 3.6, life: 0.7, size: 0.38, gravity: -7,
        });
        if (canAct && dist < 3.7) damagePlayer(e.def.dmg, pos, 7);
      }
    } else if (e.mode === 'recover') {
      e.modeT -= dt;
      if (e.modeT <= 0) e.mode = 'chase';
    } else {
      if (canAct && dist >= 5.5 && dist <= 16 && e.chargeCd <= 0) {
        e.mode = 'chargeWindup'; e.modeT = 0.78;
        audio.charge();
      } else if (canAct && dist < 3.1 && e.attackCd <= 0) {
        e.mode = 'slamWindup'; e.modeT = 0.52;
        e.attackCd = 2.0;
      } else if (dist > 2.3) {
        enemyMove(e, ux, uz, e.def.speed, dt);
      } else {
        e.facing = lerpAngle(e.facing, Math.atan2(dx, dz), Math.min(1, dt * 5));
      }
    }
  } else if (e.type === 'boss') {
    const speedMul = e.enraged ? 1.38 : 1;
    if (e.mode === 'slamWindup') {
      e.modeT -= dt;
      if (e.modeT <= 0) {
        e.mode = 'chase';
        shake = Math.max(shake, 0.65);
        audio.explosion(true);
        rings.spawn(pos.x, pos.z, 5.6, 0xa78bfa, 0.55, { alpha: 1 });
        particles.burst(tmpV.set(pos.x, 0.6, pos.z), {
          count: 70, color: 0xa78bfa, color2: 0x22d3ee, speed: 8, up: 4.5, life: 0.85, size: 0.42, gravity: -6,
        });
        if (canAct && dist < 5.8) damagePlayer(22, pos, 9);
      }
    } else {
      if (dist > 5.2) enemyMove(e, ux, uz, e.def.speed * speedMul, dt);
      else e.facing = lerpAngle(e.facing, Math.atan2(dx, dz), Math.min(1, dt * 4));
      if (canAct && dist < 5.6 && e.attackCd <= 0) {
        e.mode = 'slamWindup'; e.modeT = 0.62;
        e.attackCd = 3.2;
        rings.spawn(pos.x, pos.z, 5.6, 0xef4444, 0.62, { fill: 1, alpha: 0.85, hold: false });
      }
    }
    // 技能循环
    if (canAct) {
      e.abilityCd -= dt;
      if (e.barrageT >= 0) {
        e.barrageT -= dt;
        if (e.barrageT < 0) bossBarrage(e, Math.PI / 18);
      }
      if (e.abilityCd <= 0) {
        e.abilityCd = e.enraged ? 3.4 : 4.4;
        const ability = e.abilityIndex % 3;
        e.abilityIndex++;
        if (ability === 0) {
          bossBarrage(e, 0);
          e.barrageT = 0.55;
          ui.floatText(tmpV.set(pos.x, e.def.height + 0.7, pos.z), '环形弹幕', 'arcane');
        } else if (ability === 1) {
          const minions = enemies.filter((o) => o !== e && !o.dead).length;
          if (minions < 6) {
            for (let i = 0; i < 3; i++) {
              const a = rand(TAU);
              spawnEnemy('skeleton', {
                x: clamp(pos.x + Math.cos(a) * rand(4, 7), -22, 22),
                z: clamp(pos.z + Math.sin(a) * rand(4, 7), -22, 22),
              });
            }
            ui.floatText(tmpV.set(pos.x, e.def.height + 0.7, pos.z), '召唤亡灵', 'arcane');
            audio.horn(true);
          } else {
            bossBarrage(e, 0.2);
          }
        } else {
          for (let i = 0; i < (e.enraged ? 5 : 4); i++) {
            const a = rand(TAU);
            const r = i === 0 ? 0 : rand(2.5, 6);
            spawnMeteor(pPos.x + Math.cos(a) * r, pPos.z + Math.sin(a) * r,
              { warn: 1.05 + i * 0.14, dmg: 24, radius: 3.6, friendly: false });
          }
          ui.floatText(tmpV.set(pos.x, e.def.height + 0.7, pos.z), '奥术陨星', 'arcane');
          audio.meteorWarn();
        }
        if (e.external) e.external.play('cast', { loop: false, fade: 0.08 });
      }
    }
  }

  // 击退
  if (e.knock.lengthSq() > 0.01) {
    pos.x += e.knock.x * dt;
    pos.z += e.knock.z * dt;
    e.knock.multiplyScalar(Math.max(0, 1 - dt * 6.5));
  }
  if (e.mode !== 'charging') resolveCollisions(pos, e.radius, world.colliders);
  e.group.rotation.y = e.facing;
  if (e.moving) e.animPhase += dt * (e.type === 'boss' ? 5 : e.type === 'brute' ? 7.5 : 10);
  animateEnemy(e, dt, false);
  updateEnemyBar(e);
  if (e.external) {
    e.external.update(dt, e.moving ? 'run' : 'idle');
    if (e.mode === 'chase') e.external.play(e.moving ? 'run' : 'idle');
  }
}

function bossBarrage(e, angleOffset) {
  const pos = e.group.position;
  const count = e.enraged ? 22 : 18;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + angleOffset;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    spawnProjectile({
      from: new THREE.Vector3(pos.x + dir.x * 2.2, 3.1, pos.z + dir.z * 2.2),
      dir, speed: 11.5, friendly: false, kind: 'shadow', dmg: 11,
    });
  }
  audio.shadowBolt();
  particles.burst(tmpV.set(pos.x, 3.1, pos.z), {
    count: 40, color: 0xa855f7, color2: 0x22d3ee, speed: 6, up: 1.5, life: 0.55, size: 0.36, gravity: 0, drag: 1.4,
  });
}

function updateEnemyBar(e) {
  if (!e.bar) return;
  tmpV.set(e.group.position.x, e.def.height + 0.62, e.group.position.z);
  ui.setBar(e.bar, tmpV, e.hp / e.maxHp);
}

// 分离 steering：避免敌人重叠
function separateEnemies(dt) {
  const actives = enemies.filter((e) => e.state === 'active' && !e.dead);
  for (let i = 0; i < actives.length; i++) {
    for (let j = i + 1; j < actives.length; j++) {
      const a = actives[i], b = actives[j];
      const dx = b.group.position.x - a.group.position.x;
      const dz = b.group.position.z - a.group.position.z;
      const minDist = a.radius + b.radius + 0.25;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDist * minDist && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const push = ((minDist - d) / d) * 0.5 * Math.min(1, dt * 9);
        const aWeight = a.type === 'boss' ? 0 : b.type === 'boss' ? 1 : 0.5;
        a.group.position.x -= dx * push * aWeight * 2 * 0.5;
        a.group.position.z -= dz * push * aWeight * 2 * 0.5;
        b.group.position.x += dx * push * (1 - aWeight) * 2 * 0.5;
        b.group.position.z += dz * push * (1 - aWeight) * 2 * 0.5;
      }
    }
  }
  // 与玩家保持最小距离（Boss/蛮兽冲锋除外）
  for (const e of actives) {
    if (e.mode === 'charging') continue;
    const dx = e.group.position.x - player.group.position.x;
    const dz = e.group.position.z - player.group.position.z;
    const minDist = e.radius + player.radius + 0.12;
    const d = Math.hypot(dx, dz);
    if (d < minDist && d > 0.001) {
      e.group.position.x = player.group.position.x + (dx / d) * minDist;
      e.group.position.z = player.group.position.z + (dz / d) * minDist;
    }
  }
}

function animateEnemy(e, dt, frozen) {
  const parts = e.model.parts;
  if (!parts.body) {
    // Tripo 静态模型：整体 bob/摇摆，蓄力后仰、挥砍前扑
    if (e.external && !e.external.hasAnimations && !frozen) {
      const g = e.external.group;
      const t = G_.globalTime + e.animPhase;
      const moving = e.moving;
      g.position.y = moving ? Math.abs(Math.sin(e.animPhase)) * 0.10 : Math.sin(t * 2.4) * 0.03;
      g.rotation.z = moving ? Math.sin(e.animPhase) * 0.08 : Math.sin(t * 1.8) * 0.03;
      const windup = e.mode === 'windup' || e.mode === 'slamWindup' || e.mode === 'chargeWindup';
      g.rotation.x = windup ? -0.22 : e.mode === 'recover' ? 0.30 : moving ? 0.10 : 0.02;
      g.position.z = e.mode === 'recover' ? 0.18 : 0;
    }
    return;
  }
  const t = G_.globalTime + e.animPhase;
  const moving = e.moving && !frozen;
  const windup = e.mode === 'windup' || e.mode === 'slamWindup' || e.mode === 'chargeWindup';

  if (e.type === 'skeleton') {
    parts.body.position.y = moving ? Math.abs(Math.sin(e.animPhase)) * 0.09 : Math.sin(t * 2.4) * 0.03;
    parts.body.rotation.z = moving ? Math.sin(e.animPhase) * 0.07 : 0;
    const swing = moving ? Math.sin(e.animPhase) * 0.75 : Math.sin(t * 2.2) * 0.08;
    if (parts.legL) parts.legL.rotation.x = swing;
    if (parts.legR) parts.legR.rotation.x = -swing;
    if (parts.armL) parts.armL.rotation.x = -swing * 0.7 - 0.35;
    if (parts.armR) {
      if (e.mode === 'windup') parts.armR.rotation.x = lerp(parts.armR.rotation.x, -2.5, Math.min(1, dt * 12));
      else if (e.mode === 'recover') parts.armR.rotation.x = lerp(parts.armR.rotation.x, 0.9, Math.min(1, dt * 18));
      else parts.armR.rotation.x = swing * 0.7 - 0.3;
    }
    if (parts.head) parts.head.rotation.z = Math.sin(t * 1.8) * 0.09;
  } else if (e.type === 'warlock') {
    parts.body.position.y = 0.35 + Math.sin(t * 2.0) * 0.14;
    parts.body.rotation.z = Math.sin(t * 1.6) * 0.045;
    parts.body.rotation.x = moving ? 0.14 : 0.04;
    if (parts.armL) parts.armL.rotation.x = Math.sin(t * 2.2) * 0.22 - 0.3;
    if (parts.armR) {
      parts.armR.rotation.x = e.mode === 'windup'
        ? lerp(parts.armR.rotation.x, -1.7, Math.min(1, dt * 10))
        : Math.cos(t * 2.2) * 0.22 - 0.35;
    }
    if (parts.orb) {
      parts.orb.rotation.y += dt * 3.4;
      if (e.flashT <= 0) parts.orbMat.emissiveIntensity = 2.4 + Math.sin(t * 4.2) * 0.8 + (e.mode === 'windup' ? 1.8 : 0);
      parts.orbGlow.material.opacity = 0.68 + Math.sin(t * 4.2) * 0.18;
    }
    if (moving && Math.random() < 0.4) {
      particles.spawn(e.group.position.x + rand(-0.4, 0.4), 0.35, e.group.position.z + rand(-0.4, 0.4),
        rand(-0.3, 0.3), rand(0.4, 1.0), rand(-0.3, 0.3),
        { color: 0xa855f7, life: 0.55, size: 0.34, gravity: 0.8 });
    }
  } else if (e.type === 'brute') {
    const stun = e.mode === 'stun';
    parts.body.position.y = moving ? Math.abs(Math.sin(e.animPhase)) * 0.11 : Math.sin(t * 1.8) * 0.03;
    parts.body.rotation.z = stun ? Math.sin(t * 5.5) * 0.10 : moving ? Math.sin(e.animPhase) * 0.06 : 0;
    parts.body.rotation.x = e.mode === 'chargeWindup' ? 0.30 : e.mode === 'charging' ? 0.42 : moving ? 0.10 : 0.03;
    const swing = moving ? Math.sin(e.animPhase) * 0.6 : Math.sin(t * 1.8) * 0.06;
    if (parts.legL) parts.legL.rotation.x = swing;
    if (parts.legR) parts.legR.rotation.x = -swing;
    if (parts.armL) parts.armL.rotation.x = e.mode === 'slamWindup' ? lerp(parts.armL.rotation.x, -2.3, Math.min(1, dt * 9)) : -swing * 0.8;
    if (parts.armR) parts.armR.rotation.x = e.mode === 'slamWindup' ? lerp(parts.armR.rotation.x, -2.3, Math.min(1, dt * 9)) : swing * 0.8;
    if (e.mode === 'chargeWindup') {
      parts.body.position.y += Math.abs(Math.sin(t * 17)) * 0.06; // 刨地蓄力
    }
    if (parts.head) parts.head.rotation.z = stun ? Math.sin(t * 4.6) * 0.22 : 0;
  } else if (e.type === 'boss') {
    parts.body.position.y = 0.55 + Math.sin(t * 1.35) * 0.22;
    parts.body.rotation.y = Math.sin(t * 0.7) * 0.05;
    const armSwing = moving ? Math.sin(e.animPhase) * 0.22 : Math.sin(t * 1.5) * 0.09;
    if (parts.armL) {
      parts.armL.rotation.x = e.mode === 'slamWindup' ? lerp(parts.armL.rotation.x, -2.2, Math.min(1, dt * 7)) : armSwing;
      parts.armL.position.y = 3.35 + Math.sin(t * 1.6) * 0.16;
    }
    if (parts.armR) {
      parts.armR.rotation.x = e.mode === 'slamWindup' ? lerp(parts.armR.rotation.x, -2.2, Math.min(1, dt * 7)) : -armSwing;
      parts.armR.position.y = 3.35 + Math.cos(t * 1.6) * 0.16;
    }
    if (parts.core) {
      parts.core.rotation.y += dt * (e.enraged ? 4.2 : 2.2);
      const s = 1 + Math.sin(t * (e.enraged ? 6.5 : 3.6)) * 0.10;
      parts.core.scale.set(s, 1.55 * s, s);
      if (e.flashT <= 0) parts.coreMat.emissiveIntensity = (e.enraged ? 3.4 : 2.8) + Math.sin(t * 4.4) * 0.7;
      parts.coreGlow.material.opacity = 0.72 + Math.sin(t * 4.4) * 0.18;
    }
    if (parts.ring) { parts.ring.rotation.z += dt * 0.9; parts.ring.position.y = 0.35 + Math.sin(t * 1.8) * 0.08; }
    if (parts.ring2) { parts.ring2.rotation.z -= dt * 1.3; }
    if (parts.shards) {
      parts.shards.forEach((s, i) => {
        s.position.y = 0.55 + (i % 2) * 0.35 + Math.sin(t * 2 + i * 1.7) * 0.14;
        s.rotation.y += dt * 1.4;
      });
    }
    if (parts.head) parts.head.rotation.y = Math.sin(t * 0.9) * 0.10;
  }
  if (frozen && parts.body) parts.body.rotation.z = 0;
}

// ---------------- 投射物 / 陨石 / 拾取更新 ----------------
function explodeFireball(p) {
  const pos = p.pos;
  particles.burst(tmpV.set(pos.x, Math.max(0.7, pos.y), pos.z), {
    count: 34, color: 0xfb923c, color2: 0xfbbf24, speed: 6, up: 3.6, life: 0.62, size: 0.4, gravity: -5, drag: 1.5,
  });
  rings.spawn(pos.x, pos.z, 2.5, 0xfb923c, 0.42, { alpha: 0.95 });
  audio.explosion(false);
  tmpV2.copy(p.vel).setY(0).normalize();
  for (const e of [...enemies]) {
    if (e.dead || e.state === 'spawning') continue;
    const d = Math.hypot(e.group.position.x - pos.x, e.group.position.z - pos.z);
    if (d <= 2.35 + e.radius) {
      const falloff = d < 1.1 ? 1 : 0.62;
      damageEnemy(e, p.dmg * falloff, {
        crit: !!p.crit && falloff === 1, knockDir: tmpV2, knockForce: 4.2, kind: 'fire',
      });
    }
  }
}

function updateProjectiles(dt) {
  for (const p of projectilePool) {
    if (!p.active) continue;
    p.life -= dt;
    p.pos.addScaledVector(p.vel, dt);
    p.core.rotation.z += dt * 9;
    // 拖尾
    const trailColor = p.kind === 'fire' ? (Math.random() < 0.5 ? 0xfb923c : 0xfbbf24) : 0xa855f7;
    particles.spawn(p.pos.x, p.pos.y, p.pos.z,
      rand(-0.5, 0.5), rand(-0.2, 0.9), rand(-0.5, 0.5),
      { color: trailColor, life: 0.38, size: 0.42, gravity: 0.6, drag: 1.4 });
    let done = p.life <= 0;
    const distCenter = Math.hypot(p.pos.x, p.pos.z);
    if (!done && distCenter > ARENA_RADIUS + 1.5) done = true;
    if (!done) {
      for (const c of world.colliders) {
        if (Math.hypot(p.pos.x - c.x, p.pos.z - c.z) < c.r * 0.72) { done = true; break; }
      }
    }
    if (!done && p.friendly) {
      for (const e of enemies) {
        if (e.dead || e.state === 'spawning') continue;
        const d = Math.hypot(e.group.position.x - p.pos.x, e.group.position.z - p.pos.z);
        if (d < e.radius + 0.52) { done = true; break; }
      }
      if (done) explodeFireball(p);
    } else if (!done && !p.friendly) {
      const d = Math.hypot(player.group.position.x - p.pos.x, player.group.position.z - p.pos.z);
      if (d < player.radius + 0.42 && G_.phase === 'playing') {
        damagePlayer(p.dmg, p.pos, 3.2);
        done = true;
      }
      if (done) {
        particles.burst(tmpV.copy(p.pos), {
          count: 20, color: 0xa855f7, color2: 0xd8b4fe, speed: 4, up: 2.4, life: 0.5, size: 0.36, gravity: -2,
        });
      }
    } else if (done && p.friendly && p.life > 0) {
      explodeFireball(p);
    }
    if (done) { p.active = false; p.group.visible = false; }
  }
}

function updateMeteors(dt) {
  for (const m of meteorPool) {
    if (!m.active) continue;
    m.t += dt;
    if (m.state === 'warn') {
      if (m.ring) m.ring.mat.uniforms.uProgress.value = clamp(m.t / m.warn, 0, 1);
      if (m.t >= m.warn) {
        m.state = 'fall';
        m.t = 0;
        m.group.visible = true;
        m.group.position.set(m.x - 5.5, 15.5, m.z - 5.5);
        audio.meteorFall();
      }
    } else if (m.state === 'fall') {
      const t = clamp(m.t / m.fall, 0, 1);
      const e = t * t;
      m.group.position.set(
        lerp(m.x - 5.5, m.x, e),
        lerp(15.5, 0.75, e),
        lerp(m.z - 5.5, m.z, e),
      );
      m.rock.rotation.x += dt * 7;
      m.rock.rotation.y += dt * 5;
      particles.spawn(m.group.position.x, m.group.position.y, m.group.position.z,
        rand(-0.8, 0.8), rand(0.5, 2), rand(-0.8, 0.8),
        { color: Math.random() < 0.5 ? 0xfb923c : 0xfbbf24, life: 0.5, size: 0.55, gravity: 0, drag: 0.8 });
      if (t >= 1) {
        // 撞击
        m.active = false;
        m.group.visible = false;
        if (m.ring) { rings.release(m.ring); m.ring = null; }
        particles.burst(tmpV.set(m.x, 0.8, m.z), {
          count: 85, color: 0xfb923c, color2: 0xfbbf24, speed: 9, up: 6.5, life: 0.95, size: 0.46, gravity: -7.5, drag: 1.2,
        });
        particles.burst(tmpV.set(m.x, 0.5, m.z), {
          count: 30, color: 0x94a3b8, speed: 5, up: 3, life: 0.9, size: 0.5, gravity: -4, drag: 1.6,
        });
        rings.spawn(m.x, m.z, m.radius * 1.25, 0xfb923c, 0.6, { alpha: 1 });
        audio.explosion(true);
        const distToPlayer = Math.hypot(player.group.position.x - m.x, player.group.position.z - m.z);
        shake = Math.max(shake, clamp(1.05 - distToPlayer * 0.045, 0.18, 0.95));
        if (m.friendly) {
          for (const en of [...enemies]) {
            if (en.dead || en.state === 'spawning') continue;
            const d = Math.hypot(en.group.position.x - m.x, en.group.position.z - m.z);
            if (d <= m.radius + en.radius) {
              tmpV2.set(en.group.position.x - m.x, 0, en.group.position.z - m.z).normalize();
              const crit = Math.random() < 0.16;
              damageEnemy(en, m.dmg * (d < m.radius * 0.55 ? 1 : 0.7) * (crit ? 1.8 : 1),
                { crit, knockDir: tmpV2, knockForce: 8, kind: 'fire' });
            }
          }
        } else if (G_.phase === 'playing' && distToPlayer <= m.radius) {
          damagePlayer(m.dmg, tmpV.set(m.x, 0, m.z), 8);
        }
      }
    }
  }
}

function updatePickups(dt) {
  const pPos = player.group.position;
  for (const p of pickupPool) {
    if (!p.active) continue;
    p.life -= dt;
    if (p.life <= 0) { p.active = false; p.group.visible = false; continue; }
    p.core.rotation.y += dt * 3.2;
    const pos = p.group.position;
    const d = Math.hypot(pPos.x - pos.x, pPos.z - pos.z);
    if (G_.phase === 'playing' && !player.dead && d < 3.4) {
      const pull = (3.4 - d) * 7 * dt;
      pos.x += ((pPos.x - pos.x) / (d || 1)) * pull;
      pos.z += ((pPos.z - pos.z) / (d || 1)) * pull;
    }
    pos.y = 0.85 + Math.sin(G_.globalTime * 3 + p.phase) * 0.16;
    p.group.visible = p.life > 2.5 || Math.sin(G_.globalTime * 14) > -0.2;
    if (Math.random() < 0.25) {
      particles.spawn(pos.x, pos.y - 0.25, pos.z, rand(-0.3, 0.3), rand(0.5, 1.2), rand(-0.3, 0.3),
        { color: p.kind === 'hp' ? 0x4ade80 : 0x38bdf8, life: 0.55, size: 0.3, gravity: 1 });
    }
    if (G_.phase === 'playing' && !player.dead && d < 1.05) {
      p.active = false;
      p.group.visible = false;
      if (p.kind === 'hp') {
        healPlayer(24);
        audio.pickup(true);
        particles.burst(tmpV.set(pPos.x, 1.3, pPos.z), {
          count: 24, color: 0x4ade80, color2: 0xbbf7d0, speed: 2.6, up: 3, life: 0.65, size: 0.34, gravity: 1.5,
        });
      } else {
        player.mp = Math.min(player.maxMp, player.mp + 34);
        ui.floatText(tmpV.set(pPos.x, 2.7, pPos.z), '+34 法力', 'mana');
        audio.pickup(false);
        particles.burst(tmpV.set(pPos.x, 1.3, pPos.z), {
          count: 24, color: 0x38bdf8, color2: 0xbae6fd, speed: 2.6, up: 3, life: 0.65, size: 0.34, gravity: 1.5,
        });
      }
    }
  }
}

// ---------------- 游戏流程更新 ----------------
const prevPlayerPos = new THREE.Vector3();
function updateGame(dt) {
  G_.time += dt;
  prevPlayerPos.copy(player.group.position);
  updatePlayer(dt);
  if (dt > 0) {
    player.vel.subVectors(player.group.position, prevPlayerPos).divideScalar(dt);
    player.vel.y = 0;
  }

  // 出怪
  if (G_.spawnQueue.length > 0) {
    G_.spawnTimer -= dt;
    if (G_.spawnTimer <= 0) {
      G_.spawnTimer = 1.05;
      spawnEnemy(G_.spawnQueue.shift());
    }
  }
  // 波间休整
  if (G_.intermission > 0) {
    G_.intermission -= dt;
    if (G_.intermission <= 0 && G_.phase === 'playing') startWave(G_.wave + 1);
  }
  // 胜利延迟结算
  if (G_.winTimer > 0) {
    G_.winTimer -= dt;
    if (G_.winTimer <= 0 && G_.phase === 'playing') finishGame(true);
  }
  // 波次肃清判定
  if (G_.phase === 'playing' && G_.wave >= 1 && G_.wave <= 3 &&
      G_.spawnQueue.length === 0 && G_.intermission <= 0 && G_.winTimer < 0 &&
      enemies.every((e) => e.dead)) {
    G_.intermission = 3.8;
    healPlayer(34);
    player.mp = Math.min(player.maxMp, player.mp + 55);
    if (G_.wave < 3) {
      ui.banner('波次肃清', '短暂休整，恢复生命与法力', { dur: 2.8 });
    } else {
      ui.banner('守望者将至', '抓紧时间恢复状态', { danger: true, dur: 3.2 });
    }
    audio.pickup(true);
  }

  for (const e of [...enemies]) updateEnemy(e, dt);
  separateEnemies(dt);
  updateProjectiles(dt);
  updateMeteors(dt);
  updatePickups(dt);
}

function syncHUD() {
  ui.setVitals(player.hp, player.maxHp, player.mp, player.maxMp, player.shieldHp);
  ui.setSkill('basic', player.cd.basic, SKILLS.basic.cd, 0, player.mp);
  ui.setSkill('q', player.cd.q, SKILLS.q.cd, SKILLS.q.cost, player.mp);
  ui.setSkill('e', player.cd.e, SKILLS.e.cd, SKILLS.e.cost, player.mp);
  ui.setSkill('r', player.cd.r, SKILLS.r.cd, SKILLS.r.cost, player.mp);
  ui.setSkill('dash', player.cd.dash, SKILLS.dash.cd, 0, player.mp);
  ui.setWave(waveLabel(), aliveEnemyCount(), G_.kills);
  if (G_.boss && !G_.boss.dead) ui.setBoss(G_.boss.hp / G_.boss.maxHp, G_.boss.enraged);
  else if (G_.wave >= 4) ui.setBoss(null);
}

// ---------------- 相机更新 ----------------
function updateCamera(dt) {
  let desired;
  if (G_.phase === 'menu') {
    const a = G_.globalTime * 0.07;
    desired = tmpV.set(Math.sin(a) * 3.5, 0, 2.5 + Math.cos(a) * 2.5);
    frustumTarget = 34;
  } else {
    desired = tmpV.copy(player.group.position);
    // 朝鼠标方向轻微 look-ahead
    tmpV2.subVectors(mouseGround, player.group.position).setY(0);
    const len = tmpV2.length();
    if (len > 0.5) desired.addScaledVector(tmpV2.normalize(), Math.min(3.0, len * 0.14));
  }
  const k = 1 - Math.exp(-dt * (G_.phase === 'menu' ? 1.6 : 5.2));
  camTarget.lerp(desired, k);
  frustumSize = lerp(frustumSize, frustumTarget, Math.min(1, dt * 6));
  updateCameraFrustum();
  shake = Math.max(0, shake - dt * 2.6);
  const shX = (Math.random() - 0.5) * shake * 0.85;
  const shY = (Math.random() - 0.5) * shake * 0.6;
  camera.position.copy(camTarget).add(CAM_OFFSET);
  camera.position.x += shX;
  camera.position.y += shY;
  camera.lookAt(camTarget.x + shX * 0.4, 0.6, camTarget.z);
  updateMouseGround();
  // 瞄准环
  const showAim = G_.phase === 'playing' && !player.dead;
  aimRing.visible = showAim;
  aimDot.visible = showAim;
  if (showAim) {
    const c = clampToArena(mouseGround.x, mouseGround.z, 0.6);
    aimRing.position.set(c.x, 0.09, c.z);
    aimDot.position.set(c.x, 0.28, c.z);
    const s = 1 + Math.sin(G_.globalTime * 5.2) * 0.13;
    aimRing.scale.setScalar(s);
    aimRing.rotation.z = G_.globalTime * 1.6;
  }
}

// ---------------- 主循环 ----------------
const clock = new THREE.Clock();
let hudTimer = 0;
let frameCount = 0;
let dynFrames = 0;
let dynLastCheck = performance.now();
renderer.shadowMap.autoUpdate = false;
function updatePhase(dt) {
  if (G_.phase === 'playing') {
    updateGame(dt);
  } else if (G_.phase === 'menu') {
    player.facing = lerpAngle(player.facing, Math.PI * 0.25, Math.min(1, dt * 2));
    player.group.rotation.y = player.facing;
    animateMage(dt);
    applyFlash(player, dt);
    if (player.external) { player.external.update(dt, 'idle'); player.external.play('idle'); }
    if (Math.random() < 0.3) {
      const a = rand(TAU), r = rand(2, 9);
      particles.spawn(Math.cos(a) * r, rand(0.3, 2.4), 4 + Math.sin(a) * r,
        rand(-0.3, 0.3), rand(0.4, 1.1), rand(-0.3, 0.3),
        { color: Math.random() < 0.5 ? 0x22d3ee : 0xa78bfa, life: 1.1, size: 0.3, gravity: 0.7 });
    }
  } else if (G_.phase === 'defeat') {
    updatePlayer(dt);
    for (const e of [...enemies]) updateEnemy(e, dt);
    separateEnemies(dt);
    updateProjectiles(dt);
    updateMeteors(dt);
    updatePickups(dt);
    if (G_.loseTimer > 0) {
      G_.loseTimer -= dt;
      if (G_.loseTimer <= 0) finishGame(false);
    }
  } else if (G_.phase === 'victory') {
    animateMage(dt);
    applyFlash(player, dt);
    for (const e of [...enemies]) updateEnemy(e, dt);
    updateProjectiles(dt);
    updatePickups(dt);
    if (Math.random() < 0.5) {
      const a = rand(TAU), r = rand(1, 8);
      particles.spawn(player.group.position.x + Math.cos(a) * r, rand(0.5, 4.5),
        player.group.position.z + Math.sin(a) * r,
        rand(-0.4, 0.4), rand(0.8, 2), rand(-0.4, 0.4),
        { color: choice([0x22d3ee, 0xa78bfa, 0xfbbf24]), life: 1.2, size: 0.34, gravity: 0.6 });
    }
  }
}

function animate() {
  requestAnimationFrame(animate);
  const rawDelta = clock.getDelta();
  if (rawDelta > 0) G_.fps = lerp(G_.fps, 1 / Math.max(rawDelta, 1 / 240), 1 - Math.exp(-rawDelta * 2.5));

  if (G_.phase !== 'paused') {
    // 子步进：低帧率（软件渲染/弱设备）时游戏逻辑仍按真实时间推进，不慢动作
    const frameDt = Math.min(rawDelta, 0.5);
    const steps = Math.max(1, Math.ceil(frameDt / (1 / 30)));
    const dt = frameDt / steps;
    for (let i = 0; i < steps; i++) {
      G_.globalTime += dt;
      updatePhase(dt);
      if (G_.phase === 'paused') break;
    }
    world.update(frameDt, G_.globalTime, player.group.position);
    particles.update(frameDt);
    rings.update(frameDt);
    portals.update(frameDt, camera, G_.globalTime);
    updateCamera(frameDt);
    hudTimer -= frameDt;
    if (G_.phase !== 'menu' && hudTimer <= 0) { hudTimer = 0.05; syncHUD(); }
    ui.update(frameDt, camera, window.innerWidth, window.innerHeight);
  }
  frameCount++;
  if (frameCount % 2 === 0 || G_.phase === 'paused') renderer.shadowMap.needsUpdate = true;
  // 动态分辨率：持续低帧率时逐步降像素比，保流畅优先
  dynFrames++;
  const nowMs = performance.now();
  if (nowMs - dynLastCheck > 2500) {
    const avgFps = (dynFrames * 1000) / (nowMs - dynLastCheck);
    dynFrames = 0;
    dynLastCheck = nowMs;
    if (avgFps < 24 && pixelRatio > 0.6) {
      pixelRatio = Math.max(0.6, pixelRatio - 0.2);
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(window.innerWidth, window.innerHeight);
    }
  }
  renderer.render(scene, camera);
}

// ---------------- 测试钩子 ----------------
window.__game = {
  ready: false,
  version: VERSION,
  state() {
    return {
      phase: G_.phase,
      wave: G_.wave,
      playerHp: Math.round(player.hp),
      playerMp: Math.round(player.mp),
      playerPos: {
        x: Math.round(player.group.position.x * 100) / 100,
        z: Math.round(player.group.position.z * 100) / 100,
      },
      enemyCount: aliveEnemyCount(),
      bossHp: G_.boss && !G_.boss.dead ? Math.max(0, Math.round(G_.boss.hp)) : null,
      kills: G_.kills,
      fps: Math.round(G_.fps),
      externalModels: enemies.filter((e) => e.external && !e.dead).length,
      playerExternal: !!player.external,
      crystalsReplaced: !!world.crystalsReplaced,
    };
  },
  start() { audio.init(); startGame(); },
  debugTeleport(x, z) { player.group.position.set(Number(x) || 0, 0, Number(z) || 0); return this.state().playerPos; },
  debugZoom(size) { frustumTarget = clamp(Number(size) || 28.5, 10, 47); frustumSize = frustumTarget; return frustumTarget; },
  castSkill(key) { return castSkill(String(key).toLowerCase()); },
  basicAttack() { return tryBasicAttack(); },
  debugSpawnBoss() {
    if (G_.phase === 'menu' || G_.phase === 'victory' || G_.phase === 'defeat') startGame();
    if (G_.phase === 'paused') { G_.phase = 'playing'; ui.showPause(false); }
    jumpToBoss();
  },
  debugKillAllEnemies() {
    G_.spawnQueue = [];
    let count = 0;
    for (const e of [...enemies]) {
      if (e.dead) continue;
      if (e.state === 'spawning') {
        e.state = 'active';
        e.group.scale.setScalar(1);
        if (e.portal) { portals.release(e.portal); e.portal = null; }
      }
      damageEnemy(e, 999999, { silent: true });
      count++;
    }
    return count;
  },
  debugSetPlayerHp(n) {
    const value = clamp(Number(n) || 0, 0, player.maxHp);
    if (value <= 0) {
      if (G_.phase === 'playing' && !player.dead) {
        player.iframeT = 0;
        player.shieldHp = 0;
        player.hp = Math.max(player.hp, 1);
        damagePlayer(999999);
      } else {
        player.hp = 0;
      }
    } else {
      player.hp = value;
      if (player.dead) {
        player.dead = false;
        G_.loseTimer = -1;
        resetPlayer();
        player.hp = value;
        if (G_.phase === 'defeat') { G_.phase = 'playing'; ui.hideResult(); ui.showGame(); }
      }
    }
    return player.hp;
  },
  rendererInfo() {
    return {
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    };
  },
};

// ---------------- 初始化 ----------------
ui.showMenu();
ui.setVitals(player.hp, player.maxHp, player.mp, player.maxMp, 0);
animate();
requestAnimationFrame(() => { window.__game.ready = true; });

if (params.get('boss') === '1') {
  startGame();
  jumpToBoss();
} else if (params.get('autostart') === '1') {
  startGame();
}
