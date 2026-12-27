import { useEffect, useRef, type ReactNode } from 'react';

import { useSettings } from '@/components/settings/settings-provider';
import { createAudioHaptics, type SfxAssetMap } from '@/sdk/audio-haptics-real';
import {
  createNoopAudioHaptics,
  setLiveAudioHaptics,
  type AudioHapticsService,
} from '@/sdk';

// INVARIANT: Literal require() calls ensure Metro bundles every SFX asset at build time.
const SFX_ASSETS: SfxAssetMap = {
  tap: require('../../../assets/sfx/tap.wav'),
  correct: require('../../../assets/sfx/correct.wav'),
  wrong: require('../../../assets/sfx/wrong.wav'),
  success: require('../../../assets/sfx/success.wav'),
  failure: require('../../../assets/sfx/failure.wav'),
  record: require('../../../assets/sfx/record.wav'),
  reward: require('../../../assets/sfx/reward.wav'),
};

export function AudioHapticsProvider({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const serviceRef = useRef<AudioHapticsService | null>(null);

  useEffect(() => {
    // INVARIANT: Construct the audio/haptics engine inside the effect (not render) so StrictMode remounts create a fresh non-disposed engine.
    const service = createAudioHaptics({
      initialSettings: {
        sfxEnabled: settings.sfx,
        hapticsEnabled: settings.haptics,
        musicEnabled: false,
      },
      sfxAssets: SFX_ASSETS,
    });
    serviceRef.current = service;
    setLiveAudioHaptics(service);
    void service.prepare();
    return () => {
      setLiveAudioHaptics(createNoopAudioHaptics());
      service.release();
      serviceRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-once service lifecycle; settings sync runs in separate effect below
  }, []);

  useEffect(() => {
    serviceRef.current?.setSfxEnabled(settings.sfx);
  }, [settings.sfx]);

  useEffect(() => {
    serviceRef.current?.setHapticsEnabled(settings.haptics);
  }, [settings.haptics]);

  return <>{children}</>;
}
