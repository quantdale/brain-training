/**
 * Snap Pairs (`speed-pair-snap`) — Coral Currents Speed + Attention game screen.
 *
 * Ultra-crisp clerical perceptual-speed twin verification:
 *  - Coral Currents twin-plaque stage stacks two monospace reef code strings
 *    character-for-character in large crisp tabular type for rapid vertical scan.
 *  - On mismatch feedback, highlights the differing character position(s) in
 *    coral so players immediately see what they caught or missed.
 *  - Instant `onPressIn` tactile 3D EXACT MATCH / DIFFERENT paddles with
 *    double-fire guard and CVD-safe equality glyphs.
 *  - Pause-safe per-trial timer bar, live streak flame & mean RT telemetry,
 *    and a real 7-step 3-up/1-down Adaptive staircase.
 */
import { Check, Flame, Gauge, Timer, X } from 'lucide-react-native';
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
  Path,
  Rect,
  Stop,
} from 'react-native-svg';

import { BrioFonts, hexAlpha, useBrioTheme, type BrioTheme } from '@/brio/theme';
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
  PAIR_SNAP_ADAPTIVE_LEVELS,
  SCORING_VERSION,
  choiceLabel,
  computeSessionSummary,
  createInitialPairSnapState,
  meanOf,
  pairSnapReducer,
  type MismatchKind,
  type PairChoice,
  type PairSnapTrial,
  type TrialFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 220;
const MISS_FEEDBACK_MS = 460;

const STAGE_VIEWBOX_WIDTH = 320;
const STAGE_VIEWBOX_HEIGHT = 200;

const PADDLE_MIN_HEIGHT = Math.max(68, MIN_TOUCH_TARGET);
const PADDLE_COMPACT_MIN_HEIGHT = Math.max(58, MIN_TOUCH_TARGET);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface PairSnapScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * CVD-safe equality glyph:
 * - `same`: crisp parallel `=` bars
 * - `different`: crisp `≠` bars with diagonal slash
 */
function MatchGlyph({
  choice,
  color,
  size = 20,
}: {
  choice: PairChoice;
  color: string;
  size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Line
        x1={4.5}
        y1={8.5}
        x2={19.5}
        y2={8.5}
        stroke={color}
        strokeWidth={2.8}
        strokeLinecap="round"
      />
      <Line
        x1={4.5}
        y1={15.5}
        x2={19.5}
        y2={15.5}
        stroke={color}
        strokeWidth={2.8}
        strokeLinecap="round"
      />
      {choice === 'different' ? (
        <Line
          x1={16.5}
          y1={4}
          x2={7.5}
          y2={20}
          stroke={color}
          strokeWidth={2.8}
          strokeLinecap="round"
        />
      ) : null}
    </Svg>
  );
}

/**
 * Single reef code plaque rendered as fixed-width character cells so the top
 * and bottom twin strings align pixel-for-pixel column by column.
 */
function CodeTokenPlaque({
  code,
  diffSet,
  showHighlights,
  feedbackKind,
  compact,
  rowKey,
  rowTestID,
  t,
}: {
  code: string;
  diffSet: ReadonlySet<number>;
  showHighlights: boolean;
  feedbackKind: TrialFeedbackKind | null;
  compact: boolean;
  rowKey: 'top' | 'bottom';
  rowTestID: string;
  t: BrioTheme;
}) {
  const len = code.length;
  const fontSize = compact
    ? len >= 6
      ? 24
      : 28
    : len >= 6
      ? 30
      : len === 5
        ? 34
        : 38;
  const cellWidth = compact
    ? len >= 6
      ? 30
      : 34
    : len >= 6
      ? 36
      : len === 5
        ? 40
        : 46;
  const cellHeight = compact ? 38 : 48;

  const plaqueBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(132, 238, 247, 0.30)'
          : 'rgba(10, 123, 138, 0.24)';

  return (
    <View
      testID={rowTestID}
      accessibilityLabel={code}
      style={[
        styles.codePlaque,
        compact ? styles.codePlaqueCompact : null,
        {
          backgroundColor: t.dark
            ? 'rgba(10, 22, 46, 0.88)'
            : 'rgba(255, 253, 248, 0.96)',
          borderColor: plaqueBorderColor,
        },
      ]}>
      {code.split('').map((ch, idx) => {
        const isDiffHighlight = showHighlights && diffSet.has(idx);
        return (
          <View
            key={`${rowKey}-${idx}`}
            testID={
              isDiffHighlight
                ? testId(
                    GAME_ID,
                    compact ? 'tutorial-diff-cell' : 'diff-cell',
                    rowKey,
                    String(idx),
                  )
                : undefined
            }
            style={[
              styles.charCell,
              {
                width: cellWidth,
                height: cellHeight,
                backgroundColor: isDiffHighlight ? t.coral : 'transparent',
                borderColor: isDiffHighlight
                  ? hexAlpha('#FFFFFF', 0.45)
                  : 'transparent',
              },
            ]}>
            <Text
              style={[
                styles.charText,
                {
                  fontSize,
                  color: isDiffHighlight ? t.coralOn : t.ink,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              {ch}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Coral Currents twin-plaque stage displaying stacked monospace reef codes.
 */
function TwinReefCodeStage({
  topCode,
  bottomCode,
  diffIndices,
  mismatchKind,
  feedbackKind,
  pointsDelta,
  expectedChoice,
  gradientPrefix,
  compact = false,
  t,
}: {
  topCode: string;
  bottomCode: string;
  diffIndices: readonly number[];
  mismatchKind?: MismatchKind;
  feedbackKind: TrialFeedbackKind | null;
  pointsDelta?: number;
  expectedChoice?: PairChoice;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const oceanGradId = `${gradientPrefix}-ocean`;
  const crestGradId = `${gradientPrefix}-crest`;

  const bgTop = t.dark ? '#0C253B' : '#E2F6F8';
  const bgMid = t.dark ? '#103552' : '#C8ECF0';
  const bgLow = t.dark ? '#174A66' : '#A9DCE4';
  const waveBack = t.dark ? '#0A3E59' : '#6DC2CF';
  const waveFront = t.dark ? '#082A42' : '#3CA3B5';
  const coralAccent = t.dark ? '#FF9A8B' : '#E06B56';

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(132, 238, 247, 0.34)'
          : '#6BB8C4';

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#051526'
          : '#3F8D9B';

  const diffSet = useMemo(() => new Set(diffIndices), [diffIndices]);
  const showHighlights = feedbackKind !== null && diffIndices.length > 0;

  const expectedBadge = expectedChoice === 'same' ? 'MATCH' : 'DIFF';
  const feedbackText =
    feedbackKind === 'correct'
      ? `+${pointsDelta ?? 0}${mismatchKind === 'transposition' ? ' · SWAP' : ''}`
      : feedbackKind === 'timeout'
        ? `TIME · ${expectedBadge}`
        : `${pointsDelta ?? 0} · ${expectedBadge}`;

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-stage' : 'prompt-stage')}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          borderWidth: feedbackKind !== null ? 2 : 1.5,
          backgroundColor: bgMid,
        },
      ]}>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${STAGE_VIEWBOX_WIDTH} ${STAGE_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={oceanGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={bgTop} />
            <Stop offset="55%" stopColor={bgMid} />
            <Stop offset="100%" stopColor={bgLow} />
          </LinearGradient>
          <LinearGradient id={crestGradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={coralAccent} stopOpacity="0.16" />
            <Stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.24" />
            <Stop offset="100%" stopColor={t.domains.speed.accent} stopOpacity="0.16" />
          </LinearGradient>
        </Defs>

        <Rect
          x={0}
          y={0}
          width={STAGE_VIEWBOX_WIDTH}
          height={STAGE_VIEWBOX_HEIGHT}
          fill={`url(#${oceanGradId})`}
        />

        {/* Luminous current ribbon */}
        <Path
          d="M 0 66 Q 84 44 164 64 T 320 56 L 320 84 Q 236 94 156 76 T 0 90 Z"
          fill={`url(#${crestGradId})`}
        />

        {/* Coral Currents layered tide swells */}
        <Path
          d="M 0 154 Q 74 134 158 152 T 320 144 L 320 200 L 0 200 Z"
          fill={waveBack}
          opacity={t.dark ? 0.45 : 0.28}
        />
        <Path
          d="M 0 172 Q 92 156 182 172 T 320 164 L 320 200 L 0 200 Z"
          fill={waveFront}
          opacity={t.dark ? 0.55 : 0.24}
        />

        {/* Subtle coral reef bubbles */}
        <Circle cx={30} cy={30} r={5} fill={coralAccent} opacity={t.dark ? 0.26 : 0.22} />
        <Circle cx={48} cy={22} r={2.8} fill="#FFFFFF" opacity={0.45} />
        <Circle cx={288} cy={32} r={6} fill={t.domains.speed.accent} opacity={0.22} />
        <Circle cx={270} cy={22} r={3} fill="#FFFFFF" opacity={0.45} />
      </Svg>

      {/* Stacked Twin Plaques aligned character-for-character */}
      <View style={[styles.twinStack, compact ? styles.twinStackCompact : null]}>
        <CodeTokenPlaque
          code={topCode}
          diffSet={diffSet}
          showHighlights={showHighlights}
          feedbackKind={feedbackKind}
          compact={compact}
          rowKey="top"
          rowTestID={testId(GAME_ID, compact ? 'tutorial-top-code' : 'top-code')}
          t={t}
        />
        <View
          style={[
            styles.twinDivider,
            {
              backgroundColor: t.dark
                ? 'rgba(132, 238, 247, 0.22)'
                : 'rgba(10, 123, 138, 0.22)',
            },
          ]}
        />
        <CodeTokenPlaque
          code={bottomCode}
          diffSet={diffSet}
          showHighlights={showHighlights}
          feedbackKind={feedbackKind}
          compact={compact}
          rowKey="bottom"
          rowTestID={testId(GAME_ID, compact ? 'tutorial-bottom-code' : 'bottom-code')}
          t={t}
        />
      </View>

      {/* Instant emerald/coral feedback pill */}
      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'trial-feedback')}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.7)',
              },
            ]}>
            {feedbackKind === 'correct' ? (
              <Check size={14} color="#FFFFFF" strokeWidth={3} />
            ) : (
              <X size={14} color="#FFFFFF" strokeWidth={3} />
            )}
            <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackText}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type PaddleFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Tactile 3D EXACT MATCH / DIFFERENT paddle with instant `onPressIn` and
 * double-fire guard.
 */
function PairPaddle({
  choice,
  onSelect,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  choice: PairChoice;
  onSelect: (choice: PairChoice) => void;
  disabled: boolean;
  tone?: PaddleFeedbackTone;
  compact?: boolean;
  testID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.mintLip,
        fg: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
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
    if (choice === 'same') {
      return {
        bg: t.domains.speed.accent,
        border: hexAlpha('#FFFFFF', 0.25),
        lip: t.domains.speed.lip,
        fg: t.domains.speed.onAccent,
      };
    }
    return {
      bg: t.primary,
      border: hexAlpha('#FFFFFF', 0.25),
      lip: t.primaryLip,
      fg: t.primaryOn,
    };
  }, [choice, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={choiceLabel(choice)}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        handledPressInRef.current = true;
        Animated.spring(pressY, {
          toValue: 4,
          stiffness: 600,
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
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={[
        styles.paddleTouchWrap,
        compact ? styles.paddleTouchWrapCompact : null,
      ]}>
      <Animated.View
        style={[
          styles.paddleFace,
          compact ? styles.paddleFaceCompact : null,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <MatchGlyph choice={choice} color={palette.fg} size={compact ? 18 : 20} />
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.paddleLabel,
            compact ? styles.paddleLabelCompact : null,
            { color: palette.fg, fontFamily: BrioFonts.display },
          ]}>
          {choice === 'same' ? 'EXACT MATCH' : 'DIFFERENT'}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function PairPaddleRow({
  onSelect,
  disabled,
  chosenChoice,
  expectedChoice,
  feedbackKind,
  compact = false,
  testIdPrefix,
  t,
}: {
  onSelect: (choice: PairChoice) => void;
  disabled: boolean;
  chosenChoice: PairChoice | null;
  expectedChoice: PairChoice | null;
  feedbackKind: TrialFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (choice: PairChoice): PaddleFeedbackTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return choice === chosenChoice ? 'correct' : 'idle';
    }
    if (choice === chosenChoice) return 'wrong';
    if (choice === expectedChoice) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={[styles.paddleRow, compact ? styles.paddleRowCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <PairPaddle
        choice="same"
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor('same')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'same')}
        t={t}
      />
      <PairPaddle
        choice="different"
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor('different')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'different')}
        t={t}
      />
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 * - Step 0: `K7M4` vs `K7M4` -> tap EXACT MATCH
 * - Step 1: `K7M4` vs `K7N4` -> tap DIFFERENT
 */
function PairSnapTutorial({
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
    choice: PairChoice;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        topCode: 'K7M4',
        bottomCode: 'K7M4',
        diffIndices: [] as readonly number[],
        mismatchKind: 'none' as MismatchKind,
        expected: 'same' as PairChoice,
        prompt: 'Compare both reef codes — tap EXACT MATCH for K7M4 vs K7M4.',
      };
    }
    return {
      topCode: 'K7M4',
      bottomCode: 'K7N4',
      diffIndices: [2] as readonly number[],
      mismatchKind: 'confusable' as MismatchKind,
      expected: 'different' as PairChoice,
      prompt: 'Watch for subtle single-character swaps — compare K7M4 vs K7N4.',
    };
  }, [step]);

  const handleTap = useCallback(
    (choice: PairChoice) => {
      if (attempt?.correct) return;
      const correct = choice === demo.expected;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ choice, correct });
    },
    [attempt?.correct, demo.expected],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact match! Every character aligns cleanly top to bottom.',
          actionLabel: 'Spot a Mismatch',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Both plaques read K7M4 — tap EXACT MATCH.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Eagle eye! You caught the subtle M vs N swap.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Look at the highlighted column: M vs N — tap DIFFERENT.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialStepPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <TwinReefCodeStage
        topCode={demo.topCode}
        bottomCode={demo.bottomCode}
        diffIndices={demo.diffIndices}
        mismatchKind={demo.mismatchKind}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsDelta={attempt ? (attempt.correct ? 150 : -35) : undefined}
        expectedChoice={demo.expected}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <PairPaddleRow
        onSelect={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenChoice={attempt?.choice ?? null}
        expectedChoice={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        testIdPrefix="tutorial-paddle"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function PairSnapScreen(props: PairSnapScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    pairSnapReducer,
    undefined,
    createInitialPairSnapState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof pairSnapReducer>[1]) => {
    const current = stateRef.current;
    const next = pairSnapReducer(current, action);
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

  // Subtle card surge & miss-shake animations (native driver disabled on web).
  const [cardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentTrial: PairSnapTrial | null = state.trials[state.trialIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      cardScale.setValue(1);
      return;
    }
    cardScale.setValue(0.95);
    const anim = Animated.spring(cardScale, {
      toValue: 1,
      stiffness: 480,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [cardScale, reducedMotion, state.phase, state.trialIndex]);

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
        toValue: -7,
        duration: 40,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 7,
        duration: 55,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -4,
        duration: 45,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 0,
        duration: 40,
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

  // Pause-safe per-trial countdown timer.
  useGameInterval(
    state.phase === 'playing' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.trialDeadlineMs) {
        const next = applyAction({ type: 'trial-timeout', nowMs });
        if (next !== null) {
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief pause-safe feedback beat before surging in the next twin pair.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'correct' ? CORRECT_FEEDBACK_MS : MISS_FEEDBACK_MS;

  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'advance-trial', nowMs: clock.now() });
      if (next?.phase === 'results') {
        liveAudioHaptics.feedback('success');
      }
    },
    feedbackDurationMs,
    `trial-${state.trialIndex}`,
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
          trials: state.config.trials,
          roundTimeMs: state.config.roundTimeMs,
          codeLength: state.config.codeLength,
          mismatchMode: state.config.mismatchMode,
          adaptiveLevel: state.adaptiveLevel,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          trialsPlayed: state.stats.trialsPlayed,
          correctCount: state.stats.correctCount,
          wrongCount: state.stats.wrongCount,
          timeoutCount: state.stats.timeoutCount,
          accuracy: finalSummary.accuracy,
          matchCorrect: state.stats.matchCorrect,
          matchTotal: state.stats.matchTotal,
          mismatchCorrect: state.stats.mismatchCorrect,
          mismatchTotal: state.stats.mismatchTotal,
          subtleCorrect: state.stats.subtleCorrect,
          subtleTotal: state.stats.subtleTotal,
          subtleCatchAccuracy: finalSummary.subtleCatchAccuracy,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          correctMeanReactionMs: finalSummary.correctMeanReactionMs,
          settledAdaptiveLevel: state.adaptiveLevel,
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
    props.persistSession,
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

  const handlePairChoice = useCallback(
    (choice: PairChoice) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', choice, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts (Left/A/S/M = EXACT MATCH, Right/D/X = DIFFERENT).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let choice: PairChoice | null = null;
      if (
        event.key === 'ArrowLeft' ||
        event.key === 'a' ||
        event.key === 'A' ||
        event.key === 's' ||
        event.key === 'S' ||
        event.key === 'm' ||
        event.key === 'M'
      ) {
        choice = 'same';
      } else if (
        event.key === 'ArrowRight' ||
        event.key === 'd' ||
        event.key === 'D' ||
        event.key === 'x' ||
        event.key === 'X'
      ) {
        choice = 'different';
      }
      if (choice !== null) {
        event.preventDefault();
        handlePairChoice(choice);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePairChoice, state.paused, state.phase]);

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

  const liveMeanRt = meanOf(state.stats.correctReactionTimesMs);
  const timerProgress =
    currentTrial && currentTrial.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.trialRemainingMs / currentTrial.timeLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.3;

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
          testID={testId(GAME_ID, 'trial', String(state.trialIndex + 1))}>
          {Math.min(state.trialIndex + 1, state.config.trials)}/{state.config.trials}
        </ThemedText>
      }
      score={String(Math.round(state.stats.score))}
      roundProgress={{
        value: Math.min(state.trialIndex + 1, state.config.trials),
        total: state.config.trials,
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
        <PairSnapTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentTrial !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + optional Adaptive tier + Mean RT */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'streak-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor:
                    state.stats.streak >= 3 ? t.amberSoft : t.surfaceAlt,
                  borderColor:
                    state.stats.streak >= 3
                      ? hexAlpha(t.amber, 0.55)
                      : t.border,
                },
              ]}>
              <Flame
                size={15}
                color={state.stats.streak >= 3 ? t.amber : t.inkMuted}
                strokeWidth={2.5}
              />
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color:
                      state.stats.streak >= 3 ? t.amberText : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.stats.streak}
              </Text>
            </View>

            {state.difficulty === 'adaptive' ? (
              <View
                testID={testId(GAME_ID, 'adaptive-tier')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.domains.speed.soft,
                    borderColor: t.domains.speed.softBorder,
                  },
                ]}>
                <Gauge size={14} color={t.domains.speed.softText} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    {
                      color: t.domains.speed.softText,
                      fontFamily: BrioFonts.monoBold,
                    },
                  ]}>
                  L{state.adaptiveLevel + 1}/{PAIR_SNAP_ADAPTIVE_LEVELS.length}
                </Text>
              </View>
            ) : null}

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
                {liveMeanRt !== null ? `${liveMeanRt} ms` : '— ms'}
              </Text>
            </View>
          </View>

          {/* Per-trial countdown bar */}
          <View
            testID={testId(GAME_ID, 'trial-timer-bar')}
            style={[styles.timerTrack, { backgroundColor: t.track }]}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${Math.round(timerProgress * 100)}%`,
                  backgroundColor: timerUrgent
                    ? t.coral
                    : t.domains.speed.accent,
                },
              ]}
            />
          </View>

          {/* Coral Currents Twin-Plaque Stage */}
          <Animated.View
            style={{
              transform: [{ scale: cardScale }, { translateX: shakeX }],
            }}>
            <TwinReefCodeStage
              topCode={currentTrial.topCode}
              bottomCode={currentTrial.bottomCode}
              diffIndices={currentTrial.diffIndices}
              mismatchKind={currentTrial.mismatchKind}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsDelta={state.lastFeedback?.pointsDelta}
              expectedChoice={state.lastFeedback?.expectedChoice}
              gradientPrefix="play-twin-reef"
              t={t}
            />
          </Animated.View>

          {/* Tactile 3D EXACT MATCH / DIFFERENT paddles */}
          <PairPaddleRow
            onSelect={handlePairChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenChoice={state.lastFeedback?.chosenChoice ?? null}
            expectedChoice={state.lastFeedback?.expectedChoice ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            testIdPrefix="paddle"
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
            value={`${Math.round(summary.accuracy * 100)}% (${state.stats.correctCount}/${state.stats.trialsPlayed})`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Mean reaction"
            value={
              summary.correctMeanReactionMs !== null
                ? `${summary.correctMeanReactionMs} ms`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.subtleCatchAccuracy !== null ? (
            <StatRow
              label="Subtle catches"
              value={`${Math.round(summary.subtleCatchAccuracy * 100)}% (${state.stats.subtleCorrect}/${state.stats.subtleTotal})`}
              testID={testId(GAME_ID, 'result-subtle')}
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
    gap: 14,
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
  timerTrack: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  stageFrame: {
    width: '100%',
    minHeight: 214,
    borderRadius: 24,
    borderBottomWidth: 5,
    overflow: 'hidden',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  stageFrameCompact: {
    minHeight: 158,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  twinStack: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    maxWidth: '100%',
  },
  twinStackCompact: {
    gap: 6,
  },
  twinDivider: {
    width: '72%',
    height: 1.5,
    borderRadius: 999,
  },
  codePlaque: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  codePlaqueCompact: {
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 13,
  },
  charCell: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    borderWidth: 1.5,
  },
  charText: {
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    includeFontPadding: false,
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
  paddleRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'center',
    gap: 12,
    paddingTop: 4,
  },
  paddleRowCompact: {
    gap: 10,
    paddingTop: 2,
  },
  paddleTouchWrap: {
    flex: 1,
    minHeight: PADDLE_MIN_HEIGHT,
  },
  paddleTouchWrapCompact: {
    minHeight: PADDLE_COMPACT_MIN_HEIGHT,
  },
  paddleFace: {
    flex: 1,
    minHeight: PADDLE_MIN_HEIGHT,
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  paddleFaceCompact: {
    minHeight: PADDLE_COMPACT_MIN_HEIGHT,
    borderRadius: 16,
    borderBottomWidth: 4,
    gap: 6,
    paddingHorizontal: 10,
  },
  paddleLabel: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.7,
    flexShrink: 1,
  },
  paddleLabelCompact: {
    fontSize: 14,
    letterSpacing: 0.5,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
