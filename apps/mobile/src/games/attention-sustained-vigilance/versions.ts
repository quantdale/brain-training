/**
 * Version metadata for the Sustained Vigilance game.
 *
 * `gameVersion` / `generatorVersion` are declared in `game.json`; this module
 * owns the scoring version and the numeric mapping used by the integer version
 * columns of `game_sessions`.
 */

import { packVersion } from '@/sdk/version-pack';

// 1.3.0: exact per-phase monotonic deadlines replace the 250 ms ticker (AT-03).
// 1.2.0: discrimination (go + hold − 1) scoring; tap-all / never-tap no longer earn credit.
// 1.1.0: measured display exposure replaces backdated catch-up; stale input is rejected.
export const SCORING_VERSION = '1.3.0';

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
