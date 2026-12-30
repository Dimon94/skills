'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const {
  validateBrief,
  validatePlan,
  renderWorkerPrompt,
  verifySlice,
  mergeSlice,
  mergeWave,
  runCli,
} = require('../scripts/gate.js');

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function initRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-gate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  git(dir, 'init', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'Test');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src/precedent.js'), 'exports.ok = true;\n');
  fs.writeFileSync(path.join(dir, 'src/shared.js'), 'exports.version = 1;\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-m', 'init');
  return { dir, base: git(dir, 'rev-parse', 'HEAD') };
}

function addWorktree(t, repo, branch, base) {
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-wt-'));
  fs.rmSync(wt, { recursive: true, force: true });
  git(repo, 'worktree', 'add', '-b', branch, wt, base);
  t.after(() => {
    spawnSync('git', ['-C', repo, 'worktree', 'remove', '--force', wt]);
    fs.rmSync(wt, { recursive: true, force: true });
  });
  return wt;
}

const ECONOMIC = { direct_minutes: 60, parallel_minutes: 30 };

function makeBrief(overrides = {}) {
  return {
    slice_id: 'add-alpha',
    task_type: 'implement',
    goal: 'Create src/alpha.js exporting value 42',
    writable: ['src/alpha.js'],
    read_first: ['src/precedent.js'],
    steps: ['Create src/alpha.js exporting value = 42.'],
    forbidden: ['Do not modify files outside writable.'],
    check: [process.execPath, '-e', "const m = require('./src/alpha.js'); if (m.value !== 42) process.exit(1);"],
    expected: 'Exits 0 with value === 42',
    ...overrides,
  };
}

test('validatePlan enforces Low-Freedom Brief fields, exact paths, Write-Set Disjointness, and read_first existence', (t) => {
  const { dir, base } = initRepo(t);
  const okPlan = {
    base,
    breakeven: ECONOMIC,
    waves: [
      {
        wave: 1,
        slices: [
          makeBrief({ slice_id: 'slice-a', writable: ['src/a.js'] }),
          makeBrief({ slice_id: 'slice-b', writable: ['src/b.js'] }),
        ],
      },
    ],
  };
  const valid = validatePlan(okPlan, { repo: dir });
  assert.equal(valid.ok, true);
  assert.equal(valid.slice_count, 2);

  const conflict = validatePlan({
    base,
    breakeven: ECONOMIC,
    waves: [{
      wave: 1,
      slices: [
        makeBrief({ slice_id: 'slice-a', writable: ['src/a.js', 'src/shared.js'] }),
        makeBrief({ slice_id: 'slice-b', writable: ['src/shared.js'] }),
      ],
    }],
  }, { repo: dir });
  assert.equal(conflict.ok, false);
  assert.match(conflict.errors.join('\n'), /write-set conflict.*src\/shared\.js/);

  const badWritable = validateBrief(makeBrief({ writable: ['src/', 'src/*.js', '../escape.js'] }));
  assert.equal(badWritable.ok, false);
  assert.equal(badWritable.errors.length, 3);

  const missingReadFirst = validatePlan({
    base,
    breakeven: ECONOMIC,
    waves: [{ wave: 1, slices: [makeBrief({ read_first: ['src/does-not-exist.js'] })] }],
  }, { repo: dir });
  assert.equal(missingReadFirst.ok, false);
  assert.match(missingReadFirst.errors.join('\n'), /does not exist/);
});

test('verifySlice passes on clean, in-scope commit with green check and rejects dirty, empty, failing, and scope-drift slices', (t) => {
  const { dir, base } = initRepo(t);
  const wt = addWorktree(t, dir, 'worker/alpha', base);
  const brief = makeBrief();

  const noCommit = verifySlice({ repo: wt, base, brief });
  assert.equal(noCommit.ok, false);
  assert.equal(noCommit.violations[0].kind, 'no_commit');

  fs.writeFileSync(path.join(wt, 'src/alpha.js'), 'exports.value = 42;\n');
  const dirty = verifySlice({ repo: wt, base, brief });
  assert.equal(dirty.ok, false);
  assert.equal(dirty.violations[0].kind, 'dirty_worktree');

  git(wt, 'add', 'src/alpha.js');
  git(wt, 'commit', '-m', 'feat(alpha): add alpha');
  const passed = verifySlice({ repo: wt, base, brief });
  assert.equal(passed.ok, true);
  assert.deepEqual(passed.changed_files, ['src/alpha.js']);
  assert.equal(passed.check.exit_code, 0);

  fs.writeFileSync(path.join(wt, 'src/shared.js'), 'exports.version = 2;\n');
  git(wt, 'add', 'src/shared.js');
  git(wt, 'commit', '-m', 'oops: touched outside writable');
  const drifted = verifySlice({ repo: wt, base, brief });
  assert.equal(drifted.ok, false);
  assert.equal(drifted.violations[0].kind, 'scope_drift');
  assert.deepEqual(drifted.violations[0].out_of_scope, ['src/shared.js']);
  assert.equal(drifted.check, null);

  const wtFail = addWorktree(t, dir, 'worker/bad-check', base);
  fs.writeFileSync(path.join(wtFail, 'src/alpha.js'), 'exports.value = 99;\n');
  git(wtFail, 'add', 'src/alpha.js');
  git(wtFail, 'commit', '-m', 'feat(alpha): wrong value');
  const failedCheck = verifySlice({ repo: wtFail, base, brief });
  assert.equal(failedCheck.ok, false);
  assert.equal(failedCheck.violations[0].kind, 'check_failed');
  assert.equal(failedCheck.check.exit_code, 1);
});

test('verifySlice catches renames outside writable as scope_drift', (t) => {
  const { dir, base } = initRepo(t);
  const wt = addWorktree(t, dir, 'worker/rename', base);
  const brief = makeBrief({ writable: ['src/renamed.js'], check: [process.execPath, '-e', 'process.exit(0)'] });
  git(wt, 'mv', 'src/shared.js', 'src/renamed.js');
  git(wt, 'commit', '-m', 'sneaky rename from outside writable');
  const res = verifySlice({ repo: wt, base, brief });
  assert.equal(res.ok, false);
  assert.equal(res.violations[0].kind, 'scope_drift');
  assert.deepEqual(res.violations[0].out_of_scope, ['src/shared.js']);
});

test('mergeSlice serially integrates disjoint parallel worker trees and aborts cleanly on conflict', (t) => {
  const { dir, base } = initRepo(t);
  const wtA = addWorktree(t, dir, 'worker/a', base);
  const wtB = addWorktree(t, dir, 'worker/b', base);

  const briefA = makeBrief({
    slice_id: 'slice-a',
    writable: ['src/a.js'],
    check: [process.execPath, '-e', "if (require('./src/a.js').a !== 1) process.exit(1)"],
  });
  const briefB = makeBrief({
    slice_id: 'slice-b',
    writable: ['src/b.js'],
    check: [process.execPath, '-e', "if (require('./src/b.js').b !== 2) process.exit(1)"],
  });

  fs.writeFileSync(path.join(wtA, 'src/a.js'), 'exports.a = 1;\n');
  git(wtA, 'add', 'src/a.js');
  git(wtA, 'commit', '-m', 'feat(a): add a');

  fs.writeFileSync(path.join(wtB, 'src/b.js'), 'exports.b = 2;\n');
  git(wtB, 'add', 'src/b.js');
  git(wtB, 'commit', '-m', 'feat(b): add b');

  const mergedA = mergeSlice({ targetRepo: dir, sourceRepo: wtA, base, brief: briefA });
  assert.equal(mergedA.ok, true);
  assert.equal(mergedA.stage, 'merged');

  const mergedB = mergeSlice({ targetRepo: dir, sourceRepo: wtB, base, brief: briefB });
  assert.equal(mergedB.ok, true);
  assert.equal(fs.existsSync(path.join(dir, 'src/a.js')), true);
  assert.equal(fs.existsSync(path.join(dir, 'src/b.js')), true);

  const wtConflict = addWorktree(t, dir, 'worker/conflict', base);
  const briefC = makeBrief({
    slice_id: 'slice-c',
    writable: ['src/shared.js'],
    check: [process.execPath, '-e', 'process.exit(0)'],
  });
  fs.writeFileSync(path.join(dir, 'src/shared.js'), 'exports.version = 2;\n');
  git(dir, 'add', 'src/shared.js');
  git(dir, 'commit', '-m', 'mainline advance');

  fs.writeFileSync(path.join(wtConflict, 'src/shared.js'), 'exports.version = 999;\n');
  git(wtConflict, 'add', 'src/shared.js');
  git(wtConflict, 'commit', '-m', 'conflicting edit');

  const conflictRes = mergeSlice({ targetRepo: dir, sourceRepo: wtConflict, base, brief: briefC });
  assert.equal(conflictRes.ok, false);
  assert.equal(conflictRes.stage, 'merge');
  assert.equal(conflictRes.violations[0].kind, 'merge_conflict');
  assert.equal(git(dir, 'status', '--porcelain=v1'), '');
});

test('CLI validate-plan and verify-slice exit 0 on pass and 1 on fail-close violation', (t) => {
  const { dir, base } = initRepo(t);
  const planFile = path.join(dir, '.tmp-plan.json');
  t.after(() => fs.rmSync(planFile, { force: true }));
  fs.writeFileSync(planFile, JSON.stringify({
    base,
    breakeven: ECONOMIC,
    waves: [{ wave: 1, slices: [makeBrief()] }],
  }));
  const passRes = runCli(['validate-plan', '--plan', planFile, '--repo', dir]);
  assert.equal(passRes.exitCode, 0);
  assert.equal(passRes.output.ok, true);

  fs.writeFileSync(planFile, JSON.stringify({
    base,
    breakeven: ECONOMIC,
    waves: [{ wave: 1, slices: [makeBrief({ writable: ['src/*'] })] }],
  }));
  const failRes = runCli(['validate-plan', '--plan', planFile, '--repo', dir]);
  assert.equal(failRes.exitCode, 1);
  assert.equal(failRes.output.ok, false);
});

test('validatePlan enforces architect_budget via --start-base and blocks architect_over_scaffolding', (t) => {
  const { dir, base: startBase } = initRepo(t);
  const planFile = path.join(dir, '.tmp-budget-plan.json');
  t.after(() => fs.rmSync(planFile, { force: true }));

  const zeroDirect = validatePlan({
    base: startBase,
    breakeven: ECONOMIC,
    waves: [{ wave: 1, slices: [makeBrief()] }],
  }, { repo: dir, startBase });
  assert.equal(zeroDirect.ok, true);
  assert.equal(zeroDirect.architect_budget.files_changed, 0);
  assert.equal(zeroDirect.architect_budget.added_lines, 0);

  fs.writeFileSync(path.join(dir, 'src/types.js'), 'exports.kind = "ok";\n');
  git(dir, 'add', 'src/types.js');
  git(dir, 'commit', '-m', 'chore: tiny shared type');
  const smallBase = git(dir, 'rev-parse', 'HEAD');

  const withinBudget = validatePlan({
    base: smallBase,
    breakeven: ECONOMIC,
    waves: [{ wave: 1, slices: [makeBrief()] }],
  }, { repo: dir, startBase });
  assert.equal(withinBudget.ok, true);
  assert.equal(withinBudget.architect_budget.files_changed, 1);
  assert.equal(withinBudget.architect_budget.added_lines, 1);

  fs.writeFileSync(planFile, JSON.stringify({
    base: smallBase,
    breakeven: ECONOMIC,
    waves: [{ wave: 1, slices: [makeBrief()] }],
  }));
  const zeroCapFail = runCli(['validate-plan', '--plan', planFile, '--repo', dir, '--start-base', startBase, '--max-direct-files', '0']);
  assert.equal(zeroCapFail.exitCode, 1);
  assert.match(zeroCapFail.output.errors.join('\n'), /architect_over_scaffolding/);

  for (const name of ['f2.js', 'f3.js', 'f4.js']) {
    fs.writeFileSync(path.join(dir, 'src', name), `exports.name = "${name}";\n`);
  }
  git(dir, 'add', 'src/f2.js', 'src/f3.js', 'src/f4.js');
  git(dir, 'commit', '-m', 'feat: over-scaffolding');
  const bloatedBase = git(dir, 'rev-parse', 'HEAD');

  const tooManyFiles = validatePlan({
    base: bloatedBase,
    breakeven: ECONOMIC,
    waves: [{ wave: 1, slices: [makeBrief()] }],
  }, { repo: dir, startBase });
  assert.equal(tooManyFiles.ok, false);
  assert.equal(tooManyFiles.architect_budget.files_changed, 4);
  assert.match(tooManyFiles.errors.join('\n'), /architect_over_scaffolding/);

  const tooManyLines = validatePlan({
    base: smallBase,
    breakeven: ECONOMIC,
    waves: [{ wave: 1, slices: [makeBrief()] }],
  }, { repo: dir, startBase, maxDirectFiles: 5, maxDirectLines: 0 });
  assert.equal(tooManyLines.ok, false);
  assert.match(tooManyLines.errors.join('\n'), /architect_over_scaffolding/);
});

test('validatePlan allows Wave 2 read_first to reference files created in Wave 1 writable', (t) => {
  const { dir, base } = initRepo(t);
  const multiWave = validatePlan({
    base,
    breakeven: ECONOMIC,
    waves: [
      {
        wave: 1,
        slices: [makeBrief({ slice_id: 'w1-contracts', writable: ['src/contracts.js'] })],
      },
      {
        wave: 2,
        slices: [makeBrief({
          slice_id: 'w2-impl',
          writable: ['src/impl.js'],
          read_first: ['src/precedent.js', 'src/contracts.js'],
        })],
      },
    ],
  }, { repo: dir });
  assert.equal(multiWave.ok, true);
  assert.equal(multiWave.wave_count, 2);

  const missingInWave2 = validatePlan({
    base,
    breakeven: ECONOMIC,
    waves: [
      {
        wave: 1,
        slices: [makeBrief({ slice_id: 'w1-contracts', writable: ['src/contracts.js'] })],
      },
      {
        wave: 2,
        slices: [makeBrief({
          slice_id: 'w2-impl',
          writable: ['src/impl.js'],
          read_first: ['src/not-created.js'],
        })],
      },
    ],
  }, { repo: dir });
  assert.equal(missingInWave2.ok, false);
  assert.match(missingInWave2.errors.join('\n'), /does not exist/);
});

test('CLI render-prompt and --plan --slice eliminate duplicate per-slice JSON files', (t) => {
  const { dir, base } = initRepo(t);
  const wt = addWorktree(t, dir, 'worker/plan-slice', base);
  const planFile = path.join(dir, '.tmp-render-plan.json');
  t.after(() => fs.rmSync(planFile, { force: true }));

  const plan = {
    base,
    breakeven: ECONOMIC,
    waves: [{
      wave: 1,
      slices: [
        makeBrief({ slice_id: 'slice-a', writable: ['src/a.js'], check: [process.execPath, '-e', "if (require('./src/a.js').a !== 1) process.exit(1)"] }),
        makeBrief({ slice_id: 'slice-b', task_type: 'testing', writable: ['src/b.js'], check: [process.execPath, '-e', 'process.exit(0)'] }),
      ],
    }],
  };
  fs.writeFileSync(planFile, JSON.stringify(plan));

  const renderedWave = runCli(['render-prompt', '--plan', planFile, '--wave', '1']);
  assert.equal(renderedWave.exitCode, 0);
  assert.equal(renderedWave.output.slices.length, 2);
  assert.match(renderedWave.output.slices[0].prompt, /Mandatory Handback Contract/);
  assert.match(renderedWave.output.slices[0].prompt, /"slice_id":"slice-a"/);

  const renderedOne = runCli(['render-prompt', '--plan', planFile, '--slice', 'slice-b']);
  assert.equal(renderedOne.exitCode, 0);
  assert.equal(renderedOne.output.task_type, 'testing');
  assert.equal(renderedOne.output.title, '[Worker] slice-b');
  assert.equal(renderWorkerPrompt(plan.waves[0].slices[1], base), renderedOne.output.prompt);

  const renderedAutopilotTitle = runCli(['render-prompt', '--plan', planFile, '--slice', 'slice-b', '--title', '[Dev] JB-965 tests']);
  assert.equal(renderedAutopilotTitle.exitCode, 0);
  assert.equal(renderedAutopilotTitle.output.title, '[Dev] JB-965 tests');

  fs.writeFileSync(path.join(wt, 'src/a.js'), 'exports.a = 1;\n');
  git(wt, 'add', 'src/a.js');
  git(wt, 'commit', '-m', 'feat(a): add a');

  const verified = runCli(['verify-slice', '--repo', wt, '--base', base, '--plan', planFile, '--slice', 'slice-a']);
  assert.equal(verified.exitCode, 0);
  assert.equal(verified.output.ok, true);
});

test('mergeWave batch-merges disjoint slices, isolates blocked workers, and logs decisions.tsv', (t) => {
  const { dir, base } = initRepo(t);
  const wtA = addWorktree(t, dir, 'worker/wave-a', base);
  const wtB = addWorktree(t, dir, 'worker/wave-b', base);
  const decisionsFile = path.join(os.tmpdir(), `wd-decisions-${Date.now()}-${Math.random().toString(16).slice(2)}.tsv`);
  t.after(() => fs.rmSync(decisionsFile, { force: true }));

  const plan = {
    base,
    breakeven: ECONOMIC,
    waves: [{
      wave: 1,
      slices: [
        makeBrief({ slice_id: 'slice-a', writable: ['src/a.js'], check: [process.execPath, '-e', "if (require('./src/a.js').a !== 1) process.exit(1)"] }),
        makeBrief({ slice_id: 'slice-b', writable: ['src/b.js'], check: [process.execPath, '-e', "if (require('./src/b.js').b !== 2) process.exit(1)"] }),
        makeBrief({ slice_id: 'slice-blocked', writable: ['src/c.js'], check: [process.execPath, '-e', 'process.exit(0)'] }),
      ],
    }],
  };

  fs.writeFileSync(path.join(wtA, 'src/a.js'), 'exports.a = 1;\n');
  git(wtA, 'add', 'src/a.js');
  git(wtA, 'commit', '-m', 'feat(a): add a');

  fs.writeFileSync(path.join(wtB, 'src/b.js'), 'exports.b = 2;\n');
  git(wtB, 'add', 'src/b.js');
  git(wtB, 'commit', '-m', 'feat(b): add b');

  const res = mergeWave({
    targetRepo: dir,
    plan,
    wave: 1,
    results: [
      { slice_id: 'slice-a', repo: wtA, model: 'antigravity/gemini-4-hydrogen/high', attempt: 1, status: 'done', duration_ms: 1200, tokens: 4200 },
      { slice_id: 'slice-b', repo: wtB, model: 'codex/gpt-6.2-sol/low', attempt: 1, status: 'done', duration_ms: 900 },
      { slice_id: 'slice-blocked', repo: null, model: 'antigravity/gemini-4-hydrogen/high', attempt: 1, status: 'blocked', blocker: 'missing env var' },
    ],
    decisionsPath: decisionsFile,
  });

  assert.equal(res.ok, false);
  assert.equal(res.merged_count, 2);
  assert.equal(res.failed_count, 1);
  assert.equal(res.first_pass_count, 2);
  assert.equal(res.failed[0].violations[0].kind, 'worker_blocked');
  assert.equal(fs.existsSync(path.join(dir, 'src/a.js')), true);
  assert.equal(fs.existsSync(path.join(dir, 'src/b.js')), true);

  const tsv = fs.readFileSync(decisionsFile, 'utf8');
  assert.match(tsv, /slice-a.*tokens=4200/);
  assert.match(tsv, /slice-b.*tokens=Unknown/);
  assert.match(tsv, /slice-blocked.*worker_blocked: missing env var/);
});

test('validatePlan rejects non-hermetic repo hooks and warns on straggler_risk unless --strict-balance', () => {
  const hookPlan = {
    base: 'deadbeef',
    breakeven: ECONOMIC,
    waves: [{
      wave: 1,
      slices: [makeBrief({ slice_id: 'bad-hook', check: ['bash', 'tools/check-git.sh'] })],
    }],
  };
  const hookRes = validatePlan(hookPlan);
  assert.equal(hookRes.ok, false);
  assert.match(hookRes.errors.join('\n'), /non_hermetic_check/);

  const heavyPlan = {
    base: 'deadbeef',
    breakeven: ECONOMIC,
    waves: [{
      wave: 1,
      slices: [
        makeBrief({
          slice_id: 'ui-monolith',
          writable: ['a.tsx', 'b.tsx', 'c.tsx', 'd.tsx', 'e.tsx', 'f.css'],
          estimated_lines: 1629,
        }),
      ],
    }],
  };
  const softRes = validatePlan(heavyPlan);
  assert.equal(softRes.ok, true);
  assert.equal(softRes.warnings.length, 1);
  assert.match(softRes.warnings[0], /straggler_risk.*6 writable files.*estimated_lines=1629/);

  const strictRes = validatePlan(heavyPlan, { strictBalance: true });
  assert.equal(strictRes.ok, false);
  assert.match(strictRes.errors.join('\n'), /straggler_risk/);

  const prompt = renderWorkerPrompt(makeBrief({ slice_id: 'leaf-check' }), 'deadbeef');
  assert.match(prompt, /Local Action Check/);
  assert.match(prompt, /check-git\.sh/);
  assert.match(prompt, /Never treat temporary `t3\/\*` branch naming as a blocker/);
});

test('mergeWave computes makespan/straggler telemetry and logs Unknown instead of 0ms', (t) => {
  const { dir, base } = initRepo(t);
  const wtFast1 = addWorktree(t, dir, 'worker/fast-1', base);
  const wtFast2 = addWorktree(t, dir, 'worker/fast-2', base);
  const wtSlow = addWorktree(t, dir, 'worker/slow', base);
  const decisionsFile = path.join(os.tmpdir(), `wd-timing-${Date.now()}-${Math.random().toString(16).slice(2)}.tsv`);
  t.after(() => fs.rmSync(decisionsFile, { force: true }));

  const plan = {
    base,
    breakeven: ECONOMIC,
    waves: [{
      wave: 1,
      slices: [
        makeBrief({ slice_id: 'routes', writable: ['src/routes.js'], check: [process.execPath, '-e', 'process.exit(0)'] }),
        makeBrief({ slice_id: 'tests', writable: ['src/tests.js'], check: [process.execPath, '-e', 'process.exit(0)'] }),
        makeBrief({ slice_id: 'ui-monolith', writable: ['src/ui.js'], check: [process.execPath, '-e', 'process.exit(0)'] }),
      ],
    }],
  };

  for (const [wt, file] of [[wtFast1, 'src/routes.js'], [wtFast2, 'src/tests.js'], [wtSlow, 'src/ui.js']]) {
    fs.writeFileSync(path.join(wt, file), 'module.exports = 1;\n');
    git(wt, 'add', file);
    git(wt, 'commit', '-m', `feat: add ${file}`);
  }

  const res = mergeWave({
    targetRepo: dir,
    plan,
    wave: 1,
    results: [
      { slice_id: 'routes', repo: wtFast1, model: 'codex/gpt-6.2-sol/high', attempt: 1, status: 'done', duration_ms: 137000 },
      { slice_id: 'tests', repo: wtFast2, model: 'codex/gpt-6.2-sol/low', attempt: 1, status: 'done', duration_ms: 137000 },
      { slice_id: 'ui-monolith', repo: wtSlow, model: 'codex/gpt-6.2-sol/high', attempt: 1, status: 'done', duration_ms: 571000 },
    ],
    decisionsPath: decisionsFile,
  });

  assert.equal(res.ok, true);
  assert.equal(res.makespan_ms, 571000);
  assert.equal(res.median_duration_ms, 137000);
  assert.equal(res.straggler_ratio, 4.17);
  assert.deepEqual(res.stragglers, ['ui-monolith']);

  const zeroDecisions = path.join(os.tmpdir(), `wd-zero-${Date.now()}-${Math.random().toString(16).slice(2)}.tsv`);
  t.after(() => fs.rmSync(zeroDecisions, { force: true }));
  const zeroRes = mergeWave({
    targetRepo: dir,
    plan: { base, breakeven: ECONOMIC, waves: [{ wave: 1, slices: [makeBrief({ slice_id: 'zero-dur', writable: ['src/z.js'] })] }] },
    wave: 1,
    results: [{ slice_id: 'zero-dur', repo: null, model: 'test/m', attempt: 1, status: 'blocked', blocker: 'x', duration_ms: 0 }],
    decisionsPath: zeroDecisions,
  });
  assert.equal(zeroRes.makespan_ms, null);
  assert.match(fs.readFileSync(zeroDecisions, 'utf8'), /duration=Unknown/);
});

test('validatePlan rejects plans without breakeven or where parallel is not faster than one session', (t) => {
  const { dir, base } = initRepo(t);
  const plan = (breakeven) => ({ base, ...(breakeven && { breakeven }), waves: [{ wave: 1, slices: [makeBrief()] }] });
  assert.match(validatePlan(plan(null), { repo: dir }).errors.join('\n'), /breakeven: requires/);
  const uneconomic = validatePlan(plan({ direct_minutes: 20, parallel_minutes: 35 }), { repo: dir });
  assert.equal(uneconomic.ok, false);
  assert.match(uneconomic.errors.join('\n'), /uneconomic_parallelism.*implement directly/);
  assert.equal(validatePlan(plan(ECONOMIC), { repo: dir }).ok, true);
});

test('validatePlan honors config-forced execution instead of breakeven and pins every slice to the configured executor', (t) => {
  const { dir, base } = initRepo(t);
  const plan = (execution, taskType = 'implement') => ({ base, execution, waves: [{ wave: 1, slices: [makeBrief({ task_type: taskType })] }] });
  assert.equal(validatePlan(plan({ source: 'config', task: 'implement' }), { repo: dir }).ok, true);
  assert.match(validatePlan(plan({ source: 'config', task: 'implement' }, 'text'), { repo: dir }).errors.join('\n'), /executor_mismatch.*"implement"/);
  assert.match(validatePlan(plan({ source: 'guess', task: 'implement' }), { repo: dir }).errors.join('\n'), /execution: requires/);
});

test('classifyFailureOwner, retry_hint bounds, and mergeWave owner attribution fail-close properly', (t) => {
  const { classifyFailureOwner } = require('../scripts/gate.js');
  const { dir, base } = initRepo(t);

  assert.equal(classifyFailureOwner([{ kind: 'dirty_target' }, { kind: 'check_failed' }]), 'env');
  assert.equal(classifyFailureOwner([{ kind: 'merge_conflict' }, { kind: 'scope_drift' }]), 'coordinator');
  assert.equal(classifyFailureOwner([{ kind: 'scope_drift' }]), 'worker');

  const okHint = validatePlan({
    base,
    breakeven: ECONOMIC,
    waves: [{ wave: 1, slices: [makeBrief({ retry_hint: 'Prior attempt failed check: export validateUserEmail.' })] }],
  }, { repo: dir });
  assert.equal(okHint.ok, true);

  const tooLong = validatePlan({
    base,
    breakeven: ECONOMIC,
    waves: [{ wave: 1, slices: [makeBrief({ retry_hint: 'x'.repeat(1001) })] }],
  }, { repo: dir });
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.errors.join('\n'), /retry_hint_too_long/);

  const rendered = renderWorkerPrompt(makeBrief({ retry_hint: 'From brief' }), base);
  assert.match(rendered, /## Retry Context \(Prior Failure\)\nFrom brief/);

  const overridden = renderWorkerPrompt(makeBrief({ retry_hint: 'From brief' }), base, { retryHint: 'From CLI' });
  assert.match(overridden, /## Retry Context \(Prior Failure\)\nFrom CLI/);
  assert.throws(() => renderWorkerPrompt(makeBrief(), base, { retryHint: 'y'.repeat(1001) }), /retry_hint_too_long/);

  const decisionsFile = path.join(os.tmpdir(), `wd-owner-${Date.now()}-${Math.random().toString(16).slice(2)}.tsv`);
  t.after(() => fs.rmSync(decisionsFile, { force: true }));
  const waveRes = mergeWave({
    targetRepo: dir,
    plan: {
      base,
      breakeven: ECONOMIC,
      waves: [{
        wave: 1,
        slices: [
          makeBrief({ slice_id: 'missing-slice', writable: ['src/m.js'] }),
          makeBrief({ slice_id: 'blocked-slice', writable: ['src/b.js'] }),
        ],
      }],
    },
    wave: 1,
    results: [
      { slice_id: 'blocked-slice', repo: null, model: 'test/m', attempt: 1, status: 'blocked', blocker: 'brief ambiguous', failure_owner: 'coordinator' },
    ],
    decisionsPath: decisionsFile,
  });
  assert.equal(waveRes.ok, false);
  assert.equal(waveRes.failed.find((f) => f.slice_id === 'missing-slice').failure_owner, 'env');
  assert.equal(waveRes.failed.find((f) => f.slice_id === 'blocked-slice').failure_owner, 'coordinator');
  const tsv = fs.readFileSync(decisionsFile, 'utf8');
  assert.match(tsv, /missing-slice.*owner=env: missing_result/);
  assert.match(tsv, /blocked-slice.*owner=coordinator: worker_blocked/);
});
