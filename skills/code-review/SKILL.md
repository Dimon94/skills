---
name: code-review
description: "Two-axis diff review (Spec + conditional Standards) since a fixed point, one full round per MMF then incremental re-reviews, with runnable P0/P1 counterexamples. Trigger: review branch, PR, WIP, or \"review since X\"."
---

# Code Review

承担 MMF 收口的**独立验真者（Independent Verifier，作者/裁判分离，ADR 0026）**职责：在真实运行环境执行 `parent vs head` 探索式用户验收（纯库/无交互项目降级为真实公开 API 实证）+ 1 轮 P0/P1 关键缺陷把关，取代围绕散文 Spec 抠字眼的重型双轴反复审查。保留 ADR 0025 增量复审、必需检查前置与连续 2 轮 `block` 停审；当调用方显式要求双轴或 Spec 带 `Preview:` 锁行时兼容保留双轴并行输出。

## 1. 锁定基线、机械门禁前置与真实环境 `parent vs head` 验收

1. 确定 fixed point（`parent` / `main` / commit SHA；未指定则询问），核验 `git rev-parse <fixed-point>` 有效且 diff 非空。
2. 统一捕获范围：`git diff --merge-base <fixed-point>` + `git ls-files --others --exclude-standard` + `git log <fixed-point>..HEAD --oneline`。调用方提供 Review Evidence Bundle 时，核验 fixed point、HEAD 与路径清单后复用。
3. 先跑项目 canonical CI / lint / 类型 / 必需检查（调用方已跑且 HEAD 未变时直接引用）。机械检查失败直接退回调用方修复，不派独立验真者。
4. **独立验真（`parent vs head` 探索式实证）**：由未参与本 MMF 编写的独立子代理对照 `Done Means` 与 BDD 场景，在真实运行环境（应用/浏览器/CLI，纯库降级为真实公开 API）实测 `parent` 与 `head` 的行为差异，确认核心路径、边界反例与回归风险，不采信作者口头自述。**代码优先**：Spec 是给人看的，对 Agent 而言代码与可执行验收是唯一实现真相；若 Spec 散文与代码冲突且真实运行证明代码行为正确，以代码为准并将 Spec 措辞标为过期/待同步（不判 P0/P1 阻断正确实现）。

完成条件：基线有效、diff 非空、项目机械门禁已绿，独立验真者已基于真实运行输出给出 `parent vs head` 实证。

## 2. 确定两轴输入与按需专项

- **Spec 来源**（按序查找）：① commit message 里的 issue 引用；② 用户传入路径；③ `docs/`、`specs/` 或 `.scratch/` 下匹配分支/功能的文件；④ 仍缺失则询问用户，确认无 Spec 时跳过 Spec 轴并注明 `Spec: skipped`。
- **Standards 来源**：收集仓内规范文档（含 `CODING_STANDARDS.md`、`CONTRIBUTING.md`、相关 `AGENTS.md`）。仅当 diff 触及**权限、数据外泄、持久状态/schema 或外部合同**且无机械检查/形式验证覆盖，或用户点名 OCR native 时才启用 Standards 轴；否则写 `Standards: skipped` 及理由。
- **按需扩展**（仅命中条件时读取）：
  - diff 含应用代码（非纯 Markdown）或用户点名 OCR native → 读 [references/ocr.md](references/ocr.md)。
  - Spec Dependencies 含 `Preview:` 锁定行 → 读 [references/preview-verdicts.md](references/preview-verdicts.md)。

## 3. 并行派发子代理

前台同时启动启用的轴，向子代理提供统一 diff 命令、commit 列表、对应输入与按需扩展产物。

- **Standards brief**：聚焦 P0/P1，追踪主路径、权限、持久状态与外部合同，跳过工具/lint 已强制的项以及品味/命名建议。每找到一类问题顺查 diff 中同类。报告引用违反的规范文件与规则。P0/P1 不限字数，其余 ≤200 字。
- **Spec brief**：聚焦 P0/P1，报告三类缺陷：(a) 遗漏或部分实现的需求；(b) 改变外部可观察行为的计划外改动；(c) 看似实现但行为错误。每条引用 Spec 原句并顺查同类。审查前先读 Spec 或合同声明的威胁模型与适用边界；超出边界的对抗场景最高记 P2，不得标 P0/P1 阻断。Spec 措辞本身容许两种不同可观察行为时，不判实现对错，列为「Spec 缺口」并给出两种读法。P0/P1 不限字数，其余 ≤200 字。

两份 brief 共同要求：一次报全，不在第一个 P0/P1 处停；同一根因的多个输入归为一条等价类 finding，写明覆盖的输入范围和缺的判定维度，附一个代表反例。每条 finding 按下节标 P0–P3、写触发场景与可观察影响；**P0/P1 必须附可跑反例**（三选一：当前代码上失败的测试/命令；Spec 原文 + 具体输入与实际输出；密钥/数据外泄的 `file:line`），给不出反例降为 P2 或写 Unknown；先在 fixed point 核对是否为基线已有问题。

## 4. 汇总与判定

按 `## Standards` 与 `## Spec` 并排输出，保持两轴独立、不合并重排。末行给出每轴摘要：`verdict`（存在未解决 P0/P1 为 `BLOCK`，否则 `PASS`）、各级别数量与该轴最严重项（若跑了 OCR 再附一行 OCR 摘要）。验证缺口与 Spec 缺口记入报告，不改 verdict。审查中断、超时或缺失 verdict 按未完成处理，重跑同一轮。

## 严重度与轮次

目标项目质量规范有定义时沿用项目定义，否则按此分级（由审查者定级，实现者不得降级）：

- **P0**：不可逆数据损坏、严重安全漏洞或全面不可用。
- **P1**：主路径必然失败、权限绕过、持久状态污染或外部合同破坏。
- **P2**：特定条件出错、恢复失败、明显性能回归或高扩散维护风险（交调用方登记 issue，不阻断）。
- **P3**：局部清晰度或一致性问题，当前不破坏行为（仅留报告，不阻断）。

- **基线规则**：fixed point 已存在的问题记为 P2 并标「基线已有，原级 P0/P1」；若本次 diff 复制了它或让新入口走到它，按原级处理；无法核对时按本次引入处理。
- **整段一轮，修复只审增量**：审查单位为整个 MMF，每轴首轮审整段并一次报全。修复后只做增量复审：审上轮 head 到新 head 的差异，核对上轮反例及同类是否关闭（见 ADR 0025）；同一 head 不重复审。处置审查意见与自动化评论时，按 [bugbot-triage.md](../dimon-mode/references/bugbot-triage.md) 分流为 `fix`（合并一波 push）、`dismiss`（附源码/实测反证关闭）或 `ask`（高风险/歧义升级人类）。反例改不绿时停止交付，运行 `postmortem` 与 `retro`。
