# toc-causal 验证清单

结构性改动后按以下案例实测：

1. **CLI 校验门禁（fail-close）**：
   - 运行 `node --test skills/toc-causal/tests/toc-causal.test.mjs`，确认合法图（含 20+ 节点大图）通过，且环路、孤立节点、无证据 `verified`、非法 AND 门、残缺冲突云 5 类异常均被拒绝（退出码非 0）。
2. **黄金案例全 CLI 重建**：
   - 对照 [examples/overseas-video-selection/graph.json](../examples/overseas-video-selection/graph.json) 运行 `check`、`status`、`export`，确认导出纯文本 Markdown 包含合法 Mermaid `flowchart BT`、冲突云、已核实证据表与已推翻历史区。
3. **本地交互服务端到端回环**：
   - `serve --daemon` 探活 200 → `POST /api/annotate` 提交边批注 → `inbox` 读到该批注 → `ack` 标记已处理 → `export` 归档 → `stop` 退出并清理 `.toc-live.json`。
