# 法术特效视频提示词包 — 《星辉法典 Aetherfall》

> 给视频生成模型（文生视频 / 图生视频）的法术特效提示词，每技能一条，可直接复制。
> 美术基线见 `ART_DIRECTION.md`（色板、发光克制、可读性优先）。

## 0. 状态与两种用法

- **本轮未调用任何付费视频模型，未登录、未付费。** 本文件只是提示词准备；真正生成前需 Madison 确认用哪家、额度/付费情况。
- **用法 A（主推）：参考拆解 → Three.js 复现。** 生成 1–3 秒特效视频后，拆解它的节奏（起手—爆发—消散的时间分配）、粒子形态、颜色层次，再用 Three.js 粒子 + shader 在游戏里复现。视频本身不进游戏，价值在「看清一个好特效长什么样、怎么动」。
- **用法 B：sprite sheet 序列帧素材。** 在纯黑/透明背景上生成，抽帧抠像做成序列帧贴图，游戏里用平面 billboard 播放。适合形态复杂、粒子难复现的效果（如传送门旋涡）。代价：固定视角、占贴图、与 3D 场景融合感弱；原型阶段优先用法 A。
- 两种用法都要求：**固定镜头、主体居中、纯黑或透明背景**——所以每条提示词都写死了这些约束，生成时不要改成运镜/场景背景，那样拆不了也抠不了。

### 游戏内已用粒子/shader 复现的项目（与代码规格一致，视频提示词是对照与升级参考）

| 游戏内已有实现 | 对应本文条目 | 实现方式 |
|---|---|---|
| 火球拖尾 | 2.1 火球术 | 粒子拖尾（橙芯黄边）+ 命中爆炸粒子 |
| 冰环 shader | 2.2 冰霜新星 | 地面扩散冰环 shader + 冰晶粒子 |
| 护盾 fresnel | 2.3 奥术闪现+护盾 | fresnel 边缘发光球壳 shader |
| 陨石预警+爆炸 | 2.4 星陨终极 | 红色预警圈 + 陨石坠落 + 爆炸粒子/冲击波 |
| 传送门 | 2.6 传送门出生 | 紫色旋涡 shader 平面 + 粒子吸入 |
| 萤火虫 | （环境氛围，无对应技能条目） | 全场漂浮微光粒子，青/暖黄 |

暗影弹（2.5）、治疗/拾取光球（2.7）、Boss 环形弹幕（2.8）为敌方/通用效果，游戏内以粒子弹体+光晕实现，视频提示词用于校准形态与节奏。

## 1. 通用参数（每条默认，条目内有差异才另注）

- **时长**：1–3 秒（技能爆发类 1–2 秒，传送门/护盾类 2–3 秒可循环）。
- **镜头**：固定机位、等距俯视角（约 45° 俯视、正交感、无透视畸变）、主体居中占画面约 60%、无运镜无缩放无抖动。
- **背景**：纯黑 `#000000`（便于 additive 叠加与抠像）；模型支持透明 alpha 时优先透明。不要地面、不要场景、不要人物全身入镜（除条目注明）。
- **帧率/分辨率**：24fps 起步（抽序列帧够用），分辨率 512×512 或 768×768 方形优先（特效是方形主体）；做参考拆解可 720p。最终进游戏的序列帧会压到 256–512 单帧，不必生成 4K。
- **风格词固定**：`stylized game VFX, low-poly game style, clean shapes, glowing particles` 每条都带，与游戏低多边形风格对齐，避免生成写实电影特效（好看但复现不了、也与画面不搭）。
- **负面词通用**：

```text
camera movement, zoom, pan, realistic, photorealistic, background scenery, landscape, text, watermark, blurry, deformed, extra objects
```

- **图生视频用法**：有程序化特效截图时，把截图作首帧、提示词描述运动过程，形态一致性比纯文生好；没有截图就纯文生抽 2–3 个候选挑节奏最好的。

---

## 2. 技能条目

### 2.1 火球术 Fireball

- **用途**：参考复现火球拖尾与命中爆炸的节奏/层次（游戏内已有粒子拖尾，对照升级）。
- **时长**：1.5 秒；**循环**：不需要（单次发射+爆炸）。
- **Prompt**：

```text
Stylized game VFX, a glowing fireball with bright yellow-white core and orange flame shell flying in a straight line across the frame leaving a trail of fire particles and sparks, then exploding into a burst of orange flames and embers, fixed isometric top-down camera, orthographic look, subject centered, pure black background, clean shapes, glowing particles, low-poly game style, no camera movement
```

- **要点**：看三段节奏——飞行拖尾的粒子密度、爆炸瞬间的扩散速度、余烬消散时长。颜色层次固定：白黄芯 → 橙 `#fb923c` 壳 → 暗红余烬，与游戏色板一致。

### 2.2 冰霜新星 Frost Nova

- **用途**：参考复现冰环扩散形态（游戏内已有冰环 shader，对照环的边缘形态与冰晶生成方式）。
- **时长**：1.5 秒；**循环**：不需要。
- **Prompt**：

```text
Stylized game VFX, frost nova explosion, a ring of ice-blue energy expanding outward from the center along the ground, sharp ice crystal shards erupting upward along the ring edge, snow particles and cold mist trailing behind, bright cyan-white flash at the center fading quickly, fixed isometric top-down camera, orthographic look, subject centered, pure black background, clean shapes, glowing particles, low-poly game style, no camera movement
```

- **要点**：冰环颜色 `#7dd3fc`；关键是环扩散时边缘冰晶「长出来」的时序，以及中心闪光与环的亮度差——shader 复现时对应环带纹理+顶点冰晶粒子。

### 2.3 奥术闪现 + 护盾 Arcane Blink & Shield

- **用途**：参考复现闪现残影与护盾球壳形态（游戏内已有 fresnel 护盾，对照护盾表面纹理与闪现粒子方向）。
- **时长**：2 秒；**循环**：护盾部分可循环（后 1 秒呼吸明暗首尾衔接）。
- **Prompt**：

```text
Stylized game VFX, arcane blink teleport effect, a burst of cyan and violet magic particles collapsing inward then exploding outward at a new position, leaving a fading afterimage trail, then a translucent spherical magic shield with glowing cyan fresnel rim and faint hexagonal rune pattern forms around the center and gently pulses, fixed isometric top-down camera, orthographic look, subject centered, pure black background, clean shapes, glowing particles, low-poly game style, no camera movement
```

- **要点**：闪现青 `#22d3ee`+紫 `#a78bfa` 双色；护盾看边缘发光强度与表面符文密度——fresnel shader 参数对照。生成若把两段糊在一起，拆成两条分别生成（闪现 1 秒、护盾 2 秒循环）。

### 2.4 星陨终极 Meteor / Starfall Ultimate

- **用途**：参考复现陨石坠落与爆炸冲击波（游戏内已有预警圈+爆炸，对照坠落拖尾与冲击波形态）。
- **时长**：2.5 秒；**循环**：不需要。
- **Prompt**：

```text
Stylized game VFX, giant meteor falling diagonally from the sky with a long trail of fire and violet arcane energy, impacting the center with a massive explosion, expanding shockwave ring, flying rock debris and embers, bright flash then lingering smoke and glowing cracks, fixed isometric top-down camera, orthographic look, subject centered, pure black background, clean shapes, glowing particles, low-poly game style, no camera movement
```

- **要点**：预警圈是游戏 UI（红色），不在视频里生成——视频只参考陨石本体与爆炸。坠落角度与游戏等距视角一致（斜坠），不要垂直砸向镜头。爆炸分层：闪光→火球→冲击波环→碎屑→烟尘，复现时逐层对应粒子系统。

### 2.5 暗影弹 Shadow Bolt

- **用途**：敌方术士弹体参考；与玩家火球形成敌我区分（紫 vs 橙）。游戏内粒子弹体对照形态。
- **时长**：1.5 秒；**循环**：弹体飞行段可循环（尾迹形态稳定）。
- **Prompt**：

```text
Stylized game VFX, shadow magic bolt projectile, a dark violet energy sphere with bright purple core and swirling dark smoke trail, small violet sparks spiraling around it, flying in a straight line across the frame, ominous but clean stylized shapes, fixed isometric top-down camera, orthographic look, subject centered, pure black background, glowing particles, low-poly game style, no camera movement
```

- **要点**：核心亮紫、尾迹暗紫烟——暗部在黑背景上会消失，生成后检查尾迹在游戏夜色地面上是否可读；不可读则复现时提亮尾迹边缘。敌方弹体必须比背景亮，这是可读性红线。

### 2.6 传送门出生 Portal Spawn

- **用途**：怪物出生传送门参考（游戏内已有旋涡 shader 传送门，对照旋涡纹理与粒子吸入方向）；也是最适合用法 B（序列帧）的条目。
- **时长**：3 秒；**循环**：需要无缝循环（旋涡匀速旋转，首尾衔接）。
- **Prompt**：

```text
Stylized game VFX, arcane summoning portal, a vertical oval vortex of swirling violet and cyan magic energy, glowing rune ring around the edge rotating slowly, magic particles spiraling inward toward the bright center, seamless loop, fixed isometric top-down camera, orthographic look, subject centered, pure black background, clean shapes, glowing particles, low-poly game style, no camera movement
```

- **要点**：椭圆竖门（等距视角下竖直传送门读作椭圆）；循环生成时明确要求 seamless loop，抽帧后检查首尾跳变。紫 `#a78bfa` 为主、青为辅，与敌方身份一致。

### 2.7 治疗 / 拾取光球 Healing & Pickup Orb

- **用途**：治疗光效与掉落拾取光球参考；游戏内以粒子上升+光晕实现，对照粒子上升形态。
- **时长**：2 秒；**循环**：需要循环（光球悬浮呼吸、粒子持续上升）。
- **Prompt**：

```text
Stylized game VFX, healing magic effect, soft warm yellow-green glowing light rising upward in spiral streams of small light particles and tiny plus-shaped sparkles, a gentle glowing orb hovering and pulsing in the center, calm and bright, seamless loop, fixed isometric top-down camera, orthographic look, subject centered, pure black background, clean shapes, glowing particles, low-poly game style, no camera movement
```

- **要点**：暖黄 `#fbbf24` 为主（与火把/奖励色一致），治疗可偏绿、拾取偏金，复现时换色不换形态。上升粒子速度要慢——这是「好事」光效，节奏与爆发类技能拉开。

### 2.8 Boss 环形弹幕 Boss Radial Barrage

- **用途**：Boss 奥术巨像环形弹幕参考；校准弹体数量感、扩散速度与可读性（弹幕必须躲得开、看得清）。
- **时长**：2 秒；**循环**：不需要（单波扩散）。
- **Prompt**：

```text
Stylized game VFX, boss radial bullet barrage, a ring of glowing violet magic orbs bursting outward evenly in all directions from the center, each orb with a bright core and short particle trail, expanding ring pattern with clear gaps between orbs, second smaller wave following, fixed isometric top-down camera, orthographic look, subject centered, pure black background, clean shapes, glowing particles, low-poly game style, no camera movement
```

- **要点**：重点不是好看是**间隙可读**——弹体之间留明确空隙供玩家穿行；生成视频若弹幕密到无缝，复现时按游戏平衡调疏（参考只取弹体形态与扩散节奏，不取密度）。紫色敌方弹，与玩家青色技能严格区分。

---

## 3. 从视频到游戏的落地清单

用法 A（参考复现）每条走完这四步才算用上：

1. **拆节奏**：记录起手/爆发/消散各占多少帧，粒子从哪生、往哪走、何时灭。
2. **拆层次**：核心/外壳/拖尾/余烬/冲击波各一层，对应一个粒子系统或 shader 层；颜色逐层对色板。
3. **复现**：Three.js 粒子（Points/InstancedMesh）+ shader（环、护盾、旋涡）实现，参数写回代码注释注明参考了哪条视频。
4. **对比验收**：游戏截图/录屏与参考视频并排看：节奏、颜色层次、可读性三项过关才算复现完成；只像静态一帧不算。

用法 B（序列帧）额外注意：纯黑背景用 additive 混合可免抠像（黑即透明），但暗色尾迹会消失；需要正常混合时必须透明 alpha 或逐帧抠像。序列帧单帧 256–512、8–16 帧一循环，贴图打包成一张 sprite sheet 进 `assets/` 并在 manifest/代码里登记。
