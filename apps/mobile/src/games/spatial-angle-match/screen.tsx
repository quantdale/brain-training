/**
 * Compass Wedge (`spatial-angle-match`) — Angular Perception & Orientation Invariance screen.
 *
 * Inspired by Monument Valley's Escher astrolabe geometry:
 *  - Renders an uncalibrated golden/indigo SVG astrolabe wedge (`20°..165°`) rotated
 *    to an arbitrary orientation (`0°..350°`) so players judge true angular span.
 *  - Two complementary modes:
 *    - `'measure'`: "What is this angle?" with 4 sculpted degree buttons (`minHeight >= 56`).
 *    - `'match-wedge'`: "Pick the matching angle" from 4 differently-rotated SVG wedges
 *      (`minHeight >= 84`).
 *  - On feedback, reveals the exact degree arc label directly on the astrolabe wedge
 *    (and on each mini-wedge in match mode) to calibrate real angular intuition.
 */
import { Check, Compass, Flame, Timer, X } from 'lucide-react-native';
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
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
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
  buildAngleMatchRound,
  compassWedgeReducer,
  computeSessionSummary,
  computeWedgeGeometry,
  createInitialCompassWedgeState,
  meanOf,
  type AngleChoiceOption,
  type AngleMatchRound,
  type ChoiceIndex,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 480;
const MISS_FEEDBACK_MS = 860;
const DEGREE_BUTTON_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 56);
const WEDGE_BUTTON_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 84);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface CompassWedgeScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type ChoiceFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint';

interface WedgePalette {
  readonly sectorFill: string;
  readonly rayStroke: string;
  readonly arcStroke: string;
  readonly arcGlow: string;
  readonly pivotFill: string;
  readonly pivotStroke: string;
}

function resolveWedgePalette(tone: ChoiceFeedbackTone, t: BrioTheme): WedgePalette {
  if (tone === 'correct' || tone === 'hint') {
    return {
      sectorFill: hexAlpha(t.mint, t.dark ? 0.34 : 0.28),
      rayStroke: t.mint,
      arcStroke: t.dark ? '#A7F3D0' : t.mint,
      arcGlow: hexAlpha(t.mint, 0.28),
      pivotFill: t.mint,
      pivotStroke: '#FFFFFF',
    };
  }
  if (tone === 'wrong') {
    return {
      sectorFill: hexAlpha(t.coral, t.dark ? 0.34 : 0.26),
      rayStroke: t.coral,
      arcStroke: t.dark ? '#FECACA' : t.coral,
      arcGlow: hexAlpha(t.coral, 0.28),
      pivotFill: t.coral,
      pivotStroke: '#FFFFFF',
    };
  }
  if (t.dark) {
    return {
      sectorFill: 'rgba(245, 184, 46, 0.28)',
      rayStroke: '#F9C74F',
      arcStroke: '#FFE399',
      arcGlow: 'rgba(129, 140, 248, 0.32)',
      pivotFill: '#F5B82E',
      pivotStroke: '#FFF7DF',
    };
  }
  return {
    sectorFill: 'rgba(229, 152, 25, 0.24)',
    rayStroke: '#3748A6',
    arcStroke: '#C97B08',
    arcGlow: 'rgba(245, 184, 46, 0.30)',
    pivotFill: '#D9860B',
    pivotStroke: '#FFFDF7',
  };
}

interface CardVisual {
  readonly bg: string;
  readonly border: string;
  readonly lip: string;
  readonly ink: string;
}

function resolveChoiceCardVisual(tone: ChoiceFeedbackTone, t: BrioTheme): CardVisual {
  if (tone === 'correct' || tone === 'hint') {
    return {
      bg: t.mint,
      border: hexAlpha('#FFFFFF', 0.45),
      lip: t.mintLip,
      ink: t.mintOn,
    };
  }
  if (tone === 'wrong') {
    return {
      bg: t.coral,
      border: hexAlpha('#FFFFFF', 0.45),
      lip: t.coralLip,
      ink: t.coralOn,
    };
  }
  if (t.dark) {
    return {
      bg: '#18244D',
      border: '#4A62B8',
      lip: '#0E1633',
      ink: '#EDF2FF',
    };
  }
  return {
    bg: '#FAF4EA',
    border: '#CEB692',
    lip: '#A98E67',
    ink: '#212D5E',
  };
}

/**
 * Pure SVG rendering of an uncalibrated Escher astrolabe angle wedge.
 * Used for both the hero reference astrolabe and the 4 mini-wedge option cards.
 */
function AstrolabeWedgeSvg({
  size,
  startDeg,
  angleDeg,
  tone,
  detailed = true,
  t,
}: {
  readonly size: number;
  readonly startDeg: number;
  readonly angleDeg: number;
  readonly tone: ChoiceFeedbackTone;
  readonly detailed?: boolean;
  readonly t: BrioTheme;
}) {
  const cx = size / 2;
  const cy = size / 2;
  const outerRingR = size * 0.45;
  const innerRingR = size * 0.29;
  const rayRadius = size * 0.41;
  const arcRadius = size * 0.22;

  const geom = useMemo(
    () =>
      computeWedgeGeometry({
        cx,
        cy,
        rayRadius,
        arcRadius,
        labelRadius: size * 0.32,
        startDeg,
        angleDeg,
      }),
    [angleDeg, arcRadius, cx, cy, rayRadius, size, startDeg],
  );

  const palette = useMemo(() => resolveWedgePalette(tone, t), [t, tone]);

  const ringStroke = t.dark
    ? 'rgba(155, 182, 255, 0.28)'
    : 'rgba(55, 72, 166, 0.20)';
  const subtleRingStroke = t.dark
    ? 'rgba(249, 199, 79, 0.18)'
    : 'rgba(181, 116, 7, 0.16)';
  const diamondFill = t.dark
    ? 'rgba(249, 199, 79, 0.45)'
    : 'rgba(181, 116, 7, 0.42)';

  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {/* Uncalibrated celestial astrolabe rings (no degree ticks to prevent counting) */}
      <Circle
        cx={cx}
        cy={cy}
        r={outerRingR}
        fill="none"
        stroke={ringStroke}
        strokeWidth={detailed ? 1.5 : 1.1}
      />
      {detailed ? (
        <>
          <Circle
            cx={cx}
            cy={cy}
            r={outerRingR - 6}
            fill="none"
            stroke={subtleRingStroke}
            strokeWidth={1}
            strokeDasharray="4 4"
          />
          <Circle
            cx={cx}
            cy={cy}
            r={innerRingR}
            fill="none"
            stroke={subtleRingStroke}
            strokeWidth={1}
          />
          {/* Ornamental cardinal diamond jewels */}
          <Path
            d={`M ${cx} ${cy - outerRingR - 3.5} L ${cx + 2.8} ${cy - outerRingR} L ${cx} ${cy - outerRingR + 3.5} L ${cx - 2.8} ${cy - outerRingR} Z`}
            fill={diamondFill}
          />
          <Path
            d={`M ${cx} ${cy + outerRingR - 3.5} L ${cx + 2.8} ${cy + outerRingR} L ${cx} ${cy + outerRingR + 3.5} L ${cx - 2.8} ${cy + outerRingR} Z`}
            fill={diamondFill}
          />
          <Path
            d={`M ${cx - outerRingR - 3.5} ${cy} L ${cx - outerRingR} ${cy - 2.8} L ${cx - outerRingR + 3.5} ${cy} L ${cx - outerRingR} ${cy + 2.8} Z`}
            fill={diamondFill}
          />
          <Path
            d={`M ${cx + outerRingR - 3.5} ${cy} L ${cx + outerRingR} ${cy - 2.8} L ${cx + outerRingR + 3.5} ${cy} L ${cx + outerRingR} ${cy + 2.8} Z`}
            fill={diamondFill}
          />
        </>
      ) : null}

      {/* Luminous angle sector fill */}
      <Path d={geom.sectorPath} fill={palette.sectorFill} />

      {/* Soft halo + crisp inner degree arc */}
      <Path
        d={geom.arcPath}
        fill="none"
        stroke={palette.arcGlow}
        strokeWidth={detailed ? 6.5 : 4.5}
        strokeLinecap="round"
      />
      <Path
        d={geom.arcPath}
        fill="none"
        stroke={palette.arcStroke}
        strokeWidth={detailed ? 2.6 : 2}
        strokeLinecap="round"
      />

      {/* Two sharp bounding rays */}
      <Line
        x1={cx}
        y1={cy}
        x2={geom.startPoint.x}
        y2={geom.startPoint.y}
        stroke={palette.rayStroke}
        strokeWidth={detailed ? 3.2 : 2.4}
        strokeLinecap="round"
      />
      <Line
        x1={cx}
        y1={cy}
        x2={geom.endPoint.x}
        y2={geom.endPoint.y}
        stroke={palette.rayStroke}
        strokeWidth={detailed ? 3.2 : 2.4}
        strokeLinecap="round"
      />

      {/* Ray endpoint jewels */}
      <Circle
        cx={geom.startPoint.x}
        cy={geom.startPoint.y}
        r={detailed ? 3.5 : 2.3}
        fill={palette.arcStroke}
      />
      <Circle
        cx={geom.endPoint.x}
        cy={geom.endPoint.y}
        r={detailed ? 3.5 : 2.3}
        fill={palette.arcStroke}
      />

      {/* Central astrolabe brass pivot hub */}
      <Circle
        cx={cx}
        cy={cy}
        r={detailed ? 5.5 : 3.6}
        fill={palette.pivotFill}
        stroke={palette.pivotStroke}
        strokeWidth={detailed ? 1.8 : 1.2}
      />
    </Svg>
  );
}

/**
 * Hero Escher Astrolabe Protractor Stage showing the reference rotated angle wedge
 * and revealing the exact degree arc label during feedback.
 */
function AstrolabeStage({
  round,
  feedbackKind,
  pointsEarned,
  compact = false,
  testIdPrefix,
  t,
}: {
  readonly round: AngleMatchRound;
  readonly feedbackKind: RoundFeedbackKind | null;
  readonly pointsEarned?: number;
  readonly compact?: boolean;
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const stageSize = compact ? 168 : 204;
  const cx = stageSize / 2;
  const cy = stageSize / 2;

  const revealGeom = useMemo(
    () =>
      computeWedgeGeometry({
        cx,
        cy,
        rayRadius: stageSize * 0.41,
        arcRadius: stageSize * 0.22,
        labelRadius: stageSize * 0.30,
        startDeg: round.targetStartDeg,
        angleDeg: round.targetAngleDeg,
      }),
    [cx, cy, round.targetAngleDeg, round.targetStartDeg, stageSize],
  );

  const blueprintBg = t.dark ? '#10193A' : '#F8F1E5';
  const blueprintGrid = t.dark ? 'rgba(148, 178, 255, 0.11)' : 'rgba(65, 86, 155, 0.09)';
  const blueprintCorner = t.dark ? 'rgba(255, 212, 121, 0.48)' : 'rgba(164, 114, 52, 0.45)';

  const frameBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(155, 182, 255, 0.30)'
          : '#D7C09E';

  const frameLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#080D22'
          : '#BA9D77';

  const wedgeTone: ChoiceFeedbackTone =
    feedbackKind === 'correct'
      ? 'correct'
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? 'wrong'
        : 'idle';

  const promptText =
    round.mode === 'measure' ? 'WHAT IS THIS ANGLE?' : 'PICK THE MATCHING ANGLE';

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-astrolabe' : 'astrolabe-stage')}
      style={[
        styles.blueprintFrame,
        compact ? styles.blueprintFrameCompact : null,
        {
          backgroundColor: blueprintBg,
          borderColor: frameBorder,
          borderBottomColor: frameLip,
          borderWidth: feedbackKind !== null ? 2 : 1.5,
        },
      ]}>
      {/* Architectural Escher astrolabe blueprint backdrop */}
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg width="100%" height="100%" viewBox="0 0 300 260" preserveAspectRatio="none">
          <Rect x={0} y={0} width={300} height={260} fill={blueprintBg} />
          {[30, 60, 90, 120, 150, 180, 210, 240, 270].map((x) => (
            <Line
              key={`vx-${x}`}
              x1={x}
              y1={0}
              x2={x}
              y2={260}
              stroke={blueprintGrid}
              strokeWidth={1}
            />
          ))}
          {[26, 52, 78, 104, 130, 156, 182, 208, 234].map((y) => (
            <Line
              key={`hy-${y}`}
              x1={0}
              y1={y}
              x2={300}
              y2={y}
              stroke={blueprintGrid}
              strokeWidth={1}
            />
          ))}
          {/* Corner registration brackets */}
          <Path d="M 12 24 L 12 12 L 24 12" fill="none" stroke={blueprintCorner} strokeWidth={1.6} />
          <Path d="M 276 12 L 288 12 L 288 24" fill="none" stroke={blueprintCorner} strokeWidth={1.6} />
          <Path d="M 12 236 L 12 248 L 24 248" fill="none" stroke={blueprintCorner} strokeWidth={1.6} />
          <Path d="M 276 248 L 288 248 L 288 236" fill="none" stroke={blueprintCorner} strokeWidth={1.6} />
        </Svg>
      </View>

      {/* Top mode prompt chip */}
      <View style={[styles.promptChipRow, { pointerEvents: 'none' }]}>
        <View
          testID={testId(GAME_ID, testIdPrefix, 'mode-prompt')}
          style={[
            styles.promptChip,
            {
              backgroundColor: t.dark
                ? 'rgba(24, 36, 77, 0.90)'
                : 'rgba(255, 250, 240, 0.94)',
              borderColor: t.dark ? 'rgba(255, 212, 121, 0.34)' : '#DFC7A2',
            },
          ]}>
          <Compass size={13} color={t.amber} strokeWidth={2.5} />
          <Text
            style={[
              styles.promptChipText,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {promptText}
          </Text>
        </View>
      </View>

      {/* Centered SVG Astrolabe Wedge */}
      <View style={styles.astrolabeCenter}>
        <View
          accessible
          accessibilityLabel={`Rotated geometric angle wedge`}
          style={{ width: stageSize, height: stageSize, position: 'relative' }}>
          <AstrolabeWedgeSvg
            size={stageSize}
            startDeg={round.targetStartDeg}
            angleDeg={round.targetAngleDeg}
            tone={wedgeTone}
            detailed
            t={t}
          />

          {/* Brief degree arc label revealed directly on the astrolabe during feedback */}
          {feedbackKind !== null ? (
            <View
              testID={testId(GAME_ID, testIdPrefix, 'arc-degree-reveal')}
              style={[
                styles.arcDegreeTag,
                {
                  left: Math.max(4, Math.min(stageSize - 56, revealGeom.bisectorPoint.x - 26)),
                  top: Math.max(4, Math.min(stageSize - 28, revealGeom.bisectorPoint.y - 12)),
                  backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                  borderColor: 'rgba(255, 255, 255, 0.88)',
                  pointerEvents: 'none',
                },
              ]}>
              <Text style={[styles.arcDegreeText, { fontFamily: BrioFonts.monoBold }]}>
                {round.targetAngleDeg}°
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Post-answer feedback summary pill */}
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
                ? `+${pointsEarned ?? 0} · ${round.targetAngleDeg}°`
                : feedbackKind === 'timeout'
                  ? `TIME'S UP · ${round.targetAngleDeg}°`
                  : `EXACT ANGLE · ${round.targetAngleDeg}°`}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Single sculpted 3D answer button — renders either a crisp degree number (`'measure'`)
 * or a rotated mini-astrolabe SVG wedge (`'match-wedge'`, `minHeight >= 84`).
 */
function AngleOptionCard({
  option,
  mode,
  onPress,
  disabled,
  tone,
  revealAngle,
  reducedMotion,
  testID: buttonTestID,
  t,
}: {
  readonly option: AngleChoiceOption;
  readonly mode: AngleMatchRound['mode'];
  readonly onPress: (index: ChoiceIndex) => void;
  readonly disabled: boolean;
  readonly tone: ChoiceFeedbackTone;
  readonly revealAngle: boolean;
  readonly reducedMotion: boolean;
  readonly testID: string;
  readonly t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const visual = useMemo(() => resolveChoiceCardVisual(tone, t), [t, tone]);

  const isWedgeMode = mode === 'match-wedge';
  const wedgeTone: ChoiceFeedbackTone =
    tone === 'correct' || tone === 'hint'
      ? 'correct'
      : tone === 'wrong'
        ? 'wrong'
        : 'idle';

  const cardBg = isWedgeMode
    ? tone === 'correct' || tone === 'hint'
      ? hexAlpha(t.mint, t.dark ? 0.24 : 0.16)
      : tone === 'wrong'
        ? hexAlpha(t.coral, t.dark ? 0.24 : 0.16)
        : t.dark
          ? '#142048'
          : '#FAF4EA'
    : visual.bg;

  const cardBorder = isWedgeMode
    ? tone === 'correct' || tone === 'hint'
      ? t.mint
      : tone === 'wrong'
        ? t.coral
        : t.dark
          ? '#465EB0'
          : '#CEB692'
    : visual.border;

  const cardLip = isWedgeMode
    ? tone === 'correct' || tone === 'hint'
      ? t.mintLip
      : tone === 'wrong'
        ? t.coralLip
        : t.dark
          ? '#0B1330'
          : '#A98E67'
    : visual.lip;

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={
        isWedgeMode
          ? `Wedge option ${option.index + 1}`
          : `${option.angleDeg} degrees`
      }
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 560,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) {
          pressY.setValue(0);
          return;
        }
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={() => {
        if (disabled) return;
        onPress(option.index);
      }}
      style={[
        styles.optionPressableWrap,
        isWedgeMode ? styles.optionPressableWedge : styles.optionPressableMeasure,
      ]}>
      <Animated.View
        style={[
          styles.optionCardFace,
          isWedgeMode ? styles.optionCardWedge : styles.optionCardMeasure,
          {
            backgroundColor: cardBg,
            borderColor: cardBorder,
            borderBottomColor: cardLip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        {isWedgeMode ? (
          <View style={styles.miniWedgeWrap}>
            <AstrolabeWedgeSvg
              size={72}
              startDeg={option.startDeg}
              angleDeg={option.angleDeg}
              tone={wedgeTone}
              detailed={false}
              t={t}
            />
            {revealAngle ? (
              <View
                style={[
                  styles.miniDegreeBadge,
                  {
                    backgroundColor:
                      tone === 'correct' || tone === 'hint'
                        ? t.mint
                        : tone === 'wrong'
                          ? t.coral
                          : t.dark
                            ? 'rgba(16, 25, 58, 0.92)'
                            : 'rgba(33, 45, 94, 0.86)',
                    pointerEvents: 'none',
                  },
                ]}>
                <Text style={[styles.miniDegreeText, { fontFamily: BrioFonts.monoBold }]}>
                  {option.angleDeg}°
                </Text>
              </View>
            ) : null}
          </View>
        ) : (
          <Text
            style={[
              styles.degreeChoiceText,
              { color: visual.ink, fontFamily: BrioFonts.display },
            ]}>
            {option.angleDeg}°
          </Text>
        )}
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2×2 grid of 4 tactile choices (either degree keycaps or rotated SVG wedges).
 */
function AngleChoiceGrid({
  round,
  onSelectIndex,
  disabled,
  chosenIndex,
  feedbackKind,
  reducedMotion,
  testIdPrefix,
  t,
}: {
  readonly round: AngleMatchRound;
  readonly onSelectIndex: (index: ChoiceIndex) => void;
  readonly disabled: boolean;
  readonly chosenIndex: ChoiceIndex | null;
  readonly feedbackKind: RoundFeedbackKind | null;
  readonly reducedMotion: boolean;
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const toneFor = (index: ChoiceIndex): ChoiceFeedbackTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return index === round.correctIndex ? 'correct' : 'idle';
    }
    if (index === chosenIndex) return 'wrong';
    if (index === round.correctIndex) return 'hint';
    return 'idle';
  };

  const revealAngles = feedbackKind !== null;

  return (
    <View style={styles.choiceGrid} testID={testId(GAME_ID, testIdPrefix, 'choices')}>
      <View style={styles.choiceGridRow}>
        {round.options.slice(0, 2).map((opt) => (
          <AngleOptionCard
            key={opt.index}
            option={opt}
            mode={round.mode}
            onPress={onSelectIndex}
            disabled={disabled}
            tone={toneFor(opt.index)}
            revealAngle={revealAngles}
            reducedMotion={reducedMotion}
            testID={testId(GAME_ID, testIdPrefix, 'choice', String(opt.index))}
            t={t}
          />
        ))}
      </View>
      <View style={styles.choiceGridRow}>
        {round.options.slice(2, 4).map((opt) => (
          <AngleOptionCard
            key={opt.index}
            option={opt}
            mode={round.mode}
            onPress={onSelectIndex}
            disabled={disabled}
            tone={toneFor(opt.index)}
            revealAngle={revealAngles}
            reducedMotion={reducedMotion}
            testID={testId(GAME_ID, testIdPrefix, 'choice', String(opt.index))}
            t={t}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`.
 * - Step 0: Identify a rotated `90°` right angle (`mode: 'measure'`).
 * - Step 1: Match a rotated `45°` wedge among 4 differently-rotated wedges (`mode: 'match-wedge'`).
 */
function CompassWedgeTutorial({
  onComplete,
  onSkip,
  reducedMotion,
  t,
}: {
  readonly onComplete: () => void;
  readonly onSkip?: () => void;
  readonly reducedMotion: boolean;
  readonly t: BrioTheme;
}) {
  const [step, setStep] = useState<0 | 1>(0);
  const [attempt, setAttempt] = useState<{
    readonly choiceIndex: ChoiceIndex;
    readonly correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      const round = buildAngleMatchRound({
        index: 0,
        mode: 'measure',
        targetAngleDeg: 90,
        targetStartDeg: 35,
        optionAngles: [45, 90, 120, 150],
        minGapDeg: 30,
        timeLimitMs: 11000,
      });
      return {
        round,
        prompt: 'Even when tilted, a crisp corner spans 90°. Tap the matching degree measure.',
      };
    }
    const round = buildAngleMatchRound({
      index: 1,
      mode: 'match-wedge',
      targetAngleDeg: 45,
      targetStartDeg: 25,
      optionAngles: [80, 45, 115, 150],
      optionStartDegs: [105, 175, 245, 315],
      minGapDeg: 30,
      timeLimitMs: 11000,
    });
    return {
      round,
      prompt: 'Now match the exact 45° span — ignore which direction each twin points.',
    };
  }, [step]);

  const handleSelect = useCallback(
    (choiceIndex: ChoiceIndex) => {
      if (attempt?.correct) return;
      const correct = choiceIndex === demo.round.correctIndex;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ choiceIndex, correct });
    },
    [attempt?.correct, demo.round.correctIndex],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact! A perpendicular right-angle corner is always 90°, at any tilt.',
          actionLabel: 'Try Wedge Match',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Compare the rays to a square corner — tap 90°.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Spot on! You matched the 45° span across rotation.',
        actionLabel: 'Start Judging',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Look for the sharp half-right-angle (45°) wedge regardless of tilt.',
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

      <AstrolabeStage
        round={demo.round}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={120}
        compact
        testIdPrefix="tutorial"
        t={t}
      />

      <AngleChoiceGrid
        round={demo.round}
        onSelectIndex={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenIndex={attempt?.choiceIndex ?? null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        reducedMotion={reducedMotion}
        testIdPrefix="tutorial"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function CompassWedgeScreen(props: CompassWedgeScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    compassWedgeReducer,
    undefined,
    createInitialCompassWedgeState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof compassWedgeReducer>[1]) => {
    const current = stateRef.current;
    const next = compassWedgeReducer(current, action);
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

  const currentRound: AngleMatchRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.95);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 400,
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

  // Pause-safe feedback beat before advancing to the next angle round.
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
          minGapDeg: state.config.minGapDeg,
          adaptiveLevel: state.staircase.level,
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
          measureCorrect: state.stats.measureCorrect,
          measureTotal: state.stats.measureTotal,
          matchWedgeCorrect: state.stats.matchWedgeCorrect,
          matchWedgeTotal: state.stats.matchWedgeTotal,
          matchWedgeAccuracy: finalSummary.matchWedgeAccuracy,
          meanAbsErrorDeg: finalSummary.meanAbsErrorDeg,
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
    (choiceIndex: ChoiceIndex) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', choiceIndex, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts (`1`–`4`) for desktop accessibility.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let idx: ChoiceIndex | null = null;
      if (event.key === '1') idx = 0;
      else if (event.key === '2') idx = 1;
      else if (event.key === '3') idx = 2;
      else if (event.key === '4') idx = 3;
      if (idx !== null) {
        event.preventDefault();
        handleSelectChoice(idx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectChoice, state.paused, state.phase]);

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
  const timerUrgent = timerProgress <= 0.28;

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
        <CompassWedgeTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Mean think time */}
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
                {liveMeanRt !== null ? `${(liveMeanRt / 1000).toFixed(1)} s` : '— s'}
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
                  backgroundColor: timerUrgent ? t.coral : t.domains.spatial.accent,
                },
              ]}
            />
          </View>

          {/* Escher Astrolabe Protractor Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <AstrolabeStage
              round={currentRound}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              testIdPrefix="play"
              t={t}
            />
          </Animated.View>

          {/* 2×2 Sculpted Degree / Rotated-Wedge Choice Grid */}
          <AngleChoiceGrid
            round={currentRound}
            onSelectIndex={handleSelectChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenIndex={state.lastFeedback?.chosenIndex ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            reducedMotion={reducedMotion}
            testIdPrefix="play"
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
            label="Mean time"
            value={
              summary.meanReactionMs !== null
                ? `${(summary.meanReactionMs / 1000).toFixed(2)} s`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.matchWedgeAccuracy !== null ? (
            <StatRow
              label="Wedge match"
              value={`${Math.round(summary.matchWedgeAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-match-wedge-accuracy')}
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
  blueprintFrame: {
    width: '100%',
    minHeight: 268,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
    paddingVertical: 12,
    paddingHorizontal: 12,
    justifyContent: 'space-between',
  },
  blueprintFrameCompact: {
    minHeight: 228,
    borderRadius: 18,
    paddingVertical: 10,
  },
  promptChipRow: {
    alignItems: 'center',
    zIndex: 2,
  },
  promptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  promptChipText: {
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  astrolabeCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  arcDegreeTag: {
    position: 'absolute',
    minWidth: 52,
    height: 24,
    paddingHorizontal: 7,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 3,
  },
  arcDegreeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
    alignItems: 'center',
    zIndex: 4,
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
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
  choiceGrid: {
    gap: 10,
    paddingTop: 2,
  },
  choiceGridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  optionPressableWrap: {
    flex: 1,
  },
  optionPressableMeasure: {
    minHeight: DEGREE_BUTTON_MIN_HEIGHT,
  },
  optionPressableWedge: {
    minHeight: WEDGE_BUTTON_MIN_HEIGHT,
  },
  optionCardFace: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionCardMeasure: {
    minHeight: DEGREE_BUTTON_MIN_HEIGHT,
    paddingVertical: 10,
  },
  optionCardWedge: {
    minHeight: WEDGE_BUTTON_MIN_HEIGHT,
    paddingVertical: 6,
  },
  degreeChoiceText: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: 0.4,
    fontVariant: ['tabular-nums'],
  },
  miniWedgeWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  miniDegreeBadge: {
    position: 'absolute',
    bottom: 0,
    right: -10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
  },
  miniDegreeText: {
    color: '#FFFFFF',
    fontSize: 10.5,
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
