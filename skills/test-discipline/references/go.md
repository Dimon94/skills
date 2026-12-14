# Go Language Section Template

During initialization, fill one section for each directory containing `go.mod`. Replace all placeholders below with verified evidence or `Unknown`; append only the filled language section to the common body.

- Prefer the real CI test step, recording working directory and source coordinates. When no CI command exists, write `Run go test <package-path> for modified packages` and substitute the modified package at execution time; never expand to repo-wide `./...`.
- Use `*_test.go` naming.
- List standard-library capabilities supported by the project's Go version: `t.TempDir`, `t.Setenv`, `httptest`. List only capabilities available in the installed toolchain without adding third-party dependencies; write `Unknown` if version or capability has no evidence.
- For mechanical gates, follow [Test Landmines Catalog](test-landmines.md): when the project already uses `golangci-lint`, specify `forbidigo` rules and `new-from-merge-base` with CI step coordinates; otherwise write `Unknown`.

---

### Go — <repo-relative directory, use . for root>

- Working directory: <directory containing go.mod>
- Test command: <real CI command; if absent, run go test <package-path> for modified packages>
- Command source: <repo://CI file + step line number; if absent, note "No CI test command, run per modified package" and cite repo://go.mod>
- Naming convention: `*_test.go`
- Isolation tools: <t.TempDir, t.Setenv, httptest supported by project Go version; Unknown if unverified>
- Mechanical gates: <golangci-lint forbidigo rules, new-code scope, CI step coordinates; Unknown if unverified>
