#!/usr/bin/env node
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const GAMES_DIR = join(REPO_ROOT, 'apps', 'mobile', 'src', 'games');
const ALLOWLIST_PATH = join(REPO_ROOT, '.agent', 'provenance-allowlist.json');
const ALLOWLIST_WARN_WINDOW_DAYS = 45;

const CHALLENGE_IDENTITY_PATTERNS = {
  generator: 'generator.ts',
  engine: 'engine.ts',
  contentPack: 'content/pack.json',
  contentBank: /^content\/.+\.ts$/,
  contentValidation: 'content-validation.ts',
  scoring: 'scoring.ts',
  difficulty: 'difficulty.ts',
};

function loadAllowlist() {
  if (!existsSync(ALLOWLIST_PATH)) {
    return {};
  }
  try {
    const parsed = JSON.parse(readFileSync(ALLOWLIST_PATH, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('allowlist root must be an object');
    }
    return parsed;
  } catch (error) {
    console.error(
      `provenance validator: failed to parse ${ALLOWLIST_PATH}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return null;
  }
}

function getChangedFiles(baseRef = 'origin/main') {
  try {
    execFileSync('git', ['rev-parse', '--verify', `${baseRef}^{commit}`], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const output = execFileSync('git', ['diff', '--name-only', baseRef, '--'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { ok: true, files: output.trim().split('\n').filter(Boolean) };
  } catch (error) {
    return {
      ok: false,
      files: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

// SAFETY: Read base files via execFileSync without invoking a shell.
function readBaseFile(baseRef, filePath) {
  try {
    return execFileSync('git', ['show', `${baseRef}:${filePath}`], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch {
    return null;
  }
}

function isChallengeIdentityFile(filePath, gameId) {
  // INVARIANT: Strip the full repo-root-relative prefix so exact identity-file checks match git diff paths.
  const prefix = `apps/mobile/src/games/${gameId}/`;
  const relativePath = filePath.startsWith(prefix)
    ? filePath.slice(prefix.length)
    : filePath;
  
  if (relativePath === CHALLENGE_IDENTITY_PATTERNS.generator) {
    return true;
  }
  if (relativePath === CHALLENGE_IDENTITY_PATTERNS.engine) {
    return true;
  }
  if (relativePath === CHALLENGE_IDENTITY_PATTERNS.contentPack) {
    return true;
  }
  if (CHALLENGE_IDENTITY_PATTERNS.contentBank.test(relativePath)) {
    return true;
  }
  if (relativePath === CHALLENGE_IDENTITY_PATTERNS.contentValidation) {
    return true;
  }
  if (relativePath === CHALLENGE_IDENTITY_PATTERNS.scoring) {
    return true;
  }
  if (relativePath === CHALLENGE_IDENTITY_PATTERNS.difficulty) {
    return true;
  }
  return false;
}

function parseSemver(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function compareSemver(a, b) {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) return null;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return left[index] > right[index] ? 1 : -1;
  }
  return 0;
}

// INVARIANT: Pack semver as MAJOR*1_000_000 + MINOR*1_000 + PATCH (matching @/sdk/version-pack) and reject components >= 1000.
function packSemver(value) {
  const parts = parseSemver(value);
  if (!parts) return null;
  const [major, minor, patch] = parts;
  if (minor >= 1000 || patch >= 1000) return null;
  return major * 1_000_000 + minor * 1_000 + patch;
}

function extractRelativeImports(sourceText) {
  const imports = [];
  const pattern = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.\.?\/[^'"]+)['"]/g;
  let match;
  while ((match = pattern.exec(sourceText)) !== null) {
    imports.push(match[1]);
  }
  return imports;
}

function resolveTransitiveIdentityGraph(gameId, readLocalFile = null) {
  const gameDir = join(GAMES_DIR, gameId);
  // INVARIANT: Exclude version metadata files so recording a bump never self-triggers drift.
  const VERSION_METADATA_FILES = new Set(['versions.ts', 'game.json']);
  const readRel =
    readLocalFile ??
    ((relPath) => {
      const full = join(gameDir, ...relPath.split('/'));
      return existsSync(full) ? readFileSync(full, 'utf8') : null;
    });

  const resolveImportTarget = (fromRel, spec) => {
    const fromDir = dirname(fromRel);
    const joined = (fromDir === '.' ? spec : `${fromDir}/${spec}`)
      .replace(/\\/g, '/');
    const segments = [];
    for (const part of joined.split('/')) {
      if (part === '' || part === '.') continue;
      if (part === '..') {
        if (segments.length === 0) return null;
        segments.pop();
      } else {
        segments.push(part);
      }
    }
    const base = segments.join('/');
    const candidates = [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      `${base}.json`,
      `${base}/index.ts`,
      `${base}/index.tsx`,
    ];
    for (const candidate of candidates) {
      if (readRel(candidate) !== null) return candidate;
    }
    return null;
  };

  const traceDomain = (entryFiles) => {
    const visited = new Set();
    const queue = [...entryFiles];
    while (queue.length > 0) {
      const rel = queue.shift();
      if (visited.has(rel)) continue;
      const content = readRel(rel);
      if (content === null) continue;
      visited.add(rel);
      if (rel.endsWith('.json')) continue;
      for (const spec of extractRelativeImports(content)) {
        const target = resolveImportTarget(rel, spec);
        if (target && !VERSION_METADATA_FILES.has(target) && !visited.has(target)) {
          queue.push(target);
        }
      }
    }
    return visited;
  };

  const contentEntries = ['content/pack.json', 'content-validation.ts'];
  if (!readLocalFile && existsSync(join(gameDir, 'content'))) {
    for (const entry of readdirSync(join(gameDir, 'content'))) {
      if (entry.endsWith('.ts')) contentEntries.push(`content/${entry}`);
    }
  }

  return {
    generator: traceDomain(['generator.ts', 'difficulty.ts']),
    scoring: traceDomain(['scoring.ts']),
    content: traceDomain(contentEntries),
    engine: traceDomain(['engine.ts']),
  };
}

function verifyCatalogProvenanceBehavior() {
  const errors = [];
  if (!existsSync(GAMES_DIR)) {
    return { ok: true, gamesChecked: 0, errors };
  }
  const gameDirs = readdirSync(GAMES_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();

  let gamesChecked = 0;
  for (const gameId of gameDirs) {
    const gameJsonPath = join(GAMES_DIR, gameId, 'game.json');
    const versionsPath = join(GAMES_DIR, gameId, 'versions.ts');
    if (!existsSync(gameJsonPath)) continue;
    gamesChecked += 1;

    let gameJson;
    try {
      gameJson = JSON.parse(readFileSync(gameJsonPath, 'utf8'));
    } catch {
      errors.push(`${gameId}: game.json is not valid JSON`);
      continue;
    }
    if (gameJson.id !== gameId) {
      errors.push(`${gameId}: game.json id '${gameJson.id}' does not match directory name`);
    }
    const versions = getGameVersions(gameId, 'current');
    if (!versions) {
      errors.push(`${gameId}: missing or malformed version metadata`);
      continue;
    }
    for (const [label, value] of [
      ['gameVersion', versions.gameVersion],
      ['generatorVersion', versions.generatorVersion],
      ['scoringVersion', versions.scoringVersion],
      ...(versions.contentVersion !== null ? [['contentVersion', versions.contentVersion]] : []),
    ]) {
      const packed = packSemver(value);
      if (packed === null || packed <= 0) {
        errors.push(`${gameId}: ${label} '${value}' does not pack to a positive collision-free SQLite integer`);
      }
    }
    const versionsText = readFileSync(versionsPath, 'utf8');
    if (!/export\s+function\s+versionToNumber\b/.test(versionsText)) {
      errors.push(`${gameId}: versions.ts must export versionToNumber`);
    }
  }

  return { ok: errors.length === 0, gamesChecked, errors };
}

function getGameVersions(gameId, source = 'current', baseRef = null) {
  const gameJsonPath = join(GAMES_DIR, gameId, 'game.json');
  const versionsPath = join(GAMES_DIR, gameId, 'versions.ts');

  const gameJsonText =
    source === 'current'
      ? existsSync(gameJsonPath)
        ? readFileSync(gameJsonPath, 'utf8')
        : null
      : readBaseFile(baseRef, `apps/mobile/src/games/${gameId}/game.json`);
  const versionsText =
    source === 'current'
      ? existsSync(versionsPath)
        ? readFileSync(versionsPath, 'utf8')
        : null
      : (readBaseFile(baseRef, `apps/mobile/src/games/${gameId}/versions.ts`) ??
          readBaseFile(baseRef, `apps/mobile/src/games/${gameId}/engine.ts`));

  if (gameJsonText === null || versionsText === null) return null;

  let gameJson;
  try {
    gameJson = JSON.parse(gameJsonText);
  } catch {
    return null;
  }
  if (!gameJson || typeof gameJson !== 'object' || Array.isArray(gameJson)) {
    return null;
  }

  const gameVersion = gameJson.gameVersion;
  const generatorVersion = gameJson.generatorVersion;
  const contentVersion = gameJson.contentVersion;
  const scoringMatch = versionsText.match(/SCORING_VERSION\s*=\s*['"]([^'"]+)['"]/);
  const scoringVersion = scoringMatch?.[1] ?? null;
  if (
    !parseSemver(gameVersion) ||
    !parseSemver(generatorVersion) ||
    (contentVersion !== null && !parseSemver(contentVersion)) ||
    !parseSemver(scoringVersion)
  ) {
    return null;
  }

  return { gameVersion, generatorVersion, contentVersion, scoringVersion };
}

function isValidAllowlistEntry(entry, now = new Date()) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  if (typeof entry.reason !== 'string' || entry.reason.trim() === '') return false;
  if (typeof entry.expires !== 'string') return false;
  const expiry = parseWaiverExpiry(entry.expires);
  return expiry !== null && expiry > now.getTime();
}

const ISO_DATE_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function parseWaiverExpiry(value) {
  const text = String(value).trim();
  const datePrefix = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]|$)/.exec(text);
  if (datePrefix) {
    const year = Number(datePrefix[1]);
    const month = Number(datePrefix[2]);
    const day = Number(datePrefix[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    if (text.length === datePrefix[0].length) return date.getTime();
  }
  const parsed = new Date(text).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function checkAllowlistFreshness(
  allowlist,
  now = new Date(),
  warnWindowDays = ALLOWLIST_WARN_WINDOW_DAYS,
) {
  const errors = [];
  const warnings = [];
  const nowTime = new Date(now).getTime();
  const warnWindowMs = warnWindowDays * 24 * 60 * 60 * 1000;
  let earliestExpiry = null;
  let earliestTime = Number.POSITIVE_INFINITY;

  for (const [path, entry] of Object.entries(allowlist ?? {})) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`INVALID_PROVENANCE_WAIVER: ${path} (entry must be an object)`);
      continue;
    }
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
      errors.push(`INVALID_PROVENANCE_WAIVER: ${path} (reason must be a non-empty string)`);
      continue;
    }
    if (typeof entry.owner !== 'string' || entry.owner.trim() === '') {
      errors.push(`INVALID_PROVENANCE_WAIVER: ${path} (owner must be a non-empty string)`);
      continue;
    }
    const expires = entry.expires;
    if (typeof expires !== 'string' || !ISO_DATE_PATTERN.test(expires.trim())) {
      errors.push(
        `INVALID_PROVENANCE_WAIVER: ${path} (expires must be a parseable ISO date: ${JSON.stringify(expires)})`,
      );
      continue;
    }
    const expiryTime = parseWaiverExpiry(expires);
    if (expiryTime === null) {
      errors.push(
        `INVALID_PROVENANCE_WAIVER: ${path} (expires must be a parseable ISO date: ${JSON.stringify(expires)})`,
      );
      continue;
    }
    if (expiryTime < earliestTime) {
      earliestTime = expiryTime;
      earliestExpiry = expires;
    }
    if (expiryTime <= nowTime) {
      errors.push(`EXPIRED_PROVENANCE_WAIVER: ${path}`);
      continue;
    }
    if (expiryTime - nowTime <= warnWindowMs) {
      warnings.push(`EXPIRING_SOON_PROVENANCE_WAIVER: ${path} (expires ${expires})`);
    }
  }

  return { errors, warnings, earliestExpiry };
}

function validate(baseRef = process.env.PROVENANCE_BASE_REF || 'origin/main', overrides = {}) {
  const loadAllowlistFn = overrides.loadAllowlist ?? loadAllowlist;
  const getChangedFilesFn = overrides.getChangedFiles ?? getChangedFiles;
  const getGameVersionsFn = overrides.getGameVersions ?? getGameVersions;
  const resolveIdentityGraphFn = overrides.resolveIdentityGraph ?? resolveTransitiveIdentityGraph;
  const runBehaviorCheck = overrides.runBehaviorCheck ?? (Object.keys(overrides).length === 0);
  const now = overrides.now ?? new Date();

  const allowlist = loadAllowlistFn();
  if (allowlist === null) {
    return { valid: false, drifts: [], message: 'Allowlist is malformed or unreadable' };
  }

  if (runBehaviorCheck) {
    const behavior = verifyCatalogProvenanceBehavior();
    if (!behavior.ok) {
      return {
        valid: false,
        drifts: [],
        behaviorErrors: behavior.errors,
        message: `Behavior-level provenance check failed (${behavior.errors.length} error(s) across ${behavior.gamesChecked} game(s))`,
        baseRef,
      };
    }
  }

  const changed = getChangedFilesFn(baseRef);
  if (!changed.ok) {
    return {
      valid: false,
      drifts: [],
      message: `Unable to resolve provenance base ${JSON.stringify(baseRef)}: ${changed.error}`,
    };
  }
  if (changed.files.length === 0) {
    return { valid: true, drifts: [], message: 'No changed files detected', baseRef };
  }
  
  const changedByGame = {};
  for (const file of changed.files) {
    const match = file.match(/^apps\/mobile\/src\/games\/([^/]+)\//);
    if (match) {
      const gameId = match[1];
      if (!changedByGame[gameId]) {
        changedByGame[gameId] = [];
      }
      changedByGame[gameId].push(file);
    }
  }
  
  const drifts = [];

  for (const [gameId, files] of Object.entries(changedByGame)) {
    const prefix = `apps/mobile/src/games/${gameId}/`;
    const graph = resolveIdentityGraphFn(gameId);
    const engineGraph = graph.engine ?? new Set();
    const relOf = (f) => (f.startsWith(prefix) ? f.slice(prefix.length) : f);
    const challengeFiles = files.filter((f) => {
      const rel = relOf(f);
      return (
        isChallengeIdentityFile(f, gameId) ||
        graph.generator.has(rel) ||
        graph.scoring.has(rel) ||
        graph.content.has(rel) ||
        engineGraph.has(rel)
      );
    });
    if (challengeFiles.length === 0) continue;

    const versions = getGameVersionsFn(gameId, 'current');
    const baseVersions = getGameVersionsFn(gameId, 'base', baseRef);
    if (!versions) {
      const gameDir = join(GAMES_DIR, gameId);
      const retiredFile = join(REPO_ROOT, 'apps', 'mobile', 'src', 'registry', 'retired.ts');
      const isRetiredTombstone =
        !existsSync(gameDir) &&
        existsSync(retiredFile) &&
        readFileSync(retiredFile, 'utf8').includes(`'${gameId}':`);
      if (isRetiredTombstone) continue;
      drifts.push({
        gameId,
        files: challengeFiles,
        currentVersions: null,
        baseVersions,
        needsGeneratorBump: false,
        needsContentBump: false,
        needsScoringBump: false,
        needsEngineBump: false,
        reason: 'Current game version metadata is missing or malformed',
      });
      continue;
    }

    const unlistedFiles = challengeFiles.filter(
      f => !isValidAllowlistEntry(allowlist[f], now),
    );
    if (unlistedFiles.length === 0) continue;

    const hasGeneratorChange = unlistedFiles.some((f) => {
      const rel = relOf(f);
      return rel === 'generator.ts' || rel === 'difficulty.ts' || graph.generator.has(rel);
    });
    const hasContentChange = unlistedFiles.some((f) => {
      const rel = relOf(f);
      return rel.includes('content/') || rel === 'content-validation.ts' || graph.content.has(rel);
    });
    const hasScoringChange = unlistedFiles.some((f) => {
      const rel = relOf(f);
      return rel === 'scoring.ts' || graph.scoring.has(rel);
    });
    const hasEngineChange = unlistedFiles.some((f) => {
      const rel = relOf(f);
      return rel === 'engine.ts' || engineGraph.has(rel);
    });

    const generatorComparison = baseVersions
      ? compareSemver(versions.generatorVersion, baseVersions.generatorVersion)
      : null;
    const contentComparison =
      baseVersions && versions.contentVersion !== null && baseVersions.contentVersion !== null
        ? compareSemver(versions.contentVersion, baseVersions.contentVersion)
        : null;
    const scoringComparison = baseVersions
      ? compareSemver(versions.scoringVersion, baseVersions.scoringVersion)
      : null;
    const generatorPackedIncrease =
      baseVersions &&
      packSemver(versions.generatorVersion) !== null &&
      packSemver(baseVersions.generatorVersion) !== null &&
      packSemver(versions.generatorVersion) > packSemver(baseVersions.generatorVersion);
    const scoringPackedIncrease =
      baseVersions &&
      packSemver(versions.scoringVersion) !== null &&
      packSemver(baseVersions.scoringVersion) !== null &&
      packSemver(versions.scoringVersion) > packSemver(baseVersions.scoringVersion);
    const generatorBumped =
      Boolean(baseVersions) &&
      generatorComparison !== null &&
      generatorComparison > 0 &&
      Boolean(generatorPackedIncrease);
    const contentBumped =
      Boolean(baseVersions) &&
      versions.contentVersion !== null &&
      baseVersions.contentVersion !== null &&
      contentComparison !== null &&
      contentComparison > 0;
    const scoringBumped =
      Boolean(baseVersions) &&
      versions.scoringVersion !== null &&
      baseVersions.scoringVersion !== null &&
      scoringComparison !== null &&
      scoringComparison > 0 &&
      Boolean(scoringPackedIncrease);

    const needsGeneratorBump = hasGeneratorChange && !generatorBumped;
    const needsContentBump = hasContentChange && !contentBumped;
    const needsScoringBump = hasScoringChange && !scoringBumped;
    const needsEngineBump = hasEngineChange && !generatorBumped && !scoringBumped;

    if (needsGeneratorBump || needsContentBump || needsScoringBump || needsEngineBump) {
      drifts.push({
        gameId,
        files: unlistedFiles,
        currentVersions: versions,
        baseVersions,
        needsGeneratorBump,
        needsContentBump,
        needsScoringBump,
        needsEngineBump,
        reason: baseVersions
          ? 'Challenge identity changed without a strictly increasing version'
          : 'Challenge identity file is new or its base version metadata is unavailable',
      });
    }
  }
  
  return {
    valid: drifts.length === 0,
    drifts,
    message: drifts.length === 0
      ? 'No provenance drift detected'
      : `Found ${drifts.length} game(s) with challenge identity changes without version bump`,
    baseRef,
  };
}

function selfTest() {
  const failures = [];
  let checkCount = 0;
  const check = (name, condition, detail) => {
    checkCount += 1;
    if (!condition) failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  };

  const memoryFiles = (files) => () => ({ ok: true, files });
  const versions =
    (generatorVersion, scoringVersion = '1.0.0') =>
    (gameId) => ({
      gameId,
      gameVersion: '1.0.0',
      generatorVersion,
      contentVersion: null,
      scoringVersion,
    });

  const drift = validate('fixture-base', {
    loadAllowlist: () => ({}),
    getChangedFiles: memoryFiles(['apps/mobile/src/games/memory/generator.ts']),
    getGameVersions: versions('1.0.0'),
  });
  check(
    'synthetic generator edit without bump fails closed',
    drift.valid === false &&
      drift.drifts.length === 1 &&
      drift.drifts[0].needsGeneratorBump === true,
    JSON.stringify(drift),
  );

  const bumped = validate('fixture-base', {
    loadAllowlist: () => ({}),
    getChangedFiles: memoryFiles(['apps/mobile/src/games/memory/generator.ts']),
    getGameVersions: (gameId, source) =>
      versions(source === 'base' ? '1.0.0' : '1.1.0')(gameId, source),
  });
  check('bumped generator version passes', bumped.valid === true, JSON.stringify(bumped));

  const readmeOnly = validate('fixture-base', {
    loadAllowlist: () => ({}),
    getChangedFiles: memoryFiles(['apps/mobile/src/games/memory/README.md']),
    getGameVersions: versions('1.0.0'),
  });
  check('non-identity file change passes', readmeOnly.valid === true, JSON.stringify(readmeOnly));

  const unresolved = validate('missing-base', {
    loadAllowlist: () => ({}),
    getChangedFiles: () => ({ ok: false, files: [], error: 'unknown revision' }),
    getGameVersions: versions('1.0.0'),
  });
  check(
    'unresolvable base fails closed',
    unresolved.valid === false && /Unable to resolve provenance base/.test(unresolved.message),
    JSON.stringify(unresolved),
  );

  const empty = validate('fixture-base', {
    loadAllowlist: () => ({}),
    getChangedFiles: () => ({ ok: true, files: [] }),
    getGameVersions: versions('1.0.0'),
  });
  check('empty diff is valid', empty.valid === true, JSON.stringify(empty));

  const FRESHNESS_TEST_NOW = new Date('2026-10-15T00:00:00.000Z');

  const farFuture = checkAllowlistFreshness(
    {
      'apps/mobile/src/games/memory/generator.ts': {
        reason: 'fixture',
        owner: 'fixture-owner',
        expires: '2099-01-01T00:00:00.000Z',
      },
    },
    FRESHNESS_TEST_NOW,
  );
  check(
    'far-future waiver is valid without warnings',
    farFuture.errors.length === 0 &&
      farFuture.warnings.length === 0 &&
      farFuture.earliestExpiry === '2099-01-01T00:00:00.000Z',
    JSON.stringify(farFuture),
  );

  const expiringSoon = checkAllowlistFreshness(
    {
      'apps/mobile/src/games/memory/generator.ts': {
        reason: 'fixture',
        owner: 'fixture-owner',
        expires: '2026-10-20T00:00:00.000Z',
      },
    },
    FRESHNESS_TEST_NOW,
  );
  check(
    'waiver expiring within 45 days warns without failing',
    expiringSoon.errors.length === 0 &&
      expiringSoon.warnings.length === 1 &&
      expiringSoon.warnings[0] ===
        'EXPIRING_SOON_PROVENANCE_WAIVER: apps/mobile/src/games/memory/generator.ts (expires 2026-10-20T00:00:00.000Z)',
    JSON.stringify(expiringSoon),
  );

  const expiredWaiver = checkAllowlistFreshness(
    {
      'apps/mobile/src/games/memory/generator.ts': {
        reason: 'fixture',
        owner: 'fixture-owner',
        expires: '2026-10-01T00:00:00.000Z',
      },
    },
    FRESHNESS_TEST_NOW,
  );
  check(
    'expired waiver is an error',
    expiredWaiver.errors.length === 1 &&
      expiredWaiver.errors[0] ===
        'EXPIRED_PROVENANCE_WAIVER: apps/mobile/src/games/memory/generator.ts',
    JSON.stringify(expiredWaiver),
  );

  const missingExpiry = checkAllowlistFreshness(
    { 'apps/mobile/src/games/memory/generator.ts': { reason: 'fixture', owner: 'fixture-owner' } },
    FRESHNESS_TEST_NOW,
  );
  check(
    'missing expires is an error',
    missingExpiry.errors.length === 1 &&
      missingExpiry.errors[0].startsWith(
        'INVALID_PROVENANCE_WAIVER: apps/mobile/src/games/memory/generator.ts',
      ),
    JSON.stringify(missingExpiry),
  );

  const missingOwner = checkAllowlistFreshness(
    {
      'apps/mobile/src/games/memory/generator.ts': {
        reason: 'fixture',
        expires: '2099-01-01T00:00:00.000Z',
      },
    },
    FRESHNESS_TEST_NOW,
  );
  check(
    'missing renewal owner is an error',
    missingOwner.errors.length === 1 &&
      missingOwner.errors[0].includes('owner must be a non-empty string'),
    JSON.stringify(missingOwner),
  );

  const impossibleDate = checkAllowlistFreshness(
    {
      'apps/mobile/src/games/memory/generator.ts': {
        reason: 'fixture',
        owner: 'fixture-owner',
        expires: '2027-02-30',
      },
    },
    FRESHNESS_TEST_NOW,
  );
  check(
    'impossible calendar date is an error',
    impossibleDate.errors.length === 1 &&
      impossibleDate.errors[0].startsWith('INVALID_PROVENANCE_WAIVER'),
    JSON.stringify(impossibleDate),
  );

  const impossibleDateTime = checkAllowlistFreshness(
    {
      'apps/mobile/src/games/memory/generator.ts': {
        reason: 'fixture',
        owner: 'fixture-owner',
        expires: '2027-02-30T00:00:00.000Z',
      },
    },
    FRESHNESS_TEST_NOW,
  );
  check(
    'impossible calendar date-time is an error',
    impossibleDateTime.errors.length === 1 &&
      impossibleDateTime.errors[0].startsWith('INVALID_PROVENANCE_WAIVER'),
    JSON.stringify(impossibleDateTime),
  );

  const shipped = loadAllowlist();
  const shippedFreshness = checkAllowlistFreshness(shipped ?? {}, new Date());
  check(
    'shipped allowlist loads with every waiver valid and unexpired',
    shipped !== null &&
      shippedFreshness.errors.length === 0 &&
      (Object.keys(shipped).length === 0 ||
        (typeof shippedFreshness.earliestExpiry === 'string' &&
          !Number.isNaN(Date.parse(shippedFreshness.earliestExpiry)))),
    JSON.stringify(shippedFreshness),
  );

  const helperGraph = resolveTransitiveIdentityGraph('synthetic', (rel) => {
    const files = {
      'generator.ts': "import { buildSeededBoard } from './puzzle-helper';\n",
      'puzzle-helper.ts': 'export function buildSeededBoard() { return []; }\n',
      'scoring.ts': "import { normalizeScore } from './score-helper';\n",
      'score-helper.ts': 'export function normalizeScore(x: number) { return x; }\n',
    };
    return files[rel] ?? null;
  });
  const transitiveGenDrift = validate('fixture-base', {
    loadAllowlist: () => ({}),
    getChangedFiles: memoryFiles(['apps/mobile/src/games/synthetic/puzzle-helper.ts']),
    getGameVersions: versions('1.0.0', '1.0.0'),
    resolveIdentityGraph: () => helperGraph,
  });
  check(
    'transitive generator helper edit without bump fails closed',
    transitiveGenDrift.valid === false &&
      transitiveGenDrift.drifts.length === 1 &&
      transitiveGenDrift.drifts[0].needsGeneratorBump === true,
    JSON.stringify(transitiveGenDrift),
  );

  const transitiveScoringDrift = validate('fixture-base', {
    loadAllowlist: () => ({}),
    getChangedFiles: memoryFiles(['apps/mobile/src/games/synthetic/score-helper.ts']),
    getGameVersions: versions('1.0.0', '1.0.0'),
    resolveIdentityGraph: () => helperGraph,
  });
  check(
    'transitive scoring helper edit without bump fails closed',
    transitiveScoringDrift.valid === false &&
      transitiveScoringDrift.drifts.length === 1 &&
      transitiveScoringDrift.drifts[0].needsScoringBump === true,
    JSON.stringify(transitiveScoringDrift),
  );

  check(
    'packSemver preserves strict monotonicity and rejects lane overflow',
    packSemver('1.0.0') === 1_000_000 &&
      packSemver('1.1.0') > packSemver('1.0.999') &&
      packSemver('1.1000.0') === null,
    JSON.stringify({ v1: packSemver('1.0.0'), overflow: packSemver('1.1000.0') }),
  );

  const studioGraph = resolveTransitiveIdentityGraph('synthetic-studio', (rel) => {
    const files = {
      'engine.ts':
        "export { SCORING_VERSION } from './versions';\nimport { buildRound } from './studio-helper';\n",
      'studio-helper.ts': 'export function buildRound() { return 1; }\n',
      'versions.ts': "export const SCORING_VERSION = '1.0.0';\n",
    };
    return files[rel] ?? null;
  });
  check(
    'studio engine graph includes local helper and excludes versions.ts',
    studioGraph.engine.has('engine.ts') &&
      studioGraph.engine.has('studio-helper.ts') &&
      !studioGraph.engine.has('versions.ts'),
    JSON.stringify([...studioGraph.engine]),
  );

  const studioEngineDrift = validate('fixture-base', {
    loadAllowlist: () => ({}),
    getChangedFiles: memoryFiles(['apps/mobile/src/games/synthetic-studio/engine.ts']),
    getGameVersions: versions('1.0.0', '1.0.0'),
    resolveIdentityGraph: () => studioGraph,
  });
  check(
    'studio engine.ts edit without version bump fails closed',
    studioEngineDrift.valid === false &&
      studioEngineDrift.drifts.length === 1 &&
      studioEngineDrift.drifts[0].needsEngineBump === true,
    JSON.stringify(studioEngineDrift),
  );

  const studioHelperDrift = validate('fixture-base', {
    loadAllowlist: () => ({}),
    getChangedFiles: memoryFiles(['apps/mobile/src/games/synthetic-studio/studio-helper.ts']),
    getGameVersions: versions('1.0.0', '1.0.0'),
    resolveIdentityGraph: () => studioGraph,
  });
  check(
    'transitive studio engine helper edit without bump fails closed',
    studioHelperDrift.valid === false &&
      studioHelperDrift.drifts.length === 1 &&
      studioHelperDrift.drifts[0].needsEngineBump === true,
    JSON.stringify(studioHelperDrift),
  );

  const studioBumpedGen = validate('fixture-base', {
    loadAllowlist: () => ({}),
    getChangedFiles: memoryFiles(['apps/mobile/src/games/synthetic-studio/engine.ts']),
    getGameVersions: (gameId, source) =>
      versions(source === 'base' ? '1.0.0' : '1.1.0', '1.0.0')(gameId, source),
    resolveIdentityGraph: () => studioGraph,
  });
  check(
    'studio engine.ts edit with generatorVersion bump passes',
    studioBumpedGen.valid === true,
    JSON.stringify(studioBumpedGen),
  );

  const studioBumpedScoring = validate('fixture-base', {
    loadAllowlist: () => ({}),
    getChangedFiles: memoryFiles(['apps/mobile/src/games/synthetic-studio/engine.ts']),
    getGameVersions: (gameId, source) =>
      versions('1.0.0', source === 'base' ? '1.0.0' : '1.0.1')(gameId, source),
    resolveIdentityGraph: () => studioGraph,
  });
  check(
    'studio engine.ts edit with SCORING_VERSION bump passes',
    studioBumpedScoring.valid === true,
    JSON.stringify(studioBumpedScoring),
  );

  const catalogBehavior = verifyCatalogProvenanceBehavior();
  check(
    'shipped game catalog passes behavior-level version packing and export checks',
    catalogBehavior.ok === true && catalogBehavior.gamesChecked > 0,
    JSON.stringify(catalogBehavior),
  );

  if (failures.length > 0) {
    for (const failure of failures) console.error(`provenance self-test FAIL: ${failure}`);
    process.exitCode = 1;
    return;
  }
  console.log(`provenance self-test: PASS (${checkCount} checks)`);
}

function generateAllowlist() {
  const allowlist = {};
  const gameDirs = existsSync(GAMES_DIR) ? 
    readdirSync(GAMES_DIR, { withFileTypes: true })
      .filter(e => e.isDirectory())
      .map(e => e.name) : [];
  
  const addedAt = new Date().toISOString();
  const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  for (const gameId of gameDirs) {
    const gameDir = join(GAMES_DIR, gameId);
    const files = [
      join(gameDir, 'generator.ts'),
      join(gameDir, 'engine.ts'),
      join(gameDir, 'content', 'pack.json'),
      join(gameDir, 'content-validation.ts'),
    ];
    
    for (const file of files) {
      if (existsSync(file)) {
        // INVARIANT: Use repo-relative forward-slash keys so allowlist paths match git output on Windows and POSIX.
        const relativePath = relative(REPO_ROOT, file).split(sep).join('/');
        allowlist[relativePath] = {
          reason: 'Temporary non-semantic edit; replace with a version bump before expiry',
          addedAt,
          expires,
        };
      }
    }
  }
  
  return allowlist;
}

function runAllowlistCheck(overrides = {}) {
  const loadAllowlistFn = overrides.loadAllowlist ?? loadAllowlist;
  const now = overrides.now ?? new Date();

  // INVARIANT: Fail closed when the allowlist file is missing instead of treating absence as zero waivers.
  if (!existsSync(ALLOWLIST_PATH)) {
    console.error(`provenance allowlist check: FAIL — allowlist file missing at ${ALLOWLIST_PATH}`);
    process.exit(1);
  }

  const allowlist = loadAllowlistFn();
  if (allowlist === null) {
    console.error('provenance allowlist check: FAIL — allowlist is malformed or unreadable');
    process.exit(1);
  }

  const { errors, warnings, earliestExpiry } = checkAllowlistFreshness(allowlist, now);
  for (const warning of warnings) console.log(warning);
  for (const error of errors) console.error(error);

  const entryCount = Object.keys(allowlist).length;
  const entryLabel = entryCount === 1 ? 'entry' : 'entries';
  if (errors.length > 0) {
    console.error(
      `provenance allowlist check: FAIL (${entryCount} ${entryLabel}; ${errors.length} error(s), ${warnings.length} warning(s))`,
    );
    process.exit(1);
  }
  console.log(
    `provenance allowlist check: OK (${entryCount} ${entryLabel}; earliest expiry ${
      earliestExpiry ?? 'none'
    })`,
  );
}

const checkOnly = process.argv.includes('--check');
const jsonOutput = process.argv.includes('--json');
const selfTestMode = process.argv.includes('--self-test');
const generateMode = process.argv.includes('--generate-allowlist');
const allowlistCheckMode = process.argv.includes('--check-allowlist');
const baseArg = process.argv.find(arg => arg.startsWith('--base='));
const baseRef = baseArg ? baseArg.slice('--base='.length) : undefined;
for (const a of process.argv.slice(2)) {
  const known = a === '--check' || a === '--json' || a === '--self-test'
    || a === '--generate-allowlist' || a === '--check-allowlist' || a.startsWith('--base=');
  if (!known) {
    console.error(`${a.startsWith('-') ? 'Unknown option' : 'Unexpected argument'}: ${a}\n`);
    console.error('Usage: node scripts/validate-provenance.mjs [--check] [--json] [--base=<ref>] [--self-test] [--generate-allowlist] [--check-allowlist]');
    process.exit(2);
  }
}

const runMain = () => {
  const result = validate(baseRef);

  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    if (result.valid) {
      console.log(`provenance validator: ${result.message}`);
    } else {
      console.error(`provenance validator: ${result.message}`);
      for (const drift of result.drifts) {
        console.error(`  ${drift.gameId}:`);
        console.error(`    Changed files: ${drift.files.join(', ')}`);
        if (drift.needsGeneratorBump) {
          console.error(`    Generator version bump needed (current: ${drift.currentVersions.generatorVersion})`);
        }
        if (drift.needsContentBump) {
          console.error(`    Content version bump needed (current: ${drift.currentVersions.contentVersion})`);
        }
        if (drift.needsScoringBump) {
          console.error(`    Scoring version bump needed (current: ${drift.currentVersions.scoringVersion})`);
        }
        if (drift.needsEngineBump) {
          console.error(
            `    Engine change requires bumping generatorVersion (current: ${drift.currentVersions.generatorVersion}) and/or SCORING_VERSION (current: ${drift.currentVersions.scoringVersion})`,
          );
        }
        if (drift.reason) {
          console.error(`    ${drift.reason}`);
        }
      }
    }
  }

  if (checkOnly && !result.valid) {
    process.exit(1);
  }
};

if (selfTestMode) {
  selfTest();
} else if (allowlistCheckMode) {
  runAllowlistCheck();
} else if (generateMode) {
  const allowlist = generateAllowlist();
  writeFileSync(ALLOWLIST_PATH, JSON.stringify(allowlist, null, 2));
  console.log(`provenance validator: wrote ${ALLOWLIST_PATH}`);
  process.exit(0);
} else {
  runMain();
}
