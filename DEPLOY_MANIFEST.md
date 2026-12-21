# 《星辉法典 Aetherfall》部署清单

- 目标仓库：`xiaoziyun52-source/ziyun-aetherfall`（新建，GitHub Pages 部署）
- 自定义域名：`game.edohoo.com`（仓库根 `CNAME` 文件）；根域名 `edohoo.com` DNS 同样指向本 Pages 站，以后根域名改指向其他站不影响子域名
- 生成日期：2026-12-21
- 文件数：37（含本清单）；总大小约 6.5 MB
- 最大文件：`vendor/three.core.js` 1.50 MB；其次截图两张各约 1.3 MB；`vendor/three.module.js` 675 KB；GLB 三件 633/612/264 KB

## 目录摘要

```
index.html / styles.css        入口与样式（相对路径引用）
CNAME                          game.edohoo.com
.nojekyll                      关闭 Jekyll 处理
src/                           游戏源码 8 个 JS（main/world/models/vfx/ui/audio/assets/utils）
vendor/                        Three.js 0.188.0 本地版 + GLTFLoader 等 addons + MIT 许可证
assets/manifest.json           Tripo 资产登记（mage/skeleton/crystal_cluster）
assets/characters/mage.glb     Tripo 法师（减面 8000 tris）
assets/monsters/skeleton.glb   Tripo 骷髅兵（减面 8000 tris）
assets/props/prop_crystal_cluster.glb  Tripo 水晶簇（减面 1998 tris）
docs/                          美术方向 / Tripo 提示词 / 资产管线 / 视频特效提示词
scripts/                       本地静态服务 + 截图脚本
tests/                         自动化测试 + 性能报告
screenshots/                   仅保留 02-combat.png、tripo-combat.png 两张代表图
README.md / package.json
```

## 未进部署包（源目录保留）

- `node_modules/`（测试依赖，部署不需要）
- `assets/_originals/` 三个 Tripo 原始 GLB（共约 11 MB，减面版已足够）
- 其余截图：正式图 01/03/04/05/06、tripo 近景两张、dev-* 开发图（共约 11 MB，避免仓库臃肿）
- `package-lock.json`

## 验证记录（2026-12-21，部署目录实测）

- 相对路径检查：index.html 用 `./styles.css`、`./src/main.js`，importmap 指向 `./vendor/`；src 内无 localhost/127.0.0.1/绝对路径/外部 http 引用；manifest 三条 url 均为相对路径且文件存在。
- 静态服务冒烟（node scripts/serve.mjs）：`/`、index.html、styles.css、src/main.js、src/assets.js、vendor/three.module.js、GLTFLoader.js、assets/manifest.json、三个 GLB、CNAME 全部 HTTP 200，标题「星辉法典 Aetherfall」。
- 自动化测试（部署目录跑 tests/run.mjs，借源目录 node_modules 的 playwright-core，跑完已移除链接）：**14/15 通过、0 console/page error**。唯一失败「波次推进」为无头 SwiftShader 软件渲染下 45 秒等待超时（游戏内计时被 dt 钳制拖慢，环境问题）；同一代码在源目录此前 15/15 通过，部署包与源代码一致，无部署特有问题。性能采样：draw calls 均值 116、triangles 均值约 7.1 万（软件渲染 FPS 1.5 不代表真实 GPU）。
