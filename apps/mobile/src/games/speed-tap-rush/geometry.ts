import { MIN_TOUCH_TARGET } from '@/components/a11y/touch-target';

import type { FieldGeometry, TargetPosition } from './types';

/** Physical half-target clearance floor in dp (22 dp for a 44 dp target). */
export const MIN_TARGET_HALF_DP = MIN_TOUCH_TARGET / 2;

/** The visual circle and hit test share the same platform touch-target floor. */
export function targetDiameter(radius: number, width: number): number {
  return Math.max(MIN_TOUCH_TARGET, 2 * radius * width);
}

export function validFieldGeometry(geometry: FieldGeometry): boolean {
  return (
    geometry != null &&
    Number.isFinite(geometry.width) &&
    geometry.width > 0 &&
    Number.isFinite(geometry.height) &&
    geometry.height > 0
  );
}

/**
 * Normalized edge inset (`max(radiusPx, 22dp) / axisSizeDp`) so a physical
 * 44dp touch target never clips outside the playfield boundary.
 */
export function effectiveEdgeInset(radius: number, axisSizeDp: number): number {
  if (!Number.isFinite(axisSizeDp) || axisSizeDp <= 0) {
    return Math.min(0.45, Math.max(0, radius));
  }
  const physicalInset = Math.max(radius * axisSizeDp, MIN_TARGET_HALF_DP) / axisSizeDp;
  return Math.min(0.45, Math.max(0, physicalInset));
}

/**
 * Clamp a target's normalized center into the physical 44dp safe arena so
 * both rendering and hit testing share the exact same unclipped coordinates.
 */
export function clampTargetToArena(
  target: TargetPosition,
  radius: number,
  geometry: FieldGeometry,
): TargetPosition {
  if (!validFieldGeometry(geometry)) {
    return target;
  }
  const insetX = effectiveEdgeInset(radius, geometry.width);
  const insetY = effectiveEdgeInset(radius, geometry.height);
  return {
    ...target,
    x: Math.min(1 - insetX, Math.max(insetX, target.x)),
    y: Math.min(1 - insetY, Math.max(insetY, target.y)),
  };
}

/** Compare in layout dp: a circle remains circular on a nonsquare measured field. */
export function tapHitsTarget(
  x: number,
  y: number,
  target: TargetPosition,
  radius: number,
  geometry: FieldGeometry,
): boolean {
  const clamped = clampTargetToArena(target, radius, geometry);
  const dx = (x - clamped.x) * geometry.width;
  const dy = (y - clamped.y) * geometry.height;
  const hitRadius = targetDiameter(radius, geometry.width) / 2;
  return dx * dx + dy * dy <= hitRadius * hitRadius;
}
