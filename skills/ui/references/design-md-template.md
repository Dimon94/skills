# Dual-Zone `DESIGN.md` Template

Use this structure when initializing or reshaping `DESIGN.md`. It preserves full compatibility with `spec-preview`:

- **Managed As-Built Sections** (`UI 技术栈与源码坐标`, `Design Tokens`, `页面与路由清单`): refreshed automatically by `spec-preview refresh-design` after merge. Only real repo paths (`repo://...`) or plain-text placeholders for greenfield projects.
- **Preserved Design Intent Sections** (`Design Intent` and `视觉与交互约束`): preserved byte-for-byte across `refresh-design`. Slash literals inside backticks (e.g. `16/24`, `bg-black/10`, `Inter/SF Pro`) are safe here; any `repo://` or relative Markdown link must still resolve inside the repo.

## Single-App / App-Level Template

```markdown
# As-Built UI Baseline（DESIGN.md）

> 本文件采用双半区结构：前三节为 `spec-preview` 托管的 **As-Built UI Baseline**（只写仓内真实路径，零悬空引用）；其后为 `ui` 初始化并长期保留的 **Design Intent** 与 **视觉与交互约束**。

## UI 技术栈与源码坐标

- 暂未检测到前端源码目录（绿地项目保留本占位；新增真实组件后由 `spec-preview refresh-design` 自动回填）

## Design Tokens

- 待补充真实 Token 源文件坐标（如 CSS 变量表、SwiftUI Color/Theme 或 Compose Theme）

## 页面与路由清单

- 待补充真实页面入口坐标与路由映射

## Design Intent

### 1. Product Moment & Aesthetic Direction
- **Target Platform**: `Web` | `iOS` | `Android` | `Desktop`（单应用写一个，多端同仓各自立档）
- **Information Density**: `Compact Tool` | `Balanced App` | `Editorial Breathing`
- **Style Archetype**: <e.g., Quiet Utility / Editorial Precision / Tactile Glass>
- **Usage Moment**: <一句话具体使用瞬间，例：工作日上午打开桌面端，3 秒内定位阻塞票据并一键推进>
- **Feeling → Scene → Treatment**:
  - 感受：<2-3 个可感状态，避免“高级/优雅”空词>
  - 联想画面：<具象材质、光线与空间参考>
  - 视觉手法：<底色冷暖、层次手段、材质边界>
- **Explicit Rejections**: <明确禁止的装饰与反模式，例：禁止暗黑霓虹发光、禁止同质圆角卡片墙、禁止全屏毛玻璃>

### 2. Design System Stack
- **Component Stack**: <唯一组件来源，例：Base UI + shadcn/ui，目录 `repo://src/components/ui`>
- **Icon Set**: <唯一图标库与默认尺寸/描边>
- **Token Source**: <唯一 Token 文件，例：`repo://src/styles/tokens.css`>
- **Spacing Base Unit**: <例：4px；padding、gap、radius 均取其倍数>
- **Corner Style**: `circular` | `continuous`（continuous = `corner-shape: superellipse()` 渐进增强）
- **Themes & Locales**: <例：light + dark；en + zh-CN>

### 3. Semantic Design Tokens (Platform-Agnostic Intent)
- **Surfaces**: canvas / elevated / sunken / overlay（说明冷暖倾向与层级拉开方式，而非单一框架类名）
- **Ink & Contrast**: primary / secondary / muted / inverse（正文与控件边界满足 WCAG AA）
- **Accent & Semantic**: primary action / destructive / success / warning（每屏仅一个最高权重主操作）
- **Typography**: display / heading / body / mono（字阶区分、中英文混排节奏、数字使用等宽 tabular）
- **Shape & Elevation**: radius scale + nested concentric rule；elevation via layered shadow vs. structural border
- **Motion & Continuity**: easing intent、duration band、reduced-motion fallback（具体档位与中断规则见第 5 节）

### 4. Platform-Idiomatic Rules
- 摘录自命中平台的 3–5 条项目级强约束（导航模型、返回/退出手势、热区/快捷键、安全区或窗口形态）。
- **Responsive Strategy（Web/多端）**：内容驱动断点（组件用 `@container` + `rem`，页面壳用 `@media` + `em`）；流体字阶与间距采用带 `rem` 截距的 `clamp()` 且 `max ≤ 2.5×min`；声明关键形状变形（如侧栏→轨→底栏 / 表格→卡片）。

### 5. Dynamic UX & State Contract
- **The UI Stack**:
  - `Empty`（空态分类）：首次无数据 / 筛选无结果 / 清空完成各自的布局、语气与下一步 CTA
  - `Loading`：防闪烁延迟阈值（默认 200–300ms）、最短可视驻留（~300ms）与骨架屏几何占位规则
  - `Partial`：稀疏数据（1 条/缺省字段/同步中）的降级展示
  - `Error`（异常恢复）：就近字段校验、可重试瞬时故障（保留用户输入）与致命边界
- **State & Concurrency**: 异步与交互流程使用显式状态机/穷尽联合类型（禁散落互斥布尔）；声明提交幂等、过期请求丢弃与 Optimistic UI 挂起/回滚规则
- **Motion Bands（Productive vs. Expressive）**: 效率型（高频控件，例 `150–220ms`）与表达型（关键转折，例 `260–400ms`）曲线、时长 Token 及 `prefers-reduced-motion` 退化
- **Microinteraction & Focus**: 主操作 Trigger → Rules → Feedback（首反馈 ≤100–200ms）；弹层开关、删除与报错后的焦点归属及 `aria-live` 播报

## 视觉与交互约束

- **Craft Floor**: 操作区域保持位置一致与连续性（零 Layout Shift，仅进度/变化区域允许伸缩）；可中断动画（Interruptible Animation：动画中途随时可反向或重定目标，不跳回起点、不锁死用户输入）；单屏单一视觉主角；数学居中按视觉居中微调；AI/动态流式交互按阅读节奏选逐词或逐句入场；320 CSS px 无横向滚动，全屏按场景选 `100dvh`/`100svh`，仅在 `(hover: hover) and (pointer: fine)` 下隐藏悬停操作。
- **Anti-Pattern Guardrails**: 首稿未通过遮名测试或落入默认模板时整版推翻重来；局部精修显式声明“仅改目标区域，不动已验收部分”。
- **改版基线**: 棕地改版优先复用现有真实组件与 Token，不凭空重画平行设计系统。
```

## Multi-App Monorepo Strategy

When one repository hosts multiple platforms (e.g. `apps/web`, `apps/ios`, `apps/android`, `apps/desktop`):

1. Create `<app-dir>/DESIGN.md` per platform app and register each in root `AGENTS.md`:
   `设计基线：repo://apps/web/DESIGN.md、repo://apps/ios/DESIGN.md`
2. Keep **brand personality, semantic color roles, and tone** consistent across all app `DESIGN.md` files (reference a shared brand doc via `repo://` if one exists).
3. Diverge deliberately in **Section 4 (Platform-Idiomatic Rules)** and **Information Density** so iOS feels like iOS, Android feels like Android, and Desktop feels like a native power tool.
