# TS/JS Language Section Template

During initialization, fill one section per directory containing `package.json`. Replace all placeholders below with verified evidence or `Unknown`; append only the filled language section to the common body.

- Read `scripts.test` from `package.json` and CI test steps, preserving the existing package manager and invocation. Do not treat placeholder scripts like `echo "Error: no test specified"` as real test commands; write `Unknown` if no real command exists.
- Preserve existing test file naming in that directory, or default to `*.test.ts` when no examples exist.
- List only fake timers and mocking built into frameworks already installed in the project; do not list uninstalled framework capabilities. Use `fs.mkdtemp` for Node.js temp dirs; do not assume Node.js APIs in browser-only environments.
- For mechanical gates, follow [Test Landmines Catalog](test-landmines.md): choose from the directory's existing linters (Oxlint, ESLint, Biome), recording rules, exemption mechanism, and CI step coordinates; mark un-installed packages "to install", or `Unknown` if no linter exists.

---

### TS/JS — <repo-relative directory, use . for root>

- Working directory: <repo-relative directory>
- Test command: <real command or Unknown>
- Command source: <repo://file + scripts.test or CI step line number; Unknown if none>
- Naming convention: <existing naming & example path; *.test.ts if none>
- Isolation tools: <installed framework fake timers/mocks, available fs.mkdtemp; Unknown if unverified>
- Mechanical gates: <linter and landmine rules, exemption mechanism, CI step coordinates; mark un-installed items "to install"; Unknown if no linter>
