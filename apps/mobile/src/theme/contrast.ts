import { BRIO_DARK, BRIO_LIGHT, type BrioTheme } from '@/brio/palette';
import { Colors, DomainColors, Families, type ColorFamily, type SemanticName } from './tokens';

export const TEXT_CONTRAST_MIN = 4.5;
export const UI_CONTRAST_MIN = 3;

function parseHex(hex: string): [number, number, number] {
  const raw = hex.trim().replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    throw new Error(`Not a hex colour: ${hex}`);
  }
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function linearize(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export interface ContrastCheck {
  scheme: 'light' | 'dark';
  name: string;
  pairing: string;
  foreground: string;
  background: string;
  ratio: number;
  min: number;
  pass: boolean;
}

export function formatFailure(check: ContrastCheck): string {
  return `${check.scheme} ${check.name} ${check.pairing}: ${check.foreground} on ${check.background} = ${check.ratio.toFixed(2)}:1 (min ${check.min})`;
}

function makeCheck(
  scheme: 'light' | 'dark',
  name: string,
  pairing: string,
  foreground: string,
  background: string,
  min: number,
): ContrastCheck {
  const ratio = contrastRatio(foreground, background);
  return { scheme, name, pairing, foreground, background, ratio, min, pass: ratio >= min };
}

function checksForScheme(scheme: 'light' | 'dark'): ContrastCheck[] {
  const theme = Colors[scheme];
  const families: Record<SemanticName, ColorFamily> = Families[scheme];
  const domains: Record<string, ColorFamily> = DomainColors[scheme];
  const checks: ContrastCheck[] = [];
  const textSurfaces = [
    ['surface', theme.surface],
    ['background', theme.background],
    ['surfaceRaised', theme.surfaceRaised],
    ['backgroundElement', theme.backgroundElement],
  ] as const;

  for (const neutral of ['text', 'textSecondary', 'textMuted'] as const) {
    for (const [surfaceName, surfaceHex] of textSurfaces) {
      checks.push(makeCheck(scheme, neutral, `on ${surfaceName}`, theme[neutral], surfaceHex, TEXT_CONTRAST_MIN));
    }
  }
  checks.push(makeCheck(scheme, 'borderStrong', 'on surface', theme.borderStrong, theme.surface, UI_CONTRAST_MIN));
  checks.push(makeCheck(scheme, 'ctaPrimary', 'on/base', theme.ctaPrimaryOn, theme.ctaPrimary, TEXT_CONTRAST_MIN));
  for (const role of ['stageInk', 'stageWarn', 'stageError', 'stageMuted'] as const) {
    checks.push(makeCheck(scheme, role, 'on stage', theme[role], theme.stage, TEXT_CONTRAST_MIN));
  }

  for (const [name, family] of Object.entries(families)) {
    for (const [surfaceName, surfaceHex] of textSurfaces) {
      checks.push(makeCheck(scheme, name, `text on ${surfaceName}`, family.text, surfaceHex, TEXT_CONTRAST_MIN));
    }
    checks.push(makeCheck(scheme, name, 'base on surface', family.base, theme.surface, UI_CONTRAST_MIN));
    checks.push(makeCheck(scheme, name, 'softText on soft', family.softText, family.soft, TEXT_CONTRAST_MIN));
    checks.push(makeCheck(scheme, name, 'on/base', family.on, family.base, TEXT_CONTRAST_MIN));
  }

  for (const [name, family] of Object.entries(domains)) {
    for (const [surfaceName, surfaceHex] of textSurfaces) {
      checks.push(makeCheck(scheme, `domain:${name}`, `text on ${surfaceName}`, family.text, surfaceHex, TEXT_CONTRAST_MIN));
    }
    checks.push(makeCheck(scheme, `domain:${name}`, 'base on surface', family.base, theme.surface, UI_CONTRAST_MIN));
    checks.push(makeCheck(scheme, `domain:${name}`, 'softText on soft', family.softText, family.soft, TEXT_CONTRAST_MIN));
    checks.push(makeCheck(scheme, `domain:${name}`, 'on/base', family.on, family.base, TEXT_CONTRAST_MIN));
  }

  return checks;
}

export function compositeOver(foreground: string, backdropHex: string): string {
  const trimmed = foreground.trim();
  if (trimmed.startsWith('#')) {
    const [r, g, b] = parseHex(trimmed);
    return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  }
  const match = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(
    trimmed,
  );
  if (!match) {
    throw new Error(`Not a hex or rgb(a) colour: ${foreground}`);
  }
  const fr = Number(match[1]);
  const fg = Number(match[2]);
  const fb = Number(match[3]);
  const alpha = match[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(match[4])));
  const [br, bg, bb] = parseHex(backdropHex);
  const r = Math.round(fr * alpha + br * (1 - alpha));
  const g = Math.round(fg * alpha + bg * (1 - alpha));
  const b = Math.round(fb * alpha + bb * (1 - alpha));
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

function brioChecksForScheme(scheme: 'light' | 'dark', theme: BrioTheme): ContrastCheck[] {
  const checks: ContrastCheck[] = [];

  for (const [name, fill, ink] of [
    ['brio:primary', theme.primary, theme.primaryOn],
    ['brio:mint', theme.mint, theme.mintOn],
    ['brio:amber', theme.amber, theme.amberOn],
    ['brio:coral', theme.coral, theme.coralOn],
    ['brio:violet', theme.violet, '#FFFFFF'],
    ['brio:sky', theme.sky, '#FFFFFF'],
  ] as const) {
    checks.push(makeCheck(scheme, name, 'on/base', ink, fill, TEXT_CONTRAST_MIN));
  }

  checks.push(
    makeCheck(scheme, 'brio:disabled', 'ink on fill', theme.disabledInk, theme.disabledFill, TEXT_CONTRAST_MIN),
  );

  for (const [domain, swatch] of Object.entries(theme.domains)) {
    checks.push(
      makeCheck(scheme, `brio:domain:${domain}`, 'onAccent/accent', swatch.onAccent, swatch.accent, TEXT_CONTRAST_MIN),
    );
  }

  const dockBg = compositeOver(theme.navBg, theme.canvas);
  const dockActiveBg = compositeOver(theme.navActiveBg, dockBg);
  checks.push(
    makeCheck(scheme, 'brio:dock', 'activeInk on navBg', theme.navActiveInk, dockBg, TEXT_CONTRAST_MIN),
  );
  checks.push(
    makeCheck(scheme, 'brio:dock', 'activeInk on navActiveBg', theme.navActiveInk, dockActiveBg, TEXT_CONTRAST_MIN),
  );
  checks.push(
    makeCheck(scheme, 'brio:dock', 'idleInk on navBg', theme.navIdleInk, dockBg, TEXT_CONTRAST_MIN),
  );

  return checks;
}

export function auditBrioPalette(): ContrastCheck[] {
  return [
    ...brioChecksForScheme('light', BRIO_LIGHT),
    ...brioChecksForScheme('dark', BRIO_DARK),
  ];
}

export function auditPalette(): ContrastCheck[] {
  return [...checksForScheme('light'), ...checksForScheme('dark'), ...auditBrioPalette()];
}

export function paletteFailures(): ContrastCheck[] {
  return auditPalette().filter((check) => !check.pass);
}
