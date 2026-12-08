// Jest globals imported explicitly (repo has no @types/jest).
import TestRenderer, { act } from 'react-test-renderer';
import { StrictMode, useEffect } from 'react';
import { describe, expect, it, jest } from '@jest/globals';

import { SettingsProvider, useSettings, type Settings, type SettingsContextValue } from '../settings-provider';

// Probe that captures the live context value into a sink ref for assertions.
function Probe({ sinkRef }: { sinkRef: { current: SettingsContextValue | null } }) {
  const ctx = useSettings();
  useEffect(() => {
    sinkRef.current = ctx;
  });
  return null;
}

describe('SettingsProvider persistence', () => {
  it('seeds initialSettings and persists merged changes via onSettingsChange', () => {
    const sinkRef = { current: null as SettingsContextValue | null };
    const onChange = jest.fn<(settings: Settings) => void>();
    act(() => {
      TestRenderer.create(
        <SettingsProvider initialSettings={{ sfx: false }} onSettingsChange={onChange}>
          <Probe sinkRef={sinkRef} />
        </SettingsProvider>,
      );
    });

    expect(sinkRef.current).not.toBeNull();
    expect(sinkRef.current!.settings.sfx).toBe(false);
    expect(sinkRef.current!.settings.haptics).toBe(true); // untouched default preserved

    act(() => sinkRef.current!.setSetting('sfx', true));

    expect(sinkRef.current!.settings.sfx).toBe(true);
    expect(onChange).toHaveBeenCalledWith({ sfx: true, haptics: true });
  });

  it('persists haptics toggle independently', () => {
    const sinkRef = { current: null as SettingsContextValue | null };
    const onChange = jest.fn<(settings: Settings) => void>();
    act(() => {
      TestRenderer.create(
        <SettingsProvider onSettingsChange={onChange}>
          <Probe sinkRef={sinkRef} />
        </SettingsProvider>,
      );
    });

    act(() => sinkRef.current!.setSetting('haptics', false));

    expect(sinkRef.current!.settings.haptics).toBe(false);
    expect(onChange).toHaveBeenCalledWith({ sfx: true, haptics: false });
  });

  it('persists exactly once per toggle even when React replays the render (StrictMode)', () => {
    // React may invoke state updaters more than once (StrictMode) and discard
    // the extra render. Persisting from inside the updater therefore risks a
    // double write; the provider must compute the next value outside it.
    const sinkRef = { current: null as SettingsContextValue | null };
    const onChange = jest.fn<(settings: Settings) => void>();
    act(() => {
      TestRenderer.create(
        <StrictMode>
          <SettingsProvider onSettingsChange={onChange}>
            <Probe sinkRef={sinkRef} />
          </SettingsProvider>
        </StrictMode>,
      );
    });

    act(() => sinkRef.current!.setSetting('sfx', false));

    expect(sinkRef.current!.settings.sfx).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ sfx: false, haptics: true });
  });

  it('tracks explicit reduceAnimations override and hydrates it from profile settings', () => {
    const sinkRef = { current: null as SettingsContextValue | null };
    const onReduceChange = jest.fn<(value: boolean) => void>();
    act(() => {
      TestRenderer.create(
        <SettingsProvider onReduceAnimationsChange={onReduceChange}>
          <Probe sinkRef={sinkRef} />
        </SettingsProvider>,
      );
    });

    expect(sinkRef.current!.reduceAnimationsOverride).toBeUndefined();

    act(() => sinkRef.current!.setReduceAnimations(true));
    expect(sinkRef.current!.reduceAnimationsOverride).toBe(true);
    expect(onReduceChange).toHaveBeenCalledWith(true);

    act(() => sinkRef.current!.hydratePreferences({ sfx: false, haptics: true, reduceAnimations: false }));
    expect(sinkRef.current!.reduceAnimationsOverride).toBe(false);
    expect(sinkRef.current!.settings).toEqual({ sfx: false, haptics: true });

    // Missing key restores OS-default state (`undefined`).
    act(() => sinkRef.current!.hydratePreferences({ sfx: true, haptics: true }));
    expect(sinkRef.current!.reduceAnimationsOverride).toBeUndefined();
  });
});
