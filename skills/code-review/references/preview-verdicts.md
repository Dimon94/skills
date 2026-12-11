# 锁定预览改动项核对（ItemVerdict）

仅当原 Spec 的 Dependencies 节含 `Preview: v<N> sha256:<hex>` 锁定行时执行，取代常规 Spec 自由文本输出：

1. **提取改动项**：调用方在目标项目根目录运行 `node <spec-preview Skill 目录>/spec-preview.mjs changes <repo> <issue> <version> <sha256>`，把 [changes](../../spec-preview/spec-preview.mjs) 返回的锁定版改动项清单交给 Spec 子代理。
2. **子代理输出**：只返回 `ItemVerdict[]`，逐项填写 `id`、`verdict`（`match` | `deviation` | `missing` | `extra`）与 `evidence`（页面改动填运行中应用截图 `evidence.screenshot`，流程与后端改动填代码坐标 `evidence.code`）。计划外可观察改动记为 `extra:<短名>`。对 `deviation`、`missing`、`extra`，用改动项 id、预览描述与实际截图或输出组成 P1 反例。
3. **脚本聚合**：运行 `node <本 Skill>/scripts/item-verdicts.js <锁定版 plan-vN.json> <verdicts.json>`，将返回的 `verdict` 与 `findings` 写入 Spec 轴报告，并把 `verdicts` 原样交给 [spec-preview compare](../../spec-preview/spec-preview.mjs) 展示。
   - 退出码 2 按审查未完成处理，修正输入后重跑同一轮。
   - 用户在对比页或对话中明确接受某项时，将原话填入该项 `accepted` 后重跑；其余未接受的 `deviation`、`missing`、`extra` 仍为 P1。
