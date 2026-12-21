# 星辉法典 Aetherfall

等距俯视角魔法 ARPG 原型：夜色魔法森林遗迹竞技场里，你扮演星辉法师，迎战 3 波魔物与奥术巨像·守望者。Three.js 构建，本地起服务即可游玩。法师/骷髅兵/水晶簇已换上 Tripo H2.5 生成模型（减面版），其余为程序化低多边形模型。

参考 MengTo 开源仓库 [MengTo/Skills](https://github.com/MengTo/Skills#alderford-game-skills) 的 Alderford game skills 方法（MIT 许可证），适配后的可复用技能在 `~/workspace/custom-skills/`（isometric_arpg_threejs、game_vfx_spells、character_rig_multipart、enemy_systems_threejs、optimize_threejs_games、game_visual_qa_persistence）。

## 运行

```bash
cd ~/workspace/games/aetherfall-arpg
node scripts/serve.mjs          # 默认 http://localhost:5173/
# 或指定端口：node scripts/serve.mjs 8080
```

浏览器打开地址，点「开始游戏」。无需构建、无需联网（Three.js 已落本地 `vendor/`）。直接双击 `index.html`（file://）因 ES module 跨域限制跑不起来，请用上面的静态服务。

调试参数：`?autostart=1` 直接开局，`?boss=1` 直接进入 Boss 战。

## 操作

| 输入 | 动作 |
|---|---|
| WASD / 方向键 | 移动（相对相机方向） |
| 鼠标 | 瞄准（角色朝向鼠标地面点） |
| 左键（可按住） | 火球术普攻 |
| Q | 冰霜新星：范围伤害 + 冻结/减速 |
| E | 奥术闪现：朝鼠标瞬移 + 落地护盾 |
| R | 终极·星陨：鼠标位置陨石雨 |
| 空格 | 闪避冲刺（无敌帧） |
| Shift | 疾跑 |
| 滚轮 | 缩放视角 |
| Esc / P | 暂停 |
| M | 静音开关 |

## 玩法流程

开始界面 → 第 1–3 波魔物（骷髅兵近战、暗影术士远程、石像蛮兽精英冲锋；波间休整回血回蓝）→ Boss 奥术巨像·守望者（环形弹幕、召唤、陨星预警，半血狂暴）→ 胜利/失败结算（用时、击杀、伤害统计）→ 再来一局。击杀掉落回血/回蓝光球，走近拾取。一局约 3–5 分钟。

## 工程结构

```
index.html            入口（importmap 指向本地 vendor）
styles.css            HUD / 菜单 / 结算界面样式
src/main.js           相机、输入、战斗、敌人 AI、波次流程、测试钩子
src/world.js          竞技场、森林、法阵、光影、雾、碰撞体
src/models.js         程序化低多边形模型（法师/骷髅/术士/蛮兽/Boss）
src/vfx.js            池化粒子系统 + 自定义 Shader（法阵/冲击环/护盾/传送门/萤火虫）
src/ui.js             血蓝条、技能冷却、伤害数字、敌人血条、横幅、结算
src/audio.js          WebAudio 合成音效（无音频文件）
src/assets.js         GLTF 资产导入：归一化/朝向修正/材质/骨骼动画映射/回退
src/utils.js          工具函数
vendor/               Three.js 0.188.0 本地副本（MIT，见 THREE-LICENSE.txt）+ GLTFLoader
assets/               外部 3D 资产目录约定（characters/monsters/weapons/props）
assets/manifest.example.json  资产清单示例，复制为 manifest.json 后生效
docs/ART_DIRECTION.md       美术方向：色板、造型、光照、UI 规范
docs/tripo-prompts.md       Tripo3D 提示词包（12 个资产，法师/骷髅/水晶已生成接入）
docs/asset-pipeline.md      3D 资产导入流程与 manifest 规范
docs/vfx-video-prompts.md   视频模型法术特效提示词（8 条，未调用付费模型）
tests/run.mjs         自动化测试（playwright-core + 本地 Chromium）
tests/perf-report.md  性能报告
screenshots/          自动截图（菜单/战斗/技能/Boss/结算）
scripts/serve.mjs     零依赖静态服务器
```

## Tripo 模型状态

2026-12-21 小样本三件套已用 Tripo H2.5 生成并接入：法师 `assets/characters/mage.glb`、骷髅兵 `assets/monsters/skeleton.glb`、水晶簇 `assets/props/prop_crystal_cluster.glb`（均减面：20k→8k/8k/2k tris，贴图 2048→1024；原文件在 `assets/_originals/`）。`assets/manifest.json` 已启用三者，加载失败自动回退程序化模型；删掉 manifest 条目即回滚。法师 H3.5 版导出撞付费墙，已改 H2.5 重生成。免费版规则：200 credits/月、H2.5 30 credits/次、H3.5 60/次但导出付费、免费导出 15 次仅 H2.5、模型公开不可商用；余额剩 60 credits、免费导出剩 12 次。三个模型无骨骼动画，游戏内用程序化整体动画（bob/倾斜/后坐）掩盖。完整流程见 `docs/asset-pipeline.md`，提示词与记录见 `docs/tripo-prompts.md`。

## 测试

```bash
npm test    # 起服务 + 无头 Chromium 跑断言、截图、性能采样
```

需要本机 Playwright Chromium 缓存（`~/.cache/ms-playwright/`）。详见 `tests/README.md` 与 `tests/perf-report.md`。注意：无头环境是 SwiftShader 软件渲染，帧率数字不代表真实 GPU。

## 已知限制

- 键鼠操作，未做移动端触控。
- GLTF 替换管线已用真实 Tripo 模型联调（法师/骷髅/水晶）；术士/蛮兽/Boss 仍为程序化模型。Tripo 免费版模型公开、不可商用。
- 音效为合成音，无头环境未做听感验收。
