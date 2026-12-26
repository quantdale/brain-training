/**
 * Starlight Trail — Attention & Executive Switching Trail Making screen.
 *
 * Features:
 *  - Nocturnal observatory constellation board with deterministic 4×3 or 4×4
 *    jittered 48×48 dp star nodes guaranteed free of overlap on 360×640 through tablets.
 *  - Live glowing golden SVG constellation lines connecting tapped stars in sequence.
 *  - Part A numeric (`1 → 2 → 3`) and Part B alternating (`1 → A → 2 → B`) trails,
 *    with a live 6-level 2-up/1-down Adaptive staircase.
 *  - Compact HUD: active mode pill, connected node progress (`4 / 10`), and
 *    pause-frozen round countdown bar.
 */
import { Check, Sparkles, X } from 'lucide-react-native';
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
  BOARD_VIEWBOX_WIDTH,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  NODE_SIZE,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialStarlightTrailState,
  starlightTrailReducer,
  trailModeBadgeLabel,
  type RoundFeedbackKind,
  type TrailNode,
  type TrailRound,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const WRONG_FLASH_MS = 360;
const COMPLETE_FEEDBACK_MS = 520;
const TIMEOUT_FEEDBACK_MS = 640;

const TUTORIAL_BOARD_HEIGHT = 172;
const TUTORIAL_NODES: readonly TrailNode[] = [
  { id: 'tut-0', orderIndex: 0, label: '1', col: 0, row: 0, x: 58, y: 48 },
  { id: 'tut-1', orderIndex: 1, label: 'A', col: 3, row: 0, x: 256, y: 46 },
  { id: 'tut-2', orderIndex: 2, label: '2', col: 1, row: 1, x: 96, y: 126 },
  { id: 'tut-3', orderIndex: 3, label: 'B', col: 3, row: 1, x: 246, y: 128 },
];

/** Deterministic decorative starfield points inside `320 × 288`. */
const BACKGROUND_STARS: readonly {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly opacity: number;
}[] = [
  { cx: 24, cy: 20, r: 1.1, opacity: 0.45 },
  { cx: 74, cy: 16, r: 0.9, opacity: 0.35 },
  { cx: 146, cy: 22, r: 1.3, opacity: 0.5 },
  { cx: 222, cy: 14, r: 1.0, opacity: 0.4 },
  { cx: 294, cy: 26, r: 1.2, opacity: 0.5 },
  { cx: 18, cy: 96, r: 1.0, opacity: 0.35 },
  { cx: 112, cy: 84, r: 0.9, opacity: 0.3 },
  { cx: 206, cy: 78, r: 1.2, opacity: 0.42 },
  { cx: 302, cy: 102, r: 1.0, opacity: 0.38 },
  { cx: 44, cy: 166, r: 1.1, opacity: 0.4 },
  { cx: 158, cy: 156, r: 1.0, opacity: 0.32 },
  { cx: 274, cy: 164, r: 1.3, opacity: 0.45 },
  { cx: 30, cy: 220, r: 0.9, opacity: 0.35 },
  { cx: 128, cy: 214, r: 1.1, opacity: 0.4 },
  { cx: 244, cy: 226, r: 1.0, opacity: 0.38 },
  { cx: 78, cy: 268, r: 1.2, opacity: 0.42 },
  { cx: 194, cy: 264, r: 0.9, opacity: 0.35 },
  { cx: 292, cy: 272, r: 1.1, opacity: 0.44 },
];

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface StarlightTrailScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

function formatSeconds(ms: number | null): string {
  if (ms === null) return '—';
  return `${(ms / 1000).toFixed(1)} s`;
}

/**
 * Interactive Constellation Board: SVG celestial backdrop + glowing golden
 * trail segments beneath 48×48 dp touchable star nodes.
 */
function ConstellationBoard({
  nodes,
  boardHeight,
  nextOrderIndex,
  wrongFlashNodeId,
  disabled,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  nodeTestIdPrefix,
  boardTestId,
  onTapNode,
  t,
}: {
  nodes: readonly TrailNode[];
  boardHeight: number;
  nextOrderIndex: number;
  wrongFlashNodeId: string | null;
  disabled: boolean;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  nodeTestIdPrefix: string;
  boardTestId: string;
  onTapNode: (nodeId: string) => void;
  t: BrioTheme;
}) {
  const skyGradId = `${gradientPrefix}-sky`;
  const nebulaGradId = `${gradientPrefix}-nebula`;

  // Rich observatory sky in both themes so golden lines & star nodes have crisp contrast.
  const skyTop = t.dark ? '#0B122C' : '#172554';
  const skyMid = t.dark ? '#131F47' : '#1E3268';
  const skyLow = t.dark ? '#1B2A5A' : '#263F7A';

  const frameBorderColor =
    feedbackKind === 'completed'
      ? t.mint
      : feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(251, 191, 36, 0.36)'
          : '#3B5998';

  const frameLipColor =
    feedbackKind === 'completed'
      ? t.mintLip
      : feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#060A1B'
          : '#111D42';

  // Connected constellation line segments between nodes `0..nextOrderIndex-1`.
  const connectedSegments = useMemo(() => {
    const count = Math.min(nextOrderIndex, nodes.length);
    const segments: {
      readonly key: string;
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
    }[] = [];
    for (let i = 0; i < count - 1; i += 1) {
      const from = nodes[i];
      const to = nodes[i + 1];
      segments.push({
        key: `seg-${from.id}-${to.id}`,
        x1: from.x,
        y1: from.y,
        x2: to.x,
        y2: to.y,
      });
    }
    return segments;
  }, [nextOrderIndex, nodes]);

  return (
    <View
      testID={boardTestId}
      style={[
        styles.boardFrame,
        {
          height: boardHeight,
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          backgroundColor: skyMid,
        },
      ]}>
      {/* Non-interactive SVG celestial sky & glowing constellation lines */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${BOARD_VIEWBOX_WIDTH} ${boardHeight}`}
          preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={skyTop} />
              <Stop offset="55%" stopColor={skyMid} />
              <Stop offset="100%" stopColor={skyLow} />
            </LinearGradient>
            <RadialGradient id={nebulaGradId} cx="50%" cy="46%" r="58%">
              <Stop offset="0%" stopColor="#FBBF24" stopOpacity="0.16" />
              <Stop offset="55%" stopColor="#60A5FA" stopOpacity="0.08" />
              <Stop offset="100%" stopColor="#1E3268" stopOpacity="0" />
            </RadialGradient>
          </Defs>

          <Rect x={0} y={0} width={BOARD_VIEWBOX_WIDTH} height={boardHeight} fill={`url(#${skyGradId})`} />
          <Rect x={0} y={0} width={BOARD_VIEWBOX_WIDTH} height={boardHeight} fill={`url(#${nebulaGradId})`} />

          {/* Subtle background starfield */}
          {BACKGROUND_STARS.filter((star) => star.cy < boardHeight - 6).map((star, idx) => (
            <Circle
              key={`bg-star-${idx}`}
              cx={star.cx}
              cy={star.cy}
              r={star.r}
              fill="#FFF8DC"
              opacity={star.opacity}
            />
          ))}

          {/* Glowing golden constellation trail segments */}
          {connectedSegments.map((seg) => (
            <Line
              key={`${seg.key}-glow`}
              x1={seg.x1}
              y1={seg.y1}
              x2={seg.x2}
              y2={seg.y2}
              stroke="#F59E0B"
              strokeWidth={7}
              strokeLinecap="round"
              opacity={0.34}
            />
          ))}
          {connectedSegments.map((seg) => (
            <Line
              key={seg.key}
              x1={seg.x1}
              y1={seg.y1}
              x2={seg.x2}
              y2={seg.y2}
              stroke="#FDE68A"
              strokeWidth={2.6}
              strokeLinecap="round"
              opacity={0.96}
            />
          ))}
        </Svg>
      </View>

      {/* Interactive 48×48 dp star nodes positioned at exact SVG centers */}
      {nodes.map((node) => {
        const isConnected = node.orderIndex < nextOrderIndex;
        const isLatestConnected = isConnected && node.orderIndex === nextOrderIndex - 1;
        const isWrongFlash = wrongFlashNodeId === node.id;
        const isStartAnchor = nextOrderIndex === 0 && node.orderIndex === 0;

        const leftPercent = `${(node.x / BOARD_VIEWBOX_WIDTH) * 100}%` as const;
        const topPercent = `${(node.y / boardHeight) * 100}%` as const;

        const bgColor = isWrongFlash
          ? t.coral
          : isLatestConnected
            ? '#F59E0B'
            : isConnected
              ? '#10B981'
              : isStartAnchor
                ? '#FEF3C7'
                : '#F8FAFC';

        const borderColor = isWrongFlash
          ? '#FFE4E6'
          : isLatestConnected
            ? '#FEF3C7'
            : isConnected
              ? '#FDE68A'
              : isStartAnchor
                ? '#F59E0B'
                : '#94A3B8';

        const lipColor = isWrongFlash
          ? t.coralLip
          : isLatestConnected
            ? '#B45309'
            : isConnected
              ? '#047857'
              : isStartAnchor
                ? '#D97706'
                : '#64748B';

        const labelColor = isWrongFlash || isConnected
          ? '#FFFFFF'
          : isStartAnchor
            ? '#78350F'
            : '#0F172A';

        return (
          <Pressable
            key={node.id}
            testID={testId(GAME_ID, nodeTestIdPrefix, node.label.toLowerCase())}
            accessibilityRole="button"
            accessibilityLabel={`Star node ${node.label}`}
            accessibilityState={{ selected: isConnected, disabled: disabled || isConnected }}
            disabled={disabled}
            onPress={() => onTapNode(node.id)}
            style={({ pressed }) => [
              styles.starNode,
              {
                left: leftPercent,
                top: topPercent,
                backgroundColor: bgColor,
                borderColor,
                borderBottomColor: lipColor,
                transform: [{ scale: pressed && !isConnected ? 0.92 : isLatestConnected ? 1.06 : 1 }],
              },
            ]}>
            <Text
              style={[
                styles.starNodeLabel,
                {
                  color: labelColor,
                  fontFamily: BrioFonts.display,
                },
              ]}>
              {node.label}
            </Text>
          </Pressable>
        );
      })}

      {/* Round completion / timeout badge */}
      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'round-feedback')}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'completed' ? t.mint : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.72)',
              },
            ]}>
            {feedbackKind === 'completed' ? (
              <Check size={14} color="#FFFFFF" strokeWidth={3} />
            ) : (
              <X size={14} color="#FFFFFF" strokeWidth={3} />
            )}
            <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackKind === 'completed' ? `+${pointsEarned ?? 0}` : "TIME'S UP"}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Interactive 4-node alternating mini-trail (`1 → A → 2 → B`) inside `<TutorialFrame>`.
 */
function StarlightTrailTutorial({
  onComplete,
  onSkip,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  t: BrioTheme;
}) {
  const [nextIdx, setNextIdx] = useState(0);
  const [wrongNodeId, setWrongNodeId] = useState<string | null>(null);
  const [wrongSeq, setWrongSeq] = useState(0);

  const isDone = nextIdx >= TUTORIAL_NODES.length;

  useGameTimeout(
    wrongNodeId !== null,
    () => {
      setWrongNodeId(null);
    },
    WRONG_FLASH_MS,
    `tut-wrong-${wrongSeq}`,
  );

  const handleTap = useCallback(
    (nodeId: string) => {
      if (isDone) return;
      const tapped = TUTORIAL_NODES.find((n) => n.id === nodeId);
      if (!tapped || tapped.orderIndex < nextIdx) return;

      if (tapped.orderIndex === nextIdx) {
        const next = nextIdx + 1;
        setNextIdx(next);
        setWrongNodeId(null);
        liveAudioHaptics.feedback(next >= TUTORIAL_NODES.length ? 'success' : 'correct');
      } else {
        setWrongNodeId(tapped.id);
        setWrongSeq((s) => s + 1);
        liveAudioHaptics.feedback('wrong');
      }
    },
    [isDone, nextIdx],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (isDone) {
      return {
        status: 'correct',
        message: 'Constellation linked! Follow 1 → 2 → 3 or alternate 1 → A → 2 → B as fast as you can.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    if (wrongNodeId !== null) {
      const expected = TUTORIAL_NODES[nextIdx]?.label ?? '1';
      return {
        status: 'wrong',
        message: `Tap "${expected}" next to continue 1 → A → 2 → B.`,
      };
    }
    return null;
  }, [isDone, nextIdx, onComplete, wrongNodeId]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <View style={styles.tutorialHeaderRow}>
        <View
          style={[
            styles.telemetryPill,
            {
              backgroundColor: t.amberSoft,
              borderColor: hexAlpha(t.amber, 0.5),
            },
          ]}>
          <Sparkles size={14} color={t.amber} strokeWidth={2.4} />
          <Text
            style={[
              styles.telemetryValue,
              { color: t.amberText, fontFamily: BrioFonts.monoBold },
            ]}>
            1 → A → 2 → B
          </Text>
        </View>
        <Text
          style={[
            styles.tutorialProgressText,
            { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
          ]}>
          {nextIdx} / {TUTORIAL_NODES.length}
        </Text>
      </View>

      <ConstellationBoard
        nodes={TUTORIAL_NODES}
        boardHeight={TUTORIAL_BOARD_HEIGHT}
        nextOrderIndex={nextIdx}
        wrongFlashNodeId={wrongNodeId}
        disabled={isDone}
        feedbackKind={isDone ? 'completed' : null}
        pointsEarned={200}
        gradientPrefix="tutorial-trail"
        nodeTestIdPrefix="tutorial-node"
        boardTestId={testId(GAME_ID, 'tutorial-board')}
        onTapNode={handleTap}
        t={t}
      />
    </TutorialFrame>
  );
}

export default function StarlightTrailScreen(props: StarlightTrailScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    starlightTrailReducer,
    undefined,
    createInitialStarlightTrailState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof starlightTrailReducer>[1]) => {
    const current = stateRef.current;
    const next = starlightTrailReducer(current, action);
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

  const currentRound: TrailRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      boardScale.setValue(1);
      return;
    }
    boardScale.setValue(0.96);
    const anim = Animated.spring(boardScale, {
      toValue: 1,
      stiffness: 380,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [boardScale, reducedMotion, state.phase, state.roundIndex]);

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

  // Brief coral flash reset after a wrong node tap.
  useGameTimeout(
    state.phase === 'playing' && !state.paused && state.wrongFlashNodeId !== null,
    () => {
      applyAction({ type: 'clear-wrong-flash' });
    },
    WRONG_FLASH_MS,
    `wrong-${state.roundIndex}-${state.wrongFlashSeq}`,
  );

  // Pause-safe beat before loading the next constellation round.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'completed' ? COMPLETE_FEEDBACK_MS : TIMEOUT_FEEDBACK_MS;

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
          minNodes: state.config.minNodes,
          maxNodes: state.config.maxNodes,
          primaryMode: state.config.primaryMode,
          roundTimeMs: state.config.roundTimeMs,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          roundsCompleted: state.stats.roundsCompleted,
          roundsTimedOut: state.stats.roundsTimedOut,
          cleanRounds: state.stats.cleanRounds,
          correctTaps: state.stats.correctTaps,
          wrongTaps: state.stats.wrongTaps,
          completionRate: finalSummary.completionRate,
          tapAccuracy: finalSummary.tapAccuracy,
          meanRoundMs: finalSummary.meanRoundMs,
          meanStepMs: finalSummary.meanStepMs,
          meanNumericRoundMs: finalSummary.meanNumericRoundMs,
          meanAlternatingRoundMs: finalSummary.meanAlternatingRoundMs,
          settledAdaptiveLevel:
            state.difficulty === 'adaptive' ? state.staircase.level : null,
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

  const handleTapNode = useCallback(
    (nodeId: string) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const prevWrong = current.roundWrongTaps;
      const next = applyAction({ type: 'tap-node', nodeId, nowMs: clock.now() });
      if (next === null) return;
      if (next.roundWrongTaps > prevWrong) {
        liveAudioHaptics.feedback('wrong');
      } else if (next.phase === 'feedback' && next.lastFeedback?.kind === 'completed') {
        liveAudioHaptics.feedback('success');
      } else {
        liveAudioHaptics.feedback('correct');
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

  const timerProgress =
    currentRound && currentRound.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.timeLimitMs))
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
        <StarlightTrailTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Top HUD: active mode pill + connected node progress */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'mode-pill')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor:
                    currentRound.mode === 'alternating' ? t.amberSoft : t.surfaceAlt,
                  borderColor:
                    currentRound.mode === 'alternating'
                      ? hexAlpha(t.amber, 0.55)
                      : t.border,
                },
              ]}>
              <Sparkles
                size={14}
                color={
                  currentRound.mode === 'alternating'
                    ? t.amber
                    : t.domains.attention.accent
                }
                strokeWidth={2.4}
              />
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color:
                      currentRound.mode === 'alternating' ? t.amberText : t.ink,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {trailModeBadgeLabel(currentRound.mode)}
              </Text>
            </View>

            <View
              testID={testId(GAME_ID, 'node-progress')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}>
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.ink, fontFamily: BrioFonts.monoBold },
                ]}>
                {state.nextOrderIndex} / {currentRound.nodeCount}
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
                    : currentRound.mode === 'alternating'
                      ? t.amber
                      : t.domains.attention.accent,
                },
              ]}
            />
          </View>

          {/* Interactive Constellation Board */}
          <Animated.View style={{ transform: [{ scale: boardScale }] }}>
            <ConstellationBoard
              nodes={currentRound.nodes}
              boardHeight={currentRound.boardHeight}
              nextOrderIndex={state.nextOrderIndex}
              wrongFlashNodeId={state.wrongFlashNodeId}
              disabled={state.phase !== 'playing' || state.paused}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix={`play-round-${state.roundIndex}`}
              nodeTestIdPrefix="node"
              boardTestId={testId(GAME_ID, 'board')}
              onTapNode={handleTapNode}
              t={t}
            />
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
            label="Trails completed"
            value={`${state.stats.roundsCompleted}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'result-rounds')}
          />
          <StatRow
            label="Tap accuracy"
            value={`${Math.round(summary.tapAccuracy * 100)}%`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Avg trail time"
            value={formatSeconds(summary.meanRoundMs)}
            testID={testId(GAME_ID, 'result-mean-round')}
          />
          <StatRow
            label="Wrong taps"
            value={String(state.stats.wrongTaps)}
            testID={testId(GAME_ID, 'result-wrong-taps')}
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
    paddingHorizontal: 12,
    paddingVertical: 6,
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
  boardFrame: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    borderRadius: 22,
    borderWidth: 2,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  starNode: {
    position: 'absolute',
    width: NODE_SIZE,
    height: NODE_SIZE,
    minWidth: NODE_SIZE,
    minHeight: NODE_SIZE,
    marginLeft: -(NODE_SIZE / 2),
    marginTop: -(NODE_SIZE / 2),
    borderRadius: NODE_SIZE / 2,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starNodeLabel: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    bottom: 10,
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
  tutorialHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  tutorialProgressText: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
