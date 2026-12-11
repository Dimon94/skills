---
name: toc-causal
description: 用高德拉特约束理论（TOC）因果树、冲突云与 POOGI 约束闭环拆解商业/业务根因，提供 Agent 专用 CLI、面向小白的本地可视化批注画布与仓外按项目分区版本化知识库。用于用户显式调用 /toc-causal 或 $toc-causal。
disable-model-invocation: true
---

# toc-causal — 约束理论因果诊断与 POOGI 知识库工作台

只在用户显式调用时执行。底层按高德拉特《绝不是靠运气》的 TOC 思维流程（CRT → 冲突云 → FRT/NBR）与聚焦五步法（POOGI：固化现状 → 锁定约束 → 方案执行 → 效果验真 → 约束转移）运行；表层面向业务方与小白只展示白话可视化因果图。

**铁律（保护上下文与仓库隔离）**：
- 全程通过 `node <skill_dir>/scripts/cli.mjs` 读写图谱与知识库，不读取全量 JSON，不修改前端代码；完整命令以 `cli.mjs --help` 为唯一真相源。
- 历史现状图与过程版本全部存放在**仓外按项目分区知识库**，不污染业务代码仓。TOC 逻辑细则与 CLR 白话追问见 [references/toc-rules.md](references/toc-rules.md)。

## 工作流

1. **检查仓外知识库配置与项目现状（首次必问、一次配置终身复用）**：
   - 运行 `cli.mjs kb config`。若返回 `UNCONFIGURED`，**先问用户他的知识库目录在哪里**，拿到路径后运行 `cli.mjs kb config --set <路径>`，后续会话不再询问。
   - 按当前项目名运行 `cli.mjs kb status <project>` 读取当前基线、锁定约束、演进链与草稿路径；若项目尚不存在，运行 `cli.mjs kb init <project> --title <标题> --goal <终局目标>` 创建。
   - 用 `cli.mjs draft-path <project>` 获取活跃草稿 `<file>`；已有草稿先跑 `cli.mjs status <file>` 与 `cli.mjs inbox <file>`，按需用 `cli.mjs inspect <file> <id>` 钻取单点。
   - 若用户是方案执行完回来复查效果，先运行 `cli.mjs kb verify <project> --outcome <resolved|unresolved> --evidence <真实结果>`（已解除则自动派生下一纪元草稿，未解除则拉回草稿复诊）。
2. **用 CLI 收敛因果主干、核心冲突与逻辑块**（按 [references/toc-rules.md](references/toc-rules.md)）：
   - 用 `node add` / `edge add` 搭出主干（多因共触发用 `--gate and`，标题 ≤ 25 字业务白话，细节放 `--detail`）。
   - 遇到二选一僵局时，用 `cloud set` 和 `cloud add-assumption` 拆出 5 格冲突云与隐含假设，点出破局动作（`injection`），并追加潜在风险（`nbr`）与修剪动作。
   - 只有附带真实来源的节点才标 `--status verified`；被证伪的旧路径标 `--status refuted` 折叠留痕；已讲通的无争议子链可用 `group add ... --collapsed` 打包收起为黑盒逻辑块。
   - 完成条件：`cli.mjs check <file>` 退出码 0。
3. **自动打开画布并发图到会话**：
   - 每次生成新版本（结构变更会自动清空过期坐标并重排）后，执行两条命令：
     1. `cli.mjs serve <file> --daemon --open`（自动打开网页，首次默认收起侧栏并全屏居中，顶栏可切换查看历史冻结纪元）；
     2. `cli.mjs snapshot <file>`（生成重排居中高清 PNG），用 Markdown `![因果图](<绝对路径>)` 直接发到会话。
   - 提示用户可在画布中点选或 `Shift` 多选节点/逻辑块/连线/冲突格发起联合批注，或一键打包收起逻辑块。
4. **消费批注并热更新迭代**：
   - 收到反馈后运行 `cli.mjs inbox <file>`，逐条用 CLI 更新图谱并 `cli.mjs ack <file> <annId>`；更新后重跑 `serve --daemon --open` 与 `snapshot` 发新版本截图。
5. **锁定约束、冻结现状基线（Reality Epoch）并收尾**：
   - 用户确认本轮核心约束、解决方案与事后验收标准后，运行 `cli.mjs kb freeze <project> --solution <方案> --criteria <验收标准>`（在仓外知识库生成不可变 `epoch-NNN`，完整留存 `graph.json` 过程版本、`record.json`、`summary.md` 与 `snapshot.png`），再运行 `cli.mjs stop <file>` 关闭本地服务。
   - 完成条件：冻结纪元已写入仓外知识库且本地服务已退出。
6. **定稿复盘与 Skill 自进化闭环**：
   - 冻结完成后，立即自动按 `retro` 复盘本次原始沟通记录、被推翻假设、用户批注纠正与编排失误，提炼可沉淀进 `toc-causal`（`references/toc-rules.md` 或 `scripts/lib.mjs`）的改进提案，等用户逐条批准。
   - 若复盘发现同类因果或编排错误重复出现、需要固化为不可再犯的硬检查，在收口点名请用户运行 `/correct`。
