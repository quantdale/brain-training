/**
 * Campaign 023 reward moment: `<GameResults>` shows the reward card only
 * after the authoritative write succeeds, and never invents a reward from
 * the local estimate. The canonical feedback event is fire-and-forget through
 * the global sensory service, so these tests stay purely presentational.
 *
 * Change 065 adds the in-session announcement contract: the result artifact
 * (headline), the persist failure, and the workout-advance failure each
 * expose a polite live region — the workout-complete card already had one.
 * Announcement is live-region driven, so a plain re-render stays silent;
 * only a state transition changes the region's content.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Animated } from 'react-native';

import { SettingsProvider } from '@/components/settings/settings-provider';
import { expectConsoleNoise } from '@/test-utils';
import { advanceWorkoutForSession } from '@/workout/session-advance';
import { WorkoutSessionLaunchProvider } from '@/workout/session-launch-context';

import { GameResults } from '../results';

jest.mock('@/workout/session-advance', () => ({
  advanceWorkoutForSession: jest.fn(),
}));

const mockedAdvance = jest.mocked(advanceWorkoutForSession);

const PROVENANCE = {
  instanceKey: '2026-09-14',
  legIndex: 0,
  gameId: 'memory',
} as const;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('GameResults reward moment', () => {
  it('shows no reward card before persistence succeeds', async () => {
    const { queryByTestId } = await render(
      <GameResults
        gameId="demo"
        persistState="started"
        reward={{ xp: 30, coins: 2 }}
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );

    expect(queryByTestId('demo.reward')).toBeNull();
  });

  it('renders the authoritative XP and coin outcome after success', async () => {
    const { getByTestId } = await render(
      <GameResults
        gameId="demo"
        persistState="succeeded"
        reward={{ xp: 30, coins: 2 }}
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );

    const rewardCard = getByTestId('demo.reward');
    expect(rewardCard).toBeTruthy();
    expect(within(rewardCard).getByText(/\+30 XP/)).toBeTruthy();
    expect(within(rewardCard).getByText(/\+2 coins/)).toBeTruthy();
    expect(within(rewardCard).getByText('Progress saved')).toBeTruthy();

    const artifact = getByTestId('demo.result-artifact');
    expect(within(artifact).getByText(/\+30 XP/)).toBeTruthy();
    expect(within(artifact).getByText(/\+2 coins/)).toBeTruthy();
  });

  it('renders a neutral success card when only coins were paid', async () => {
    const { getByTestId } = await render(
      <GameResults
        gameId="demo"
        persistState="succeeded"
        reward={{ xp: 0, coins: 5 }}
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );

    const rewardCard = getByTestId('demo.reward');
    expect(within(rewardCard).getByText(/Reward/)).toBeTruthy();
    expect(within(rewardCard).getByText(/\+5 coins/)).toBeTruthy();
    expect(within(rewardCard).queryByText(/XP/)).toBeNull();
  });

  it('does not celebrate a failed persistence', async () => {
    const { queryByTestId } = await render(
      <GameResults
        gameId="demo"
        persistState="failed"
        lastError="disk full"
        reward={{ xp: 30, coins: 2 }}
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );

    expect(queryByTestId('demo.reward')).toBeNull();
  });
});

describe('GameResults in-session announcements', () => {
  it('announces the result headline through a polite live region', async () => {
    const { getByTestId } = await render(
      <GameResults
        gameId="demo"
        persistState="started"
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );

    const artifact = getByTestId('demo.result-artifact');
    expect(artifact.props.accessibilityLiveRegion).toBe('polite');
    // The announced region is the one that contains the headline.
    expect(within(artifact).getByTestId('demo.result-headline')).toBeTruthy();
  });

  it('exposes the persist failure as a polite live region', async () => {
    const { getByTestId } = await render(
      <GameResults
        gameId="demo"
        persistState="failed"
        lastError="disk full"
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );

    const error = getByTestId('demo.persist-error');
    expect(error.props.accessibilityLiveRegion).toBe('polite');
  });

  it('exposes a failed workout advance as a polite live region', async () => {
    mockedAdvance.mockRejectedValue(new Error('advance boom'));

    // The deliberate advance-failure diagnostic is scoped to this test.
    await expectConsoleNoise(/\[game-results\] workout advance failed/, async () => {
      await render(
        <WorkoutSessionLaunchProvider provenance={PROVENANCE}>
          <GameResults
            gameId="memory"
            persistState="succeeded"
            onRestart={() => {}}
            onQuit={() => {}}>
            <></>
          </GameResults>
        </WorkoutSessionLaunchProvider>,
      );
      await screen.findByTestId('memory.workout-advance-error');
    });

    expect(
      screen.getByTestId('memory.workout-advance-error').props
        .accessibilityLiveRegion,
    ).toBe('polite');
  });
});

describe('GameResults Peak-End unification and Retry Save (Packet 1B-4)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders +XP and +coins exactly once with zero duplicate reward cards', async () => {
    await render(
      <GameResults
        gameId="demo"
        normalizedResult={0.84}
        persistState="succeeded"
        reward={{ xp: 40, coins: 8 }}
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );

    expect(screen.getAllByText('+40 XP')).toHaveLength(1);
    expect(screen.getAllByText('+8 coins')).toHaveLength(1);
    expect(screen.getByText('Score')).toBeTruthy();
  });

  it('shows In the Challenge Zone badge for Adaptive runs in the 72-88% learning band', async () => {
    const utils = await render(
      <GameResults
        gameId="demo"
        difficulty="adaptive"
        normalizedResult={0.8}
        persistState="succeeded"
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );

    expect(screen.getByTestId('demo.challenge-zone-badge')).toHaveTextContent(
      'In the Challenge Zone',
    );

    // Outside the 72-88% band or non-adaptive difficulty omits the badge.
    await utils.rerender(
      <GameResults
        gameId="demo"
        difficulty="adaptive"
        normalizedResult={0.95}
        persistState="succeeded"
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );
    expect(screen.queryByTestId('demo.challenge-zone-badge')).toBeNull();

    await utils.rerender(
      <GameResults
        gameId="demo"
        difficulty="normal"
        normalizedResult={0.8}
        persistState="succeeded"
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );
    expect(screen.queryByTestId('demo.challenge-zone-badge')).toBeNull();
  });

  it('shows warm off-day encouragement and honest Personal Best / Mastery step', async () => {
    const utils = await render(
      <GameResults
        gameId="demo"
        normalizedResult={0.2}
        persistState="succeeded"
        masteryStep="Learning · Play 4 more sessions to leave the basics"
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );

    expect(screen.getByTestId('demo.off-day-copy')).toHaveTextContent(/warming up/i);
    expect(screen.getByTestId('demo.mastery-step')).toHaveTextContent(
      /Play 4 more sessions/,
    );
    expect(screen.queryByTestId('demo.personal-best-badge')).toBeNull();

    await utils.rerender(
      <GameResults
        gameId="demo"
        normalizedResult={0.92}
        isPersonalBest
        persistState="succeeded"
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );
    expect(screen.getByTestId('demo.personal-best-badge')).toHaveTextContent(
      'Personal Best',
    );
    expect(screen.queryByTestId('demo.off-day-copy')).toBeNull();
  });

  it('provides an explicit Retry Save button when primary DB persistence fails', async () => {
    const onRetrySave = jest.fn<() => void>();
    await render(
      <GameResults
        gameId="demo"
        persistState="failed"
        lastError="disk busy"
        onRetrySave={onRetrySave}
        onRestart={() => {}}
        onQuit={() => {}}>
        <></>
      </GameResults>,
    );

    const retryBtn = screen.getByTestId('demo.persist-retry');
    expect(retryBtn).toHaveTextContent('Retry Save');
    await fireEvent.press(retryBtn);
    expect(onRetrySave).toHaveBeenCalledTimes(1);
  });

  it('honors Camp in-app reduceAnimations override in GameResults reward entrance', async () => {
    const timingSpy = jest.spyOn(Animated, 'timing');
    timingSpy.mockClear();

    await render(
      <SettingsProvider initialReduceAnimations={true}>
        <GameResults
          gameId="demo"
          normalizedResult={0.85}
          persistState="succeeded"
          reward={{ xp: 40, coins: 8 }}
          onRestart={() => {}}
          onQuit={() => {}}>
          <></>
        </GameResults>
      </SettingsProvider>,
    );

    expect(screen.getByTestId('demo.reward')).toBeTruthy();
    expect(timingSpy).not.toHaveBeenCalled();
    timingSpy.mockRestore();
  });
});
