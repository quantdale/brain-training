/**
 * Single shared semantic-version packer for integer DB columns
 * (`game_sessions.game_version`, `generator_version`, `scoring_version`).
 *
 * Per-game `versionToNumber` helpers delegate here so every game uses the
 * exact same order-preserving encoding in a shared table.
 *
 * Absent versions (`null`/`undefined`) are accepted because
 * `GameDefinition.generatorVersion` is `null` for non-procedural games
 * (curated packs, validated templates), while the DB column is `NOT NULL`;
 * absent versions map to {@link ABSENT_VERSION_NUMBER}.
 *
 * Full version strings always travel with raw results and diagnostic
 * metadata (constitution §21), so the packed integer is a sortable index,
 * not the provenance record of record.
 */

import type { GameDefinition } from './types/game-definition';

/**
 * The packed value used when a version is absent (`null`/`undefined`), i.e. a
 * non-procedural game with no generator to version.
 *
 * `0` is chosen because it is below every real packed version (the minimum
 * meaningful version `0.0.1` packs to 1) and therefore sorts FIRST, which is the
 * right order for "no version": a query for the oldest sessions finds
 * non-procedural ones before any procedural game.
 */
export const ABSENT_VERSION_NUMBER = 0;

/** Multipliers, named so the packing is readable at the call sites. */
const MAJOR = 1_000_000;
const MINOR = 1_000;
const PATCH = 1;

/**
 * Pack `major.minor.patch` into a single sortable integer.
 *
 * `minor` and `patch` are each clamped to 0–999 so the packing stays
 * order-preserving: `1.2.3` < `1.10.0` < `2.0.0`, which is what makes a numeric
 * comparison on the column meaningful. A component above the range is clamped
 * rather than allowed to overflow into the next component's place, because an
 * overflow would silently reorder versions.
 *
 * An absent version (`null`/`undefined`) packs to {@link ABSENT_VERSION_NUMBER}.
 * A malformed string is a programming error and throws, naming the input: a
 * silently-defaulted version would make a version bump look like no change at
 * all, which defeats the reason the column exists.
 */
export function packVersion(version: GameDefinition['generatorVersion'] | string | undefined): number {
  if (version === null || version === undefined || version === '') {
    return ABSENT_VERSION_NUMBER;
  }
  // Anchored and strict on numeric parts while allowing a semver
  // prerelease/build suffix so inputs like `1.0.0-beta` parse cleanly instead
  // of producing NaN for a `NOT NULL INTEGER` column. Non-numeric parts
  // (e.g. `1.2.x`) are rejected rather than silently coerced.
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?$/.exec(version);
  if (match === null) {
    throw new Error(
      `packVersion: "${version}" is not a version of the form major[.minor[.patch]]` +
        `[-prerelease]. Each numeric part must be digits; a ` +
        `partially-parseable value would pack to a number indistinguishable ` +
        `from another version, and an unparseable one would corrupt a ` +
        `NOT NULL INTEGER column.`,
    );
  }
  const major = Number(match[1]);
  const minor = Number(match[2] ?? 0);
  const patch = Number(match[3] ?? 0);
  return (
    Math.min(major, 999) * MAJOR + Math.min(minor, 999) * MINOR + Math.min(patch, 999) * PATCH
  );
}

/**
 * Unpack a value produced by {@link packVersion}, for diagnostics and tests.
 * Round-trips every version in range; returns `null` for the absent sentinel.
 */
export function unpackVersion(value: number): string | null {
  if (value === ABSENT_VERSION_NUMBER) return null;
  const major = Math.floor(value / MAJOR);
  const minor = Math.floor((value % MAJOR) / MINOR);
  const patch = value % MINOR;
  return `${major}.${minor}.${patch}`;
}
