/**
 * Noise Gate (`attention-focus-filter`) — Navon Global/Local Selective-Attention
 * game screen.
 *
 * Displays a high-contrast Sunburst Canyon rule banner (`BIG SHAPE` vs
 * `TINY SHAPES`) above a crisp 260×188 SVG Navon figure formed by 12–16
 * miniature local shapes tracing the outline of a giant global shape. Players
 * tap one of four tactile 3D shape buttons while resisting visual interference
 * and adapting to global/local rule switches.
 */
import {
  Check,
  Flame,
  Focus,
  Maximize2,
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
  NAVON_VIEWBOX_HEIGHT,
  NAVON_VIEWBOX_WIDTH,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialNoiseGateState,
  getNavonPerimeterPoints,
  meanOf,
  noiseGateReducer,
  ruleSubtitle,
  ruleTitle,
  shapeLabel,
  type NavonScaleRule,
  type NavonShape,
  type NoiseGateTrial,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 280;
const MISS_FEEDBACK_MS = 520;

const GAME_DEF = parseGameDefinitionJson(gameJson);

const BUTTON_ROWS: readonly (readonly [NavonShape, NavonShape])[] = [
  ['circle', 'square'],
  ['triangle', 'diamond'],
] as const;

export interface NoiseGateScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/** Miniature SVG local glyph centered at `(x, y)` inside the 260×188 Navon stage. */
function NavonMiniGlyph({
  shape,
  x,
  y,
  fill,
  stroke,
  highlight,
}: {
  shape: NavonShape;
  x: number;
  y: number;
  fill: string;
  stroke: string;
  highlight: string;
}) {
  switch (shape) {
    case 'circle':
      return (
        <G>
          <Circle cx={x} cy={y} r={8.2} fill={fill} stroke={stroke} strokeWidth={1.6} />
          <Circle cx={x - 2.3} cy={y - 2.3} r={2.2} fill={highlight} opacity={0.5} />
        </G>
      );
    case 'square':
      return (
        <G>
          <Rect
            x={x - 7.4}
            y={y - 7.4}
            width={14.8}
            height={14.8}
            rx={2.2}
            fill={fill}
            stroke={stroke}
            strokeWidth={1.6}
          />
          <Rect
            x={x - 4.5}
            y={y - 5}
            width={9}
            height={2.2}
            rx={1}
            fill={highlight}
            opacity={0.45}
          />
        </G>
      );
    case 'triangle':
      return (
        <G>
          <Polygon
            points={`${x},${y - 8.8} ${x + 8.6},${y + 7.2} ${x - 8.6},${y + 7.2}`}
            fill={fill}
            stroke={stroke}
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          <Polygon
            points={`${x},${y - 4.4} ${x + 3.4},${y + 2} ${x - 3.4},${y + 2}`}
            fill={highlight}
            opacity={0.35}
          />
        </G>
      );
    case 'diamond':
      return (
        <G>
          <Polygon
            points={`${x},${y - 9.2} ${x + 8.4},${y} ${x},${y + 9.2} ${x - 8.4},${y}`}
            fill={fill}
            stroke={stroke}
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          <Polygon
            points={`${x},${y - 5.2} ${x + 4.4},${y} ${x},${y} ${x - 4.4},${y}`}
            fill={highlight}
            opacity={0.38}
          />
        </G>
      );
  }
}

/** Feedback-only dashed silhouette hint illustrating the outer global shape after answering. */
function GlobalOutlineHint({
  shape,
  stroke,
}: {
  shape: NavonShape;
  stroke: string;
}) {
  switch (shape) {
    case 'circle':
      return (
        <Circle
          cx={130}
          cy={94}
          r={64}
          fill="none"
          stroke={stroke}
          strokeWidth={2.4}
          strokeDasharray="6 5"
          opacity={0.85}
        />
      );
    case 'square':
      return (
        <Rect
          x={72}
          y={36}
          width={116}
          height={116}
          rx={6}
          fill="none"
          stroke={stroke}
          strokeWidth={2.4}
          strokeDasharray="6 5"
          opacity={0.85}
        />
      );
    case 'triangle':
      return (
        <Polygon
          points="130,26 198,152 62,152"
          fill="none"
          stroke={stroke}
          strokeWidth={2.4}
          strokeDasharray="6 5"
          strokeLinejoin="round"
          opacity={0.85}
        />
      );
    case 'diamond':
      return (
        <Polygon
          points="130,24 198,94 130,164 62,94"
          fill="none"
          stroke={stroke}
          strokeWidth={2.4}
          strokeDasharray="6 5"
          strokeLinejoin="round"
          opacity={0.85}
        />
      );
  }
}

/** Crisp 24×24 vector icon inside each of the 4 tactile shape buttons. */
function ChoiceShapeIcon({
  shape,
  color,
  stroke,
}: {
  shape: NavonShape;
  color: string;
  stroke: string;
}) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      {shape === 'circle' ? (
        <Circle cx={12} cy={12} r={8.5} fill={color} stroke={stroke} strokeWidth={2} />
      ) : null}
      {shape === 'square' ? (
        <Rect
          x={4}
          y={4}
          width={16}
          height={16}
          rx={3}
          fill={color}
          stroke={stroke}
          strokeWidth={2}
        />
      ) : null}
      {shape === 'triangle' ? (
        <Polygon
          points="12,3 21,19.5 3,19.5"
          fill={color}
          stroke={stroke}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      ) : null}
      {shape === 'diamond' ? (
        <Polygon
          points="12,2.5 21,12 12,21.5 3,12"
          fill={color}
          stroke={stroke}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      ) : null}
    </Svg>
  );
}

/**
 * Top Sunburst Canyon Rule Banner clearly announcing `BIG SHAPE` (Global) or
 * `TINY SHAPES` (Local) with distinct color + icon + bold text (colorblind-safe).
 */
function ScaleRuleBanner({
  rule,
  isRuleSwitch,
  compact = false,
  t,
}: {
  rule: NavonScaleRule;
  isRuleSwitch: boolean;
  compact?: boolean;
  t: BrioTheme;
}) {
  const isGlobal = rule === 'global';

  const palette = isGlobal
    ? {
        bg: t.dark ? '#382510' : '#FEF3C7',
        border: isRuleSwitch ? t.amber : t.dark ? '#F59E0B' : '#D97706',
        lip: t.dark ? '#1F1306' : '#B45309',
        badgeBg: t.dark ? '#F59E0B' : '#D97706',
        badgeFg: '#FFFFFF',
        eyebrow: t.dark ? '#FDE68A' : '#92400E',
        title: t.dark ? '#FFFBEB' : '#78350F',
      }
    : {
        bg: t.dark ? '#0D3338' : '#CCFBF1',
        border: isRuleSwitch ? t.mint : t.dark ? '#14B8A6' : '#0D9488',
        lip: t.dark ? '#071D20' : '#0F766E',
        badgeBg: t.dark ? '#14B8A6' : '#0D9488',
        badgeFg: '#FFFFFF',
        eyebrow: t.dark ? '#99F6E4' : '#115E59',
        title: t.dark ? '#F0FDFA' : '#134E4A',
      };

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-rule-banner' : 'rule-banner')}
      accessibilityLabel={`Rule: ${ruleTitle(rule)}, ${ruleSubtitle(rule)}`}
      style={[
        styles.ruleBanner,
        compact ? styles.ruleBannerCompact : null,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderBottomColor: palette.lip,
        },
      ]}>
      <View
        style={[
          styles.ruleIconBadge,
          compact ? styles.ruleIconBadgeCompact : null,
          { backgroundColor: palette.badgeBg },
        ]}>
        {isGlobal ? (
          <Maximize2 size={compact ? 18 : 20} color={palette.badgeFg} strokeWidth={2.8} />
        ) : (
          <Focus size={compact ? 18 : 20} color={palette.badgeFg} strokeWidth={2.8} />
        )}
      </View>

      <View style={styles.ruleTextGroup}>
        <Text
          style={[
            styles.ruleEyebrow,
            { color: palette.eyebrow, fontFamily: BrioFonts.monoBold },
          ]}>
          {ruleSubtitle(rule)}
        </Text>
        <Text
          testID={testId(GAME_ID, compact ? 'tutorial-rule-label' : 'rule-label')}
          style={[
            styles.ruleTitle,
            compact ? styles.ruleTitleCompact : null,
            { color: palette.title, fontFamily: BrioFonts.display },
          ]}>
          {ruleTitle(rule)}
        </Text>
      </View>

      <View
        style={[
          styles.ruleScaleTag,
          {
            backgroundColor: hexAlpha(palette.badgeBg, t.dark ? 0.28 : 0.16),
            borderColor: hexAlpha(palette.badgeBg, 0.45),
          },
        ]}>
        <Text
          style={[
            styles.ruleScaleTagText,
            { color: palette.title, fontFamily: BrioFonts.monoBold },
          ]}>
          {isGlobal ? 'GLOBAL' : 'LOCAL'}
        </Text>
      </View>
    </View>
  );
}

/**
 * Crisp 260×188 SVG Navon Figure stage framed inside a sculpted Sunburst Canyon card.
 */
function NavonStage({
  globalShape,
  localShape,
  rule,
  feedbackKind,
  wasInterferenceError = false,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  globalShape: NavonShape;
  localShape: NavonShape;
  rule: NavonScaleRule;
  feedbackKind: RoundFeedbackKind | null;
  wasInterferenceError?: boolean;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const points = useMemo(() => getNavonPerimeterPoints(globalShape), [globalShape]);
  const skyGradId = `${gradientPrefix}-sky`;

  const skyTop = t.dark ? '#171E45' : '#FDF0D5';
  const skyBottom = t.dark ? '#2A2352' : '#F3C794';
  const archFill = t.dark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(255, 252, 244, 0.56)';
  const haloFill = t.dark ? 'rgba(252, 211, 77, 0.09)' : 'rgba(255, 250, 238, 0.65)';
  const glyphFill = t.dark ? '#FCD34D' : '#2C245B';
  const glyphStroke = t.dark ? '#1E1B4B' : '#FFFBF2';
  const glyphHighlight = t.dark ? '#FFFBEB' : '#A5B4FC';

  const frameBorder =
    feedbackKind === null
      ? t.dark
        ? 'rgba(255, 206, 146, 0.30)'
        : '#D9A676'
      : feedbackKind === 'correct'
        ? t.mint
        : t.coral;
  const frameLip =
    feedbackKind === null
      ? t.dark
        ? '#0A0E24'
        : '#B57B48'
      : feedbackKind === 'correct'
        ? t.mintLip
        : t.coralLip;

  const feedbackOutlineColor =
    feedbackKind === 'correct' ? t.mint : t.coral;

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-stage' : 'navon-stage')}
      accessibilityLabel={`Navon figure: large ${shapeLabel(globalShape)} built from small ${shapeLabel(localShape)} shapes`}
      style={[
        styles.stageCard,
        compact ? styles.stageCardCompact : null,
        {
          backgroundColor: skyBottom,
          borderColor: frameBorder,
          borderBottomColor: frameLip,
        },
      ]}>
      <View style={[styles.stageSvgBox, compact ? styles.stageSvgBoxCompact : null]}>
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${NAVON_VIEWBOX_WIDTH} ${NAVON_VIEWBOX_HEIGHT}`}
          preserveAspectRatio="xMidYMid meet">
          <Defs>
            <LinearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={skyTop} />
              <Stop offset="100%" stopColor={skyBottom} />
            </LinearGradient>
          </Defs>

          <Rect
            x={0}
            y={0}
            width={NAVON_VIEWBOX_WIDTH}
            height={NAVON_VIEWBOX_HEIGHT}
            fill={`url(#${skyGradId})`}
          />

          {/* Subtle Sunburst Canyon arch silhouette */}
          <Path
            d="M 28 188 L 28 96 A 102 88 0 0 1 232 96 L 232 188 Z"
            fill={archFill}
          />
          <Circle cx={130} cy={94} r={74} fill={haloFill} />

          {/* Feedback-only guide illustrating the target scale after answer */}
          {feedbackKind !== null && rule === 'global' ? (
            <GlobalOutlineHint shape={globalShape} stroke={feedbackOutlineColor} />
          ) : null}

          {/* 12–16 miniature local shapes tracing the exact global perimeter */}
          {points.map((pt, idx) => (
            <G key={`pt-${globalShape}-${idx}`}>
              {feedbackKind !== null && rule === 'local' ? (
                <Circle
                  cx={pt.x}
                  cy={pt.y}
                  r={11.2}
                  fill="none"
                  stroke={feedbackOutlineColor}
                  strokeWidth={1.6}
                  opacity={0.78}
                />
              ) : null}
              <NavonMiniGlyph
                shape={localShape}
                x={pt.x}
                y={pt.y}
                fill={glyphFill}
                stroke={glyphStroke}
                highlight={glyphHighlight}
              />
            </G>
          ))}
        </Svg>
      </View>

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
                  : wasInterferenceError
                    ? 'WRONG SCALE'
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
 * Tactile 3D shape button (`minHeight: 56`, SVG icon + label, fires on `onPressIn`
 * with double-fire guard).
 */
function ShapeChoiceButton({
  shape,
  onPress,
  disabled,
  tone = 'idle',
  testID: buttonTestID,
  t,
}: {
  shape: NavonShape;
  onPress: (shape: NavonShape) => void;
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
        iconFill: '#FFFFFF',
        iconStroke: t.mintLip,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.coralLip,
        fg: t.coralOn,
        iconFill: '#FFFFFF',
        iconStroke: t.coralLip,
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        fg: t.mintText,
        iconFill: t.mint,
        iconStroke: t.mintText,
      };
    }
    return {
      bg: t.dark ? '#1A234A' : '#FFFBF3',
      border: t.dark ? 'rgba(255, 206, 146, 0.36)' : '#DFC29E',
      lip: t.dark ? '#0B112B' : '#BFA07A',
      fg: t.ink,
      iconFill: t.dark ? '#FCD34D' : '#2C245B',
      iconStroke: t.dark ? '#78350F' : '#1E1B4B',
    };
  }, [t, tone]);

  const label = shapeLabel(shape);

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
        onPress(shape);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress(shape);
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
        <ChoiceShapeIcon
          shape={shape}
          color={palette.iconFill}
          stroke={palette.iconStroke}
        />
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
 * Interactive 2-step guided practice inside `<TutorialFrame>`:
 * - Step 0: BIG SHAPE of Circle made of tiny Triangles -> tap Circle
 * - Step 1: TINY SHAPES of same figure -> tap Triangle
 */
function NoiseGateTutorial({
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
    shape: NavonShape;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        rule: 'global' as NavonScaleRule,
        globalShape: 'circle' as NavonShape,
        localShape: 'triangle' as NavonShape,
        expected: 'circle' as NavonShape,
        prompt: 'Rule says BIG SHAPE — tap the outer shape formed by the ring.',
      };
    }
    return {
      rule: 'local' as NavonScaleRule,
      globalShape: 'circle' as NavonShape,
      localShape: 'triangle' as NavonShape,
      expected: 'triangle' as NavonShape,
      prompt: 'Same figure, new rule: TINY SHAPES — tap each miniature piece.',
    };
  }, [step]);

  const handleTap = useCallback(
    (shape: NavonShape) => {
      if (attempt?.correct) return;
      const correct = shape === demo.expected;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ shape, correct });
    },
    [attempt?.correct, demo.expected],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Sharp eye! The outer silhouette is a Circle — ignore the tiny triangles.',
          actionLabel: 'Switch to Tiny Shapes',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Look at the BIG outer ring shape — it forms a Circle.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Locked in! Watch the rule banner every round so interference never fools you.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Rule is TINY SHAPES now — each small piece in the ring is a Triangle.',
    };
  }, [attempt, onComplete, step]);

  const toneFor = (shape: NavonShape): ChoiceButtonTone => {
    if (!attempt) return 'idle';
    if (attempt.correct) return shape === attempt.shape ? 'correct' : 'idle';
    if (shape === attempt.shape) return 'wrong';
    if (shape === demo.expected) return 'hint';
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

      <ScaleRuleBanner rule={demo.rule} isRuleSwitch={step === 1} compact t={t} />

      <NavonStage
        globalShape={demo.globalShape}
        localShape={demo.localShape}
        rule={demo.rule}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        wasInterferenceError={Boolean(
          attempt && !attempt.correct && attempt.shape !== demo.expected,
        )}
        pointsEarned={140}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <View
        testID={testId(GAME_ID, 'tutorial-controls')}
        style={styles.controlsGrid}>
        {BUTTON_ROWS.map((row, rowIdx) => (
          <View key={`tut-row-${rowIdx}`} style={styles.controlsRow}>
            {row.map((shape) => (
              <ShapeChoiceButton
                key={shape}
                shape={shape}
                onPress={handleTap}
                disabled={Boolean(attempt?.correct)}
                tone={toneFor(shape)}
                testID={testId(GAME_ID, 'tutorial-choice', shape)}
                t={t}
              />
            ))}
          </View>
        ))}
      </View>
    </TutorialFrame>
  );
}

function formatSignedMs(value: number | null): string {
  if (value === null) return '—';
  if (value > 0) return `+${value} ms`;
  return `${value} ms`;
}

export default function NoiseGateScreen(props: NoiseGateScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    noiseGateReducer,
    undefined,
    createInitialNoiseGateState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof noiseGateReducer>[1]) => {
      const current = stateRef.current;
      const next = noiseGateReducer(current, action);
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

  const currentTrial: NoiseGateTrial | null = state.rounds[state.roundIndex] ?? null;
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
          incongruentRate: state.config.incongruentRate,
          ruleSwitchRate: state.config.ruleSwitchRate,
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
          congruentCorrect: state.stats.congruentCorrect,
          congruentTotal: state.stats.congruentTotal,
          incongruentCorrect: state.stats.incongruentCorrect,
          incongruentTotal: state.stats.incongruentTotal,
          congruentAccuracy: finalSummary.congruentAccuracy,
          incongruentAccuracy: finalSummary.incongruentAccuracy,
          interferenceErrorCount: state.stats.interferenceErrorCount,
          globalVsLocalEffectMs: finalSummary.globalVsLocalEffectMs,
          congruentMeanRtMs: finalSummary.congruentMeanRtMs,
          incongruentMeanRtMs: finalSummary.incongruentMeanRtMs,
          globalMeanRtMs: finalSummary.globalMeanRtMs,
          localMeanRtMs: finalSummary.localMeanRtMs,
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

  const handleShapePress = useCallback(
    (shape: NavonShape) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', shape, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts (`1` Circle, `2` Square, `3` Triangle, `4` Diamond).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let shape: NavonShape | null = null;
      if (event.key === '1') shape = 'circle';
      else if (event.key === '2') shape = 'square';
      else if (event.key === '3') shape = 'triangle';
      else if (event.key === '4') shape = 'diamond';
      if (shape !== null) {
        event.preventDefault();
        handleShapePress(shape);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleShapePress, state.paused, state.phase]);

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

  const choiceToneFor = (shape: NavonShape): ChoiceButtonTone => {
    const fb = state.lastFeedback;
    if (!fb) return 'idle';
    if (fb.kind === 'correct') {
      return shape === fb.chosenShape ? 'correct' : 'idle';
    }
    if (shape === fb.chosenShape) return 'wrong';
    if (shape === fb.expectedShape) return 'hint';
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
        <NoiseGateTutorial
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
                  RULE SWITCH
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
                    : currentTrial.rule === 'global'
                      ? t.amber
                      : t.domains.attention.accent,
                },
              ]}
            />
          </View>

          {/* Active Global vs Local Scale Rule Banner */}
          <ScaleRuleBanner
            rule={currentTrial.rule}
            isRuleSwitch={currentTrial.isRuleSwitch}
            t={t}
          />

          {/* Sculpted Sunburst Canyon SVG Navon Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <NavonStage
              globalShape={currentTrial.globalShape}
              localShape={currentTrial.localShape}
              rule={currentTrial.rule}
              feedbackKind={state.lastFeedback?.kind ?? null}
              wasInterferenceError={state.lastFeedback?.wasInterferenceError ?? false}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-navon"
              t={t}
            />
          </Animated.View>

          {/* Four Tactile 3D Shape Buttons (2×2 Grid) */}
          <View
            testID={testId(GAME_ID, 'controls')}
            style={styles.controlsGrid}>
            {BUTTON_ROWS.map((row, rowIdx) => (
              <View key={`row-${rowIdx}`} style={styles.controlsRow}>
                {row.map((shape) => (
                  <ShapeChoiceButton
                    key={shape}
                    shape={shape}
                    onPress={handleShapePress}
                    disabled={state.phase !== 'playing' || state.paused}
                    tone={choiceToneFor(shape)}
                    testID={testId(GAME_ID, 'choice', shape)}
                    t={t}
                  />
                ))}
              </View>
            ))}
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
          <StatRow
            label="Navon interference"
            value={formatSignedMs(summary.globalVsLocalEffectMs)}
            testID={testId(GAME_ID, 'result-interference')}
          />
          <StatRow
            label="Wrong-scale lures"
            value={String(state.stats.interferenceErrorCount)}
            testID={testId(GAME_ID, 'result-interference-errors')}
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
  ruleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 4,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  ruleBannerCompact: {
    borderRadius: 15,
    paddingHorizontal: 11,
    paddingVertical: 8,
    gap: 9,
  },
  ruleIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ruleIconBadgeCompact: {
    width: 32,
    height: 32,
    borderRadius: 10,
  },
  ruleTextGroup: {
    flex: 1,
    gap: 1,
  },
  ruleEyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  ruleTitle: {
    fontSize: 19,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  ruleTitleCompact: {
    fontSize: 16,
    lineHeight: 19,
  },
  ruleScaleTag: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  ruleScaleTagText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  stageCard: {
    position: 'relative',
    borderRadius: 22,
    borderWidth: 2,
    borderBottomWidth: 4,
    padding: 8,
    overflow: 'hidden',
  },
  stageCardCompact: {
    borderRadius: 18,
    padding: 6,
  },
  stageSvgBox: {
    width: '100%',
    aspectRatio: NAVON_VIEWBOX_WIDTH / NAVON_VIEWBOX_HEIGHT,
    maxHeight: 214,
    borderRadius: 15,
    overflow: 'hidden',
  },
  stageSvgBoxCompact: {
    maxHeight: 156,
    borderRadius: 12,
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    bottom: 12,
    left: 0,
    right: 0,
    alignItems: 'center',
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
    letterSpacing: 0.4,
  },
  controlsGrid: {
    gap: 10,
    paddingTop: 2,
  },
  controlsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  choiceTouchWrap: {
    flex: 1,
    minHeight: 56,
  },
  choiceFace: {
    minHeight: 56,
    borderRadius: 17,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  choiceLabel: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
