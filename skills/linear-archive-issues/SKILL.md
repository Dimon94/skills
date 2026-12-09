---
name: linear-archive-issues
description: 归档 Linear Issue。用户要求归档指定 Issue、批量归档已完成或已取消的 Issue，或核实程序化归档能力时使用；通过 GraphQL issueArchive 执行并回读 archivedAt。
---

# Linear Issue 归档

归档保留 Issue 历史与工作流状态。归档动作由 Linear GraphQL API 执行；成功以持久字段 `archivedAt` 为准。

## 1. 锁定目标

读取调用方项目的 tracker 规则，确定 workspace、team、project 与已授权的 Issue 集合。用户只要求调查能力时保持只读。

通过已授权的 Linear MCP 或 API 读取每张票的 UUID、identifier、title、status、archivedAt、URL 与所属项目。批量请求先完成筛选与分页，将目标固定为 UUID 清单；筛选范围有实质歧义时先澄清。

已归档的票记为跳过。其余票仅在用户授权覆盖它们时进入写入步骤。归档不替代验收；保持现有工作流状态。

完成条件：每个待写 UUID 都对应用户授权范围内的确切 Issue，且连接的 workspace 已核对。

## 2. 选择接口与凭证

先检查实际 MCP 工具 schema。存在明确的 Issue 归档工具时按其合同调用；仅有 `save_issue`、`includeArchived` 或可读 `archivedAt` 不代表支持归档写入。MCP 未暴露归档工具时，直接调用 `https://api.linear.app/graphql`。

GraphQL 使用 Personal API Key，Authorization header 直接放 Key。MCP OAuth 凭证不能假定可用于 GraphQL。遇到认证失败时报告缺失的授权。

本机 Refresh 的既有凭证位于 macOS 钥匙串：service 为 `refresh-linear-api-key`，account 为当前登录用户。凭证仅在进程内读取并传给 Linear；日志、聊天、仓库与临时证据只保留脱敏结果。

**默认双通道：已授权 MCP 核对目标和回读，现有 Key 只执行归档 mutation。** GraphQL 查询返回 `read required` 只说明该 Key 不能读，不阻断双通道方案，也不要求用户补 Read 或重新授权 MCP。

写入 Key 必须覆盖目标 workspace 和 Team；同名钥匙串条目或其他 Team 的成功历史不证明当前范围可用。先用一张已授权目标验证写入，再独立回读；成功才继续批次。`Entity not found: Issue` 时先由 MCP 重取 UUID、workspace、Team 和当前归档状态；目标存在时记录为写入通道不可访问，Team 范围保持 Unknown，不能断言一定缺少某 Team。若仍失败，停止余下写入并保留清单，不反复发送同一请求。

凭据恢复先查现有 service/account 和历史成功记录，不读取或输出密钥值。只有明确证实凭据缺失或权限不足且现有通道无法处理时，才说明缺失的具体能力；不自动要求另建 Team 专属 Key。用户已拒绝提供密钥时保留待办，不换方式继续索取。

MCP 可读目标而 Key 写入返回 `Entity not found` 时，检查 Linear「Security & access」中该现有 Key 的 Team access。若确实未包含目标 Team，向用户说明缺少的 Team，并在获得明确批准后只加入该 Team，保留原 Team 和权限。用户自行调整后直接重试一张已授权目标并独立回读；成功后续跑冻结清单。设置界面只用于管理 Key 范围，Issue 归档仍通过 GraphQL 执行。

完成条件：归档凭证可用，且存在可读取目标与结果的授权通道。

## 3. 执行归档

一次处理一个已核对的 UUID。以下命令仅在目标与写入授权已核对后执行，将末尾 UUID 替换成当前目标；Key 不进入命令参数。

```bash
python3 <本 Skill 目录>/scripts/archive_issue.py ISSUE_UUID
```

脚本从当前用户的 `refresh-linear-api-key` 钥匙串条目读取凭据；已有明确配置时可用 `--keychain-service`、`--keychain-account` 指定同机其他条目。先核对其目标范围，不把跨机器或不同条目的同名视为同一授权。密钥不进入参数。

脚本只返回请求结果，不输出“已归档”：`request_accepted` 仍须 MCP 回读；`target_unavailable` 核对目标与写入权限；`read_scope_missing` 转授权 MCP 读取；`outcome_unknown`、`response_unverified` 和 HTTP 错误先回读再判断是否重试。GraphQL `data: null`、错误与成功字段并存均不得崩溃或冒充成功。

归档调用省略 `trash`，保持删除与归档的边界。HTTP 成功仍须检查 GraphQL `errors` 和 `success`。超时、连接中断或异常响应后先回读，确认尚未归档才决定重试。批量执行发生未解决失败时停止后续写入，保留逐票结果。

## 4. 回读并交付

通过步骤 2 确定的读取通道重新查询 UUID、identifier、status、archivedAt 与 URL。`archivedAt` 非空且工作流状态与归档前一致，才报告该票归档完成；仅有 mutation success 时报告“请求成功，归档尚未验证”。

交付逐票结果：已归档、原已归档、失败或待验证，并附 Issue URL。失败项点名认证、权限、请求错误或回读缺口；保留用户下一步所需的信息。

## 验证锚点

- 首次使用凭证：先核对 workspace 和目标，归档一张用户明确授权的票，再独立回读 `archivedAt` 与工作流状态。
- 已归档输入：跳过写入，报告原归档时间。
- 认证失败或不确定响应：不声称成功，先回读再决定恢复动作。
- 能力调查：只检查 schema 与授权，不执行 mutation。

诊断与拒错验证入口见 [验证说明](references/verification.md)。外部权限、网络和服务状态不能由 Skill 保证；归档完成始终以实际回读为准。

实测依据：GraphQL `issueArchive(id: String!, trash: Boolean)` 可手动归档；MCP 工具缺失不等于 GraphQL API 缺失。界面自动归档规则不约束此接口的能力判断。
