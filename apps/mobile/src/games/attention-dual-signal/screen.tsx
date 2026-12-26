/**
 * Twin Beacons (`attention-dual-signal`) — Divided-Attention game screen.
 *
 * Displays two active rules side-by-side above two sculpted Sunburst Canyon
 * beacon cards (a geometric Shape/Tone emblem on the left and a brass astrolabe
 * numeral dial on the right). Players verify whether BOTH beacons satisfy their
 * active rules while resisting single-match lures and adapting to rule shifts.
 */
import {
  Check,
  Flame,
  Shuffle,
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
  createInitialTwinBeaconsState,
  getLeftRule,
  getRightRule,
  meanOf,
  shapeLabel,
  toneLabel,
  twinBeaconsReducer,
  type BeaconChoice,
  type BeaconShape,
  type BeaconTone,
  type DualSignalTrial,
  type LeftRuleId,
  type RightRuleId,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 280;
const MISS_FEEDBACK_MS = 520;

const GAME_DEF = parseGameDefinitionJson(gameJson);

const ASTROLABE_TICKS = Array.from({ length: 12 }, (_, idx) => {
  const angle = (idx * Math.PI * 2) / 12;
  const isCardinal = idx % 3 === 0;
  const rOuter = 40;
  const rInner = isCardinal ? 33.5 : 36;
  return {
    key: `tick-${idx}`,
    x1: 60 + Math.cos(angle) * rInner,
    y1: 52 + Math.sin(angle) * rInner,
    x2: 60 + Math.cos(angle) * rOuter,
    y2: 52 + Math.sin(angle) * rOuter,
    isCardinal,
  };
});

export interface TwinBeaconsScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

interface EmblemTonePalette {
  readonly fill: string;
  readonly highlight: string;
  readonly stroke: string;
  readonly aura: string;
  readonly chipBg: string;
  readonly chipText: string;
}

function paletteForTone(tone: BeaconTone, dark: boolean): EmblemTonePalette {
  switch (tone) {
    case 'coral':
      return {
        fill: '#E5484D',
        highlight: '#FF989C',
        stroke: dark ? '#FFE4E6' : '#8C1D24',
        aura: dark ? 'rgba(229, 72, 77, 0.28)' : 'rgba(229, 72, 77, 0.20)',
        chipBg: dark ? 'rgba(229, 72, 77, 0.24)' : '#FDE8E9',
        chipText: dark ? '#FFB3B6' : '#9B1C22',
      };
    case 'amber':
      return {
        fill: '#D97706',
        highlight: '#FCD34D',
        stroke: dark ? '#FEF3C7' : '#78350F',
        aura: dark ? 'rgba(245, 158, 11, 0.28)' : 'rgba(217, 119, 6, 0.20)',
        chipBg: dark ? 'rgba(245, 158, 11, 0.24)' : '#FEF3C7',
        chipText: dark ? '#FDE68A' : '#854D0E',
      };
    case 'teal':
      return {
        fill: '#0D9488',
        highlight: '#5EEAD4',
        stroke: dark ? '#CCFBF1' : '#115E59',
        aura: dark ? 'rgba(20, 184, 166, 0.28)' : 'rgba(13, 148, 136, 0.20)',
        chipBg: dark ? 'rgba(20, 184, 166, 0.24)' : '#CCFBF1',
        chipText: dark ? '#99F6E4' : '#0F5C56',
      };
    case 'indigo':
      return {
        fill: '#4F46E5',
        highlight: '#A5B4FC',
        stroke: dark ? '#E0E7FF' : '#312E81',
        aura: dark ? 'rgba(99, 102, 241, 0.30)' : 'rgba(79, 70, 229, 0.20)',
        chipBg: dark ? 'rgba(99, 102, 241, 0.26)' : '#E0E7FF',
        chipText: dark ? '#C7D2FE' : '#3730A3',
      };
  }
}

/** Sculpted SVG geometric emblem centered at (60, 52) inside 120×104 viewBox. */
function BeaconEmblemGlyph({
  shape,
  palette,
}: {
  shape: BeaconShape;
  palette: EmblemTonePalette;
}) {
  switch (shape) {
    case 'circle':
      return (
        <G>
          <Circle
            cx={60}
            cy={52}
            r={28}
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth={2.6}
          />
          <Path
            d="M 42 40 A 21 21 0 0 1 73 34"
            fill="none"
            stroke={palette.highlight}
            strokeWidth={3.2}
            strokeLinecap="round"
            opacity={0.85}
          />
        </G>
      );
    case 'square':
      return (
        <G>
          <Rect
            x={34}
            y={26}
            width={52}
            height={52}
            rx={9}
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth={2.6}
          />
          <Line
            x1={42}
            y1={34}
            x2={78}
            y2={34}
            stroke={palette.highlight}
            strokeWidth={3}
            strokeLinecap="round"
            opacity={0.8}
          />
        </G>
      );
    case 'triangle':
      return (
        <G>
          <Polygon
            points="60,21 90,77 30,77"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth={2.6}
            strokeLinejoin="round"
          />
          <Polygon
            points="60,31 71,52 49,52"
            fill={palette.highlight}
            opacity={0.32}
          />
        </G>
      );
    case 'diamond':
      return (
        <G>
          <Polygon
            points="60,19 90,52 60,85 30,52"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth={2.6}
            strokeLinejoin="round"
          />
          <Polygon
            points="60,26 76,52 60,52 44,52"
            fill={palette.highlight}
            opacity={0.32}
          />
        </G>
      );
    case 'star':
      return (
        <G>
          <Polygon
            points="60,19 69,40 92,42 74,57 80,80 60,68 40,80 46,57 28,42 51,40"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth={2.4}
            strokeLinejoin="round"
          />
          <Circle cx={60} cy={51} r={8} fill={palette.highlight} opacity={0.45} />
        </G>
      );
    case 'hexagon':
      return (
        <G>
          <Polygon
            points="60,21 87,36.5 87,67.5 60,83 33,67.5 33,36.5"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth={2.6}
            strokeLinejoin="round"
          />
          <Polygon
            points="60,29 77,39 60,49 43,39"
            fill={palette.highlight}
            opacity={0.35}
          />
        </G>
      );
  }
}

/**
 * Dual active-rule header plaques aligned directly above the Left and Right beacons.
 */
function DualRulesBanner({
  leftRuleId,
  rightRuleId,
  isRuleSwitch,
  compact = false,
  t,
}: {
  leftRuleId: LeftRuleId;
  rightRuleId: RightRuleId;
  isRuleSwitch: boolean;
  compact?: boolean;
  t: BrioTheme;
}) {
  const leftRule = getLeftRule(leftRuleId);
  const rightRule = getRightRule(rightRuleId);

  const plaqueBorder = isRuleSwitch
    ? t.amber
    : t.dark
      ? 'rgba(255, 206, 146, 0.28)'
      : '#DFC5A8';
  const plaqueBg = isRuleSwitch
    ? t.amberSoft
    : t.dark
      ? '#172046'
      : '#FFFBF3';
  const plaqueLip = isRuleSwitch
    ? t.amberLip
    : t.dark
      ? '#0A102B'
      : '#CBB091';

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-rules-banner' : 'rules-banner')}
      style={styles.rulesRow}>
      <View
        testID={testId(GAME_ID, compact ? 'tutorial-left-rule' : 'left-rule')}
        style={[
          styles.rulePlaque,
          compact ? styles.rulePlaqueCompact : null,
          {
            backgroundColor: plaqueBg,
            borderColor: plaqueBorder,
            borderBottomColor: plaqueLip,
          },
        ]}>
        <Text
          style={[
            styles.ruleEyebrow,
            {
              color: isRuleSwitch ? t.amberText : t.domains.attention.softText,
              fontFamily: BrioFonts.monoBold,
            },
          ]}>
          LEFT · {leftRule.kind === 'tone' ? 'TONE' : 'SHAPE'}
        </Text>
        <Text
          numberOfLines={2}
          style={[
            styles.ruleValue,
            compact ? styles.ruleValueCompact : null,
            { color: t.ink, fontFamily: BrioFonts.display },
          ]}>
          {leftRule.label}
        </Text>
      </View>

      <View
        testID={testId(GAME_ID, compact ? 'tutorial-right-rule' : 'right-rule')}
        style={[
          styles.rulePlaque,
          compact ? styles.rulePlaqueCompact : null,
          {
            backgroundColor: plaqueBg,
            borderColor: plaqueBorder,
            borderBottomColor: plaqueLip,
          },
        ]}>
        <Text
          style={[
            styles.ruleEyebrow,
            {
              color: isRuleSwitch ? t.amberText : t.domains.flexibility.softText,
              fontFamily: BrioFonts.monoBold,
            },
          ]}>
          RIGHT · NUMBER
        </Text>
        <Text
          numberOfLines={2}
          style={[
            styles.ruleValue,
            compact ? styles.ruleValueCompact : null,
            { color: t.ink, fontFamily: BrioFonts.display },
          ]}>
          {rightRule.label}
        </Text>
      </View>
    </View>
  );
}

/**
 * Twin sculpted Sunburst Canyon Beacon cards (Left Emblem + Right Astrolabe Dial).
 */
function TwinBeaconStage({
  leftShape,
  leftTone,
  rightNumber,
  leftMatches,
  rightMatches,
  feedbackKind,
  wasLureTrap = false,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  leftShape: BeaconShape;
  leftTone: BeaconTone;
  rightNumber: number;
  leftMatches: boolean;
  rightMatches: boolean;
  feedbackKind: RoundFeedbackKind | null;
  wasLureTrap?: boolean;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const emblemPalette = paletteForTone(leftTone, t.dark);
  const leftBgGrad = `${gradientPrefix}-left-bg`;
  const rightBgGrad = `${gradientPrefix}-right-bg`;
  const brassGrad = `${gradientPrefix}-brass`;

  const skyTop = t.dark ? '#181E47' : '#FCE9CB';
  const skyLow = t.dark ? '#2E2554' : '#F3C593';
  const dialSkyTop = t.dark ? '#162148' : '#FBE4C3';
  const dialSkyLow = t.dark ? '#23315C' : '#EAB882';
  const brassRingStart = t.dark ? '#FDE68A' : '#E5A94C';
  const brassRingEnd = t.dark ? '#B45309' : '#9A5B13';
  const dialInnerFill = t.dark ? '#101737' : '#FFFBF2';
  const dialTickColor = t.dark ? 'rgba(253, 230, 138, 0.58)' : 'rgba(133, 77, 14, 0.55)';

  const cardBorderFor = (beaconMatches: boolean) => {
    if (feedbackKind === null) {
      return {
        border: t.dark ? 'rgba(255, 206, 146, 0.30)' : '#D9A676',
        lip: t.dark ? '#0A0E24' : '#B57B48',
      };
    }
    if (beaconMatches) {
      return { border: t.mint, lip: t.mintLip };
    }
    return { border: t.coral, lip: t.coralLip };
  };

  const leftBorders = cardBorderFor(leftMatches);
  const rightBorders = cardBorderFor(rightMatches);

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-stage' : 'beacon-stage')}
      style={styles.stageWrap}>
      <View style={styles.beaconsRow}>
        {/* Left Beacon: Geometric Shape Emblem + Colorblind-Safe Label */}
        <View
          testID={testId(GAME_ID, compact ? 'tutorial-left-beacon' : 'left-beacon')}
          accessibilityLabel={`Left beacon: ${toneLabel(leftTone)} ${shapeLabel(leftShape)}`}
          style={[
            styles.beaconCard,
            compact ? styles.beaconCardCompact : null,
            {
              backgroundColor: skyLow,
              borderColor: leftBorders.border,
              borderBottomColor: leftBorders.lip,
            },
          ]}>
          <View style={[styles.beaconSvgBox, compact ? styles.beaconSvgBoxCompact : null]}>
            <Svg width="100%" height="100%" viewBox="0 0 120 104" preserveAspectRatio="xMidYMid meet">
              <Defs>
                <LinearGradient id={leftBgGrad} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor={skyTop} />
                  <Stop offset="100%" stopColor={skyLow} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={120} height={104} fill={`url(#${leftBgGrad})`} />
              {/* Subtle canyon arch silhouette */}
              <Path
                d="M 14 104 L 14 48 A 46 46 0 0 1 106 48 L 106 104 Z"
                fill={t.dark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(255, 253, 245, 0.42)'}
              />
              {/* Emblem glow aura */}
              <Circle cx={60} cy={52} r={36} fill={emblemPalette.aura} />
              <BeaconEmblemGlyph shape={leftShape} palette={emblemPalette} />
            </Svg>
          </View>

          <View
            style={[
              styles.emblemLabelPill,
              {
                backgroundColor: emblemPalette.chipBg,
                borderColor: hexAlpha(emblemPalette.fill, t.dark ? 0.55 : 0.35),
              },
            ]}>
            <Text
              numberOfLines={1}
              style={[
                styles.emblemLabelText,
                { color: emblemPalette.chipText, fontFamily: BrioFonts.monoBold },
              ]}>
              {shapeLabel(leftShape).toUpperCase()} · {toneLabel(leftTone).toUpperCase()}
            </Text>
          </View>

          {feedbackKind !== null ? (
            <View
              style={[
                styles.beaconMatchDot,
                {
                  pointerEvents: 'none',
                  backgroundColor: leftMatches ? t.mint : t.coral,
                },
              ]}>
              {leftMatches ? (
                <Check size={12} color="#FFFFFF" strokeWidth={3} />
              ) : (
                <X size={12} color="#FFFFFF" strokeWidth={3} />
              )}
            </View>
          ) : null}
        </View>

        {/* Right Beacon: Brass Astrolabe Numeral Dial */}
        <View
          testID={testId(GAME_ID, compact ? 'tutorial-right-beacon' : 'right-beacon')}
          accessibilityLabel={`Right beacon: number ${rightNumber}`}
          style={[
            styles.beaconCard,
            compact ? styles.beaconCardCompact : null,
            {
              backgroundColor: dialSkyLow,
              borderColor: rightBorders.border,
              borderBottomColor: rightBorders.lip,
            },
          ]}>
          <View style={[styles.beaconSvgBox, compact ? styles.beaconSvgBoxCompact : null]}>
            <Svg width="100%" height="100%" viewBox="0 0 120 104" preserveAspectRatio="xMidYMid meet">
              <Defs>
                <LinearGradient id={rightBgGrad} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor={dialSkyTop} />
                  <Stop offset="100%" stopColor={dialSkyLow} />
                </LinearGradient>
                <LinearGradient id={brassGrad} x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0%" stopColor={brassRingStart} />
                  <Stop offset="100%" stopColor={brassRingEnd} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={120} height={104} fill={`url(#${rightBgGrad})`} />
              {/* Outer brass astrolabe halo */}
              <Circle
                cx={60}
                cy={52}
                r={43}
                fill="none"
                stroke={`url(#${brassGrad})`}
                strokeWidth={4.5}
              />
              {/* Engraved tick marks */}
              {ASTROLABE_TICKS.map((tick) => (
                <Line
                  key={tick.key}
                  x1={tick.x1}
                  y1={tick.y1}
                  x2={tick.x2}
                  y2={tick.y2}
                  stroke={dialTickColor}
                  strokeWidth={tick.isCardinal ? 2.2 : 1.3}
                  strokeLinecap="round"
                />
              ))}
              {/* Inner luminous dial plate */}
              <Circle
                cx={60}
                cy={52}
                r={31}
                fill={dialInnerFill}
                stroke={t.dark ? 'rgba(253, 230, 138, 0.42)' : '#C88D3B'}
                strokeWidth={1.6}
              />
            </Svg>

            {/* Centered crisp tabular numeral inside the astrolabe dial */}
            <View style={[styles.dialNumeralOverlay, { pointerEvents: 'none' }]}>
              <Text
                style={[
                  styles.dialNumeral,
                  compact ? styles.dialNumeralCompact : null,
                  { color: t.ink, fontFamily: BrioFonts.monoBold },
                ]}>
                {rightNumber}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.emblemLabelPill,
              {
                backgroundColor: t.dark ? 'rgba(253, 230, 138, 0.14)' : 'rgba(255, 251, 242, 0.88)',
                borderColor: t.dark ? 'rgba(253, 230, 138, 0.30)' : '#D8B179',
              },
            ]}>
            <Text
              numberOfLines={1}
              style={[
                styles.emblemLabelText,
                {
                  color: t.dark ? '#FDE68A' : '#7C4A12',
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              {rightNumber % 2 === 0 ? `DIAL ${rightNumber} · EVEN` : `DIAL ${rightNumber} · ODD`}
            </Text>
          </View>

          {feedbackKind !== null ? (
            <View
              style={[
                styles.beaconMatchDot,
                {
                  pointerEvents: 'none',
                  backgroundColor: rightMatches ? t.mint : t.coral,
                },
              ]}>
              {rightMatches ? (
                <Check size={12} color="#FFFFFF" strokeWidth={3} />
              ) : (
                <X size={12} color="#FFFFFF" strokeWidth={3} />
              )}
            </View>
          ) : null}
        </View>
      </View>

      {/* Instant feedback pill overlay */}
      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'round-feedback')}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.72)',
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
                  : wasLureTrap
                    ? 'LURE TRAP'
                    : 'MISS'}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type ChoiceButtonTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Large tactile 3D judgment button (`minHeight: 64`, `onPressIn` with double-fire guard).
 */
function DecisionButton({
  choice,
  label,
  onPress,
  disabled,
  tone = 'idle',
  testID: buttonTestID,
  t,
}: {
  choice: BeaconChoice;
  label: string;
  onPress: (choice: BeaconChoice) => void;
  disabled: boolean;
  tone?: ChoiceButtonTone;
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
    if (choice === 'both') {
      return {
        bg: t.dark ? '#133A3A' : '#E7F8F2',
        border: t.dark ? 'rgba(52, 211, 153, 0.48)' : '#7AD3B5',
        lip: t.dark ? '#082020' : '#45A989',
        fg: t.dark ? '#A7F3D0' : '#0B5D46',
      };
    }
    return {
      bg: t.dark ? '#282356' : '#F3EDFF',
      border: t.dark ? 'rgba(167, 139, 250, 0.45)' : '#C4B5FD',
      lip: t.dark ? '#151133' : '#8B74D6',
      fg: t.dark ? '#DDD6FE' : '#43328E',
    };
  }, [choice, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={label}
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
        onPress(choice);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress(choice);
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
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
        {choice === 'both' ? (
          <Check size={20} color={palette.fg} strokeWidth={3} />
        ) : (
          <X size={20} color={palette.fg} strokeWidth={3} />
        )}
        <Text
          style={[
            styles.choiceLabel,
            { color: palette.fg, fontFamily: BrioFonts.display },
          ]}>
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Interactive 2-step guided practice inside `<TutorialFrame>`.
 */
function TwinBeaconsTutorial({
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
    choice: BeaconChoice;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        leftRuleId: 'star-or-diamond' as LeftRuleId,
        rightRuleId: 'even' as RightRuleId,
        leftShape: 'star' as BeaconShape,
        leftTone: 'coral' as BeaconTone,
        rightNumber: 6,
        leftMatches: true,
        rightMatches: true,
        expected: 'both' as BeaconChoice,
        prompt: 'Check both rules: Star matches Left AND 6 is Even.',
      };
    }
    return {
      leftRuleId: 'star-or-diamond' as LeftRuleId,
      rightRuleId: 'even' as RightRuleId,
      leftShape: 'diamond' as BeaconShape,
      leftTone: 'amber' as BeaconTone,
      rightNumber: 7,
      leftMatches: true,
      rightMatches: false,
      expected: 'not-both' as BeaconChoice,
      prompt: 'Watch for lures: Diamond matches Left, but 7 is Odd.',
    };
  }, [step]);

  const handleTap = useCallback(
    (choice: BeaconChoice) => {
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
          message: 'Both beacons matched their rules — tap BOTH MATCH when both pass.',
          actionLabel: 'Try a Lure',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Star matches STAR or DIAMOND, and 6 is EVEN — tap BOTH MATCH.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Lure dodged! If even one beacon fails its rule, tap NOT BOTH.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Diamond matches Left, but 7 is Odd — tap NOT BOTH.',
    };
  }, [attempt, onComplete, step]);

  const toneFor = (choice: BeaconChoice): ChoiceButtonTone => {
    if (!attempt) return 'idle';
    if (attempt.correct) return choice === attempt.choice ? 'correct' : 'idle';
    if (choice === attempt.choice) return 'wrong';
    if (choice === demo.expected) return 'hint';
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

      <DualRulesBanner
        leftRuleId={demo.leftRuleId}
        rightRuleId={demo.rightRuleId}
        isRuleSwitch={false}
        compact
        t={t}
      />

      <TwinBeaconStage
        leftShape={demo.leftShape}
        leftTone={demo.leftTone}
        rightNumber={demo.rightNumber}
        leftMatches={demo.leftMatches}
        rightMatches={demo.rightMatches}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={120}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <View
        testID={testId(GAME_ID, 'tutorial-controls')}
        style={styles.controlsRow}>
        <DecisionButton
          choice="both"
          label="BOTH MATCH"
          onPress={handleTap}
          disabled={Boolean(attempt?.correct)}
          tone={toneFor('both')}
          testID={testId(GAME_ID, 'tutorial-choice', 'both')}
          t={t}
        />
        <DecisionButton
          choice="not-both"
          label="NOT BOTH"
          onPress={handleTap}
          disabled={Boolean(attempt?.correct)}
          tone={toneFor('not-both')}
          testID={testId(GAME_ID, 'tutorial-choice', 'not-both')}
          t={t}
        />
      </View>
    </TutorialFrame>
  );
}

export default function TwinBeaconsScreen(props: TwinBeaconsScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    twinBeaconsReducer,
    undefined,
    createInitialTwinBeaconsState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof twinBeaconsReducer>[1]) => {
      const current = stateRef.current;
      const next = twinBeaconsReducer(current, action);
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

  const [stageScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentTrial: DualSignalTrial | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.95);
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

  // Pause-safe per-trial countdown timer.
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
          ruleSwitchEvery: state.config.ruleSwitchEvery,
          lureRate: state.config.lureRate,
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
          bothCorrect: state.stats.bothCorrect,
          bothTotal: state.stats.bothTotal,
          lureCorrect: state.stats.lureCorrect,
          lureTotal: state.stats.lureTotal,
          lureTrapCount: state.stats.lureTrapCount,
          lureAccuracy: finalSummary.lureAccuracy,
          ruleSwitchCorrect: state.stats.ruleSwitchCorrect,
          ruleSwitchTotal: state.stats.ruleSwitchTotal,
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

  const handleChoice = useCallback(
    (choice: BeaconChoice) => {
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

  // Web keyboard shortcuts (`ArrowLeft`/`1`/`Y` = Both Match, `ArrowRight`/`2`/`N` = Not Both).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let choice: BeaconChoice | null = null;
      if (
        event.key === 'ArrowLeft' ||
        event.key === '1' ||
        event.key === 'y' ||
        event.key === 'Y'
      ) {
        choice = 'both';
      } else if (
        event.key === 'ArrowRight' ||
        event.key === '2' ||
        event.key === 'n' ||
        event.key === 'N'
      ) {
        choice = 'not-both';
      }
      if (choice !== null) {
        event.preventDefault();
        handleChoice(choice);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleChoice, state.paused, state.phase]);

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
    currentTrial && currentTrial.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentTrial.timeLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.3;

  const choiceToneFor = (choice: BeaconChoice): ChoiceButtonTone => {
    const fb = state.lastFeedback;
    if (!fb) return 'idle';
    if (fb.kind === 'correct') {
      return choice === fb.chosenChoice ? 'correct' : 'idle';
    }
    if (choice === fb.chosenChoice) return 'wrong';
    if (choice === fb.expectedChoice) return 'hint';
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
        <TwinBeaconsTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentTrial !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Rule-switch badge + Mean RT */}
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

            {currentTrial.isRuleSwitch ? (
              <View
                testID={testId(GAME_ID, 'rule-switch-badge')}
                style={[
                  styles.ruleSwitchPill,
                  {
                    backgroundColor: t.amber,
                    borderColor: hexAlpha('#FFFFFF', 0.55),
                  },
                ]}>
                <Shuffle size={12} color={t.amberOn} strokeWidth={2.8} />
                <Text
                  style={[
                    styles.ruleSwitchText,
                    { color: t.amberOn, fontFamily: BrioFonts.display },
                  ]}>
                  NEW RULES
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
            testID={testId(GAME_ID, 'round-timer-bar')}
            style={[styles.timerTrack, { backgroundColor: t.track }]}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${Math.round(timerProgress * 100)}%`,
                  backgroundColor: timerUrgent
                    ? t.coral
                    : currentTrial.isRuleSwitch
                      ? t.amber
                      : t.domains.attention.accent,
                },
              ]}
            />
          </View>

          {/* Active Left & Right Beacon Rules */}
          <DualRulesBanner
            leftRuleId={currentTrial.leftRuleId}
            rightRuleId={currentTrial.rightRuleId}
            isRuleSwitch={currentTrial.isRuleSwitch}
            t={t}
          />

          {/* Twin Canyon Beacon Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <TwinBeaconStage
              leftShape={currentTrial.leftShape}
              leftTone={currentTrial.leftTone}
              rightNumber={currentTrial.rightNumber}
              leftMatches={currentTrial.leftMatches}
              rightMatches={currentTrial.rightMatches}
              feedbackKind={state.lastFeedback?.kind ?? null}
              wasLureTrap={state.lastFeedback?.wasLureTrap ?? false}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-beacons"
              t={t}
            />
          </Animated.View>

          {/* Two Large Tactile 3D Judgment Buttons */}
          <View
            testID={testId(GAME_ID, 'controls')}
            style={styles.controlsRow}>
            <DecisionButton
              choice="both"
              label="BOTH MATCH"
              onPress={handleChoice}
              disabled={state.phase !== 'playing' || state.paused}
              tone={choiceToneFor('both')}
              testID={testId(GAME_ID, 'choice', 'both')}
              t={t}
            />
            <DecisionButton
              choice="not-both"
              label="NOT BOTH"
              onPress={handleChoice}
              disabled={state.phase !== 'playing' || state.paused}
              tone={choiceToneFor('not-both')}
              testID={testId(GAME_ID, 'choice', 'not-both')}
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
            label="Mean reaction"
            value={summary.meanReactionMs !== null ? `${summary.meanReactionMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.lureAccuracy !== null ? (
            <StatRow
              label="Lure defense"
              value={`${Math.round(summary.lureAccuracy * 100)}% (${state.stats.lureCorrect}/${state.stats.lureTotal})`}
              testID={testId(GAME_ID, 'result-lure-accuracy')}
            />
          ) : null}
          <StatRow
            label="Lure traps"
            value={String(state.stats.lureTrapCount)}
            testID={testId(GAME_ID, 'result-lure-traps')}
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
  ruleSwitchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  ruleSwitchText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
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
  rulesRow: {
    flexDirection: 'row',
    gap: 10,
  },
  rulePlaque: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    paddingHorizontal: 10,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  rulePlaqueCompact: {
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 14,
  },
  ruleEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  ruleValue: {
    fontSize: 13.5,
    lineHeight: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  ruleValueCompact: {
    fontSize: 12,
    lineHeight: 15,
  },
  stageWrap: {
    position: 'relative',
  },
  beaconsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  beaconCard: {
    flex: 1,
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 4,
    padding: 8,
    alignItems: 'center',
    gap: 7,
    overflow: 'hidden',
    position: 'relative',
  },
  beaconCardCompact: {
    borderRadius: 16,
    padding: 6,
    gap: 5,
  },
  beaconSvgBox: {
    width: '100%',
    aspectRatio: 120 / 104,
    maxHeight: 144,
    borderRadius: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  beaconSvgBoxCompact: {
    maxHeight: 108,
    borderRadius: 11,
  },
  dialNumeralOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialNumeral: {
    fontSize: 40,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  dialNumeralCompact: {
    fontSize: 32,
  },
  emblemLabelPill: {
    width: '100%',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemLabelText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  beaconMatchDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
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
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  controlsRow: {
    flexDirection: 'row',
    gap: 12,
    paddingTop: 2,
  },
  choiceTouchWrap: {
    flex: 1,
    minHeight: 64,
  },
  choiceFace: {
    minHeight: 64,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  choiceLabel: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
