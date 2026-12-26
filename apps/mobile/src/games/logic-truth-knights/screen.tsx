/**
 * Oracle Gate (`logic-truth-knights`) — Knights & Knaves propositional logic screen.
 *
 * Presents 2 or 3 temple Astrolabe Keepers with custom geometric SVG medallions
 * and structured propositional statements verified by an exhaustive 2^N truth-table
 * solver. During feedback, each keeper reveals their TRUTH / TRICKSTER badge so the
 * player immediately sees why the unique assignment holds.
 */
import {
  Check,
  Flame,
  Scale,
  ShieldCheck,
  Sparkles,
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
  G,
  Line,
  LinearGradient,
  Path,
  Polygon,
  Stop,
} from 'react-native-svg';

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
  buildTutorialRound,
  computeSessionSummary,
  createInitialOracleGateState,
  meanOf,
  oracleGateReducer,
  type AnswerOption,
  type KeeperEmblem,
  type KeeperProfile,
  type KeeperStatement,
  type OracleRound,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 100;
export const CORRECT_FEEDBACK_MS = 900;
export const MISS_FEEDBACK_MS = 1400;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface OracleGateScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

function EmblemGlyph({ emblem, stroke }: { emblem: KeeperEmblem; stroke: string }) {
  switch (emblem) {
    case 'sunburst':
      return (
        <G>
          <Circle cx={22} cy={22} r={5.5} fill={stroke} />
          <Line x1={22} y1={9} x2={22} y2={13.5} stroke={stroke} strokeWidth={2} strokeLinecap="round" />
          <Line x1={22} y1={30.5} x2={22} y2={35} stroke={stroke} strokeWidth={2} strokeLinecap="round" />
          <Line x1={9} y1={22} x2={13.5} y2={22} stroke={stroke} strokeWidth={2} strokeLinecap="round" />
          <Line x1={30.5} y1={22} x2={35} y2={22} stroke={stroke} strokeWidth={2} strokeLinecap="round" />
          <Line x1={13} y1={13} x2={16} y2={16} stroke={stroke} strokeWidth={1.8} strokeLinecap="round" />
          <Line x1={28} y1={28} x2={31} y2={31} stroke={stroke} strokeWidth={1.8} strokeLinecap="round" />
          <Line x1={31} y1={13} x2={28} y2={16} stroke={stroke} strokeWidth={1.8} strokeLinecap="round" />
          <Line x1={16} y1={28} x2={13} y2={31} stroke={stroke} strokeWidth={1.8} strokeLinecap="round" />
        </G>
      );
    case 'diamond':
      return (
        <G>
          <Polygon
            points="22,9.5 34.5,22 22,34.5 9.5,22"
            fill="none"
            stroke={stroke}
            strokeWidth={2.2}
            strokeLinejoin="round"
          />
          <Polygon points="22,15 29,22 22,29 15,22" fill={stroke} opacity={0.85} />
        </G>
      );
    case 'crescent':
      return (
        <G>
          <Path
            d="M 26.5 11.5 A 11 11 0 1 0 26.5 32.5 A 8.4 8.4 0 1 1 26.5 11.5 Z"
            fill={stroke}
          />
          <Circle cx={29} cy={17} r={2} fill={stroke} opacity={0.8} />
        </G>
      );
    case 'hexagon':
      return (
        <G>
          <Polygon
            points="22,9.5 32.8,15.8 32.8,28.2 22,34.5 11.2,28.2 11.2,15.8"
            fill="none"
            stroke={stroke}
            strokeWidth={2.2}
            strokeLinejoin="round"
          />
          <Circle cx={22} cy={22} r={4.2} fill={stroke} />
        </G>
      );
    case 'rings':
      return (
        <G>
          <Circle cx={22} cy={22} r={10.5} fill="none" stroke={stroke} strokeWidth={2} />
          <Circle cx={22} cy={22} r={5.5} fill="none" stroke={stroke} strokeWidth={1.8} />
          <Circle cx={22} cy={22} r={2.2} fill={stroke} />
          <Line x1={11.5} y1={22} x2={32.5} y2={22} stroke={stroke} strokeWidth={1.4} opacity={0.7} />
        </G>
      );
    case 'compass':
      return (
        <G>
          <Polygon
            points="22,9 25.2,18.8 35,22 25.2,25.2 22,35 18.8,25.2 9,22 18.8,18.8"
            fill={stroke}
          />
          <Circle cx={22} cy={22} r={2.8} fill="#FFFFFF" opacity={0.9} />
        </G>
      );
    case 'triad':
      return (
        <G>
          <Polygon
            points="22,10 33.5,30 10.5,30"
            fill="none"
            stroke={stroke}
            strokeWidth={2.2}
            strokeLinejoin="round"
          />
          <Circle cx={22} cy={23.5} r={3.5} fill={stroke} />
        </G>
      );
    case 'star':
      return (
        <G>
          <Polygon
            points="22,9.5 25.4,17.3 33.8,18.1 27.4,23.6 29.3,31.9 22,27.5 14.7,31.9 16.6,23.6 10.2,18.1 18.6,17.3"
            fill={stroke}
          />
        </G>
      );
  }
}

/**
 * Distinct geometric Astrolabe Keeper medallion avatar rendered in SVG.
 */
function KeeperMedallion({
  keeper,
  gradientPrefix,
  size = 42,
}: {
  keeper: KeeperProfile;
  gradientPrefix: string;
  size?: number;
}) {
  const gradId = `${gradientPrefix}-${keeper.id}`;
  return (
    <View style={[styles.medallionWrap, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox="0 0 44 44">
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor={keeper.accent} />
            <Stop offset="100%" stopColor={keeper.rim} />
          </LinearGradient>
        </Defs>
        <Circle cx={22} cy={22} r={20} fill={`url(#${gradId})`} stroke={keeper.tint} strokeWidth={2} />
        <Circle cx={22} cy={22} r={16.5} fill="none" stroke={keeper.tint} strokeWidth={0.9} opacity={0.55} />
        <EmblemGlyph emblem={keeper.emblem} stroke={keeper.tint} />
      </Svg>
    </View>
  );
}

/**
 * Individual keeper card displaying their medallion, name, quoted statement,
 * and revealed TRUTH / TRICKSTER badge during feedback.
 */
function KeeperStatementCard({
  keeper,
  statement,
  revealedTruth,
  gradientPrefix,
  compact = false,
  testIdPrefix,
  t,
}: {
  keeper: KeeperProfile;
  statement: KeeperStatement;
  revealedTruth: boolean | null;
  gradientPrefix: string;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const borderColor =
    revealedTruth === true
      ? t.mint
      : revealedTruth === false
        ? t.coral
        : t.dark
          ? hexAlpha(keeper.tint, 0.24)
          : t.border;

  const lipColor =
    revealedTruth === true
      ? t.mintLip
      : revealedTruth === false
        ? t.coralLip
        : t.cardLip;

  const cardBg =
    revealedTruth === true
      ? t.dark
        ? hexAlpha(t.mint, 0.14)
        : t.mintSoft
      : revealedTruth === false
        ? t.dark
          ? hexAlpha(t.coral, 0.14)
          : t.coralSoft
        : t.surface;

  return (
    <View
      testID={testId(GAME_ID, testIdPrefix, keeper.id)}
      style={[
        styles.keeperCard,
        compact ? styles.keeperCardCompact : null,
        {
          backgroundColor: cardBg,
          borderColor,
          borderBottomColor: lipColor,
        },
      ]}>
      <KeeperMedallion
        keeper={keeper}
        gradientPrefix={gradientPrefix}
        size={compact ? 36 : 42}
      />

      <View style={styles.keeperBody}>
        <View style={styles.keeperHeaderRow}>
          <Text
            style={[
              styles.keeperName,
              {
                color: t.dark ? keeper.tint : keeper.rim,
                fontFamily: BrioFonts.display,
              },
            ]}>
            {keeper.name}
          </Text>

          {revealedTruth !== null ? (
            <View
              testID={testId(GAME_ID, `${testIdPrefix}-reveal`, keeper.id)}
              style={[
                styles.revealBadge,
                {
                  backgroundColor: revealedTruth ? t.mint : t.coral,
                },
              ]}>
              {revealedTruth ? (
                <ShieldCheck size={12} color="#FFFFFF" strokeWidth={2.8} />
              ) : (
                <X size={12} color="#FFFFFF" strokeWidth={3} />
              )}
              <Text style={[styles.revealBadgeText, { fontFamily: BrioFonts.monoBold }]}>
                {revealedTruth ? 'TRUTH' : 'TRICKSTER'}
              </Text>
            </View>
          ) : null}
        </View>

        <Text
          style={[
            styles.statementText,
            compact ? styles.statementTextCompact : null,
            { color: t.ink, fontFamily: BrioFonts.semibold },
          ]}>
          &ldquo;{statement.text}&rdquo;
        </Text>
      </View>
    </View>
  );
}

type OptionTone = 'idle' | 'correct' | 'wrong' | 'hint';

function AnswerOptionButton({
  option,
  onSelect,
  disabled,
  tone,
  buttonTestID,
  t,
}: {
  option: AnswerOption;
  onSelect: (mask: number) => void;
  disabled: boolean;
  tone: OptionTone;
  buttonTestID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.mintLip,
        text: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.coralLip,
        text: t.coralOn,
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        text: t.mintText,
      };
    }
    return {
      bg: t.dark ? '#1B254A' : '#FFFDF8',
      border: t.dark ? 'rgba(180, 206, 255, 0.28)' : t.border,
      lip: t.dark ? '#0B1128' : t.cardLip,
      text: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={option.accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        Animated.spring(pressY, {
          toValue: 2.5,
          stiffness: 520,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={() => {
        if (disabled) return;
        onSelect(option.mask);
      }}
      style={styles.optionTouchWrap}>
      <Animated.View
        style={[
          styles.optionCard,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <Text
          numberOfLines={2}
          style={[
            styles.optionLabel,
            { color: palette.text, fontFamily: BrioFonts.display },
          ]}>
          {option.label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function AnswerOptionGrid({
  options,
  onSelect,
  disabled,
  chosenMask,
  correctMask,
  feedbackKind,
  testIdPrefix,
  t,
}: {
  options: readonly AnswerOption[];
  onSelect: (mask: number) => void;
  disabled: boolean;
  chosenMask: number | null;
  correctMask: number | null;
  feedbackKind: RoundFeedbackKind | null;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (mask: number): OptionTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return mask === chosenMask ? 'correct' : 'idle';
    }
    if (mask === chosenMask) return 'wrong';
    if (mask === correctMask) return 'hint';
    return 'idle';
  };

  const topRow = options.slice(0, 2);
  const bottomRow = options.slice(2, 4);

  return (
    <View style={styles.optionsGrid} testID={testId(GAME_ID, `${testIdPrefix}-grid`)}>
      <View style={styles.optionsRow}>
        {topRow.map((option) => (
          <AnswerOptionButton
            key={option.id}
            option={option}
            onSelect={onSelect}
            disabled={disabled}
            tone={toneFor(option.mask)}
            buttonTestID={testId(GAME_ID, testIdPrefix, option.id)}
            t={t}
          />
        ))}
      </View>
      <View style={styles.optionsRow}>
        {bottomRow.map((option) => (
          <AnswerOptionButton
            key={option.id}
            option={option}
            onSelect={onSelect}
            disabled={disabled}
            tone={toneFor(option.mask)}
            buttonTestID={testId(GAME_ID, testIdPrefix, option.id)}
            t={t}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`.
 */
function OracleGateTutorial({
  onComplete,
  onSkip,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  t: BrioTheme;
}) {
  const [step, setStep] = useState<0 | 1>(0);
  const [attempt, setAttempt] = useState<{
    mask: number;
    correct: boolean;
  } | null>(null);

  const demoRound = useMemo(() => buildTutorialRound(step), [step]);

  const handleSelect = useCallback(
    (mask: number) => {
      if (attempt?.correct) return;
      const correct = mask === demoRound.correctMask;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ mask, correct });
    },
    [attempt?.correct, demoRound.correctMask],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message:
            'Exact! A Truth-Teller could never call both keepers Tricksters, so Bram lies and Ada speaks the truth.',
          actionLabel: 'Next Puzzle',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message:
          'Check Bram: no Truth-Teller can claim "Both of us are Tricksters." So Bram is a Trickster — tap Only Ada.',
      };
    }

    if (attempt.correct) {
      return {
        status: 'correct',
        message:
          'Sharp deduction! If Cora spoke truth, Dax would be a Trickster and could not call Cora a Truth-Teller. Both lie!',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message:
        'Test Cora as Truth-Teller: then Dax would be a Trickster, contradicting Dax calling Cora a Truth-Teller. Tap Neither.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <View
        testID={testId(GAME_ID, 'tutorial-rule-banner')}
        style={[
          styles.ruleBanner,
          {
            backgroundColor: t.domains.logic.soft,
            borderColor: t.domains.logic.softBorder,
          },
        ]}>
        <Scale size={14} color={t.domains.logic.accent} strokeWidth={2.4} />
        <Text
          style={[
            styles.ruleBannerText,
            { color: t.domains.logic.softText, fontFamily: BrioFonts.semibold },
          ]}>
          Truth-Tellers always tell the truth · Tricksters always lie.
        </Text>
      </View>

      <View style={styles.statementsStack}>
        {demoRound.keepers.map((keeper, idx) => (
          <KeeperStatementCard
            key={keeper.id}
            keeper={keeper}
            statement={demoRound.statements[idx]}
            revealedTruth={attempt?.correct ? demoRound.solution[idx] : null}
            gradientPrefix={`tutorial-step-${step}`}
            compact
            testIdPrefix="tutorial-keeper"
            t={t}
          />
        ))}
      </View>

      <Text
        style={[
          styles.questionPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        Who tells the truth?
      </Text>

      <AnswerOptionGrid
        options={demoRound.options}
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenMask={attempt?.mask ?? null}
        correctMask={attempt ? demoRound.correctMask : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        testIdPrefix="tutorial-option"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function OracleGateScreen(props: OracleGateScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    oracleGateReducer,
    undefined,
    createInitialOracleGateState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof oracleGateReducer>[1]) => {
    const current = stateRef.current;
    const next = oracleGateReducer(current, action);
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

  const [stageOpacity] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: OracleRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageOpacity.setValue(1);
      return;
    }
    stageOpacity.setValue(0.84);
    const anim = Animated.timing(stageOpacity, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.quad),
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, stageOpacity, state.phase, state.roundIndex]);

  useEffect(() => {
    if (
      state.phase !== 'feedback' ||
      !state.lastFeedback ||
      state.lastFeedback.kind === 'correct' ||
      reducedMotion
    ) {
      shakeX.setValue(0);
      return;
    }
    const anim = Animated.sequence([
      Animated.timing(shakeX, {
        toValue: -6,
        duration: 45,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 6,
        duration: 60,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -3,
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
  }, [reducedMotion, shakeX, state.lastFeedback, state.phase]);

  // First play opens the interactive tutorial automatically.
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

  const feedbackDurationMs =
    state.lastFeedback?.kind === 'correct' ? CORRECT_FEEDBACK_MS : MISS_FEEDBACK_MS;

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
          roundTimeMs: state.config.roundTimeMs,
          minTier: state.config.minTier,
          maxTier: state.config.maxTier,
          settledAdaptiveLevel: state.staircase.level,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          correctCount: state.stats.correctCount,
          wrongCount: state.stats.wrongCount,
          timeoutCount: state.stats.timeoutCount,
          accuracy: finalSummary.accuracy,
          twoKeeperCorrect: state.stats.twoKeeperCorrect,
          twoKeeperTotal: state.stats.twoKeeperTotal,
          threeKeeperCorrect: state.stats.threeKeeperCorrect,
          threeKeeperTotal: state.stats.threeKeeperTotal,
          threeKeeperAccuracy: finalSummary.threeKeeperAccuracy,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          settledAdaptiveLevel: state.staircase.level,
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

  const handleSelectOption = useCallback(
    (mask: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', mask, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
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

  const liveMeanRt = meanOf(state.stats.reactionTimesMs);
  const timerProgress =
    currentRound && currentRound.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.timeLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.25;
  const revealTruths = state.phase === 'feedback';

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
        <OracleGateTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Tier / Feedback + Mean RT */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'streak-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: state.stats.streak >= 2 ? t.amberSoft : t.surfaceAlt,
                  borderColor:
                    state.stats.streak >= 2 ? hexAlpha(t.amber, 0.55) : t.border,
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
                    color: state.stats.streak >= 2 ? t.amberText : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.stats.streak}
              </Text>
            </View>

            {state.lastFeedback ? (
              <View
                testID={testId(GAME_ID, 'round-feedback')}
                style={[
                  styles.feedbackPill,
                  {
                    backgroundColor:
                      state.lastFeedback.kind === 'correct' ? t.mint : t.coral,
                  },
                ]}>
                {state.lastFeedback.kind === 'correct' ? (
                  <Check size={13} color="#FFFFFF" strokeWidth={3} />
                ) : (
                  <X size={13} color="#FFFFFF" strokeWidth={3} />
                )}
                <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
                  {state.lastFeedback.kind === 'correct'
                    ? `+${state.lastFeedback.pointsEarned}`
                    : state.lastFeedback.kind === 'timeout'
                      ? "TIME'S UP"
                      : 'MISS'}
                </Text>
              </View>
            ) : (
              <View
                testID={testId(GAME_ID, 'keeper-count-pill')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.domains.logic.soft,
                    borderColor: t.domains.logic.softBorder,
                  },
                ]}>
                <Sparkles size={13} color={t.domains.logic.accent} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.domains.logic.softText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {currentRound.keepers.length} Keepers
                </Text>
              </View>
            )}

            <View
              testID={testId(GAME_ID, 'mean-rt')}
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
                {liveMeanRt !== null ? `${(liveMeanRt / 1000).toFixed(1)}s` : '—'}
              </Text>
            </View>
          </View>

          {/* Per-round countdown bar */}
          <View
            testID={testId(GAME_ID, 'round-timer-bar')}
            style={[styles.timerTrack, { backgroundColor: t.track }]}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${Math.round(timerProgress * 100)}%`,
                  backgroundColor: timerUrgent ? t.coral : t.domains.logic.accent,
                },
              ]}
            />
          </View>

          {/* Crisp constant rule banner */}
          <View
            testID={testId(GAME_ID, 'rule-banner')}
            style={[
              styles.ruleBanner,
              {
                backgroundColor: t.domains.logic.soft,
                borderColor: t.domains.logic.softBorder,
              },
            ]}>
            <Scale size={14} color={t.domains.logic.accent} strokeWidth={2.4} />
            <Text
              style={[
                styles.ruleBannerText,
                { color: t.domains.logic.softText, fontFamily: BrioFonts.semibold },
              ]}>
              Truth-Tellers always tell the truth · Tricksters always lie.
            </Text>
          </View>

          {/* Astrolabe Keeper Statements */}
          <Animated.View
            testID={testId(GAME_ID, 'statements-stage')}
            style={[
              styles.statementsStack,
              {
                opacity: stageOpacity,
                transform: [{ translateX: shakeX }],
              },
            ]}>
            {currentRound.keepers.map((keeper, idx) => (
              <KeeperStatementCard
                key={`${state.roundIndex}-${keeper.id}`}
                keeper={keeper}
                statement={currentRound.statements[idx]}
                revealedTruth={revealTruths ? currentRound.solution[idx] : null}
                gradientPrefix={`play-r${state.roundIndex}`}
                testIdPrefix="keeper"
                t={t}
              />
            ))}
          </Animated.View>

          {/* Deduction prompt + 4 mutually exclusive answer options */}
          <View style={styles.questionSection}>
            <Text
              testID={testId(GAME_ID, 'question-prompt')}
              style={[
                styles.questionPrompt,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              Who tells the truth?
            </Text>

            <AnswerOptionGrid
              options={currentRound.options}
              onSelect={handleSelectOption}
              disabled={state.phase !== 'playing' || state.paused}
              chosenMask={state.lastFeedback?.chosenMask ?? null}
              correctMask={state.lastFeedback?.correctMask ?? null}
              feedbackKind={state.lastFeedback?.kind ?? null}
              testIdPrefix="option"
              t={t}
            />
          </View>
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
            label="Accuracy"
            value={`${Math.round(summary.accuracy * 100)}% (${state.stats.correctCount}/${state.stats.roundsPlayed})`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Mean deduction time"
            value={
              summary.meanReactionMs !== null
                ? `${(summary.meanReactionMs / 1000).toFixed(1)} s`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.threeKeeperAccuracy !== null ? (
            <StatRow
              label="3-keeper accuracy"
              value={`${Math.round(summary.threeKeeperAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-three-keeper')}
            />
          ) : null}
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
    gap: 10,
  },
  telemetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  telemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  telemetryValue: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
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
  ruleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  ruleBannerText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'center',
  },
  statementsStack: {
    gap: 8,
  },
  keeperCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
  },
  keeperCardCompact: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 14,
  },
  medallionWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  keeperBody: {
    flex: 1,
    gap: 3,
  },
  keeperHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  keeperName: {
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  revealBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  revealBadgeText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  statementText: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '600',
  },
  statementTextCompact: {
    fontSize: 13.5,
    lineHeight: 18.5,
  },
  questionSection: {
    gap: 8,
    paddingTop: 2,
  },
  questionPrompt: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  optionsGrid: {
    gap: 8,
  },
  optionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  optionTouchWrap: {
    flex: 1,
    minHeight: 54,
  },
  optionCard: {
    flex: 1,
    minHeight: 54,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 15,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionLabel: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
});
