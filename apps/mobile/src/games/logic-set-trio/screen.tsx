/**
 * Prism Trio — Crystal Foundry mathematical SET card-trio completion screen.
 *
 * Crystal Foundry craft:
 *  - Sculpted prism stage rendering Card A, Card B, and a glowing `[ ? ]` third
 *    slot as crisp, 100% colorblind-safe SVG prism cards (solid facets, 45-deg
 *    diagonal-striped SVG `<Pattern>`, bold hollow outlines + CVD color frame
 *    cues: solid Teal border, dashed Amber border, Violet double-dot badge).
 *  - 2x2 grid of four sculpted SVG candidate prism cards (`minHeight >= 84`)
 *    with emerald/coral feedback and concise all-same/all-different breakdown.
 *  - Pause-safe countdown bar, live streak/tier/mean-RT telemetry, interactive
 *    2-step tutorial, and 7-level 2-up/1-down adaptive staircase persistence.
 */
import { Check, Flame, Sparkles, Timer, X } from 'lucide-react-native';
import {
  useCallback,
  useEffect,
  useId,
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
  Pattern,
  Polygon,
  Rect,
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
  FILL_LABELS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  PRISM_ADAPTIVE_LEVELS,
  PRISM_COLOR_SPECS,
  SCORING_VERSION,
  SHAPE_LABELS,
  cardSignature,
  computeSessionSummary,
  createInitialPrismTrioState,
  prismTrioReducer,
  type PrismCard,
  type PrismColor,
  type PrismFill,
  type PrismRound,
  type PrismShape,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 650;
const MISS_FEEDBACK_MS = 1400;
const CANDIDATE_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 84);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface PrismTrioScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

interface PrismVisualPalette {
  readonly fill: string;
  readonly rim: string;
  readonly highlight: string;
  readonly stripedBg: string;
  readonly stripe: string;
  readonly cardBg: string;
  readonly cardBorder: string;
}

function getPrismPalette(color: PrismColor, dark: boolean): PrismVisualPalette {
  switch (color) {
    case 0: // Teal (#0D9488) — solid border
      return dark
        ? {
            fill: '#14B8A6',
            rim: '#99F6E4',
            highlight: '#CCFBF1',
            stripedBg: 'rgba(20, 184, 166, 0.2)',
            stripe: '#5EEAD4',
            cardBg: '#122633',
            cardBorder: '#14B8A6',
          }
        : {
            fill: '#0D9488',
            rim: '#0F5C54',
            highlight: '#99F6E4',
            stripedBg: 'rgba(13, 148, 136, 0.14)',
            stripe: '#0D9488',
            cardBg: '#F4FDFB',
            cardBorder: '#0D9488',
          };
    case 1: // Amber (#D97706) — dashed border
      return dark
        ? {
            fill: '#F59E0B',
            rim: '#FDE68A',
            highlight: '#FEF3C7',
            stripedBg: 'rgba(245, 158, 11, 0.2)',
            stripe: '#FCD34D',
            cardBg: '#272017',
            cardBorder: '#F59E0B',
          }
        : {
            fill: '#D97706',
            rim: '#78350F',
            highlight: '#FDE68A',
            stripedBg: 'rgba(217, 119, 6, 0.14)',
            stripe: '#D97706',
            cardBg: '#FFFBF2',
            cardBorder: '#D97706',
          };
    case 2: // Violet (#7C3AED) — double-dot corner badge
      return dark
        ? {
            fill: '#A78BFA',
            rim: '#EDE9FE',
            highlight: '#F5F3FF',
            stripedBg: 'rgba(167, 139, 250, 0.22)',
            stripe: '#DDD6FE',
            cardBg: '#21193A',
            cardBorder: '#A78BFA',
          }
        : {
            fill: '#7C3AED',
            rim: '#4C1D95',
            highlight: '#DDD6FE',
            stripedBg: 'rgba(124, 58, 237, 0.14)',
            stripe: '#7C3AED',
            cardBg: '#F9F6FF',
            cardBorder: '#7C3AED',
          };
  }
}

function describeCardAccessibility(card: PrismCard): string {
  const colorSpec = PRISM_COLOR_SPECS[card.color];
  const fillLabel = FILL_LABELS[card.fill].toLowerCase();
  const shapeLabel = SHAPE_LABELS[card.shape].toLowerCase();
  return `${card.count} ${fillLabel} ${colorSpec.name.toLowerCase()} ${shapeLabel}${card.count > 1 ? 's' : ''} (${colorSpec.cueLabel})`;
}

/**
 * Single geometric prism glyph centered in a `28x28` local coordinate space.
 * Supports solid facets, 45-degree diagonal-striped SVG `<Pattern>`, and bold hollow outlines.
 */
function PrismGlyphPrimitive({
  shape,
  fill,
  palette,
  stripePatternId,
}: {
  shape: PrismShape;
  fill: PrismFill;
  palette: PrismVisualPalette;
  stripePatternId: string;
}) {
  const fillPaint =
    fill === 'solid'
      ? palette.fill
      : fill === 'striped'
        ? `url(#${stripePatternId})`
        : 'none';
  const strokeWidth = fill === 'hollow' ? 2.9 : 1.9;

  switch (shape) {
    case 'diamond':
      return (
        <>
          <Polygon
            points="14,2 25.5,14 14,26 2.5,14"
            fill={fillPaint}
            stroke={palette.rim}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
          {fill === 'solid' ? (
            <Polygon
              points="14,6 20,14 14,14 8,14"
              fill={palette.highlight}
              opacity={0.44}
            />
          ) : null}
        </>
      );

    case 'circle':
      return (
        <>
          <Circle
            cx={14}
            cy={14}
            r={10.5}
            fill={fillPaint}
            stroke={palette.rim}
            strokeWidth={strokeWidth}
          />
          {fill === 'solid' ? (
            <Circle cx={10.8} cy={10.4} r={2.8} fill={palette.highlight} opacity={0.48} />
          ) : null}
        </>
      );

    case 'triangle':
      return (
        <>
          <Polygon
            points="14,2.8 25,23.5 3,23.5"
            fill={fillPaint}
            stroke={palette.rim}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
          {fill === 'solid' ? (
            <Polygon
              points="14,7.8 19.2,17.8 8.8,17.8"
              fill={palette.highlight}
              opacity={0.42}
            />
          ) : null}
        </>
      );
  }
}

/**
 * Crisp Crystal Foundry SVG Prism Card (`112x80` viewBox) with CVD frame cues:
 *  - Color 0 (Teal): solid frame border
 *  - Color 1 (Amber): dashed frame border
 *  - Color 2 (Violet): solid frame + double-dot corner badge
 */
function PrismCardSvg({
  card,
  width = 100,
  height = 72,
  t,
}: {
  card: PrismCard;
  width?: number;
  height?: number;
  t: BrioTheme;
}) {
  const reactId = useId();
  const stripePatternId = useMemo(
    () => `prism-stripe-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`,
    [reactId],
  );
  const palette = getPrismPalette(card.color, t.dark);
  const colorSpec = PRISM_COLOR_SPECS[card.color];

  const placements = useMemo(() => {
    if (card.count === 1) {
      return [{ cx: 56, cy: 40, scale: 1.48 }];
    }
    if (card.count === 2) {
      return [
        { cx: 36, cy: 40, scale: 1.15 },
        { cx: 76, cy: 40, scale: 1.15 },
      ];
    }
    return [
      { cx: 24, cy: 41, scale: 0.94 },
      { cx: 56, cy: 41, scale: 0.94 },
      { cx: 88, cy: 41, scale: 0.94 },
    ];
  }, [card.count]);

  return (
    <View
      accessible
      accessibilityLabel={describeCardAccessibility(card)}
      style={[styles.cardSvgWrap, { width, height }]}>
      <Svg width={width} height={height} viewBox="0 0 112 80">
        <Defs>
          <Pattern
            id={stripePatternId}
            width={6}
            height={6}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)">
            <Rect x={0} y={0} width={6} height={6} fill={palette.stripedBg} />
            <Line
              x1={0}
              y1={0}
              x2={0}
              y2={6}
              stroke={palette.stripe}
              strokeWidth={2.5}
            />
          </Pattern>
        </Defs>

        {/* Card plate with colorblind-safe border cue */}
        <Rect
          x={2.5}
          y={2.5}
          width={107}
          height={75}
          rx={12}
          fill={palette.cardBg}
          stroke={palette.cardBorder}
          strokeWidth={colorSpec.borderCue === 'dashed' ? 2.4 : 2.2}
          strokeDasharray={colorSpec.borderCue === 'dashed' ? '6,4' : undefined}
        />

        {/* Violet double-dot corner badge (non-color CVD identity) */}
        {colorSpec.borderCue === 'double-dot' ? (
          <G>
            <Circle cx={92} cy={12} r={2.8} fill={palette.cardBorder} />
            <Circle cx={100} cy={12} r={2.8} fill={palette.cardBorder} />
          </G>
        ) : null}

        {placements.map((pos, idx) => (
          <G
            key={idx}
            transform={`translate(${pos.cx}, ${pos.cy}) scale(${pos.scale}) translate(-14, -14)`}>
            <PrismGlyphPrimitive
              shape={card.shape}
              fill={card.fill}
              palette={palette}
              stripePatternId={stripePatternId}
            />
          </G>
        ))}
      </Svg>
    </View>
  );
}

/**
 * Crystal Foundry Trio Stage: Card A + Card B + Glowing `[ ? ]` third slot.
 */
function PrismTrioStage({
  cardA,
  cardB,
  solution,
  feedbackKind,
  compact = false,
  stageTestID,
  slotTestID,
  t,
}: {
  cardA: PrismCard;
  cardB: PrismCard;
  solution: PrismCard;
  feedbackKind: RoundFeedbackKind | null;
  compact?: boolean;
  stageTestID: string;
  slotTestID: string;
  t: BrioTheme;
}) {
  const frameBg = t.dark ? '#131A36' : '#F6F3FC';
  const frameBorder = t.dark ? 'rgba(167, 139, 250, 0.34)' : '#D6CBEF';
  const frameLip = t.dark ? '#090D22' : '#B5A3DE';

  const slotBg =
    feedbackKind === 'correct'
      ? t.mintSoft
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralSoft
        : t.dark
          ? '#1E2750'
          : '#EFE8FD';
  const slotBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? '#A78BFA'
          : '#7C3AED';
  const questionInk = t.dark ? '#EDE9FE' : '#5B21B6';

  const cardWidth = compact ? 84 : 94;
  const cardHeight = compact ? 62 : 70;

  return (
    <View
      testID={stageTestID}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          backgroundColor: frameBg,
          borderColor: frameBorder,
          borderBottomColor: frameLip,
        },
      ]}>
      <View style={styles.trioRow}>
        <View style={styles.trioSlotWrap}>
          <PrismCardSvg card={cardA} width={cardWidth} height={cardHeight} t={t} />
        </View>

        <View style={styles.trioSlotWrap}>
          <PrismCardSvg card={cardB} width={cardWidth} height={cardHeight} t={t} />
        </View>

        <View
          testID={slotTestID}
          style={[
            styles.missingSlot,
            {
              width: cardWidth,
              height: cardHeight,
              backgroundColor: slotBg,
              borderColor: slotBorder,
              borderStyle: feedbackKind === null ? 'dashed' : 'solid',
            },
          ]}>
          {feedbackKind !== null ? (
            <PrismCardSvg card={solution} width={cardWidth} height={cardHeight} t={t} />
          ) : (
            <Text
              style={[
                styles.missingQuestion,
                compact ? styles.missingQuestionCompact : null,
                { color: questionInk, fontFamily: BrioFonts.monoBold },
              ]}>
              ?
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

type OptionTone = 'idle' | 'correct' | 'wrong' | 'hint';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

function CandidateCardButton({
  card,
  index,
  onPress,
  disabled,
  tone = 'idle',
  reducedMotion,
  buttonTestID,
  t,
}: {
  card: PrismCard;
  index: number;
  onPress: (optionIndex: number) => void;
  disabled: boolean;
  tone?: OptionTone;
  reducedMotion: boolean;
  buttonTestID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));

  const palette = useMemo(() => {
    if (tone === 'correct' || tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        badgeBg: t.mint,
        badgeInk: '#FFFFFF',
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coralSoft,
        border: t.coral,
        lip: t.coralLip,
        badgeBg: t.coral,
        badgeInk: '#FFFFFF',
      };
    }
    return {
      bg: t.dark ? '#1B254D' : '#FFFFFF',
      border: t.dark ? 'rgba(167, 139, 250, 0.28)' : '#D5D8E8',
      lip: t.dark ? '#0B1028' : '#B5BCD6',
      badgeBg: t.dark ? 'rgba(167, 139, 250, 0.22)' : '#EFEAFD',
      badgeInk: t.dark ? '#EDE9FE' : '#5B21B6',
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Option ${OPTION_LETTERS[index]}: ${describeCardAccessibility(card)}`}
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
        onPress(index);
      }}
      style={styles.candidateTouchWrap}>
      <Animated.View
        style={[
          styles.candidateFace,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <View
          style={[
            styles.optionBadge,
            { backgroundColor: palette.badgeBg, pointerEvents: 'none' },
          ]}>
          <Text
            style={[
              styles.optionBadgeText,
              { color: palette.badgeInk, fontFamily: BrioFonts.monoBold },
            ]}>
            {OPTION_LETTERS[index]}
          </Text>
        </View>
        <PrismCardSvg card={card} width={104} height={72} t={t} />
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2x2 Grid of 4 sculpted SVG candidate prism cards (`minHeight >= 84`).
 */
function CandidateCardGrid({
  options,
  onSelect,
  disabled,
  chosenIndex,
  expectedIndex,
  feedbackKind,
  reducedMotion,
  testIdPrefix,
  t,
}: {
  options: readonly [PrismCard, PrismCard, PrismCard, PrismCard];
  onSelect: (optionIndex: number) => void;
  disabled: boolean;
  chosenIndex: number | null;
  expectedIndex: number | null;
  feedbackKind: RoundFeedbackKind | null;
  reducedMotion: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (idx: number): OptionTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return idx === chosenIndex ? 'correct' : 'idle';
    }
    if (idx === chosenIndex) return 'wrong';
    if (idx === expectedIndex) return 'hint';
    return 'idle';
  };

  return (
    <View testID={testId(GAME_ID, testIdPrefix)} style={styles.candidateGrid}>
      {options.map((card, idx) => (
        <CandidateCardButton
          key={`${idx}-${cardSignature(card)}`}
          card={card}
          index={idx}
          onPress={onSelect}
          disabled={disabled}
          tone={toneFor(idx)}
          reducedMotion={reducedMotion}
          buttonTestID={testId(GAME_ID, testIdPrefix, String(idx))}
          t={t}
        />
      ))}
    </View>
  );
}

interface TutorialStepSpec {
  readonly prompt: string;
  readonly cardA: PrismCard;
  readonly cardB: PrismCard;
  readonly solution: PrismCard;
  readonly options: readonly [PrismCard, PrismCard, PrismCard, PrismCard];
  readonly expectedIndex: number;
}

const TUTORIAL_STEPS: readonly TutorialStepSpec[] = [
  {
    prompt:
      'Step 1: Every attribute must be all-same or all-different. Match shape, fill & teal, and complete count 1 → 2 → 3.',
    cardA: { shape: 'diamond', count: 1, fill: 'solid', color: 0 },
    cardB: { shape: 'diamond', count: 2, fill: 'solid', color: 0 },
    solution: { shape: 'diamond', count: 3, fill: 'solid', color: 0 },
    options: [
      { shape: 'diamond', count: 3, fill: 'striped', color: 0 },
      { shape: 'diamond', count: 3, fill: 'solid', color: 0 },
      { shape: 'diamond', count: 3, fill: 'solid', color: 1 },
      { shape: 'circle', count: 3, fill: 'solid', color: 0 },
    ],
    expectedIndex: 1,
  },
  {
    prompt:
      'Step 2: When two cards differ in all 4 attributes, pick the unique card with the remaining value in every attribute.',
    cardA: { shape: 'circle', count: 1, fill: 'solid', color: 0 },
    cardB: { shape: 'triangle', count: 2, fill: 'striped', color: 1 },
    solution: { shape: 'diamond', count: 3, fill: 'hollow', color: 2 },
    options: [
      { shape: 'diamond', count: 3, fill: 'solid', color: 2 },
      { shape: 'diamond', count: 3, fill: 'hollow', color: 1 },
      { shape: 'diamond', count: 3, fill: 'hollow', color: 2 },
      { shape: 'circle', count: 3, fill: 'hollow', color: 2 },
    ],
    expectedIndex: 2,
  },
];

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`.
 */
function PrismTrioTutorial({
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
  const [attempt, setAttempt] = useState<{ index: number; correct: boolean } | null>(null);

  const demo = TUTORIAL_STEPS[step];

  const handleSelect = useCallback(
    (optionIndex: number) => {
      if (attempt?.correct) return;
      const correct = optionIndex === demo.expectedIndex;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ index: optionIndex, correct });
    },
    [attempt?.correct, demo.expectedIndex],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact SET! Same shape, solid fill & teal, with counts 1, 2, 3.',
          actionLabel: 'Next Trio',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Keep solid teal diamonds and complete count 1, 2 → 3.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Mastered! 3 hollow violet diamonds completes all 4 all-different rules.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message:
        'All 4 attributes differ: pick 3 (count), hollow (fill), violet double-dot (color), diamond (shape).',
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

      <PrismTrioStage
        cardA={demo.cardA}
        cardB={demo.cardB}
        solution={demo.solution}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        stageTestID={testId(GAME_ID, 'tutorial-stage')}
        slotTestID={testId(GAME_ID, 'tutorial-missing')}
        t={t}
      />

      <CandidateCardGrid
        options={demo.options}
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenIndex={attempt?.index ?? null}
        expectedIndex={attempt ? demo.expectedIndex : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        reducedMotion={reducedMotion}
        testIdPrefix="tutorial-option"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function PrismTrioScreen(props: PrismTrioScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    prismTrioReducer,
    undefined,
    createInitialPrismTrioState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof prismTrioReducer>[1]) => {
    const current = stateRef.current;
    const next = prismTrioReducer(current, action);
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

  const [stageScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: PrismRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.95);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 380,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, stageScale, state.phase, state.roundIndex]);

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
          roundLimitMs: state.config.roundLimitMs,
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
          maxStreak: state.stats.maxStreak,
          meanCorrectRtMs: finalSummary.meanCorrectRtMs,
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

  const handleSelectOption = useCallback(
    (optionIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', optionIndex, nowMs: clock.now() });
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
      if (idx >= 0 && idx < currentRound.options.length) {
        event.preventDefault();
        handleSelectOption(idx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentRound, handleSelectOption, state.paused, state.phase]);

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

  const liveMeanRt = state.stats.meanCorrectRtMs;
  const timerProgress =
    currentRound && currentRound.roundLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.roundLimitMs))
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
        <PrismTrioTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak + Tier + Mean correct RT */}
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
              <Sparkles size={14} color={t.domains.logic.accent} strokeWidth={2.3} />
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                T{currentRound.tierLevel + 1}/{PRISM_ADAPTIVE_LEVELS.length}
              </Text>
            </View>

            <View
              testID={testId(GAME_ID, 'mean-rt-badge')}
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

          {/* Crystal Foundry Trio Stage: Card A + Card B + [ ? ] */}
          <Animated.View
            style={[
              styles.stageWrap,
              { transform: [{ scale: stageScale }, { translateX: shakeX }] },
            ]}>
            <PrismTrioStage
              cardA={currentRound.cardA}
              cardB={currentRound.cardB}
              solution={currentRound.solution}
              feedbackKind={state.lastFeedback?.kind ?? null}
              stageTestID={testId(GAME_ID, 'trio-stage')}
              slotTestID={testId(GAME_ID, 'missing-slot')}
              t={t}
            />
          </Animated.View>

          {/* Concise SET rule confirmation banner on feedback */}
          {state.lastFeedback !== null ? (
            <View
              testID={testId(GAME_ID, 'round-feedback')}
              style={[
                styles.feedbackCard,
                {
                  backgroundColor:
                    state.lastFeedback.kind === 'correct' ? t.mintSoft : t.coralSoft,
                  borderColor:
                    state.lastFeedback.kind === 'correct' ? t.mint : t.coral,
                },
              ]}>
              <View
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
              <Text
                testID={testId(GAME_ID, 'rule-explanation')}
                style={[
                  styles.ruleExplanationText,
                  {
                    color:
                      state.lastFeedback.kind === 'correct' ? t.mintText : t.coralText,
                    fontFamily: BrioFonts.semibold,
                  },
                ]}>
                {state.lastFeedback.ruleExplanation}
              </Text>
            </View>
          ) : null}

          {/* 2x2 Grid of 4 Sculpted Candidate Prism Cards */}
          <CandidateCardGrid
            options={currentRound.options}
            onSelect={handleSelectOption}
            disabled={state.phase !== 'playing' || state.paused}
            chosenIndex={state.lastFeedback?.chosenIndex ?? null}
            expectedIndex={state.lastFeedback?.expectedIndex ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            reducedMotion={reducedMotion}
            testIdPrefix="option"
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
            label="Mean RT"
            value={
              summary.meanCorrectRtMs !== null
                ? `${(summary.meanCorrectRtMs / 1000).toFixed(2)}s`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          <StatRow
            label="Best streak"
            value={String(summary.maxStreak)}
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
  stageWrap: {
    alignItems: 'center',
  },
  stageFrame: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 4,
    paddingVertical: 14,
    paddingHorizontal: 10,
  },
  stageFrameCompact: {
    maxWidth: 300,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 16,
  },
  trioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  trioSlotWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missingSlot: {
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  missingQuestion: {
    fontSize: 28,
    fontWeight: '800',
  },
  missingQuestionCompact: {
    fontSize: 24,
  },
  cardSvgWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackCard: {
    borderRadius: 14,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  ruleExplanationText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  candidateGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 2,
  },
  candidateTouchWrap: {
    width: '48%',
    minHeight: CANDIDATE_MIN_HEIGHT,
  },
  candidateFace: {
    width: '100%',
    minHeight: CANDIDATE_MIN_HEIGHT,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  optionBadge: {
    position: 'absolute',
    top: 6,
    left: 7,
    minWidth: 20,
    height: 20,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    zIndex: 1,
  },
  optionBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  tutorialPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
