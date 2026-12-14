# Test Landmines Catalog

Single rule catalog for mechanical test gates. Initialization uses it to select gates for target projects; hooks and `test-review` reference it only. Inspired by [landmines](https://github.com/interfere-inc/landmines): agents chasing green builds write tests that pass CI without testing reality; make honest test patterns the only lint-clean patterns, and put the concrete fix directly in diagnostic messages so agents fix it in the same turn.

## Three Practices

1. **Enforce in CI.** Run rules via the project's existing linter in a required CI step; skill docs and hook reminders assist only and never replace gates.
2. **Diagnostics state the fix.** Every diagnostic states both what is banned and what to write instead—never just "violation".
3. **Baseline shrinks monotonically.** Put baseline violations in an allowlist and ban them completely in new files. When a tool supports per-file counts, lower the quota as violations drop; when it only supports per-file exemptions, only remove entries, never add them.

## Five Landmine Classes

| Landmine | Banned | Replace With | Valid Exceptions |
| --- | --- | --- | --- |
| Fixed sleeps | Fixed-duration waits in tests or hooks: `sleep`, `setTimeout`, `waitForTimeout`, including inside immediate callbacks like `act` or `.then` | Wait for the operation under test or its emitted event: locator assertions, `waitForResponse`, events, queue Read-Back | Zero-duration yield for a single scheduler tick; controllable fake clocks when duration itself is the contract (expiry, rate limiting) |
| Masking flakiness | Retries or inflated per-test/global timeouts: Vitest/Playwright `retries`, `test.setTimeout`, `test.slow`, pytest rerun/flaky | Identify the underlying event and await it; move slow shared setup into `beforeAll`/session fixtures | None. A test that passes only on rerun is flaky—file and fix it |
| Mocking code under test | Mocking the owner under test or its private internals: module mocks, `vi.fn(impl)`, `unittest.mock.patch` on project modules, `monkeypatch.setattr` on private names (`_` prefix) | Real implementation + external Boundary doubles | Settings, env vars, clocks, network, third-party SDKs; observation-only spies that do not alter behavior |
| Loose network doubles | Network doubles passing through unregistered requests to the real network | MSW `onUnhandledRequest: "error"`; respx `assert_all_mocked`; `pytest-socket` blocking network; Playwright `route` fallback abort | Tests explicitly targeting a real external service with authorization |
| Signal-free polling | Repeatedly polling spies, request recorders, or shared state until a deadline: `expect.poll`, `vi.waitFor`, `deadline` loops | Await an event or return value emitted by the code under test | External systems that emit no events, using bounded waits with documented rationale |

## Per-Language Implementation

Prefer the project's existing linter; introduce `ast-grep` only when the existing linter cannot express the rule. Never install dependencies during initialization—record recommended configs and packages marked "to install".

| Language / Framework | Tool | Coverage | Exemption Mechanism | Verified |
| --- | --- | --- | --- | --- |
| TS + Vitest/Jest/MSW with Oxlint | `@interfere/landmines` `landmines-testing` plugin (enable this group only; style/types/structure are author preferences) | All five classes | Built-in exact per-file counts; errors when violations drop to force lowering quota | Unverified |
| Playwright with ESLint | `eslint-plugin-playwright`: `no-wait-for-timeout`, `no-slowed-test`, `no-skipped-test`, `no-focused-test`, `no-networkidle` | Fixed sleeps, inflated timeouts | ESLint bulk suppressions per file; `--prune-suppressions` shrinks quotas | Rule names checked in v2.12.2 |
| Playwright or TS with Biome 2 | GritQL plugins: `` `$page.waitForTimeout($ms)` ``, `` `test.setTimeout($n)` ``, `` `test.slow()` `` | Fixed sleeps, inflated timeouts | `overrides[].includes` attaches plugins to test files only; `!<file>` lists baseline exemptions | Verified in 2.5.6; counts match grep |
| Python + pytest with Ruff | `TID251` banned-api: `time.sleep`, `asyncio.sleep`, `unittest.mock`; place `ruff.toml` in test dir with `extend` to root config and `src = [".."]` so isort keeps first-party imports distinct | Fixed sleeps, module mocking | `per-file-ignores` in test-dir config | Verified in 0.13.3, 0.16.4 |
| Python private mocking | `ast-grep` rule: `monkeypatch.setattr($T, $NAME, $$$)` where `NAME` starts with `_` or contains `._` | Mocking private internals | Rule `ignores` lists baseline files | Verified in 0.51.3 |
| Go with `golangci-lint` | `forbidigo` banning `time.Sleep`, `exclusions.rules` exempting non-`_test.go` files | Fixed sleeps | `new-from-merge-base` checks new code only | Unverified |
| Any runner config file | Global retries or timeouts in runner configs (e.g., `retries` in `playwright.config`), often excluded by linters | Masking flakiness | None | — |

Config-level switches like `retries` are audited item by item in `test-review` rather than relying on linters.

## Boundaries of Mechanical Rules

- Private-name rules also flag private helper wrappers around external Boundaries (e.g., `_redis`, `_now`). Fix by exposing the Boundary as an explicit parameter or fixture and substituting that; if it is a genuine external Boundary not yet refactored, add the file to the allowlist.
- Linting checks syntax, not semantics: discriminative power, Independent Oracles, and requirement protection still belong to `test-review`.
- Never add inline suppression comments in tests to bypass gates. Genuine exceptions go into the allowlist where reviewers can see them.
