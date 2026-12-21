/**
 * Suggested Next Atelier contract (change 087).
 *
 * Presents ONE domain-tinted Recommended card with flat-2D artwork, uppercase
 * domain kicker, title, a direct Play pill CTA (`/game/${id}?skipIntro=1`),
 * and card tap navigation to `/game-detail/${id}` — without competing
 * alternative rows or helper-text walls.
 */

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { GameDefinition } from '@/registry/registry';

import type { DiscoverySnapshot } from '../discovery-data';
import { SuggestedNext } from '../suggested-next';

const mockViewport = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockViewport,
}));

function makeGame(
  id: string,
  name: string,
  primaryCategory: GameDefinition['primaryCategory'],
): GameDefinition {
  return {
    id,
    name,
    primaryCategory,
    description: `${name} trains your brain.`,
    sdkVersion: '0.1.0',
    gameVersion: '1.0.0',
    generatorVersion: '1.0.0',
    contentVersion: null,
    hasTutorial: false,
  };
}

const TOP = makeGame('memory', 'Memory Alpha', 'Memory');
const SECOND = makeGame('attention-visual-search', 'Attention Evo', 'Attention');
const THIRD = makeGame('logic-code-cracker', 'Logic Prime', 'Logic & Problem Solving');

const SNAPSHOT: DiscoverySnapshot = {
  recommended: [
    {
      game: TOP,
      score: 3,
      score01: 1,
      components: [
        {
          key: 'novelty',
          weight: 2,
          value: 1,
          contribution: 2,
          reason: 'You have not tried this game yet.',
        },
      ],
    },
    { game: SECOND, score: 2, score01: 0.6, components: [] },
  ],
  nearBest: [THIRD],
  rusty: [],
  favorites: new Set([SECOND.id]),
  masteryByGame: new Map(),
};

describe('suggested next Atelier card', () => {
  beforeEach(() => {
    Object.assign(mockViewport, { width: 390, fontScale: 1 });
    jest.restoreAllMocks();
  });

  it('renders ONE featured Recommended card with flat-2D art, Play CTA, and card detail tap', async () => {
    const pushSpy = jest.spyOn(router, 'push').mockImplementation(() => undefined);
    await render(<SuggestedNext data={SNAPSHOT} />);

    const suggested = screen.getByTestId('games-suggested-next');
    expect(within(suggested).getByText('Recommended')).toBeOnTheScreen();

    const primary = within(suggested).getByTestId('games-suggested-primary');
    const featured = within(primary).getByTestId('games-featured');
    expect(
      within(featured).getByTestId('games-featured-world', { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    expect(within(featured).getByText('MEMORY')).toBeOnTheScreen();
    expect(within(featured).getByTestId('games-suggested-title')).toHaveTextContent('Memory Alpha');
    expect(within(featured).getByTestId('games-suggested-play')).toHaveTextContent('Play');
    expect(screen.queryByTestId('games-suggested-alternatives')).toBeNull();

    await fireEvent.press(within(featured).getByTestId('games-suggested-play'));
    expect(pushSpy).toHaveBeenCalledWith(`/game/${TOP.id}?skipIntro=1`);

    await fireEvent.press(within(featured).getByTestId('games-suggested-open'));
    expect(pushSpy).toHaveBeenCalledWith(`/game-detail/${TOP.id}`);
  });

  it.each([
    { width: 320, fontScale: 1 },
    { width: 390, fontScale: 2 },
  ])('stacks cleanly without decorative art at $width dp and $fontScale font scale', async (viewport) => {
    Object.assign(mockViewport, viewport);
    await render(<SuggestedNext data={SNAPSHOT} />);

    expect(screen.getByTestId('games-suggested-title')).toHaveTextContent(TOP.name);
    expect(screen.getByTestId('games-suggested-play')).toBeOnTheScreen();
    expect(screen.getByTestId('games-suggested-open')).toBeOnTheScreen();
    expect(screen.queryByTestId('games-featured-world', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId('games-featured')).toHaveStyle({ flexDirection: 'column' });
  });

  it('renders nothing when no recommendation is available', async () => {
    await render(
      <SuggestedNext
        data={{
          recommended: [],
          nearBest: [],
          rusty: [],
          favorites: new Set(),
          masteryByGame: new Map(),
        }}
      />,
    );
    expect(screen.queryByTestId('games-suggested-next')).toBeNull();
  });
});
