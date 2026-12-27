#!/usr/bin/env node
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MIN_TARGET_DP = 48;

function parseArgs(argv) {
  const options = { dir: 'qa-artifacts/ui-capture', density: 420, pkg: 'com.braintraining.app', json: false, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => argv[++i];
    if (arg === '--dir') options.dir = next();
    else if (arg === '--density') options.density = Number(next());
    else if (arg === '--package') options.pkg = next();
    else if (arg === '--out') options.out = next();
    else if (arg === '--json') options.json = true;
    else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  return options;
}

function collectDumps(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...collectDumps(full));
    else if (entry.endsWith('.xml')) found.push(full);
  }
  return found;
}

function boundsSize(bounds) {
  const match = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(bounds ?? '');
  if (!match) return null;
  const [, x1, y1, x2, y2] = match.map(Number);
  return { width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
}

function screenBottom(parsed) {
  let bottom = 0;
  for (const node of parsed) {
    const value = boundsBottom(node.bounds);
    if (value !== null) bottom = Math.max(bottom, value);
  }
  return bottom;
}

function visibleViewport(parsed) {
  const screen = screenBottom(parsed);
  const bottoms = [];
  for (const node of parsed) {
    if (!/ScrollView/.test(node.className)) continue;
    const bottom = boundsBottom(node.bounds);
    if (bottom !== null && bottom < screen) bottoms.push(bottom);
  }
  if (bottoms.length > 0) return { bottom: Math.max(...bottoms), reason: 'tab-bar-overlay' };
  return { bottom: screen, reason: 'screen-edge' };
}

function boundsTop(bounds) {
  const match = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(bounds ?? '');
  return match ? Number(match[2]) : null;
}

function boundsBottom(bounds) {
  const match = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(bounds ?? '');
  return match ? Number(match[4]) : null;
}

function nodes(xml) {
  const out = [];
  const ancestors = [];
  for (const tag of xml.match(/<\/?node\b[^>]*>/g) ?? []) {
    if (tag.startsWith('</')) {
      ancestors.pop();
      continue;
    }
    const attr = (name) => new RegExp(`(?:\\s)${name}="([^"]*)"`).exec(tag)?.[1] ?? '';
    const node = {
      package: attr('package'),
      className: attr('class'),
      text: attr('text'),
      contentDesc: attr('content-desc'),
      resourceId: attr('resource-id'),
      clickable: attr('clickable') === 'true',
      longClickable: attr('long-clickable') === 'true',
      checkable: attr('checkable') === 'true',
      scrollable: attr('scrollable') === 'true',
      bounds: attr('bounds'),
      railBounds: ancestors.findLast((parent) => parent.scrollable && /HorizontalScrollView/.test(parent.className))?.bounds ?? null,
    };
    out.push(node);
    if (!tag.endsWith('/>')) ancestors.push(node);
  }
  return out;
}

function isInteractive(node) {
  return node.clickable || node.longClickable || node.checkable;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const root = resolve(process.cwd(), options.dir);
  let dumps;
  try {
    dumps = collectDumps(root);
  } catch {
    console.error(`[BLOCKED] no dump directory at ${root}`);
    process.exit(2);
  }
  if (dumps.length === 0) {
    console.error(`[BLOCKED] no .xml hierarchy dumps under ${root}`);
    process.exit(2);
  }

  if (!Number.isFinite(options.density) || options.density <= 0 || !options.pkg) {
    console.error('[BLOCKED] positive --density and a non-empty --package are required');
    process.exit(2);
  }
  const scale = options.density / 160;
  const report = { dir: root, density: options.density, package: options.pkg, surfaces: [], violations: [], occluded: [] };

  for (const dump of dumps) {
    const surface = dump.slice(root.length + 1).replace(/\\/g, '/').replace(/\.xml$/, '');
    const allNodes = nodes(readFileSync(dump, 'utf8'));
    const parsed = allNodes.filter((n) => n.package === options.pkg);
    if (parsed.length === 0) {
      report.surfaces.push({ surface, interactive: 0, labelled: 0, undersized: [], unlabelled: [], occluded: [] });
      report.violations.push({ surface, kind: 'missing-app-hierarchy', label: `no nodes owned by ${options.pkg}` });
      continue;
    }
    const interactive = parsed.filter(isInteractive);
    if (interactive.length === 0) {
      report.violations.push({ surface, kind: 'no-interactive-evidence', label: 'app tree has no controls to audit' });
    }
    const labelled = interactive.filter((n) => n.contentDesc.length > 0 || n.text.length > 0);
    const undersized = [];
    const unlabelled = [];
    const occluded = [];
    const viewport = visibleViewport(parsed);

    for (const node of interactive) {
      const size = boundsSize(node.bounds);
      if (!size) continue;
      const bottom = boundsBottom(node.bounds);
      const top = boundsTop(node.bounds);
      if (node.contentDesc.length === 0 && node.text.length === 0) {
        unlabelled.push({ className: node.className, bounds: node.bounds });
      }
      if (
        top !== null &&
        bottom !== null &&
        top < viewport.bottom &&
        bottom >= viewport.bottom - 1
      ) {
        occluded.push({
          label: node.contentDesc || node.text || node.resourceId || node.className,
          heightDp: Math.round(size.height / scale),
          reason: viewport.reason,
        });
        continue;
      }
      const widthDp = size.width / scale;
      const heightDp = size.height / scale;
      const rail = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(node.railBounds ?? '');
      const nb = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(node.bounds);
      const railClipped = rail && nb &&
        Number(nb[2]) >= Number(rail[2]) && Number(nb[4]) <= Number(rail[4]) &&
        (Number(nb[3]) >= Number(rail[3]) - 2 || Number(nb[1]) <= Number(rail[1]) + 2);
      if (railClipped && heightDp + 0.5 >= MIN_TARGET_DP) {
        occluded.push({
          label: node.contentDesc || node.text || node.resourceId || node.className,
          widthDp: Math.round(widthDp),
          reason: 'rail-edge (scroll-reachable)',
        });
        continue;
      }
      if (widthDp + 0.5 < MIN_TARGET_DP || heightDp + 0.5 < MIN_TARGET_DP) {
        undersized.push({
          label: node.contentDesc || node.text || node.resourceId || node.className,
          widthDp: Math.round(widthDp),
          heightDp: Math.round(heightDp),
        });
      }
    }

    const entry = {
      surface,
      interactive: interactive.length,
      labelled: labelled.length,
      undersized,
      unlabelled,
      occluded,
    };
    report.surfaces.push(entry);
    for (const violation of undersized) {
      report.violations.push({ surface, kind: 'target<48dp', ...violation });
    }
    for (const violation of unlabelled) {
      report.violations.push({ surface, kind: 'unlabelled-interactive', ...violation });
    }
    for (const node of occluded) {
      report.occluded.push({ surface, kind: 'occluded', ...node });
    }
  }

  if (options.out) {
    writeFileSync(resolve(process.cwd(), options.out), `${JSON.stringify(report, null, 2)}\n`);
  }

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const surface of report.surfaces) {
      const status = surface.undersized.length === 0 && surface.unlabelled.length === 0 ? 'ok   ' : 'ISSUE';
      console.log(
        `${status} ${surface.surface.padEnd(38)} interactive=${surface.interactive} labelled=${surface.labelled} ` +
          `undersized=${surface.undersized.length} unlabelled=${surface.unlabelled.length} ` +
          `occluded=${surface.occluded.length}`,
      );
      for (const node of surface.undersized.slice(0, 5)) {
        console.log(`        <48dp: ${node.label} (${node.widthDp}x${node.heightDp} dp)`);
      }
      for (const node of surface.unlabelled.slice(0, 5)) {
        console.log(`        unlabelled: ${node.className} ${node.bounds}`);
      }
      for (const node of surface.occluded.slice(0, 5)) {
        console.log(
          `        occluded (${node.reason}, unmeasured; partially past the visible viewport): ${node.label} (visible ${node.heightDp} dp)`,
        );
      }
    }
  }

  console.log(
    `\n${report.violations.length === 0 ? '[PASS]' : '[FAIL]'} ${report.violations.length} violation(s) across ${report.surfaces.length} surface(s)`,
  );
  console.log(
    `${report.occluded.length} occluded node(s) excluded as unmeasurable (not size violations)`,
  );
  process.exit(report.violations.length === 0 ? 0 : 1);
}

main();
