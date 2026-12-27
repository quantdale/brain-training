/**
 * Reverse Trail — Direction-Reversing Motor-Order Inhibition screen
 * (`flexibility-go-reverse`).
 *
 *  - Sculpted Aurora Peaks Stage with colorblind-safe Direction Banner:
 *      • `ascending`: solid teal badge `LOW → HIGH ↑` (circle emblem)
 *      • `descending`: dashed crimson/amber badge `HIGH → LOW ↓` (diamond emblem)
 *      • `FLIP!` pill badge whenever the direction reverses from the prior round.
 *  - Sculpted integer stepping stone buttons (`minHeight: Math.max(MIN_TOUCH_TARGET, 60)`,
 *    `tabular-nums`, wrapping cleanly in 3 / 2×2 / 3+2 rows at 360×640).
 *  - Valid taps illuminate each stone in emerald with its order step (`1, 2, ...`);
 *    out-of-order taps trigger a crisp crimson miss and record perseveration errors.
 *  - Drives a 7-level `2-up-1-down` adaptive staircase via `@/sdk/adaptive` and
 *    persists live `challengeRating` through `persistStudioGameSession`.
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
  Circle,
  Defs,
  LinearGradient,
  Path,
  Polygon,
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
  DIRECTION_DESCRIPTORS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialReverseTrailState,
  meanOf,
  reverseTrailReducer,
  type ReverseTrailRound,
  type RoundFeedbackKind,
  type TrailDirection,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 320;
const MISS_FEEDBACK_MS = 580;
const STONE_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 60);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface ReverseTrailScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Format signed integers with a crisp typographic minus sign for readability.
 */
function formatStoneNumber(value: number): string {
  return value < 0 ? `−${Math.abs(value)}` : String(value);
}

/**
 * Split 3, 4, or 5 stones into clean balanced rows that wrap gracefully at 360×640:
 *  - 3 stones -> [3]
 *  - 4 stones -> [2, 2]
 *  - 5 stones -> [3, 2]
 */
function stoneRowsFor(stones: readonly number[]): readonly (readonly number[])[] {
  if (stones.length <= 3) return [stones];
  if (stones.length === 4) return [stones.slice(0, 2), stones.slice(2, 4)];
  return [stones.slice(0, 3), stones.slice(3)];
}

/**
 * Colorblind-safe geometric direction emblem:
 *  - `ascending`: solid circle with upward arrow
 *  - `descending`: dashed diamond with downward arrow
 */
function DirectionEmblem({
  direction,
  color,
}: {
  direction: TrailDirection;
  color: string;
}) {
  if (direction === 'ascending') {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Circle
          cx={12}
          cy={12}
          r={10}
          fill={hexAlpha(color, 0.2)}
          stroke={color}
          strokeWidth={2}
        />
        <Path
          d="M 12 17 L 12 7 M 8 11 L 12 7 L 16 11"
          fill="none"
          stroke={color}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Polygon
        points="12,1.8 22.2,12 12,22.2 1.8,12"
        fill={hexAlpha(color, 0.2)}
        stroke={color}
        strokeWidth={1.8}
        strokeDasharray="3.2 2.2"
        strokeLinejoin="round"
      />
      <Path
        d="M 12 7 L 12 17 M 8 13 L 12 17 L 16 13"
        fill="none"
        stroke={color}
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

type StoneVisualTone = 'idle' | 'cleared' | 'wrong' | 'hint';

/**
 * Sculpted tactile stepping stone button (`minHeight: Math.max(MIN_TOUCH_TARGET, 60)`).
 */
function SteppingStoneButton({
  value,
  orderStep,
  tone,
  accentColor,
  lipColor,
  disabled,
  compact = false,
  onPress,
  buttonTestID,
  orderTestID,
  t,
}: {
  value: number;
  orderStep: number | null;
  tone: StoneVisualTone;
  accentColor: string;
  lipColor: string;
  disabled: boolean;
  compact?: boolean;
  onPress: (value: number) => void;
  buttonTestID: string;
  orderTestID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  const palette = useMemo(() => {
    if (tone === 'cleared') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.42),
        lip: t.mintLip,
        ink: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.42),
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
      bg: t.dark ? '#18244E' : '#FFFDF9',
      border: hexAlpha(accentColor, t.dark ? 0.52 : 0.36),
      lip: t.dark ? '#0A112A' : lipColor,
      ink: t.ink,
    };
  }, [accentColor, lipColor, t, tone]);

  const labelSuffix =
    orderStep !== null ? `, cleared step ${orderStep}` : tone === 'wrong' ? ', wrong order' : '';

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Stone ${value}${labelSuffix}`}
      accessibilityState={{ disabled, selected: orderStep !== null }}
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
        onPress(value);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress(value);
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.stoneTouchWrap}>
      <Animated.View
        style={[
          styles.stoneFace,
          compact ? styles.stoneFaceCompact : null,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        {orderStep !== null ? (
          <View
            testID={orderTestID}
            style={[
              styles.orderBadge,
              {
                backgroundColor: 'rgba(255, 255, 255, 0.24)',
                borderColor: 'rgba(255, 255, 255, 0.5)',
              },
            ]}>
            <Text
              style={[
                styles.orderBadgeText,
                { color: palette.ink, fontFamily: BrioFonts.monoBold },
              ]}>
              {orderStep}
            </Text>
          </View>
        ) : null}

        <Text
          style={[
            styles.stoneValueText,
            compact ? styles.stoneValueTextCompact : null,
            {
              color: palette.ink,
              fontFamily: BrioFonts.monoBold,
            },
          ]}>
          {formatStoneNumber(value)}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Sculpted Aurora Peaks Stage with Colorblind-Safe Direction Banner + Stepping Stones.
 */
function AuroraReverseTrailStage({
  direction,
  stones,
  tappedStones,
  isDirectionFlip,
  feedbackKind,
  wrongStone,
  expectedStone,
  isPerseveration,
  pointsEarned,
  disabled,
  onTapStone,
  gradientPrefix,
  compact = false,
  t,
}: {
  direction: TrailDirection;
  stones: readonly number[];
  tappedStones: readonly number[];
  isDirectionFlip: boolean;
  feedbackKind: RoundFeedbackKind | null;
  wrongStone: number | null;
  expectedStone: number | null;
  isPerseveration: boolean;
  pointsEarned?: number;
  disabled: boolean;
  onTapStone: (value: number) => void;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const isDescending = direction === 'descending';
  const descriptor = DIRECTION_DESCRIPTORS[direction];

  const accentColor = isDescending ? t.coral : t.domains.speed.accent;
  const lipColor = isDescending ? t.coralLip : t.domains.speed.lip;
  const onAccent = isDescending ? t.coralOn : t.domains.speed.onAccent;
  const bannerBg = isDescending
    ? t.dark
      ? 'rgba(58, 22, 34, 0.9)'
      : t.coralSoft
    : t.dark
      ? 'rgba(14, 42, 54, 0.9)'
      : t.domains.speed.soft;
  const bannerBorder = isDescending
    ? hexAlpha(t.coral, t.dark ? 0.72 : 0.58)
    : t.domains.speed.softBorder;

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : accentColor;
  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : lipColor;

  const skyGradId = `${gradientPrefix}-sky`;
  const auroraTopId = `${gradientPrefix}-aurora-top`;
  const auroraLowId = `${gradientPrefix}-aurora-low`;

  const skyTop = t.dark ? '#11163A' : '#EFE9FA';
  const skyMid = t.dark ? '#162049' : '#E9EFF9';
  const skyLow = t.dark ? '#122645' : '#DEF0F4';
  const peakBack = t.dark ? '#1B2556' : '#C3BCE2';
  const peakFront = t.dark ? '#0E1838' : '#A9CAD8';

  const rows = stoneRowsFor(stones);

  const toneForStone = (val: number): StoneVisualTone => {
    if (tappedStones.includes(val)) return 'cleared';
    if (feedbackKind === 'wrong' && wrongStone === val) return 'wrong';
    if (
      (feedbackKind === 'wrong' || feedbackKind === 'timeout') &&
      expectedStone === val
    ) {
      return 'hint';
    }
    return 'idle';
  };

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-aurora-stage' : 'aurora-stage')}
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
          viewBox="0 0 320 260"
          preserveAspectRatio="xMidYMid slice">
          <Defs>
            <LinearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={skyTop} />
              <Stop offset="55%" stopColor={skyMid} />
              <Stop offset="100%" stopColor={skyLow} />
            </LinearGradient>
            <LinearGradient id={auroraTopId} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor={accentColor} stopOpacity={t.dark ? 0.34 : 0.2} />
              <Stop offset="55%" stopColor="#C084FC" stopOpacity={t.dark ? 0.2 : 0.12} />
              <Stop offset="100%" stopColor={accentColor} stopOpacity={t.dark ? 0.28 : 0.18} />
            </LinearGradient>
            <LinearGradient id={auroraLowId} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor="#0EA5B7" stopOpacity={t.dark ? 0.22 : 0.14} />
              <Stop offset="55%" stopColor="#2DD4BF" stopOpacity={t.dark ? 0.16 : 0.1} />
              <Stop offset="100%" stopColor="#F59E0B" stopOpacity={t.dark ? 0.22 : 0.14} />
            </LinearGradient>
          </Defs>

          <Rect x={0} y={0} width={320} height={260} fill={`url(#${skyGradId})`} />

          <Path
            d="M 0 34 Q 86 10 164 38 T 320 24 L 320 82 Q 234 98 156 70 T 0 86 Z"
            fill={`url(#${auroraTopId})`}
          />
          <Path
            d="M 0 156 Q 98 136 180 162 T 320 148 L 320 206 Q 222 220 142 196 T 0 212 Z"
            fill={`url(#${auroraLowId})`}
          />

          <Path
            d="M 0 240 L 46 210 L 94 232 L 148 202 L 204 230 L 260 208 L 320 236 L 320 260 L 0 260 Z"
            fill={peakBack}
            opacity={t.dark ? 0.45 : 0.34}
          />
          <Path
            d="M 0 250 L 70 222 L 128 242 L 190 218 L 248 240 L 296 222 L 320 240 L 320 260 L 0 260 Z"
            fill={peakFront}
            opacity={t.dark ? 0.56 : 0.32}
          />
        </Svg>
      </View>

      {/* Colorblind-safe Aurora Direction Banner */}
      <View
        testID={testId(GAME_ID, compact ? 'tutorial-direction-banner' : 'direction-banner')}
        accessibilityRole="text"
        accessibilityLabel={`${descriptor.badgeLabel}. ${descriptor.shortRule}${isDirectionFlip ? '. Direction flipped' : ''}`}
        style={[
          styles.directionBanner,
          compact ? styles.directionBannerCompact : null,
          {
            backgroundColor: bannerBg,
            borderColor: bannerBorder,
            borderBottomColor: lipColor,
            borderStyle: isDescending ? 'dashed' : 'solid',
          },
        ]}>
        <View style={styles.directionBannerRow}>
          <View
            testID={testId(GAME_ID, compact ? 'tutorial-direction-badge' : 'direction-badge')}
            style={[
              styles.directionBadge,
              {
                backgroundColor: accentColor,
                borderColor: isDescending ? t.amber : hexAlpha('#FFFFFF', 0.35),
                borderStyle: isDescending ? 'dashed' : 'solid',
              },
            ]}>
            <DirectionEmblem direction={direction} color={onAccent} />
            <Text
              style={[
                styles.directionBadgeText,
                { color: onAccent, fontFamily: BrioFonts.display },
              ]}>
              {descriptor.badgeLabel}
            </Text>
          </View>

          {isDirectionFlip ? (
            <View
              testID={testId(GAME_ID, compact ? 'tutorial-flip-badge' : 'flip-badge')}
              style={[
                styles.flipBadge,
                {
                  backgroundColor: t.amber,
                  borderColor: t.amberLip,
                },
              ]}>
              <Text
                style={[
                  styles.flipBadgeText,
                  { color: t.amberOn, fontFamily: BrioFonts.display },
                ]}>
                FLIP!
              </Text>
            </View>
          ) : null}
        </View>

        {/* Compact trail progress indicator */}
        <View style={styles.progressDotsRow}>
          {stones.map((_, idx) => {
            const filled = idx < tappedStones.length;
            return (
              <View
                key={`step-${idx}`}
                style={[
                  styles.progressDot,
                  {
                    backgroundColor: filled
                      ? t.mint
                      : hexAlpha(accentColor, t.dark ? 0.28 : 0.2),
                    borderColor: filled ? t.mintLip : hexAlpha(accentColor, 0.45),
                  },
                ]}
              />
            );
          })}
        </View>
      </View>

      {/* Sculpted Stepping Stones Grid */}
      <View
        testID={testId(GAME_ID, compact ? 'tutorial-stones' : 'stones')}
        style={styles.stonesGrid}>
        {rows.map((row, rowIdx) => (
          <View key={`row-${rowIdx}`} style={styles.stonesRow}>
            {row.map((val) => {
              const stepIdx = tappedStones.indexOf(val);
              const orderStep = stepIdx >= 0 ? stepIdx + 1 : null;
              return (
                <SteppingStoneButton
                  key={val}
                  value={val}
                  orderStep={orderStep}
                  tone={toneForStone(val)}
                  accentColor={accentColor}
                  lipColor={lipColor}
                  disabled={disabled || orderStep !== null}
                  compact={compact}
                  onPress={onTapStone}
                  buttonTestID={testId(
                    GAME_ID,
                    compact ? 'tutorial-stone' : 'stone',
                    String(val),
                  )}
                  orderTestID={testId(
                    GAME_ID,
                    compact ? 'tutorial-stone-order' : 'stone-order',
                    String(val),
                  )}
                  t={t}
                />
              );
            })}
          </View>
        ))}
      </View>

      {/* Instant emerald/crimson round feedback pill */}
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
                  : isPerseveration
                    ? 'WRONG DIRECTION'
                    : 'MISS'}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: `LOW → HIGH ↑` with stones `[14, 5, 9]` -> tap `5 → 9 → 14`
 *  - Step 1: `HIGH → LOW ↓` with stones `[6, 18, 11]` -> tap `18 → 11 → 6`
 */
function ReverseTrailTutorial({
  onComplete,
  onSkip,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  t: BrioTheme;
}) {
  const [step, setStep] = useState<0 | 1>(0);
  const [tappedStones, setTappedStones] = useState<readonly number[]>([]);
  const [wrongStone, setWrongStone] = useState<number | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        direction: 'ascending' as TrailDirection,
        isDirectionFlip: false,
        stones: [14, 5, 9] as readonly number[],
        expectedOrder: [5, 9, 14] as readonly number[],
        oppositeFirst: 14,
        prompt: 'Tap from LOW to HIGH: 5 → 9 → 14.',
      };
    }
    return {
      direction: 'descending' as TrailDirection,
      isDirectionFlip: true,
      stones: [6, 18, 11] as readonly number[],
      expectedOrder: [18, 11, 6] as readonly number[],
      oppositeFirst: 6,
      prompt: 'Direction flipped! Tap from HIGH to LOW: 18 → 11 → 6.',
    };
  }, [step]);

  const completed = tappedStones.length >= demo.expectedOrder.length;
  const expectedNext = demo.expectedOrder[tappedStones.length] ?? null;

  const handleTapStone = useCallback(
    (value: number) => {
      if (completed || tappedStones.includes(value)) return;
      if (value === expectedNext) {
        const nextTapped = [...tappedStones, value];
        setTappedStones(nextTapped);
        setWrongStone(null);
        const finished = nextTapped.length >= demo.expectedOrder.length;
        liveAudioHaptics.feedback(finished ? 'correct' : 'tap');
      } else {
        setWrongStone(value);
        liveAudioHaptics.feedback('wrong');
      }
    },
    [completed, demo.expectedOrder.length, expectedNext, tappedStones],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (completed) {
      if (step === 0) {
        return {
          status: 'correct',
          message: 'Clean trail! 5 → 9 → 14 from lowest to highest.',
          actionLabel: 'Try Reversed Trail',
          onAction: () => {
            setStep(1);
            setTappedStones([]);
            setWrongStone(null);
          },
        };
      }
      return {
        status: 'correct',
        message: 'Sharp flip! 18 → 11 → 6 from highest to lowest.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    if (wrongStone !== null) {
      if (step === 1 && tappedStones.length === 0 && wrongStone === demo.oppositeFirst) {
        return {
          status: 'wrong',
          message: 'Direction flipped to HIGH → LOW ↓! Tap 18 first, not 6.',
        };
      }
      return {
        status: 'wrong',
        message:
          step === 0
            ? `Tap ${expectedNext} next (LOW → HIGH ↑).`
            : `Tap ${expectedNext} next (HIGH → LOW ↓).`,
      };
    }
    return null;
  }, [
    completed,
    demo.oppositeFirst,
    expectedNext,
    onComplete,
    step,
    tappedStones.length,
    wrongStone,
  ]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialStepPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <AuroraReverseTrailStage
        direction={demo.direction}
        stones={demo.stones}
        tappedStones={tappedStones}
        isDirectionFlip={demo.isDirectionFlip}
        feedbackKind={completed ? 'correct' : wrongStone !== null ? 'wrong' : null}
        wrongStone={wrongStone}
        expectedStone={expectedNext}
        isPerseveration={
          wrongStone !== null &&
          tappedStones.length === 0 &&
          wrongStone === demo.oppositeFirst
        }
        pointsEarned={160}
        disabled={completed}
        onTapStone={handleTapStone}
        gradientPrefix={`tutorial-reverse-trail-${step}`}
        compact
        t={t}
      />
    </TutorialFrame>
  );
}

export default function ReverseTrailScreen(props: ReverseTrailScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    reverseTrailReducer,
    undefined,
    createInitialReverseTrailState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof reverseTrailReducer>[1]) => {
    const current = stateRef.current;
    const next = reverseTrailReducer(current, action);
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

  const currentRound: ReverseTrailRound | null = state.rounds[state.roundIndex] ?? null;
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

  // Brief pause-safe feedback beat before advancing to the next round.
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
          stoneCount: state.config.stoneCount,
          flipRate: state.config.flipRate,
          allowNegatives: state.config.allowNegatives,
          roundLimitMs: state.config.roundLimitMs,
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
          perseverationErrors: state.stats.perseverationErrors,
          switchCorrect: state.stats.switchCorrect,
          switchTotal: state.stats.switchTotal,
          switchAccuracy: finalSummary.switchAccuracy,
          stayCorrect: state.stats.stayCorrect,
          stayTotal: state.stats.stayTotal,
          stayAccuracy: finalSummary.stayAccuracy,
          stonesCleared: state.stats.stonesCleared,
          bestStreak: state.stats.bestStreak,
          meanRoundMs: finalSummary.meanRoundMs,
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

  const handleTapStone = useCallback(
    (value: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'tap-stone', value, nowMs: clock.now() });
      if (next === null) return;
      if (next.phase === 'playing') {
        liveAudioHaptics.feedback('tap');
      } else if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard 1–5 shortcuts for crisp desktop testing.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused || currentRound === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const idx = ['1', '2', '3', '4', '5'].indexOf(event.key);
      if (idx >= 0 && idx < currentRound.stones.length) {
        event.preventDefault();
        handleTapStone(currentRound.stones[idx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentRound, handleTapStone, state.paused, state.phase]);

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

  const liveMeanRoundMs = meanOf(state.stats.roundTimesMs);
  const timerProgress =
    currentRound && currentRound.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.timeLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.28;
  const activeDirectionAccent =
    currentRound?.direction === 'descending' ? t.coral : t.domains.speed.accent;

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
        <ReverseTrailTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Mean Round Time */}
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
              testID={testId(GAME_ID, 'mean-round')}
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
                {liveMeanRoundMs !== null ? `${liveMeanRoundMs} ms` : '— ms'}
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
                  backgroundColor: timerUrgent ? t.coral : activeDirectionAccent,
                },
              ]}
            />
          </View>

          {/* Sculpted Aurora Peaks Direction Banner + Stepping Stones */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <AuroraReverseTrailStage
              direction={currentRound.direction}
              stones={currentRound.stones}
              tappedStones={state.tappedStones}
              isDirectionFlip={currentRound.isDirectionFlip}
              feedbackKind={state.lastFeedback?.kind ?? null}
              wrongStone={state.lastFeedback?.wrongStone ?? null}
              expectedStone={state.lastFeedback?.expectedStone ?? null}
              isPerseveration={state.lastFeedback?.isPerseveration ?? false}
              pointsEarned={state.lastFeedback?.pointsEarned}
              disabled={state.phase !== 'playing' || state.paused}
              onTapStone={handleTapStone}
              gradientPrefix="play-reverse-trail"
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
            label="Accuracy"
            value={`${Math.round(summary.accuracy * 100)}% (${state.stats.correctCount}/${state.stats.roundsPlayed})`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          {summary.switchAccuracy !== null ? (
            <StatRow
              label="Switch accuracy"
              value={`${Math.round(summary.switchAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-switch-accuracy')}
            />
          ) : null}
          <StatRow
            label="Perseveration errors"
            value={String(summary.perseverationErrors)}
            testID={testId(GAME_ID, 'result-perseveration-errors')}
          />
          <StatRow
            label="Mean round"
            value={summary.meanRoundMs !== null ? `${summary.meanRoundMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-mean-round')}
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
    paddingHorizontal: 14,
    paddingVertical: 16,
    gap: 16,
  },
  auroraFrameCompact: {
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 12,
  },
  directionBanner: {
    borderRadius: 16,
    borderWidth: 2,
    borderBottomWidth: 3,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    gap: 9,
  },
  directionBannerCompact: {
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 7,
  },
  directionBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  directionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  directionBadgeText: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  flipBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  flipBadgeText: {
    fontSize: 11.5,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  progressDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  progressDot: {
    width: 10,
    height: 10,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  stonesGrid: {
    gap: 10,
  },
  stonesRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
  },
  stoneTouchWrap: {
    flex: 1,
    minWidth: 82,
    minHeight: STONE_MIN_HEIGHT,
    maxWidth: 156,
  },
  stoneFace: {
    minHeight: STONE_MIN_HEIGHT,
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
    position: 'relative',
  },
  stoneFaceCompact: {
    minHeight: STONE_MIN_HEIGHT,
    borderRadius: 15,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  orderBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    minWidth: 22,
    height: 22,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  orderBadgeText: {
    fontSize: 11.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stoneValueText: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stoneValueTextCompact: {
    fontSize: 23,
    lineHeight: 28,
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
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 10,
  },
});
