/**
 * Twin Digits (`attention-number-hunt`) — Unique Duplicate-Pair Visual Scan screen.
 *
 * Features:
 *  - Cloud Sanctuary monospace code tile grid (`3×4`, `4×4`, `4×5`) where
 *    strictly one identical pair exists while upper tiers seed transposed and
 *    visual-confusable lures.
 *  - First tap highlights a candidate tile; tapping its twin clears the round
 *    in emerald; tapping a non-matching second tile triggers a brief crimson
 *    mismatch flash and resets selection for recovery up to `maxMistakes`.
 *  - Interactive 2-step `<TutorialFrame>` (Step 0: 2×3 mini grid with twin `42`;
 *    Step 1: 3×3 grid with twin `79` + transposed decoy `97`).
 *  - Live 7-level (0..6) 2-up / 1-down Adaptive staircase via `@/sdk/adaptive`.
 */
import { Check, Copy, X } from 'lucide-react-native';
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
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { BrioFonts, useBrioTheme, type BrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameInterval,
  useGameSession,
  useGameTimeout,
  type GameHostView,
} from '@/components/game-host';
import {
  persistStudioGameSession,
  type StudioSessionPersistence,
} from '@/components/game-host/studio-persist';
import {
  QaPanelShell,
  StatRow,
  TutorialFrame,
  usePrefersReducedMotion,
  type TutorialFeedback,
} from '@/components/game-ui';
import { ThemedText } from '@/components/themed-text';
import { useSafeBack } from '@/components/ui';
import {
  assertDevOnly,
  createTutorialLifecycle,
  isDevBuild,
  liveAudioHaptics,
  parseGameDefinitionJson,
  systemClock,
  testId,
  type Clock,
  type GameScreenProps,
} from '@/sdk';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialTwinDigitsState,
  twinDigitsReducer,
  type CodeTile,
  type RoundFeedbackKind,
  type TwinDigitsRound,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const MISMATCH_FLASH_MS = 360;
const MATCH_FEEDBACK_MS = 500;
const FAIL_FEEDBACK_MS = 740;
const TILE_MIN_HEIGHT = Math.max(52, MIN_TOUCH_TARGET);

interface TutorialStepSpec {
  readonly cols: number;
  readonly twinCode: string;
  readonly transposedLure: string | null;
  readonly tiles: readonly CodeTile[];
  readonly successMessage: string;
  readonly actionLabel: string;
}

function makeTutorialTiles(
  prefix: string,
  cols: number,
  codes: readonly string[],
  twinCode: string,
): readonly CodeTile[] {
  return codes.map((code, index) => ({
    id: `${prefix}-${index}`,
    index,
    row: Math.floor(index / cols),
    col: index % cols,
    code,
    isTwin: code === twinCode,
  }));
}

const TUTORIAL_STEPS: readonly TutorialStepSpec[] = Object.freeze([
  {
    cols: 3,
    twinCode: '42',
    transposedLure: null,
    tiles: makeTutorialTiles('tut0', 3, ['18', '42', '65', '29', '42', '83'], '42'),
    successMessage: 'Twin pair spotted! Exactly one code appears twice on every board.',
    actionLabel: 'Next',
  },
  {
    cols: 3,
    twinCode: '79',
    transposedLure: '97',
    tiles: makeTutorialTiles(
      'tut1',
      3,
      ['34', '79', '51', '97', '62', '18', '43', '79', '26'],
      '79',
    ),
    successMessage: 'Sharp eye! Ignore transposed decoys like 97 and lock onto the exact twin.',
    actionLabel: 'Start Playing',
  },
]);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface TwinDigitsScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

function formatSeconds(ms: number | null): string {
  if (ms === null) return '—';
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Cloud Sanctuary status bar above the code grid: shows selected code preview,
 * remaining mistake pips, and pause-safe countdown bar.
 */
function ScanStatusBar({
  selectedCode,
  roundMistakes,
  maxMistakes,
  timerProgress,
  timerUrgent,
  showTimer,
  stepLabel,
  barTestId,
  selectedTestId,
  mistakesTestId,
  timerTestId,
  t,
}: {
  selectedCode: string | null;
  roundMistakes: number;
  maxMistakes: number;
  timerProgress: number;
  timerUrgent: boolean;
  showTimer: boolean;
  stepLabel?: string;
  barTestId: string;
  selectedTestId: string;
  mistakesTestId?: string;
  timerTestId?: string;
  t: BrioTheme;
}) {
  const barBg = t.dark ? 'rgba(20, 32, 68, 0.88)' : '#F5F8FD';
  const barBorder = t.dark ? 'rgba(148, 196, 255, 0.28)' : '#CBD9EE';
  const barLip = t.dark ? '#0B132C' : '#A9BEDB';

  return (
    <View
      testID={barTestId}
      style={[
        styles.statusBarFrame,
        {
          backgroundColor: barBg,
          borderColor: barBorder,
          borderBottomColor: barLip,
        },
      ]}>
      <View style={styles.statusRow}>
        <View style={styles.statusLeft}>
          <View
            style={[
              styles.modeBadge,
              {
                backgroundColor: t.dark
                  ? 'rgba(132, 238, 247, 0.16)'
                  : 'rgba(11, 123, 138, 0.12)',
              },
            ]}>
            <Copy size={13} color={t.skyText} strokeWidth={2.5} />
            <Text
              style={[
                styles.modeBadgeText,
                {
                  color: t.skyText,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              {stepLabel ?? 'TWIN PAIR'}
            </Text>
          </View>

          <View
            testID={selectedTestId}
            style={[
              styles.selectedChip,
              {
                backgroundColor: selectedCode !== null ? t.sky : t.surface,
                borderColor: selectedCode !== null ? '#A5F3FC' : barBorder,
              },
            ]}>
            <Text
              style={[
                styles.selectedChipText,
                {
                  color: selectedCode !== null ? '#FFFFFF' : t.inkMuted,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              {selectedCode ?? '—'}
            </Text>
          </View>
        </View>

        {mistakesTestId !== undefined ? (
          <View
            testID={mistakesTestId}
            accessibilityLabel={`Mistakes ${roundMistakes} of ${maxMistakes}`}
            style={styles.mistakesCluster}>
            {Array.from({ length: maxMistakes }, (_, idx) => {
              const used = idx < roundMistakes;
              return (
                <View
                  key={`pip-${idx}`}
                  style={[
                    styles.mistakePip,
                    {
                      backgroundColor: used ? t.coral : t.track,
                      borderColor: used ? t.coralLip : barBorder,
                    },
                  ]}
                />
              );
            })}
          </View>
        ) : null}
      </View>

      {showTimer && timerTestId !== undefined ? (
        <View
          testID={timerTestId}
          style={[styles.timerTrack, { backgroundColor: t.track }]}>
          <View
            style={[
              styles.timerFill,
              {
                width: `${Math.round(timerProgress * 100)}%`,
                backgroundColor: timerUrgent ? t.coral : t.sky,
              },
            ]}
          />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Cloud Sanctuary monospace code tile grid (`3×4`, `4×4`, `4×5`, or tutorial `2×3` / `3×3`).
 */
function CodeGridBoard({
  tiles,
  cols,
  selectedTileId,
  matchedTileIds,
  mismatchTileIds,
  revealTwinOnFail,
  disabled,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  tileTestIdPrefix,
  boardTestId,
  onTapTile,
  t,
}: {
  tiles: readonly CodeTile[];
  cols: number;
  selectedTileId: string | null;
  matchedTileIds: readonly string[];
  mismatchTileIds: readonly string[];
  revealTwinOnFail: boolean;
  disabled: boolean;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  tileTestIdPrefix: string;
  boardTestId: string;
  onTapTile: (tileId: string) => void;
  t: BrioTheme;
}) {
  const matchedSet = useMemo(() => new Set(matchedTileIds), [matchedTileIds]);
  const mismatchSet = useMemo(() => new Set(mismatchTileIds), [mismatchTileIds]);

  const rows = useMemo(() => {
    const grouped: CodeTile[][] = [];
    for (let i = 0; i < tiles.length; i += cols) {
      grouped.push(tiles.slice(i, i + cols));
    }
    return grouped;
  }, [cols, tiles]);

  const skyGradId = `${gradientPrefix}-cloud-sanctuary`;
  const frameBorderColor =
    feedbackKind === 'matched'
      ? t.mint
      : feedbackKind === 'timeout' || feedbackKind === 'max-mistakes'
        ? t.coral
        : t.dark
          ? 'rgba(148, 196, 255, 0.30)'
          : '#C3D4EC';

  const frameLipColor =
    feedbackKind === 'matched'
      ? t.mintLip
      : feedbackKind === 'timeout' || feedbackKind === 'max-mistakes'
        ? t.coralLip
        : t.dark
          ? '#0A1026'
          : '#9FB5D6';

  const skyTop = t.dark ? '#131E42' : '#EDF3FB';
  const skyMid = t.dark ? '#17244E' : '#E3ECF8';
  const skyLow = t.dark ? '#101938' : '#D7E4F5';

  const isThreeChar = (tiles[0]?.code.length ?? 2) >= 3;
  const codeFontSize = cols >= 4 ? (isThreeChar ? 17 : 20) : isThreeChar ? 20 : 22;

  return (
    <View
      testID={boardTestId}
      style={[
        styles.boardFrame,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          backgroundColor: skyMid,
        },
      ]}>
      {/* Decorative Cloud Sanctuary sky & cloud horizon behind tiles */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 320 280"
          preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={skyTop} />
              <Stop offset="60%" stopColor={skyMid} />
              <Stop offset="100%" stopColor={skyLow} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={320} height={280} fill={`url(#${skyGradId})`} />
          <Circle
            cx={64}
            cy={48}
            r={42}
            fill={t.dark ? '#7DD3FC' : '#FFFFFF'}
            opacity={t.dark ? 0.08 : 0.45}
          />
          <Path
            d="M0 218 Q76 190 156 208 T320 198 L320 280 L0 280 Z"
            fill={t.dark ? '#38BDF8' : '#FFFFFF'}
            opacity={t.dark ? 0.09 : 0.52}
          />
          <Path
            d="M0 244 Q112 222 224 238 T320 232 L320 280 L0 280 Z"
            fill={t.dark ? '#818CF8' : '#BFD4F0'}
            opacity={t.dark ? 0.1 : 0.35}
          />
        </Svg>
      </View>

      <View style={styles.boardGrid}>
        {rows.map((rowTiles, rIdx) => (
          <View key={`row-${rIdx}`} style={styles.boardRow}>
            {rowTiles.map((tile) => {
              const isMatched = matchedSet.has(tile.id);
              const isMismatch = mismatchSet.has(tile.id);
              const isSelected = selectedTileId === tile.id;
              const isRevealedTwin = revealTwinOnFail && tile.isTwin && !isMatched;

              const bgColor = isMismatch
                ? t.coral
                : isMatched
                  ? t.mint
                  : isSelected
                    ? t.sky
                    : isRevealedTwin
                      ? t.amber
                      : t.dark
                        ? '#1C2952'
                        : '#FFFFFF';

              const borderColor = isMismatch
                ? '#FFE4E6'
                : isMatched
                  ? '#A7F3D0'
                  : isSelected
                    ? '#A5F3FC'
                    : isRevealedTwin
                      ? '#FDE68A'
                      : t.dark
                        ? 'rgba(176, 208, 255, 0.24)'
                        : '#D3DFEF';

              const lipColor = isMismatch
                ? t.coralLip
                : isMatched
                  ? t.mintLip
                  : isSelected
                    ? t.skyLip
                    : isRevealedTwin
                      ? t.amberLip
                      : t.dark
                        ? '#0D1530'
                        : '#B3C5DE';

              const inkColor =
                isMismatch || isMatched || isSelected || isRevealedTwin
                  ? '#FFFFFF'
                  : t.dark
                    ? '#F6F8FF'
                    : '#1D2540';

              return (
                <Pressable
                  key={tile.id}
                  testID={testId(GAME_ID, tileTestIdPrefix, String(tile.index))}
                  accessibilityRole="button"
                  accessibilityLabel={`Code ${tile.code}, row ${tile.row + 1} column ${tile.col + 1}`}
                  accessibilityState={{
                    selected: isSelected || isMatched,
                    disabled,
                  }}
                  disabled={disabled}
                  onPress={() => onTapTile(tile.id)}
                  style={({ pressed }) => [
                    styles.codeTile,
                    {
                      backgroundColor: bgColor,
                      borderColor,
                      borderBottomColor: lipColor,
                      transform: [{ scale: pressed ? 0.94 : 1 }],
                    },
                  ]}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.codeTileText,
                      {
                        color: inkColor,
                        fontFamily: BrioFonts.monoBold,
                        fontSize: codeFontSize,
                      },
                    ]}>
                    {tile.code}
                  </Text>
                  {isMatched ? (
                    <View style={[styles.tileBadge, { pointerEvents: 'none' }]}>
                      <Check size={10} color="#FFFFFF" strokeWidth={3.2} />
                    </View>
                  ) : isSelected ? (
                    <View style={[styles.selectedDot, { pointerEvents: 'none' }]} />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'round-feedback')}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'matched' ? t.mint : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.72)',
              },
            ]}>
            {feedbackKind === 'matched' ? (
              <Check size={14} color="#FFFFFF" strokeWidth={3} />
            ) : (
              <X size={14} color="#FFFFFF" strokeWidth={3} />
            )}
            <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackKind === 'matched'
                ? `+${pointsEarned ?? 0}`
                : feedbackKind === 'max-mistakes'
                  ? 'TOO MANY MISSES'
                  : "TIME'S UP"}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Interactive 2-step `<TutorialFrame>`:
 *  - Step 0: 2×3 mini grid with twin `42` (tap both `42` tiles).
 *  - Step 1: 3×3 grid with twin `79` + transposed decoy `97` (tap both `79` tiles).
 */
function TwinDigitsTutorial({
  onComplete,
  onSkip,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  t: BrioTheme;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [matchedIds, setMatchedIds] = useState<readonly string[]>([]);
  const [mismatchIds, setMismatchIds] = useState<readonly string[]>([]);
  const [mismatchSeq, setMismatchSeq] = useState(0);
  const [wrongMessage, setWrongMessage] = useState<string | null>(null);

  const step = TUTORIAL_STEPS[stepIndex] ?? TUTORIAL_STEPS[0];
  const isStepComplete = matchedIds.length === 2;

  useGameTimeout(
    mismatchIds.length > 0,
    () => {
      setMismatchIds([]);
    },
    MISMATCH_FLASH_MS,
    `tut-mismatch-${stepIndex}-${mismatchSeq}`,
  );

  const handleAdvanceStep = useCallback(() => {
    if (stepIndex + 1 < TUTORIAL_STEPS.length) {
      setStepIndex(stepIndex + 1);
      setSelectedId(null);
      setMatchedIds([]);
      setMismatchIds([]);
      setWrongMessage(null);
    } else {
      onComplete();
    }
  }, [onComplete, stepIndex]);

  const handleTapTile = useCallback(
    (tileId: string) => {
      if (isStepComplete) return;
      const tapped = step.tiles.find((entry) => entry.id === tileId);
      if (!tapped) return;

      if (selectedId === tileId) {
        setSelectedId(null);
        liveAudioHaptics.feedback('tap');
        return;
      }

      if (selectedId === null) {
        setSelectedId(tileId);
        setMismatchIds([]);
        setWrongMessage(null);
        liveAudioHaptics.feedback('tap');
        return;
      }

      const first = step.tiles.find((entry) => entry.id === selectedId);
      if (!first) {
        setSelectedId(tileId);
        return;
      }

      if (first.code === tapped.code) {
        setSelectedId(null);
        setMatchedIds([first.id, tapped.id]);
        setMismatchIds([]);
        setWrongMessage(null);
        liveAudioHaptics.feedback('success');
      } else {
        setSelectedId(null);
        setMismatchIds([first.id, tapped.id]);
        setMismatchSeq((seq) => seq + 1);
        const touchedTransposed =
          step.transposedLure !== null &&
          (first.code === step.transposedLure || tapped.code === step.transposedLure);
        setWrongMessage(
          touchedTransposed
            ? `${step.transposedLure} is reversed — tap the two exact ${step.twinCode} tiles.`
            : `${first.code} and ${tapped.code} differ — tap both ${step.twinCode} tiles.`,
        );
        liveAudioHaptics.feedback('wrong');
      }
    },
    [isStepComplete, selectedId, step],
  );

  const selectedCode = useMemo(() => {
    if (selectedId === null) return null;
    return step.tiles.find((entry) => entry.id === selectedId)?.code ?? null;
  }, [selectedId, step.tiles]);

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (isStepComplete) {
      return {
        status: 'correct',
        message: step.successMessage,
        actionLabel: step.actionLabel,
        onAction: handleAdvanceStep,
      };
    }
    if (wrongMessage !== null) {
      return {
        status: 'wrong',
        message: wrongMessage,
      };
    }
    return null;
  }, [handleAdvanceStep, isStepComplete, step.actionLabel, step.successMessage, wrongMessage]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <ScanStatusBar
        selectedCode={selectedCode}
        roundMistakes={0}
        maxMistakes={0}
        timerProgress={1}
        timerUrgent={false}
        showTimer={false}
        stepLabel={`STEP ${stepIndex + 1} / ${TUTORIAL_STEPS.length}`}
        barTestId={testId(GAME_ID, 'tutorial-status')}
        selectedTestId={testId(GAME_ID, 'tutorial-selected')}
        t={t}
      />

      <CodeGridBoard
        tiles={step.tiles}
        cols={step.cols}
        selectedTileId={selectedId}
        matchedTileIds={matchedIds}
        mismatchTileIds={mismatchIds}
        revealTwinOnFail={false}
        disabled={isStepComplete}
        feedbackKind={isStepComplete ? 'matched' : null}
        pointsEarned={stepIndex === 0 ? 180 : 220}
        gradientPrefix={`tutorial-step-${stepIndex}`}
        tileTestIdPrefix="tutorial-tile"
        boardTestId={testId(GAME_ID, 'tutorial-board')}
        onTapTile={handleTapTile}
        t={t}
      />
    </TutorialFrame>
  );
}

export default function TwinDigitsScreen(props: TwinDigitsScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    twinDigitsReducer,
    undefined,
    createInitialTwinDigitsState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof twinDigitsReducer>[1]) => {
      const current = stateRef.current;
      const next = twinDigitsReducer(current, action);
      stateRef.current = next;
      dispatch(action);
      return next === current ? null : next;
    },
    [],
  );

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (current.phase === 'playing' || current.phase === 'feedback') && !current.paused;
    },
    onPause: () => {
      applyAction({ type: 'pause', nowMs: clock.now() });
    },
  });

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );

  const [boardScale] = useState(() => new Animated.Value(1));

  const currentRound: TwinDigitsRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      boardScale.setValue(1);
      return;
    }
    boardScale.setValue(0.96);
    const anim = Animated.spring(boardScale, {
      toValue: 1,
      stiffness: 380,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [boardScale, reducedMotion, state.phase, state.roundIndex]);

  // First play opens the interactive 2-step tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Pause-safe per-round countdown timer.
  useGameInterval(
    state.phase === 'playing' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.roundDeadlineMs) {
        const next = applyAction({ type: 'round-timeout', nowMs });
        if (next !== null) {
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief crimson mismatch flash reset during playing phase.
  useGameTimeout(
    state.phase === 'playing' && !state.paused && state.mismatchTileIds.length > 0,
    () => {
      applyAction({ type: 'clear-mismatch-flash' });
    },
    MISMATCH_FLASH_MS,
    `mismatch-${state.roundIndex}-${state.mismatchFlashSeq}`,
  );

  // Pause-safe beat before loading the next code grid round.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'matched' ? MATCH_FEEDBACK_MS : FAIL_FEEDBACK_MS;

  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      applyAction({ type: 'advance-round', nowMs: clock.now() });
    },
    feedbackDurationMs,
    `round-${state.roundIndex}`,
  );

  const summary = useMemo(
    () => computeSessionSummary(state.stats, state.config, state.forcedNormalized),
    [state.config, state.forcedNormalized, state.stats],
  );

  // Persist completed session atomically via shared studio-persist helper.
  useEffect(() => {
    if (
      state.phase !== 'results' ||
      state.sessionId === null ||
      state.startedAtMs === null ||
      !session.claimFinalize()
    ) {
      return;
    }

    session.completeIfActive();
    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs, completedAtMs } = session.completionWallClock(state.startedAtMs);
    const sessionId = state.sessionId;
    const finalSummary = computeSessionSummary(
      state.stats,
      state.config,
      state.forcedNormalized,
    );

    dispatch({ type: 'persist-started' });

    void persistStudioGameSession(
      {
        sessionId,
        gameId: GAME_ID,
        gameVersion: GAME_VERSION,
        generatorVersion: GENERATOR_VERSION,
        scoringVersion: SCORING_VERSION,
        difficulty: state.difficulty,
        challengeRating: state.config.challengeRating,
        difficultyParams: {
          rounds: state.config.rounds,
          minTiles: state.config.minTiles,
          maxTiles: state.config.maxTiles,
          roundLimitMs: state.config.roundLimitMs,
          maxMistakes: state.config.maxMistakes,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          roundsCleared: state.stats.roundsCleared,
          roundsTimedOut: state.stats.roundsTimedOut,
          roundsFailedMistakes: state.stats.roundsFailedMistakes,
          cleanRounds: state.stats.cleanRounds,
          falsePairTaps: state.stats.falsePairTaps,
          meanScanMs: finalSummary.meanScanMs,
          accuracy: finalSummary.accuracy,
          completionRate: finalSummary.completionRate,
          pairPrecision: finalSummary.pairPrecision,
          settledAdaptiveLevel:
            state.difficulty === 'adaptive' ? state.staircase.level : null,
          forced: state.forced,
        },
        startedAtMs,
        completedAtMs,
        activeDurationMs,
        pausedDurationMs,
      },
      props.persistSession,
    ).then((outcome) => {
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
          error: outcome.error ?? 'Unable to save session',
        });
      }
    });
  }, [
    props.persistSession,
    session,
    state.config,
    state.difficulty,
    state.forced,
    state.forcedNormalized,
    state.phase,
    state.seed,
    state.sessionId,
    state.staircase.level,
    state.startedAtMs,
    state.stats,
  ]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'intro' && current.phase !== 'results') return;
    if (current.phase === 'results') {
      session.completeIfActive();
    }
    const seed = resolveSessionSeed(sessionSeed);
    session.beginIfIdle((identity) => {
      applyAction({
        type: 'start-session',
        sessionId: identity.sessionId,
        startedAtMs: identity.startedAtMs,
        nowMs: clock.now(),
        seed,
      });
    });
  }, [applyAction, clock, session, sessionSeed]);

  const handlePause = useCallback(() => {
    session.requestPause();
  }, [session]);

  const handleResume = useCallback(() => {
    if (session.resumeIfPaused()) {
      applyAction({ type: 'resume', nowMs: clock.now() });
    }
  }, [applyAction, clock, session]);

  const handleQuit = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [goBack, session]);

  const handleTapTile = useCallback(
    (tileId: string) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const prevFalsePairTaps = current.stats.falsePairTaps;
      const next = applyAction({ type: 'tap-tile', tileId, nowMs: clock.now() });
      if (next === null) return;

      if (next.phase === 'feedback' && next.lastFeedback?.kind === 'matched') {
        liveAudioHaptics.feedback('success');
      } else if (next.stats.falsePairTaps > prevFalsePairTaps) {
        liveAudioHaptics.feedback('wrong');
      } else {
        liveAudioHaptics.feedback('tap');
      }
    },
    [applyAction, clock, session],
  );

  const handleOpenTutorial = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial]);

  const handleCompleteTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial]);

  const handleSkipTutorial = useCallback(() => {
    if (isDevBuild()) {
      tutorial.skipForQa(GAME_ID);
    } else {
      tutorial.complete(GAME_ID);
    }
    dispatch({ type: 'tutorial-close' });
  }, [tutorial]);

  const handleForceComplete = useCallback(
    (outcome: 'win' | 'lose') => {
      assertDevOnly();
      const current = stateRef.current;
      if (current.phase === 'intro') {
        const seed = resolveSessionSeed(sessionSeed);
        session.beginIfIdle((identity) => {
          applyAction({
            type: 'start-session',
            sessionId: identity.sessionId,
            startedAtMs: identity.startedAtMs,
            nowMs: clock.now(),
            seed,
          });
        });
      }
      applyAction({ type: 'force-complete', outcome });
    },
    [applyAction, clock, session, sessionSeed],
  );

  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const timerProgress =
    currentRound && currentRound.roundLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.roundLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.25;

  const selectedCode = useMemo(() => {
    if (!currentRound || state.selectedTileId === null) return null;
    return currentRound.tiles.find((entry) => entry.id === state.selectedTileId)?.code ?? null;
  }, [currentRound, state.selectedTileId]);

  const revealTwinOnFail =
    state.phase === 'feedback' &&
    (state.lastFeedback?.kind === 'timeout' ||
      state.lastFeedback?.kind === 'max-mistakes');

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={GAME_DEF.description}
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
      header={
        <ThemedText
          type="subtitle"
          themeColor="stageInk"
          testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))}>
          Round {Math.min(state.roundIndex + 1, state.config.rounds)}/{state.config.rounds}
        </ThemedText>
      }
      score={String(Math.round(state.stats.score))}
      roundProgress={{
        value: Math.min(state.roundIndex + 1, state.config.rounds),
        total: state.config.rounds,
      }}
      qaPanel={
        isDevBuild() ? (
          <QaPanelShell
            gameId={GAME_ID}
            onForceWin={() => handleForceComplete('win')}
            onForceLose={() => handleForceComplete('lose')}
          />
        ) : undefined
      }
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <TwinDigitsTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          <ScanStatusBar
            selectedCode={selectedCode}
            roundMistakes={state.roundMistakes}
            maxMistakes={currentRound.maxMistakes}
            timerProgress={timerProgress}
            timerUrgent={timerUrgent}
            showTimer
            barTestId={testId(GAME_ID, 'status-bar')}
            selectedTestId={testId(GAME_ID, 'selected-code')}
            mistakesTestId={testId(GAME_ID, 'mistakes-indicator')}
            timerTestId={testId(GAME_ID, 'round-timer-bar')}
            t={t}
          />

          <Animated.View style={{ transform: [{ scale: boardScale }] }}>
            <CodeGridBoard
              tiles={currentRound.tiles}
              cols={currentRound.cols}
              selectedTileId={state.selectedTileId}
              matchedTileIds={state.matchedTileIds}
              mismatchTileIds={state.mismatchTileIds}
              revealTwinOnFail={revealTwinOnFail}
              disabled={state.phase !== 'playing' || state.paused}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix={`play-round-${state.roundIndex}`}
              tileTestIdPrefix="tile"
              boardTestId={testId(GAME_ID, 'board')}
              onTapTile={handleTapTile}
              t={t}
            />
          </Animated.View>
        </View>
      ) : null}

      {state.phase === 'results' ? (
        <GameResults
          gameId={GAME_ID}
          normalizedResult={summary.normalizedResult}
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          reward={{
            xp: state.persistedXp,
            coins: state.persistedCoins,
          }}
          onRestart={handleStart}
          onQuit={handleQuit}>
          <StatRow
            label="Score"
            value={String(Math.round(state.stats.score))}
            testID={testId(GAME_ID, 'result-score')}
          />
          <StatRow
            label="Pairs found"
            value={`${state.stats.roundsCleared}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'result-rounds')}
          />
          <StatRow
            label="Accuracy"
            value={`${Math.round(summary.accuracy * 100)}%`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Avg scan"
            value={formatSeconds(summary.meanScanMs)}
            testID={testId(GAME_ID, 'result-mean-scan')}
          />
          <StatRow
            label="False pairs"
            value={String(state.stats.falsePairTaps)}
            testID={testId(GAME_ID, 'result-false-pairs')}
          />
          <StatRow
            label="XP"
            value={String(state.persistedXp)}
            testID={testId(GAME_ID, 'result-xp')}
          />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  sessionBody: {
    gap: 10,
  },
  statusBarFrame: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  statusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
  modeBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  selectedChip: {
    minWidth: 52,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedChipText: {
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.4,
  },
  mistakesCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  mistakePip: {
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 1,
  },
  timerTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  boardFrame: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 4,
    padding: 9,
    overflow: 'hidden',
    position: 'relative',
  },
  boardGrid: {
    gap: 7,
  },
  boardRow: {
    flexDirection: 'row',
    gap: 7,
  },
  codeTile: {
    flex: 1,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: TILE_MIN_HEIGHT,
    borderRadius: 12,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  codeTileText: {
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.3,
  },
  tileBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedDot: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    bottom: 10,
    right: 10,
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
});
