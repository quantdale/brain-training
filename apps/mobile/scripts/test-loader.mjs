import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const MOBILE_ROOT = path.resolve(SCRIPT_DIR, '..');
const SRC_ROOT = path.join(MOBILE_ROOT, 'src');
const CACHE_DIR = path.join(MOBILE_ROOT, '.expo', 'cache', 'test-ts');
const CACHE_SCHEMA = 'v1';

const VIRTUAL_PREFIX = 'brio-test-shim:';
const SHIM_MODULES = new Map([
  [
    'react-native',
    [
      'export const Platform = {',
      '  OS: "node",',
      '  Version: 0,',
      '  isTesting: true,',
      '  select: (obj) => (obj && ("node" in obj ? obj.node : obj.default)),',
      '};',
      'export const useColorScheme = () => "light";',
      'export default { Platform, useColorScheme };',
    ].join('\n'),
  ],
  [
    'react-native-svg',
    [
      'const Stub = () => null;',
      'export default Stub;',
      'export const Svg = Stub;',
      'export const Circle = Stub;',
      'export const Defs = Stub;',
      'export const G = Stub;',
      'export const Line = Stub;',
      'export const LinearGradient = Stub;',
      'export const Path = Stub;',
      'export const Pattern = Stub;',
      'export const Polygon = Stub;',
      'export const Rect = Stub;',
      'export const Stop = Stub;',
    ].join('\n'),
  ],
  [
    'expo-sqlite',
    [
      'function unsupported(name) {',
      '  return () => { throw new Error(`expo-sqlite.${name}() is unavailable in Node tests; inject NodeSQLiteAdapter instead.`); };',
      '}',
      'export const openDatabaseSync = unsupported("openDatabaseSync");',
      'export const openDatabaseAsync = unsupported("openDatabaseAsync");',
      'export default { openDatabaseSync, openDatabaseAsync };',
    ].join('\n'),
  ],
]);

const EXTENSIONS = ['.ts', '.tsx', '.mts', '.js', '.mjs', '.cjs', '.json'];

let tsModule = null;
let cacheDirReady = false;

function getTypeScript() {
  if (!tsModule) {
    const req = createRequire(path.join(MOBILE_ROOT, 'package.json'));
    tsModule = req('typescript');
  }
  return tsModule;
}

function ensureCacheDir() {
  if (cacheDirReady) return;
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  cacheDirReady = true;
}

function resolveCandidateFile(basePath) {
  try {
    const stat = fs.statSync(basePath);
    if (stat.isFile()) return basePath;
  } catch {
  }

  for (const ext of EXTENSIONS) {
    const withExt = basePath + ext;
    if (fs.existsSync(withExt) && fs.statSync(withExt).isFile()) {
      return withExt;
    }
  }

  for (const ext of EXTENSIONS) {
    const indexFile = path.join(basePath, `index${ext}`);
    if (fs.existsSync(indexFile) && fs.statSync(indexFile).isFile()) {
      return indexFile;
    }
  }

  return null;
}

function transpileCached(filePath) {
  const source = fs.readFileSync(filePath, 'utf8');
  const hash = crypto
    .createHash('sha1')
    .update(CACHE_SCHEMA)
    .update('\0')
    .update(filePath)
    .update('\0')
    .update(source)
    .digest('hex');
  const cacheFile = path.join(CACHE_DIR, `${hash}.mjs`);

  try {
    return fs.readFileSync(cacheFile, 'utf8');
  } catch {
  }

  const ts = getTypeScript();
  const transpiled = ts.transpileModule(source, {
    fileName: filePath,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      verbatimModuleSyntax: false,
      sourceMap: false,
      inlineSourceMap: false,
    },
  }).outputText;

  try {
    ensureCacheDir();
    const tmpFile = `${cacheFile}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
    fs.writeFileSync(tmpFile, transpiled, 'utf8');
    // SAFETY: Atomic temp-file rename prevents parallel test workers from reading partial transpiled cache entries.
    try {
      fs.renameSync(tmpFile, cacheFile);
    } catch {
      fs.rmSync(tmpFile, { force: true });
    }
  } catch {
  }

  return transpiled;
}

export async function resolve(specifier, context, nextResolve) {
  if (SHIM_MODULES.has(specifier)) {
    return {
      url: `${VIRTUAL_PREFIX}${specifier}`,
      shortCircuit: true,
    };
  }

  if (specifier.startsWith('@/')) {
    const resolved = resolveCandidateFile(path.join(SRC_ROOT, specifier.slice(2)));
    if (resolved) {
      return {
        url: pathToFileURL(resolved).href,
        shortCircuit: true,
      };
    }
  }

  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    context.parentURL &&
    context.parentURL.startsWith('file:')
  ) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const resolved = resolveCandidateFile(path.resolve(parentDir, specifier));
    if (resolved) {
      return {
        url: pathToFileURL(resolved).href,
        shortCircuit: true,
      };
    }
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.startsWith(VIRTUAL_PREFIX)) {
    const key = url.slice(VIRTUAL_PREFIX.length);
    const source = SHIM_MODULES.get(key);
    if (source !== undefined) {
      return {
        format: 'module',
        source,
        shortCircuit: true,
      };
    }
  }

  if (url.startsWith('file:')) {
    const filePath = fileURLToPath(url);
    if (filePath.endsWith('.ts') || filePath.endsWith('.tsx') || filePath.endsWith('.mts')) {
      return {
        format: 'module',
        source: transpileCached(filePath),
        shortCircuit: true,
      };
    }
    if (filePath.endsWith('.json')) {
      const raw = fs.readFileSync(filePath, 'utf8');
      return {
        format: 'module',
        source: `export default ${raw};`,
        shortCircuit: true,
      };
    }
  }

  return nextLoad(url, context);
}
