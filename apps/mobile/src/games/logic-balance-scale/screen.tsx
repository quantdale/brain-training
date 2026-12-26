/**
 * Brass Scales — Visual Algebraic Gem-Weight Deduction screen.
 *
 * Astrolabe Foundry craft:
 *  - Colorblind-safe faceted SVG foundry gems (Ruby Hexagon, Sapphire Diamond,
 *    Emerald Triangle, Topaz Circle, Amethyst Star) resting on riveted brass
 *    balance strips.
 *  - Highlighted target query plate below the equations and a tactile 2x2 grid
 *    of 56px+ 3D integer answer keycaps with emerald/coral feedback.
 *  - Pause-safe countdown bar, live streak & mean-solve telemetry, interactive
 *    2-step tutorial, and real 2-up/1-down adaptive staircase persistence.
 */
import { Check, Flame, Scale, Timer, X } from 'lucide-react-native';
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
import Svg, { Circle, Polygon } from 'react-native-svg';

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
  BALANCE_ADAPTIVE_LEVELS,
  GAME_ID,
  GAME_VERSION,
  GEM_SPECS,
  GENERATOR_VERSION,
  SCORING_VERSION,
  brassScalesReducer,
  computeSessionSummary,
  createInitialBrassScalesState,
  meanOf,
  type BalanceRound,
  type GemKind,
  type GemTerm,
  type RoundFeedbackKind,
  type ScaleEquation,
  type ScaleTarget,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 380;
const MISS_FEEDBACK_MS = 640;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface BrassScalesScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Faceted, colorblind-safe SVG foundry gem with distinct geometric silhouette.
 */
function FoundryGemSvg({
  gem,
  size = 32,
}: {
  gem: GemKind;
  size?: number;
}) {
  const spec = GEM_SPECS[gem];
  return (
    <View
      accessible
      accessibilityLabel={spec.label}
      style={[styles.gemWrap, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox="0 0 36 36">
        {spec.shape === 'hexagon' ? (
          <>
            <Polygon
              points="18,3 31,10.5 31,25.5 18,33 5,25.5 5,10.5"
              fill={spec.fill}
              stroke={spec.rim}
              strokeWidth={2}
              strokeLinejoin="round"
            />
            <Polygon
              points="18,7 26.5,12 18,17 9.5,12"
              fill={spec.highlight}
              opacity={0.55}
            />
          </>
        ) : null}

        {spec.shape === 'diamond' ? (
          <>
            <Polygon
              points="18,2.5 33,18 18,33.5 3,18"
              fill={spec.fill}
              stroke={spec.rim}
              strokeWidth={2}
              strokeLinejoin="round"
            />
            <Polygon
              points="18,7 26.5,18 18,18 9.5,18"
              fill={spec.highlight}
              opacity={0.55}
            />
          </>
        ) : null}

        {spec.shape === 'triangle' ? (
          <>
            <Polygon
              points="18,3.5 33,31 3,31"
              fill={spec.fill}
              stroke={spec.rim}
              strokeWidth={2}
              strokeLinejoin="round"
            />
            <Polygon
              points="18,9.5 25,23 11,23"
              fill={spec.highlight}
              opacity={0.45}
            />
          </>
        ) : null}

        {spec.shape === 'circle' ? (
          <>
            <Circle
              cx={18}
              cy={18}
              r={14.5}
              fill={spec.fill}
              stroke={spec.rim}
              strokeWidth={2}
            />
            <Circle cx={14} cy={13} r={5} fill={spec.highlight} opacity={0.55} />
          </>
        ) : null}

        {spec.shape === 'star' ? (
          <>
            <Polygon
              points="18,2.5 22.4,12.2 33,13.4 25,20.6 27.2,31.2 18,25.8 8.8,31.2 11,20.6 3,13.4 13.6,12.2"
              fill={spec.fill}
              stroke={spec.rim}
              strokeWidth={1.8}
              strokeLinejoin="round"
            />
            <Polygon
              points="18,7.5 20.6,13.5 26.8,14.2 22,18.4 18,16 14,18.4 9.2,14.2 15.4,13.5"
              fill={spec.highlight}
              opacity={0.48}
            />
          </>
        ) : null}
      </Svg>
    </View>
  );
}

/**
 * Renders a sequence of gem terms (`[♦] + [♦]`, `2×[♦] + [▲]`, etc.) cleanly.
 */
function GemTermExpression({
  terms,
  gemSize,
  t,
}: {
  terms: readonly GemTerm[];
  gemSize: number;
  t: BrioTheme;
}) {
  const coeffBg = t.dark ? 'rgba(240, 195, 102, 0.2)' : '#F5E4C3';
  const coeffBorder = t.dark ? 'rgba(240, 195, 102, 0.45)' : '#CFA156';
  const coeffInk = t.dark ? '#FDE6A8' : '#6B460F';
  const opInk = t.dark ? '#D7C39A' : '#7C5A2B';

  return (
    <View style={styles.expressionRow}>
      {terms.map((term, idx) => (
        <View key={`${term.gem}-${idx}`} style={styles.termCluster}>
          {idx > 0 ? (
            <Text style={[styles.operatorText, { color: opInk, fontFamily: BrioFonts.display }]}>
              +
            </Text>
          ) : null}
          {term.coefficient > 1 ? (
            <View
              style={[
                styles.coeffBadge,
                { backgroundColor: coeffBg, borderColor: coeffBorder },
              ]}>
              <Text
                style={[
                  styles.coeffText,
                  { color: coeffInk, fontFamily: BrioFonts.monoBold },
                ]}>
                {term.coefficient}×
              </Text>
            </View>
          ) : null}
          <FoundryGemSvg gem={term.gem} size={gemSize} />
        </View>
      ))}
    </View>
  );
}

/**
 * Single sculpted Astrolabe Foundry brass balance equation strip.
 */
function BrassEquationStrip({
  equation,
  compact = false,
  stripTestID,
  t,
}: {
  equation: ScaleEquation;
  compact?: boolean;
  stripTestID: string;
  t: BrioTheme;
}) {
  const stripBg = t.dark ? '#171F3F' : '#FBF4E4';
  const stripBorder = t.dark ? 'rgba(229, 182, 92, 0.34)' : '#D7B374';
  const stripLip = t.dark ? '#0A0E24' : '#B48844';
  const beamColor = t.dark ? 'rgba(229, 182, 92, 0.32)' : '#D3AC68';
  const pivotBg = t.dark ? '#25315E' : '#F2E0BD';
  const pivotBorder = t.dark ? 'rgba(240, 195, 102, 0.5)' : '#C49449';
  const pivotInk = t.dark ? '#FDE6A8' : '#6B460F';
  const weightBg = t.dark ? '#232F5C' : '#FFFDF7';
  const weightBorder = t.dark ? 'rgba(240, 195, 102, 0.48)' : '#C89B52';
  const weightInk = t.dark ? '#FFF6DB' : '#3E2707';

  return (
    <View
      testID={stripTestID}
      style={[
        styles.equationStrip,
        compact ? styles.equationStripCompact : null,
        {
          backgroundColor: stripBg,
          borderColor: stripBorder,
          borderBottomColor: stripLip,
        },
      ]}>
      <View style={styles.equationContentRow}>
        <View style={styles.leftPan}>
          <GemTermExpression terms={equation.terms} gemSize={compact ? 28 : 32} t={t} />
        </View>

        <View
          style={[
            styles.fulcrumPivot,
            { backgroundColor: pivotBg, borderColor: pivotBorder },
          ]}>
          <Text
            style={[
              styles.fulcrumEquals,
              { color: pivotInk, fontFamily: BrioFonts.monoBold },
            ]}>
            =
          </Text>
        </View>

        <View
          style={[
            styles.weightPlate,
            compact ? styles.weightPlateCompact : null,
            { backgroundColor: weightBg, borderColor: weightBorder },
          ]}>
          <Text
            style={[
              styles.weightNumber,
              compact ? styles.weightNumberCompact : null,
              { color: weightInk, fontFamily: BrioFonts.monoBold },
            ]}>
            {equation.total}
          </Text>
        </View>
      </View>

      {/* Riveted brass balance beam underline */}
      <View style={[styles.brassBeamWrap, { pointerEvents: 'none' }]}>
        <View style={[styles.brassRivet, { backgroundColor: beamColor }]} />
        <View style={[styles.brassBeamLine, { backgroundColor: beamColor }]} />
        <View style={[styles.brassRivet, { backgroundColor: beamColor }]} />
      </View>
    </View>
  );
}

/**
 * Highlighted brass target query plate (`[▲] = ?`, `[♦] + [★] = ?`, etc.).
 */
function TargetQueryPlate({
  target,
  feedbackKind,
  expectedAnswer,
  pointsEarned,
  compact = false,
  plateTestID,
  t,
}: {
  target: ScaleTarget;
  feedbackKind: RoundFeedbackKind | null;
  expectedAnswer: number;
  pointsEarned?: number;
  compact?: boolean;
  plateTestID: string;
  t: BrioTheme;
}) {
  const plateBg =
    feedbackKind === 'correct'
      ? t.mintSoft
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralSoft
        : t.dark
          ? '#202B57'
          : '#F7E7C6';

  const plateBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? '#E5B454'
          : '#C7923E';

  const plateLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0E142E'
          : '#9D6E25';

  const queryBadgeBg =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? '#D99B2B'
          : '#B8761A';

  return (
    <View
      testID={plateTestID}
      style={[
        styles.targetPlate,
        compact ? styles.targetPlateCompact : null,
        {
          backgroundColor: plateBg,
          borderColor: plateBorder,
          borderBottomColor: plateLip,
        },
      ]}>
      <View style={styles.targetMainRow}>
        <GemTermExpression terms={target.terms} gemSize={compact ? 30 : 34} t={t} />

        <Text
          style={[
            styles.targetEquals,
            { color: t.dark ? '#FDE6A8' : '#6B460F', fontFamily: BrioFonts.monoBold },
          ]}>
          =
        </Text>

        <View style={[styles.targetQueryBadge, { backgroundColor: queryBadgeBg }]}>
          <Text
            style={[
              styles.targetQueryText,
              { fontFamily: BrioFonts.monoBold },
            ]}>
            {feedbackKind !== null ? String(expectedAnswer) : '?'}
          </Text>
        </View>
      </View>

      {feedbackKind !== null ? (
        <View
          testID={testId(GAME_ID, 'round-feedback')}
          style={[
            styles.feedbackPill,
            {
              backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
            },
          ]}>
          {feedbackKind === 'correct' ? (
            <Check size={13} color="#FFFFFF" strokeWidth={3} />
          ) : (
            <X size={13} color="#FFFFFF" strokeWidth={3} />
          )}
          <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
            {feedbackKind === 'correct'
              ? `+${pointsEarned ?? 0}`
              : feedbackKind === 'timeout'
                ? "TIME'S UP"
                : 'MISS'}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

type ChoiceButtonTone = 'idle' | 'correct' | 'wrong' | 'hint';

function AnswerChoiceButton({
  value,
  onPress,
  disabled,
  tone = 'idle',
  reducedMotion,
  buttonTestID,
  t,
}: {
  value: number;
  onPress: (choice: number) => void;
  disabled: boolean;
  tone?: ChoiceButtonTone;
  reducedMotion: boolean;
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
        ink: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.coralLip,
        ink: t.coralOn,
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        ink: t.mintText,
      };
    }
    return {
      bg: t.dark ? '#1C2752' : '#FFFDF7',
      border: t.dark ? 'rgba(235, 192, 108, 0.32)' : '#D7BA89',
      lip: t.dark ? '#0B112B' : '#B99357',
      ink: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Answer ${value}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 540,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={() => {
        if (disabled) return;
        onPress(value);
      }}
      style={styles.choiceTouchWrap}>
      <Animated.View
        style={[
          styles.choiceFace,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <Text
          style={[
            styles.choiceText,
            { color: palette.ink, fontFamily: BrioFonts.monoBold },
          ]}>
          {value}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2x2 Grid of tactile 56px+ integer answer choices.
 */
function AnswerChoiceGrid({
  choices,
  onSelect,
  disabled,
  chosenAnswer,
  expectedAnswer,
  feedbackKind,
  reducedMotion,
  testIdPrefix,
  t,
}: {
  choices: readonly number[];
  onSelect: (choice: number) => void;
  disabled: boolean;
  chosenAnswer: number | null;
  expectedAnswer: number | null;
  feedbackKind: RoundFeedbackKind | null;
  reducedMotion: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (choice: number): ChoiceButtonTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return choice === chosenAnswer ? 'correct' : 'idle';
    }
    if (choice === chosenAnswer) return 'wrong';
    if (choice === expectedAnswer) return 'hint';
    return 'idle';
  };

  return (
    <View testID={testId(GAME_ID, testIdPrefix)} style={styles.choiceGrid}>
      {choices.map((choice) => (
        <AnswerChoiceButton
          key={choice}
          value={choice}
          onPress={onSelect}
          disabled={disabled}
          tone={toneFor(choice)}
          reducedMotion={reducedMotion}
          buttonTestID={testId(GAME_ID, testIdPrefix, String(choice))}
          t={t}
        />
      ))}
    </View>
  );
}

interface TutorialStepSpec {
  readonly prompt: string;
  readonly equations: readonly ScaleEquation[];
  readonly target: ScaleTarget;
  readonly expected: number;
  readonly choices: readonly number[];
}

const TUTORIAL_STEPS: readonly TutorialStepSpec[] = [
  {
    prompt: 'Step 1: Find the Emerald triangle from the two balanced scales.',
    equations: [
      {
        id: 'tut-0-eq-0',
        terms: [
          { gem: 'sapphire', coefficient: 1 },
          { gem: 'sapphire', coefficient: 1 },
        ],
        total: 8,
      },
      {
        id: 'tut-0-eq-1',
        terms: [
          { gem: 'sapphire', coefficient: 1 },
          { gem: 'emerald', coefficient: 1 },
        ],
        total: 11,
      },
    ],
    target: { terms: [{ gem: 'emerald', coefficient: 1 }] },
    expected: 7,
    choices: [5, 7, 9, 11],
  },
  {
    prompt: 'Step 2: Deduce each gem, then solve the combined target.',
    equations: [
      {
        id: 'tut-1-eq-0',
        terms: [
          { gem: 'topaz', coefficient: 1 },
          { gem: 'topaz', coefficient: 1 },
        ],
        total: 6,
      },
      {
        id: 'tut-1-eq-1',
        terms: [
          { gem: 'topaz', coefficient: 1 },
          { gem: 'amethyst', coefficient: 1 },
        ],
        total: 10,
      },
    ],
    target: {
      terms: [
        { gem: 'amethyst', coefficient: 1 },
        { gem: 'amethyst', coefficient: 1 },
      ],
    },
    expected: 14,
    choices: [10, 12, 14, 16],
  },
];

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`.
 */
function BrassScalesTutorial({
  onComplete,
  onSkip,
  reducedMotion,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  reducedMotion: boolean;
  t: BrioTheme;
}) {
  const [step, setStep] = useState<0 | 1>(0);
  const [attempt, setAttempt] = useState<{ choice: number; correct: boolean } | null>(null);

  const demo = TUTORIAL_STEPS[step];

  const handleSelect = useCallback(
    (choice: number) => {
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
          message: 'Balanced! Sapphire = 4, so Emerald = 11 − 4 = 7.',
          actionLabel: 'Next Equation',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Two Sapphires equal 8 (each is 4). Subtract 4 from 11 to find Emerald.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Sharp deduction! Topaz = 3, Amethyst = 7, so two Amethysts = 14.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Topaz = 3, so Amethyst = 7. Add two Amethysts together.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <View style={styles.equationsStack}>
        {demo.equations.map((eq, idx) => (
          <BrassEquationStrip
            key={eq.id}
            equation={eq}
            compact
            stripTestID={testId(GAME_ID, 'tutorial-eq', String(idx))}
            t={t}
          />
        ))}
      </View>

      <TargetQueryPlate
        target={demo.target}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        expectedAnswer={demo.expected}
        pointsEarned={120}
        compact
        plateTestID={testId(GAME_ID, 'tutorial-target')}
        t={t}
      />

      <AnswerChoiceGrid
        choices={demo.choices}
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenAnswer={attempt?.choice ?? null}
        expectedAnswer={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        reducedMotion={reducedMotion}
        testIdPrefix="tutorial-choice"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function BrassScalesScreen(props: BrassScalesScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    brassScalesReducer,
    undefined,
    createInitialBrassScalesState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof brassScalesReducer>[1]) => {
    const current = stateRef.current;
    const next = brassScalesReducer(current, action);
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

  const [boardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: BalanceRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      boardScale.setValue(1);
      return;
    }
    boardScale.setValue(0.95);
    const anim = Animated.spring(boardScale, {
      toValue: 1,
      stiffness: 380,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [boardScale, reducedMotion, state.phase, state.roundIndex]);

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
        duration: 45,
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
  }, [reducedMotion, shakeX, state.lastFeedback, state.phase]);

  // Auto-open interactive tutorial on first launch.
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
          settledTier: state.staircase.level,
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
          coupledCorrect: state.stats.coupledCorrect,
          coupledTotal: state.stats.coupledTotal,
          coupledAccuracy: finalSummary.coupledAccuracy,
          compositeCorrect: state.stats.compositeCorrect,
          compositeTotal: state.stats.compositeTotal,
          bestStreak: state.stats.bestStreak,
          meanSolveMs: finalSummary.meanSolveMs,
          settledTier: state.staircase.level,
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
    (choice: number) => {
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

  // Web keyboard 1-4 shortcut support for quick desktop play.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused || !currentRound) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const idx = Number(event.key) - 1;
      if (idx >= 0 && idx < currentRound.choices.length) {
        event.preventDefault();
        handleSelectChoice(currentRound.choices[idx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentRound, handleSelectChoice, state.paused, state.phase]);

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

  const liveMeanSolve = meanOf(state.stats.solveTimesMs);
  const timerProgress =
    currentRound && currentRound.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.timeLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.25;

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
        <BrassScalesTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Tier badge + Mean solve time */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'streak-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: state.stats.streak >= 3 ? t.amberSoft : t.surfaceAlt,
                  borderColor:
                    state.stats.streak >= 3 ? hexAlpha(t.amber, 0.55) : t.border,
                },
              ]}>
              <Flame
                size={14}
                color={state.stats.streak >= 3 ? t.amber : t.inkMuted}
                strokeWidth={2.5}
              />
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color: state.stats.streak >= 3 ? t.amberText : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.stats.streak}
              </Text>
            </View>

            <View
              testID={testId(GAME_ID, 'tier-badge')}
              style={[
                styles.telemetryPill,
                { backgroundColor: t.surfaceAlt, borderColor: t.border },
              ]}>
              <Scale size={14} color={t.domains.logic.accent} strokeWidth={2.3} />
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                T{currentRound.tierLevel + 1}/{BALANCE_ADAPTIVE_LEVELS.length}
              </Text>
            </View>

            <View
              testID={testId(GAME_ID, 'mean-solve-time')}
              style={[
                styles.telemetryPill,
                { backgroundColor: t.surfaceAlt, borderColor: t.border },
              ]}>
              <Timer size={14} color={t.inkMuted} strokeWidth={2.3} />
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                {liveMeanSolve !== null ? `${(liveMeanSolve / 1000).toFixed(1)}s` : '—'}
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

          {/* Astrolabe Foundry Scale Equations + Target Query */}
          <Animated.View
            testID={testId(GAME_ID, 'scale-board')}
            style={[
              styles.boardStack,
              { transform: [{ scale: boardScale }, { translateX: shakeX }] },
            ]}>
            <View style={styles.equationsStack}>
              {currentRound.equations.map((eq, idx) => (
                <BrassEquationStrip
                  key={eq.id}
                  equation={eq}
                  stripTestID={testId(GAME_ID, 'equation', String(idx))}
                  t={t}
                />
              ))}
            </View>

            <TargetQueryPlate
              target={currentRound.target}
              feedbackKind={state.lastFeedback?.kind ?? null}
              expectedAnswer={currentRound.expectedAnswer}
              pointsEarned={state.lastFeedback?.pointsEarned}
              plateTestID={testId(GAME_ID, 'target-query')}
              t={t}
            />
          </Animated.View>

          {/* 4 Plausible Integer Answer Keycaps */}
          <AnswerChoiceGrid
            choices={currentRound.choices}
            onSelect={handleSelectChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenAnswer={state.lastFeedback?.chosenAnswer ?? null}
            expectedAnswer={state.lastFeedback?.expectedAnswer ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            reducedMotion={reducedMotion}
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
            label="Mean solve"
            value={
              summary.meanSolveMs !== null
                ? `${(summary.meanSolveMs / 1000).toFixed(2)}s`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-solve')}
          />
          {summary.coupledAccuracy !== null ? (
            <StatRow
              label="Cyclic scales"
              value={`${Math.round(summary.coupledAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-coupled-accuracy')}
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
    gap: 12,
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
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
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
  boardStack: {
    gap: 12,
  },
  equationsStack: {
    gap: 9,
  },
  equationStrip: {
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 7,
    gap: 7,
  },
  equationStripCompact: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 6,
    borderRadius: 14,
  },
  equationContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  leftPan: {
    flex: 1,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  expressionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  termCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  operatorText: {
    fontSize: 18,
    fontWeight: '800',
    paddingHorizontal: 2,
  },
  coeffBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
  },
  coeffText: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  gemWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  fulcrumPivot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fulcrumEquals: {
    fontSize: 15,
    fontWeight: '800',
  },
  weightPlate: {
    minWidth: 52,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weightPlateCompact: {
    minWidth: 46,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  weightNumber: {
    fontSize: 20,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  weightNumberCompact: {
    fontSize: 18,
  },
  brassBeamWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 2,
  },
  brassBeamLine: {
    flex: 1,
    height: 2,
    borderRadius: 999,
  },
  brassRivet: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  targetPlate: {
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 4,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  targetPlateCompact: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 16,
  },
  targetMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  targetEquals: {
    fontSize: 22,
    fontWeight: '800',
  },
  targetQueryBadge: {
    minWidth: 52,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetQueryText: {
    color: '#FFFFFF',
    fontSize: 21,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  choiceGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 2,
  },
  choiceTouchWrap: {
    width: '48%',
    minHeight: 56,
  },
  choiceFace: {
    width: '100%',
    minHeight: 56,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  choiceText: {
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  tutorialPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
