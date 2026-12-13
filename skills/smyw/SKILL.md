---
name: smyw
description: "在写代码前，通过同源反向代理直映真实项目页面并叠加最小增量 Patch，让用户直观对比改动前后、滑块擦除、点选元素批注、复制评审反馈和确认方案。触发场景：改界面/加功能/做新需求前先看效果、需要用户确认原型/改版方案、\"先给我看看方案\"、\"先出个原型\"、\"不要直接写代码\"、\"show me\"、\"smyw\"。"
metadata:
  version: "0.3.0"
---

# smyw — 三适配器零仪式视觉与决策审阅壳

`smyw` 解耦了对重型 `plan.json` 与双锁的强绑定（ADR 0026），统一承载三类需要人类视觉/决策核验的零仪式输入源，并保留旧 `plan.json` / `spec-preview` 兼容 Adapter。四类输入共用同一套点选批注、Markdown 留痕导出与确认机制：

1. **UI 原型（`prototype` Adapter）**：直挂 `prototype/UI.md` 的 scratch 目录或 HTML 文件（含 `moodboard.html`、`index.html` 与 `?variant=` 并排变体），支持 DOM 点选批注，点击「确认方案」时自动冻结视觉对拍基线 `.live-inbox/visual-baseline-v<N>.json`。
2. **`/statechart` 状态图与判定表（`statechart` Adapter）**：直挂含 `.mmd`、`report.md`、`decision-table.md` 的目录或 `.mmd` 文件，直接投影语义违约叠层（`breaks` / `mayBreak` / `repeats`）、反例轨迹与判定表行级批注。
3. **晨间决策审计（`audit` Adapter）**：直挂 `decisions.tsv`（及可选 `Attention.md`），渲染 `Attention` 异常提炼与按行可展开证据指针（仅限同目录只读预览），支持按行点选批注并导出回流。
4. **同源反向代理 + Patch 兼容模式（`plan` Adapter）**：传入 `plan.json` 或含 `plan.json` 的目录时，完整保留 `spec-preview` 双锁与真实页面增量 Patch 对比能力。

纯 CLI、后端脚本、性能对比等非视觉产物不进 `smyw`。

## 零仪式直挂命令

```bash
# 自动识别输入类型（或显式传入 --adapter prototype|statechart|audit|plan）
node <skill_dir>/scripts/serve.mjs <prototype-dir|statechart-dir|decisions.tsv|plan.json> --check
node <skill_dir>/scripts/serve.mjs <prototype-dir|statechart-dir|decisions.tsv|plan.json> --daemon --open
```

## 同源反向代理工作流（`plan` 兼容模式）

1. **对齐项目目标、代码架构与原页面结构**：
   - 结合项目目标（仓库 instructions、GLOSSARY、相关 accepted ADR 与相关源码）并读取运行时目录的 `codebase-design/SKILL.md`，理清本次改动触及的深 Module、小 Interface、真实 Seam 与状态归属；来自 Spec 时直接沿用其 Implementation Decisions。
   - 找到目标页面对应的源码与本地开发服务 URL（如 `http://localhost:3000/risk/orders`；如果还没起，先确认端口或让用户告知，或者对无现成页面的新需求使用独立 `html` 页）。
   - 记录原页面可直接复用的 DOM 选择器 / id 与框架 CSS 类名（如 `.ant-card`、`.el-button`、Tailwind 类等），**不需通读整套设计系统 CSS**。
2. **编写方案清单与最小增量 Patch**（格式见 [references/plan-format.md](references/plan-format.md)）：
   - 在项目根目录的 `.smyw/<feature>/` 下写入：
     - `plan.json`（含 `title`、`summary`、`target`、`pages`、`flows`、`backend`、`questions`；无界面改动时 `pages` 置为 `[]`，审阅壳左侧首项默认打开「Spec 合同」并隐藏「界面方案」）
     - `patches/<page>.js`（仅当存在界面改动时编写；使用注入的 `window.__smyw` SDK，只写增量新增/修改/删除与弹窗抽屉交互，并用 `__smyw.mark(el, id, type)` 对齐编号图钉；若目标项目本身没有现成弹层样式，可直接用 `__smyw.modal()` / `__smyw.drawer()` 自动吸取原页主题的通用中性容器）
   - `plan.json` 的 `pages`、`flows` 与 `backend` 映射到第 1 步确定的 `codebase-design` 架构：交互与状态流转穿过公开 Seam，`backend` 按深 Module、小 Interface 与状态 owner 组织，并在 `note` 中写明服务项目目标的架构取舍。
   - 先运行校验确保零错误（`--check` 会自动核对 Patch / 新页里用到的 CSS 类名是否存在于项目样式表中，并强制校验多页与弹层联动 `Wireflow`——`panels[]` 触发器/父子链无悬空无环、`flows[]` 目标有效且多页/弹层方案不可省略）：
     ```bash
     node <skill_dir>/scripts/serve.mjs .smyw/<feature>/plan.json --check
     ```
3. **启动实时反向代理评审服务**（后台守护，脱离当前进程组，重复调用幂等复用）：
   ```bash
   node <skill_dir>/scripts/serve.mjs .smyw/<feature>/plan.json --target http://localhost:3000 --daemon --open
   ```
   - 完成条件：命令退出 0 并输出已探活的评审地址 `http://127.0.0.1:<port>/__smyw/`，将该地址发给用户。
4. **处理当前版本反馈**。
   - 请用户在「反馈与决策」点「复制 Markdown」后贴回当前会话，也可下载 `.md` 发送。导出包含当前版本批注和结构化画布编辑 `smyw-edit@1`。
   - 处理反馈时更新 `patches/<page>.js` 和 `plan.json`，递增 `version` 并校验。页面会热更新，每版单独保存批注。同版问答直接在当前会话回复。
   - 需要网页内对话时，启动服务加 `--driver queue`，用 `bridge.mjs wait --brief` 取件、`bridge.mjs reply` 回传结果。Claude 直连使用 `--driver claude`。
5. **确认后落地代码并收尾**：
   - 请用户在「反馈与决策」点「确认方案」。读取当前版本的 `.live-inbox/approved-v<N>.md`，然后用 `node <skill_dir>/scripts/bridge.mjs stop .smyw/<feature>/plan.json` 关闭代理服务，再按确认后的方案修改项目源代码。网页内对话模式的确认入口位于右侧「Agent」。

## 原则

- **界面与架构同审**：改版预览同步评审界面与代码架构；`pages`、`flows` 与 `backend` 必须基于项目目标对齐 `codebase-design` 的深 Module、小 Interface 与 Seam。
- **绝不污染项目源码**：评审阶段所有改动只存在于 `.smyw/<feature>/patches/`，不修改项目业务代码。
- **最近途径复刻原 UI**：直接继承原页面的 DOM 与框架 className，只写增量变化；未改动区域 0 token。
- **不写死在页面上的假文案**：需要弹窗、抽屉、折叠面板、表单联动的地方，直接在 Patch 里绑真实点击事件，让用户在「改动后（可交互）」里亲手试一遍。
