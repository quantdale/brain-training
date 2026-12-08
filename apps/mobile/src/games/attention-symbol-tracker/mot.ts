/**
 * Deterministic Pylyshyn Multiple-Object Tracking (MOT) trajectory engine.
 *
 * Generates seeded smooth trajectories for every token orb across a normalized
 * [0, 1] × [0, 1] arena with:
 * - wall bounces inside `[ORB_MARGIN, 1 - ORB_MARGIN]`,
 * - pairwise elastic collision separation so orbs never overlap,
 * - smooth landing convergence into each token's final `respondBoard` cell so
 *   the moving orbs settle cleanly into the selectable grid, and
 * - clean reduced-motion fallback (`sampleMotPosition(..., true)`) that steps
 *   smoothly along direct linear paths from start cell to end cell.
 */
import type { Rng } from '@/sdk';

export interface MotPoint {
  readonly x: number;
  readonly y: number;
}

export interface MotOrbTrajectory {
  readonly symbolId: number;
  readonly tracked: boolean;
  readonly startCell: number;
  readonly endCell: number;
  /** Deterministic physics waypoints sampled across t ∈ [0, 1]. */
  readonly waypoints: readonly MotPoint[];
  /** Direct start/end centers used for reduced-motion linear fallback. */
  readonly linearStart: MotPoint;
  readonly linearEnd: MotPoint;
}

/** Normalized orb radius in [0, 1] arena coordinates. */
export const ORB_RADIUS = 0.075;
/** Wall bounce margin keeping orbs fully inside the SVG viewport. */
export const ORB_MARGIN = 0.11;
/** Minimum center-to-center separation enforced between any two orbs. */
export const MIN_ORB_SEPARATION = ORB_RADIUS * 2 + 0.025;
/** Number of discrete physics steps sampled per trajectory. */
export const TRAJECTORY_STEPS = 32;
/** Fraction of the observe window spent highlighting tracked targets before motion starts. */
export const CUE_HOLD_FRACTION = 0.3;

const EMPTY_CELL = -1;

/** Convert a cell index on a square `gridSize` board to its normalized center in [0, 1]². */
export function cellCenter(cellIndex: number, gridSize: number): MotPoint {
  const side = Math.max(1, Math.round(Math.sqrt(gridSize)));
  const row = Math.floor(cellIndex / side);
  const col = cellIndex % side;
  const x = (col + 0.5) / side;
  const y = (row + 0.5) / side;
  return {
    x: Math.min(1 - ORB_MARGIN, Math.max(ORB_MARGIN, x)),
    y: Math.min(1 - ORB_MARGIN, Math.max(ORB_MARGIN, y)),
  };
}

interface SimOrb {
  readonly symbolId: number;
  readonly tracked: boolean;
  readonly startCell: number;
  readonly endCell: number;
  readonly linearStart: MotPoint;
  readonly linearEnd: MotPoint;
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly waypoints: MotPoint[];
}

/**
 * Generate deterministic seeded MOT trajectories for all tokens present on the
 * observe board. Every orb starts at its `observeBoard` cell center, bounces
 * off walls and separates from neighbors, then steers smoothly into its
 * `respondBoard` cell center.
 */
export function generateMotTrajectories(
  fork: Rng,
  gridSize: number,
  observeBoard: readonly number[],
  respondBoard: readonly number[],
  trackedSymbolIds: readonly number[],
): MotOrbTrajectory[] {
  const trackedSet = new Set(trackedSymbolIds);
  const endCellBySymbol = new Map<number, number>();
  respondBoard.forEach((symbolId, cellIndex) => {
    if (symbolId !== EMPTY_CELL) {
      endCellBySymbol.set(symbolId, cellIndex);
    }
  });

  const orbs: SimOrb[] = [];
  observeBoard.forEach((symbolId, startCell) => {
    if (symbolId === EMPTY_CELL) return;
    const endCell = endCellBySymbol.get(symbolId) ?? startCell;
    const linearStart = cellCenter(startCell, gridSize);
    const linearEnd = cellCenter(endCell, gridSize);
    // Deterministic seeded initial velocity (angle + speed in arena-widths/sec).
    const angle = fork.next() * Math.PI * 2;
    const speed = 0.55 + fork.next() * 0.35;
    orbs.push({
      symbolId,
      tracked: trackedSet.has(symbolId),
      startCell,
      endCell,
      linearStart,
      linearEnd,
      x: linearStart.x,
      y: linearStart.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      waypoints: [{ x: linearStart.x, y: linearStart.y }],
    });
  });

  const dt = 1 / TRAJECTORY_STEPS;
  const settleStartStep = Math.floor(TRAJECTORY_STEPS * 0.72);

  for (let step = 1; step <= TRAJECTORY_STEPS; step += 1) {
    // 1. Advance positions + wall bounce reflection.
    for (const orb of orbs) {
      orb.x += orb.vx * dt;
      orb.y += orb.vy * dt;

      if (orb.x < ORB_MARGIN) {
        orb.x = ORB_MARGIN + (ORB_MARGIN - orb.x);
        orb.vx = Math.abs(orb.vx);
      } else if (orb.x > 1 - ORB_MARGIN) {
        orb.x = 1 - ORB_MARGIN - (orb.x - (1 - ORB_MARGIN));
        orb.vx = -Math.abs(orb.vx);
      }

      if (orb.y < ORB_MARGIN) {
        orb.y = ORB_MARGIN + (ORB_MARGIN - orb.y);
        orb.vy = Math.abs(orb.vy);
      } else if (orb.y > 1 - ORB_MARGIN) {
        orb.y = 1 - ORB_MARGIN - (orb.y - (1 - ORB_MARGIN));
        orb.vy = -Math.abs(orb.vy);
      }

      // Clamp defensively inside arena bounds.
      orb.x = Math.min(1 - ORB_MARGIN, Math.max(ORB_MARGIN, orb.x));
      orb.y = Math.min(1 - ORB_MARGIN, Math.max(ORB_MARGIN, orb.y));
    }

    // 2. Pairwise elastic collision separation so orbs never overlap.
    for (let i = 0; i < orbs.length; i += 1) {
      for (let j = i + 1; j < orbs.length; j += 1) {
        const a = orbs[i];
        const b = orbs[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist < MIN_ORB_SEPARATION) {
          const nx = dist > 1e-4 ? dx / dist : 1;
          const ny = dist > 1e-4 ? dy / dist : 0;
          const overlap = (MIN_ORB_SEPARATION - dist) * 0.5;
          a.x = Math.min(1 - ORB_MARGIN, Math.max(ORB_MARGIN, a.x - nx * overlap));
          a.y = Math.min(1 - ORB_MARGIN, Math.max(ORB_MARGIN, a.y - ny * overlap));
          b.x = Math.min(1 - ORB_MARGIN, Math.max(ORB_MARGIN, b.x + nx * overlap));
          b.y = Math.min(1 - ORB_MARGIN, Math.max(ORB_MARGIN, b.y + ny * overlap));

          // Reflect normal relative velocity if approaching.
          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const approach = rvx * nx + rvy * ny;
          if (approach < 0) {
            a.vx += approach * nx;
            a.vy += approach * ny;
            b.vx -= approach * nx;
            b.vy -= approach * ny;
          }
        }
      }
    }

    // 3. Smoothly converge to each orb's final `respondBoard` cell in the closing segment.
    if (step >= settleStartStep) {
      const remainingSteps = TRAJECTORY_STEPS - step;
      const blend = remainingSteps <= 0 ? 1 : 1 / (remainingSteps + 1);
      for (const orb of orbs) {
        orb.x += (orb.linearEnd.x - orb.x) * blend;
        orb.y += (orb.linearEnd.y - orb.y) * blend;
      }
    }

    for (const orb of orbs) {
      orb.waypoints.push({ x: orb.x, y: orb.y });
    }
  }

  return orbs.map((orb) => ({
    symbolId: orb.symbolId,
    tracked: orb.tracked,
    startCell: orb.startCell,
    endCell: orb.endCell,
    waypoints: orb.waypoints,
    linearStart: orb.linearStart,
    linearEnd: orb.linearEnd,
  }));
}

/**
 * Sample an orb's normalized position at `motionProgress` ∈ [0, 1].
 *
 * When `reducedMotion` is true, uses smooth linear steps directly from
 * `linearStart` to `linearEnd` so tracking stays calm and fully playable.
 */
export function sampleMotPosition(
  trajectory: MotOrbTrajectory,
  motionProgress: number,
  reducedMotion: boolean,
): MotPoint {
  const t = Math.min(1, Math.max(0, motionProgress));
  if (reducedMotion || trajectory.waypoints.length < 2) {
    // Smoothstep linear interpolation along the direct path.
    const eased = t * t * (3 - 2 * t);
    return {
      x: trajectory.linearStart.x + (trajectory.linearEnd.x - trajectory.linearStart.x) * eased,
      y: trajectory.linearStart.y + (trajectory.linearEnd.y - trajectory.linearStart.y) * eased,
    };
  }
  const scaled = t * (trajectory.waypoints.length - 1);
  const idx = Math.min(trajectory.waypoints.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const p0 = trajectory.waypoints[idx];
  const p1 = trajectory.waypoints[idx + 1];
  return {
    x: p0.x + (p1.x - p0.x) * frac,
    y: p0.y + (p1.y - p0.y) * frac,
  };
}
