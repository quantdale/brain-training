/** Game-defined or canonical sound names. */
export type SfxName = string;

/** Differentiated haptic types; engines map these to platform patterns. */
export type HapticType = 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error';

/**
 * Canonical feedback events. Games should prefer `feedback(event)` over
 * ad-hoc `playSfx`/`haptic` pairs; the real engine maps each event to a
 * sound asset and a haptic pattern (see `FEEDBACK_EVENT_MAP`).
 */
export type FeedbackEvent =
  | 'tap'
  | 'correct'
  | 'wrong'
  | 'success'
  | 'failure'
  | 'record'
  | 'reward';

export const FEEDBACK_EVENTS: readonly FeedbackEvent[] = [
  'tap',
  'correct',
  'wrong',
  'success',
  'failure',
  'record',
  'reward',
];

/**
 * Mapping from each canonical feedback event to the sound asset name and the
 * haptic pattern it should trigger. `playSfx` resolves asset names through
 * `SFX_ALIASES` first, so game-defined names funnel into this small set.
 */
export const FEEDBACK_EVENT_MAP: Readonly<Record<FeedbackEvent, { sfx: SfxName; haptic: HapticType }>> =
  Object.freeze({
    tap: { sfx: 'tap', haptic: 'light' },
    correct: { sfx: 'correct', haptic: 'light' },
    wrong: { sfx: 'wrong', haptic: 'warning' },
    success: { sfx: 'success', haptic: 'success' },
    failure: { sfx: 'failure', haptic: 'error' },
    record: { sfx: 'record', haptic: 'success' },
    reward: { sfx: 'reward', haptic: 'success' },
  });

/**
 * Alias table mapping the many game-specific sound names used across the
 * catalog onto the small canonical asset set. Unknown names passed to
 * `playSfx` fall through to the raw name (which simply yields no sound when
 * no asset is registered), so a missing alias degrades gracefully rather than
 * throwing. Keep this in sync with the asset set owned by the real engine.
 */
export const SFX_ALIASES: Readonly<Record<string, SfxName>> = Object.freeze({
  'tile-flip': 'tap',
  'speed-trigger': 'tap',
  'memory-tile-correct': 'correct',
  'memory-sequence-memory-tile-correct': 'correct',
  'visual-search-hit': 'correct',
  'odd-one-out-correct': 'correct',
  'logic-option-correct': 'correct',
  'language-word-match-correct': 'correct',
  'language-context-fit-correct': 'correct',
  'flexibility-card-correct': 'correct',
  'flexibility-cue-correct': 'correct',
  'math-fast-math-correct': 'correct',
  'math-missing-operator-correct': 'correct',
  'spatial-answer-correct': 'correct',
  'memory-tile-wrong': 'wrong',
  'memory-sequence-memory-tile-wrong': 'wrong',
  'visual-search-miss': 'wrong',
  'odd-one-out-wrong': 'wrong',
  'logic-option-wrong': 'wrong',
  'language-word-match-wrong': 'wrong',
  'language-context-fit-wrong': 'wrong',
  'flexibility-card-wrong': 'wrong',
  'flexibility-cue-wrong': 'wrong',
  'math-fast-math-wrong': 'wrong',
  'math-missing-operator-wrong': 'wrong',
  'spatial-answer-wrong': 'wrong',
  'speed-false-start': 'wrong',
});

export interface AudioHapticsSettings {
  sfxEnabled: boolean;
  musicEnabled: boolean;
  hapticsEnabled: boolean;
}

export const DEFAULT_AUDIO_HAPTICS_SETTINGS: Readonly<AudioHapticsSettings> = Object.freeze({
  sfxEnabled: true,
  musicEnabled: false,
  hapticsEnabled: true,
});

/**
 * The audio/haptics service. Every method is synchronous and fire-and-forget:
 * callers (gameplay) must never await feedback, so audio/haptic latency can
 * never affect scoring or timing-sensitive mechanics.
 */
export interface AudioHapticsService {
  playSfx(name: SfxName): void;
  haptic(type: HapticType): void;
  feedback(event: FeedbackEvent): void;
  setSfxEnabled(enabled: boolean): void;
  setMusicEnabled(enabled: boolean): void;
  setHapticsEnabled(enabled: boolean): void;
  getSettings(): Readonly<AudioHapticsSettings>;
  isGloballyMuted(): boolean;
  prepare(): Promise<void>;
  release(): void;
}

/**
 * Working no-op implementation: updates mute flags, plays nothing. Safe to use
 * in tests, as the default live service before production injection, and as a
 * graceful fallback when the platform is unsupported.
 */
export function createNoopAudioHaptics(
  initial: Partial<AudioHapticsSettings> = {},
): AudioHapticsService {
  const settings: AudioHapticsSettings = { ...DEFAULT_AUDIO_HAPTICS_SETTINGS, ...initial };
  return {
    playSfx: () => {},
    haptic: () => {},
    feedback: () => {},
    setSfxEnabled: (enabled) => {
      settings.sfxEnabled = enabled;
    },
    setMusicEnabled: (enabled) => {
      settings.musicEnabled = enabled;
    },
    setHapticsEnabled: (enabled) => {
      settings.hapticsEnabled = enabled;
    },
    getSettings: () => settings,
    isGloballyMuted: () =>
      !settings.sfxEnabled && !settings.musicEnabled && !settings.hapticsEnabled,
    prepare: async () => {},
    release: () => {},
  };
}

/** Shared no-op singleton (default live service until production injects a real one). */
export const noopAudioHaptics: AudioHapticsService = createNoopAudioHaptics();

let liveService: AudioHapticsService = noopAudioHaptics;

/** Returns the currently injected live audio/haptics service. */
export function getAudioHaptics(): AudioHapticsService {
  return liveService;
}

/** Replace the live service (used by production injection and tests). */
export function setLiveAudioHaptics(service: AudioHapticsService): void {
  liveService = service;
}

/**
 * Stable delegating service. Every method forwards to whatever is currently the
 * live service, so importing `liveAudioHaptics` once and calling it from game
 * code keeps working across the no-op → real engine swap.
 */
export const liveAudioHaptics: AudioHapticsService = {
  playSfx: (name) => getAudioHaptics().playSfx(name),
  haptic: (type) => getAudioHaptics().haptic(type),
  feedback: (event) => getAudioHaptics().feedback(event),
  setSfxEnabled: (enabled) => getAudioHaptics().setSfxEnabled(enabled),
  setMusicEnabled: (enabled) => getAudioHaptics().setMusicEnabled(enabled),
  setHapticsEnabled: (enabled) => getAudioHaptics().setHapticsEnabled(enabled),
  getSettings: () => getAudioHaptics().getSettings(),
  isGloballyMuted: () => getAudioHaptics().isGloballyMuted(),
  prepare: () => getAudioHaptics().prepare(),
  release: () => getAudioHaptics().release(),
};
