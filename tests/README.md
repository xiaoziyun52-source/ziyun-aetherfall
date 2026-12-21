# 《星辉法典 Aetherfall》自动化测试

## 如何跑

```bash
npm test          # 等价于 node tests/run.mjs
```

运行器自包含:自己启动静态服务(`scripts/serve.mjs`,默认从 5199 起找空闲端口)、
启动 Chromium、跑全部用例、输出 PASS/FAIL 清单与性能摘要,结束后关闭浏览器与服务。
任一用例失败退出码非 0。全程约 4 分钟(软件渲染帧率约 2 FPS,等待均用轮询条件)。

## 前置条件

- Node.js(工程已用 ESM,`package.json` 的 `test` 脚本指向 `tests/run.mjs`)
- `playwright-core` 已装在 `node_modules`(devDependency,无需 `playwright install`)
- Chromium 可执行文件:默认用本机缓存
  `/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`,
  可用环境变量 `CHROMIUM_PATH` 覆盖;启动参数含 `--use-angle=swiftshader`
  保证无头 WebGL(软件渲染)。
- 可选:`AETHERFALL_PORT` 指定静态服务端口(默认 5199 起自动找空闲)。

不付费、不登录、不访问外网:游戏无外部资源,Three.js 为本地 vendor。

## 覆盖范围

经 `window.__game` 测试钩子 + 真实键盘/鼠标输入断言:

- 加载:ready、菜单 phase、标题可见
- 开局:点开始按钮 → playing / wave=1 / 敌人生成
- 移动:WASD 按住位移;暂停:Esc 开/关
- 技能:Q 扣蓝与冷却中不重复扣蓝、E 闪现位移、R 大额扣蓝
- 普攻:真实鼠标按住左键连射 + 旋转瞄准造成击杀
- 波次推进:`debugKillAllEnemies()` → 下一波
- 性能:战斗场景采样 10 秒 FPS / 帧时间 / draw calls / triangles
  (只断言采样有效,不对软件渲染 FPS 设通过线)
- 失败与重开:`debugSetPlayerHp(0)` → defeat 结算 → 再来一局回满
- Boss:`?boss=1` → bossHp>0、血条可见、攻击后掉血
- 胜利:击杀 Boss → victory 结算
- console error / pageerror 为 0;启动时 `assets/manifest.json` 不存在的
  一条 404 日志是设计行为(静默回退程序化模型),白名单并计数上报

个别用例用 `debugSetPlayerHp(100)` 回血,避免站桩测试时被小怪打死干扰
被测对象,属测试脚手架。

## 产物位置

- 截图:`screenshots/01-menu.png`(开始界面)、`02-combat.png`(战斗+火球)、
  `03-skill.png`(R 星陨预警)、`04-boss.png`(Boss 战+血条)、
  `05-victory.png`(胜利结算),视口 1600x900,每次运行覆盖。
  (`screenshots/dev-*.png` 为开发期截图,测试不触碰。)
- 性能报告:`tests/perf-report.md`,每次运行自动生成覆盖,含环境说明
  (SwiftShader 软件渲染、约 1.5 CPU,FPS 不代表真实 GPU)与
  draw call / triangles 预算判断。
