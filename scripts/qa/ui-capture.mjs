#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { captureFramePair, captureIssues, contentColorCount, hasLoadingContent, inspectPng, settledRoute } from './capture-validation.mjs';
import { resolvedThemeWitness } from './resolved-theme-witness.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..');

const SURFACES = [
  { id: 'home', route: '/', settleMs: 2500, expects: ['home-title'] },
  { id: 'games', route: '/games', settleMs: 2000, expects: ['games-title'] },
  {
    id: 'game-detail',
    route: '/game-detail/memory',
    settleMs: 2500,
    expects: ['game-detail-title', 'game-detail-loading', 'game-detail-error'],
  },
  ...[
    ['odd-one-out', 'attention-odd-one-out', 'Odd One Out'],
    ['number-line', 'math-number-line-estimation', 'Number Line'],
    ['coordinate-turn', 'spatial-coordinate-turn', 'Coordinate Turn'],
    ['equation-builder', 'math-equation-builder', 'Equation Builder'],
    ['word-match', 'language-word-match', 'Word Match'],
    ['tap-rush', 'speed-tap-rush', 'Tap Rush'],
    ['card-sort', 'flexibility-card-sort', 'Card Sort'],
    ['code-cracker', 'logic-code-cracker', 'Code Cracker'],
  ].map(([suffix, gameId, title]) => ({
    id: `game-detail-${suffix}`,
    route: `/game-detail/${gameId}`,
    settleMs: 2500,
    expects: ['game-detail-title'],
    expectedText: title,
    default: false,
  })),
  { id: 'progress', route: '/progress', settleMs: 2500, expects: ['progress-window-selector'] },
  {
    id: 'progress-activity',
    route: '/progress-activity',
    settleMs: 2000,
    expects: ['progress-activity-title', 'progress-activity-loading', 'progress-activity-error'],
  },
  {
    id: 'progress-detail',
    route: '/progress-detail',
    settleMs: 2000,
    expects: ['progress-detail-title', 'progress-detail-loading', 'progress-detail-error'],
  },
  { id: 'profile', route: '/profile', settleMs: 2500, expects: ['profile-identity'] },
  {
    id: 'rewards',
    route: '/rewards',
    settleMs: 2000,
    expects: ['rewards-title', 'rewards-loading', 'rewards-error'],
  },
  {
    id: 'data-management',
    route: '/data-management',
    settleMs: 2000,
    expects: ['data-management-title', 'data-loading'],
  },
  {
    id: 'results',
    route: '/results',
    settleMs: 2500,
    expects: ['results-title', 'results-loading', 'results-error'],
  },
  {
    id: 'game-intro',
    route: '/game/memory',
    settleMs: 3000,
    expects: ['memory.intro', 'memory.screen', 'game-not-ready-loading'],
  },
  {
    id: 'progress-domain',
    route: '/progress-domain?domain=Memory',
    settleMs: 3000,
    expects: ['progress-domain-title', 'progress-domain-loading', 'progress-domain-error'],
  },
  {
    id: 'progress-game',
    route: '/progress-game?gameId=memory',
    settleMs: 3000,
    expects: ['progress-game-title', 'progress-game-loading', 'progress-game-error'],
  },
  {
    id: 'progress-domain-attention',
    route: '/progress-domain?domain=Attention',
    settleMs: 3000,
    expects: ['progress-domain-title'],
    expectedText: 'Attention',
    default: false,
  },
  {
    id: 'progress-game-deduction-table',
    route: '/progress-game?gameId=logic-deduction-table',
    settleMs: 3000,
    expects: ['progress-game-title'],
    expectedText: 'Deduction Table',
    default: false,
  },
  {
    id: 'storage-unavailable',
    route: '/storage-unavailable',
    settleMs: 2000,
    expects: ['storage-unavailable-title', 'storage-unavailable-message'],
    expectAll: true,
  },
  {
    id: 'bootstrap-recovery',
    route: '/bootstrap-recovery',
    settleMs: 4500,
    expects: ['bootstrap-recovery-title', 'bootstrap-recovery-message'],
    expectAll: true,
  },
];

const PROFILES = {
  default: {},
  compact: { size: '720x1600', density: 320 },
  'compact-320': { density: 540 },
  'expanded-native': { density: 240 },
  expanded: { size: '1600x2560', density: 320 },
  landscape: { size: '2400x1080', density: 420, orientation: 'landscape' },
  'font-scale-2': { fontScale: '2.0' },
  'reduced-motion': { reduceMotion: true },
};

function parseArgs(argv) {
  const options = {
    device: process.env.QA_DEVICE ?? null,
    out: 'qa-artifacts/ui-capture',
    surfaces: SURFACES.filter((s) => s.default !== false).map((s) => s.id),
    profiles: ['default'],
    themes: ['light'],
    scheme: process.env.QA_SCHEME ?? 'braintraining',
    pkg: process.env.QA_PKG ?? 'com.braintraining.app',
    settleMs: Number(process.env.QA_CAPTURE_SETTLE_MS ?? 0),
    list: false,
    themeWitness: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => argv[++i];
    if (arg === '--device') options.device = next();
    else if (arg === '--out') options.out = next();
    else if (arg === '--surfaces') options.surfaces = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--profile') options.profiles = [...options.profiles.filter((p) => p !== 'default'), next()];
    else if (arg === '--theme') options.themes = next().split(',').map((t) => t.trim()).filter(Boolean);
    else if (arg === '--scheme') options.scheme = next();
    else if (arg === '--pkg') options.pkg = next();
    else if (arg === '--theme-witness') options.themeWitness = next();
    else if (arg === '--settle-ms') options.settleMs = Number(next());
    else if (arg === '--list') options.list = true;
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/qa/ui-capture.mjs --out <fresh-dir> [--device <serial>] [--surfaces home,games] [--profile compact] [--theme light,dark] [--list]');
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  if (options.list) options.profiles = ['default'];
  for (const [name, selection] of [['surface', options.surfaces], ['profile', options.profiles], ['theme', options.themes]]) {
    if (selection.length === 0 || new Set(selection).size !== selection.length) {
      throw new Error(`No empty or duplicate ${name} selections are allowed`);
    }
  }
  return options;
}

function resolveDevice(explicit) {
  const out = execFileSync('adb', ['devices'], { encoding: 'utf8' });
  const devices = out
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => serial && state === 'device')
    .map(([serial]) => serial);
  if (explicit) return devices.includes(explicit) ? explicit : null;
  return devices[0] ?? null;
}

function adb(device, args, options = {}) {
  return execFileSync('adb', ['-s', device, ...args], { encoding: options.binary ? 'buffer' : 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 30_000 });
}

function wake(device) {
  try {
    adb(device, ['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']);
    adb(device, ['shell', 'wm', 'dismiss-keyguard']);
  } catch {
  }
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function applyProfile(device, name, originalMotion = '1') {
  const profile = PROFILES[name];
  if (!profile) throw new Error(`Unknown profile: ${name}`);
  adb(device, ['shell', 'wm', 'reset']);
  if (profile.size) adb(device, ['shell', 'wm', 'size', profile.size]);
  if (profile.density) adb(device, ['shell', 'wm', 'density', String(profile.density)]);
  adb(device, ['shell', 'settings', 'put', 'system', 'font_scale', profile.fontScale ?? '1.0']);
  adb(device, ['shell', 'settings', 'put', 'global', 'transition_animation_scale',
    profile.reduceMotion ? '0' : originalMotion]);
  adb(device, [
    'shell',
    'settings',
    'put',
    'system',
    'accelerometer_rotation',
    profile.orientation === 'landscape' ? '0' : '1',
  ]);
  if (profile.orientation) {
    adb(device, [
      'shell',
      'settings',
      'put',
      'system',
      'user_rotation',
      profile.orientation === 'landscape' ? '1' : '0',
    ]);
  }
  return profile;
}

function relaunchApp(device, pkg) {
  try {
    adb(device, ['shell', 'am', 'force-stop', pkg]);
  } catch {
  }
  try {
    const resolver = adb(device, ['shell', 'cmd', 'package', 'resolve-activity', '--brief',
      '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-p', pkg]);
    const component = resolver.split(/\r?\n/).map((line) => line.trim()).find((line) => line.startsWith(`${pkg}/`));
    if (!component) throw new Error(`No launcher activity for ${pkg}`);
    adb(device, ['shell', 'am', 'start', '-n', component]);
  } catch {
  }
}

function resetProfile(device, originalMotion = '1') {
  adb(device, ['shell', 'wm', 'reset']);
  adb(device, ['shell', 'settings', 'put', 'system', 'font_scale', '1.0']);
  adb(device, ['shell', 'settings', 'put', 'system', 'accelerometer_rotation', '1']);
  adb(device, ['shell', 'settings', 'put', 'global', 'transition_animation_scale', originalMotion]);
}

function applyTheme(device, theme) {
  if (theme !== 'light' && theme !== 'dark') throw new Error(`Unknown theme: ${theme}`);
  adb(device, ['shell', 'cmd', 'uimode', 'night', theme === 'dark' ? 'yes' : 'no']);
}

function openRoute(device, scheme, route, pkg) {
  try {
    const out = adb(device, [
      'shell',
      'am',
      'start',
      '-W',
      '-a',
      'android.intent.action.VIEW',
      '-d',
      `${scheme}://${route === '/' ? '' : route.replace(/^\//, '')}`,
      pkg,
    ]);
    return /Status: ok/.test(out);
  } catch {
    return false;
  }
}

function capturePng(device, path) {
  const buffer = adb(device, ['exec-out', 'screencap', '-p'], { binary: true });
  writeFileSync(path, buffer);
  return { bytes: buffer.length, ...inspectPng(buffer) };
}

function dumpHierarchy(device, path) {
  try {
    adb(device, ['shell', 'uiautomator', 'dump', '--compressed', '/sdcard/qa-capture.xml']);
    const xml = adb(device, ['shell', 'cat', '/sdcard/qa-capture.xml']);
    writeFileSync(path, xml);
    return Buffer.byteLength(xml, 'utf8');
  } catch {
    return 0;
  }
}

function foregroundPackage(device) {
  return (adb(device, ['shell', 'dumpsys', 'window']).match(/mCurrentFocus=Window\{[^}]* ([^\s}/]+)/) || [])[1] ?? '';
}

function fileSha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function testIdsPresent(xml, expected) {
  return expected.filter((id) => xml.includes(id));
}

function appBuildInfo(device, pkg) {
  try {
    const dump = adb(device, ['shell', 'dumpsys', 'package', pkg]);
    const version = /versionName=([^\s]+)/.exec(dump)?.[1] ?? 'unknown';
    const updated = /lastUpdateTime=([^\n]+)/.exec(dump)?.[1]?.trim() ?? 'unknown';
    const apkPath = /package:([^\s]+)/.exec(adb(device, ['shell', 'pm', 'path', pkg]))?.[1];
    const apkSha256 = apkPath
      ? /^([a-f\d]{64})\b/.exec(adb(device, ['shell', 'sha256sum', apkPath]))?.[1] ?? null
      : null;
    return { version, lastUpdateTime: updated, apkSha256 };
  } catch {
    return { version: 'unknown', lastUpdateTime: 'unknown', apkSha256: null };
  }
}

async function waitForWarm(device, pkg, timeoutMs = 90_000) {
  const started = Date.now();
  let sawTree = false;
  while (Date.now() - started < timeoutMs) {
    try {
      adb(device, ['shell', 'uiautomator', 'dump', '--compressed', '/sdcard/qa-warm.xml']);
      const xml = adb(device, ['shell', 'cat', '/sdcard/qa-warm.xml']);
      if (xml.includes(`package="${pkg}"`) && foregroundPackage(device) === pkg && /text="[^"]+"/.test(xml)) {
        sawTree = true;
        if (frameColorCount(device) > 2) return true;
      }
    } catch {
    }
    await sleep(3000);
  }
  return sawTree ? 'tree-only' : false;
}

function frameColorCount(device) {
  return contentColorCount(adb(device, ['exec-out', 'screencap', '-p'], { binary: true }));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.list) {
    console.log('Surfaces (id — route — expected root testIDs):');
    for (const s of SURFACES) {
      console.log(`  ${s.id} — ${s.route} — ${(s.expects ?? []).join(', ') || '(none)'}`);
    }
    return;
  }
  const outRoot = resolve(ROOT, options.out);
  if (existsSync(outRoot) && readdirSync(outRoot).length > 0) {
    console.error(`[BLOCKED] ${outRoot} already contains evidence; choose a fresh --out`);
    process.exit(2);
  }
  const device = resolveDevice(options.device);
  if (!device) {
    console.error('[BLOCKED] no adb device in `device` state');
    process.exit(2);
  }

  let installed = '';
  try {
    installed = adb(device, ['shell', 'pm', 'list', 'packages', options.pkg]);
  } catch {
    installed = '';
  }
  if (!installed.includes(options.pkg)) {
    console.error(`[BLOCKED] ${options.pkg} is not installed on ${device}`);
    process.exit(2);
  }

  const manifest = {
    capturedAt: new Date().toISOString(),
    device,
    package: options.pkg,
    captureProtocol: 'hierarchy-bracket-v1',
    build: appBuildInfo(device, options.pkg),
    scheme: options.scheme,
    profiles: options.profiles,
    themes: options.themes,
    requestedSurfaces: options.surfaces,
    expectedCount: options.surfaces.length * options.profiles.length * options.themes.length,
    surfaces: [],
    skipped: [],
  };
  const themeWitness = options.themeWitness
    ? JSON.parse(readFileSync(resolve(ROOT, options.themeWitness), 'utf8')) : null;
  manifest.themeWitness = options.themeWitness ? {
    file: options.themeWitness,
    sha256: fileSha256(resolve(ROOT, options.themeWitness)),
  } : null;

  let abortReason = null;
  const originalMotion = adb(device, ['shell', 'settings', 'get', 'global', 'transition_animation_scale']).trim();
  manifest.originalTransitionAnimationScale = originalMotion;
  try {
  wake(device);
  for (const theme of options.themes) {
    applyTheme(device, theme);
    for (const profileName of options.profiles) {
      adb(device, ['shell', 'am', 'force-stop', options.pkg]);
      applyProfile(device, profileName, originalMotion);
      relaunchApp(device, options.pkg);
      await sleep(4000);
      const warmed = await waitForWarm(device, options.pkg);
      if (warmed !== true) {
        abortReason = `app-owned foreground did not warm for ${profileName}/${theme} (${warmed || 'no tree'})`;
        console.error(`[BLOCKED] ${abortReason}; stopping this run instead of filing launcher frames`);
        break;
      }
      for (const surfaceId of options.surfaces) {
        const surface = SURFACES.find((s) => s.id === surfaceId);
        if (!surface) {
          manifest.skipped.push({ surface: surfaceId, reason: 'unknown surface id' });
          continue;
        }
        const dir = join(outRoot, profileName, theme);
        mkdirSync(dir, { recursive: true });
        const pngPath = join(dir, `${surface.id}.png`);
        const xmlPath = join(dir, `${surface.id}.xml`);
        const beforeXmlPath = join(dir, `${surface.id}.before.xml`);

        const opened = openRoute(device, options.scheme, surface.route, options.pkg);
        await sleep(surface.settleMs + options.settleMs);
        const focus = foregroundPackage(device);
        if (focus !== options.pkg) {
          console.log(`FOREGROUND-MISS ${profileName}/${theme}/${surface.id} (${focus}) - cold retry`);
          relaunchApp(device, options.pkg);
          await sleep(4000);
          openRoute(device, options.scheme, surface.route, options.pkg);
          await sleep(surface.settleMs + options.settleMs);
          const focus2 = foregroundPackage(device);
          if (focus2 !== options.pkg) {
            manifest.skipped.push({ surface: surface.id, profile: profileName, theme, reason: `foreground=${focus2 || 'unknown'}` });
            console.log(`FOREGROUND-FAIL ${profileName}/${theme}/${surface.id} - skipped`);
            abortReason = `app lost foreground for ${profileName}/${theme}/${surface.id}`;
            break;
          }
        }
        wake(device);
        await sleep(400);

        let bytes = 0;
        let contentColors = 0;
        let xmlBytes = 0;
        let xml = '';
        let uniform = false;
        let corruptChrome = false;
        let routeVerified = false;
        let hierarchyBracketed = false;
        let reopenedCold = false;
        const markers = surface.expects ?? [];
        const frameDeadline = Date.now() + 90_000;
        let captureAttempts = 0;
        for (; Date.now() < frameDeadline;) {
          captureAttempts += 1;
          const frame = captureFramePair({
            capture: () => capturePng(device, pngPath),
            readHierarchy: (stage) => {
              const count = dumpHierarchy(device, xmlPath);
              const tree = count > 0 ? readFileSync(xmlPath, 'utf8') : '';
              if (stage === 'before') writeFileSync(beforeXmlPath, tree);
              return tree;
            },
            isReady: (tree) => settledRoute(tree, options.pkg, markers, surface.expectAll, surface.expectedText),
          });
          const shot = frame.shot;
          bytes = shot?.bytes ?? 0;
          contentColors = shot?.colors ?? 0;
          xml = frame.after;
          xmlBytes = Buffer.byteLength(xml, 'utf8');
          uniform = Boolean(shot) && contentColors <= 2;
          corruptChrome = shot?.statusBarDiscontinuity ?? false;
          if (uniform || corruptChrome) {
            await sleep(4000);
            continue;
          }
          routeVerified = frame.ready;
          hierarchyBracketed = frame.ready;
          if (routeVerified) {
            break;
          }
          if (!reopenedCold && xmlBytes > 0 && !hasLoadingContent(xml)) {
            try {
              adb(device, ['shell', 'am', 'force-stop', options.pkg]);
            } catch {
            }
            openRoute(device, options.scheme, surface.route, options.pkg);
            reopenedCold = true;
          }
          await sleep(1500);
          wake(device);
          await sleep(600);
        }
        const testIds = testIdsPresent(xml, ['home-title', 'tab-home', 'games-title', 'progress-window-selector', 'profile-identity']);
        const foregroundVerified = foregroundPackage(device) === options.pkg;

        const recoverySurface =
          surface.id === 'storage-unavailable' || surface.id === 'bootstrap-recovery';
        const renderedErrorBoundary = /Storage Unavailable/.test(xml) && !recoverySurface;
        const blank = uniform || corruptChrome || renderedErrorBoundary || xmlBytes === 0 || bytes === 0;
        const entry = {
          surface: surface.id,
          route: surface.route,
          expectedMarkers: markers,
          expectedText: surface.expectedText ?? null,
          expectAll: surface.expectAll ?? false,
          profile: profileName,
          theme,
          requestedTheme: theme,
          observedTransitionAnimationScale: adb(device, ['shell', 'settings', 'get', 'global', 'transition_animation_scale']).trim(),
          ...resolvedThemeWitness(themeWitness, manifest.build.apkSha256,
            adb(device, ['shell', 'dumpsys', 'activity', options.pkg])),
          png: relative(ROOT, pngPath).replace(/\\/g, '/'),
          xml: xmlBytes > 0 ? relative(ROOT, xmlPath).replace(/\\/g, '/') : null,
          pngBytes: bytes,
          contentColors,
          xmlBytes,
          pngSha256: bytes > 0 && existsSync(pngPath) ? fileSha256(pngPath) : null,
          xmlSha256: xmlBytes > 0 ? fileSha256(xmlPath) : null,
          beforeXml: relative(ROOT, beforeXmlPath).replace(/\\/g, '/'),
          beforeXmlSha256: existsSync(beforeXmlPath) ? fileSha256(beforeXmlPath) : null,
          hierarchyBracketed,
          captureAttempts,
          deepLinkStarted: opened,
          foregroundVerified,
          routeVerified,
          ...(routeVerified ? null : { routeMismatch: true, routeRetriedCold: reopenedCold }),
          testIdsPresent: testIds,
          blank,
          ...(uniform ? { blankReason: 'uniform-frame' } : null),
          ...(corruptChrome ? { blankReason: 'status-bar-discontinuity' } : null),
          ...(renderedErrorBoundary ? { blankReason: 'storage-error-boundary' } : null),
        };
        manifest.surfaces.push(entry);
        const statusLabel = blank
          ? 'BLANK '
          : 'ok    ';
        const routeNote = routeVerified
          ? ''
          : ' WRONG (route not verified)';
        console.log(
          `${statusLabel}${routeNote} ${profileName}/${theme}/${surface.id} (${bytes} B, ${xmlBytes} B xml)`,
        );
        if (blank || !routeVerified || !foregroundVerified) {
          abortReason = `invalid frame for ${profileName}/${theme}/${surface.id}`;
          break;
        }
      }
      if (abortReason) break;
    }
    if (abortReason) break;
  }
  } finally {
    try { resetProfile(device, originalMotion); } catch (error) {
      abortReason = `${abortReason ?? 'capture interrupted'}; display reset failed: ${error.message}`;
    }
  }
  manifest.aborted = abortReason;
  const manifestPath = join(outRoot, 'manifest.json');
  mkdirSync(outRoot, { recursive: true });
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`\nManifest: ${manifestPath}`);

  const issues = captureIssues(manifest);
  if (issues.length > 0) {
    console.error(`[FAIL] ${issues.length} capture matrix issue(s):\n${issues.join('\n')}`);
    process.exit(1);
  }
  console.log(`[PASS] ${manifest.surfaces.length}/${manifest.expectedCount} surface capture(s)`);
}

await main();
