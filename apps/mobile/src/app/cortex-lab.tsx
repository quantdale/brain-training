/**
 * CORTEX — Signal Lab (`/cortex-lab`).
 *
 * Unscored 3-mode cognitive sandbox (TRACE, PULSE, CHROMA). Never writes to
 * canonical SQLite ledgers or domain ratings.
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  ArrowLeft,
  Flame,
  Grid3X3,
  Palette,
  Radar,
  RotateCcw,
  Sparkles,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSettings } from '@/components/settings/settings-provider';
import { liveAudioHaptics } from '@/sdk';
import { Fonts } from '@/theme/tokens';
import { CORTEX_HERO_ART } from '@/reboot/artwork';
import {
  LiveSparkPulse,
  MonoLabel,
  TactileKey,
  ThemeQuickToggle,
} from '@/reboot/primitives';
import { useCortexTheme, type CortexPalette } from '@/reboot/theme';

type LabMode = 'trace' | 'pulse' | 'chroma';

function triggerHaptic(enabled: boolean, kind: 'light' | 'medium' | 'success' | 'error') {
  if (!enabled || Platform.OS === 'web') return;
  if (kind === 'light') {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  } else if (kind === 'medium') {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  } else if (kind === 'success') {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  } else {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
  }
}

/* -------------------------------------------------------------------------- */
/* MODE 1: TRACE — Constellation Trace (3x3 rounds 1-3 -> 4x4 rounds 4-5)     */
/* -------------------------------------------------------------------------- */

const TRACE_TOTAL_ROUNDS = 5;

type TracePhase = 'idle' | 'study' | 'recall' | 'feedback' | 'done';

function traceGridSize(round: number): number {
  return round <= 3 ? 3 : 4;
}

function traceSeqLength(round: number): number {
  if (round === 1) return 3;
  if (round === 2) return 4;
  if (round === 3) return 5;
  if (round === 4) return 5;
  return 6;
}

function generateTraceSequence(gridSize: number, length: number): number[] {
  const total = gridSize * gridSize;
  const pool = Array.from({ length: total }, (_, i) => i);
  const seq: number[] = [];
  for (let i = 0; i < length; i += 1) {
    const pickIdx = Math.floor(Math.random() * pool.length);
    seq.push(pool.splice(pickIdx, 1)[0]);
  }
  return seq;
}

function TraceLab({ p, haptics }: { p: CortexPalette; haptics: boolean }) {
  const [phase, setPhase] = useState<TracePhase>('idle');
  const [round, setRound] = useState(1);
  const [sequence, setSequence] = useState<number[]>([]);
  const [studyIndex, setStudyIndex] = useState<number>(-1);
  const [picks, setPicks] = useState<number[]>([]);
  const [roundSuccess, setRoundSuccess] = useState<boolean>(false);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);

  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) clearTimeout(id);
    timersRef.current = [];
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const startRound = useCallback(
    (nextRound: number) => {
      clearTimers();
      const grid = traceGridSize(nextRound);
      const len = traceSeqLength(nextRound);
      const seq = generateTraceSequence(grid, len);

      setRound(nextRound);
      setSequence(seq);
      setPicks([]);
      setStudyIndex(-1);
      setRoundSuccess(false);
      setPhase('study');

      seq.forEach((_, idx) => {
        const showTimer = setTimeout(() => {
          setStudyIndex(idx);
          liveAudioHaptics.feedback('tap');
          triggerHaptic(haptics, 'light');
        }, 380 + idx * 540);
        timersRef.current.push(showTimer);
      });

      const endTimer = setTimeout(() => {
        setStudyIndex(-1);
        setPhase('recall');
      }, 380 + seq.length * 540 + 260);
      timersRef.current.push(endTimer);
    },
    [clearTimers, haptics],
  );

  const startSession = () => {
    setScore(0);
    setCombo(0);
    setBestCombo(0);
    startRound(1);
  };

  const handleCellPress = (cellIndex: number) => {
    if (phase !== 'recall') return;
    if (picks.includes(cellIndex)) return;

    const nextPicks = [...picks, cellIndex];
    const expected = sequence[picks.length];
    setPicks(nextPicks);

    if (cellIndex === expected) {
      liveAudioHaptics.feedback('correct');
      triggerHaptic(haptics, 'light');
      if (nextPicks.length === sequence.length) {
        const nextCombo = combo + 1;
        setCombo(nextCombo);
        setBestCombo((prev) => Math.max(prev, nextCombo));
        setScore((prev) => prev + 100 * nextCombo);
        setRoundSuccess(true);
        setPhase('feedback');
        liveAudioHaptics.feedback('success');
        triggerHaptic(haptics, 'success');

        const advanceTimer = setTimeout(() => {
          if (round >= TRACE_TOTAL_ROUNDS) {
            setPhase('done');
          } else {
            startRound(round + 1);
          }
        }, 1250);
        timersRef.current.push(advanceTimer);
      }
    } else {
      liveAudioHaptics.feedback('wrong');
      triggerHaptic(haptics, 'error');
      setCombo(0);
      setRoundSuccess(false);
      setPhase('feedback');

      const advanceTimer = setTimeout(() => {
        if (round >= TRACE_TOTAL_ROUNDS) {
          setPhase('done');
        } else {
          startRound(round + 1);
        }
      }, 1500);
      timersRef.current.push(advanceTimer);
    }
  };

  const gridSize = traceGridSize(round);
  const activeStudyCell = phase === 'study' && studyIndex >= 0 ? sequence[studyIndex] : -1;

  return (
    <View
      style={[styles.stageCard, { backgroundColor: p.stage, borderColor: p.stageBorder }]}
      testID="lab-trace-stage">
      <View style={styles.hudRow}>
        <View style={styles.hudCluster}>
          <LiveSparkPulse color={p.phosphor} size={6} />
          <MonoLabel color={p.stageInk} size={10}>
            ROUND {round}/{TRACE_TOTAL_ROUNDS} · {gridSize}×{gridSize}
          </MonoLabel>
        </View>
        <View style={styles.hudRight}>
          <View style={[styles.hudBadge, { backgroundColor: p.stageRaised, borderColor: p.stageBorder }]}>
            <Flame size={11} color={combo > 0 ? p.coral : p.stageMuted} strokeWidth={2.4} />
            <MonoLabel color={combo > 0 ? p.phosphor : p.stageMuted} size={10}>
              x{combo}
            </MonoLabel>
          </View>
          <MonoLabel color={p.phosphor} size={11}>
            {score}
          </MonoLabel>
        </View>
      </View>

      <View style={styles.phaseBar}>
        <MonoLabel
          color={
            phase === 'study'
              ? p.phosphor
              : phase === 'recall'
                ? p.stageInk
                : phase === 'feedback'
                  ? roundSuccess
                    ? p.emerald
                    : p.coral
                  : p.stageMuted
          }
          size={10}>
          {phase === 'idle'
            ? 'CONSTELLATION TRACE · READY'
            : phase === 'study'
              ? 'STUDY SEQUENCE'
              : phase === 'recall'
                ? `RECALL (${picks.length}/${sequence.length})`
                : phase === 'feedback'
                  ? roundSuccess
                    ? 'LOCKED · GHOST TRACE MATCH'
                    : 'DRIFT · GHOST TRACE OVERLAY'
                  : 'SEQUENCE COMPLETE'}
        </MonoLabel>
      </View>

      {phase === 'idle' ? (
        <View style={styles.centerPrompt}>
          <Radar size={42} color={p.phosphor} strokeWidth={1.8} />
          <Text style={[styles.promptTitle, { color: p.stageInk, fontFamily: Fonts.sans }]}>
            Constellation Trace
          </Text>
          <MonoLabel color={p.stageMuted} size={10} style={{ textAlign: 'center' }}>
            3×3 ROUNDS 1–3 · 4×4 ROUNDS 4–5
          </MonoLabel>
          <TactileKey
            variant="phosphor"
            label="Launch Trace"
            onPress={startSession}
            style={{ width: '100%', marginTop: 14 }}
            testID="lab-trace-start"
          />
        </View>
      ) : phase === 'done' ? (
        <View style={styles.centerPrompt}>
          <Sparkles size={38} color={p.phosphor} strokeWidth={2} />
          <Text style={[styles.summaryScore, { color: p.phosphor, fontFamily: Fonts.mono }]}>
            {score}
          </Text>
          <MonoLabel color={p.stageMuted} size={10}>
            BEST COMBO x{bestCombo} · 5 ROUNDS
          </MonoLabel>
          <TactileKey
            variant="phosphor"
            label="Replay Trace"
            leading={<RotateCcw size={16} color={p.phosphorInk} strokeWidth={2.4} />}
            trailing={null}
            onPress={startSession}
            style={{ width: '100%', marginTop: 14 }}
            testID="lab-trace-replay"
          />
        </View>
      ) : (
        <View style={styles.traceGridWrap}>
          {Array.from({ length: gridSize }, (_, rowIdx) => (
            <View key={`r-${rowIdx}`} style={styles.traceRow}>
              {Array.from({ length: gridSize }, (_, colIdx) => {
                const idx = rowIdx * gridSize + colIdx;
                const isStudying = activeStudyCell === idx;
                const pickOrder = picks.indexOf(idx);
                const expectedOrder = sequence.indexOf(idx);
                const isPicked = pickOrder !== -1;
                const isCorrectPick = isPicked && sequence[pickOrder] === idx;
                const isWrongPick = isPicked && !isCorrectPick;
                const isGhostMissed =
                  phase === 'feedback' && expectedOrder !== -1 && !isCorrectPick;

                let cellBg = p.stageRaised;
                let cellBorder = p.stageBorder;
                let cellText = '';
                let cellTextColor = p.stageInk;

                if (isStudying) {
                  cellBg = p.phosphor;
                  cellBorder = p.phosphor;
                  cellText = String(studyIndex + 1);
                  cellTextColor = p.phosphorInk;
                } else if (isWrongPick) {
                  cellBg = p.coral;
                  cellBorder = p.coral;
                  cellText = '×';
                  cellTextColor = '#FFFFFF';
                } else if (isCorrectPick) {
                  cellBg = phase === 'feedback' ? p.emerald : p.phosphor;
                  cellBorder = phase === 'feedback' ? p.emerald : p.phosphor;
                  cellText = String(pickOrder + 1);
                  cellTextColor = p.phosphorInk;
                } else if (isGhostMissed) {
                  cellBg = 'rgba(216, 255, 90, 0.16)';
                  cellBorder = p.phosphor;
                  cellText = String(expectedOrder + 1);
                  cellTextColor = p.phosphor;
                }

                return (
                  <Pressable
                    key={`c-${idx}`}
                    disabled={phase !== 'recall'}
                    onPress={() => handleCellPress(idx)}
                    accessibilityRole="button"
                    accessibilityLabel={`Grid cell ${idx + 1}`}
                    testID={`lab-trace-cell-${idx}`}
                    style={[
                      styles.traceCell,
                      {
                        backgroundColor: cellBg,
                        borderColor: cellBorder,
                        borderStyle: isGhostMissed ? 'dashed' : 'solid',
                      },
                    ]}>
                    {cellText ? (
                      <Text
                        style={{
                          color: cellTextColor,
                          fontFamily: Fonts.mono,
                          fontSize: gridSize === 3 ? 20 : 16,
                          fontWeight: '800',
                        }}>
                        {cellText}
                      </Text>
                    ) : (
                      <View
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 3,
                          backgroundColor: p.stageMuted,
                          opacity: 0.28,
                        }}
                      />
                    )}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* MODE 2: PULSE — Pulse Reactor (15s kinetic speed burst + hazard decoys)    */
/* -------------------------------------------------------------------------- */

const PULSE_DURATION_MS = 15_000;
const PULSE_CANVAS_HEIGHT = 292;

interface PulseTarget {
  id: number;
  xPct: number; // 12..88
  yPct: number; // 14..86
  hazard: boolean;
  spawnedAt: number;
  ttlMs: number;
}

function pulseMultiplier(combo: number): number {
  if (combo >= 10) return 5;
  if (combo >= 6) return 3;
  if (combo >= 3) return 2;
  return 1;
}

function PulseTargetOrb({
  target,
  p,
  onHit,
}: {
  target: PulseTarget;
  p: CortexPalette;
  onHit: (target: PulseTarget) => void;
}) {
  const ringScale = useRef(new Animated.Value(1.45)).current;
  const ringOpacity = useRef(new Animated.Value(0.85)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(ringScale, {
        toValue: 0.72,
        duration: target.ttlMs,
        useNativeDriver: true,
      }),
      Animated.timing(ringOpacity, {
        toValue: 0.15,
        duration: target.ttlMs,
        useNativeDriver: true,
      }),
    ]).start();
  }, [ringOpacity, ringScale, target.ttlMs]);

  const fill = target.hazard ? '#E5484D' : p.phosphor;
  const ink = target.hazard ? '#FFFFFF' : p.phosphorInk;

  return (
    <Pressable
      onPress={() => onHit(target)}
      accessibilityRole="button"
      accessibilityLabel={target.hazard ? 'Hazard decoy' : 'Phosphor target'}
      testID={`lab-pulse-target-${target.id}`}
      style={[
        styles.pulseOrbWrap,
        {
          left: `${target.xPct}%`,
          top: `${target.yPct}%`,
        },
      ]}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.pulseSonarRing,
          {
            borderColor: fill,
            opacity: ringOpacity,
            transform: [{ scale: ringScale }],
          },
        ]}
      />
      <View style={[styles.pulseCore, { backgroundColor: fill }]}>
        <Text style={{ color: ink, fontFamily: Fonts.mono, fontSize: 13, fontWeight: '800' }}>
          {target.hazard ? '!' : '+'}
        </Text>
      </View>
    </Pressable>
  );
}

function PulseLab({ p, haptics }: { p: CortexPalette; haptics: boolean }) {
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [remainingMs, setRemainingMs] = useState(PULSE_DURATION_MS);
  const [targets, setTargets] = useState<PulseTarget[]>([]);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [hits, setHits] = useState(0);

  const nextIdRef = useRef(1);
  const endAtRef = useRef(0);

  const spawnBatch = useCallback((existing: PulseTarget[]): PulseTarget[] => {
    const now = Date.now();
    const alive = existing.filter((t) => now - t.spawnedAt < t.ttlMs);
    if (alive.length >= 4) return alive;

    const hazard = Math.random() < 0.24 && alive.some((t) => !t.hazard);
    // Pick a spot reasonably separated from existing targets
    let xPct = 50;
    let yPct = 50;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const cx = 14 + Math.random() * 72;
      const cy = 16 + Math.random() * 68;
      const tooClose = alive.some((t) => Math.hypot(t.xPct - cx, t.yPct - cy) < 22);
      xPct = cx;
      yPct = cy;
      if (!tooClose) break;
    }

    return [
      ...alive,
      {
        id: nextIdRef.current++,
        xPct,
        yPct,
        hazard,
        spawnedAt: now,
        ttlMs: hazard ? 1700 : 1850,
      },
    ];
  }, []);

  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => {
      const left = Math.max(0, endAtRef.current - Date.now());
      setRemainingMs(left);
      if (left <= 0) {
        setRunning(false);
        setFinished(true);
        setTargets([]);
        liveAudioHaptics.feedback('success');
        triggerHaptic(haptics, 'success');
      }
    }, 50);

    const spawner = setInterval(() => {
      setTargets((prev) => spawnBatch(prev));
    }, 440);

    return () => {
      clearInterval(tick);
      clearInterval(spawner);
    };
  }, [haptics, running, spawnBatch]);

  const startBurst = () => {
    setScore(0);
    setCombo(0);
    setBestCombo(0);
    setHits(0);
    setFinished(false);
    setRemainingMs(PULSE_DURATION_MS);
    endAtRef.current = Date.now() + PULSE_DURATION_MS;
    setTargets([
      {
        id: nextIdRef.current++,
        xPct: 32,
        yPct: 45,
        hazard: false,
        spawnedAt: Date.now(),
        ttlMs: 1850,
      },
      {
        id: nextIdRef.current++,
        xPct: 68,
        yPct: 55,
        hazard: false,
        spawnedAt: Date.now(),
        ttlMs: 1850,
      },
    ]);
    setRunning(true);
    liveAudioHaptics.feedback('tap');
    triggerHaptic(haptics, 'medium');
  };

  const handleTargetHit = (target: PulseTarget) => {
    if (!running) return;
    setTargets((prev) => prev.filter((t) => t.id !== target.id));
    if (target.hazard) {
      setCombo(0);
      setScore((prev) => Math.max(0, prev - 50));
      liveAudioHaptics.feedback('wrong');
      triggerHaptic(haptics, 'error');
    } else {
      const nextCombo = combo + 1;
      const mult = pulseMultiplier(nextCombo);
      setCombo(nextCombo);
      setBestCombo((prev) => Math.max(prev, nextCombo));
      setHits((prev) => prev + 1);
      setScore((prev) => prev + 25 * mult);
      liveAudioHaptics.feedback('correct');
      triggerHaptic(haptics, 'light');
    }
  };

  const mult = pulseMultiplier(combo);
  const timeRatio = Math.max(0, Math.min(1, remainingMs / PULSE_DURATION_MS));

  return (
    <View
      style={[styles.stageCard, { backgroundColor: p.stage, borderColor: p.stageBorder }]}
      testID="lab-pulse-stage">
      <View style={styles.hudRow}>
        <View style={styles.hudCluster}>
          <LiveSparkPulse color={running ? p.phosphor : p.stageMuted} size={6} />
          <MonoLabel color={p.stageInk} size={10}>
            {(remainingMs / 1000).toFixed(1)}S
          </MonoLabel>
        </View>
        <View style={styles.hudRight}>
          <View
            style={[
              styles.hudBadge,
              {
                backgroundColor: mult > 1 ? p.phosphor : p.stageRaised,
                borderColor: mult > 1 ? p.phosphor : p.stageBorder,
              },
            ]}>
            <MonoLabel color={mult > 1 ? p.phosphorInk : p.stageMuted} size={10}>
              x{mult}
            </MonoLabel>
          </View>
          <MonoLabel color={p.phosphor} size={11}>
            {score}
          </MonoLabel>
        </View>
      </View>

      <View style={[styles.timerTrack, { backgroundColor: p.stageRaised }]}>
        <View
          style={[
            styles.timerFill,
            {
              width: `${Math.round(timeRatio * 100)}%`,
              backgroundColor: timeRatio < 0.25 ? p.coral : p.phosphor,
            },
          ]}
        />
      </View>

      {!running && !finished ? (
        <View style={styles.centerPrompt}>
          <Radar size={42} color={p.phosphor} strokeWidth={1.8} />
          <Text style={[styles.promptTitle, { color: p.stageInk, fontFamily: Fonts.sans }]}>
            Pulse Reactor
          </Text>
          <MonoLabel color={p.stageMuted} size={10} style={{ textAlign: 'center' }}>
            TAP PHOSPHOR · AVOID RED HAZARDS · 15S
          </MonoLabel>
          <TactileKey
            variant="phosphor"
            label="Ignite Reactor"
            onPress={startBurst}
            style={{ width: '100%', marginTop: 14 }}
            testID="lab-pulse-start"
          />
        </View>
      ) : finished ? (
        <View style={styles.centerPrompt}>
          <Sparkles size={38} color={p.phosphor} strokeWidth={2} />
          <Text style={[styles.summaryScore, { color: p.phosphor, fontFamily: Fonts.mono }]}>
            {score}
          </Text>
          <MonoLabel color={p.stageMuted} size={10}>
            {hits} HITS · BEST COMBO x{bestCombo}
          </MonoLabel>
          <TactileKey
            variant="phosphor"
            label="Run Again"
            leading={<RotateCcw size={16} color={p.phosphorInk} strokeWidth={2.4} />}
            trailing={null}
            onPress={startBurst}
            style={{ width: '100%', marginTop: 14 }}
            testID="lab-pulse-replay"
          />
        </View>
      ) : (
        <View style={[styles.pulseCanvas, { borderColor: p.stageBorder }]}>
          {targets.map((target) => (
            <PulseTargetOrb
              key={target.id}
              target={target}
              p={p}
              onHit={handleTargetHit}
            />
          ))}
        </View>
      )}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* MODE 3: CHROMA — Chromatic Flow (20s rapid Stroop sprint)                  */
/* -------------------------------------------------------------------------- */

const CHROMA_DURATION_MS = 20_000;

interface ChromaSwatch {
  readonly id: 'crimson' | 'cobalt' | 'emerald' | 'amber';
  readonly label: string;
  readonly face: string;
  readonly lip: string;
  readonly ink: string;
}

const CHROMA_SWATCHES: readonly ChromaSwatch[] = [
  { id: 'crimson', label: 'CRIMSON', face: '#E0484D', lip: '#9E2429', ink: '#FFFFFF' },
  { id: 'cobalt', label: 'COBALT', face: '#3478F6', lip: '#1D4FB0', ink: '#FFFFFF' },
  { id: 'emerald', label: 'EMERALD', face: '#22B573', lip: '#127A4B', ink: '#062016' },
  { id: 'amber', label: 'AMBER', face: '#F5B82E', lip: '#B37D0B', ink: '#1E1402' },
] as const;

interface ChromaTrial {
  word: ChromaSwatch;
  ink: ChromaSwatch;
}

function nextChromaTrial(prevInkId?: string): ChromaTrial {
  const inkPool = CHROMA_SWATCHES.filter((s) => s.id !== prevInkId);
  const ink = inkPool[Math.floor(Math.random() * inkPool.length)];
  const conflict = Math.random() < 0.78;
  const wordPool = conflict ? CHROMA_SWATCHES.filter((s) => s.id !== ink.id) : CHROMA_SWATCHES;
  const word = wordPool[Math.floor(Math.random() * wordPool.length)];
  return { word, ink };
}

function ChromaLab({ p, haptics }: { p: CortexPalette; haptics: boolean }) {
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [remainingMs, setRemainingMs] = useState(CHROMA_DURATION_MS);
  const [trial, setTrial] = useState<ChromaTrial>(() => nextChromaTrial());
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);

  const endAtRef = useRef(0);

  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => {
      const left = Math.max(0, endAtRef.current - Date.now());
      setRemainingMs(left);
      if (left <= 0) {
        setRunning(false);
        setFinished(true);
        liveAudioHaptics.feedback('success');
        triggerHaptic(haptics, 'success');
      }
    }, 50);
    return () => clearInterval(tick);
  }, [haptics, running]);

  const startSprint = () => {
    setScore(0);
    setCombo(0);
    setBestCombo(0);
    setCorrectCount(0);
    setTotalCount(0);
    setFinished(false);
    setRemainingMs(CHROMA_DURATION_MS);
    setTrial(nextChromaTrial());
    endAtRef.current = Date.now() + CHROMA_DURATION_MS;
    setRunning(true);
    liveAudioHaptics.feedback('tap');
    triggerHaptic(haptics, 'medium');
  };

  const answer = (swatch: ChromaSwatch) => {
    if (!running) return;
    setTotalCount((prev) => prev + 1);
    if (swatch.id === trial.ink.id) {
      const nextCombo = combo + 1;
      setCombo(nextCombo);
      setBestCombo((prev) => Math.max(prev, nextCombo));
      setCorrectCount((prev) => prev + 1);
      setScore((prev) => prev + 30 + Math.min(nextCombo, 10) * 5);
      liveAudioHaptics.feedback('correct');
      triggerHaptic(haptics, 'light');
    } else {
      setCombo(0);
      setScore((prev) => Math.max(0, prev - 20));
      liveAudioHaptics.feedback('wrong');
      triggerHaptic(haptics, 'error');
    }
    setTrial(nextChromaTrial(trial.ink.id));
  };

  const timeRatio = Math.max(0, Math.min(1, remainingMs / CHROMA_DURATION_MS));
  const accuracy = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

  return (
    <View
      style={[styles.stageCard, { backgroundColor: p.stage, borderColor: p.stageBorder }]}
      testID="lab-chroma-stage">
      <View style={styles.hudRow}>
        <View style={styles.hudCluster}>
          <LiveSparkPulse color={running ? p.phosphor : p.stageMuted} size={6} />
          <MonoLabel color={p.stageInk} size={10}>
            {(remainingMs / 1000).toFixed(1)}S
          </MonoLabel>
        </View>
        <View style={styles.hudRight}>
          <View
            style={[
              styles.hudBadge,
              {
                backgroundColor: combo >= 3 ? p.coralSoft : p.stageRaised,
                borderColor: combo >= 3 ? p.coral : p.stageBorder,
              },
            ]}>
            <Flame size={11} color={combo >= 3 ? p.coral : p.stageMuted} strokeWidth={2.4} />
            <MonoLabel color={combo >= 3 ? p.coral : p.stageMuted} size={10}>
              x{combo}
            </MonoLabel>
          </View>
          <MonoLabel color={p.phosphor} size={11}>
            {score}
          </MonoLabel>
        </View>
      </View>

      <View style={[styles.timerTrack, { backgroundColor: p.stageRaised }]}>
        <View
          style={[
            styles.timerFill,
            {
              width: `${Math.round(timeRatio * 100)}%`,
              backgroundColor: timeRatio < 0.25 ? p.coral : p.phosphor,
            },
          ]}
        />
      </View>

      {!running && !finished ? (
        <View style={styles.centerPrompt}>
          <Palette size={42} color={p.phosphor} strokeWidth={1.8} />
          <Text style={[styles.promptTitle, { color: p.stageInk, fontFamily: Fonts.sans }]}>
            Chromatic Flow
          </Text>
          <MonoLabel color={p.stageMuted} size={10} style={{ textAlign: 'center' }}>
            MATCH THE INK COLOR · IGNORE THE WORD · 20S
          </MonoLabel>
          <TactileKey
            variant="phosphor"
            label="Start Sprint"
            onPress={startSprint}
            style={{ width: '100%', marginTop: 14 }}
            testID="lab-chroma-start"
          />
        </View>
      ) : finished ? (
        <View style={styles.centerPrompt}>
          <Sparkles size={38} color={p.phosphor} strokeWidth={2} />
          <Text style={[styles.summaryScore, { color: p.phosphor, fontFamily: Fonts.mono }]}>
            {score}
          </Text>
          <MonoLabel color={p.stageMuted} size={10}>
            {accuracy}% ACCURACY · BEST COMBO x{bestCombo}
          </MonoLabel>
          <TactileKey
            variant="phosphor"
            label="Sprint Again"
            leading={<RotateCcw size={16} color={p.phosphorInk} strokeWidth={2.4} />}
            trailing={null}
            onPress={startSprint}
            style={{ width: '100%', marginTop: 14 }}
            testID="lab-chroma-replay"
          />
        </View>
      ) : (
        <View style={styles.chromaBody}>
          <View
            style={[
              styles.chromaPoster,
              { backgroundColor: p.stageRaised, borderColor: p.stageBorder },
            ]}>
            <MonoLabel color={p.stageMuted} size={9}>
              TAP INK COLOR
            </MonoLabel>
            <Text
              style={[
                styles.chromaWord,
                { color: trial.ink.face, fontFamily: Fonts.sans },
              ]}
              testID="lab-chroma-word">
              {trial.word.label}
            </Text>
          </View>

          <View style={styles.swatchGrid}>
            {CHROMA_SWATCHES.map((swatch) => (
              <Pressable
                key={swatch.id}
                onPress={() => answer(swatch)}
                accessibilityRole="button"
                accessibilityLabel={swatch.label}
                testID={`lab-chroma-btn-${swatch.id}`}
                style={({ pressed }) => [
                  styles.swatchKeyOuter,
                  {
                    backgroundColor: swatch.lip,
                    transform: [{ translateY: pressed ? 2 : 0 }],
                  },
                ]}>
                <View style={[styles.swatchKeyFace, { backgroundColor: swatch.face }]}>
                  <Text
                    style={{
                      color: swatch.ink,
                      fontFamily: Fonts.mono,
                      fontSize: 12,
                      fontWeight: '800',
                      letterSpacing: 1.2,
                    }}>
                    {swatch.label}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* MAIN SIGNAL LAB SCREEN                                                     */
/* -------------------------------------------------------------------------- */

const LAB_MODES: readonly {
  readonly id: LabMode;
  readonly label: string;
  readonly icon: typeof Grid3X3;
}[] = [
  { id: 'trace', label: 'TRACE', icon: Grid3X3 },
  { id: 'pulse', label: 'PULSE', icon: Radar },
  { id: 'chroma', label: 'CHROMA', icon: Palette },
] as const;

export default function CortexLabScreen() {
  const p = useCortexTheme();
  const { settings } = useSettings();
  const [mode, setMode] = useState<LabMode>('trace');

  const switchMode = (next: LabMode) => {
    if (next === mode) return;
    triggerHaptic(settings.haptics, 'light');
    liveAudioHaptics.feedback('tap');
    setMode(next);
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={{ flex: 1, backgroundColor: p.paper }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        <View style={styles.container}>
          {/* Header Bar */}
          <View style={styles.headerBar}>
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Back"
              testID="cortex-lab-back"
              style={({ pressed }) => [
                styles.backBtn,
                {
                  backgroundColor: p.vellum,
                  borderColor: p.rule,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}>
              <ArrowLeft size={18} color={p.ink} strokeWidth={2.4} />
            </Pressable>

            <View style={styles.headerTitleCluster}>
              <MonoLabel color={p.ink} size={11}>
                CORTEX / SIGNAL LAB
              </MonoLabel>
            </View>

            <ThemeQuickToggle />
          </View>

          {/* Nano Banana Hero Banner */}
          <View
            style={[
              styles.bannerCard,
              { backgroundColor: p.stage, borderColor: p.stageBorder },
            ]}>
            <Image
              source={CORTEX_HERO_ART.signalLab}
              style={styles.bannerImage}
              resizeMode="cover"
            />
            <View style={styles.bannerScrim}>
              <View style={styles.bannerTopPill}>
                <LiveSparkPulse color={p.phosphor} size={6} />
                <MonoLabel color={p.phosphor} size={9}>
                  UNSCORED SANDBOX
                </MonoLabel>
              </View>
              <Text style={[styles.bannerHeadline, { color: p.stageInk, fontFamily: Fonts.sans }]}>
                Signal Lab
              </Text>
            </View>
          </View>

          {/* 3-Mode Segmented Switcher */}
          <View
            style={[
              styles.segmentedBar,
              { backgroundColor: p.field, borderColor: p.rule },
            ]}
            testID="cortex-lab-mode-switcher">
            {LAB_MODES.map((item) => {
              const active = mode === item.id;
              const Icon = item.icon;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => switchMode(item.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  testID={`cortex-lab-mode-${item.id}`}
                  style={[
                    styles.segmentBtn,
                    active && {
                      backgroundColor: p.dark ? p.phosphor : p.ctaBg,
                    },
                  ]}>
                  <Icon
                    size={14}
                    color={active ? (p.dark ? p.phosphorInk : p.ctaInk) : p.inkSecondary}
                    strokeWidth={2.4}
                  />
                  <Text
                    style={{
                      color: active ? (p.dark ? p.phosphorInk : p.ctaInk) : p.inkSecondary,
                      fontFamily: Fonts.mono,
                      fontSize: 11,
                      fontWeight: '800',
                      letterSpacing: 1,
                    }}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Active Lab Mode */}
          {mode === 'trace' ? (
            <TraceLab p={p} haptics={settings.haptics} />
          ) : mode === 'pulse' ? (
            <PulseLab p={p} haptics={settings.haptics} />
          ) : (
            <ChromaLab p={p} haptics={settings.haptics} />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 36,
  },
  container: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    gap: 16,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleCluster: {
    flex: 1,
    alignItems: 'center',
  },
  bannerCard: {
    height: 124,
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
  },
  bannerImage: {
    width: '100%',
    height: '100%',
  },
  bannerScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(10, 15, 18, 0.56)',
    padding: 16,
    justifyContent: 'space-between',
  },
  bannerTopPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: 'rgba(10, 15, 18, 0.7)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  bannerHeadline: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  segmentedBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 16,
    borderWidth: 1,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
  },
  stageCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    gap: 14,
    minHeight: 380,
  },
  hudRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hudCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hudRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  hudBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  phaseBar: {
    alignItems: 'center',
  },
  centerPrompt: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 26,
    gap: 10,
  },
  promptTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  summaryScore: {
    fontSize: 46,
    fontWeight: '800',
    letterSpacing: -1.5,
    fontVariant: ['tabular-nums'],
  },
  traceGridWrap: {
    gap: 10,
    paddingVertical: 8,
  },
  traceRow: {
    flexDirection: 'row',
    gap: 10,
  },
  traceCell: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerTrack: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  pulseCanvas: {
    height: PULSE_CANVAS_HEIGHT,
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  pulseOrbWrap: {
    position: 'absolute',
    width: 60,
    height: 60,
    marginLeft: -30,
    marginTop: -30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseSonarRing: {
    position: 'absolute',
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 2,
  },
  pulseCore: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chromaBody: {
    gap: 16,
    paddingTop: 6,
  },
  chromaPoster: {
    height: 152,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  chromaWord: {
    fontSize: 42,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  swatchGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  swatchKeyOuter: {
    width: '48%',
    flexGrow: 1,
    borderRadius: 14,
    paddingBottom: 4,
  },
  swatchKeyFace: {
    height: 56,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
