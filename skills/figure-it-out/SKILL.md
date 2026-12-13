---
name: figure-it-out
description: "当任务不命中任何现成窄剧本时（大型迁移、跨模块复杂改造、或人离开后待审计的长程任务），先设计可审计的分阶段剧本、按假设循环推进并用 decisions.tsv 留痕。用于 /figure-it-out。"
disable-model-invocation: true
---

# Figure It Out（无现成剧本时的元编排）

当任务不匹配任何现成剧本时，先设计一份本次专属剧本。写代码前的第一个交付物是工作流本身：按风险缩放严格度、按科学假设循环推进，并留下人类离开后一眼可审计的**决策账本**（`decisions.tsv`）。

## Phase A: Frame（先锚定再开工）
未说清以下三项前不开工：
- **可证伪完成谓词**（`Done Means`，按 `principle-prove-it-works`）。
- **量化范围与已知阻塞**：大致单元数、工作量与探出的前置阻塞。
- **严格度等级（偏高估计）**：单向门（Type 1）与高爆炸半径配强门禁；可逆低风险步骤少仪式。严格度靠门禁与产物，不靠“更仔细”。

长程任务在投入前交一次 Frame 检查点；可逆工作按 `principle-never-block-on-the-human` 直接推进。

## Phase B: 设计工作流
按 `principle-foundational-thinking` 与 `principle-sequence-verifiable-units` 拆成可独立验证的原子单元，风险最高的未知排最前，先搭验证夹具与基线（`parent vs head`），再做功能：
- 单向门架构决定跑 `architect`（有重大分歧再跑 `arena`）；已有清晰形状的机械任务不滥用。
- 仅跨真实 Seam 并行扇出，每个写者独立工作树（`principle-separate-before-serializing-shared-state`）。
- 把设计好的阶段清单写入待办，每落地一步立即追加一行 `decisions.tsv`。

## Phase C: 假设循环执行
每个单元是一次受控实验：陈述假设 → 做最小改动 → 在真产物上对照完成谓词实测 → 推进就保留、没推进就回退。
- 只信真产物，不信自述；若通过得过于轻易，先怀疑观测手段。
- 委派工作配独立裁判（`VERIFIED` / `NOT VERIFIED` / `INCONCLUSIVE`，`INCONCLUSIVE` 不算通过）。

## Phase D: 决策账本与晨间审计
每步调用 `node skills/t3code-autopilot/scripts/decisions.js append --file <decisions.tsv> ...` 追加一行；收口运行 `decisions.js attention` 提炼 `Attention.md`，并可直挂 `smyw <dir> --adapter audit` 供人类点选批注回流。

## Phase E: 整体验真与沉淀
在真实产品（不只在测试夹具）上核验 Phase A 完成谓词；反复出现的纠正按 `principle-encode-lessons-in-structure` 固化为脚本或门禁。

## 输出
本次设计的剧本、严格度与理由、`decisions.tsv` 与 `Attention.md` 路径、对照完成谓词的实测结果及剩余未决项。
