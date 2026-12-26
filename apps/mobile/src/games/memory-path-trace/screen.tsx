/**
 * Lantern Maze (`memory-path-trace`) — Hidden-Hazard Spatial Navigation Memory screen.
 *
 * Stone garden courtyard grid (`4×4` or `5×5`):
 *  - Brief illuminated study window showing crimson-thorn briar hazards with a
 *    countdown bar and "Ready Now" skip control.
 *  - Hazards vanish during navigation; player taps orthogonally adjacent tiles
 *    to step from the glowing Lantern Start to the Shrine Gate along safe tiles.
 *  - Safe steps light a warm golden lantern breadcrumb trail; hidden briars flash
 *    crimson, reveal themselves, and allow 1 recovery mistake before round fail.
 */
import { Eye, Flame, Footprints, Heart, Sparkles, Timer, Zap } from 'lucide-react-native';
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
import Svg, { Circle, Line, Path, Polygon, Rect } from 'react-native-svg';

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
  ROUND_FEEDBACK_MS,
  SCORING_VERSION,
  computeSessionSummary,
  coordKey,
  coordsEqual,
  createInitialLanternMazeState,
  isOrthogonallyAdjacent,
  lanternMazeReducer,
  type GridCoord,
  type MazeRound,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface LanternMazeScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/** Warm glowing garden lantern representing the player's current position / Start. */
function LanternGlyphSvg({ color, glow, size }: { color: string; glow: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 36 36">
      <Circle cx={18} cy={19} r={12} fill={glow} opacity={0.34} />
      <Rect x={14.2} y={5.5} width={7.6} height={2.8} rx={1.4} fill={color} />
      <Path
        d="M 12.2 10.2 C 10.6 13.8 10.6 22.8 12.8 26.6 L 23.2 26.6 C 25.4 22.8 25.4 13.8 23.8 10.2 Z"
        fill={color}
      />
      <Path
        d="M 15.6 13.4 C 14.8 16.2 14.8 21.4 16 23.8 L 20 23.8 C 21.2 21.4 21.2 16.2 20.4 13.4 Z"
        fill="#FFFBEB"
        opacity={0.78}
      />
      <Rect x={12.8} y={27.4} width={10.4} height={2.8} rx={1.4} fill={color} />
      <Line x1={18} y1={3.2} x2={18} y2={5.5} stroke={color} strokeWidth={2.2} strokeLinecap="round" />
    </Svg>
  );
}

/** Garden Shrine archway goal emblem. */
function ShrineGateSvg({ color, accent, size }: { color: string; accent: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 36 36">
      <Path
        d="M 5.5 9.2 Q 18 5.2 30.5 9.2 L 29.2 12.8 Q 18 9.8 6.8 12.8 Z"
        fill={color}
      />
      <Rect x={8.5} y={14.8} width={19} height={2.8} rx={1.2} fill={color} />
      <Rect x={11.2} y={12} width={3.2} height={18.5} rx={1.2} fill={color} />
      <Rect x={21.6} y={12} width={3.2} height={18.5} rx={1.2} fill={color} />
      <Circle cx={18} cy={23.2} r={3.2} fill={accent} />
    </Svg>
  );
}

/** Crimson-thorn briar hazard emblem. */
function BriarThornSvg({ color, core, size }: { color: string; core: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 36 36">
      <Polygon
        points="18,4.2 21.6,12.4 30.4,10.2 24.4,17.4 31.8,23.2 22.8,23.6 21.4,32 16.4,24.6 8.2,28.4 12.2,20.2 4.6,15.4 13.8,13.6"
        fill={color}
      />
      <Circle cx={18} cy={18} r={4.2} fill={core} opacity={0.85} />
    </Svg>
  );
}

/** Golden lantern breadcrumb glow on previously stepped safe tiles. */
function BreadcrumbGlowSvg({ color, size }: { color: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28">
      <Circle cx={14} cy={14} r={9.5} fill={color} opacity={0.22} />
      <Polygon points="14,6.5 21.5,14 14,21.5 6.5,14" fill={color} opacity={0.85} />
      <Circle cx={14} cy={14} r={2.6} fill="#FFFBEB" />
    </Svg>
  );
}

type MazeTileVisual =
  | 'player'
  | 'shrine'
  | 'shrine-reached'
  | 'hazard'
  | 'trail'
  | 'adjacent-safe'
  | 'stone';

function MazeCourtyardTile({
  coord,
  visual,
  isStart,
  isAdjacent,
  tileMinHeight,
  iconSize,
  disabled,
  reducedMotion,
  onPress,
  tileTestID,
  t,
}: {
  coord: GridCoord;
  visual: MazeTileVisual;
  isStart: boolean;
  isAdjacent: boolean;
  tileMinHeight: number;
  iconSize: number;
  disabled: boolean;
  reducedMotion: boolean;
  onPress: () => void;
  tileTestID: string;
  t: BrioTheme;
}) {
  const [scaleAnim] = useState(() => new Animated.Value(1));

  const palette = useMemo(() => {
    switch (visual) {
      case 'shrine-reached':
        return {
          bg: t.mintSoft,
          border: t.mint,
          lip: t.mintLip,
          lipWidth: 3,
        };
      case 'player':
        return {
          bg: t.amberSoft,
          border: t.amber,
          lip: t.amberLip,
          lipWidth: 4,
        };
      case 'shrine':
        return {
          bg: t.dark ? 'rgba(16, 86, 70, 0.42)' : '#DCFCE7',
          border: isAdjacent ? t.mint : hexAlpha(t.mint, t.dark ? 0.65 : 0.55),
          lip: t.mintLip,
          lipWidth: 4,
        };
      case 'hazard':
        return {
          bg: t.coralSoft,
          border: t.coral,
          lip: t.coralLip,
          lipWidth: 3,
        };
      case 'trail':
        return {
          bg: t.dark ? 'rgba(120, 68, 16, 0.36)' : '#FEF3C7',
          border: hexAlpha(t.amber, t.dark ? 0.65 : 0.6),
          lip: hexAlpha(t.amberLip, 0.7),
          lipWidth: 3,
        };
      case 'adjacent-safe':
        return {
          bg: t.dark ? '#203063' : '#FAF0E1',
          border: hexAlpha(t.amber, t.dark ? 0.8 : 0.75),
          lip: t.dark ? '#101A3D' : '#C8A579',
          lipWidth: 4,
        };
      case 'stone':
        return {
          bg: t.dark ? '#162147' : '#EFE2CE',
          border: t.dark ? 'rgba(166, 198, 255, 0.24)' : '#D5BA98',
          lip: t.dark ? '#0B122B' : '#B79772',
          lipWidth: 4,
        };
    }
  }, [isAdjacent, t, visual]);

  const accessibilityLabel = useMemo(() => {
    const pos = `Row ${coord.row + 1}, column ${coord.col + 1}`;
    if (visual === 'shrine-reached') return `${pos}, Shrine reached`;
    if (visual === 'player') return `${pos}, your lantern${isStart ? ', Start' : ''}`;
    if (visual === 'shrine') return `${pos}, Shrine goal${isAdjacent ? ', reachable next step' : ''}`;
    if (visual === 'hazard') return `${pos}, briar hazard`;
    if (visual === 'trail') return `${pos}, safe lit stone`;
    if (visual === 'adjacent-safe') return `${pos}, adjacent courtyard stone`;
    return `${pos}, courtyard stone`;
  }, [coord.col, coord.row, isAdjacent, isStart, visual]);

  return (
    <Pressable
      testID={tileTestID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{
        disabled,
        selected: visual === 'player' || visual === 'shrine-reached',
      }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(scaleAnim, {
          toValue: 0.93,
          stiffness: 520,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        Animated.spring(scaleAnim, {
          toValue: 1,
          stiffness: 420,
          damping: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={onPress}
      style={[styles.tilePressable, { minHeight: tileMinHeight }]}>
      <Animated.View
        style={[
          styles.tileSurface,
          {
            minHeight: tileMinHeight,
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            borderBottomWidth: palette.lipWidth,
            transform: [{ scale: scaleAnim }],
          },
        ]}>
        {visual === 'player' ? (
          <LanternGlyphSvg
            color={t.dark ? '#FBBF24' : '#C2590A'}
            glow={t.amber}
            size={iconSize}
          />
        ) : visual === 'shrine' || visual === 'shrine-reached' ? (
          <ShrineGateSvg
            color={t.dark ? '#34D399' : '#0F766E'}
            accent={visual === 'shrine-reached' ? '#FBBF24' : t.amber}
            size={iconSize}
          />
        ) : visual === 'hazard' ? (
          <BriarThornSvg
            color={t.dark ? '#FB7185' : '#C63D27'}
            core={t.dark ? '#FFE4E6' : '#FFF1F2'}
            size={iconSize}
          />
        ) : visual === 'trail' ? (
          <BreadcrumbGlowSvg color={t.dark ? '#FBBF24' : '#D97706'} size={Math.round(iconSize * 0.8)} />
        ) : visual === 'adjacent-safe' ? (
          <View
            style={[
              styles.stepDot,
              {
                backgroundColor: hexAlpha(t.amber, t.dark ? 0.72 : 0.65),
                pointerEvents: 'none',
              },
            ]}
          />
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

const TUTORIAL_GRID: readonly (readonly boolean[])[] = Object.freeze([
  Object.freeze([false, false, false]),
  Object.freeze([true, false, true]),
  Object.freeze([false, false, false]),
]);
const TUTORIAL_START: GridCoord = Object.freeze({ row: 2, col: 0 });
const TUTORIAL_GOAL: GridCoord = Object.freeze({ row: 0, col: 2 });

/**
 * Interactive 3×3 courtyard guided practice inside `<TutorialFrame>`.
 * Shows 2 briar hazards at `(1, 0)` and `(1, 2)`; players memorize them and
 * step from bottom-left Start `(2, 0)` to top-right Shrine `(0, 2)`.
 */
function LanternMazeTutorial({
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
  const [studying, setStudying] = useState(true);
  const [pos, setPos] = useState<GridCoord>(TUTORIAL_START);
  const [trail, setTrail] = useState<readonly GridCoord[]>([TUTORIAL_START]);
  const [revealedHazards, setRevealedHazards] = useState<readonly GridCoord[]>([]);
  const [hitBriar, setHitBriar] = useState(false);

  const reachedShrine = coordsEqual(pos, TUTORIAL_GOAL);

  const handleTutorialTile = useCallback(
    (row: number, col: number) => {
      if (reachedShrine) return;
      const target: GridCoord = { row, col };
      if (!isOrthogonallyAdjacent(pos, target)) return;

      // Stepping straight from study hides the remaining briars automatically.
      if (studying) {
        setStudying(false);
      }

      if (TUTORIAL_GRID[row][col]) {
        if (!revealedHazards.some((h) => coordsEqual(h, target))) {
          setRevealedHazards((prev) => [...prev, target]);
        }
        setHitBriar(true);
        liveAudioHaptics.feedback('wrong');
        return;
      }

      setHitBriar(false);
      setPos(target);
      setTrail((prev) => (prev.some((c) => coordsEqual(c, target)) ? prev : [...prev, target]));

      if (coordsEqual(target, TUTORIAL_GOAL)) {
        liveAudioHaptics.feedback('success');
      } else {
        liveAudioHaptics.feedback('tap');
      }
    },
    [pos, reachedShrine, revealedHazards, studying],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (reachedShrine) {
      return {
        status: 'correct',
        message: 'Shrine reached! In each round, memorize the crimson briars before they vanish.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    if (hitBriar) {
      return {
        status: 'wrong',
        message: 'Hidden briar! Step around it along the safe center stones toward the Shrine.',
      };
    }
    return null;
  }, [hitBriar, onComplete, reachedShrine]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {studying
          ? 'Spot the 2 crimson briars, then step from Lantern to Shrine.'
          : 'Step orthogonally around the hidden briars to reach the Shrine.'}
      </Text>

      <View
        testID={testId(GAME_ID, 'tutorial-grid')}
        style={[
          styles.tutorialBoard,
          {
            backgroundColor: t.dark ? 'rgba(14, 21, 52, 0.78)' : '#EFE1CD',
            borderColor: t.border,
          },
        ]}>
        {TUTORIAL_GRID.map((rowCells, r) => (
          <View key={`tut-r-${r}`} style={styles.boardRow}>
            {rowCells.map((isHazard, c) => {
              const coord: GridCoord = { row: r, col: c };
              const isPlayer = coordsEqual(pos, coord);
              const isShrine = coordsEqual(TUTORIAL_GOAL, coord);
              const isTrail = trail.some((cell) => coordsEqual(cell, coord));
              const isRevealedBriar = revealedHazards.some((h) => coordsEqual(h, coord));
              const showHazard = isHazard && (studying || reachedShrine || isRevealedBriar);
              const adjacent = !reachedShrine && isOrthogonallyAdjacent(pos, coord) && !isRevealedBriar;

              const visual: MazeTileVisual =
                isShrine && reachedShrine
                  ? 'shrine-reached'
                  : isPlayer
                    ? 'player'
                    : isShrine
                      ? 'shrine'
                      : showHazard
                        ? 'hazard'
                        : isTrail
                          ? 'trail'
                          : adjacent
                            ? 'adjacent-safe'
                            : 'stone';

              return (
                <MazeCourtyardTile
                  key={`tut-${r}-${c}`}
                  coord={coord}
                  visual={visual}
                  isStart={coordsEqual(TUTORIAL_START, coord)}
                  isAdjacent={adjacent}
                  tileMinHeight={66}
                  iconSize={30}
                  disabled={reachedShrine || !adjacent}
                  reducedMotion={reducedMotion}
                  onPress={() => handleTutorialTile(r, c)}
                  tileTestID={testId(GAME_ID, 'tutorial-tile', `${r}-${c}`)}
                  t={t}
                />
              );
            })}
          </View>
        ))}
      </View>

      {studying && !reachedShrine ? (
        <Pressable
          testID={testId(GAME_ID, 'tutorial-ready')}
          accessibilityRole="button"
          accessibilityLabel="Hide briars and start stepping"
          onPress={() => {
            setStudying(false);
            liveAudioHaptics.feedback('tap');
          }}
          style={({ pressed }) => [
            styles.readyButton,
            {
              backgroundColor: pressed ? t.amberLip : t.amber,
              borderBottomColor: t.amberLip,
            },
          ]}>
          <Zap size={16} color={t.amberOn} strokeWidth={2.6} />
          <Text
            style={[
              styles.readyButtonText,
              { color: t.amberOn, fontFamily: BrioFonts.display },
            ]}>
            Hide Briars
          </Text>
        </Pressable>
      ) : null}
    </TutorialFrame>
  );
}

function formatStudySeconds(ms: number): string {
  const secs = Math.max(0, ms / 1000);
  return `${secs.toFixed(1)}s`;
}

export default function LanternMazeScreen(props: LanternMazeScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    lanternMazeReducer,
    undefined,
    createInitialLanternMazeState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof lanternMazeReducer>[1]) => {
    const current = stateRef.current;
    const next = lanternMazeReducer(current, action);
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);

  const inSession =
    state.phase === 'study' || state.phase === 'navigate' || state.phase === 'feedback';

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      const activePhase =
        current.phase === 'study' ||
        current.phase === 'navigate' ||
        current.phase === 'feedback';
      return activePhase && !current.paused;
    },
    onPause: () => {
      applyAction({ type: 'pause', nowMs: clock.now() });
    },
  });

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );

  const [shakeX] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (state.lastStepFeedback?.kind !== 'hazard' || reducedMotion) {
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
        duration: 45,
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
  }, [reducedMotion, shakeX, state.lastStepFeedback?.kind, state.lastStepFeedback?.seq]);

  // First play opens the interactive tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Pause-safe study countdown timer.
  useGameInterval(
    state.phase === 'study' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'study' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.studyDeadlineMs) {
        const next = applyAction({ type: 'end-study', nowMs });
        if (next !== null) {
          liveAudioHaptics.feedback('tap');
        }
      } else {
        applyAction({ type: 'tick-study', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief full-board reveal beat after clearing or failing a round.
  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      applyAction({ type: 'advance-round', nowMs: clock.now() });
    },
    ROUND_FEEDBACK_MS,
    `round-feedback-${state.roundIndex}`,
  );

  const summary = useMemo(
    () => computeSessionSummary(state.stats, state.forcedNormalized),
    [state.forcedNormalized, state.stats],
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
    const finalSummary = computeSessionSummary(state.stats, state.forcedNormalized);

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
          gridSize: state.config.gridSize,
          hazardCount: state.config.hazardCount,
          studyMs: state.config.studyMs,
          maxMistakes: state.config.maxMistakes,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          roundsCleared: state.stats.roundsCleared,
          flawlessRounds: state.stats.flawlessRounds,
          totalSteps: state.stats.totalSteps,
          totalMistakes: state.stats.totalMistakes,
          roundClearRate: finalSummary.roundClearRate,
          flawlessRate: finalSummary.flawlessRate,
          meanStepEfficiency: finalSummary.meanStepEfficiency,
          bestCombo: state.stats.bestCombo,
          meanClearTimeMs: finalSummary.meanClearTimeMs,
          adaptiveFinalLevel: state.difficulty === 'adaptive' ? state.staircase.level : null,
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

  const handleReadyNow = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'study' || current.paused) return;
    if (session.status() !== 'active') return;
    const next = applyAction({ type: 'end-study', nowMs: clock.now() });
    if (next !== null) {
      liveAudioHaptics.feedback('tap');
    }
  }, [applyAction, clock, session]);

  const handleTilePress = useCallback(
    (row: number, col: number) => {
      const current = stateRef.current;
      if (current.phase !== 'navigate' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'step-tile', row, col, nowMs: clock.now() });
      if (next === null) return;
      if (next.phase === 'feedback' && next.lastRoundOutcome !== null) {
        if (next.lastRoundOutcome.cleared) {
          liveAudioHaptics.feedback(next.lastRoundOutcome.mistakes === 0 ? 'success' : 'correct');
        } else {
          liveAudioHaptics.feedback('failure');
        }
      } else if (next.lastStepFeedback?.kind === 'hazard') {
        liveAudioHaptics.feedback('wrong');
      } else {
        liveAudioHaptics.feedback('tap');
      }
    },
    [applyAction, clock, session],
  );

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

  const currentRound: MazeRound | null = state.rounds[state.roundIndex] ?? null;
  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const isStudy = state.phase === 'study';
  const isFeedback = state.phase === 'feedback';

  const studyProgress = useMemo(() => {
    if (!currentRound || !isStudy || currentRound.studyMs <= 0) return 0;
    return Math.max(0, Math.min(1, state.studyRemainingMs / currentRound.studyMs));
  }, [currentRound, isStudy, state.studyRemainingMs]);

  const trailKeys = useMemo(
    () => new Set(state.trail.map(coordKey)),
    [state.trail],
  );
  const revealedHazardKeys = useMemo(
    () => new Set(state.revealedHazards.map(coordKey)),
    [state.revealedHazards],
  );

  const tileMinHeight = currentRound && currentRound.gridSize >= 5 ? 52 : 64;
  const iconSize = currentRound && currentRound.gridSize >= 5 ? 26 : 32;
  const livesRemaining = currentRound
    ? Math.max(0, currentRound.maxMistakes - state.roundMistakes)
    : 0;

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
        <LanternMazeTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live courtyard telemetry strip */}
          <View style={styles.telemetryRow}>
            {isStudy ? (
              <View
                testID={testId(GAME_ID, 'study-badge')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.amberSoft,
                    borderColor: hexAlpha(t.amber, 0.55),
                  },
                ]}>
                <Eye size={14} color={t.amber} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.amberText, fontFamily: BrioFonts.display },
                  ]}>
                  MEMORIZE
                </Text>
              </View>
            ) : (
              <View
                testID={testId(GAME_ID, 'steps-count')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.domains.memory.soft,
                    borderColor: t.domains.memory.softBorder,
                  },
                ]}>
                <Footprints size={14} color={t.domains.memory.accent} strokeWidth={2.3} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.domains.memory.softText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {state.roundSteps} steps
                </Text>
              </View>
            )}

            <View style={styles.telemetryRightGroup}>
              {state.stats.combo >= 2 ? (
                <View
                  testID={testId(GAME_ID, 'combo-badge')}
                  style={[
                    styles.telemetryPill,
                    {
                      backgroundColor: t.amberSoft,
                      borderColor: hexAlpha(t.amber, 0.55),
                    },
                  ]}>
                  <Flame size={14} color={t.amber} strokeWidth={2.4} />
                  <Text
                    style={[
                      styles.telemetryValue,
                      { color: t.amberText, fontFamily: BrioFonts.monoBold },
                    ]}>
                    ×{state.stats.combo}
                  </Text>
                </View>
              ) : null}

              {isStudy ? (
                <View
                  testID={testId(GAME_ID, 'study-timer')}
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
                    {formatStudySeconds(state.studyRemainingMs)}
                  </Text>
                </View>
              ) : (
                <View
                  testID={testId(GAME_ID, 'lives-badge')}
                  style={[
                    styles.telemetryPill,
                    {
                      backgroundColor: livesRemaining <= 1 ? t.coralSoft : t.surfaceAlt,
                      borderColor: livesRemaining <= 1 ? hexAlpha(t.coral, 0.55) : t.border,
                    },
                  ]}>
                  <Heart
                    size={14}
                    color={livesRemaining <= 1 ? t.coral : t.mint}
                    fill={livesRemaining <= 1 ? t.coral : t.mint}
                    strokeWidth={2.2}
                  />
                  <Text
                    style={[
                      styles.telemetryValue,
                      {
                        color: livesRemaining <= 1 ? t.coralText : t.inkSecondary,
                        fontFamily: BrioFonts.monoBold,
                      },
                    ]}>
                    {livesRemaining}/{currentRound.maxMistakes}
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* Study countdown progress bar */}
          {isStudy ? (
            <View
              testID={testId(GAME_ID, 'study-bar')}
              style={[styles.timerTrack, { backgroundColor: t.track }]}>
              <View
                style={[
                  styles.timerFill,
                  {
                    width: `${Math.round(studyProgress * 100)}%`,
                    backgroundColor: t.amber,
                  },
                ]}
              />
            </View>
          ) : null}

          {/* Sculpted Courtyard Grid */}
          <Animated.View
            testID={testId(GAME_ID, 'maze-grid')}
            style={[
              styles.boardFrame,
              {
                backgroundColor: t.dark ? 'rgba(13, 20, 48, 0.84)' : '#EFE1CE',
                borderColor:
                  isFeedback && state.lastRoundOutcome?.cleared
                    ? t.mint
                    : (isFeedback && !state.lastRoundOutcome?.cleared) ||
                        state.lastStepFeedback?.kind === 'hazard'
                      ? t.coral
                      : isStudy
                        ? hexAlpha(t.amber, 0.65)
                        : t.border,
                borderBottomColor: t.dark ? '#070C1F' : '#CCB394',
                transform: [{ translateX: shakeX }],
              },
            ]}>
            {currentRound.grid.map((rowCells, r) => (
              <View key={`row-${r}`} style={styles.boardRow}>
                {rowCells.map((isHazard, c) => {
                  const coord: GridCoord = { row: r, col: c };
                  const key = coordKey(coord);
                  const isPlayer = coordsEqual(state.currentPos, coord);
                  const isShrine = coordsEqual(currentRound.goal, coord);
                  const isStart = coordsEqual(currentRound.start, coord);
                  const isTrail = trailKeys.has(key);
                  const isRevealedHazard = revealedHazardKeys.has(key);
                  const showHazard = isHazard && (isStudy || isFeedback || isRevealedHazard);
                  const isAdjacent =
                    state.phase === 'navigate' &&
                    !state.paused &&
                    isOrthogonallyAdjacent(state.currentPos, coord) &&
                    !isRevealedHazard;

                  const visual: MazeTileVisual =
                    isShrine && isPlayer
                      ? 'shrine-reached'
                      : isPlayer
                        ? 'player'
                        : isShrine
                          ? 'shrine'
                          : showHazard
                            ? 'hazard'
                            : isTrail
                              ? 'trail'
                              : isAdjacent
                                ? 'adjacent-safe'
                                : 'stone';

                  const tileDisabled = state.paused || state.phase !== 'navigate' || !isAdjacent;

                  return (
                    <MazeCourtyardTile
                      key={`tile-${r}-${c}`}
                      coord={coord}
                      visual={visual}
                      isStart={isStart}
                      isAdjacent={isAdjacent}
                      tileMinHeight={tileMinHeight}
                      iconSize={iconSize}
                      disabled={tileDisabled}
                      reducedMotion={reducedMotion}
                      onPress={() => handleTilePress(r, c)}
                      tileTestID={testId(GAME_ID, 'tile', `${r}-${c}`)}
                      t={t}
                    />
                  );
                })}
              </View>
            ))}

            {/* Round-complete / Failed overlay banner */}
            {isFeedback && state.lastRoundOutcome !== null ? (
              <View
                testID={testId(GAME_ID, 'round-outcome')}
                style={[styles.outcomeOverlay, { pointerEvents: 'none' }]}>
                <View
                  style={[
                    styles.outcomeBanner,
                    {
                      backgroundColor: state.lastRoundOutcome.cleared ? t.mint : t.coral,
                      borderColor: 'rgba(255, 255, 255, 0.72)',
                    },
                  ]}>
                  <Sparkles size={16} color="#FFFFFF" strokeWidth={2.6} />
                  <Text style={[styles.outcomeBannerText, { fontFamily: BrioFonts.display }]}>
                    {state.lastRoundOutcome.cleared
                      ? state.lastRoundOutcome.mistakes === 0
                        ? 'Clean Path!'
                        : 'Shrine Reached'
                      : 'Briar Tangled'}
                  </Text>
                </View>
              </View>
            ) : null}
          </Animated.View>

          {/* Optional "Ready Now" skip control during study */}
          {isStudy ? (
            <Pressable
              testID={testId(GAME_ID, 'ready-now')}
              accessibilityRole="button"
              accessibilityLabel="Ready Now, hide briars and start stepping"
              disabled={state.paused}
              onPress={handleReadyNow}
              style={({ pressed }) => [
                styles.readyButton,
                {
                  backgroundColor: pressed ? t.amberLip : t.amber,
                  borderBottomColor: t.amberLip,
                },
              ]}>
              <Zap size={16} color={t.amberOn} strokeWidth={2.6} />
              <Text
                style={[
                  styles.readyButtonText,
                  { color: t.amberOn, fontFamily: BrioFonts.display },
                ]}>
                Ready Now
              </Text>
            </Pressable>
          ) : null}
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
            label="Shrines reached"
            value={`${state.stats.roundsCleared}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'result-rounds')}
          />
          <StatRow
            label="Clean paths"
            value={`${state.stats.flawlessRounds}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'result-flawless')}
          />
          <StatRow
            label="Briar hits"
            value={String(state.stats.totalMistakes)}
            testID={testId(GAME_ID, 'result-mistakes')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestCombo)}
            testID={testId(GAME_ID, 'result-best-combo')}
          />
          {summary.meanClearTimeMs !== null ? (
            <StatRow
              label="Avg path time"
              value={`${(summary.meanClearTimeMs / 1000).toFixed(1)}s`}
              testID={testId(GAME_ID, 'result-clear-time')}
            />
          ) : null}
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
    flexWrap: 'wrap',
  },
  telemetryRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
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
    fontSize: 12.5,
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
  boardFrame: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    padding: 10,
    gap: 8,
    position: 'relative',
  },
  boardRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  tilePressable: {
    flex: 1,
    minHeight: 50,
  },
  tileSurface: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    padding: 4,
  },
  stepDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  outcomeOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outcomeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  outcomeBannerText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  readyButton: {
    minHeight: Math.max(MIN_TOUCH_TARGET, 48),
    borderRadius: 14,
    borderBottomWidth: 3,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    alignSelf: 'center',
  },
  readyButtonText: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  tutorialPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
  tutorialBoard: {
    width: '100%',
    maxWidth: 260,
    alignSelf: 'center',
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 10,
    gap: 8,
  },
});
