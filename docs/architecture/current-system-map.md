# Current System Map

Status: current

本文件描述当前可验证的仓库边界、模块所有权、依赖方向和验证入口。不要写目标愿景冒充现状。

## 当前事实

- 仓库：dverity（个人 skill 库）。
- 阶段：技能维护与迭代。本仓无产品交付阶段；延后加固清单归 repo://docs/deferred-hardening.md。
- 业务目标：Unknown。
- 技术栈：Markdown skill + bash/Node.js 契约脚本，无全仓构建。Oracle 检查使用独立的 Vitest、fast-check 和 TanStack Oracles。
- 运行入口：`skills/<name>/SKILL.md` 由 agent 运行时（Claude Code / Codex / pi 等）读取；脚本由 SKILL.md 显式调用。
- 部署拓扑：无部署；`~/.agents/skills`、`~/.codex/skills`、`~/.claude/skills` 与 `~/.gemini/config/skills` 经 symlink 消费本仓。
- 持久状态 owner：skill 文档与脚本本身；运行期状态归调用方项目。
- 外部系统：GitHub（Dimon94/skills 的代码与 PR，以及 repo://skills/sync-upstream-skills/references/sources.json 声明的上游来源）；Linear（本仓 Issue、Epic、Spec 与 ticket 的唯一 tracker，坐标见 repo://docs/agents/issue-tracker.md；另提供 Issue 归档与回读）。
- CI：GitHub Actions 当前未配置，状态为 absent。

## 场景与 ticket 的交接

[共同合同与停止回合样例](../../skills/to-tickets/references/delivery-contract.md)冻结 A02 与 A03 的读写边界。`to-mmf` 拥有场景的独立预期，`to-tickets` 拥有票级 T/R 分配。`prepare` 复用 `to-tickets` 的票面解析，核对依赖与现场草案并生成绑定基线的 Brief。`implement` 核对每片落地和预先批准的场景检查，交回 SliceEvidence 或 MmfVerdict。原有规划检查器保留各自的 Markdown 输入与诊断格式。

| 合同层 | 归属与后续接线 | 验证入口 |
| --- | --- | --- |
| L2 规划（A02） | `bdd` 提供场景与证据选择，`to-mmf` 和 `to-tickets` 写出 Spec 与实施合同。 | 两个规划检查器、各自的 `references/verification.md` 和共同合同的错票。 |
| L2 执行（A03） | `delegate-ticket` 准备派发合同，`implement` 回交片级证据或 MMF 验收结果，`code-review` 审集成提交。`implement`、`dimon-mode` 与其 `playbooks/bug-fix.md` 从 `tdd` 迁至 `bdd`。 | `stop-turn/briefs.cjs` 中的两片漏项和 `example/check.cjs` 的整票读回。 |
| L3–L5 | `skills/delegate-ticket/scripts/prepare.js` 与 `skills/implement/scripts/implement.js` 冻结调用点。字段及错误见共同合同。 | 以同一 `TURN-1`、`S1` 调用并核对 Brief、SliceEvidence、缺项退回和集成复验。 |
| L6（A03） | 补基线和先例 → 按票收齐各片 → 集成提交对账。缺项交回原 owner。 | 准备单片、多片；在集成提交重跑原场景。 |

A02/A03 的安装目标为 `~/.agents/skills/{bdd,delegate-ticket}` 和 `~/.claude/skills/{bdd,delegate-ticket}`，经 `scripts/link-skills.sh` 与完整开发工作流安装入口生成。`tdd` 已退役，`skills/tdd/` 与安装脚本的退役清理逻辑已删除。改编来源与 ADR 0006 保留历史出处。

当前模块清单：

| Module | Owns | Does not own | Public interface | Depends on | Verification |
| --- | --- | --- | --- | --- | --- |
| skills/brand-logo | 承接 Brand Brief 或仓库上下文的统一产品 Logo 与图标系统：按品牌定位路由四大视觉风格（Corner IP、Liquid Glass、Graphic Glyph、Tactile Craft）、探索图与 1:1 全出血母图生产、程序化裁切/多尺寸导出及双底视觉 QA（取代已退役的 `liquid-glass-logo`） | 不拥有项目命名策略与 Brand Brief 生产（归调用方如 `project-template` 的 `new-project-from-idea`） | SKILL.md + references/style-{corner-ip,liquid-glass,graphic-glyph,tactile-craft}.md | 宿主图像生成能力（如 `image-generator`）；Apple 项目可选 `xcrun actool` | `node scripts/check-skills.js` 与人工审查 |
| skills/advisor | 关键检查点（重大决策前、连续两次失败卡住、非琐碎改动收口前或显式请求）向更强/异家族只读模型发起结构化咨询，输出 Verdict 与可执行建议并按 1–2 行回报（本仓自有，改写自 `cursor/plugins` 的 `advisor`，出处见 sync-upstream-skills/references/adapted-sources.md） | 不拥有代码修改、最终拍板权、`model-roles.json` 维护（归 `delivery-pipeline-setup`）或 Cursor 专属状态/hook | SKILL.md + references/{briefing-template,advisor-prompt}.md + agents/openai.yaml | `delivery-pipeline-setup`（`work.advice`）、`dimon-mode` Model Selection、`autopilot` Model Routing；宿主子代理或跨 provider 委派能力 | `node scripts/check-skills.js`、`autopilot.js model --launch subagent --task advice` 与人工审查 |
| skills/worker-dispatch | 单会话 Architect / Editor Split 并行执行编排：Breakeven Gate 分流、按 `Write-Set Disjointness` 切 Wave 并产出零自由度 `Low-Freedom Brief`、通过 T3 Code 原生 `delegate_task`（`isolation: "worktree"`）按 `catalog` / `work.implement` 并发派发低成本执行模型、经 `gate.js` 执行工作树洁净/精确 `writable` 越界 fail-close 硬拦截/切片 `check` 验收与串行合入（`Serialized Merge Queue`），以及最多 1 次重派即熔断回退主模型的 `LLM Cascade` | 不拥有架构设计决策（归 Architect）、重型 Linear Ticket/Scenario 合同（归 `delegate-ticket`）、`model-roles.json` 配置维护（归 `delivery-pipeline-setup`）或外部无头 `claude -p` 调度 | SKILL.md + references/worker-prompt.md + scripts/gate.js + tests/gate.test.js + agents/openai.yaml | `autopilot`（`ap catalog`、`ap model`、`decisions.js`）、`delivery-pipeline-setup`（v10 `catalog` / v11 `groups`）、T3 Code `delegate_task`、Git、Node.js | `node scripts/check-skills.js` + `node --test skills/worker-dispatch/tests/gate.test.js` |
| skills/best-practice-scout | 技术决策调研编排：本地语境、行业主流方案与盲点识别、针对盲点的跨学科垂直深挖、分场景推荐 | 不拥有代码变更、最终决策或通用调研机制 | SKILL.md | investigate；调用环境的 research 与后台 agent（可用时） | `node scripts/check-skills.js`与人工审查 |
| skills/automate-me | 从跨会话证据创建或增量更新独立的 `<handle>-mode`；本仓自有生成器，产物归目标项目与目标使用者 | 不拥有目标使用者的偏好正文、项目规则、任务或项目 Skill、retro/correct 的职责或远程发布 | SKILL.md + agents/openai.yaml + references/verification.md | writing-for-agents；宿主支持的只读跨会话工具；目标项目的规则与 Skill | `node scripts/check-skills.js` + references/verification.md 的隔离场景 |
| skills/system-lens | 复杂局面的 Methodology Selection：三维判定表分流到 TOC、CLD、两者或 SSM，coercive 等不适用局面直接拒绝；南添商业思维入口：商业案例先走 `demand-chain`、投资案例先走 `investment-check` 取 structure 证据，原则叶子按触发读取；CLD 回路枚举与极性校验、SSM 世界观/根定义/Accommodation 校验、五项 Checklist Model 必填校验与 Markdown 渲染；各 Lens 记录冻结到 toc-causal 知识库同一项目的 `lenses/<lens>/epoch-NNN/`，校验 TOC 纪元与 SSM 回流来源存在 | 不拥有 TOC 分析、画布与 TOC 纪元（归 `toc-causal`）、知识库根目录配置与项目锁实现（复用 `toc-causal/scripts/{kb,project-files}.mjs`）、Accommodation 的真人确认、coercive 局面的替代方法 | SKILL.md（含 Business Principles 索引）+ principles/*.md（南添商业思维 36 条原则叶子，按触发读取）+ references/{cld,ssm}-rules.md + `scripts/cli.mjs route/check/render/freeze/list` | `toc-causal`（kb.mjs 的 `requireKbRoot`/`projectDir`，project-files.mjs 的 `withProjectLock`）；`demand-chain`、`investment-check`（第 1 步 structure 证据）；Node.js | `node scripts/check-skills.js` + `node --test skills/system-lens/tests/*.test.mjs` + tests/fixtures 的 10 案例盲评 |
| skills/demand-chain | 南添需求链方法：从 `三现主义` 到 `网络/规模效应` 的 13 环有序链，逐环 Ask / Broken when，止于首个断环；每环一份方法参考（输入、步骤、断环信号、出处案例），另含创业自检与读商业叙事两份旁路参考；断环按规则回填 system-lens 的 structure | 不拥有 Lens 选择与 Checklist Model（归 `system-lens`）、原则正文（归 `system-lens/principles/`）、估值与仓位（归 `investment-check`） | SKILL.md + references/*.md | `system-lens` 原则叶子；知识库 inbox 的逐字稿（仅作出处） | `node scripts/check-skills.js` 与人工审查 |
| skills/investment-check | 南添投资方法：三个圆圈（事实/共识/自我）、渗透率分段、认知止损与 2% 以损定量、溢价×增速×时间表、到达小股东的现金（股息、扣 SBC 的 FCF）、能力圈外宽基定投；按清单逐项核对，首个失败项回填 system-lens 的 structure | 不拥有个股推荐或交易执行、商业需求链（归 `demand-chain`）、原则正文（归 `system-lens/principles/`） | SKILL.md + references/*.md | `system-lens` 原则叶子；`demand-chain`（估值前提） | `node scripts/check-skills.js` 与人工审查 |
| skills/dimon-mode | 显式调用的跨项目工作方式入口：硬规则触发、原则叶子索引、自主权、子代理、回复、开发全程的写作与审查、任务路由、判定规模，以及串联已有 Skill 的剧本：修缺陷、修性能问题、爬坡、活进程/已有产物取证、小需求、对标参考产品、暂停、接手会话、写 Skill、盯 PR（含自动化评论分诊）、批量/栈式 PR 落地、多 PR 无人值守（到合并 / 止于已验证）、工作树与缓存磁盘回收（ADR 0010、0012、0013）；Claude 派发前把 model-roles 路由注入上下文的 PreToolUse hook 及其安装（复用 test-discipline 安装器的 `run()`，ADR 0003） | 不拥有原则正文（归上游快照叶子）、常驻索引（归 AGENTS.md `<principle_index>`）、各阶段流程（归被路由的 Skill）或本仓特有规则（归 AGENTS.md） | SKILL.md + playbooks/{bug-fix,perf-issue,hillclimb,runtime-forensics,trace-forensics,small-change,replicate-reference,pause-safely,session-pickup,authoring-a-skill,babysit,shipping,autopilot-full,autopilot-stack,worktree-cleanup}.md + references/bugbot-triage.md + agents/openai.yaml + hooks/model-roles.cjs + scripts/install-hooks.cjs + tests/{scale-triage.test.mjs,model-roles.test.cjs} | principle-* 快照；mattpocock-skills:writing-for-agents、no-comments 等运行时 Skill；test-discipline 安装器 | 人工审查：原则节与叶子、AGENTS.md、README 一致；路由目标在运行时目录存在。规模分流用 `node --test skills/dimon-mode/tests/scale-triage.test.mjs`；hook 与安装用 `node --test skills/dimon-mode/tests/model-roles.test.cjs` |
| skills/herdr-autopilot | 外部宿主（如 T3 Code）对默认 Herdr session（可按 `--session` 切换）的多需求/缺陷自动驾驶运行期适配：账本白名单隔离、`launch` 按 delivery-pipeline 模型配置启动 lane（`register --pane` 只认 launch 过的 pane）、每条 lane 登记所服务的 issue、一个 Epic 独占一个 workspace（`place` 按 `--epic` 复用或新建，`register` 拒绝跨 Epic 共用）、`place` 2×2 四格容量落位与 `<Issue号> <中文简写>[ <英文>]` 可视化命名门禁（workspace/tab/pane 宽度校验）、`register`/`awaiting_merge`/`done` 与 `sync-issue` 确定性同步 tracker 状态并回读校验（含未开始父链推升）、`--no-focus` 零抢焦点、同一状态只报一次的尾部巡检、每个 Herdr session 与 T3 线程由 macOS launchd 托管一个哨兵巡检、共享 `watch.js#runSentinel` 支持父总控忙时暂存、空闲时合并唤醒，Herdr CLI 缺省按空闲处理并携带巡检结果、连续自动回复熔断、三档暂停分诊与已登记任务资源回收 | 不拥有未登记手工 pane 控制权、`dimon-mode` 原则正文、多 PR 无人值守通用门禁与卡死替换合同（归 dimon-mode `playbooks/autopilot-full.md` 与 `autopilot-stack.md`）、各上游规划/交付 Skill 流程或不可逆操作授权（合并/部署/强推） | SKILL.md + references/pause-triage.md + scripts/autopilot.js + scripts/closeout.js（被 autopilot 复用：ledger、layout、issue-sync、closeout 的 `retireTree`、watch） + scripts/issue-sync.js + scripts/launch.js + scripts/layout.js + scripts/watch.js + agents/openai.yaml | `herdr` CLI、Node.js、macOS `launchctl`（事件唤醒）、`mcporter`（magpie Linear MCP）、`gh` CLI、T3 `acp-mcp-call`、`delivery-pipeline-setup` 的 `model_config.py`（probe/resolve/start）；`dimon-mode` 原则叶子、路由目标 Skill 与 `playbooks/{autopilot-full,autopilot-stack}.md` | `node scripts/check-skills.js` + `node --test skills/herdr-autopilot/tests/autopilot.test.js` |
| skills/autopilot | T3 Code 原生多需求/缺陷自动驾驶：Map / Epic / Fix 各占独立会话分组并绑定唯一顶层总控；顶层会话（`map`/`grill`/`proto`/`epic`/`mmf`/`fix`）走 `t3_thread_launch`，单层叶子 SubAgent（`search`/`dev`/`merge`/`test`/`review`/`repair`）走 `delegate_task`，全局最大深度 1；`catalog` / `model` / `plan` 使用 Setup 解析当次任务目录、主模型与有序 `fallbacks` 并生成 T3 启动参数，`plan` 冻结模型供 `register` 核对 provider/model；`plan` 为顶层会话生成 `callback_prompt`（通过 `ap handoff` 交给父总控），`register` 回读分组、拓扑深度、`[<Tag>] <Key> <简写>` 命名门禁与顶层首条消息交接合同，并为顶层 lane 自动拉起 15s launchd 共享代码哨兵（父总控忙时零排队，空闲时合并仍有效的最新变化，活跃归零 `--managed` 自动注销，`watch`/`sentinel` 可显式运行），MMF 用 `dispatch` 核对原生子票与开发波次，可绑定 Magpie 读票并核验历史落地提交，巡检报告缺开发者的票，送审认领 Dev 叶子或经核验的历史交付；禁止跨拓扑 `set-stage`；`schedule_task` 心跳兜底、连续自动回复熔断、`register`/`awaiting_merge`/`done` 同步 tracker 并回读、Epic MMF 在 Spec 方案预览与合入对比预览经 smyw 人工确认后落地并收尾，全部 MMF 落地后收口 Epic（关票后按项目 tracker 归档 Epic/MMF/子票并回读，再 settle 总控线程）并续推路线图 | 不拥有用户手开的线程、多 PR 无人值守通用门禁（归 dimon-mode `playbooks/autopilot-full.md` 与 `autopilot-stack.md`）、各上游规划/交付 Skill 流程或不可逆操作授权 | SKILL.md + scripts/autopilot.js + scripts/lanes.js + scripts/dev-dispatch.js + scripts/model-routing.js + agents/openai.yaml | T3 Code MCP（t3_thread_launch、delegate_task、t3_thread_group、t3_thread_organize、schedule_task）、`t3` CLI（`thread show`/`thread send`）与 macOS `launchctl`；herdr-autopilot 的 `scripts/{ledger,layout,issue-sync,closeout,watch}.js`；delivery-pipeline-setup 的 `model_config.py`（catalog/resolve/show）；linear-archive-issues（Linear Epic 归档） | `node scripts/check-skills.js` + `node --test skills/autopilot/tests/autopilot.test.js` |
| skills/to-epic | Epic 规划与授权发布：调度影响拆分的查证、拷问与原型，以同一 Epic 承载结论；MMF 候选通过切分测试（切得开即多个 MMF，切不开即一个，不论大小）与单独上线测试，共用使能工作归首个用到它的 MMF；结合项目目标按 codebase-design 确定架构方向、Module/Interface、阻塞边（开工/上线）与开工波次，按获批范围滚动细化 | 不拥有 Spec、实施 tickets、产品实现、MR 或部署；不依赖特定执行方 | SKILL.md + agents/openai.yaml + references/verification.md | codebase-design；按需 investigate、research、grilling、prototype；按 Epic 或单个 MMF 路由的交付入口；目标项目 tracker | YAML/调用元数据检查 + 隔离链接安装；行为案例见 references/verification.md |
| skills/to-mmf | 判定需求正好是一个 MMF 后整理成单份 Spec（多个 MMF 交回 to-epic，不足一个 MMF 点名所属 MMF）：条件式 Business Flow（状态图、T、R）、结合项目目标按 codebase-design 写 Module（同步映射到 Spec 预览），Interface 用代码写并给关键签名加 `Ensures:`，跨 Module 的 R 列参与方，Dependencies 节写 MMF 阻塞边并连 tracker 原生阻塞关系，来自 Epic 的 Spec 创建即以 Epic 为原生父项，T/R 到 Module 与测试的覆盖核对，Business Flow 每个状态唯一 owner（ADR 0021），`confirm` 双锁后非阻断触发 `corpus` 与 `retro + correct` 待批沉淀清单（本仓自有，改写自上游，出处见 sync-upstream-skills/references/adapted-sources.md） | 不拥有 Epic 切分、实施 tickets、形式验证生成或实现 | SKILL.md + scripts/check-mmf.js（发布前确定性核对与读回父项核对）+ agents/openai.yaml + references/verification.md | codebase-design；architect；spec-preview；retro；correct；按需 create-formal-verification-skill；to-epic（多个 MMF 时请用户调用）；目标项目 tracker | `node scripts/check-skills.js` + 隔离链接安装；行为案例见 references/verification.md；`node --test skills/to-mmf/tests/check-mmf.test.js` |
| skills/architect | 写代码前定形状：追踪触及系统，画两种类型/签名/Module 边界，按状态唯一 owner、一事一法、调用方知道最少选定，输出每个状态一行的归属表（本仓自有，改写自上游，ADR 0021） | 不拥有 Spec 正文、实现、原型比较（归 skills/prototype） | SKILL.md + agents/openai.yaml | principle-redesign-from-first-principles、principle-model-the-domain、principle-exhaust-the-design-space | `node scripts/check-skills.js` 与人工审查 |
| skills/prototype | 用 scratch 目录里的一次性原型定设计分歧：RUN（行为/时序/性能）、LOGIC（状态模型）、UI（界面结构）三分支，产出裁决与证据（本仓自有，合并 mattpocock prototype 与 pstack prototype playbook） | 不拥有正式实现、Module 形状（归 architect）、仓库内原型代码 | SKILL.md + RUN.md + LOGIC.md + UI.md + agents/openai.yaml | principle-exhaust-the-design-space、principle-explain-the-number、architect | `node scripts/check-skills.js` 与 references/verification.md 前向案例 |
| skills/to-tickets | 手动调用；本仓自有（取代上游 mattpocock to-tickets，ADR 0020）。把一个 MMF 的 Spec 切成 MR 分支内的 ticket：合同票以最小撕裂冻结 Interface 与共享写入目标，行为票沿 Spec 基于项目目标确定的深 Module/Seam 与 T/R 唯一 Owns 切分（需先加深时前置 structure 票），保证同波次 Write-Set Disjointness 并结合 Working Set 与关键路径平衡粒度，`scripts/check-tickets.js` 确定性核对锁定预览的改动项归属、场景覆盖、依赖图、波次、关键路径和票面 token 数字，用户裁决照此执行/重切/转例外模式后发布并读回；单票也走全流程；例外模式下逐票合入、隐藏手法与收尾片、里程碑放量；审查现有拆票 | 不拥有 MMF 切分（to-epic）、Spec 写作（to-mmf）、token 预测与拆分线（ticket-sizing）、例外模式的逐票执行与合入授权（delivery-pipeline 独立票模式） | SKILL.md + scripts/check-tickets.js + references/ + agents/openai.yaml | codebase-design；to-mmf 的 `scripts/check-mmf.js`（解析函数）；spec-preview 的 `lib/change-items.cjs`（改动项归属核对）；ticket-sizing；请用户调用 to-epic、implement | `node --test skills/to-tickets/tests/check-tickets.test.js` + references/verification.md 的隔离前向案例 |
| skills/linear-archive-issues | 授权目标核对、Linear Issue 归档与持久结果回读 | 不拥有工作流验收、状态关闭或删除 | SKILL.md | Linear MCP、GraphQL API、Python 3；macOS 钥匙串（本机凭证） | references/verification.md 与 scripts/test_archive_issue.py |
| skills/git-commit | 本地提交边界与范围核验 | 不拥有合并、推送 | SKILL.md | git CLI | `node scripts/check-skills.js`与人工审查 |
| skills/git-worktree | 任务工作树的建、列、审计、回收与多宿主主工作树写前拦截：命名、起点（默认集成基准：main 或其上游）、不限工作树数量、只读产物软链复用、主树与子树 `wip`/`scratch` 二分审计与 `prunable` 孤儿容错（`audit [--files]`）、四条件安全回收（含 squash 合入识别；`new` 建的树及其本地分支的唯一回收 owner）、Claude/Codex PreToolUse 与 Pi `tool_call` 主工作树写拦截（复用 test-discipline 的 `extractWriteTargets`/`extractPatchTargets` 与安装器 `run()`，ADR 0003）；暂停与用户授权的上下文交接（wip 提交 + 正文恢复说明）、接手、主目录脏改动搬迁的顺序（ADR 0013） | 不拥有合入 main（归 git-rebase-main）、提交边界（归 git-commit）、收尾读回、其余临时树与远端分支（归 git-rebase-main 收尾合同）、批量废弃树/外部工作树与模拟器缓存回收（归 dimon-mode `playbooks/worktree-cleanup.md`）、推送或删除未合入的树 | SKILL.md + scripts/worktree.sh（new/ls/audit/gc）+ hooks/{main-guard.cjs,pi-guard.js} + scripts/install-hooks.cjs + tests/main-guard.test.cjs + agents/openai.yaml | git CLI、find、lsof；test-discipline（`core.cjs` 与 `install-hooks.cjs`）；git-rebase-main 的 references/closeout.md（收尾读回）；dimon-mode 的 `playbooks/worktree-cleanup.md` | `node --test test/git-worktree.test.js`、`node --test skills/git-worktree/tests/main-guard.test.cjs` |
| skills/git-rebase-main | 任务分支到本地 main 的 rebase、快进与收尾（只从任务分支合入，main 上的任务改动先经 git-worktree 搬走）；共享收尾合同负责合入后上传并核验预览附件、清理本地预览、调用 `spec-preview refresh-design` 刷新 As-Built UI Baseline 并校验零悬空引用、关闭直接 Issue、回收远端源分支与非 worktree.sh 临时树，并读回 gc 回收结果 | 不拥有目标分支远程推送、worktree.sh 任务树与其本地分支的回收（归 git-worktree gc）或其他任务清理 | SKILL.md + references/closeout.md + scripts/closeout-preview.mjs | git CLI、目标 tracker、spec-preview 的缓存路径规则与 `refresh-design`；git-commit、git-worktree（搬迁与 gc 回收） | `node scripts/check-skills.js`、`node --test skills/git-rebase-main/tests/closeout.test.mjs`、spec-preview 的 S8/S9 与 `confirm-retro.test.mjs` |
| skills/git-push-pr | 推送已验证分支并建/更新唯一 GitHub PR | 不拥有 PR 正文模板、审批、合并、issue 关闭 | SKILL.md | git CLI、gh CLI；git-rebase-main 的预览门；git-commit；mattpocock-skills:pr（正文模板，运行时入口：`~/.agents/skills/pr/SKILL.md`） | git-rebase-main 的 R10 合同测试 |
| skills/gh-merge-pr | 单个 GitHub PR 的 current-head Review、合并、落地读回与收尾编排 | 不拥有 Review / 收尾规则、产品修复、多 PR/栈式落地与 rebase verdict 延续（归 dimon-mode `playbooks/shipping.md`）、PR 讨论与 CI 清理（归 dimon-mode `playbooks/babysit.md`）、远程推送分支 | SKILL.md | gh CLI、git CLI；git-rebase-main 的 references/closeout.md；dimon-mode 的 `playbooks/{shipping,babysit}.md`；code-review（主审，按风险派 SubAgent）；complexity-optimizer、thermo-nuclear-code-quality-review（用户调用）、vercel-react-best-practices（用户调用）、supabase-postgres-best-practices（用户调用）、blast-radius（按证据专项） | `node scripts/check-skills.js`、git-rebase-main 的 R10 合同测试与隔离 Git 演练 |
| skills/{thermo-nuclear-code-quality-review,show-me,principle-*,benchmark-checklist,tla,ketchup,typescript-best-practices} | 提供来源清单锁定的第三方套件 Skill 上游快照 | 不拥有上游行为演进或隐式本地 patch；只有清单 `localOverlay` 声明的叠加文件归本仓 | 各自 SKILL.md | 上游 Git 仓库；sync-upstream-skills | 来源 hash + `node scripts/check-skills.js` |
| skills/{vercel-react-best-practices,supabase-postgres-best-practices} | 手动触发的 React/Next.js 与 Postgres/Supabase 最佳实践参考（退出快照锁定，仅补 `disable-model-invocation: true`，出处见 adapted-sources.md） | 不拥有自动触发或上游行为演进 | SKILL.md + rules/ 或 references/ + agents/openai.yaml | 无 | `node scripts/check-skills.js` |
| skills/code-review | 风险门控 Independent Verifier（默认先跑确定性门禁并在未命中 §1.6 风险触发项时直出 `PASS (deterministic-only)`；命中未覆盖高风险面或用户显式要求时派单轮 `parent vs head` Differential Verification）、P0–P3 严重度与 P0/P1 阻断线、P0/P1 可跑反例、锁定版改动项的 `ItemVerdict` 与 OCR 专项（本仓自有，改写自上游，出处见 sync-upstream-skills/references/adapted-sources.md） | 不拥有审查模型选择、Pipeline 证据 transport、P2 issue 登记、实现或发布 | SKILL.md + scripts/ocr-native.js + scripts/item-verdicts.js | caller 的固定证据与规范/spec；spec-preview 的 `changes` 与 `lib/change-items.cjs`；可选 `ocr` CLI（alibaba/open-code-review）、delivery-pipeline `model-roles.json` 的 Review 主选模型、pi `models.json` | 与上游 diff 只含本仓增补 + `node --test skills/code-review/tests/ocr-native.test.js` + `skills/spec-preview/tests/scenarios.test.mjs` 的 S6 + `node scripts/check-skills.js` |
| skills/bdd | 场景独立预期、公开入口选择与缺陷复现；把结果接到可证明的检查 | 不拥有项目测试规范、测试审查、实现或提交 | SKILL.md + agents/openai.yaml | test-review 启发式；目标项目测试规范 | `node scripts/check-skills.js`与人工审查 |
| skills/implement | 按 Spec 或 Brief 实施：验收与失败方式、按切片调用 bdd、入口清单、相关 E2E 与形式验证、审查前对账（第 4 步按 `Preview:` 逐项记录结论与证据）、MMF 收口默认走确定性门禁并出具 `Verifier n/a` (`deterministic-only`) 回执、仅命中 `code-review` §1.6 风险触发项或显式要求时调用 `code-review`、P0/P1 以反例变绿加完整测试关闭、经 git-commit 提交、上下文吃紧时交回恢复信息或按用户授权委派、提交 WIP（本仓自有，改写自上游，出处同上） | 不拥有审查规则与严重度、测试细则、推送、PR 或合并 | SKILL.md + agents/openai.yaml | bdd、code-review、git-commit；按需 blast-radius、git-worktree（wip 交接）、principle-guard-the-context-window；目标项目 tracker 与 formal-verify skill | `node scripts/check-skills.js`与人工审查 |
| skills/test-review | 按目标项目测试规范审查测试正确性、必要性与覆盖证据；Standards / Spec 两轴独立 | 不拥有测试清理、规范修订、全仓审计或合并 | SKILL.md | caller 的固定证据、项目测试规范与 spec；宿主子 agent（可用时） | `node scripts/check-skills.js` + 隔离案例双轴前向测试 |
| skills/test-discipline | 测试与压测文件判定、写前自检核心、项目测试规范定位、Claude/Codex PreToolUse 与 SubagentStart 提醒、共享字面量写入目标解析与 Claude Bash 提醒、Codex PostToolUse/Bash 调用后提醒、Codex 多文件补丁解析与 transcript 只读去重、Pi 当前进程（含独立子进程）的 edit/write、bash 与 codemode 字面量写入成功后提醒，同一运行时按测试文件去重；显式建档流程与基线测试规范模板；Claude/Codex hook 与 Pi 扩展 symlink 的注册、--check 与 --uninstall，并以 `run(spec, args)` 供其他 Skill 复用 | 不拥有项目阶段、生成后项目规范的后续维护或用户全局配置的其余内容；不覆盖 Pi 带 parentToolCallId 的嵌套结果 | SKILL.md + hooks/entry.cjs（claude / codex） + hooks/codex.cjs + hooks/pi.js + scripts/install-hooks.cjs + references/ | Node.js；Pi 扩展 API；test-review 测试启发式；project-template 改写来源见 adapted-sources.md | `node --test skills/test-discipline/tests/*.test.cjs`；临时 git 仓手动演练补索引与生成基线 |
| skills/how | 代码机制讲解与子系统走读（本仓自有，改写自上游，出处见 sync-upstream-skills/references/adapted-sources.md） | 不拥有动机溯源 | SKILL.md + references/ | 无 | `node scripts/check-skills.js`与人工审查 |
| skills/no-comments | dimon-mode 开发全程或单独调用时的注释清理、必要例外与范围内根因修复（本仓自有，改写自 pstack，出处同上） | 不拥有范围外重构、提交或发布 | SKILL.md + references/comment-sicko.md + agents/openai.yaml | how、why；宿主子 agent（可用时） | `node scripts/check-skills.js` + 隔离案例前向验证 |
| skills/in-your-own-words | 显式调用时复述用户目标与问题（本仓自有，改写自 pstack，出处同上） | 不拥有实现或文件修改 | SKILL.md + agents/openai.yaml | 无 | `node scripts/check-skills.js` + 隔离案例前向验证 |
| skills/bro | 显式调用时补上下文并用人话更短重讲上一条回复（本仓自有，合并自 pstack `bro` 与 mattpocock `wait-what`，出处同上） | 不拥有实现、文件修改或继续执行 | SKILL.md + agents/openai.yaml | 无 | `node scripts/check-skills.js` |
| skills/teach | 显式调用的教学工作区：学习目标、资源、课、参考资料、学习记录；课件自带课程反馈组件（首次作答定结果、错题与补充生成可复制提示词），并处理粘贴回来的课程反馈（本仓自有，取代上游 mattpocock teach，出处同上） | 不拥有工作区内容的持久副本、课程发布 | SKILL.md + assets/lesson-feedback.js + references/ + agents/openai.yaml | 无 | `node scripts/check-skills.js` + `node --test test/teach-lesson-feedback.test.js` |
| skills/reframe | 显式调用时为用户要构建的内容命名专业术语、借用相邻领域词汇、核实参考链接并重写描述（本仓自有，改写自 pstack，出处同上） | 不拥有任务执行或文件修改 | SKILL.md + agents/openai.yaml | 无 | `node scripts/check-skills.js` |
| skills/sharpen | 显式调用时保留既有专业术语把用户请求改写得更深而不更大，要求实验可决定的选择先做原型，只交付四问与改写后的请求（本仓自有，改写自 pstack，出处同上） | 不拥有任务执行或文件修改 | SKILL.md + agents/openai.yaml | 无 | `node scripts/check-skills.js` |
| skills/correct | 显式调用时从仓库历史找 agent 反复犯的错误类别，逐类在最高可行层级消除，并证明新检查在旧错误上失败；支持确认门沉淀机械门禁时的旧版预览归档重放变红、确认版重放变绿证明（本仓自有，改写自 pstack，出处同上） | 不拥有会话级教训（归 retro）、提交或推送 | SKILL.md + agents/openai.yaml | principle-encode-lessons-in-structure | `node scripts/check-skills.js` |
| skills/ticket-sizing | 逐票 token 拆分信号、粒度判定、MMF 合计与 100k 拆分线的超线拆票；本仓自有 Skill | 不拥有切片流程、用户裁决或发布（to-tickets） | SKILL.md + agents/openai.yaml | to-tickets；GLOSSARY.md 的 MMF 词条 | `node scripts/check-skills.js` + `node --test test/*.test.js` |
| skills/why | 代码与决策的动机溯源（本仓自有，改写自上游，出处同上） | 不拥有机制讲解 | SKILL.md + references/ | git CLI、gh CLI；环境可用的证据类 MCP | `node scripts/check-skills.js`与人工审查 |
| skills/create-verification-skill | 生成项目本地 verify skill 与 feature map（本仓自有，改写自上游，出处同上） | 不拥有生成物的运行节奏与产品修复 | SKILL.md + references/ | 无 | `node scripts/check-skills.js`与人工审查 |
| skills/maintain-verification-skill | 项目本地 verify skill 与 feature map 的漂移审计（本仓自有，改写自上游，出处同上） | 不拥有产品代码修复 | SKILL.md | 无 | `node scripts/check-skills.js`与人工审查 |
| skills/create-oracle-skill | 为 JS/TS 纯逻辑和确定性状态机建立独立判定与变异检查，提供隔离运行工具 | 不改应用测试运行器或生产逻辑 | SKILL.md + assets/kit/ | TanStack Oracles、Vitest、fast-check、Coverage Record | `node --test skills/create-oracle-skill/tests/judge.test.mjs`，按 SKILL.md 安装后运行 `node --test skills/create-oracle-skill/tests/acceptance.mjs` |
| skills/maintain-oracle-skill | 复现反例并区分实现缺陷、规则漂移与验证缺口 | 不自动修生产代码或放宽规则 | SKILL.md | create-oracle-skill、Required Check | 同上验收中的过期阻断和反例重放 |
| skills/verify-oracle-autopilot-lanes | 检查阶段切换、熔断与升级恢复、送审证据失效 | 不执行远端写入或恢复真实工作进程 | SKILL.md + coverage.json + laws.json + oracle.mjs | create-oracle-skill 的 kit、autopilot 的 lanes.js | SKILL.md 的日常检查和 gaps |
| skills/verify-oracle-autopilot-prefix | 验证连续合入前缀、输入拒绝与补丁身份复用 | 不验证真实 Git、合并或并发 | SKILL.md + coverage.json + laws.json + oracle.mjs | create-oracle-skill 的 kit、autopilot 的 topology.js | SKILL.md 的日常检查和 gaps |
| skills/create-formal-verification-skill | 选一条承诺做形式验证，生成项目本地 formal-verify skill（本仓自有，改写自上游，出处同上） | 不拥有验证工具安装、产品修复或生成物的运行节奏 | SKILL.md + references/coverage-record.md + references/react.md | 目标项目可安装的验证工具（TLA+、Kani、react-tla 等）；autopilot 的 scripts/required-checks.js | `node scripts/check-skills.js`与人工审查 |
| skills/maintain-formal-verification-skill | 代码变更后让 formal-verify skill 重新描述现行代码，并区分漂移与 bug（本仓自有，改写自上游，出处同上） | 不拥有产品代码修复 | SKILL.md | 目标项目的 formal-verify skill | `node scripts/check-skills.js`与人工审查 |
| skills/investigate | 只读调研的路由与收口：机制走 how、动机叠加 why、决策给推荐与 tradeoffs（本仓自有，改写自上游，出处同上） | 不拥有机制讲解、动机溯源或代码变更 | SKILL.md | how、why | `node scripts/check-skills.js`与人工审查 |
| skills/blast-radius | 改动影响面分析与安全事实的代码取证（本仓自有，改写自上游，出处同上） | 不拥有寻路决策与产品修复 | SKILL.md | how、why；wayfinder（影响面起雾时） | `node scripts/check-skills.js`与人工审查 |
| skills/sync-upstream-skills | 上游快照的来源、锁定状态、检查与显式更新；改写自有 Skill 的出处清单（adapted-sources.md） | 不拥有快照内 Review 规则、运行时链接或独立项目更新 | SKILL.md + scripts/sync-upstream-skills.js | git CLI、Node.js、references/sources.json | node:test + `--check` |
| skills/postmortem | 可复用失败教训的判定与落账 | 不拥有工作流状态、远程交付、环境改动建议（归 retro） | SKILL.md + scripts/postmortem-contract.js | Node.js | 契约脚本经单元测试（test 目录当前未迁入，待补） |
| skills/retro | 会话、失败链路与确认门预览语料复盘：三视角找教训、按唯一真相源白名单路由、筛成 Accepted/Rejected/Backlog，逐条批准后分流写入，严禁静默落盘与新建平行文档 | 不拥有教训记录与召回（归 postmortem）、未经授权的 tracker 登记、合入后现状基线刷新（归 spec-preview） | SKILL.md + references/（lenses、synthesis、environment）+ agents/openai.yaml | postmortem（recall）；spec-preview（`corpus`）；correct；principle-encode-lessons-in-structure；按需 writing-for-agents；调用方的模型配置 | 人工审查：与 postmortem 职责不重叠；上游两版信息逐项可对照；R3 出口能调用；`confirm-retro.test.mjs` 合同校验 |
| skills/pi-loop | pi 内的循环调度扩展：`/loop` 命令（自定节奏、固定间隔、cron）、`loop_next` / `loop_status` 工具、循环状态与会话条目持久化、暂停与恢复规则、状态行；安装器对 `~/.pi/agent/extensions/pi-loop` 的注册、`--check` 与 `--uninstall`。自建而非采用第三方包，取舍与状态模型见 repo://docs/pi-loop/technical-design.md | 不拥有模型对循环内容的判断、跨会话或后台守护调度、停机期间错过的轮次；不覆盖 print/rpc/json 模式与子 agent 会话的调度 | SKILL.md + lib/index.js（pi 扩展入口） + scripts/install.js + tests/ | Node.js；pi 扩展 API 与宿主提供的 typebox | `node --test skills/pi-loop/tests/*.test.js`；pi 1.4.0 TUI 端到端记录见 repo://docs/pi-loop/technical-design.md 第 7 节 |
| skills/delivery-cycle | 周期规划、维护与正式交付判断的唯一 owner：原生未来周期准备、目标与 Issue 排期；脚本维护本周集合、持久剔除／恢复及按正式交付结转 | 不拥有 Linear 配置和工作流事实、Spec 验收或 main 合入事实；不拥有开发派发、M2 hooks 与 M3 周报 | SKILL.md；references/plan-next-cycle.md（原生未来规划）；scripts/run.js（本周 CLI）；scripts/delivery-cycle.js（assessFormalDelivery、maintainCurrentWeek） | 原生规划：官方 Linear MCP，缺配置／命名能力时使用已登录界面；本周脚本：Node.js、linear-mcp.js（默认，经 mcporter 复用 OAuth）、可选 linear-graphql.js 与 evidence.js Adapter | references/verification.md（规划与入口分流）；`node --test skills/delivery-cycle/tests/*.test.js`（本周脚本）；提前排期不替代真实运行验收 |
| skills/formal-verify-delivery-cycle | delivery-cycle 维护入口时序／重试性质的有界穷举检查：R8 不写回旧周、R9 先读后写不盲重放、verified 必有回读、partial 不冒充 synchronized、R11 重跑零写入；记录覆盖函数与 sync commit | 不拥有 delivery-cycle 规则、产品修复或真实 Linear 验收（DD-545）；不是无界证明 | SKILL.md + scripts/verify.js + scripts/world.js + scripts/mutants.js + references/coverage.md；项目入口 .agents/skills/formal-verify-delivery-cycle 为指向本目录的 symlink | Node.js；skills/delivery-cycle 的 maintainCurrentWeek 与 tests/fake-adapters.js | `node skills/formal-verify-delivery-cycle/scripts/verify.js`；`node skills/formal-verify-delivery-cycle/scripts/mutants.js` |
| skills/ui | 唯一常驻 UI/UX 渐进式披露入口（Deep Module，取代退役的 `atelier` 与上游 `ask-emil`）：按 Explore / Build / Break&Review / Upkeep / Learn 五分支路由，仅在 UI 任务时按需读取内部 1–2 个快照（`upstream/emilkowalski/` 共 21 个锁定快照 + `upstream/external/` 共 9 个折叠的静态/测试 Skill）或非 Web 平台切片；维护三条本仓不变量（上游目录只读、原型走仓外 `prototype/UI.md` + `smyw` 锁、`DESIGN.md` 双半区与 `spec-preview` 兼容） | 不拥有 `DESIGN.md` 三个 As-Built 托管节的刷新与零悬空校验（归 `spec-preview`）、不拥有原型仓外落盘与 `RUN/LOGIC` 分支（归 `prototype`）、不拥有同源代理与 `sha256` 锁（归 `smyw`）、不修改 `upstream/` 只读快照 | [SKILL.md](../../skills/ui/SKILL.md) + references/（`design-md-template.md`、`platforms/{ios,android,desktop}.md`）+ upstream/emilkowalski/（21 个，经 `targetPath` 管理）+ upstream/external/（9 个：`better-*`、`frontend-design`、`webapp-testing`） | `sync-upstream-skills`、`spec-preview`、`prototype`、`smyw` | `node scripts/check-skills.js`、`node --test test/sync-upstream-skills.test.js` |
| skills/spec-preview | Spec 预览校验、DESIGN.md 初始化/合入后刷新与零悬空引用校验、plan-vN + spec-draft-vN 双归档与双锁、只读确认门复盘语料提取（`corpus`）、改动项提取、对比方案、变更预览、按附件重建对比目录 | 不拥有 smyw 实时反代预览或对话桥、Spec 发布、拆票、合入或附件核验与缓存清理 | [SKILL.md](../../skills/spec-preview/SKILL.md) + spec-preview.mjs（含 `init-design`、`refresh-design`、`corpus`、`changes`、`restore`）+ design-baseline.mjs + lib/change-items.cjs（供 to-tickets、code-review 复用） | Node.js；smyw 链接依赖 | `node skills/spec-preview/tests/check-skeleton.mjs`、`node --test skills/spec-preview/tests/*.test.mjs` |
| skills/smyw | 实时反向代理预览、增量 Patch 与 Wireflow 机械校验、只读「Spec 合同」同屏投影、按版本批注、手动反馈与确认回执；生成预览方案时结合项目目标对齐 codebase-design 的 Module、Interface 与 Seam。网页内对话按需启用 | Spec 预览的锁定、归档和工作流路由归 spec-preview 及其调用方；不写回 `spec-draft.md` | [SKILL.md](../../skills/smyw/SKILL.md) + scripts/serve.mjs + scripts/lib.mjs + scripts/bridge.mjs | codebase-design；本仓自有分叉。安装器链接 `skills/smyw`，上游出处见 [adapted-sources.md](../../skills/sync-upstream-skills/references/adapted-sources.md) | `node --test test/install-development-workflow.test.js`、`node --test skills/smyw/tests/wireflow-spec.test.mjs`、`node skills/smyw/tests/live.mjs` |
| skills/research | 面向一手信源的只读调研与会话内引用输出；禁止向代码仓写入静态调研文档，仅允许通过 4 项准入门禁将去项目语境的 Evergreen Note 晋升至统一 Obsidian 知识库（不硬编码本机路径） | 不拥有代码仓内静态文档、项目决策记录或 Obsidian 底层写入工具实现 | SKILL.md | 宿主 Obsidian/wiki Skill（如 `wiki-ingest` / `obsidian-markdown`） | `node scripts/check-skills.js` + `node --test test/check-skills.test.js` |
| skills/grill-with-docs | 对照真实代码、测试、GLOSSARY 与远端 Spec 的逐项拷问对齐；保留 GLOSSARY/Termbase 更新，禁止新建独立 ADR 或静态调研文档，把 Design Rationale 路由到 Commit-Level Rationale 或 Linear Issue | 不拥有独立 ADR 目录、代码实现或远端写入授权 | SKILL.md | `grilling`、`domain-modeling`（仅术语纪律） | `node scripts/check-skills.js` + `node --test test/check-skills.test.js` |
| skills/ael | 新项目（greenfield）与老项目（brownfield）接入 `.ael/` 的自动化流程、语言与 CLI 能力分流、MMF 变更态 `.ael/changes/<mmf>.k` 结晶溶解闭环与上游版本升级重跑指南 | 不拥有上游 `@0xff-ai/ael` CLI 实现、Linear 排波或 UI 视觉审阅（归 `smyw`） | SKILL.md | `@0xff-ai/ael` CLI、`to-mmf`、`implement` | `node scripts/check-skills.js` + 真实业务仓 `ael check --no-daemon` |
| scripts/check-skills.js | Skill 与仓库静态门禁：name 等于目录名、有 description、相对链接可解析、自有 Skill 禁建第二份 README.md、禁止任何自有 Skill 引导写入 `docs/adr/` 或 `docs/research/`、禁止仓内存在已弃用的 `docs/adr/` 目录、非上游快照 AGENTS.md 必配同目录 `@AGENTS.md` 的 CLAUDE.md、根 AGENTS.md 的 `repo://` 指针不悬空、非豁免 Skill 术语与纯英文校验；上游快照的已知断链读来源清单 `knownBrokenLinks`，只报告 | 不拥有 Skill 内容或来源清单 | CLI，退出码 0/1 | node | `node --test test/check-skills.test.js` |
| scripts/link-skills.sh | 把 skills/ 链入四个宿主目录。保留 Claude 与 Codex 的 KitMesh v1 投影，拒绝其他同名普通目录和任务树运行 | 不更新 KitMesh 投影内容 | CLI | bash，遇到非软链冲突时用 Node.js 校验 | `bash -n` + `node --test test/link-skills.test.js`；工作树守卫由 `test/git-worktree.test.js` 覆盖 |
| scripts/install-development-workflow.sh | 链接本仓 Skill，并为独立第三方项目获取 clone 与建立链接依赖 | 不安装整套 Review Skill 套件、Agent CLI、Herdr 或 Second Opinion | CLI | bash、git、python3、独立第三方 Skill 仓库 | `bash -n` + 隔离 HOME 的 offline install/check |

依赖方向：

    agent 运行时 -> symlink -> skills/<name>/SKILL.md -> 契约脚本 / 上游快照
    agent 运行时 -> symlink -> 独立单-Skill 项目 clone

## 链路

端到端链路：

    编辑 skills/ -> git commit -> 其他会话经 symlink 即时可见
    新增 skill -> scripts/link-skills.sh -> agent 目录出现新 symlink
    完整开发链路 -> scripts/install-development-workflow.sh -> 本仓快照 + 独立项目 clone + agent 目录 symlink

第三方 skill 链路：

    套件仓库选取路径 -> sync-upstream-skills -> skills/<name> 上游快照 -> symlink -> agent 目录
    独立单-Skill 项目 clone -> symlink -> agent 目录

## 不变量

任何实现不能破坏的根约束：

- 根目录（`~/.agents/skills`、`~/.codex/skills`、`~/.claude/skills`、`~/.gemini/config/skills`）里指向本仓的条目必须是 symlink，不能是副本。
- 第三方套件只复制来源清单点名的单个 Skill，不安装整套套件。
- 每个上游快照必须匹配来源清单的 commit 与内容 hash；仓内漂移阻断自动更新。
- 独立单-Skill 项目保留上游 clone，经链接依赖接入。
- 每个 skill 只有一个 `SKILL.md` 作为公开合同；不建第二份说明文件。

## 更新触发

以下变化必须更新本文件：

- 新增或删除 skill、脚本。
- skill 公开入口、依赖方向或所有权变化。
- 链接机制、目标目录或外部系统变化。

可机械化的架构约束写成 Architectural Fitness Function（门禁/测试）；不可从代码反推的 Design Rationale 写入对应 commit 正文（Commit-Level Rationale），不再新建独立 `docs/adr/` 文件。

## 验证

- skill 内容：由调用它的 agent 会话验证，无独立 CI。
- 链接：`scripts/link-skills.sh` 运行后 `ls -la ~/.agents/skills` 可见 symlink。
- 开发链路安装：使用隔离 HOME 与现有依赖 checkout 运行 `scripts/install-development-workflow.sh --offline`，再运行 `--check`。
- 上游快照：运行 `node skills/sync-upstream-skills/scripts/sync-upstream-skills.js --check`。
- 契约脚本：postmortem-contract.js 的单元测试当前未迁入本仓，状态为 Unknown；补测试后更新本行。

## PROTOCOL

根合同（本文件「当前事实」「链路」「不变量」）变化时同步：

- repo://GLOSSARY.md（统一语言）。
- 根 repo://AGENTS.md（指针与触发）。
- 命中 skill 的 SKILL.md（L2）。
- 架构与边界约束下沉为门禁/测试，不可从代码反推的 Design Rationale 随变更写入 commit 正文。
