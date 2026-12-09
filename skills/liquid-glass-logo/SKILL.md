---
name: liquid-glass-logo
description: Design and ship Apple Liquid Glass style product logos, macOS/iOS app icons, paired 1:1 monochrome SF Symbols, and matching empty-state UI illustrations tailored to a product's actual domain and brand palette. Use whenever creating or redesigning a product logo, app icon, brand mark, or unifying old UI illustrations into a modern Liquid Glass visual system.
---

# Liquid Glass Logo

按「液态玻璃光学叠层 + 1:1 同源负空间单色标（SF Symbol）」的逻辑，结合产品定位与既有配色体系，端到端设计并落地产品 Logo、App Icon 与配套 UI 空态插画。

## 核心视觉法则

1. **双形态同源（Icon ↔ SF Symbol）**：
   - 每个概念必须同时经受两种形态检验：左侧为液态玻璃 App Icon，右侧为 1:1 几何对应的单色负空间 SF Symbol。
   - 液态玻璃层的边缘与穿切路径，在右侧单色标中直接转化为干脆的负空间切口与微出头收尖；不靠色彩或阴影补救弱造型。
2. **三层极简结构**：
   - **底色层**：深沉通透的双色氛围渐变（如冷深到暖亮），不放纹理、场景或杂光。
   - **发光内核**：单一极简实心几何主体（温润奶油白 / 珍珠白），承载产品最核心的单一物象。
   - **液态玻璃层**：1~2 条舒展的半透明液态玻璃弧带或折层，扫过发光内核并产生真实折射、柔和投影与锐利边缘高光；弧带同时承担产品动势或抽象首字母识别。
3. **极端克制**：
   - 禁止文字、水印、五官表情、多余装饰线条与细碎纹理。
   - 在 `16×16` Dock / 菜单栏尺寸和纯单色状态下，轮廓与负空间仍须一眼可辨。

## 工作流

### 1. 先读产品上下文，再抽象视觉锚点

动手生成前，只读扫描当前产品仓库（不先向用户发问卷）：
- 读取 `README.md`、产品文档、`GLOSSARY.md`、设计 token / 配色文件（如 `BrandPalette.swift`、Tailwind / CSS variables）、现有 Logo 与空态插画、图标渲染代码（核对实际展示尺寸与裁切方式）。
- 若不在产品仓库内或信息不足，一次性询问三件事：产品做什么、给谁用、期望气质/主色。
- 从上下文提炼两个锚点：
  - **核心物象（Core Subject）**：能代表产品本质的单一极简几何载体（例如文件夹编辑器 → 极简文件夹；音频工具 → 光球；日程/笔记/终端各取最本真物象）。
  - **玻璃动势（Glass Gesture）**：1~2 条液态玻璃弧线/折层，表达核心动作（翻页、流转、折叠、声波）并优先自然呼应产品首字母。
- **配色策略**：优先承接产品已有品牌色，将其升维为深沉克制的双色氛围渐变 + 温润发光内核；若产品无既有配色，则额外提供一组原生暮蓝-暖色渐变作参照。

### 2. 并行探索 3 个不同方向（未确认不改仓库）

- 构思 **3 个结构真正不同的方向（方案 A / B / C）**，分别拉开「核心物象直白度」「玻璃叠层结构」「品牌色延续 vs 原生氛围色」的差异。
- 每个方向生成一张 **16:9 纯黑底（`#000000`）双卡片并排对比图**：
  - 左卡：Apple 连续圆角（squircle）液态玻璃 App Icon。
  - 右卡：1:1 几何对应的浅银灰（`#C8C8CC`）单色 SF Symbol 剪影。
  - 严格无文字、无标签、无水印。
- 若运行时支持并行子代理（如 `image-generator`），并行生成 3 张图，先全部读回自检几何一致性后再向用户展示；给出 1 句核心差异对比与明确推荐。
- **候选阶段绝不修改仓库中的正式资产文件**，所有候选图放入对话临时/artifact 目录。

### 3. 定向融合与微调

- 根据用户选定方向或混合意见（例如「保留 C 的玻璃弧线动势 + 替换为 A/B 的主体造型 + 切换品牌渐变」），以已确认的候选图为参考图进行定向编辑，输出 1~2 组聚焦变体确认，直到主体造型、弧线张力与配色完全定稿。

### 4. 生成生产母图与配套空态插画

用户锁定最终方案后，分别生成独立生产素材（绝不直接从双卡片预览图硬裁低清小图）：

- **主 App Icon 母图（1:1 全出血正方形）**：
  - 生成 **边到边全出血（full-bleed）** 的 1:1 正方形高清图：无黑边、无外框、无圆角裁切，中央主体占画布宽度的 `~64%–68%`，四周留足安全边距。
  - 程序化裁切为连续圆角（squircle）RGBA PNG（优先复用仓库既有 squircle Alpha 蒙版以保证曲率一致）。
  - **禁止人工合成外圈白边描边**：不要用 `MinFilter` / `GaussianBlur` 在圆角外边缘叠加浅白高光框——这会在深色与浅色界面上发灰发糊，且与 macOS/iOS 原生动态液态玻璃边缘冲突。保持纯净连续圆角，让液态玻璃质感聚焦于中央玻璃弧带。
- **配套空态插画 / 衍生 UI 图标（如产品含旧风格插画）**：
  - 按场景区分姿态（例如「未打开文件夹」微张开迎接 vs「未选中文件」端正静置），统一采用主 Logo 的液态玻璃材质与品牌色系，去掉外层 squircle 框，改为独立悬浮的 3D 液态玻璃物件。
  - **跨主题对比度约束**：外轮廓必须由高对比度深色/暖色玻璃壳体承载（而非纯白外边），确保在深色、浅色与品牌浅色（如奶油色）三种界面下均清晰可见。
  - **纯白无投影抠图规范**：要求图像模型输出纯平 `#FFFFFF` 背景、零地面投影、居中占画布 `~55%`；后处理使用**四角 Flood-Fill 外部去底 + 边缘反预乘去白边（white-matte decontamination）**，严禁全局按颜色抠白（会误伤内部奶油白发光主体）。
  - **按真实 UI 视窗定尺寸**：先读代码里 `Image` 的渲染约束（如 `.scaledToFill().frame(width: 220, height: 120).clipped()`），确保主体完整落在可见安全区内不被裁切。

### 5. 多背景视觉 QA 与工程落地

1. **视觉 QA 拼图自检**：在写入正式资产后，把主图标与全部衍生插画合成到「深色界面底 + 浅色/品牌界面底」对比图并亲自读图验收，确认零白边、零发糊、零裁切。
2. **多尺寸导出**：
   - 更新仓库主 Logo 原图（如 `design/logo/<app>-logo.png`、`1024×1024` RGBA）。
   - 用高质量 `LANCZOS` 下采样导出全套 `AppIcon.appiconset`（`16×16` 至 `512×512@2x`）及各 `@1x` / `@2x` `.imageset`。
3. **文档与术语同步**：检索仓库中旧 Logo 形象描述（`README.md`、`GLOSSARY.md` 等），同步更新为新视觉描述。
4. **编译与资产校验**：
   - macOS/iOS 项目运行 `xcrun actool <Assets.xcassets> --compile /tmp/<app>-actool --platform macosx --minimum-deployment-target 14.0 --app-icon AppIcon --output-partial-info-plist /tmp/<app>-info.plist --warnings --errors`，要求 0 警告、0 错误。
   - 若用户要求本地安装验证，运行项目构建脚本并核对所有本地安装副本（同时检查 `~/Applications/` 与 `/Applications/`，避免启动到旧副本）；在 Apple Silicon 上若当前 shell 运行在 Rosetta 下导致工具链架构错配，显式使用 `arch -arm64` 执行。

## 提示词骨架

### 概念双卡片探索图（16:9）

```text
Generate a high-craft macOS/iOS app icon design presentation image (16:9 wide aspect ratio).
Style reference: Apple Liquid Glass icon design paired with its matching SF Symbol, presented side-by-side on a pure pitch-black background (#000000) inside two subtle dark-bordered rounded cards, with NO text, NO labels, NO watermarks.

- LEFT SIDE (App Icon): A single Apple-style continuous-curve squircle app icon centered in the left panel.
  - Background fill: Smooth, rich atmospheric gradient from <top deep brand color> at the top melting into <bottom warm/accent brand color> at the bottom, with a delicate specular Liquid Glass rim hugging the squircle perimeter.
  - Core subject: A clean, softly glowing warm pearl/cream minimal <core subject> silhouette centered on the gradient.
  - Liquid Glass layers: <1–2> graceful, sweeping translucent Liquid Glass arcs/ribbons crossing the glowing core to evoke <product motion / abstract initial>, with razor-thin specular highlights along the curved rims, frosted optical refraction, and soft tinted shadow on the core beneath.
  - Ultra-minimalist Apple industrial design polish, zero clutter, zero faces, zero literal text.
- RIGHT SIDE (Paired SF Symbol): Centered in the right panel on pure black, the exact 1:1 matching monochrome light-silver (#C8C8CC) SF Symbol glyph.
  - Translates the exact same core silhouette and sweeping glass ribbons into a bold flat vector silhouette carved by crisp negative-space curved cuts with tapered tips extending gracefully past the silhouette.
```

### 生产用 1:1 全出血主图标母图

```text
Generate a standalone 1:1 square high-resolution app icon master artwork faithfully matching the LEFT icon of <approved concept image>.
- 1:1 square aspect ratio, FULL-BLEED background filling the ENTIRE edge-to-edge square canvas (NO black border, NO outer frame, NO rounded-corner cutout — the squircle mask will be applied programmatically).
- Centered focal mark occupying ~65% of canvas width with generous edge padding so nothing is clipped by a squircle mask.
- Preserve the exact gradient, glowing core silhouette, sweeping translucent Liquid Glass arcs, specular rim highlights, and optical refraction. Zero text, zero watermarks.
```

### 配套空态插画（纯白去底源图）

```text
Generate a 1:1 square standalone empty-state UI illustration for <product> (<state meaning>), styled in the exact same Apple Liquid Glass language and palette as <approved concept image>.
- Pure solid flat #FFFFFF white background with ZERO cast shadow on the background, ZERO vignette, ZERO frame, ZERO text — isolated floating object cleanly centered in the middle ~55% of the square canvas.
- Subject: A sculpted, floating 3D Apple Liquid Glass <core object in target pose> (NO outer squircle icon box), using rich high-contrast <deep + warm brand glass colors> on its outer shell so it reads crisply on both dark and light/cream UI surfaces once matted to transparent alpha, paired with the glowing cream core and signature sweeping Liquid Glass arcs.
- Ultra-clean Apple minimalism, zero faces, zero clutter.
```
