/**
 * SpeedScreen — the Reaction Time game (precision-reaction variant).
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Reaction-Time-specific — the GO-signal timer, the
 * reaction-window timeout, trigger handling (including NO-GO withhold
 * trials), and the scoring/persistence pipeline.
 *
 * The route (`app/game/[id].tsx`) renders this component with no props; every
 * prop is an optional injection seam for deterministic tests.
 *
 * Timing contract (constitution §20): all gameplay timing uses the injected
 * `Clock` (default `systemClock`, monotonic). The GO timer is a wall-clock
 * `setTimeout` for the seeded delay, but the GO signal's timestamp (`goAtMs`)
 * is captured from the monotonic clock at the moment the timer actually fires,
 * and the reaction time is `clock.now() - goAtMs` at tap time — so timer
 * jitter can never inflate or deflate a measured reaction, and the same
 * measurement works identically on 60 Hz and 120 Hz displays (the displayed
 * signal and the measured timestamp share one event).
 *
 * Pause semantics: pausing freezes both timers. Resuming continues each
 * active window from its remaining budget and shifts the monotonic GO origin
 * by the paused span, so a pause can neither grant extra response time nor
 * manufacture reaction time. The trigger is covered by the opaque
 * `PauseOverlay` and hidden from the accessibility tree while paused.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import {
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
} from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { ThemedText } from '@/components/themed-text';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { GameButton, StatRow } from '@/components/game-ui';
import { Elevation, Spacing } from '@/constants/theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';

import { VerdictCue } from './components/verdict-cue';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import { sessionChallengeRating, speedParamsFromProfile } from './difficulty';
import { gameDefinition } from './game-definition';
import { createSpeedQaForceStateHooks, createSpeedTutorialLifecycle } from './hooks';
import { speedGameReducer } from './reducer';
import { normalizeSpeedResult } from './scoring';
import {
  buildSessionRecord,
  buildSpeedRawResult,
  dbSessionPersister,
  persistSpeedSession,
} from './session';
import type { SessionPersistence } from './session';
import { GAME_ID, createInitialSpeedState } from './types';
import type { SpeedAction, SpeedRoundStamp } from './types';
import { SCORING_VERSION } from './versions';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

const BEACON_SVG_SIZE = 236;
const BEACON_CENTER = BEACON_SVG_SIZE / 2;
const BEACON_OUTER_R = 110;
const BEACON_MID_R = 95;
const BEACON_INNER_R = 82;
const BEACON_LENS_SIZE = 152;

const BEACON_TICKS = Array.from({ length: 16 }, (_, i) => {
  const angle = (i * 22.5 * Math.PI) / 180;
  const isCardinal = i % 4 === 0;
  return {
    x1: BEACON_CENTER + Math.cos(angle) * (isCardinal ? 84 : 92),
    y1: BEACON_CENTER + Math.sin(angle) * (isCardinal ? 84 : 92),
    x2: BEACON_CENTER + Math.cos(angle) * (isCardinal ? 111 : 104),
    y2: BEACON_CENTER + Math.sin(angle) * (isCardinal ? 111 : 104),
    isCardinal,
  };
});

/**
 * BeaconSignalPad — Sculptural Coral Currents Lighthouse Signal Arena.
 *
 * Rich deep lagoon standby state that erupts into radiant emerald-turquoise
 * (`#19946E` / `#22D3C5`) on GO and crisp crimson-coral on NO-GO HOLD, with
 * physical 3D underside depth, luminous outer ring halo, and zero-leak
 * byte-identical standby visuals/a11y across Go and No-Go trials.
 */
const BeaconSignalPad = memo(function BeaconSignalPad({
  active,
  hold = false,
  disabled = false,
  onPress,
  testID,
}: {
  active: boolean;
  hold?: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
}) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const pressInHandledRef = useRef(false);

  const [coreScale] = useState(() => new Animated.Value(1));
  const [pressAnim] = useState(() => new Animated.Value(0));
  const [pulseA] = useState(() => new Animated.Value(0));
  const [pulseB] = useState(() => new Animated.Value(0));
  const [shockScale] = useState(() => new Animated.Value(0.86));
  const [shockOpacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    pressInHandledRef.current = false;
  }, [active, hold]);

  useEffect(() => {
    if (reducedMotion || disabled) {
      coreScale.setValue(1);
      pulseA.setValue(0);
      pulseB.setValue(0);
      shockScale.setValue(1);
      shockOpacity.setValue(0);
      return;
    }

    if (!active) {
      shockOpacity.setValue(0);
      coreScale.setValue(1);
      pulseA.setValue(0);
      pulseB.setValue(0);

      const waveA = Animated.loop(
        Animated.timing(pulseA, {
          toValue: 1,
          duration: 2200,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      );
      const waveB = Animated.loop(
        Animated.sequence([
          Animated.delay(1100),
          Animated.timing(pulseB, {
            toValue: 1,
            duration: 2200,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
      );
      const breathe = Animated.loop(
        Animated.sequence([
          Animated.timing(coreScale, {
            toValue: 1.025,
            duration: 1100,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(coreScale, {
            toValue: 0.99,
            duration: 1100,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
      );

      waveA.start();
      waveB.start();
      breathe.start();
      return () => {
        waveA.stop();
        waveB.stop();
        breathe.stop();
      };
    }

    coreScale.setValue(0.9);
    shockScale.setValue(0.86);
    shockOpacity.setValue(0.85);
    const reveal = Animated.parallel([
      Animated.spring(coreScale, {
        toValue: 1,
        friction: 5.8,
        tension: 300,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shockScale, {
        toValue: 1.46,
        duration: 360,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shockOpacity, {
        toValue: 0,
        duration: 360,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    reveal.start();
    return () => {
      reveal.stop();
    };
  }, [active, disabled, reducedMotion, coreScale, pulseA, pulseB, shockScale, shockOpacity]);

  // Byte-identical wait state across Go and No-Go trials (PR-15).
  const isGo = active && !hold;
  const isHold = active && hold;

  const arenaBg = isGo
    ? '#0F6B54'
    : isHold
      ? '#7A2030'
      : t.dark
        ? '#081F2D'
        : '#0B2C3B';
  const arenaBorder = isGo
    ? '#22D3C5'
    : isHold
      ? '#FF7E8A'
      : 'rgba(34, 211, 197, 0.34)';
  const arenaLip = isGo
    ? '#084234'
    : isHold
      ? '#4A101B'
      : '#04141D';
  const arenaShadow = isGo
    ? '0 14px 32px rgba(25, 148, 110, 0.42)'
    : isHold
      ? '0 14px 32px rgba(214, 66, 87, 0.38)'
      : '0 14px 30px rgba(4, 22, 34, 0.34)';

  const haloBorder = isGo
    ? 'rgba(34, 211, 197, 0.52)'
    : isHold
      ? 'rgba(255, 134, 148, 0.48)'
      : 'rgba(34, 211, 197, 0.24)';
  const haloBg = isGo
    ? 'rgba(34, 211, 197, 0.16)'
    : isHold
      ? 'rgba(232, 74, 95, 0.18)'
      : 'rgba(14, 151, 168, 0.12)';

  const ringStroke = isGo ? '#22D3C5' : isHold ? '#FF8A96' : '#38C8D4';
  const lensFill = isGo ? '#19946E' : isHold ? '#D64257' : '#12495C';
  const lensBorder = isGo ? '#6FF7E8' : isHold ? '#FFB2BC' : 'rgba(104, 226, 236, 0.46)';
  const lensLip = isGo ? '#0D5E45' : isHold ? '#8E2032' : '#082733';

  const pulseAScale = pulseA.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.44] });
  const pulseAOpacity = pulseA.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 0.44, 0] });
  const pulseBScale = pulseB.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.44] });
  const pulseBOpacity = pulseB.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 0.32, 0] });

  const domePressY = pressAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 3] });
  const domePressScale = pressAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0.96] });

  const handlePressIn = () => {
    pressInHandledRef.current = true;
    if (!reducedMotion && !disabled) {
      Animated.timing(pressAnim, {
        toValue: 1,
        duration: 45,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    }
    onPress();
  };

  const handlePressOut = () => {
    if (reducedMotion) {
      pressAnim.setValue(0);
      return;
    }
    Animated.spring(pressAnim, {
      toValue: 0,
      stiffness: 420,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  };

  const handlePress = () => {
    if (pressInHandledRef.current) {
      pressInHandledRef.current = false;
      return;
    }
    onPress();
  };

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={
        isGo ? 'GO — tap now' : isHold ? 'NO-GO — do not tap' : 'Wait for signal'
      }
      accessibilityState={{ disabled, busy: false }}
      disabled={disabled}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      style={[
        styles.beaconArena,
        {
          backgroundColor: arenaBg,
          borderColor: arenaBorder,
          borderBottomColor: arenaLip,
          boxShadow: arenaShadow,
          opacity: disabled ? 0.55 : 1,
        },
      ]}>
      {/* Top luminous lighthouse cornice highlight */}
      <View
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.arenaSpecularBar,
          {
            pointerEvents: 'none',
            backgroundColor: isGo
              ? 'rgba(130, 255, 240, 0.55)'
              : isHold
                ? 'rgba(255, 175, 184, 0.48)'
                : 'rgba(116, 232, 240, 0.24)',
          },
        ]}
      />

      {/* Crisp outer ring halo */}
      <View
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.outerHaloRing,
          {
            pointerEvents: 'none',
            backgroundColor: haloBg,
            borderColor: haloBorder,
          },
        ]}
      />

      {/* Wait-phase concentric lagoon sonar pulses */}
      {!active ? (
        <>
          <Animated.View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.pulseRing,
              {
                pointerEvents: 'none',
                borderColor: '#22D3C5',
                opacity: pulseAOpacity,
                transform: [{ scale: pulseAScale }],
              },
            ]}
          />
          <Animated.View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.pulseRing,
              {
                pointerEvents: 'none',
                borderColor: '#67E8F9',
                opacity: pulseBOpacity,
                transform: [{ scale: pulseBScale }],
              },
            ]}
          />
        </>
      ) : null}

      {/* Eruption shockwave ring on GO / HOLD */}
      {active ? (
        <Animated.View
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.shockwave,
            {
              pointerEvents: 'none',
              borderColor: isGo ? '#22D3C5' : '#FF8A96',
              opacity: shockOpacity,
              transform: [{ scale: shockScale }],
            },
          ]}
        />
      ) : null}

      {/* Concentric lighthouse lens reticle & compass ticks */}
      <Animated.View
        importantForAccessibility="no-hide-descendants"
        style={[
          StyleSheet.absoluteFill,
          styles.centerLayer,
          { pointerEvents: 'none', transform: [{ scale: coreScale }] },
        ]}>
        <Svg
          testID={`${testID}.tension-ring`}
          width={BEACON_SVG_SIZE}
          height={BEACON_SVG_SIZE}
          viewBox={`0 0 ${BEACON_SVG_SIZE} ${BEACON_SVG_SIZE}`}>
          <Circle
            cx={BEACON_CENTER}
            cy={BEACON_CENTER}
            r={BEACON_OUTER_R}
            stroke={ringStroke}
            strokeOpacity={active ? 0.62 : 0.28}
            strokeWidth={isHold ? 2.5 : 1.75}
            strokeDasharray={isHold ? '12 8' : active ? undefined : '6 10'}
            fill="none"
          />
          <Circle
            cx={BEACON_CENTER}
            cy={BEACON_CENTER}
            r={BEACON_MID_R}
            stroke={ringStroke}
            strokeOpacity={active ? 0.92 : 0.48}
            strokeWidth={isHold ? 3 : isGo ? 2.75 : 2}
            strokeDasharray={isHold ? '16 10' : active ? undefined : '44 14'}
            strokeLinecap="round"
            fill="none"
          />
          <Circle
            cx={BEACON_CENTER}
            cy={BEACON_CENTER}
            r={BEACON_INNER_R}
            stroke={ringStroke}
            strokeOpacity={active ? 0.56 : 0.24}
            strokeWidth={1.25}
            fill="none"
          />
          {BEACON_TICKS.map((tick, idx) => (
            <Line
              key={idx}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke={ringStroke}
              strokeOpacity={isGo ? 0.88 : tick.isCardinal ? 0.56 : 0.24}
              strokeWidth={isGo ? (tick.isCardinal ? 2.75 : 1.6) : tick.isCardinal ? 1.8 : 1}
              strokeLinecap="round"
            />
          ))}
        </Svg>
      </Animated.View>

      {/* Sculptural 3D central lighthouse signal lens */}
      <Animated.View
        style={[
          styles.lensSlot,
          {
            transform: [{ scale: coreScale }],
          },
        ]}>
        <Animated.View
          style={[
            styles.lensDome,
            {
              backgroundColor: lensFill,
              borderColor: lensBorder,
              borderBottomColor: lensLip,
              boxShadow: isGo
                ? '0 0 28px rgba(34, 211, 197, 0.58)'
                : isHold
                  ? '0 0 26px rgba(232, 74, 95, 0.52)'
                  : '0 6px 18px rgba(3, 18, 28, 0.45)',
              transform: [{ translateY: domePressY }, { scale: domePressScale }],
            },
          ]}>
          {/* Glass Fresnel crown sheen */}
          <View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.lensCrownSheen,
              {
                pointerEvents: 'none',
                backgroundColor: isGo
                  ? 'rgba(182, 255, 245, 0.34)'
                  : isHold
                    ? 'rgba(255, 214, 220, 0.28)'
                    : 'rgba(130, 232, 242, 0.18)',
              },
            ]}
          />
          {isGo ? (
            <>
              <View style={styles.goEyebrowPill}>
                <Text style={styles.goEyebrow}>SIGNAL ON</Text>
              </View>
              <Text style={styles.goMainWord}>TAP NOW</Text>
            </>
          ) : isHold ? (
            <>
              <Text style={styles.hazardX}>✕</Text>
              <Text style={styles.holdWord}>HOLD</Text>
            </>
          ) : (
            <>
              <Text style={styles.waitWord}>WAIT…</Text>
              <View style={styles.waitSubPill}>
                <Text style={styles.waitSubLabel}>HOLD STILL</Text>
              </View>
            </>
          )}
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
});

export interface SpeedScreenProps {
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  clock?: Clock;
  /** Injectable tutorial persistence (tests); defaults to an in-memory store. */
  tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  sessionSeed?: string | number;
  /** Injectable session persister (tests); defaults to the db layer. */
  persistSession?: SessionPersistence;
  /** Injectable XP/rating hook; defaults to the shared pipeline-backed hook. */
  xpHook?: XpRatingHook;
}

export default function SpeedScreen(props: SpeedScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const bt = useBrioTheme();
  const [state, dispatch] = useReducer(speedGameReducer, undefined, createInitialSpeedState);

  const stateRef = useRef(state);
  const pauseStartedAtRef = useRef<number | null>(null);
  // Keep a ref of the latest state for event handlers (timers, guards).
  useEffect(() => {
    stateRef.current = state;
  });

  const applyGameplayAction = useCallback((action: SpeedAction) => {
    const current = stateRef.current;
    const next = speedGameReducer(current, action);
    // Claim before React renders: queued native work observes the transition.
    stateRef.current = next;
    dispatch(action);
    return next;
  }, []);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'wait' || current.phase === 'go' || current.phase === 'roundResult') &&
        !current.paused
      );
    },
    onPause: () => {
      pauseStartedAtRef.current = clock.now();
      applyGameplayAction({ type: 'pause' });
    },
  });
  const sessionStatus = session.status;

  const tutorial = useMemo(() => createSpeedTutorialLifecycle(tutorialStore), [tutorialStore]);
  const qaHooks = useMemo(() => createSpeedQaForceStateHooks(dispatch), [dispatch]);

  const params = state.profile !== null ? speedParamsFromProfile(state.profile) : null;
  const rounds = params?.rounds ?? 10;
  const timeoutMs = params?.timeoutMs ?? 2200;
  const falseStartBudget = params?.falseStartBudget ?? 1;
  const inSession =
    state.phase === 'wait' || state.phase === 'go' || state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;

  const liveStamp = useMemo<SpeedRoundStamp>(() => ({
    sessionId: state.sessionId, roundIndex: state.roundIndex, inputEpoch: state.inputEpoch,
  }), [state.sessionId, state.roundIndex, state.inputEpoch]);

  // ---- Committed presentation onset: anchor `goAtMs` to the exact monotonic
  // timestamp when the GO/HOLD stimulus finishes committing to the screen.
  useLayoutEffect(() => {
    if (state.phase !== 'go' || state.paused || state.goOnsetCommitted) {
      return;
    }
    if (sessionStatus() !== 'active') return;
    applyGameplayAction({
      type: 'commit-go-onset',
      goAtMs: clock.now(),
      stamp: liveStamp,
    });
  }, [state.phase, state.paused, state.goOnsetCommitted, clock, liveStamp, applyGameplayAction, sessionStatus]);

  // Capture this exact window, including its pause epoch. clearTimeout alone
  // cannot retract a native callback already queued for delivery to JS.
  useEffect(() => {
    if (state.paused || (state.phase !== 'wait' && state.phase !== 'go')) return;
    const deadlineMs = state.phase === 'wait'
      ? (state.waitAtMs ?? clock.now()) + state.delayMs
      : (state.goAtMs ?? clock.now()) + timeoutMs;
    const phase = state.phase;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled || sessionStatus() !== 'active') return;
      if (phase === 'wait') {
        applyGameplayAction({ type: 'go', goAtMs: clock.now(), stamp: liveStamp });
      } else {
        applyGameplayAction({ type: 'round-timeout', nowMs: clock.now(), stamp: liveStamp });
      }
    }, Math.ceil(Math.max(0, deadlineMs - clock.now())));
    return () => { cancelled = true; clearTimeout(timer); };
  }, [state.phase, state.paused, state.waitAtMs, state.delayMs, state.goAtMs, timeoutMs, clock, liveStamp, applyGameplayAction, sessionStatus]);

  // ---- First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // ---- Session finalization: complete the lifecycle, run the SDK scoring
  // pipeline (raw → normalized → XP hook), and persist atomically.
  // `claimFinalize()` guards against double submission (once per session).
  useEffect(() => {
    if (
      state.phase !== 'results' ||
      !session.claimFinalize() ||
      state.profile === null ||
      state.sessionId === null ||
      state.startedAtMs === null
    ) {
      return;
    }

    session.completeIfActive();
    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs, completedAtMs } = session.completionWallClock(state.startedAtMs);
    const difficulty = state.difficulty ?? 'normal';
    const resolvedParams = speedParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      state.delayMinMs,
    );

    const raw = buildSpeedRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });
    const context = { gameId: GAME_ID, difficulty, durationMs: activeDurationMs };
    const normalized = normalizeSpeedResult(raw, context);
    const xp = xpHook.computeXp(normalized, context);
    xpHook.computeRatingDeltas(normalized, context);

    dispatch({
      type: 'session-finalized',
      xp,
      normalized: normalized.value,
      activeDurationMs,
      pausedDurationMs,
      completedAtMs,
    });

    const record = buildSessionRecord({
      sessionId: state.sessionId,
      rawResult: raw,
      difficulty: { ...state.profile, challengeRating },
      normalized,
      xp,
      startedAtMs,
      completedAtMs,
      activeDurationMs,
    });
    dispatch({ type: 'persistence-started' });
    void persistSpeedSession(record, persistSession).then((outcome) => {
      if (!session.isCurrentSession(record.id)) return;
      if (outcome.ok) {
        dispatch({ type: 'persistence-succeeded' });
        const co = outcome.result.completionOutcome;
        if (co) {
          dispatch({
            type: 'completion-outcome-received',
            xp: co.xp,
            currency: co.currency,
            deltas: co.deltas,
          });
        }
      } else {
        dispatch({ type: 'persistence-failed', message: String(outcome.error) });
      }
    });
  }, [
    state.phase,
    state.profile,
    state.sessionId,
    state.startedAtMs,
    state.seed,
    state.stats,
    state.delayMinMs,
    state.forced,
    state.difficulty,
    session,
    xpHook,
    persistSession,
  ]);

  // ---- Session controls (mechanics live here; mechanics-free plumbing does not).
  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    if (session.resumeIfPaused()) {
      const pausedMs =
        pauseStartedAtRef.current === null
          ? 0
          : Math.max(0, clock.now() - pauseStartedAtRef.current);
      pauseStartedAtRef.current = null;
      applyGameplayAction({ type: 'resume', pausedMs });
    }
  }, [clock, session, applyGameplayAction]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleTrigger = useCallback((stamp: SpeedRoundStamp) => {
    const current = stateRef.current;
    if (current.paused || sessionStatus() !== 'active') {
      return;
    }
    if (current.phase === 'wait') {
      // False start: tapped before the GO signal. Resolve through the same pure
      // transition the dispatch below commits so the sensory feedback derives
      // from the reducer's outcome, not from tap optimism (R4).
      const action = { type: 'false-start' as const, stamp };
      const next = applyGameplayAction(action);
      if (next.stats.falseStarts > current.stats.falseStarts) {
        liveAudioHaptics.playSfx('speed-false-start');
        liveAudioHaptics.haptic('warning');
      }
      return;
    }
    if (current.phase !== 'go' || current.goAtMs === null) {
      return;
    }
    // Valid reaction, measured with the monotonic clock against the moment the
    // GO signal was displayed.
    const rtMs = clock.now() - current.goAtMs;
    if (rtMs < 0) {
      return; // monotonic-clock invariant; never negative in practice
    }
    const action = { type: 'tap' as const, rtMs, stamp };
    const next = applyGameplayAction(action);
    if (next === current) {
      // Authoritative rejection (e.g. a tap past the response window): the
      // expiry timer owns the resolution, so no feedback may present here.
      return;
    }
    if (next.stats.falseStarts > current.stats.falseStarts) {
      // NO-GO tap (within or over budget): the reducer applies the
      // false-start-class penalty; feedback matches the mistake, not speed.
      liveAudioHaptics.playSfx('speed-false-start');
      liveAudioHaptics.haptic('warning');
      return;
    }
    liveAudioHaptics.playSfx('speed-trigger');
    liveAudioHaptics.haptic(rtMs <= (params?.passMs ?? 600) ? 'success' : 'warning');
  }, [clock, applyGameplayAction, params, sessionStatus]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'intro' && current.phase !== 'results') return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    applyGameplayAction({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
      nowMs: clock.now(),
    });
  }, [session, sessionSeed, applyGameplayAction, clock]);

  const handleRestart = handleStart;

  // ---- Tutorial controls.
  const openTutorial = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial, dispatch]);

  const completeTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const skipTutorial = useCallback(() => {
    tutorial.skipForQa(GAME_ID); // dev-only (assertDevOnly inside)
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const falseStartsLeft = Math.max(0, falseStartBudget - state.stats.falseStarts);
  const reactionMs =
    state.stats.medianReactionMs !== null ? `${Math.round(state.stats.medianReactionMs)} ms` : '—';
  const lastReactionMs =
    (state.roundOutcome === 'passed' || state.roundOutcome === 'failed') &&
    state.stats.reactions.length > 0
      ? state.stats.reactions[state.stats.reactions.length - 1]
      : null;

  const isFalseStartOutcome =
    state.roundOutcome === 'false-start' || state.roundOutcome === 'no-go-false-start';
  const isSuccessOutcome =
    state.roundOutcome === 'passed' || state.roundOutcome === 'withheld';

  const resultArenaStyle = isSuccessOutcome
    ? {
        backgroundColor: bt.dark ? 'rgba(13, 62, 52, 0.88)' : 'rgba(230, 250, 245, 0.96)',
        borderColor: '#22D3C5',
        borderBottomColor: '#117456',
        barColor: '#22D3C5',
        shadow: bt.dark
          ? '0 14px 32px rgba(10, 88, 72, 0.42)'
          : '0 12px 28px rgba(25, 148, 110, 0.18)',
      }
    : isFalseStartOutcome
      ? {
          backgroundColor: bt.dark ? 'rgba(78, 30, 32, 0.88)' : 'rgba(255, 240, 232, 0.96)',
          borderColor: '#E86A42',
          borderBottomColor: '#A83226',
          barColor: '#E86A42',
          shadow: bt.dark
            ? '0 14px 32px rgba(168, 50, 38, 0.42)'
            : '0 12px 28px rgba(222, 84, 62, 0.2)',
        }
      : {
          backgroundColor: bt.dark ? 'rgba(66, 44, 18, 0.86)' : 'rgba(255, 246, 229, 0.96)',
          borderColor: bt.amber,
          borderBottomColor: bt.amberLip,
          barColor: bt.amber,
          shadow: bt.dark
            ? '0 14px 32px rgba(153, 90, 14, 0.36)'
            : '0 12px 28px rgba(212, 126, 30, 0.16)',
        };

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={gameDefinition.description}
      view={view}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) => dispatch({ type: 'select-difficulty', level })}
      onStart={handleStart}
      onHelp={openTutorial}
      onPause={pauseSession}
      onResume={resumeSession}
      onQuit={quitToLibrary}
      interceptBack={inSession}
      header={
        <ThemedText
          type="subtitle"
          testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))} themeColor="stageInk">
          Round {state.roundIndex + 1}/{rounds}
        </ThemedText>
      }
      score={String(state.stats.score)}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      qaPanel={
        <QaPanel
          onForceWin={qaHooks.forceWin}
          onForceLose={qaHooks.forceLose}
          onForceTimeout={qaHooks.forceTimeout}
        />
      }
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession ? (
        <>
          {state.phase === 'wait' ? (
            <View style={styles.section}>
              <View
                style={[
                  styles.beaconHeaderCard,
                  {
                    backgroundColor: bt.dark ? 'rgba(9, 34, 48, 0.84)' : 'rgba(232, 248, 250, 0.92)',
                    borderColor: bt.dark ? 'rgba(34, 211, 197, 0.32)' : '#B2E4EC',
                    borderBottomColor: bt.dark ? '#061B26' : '#8AD0DC',
                  },
                ]}>
                <ThemedText
                  type="bodyLarge"
                  themeColor="text"
                  style={styles.statusHeadline}
                  accessibilityLabel={
                    params !== null && params.noGoProbability > 0
                      ? 'Wait for green — hold on red X'
                      : 'Wait for green — tap fast'
                  }
                  testID={testId(GAME_ID, 'wait-status')}>
                  {params !== null && params.noGoProbability > 0
                    ? 'Wait for green — hold on red ✕'
                    : 'Wait for green — tap fast'}
                </ThemedText>
                <View style={styles.falseStartRow}>
                  <View
                    importantForAccessibility="no-hide-descendants"
                    style={[
                      styles.beaconPip,
                      { backgroundColor: falseStartsLeft > 0 ? '#22D3C5' : bt.coral },
                    ]}
                  />
                  <ThemedText
                    type="caption"
                    themeColor="textSecondary"
                    style={styles.tabularMeta}
                    testID={testId(GAME_ID, 'false-starts-left')}>
                    False starts left: {falseStartsLeft}
                  </ThemedText>
                </View>
              </View>
              <BeaconSignalPad
                active={false}
                testID={testId(GAME_ID, 'trigger')}
                onPress={() => handleTrigger(liveStamp)}
              />
            </View>
          ) : null}

          {state.phase === 'go' ? (
            <View style={styles.section}>
              <View
                style={[
                  styles.signalBanner,
                  {
                    backgroundColor: state.isNoGoRound
                      ? bt.coralSoft
                      : bt.dark
                        ? 'rgba(18, 92, 74, 0.88)'
                        : 'rgba(222, 250, 242, 0.96)',
                    borderColor: state.isNoGoRound ? bt.coral : '#22D3C5',
                    borderBottomColor: state.isNoGoRound ? bt.coralLip : '#127356',
                  },
                ]}>
                <ThemedText
                  type="display"
                  themeColor={state.isNoGoRound ? 'dangerText' : 'text'}
                  style={[
                    styles.signalCallout,
                    !state.isNoGoRound && { color: bt.dark ? '#7CF7E6' : '#0E6B50' },
                  ]}
                  testID={testId(GAME_ID, state.isNoGoRound ? 'hold-status' : 'go-status')}>
                  {state.isNoGoRound ? 'HOLD!' : 'GO!'}
                </ThemedText>
              </View>
              <BeaconSignalPad
                active
                hold={state.isNoGoRound}
                testID={testId(GAME_ID, 'trigger')}
                onPress={() => handleTrigger(liveStamp)}
              />
            </View>
          ) : null}

          {state.phase === 'roundResult' ? (
            <View style={styles.section} testID={testId(GAME_ID, 'round-result')}>
              <View
                style={[
                  styles.resultArenaCard,
                  {
                    backgroundColor: resultArenaStyle.backgroundColor,
                    borderColor: resultArenaStyle.borderColor,
                    borderBottomColor: resultArenaStyle.borderBottomColor,
                    boxShadow: resultArenaStyle.shadow,
                  },
                ]}>
                {/* Top lighthouse beam rim */}
                <View
                  importantForAccessibility="no-hide-descendants"
                  style={[
                    styles.resultTopBeam,
                    { pointerEvents: 'none', backgroundColor: resultArenaStyle.barColor },
                  ]}
                />

                {/* Verdict cue: resolved from the reducer's outcome, never from
                the tap handler; fill + glyph badge + label + tabular ms readout. */}
                <VerdictCue outcome={state.roundOutcome} reactionTimeMs={lastReactionMs} />

                <ThemedText
                  type="headline"
                  themeColor={
                    state.roundOutcome === 'passed' || state.roundOutcome === 'withheld'
                      ? 'successText'
                      : state.roundOutcome === 'failed' || state.roundOutcome === 'no-go-false-start'
                        ? 'dangerText'
                        : 'warningText'
                  }
                  style={styles.resultTitle}
                  testID={testId(GAME_ID, `round-${state.roundOutcome ?? 'failed'}`)}>
                  {state.roundOutcome === 'passed'
                    ? 'Fast!'
                    : state.roundOutcome === 'withheld'
                      ? 'Held!'
                      : state.roundOutcome === 'no-go-false-start'
                        ? "Don't tap!"
                        : state.roundOutcome === 'failed'
                          ? 'Too slow'
                          : state.roundOutcome === 'false-start'
                            ? 'False start!'
                            : 'No reaction'}
                </ThemedText>

                <View
                  style={[
                    styles.telemetryReadoutPlaque,
                    {
                      backgroundColor: bt.cardGlassStrong,
                      borderColor: hexAlpha(resultArenaStyle.barColor, bt.dark ? 0.36 : 0.3),
                    },
                  ]}>
                  <ThemedText
                    type="bodyLarge"
                    themeColor="text"
                    style={
                      lastReactionMs !== null ? styles.tabularReactionHero : styles.resultDetailCopy
                    }
                    testID={testId(GAME_ID, 'reaction-ms')}>
                    {state.roundOutcome === 'passed' || state.roundOutcome === 'failed'
                      ? `Reaction ${Math.round(state.stats.reactions[state.stats.reactions.length - 1])} ms`
                      : state.roundOutcome === 'withheld'
                        ? 'You held still on the ✕ signal — nicely done.'
                        : state.roundOutcome === 'no-go-false-start'
                          ? 'That signal asked you to hold — it costs a false start.'
                          : state.roundOutcome === 'false-start'
                            ? 'You tapped before the signal — the round is lost.'
                            : 'The signal went unanswered.'}
                  </ThemedText>
                </View>

                {/* Prompt recap: the live GO/HOLD signal is transient by mechanic,
                so the result card keeps the task visible under the verdict (R3). */}
                <ThemedText
                  type="caption"
                  themeColor="textSecondary"
                  style={styles.promptRecap}
                  testID={testId(GAME_ID, 'round-prompt')}>
                  {state.isNoGoRound
                    ? 'Prompt: hold — do not tap the ✕ signal'
                    : 'Prompt: tap the instant it turns green'}
                </ThemedText>

                {state.roundOutcome === 'passed' || state.roundOutcome === 'failed' ? (
                  <View
                    style={[
                      styles.bestTelemetryPill,
                      {
                        backgroundColor: bt.surfaceAlt,
                        borderColor: bt.border,
                      },
                    ]}>
                    <ThemedText
                      type="caption"
                      themeColor="textSecondary"
                      style={styles.tabularMeta}
                      testID={testId(GAME_ID, 'round-reaction')}>
                      Best so far:{' '}
                      {state.stats.bestReactionMs !== null
                        ? `${Math.round(state.stats.bestReactionMs)} ms`
                        : '—'}
                    </ThemedText>
                  </View>
                ) : null}
              </View>

              <GameButton
                testID={testId(GAME_ID, 'next-round')}
                label={isLastRound ? 'See results' : 'Next round'}
                style={styles.actionKeycap}
                onPress={() => applyGameplayAction({ type: 'next-round', nowMs: clock.now(), stamp: liveStamp })}
              />
            </View>
          ) : null}
        </>
      ) : null}

      {state.phase === 'results' ? (
        <GameResults
          reward={{
            xp: state.authoritativeXp ?? state.xp,
            coins: state.authoritativeCurrency ?? 0,
          }}
          gameId={GAME_ID}
          normalizedResult={state.normalized ?? undefined}
          // Campaign 055 resumption: only the aborted outcome keeps a
          // game-specific title; a normal completion falls through to the
          // shared honest performance band (state.normalized).
          title={state.stats.falseStartAborted ? 'Session ended early' : undefined}
          badge={
            state.stats.falseStartAborted ? (
              <ThemedText
                type="small"
                themeColor="stageWarn"
                testID={testId(GAME_ID, 'aborted-badge')}>
                Too many false starts
              </ThemedText>
            ) : undefined
          }
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          onRestart={handleRestart}
          onQuit={quitToLibrary}>
          {/* Count-up final score beside the existing rows; StatRows below
          (including the plain `score` row) stay as-is. */}
          <View style={styles.finalScore}>
            <ThemedText type="small" themeColor="textSecondary">
              Final score
            </ThemedText>
            <AnimatedNumber
              value={state.stats.score}
              type="numeralLg"
              themeColor="text"
              testID={testId(GAME_ID, 'score-final')}
            />
          </View>
          <StatRow
            label="Median reaction"
            value={reactionMs}
            testID={testId(GAME_ID, 'median-reaction')}
          />
          <StatRow
            label="Best reaction"
            value={
              state.stats.bestReactionMs !== null
                ? `${Math.round(state.stats.bestReactionMs)} ms`
                : '—'
            }
            testID={testId(GAME_ID, 'best-reaction')}
          />
          <StatRow
            label="Mean reaction"
            value={
              state.stats.meanReactionMs !== null
                ? `${Math.round(state.stats.meanReactionMs)} ms`
                : '—'
            }
            testID={testId(GAME_ID, 'mean-reaction')}
          />
          <StatRow
            label="Rounds passed"
            value={`${state.stats.roundsPassed}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'rounds-passed')}
          />
          {state.stats.noGoTrials > 0 ? (
            <StatRow
              label="✕ signals held"
              value={`${state.stats.noGoWithheld}/${state.stats.noGoTrials}`}
              testID={testId(GAME_ID, 'no-go-held')}
            />
          ) : null}
          <StatRow
            label="False starts"
            value={String(state.stats.falseStarts)}
            testID={testId(GAME_ID, 'false-starts')}
          />
          <StatRow
            label="XP"
            value={String(state.authoritativeXp ?? state.xp)}
            testID={testId(GAME_ID, 'xp')}
          />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.three,
    alignItems: 'center',
    width: '100%',
  },
  beaconHeaderCard: {
    width: '100%',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.four,
    paddingVertical: 12,
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 3,
  },
  statusHeadline: {
    textAlign: 'center',
  },
  falseStartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  beaconPip: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  tabularMeta: {
    fontFamily: BrioFonts.mono,
    fontVariant: ['tabular-nums'],
  },
  signalBanner: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: Spacing.four,
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
  },
  signalCallout: {
    letterSpacing: 1.6,
    textAlign: 'center',
  },
  beaconArena: {
    ...Elevation.raised,
    position: 'relative',
    width: '100%',
    minHeight: 276,
    borderRadius: 28,
    borderWidth: 1.5,
    borderBottomWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
    overflow: 'hidden',
  },
  arenaSpecularBar: {
    position: 'absolute',
    top: 0,
    left: 28,
    right: 28,
    height: 3,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  outerHaloRing: {
    position: 'absolute',
    width: 244,
    height: 244,
    borderRadius: 122,
    borderWidth: 2,
  },
  centerLayer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: BEACON_LENS_SIZE,
    height: BEACON_LENS_SIZE,
    borderRadius: BEACON_LENS_SIZE / 2,
    borderWidth: 2,
  },
  shockwave: {
    position: 'absolute',
    width: BEACON_LENS_SIZE,
    height: BEACON_LENS_SIZE,
    borderRadius: BEACON_LENS_SIZE / 2,
    borderWidth: 3,
  },
  lensSlot: {
    width: BEACON_LENS_SIZE,
    height: BEACON_LENS_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lensDome: {
    width: BEACON_LENS_SIZE,
    height: BEACON_LENS_SIZE,
    borderRadius: BEACON_LENS_SIZE / 2,
    borderWidth: 2,
    borderBottomWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    overflow: 'hidden',
  },
  lensCrownSheen: {
    position: 'absolute',
    top: 8,
    width: 72,
    height: 22,
    borderRadius: 12,
  },
  waitWord: {
    fontFamily: BrioFonts.display,
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: '#F2FEFF',
  },
  waitSubPill: {
    paddingHorizontal: 11,
    paddingVertical: 3.5,
    borderRadius: 999,
    backgroundColor: 'rgba(34, 211, 197, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(118, 240, 234, 0.35)',
  },
  waitSubLabel: {
    fontFamily: BrioFonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: '#C9FAFF',
  },
  goEyebrowPill: {
    paddingHorizontal: 11,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  goEyebrow: {
    fontFamily: BrioFonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.8,
    color: '#FFFFFF',
  },
  goMainWord: {
    fontFamily: BrioFonts.display,
    fontSize: 25,
    lineHeight: 29,
    fontWeight: '800',
    letterSpacing: 0.7,
    color: '#FFFFFF',
  },
  hazardX: {
    fontFamily: BrioFonts.display,
    fontSize: 42,
    lineHeight: 44,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  holdWord: {
    fontFamily: BrioFonts.mono,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 2.2,
    color: '#FFFFFF',
  },
  resultArenaCard: {
    position: 'relative',
    width: '100%',
    borderRadius: 28,
    borderWidth: 1.5,
    borderBottomWidth: 5,
    paddingHorizontal: Spacing.four,
    paddingTop: 18,
    paddingBottom: 18,
    alignItems: 'center',
    gap: 12,
    overflow: 'hidden',
  },
  resultTopBeam: {
    position: 'absolute',
    top: 0,
    left: 28,
    right: 28,
    height: 4,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  resultTitle: {
    textAlign: 'center',
  },
  telemetryReadoutPlaque: {
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: Spacing.three,
    borderRadius: 16,
    borderWidth: 1,
  },
  tabularReactionHero: {
    fontFamily: BrioFonts.monoBold,
    fontVariant: ['tabular-nums'],
    fontWeight: '800',
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  resultDetailCopy: {
    textAlign: 'center',
  },
  promptRecap: {
    textAlign: 'center',
  },
  bestTelemetryPill: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  actionKeycap: {
    alignSelf: 'stretch',
    borderRadius: 18,
    borderBottomWidth: 4,
  },
  finalScore: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
