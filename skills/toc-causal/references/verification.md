# toc-causal 验证清单

结构性改动后按以下案例实测：

1. **CLI 校验门禁（fail-close）**：
   - 运行 `node --test skills/toc-causal/tests/toc-causal.test.mjs`，确认合法图（含 20+ 节点大图与逻辑块分组）通过，且环路、孤立节点、无证据 `verified`、非法 AND 门、残缺冲突云、非凸分组导致商图成环、节点重复归属多组均被拒绝（退出码非 0）。
2. **子图折叠投影与黄金案例**：
   - 验证 `projectCollapsedGraph` 跨界 `且` 门保真、Worst-Status Rollup 与未读批注数透传；对 [examples/overseas-video-selection/graph.json](../examples/overseas-video-selection/graph.json) 运行 `check`、`status`、`export`、`snapshot`。
3. **本地交互服务端到端回环**：
   - `serve --daemon` 探活 200 → `/api/group` 建组/折叠/展开/收起已核实块 → `POST /api/annotate` 提交 `group:<id>` 与多选批注 → `inbox` / `ack` → `export`（含 Mermaid `subgraph`）→ `snapshot` 输出 PNG → `stop` 干净退出。
4. **POOGI 约束闭环与仓外知识库**：
   - 隔离 `TOC_KB_ROOT` 与 `HOME` 下验证：未配置 `kb config` fail-close 提示询问用户 → `kb config --set` 持久化 → `kb init --from` 仓外建项 → `kb freeze` 4 项门禁 fail-close 与不可变纪元生成 → `kb verify`（`unresolved` 复诊与 `resolved` 自动派生下一纪元且保留 `refuted` 墓碑）→ `serve` 读取 `?epoch=epoch-001` 只读历史快照。
