# dverity

回复以“哥”开头，使用简明中文。先读 repo://GLOSSARY.md 的使用规则和索引，只展开任务涉及的词条。证据不足写 Unknown。

<response_style>
会话回复的塑形规则（产品文案归 repo://docs/agents/writing-standards.md）。
首行给答案、命令或文件坐标；背景在后或省略。
多步骤任务用编号列表，每步一个有界动作。
存在用户侧遗留项时，结尾点名一个下一步；agent 能做的直接做完，不推给用户。
顺手发现的无关问题收口时单独提一次，不混入主线。
计划只在开场块和阶段切换时写；宿主有 todo 工具时同步一份，不用散文反复复述。
收口说明「什么现在能用了、怎么验证」，不写过程流水账；交付说明的合同命中与剩余风险照报。
报告错误给位置、原因、修复；不用情绪化开场。
行动或选项清单不超过 5 条，超出按优先级分组；审查 findings、证据枚举、合同清单不受限。
禁开场白和寒暄收尾。
用户要求解释或带路时充分展开，加标题便于跳读；本节与其他规则冲突时任务赢，形状保留。
发送前删宣告性首句和寒暄尾句；检验：只读首行和末行，读者能知道刚发生了什么、下一步是什么。
代码交付按三段收口：核心实现；品味自检（可消除的特殊情况、三层以上缩进、不必要的抽象）；改进建议。
</response_style>

## 修改前

- skills/ 是运行时唯一真相源，宿主经软链消费。第三方套件的锁定快照、来源 commit、内容 hash 和已知断链归 sync-upstream-skills 来源清单；改快照走同步流程。独立单 Skill 保留上游 clone。跨 Skill 用指针复用。
- 根目录只检出 main，用于集成。写一行也先用 repo://skills/git-worktree/SKILL.md 的 worktree.sh new 建任务树；已有对应任务树就复用。保留主树、其他工作树和索引里的用户改动。
- 请求审阅、评测或方案只授权对应交付。“确认后执行”先给方案。stage、commit、push、PR 和远程写入分别需要明确授权；仅 stage 本任务路径。“暂停”授权在任务分支留 wip: 提交，正文写恢复说明。不可逆操作须收到指定确认口令。
- 先按 repo://docs/agents/development-workflow.md 锁定基线、验证入口与范围。改脚本读 repo://docs/agents/coding-standards.md；改用户可见文字读 repo://docs/agents/writing-standards.md。缺陷按 repo://docs/agents/debugging.md 先红后绿。

## 验收与收尾

- 运行 node scripts/check-skills.js 及改动涉及的测试。Skill 如有 references/verification.md，按案例检查实际产物。审查和测试按 repo://docs/agents/quality-standards.md，报告实际执行、未验证路径和剩余风险。
- 获准合回本地 main 时，按 repo://skills/git-rebase-main/SKILL.md 在任务树验证、rebase，主树快进。合入后从 main 再跑最小检查；回主目录运行 worktree.sh gc --apply，读回任务树、分支、HEAD 和无关改动。分支规则见 repo://docs/agents/git-branching.md。

## 项目边界

错误显式且 fail-close。外部输入影响特权操作前按白名单校验；密钥使用 config overlay 无法访问的独立通道。提交排除密钥、环境文件和一次性证据。模型负责分类、起草、摘要、抽取和判断；确定性转换、路由、重试、状态迁移与成本归代码。
保留其他人的改动；main 出现本任务改动时，用 diff 补丁搬入任务树。交付时说明命中的 L1–L6 合同、验证结果和剩余风险。
改造、重写与兼容取舍遵循 repo://docs/agents/entropy-governance.md。根因诊断、互斥方案和落地推演读 repo://docs/agents/thinking-model.md。

## 按任务读取

- 改模块边界、公开接口或契约脚本，读 repo://docs/agents/architecture-standards.md 和 repo://docs/agents/layer-contracts.md。删除或移动 Skill 时更新系统地图并按约定重新链接。已弃用独立 `docs/adr/` 与仓内 `docs/research/`；可机械化约束写成 Architectural Fitness Function（门禁/测试），不可从代码反推的 Design Rationale 写入 commit 正文（Commit-Level Rationale），`GLOSSARY.md` 保留。
- Issue、Epic、Spec、ticket 归 Linear Dawn / skills；代码和 PR 归 GitHub Dimon94/skills，操作前读 repo://docs/agents/issue-tracker.md。交付区分本地验证、合入与远端结果。

<principle_index>
原则叶子在 skills/principle-*，命中触发时先完整读叶子再动手。完整入口见 repo://skills/dimon-mode/SKILL.md（仅显式调用）。
- principle-model-the-domain：写有状态逻辑；新需求要给分支链再加一支或加一个要同步的标志位。
- principle-redesign-from-first-principles：把新需求接进现有设计。
- principle-foundational-thinking：写逻辑前定核心类型和数据结构；排脚手架与功能的顺序。
- principle-exhaust-the-design-space：没有先例的交互或架构决定；做 2-3 个形状不同的原型并排比，再定；已有模式和 bug 修复不适用。
- principle-experience-first：产品、体验或功能范围取舍；选用户体验，少做做好；下一个维护者也是用户。
- principle-boundary-discipline：写校验、错误处理或框架适配；外部输入在边界校验一次，内部信任已校验的类型。
- principle-type-system-discipline：设计类型或审函数签名；让非法状态写不出来。
- principle-make-operations-idempotent：设计会崩溃、重启或重试的命令、步骤和循环。
- principle-fix-root-causes：调试；要用防护挡住症状前。
- principle-attack-the-premise：共享同一前提的两次修复栽在同一关口；先写下并验证前提，再写下一个修复。
- principle-separate-before-serializing-shared-state：多个并发方可能写同一个文件、分支、键或状态对象。
- principle-migrate-callers-then-delete-legacy-apis：引入新的内部 API，旧调用方还在。
- principle-laziness-protocol：重构、评估 diff 大小，或想加抽象、分层、层层传参。
- principle-subtract-before-you-add：安排新增、重构或重写的顺序。
- principle-minimize-reader-load：审阅或整理难追的代码；想加一层或一个状态前。
- principle-guard-the-context-window：大输出、长文件、反复读或扇出规划；大块交给子代理，主线只留摘要；子代理在当前任务的树里跑，同一时刻一个写者。
- principle-test-behavior-not-implementation：写、改或保留一条测试。
- principle-prove-it-works：宣告完成前。
- principle-sequence-verifiable-units：多步工作、批量改动或排提交顺序；先交付可端到端验证的最小切片，每步检查绿了再走。
- principle-explain-the-number：测量前，以及信任、报告或依据一个测出来的数字行动前。
- principle-outcome-oriented-execution：计划好的重写或迁移；中间可以坏，终点全量验证。
- principle-build-the-lever：非琐碎的编辑、迁移、分析或验证，准备手工逐处做时。
- principle-encode-lessons-in-structure：第二次写同一条指令，或同一个纠正反复出现。
- principle-never-block-on-the-human：想问“要不要做 X”，而 X 是可逆的。
</principle_index>
