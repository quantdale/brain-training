/**
 * Version metadata for the Color Stroop game.
 *
 * `gameVersion` / `generatorVersion` are declared in `game.json` (the single
 * source of truth consumed by the registry generator); this module only owns
 * the scoring version and the numeric mapping used by the integer version
 * columns of `game_sessions`.
 */

import { packVersion } from '@/sdk/version-pack';

// 1.5: normalization speed term is relative to the level's stimulus window.
// 1.4: only in-window, current-trial input scores; deadlines and reaction
// times use the same active clock. Historical session metadata is preserved.
// Mean/fastest use only counted correct responses; no samples persist as null.
// 1.8: per-trial window-relative speed bonus (fixes retroactive Adaptive RT grading) + Stroop interference.
export const SCORING_VERSION = '1.8.0';

/**
 * Pack a semantic version string into the integer recorded in the db
 * (`game_sessions.game_version` and friends).
 *
 * 074: the definition moved to `packVersion` in `@/sdk/version-pack`, and this
 * per-game export is kept only so the module's public surface is unchanged.
 * There were 42 identical copies in three different bodies, and 29 of their
 * comments described an algorithm the code did not implement. An absent
 * (`null`) version now maps to a documented sentinel instead of throwing,
 * because `GameDefinition` permits `generatorVersion: null` for non-procedural
 * games while the db column is `NOT NULL`.
 */
export function versionToNumber(version: string | null | undefined): number {
  return packVersion(version);
}
