/**
 * WCAG contrast utilities + the design-system palette audit.
 *
 * The palette is only trustworthy if its contrast claims are computed, not
 * eyeballed. `auditPalette()` walks the neutral slots, the semantic families
 * and the domain identities and reports every pairing that misses its
 * threshold, so `__tests__/contrast.test.ts` fails a palette edit that silently
 * breaks accessibility.
 *
 * Thresholds (WCAG 2.1): 4.5:1 body text, 3:1 large text / UI boundaries.
 */

import { BRIO_DARK, BRIO_LIGHT, type BrioTheme } from '@/brio/palette';
import { Colors, DomainColors, Families, type ColorFamily, type SemanticName } from './tokens';

/** Threshold applied to text drawn on a surface. */
export const TEXT_CONTRAST_MIN = 4.5;
/** Threshold applied to large text, fills and component boundaries. */
export const UI_CONTRAST_MIN = 3;

/** Parse `#rgb`/`#rrggbb` to [r, g, b]. */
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

/**
 * Relative luminance (WCAG 2.1). `linearize` is the sRGB transfer function —
 * named because the 12.92 / 1.055 constants below are otherwise unreadable.
 */
function linearize(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance (0 = black, 1 = white). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** Contrast ratio between two opaque colours (1..21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** A single contrast claim about the palette. */
export interface ContrastCheck {
  /** `light` | `dark`. */
  scheme: 'light' | 'dark';
  /** Family/neutral name, e.g. `accent` or `text`. */
  name: string;
  /** What is being measured, e.g. `text on surface`. */
  pairing: string;
  foreground: string;
  background: string;
  ratio: number;
  min: number;
  pass: boolean;
}

/** Readable one-line summary used in failure messages. */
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

/** Every contrast claim the design system makes for one scheme. */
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

  // Neutrals: copy must be readable across every surface tier.
  for (const neutral of ['text', 'textSecondary', 'textMuted'] as const) {
    for (const [surfaceName, surfaceHex] of textSurfaces) {
      checks.push(makeCheck(scheme, neutral, `on ${surfaceName}`, theme[neutral], surfaceHex, TEXT_CONTRAST_MIN));
    }
  }
  // Interactive boundaries must be distinguishable from the surface.
  checks.push(makeCheck(scheme, 'borderStrong', 'on surface', theme.borderStrong, theme.surface, UI_CONTRAST_MIN));
  // Primary hero CTA ink on CTA fill.
  checks.push(makeCheck(scheme, 'ctaPrimary', 'on/base', theme.ctaPrimaryOn, theme.ctaPrimary, TEXT_CONTRAST_MIN));
  // Stage text roles on the theme-native stage surface.
  for (const role of ['stageInk', 'stageWarn', 'stageError', 'stageMuted'] as const) {
    checks.push(makeCheck(scheme, role, 'on stage', theme[role], theme.stage, TEXT_CONTRAST_MIN));
  }

  // Semantic families.
  for (const [name, family] of Object.entries(families)) {
    for (const [surfaceName, surfaceHex] of textSurfaces) {
      checks.push(makeCheck(scheme, name, `text on ${surfaceName}`, family.text, surfaceHex, TEXT_CONTRAST_MIN));
    }
    checks.push(makeCheck(scheme, name, 'base on surface', family.base, theme.surface, UI_CONTRAST_MIN));
    checks.push(makeCheck(scheme, name, 'softText on soft', family.softText, family.soft, TEXT_CONTRAST_MIN));
    checks.push(makeCheck(scheme, name, 'on/base', family.on, family.base, TEXT_CONTRAST_MIN));
  }

  // Domain identities.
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

/** Parse `rgba(r, g, b, a)` or `#rrggbb` and composite over an opaque hex backdrop. */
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

/** Contrast claims for the rendered Brio shell CTAs, disabled buttons, domains, and floating dock. */
function brioChecksForScheme(scheme: 'light' | 'dark', theme: BrioTheme): ContrastCheck[] {
  const checks: ContrastCheck[] = [];

  // Tactile CTA fills paired with crisp white ink (title, subtitle, icons).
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

  // Disabled TactileButton explicit tokens (replaces opacity: 0.5).
  checks.push(
    makeCheck(scheme, 'brio:disabled', 'ink on fill', theme.disabledInk, theme.disabledFill, TEXT_CONTRAST_MIN),
  );

  // Realm accent CTAs (Play Now, Surprise Me, realm badges).
  for (const [domain, swatch] of Object.entries(theme.domains)) {
    checks.push(
      makeCheck(scheme, `brio:domain:${domain}`, 'onAccent/accent', swatch.onAccent, swatch.accent, TEXT_CONTRAST_MIN),
    );
  }

  // Floating dock labels & icons over composited dock surface and active pill.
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

/** All contrast claims for the Brio shell across both schemes. */
export function auditBrioPalette(): ContrastCheck[] {
  return [
    ...brioChecksForScheme('light', BRIO_LIGHT),
    ...brioChecksForScheme('dark', BRIO_DARK),
  ];
}

/** All contrast claims for both schemes (design tokens + Brio shell CTAs & dock). */
export function auditPalette(): ContrastCheck[] {
  return [...checksForScheme('light'), ...checksForScheme('dark'), ...auditBrioPalette()];
}

/** Subset of {@link auditPalette} that fails its threshold. */
export function paletteFailures(): ContrastCheck[] {
  return auditPalette().filter((check) => !check.pass);
}
