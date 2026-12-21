import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ProfileScreen from '@/app/(tabs)/profile';
import type { BrioJournalData } from '@/brio/data';
import { SettingsProvider } from '@/components/settings/settings-provider';
import { localDateString } from '@/workout/today';

// Mock the actual hook module so both the route's named import and shared
// primitives read the requested viewport, rather than spying on a namespace copy.
const mockViewport = { width: 390, height: 844, scale: 1, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockViewport,
}));

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (...args: unknown[]) => mockPush(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
  },
  useFocusEffect: () => {},
  useSegments: () => ['(tabs)'],
}));

const mockProfileUpdate = jest.fn(async (_input: unknown) => {});
jest.mock('@/db', () => {
  const actual = jest.requireActual<typeof import('@/db')>('@/db');
  return { ...actual, getDb: () => ({ profile: { update: mockProfileUpdate } }) };
});

const SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const NOW_MS = new Date(2026, 8, 10, 12, 0).getTime();
const TODAY_KEY = localDateString(new Date(NOW_MS));
const YESTERDAY_KEY = localDateString(new Date(NOW_MS - 86_400_000));

function makeJournalData(overrides: Partial<BrioJournalData> = {}): BrioJournalData {
  return {
    ratings: [
      { domain: 'Memory', rating: 1050, sessions: 3, updatedAt: NOW_MS },
      { domain: 'Math', rating: 1020, sessions: 2, updatedAt: NOW_MS },
    ],
    recentGameIds: ['memory-grid-recall'],
    balance: 300,
    xp: 350, // Level 3 -> Wayfarer
    dates: [],
    covered: [],
    recent: [],
    totalSessions: 5,
    gameCounts: { 'memory-grid-recall': 5 },
    dailyCounts: {},
    loadedAt: NOW_MS,
    blitzBest: 420,
    blitzBestStreak: 4,
    blitzEndlessBest: 0,
    claimableCount: 1,
    streakInventory: { freeze: 1, shield: 0, recovery: 0 },
    ...overrides,
  };
}

let mockData: BrioJournalData = makeJournalData();

jest.mock('@/hooks/use-db-data', () => ({
  useDbData: () => ({
    data: mockData,
    status: 'success',
    loaded: true,
    hasData: true,
    failed: false,
    error: null,
    retry: jest.fn(),
  }),
}));

async function renderProfile() {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <SettingsProvider>
        <ProfileScreen />
      </SettingsProvider>
    </SafeAreaProvider>,
  );
}

describe('Profile purpose and progress presentation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(mockViewport, { width: 390, height: 844, scale: 1, fontScale: 1 });
    mockData = makeJournalData();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('exposes hero stats, Relic Vault, Rewards portal, and Settings with relic modal closed on entry', async () => {
    await renderProfile();
    expect(screen.getByTestId('brio-you-hero')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-you-stats')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-trophy-grid')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-rewards-banner')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-studio-settings')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-appearance-light')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-appearance-dark')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-appearance-system')).toBeOnTheScreen();
    expect(screen.getByTestId('settings-sfx')).toBeOnTheScreen();
    expect(screen.getByTestId('settings-haptics')).toBeOnTheScreen();
    expect(screen.getByTestId('settings-reduceAnimations')).toBeOnTheScreen();
    expect(screen.getByTestId('profile-data-management')).toBeOnTheScreen();
    expect(screen.getByTestId('profile-about')).toBeOnTheScreen();
    // Relic inspection modal starts closed on entry.
    expect(screen.queryByTestId('brio-trophy-modal-x')).toBeNull();

    const ids = screen
      .getAllByTestId(/^(brio-you-hero|brio-trophy-grid|brio-rewards-banner|brio-studio-settings)$/)
      .map((node) => node.props.testID as string);
    expect(ids).toEqual([
      'brio-you-hero',
      'brio-trophy-grid',
      'brio-rewards-banner',
      'brio-studio-settings',
    ]);
  });

  it('opens relic details deliberately on tap and closes cleanly back to Camp', async () => {
    await renderProfile();
    // First Spark (1+ session) is unlocked; Lantern Keeper (3-day streak) is in progress.
    expect(screen.getByTestId('brio-trophies-unlocked-pill')).toHaveTextContent('1 / 6');
    const firstSpark = screen.getByTestId('brio-trophy-first-session');
    expect(within(firstSpark).getByText('Unlocked')).toBeOnTheScreen();

    await fireEvent.press(firstSpark);
    expect(screen.getByTestId('brio-trophy-modal-x')).toBeOnTheScreen();
    expect(screen.getByText('Complete your very first game stage')).toBeOnTheScreen();
    expect(screen.getByText('1 / 1')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('brio-trophy-modal-x'));
    expect(screen.queryByTestId('brio-trophy-modal-x')).toBeNull();

    const streakRelic = screen.getByTestId('brio-trophy-three-day-cadence');
    expect(within(streakRelic).getByText('0 / 3 days')).toBeOnTheScreen();
    await fireEvent.press(streakRelic);
    expect(screen.getByText('In Progress')).toBeOnTheScreen();
    expect(screen.getByText('Keep your flame lit 3 days in a row')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('brio-trophy-modal-x'));
    expect(screen.getByTestId('brio-appearance-system')).toBeOnTheScreen();
  });

  it('keeps the existing data, about, and rewards destinations reachable via push', async () => {
    await renderProfile();
    await fireEvent.press(screen.getByTestId('profile-data-management'));
    expect(mockPush).toHaveBeenLastCalledWith('/data-management');
    await fireEvent.press(screen.getByTestId('profile-about'));
    expect(mockPush).toHaveBeenLastCalledWith('/about');
    await fireEvent.press(screen.getByTestId('brio-rewards-banner'));
    expect(mockPush).toHaveBeenLastCalledWith('/rewards');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('reflows compact enlarged text without truncating player rank and keeps settings interactive', async () => {
    Object.assign(mockViewport, { width: 320, height: 640, fontScale: 2 });
    await renderProfile();
    const rankHeading = screen.getByText('Wayfarer');
    expect(rankHeading).toBeOnTheScreen();
    expect(rankHeading.props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('brio-you-stats')).toHaveTextContent(/300/);
    expect(screen.getByTestId('brio-rewards-banner')).toHaveTextContent(
      /1 ready to claim · 1 shield/,
    );
    expect(screen.getByTestId('brio-appearance-system')).toBeEnabled();
  });

  it.each([
    {
      width: 390,
      fontScale: 1,
      claimableCount: 1,
      freeze: 0,
      expectedSubtitle: '1 ready to claim',
    },
    {
      width: 411,
      fontScale: 1,
      claimableCount: 0,
      freeze: 2,
      expectedSubtitle: '2 streak shields',
    },
    {
      width: 360,
      fontScale: 1.4,
      claimableCount: 2,
      freeze: 3,
      expectedSubtitle: '2 ready to claim · 3 shields',
    },
  ])(
    'presents live streak and vault status accurately at $width dp / $fontScale text',
    async ({ width, fontScale, claimableCount, freeze, expectedSubtitle }) => {
      Object.assign(mockViewport, { width, fontScale });
      mockData = makeJournalData({
        dates: [YESTERDAY_KEY, TODAY_KEY],
        claimableCount,
        streakInventory: { freeze, shield: 0, recovery: 0 },
      });
      await renderProfile();
      expect(screen.getByTestId('brio-you-stats')).toHaveTextContent(/2d/);
      const banner = screen.getByTestId('brio-rewards-banner');
      expect(banner).toHaveTextContent(new RegExp(expectedSubtitle));
      expect(banner.props.accessibilityLabel).toBe(
        `Rewards and Streak Vault, ${expectedSubtitle}`,
      );
    },
  );

  it('shows vault coin balance fallback when nothing is claimable and no shields are owned on expanded screens', async () => {
    Object.assign(mockViewport, { width: 720, height: 1280 });
    mockData = makeJournalData({
      claimableCount: 0,
      balance: 300,
      streakInventory: { freeze: 0, shield: 0, recovery: 0 },
    });
    await renderProfile();
    const banner = screen.getByTestId('brio-rewards-banner');
    expect(banner).toHaveTextContent(/300 coins in vault/);
    expect(screen.getByTestId('brio-you-stats')).toHaveStyle({ flexDirection: 'row' });
  });

  it('keeps Lantern Keeper permanently unlocked when longestStreak >= 3 even after current streak breaks to 0', async () => {
    // 3-day streak 10 days ago -> longestStreak is 3, currentStreak is 0.
    mockData = makeJournalData({
      dates: ['2026-08-29', '2026-08-30', '2026-08-31'],
      totalSessions: 5,
    });
    await renderProfile();
    expect(screen.getByTestId('brio-you-stats')).toHaveTextContent(/0d/);
    const lanternKeeper = screen.getByTestId('brio-trophy-three-day-cadence');
    expect(within(lanternKeeper).getByText('Unlocked')).toBeOnTheScreen();
  });

  it('counts 00:00-02:59 local-midnight sessions in streak without dropping them as future dates', async () => {
    const afterMidnightMs = new Date(2026, 8, 10, 1, 30).getTime();
    mockData = makeJournalData({
      loadedAt: afterMidnightMs,
      dates: ['2026-09-09', '2026-09-10'],
      totalSessions: 2,
    });
    await renderProfile();
    expect(screen.getByTestId('brio-you-stats')).toHaveTextContent(/2d/);
  });
});
