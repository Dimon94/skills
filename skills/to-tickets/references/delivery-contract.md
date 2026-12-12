# 场景从 Spec 到整体验收的交接合同

以 [S1 的 Spec](stop-turn/spec.md) 为例。需求作者在 Spec 决定期望，`to-tickets` 把 `T1, R1` 分给 [TURN-1](stop-turn/ticket.md)。技术负责人根据目标项目的基线补齐派发合同。开发者交回本片的检查结果，技术负责人收齐各片并在集成结果上按原场景验收。

## 规划产物（A02）

| 位置 | 交接内容 |
| --- | --- |
| Spec / Business Flow | 定义 T 和 R。Implementation Decisions 拥有 Interface、Ensures 与 Module 归属。 |
| Spec / Testing Decisions | 场景表的列为 `id, covers, given, when, then, source, seam`。`id` 在本 Spec 内唯一；`covers` 列出相关 T/R；`source` 指向决定该预期的独立来源。 |
| ticket 标题和字段区 | `## <id>: <标题>`。发布后沿用 tracker id。Parent、Repo、Kind、Owns、Respects、Stories、Modules、Blocked by 仍在首个 `###` 之前。每条 T/R 由实施该行为的一张 behavior 票 Owns，Respects 只记录须遵守的规则。 |
| ticket / What to build | `Scenarios:` 引用父 Spec 的场景 id；`Interface:` 和 `Ensures:` 定位原决定，可摘录影响本票的短签名和承诺。写明允许的业务增量和范围边界。 |
| ticket / Acceptance criteria | 每项点名场景和 T/R，写清谁从哪个入口执行什么、全部可观察结果及验证入口。`Prereq check` 沿用原位置。 |

结构票或合同票实际没有行为场景时写 `Scenarios: N/A（理由）`，验收写明保持行为的入口或要调用的冻结签名。行为票需要能回到原场景。缺少场景字段的历史票按原 id、Kind、归属与依赖读回，已认领票按原合同继续。历史读回仍输出原依赖图，并指出现行规则下的归属问题。新派发前由拆票者将误放在合同票、结构票或 spike 上的 T/R 移给行为票，保留需遵守的 `Respects`。直接 `prepare` 遇到无效 Kind、重复字段或归属冲突时沿原票号返回 `MissingDecision`。技术负责人补现场，改变业务期望须回到 Spec 的需求作者。

```ts
type Scenario = { id: string; covers: string[]; given: string; when: string; then: string; source: string; seam: string };
type Ticket = { id: string; body: string }; // tracker 持久标识与读回的 Markdown 正文
```

规划检查器沿用 [checkSpec(text)](../../to-spec/scripts/check-spec.js) 的 `[rule, message][]` 和 [checkTickets(spec, tickets)](../scripts/check-tickets.js) 的 `[level, rule, message][]`。语义对账把票面期望逐项对照原场景。[删去读回结果的错票](stop-turn/ticket-missing-result.md) 与正例只有验收句不同，即使编号与归属齐全也应退回 TURN-1。

## 执行产物（A03）

```ts
type Revision = string; // 目标仓库的确定提交
type Brief = {
  ticket: string; slice_id: string; scenarios: string[]; base: Revision;
  title: string; goal: string; owns: string[]; writable: string[]; read_first: string[];
  check: string[]; expected: string; exclusions: string[];
};
type Decision = { field: string; reason: string; owner: string };
type MissingDecision = { ticket: string; missing: Decision[] };
type Site = {
  slices: Omit<Brief, 'ticket' | 'base'>[];
  decisions?: Decision[];
  dependencies?: { ticket: string; commit: Revision }[];
};
declare function prepare(ticket: Ticket, scenarios: Scenario[], base: Revision, site?: Site): Brief[] | MissingDecision;
```

`delegate-ticket` 负责语义对账、查先例和填写 `site`。`prepare` 从原票解析 `Blocked by`。`None` 或 `无` 可直接准备。已命名的前置票由负责人读回其完成证据，把票号和已落地的交付提交放入 `site.dependencies`；脚本逐票核实提交在 `base` 的历史里。`Unknown（原因）`、缺依赖证据或缺现场草案均返回原票号的 `MissingDecision`。

`ticket + slice_id` 标识一次票内分片。`scenarios` 引用原场景，`owns` 表达父票分给本片的 T/R。各片的目标与期望合起来覆盖整票。`writable`、`read_first` 为目标仓库根的相对文件路径。`writable` 的一项也可以是以 `/` 结尾的目录，覆盖其下所有文件，用于名字派发前定不准的新文件；同一票内各项互不包含。`check` 是一条命令的参数数组，首项为程序，`expected` 写该命令要观察到的结果。技术负责人协调共享写入，派发同波独立文件。收到缺项后从原 owner 取得决定，再用原票号和场景准备合同。

```ts
type GapKind = 'dirty' | 'stale' | 'tampered' | 'missing-slice' | 'unlanded'
  | 'unbound' | 'not-run' | 'failed' | 'claim-mismatch' | 'no-readback' | 'gate';
type Gap = { kind: GapKind; head?: Revision; scenario?: string; slice?: string;
  expected?: string; actual?: string; rerun: string[] };
type SliceEvidence = {
  ticket: string; slice_id: string; scenarios: string[]; base: Revision;
  commit: Revision | null; check: string[]; observed: string; gaps: Gap[];
};
type Run = { base: Revision; check: string[]; ok: boolean; observed: string };
type SliceRecord = { run?: Run; gaps?: Gap[] };
type Effect = 'local' | 'external';
type ReuseDeclaration = { files: string[]; tools: string[] };
type ReuseMode = 'off' | 'reuse' | 'cold';
type MissReason = 'off' | 'cold' | 'external' | 'undeclared' | 'unknown-key'
  | 'absent' | 'corrupt' | 'poisoned' | 'quarantined' | 'guard-unknown';
type ScenarioCheck = {
  id: string; seam: string; expected: string; covers: string[];
  check: string[]; effect: Effect; sources: string[]; readback?: string[]; timeoutMs: number;
  reuse?: ReuseDeclaration;
};
type Dispatch = { mode: 'split'; briefs: Brief[] } | { mode: 'waived'; decision: string };
type Blob = string; // Git blob 完整对象 ID
type MmfPlan = {
  mmf: string; base: Revision; spec?: string; scenarios: Scenario[]; scenarioChecks: ScenarioCheck[];
  frozen: { sources: Record<string, Blob>; at: Revision };
  dispatch: Dispatch; evidence: SliceEvidence[];
};
type Case = { input: unknown; seen: unknown; ok: boolean };
type Observation = {
  id: string; head: Revision; planDigest: string; check: string[]; stdoutSha256: string;
} & (
  | { source: 'executed'; outcome: 'passed' | 'failed' | 'not-run';
      exit: number | null; cases: Case[]; durationMs: number }
  | { source: 'reused'; outcome: 'passed'; exit: 0; cases: Case[]; durationMs: number;
      entry: string; executedAt: string }
  | { source: 'readback'; locator: string; observed: string }
);
type Gate = {
  name: 'E2E' | 'ablation' | 'full' | 'Standards' | 'Spec';
  base: Revision; status: string; detail: string;
};
type Claim = (Run & { id: string }) | { id: string; head: Revision; locator: string; observed: string };
type MmfRecord = { observations?: (Claim | Observation)[]; gates?: Gate[]; gaps?: Gap[] };
type ColdComparison = { id: string } & (
  | { agree: null; guard: 'failed' }
  | { agree: null; fresh: 'incomplete'; guard: 'held' }
  | { agree: false; poison: 'failed'; guard: 'held' }
  | { agree: false; poison: 'written'; guard: 'held' | 'released' }
  | (({ agree: true } | { agree: null; entry: 'absent' | 'corrupt' }) &
      ({ guard: 'held' } | { guard: 'released'; stored?: 'stored' | 'skipped' | 'failed' }))
);
type MmfVerdict = {
  mmf: string; head: Revision; planDigest: string; verdict: 'pass' | 'return';
  scenarios: { id: string; expected: string; observation: Observation; evidence: string[] }[];
  checks: { name: Gate['name']; status: string; source: 'receipt' }[]; gaps: Gap[];
  reuse?: { mode: 'reuse' | 'cold'; hits: string[]; misses: { id: string; reason: MissReason }[];
    estimatedSavedMs: number; cold: ColdComparison[] };
};
declare function implement(input: Brief, record?: SliceRecord): SliceEvidence;
declare function implement(input: MmfPlan, record?: MmfRecord, options?: { reuse: ReuseMode }): MmfVerdict;
```

### 冻结与交回

1. 技术负责人在取得观察前按原场景绑定唯一的检查。照录 `id`、`seam`、完整 `covers` 和 `then`（存入 `expected`）。批准命令参数数组、正整数超时毫秒数和判据文件的仓库相对路径。可安全重跑的本地检查用 `local`。有外部副作用的检查用 `external`，另行批准只读 `readback`。只接受可信来源的冻结计划。导出副本隔离工作树，不能限制命令的系统权限。
2. 把冻结提交写入 `frozen.at`。每条检查的 `sources` 至少列出一个判据源，必须包含本地 `check` 或外部 `readback` 实际运行的入口脚本。内联代码或包装命令间接加载的判据也由批准人列全。对每个文件用 `git rev-parse <冻结提交>:<路径>` 取得 blob，按路径写入 `frozen.sources`。清单为空、漏列入口或缺失 blob 时以 `tampered` 退回，不执行场景命令。把 `prepare` 的完整返回清单放进 `{mode: 'split', briefs}`。已确认免拆票时用 `{mode: 'waived', decision: '确认依据'}`，`evidence` 为空数组。
3. 开发者在交付提交执行片级命令，把当时的 HEAD、命令、结果和实际读回写入 `record.run`。片级回执的 `base` 是派发基线，`commit` 是交付提交。技术负责人收齐 `evidence`，把待验集成提交写入 `MmfPlan.base`，保留冻结内容。
4. 在目标仓库根把计划与门禁回执传给 `implement`。每项门禁都要有一份绑定集成提交的 `pass` 回执和 `detail`。E2E、消融允许 `n/a` 并说明依据。Standards 可按 [code-review 适用条件](../../code-review/SKILL.md#2-确定两轴输入与按需专项)写 `n/a`。在 `detail` 使用 `code-review: no-risk | <审查范围> | <没有适用风险的观察>`，或 `code-review: covered(<风险项，逗号分隔>) | <机械检查或形式验证坐标> | <覆盖结果>`。风险项可用 `permissions`、`data-exposure`、`persistent-state`、`external-contract`。用户点名 OCR native 或有风险未被覆盖时，Standards 须审查。送审另核同一 head 的独立 Standards Review lane，其 `skipped` 理由须对应同一种免查条件与同一组风险。Spec 轴必须通过。裁决中这些检查的来源均为 `receipt`。

### 取证与裁决

`implement` 先核对 HEAD、工作区和冻结前后判据源，再按 `ticket + slice_id` 核对每份合同的唯一回执、改动范围和提交。快进与合并检查祖先关系，改写提交逐个核对补丁的路径、模式和前后内容。任一前提不成立就退回，场景命令执行次数为零。

默认每条检查用 `git archive` 和 `tar` 取得独立副本，在副本根按原参数执行一次，环境只传入 `PATH`。本地执行 `check`。外部只执行 `readback`，观察的 `check` 记这条回查命令。计划中任一外部操作的命令都不能兼作本地检查或回查。检查在标准输出最后一行写一个 JSON 对象。下面是一条外部读回。

```json
{"scenario":"S1","cases":[{"input":42,"seen":{"locator":"turn/42","observed":"stopped"},"ok":true}]}
```

- `scenario` 必须等于场景编号，每组都交回 `input`、`seen` 与布尔值 `ok`。有效报告中逐组记录失败和实际读回，全部用例通过且退出 0 才算成功。
- 每条命令独占一个进程组，标准输出和标准错误合计上限为 1 MiB（1,048,576 字节）。超时或输出超限时先终止整个进程组，再删除副本。本地未启动、超时、输出超限、协议错误或零用例均记 `not-run`。外部回查因此无法取得有效读回时记 `no-readback`。
- 外部回查的各组 `seen` 给出同一对非空 `locator`、`observed`。没有独立回查命令、未执行或没有有效读回都记 `no-readback`。没有观察时只返回缺口。输出摘要取完整标准输出的 SHA-256。
- `record.observations` 可省略。声明只用于比对，本地 `Run.observed` 填去掉首尾空白的标准输出，外部填读回位置与内容。不符记 `claim-mismatch`，局部命令冒充整场景记 `unbound`。每条真实观察都绑定裁决的 `head` 和 `planDigest`。摘要仅对场景检查（包括回查）、判据源 blob 映射和派发清单做规范化 SHA-256，保留命令参数顺序。换提交或换计划均重新执行，执行后 HEAD 变化记 `stale`。
- `gaps` 为空才返回 `pass`。退回时按 `kind` 处理，在 `scenarios[].evidence` 查关联片和提交。缺口标出受验提交和复验命令。没有可重跑命令时 `rerun` 为空数组。

[prepare](../../delegate-ticket/scripts/prepare.js) 与 [implement](../../implement/scripts/implement.js) 导出同名 CommonJS 函数，也支持在目标仓库根运行 Node CLI。CLI 从标准输入读取一个 JSON 对象，向标准输出写结果 JSON。通过退出 0，缺项退出 1。冷跑保护写入失败时优先退出 2，见下节。

| CLI | 标准输入 | 输出 |
| --- | --- | --- |
| `node <delegate-ticket>/scripts/prepare.js` | `{ticket, scenarios, base, site}` | `Brief[]` 或 `MissingDecision` |
| `node <implement>/scripts/implement.js` | `{input: brief, record: {run, gaps}}` | `SliceEvidence` |
| `node <implement>/scripts/implement.js [--reuse \| --cold]` | `{input: plan, record: {observations, gates, gaps}}` | `MmfVerdict` |

### 在同一提交上复用与复核

默认 `off` 不读写证据库，裁决没有 `reuse`。只对输入已列全、没有外部副作用的本地检查启用复用。冻结计划时，按原文把已发布 Spec 的 `Preview: v<N> sha256:<plan-hex> spec-sha256:<spec-hex>` 双锁行填入 `spec`。在检查的 `reuse.files` 列出仓外文件绝对路径，在 `reuse.tools` 列出依赖的工具，首个命令程序自动计入。空清单也要显式写成 `{"files":[],"tools":[]}`。批准人负责确认网络、时钟、随机数、HOME 等未列输入不影响结果。核收器只检查锁行格式，不联网核对来源。

- `--reuse` 先过原门禁，再逐项核对证据键、实跑身份与标准输出还原的用例。只有同键、完整、未隔离且未停用的本地通过证据可命中。未命中照常实跑，声明或锁行缺失、依赖无法确定、失败、未跑、外部回查都不入库。声明仍只供比对，执行后仍复读 HEAD 并核对回执。
- 命中时 `source=reused`，`entry` 是原条目摘要，`executedAt` 是原实跑入库时间，`durationMs` 是本次算键和核对耗时。`estimatedSavedMs` 为命中项原实跑耗时之和减去这些核对耗时，可为负值。整轮墙钟另测。
- `--cold` 在实跑前为每个可复用键建立本次隔离，实跑后比较完整报告的结论和逐项用例。分歧先永久停用再撤隔离。一致或没有可比条目时，撤隔离后复核入库条件。`guard=held` 表示隔离保留，其他进程不清理、不过期，换提交即换键。停用、保护状态不可读或隔离都会阻止命中。
- `guard=failed` 或 `poison=failed` 时，即使实跑通过，CLI 也退出 2。修复 Git 公共目录写权限后重新冷跑。停用写失败会保留隔离。建不了隔离时只实跑，不比较、不入库，其他工作树仍可能命中旧条目，调用方须检查退出码。

验证用 `node --test skills/implement/tests/*.test.js`。用 `node skills/implement/tests/benchmark.cjs` 单独对照冷跑与复用的整轮耗时。

## 运行共同样例

1. 从本仓根运行 `node skills/to-spec/scripts/check-spec.js --require-scenarios skills/to-tickets/references/stop-turn/spec.md`。再运行 `node skills/to-tickets/scripts/check-tickets.js --require-scenarios skills/to-tickets/references/stop-turn/spec.md skills/to-tickets/references/stop-turn/ticket.md`。预期 `ok`、第 1 波 `TURN-1`。旧输入回归入口为 `node --test skills/to-spec/tests/check-spec.test.js skills/to-tickets/tests/check-tickets.test.js`。
2. 将 [例子项目的公开入口](stop-turn/example/turn.js) 所在目录作为目标仓库根。`require('./skills/to-tickets/references/stop-turn/briefs.cjs')()` 从本仓读出三组 `site.slices` 草案。用例子项目的实际提交调用 `prepare(ticket, scenarios, base, {slices})`。`single` 产出一份合同，`split` 产出两份，票号与场景相同。`missingResult` 的两片都检查状态，交齐也缺 R1。运行 `node skills/to-tickets/references/stop-turn/verify-contract.cjs`，预期输出包含 `TURN-1 / S1 ok`。加 `--json` 可从输出的 `prepareInput` 取得完整派发输入样例。输出中的 `bad`、`verdict` 与 `comparisons` 给出坏集成、修复版和各组对照的实际裁决或缺口。`base` 属于本次临时例子仓库，复用时替换为目标仓库的提交，并按现场调整文件路径和命令。样例以真实 Git 和子进程验证片级交付与同 Seam 的场景观察。弱票案例传入人工对账指出的遗漏，验证缺项回传。门禁与双轴审查使用模拟回执。
3. 在例子项目根分别运行 `node check.cjs status`、`node check.cjs results`。未实施时分别在 `running` 和空结果处报红。两个开发者可各自只改 `status.js` 或 `results.js` 并重跑本片命令。整票执行 `node check.cjs all`，逐组读回「第一段」、不同文字、两段和重复两段，核对状态、顺序和重复次数。报告用场景号 S1（整票）、S2（结果）、S3（状态）。片号 `state` 和 `results` 只标识派发合同。
4. 从本仓根运行 `node skills/to-tickets/references/stop-turn/verify-contract.cjs --json`，读取 `ablation` 对同一坏提交和计划的裁决。真实核收返回 `return`。仅在临时副本移除实跑后，成功声明得到 `pass`，负向声明仍为 `return`，两次填报比对共执行零次场景命令。
