---
name: spec-preview
description: 通过同一契约脚本接入 Spec 预览校验、归档锁定、改动项提取、对比方案、变更预览和附件恢复。
---

# Spec 预览

从目标项目根目录调用 [契约脚本](spec-preview.mjs)。按命令传入位置参数，以退出码和标准输出读取结果。标准错误的首字段是错误码。收到 `BLOCKED` 时停在当前步骤，把错误原样交回调用方。

`init-design [app-dir]` 在目标项目缺失 `DESIGN.md` 时按单应用仓根或多应用目录生成零悬空模板（多应用目录同步在仓根 `AGENTS.md` 写入 `设计基线：repo://...` 单行指针）。

`refresh-design [app-dir]` 仅在代码合入主干后的收尾阶段调用：按目标仓库当前真实 UI 源码、Design Tokens 与页面路由刷新 `DESIGN.md` 的 As-Built UI Baseline 现状坐标节，逐字节保留「视觉与交互约束」节，写前写后均执行零悬空引用校验；存在悬空或越界引用时报 `DesignBaselineError` 且不覆写原文件。

`build` 读取同目录 `spec-draft.md`、核验目标项目 `DESIGN.md` 零悬空引用（存在悬空或越界路径报 `DesignBaselineError`），读取目标项目 `GLOSSARY.md` 正文与 Git 跟踪的非测试文本检查 `plan.json` 文案，再通过 smyw 的 `serve.mjs --check` 校验方案与 Wireflow 后原子归档 `plan-v<N>.json` 与 `spec-draft-v<N>.md`，成功后输出 `plan.json` 绝对路径。Avoid 词在词汇表正文中未出现时按禁词处理；收到 `CopyLint` 时按字段路径和 canonical term 修正文案。

实时反向代理预览、只读「Spec 合同」同屏投影和反馈入口归 [smyw](../smyw/SKILL.md)。开发工作流安装器将本仓分叉链接到 agent 运行时。按需用 `SMYW_DIR` 指定可读的 smyw 目录。

`confirm` 校验当前版本的 smyw 实时确认文件（`approved-v<N>.md`）或导出反馈头与批注节（拒绝未落实的「必须改」；无人值守 `spec_review: auto` 传入 `--auto` 时跳过人工反馈校验但仍核验双归档），返回 `plan-v<N>.json` 与 `spec-draft-v<N>.md` 原始字节的双锁行 `Preview: v<N> sha256:<plan-hex> spec-sha256:<spec-hex>`。`corpus <repo> <issue>` 在 `confirm` 后非阻断只读扫描 `v1..v<N>` 双归档差异、`.live-inbox/` 批注与 `smyw-edit@1` 编辑操作，返回结构化 `RetroCorpus` JSON（外部文本统一标记 `trust: "untrusted"`），不修改双归档。`changes` 同时核验双归档与当前 `spec-draft.md` 字节，任一漂移报 `PreviewLockMismatch`。

合入前的[预览门](../git-rebase-main/references/closeout.md#预览门)与合入后的附件核验、缓存清理归共享收尾合同。

追溯时，从 Spec Issue 下载确认版和实现版 JSON，调用 `restore <repo> <issue> <files-json>`（两个下载路径组成的 JSON 数组，文件名和顺序任意）。脚本校验版本对并重建 `compare/`，输出 `compare/plan.json` 的绝对路径。
