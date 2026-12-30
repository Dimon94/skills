#!/usr/bin/env node
'use strict';

// ==========================================================================
// L3
//   COORD: skills/worker-dispatch/scripts/gate.js
//   INPUT: Low-Freedom Brief / wave plan JSON + target/source git worktrees
//   OUTPUT: JSON verdict on stdout; exit 0 on pass, exit 1 on fail-close violation/error
//   POS: Deterministic fail-close contract script for Architect / Editor Split
//   TEST: node --test skills/worker-dispatch/tests/gate.test.js
// L4
//   IN: validate-plan (--plan <path|-> [--repo <dir>] [--start-base <sha>] [--max-direct-files <n>] [--max-direct-lines <n>] [--max-slice-files <n>] [--max-slice-lines <n>] [--strict-balance]),
//       render-prompt (--plan <path|-> (--slice <id> [--title <title>] [--retry-hint <text>] | --wave <n>)),
//       verify-slice (--repo <dir> --base <sha> (--brief <path|-> | --plan <path|-> --slice <id>) [--timeout-ms <ms>]),
//       merge-slice (--target <dir> --source <dir> --base <sha> (--brief <path|-> | --plan <path|-> --slice <id>) [--timeout-ms <ms>]),
//       merge-wave (--target <dir> --plan <path|-> --wave <n> --results <path|-> [--base <sha>] [--decisions <tsv>] [--timeout-ms <ms>])
//   OUT: { ok, ... } JSON; validate-plan includes warnings[] for straggler_risk; merge-wave includes makespan_ms, median_duration_ms, straggler_ratio, stragglers, and failure_owner (env|coordinator|worker) per failed slice; merge-slice/merge-wave leave target untouched on verify failure or conflict
//   INVARIANT: Same-wave writable sets are disjoint; Architect direct edits stay within budget; leaf brief.check never runs repo-wide branch/governance hooks; retry_hint <= 1000 chars (fail-close); any file outside writable fails close
//   FAIL: invalid_brief, retry_hint_too_long, non_hermetic_check, straggler_risk (with --strict-balance), architect_over_scaffolding, dirty_worktree, base_mismatch, no_commit, empty_diff, scope_drift,
//         check_failed, dirty_target, target_base_mismatch, fetch_failed, merge_conflict, missing_result,
//         worker_blocked, worker_failed, invalid_repo -> exit 1
//   TEST: node --test skills/worker-dispatch/tests/gate.test.js
// L5
//   PARAM: --timeout-ms positive integer ms (default 120000); --max-direct-files non-negative int (default 3);
//          --max-direct-lines non-negative int (default 250); --max-slice-files positive int (default 4);
//          --max-slice-lines positive int (default 500); retry_hint max 1000 chars; git/check buffers capped at 1 MiB; tails capped at 1200 chars
// ==========================================================================

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SLUG_RE = /^[a-z0-9][a-z0-9._-]*$/;
const TASK_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const GLOB_RE = /[*?[\]{}]/;
const REPO_POLICY_HOOK_RE = /(?:^|[\s/\\])(?:check-git|check-branch|check-governance|check-structure)(?:\.[a-z0-9]+)?(?:\b|$)/i;
const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_DIRECT_FILES = 3;
const DEFAULT_MAX_DIRECT_LINES = 250;
const DEFAULT_MAX_SLICE_FILES = 4;
const DEFAULT_MAX_SLICE_LINES = 500;
const MAX_RETRY_HINT_CHARS = 1000;
const MAX_OUTPUT_BYTES = 1024 * 1024;
const TAIL_CHARS = 1200;
const VALID_FAILURE_OWNERS = new Set(['env', 'coordinator', 'worker']);
const ENV_VIOLATIONS = new Set(['dirty_target', 'target_base_mismatch', 'fetch_failed', 'invalid_repo', 'missing_result']);
const COORDINATOR_VIOLATIONS = new Set(['invalid_brief', 'non_hermetic_check', 'base_mismatch', 'merge_conflict']);

function classifyFailureOwner(violations) {
  const kinds = (Array.isArray(violations) ? violations : []).map((v) => v?.kind).filter(Boolean);
  if (kinds.some((k) => ENV_VIOLATIONS.has(k))) return 'env';
  if (kinds.some((k) => COORDINATOR_VIOLATIONS.has(k))) return 'coordinator';
  return 'worker';
}

function validateRetryHint(raw, field = 'retry_hint') {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: `${field}: must be a non-empty string when provided` };
  }
  const trimmed = raw.trim();
  if (trimmed.length > MAX_RETRY_HINT_CHARS) {
    return { ok: false, error: `${field}: retry_hint_too_long (${trimmed.length} chars > ${MAX_RETRY_HINT_CHARS} max); condense to failure cause and concrete corrective constraint` };
  }
  return { ok: true, value: trimmed };
}

function normalizeRepoPath(raw, field) {
  if (typeof raw !== 'string' || !raw.trim() || raw !== raw.trim()) {
    return { error: `${field}: path must be a trimmed non-empty string` };
  }
  if (raw.includes('\0') || raw.includes('\\')) {
    return { error: `${field}: path "${raw}" must use POSIX forward slashes without NUL` };
  }
  if (raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) {
    return { error: `${field}: path "${raw}" must be repo-relative, not absolute` };
  }
  if (raw.endsWith('/')) {
    return { error: `${field}: path "${raw}" must be an exact file path, not a directory prefix` };
  }
  if (GLOB_RE.test(raw)) {
    return { error: `${field}: path "${raw}" must not contain glob wildcards` };
  }
  const segments = raw.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    return { error: `${field}: path "${raw}" must not contain empty, "." or ".." segments` };
  }
  return { path: raw };
}

function validateStringList(list, field, { allowEmpty = false } = {}) {
  if (!Array.isArray(list) || (!allowEmpty && list.length === 0)) {
    return { errors: [`${field}: must be a${allowEmpty ? 'n' : ' non-empty'} array of strings`], values: [] };
  }
  const errors = [];
  const values = [];
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (typeof item !== 'string' || !item.trim()) {
      errors.push(`${field}[${i}]: must be a non-empty string`);
    } else {
      values.push(item);
    }
  }
  return { errors, values };
}

function validatePathList(list, field, { allowEmpty = false, unique = false } = {}) {
  if (!Array.isArray(list) || (!allowEmpty && list.length === 0)) {
    return { errors: [`${field}: must be a${allowEmpty ? 'n' : ' non-empty'} array of repo-relative file paths`], paths: [] };
  }
  const errors = [];
  const paths = [];
  const seen = new Set();
  for (let i = 0; i < list.length; i += 1) {
    const res = normalizeRepoPath(list[i], `${field}[${i}]`);
    if (res.error) {
      errors.push(res.error);
      continue;
    }
    if (unique && seen.has(res.path)) {
      errors.push(`${field}[${i}]: duplicate path "${res.path}"`);
      continue;
    }
    seen.add(res.path);
    paths.push(res.path);
  }
  return { errors, paths };
}

function validateBrief(brief) {
  const errors = [];
  if (!brief || typeof brief !== 'object' || Array.isArray(brief)) {
    return { ok: false, errors: ['brief: must be a JSON object'] };
  }
  if (typeof brief.slice_id !== 'string' || !SLUG_RE.test(brief.slice_id)) {
    errors.push('slice_id: must match /^[a-z0-9][a-z0-9._-]*$/');
  }
  if (typeof brief.task_type !== 'string' || !TASK_RE.test(brief.task_type)) {
    errors.push('task_type: must be a lowercase ASCII slug (e.g. "implement", "text")');
  }
  if (typeof brief.goal !== 'string' || !brief.goal.trim()) {
    errors.push('goal: must be a non-empty string');
  }
  if (typeof brief.expected !== 'string' || !brief.expected.trim()) {
    errors.push('expected: must be a non-empty string');
  }

  const writable = validatePathList(brief.writable, 'writable', { allowEmpty: false, unique: true });
  const readFirst = validatePathList(brief.read_first, 'read_first', { allowEmpty: true, unique: true });
  const steps = validateStringList(brief.steps, 'steps', { allowEmpty: false });
  const forbidden = validateStringList(brief.forbidden, 'forbidden', { allowEmpty: false });
  const check = validateStringList(brief.check, 'check', { allowEmpty: false });
  if (check.errors.length === 0) {
    const joinedCheck = check.values.join(' ');
    if (REPO_POLICY_HOOK_RE.test(joinedCheck)) {
      errors.push(`check: non_hermetic_check "${joinedCheck}" invokes a repo-wide branch/governance hook; run Local Action Checks in worker slices and Integration Gates centrally after merge-wave`);
    }
  }
  let estimatedLines = null;
  if (brief.estimated_lines !== undefined && brief.estimated_lines !== null) {
    if (!Number.isInteger(brief.estimated_lines) || brief.estimated_lines <= 0) {
      errors.push('estimated_lines: must be a positive integer when provided');
    } else {
      estimatedLines = brief.estimated_lines;
    }
  }

  let sliceTitle = null;
  if (brief.title !== undefined && brief.title !== null) {
    if (typeof brief.title !== 'string' || !brief.title.trim()) {
      errors.push('title: must be a non-empty string when provided');
    } else {
      sliceTitle = brief.title.trim();
    }
  }

  const retryHintRes = validateRetryHint(brief.retry_hint, 'retry_hint');
  if (!retryHintRes.ok) errors.push(retryHintRes.error);

  errors.push(...writable.errors, ...readFirst.errors, ...steps.errors, ...forbidden.errors, ...check.errors);
  return {
    ok: errors.length === 0,
    errors,
    normalized: errors.length === 0
      ? {
        slice_id: brief.slice_id,
        task_type: brief.task_type,
        goal: brief.goal.trim(),
        writable: writable.paths,
        read_first: readFirst.paths,
        steps: steps.values,
        forbidden: forbidden.values,
        check: check.values,
        expected: brief.expected.trim(),
        ...(estimatedLines !== null ? { estimated_lines: estimatedLines } : {}),
        ...(sliceTitle !== null ? { title: sliceTitle } : {}),
        ...(retryHintRes.value !== null ? { retry_hint: retryHintRes.value } : {}),
      }
      : null,
  };
}

function runGit(repo, args) {
  return spawnSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    maxBuffer: MAX_OUTPUT_BYTES,
  });
}

function resolveCommit(repo, ref) {
  const res = runGit(repo, ['rev-parse', '--verify', `${ref}^{commit}`]);
  if (res.status !== 0) return null;
  return res.stdout.trim();
}

function parseNumstatZ(raw) {
  const entries = [];
  let idx = 0;
  while (idx < raw.length) {
    const nul = raw.indexOf('\0', idx);
    if (nul === -1) break;
    const header = raw.slice(idx, nul);
    idx = nul + 1;
    if (!header) continue;
    const tab1 = header.indexOf('\t');
    const tab2 = header.indexOf('\t', tab1 + 1);
    if (tab1 === -1 || tab2 === -1) continue;
    const addedRaw = header.slice(0, tab1);
    const added = addedRaw === '-' ? 0 : Number.parseInt(addedRaw, 10) || 0;
    let filePath = header.slice(tab2 + 1);
    if (filePath === '') {
      const oldEnd = raw.indexOf('\0', idx);
      if (oldEnd === -1) break;
      const newEnd = raw.indexOf('\0', oldEnd + 1);
      if (newEnd === -1) break;
      filePath = raw.slice(oldEnd + 1, newEnd);
      idx = newEnd + 1;
    }
    entries.push({ path: filePath, added });
  }
  return entries;
}

function checkArchitectBudget(repo, startBase, resolvedBase, maxDirectFiles, maxDirectLines) {
  const startSha = resolveCommit(repo, startBase);
  if (!startSha) {
    return {
      ok: false,
      errors: [`start_base: cannot resolve commit "${startBase}" in ${repo}`],
      budget: null,
    };
  }
  if (runGit(repo, ['merge-base', '--is-ancestor', startSha, resolvedBase]).status !== 0) {
    return {
      ok: false,
      errors: [`start_base: ${startSha} is not an ancestor of plan.base ${resolvedBase}`],
      budget: null,
    };
  }
  const diffRes = runGit(repo, ['diff', '--numstat', '-z', `${startSha}..${resolvedBase}`]);
  if (diffRes.status !== 0) {
    return {
      ok: false,
      errors: [`start_base: git diff failed: ${diffRes.stderr.trim() || 'unknown error'}`],
      budget: null,
    };
  }
  const entries = parseNumstatZ(diffRes.stdout);
  const files = entries.map((e) => e.path).sort();
  const addedLines = entries.reduce((sum, e) => sum + e.added, 0);
  const errors = [];
  if (files.length > maxDirectFiles || addedLines > maxDirectLines) {
    errors.push(
      `architect_over_scaffolding: direct edits from ${startSha}..${resolvedBase} touched ${files.length} files (+${addedLines} lines), exceeding budget (${maxDirectFiles} files, +${maxDirectLines} lines); move boilerplate/fixtures/tests/configs into Wave 1 worker slices`,
    );
  }
  return {
    ok: errors.length === 0,
    errors,
    budget: {
      ok: errors.length === 0,
      start_base: startSha,
      files_changed: files.length,
      added_lines: addedLines,
      max_files: maxDirectFiles,
      max_lines: maxDirectLines,
      files,
    },
  };
}

function validateWave(wave, waveIndex, seenSlices, priorWritable, repo, resolvedBase, balanceOpts) {
  const errors = [];
  const warnings = [];
  if (!wave || typeof wave !== 'object' || !Array.isArray(wave.slices) || wave.slices.length === 0) {
    return { errors: [`waves[${waveIndex}]: must contain a non-empty slices array`], warnings, wave: null, writable: [] };
  }
  const owners = new Map();
  const waveSlices = [];
  const waveWritable = [];
  for (let s = 0; s < wave.slices.length; s += 1) {
    const res = validateBrief(wave.slices[s]);
    if (!res.ok) {
      errors.push(...res.errors.map((err) => `waves[${waveIndex}].slices[${s}].${err}`));
      continue;
    }
    const slice = res.normalized;
    if (seenSlices.has(slice.slice_id)) {
      errors.push(`waves[${waveIndex}].slices[${s}].slice_id: duplicate slice_id "${slice.slice_id}"`);
    } else {
      seenSlices.add(slice.slice_id);
    }
    for (const file of slice.writable) {
      if (owners.has(file)) {
        errors.push(`waves[${waveIndex}]: write-set conflict on "${file}" between "${owners.get(file)}" and "${slice.slice_id}"`);
      } else {
        owners.set(file, slice.slice_id);
        waveWritable.push(file);
      }
    }
    if (repo && resolvedBase) {
      for (const rf of slice.read_first) {
        if (!priorWritable.has(rf) && runGit(repo, ['cat-file', '-e', `${resolvedBase}:${rf}`]).status !== 0) {
          errors.push(`waves[${waveIndex}].slices[${s}].read_first: "${rf}" does not exist at ${resolvedBase}`);
        }
      }
    }
    const overFiles = slice.writable.length > balanceOpts.maxSliceFiles;
    const overLines = slice.estimated_lines !== undefined && slice.estimated_lines > balanceOpts.maxSliceLines;
    if (overFiles || overLines) {
      const reasons = [];
      if (overFiles) reasons.push(`${slice.writable.length} writable files (target <= ${balanceOpts.maxSliceFiles})`);
      if (overLines) reasons.push(`estimated_lines=${slice.estimated_lines} (target <= ${balanceOpts.maxSliceLines})`);
      const msg = `waves[${waveIndex}].slices[${s}] (${slice.slice_id}): straggler_risk: ${reasons.join(', ')}; split along stable seams if high complexity or confirm low-complexity boilerplate/assets`;
      if (balanceOpts.strictBalance) errors.push(msg);
      else warnings.push(msg);
    }
    waveSlices.push(slice);
  }
  return { errors, warnings, wave: { wave: wave.wave ?? waveIndex + 1, slices: waveSlices }, writable: waveWritable };
}

// 并行要比一个会话直接做完更快才值得：parallel_minutes 已含交接、冷启动、合入和返工。
function checkBreakeven(breakeven) {
  const fields = ['direct_minutes', 'parallel_minutes'];
  if (!breakeven || typeof breakeven !== 'object' || fields.some(f => !(Number.isFinite(breakeven[f]) && breakeven[f] > 0))) {
    return ['breakeven: requires positive direct_minutes and parallel_minutes (wall-clock, parallel includes handoff and merge)'];
  }
  if (breakeven.parallel_minutes >= breakeven.direct_minutes) {
    return [`uneconomic_parallelism: parallel ${breakeven.parallel_minutes}min >= direct ${breakeven.direct_minutes}min; implement directly in this session`];
  }
  return [];
}

function checkExecution(plan) {
  const { execution } = plan;
  if (!execution || execution.source !== 'config' || typeof execution.task !== 'string' || !TASK_RE.test(execution.task)) {
    return ['execution: requires {"source": "config", "task": "<configured executor work id>"}'];
  }
  const slices = (Array.isArray(plan.waves) ? plan.waves : []).flatMap((wave) => (Array.isArray(wave?.slices) ? wave.slices : []));
  return slices
    .filter((slice) => slice?.task_type !== execution.task)
    .map((slice) => `executor_mismatch: slice ${slice?.slice_id} task_type "${slice?.task_type}" must be configured executor "${execution.task}"`);
}

function validatePlan(plan, {
  repo,
  startBase,
  maxDirectFiles = DEFAULT_MAX_DIRECT_FILES,
  maxDirectLines = DEFAULT_MAX_DIRECT_LINES,
  maxSliceFiles = DEFAULT_MAX_SLICE_FILES,
  maxSliceLines = DEFAULT_MAX_SLICE_LINES,
  strictBalance = false,
} = {}) {
  const errors = [];
  const warnings = [];
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    return { ok: false, errors: ['plan: must be a JSON object'], warnings };
  }
  if (typeof plan.base !== 'string' || !plan.base.trim() || /\s/.test(plan.base)) {
    errors.push('base: must be a non-empty git commit SHA or ref without whitespace');
  }
  if (!Array.isArray(plan.waves) || plan.waves.length === 0) {
    errors.push('waves: must be a non-empty array');
  }
  // 配置强制的执行转发（work.<id>.executor）替代 breakeven：转发是策略，不按墙钟判断。
  errors.push(...(plan.execution === undefined ? checkBreakeven(plan.breakeven) : checkExecution(plan)));

  let resolvedBase = null;
  let architectBudget = null;
  if (startBase && !repo) {
    errors.push('start_base: requires --repo <dir>');
  }
  if (repo && errors.length === 0) {
    resolvedBase = resolveCommit(repo, plan.base);
    if (!resolvedBase) {
      errors.push(`base: cannot resolve commit "${plan.base}" in ${repo}`);
    } else if (startBase) {
      const budgetRes = checkArchitectBudget(repo, startBase, resolvedBase, maxDirectFiles, maxDirectLines);
      errors.push(...budgetRes.errors);
      architectBudget = budgetRes.budget;
    }
  }

  const seenSlices = new Set();
  const priorWritable = new Set();
  const normalizedWaves = [];
  const balanceOpts = { maxSliceFiles, maxSliceLines, strictBalance };
  if (Array.isArray(plan.waves)) {
    for (let w = 0; w < plan.waves.length; w += 1) {
      const res = validateWave(plan.waves[w], w, seenSlices, priorWritable, repo, resolvedBase, balanceOpts);
      errors.push(...res.errors);
      warnings.push(...res.warnings);
      if (res.wave) normalizedWaves.push(res.wave);
      for (const file of res.writable) priorWritable.add(file);
    }
  }

  return {
    ok: errors.length === 0,
    base: resolvedBase || plan.base || null,
    wave_count: normalizedWaves.length,
    slice_count: seenSlices.size,
    ...(architectBudget ? { architect_budget: architectBudget } : {}),
    warnings,
    errors,
  };
}

function parseNameStatusZ(raw) {
  const tokens = raw.split('\0').filter((t) => t.length > 0);
  const files = new Set();
  for (let i = 0; i < tokens.length; i += 1) {
    const status = tokens[i];
    const code = status[0];
    if (code === 'R' || code === 'C') {
      if (i + 2 < tokens.length) {
        files.add(tokens[i + 1]);
        files.add(tokens[i + 2]);
      }
      i += 2;
    } else if (i + 1 < tokens.length) {
      files.add(tokens[i + 1]);
      i += 1;
    }
  }
  return [...files].sort();
}

function tailText(text) {
  if (!text) return '';
  return text.length > TAIL_CHARS ? text.slice(-TAIL_CHARS) : text;
}

function verifySlice({ repo, base, brief, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const checked = validateBrief(brief);
  if (!checked.ok) {
    return {
      ok: false,
      slice_id: brief?.slice_id || null,
      violations: [{ kind: 'invalid_brief', errors: checked.errors }],
    };
  }
  const spec = checked.normalized;
  const violations = [];

  const baseSha = resolveCommit(repo, base);
  if (!baseSha) {
    return {
      ok: false,
      slice_id: spec.slice_id,
      violations: [{ kind: 'base_mismatch', detail: `cannot resolve base commit "${base}" in ${repo}` }],
    };
  }
  const headSha = resolveCommit(repo, 'HEAD');
  if (!headSha) {
    return {
      ok: false,
      slice_id: spec.slice_id,
      violations: [{ kind: 'invalid_repo', detail: `cannot resolve HEAD in ${repo}` }],
    };
  }

  const statusRes = runGit(repo, ['status', '--porcelain=v1']);
  if (statusRes.status !== 0) {
    return {
      ok: false,
      slice_id: spec.slice_id,
      violations: [{ kind: 'invalid_repo', detail: statusRes.stderr.trim() || 'git status failed' }],
    };
  }
  const dirty = statusRes.stdout.split(/\r?\n/).filter(Boolean);
  if (dirty.length > 0) {
    violations.push({ kind: 'dirty_worktree', dirty });
  }

  const ancestorRes = runGit(repo, ['merge-base', '--is-ancestor', baseSha, headSha]);
  if (ancestorRes.status !== 0) {
    violations.push({ kind: 'base_mismatch', detail: `HEAD ${headSha} is not descended from base ${baseSha}` });
  } else if (headSha === baseSha) {
    violations.push({ kind: 'no_commit', detail: `HEAD matches base ${baseSha}; worker produced no commit` });
  }

  let changedFiles = [];
  if (violations.length === 0) {
    const diffRes = runGit(repo, ['diff', '--name-status', '-z', `${baseSha}..${headSha}`]);
    if (diffRes.status !== 0) {
      violations.push({ kind: 'invalid_repo', detail: diffRes.stderr.trim() || 'git diff failed' });
    } else {
      changedFiles = parseNameStatusZ(diffRes.stdout);
      if (changedFiles.length === 0) {
        violations.push({ kind: 'empty_diff', detail: `commits ${baseSha}..${headSha} produced zero net file changes` });
      } else {
        const allow = new Set(spec.writable);
        const outOfScope = changedFiles.filter((file) => !allow.has(file));
        if (outOfScope.length > 0) {
          violations.push({ kind: 'scope_drift', out_of_scope: outOfScope, writable: spec.writable });
        }
      }
    }
  }

  let checkReport = null;
  if (violations.length === 0) {
    const [cmd, ...args] = spec.check;
    const run = spawnSync(cmd, args, {
      cwd: repo,
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: MAX_OUTPUT_BYTES,
    });
    checkReport = {
      command: spec.check,
      exit_code: run.status,
      signal: run.signal || null,
      error: run.error ? run.error.message : null,
      stdout_tail: tailText(run.stdout),
      stderr_tail: tailText(run.stderr),
    };
    if (run.error || run.status !== 0) {
      violations.push({ kind: 'check_failed', check: checkReport });
    }
  }

  return {
    ok: violations.length === 0,
    slice_id: spec.slice_id,
    base: baseSha,
    head: headSha,
    changed_files: changedFiles,
    check: checkReport,
    violations,
  };
}

function mergeSlice({ targetRepo, sourceRepo, base, brief, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const verification = verifySlice({ repo: sourceRepo, base, brief, timeoutMs });
  if (!verification.ok) {
    return {
      ok: false,
      stage: 'verify',
      slice_id: verification.slice_id,
      violations: verification.violations,
      verification,
    };
  }

  const targetStatus = runGit(targetRepo, ['status', '--porcelain=v1']);
  if (targetStatus.status !== 0 || targetStatus.stdout.trim()) {
    return {
      ok: false,
      stage: 'merge',
      slice_id: verification.slice_id,
      violations: [{
        kind: 'dirty_target',
        dirty: targetStatus.stdout.split(/\r?\n/).filter(Boolean),
      }],
    };
  }

  const targetHeadBefore = resolveCommit(targetRepo, 'HEAD');
  if (!targetHeadBefore || runGit(targetRepo, ['merge-base', '--is-ancestor', verification.base, targetHeadBefore]).status !== 0) {
    return {
      ok: false,
      stage: 'merge',
      slice_id: verification.slice_id,
      violations: [{ kind: 'target_base_mismatch', detail: `target HEAD ${targetHeadBefore || 'Unknown'} does not contain base ${verification.base}` }],
    };
  }

  // Linked worktrees share objects; fetch only when sourceRepo is a separate clone.
  if (runGit(targetRepo, ['cat-file', '-e', `${verification.head}^{commit}`]).status !== 0) {
    const fetchRes = runGit(targetRepo, ['fetch', '--no-tags', sourceRepo, verification.head]);
    if (fetchRes.status !== 0) {
      return {
        ok: false,
        stage: 'merge',
        slice_id: verification.slice_id,
        violations: [{ kind: 'fetch_failed', detail: fetchRes.stderr.trim() || 'failed to fetch source commit' }],
      };
    }
  }

  const revList = runGit(targetRepo, ['rev-list', '--reverse', `${verification.base}..${verification.head}`]);
  const commits = revList.stdout.split(/\r?\n/).filter(Boolean);
  if (revList.status !== 0 || commits.length === 0) {
    return {
      ok: false,
      stage: 'merge',
      slice_id: verification.slice_id,
      violations: [{ kind: 'no_commit', detail: `no commits found in ${verification.base}..${verification.head}` }],
    };
  }

  const pick = runGit(targetRepo, ['cherry-pick', ...commits]);
  if (pick.status !== 0) {
    runGit(targetRepo, ['cherry-pick', '--abort']);
    return {
      ok: false,
      stage: 'merge',
      slice_id: verification.slice_id,
      violations: [{
        kind: 'merge_conflict',
        detail: tailText(pick.stderr || pick.stdout),
      }],
    };
  }

  const targetHeadAfter = resolveCommit(targetRepo, 'HEAD');
  return {
    ok: true,
    stage: 'merged',
    slice_id: verification.slice_id,
    base: verification.base,
    source_head: verification.head,
    target_head: targetHeadAfter,
    merged_commits: commits,
    changed_files: verification.changed_files,
    check: verification.check,
  };
}

function parseFlags(argv) {
  const command = argv[0];
  const flags = {};
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) throw new Error(`unexpected argument "${arg}"`);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[arg.slice(2)] = true;
    } else {
      flags[arg.slice(2)] = next;
      i += 1;
    }
  }
  return { command, flags };
}

function readJsonInput(sourcePath) {
  if (!sourcePath) throw new Error('missing JSON input path (or "-" for stdin)');
  const raw = sourcePath === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(sourcePath, 'utf8');
  return JSON.parse(raw);
}

function parseTimeout(raw) {
  if (raw === undefined) return DEFAULT_TIMEOUT_MS;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`--timeout-ms must be a positive integer, got "${raw}"`);
  return value;
}

function parseNonNegativeInt(raw, flagName, fallback) {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${flagName} must be a non-negative integer, got "${raw}"`);
  return value;
}

function findWaveInPlan(plan, waveNumber) {
  if (!plan || !Array.isArray(plan.waves)) throw new Error('plan.waves must be an array');
  const idx = plan.waves.findIndex((w, i) => Number(w?.wave ?? i + 1) === waveNumber);
  if (idx === -1) throw new Error(`wave ${waveNumber} not found in plan`);
  return { wave: plan.waves[idx], index: idx };
}

function findSliceInPlan(plan, sliceId) {
  if (!plan || !Array.isArray(plan.waves)) throw new Error('plan.waves must be an array');
  for (let w = 0; w < plan.waves.length; w += 1) {
    const slices = plan.waves[w]?.slices;
    if (!Array.isArray(slices)) continue;
    const match = slices.find((s) => s && s.slice_id === sliceId);
    if (match) return { slice: match, wave: Number(plan.waves[w].wave ?? w + 1) };
  }
  throw new Error(`slice "${sliceId}" not found in plan`);
}

function renderWorkerPrompt(brief, base, { retryHint } = {}) {
  const checked = validateBrief(brief);
  if (!checked.ok) {
    throw new Error(`invalid brief "${brief?.slice_id || 'unknown'}": ${checked.errors.join('; ')}`);
  }
  const s = checked.normalized;
  let effectiveRetryHint = s.retry_hint || null;
  if (retryHint !== undefined && retryHint !== null) {
    const hintCheck = validateRetryHint(retryHint, '--retry-hint');
    if (!hintCheck.ok) throw new Error(hintCheck.error);
    effectiveRetryHint = hintCheck.value;
  }
  const readFirstBlock = s.read_first.length > 0
    ? s.read_first.map((f) => `- \`${f}\``).join('\n')
    : '- (none)';
  const writableBlock = s.writable.map((f) => `- \`${f}\``).join('\n');
  const stepsBlock = s.steps.map((step, i) => `${i + 1}. ${step}`).join('\n');
  const forbiddenBlock = s.forbidden.map((item) => `- ${item}`).join('\n');
  const checkCmd = s.check.join(' ');
  const retrySection = effectiveRetryHint
    ? ['', '## Retry Context (Prior Failure)', effectiveRetryHint]
    : [];
  return [
    'You are a leaf executor in an Architect / Editor Split workflow. Follow the Low-Freedom Brief below literally with zero improvisation.',
    '',
    '## Environment Rules',
    `- You are already in an isolated worktree branched from \`${base}\`. Work in place; do not create another worktree or branch.`,
    '- You are a leaf executor; complete this slice independently without spawning subagents.',
    '- Edit ONLY files listed under `Writable Files`. Touching any other file fails the automated merge gate.',
    '- Your verification boundary is a **Local Action Check** inside this temporary `t3/*` worktree: run ONLY the `Acceptance Check` command below and commit your `Writable Files`. Do NOT run repository-wide Integration Gates or branch-name hooks (such as `check-git.sh`, governance, or full-repo structure checks); the Architect runs those centrally on the task branch after merging.',
    '',
    `## Slice: \`${s.slice_id}\``,
    `- Base commit: \`${base}\``,
    `- Goal: ${s.goal}`,
    ...retrySection,
    '',
    '## Read First (Precedents)',
    readFirstBlock,
    '',
    '## Writable Files (Strict Allowlist)',
    writableBlock,
    '',
    '## Exact Steps',
    stepsBlock,
    '',
    '## Forbidden',
    forbiddenBlock,
    '',
    '## Acceptance Check',
    'Run this exact command before committing:',
    `\`${checkCmd}\``,
    `Expected: ${s.expected}`,
    '',
    '## Mandatory Handback Contract',
    '1. If blocked by a missing decision, missing dependency, or unmet prerequisite, STOP without guessing or editing outside `Writable Files`, and return `status: blocked` with the exact blocker. Never treat temporary `t3/*` branch naming as a blocker.',
    '2. On success, ensure `git status --short` has no untracked junk or edits outside `Writable Files`, then commit authorized changes (`git add <writable files> && git commit -m "feat(<slice_id>): ..."`).',
    '3. Always end your reply with this exact fenced JSON block (even when blocked or failed):',
    '```json',
    `{"slice_id":"${s.slice_id}","status":"done|blocked|failed","worktree":"<pwd>","commit":"<git rev-parse HEAD or null>","check_exit_code":0,"blocker":null}`,
    '```',
  ].join('\n');
}

function appendDecisionRow(decisionsPath, { slice, decision, status, reason, evidence }) {
  const dir = path.dirname(decisionsPath);
  fs.mkdirSync(dir, { recursive: true });
  const sanitize = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  if (!fs.existsSync(decisionsPath)) {
    fs.writeFileSync(decisionsPath, 'timestamp\tslice\tdecision\tstatus\treason\tevidence\n', 'utf8');
  }
  const line = [
    new Date().toISOString(),
    sanitize(slice),
    sanitize(decision),
    sanitize(status),
    sanitize(reason),
    sanitize(evidence),
  ].join('\t');
  fs.appendFileSync(decisionsPath, `${line}\n`, 'utf8');
}

function computeWaveTiming(entries) {
  const valid = entries.filter((e) => Number.isFinite(e.duration_ms) && e.duration_ms > 0);
  if (valid.length === 0) {
    return { makespan_ms: null, median_duration_ms: null, straggler_ratio: null, stragglers: [] };
  }
  const sorted = [...valid].sort((a, b) => a.duration_ms - b.duration_ms);
  const makespanMs = Math.round(sorted[sorted.length - 1].duration_ms);
  const mid = Math.floor(sorted.length / 2);
  const medianMs = sorted.length % 2 === 1
    ? Math.round(sorted[mid].duration_ms)
    : Math.round((sorted[mid - 1].duration_ms + sorted[mid].duration_ms) / 2);
  if (valid.length < 2 || medianMs <= 0) {
    return { makespan_ms: makespanMs, median_duration_ms: medianMs, straggler_ratio: null, stragglers: [] };
  }
  const ratio = Number((makespanMs / medianMs).toFixed(2));
  const stragglers = sorted.filter((e) => e.duration_ms >= medianMs * 2).map((e) => e.slice_id);
  return { makespan_ms: makespanMs, median_duration_ms: medianMs, straggler_ratio: ratio, stragglers };
}

function mergeWave({ targetRepo, plan, wave, results, base, timeoutMs = DEFAULT_TIMEOUT_MS, decisionsPath }) {
  const planCheck = validatePlan(plan);
  if (!planCheck.ok) {
    return { ok: false, wave, errors: planCheck.errors, merged: [], failed: [] };
  }
  const waveEntry = findWaveInPlan(plan, wave).wave;
  if (!Array.isArray(results)) {
    throw new Error('results must be a JSON array of worker outcome objects');
  }
  const bySlice = new Map();
  for (const item of results) {
    if (item && typeof item.slice_id === 'string') bySlice.set(item.slice_id, item);
  }
  const effectiveBase = base || plan.base;
  const merged = [];
  const failed = [];
  const timingEntries = [];
  let firstPassCount = 0;

  for (const slice of waveEntry.slices) {
    const res = bySlice.get(slice.slice_id);
    const attempt = Number.isInteger(res?.attempt) && res.attempt > 0 ? res.attempt : 1;
    const modelTag = res?.model || 'Unknown';
    const taskTag = res?.task_type || slice.task_type;
    const validDurationMs = Number.isFinite(res?.duration_ms) && res.duration_ms > 0 ? Math.round(res.duration_ms) : null;
    const durTag = validDurationMs !== null ? `${validDurationMs}ms` : 'Unknown';
    const tokTag = res?.tokens !== undefined && res?.tokens !== null ? String(res.tokens) : 'Unknown';
    if (validDurationMs !== null) {
      timingEntries.push({ slice_id: slice.slice_id, duration_ms: validDurationMs });
    }

    const resolveOwner = (violations) => (
      typeof res?.failure_owner === 'string' && VALID_FAILURE_OWNERS.has(res.failure_owner)
        ? res.failure_owner
        : classifyFailureOwner(violations)
    );

    if (!res) {
      const violations = [{ kind: 'missing_result', detail: 'no worker result provided for slice' }];
      const failureOwner = classifyFailureOwner(violations);
      const failItem = { slice_id: slice.slice_id, attempt, failure_owner: failureOwner, violations };
      failed.push(failItem);
      if (decisionsPath) {
        appendDecisionRow(decisionsPath, {
          slice: slice.slice_id,
          decision: `work.${taskTag} ${modelTag} attempt=${attempt} missing`,
          status: 'fail',
          reason: `owner=${failureOwner}: missing_result duration=${durTag} tokens=${tokTag}`,
          evidence: 'none',
        });
      }
      continue;
    }

    if (res.status === 'blocked' || res.status === 'failed') {
      const kind = res.status === 'blocked' ? 'worker_blocked' : 'worker_failed';
      const violations = [{ kind, detail: res.blocker || `worker reported ${res.status}` }];
      const failureOwner = resolveOwner(violations);
      const failItem = { slice_id: slice.slice_id, attempt, failure_owner: failureOwner, violations };
      failed.push(failItem);
      if (decisionsPath) {
        appendDecisionRow(decisionsPath, {
          slice: slice.slice_id,
          decision: `work.${taskTag} ${modelTag} attempt=${attempt} ${res.status}`,
          status: 'fail',
          reason: `owner=${failureOwner}: ${kind}: ${res.blocker || res.status} duration=${durTag} tokens=${tokTag}`,
          evidence: res.repo || 'none',
        });
      }
      continue;
    }

    if (typeof res.repo !== 'string' || !res.repo.trim()) {
      const violations = [{ kind: 'invalid_repo', detail: 'worker result missing repo worktree path' }];
      const failureOwner = resolveOwner(violations);
      const failItem = { slice_id: slice.slice_id, attempt, failure_owner: failureOwner, violations };
      failed.push(failItem);
      if (decisionsPath) {
        appendDecisionRow(decisionsPath, {
          slice: slice.slice_id,
          decision: `work.${taskTag} ${modelTag} attempt=${attempt} invalid_repo`,
          status: 'fail',
          reason: `owner=${failureOwner}: missing repo path duration=${durTag} tokens=${tokTag}`,
          evidence: 'none',
        });
      }
      continue;
    }

    const outcome = mergeSlice({ targetRepo, sourceRepo: res.repo, base: effectiveBase, brief: slice, timeoutMs });
    if (outcome.ok) {
      merged.push({ ...outcome, attempt });
      if (attempt === 1) firstPassCount += 1;
      if (decisionsPath) {
        appendDecisionRow(decisionsPath, {
          slice: slice.slice_id,
          decision: `work.${taskTag} ${modelTag} attempt=${attempt} merged`,
          status: 'pass',
          reason: `gate.js merge-wave passed duration=${durTag} tokens=${tokTag}`,
          evidence: outcome.target_head,
        });
      }
    } else {
      const failureOwner = resolveOwner(outcome.violations);
      failed.push({ ...outcome, attempt, failure_owner: failureOwner });
      const kinds = (outcome.violations || []).map((v) => v.kind).join(',');
      if (decisionsPath) {
        appendDecisionRow(decisionsPath, {
          slice: slice.slice_id,
          decision: `work.${taskTag} ${modelTag} attempt=${attempt} rejected`,
          status: 'fail',
          reason: `owner=${failureOwner}: ${kinds || outcome.stage} duration=${durTag} tokens=${tokTag}`,
          evidence: res.repo,
        });
      }
    }
  }

  const total = waveEntry.slices.length;
  const timing = computeWaveTiming(timingEntries);
  return {
    ok: failed.length === 0,
    wave,
    base: effectiveBase,
    total_slices: total,
    merged_count: merged.length,
    failed_count: failed.length,
    first_pass_count: firstPassCount,
    first_pass_rate: total > 0 ? Number((firstPassCount / total).toFixed(4)) : 0,
    ...timing,
    merged,
    failed,
  };
}

function resolveBriefFromFlags(flags) {
  if (flags.brief) return readJsonInput(flags.brief);
  if (flags.plan && typeof flags.slice === 'string') {
    const plan = readJsonInput(flags.plan);
    return findSliceInPlan(plan, flags.slice).slice;
  }
  throw new Error('provide --brief <path|-> or --plan <path|-> --slice <slice_id>');
}

function parsePositiveInt(raw, flagName) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${flagName} must be a positive integer, got "${raw}"`);
  return value;
}

function runCli(argv) {
  const { command, flags } = parseFlags(argv);
  if (!command || command === '--help' || command === '-h') {
    return {
      exitCode: 0,
      output: { commands: ['validate-plan', 'render-prompt', 'verify-slice', 'merge-slice', 'merge-wave'] },
    };
  }
  if (command === 'validate-plan') {
    const plan = readJsonInput(flags.plan);
    const out = validatePlan(plan, {
      repo: typeof flags.repo === 'string' ? flags.repo : undefined,
      startBase: typeof flags['start-base'] === 'string' ? flags['start-base'] : undefined,
      maxDirectFiles: parseNonNegativeInt(flags['max-direct-files'], '--max-direct-files', DEFAULT_MAX_DIRECT_FILES),
      maxDirectLines: parseNonNegativeInt(flags['max-direct-lines'], '--max-direct-lines', DEFAULT_MAX_DIRECT_LINES),
      maxSliceFiles: flags['max-slice-files'] !== undefined ? parsePositiveInt(flags['max-slice-files'], '--max-slice-files') : DEFAULT_MAX_SLICE_FILES,
      maxSliceLines: flags['max-slice-lines'] !== undefined ? parsePositiveInt(flags['max-slice-lines'], '--max-slice-lines') : DEFAULT_MAX_SLICE_LINES,
      strictBalance: Boolean(flags['strict-balance']),
    });
    return { exitCode: out.ok ? 0 : 1, output: out };
  }
  if (command === 'render-prompt') {
    const plan = readJsonInput(flags.plan);
    if (typeof flags.slice === 'string') {
      const { slice, wave } = findSliceInPlan(plan, flags.slice);
      const title = typeof flags.title === 'string' && flags.title.trim()
        ? flags.title.trim()
        : (slice.title || `[Worker] ${slice.slice_id}`);
      const retryHint = typeof flags['retry-hint'] === 'string' ? flags['retry-hint'] : undefined;
      return {
        exitCode: 0,
        output: { ok: true, wave, slice_id: slice.slice_id, task_type: slice.task_type, title, base: plan.base, prompt: renderWorkerPrompt(slice, plan.base, { retryHint }) },
      };
    }
    if (flags.wave !== undefined) {
      const waveNum = parsePositiveInt(flags.wave, '--wave');
      const { wave } = findWaveInPlan(plan, waveNum);
      return {
        exitCode: 0,
        output: {
          ok: true,
          wave: waveNum,
          base: plan.base,
          slices: wave.slices.map((s) => ({
            slice_id: s.slice_id,
            task_type: s.task_type,
            title: s.title || `[Worker] ${s.slice_id}`,
            prompt: renderWorkerPrompt(s, plan.base),
          })),
        },
      };
    }
    throw new Error('render-prompt requires --plan <path|-> and either --slice <slice_id> or --wave <n>');
  }
  if (command === 'verify-slice') {
    if (typeof flags.repo !== 'string' || typeof flags.base !== 'string') {
      throw new Error('verify-slice requires --repo <dir> --base <sha> (--brief <path|-> | --plan <path|-> --slice <id>)');
    }
    const brief = resolveBriefFromFlags(flags);
    const out = verifySlice({ repo: flags.repo, base: flags.base, brief, timeoutMs: parseTimeout(flags['timeout-ms']) });
    return { exitCode: out.ok ? 0 : 1, output: out };
  }
  if (command === 'merge-slice') {
    if (typeof flags.target !== 'string' || typeof flags.source !== 'string' || typeof flags.base !== 'string') {
      throw new Error('merge-slice requires --target <dir> --source <dir> --base <sha> (--brief <path|-> | --plan <path|-> --slice <id>)');
    }
    const brief = resolveBriefFromFlags(flags);
    const out = mergeSlice({
      targetRepo: flags.target,
      sourceRepo: flags.source,
      base: flags.base,
      brief,
      timeoutMs: parseTimeout(flags['timeout-ms']),
    });
    return { exitCode: out.ok ? 0 : 1, output: out };
  }
  if (command === 'merge-wave') {
    if (typeof flags.target !== 'string' || !flags.plan || flags.wave === undefined || !flags.results) {
      throw new Error('merge-wave requires --target <dir> --plan <path|-> --wave <n> --results <path|-> [--base <sha>] [--decisions <tsv>]');
    }
    const plan = readJsonInput(flags.plan);
    const results = readJsonInput(flags.results);
    const waveNum = parsePositiveInt(flags.wave, '--wave');
    const out = mergeWave({
      targetRepo: flags.target,
      plan,
      wave: waveNum,
      results,
      base: typeof flags.base === 'string' ? flags.base : undefined,
      timeoutMs: parseTimeout(flags['timeout-ms']),
      decisionsPath: typeof flags.decisions === 'string' ? flags.decisions : undefined,
    });
    return { exitCode: out.ok ? 0 : 1, output: out };
  }
  throw new Error(`unknown command "${command}"`);
}

if (require.main === module) {
  try {
    const { exitCode, output } = runCli(process.argv.slice(2));
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    process.exit(exitCode);
  } catch (err) {
    process.stderr.write(`${JSON.stringify({ ok: false, error: err.message })}\n`);
    process.exit(1);
  }
}

module.exports = {
  normalizeRepoPath,
  classifyFailureOwner,
  validateBrief,
  validatePlan,
  findSliceInPlan,
  findWaveInPlan,
  renderWorkerPrompt,
  verifySlice,
  mergeSlice,
  mergeWave,
  runCli,
};
