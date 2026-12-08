# Core 巡检把 hc ls 的状态字符串当成没上报

- 复发键：herdr-core-ls-status-ignored
- 症状：Core lane 已经 idle 或 done，watch 仍报没有 state_change_seq，总控改口让人用 poll --full 巡检，做完的 pane 不收口。
- 证据：会话 1d80b420 的 dd723-driver（t11，hc ls status=idle turn=1）与 ux1-formal-verify（t12，hc ls status=done turn=1）；同一时刻 hc get 带 status.state 与 status_ms。账本两 lane 都没有 wake_thread。
- 根因（已确认）：poll 和 watch 只读 hc ls。ls 的 status 是字符串，get 的 status 是对象并带 status_ms。normalizeTerminal 只认对象，字符串被收成 unknown、序号为空，watch 按永久失败拒绝订阅。
- 教训类型：复发模式。
- 教训：Core 的列表状态在适配器边界一次归一。ls 用 status 字符串加 turn 作序号；还没有任何 status 时以 pending 订阅，第一次出现序号再唤醒。idle、done、blocked 却没有序号才拒绝订阅。
- 强制：skills/herdr-autopilot/scripts/adapters/core.js 的 normalizeTerminal，与 autopilot.js 的 attentionSignature。检查名：core ls status string subscribes and wakes。
- 召回条件：改 Core 巡检、hc ls 或 hc get 的状态字段，或 watch 再次因缺少序号拒绝一条 live lane 时。
