/**
 * Logic Gate (`logic-syllogism-check`) — categorical syllogism validity screen.
 *
 * Presents two Astrolabe premises and a candidate conclusion over neutral Brio
 * term triples, verified by an exhaustive 255-mask Venn set-theoretic solver.
 * Players judge VALID vs NOT GUARANTEED via two wide tactile 3D paddles
 * (`minHeight: 64`, `onPressIn` with double-fire guard).
 */
import {
  Check,
  Flame,
  ShieldAlert,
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
import Svg, { Circle, G, Line } from 'react-native-svg';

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
  createInitialLogicGateState,
  getSyllogismAdaptiveLevel,
  logicGateReducer,
  meanOf,
  type Quantifier,
  type RenderedProposition,
  type RoundFeedbackKind,
  type SyllogismRound,
  type TermIndex,
  type ValidityJudgment,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 100;
export const CORRECT_FEEDBACK_MS = 950;
export const MISS_FEEDBACK_MS = 1600;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface LogicGateScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

const TERM_ACCENT_LIGHT: readonly [string, string, string] = ['#2B5EC7', '#7A3EC9', '#0B7B85'];
const TERM_ACCENT_DARK: readonly [string, string, string] = ['#8BB4FF', '#CFA8FF', '#73E4EE'];

function termColor(termIndex: TermIndex, dark: boolean): string {
  return dark ? TERM_ACCENT_DARK[termIndex] : TERM_ACCENT_LIGHT[termIndex];
}

function quantifierBadgeLabel(q: Quantifier): string {
  switch (q) {
    case 'ALL':
      return 'ALL';
    case 'NO':
      return 'NO';
    case 'SOME':
      return 'SOME';
    case 'SOME_NOT':
      return 'SOME NOT';
  }
}

function quantifierColors(
  q: Quantifier,
  t: BrioTheme,
): { bg: string; fg: string; border: string } {
  switch (q) {
    case 'ALL':
      return {
        bg: t.domains.logic.soft,
        fg: t.domains.logic.softText,
        border: t.domains.logic.softBorder,
      };
    case 'NO':
      return {
        bg: t.coralSoft,
        fg: t.coralText,
        border: hexAlpha(t.coral, 0.45),
      };
    case 'SOME':
      return {
        bg: t.mintSoft,
        fg: t.mintText,
        border: hexAlpha(t.mint, 0.45),
      };
    case 'SOME_NOT':
      return {
        bg: t.amberSoft,
        fg: t.amberText,
        border: hexAlpha(t.amber, 0.5),
      };
  }
}

/**
 * Compact 3-circle Venn SVG glyph rendered beside the deduction badge.
 */
function VennGateGlyph({
  valid,
  t,
}: {
  valid: boolean | null;
  t: BrioTheme;
}) {
  const strokeA = termColor(0, t.dark);
  const strokeB = termColor(1, t.dark);
  const strokeC = termColor(2, t.dark);
  const centerFill =
    valid === true ? t.mint : valid === false ? t.coral : t.domains.logic.accent;

  return (
    <Svg width={36} height={28} viewBox="0 0 36 28">
      <G opacity={0.9}>
        <Circle cx={13} cy={15} r={8.5} fill={hexAlpha(strokeA, 0.14)} stroke={strokeA} strokeWidth={1.6} />
        <Circle cx={23} cy={15} r={8.5} fill={hexAlpha(strokeC, 0.14)} stroke={strokeC} strokeWidth={1.6} />
        <Circle cx={18} cy={10} r={8.5} fill={hexAlpha(strokeB, 0.14)} stroke={strokeB} strokeWidth={1.6} />
        <Circle cx={18} cy={13.5} r={2.4} fill={centerFill} />
        <Line x1={4} y1={25.5} x2={32} y2={25.5} stroke={hexAlpha(t.inkMuted, 0.35)} strokeWidth={1} />
      </G>
    </Svg>
  );
}

/**
 * Styled categorical proposition sentence with colored term highlights so
 * players can visually track the shared middle term at a glance.
 */
function PropositionSentence({
  rendered,
  compact = false,
  t,
}: {
  rendered: RenderedProposition;
  compact?: boolean;
  t: BrioTheme;
}) {
  const { quantifier, subject, predicate } = rendered.proposition;
  const subjColor = termColor(subject, t.dark);
  const predColor = termColor(predicate, t.dark);

  const prefix = quantifier === 'ALL' ? 'All ' : quantifier === 'NO' ? 'No ' : 'Some ';
  const connector = quantifier === 'SOME_NOT' ? ' are not ' : ' are ';

  return (
    <Text
      style={[
        styles.propositionText,
        compact ? styles.propositionTextCompact : null,
        { color: t.ink, fontFamily: BrioFonts.semibold },
      ]}>
      <Text style={{ fontFamily: BrioFonts.display }}>{prefix}</Text>
      <Text style={{ color: subjColor, fontFamily: BrioFonts.display }}>
        {rendered.subjectLabel}
      </Text>
      <Text>{connector}</Text>
      <Text style={{ color: predColor, fontFamily: BrioFonts.display }}>
        {rendered.predicateLabel}
      </Text>
      <Text>.</Text>
    </Text>
  );
}

/**
 * Single premise card inside the Astrolabe syllogism stage.
 */
function PremiseCard({
  index,
  rendered,
  compact = false,
  cardTestID,
  t,
}: {
  index: 1 | 2;
  rendered: RenderedProposition;
  compact?: boolean;
  cardTestID: string;
  t: BrioTheme;
}) {
  const qStyle = quantifierColors(rendered.proposition.quantifier, t);

  return (
    <View
      testID={cardTestID}
      style={[
        styles.premiseCard,
        compact ? styles.premiseCardCompact : null,
        {
          backgroundColor: t.surface,
          borderColor: t.border,
          borderBottomColor: t.cardLip,
        },
      ]}>
      <View style={styles.cardHeaderRow}>
        <Text
          style={[
            styles.cardTag,
            { color: t.inkMuted, fontFamily: BrioFonts.monoBold },
          ]}>
          PREMISE {index}
        </Text>
        <View
          style={[
            styles.quantifierPill,
            { backgroundColor: qStyle.bg, borderColor: qStyle.border },
          ]}>
          <Text
            style={[
              styles.quantifierText,
              { color: qStyle.fg, fontFamily: BrioFonts.monoBold },
            ]}>
            {quantifierBadgeLabel(rendered.proposition.quantifier)}
          </Text>
        </View>
      </View>

      <PropositionSentence rendered={rendered} compact={compact} t={t} />
    </View>
  );
}

/**
 * Candidate conclusion card beneath the Astrolabe deduction bar (`∴`).
 */
function ConclusionCard({
  round,
  revealed,
  compact = false,
  cardTestID,
  t,
}: {
  round: SyllogismRound;
  revealed: boolean;
  compact?: boolean;
  cardTestID: string;
  t: BrioTheme;
}) {
  const borderColor = revealed
    ? round.isValid
      ? t.mint
      : t.coral
    : t.domains.logic.accent;
  const lipColor = revealed
    ? round.isValid
      ? t.mintLip
      : t.coralLip
    : t.domains.logic.lip;
  const bgColor = revealed
    ? round.isValid
      ? t.dark
        ? hexAlpha(t.mint, 0.14)
        : t.mintSoft
      : t.dark
        ? hexAlpha(t.coral, 0.14)
        : t.coralSoft
    : t.dark
      ? '#162044'
      : '#FAF7FF';

  return (
    <View
      testID={cardTestID}
      style={[
        styles.conclusionCard,
        compact ? styles.conclusionCardCompact : null,
        {
          backgroundColor: bgColor,
          borderColor,
          borderBottomColor: lipColor,
        },
      ]}>
      <View style={styles.cardHeaderRow}>
        <View style={styles.conclusionTagRow}>
          <Text
            style={[
              styles.thereforeGlyph,
              { color: borderColor, fontFamily: BrioFonts.monoBold },
            ]}>
            ∴
          </Text>
          <Text
            style={[
              styles.cardTag,
              {
                color: revealed
                  ? round.isValid
                    ? t.mintText
                    : t.coralText
                  : t.domains.logic.softText,
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            CONCLUSION
          </Text>
        </View>

        {revealed ? (
          <View
            testID={testId(GAME_ID, 'verdict-badge')}
            style={[
              styles.verdictBadge,
              { backgroundColor: round.isValid ? t.mint : t.coral },
            ]}>
            {round.isValid ? (
              <ShieldCheck size={12} color="#FFFFFF" strokeWidth={2.8} />
            ) : (
              <ShieldAlert size={12} color="#FFFFFF" strokeWidth={2.8} />
            )}
            <Text style={[styles.verdictBadgeText, { fontFamily: BrioFonts.monoBold }]}>
              {round.isValid ? 'VALID' : 'NOT GUARANTEED'}
            </Text>
          </View>
        ) : (
          <VennGateGlyph valid={null} t={t} />
        )}
      </View>

      <PropositionSentence rendered={round.conclusion} compact={compact} t={t} />

      {revealed ? (
        <View
          testID={testId(GAME_ID, 'reason-box')}
          style={[
            styles.reasonBox,
            {
              backgroundColor: t.dark
                ? 'rgba(10, 16, 36, 0.62)'
                : 'rgba(255, 255, 255, 0.86)',
              borderColor: hexAlpha(borderColor, 0.35),
            },
          ]}>
          <VennGateGlyph valid={round.isValid} t={t} />
          <Text
            style={[
              styles.reasonText,
              { color: t.inkSecondary, fontFamily: BrioFonts.semibold },
            ]}>
            {round.explanation}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

type PaddleTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Wide tactile 3D judgment paddle (`minHeight: 64`) with instant `onPressIn`
 * and a double-fire guard so touch responses never double-dispatch.
 */
function JudgmentPaddle({
  choice,
  onSelect,
  disabled,
  tone = 'idle',
  buttonTestID,
  t,
}: {
  choice: ValidityJudgment;
  onSelect: (choice: ValidityJudgment) => void;
  disabled: boolean;
  tone?: PaddleTone;
  buttonTestID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  const isValidPaddle = choice === 'valid';
  const label = isValidPaddle ? 'VALID' : 'NOT GUARANTEED';
  const a11yLabel = isValidPaddle
    ? 'Valid — conclusion is logically guaranteed'
    : 'Not guaranteed — conclusion does not necessarily follow';

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.38),
        lip: t.mintLip,
        fg: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.38),
        lip: t.coralLip,
        fg: t.coralOn,
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        fg: t.mintText,
      };
    }
    if (isValidPaddle) {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.28),
        lip: t.mintLip,
        fg: t.mintOn,
      };
    }
    return {
      bg: t.domains.logic.accent,
      border: hexAlpha('#FFFFFF', 0.28),
      lip: t.domains.logic.lip,
      fg: t.domains.logic.onAccent,
    };
  }, [isValidPaddle, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        handledPressInRef.current = true;
        Animated.spring(pressY, {
          toValue: 3.5,
          stiffness: 580,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
        onSelect(choice);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onSelect(choice);
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 440,
          damping: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.paddleTouchWrap}>
      <Animated.View
        style={[
          styles.paddleFace,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        {isValidPaddle ? (
          <Check size={20} color={palette.fg} strokeWidth={3} />
        ) : (
          <X size={20} color={palette.fg} strokeWidth={3} />
        )}
        <Text
          numberOfLines={2}
          style={[
            styles.paddleLabel,
            { color: palette.fg, fontFamily: BrioFonts.display },
          ]}>
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function JudgmentPaddleRow({
  onSelect,
  disabled,
  chosen,
  expected,
  feedbackKind,
  testIdPrefix,
  t,
}: {
  onSelect: (choice: ValidityJudgment) => void;
  disabled: boolean;
  chosen: ValidityJudgment | null;
  expected: ValidityJudgment | null;
  feedbackKind: RoundFeedbackKind | null;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (choice: ValidityJudgment): PaddleTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return choice === chosen ? 'correct' : 'idle';
    }
    if (choice === chosen) return 'wrong';
    if (choice === expected) return 'hint';
    return 'idle';
  };

  return (
    <View style={styles.paddleRow} testID={testId(GAME_ID, `${testIdPrefix}-row`)}>
      <JudgmentPaddle
        choice="valid"
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor('valid')}
        buttonTestID={testId(GAME_ID, testIdPrefix, 'valid')}
        t={t}
      />
      <JudgmentPaddle
        choice="invalid"
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor('invalid')}
        buttonTestID={testId(GAME_ID, testIdPrefix, 'invalid')}
        t={t}
      />
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 * - Step 0: Valid Barbara syllogism -> VALID
 * - Step 1: Invalid Undistributed Middle syllogism -> NOT GUARANTEED
 */
function LogicGateTutorial({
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
    choice: ValidityJudgment;
    correct: boolean;
  } | null>(null);

  const demoRound = useMemo(() => buildTutorialRound(step), [step]);

  const handleSelect = useCallback(
    (choice: ValidityJudgment) => {
      if (attempt?.correct) return;
      const correct = choice === demoRound.correctChoice;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ choice, correct });
    },
    [attempt?.correct, demoRound.correctChoice],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message:
            'Guaranteed! Every Amber Lantern sits inside Brass Bells, and every Brass Bell sits inside Tall Relics.',
          actionLabel: 'Next Example',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message:
          'Follow the chain: all Amber Lanterns are inside Brass Bells, which are all Tall Relics — tap VALID.',
      };
    }

    if (attempt.correct) {
      return {
        status: 'correct',
        message:
          'Sharp eye! Coral Shells and Glass Orbs can sit in separate parts of Reef Stones without ever overlapping.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message:
        'Both groups sit inside Reef Stones, yet they never have to meet — tap NOT GUARANTEED.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <View style={styles.syllogismStack}>
        <PremiseCard
          index={1}
          rendered={demoRound.p1}
          compact
          cardTestID={testId(GAME_ID, 'tutorial-premise-1')}
          t={t}
        />
        <PremiseCard
          index={2}
          rendered={demoRound.p2}
          compact
          cardTestID={testId(GAME_ID, 'tutorial-premise-2')}
          t={t}
        />
        <ConclusionCard
          round={demoRound}
          revealed={Boolean(attempt?.correct)}
          compact
          cardTestID={testId(GAME_ID, 'tutorial-conclusion')}
          t={t}
        />
      </View>

      <JudgmentPaddleRow
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosen={attempt?.choice ?? null}
        expected={attempt ? demoRound.correctChoice : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        testIdPrefix="tutorial-choice"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function LogicGateScreen(props: LogicGateScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    logicGateReducer,
    undefined,
    createInitialLogicGateState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof logicGateReducer>[1]) => {
    const current = stateRef.current;
    const next = logicGateReducer(current, action);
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

  const currentRound: SyllogismRound | null = state.rounds[state.roundIndex] ?? null;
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
          validCorrect: state.stats.validCorrect,
          validTotal: state.stats.validTotal,
          invalidCorrect: state.stats.invalidCorrect,
          invalidTotal: state.stats.invalidTotal,
          validAccuracy: finalSummary.validAccuracy,
          invalidAccuracy: finalSummary.invalidAccuracy,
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

  const handleSelectChoice = useCallback(
    (choice: ValidityJudgment) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', choice, nowMs: clock.now() });
      if (next === null) return;
      liveAudioHaptics.feedback(
        next.lastFeedback?.kind === 'correct' ? 'correct' : 'wrong',
      );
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
  const revealFeedback = state.phase === 'feedback';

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
        <LogicGateTutorial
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
                testID={testId(GAME_ID, 'tier-pill')}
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
                  {getSyllogismAdaptiveLevel(currentRound.adaptiveLevel).label}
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

          {/* Astrolabe Premise & Conclusion Stage */}
          <Animated.View
            testID={testId(GAME_ID, 'syllogism-stage')}
            style={[
              styles.syllogismStack,
              {
                opacity: stageOpacity,
                transform: [{ translateX: shakeX }],
              },
            ]}>
            <PremiseCard
              index={1}
              rendered={currentRound.p1}
              cardTestID={testId(GAME_ID, 'premise-1')}
              t={t}
            />
            <PremiseCard
              index={2}
              rendered={currentRound.p2}
              cardTestID={testId(GAME_ID, 'premise-2')}
              t={t}
            />
            <ConclusionCard
              round={currentRound}
              revealed={revealFeedback}
              cardTestID={testId(GAME_ID, 'conclusion')}
              t={t}
            />
          </Animated.View>

          {/* Wide tactile 3D VALID vs NOT GUARANTEED paddles */}
          <JudgmentPaddleRow
            onSelect={handleSelectChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosen={state.lastFeedback?.chosen ?? null}
            expected={state.lastFeedback?.expected ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            testIdPrefix="choice"
            t={t}
          />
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
            label="Mean decision time"
            value={
              summary.meanReactionMs !== null
                ? `${(summary.meanReactionMs / 1000).toFixed(1)} s`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.validAccuracy !== null ? (
            <StatRow
              label="Valid accuracy"
              value={`${Math.round(summary.validAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-valid-accuracy')}
            />
          ) : null}
          {summary.invalidAccuracy !== null ? (
            <StatRow
              label="Trap detection"
              value={`${Math.round(summary.invalidAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-invalid-accuracy')}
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
  syllogismStack: {
    gap: 9,
  },
  premiseCard: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    gap: 6,
  },
  premiseCardCompact: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    gap: 4,
  },
  conclusionCard: {
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 4.5,
    gap: 8,
  },
  conclusionCardCompact: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 15,
    gap: 6,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  conclusionTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  thereforeGlyph: {
    fontSize: 17,
    lineHeight: 19,
    fontWeight: '800',
  },
  cardTag: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  quantifierPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  quantifierText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  propositionText: {
    fontSize: 15.5,
    lineHeight: 22,
    fontWeight: '600',
  },
  propositionTextCompact: {
    fontSize: 14,
    lineHeight: 19.5,
  },
  verdictBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  verdictBadgeText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  reasonBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  reasonText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17.5,
    fontWeight: '600',
  },
  paddleRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 4,
  },
  paddleTouchWrap: {
    flex: 1,
    minHeight: 64,
  },
  paddleFace: {
    flex: 1,
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4.5,
  },
  paddleLabel: {
    fontSize: 14,
    lineHeight: 17.5,
    fontWeight: '800',
    letterSpacing: 0.4,
    textAlign: 'center',
    flexShrink: 1,
  },
});
