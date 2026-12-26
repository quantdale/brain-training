/**
 * Set Rings — Visual Venn-Diagram Set-Logic Classification & Region Probing screen.
 *
 * Astrolabe Foundry craft:
 *  - Sculpted 300×184 SVG 2-Ring Venn Diagram: Left Ring A (Teal, dashed border)
 *    and Right Ring B (Amber, solid border) overlapping in A ∩ B inside an outer
 *    NEITHER frame, with exact arc-path region highlighting.
 *  - Dual round modes: `'place-item'` (classify a target number into one of the
 *    4 Venn regions) and `'pick-item'` (glowing gold target region probed across
 *    4 unique integer candidates).
 *  - Concise verification strip on feedback, pause-safe countdown bar, live
 *    telemetry, interactive 2-step tutorial, and 2-up/1-down adaptive persistence.
 */
import { Check, CircleDot, Flame, Timer, X } from 'lucide-react-native';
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
import Svg, { Circle, Path, Rect, Text as SvgText } from 'react-native-svg';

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
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  VENN_ADAPTIVE_LEVELS,
  VENN_REGIONS,
  VENN_REGION_META,
  computeSessionSummary,
  createInitialSetRingsState,
  formatVerificationStrip,
  makeEvenRule,
  makeMultipleRule,
  meanOf,
  setRingsReducer,
  type RoundFeedbackKind,
  type VennRegion,
  type VennRound,
  type VennRule,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 480;
const MISS_FEEDBACK_MS = 780;
const ANSWER_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 56);

const GAME_DEF = parseGameDefinitionJson(gameJson);

// Exact SVG geometry for the 300×184 2-ring Astrolabe Venn diagram:
// Circle A center (114, 96) r=62; Circle B center (186, 96) r=62;
// Intersections at (150, 45.52) and (150, 146.48).
const PATH_BOTH =
  'M 150 45.52 A 62 62 0 0 1 150 146.48 A 62 62 0 0 1 150 45.52 Z';
const PATH_ONLY_A =
  'M 150 45.52 A 62 62 0 1 0 150 146.48 A 62 62 0 0 1 150 45.52 Z';
const PATH_ONLY_B =
  'M 150 45.52 A 62 62 0 1 1 150 146.48 A 62 62 0 0 0 150 45.52 Z';
const PATH_UNION =
  'M 150 45.52 A 62 62 0 1 0 150 146.48 A 62 62 0 1 0 150 45.52 Z';

const REGION_BADGE_POS: Readonly<Record<VennRegion, { readonly x: number; readonly y: number }>> =
  {
    'only-a': { x: 86, y: 96 },
    both: { x: 150, y: 96 },
    'only-b': { x: 214, y: 96 },
    neither: { x: 258, y: 31 },
  };

export interface SetRingsScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type VennHighlightTone = 'probe' | 'correct' | 'reveal';

/**
 * Sculpted 300×184 SVG 2-Ring Astrolabe Venn Diagram with exact region highlights
 * and crisp rule-legend pills above the diagram.
 */
function AstrolabeVennDiagram({
  ruleA,
  ruleB,
  highlightRegion,
  highlightTone,
  badgeText,
  compact = false,
  diagramTestID,
  t,
}: {
  ruleA: VennRule;
  ruleB: VennRule;
  highlightRegion: VennRegion | null;
  highlightTone: VennHighlightTone;
  badgeText: string | null;
  compact?: boolean;
  diagramTestID: string;
  t: BrioTheme;
}) {
  const ringAStroke = t.dark ? '#2DD4BF' : '#0D9488';
  const ringBStroke = t.dark ? '#F59E0B' : '#D97706';
  const ringAFillBase = t.dark ? 'rgba(45, 212, 191, 0.14)' : 'rgba(13, 148, 136, 0.11)';
  const ringBFillBase = t.dark ? 'rgba(245, 158, 11, 0.15)' : 'rgba(217, 119, 6, 0.12)';
  const frameBg = t.dark ? '#131A38' : '#FBF5E8';
  const frameBorder = t.dark ? 'rgba(229, 182, 92, 0.34)' : '#D6B67D';
  const cardBg = t.dark ? '#171F42' : '#FFFDF7';
  const cardLip = t.dark ? '#0A0E24' : '#C39C5C';
  const labelMuted = t.dark ? '#A6B0CE' : '#64748B';

  const highlightStyle = useMemo(() => {
    if (highlightTone === 'correct') {
      return {
        fill: hexAlpha(t.mint, t.dark ? 0.42 : 0.34),
        stroke: t.mint,
        badgeBg: t.mint,
        badgeInk: '#FFFFFF',
      };
    }
    if (highlightTone === 'reveal') {
      return {
        fill: hexAlpha(t.amber, t.dark ? 0.42 : 0.34),
        stroke: t.amber,
        badgeBg: t.amber,
        badgeInk: '#1A1305',
      };
    }
    // Glowing gold probe highlight for `'pick-item'` mode.
    return {
      fill: t.dark ? 'rgba(250, 204, 21, 0.34)' : 'rgba(245, 158, 11, 0.30)',
      stroke: t.dark ? '#FACC15' : '#D97706',
      badgeBg: t.dark ? '#FACC15' : '#D97706',
      badgeInk: t.dark ? '#1C1404' : '#FFFFFF',
    };
  }, [highlightTone, t]);

  const highlightPath =
    highlightRegion === 'only-a'
      ? PATH_ONLY_A
      : highlightRegion === 'both'
        ? PATH_BOTH
        : highlightRegion === 'only-b'
          ? PATH_ONLY_B
          : null;

  const badgePos = highlightRegion ? REGION_BADGE_POS[highlightRegion] : null;
  const svgHeight = compact ? 156 : 184;

  return (
    <View
      testID={diagramTestID}
      style={[
        styles.vennCard,
        compact ? styles.vennCardCompact : null,
        {
          backgroundColor: cardBg,
          borderColor: frameBorder,
          borderBottomColor: cardLip,
        },
      ]}>
      {/* Ring A (Teal dashed) & Ring B (Amber solid) predicate pills */}
      <View style={styles.ruleLegendRow}>
        <View
          testID={testId(GAME_ID, 'rule-a')}
          style={[
            styles.rulePill,
            styles.rulePillDashed,
            {
              backgroundColor: t.dark ? 'rgba(45, 212, 191, 0.14)' : '#ECFEFF',
              borderColor: ringAStroke,
            },
          ]}>
          <View style={[styles.ruleLetterBadge, { backgroundColor: ringAStroke }]}>
            <Text style={[styles.ruleLetterText, { fontFamily: BrioFonts.monoBold }]}>
              A
            </Text>
          </View>
          <Text
            numberOfLines={1}
            style={[
              styles.ruleLabelText,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {ruleA.label}
          </Text>
        </View>

        <View
          testID={testId(GAME_ID, 'rule-b')}
          style={[
            styles.rulePill,
            {
              backgroundColor: t.dark ? 'rgba(245, 158, 11, 0.15)' : '#FFFBEB',
              borderColor: ringBStroke,
            },
          ]}>
          <View style={[styles.ruleLetterBadge, { backgroundColor: ringBStroke }]}>
            <Text style={[styles.ruleLetterText, { fontFamily: BrioFonts.monoBold }]}>
              B
            </Text>
          </View>
          <Text
            numberOfLines={1}
            style={[
              styles.ruleLabelText,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {ruleB.label}
          </Text>
        </View>
      </View>

      {/* 300×184 Sculpted SVG 2-Ring Venn Diagram */}
      <View style={styles.svgWrap}>
        <Svg width="100%" height={svgHeight} viewBox="0 0 300 184">
          {/* Outer NEITHER universe box */}
          <Rect
            x={8}
            y={8}
            width={284}
            height={168}
            rx={16}
            fill={highlightRegion === 'neither' ? highlightStyle.fill : frameBg}
            stroke={highlightRegion === 'neither' ? highlightStyle.stroke : frameBorder}
            strokeWidth={highlightRegion === 'neither' ? 2.5 : 1.5}
          />

          {/* When NEITHER is highlighted, mask back the A ∪ B interior with the base frame */}
          {highlightRegion === 'neither' ? (
            <Path d={PATH_UNION} fill={frameBg} />
          ) : null}

          {/* Base translucent ring tints */}
          <Circle cx={114} cy={96} r={62} fill={ringAFillBase} />
          <Circle cx={186} cy={96} r={62} fill={ringBFillBase} />

          {/* Exact arc-path highlight for ONLY A, BOTH, or ONLY B */}
          {highlightPath !== null ? (
            <Path
              d={highlightPath}
              fill={highlightStyle.fill}
              stroke={highlightStyle.stroke}
              strokeWidth={2.4}
            />
          ) : null}

          {/* Ring A outline: Teal, dashed */}
          <Circle
            cx={114}
            cy={96}
            r={62}
            fill="none"
            stroke={ringAStroke}
            strokeWidth={2.5}
            strokeDasharray="6 4"
          />

          {/* Ring B outline: Amber, solid */}
          <Circle
            cx={186}
            cy={96}
            r={62}
            fill="none"
            stroke={ringBStroke}
            strokeWidth={2.5}
          />

          {/* Subtle region labels */}
          <SvgText
            x={22}
            y={25}
            fontSize={10}
            fontWeight="700"
            fill={highlightRegion === 'neither' ? highlightStyle.stroke : labelMuted}>
            NEITHER
          </SvgText>

          <SvgText
            x={86}
            y={56}
            fontSize={11}
            fontWeight="800"
            textAnchor="middle"
            fill={ringAStroke}>
            A
          </SvgText>

          <SvgText
            x={150}
            y={72}
            fontSize={10}
            fontWeight="800"
            textAnchor="middle"
            fill={t.dark ? '#FDE6A8' : '#78350F'}>
            A ∩ B
          </SvgText>

          <SvgText
            x={214}
            y={56}
            fontSize={11}
            fontWeight="800"
            textAnchor="middle"
            fill={ringBStroke}>
            B
          </SvgText>

          {/* Highlighted region marker badge (`?` in pick-item mode, resolved number on feedback) */}
          {badgePos !== null && badgeText !== null ? (
            <>
              <Circle
                cx={badgePos.x}
                cy={badgePos.y}
                r={17}
                fill={highlightStyle.badgeBg}
                stroke={cardBg}
                strokeWidth={2}
              />
              <SvgText
                x={badgePos.x}
                y={badgePos.y + 5}
                fontSize={14}
                fontWeight="800"
                textAnchor="middle"
                fill={highlightStyle.badgeInk}>
                {badgeText}
              </SvgText>
            </>
          ) : null}
        </Svg>
      </View>
    </View>
  );
}

/**
 * Mode-aware prompt plate above the Venn diagram.
 */
function PromptHeaderPlate({
  mode,
  targetNumber,
  targetRegion,
  compact = false,
  t,
}: {
  mode: 'place-item' | 'pick-item';
  targetNumber: number;
  targetRegion: VennRegion;
  compact?: boolean;
  t: BrioTheme;
}) {
  if (mode === 'place-item') {
    return (
      <View
        testID={testId(GAME_ID, 'target-number')}
        style={[
          styles.promptPlate,
          compact ? styles.promptPlateCompact : null,
          {
            backgroundColor: t.dark ? '#1F2A56' : '#F8EAD0',
            borderColor: t.dark ? '#E5B454' : '#C99642',
            borderBottomColor: t.dark ? '#0D132C' : '#9E6F24',
          },
        ]}>
        <Text
          style={[
            styles.promptKicker,
            { color: t.dark ? '#FDE6A8' : '#784F11', fontFamily: BrioFonts.monoBold },
          ]}>
          PLACE
        </Text>
        <View
          style={[
            styles.numberMedallion,
            { backgroundColor: t.dark ? '#D99B2B' : '#B8761A' },
          ]}>
          <Text style={[styles.numberMedallionText, { fontFamily: BrioFonts.monoBold }]}>
            {targetNumber}
          </Text>
        </View>
      </View>
    );
  }

  const meta = VENN_REGION_META[targetRegion];
  return (
    <View
      testID={testId(GAME_ID, 'target-region')}
      style={[
        styles.promptPlate,
        compact ? styles.promptPlateCompact : null,
        {
          backgroundColor: t.dark ? 'rgba(250, 204, 21, 0.16)' : '#FEF3C7',
          borderColor: t.dark ? '#FACC15' : '#D97706',
          borderBottomColor: t.dark ? '#78350F' : '#B45309',
        },
      ]}>
      <Text
        style={[
          styles.promptKicker,
          { color: t.dark ? '#FDE047' : '#92400E', fontFamily: BrioFonts.monoBold },
        ]}>
        FIND REGION
      </Text>
      <View style={styles.regionPromptTextGroup}>
        <Text
          style={[
            styles.regionPromptTitle,
            { color: t.ink, fontFamily: BrioFonts.display },
          ]}>
          {meta.shortLabel}
        </Text>
        <Text
          style={[
            styles.regionPromptSub,
            { color: t.inkSecondary, fontFamily: BrioFonts.mono },
          ]}>
          {meta.detail}
        </Text>
      </View>
    </View>
  );
}

/**
 * Concise verification strip displayed during round feedback.
 */
function VerificationFeedbackStrip({
  kind,
  pointsEarned,
  verificationText,
  t,
}: {
  kind: RoundFeedbackKind;
  pointsEarned: number;
  verificationText: string;
  t: BrioTheme;
}) {
  const isCorrect = kind === 'correct';
  return (
    <View
      testID={testId(GAME_ID, 'round-feedback')}
      style={[
        styles.verificationStrip,
        {
          backgroundColor: isCorrect ? t.mintSoft : t.coralSoft,
          borderColor: isCorrect ? t.mint : t.coral,
        },
      ]}>
      <View
        style={[
          styles.feedbackBadge,
          { backgroundColor: isCorrect ? t.mint : t.coral },
        ]}>
        {isCorrect ? (
          <Check size={12} color="#FFFFFF" strokeWidth={3} />
        ) : (
          <X size={12} color="#FFFFFF" strokeWidth={3} />
        )}
        <Text style={[styles.feedbackBadgeText, { fontFamily: BrioFonts.monoBold }]}>
          {isCorrect ? `+${pointsEarned}` : kind === 'timeout' ? "TIME'S UP" : 'MISS'}
        </Text>
      </View>

      <Text
        numberOfLines={2}
        style={[
          styles.verificationText,
          {
            color: isCorrect ? t.mintText : t.coralText,
            fontFamily: BrioFonts.monoBold,
          },
        ]}>
        {verificationText}
      </Text>
    </View>
  );
}

type KeycapTone = 'idle' | 'correct' | 'wrong' | 'hint';

function TactileChoiceKeycap({
  title,
  subtitle,
  accentColor,
  onPress,
  disabled,
  tone = 'idle',
  reducedMotion,
  accessibilityLabel,
  buttonTestID,
  t,
}: {
  title: string;
  subtitle?: string;
  accentColor?: string;
  onPress: () => void;
  disabled: boolean;
  tone?: KeycapTone;
  reducedMotion: boolean;
  accessibilityLabel: string;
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
        subInk: hexAlpha('#FFFFFF', 0.88),
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.coralLip,
        ink: t.coralOn,
        subInk: hexAlpha('#FFFFFF', 0.88),
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        ink: t.mintText,
        subInk: t.mintText,
      };
    }
    return {
      bg: t.dark ? '#1C2752' : '#FFFDF7',
      border: accentColor ?? (t.dark ? 'rgba(235, 192, 108, 0.32)' : '#D7BA89'),
      lip: t.dark ? '#0B112B' : '#B99357',
      ink: t.ink,
      subInk: t.inkSecondary,
    };
  }, [accentColor, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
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
        onPress();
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
            subtitle ? styles.regionChoiceTitle : styles.numberChoiceText,
            {
              color: palette.ink,
              fontFamily: subtitle ? BrioFonts.display : BrioFonts.monoBold,
            },
          ]}>
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={[
              styles.regionChoiceSub,
              { color: palette.subInk, fontFamily: BrioFonts.mono },
            ]}>
            {subtitle}
          </Text>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2x2 Grid of 4 Venn Region Buttons (`ONLY A`, `BOTH (A ∩ B)`, `ONLY B`, `NEITHER`).
 */
function RegionChoiceGrid({
  onSelect,
  disabled,
  chosenRegion,
  expectedRegion,
  feedbackKind,
  reducedMotion,
  testIdPrefix,
  t,
}: {
  onSelect: (region: VennRegion) => void;
  disabled: boolean;
  chosenRegion: VennRegion | null;
  expectedRegion: VennRegion | null;
  feedbackKind: RoundFeedbackKind | null;
  reducedMotion: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const accentFor = (region: VennRegion): string | undefined => {
    if (region === 'only-a') return t.dark ? 'rgba(45, 212, 191, 0.55)' : '#0D9488';
    if (region === 'only-b') return t.dark ? 'rgba(245, 158, 11, 0.55)' : '#D97706';
    if (region === 'both') return t.dark ? 'rgba(235, 192, 108, 0.5)' : '#B8761A';
    return undefined;
  };

  const toneFor = (region: VennRegion): KeycapTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return region === chosenRegion ? 'correct' : 'idle';
    }
    if (region === chosenRegion) return 'wrong';
    if (region === expectedRegion) return 'hint';
    return 'idle';
  };

  return (
    <View testID={testId(GAME_ID, testIdPrefix)} style={styles.choiceGrid}>
      {VENN_REGIONS.map((region) => {
        const meta = VENN_REGION_META[region];
        return (
          <TactileChoiceKeycap
            key={region}
            title={meta.shortLabel}
            subtitle={meta.detail}
            accentColor={accentFor(region)}
            onPress={() => onSelect(region)}
            disabled={disabled}
            tone={toneFor(region)}
            reducedMotion={reducedMotion}
            accessibilityLabel={`${meta.shortLabel}, ${meta.detail}`}
            buttonTestID={testId(GAME_ID, testIdPrefix, region)}
            t={t}
          />
        );
      })}
    </View>
  );
}

/**
 * 2x2 Grid of 4 candidate integers for `'pick-item'` rounds.
 */
function NumberChoiceGrid({
  candidates,
  onSelect,
  disabled,
  chosenNumber,
  expectedNumber,
  feedbackKind,
  reducedMotion,
  testIdPrefix,
  t,
}: {
  candidates: readonly number[];
  onSelect: (choice: number) => void;
  disabled: boolean;
  chosenNumber: number | null;
  expectedNumber: number | null;
  feedbackKind: RoundFeedbackKind | null;
  reducedMotion: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (candidate: number): KeycapTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return candidate === chosenNumber ? 'correct' : 'idle';
    }
    if (candidate === chosenNumber) return 'wrong';
    if (candidate === expectedNumber) return 'hint';
    return 'idle';
  };

  return (
    <View testID={testId(GAME_ID, testIdPrefix)} style={styles.choiceGrid}>
      {candidates.map((candidate) => (
        <TactileChoiceKeycap
          key={candidate}
          title={String(candidate)}
          onPress={() => onSelect(candidate)}
          disabled={disabled}
          tone={toneFor(candidate)}
          reducedMotion={reducedMotion}
          accessibilityLabel={`Candidate ${candidate}`}
          buttonTestID={testId(GAME_ID, testIdPrefix, String(candidate))}
          t={t}
        />
      ))}
    </View>
  );
}

interface TutorialStepSpec {
  readonly prompt: string;
  readonly ruleA: VennRule;
  readonly ruleB: VennRule;
  readonly targetNumber: number;
  readonly expectedRegion: VennRegion;
}

const TUTORIAL_RULE_A = makeEvenRule();
const TUTORIAL_RULE_B = makeMultipleRule(3);

const TUTORIAL_STEPS: readonly TutorialStepSpec[] = [
  {
    prompt: 'Step 1: Where does 12 belong?',
    ruleA: TUTORIAL_RULE_A,
    ruleB: TUTORIAL_RULE_B,
    targetNumber: 12,
    expectedRegion: 'both',
  },
  {
    prompt: 'Step 2: Where does 15 belong?',
    ruleA: TUTORIAL_RULE_A,
    ruleB: TUTORIAL_RULE_B,
    targetNumber: 15,
    expectedRegion: 'only-b',
  },
];

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: place `12` with `Even` & `Multiple of 3` -> `BOTH`
 *  - Step 1: place `15` with `Even` & `Multiple of 3` -> `ONLY B`
 */
function SetRingsTutorial({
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
  const [attempt, setAttempt] = useState<{ region: VennRegion; correct: boolean } | null>(
    null,
  );

  const demo = TUTORIAL_STEPS[step];

  const handleSelect = useCallback(
    (region: VennRegion) => {
      if (attempt?.correct) return;
      const correct = region === demo.expectedRegion;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ region, correct });
    },
    [attempt?.correct, demo.expectedRegion],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    const verify = formatVerificationStrip(demo.targetNumber, demo.ruleA, demo.ruleB);
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: verify,
          actionLabel: 'Next Example',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: '12 is Even (Ring A) AND a Multiple of 3 (Ring B) — pick BOTH.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: verify,
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: '15 is Odd (not Ring A), but it is a Multiple of 3 (Ring B) — pick ONLY B.',
    };
  }, [attempt, demo.ruleA, demo.ruleB, demo.targetNumber, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <PromptHeaderPlate
        mode="place-item"
        targetNumber={demo.targetNumber}
        targetRegion={demo.expectedRegion}
        compact
        t={t}
      />

      <AstrolabeVennDiagram
        ruleA={demo.ruleA}
        ruleB={demo.ruleB}
        highlightRegion={attempt?.correct ? demo.expectedRegion : null}
        highlightTone="correct"
        badgeText={attempt?.correct ? String(demo.targetNumber) : null}
        compact
        diagramTestID={testId(GAME_ID, 'tutorial-venn')}
        t={t}
      />

      <RegionChoiceGrid
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenRegion={attempt?.region ?? null}
        expectedRegion={attempt ? demo.expectedRegion : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        reducedMotion={reducedMotion}
        testIdPrefix="tutorial-region"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function SetRingsScreen(props: SetRingsScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    setRingsReducer,
    undefined,
    createInitialSetRingsState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof setRingsReducer>[1]) => {
    const current = stateRef.current;
    const next = setRingsReducer(current, action);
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

  const currentRound: VennRound | null = state.rounds[state.roundIndex] ?? null;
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
          placeCorrect: state.stats.placeCorrect,
          placeTotal: state.stats.placeTotal,
          pickCorrect: state.stats.pickCorrect,
          pickTotal: state.stats.pickTotal,
          pickAccuracy: finalSummary.pickAccuracy,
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

  const handleSelectRegion = useCallback(
    (region: VennRegion) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer-region', region, nowMs: clock.now() });
      if (next === null) return;
      liveAudioHaptics.feedback(
        next.lastFeedback?.kind === 'correct' ? 'correct' : 'wrong',
      );
    },
    [applyAction, clock, session],
  );

  const handleSelectNumber = useCallback(
    (choice: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer-number', choice, nowMs: clock.now() });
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
      if (idx < 0 || idx > 3) return;
      event.preventDefault();
      if (currentRound.mode === 'place-item') {
        handleSelectRegion(VENN_REGIONS[idx]);
      } else if (idx < currentRound.candidates.length) {
        handleSelectNumber(currentRound.candidates[idx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentRound, handleSelectNumber, handleSelectRegion, state.paused, state.phase]);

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

  // Determine live Venn diagram highlight region & marker text.
  const diagramHighlightRegion: VennRegion | null =
    state.lastFeedback !== null
      ? state.lastFeedback.highlightRegion
      : currentRound?.mode === 'pick-item'
        ? currentRound.targetRegion
        : null;

  const diagramHighlightTone: VennHighlightTone =
    state.lastFeedback !== null
      ? state.lastFeedback.kind === 'correct'
        ? 'correct'
        : 'reveal'
      : 'probe';

  const diagramBadgeText: string | null =
    state.lastFeedback !== null
      ? String(state.lastFeedback.expectedNumber)
      : currentRound?.mode === 'pick-item'
        ? '?'
        : null;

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
        <SetRingsTutorial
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
              <CircleDot size={14} color={t.domains.logic.accent} strokeWidth={2.3} />
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                T{currentRound.tierLevel + 1}/{VENN_ADAPTIVE_LEVELS.length}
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

          {/* Prompt Plate + Astrolabe Venn Diagram + Verification Strip */}
          <Animated.View
            testID={testId(GAME_ID, 'venn-board')}
            style={[
              styles.boardStack,
              { transform: [{ scale: boardScale }, { translateX: shakeX }] },
            ]}>
            <PromptHeaderPlate
              mode={currentRound.mode}
              targetNumber={currentRound.targetNumber}
              targetRegion={currentRound.targetRegion}
              t={t}
            />

            <AstrolabeVennDiagram
              ruleA={currentRound.ruleA}
              ruleB={currentRound.ruleB}
              highlightRegion={diagramHighlightRegion}
              highlightTone={diagramHighlightTone}
              badgeText={diagramBadgeText}
              diagramTestID={testId(GAME_ID, 'venn-diagram')}
              t={t}
            />

            {state.lastFeedback !== null ? (
              <VerificationFeedbackStrip
                kind={state.lastFeedback.kind}
                pointsEarned={state.lastFeedback.pointsEarned}
                verificationText={state.lastFeedback.verificationText}
                t={t}
              />
            ) : null}
          </Animated.View>

          {/* Mode-dependent 2x2 Tactile Answer Grid */}
          {currentRound.mode === 'place-item' ? (
            <RegionChoiceGrid
              onSelect={handleSelectRegion}
              disabled={state.phase !== 'playing' || state.paused}
              chosenRegion={state.lastFeedback?.chosenRegion ?? null}
              expectedRegion={state.lastFeedback?.expectedRegion ?? null}
              feedbackKind={state.lastFeedback?.kind ?? null}
              reducedMotion={reducedMotion}
              testIdPrefix="region-choice"
              t={t}
            />
          ) : (
            <NumberChoiceGrid
              candidates={currentRound.candidates}
              onSelect={handleSelectNumber}
              disabled={state.phase !== 'playing' || state.paused}
              chosenNumber={state.lastFeedback?.chosenNumber ?? null}
              expectedNumber={state.lastFeedback?.expectedNumber ?? null}
              feedbackKind={state.lastFeedback?.kind ?? null}
              reducedMotion={reducedMotion}
              testIdPrefix="number-choice"
              t={t}
            />
          )}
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
          {summary.pickAccuracy !== null ? (
            <StatRow
              label="Region probes"
              value={`${Math.round(summary.pickAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-pick-accuracy')}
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
    gap: 10,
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
    gap: 10,
  },
  promptPlate: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  promptPlateCompact: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
  },
  promptKicker: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  numberMedallion: {
    minWidth: 54,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberMedallionText: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  regionPromptTextGroup: {
    alignItems: 'flex-start',
  },
  regionPromptTitle: {
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 20,
  },
  regionPromptSub: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 15,
  },
  vennCard: {
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 6,
    gap: 8,
  },
  vennCardCompact: {
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 4,
    borderRadius: 16,
  },
  ruleLegendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rulePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  rulePillDashed: {
    borderStyle: 'dashed',
  },
  ruleLetterBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ruleLetterText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  ruleLabelText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
  },
  svgWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  verificationStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1.5,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  feedbackBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  feedbackBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  verificationText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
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
    minHeight: ANSWER_MIN_HEIGHT,
  },
  choiceFace: {
    width: '100%',
    minHeight: ANSWER_MIN_HEIGHT,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 2,
  },
  regionChoiceTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    textAlign: 'center',
  },
  regionChoiceSub: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  numberChoiceText: {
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
