import * as Haptics from 'expo-haptics';
import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  Dimensions,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';

export type SparkSoundKind =
  | 'pop'
  | 'chime'
  | 'fanfare'
  | 'boop'
  | 'giggle'
  | 'pad0'
  | 'pad1'
  | 'pad2'
  | 'pad3';

interface SparkFXContextValue {
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  toggleSound: () => void;
  toggleHaptics: () => void;
  playSound: (kind: SparkSoundKind) => void;
  celebrate: (title?: string, subtitle?: string) => void;
}

const SparkFXContext = createContext<SparkFXContextValue | null>(null);

const CONFETTI_COLORS = [
  '#FF6B4A',
  '#FFB703',
  '#2EC4B6',
  '#A855F7',
  '#EC4899',
  '#38BDF8',
  '#22C55E',
  '#FB923C',
];

interface ConfettiParticle {
  id: number;
  color: string;
  size: number;
  isStar: boolean;
  targetX: number;
  targetY: number;
  rotation: number;
}

function getWebAudioContext(): AudioContext | null {
  if (Platform.OS !== 'web') return null;
  try {
    const g = globalThis as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
      __sparkAudioCtx?: AudioContext;
    };
    const Ctor = g.AudioContext || g.webkitAudioContext;
    if (!Ctor) return null;
    if (!g.__sparkAudioCtx) {
      g.__sparkAudioCtx = new Ctor();
    }
    if (g.__sparkAudioCtx.state === 'suspended') {
      void g.__sparkAudioCtx.resume().catch(() => {});
    }
    return g.__sparkAudioCtx;
  } catch {
    return null;
  }
}

function synthWebTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'sine',
  peakGain = 0.14,
) {
  try {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // Ignore Web Audio errors on restricted browsers
  }
}

function playWebSound(kind: SparkSoundKind) {
  const ctx = getWebAudioContext();
  if (!ctx) return;

  switch (kind) {
    case 'pop':
      synthWebTone(ctx, 520, 0, 0.08, 'triangle', 0.12);
      synthWebTone(ctx, 740, 0.03, 0.07, 'sine', 0.09);
      break;
    case 'chime':
      synthWebTone(ctx, 587.33, 0, 0.14, 'sine', 0.13);
      synthWebTone(ctx, 880, 0.07, 0.22, 'triangle', 0.13);
      break;
    case 'fanfare':
      synthWebTone(ctx, 523.25, 0, 0.14, 'triangle', 0.14);
      synthWebTone(ctx, 659.25, 0.09, 0.14, 'triangle', 0.14);
      synthWebTone(ctx, 783.99, 0.18, 0.16, 'triangle', 0.15);
      synthWebTone(ctx, 1046.5, 0.28, 0.36, 'sine', 0.16);
      break;
    case 'boop':
      synthWebTone(ctx, 240, 0, 0.14, 'sawtooth', 0.08);
      synthWebTone(ctx, 180, 0.08, 0.16, 'triangle', 0.09);
      break;
    case 'giggle':
      synthWebTone(ctx, 660, 0, 0.07, 'sine', 0.11);
      synthWebTone(ctx, 880, 0.06, 0.07, 'sine', 0.11);
      synthWebTone(ctx, 784, 0.12, 0.08, 'sine', 0.11);
      synthWebTone(ctx, 1046, 0.18, 0.14, 'triangle', 0.13);
      break;
    case 'pad0':
      synthWebTone(ctx, 440, 0, 0.18, 'triangle', 0.14);
      break;
    case 'pad1':
      synthWebTone(ctx, 554.37, 0, 0.18, 'triangle', 0.14);
      break;
    case 'pad2':
      synthWebTone(ctx, 659.25, 0, 0.18, 'triangle', 0.14);
      break;
    case 'pad3':
      synthWebTone(ctx, 880, 0, 0.18, 'triangle', 0.14);
      break;
  }
}

function triggerHaptic(kind: SparkSoundKind) {
  if (Platform.OS === 'web') return;
  try {
    if (kind === 'fanfare' || kind === 'chime') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else if (kind === 'boop') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } else if (kind === 'giggle') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } else {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  } catch {
    // Ignore haptic errors on simulators/unsupported devices
  }
}

function makeParticles(): ConfettiParticle[] {
  const { width, height } = Dimensions.get('window');
  const spreadX = Math.min(width * 0.48, 220);
  const spreadY = Math.min(height * 0.34, 240);
  return Array.from({ length: 26 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 26 + (i % 3) * 0.12;
    const dist = 0.55 + ((i * 19) % 10) / 16;
    return {
      id: i,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      size: i % 3 === 0 ? 15 : 11,
      isStar: i % 4 === 0,
      targetX: Math.cos(angle) * spreadX * dist,
      targetY: Math.sin(angle) * spreadY * dist - 40,
      rotation: (i % 2 === 0 ? 1 : -1) * (180 + (i % 5) * 60),
    };
  });
}

export function SparkFXProvider({ children }: { children: React.ReactNode }) {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [hapticsEnabled, setHapticsEnabled] = useState(true);
  const [burstBanner, setBurstBanner] = useState<{
    title: string;
    subtitle?: string;
  } | null>(null);
  const [burstKey, setBurstKey] = useState(0);

  const progress = useRef(new Animated.Value(0)).current;
  const bannerScale = useRef(new Animated.Value(0.6)).current;
  const bannerOpacity = useRef(new Animated.Value(0)).current;
  const particles = useMemo(() => makeParticles(), []);

  const playSound = useCallback(
    (kind: SparkSoundKind) => {
      if (soundEnabled) {
        playWebSound(kind);
      }
      if (hapticsEnabled) {
        triggerHaptic(kind);
      }
    },
    [soundEnabled, hapticsEnabled],
  );

  const celebrate = useCallback(
    (title = 'Spark Burst!', subtitle?: string) => {
      playSound('fanfare');
      setBurstBanner({ title, subtitle });
      setBurstKey((k) => k + 1);

      progress.setValue(0);
      bannerScale.setValue(0.6);
      bannerOpacity.setValue(0);

      Animated.parallel([
        Animated.timing(progress, {
          toValue: 1,
          duration: 1350,
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.parallel([
            Animated.spring(bannerScale, {
              toValue: 1,
              friction: 6,
              tension: 120,
              useNativeDriver: true,
            }),
            Animated.timing(bannerOpacity, {
              toValue: 1,
              duration: 180,
              useNativeDriver: true,
            }),
          ]),
          Animated.delay(850),
          Animated.timing(bannerOpacity, {
            toValue: 0,
            duration: 280,
            useNativeDriver: true,
          }),
        ]),
      ]).start(({ finished }) => {
        if (finished) {
          setBurstBanner(null);
        }
      });
    },
    [bannerOpacity, bannerScale, playSound, progress],
  );

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => !prev);
  }, []);

  const toggleHaptics = useCallback(() => {
    setHapticsEnabled((prev) => !prev);
  }, []);

  const value = useMemo<SparkFXContextValue>(
    () => ({
      soundEnabled,
      hapticsEnabled,
      toggleSound,
      toggleHaptics,
      playSound,
      celebrate,
    }),
    [
      soundEnabled,
      hapticsEnabled,
      toggleSound,
      toggleHaptics,
      playSound,
      celebrate,
    ],
  );

  return (
    <SparkFXContext.Provider value={value}>
      <View style={styles.root}>
        {children}
        {burstBanner ? (
          <View
            key={burstKey}
            pointerEvents="none"
            style={styles.overlay}
            accessibilityElementsHidden
          >
            <View style={styles.burstOrigin}>
              {particles.map((p) => {
                const translateX = progress.interpolate({
                  inputRange: [0, 0.35, 1],
                  outputRange: [0, p.targetX * 0.85, p.targetX * 1.15],
                });
                const translateY = progress.interpolate({
                  inputRange: [0, 0.35, 1],
                  outputRange: [0, p.targetY, p.targetY + 190],
                });
                const opacity = progress.interpolate({
                  inputRange: [0, 0.12, 0.72, 1],
                  outputRange: [0, 1, 1, 0],
                });
                const scale = progress.interpolate({
                  inputRange: [0, 0.25, 1],
                  outputRange: [0.3, 1.25, 0.55],
                });
                const rotate = progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0deg', `${p.rotation}deg`],
                });

                return (
                  <Animated.View
                    key={p.id}
                    style={[
                      styles.particle,
                      {
                        width: p.size,
                        height: p.isStar ? p.size : p.size * 0.65,
                        borderRadius: p.isStar ? p.size / 2 : 4,
                        backgroundColor: p.color,
                        opacity,
                        transform: [
                          { translateX },
                          { translateY },
                          { scale },
                          { rotate },
                        ],
                      },
                    ]}
                  />
                );
              })}

              <Animated.View
                style={[
                  styles.banner,
                  {
                    opacity: bannerOpacity,
                    transform: [{ scale: bannerScale }],
                  },
                ]}
              >
                <Text style={styles.bannerTitle}>✦ {burstBanner.title} ✦</Text>
                {burstBanner.subtitle ? (
                  <Text style={styles.bannerSubtitle}>
                    {burstBanner.subtitle}
                  </Text>
                ) : null}
              </Animated.View>
            </View>
          </View>
        ) : null}
      </View>
    </SparkFXContext.Provider>
  );
}

export function useSparkFX(): SparkFXContextValue {
  const ctx = useContext(SparkFXContext);
  if (!ctx) {
    throw new Error('useSparkFX must be used within SparkFXProvider');
  }
  return ctx;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999,
  },
  burstOrigin: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  particle: {
    position: 'absolute',
  },
  banner: {
    backgroundColor: '#2B1E34',
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 24,
    borderWidth: 3,
    borderColor: '#FFB703',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
    alignItems: 'center',
  },
  bannerTitle: {
    color: '#FFFDF8',
    fontSize: 19,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  bannerSubtitle: {
    color: '#FFE082',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
});
