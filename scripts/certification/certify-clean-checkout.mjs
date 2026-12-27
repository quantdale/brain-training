#!/usr/bin/env node
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = process.cwd();
const app = path.join(root, 'apps', 'mobile');

// INVARIANT: OPENSPEC_GATE_LABEL must stay byte-identical to .agent/GOVERNANCE.json and repository-integrity.yml.
const OPENSPEC_GATE_LABEL = '@fission-ai/openspec@1.9.0 validate --all --strict';
const OPENSPEC_GATE_PKG = '@fission-ai/openspec@1.9.0';
const OPENSPEC_GATE_ARGS = ['validate', '--all', '--strict'];

const EXPO_HERMETIC_GATE = { command: 'node', args: ['scripts/validate-expo-alignment.mjs'] };
const EXPO_HERMETIC_GATE_LABEL = 'scripts/validate-expo-alignment.mjs';
const EXPO_NETWORK_GATE_LABEL = 'expo-doctor';

const skipInstall = process.argv.includes('--skip-install');
// INVARIANT: --skip-install marks the run non-certifying so a skipped boundary can never report PASS.
const nonCertifyingOptions = skipInstall;
const selfTestMode = process.argv.includes('--self-test');
for (const a of process.argv.slice(2)) {
  if (a === '--skip-install' || a === '--self-test') continue;
  console.error(`${a.startsWith('-') ? 'Unknown option' : 'Unexpected argument'}: ${a}\n`);
  console.error('Usage: node scripts/certification/certify-clean-checkout.mjs [--self-test] [--skip-install]');
  process.exit(2);
}

function fail(message) {
  console.error(`certify-clean-checkout: FAIL — ${message}`);
  process.exitCode = 1;
}

function run(label, command, args, cwd = root, options = {}) {
  console.log(`\n== ${label} ==`);
  console.log(`$ (cd ${path.relative(root, cwd) || '.'} && ${command} ${args.join(' ')})`);
  const isWin = process.platform === 'win32';
  const resolvedCommand = isWin && (command === 'npm' || command === 'npx') ? `${command}.cmd` : command;
  const result = spawnSync(resolvedCommand, args, {
    cwd,
    stdio: 'inherit',
    env: process.env,
    shell: isWin,
    ...options,
  });
  if (result.error) {
    fail(`${label}: ${result.error.message}`);
    return false;
  }
  if (result.status !== 0) {
    console.error(`certify-clean-checkout: ${label} exited ${result.status ?? 'unknown'}`);
    return false;
  }
  return true;
}

// INVARIANT: Resolve a non-HEAD provenance base (PROVENANCE_BASE_REF > diverged origin/main > HEAD^) and fail closed on orphan history.
function resolveProvenanceBase({ envRef = process.env.PROVENANCE_BASE_REF, cwd = root } = {}) {
  const rev = (ref) => {
    const result = spawnSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], {
      cwd,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return result.status === 0 ? result.stdout.trim() : null;
  };
  if (envRef) {
    return rev(envRef)
      ? { base: envRef, source: 'PROVENANCE_BASE_REF' }
      : { base: null, source: `unresolvable PROVENANCE_BASE_REF '${envRef}'` };
  }
  const head = rev('HEAD');
  const origin = rev('origin/main');
  if (origin && (!head || origin !== head)) {
    return { base: 'origin/main', source: 'origin/main differs from HEAD' };
  }
  if (rev('HEAD^')) {
    return { base: 'HEAD^', source: 'origin/main equals HEAD' };
  }
  return { base: null, source: 'no non-HEAD base resolvable (no parent commit)' };
}

function selfTest() {
  const failures = [];
  const check = (name, condition, detail) => {
    if (!condition) failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  };
  const dir = mkdtempSync(path.join(tmpdir(), 'certify-base-'));
  const git = (args) => execFileSync('git', args, { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] });
  const commit = (message) => {
    writeFileSync(path.join(dir, 'file.txt'), `${message}\n`, { flag: 'a' });
    git(['add', '.']);
    git(['commit', '-q', '-m', message]);
  };
  try {
    git(['init', '-q']);
    git(['config', 'user.email', 'self-test@example.com']);
    git(['config', 'user.name', 'certify self-test']);
    commit('first');

    let resolved = resolveProvenanceBase({ envRef: null, cwd: dir });
    check('single commit fails closed', resolved.base === null, JSON.stringify(resolved));

    commit('second');
    resolved = resolveProvenanceBase({ envRef: null, cwd: dir });
    check('no origin/main falls back to HEAD^', resolved.base === 'HEAD^', JSON.stringify(resolved));

    git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    resolved = resolveProvenanceBase({ envRef: null, cwd: dir });
    check('origin/main == HEAD falls back to HEAD^', resolved.base === 'HEAD^', JSON.stringify(resolved));

    commit('third');
    resolved = resolveProvenanceBase({ envRef: null, cwd: dir });
    check('diverged origin/main is preferred', resolved.base === 'origin/main', JSON.stringify(resolved));

    resolved = resolveProvenanceBase({ envRef: 'HEAD', cwd: dir });
    check('explicit base wins', resolved.base === 'HEAD', JSON.stringify(resolved));
    resolved = resolveProvenanceBase({ envRef: 'does-not-exist', cwd: dir });
    check('unresolvable explicit base fails', resolved.base === null, JSON.stringify(resolved));
  } catch (error) {
    failures.push(`self-test setup failed — ${error.message}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  try {
    const selfSource = readFileSync(new URL(import.meta.url), 'utf8');
    check(
      'self source pins the declared OpenSpec gate',
      selfSource.includes(OPENSPEC_GATE_LABEL),
      `expected to contain ${OPENSPEC_GATE_LABEL}`,
    );
    check(
      'self source has no superseded OpenSpec pin',
      // INVARIANT: Build the superseded pin at runtime so this guard does not match its own source literal.
      !selfSource.includes(`@fission-ai/openspec@${'1.6.0'}`),
      'found the superseded pre-076-f pin',
    );
    const governancePath = path.join(root, '.agent', 'GOVERNANCE.json');
    if (existsSync(governancePath)) {
      const governance = readFileSync(governancePath, 'utf8');
      check(
        'governance declares the same OpenSpec gate',
        governance.includes(OPENSPEC_GATE_LABEL),
        `governance does not contain ${OPENSPEC_GATE_LABEL}`,
      );
    }
    const workflowPath = path.join(root, '.github', 'workflows', 'repository-integrity.yml');
    if (existsSync(workflowPath)) {
      const workflow = readFileSync(workflowPath, 'utf8');
      check(
        'Repository Integrity workflow runs the same OpenSpec gate',
        workflow.includes(OPENSPEC_GATE_LABEL),
        `workflow does not contain ${OPENSPEC_GATE_LABEL}`,
      );
    }
  } catch (error) {
    failures.push(`OpenSpec pin alignment check failed — ${error.message}`);
  }

  try {
    const selfSource = readFileSync(new URL(import.meta.url), 'utf8');
    check(
      'self source runs the declared hermetic Expo gate',
      selfSource.includes(`'expo alignment', ...EXPO_HERMETIC_GATE`)
        && selfSource.includes(EXPO_HERMETIC_GATE_LABEL),
      `expected a gate running ${EXPO_HERMETIC_GATE_LABEL}`,
    );
    check(
      'self source does not hard-gate the network expo-doctor',
      !selfSource.includes(`run('Expo Doctor', 'npx', ['${EXPO_NETWORK_GATE_LABEL}']`),
      'the composite still hard-gates the network expo-doctor',
    );
    const governancePath = path.join(root, '.agent', 'GOVERNANCE.json');
    if (existsSync(governancePath)) {
      const governance = readFileSync(governancePath, 'utf8');
      check(
        'governance declares expo-doctor as advisory/network-only',
        governance.includes('"expo-doctor-upstream-drift"')
          && governance.includes('"advisoryOnlyGates"'),
        'governance no longer classifies expo-doctor as an advisory/network gate',
      );
      check(
        'governance declares the hermetic expo-alignment gate on the push path',
        governance.includes('expo-alignment (scripts/validate-expo-alignment.mjs)'),
        'governance no longer lists the hermetic expo-alignment gate',
      );
    }
    const appCiPath = path.join(root, '.github', 'workflows', 'app-ci.yml');
    if (existsSync(appCiPath)) {
      const appCi = readFileSync(appCiPath, 'utf8');
      check(
        'App CI runs the hermetic expo-alignment gate',
        appCi.includes('node scripts/validate-expo-alignment.mjs'),
        'App CI no longer runs the hermetic expo-alignment gate',
      );
    }
  } catch (error) {
    failures.push(`Expo gate alignment check failed — ${error.message}`);
  }

  if (failures.length > 0) {
    for (const failure of failures) console.error(`certify self-test FAIL: ${failure}`);
    process.exitCode = 1;
    return;
  }
  console.log('certify-clean-checkout self-test: PASS (14 checks)');
}

function assertCleanPrerequisites() {
  const required = [
    '.agent/GOVERNANCE.json',
    'openspec/changes',
    'scripts/validate-repo-state.mjs',
    'apps/mobile/package.json',
    'apps/mobile/package-lock.json',
  ];
  for (const relative of required) {
    if (!existsSync(path.join(root, relative))) {
      fail(`missing clean-checkout prerequisite: ${relative}`);
      return false;
    }
  }

  const forbidden = [
    'node_modules',
    '.expo',
    'coverage',
    'apps/mobile/node_modules',
    'apps/mobile/.expo',
    'apps/mobile/android',
    'apps/mobile/ios',
  ];
  const present = forbidden.filter((relative) => existsSync(path.join(root, relative)));
  if (present.length > 0 && !skipInstall) {
    fail(`checkout is not clean; remove inherited/generated paths: ${present.join(', ')}`);
    return false;
  }
  return true;
}

function trackedMutation() {
  const result = spawnSync('git', ['status', '--short'], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) {
    fail('could not inspect tracked-file mutation with git status');
    return false;
  }
  const lines = result.stdout.trim();
  if (lines) {
    console.error('certify-clean-checkout: tracked/generated mutation detected:');
    console.error(lines);
    fail('clean certification mutated the checkout');
    return false;
  }
  console.log('tracked_mutation_after_clean_run=PASS');
  return true;
}

if (selfTestMode) {
  selfTest();
} else if (root !== path.resolve(root)) {
  fail('unexpected non-absolute working directory');
} else if (!assertCleanPrerequisites()) {
} else {
  const results = [];
  if (skipInstall) {
    console.warn('app npm ci=NOT_VALIDATED (--skip-install is diagnostic-only)');
  }
  if (!skipInstall) results.push(run('app npm ci', 'npm', ['ci', '--ignore-scripts'], app));
  results.push(run('repository state', 'node', ['scripts/validate-repo-state.mjs']));
  results.push(run('task ownership', 'node', ['scripts/validate-task-ownership.cjs']));
  results.push(run('OpenSpec', 'npx', ['--yes', OPENSPEC_GATE_PKG, ...OPENSPEC_GATE_ARGS]));
  results.push(run('registry', 'node', ['scripts/generate-game-registry.mjs', '--check']));
  const provenanceBase = resolveProvenanceBase();
  if (!provenanceBase.base) {
    fail(`provenance base unresolved: ${provenanceBase.source}`);
  } else {
    console.log(`\nprovenance base: ${provenanceBase.base} (${provenanceBase.source})`);
    results.push(run('provenance', 'node', ['scripts/validate-provenance.mjs', '--check', `--base=${provenanceBase.base}`]));
  }
  results.push(run('provenance self-test', 'node', ['scripts/validate-provenance.mjs', '--self-test']));
  results.push(run('offline boundary', 'node', ['scripts/validate-offline.mjs', '--check']));
  results.push(run('secret boundary', 'node', ['scripts/validate-secrets.mjs', '--check']));
  results.push(run('workflow hygiene', 'node', ['scripts/validate-workflows.mjs']));
  results.push(run('dependency audit', 'node', ['scripts/validate-dependency-audit.mjs']));
  results.push(run('affected-area map sync', 'node', ['scripts/validate-affected.mjs', '--check-sync']));
  results.push(run('runtime QA contract', 'node', ['scripts/qa/validate-runtime-qa-contract.mjs']));
  results.push(run('typecheck', 'npm', ['run', 'typecheck'], app));
  results.push(run('lint', 'npm', ['run', 'lint'], app));
  results.push(run('web export', 'npx', ['expo', 'export', '--platform', 'web'], app));
  results.push(run('expo alignment', EXPO_HERMETIC_GATE.command, EXPO_HERMETIC_GATE.args));
  results.push(trackedMutation());

  if (nonCertifyingOptions || results.some((result) => !result)) {
    fail('clean-checkout certification did not pass all required gates');
  } else {
    console.log('\ncertify-clean-checkout: PASS');
  }
}

if (process.exitCode) process.exit(process.exitCode);
