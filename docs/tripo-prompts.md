# Tripo3D 提示词包 — 《星辉法典 Aetherfall》

> 用途：把游戏里的程序化模型逐个替换成 Tripo3D 生成资产时，直接复制本文件的英文提示词去生成。
> 美术基线见 `ART_DIRECTION.md`；生成后的导入流程见 `asset-pipeline.md`。

## 0. 当前状态（2026-12-21 更新）

- **小样本三件套已生成并接入游戏**：玩家法师、水晶簇、骷髅兵均用 Tripo **H2.5** 生成、免费导出 GLB，已减面并通过 `assets/manifest.json` 启用（截图 `screenshots/tripo-*.png`）。原文件备份在 `assets/_originals/`，游戏内用减面版（法师/骷髅 20k→8k tris、水晶 20k→2k，贴图 2048→1024）。
- 法师曾用 H3.5 生成但**导出撞付费墙**，改 H2.5 重新生成并免费导出成功。
- **免费版规则（2026-12-21 实测）**：200 credits/月；H2.5 生成 30 credits/次、H3.5 60 credits/次但导出付费；免费导出共 15 次且仅限 H2.5；免费版模型公开、不可商用。当前余额剩 **60 credits**、免费导出剩 **12 次**（三件套各耗 30 credits + 1 次导出）。
- 后续生成仍须 Madison 确认额度用途；付款/充值/绑卡前必经她确认，不自动充值。
- 三个模型均为静态网格（无骨骼无动画），游戏内走程序化整体动画回退（bob/倾斜/施法后坐/挥砍前扑）。
- 已知坑：Tripo 导出 TANGENT 全零会让模型在 three.js 里黑成剪影，加载器已删 tangent 属性修复；材质无 emissive 通道，水晶青光靠 manifest `emissiveColor` 补。

### 小样本顺序执行结果

1. **玩家法师** ✅ H2.5，剪影符合（大头小身、深蓝袍青镶边、尖帽微弯、水晶杖、A-pose），已接入。
2. **水晶簇** ✅ H2.5，青色发光簇，已接入（14 簇全部替换程序化水晶，失败自动回退）。
3. **骷髅兵** ✅ H2.5，大头骨+青眼+肋骨可辨，已接入。

下一步按「术士 → 蛮兽 → Boss → 法杖 → 其余道具」推进前先算额度：剩 60 credits 只够 2 次 H2.5 生成，建议优先术士+蛮兽，Boss 等下月额度或 Madison 决定付费。

## 1. 通用规则（每条提示词都已内嵌，操作时再核对一遍）

- **风格词固定**：`low-poly, flat shading, stylized game asset, hand-painted texture, clean color blocks` 每条都带，不增删，避免同批资产风格漂移。
- **角色类姿态**：A-pose（双臂斜下约 45°）优先于 T-pose——袍子/斗篷角色 T-pose 易把袖子与身体粘连；A-pose 更利于后续绑骨与程序化动画回退。全身、居中、纯色背景。
- **朝向与原点**：生成结果导入时统一修正为 **Y-up、面向 +Z、脚底在原点**（见 `asset-pipeline.md`）；提示词里写 `facing forward` 只能提高概率，不能代替导入检查。
- **贴图**：1024×1024（Boss 2048），风格化手绘色块；要求 PBR 贴图时注意：PBR 的粗糙度/金属度贴图对本项目价值有限（材质参数在代码里统一调），**优先保证漫反射贴图干净**，PBR 开关的取舍见各条「操作要点」。
- **四边面（quad）选项**：若 Tripo 提供 quad/四边面拓扑选项——角色类（要绑骨/变形）开 quad 更利于动画；道具类不开，三角面即可，面数更可控。无论哪种，导出后都要在导入检查里看面数。
- **导出**：统一导出 **GLB**（单文件含贴图），不要分开的 OBJ+贴图散文件。文件名按 `asset-pipeline.md` 命名规范改名后再放进 `assets/`。
- **Text-to-3D vs Image-to-3D**：结构简单、轮廓明确的（水晶、石柱、火把、松树、蘑菇）Text-to-3D 足够稳；角色类尤其 Boss、蛮兽，若有概念图/程序化模型截图作参考，Image-to-3D 更稳、风格更可控。没有参考图时先 Text-to-3D 抽 2–3 个候选挑剪影最好的，不要在一个候选上死磕参数。
- **负面词**：每条都给 negative prompt；若 Tripo 当前界面没有负面词输入框，就把负面词里的关键项改写成正向约束并入主提示词（如 `no realistic proportions`），或仅作挑选候选时的弃用标准。

### 通用负面词（各条在此基础上增删）

```text
realistic, photorealistic, high-poly, smooth shading, detailed skin texture, horror, gore, blurry texture, deformed hands, extra limbs, missing limbs, floating parts, ground plane, pedestal, background scenery, text, watermark
```

---

## 2. 角色类

### 2.1 玩家法师 `player_mage`

- **目标**：身高 1.7m，3k–8k tris，A-pose，面向 +Z，脚底原点，贴图 1024。
- **Prompt（直接复制）**：

```text
Low-poly stylized game character, cute chibi wizard mage with big head and small body, head-to-body ratio about 1 to 3.5, wearing a deep navy blue robe with glowing cyan trim and a tall pointed wizard hat with wide brim and slightly bent tip, holding a long wooden staff topped with a glowing cyan crystal, round simple face, oversized hands and boots, cone-shaped robe hem, flat shading, hand-painted texture, clean color blocks, A-pose, full body, centered, facing forward, plain solid background, game asset
```

- **Negative**：通用负面词 + `beard, old man, realistic face, thin body, tall realistic proportions, cape covering arms`
- **操作要点**：Text-to-3D 可先抽；若帽子/法杖反复畸形，改用程序化模型截图走 Image-to-3D。开 quad（要绑骨）。PBR 可关或开——开了也只用漫反射，粗糙度在代码里统一设 0.85。杖顶水晶的发光靠导入后材质 emissive 实现，生成贴图里是亮青色即可，不要求模型自带发光通道。

### 2.2 骷髅兵 `skeleton_warrior`

- **目标**：身高 1.6m，3k–8k tris，A-pose，面向 +Z，脚底原点，贴图 1024。
- **Prompt**：

```text
Low-poly stylized game character, cute skeleton warrior with oversized round skull, glowing cyan lights inside eye sockets, visible ribcage with gaps between ribs, bone-white skeleton body with chunky rounded bones, holding a short rusty sword, slightly hunched posture, flat shading, hand-painted texture, clean color blocks, A-pose, full body, centered, facing forward, plain solid background, game asset
```

- **Negative**：通用负面词 + `horror, scary, realistic anatomy, flesh, skin, armor covering ribs, tiny skull`
- **操作要点**：肋骨镂空是翻车高发区——候选里肋骨粘成实心块的直接弃用。Text-to-3D 先抽 3 个挑；都不行就 Image-to-3D（用程序化骷髅截图）或保留程序化版。开 quad。

### 2.3 暗影术士 `shadow_warlock`

- **目标**：身高 1.75m，3k–8k tris，A-pose（袍下摆拖地，腿不可见），面向 +Z，脚底原点，贴图 1024。
- **Prompt**：

```text
Low-poly stylized game character, shadow warlock mage in a long deep purple hooded robe reaching the ground with cone-shaped hem, face hidden inside hood with two glowing violet eyes, wide sleeves, a floating glowing violet magic orb beside one hand, mysterious but cute chibi proportions, big head, flat shading, hand-painted texture, clean color blocks, A-pose, full body, centered, facing forward, plain solid background, game asset
```

- **Negative**：通用负面词 + `visible legs, visible feet, wizard hat, staff, realistic face, bright colors`
- **操作要点**：悬浮法球可能被生成成与手粘连或丢失——粘连可接受（导入后当手持球），丢失则弃用或程序化补一个发光球挂手边（二选一，验收时定）。开 quad。注意与玩家法师区分：无帽檐、无杖、紫色、袍拖地，候选若长得像玩家法师直接弃。

### 2.4 石像蛮兽 `stone_brute`

- **目标**：身高 2.4m（驼背姿态下头顶高度），3k–8k tris（上限 10k），站立姿态双臂垂地，面向 +Z，脚底原点，贴图 1024。
- **Prompt**：

```text
Low-poly stylized game monster, hulking stone brute beast with hunched back, huge long arms hanging down with knuckles touching the ground, small head sunk between broad shoulders, glowing orange eyes, grey-blue rock body with glowing orange lava cracks on back and arms, short thick legs, chunky rounded rock shapes, flat shading, hand-painted texture, clean color blocks, standing pose, full body, centered, facing forward, plain solid background, game asset
```

- **Negative**：通用负面词 + `realistic gorilla, fur, hair, four legs, tail, thin arms, human proportions`
- **操作要点**：非人形比例，绑骨动画大概率要靠程序化回退（见管线文档），quad 可开可不开，开了变形更顺。裂纹发光同样靠导入后 emissive 材质按贴图亮部处理或单独材质分区；生成时要求贴图里裂纹是亮橙色即可。Image-to-3D 有参考图时更稳。

### 2.5 Boss 奥术巨像·守望者 `boss_arcane_colossus`

- **目标**：身高 4.5m，8k–15k tris，站立守卫姿态，面向 +Z，脚底原点，贴图 2048。
- **Prompt**：

```text
Low-poly stylized game boss, giant arcane stone colossus guardian, massive broad shoulders and narrow waist, large glowing violet crystal core embedded in chest, stone helmet mask head with glowing violet eye slit, one huge stone fist and one arm holding a stone shield, grey-blue rock body with glowing cyan rune lines carved on arms and torso, imposing but stylized cute proportions, flat shading, hand-painted texture, clean color blocks, standing guard pose, full body, centered, facing forward, plain solid background, game asset
```

- **Negative**：通用负面词 + `realistic robot, mech, metal armor full body, human face, thin body, wings`
- **操作要点**：**最后生成**（见小样本顺序）。头顶符文光环不要进模型，程序化单独做（旋转动画+发光），提示词里故意不写光环。贴图 2048，其余角色 1024。开 quad。胸口核心是全场最大发光点，候选核心不突出/不在胸口的弃用。

---

## 3. 武器类

### 3.1 法杖（单独武器）`weapon_staff`

- **目标**：长约 1.5m，500–1.5k tris，竖直朝向（杖顶朝 +Y），原点在握持点附近（导入时按管线文档调整挂点），贴图 1024（512 亦可）。
- **Prompt**：

```text
Low-poly stylized game weapon, wizard staff with slightly twisted dark brown wooden shaft, claw-shaped holder at the top gripping a glowing cyan crystal, cyan rune ribbon wrapped around the shaft, vertical orientation, flat shading, hand-painted texture, clean color blocks, centered, plain solid background, single game asset, no character
```

- **Negative**：通用负面词 + `character, hand holding, sword, spear blade, realistic wood grain`
- **操作要点**：Text-to-3D 足够稳。若玩家法师模型已自带法杖且造型好，可跳过单独法杖、保留模型自带杖；单独法杖的价值是换武器与施法动画独立控制，二选一不要两根杖叠一起。

---

## 4. 道具类

### 4.1 松树 `prop_pine_tree`

- **目标**：高 3.5–5m（生成后导入缩放定版，另做大小变体靠缩放+旋转），500–2k tris，贴图 1024（512 亦可）。
- **Prompt**：

```text
Low-poly stylized game prop, pine tree with straight dark brown trunk and three stacked cone layers of deep green foliage, chunky geometric shapes, flat shading, hand-painted texture, clean color blocks, centered, plain solid background, single game asset
```

- **Negative**：通用负面词 + `realistic leaves, branches with needles, autumn colors, snow`
- **操作要点**：Text-to-3D 稳。不开 quad。生成 1 棵好树后靠缩放/旋转/色调微调复用成林，不必生成多棵。

### 4.2 水晶簇 `prop_crystal_cluster`（小样本 #2）

- **目标**：高 0.8–1.6m，500–2k tris，贴图 1024。
- **Prompt**：

```text
Low-poly stylized game prop, cluster of glowing cyan magic crystals, five hexagonal crystal shards of different heights leaning at angles, bright cyan tips fading to deep blue base, embedded in a small grey-blue rock base, flat shading, hand-painted texture, clean color blocks, centered, plain solid background, single game asset
```

- **Negative**：通用负面词 + `realistic gemstone, jewelry, transparent glass, purple crystals`
- **操作要点**：Text-to-3D 稳。发光靠导入后 emissive（青 `#22d3ee`，强度 1.2–2.5）；半透明感靠材质 transparent+opacity 约 0.9 或不透明高亮，二选一在导入验收时定，不透明更省排序问题。

### 4.3 断裂石柱 `prop_broken_pillar`

- **目标**：高 2.5–4m，500–2k tris，贴图 1024。
- **Prompt**：

```text
Low-poly stylized game prop, ancient broken stone pillar, grey-blue stone column with simple vertical grooves, diagonal broken top exposing lighter stone core, square capital and square base, small patches of green moss and faint glowing cyan rune carvings, flat shading, hand-painted texture, clean color blocks, centered, plain solid background, single game asset
```

- **Negative**：通用负面词 + `intact perfect column, marble white, realistic cracks, building`
- **操作要点**：Text-to-3D 稳。想要完整柱与断柱两个变体时，改提示词 `broken top` 为 `intact` 再生成一条，或导入后用断柱缩放冒充——优先前者，剪影差别明显。

### 4.4 火把 `prop_torch`

- **目标**：高 1.8m，500–1k tris，贴图 512–1024。火焰可进模型（静态锥形焰）或程序化做动态焰，提示词按「带静态火焰」写，导入后可隐藏火焰网格换程序化火焰+点光。
- **Prompt**：

```text
Low-poly stylized game prop, standing torch with dark metal pole and bowl-shaped fire holder on top, stylized cone-shaped flame in warm yellow and orange layers, small tripod base, flat shading, hand-painted texture, clean color blocks, centered, plain solid background, single game asset
```

- **Negative**：通用负面词 + `wall mounted, realistic fire, smoke, candle`
- **操作要点**：Text-to-3D 稳。注意点光源上限（同屏 ≤6，见美术方向第 4 节）：火把模型再多，真光只给最近的几支，其余只 emissive。

### 4.5 蘑菇群 `prop_mushrooms`

- **目标**：高 0.3–0.8m，500–1k tris，贴图 512–1024。
- **Prompt**：

```text
Low-poly stylized game prop, cluster of cute magic mushrooms with round caps in violet and cyan colors, short thick cream stems, tiny glowing dots under the caps, three mushrooms of different sizes grouped together, flat shading, hand-painted texture, clean color blocks, centered, plain solid background, single game asset
```

- **Negative**：通用负面词 + `realistic mushroom, red fly agaric, forest floor, grass`
- **操作要点**：Text-to-3D 稳。只 emissive 微光，不加真光源。

### 4.6 遗迹拱门 `prop_ruin_arch`

- **目标**：高 4–5m，1k–2k tris，贴图 1024。
- **Prompt**：

```text
Low-poly stylized game prop, ancient ruin archway gate, two grey-blue stone pillars with a flat stone lintel on top, one corner of the lintel broken, glowing cyan rune stone embedded in the center of the lintel, moss patches on pillars, flat shading, hand-painted texture, clean color blocks, centered, facing forward, plain solid background, single game asset
```

- **Negative**：通用负面词 + `door, wooden gate, building wall, realistic architecture, roof`
- **操作要点**：Text-to-3D 可抽；拱门跨度与柱距比例易翻车（太窄/太宽），候选先看正面剪影比例再看细节。作 Boss 登场门/传送门载体，门洞净高需容 Boss 4.5m 通过或明确只作背景——生成前定好用途再挑候选。

---

## 5. 生成记录表（执行时逐条回填，不要事后补记）

| 资产 id | 方式 (Text/Image) | 候选数 | 选用文件 | 面数 | 贴图 | 额度消耗（实测后填） | 验收结论 |
|---|---|---|---|---|---|---|---|
| player_mage | Text (H2.5) | 1 | assets/characters/mage.glb | 20000→8000 | 2048→1024 | 30 credits + 1 次免费导出 | ✅ 已接入，朝向/比例/贴地正常 |
| prop_crystal_cluster | Text (H2.5) | 1 | assets/props/prop_crystal_cluster.glb | 19996→1998 | 2048→1024 | 30 credits + 1 次免费导出 | ✅ 已接入，emissive 青光正常 |
| skeleton_warrior | Text (H2.5) | 1 | assets/monsters/skeleton.glb | 20000→8000 | 2048→1024 | 30 credits + 1 次免费导出 | ✅ 已接入，朝向/比例/贴地正常 |
| shadow_warlock | | | | | | | |
| stone_brute | | | | | | | |
| boss_arcane_colossus | | | | | | | |
| weapon_staff | | | | | | | |
| prop_pine_tree | | | | | | | |
| prop_broken_pillar | | | | | | | |
| prop_torch | | | | | | | |
| prop_mushrooms | | | | | | | |
| prop_ruin_arch | | | | | | | |

额度规则见第 0 节（2026-12-21 实测：200 credits/月、H2.5 30/次、免费导出 15 次仅 H2.5、模型公开不可商用；余额剩 60 credits、免费导出剩 12 次）。
