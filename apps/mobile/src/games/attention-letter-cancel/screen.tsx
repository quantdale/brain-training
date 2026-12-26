/**
 * Glyph Sweep — Selective Letter-Cancellation (d2) Visual Attention screen.
 *
 * Features:
 *  - Sunburst Canyon target plaque displaying 1 (or 2 on Tiers 4–6) target
 *    glyph medallion(s), found progress (`3 / 5 found`), and pause-safe
 *    countdown bar.
 *  - Tactile 4×4 (16-cell) or 5×4 (20-cell) carved stone tablet with
 *    confusable character families, instant emerald target locking, and brief
 *    coral distractor flashes.
 *  - Live 7-level (0..6) 2-up/1-down Adaptive staircase via `@/sdk/adaptive`.
 */
import { Check, Search, X } from 'lucide-react-native';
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
  SCORING_VERSION,
  computeSessionSummary,
  createInitialGlyphSweepState,
  glyphSweepReducer,
  type GlyphRound,
  type GlyphTile,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const WRONG_FLASH_MS = 340;
const COMPLETE_FEEDBACK_MS = 500;
const TIMEOUT_FEEDBACK_MS = 640;
const TILE_MIN_HEIGHT = Math.max(50, MIN_TOUCH_TARGET);

const TUTORIAL_TARGETS: readonly string[] = ['b'];
const TUTORIAL_TILES: readonly GlyphTile[] = [
  { id: 'tut-0', index: 0, row: 0, col: 0, glyph: 'p', isTarget: false },
  { id: 'tut-1', index: 1, row: 0, col: 1, glyph: 'b', isTarget: true },
  { id: 'tut-2', index: 2, row: 0, col: 2, glyph: 'd', isTarget: false },
  { id: 'tut-3', index: 3, row: 1, col: 0, glyph: 'q', isTarget: false },
  { id: 'tut-4', index: 4, row: 1, col: 1, glyph: 'p', isTarget: false },
  { id: 'tut-5', index: 5, row: 1, col: 2, glyph: 'b', isTarget: true },
];
const TUTORIAL_TARGET_COUNT = 2;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface GlyphSweepScreenProps extends GameScreenProps {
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
 * Sunburst Canyon Target Plaque: displays 1 or 2 target glyph medallions and
 * live found count (`3 / 5 found`) with an integrated countdown bar.
 */
function TargetPlaque({
  targets,
  foundCount,
  targetCount,
  timerProgress,
  timerUrgent,
  showTimer,
  plaqueTestId,
  progressTestId,
  timerTestId,
  targetTestIdPrefix,
  t,
}: {
  targets: readonly string[];
  foundCount: number;
  targetCount: number;
  timerProgress: number;
  timerUrgent: boolean;
  showTimer: boolean;
  plaqueTestId: string;
  progressTestId: string;
  timerTestId?: string;
  targetTestIdPrefix: string;
  t: BrioTheme;
}) {
  const plaqueBg = t.dark ? 'rgba(66, 39, 20, 0.88)' : '#FEF3E2';
  const plaqueBorder = t.dark ? 'rgba(255, 179, 92, 0.42)' : '#E8B87D';
  const plaqueLip = t.dark ? '#2B1609' : '#C98A46';

  const medallionBg = t.dark ? '#B35714' : '#B35714';
  const medallionLip = '#783607';

  return (
    <View
      testID={plaqueTestId}
      style={[
        styles.plaqueFrame,
        {
          backgroundColor: plaqueBg,
          borderColor: plaqueBorder,
          borderBottomColor: plaqueLip,
        },
      ]}>
      <View style={styles.plaqueRow}>
        <View style={styles.targetCluster}>
          <View
            style={[
              styles.findTag,
              {
                backgroundColor: t.dark
                  ? 'rgba(255, 179, 92, 0.16)'
                  : 'rgba(179, 87, 20, 0.12)',
              },
            ]}>
            <Search size={13} color={t.domains.attention.softText} strokeWidth={2.6} />
            <Text
              style={[
                styles.findTagText,
                {
                  color: t.domains.attention.softText,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              FIND
            </Text>
          </View>

          <View style={styles.targetMedallions}>
            {targets.map((glyph, idx) => (
              <View
                key={`target-${idx}-${glyph}`}
                testID={testId(GAME_ID, targetTestIdPrefix, String(idx))}
                accessibilityLabel={`Target glyph ${glyph}`}
                style={[
                  styles.targetMedallion,
                  {
                    backgroundColor: medallionBg,
                    borderColor: '#FDE68A',
                    borderBottomColor: medallionLip,
                  },
                ]}>
                <Text
                  style={[
                    styles.targetMedallionText,
                    { fontFamily: BrioFonts.monoBold },
                  ]}>
                  {glyph}
                </Text>
              </View>
            ))}
          </View>
        </View>

        <View
          testID={progressTestId}
          style={[
            styles.progressPill,
            {
              backgroundColor:
                foundCount >= targetCount
                  ? t.mintSoft
                  : t.dark
                    ? 'rgba(16, 24, 54, 0.72)'
                    : '#FFFDF9',
              borderColor:
                foundCount >= targetCount
                  ? hexAlpha(t.mint, 0.5)
                  : plaqueBorder,
            },
          ]}>
          <Text
            style={[
              styles.progressPillText,
              {
                color: foundCount >= targetCount ? t.mintText : t.ink,
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            {foundCount} / {targetCount} found
          </Text>
        </View>
      </View>

      {showTimer && timerTestId !== undefined ? (
        <View
          testID={timerTestId}
          style={[styles.timerTrack, { backgroundColor: t.track }]}>
          <View
            style={[
              styles.timerFill,
              {
                width: `${Math.round(timerProgress * 100)}%`,
                backgroundColor: timerUrgent
                  ? t.coral
                  : targets.length >= 2
                    ? t.amber
                    : t.domains.attention.accent,
              },
            ]}
          />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Tactile Sunburst Canyon Stone Tablet Grid (4×4, 5×4, or 3×2 tutorial).
 */
function CanyonTabletGrid({
  tiles,
  cols,
  foundTileIds,
  wrongFlashTileId,
  disabled,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  tileTestIdPrefix,
  boardTestId,
  onTapTile,
  t,
}: {
  tiles: readonly GlyphTile[];
  cols: number;
  foundTileIds: readonly string[];
  wrongFlashTileId: string | null;
  disabled: boolean;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  tileTestIdPrefix: string;
  boardTestId: string;
  onTapTile: (tileId: string) => void;
  t: BrioTheme;
}) {
  const foundSet = useMemo(() => new Set(foundTileIds), [foundTileIds]);
  const rows = useMemo(() => {
    const grouped: GlyphTile[][] = [];
    for (let i = 0; i < tiles.length; i += cols) {
      grouped.push(tiles.slice(i, i + cols));
    }
    return grouped;
  }, [cols, tiles]);

  const tabletGradId = `${gradientPrefix}-canyon`;
  const frameBorderColor =
    feedbackKind === 'completed'
      ? t.mint
      : feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(255, 179, 92, 0.34)'
          : '#D4A574';

  const frameLipColor =
    feedbackKind === 'completed'
      ? t.mintLip
      : feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#160E09'
          : '#A97442';

  const canyonTop = t.dark ? '#231A26' : '#F3DFC4';
  const canyonMid = t.dark ? '#1B192B' : '#EBD0AD';
  const canyonLow = t.dark ? '#15182C' : '#DFBC92';

  return (
    <View
      testID={boardTestId}
      style={[
        styles.tabletFrame,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          backgroundColor: canyonMid,
        },
      ]}>
      {/* Decorative carved sandstone relief behind tiles */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 320 260"
          preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={tabletGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={canyonTop} />
              <Stop offset="55%" stopColor={canyonMid} />
              <Stop offset="100%" stopColor={canyonLow} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={320} height={260} fill={`url(#${tabletGradId})`} />
          <Path
            d="M0 190 Q80 166 160 184 T320 176 L320 260 L0 260 Z"
            fill={t.dark ? '#B35714' : '#C67D3B'}
            opacity={t.dark ? 0.14 : 0.16}
          />
          <Path
            d="M0 226 Q110 206 220 224 T320 214 L320 260 L0 260 Z"
            fill={t.dark ? '#F59E0B' : '#9E561B'}
            opacity={t.dark ? 0.1 : 0.12}
          />
        </Svg>
      </View>

      <View style={styles.tabletGrid}>
        {rows.map((rowTiles, rIdx) => (
          <View key={`row-${rIdx}`} style={styles.tabletRow}>
            {rowTiles.map((tile) => {
              const isFound = foundSet.has(tile.id);
              const isWrongFlash = wrongFlashTileId === tile.id;

              const bgColor = isWrongFlash
                ? t.coral
                : isFound
                  ? t.mint
                  : t.dark
                    ? '#1F2A4D'
                    : '#FFFDF8';

              const borderColor = isWrongFlash
                ? '#FFE4E6'
                : isFound
                  ? '#A7F3D0'
                  : t.dark
                    ? 'rgba(255, 214, 153, 0.24)'
                    : '#E2C9A8';

              const lipColor = isWrongFlash
                ? t.coralLip
                : isFound
                  ? t.mintLip
                  : t.dark
                    ? '#0E152B'
                    : '#C5A47E';

              const glyphColor =
                isWrongFlash || isFound
                  ? '#FFFFFF'
                  : t.dark
                    ? '#F8FAFC'
                    : '#1F1B2E';

              return (
                <Pressable
                  key={tile.id}
                  testID={testId(GAME_ID, tileTestIdPrefix, String(tile.index))}
                  accessibilityRole="button"
                  accessibilityLabel={`Glyph ${tile.glyph}, row ${tile.row + 1} column ${tile.col + 1}`}
                  accessibilityState={{
                    selected: isFound,
                    disabled: disabled || isFound,
                  }}
                  disabled={disabled}
                  onPress={() => onTapTile(tile.id)}
                  style={({ pressed }) => [
                    styles.stoneTile,
                    {
                      backgroundColor: bgColor,
                      borderColor,
                      borderBottomColor: lipColor,
                      transform: [{ scale: pressed && !isFound ? 0.94 : 1 }],
                    },
                  ]}>
                  <Text
                    style={[
                      styles.stoneTileGlyph,
                      {
                        color: glyphColor,
                        fontFamily: BrioFonts.monoBold,
                        fontSize: cols >= 5 ? 21 : 23,
                      },
                    ]}>
                    {tile.glyph}
                  </Text>
                  {isFound ? (
                    <View
                      style={[
                        styles.foundCheckBadge,
                        { pointerEvents: 'none' },
                      ]}>
                      <Check size={10} color="#FFFFFF" strokeWidth={3.2} />
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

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
 * Interactive 2×3 mini-tablet of `p / q / b / d` inside `<TutorialFrame>`:
 * tap both `b` tiles to complete.
 */
function GlyphSweepTutorial({
  onComplete,
  onSkip,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  t: BrioTheme;
}) {
  const [foundIds, setFoundIds] = useState<readonly string[]>([]);
  const [wrongTile, setWrongTile] = useState<GlyphTile | null>(null);
  const [wrongSeq, setWrongSeq] = useState(0);

  const isDone = foundIds.length >= TUTORIAL_TARGET_COUNT;

  useGameTimeout(
    wrongTile !== null,
    () => {
      setWrongTile(null);
    },
    WRONG_FLASH_MS,
    `tut-wrong-${wrongSeq}`,
  );

  const handleTap = useCallback(
    (tileId: string) => {
      if (isDone) return;
      const tapped = TUTORIAL_TILES.find((entry) => entry.id === tileId);
      if (!tapped || foundIds.includes(tapped.id)) return;

      if (tapped.isTarget) {
        const nextFound = [...foundIds, tapped.id];
        setFoundIds(nextFound);
        setWrongTile(null);
        liveAudioHaptics.feedback(
          nextFound.length >= TUTORIAL_TARGET_COUNT ? 'success' : 'correct',
        );
      } else {
        setWrongTile(tapped);
        setWrongSeq((s) => s + 1);
        liveAudioHaptics.feedback('wrong');
      }
    },
    [foundIds, isDone],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (isDone) {
      return {
        status: 'correct',
        message: 'Tablet cleared! Tap every matching target glyph and dodge distractors.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    if (wrongTile !== null) {
      return {
        status: 'wrong',
        message: `That's "${wrongTile.glyph}" — tap every "b" tile on the tablet.`,
      };
    }
    return null;
  }, [isDone, onComplete, wrongTile]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <TargetPlaque
        targets={TUTORIAL_TARGETS}
        foundCount={foundIds.length}
        targetCount={TUTORIAL_TARGET_COUNT}
        timerProgress={1}
        timerUrgent={false}
        showTimer={false}
        plaqueTestId={testId(GAME_ID, 'tutorial-plaque')}
        progressTestId={testId(GAME_ID, 'tutorial-progress')}
        targetTestIdPrefix="tutorial-target"
        t={t}
      />

      <CanyonTabletGrid
        tiles={TUTORIAL_TILES}
        cols={3}
        foundTileIds={foundIds}
        wrongFlashTileId={wrongTile?.id ?? null}
        disabled={isDone}
        feedbackKind={isDone ? 'completed' : null}
        pointsEarned={180}
        gradientPrefix="tutorial-glyph"
        tileTestIdPrefix="tutorial-tile"
        boardTestId={testId(GAME_ID, 'tutorial-board')}
        onTapTile={handleTap}
        t={t}
      />
    </TutorialFrame>
  );
}

export default function GlyphSweepScreen(props: GlyphSweepScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    glyphSweepReducer,
    undefined,
    createInitialGlyphSweepState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof glyphSweepReducer>[1]) => {
      const current = stateRef.current;
      const next = glyphSweepReducer(current, action);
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

  const [boardScale] = useState(() => new Animated.Value(1));

  const currentRound: GlyphRound | null = state.rounds[state.roundIndex] ?? null;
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

  // Brief coral flash reset after a distractor tap.
  useGameTimeout(
    state.phase === 'playing' && !state.paused && state.wrongFlashTileId !== null,
    () => {
      applyAction({ type: 'clear-wrong-flash' });
    },
    WRONG_FLASH_MS,
    `wrong-${state.roundIndex}-${state.wrongFlashSeq}`,
  );

  // Pause-safe beat before loading the next tablet round.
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
          minTiles: state.config.minTiles,
          maxTiles: state.config.maxTiles,
          maxTargetGlyphs: state.config.maxTargetGlyphs,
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
          hits: state.stats.hits,
          totalTargets: state.stats.totalTargets,
          falseAlarms: state.stats.falseAlarms,
          missedTargets: state.stats.missedTargets,
          completionRate: finalSummary.completionRate,
          precision: finalSummary.precision,
          hitRate: finalSummary.hitRate,
          meanRoundMs: finalSummary.meanRoundMs,
          meanHitIntervalMs: finalSummary.meanHitIntervalMs,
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

  const handleTapTile = useCallback(
    (tileId: string) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const prevFalseAlarms = current.roundFalseAlarms;
      const next = applyAction({ type: 'tap-tile', tileId, nowMs: clock.now() });
      if (next === null) return;
      if (next.roundFalseAlarms > prevFalseAlarms) {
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
        <GlyphSweepTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          <TargetPlaque
            targets={currentRound.targets}
            foundCount={state.foundTileIds.length}
            targetCount={currentRound.targetCount}
            timerProgress={timerProgress}
            timerUrgent={timerUrgent}
            showTimer
            plaqueTestId={testId(GAME_ID, 'target-plaque')}
            progressTestId={testId(GAME_ID, 'found-progress')}
            timerTestId={testId(GAME_ID, 'round-timer-bar')}
            targetTestIdPrefix="target-glyph"
            t={t}
          />

          <Animated.View style={{ transform: [{ scale: boardScale }] }}>
            <CanyonTabletGrid
              tiles={currentRound.tiles}
              cols={currentRound.cols}
              foundTileIds={state.foundTileIds}
              wrongFlashTileId={state.wrongFlashTileId}
              disabled={state.phase !== 'playing' || state.paused}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix={`play-round-${state.roundIndex}`}
              tileTestIdPrefix="tile"
              boardTestId={testId(GAME_ID, 'board')}
              onTapTile={handleTapTile}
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
            label="Tablets cleared"
            value={`${state.stats.roundsCompleted}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'result-rounds')}
          />
          <StatRow
            label="Precision"
            value={`${Math.round(summary.precision * 100)}%`}
            testID={testId(GAME_ID, 'result-precision')}
          />
          <StatRow
            label="Avg sweep time"
            value={formatSeconds(summary.meanRoundMs)}
            testID={testId(GAME_ID, 'result-mean-round')}
          />
          <StatRow
            label="False alarms"
            value={String(state.stats.falseAlarms)}
            testID={testId(GAME_ID, 'result-false-alarms')}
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
  plaqueFrame: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  plaqueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  targetCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  findTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  findTagText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  targetMedallions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  targetMedallion: {
    minWidth: 38,
    height: 38,
    paddingHorizontal: 10,
    borderRadius: 11,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetMedallionText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
  },
  progressPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  progressPillText: {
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
  tabletFrame: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    borderRadius: 22,
    borderWidth: 2,
    borderBottomWidth: 4,
    padding: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  tabletGrid: {
    gap: 7,
  },
  tabletRow: {
    flexDirection: 'row',
    gap: 7,
  },
  stoneTile: {
    flex: 1,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: TILE_MIN_HEIGHT,
    borderRadius: 12,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  stoneTileGlyph: {
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  foundCheckBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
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
});
