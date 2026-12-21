/**
 * Deterministic 64-variant procedural SVG geometric anomaly engine for Visual Search.
 *
 * Ported from `attention-odd-one-out` (merged into `attention-visual-search` in
 * Campaign 081) to enrich higher-difficulty and adaptive Visual Search rounds
 * with structural odd-one-out boards alongside Treisman conjunction rounds.
 *
 * CVD-safe & Dark-Mode-safe design:
 * - 64 distinct procedural SVG geometric anomaly families (16 per subtlety tier,
 *   0 = easiest … 3 = hardest) combining shape, fill pattern/hatching, inner
 *   geometry, satellite dot/pip count, directional notch placement, and
 *   rotation/orientation.
 * - ZERO color-only pairs and ZERO red-green pairs: majority and odd always
 *   share the same CVD-safe palette and differ along exactly one structural
 *   geometric dimension.
 * - Separate Light and Dark palettes guarantee >= 4.5:1 luminance contrast on
 *   both Atelier Light (`#FFFDF9` / `#FFFFFF`) and Atelier Dark (`#111827` /
 *   `#1E2430`) surfaces, preventing dark-mode contrast collapse.
 */
import type { DifficultyLevel, Rng } from '@/sdk';

export type VisualSearchRoundMode = 'conjunction' | 'anomaly';

export type AnomalyShape =
  | 'circle'
  | 'square'
  | 'triangle'
  | 'diamond'
  | 'hexagon'
  | 'pentagon'
  | 'shield'
  | 'arrow';

export type AnomalyFillStyle =
  | 'solid'
  | 'outline'
  | 'striped-h'
  | 'striped-d'
  | 'half-left'
  | 'checkered';

export type AnomalyInnerGeometry = 'none' | 'dot' | 'ring' | 'cross' | 'bar' | 'star-dot';

export type AnomalyNotchSide = 'none' | 'top' | 'right' | 'bottom' | 'left';

export type AnomalyPalette = 'ink' | 'cobalt' | 'amber' | 'plum' | 'teal';

export interface AnomalyGlyphSpec {
  readonly shape: AnomalyShape;
  readonly fillStyle: AnomalyFillStyle;
  readonly innerGeometry: AnomalyInnerGeometry;
  readonly dotCount: 0 | 1 | 2 | 3;
  readonly notchSide: AnomalyNotchSide;
  readonly rotation: number;
  readonly palette: AnomalyPalette;
}

export type DeviationKind = 'shape' | 'fill' | 'inner' | 'dots' | 'notch' | 'orientation';

export interface DeviationSpec {
  readonly kind: DeviationKind;
  readonly key: string;
  readonly majority: AnomalyGlyphSpec;
  readonly odd: AnomalyGlyphSpec;
}

export interface AnomalyRound {
  readonly targetIndex: number;
  readonly deviation: DeviationSpec;
  readonly subtlety: number;
}

/**
 * Light-mode CVD-safe palette (>= 5.0:1 on `#FFFFFF` and Atelier Light `#FFFDF9`).
 * `ink: null` defers to the active theme's primary ink color (`theme.text`).
 */
export const ANOMALY_PALETTE_LIGHT: Readonly<Record<AnomalyPalette, string | null>> = Object.freeze({
  ink: null,
  cobalt: '#1D4ED8',
  amber: '#B45309',
  plum: '#86198F',
  teal: '#0F766E',
});

/**
 * Dark-mode CVD-safe palette (>= 7.0:1 on `#111827` and Atelier Dark surfaces).
 * Prevents dark-mode hex colors from collapsing to ~2.1:1 contrast.
 */
export const ANOMALY_PALETTE_DARK: Readonly<Record<AnomalyPalette, string | null>> = Object.freeze({
  ink: null,
  cobalt: '#60A5FA',
  amber: '#FBBF24',
  plum: '#E879F9',
  teal: '#2DD4BF',
});

export function resolveAnomalyInkColor(
  palette: AnomalyPalette,
  isDark: boolean,
  themeText: string,
): string {
  const table = isDark ? ANOMALY_PALETTE_DARK : ANOMALY_PALETTE_LIGHT;
  return table[palette] ?? themeText;
}

/** Structural dimensions that may distinguish the odd item from the majority. */
export const STRUCTURAL_DIMENSIONS = [
  'shape',
  'fillStyle',
  'innerGeometry',
  'dotCount',
  'notchSide',
  'rotation',
] as const;

type PartialGlyph = Partial<AnomalyGlyphSpec> & { readonly shape: AnomalyShape };

function glyph(spec: PartialGlyph): AnomalyGlyphSpec {
  return {
    shape: spec.shape,
    fillStyle: spec.fillStyle ?? 'solid',
    innerGeometry: spec.innerGeometry ?? 'none',
    dotCount: spec.dotCount ?? 0,
    notchSide: spec.notchSide ?? 'none',
    rotation: spec.rotation ?? 0,
    palette: spec.palette ?? 'ink',
  };
}

function makeVariant(
  kind: DeviationKind,
  key: string,
  base: PartialGlyph,
  oddPatch: Partial<Omit<AnomalyGlyphSpec, 'palette'>>,
): DeviationSpec {
  const majority = glyph(base);
  const odd: AnomalyGlyphSpec = { ...majority, ...oddPatch, palette: majority.palette };
  return { kind, key, majority, odd };
}

/** Subtlety 0 (easiest — 16 variants): high-salience outer shape swaps and bold fill contrasts. */
const SUBTLETY_0_VARIANTS: readonly DeviationSpec[] = [
  makeVariant('shape', 'shape-circle-square-solid', { shape: 'circle', fillStyle: 'solid', palette: 'ink' }, { shape: 'square' }),
  makeVariant('shape', 'shape-triangle-circle-solid', { shape: 'triangle', fillStyle: 'solid', palette: 'cobalt' }, { shape: 'circle' }),
  makeVariant('shape', 'shape-diamond-hexagon-solid', { shape: 'diamond', fillStyle: 'solid', palette: 'amber' }, { shape: 'hexagon' }),
  makeVariant('shape', 'shape-square-triangle-outline', { shape: 'square', fillStyle: 'outline', palette: 'plum' }, { shape: 'triangle' }),
  makeVariant('shape', 'shape-hexagon-circle-outline', { shape: 'hexagon', fillStyle: 'outline', palette: 'teal' }, { shape: 'circle' }),
  makeVariant('shape', 'shape-pentagon-square-solid', { shape: 'pentagon', fillStyle: 'solid', palette: 'cobalt' }, { shape: 'square' }),
  makeVariant('shape', 'shape-arrow-diamond-solid', { shape: 'arrow', fillStyle: 'solid', palette: 'ink' }, { shape: 'diamond' }),
  makeVariant('shape', 'shape-shield-circle-solid', { shape: 'shield', fillStyle: 'solid', palette: 'amber' }, { shape: 'circle' }),
  makeVariant('shape', 'shape-circle-hexagon-outline', { shape: 'circle', fillStyle: 'outline', palette: 'cobalt' }, { shape: 'hexagon' }),
  makeVariant('shape', 'shape-diamond-pentagon-solid', { shape: 'diamond', fillStyle: 'solid', palette: 'teal' }, { shape: 'pentagon' }),
  makeVariant('fill', 'fill-circle-solid-outline', { shape: 'circle', fillStyle: 'solid', palette: 'cobalt' }, { fillStyle: 'outline' }),
  makeVariant('fill', 'fill-square-outline-solid', { shape: 'square', fillStyle: 'outline', palette: 'amber' }, { fillStyle: 'solid' }),
  makeVariant('fill', 'fill-hexagon-solid-striped-h', { shape: 'hexagon', fillStyle: 'solid', palette: 'ink' }, { fillStyle: 'striped-h' }),
  makeVariant('fill', 'fill-diamond-solid-half-left', { shape: 'diamond', fillStyle: 'solid', palette: 'plum' }, { fillStyle: 'half-left' }),
  makeVariant('fill', 'fill-triangle-outline-striped-d', { shape: 'triangle', fillStyle: 'outline', palette: 'teal' }, { fillStyle: 'striped-d' }),
  makeVariant('fill', 'fill-pentagon-solid-checkered', { shape: 'pentagon', fillStyle: 'solid', palette: 'cobalt' }, { fillStyle: 'checkered' }),
];

/** Subtlety 1 (medium-easy — 16 variants): inner geometry and satellite dot/pip count differences. */
const SUBTLETY_1_VARIANTS: readonly DeviationSpec[] = [
  makeVariant('inner', 'inner-circle-none-dot', { shape: 'circle', fillStyle: 'outline', innerGeometry: 'none', palette: 'ink' }, { innerGeometry: 'dot' }),
  makeVariant('inner', 'inner-square-none-cross', { shape: 'square', fillStyle: 'outline', innerGeometry: 'none', palette: 'cobalt' }, { innerGeometry: 'cross' }),
  makeVariant('inner', 'inner-hexagon-dot-ring', { shape: 'hexagon', fillStyle: 'outline', innerGeometry: 'dot', palette: 'amber' }, { innerGeometry: 'ring' }),
  makeVariant('inner', 'inner-diamond-cross-bar', { shape: 'diamond', fillStyle: 'outline', innerGeometry: 'cross', palette: 'plum' }, { innerGeometry: 'bar' }),
  makeVariant('inner', 'inner-circle-ring-stardot', { shape: 'circle', fillStyle: 'outline', innerGeometry: 'ring', palette: 'teal' }, { innerGeometry: 'star-dot' }),
  makeVariant('inner', 'inner-pentagon-dot-cross', { shape: 'pentagon', fillStyle: 'outline', innerGeometry: 'dot', palette: 'ink' }, { innerGeometry: 'cross' }),
  makeVariant('inner', 'inner-shield-bar-ring', { shape: 'shield', fillStyle: 'outline', innerGeometry: 'bar', palette: 'cobalt' }, { innerGeometry: 'ring' }),
  makeVariant('inner', 'inner-square-none-ring', { shape: 'square', fillStyle: 'outline', innerGeometry: 'none', palette: 'amber' }, { innerGeometry: 'ring' }),
  makeVariant('dots', 'dots-circle-1-2', { shape: 'circle', fillStyle: 'solid', dotCount: 1, palette: 'cobalt' }, { dotCount: 2 }),
  makeVariant('dots', 'dots-square-2-3', { shape: 'square', fillStyle: 'outline', dotCount: 2, palette: 'ink' }, { dotCount: 3 }),
  makeVariant('dots', 'dots-hexagon-1-3', { shape: 'hexagon', fillStyle: 'solid', dotCount: 1, palette: 'teal' }, { dotCount: 3 }),
  makeVariant('dots', 'dots-diamond-0-2', { shape: 'diamond', fillStyle: 'outline', dotCount: 0, palette: 'plum' }, { dotCount: 2 }),
  makeVariant('dots', 'dots-pentagon-3-1', { shape: 'pentagon', fillStyle: 'solid', dotCount: 3, palette: 'amber' }, { dotCount: 1 }),
  makeVariant('dots', 'dots-triangle-2-1', { shape: 'triangle', fillStyle: 'outline', dotCount: 2, palette: 'cobalt' }, { dotCount: 1 }),
  makeVariant('dots', 'dots-shield-3-2', { shape: 'shield', fillStyle: 'solid', dotCount: 3, palette: 'ink' }, { dotCount: 2 }),
  makeVariant('dots', 'dots-arrow-0-1', { shape: 'arrow', fillStyle: 'outline', dotCount: 0, palette: 'teal' }, { dotCount: 1 }),
];

/** Subtlety 2 (medium-hard — 16 variants): directional orientation turns and perimeter notch placements. */
const SUBTLETY_2_VARIANTS: readonly DeviationSpec[] = [
  makeVariant('orientation', 'orient-triangle-0-90', { shape: 'triangle', fillStyle: 'solid', rotation: 0, palette: 'ink' }, { rotation: 90 }),
  makeVariant('orientation', 'orient-triangle-0-270', { shape: 'triangle', fillStyle: 'outline', rotation: 0, palette: 'cobalt' }, { rotation: 270 }),
  makeVariant('orientation', 'orient-arrow-0-90', { shape: 'arrow', fillStyle: 'solid', rotation: 0, palette: 'amber' }, { rotation: 90 }),
  makeVariant('orientation', 'orient-arrow-0-180', { shape: 'arrow', fillStyle: 'outline', rotation: 0, palette: 'plum' }, { rotation: 180 }),
  makeVariant('orientation', 'orient-arrow-90-270', { shape: 'arrow', fillStyle: 'solid', rotation: 90, palette: 'teal' }, { rotation: 270 }),
  makeVariant('orientation', 'orient-shield-0-180', { shape: 'shield', fillStyle: 'outline', rotation: 0, palette: 'cobalt' }, { rotation: 180 }),
  makeVariant('orientation', 'orient-pentagon-0-180', { shape: 'pentagon', fillStyle: 'solid', rotation: 0, palette: 'ink' }, { rotation: 180 }),
  makeVariant('orientation', 'orient-halfcircle-0-180', { shape: 'circle', fillStyle: 'half-left', rotation: 0, palette: 'amber' }, { rotation: 180 }),
  makeVariant('notch', 'notch-circle-top-bottom', { shape: 'circle', fillStyle: 'solid', notchSide: 'top', palette: 'cobalt' }, { notchSide: 'bottom' }),
  makeVariant('notch', 'notch-square-left-right', { shape: 'square', fillStyle: 'solid', notchSide: 'left', palette: 'ink' }, { notchSide: 'right' }),
  makeVariant('notch', 'notch-hexagon-top-right', { shape: 'hexagon', fillStyle: 'outline', notchSide: 'top', palette: 'teal' }, { notchSide: 'right' }),
  makeVariant('notch', 'notch-diamond-bottom-left', { shape: 'diamond', fillStyle: 'solid', notchSide: 'bottom', palette: 'plum' }, { notchSide: 'left' }),
  makeVariant('notch', 'notch-circle-none-top', { shape: 'circle', fillStyle: 'outline', notchSide: 'none', palette: 'amber' }, { notchSide: 'top' }),
  makeVariant('notch', 'notch-square-none-right', { shape: 'square', fillStyle: 'outline', notchSide: 'none', palette: 'cobalt' }, { notchSide: 'right' }),
  makeVariant('notch', 'notch-shield-right-bottom', { shape: 'shield', fillStyle: 'solid', notchSide: 'right', palette: 'ink' }, { notchSide: 'bottom' }),
  makeVariant('notch', 'notch-hexagon-left-top', { shape: 'hexagon', fillStyle: 'solid', notchSide: 'left', palette: 'amber' }, { notchSide: 'top' }),
];

/** Subtlety 3 (hardest — 16 variants): subtle rotations, hatching-angle swaps, and fine inner/pip details. */
const SUBTLETY_3_VARIANTS: readonly DeviationSpec[] = [
  makeVariant('orientation', 'orient-triangle-0-180', { shape: 'triangle', fillStyle: 'solid', rotation: 0, palette: 'ink' }, { rotation: 180 }),
  makeVariant('orientation', 'orient-diamond-0-45', { shape: 'diamond', fillStyle: 'outline', rotation: 0, palette: 'cobalt' }, { rotation: 45 }),
  makeVariant('orientation', 'orient-square-0-45', { shape: 'square', fillStyle: 'outline', rotation: 0, palette: 'amber' }, { rotation: 45 }),
  makeVariant('orientation', 'orient-hexagon-0-90', { shape: 'hexagon', fillStyle: 'outline', rotation: 0, palette: 'teal' }, { rotation: 90 }),
  makeVariant('orientation', 'orient-pentagon-dot-0-180', { shape: 'pentagon', fillStyle: 'outline', innerGeometry: 'dot', rotation: 0, palette: 'plum' }, { rotation: 180 }),
  makeVariant('orientation', 'orient-arrow-45-135', { shape: 'arrow', fillStyle: 'solid', rotation: 45, palette: 'cobalt' }, { rotation: 135 }),
  makeVariant('orientation', 'orient-striped-circle-0-90', { shape: 'circle', fillStyle: 'striped-d', rotation: 0, palette: 'ink' }, { rotation: 90 }),
  makeVariant('orientation', 'orient-halfsquare-0-90', { shape: 'square', fillStyle: 'half-left', rotation: 0, palette: 'amber' }, { rotation: 90 }),
  makeVariant('fill', 'fill-circle-striped-h-striped-d', { shape: 'circle', fillStyle: 'striped-h', palette: 'cobalt' }, { fillStyle: 'striped-d' }),
  makeVariant('fill', 'fill-square-striped-d-checkered', { shape: 'square', fillStyle: 'striped-d', palette: 'ink' }, { fillStyle: 'checkered' }),
  makeVariant('fill', 'fill-hexagon-striped-h-checkered', { shape: 'hexagon', fillStyle: 'striped-h', palette: 'plum' }, { fillStyle: 'checkered' }),
  makeVariant('inner', 'inner-hexagon-dot-ring-subtle', { shape: 'hexagon', fillStyle: 'outline', innerGeometry: 'dot', dotCount: 1, palette: 'teal' }, { innerGeometry: 'ring' }),
  makeVariant('inner', 'inner-square-cross-bar-subtle', { shape: 'square', fillStyle: 'outline', innerGeometry: 'cross', dotCount: 2, palette: 'ink' }, { innerGeometry: 'bar' }),
  makeVariant('inner', 'inner-triangle-ring-stardot', { shape: 'triangle', fillStyle: 'outline', innerGeometry: 'ring', palette: 'cobalt' }, { innerGeometry: 'star-dot' }),
  makeVariant('dots', 'dots-diamond-outlined-2-3', { shape: 'diamond', fillStyle: 'outline', innerGeometry: 'dot', dotCount: 2, palette: 'amber' }, { dotCount: 3 }),
  makeVariant('notch', 'notch-square-striped-top-left', { shape: 'square', fillStyle: 'striped-h', notchSide: 'top', palette: 'teal' }, { notchSide: 'left' }),
];

/** Candidate deviations per subtlety level (index = subtlety, 64 total). */
export const DEVIATION_VARIANTS: readonly (readonly DeviationSpec[])[] = [
  SUBTLETY_0_VARIANTS,
  SUBTLETY_1_VARIANTS,
  SUBTLETY_2_VARIANTS,
  SUBTLETY_3_VARIANTS,
];

export function renderAnomalySpecFor(
  deviation: DeviationSpec,
  isOdd: boolean,
): AnomalyGlyphSpec {
  return isOdd ? deviation.odd : deviation.majority;
}

const FILL_LABELS: Readonly<Record<AnomalyFillStyle, string>> = {
  solid: 'solid',
  outline: 'outlined',
  'striped-h': 'horizontal-striped',
  'striped-d': 'diagonal-striped',
  'half-left': 'half-filled',
  checkered: 'checkered',
};

const INNER_LABELS: Readonly<Record<AnomalyInnerGeometry, string | null>> = {
  none: null,
  dot: 'center dot',
  ring: 'center ring',
  cross: 'center cross',
  bar: 'center bar',
  'star-dot': 'center star',
};

/**
 * Concise, factual structural accessibility description of one anomaly tile's
 * SVG geometry. Never discloses whether the tile is the odd item.
 */
export function describeAnomalyGlyph(spec: AnomalyGlyphSpec): string {
  const parts: string[] = [`${FILL_LABELS[spec.fillStyle]} ${spec.shape}`];
  if (spec.rotation !== 0) {
    parts.push(`rotated ${spec.rotation} degrees`);
  }
  const inner = INNER_LABELS[spec.innerGeometry];
  if (inner !== null) {
    parts.push(inner);
  }
  if (spec.notchSide !== 'none') {
    parts.push(`${spec.notchSide} notch`);
  }
  if (spec.dotCount > 0) {
    parts.push(`${spec.dotCount} ${spec.dotCount === 1 ? 'dot' : 'dots'}`);
  }
  return parts.join(', ');
}

/** True when a deviation has zero structural differences (forbidden color-only pair). */
export function isColorOnlyDeviation(deviation: DeviationSpec): boolean {
  return STRUCTURAL_DIMENSIONS.every(
    (dim) => deviation.majority[dim] === deviation.odd[dim],
  );
}

/**
 * Determine whether a round uses Treisman Conjunction Search or the ported
 * 64-variant Structural Anomaly mode.
 *
 * - `easy`: conjunction only (clear ramp for newcomers)
 * - `normal`: late escalation rounds (7, 9, 11) mix in Anomaly boards
 * - `hard` / `expert`: alternate conjunction and Anomaly rounds starting round 2
 * - `adaptive`: interleave Anomaly boards starting round 3
 */
export function roundModeFor(
  difficulty: DifficultyLevel,
  roundIndex: number,
): VisualSearchRoundMode {
  if (difficulty === 'easy') {
    return 'conjunction';
  }
  if (difficulty === 'normal') {
    return roundIndex >= 6 && roundIndex % 2 === 1 ? 'anomaly' : 'conjunction';
  }
  if (difficulty === 'adaptive') {
    return roundIndex >= 2 && roundIndex % 2 === 0 ? 'anomaly' : 'conjunction';
  }
  // hard & expert
  return roundIndex >= 1 && roundIndex % 2 === 1 ? 'anomaly' : 'conjunction';
}

/**
 * Compute subtlety tier (0..3) for an Anomaly round based on difficulty and
 * progression through the session.
 */
export function anomalySubtletyFor(
  difficulty: DifficultyLevel,
  roundIndex: number,
  totalRounds: number,
): number {
  const progress = totalRounds > 1 ? Math.min(1, Math.max(0, roundIndex / (totalRounds - 1))) : 0;
  if (difficulty === 'expert') {
    return progress >= 0.4 ? 3 : 2;
  }
  if (difficulty === 'hard') {
    return Math.min(3, 1 + Math.floor(progress * 3));
  }
  if (difficulty === 'adaptive') {
    return Math.min(3, Math.floor(progress * 4));
  }
  // normal late rounds: subtlety 0..2
  return Math.min(2, Math.floor(progress * 3));
}

export interface PickAnomalyDeviationInput {
  readonly rng: Rng;
  readonly roundIndex: number;
  readonly subtlety: number;
  readonly prevDeviationKey: string | null;
}

/**
 * Deterministically pick a deviation variant for the given subtlety tier,
 * avoiding consecutive verbatim repeats of the previous anomaly key.
 */
export function pickAnomalyDeviation(input: PickAnomalyDeviationInput): DeviationSpec {
  const { rng, roundIndex, subtlety, prevDeviationKey } = input;
  if (!Number.isInteger(subtlety) || subtlety < 0 || subtlety >= DEVIATION_VARIANTS.length) {
    throw new RangeError(
      `attention-visual-search: anomaly subtlety must be an integer in [0, ${DEVIATION_VARIANTS.length - 1}], got ${subtlety}`,
    );
  }
  const variants = DEVIATION_VARIANTS[subtlety];
  let chosen = variants[0];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const fork = rng.fork(`anomaly:${roundIndex}:attempt:${attempt}`);
    chosen = fork.pick(variants);
    if (prevDeviationKey === null || chosen.key !== prevDeviationKey) {
      return chosen;
    }
  }
  return chosen;
}
