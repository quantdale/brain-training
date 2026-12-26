/**
 * Flash Census (`attention-rapid-count`) — Brief-Flash Subitizing & Selective
 * Enumeration game screen.
 *
 * Flashes a non-overlapping constellation of Sunburst Canyon sky emblems inside
 * a sculpted `300×196` SVG canvas, clears the sky for exact-count recall across
 * 4 close numeric choices, then briefly re-illuminates the sky with target rings
 * so the player sees the exact census before the next round.
 */
import { Check, Eye, Flame, Timer, X } from 'lucide-react-native';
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
  LinearGradient,
  Path,
  Polygon,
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
  SKY_VIEWBOX_HEIGHT,
  SKY_VIEWBOX_WIDTH,
  computeSessionSummary,
  createInitialFlashCensusState,
  flashCensusReducer,
  getEmblemSpec,
  meanOf,
  type EmblemKind,
  type RapidCountRound,
  type RoundFeedbackKind,
  type SkyEmblem,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 650;
const MISS_FEEDBACK_MS = 950;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface FlashCensusScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

interface EmblemPalette {
  readonly fill: string;
  readonly highlight: string;
  readonly stroke: string;
  readonly aura: string;
  readonly badgeBg: string;
  readonly badgeBorder: string;
  readonly badgeText: string;
}

function paletteForEmblem(kind: EmblemKind, dark: boolean): EmblemPalette {
  switch (kind) {
    case 'gold-star':
      return {
        fill: '#F59E0B',
        highlight: '#FEF08A',
        stroke: dark ? '#FEF9C3' : '#78350F',
        aura: dark ? 'rgba(251, 191, 36, 0.34)' : 'rgba(245, 158, 11, 0.25)',
        badgeBg: dark ? 'rgba(245, 158, 11, 0.24)' : '#FEF3C7',
        badgeBorder: dark ? 'rgba(252, 211, 77, 0.55)' : '#D97706',
        badgeText: dark ? '#FDE68A' : '#854D0E',
      };
    case 'blue-circle':
      return {
        fill: '#2563EB',
        highlight: '#93C5FD',
        stroke: dark ? '#DBEAFE' : '#1E3A8A',
        aura: dark ? 'rgba(96, 165, 250, 0.32)' : 'rgba(37, 99, 235, 0.22)',
        badgeBg: dark ? 'rgba(37, 99, 235, 0.26)' : '#DBEAFE',
        badgeBorder: dark ? 'rgba(147, 197, 253, 0.55)' : '#2563EB',
        badgeText: dark ? '#BFDBFE' : '#1E40AF',
      };
    case 'coral-diamond':
      return {
        fill: '#E5484D',
        highlight: '#FCA5A5',
        stroke: dark ? '#FFE4E6' : '#881337',
        aura: dark ? 'rgba(248, 113, 113, 0.32)' : 'rgba(229, 72, 77, 0.22)',
        badgeBg: dark ? 'rgba(229, 72, 77, 0.26)' : '#FFE4E6',
        badgeBorder: dark ? 'rgba(252, 165, 165, 0.55)' : '#E11D48',
        badgeText: dark ? '#FECDD3' : '#9F1239',
      };
    case 'teal-triangle':
      return {
        fill: '#0D9488',
        highlight: '#99F6E4',
        stroke: dark ? '#CCFBF1' : '#115E59',
        aura: dark ? 'rgba(45, 212, 191, 0.32)' : 'rgba(13, 148, 136, 0.22)',
        badgeBg: dark ? 'rgba(13, 148, 136, 0.26)' : '#CCFBF1',
        badgeBorder: dark ? 'rgba(94, 234, 212, 0.55)' : '#0D9488',
        badgeText: dark ? '#99F6E4' : '#0F5C56',
      };
  }
}

/** Sculpted SVG emblem centered at (0, 0) with radius ~11 SVG units. */
function SkyEmblemGlyph({
  emblem,
  dark,
  revealMode,
  highlightRingColor,
}: {
  emblem: SkyEmblem;
  dark: boolean;
  revealMode: boolean;
  highlightRingColor: string;
}) {
  const palette = paletteForEmblem(emblem.kind, dark);
  const spec = getEmblemSpec(emblem.kind);
  const opacity = revealMode && !emblem.isTarget ? 0.24 : 1;

  return (
    <G
      transform={`translate(${emblem.x}, ${emblem.y}) rotate(${emblem.rotationDeg})`}
      opacity={opacity}>
      {revealMode && emblem.isTarget ? (
        <Circle
          cx={0}
          cy={0}
          r={14.5}
          fill={palette.aura}
          stroke={highlightRingColor}
          strokeWidth={2}
          strokeDasharray="3.5 2.5"
        />
      ) : (
        <Circle cx={0} cy={0} r={12.5} fill={palette.aura} />
      )}

      {spec.shape === 'star' ? (
        <G>
          <Polygon
            points="0,-11.5 3.1,-3.8 11.4,-3.5 4.9,1.6 7.1,9.7 0,5 -7.1,9.7 -4.9,1.6 -11.4,-3.5 -3.1,-3.8"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          <Circle cx={0} cy={-0.6} r={2.8} fill={palette.highlight} opacity={0.65} />
        </G>
      ) : null}

      {spec.shape === 'circle' ? (
        <G>
          <Circle
            cx={0}
            cy={0}
            r={9.8}
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth={1.7}
          />
          <Path
            d="M -5.4 -3.6 A 6.6 6.6 0 0 1 3.6 -5.8"
            fill="none"
            stroke={palette.highlight}
            strokeWidth={2}
            strokeLinecap="round"
            opacity={0.85}
          />
        </G>
      ) : null}

      {spec.shape === 'diamond' ? (
        <G>
          <Polygon
            points="0,-11.2 10.2,0 0,11.2 -10.2,0"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth={1.7}
            strokeLinejoin="round"
          />
          <Polygon
            points="0,-7.4 5.2,0 0,0 -5.2,0"
            fill={palette.highlight}
            opacity={0.42}
          />
        </G>
      ) : null}

      {spec.shape === 'triangle' ? (
        <G>
          <Polygon
            points="0,-10.8 10.6,8.8 -10.6,8.8"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth={1.7}
            strokeLinejoin="round"
          />
          <Polygon
            points="0,-5.4 4.2,2.4 -4.2,2.4"
            fill={palette.highlight}
            opacity={0.4}
          />
        </G>
      ) : null}
    </G>
  );
}

/**
 * Target cue banner stating both shape and color explicitly for colorblind accessibility.
 */
function TargetCueBanner({
  targetKind,
  distractorKind,
  hasDistractors,
  compact = false,
  t,
}: {
  targetKind: EmblemKind;
  distractorKind: EmblemKind;
  hasDistractors: boolean;
  compact?: boolean;
  t: BrioTheme;
}) {
  const targetSpec = getEmblemSpec(targetKind);
  const distractorSpec = getEmblemSpec(distractorKind);
  const targetPalette = paletteForEmblem(targetKind, t.dark);
  const distractorPalette = paletteForEmblem(distractorKind, t.dark);

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-cue-banner' : 'cue-banner')}
      accessibilityLabel={
        hasDistractors
          ? `Count ${targetSpec.pluralLabel}, ignore ${distractorSpec.pluralLabel}`
          : `Count ${targetSpec.pluralLabel}`
      }
      style={[
        styles.cueBanner,
        compact ? styles.cueBannerCompact : null,
        {
          backgroundColor: targetPalette.badgeBg,
          borderColor: targetPalette.badgeBorder,
          borderBottomColor: t.dark ? '#0A102B' : '#C69F6E',
        },
      ]}>
      <Text
        numberOfLines={1}
        style={[
          styles.cuePrimaryText,
          compact ? styles.cuePrimaryTextCompact : null,
          { color: targetPalette.badgeText, fontFamily: BrioFonts.display },
        ]}>
        COUNT {targetSpec.cueUpper}
      </Text>

      {hasDistractors ? (
        <View
          testID={testId(GAME_ID, compact ? 'tutorial-ignore-badge' : 'ignore-badge')}
          style={[
            styles.ignoreChip,
            {
              backgroundColor: distractorPalette.badgeBg,
              borderColor: distractorPalette.badgeBorder,
            },
          ]}>
          <Text
            numberOfLines={1}
            style={[
              styles.ignoreChipText,
              { color: distractorPalette.badgeText, fontFamily: BrioFonts.monoBold },
            ]}>
            SKIP {distractorSpec.cueUpper}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Sculpted Sunburst Canyon Sky Canvas (`300×196` viewBox).
 * Displays emblems during `flash` and `feedback`, and clears cleanly during `answer`.
 */
function CanyonSkyCanvas({
  emblems,
  showEmblems,
  revealMode,
  targetKind,
  exactCount,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  emblems: readonly SkyEmblem[];
  showEmblems: boolean;
  revealMode: boolean;
  targetKind: EmblemKind;
  exactCount: number;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const skyGradId = `${gradientPrefix}-sky`;
  const sunGlowId = `${gradientPrefix}-glow`;
  const targetSpec = getEmblemSpec(targetKind);

  const skyTop = t.dark ? '#11193F' : '#FCEAC6';
  const skyMid = t.dark ? '#202658' : '#F6C992';
  const skyLow = t.dark ? '#382B66' : '#E79B67';
  const mesaBack = t.dark ? '#1C1B44' : '#C97B4B';
  const mesaFront = t.dark ? '#111230' : '#9B5030';
  const sunColor = t.dark ? 'rgba(253, 230, 138, 0.14)' : 'rgba(255, 251, 235, 0.56)';
  const ringHighlight = feedbackKind === 'wrong' || feedbackKind === 'timeout' ? t.amber : t.mint;

  const frameBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(255, 206, 146, 0.34)'
          : '#D49A6A';
  const frameLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#080C22'
          : '#A96B3D';

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-sky-canvas' : 'sky-canvas')}
      style={[
        styles.skyCard,
        compact ? styles.skyCardCompact : null,
        {
          backgroundColor: skyLow,
          borderColor: frameBorder,
          borderBottomColor: frameLip,
        },
      ]}>
      <View style={[styles.skySvgBox, compact ? styles.skySvgBoxCompact : null]}>
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${SKY_VIEWBOX_WIDTH} ${SKY_VIEWBOX_HEIGHT}`}
          preserveAspectRatio="xMidYMid meet">
          <Defs>
            <LinearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={skyTop} />
              <Stop offset="58%" stopColor={skyMid} />
              <Stop offset="100%" stopColor={skyLow} />
            </LinearGradient>
            <LinearGradient id={sunGlowId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={sunColor} />
              <Stop offset="100%" stopColor="rgba(255,255,255,0)" />
            </LinearGradient>
          </Defs>

          {/* Canyon sky backdrop */}
          <Rect
            x={0}
            y={0}
            width={SKY_VIEWBOX_WIDTH}
            height={SKY_VIEWBOX_HEIGHT}
            fill={`url(#${skyGradId})`}
          />

          {/* Subtle horizon sunburst glow */}
          <Circle cx={150} cy={172} r={86} fill={`url(#${sunGlowId})`} />

          {/* Distant canyon mesas */}
          <Path
            d="M 0 196 L 0 174 L 36 168 L 78 175 L 122 167 L 178 174 L 228 166 L 270 173 L 300 169 L 300 196 Z"
            fill={mesaBack}
          />
          <Path
            d="M 0 196 L 0 183 L 48 178 L 96 186 L 154 179 L 212 186 L 266 179 L 300 184 L 300 196 Z"
            fill={mesaFront}
          />

          {/* Non-overlapping flashed sky emblems */}
          {showEmblems
            ? emblems.map((emblem) => (
                <SkyEmblemGlyph
                  key={emblem.id}
                  emblem={emblem}
                  dark={t.dark}
                  revealMode={revealMode}
                  highlightRingColor={ringHighlight}
                />
              ))
            : null}
        </Svg>

        {/* Answer-phase cleared sky prompt */}
        {!showEmblems ? (
          <View
            testID={testId(GAME_ID, 'sky-cleared-prompt')}
            style={[styles.clearedOverlay, { pointerEvents: 'none' }]}>
            <View
              style={[
                styles.clearedBadge,
                {
                  backgroundColor: t.dark
                    ? 'rgba(17, 25, 63, 0.86)'
                    : 'rgba(255, 251, 243, 0.90)',
                  borderColor: t.dark
                    ? 'rgba(253, 230, 138, 0.36)'
                    : 'rgba(180, 114, 58, 0.42)',
                },
              ]}>
              <Eye
                size={16}
                color={t.dark ? '#FDE68A' : '#92400E'}
                strokeWidth={2.4}
              />
              <Text
                style={[
                  styles.clearedText,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                HOW MANY {targetSpec.cueUpper}?
              </Text>
            </View>
          </View>
        ) : null}

        {/* Reveal-phase exact count pill */}
        {feedbackKind !== null ? (
          <View
            testID={testId(GAME_ID, compact ? 'tutorial-feedback-pill' : 'round-feedback')}
            style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}>
            <View
              style={[
                styles.feedbackPill,
                {
                  backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                  borderColor: 'rgba(255, 255, 255, 0.78)',
                },
              ]}>
              {feedbackKind === 'correct' ? (
                <Check size={14} color="#FFFFFF" strokeWidth={3} />
              ) : (
                <X size={14} color="#FFFFFF" strokeWidth={3} />
              )}
              <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
                {feedbackKind === 'correct'
                  ? `${exactCount} ${targetSpec.symbol} · +${pointsEarned ?? 0}`
                  : feedbackKind === 'timeout'
                    ? `TIME'S UP · EXACT ${exactCount} ${targetSpec.symbol}`
                    : `EXACT ${exactCount} ${targetSpec.symbol}`}
              </Text>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

type OptionButtonTone = 'idle' | 'locked' | 'correct' | 'wrong' | 'hint';

/**
 * Large tactile 3D count choice button (`minHeight: 56`, `onPressIn` with double-fire guard).
 */
function CountOptionButton({
  value,
  label,
  onPress,
  disabled,
  tone = 'idle',
  testID: buttonTestID,
  t,
}: {
  value: number | null;
  label: string;
  onPress: (count: number) => void;
  disabled: boolean;
  tone?: OptionButtonTone;
  testID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.36),
        lip: t.mintLip,
        fg: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.36),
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
    if (tone === 'locked') {
      return {
        bg: t.dark ? '#171E41' : '#F4ECE1',
        border: t.dark ? 'rgba(255, 255, 255, 0.10)' : '#DFD2C1',
        lip: t.dark ? '#0B0F26' : '#C8B9A6',
        fg: t.inkMuted,
      };
    }
    return {
      bg: t.dark ? '#1D2959' : '#FFFBF3',
      border: t.dark ? 'rgba(253, 230, 138, 0.38)' : '#D9AD7C',
      lip: t.dark ? '#0D1333' : '#B57F49',
      fg: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={value !== null ? `Count ${value}` : 'Waiting for sky to clear'}
      accessibilityState={{ disabled }}
      disabled={disabled || value === null}
      onPressIn={() => {
        if (disabled || value === null) return;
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
        if (disabled || value === null) return;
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
      style={styles.optionTouchWrap}>
      <Animated.View
        style={[
          styles.optionFace,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <Text
          style={[
            styles.optionNumberText,
            { color: palette.fg, fontFamily: BrioFonts.monoBold },
          ]}>
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

const TUTORIAL_STEP_0_EMBLEMS: readonly SkyEmblem[] = Object.freeze([
  { id: 'tut0-0', kind: 'gold-star', isTarget: true, x: 64, y: 52, rotationDeg: -8 },
  { id: 'tut0-1', kind: 'gold-star', isTarget: true, x: 150, y: 38, rotationDeg: 6 },
  { id: 'tut0-2', kind: 'gold-star', isTarget: true, x: 236, y: 58, rotationDeg: -5 },
  { id: 'tut0-3', kind: 'gold-star', isTarget: true, x: 108, y: 118, rotationDeg: 10 },
  { id: 'tut0-4', kind: 'gold-star', isTarget: true, x: 198, y: 122, rotationDeg: -6 },
]);

const TUTORIAL_STEP_1_EMBLEMS: readonly SkyEmblem[] = Object.freeze([
  { id: 'tut1-t0', kind: 'gold-star', isTarget: true, x: 56, y: 46, rotationDeg: -6 },
  { id: 'tut1-d0', kind: 'blue-circle', isTarget: false, x: 96, y: 80, rotationDeg: 0 },
  { id: 'tut1-t1', kind: 'gold-star', isTarget: true, x: 150, y: 42, rotationDeg: 8 },
  { id: 'tut1-d1', kind: 'blue-circle', isTarget: false, x: 196, y: 90, rotationDeg: 0 },
  { id: 'tut1-t2', kind: 'gold-star', isTarget: true, x: 242, y: 54, rotationDeg: -7 },
  { id: 'tut1-t3', kind: 'gold-star', isTarget: true, x: 118, y: 124, rotationDeg: 5 },
  { id: 'tut1-d2', kind: 'blue-circle', isTarget: false, x: 228, y: 134, rotationDeg: 0 },
]);

/**
 * Interactive 2-step guided practice inside `<TutorialFrame>`:
 * - Step 0: Count 5 Golden Stars ★.
 * - Step 1: Count 4 Golden Stars ★ while ignoring 3 Blue Circles ●.
 */
function FlashCensusTutorial({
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
    chosen: number;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        targetKind: 'gold-star' as EmblemKind,
        distractorKind: 'blue-circle' as EmblemKind,
        hasDistractors: false,
        emblems: TUTORIAL_STEP_0_EMBLEMS,
        exactCount: 5,
        options: [4, 5, 6, 7],
        prompt: 'Count the 5 Golden Stars across the canyon sky.',
      };
    }
    return {
      targetKind: 'gold-star' as EmblemKind,
      distractorKind: 'blue-circle' as EmblemKind,
      hasDistractors: true,
      emblems: TUTORIAL_STEP_1_EMBLEMS,
      exactCount: 4,
      options: [3, 4, 5, 7],
      prompt: 'Count only the Golden Stars — skip the 3 Blue Circles.',
    };
  }, [step]);

  const handleTap = useCallback(
    (count: number) => {
      if (attempt?.correct) return;
      const correct = count === demo.exactCount;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ chosen: count, correct });
    },
    [attempt?.correct, demo.exactCount],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact count! In real rounds, the sky vanishes after a brief flash.',
          actionLabel: 'Filter Distractors',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Look closely — there are 5 Golden Stars in the sky.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Sharp focus! You counted the 4 Golden Stars and ignored the Blue Circles.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Skip the 3 Blue Circles — count only the 4 Golden Stars.',
    };
  }, [attempt, onComplete, step]);

  const toneFor = (option: number): OptionButtonTone => {
    if (!attempt) return 'idle';
    if (attempt.correct) return option === attempt.chosen ? 'correct' : 'idle';
    if (option === attempt.chosen) return 'wrong';
    if (option === demo.exactCount) return 'hint';
    return 'idle';
  };

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialStepPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <TargetCueBanner
        targetKind={demo.targetKind}
        distractorKind={demo.distractorKind}
        hasDistractors={demo.hasDistractors}
        compact
        t={t}
      />

      <CanyonSkyCanvas
        emblems={demo.emblems}
        showEmblems
        revealMode={Boolean(attempt)}
        targetKind={demo.targetKind}
        exactCount={demo.exactCount}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={140}
        gradientPrefix={`tutorial-sky-${step}`}
        compact
        t={t}
      />

      <View
        testID={testId(GAME_ID, 'tutorial-options')}
        style={styles.optionsGrid}>
        {demo.options.map((opt) => (
          <CountOptionButton
            key={opt}
            value={opt}
            label={String(opt)}
            onPress={handleTap}
            disabled={Boolean(attempt?.correct)}
            tone={toneFor(opt)}
            testID={testId(GAME_ID, 'tutorial-option', String(opt))}
            t={t}
          />
        ))}
      </View>
    </TutorialFrame>
  );
}

export default function FlashCensusScreen(props: FlashCensusScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    flashCensusReducer,
    undefined,
    createInitialFlashCensusState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof flashCensusReducer>[1]) => {
      const current = stateRef.current;
      const next = flashCensusReducer(current, action);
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
      return (
        (current.phase === 'flash' ||
          current.phase === 'answer' ||
          current.phase === 'feedback') &&
        !current.paused
      );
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

  const currentRound: RapidCountRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession =
    state.phase === 'flash' || state.phase === 'answer' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'flash' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.96);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 420,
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

  // Pause-safe timer driving both `flash` exposure and `answer` response window.
  useGameInterval(
    (state.phase === 'flash' || state.phase === 'answer') && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (current.phase === 'flash') {
        if (nowMs >= current.phaseDeadlineMs) {
          applyAction({ type: 'flash-complete', nowMs });
        } else {
          applyAction({ type: 'tick', nowMs });
        }
      } else if (current.phase === 'answer') {
        if (nowMs >= current.phaseDeadlineMs) {
          const next = applyAction({ type: 'answer-timeout', nowMs });
          if (next !== null) {
            liveAudioHaptics.feedback('wrong');
          }
        } else {
          applyAction({ type: 'tick', nowMs });
        }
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
          minTargets: state.config.minTargets,
          maxTargets: state.config.maxTargets,
          minDistractors: state.config.minDistractors,
          maxDistractors: state.config.maxDistractors,
          flashMs: state.config.flashMs,
          responseWindowMs: state.config.responseWindowMs,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          correctCount: state.stats.correctCount,
          wrongCount: state.stats.wrongCount,
          timeoutCount: state.stats.timeoutCount,
          nearMissCount: state.stats.nearMissCount,
          accuracy: finalSummary.accuracy,
          filterAccuracy: finalSummary.filterAccuracy,
          meanAbsError: finalSummary.meanAbsError,
          distractorRoundsCorrect: state.stats.distractorRoundsCorrect,
          distractorRoundsTotal: state.stats.distractorRoundsTotal,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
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

  const handleSelectCount = useCallback(
    (count: number) => {
      const current = stateRef.current;
      if (current.phase !== 'answer' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', count, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts (`1`..`4` map to the 4 count option slots during answer phase).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'answer' || state.paused || !currentRound) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const idx = Number(event.key) - 1;
      if (idx >= 0 && idx < currentRound.options.length) {
        event.preventDefault();
        handleSelectCount(currentRound.options[idx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentRound, handleSelectCount, state.paused, state.phase]);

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
  const barProgress =
    state.phaseTotalMs > 0
      ? Math.max(0, Math.min(1, state.phaseRemainingMs / state.phaseTotalMs))
      : 0;
  const barColor =
    state.phase === 'flash'
      ? t.amber
      : barProgress <= 0.3
        ? t.coral
        : t.domains.attention.accent;

  const optionToneFor = (opt: number): OptionButtonTone => {
    if (state.phase === 'flash') return 'locked';
    const fb = state.lastFeedback;
    if (!fb) return 'idle';
    if (fb.kind === 'correct') {
      return opt === fb.chosenCount ? 'correct' : 'idle';
    }
    if (opt === fb.chosenCount) return 'wrong';
    if (opt === fb.exactCount) return 'hint';
    return 'idle';
  };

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
        <FlashCensusTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Phase indicator + Mean RT */}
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
              testID={testId(GAME_ID, 'phase-badge')}
              style={[
                styles.phaseBadge,
                {
                  backgroundColor:
                    state.phase === 'flash'
                      ? t.amberSoft
                      : state.phase === 'answer'
                        ? t.domains.attention.soft
                        : t.surfaceAlt,
                  borderColor:
                    state.phase === 'flash'
                      ? hexAlpha(t.amber, 0.6)
                      : state.phase === 'answer'
                        ? hexAlpha(t.domains.attention.accent, 0.5)
                        : t.border,
                },
              ]}>
              <Text
                style={[
                  styles.phaseBadgeText,
                  {
                    color:
                      state.phase === 'flash'
                        ? t.amberText
                        : state.phase === 'answer'
                          ? t.domains.attention.softText
                          : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.phase === 'flash'
                  ? 'FLASH'
                  : state.phase === 'answer'
                    ? 'COUNT'
                    : 'REVEAL'}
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

          {/* Subtle flash / response countdown bar */}
          <View
            testID={testId(GAME_ID, state.phase === 'flash' ? 'flash-bar' : 'answer-timer-bar')}
            style={[styles.timerTrack, { backgroundColor: t.track }]}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${Math.round(barProgress * 100)}%`,
                  backgroundColor: barColor,
                },
              ]}
            />
          </View>

          {/* Explicit Shape + Color Target Cue Banner */}
          <TargetCueBanner
            targetKind={currentRound.targetKind}
            distractorKind={currentRound.distractorKind}
            hasDistractors={currentRound.distractorCount > 0}
            t={t}
          />

          {/* Sunburst Canyon Sky Canvas */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <CanyonSkyCanvas
              emblems={currentRound.emblems}
              showEmblems={state.phase === 'flash' || state.phase === 'feedback'}
              revealMode={state.phase === 'feedback'}
              targetKind={currentRound.targetKind}
              exactCount={currentRound.targetCount}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-sky"
              t={t}
            />
          </Animated.View>

          {/* 4 Close Positive Integer Count Options (2x2 grid, minHeight: 56) */}
          <View
            testID={testId(GAME_ID, 'options')}
            style={styles.optionsGrid}>
            {currentRound.options.map((opt, idx) => {
              const hiddenDuringFlash = state.phase === 'flash';
              return (
                <CountOptionButton
                  key={hiddenDuringFlash ? `slot-${idx}` : `opt-${opt}`}
                  value={hiddenDuringFlash ? null : opt}
                  label={hiddenDuringFlash ? '·' : String(opt)}
                  onPress={handleSelectCount}
                  disabled={state.phase !== 'answer' || state.paused}
                  tone={optionToneFor(opt)}
                  testID={
                    hiddenDuringFlash
                      ? testId(GAME_ID, 'option-slot', String(idx))
                      : testId(GAME_ID, 'option', String(opt))
                  }
                  t={t}
                />
              );
            })}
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
            label="Mean reaction"
            value={summary.meanReactionMs !== null ? `${summary.meanReactionMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.filterAccuracy !== null ? (
            <StatRow
              label="Filter accuracy"
              value={`${Math.round(summary.filterAccuracy * 100)}% (${state.stats.distractorRoundsCorrect}/${state.stats.distractorRoundsTotal})`}
              testID={testId(GAME_ID, 'result-filter-accuracy')}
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
    gap: 11,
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
  phaseBadge: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  phaseBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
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
  cueBanner: {
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  cueBannerCompact: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 14,
  },
  cuePrimaryText: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  cuePrimaryTextCompact: {
    fontSize: 13,
  },
  ignoreChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  ignoreChipText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  skyCard: {
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 4,
    padding: 7,
    overflow: 'hidden',
  },
  skyCardCompact: {
    borderRadius: 16,
    padding: 5,
  },
  skySvgBox: {
    width: '100%',
    aspectRatio: SKY_VIEWBOX_WIDTH / SKY_VIEWBOX_HEIGHT,
    maxHeight: 224,
    borderRadius: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  skySvgBoxCompact: {
    maxHeight: 166,
    borderRadius: 11,
  },
  clearedOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  clearedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  clearedText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    bottom: 10,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  optionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingTop: 2,
  },
  optionTouchWrap: {
    width: '48%',
    flexGrow: 1,
    minHeight: 56,
  },
  optionFace: {
    minHeight: 56,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  optionNumberText: {
    fontSize: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
