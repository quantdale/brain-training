/**
 * Potion Ratio (`math-ratio-mix`) — Clockwork Spire Alchemist Recipe Screen.
 *
 * Displays a visual potion recipe card with colorblind-safe SVG proportion
 * vials (`AZURE` [A], `GOLD` [G], `JADE` [J]), clear ratio & prompt banner,
 * and 2x2 sculpted choice keycaps (`minHeight: Math.max(MIN_TOUCH_TARGET, 58)`).
 * On resolution, reveals the exact measure and proportional scaling shortcut.
 */
import { Check, Flame, FlaskConical, Timer, X } from 'lucide-react-native';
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
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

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
  INGREDIENT_META,
  SCORING_VERSION,
  buildTutorialRound,
  computeSessionSummary,
  createInitialPotionRatioState,
  formatOptionDisplay,
  potionRatioReducer,
  type IngredientId,
  type PotionPartSpec,
  type PotionRatioRound,
  type RatioOption,
  type RatioProblemType,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 820;
const MISS_FEEDBACK_MS = 1200;
const CHOICE_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 58);
const CHOICE_COMPACT_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 54);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface PotionRatioScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

function problemTypeAccent(problemType: RatioProblemType, t: BrioTheme) {
  switch (problemType) {
    case 'direct-scale':
      return {
        bg: t.domains.math.soft,
        border: t.domains.math.softBorder,
        fg: t.domains.math.softText,
        bar: t.domains.math.accent,
      };
    case 'part-to-whole':
      return {
        bg: t.amberSoft,
        border: hexAlpha(t.amber, 0.55),
        fg: t.amberText,
        bar: t.amber,
      };
    case 'three-part':
      return {
        bg: t.domains.logic.soft,
        border: t.domains.logic.softBorder,
        fg: t.domains.logic.softText,
        bar: t.domains.logic.accent,
      };
  }
}

/**
 * Colorblind-safe alchemist ingredient palettes (paired with `A` / `G` / `J`
 * letter emblems and segmented SVG fill bars).
 */
function ingredientPalette(ingredient: IngredientId, t: BrioTheme) {
  switch (ingredient) {
    case 'azure':
      return {
        fill: t.dark ? '#60A5FA' : '#2563EB',
        fillLight: t.dark ? '#93C5FD' : '#60A5FA',
        soft: t.dark ? 'rgba(59, 130, 246, 0.22)' : '#EFF6FF',
        border: t.dark ? 'rgba(96, 165, 250, 0.5)' : '#93C5FD',
        text: t.dark ? '#BFDBFE' : '#1D4ED8',
        emblemBg: t.dark ? '#1D4ED8' : '#2563EB',
      };
    case 'gold':
      return {
        fill: t.dark ? '#FBBF24' : '#D97706',
        fillLight: t.dark ? '#FDE68A' : '#F59E0B',
        soft: t.dark ? 'rgba(245, 158, 11, 0.22)' : '#FFFBEB',
        border: t.dark ? 'rgba(251, 191, 36, 0.5)' : '#FCD34D',
        text: t.dark ? '#FDE68A' : '#B45309',
        emblemBg: t.dark ? '#B45309' : '#D97706',
      };
    case 'jade':
      return {
        fill: t.dark ? '#34D399' : '#059669',
        fillLight: t.dark ? '#6EE7B7' : '#10B981',
        soft: t.dark ? 'rgba(16, 185, 129, 0.22)' : '#ECFDF5',
        border: t.dark ? 'rgba(52, 211, 153, 0.5)' : '#6EE7B7',
        text: t.dark ? '#A7F3D0' : '#047857',
        emblemBg: t.dark ? '#047857' : '#059669',
      };
  }
}

/**
 * Clockwork Spire brass alchemist card header strip SVG.
 * Uses a unique `gradientPrefix` so main stage and tutorial SVG IDs never collide.
 */
function RecipeHeaderArt({
  accentColor,
  gradientPrefix,
  t,
}: {
  accentColor: string;
  gradientPrefix: string;
  t: BrioTheme;
}) {
  const gradId = `${gradientPrefix}-alchemist-brass`;
  const baseFill = t.dark ? '#172146' : '#FFFDF8';
  const railTint = t.dark ? '#28366B' : '#EFE0C2';

  return (
    <View style={[styles.recipeTopArt, { pointerEvents: 'none' }]}>
      <Svg width="100%" height={16} viewBox="0 0 320 16" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={railTint} />
            <Stop offset="50%" stopColor={accentColor} />
            <Stop offset="100%" stopColor={railTint} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={320} height={6} fill={`url(#${gradId})`} />
        <Path
          d="M 0 16 L 0 6 L 146 6 L 160 13 L 174 6 L 320 6 L 320 16 Z"
          fill={baseFill}
        />
      </Svg>
    </View>
  );
}

/**
 * Segmented SVG proportion vial bar visualizing exact integer ratio parts
 * (`part.parts` out of `maxParts`) so proportions are readable at a glance.
 */
function IngredientProportionBar({
  ingredient,
  partsCount,
  maxParts,
  gradientPrefix,
  t,
}: {
  ingredient: IngredientId;
  partsCount: number;
  maxParts: number;
  gradientPrefix: string;
  t: BrioTheme;
}) {
  const palette = ingredientPalette(ingredient, t);
  const gradId = `${gradientPrefix}-vial-${ingredient}`;
  const trackFill = t.dark ? 'rgba(10, 16, 38, 0.72)' : '#F2E8D5';
  const trackStroke = t.dark ? 'rgba(235, 196, 118, 0.25)' : '#DCC8A6';
  const notchStroke = t.dark ? 'rgba(13, 19, 44, 0.65)' : 'rgba(255, 253, 248, 0.85)';

  const totalWidth = 180;
  const barHeight = 18;
  const clampedMax = Math.max(1, maxParts);
  const fillWidth = Math.max(18, Math.round((partsCount / clampedMax) * totalWidth));
  const segmentStep = fillWidth / Math.max(1, partsCount);

  return (
    <View style={[styles.vialSvgWrap, { pointerEvents: 'none' }]}>
      <Svg width="100%" height={barHeight} viewBox={`0 0 ${totalWidth} ${barHeight}`}>
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={palette.fill} />
            <Stop offset="100%" stopColor={palette.fillLight} />
          </LinearGradient>
        </Defs>
        <Rect
          x={0.5}
          y={0.5}
          width={totalWidth - 1}
          height={barHeight - 1}
          rx={6}
          fill={trackFill}
          stroke={trackStroke}
          strokeWidth={1}
        />
        <Rect
          x={1}
          y={1}
          width={Math.max(4, fillWidth - 2)}
          height={barHeight - 2}
          rx={5}
          fill={`url(#${gradId})`}
        />
        {/* Glass sheen highlight */}
        <Rect
          x={4}
          y={3}
          width={Math.max(0, fillWidth - 8)}
          height={4}
          rx={2}
          fill="rgba(255, 255, 255, 0.32)"
        />
        {/* Exact ratio-part divider ticks */}
        {Array.from({ length: Math.max(0, partsCount - 1) }).map((_, i) => {
          const x = Math.round(segmentStep * (i + 1));
          return (
            <Rect
              key={`tick-${i}`}
              x={x}
              y={1}
              width={1.5}
              height={barHeight - 2}
              fill={notchStroke}
            />
          );
        })}
      </Svg>
    </View>
  );
}

/**
 * Single colorblind-safe ingredient vial row inside the alchemist recipe card.
 */
function PotionIngredientVialRow({
  spec,
  maxParts,
  isGiven,
  isTarget,
  revealed,
  gradientPrefix,
  compact,
  t,
}: {
  spec: PotionPartSpec;
  maxParts: number;
  isGiven: boolean;
  isTarget: boolean;
  revealed: boolean;
  gradientPrefix: string;
  compact: boolean;
  t: BrioTheme;
}) {
  const meta = INGREDIENT_META[spec.ingredient];
  const palette = ingredientPalette(spec.ingredient, t);

  const measureText = isGiven
    ? `${spec.exactDrops}`
    : revealed
      ? `${spec.exactDrops}`
      : isTarget
        ? '?'
        : '—';

  return (
    <View
      testID={testId(
        GAME_ID,
        compact ? `tutorial-vial-${spec.ingredient}` : `vial-${spec.ingredient}`,
      )}
      style={[
        styles.vialRow,
        compact ? styles.vialRowCompact : null,
        {
          backgroundColor: isTarget ? palette.soft : t.dark ? 'rgba(13, 20, 44, 0.45)' : '#FAF4E8',
          borderColor: isTarget ? palette.border : t.dark ? 'rgba(235, 196, 118, 0.16)' : '#E7D8BE',
        },
      ]}>
      {/* Letter emblem + badge */}
      <View style={styles.vialLabelCol}>
        <View style={[styles.emblemBadge, { backgroundColor: palette.emblemBg }]}>
          <Text style={[styles.emblemText, { fontFamily: BrioFonts.display }]}>
            {meta.emblem}
          </Text>
        </View>
        <View>
          <Text
            style={[
              styles.vialBadgeText,
              { color: palette.text, fontFamily: BrioFonts.display },
            ]}>
            {meta.shortBadge}
          </Text>
          <Text
            style={[
              styles.vialPartsText,
              { color: t.inkMuted, fontFamily: BrioFonts.monoBold },
            ]}>
            {spec.parts} {spec.parts === 1 ? 'part' : 'parts'}
          </Text>
        </View>
      </View>

      {/* Proportional SVG vial bar */}
      <IngredientProportionBar
        ingredient={spec.ingredient}
        partsCount={spec.parts}
        maxParts={maxParts}
        gradientPrefix={gradientPrefix}
        t={t}
      />

      {/* Exact measure / target readout */}
      <View style={styles.vialMeasureCol}>
        <Text
          style={[
            styles.vialMeasureValue,
            {
              color: isTarget
                ? revealed
                  ? t.mint
                  : palette.text
                : isGiven
                  ? t.ink
                  : t.inkMuted,
              fontFamily: BrioFonts.monoBold,
            },
          ]}>
          {measureText}
        </Text>
        <Text
          style={[
            styles.vialMeasureUnit,
            { color: t.inkMuted, fontFamily: BrioFonts.semibold },
          ]}>
          {isGiven ? 'given' : isTarget ? 'find' : 'drops'}
        </Text>
      </View>
    </View>
  );
}

/**
 * Clockwork Spire Alchemist Recipe Card showing mode badge, simplified ratio,
 * prompt banner, visual SVG proportion vials, optional batch total / pair target,
 * and post-round proportional shortcut feedback.
 */
function PotionRecipeCard({
  round,
  revealed,
  feedbackKind,
  shortcut,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  round: PotionRatioRound;
  revealed: boolean;
  feedbackKind: RoundFeedbackKind | null;
  shortcut: string | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const accent = problemTypeAccent(round.problemType, t);
  const paperBg = t.dark ? '#172146' : '#FFFDF8';
  const paperLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0A1026'
          : '#C8B08A';
  const paperBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(235, 196, 118, 0.34)'
          : '#DEC9A4';
  const dividerColor = t.dark ? 'rgba(235, 196, 118, 0.24)' : 'rgba(138, 102, 48, 0.24)';
  const maxParts = Math.max(...round.parts.map((p) => p.parts), 1);

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-recipe-card' : 'recipe-card')}
      style={[
        styles.recipeCard,
        compact ? styles.recipeCardCompact : null,
        {
          backgroundColor: paperBg,
          borderColor: paperBorder,
          borderBottomColor: paperLip,
        },
      ]}>
      <RecipeHeaderArt accentColor={accent.bar} gradientPrefix={gradientPrefix} t={t} />

      <View style={[styles.recipeBody, compact ? styles.recipeBodyCompact : null]}>
        {/* Top row: Mode badge + Potion title */}
        <View style={styles.recipeTopRow}>
          <View
            testID={testId(GAME_ID, compact ? 'tutorial-mode-badge' : 'mode-badge')}
            style={[
              styles.modeBadge,
              {
                backgroundColor: accent.bg,
                borderColor: accent.border,
              },
            ]}>
            <Text
              style={[
                styles.modeBadgeText,
                { color: accent.fg, fontFamily: BrioFonts.display },
              ]}>
              {round.modeBadge}
            </Text>
          </View>

          <Text
            numberOfLines={1}
            style={[
              styles.potionTitleText,
              { color: t.inkMuted, fontFamily: BrioFonts.monoBold },
            ]}>
            {round.potionTitle}
          </Text>
        </View>

        {/* Ratio & Prompt Banner */}
        <View
          style={[
            styles.promptBanner,
            {
              backgroundColor: t.dark ? 'rgba(10, 16, 38, 0.65)' : '#F8EFE0',
              borderColor: dividerColor,
            },
          ]}>
          <Text
            testID={testId(GAME_ID, compact ? 'tutorial-ratio-label' : 'ratio-label')}
            style={[
              styles.ratioLineText,
              { color: accent.fg, fontFamily: BrioFonts.monoBold },
            ]}>
            Ratio {round.ratioLabel}
          </Text>
          <Text
            testID={testId(GAME_ID, compact ? 'tutorial-prompt' : 'recipe-prompt')}
            style={[
              styles.promptHeadline,
              compact ? styles.promptHeadlineCompact : null,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {round.prompt}
          </Text>
        </View>

        {/* Visual Color-Coded & Labeled Proportion Vials */}
        <View style={styles.vialsList}>
          {round.parts.map((spec) => (
            <PotionIngredientVialRow
              key={spec.ingredient}
              spec={spec}
              maxParts={maxParts}
              isGiven={round.givenKind === 'part' && round.givenIngredient === spec.ingredient}
              isTarget={round.targetIngredients.includes(spec.ingredient)}
              revealed={revealed}
              gradientPrefix={gradientPrefix}
              compact={compact}
              t={t}
            />
          ))}
        </View>

        {/* Optional Batch Total / Pair-Sum summary bar */}
        {round.givenKind === 'total' || round.isPairSum ? (
          <View style={[styles.batchSummaryRow, { borderTopColor: dividerColor }]}>
            {round.givenKind === 'total' ? (
              <View style={styles.batchMetric}>
                <Text
                  style={[
                    styles.batchLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.semibold },
                  ]}>
                  Total Batch ({round.totalParts} parts)
                </Text>
                <Text
                  testID={testId(GAME_ID, compact ? 'tutorial-batch-total' : 'batch-total')}
                  style={[
                    styles.batchValue,
                    { color: t.ink, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {round.totalDrops} drops
                </Text>
              </View>
            ) : null}
            {round.isPairSum ? (
              <View style={styles.batchMetric}>
                <Text
                  style={[
                    styles.batchLabel,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  Find {round.targetLabel}
                </Text>
                <Text
                  testID={testId(GAME_ID, compact ? 'tutorial-pair-target' : 'pair-target')}
                  style={[
                    styles.batchValue,
                    {
                      color: revealed ? t.mint : accent.bar,
                      fontFamily: BrioFonts.monoBold,
                    },
                  ]}>
                  {revealed
                    ? formatOptionDisplay(round.answerDrops, round.targetIngredients)
                    : '? drops'}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Post-round proportional scaling shortcut + score badge */}
        {feedbackKind !== null ? (
          <View
            testID={testId(GAME_ID, compact ? 'tutorial-round-feedback' : 'round-feedback')}
            style={styles.feedbackRow}>
            {shortcut ? (
              <View
                testID={testId(GAME_ID, compact ? 'tutorial-shortcut' : 'shortcut-detail')}
                style={[
                  styles.shortcutPill,
                  {
                    backgroundColor: t.dark ? 'rgba(13, 19, 44, 0.85)' : '#F8EFE0',
                    borderColor: feedbackKind === 'correct' ? t.mint : t.coral,
                  },
                ]}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    styles.shortcutText,
                    { color: t.ink, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {shortcut}
                </Text>
              </View>
            ) : null}

            <View
              style={[
                styles.feedbackPill,
                {
                  backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                  borderColor: 'rgba(255, 255, 255, 0.65)',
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
    </View>
  );
}

type OptionButtonTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Tactile 3D sculpted choice keycap (`minHeight: Math.max(MIN_TOUCH_TARGET, 58)`).
 */
function RatioOptionButton({
  option,
  index,
  onPress,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  option: RatioOption;
  index: number;
  onPress: (index: number) => void;
  disabled: boolean;
  tone?: OptionButtonTone;
  compact?: boolean;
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
    return {
      bg: t.dark ? '#1B2752' : '#FFFDF8',
      border: t.dark ? 'rgba(235, 196, 118, 0.32)' : '#D6C2A0',
      lip: t.dark ? '#0B122C' : '#AE9670',
      fg: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Option ${option.display}`}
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
        onPress(index);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress(index);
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
          compact ? styles.optionFaceCompact : null,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.optionValueText,
            compact ? styles.optionValueTextCompact : null,
            { color: palette.fg, fontFamily: BrioFonts.monoBold },
          ]}>
          {option.display}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2x2 Grid of 4 strictly distinct positive integer ratio choices.
 */
function RatioOptionsGrid({
  options,
  onSelect,
  disabled,
  chosenIndex,
  correctIndex,
  feedbackKind,
  compact = false,
  testIdPrefix,
  t,
}: {
  options: readonly RatioOption[];
  onSelect: (index: number) => void;
  disabled: boolean;
  chosenIndex: number | null;
  correctIndex: number | null;
  feedbackKind: RoundFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (index: number): OptionButtonTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return index === chosenIndex ? 'correct' : 'idle';
    }
    if (index === chosenIndex) return 'wrong';
    if (index === correctIndex) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={[styles.optionsGrid, compact ? styles.optionsGridCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <View style={styles.optionsRow}>
        {options.slice(0, 2).map((opt, idx) => (
          <RatioOptionButton
            key={`${opt.value}-${idx}`}
            option={opt}
            index={idx}
            onPress={onSelect}
            disabled={disabled}
            tone={toneFor(idx)}
            compact={compact}
            testID={testId(GAME_ID, testIdPrefix, String(idx))}
            t={t}
          />
        ))}
      </View>
      <View style={styles.optionsRow}>
        {options.slice(2, 4).map((opt, offset) => {
          const idx = offset + 2;
          return (
            <RatioOptionButton
              key={`${opt.value}-${idx}`}
              option={opt}
              index={idx}
              onPress={onSelect}
              disabled={disabled}
              tone={toneFor(idx)}
              compact={compact}
              testID={testId(GAME_ID, testIdPrefix, String(idx))}
              t={t}
            />
          );
        })}
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided tutorial mounted inside `<TutorialFrame>`:
 *  - Step 0: `1 Azure : 2 Gold`, `3 Azure` -> `6 Gold`
 *  - Step 1: `2 Azure : 3 Gold`, `Total 15` -> `9 Gold`
 */
function PotionRatioTutorial({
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
    index: number;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => buildTutorialRound(step), [step]);

  const handleSelect = useCallback(
    (optionIndex: number) => {
      if (attempt?.correct) return;
      const correct = optionIndex === demo.correctIndex;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ index: optionIndex, correct });
    },
    [attempt?.correct, demo.correctIndex],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact! 3 Azure scales the recipe ×3, so 2 × 3 = 6 Gold.',
          actionLabel: 'Try a Total Batch',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: '1 Azure became 3 Azure (×3). Multiply 2 Gold by 3 to get 6 Gold.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Spot on! 5 total parts = 15 → 1 part = 3 → 3 × 3 = 9 Gold.',
        actionLabel: 'Start Brewing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: '2 + 3 = 5 total parts. Divide 15 by 5 (3 per part), then 3 × 3 = 9 Gold.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <PotionRecipeCard
        round={demo}
        revealed={Boolean(attempt?.correct)}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        shortcut={attempt ? demo.shortcut : null}
        pointsEarned={130}
        gradientPrefix={`tutorial-potion-${step}`}
        compact
        t={t}
      />

      <RatioOptionsGrid
        options={demo.options}
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenIndex={attempt?.index ?? null}
        correctIndex={attempt ? demo.correctIndex : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        testIdPrefix="tutorial-option"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function PotionRatioScreen(props: PotionRatioScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    potionRatioReducer,
    undefined,
    createInitialPotionRatioState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof potionRatioReducer>[1]) => {
    const current = stateRef.current;
    const next = potionRatioReducer(current, action);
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

  const [cardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: PotionRatioRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      cardScale.setValue(1);
      return;
    }
    cardScale.setValue(0.96);
    const anim = Animated.spring(cardScale, {
      toValue: 1,
      stiffness: 420,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [cardScale, reducedMotion, state.phase, state.roundIndex]);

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

  // Brief pause-safe feedback beat showing the proportional scaling shortcut.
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
          types: state.config.types.join(','),
          tightDistractors: state.config.tightDistractors,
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
          threePartCorrect: state.stats.threePartCorrect,
          threePartTotal: state.stats.threePartTotal,
          threePartAccuracy: finalSummary.threePartAccuracy,
          maxStreak: state.stats.maxStreak,
          meanCorrectRtMs: finalSummary.meanCorrectRtMs,
          settledAdaptiveLevel: state.difficulty === 'adaptive' ? state.staircase.level : null,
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

  const handleOptionSelect = useCallback(
    (optionIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', optionIndex, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts (`1`–`4` select options 0–3).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const idx =
        event.key === '1'
          ? 0
          : event.key === '2'
            ? 1
            : event.key === '3'
              ? 2
              : event.key === '4'
                ? 3
                : -1;
      if (idx >= 0) {
        event.preventDefault();
        handleOptionSelect(idx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleOptionSelect, state.paused, state.phase]);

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
        <PotionRatioTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak + Adaptive Tier + Mean Correct RT */}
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

            {state.difficulty === 'adaptive' ? (
              <View
                testID={testId(GAME_ID, 'adaptive-tier')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.domains.math.soft,
                    borderColor: t.domains.math.softBorder,
                  },
                ]}>
                <FlaskConical size={14} color={t.domains.math.softText} strokeWidth={2.3} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.domains.math.softText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  Tier {state.staircase.level + 1}/7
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
                {state.stats.meanCorrectRtMs !== null
                  ? `${state.stats.meanCorrectRtMs} ms`
                  : '— ms'}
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
                  backgroundColor: timerUrgent ? t.coral : t.domains.math.accent,
                },
              ]}
            />
          </View>

          {/* Clockwork Spire Alchemist Recipe Card */}
          <Animated.View
            style={{
              transform: [{ scale: cardScale }, { translateX: shakeX }],
            }}>
            <PotionRecipeCard
              round={currentRound}
              revealed={state.phase === 'feedback'}
              feedbackKind={state.lastFeedback?.kind ?? null}
              shortcut={state.lastFeedback?.shortcut ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-potion"
              t={t}
            />
          </Animated.View>

          {/* 2x2 Sculpted Choice Keycaps */}
          <RatioOptionsGrid
            options={currentRound.options}
            onSelect={handleOptionSelect}
            disabled={state.phase !== 'playing' || state.paused}
            chosenIndex={state.lastFeedback?.chosenIndex ?? null}
            correctIndex={state.lastFeedback?.correctIndex ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            testIdPrefix="option"
            t={t}
          />
        </View>
      ) : null}

      {state.phase === 'results' ? (
        <GameResults
          gameId={GAME_ID}
          normalizedResult={summary.normalizedResult}
          accuracy={summary.accuracy}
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
            label="Mean correct RT"
            value={summary.meanCorrectRtMs !== null ? `${summary.meanCorrectRtMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.threePartAccuracy !== null ? (
            <StatRow
              label="3-Part brews"
              value={`${Math.round(summary.threePartAccuracy * 100)}% (${state.stats.threePartCorrect}/${state.stats.threePartTotal})`}
              testID={testId(GAME_ID, 'result-three-part-accuracy')}
            />
          ) : null}
          <StatRow
            label="Best streak"
            value={String(state.stats.maxStreak)}
            testID={testId(GAME_ID, 'result-max-streak')}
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
  timerTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  recipeCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
  },
  recipeCardCompact: {
    borderRadius: 16,
  },
  recipeTopArt: {
    width: '100%',
    height: 16,
  },
  recipeBody: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 14,
    gap: 10,
  },
  recipeBodyCompact: {
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 12,
    gap: 8,
  },
  recipeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.25,
  },
  modeBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  potionTitleText: {
    flexShrink: 1,
    fontSize: 11.5,
    fontWeight: '700',
  },
  promptBanner: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 3,
  },
  ratioLineText: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  promptHeadline: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
  promptHeadlineCompact: {
    fontSize: 17.5,
    lineHeight: 23,
  },
  vialsList: {
    gap: 7,
  },
  vialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 13,
    borderWidth: 1,
  },
  vialRowCompact: {
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  vialLabelCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    width: 84,
  },
  emblemBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  vialBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  vialPartsText: {
    fontSize: 10.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  vialSvgWrap: {
    flex: 1,
    height: 18,
    justifyContent: 'center',
  },
  vialMeasureCol: {
    width: 52,
    alignItems: 'flex-end',
  },
  vialMeasureValue: {
    fontSize: 17,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  vialMeasureUnit: {
    fontSize: 10,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  batchSummaryRow: {
    borderTopWidth: 1,
    borderStyle: 'dashed',
    paddingTop: 8,
    gap: 4,
  },
  batchMetric: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  batchLabel: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  batchValue: {
    fontSize: 15.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  shortcutPill: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.25,
    alignItems: 'center',
  },
  shortcutText: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  optionsGrid: {
    gap: 10,
    paddingTop: 2,
  },
  optionsGridCompact: {
    gap: 8,
  },
  optionsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  optionTouchWrap: {
    flex: 1,
    minHeight: CHOICE_MIN_HEIGHT,
  },
  optionFace: {
    flex: 1,
    minHeight: CHOICE_MIN_HEIGHT,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionFaceCompact: {
    minHeight: CHOICE_COMPACT_MIN_HEIGHT,
    borderRadius: 14,
    paddingVertical: 8,
  },
  optionValueText: {
    fontSize: 19,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  optionValueTextCompact: {
    fontSize: 17,
  },
});
