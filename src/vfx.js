// 特效系统：池化粒子（单 Points）、Shader 法阵/冰环/护盾/传送门、光晕贴图
import * as THREE from 'three';
import { rand, TAU } from './utils.js';

// ---------- 径向光晕贴图（假光源 sprite 用） ----------
let _glowTex = null;
export function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}

export function makeGlow(color, scale, opacity = 0.8) {
  const m = new THREE.SpriteMaterial({
    map: glowTexture(), color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(scale);
  return s;
}

// ---------- 池化粒子系统 ----------
const MAX_P = 5000;
export class ParticleSystem {
  constructor(scene) {
    this.pos = new Float32Array(MAX_P * 3);
    this.col = new Float32Array(MAX_P * 3);
    this.size = new Float32Array(MAX_P);
    this.alpha = new Float32Array(MAX_P);
    this.vel = new Float32Array(MAX_P * 3);
    this.life = new Float32Array(MAX_P);      // 剩余生命
    this.maxLife = new Float32Array(MAX_P);
    this.grav = new Float32Array(MAX_P);
    this.drag = new Float32Array(MAX_P);
    this.baseSize = new Float32Array(MAX_P);
    this.cursor = 0;
    this.tmpColor = new THREE.Color();

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 200);

    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
        varying vec3 vColor; varying float vAlpha;
        void main() {
          vColor = aColor; vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * 320.0 / max(1.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vColor; varying float vAlpha;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv) * 2.0;
          float a = smoothstep(1.0, 0.12, d) * vAlpha;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vColor, a);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
    scene.add(this.points);
    this.geo = geo;
  }

  spawn(x, y, z, vx, vy, vz, { color = 0xffffff, life = 0.6, size = 0.3, gravity = 0, drag = 0 } = {}) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_P;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.tmpColor.set(color);
    this.col[i3] = this.tmpColor.r; this.col[i3 + 1] = this.tmpColor.g; this.col[i3 + 2] = this.tmpColor.b;
    this.life[i] = life; this.maxLife[i] = life;
    this.baseSize[i] = size; this.size[i] = size;
    this.grav[i] = gravity; this.drag[i] = drag;
    this.alpha[i] = 1;
  }

  // 爆发式粒子：count 个，球面/锥面随机方向
  burst(center, { count = 24, color = 0xfb923c, color2 = null, speed = 6, up = 2.5, life = 0.7,
                  size = 0.32, gravity = -6, drag = 1.6, spreadY = 1 } = {}) {
    for (let n = 0; n < count; n++) {
      const a = rand(TAU);
      const r = Math.sqrt(Math.random()) * speed;
      const c = color2 !== null && Math.random() < 0.5 ? color2 : color;
      this.spawn(
        center.x + rand(-0.15, 0.15), center.y + rand(-0.1, 0.25), center.z + rand(-0.15, 0.15),
        Math.cos(a) * r, rand(0.2, 1) * up * spreadY, Math.sin(a) * r,
        { color: c, life: life * rand(0.55, 1.25), size: size * rand(0.6, 1.5), gravity, drag },
      );
    }
  }

  // 定向喷射
  spray(center, dir, { count = 10, color = 0x22d3ee, speed = 7, spread = 0.45, life = 0.45, size = 0.26, gravity = 0, drag = 1.2 } = {}) {
    for (let n = 0; n < count; n++) {
      const s = speed * rand(0.55, 1.15);
      this.spawn(center.x, center.y, center.z,
        dir.x * s + rand(-spread, spread) * speed * 0.4,
        dir.y * s + rand(-spread, spread) * speed * 0.3,
        dir.z * s + rand(-spread, spread) * speed * 0.4,
        { color, life: life * rand(0.6, 1.2), size: size * rand(0.6, 1.4), gravity, drag });
    }
  }

  update(dt) {
    if (dt <= 0) return;
    for (let i = 0; i < MAX_P; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const i3 = i * 3;
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      const dragF = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i3] *= dragF; this.vel[i3 + 2] *= dragF;
      this.vel[i3 + 1] = this.vel[i3 + 1] * dragF + this.grav[i] * dt;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      if (this.pos[i3 + 1] < 0.05) { this.pos[i3 + 1] = 0.05; this.vel[i3 + 1] *= -0.35; }
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = Math.min(1, t * 2.2);
      this.size[i] = this.baseSize[i] * (0.45 + 0.55 * t);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}

// ---------- Shader 1：地面符文法阵 ----------
export function createRuneCircle(radius = 10) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0x22d3ee) },
      uColor2: { value: new THREE.Color(0xa78bfa) },
      uIntensity: { value: 1 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform float uTime; uniform vec3 uColor; uniform vec3 uColor2; uniform float uIntensity;
      float ring(float r, float c, float w) { return smoothstep(w, 0.0, abs(r - c)); }
      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p) * 2.0;
        float ang = atan(p.y, p.x);
        float a = 0.0;
        // 同心圆
        a += ring(r, 0.97, 0.012) * 0.95;
        a += ring(r, 0.88, 0.006) * 0.6;
        a += ring(r, 0.62, 0.008) * 0.75;
        a += ring(r, 0.40, 0.005) * 0.5;
        a += ring(r, 0.16, 0.008) * 0.7;
        // 外圈旋转符文刻度
        float seg = step(0.45, fract(ang / 6.28318 * 36.0 + uTime * 0.02));
        a += ring(r, 0.925, 0.028) * seg * 0.85;
        // 中圈反向刻度
        float seg2 = step(0.55, fract(ang / 6.28318 * 24.0 - uTime * 0.014));
        a += ring(r, 0.51, 0.045) * seg2 * 0.55;
        // 五芒星连线近似：角向波纹
        float star = pow(abs(cos(ang * 2.5 + uTime * 0.05)), 14.0);
        a += star * smoothstep(0.62, 0.2, r) * smoothstep(0.05, 0.3, r) * 0.4;
        // 中心辉光
        a += smoothstep(0.16, 0.0, r) * 0.35;
        float pulse = 0.82 + 0.18 * sin(uTime * 1.7);
        vec3 col = mix(uColor, uColor2, smoothstep(0.25, 0.95, r));
        gl_FragColor = vec4(col, a * pulse * uIntensity);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.04;
  mesh.renderOrder = 2;
  return mesh;
}

// ---------- Shader 2：扩散冲击环（冰环/爆炸/预警共用，池化） ----------
const ringGeo = new THREE.PlaneGeometry(2, 2);
export class RingPool {
  constructor(scene, count = 14) {
    this.items = [];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: {
          uProgress: { value: 1 },
          uColor: { value: new THREE.Color(0x7dd3fc) },
          uFill: { value: 0 },       // 0=只有环，1=填充预警圈
          uAlpha: { value: 1 },
        },
        vertexShader: /* glsl */`
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */`
          varying vec2 vUv;
          uniform float uProgress; uniform vec3 uColor; uniform float uFill; uniform float uAlpha;
          void main() {
            vec2 p = vUv - 0.5;
            float r = length(p) * 2.0;
            float ang = atan(p.y, p.x);
            float jag = 0.035 * sin(ang * 22.0) + 0.02 * sin(ang * 47.0);
            float edge = uProgress + jag * uProgress;
            float ringBand = smoothstep(0.16, 0.0, abs(r - edge)) ;
            float fillDisc = smoothstep(edge, edge - 0.25, r) * 0.30;
            float rim = smoothstep(0.03, 0.0, abs(r - 0.985)) * step(0.02, uFill);
            float ticks = step(0.6, fract(ang / 6.28318 * 28.0)) * smoothstep(0.09, 0.0, abs(r - 0.9)) * uFill;
            float a = (ringBand * (1.0 - uFill * 0.55) + fillDisc * uFill + rim * 0.9 + ticks * 0.6)
                      * (1.0 - uProgress * (1.0 - uFill)) * uAlpha;
            if (r > 1.0) discard;
            gl_FragColor = vec4(uColor, a);
          }`,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.07;
      mesh.visible = false;
      mesh.renderOrder = 6;
      scene.add(mesh);
      this.items.push({ mesh, mat, t: 1, dur: 0.5, radius: 5, active: false, hold: false });
    }
  }

  // hold=true 时停在 progress 处（预警圈由外部控制 progress 与 hide）
  spawn(x, z, radius, color, dur = 0.55, { fill = 0, alpha = 1, hold = false } = {}) {
    const it = this.items.find((i) => !i.active) || this.items[0];
    it.active = true; it.hold = hold; it.t = 0; it.dur = dur; it.radius = radius;
    it.mesh.visible = true;
    it.mesh.position.set(x, 0.07, z);
    it.mesh.scale.setScalar(radius);
    it.mat.uniforms.uColor.value.set(color);
    it.mat.uniforms.uFill.value = fill;
    it.mat.uniforms.uAlpha.value = alpha;
    it.mat.uniforms.uProgress.value = hold ? 0 : 0.02;
    return it;
  }

  release(it) { it.active = false; it.mesh.visible = false; }

  update(dt) {
    for (const it of this.items) {
      if (!it.active || it.hold) continue;
      it.t += dt / it.dur;
      if (it.t >= 1) { this.release(it); continue; }
      const e = 1 - Math.pow(1 - it.t, 3);
      it.mat.uniforms.uProgress.value = 0.02 + e * 0.96;
    }
  }
}

// ---------- Shader 3：奥术护盾气泡（fresnel） ----------
export function createShieldBubble(radius = 1.15) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0xa78bfa) },
      uStrength: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vNormal; varying vec3 vView; varying vec3 vPos;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = normalize(-mv.xyz);
        vPos = position;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vNormal; varying vec3 vView; varying vec3 vPos;
      uniform float uTime; uniform vec3 uColor; uniform float uStrength;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.4);
        float bands = 0.5 + 0.5 * sin(vPos.y * 14.0 - uTime * 3.2);
        float hexish = smoothstep(0.75, 1.0, sin(atan(vPos.z, vPos.x) * 9.0 + uTime) * sin(vPos.y * 9.0));
        float a = (fres * 0.95 + bands * 0.10 + hexish * 0.22) * uStrength;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 28, 20), mat);
  mesh.renderOrder = 12;
  mesh.visible = false;
  return mesh;
}

// ---------- Shader 4：敌人出生传送门（池化，面向相机） ----------
export class PortalPool {
  constructor(scene, count = 10) {
    this.items = [];
    const geo = new THREE.CircleGeometry(1, 36);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(0xa78bfa) },
          uAlpha: { value: 0 },
        },
        vertexShader: /* glsl */`
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */`
          varying vec2 vUv;
          uniform float uTime; uniform vec3 uColor; uniform float uAlpha;
          void main() {
            vec2 p = vUv - 0.5;
            float r = length(p) * 2.0;
            float ang = atan(p.y, p.x);
            float swirl = 0.5 + 0.5 * sin(ang * 3.0 + r * 9.0 - uTime * 5.0);
            float rim = smoothstep(0.10, 0.0, abs(r - 0.92));
            float core = smoothstep(0.92, 0.1, r) * (0.25 + 0.45 * swirl);
            float a = (rim * 1.1 + core) * uAlpha;
            if (r > 1.0) discard;
            gl_FragColor = vec4(uColor * (0.8 + swirl * 0.7), a);
          }`,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 11;
      scene.add(mesh);
      this.items.push({ mesh, mat, active: false });
    }
  }

  spawn(x, y, z, scale, color) {
    const it = this.items.find((i) => !i.active) || this.items[0];
    it.active = true;
    it.mesh.visible = true;
    it.mesh.position.set(x, y, z);
    it.mesh.scale.setScalar(0.01);
    it.targetScale = scale;
    it.mat.uniforms.uColor.value.set(color);
    it.mat.uniforms.uAlpha.value = 0;
    return it;
  }

  release(it) { it.active = false; it.mesh.visible = false; }

  update(dt, camera, time) {
    for (const it of this.items) {
      if (!it.active) continue;
      it.mat.uniforms.uTime.value = time;
      const s = it.mesh.scale.x;
      const target = it.targetScale || 1.6;
      it.mesh.scale.setScalar(s + (target - s) * Math.min(1, dt * 7));
      it.mat.uniforms.uAlpha.value = Math.min(1, it.mat.uniforms.uAlpha.value + dt * 4);
      it.mesh.quaternion.copy(camera.quaternion);
    }
  }
}
