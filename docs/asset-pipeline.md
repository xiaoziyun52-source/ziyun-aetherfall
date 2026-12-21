# 3D 资产导入流程 — Tripo GLB 进游戏

> 从 Tripo 导出 GLB 到在《星辉法典 Aetherfall》（Three.js）里替换程序化模型的完整流程。
> 提示词见 `tripo-prompts.md`；美术标准见 `ART_DIRECTION.md`。
> 2026-12-21 已实际导入三件套（法师/骷髅/水晶，H2.5 生成+减面），本文为执行手册并已回填实测结论。

## 1. 目录约定

```text
~/workspace/games/aetherfall-arpg/
├── assets/
│   ├── characters/    # 玩家
│   ├── monsters/      # 骷髅兵 / 术士 / 蛮兽 / Boss
│   ├── weapons/       # 法杖等单独武器
│   └── props/         # 树 / 水晶 / 石柱 / 火把 / 蘑菇 / 拱门
├── assets/manifest.json   # 资产清单（游戏代码 src/assets.js 读取）
├── docs/
└── src/
    └── assets.js      # 资产加载器：读 manifest，加载 GLB 或回退程序化模型
```

规则：

- GLB 单文件自带贴图，直接放对应分类目录；不在 `assets/` 里散放贴图文件。若 Tripo 导出的是 GLB+外置贴图，优先重新导出内嵌贴图的 GLB；实在不行，贴图与 GLB 同目录同名前缀，并记入 manifest 备注。
- 程序化模型代码保留不删：它是回退方案（manifest 没登记/加载失败/动画缺失时用），也是截图对比的基准。
- 原始导出文件（未改名、未处理）先放 `assets/_raw/`（不进游戏、不提交大文件前先确认仓库策略），处理合格的成品才进分类目录。

## 2. 命名规范

文件名 = 资产 id + `.glb`，全小写下划线，与 manifest 的 `id` 一一对应：

| id | 文件 | 目录 | 目标身高/尺寸 |
|---|---|---|---|
| `player_mage` | `player_mage.glb` | characters/ | 1.7m |
| `skeleton_warrior` | `skeleton_warrior.glb` | monsters/ | 1.6m |
| `shadow_warlock` | `shadow_warlock.glb` | monsters/ | 1.75m |
| `stone_brute` | `stone_brute.glb` | monsters/ | 2.4m |
| `boss_arcane_colossus` | `boss_arcane_colossus.glb` | monsters/ | 4.5m |
| `weapon_staff` | `weapon_staff.glb` | weapons/ | 长 1.5m |
| `prop_pine_tree` | `prop_pine_tree.glb` | props/ | 3.5–5m |
| `prop_crystal_cluster` | `prop_crystal_cluster.glb` | props/ | 0.8–1.6m |
| `prop_broken_pillar` | `prop_broken_pillar.glb` | props/ | 2.5–4m |
| `prop_torch` | `prop_torch.glb` | props/ | 1.8m |
| `prop_mushrooms` | `prop_mushrooms.glb` | props/ | 0.3–0.8m |
| `prop_ruin_arch` | `prop_ruin_arch.glb` | props/ | 4–5m |

变体加后缀：`prop_pine_tree_b.glb`、`skeleton_warrior_elite.glb`。不用中文名、不用空格、不用版本号堆在文件名里（版本靠 Git）。

## 3. manifest.json 格式（与代码 src/assets.js 一致，2026-12-21 对齐）

游戏启动时 `src/assets.js` 的 `loadManifestModels()` 读取 `assets/manifest.json`（复制 `assets/manifest.example.json` 改即可）：登记了的角色用 GLB，没登记/加载失败自动回退程序化模型——替换可以一个个来，游戏任何时刻都能跑。manifest 不存在时纯程序化游玩（浏览器控制台会有一条该文件的 404 网络日志，属正常探测，JS 层静默回退）。

当前代码接了 5 个角色键：`mage`（玩家法师）、`skeleton`（骷髅兵）、`warlock`（暗影术士）、`brute`（石像蛮兽）、`boss`（奥术巨像），外加道具键 `props.crystal_cluster`（水晶簇，`world.replaceCrystals` 把 GLB 克隆到全部 14 簇位置、失败保留程序化水晶）。其余武器/道具（法杖、松树等）暂未接 manifest 替换。manifest 条目另支持 `emissiveColor`（Tripo 导出无 emissive 通道时补发光色）与 `roughness`（加载器强制 metalness=0、roughness 按此值，默认角色 0.85/水晶 0.35）。

### 3.1 字段说明（每个角色条目）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `url` | string | 是 | GLB 路径（相对游戏根，如 `assets/characters/mage.glb`） |
| `targetHeight` | number | 否 | 目标身高（世界单位）。加载器按包围盒高度等比缩放归一化、脚底贴地、水平居中。缺省值：mage 2.35 / skeleton 2.3 / warlock 2.9 / brute 3.1 / boss 5.4（与程序化模型同高，保证替换后比例不变） |
| `rotationY` | number | 否 | 朝向修正（弧度）。游戏约定 Y-up、面向 +Z；模型面朝 -Z 填 `3.1416`，面朝 +X 填 `-1.5708`，面朝 -X 填 `1.5708` |
| `flatShading` | boolean | 否 | 默认 `true`；加载器遍历材质设 flatShading |
| `emissiveIntensity` | number | 否 | 材质自发光强度倍率，默认 1；发光件太暗填 1.2–2.0 |
| `castShadow` | boolean | 否 | 默认 `true` |

动画不需要在 manifest 里映射：加载器按名字模糊匹配自动归类 `idle/run/attack/cast/death`（见第 5 节），缺失动作走程序化动画回退。

### 3.2 完整示例（即 assets/manifest.example.json）

```json
{
  "characters": {
    "mage":     { "url": "assets/characters/mage.glb",     "targetHeight": 2.35, "rotationY": 0, "flatShading": true, "emissiveIntensity": 1.0, "castShadow": true },
    "skeleton": { "url": "assets/monsters/skeleton.glb",   "targetHeight": 2.3,  "rotationY": 0, "flatShading": true, "emissiveIntensity": 1.0, "castShadow": true },
    "warlock":  { "url": "assets/monsters/warlock.glb",    "targetHeight": 2.9,  "rotationY": 0, "flatShading": true, "emissiveIntensity": 1.2, "castShadow": true },
    "brute":    { "url": "assets/monsters/brute.glb",      "targetHeight": 3.1,  "rotationY": 0, "flatShading": true, "emissiveIntensity": 1.0, "castShadow": true },
    "boss":     { "url": "assets/monsters/boss.glb",       "targetHeight": 5.4,  "rotationY": 0, "flatShading": true, "emissiveIntensity": 1.2, "castShadow": true }
  }
}
```

约定：manifest 里**没有**的角色，游戏自动用程序化模型。替换进度 = manifest 条目数，不需要改游戏代码。

## 4. 导入处理（加载器 src/assets.js 负责，人工负责核对）

加载每个 GLB 时按顺序处理：

1. **比例归一化**：计算包围盒高度 `h`，整体缩放 `targetHeight / h`。不信任生成尺寸——Tripo 导出可能是任意单位，归一化后身高才与设计一致。缩放后复查宽度：蛮兽/Boss 宽高比若明显偏离设计（太瘦），是候选问题，换候选而不是非等比拉伸（非等比拉伸会毁贴图与骨骼）。
2. **坐标系与朝向修正**：游戏约定 Y-up、面向 +Z。manifest 的 `rotationY`（弧度）声明朝向修正：面朝 -Z 填 3.1416，+X 填 -1.5708，-X 填 1.5708。若模型横躺（Z-up 导出），预处理修好再入库——manifest 不堆一次性修正。
3. **原点在脚底**：包围盒底面应对齐 y=0。加载器自动把模型下移使底面贴地、水平居中，无需人工填偏移。
4. **材质 PBR 调整**：遍历材质设 `flatShading`（默认开）、按 manifest 的 `emissiveIntensity` 缩放自发光强度（保留材质原 emissive 颜色）。贴图发灰先查这里（见第 7 节），不要回去改贴图。
5. **阴影**：按 `castShadow` 设投射；地面统一接收。角色/Boss 必投射，否则夜晚场景里像飘着。
6. **骨骼与动画**：见第 5 节。

## 5. 骨骼动画与名字映射

游戏动作集固定五个：`idle / run / attack / cast / death`（受击 hit 由闪白+击退程序化表现，不占骨骼动作）。GLB 内片段名五花八门（`Idle`、`walk_cycle`、`Armature|Attack`…），加载器 `mapAnimations()` 按正则模糊匹配自动对齐（无需 manifest 映射）：

- 加载器用 `THREE.AnimationMixer` 播放映射后的片段；切换动作用 crossfade（0.15–0.25s），attack/cast/death 为一次性动作（LoopOnce + clampWhenFinished），idle/run 循环。
- **缺失动画回退程序化动画**：映射里没有的动作，自动用程序化补间顶替——idle=呼吸浮动（y 正弦微动+微倾）、run=上下颠簸+前倾、attack/cast=前冲/抬臂等效的整体位移旋转、hit=后仰+闪白、death=倒地旋转+下沉淡出。回退动画作用在模型根节点上，与骨骼动画可叠加（骨骼播 idle，根节点做 hit 后仰）。
- Tripo 静态模型（无骨骼）完全走程序化动画也能玩；绑骨质量差（关节扭曲）时宁可弃骨骼全回退，不要播畸形动画。
- 武器挂点：法杖单独资产时挂到手骨骼（找名字含 `hand` 的骨骼，右手优先）；无骨骼时挂模型根节点的固定偏移（按身高比例算），施法时随根节点动画动。

## 6. 质量检查清单（每个资产入库前逐项过，不过不进 manifest）

- [ ] **面数**：角色 3k–8k tris、Boss 8k–15k、武器 500–1.5k、道具 500–2k。超标先减面（Tripo 导出选项或 Blender decimate），不带病入库。
- [ ] **贴图**：1024（Boss 2048）；无拉伸糊块、无水印/文字；色块干净、未烘焙光影。
- [ ] **骨骼**（角色类）：骨骼数合理（人形约 20–60 根）；A-pose 下关节不扭曲；无骨骼则确认程序化回退可接受。
- [ ] **包围盒**：归一化后身高 = targetHeight；宽深比例符合设计（蛮兽宽、术士瘦高）；底面贴 y=0 不悬空不埋地。
- [ ] **朝向**：面向 +Z（游戏内移动方向与模型脸朝向一致）；左右手/武器侧别正确。
- [ ] **剪影与发光点**：等距俯视截图里认得出是谁；发光点（杖顶/眼/核心/裂纹）位置与颜色符合美术方向。
- [ ] **阴影**：castShadow 设置正确，阴影形状正常（无缺面漏光）。
- [ ] **材质**：flat-shading 生效（面片感）；roughness/metalness 在规范区间；emissive 只在该发光处。
- [ ] **动画**：映射的每个片段实播一遍无畸形；缺失动作回退触发正确。
- [ ] **性能**：单文件大小合理（角色 GLB 建议 < 5MB，道具 < 2MB）；同屏多实例道具用克隆/实例化，不重复加载。

检查工具：浏览器控制台打印加载器日志（面数/包围盒/动画名列表）；或用 glTF 查看器（如在线 glTF Viewer / Blender）预检。面数统计以 tris 计，quad 模型按三角化后计。

## 7. 常见问题与修法

| 问题 | 常见原因 | 修法 |
|---|---|---|
| 模型横躺/面朝天 | 导出 Z-up，或生成姿态本身躺倒 | 先分清：整体旋转 90° 能站直 = 坐标系问题，预处理旋转后重新导出或 manifest 声明修正；四肢姿态本身躺倒 = 候选废弃重抽 |
| 比例离谱（巨人/蚂蚁） | 生成单位任意 | 正常现象，靠 targetHeight 归一化；归一化后仍怪 = 宽高比问题，换候选，不非等比拉伸 |
| 贴图发灰/发暗 | 材质 metalness 过高、roughness 异常、贴图色彩空间未设 sRGB | 在建模/预处理阶段把 metalness 降到 0、roughness 提到 0.85 后重新导出（加载器不覆盖这两项）；加载器确保贴图 `colorSpace = SRGBColorSpace`；再不行查场景光照是否被雾吃掉 |
| 动画名对不上/播不出来 | 片段名带前缀、大小写不符、映射写错 | 控制台打印 GLB 全部动画名，确认片段名含 idle/run/walk/attack/cast/death 等关键词（模糊匹配规则见 src/assets.js 的 ANIM_PATTERNS）；仍播不出查骨骼轨道是否为空 |
| 模型黑成一团 | **Tripo 导出 TANGENT 全零**（2026-12-21 实测三件套全中招）使法线贴图 TBN 退化；或法线反转、flat-shading 冲突 | 加载器已自动删 tangent 属性让 three 用导数重建（src/assets.js）；仍黑再查法线朝向与材质 side |
| 发光不亮 | emissive 未设/强度太低/无 bloom 时只靠 emissive | 提高 intensity 到 1.6–2.5；必要时叠加光晕 sprite；查 match 子串是否匹配到材质名 |
| 脚悬空/埋地 | 原点不在脚底、袍摆包围盒误差 | 加载器底面对齐 + yOffset 微调（±0.02–0.05m 级别） |
| 朝向反了（倒着走） | rotationY 填错 | 改 manifest 的 rotationY，不要改移动代码 |
| 武器飘在空中 | 挂点骨骼名不对/无骨骼偏移错 | 打印骨骼名找 hand 骨；无骨骼时按身高比例重算固定偏移 |
| 文件太大加载慢 | 贴图 4K、面数爆表 | 贴图压到 1024、减面；道具多实例共用一份几何 |

## 8. 替换程序化模型的步骤（标准动作，逐个资产走）

1. **生成**：按 `tripo-prompts.md` 对应条目生成，挑剪影最好的候选；记录回填到该文件第 5 节记录表。
2. **导出**：Tripo 导出 GLB（内嵌贴图），原始文件放 `assets/_raw/`。
3. **预检**：glTF 查看器/Blender 打开看：站姿、朝向、面数、贴图、动画名列表。横躺/畸形在此拦下，不进游戏目录。
4. **放文件**：按命名规范改名，放进 `assets/` 对应分类目录。
5. **改 manifest**：在 `assets/manifest.json` 的 `characters` 里加/改对应角色条目（url/targetHeight/rotationY/flatShading/emissiveIntensity/castShadow）。
6. **刷新验证**：启动游戏刷新，确认模型出现、身高正确、朝向正确、发光点对、动画/回退正常、阴影正常。控制台无加载报错。
7. **截图对比**：同机位截替换前（程序化）/后（GLB）两张图，查剪影、色板、发光、可读性（美术方向第 9 节三查）。不合格就回退：删 manifest 条目即自动恢复程序化模型，再决定重抽还是修参数。
8. **登记**：更新 `tripo-prompts.md` 记录表；提交 Git 时 GLB 与 manifest 同批提交，commit 信息写资产 id。

回滚永远是一步：**删掉/注释 manifest 里该条目**，游戏立即回到程序化模型。所以任何替换都不怕试错——怕的是不截图验证就宣布完成。
