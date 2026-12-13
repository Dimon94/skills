---
name: arena
description: "并行派发 N 个候选同题竞技，交叉盲评后选出基座并嫁接其余候选的最强设计。用于 /arena、复杂架构或实现分歧怕单次尝试锁死错误形状时。"
disable-model-invocation: true
---

# Arena（多候选同题竞技与嫁接）

在启动任何候选前，先在待办列表建 6 个阶段：`Frame`、`Fan out`、`Cross-judge`、`Pick`、`Graft`、`Verify`。

## Phase A: Frame（锁定合同与评分尺）
每个候选收到同一份提示词，提示词就是合同。
1. 明确每个候选必须产出的交付物形态。
2. 制定 3–6 条可打分的验收准则（rubric），供 Phase D 裁判使用；**准则不给候选看**。
3. **选模型与隔离输出**：按 [dimon-mode 的选模型](../dimon-mode/SKILL.md#选模型) 读取 `~/.config/delivery-pipeline/model-roles.json` 选择 2–3 个候选（优先跨 vendor/不同推理配置）；若某模型不可用则降级同族或保底 2 个并如实说明。按 `principle-separate-before-serializing-shared-state` 为每个候选分配独立输出位置（优先独立 worktree，否则 `/tmp/arena-<slug>/candidate-<n>/`）。

## Phase B: Fan out（并行派发）
单轮并行派发 N 个独立后台子代理，给每个候选相同任务、共享上下文坐标、各自输出目录，以及要求附带简短取舍说明（考虑过哪些替代、否决了什么）。某候选无产出时按 N-1 继续并记明 dropout。

## Phase C: Cross-judge（跨模型只读盲评）
候选全部结束后，派发 1 个与主线不同 vendor 的只读裁判，仅按路径标签（不暴露模型名）对着 Phase A 的准则逐项打分并推荐基座。无法跨 vendor 时显式说明跳过或降级。

## Phase D: Pick a base（选基座）
通读全部候选产物，逐条对照准则打分并与裁判结论比对（分歧意味着存在偏见或准则模糊，须先读双方理由再定）。优先选未来维护者最容易扩展且不破坏不变量的基座；打平时按 `principle-laziness-protocol` 选边界更干净、API 更小的方案。

## Phase E: Graft（手工嫁接）
复查落选候选，每个最多抽取 1–2 处明显更优的机制，按 `principle-redesign-from-first-principles` 手工融入基座，保持单一心智模型，不机械拼接。若候选高度收敛直接采用共识形状；若极度发散说明 Phase A 欠约束，重定 Frame 再跑，不搞折中平均。

## Phase F: Verify（真产物验证）
按 `principle-prove-it-works` 对综合产物执行真实运行验证。若验出新问题，回看是 Frame 漏约束还是漏嫁接，补齐不掩盖。

## 输出
一份综合产物，附简短合成说明：选定基座与理由、盲评结论、每处嫁接及来源候选、否决项与理由、收敛/缺席情况及真实运行验证结果。
