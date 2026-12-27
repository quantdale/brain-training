#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';

const id = process.argv[2];
if (!id) {
  process.stderr.write('usage: node scripts/qa/game-name.mjs <gameId>\n');
  process.exit(2);
}

const root = path.resolve(import.meta.dirname, '..', '..');
const registryPath = path.join(root, 'apps/mobile/src/registry/registry.generated.ts');
const src = readFileSync(registryPath, 'utf8');

const re = new RegExp(`id:\\s*"${id}"[\\s\\S]{0,200}?name:\\s*"([^"]+)"`);
const m = re.exec(src);
if (!m) {
  process.stderr.write(`game id not found in registry: ${id}\n`);
  process.exit(1);
}
process.stdout.write(m[1]);
