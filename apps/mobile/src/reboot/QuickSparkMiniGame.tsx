import { RotateCcw, Sparkles, Trophy, Zap } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useSparkFX, type SparkSoundKind } from './fx';
import { BouncyButton, ClaySurface, SparkChip } from './primitives';
import { useWonderTheme } from './theme';

type MiniMode = 'reflex' | 'sequence';

interface ColorOption {
  id: number;
  name: string;
  fill: string;
  edge: string;
  sound: SparkSoundKind;
}

const CLAY_COLORS: ColorOption[] = [
  { id: 0, name: 'CORAL', fill: '#FF6B4A', edge: '#C94426', sound: 'pad0' },
  { id: 1, name: 'SKY', fill: '#38BDF8', edge: '#0284C7', sound: 'pad1' },
  { id: 2, name: 'SUN', fill: '#FFB703', edge: '#CC8D00', sound: 'pad2' },
  { id: 3, name: 'MINT', fill: '#22C55E', edge: '#15803D', sound: 'pad3' },
];

function randomInt(max: number): number {
  return Math.floor(Math.random() * max);
}

export function QuickSparkMiniGame({
  onScoreEarned,
}: {
  onScoreEarned?: (points: number) => void;
}) {
  const { theme } = useWonderTheme();
  const { playSound, celebrate } = useSparkFX();

  const [mode, setMode] = useState<MiniMode>('reflex');

  // --- Color Reflex Flash state ---
  const [reflexRunning, setReflexRunning] = useState(false);
  const [reflexTimeLeft, setReflexTimeLeft] = useState(20);
  const [reflexScore, setReflexScore] = useState(0);
  const [reflexStreak, setReflexStreak] = useState(0);
  const [reflexBest, setReflexBest] = useState(12);
  const [promptWordIdx, setPromptWordIdx] = useState(0);
  const [promptInkIdx, setPromptInkIdx] = useState(1);
  const [reflexFeedback, setReflexFeedback] = useState<string>(
    'Tap the pad matching the INK color!',
  );

  // --- Memory Sequence Tap state ---
  const [seqPhase, setSeqPhase] = useState<
    'idle' | 'watching' | 'playing' | 'over'
  >('idle');
  const [sequence, setSequence] = useState<number[]>([]);
  const [inputIndex, setInputIndex] = useState(0);
  const [litPad, setLitPad] = useState<number | null>(null);
  const [seqRound, setSeqRound] = useState(0);
  const [seqBest, setSeqBest] = useState(4);
  const seqTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearSeqTimers = useCallback(() => {
    for (const t of seqTimersRef.current) {
      clearTimeout(t);
    }
    seqTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearSeqTimers();
    };
  }, [clearSeqTimers]);

  // Countdown timer for Color Reflex Flash
  useEffect(() => {
    if (!reflexRunning) return;
    if (reflexTimeLeft <= 0) {
      setReflexRunning(false);
      if (reflexScore > 0) {
        onScoreEarned?.(reflexScore * 5);
        if (reflexScore >= reflexBest) {
          setReflexBest(reflexScore);
          celebrate('New Reflex Best!', `${reflexScore} hits in 20s!`);
        } else {
          celebrate('Quick Spark Complete!', `+${reflexScore * 5} Spark XP`);
        }
      }
      return;
    }
    const timer = setTimeout(() => {
      setReflexTimeLeft((t) => t - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [celebrate, onScoreEarned, reflexBest, reflexRunning, reflexScore, reflexTimeLeft]);

  const rollReflexPrompt = useCallback(() => {
    const wordIdx = randomInt(CLAY_COLORS.length);
    let inkIdx = randomInt(CLAY_COLORS.length);
    // Bias toward incongruent Stroop fun 70% of the time
    if (inkIdx === wordIdx && Math.random() < 0.7) {
      inkIdx = (inkIdx + 1 + randomInt(CLAY_COLORS.length - 1)) % CLAY_COLORS.length;
    }
    setPromptWordIdx(wordIdx);
    setPromptInkIdx(inkIdx);
  }, []);

  const startReflex = () => {
    setReflexScore(0);
    setReflexStreak(0);
    setReflexTimeLeft(20);
    setReflexFeedback('Match the INK color — go fast!');
    rollReflexPrompt();
    setReflexRunning(true);
  };

  const handleReflexPad = (padIdx: number) => {
    if (!reflexRunning) return;
    if (padIdx === promptInkIdx) {
      playSound(CLAY_COLORS[padIdx].sound);
      const nextStreak = reflexStreak + 1;
      setReflexScore((s) => s + 1);
      setReflexStreak(nextStreak);
      setReflexFeedback(
        nextStreak >= 5 ? `🔥 ${nextStreak}x Turbo Streak!` : '✨ Crisp match!',
      );
      rollReflexPrompt();
    } else {
      playSound('boop');
      setReflexStreak(0);
      setReflexFeedback('Oops! Watch the INK color, not the word!');
      rollReflexPrompt();
    }
  };

  const playSequenceBack = useCallback(
    (steps: number[]) => {
      clearSeqTimers();
      setSeqPhase('watching');
      setLitPad(null);
      steps.forEach((padId, idx) => {
        const onTimer = setTimeout(() => {
          setLitPad(padId);
          playSound(CLAY_COLORS[padId].sound);
        }, 420 + idx * 520);
        const offTimer = setTimeout(() => {
          setLitPad(null);
        }, 420 + idx * 520 + 300);
        seqTimersRef.current.push(onTimer, offTimer);
      });
      const doneTimer = setTimeout(() => {
        setSeqPhase('playing');
        setInputIndex(0);
      }, 420 + steps.length * 520 + 80);
      seqTimersRef.current.push(doneTimer);
    },
    [clearSeqTimers, playSound],
  );

  const startSequence = () => {
    const first = [randomInt(4), randomInt(4)];
    setSequence(first);
    setSeqRound(1);
    setInputIndex(0);
    playSequenceBack(first);
  };

  const handleSeqPad = (padId: number) => {
    if (seqPhase !== 'playing') return;
    setLitPad(padId);
    const off = setTimeout(() => setLitPad(null), 180);
    seqTimersRef.current.push(off);

    if (padId === sequence[inputIndex]) {
      playSound(CLAY_COLORS[padId].sound);
      const nextIdx = inputIndex + 1;
      if (nextIdx >= sequence.length) {
        const nextRound = seqRound + 1;
        setSeqRound(nextRound);
        onScoreEarned?.(15);
        if (nextRound > seqBest) {
          setSeqBest(nextRound);
        }
        const nextSeq = [...sequence, randomInt(4)];
        setSequence(nextSeq);
        const waitTimer = setTimeout(() => {
          playSequenceBack(nextSeq);
        }, 420);
        seqTimersRef.current.push(waitTimer);
      } else {
        setInputIndex(nextIdx);
      }
    } else {
      playSound('boop');
      setSeqPhase('over');
      if (seqRound >= 3) {
        celebrate('Memory Spark!', `Reached Round ${seqRound}`);
      }
    }
  };

  const switchMode = (next: MiniMode) => {
    clearSeqTimers();
    setReflexRunning(false);
    setSeqPhase('idle');
    setLitPad(null);
    setMode(next);
  };

  return (
    <ClaySurface radius={26} padding={18}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Zap size={18} color={theme.tertiary} />
          <Text style={[styles.title, { color: theme.text }]}>
            Quick Spark Arcade
          </Text>
        </View>
        <View
          style={[styles.bestBadge, { backgroundColor: theme.surfaceMuted }]}
        >
          <Trophy size={13} color={theme.warning} />
          <Text style={[styles.bestText, { color: theme.text }]}>
            Best {mode === 'reflex' ? reflexBest : seqBest}
          </Text>
        </View>
      </View>

      <View style={styles.modeRow}>
        <SparkChip
          label="Color Reflex (20s)"
          active={mode === 'reflex'}
          color={theme.primary}
          onPress={() => switchMode('reflex')}
        />
        <SparkChip
          label="Memory Sequence"
          active={mode === 'sequence'}
          color={theme.secondary}
          onPress={() => switchMode('sequence')}
        />
      </View>

      {mode === 'reflex' ? (
        <View style={styles.arena}>
          <View
            style={[
              styles.promptBox,
              {
                backgroundColor: theme.surfaceMuted,
                borderColor: theme.bevelBorder,
              },
            ]}
          >
            <View style={styles.statsStrip}>
              <Text style={[styles.statPill, { color: theme.textSecondary }]}>
                ⏱ {reflexTimeLeft}s
              </Text>
              <Text style={[styles.statPill, { color: theme.primary }]}>
                ★ {reflexScore} pts
              </Text>
              <Text style={[styles.statPill, { color: theme.secondary }]}>
                🔥 {reflexStreak}x
              </Text>
            </View>

            {reflexRunning ? (
              <Text
                style={[
                  styles.stroopWord,
                  { color: CLAY_COLORS[promptInkIdx].fill },
                ]}
              >
                {CLAY_COLORS[promptWordIdx].name}
              </Text>
            ) : (
              <Text style={[styles.readyTitle, { color: theme.text }]}>
                {reflexTimeLeft === 0
                  ? `Finished! Score: ${reflexScore}`
                  : '20-Second Ink Reflex'}
              </Text>
            )}
            <Text style={[styles.hintText, { color: theme.textSecondary }]}>
              {reflexFeedback}
            </Text>
          </View>

          {reflexRunning ? (
            <View style={styles.padGrid}>
              {CLAY_COLORS.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => handleReflexPad(c.id)}
                  style={({ pressed }) => [
                    styles.colorPad,
                    {
                      backgroundColor: c.fill,
                      borderColor: c.edge,
                      transform: [{ translateY: pressed ? 3 : 0 }],
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={c.name}
                >
                  <Text style={styles.padLabel}>{c.name}</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <BouncyButton
              label={reflexTimeLeft === 0 ? 'Play Again (20s)' : 'Start 20s Flash'}
              icon={
                reflexTimeLeft === 0 ? (
                  <RotateCcw size={16} color="#FFF" />
                ) : (
                  <Sparkles size={16} color="#FFF" />
                )
              }
              onPress={startReflex}
              color={theme.primary}
              edgeColor={theme.primaryEdge}
            />
          )}
        </View>
      ) : (
        <View style={styles.arena}>
          <View
            style={[
              styles.promptBox,
              {
                backgroundColor: theme.surfaceMuted,
                borderColor: theme.bevelBorder,
              },
            ]}
          >
            <View style={styles.statsStrip}>
              <Text style={[styles.statPill, { color: theme.secondary }]}>
                Round {seqRound}
              </Text>
              <Text style={[styles.statPill, { color: theme.textSecondary }]}>
                {seqPhase === 'watching'
                  ? '👀 Watch the glow...'
                  : seqPhase === 'playing'
                    ? `👆 Tap ${inputIndex + 1} of ${sequence.length}`
                    : seqPhase === 'over'
                      ? '💥 Sequence slipped!'
                      : '🎵 Musical Clay Memory'}
              </Text>
            </View>
            <Text style={[styles.hintText, { color: theme.textSecondary }]}>
              {seqPhase === 'idle'
                ? 'Watch the clay pads chime, then repeat the melody!'
                : seqPhase === 'over'
                  ? `You reached Round ${seqRound}. Ready for another run?`
                  : 'Listen & match every glowing tile'}
            </Text>
          </View>

          <View style={styles.padGrid}>
            {CLAY_COLORS.map((c) => {
              const isLit = litPad === c.id;
              return (
                <Pressable
                  key={c.id}
                  disabled={seqPhase !== 'playing'}
                  onPress={() => handleSeqPad(c.id)}
                  style={[
                    styles.colorPad,
                    {
                      backgroundColor: c.fill,
                      borderColor: isLit ? '#FFFFFF' : c.edge,
                      opacity:
                        seqPhase === 'watching' && !isLit
                          ? 0.5
                          : seqPhase === 'idle' || seqPhase === 'over'
                            ? 0.72
                            : 1,
                      transform: [{ scale: isLit ? 1.05 : 1 }],
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Sequence pad ${c.name}`}
                >
                  <Text style={styles.padLabel}>{isLit ? '✦' : c.name}</Text>
                </Pressable>
              );
            })}
          </View>

          {seqPhase === 'idle' || seqPhase === 'over' ? (
            <BouncyButton
              label={seqPhase === 'over' ? 'Try Again' : 'Start Sequence'}
              icon={<Sparkles size={16} color="#FFF" />}
              onPress={startSequence}
              color={theme.secondary}
              edgeColor={theme.secondaryEdge}
            />
          ) : null}
        </View>
      )}
    </ClaySurface>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.2,
  },
  bestBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  bestText: {
    fontSize: 12,
    fontWeight: '800',
  },
  modeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  arena: {
    gap: 12,
  },
  promptBox: {
    borderRadius: 20,
    borderWidth: 2,
    padding: 14,
    alignItems: 'center',
    gap: 6,
  },
  statsStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    paddingHorizontal: 4,
  },
  statPill: {
    fontSize: 12,
    fontWeight: '900',
  },
  stroopWord: {
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: 1.5,
    marginVertical: 4,
  },
  readyTitle: {
    fontSize: 18,
    fontWeight: '900',
    marginVertical: 4,
  },
  hintText: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  padGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  colorPad: {
    width: '48%',
    flexGrow: 1,
    paddingVertical: 18,
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  padLabel: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
});
