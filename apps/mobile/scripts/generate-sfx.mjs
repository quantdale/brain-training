#!/usr/bin/env node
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
