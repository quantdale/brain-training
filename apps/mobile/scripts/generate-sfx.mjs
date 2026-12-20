#!/usr/bin/env node
/**
 * Compatibility wrapper for the canonical SFX generator at
 * `scripts/audio/generate-sfx.mjs`.
 *
 * Delegates all arguments (including `--check`) directly to the canonical
 * marimba/wood-block synthesizer so invoking this legacy path never overwrites
 * the committed assets under `apps/mobile/assets/sfx/` with outdated waveforms.
 */
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const canonicalGenerator = resolve(here, '..', '..', '..', 'scripts', 'audio', 'generate-sfx.mjs');

const result = spawnSync(
  process.execPath,
  [canonicalGenerator, ...process.argv.slice(2)],
  { stdio: 'inherit' },
);

if (result.error) {
  console.error(`generate-sfx: failed to run ${canonicalGenerator}: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
