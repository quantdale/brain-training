/**
 * Glyph Shift — Number-Letter Task Switching game screen
 * (Rogers & Monsell, 1995).
 *
 *  - Sculpted Aurora Peaks 2×2 quadrant stage:
 *      • Top Row (`top-left`, `top-right`): LETTER · VOWEL / CONSONANT (amethyst/violet)
 *      • Bottom Row (`bottom-left`, `bottom-right`): NUMBER · ODD / EVEN (aurora teal)
 *  - Each trial illuminates a single quadrant with an unambiguous letter–digit pair.
 *  - Two dual-labeled tactile 3D response paddles (`minHeight: 68`, `onPressIn`
 *    with double-fire guard): Left = VOWEL / ODD, Right = CONSONANT / EVEN.
 *  - Surfaces explicit Switch-Cost telemetry (`meanSwitchCorrectRt - meanStayCorrectRt`)
 *    and drives a 7-level 3-up/1-down adaptive staircase via `@/sdk/adaptive`.
 */
import { Check, Flame, Timer, X } from 'lucide-react-native';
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
  Defs,
  LinearGradient,
  Path,
  Rect,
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
  computeSessionSummary,
  createInitialGlyphShiftState,
  glyphShiftReducer,
  meanOf,
  taskRuleForQuadrant,
  type GlyphDigit,
  type GlyphLetter,
  type GlyphShiftRound,
  type Quadrant,
  type ResponseSide,
  type RoundFeedbackKind,
  type TaskRule,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 260;
const MISS_FEEDBACK_MS = 460;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface GlyphShiftScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Sculpted Aurora Peaks 2×2 quadrant frame.
 * Uses unique `gradientPrefix` so live stage and tutorial never share SVG ids.
 */
function AuroraGridStage({
  activeQuadrant,
  letter,
  digit,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  activeQuadrant: Quadrant;
  letter: GlyphLetter;
  digit: GlyphDigit;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const activeRule = taskRuleForQuadrant(activeQuadrant);
  const skyGradId = `${gradientPrefix}-sky`;
  const auroraTopId = `${gradientPrefix}-aurora-top`;
  const auroraBotId = `${gradientPrefix}-aurora-bot`;

  const letterAccent = t.domains.flexibility.accent;
  const letterLip = t.domains.flexibility.lip;
  const letterSoft = t.domains.flexibility.soft;
  const letterSoftText = t.domains.flexibility.softText;

  const numberAccent = t.domains.speed.accent;
  const numberLip = t.domains.speed.lip;
  const numberSoft = t.domains.speed.soft;
  const numberSoftText = t.domains.speed.softText;

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : activeRule === 'letter'
          ? letterAccent
          : numberAccent;

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : activeRule === 'letter'
          ? letterLip
          : numberLip;

  const skyTop = t.dark ? '#11163A' : '#EFE9FA';
  const skyMid = t.dark ? '#162049' : '#E7F1F8';
  const skyLow = t.dark ? '#0E2942' : '#D9F0F3';
  const peakBack = t.dark ? '#1A2454' : '#C3BCE2';
  const peakFront = t.dark ? '#0D1736' : '#A9CAD8';

  const renderCell = (quadrant: Quadrant, zone: TaskRule) => {
    const isActive = activeQuadrant === quadrant;
    const zoneAccent = zone === 'letter' ? letterAccent : numberAccent;
    const zoneLip = zone === 'letter' ? letterLip : numberLip;
    const isLetterZone = zone === 'letter';

    const activeBg =
      feedbackKind === 'correct' && isActive
        ? t.mintSoft
        : (feedbackKind === 'wrong' || feedbackKind === 'timeout') && isActive
          ? t.coralSoft
          : t.dark
            ? isLetterZone
              ? 'rgba(42, 29, 84, 0.94)'
              : 'rgba(13, 52, 66, 0.94)'
            : '#FFFDF9';

    const activeBorder =
      feedbackKind === 'correct' && isActive
        ? t.mint
        : (feedbackKind === 'wrong' || feedbackKind === 'timeout') && isActive
          ? t.coral
          : zoneAccent;

    const activeBottomLip =
      feedbackKind === 'correct' && isActive
        ? t.mintLip
        : (feedbackKind === 'wrong' || feedbackKind === 'timeout') && isActive
          ? t.coralLip
          : zoneLip;

    return (
      <View
        key={quadrant}
        testID={testId(GAME_ID, compact ? 'tutorial-cell' : 'cell', quadrant)}
        accessibilityState={{ selected: isActive }}
        style={[
          styles.quadrantCell,
          compact ? styles.quadrantCellCompact : null,
          isActive
            ? {
                backgroundColor: activeBg,
                borderColor: activeBorder,
                borderBottomColor: activeBottomLip,
                borderWidth: 2,
                borderBottomWidth: 4,
              }
            : {
                backgroundColor: t.dark
                  ? 'rgba(16, 25, 58, 0.42)'
                  : 'rgba(255, 255, 255, 0.42)',
                borderColor: t.dark
                  ? 'rgba(168, 200, 255, 0.14)'
                  : 'rgba(116, 108, 150, 0.18)',
                borderWidth: 1,
                borderBottomWidth: 1,
              },
        ]}>
        {isActive ? (
          <View
            style={styles.pairRow}
            testID={testId(GAME_ID, compact ? 'tutorial-active-pair' : 'active-pair')}>
            <Text
              style={[
                styles.glyphChar,
                compact ? styles.glyphCharCompact : null,
                {
                  color: t.ink,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              {letter}
            </Text>
            <Text
              style={[
                styles.glyphChar,
                compact ? styles.glyphCharCompact : null,
                {
                  color: t.ink,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              {digit}
            </Text>
          </View>
        ) : (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={[
              styles.idleDot,
              {
                backgroundColor: t.dark
                  ? 'rgba(180, 206, 255, 0.16)'
                  : 'rgba(92, 86, 128, 0.16)',
              },
            ]}
          />
        )}
      </View>
    );
  };

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-aurora-grid' : 'aurora-grid')}
      style={[
        styles.auroraFrame,
        compact ? styles.auroraFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          backgroundColor: skyMid,
        },
      ]}>
      {/* Painted Aurora Peaks atmospheric backdrop */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 320 232"
          preserveAspectRatio="xMidYMid slice">
          <Defs>
            <LinearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={skyTop} />
              <Stop offset="50%" stopColor={skyMid} />
              <Stop offset="100%" stopColor={skyLow} />
            </LinearGradient>
            <LinearGradient id={auroraTopId} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor="#8B5CF6" stopOpacity={t.dark ? 0.3 : 0.18} />
              <Stop offset="55%" stopColor="#C084FC" stopOpacity={t.dark ? 0.18 : 0.12} />
              <Stop offset="100%" stopColor="#6D42CC" stopOpacity={t.dark ? 0.28 : 0.16} />
            </LinearGradient>
            <LinearGradient id={auroraBotId} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor="#0EA5B7" stopOpacity={t.dark ? 0.26 : 0.16} />
              <Stop offset="55%" stopColor="#2DD4BF" stopOpacity={t.dark ? 0.18 : 0.12} />
              <Stop offset="100%" stopColor="#0A7B8A" stopOpacity={t.dark ? 0.28 : 0.18} />
            </LinearGradient>
          </Defs>

          <Rect x={0} y={0} width={320} height={232} fill={`url(#${skyGradId})`} />

          {/* Flowing Aurora Borealis ribbons */}
          <Path
            d="M 0 34 Q 82 10 162 38 T 320 26 L 320 76 Q 238 92 158 68 T 0 82 Z"
            fill={`url(#${auroraTopId})`}
          />
          <Path
            d="M 0 132 Q 94 114 176 142 T 320 126 L 320 184 Q 226 198 144 172 T 0 188 Z"
            fill={`url(#${auroraBotId})`}
          />

          {/* Distant Aurora mountain peaks along the base */}
          <Path
            d="M 0 212 L 42 182 L 88 204 L 142 174 L 198 202 L 254 178 L 320 208 L 320 232 L 0 232 Z"
            fill={peakBack}
            opacity={t.dark ? 0.45 : 0.34}
          />
          <Path
            d="M 0 222 L 66 194 L 122 214 L 184 190 L 244 212 L 292 194 L 320 212 L 320 232 L 0 232 Z"
            fill={peakFront}
            opacity={t.dark ? 0.56 : 0.32}
          />
        </Svg>
      </View>

      {/* TOP HALF — LETTER Zone (Amethyst / Violet) */}
      <View
        style={[
          styles.zoneBlock,
          {
            backgroundColor:
              activeRule === 'letter'
                ? hexAlpha(letterAccent, t.dark ? 0.14 : 0.08)
                : 'transparent',
          },
        ]}>
        <View
          testID={testId(GAME_ID, compact ? 'tutorial-banner-letter' : 'banner-letter')}
          style={[
            styles.zoneBanner,
            {
              backgroundColor: activeRule === 'letter' ? letterAccent : letterSoft,
              borderColor:
                activeRule === 'letter'
                  ? hexAlpha('#FFFFFF', 0.32)
                  : t.domains.flexibility.softBorder,
            },
          ]}>
          <Text
            style={[
              styles.zoneBannerText,
              {
                color: activeRule === 'letter' ? '#FFFFFF' : letterSoftText,
                fontFamily: BrioFonts.display,
              },
            ]}>
            LETTER · VOWEL / CONSONANT
          </Text>
        </View>
        <View style={styles.quadrantRow}>
          {renderCell('top-left', 'letter')}
          {renderCell('top-right', 'letter')}
        </View>
      </View>

      {/* Glowing Aurora Horizon Divider */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[
          styles.horizonDivider,
          {
            backgroundColor: t.dark
              ? 'rgba(186, 214, 255, 0.24)'
              : 'rgba(109, 66, 204, 0.20)',
          },
        ]}
      />

      {/* BOTTOM HALF — NUMBER Zone (Aurora Teal / Indigo) */}
      <View
        style={[
          styles.zoneBlock,
          {
            backgroundColor:
              activeRule === 'number'
                ? hexAlpha(numberAccent, t.dark ? 0.16 : 0.08)
                : 'transparent',
          },
        ]}>
        <View
          testID={testId(GAME_ID, compact ? 'tutorial-banner-number' : 'banner-number')}
          style={[
            styles.zoneBanner,
            {
              backgroundColor: activeRule === 'number' ? numberAccent : numberSoft,
              borderColor:
                activeRule === 'number'
                  ? hexAlpha('#FFFFFF', 0.32)
                  : t.domains.speed.softBorder,
            },
          ]}>
          <Text
            style={[
              styles.zoneBannerText,
              {
                color: activeRule === 'number' ? '#FFFFFF' : numberSoftText,
                fontFamily: BrioFonts.display,
              },
            ]}>
            NUMBER · ODD / EVEN
          </Text>
        </View>
        <View style={styles.quadrantRow}>
          {renderCell('bottom-left', 'number')}
          {renderCell('bottom-right', 'number')}
        </View>
      </View>

      {/* Instant emerald/coral feedback pill overlay */}
      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'round-feedback')}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.68)',
              },
            ]}>
            {feedbackKind === 'correct' ? (
              <Check size={14} color="#FFFFFF" strokeWidth={3} />
            ) : (
              <X size={14} color="#FFFFFF" strokeWidth={3} />
            )}
            <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackKind === 'correct'
                ? `+${pointsEarned ?? 0}`
                : feedbackKind === 'timeout'
                  ? "TIME'S UP"
                  : 'MISS'}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type PaddleFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Dual-labeled tactile 3D response paddle (`minHeight: 68`, `onPressIn` with
 * double-fire guard). Highlights the active half's rule crisply.
 */
function DualResponsePaddle({
  side,
  activeRule,
  onPress,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  side: ResponseSide;
  activeRule: TaskRule;
  onPress: (side: ResponseSide) => void;
  disabled: boolean;
  tone?: PaddleFeedbackTone;
  compact?: boolean;
  testID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  const letterLabel = side === 'left' ? 'VOWEL' : 'CONSONANT';
  const numberLabel = side === 'left' ? 'ODD' : 'EVEN';

  const letterActive = activeRule === 'letter';
  const numberActive = activeRule === 'number';

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.mintLip,
        primaryInk: t.mintOn,
        secondaryInk: hexAlpha('#FFFFFF', 0.78),
        pillBg: hexAlpha('#FFFFFF', 0.2),
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.coralLip,
        primaryInk: t.coralOn,
        secondaryInk: hexAlpha('#FFFFFF', 0.78),
        pillBg: hexAlpha('#FFFFFF', 0.2),
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        primaryInk: t.mintText,
        secondaryInk: t.inkSecondary,
        pillBg: hexAlpha(t.mint, 0.14),
      };
    }
    const activeSwatch = letterActive ? t.domains.flexibility : t.domains.speed;
    return {
      bg: t.dark ? '#18244E' : '#FFFDF9',
      border: activeSwatch.softBorder,
      lip: t.dark ? '#0A112A' : activeSwatch.lip,
      primaryInk: activeSwatch.softText,
      secondaryInk: t.inkMuted,
      pillBg: activeSwatch.soft,
    };
  }, [letterActive, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={
        letterActive
          ? `${letterLabel} (or ${numberLabel})`
          : `${numberLabel} (or ${letterLabel})`
      }
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        handledPressInRef.current = true;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 560,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
        onPress(side);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress(side);
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.paddleTouchWrap}>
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
        <View
          style={[
            styles.paddleLabelRow,
            letterActive ? { backgroundColor: palette.pillBg } : null,
          ]}>
          <Text
            style={[
              letterActive ? styles.paddlePrimaryText : styles.paddleSecondaryText,
              {
                color: letterActive ? palette.primaryInk : palette.secondaryInk,
                fontFamily: letterActive ? BrioFonts.display : BrioFonts.semibold,
              },
            ]}>
            {letterLabel}
          </Text>
        </View>
        <View
          style={[
            styles.paddleLabelRow,
            numberActive ? { backgroundColor: palette.pillBg } : null,
          ]}>
          <Text
            style={[
              numberActive ? styles.paddlePrimaryText : styles.paddleSecondaryText,
              {
                color: numberActive ? palette.primaryInk : palette.secondaryInk,
                fontFamily: numberActive ? BrioFonts.display : BrioFonts.semibold,
              },
            ]}>
            {numberLabel}
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Side-by-side dual response paddle bar.
 */
function DualResponsePaddles({
  activeRule,
  onAnswer,
  disabled,
  chosenSide,
  expectedSide,
  feedbackKind,
  compact = false,
  containerTestIdSegment,
  paddleTestIdSegment,
  t,
}: {
  activeRule: TaskRule;
  onAnswer: (side: ResponseSide) => void;
  disabled: boolean;
  chosenSide: ResponseSide | null;
  expectedSide: ResponseSide | null;
  feedbackKind: RoundFeedbackKind | null;
  compact?: boolean;
  containerTestIdSegment: string;
  paddleTestIdSegment: string;
  t: BrioTheme;
}) {
  const toneFor = (side: ResponseSide): PaddleFeedbackTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return side === chosenSide ? 'correct' : 'idle';
    }
    if (side === chosenSide) return 'wrong';
    if (side === expectedSide) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={styles.paddlesRow}
      testID={testId(GAME_ID, containerTestIdSegment)}>
      <DualResponsePaddle
        side="left"
        activeRule={activeRule}
        onPress={onAnswer}
        disabled={disabled}
        tone={toneFor('left')}
        compact={compact}
        testID={testId(GAME_ID, paddleTestIdSegment, 'left')}
        t={t}
      />
      <DualResponsePaddle
        side="right"
        activeRule={activeRule}
        onPress={onAnswer}
        disabled={disabled}
        tone={toneFor('right')}
        compact={compact}
        testID={testId(GAME_ID, paddleTestIdSegment, 'right')}
        t={t}
      />
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: `A 6` in top-left -> judge LETTER (`A` is Vowel -> Left)
 *  - Step 1: `A 6` in bottom-right -> judge NUMBER (`6` is Even -> Right)
 */
function GlyphShiftTutorial({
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
    side: ResponseSide;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        quadrant: 'top-left' as Quadrant,
        letter: 'A' as GlyphLetter,
        digit: '6' as GlyphDigit,
        expected: 'left' as ResponseSide,
        prompt: 'Top half = judge the LETTER. "A" is a Vowel — tap Left.',
      };
    }
    return {
      quadrant: 'bottom-right' as Quadrant,
      letter: 'A' as GlyphLetter,
      digit: '6' as GlyphDigit,
      expected: 'right' as ResponseSide,
      prompt: 'Bottom half = judge the NUMBER. "6" is Even — tap Right.',
    };
  }, [step]);

  const activeRule = taskRuleForQuadrant(demo.quadrant);

  const handleTap = useCallback(
    (side: ResponseSide) => {
      if (attempt?.correct) return;
      const correct = side === demo.expected;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ side, correct });
    },
    [attempt?.correct, demo.expected],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact match! Top half always judges the letter (Vowel or Consonant).',
          actionLabel: 'Try Bottom Half',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'In the top half, judge the letter "A" — it is a Vowel, so tap Left.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Same pair, new half, new rule! You are ready to shift.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'In the bottom half, judge the number "6" — it is Even, so tap Right.',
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

      <AuroraGridStage
        activeQuadrant={demo.quadrant}
        letter={demo.letter}
        digit={demo.digit}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={130}
        gradientPrefix={`tutorial-aurora-${step}`}
        compact
        t={t}
      />

      <DualResponsePaddles
        activeRule={activeRule}
        onAnswer={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenSide={attempt?.side ?? null}
        expectedSide={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        containerTestIdSegment="tutorial-paddles"
        paddleTestIdSegment="tutorial-paddle"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function GlyphShiftScreen(props: GlyphShiftScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    glyphShiftReducer,
    undefined,
    createInitialGlyphShiftState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof glyphShiftReducer>[1]) => {
    const current = stateRef.current;
    const next = glyphShiftReducer(current, action);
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

  const currentRound: GlyphShiftRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.96);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 440,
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

  // Brief pause-safe feedback beat before advancing to the next quadrant.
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
          scheduleMode: state.config.scheduleMode,
          switchRate: state.config.switchRate,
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
          switchCorrect: state.stats.switchCorrect,
          switchTotal: state.stats.switchTotal,
          switchAccuracy: finalSummary.switchAccuracy,
          stayCorrect: state.stats.stayCorrect,
          stayTotal: state.stats.stayTotal,
          stayAccuracy: finalSummary.stayAccuracy,
          letterCorrect: state.stats.letterCorrect,
          letterTotal: state.stats.letterTotal,
          numberCorrect: state.stats.numberCorrect,
          numberTotal: state.stats.numberTotal,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          meanSwitchCorrectRtMs: finalSummary.meanSwitchCorrectRtMs,
          meanStayCorrectRtMs: finalSummary.meanStayCorrectRtMs,
          switchCostMs: finalSummary.switchCostMs,
          adaptiveLevel: state.staircase.level,
          adaptiveReversals: state.staircase.reversals,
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
    state.config,
    state.difficulty,
    state.forced,
    state.forcedNormalized,
    state.phase,
    state.seed,
    state.sessionId,
    state.staircase.level,
    state.staircase.reversals,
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

  const handleAnswer = useCallback(
    (side: ResponseSide) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', side, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard Left/Right or A/D shortcuts for crisp desktop testing.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let side: ResponseSide | null = null;
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
        side = 'left';
      } else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') {
        side = 'right';
      }
      if (side !== null) {
        event.preventDefault();
        handleAnswer(side);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleAnswer, state.paused, state.phase]);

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
        <GlyphShiftTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Mean RT */}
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
                    color: state.stats.streak >= 3 ? t.amberText : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.stats.streak}
              </Text>
            </View>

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

          {/* Per-round countdown bar */}
          <View
            testID={testId(GAME_ID, 'round-timer-bar')}
            style={[styles.timerTrack, { backgroundColor: t.track }]}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${Math.round(timerProgress * 100)}%`,
                  backgroundColor: timerUrgent
                    ? t.coral
                    : currentRound.rule === 'letter'
                      ? t.domains.flexibility.accent
                      : t.domains.speed.accent,
                },
              ]}
            />
          </View>

          {/* Sculpted Aurora Peaks 2×2 Quadrant Grid */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <AuroraGridStage
              activeQuadrant={currentRound.quadrant}
              letter={currentRound.letter}
              digit={currentRound.digit}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-aurora"
              t={t}
            />
          </Animated.View>

          {/* Dual-Labeled Tactile 3D Response Paddles */}
          <DualResponsePaddles
            activeRule={currentRound.rule}
            onAnswer={handleAnswer}
            disabled={state.phase !== 'playing' || state.paused}
            chosenSide={state.lastFeedback?.chosenSide ?? null}
            expectedSide={state.lastFeedback?.expectedSide ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            containerTestIdSegment="paddles"
            paddleTestIdSegment="paddle"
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
            label="Mean reaction"
            value={summary.meanReactionMs !== null ? `${summary.meanReactionMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.switchCostMs !== null ? (
            <StatRow
              label="Switch cost"
              value={`${summary.switchCostMs >= 0 ? '+' : ''}${summary.switchCostMs} ms`}
              testID={testId(GAME_ID, 'result-switch-cost')}
            />
          ) : null}
          {summary.switchAccuracy !== null ? (
            <StatRow
              label="Switch accuracy"
              value={`${Math.round(summary.switchAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-switch-accuracy')}
            />
          ) : null}
          {summary.stayAccuracy !== null ? (
            <StatRow
              label="Stay accuracy"
              value={`${Math.round(summary.stayAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-stay-accuracy')}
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
  timerTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  auroraFrame: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 2,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  auroraFrameCompact: {
    borderRadius: 18,
  },
  zoneBlock: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  zoneBanner: {
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  zoneBannerText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  horizonDivider: {
    height: 1.5,
    width: '100%',
  },
  quadrantRow: {
    flexDirection: 'row',
    gap: 10,
  },
  quadrantCell: {
    flex: 1,
    minHeight: 74,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quadrantCellCompact: {
    minHeight: 58,
    borderRadius: 14,
  },
  pairRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  glyphChar: {
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  glyphCharCompact: {
    fontSize: 25,
    lineHeight: 30,
  },
  idleDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    top: 10,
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
  paddlesRow: {
    flexDirection: 'row',
    gap: 12,
    paddingTop: 2,
  },
  paddleTouchWrap: {
    flex: 1,
    minHeight: 68,
  },
  paddleFace: {
    minHeight: 68,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  paddleFaceCompact: {
    minHeight: 68,
    borderRadius: 16,
  },
  paddleLabelRow: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 999,
  },
  paddlePrimaryText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  paddleSecondaryText: {
    fontSize: 11.5,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
