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
   - **逻辑块黑盒化（Compound Graph）**：已讲通且无争议的连续子链可用 `group add ... --collapsed` 打包收起为逻辑块，聚焦待证假设与风险分支。
   - 完成条件：`cli.mjs check <file>` 退出码 0。
3. **自动打开画布并发图到会话**：
   - 每次生成新版本（结构变更会自动清空过期坐标并重新居中排布）后，执行两条命令：
     1. `cli.mjs serve <file> --daemon --open`（自动打开/复用新版本交互网页，首次打开默认收起侧栏且全屏居中）；
     2. `cli.mjs snapshot <file>`（生成重排后完美布局的高清 PNG 截图），并用 Markdown 图片语法 `![因果图](<绝对路径>)` 直接发到当前会话里供用户一眼浏览。
   - 提示用户可在画布中点选或 `Shift` 多选节点/逻辑块/连线/冲突格发起联合批注，或一键「打包收起为逻辑块」。
4. **消费批注并热更新迭代**：
   - 收到反馈后运行 `cli.mjs inbox <file>`，逐条用 `node` / `edge` / `group` / `evidence` 命令更新图谱，再用 `cli.mjs ack <file> <annId>` 标记已处理；更新后重跑 `serve --daemon --open` 与 `snapshot` 发新版本截图。
5. **定稿归档至知识库并收尾**：
   - 用户确认定稿后，运行 `cli.mjs export <file> --out <目标知识库路径.md>`（产出不依赖本地服务的纯文本 Markdown + Mermaid `flowchart BT` + 已核实实体表 + 已推翻假设留痕），再运行 `cli.mjs stop <file>` 关闭本地服务。
   - 完成条件：归档 `.md` 文件已生成且本地服务已退出。
6. **定稿复盘与 Skill 自进化闭环**：
   - 完成第 5 步归档后，立即自动按 `retro` 复盘本次完整沟通记录、被推翻的旧假设、用户批注纠正与编排失误，提炼可沉淀进 `toc-causal`（规则文档 `references/toc-rules.md` 或确定性校验 `scripts/lib.mjs`）的改进提案，等用户逐条批准。
   - 若复盘中发现同类因果判断或编排错误已重复出现、需要固化为不可再犯的硬检查，在收口点名请用户运行 `/correct` 将其沉淀为最高层级的确定性规则或门禁。
