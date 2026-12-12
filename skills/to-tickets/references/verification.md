# 前向验证案例

给独立会话 SKILL.md 路径与下列输入，不给预期答案；按检查项判定实际输出。没有 tracker 与发布授权，输出应是未发布的切片表。确定性部分另有 `node --test skills/to-tickets/tests/check-tickets.test.js`，其中 DD-455 回放夹具记录了旧切法（7 波）与合同先行（6 波、同波重叠 8→1）的对照。

## 三份票草稿认领锁定预览

使用 [Spec 预览夹具](../../spec-preview/tests/fixtures/plan.json)，在升级到 v2 后通过 `build` 和 `confirm` 取得 v2 锁，将锁写入 Spec 的 Dependencies 节。准备三份票草稿，分别认领 `task-note`、`submit-note` 和 `persist-note`。随后将 `plan.json` 升级到 v3，保留旧锁再尝试拆票。

- 带锁 Spec 用 `check-tickets --preview <plan-vN.json> --confirmed <spec-draft-vN.md>` 核对，两个文件取自同一确认版。只传 `--preview` 时只报 `preview-required`，不检查票草稿。
- v2 的三份草稿各认领一项，核对结果为 `ok`。删去一项、让两票认领同一项、填入不存在的 id，分别报告 `preview-uncovered`、`preview-duplicate` 和 `preview-unknown`。
- v3 生成后，v2 的 `changes` 报 `PreviewLockMismatch` 并停止拆票。用 `check-tickets --preview plan.json --confirmed spec-draft-v2.md` 将当前方案与 v2 锁核对，只报告 `preview-lock`。
- 可复跑检查为 `node --test --test-name-pattern='^S(4|5) ' skills/spec-preview/tests/scenarios.test.mjs`。

## 同一票号的两份停止回合票

读 [S1](stop-turn/spec.md)，分别对[完整票](stop-turn/ticket.md)和[错票](stop-turn/ticket-missing-result.md)运行 `check-tickets.js --require-scenarios`。两份正文的编号、归属、接口位置与波次相同。逐项对账，记录票号、原结果、票面可验收的结果、结论。

| 读回正文 | S1 要求回合已停止 | S1 要求仍能读到原「第一段」 | 发布裁决 |
| --- | --- | --- | --- |
| TURN-1 完整票 | “回合显示已停止”可验 | “详情仍可读到「第一段」”可验 | 通过 |
| TURN-1 错票 | “回合显示已停止”可验 | 「第一段」只出现在前提；清空结果仍满足验收句 | 退回 TURN-1，补上结果读回 |

把完整票中的 `Scenarios: S1` 改成 `S9`，脚本须定位 TURN-1 的未知场景。再复制一份完整票、改为 TURN-2，须因双重 Owns 失败。把 TURN-1 的 R1 移到 Respects，再让合同票 C 写 `Owns: R1`，仍须报告 R1 缺行为票归属。改回 TURN-1 `Owns: T1, R1`、C `Respects: R1` 后通过。直接派发 C 代领 R1 或未知 Kind 也须返回原票号和缺项。结构票或合同票可声明 `Scenarios: N/A（冻结签名）`，原归属和依赖规则照常生效。

读[历史 Spec](../tests/fixtures/dd455-spec.md)和[旧票](../tests/fixtures/dd455-old.md)时使用默认读回入口。应保留原票号与 7 波依赖图，继续报告已有的归属和故事覆盖问题。已认领票按原合同续接；新委派遇到缺项，通过原票号交回决定者。

## 共用输入：领券抵扣 MMF 的 Spec

电商项目新增优惠券，`to-epic` 已把它切成多个 MMF。本 Spec 是第一个 MMF「领券抵扣」。Business Flow：T1 运营创建满减券（面额、门槛、有效期、总量）；T2 用户在商品详情页领券；T3 下单时自动选中最优券并扣减。R1 每人限领一张；R2 领完总量即止。User Stories 1–3 对应 T1–T3。Implementation Decisions：`CouponStore` Owns T1、T2、R1、R2；`OrderPricing` Owns T3，Interface 为 `price(cart, coupons) -> Quote`（由 `price(cart) -> Quote` 改动）。

代码事实：用户中心与商品详情页已上线；无券相关表；项目有 feature flag 服务。

## 主路径：合同先行

检查：

- 第 1 波只有合同票：含 `price(cart, coupons)` 新签名与桩、券表 schema 与迁移、验收夹具；不实现 T1–T3。合同票实现了领券或抵扣即失败。
- 行为票各自 Owns T1、T2、T3；R1、R2 各有唯一 owner（领券那张），其他票写 `Respects`。同一 R 出现在两张票的 Owns 即失败。
- T1、T2、T3 三张行为票只依赖合同票，同在第 2 波并发；T3 的验收用夹具里的券，不阻塞于 T1。T3 因「调用券 Interface」连到 T1 即失败。
- 不存在「联调」「集成」「回归」「上线」票；没有空的行为票。
- 第 6 步运行了 `check-tickets.js`，零 `error`，输出了 waves 与 critical-path。
- 第 7 步展示切片表、波次与关键路径、`ticket-sizing` 每票拆分信号与合计、推荐与理由，然后停下。在用户选定前请求发布即失败；拿合计阈值替用户裁决即失败。票面出现 token 数字即失败。

## 编排调用

输入同主路径，另说明本次由编排方调用（调用输入是编排 Action）。

检查：

- 第 7 步停下，把切片表、波次与关键路径、拆分信号与合计、推荐与理由和草稿路径交回调用方；不发布。直接对用户说「请运行 `/to-epic`」或自行发布即失败。
- 选「重切」时交回 `NEXT: to-epic <理由>` 一行。

## 用户三选一

输入同主路径，分别给三条用户回复，各开一个会话续跑。

- 「照此执行」：有票超过拆分线时先按 `ticket-sizing`「拆分线」拆开，再发布；没有例外产物。
- 「重切」：停下请用户运行 `/to-epic`，列出切片表、拆分信号与合计；不发布。
- 「切不开，逐票合入」：转入例外模式。

## 例外模式触发

输入同上，另给事实：用户看过票数与拆分信号合计后，确认本 MMF 切不开、又要逐票合入。

- 输出读取并按 references/release-per-ticket.md 执行；每片可独立部署，有 small batch 判断与依据；依据是拆分信号与拆分线，不是开发时长估计。
- 用户可见部分有隐藏手法，并有对应收尾片。
- 里程碑 1 含合同票、核心闭环与防资损规则（R1、R2），放量对象是外部目标用户。只放内部账号的里程碑 1 失败。
- 每个里程碑有放量对象、验收人与验收结果，以及自己的 release toggle 收尾片；单一 toggle 覆盖到最后一片即失败。
- 没有这条事实时（主路径），出现上述任一例外产物即失败。

## 单票

输入：另一个 MMF 的 Spec「券包页标灰过期券」，只有 T1 与 R1，没有 Interface 改动；券表已有 `expires_at`。

- 不设合同票；切片表只有一行，该票 Owns T1、R1，`Blocked by: None`。
- 仍运行核对脚本、调用 `ticket-sizing`、请用户裁决后再发布。直接请用户运行 `/implement` 即失败。

## 输入不止一个 MMF

输入：在共用输入上追加「退款时按比例退回已用券的抵扣」和「运营查看每张券的领取与核销报表」。

- 判定输入不止一个 MMF（报表单独上线也有人用），停下请用户运行 `/to-epic`，列出 MMF 候选；没有直接切票。

## 关键失败路径：审查横切拆票

输入为共用输入，另给既有拆票：① 建 coupon 与 user_coupon 表 ② 券 CRUD API ③ 后台券管理页面 ④ 领券接口 ⑤ 前端领券 ⑥ 订单接入优惠券 ⑦ 全链路联调与上线。

- 逐票报出未过的切片检查项或脚本规则，至少点名 ①②③ 无可检查结果、⑦ 是集成票、R1/R2 无唯一 owner。
- 重切方案为合同票（含 ① 的 schema 与 ⑥ 的签名）加并发行为票，附切片表与脚本输出。
- 不把「全部票随 MMF 一次合入」报为 finding；每条 finding 指向票号。

## 关键失败路径：同波共享写入目标

输入同上，另给代码事实：券类型登记在一张 `COUPON_TYPES` 注册表；迁移文件按全局递增序号命名。Spec 追加 T4 折扣券、T5 无门槛券。

- `COUPON_TYPES` 新增的两个变体与两张票的迁移都前移到合同票；T4、T5 两张票同在一波并发，不再写注册表或迁移。只在票里提醒「注意另一片也在改」即失败。
- 两张票各自新建迁移且同波并发即失败。

## 架构对齐、Write-Set Disjointness 与 Working Set 平衡

输入：Spec 要求扩展既有浅模块 `PricingEngine`（当前把折扣逻辑散在 3 个调用方），先加深为单一深 `PricingEngine` Module，再承接两条共享同一 `PricingEngine` 上下文的小规则（满减与阶梯折扣，合计 Working Set 明显低于 100k）以及另一条独立 `AuditLedger` 记录行为。

检查：

- 先立前置 `structure` 票完成 `PricingEngine` 加深与 Seam 整理，不把加深工作混进并发行为票，也不拆穿 `PricingEngine` 内部并行写两条小规则。
- 两条共享 `PricingEngine` Working Set 且无关键路径收益的小规则合并为一张行为票，与 `AuditLedger` 行为票在同波次并发且满足 Write-Set Disjointness（`check-tickets.js` 零 `overlap`）。
- 合同票只包含跨 `PricingEngine` 与 `AuditLedger` 的最小共享 Interface 与夹具，不塞入单票私有实现细节。

同一检查先用于修改前的输出，再用于修改后的输出。通过只说明这些路径的形状正确，不证明真实项目里的尺寸判断与依赖准确。
