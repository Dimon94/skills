# Python Language Section Template

During initialization, fill one section per directory matching `pyproject.toml` or `requirements*.txt` (merged per directory). Replace all placeholders below with verified evidence or `Unknown`; append only the filled language section to the common body.

- Read CI test steps and `[tool.pytest]` in `pyproject.toml`, preserving the real command's working directory, paths, and flags. A config section proves config only—never fabricate `pytest` or `python -m pytest` commands from it; write `Unknown` if no real command exists.
- Use `test_*.py` naming.
- List `tmp_path` and `monkeypatch` only when `pytest` is already installed. Otherwise list existing project isolation tools or `Unknown` without adding dependencies.
- For mechanical gates, follow [Test Landmines Catalog](test-landmines.md): when the project uses Ruff, specify `TID251` in the test directory config and mark private-mocking `ast-grep` rules as "to install"; record exemption mechanisms and CI step coordinates, or `Unknown` if no linter exists.

---

### Python — <repo-relative directory, use . for root>

- Working directory: <repo-relative directory>
- Test command: <real CI command or Unknown>
- Command source: <repo://CI file + step line number; Unknown if none>
- pytest config source: <repo://pyproject.toml + config section; Unknown if none>
- Naming convention: `test_*.py`
- Isolation tools: <installed pytest tmp_path/monkeypatch or existing project tools; Unknown if unverified>
- Mechanical gates: <Ruff TID251 and landmine rules, exemption mechanism, CI step coordinates; mark un-installed items "to install"; Unknown if no linter>
