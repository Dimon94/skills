---
name: toc-causal
description: 用高德拉特约束理论（TOC）因果树与冲突云拆解商业/业务根因，提供 Agent 专用 CLI 与面向小白的本地可视化批注画布。用于用户显式调用 /toc-causal 或 $toc-causal。
disable-model-invocation: true
---

# toc-causal — 约束理论因果诊断工作台

只在用户显式调用时执行。底层按高德拉特《绝不是靠运气》的 TOC 思维流程（CRT → 冲突云 → FRT/NBR）抽丝剥茧找核心约束与破局点；表层面向业务方与小白只展示白话可视化因果图。

**铁律（保护上下文）**：全程通过 `node <skill_dir>/scripts/cli.mjs` 读写图谱，不读取全量 JSON，不修改前端代码。参数与子命令以 `node <skill_dir>/scripts/cli.mjs --help` 为唯一真相源。TOC 逻辑细则与 CLR 白话追问见 [references/toc-rules.md](references/toc-rules.md)。

## 工作流

1. **初始化或查看现状**：
   - 新议题运行 `cli.mjs init <file> --title <标题> --goal <终局目标>`（建议放在目标项目 `.toc/<topic>/graph.json`）。
   - 已有议题先运行 `cli.mjs status <file>`（只读极简摘要）和 `cli.mjs inbox <file>`（只读未处理批注）；需要某个节点或连线详情时再跑 `cli.mjs inspect <file> <id>`。
2. **用 CLI 收敛因果主干与核心冲突**（按 [references/toc-rules.md](references/toc-rules.md)）：
   - 先用 `node add` / `edge add` 搭出主干（多因共触发用 `--gate and`，每条标题 ≤ 25 字业务白话，次级细节放 `--detail`）。
   - 遇到二选一僵局时，用 `cloud set` 和 `cloud add-assumption` 拆出 5 格冲突云与隐含假设，点出破局动作（`injection`）。
   - 破局动作确定后，追加 1–2 个潜在风险节点（`nbr`）和修剪动作，防止治好旧病惹出新坑。
   - **事实与假设强区分**：只有附带真实来源的节点才允许标 `--status verified`；被证伪的旧路径用 `node set-status ... --status refuted` 折叠留痕，不直接删光。
   - 完成条件：`cli.mjs check <file>` 退出码 0。
3. **启动本地交互画布供协作与喂养**：
   - 运行 `cli.mjs serve <file> --daemon --open`，把返回的 `http://127.0.0.1:<port>` 发给用户。
   - 提示用户可在画布中点选节点补充证据、点选连线或 `且` 门发起白话质疑，或点击「复制批注给 AI」贴回会话。
4. **消费批注并热更新迭代**：
   - 收到反馈后运行 `cli.mjs inbox <file>`，逐条用 `node set-status` / `evidence add` / `edge add` 更新图谱，再用 `cli.mjs ack <file> <annId>` 标记已处理；画布会自动按版本号热更新。
5. **定稿归档至知识库并收尾**：
   - 用户确认定稿后，运行 `cli.mjs export <file> --out <目标知识库路径.md>`（产出不依赖本地服务的纯文本 Markdown + Mermaid `flowchart BT` + 已核实实体表 + 已推翻假设留痕），再运行 `cli.mjs stop <file>` 关闭本地服务。
   - 完成条件：归档 `.md` 文件已生成且本地服务已退出。
