// 《星辉法典 Aetherfall》自动化测试运行器
// 用法: npm test  (或 node tests/run.mjs)
// 自包含: 自行启动静态服务 + Chromium(SwiftShader 软件渲染), 跑全部用例,
// 输出 PASS/FAIL 清单与性能摘要, 任一失败退出码非 0。
// 产物: screenshots/01..05-*.png, tests/perf-report.md
//
// 环境变量:
//   CHROMIUM_PATH    Chromium 可执行文件路径 (默认用本机 ms-playwright 缓存)
//   AETHERFALL_PORT  静态服务端口 (默认从 5199 起找空闲端口)
//
// 说明:
// - 软件渲染帧率低, 所有等待都用轮询条件 (waitForFunction), 不猜固定时序。
// - 启动时 fetch assets/manifest.json 不存在会产生一条 404 控制台日志,
//   这是设计行为 (静默回退程序化模型), 在 console 断言中白名单掉并计数上报;
//   其余 console error / pageerror 必须为 0。
// - 个别用例用 debugSetPlayerHp(100) 给玩家回血, 避免站桩测试时被小怪打死
//   干扰断言对象 (技能/普攻本身), 属测试脚手架, 不影响被测逻辑。

import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join(ROOT, 'screenshots');
const VIEWPORT = { width: 1600, height: 900 };
const CENTER = { x: VIEWPORT.width / 2, y: VIEWPORT.height / 2 };

// ---------------- 结果收集 ----------------
const results = [];
let perf = null; // 性能采样结果, 供报告与摘要

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function check(name, fn, timeoutMs = 90000) {
  const t0 = Date.now();
  try {
    const detail = await Promise.race([
      fn(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`用例超时 ${timeoutMs / 1000}s`)), timeoutMs)),
    ]);
    results.push({ name, ok: true, detail: detail || '', ms: Date.now() - t0 });
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  } catch (err) {
    results.push({ name, ok: false, detail: String(err.message || err), ms: Date.now() - t0 });
    console.log(`FAIL  ${name} — ${err.message || err} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
}

// ---------------- 静态服务 ----------------
async function startServer() {
  const ports = process.env.AETHERFALL_PORT
    ? [Number(process.env.AETHERFALL_PORT)]
    : [5199, 5299, 5399, 5499];
  for (const port of ports) {
    const proc = spawn(process.execPath, [join(ROOT, 'scripts/serve.mjs'), String(port)], {
      cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let exited = false;
    proc.on('exit', () => { exited = true; });
    const base = `http://localhost:${port}`;
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline && !exited) {
      try {
        const res = await fetch(base + '/index.html');
        if (res.ok) return { proc, base, port };
      } catch { /* 还没起来 */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    proc.kill();
  }
  throw new Error('静态服务启动失败 (端口均不可用)');
}

function chromiumPath() {
  const candidates = [
    process.env.CHROMIUM_PATH,
    '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
    (() => { try { return chromium.executablePath(); } catch { return null; } })(),
  ].filter(Boolean);
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error(`找不到 Chromium, 已尝试: ${candidates.join(', ')}`);
  return found;
}

// ---------------- 页面辅助 ----------------
const state = (page) => page.evaluate(() => window.__game.state());

function waitState(page, predicate, timeout = 30000) {
  // predicate 是在页面里对 state() 结果求值的函数源码字符串, 如 "s => s.phase === 'playing'"
  return page.waitForFunction(
    (src) => {
      if (!window.__game || !window.__game.ready) return false;
      // eslint-disable-next-line no-eval
      return eval(src)(window.__game.state());
    },
    predicate,
    { timeout, polling: 200 },
  );
}

async function waitReady(page, timeout = 45000) {
  await page.waitForFunction(() => window.__game && window.__game.ready === true,
    null, { timeout, polling: 200 });
}

async function shot(page, file) {
  const path = join(SHOTS, file);
  await page.screenshot({ path });
  const size = statSync(path).size;
  assert(size > 10 * 1024, `截图 ${file} 过小 (${size}B), 画面可能为空`);
  return `${file} (${Math.round(size / 1024)}KB)`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// console / pageerror 收集 (manifest 404 白名单)
const consoleErrors = [];
const pageErrors = [];
let whitelisted404 = 0;
function watchPage(page, label) {
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const url = (msg.location() && msg.location().url) || '';
    if (url.includes('assets/manifest.json') || msg.text().includes('manifest.json')) {
      whitelisted404++;
      return;
    }
    consoleErrors.push(`[${label}] ${msg.text()} @ ${url}`);
  });
  page.on('pageerror', (err) => pageErrors.push(`[${label}] ${err.message}`));
}

// ---------------- 主流程 ----------------
async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const { proc: server, base, port } = await startServer();
  console.log(`静态服务: ${base} (pid ${server.pid})`);
  const exe = chromiumPath();
  console.log(`Chromium: ${exe}`);
  const browser = await chromium.launch({
    executablePath: exe,
    args: [
      '--use-angle=swiftshader', // 无头 WebGL 软件渲染
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
    ],
  });
  console.log(`浏览器版本: ${browser.version()}, 视口 ${VIEWPORT.width}x${VIEWPORT.height}\n`);

  try {
    const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    watchPage(page, 'main');

    // ---------- 1. 加载与菜单 ----------
    await check('加载: ready + 菜单 phase + 标题可见 + 01-menu 截图', async () => {
      await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
      await waitReady(page);
      const s = await state(page);
      assert(s.phase === 'menu', `phase 应为 menu, 实际 ${s.phase}`);
      const version = await page.evaluate(() => window.__game.version);
      assert(version, 'window.__game.version 为空');
      const title = page.locator('#menu h1');
      assert(await title.isVisible(), '菜单标题 h1 不可见');
      const titleText = (await title.textContent()) || '';
      assert(titleText.includes('星辉法典'), `标题应含「星辉法典」, 实际「${titleText}」`);
      assert(await page.locator('#btn-start').isVisible(), '开始按钮不可见');
      await sleep(1500); // 等菜单场景/粒子渲染几帧再截
      const f = await shot(page, '01-menu.png');
      return `version=${version}, ${f}`;
    });

    // ---------- 2. 开局 ----------
    await check('开局: 点开始按钮 -> playing / wave=1 / 敌人生成', async () => {
      await page.click('#btn-start');
      await waitState(page, "s => s.phase === 'playing'", 20000);
      const s = await state(page);
      assert(s.wave === 1, `wave 应为 1, 实际 ${s.wave}`);
      assert(s.enemyCount > 0, `enemyCount 应 >0, 实际 ${s.enemyCount}`);
      assert(s.playerHp === 100 && s.playerMp === 100,
        `开局血蓝应满, 实际 HP=${s.playerHp} MP=${s.playerMp}`);
      return `wave=${s.wave}, enemyCount=${s.enemyCount} (含待出生队列)`;
    });

    // ---------- 3. 移动 ----------
    await check('移动: 按住 W/D 数秒位移 > 2', async () => {
      const p0 = (await state(page)).playerPos;
      await page.keyboard.down('KeyW');
      await sleep(2000);
      await page.keyboard.up('KeyW');
      await page.keyboard.down('KeyD');
      await sleep(1500);
      await page.keyboard.up('KeyD');
      const p1 = (await state(page)).playerPos;
      const dist = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      assert(dist > 2, `位移应 >2, 实际 ${dist.toFixed(2)} (${JSON.stringify(p0)} -> ${JSON.stringify(p1)})`);
      return `位移 ${dist.toFixed(2)} 单位`;
    });

    // ---------- 4. 暂停 / 恢复 ----------
    await check('暂停: Esc -> paused, 再 Esc -> playing', async () => {
      await page.keyboard.press('Escape');
      await waitState(page, "s => s.phase === 'paused'", 10000);
      assert(await page.locator('#pause').isVisible(), '暂停面板不可见');
      await page.keyboard.press('Escape');
      await waitState(page, "s => s.phase === 'playing'", 10000);
      return '暂停面板显示/隐藏正常';
    });

    // 技能/战斗用例前回满血, 避免站桩被小怪打死干扰断言 (测试脚手架)
    await page.evaluate(() => window.__game.debugSetPlayerHp(100));

    // ---------- 5. 技能 Q + 冷却 ----------
    await check('技能 Q 冰霜新星: 扣蓝 ~25, 冷却中重复释放不扣蓝', async () => {
      await waitState(page, 's => s.playerMp >= 90', 30000);
      const r = await page.evaluate(() => {
        const g = window.__game;
        const before = g.state().playerMp;
        const ok = g.castSkill('Q');
        const after = g.state().playerMp;
        const ok2 = g.castSkill('Q'); // 冷却中 (7s)
        const after2 = g.state().playerMp;
        return { before, ok, after, ok2, after2 };
      });
      assert(r.ok === true, 'castSkill(Q) 应返回 true');
      assert(r.before - r.after >= 20, `Q 应扣蓝 ~25, 实际 ${r.before} -> ${r.after}`);
      assert(r.ok2 === false, '冷却中 castSkill(Q) 应返回 false');
      assert(r.after2 >= r.after - 1, `冷却中不应再扣蓝, 实际 ${r.after} -> ${r.after2}`);
      return `MP ${r.before} -> ${r.after}, 冷却中二次释放被拒且未扣蓝`;
    });

    // ---------- 6. 技能 E 闪现 ----------
    await check('技能 E 奥术闪现: 位移明显 + 扣蓝 ~20', async () => {
      await page.mouse.move(1350, 300, { steps: 5 }); // 朝屏幕右上闪现
      await sleep(400); // 等 mouseGround 更新到新位置
      const r = await page.evaluate(() => {
        const g = window.__game;
        const s0 = g.state();
        const ok = g.castSkill('E');
        const s1 = g.state();
        return { ok, p0: s0.playerPos, p1: s1.playerPos, mp0: s0.playerMp, mp1: s1.playerMp };
      });
      const dist = Math.hypot(r.p1.x - r.p0.x, r.p1.z - r.p0.z);
      assert(r.ok === true, 'castSkill(E) 应返回 true');
      assert(dist > 4, `闪现位移应 >4 (设计 8.6), 实际 ${dist.toFixed(2)}`);
      assert(r.mp0 - r.mp1 >= 15, `E 应扣蓝 ~20, 实际 ${r.mp0} -> ${r.mp1}`);
      return `位移 ${dist.toFixed(2)} 单位, MP ${r.mp0} -> ${r.mp1}`;
    });

    // ---------- 7. 技能 R 星陨 + 截图 ----------
    await check('技能 R 星陨: 扣蓝 ~40 + 03-skill 截图', async () => {
      await waitState(page, 's => s.playerMp >= 45', 30000);
      await page.mouse.move(1050, 220, { steps: 5 }); // 陨石落在右上敌群方向
      await sleep(400);
      const r = await page.evaluate(() => {
        const g = window.__game;
        const before = g.state().playerMp;
        const ok = g.castSkill('R');
        const after = g.state().playerMp;
        return { before, ok, after };
      });
      assert(r.ok === true, 'castSkill(R) 应返回 true');
      assert(r.before - r.after >= 35, `R 应扣蓝 ~40, 实际 ${r.before} -> ${r.after}`);
      await sleep(550); // 预警圈已展开 / 首颗陨石将至
      const f = await shot(page, '03-skill.png');
      return `MP ${r.before} -> ${r.after}, ${f}`;
    });

    // ---------- 8. 普攻: 真实鼠标 + 击杀 ----------
    await check('普攻: 真实鼠标按住左键射火球 + 02-combat 截图 + 造成击杀', async () => {
      await page.evaluate(() => window.__game.debugSetPlayerHp(100));
      const s0 = await state(page);
      if (s0.enemyCount === 0 || s0.wave > 1) {
        // R 已清场等极端情况: 退化为断言已有击杀, 不假装测了普攻击杀
        assert(s0.kills > 0, `敌群已被清但 kills=${s0.kills}`);
        return `注: 进入本用例时 wave=${s0.wave} enemyCount=${s0.enemyCount} kills=${s0.kills}, 普攻击杀断言退化为已有击杀`;
      }
      const kills0 = s0.kills;
      let toppedUp = false;
      try {
        // 真实鼠标: 瞄屏幕上方敌群, 按住左键连射, 中途截图
        await page.mouse.move(CENTER.x, 180, { steps: 5 });
        await page.mouse.down();
        await sleep(900);
        await shot(page, '02-combat.png');
        await sleep(1600);
        // 旋转瞄准扫射: 敌人已围拢玩家, 朝各方向连射必然命中;
        // 间歇补 Q (冷却/蓝量允许时) 加速击杀
        const deadline = Date.now() + 30000;
        let angle = 0;
        while (Date.now() < deadline) {
          const s = await state(page);
          if (s.kills > kills0) break;
          if (s.playerHp < 45) {
            await page.evaluate(() => window.__game.debugSetPlayerHp(100));
            toppedUp = true;
          }
          angle += Math.PI / 4;
          await page.mouse.move(
            CENTER.x + Math.cos(angle) * 340,
            CENTER.y + Math.sin(angle) * 300,
            { steps: 2 },
          );
          await page.evaluate(() => window.__game.castSkill('Q')); // 冷却中返回 false, 无副作用
          await sleep(450);
        }
      } finally {
        await page.mouse.up().catch(() => {});
      }
      const s1 = await state(page);
      assert(s1.kills > kills0,
        `普攻应造成击杀, kills ${kills0} -> ${s1.kills} (enemyCount=${s1.enemyCount}, HP=${s1.playerHp})`);
      return `kills ${kills0} -> ${s1.kills}, 02-combat.png 已截${toppedUp ? ', 期间回血脚手架触发' : ''}`;
    }, 60000);

    // ---------- 9. 波次推进 ----------
    await check('波次推进: debugKillAllEnemies -> 下一波 + 新敌人', async () => {
      const wave0 = (await state(page)).wave;
      await page.evaluate(() => window.__game.debugKillAllEnemies());
      await waitState(page, `s => s.wave > ${wave0} && s.enemyCount > 0`, 45000);
      const s = await state(page);
      return `wave ${wave0} -> ${s.wave}, enemyCount=${s.enemyCount}, kills=${s.kills}`;
    }, 60000);

    // ---------- 10. 性能采样 (战斗场景 >=5s) ----------
    await check('性能采样: 战斗场景 10 秒 FPS / 帧时间 / draw calls / triangles', async () => {
      await page.evaluate(() => window.__game.debugSetPlayerHp(100));
      await page.evaluate(() => {
        window.__perf = { deltas: [], calls: [], tris: [], last: performance.now(), stop: false };
        const loop = (t) => {
          const p = window.__perf;
          if (p.stop) return;
          const d = t - p.last;
          p.last = t;
          if (d > 0 && d < 5000) {
            p.deltas.push(d);
            const info = window.__game.rendererInfo();
            p.calls.push(info.calls);
            p.tris.push(info.triangles);
          }
          requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      });
      // 采样期间持续战斗输入: 按住左键连射 + 缓慢转瞄
      await page.mouse.move(CENTER.x, 200, { steps: 3 });
      await page.mouse.down();
      const t0 = Date.now();
      let angle = -Math.PI / 2;
      try {
        while (Date.now() - t0 < 10000) {
          angle += 0.35;
          await page.mouse.move(
            CENTER.x + Math.cos(angle) * 360,
            CENTER.y + Math.sin(angle) * 280,
            { steps: 2 },
          );
          await sleep(400);
        }
      } finally {
        await page.mouse.up().catch(() => {});
      }
      const raw = await page.evaluate(() => {
        window.__perf.stop = true;
        return {
          deltas: window.__perf.deltas,
          calls: window.__perf.calls,
          tris: window.__perf.tris,
          fpsState: window.__game.state().fps,
          enemyCount: window.__game.state().enemyCount,
          wave: window.__game.state().wave,
        };
      });
      const deltas = raw.deltas.slice(2); // 去掉启动抖动
      // SwiftShader 软件渲染帧率极低 (实测约 2 FPS), 这里只断言采样有效,
      // 不对 FPS 设通过线 —— FPS 数字如实写进报告, 不代表真实 GPU。
      assert(deltas.length >= 8, `采样帧数过少: ${deltas.length} (10 秒内), 无法统计`);
      assert(raw.calls.length > 0 && Math.max(...raw.calls) > 0, 'rendererInfo draw calls 为 0');
      const sorted = [...deltas].sort((a, b) => a - b);
      const totalMs = deltas.reduce((a, b) => a + b, 0);
      const avgFrame = totalMs / deltas.length;
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
      const worst = sorted[sorted.length - 1];
      const slowCount = Math.max(1, Math.floor(deltas.length * 0.01));
      const slowAvg = sorted.slice(-slowCount).reduce((a, b) => a + b, 0) / slowCount;
      const avg = (arr) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
      perf = {
        seconds: totalMs / 1000,
        frames: deltas.length,
        avgFps: 1000 / avgFrame,
        minFps: 1000 / worst,
        low1Fps: 1000 / slowAvg,
        avgFrameMs: avgFrame,
        p95FrameMs: p95,
        maxFrameMs: worst,
        avgCalls: avg(raw.calls),
        maxCalls: Math.max(...raw.calls),
        avgTris: avg(raw.tris),
        maxTris: Math.max(...raw.tris),
        fpsState: raw.fpsState,
        wave: raw.wave,
        enemyCount: raw.enemyCount,
      };
      return `avg ${perf.avgFps.toFixed(1)} FPS, 1% low ${perf.low1Fps.toFixed(1)}, ` +
        `帧 ${perf.avgFrameMs.toFixed(1)}ms (p95 ${perf.p95FrameMs.toFixed(1)}), ` +
        `calls avg ${Math.round(perf.avgCalls)}/max ${perf.maxCalls}, ` +
        `tris avg ${Math.round(perf.avgTris)}/max ${perf.maxTris}`;
    }, 60000);

    // ---------- 11. 受伤与失败结算 ----------
    await check('失败: debugSetPlayerHp(0) -> defeat + 结算界面', async () => {
      await page.evaluate(() => window.__game.debugSetPlayerHp(0));
      await waitState(page, "s => s.phase === 'defeat'", 20000);
      await page.locator('#result').waitFor({ state: 'visible', timeout: 20000 });
      const title = (await page.locator('#result-title').textContent()) || '';
      assert(title.includes('星辉熄灭'), `失败结算标题应为「星辉熄灭」, 实际「${title}」`);
      return `结算标题「${title}」`;
    });

    // ---------- 12. 重开 ----------
    await check('重开: 点再来一局 -> playing / 血量回满 / wave=1', async () => {
      await page.click('#btn-again');
      await waitState(page, "s => s.phase === 'playing'", 20000);
      const s = await state(page);
      assert(s.playerHp === 100, `重开后 HP 应回满 100, 实际 ${s.playerHp}`);
      assert(s.wave === 1, `重开后 wave 应为 1, 实际 ${s.wave}`);
      assert(s.enemyCount > 0, `重开后 enemyCount 应 >0, 实际 ${s.enemyCount}`);
      return `HP=${s.playerHp}, wave=${s.wave}, enemyCount=${s.enemyCount}`;
    });

    // ---------- 13. Boss 战 ----------
    const bossPage = await ctx.newPage();
    watchPage(bossPage, 'boss');
    await bossPage.bringToFront(); // 避免后台页 rAF 被节流
    await check('Boss: ?boss=1 -> bossHp>0 + 血条可见 + 攻击后 bossHp 下降 + 04-boss 截图', async () => {
      await bossPage.goto(base + '/?boss=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
      await waitReady(bossPage);
      await waitState(bossPage, 's => s.phase === "playing" && s.bossHp !== null && s.bossHp > 0', 30000);
      await bossPage.locator('#boss-bar').waitFor({ state: 'visible', timeout: 20000 });
      const bossHp0 = (await state(bossPage)).bossHp;
      // Boss 出生在玩家正北 (0,-13), 玩家 (0,8): 相机 yaw 45° 下为屏幕右上 45° 方向。
      // 先等它走近几秒再截图, 避免出生点在画面上边缘外。
      await sleep(4500);
      await bossPage.mouse.move(1150, 100, { steps: 5 });
      await sleep(400);
      let shotInfo = '';
      try {
        await bossPage.mouse.down();
        await sleep(1200); // 火球在飞
        shotInfo = await shot(bossPage, '04-boss.png');
        // 持续射击直到 Boss 掉血; 12 秒未掉血则扫射上半屏修正瞄准
        const deadline = Date.now() + 35000;
        const sweepAt = Date.now() + 12000;
        let angle = -Math.PI / 4;
        while (Date.now() < deadline) {
          const s = await state(bossPage);
          if (s.bossHp !== null && s.bossHp < bossHp0) break;
          if (s.playerHp < 45) {
            await bossPage.evaluate(() => window.__game.debugSetPlayerHp(100));
          }
          if (Date.now() > sweepAt) {
            angle += 0.3;
            await bossPage.mouse.move(
              CENTER.x + Math.cos(angle) * 420,
              CENTER.y + Math.sin(angle) * 330,
              { steps: 2 },
            );
          }
          await sleep(500);
        }
      } finally {
        await bossPage.mouse.up().catch(() => {});
      }
      const s = await state(bossPage);
      assert(s.bossHp !== null && s.bossHp < bossHp0,
        `攻击后 bossHp 应下降, 实际 ${bossHp0} -> ${s.bossHp}`);
      return `bossHp ${bossHp0} -> ${s.bossHp}, ${shotInfo}`;
    }, 90000);

    // ---------- 14. 胜利结算 ----------
    await check('胜利: 击杀 Boss -> victory + 结算界面 + 05-victory 截图', async () => {
      await bossPage.evaluate(() => window.__game.debugKillAllEnemies());
      await waitState(bossPage, "s => s.phase === 'victory'", 30000);
      await bossPage.locator('#result').waitFor({ state: 'visible', timeout: 20000 });
      const title = (await bossPage.locator('#result-title').textContent()) || '';
      assert(title.includes('守望者已陨落'), `胜利结算标题应为「守望者已陨落」, 实际「${title}」`);
      await sleep(800); // 庆祝粒子
      const f = await shot(bossPage, '05-victory.png');
      return `结算标题「${title}」, ${f}`;
    }, 60000);

    // ---------- 15. console / pageerror ----------
    await check('console/pageerror 为 0 (manifest 404 白名单)', async () => {
      assert(pageErrors.length === 0, `pageerror ${pageErrors.length} 条: ${pageErrors.join(' | ')}`);
      assert(consoleErrors.length === 0,
        `console error ${consoleErrors.length} 条: ${consoleErrors.join(' | ')}`);
      return `白名单 manifest.json 404 共 ${whitelisted404} 条 (设计行为), 其余错误 0`;
    });
  } finally {
    await browser.close().catch(() => {});
    server.kill();
  }

  // ---------------- 性能报告 ----------------
  writePerfReport(port);
  if (perf) {
    console.log('\n性能摘要 (SwiftShader 软件渲染, 不代表真实 GPU):');
    console.log(`  场景: 第 ${perf.wave} 波战斗, 采样 ${perf.seconds.toFixed(1)}s / ${perf.frames} 帧`);
    console.log(`  FPS: 均值 ${perf.avgFps.toFixed(1)}, 1% low ${perf.low1Fps.toFixed(1)}, 最低(最慢帧) ${perf.minFps.toFixed(1)}`);
    console.log(`  帧时间: 均值 ${perf.avgFrameMs.toFixed(1)}ms, p95 ${perf.p95FrameMs.toFixed(1)}ms, 最大 ${perf.maxFrameMs.toFixed(1)}ms`);
    console.log(`  Draw calls: 均值 ${Math.round(perf.avgCalls)}, 最大 ${perf.maxCalls}`);
    console.log(`  Triangles: 均值 ${Math.round(perf.avgTris)}, 最大 ${perf.maxTris}`);
    console.log('  报告: tests/perf-report.md');
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\n结果: ${passed} 通过, ${failed} 失败, 共 ${results.length} 条`);
  if (failed > 0) {
    for (const r of results.filter((x) => !x.ok)) console.log(`  FAIL: ${r.name} — ${r.detail}`);
  }
  process.exitCode = failed > 0 ? 1 : 0;
}

function writePerfReport(port) {
  const lines = [];
  lines.push('# 《星辉法典 Aetherfall》性能报告');
  lines.push('');
  lines.push(`- 生成时间: ${new Date().toISOString()} (由 \`npm test\` 自动生成, 每次运行覆盖)`);
  lines.push(`- 服务: node scripts/serve.mjs (端口 ${port})`);
  lines.push(`- 视口: ${VIEWPORT.width}x${VIEWPORT.height}, deviceScaleFactor=1`);
  lines.push('- 渲染环境: **Chromium 无头 + SwiftShader 软件渲染** (`--use-angle=swiftshader`), 本机约 1.5 CPU。');
  lines.push('  **FPS/帧时间数字只反映软件渲染瓶颈, 不代表真实 GPU 表现**; 游戏内含自适应降级');
  lines.push('  (持续低帧率时像素比逐步降至 0.6) 与逻辑子步进 (单帧 dt 钳制 500ms)。');
  lines.push('  Draw calls / triangles 与渲染硬件无关, 可直接用于预算判断。');
  lines.push('');
  if (!perf) {
    lines.push('本次运行性能采样未完成 (见测试输出), 无数据。');
  } else {
    lines.push(`## 采样场景`);
    lines.push('');
    lines.push(`第 ${perf.wave} 波战斗中 (采样开始时 enemyCount=${perf.enemyCount}), 玩家按住左键连射火球并持续转瞄,`);
    lines.push(`rAF 采样 ${perf.seconds.toFixed(1)} 秒 / ${perf.frames} 帧, 每帧记录帧间隔与 renderer.info。`);
    lines.push('');
    lines.push('## 结果');
    lines.push('');
    lines.push('| 指标 | 值 |');
    lines.push('|---|---|');
    lines.push(`| FPS 均值 | ${perf.avgFps.toFixed(1)} |`);
    lines.push(`| FPS 1% low (最慢 1% 帧均值换算) | ${perf.low1Fps.toFixed(1)} |`);
    lines.push(`| FPS 最低 (最慢单帧换算) | ${perf.minFps.toFixed(1)} |`);
    lines.push(`| 游戏内 state().fps (采样结束时) | ${perf.fpsState} |`);
    lines.push(`| 帧时间均值 | ${perf.avgFrameMs.toFixed(1)} ms |`);
    lines.push(`| 帧时间 p95 | ${perf.p95FrameMs.toFixed(1)} ms |`);
    lines.push(`| 帧时间最大 | ${perf.maxFrameMs.toFixed(1)} ms |`);
    lines.push(`| Draw calls 均值 / 最大 | ${Math.round(perf.avgCalls)} / ${perf.maxCalls} |`);
    lines.push(`| Triangles 均值 / 最大 | ${Math.round(perf.avgTris)} / ${perf.maxTris} |`);
    lines.push('');
    lines.push('## 预算判断');
    lines.push('');
    const callVerdict = perf.maxCalls <= 200
      ? `最大 ${perf.maxCalls} 次, 在 200 次的舒适预算内, 对低端 GPU 也无压力`
      : perf.maxCalls <= 400
        ? `最大 ${perf.maxCalls} 次, 在 400 次的可接受预算内; 若目标含低端核显, 后续加特效时留意`
        : `最大 ${perf.maxCalls} 次, 超过 400 次预算, 建议合并材质/减少独立小物件或做实例化`;
    const triVerdict = perf.maxTris <= 300000
      ? `最大 ${perf.maxTris} 面, 远低于 30 万面的常规预算, 顶点量不是瓶颈`
      : perf.maxTris <= 800000
        ? `最大 ${perf.maxTris} 面, 在 80 万面预算内, 中端 GPU 可承受`
        : `最大 ${perf.maxTris} 面, 超过 80 万面预算, 建议检查高面数模型`;
    lines.push(`- Draw calls: ${callVerdict}。`);
    lines.push(`- Triangles: ${triVerdict}。`);
    if (perf.avgFrameMs > 500) {
      lines.push(`- 注意: 平均帧时间 ${perf.avgFrameMs.toFixed(0)}ms 超过逻辑 dt 钳制上限 500ms,`);
      lines.push('  此环境下游戏实际进入慢动作 (游戏内计时慢于真实时间); 真实 GPU 上帧时间');
      lines.push('  远低于钳制值则无此问题, 但弱设备/软件渲染场景值得留意。');
    }
    lines.push('- FPS: 软件渲染下帧率低是环境问题而非游戏问题; 真实 GPU 上需另行实测,');
    lines.push('  但从 draw calls / triangles 量级看, 场景负载对主流 GPU 应很轻。');
    lines.push('  若要验证, 在真实浏览器打开游戏看 HUD/控制台, 或把本测试的 Chromium');
    lines.push('  换成带 GPU 的环境重跑 `npm test` 对比本表。');
  }
  lines.push('');
  writeFileSync(join(ROOT, 'tests/perf-report.md'), lines.join('\n'));
}

main().catch((err) => {
  console.error('测试运行器异常:', err);
  process.exitCode = 1;
});
