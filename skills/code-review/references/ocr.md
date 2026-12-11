# OCR 专项审查

与 Standards / Spec 两轴同一轮执行。范围参数同主流程第 1 步：分支或 fixed point 用 `--from <fixed-point>`，单个提交用 `--commit <sha>`，WIP 不带范围参数。

1. **覆盖清单（不调模型）**：diff 含应用代码（OCR 有规则的语言，Markdown 不算）即运行：
   - `ocr delegate preview --format json <范围>`
   - 对返回的 `reviewable_files` 运行 `ocr delegate rule --format json <范围> <paths>`
   - 两轴子代理都接收 `reviewable_files`（每个文件必须给结论或跳过理由）；规则组交给 Standards 子代理作额外检查点；`excluded_files` 仍按 diff 审。
2. **native 审查（高成本，约 5 分钟 / 上百万 token）**：仅在用户明确点名时运行，调用方不得自行开启。点名后 Standards 轴必跑以核实结果：
   - 运行 `node <本 Skill>/scripts/ocr-native.js <范围> --output <临时文件>`（使用 delivery-pipeline Review 矩阵 `whole-change.standards` 主选模型）。
   - OCR comment 不是 finding：能按主流程给出可跑反例的，按严重度定级并标来源 `ocr`；给不出的降为 P2 或写 Unknown。

异常与报告：`ocr` 未安装写 `OCR: skipped` 及理由；脚本返回 `failed` 写 `OCR: failed` 及原因，不换候补模型重跑；两种情况均不改两轴 verdict。运行过时在摘要末行输出 `OCR: ran|skipped|failed`、模型、`ocrVersion` 与 comment 数。
