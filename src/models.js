// 程序化低多边形角色模型：法师 / 骷髅兵 / 暗影术士 / 石像蛮兽 / 奥术巨像
// 全部 flat-shading，朝向 +Z，原点在脚底。每个模型返回 { group, parts, mats, height }
import * as THREE from 'three';
import { makeGlow } from './vfx.js';

const geoCache = new Map();
function cached(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}
export const G = {
  box: (w, h, d) => cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)),
  cyl: (rt, rb, h, seg = 8) => cached(`c${rt},${rb},${h},${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)),
  cone: (r, h, seg = 8) => cached(`k${r},${h},${seg}`, () => new THREE.ConeGeometry(r, h, seg)),
  sph: (r, w = 10, h = 8) => cached(`s${r},${w},${h}`, () => new THREE.SphereGeometry(r, w, h)),
  octa: (r) => cached(`o${r}`, () => new THREE.OctahedronGeometry(r)),
  dode: (r) => cached(`d${r}`, () => new THREE.DodecahedronGeometry(r)),
  torus: (r, t, seg = 18) => cached(`t${r},${t},${seg}`, () => new THREE.TorusGeometry(r, t, 8, seg)),
};

export function mat(color, { emissive = 0x000000, emissiveIntensity = 1, roughness = 0.85, metalness = 0.05 } = {}) {
  const m = new THREE.MeshStandardMaterial({
    color, flatShading: true, roughness, metalness, emissive, emissiveIntensity,
  });
  m.userData.baseEmissive = new THREE.Color(emissive);
  m.userData.baseIntensity = emissiveIntensity;
  return m;
}

function part(parent, geo, material, x = 0, y = 0, z = 0, { rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, shadow = true } = {}) {
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.scale.set(sx, sy, sz);
  mesh.castShadow = shadow;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

function finalize(group, parts, height) {
  const mats = [];
  group.traverse((o) => {
    if (o.isMesh && o.material && o.material.isMeshStandardMaterial) mats.push(o.material);
  });
  return { group, parts, mats, height };
}

// ---------------- 玩家法师 ----------------
export function buildMage() {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const robeMat = mat(0x3d52c4);
  const robeDark = mat(0x2a3a86);
  const trimMat = mat(0x22d3ee, { emissive: 0x0e7490, emissiveIntensity: 0.9 });
  const skinMat = mat(0xf2c9a0, { roughness: 0.65 });
  const scarfMat = mat(0x7c3aed);
  const leatherMat = mat(0x6b4a2b);
  const woodMat = mat(0x5b3a24);

  // 长袍（锥台）+ 下摆
  const robe = part(body, G.cyl(0.30, 0.66, 1.25, 9), robeMat, 0, 0.62, 0);
  part(body, G.cyl(0.68, 0.74, 0.16, 9), robeDark, 0, 0.10, 0);
  part(body, G.torus(0.665, 0.035, 24), trimMat, 0, 0.20, 0, { rx: Math.PI / 2 });
  // 胸口与腰带
  part(body, G.cyl(0.34, 0.30, 0.42, 9), robeMat, 0, 1.38, 0);
  part(body, G.torus(0.325, 0.055, 20), leatherMat, 0, 1.20, 0, { rx: Math.PI / 2 });
  part(body, G.box(0.16, 0.13, 0.06), mat(0xfbbf24, { emissive: 0x92600a, emissiveIntensity: 0.6, metalness: 0.6, roughness: 0.35 }), 0, 1.20, 0.33);
  // 胸前星辉吊坠
  part(body, G.octa(0.09), mat(0x22d3ee, { emissive: 0x22d3ee, emissiveIntensity: 1.6 }), 0, 1.50, 0.34, { sy: 1.5 });
  // 披风
  const cape = part(body, G.cone(0.52, 1.35, 7), robeDark, 0, 0.95, -0.30, { rx: 0.28, sz: 0.45 });
  // 头
  const head = new THREE.Group();
  head.position.set(0, 1.78, 0);
  body.add(head);
  part(head, G.sph(0.27, 11, 9), skinMat, 0, 0, 0);
  // 眼睛
  const eyeMat = mat(0x1e293b, { emissive: 0x22d3ee, emissiveIntensity: 0.35 });
  part(head, G.sph(0.035, 6, 5), eyeMat, -0.095, 0.02, 0.245, { shadow: false });
  part(head, G.sph(0.035, 6, 5), eyeMat, 0.095, 0.02, 0.245, { shadow: false });
  // 胡须
  part(head, G.cone(0.17, 0.55, 7), mat(0xe2e8f0), 0, -0.34, 0.13, { rx: Math.PI + 0.25, sz: 0.7 });
  // 尖帽（帽檐 + 弯折帽尖）
  part(head, G.cyl(0.46, 0.50, 0.07, 12), robeDark, 0, 0.20, 0, { rz: 0.06 });
  const hat = part(head, G.cone(0.34, 0.85, 9), robeMat, 0, 0.62, 0, { rz: 0.10 });
  part(head, G.cone(0.16, 0.42, 8), robeMat, 0.13, 1.05, 0, { rz: 0.75 });
  part(head, G.torus(0.335, 0.04, 20), trimMat, 0, 0.27, 0, { rx: Math.PI / 2, rz: 0.1 });
  part(head, G.octa(0.07), mat(0xfbbf24, { emissive: 0xf59e0b, emissiveIntensity: 1.2 }), 0.30, 1.16, 0);
  // 围巾
  part(body, G.torus(0.27, 0.10, 18), scarfMat, 0, 1.60, 0, { rx: Math.PI / 2 - 0.15 });
  const scarfTail = part(body, G.box(0.20, 0.62, 0.06), scarfMat, -0.24, 1.28, -0.24, { rx: 0.35, rz: 0.15 });

  // 手臂（肩部为枢轴）
  function makeArm(side) {
    const arm = new THREE.Group();
    arm.position.set(0.38 * side, 1.52, 0);
    body.add(arm);
    part(arm, G.cyl(0.13, 0.19, 0.52, 7), robeMat, 0.10 * side, -0.22, 0, { rz: 0.35 * side }); // 袖子
    part(arm, G.sph(0.11, 8, 6), skinMat, 0.20 * side, -0.48, 0); // 手
    return arm;
  }
  const armL = makeArm(-1);
  const armR = makeArm(1);
  armL.rotation.z = 0.25;
  armR.rotation.z = -0.25;

  // 法杖（握在右手，杖头水晶发光）
  const staff = new THREE.Group();
  staff.position.set(0.20, -0.48, 0.05);
  armR.add(staff);
  part(staff, G.cyl(0.035, 0.05, 1.9, 7), woodMat, 0, 0.35, 0);
  part(staff, G.torus(0.09, 0.028, 14), mat(0xfbbf24, { metalness: 0.7, roughness: 0.3, emissive: 0x92600a, emissiveIntensity: 0.5 }), 0, 1.22, 0, { rx: Math.PI / 2 });
  const crystalMat = mat(0x67e8f9, { emissive: 0x22d3ee, emissiveIntensity: 2.4, roughness: 0.2 });
  const crystal = part(staff, G.octa(0.17), crystalMat, 0, 1.48, 0, { sy: 1.7, shadow: false });
  const staffGlow = makeGlow(0x22d3ee, 1.5, 0.75);
  staffGlow.position.copy(crystal.position);
  staff.add(staffGlow);
  // 杖身小水晶
  part(staff, G.octa(0.06), crystalMat, 0.07, 1.05, 0, { sy: 1.6, shadow: false });
  part(staff, G.octa(0.05), crystalMat, -0.07, 0.88, 0, { sy: 1.6, shadow: false });

  return finalize(group, { body, robe, cape, head, hat, armL, armR, staff, crystal, crystalMat, staffGlow, scarfTail }, 2.35);
}

// ---------------- 骷髅兵 ----------------
export function buildSkeleton() {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const boneMat = mat(0xe7e2d4, { roughness: 0.95 });
  const boneDark = mat(0xcabfa5, { roughness: 0.95 });
  const darkMat = mat(0x1c1917);
  const rustMat = mat(0x8a5a3b, { metalness: 0.4, roughness: 0.6 });
  const steelMat = mat(0x9fb3c8, { metalness: 0.75, roughness: 0.35 });

  // 骨盆与脊柱
  part(body, G.box(0.42, 0.20, 0.26), boneDark, 0, 0.98, 0);
  part(body, G.cyl(0.07, 0.07, 0.5, 6), boneMat, 0, 1.30, -0.02);
  // 肋骨（3 道弧环近似）
  for (let i = 0; i < 2; i++) {
    part(body, G.torus(0.30 - i * 0.04, 0.045, 14), boneMat, 0, 1.60 - i * 0.22, 0.02, { rx: Math.PI / 2 - 0.12, sz: 0.78 });
  }
  part(body, G.box(0.10, 0.5, 0.07), boneMat, 0, 1.48, 0.26); // 胸骨
  // 肩甲
  part(body, G.sph(0.17, 8, 6), rustMat, -0.40, 1.68, 0, { sy: 0.75 });
  part(body, G.sph(0.17, 8, 6), rustMat, 0.40, 1.68, 0, { sy: 0.75 });
  // 破布腰带
  part(body, G.cyl(0.30, 0.38, 0.3, 8), mat(0x44403c), 0, 0.92, 0);

  const head = new THREE.Group();
  head.position.set(0, 1.98, 0);
  body.add(head);
  part(head, G.sph(0.27, 10, 8), boneMat, 0, 0.05, 0, { sy: 1.08 });
  part(head, G.box(0.30, 0.16, 0.24), boneDark, 0, -0.22, 0.05); // 下颌
  const eyeMat = mat(0x111111, { emissive: 0xef4444, emissiveIntensity: 2.2 });
  part(head, G.sph(0.055, 6, 5), eyeMat, -0.10, 0.06, 0.235, { shadow: false });
  part(head, G.sph(0.055, 6, 5), eyeMat, 0.10, 0.06, 0.235, { shadow: false });
  // 破损头盔
  part(head, G.sph(0.30, 10, 6), rustMat, 0, 0.17, -0.03, { sy: 0.72, rx: -0.15 });

  function makeArm(side) {
    const arm = new THREE.Group();
    arm.position.set(0.42 * side, 1.64, 0);
    body.add(arm);
    part(arm, G.cyl(0.055, 0.05, 0.42, 6), boneMat, 0.06 * side, -0.20, 0, { rz: 0.18 * side });
    part(arm, G.sph(0.08, 7, 6), boneDark, 0.10 * side, -0.42, 0);
    part(arm, G.cyl(0.045, 0.04, 0.40, 6), boneMat, 0.12 * side, -0.62, 0, { rz: 0.1 * side });
    part(arm, G.box(0.13, 0.16, 0.05), boneMat, 0.14 * side, -0.86, 0.02); // 骨手
    return arm;
  }
  const armL = makeArm(-1);
  const armR = makeArm(1);
  // 锈剑（右手）
  const sword = new THREE.Group();
  sword.position.set(0.14, -0.86, 0.02);
  armR.add(sword);
  part(sword, G.cyl(0.03, 0.03, 0.24, 6), mat(0x4a3220), 0, 0, 0);
  part(sword, G.box(0.24, 0.05, 0.07), rustMat, 0, 0.14, 0);
  part(sword, G.box(0.09, 0.85, 0.025), steelMat, 0, 0.58, 0);
  part(sword, G.cone(0.055, 0.18, 4), steelMat, 0, 1.08, 0, { ry: Math.PI / 4, sz: 0.4 });
  sword.rotation.x = 0.5;
  // 木盾（左手）
  const shield = new THREE.Group();
  shield.position.set(-0.14, -0.72, 0.10);
  armL.add(shield);
  part(shield, G.cyl(0.42, 0.42, 0.07, 10), mat(0x6b4a2b), 0, 0, 0, { rx: Math.PI / 2 });
  part(shield, G.sph(0.13, 8, 6), rustMat, 0, 0, 0.06, { sz: 0.6 });

  function makeLeg(side) {
    const leg = new THREE.Group();
    leg.position.set(0.17 * side, 0.92, 0);
    body.add(leg);
    part(leg, G.cyl(0.065, 0.055, 0.44, 6), boneMat, 0, -0.22, 0);
    part(leg, G.sph(0.085, 7, 6), boneDark, 0, -0.45, 0.02);
    part(leg, G.cyl(0.05, 0.045, 0.42, 6), boneMat, 0, -0.68, 0);
    part(leg, G.box(0.13, 0.07, 0.30), boneDark, 0, -0.90, 0.07);
    return leg;
  }
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  return finalize(group, { body, head, armL, armR, legL, legR, sword }, 2.3);
}

// ---------------- 暗影术士 ----------------
export function buildWarlock() {
  const group = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.35; // 漂浮
  group.add(body);
  const robeMat = mat(0x5a3da0);
  const robeDark = mat(0x241543);
  const trimMat = mat(0xa78bfa, { emissive: 0x7c3aed, emissiveIntensity: 1.1 });
  const voidMat = mat(0x0a0618, { roughness: 1 });

  const robe = part(body, G.cyl(0.34, 0.78, 1.7, 9), robeMat, 0, 0.85, 0);
  part(body, G.cyl(0.80, 0.55, 0.35, 9), robeDark, 0, 0.12, 0); // 飘散下摆
  part(body, G.torus(0.40, 0.045, 20), trimMat, 0, 1.28, 0, { rx: Math.PI / 2 });
  part(body, G.cyl(0.38, 0.34, 0.5, 9), robeMat, 0, 1.85, 0);
  // 肩部尖刺
  part(body, G.cone(0.13, 0.55, 6), robeDark, -0.48, 2.15, 0, { rz: 0.7 });
  part(body, G.cone(0.13, 0.55, 6), robeDark, 0.48, 2.15, 0, { rz: -0.7 });
  part(body, G.octa(0.10), trimMat, 0, 1.92, 0.36, { sy: 1.6, shadow: false });

  const head = new THREE.Group();
  head.position.set(0, 2.32, 0);
  body.add(head);
  part(head, G.sph(0.26, 10, 8), voidMat, 0, 0, 0.03);
  const eyeMat = mat(0x111111, { emissive: 0xc084fc, emissiveIntensity: 2.6 });
  part(head, G.sph(0.045, 6, 5), eyeMat, -0.09, 0.03, 0.26, { shadow: false });
  part(head, G.sph(0.045, 6, 5), eyeMat, 0.09, 0.03, 0.26, { shadow: false });
  // 兜帽
  part(head, G.cone(0.42, 0.85, 9), robeDark, 0, 0.30, -0.08, { rx: -0.22 });
  part(head, G.torus(0.34, 0.07, 16), robeMat, 0, 0.10, 0.02, { rx: Math.PI / 2 - 0.35 });
  part(head, G.octa(0.07), trimMat, 0, 0.62, 0.18, { sy: 1.5, shadow: false });

  function makeArm(side) {
    const arm = new THREE.Group();
    arm.position.set(0.42 * side, 2.02, 0);
    body.add(arm);
    part(arm, G.cyl(0.11, 0.22, 0.62, 7), robeMat, 0.12 * side, -0.26, 0, { rz: 0.4 * side });
    part(arm, G.sph(0.09, 7, 6), voidMat, 0.24 * side, -0.56, 0);
    return arm;
  }
  const armL = makeArm(-1);
  const armR = makeArm(1);
  armL.rotation.z = 0.3;
  armR.rotation.z = -0.3;

  // 暗影法杖 + 悬浮法球
  const staff = new THREE.Group();
  staff.position.set(0.24, -0.56, 0.04);
  armR.add(staff);
  part(staff, G.cyl(0.03, 0.045, 1.7, 7), mat(0x2a1a3e), 0, 0.3, 0);
  part(staff, G.cone(0.10, 0.4, 6), robeDark, -0.10, 1.22, 0, { rz: 0.55 });
  part(staff, G.cone(0.10, 0.4, 6), robeDark, 0.10, 1.22, 0, { rz: -0.55 });
  const orbMat = mat(0xc084fc, { emissive: 0xa855f7, emissiveIntensity: 2.6, roughness: 0.2 });
  const orb = part(staff, G.sph(0.17, 10, 8), orbMat, 0, 1.32, 0, { shadow: false });
  const orbGlow = makeGlow(0xa855f7, 1.6, 0.8);
  orbGlow.position.copy(orb.position);
  staff.add(orbGlow);

  return finalize(group, { body, robe, head, armL, armR, staff, orb, orbMat, orbGlow }, 2.9);
}

// ---------------- 石像蛮兽（精英） ----------------
export function buildBrute() {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const stoneMat = mat(0x707c8e, { roughness: 0.95 });
  const stoneDark = mat(0x3f4654, { roughness: 0.95 });
  const mossMat = mat(0x2f6b4f, { roughness: 1 });
  const crackMat = mat(0xfb923c, { emissive: 0xea580c, emissiveIntensity: 1.8 });

  // 躯干：巨石块
  const torso = part(body, G.dode(0.95), stoneMat, 0, 1.55, 0, { sx: 1.15, sy: 1.05, sz: 0.95, ry: 0.4 });
  part(body, G.dode(0.62), stoneDark, 0, 0.85, 0.1, { sx: 1.1, sy: 0.8 });
  // 背部水晶与苔藓
  part(body, G.octa(0.30), mat(0x67e8f9, { emissive: 0x0891b2, emissiveIntensity: 0.9 }), -0.35, 2.45, -0.45, { sy: 1.9, rz: 0.35 });
  part(body, G.octa(0.22), mat(0xa78bfa, { emissive: 0x7c3aed, emissiveIntensity: 0.9 }), 0.30, 2.55, -0.50, { sy: 2.0, rz: -0.3 });
  part(body, G.sph(0.4, 8, 6), mossMat, 0.55, 2.15, -0.2, { sy: 0.45 });
  part(body, G.sph(0.3, 8, 6), mossMat, -0.7, 1.9, 0.3, { sy: 0.45 });
  // 胸口熔火裂纹
  part(body, G.box(0.10, 0.62, 0.08), crackMat, 0.12, 1.62, 0.86, { rz: 0.3, shadow: false });
  part(body, G.box(0.08, 0.45, 0.08), crackMat, -0.22, 1.45, 0.84, { rz: -0.5, shadow: false });
  part(body, G.octa(0.16), crackMat, 0, 1.78, 0.88, { sy: 1.4, shadow: false });

  const head = new THREE.Group();
  head.position.set(0, 2.42, 0.28);
  body.add(head);
  part(head, G.dode(0.44), stoneMat, 0, 0, 0, { sx: 1.05, sy: 0.9 });
  part(head, G.box(0.55, 0.28, 0.42), stoneDark, 0, -0.30, 0.22); // 下颚
  // 獠牙
  const fangMat = mat(0xe7e2d4);
  part(head, G.cone(0.07, 0.34, 6), fangMat, -0.20, -0.18, 0.42, { rx: -0.2 });
  part(head, G.cone(0.07, 0.34, 6), fangMat, 0.20, -0.18, 0.42, { rx: -0.2 });
  // 犄角
  part(head, G.cone(0.13, 0.72, 7), fangMat, -0.42, 0.28, -0.05, { rz: 0.85 });
  part(head, G.cone(0.13, 0.72, 7), fangMat, 0.42, 0.28, -0.05, { rz: -0.85 });
  const eyeMat = mat(0x111111, { emissive: 0xfb923c, emissiveIntensity: 2.8 });
  part(head, G.sph(0.065, 6, 5), eyeMat, -0.17, 0.08, 0.40, { shadow: false });
  part(head, G.sph(0.065, 6, 5), eyeMat, 0.17, 0.08, 0.40, { shadow: false });
  part(head, G.box(0.62, 0.14, 0.2), stoneDark, 0, 0.24, 0.34, { rx: 0.25 }); // 眉骨

  function makeArm(side) {
    const arm = new THREE.Group();
    arm.position.set(1.02 * side, 2.05, 0);
    body.add(arm);
    part(arm, G.dode(0.46), stoneDark, 0.08 * side, -0.1, 0); // 肩
    part(arm, G.cyl(0.30, 0.36, 0.95, 8), stoneMat, 0.16 * side, -0.62, 0, { rz: 0.16 * side });
    const fist = part(arm, G.dode(0.48), stoneMat, 0.26 * side, -1.30, 0.05, { sy: 0.9 });
    // 指节
    for (let i = -1; i <= 1; i++) part(arm, G.box(0.20, 0.24, 0.24), stoneDark, (0.26 + i * 0.22) * side, -1.52, 0.30);
    part(arm, G.box(0.07, 0.4, 0.07), crackMat, 0.30 * side, -0.95, 0.33, { rz: 0.4 * side, shadow: false });
    return { arm, fist };
  }
  const { arm: armL } = makeArm(-1);
  const { arm: armR } = makeArm(1);

  function makeLeg(side) {
    const leg = new THREE.Group();
    leg.position.set(0.48 * side, 0.85, 0);
    body.add(leg);
    part(leg, G.cyl(0.30, 0.24, 0.7, 8), stoneDark, 0, -0.32, 0);
    part(leg, G.box(0.46, 0.24, 0.68), stoneMat, 0, -0.74, 0.10);
    return leg;
  }
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  return finalize(group, { body, torso, head, armL, armR, legL, legR }, 3.1);
}

// ---------------- Boss：奥术巨像 · 守望者 ----------------
export function buildBoss() {
  const group = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.55; // 悬浮
  group.add(body);
  const stoneMat = mat(0x5f6f8c, { roughness: 0.9 });
  const stoneDark = mat(0x323b4d, { roughness: 0.95 });
  const goldMat = mat(0xd9a441, { metalness: 0.75, roughness: 0.32, emissive: 0x6b4a08, emissiveIntensity: 0.5 });
  const arcaneMat = mat(0xa78bfa, { emissive: 0x8b5cf6, emissiveIntensity: 2.2, roughness: 0.25 });
  const cyanMat = mat(0x67e8f9, { emissive: 0x22d3ee, emissiveIntensity: 1.8, roughness: 0.25 });

  // 下身：倒锥石柱（无腿悬浮）
  part(body, G.cyl(0.85, 0.28, 1.9, 8), stoneDark, 0, 0.95, 0, { ry: 0.2 });
  part(body, G.torus(0.78, 0.09, 22), goldMat, 0, 1.72, 0, { rx: Math.PI / 2 });
  // 漂浮碎石
  const shards = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const s = part(body, G.dode(0.20), stoneMat, Math.cos(a) * 0.95, 0.55 + (i % 2) * 0.35, Math.sin(a) * 0.95);
    shards.push(s);
  }
  // 躯干
  const torso = part(body, G.cyl(1.05, 0.82, 1.7, 8), stoneMat, 0, 2.75, 0, { ry: 0.39 });
  part(body, G.box(1.5, 0.5, 0.35), stoneDark, 0, 3.45, 0.62, { rx: 0.18 }); // 胸甲
  part(body, G.torus(1.02, 0.08, 24), goldMat, 0, 3.55, 0, { rx: Math.PI / 2 });
  // 核心水晶（弱点）
  const coreMat = mat(0xc4b5fd, { emissive: 0xa78bfa, emissiveIntensity: 3.0, roughness: 0.15 });
  const core = part(body, G.octa(0.42), coreMat, 0, 2.95, 0.78, { sy: 1.55, shadow: false });
  const coreGlow = makeGlow(0xa78bfa, 3.4, 0.85);
  coreGlow.position.copy(core.position);
  body.add(coreGlow);
  part(body, G.torus(0.52, 0.05, 22), goldMat, 0, 2.95, 0.78, {});
  // 背部水晶簇
  part(body, G.octa(0.34), arcaneMat, -0.55, 3.9, -0.65, { sy: 2.2, rz: 0.4, shadow: false });
  part(body, G.octa(0.44), cyanMat, 0, 4.25, -0.75, { sy: 2.4, shadow: false });
  part(body, G.octa(0.34), arcaneMat, 0.55, 3.9, -0.65, { sy: 2.2, rz: -0.4, shadow: false });

  const head = new THREE.Group();
  head.position.set(0, 4.15, 0.1);
  body.add(head);
  part(head, G.dode(0.52), stoneMat, 0, 0, 0, { sx: 0.92, sy: 1.05 });
  part(head, G.box(0.62, 0.30, 0.5), stoneDark, 0, -0.38, 0.18); // 下颌
  // 王冠尖刺
  for (let i = -2; i <= 2; i++) {
    part(head, G.cone(0.10, 0.62 - Math.abs(i) * 0.09, 6), goldMat, i * 0.24, 0.62, -0.05, { rz: -i * 0.16 });
  }
  part(head, G.torus(0.47, 0.06, 20), goldMat, 0, 0.34, 0, { rx: Math.PI / 2 - 0.12 });
  const eyeMat = mat(0x111111, { emissive: 0x22d3ee, emissiveIntensity: 3.2 });
  part(head, G.box(0.16, 0.07, 0.05), eyeMat, -0.19, 0.06, 0.46, { rz: 0.25, shadow: false });
  part(head, G.box(0.16, 0.07, 0.05), eyeMat, 0.19, 0.06, 0.46, { rz: -0.25, shadow: false });
  part(head, G.octa(0.11), arcaneMat, 0, 0.42, 0.42, { sy: 1.6, shadow: false });

  // 悬浮巨臂（与躯干分离）
  function makeArm(side) {
    const arm = new THREE.Group();
    arm.position.set(1.55 * side, 3.35, 0);
    body.add(arm);
    part(arm, G.dode(0.62), stoneMat, 0, 0, 0, { sy: 0.9 }); // 肩甲巨石
    part(arm, G.octa(0.24), arcaneMat, 0.25 * side, 0.55, 0, { sy: 1.9, rz: -0.4 * side, shadow: false });
    part(arm, G.cyl(0.34, 0.44, 1.25, 8), stoneDark, 0.12 * side, -0.95, 0, { rz: 0.12 * side });
    part(arm, G.torus(0.46, 0.07, 18), goldMat, 0.20 * side, -1.55, 0, { rx: Math.PI / 2 });
    const fist = part(arm, G.dode(0.58), stoneMat, 0.24 * side, -2.05, 0.08, { sy: 0.92 });
    for (let i = -1; i <= 1; i++) part(arm, G.box(0.26, 0.32, 0.30), stoneDark, (0.24 + i * 0.30) * side, -2.38, 0.38);
    part(arm, G.box(0.09, 0.55, 0.09), arcaneMat, 0.28 * side, -1.15, 0.42, { rz: 0.35 * side, shadow: false });
    return { arm, fist };
  }
  const { arm: armL } = makeArm(-1);
  const { arm: armR } = makeArm(1);

  // 脚下旋转符文环
  const ringMat = mat(0xa78bfa, { emissive: 0x8b5cf6, emissiveIntensity: 1.6 });
  const ring = part(group, G.torus(1.7, 0.05, 40), ringMat, 0, 0.35, 0, { rx: Math.PI / 2, shadow: false });
  const ring2 = part(group, G.torus(1.35, 0.035, 36), cyanMat, 0, 0.5, 0, { rx: Math.PI / 2 - 0.35, shadow: false });

  return finalize(group, { body, torso, head, armL, armR, core, coreMat, coreGlow, ring, ring2, shards }, 5.4);
}

export const BUILDERS = {
  mage: buildMage,
  skeleton: buildSkeleton,
  warlock: buildWarlock,
  brute: buildBrute,
  boss: buildBoss,
};
