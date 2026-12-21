// 资产导入模块：GLTF 模型加载、比例归一化、坐标系修正、材质调整、骨骼动画映射。
// manifest.json 驱动：assets/manifest.json 存在则尝试用外部模型替换程序化模型，
// 任何失败（缺失/损坏/超时）都静默回退，绝不因资产问题崩游戏。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
const cache = new Map();

// 动画名模糊映射：把模型自带动画名归到 idle/run/attack/cast/death
const ANIM_PATTERNS = {
  idle: [/idle/i, /stand/i, /breath/i],
  run: [/run/i, /walk/i, /jog/i, /move/i, /locomotion/i],
  attack: [/attack/i, /slash/i, /swing/i, /hit/i, /punch/i, /melee/i],
  cast: [/cast/i, /spell/i, /magic/i, /shoot/i, /throw/i],
  death: [/death/i, /die/i, /dead/i, /fall/i],
};

export function mapAnimations(clips) {
  const mapped = {};
  for (const [key, patterns] of Object.entries(ANIM_PATTERNS)) {
    for (const pattern of patterns) {
      const clip = clips.find((c) => pattern.test(c.name) && !Object.values(mapped).includes(c));
      if (clip) { mapped[key] = clip; break; }
    }
  }
  return mapped;
}

/**
 * 加载一个角色模型并归一化。
 * @param {string} url  .glb/.gltf 路径（相对页面）
 * @param {object} opts
 * @param {number} opts.targetHeight  目标身高（世界单位），按包围盒等比缩放
 * @param {number} opts.rotationY     朝向修正（弧度），模型默认朝向非 +Z 时用
 * @param {boolean} opts.flatShading  是否开启低多边形平面着色
 * @param {number} opts.emissiveIntensity 材质自发光强度倍率
 * @param {boolean} opts.castShadow   是否投射阴影
 * @param {Function} opts.onProceduralFallback 无骨骼动画时每帧回调 (dt, state) 做程序化动画
 * @returns {Promise<{group, mixer, actions, play, update, hasAnimations}|null>} 失败返回 null
 */
export async function loadCharacter(url, opts = {}) {
  const {
    targetHeight = 2.2,
    rotationY = 0,
    flatShading = true,
    emissiveIntensity = 1,
    emissiveColor = null,
    roughness = 0.85,
    castShadow = true,
    onProceduralFallback = null,
  } = opts;

  let gltf;
  try {
    if (!cache.has(url)) cache.set(url, loader.loadAsync(url));
    gltf = await cache.get(url);
  } catch (err) {
    cache.delete(url);
    console.info(`[assets] 模型加载失败，回退程序化模型: ${url}`, err?.message || err);
    return null;
  }

  try {
    // SkeletonUtils.clone 保证骨骼绑定正确，同一模型可多次实例化
    const model = skeletonClone(gltf.scene);

    // ---- 比例归一化：包围盒 -> 目标身高，脚底贴地，水平居中 ----
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const scale = size.y > 0.0001 ? targetHeight / size.y : 1;
    const inner = new THREE.Group();
    inner.add(model);
    model.position.set(-center.x, -box.min.y, -center.z);
    inner.scale.setScalar(scale);
    inner.rotation.y = rotationY; // 朝向 +Z 修正（Y-up 由 glTF 规范保证）

    const group = new THREE.Group();
    group.add(inner);

    // ---- 材质 PBR 调整 ----
    const mats = [];
    model.traverse((obj) => {
      if (!obj.isMesh) return;
      // Tripo 导出的 TANGENT 全零会让法线贴图 TBN 退化、模型黑成剪影：删掉让 three 用导数重建
      if (obj.geometry?.attributes?.tangent) obj.geometry.deleteAttribute('tangent');
      obj.castShadow = castShadow;
      obj.receiveShadow = false;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      obj.material = Array.isArray(obj.material) ? materials.map((m) => m.clone()) : materials[0].clone();
      const cloned = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of cloned) {
        if ('flatShading' in m) m.flatShading = flatShading;
        // 夜晚场景无环境贴图：金属度清零、粗糙度抬到规范区间，否则贴图发黑/镜面无光
        if ('metalness' in m) { m.metalness = 0; m.metalnessMap = null; }
        if ('roughness' in m) { m.roughness = roughness; m.roughnessMap = null; }
        if (m.emissive) {
          // Tripo 导出通常无 emissive 通道：manifest 给 emissiveColor 时补上（如水晶青光）
          if (emissiveColor) m.emissive.set(emissiveColor);
          m.emissiveIntensity = (emissiveColor ? 1 : (m.emissiveIntensity ?? 1)) * emissiveIntensity;
          m.userData.baseEmissive = m.emissive.clone();
          m.userData.baseIntensity = m.emissiveIntensity;
        }
        m.needsUpdate = true;
        mats.push(m);
      }
    });

    // ---- 骨骼动画 ----
    const clips = gltf.animations || [];
    const mapped = mapAnimations(clips);
    let mixer = null;
    const actions = {};
    if (clips.length > 0) {
      mixer = new THREE.AnimationMixer(model);
      for (const [key, clip] of Object.entries(mapped)) {
        actions[key] = mixer.clipAction(clip);
      }
      if (actions.idle) actions.idle.play();
    }

    let current = actions.idle ? 'idle' : null;
    function play(name, { fade = 0.18, loop = true } = {}) {
      const next = actions[name];
      if (!next) return false; // 缺失动画：调用方走程序化回退
      if (current === name && next.isRunning()) return true;
      next.reset();
      next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      next.clampWhenFinished = !loop;
      if (current && actions[current]) {
        next.crossFadeFrom(actions[current], fade, false).play();
      } else {
        next.fadeIn(fade).play();
      }
      current = name;
      return true;
    }

    function update(dt, state = 'idle') {
      if (mixer) mixer.update(dt);
      if (!actions[state] && onProceduralFallback) onProceduralFallback(dt, state, group);
    }

    return { group, mixer, actions, play, update, mats, hasAnimations: clips.length > 0, height: targetHeight };
  } catch (err) {
    console.info(`[assets] 模型处理失败，回退程序化模型: ${url}`, err?.message || err);
    return null;
  }
}

/**
 * 读取 assets/manifest.json（不存在则返回 null，纯程序化游玩）。
 * manifest 结构见 assets/manifest.example.json。
 */
export async function loadManifest(url = 'assets/manifest.json') {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data !== 'object') return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * 按 manifest 尝试加载各角色替换模型。返回 { mage, skeleton, warlock, brute, boss }
 * 中成功加载的条目（值为 loadCharacter 结果），失败的键缺席，调用方用程序化模型。
 */
export async function loadManifestModels(manifestUrl = 'assets/manifest.json') {
  const manifest = await loadManifest(manifestUrl);
  if (!manifest) return {};
  const defaults = { mage: 2.35, skeleton: 2.3, warlock: 2.9, brute: 3.1, boss: 5.4 };
  const result = {};
  const entries = Object.entries(manifest.characters || {});
  await Promise.all(entries.map(async ([key, entry]) => {
    if (!entry || !entry.url) return;
    const loaded = await loadCharacter(entry.url, {
      targetHeight: entry.targetHeight ?? defaults[key] ?? 2.2,
      rotationY: entry.rotationY ?? 0,
      flatShading: entry.flatShading ?? true,
      emissiveIntensity: entry.emissiveIntensity ?? 1,
      emissiveColor: entry.emissiveColor ?? null,
      roughness: entry.roughness ?? 0.85,
      castShadow: entry.castShadow ?? true,
    });
    if (loaded) result[key] = loaded;
  }));
  return result;
}
