#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(SCRIPT_DIR, '..', 'apps', 'mobile', 'src');

const CODE_PATTERNS = [
  { name: 'fetch', re: /\bfetch\s*\(/g },
  { name: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/g },
  { name: 'axios', re: /\baxios\b/g },
  { name: 'WebSocket', re: /\bWebSocket\s*\(/g },
  { name: 'EventSource', re: /\bEventSource\s*\(/g },
  { name: 'sendBeacon', re: /\bsendBeacon\s*\(/g },
  {
    name: 'global-dot-access',
    re: /\b(?:globalThis|global|window)\s*\.\s*(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/g,
  },
  {
    name: 'destructured-global',
    re: /\{\s*(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*[,:}]/g,
  },
];

const BRACKET_GLOBAL_PATTERN =
  /\b(?:globalThis|global|window)\s*\[\s*["'`](?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)["'`]\s*\]/g;

const BANNED_MODULE_SPECIFIERS = new Set([
  'axios',
  'expo/fetch',
  'expo-network',
  'node-fetch',
  'cross-fetch',
  'undici',
  'got',
  'superagent',
]);

const MODULE_SPECIFIER_PATTERNS = [
  /\bfrom\s*['"`]([^'"`]+)['"`]/g,
  /\brequire\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g,
  /\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g,
  /\bimport\s*['"`]([^'"`]+)['"`]/g,
];

const COMMENTED_DYNAMIC_IMPORT_PATTERN =
  /\bimport\s*\(\s*\/\*[\s\S]*?\*\/\s*['"`]([^'"`]+)['"`]\s*\)/g;

function isBannedSpecifier(specifier) {
  if (BANNED_MODULE_SPECIFIERS.has(specifier)) return true;
  for (const banned of BANNED_MODULE_SPECIFIERS) {
    if (specifier.startsWith(`${banned}/`)) return true;
  }
  return false;
}

// INVARIANT: Strip string literals before comment detection so URLs like "https://..." are not misparsed as // comments.
const STRING_LITERAL_PATTERN = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g;

function stripStringLiterals(line) {
  return line.replace(STRING_LITERAL_PATTERN, '""');
}

function codeBeforeComment(line) {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed.startsWith('/*')) {
    return '';
  }
  let cut = line.length;
  const slash = line.indexOf('//');
  if (slash >= 0) cut = Math.min(cut, slash);
  const block = line.indexOf('/*');
  if (block >= 0) cut = Math.min(cut, block);
  return line.slice(0, cut);
}

const ALLOWLIST = [];

const EXCLUDED_DIRS = new Set(['__tests__', '__mocks__']);
const IS_TARGET_FILE = /\.(ts|tsx)$/;
const IS_TEST_FILE = /\.(test|spec)\.(ts|tsx)$/;

function walkFiles(root) {
  const out = [];
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRS.has(entry.name)) {
          stack.push(full);
        }
      } else if (entry.isFile() && IS_TARGET_FILE.test(entry.name) && !IS_TEST_FILE.test(entry.name)) {
        out.push(full);
      }
    }
  }
  return out.sort();
}

export function scanText(text) {
  const hits = [];
  const lines = String(text).split(/\r?\n/);
  lines.forEach((line, index) => {
    const stripped = stripStringLiterals(line);
    const code = codeBeforeComment(stripped);
    if (code.trim()) {
      for (const { name, re } of CODE_PATTERNS) {
        for (const _match of code.matchAll(re)) {
          hits.push({ line: index + 1, pattern: name });
        }
      }
    }
    const rawCode = codeBeforeComment(line);
    if (rawCode.trim()) {
      for (const re of MODULE_SPECIFIER_PATTERNS) {
        for (const match of rawCode.matchAll(re)) {
          if (isBannedSpecifier(match[1])) {
            hits.push({ line: index + 1, pattern: 'network-module-specifier' });
          }
        }
      }
    }
    const trimmed = line.trimStart();
    if (!trimmed.startsWith('*') && !trimmed.startsWith('/*') && !trimmed.startsWith('//')) {
      for (const match of line.matchAll(COMMENTED_DYNAMIC_IMPORT_PATTERN)) {
        if (isBannedSpecifier(match[1])) {
          hits.push({ line: index + 1, pattern: 'network-module-specifier' });
        }
      }
    }
    for (const _match of line.matchAll(BRACKET_GLOBAL_PATTERN)) {
      hits.push({ line: index + 1, pattern: 'global-bracket-access' });
    }
  });
  return hits;
}

function scan() {
  const hits = [];
  for (const file of walkFiles(SRC_ROOT)) {
    const rel = path.relative(SRC_ROOT, file).split(path.sep).join('/');
    for (const hit of scanText(readFileSync(file, 'utf8'))) {
      const allowlisted = ALLOWLIST.some(
        (entry) => entry.file === rel && (entry.pattern === undefined || entry.pattern === hit.pattern),
      );
      if (!allowlisted) {
        hits.push({ file: rel, line: hit.line, pattern: hit.pattern });
      }
    }
  }
  hits.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.pattern.localeCompare(b.pattern));
  return hits;
}

function selfTest() {
  let pass = 0;
  let fail = 0;
  const expect = (cond, name) => {
    if (cond) {
      pass += 1;
    } else {
      fail += 1;
      console.error(`SELF-TEST FAIL: ${name}`);
    }
  };
  const hitCount = (text, pattern) =>
    scanText(text).filter((h) => !pattern || h.pattern === pattern).length;

  expect(hitCount('const r = fetch(url);', 'fetch') === 1, 'direct fetch detected');
  expect(hitCount('const r = fetch (url);', 'fetch') === 1, 'whitespace fetch detected');
  expect(hitCount('const r = refetch(url);') === 0, 'refetch is not fetch');
  expect(hitCount('new WebSocket (url);') === 1, 'whitespace WebSocket detected');
  expect(hitCount('new EventSource(url);') === 1, 'EventSource detected');
  expect(hitCount('navigator.sendBeacon(url, data);') === 1, 'sendBeacon detected');
  expect(hitCount('const r = axios.get(url);') === 1, 'axios detected');

  expect(hitCount('const go = globalThis.fetch; go(u);') === 1, 'globalThis.fetch alias detected');
  expect(hitCount('const { fetch: f } = globalThis; f(u);') === 1, 'destructured fetch detected');
  expect(hitCount("globalThis['fetch'](u);") === 1, 'bracket fetch detected');
  expect(hitCount('window[`WebSocket`](u);') === 1, 'bracket WebSocket detected');

  expect(hitCount('const n = retries * 2; fetch(u);', 'fetch') === 1, 'multiplication line still scanned');
  expect(hitCount('// fetch(u) in a comment') === 0, 'full-line comment ignored');
  expect(hitCount('doThing(); // fetch(u)') === 0, 'trailing comment ignored');
  expect(hitCount('/* fetch(u) */') === 0, 'block comment ignored');
  expect(hitCount(' * fetch(u) in jsdoc') === 0, 'jsdoc continuation ignored');
  expect(hitCount('const url = "https://example.com/fetch(data)";') === 0, 'string literal ignored');
  expect(hitCount('// note: refetch() then axios') === 0, 'pattern name inside comment ignored');

  expect(hitCount(`import { get } from 'axios';`) === 1, 'axios specifier import detected');
  expect(hitCount(`const client = require('got');`) === 1, 'require specifier detected');
  expect(hitCount(`const mod = await import('node-fetch');`) === 1, 'dynamic import specifier detected');
  expect(hitCount(`import * as ExpoFetch from 'expo/fetch';`) === 1, 'expo/fetch specifier detected');
  expect(
    hitCount(`import { fetch } from 'expo/fetch';`) === 2,
    'expo/fetch destructured fetch and specifier are both detected',
  );
  expect(hitCount(`import * as Network from 'expo-network';`) === 1, 'expo-network specifier detected');
  expect(hitCount(`import axiosRetry from 'axios-retry';`) === 0, 'unrelated same-prefix package not flagged');
  expect(hitCount(`import 'axios';`) === 1, 'side-effect import specifier detected');
  expect(
    hitCount(`const m = await import(/* chunk */ 'axios');`) === 1,
    'dynamic import with a bundler comment is detected',
  );
  expect(hitCount(`const m = await import(\`axios\`);`) === 1, 'template-literal dynamic import is detected');
  expect(hitCount(`import { get } from './fetch-utils';`) === 0, 'relative specifier not flagged');
  expect(hitCount(`// import { get } from 'axios';`) === 0, 'commented specifier ignored');

  console.log(`Offline validator self-test: ${pass} passed, ${fail} failed`);
  return fail === 0;
}

function main() {
  for (const a of process.argv.slice(2)) {
    if (a === '--help' || a === '--check' || a === '--self-test') continue;
    console.error(`${a.startsWith('-') ? 'Unknown option' : 'Unexpected argument'}: ${a}\n`);
    console.error('Usage: node scripts/validate-offline.mjs [--check] [--self-test]');
    process.exitCode = 2;
    return;
  }
  if (process.argv.includes('--help')) {
    console.log('validate-offline.mjs — scan apps/mobile/src for network API usage');
    console.log('Usage: node scripts/validate-offline.mjs [--check] [--self-test]');
    return;
  }

  if (process.argv.includes('--self-test')) {
    process.exitCode = selfTest() ? 0 : 1;
    return;
  }

  if (!existsSync(SRC_ROOT)) {
    console.error(`validate-offline: src root not found: ${SRC_ROOT}`);
    process.exitCode = 2;
    return;
  }

  const hits = scan();
  const scanned = walkFiles(SRC_ROOT).length;

  console.log(`validate-offline: scanning ${SRC_ROOT}`);
  console.log(`  files scanned: ${scanned}  (excludes __tests__, __mocks__, *.test.ts, *.spec.ts)`);

  if (hits.length === 0) {
    console.log('  CLEAN — no network API usage outside the allowlist.');
    process.exitCode = 0;
    return;
  }

  console.error('');
  console.error(`  OFFLINE-FIRST VIOLATIONS (${hits.length}):`);
  for (const hit of hits) {
    console.error(`    ${hit.file}:${hit.line}  ${hit.pattern}`);
  }
  console.error('  Every hit is a potential constitution §5 (offline-first) violation.');
  process.exitCode = 1;
}

main();
