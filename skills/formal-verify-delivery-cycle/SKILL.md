---
name: formal-verify-delivery-cycle
description: "有界穷举检查 delivery-cycle 维护入口的时序、配置漂移、结果分类、重试与恢复进展。改动 skills/delivery-cycle/scripts/delivery-cycle.js 的执行、前读、写入、回读、时钟或结果判定代码，或改 tests/fake-adapters.js 时使用。"
---

# formal-verify-delivery-cycle

在 Cycle 查询与 Issue 前读、发送和回读处穷举注入原生滚动、他人手动移动、跨周一、Cycle 边界漂移与写读故障，跑真实 `maintainCurrentWeek`。恢复轮先恢复单周配置，再核对世界真值与结果，随后检查重跑零写入。验证全程使用模拟 Linear，不代替 DD-540 真实 Linear 验收，也不承诺外部写入恰好一次。

## 1. 判断改动是否命中

```bash
git diff --stat caa6c86d6b35de78f02eaf434c0c14fb7d6ede97 -- skills/delivery-cycle/scripts/delivery-cycle.js skills/delivery-cycle/tests/fake-adapters.js
```

有输出即命中。覆盖的函数与性质见 [references/coverage.md](references/coverage.md)。只改 `assessFormalDelivery`、身份分组或 Adapter（`linear-graphql.js`、`evidence.js`、`run.js`）不命中，跑普通测试即可。

## 2. 运行

前置：Node.js 22（已核实 v22.22.0）。无其他依赖，可离线运行。

```bash
node skills/formal-verify-delivery-cycle/scripts/verify.js
```

约 1 分钟。退出码 0 且末行恰为 `RESULT: PASS` 才算通过，倒数第二行 `SCOPE:` 写性质与界限。可追加 `carry`、`exclude` 或 `idle` 只跑指定场景。未知场景退出码 2，不执行探索，不输出 PASS。

改了覆盖代码的判断分支后，运行 11 个变体证明检查仍能失败。命令约 11 分钟，会就地写入并还原 `delivery-cycle.js`，要求该文件无未提交改动。

```bash
node skills/formal-verify-delivery-cycle/scripts/mutants.js
```

末行 `MUTANTS: ALL CAUGHT` 且 `identical=true`。`MISSED` 或锚点不存在表示 `mutants.js` 跟不上代码，按第 4 节更新。退出码 2 表示还原失败：先 `git diff -- skills/delivery-cycle/scripts/delivery-cycle.js` 核对，再用 `git checkout -- skills/delivery-cycle/scripts/delivery-cycle.js` 恢复。

## 3. 读结果

`VIOLATION <性质> run<n> <Issue>: <原因>` 之后是一条按代码名词讲的轨迹：`readIssue`、`patchIssue`、环境事件和每轮 `maintainCurrentWeek` 结果。`choices=[...]` 是该轨迹的选择序列。

- `RP` 指向恢复轮仍未符合期望的 Issue 或未同步的结果。先看恢复单周配置后的 `unmet` 和 `status`。
- `RD` 指向配置漂移后仍发送，或读到漂移后没有停写并报告 `configuration_mismatch`。有 Issue 时按轮次和 Issue 回看写入前的 Cycle 事件。
- `RC` 指向空轮、可行待办或剔除项未完成、写后回读未知或配置阻断的分类违反。观察到未符合的目标项须列在结果中。对照 `class`、`unmet`、`issues` 和 `problems`。
- `EXEC` 指向维护入口异常退出。沿异常堆栈与该轮已记录的操作定位出错点。

先判断是代码缺陷还是建模错误：

1. 轨迹里的环境事件发生在前读之前，代码在发送时已经能看到它 → 代码缺陷。报告轨迹，不改性质、不改 `world.js` 迁就实现。
2. 环境事件只发生在 `patchIssue` 发送之后，或依赖平台不会产生的状态 → 建模错误，修 `scripts/world.js` 的注入点。
3. `unobservedRaceTraces` 非零不是失败：它数的是前读之后才发生的他人写入被本次写覆盖的轨迹。没有 CAS，Spec R8 只承诺“已观察到的不回移”。

## 4. 有意改动后更新

1. 改了 `await` 点：确认 `world.js` 仍在每个 `listCycles`、`readIssue`、`patchIssue` 进入前调用 `envStep`。新增 port 调用就为它加同样的注入点。
2. 改了性质对应的规则（Spec DD-540 变更）：先改 `verify.js` 的检查，再跑 `mutants.js` 确认新检查能失败。
3. 变体锚点失效：在 `mutants.js` 的 `MUTANTS` 中把 `from` 改成新代码里等价的那一行，保持“删掉这条守卫”的语义。
4. 两个命令都通过，并逐条对照 [references/coverage.md](references/coverage.md) 确认函数坐标仍成立，才确认验证仍描述代码。只改了被覆盖代码、验证不用改时，提交代码后运行 `node skills/t3code-autopilot/scripts/required-checks.js fingerprint --skill formal-verify-delivery-cycle`，把输出写进 `coverage.json` 的 `fingerprint`，其他文件不动。没确认就不要更新；`coverage.json` 供编排器求必需检查和过期检查。需要改本 Skill 目录（含第 1 节）或 `fake-adapters.js` 时属于改验证本身，编排器交人确认，须由人在目标分支单独提交，lane 再 rebase 到含该提交的目标分支。
5. 覆盖代码在最近一次确认（`fingerprint`）之后改过却没人重查：按 `/maintain-formal-verification-skill` 把本验证拉回与代码一致。
