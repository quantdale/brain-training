/**
 * Polarity Swap — Stimulus-Response Spatial Compatibility Flip screen.
 *
 * Aurora Peaks visual craft:
 *  - Top Polarity Banner pairs distinct shape, emblem, border style, and text
 *    for 100% colorblind accessibility:
 *      • `SAME SIDE`: solid teal circle badge + `=` glyph
 *        ("Tap the SAME side as the glowing orb")
 *      • `OPPOSITE SIDE`: dashed crimson/amber diamond badge + `⇄` glyph
 *        ("Tap the OPPOSITE side from the glowing orb")
 *  - Sculpted SVG Split Aurora Horizon stage (`LEFT` pillar | aurora axis | `RIGHT`
 *    pillar) lights a glowing orb on one pillar, framed by a crisp diamond halo
 *    whenever `inverted` polarity activates.
 *  - Wide 3D tactile LEFT / RIGHT paddles (`minHeight: 68`) with instant
 *    `onPressIn` response, double-fire guard, and Web Left/Right/A/D keys.
 */
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Flame,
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
  RadialGradient,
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
  STAGE_VIEWBOX_HEIGHT,
  STAGE_VIEWBOX_WIDTH,
  computeSessionSummary,
  createInitialPolaritySwapState,
  meanOf,
  polaritySwapReducer,
  sideLabel,
  type PolarityMode,
  type PolarityRound,
  type RoundFeedbackKind,
  type Side,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 250;
const MISS_FEEDBACK_MS = 450;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface PolaritySwapScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Colorblind-safe geometric emblem for polarity state:
 *  - `direct`: solid circle badge containing a bold `=` glyph
 *  - `inverted`: dashed diamond badge containing a bold `⇄` swap glyph
 */
function PolarityGlyphIcon({
  polarity,
  color,
}: {
  polarity: PolarityMode;
  color: string;
}) {
  if (polarity === 'direct') {
    return (
      <Svg width={22} height={22} viewBox="0 0 24 24">
        <Circle
          cx={12}
          cy={12}
          r={10}
          fill={hexAlpha(color, 0.2)}
          stroke={color}
          strokeWidth={2}
        />
        <Line
          x1={7.5}
          y1={9.5}
          x2={16.5}
          y2={9.5}
          stroke={color}
          strokeWidth={2.4}
          strokeLinecap="round"
        />
        <Line
          x1={7.5}
          y1={14.5}
          x2={16.5}
          y2={14.5}
          stroke={color}
          strokeWidth={2.4}
          strokeLinecap="round"
        />
      </Svg>
    );
  }
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Polygon
        points="12,1.8 22.2,12 12,22.2 1.8,12"
        fill={hexAlpha(color, 0.18)}
        stroke={color}
        strokeWidth={1.8}
        strokeDasharray="3.2 2.2"
        strokeLinejoin="round"
      />
      <Path
        d="M 7.5 9.5 L 16.5 9.5 M 13.8 7 L 16.5 9.5 L 13.8 12"
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M 16.5 14.5 L 7.5 14.5 M 10.2 12 L 7.5 14.5 L 10.2 17"
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * Top Aurora Peaks Polarity Banner: distinct shape, icon, border style, color,
 * and cue text so SAME SIDE vs OPPOSITE SIDE is unmistakable at a glance.
 */
function AuroraPolarityBanner({
  polarity,
  isRuleSwitch,
  compact = false,
  testIdKey,
  t,
}: {
  polarity: PolarityMode;
  isRuleSwitch: boolean;
  compact?: boolean;
  testIdKey: string;
  t: BrioTheme;
}) {
  const isInverted = polarity === 'inverted';
  const pillBg = isInverted ? t.coral : t.domains.speed.accent;
  const pillLip = isInverted ? t.coralLip : t.domains.speed.lip;
  const pillOn = isInverted ? t.coralOn : t.domains.speed.onAccent;
  const cardBg = isInverted ? t.coralSoft : t.domains.speed.soft;
  const cardBorder = isInverted
    ? hexAlpha(t.coral, t.dark ? 0.6 : 0.52)
    : t.domains.speed.softBorder;
  const promptColor = isInverted ? t.coralText : t.domains.speed.softText;

  return (
    <View
      testID={testId(GAME_ID, testIdKey)}
      accessibilityRole="text"
      accessibilityLabel={
        isInverted
          ? 'Rule OPPOSITE SIDE. Tap the opposite side from the glowing orb.'
          : 'Rule SAME SIDE. Tap the same side as the glowing orb.'
      }
      style={[
        styles.ruleBanner,
        compact ? styles.ruleBannerCompact : null,
        {
          backgroundColor: cardBg,
          borderColor: cardBorder,
          borderBottomColor: pillLip,
          borderStyle: isInverted ? 'dashed' : 'solid',
        },
      ]}>
      <View style={styles.ruleBannerTopRow}>
        <View
          style={[
            styles.rulePill,
            {
              backgroundColor: pillBg,
              borderBottomColor: pillLip,
              borderRadius: isInverted ? 8 : 999,
            },
          ]}>
          <PolarityGlyphIcon polarity={polarity} color={pillOn} />
          <Text
            style={[
              styles.rulePillLabel,
              { color: pillOn, fontFamily: BrioFonts.display },
            ]}>
            {isInverted ? 'OPPOSITE SIDE ⇄' : 'SAME SIDE ='}
          </Text>
        </View>

        {isRuleSwitch ? (
          <View
            testID={testId(
              GAME_ID,
              compact ? 'tutorial-rule-switch' : 'rule-switch-badge',
            )}
            style={[
              styles.switchChip,
              {
                backgroundColor: t.amber,
                borderColor: hexAlpha('#FFFFFF', 0.45),
              },
            ]}>
            <View style={styles.switchDiamondPip} />
            <Text
              style={[
                styles.switchChipText,
                { color: t.amberOn, fontFamily: BrioFonts.display },
              ]}>
              FLIP
            </Text>
          </View>
        ) : null}
      </View>

      <Text
        style={[
          styles.rulePromptText,
          compact ? styles.rulePromptTextCompact : null,
          { color: promptColor, fontFamily: BrioFonts.semibold },
        ]}>
        {isInverted
          ? 'Tap the OPPOSITE side from the glowing orb'
          : 'Tap the SAME side as the glowing orb'}
      </Text>
    </View>
  );
}

/**
 * Sculpted SVG Split Aurora Horizon stage:
 * LEFT pillar | glowing aurora polarity axis | RIGHT pillar,
 * illuminating a luminous orb on one pillar (with a crisp diamond halo when
 * inverted polarity is active).
 */
function AuroraPolarityStage({
  polarity,
  orbSide,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  polarity: PolarityMode;
  orbSide: Side;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const skyGradId = `${gradientPrefix}-sky`;
  const auroraGradId = `${gradientPrefix}-aurora`;
  const axisGradId = `${gradientPrefix}-axis`;
  const orbCoreGradId = `${gradientPrefix}-orb-core`;
  const orbGlowGradId = `${gradientPrefix}-orb-glow`;

  const isInverted = polarity === 'inverted';
  const accentColor = isInverted ? t.coral : t.domains.speed.accent;
  const accentLip = isInverted ? t.coralLip : t.domains.speed.lip;

  const skyTop = isInverted
    ? t.dark
      ? '#21112C'
      : '#34193E'
    : t.dark
      ? '#0D1E34'
      : '#162F4D';
  const skyMid = isInverted
    ? t.dark
      ? '#34193B'
      : '#4A224F'
    : t.dark
      ? '#13314D'
      : '#1F486B';
  const skyLow = isInverted
    ? t.dark
      ? '#492243'
      : '#662D52'
    : t.dark
      ? '#1A4461'
      : '#28607D';

  const peakBack = isInverted ? '#261433' : '#102740';
  const peakFront = isInverted ? '#190D24' : '#0A1B30';

  const auroraStart = isInverted ? '#FB7185' : '#2DD4BF';
  const auroraEnd = isInverted ? '#FBBF24' : '#38BDF8';

  const leftActive = orbSide === 'left';
  const rightActive = orbSide === 'right';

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
        : accentLip;

  const orbCx = orbSide === 'left' ? 78 : 222;
  const orbCy = 90;
  const orbCoreTop = isInverted ? '#FFF7ED' : '#F0FDFA';
  const orbCoreMid = isInverted ? '#FDBA74' : '#5EEAD4';
  const orbCoreEdge = isInverted ? '#E11D48' : '#0D9488';

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-stage' : 'stage-frame')}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          backgroundColor: skyMid,
        },
      ]}>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${STAGE_VIEWBOX_WIDTH} ${STAGE_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={skyTop} />
            <Stop offset="55%" stopColor={skyMid} />
            <Stop offset="100%" stopColor={skyLow} />
          </LinearGradient>
          <LinearGradient id={auroraGradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={auroraStart} stopOpacity="0.08" />
            <Stop offset="45%" stopColor={auroraStart} stopOpacity="0.48" />
            <Stop offset="80%" stopColor={auroraEnd} stopOpacity="0.38" />
            <Stop offset="100%" stopColor={auroraEnd} stopOpacity="0.06" />
          </LinearGradient>
          <LinearGradient id={axisGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={auroraStart} stopOpacity="0.2" />
            <Stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.9" />
            <Stop offset="100%" stopColor={auroraEnd} stopOpacity="0.25" />
          </LinearGradient>
          <RadialGradient id={orbGlowGradId} cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={auroraStart} stopOpacity="0.58" />
            <Stop offset="65%" stopColor={auroraEnd} stopOpacity="0.22" />
            <Stop offset="100%" stopColor={auroraEnd} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id={orbCoreGradId} cx="36%" cy="32%" r="68%">
            <Stop offset="0%" stopColor={orbCoreTop} />
            <Stop offset="45%" stopColor={orbCoreMid} />
            <Stop offset="100%" stopColor={orbCoreEdge} />
          </RadialGradient>
        </Defs>

        {/* Aurora Horizon sky backdrop */}
        <Rect
          x={0}
          y={0}
          width={STAGE_VIEWBOX_WIDTH}
          height={STAGE_VIEWBOX_HEIGHT}
          fill={`url(#${skyGradId})`}
        />

        {/* Subtle starfield */}
        <Circle cx={32} cy={20} r={1.2} fill="#FFFFFF" opacity={0.55} />
        <Circle cx={118} cy={16} r={1} fill="#FFFFFF" opacity={0.42} />
        <Circle cx={196} cy={22} r={1.3} fill="#FFFFFF" opacity={0.5} />
        <Circle cx={270} cy={18} r={1.1} fill="#FFFFFF" opacity={0.45} />
        <Circle cx={248} cy={38} r={0.9} fill="#FFFFFF" opacity={0.35} />
        <Circle cx={60} cy={36} r={0.9} fill="#FFFFFF" opacity={0.35} />

        {/* Flowing Aurora Horizon ribbons */}
        <Path
          d="M 0 52 Q 75 18 150 48 T 300 34 L 300 72 Q 225 46 150 76 T 0 84 Z"
          fill={`url(#${auroraGradId})`}
        />

        {/* Distant alpine horizon silhouettes */}
        <Path
          d="M 0 188 L 0 144 L 46 108 L 90 138 L 132 100 L 176 134 L 220 104 L 266 136 L 300 118 L 300 188 Z"
          fill={peakBack}
          opacity={0.72}
        />
        <Path
          d="M 0 188 L 0 156 L 56 128 L 114 158 L 150 132 L 196 156 L 248 126 L 300 154 L 300 188 Z"
          fill={peakFront}
          opacity={0.86}
        />

        {/* LEFT Aurora pillar */}
        <Rect
          x={14}
          y={22}
          width={126}
          height={142}
          rx={18}
          fill={
            leftActive ? hexAlpha(auroraStart, 0.16) : 'rgba(12, 18, 36, 0.42)'
          }
          stroke={
            leftActive
              ? auroraStart
              : 'rgba(255, 255, 255, 0.14)'
          }
          strokeWidth={leftActive ? 2.2 : 1.3}
          strokeDasharray={leftActive && isInverted ? '6 4' : undefined}
        />

        {/* RIGHT Aurora pillar */}
        <Rect
          x={160}
          y={22}
          width={126}
          height={142}
          rx={18}
          fill={
            rightActive ? hexAlpha(auroraStart, 0.16) : 'rgba(12, 18, 36, 0.42)'
          }
          stroke={
            rightActive
              ? auroraStart
              : 'rgba(255, 255, 255, 0.14)'
          }
          strokeWidth={rightActive ? 2.2 : 1.3}
          strokeDasharray={rightActive && isInverted ? '6 4' : undefined}
        />

        {/* Center Aurora Polarity Axis */}
        <Line
          x1={150}
          y1={14}
          x2={150}
          y2={174}
          stroke={`url(#${axisGradId})`}
          strokeWidth={2}
          strokeDasharray={isInverted ? '6 4' : undefined}
        />
        {isInverted ? (
          <Polygon
            points="150,79 159,90 150,101 141,90"
            fill={auroraEnd}
            stroke="#FFFFFF"
            strokeWidth={1.4}
            opacity={0.95}
          />
        ) : (
          <Circle
            cx={150}
            cy={90}
            r={6.5}
            fill={auroraStart}
            stroke="#FFFFFF"
            strokeWidth={1.4}
            opacity={0.95}
          />
        )}

        {/* Active Pillar Orb + Polarity Halo */}
        <G transform={`translate(${orbCx}, ${orbCy})`}>
          {/* Soft ambient radiance */}
          <Circle cx={0} cy={0} r={48} fill={`url(#${orbGlowGradId})`} />

          {isInverted ? (
            <>
              {/* Crisp rotated diamond halo for INVERTED polarity */}
              <Polygon
                points="0,-42 42,0 0,42 -42,0"
                fill={hexAlpha('#FBBF24', 0.1)}
                stroke="#FBBF24"
                strokeWidth={2.2}
                strokeDasharray="6 3.5"
                strokeLinejoin="round"
              />
              <Polygon
                points="0,-32 32,0 0,32 -32,0"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth={1.3}
                opacity={0.78}
                strokeLinejoin="round"
              />
            </>
          ) : (
            <>
              {/* Calm solid concentric circle rings for SAME SIDE */}
              <Circle
                cx={0}
                cy={0}
                r={36}
                fill="none"
                stroke="#5EEAD4"
                strokeWidth={2.2}
                opacity={0.85}
              />
              <Circle
                cx={0}
                cy={0}
                r={29}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth={1.1}
                opacity={0.55}
              />
            </>
          )}

          {/* Grounded orb shadow */}
          <Circle cx={0} cy={4} r={22} fill="#080B1C" opacity={0.34} />

          {/* Luminous beveled Aurora Orb */}
          <Circle
            cx={0}
            cy={0}
            r={22}
            fill={`url(#${orbCoreGradId})`}
            stroke="#FFFFFF"
            strokeWidth={2}
          />

          {/* Specular pearl highlight */}
          <Circle cx={-7} cy={-7} r={5.5} fill="#FFFFFF" opacity={0.78} />
          <Circle cx={7} cy={8} r={2.2} fill="#FFFFFF" opacity={0.45} />
        </G>
      </Svg>

      {/* Crisp pillar labels anchored to LEFT and RIGHT halves */}
      <View style={[styles.pillarLabelsRow, { pointerEvents: 'none' }]}>
        <View style={styles.pillarLabelSlot}>
          <Text
            style={[
              styles.pillarLabelText,
              {
                color: leftActive ? '#FFFFFF' : 'rgba(226, 238, 255, 0.56)',
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            LEFT
          </Text>
        </View>
        <View style={styles.pillarLabelSlot}>
          <Text
            style={[
              styles.pillarLabelText,
              {
                color: rightActive ? '#FFFFFF' : 'rgba(226, 238, 255, 0.56)',
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            RIGHT
          </Text>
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
            <Text
              style={[
                styles.feedbackPillText,
                { fontFamily: BrioFonts.monoBold },
              ]}>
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

type PaddleTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Wide tactile 3D side paddle (`minHeight: 68`, `onPressIn` + double-fire guard).
 */
function PolarityPaddleButton({
  side,
  onPress,
  disabled,
  tone = 'idle',
  polarity,
  testID: buttonTestID,
  t,
}: {
  side: Side;
  onPress: (side: Side) => void;
  disabled: boolean;
  tone?: PaddleTone;
  polarity: PolarityMode;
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
        ink: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.36),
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
    const accentBorder =
      polarity === 'inverted'
        ? hexAlpha(t.coral, t.dark ? 0.5 : 0.45)
        : t.domains.speed.softBorder;
    return {
      bg: t.dark ? '#182442' : '#FFFDF9',
      border: accentBorder,
      lip: t.dark ? '#091026' : '#CAB8A4',
      ink: t.ink,
    };
  }, [polarity, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`${sideLabel(side)} paddle`}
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
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        {side === 'left' ? (
          <>
            <ArrowLeft size={22} color={palette.ink} strokeWidth={2.9} />
            <Text
              style={[
                styles.paddleLabel,
                { color: palette.ink, fontFamily: BrioFonts.display },
              ]}>
              LEFT
            </Text>
          </>
        ) : (
          <>
            <Text
              style={[
                styles.paddleLabel,
                { color: palette.ink, fontFamily: BrioFonts.display },
              ]}>
              RIGHT
            </Text>
            <ArrowRight size={22} color={palette.ink} strokeWidth={2.9} />
          </>
        )}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Dual-paddle row below the Aurora Horizon stage.
 */
function PolarityPaddleDeck({
  onSelectSide,
  disabled,
  chosenSide,
  expectedSide,
  feedbackKind,
  polarity,
  testIdPrefix,
  t,
}: {
  onSelectSide: (side: Side) => void;
  disabled: boolean;
  chosenSide: Side | null;
  expectedSide: Side | null;
  feedbackKind: RoundFeedbackKind | null;
  polarity: PolarityMode;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (side: Side): PaddleTone => {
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
      style={styles.paddleDeck}
      testID={testId(GAME_ID, testIdPrefix)}>
      <PolarityPaddleButton
        side="left"
        onPress={onSelectSide}
        disabled={disabled}
        tone={toneFor('left')}
        polarity={polarity}
        testID={testId(GAME_ID, testIdPrefix, 'left')}
        t={t}
      />
      <PolarityPaddleButton
        side="right"
        onPress={onSelectSide}
        disabled={disabled}
        tone={toneFor('right')}
        polarity={polarity}
        testID={testId(GAME_ID, testIdPrefix, 'right')}
        t={t}
      />
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: SAME SIDE (`direct`), orb on Left -> tap Left.
 *  - Step 1: OPPOSITE SIDE (`inverted`), orb on Left -> tap Right.
 */
function PolaritySwapTutorial({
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
    side: Side;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        polarity: 'direct' as PolarityMode,
        isRuleSwitch: false,
        orbSide: 'left' as Side,
        expected: 'left' as Side,
      };
    }
    return {
      polarity: 'inverted' as PolarityMode,
      isRuleSwitch: true,
      orbSide: 'left' as Side,
      expected: 'right' as Side,
    };
  }, [step]);

  const handleTap = useCallback(
    (side: Side) => {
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
          message:
            'Spot on! During SAME SIDE rounds, tap the paddle under the glowing orb.',
          actionLabel: 'Try OPPOSITE SIDE',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message:
          'Polarity is SAME SIDE — the orb glows on the Left, so tap LEFT.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message:
          'Clean inversion! Watch the top banner and diamond halo for polarity flips.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message:
        'Polarity flipped to OPPOSITE SIDE — the orb is on the Left, so strike RIGHT.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <AuroraPolarityBanner
        polarity={demo.polarity}
        isRuleSwitch={demo.isRuleSwitch}
        compact
        testIdKey="tutorial-rule-banner"
        t={t}
      />

      <AuroraPolarityStage
        polarity={demo.polarity}
        orbSide={demo.orbSide}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={145}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <PolarityPaddleDeck
        onSelectSide={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenSide={attempt?.side ?? null}
        expectedSide={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        polarity={demo.polarity}
        testIdPrefix="tutorial-paddles"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function PolaritySwapScreen(props: PolaritySwapScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    polaritySwapReducer,
    undefined,
    createInitialPolaritySwapState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof polaritySwapReducer>[1]) => {
      const current = stateRef.current;
      const next = polaritySwapReducer(current, action);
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
        (current.phase === 'playing' || current.phase === 'feedback') &&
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

  const currentRound: PolarityRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.95);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 430,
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

  // Pause-safe feedback beat before advancing to the next trial.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'correct'
      ? CORRECT_FEEDBACK_MS
      : MISS_FEEDBACK_MS;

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
    const { startedAtMs, completedAtMs } = session.completionWallClock(
      state.startedAtMs,
    );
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
          invertRate: state.config.invertRate,
          switchRate: state.config.switchRate,
          adaptiveLevel: state.adaptiveLevel,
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
          directCorrect: state.stats.directCorrect,
          directTotal: state.stats.directTotal,
          invertedCorrect: state.stats.invertedCorrect,
          invertedTotal: state.stats.invertedTotal,
          invertedAccuracy: finalSummary.invertedAccuracy,
          ruleSwitchCount: state.stats.ruleSwitchCount,
          ruleSwitchCorrect: state.stats.ruleSwitchCorrect,
          ruleSwitchAccuracy: finalSummary.ruleSwitchAccuracy,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          inversionCostMs: finalSummary.inversionCostMs,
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

  const handleSelectSide = useCallback(
    (side: Side) => {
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

  // Web keyboard Left/Right arrow & A/D shortcut support.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let side: Side | null = null;
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
        side = 'left';
      } else if (
        event.key === 'ArrowRight' ||
        event.key === 'd' ||
        event.key === 'D'
      ) {
        side = 'right';
      }
      if (side !== null) {
        event.preventDefault();
        handleSelectSide(side);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectSide, state.paused, state.phase]);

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
    state.phase === 'intro'
      ? 'intro'
      : state.phase === 'results'
        ? 'results'
        : 'session';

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
        <PolaritySwapTutorial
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
                    color:
                      state.stats.streak >= 3 ? t.amberText : t.inkSecondary,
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
                    : currentRound.isInverted
                      ? t.amber
                      : t.domains.speed.accent,
                },
              ]}
            />
          </View>

          {/* Top Aurora Peaks Polarity Banner */}
          <AuroraPolarityBanner
            polarity={currentRound.polarity}
            isRuleSwitch={currentRound.isRuleSwitch}
            testIdKey="rule-banner"
            t={t}
          />

          {/* Sculpted SVG Split Aurora Horizon stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <AuroraPolarityStage
              polarity={currentRound.polarity}
              orbSide={currentRound.orbSide}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-stage"
              t={t}
            />
          </Animated.View>

          {/* Wide tactile 3D LEFT / RIGHT paddles */}
          <PolarityPaddleDeck
            onSelectSide={handleSelectSide}
            disabled={state.phase !== 'playing' || state.paused}
            chosenSide={state.lastFeedback?.chosenSide ?? null}
            expectedSide={state.lastFeedback?.expectedSide ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            polarity={currentRound.polarity}
            testIdPrefix="paddles"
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
            value={
              summary.meanReactionMs !== null ? `${summary.meanReactionMs} ms` : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.invertedAccuracy !== null ? (
            <StatRow
              label="Inverted accuracy"
              value={`${Math.round(summary.invertedAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-inverted-accuracy')}
            />
          ) : null}
          {summary.inversionCostMs !== null ? (
            <StatRow
              label="Inversion cost"
              value={`${summary.inversionCostMs >= 0 ? '+' : ''}${summary.inversionCostMs} ms`}
              testID={testId(GAME_ID, 'result-inversion-cost')}
            />
          ) : null}
          {state.stats.ruleSwitchCount > 0 ? (
            <StatRow
              label="Rule switches"
              value={`${state.stats.ruleSwitchCorrect}/${state.stats.ruleSwitchCount}`}
              testID={testId(GAME_ID, 'result-rule-switches')}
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
  ruleBanner: {
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
    alignItems: 'center',
  },
  ruleBannerCompact: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 4,
    borderRadius: 15,
  },
  ruleBannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  rulePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderBottomWidth: 2.5,
  },
  rulePillLabel: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  switchChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  switchDiamondPip: {
    width: 6,
    height: 6,
    backgroundColor: '#FFFFFF',
    transform: [{ rotate: '45deg' }],
  },
  switchChipText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  rulePromptText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  rulePromptTextCompact: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  stageFrame: {
    width: '100%',
    aspectRatio: STAGE_VIEWBOX_WIDTH / STAGE_VIEWBOX_HEIGHT,
    maxHeight: 214,
    borderRadius: 22,
    borderWidth: 2,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  stageFrameCompact: {
    maxHeight: 162,
    borderRadius: 18,
  },
  pillarLabelsRow: {
    position: 'absolute',
    bottom: 8,
    left: 14,
    right: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  pillarLabelSlot: {
    width: '44%',
    alignItems: 'center',
  },
  pillarLabelText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.4,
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
  paddleDeck: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
    paddingTop: 4,
    paddingBottom: 2,
  },
  paddleTouchWrap: {
    flex: 1,
    minHeight: 68,
  },
  paddleFace: {
    flex: 1,
    minHeight: 68,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingHorizontal: 14,
  },
  paddleLabel: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
});
