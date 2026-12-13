# 写或改 Skill

Skill 只在 my-skills 仓库里写，在它的任务树里做。

1. 自动读取并应用 `writing-for-agents`（宿主全名 `mattpocock-skills:writing-for-agents`）起草和复核，同时遵守[开发全程](../SKILL.md#开发全程)。文档归属见 my-skills 的 `docs/agents/writing-standards.md` 第 4 节。
2. 校验：在树根运行 `node scripts/check-skills.js`，退出码 0 才算通过。`known` 行是上游快照登记过的断链，不修；`error` 行逐条修掉。
3. 结构性改动（步骤、路由、门槛、脚本接口）：被改的 Skill 有 `references/verification.md` 时，按其中的前向案例检查实际产物。只改措辞时跳过本步。
4. 校验通过后自动按 `git-commit` 提交并用 `git-rebase-main` 合回 `main`（含 `worktree.sh gc --apply` 回收任务树），无需等用户手动触发。

反复碰到一套没有 Skill 承载的流程时，提议新建 Skill。
