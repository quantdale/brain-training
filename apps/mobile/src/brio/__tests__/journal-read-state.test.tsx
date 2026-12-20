import { beforeEach, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';

import type { BrioJournalData } from '@/brio/data';
import BrioYouScreen from '@/brio/screens/you-screen';
import type { SettingsContextValue } from '@/components/settings/settings-provider';
import type { DbDataResult } from '@/hooks/use-db-data';

const EMPTY: BrioJournalData = {
  ratings: [], recentGameIds: [], balance: 0, xp: 0, dates: [], covered: [],
  recent: [], totalSessions: 0, gameCounts: {}, dailyCounts: {}, loadedAt: 0,
  blitzBest: 0, blitzBestStreak: 0, blitzEndlessBest: 0, claimableCount: 0,
  streakInventory: { freeze: 0, shield: 0, recovery: 0 },
};
const mockRetry = jest.fn();
let mockJournal: DbDataResult<BrioJournalData> & { refresh: () => void };
let mockSettings: SettingsContextValue;

jest.mock('@/brio/data', () => ({ useBrioJournal: () => mockJournal }));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual<{ default: Record<string, unknown> }>('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/settings/settings-provider', () => ({
  ...jest.requireActual<typeof import('@/components/settings/settings-provider')>('@/components/settings/settings-provider'),
  useOptionalSettings: () => mockSettings,
}));

function journal(status: DbDataResult<BrioJournalData>['status'], hasData = false) {
  mockJournal = {
    data: hasData ? { ...EMPTY, xp: 473, balance: 103, totalSessions: 18 } : EMPTY,
    status, hasData, loaded: status !== 'loading', failed: status === 'error',
    error: status === 'error' ? new Error('journal read failed') : null,
    retry: mockRetry, refresh: jest.fn(),
  };
}

beforeEach(() => {
  mockRetry.mockReset();
  journal('success', true);
  mockSettings = {
    settings: { sfx: false, haptics: false }, themeId: 'light',
    reduceAnimationsOverride: true, setSetting: jest.fn(), setThemeId: jest.fn(),
    setReduceAnimations: jest.fn(), hydratePreferences: jest.fn(),
    preferenceHydrationError: null, preferenceHydrationBusy: false,
    reconcilePreferences: jest.fn(async () => undefined),
    retryPreferenceHydration: jest.fn(async () => undefined),
  };
});

it('does not present initial unread journal values as actual Camp progress', async () => {
  journal('loading');
  await render(<BrioYouScreen />);
  expect(screen.getByTestId('profile-loading')).toHaveTextContent(/loading/i);
  expect(screen.queryByTestId('brio-you-hero')).toBeNull();
  expect(screen.getByTestId('brio-studio-settings')).toBeOnTheScreen();
});

it('offers journal retry without claiming an unsuccessful first read was empty', async () => {
  journal('error');
  await render(<BrioYouScreen />);
  expect(screen.getByTestId('profile-error')).toHaveTextContent(/couldn't be read/i);
  expect(screen.queryByTestId('brio-you-hero')).toBeNull();
  await fireEvent.press(screen.getByTestId('profile-error-action'));
  expect(mockRetry).toHaveBeenCalledTimes(1);
});

it('keeps observed progress visible while a refresh fails and labels it stale', async () => {
  journal('error', true);
  await render(<BrioYouScreen />);
  expect(screen.getByTestId('brio-you-hero')).toBeOnTheScreen();
  expect(screen.getByTestId('profile-error')).toHaveTextContent(/last loaded progress/i);
  await fireEvent.press(screen.getByTestId('profile-error-action'));
  expect(mockRetry).toHaveBeenCalledTimes(1);
});

it('keeps observed progress mounted during retry and clears recovery UI after success', async () => {
  journal('error', true);
  const view = await render(<BrioYouScreen />);
  journal('loading', true);
  await view.rerender(<BrioYouScreen />);
  expect(screen.getByTestId('brio-you-hero')).toBeOnTheScreen();
  expect(screen.queryByTestId('profile-error')).toBeNull();
  journal('success', true);
  await view.rerender(<BrioYouScreen />);
  expect(screen.queryByTestId('profile-loading')).toBeNull();
  expect(screen.queryByTestId('profile-error')).toBeNull();
});

it('still renders genuine zero progress after a successful first-use journal read', async () => {
  journal('success', true);
  mockJournal.data = EMPTY;
  await render(<BrioYouScreen />);
  expect(screen.getByTestId('brio-you-hero')).toBeOnTheScreen();
  expect(screen.queryByTestId('profile-error')).toBeNull();
});

it('lets Camp retry canonical preference hydration after the data route has gone', async () => {
  mockSettings.preferenceHydrationError = 'profile settings unavailable';
  await render(<BrioYouScreen />);
  expect(screen.getByTestId('profile-preferences-error')).toBeOnTheScreen();
  expect(screen.getByTestId('brio-appearance-light')).toBeDisabled();
  expect(screen.getByTestId('settings-sfx')).toBeDisabled();
  await fireEvent.press(screen.getByTestId('brio-appearance-light'));
  expect(mockSettings.setThemeId).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('profile-preferences-retry'));
  expect(mockSettings.retryPreferenceHydration).toHaveBeenCalledTimes(1);
});

it('keeps preference recovery and mutations disabled while the retry is in flight', async () => {
  mockSettings.preferenceHydrationError = 'profile settings unavailable';
  mockSettings.preferenceHydrationBusy = true;
  await render(<BrioYouScreen />);
  expect(screen.getByTestId('profile-preferences-retry')).toBeDisabled();
  expect(screen.getByTestId('brio-appearance-dark')).toBeDisabled();
  expect(screen.getByTestId('settings-haptics')).toBeDisabled();
});
