/**
 * Append-only retired-game tombstone registry (Change 081 / AT-14).
 *
 * When a game is merged into a successor or retired from the active playable
 * catalog (Waves 084–086), its metadata is appended here and NEVER removed.
 * Historical `game_sessions.game_id`, `rating_history`, `currency_ledger`, and
 * `xp_awards` rows remain immutable; consumers that need historical metadata
 * (progression sync, Progress analytics, Results, backup round-trips) call
 * `resolveGameMetadata(gameId)` instead of reading only the active catalog.
 *
 * Active playable surfaces (Games Library, Daily/Focus Workouts, Spotlight,
 * `/game/[id]`) read `getPlayableGames()` so retired games cannot be launched.
 */
import type { GameCategory } from '@/sdk';

export interface RetiredGameMetadata {
  readonly id: string;
  readonly name: string;
  readonly primaryCategory: GameCategory;
  readonly secondaryDomains?: readonly GameCategory[];
  /** Semantic app/catalog version at which this game was retired or merged. */
  readonly retiredAtVersion: string;
  /** Optional active successor game id when this game was merged/replaced. */
  readonly supersededByGameId?: string;
}

/**
 * Append-only map of retired/merged game ids to their preserved metadata.
 * Currently empty in Change 081; Waves 084–086 append tombstones here as
 * games are consolidated from 42 → 35.
 */
export const RETIRED_GAME_METADATA: Readonly<Record<string, RetiredGameMetadata>> =
  Object.freeze({
    'memory-pattern-tap-back': {
      id: 'memory-pattern-tap-back',
      name: 'Pattern Tap Back',
      primaryCategory: 'Memory',
      secondaryDomains: ['Attention'],
      retiredAtVersion: '2.0.0',
      supersededByGameId: 'memory',
    },
    'memory-sequence-memory': {
      id: 'memory-sequence-memory',
      name: 'Sequence Memory',
      primaryCategory: 'Memory',
      secondaryDomains: ['Attention'],
      retiredAtVersion: '2.0.0',
      supersededByGameId: 'memory',
    },
    'speed-color-match': {
      id: 'speed-color-match',
      name: 'Color Match',
      primaryCategory: 'Speed',
      secondaryDomains: ['Attention'],
      retiredAtVersion: '2.0.0',
    },
    'language-word-match': {
      id: 'language-word-match',
      name: 'Word Match',
      primaryCategory: 'Language',
      secondaryDomains: [],
      retiredAtVersion: '2.0.0',
      supersededByGameId: 'language-context-fit',
    },
    'flexibility-cue-shift': {
      id: 'flexibility-cue-shift',
      name: 'Cue Shift',
      primaryCategory: 'Flexibility',
      secondaryDomains: ['Attention'],
      retiredAtVersion: '2.0.0',
      supersededByGameId: 'flexibility-card-sort',
    },
    'flexibility-rule-flip': {
      id: 'flexibility-rule-flip',
      name: 'Rule Flip',
      primaryCategory: 'Flexibility',
      secondaryDomains: ['Attention'],
      retiredAtVersion: '2.0.0',
      supersededByGameId: 'flexibility-card-sort',
    },
    'spatial-transform-match': {
      id: 'spatial-transform-match',
      name: 'Transform Match',
      primaryCategory: 'Spatial',
      secondaryDomains: ['Logic & Problem Solving'],
      retiredAtVersion: '2.0.0',
      supersededByGameId: 'spatial-mental-rotation',
    },
  });

/** Test-only override installed by unit tests to simulate retired games. */
let testRetiredMetadataOverride: Readonly<Record<string, RetiredGameMetadata>> | null = null;

/**
 * Look up tombstone metadata for a retired/merged game id.
 *
 * Callers may pass an explicit `override` map for pure unit testing, or install
 * a process-wide test override via {@link setRetiredGameMetadataForTests}.
 */
export function getRetiredGameMetadata(
  gameId: string,
  override?: Readonly<Record<string, RetiredGameMetadata>>,
): RetiredGameMetadata | undefined {
  const source = override ?? testRetiredMetadataOverride ?? RETIRED_GAME_METADATA;
  return source[gameId];
}

/** Test-only: install (or clear with `null`) simulated retired-game tombstones. */
export function setRetiredGameMetadataForTests(
  override: Readonly<Record<string, RetiredGameMetadata>> | null,
): void {
  testRetiredMetadataOverride = override;
}
