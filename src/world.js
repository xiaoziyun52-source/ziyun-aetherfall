// 场景：夜色魔法森林遗迹竞技场——地面、法阵、森林、火把、萤火虫、雾与月光
import * as THREE from 'three';
import { seededRandom, TAU, clamp } from './utils.js';
import { createRuneCircle, makeGlow } from './vfx.js';
import { G, mat } from './models.js';
import { loadCharacter } from './assets.js';

export const ARENA_RADIUS = 26;

// 程序化地面纹理：深青绿石板 + 苔痕 + 裂纹
function groundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d');
  const rnd = seededRandom(4242);
  ctx.fillStyle = '#1a453c';
  ctx.fillRect(0, 0, 1024, 1024);
  // 大块色斑
  for (let i = 0; i < 260; i++) {
    const x = rnd() * 1024, y = rnd() * 1024, r = 30 + rnd() * 130;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const tone = rnd();
    const col = tone < 0.45 ? '20,66,54' : tone < 0.8 ? '13,44,44' : '27,58,66';
    g.addColorStop(0, `rgba(${col},${0.25 + rnd() * 0.3})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  // 石板格线
  ctx.strokeStyle = 'rgba(6,24,24,0.34)';
  ctx.lineWidth = 3;
  const cell = 128;
  for (let i = 0; i <= 8; i++) {
    ctx.beginPath();
    for (let j = 0; j <= 8; j++) {
      const x = j * cell + (rnd() - 0.5) * 14;
      const y = i * cell + (rnd() - 0.5) * 14;
      if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.beginPath();
    for (let j = 0; j <= 8; j++) {
      const x = i * cell + (rnd() - 0.5) * 14;
      const y = j * cell + (rnd() - 0.5) * 14;
      if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // 细碎噪点与微光苔点
  for (let i = 0; i < 5200; i++) {
    const x = rnd() * 1024, y = rnd() * 1024;
    ctx.fillStyle = rnd() < 0.12 ? 'rgba(94,234,212,0.20)' : `rgba(${10 + rnd() * 40},${50 + rnd() * 50},${45 + rnd() * 40},0.5)`;
    ctx.fillRect(x, y, 2 + rnd() * 3, 2 + rnd() * 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 竞技场石面纹理：同心环 + 放射刻线
function arenaTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d');
  const rnd = seededRandom(777);
  ctx.fillStyle = '#22494c';
  ctx.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 200; i++) {
    const x = rnd() * 1024, y = rnd() * 1024, r = 24 + rnd() * 110;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const col = rnd() < 0.5 ? '24,64,62' : '16,44,52';
    g.addColorStop(0, `rgba(${col},${0.3 + rnd() * 0.3})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  const cx = 512, cy = 512;
  ctx.strokeStyle = 'rgba(8,30,34,0.48)';
  for (let r = 70; r <= 500; r += 62) {
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
  }
  ctx.lineWidth = 3;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 66, cy + Math.sin(a) * 66);
    ctx.lineTo(cx + Math.cos(a) * 505, cy + Math.sin(a) * 505);
    ctx.stroke();
  }
  for (let i = 0; i < 3600; i++) {
    const a = rnd() * TAU, r = Math.sqrt(rnd()) * 505;
    ctx.fillStyle = rnd() < 0.1 ? 'rgba(125,211,252,0.16)' : 'rgba(10,36,40,0.5)';
    ctx.fillRect(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 3, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function buildWorld(scene, { shadowMapSize = 1536 } = {}) {
  const rnd = seededRandom(20261221);
  const colliders = [];
  const group = new THREE.Group();
  scene.add(group);

  scene.background = new THREE.Color(0x0b1026);
  scene.fog = new THREE.Fog(0x101736, 62, 145);

  // ---------- 光照（真光源共 4 个：半球 + 月光方向 + 2 火把点光，其余假光晕） ----------
  const hemi = new THREE.HemisphereLight(0x8fb8ff, 0x1d4a3e, 1.08);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(0xbcd6ff, 2.15);
  moon.position.set(-28, 42, -18);
  moon.castShadow = true;
  moon.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  moon.shadow.camera.left = -34; moon.shadow.camera.right = 34;
  moon.shadow.camera.top = 34; moon.shadow.camera.bottom = -34;
  moon.shadow.camera.near = 5; moon.shadow.camera.far = 120;
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.03;
  scene.add(moon);
  scene.add(moon.target);

  // ---------- 地面 ----------
  const outerGround = new THREE.Mesh(
    new THREE.CircleGeometry(78, 48),
    new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1, metalness: 0 }),
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.06;
  outerGround.receiveShadow = true;
  group.add(outerGround);

  const arena = new THREE.Mesh(
    new THREE.CircleGeometry(ARENA_RADIUS + 0.6, 56),
    new THREE.MeshStandardMaterial({ map: arenaTexture(), roughness: 0.92, metalness: 0.02 }),
  );
  arena.rotation.x = -Math.PI / 2;
  arena.position.y = 0;
  arena.receiveShadow = true;
  group.add(arena);

  // 竞技场边缘石环 + 发光界线
  const rim = new THREE.Mesh(G.torus(ARENA_RADIUS + 0.45, 0.34, 72), mat(0x3d4a5c, { roughness: 0.95 }));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.12;
  rim.castShadow = true; rim.receiveShadow = true;
  group.add(rim);
  const boundaryMat = mat(0x22d3ee, { emissive: 0x22d3ee, emissiveIntensity: 1.5 });
  const boundary = new THREE.Mesh(G.torus(ARENA_RADIUS - 0.15, 0.045, 72), boundaryMat);
  boundary.rotation.x = Math.PI / 2;
  boundary.position.y = 0.10;
  group.add(boundary);

  // 中心法阵（Shader）+ 外圈小法阵点缀
  const rune = createRuneCircle(10.5);
  group.add(rune);
  const rune2 = createRuneCircle(17);
  rune2.material.uniforms.uIntensity.value = 0.16;
  rune2.position.y = 0.03;
  group.add(rune2);

  // ---------- 星空与月亮 ----------
  {
    const starCount = 700;
    const pos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const a = rnd() * TAU;
      const elev = 0.25 + rnd() * 1.1;
      const r = 160;
      pos[i * 3] = Math.cos(a) * Math.cos(elev) * r;
      pos[i * 3 + 1] = Math.sin(elev) * r * 0.62 + 12;
      pos[i * 3 + 2] = Math.sin(a) * Math.cos(elev) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xcfe6ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.85, fog: false,
    }));
    group.add(stars);
    const moonSprite = makeGlow(0xdbeafe, 16, 0.9);
    moonSprite.material.fog = false;
    moonSprite.position.set(-95, 78, -120);
    group.add(moonSprite);
    const moonCore = makeGlow(0xffffff, 7, 1);
    moonCore.material.fog = false;
    moonCore.position.copy(moonSprite.position);
    group.add(moonCore);
  }

  // ---------- 魔法森林（InstancedMesh 松树） ----------
  const treePositions = [];
  for (let i = 0; i < 150; i++) {
    const a = rnd() * TAU;
    const r = ARENA_RADIUS + 7 + Math.pow(rnd(), 1.35) * 34;
    const tx = Math.cos(a) * r, tz = Math.sin(a) * r;
    let ts = 0.8 + rnd() * 0.95;
    if (tx > 0 && tz > 0 && r < 46) ts *= 0.6; // 相机侧前景树压低，避免遮挡竞技场
    treePositions.push({ x: tx, z: tz, s: ts, rot: rnd() * TAU, tint: rnd() });
  }
  // 场内少量古树（障碍）
  const innerTrees = [
    { x: -13.5, z: -9, s: 1.05 }, { x: 14, z: -11, s: 0.95 },
    { x: -15, z: 10.5, s: 0.9 }, { x: 15.5, z: 9, s: 1.1 },
  ];
  for (const t of innerTrees) {
    treePositions.push({ ...t, rot: rnd() * TAU, tint: rnd() });
    colliders.push({ x: t.x, z: t.z, r: 1.05 * t.s });
  }

  const trunkGeo = G.cyl(0.20, 0.34, 2.0, 7);
  const coneGeo1 = G.cone(1.75, 3.1, 8);
  const coneGeo2 = G.cone(1.30, 2.6, 8);
  const coneGeo3 = G.cone(0.82, 2.1, 8);
  const trunkMat = mat(0x5d4028, { roughness: 1 });
  const leafMat = mat(0x14532d, { roughness: 1 });
  const nTrees = treePositions.length;
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, nTrees);
  const leaves1 = new THREE.InstancedMesh(coneGeo1, leafMat, nTrees);
  const leaves2 = new THREE.InstancedMesh(coneGeo2, leafMat, nTrees);
  const leaves3 = new THREE.InstancedMesh(coneGeo3, leafMat, nTrees);
  const dummy = new THREE.Object3D();
  const leafColor = new THREE.Color();
  treePositions.forEach((t, i) => {
    dummy.rotation.set(0, t.rot, 0);
    dummy.scale.setScalar(t.s);
    dummy.position.set(t.x, 1.0 * t.s, t.z);
    dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.y = 3.1 * t.s; dummy.updateMatrix(); leaves1.setMatrixAt(i, dummy.matrix);
    dummy.position.y = 4.9 * t.s; dummy.updateMatrix(); leaves2.setMatrixAt(i, dummy.matrix);
    dummy.position.y = 6.5 * t.s; dummy.updateMatrix(); leaves3.setMatrixAt(i, dummy.matrix);
    leafColor.setHSL(0.36 + t.tint * 0.07, 0.52, 0.23 + t.tint * 0.11);
    leaves1.setColorAt(i, leafColor);
    leafColor.offsetHSL(0.01, 0, 0.03);
    leaves2.setColorAt(i, leafColor);
    leafColor.offsetHSL(0.01, 0, 0.03);
    leaves3.setColorAt(i, leafColor);
  });
  for (const m of [trunks, leaves1, leaves2, leaves3]) {
    m.castShadow = true;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    group.add(m);
  }

  // ---------- 发光蘑菇（实例化） ----------
  {
    const count = 64;
    const stemGeo = G.cyl(0.07, 0.11, 0.42, 6);
    const capGeo = G.cone(0.30, 0.30, 8);
    const stems = new THREE.InstancedMesh(stemGeo, mat(0xd8cfc0), count);
    const capMat = mat(0x2dd4ee, { emissive: 0x0e7490, emissiveIntensity: 0.75 });
    const caps = new THREE.InstancedMesh(capGeo, capMat, count);
    const capColor = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const a = rnd() * TAU;
      const inArena = i < 14;
      const r = inArena ? 6 + rnd() * (ARENA_RADIUS - 7) : ARENA_RADIUS + 2.5 + rnd() * 22;
      const s = 0.5 + rnd() * 0.85;
      dummy.position.set(Math.cos(a) * r, 0.21 * s, Math.sin(a) * r);
      dummy.rotation.set((rnd() - 0.5) * 0.25, rnd() * TAU, (rnd() - 0.5) * 0.25);
      dummy.scale.setScalar(s);
      dummy.updateMatrix(); stems.setMatrixAt(i, dummy.matrix);
      dummy.position.y = 0.52 * s;
      dummy.updateMatrix(); caps.setMatrixAt(i, dummy.matrix);
      capColor.setHSL(rnd() < 0.65 ? 0.52 : 0.78, 0.8, 0.42);
      caps.setColorAt(i, capColor);
    }
    stems.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    if (caps.instanceColor) caps.instanceColor.needsUpdate = true;
    group.add(stems, caps);
  }

  // ---------- 水晶簇（碎片与底座实例化） ----------
  const crystalTransforms = [];
  const crystalBaseTransforms = [];
  const crystalGlows = [];
  function crystalCluster(x, z, scale, collide) {
    const shards = 3 + Math.floor(rnd() * 2);
    for (let i = 0; i < shards; i++) {
      const h = (0.9 + rnd() * 1.5) * scale;
      crystalTransforms.push({
        x: x + (rnd() - 0.5) * 0.9 * scale, y: h * 0.42, z: z + (rnd() - 0.5) * 0.9 * scale,
        sx: scale, sy: h / 0.6, sz: scale,
        rx: (rnd() - 0.5) * 0.55, ry: rnd() * TAU, rz: (rnd() - 0.5) * 0.55,
        purple: i % 2 === 1,
      });
    }
    crystalBaseTransforms.push({ x, z, scale });
    crystalGlows.push({ x, z, scale, purple: rnd() < 0.5 });
    if (collide) colliders.push({ x, z, r: 0.85 * scale });
  }
  crystalCluster(-8.5, 13.5, 1.15, true);
  crystalCluster(10.5, 14.5, 1.0, true);
  crystalCluster(18.5, -3.5, 1.25, true);
  crystalCluster(-18.5, -2.5, 1.05, true);
  crystalCluster(3.5, -19.5, 1.1, true);
  for (let i = 0; i < 9; i++) {
    const a = rnd() * TAU;
    const r = ARENA_RADIUS + 3.5 + rnd() * 20;
    crystalCluster(Math.cos(a) * r, Math.sin(a) * r, 0.8 + rnd() * 1.3, false);
  }
  let crystalInstanced = null;
  let crystalBases = null;
  {
    const crystalMat = mat(0xffffff, { emissive: 0x334155, emissiveIntensity: 0.85, roughness: 0.25 });
    const crystals = new THREE.InstancedMesh(G.octa(0.30), crystalMat, crystalTransforms.length);
    crystalInstanced = crystals;
    const cColor = new THREE.Color();
    crystalTransforms.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(t.rx, t.ry, t.rz);
      dummy.scale.set(t.sx, t.sy, t.sz);
      dummy.updateMatrix();
      crystals.setMatrixAt(i, dummy.matrix);
      cColor.set(t.purple ? 0xc4b5fd : 0x67e8f9);
      crystals.setColorAt(i, cColor);
    });
    crystals.instanceMatrix.needsUpdate = true;
    if (crystals.instanceColor) crystals.instanceColor.needsUpdate = true;
    group.add(crystals);
    const bases = new THREE.InstancedMesh(G.dode(0.55), mat(0x3d4a5c, { roughness: 1 }), crystalBaseTransforms.length);
    crystalBases = bases;
    crystalBaseTransforms.forEach((t, i) => {
      dummy.position.set(t.x, 0.18 * t.scale, t.z);
      dummy.rotation.set(0, t.x * 1.7, 0);
      dummy.scale.set(t.scale, t.scale * 0.55, t.scale);
      dummy.updateMatrix();
      bases.setMatrixAt(i, dummy.matrix);
    });
    bases.instanceMatrix.needsUpdate = true;
    bases.castShadow = true;
    bases.receiveShadow = true;
    group.add(bases);
    for (const g of crystalGlows) {
      const glow = makeGlow(g.purple ? 0xa78bfa : 0x22d3ee, 3.0 * g.scale, 0.32);
      glow.position.set(g.x, 0.9 * g.scale, g.z);
      group.add(glow);
    }
  }

  // ---------- 断裂石柱 ----------
  const stoneMat = mat(0x68788f, { roughness: 0.95 });
  const stoneDark = mat(0x3d4a5c, { roughness: 0.95 });
  function pillar(x, z, height, tilt, collide = true) {
    const p = new THREE.Group();
    p.position.set(x, 0, z);
    p.rotation.z = tilt;
    p.rotation.y = rnd() * TAU;
    const base = new THREE.Mesh(G.box(1.7, 0.5, 1.7), stoneDark);
    base.position.y = 0.25; base.castShadow = base.receiveShadow = true;
    p.add(base);
    const shaft = new THREE.Mesh(G.cyl(0.58, 0.68, height, 9), stoneMat);
    shaft.position.y = 0.5 + height / 2;
    shaft.castShadow = shaft.receiveShadow = true;
    p.add(shaft);
    const cap = new THREE.Mesh(G.box(1.55, 0.42, 1.55), stoneDark);
    cap.position.y = 0.5 + height + 0.2;
    cap.rotation.y = 0.2;
    cap.castShadow = true;
    p.add(cap);
    // 苔藓
    const moss = new THREE.Mesh(G.sph(0.5, 8, 6), mat(0x2f6b4f, { roughness: 1 }));
    moss.position.set(0.4, 0.5 + height * 0.55, 0.35);
    moss.scale.set(0.7, 1.1, 0.5);
    p.add(moss);
    group.add(p);
    if (collide) colliders.push({ x, z, r: 1.0 });
    return p;
  }
  pillar(-11, -14.5, 4.6, 0.03);
  pillar(12.5, -15.5, 2.6, -0.10);   // 断柱
  pillar(-19, 5.5, 3.4, 0.12);
  pillar(19.5, 6.5, 5.2, -0.02);
  pillar(-6.5, 19, 2.2, 0.16);       // 断柱
  pillar(7.5, 19.5, 4.2, 0.04);
  // 倒塌的柱段
  for (const [x, z, ry] of [[-16.5, -13, 0.7], [16, 13.5, 2.2], [0.5, 21.5, 1.4]]) {
    const seg = new THREE.Mesh(G.cyl(0.58, 0.62, 2.6, 9), stoneMat);
    seg.position.set(x, 0.58, z);
    seg.rotation.set(Math.PI / 2, 0, ry);
    seg.castShadow = seg.receiveShadow = true;
    group.add(seg);
    colliders.push({ x, z, r: 1.15 });
  }
  // 散落岩石（实例化，一次 draw call）
  {
    const rockCount = 34;
    const rocks = new THREE.InstancedMesh(G.dode(1), mat(0x556276, { roughness: 0.95 }), rockCount);
    const rockColor = new THREE.Color();
    for (let i = 0; i < rockCount; i++) {
      const a = rnd() * TAU;
      const inArena = i < 10;
      const r = inArena ? 8 + rnd() * (ARENA_RADIUS - 9) : ARENA_RADIUS + 2 + rnd() * 26;
      const s = 0.35 + rnd() * 1.1;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      dummy.position.set(x, s * 0.42, z);
      dummy.rotation.set(rnd() * TAU, rnd() * TAU, rnd() * TAU);
      dummy.scale.set(s, s * 0.72, s);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      rockColor.setHSL(0.6, 0.14, 0.34 + rnd() * 0.14);
      rocks.setColorAt(i, rockColor);
      if (inArena && s > 0.85) colliders.push({ x, z, r: s * 0.9 });
    }
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    group.add(rocks);
  }

  // ---------- 火把（6 支，4 个真点光源 + 假光晕） ----------
  const torches = [];
  const flameMat = mat(0xfbbf24, { emissive: 0xf59e0b, emissiveIntensity: 2.6, roughness: 0.4 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + Math.PI / 6;
    const x = Math.cos(a) * (ARENA_RADIUS - 2.2);
    const z = Math.sin(a) * (ARENA_RADIUS - 2.2);
    const torch = new THREE.Group();
    torch.position.set(x, 0, z);
    const pole = new THREE.Mesh(G.cyl(0.09, 0.14, 2.5, 7), mat(0x4a3220, { roughness: 1 }));
    pole.position.y = 1.25; pole.castShadow = true;
    torch.add(pole);
    const bowl = new THREE.Mesh(G.cyl(0.42, 0.16, 0.34, 9), mat(0x6b4a2b, { metalness: 0.5, roughness: 0.5 }));
    bowl.position.y = 2.62; bowl.castShadow = true;
    torch.add(bowl);
    const flame = new THREE.Mesh(G.cone(0.30, 0.95, 8), flameMat);
    flame.position.y = 3.18;
    torch.add(flame);
    const glow = makeGlow(0xf59e0b, 4.6, 0.5);
    glow.position.y = 3.2;
    torch.add(glow);
    let light = null;
    if (i === 0 || i === 3) { // 6 支中 2 支带真点光源（其余假光晕），总光源 4 个
      light = new THREE.PointLight(0xfb923c, 26, 17, 1.9);
      light.position.set(0, 3.3, 0);
      torch.add(light);
    }
    group.add(torch);
    colliders.push({ x, z, r: 0.55 });
    torches.push({ flame, glow, light, phase: rnd() * TAU, x, z });
  }

  // ---------- 萤火虫（Shader 点，时间驱动漂移） ----------
  const fireflyCount = 240;
  const ffPos = new Float32Array(fireflyCount * 3);
  const ffSeed = new Float32Array(fireflyCount);
  for (let i = 0; i < fireflyCount; i++) {
    const a = rnd() * TAU;
    const r = Math.sqrt(rnd()) * (ARENA_RADIUS + 14);
    ffPos[i * 3] = Math.cos(a) * r;
    ffPos[i * 3 + 1] = 0.5 + rnd() * 4.2;
    ffPos[i * 3 + 2] = Math.sin(a) * r;
    ffSeed[i] = rnd() * 100;
  }
  const ffGeo = new THREE.BufferGeometry();
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
  ffGeo.setAttribute('aSeed', new THREE.BufferAttribute(ffSeed, 1));
  const ffMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */`
      attribute float aSeed; varying float vGlow; uniform float uTime;
      void main() {
        vec3 p = position;
        float t = uTime * 0.55 + aSeed;
        p.x += sin(t * 0.9 + aSeed) * 1.6;
        p.z += cos(t * 0.7 + aSeed * 1.7) * 1.6;
        p.y += sin(t * 1.3 + aSeed * 2.3) * 0.55;
        vGlow = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (1.2 + fract(aSeed) * 1.6) + aSeed * 9.0), 2.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (2.2 + vGlow * 3.4) * 26.0 / max(8.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying float vGlow;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv) * 2.0;
        float a = smoothstep(1.0, 0.05, d) * vGlow * 0.85;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(0.72, 0.95, 0.55), a);
      }`,
  });
  const fireflies = new THREE.Points(ffGeo, ffMat);
  fireflies.frustumCulled = false;
  fireflies.renderOrder = 15;
  group.add(fireflies);

  // ---------- 更新 ----------
  function update(dt, time, playerPos) {
    rune.material.uniforms.uTime.value = time;
    rune2.material.uniforms.uTime.value = time * 0.6;
    ffMat.uniforms.uTime.value = time;
    boundaryMat.emissiveIntensity = 1.25 + Math.sin(time * 2.1) * 0.45;
    for (const t of torches) {
      const flick = Math.sin(time * 11 + t.phase) * 0.5 + Math.sin(time * 23 + t.phase * 2) * 0.3 + Math.sin(time * 5.3 + t.phase) * 0.2;
      t.flame.scale.set(1 + flick * 0.14, 1 + flick * 0.22, 1 + flick * 0.14);
      t.flame.rotation.y = time * 2.4 + t.phase;
      t.glow.material.opacity = 0.42 + flick * 0.10;
      if (t.light) t.light.intensity = 25 + flick * 6;
    }
    // 月光阴影相机跟随玩家（吸附到整数格减少抖动）
    const sx = Math.round(playerPos.x);
    const sz = Math.round(playerPos.z);
    moon.position.set(sx - 28, 42, sz - 18);
    moon.target.position.set(sx, 0, sz);
  }

  // manifest props.crystal_cluster 替换：GLB 克隆到每簇位置，失败保留程序化水晶
  let crystalsReplaced = false;
  async function replaceCrystals(entry) {
    if (crystalsReplaced || !entry?.url) return false;
    const baseHeight = entry.targetHeight ?? 2.0;
    const placed = [];
    for (let i = 0; i < crystalBaseTransforms.length; i++) {
      const t = crystalBaseTransforms[i];
      const loaded = await loadCharacter(entry.url, {
        targetHeight: baseHeight * t.scale,
        rotationY: (entry.rotationY ?? 0) + i * 2.399963, // 黄金角错开朝向，避免克隆感
        flatShading: entry.flatShading ?? false,
        emissiveIntensity: entry.emissiveIntensity ?? 1,
        emissiveColor: entry.emissiveColor ?? null,
        roughness: entry.roughness ?? 0.35,
        castShadow: entry.castShadow ?? true,
      });
      if (!loaded) { for (const g of placed) group.remove(g); return false; }
      loaded.group.position.set(t.x, 0, t.z);
      placed.push(loaded.group);
    }
    for (const g of placed) group.add(g);
    if (crystalInstanced) crystalInstanced.visible = false;
    if (crystalBases) crystalBases.visible = false;
    crystalsReplaced = true;
    return true;
  }

  return { group, colliders, torches, rune, moon, update, replaceCrystals, get crystalsReplaced() { return crystalsReplaced; } };
}

// 圆形碰撞解算：把 (x,z) 推出所有障碍，返回修正后坐标（原地修改 pos）
export function resolveCollisions(pos, radius, colliders) {
  for (const c of colliders) {
    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    const minDist = c.r + radius;
    const d2 = dx * dx + dz * dz;
    if (d2 < minDist * minDist && d2 > 0.000001) {
      const d = Math.sqrt(d2);
      pos.x = c.x + (dx / d) * minDist;
      pos.z = c.z + (dz / d) * minDist;
    } else if (d2 <= 0.000001) {
      pos.x = c.x + minDist;
    }
  }
  // 竞技场边界
  const maxR = ARENA_RADIUS - 0.9 - radius * 0.4;
  const dist = Math.hypot(pos.x, pos.z);
  if (dist > maxR) {
    pos.x *= maxR / dist;
    pos.z *= maxR / dist;
  }
  return pos;
}

export function clampToArena(x, z, margin = 1.2) {
  const maxR = ARENA_RADIUS - margin;
  const d = Math.hypot(x, z);
  if (d > maxR) return { x: (x / d) * maxR, z: (z / d) * maxR };
  return { x, z };
}

export { clamp };
