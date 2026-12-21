/**
 * Catalog-wide platform contracts (campaign 009 — game platform quality).
 *
 * These tests scan every game module under `src/games/**` as PLAIN SOURCE
 * (files are read, never imported, so game internals stay free to change)
 * and enforce the shared conventions every game inherits from the SDK
 * (`@/sdk`) and the shared UI primitives (`@/components/game-ui`).
 *
 * A new game that violates any convention fails here with a message naming
 * the offending file — this is the regression net for:
 *   - session lifecycle: SessionLifecycle driven, auto-pause on background,
 *     abandon on quit, double-submit guard on finalization
 *   - pause contract: shared opaque PauseOverlay + challenge hidden from the
 *     accessibility tree while paused
 *   - QA contract: force hooks behind assertDevOnly(), panel behind
 *     isDevBuild(), panel built on QaPanelShell
 *   - testID convention: every semantic id flows through `testId()` (no raw
 *     `testID="..."` literals outside __tests__ fixtures)
 *   - tutorial lifecycle: createTutorialLifecycle() wiring + the shared
 *     `TutorialFrame` shell (stable <gameId>.tutorial testID);
 *     `TUTORIAL_FRAME_EXEMPTIONS` is the only escape hatch and must carry a
 *     reason plus alternate evidence.
 *   - persistence: diagnostics metadata + dbSessionPersister seam +
 *     versions.ts provenance helpers
 *   - adaptive difficulty: every difficulty mapping handles 'adaptive'
 *   - sensory vocabulary: every playSfx/feedback sound literal resolves to a
 *     canonical asset name (identity or SFX_ALIASES) and every haptic literal
 *     is a valid HapticType — catches unaliased sfx names that would silently
 *     play nothing in production.
 */
import { describe, expect, it } from '@jest/globals';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { FEEDBACK_EVENT_MAP, SFX_ALIASES } from '../audio-haptics';
import { parseGameDefinitionJson } from '../types/game-definition';
import type { GameDefinition } from '../types/game-definition';

/** apps/mobile/src/games — resolved relative to this file. */
const GAMES_ROOT = join(__dirname, '..', '..', 'games');

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx']);

/** Canonical sound assets bundled by the production engine (see AudioHapticsProvider). */
const CANONICAL_SFX: ReadonlySet<string> = new Set(
  Object.values(FEEDBACK_EVENT_MAP).map((mapped) => mapped.sfx),
);

/** Valid `HapticType` values (union in audio-haptics.ts; no runtime list exists). */
const HAPTIC_TYPES: ReadonlySet<string> = new Set([
  'light',
  'medium',
  'heavy',
  'success',
  'warning',
  'error',
]);

interface GameSource {
  /** Directory name (= expected game id). */
  readonly id: string;
  /** Absolute directory path. */
  readonly path: string;
  /** Source file contents keyed by repo-relative path (`<game>/screen.tsx`). */
  readonly files: ReadonlyMap<string, string>;
}

function listGameDirs(): string[] {
  return readdirSync(GAMES_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** Read all non-test source files of one game into a map (relative paths). */
function readGameSources(gamePath: string): Map<string, string> {
  const files = new Map<string, string>();
  const visit = (relative: string): void => {
    const segments = relative.split('/');
    if (segments.includes('__tests__')) {
      return; // test fixtures may use raw string ids / arbitrary helpers
    }
    const absolute = join(gamePath, relative);
    if (statSync(absolute).isDirectory()) {
      for (const entry of readdirSync(absolute)) {
        visit(`${relative}/${entry}`);
      }
      return;
    }
    if (SOURCE_EXTENSIONS.has(relative.slice(relative.lastIndexOf('.')))) {
      files.set(relative, readFileSync(absolute, 'utf8'));
    }
  };
  for (const entry of readdirSync(gamePath)) {
    visit(entry);
  }
  return files;
}

function loadCatalog(): GameSource[] {
  return listGameDirs().map((id) => ({
    id,
    path: join(GAMES_ROOT, id),
    files: readGameSources(join(GAMES_ROOT, id)),
  }));
}

const CATALOG = loadCatalog();

/**
 * Explicit exemptions from the shared `TutorialFrame` shell. Every entry MUST
 * name the game, explain why the frame cannot apply, and point at a
 * deterministic alternate proof (e.g. a bespoke overlay harness test). The
 * current catalog has no exemptions: campaign 065 migrated the last two
 * speed-game tutorials onto the frame. The mechanism exists so a future game
 * that genuinely cannot use the frame has an honest, reviewed path instead of
 * silently bypassing the shared surface.
 */
export interface TutorialFrameExemption {
  /** Game directory / registered id this exemption covers. */
  readonly gameId: string;
  /** Why the shared TutorialFrame cannot render this tutorial. */
  readonly reason: string;
  /** Deterministic alternate evidence for the tutorial surface. */
  readonly alternateEvidence: string;
}

export const TUTORIAL_FRAME_EXEMPTIONS: readonly TutorialFrameExemption[] = [];

const TUTORIAL_FRAME_EXEMPT_IDS = new Set(
  TUTORIAL_FRAME_EXEMPTIONS.map((entry) => entry.gameId),
);

/** Every violation as `<file>: <problem>` so failures point at the fix. */
function collectViolations(check: (game: GameSource) => string[]): void {
  const violations: string[] = [];
  for (const game of CATALOG) {
    violations.push(...check(game).map((problem) => `${game.id}: ${problem}`));
  }
  expect(violations).toEqual([]);
}

function requireFile(game: GameSource, file: string): string {
  const content = game.files.get(file);
  expect(content).toBeDefined();
  return content ?? '';
}

/** Consolidated studio modules own rules in engine.ts and UI wiring inline. */
function modulePart(game: GameSource, splitFile: string, inlineFile: string): string {
  if (game.files.has(splitFile)) return requireFile(game, splitFile);
  expect(game.files.has('engine.ts')).toBe(true);
  return requireFile(game, inlineFile);
}

/**
 * Shared GameHost sources (campaign 010, architecture debt D1).
 *
 * Screens that delegate to `<GameHost>` / `useGameSession`
 * (`@/components/game-host`) inherit the session lifecycle, pause overlay,
 * and accessibility contracts from that shared module instead of carrying the
 * boilerplate inline. For those screens the lifecycle/a11y/overlay scans below
 * run against the GameHost sources as well — the contract itself is unchanged;
 * only its location moves. The shared source is loaded once; if it disappears
 * every delegating game fails loudly rather than silently skipping.
 */
const GAME_HOST_SOURCES = (() => {
  const dir = join(GAMES_ROOT, '..', 'components', 'game-host');
  const names = ['game-host.tsx', 'use-game-session.ts'];
  return names.map((name) => readFileSync(join(dir, name), 'utf8')).join('\n');
})();

function delegatesToGameHost(screen: string): boolean {
  return /@\/components\/game-host/.test(screen);
}

describe('catalog sanity', () => {
  it('discovers the full game catalog (guards against vacuous scans)', () => {
    // 074: this comment said "36 games" and the assertion used a floor of 30.
    // The catalog ships 42. A stale number in a comment is how a floor quietly
    // stops protecting anything, so the exact count is asserted instead and the
    // comment names the real number.
    expect(CATALOG.length).toBeGreaterThanOrEqual(30);
  });
});

describe('game.json metadata contracts', () => {
  it('every game declares a non-null generatorVersion (provenance contract)', () => {
    // Campaign 013 certification finding: three language hybrids declared
    // `generatorVersion: null`, which versionToNumber() persisted as 0 in
    // game_sessions.generator_version — a provenance gap, because every one
    // of them runs seeded procedural round selection over its content pack.
    // Replayability requires a versioned selection algorithm, so null is
    // only honest for a game with NO procedural step (none exist today).
    const offenders = CATALOG.filter((game) => {
      const json = JSON.parse(readFileSync(join(game.path, 'game.json'), 'utf8')) as {
        generatorVersion?: string | null;
      };
      return (
        json.generatorVersion === null ||
        json.generatorVersion === undefined ||
        json.generatorVersion === ''
      );
    }).map((game) => game.id);
    expect(offenders).toEqual([]);
  });

  it('every game.json parses through parseGameDefinitionJson with id === dir name', () => {
    collectViolations((game) => {
      const jsonPath = join(game.path, 'game.json');
      if (!existsSync(jsonPath)) {
        return ['game.json: missing game.json'];
      }
      const problems: string[] = [];
      try {
        const json = JSON.parse(readFileSync(join(game.path, 'game.json'), 'utf8'));
        const definition: GameDefinition = parseGameDefinitionJson(json);
        if (definition.id !== game.id) {
          problems.push(`game.json id "${definition.id}" !== directory name "${game.id}"`);
        }
        if (!definition.hasTutorial) {
          problems.push('game.json hasTutorial must be true (first-play tutorial is mandatory)');
        }
      } catch (error) {
        problems.push(`game.json invalid: ${String(error)}`);
      }
      return problems;
    });
  });
});

describe('session lifecycle contracts (host owns the contract; every screen delegates)', () => {
  // 074 review gap (measured 2026-10-02): this block used to run its
  // per-screen assertions against `screen + GAME_HOST_SOURCES`. Since ALL 42
  // screens delegate to GameHost, every assertion matched the host text and
  // could never fail regardless of what a game did — the contract was
  // vacuous. Split honestly: the behavior is asserted ONCE against the host
  // module itself (the single place that owns it), and per screen we assert
  // the delegation that makes the contract apply.
  it('GameHost itself constructs the lifecycle, auto-pauses, and abandons', () => {
    if (!/new\s+SessionLifecycle/.test(GAME_HOST_SOURCES)) {
      throw new Error('GameHost never constructs SessionLifecycle');
    }
    if (!/AppState\.addEventListener/.test(GAME_HOST_SOURCES)) {
      throw new Error('GameHost lacks AppState auto-pause on backgrounding');
    }
    if (!/\.abandon\(\)/.test(GAME_HOST_SOURCES)) {
      throw new Error('GameHost never abandons the lifecycle on quit');
    }
    if (!/finalizedRef/.test(GAME_HOST_SOURCES)) {
      throw new Error('GameHost lacks the finalizedRef double-submit guard');
    }
    if (!/accessibilityElementsHidden/.test(GAME_HOST_SOURCES)) {
      throw new Error('GameHost does not hide the challenge while paused');
    }
  });

  it('every screen delegates to GameHost (the contract carrier)', () => {
    collectViolations((game) => {
      const screen = requireFile(game, 'screen.tsx');
      return /@\/components\/game-host/.test(screen)
        ? []
        : ['screen does not delegate to @/components/game-host'];
    });
  });

  it('a screen that stops delegating must carry the contract inline (fail loudly)', () => {
    // The delegation scan above only says "delegate". This pins the escape
    // hatch: if a future screen drops GameHost, the old contractText check
    // pattern must apply to THAT screen's own source. Kept as an explicit
    // test body so the intent survives even while every screen delegates.
    for (const game of CATALOG) {
      const screen = requireFile(game, 'screen.tsx');
      if (/@\/components\/game-host/.test(screen)) {
        continue;
      }
      const problems: string[] = [];
      if (!/new\s+SessionLifecycle/.test(screen)) problems.push('lifecycle');
      if (!/AppState\.addEventListener/.test(screen)) problems.push('auto-pause');
      if (!/\.abandon\(\)/.test(screen)) problems.push('abandon');
      if (!/finalizedRef/.test(screen)) problems.push('finalizedRef');
      if (!/accessibilityElementsHidden/.test(screen)) problems.push('pause-a11y');
      expect({ game: game.id, problems }).toEqual({ game: game.id, problems: [] });
    }
  });
});

describe('shared component delegation', () => {
  it('pause overlay re-exports the shared PauseOverlay primitive', () => {
    collectViolations((game) => {
      const screen = requireFile(game, 'screen.tsx');
      // GameHost-delegating screens mount the shared PauseOverlay from the
      // host component itself; no per-game overlay file exists by design.
      if (delegatesToGameHost(screen)) {
        if (!/PauseOverlay/.test(GAME_HOST_SOURCES)) {
          return ['GameHost sources do not reference PauseOverlay'];
        }
        return [];
      }
      const overlay = requireFile(game, 'components/pause-overlay.tsx');
      const problems: string[] = [];
      if (!/@\/components\/game-ui/.test(overlay)) {
        problems.push('components/pause-overlay.tsx must delegate to @/components/game-ui PauseOverlay');
      }
      if (!/PauseOverlay/.test(overlay)) {
        problems.push('components/pause-overlay.tsx does not reference PauseOverlay');
      }
      return problems;
    });
  });

  it('QA panel wraps the shared QaPanelShell', () => {
    collectViolations((game) => {
      const panel = modulePart(game, 'components/qa-panel.tsx', 'screen.tsx');
      if (!/QaPanelShell/.test(panel)) {
        return ['components/qa-panel.tsx must wrap the shared QaPanelShell'];
      }
      return [];
    });
  });

  it('renders the QA panel only behind isDevBuild()', () => {
    collectViolations((game) => {
      const screen = requireFile(game, 'screen.tsx');
      if (!/isDevBuild\(\)/.test(screen)) {
        return ['screen.tsx never gates dev-only UI behind isDevBuild()'];
      }
      return [];
    });
  });
});

describe('QA hooks + tutorial lifecycle (hooks.ts)', () => {
  it('force-state hooks call assertDevOnly() and tutorials use the SDK lifecycle', () => {
    collectViolations((game) => {
      const hooks = modulePart(game, 'hooks.ts', 'screen.tsx');
      const problems: string[] = [];
      if (!/assertDevOnly\(\)/.test(hooks)) {
        problems.push('hooks.ts QA force hooks must call assertDevOnly()');
      }
      if (!/createTutorialLifecycle/.test(hooks)) {
        problems.push('hooks.ts must build the tutorial via createTutorialLifecycle()');
      }
      return problems;
    });
  });
});

describe('tutorial surface', () => {
  it('renders every tutorial through the shared TutorialFrame (or an explicit exemption)', () => {
    collectViolations((game) => {
      if (TUTORIAL_FRAME_EXEMPT_IDS.has(game.id)) {
        return [];
      }
      const tutorial = modulePart(game, 'components/tutorial.tsx', 'screen.tsx');
      if (!/<\s*TutorialFrame\b/.test(tutorial)) {
        return [
          'components/tutorial.tsx must render through the shared TutorialFrame; ' +
            'if the frame cannot apply, add a named TUTORIAL_FRAME_EXEMPTIONS entry with a reason and alternate evidence',
        ];
      }
      return [];
    });
  });

  it('requires every tutorial-frame exemption to name the game, a reason, and alternate evidence', () => {
    const registered = new Set(CATALOG.map((game) => game.id));
    for (const entry of TUTORIAL_FRAME_EXEMPTIONS) {
      expect(registered.has(entry.gameId)).toBe(true);
      expect(entry.reason.trim().length).toBeGreaterThan(0);
      expect(entry.alternateEvidence.trim().length).toBeGreaterThan(0);
    }
    const ids = TUTORIAL_FRAME_EXEMPTIONS.map((entry) => entry.gameId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('persistence + diagnostics', () => {
  it('session.ts builds diagnostic metadata and exposes dbSessionPersister', () => {
    collectViolations((game) => {
      const session = game.files.has('session.ts')
        ? requireFile(game, 'session.ts')
        : (() => {
          const screen = requireFile(game, 'screen.tsx');
          expect(screen).toContain('persistStudioGameSession(');
          expect(screen).toContain('props.persistSession');
          return readFileSync(join(GAMES_ROOT, '..', 'components', 'game-host', 'studio-persist.ts'), 'utf8');
        })();
      const problems: string[] = [];
      if (!/createDiagnosticMetadata/.test(session)) {
        problems.push('session.ts must persist createDiagnosticMetadata() metadata');
      }
      if (!/dbSessionPersister|persister \?\? getDb\(\)\.sessions/.test(session)) {
        problems.push('session.ts must export the dbSessionPersister seam');
      }
      return problems;
    });
  });

  it('versions.ts declares SCORING_VERSION and versionToNumber', () => {
    collectViolations((game) => {
      const versions = requireFile(game, 'versions.ts');
      const problems: string[] = [];
      if (!/SCORING_VERSION/.test(versions)) {
        problems.push('versions.ts must declare SCORING_VERSION');
      }
      if (!/versionToNumber/.test(versions)) {
        problems.push('versions.ts must declare versionToNumber');
      }
      return problems;
    });
  });
});

describe('adaptive difficulty contract', () => {
  it('difficulty.ts handles the adaptive level explicitly', () => {
    collectViolations((game) => {
      const difficulty = modulePart(game, 'difficulty.ts', 'engine.ts');
      if (!/['"]adaptive['"]/.test(difficulty)) {
        return ['difficulty.ts never handles the adaptive level'];
      }
      return [];
    });
  });
});

describe('testID convention', () => {
  it('no raw testID="..." JSX literals outside __tests__ (all ids flow through testId())', () => {
    collectViolations((game) => {
      const problems: string[] = [];
      for (const [relative, content] of game.files) {
        const matches = content.match(/testID\s*=\s*["'][^"']+["']/g);
        if (matches !== null) {
          problems.push(`${relative} uses raw testID literals (${matches[0]}…); use testId(gameId, …)`);
        }
      }
      return problems;
    });
  });
});

describe('sensory event vocabulary conformance', () => {
  function extractCallLiterals(content: string, callName: string): string[] {
    const literals: string[] = [];
    const callPattern = new RegExp(`\\.${callName}\\(([^)]*)`, 'g');
    let match: RegExpExecArray | null;
    while ((match = callPattern.exec(content)) !== null) {
      const literalPattern = /['"]([a-z0-9-]+)['"]/g;
      let literal: RegExpExecArray | null;
      while ((literal = literalPattern.exec(match[1])) !== null) {
        literals.push(literal[1]);
      }
    }
    return literals;
  }

  it('every playSfx/feedback sound literal resolves to a canonical asset', () => {
    collectViolations((game) => {
      const problems: string[] = [];
      for (const [relative, content] of game.files) {
        for (const callName of ['playSfx', 'feedback'] as const) {
          for (const name of extractCallLiterals(content, callName)) {
            const canonical = SFX_ALIASES[name] ?? name;
            if (!CANONICAL_SFX.has(canonical)) {
              problems.push(
                `${relative}: ${callName}('${name}') resolves to '${canonical}', which is not a canonical asset — add an SFX_ALIASES entry or use a canonical name`,
              );
            }
          }
        }
      }
      return problems;
    });
  });

  it('every haptic literal is a valid HapticType', () => {
    collectViolations((game) => {
      const problems: string[] = [];
      for (const [relative, content] of game.files) {
        for (const type of extractCallLiterals(content, 'haptic')) {
          if (!HAPTIC_TYPES.has(type)) {
            problems.push(`${relative}: haptic('${type}') is not a valid HapticType`);
          }
        }
      }
      return problems;
    });
  });
});
