import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const MOBILE_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const { Linter } = require(path.join(MOBILE_ROOT, 'node_modules', 'eslint'));
const eslintConfig = require(path.join(MOBILE_ROOT, 'eslint.config.js'));

const linter = new Linter({ configType: 'flat', cwd: MOBILE_ROOT });

function lintSnippet(relFromMobile: string, code: string) {
  const filename = path.join(MOBILE_ROOT, ...relFromMobile.split('/'));
  return linter.verify(code, eslintConfig, { filename });
}

function hasRule(messages: Array<{ ruleId: string | null; message: string }>, ruleId: string) {
  return messages.some((m) => m.ruleId === ruleId);
}

describe('ESLint deterministic guardrails', () => {
  it('blocks comment slop, file-wide disables, and guardrail suppression on new files', () => {
    const slop = lintSnippet(
      'src/brio/__synthetic-new.ts',
      '// narrating comment\nexport const value = 1;\n',
    );
    assert.equal(hasRule(slop, 'guardrails/no-slop-comments'), true);

    const fileDisable = lintSnippet(
      'src/brio/__synthetic-new.ts',
      '/* eslint-disable react-hooks/exhaustive-deps -- file-wide */\nexport const value = 1;\n',
    );
    assert.equal(hasRule(fileDisable, 'guardrails/no-slop-comments'), true);

    const guardrailSuppress = lintSnippet(
      'src/brio/__synthetic-new.ts',
      '// eslint-disable-next-line no-restricted-imports -- try bypass\nexport const value = 1;\n',
    );
    assert.equal(hasRule(guardrailSuppress, 'guardrails/no-slop-comments'), true);

    const validInvariant = lintSnippet(
      'src/brio/__synthetic-new.ts',
      '// INVARIANT: deterministic key keeps list rendering stable across retries.\nexport const value = 1;\n',
    );
    assert.equal(hasRule(validInvariant, 'guardrails/no-slop-comments'), false);
  });

  it('blocks explicit any and console.log in src while allowing console.warn/error', () => {
    const explicitAny = lintSnippet(
      'src/brio/__synthetic-new.ts',
      'export function id(x: any) { return x; }\n',
    );
    assert.equal(hasRule(explicitAny, '@typescript-eslint/no-explicit-any'), true);

    const logCall = lintSnippet(
      'src/brio/__synthetic-new.ts',
      'export function trace(msg: string) { console.log(msg); }\n',
    );
    assert.equal(hasRule(logCall, 'no-console'), true);

    const warnCall = lintSnippet(
      'src/brio/__synthetic-new.ts',
      'export function warn(msg: string) { console.warn(msg); }\n',
    );
    assert.equal(hasRule(warnCall, 'no-console'), false);
  });

  it('enforces pure game logic wall-clock ban and deterministic RNG across core domains', () => {
    const dateNowInEngine = lintSnippet(
      'src/games/math-ratio-mix/engine.ts',
      'export function nowMs() { return Date.now(); }\n',
    );
    assert.equal(hasRule(dateNowInEngine, 'no-restricted-syntax'), true);

    const newDateInGenerator = lintSnippet(
      'src/games/memory-grid-recall/generator.ts',
      'export function today() { return new Date(); }\n',
    );
    assert.equal(hasRule(newDateInGenerator, 'no-restricted-syntax'), true);

    const randomInWorkout = lintSnippet(
      'src/workout/__synthetic.ts',
      'export function pick() { return Math.random(); }\n',
    );
    assert.equal(hasRule(randomInWorkout, 'no-restricted-syntax'), true);

    const randomInRating = lintSnippet(
      'src/rating/__synthetic.ts',
      'export function jitter() { return Math.random(); }\n',
    );
    assert.equal(hasRule(randomInRating, 'no-restricted-syntax'), true);
  });

  it('enforces canonical SQLite adapter boundary and relative module boundaries', () => {
    const sqliteOutsideAdapter = lintSnippet(
      'src/workout/__synthetic.ts',
      "import * as SQLite from 'expo-sqlite';\nexport const db = SQLite;\n",
    );
    assert.equal(hasRule(sqliteOutsideAdapter, 'no-restricted-imports'), true);

    const sqliteInsideAdapter = lintSnippet(
      'src/db/adapters/__synthetic.ts',
      "import * as SQLite from 'expo-sqlite';\nexport const db = SQLite;\n",
    );
    assert.equal(hasRule(sqliteInsideAdapter, 'no-restricted-imports'), false);

    const sdkRelativeEscape = lintSnippet(
      'src/sdk/__synthetic.ts',
      "import { getDb } from '../db/index';\nexport const fn = getDb;\n",
    );
    assert.equal(hasRule(sdkRelativeEscape, 'guardrails/module-boundaries'), true);

    const crossGameRelative = lintSnippet(
      'src/games/math-ratio-mix/__synthetic.ts',
      "import { foo } from '../memory-grid-recall/types';\nexport const x = foo;\n",
    );
    assert.equal(hasRule(crossGameRelative, 'guardrails/module-boundaries'), true);

    const pureLogicRelativeDb = lintSnippet(
      'src/games/math-ratio-mix/engine.ts',
      "import { getDb } from '../../db';\nexport const fn = getDb;\n",
    );
    assert.equal(hasRule(pureLogicRelativeDb, 'guardrails/module-boundaries'), true);

    const domainImportsBrio = lintSnippet(
      'src/rating/__synthetic.ts',
      "import { useBrioTheme } from '@/brio/theme';\nexport const t = useBrioTheme;\n",
    );
    assert.equal(hasRule(domainImportsBrio, 'guardrails/module-boundaries'), true);

    const componentImportsShellScreen = lintSnippet(
      'src/components/__synthetic.ts',
      "import { BrioTodayScreen } from '@/brio/screens/today-screen';\nexport const s = BrioTodayScreen;\n",
    );
    assert.equal(hasRule(componentImportsShellScreen, 'guardrails/module-boundaries'), true);
  });

  it('blocks raw timers and raw useEffect in new game and Brio screen files', () => {
    const rawTimerInNewGame = lintSnippet(
      'src/games/math-ratio-mix/__synthetic.tsx',
      'export function run() { return setTimeout(() => {}, 10); }\n',
    );
    assert.equal(hasRule(rawTimerInNewGame, 'guardrails/no-raw-timers'), true);

    const rawEffectInMigratedGame = lintSnippet(
      'src/games/math-ratio-mix/screen.tsx',
      "import { useEffect } from 'react';\nexport function S() { useEffect(() => {}, []); return null; }\n",
    );
    assert.equal(hasRule(rawEffectInMigratedGame, 'guardrails/no-raw-use-effect'), true);

    const rawEffectInNewBrioScreen = lintSnippet(
      'src/brio/screens/__synthetic.tsx',
      "import { useEffect } from 'react';\nexport function S() { useEffect(() => {}, []); return null; }\n",
    );
    assert.equal(hasRule(rawEffectInNewBrioScreen, 'guardrails/no-raw-use-effect'), true);

    const allowedEffectInGameHost = lintSnippet(
      'src/components/game-host/__synthetic.ts',
      "import { useEffect } from 'react';\nexport function useH() { useEffect(() => {}, []); }\n",
    );
    assert.equal(hasRule(allowedEffectInGameHost, 'guardrails/no-raw-use-effect'), false);
  });
});
