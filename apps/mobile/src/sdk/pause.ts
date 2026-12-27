import { testId } from './testid';

export interface PauseOverlaySpec {
  readonly opaque: true;
  readonly hidesChallenge: true;
  readonly strongBlur: true;
  readonly accessibilityLabel: string;
  readonly testID: string;
}

/** Reference spec values for a game's pause overlay. */
export function createPauseOverlaySpec(gameId: string): PauseOverlaySpec {
  return {
    opaque: true,
    hidesChallenge: true,
    strongBlur: true,
    accessibilityLabel: 'Paused. Challenge hidden.',
    testID: testId(gameId, 'pause-overlay'),
  };
}
