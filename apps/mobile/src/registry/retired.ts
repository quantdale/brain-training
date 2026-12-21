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
  /** Optional concise note explaining why the game was merged or retired. */
  readonly reason?: string;
}

/**
 * Append-only map of retired/merged game ids to their preserved metadata.
 * Tombstones are preserved indefinitely so historical SQLite sessions,
 * ratings, XP, and backup exports remain readable after catalog consolidation.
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
    // Campaign 081 staged catalog prune (43 → 30): 3 merges + 10 retirements
    'attention-odd-one-out': {
      id: 'attention-odd-one-out',
      name: 'Odd One Out',
      primaryCategory: 'Attention',
      secondaryDomains: ['Speed'],
      retiredAtVersion: '2.1.0',
      supersededByGameId: 'attention-visual-search',
      reason: 'Merged 64-variant structural anomaly mode into Visual Search',
    },
    'spatial-coordinate-turn': {
      id: 'spatial-coordinate-turn',
      name: 'Coordinate Turn',
      primaryCategory: 'Spatial',
      secondaryDomains: ['Attention', 'Logic & Problem Solving'],
      retiredAtVersion: '2.1.0',
      supersededByGameId: 'spatial-grid-nav',
      reason: 'Merged 8-way 45-degree diagonal turns and multi-step moves into Grid Navigator',
    },
    'flexibility-task-switch': {
      id: 'flexibility-task-switch',
      name: 'Task Switch',
      primaryCategory: 'Flexibility',
      secondaryDomains: ['Attention'],
      retiredAtVersion: '2.1.0',
      supersededByGameId: 'flexibility-must-sort',
      reason: 'Merged correct-trial switch-cost telemetry into Prism Sort',
    },
    'memory-running-order': {
      id: 'memory-running-order',
      name: 'Running Order',
      primaryCategory: 'Memory',
      secondaryDomains: ['Attention'],
      retiredAtVersion: '2.1.0',
      reason: 'Retired in Campaign 081 43→30 catalog prune to tighten working-memory focus',
    },
    'attention-target-count': {
      id: 'attention-target-count',
      name: 'Target Count',
      primaryCategory: 'Attention',
      secondaryDomains: ['Speed'],
      retiredAtVersion: '2.1.0',
      reason: 'Retired in Campaign 081 43→30 catalog prune to reduce attention-search overlap',
    },
    'speed-quick-compare': {
      id: 'speed-quick-compare',
      name: 'Quick Compare',
      primaryCategory: 'Speed',
      secondaryDomains: ['Attention'],
      retiredAtVersion: '2.1.0',
      reason: 'Retired in Campaign 081 43→30 catalog prune to reduce comparison overlap',
    },
    'speed-reaction-time': {
      id: 'speed-reaction-time',
      name: 'Reaction Time',
      primaryCategory: 'Speed',
      secondaryDomains: ['Attention'],
      retiredAtVersion: '2.1.0',
      reason: 'Retired in Campaign 081 43→30 catalog prune due to hardware latency variance',
    },
    'speed-tap-rush': {
      id: 'speed-tap-rush',
      name: 'Tap Rush',
      primaryCategory: 'Speed',
      secondaryDomains: ['Attention'],
      retiredAtVersion: '2.1.0',
      reason: 'Retired in Campaign 081 43→30 catalog prune in favor of higher-signal speed games',
    },
    'math-missing-operator': {
      id: 'math-missing-operator',
      name: 'Missing Operator',
      primaryCategory: 'Math',
      secondaryDomains: ['Logic & Problem Solving'],
      retiredAtVersion: '2.1.0',
      reason: 'Retired in Campaign 081 43→30 catalog prune to consolidate arithmetic mechanics',
    },
    'language-word-scramble': {
      id: 'language-word-scramble',
      name: 'Word Scramble',
      primaryCategory: 'Language',
      secondaryDomains: ['Attention'],
      retiredAtVersion: '2.1.0',
      reason: 'Retired in Campaign 081 43→30 catalog prune to elevate core language games',
    },
    'language-sentence-builder': {
      id: 'language-sentence-builder',
      name: 'Sentence Builder',
      primaryCategory: 'Language',
      secondaryDomains: ['Attention', 'Speed'],
      retiredAtVersion: '2.1.0',
      reason: 'Retired in Campaign 081 43→30 catalog prune to elevate core language games',
    },
    'language-word-chain': {
      id: 'language-word-chain',
      name: 'Word Chain',
      primaryCategory: 'Language',
      secondaryDomains: ['Memory'],
      retiredAtVersion: '2.1.0',
      reason: 'Retired in Campaign 081 43→30 catalog prune to elevate core language games',
    },
    'logic-order-path': {
      id: 'logic-order-path',
      name: 'Order Path',
      primaryCategory: 'Logic & Problem Solving',
      secondaryDomains: [],
      retiredAtVersion: '2.1.0',
      reason: 'Retired in Campaign 081 43→30 catalog prune to streamline logic catalog',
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
