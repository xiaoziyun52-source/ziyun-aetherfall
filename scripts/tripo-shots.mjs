// Tripo 资产验收截图：菜单(法师) / 战斗(骷髅) / 水晶近景
// 用法: node scripts/tripo-shots.mjs
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5399;
const proc = spawn(process.execPath, [join(ROOT, 'scripts/serve.mjs'), String(PORT)], { cwd: ROOT, stdio: 'ignore' });
const base = `http://localhost:${PORT}`;
for (let i = 0; i < 40; i++) {
  try { if ((await fetch(base + '/index.html')).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 200));
}
const exe = ['/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  (() => { try { return chromium.executablePath(); } catch { return null; } })()]
  .filter(Boolean).find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
const state = () => page.evaluate(() => window.__game.state());
const wait = (pred, timeout = 60000) => page.waitForFunction(
  (src) => window.__game?.ready && eval(src)(window.__game.state()), pred, { timeout, polling: 250 });

await page.goto(base + '/?autostart=1');
await wait('s => s.playerExternal && s.crystalsReplaced');
console.log('assets loaded', await state());
// 法师+水晶同框：传送到水晶簇 (-8.5,13.5) 旁，鼠标指向右上让法师朝向镜头侧
await page.evaluate(() => { window.__game.debugSetPlayerHp(100); window.__game.debugTeleport(-5.5, 11.0); window.__game.debugZoom(15); });
await page.mouse.move(1050, 320);
await page.waitForTimeout(2500);
await page.screenshot({ path: join(ROOT, 'screenshots/tripo-mage-crystal.png') });
console.log('shot mage-crystal', await state(), await page.evaluate(() => window.__game.rendererInfo()));
// 战斗：回中心等骷髅围上来
await page.evaluate(() => { window.__game.debugSetPlayerHp(100); window.__game.debugTeleport(0, 0); window.__game.debugZoom(21); });
await wait('s => s.externalModels >= 3', 90000).catch(() => {});
await page.mouse.move(1000, 380);
await page.waitForTimeout(4000);
await page.evaluate(() => window.__game.debugSetPlayerHp(100));
await page.screenshot({ path: join(ROOT, 'screenshots/tripo-combat.png') });
console.log('shot combat', await state(), await page.evaluate(() => window.__game.rendererInfo()));
// 水晶近景：传送贴近 (10.5,14.5) 簇，滚轮拉近
await page.evaluate(() => { window.__game.debugSetPlayerHp(100); window.__game.debugTeleport(8.0, 11.5); window.__game.debugZoom(13); });
await page.mouse.move(800, 450);
await page.waitForTimeout(2500);
await page.screenshot({ path: join(ROOT, 'screenshots/tripo-crystal-closeup.png') });
console.log('shot crystal', await state(), await page.evaluate(() => window.__game.rendererInfo()));
console.log('console errors:', errors.length, errors.slice(0, 5));
await browser.close();
proc.kill();
