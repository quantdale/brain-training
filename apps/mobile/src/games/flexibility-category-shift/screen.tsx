/**
 * Facet Shift — 3-Dimensional Shifting Comparison screen.
 *
 * Aurora Peaks visual craft:
 *  - Top Aurora Rule Banner displays `MATCH SHAPE?`, `MATCH COUNT?`, or
 *    `MATCH FILL?` with a distinct geometric icon, pill silhouette, color
 *    token, and coral `NEW RULE` highlight chip whenever the rule shifts.
 *  - Sculpted Aurora Peaks SVG Comparison Stage presents two beveled relic
 *    cards side by side, each rendering 1–3 crisp colorblind-safe SVG glyphs
 *    (circle, triangle, diamond, star) with solid, diagonal-striped, or
 *    hollow fills.
 *  - Wide 3D tactile `SAME` / `DIFFERENT` buttons (`minHeight: 64`) with
 *    instant `onPressIn` response, double-fire guard, and Web Left/Right keys.
 */
import {
  Check,
  Equal,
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
  Line,
  LinearGradient,
  Path,
  Pattern,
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
  cardSummaryLabel,
  choiceLabel,
  computeSessionSummary,
  createInitialFacetShiftState,
  dimensionTitle,
  facetShiftReducer,
  fillLabel,
  meanOf,
  shapeLabel,
  type CardCount,
  type CardShape,
  type FacetDimension,
  type FacetShiftRound,
  type MatchChoice,
  type RelicCard,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 260;
const MISS_FEEDBACK_MS = 460;

const CARD_VIEWBOX_W = 120;
const CARD_VIEWBOX_H = 132;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface FacetShiftScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

interface GlyphSlot {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

const SLOTS_BY_COUNT: Record<CardCount, readonly GlyphSlot[]> = {
  1: [{ x: 60, y: 66, r: 25 }],
  2: [
    { x: 40, y: 47, r: 19 },
    { x: 80, y: 85, r: 19 },
  ],
  3: [
    { x: 60, y: 37, r: 17.5 },
    { x: 35, y: 86, r: 17.5 },
    { x: 85, y: 86, r: 17.5 },
  ],
};

function starPolygonPoints(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const angle = (-Math.PI / 2) + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(' ');
}

function trianglePolygonPoints(cx: number, cy: number, r: number): string {
  const topY = cy - r;
  const baseY = cy + r * 0.78;
  const halfW = r * 0.96;
  return `${cx.toFixed(1)},${topY.toFixed(1)} ${(cx + halfW).toFixed(1)},${baseY.toFixed(1)} ${(cx - halfW).toFixed(1)},${baseY.toFixed(1)}`;
}

function diamondPolygonPoints(cx: number, cy: number, r: number): string {
  const v = r * 1.06;
  const h = r * 0.84;
  return `${cx.toFixed(1)},${(cy - v).toFixed(1)} ${(cx + h).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + v).toFixed(1)} ${(cx - h).toFixed(1)},${cy.toFixed(1)}`;
}

/**
 * Distinct geometric glyph for each active dimension so color is never the
 * sole cue (shapes silhouette for SHAPE, 3-pip triad for COUNT, diagonal-striped
 * swatch for FILL).
 */
function DimensionGlyphIcon({
  dimension,
  color,
}: {
  dimension: FacetDimension;
  color: string;
}) {
  if (dimension === 'shape') {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Circle
          cx={8.5}
          cy={14.5}
          r={5.2}
          fill="none"
          stroke={color}
          strokeWidth={2.2}
        />
        <Polygon
          points="15.5,4.5 21,15.5 10,15.5"
          fill={color}
          opacity={0.92}
        />
      </Svg>
    );
  }
  if (dimension === 'count') {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Circle cx={12} cy={6.5} r={3.1} fill={color} />
        <Circle cx={6.8} cy={16.5} r={3.1} fill={color} />
        <Circle cx={17.2} cy={16.5} r={3.1} fill={color} />
      </Svg>
    );
  }
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Rect
        x={4}
        y={4}
        width={16}
        height={16}
        rx={3.5}
        fill="none"
        stroke={color}
        strokeWidth={2.1}
      />
      <Line x1={6.5} y1={17.5} x2={17.5} y2={6.5} stroke={color} strokeWidth={2.2} />
      <Line x1={6.5} y1={11.5} x2={11.5} y2={6.5} stroke={color} strokeWidth={2.2} />
      <Line x1={12.5} y1={17.5} x2={17.5} y2={12.5} stroke={color} strokeWidth={2.2} />
    </Svg>
  );
}

/** Crisp `≠` glyph for the DIFFERENT button. */
function NotEqualGlyph({ color, size = 21 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Line
        x1={5}
        y1={9}
        x2={19}
        y2={9}
        stroke={color}
        strokeWidth={2.8}
        strokeLinecap="round"
      />
      <Line
        x1={5}
        y1={15}
        x2={19}
        y2={15}
        stroke={color}
        strokeWidth={2.8}
        strokeLinecap="round"
      />
      <Line
        x1={16.5}
        y1={4.5}
        x2={7.5}
        y2={19.5}
        stroke={color}
        strokeWidth={2.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function dimensionAccentTokens(dimension: FacetDimension, t: BrioTheme) {
  if (dimension === 'shape') {
    return {
      accent: t.domains.flexibility.accent,
      lip: t.domains.flexibility.lip,
      onAccent: t.domains.flexibility.onAccent,
      soft: t.domains.flexibility.soft,
      border: t.domains.flexibility.softBorder,
      radius: 999,
    };
  }
  if (dimension === 'count') {
    return {
      accent: t.amber,
      lip: t.amberLip,
      onAccent: t.amberOn,
      soft: t.amberSoft,
      border: hexAlpha(t.amber, t.dark ? 0.45 : 0.44),
      radius: 10,
    };
  }
  return {
    accent: t.domains.speed.accent,
    lip: t.domains.speed.lip,
    onAccent: t.domains.speed.onAccent,
    soft: t.domains.speed.soft,
    border: t.domains.speed.softBorder,
    radius: 6,
  };
}

/**
 * Top Aurora Rule Banner: displays `MATCH SHAPE?`, `MATCH COUNT?`, or
 * `MATCH FILL?` with distinct icon, pill geometry, and `NEW RULE` badge on switches.
 */
function AuroraRuleBanner({
  dimension,
  isRuleSwitch,
  compact = false,
  testIdKey,
  t,
}: {
  dimension: FacetDimension;
  isRuleSwitch: boolean;
  compact?: boolean;
  testIdKey: string;
  t: BrioTheme;
}) {
  const palette = dimensionAccentTokens(dimension, t);
  const title = dimensionTitle(dimension);

  return (
    <View
      testID={testId(GAME_ID, testIdKey)}
      accessibilityRole="text"
      accessibilityLabel={isRuleSwitch ? `New rule: ${title}` : title}
      style={[
        styles.ruleBanner,
        compact ? styles.ruleBannerCompact : null,
        {
          backgroundColor: palette.soft,
          borderColor: isRuleSwitch ? t.coral : palette.border,
          borderBottomColor: isRuleSwitch ? t.coralLip : palette.lip,
        },
      ]}>
      <View style={styles.ruleBannerRow}>
        <View
          style={[
            styles.rulePill,
            {
              backgroundColor: palette.accent,
              borderBottomColor: palette.lip,
              borderRadius: palette.radius,
            },
          ]}>
          <DimensionGlyphIcon dimension={dimension} color={palette.onAccent} />
          <Text
            style={[
              styles.rulePillLabel,
              compact ? styles.rulePillLabelCompact : null,
              { color: palette.onAccent, fontFamily: BrioFonts.display },
            ]}>
            {title}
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
                backgroundColor: t.coral,
                borderColor: hexAlpha('#FFFFFF', 0.48),
              },
            ]}>
            <View style={styles.switchDiamondPip} />
            <Text style={[styles.switchChipText, { fontFamily: BrioFonts.display }]}>
              NEW RULE
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function RelicShapeGlyph({
  shape,
  cx,
  cy,
  r,
  fillValue,
  strokeColor,
  strokeWidth,
}: {
  shape: CardShape;
  cx: number;
  cy: number;
  r: number;
  fillValue: string;
  strokeColor: string;
  strokeWidth: number;
}) {
  switch (shape) {
    case 'circle':
      return (
        <Circle
          cx={cx}
          cy={cy}
          r={r}
          fill={fillValue}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
        />
      );
    case 'triangle':
      return (
        <Polygon
          points={trianglePolygonPoints(cx, cy, r)}
          fill={fillValue}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'diamond':
      return (
        <Polygon
          points={diamondPolygonPoints(cx, cy, r)}
          fill={fillValue}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'star':
      return (
        <Polygon
          points={starPolygonPoints(cx, cy, r * 1.08, r * 0.47)}
          fill={fillValue}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
  }
}

/**
 * Individual sculpted SVG Aurora relic card displaying 1–3 crisp glyphs with
 * unmistakably distinct solid, diagonal-striped, or hollow fills.
 */
function RelicCardPlate({
  card,
  idPrefix,
  compact = false,
  showTutorialBadge = false,
  testIdKey,
  t,
}: {
  card: RelicCard;
  idPrefix: string;
  compact?: boolean;
  showTutorialBadge?: boolean;
  testIdKey: string;
  t: BrioTheme;
}) {
  const solidGradId = `${idPrefix}-solid`;
  const stripePatId = `${idPrefix}-stripe`;
  const plateGradId = `${idPrefix}-plate`;

  const slots = SLOTS_BY_COUNT[card.count];

  // Uniform Aurora jewel ink across all 3 fills so fill texture, not hue, drives perception.
  const solidTop = t.dark ? '#C4B5FD' : '#7C3AED';
  const solidBottom = t.dark ? '#8B5CF6' : '#5B21B6';
  const glyphStroke = t.dark ? '#EDE9FE' : '#3B0764';
  const stripeBg = t.dark ? 'rgba(196, 181, 253, 0.16)' : '#F3EEFF';
  const stripeInk = t.dark ? '#C4B5FD' : '#5B21B6';

  const plateTop = t.dark ? '#1E2554' : '#FFFDF9';
  const plateBottom = t.dark ? '#14193D' : '#F3ECE1';
  const plateRim = t.dark ? 'rgba(196, 181, 253, 0.34)' : '#D7C9B7';
  const plateCornerPip = t.dark ? 'rgba(196, 181, 253, 0.42)' : 'rgba(91, 33, 182, 0.24)';

  const fillValue =
    card.fill === 'solid'
      ? `url(#${solidGradId})`
      : card.fill === 'striped'
        ? `url(#${stripePatId})`
        : 'none';
  const strokeWidth =
    card.fill === 'hollow' ? 3.8 : card.fill === 'striped' ? 2.4 : 2.1;

  return (
    <View
      testID={testId(GAME_ID, testIdKey)}
      accessibilityRole="image"
      accessibilityLabel={cardSummaryLabel(card)}
      style={styles.relicCardWrap}>
      <View
        style={[
          styles.relicCardFrame,
          compact ? styles.relicCardFrameCompact : null,
          {
            borderColor: plateRim,
            borderBottomColor: t.dark ? '#0B0F2B' : '#BFAEA0',
            backgroundColor: plateTop,
          },
        ]}>
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${CARD_VIEWBOX_W} ${CARD_VIEWBOX_H}`}
          preserveAspectRatio="xMidYMid meet">
          <Defs>
            <LinearGradient id={plateGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={plateTop} />
              <Stop offset="100%" stopColor={plateBottom} />
            </LinearGradient>
            <LinearGradient id={solidGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={solidTop} />
              <Stop offset="100%" stopColor={solidBottom} />
            </LinearGradient>
            <Pattern
              id={stripePatId}
              width={8}
              height={8}
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)">
              <Rect x={0} y={0} width={8} height={8} fill={stripeBg} />
              <Line
                x1={0}
                y1={0}
                x2={0}
                y2={8}
                stroke={stripeInk}
                strokeWidth={4.2}
              />
            </Pattern>
          </Defs>

          {/* Sculpted relic card face */}
          <Rect
            x={2}
            y={2}
            width={CARD_VIEWBOX_W - 4}
            height={CARD_VIEWBOX_H - 4}
            rx={14}
            fill={`url(#${plateGradId})`}
          />

          {/* Subtle engraved inner border */}
          <Rect
            x={7}
            y={7}
            width={CARD_VIEWBOX_W - 14}
            height={CARD_VIEWBOX_H - 14}
            rx={10}
            fill="none"
            stroke={plateCornerPip}
            strokeWidth={1}
          />

          {/* Four corner filigree studs */}
          <Circle cx={13} cy={13} r={1.6} fill={plateCornerPip} />
          <Circle cx={CARD_VIEWBOX_W - 13} cy={13} r={1.6} fill={plateCornerPip} />
          <Circle cx={13} cy={CARD_VIEWBOX_H - 13} r={1.6} fill={plateCornerPip} />
          <Circle
            cx={CARD_VIEWBOX_W - 13}
            cy={CARD_VIEWBOX_H - 13}
            r={1.6}
            fill={plateCornerPip}
          />

          {/* 1, 2, or 3 sculpted SVG shape glyphs */}
          {slots.map((slot, idx) => (
            <RelicShapeGlyph
              key={idx}
              shape={card.shape}
              cx={slot.x}
              cy={slot.y}
              r={slot.r}
              fillValue={fillValue}
              strokeColor={glyphStroke}
              strokeWidth={strokeWidth}
            />
          ))}
        </Svg>
      </View>

      {showTutorialBadge ? (
        <View
          testID={testId(GAME_ID, `${testIdKey}-badge`)}
          style={[
            styles.tutorialCardBadge,
            {
              backgroundColor: t.dark ? 'rgba(17, 22, 58, 0.9)' : 'rgba(255, 253, 249, 0.94)',
              borderColor: plateRim,
            },
          ]}>
          <Text
            numberOfLines={1}
            style={[
              styles.tutorialCardBadgeText,
              { color: t.ink, fontFamily: BrioFonts.monoBold },
            ]}>
            {`${card.count} · ${fillLabel(card.fill)} · ${shapeLabel(card.shape)}`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Aurora Peaks comparison stage housing two side-by-side sculpted SVG relic cards.
 */
function AuroraRelicStage({
  dimension,
  leftCard,
  rightCard,
  feedbackKind,
  pointsEarned,
  idPrefix,
  compact = false,
  showTutorialBadges = false,
  t,
}: {
  dimension: FacetDimension;
  leftCard: RelicCard;
  rightCard: RelicCard;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  idPrefix: string;
  compact?: boolean;
  showTutorialBadges?: boolean;
  t: BrioTheme;
}) {
  const palette = dimensionAccentTokens(dimension, t);
  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : palette.accent;
  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : palette.lip;

  const skyTop = t.dark ? '#101536' : '#1E2554';
  const skyLow = t.dark ? '#232056' : '#3E3574';

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-stage' : 'stage-frame')}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          backgroundColor: skyTop,
        },
      ]}>
      {/* Alpine aurora backdrop layer */}
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 320 200"
          preserveAspectRatio="xMidYMid slice">
          <Defs>
            <LinearGradient id={`${idPrefix}-sky`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={skyTop} />
              <Stop offset="100%" stopColor={skyLow} />
            </LinearGradient>
            <LinearGradient id={`${idPrefix}-ribbon`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor={palette.accent} stopOpacity="0.06" />
              <Stop offset="50%" stopColor={palette.accent} stopOpacity="0.38" />
              <Stop offset="100%" stopColor="#38BDF8" stopOpacity="0.08" />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={320} height={200} fill={`url(#${idPrefix}-sky)`} />
          <Path
            d="M 0 44 Q 80 12 160 40 T 320 30 L 320 74 Q 240 48 160 76 T 0 82 Z"
            fill={`url(#${idPrefix}-ribbon)`}
          />
          <Path
            d="M 0 200 L 0 156 L 52 122 L 106 154 L 160 118 L 214 152 L 270 120 L 320 150 L 320 200 Z"
            fill="#0D1130"
            opacity={0.62}
          />
          <Circle cx={30} cy={18} r={1.1} fill="#FFFFFF" opacity={0.5} />
          <Circle cx={158} cy={14} r={1.2} fill="#FFFFFF" opacity={0.55} />
          <Circle cx={286} cy={22} r={1.1} fill="#FFFFFF" opacity={0.45} />
        </Svg>
      </View>

      {/* Side-by-side relic cards */}
      <View style={styles.cardsRow}>
        <RelicCardPlate
          card={leftCard}
          idPrefix={`${idPrefix}-left`}
          compact={compact}
          showTutorialBadge={showTutorialBadges}
          testIdKey={compact ? 'tutorial-card-left' : 'card-left'}
          t={t}
        />

        <View
          style={[
            styles.vsDiamond,
            {
              backgroundColor: palette.accent,
              borderColor: hexAlpha('#FFFFFF', 0.65),
            },
          ]}>
          <View style={styles.vsDiamondInner} />
        </View>

        <RelicCardPlate
          card={rightCard}
          idPrefix={`${idPrefix}-right`}
          compact={compact}
          showTutorialBadge={showTutorialBadges}
          testIdKey={compact ? 'tutorial-card-right' : 'card-right'}
          t={t}
        />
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

type ActionTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Wide tactile 3D SAME / DIFFERENT button (`minHeight: 64`, `onPressIn` + double-fire guard).
 */
function MatchActionButton({
  choice,
  onPress,
  disabled,
  tone = 'idle',
  accentDimension,
  testID: buttonTestID,
  t,
}: {
  choice: MatchChoice;
  onPress: (choice: MatchChoice) => void;
  disabled: boolean;
  tone?: ActionTone;
  accentDimension: FacetDimension;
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
    const dimTokens = dimensionAccentTokens(accentDimension, t);
    return {
      bg: t.dark ? '#1B234A' : '#FFFDF9',
      border: dimTokens.border,
      lip: t.dark ? '#0A0F28' : '#CAB8A4',
      ink: t.ink,
    };
  }, [accentDimension, t, tone]);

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
      style={styles.actionTouchWrap}>
      <Animated.View
        style={[
          styles.actionFace,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        {choice === 'same' ? (
          <Equal size={21} color={palette.ink} strokeWidth={2.9} />
        ) : (
          <NotEqualGlyph color={palette.ink} size={21} />
        )}
        <Text
          style={[
            styles.actionLabel,
            { color: palette.ink, fontFamily: BrioFonts.display },
          ]}>
          {choice === 'same' ? 'SAME' : 'DIFFERENT'}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function MatchActionDeck({
  onSelectChoice,
  disabled,
  chosenChoice,
  expectedChoice,
  feedbackKind,
  dimension,
  testIdPrefix,
  t,
}: {
  onSelectChoice: (choice: MatchChoice) => void;
  disabled: boolean;
  chosenChoice: MatchChoice | null;
  expectedChoice: MatchChoice | null;
  feedbackKind: RoundFeedbackKind | null;
  dimension: FacetDimension;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (choice: MatchChoice): ActionTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return choice === chosenChoice ? 'correct' : 'idle';
    }
    if (choice === chosenChoice) return 'wrong';
    if (choice === expectedChoice) return 'hint';
    return 'idle';
  };

  return (
    <View style={styles.actionDeck} testID={testId(GAME_ID, testIdPrefix)}>
      <MatchActionButton
        choice="same"
        onPress={onSelectChoice}
        disabled={disabled}
        tone={toneFor('same')}
        accentDimension={dimension}
        testID={testId(GAME_ID, testIdPrefix, 'same')}
        t={t}
      />
      <MatchActionButton
        choice="different"
        onPress={onSelectChoice}
        disabled={disabled}
        tone={toneFor('different')}
        accentDimension={dimension}
        testID={testId(GAME_ID, testIdPrefix, 'different')}
        t={t}
      />
    </View>
  );
}

const TUTORIAL_LEFT_CARD: RelicCard = {
  shape: 'star',
  count: 2,
  fill: 'solid',
};

const TUTORIAL_RIGHT_CARD: RelicCard = {
  shape: 'star',
  count: 1,
  fill: 'hollow',
};

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: `MATCH SHAPE?` with 2 solid Stars vs 1 hollow Star -> `SAME`
 *  - Step 1: `MATCH COUNT?` with the same cards -> `DIFFERENT`
 */
function FacetShiftTutorial({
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
    choice: MatchChoice;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        dimension: 'shape' as FacetDimension,
        isRuleSwitch: false,
        expected: 'same' as MatchChoice,
      };
    }
    return {
      dimension: 'count' as FacetDimension,
      isRuleSwitch: true,
      expected: 'different' as MatchChoice,
    };
  }, [step]);

  const handleTap = useCallback(
    (choice: MatchChoice) => {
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
          message:
            'Spot on! Both cards show Stars — ignore the different count and fill.',
          actionLabel: 'Try COUNT Rule',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message:
          'Rule is MATCH SHAPE? — both cards are Stars, so tap SAME.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message:
          'Clean shift! Watch the top banner — rules shift between Shape, Count, and Fill.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message:
        'Rule shifted to MATCH COUNT? — 2 vs 1 do not match, so tap DIFFERENT.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <AuroraRuleBanner
        dimension={demo.dimension}
        isRuleSwitch={demo.isRuleSwitch}
        compact
        testIdKey="tutorial-rule-banner"
        t={t}
      />

      <AuroraRelicStage
        dimension={demo.dimension}
        leftCard={TUTORIAL_LEFT_CARD}
        rightCard={TUTORIAL_RIGHT_CARD}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={140}
        idPrefix={`tutorial-step-${step}`}
        compact
        showTutorialBadges
        t={t}
      />

      <MatchActionDeck
        onSelectChoice={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenChoice={attempt?.choice ?? null}
        expectedChoice={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        dimension={demo.dimension}
        testIdPrefix="tutorial-actions"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function FacetShiftScreen(props: FacetShiftScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    facetShiftReducer,
    undefined,
    createInitialFacetShiftState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof facetShiftReducer>[1]) => {
      const current = stateRef.current;
      const next = facetShiftReducer(current, action);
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

  const currentRound: FacetShiftRound | null = state.rounds[state.roundIndex] ?? null;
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
          dimensionCount: state.config.dimensions.length,
          highConflictRate: state.config.highConflictRate,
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
          switchCorrect: state.stats.switchCorrect,
          switchTotal: state.stats.switchTotal,
          switchAccuracy: finalSummary.switchAccuracy,
          stayCorrect: state.stats.stayCorrect,
          stayTotal: state.stats.stayTotal,
          stayAccuracy: finalSummary.stayAccuracy,
          highConflictCorrect: state.stats.highConflictCorrect,
          highConflictTotal: state.stats.highConflictTotal,
          highConflictAccuracy: finalSummary.highConflictAccuracy,
          shapeCorrect: state.stats.shapeCorrect,
          shapeTotal: state.stats.shapeTotal,
          countCorrect: state.stats.countCorrect,
          countTotal: state.stats.countTotal,
          fillCorrect: state.stats.fillCorrect,
          fillTotal: state.stats.fillTotal,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          meanSwitchCorrectRtMs: finalSummary.meanSwitchCorrectRtMs,
          meanStayCorrectRtMs: finalSummary.meanStayCorrectRtMs,
          switchCostMs: finalSummary.switchCostMs,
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

  const handleSelectChoice = useCallback(
    (choice: MatchChoice) => {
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

  // Web keyboard Left/Right arrow & A/D shortcut support.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let choice: MatchChoice | null = null;
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
        choice = 'same';
      } else if (
        event.key === 'ArrowRight' ||
        event.key === 'd' ||
        event.key === 'D'
      ) {
        choice = 'different';
      }
      if (choice !== null) {
        event.preventDefault();
        handleSelectChoice(choice);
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
  const activeDimTokens = currentRound
    ? dimensionAccentTokens(currentRound.dimension, t)
    : dimensionAccentTokens('shape', t);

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
        <FacetShiftTutorial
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
                  backgroundColor: timerUrgent ? t.coral : activeDimTokens.accent,
                },
              ]}
            />
          </View>

          {/* Top Aurora Rule Banner */}
          <AuroraRuleBanner
            dimension={currentRound.dimension}
            isRuleSwitch={currentRound.isRuleSwitch}
            testIdKey="rule-banner"
            t={t}
          />

          {/* Sculpted SVG Relic Cards Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <AuroraRelicStage
              dimension={currentRound.dimension}
              leftCard={currentRound.leftCard}
              rightCard={currentRound.rightCard}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              idPrefix={`play-r${currentRound.index}`}
              t={t}
            />
          </Animated.View>

          {/* Wide tactile 3D SAME / DIFFERENT buttons */}
          <MatchActionDeck
            onSelectChoice={handleSelectChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenChoice={state.lastFeedback?.chosenChoice ?? null}
            expectedChoice={state.lastFeedback?.expectedChoice ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            dimension={currentRound.dimension}
            testIdPrefix="actions"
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
          {summary.highConflictAccuracy !== null ? (
            <StatRow
              label="Lure accuracy"
              value={`${Math.round(summary.highConflictAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-conflict-accuracy')}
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
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ruleBannerCompact: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 15,
  },
  ruleBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  rulePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 15,
    paddingVertical: 6,
    borderBottomWidth: 2.5,
  },
  rulePillLabel: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  rulePillLabelCompact: {
    fontSize: 13.5,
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
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  stageFrame: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 2,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
    paddingHorizontal: 14,
    paddingVertical: 16,
  },
  stageFrameCompact: {
    borderRadius: 18,
    paddingHorizontal: 10,
    paddingVertical: 12,
  },
  cardsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  relicCardWrap: {
    flex: 1,
    alignItems: 'center',
    gap: 7,
  },
  relicCardFrame: {
    width: '100%',
    maxWidth: 148,
    aspectRatio: CARD_VIEWBOX_W / CARD_VIEWBOX_H,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
  },
  relicCardFrameCompact: {
    maxWidth: 124,
    borderRadius: 15,
  },
  vsDiamond: {
    width: 14,
    height: 14,
    borderRadius: 3,
    borderWidth: 1.5,
    transform: [{ rotate: '45deg' }],
    alignItems: 'center',
    justifyContent: 'center',
  },
  vsDiamondInner: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
  tutorialCardBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  tutorialCardBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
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
  actionDeck: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
    paddingTop: 4,
    paddingBottom: 2,
  },
  actionTouchWrap: {
    flex: 1,
    minHeight: 64,
  },
  actionFace: {
    flex: 1,
    minHeight: 64,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  actionLabel: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
});
