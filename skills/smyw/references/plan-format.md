# smyw `plan.json` 与增量 Patch 规范

`smyw` 通过同源反向代理直接挂载真实项目页面：**改动前（Before）= 原项目真页（0 token）**，**改动后（After）= 原项目真页 + AI 编写的最小增量 Patch**。

## 1. 目录结构

将方案文件放在项目根目录的 `.smyw/<feature>/` 下（已加入 `.gitignore`，绝不污染项目源码）：

```text
.smyw/<feature>/
  plan.json              # 方案清单（页面、改动列表、流程、后端、待确认问题）
  patches/<page>.js      # 改动后增量 DOM / 交互补丁（复用原项目 CSS 类名）
  patches/<page>.css     # 可选：仅当原项目没有对应样式类时补充少量样式
```

## 2. `plan.json` 格式

```json
{
  "id": "risk-console-ai",
  "title": "订单风控审核工作台：接入 AI 风险归因与批量处置",
  "summary": "用 2–3 句人话讲清楚这次改了什么、为什么这样改。",
  "stage": "prototype",
  "version": 1,
  "target": "http://localhost:3000",
  "pages": [
    {
      "id": "risk-orders",
      "name": "订单审核队列",
      "path": "/risk/orders",
      "patch": "patches/risk-orders.js",
      "css": "patches/risk-orders.css",
      "viewport": 1400,
      "changes": [
        { "id": "chg-kpi", "type": "added", "title": "新增 4 卡 KPI 监控条", "note": "复用原项目 Statistic + Progress" },
        { "id": "chg-filter", "type": "modified", "title": "筛选栏升级并新增批量拦截", "note": "替换旧清空按钮" }
      ]
    }
  ],
  "flows": [
    {
      "id": "flow-1",
      "name": "高危订单 AI 辅助审核",
      "change": "modified",
      "note": "引入 AI 预归因，省去手工查日志步骤",
      "steps": [
        { "id": "s1", "actor": "system", "text": "风险分 ≥ 85 异步生成 AI 归因", "before": { "text": "风险分 ≥ 85 写入待审队列" }, "fn": "RiskAttributionJob.precompute()", "change": "modified" },
        { "id": "s2", "actor": "user", "text": "手工复制设备指纹去日志平台查关联账号", "change": "removed" },
        { "id": "s3", "actor": "user", "text": "查看归因并一键填入理由", "page": "risk-orders", "target": "chg-ai", "change": "added" },
        { "id": "s4", "actor": "db", "text": "更新 risk_orders 并写入 device_blacklist", "before": { "text": "仅更新 risk_orders.status" }, "change": "modified" }
      ]
    }
  ],
  "backend": [
    {
      "id": "be-1",
      "name": "RiskAttributionService",
      "kind": "service",
      "change": "added",
      "note": "AI 归因与关联图谱服务",
      "items": [
        { "id": "b1", "kind": "api", "name": "GET /api/risk/orders/:id/ai-summary", "change": "added", "note": "返回预计算归因摘要" }
      ]
    },
    {
      "id": "db-risk-orders",
      "name": "risk_orders（订单风控表）",
      "kind": "model",
      "change": "modified",
      "items": [
        { "id": "f1", "kind": "field", "name": "status: ENUM('pending','blocked','approved','escalated')", "change": "modified", "before": { "name": "status: ENUM('pending','blocked','approved')" } },
        { "id": "f2", "kind": "field", "name": "ai_summary: TEXT", "change": "added", "note": "预生成的 AI 归因文本" },
        { "id": "f3", "kind": "index", "name": "idx_risk_orders_status_score", "change": "added" }
      ]
    }
  ],
  "questions": [
    { "id": "q1", "q": "批量拦截超 20 单是否需要二次验证码？", "options": ["弹窗确认即可（推荐）", "接入短信验证码"] }
  ]
}
```

### 字段说明
- `id`：稳定方案 ID（推荐填写，保证更新 `plan.json` 后用户已保存的批注和问题选择不丢失）。
- `target`：目标项目本地开发服务 URL（如 `http://localhost:3000`、`http://localhost:5173`）或本地静态目录路径（相对于 `plan.json`）。CLI 传入 `--target` 可覆盖它。
- `pages[]`：
  - **无界面改动**：置为 `[]`（此时 `flows`、`backend` 或同目录 `spec-draft.md` 至少提供一项）。审阅壳左侧首项为「Spec 合同」（存在 `spec-draft.md` 时默认打开），并自动隐藏「界面方案」入口。
  - **存量页面改造**：填 `path`（目标项目路由，如 `/risk/orders`）+ `patch`（增量 JS 补丁）+ 可选 `css`。
  - **从 0 到 1 新页面**：填 `html`（相对于 `plan.json` 的独立 HTML 文件路径），评审壳自动以单视图交互模式展示。
  - `changes[]`：每一项的 `id` 与补丁里 `__smyw.mark(el, id, type)` 对应，评审壳左侧列表或画布数字角标点击时会自动高亮定位并打开批注抽屉。
  - `panels[]`（可选，推荐用于弹窗 / 抽屉 / 浮层 / 多级子页面）：在画布模式主页面「改动后」右侧**按层级逐步展开**，并用连线从主页面的触发按钮（`fromSelector` / `from`）直连到次级面板的「改动前 vs 改动后」对比卡片；支持用 `parent: "<panelId>"` 声明二级/三级子面板（如按钮 1 打开抽屉 → 抽屉内按钮 2 打开二次确认弹窗）。常用字段：`id`、`name`、`kind`（`modal | drawer | popover | subpage`）、`change`（`added | modified | removed`）、`from`（主页面 change id）、`fromSelector`（触发按钮选择器）、`parent`（上级 panel id）、`triggerLabel`（连线标签）、`width`、`afterAction`（支持 `;` 串联多步如 `"click:#p-open-graph;click:#d-graph-block-all"`）、`extract`（隔离展示的选择器，如 `"#d-graph .ant-drawer"`）、`beforeAction` / `beforeExtract` / `beforePath`（修改已有弹窗时用于左侧「改动前」对比）。
- `flows[]`：评审壳「流程变化」页会自动渲染**改动前 vs 改动后多泳道对比图**。`actor` 支持 `user | frontend | backend | db | external | system`；`before` 填写改前文案/角色/函数；`fn` 展示关联接口或方法；`target` 指向页面改动 `id`（支持「↗ 在界面定位」跳转）。
- `backend[]`：评审壳「后端与数据」页会自动拆分为**数据库表与字段变化**（`kind: "model"`）与**后端服务与接口变化**（`kind: "service" | "api" | "job" | "config"`）两组，呈现改动前 vs 改动后对比；子项 `items[]` 的 `kind` 支持 `api | function | field | index | config`，`modified` 项可用 `before` 标注改前定义。
- `stage`：`prototype`（默认）/ `implementing` / `done`；每轮按用户反馈修改后递增 `version`。

## 3. 增量补丁 SDK：`window.__smyw`

`serve.mjs` 会在 After iframe 中自动注入 `window.__smyw`，写补丁时**优先复用原项目页面已有的 CSS 类名与组件结构**（如 Ant Design 的 `.ant-card` / `.ant-btn` / `.ant-tag`，Tailwind 工具类，Element 的 `.el-*` 等），避免手写大量 CSS：

| API | 说明 |
|---|---|
| `__smyw.ready(selector, fn)` | 等待目标节点渲染就绪后执行（支持 React / Vue / Next.js SPA 异步挂载） |
| `__smyw.el(html)` | 将 HTML 字符串解析为 DOM 元素 |
| `__smyw.mark(el, id, type, title?)` | 给改动节点打上 `added` / `modified` / `removed` 高亮框和可点击编号图钉，`id` 对应 `plan.json` 的 `changes[].id` |
| `__smyw.insert(selector, pos, html, { id, type })` | `ready + insertAdjacentElement + mark` 一步到位（`pos`: `beforebegin` / `afterbegin` / `beforeend` / `afterend` / `replace`） |
| `__smyw.remove(selector, { id })` | 标记元素删除（开启「改动高亮」时红虚线划掉，关闭时直接隐藏） |
| `__smyw.modal({ id?, title, width?, body, footer? })` | 创建自动吸取原页主题色的通用中性弹窗，返回 `{ mask, box, open, close }` |
| `__smyw.drawer({ id?, title, width?, body, footer? })` | 创建自动吸取原页主题色的通用中性抽屉，返回 `{ mask, box, open, close }` |
| `__smyw.toast(msg)` | 弹出轻量反馈提示（用于模拟按钮提交效果） |

### 写 Patch 的最佳实践
1. **绝不重画未改动区域**：侧栏、顶栏、原有数据行直接保留，只用 DOM 增量插拔修改部分。
2. **用真实交互替代文字说明**：弹窗、抽屉、下拉菜单、折叠面板、表单联动直接绑 `onclick`，让用户在「1:1 交互预览」里真正点着试。
3. **补丁可安全重复/热重载**：不要修改原项目源码文件；保存 `plan.json` 或 `patches/*.js` 后浏览器会在 ~140ms 内自动无闪烁热刷新。

## 4. 画布直接编辑指令：`smyw-edit@1`

用户在画布上直接修改文案、调整布局、转换弹层或拖拽连线重绑触发器后，发送消息时会在 `editsFile` 中附带结构化 JSON（`format: "smyw-edit@1"`）：

| `op` | 含义与落地方式 |
|---|---|
| `text` | 修改指定元素（主页面或 `panel` 内）文案 `from` → `to` |
| `style` | 调整布局（`row/col/grid2/grid3`）、宽度（`50%/100%`）或按钮样式变体 |
| `move` / `dup` / `hide` / `insert` | 调整节点位置、复制、删除/隐藏或插入组件块 |
| `convert` | 将 `target` 区块转为 `modal` / `drawer`：在 Patch 中改为触发按钮 + 弹层，并在 `plan.json` 的 `panels[]` 登记 |
| `relink` | 将 `panel` 的触发入口改绑到新的 `fromSelector`（及可选上级 `parent`）：同步更新 Patch 点击事件与 `panels[]` 的 `fromSelector` / `afterAction` / `triggerLabel` |
| `planEdits` | 用户在「流程变化」或「后端与数据」页直接修改后的 `flows` / `backend` 完整数组，可直接合并进 `plan.json` |
