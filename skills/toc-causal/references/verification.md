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
5. **顾问追问**。隔离 `HOME` 和 `TOC_KB_ROOT`，在 Skill 目录将 `file` 指向黄金案例的新副本，按[画布追问示例](toc-rules.md#2-画布追问)出题。每个反例另用副本。
   - 用第 1 项的 `question add` 测试检查非法选项、推荐和锚点。拒绝时核对题号、字段与修正方法，图字节和版本不变，修正后同号只新增一题。
   - 用 `node scripts/cli.mjs serve "$file" --daemon` 打开返回的地址。右卡默认收起，从顶栏「顾问追问」打开。悬停分别高亮 n1 和 n2、n3。订单题推荐值为 null，选品题仅第二项标推荐，题干须解释预算有限时算单笔余额如何排除亏损方向。两题都无预选，收起重开后 `inbox` 仍为空。
   - 未答副本分别用 null、空串、缺字段和数值 0 打开并刷新。只允许数字 0 标首项，图字节不变。
   - 订单题填“仅统计已支付订单”后点“没有”，核对复制内容和两次 `inbox` 的题号、原答和补充。按题号 `ack` 后右卡和收件箱移除该题，`question list` 保留 closed 和原答，另一题及事实不变。
   - 选品题从首项改选第三项，保存补充、重开并核对最新回答，推荐仍在第二项。另测只保存自填内容。分别中断首次保存和改答，确认提示失败、刷新与 `inbox` 保留上次结果，恢复后可重试。切到历史纪元应无可答卡，返回草稿仍可答，历史文件不变。最后执行 `node scripts/cli.mjs stop "$file"`。
