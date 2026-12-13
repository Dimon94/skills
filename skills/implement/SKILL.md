---
name: implement
description: 按派发合同实施一片并回交检查证据，或按完整 Spec、MMF、计划和用户需求实施并在集成提交上完成整体验收。
disable-model-invocation: true
---

# Implement

收到 `Brief` 走「执行一片」。收到 Spec、MMF、普通计划或单独的完整需求走「整体验收」。小改动以用户的请求为 spec。字段和 JSON 调用方式见[交接合同](../to-tickets/references/delivery-contract.md)。

## 执行一片

1. 核对当前工作树起点与 `base`，读取 `read_first` 和项目约定。复述本片的场景、`goal`、`expected` 和排除项。缺先例、范围或业务决定时，带原票号、片标识和缺口回交技术负责人。
2. 调用 `bdd` 选择可证明本片结果的公开入口。已有检查能拒绝对应错误时直接复用。缺陷在同一输入和入口先复现再修复。需要新检查时，写明它能拒绝哪一种既有证据拒绝不了的错误。仅修改 `writable` 所列文件和目录内的文件，运行合同的 `check` 和明确归本片的风险检查。范围不足时记录缺口。
3. 按授权提交获准文件。切片内只跑**确定性门禁（零 LLM 审查）**：在干净的交付提交上实际运行 `check`、脚本 E2E、lint 与必需检查，从输出读回约定结果，对照独立预期。每完成一个切片，用 `node <t3code-autopilot>/scripts/decisions.js append --file <decisions.tsv> --slice <slice_id> --decision "<摘要>" --status <pass|warn|block|fail|unknown> --reason "<理由>" --evidence "<证据路径>"` 追加 1 行决策账本记录。将实际命令、SHA、观察值和成功与否写入 `record.run`。每个未完成项按[交接合同](../to-tickets/references/delivery-contract.md#执行产物a03)的 `Gap` 结构写入 `record.gaps` 数组，填写 `kind` 和 `rerun`，没有复验命令时填 `[]`。在目标仓库根向 `node <本 Skill>/scripts/implement.js` 输入 `{input: brief, record}`，把输出的 `SliceEvidence` 交回技术负责人并结束本片。没有提交时保留缺口。全量门禁与 1 轮作者/裁判分离的独立验真由 MMF 收口统一执行。

## 整体验收

直接实施时从第 1 步开始。已派发时从开工前冻结的计划恢复原场景和完整合同清单，逐片收齐回执，集成后进入第 3 步。一个场景可以验收多片共同实现的结果。

上下文吃紧时，已有用户委派授权可将大块读取交给子代理，按 `principle-guard-the-context-window` 收摘要。需要交接时，列出任务分支、当前 SHA、改动、已验证项、缺口和恢复后的第一个动作。用户已授权 WIP 提交时按 `git-worktree` 第 3、4 节把恢复说明写入提交正文；缺提交授权时直接交回恢复说明。

## 1. 读入验收

开始时记下当前提交的 SHA，作为第 6 步审查的 fixed point。

用户给了票号时，从 issue tracker 读取该票及其 Spec（有则一并读），先说出票标题；票号有歧义就问。

从 spec 逐条拆验收：每个“必须”和“不得”都有一条。每条验收要带独立预期：输入或动作、期望结果、来源（判断依据见 `bdd`）。spec 或计划里缺的，从原文补；指不出来源的，停下来问用户。编排派发（packet 带 Lane ID）时不问用户：把缺来源的验收写进工件，以 `LANE_DONE <lane> BLOCKED needs-decision:acceptance-source; <工件路径>` 结束。

spec 用代码写了 Interface 时，每条 `Ensures:` 也是一条验收，实现的签名与它一致。需要偏离时，把偏离和理由写进交付说明。

按改动命中的情况，再列失败方式，它们也是验收：

- **异步写**：等待期间换身份或离开、迟到响应、取消、重入。
- **持久写**：部分失败、重启恢复、旧版本数据。
- **状态跨步骤，或有重试、取消、不可逆副作用**：对照 spec 的 Business Flow 状态图；没有就画一张，放进交付说明，让用户判断是否符合意图。

按[交接合同](../to-tickets/references/delivery-contract.md#冻结与交回)冻结全部原场景、判据源 blob 和派发清单或免拆票决定。逐项批准从原场景的 Seam 断言全部结果的命令和超时。只给能在导出副本安全重跑的命令标 `local`。外部操作标 `external`，单独批准只读回查命令。技术负责人保管这份计划，执行片只交回本片证据。

完成条件：fixed point 的 SHA 已记下；spec 的每个“必须”和“不得”都有验收；每条验收都有独立预期，或已经交给用户确认；命中的失败方式已列出。

## 2. 按切片实现

动手前先做减法：按运行时目录完整读取 `principle-subtract-before-you-add/SKILL.md` 和 `principle-laziness-protocol/SKILL.md`，列出本次范围内可删的现有复杂度（死代码、spec 没要求的校验、空壳引用），先删再加。

切片前按 dimon-mode `SKILL.md` 的「吞吐检查点」在 todo 里写 4 项，按它决定串行、并行与委派。

按可观察结果推进，每片调用 `bdd`，复用能区分正确和错误结果的检查。技术负责人需要委派时调用 `delegate-ticket`，交出基线和本片设计，收齐证据再集成。常跑类型检查和单个测试文件。

票面有 `Preview:` 且本片是页面切片时，按运行时目录读取 `build-design/SKILL.md`，以 `Preview:` 指向的 smyw 锁定版为唯一设计来源实现：设计值映射到项目已有 token 与组件，只做锁定版画出的状态，未接后端的部分留成 props。

这一片不是一眼能看完的几处编辑时（批量修改、迁移、分析、验证），按运行时目录完整读取 `principle-build-the-lever/SKILL.md`，先写能重跑的脚本、codemod 或生成器，用它完成或证明这片工作。

完成条件：每条验收都按 `bdd` 选定检查或说明缺项，留下运行记录或不写测试的理由；已删项列出，没有可删项时写“无”并列出检查过的范围。

## 3. 真实运行

验证按层叠加：类型、lint 与 API 设计先排除一类错误，测试和真实运行证明行为，形式验证只给真正需要的部分。

1. **入口清单**：列出本次改动的 Interface 的全部调用方和公开入口，逐个确认接上了新合同，过期的断言和文档同步修改。
2. **E2E**：按入口清单和项目的场景注册表选相关场景，判断不清时用 `blast-radius`。大重构跑全部能跑的场景。被 skip 或因前置缺失未执行的场景不算通过，列为缺口。
3. **形式验证**：改动触及项目 `formal-verify-<area>` 覆盖记录里的文件或函数时，必须运行。模型检查报告的路径要在真实代码上复现，复现不了先怀疑模型。它只证明实现符合模型里的规则，规则是否符合意图由用户判断。编排派发时，改动命中 `coverage.json` 的 `covers` 即成为必需检查，由编排器在送审门禁按当前 head 的已提交内容亲自执行；覆盖代码与 `fingerprint` 不符、验证仍成立时，用 `t3code-autopilot/scripts/required-checks.js fingerprint --skill <名字>` 更新指纹；验证本身（Skill 目录或 `harness`）需要改时，交人在目标分支单独提交，lane 再 rebase 到含该提交的目标分支。审查发现的输入不在判定表内（表外发现）时，回 Spec 补维度或取值再重跑穷举，不逐个修输入；发现是步骤先后或交错问题时，回 Spec 改 TLA+ 模型，请用户重跑 `/statechart`，再把新违规路径按步在真实代码上回放成测试。核心链路上有测试难以穷举的承诺（并发、重试、幂等、状态机、资金、去重）且没有覆盖时，在交付说明里提议 `create-formal-verification-skill`，不在本次创建。
4. **全量测试与 CI**：结束前跑一次项目的完整测试命令，以及项目定义的 canonical CI 或检查命令。

完成条件：每项检查都有命令和结果，结果读自真产物（运行中的功能、实际值、diff）：按运行时目录完整读取 `principle-prove-it-works/SKILL.md`，编译通过、子代理自述、文件时间戳不单独算通过；入口清单已逐个确认；未跑的列出原因。

## 4. 对账

先做消融：按运行时目录完整读取 `principle-minimize-reader-load/SKILL.md`，逐项尝试移除或内联本次新增的层、抽象和状态，用第 3 步的同一组检查对比。检查仍通过、且读者负担不增，就保留简化；否则恢复。无法验证的项保留并标为 Unknown。报告每项的去留和依据。

再逐条核对：每条验收对应哪项检查、结果是什么。对不上的先补实现或检查；确实做不到的列为缺口，不改写验收去迁就实现。

票面有 `Preview:` 字段时，按改动项 id 逐项记录 `match`、`deviation`、`missing` 或 `extra` 与证据，口径见 [code-review 的 Spec 轴](../code-review/SKILL.md#4-spawn-the-sub-agents-in-parallel)。整体验收取各票 `Preview:` 的并集，覆盖锁定版全部改动项。页面改动按 `build-design` 的比对步骤，逐宽度逐元素对照锁定版，输出元素、预期、实现、状态对比表，四类结论由表得出，附运行中应用的截图，流程与后端改动附代码坐标。页面无法运行时，把该项及截图缺口记为 Unknown。对不上的项先修，修不了按 Spec 缺口交回。

完成条件：每条验收都有检查与结果，或列为缺口。有 `Preview:` 时，每个改动项都有结论和证据。Unknown 项按缺口交回。

## 5. 提交

审查前，按授权用 `git-commit` 把工作提交到当前分支，让审查对着一个固定的提交。缺提交授权时，审查覆盖工作区的未提交改动，交付说明写明审查对象不是提交。

完成条件：工作已提交并记下 SHA，或已写明缺提交授权。

## 6. 独立验真与收口审查

验真单位是 MMF（`1 MMF = 1 MR`，取舍见 repo://docs/adr/0022-one-review-per-mmf.md 与 repo://docs/adr/0026-control-execution-plane-and-gates.md）。切片内零 LLM 审查；MMF 收口收敛为「必需检查 + 1 轮作者/裁判分离的独立验真者（真实环境 `parent vs head` 探索式验收 + P0/P1 缺陷把关，保留 ADR 0025 增量复审与连续 2 轮 `block` 停审）」。按本次范围选一条：

- **整个 MMF 已完成**：提交后调用 Skill `code-review` 执行 1 轮独立验真。fixed point 取 MMF 第一张票开工前的 SHA；本次就是整个 MMF 时取第 1 步记下的 SHA。spec 源是 MMF 的弹性 Spec（`Done Means` + BDD 场景）与各票验收清单，入口清单、`decisions.tsv` 与对账结果作为证据一并交给它。
- **只是 MMF 中的一张票或一个切片**：跳过本步（零 LLM 审查，靠切片内确定性门禁与 `decisions.tsv` 留痕）；MMF 最后一片完成时再做整体验真。
- **没有 spec 的独立小改动**：跳过本步，靠第 3 步的检查交付。
- **编排派发**（packet 带 Lane ID）：独立验真与晨间 `Attention` 提炼由编排器在 MMF 收口时调度，跳过本步。

只有一轮。审查后的修复作为新提交叠在上面，不改写已审提交。按严重度处理 finding：

- **P0/P1**：写出根因，先说清反例属于哪个等价类、缺的是哪个判定维度，修整个类而非这一个输入。Spec 有判定表时补行，没有时把该维度的取值写成表驱动测试；反例和同类取值一起变绿，再跑一次完整测试与 CI 命令。不开复审；编排派发时由编排器按增量复审核对。
- **Spec 缺口**：交用户收紧 spec 措辞，按收紧后的验收对账。编排派发时不交用户：把缺口与证据坐标写进工件，以 `LANE_DONE <lane> BLOCKED needs-decision:spec-gap; <工件路径>` 结束。
- **P2**：按项目约定查重。已有同类时引用链接或登记位置。用户已授权写入相应 tracker 或加固清单时登记新项。缺授权时，在报告列为待登记项，写清触发场景、影响、证据坐标与修复方向。
- **P3**：留在报告里，不处理。
- **反例修不绿**：停止，不提交成功结论。用 `postmortem` 记录已确认的失败教训，用 `retro` 提出环境改动建议；把两者的结果和未解决的问题交给用户。

完成条件：跳过本步时写明属于哪一条；审查过时，每条 P0/P1 的反例已变绿并留有命令与结果，每条 P2 都有 issue 链接、登记位置或待登记项，最后一次修复之后跑过完整测试与 CI 命令；或已经按上一条停止并交给用户。

## 7. 交回

交付说明写出验证命令与结果、复用既有检查的理由和剩余缺口。在最终干净提交上核对实际结果。集成提交发生变化时，重新绑定受影响的检查与 `code-review` 结论。

在第 1 步的计划中补入最终集成 SHA 和各片回执。填写门禁与 `code-review` 两轴实际回执，在目标仓库根向 `node <本 Skill>/scripts/implement.js` 输入 `{input: plan, record}`。脚本在集成提交的导出副本中实跑本地检查或只读回查。已有的 `record.observations` 只作比对声明。协议和复验样例见[交接合同](../to-tickets/references/delivery-contract.md#取证与裁决)。

交回 `MmfVerdict`，核对裁决及观察的 `head` 与 `planDigest`。退回时按 `gaps[].kind` 指出场景、预期、实际结果、关联片和复验命令。提交或计划变化后从同一入口重新核收。票或 MMF 已获验收且已合入目标分支、且具备 tracker 写权限时，同步更新该直接 Issue 状态并回读确认（存在外部上线验收门时保持待验收并说明）。
