---
name: toc-causal
description: 用高德拉特约束理论（TOC）顾问式引导、画布内可视化追问、因果树、冲突云与 POOGI 约束闭环拆解商业/业务瓶颈，提供 Agent 专用 CLI、零交叉白话交互画布与仓外按项目分区版本化知识库。用于用户显式调用 /toc-causal 或 $toc-causal。
disable-model-invocation: true
---

# toc-causal — 高德拉特顾问式 TOC 因果诊断与 POOGI 工作台

只在用户显式调用时执行。底层按高德拉特 TOC 完整链路（全貌与 Throughput 测绘 → 3-Cloud 隐含假设收敛 → CRT ≥70% 痛点覆盖验真 → 5FS 榨干/迁就/破局与 NBR 修剪 → POOGI 纪元闭环）推进；**表层把用户当纯业务人员，全程用白话与可视化画布沟通，不要求用户懂 TOC 阶段或术语**。

**铁律（保护上下文、仓库隔离与可视化优先）**：
- 全程通过 `node <skill_dir>/scripts/cli.mjs` 读写图谱与知识库，不读取全量 JSON，不修改前端代码；完整命令以 `cli.mjs --help` 为唯一真相源。
- **润物细无声地运用 `grill-with-docs` 能力**：凡是仓库、文档、数据或历史纪元里查得到的事实，Agent 自己查证并标 `verified`；只把“隐含政策假设、底线取舍、未说出口的业务现状”或**联合关系前提失效后的真实行动取舍**按 `grilling` Frontier 轮次做成**画布追问卡片（`cli.mjs question add`）**交给用户在 HTML 里点选确认，避免纯文本空对空。多个失效原因指向同一取舍时合问；刷新、导出与只读历史切换均不触发新提问。仅在需要沉淀跨团队实体/边界时按需配合 `domain-modeling`。
- 历史现状图与过程版本全部存放在**仓外按项目分区知识库**，不污染业务代码仓。TOC 推演细则、3-Cloud 收敛与 5FS 追问见 [references/toc-rules.md](references/toc-rules.md)。

## 工作流

1. **检查仓外知识库配置与项目现状（首次必问、一次配置终身复用）**：
   - 运行 `cli.mjs kb config`。若返回 `UNCONFIGURED`，先问用户的知识库目录，拿到后执行 `cli.mjs kb config --set <路径>`。
   - 运行 `cli.mjs kb status <project>`；项目不存在则 `cli.mjs kb init <project> --title <标题> --goal <终局目标>`。用 `cli.mjs kb draft-path <project>` 拿到活跃草稿 `<file>`；已有草稿先跑 `cli.mjs status <file>` 与 `cli.mjs inbox <file>`。
   - 若用户是方案执行完回来复查效果，先运行 `cli.mjs kb verify <project> --outcome <resolved|unresolved> --evidence <真实结果>`。
2. **先铺全貌草图 + 挂出画布追问，让瓶颈自然现形**（详见 [references/toc-rules.md](references/toc-rules.md)）：
   - 先自查已有项目上下文，用 `node add` / `edge add` 搭出当前已知的端到端痛点（`ude`）与因果草图；**信息不足时不硬编根因**，而是先查 `cli.mjs question list <file>` 与 `cli.mjs inbox <file>` 避免重复发问，再把本轮最关键的 1–3 个 Frontier 问题或前提失效后的关键行动取舍（每题用业务白话在 `--prompt` 说清变化影响与推荐理由，给 2–4 个互斥选项、明确的从 0 开始 `--recommend` 索引且不预选、`--anchors` 关联节点）通过 `cli.mjs question add` 挂到原画布追问卡片（细则与示例见 [references/toc-rules.md](references/toc-rules.md)）。
   - 随多轮问答逐步收敛出核心冲突云（`cloud set` + `cloud add-assumption`）、唯一核心卡点（标注 `--constraint-type policy|physical`）与破局动作（`injection`，写明 `--subordinate` 停做/降速清单）及潜在风险（`nbr`）。
   - 仅附带真实来源的节点标 `--status verified`；被证伪路径标 `--status refuted` 折叠留痕；无争议子链用 `group add ... --collapsed` 收起。
   - 草稿期运行 `cli.mjs check <file>`（退出码 0 即可出图；若提示 `udeCoverage < 70%`，继续用追问卡片向下深挖共同根因）。
3. **自动打开画布并发图到会话**：
   - 每次更新后执行：
     1. `cli.mjs serve <file> --daemon --open`（自动打开网页，默认居中适应；有未答追问时顶栏亮起「顾问追问」按钮，用户点选后可一键复制回答发回）；
     2. `cli.mjs snapshot <file>`（生成零交叉高清 PNG），用 Markdown `![因果图](<绝对路径>)` 发到会话。
4. **消费回答与批注并热更新迭代**：
   - 收到反馈后先运行 `cli.mjs inbox <file>` 读取**最新有效回答**（含用户在原卡片里的改选、补充或自填原话）与未读批注。用户选择只表达行动优先级，**不证明因果、不自动恢复失效连线、也不授权花钱**。
   - 若原失效前提已恢复或条件变化导致旧问题失去适用条件，先向用户解释变化、不再沿用旧答案，直接关闭过时问题；无取舍时直接给结论和下一步。
   - 否则按所选方向或自填原话先查现有资料，向用户反馈具体结果、数据缺口或下一步（资料不足直说缺口，不断言结论），**处理并反馈后再执行 `cli.mjs ack <file> <id>` 关闭问题**；按需更新图谱后重跑 `serve --daemon --open` 与 `snapshot` 发新版本截图。
5. **锁定约束、冻结现状基线（Reality Epoch）并收尾**：
   - 用户确认核心约束（`udeCoverage >= 70%`，例外需 `--force-reason`）、破局方案（含停做清单）与验收标准后，运行 `cli.mjs kb freeze <project> --solution <方案> --criteria <验收标准>`，再运行 `cli.mjs stop <file>` 关闭服务。
6. **定稿复盘与 Skill 自进化闭环**：
   - 冻结完成后，自动按 `retro` 复盘本次原始沟通、追问质量、被推翻假设与编排失误，提炼可沉淀进 `toc-causal` 的改进提案等用户批准；若发现需固化为硬检查的重复失误，收口点名请用户运行 `/correct`。
