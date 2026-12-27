import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import * as Haptics from 'expo-haptics';

import {
  AudioHapticsService,
  AudioHapticsSettings,
  DEFAULT_AUDIO_HAPTICS_SETTINGS,
  FEEDBACK_EVENT_MAP,
  HapticType,
  SFX_ALIASES,
  SfxName,
} from './audio-haptics';

type Player = ReturnType<typeof createAudioPlayer>;

/** Map of canonical sound name → bundler-resolved asset id (a `require()` result). */
export type SfxAssetMap = Record<SfxName, number>;

export interface AudioHapticsEngineOptions {
  initialSettings?: Partial<AudioHapticsSettings>;
  sfxAssets: SfxAssetMap;
}

function resolveSfxName(name: SfxName): SfxName {
  return SFX_ALIASES[name] ?? name;
}

function impactStyleFor(type: HapticType): Haptics.ImpactFeedbackStyle | null {
  switch (type) {
    case 'light':
      return Haptics.ImpactFeedbackStyle.Light;
    case 'medium':
      return Haptics.ImpactFeedbackStyle.Medium;
    case 'heavy':
      return Haptics.ImpactFeedbackStyle.Heavy;
    default:
      return null;
  }
}

function notificationFor(type: HapticType): Haptics.NotificationFeedbackType | null {
  switch (type) {
    case 'success':
      return Haptics.NotificationFeedbackType.Success;
    case 'warning':
      return Haptics.NotificationFeedbackType.Warning;
    case 'error':
      return Haptics.NotificationFeedbackType.Error;
    default:
      return null;
  }
}

// SAFETY: expo-haptics calls reject asynchronously on unsupported platforms; attach .catch to avoid unhandled rejections and preserve fail-open gameplay.
function fireAndForgetHaptic(promise: Promise<void>): void {
  promise.catch(() => {});
}

/**
 * Create the real audio/haptics engine. Throws are not expected at construction
 * (players are created lazily/preloaded in `prepare`), but callers should treat
 * the returned object as the live service and rely on `prepare()` to surface
 * platform issues.
 */
export function createAudioHaptics(options: AudioHapticsEngineOptions): AudioHapticsService {
  const settings: AudioHapticsSettings = {
    ...DEFAULT_AUDIO_HAPTICS_SETTINGS,
    ...options.initialSettings,
  };
  const players = new Map<SfxName, Player>();
  const assets = options.sfxAssets;
  let prepared = false;
  let disposed = false;

  function getPlayer(name: SfxName): Player | undefined {
    if (disposed) return undefined;
    let player = players.get(name);
    if (player) {
      return player;
    }
    const source = assets[name];
    if (source === undefined) {
      return undefined;
    }
    try {
      player = createAudioPlayer(source);
      players.set(name, player);
      return player;
    } catch {
      return undefined;
    }
  }

  return {
    playSfx(name: SfxName): void {
      if (settings.sfxEnabled === false || disposed) {
        return;
      }
      const canonical = resolveSfxName(name);
      const player = getPlayer(canonical) ?? getPlayer(name);
      if (!player) {
        return;
      }
      try {
        // SAFETY: seekTo() is async; swallow rejections so audio failures never escape this fire-and-forget boundary.
        void Promise.resolve(player.seekTo(0)).then(() => {
          if (!disposed && settings.sfxEnabled) player.play();
        }).catch(() => undefined);
      } catch {
      }
    },

    haptic(type: HapticType): void {
      if (settings.hapticsEnabled === false || disposed) {
        return;
      }
      const impact = impactStyleFor(type);
      try {
        if (impact !== null) {
          fireAndForgetHaptic(Haptics.impactAsync(impact));
          return;
        }
        const notification = notificationFor(type);
        if (notification !== null) {
          fireAndForgetHaptic(Haptics.notificationAsync(notification));
        }
      } catch {
      }
    },

    feedback(event): void {
      const mapped = FEEDBACK_EVENT_MAP[event];
      if (!mapped) {
        return;
      }
      this.playSfx(mapped.sfx);
      this.haptic(mapped.haptic);
    },

    setSfxEnabled(enabled: boolean): void {
      settings.sfxEnabled = enabled;
    },
    setMusicEnabled(enabled: boolean): void {
      settings.musicEnabled = enabled;
    },
    setHapticsEnabled(enabled: boolean): void {
      settings.hapticsEnabled = enabled;
    },
    getSettings(): Readonly<AudioHapticsSettings> {
      return { ...settings };
    },
    isGloballyMuted(): boolean {
      return !settings.sfxEnabled && !settings.musicEnabled && !settings.hapticsEnabled;
    },

    async prepare(): Promise<void> {
      if (prepared || disposed) {
        return;
      }
      prepared = true;
      try {
        // INVARIANT: Honor iOS silent switch while mixing with other audio; single code path fails open on web.
        await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
      } catch {
      }
      // SAFETY: release() may run while setAudioModeAsync is pending; do not create players after disposal.
      if (disposed) return;
      for (const name of Object.keys(assets) as SfxName[]) {
        getPlayer(name);
      }
    },

    release(): void {
      disposed = true;
      for (const player of players.values()) {
        try {
          player.remove();
        } catch {
        }
      }
      players.clear();
    },
  };
}
