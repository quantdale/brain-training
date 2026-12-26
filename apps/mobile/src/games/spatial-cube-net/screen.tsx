/**
 * Origami Box (`spatial-cube-net`) — 3D Cube-Net Mental Folding screen.
 *
 * Inspired by Monument Valley's Escher Citadel paper architecture:
 *  - Renders all 11 mathematically valid cube hexomino nets inside a framed
 *    cut-paper blueprint card with subtle dashed fold hinges.
 *  - One anchor face bears the glowing golden star (`★`); the other 5 faces are
 *    labeled `A`–`E` with distinct subtle paper tints.
 *  - Players can tap either directly on a net face (`minHeight >= 44`) OR on the
 *    sculpted 3D `A`–`E` tactile buttons below (`minHeight: 50`) to select the
 *    unique face that lands opposite `★` when folded into a closed cube.
 *  - Post-answer feedback illuminates the exact opposite face in emerald and
 *    surfaces the fold pair and fold distance (`★ ↔ C · 2 folds`) to build real
 *    3D spatial intuition.
 */
import { Check, Flame, Sparkles, Timer, X } from 'lucide-react-native';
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
import Svg, { Line, Path, Rect } from 'react-native-svg';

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
  FACE_CHOICES,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  buildCubeNetRound,
  computeSessionSummary,
  createInitialOrigamiBoxState,
  meanOf,
  origamiBoxReducer,
  type CubeNetRound,
  type FaceChoice,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 440;
const MISS_FEEDBACK_MS = 820;
const TILE_GAP = 4;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface OrigamiBoxScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

interface FaceTintPalette {
  readonly bg: string;
  readonly border: string;
  readonly lip: string;
  readonly ink: string;
}

/**
 * Distinct subtle Escher Citadel cut-paper tints for faces A–E.
 * High WCAG AA contrast in both Daylight and Starlight themes.
 */
function faceTintFor(choice: FaceChoice, dark: boolean): FaceTintPalette {
  if (dark) {
    switch (choice) {
      case 'A':
        return { bg: '#21305E', border: '#5D7BE0', lip: '#121B3A', ink: '#E6EEFF' };
      case 'B':
        return { bg: '#3E2542', border: '#C778A3', lip: '#241428', ink: '#FCE9F3' };
      case 'C':
        return { bg: '#173A47', border: '#4FB4C9', lip: '#0D232B', ink: '#E1FAFF' };
      case 'D':
        return { bg: '#2D2757', border: '#8E82EB', lip: '#191536', ink: '#EFEBFF' };
      case 'E':
        return { bg: '#3E3122', border: '#D4A15A', lip: '#241B11', ink: '#FFF2DE' };
    }
  }
  switch (choice) {
    case 'A':
      return { bg: '#ECF1FF', border: '#8DA4E8', lip: '#657EC9', ink: '#1D2F66' };
    case 'B':
      return { bg: '#FCEEF2', border: '#E09BB1', lip: '#BD738B', ink: '#6B2139' };
    case 'C':
      return { bg: '#E7F7FA', border: '#7BC3D1', lip: '#4E9AA8', ink: '#104954' };
    case 'D':
      return { bg: '#F2EEFD', border: '#B29CE6', lip: '#8870C4', ink: '#3B256B' };
    case 'E':
      return { bg: '#FBF3E4', border: '#DFB674', lip: '#B88D48', ink: '#5C3C0E' };
  }
}

type ChoiceFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint';

function resolveFaceVisual(
  choice: FaceChoice,
  tone: ChoiceFeedbackTone,
  t: BrioTheme,
): FaceTintPalette {
  if (tone === 'correct') {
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
  if (tone === 'hint') {
    return {
      bg: t.mint,
      border: '#D1FAE5',
      lip: t.mintLip,
      ink: t.mintOn,
    };
  }
  return faceTintFor(choice, t.dark);
}

/**
 * Interactive Escher Citadel cut-paper cube-net stage.
 * Displays the unfolded 6-face net with fold creases, glowing golden star face,
 * and directly tappable A–E tiles (every tile >= 44 dp).
 */
function CubeNetStage({
  round,
  onSelectChoice,
  disabled,
  chosenChoice,
  feedbackKind,
  pointsEarned,
  compact = false,
  testIdPrefix,
  t,
}: {
  readonly round: CubeNetRound;
  readonly onSelectChoice: (choice: FaceChoice) => void;
  readonly disabled: boolean;
  readonly chosenChoice: FaceChoice | null;
  readonly feedbackKind: RoundFeedbackKind | null;
  readonly pointsEarned?: number;
  readonly compact?: boolean;
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const maxDim = Math.max(round.cols, round.rows);
  // Guarantee every interactive tile meets the 44 dp touch-target floor while fitting 5×2 / 2×5 nets.
  const cellSize = compact ? 46 : maxDim >= 5 ? 44 : 52;
  const step = cellSize + TILE_GAP;
  const netWidth = round.cols * cellSize + Math.max(0, round.cols - 1) * TILE_GAP;
  const netHeight = round.rows * cellSize + Math.max(0, round.rows - 1) * TILE_GAP;

  const blueprintBg = t.dark ? '#111A3B' : '#F8F1E5';
  const blueprintGrid = t.dark ? 'rgba(148, 178, 255, 0.12)' : 'rgba(65, 86, 155, 0.10)';
  const blueprintCorner = t.dark ? 'rgba(255, 212, 121, 0.48)' : 'rgba(164, 114, 52, 0.45)';
  const hingeColor = t.dark ? 'rgba(255, 226, 168, 0.55)' : 'rgba(130, 96, 56, 0.55)';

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
          ? '#090E24'
          : '#BA9D77';

  const toneFor = (choice: FaceChoice): ChoiceFeedbackTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return choice === round.expectedChoice ? 'correct' : 'idle';
    }
    if (choice === chosenChoice) return 'wrong';
    if (choice === round.expectedChoice) return 'hint';
    return 'idle';
  };

  const starBg = t.dark ? '#E09F1F' : '#F5B82E';
  const starBorder = t.dark ? '#FFE399' : '#B57407';
  const starLip = t.dark ? '#8F5E06' : '#B57407';
  const starInk = '#2B1800';

  const foldWord = round.foldDistance === 1 ? 'fold' : 'folds';

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-blueprint' : 'blueprint-frame')}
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
      {/* Architectural Escher Citadel blueprint grid backdrop */}
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg width="100%" height="100%" viewBox="0 0 300 260" preserveAspectRatio="none">
          <Rect x={0} y={0} width={300} height={260} fill={blueprintBg} />
          {/* Fine drafting grid */}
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

      {/* Top prompt chip */}
      <View style={[styles.promptChipRow, { pointerEvents: 'none' }]}>
        <View
          style={[
            styles.promptChip,
            {
              backgroundColor: t.dark ? 'rgba(26, 37, 82, 0.88)' : 'rgba(255, 250, 240, 0.92)',
              borderColor: t.dark ? 'rgba(255, 212, 121, 0.32)' : '#DFC7A2',
            },
          ]}>
          <Sparkles size={13} color={t.amber} strokeWidth={2.5} />
          <Text
            style={[
              styles.promptChipText,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            OPPOSITE ★
          </Text>
        </View>
      </View>

      {/* Centered unfolded 6-face cube net */}
      <View style={styles.netCenterStage}>
        <View style={{ width: netWidth, height: netHeight, position: 'relative' }}>
          {/* Dashed fold-crease hinges connecting adjacent faces */}
          <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
            <Svg width={netWidth} height={netHeight}>
              {round.hingeEdges.map(([aIdx, bIdx]) => {
                const a = round.faces[aIdx];
                const b = round.faces[bIdx];
                if (!a || !b) return null;
                const horizontal = a.row === b.row;
                if (horizontal) {
                  const leftCol = Math.min(a.col, b.col);
                  const x = leftCol * step + cellSize + TILE_GAP / 2;
                  const y1 = a.row * step + 7;
                  const y2 = a.row * step + cellSize - 7;
                  return (
                    <Line
                      key={`h-${aIdx}-${bIdx}`}
                      x1={x}
                      y1={y1}
                      x2={x}
                      y2={y2}
                      stroke={hingeColor}
                      strokeWidth={2}
                      strokeDasharray="4 3"
                      strokeLinecap="round"
                    />
                  );
                }
                const topRow = Math.min(a.row, b.row);
                const y = topRow * step + cellSize + TILE_GAP / 2;
                const x1 = a.col * step + 7;
                const x2 = a.col * step + cellSize - 7;
                return (
                  <Line
                    key={`v-${aIdx}-${bIdx}`}
                    x1={x1}
                    y1={y}
                    x2={x2}
                    y2={y}
                    stroke={hingeColor}
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    strokeLinecap="round"
                  />
                );
              })}
            </Svg>
          </View>

          {/* 6 Cube Net Faces */}
          {round.faces.map((face) => {
            const left = face.col * step;
            const top = face.row * step;

            if (face.isTarget || face.label === null) {
              return (
                <View
                  key={`face-${face.index}`}
                  testID={testId(GAME_ID, testIdPrefix, 'star-face')}
                  accessible
                  accessibilityLabel="Golden star anchor face"
                  style={[
                    styles.netTileBase,
                    {
                      left,
                      top,
                      width: cellSize,
                      height: cellSize,
                      backgroundColor: starBg,
                      borderColor: starBorder,
                      borderBottomColor: starLip,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.starGlyph,
                      {
                        color: starInk,
                        fontSize: cellSize <= 44 ? 22 : 25,
                      },
                    ]}>
                    ★
                  </Text>
                </View>
              );
            }

            const choice = face.label;
            const tone = toneFor(choice);
            const visual = resolveFaceVisual(choice, tone, t);

            return (
              <Pressable
                key={`face-${face.index}`}
                testID={testId(GAME_ID, testIdPrefix, 'net-face', choice)}
                accessibilityRole="button"
                accessibilityLabel={`Net face ${choice}`}
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => onSelectChoice(choice)}
                style={[
                  styles.netTileBase,
                  {
                    left,
                    top,
                    width: cellSize,
                    height: cellSize,
                    minHeight: MIN_TOUCH_TARGET,
                    backgroundColor: visual.bg,
                    borderColor: visual.border,
                    borderBottomColor: visual.lip,
                  },
                ]}>
                <Text
                  style={[
                    styles.netFaceLabel,
                    {
                      color: visual.ink,
                      fontFamily: BrioFonts.display,
                      fontSize: cellSize <= 44 ? 17 : 20,
                    },
                  ]}>
                  {choice}
                </Text>
                {tone === 'correct' || tone === 'hint' ? (
                  <View
                    style={[
                      styles.oppositeBadgeDot,
                      { backgroundColor: '#FFFFFF', pointerEvents: 'none' },
                    ]}>
                    <Check size={9} color={t.mint} strokeWidth={3.5} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Post-answer feedback pill showing opposite pair & fold distance */}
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
                ? `+${pointsEarned ?? 0} · ★↔${round.expectedChoice} (${round.foldDistance} ${foldWord})`
                : feedbackKind === 'timeout'
                  ? `TIME'S UP · ★↔${round.expectedChoice}`
                  : `★↔${round.expectedChoice} (${round.foldDistance} ${foldWord})`}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Single tactile 3D choice button (`A`–`E`, `minHeight: 50`, `borderBottomWidth: 4`).
 */
function ChoiceKeycap({
  choice,
  onPress,
  disabled,
  tone,
  reducedMotion,
  testID: buttonTestID,
  t,
}: {
  readonly choice: FaceChoice;
  readonly onPress: (choice: FaceChoice) => void;
  readonly disabled: boolean;
  readonly tone: ChoiceFeedbackTone;
  readonly reducedMotion: boolean;
  readonly testID: string;
  readonly t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const visual = useMemo(() => resolveFaceVisual(choice, tone, t), [choice, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Face ${choice}`}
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
        onPress(choice);
      }}
      style={styles.choicePressableWrap}>
      <Animated.View
        style={[
          styles.choiceKeycapFace,
          {
            backgroundColor: visual.bg,
            borderColor: visual.border,
            borderBottomColor: visual.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <Text
          style={[
            styles.choiceKeycapText,
            { color: visual.ink, fontFamily: BrioFonts.display },
          ]}>
          {choice}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * 5-button tactile answer row (`A`, `B`, `C`, `D`, `E`) with `minHeight: 50`.
 */
function FaceChoiceBar({
  onSelectChoice,
  disabled,
  chosenChoice,
  expectedChoice,
  feedbackKind,
  reducedMotion,
  testIdPrefix,
  t,
}: {
  readonly onSelectChoice: (choice: FaceChoice) => void;
  readonly disabled: boolean;
  readonly chosenChoice: FaceChoice | null;
  readonly expectedChoice: FaceChoice | null;
  readonly feedbackKind: RoundFeedbackKind | null;
  readonly reducedMotion: boolean;
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const toneFor = (choice: FaceChoice): ChoiceFeedbackTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return choice === expectedChoice ? 'correct' : 'idle';
    }
    if (choice === chosenChoice) return 'wrong';
    if (choice === expectedChoice) return 'hint';
    return 'idle';
  };

  return (
    <View style={styles.choiceRow} testID={testId(GAME_ID, testIdPrefix, 'choices')}>
      {FACE_CHOICES.map((choice) => (
        <ChoiceKeycap
          key={choice}
          choice={choice}
          onPress={onSelectChoice}
          disabled={disabled}
          tone={toneFor(choice)}
          reducedMotion={reducedMotion}
          testID={testId(GAME_ID, testIdPrefix, 'choice', choice)}
          t={t}
        />
      ))}
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`.
 * - Step 0: Classic vertical cross net with `★` at center `(1,1)` -> opposite is `E` at bottom `(1,3)`.
 * - Step 1: Classic vertical cross net with `★` at left wing `(0,1)` -> opposite is `C` at right wing `(2,1)`.
 */
function OrigamiBoxTutorial({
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
    readonly choice: FaceChoice;
    readonly correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      const round = buildCubeNetRound({
        index: 0,
        templateId: 'net-141-cross',
        rotation: 0,
        mirrored: false,
        targetIndex: 2, // Center (1,1) -> opposite is (1,3) = 'E'
        timeLimitMs: 14000,
      });
      return {
        round,
        prompt: 'Fold the cross into a box. Tap the face that lands opposite ★.',
      };
    }
    const round = buildCubeNetRound({
      index: 1,
      templateId: 'net-141-cross',
      rotation: 0,
      mirrored: false,
      targetIndex: 1, // Left wing (0,1) -> opposite is (2,1) = 'C'
      timeLimitMs: 14000,
    });
    return {
      round,
      prompt: 'Now ★ is on a side wing. Which face folds directly across from it?',
    };
  }, [step]);

  const handleSelect = useCallback(
    (choice: FaceChoice) => {
      if (attempt?.correct) return;
      const correct = choice === demo.round.expectedChoice;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ choice, correct });
    },
    [attempt?.correct, demo.round.expectedChoice],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: `Face ${demo.round.expectedChoice} folds 2 steps away from ★ to form the exact opposite side!`,
          actionLabel: 'Try Side Wing',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: `Follow the vertical spine two squares down from ★ — tap ${demo.round.expectedChoice}.`,
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: `Spot on! Side wings fold straight up to face each other across the center.`,
        actionLabel: 'Start Folding',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: `Both side wings fold upward toward each other — tap ${demo.round.expectedChoice} across the center.`,
    };
  }, [attempt, demo.round.expectedChoice, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialStepPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <CubeNetStage
        round={demo.round}
        onSelectChoice={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenChoice={attempt?.choice ?? null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={120}
        compact
        testIdPrefix="tutorial"
        t={t}
      />

      <FaceChoiceBar
        onSelectChoice={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenChoice={attempt?.choice ?? null}
        expectedChoice={attempt ? demo.round.expectedChoice : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        reducedMotion={reducedMotion}
        testIdPrefix="tutorial"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function OrigamiBoxScreen(props: OrigamiBoxScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    origamiBoxReducer,
    undefined,
    createInitialOrigamiBoxState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof origamiBoxReducer>[1]) => {
    const current = stateRef.current;
    const next = origamiBoxReducer(current, action);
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

  const currentRound: CubeNetRound | null = state.rounds[state.roundIndex] ?? null;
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

  // Pause-safe feedback beat before advancing to the next cube net.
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
          allowMirror: state.config.allowMirror,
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
          simpleCorrect: state.stats.simpleCorrect,
          simpleTotal: state.stats.simpleTotal,
          mediumCorrect: state.stats.mediumCorrect,
          mediumTotal: state.stats.mediumTotal,
          complexCorrect: state.stats.complexCorrect,
          complexTotal: state.stats.complexTotal,
          hardNetAccuracy: finalSummary.hardNetAccuracy,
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

  const handleChoice = useCallback(
    (choice: FaceChoice) => {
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

  // Web keyboard shortcuts (`A`–`E` or `1`–`5`) for desktop accessibility.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const upper = event.key.toUpperCase();
      let choice: FaceChoice | null = null;
      if (upper === 'A' || event.key === '1') choice = 'A';
      else if (upper === 'B' || event.key === '2') choice = 'B';
      else if (upper === 'C' || event.key === '3') choice = 'C';
      else if (upper === 'D' || event.key === '4') choice = 'D';
      else if (upper === 'E' || event.key === '5') choice = 'E';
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
        <OrigamiBoxTutorial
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

          {/* Escher Citadel Cut-Paper Cube-Net Blueprint Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <CubeNetStage
              round={currentRound}
              onSelectChoice={handleChoice}
              disabled={state.phase !== 'playing' || state.paused}
              chosenChoice={state.lastFeedback?.chosenChoice ?? null}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              testIdPrefix="play"
              t={t}
            />
          </Animated.View>

          {/* 5 Sculpted A–E Tactile Choice Buttons */}
          <FaceChoiceBar
            onSelectChoice={handleChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenChoice={state.lastFeedback?.chosenChoice ?? null}
            expectedChoice={state.lastFeedback?.expectedChoice ?? null}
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
          {summary.hardNetAccuracy !== null ? (
            <StatRow
              label="Complex nets"
              value={`${Math.round(summary.hardNetAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-complex-accuracy')}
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
    minHeight: 286,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
    paddingVertical: 14,
    paddingHorizontal: 12,
    justifyContent: 'space-between',
  },
  blueprintFrameCompact: {
    minHeight: 248,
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
  netCenterStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  netTileBase: {
    position: 'absolute',
    borderRadius: 11,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starGlyph: {
    fontWeight: '800',
    lineHeight: 28,
    textAlign: 'center',
  },
  netFaceLabel: {
    fontWeight: '800',
    textAlign: 'center',
  },
  oppositeBadgeDot: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 15,
    height: 15,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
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
  choiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 2,
  },
  choicePressableWrap: {
    flex: 1,
    minHeight: 50,
  },
  choiceKeycapFace: {
    width: '100%',
    minHeight: 50,
    borderRadius: 15,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceKeycapText: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
