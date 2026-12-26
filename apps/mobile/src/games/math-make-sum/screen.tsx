/**
 * Sum Forge (`math-make-sum`) — Tactile Subset-Sum Grid Puzzle screen.
 *
 * Clockwork Foundry stage:
 *  - Sculpted Clockwork Furnace banner displaying the bold TARGET sum,
 *    live SELECTED SUM gauge (`selected / target`), forge countdown bar,
 *    and a high-contrast `Clear` control (MIN_TOUCH_TARGET floor).
 *  - 3×3 or 4×3 grid of sculpted metallic ingot tiles (`minHeight: 58`) with
 *    warm brass/bronze positive ingots and cool cobalt negative cooling ingots.
 *  - Instant emerald forge ignition when ANY subset of >= 2 ingots equals target.
 */
import {
  Check,
  Flame,
  RotateCcw,
  Snowflake,
  Timer,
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
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Rect,
  Stop,
} from 'react-native-svg';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { BrioFonts, hexAlpha, useBrioTheme, type BrioTheme } from '@/brio/theme';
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
  createInitialSumForgeState,
  formatIngotValue,
  meanOf,
  sumForgeReducer,
  sumSelectedIngots,
  type IngotTile,
  type RoundFeedbackKind,
  type SumForgeRound,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CLEARED_FEEDBACK_MS = 520;
const TIMEOUT_FEEDBACK_MS = 1150;

const GAME_DEF = parseGameDefinitionJson(gameJson);

const TUTORIAL_TARGET = 15;
const TUTORIAL_TILES: readonly IngotTile[] = [
  { id: 'tut-0', index: 0, value: 4 },
  { id: 'tut-1', index: 1, value: 7 },
  { id: 'tut-2', index: 2, value: 9 },
  { id: 'tut-3', index: 3, value: 11 },
];

export interface SumForgeScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type IngotVisualTone = 'idle' | 'selected' | 'cleared' | 'solution-hint';

/**
 * Clockwork Furnace Banner — displays the bold TARGET sum, live SELECTED SUM
 * gauge (`selected / target`), forge cooling timer bar, and `Clear` button.
 */
function ClockworkFurnaceBanner({
  target,
  selectedSum,
  selectedCount,
  hasNegativeIngots,
  timerProgress,
  timerUrgent,
  feedbackKind,
  pointsEarned,
  canClear,
  onClear,
  gradientPrefix,
  compact = false,
  targetTestID,
  sumTestID,
  clearTestID,
  timerTestID,
  t,
}: {
  target: number;
  selectedSum: number;
  selectedCount: number;
  hasNegativeIngots: boolean;
  timerProgress: number | null;
  timerUrgent: boolean;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  canClear: boolean;
  onClear: () => void;
  gradientPrefix: string;
  compact?: boolean;
  targetTestID: string;
  sumTestID: string;
  clearTestID: string;
  timerTestID?: string;
  t: BrioTheme;
}) {
  const furnaceGradId = `${gradientPrefix}-furnace`;
  const isOvershot = selectedSum > target && feedbackKind === null;
  const isMatched = feedbackKind === 'cleared' || (selectedCount >= 2 && selectedSum === target);

  const gaugeRatio =
    target > 0 ? Math.max(0, Math.min(1, selectedSum / target)) : 0;

  const borderColor =
    feedbackKind === 'cleared'
      ? t.mint
      : feedbackKind === 'timeout'
        ? t.coral
        : isOvershot && !hasNegativeIngots
          ? t.coral
          : t.dark
            ? 'rgba(255, 198, 128, 0.34)'
            : '#D8A36D';

  const lipColor =
    feedbackKind === 'cleared'
      ? t.mintLip
      : feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#090D22'
          : '#B47D47';

  const gaugeFillColor = isMatched
    ? t.mint
    : isOvershot
      ? hasNegativeIngots
        ? t.amber
        : t.coral
      : t.domains.math.accent;

  const sumTextColor = isMatched
    ? t.mintText
    : isOvershot
      ? hasNegativeIngots
        ? t.amberText
        : t.coralText
      : t.ink;

  const furnaceTop = t.dark ? '#1C244A' : '#FFF7EA';
  const furnaceBottom = t.dark ? '#131936' : '#F8E6CC';
  const rivetColor = t.dark ? 'rgba(255, 208, 140, 0.34)' : 'rgba(164, 90, 10, 0.28)';

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-furnace' : 'furnace-banner')}
      style={[
        styles.furnaceCard,
        compact ? styles.furnaceCardCompact : null,
        {
          backgroundColor: furnaceBottom,
          borderColor,
          borderBottomColor: lipColor,
        },
      ]}>
      {/* Subtle riveted brass clockwork backdrop */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg width="100%" height="100%" viewBox="0 0 320 120" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={furnaceGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={furnaceTop} />
              <Stop offset="100%" stopColor={furnaceBottom} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={320} height={120} fill={`url(#${furnaceGradId})`} />
          <Circle cx={14} cy={14} r={3} fill={rivetColor} />
          <Circle cx={306} cy={14} r={3} fill={rivetColor} />
          <Circle cx={14} cy={106} r={3} fill={rivetColor} />
          <Circle cx={306} cy={106} r={3} fill={rivetColor} />
          <Line
            x1={24}
            y1={14}
            x2={296}
            y2={14}
            stroke={rivetColor}
            strokeWidth={1}
            strokeDasharray="4 6"
          />
        </Svg>
      </View>

      <View style={styles.furnaceTopRow}>
        {/* Bold Target Readout */}
        <View style={styles.furnaceTargetBlock}>
          <Text
            style={[
              styles.furnaceEyebrow,
              { color: t.amberText, fontFamily: BrioFonts.semibold },
            ]}>
            TARGET
          </Text>
          <View style={styles.targetNumberRow}>
            <Flame
              size={compact ? 20 : 24}
              color={feedbackKind === 'cleared' ? t.mint : t.primary}
              strokeWidth={2.5}
            />
            <Text
              testID={targetTestID}
              style={[
                styles.furnaceTargetNumber,
                compact ? styles.furnaceTargetNumberCompact : null,
                { color: t.ink, fontFamily: BrioFonts.monoBold },
              ]}>
              {target}
            </Text>
          </View>
        </View>

        {/* Live Selected Sum Readout */}
        <View style={styles.furnaceGaugeBlock}>
          <Text
            style={[
              styles.furnaceEyebrow,
              { color: t.inkMuted, fontFamily: BrioFonts.semibold },
            ]}>
            FORGE SUM
          </Text>
          <Text
            testID={sumTestID}
            style={[
              styles.furnaceSumNumber,
              compact ? styles.furnaceSumNumberCompact : null,
              { color: sumTextColor, fontFamily: BrioFonts.monoBold },
            ]}>
            {formatIngotValue(selectedSum)} / {target}
          </Text>
        </View>

        {/* Tactile Clear Button (minHeight >= 44) */}
        <Pressable
          testID={clearTestID}
          accessibilityRole="button"
          accessibilityLabel="Clear selected ingots"
          accessibilityState={{ disabled: !canClear }}
          disabled={!canClear}
          onPress={onClear}
          style={({ pressed }) => [
            styles.clearButton,
            {
              backgroundColor: canClear ? t.surfaceAlt : t.disabledFill,
              borderColor: canClear ? t.border : t.disabledBorder,
              borderBottomColor: canClear ? t.cardLip : t.disabledBorder,
              transform: [{ translateY: pressed && canClear ? 2 : 0 }],
            },
          ]}>
          <RotateCcw
            size={15}
            color={canClear ? t.ink : t.disabledInk}
            strokeWidth={2.4}
          />
          <Text
            style={[
              styles.clearButtonText,
              {
                color: canClear ? t.ink : t.disabledInk,
                fontFamily: BrioFonts.semibold,
              },
            ]}>
            Clear
          </Text>
        </Pressable>
      </View>

      {/* Live Sum Fill Gauge */}
      <View style={[styles.gaugeTrack, { backgroundColor: t.track }]}>
        <View
          style={[
            styles.gaugeFill,
            {
              width: `${Math.round(gaugeRatio * 100)}%`,
              backgroundColor: gaugeFillColor,
            },
          ]}
        />
      </View>

      {/* Per-round Forge Heat Countdown Bar */}
      {timerProgress !== null ? (
        <View
          testID={timerTestID}
          style={[styles.timerTrack, { backgroundColor: t.track }]}>
          <View
            style={[
              styles.timerFill,
              {
                width: `${Math.round(timerProgress * 100)}%`,
                backgroundColor: timerUrgent ? t.coral : t.primary,
              },
            ]}
          />
        </View>
      ) : null}

      {/* Instant Cleared / Cooled Feedback Pill */}
      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'round-feedback')}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'cleared' ? t.mint : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.68)',
              },
            ]}>
            {feedbackKind === 'cleared' ? (
              <Check size={14} color="#FFFFFF" strokeWidth={3} />
            ) : (
              <X size={14} color="#FFFFFF" strokeWidth={3} />
            )}
            <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackKind === 'cleared' ? `+${pointsEarned ?? 0}` : 'COOLED'}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Sculpted Metallic Ingot Tile (`minHeight: 58`, 3D tactile bottom lip).
 */
function IngotTileButton({
  tile,
  tone,
  disabled,
  dense,
  onToggle,
  testID: tileTestID,
  t,
}: {
  tile: IngotTile;
  tone: IngotVisualTone;
  disabled: boolean;
  dense: boolean;
  onToggle: (index: number) => void;
  testID: string;
  t: BrioTheme;
}) {
  const isNegative = tile.value < 0;
  const display = formatIngotValue(tile.value);

  const palette = useMemo(() => {
    if (tone === 'cleared') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.4),
        lip: t.mintLip,
        text: t.mintOn,
        pip: '#FFFFFF',
      };
    }
    if (tone === 'solution-hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        text: t.mintText,
        pip: t.mint,
      };
    }
    if (tone === 'selected') {
      return isNegative
        ? {
            bg: t.sky,
            border: hexAlpha('#FFFFFF', 0.45),
            lip: t.skyLip,
            text: '#FFFFFF',
            pip: '#FFFFFF',
          }
        : {
            bg: t.domains.math.accent,
            border: hexAlpha('#FFFFFF', 0.45),
            lip: t.domains.math.lip,
            text: t.domains.math.onAccent,
            pip: '#FFFFFF',
          };
    }
    if (isNegative) {
      return {
        bg: t.skySoft,
        border: t.dark ? 'rgba(132, 238, 247, 0.36)' : '#9AD5DE',
        lip: t.dark ? '#072733' : '#64AEB9',
        text: t.skyText,
        pip: t.skyText,
      };
    }
    return {
      bg: t.dark ? '#1D2852' : '#FFFBF3',
      border: t.dark ? 'rgba(216, 186, 146, 0.32)' : '#DEC3A1',
      lip: t.dark ? '#0C122B' : '#BE9E76',
      text: t.ink,
      pip: t.dark ? 'rgba(255, 214, 152, 0.38)' : 'rgba(164, 90, 10, 0.32)',
    };
  }, [isNegative, t, tone]);

  return (
    <Pressable
      testID={tileTestID}
      accessibilityRole="button"
      accessibilityLabel={
        isNegative
          ? `Cooling ingot minus ${Math.abs(tile.value)}`
          : `Ingot ${tile.value}`
      }
      accessibilityState={{
        selected: tone === 'selected' || tone === 'cleared',
        disabled,
      }}
      disabled={disabled}
      onPress={() => onToggle(tile.index)}
      style={({ pressed }) => [
        styles.ingotFace,
        dense ? styles.ingotFaceDense : null,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderBottomColor: palette.lip,
          transform: [
            {
              translateY:
                pressed && !disabled ? 3 : tone === 'selected' ? 1 : 0,
            },
          ],
        },
      ]}>
      {/* Corner forged rivet / cooling glyph */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.ingotCornerRow, { pointerEvents: 'none' }]}>
        {isNegative ? (
          <Snowflake size={12} color={palette.pip} strokeWidth={2.4} />
        ) : (
          <View style={[styles.ingotRivet, { backgroundColor: palette.pip }]} />
        )}
        {tone === 'selected' || tone === 'cleared' ? (
          <Check size={13} color={palette.pip} strokeWidth={3} />
        ) : (
          <View style={[styles.ingotRivet, { backgroundColor: palette.pip }]} />
        )}
      </View>

      <Text
        style={[
          styles.ingotNumber,
          dense ? styles.ingotNumberDense : null,
          { color: palette.text, fontFamily: BrioFonts.monoBold },
        ]}>
        {display}
      </Text>
    </Pressable>
  );
}

/**
 * Interactive guided tutorial mounted inside `<TutorialFrame>`:
 * Small 2×2 ingot grid `[4, 7, 9, 11]` with target `15` -> tap `4` and `11`.
 */
function SumForgeTutorial({
  onComplete,
  onSkip,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  t: BrioTheme;
}) {
  const [selected, setSelected] = useState<readonly number[]>([]);
  const [solved, setSolved] = useState(false);

  const selectedSum = useMemo(
    () => sumSelectedIngots(TUTORIAL_TILES, selected),
    [selected],
  );

  const handleToggle = useCallback(
    (index: number) => {
      if (solved) return;
      const next = selected.includes(index)
        ? selected.filter((i) => i !== index)
        : [...selected, index];
      const nextSum = sumSelectedIngots(TUTORIAL_TILES, next);
      if (next.length >= 2 && nextSum === TUTORIAL_TARGET) {
        liveAudioHaptics.feedback('correct');
        setSelected(next);
        setSolved(true);
      } else {
        liveAudioHaptics.feedback('tap');
        setSelected(next);
      }
    },
    [selected, solved],
  );

  const handleClear = useCallback(() => {
    if (solved || selected.length === 0) return;
    liveAudioHaptics.feedback('tap');
    setSelected([]);
  }, [selected.length, solved]);

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (solved) {
      return {
        status: 'correct',
        message: '4 + 11 = 15! Any 2 or more ingots that match the target ignite the forge.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    if (selected.length >= 2 && selectedSum > TUTORIAL_TARGET) {
      return {
        status: 'wrong',
        message: `${selectedSum} is over ${TUTORIAL_TARGET} — tap an ingot to deselect it, then pick 4 and 11.`,
      };
    }
    return null;
  }, [onComplete, selected.length, selectedSum, solved]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        Tap 2 or more ingots that add up to {TUTORIAL_TARGET}.
      </Text>

      <ClockworkFurnaceBanner
        target={TUTORIAL_TARGET}
        selectedSum={selectedSum}
        selectedCount={selected.length}
        hasNegativeIngots={false}
        timerProgress={null}
        timerUrgent={false}
        feedbackKind={solved ? 'cleared' : null}
        pointsEarned={160}
        canClear={!solved && selected.length > 0}
        onClear={handleClear}
        gradientPrefix="tutorial-furnace"
        compact
        targetTestID={testId(GAME_ID, 'tutorial-target')}
        sumTestID={testId(GAME_ID, 'tutorial-sum')}
        clearTestID={testId(GAME_ID, 'tutorial-clear')}
        t={t}
      />

      <View style={styles.tutorialGrid}>
        {[0, 2].map((rowStart) => (
          <View key={rowStart} style={styles.ingotRow}>
            {TUTORIAL_TILES.slice(rowStart, rowStart + 2).map((tile) => {
              const isSelected = selected.includes(tile.index);
              const tone: IngotVisualTone = solved
                ? isSelected
                  ? 'cleared'
                  : 'idle'
                : isSelected
                  ? 'selected'
                  : 'idle';
              return (
                <IngotTileButton
                  key={tile.id}
                  tile={tile}
                  tone={tone}
                  disabled={solved}
                  dense={false}
                  onToggle={handleToggle}
                  testID={testId(GAME_ID, 'tutorial-ingot', String(tile.index))}
                  t={t}
                />
              );
            })}
          </View>
        ))}
      </View>
    </TutorialFrame>
  );
}

export default function SumForgeScreen(props: SumForgeScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    sumForgeReducer,
    undefined,
    createInitialSumForgeState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof sumForgeReducer>[1]) => {
    const current = stateRef.current;
    const next = sumForgeReducer(current, action);
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);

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

  const [gridScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: SumForgeRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      gridScale.setValue(1);
      return;
    }
    gridScale.setValue(0.95);
    const anim = Animated.spring(gridScale, {
      toValue: 1,
      stiffness: 400,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [gridScale, reducedMotion, state.phase, state.roundIndex]);

  useEffect(() => {
    if (
      state.phase !== 'feedback' ||
      state.lastFeedback?.kind !== 'timeout' ||
      reducedMotion
    ) {
      shakeX.setValue(0);
      return;
    }
    const anim = Animated.sequence([
      Animated.timing(shakeX, {
        toValue: -7,
        duration: 50,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 7,
        duration: 60,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -4,
        duration: 50,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 0,
        duration: 45,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, shakeX, state.lastFeedback?.kind, state.phase]);

  // First play opens the interactive tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Pause-safe per-round forge cooling timer.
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

  // Brief pause-safe feedback beat before forging the next ingot board.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'cleared' ? CLEARED_FEEDBACK_MS : TIMEOUT_FEEDBACK_MS;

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
          cols: state.config.cols,
          rows: state.config.rows,
          minSolutionSize: state.config.minSolutionSize,
          maxSolutionSize: state.config.maxSolutionSize,
          minValue: state.config.minValue,
          maxValue: state.config.maxValue,
          roundTimeMs: state.config.roundTimeMs,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          roundsCleared: state.stats.roundsCleared,
          timeoutCount: state.stats.timeoutCount,
          clearRate: finalSummary.clearRate,
          meanSolveMs: finalSummary.meanSolveMs,
          bestStreak: state.stats.bestStreak,
          totalIngotTaps: state.stats.totalIngotTaps,
          clearPresses: state.stats.clearPresses,
          negativeRoundsCleared: state.stats.negativeRoundsCleared,
          negativeRoundsTotal: state.stats.negativeRoundsTotal,
          adaptiveLevel: state.adaptiveLevel,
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
    state.adaptiveLevel,
    state.config,
    state.difficulty,
    state.forced,
    state.forcedNormalized,
    state.phase,
    state.seed,
    state.sessionId,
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

  const handleToggleIngot = useCallback(
    (tileIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({
        type: 'toggle-ingot',
        tileIndex,
        nowMs: clock.now(),
      });
      if (next === null) return;
      if (next.phase === 'feedback' && next.lastFeedback?.kind === 'cleared') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('tap');
      }
    },
    [applyAction, clock, session],
  );

  const handleClearSelection = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'playing' || current.paused) return;
    if (session.status() !== 'active') return;
    const next = applyAction({ type: 'clear-selection' });
    if (next !== null) {
      liveAudioHaptics.feedback('tap');
    }
  }, [applyAction, session]);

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

  const selectedSum = useMemo(
    () =>
      currentRound
        ? sumSelectedIngots(currentRound.tiles, state.selectedIndices)
        : 0,
    [currentRound, state.selectedIndices],
  );

  const liveMeanSolveMs = meanOf(state.stats.solveTimesMs);
  const timerProgress =
    currentRound && currentRound.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.timeLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.25;

  const gridRows = useMemo(() => {
    if (!currentRound) return [];
    const rows: IngotTile[][] = [];
    for (let r = 0; r < currentRound.rows; r += 1) {
      const start = r * currentRound.cols;
      rows.push(currentRound.tiles.slice(start, start + currentRound.cols));
    }
    return rows;
  }, [currentRound]);

  const toneForTile = useCallback(
    (tileIndex: number): IngotVisualTone => {
      const isSelected = state.selectedIndices.includes(tileIndex);
      if (state.phase === 'feedback' && state.lastFeedback) {
        if (state.lastFeedback.kind === 'cleared') {
          return isSelected ? 'cleared' : 'idle';
        }
        if (state.lastFeedback.solutionIndices.includes(tileIndex)) {
          return 'solution-hint';
        }
        return 'idle';
      }
      return isSelected ? 'selected' : 'idle';
    },
    [state.lastFeedback, state.phase, state.selectedIndices],
  );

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
        <SumForgeTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Mean solve time */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'streak-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor:
                    state.stats.streak >= 2 ? t.amberSoft : t.surfaceAlt,
                  borderColor:
                    state.stats.streak >= 2
                      ? hexAlpha(t.amber, 0.55)
                      : t.border,
                },
              ]}>
              <Flame
                size={15}
                color={state.stats.streak >= 2 ? t.amber : t.inkMuted}
                strokeWidth={2.5}
              />
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color:
                      state.stats.streak >= 2 ? t.amberText : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.stats.streak}
              </Text>
            </View>

            <View
              testID={testId(GAME_ID, 'mean-solve')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}>
              <Timer size={14} color={t.inkMuted} strokeWidth={2.3} />
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                {liveMeanSolveMs !== null
                  ? `${(liveMeanSolveMs / 1000).toFixed(1)}s`
                  : '—'}
              </Text>
            </View>
          </View>

          {/* Clockwork Furnace Target + Live Selected Sum + Timer + Clear */}
          <ClockworkFurnaceBanner
            target={currentRound.target}
            selectedSum={selectedSum}
            selectedCount={state.selectedIndices.length}
            hasNegativeIngots={currentRound.hasNegativeIngots}
            timerProgress={timerProgress}
            timerUrgent={timerUrgent}
            feedbackKind={state.lastFeedback?.kind ?? null}
            pointsEarned={state.lastFeedback?.pointsEarned}
            canClear={
              state.phase === 'playing' &&
              !state.paused &&
              state.selectedIndices.length > 0
            }
            onClear={handleClearSelection}
            gradientPrefix="play-furnace"
            targetTestID={testId(GAME_ID, 'target-value')}
            sumTestID={testId(GAME_ID, 'selected-sum')}
            clearTestID={testId(GAME_ID, 'clear')}
            timerTestID={testId(GAME_ID, 'round-timer-bar')}
            t={t}
          />

          {/* Sculpted 3×3 or 4×3 Clockwork Ingot Grid */}
          <Animated.View
            testID={testId(GAME_ID, 'ingot-grid')}
            style={[
              styles.ingotGrid,
              {
                transform: [{ scale: gridScale }, { translateX: shakeX }],
              },
            ]}>
            {gridRows.map((rowTiles, rowIdx) => (
              <View key={rowIdx} style={styles.ingotRow}>
                {rowTiles.map((tile) => (
                  <IngotTileButton
                    key={tile.id}
                    tile={tile}
                    tone={toneForTile(tile.index)}
                    disabled={state.phase !== 'playing' || state.paused}
                    dense={currentRound.cols === 4}
                    onToggle={handleToggleIngot}
                    testID={testId(GAME_ID, 'ingot', String(tile.index))}
                    t={t}
                  />
                ))}
              </View>
            ))}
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
            label="Forges cleared"
            value={`${state.stats.roundsCleared}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'result-cleared')}
          />
          <StatRow
            label="Timeouts"
            value={String(state.stats.timeoutCount)}
            testID={testId(GAME_ID, 'result-timeouts')}
          />
          <StatRow
            label="Mean solve"
            value={
              summary.meanSolveMs !== null
                ? `${(summary.meanSolveMs / 1000).toFixed(2)}s`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-solve')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'result-best-streak')}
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
    gap: 12,
  },
  telemetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  telemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  telemetryValue: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  furnaceCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  furnaceCardCompact: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 8,
  },
  furnaceTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  furnaceTargetBlock: {
    flex: 1,
    gap: 2,
  },
  furnaceGaugeBlock: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  furnaceEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  targetNumberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  furnaceTargetNumber: {
    fontSize: 32,
    lineHeight: 36,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  furnaceTargetNumberCompact: {
    fontSize: 26,
    lineHeight: 30,
  },
  furnaceSumNumber: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  furnaceSumNumberCompact: {
    fontSize: 17,
    lineHeight: 22,
  },
  clearButton: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 74,
    paddingHorizontal: 12,
    borderRadius: 13,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  clearButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  gaugeTrack: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  gaugeFill: {
    height: '100%',
    borderRadius: 999,
  },
  timerTrack: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    bottom: 10,
    right: 12,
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
  ingotGrid: {
    gap: 10,
  },
  tutorialGrid: {
    gap: 10,
  },
  ingotRow: {
    flexDirection: 'row',
    gap: 10,
  },
  ingotFace: {
    flex: 1,
    minHeight: 68,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 8,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  ingotFaceDense: {
    minHeight: 60,
    borderRadius: 14,
    paddingHorizontal: 4,
  },
  ingotCornerRow: {
    position: 'absolute',
    top: 7,
    left: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  ingotRivet: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  ingotNumber: {
    fontSize: 23,
    lineHeight: 28,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    paddingTop: 4,
  },
  ingotNumberDense: {
    fontSize: 20,
    lineHeight: 24,
  },
  tutorialPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
