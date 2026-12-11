# ADR 前置拒绝闸门

写或提案任何 `docs/adr/` 之前先过以下 4 条；任一条不满足即跳过，不立 ADR。

1. **机械化优先（Harness Engineering）**：凡用来约束代码或流程行为的规则，一律禁写 ADR，改落 linter、类型、测试或 `tools/check-*`（Computational Feedback Sensor）。
2. **3 条全满足才准立 ADR（缺一即跳过）**：
   - 难回退，或涉及跨模块边界、外部合同、许可证与安全合规；
   - 存在真实被否决的替代方案，且仅读代码和 `git log` 无法还原「为什么不选它」；
   - 写清推翻前提（Reversal Trigger：什么条件变化时需要新 ADR supersede）。
3. **禁入 ADR 的 4 类垃圾**：单票实现规格（字段/格式/命令细节）、复述现有代码或目录状态、可逆局部重构、复盘流水账（`retro` 默认落门禁/测试或 Skill 修订，不把 `docs/adr/` 当常规落点）。
4. **写入前门禁**：新建或更新 ADR 必写合法 `Status: proposed | accepted | superseded (by ADR NNNN) | rejected`，严禁 4 位编号重号；废弃旧决定必回写旧 ADR 的 `superseded (by ADR NNNN)`。
