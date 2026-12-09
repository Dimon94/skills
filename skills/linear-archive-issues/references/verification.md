# 归档请求验证

在仓库根目录运行：

```bash
python3 -m unittest discover -s skills/linear-archive-issues/scripts -p 'test_*.py'
python3 skills/linear-archive-issues/scripts/archive_issue.py --help
git diff --check
```

`test_archive_issue.py` 在 HTTP transport 边界使用固定返回，不访问钥匙串或 Linear。检查只写 Key 直接提交单次 mutation，且不发送 `trash`；真实 `data:null + Entity not found` 产生可恢复诊断而非异常；缺 Read 不要求新 Key；GraphQL errors 优先于 success，非布尔 success 不通过；丢响应只回读，不自动重放。

真实验收必须另行使用已授权目标：MCP 核对 workspace、Team、UUID、原状态和 archivedAt → 脚本单次请求 → MCP 独立回读。只写 Key 与 MCP 组合成功后，才处理同一范围的其余目标。记录逐票结果，已归档票不重写；恢复时先读当前持久状态，失败项解决前不继续后续写入。合成成功不能证明真实权限，历史其他 Team 成功也不能证明当前 Team 可写。
