/**
 * Prime Split (`math-factor-craft`) — Tactile Multiplicative Factor-Pair Gear Forge screen.
 *
 * Clockwork Gear Hub stage:
 *  - Sculpted Clockwork Gear Hub displaying the bold TARGET PRODUCT,
 *    live selected factors slot (`[ a ] × [ b ] = product`), and gear-train countdown bar.
 *  - 3×2 (6 gears on Tiers 0–3) or 3×3 (9 gears on Tiers 4–6) rack of sculpted
 *    metallic gear buttons (`minHeight >= 62`).
 *  - Instant emerald gear lock when ANY valid factor pair multiplies to target;
 *    brief coral shake showing `a × b = product` on wrong pairs with instant retry.
 */
import { Check, Cog, Flame, Timer, X } from 'lucide-react-native';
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
  createInitialFactorCraftState,
  factorCraftReducer,
  isValidFactorPair,
  meanOf,
  type FactorCraftRound,
  type GearTile,
  type MismatchFeedback,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CLEARED_FEEDBACK_MS = 560;
const TIMEOUT_FEEDBACK_MS = 1150;
const MISMATCH_DISPLAY_MS = 1050;

const GAME_DEF = parseGameDefinitionJson(gameJson);

const TUTORIAL_TARGET = 42;
const TUTORIAL_GEARS: readonly GearTile[] = [
  { id: 'tut-0', index: 0, value: 4 },
  { id: 'tut-1', index: 1, value: 6 },
  { id: 'tut-2', index: 2, value: 7 },
  { id: 'tut-3', index: 3, value: 9 },
];

export interface FactorCraftScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type GearVisualTone = 'idle' | 'selected' | 'cleared' | 'mismatch' | 'solution-hint';

/**
 * Clockwork Gear Hub — displays the bold TARGET PRODUCT, live factor-pair
 * equation slots (`[ 7 ] × [ ? ] = ?`), mismatch readout, and countdown bar.
 */
function ClockworkGearHub({
  target,
  slotA,
  slotB,
  slotProduct,
  equationTone,
  timerProgress,
  timerUrgent,
  feedbackKind,
  pointsEarned,
  mismatchText,
  gradientPrefix,
  compact = false,
  targetTestID,
  equationTestID,
  mismatchTestID,
  timerTestID,
  t,
}: {
  target: number;
  slotA: string;
  slotB: string;
  slotProduct: string;
  equationTone: 'idle' | 'cleared' | 'mismatch' | 'timeout';
  timerProgress: number | null;
  timerUrgent: boolean;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  mismatchText: string | null;
  gradientPrefix: string;
  compact?: boolean;
  targetTestID: string;
  equationTestID: string;
  mismatchTestID?: string;
  timerTestID?: string;
  t: BrioTheme;
}) {
  const hubGradId = `${gradientPrefix}-hub`;

  const borderColor =
    equationTone === 'cleared'
      ? t.mint
      : equationTone === 'mismatch' || equationTone === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(255, 198, 128, 0.34)'
          : '#D8A36D';

  const lipColor =
    equationTone === 'cleared'
      ? t.mintLip
      : equationTone === 'mismatch' || equationTone === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#090D22'
          : '#B47D47';

  const hubTop = t.dark ? '#1C244A' : '#FFF7EA';
  const hubBottom = t.dark ? '#131936' : '#F8E6CC';
  const rivetColor = t.dark ? 'rgba(255, 208, 140, 0.30)' : 'rgba(164, 90, 10, 0.24)';

  const slotBorder =
    equationTone === 'cleared'
      ? t.mint
      : equationTone === 'mismatch'
        ? t.coral
        : t.dark
          ? 'rgba(255, 214, 152, 0.30)'
          : '#D5B084';

  const slotBg =
    equationTone === 'cleared'
      ? t.mintSoft
      : equationTone === 'mismatch'
        ? t.coralSoft
        : t.dark
          ? '#101630'
          : '#FFFDF8';

  const slotInk =
    equationTone === 'cleared'
      ? t.mintText
      : equationTone === 'mismatch'
        ? t.coralText
        : t.ink;

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-hub' : 'gear-hub')}
      style={[
        styles.hubCard,
        compact ? styles.hubCardCompact : null,
        {
          backgroundColor: hubBottom,
          borderColor,
          borderBottomColor: lipColor,
        },
      ]}>
      {/* Decorative riveted clockwork plate */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg width="100%" height="100%" viewBox="0 0 320 132" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={hubGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={hubTop} />
              <Stop offset="100%" stopColor={hubBottom} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={320} height={132} fill={`url(#${hubGradId})`} />
          <Circle cx={288} cy={28} r={24} stroke={rivetColor} strokeWidth={2} strokeDasharray="5 4" fill="none" />
          <Circle cx={288} cy={28} r={10} stroke={rivetColor} strokeWidth={1.5} fill="none" />
          <Circle cx={14} cy={14} r={3} fill={rivetColor} />
          <Circle cx={306} cy={14} r={3} fill={rivetColor} />
          <Circle cx={14} cy={118} r={3} fill={rivetColor} />
          <Circle cx={306} cy={118} r={3} fill={rivetColor} />
          <Line
            x1={24}
            y1={14}
            x2={296}
            y2={14}
            stroke={rivetColor}
            strokeWidth={1}
            strokeDasharray="4 6"
          />
        </Svg>
      </View>

      <View style={styles.hubTopRow}>
        {/* Bold Target Product */}
        <View style={styles.hubTargetBlock}>
          <Text
            style={[
              styles.hubEyebrow,
              { color: t.amberText, fontFamily: BrioFonts.semibold },
            ]}>
            TARGET
          </Text>
          <View style={styles.targetNumberRow}>
            <Cog
              size={compact ? 20 : 24}
              color={equationTone === 'cleared' ? t.mint : t.primary}
              strokeWidth={2.5}
            />
            <Text
              testID={targetTestID}
              style={[
                styles.hubTargetNumber,
                compact ? styles.hubTargetNumberCompact : null,
                { color: t.ink, fontFamily: BrioFonts.monoBold },
              ]}>
              {target}
            </Text>
          </View>
        </View>

        {/* Live Factor Pair Slot Readout */}
        <View style={styles.equationBlock}>
          <View
            testID={equationTestID}
            accessibilityLabel={`${slotA} times ${slotB} equals ${slotProduct}`}
            style={styles.equationSlotRow}>
            <View
              style={[
                styles.factorSlot,
                { backgroundColor: slotBg, borderColor: slotBorder },
              ]}>
              <Text
                style={[
                  styles.factorSlotText,
                  { color: slotInk, fontFamily: BrioFonts.monoBold },
                ]}>
                {slotA}
              </Text>
            </View>
            <Text
              style={[
                styles.operatorGlyph,
                { color: t.inkMuted, fontFamily: BrioFonts.monoBold },
              ]}>
              {' \u00D7 '}
            </Text>
            <View
              style={[
                styles.factorSlot,
                { backgroundColor: slotBg, borderColor: slotBorder },
              ]}>
              <Text
                style={[
                  styles.factorSlotText,
                  { color: slotInk, fontFamily: BrioFonts.monoBold },
                ]}>
                {slotB}
              </Text>
            </View>
            <Text
              style={[
                styles.operatorGlyph,
                { color: t.inkMuted, fontFamily: BrioFonts.monoBold },
              ]}>
              {' = '}
            </Text>
            <View
              style={[
                styles.productSlot,
                { backgroundColor: slotBg, borderColor: slotBorder },
              ]}>
              <Text
                style={[
                  styles.factorSlotText,
                  { color: slotInk, fontFamily: BrioFonts.monoBold },
                ]}>
                {slotProduct}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* Brief Coral Mismatch Equation Pill (non-blocking retry) */}
      {mismatchText !== null ? (
        <View
          testID={mismatchTestID}
          style={[
            styles.mismatchStrip,
            { backgroundColor: t.coralSoft, borderColor: t.coral },
          ]}>
          <X size={14} color={t.coralText} strokeWidth={2.8} />
          <Text
            style={[
              styles.mismatchText,
              { color: t.coralText, fontFamily: BrioFonts.monoBold },
            ]}>
            {mismatchText}
          </Text>
        </View>
      ) : null}

      {/* Per-round Gear Train Countdown Bar */}
      {timerProgress !== null ? (
        <View
          testID={timerTestID}
          style={[styles.timerTrack, { backgroundColor: t.track }]}>
          <View
            style={[
              styles.timerFill,
              {
                width: `${Math.round(timerProgress * 100)}%`,
                backgroundColor: timerUrgent ? t.coral : t.primary,
              },
            ]}
          />
        </View>
      ) : null}

      {/* Instant Cleared / Stalled Feedback Pill */}
      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'round-feedback')}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'cleared' ? t.mint : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.68)',
              },
            ]}>
            {feedbackKind === 'cleared' ? (
              <Check size={14} color="#FFFFFF" strokeWidth={3} />
            ) : (
              <X size={14} color="#FFFFFF" strokeWidth={3} />
            )}
            <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackKind === 'cleared' ? `+${pointsEarned ?? 0}` : 'STALLED'}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Sculpted Metallic Clockwork Gear Button (`minHeight >= 62`, tactile 3D lip).
 */
function GearTileButton({
  gear,
  tone,
  disabled,
  dense,
  onTap,
  testID: gearTestID,
  t,
}: {
  gear: GearTile;
  tone: GearVisualTone;
  disabled: boolean;
  dense: boolean;
  onTap: (index: number) => void;
  testID: string;
  t: BrioTheme;
}) {
  const palette = useMemo(() => {
    if (tone === 'cleared') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.45),
        lip: t.mintLip,
        text: t.mintOn,
        ring: 'rgba(255, 255, 255, 0.34)',
        pip: '#FFFFFF',
      };
    }
    if (tone === 'solution-hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        text: t.mintText,
        ring: hexAlpha(t.mint, 0.35),
        pip: t.mint,
      };
    }
    if (tone === 'mismatch') {
      return {
        bg: t.coralSoft,
        border: t.coral,
        lip: t.coralLip,
        text: t.coralText,
        ring: hexAlpha(t.coral, 0.35),
        pip: t.coral,
      };
    }
    if (tone === 'selected') {
      return {
        bg: t.domains.math.accent,
        border: hexAlpha('#FFFFFF', 0.48),
        lip: t.domains.math.lip,
        text: t.domains.math.onAccent,
        ring: 'rgba(255, 255, 255, 0.32)',
        pip: '#FFFFFF',
      };
    }
    return {
      bg: t.dark ? '#1D2852' : '#FFFBF3',
      border: t.dark ? 'rgba(216, 186, 146, 0.34)' : '#DEC3A1',
      lip: t.dark ? '#0C122B' : '#BE9E76',
      text: t.ink,
      ring: t.dark ? 'rgba(255, 214, 152, 0.16)' : 'rgba(164, 90, 10, 0.14)',
      pip: t.dark ? 'rgba(255, 214, 152, 0.38)' : 'rgba(164, 90, 10, 0.32)',
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={gearTestID}
      accessibilityRole="button"
      accessibilityLabel={`Gear factor ${gear.value}`}
      accessibilityState={{
        selected: tone === 'selected' || tone === 'cleared',
        disabled,
      }}
      disabled={disabled}
      onPress={() => onTap(gear.index)}
      style={({ pressed }) => [
        styles.gearFace,
        dense ? styles.gearFaceDense : null,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderBottomColor: palette.lip,
          transform: [
            {
              translateY:
                pressed && !disabled ? 3 : tone === 'selected' ? 1 : 0,
            },
          ],
        },
      ]}>
      {/* Subtle engraved toothed gear ring */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[StyleSheet.absoluteFill, styles.gearSvgWrap, { pointerEvents: 'none' }]}>
        <Svg width={56} height={56} viewBox="0 0 56 56">
          <Circle
            cx={28}
            cy={28}
            r={23}
            stroke={palette.ring}
            strokeWidth={3}
            strokeDasharray="6 4"
            fill="none"
          />
          <Circle
            cx={28}
            cy={28}
            r={16}
            stroke={palette.ring}
            strokeWidth={1.2}
            fill="none"
          />
        </Svg>
      </View>

      {/* Corner rivets / lock indicator */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.gearCornerRow, { pointerEvents: 'none' }]}>
        <View style={[styles.gearRivet, { backgroundColor: palette.pip }]} />
        {tone === 'selected' || tone === 'cleared' ? (
          <Check size={13} color={palette.pip} strokeWidth={3} />
        ) : (
          <View style={[styles.gearRivet, { backgroundColor: palette.pip }]} />
        )}
      </View>

      <Text
        style={[
          styles.gearNumber,
          dense ? styles.gearNumberDense : null,
          { color: palette.text, fontFamily: BrioFonts.monoBold },
        ]}>
        {gear.value}
      </Text>
    </Pressable>
  );
}

/**
 * Interactive guided tutorial mounted inside `<TutorialFrame>`:
 * 4 gears `[4, 6, 7, 9]` with target `42` -> tap `6` and `7`.
 */
function FactorCraftTutorial({
  onComplete,
  onSkip,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  t: BrioTheme;
}) {
  const [selected, setSelected] = useState<readonly number[]>([]);
  const [solved, setSolved] = useState(false);
  const [mismatch, setMismatch] = useState<{
    readonly indices: readonly [number, number];
    readonly a: number;
    readonly b: number;
    readonly product: number;
  } | null>(null);

  const handleTap = useCallback(
    (index: number) => {
      if (solved) return;
      if (selected.length === 1 && selected[0] === index) {
        liveAudioHaptics.feedback('tap');
        setSelected([]);
        setMismatch(null);
        return;
      }
      if (selected.length === 0) {
        liveAudioHaptics.feedback('tap');
        setSelected([index]);
        setMismatch(null);
        return;
      }

      const firstIdx = selected[0];
      const gearA = TUTORIAL_GEARS[firstIdx];
      const gearB = TUTORIAL_GEARS[index];
      if (!gearA || !gearB) return;

      if (isValidFactorPair(TUTORIAL_GEARS, firstIdx, index, TUTORIAL_TARGET)) {
        liveAudioHaptics.feedback('correct');
        setSelected([firstIdx, index]);
        setMismatch(null);
        setSolved(true);
      } else {
        liveAudioHaptics.feedback('wrong');
        setSelected([]);
        setMismatch({
          indices: [firstIdx, index],
          a: gearA.value,
          b: gearB.value,
          product: gearA.value * gearB.value,
        });
      }
    },
    [selected, solved],
  );

  const slotA = solved
    ? String(TUTORIAL_GEARS[selected[0]]?.value ?? '?')
    : mismatch
      ? String(mismatch.a)
      : selected.length >= 1
        ? String(TUTORIAL_GEARS[selected[0]]?.value ?? '?')
        : '?';
  const slotB = solved
    ? String(TUTORIAL_GEARS[selected[1]]?.value ?? '?')
    : mismatch
      ? String(mismatch.b)
      : '?';
  const slotProduct = solved
    ? String(TUTORIAL_TARGET)
    : mismatch
      ? String(mismatch.product)
      : '?';

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (solved) {
      return {
        status: 'correct',
        message: '6 \u00D7 7 = 42! Any two gears whose product matches the target lock the train.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    if (mismatch !== null) {
      return {
        status: 'wrong',
        message: `${mismatch.a} \u00D7 ${mismatch.b} = ${mismatch.product} — try 6 and 7 to make ${TUTORIAL_TARGET}.`,
      };
    }
    return null;
  }, [mismatch, onComplete, solved]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        Tap two gears that multiply to {TUTORIAL_TARGET}.
      </Text>

      <ClockworkGearHub
        target={TUTORIAL_TARGET}
        slotA={slotA}
        slotB={slotB}
        slotProduct={slotProduct}
        equationTone={solved ? 'cleared' : mismatch ? 'mismatch' : 'idle'}
        timerProgress={null}
        timerUrgent={false}
        feedbackKind={solved ? 'cleared' : null}
        pointsEarned={160}
        mismatchText={
          mismatch ? `${mismatch.a} \u00D7 ${mismatch.b} = ${mismatch.product}` : null
        }
        gradientPrefix="tutorial-hub"
        compact
        targetTestID={testId(GAME_ID, 'tutorial-target')}
        equationTestID={testId(GAME_ID, 'tutorial-equation')}
        mismatchTestID={testId(GAME_ID, 'tutorial-mismatch')}
        t={t}
      />

      <View style={styles.tutorialGrid}>
        {[0, 2].map((rowStart) => (
          <View key={rowStart} style={styles.gearRow}>
            {TUTORIAL_GEARS.slice(rowStart, rowStart + 2).map((gear) => {
              const isSelected = selected.includes(gear.index);
              const isMismatched =
                !solved &&
                mismatch !== null &&
                mismatch.indices.includes(gear.index);
              const tone: GearVisualTone = solved
                ? isSelected
                  ? 'cleared'
                  : 'idle'
                : isSelected
                  ? 'selected'
                  : isMismatched
                    ? 'mismatch'
                    : 'idle';
              return (
                <GearTileButton
                  key={gear.id}
                  gear={gear}
                  tone={tone}
                  disabled={solved}
                  dense={false}
                  onTap={handleTap}
                  testID={testId(GAME_ID, 'tutorial-gear', String(gear.index))}
                  t={t}
                />
              );
            })}
          </View>
        ))}
      </View>
    </TutorialFrame>
  );
}

export default function FactorCraftScreen(props: FactorCraftScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    factorCraftReducer,
    undefined,
    createInitialFactorCraftState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof factorCraftReducer>[1]) => {
    const current = stateRef.current;
    const next = factorCraftReducer(current, action);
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

  const [rackScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: FactorCraftRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      rackScale.setValue(1);
      return;
    }
    rackScale.setValue(0.95);
    const anim = Animated.spring(rackScale, {
      toValue: 1,
      stiffness: 400,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [rackScale, reducedMotion, state.phase, state.roundIndex]);

  const mismatchTriggerId = state.mismatchFeedback?.id ?? 0;
  const isTimeoutShake =
    state.phase === 'feedback' && state.lastFeedback?.kind === 'timeout';

  useEffect(() => {
    if ((mismatchTriggerId === 0 && !isTimeoutShake) || reducedMotion) {
      shakeX.setValue(0);
      return;
    }
    const anim = Animated.sequence([
      Animated.timing(shakeX, {
        toValue: -7,
        duration: 48,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 7,
        duration: 58,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -4,
        duration: 48,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 0,
        duration: 44,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [isTimeoutShake, mismatchTriggerId, reducedMotion, shakeX]);

  // First play opens the interactive tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Pause-safe per-round gear train countdown timer.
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

  // Brief non-blocking mismatch display clear (player can still tap immediately).
  useGameTimeout(
    state.phase === 'playing' && !state.paused && state.mismatchFeedback !== null,
    () => {
      applyAction({ type: 'clear-mismatch' });
    },
    MISMATCH_DISPLAY_MS,
    `mismatch-${mismatchTriggerId}`,
  );

  // Brief pause-safe feedback beat before advancing to the next gear rack.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'cleared' ? CLEARED_FEEDBACK_MS : TIMEOUT_FEEDBACK_MS;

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
          cols: state.config.cols,
          rows: state.config.rows,
          gearCount: state.config.gearCount,
          minFactor: state.config.minFactor,
          maxFactor: state.config.maxFactor,
          minProduct: state.config.minProduct,
          maxProduct: state.config.maxProduct,
          roundTimeMs: state.config.roundTimeMs,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          roundsCleared: state.stats.roundsCleared,
          cleanSolves: state.stats.cleanSolves,
          wrongAttempts: state.stats.wrongAttempts,
          timeoutCount: state.stats.timeoutCount,
          clearRate: finalSummary.clearRate,
          cleanRate: finalSummary.cleanRate,
          meanSolveMs: finalSummary.meanSolveMs,
          bestStreak: state.stats.bestStreak,
          totalGearTaps: state.stats.totalGearTaps,
          adaptiveLevel: state.adaptiveLevel,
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

  const handleTapGear = useCallback(
    (gearIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const prevMismatchSeq = current.mismatchSeq;
      const next = applyAction({
        type: 'tap-gear',
        gearIndex,
        nowMs: clock.now(),
      });
      if (next === null) return;
      if (next.phase === 'feedback' && next.lastFeedback?.kind === 'cleared') {
        liveAudioHaptics.feedback('correct');
      } else if (next.mismatchSeq > prevMismatchSeq) {
        liveAudioHaptics.feedback('wrong');
      } else {
        liveAudioHaptics.feedback('tap');
      }
    },
    [applyAction, clock, session],
  );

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

  const liveMeanSolveMs = meanOf(state.stats.solveTimesMs);
  const timerProgress =
    currentRound && currentRound.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.timeLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.25;

  const rackRows = useMemo(() => {
    if (!currentRound) return [];
    const rows: GearTile[][] = [];
    for (let r = 0; r < currentRound.rows; r += 1) {
      const start = r * currentRound.cols;
      rows.push(currentRound.gears.slice(start, start + currentRound.cols));
    }
    return rows;
  }, [currentRound]);

  const hubDisplay = useMemo(() => {
    const mismatch: MismatchFeedback | null = state.mismatchFeedback;
    if (state.phase === 'feedback' && state.lastFeedback) {
      const fb = state.lastFeedback;
      return {
        slotA: String(fb.factors[0]),
        slotB: String(fb.factors[1]),
        slotProduct: String(fb.product),
        equationTone: fb.kind === 'cleared' ? ('cleared' as const) : ('timeout' as const),
        mismatchText: null,
      };
    }
    if (mismatch !== null) {
      return {
        slotA: String(mismatch.factors[0]),
        slotB: String(mismatch.factors[1]),
        slotProduct: String(mismatch.product),
        equationTone: 'mismatch' as const,
        mismatchText: `${mismatch.factors[0]} \u00D7 ${mismatch.factors[1]} = ${mismatch.product}`,
      };
    }
    const firstSelected =
      currentRound && state.selectedIndices.length >= 1
        ? currentRound.gears[state.selectedIndices[0]]
        : null;
    return {
      slotA: firstSelected ? String(firstSelected.value) : '?',
      slotB: '?',
      slotProduct: '?',
      equationTone: 'idle' as const,
      mismatchText: null,
    };
  }, [currentRound, state.lastFeedback, state.mismatchFeedback, state.phase, state.selectedIndices]);

  const toneForGear = useCallback(
    (gearIndex: number): GearVisualTone => {
      const isSelected = state.selectedIndices.includes(gearIndex);
      if (state.phase === 'feedback' && state.lastFeedback) {
        if (state.lastFeedback.kind === 'cleared') {
          return isSelected ? 'cleared' : 'idle';
        }
        if (state.lastFeedback.solutionIndices.includes(gearIndex)) {
          return 'solution-hint';
        }
        return 'idle';
      }
      if (isSelected) return 'selected';
      if (
        state.mismatchFeedback !== null &&
        state.mismatchFeedback.indices.includes(gearIndex)
      ) {
        return 'mismatch';
      }
      return 'idle';
    },
    [state.lastFeedback, state.mismatchFeedback, state.phase, state.selectedIndices],
  );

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
        <FactorCraftTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak + Mean solve */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'streak-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor:
                    state.stats.streak >= 2 ? t.amberSoft : t.surfaceAlt,
                  borderColor:
                    state.stats.streak >= 2
                      ? hexAlpha(t.amber, 0.55)
                      : t.border,
                },
              ]}>
              <Flame
                size={15}
                color={state.stats.streak >= 2 ? t.amber : t.inkMuted}
                strokeWidth={2.5}
              />
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color:
                      state.stats.streak >= 2 ? t.amberText : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.stats.streak}
              </Text>
            </View>

            <View
              testID={testId(GAME_ID, 'mean-solve')}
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
                {liveMeanSolveMs !== null
                  ? `${(liveMeanSolveMs / 1000).toFixed(1)}s`
                  : '\u2014'}
              </Text>
            </View>
          </View>

          {/* Clockwork Gear Hub: Target Product + Factor Slots + Countdown */}
          <Animated.View style={{ transform: [{ translateX: shakeX }] }}>
            <ClockworkGearHub
              target={currentRound.target}
              slotA={hubDisplay.slotA}
              slotB={hubDisplay.slotB}
              slotProduct={hubDisplay.slotProduct}
              equationTone={hubDisplay.equationTone}
              timerProgress={timerProgress}
              timerUrgent={timerUrgent}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              mismatchText={hubDisplay.mismatchText}
              gradientPrefix="play-hub"
              targetTestID={testId(GAME_ID, 'target-value')}
              equationTestID={testId(GAME_ID, 'factor-equation')}
              mismatchTestID={testId(GAME_ID, 'mismatch-feedback')}
              timerTestID={testId(GAME_ID, 'round-timer-bar')}
              t={t}
            />
          </Animated.View>

          {/* Sculpted 3×2 or 3×3 Metallic Gear Rack */}
          <Animated.View
            testID={testId(GAME_ID, 'gear-rack')}
            style={[
              styles.gearRack,
              {
                transform: [{ scale: rackScale }, { translateX: shakeX }],
              },
            ]}>
            {rackRows.map((rowGears, rowIdx) => (
              <View key={rowIdx} style={styles.gearRow}>
                {rowGears.map((gear) => (
                  <GearTileButton
                    key={gear.id}
                    gear={gear}
                    tone={toneForGear(gear.index)}
                    disabled={state.phase !== 'playing' || state.paused}
                    dense={currentRound.rows === 3}
                    onTap={handleTapGear}
                    testID={testId(GAME_ID, 'gear', String(gear.index))}
                    t={t}
                  />
                ))}
              </View>
            ))}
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
            label="Splits cleared"
            value={`${state.stats.roundsCleared}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'result-cleared')}
          />
          <StatRow
            label="Clean first tries"
            value={String(state.stats.cleanSolves)}
            testID={testId(GAME_ID, 'result-clean')}
          />
          <StatRow
            label="Wrong pairs"
            value={String(state.stats.wrongAttempts)}
            testID={testId(GAME_ID, 'result-wrong')}
          />
          <StatRow
            label="Timeouts"
            value={String(state.stats.timeoutCount)}
            testID={testId(GAME_ID, 'result-timeouts')}
          />
          <StatRow
            label="Mean solve"
            value={
              summary.meanSolveMs !== null
                ? `${(summary.meanSolveMs / 1000).toFixed(2)}s`
                : '\u2014'
            }
            testID={testId(GAME_ID, 'result-mean-solve')}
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
  hubCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  hubCardCompact: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 8,
  },
  hubTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  hubTargetBlock: {
    gap: 2,
  },
  hubEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  targetNumberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hubTargetNumber: {
    fontSize: 34,
    lineHeight: 38,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  hubTargetNumberCompact: {
    fontSize: 28,
    lineHeight: 32,
  },
  equationBlock: {
    flex: 1,
    alignItems: 'flex-end',
  },
  equationSlotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  factorSlot: {
    minWidth: 36,
    minHeight: 34,
    paddingHorizontal: 7,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productSlot: {
    minWidth: 46,
    minHeight: 34,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  factorSlotText: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  operatorGlyph: {
    fontSize: 15,
    fontWeight: '800',
  },
  mismatchStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  mismatchText: {
    fontSize: 13,
    fontWeight: '800',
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
  feedbackOverlayWrap: {
    position: 'absolute',
    bottom: 10,
    right: 12,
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
  gearRack: {
    gap: 10,
  },
  tutorialGrid: {
    gap: 10,
  },
  gearRow: {
    flexDirection: 'row',
    gap: 10,
  },
  gearFace: {
    flex: 1,
    minHeight: 72,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 8,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  gearFaceDense: {
    minHeight: 62,
    borderRadius: 16,
  },
  gearSvgWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  gearCornerRow: {
    position: 'absolute',
    top: 7,
    left: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  gearRivet: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  gearNumber: {
    fontSize: 25,
    lineHeight: 30,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    paddingTop: 2,
  },
  gearNumberDense: {
    fontSize: 22,
    lineHeight: 26,
  },
  tutorialPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
