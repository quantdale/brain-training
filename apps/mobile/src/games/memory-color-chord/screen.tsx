/**
 * Chime Sequence — Harmonic Blossom Pad Chord Sequence game screen.
 *
 * Tactile jewel-pad symphony stage:
 *  - Harmonic status bar with sequence progress dots above the pad cluster.
 *  - Symmetric 2x2 (4 pads, Tiers 0-2) scaling to 3x2 (6 pads, Tiers 3-6)
 *    blossom chime pads with colorblind-safe distinct SVG emblems, numeral
 *    badges (1-6), and vivid ripple illumination highlights.
 *  - Crisp dark inter-pulse gap beat makes consecutive repeat taps unmistakably
 *    clear; immediate wrong-pad feedback spotlights the expected pad briefly.
 */
import {
  Check,
  Eye,
  Flame,
  Hand,
  Music,
  Play,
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
  CHIME_PADS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  chimeSequenceReducer,
  computeSessionSummary,
  createInitialChimeSequenceState,
  padsForCount,
  type ChimePadCount,
  type ChimePadId,
  type ChimePadShape,
  type ChimePadSpec,
  type ChimePhase,
  type ChimeRound,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const CORRECT_FEEDBACK_MS = 680;
const WRONG_FEEDBACK_MS = 1100;
const TAP_FLASH_MS = 220;
const TUTORIAL_DEMO_PULSE_MS = 420;
const TUTORIAL_DEMO_GAP_MS = 180;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export const TUTORIAL_SEQUENCE: readonly ChimePadId[] = [0, 2, 0] as const;

export interface ChimeSequenceScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Distinct colorblind-safe SVG geometric emblem for each harmonic chime pad.
 */
function ChimePadGlyph({
  shape,
  color,
  size = 38,
}: {
  shape: ChimePadShape;
  color: string;
  size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      {shape === 'circle' ? (
        <>
          <Circle cx={20} cy={20} r={14} fill="none" stroke={color} strokeWidth={3.4} />
          <Circle cx={20} cy={20} r={5.5} fill={color} />
        </>
      ) : shape === 'triangle' ? (
        <>
          <Polygon
            points="20,5 35,33 5,33"
            fill="none"
            stroke={color}
            strokeWidth={3.4}
            strokeLinejoin="round"
          />
          <Circle cx={20} cy={24} r={3.5} fill={color} />
        </>
      ) : shape === 'diamond' ? (
        <>
          <Polygon
            points="20,4 35,20 20,36 5,20"
            fill="none"
            stroke={color}
            strokeWidth={3.4}
            strokeLinejoin="round"
          />
          <Polygon points="20,13 26,20 20,27 14,20" fill={color} />
        </>
      ) : shape === 'star' ? (
        <Path
          d="M 20 4 L 24.4 15.6 L 36 20 L 24.4 24.4 L 20 36 L 15.6 24.4 L 4 20 L 15.6 15.6 Z"
          fill={color}
          stroke={color}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
      ) : shape === 'hexagon' ? (
        <>
          <Polygon
            points="20,4 33,12 33,28 20,36 7,28 7,12"
            fill="none"
            stroke={color}
            strokeWidth={3.4}
            strokeLinejoin="round"
          />
          <Circle cx={20} cy={20} r={5} fill={color} />
        </>
      ) : (
        <Path
          d="M 26 7 A 13.5 13.5 0 1 0 33 27.5 A 10.5 10.5 0 1 1 26 7 Z"
          fill={color}
          stroke={color}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
      )}
    </Svg>
  );
}

/**
 * Harmonic status banner + sequence progress dots mounted directly above the pad cluster.
 */
function HarmonicStatusStage({
  phase,
  sequence,
  showIndex,
  showLit,
  enteredCount,
  feedbackKind,
  failedAtStep,
  expectedPadId,
  pointsEarned,
  gradientPrefix,
  t,
}: {
  phase: ChimePhase;
  sequence: readonly ChimePadId[];
  showIndex: number;
  showLit: boolean;
  enteredCount: number;
  feedbackKind: RoundFeedbackKind | null;
  failedAtStep: number | null;
  expectedPadId: ChimePadId | null;
  pointsEarned?: number;
  gradientPrefix: string;
  t: BrioTheme;
}) {
  const bgGradId = `${gradientPrefix}-stage-bg`;
  const waveGradId = `${gradientPrefix}-stage-wave`;
  const expectedPad = expectedPadId !== null ? CHIME_PADS[expectedPadId] : null;
  const activeShowPad =
    phase === 'showing' && showLit ? CHIME_PADS[sequence[showIndex] ?? 0] : null;

  const borderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong'
        ? t.coral
        : phase === 'input'
          ? t.domains.memory.accent
          : '#8B5CF6';

  const lipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong'
        ? t.coralLip
        : phase === 'input'
          ? t.domains.memory.lip
          : '#5B21B6';

  return (
    <View
      testID={testId(GAME_ID, 'harmonic-stage')}
      style={[
        styles.stageFrame,
        {
          borderColor,
          borderBottomColor: lipColor,
          backgroundColor: t.dark ? '#170E29' : '#26143D',
        },
      ]}>
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 320 96"
        preserveAspectRatio="xMidYMid slice"
        style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={bgGradId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor={t.dark ? '#1F1136' : '#311850'} />
            <Stop offset="55%" stopColor={t.dark ? '#150C26' : '#221038'} />
            <Stop offset="100%" stopColor={t.dark ? '#0E071B' : '#180B29'} />
          </LinearGradient>
          <LinearGradient id={waveGradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor="#F43F5E" stopOpacity={0.28} />
            <Stop offset="50%" stopColor="#F59E0B" stopOpacity={0.32} />
            <Stop offset="100%" stopColor="#10B981" stopOpacity={0.28} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={320} height={96} fill={`url(#${bgGradId})`} />
        <Path
          d="M 0 64 Q 80 34 160 58 T 320 50 L 320 96 L 0 96 Z"
          fill={`url(#${waveGradId})`}
        />
      </Svg>

      {/* Top phase badge */}
      <View style={styles.stageHeaderRow}>
        {phase === 'showing' ? (
          <View
            testID={testId(GAME_ID, 'phase-showing')}
            style={[
              styles.phasePill,
              {
                backgroundColor: activeShowPad ? hexAlpha(activeShowPad.litBg, 0.28) : 'rgba(255,255,255,0.1)',
                borderColor: activeShowPad ? activeShowPad.ripple : 'rgba(255,255,255,0.22)',
              },
            ]}>
            <Eye size={14} color="#FFF7ED" strokeWidth={2.6} />
            <Text style={[styles.phasePillText, { fontFamily: BrioFonts.display }]}>
              WATCH {Math.min(showIndex + 1, sequence.length)}/{sequence.length}
            </Text>
          </View>
        ) : phase === 'input' ? (
          <View
            testID={testId(GAME_ID, 'phase-input')}
            style={[
              styles.phasePill,
              {
                backgroundColor: hexAlpha(t.domains.memory.accent, 0.28),
                borderColor: '#FBCFE8',
              },
            ]}>
            <Hand size={14} color="#FFF7ED" strokeWidth={2.6} />
            <Text style={[styles.phasePillText, { fontFamily: BrioFonts.display }]}>
              REPLAY {enteredCount}/{sequence.length}
            </Text>
          </View>
        ) : feedbackKind === 'correct' ? (
          <View
            testID={testId(GAME_ID, 'round-feedback')}
            style={[
              styles.phasePill,
              {
                backgroundColor: hexAlpha(t.mint, 0.28),
                borderColor: '#6EE7B7',
              },
            ]}>
            <Check size={14} color="#A7F3D0" strokeWidth={3} />
            <Text style={[styles.phasePillText, { fontFamily: BrioFonts.monoBold }]}>
              PERFECT +{pointsEarned ?? 0}
            </Text>
          </View>
        ) : (
          <View
            testID={testId(GAME_ID, 'round-feedback')}
            style={[
              styles.phasePill,
              {
                backgroundColor: hexAlpha(t.coral, 0.3),
                borderColor: '#FDA4AF',
              },
            ]}>
            <X size={14} color="#FECDD3" strokeWidth={3} />
            <Text style={[styles.phasePillText, { fontFamily: BrioFonts.display }]}>
              {expectedPad ? `EXPECTED #${expectedPad.numeral}` : 'MISSED'}
            </Text>
          </View>
        )}
      </View>

      {/* Progress dots showing sequence length and live step state */}
      <View
        style={styles.progressDotsRow}
        testID={testId(GAME_ID, 'progress-dots')}>
        {sequence.map((padId, idx) => {
          const pad = CHIME_PADS[padId];
          let dotBg = 'rgba(255, 255, 255, 0.16)';
          let dotBorder = 'rgba(255, 255, 255, 0.32)';
          let isCurrent = false;

          if (phase === 'showing') {
            if (idx < showIndex) {
              dotBg = 'rgba(253, 230, 138, 0.72)';
              dotBorder = '#FEF3C7';
            } else if (idx === showIndex) {
              isCurrent = true;
              dotBg = showLit ? pad.litBg : 'rgba(255, 255, 255, 0.08)';
              dotBorder = showLit ? '#FFFFFF' : 'rgba(255, 255, 255, 0.45)';
            }
          } else if (phase === 'input') {
            if (idx < enteredCount) {
              dotBg = '#34D399';
              dotBorder = '#ECFDF5';
            } else if (idx === enteredCount) {
              isCurrent = true;
              dotBg = 'rgba(253, 230, 138, 0.25)';
              dotBorder = '#FDE68A';
            }
          } else if (phase === 'feedback') {
            if (feedbackKind === 'correct') {
              dotBg = '#34D399';
              dotBorder = '#ECFDF5';
            } else if (failedAtStep !== null) {
              if (idx < failedAtStep) {
                dotBg = '#34D399';
                dotBorder = '#ECFDF5';
              } else if (idx === failedAtStep) {
                isCurrent = true;
                dotBg = '#FB7185';
                dotBorder = '#FFF1F2';
              }
            }
          }

          return (
            <View
              key={idx}
              testID={testId(GAME_ID, 'progress-dot', String(idx))}
              style={[
                styles.progressDot,
                isCurrent ? styles.progressDotActive : null,
                {
                  backgroundColor: dotBg,
                  borderColor: dotBorder,
                },
              ]}
            />
          );
        })}
      </View>
    </View>
  );
}

/**
 * Tactile Harmonic Jewel Chime Pad (`minHeight >= 84` in all layouts).
 */
function HarmonicChimePad({
  pad,
  isLit,
  isExpectedHint,
  isWrongHit,
  disabled,
  padCount,
  compact = false,
  reducedMotion,
  onPress,
  testID: padTestID,
  t,
}: {
  pad: ChimePadSpec;
  isLit: boolean;
  isExpectedHint: boolean;
  isWrongHit: boolean;
  disabled: boolean;
  padCount: ChimePadCount;
  compact?: boolean;
  reducedMotion: boolean;
  onPress: () => void;
  testID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const [rippleAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if ((!isLit && !isExpectedHint) || reducedMotion) {
      rippleAnim.setValue(0);
      return;
    }
    rippleAnim.setValue(0);
    const anim = Animated.timing(rippleAnim, {
      toValue: 1,
      duration: 300,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [isExpectedHint, isLit, reducedMotion, rippleAnim]);

  const highlighted = isLit || isExpectedHint;
  const faceBg = highlighted
    ? pad.litBg
    : isWrongHit
      ? t.coralSoft
      : t.dark
        ? pad.restBgDark
        : pad.restBg;
  const faceBorder = isWrongHit
    ? t.coral
    : isExpectedHint
      ? '#6EE7B7'
      : isLit
        ? pad.litBorder
        : pad.border;
  const faceLip = isWrongHit ? t.coralLip : isExpectedHint ? t.mintLip : pad.lip;
  const symbolColor = highlighted
    ? pad.litInk
    : isWrongHit
      ? t.coralText
      : t.dark
        ? pad.ripple
        : pad.ink;

  const padMinHeight = compact ? 84 : padCount === 6 ? 92 : 108;
  const glyphSize = compact ? 32 : padCount === 6 ? 34 : 42;

  const rippleScale = rippleAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.88, 1.04],
  });
  const rippleOpacity = rippleAnim.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [0.85, 0.55, 0],
  });

  return (
    <Pressable
      testID={padTestID}
      accessibilityRole="button"
      accessibilityLabel={`Pad ${pad.numeral}, ${pad.name}`}
      accessibilityState={{ disabled, selected: highlighted }}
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
        if (reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={onPress}
      style={[styles.padTouchWrap, { minHeight: padMinHeight }]}>
      <Animated.View
        style={[
          styles.padFace,
          {
            minHeight: padMinHeight,
            backgroundColor: faceBg,
            borderColor: faceBorder,
            borderBottomColor: faceLip,
            transform: [
              { translateY: pressY },
              { scale: highlighted && !reducedMotion ? 1.02 : 1 },
            ],
          },
        ]}>
        {/* Vivid ripple ring overlay when illuminated */}
        {highlighted ? (
          <Animated.View
            style={[
              styles.padRippleRing,
              {
                borderColor: isExpectedHint ? '#6EE7B7' : pad.ripple,
                opacity: reducedMotion ? 0.5 : rippleOpacity,
                transform: reducedMotion ? undefined : [{ scale: rippleScale }],
                pointerEvents: 'none',
              },
            ]}
          />
        ) : null}

        {/* Top-left high-contrast numeral badge (1..6) */}
        <View
          style={[
            styles.padNumeralBadge,
            {
              backgroundColor: highlighted ? 'rgba(15, 23, 42, 0.32)' : pad.badgeBg,
              borderColor: highlighted ? 'rgba(255, 255, 255, 0.6)' : 'transparent',
            },
          ]}>
          <Text style={[styles.padNumeralText, { fontFamily: BrioFonts.monoBold }]}>
            {pad.numeral}
          </Text>
        </View>

        {/* Top-right expected/wrong feedback marker when applicable */}
        {isExpectedHint ? (
          <View
            testID={testId(GAME_ID, 'expected-pad-hint', String(pad.id))}
            style={[styles.padFeedbackBadge, { backgroundColor: t.mint }]}>
            <Check size={13} color="#FFFFFF" strokeWidth={3} />
          </View>
        ) : isWrongHit ? (
          <View style={[styles.padFeedbackBadge, { backgroundColor: t.coral }]}>
            <X size={13} color="#FFFFFF" strokeWidth={3} />
          </View>
        ) : null}

        {/* Centered distinct SVG emblem */}
        <ChimePadGlyph shape={pad.shape} color={symbolColor} size={glyphSize} />
      </Animated.View>
    </Pressable>
  );
}

/**
 * Symmetric 2x2 (4 pads) or 3x2 (6 pads) tactile pad cluster.
 */
function ChimePadCluster({
  padCount,
  litPadId,
  expectedPadId,
  wrongPadId,
  disabled,
  compact = false,
  reducedMotion,
  onPressPad,
  testIdPrefix,
  t,
}: {
  padCount: ChimePadCount;
  litPadId: ChimePadId | null;
  expectedPadId: ChimePadId | null;
  wrongPadId: ChimePadId | null;
  disabled: boolean;
  compact?: boolean;
  reducedMotion: boolean;
  onPressPad: (padId: ChimePadId) => void;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const pads = padsForCount(padCount);
  const cols = padCount === 6 ? 3 : 2;
  const rows: ChimePadSpec[][] = [];
  for (let i = 0; i < pads.length; i += cols) {
    rows.push(pads.slice(i, i + cols));
  }

  return (
    <View
      style={[styles.padCluster, compact ? styles.padClusterCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      {rows.map((row, rowIdx) => (
        <View key={rowIdx} style={[styles.padRow, compact ? styles.padRowCompact : null]}>
          {row.map((pad) => (
            <HarmonicChimePad
              key={pad.id}
              pad={pad}
              isLit={litPadId === pad.id}
              isExpectedHint={expectedPadId === pad.id}
              isWrongHit={wrongPadId === pad.id}
              disabled={disabled}
              padCount={padCount}
              compact={compact}
              reducedMotion={reducedMotion}
              onPress={() => onPressPad(pad.id)}
              testID={testId(GAME_ID, testIdPrefix, String(pad.id))}
              t={t}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

/**
 * Interactive guided practice mounted inside `<TutorialFrame>`:
 * Replays the 3-note chord `[0, 2, 0]` (Rose Circle -> Jade Diamond -> Rose Circle)
 * including a repeat, with an optional rhythm demo replay button.
 */
function ChimeSequenceTutorial({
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
  const [entered, setEntered] = useState<readonly ChimePadId[]>([]);
  const [result, setResult] = useState<'correct' | 'wrong' | null>(null);
  const [demoState, setDemoState] = useState<{
    readonly active: boolean;
    readonly index: number;
    readonly lit: boolean;
  }>({ active: false, index: 0, lit: false });
  const [tapFlash, setTapFlash] = useState<{
    readonly padId: ChimePadId | null;
    readonly seq: number;
  }>({ padId: null, seq: 0 });

  useGameTimeout(
    demoState.active,
    () => {
      setDemoState((prev) => {
        if (!prev.active) return prev;
        if (prev.lit) {
          if (prev.index >= TUTORIAL_SEQUENCE.length - 1) {
            return { active: false, index: 0, lit: false };
          }
          return { ...prev, lit: false };
        }
        return { active: true, index: prev.index + 1, lit: true };
      });
    },
    demoState.lit ? TUTORIAL_DEMO_PULSE_MS : TUTORIAL_DEMO_GAP_MS,
    `tutorial-demo-${demoState.index}-${demoState.lit ? 'lit' : 'gap'}`,
  );

  useGameTimeout(
    tapFlash.padId !== null,
    () => {
      setTapFlash((prev) => ({ ...prev, padId: null }));
    },
    TAP_FLASH_MS,
    `tutorial-tap-${tapFlash.seq}`,
  );

  const handleWatchDemo = useCallback(() => {
    setDemoState({ active: true, index: 0, lit: true });
    liveAudioHaptics.feedback('tap');
  }, []);

  const handlePressPad = useCallback(
    (padId: ChimePadId) => {
      if (result === 'correct') return;
      setDemoState({ active: false, index: 0, lit: false });
      setTapFlash((prev) => ({ padId, seq: prev.seq + 1 }));

      const base = result === 'wrong' ? [] : entered;
      const expected = TUTORIAL_SEQUENCE[base.length];
      if (padId !== expected) {
        setEntered([]);
        setResult('wrong');
        liveAudioHaptics.feedback('wrong');
        return;
      }

      const next = [...base, padId];
      setEntered(next);
      if (next.length < TUTORIAL_SEQUENCE.length) {
        setResult(null);
        liveAudioHaptics.feedback('tap');
        return;
      }
      setResult('correct');
      liveAudioHaptics.feedback('correct');
    },
    [entered, result],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (result === 'correct') {
      return {
        status: 'correct',
        message: 'Harmonic match! Watch for repeats separated by a quick beat.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    if (result === 'wrong') {
      return {
        status: 'wrong',
        message: 'Replay the 3-note chord in order: 1 (Rose), 3 (Jade), then 1 (Rose).',
      };
    }
    return null;
  }, [onComplete, result]);

  const litPadId = demoState.active && demoState.lit
    ? (TUTORIAL_SEQUENCE[demoState.index] ?? null)
    : tapFlash.padId;

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        Replay the 3-note chord — repeats included!
      </Text>

      {/* Visual 3-note sequence ribbon for [0, 2, 0] */}
      <View
        style={styles.tutorialRibbonRow}
        testID={testId(GAME_ID, 'tutorial-sequence')}>
        {TUTORIAL_SEQUENCE.map((padId, idx) => {
          const pad = CHIME_PADS[padId];
          const matched = idx < entered.length;
          const isDemoStep = demoState.active && demoState.lit && demoState.index === idx;
          const isNextStep = !demoState.active && result !== 'correct' && idx === entered.length;

          return (
            <View
              key={idx}
              testID={testId(GAME_ID, 'tutorial-step', String(idx))}
              style={[
                styles.tutorialChordChip,
                {
                  backgroundColor: matched
                    ? t.mintSoft
                    : isDemoStep
                      ? pad.litBg
                      : t.dark
                        ? pad.restBgDark
                        : pad.restBg,
                  borderColor: matched
                    ? t.mint
                    : isNextStep || isDemoStep
                      ? pad.border
                      : t.border,
                  borderWidth: isNextStep || isDemoStep || matched ? 2 : 1.5,
                },
              ]}>
              <Text
                style={[
                  styles.tutorialChordNum,
                  {
                    color: matched
                      ? t.mintText
                      : isDemoStep
                        ? '#FFFFFF'
                        : t.dark
                          ? pad.ripple
                          : pad.ink,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {pad.numeral}
              </Text>
              <Text
                style={[
                  styles.tutorialChordName,
                  {
                    color: matched
                      ? t.mintText
                      : isDemoStep
                        ? '#FFFFFF'
                        : t.dark
                          ? pad.ripple
                          : pad.ink,
                    fontFamily: BrioFonts.display,
                  },
                ]}>
                {pad.shortName}
              </Text>
            </View>
          );
        })}
      </View>

      {/* Optional rhythm demo button */}
      <Pressable
        testID={testId(GAME_ID, 'tutorial-replay')}
        accessibilityRole="button"
        accessibilityLabel="Watch 3-note chord demo"
        onPress={handleWatchDemo}
        style={[
          styles.tutorialDemoButton,
          {
            minHeight: MIN_TOUCH_TARGET,
            backgroundColor: t.surfaceAlt,
            borderColor: t.border,
          },
        ]}>
        <Play size={15} color={t.domains.memory.accent} strokeWidth={2.6} />
        <Text
          style={[
            styles.tutorialDemoLabel,
            { color: t.ink, fontFamily: BrioFonts.display },
          ]}>
          Watch Demo
        </Text>
      </Pressable>

      <ChimePadCluster
        padCount={4}
        litPadId={litPadId}
        expectedPadId={null}
        wrongPadId={null}
        disabled={result === 'correct'}
        compact
        reducedMotion={reducedMotion}
        onPressPad={handlePressPad}
        testIdPrefix="tutorial-pad"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function ChimeSequenceScreen(props: ChimeSequenceScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    chimeSequenceReducer,
    undefined,
    createInitialChimeSequenceState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof chimeSequenceReducer>[1]) => {
    const current = stateRef.current;
    const next = chimeSequenceReducer(current, action);
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'showing' ||
          current.phase === 'input' ||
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

  const [tapFlash, setTapFlash] = useState<{
    readonly padId: ChimePadId | null;
    readonly seq: number;
  }>({ padId: null, seq: 0 });
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: ChimeRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession =
    state.phase === 'showing' || state.phase === 'input' || state.phase === 'feedback';

  // Brief horizontal shake on wrong pad tap.
  useEffect(() => {
    if (
      state.phase !== 'feedback' ||
      state.lastFeedback?.kind !== 'wrong' ||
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
        duration: 55,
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

  // Pause-safe rhythmic pulse & inter-pulse gap cadence during `phase === 'showing'`.
  const pulseDelayMs = currentRound
    ? state.showLit
      ? currentRound.pulseMs
      : currentRound.gapMs
    : 200;

  useGameTimeout(
    state.phase === 'showing' && !state.paused && currentRound !== null,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'showing' || current.paused) return;
      if (session.status() !== 'active') return;
      applyAction({ type: 'pulse-step', nowMs: clock.now() });
    },
    pulseDelayMs,
    `show-${state.roundIndex}-${state.showIndex}-${state.showLit ? 'lit' : 'gap'}`,
  );

  // Clear local tap ripple highlight after a brief beat.
  useGameTimeout(
    tapFlash.padId !== null && !state.paused,
    () => {
      setTapFlash((prev) => ({ ...prev, padId: null }));
    },
    TAP_FLASH_MS,
    `tap-${tapFlash.seq}`,
  );

  // Pause-safe feedback beat before advancing to the next chord or results.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'correct' ? CORRECT_FEEDBACK_MS : WRONG_FEEDBACK_MS;

  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'advance-round', nowMs: clock.now() });
      if (next?.phase === 'results') {
        liveAudioHaptics.feedback('success');
      }
    },
    feedbackDurationMs,
    `feedback-${state.roundIndex}`,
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
          padCount: state.config.padCount,
          startLength: state.config.startLength,
          maxLength: state.config.maxLength,
          pulseMs: state.config.pulseMs,
          gapMs: state.config.gapMs,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          perfectRounds: state.stats.perfectRounds,
          missedRounds: state.stats.missedRounds,
          accuracy: finalSummary.accuracy,
          stepAccuracy: finalSummary.stepAccuracy,
          maxChainCleared: state.stats.maxChainCleared,
          bestStreak: state.stats.bestStreak,
          meanRecallMs: finalSummary.meanRecallMs,
          adaptiveSettledLevel:
            state.difficulty === 'adaptive' ? state.adaptiveLevel : null,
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
    setTapFlash((prev) => ({ ...prev, padId: null }));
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

  const handlePressPad = useCallback(
    (padId: ChimePadId) => {
      const current = stateRef.current;
      if (current.phase !== 'input' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'press-pad', padId, nowMs: clock.now() });
      if (next === null) return;
      if (next.phase === 'feedback') {
        setTapFlash((prev) => ({ ...prev, padId: null }));
        liveAudioHaptics.feedback(next.lastFeedback?.kind === 'correct' ? 'correct' : 'wrong');
      } else {
        setTapFlash((prev) => ({ padId, seq: prev.seq + 1 }));
        liveAudioHaptics.feedback('tap');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard numeric shortcut support (1-6 map to pads 0-5).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'input' || state.paused || currentRound === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key >= '1' && event.key <= '6') {
        const idx = Number(event.key) - 1;
        if (idx >= 0 && idx < currentRound.padCount) {
          event.preventDefault();
          handlePressPad(idx as ChimePadId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentRound, handlePressPad, state.paused, state.phase]);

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

  const activeShowPadId: ChimePadId | null =
    currentRound !== null && state.phase === 'showing' && state.showLit
      ? (currentRound.sequence[state.showIndex] ?? null)
      : null;

  const litPadId: ChimePadId | null =
    state.phase === 'showing'
      ? activeShowPadId
      : state.phase === 'input'
        ? tapFlash.padId
        : null;

  const expectedPadId: ChimePadId | null =
    state.phase === 'feedback' && state.lastFeedback?.kind === 'wrong'
      ? state.lastFeedback.expectedPadId
      : null;

  const wrongPadId: ChimePadId | null =
    state.phase === 'feedback' && state.lastFeedback?.kind === 'wrong'
      ? state.lastFeedback.wrongPadId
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
        <ChimeSequenceTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Chord badge */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'streak-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: state.stats.streak >= 2 ? t.amberSoft : t.surfaceAlt,
                  borderColor:
                    state.stats.streak >= 2 ? hexAlpha(t.amber, 0.55) : t.border,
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
                    color: state.stats.streak >= 2 ? t.amberText : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.stats.streak}
              </Text>
            </View>

            <View
              testID={testId(GAME_ID, 'chord-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: t.domains.memory.soft,
                  borderColor: t.domains.memory.softBorder,
                },
              ]}>
              <Music size={14} color={t.domains.memory.softText} strokeWidth={2.5} />
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color: t.domains.memory.softText,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {currentRound.padCount} PADS · {currentRound.sequenceLength} NOTES
              </Text>
            </View>
          </View>

          {/* Harmonic Status Bar + Progress Dots */}
          <Animated.View style={{ transform: [{ translateX: shakeX }] }}>
            <HarmonicStatusStage
              phase={state.phase}
              sequence={currentRound.sequence}
              showIndex={state.showIndex}
              showLit={state.showLit}
              enteredCount={state.enteredSequence.length}
              feedbackKind={state.lastFeedback?.kind ?? null}
              failedAtStep={state.lastFeedback?.failedAtStep ?? null}
              expectedPadId={expectedPadId}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-chime"
              t={t}
            />
          </Animated.View>

          {/* Symmetric 2x2 or 3x2 Harmonic Jewel Pad Cluster */}
          <ChimePadCluster
            padCount={currentRound.padCount}
            litPadId={litPadId}
            expectedPadId={expectedPadId}
            wrongPadId={wrongPadId}
            disabled={state.phase !== 'input' || state.paused}
            reducedMotion={reducedMotion}
            onPressPad={handlePressPad}
            testIdPrefix="pad"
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
            label="Perfect rounds"
            value={`${Math.round(summary.accuracy * 100)}% (${state.stats.perfectRounds}/${state.stats.roundsPlayed})`}
            testID={testId(GAME_ID, 'result-perfect-rounds')}
          />
          <StatRow
            label="Max chain"
            value={
              state.stats.maxChainCleared > 0
                ? `${state.stats.maxChainCleared} notes`
                : '—'
            }
            testID={testId(GAME_ID, 'result-max-chain')}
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
  stageFrame: {
    width: '100%',
    minHeight: 88,
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 4,
    paddingHorizontal: 14,
    paddingVertical: 12,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  stageHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  phasePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.4,
  },
  phasePillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.7,
    fontVariant: ['tabular-nums'],
  },
  progressDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 9,
  },
  progressDot: {
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 1.6,
  },
  progressDotActive: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
  },
  padCluster: {
    gap: 12,
  },
  padClusterCompact: {
    gap: 9,
  },
  padRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'center',
    gap: 12,
  },
  padRowCompact: {
    gap: 9,
  },
  padTouchWrap: {
    flex: 1,
  },
  padFace: {
    width: '100%',
    flex: 1,
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  padRippleRing: {
    position: 'absolute',
    top: 4,
    right: 4,
    bottom: 4,
    left: 4,
    borderRadius: 15,
    borderWidth: 3,
  },
  padNumeralBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    minWidth: 24,
    height: 24,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  padNumeralText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  padFeedbackBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tutorialPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
  tutorialRibbonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  tutorialChordChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 12,
  },
  tutorialChordNum: {
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  tutorialChordName: {
    fontSize: 13,
    fontWeight: '700',
  },
  tutorialDemoButton: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  tutorialDemoLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
});
