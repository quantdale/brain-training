/**
 * Fourfold Links — NYT Connections-inspired categorization & logic puzzle screen.
 *
 * Built on `<GameHost>`, `useGameSession`, `<GameResults>`, `persistStudioGameSession`,
 * `<TutorialFrame>`, and Brio 3D tactile primitives. Supports deterministic seeded
 * boards, glowing teal/coral selected tiles, "One away!" amber feedback, duplicate-
 * guess protection ("Already tried"), color-coded solved banners, and graceful
 * end-of-board group reveal.
 */
import {
  Check,
  Flame,
  Heart,
  Info,
  RotateCcw,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react-native';
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { ConfettiBurst, TactileButton } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
  type GameHostView,
  type GameResultsPersistState,
} from '@/components/game-host';
import {
  challengeRatingForDifficulty,
  persistStudioGameSession,
} from '@/components/game-host/studio-persist';
import {
  QaPanelShell,
  StatRow,
  TutorialFrame,
  usePrefersReducedMotion,
  type TutorialFeedback,
} from '@/components/game-ui';
import { useSafeBack } from '@/components/ui';
import {
  assertDevOnly,
  createTutorialLifecycle,
  isDevBuild,
  liveAudioHaptics,
  parseGameDefinitionJson,
  testId,
  type DifficultyLevel,
  type GameScreenProps,
} from '@/sdk';

import {
  CONNECTIONS_ADAPTIVE_PROFILES,
  CONNECTIONS_ADAPTIVE_START_LEVEL,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  GROUP_SIZE,
  SCORING_VERSION,
  TIER_LABELS,
  adaptiveLevelFromRating,
  buildConnectionsBoard,
  computeAdaptiveConnectionsChallengeRating,
  computeSessionScore,
  difficultyConfigFor,
  evaluateSubmission,
  markConnectionsCategoriesSeen,
  nextAdaptiveConnectionsLevel,
  pointsForSolvedGroup,
  shuffleRemainingTiles,
  type BoardGroup,
  type BoardTile,
  type CategoryTier,
  type ConnectionsBoard,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const GAME_DEFINITION = parseGameDefinitionJson(gameJson);

/** Jewel-toned banner palettes for the 4 category tiers (Gold / Emerald / Sapphire / Amethyst). */
const TIER_BANNERS: Readonly<
  Record<
    CategoryTier,
    {
      readonly bg: string;
      readonly lip: string;
      readonly border: string;
      readonly titleInk: string;
      readonly wordsInk: string;
      readonly badgeBg: string;
    }
  >
> = {
  0: {
    bg: '#F2C744',
    lip: '#B88B0E',
    border: '#FFE58A',
    titleInk: '#281B03',
    wordsInk: '#4A3308',
    badgeBg: 'rgba(40, 27, 3, 0.14)',
  },
  1: {
    bg: '#1D9C72',
    lip: '#0F694B',
    border: '#6BE5BD',
    titleInk: '#FFFFFF',
    wordsInk: 'rgba(255, 255, 255, 0.92)',
    badgeBg: 'rgba(255, 255, 255, 0.22)',
  },
  2: {
    bg: '#3268DB',
    lip: '#1C449E',
    border: '#89B4FF',
    titleInk: '#FFFFFF',
    wordsInk: 'rgba(255, 255, 255, 0.92)',
    badgeBg: 'rgba(255, 255, 255, 0.22)',
  },
  3: {
    bg: '#7E50DB',
    lip: '#522BA3',
    border: '#C5A6FF',
    titleInk: '#FFFFFF',
    wordsInk: 'rgba(255, 255, 255, 0.92)',
    badgeBg: 'rgba(255, 255, 255, 0.22)',
  },
};

type GamePhase = 'intro' | 'playing' | 'revealed' | 'results';

type BannerToast =
  | { readonly kind: 'one-away'; readonly text: string }
  | { readonly kind: 'duplicate'; readonly text: string }
  | { readonly kind: 'wrong'; readonly text: string }
  | { readonly kind: 'solved'; readonly text: string };

interface ConnectionsState {
  readonly phase: GamePhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly seed: string;
  readonly startedAtMs: number;
  readonly board: ConnectionsBoard | null;
  readonly remainingTiles: readonly BoardTile[];
  readonly solvedGroups: readonly BoardGroup[];
  readonly selectedTileIds: readonly string[];
  readonly previousWrongKeys: readonly string[];
  readonly mistakesRemaining: number;
  readonly maxMistakes: number;
  readonly attempts: number;
  readonly oneAwayCount: number;
  readonly shuffleCount: number;
  readonly scorePoints: number;
  readonly normalizedResult: number | null;
  readonly adaptiveLevel: number;
  readonly adaptiveLifelineGranted: boolean;
  readonly toast: BannerToast | null;
  readonly shakeTrigger: number;
  readonly confettiTrigger: number;
  readonly forced: boolean;
  readonly persistState: GameResultsPersistState;
  readonly xp: number;
  readonly coins: number;
  readonly lastError: string | null;
}

type ConnectionsAction =
  | { readonly type: 'select-difficulty'; readonly level: DifficultyLevel }
  | { readonly type: 'tutorial-open' }
  | { readonly type: 'tutorial-close' }
  | {
      readonly type: 'start-session';
      readonly seed: string;
      readonly sessionId: string;
      readonly startedAtMs: number;
      readonly board?: ConnectionsBoard;
    }
  | { readonly type: 'pause' }
  | { readonly type: 'resume' }
  | { readonly type: 'toggle-tile'; readonly tileId: string }
  | { readonly type: 'clear-selection' }
  | { readonly type: 'shuffle-tiles' }
  | { readonly type: 'submit-selection' }
  | { readonly type: 'open-results' }
  | { readonly type: 'force-end'; readonly won: boolean }
  | { readonly type: 'persist-started' }
  | {
      readonly type: 'persist-succeeded';
      readonly xp: number;
      readonly coins: number;
    }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

function createInitialState(initialAdaptiveLevel: number = CONNECTIONS_ADAPTIVE_START_LEVEL): ConnectionsState {
  return {
    phase: 'intro',
    difficulty: 'normal',
    paused: false,
    tutorialOpen: false,
    sessionId: null,
    seed: '',
    startedAtMs: 0,
    board: null,
    remainingTiles: [],
    solvedGroups: [],
    selectedTileIds: [],
    previousWrongKeys: [],
    mistakesRemaining: 4,
    maxMistakes: 4,
    attempts: 0,
    oneAwayCount: 0,
    shuffleCount: 0,
    scorePoints: 0,
    normalizedResult: null,
    adaptiveLevel: initialAdaptiveLevel,
    adaptiveLifelineGranted: false,
    toast: null,
    shakeTrigger: 0,
    confettiTrigger: 0,
    forced: false,
    persistState: 'idle',
    xp: 0,
    coins: 0,
    lastError: null,
  };
}

function connectionsReducer(
  state: ConnectionsState,
  action: ConnectionsAction,
): ConnectionsState {
  switch (action.type) {
    case 'select-difficulty':
      return { ...state, difficulty: action.level };

    case 'tutorial-open':
      return { ...state, tutorialOpen: true };

    case 'tutorial-close':
      return { ...state, tutorialOpen: false };

    case 'start-session': {
      const board =
        action.board ?? buildConnectionsBoard(action.seed, state.difficulty, state.adaptiveLevel);
      return {
        ...state,
        phase: 'playing',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        seed: action.seed,
        startedAtMs: action.startedAtMs,
        board,
        remainingTiles: board.tiles,
        solvedGroups: [],
        selectedTileIds: [],
        previousWrongKeys: [],
        mistakesRemaining: board.maxMistakes,
        maxMistakes: board.maxMistakes,
        attempts: 0,
        oneAwayCount: 0,
        shuffleCount: 0,
        scorePoints: 0,
        normalizedResult: null,
        adaptiveLifelineGranted: false,
        toast: null,
        shakeTrigger: 0,
        confettiTrigger: 0,
        forced: false,
        persistState: 'idle',
        xp: 0,
        coins: 0,
        lastError: null,
      };
    }

    case 'pause':
      if (state.phase !== 'playing') return state;
      return { ...state, paused: true };

    case 'resume':
      return { ...state, paused: false };

    case 'toggle-tile': {
      if (state.phase !== 'playing' || state.paused) return state;
      const exists = state.selectedTileIds.includes(action.tileId);
      if (exists) {
        return {
          ...state,
          selectedTileIds: state.selectedTileIds.filter((id) => id !== action.tileId),
          toast: state.toast?.kind === 'duplicate' ? null : state.toast,
        };
      }
      if (state.selectedTileIds.length >= GROUP_SIZE) {
        return state;
      }
      return {
        ...state,
        selectedTileIds: [...state.selectedTileIds, action.tileId],
        toast: state.toast?.kind === 'duplicate' ? null : state.toast,
      };
    }

    case 'clear-selection':
      if (state.phase !== 'playing' || state.paused || state.selectedTileIds.length === 0) {
        return state;
      }
      return {
        ...state,
        selectedTileIds: [],
        toast: null,
      };

    case 'shuffle-tiles': {
      if (state.phase !== 'playing' || state.paused || state.board === null) {
        return state;
      }
      const nextShuffle = state.shuffleCount + 1;
      return {
        ...state,
        shuffleCount: nextShuffle,
        remainingTiles: shuffleRemainingTiles(state.remainingTiles, state.seed, nextShuffle),
      };
    }

    case 'submit-selection': {
      if (state.phase !== 'playing' || state.paused || state.board === null) {
        return state;
      }
      const solvedIds = state.solvedGroups.map((g) => g.id);
      const outcome = evaluateSubmission(
        state.board,
        solvedIds,
        state.selectedTileIds,
        state.previousWrongKeys,
      );

      if (outcome.kind === 'incomplete') {
        return state;
      }

      if (outcome.kind === 'duplicate') {
        return {
          ...state,
          toast: { kind: 'duplicate', text: 'Already tried' },
        };
      }

      if (outcome.kind === 'solved') {
        const nextSolved = [...state.solvedGroups, outcome.group];
        const solvedTileIdSet = new Set(outcome.group.tileIds);
        const nextRemaining = state.remainingTiles.filter(
          (tile) => !solvedTileIdSet.has(tile.id),
        );
        const allSolved = nextSolved.length >= state.board.groups.length;
        const summary = computeSessionScore({
          solvedGroups: nextSolved,
          totalGroups: state.board.groups.length,
          mistakesRemaining: state.mistakesRemaining,
          maxMistakes: state.maxMistakes,
        });

        return {
          ...state,
          phase: allSolved ? 'revealed' : 'playing',
          solvedGroups: nextSolved,
          remainingTiles: nextRemaining,
          selectedTileIds: [],
          attempts: state.attempts + 1,
          scorePoints: allSolved
            ? summary.scorePoints
            : state.scorePoints + pointsForSolvedGroup(outcome.group.tier),
          normalizedResult: allSolved ? summary.normalizedResult : state.normalizedResult,
          confettiTrigger: state.confettiTrigger + 1,
          toast: { kind: 'solved', text: outcome.group.title },
        };
      }

      // Wrong or One away!
      let nextMistakes = Math.max(0, state.mistakesRemaining - 1);
      let nextMaxMistakes = state.maxMistakes;
      let nextLifelineGranted = state.adaptiveLifelineGranted;
      let grantedLifelineNow = false;

      // Adaptive support: if a player struggles with 2 early misses before
      // solving any group on a mid/lower adaptive board, grant +1 recovery life.
      if (
        state.difficulty === 'adaptive' &&
        !state.adaptiveLifelineGranted &&
        state.solvedGroups.length === 0 &&
        state.adaptiveLevel <= 2 &&
        nextMaxMistakes < 5 &&
        state.previousWrongKeys.length + 1 >= 2
      ) {
        nextMistakes += 1;
        nextMaxMistakes += 1;
        nextLifelineGranted = true;
        grantedLifelineNow = true;
      }

      const outOfLives = nextMistakes === 0;
      const nextWrongKeys = [...state.previousWrongKeys, outcome.combinationKey];
      const nextOneAway =
        outcome.kind === 'one-away' ? state.oneAwayCount + 1 : state.oneAwayCount;
      const summary = computeSessionScore({
        solvedGroups: state.solvedGroups,
        totalGroups: state.board.groups.length,
        mistakesRemaining: nextMistakes,
        maxMistakes: nextMaxMistakes,
      });

      return {
        ...state,
        phase: outOfLives ? 'revealed' : 'playing',
        mistakesRemaining: nextMistakes,
        maxMistakes: nextMaxMistakes,
        adaptiveLifelineGranted: nextLifelineGranted,
        attempts: state.attempts + 1,
        oneAwayCount: nextOneAway,
        previousWrongKeys: nextWrongKeys,
        selectedTileIds: outOfLives ? [] : state.selectedTileIds,
        remainingTiles: outOfLives ? [] : state.remainingTiles,
        normalizedResult: outOfLives ? summary.normalizedResult : state.normalizedResult,
        shakeTrigger: state.shakeTrigger + 1,
        toast: grantedLifelineNow
          ? { kind: 'one-away', text: 'Adaptive +1 life' }
          : outcome.kind === 'one-away'
            ? { kind: 'one-away', text: 'One away!' }
            : { kind: 'wrong', text: 'Not a group' },
      };
    }

    case 'open-results': {
      if (state.phase !== 'revealed' || state.board === null) return state;
      const summary = computeSessionScore({
        solvedGroups: state.solvedGroups,
        totalGroups: state.board.groups.length,
        mistakesRemaining: state.mistakesRemaining,
        maxMistakes: state.maxMistakes,
      });
      const totalGroups = state.board.groups.length;
      const nextAdaptiveLvl =
        state.difficulty === 'adaptive'
          ? nextAdaptiveConnectionsLevel(state.adaptiveLevel, {
              won: state.solvedGroups.length >= totalGroups,
              mistakesUsed: state.maxMistakes - state.mistakesRemaining,
              maxMistakes: state.maxMistakes,
              groupsSolved: state.solvedGroups.length,
              totalGroups,
            })
          : state.adaptiveLevel;
      return {
        ...state,
        phase: 'results',
        adaptiveLevel: nextAdaptiveLvl,
        scorePoints: summary.scorePoints,
        normalizedResult: summary.normalizedResult,
      };
    }

    case 'force-end': {
      const forcedAdaptiveLevel =
        state.difficulty === 'adaptive'
          ? action.won
            ? CONNECTIONS_ADAPTIVE_PROFILES.length - 1
            : 0
          : state.adaptiveLevel;
      const board =
        state.board ??
        buildConnectionsBoard(state.seed || 'qa-seed', state.difficulty, forcedAdaptiveLevel);
      const solvedGroups = action.won ? board.groups : [];
      const mistakesRemaining = action.won ? board.maxMistakes : 0;
      const summary = computeSessionScore({
        solvedGroups,
        totalGroups: board.groups.length,
        mistakesRemaining,
        maxMistakes: board.maxMistakes,
      });
      return {
        ...state,
        phase: 'results',
        paused: false,
        board,
        adaptiveLevel: forcedAdaptiveLevel,
        solvedGroups,
        remainingTiles: [],
        selectedTileIds: [],
        mistakesRemaining,
        maxMistakes: board.maxMistakes,
        scorePoints: summary.scorePoints,
        normalizedResult: summary.normalizedResult,
        forced: true,
      };
    }

    case 'persist-started':
      return { ...state, persistState: 'started', lastError: null };

    case 'persist-succeeded':
      return {
        ...state,
        persistState: 'succeeded',
        xp: action.xp,
        coins: action.coins,
        lastError: null,
      };

    case 'persist-failed':
      return {
        ...state,
        persistState: 'failed',
        xp: action.xp,
        lastError: action.error,
      };
  }
}

/** Scale tile word typography by both character count and viewport width so 7+ letter words never truncate at 360px. */
function tileFontSize(word: string, viewportWidth: number): number {
  const narrow = viewportWidth <= 380;
  const len = word.length;
  if (narrow) {
    if (len <= 4) return 12;
    if (len === 5) return 11;
    if (len === 6) return 10;
    if (len === 7) return 9;
    return 8.5;
  }
  if (len <= 5) return 12.5;
  if (len === 6) return 11.5;
  if (len === 7) return 10;
  return 9;
}

function chunkIntoRows<T>(items: readonly T[], size: number): readonly (readonly T[])[] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(items.slice(i, i + size));
  }
  return rows;
}

/** Gleaming color-coded Solved (or Revealed) Category Banner. */
function SolvedCategoryBanner({
  group,
  revealedOnly = false,
}: {
  readonly group: BoardGroup;
  readonly revealedOnly?: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [scaleAnim] = useState(() => new Animated.Value(reducedMotion ? 1 : 0.92));
  const palette = TIER_BANNERS[group.tier];

  useEffect(() => {
    if (reducedMotion) {
      scaleAnim.setValue(1);
      return;
    }
    const anim = Animated.spring(scaleAnim, {
      toValue: 1,
      stiffness: 380,
      damping: 20,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, scaleAnim]);

  return (
    <Animated.View
      testID={testId(GAME_ID, 'solved-group', group.id)}
      accessibilityLabel={`${group.title}: ${group.words.join(', ')}${revealedOnly ? ' (revealed)' : ''}`}
      style={[
        styles.solvedBanner,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderBottomColor: palette.lip,
          opacity: revealedOnly ? 0.88 : 1,
          transform: [{ scale: scaleAnim }],
          boxShadow: '0 6px 16px rgba(10, 14, 30, 0.16)',
        },
      ]}>
      <View
        importantForAccessibility="no-hide-descendants"
        style={[styles.bannerGleam, { pointerEvents: 'none' }]}
      />
      <View style={styles.solvedBannerHeader}>
        <View style={styles.solvedTitleRow}>
          <Check size={14} color={palette.titleInk} strokeWidth={3} />
          <Text
            numberOfLines={1}
            style={[
              styles.solvedTitle,
              { color: palette.titleInk, fontFamily: BrioFonts.display },
            ]}>
            {group.title}
          </Text>
        </View>
        <View style={[styles.tierChip, { backgroundColor: palette.badgeBg }]}>
          <Text
            style={[
              styles.tierChipText,
              { color: palette.titleInk, fontFamily: BrioFonts.semibold },
            ]}>
            {revealedOnly ? 'Revealed' : TIER_LABELS[group.tier]}
          </Text>
        </View>
      </View>
      <Text
        numberOfLines={1}
        style={[
          styles.solvedWords,
          { color: palette.wordsInk, fontFamily: BrioFonts.semibold },
        ]}>
        {group.words.join('  ·  ')}
      </Text>
    </Animated.View>
  );
}

/** Tactile 3D word tile with glowing teal/coral selection rim and wrong-guess shake. */
function WordTile({
  tile,
  selected,
  disabled,
  shakeX,
  viewportWidth,
  onPress,
}: {
  readonly tile: BoardTile;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly shakeX: Animated.Value;
  readonly viewportWidth: number;
  readonly onPress: (tileId: string) => void;
}) {
  const bt = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [pressScale] = useState(() => new Animated.Value(1));

  const selectedBg = bt.dark ? '#187B8C' : '#187585';
  const selectedRim = bt.dark ? '#FF8770' : '#EE634B';
  const selectedLip = bt.dark ? '#0B4652' : '#0E4E5A';

  const unselectedBg = bt.dark ? bt.surfaceAlt : bt.surface;
  const unselectedBorder = bt.border;
  const unselectedLip = bt.cardLip;

  return (
    <Pressable
      testID={testId(GAME_ID, 'tile', tile.word.toLowerCase())}
      accessibilityRole="button"
      accessibilityLabel={tile.word}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={() => onPress(tile.id)}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(pressScale, {
          toValue: 0.94,
          stiffness: 520,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        Animated.spring(pressScale, {
          toValue: 1,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.tileCell}>
      <Animated.View
        style={[
          styles.tileFace,
          {
            backgroundColor: selected ? selectedBg : unselectedBg,
            borderColor: selected ? selectedRim : unselectedBorder,
            borderWidth: selected ? 2 : 1.5,
            borderBottomWidth: 3.5,
            borderBottomColor: selected ? selectedLip : unselectedLip,
            transform: [
              { scale: pressScale },
              { translateY: selected ? -1.5 : 0 },
              { translateX: selected ? shakeX : 0 },
            ],
            boxShadow: selected
              ? bt.dark
                ? '0 0 12px rgba(255, 135, 112, 0.36)'
                : '0 4px 12px rgba(24, 117, 133, 0.28)'
              : bt.dark
                ? '0 3px 8px rgba(4, 7, 22, 0.32)'
                : '0 3px 8px rgba(56, 40, 24, 0.08)',
          },
        ]}>
        {selected ? (
          <View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.selectedCornerDot,
              { backgroundColor: '#FFB09E', pointerEvents: 'none' },
            ]}
          />
        ) : null}
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          style={[
            styles.tileWord,
            {
              fontSize: tileFontSize(tile.word, viewportWidth),
              letterSpacing: tile.word.length >= 7 ? 0 : 0.25,
              color: selected ? '#FFFFFF' : bt.ink,
              fontFamily: BrioFonts.display,
            },
          ]}>
          {tile.word}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/** Interactive 4-link practice tutorial inside `<TutorialFrame>`. */
const TUTORIAL_TILES = [
  { id: 'tut-lemon', word: 'LEMON', isTarget: true },
  { id: 'tut-anchor', word: 'ANCHOR', isTarget: false },
  { id: 'tut-lime', word: 'LIME', isTarget: true },
  { id: 'tut-mango', word: 'MANGO', isTarget: true },
  { id: 'tut-velvet', word: 'VELVET', isTarget: false },
  { id: 'tut-peach', word: 'PEACH', isTarget: true },
] as const;

function ConnectionsTutorial({
  onComplete,
  onSkip,
}: {
  readonly onComplete: () => void;
  readonly onSkip?: () => void;
}) {
  const bt = useBrioTheme();
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [solved, setSolved] = useState(false);
  const [feedback, setFeedback] = useState<TutorialFeedback | null>(null);

  const toggleTile = useCallback(
    (id: string) => {
      if (solved) return;
      liveAudioHaptics.feedback('tap');
      setSelectedIds((prev) => {
        if (prev.includes(id)) {
          return prev.filter((item) => item !== id);
        }
        if (prev.length >= GROUP_SIZE) return prev;
        return [...prev, id];
      });
    },
    [solved],
  );

  const handleSubmit = useCallback(() => {
    if (solved || selectedIds.length !== GROUP_SIZE) return;
    const targetMatches = selectedIds.filter((id) =>
      TUTORIAL_TILES.some((tile) => tile.id === id && tile.isTarget),
    ).length;

    if (targetMatches === GROUP_SIZE) {
      liveAudioHaptics.feedback('success');
      setSolved(true);
      setFeedback({
        status: 'correct',
        message:
          'Nice link! Solved groups lock into color-coded banners at the top. Watch for "One away!" clues and sneaky red herrings.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      });
      return;
    }

    liveAudioHaptics.feedback('wrong');
    setFeedback({
      status: 'wrong',
      message:
        targetMatches === 3
          ? 'One away! Three of those are fruits — swap out the odd tile.'
          : 'Not quite — pick the 4 fruits and leave out ANCHOR and VELVET.',
    });
  }, [onComplete, selectedIds, solved]);

  const rows = useMemo(() => chunkIntoRows(TUTORIAL_TILES, 3), []);

  return (
    <TutorialFrame gameId={GAME_ID} feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: bt.ink, fontFamily: BrioFonts.display },
        ]}>
        Find a set of 4 linked words
      </Text>
      <Text
        style={[
          styles.tutorialSub,
          { color: bt.inkSecondary, fontFamily: BrioFonts.sans },
        ]}>
        Tap 4 tiles that share a category, then press Submit.
      </Text>

      {solved ? (
        <SolvedCategoryBanner
          group={{
            id: 'tut-fruits',
            title: 'FRUITS',
            tier: 0,
            words: ['LEMON', 'LIME', 'MANGO', 'PEACH'],
            tileIds: ['tut-lemon', 'tut-lime', 'tut-mango', 'tut-peach'],
          }}
        />
      ) : (
        <View style={styles.tutorialGrid}>
          {rows.map((row, rowIdx) => (
            <View key={rowIdx} style={styles.tutorialRow}>
              {row.map((tile) => {
                const isSelected = selectedIds.includes(tile.id);
                return (
                  <Pressable
                    key={tile.id}
                    testID={testId(GAME_ID, 'tutorial-tile', tile.word.toLowerCase())}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => toggleTile(tile.id)}
                    style={[
                      styles.tutorialTile,
                      {
                        backgroundColor: isSelected
                          ? bt.dark
                            ? '#187B8C'
                            : '#187585'
                          : bt.surfaceAlt,
                        borderColor: isSelected
                          ? bt.dark
                            ? '#FF8770'
                            : '#EE634B'
                          : bt.border,
                        borderBottomColor: isSelected
                          ? bt.dark
                            ? '#0B4652'
                            : '#0E4E5A'
                          : bt.cardLip,
                      },
                    ]}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.tileWord,
                        {
                          fontSize: 12,
                          color: isSelected ? '#FFFFFF' : bt.ink,
                          fontFamily: BrioFonts.display,
                        },
                      ]}>
                      {tile.word}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ))}

          <View style={styles.tutorialActions}>
            <Pressable
              testID={testId(GAME_ID, 'tutorial-clear')}
              accessibilityRole="button"
              accessibilityLabel="Clear selected tiles"
              accessibilityState={{ disabled: selectedIds.length === 0 }}
              disabled={selectedIds.length === 0}
              onPress={() => {
                setSelectedIds([]);
                setFeedback(null);
              }}
              style={({ pressed }) => [
                styles.secondaryPill,
                {
                  backgroundColor: bt.surfaceAlt,
                  borderColor: bt.border,
                  opacity: selectedIds.length === 0 ? 0.45 : pressed ? 0.82 : 1,
                },
              ]}>
              <X size={14} color={bt.inkSecondary} strokeWidth={2.4} />
              <Text
                style={[
                  styles.secondaryPillText,
                  { color: bt.inkSecondary, fontFamily: BrioFonts.display },
                ]}>
                Clear
              </Text>
            </Pressable>
            <View style={styles.tutorialSubmitWrap}>
              <TactileButton
                testID={testId(GAME_ID, 'tutorial-submit')}
                label={`Submit (${selectedIds.length}/4)`}
                compact
                tone="primary"
                disabled={selectedIds.length !== GROUP_SIZE}
                onPress={handleSubmit}
              />
            </View>
          </View>
        </View>
      )}
    </TutorialFrame>
  );
}

export interface FourfoldLinksScreenProps extends GameScreenProps {
  persistSession?: import("@/components/game-host/studio-persist").StudioSessionPersistence;
  /** Optional deterministic seed override for QA / replay tests. */
  readonly sessionSeed?: string;
  /** Optional warm-start adaptive challenge rating in [0, 1]. */
  readonly adaptiveRating?: number;
}

export default function FourfoldLinksScreen(props: FourfoldLinksScreenProps = {}) {
  const { tutorialStore, sessionSeed, adaptiveRating } = props;
  const bt = useBrioTheme();
  const { width: viewportWidth } = useWindowDimensions();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(
    connectionsReducer,
    adaptiveLevelFromRating(adaptiveRating),
    createInitialState,
  );
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );
  const [shakeX] = useState(() => new Animated.Value(0));

  const session = useGameSession({
    gameId: GAME_ID,
    canPause: () => stateRef.current.phase === 'playing',
    onPause: () => dispatch({ type: 'pause' }),
  });

  // Open first-play tutorial automatically on mount when required.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Shake selected tiles crisply when a wrong / one-away submission occurs.
  useEffect(() => {
    if (state.shakeTrigger === 0 || reducedMotion) {
      shakeX.setValue(0);
      return;
    }
    const seq = Animated.sequence([
      Animated.timing(shakeX, {
        toValue: -7,
        duration: 50,
        easing: Easing.linear,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 7,
        duration: 55,
        easing: Easing.linear,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -5,
        duration: 50,
        easing: Easing.linear,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 5,
        duration: 50,
        easing: Easing.linear,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 0,
        duration: 45,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    seq.start();
    return () => seq.stop();
  }, [reducedMotion, shakeX, state.shakeTrigger]);

  // Freeze active gameplay clock the moment the board resolves (win or out of lives).
  useEffect(() => {
    if (state.phase === 'revealed') {
      session.completeIfActive();
    }
  }, [session, state.phase]);

  // Finalize & persist once when entering the results phase.
  useEffect(() => {
    if (state.phase !== 'results' || state.sessionId === null || state.board === null) {
      return;
    }
    if (!session.claimFinalize()) {
      return;
    }

    session.completeIfActive();
    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs, completedAtMs } = session.completionWallClock(state.startedAtMs);
    const totalGroups = state.board.groups.length;
    const summary = computeSessionScore({
      solvedGroups: state.solvedGroups,
      totalGroups,
      mistakesRemaining: state.mistakesRemaining,
      maxMistakes: state.maxMistakes,
    });
    const config = difficultyConfigFor(state.difficulty, state.board.adaptiveLevel ?? state.adaptiveLevel);
    const resolvedChallengeRating =
      state.difficulty === 'adaptive'
        ? computeAdaptiveConnectionsChallengeRating({
            adaptiveLevel: state.board.adaptiveLevel ?? state.adaptiveLevel,
            board: state.board,
            solvedGroups: state.solvedGroups,
            mistakesRemaining: state.mistakesRemaining,
            maxMistakes: state.maxMistakes,
            lifelineGranted: state.adaptiveLifelineGranted,
          })
        : challengeRatingForDifficulty(state.difficulty);
    const sessionId = state.sessionId;

    dispatch({ type: 'persist-started' });
    void persistStudioGameSession({
      sessionId,
      gameId: GAME_ID,
      gameVersion: GAME_VERSION,
      generatorVersion: GENERATOR_VERSION,
      scoringVersion: SCORING_VERSION,
      difficulty: state.difficulty,
      challengeRating: resolvedChallengeRating,
      difficultyParams: {
        groupCount: config.groupCount,
        maxMistakes: state.maxMistakes,
        ...(state.difficulty === 'adaptive'
          ? { adaptiveLevel: state.board.adaptiveLevel ?? state.adaptiveLevel }
          : {}),
        contentVersion: CONTENT_VERSION,
      },
      seed: state.seed,
      normalizedResult: summary.normalizedResult,
      rawMetrics: {
        groupsSolved: state.solvedGroups.length,
        totalGroups,
        mistakesRemaining: state.mistakesRemaining,
        mistakesUsed: state.maxMistakes - state.mistakesRemaining,
        maxMistakes: state.maxMistakes,
        attempts: state.attempts,
        oneAwayCount: state.oneAwayCount,
        scorePoints: summary.scorePoints,
        perfectBoard: summary.perfectBoard,
        solvedOrder: state.solvedGroups.map((g) => g.id),
        forced: state.forced,
      },
      startedAtMs,
      completedAtMs,
      activeDurationMs,
      pausedDurationMs,
    }, props.persistSession).then((outcome) => {
      if (!session.isCurrentSession(sessionId)) return;
      if (outcome.ok) {
        dispatch({
          type: 'persist-succeeded',
          xp: outcome.xp,
          coins: outcome.coins,
        });
      } else {
        dispatch({
          type: 'persist-failed',
          xp: outcome.xp,
          error: outcome.error ?? 'Unknown persistence error',
        });
      }
    });
  }, [props.persistSession, 
    session,
    state.adaptiveLevel,
    state.adaptiveLifelineGranted,
    state.attempts,
    state.board,
    state.difficulty,
    state.forced,
    state.maxMistakes,
    state.mistakesRemaining,
    state.oneAwayCount,
    state.phase,
    state.seed,
    state.sessionId,
    state.solvedGroups,
    state.startedAtMs,
  ]);

  const handleStart = useCallback(() => {
    session.beginIfIdle((identity) => {
      const seed = resolveSessionSeed(sessionSeed);
      const current = stateRef.current;
      const board = buildConnectionsBoard(seed, current.difficulty, current.adaptiveLevel);
      markConnectionsCategoriesSeen(board.groups.map((g) => g.id));
      dispatch({
        type: 'start-session',
        seed,
        sessionId: identity.sessionId,
        startedAtMs: identity.startedAtMs,
        board,
      });
    });
  }, [session, sessionSeed]);

  const handlePause = useCallback(() => {
    session.requestPause();
  }, [session]);

  const handleResume = useCallback(() => {
    if (session.resumeIfPaused()) {
      dispatch({ type: 'resume' });
    }
  }, [session]);

  const handleQuit = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [goBack, session]);

  const handleToggleTile = useCallback((tileId: string) => {
    const current = stateRef.current;
    if (current.phase !== 'playing' || current.paused) return;
    liveAudioHaptics.feedback('tap');
    dispatch({ type: 'toggle-tile', tileId });
  }, []);

  const handleClear = useCallback(() => {
    liveAudioHaptics.feedback('tap');
    dispatch({ type: 'clear-selection' });
  }, []);

  const handleShuffle = useCallback(() => {
    liveAudioHaptics.feedback('tap');
    dispatch({ type: 'shuffle-tiles' });
  }, []);

  const handleSubmit = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'playing' || current.paused || current.board === null) return;
    const outcome = evaluateSubmission(
      current.board,
      current.solvedGroups.map((g) => g.id),
      current.selectedTileIds,
      current.previousWrongKeys,
    );
    if (outcome.kind === 'incomplete') return;
    if (outcome.kind === 'duplicate') {
      liveAudioHaptics.haptic('warning');
    } else if (outcome.kind === 'solved') {
      liveAudioHaptics.feedback('success');
    } else {
      liveAudioHaptics.feedback('wrong');
    }
    dispatch({ type: 'submit-selection' });
  }, []);

  const handleOpenTutorial = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial]);

  const handleCompleteTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial]);

  const handleSkipTutorial = useCallback(() => {
    tutorial.skipForQa(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial]);

  const handleForceWin = useCallback(() => {
    assertDevOnly();
    if (stateRef.current.sessionId === null) {
      session.beginIfIdle((identity) => {
        const seed = resolveSessionSeed(sessionSeed);
        dispatch({
          type: 'start-session',
          seed,
          sessionId: identity.sessionId,
          startedAtMs: identity.startedAtMs,
        });
      });
    }
    session.completeIfActive();
    dispatch({ type: 'force-end', won: true });
  }, [session, sessionSeed]);

  const handleForceLose = useCallback(() => {
    assertDevOnly();
    if (stateRef.current.sessionId === null) {
      session.beginIfIdle((identity) => {
        const seed = resolveSessionSeed(sessionSeed);
        dispatch({
          type: 'start-session',
          seed,
          sessionId: identity.sessionId,
          startedAtMs: identity.startedAtMs,
        });
      });
    }
    session.completeIfActive();
    dispatch({ type: 'force-end', won: false });
  }, [session, sessionSeed]);

  const totalGroups = state.board?.groups.length ?? difficultyConfigFor(state.difficulty).groupCount;
  const solvedCount = state.solvedGroups.length;
  const wonBoard = totalGroups > 0 && solvedCount >= totalGroups;
  const inSession = state.phase === 'playing' || state.phase === 'revealed';
  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const unsolvedRevealedGroups = useMemo(() => {
    if (state.phase !== 'revealed' || state.board === null) return [];
    const solvedSet = new Set(state.solvedGroups.map((g) => g.id));
    return state.board.groups.filter((g) => !solvedSet.has(g.id));
  }, [state.board, state.phase, state.solvedGroups]);

  const tileRows = useMemo(
    () => chunkIntoRows(state.remainingTiles, GROUP_SIZE),
    [state.remainingTiles],
  );

  const toastPalette = useMemo(() => {
    if (!state.toast) return null;
    switch (state.toast.kind) {
      case 'one-away':
        return {
          bg: bt.amberSoft,
          border: hexAlpha(bt.amber, 0.55),
          ink: bt.amberText,
          icon: <Flame size={15} color={bt.amberText} strokeWidth={2.4} />,
        };
      case 'duplicate':
        return {
          bg: bt.skySoft,
          border: hexAlpha(bt.sky, 0.5),
          ink: bt.skyText,
          icon: <Info size={15} color={bt.skyText} strokeWidth={2.4} />,
        };
      case 'solved':
        return {
          bg: bt.mintSoft,
          border: hexAlpha(bt.mint, 0.5),
          ink: bt.mintText,
          icon: <Sparkles size={15} color={bt.mintText} strokeWidth={2.4} />,
        };
      case 'wrong':
      default:
        return {
          bg: bt.coralSoft,
          border: hexAlpha(bt.coral, 0.5),
          ink: bt.coralText,
          icon: <X size={15} color={bt.coralText} strokeWidth={2.6} />,
        };
    }
  }, [bt, state.toast]);

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={GAME_DEFINITION.description}
      view={view}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) => dispatch({ type: 'select-difficulty', level })}
      onStart={handleStart}
      onHelp={handleOpenTutorial}
      onPause={handlePause}
      onResume={handleResume}
      onQuit={handleQuit}
      interceptBack={inSession}
      header={inSession ? `Groups ${solvedCount}/${totalGroups}` : undefined}
      score={inSession ? String(state.scorePoints) : undefined}
      roundProgress={inSession ? { value: solvedCount, total: totalGroups } : undefined}
      qaPanel={
        <QaPanelShell
          gameId={GAME_ID}
          onForceWin={handleForceWin}
          onForceLose={handleForceLose}
        />
      }
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <ConnectionsTutorial
          onComplete={handleCompleteTutorial}
          onSkip={isDevBuild() ? handleSkipTutorial : undefined}
        />
      }>
      {inSession ? (
        <View style={styles.stageWrap} testID={testId(GAME_ID, 'board')}>
          <ConfettiBurst trigger={state.confettiTrigger} count={18} radius={92} />

          {/* Compact board HUD: Groups X/4 indicator */}
          <View style={styles.boardHudRow}>
            <View
              testID={testId(GAME_ID, 'groups-hud')}
              accessibilityLabel={`Groups ${solvedCount} of ${totalGroups} solved`}
              style={[
                styles.groupsHudPill,
                {
                  backgroundColor: solvedCount >= totalGroups ? bt.mintSoft : bt.surfaceAlt,
                  borderColor:
                    solvedCount >= totalGroups ? hexAlpha(bt.mint, 0.5) : bt.border,
                },
              ]}>
              <Text
                style={[
                  styles.groupsHudText,
                  {
                    color: solvedCount >= totalGroups ? bt.mintText : bt.ink,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                Groups {solvedCount}/{totalGroups}
              </Text>
            </View>
          </View>

          {/* Solved Category Banners */}
          {state.solvedGroups.length > 0 || unsolvedRevealedGroups.length > 0 ? (
            <View style={styles.solvedStack} testID={testId(GAME_ID, 'solved-stack')}>
              {state.solvedGroups.map((group) => (
                <SolvedCategoryBanner key={group.id} group={group} />
              ))}
              {unsolvedRevealedGroups.map((group) => (
                <SolvedCategoryBanner key={group.id} group={group} revealedOnly />
              ))}
            </View>
          ) : null}

          {/* 4-Column Tactile Word Tile Grid */}
          {state.phase === 'playing' && tileRows.length > 0 ? (
            <View style={styles.gridWrap} testID={testId(GAME_ID, 'grid')}>
              {tileRows.map((row, rowIndex) => (
                <View key={rowIndex} style={styles.gridRow}>
                  {row.map((tile) => (
                    <WordTile
                      key={tile.id}
                      tile={tile}
                      selected={state.selectedTileIds.includes(tile.id)}
                      disabled={state.paused}
                      shakeX={shakeX}
                      viewportWidth={viewportWidth}
                      onPress={handleToggleTile}
                    />
                  ))}
                </View>
              ))}
            </View>
          ) : null}

          {/* Inline Toast Feedback Slot (Amber "One away!", Sky "Already tried", etc.) */}
          {state.phase === 'playing' ? (
            <View style={styles.statusRow}>
              <View
                style={styles.livesRow}
                testID={testId(GAME_ID, 'mistakes-remaining')}
                accessibilityLabel={`${state.mistakesRemaining} ${state.mistakesRemaining === 1 ? 'mistake' : 'mistakes'} left`}>
                <View style={styles.pipsRow}>
                  {Array.from({ length: state.maxMistakes }, (_, idx) => {
                    const active = idx < state.mistakesRemaining;
                    return (
                      <View
                        key={idx}
                        style={[
                          styles.lifePip,
                          {
                            backgroundColor: active ? bt.coralSoft : bt.surfaceAlt,
                            borderColor: active ? bt.coral : bt.border,
                          },
                        ]}>
                        <Heart
                          size={12}
                          color={active ? bt.coral : bt.inkMuted}
                          fill={active ? bt.coral : 'transparent'}
                          strokeWidth={2.2}
                        />
                      </View>
                    );
                  })}
                </View>
                <Text
                  style={[
                    styles.livesLabel,
                    { color: bt.inkSecondary, fontFamily: BrioFonts.semibold },
                  ]}>
                  {state.mistakesRemaining}{' '}
                  {state.mistakesRemaining === 1 ? 'mistake' : 'mistakes'} left
                </Text>
              </View>

              {state.toast && toastPalette ? (
                <View
                  testID={testId(GAME_ID, 'feedback-toast')}
                  accessibilityLiveRegion="polite"
                  style={[
                    styles.toastPill,
                    {
                      backgroundColor: toastPalette.bg,
                      borderColor: toastPalette.border,
                    },
                  ]}>
                  {toastPalette.icon}
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.toastText,
                      { color: toastPalette.ink, fontFamily: BrioFonts.display },
                    ]}>
                    {state.toast.text}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Controls: Shuffle & Clear secondary pills + Physical 3D Submit */}
          {state.phase === 'playing' ? (
            <View style={styles.controlsBlock}>
              <View style={styles.secondaryRow}>
                <Pressable
                  testID={testId(GAME_ID, 'shuffle')}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: state.paused }}
                  disabled={state.paused}
                  onPress={handleShuffle}
                  accessibilityLabel="Shuffle remaining tiles"
                  style={({ pressed }) => [
                    styles.secondaryPill,
                    {
                      backgroundColor: bt.surfaceAlt,
                      borderColor: bt.border,
                      borderBottomColor: bt.cardLip,
                      opacity: state.paused ? 0.5 : pressed ? 0.82 : 1,
                    },
                  ]}>
                  <Shuffle size={15} color={bt.ink} strokeWidth={2.2} />
                  <Text
                    style={[
                      styles.secondaryPillText,
                      { color: bt.ink, fontFamily: BrioFonts.display },
                    ]}>
                    Shuffle
                  </Text>
                </Pressable>

                <Pressable
                  testID={testId(GAME_ID, 'clear')}
                  accessibilityRole="button"
                  accessibilityState={{
                    disabled: state.paused || state.selectedTileIds.length === 0,
                  }}
                  disabled={state.paused || state.selectedTileIds.length === 0}
                  onPress={handleClear}
                  accessibilityLabel="Clear selected tiles"
                  style={({ pressed }) => [
                    styles.secondaryPill,
                    {
                      backgroundColor: bt.surfaceAlt,
                      borderColor: bt.border,
                      borderBottomColor: bt.cardLip,
                      opacity:
                        state.selectedTileIds.length === 0
                          ? 0.45
                          : state.paused
                            ? 0.5
                            : pressed
                              ? 0.82
                              : 1,
                    },
                  ]}>
                  <RotateCcw size={15} color={bt.ink} strokeWidth={2.2} />
                  <Text
                    style={[
                      styles.secondaryPillText,
                      { color: bt.ink, fontFamily: BrioFonts.display },
                    ]}>
                    Clear
                  </Text>
                </Pressable>

                <View
                  style={[
                    styles.countBadge,
                    {
                      backgroundColor:
                        state.selectedTileIds.length === GROUP_SIZE
                          ? bt.mintSoft
                          : bt.surfaceAlt,
                      borderColor:
                        state.selectedTileIds.length === GROUP_SIZE
                          ? hexAlpha(bt.mint, 0.5)
                          : bt.border,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.countBadgeText,
                      {
                        color:
                          state.selectedTileIds.length === GROUP_SIZE
                            ? bt.mintText
                            : bt.inkSecondary,
                        fontFamily: BrioFonts.monoBold,
                      },
                    ]}>
                    {state.selectedTileIds.length}/{GROUP_SIZE}
                  </Text>
                </View>
              </View>

              <TactileButton
                testID={testId(GAME_ID, 'submit')}
                label="Submit"
                tone="primary"
                style={styles.primaryActionButton}
                disabled={state.paused || state.selectedTileIds.length !== GROUP_SIZE}
                onPress={handleSubmit}
              />
            </View>
          ) : null}

          {/* End-of-board graceful reveal bar */}
          {state.phase === 'revealed' ? (
            <View
              testID={testId(GAME_ID, 'board-complete')}
              style={[
                styles.revealedCard,
                {
                  backgroundColor: wonBoard ? bt.mintSoft : bt.coralSoft,
                  borderColor: hexAlpha(wonBoard ? bt.mint : bt.coral, 0.5),
                },
              ]}>
              <Text
                style={[
                  styles.revealedHeading,
                  {
                    color: wonBoard ? bt.mintText : bt.coralText,
                    fontFamily: BrioFonts.display,
                  },
                ]}>
                {wonBoard
                  ? state.mistakesRemaining === state.maxMistakes
                    ? 'Flawless sweep!'
                    : 'All links solved!'
                  : 'Out of mistakes — groups revealed'}
              </Text>
              <TactileButton
                testID={testId(GAME_ID, 'see-results')}
                label="See results"
                tone={wonBoard ? 'mint' : 'primary'}
                style={styles.primaryActionButton}
                onPress={() => dispatch({ type: 'open-results' })}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {state.phase === 'results' ? (
        <GameResults
          gameId={GAME_ID}
          normalizedResult={state.normalizedResult ?? undefined}
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          reward={{ xp: state.xp, coins: state.coins }}
          onRestart={handleStart}
          onQuit={handleQuit}>
          <StatRow
            label="Groups solved"
            value={`${solvedCount}/${totalGroups}`}
            testID={testId(GAME_ID, 'groups-solved')}
          />
          <StatRow
            label="Mistakes left"
            value={`${state.mistakesRemaining}/${state.maxMistakes}`}
            testID={testId(GAME_ID, 'mistakes-left')}
          />
          <StatRow
            label="One-away clues"
            value={String(state.oneAwayCount)}
            testID={testId(GAME_ID, 'one-away-count')}
          />
          <StatRow
            label="Score"
            value={String(state.scorePoints)}
            testID={testId(GAME_ID, 'score-final')}
          />
          <StatRow
            label="XP"
            value={String(state.xp)}
            testID={testId(GAME_ID, 'xp')}
          />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  stageWrap: {
    position: 'relative',
    width: '100%',
    gap: 12,
  },
  boardHudRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  groupsHudPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  groupsHudText: {
    fontSize: 12.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  solvedStack: {
    width: '100%',
    gap: 8,
  },
  solvedBanner: {
    position: 'relative',
    width: '100%',
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 4,
    overflow: 'hidden',
  },
  bannerGleam: {
    position: 'absolute',
    top: 0,
    left: 14,
    right: 14,
    height: 2,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  solvedBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  solvedTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  solvedTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: 0.4,
    flexShrink: 1,
  },
  tierChip: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  tierChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  solvedWords: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.35,
  },
  gridWrap: {
    width: '100%',
    gap: 7,
  },
  gridRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 7,
  },
  tileCell: {
    flex: 1,
    minWidth: 0,
    minHeight: MIN_TOUCH_TARGET,
  },
  tileFace: {
    position: 'relative',
    width: '100%',
    minHeight: 58,
    borderRadius: 14,
    paddingHorizontal: 4,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedCornerDot: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  tileWord: {
    fontWeight: '800',
    letterSpacing: 0.25,
    textAlign: 'center',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    minHeight: 34,
  },
  livesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  lifePip: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  livesLabel: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '100%',
  },
  toastText: {
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.15,
    flexShrink: 1,
  },
  controlsBlock: {
    width: '100%',
    gap: 10,
  },
  secondaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  secondaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderBottomWidth: 2.5,
  },
  primaryActionButton: {
    minHeight: MIN_TOUCH_TARGET,
  },
  secondaryPillText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  countBadge: {
    marginLeft: 'auto',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
  },
  countBadgeText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  revealedCard: {
    width: '100%',
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 12,
    alignItems: 'stretch',
  },
  revealedHeading: {
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  tutorialPrompt: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  tutorialSub: {
    fontSize: 14,
    lineHeight: 20,
  },
  tutorialGrid: {
    gap: 8,
  },
  tutorialRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tutorialTile: {
    flex: 1,
    minHeight: 48,
    borderRadius: 13,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  tutorialActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  tutorialSubmitWrap: {
    flex: 1,
  },
});
