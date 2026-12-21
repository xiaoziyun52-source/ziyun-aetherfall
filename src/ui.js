// UI：HUD、技能栏冷却、伤害数字池、敌人血条池、波次横幅、菜单/暂停/结算
import * as THREE from 'three';
import { clamp, formatTime } from './utils.js';

const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.hud = $('hud');
    this.menu = $('menu');
    this.pauseEl = $('pause');
    this.resultEl = $('result');
    this.waveLabel = $('wave-label');
    this.waveSub = $('wave-sub');
    this.hpFill = $('hp-fill');
    this.shieldFill = $('shield-fill');
    this.hpText = $('hp-text');
    this.mpFill = $('mp-fill');
    this.mpText = $('mp-text');
    this.bossBar = $('boss-bar');
    this.bossFill = $('boss-fill');
    this.bossGhost = $('boss-ghost');
    this.bannerEl = $('banner');
    this.bannerTitle = $('banner-title');
    this.bannerSub = $('banner-sub');
    this.vignette = $('vignette');
    this.lowhp = $('lowhp');
    this.floatLayer = $('float-layer');
    this.btnMute = $('btn-mute');

    this.skills = {
      basic: $('skill-basic'), q: $('skill-q'), e: $('skill-e'), r: $('skill-r'), dash: $('skill-dash'),
    };
    this.skillReadyState = {};
    this.skillCdText = {};
    for (const [k, el] of Object.entries(this.skills)) this.skillCdText[k] = el.querySelector('.cd-text');
    this._vitalsCache = '';
    this._waveCache = '';

    // 伤害数字池
    this.dmgPool = [];
    for (let i = 0; i < 64; i++) {
      const el = document.createElement('div');
      el.className = 'dmg-num';
      el.style.display = 'none';
      this.floatLayer.appendChild(el);
      this.dmgPool.push({ el, active: false, pos: new THREE.Vector3(), t: 0, life: 0.9, driftX: 0 });
    }
    // 敌人血条池
    this.barPool = [];
    for (let i = 0; i < 48; i++) {
      const el = document.createElement('div');
      el.className = 'enemy-bar';
      el.innerHTML = '<div class="tag" style="display:none"></div><div class="track"><div class="fill"></div></div>';
      el.style.display = 'none';
      this.floatLayer.appendChild(el);
      this.barPool.push({
        el, fill: el.querySelector('.fill'), tag: el.querySelector('.tag'),
        active: false, pos: new THREE.Vector3(),
      });
    }
    this.bannerTimer = 0;
    this.vignetteTimer = 0;
    this.tmpV = new THREE.Vector3();
  }

  // ---------- 界面切换 ----------
  showMenu() {
    this.menu.classList.remove('hidden');
    this.hud.classList.add('hidden');
    this.pauseEl.classList.add('hidden');
    this.resultEl.classList.add('hidden');
  }
  showGame() {
    this.menu.classList.add('hidden');
    this.resultEl.classList.add('hidden');
    this.pauseEl.classList.add('hidden');
    this.hud.classList.remove('hidden');
  }
  showPause(on) { this.pauseEl.classList.toggle('hidden', !on); }
  showResult(victory, stats) {
    $('result-title').textContent = victory ? '守望者已陨落' : '星辉熄灭';
    $('result-title').classList.toggle('defeat', !victory);
    $('result-sub').textContent = victory
      ? '奥术巨像的核心碎裂成漫天星尘，遗迹重归宁静。'
      : '法师倒在了遗迹的石板上……调整走位，再试一次。';
    const cells = [
      [formatTime(stats.time), '用时'],
      [String(stats.kills), '击杀'],
      [String(Math.round(stats.damageDealt)), '造成伤害'],
      [String(Math.round(stats.damageTaken)), '承受伤害'],
      [stats.waveLabel, '抵达进度'],
      [String(stats.casts), '施法次数'],
    ];
    $('result-stats').innerHTML = cells
      .map(([v, k]) => `<div class="stat-cell"><div class="v">${v}</div><div class="k">${k}</div></div>`)
      .join('');
    this.resultEl.classList.remove('hidden');
  }
  hideResult() { this.resultEl.classList.add('hidden'); }

  // ---------- HUD ----------
  setWave(label, enemyCount, kills) {
    const key = `${label}|${enemyCount}|${kills}`;
    if (key === this._waveCache) return;
    this._waveCache = key;
    this.waveLabel.textContent = label;
    this.waveSub.textContent = `敌人 ${enemyCount} · 击杀 ${kills}`;
  }
  setVitals(hp, maxHp, mp, maxMp, shield) {
    const hpPct = clamp((hp / maxHp) * 100, 0, 100);
    this.hpFill.style.width = `${hpPct}%`;
    this.shieldFill.style.left = `${hpPct}%`;
    this.shieldFill.style.width = `${clamp((shield / maxHp) * 100, 0, 100 - hpPct)}%`;
    this.hpText.textContent = shield > 0.5
      ? `${Math.ceil(hp)} + ${Math.ceil(shield)} / ${maxHp}`
      : `${Math.ceil(hp)} / ${maxHp}`;
    this.mpFill.style.width = `${clamp((mp / maxMp) * 100, 0, 100)}%`;
    this.mpText.textContent = `${Math.floor(mp)} / ${maxMp}`;
    this.lowhp.classList.toggle('on', hp > 0 && hp <= maxHp * 0.28);
  }
  // skill: {cdLeft, cdTotal, cost} mp 当前法力
  setSkill(key, cdLeft, cdTotal, cost, mp) {
    const el = this.skills[key];
    if (!el) return;
    const frac = cdTotal > 0 ? clamp(cdLeft / cdTotal, 0, 1) : 0;
    el.style.setProperty('--cd', frac.toFixed(3));
    const text = this.skillCdText[key];
    const label = cdLeft > 0.05 ? String(cdLeft >= 1 ? Math.ceil(cdLeft) : cdLeft.toFixed(1)) : '';
    if (text.textContent !== label) text.textContent = label;
    el.classList.toggle('no-mana', cost > 0 && mp < cost);
    const ready = cdLeft <= 0;
    if (ready && this.skillReadyState[key] === false && key !== 'basic') {
      el.classList.remove('ready-flash');
      void el.offsetWidth; // 重启动画
      el.classList.add('ready-flash');
    }
    this.skillReadyState[key] = ready;
  }
  setBoss(frac, enraged) {
    if (frac === null) { this.bossBar.classList.add('hidden'); return; }
    this.bossBar.classList.remove('hidden');
    const pct = `${clamp(frac * 100, 0, 100)}%`;
    this.bossFill.style.width = pct;
    this.bossGhost.style.width = pct;
    this.bossBar.classList.toggle('enraged', !!enraged);
  }
  banner(title, sub = '', { danger = false, dur = 2.6 } = {}) {
    this.bannerTitle.textContent = title;
    this.bannerSub.textContent = sub;
    this.bannerEl.classList.toggle('danger', danger);
    this.bannerEl.classList.remove('hidden');
    // 强制回流后加 show，保证过渡生效
    void this.bannerEl.offsetWidth;
    this.bannerEl.classList.add('show');
    this.bannerTimer = dur;
  }
  hurtFlash() {
    this.vignette.style.opacity = '1';
    this.vignetteTimer = 0.28;
  }
  setMuted(m) { this.btnMute.classList.toggle('muted', m); }

  // ---------- 浮动文字与血条 ----------
  floatText(worldPos, text, cls = '') {
    const item = this.dmgPool.find((d) => !d.active) || this.dmgPool[0];
    item.active = true;
    item.t = 0;
    item.life = cls.includes('crit') ? 1.05 : 0.85;
    item.pos.copy(worldPos);
    item.pos.x += (Math.random() - 0.5) * 0.7;
    item.driftX = (Math.random() - 0.5) * 46;
    item.el.className = `dmg-num ${cls}`;
    item.el.textContent = text;
    item.el.style.display = 'block';
    item.el.style.opacity = '1';
  }

  acquireBar(elite = false, tagText = '') {
    const bar = this.barPool.find((b) => !b.active) || this.barPool[0];
    bar.active = true;
    bar.el.className = `enemy-bar${elite ? ' elite' : ''}`;
    bar.el.style.display = 'block';
    bar.tag.style.display = tagText ? 'block' : 'none';
    bar.tag.textContent = tagText;
    bar.fill.style.width = '100%';
    return bar;
  }
  releaseBar(bar) {
    if (!bar) return;
    bar.active = false;
    bar.el.style.display = 'none';
  }
  setBar(bar, worldPos, frac) {
    if (!bar || !bar.active) return;
    bar.pos.copy(worldPos);
    bar.fill.style.width = `${clamp(frac * 100, 0, 100)}%`;
  }

  project(pos, camera, w, h) {
    this.tmpV.copy(pos).project(camera);
    return {
      x: (this.tmpV.x * 0.5 + 0.5) * w,
      y: (-this.tmpV.y * 0.5 + 0.5) * h,
      behind: this.tmpV.z > 1,
    };
  }

  update(dt, camera, w, h) {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.classList.remove('show');
    }
    if (this.vignetteTimer > 0) {
      this.vignetteTimer -= dt;
      if (this.vignetteTimer <= 0) this.vignette.style.opacity = '0';
    }
    for (const item of this.dmgPool) {
      if (!item.active) continue;
      item.t += dt;
      if (item.t >= item.life) { item.active = false; item.el.style.display = 'none'; continue; }
      const k = item.t / item.life;
      const rise = item.t * 1.55;
      const p = this.project(
        { x: item.pos.x, y: item.pos.y + rise, z: item.pos.z }, camera, w, h,
      );
      const scale = k < 0.16 ? 0.6 + (k / 0.16) * 0.55 : 1.15 - (k - 0.16) * 0.18;
      item.el.style.transform = `translate(-50%,-50%) translate(${p.x + item.driftX * k}px,${p.y}px) scale(${scale})`;
      item.el.style.opacity = String(k > 0.62 ? 1 - (k - 0.62) / 0.38 : 1);
    }
    for (const bar of this.barPool) {
      if (!bar.active) continue;
      const p = this.project(bar.pos, camera, w, h);
      bar.el.style.transform = `translate(-50%,-100%) translate(${p.x}px,${p.y}px)`;
      bar.el.style.opacity = p.behind ? '0' : '1';
    }
  }
}
