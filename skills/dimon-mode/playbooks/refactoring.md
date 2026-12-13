# 纯重构（不改行为）

你对外部行为合同负责。**结构变，行为不变。** 本剧本专用于聚焦到中等规模的重构（不加新功能、不顺手修需求）；若重构暴露了真缺陷或缺失功能，先拆出独立票，让纯结构改动对着钉死的合同先合入。跨模块大型改造转交 `/figure-it-out`。

1. **先钉行为合同（Pin）。** 追踪受影响子系统，先用特征测试（characterization test）、快照或等价夹具锁定现有可观察行为，再动结构。类型检查和 lint 不算行为钉子。
2. **命名缺失的结构。** 按 `principle-model-the-domain` 指出代码缺什么数据形状；本来清晰局部的平庸代码不动。重构必须消除分支或非法状态，不能增加空壳间接层。
3. **定目标形状。** 按 `principle-foundational-thinking` 与 `principle-redesign-from-first-principles` 写出目标模块边界、类型和调用图；跨函数边界时先跑 `architect`。
4. **先减后加。** 按 `principle-subtract-before-you-add` 先删死代码、单调用方包装和多余校验，再引入新形状；按 `principle-laziness-protocol` 只留到达目标形状的最小 diff，顺手做的猜想清理一律回退。
5. **小步保行为推进。** 每步保持行为钉子全绿；替换内部 API 时按 `principle-migrate-callers-then-delete-legacy-apis` 在同一波迁完所有调用方并删旧 API，不留兼容垫片。重命名后逐处核查字符串、文档和反向引用。
6. **真产物等价证明。** 按 `principle-prove-it-works` 在真实产物上证明行为未变（大重构跑新旧输出差分或回放录制基线），不只看“能编译”。
7. **确认阅读负担确实下降。** 按 `principle-minimize-reader-load` 核对 diff；如果阅读负担没有在任何地方下降，回退。
8. **按可验证单元排提交。** 按 `principle-sequence-verifiable-units` 整理提交顺序（减法提交 → 重塑提交 → 清理提交），每步绿灯再收尾。

回复写：改了什么结构；用什么钉子锁行为；等价证明；阅读负担变化；保留了什么、回退了什么（零新行为）。
