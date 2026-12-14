/**
 * BRIO BLITZ — Signature 60-Second Rapid-Fire Cognitive Arcade.
 *
 * Three crisp, joyful phases (60% playful, 40% refined):
 *  1. Lobby   — Panoramic Blitz Arena hero, Pip focus companion, 3-way tactile
 *               mode switcher (60s Blitz · Endless · Zen Flow), PB strip,
 *               5 mini-game preview pills, and chunky 3D Start Blitz CTA.
 *  2. Playing — Distraction-free 60-FPS arcade stage cycling fluidly across
 *               Tile Flash, Color Clash, Hyper Tap, Snap Math, and Odd Shape
 *               with Fever x4 combo escalation, floating score popups, radial
 *               confetti milestones, horizontal error shake, and crisp haptics.
 *  3. Summary — Celebratory Pip reveal, rolling AnimatedScore odometer, 3-tile
 *               stats, XP + Gems reward pill, and safe offline SQLite sync.
 */
import * as Haptics from 'expo-haptics';
import {
  Check,
  Flame,
  Gem,
  Heart,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
  Wind,
  X,
  Zap,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Polygon, Rect } from 'react-native-svg';

import { enqueuePreferenceWrite } from '@/components/settings/profile-preferences';
import { useOptionalSettings } from '@/components/settings/settings-provider';
import { getDb } from '@/db';
import { liveAudioHaptics } from '@/sdk';

import { BRIO_ART } from '../artwork';
import {
  AnimatedScore,
  BrioPressable,
  BrioScreen,
  ConfettiBurst,
  FloatingBob,
  PipCompanion,
  ShinyProgressBar,
  TactileButton,
  TactileCard,
  ThemeSwitchPill,
} from '../components';
import { useBrioJournal } from '../data';
import {
  BrioFonts,
  hexAlpha,
  useBrioHapticsEnabled,
  useBrioTheme,
} from '../theme';

// ---------------------------------------------------------------------------
// Types & Constants
// ---------------------------------------------------------------------------

type BlitzPhase = 'lobby' | 'playing' | 'summary';
type BlitzMode = 'sprint' | 'endless' | 'zen';
type ChannelId = 'tile-flash' | 'color-clash' | 'hyper-tap' | 'snap-math' | 'odd-shape';

interface ModeMeta {
  readonly id: BlitzMode;
  readonly label: string;
  readonly summary: string;
}

const MODES: readonly ModeMeta[] = [
  { id: 'sprint', label: '60s Blitz', summary: '60s score rush — race the clock for Fever x4' },
  { id: 'endless', label: 'Endless', summary: '3 hearts survival — keep your streak alive' },
  { id: 'zen', label: 'Zen Flow', summary: 'Untimed chill — smooth focus with zero pressure' },
] as const;

interface ChannelMeta {
  readonly id: ChannelId;
  readonly bannerTitle: string;
  readonly pillName: string;
  readonly cue: string;
  readonly accent: string;
  readonly lip: string;
  readonly solvesPerCycle: number;
}

const CHANNELS: readonly ChannelMeta[] = [
  {
    id: 'tile-flash',
    bannerTitle: 'TILE FLASH',
    pillName: 'Tile Flash',
    cue: 'Tap the tiles',
    accent: '#FF4D6D',
    lip: '#C9184A',
    solvesPerCycle: 2,
  },
  {
    id: 'color-clash',
    bannerTitle: 'COLOR CLASH',
    pillName: 'Color Clash',
    cue: 'Match the INK',
    accent: '#8B5CF6',
    lip: '#6D28D9',
    solvesPerCycle: 3,
  },
  {
    id: 'hyper-tap',
    bannerTitle: 'HYPER TAP',
    pillName: 'Hyper Tap',
    cue: 'Tap on GREEN',
    accent: '#FF9500',
    lip: '#CC7000',
    solvesPerCycle: 2,
  },
  {
    id: 'snap-math',
    bannerTitle: 'SNAP MATH',
    pillName: 'Snap Math',
    cue: 'Solve fast',
    accent: '#3B82F6',
    lip: '#1D5ED4',
    solvesPerCycle: 3,
  },
  {
    id: 'odd-shape',
    bannerTitle: 'ODD SHAPE',
    pillName: 'Odd Shape',
    cue: 'Find the odd one',
    accent: '#06B6D4',
    lip: '#0288A1',
    solvesPerCycle: 2,
  },
] as const;

const SPRINT_DURATION_MS = 60_000;
const ENDLESS_MAX_HEARTS = 3;
const TILE_FLASH_PREVIEW_MS = 950;

// Color Clash vocabulary (distinct, high-contrast primaries)
interface StroopColor {
  readonly id: 'red' | 'blue' | 'green' | 'gold';
  readonly label: string;
  readonly hex: string;
  readonly lip: string;
}

const STROOP_COLORS: readonly StroopColor[] = [
  { id: 'red', label: 'RED', hex: '#EF4444', lip: '#B91C1C' },
  { id: 'blue', label: 'BLUE', hex: '#3B82F6', lip: '#1D4ED8' },
  { id: 'green', label: 'GREEN', hex: '#10B981', lip: '#047857' },
  { id: 'gold', label: 'GOLD', hex: '#F59E0B', lip: '#B45309' },
] as const;

// Odd Shape vocabulary
type ShapeKind = 'circle' | 'square' | 'triangle' | 'diamond' | 'hexagon' | 'star';

const SHAPE_KINDS: readonly ShapeKind[] = [
  'circle',
  'square',
  'triangle',
  'diamond',
  'hexagon',
  'star',
] as const;

const SHAPE_COLORS: readonly string[] = [
  '#06B6D4',
  '#4F46E5',
  '#FF4D6D',
  '#FF9500',
  '#8B5CF6',
  '#10B981',
] as const;

interface TileFlashPuzzle {
  readonly kind: 'tile-flash';
  readonly id: number;
  readonly targets: readonly number[];
}

interface ColorClashPuzzle {
  readonly kind: 'color-clash';
  readonly id: number;
  readonly word: StroopColor;
  readonly ink: StroopColor;
  readonly options: readonly StroopColor[];
}

interface HyperTapPuzzle {
  readonly kind: 'hyper-tap';
  readonly id: number;
  readonly delayMs: number;
}

interface SnapMathPuzzle {
  readonly kind: 'snap-math';
  readonly id: number;
  readonly expression: string;
  readonly answer: number;
  readonly options: readonly number[];
  readonly basePoints: number;
}

interface OddShapeTileSpec {
  readonly shape: ShapeKind;
  readonly color: string;
  readonly hollow: boolean;
  readonly innerDot: boolean;
  readonly rotation: number;
}

interface OddShapePuzzle {
  readonly kind: 'odd-shape';
  readonly id: number;
  readonly oddIndex: number;
  readonly tiles: readonly OddShapeTileSpec[];
}

type ActivePuzzle =
  | TileFlashPuzzle
  | ColorClashPuzzle
  | HyperTapPuzzle
  | SnapMathPuzzle
  | OddShapePuzzle;

interface RunSummary {
  readonly runId: string;
  readonly mode: BlitzMode;
  readonly finalScore: number;
  readonly totalSolved: number;
  readonly attempts: number;
  readonly accuracy: number;
  readonly bestStreak: number;
  readonly xpEarned: number;
  readonly coinsEarned: number;
  readonly isNewBest: boolean;
}

interface ScorePopup {
  readonly id: number;
  readonly text: string;
  readonly accent: string;
}

interface LiveRunStats {
  runId: string;
  mode: BlitzMode;
  score: number;
  streak: number;
  bestStreak: number;
  solved: number;
  attempts: number;
  hearts: number;
  channelIndex: number;
  channelSolves: number;
}

// ---------------------------------------------------------------------------
// Deterministic-Friendly Random Helpers & Puzzle Generators
// ---------------------------------------------------------------------------

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickOne<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function shuffleArray<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function multiplierForStreak(streak: number): number {
  if (streak >= 9) return 4;
  if (streak >= 6) return 3;
  if (streak >= 3) return 2;
  return 1;
}

let nextPuzzleCounter = 1;

function generateTileFlashPuzzle(streak: number): TileFlashPuzzle {
  const count = streak >= 5 ? 4 : 3;
  const indices = shuffleArray([0, 1, 2, 3, 4, 5, 6, 7, 8]).slice(0, count);
  return {
    kind: 'tile-flash',
    id: nextPuzzleCounter++,
    targets: indices,
  };
}

function generateColorClashPuzzle(): ColorClashPuzzle {
  const word = pickOne(STROOP_COLORS);
  const differentInks = STROOP_COLORS.filter((c) => c.id !== word.id);
  const ink = pickOne(differentInks);
  return {
    kind: 'color-clash',
    id: nextPuzzleCounter++,
    word,
    ink,
    options: shuffleArray(STROOP_COLORS),
  };
}

function generateHyperTapPuzzle(): HyperTapPuzzle {
  return {
    kind: 'hyper-tap',
    id: nextPuzzleCounter++,
    delayMs: randInt(900, 2100),
  };
}

function generateSnapMathPuzzle(streak: number): SnapMathPuzzle {
  const opRoll = Math.random();
  let a = 0;
  let b = 0;
  let answer = 0;
  let expression = '';
  let basePoints = 110;

  if (opRoll < 0.38) {
    // Addition
    const hi = streak >= 6 ? 48 : streak >= 3 ? 34 : 22;
    a = randInt(7, hi);
    b = randInt(5, Math.min(29, hi));
    answer = a + b;
    expression = `${a} + ${b}`;
    basePoints = streak >= 6 ? 125 : 110;
  } else if (opRoll < 0.72) {
    // Subtraction (always positive)
    const hi = streak >= 6 ? 78 : streak >= 3 ? 52 : 34;
    a = randInt(16, hi);
    b = randInt(5, a - 4);
    answer = a - b;
    expression = `${a} − ${b}`;
    basePoints = streak >= 6 ? 125 : 110;
  } else {
    // Multiplication
    const maxFactor = streak >= 6 ? 12 : streak >= 3 ? 9 : 7;
    a = randInt(3, maxFactor);
    b = randInt(3, Math.min(9, maxFactor));
    answer = a * b;
    expression = `${a} × ${b}`;
    basePoints = 130;
  }

  // Generate 3 plausible, unique, positive integer distractors
  const deltas = shuffleArray([-10, -4, -3, -2, -1, 1, 2, 3, 4, 10]);
  const distractors = new Set<number>();
  for (const d of deltas) {
    if (distractors.size >= 3) break;
    const candidate = answer + d;
    if (candidate > 0 && candidate !== answer) {
      distractors.add(candidate);
    }
  }
  let fallback = 1;
  while (distractors.size < 3) {
    const candidate = answer + fallback;
    if (candidate > 0 && candidate !== answer) {
      distractors.add(candidate);
    }
    fallback += 1;
  }

  const options = shuffleArray([answer, ...Array.from(distractors)]);
  return {
    kind: 'snap-math',
    id: nextPuzzleCounter++,
    expression,
    answer,
    options,
    basePoints,
  };
}

function generateOddShapePuzzle(): OddShapePuzzle {
  const baseShape = pickOne(SHAPE_KINDS);
  const baseColor = pickOne(SHAPE_COLORS);
  const baseInnerDot = Math.random() < 0.5;
  const oddIndex = randInt(0, 8);

  const baseSpec: OddShapeTileSpec = {
    shape: baseShape,
    color: baseColor,
    hollow: false,
    innerDot: baseInnerDot,
    rotation: 0,
  };

  // Pick a clear, unmistakable anomaly mode
  const anomalyRoll = Math.random();
  let oddSpec: OddShapeTileSpec;

  if (anomalyRoll < 0.55) {
    // Mode A: unmistakably different shape (same color + inner dot)
    const otherShapes = SHAPE_KINDS.filter((s) => s !== baseShape);
    oddSpec = {
      ...baseSpec,
      shape: pickOne(otherShapes),
    };
  } else if (anomalyRoll < 0.8) {
    // Mode B: hollow outline vs solid fill + opposite inner dot
    oddSpec = {
      ...baseSpec,
      hollow: true,
      innerDot: !baseInnerDot,
    };
  } else {
    // Mode C: unmistakable color shift (or inverted triangle + color contrast)
    const otherColors = SHAPE_COLORS.filter((c) => c !== baseColor);
    oddSpec = {
      ...baseSpec,
      color: pickOne(otherColors),
      rotation: baseShape === 'triangle' ? 180 : baseShape === 'square' ? 45 : 0,
    };
  }

  const tiles: OddShapeTileSpec[] = Array.from({ length: 9 }, (_, idx) =>
    idx === oddIndex ? oddSpec : baseSpec,
  );

  return {
    kind: 'odd-shape',
    id: nextPuzzleCounter++,
    oddIndex,
    tiles,
  };
}

function generatePuzzleForChannel(channel: ChannelId, streak: number): ActivePuzzle {
  switch (channel) {
    case 'tile-flash':
      return generateTileFlashPuzzle(streak);
    case 'color-clash':
      return generateColorClashPuzzle();
    case 'hyper-tap':
      return generateHyperTapPuzzle();
    case 'snap-math':
      return generateSnapMathPuzzle(streak);
    case 'odd-shape':
      return generateOddShapePuzzle();
  }
}

// ---------------------------------------------------------------------------
// Geometric SVG Icon Renderer (Odd Shape)
// ---------------------------------------------------------------------------

function ShapeGlyph({ spec, size = 42 }: { spec: OddShapeTileSpec; size?: number }) {
  const fill = spec.hollow ? 'none' : spec.color;
  const stroke = spec.color;
  const strokeWidth = spec.hollow ? 4.2 : 1.5;

  return (
    <View style={{ transform: [{ rotate: `${spec.rotation}deg` }] }}>
      <Svg width={size} height={size} viewBox="0 0 48 48">
        {spec.shape === 'circle' ? (
          <Circle cx={24} cy={24} r={16} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
        ) : null}
        {spec.shape === 'square' ? (
          <Rect
            x={9}
            y={9}
            width={30}
            height={30}
            rx={6}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
        ) : null}
        {spec.shape === 'triangle' ? (
          <Polygon
            points="24,7 41,38 7,38"
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        ) : null}
        {spec.shape === 'diamond' ? (
          <Polygon
            points="24,6 42,24 24,42 6,24"
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        ) : null}
        {spec.shape === 'hexagon' ? (
          <Polygon
            points="24,6 39,15 39,33 24,42 9,33 9,15"
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        ) : null}
        {spec.shape === 'star' ? (
          <Path
            d="M24 6 L29.1 16.8 L41 18.4 L32.2 26.6 L34.5 38.4 L24 32.6 L13.5 38.4 L15.8 26.6 L7 18.4 L18.9 16.8 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        ) : null}
        {spec.innerDot ? (
          <Circle
            cx={24}
            cy={spec.shape === 'triangle' ? 28 : 24}
            r={4.2}
            fill={spec.hollow ? spec.color : '#FFFFFF'}
          />
        ) : null}
      </Svg>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export default function BrioBlitzScreen() {
  const t = useBrioTheme();
  const hapticsEnabled = useBrioHapticsEnabled();
  const settingsCtx = useOptionalSettings();
  const reducedMotion = Boolean(settingsCtx?.reduceAnimationsOverride);
  const insets = useSafeAreaInsets();
  const journal = useBrioJournal();

  // Lobby & top-level phase state
  const [phase, setPhase] = useState<BlitzPhase>('lobby');
  const [mode, setMode] = useState<BlitzMode>('sprint');
  const [localBestScore, setLocalBestScore] = useState(0);
  const [localBestStreak, setLocalBestStreak] = useState(0);

  const bestScore = Math.max(journal.data.blitzBest, localBestScore);
  const bestStreak = Math.max(journal.data.blitzBestStreak, localBestStreak);
  const bestScoreRef = useRef(bestScore);
  const bestStreakRef = useRef(bestStreak);
  bestScoreRef.current = bestScore;
  bestStreakRef.current = bestStreak;

  // Live HUD state
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [solvedCount, setSolvedCount] = useState(0);
  const [hearts, setHearts] = useState(ENDLESS_MAX_HEARTS);
  const [remainingMs, setRemainingMs] = useState(SPRINT_DURATION_MS);
  const [channelIndex, setChannelIndex] = useState(0);
  const [channelSolves, setChannelSolves] = useState(0);

  // Active mini-game state
  const [puzzle, setPuzzle] = useState<ActivePuzzle>(() => generateTileFlashPuzzle(0));
  const [tilePhase, setTilePhase] = useState<'watch' | 'input'>('watch');
  const [tilePicked, setTilePicked] = useState<number[]>([]);
  const [tileWrongIdx, setTileWrongIdx] = useState<number | null>(null);
  const [stroopFlash, setStroopFlash] = useState<{ id: string; ok: boolean } | null>(null);
  const [mathFlash, setMathFlash] = useState<{ value: number; ok: boolean } | null>(null);
  const [oddFlash, setOddFlash] = useState<{ idx: number; ok: boolean } | null>(null);
  const [reflexStage, setReflexStage] = useState<'arming' | 'go' | 'false-start' | 'hit'>('arming');
  const [reflexMs, setReflexMs] = useState<number | null>(null);

  // Juice state (popups, confetti, summary)
  const [scorePopup, setScorePopup] = useState<ScorePopup | null>(null);
  const [playBurst, setPlayBurst] = useState(0);
  const [summaryBurst, setSummaryBurst] = useState(0);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [summaryScoreDisplay, setSummaryScoreDisplay] = useState(0);

  // Authoritative mutable refs (avoid stale closures in timers & rapid taps)
  const mountedRef = useRef(true);
  const runGenRef = useRef(0);
  const puzzleGenRef = useRef(0);
  const inputLockedRef = useRef(false);
  const reflexGoAtRef = useRef<number | null>(null);
  const sprintEndAtRef = useRef<number>(0);
  const persistedRunIdRef = useRef<string | null>(null);
  const popupIdRef = useRef(1);

  const statsRef = useRef<LiveRunStats>({
    runId: '',
    mode: 'sprint',
    score: 0,
    streak: 0,
    bestStreak: 0,
    solved: 0,
    attempts: 0,
    hearts: ENDLESS_MAX_HEARTS,
    channelIndex: 0,
    channelSolves: 0,
  });

  // Tracked timers
  const timeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Native-driver animations
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const popupAnim = useRef(new Animated.Value(0)).current;
  const stageAnim = useRef(new Animated.Value(1)).current;
  const comboScaleAnim = useRef(new Animated.Value(1)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;

  // -------------------------------------------------------------------------
  // Timer Management
  // -------------------------------------------------------------------------

  const clearPuzzleTimeouts = useCallback(() => {
    timeoutsRef.current.forEach((id) => clearTimeout(id));
    timeoutsRef.current.clear();
  }, []);

  const clearSprintInterval = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    clearPuzzleTimeouts();
    clearSprintInterval();
  }, [clearPuzzleTimeouts, clearSprintInterval]);

  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    const capturedRunGen = runGenRef.current;
    const handle = setTimeout(() => {
      timeoutsRef.current.delete(handle);
      if (!mountedRef.current || runGenRef.current !== capturedRunGen) return;
      fn();
    }, ms);
    timeoutsRef.current.add(handle);
    return handle;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runGenRef.current += 1;
      puzzleGenRef.current += 1;
      clearAllTimers();
    };
  }, [clearAllTimers]);

  // Continuous pulsing ring animation for Hyper Tap
  useEffect(() => {
    if (phase !== 'playing' || puzzle.kind !== 'hyper-tap' || reducedMotion) {
      pulseAnim.setValue(0);
      return;
    }
    pulseAnim.setValue(0);
    const loop = Animated.loop(
      Animated.timing(pulseAnim, {
        toValue: 1,
        duration: reflexStage === 'go' ? 700 : 1400,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [phase, pulseAnim, puzzle.kind, reducedMotion, reflexStage]);

  // -------------------------------------------------------------------------
  // Sensory Feedback & Micro-Animations
  // -------------------------------------------------------------------------

  const triggerHaptic = useCallback(
    (kind: 'tap' | 'correct' | 'wrong' | 'milestone') => {
      if (!hapticsEnabled || Platform.OS === 'web') return;
      try {
        if (kind === 'tap') {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        } else if (kind === 'correct') {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        } else if (kind === 'wrong') {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        } else {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
      } catch {
        // Ignore unsupported haptic environments.
      }
    },
    [hapticsEnabled],
  );

  const triggerShake = useCallback(() => {
    if (reducedMotion) return;
    shakeAnim.setValue(0);
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: -11, duration: 48, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 11, duration: 48, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -7, duration: 42, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 7, duration: 42, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 38, useNativeDriver: true }),
    ]).start();
  }, [reducedMotion, shakeAnim]);

  const triggerStagePop = useCallback(() => {
    if (reducedMotion) {
      stageAnim.setValue(1);
      return;
    }
    stageAnim.setValue(0.94);
    Animated.spring(stageAnim, {
      toValue: 1,
      stiffness: 420,
      damping: 24,
      useNativeDriver: true,
    }).start();
  }, [reducedMotion, stageAnim]);

  const triggerComboPop = useCallback(() => {
    if (reducedMotion) return;
    comboScaleAnim.setValue(1.24);
    Animated.spring(comboScaleAnim, {
      toValue: 1,
      stiffness: 460,
      damping: 18,
      useNativeDriver: true,
    }).start();
  }, [comboScaleAnim, reducedMotion]);

  const showFloatingPopup = useCallback(
    (text: string, accent: string) => {
      const id = popupIdRef.current++;
      setScorePopup({ id, text, accent });
      popupAnim.setValue(0);
      Animated.timing(popupAnim, {
        toValue: 1,
        duration: 680,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished && mountedRef.current) {
          setScorePopup((cur) => (cur?.id === id ? null : cur));
        }
      });
    },
    [popupAnim],
  );

  // -------------------------------------------------------------------------
  // Safe Offline SQLite Persistence (Once Per Finished Run)
  // -------------------------------------------------------------------------

  const persistRunRewards = useCallback(
    async (
      runSummary: RunSummary,
      prevBest: number,
      prevBestStreak: number,
    ) => {
      if (runSummary.totalSolved <= 0) return;
      if (persistedRunIdRef.current === runSummary.runId) return;
      persistedRunIdRef.current = runSummary.runId;

      try {
        const db = getDb();
        if (runSummary.xpEarned > 0) {
          await db.xpAwards.award(
            runSummary.xpEarned,
            'brio_blitz_run',
            `brio-blitz:${runSummary.mode}:${runSummary.runId}`,
          );
        }
        if (runSummary.coinsEarned > 0) {
          await db.ledger.append({
            amount: runSummary.coinsEarned,
            reason: 'brio_blitz_run',
            operationId: `brio-blitz:${runSummary.runId}`,
          });
        }
        if (runSummary.finalScore > prevBest || runSummary.bestStreak > prevBestStreak) {
          await enqueuePreferenceWrite(() =>
            db.profile.update({
              settings: {
                brioBlitzBestScore: Math.max(runSummary.finalScore, prevBest),
                brioBlitzBestStreak: Math.max(runSummary.bestStreak, prevBestStreak),
              },
            }),
          );
        }
      } catch {
        // Offline/uninitialized DB fallback: keep gameplay completely smooth.
      }
    },
    [],
  );

  // -------------------------------------------------------------------------
  // Run Lifecycle (Mount Puzzle / Finish Run / Start / Exit)
  // -------------------------------------------------------------------------

  const mountPuzzle = useCallback(
    (next: ActivePuzzle) => {
      clearPuzzleTimeouts();
      puzzleGenRef.current += 1;
      const capturedPuzzleGen = puzzleGenRef.current;

      inputLockedRef.current = false;
      reflexGoAtRef.current = null;
      setPuzzle(next);
      setTilePicked([]);
      setTileWrongIdx(null);
      setStroopFlash(null);
      setMathFlash(null);
      setOddFlash(null);
      setReflexMs(null);
      triggerStagePop();

      if (next.kind === 'tile-flash') {
        setTilePhase('watch');
        scheduleTimeout(() => {
          if (puzzleGenRef.current !== capturedPuzzleGen) return;
          setTilePhase('input');
        }, TILE_FLASH_PREVIEW_MS);
      } else if (next.kind === 'hyper-tap') {
        setReflexStage('arming');
        scheduleTimeout(() => {
          if (puzzleGenRef.current !== capturedPuzzleGen) return;
          reflexGoAtRef.current = Date.now();
          setReflexStage('go');
          triggerHaptic('tap');
        }, next.delayMs);
      }
    },
    [clearPuzzleTimeouts, scheduleTimeout, triggerHaptic, triggerStagePop],
  );

  const finishRun = useCallback(() => {
    runGenRef.current += 1;
    puzzleGenRef.current += 1;
    clearAllTimers();
    inputLockedRef.current = true;

    const st = statsRef.current;
    const accuracy =
      st.attempts > 0 ? Math.min(100, Math.round((st.solved / st.attempts) * 100)) : 0;
    const xpEarned =
      st.solved > 0
        ? Math.max(15, Math.min(250, Math.round(st.score / 25) + st.solved * 3))
        : 0;
    const coinsEarned =
      st.solved > 0
        ? Math.max(5, Math.min(120, Math.round(st.score / 60) + st.bestStreak * 2))
        : 0;

    const prevBest = bestScoreRef.current;
    const prevBestStreak = bestStreakRef.current;
    const isNewBest = st.score > 0 && st.score > prevBest;

    const nextSummary: RunSummary = {
      runId: st.runId,
      mode: st.mode,
      finalScore: st.score,
      totalSolved: st.solved,
      attempts: st.attempts,
      accuracy,
      bestStreak: st.bestStreak,
      xpEarned,
      coinsEarned,
      isNewBest,
    };

    if (st.score > prevBest) setLocalBestScore(st.score);
    if (st.bestStreak > prevBestStreak) setLocalBestStreak(st.bestStreak);

    setSummary(nextSummary);
    setSummaryScoreDisplay(0);
    setPhase('summary');
    setSummaryBurst((c) => c + 1);
    scheduleTimeout(() => {
      setSummaryScoreDisplay(nextSummary.finalScore);
    }, 60);

    if (st.solved > 0) {
      liveAudioHaptics.feedback('success');
      triggerHaptic('milestone');
    }

    void persistRunRewards(nextSummary, prevBest, prevBestStreak);
  }, [clearAllTimers, persistRunRewards, scheduleTimeout, triggerHaptic]);

  const advanceNextPuzzle = useCallback(
    (didSolve: boolean) => {
      const st = statsRef.current;
      const curChannel = CHANNELS[st.channelIndex];
      let nextChannelIndex = st.channelIndex;
      let nextChannelSolves = didSolve ? st.channelSolves + 1 : st.channelSolves;

      if (nextChannelSolves >= curChannel.solvesPerCycle) {
        nextChannelIndex = (st.channelIndex + 1) % CHANNELS.length;
        nextChannelSolves = 0;
      }

      st.channelIndex = nextChannelIndex;
      st.channelSolves = nextChannelSolves;
      setChannelIndex(nextChannelIndex);
      setChannelSolves(nextChannelSolves);

      const nextChannel = CHANNELS[nextChannelIndex];
      mountPuzzle(generatePuzzleForChannel(nextChannel.id, st.streak));
    },
    [mountPuzzle],
  );

  const handleCorrect = useCallback(
    (basePoints: number, customLabel?: string, delayMs = 240) => {
      inputLockedRef.current = true;
      const st = statsRef.current;
      const nextStreak = st.streak + 1;
      const mult = multiplierForStreak(nextStreak);
      const earned = basePoints * mult;

      st.streak = nextStreak;
      st.bestStreak = Math.max(st.bestStreak, nextStreak);
      st.score += earned;
      st.solved += 1;
      st.attempts += 1;

      setScore(st.score);
      setStreak(st.streak);
      setSolvedCount(st.solved);
      triggerComboPop();

      const channelAccent = CHANNELS[st.channelIndex].accent;
      const popupText = customLabel ? `${customLabel} +${earned}!` : `+${earned}!`;
      showFloatingPopup(popupText, mult >= 4 ? t.amber : channelAccent);

      if (nextStreak > 0 && nextStreak % 5 === 0) {
        setPlayBurst((c) => c + 1);
        liveAudioHaptics.feedback('success');
        triggerHaptic('milestone');
      } else {
        liveAudioHaptics.feedback('correct');
        triggerHaptic('correct');
      }

      scheduleTimeout(() => {
        advanceNextPuzzle(true);
      }, delayMs);
    },
    [
      advanceNextPuzzle,
      scheduleTimeout,
      showFloatingPopup,
      t.amber,
      triggerComboPop,
      triggerHaptic,
    ],
  );

  const handleWrong = useCallback(
    (delayMs = 340) => {
      inputLockedRef.current = true;
      const st = statsRef.current;
      st.streak = 0;
      st.attempts += 1;
      setStreak(0);

      liveAudioHaptics.feedback('wrong');
      triggerHaptic('wrong');
      triggerShake();

      if (st.mode === 'endless') {
        const nextHearts = Math.max(0, st.hearts - 1);
        st.hearts = nextHearts;
        setHearts(nextHearts);
        if (nextHearts <= 0) {
          scheduleTimeout(() => {
            finishRun();
          }, 320);
          return;
        }
      }

      scheduleTimeout(() => {
        advanceNextPuzzle(false);
      }, delayMs);
    },
    [advanceNextPuzzle, finishRun, scheduleTimeout, triggerHaptic, triggerShake],
  );

  const startRun = useCallback(
    (selectedMode: BlitzMode) => {
      runGenRef.current += 1;
      puzzleGenRef.current += 1;
      clearAllTimers();

      const runId = `${Date.now()}-${Math.floor(Math.random() * 100_000)}`;
      statsRef.current = {
        runId,
        mode: selectedMode,
        score: 0,
        streak: 0,
        bestStreak: 0,
        solved: 0,
        attempts: 0,
        hearts: ENDLESS_MAX_HEARTS,
        channelIndex: 0,
        channelSolves: 0,
      };

      setScore(0);
      setStreak(0);
      setSolvedCount(0);
      setHearts(ENDLESS_MAX_HEARTS);
      setRemainingMs(SPRINT_DURATION_MS);
      setChannelIndex(0);
      setChannelSolves(0);
      setScorePopup(null);
      setSummary(null);
      setPhase('playing');

      liveAudioHaptics.feedback('tap');
      triggerHaptic('correct');

      if (selectedMode === 'sprint') {
        const capturedGen = runGenRef.current;
        sprintEndAtRef.current = Date.now() + SPRINT_DURATION_MS;
        intervalRef.current = setInterval(() => {
          if (!mountedRef.current || runGenRef.current !== capturedGen) {
            clearSprintInterval();
            return;
          }
          const left = Math.max(0, sprintEndAtRef.current - Date.now());
          setRemainingMs(left);
          if (left <= 0) {
            finishRun();
          }
        }, 100);
      }

      mountPuzzle(generatePuzzleForChannel(CHANNELS[0].id, 0));
    },
    [clearAllTimers, clearSprintInterval, finishRun, mountPuzzle, triggerHaptic],
  );

  const exitToLobby = useCallback(() => {
    runGenRef.current += 1;
    puzzleGenRef.current += 1;
    clearAllTimers();
    inputLockedRef.current = false;
    setScorePopup(null);
    setPhase('lobby');
    liveAudioHaptics.feedback('tap');
  }, [clearAllTimers]);

  // -------------------------------------------------------------------------
  // Mini-Game Input Handlers
  // -------------------------------------------------------------------------

  const handleTileTap = useCallback(
    (idx: number) => {
      if (inputLockedRef.current || puzzle.kind !== 'tile-flash' || tilePhase !== 'input') {
        return;
      }
      if (tilePicked.includes(idx)) return;

      if (puzzle.targets.includes(idx)) {
        const nextPicked = [...tilePicked, idx];
        setTilePicked(nextPicked);
        if (nextPicked.length >= puzzle.targets.length) {
          const pts = puzzle.targets.length >= 4 ? 150 : 120;
          handleCorrect(pts, undefined, 220);
        } else {
          liveAudioHaptics.feedback('tap');
          triggerHaptic('tap');
        }
      } else {
        setTileWrongIdx(idx);
        handleWrong(360);
      }
    },
    [handleCorrect, handleWrong, puzzle, tilePhase, tilePicked, triggerHaptic],
  );

  const handleStroopTap = useCallback(
    (colorId: StroopColor['id']) => {
      if (inputLockedRef.current || puzzle.kind !== 'color-clash') return;
      const ok = colorId === puzzle.ink.id;
      setStroopFlash({ id: colorId, ok });
      if (ok) {
        handleCorrect(100, undefined, 210);
      } else {
        handleWrong(320);
      }
    },
    [handleCorrect, handleWrong, puzzle],
  );

  const handleReflexTap = useCallback(() => {
    if (inputLockedRef.current || puzzle.kind !== 'hyper-tap') return;

    if (reflexStage === 'go') {
      const goAt = reflexGoAtRef.current ?? Date.now();
      const rt = Math.max(85, Date.now() - goAt);
      setReflexMs(rt);
      setReflexStage('hit');
      if (rt < 300) {
        handleCorrect(180, 'LIGHTNING!', 300);
      } else if (rt < 450) {
        handleCorrect(140, 'FAST!', 280);
      } else {
        handleCorrect(100, undefined, 260);
      }
    } else if (reflexStage === 'arming') {
      // False start: cancel pending arming timer, flash coral "Too soon!", and re-arm!
      clearPuzzleTimeouts();
      const capturedPuzzleGen = puzzleGenRef.current;
      setReflexStage('false-start');
      statsRef.current.streak = 0;
      setStreak(0);
      liveAudioHaptics.feedback('wrong');
      triggerHaptic('wrong');
      triggerShake();

      scheduleTimeout(() => {
        if (puzzleGenRef.current !== capturedPuzzleGen) return;
        const freshDelay = randInt(900, 2100);
        setReflexStage('arming');
        scheduleTimeout(() => {
          if (puzzleGenRef.current !== capturedPuzzleGen) return;
          reflexGoAtRef.current = Date.now();
          setReflexStage('go');
          triggerHaptic('tap');
        }, freshDelay);
      }, 650);
    }
  }, [
    clearPuzzleTimeouts,
    handleCorrect,
    puzzle,
    reflexStage,
    scheduleTimeout,
    triggerHaptic,
    triggerShake,
  ]);

  const handleMathTap = useCallback(
    (optionVal: number) => {
      if (inputLockedRef.current || puzzle.kind !== 'snap-math') return;
      const ok = optionVal === puzzle.answer;
      setMathFlash({ value: optionVal, ok });
      if (ok) {
        handleCorrect(puzzle.basePoints, undefined, 210);
      } else {
        handleWrong(320);
      }
    },
    [handleCorrect, handleWrong, puzzle],
  );

  const handleOddShapeTap = useCallback(
    (idx: number) => {
      if (inputLockedRef.current || puzzle.kind !== 'odd-shape') return;
      const ok = idx === puzzle.oddIndex;
      setOddFlash({ idx, ok });
      if (ok) {
        handleCorrect(115, undefined, 220);
      } else {
        handleWrong(340);
      }
    },
    [handleCorrect, handleWrong, puzzle],
  );

  // -------------------------------------------------------------------------
  // Derived Presentation Values
  // -------------------------------------------------------------------------

  const activeModeMeta = useMemo(
    () => MODES.find((m) => m.id === mode) ?? MODES[0],
    [mode],
  );
  const currentChannel = CHANNELS[channelIndex] ?? CHANNELS[0];
  const comboMult = multiplierForStreak(streak);
  const isFever = comboMult >= 4;

  const progressRatio = useMemo(() => {
    if (mode === 'sprint') {
      return Math.max(0, Math.min(1, remainingMs / SPRINT_DURATION_MS));
    }
    const channelFrac = channelSolves / Math.max(1, currentChannel.solvesPerCycle);
    return Math.min(1, (channelIndex + channelFrac) / CHANNELS.length);
  }, [channelIndex, channelSolves, currentChannel.solvesPerCycle, mode, remainingMs]);

  const timerLabel = `${(remainingMs / 1000).toFixed(1)}s`;
  const isUrgent = mode === 'sprint' && remainingMs <= 10_000;

  // -------------------------------------------------------------------------
  // PHASE 1: LOBBY
  // -------------------------------------------------------------------------

  if (phase === 'lobby') {
    return (
      <BrioScreen>
        <ScrollView
          testID="brio-blitz-lobby"
          contentContainerStyle={[
            styles.lobbyContent,
            { paddingBottom: Math.max(28, insets.bottom + 88) },
          ]}
          showsVerticalScrollIndicator={false}>
          {/* Top Bar */}
          <View style={styles.topBar}>
            <View style={styles.titleRow}>
              <Text style={[styles.heading, { color: t.ink, fontFamily: BrioFonts.display }]}>
                Blitz
              </Text>
              <View
                style={[
                  styles.arcadeBadge,
                  {
                    backgroundColor: t.amberSoft,
                    borderColor: hexAlpha(t.amber, 0.35),
                  },
                ]}>
                <Zap size={12} color={t.amberText} fill={t.amberText} />
                <Text
                  style={[
                    styles.arcadeBadgeText,
                    { color: t.amberText, fontFamily: BrioFonts.display },
                  ]}>
                  5-in-1 Arcade
                </Text>
              </View>
            </View>
            <ThemeSwitchPill />
          </View>

          {/* Panoramic Hero Card */}
          <TactileCard
            padding={0}
            radius={24}
            style={styles.heroCard}
            borderColor={hexAlpha(t.amber, t.dark ? 0.38 : 0.28)}>
            <View style={styles.heroImageWrap}>
              <Image
                source={BRIO_ART.heroBlitzArena}
                style={styles.heroImage}
                resizeMode="cover"
              />
              <View style={styles.heroOverlayRow}>
                <View style={styles.heroGlassPill}>
                  <Flame size={12} color="#FCD34D" fill="#FCD34D" />
                  <Text style={[styles.heroPillText, { fontFamily: BrioFonts.display }]}>
                    ARCADE GAUNTLET
                  </Text>
                </View>
                <View style={styles.heroPbPill}>
                  <Trophy size={12} color="#FCD34D" />
                  <Text style={[styles.heroPbText, { fontFamily: BrioFonts.mono }]}>
                    PB · {bestScore.toLocaleString()}
                  </Text>
                </View>
              </View>
            </View>
          </TactileCard>

          {/* Pip Focus Companion */}
          <PipCompanion
            mood="focus"
            message="5 rapid mini-games. Build a streak to trigger Fever x4!"
          />

          {/* 3-Way Tactile Mode Switcher */}
          <View style={styles.modeSection}>
            <View
              style={[
                styles.modeTrack,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}>
              {MODES.map((m) => {
                const active = mode === m.id;
                return (
                  <View key={m.id} style={styles.modeSlot}>
                    <BrioPressable
                      testID={`brio-blitz-mode-${m.id}`}
                      accessibilityLabel={m.label}
                      onPress={() => setMode(m.id)}
                      style={[
                        styles.modePill,
                        active
                          ? {
                              backgroundColor: t.surface,
                              borderColor: hexAlpha(t.amber, 0.5),
                              borderBottomColor: t.amber,
                              borderWidth: 1.5,
                              borderBottomWidth: 3,
                            }
                          : {
                              backgroundColor: 'transparent',
                              borderColor: 'transparent',
                              borderWidth: 1.5,
                              borderBottomWidth: 3,
                            },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.modePillText,
                          {
                            color: active ? t.ink : t.inkSecondary,
                            fontFamily: BrioFonts.display,
                          },
                        ]}>
                        {m.label}
                      </Text>
                    </BrioPressable>
                  </View>
                );
              })}
            </View>
            <Text
              numberOfLines={1}
              style={[
                styles.modeSummary,
                { color: t.inkSecondary, fontFamily: BrioFonts.sans },
              ]}>
              {activeModeMeta.summary}
            </Text>
          </View>

          {/* 2-Column Stats Strip */}
          <View style={styles.statsRow}>
            <TactileCard padding={14} radius={20} style={styles.statCard}>
              <View style={styles.statHeader}>
                <Trophy size={14} color={t.amber} />
                <Text
                  style={[
                    styles.statLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.display },
                  ]}>
                  BEST SCORE
                </Text>
              </View>
              <AnimatedScore
                value={bestScore}
                style={[styles.statValue, { color: t.ink }]}
              />
            </TactileCard>

            <TactileCard padding={14} radius={20} style={styles.statCard}>
              <View style={styles.statHeader}>
                <Flame size={14} color={t.coral} />
                <Text
                  style={[
                    styles.statLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.display },
                  ]}>
                  BEST STREAK
                </Text>
              </View>
              <AnimatedScore
                value={bestStreak}
                style={[styles.statValue, { color: t.ink }]}
              />
            </TactileCard>
          </View>

          {/* 5 Mini-Game Preview Pills */}
          <View style={styles.previewWrap}>
            {CHANNELS.map((ch) => (
              <View
                key={ch.id}
                style={[
                  styles.previewPill,
                  {
                    backgroundColor: t.surface,
                    borderColor: t.border,
                    borderBottomColor: t.cardLip,
                  },
                ]}>
                <View style={[styles.previewDot, { backgroundColor: ch.accent }]} />
                <Text
                  style={[
                    styles.previewLabel,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  {ch.pillName}
                </Text>
              </View>
            ))}
          </View>

          {/* Primary Launch CTA */}
          <TactileButton
            testID="brio-blitz-start"
            label="Start Blitz"
            tone="amber"
            leftIcon={<Play size={18} color="#FFFFFF" fill="#FFFFFF" />}
            onPress={() => startRun(mode)}
          />
        </ScrollView>
      </BrioScreen>
    );
  }

  // -------------------------------------------------------------------------
  // PHASE 3: VICTORY REVEAL SUMMARY
  // -------------------------------------------------------------------------

  if (phase === 'summary' && summary) {
    return (
      <BrioScreen>
        <View testID="brio-blitz-summary" style={styles.summaryHost}>
          <ConfettiBurst trigger={summaryBurst} count={22} radius={110} />
          <ScrollView
            contentContainerStyle={[
              styles.summaryContent,
              { paddingBottom: Math.max(28, insets.bottom + 36) },
            ]}
            showsVerticalScrollIndicator={false}>
            {/* Floating Pip Celebrate Hero + New Best Badge */}
            <View style={styles.summaryHeroWrap}>
              {summary.isNewBest ? (
                <View
                  style={[
                    styles.newBestBadge,
                    {
                      backgroundColor: t.amber,
                      borderColor: t.amberLip,
                    },
                  ]}>
                  <Sparkles size={13} color="#FFFFFF" />
                  <Text style={[styles.newBestText, { fontFamily: BrioFonts.display }]}>
                    New Best!
                  </Text>
                </View>
              ) : null}

              <FloatingBob amplitude={5} duration={2400}>
                <View
                  style={[
                    styles.pipCelebrateFrame,
                    {
                      borderColor: summary.isNewBest ? t.amber : t.border,
                      backgroundColor: t.amberSoft,
                    },
                  ]}>
                  <Image
                    source={BRIO_ART.pipCelebrate}
                    style={styles.pipCelebrateImg}
                    resizeMode="cover"
                  />
                </View>
              </FloatingBob>
            </View>

            {/* Huge Rolling Score */}
            <View style={styles.summaryScoreBlock}>
              <AnimatedScore
                value={summaryScoreDisplay}
                duration={720}
                style={[styles.summaryBigScore, { color: t.ink }]}
              />
              <Text
                style={[
                  styles.summaryPointsLabel,
                  { color: t.inkSecondary, fontFamily: BrioFonts.display },
                ]}>
                POINTS
              </Text>
            </View>

            {/* 3-Column Tactile Stat Tiles */}
            <View style={styles.summaryStatsRow}>
              <TactileCard padding={14} radius={18} style={styles.summaryStatTile}>
                <Text style={[styles.summaryStatNum, { color: t.ink, fontFamily: BrioFonts.mono }]}>
                  {summary.totalSolved}
                </Text>
                <Text
                  style={[
                    styles.summaryStatCap,
                    { color: t.inkSecondary, fontFamily: BrioFonts.display },
                  ]}>
                  Solved
                </Text>
              </TactileCard>

              <TactileCard padding={14} radius={18} style={styles.summaryStatTile}>
                <Text
                  style={[
                    styles.summaryStatNum,
                    { color: t.coral, fontFamily: BrioFonts.mono },
                  ]}>
                  {summary.bestStreak}
                </Text>
                <Text
                  style={[
                    styles.summaryStatCap,
                    { color: t.inkSecondary, fontFamily: BrioFonts.display },
                  ]}>
                  Best Streak
                </Text>
              </TactileCard>

              <TactileCard padding={14} radius={18} style={styles.summaryStatTile}>
                <Text
                  style={[
                    styles.summaryStatNum,
                    { color: t.mint, fontFamily: BrioFonts.mono },
                  ]}>
                  {summary.accuracy}%
                </Text>
                <Text
                  style={[
                    styles.summaryStatCap,
                    { color: t.inkSecondary, fontFamily: BrioFonts.display },
                  ]}>
                  Accuracy
                </Text>
              </TactileCard>
            </View>

            {/* Reward Pill */}
            <View
              style={[
                styles.rewardPill,
                {
                  backgroundColor: t.surface,
                  borderColor: hexAlpha(t.primary, 0.28),
                  borderBottomColor: t.cardLip,
                },
              ]}>
              <View style={styles.rewardSegment}>
                <Zap size={16} color={t.primary} fill={t.primary} />
                <Text
                  style={[
                    styles.rewardText,
                    { color: t.primary, fontFamily: BrioFonts.display },
                  ]}>
                  +{summary.xpEarned} XP
                </Text>
              </View>
              <View style={[styles.rewardDivider, { backgroundColor: t.border }]} />
              <View style={styles.rewardSegment}>
                <Gem size={16} color={t.amber} />
                <Text
                  style={[
                    styles.rewardText,
                    { color: t.amberText, fontFamily: BrioFonts.display },
                  ]}>
                  +{summary.coinsEarned} Gems
                </Text>
              </View>
            </View>

            {/* Actions */}
            <View style={styles.summaryActions}>
              <TactileButton
                testID="brio-blitz-play-again"
                label="Play Again"
                tone="primary"
                leftIcon={<RotateCcw size={18} color="#FFFFFF" strokeWidth={2.5} />}
                onPress={() => startRun(summary.mode)}
              />
              <TactileButton
                testID="brio-blitz-back-lobby"
                label="Back to Lobby"
                tone="surface"
                onPress={exitToLobby}
              />
            </View>
          </ScrollView>
        </View>
      </BrioScreen>
    );
  }

  // -------------------------------------------------------------------------
  // PHASE 2: LIVE PLAY STAGE
  // -------------------------------------------------------------------------

  const popupTranslateY = popupAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [8, -42],
  });
  const popupOpacity = popupAnim.interpolate({
    inputRange: [0, 0.18, 0.78, 1],
    outputRange: [0, 1, 1, 0],
  });
  const popupScale = popupAnim.interpolate({
    inputRange: [0, 0.25, 1],
    outputRange: [0.72, 1.12, 0.96],
  });

  const pulseScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.38],
  });
  const pulseOpacity = pulseAnim.interpolate({
    inputRange: [0, 0.3, 1],
    outputRange: [0.46, 0.26, 0],
  });

  const comboLabel = isFever ? '🔥 x4 FEVER!' : `x${comboMult}`;

  return (
    <BrioScreen>
      <View
        testID="brio-blitz-stage"
        style={[styles.playRoot, { paddingBottom: Math.max(18, insets.bottom + 12) }]}>
        {/* Confetti burst for every 5-streak milestone */}
        <ConfettiBurst trigger={playBurst} count={18} radius={96} />

        {/* TOP HUD */}
        <View style={styles.hudContainer}>
          <View style={styles.hudTopRow}>
            {/* Circular X Exit Button */}
            <BrioPressable
              testID="brio-blitz-exit"
              accessibilityLabel="Exit Blitz"
              onPress={exitToLobby}
              style={[
                styles.exitCircle,
                {
                  backgroundColor: t.surface,
                  borderColor: t.border,
                  borderBottomColor: t.cardLip,
                },
              ]}>
              <X size={18} color={t.ink} strokeWidth={2.6} />
            </BrioPressable>

            {/* Thick ShinyProgressBar */}
            <View style={styles.hudBarSlot}>
              <ShinyProgressBar
                progress={progressRatio}
                height={14}
                color={isUrgent ? t.coral : isFever ? t.amber : currentChannel.accent}
              />
            </View>

            {/* Mode Right Indicator: Timer / 3 Hearts / ZEN Pill */}
            {mode === 'sprint' ? (
              <View
                style={[
                  styles.timerChip,
                  {
                    backgroundColor: isUrgent ? t.coralSoft : t.surface,
                    borderColor: isUrgent ? t.coral : t.border,
                    borderBottomColor: isUrgent ? t.coralLip : t.cardLip,
                  },
                ]}>
                <Timer size={13} color={isUrgent ? t.coral : t.inkSecondary} strokeWidth={2.5} />
                <Text
                  style={[
                    styles.timerText,
                    {
                      color: isUrgent ? t.coral : t.ink,
                      fontFamily: BrioFonts.mono,
                    },
                  ]}>
                  {timerLabel}
                </Text>
              </View>
            ) : mode === 'endless' ? (
              <View
                style={[
                  styles.heartsChip,
                  {
                    backgroundColor: t.surface,
                    borderColor: t.border,
                    borderBottomColor: t.cardLip,
                  },
                ]}>
                {[0, 1, 2].map((i) => {
                  const alive = i < hearts;
                  return (
                    <Heart
                      key={i}
                      size={15}
                      color={alive ? t.coral : t.inkMuted}
                      fill={alive ? t.coral : 'transparent'}
                      strokeWidth={2.3}
                    />
                  );
                })}
              </View>
            ) : (
              <View
                style={[
                  styles.zenChip,
                  {
                    backgroundColor: t.mintSoft,
                    borderColor: hexAlpha(t.mint, 0.4),
                  },
                ]}>
                <Wind size={13} color={t.mintText} strokeWidth={2.5} />
                <Text
                  style={[
                    styles.zenChipText,
                    { color: t.mintText, fontFamily: BrioFonts.display },
                  ]}>
                  ZEN
                </Text>
              </View>
            )}
          </View>

          {/* Score + Animated Combo Pill Row */}
          <View style={styles.hudScoreRow}>
            <View style={styles.liveScoreWrap}>
              <Text
                style={[
                  styles.liveScoreValue,
                  { color: t.ink, fontFamily: BrioFonts.mono },
                ]}>
                {score.toLocaleString()}
              </Text>
              <Text
                style={[
                  styles.liveScoreUnit,
                  { color: t.inkMuted, fontFamily: BrioFonts.display },
                ]}>
                PTS
              </Text>
            </View>

            <Animated.View
              style={[
                styles.comboPill,
                {
                  backgroundColor: isFever
                    ? t.amber
                    : comboMult >= 2
                      ? t.primarySoft
                      : t.surfaceAlt,
                  borderColor: isFever
                    ? t.amberLip
                    : comboMult >= 2
                      ? hexAlpha(t.primary, 0.35)
                      : t.border,
                  transform: [{ scale: comboScaleAnim }],
                },
              ]}>
              <Text
                style={[
                  styles.comboText,
                  {
                    color: isFever
                      ? '#FFFFFF'
                      : comboMult >= 2
                        ? t.primarySoftText
                        : t.inkSecondary,
                    fontFamily: BrioFonts.display,
                  },
                ]}>
                {comboLabel}
              </Text>
            </Animated.View>
          </View>
        </View>

        {/* CHANNEL BANNER */}
        <View style={styles.bannerWrap}>
          <View
            style={[
              styles.channelPill,
              {
                backgroundColor: currentChannel.accent,
                borderBottomColor: currentChannel.lip,
              },
            ]}>
            <Text style={[styles.channelPillTitle, { fontFamily: BrioFonts.display }]}>
              {currentChannel.bannerTitle}
            </Text>
          </View>
          <Text
            style={[
              styles.channelCue,
              { color: t.inkSecondary, fontFamily: BrioFonts.display },
            ]}>
            {currentChannel.cue}
          </Text>
        </View>

        {/* FLOATING SCORE POPUP */}
        {scorePopup ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.popupLayer,
              {
                opacity: popupOpacity,
                transform: [{ translateY: popupTranslateY }, { scale: popupScale }],
              },
            ]}>
            <Text
              style={[
                styles.popupText,
                {
                  color: scorePopup.accent,
                  fontFamily: BrioFonts.display,
                },
              ]}>
              {scorePopup.text}
            </Text>
          </Animated.View>
        ) : null}

        {/* MAIN INTERACTIVE PLAY STAGE */}
        <Animated.View
          style={[
            styles.stageArena,
            {
              transform: [{ translateX: shakeAnim }, { scale: stageAnim }],
            },
          ]}>
          {/* 1. TILE FLASH (Memory) */}
          {puzzle.kind === 'tile-flash' ? (
            <View style={styles.puzzleColumn}>
              <View
                style={[
                  styles.phaseTag,
                  {
                    backgroundColor:
                      tilePhase === 'watch' ? t.coralSoft : t.mintSoft,
                    borderColor:
                      tilePhase === 'watch'
                        ? hexAlpha(t.coral, 0.35)
                        : hexAlpha(t.mint, 0.35),
                  },
                ]}>
                <Text
                  style={[
                    styles.phaseTagText,
                    {
                      color: tilePhase === 'watch' ? t.coralText : t.mintText,
                      fontFamily: BrioFonts.display,
                    },
                  ]}>
                  {tilePhase === 'watch'
                    ? 'Watch...'
                    : `Your turn! (${tilePicked.length}/${puzzle.targets.length})`}
                </Text>
              </View>

              <View style={styles.grid3x3}>
                {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((idx) => {
                  const isTarget = puzzle.targets.includes(idx);
                  const isLit = tilePhase === 'watch' && isTarget;
                  const isPicked = tilePicked.includes(idx);
                  const isWrong = tileWrongIdx === idx;

                  let bg = t.surface;
                  let border = t.border;
                  let lip = t.cardLip;

                  if (isLit) {
                    bg = '#FF4D6D';
                    border = '#FF4D6D';
                    lip = '#C9184A';
                  } else if (isPicked) {
                    bg = t.mint;
                    border = t.mint;
                    lip = t.mintLip;
                  } else if (isWrong) {
                    bg = t.coral;
                    border = t.coral;
                    lip = t.coralLip;
                  }

                  return (
                    <Pressable
                      key={idx}
                      testID={`brio-blitz-tile-${idx}`}
                      disabled={tilePhase === 'watch'}
                      onPress={() => handleTileTap(idx)}
                      style={({ pressed }) => [
                        styles.gridTile,
                        {
                          backgroundColor: bg,
                          borderColor: border,
                          borderBottomColor: lip,
                          transform: [
                            { translateY: pressed && tilePhase === 'input' ? 3 : 0 },
                          ],
                        },
                      ]}>
                      {isPicked ? (
                        <Check size={28} color="#FFFFFF" strokeWidth={3.2} />
                      ) : isWrong ? (
                        <X size={28} color="#FFFFFF" strokeWidth={3.2} />
                      ) : isLit ? (
                        <View style={styles.litTileGloss} />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* 2. COLOR CLASH (Flexibility / Stroop) */}
          {puzzle.kind === 'color-clash' ? (
            <View style={styles.puzzleColumn}>
              <TactileCard
                padding={26}
                radius={24}
                style={styles.stroopCard}
                borderColor={hexAlpha(puzzle.ink.hex, 0.3)}>
                <Text
                  style={[
                    styles.stroopWord,
                    {
                      color: puzzle.ink.hex,
                      fontFamily: BrioFonts.display,
                    },
                  ]}>
                  {puzzle.word.label}
                </Text>
              </TactileCard>

              <View style={styles.grid2x2}>
                {puzzle.options.map((opt) => {
                  const isFlashed = stroopFlash?.id === opt.id;
                  const flashBorder = isFlashed
                    ? stroopFlash.ok
                      ? '#FFFFFF'
                      : '#151828'
                    : 'transparent';
                  return (
                    <Pressable
                      key={opt.id}
                      testID={`brio-blitz-color-${opt.id}`}
                      onPress={() => handleStroopTap(opt.id)}
                      style={({ pressed }) => [
                        styles.stroopButton,
                        {
                          backgroundColor: opt.hex,
                          borderColor: flashBorder,
                          borderBottomColor: opt.lip,
                          transform: [{ translateY: pressed ? 3 : 0 }],
                        },
                      ]}>
                      <View pointerEvents="none" style={styles.keycapGloss} />
                      <Text
                        style={[
                          styles.stroopBtnLabel,
                          { fontFamily: BrioFonts.display },
                        ]}>
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* 3. HYPER TAP (Speed / Reflex) */}
          {puzzle.kind === 'hyper-tap' ? (
            <View style={styles.reflexStageWrap}>
              {/* Animated Pulsing Ring */}
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.reflexPulseRing,
                  {
                    borderColor:
                      reflexStage === 'go'
                        ? t.mint
                        : reflexStage === 'false-start'
                          ? t.coral
                          : t.amber,
                    opacity: pulseOpacity,
                    transform: [{ scale: pulseScale }],
                  },
                ]}
              />

              <Pressable
                testID="brio-blitz-reflex-btn"
                onPressIn={handleReflexTap}
                style={({ pressed }) => [
                  styles.reflexButton,
                  {
                    backgroundColor:
                      reflexStage === 'go' || reflexStage === 'hit'
                        ? '#10B981'
                        : reflexStage === 'false-start'
                          ? t.coral
                          : t.amber,
                    borderBottomColor:
                      reflexStage === 'go' || reflexStage === 'hit'
                        ? '#047857'
                        : reflexStage === 'false-start'
                          ? t.coralLip
                          : t.amberLip,
                    transform: [{ translateY: pressed ? 5 : 0 }],
                  },
                ]}>
                <View pointerEvents="none" style={styles.reflexGloss} />
                <Text style={[styles.reflexMainText, { fontFamily: BrioFonts.display }]}>
                  {reflexStage === 'go'
                    ? 'TAP NOW!'
                    : reflexStage === 'false-start'
                      ? 'Too soon!'
                      : reflexStage === 'hit'
                        ? reflexMs !== null
                          ? `${reflexMs}ms`
                          : 'NICE!'
                        : 'WAIT...'}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* 4. SNAP MATH (Math) */}
          {puzzle.kind === 'snap-math' ? (
            <View style={styles.puzzleColumn}>
              <TactileCard
                padding={26}
                radius={24}
                style={styles.mathCard}
                borderColor={hexAlpha('#3B82F6', 0.3)}>
                <Text
                  style={[
                    styles.mathExpression,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {puzzle.expression}
                </Text>
              </TactileCard>

              <View style={styles.grid2x2}>
                {puzzle.options.map((val) => {
                  const flashed = mathFlash?.value === val;
                  const bg = flashed
                    ? mathFlash.ok
                      ? t.mint
                      : t.coral
                    : t.surface;
                  const border = flashed
                    ? mathFlash.ok
                      ? t.mint
                      : t.coral
                    : t.border;
                  const lip = flashed
                    ? mathFlash.ok
                      ? t.mintLip
                      : t.coralLip
                    : t.cardLip;
                  const textColor = flashed ? '#FFFFFF' : t.ink;

                  return (
                    <Pressable
                      key={val}
                      testID={`brio-blitz-math-${val}`}
                      onPress={() => handleMathTap(val)}
                      style={({ pressed }) => [
                        styles.mathOptionBtn,
                        {
                          backgroundColor: bg,
                          borderColor: border,
                          borderBottomColor: lip,
                          transform: [{ translateY: pressed ? 3 : 0 }],
                        },
                      ]}>
                      <Text
                        style={[
                          styles.mathOptionText,
                          { color: textColor, fontFamily: BrioFonts.mono },
                        ]}>
                        {val}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* 5. ODD SHAPE (Attention) */}
          {puzzle.kind === 'odd-shape' ? (
            <View style={styles.puzzleColumn}>
              <View style={styles.grid3x3}>
                {puzzle.tiles.map((spec, idx) => {
                  const flashed = oddFlash?.idx === idx;
                  const bg = flashed
                    ? oddFlash.ok
                      ? t.mintSoft
                      : t.coralSoft
                    : t.surface;
                  const border = flashed
                    ? oddFlash.ok
                      ? t.mint
                      : t.coral
                    : t.border;
                  const lip = flashed
                    ? oddFlash.ok
                      ? t.mintLip
                      : t.coralLip
                    : t.cardLip;

                  return (
                    <Pressable
                      key={idx}
                      testID={`brio-blitz-shape-${idx}`}
                      onPress={() => handleOddShapeTap(idx)}
                      style={({ pressed }) => [
                        styles.gridTile,
                        {
                          backgroundColor: bg,
                          borderColor: border,
                          borderBottomColor: lip,
                          transform: [{ translateY: pressed ? 3 : 0 }],
                        },
                      ]}>
                      <ShapeGlyph spec={spec} size={42} />
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </Animated.View>

        {/* Zen Mode Optional Finish Pill (only in untimed Zen once >= 1 solved) */}
        {mode === 'zen' && solvedCount > 0 ? (
          <View style={styles.zenFinishWrap}>
            <BrioPressable
              testID="brio-blitz-zen-finish"
              onPress={finishRun}
              style={[
                styles.zenFinishPill,
                {
                  backgroundColor: t.surface,
                  borderColor: t.border,
                  borderBottomColor: t.cardLip,
                },
              ]}>
              <Check size={14} color={t.mint} strokeWidth={2.8} />
              <Text
                style={[
                  styles.zenFinishText,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                Finish & Claim Rewards
              </Text>
            </BrioPressable>
          </View>
        ) : null}
      </View>
    </BrioScreen>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  // Lobby
  lobbyContent: {
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 14,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heading: {
    fontSize: 30,
    fontWeight: '900',
    letterSpacing: -0.8,
  },
  arcadeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
  },
  arcadeBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  heroCard: {
    overflow: 'hidden',
  },
  heroImageWrap: {
    position: 'relative',
    width: '100%',
    height: 176,
    overflow: 'hidden',
  },
  heroImage: {
    width: '100%',
    height: 176,
  },
  heroOverlayRow: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroGlassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: 'rgba(15, 18, 33, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  heroPillText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.9,
  },
  heroPbPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: 'rgba(15, 18, 33, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(252, 211, 77, 0.45)',
  },
  heroPbText: {
    color: '#FCD34D',
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  modeSection: {
    gap: 7,
  },
  modeTrack: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 18,
    borderWidth: 1.5,
    gap: 5,
  },
  modeSlot: {
    flex: 1,
  },
  modePill: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 14,
  },
  modePillText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  modeSummary: {
    fontSize: 12.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  statCard: {
    flex: 1,
    gap: 5,
  },
  statHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  statValue: {
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  previewWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  previewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
    borderWidth: 1.5,
    borderBottomWidth: 3,
  },
  previewDot: {
    width: 9,
    height: 9,
    borderRadius: 99,
  },
  previewLabel: {
    fontSize: 12.5,
    fontWeight: '800',
  },

  // Live Play Stage
  playRoot: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 8,
  },
  hudContainer: {
    gap: 10,
  },
  hudTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  exitCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudBarSlot: {
    flex: 1,
  },
  timerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    minWidth: 74,
    justifyContent: 'center',
  },
  timerText: {
    fontSize: 13.5,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  heartsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1.5,
    borderBottomWidth: 3,
  },
  zenChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  zenChipText: {
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  hudScoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  liveScoreWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  liveScoreValue: {
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: -0.8,
    fontVariant: ['tabular-nums'],
  },
  liveScoreUnit: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  comboPill: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 99,
    borderWidth: 1.5,
  },
  comboText: {
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  bannerWrap: {
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    marginBottom: 8,
  },
  channelPill: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 99,
    borderBottomWidth: 3,
  },
  channelPillTitle: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '900',
    letterSpacing: 1.1,
  },
  channelCue: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  popupLayer: {
    position: 'absolute',
    top: 150,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 30,
  },
  popupText: {
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: -0.5,
    textShadowColor: 'rgba(0, 0, 0, 0.14)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 6,
  },
  stageArena: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  puzzleColumn: {
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
    gap: 18,
  },
  phaseTag: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 99,
    borderWidth: 1.5,
  },
  phaseTagText: {
    fontSize: 13,
    fontWeight: '800',
  },

  // 3x3 Grid (Tile Flash & Odd Shape)
  grid3x3: {
    width: 294,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'center',
  },
  gridTile: {
    width: 90,
    height: 90,
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  litTileGloss: {
    position: 'absolute',
    top: 6,
    left: 14,
    right: 14,
    height: 5,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
  },

  // 2x2 Grid (Color Clash & Snap Math)
  stroopCard: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 120,
  },
  stroopWord: {
    fontSize: 48,
    fontWeight: '900',
    letterSpacing: 2,
  },
  grid2x2: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'space-between',
  },
  stroopButton: {
    width: '48%',
    height: 76,
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  keycapGloss: {
    position: 'absolute',
    top: 4,
    left: 16,
    right: 16,
    height: 3,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  stroopBtnLabel: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 1.2,
  },
  mathCard: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 124,
  },
  mathExpression: {
    fontSize: 42,
    fontWeight: '900',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  mathOptionBtn: {
    width: '48%',
    height: 78,
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mathOptionText: {
    fontSize: 28,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },

  // Hyper Tap (Reflex)
  reflexStageWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 240,
    height: 240,
  },
  reflexPulseRing: {
    position: 'absolute',
    width: 188,
    height: 188,
    borderRadius: 94,
    borderWidth: 4,
  },
  reflexButton: {
    width: 188,
    height: 188,
    borderRadius: 94,
    borderBottomWidth: 8,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  reflexGloss: {
    position: 'absolute',
    top: 14,
    width: 84,
    height: 10,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  reflexMainText: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: 0.6,
  },

  // Zen Finish Pill
  zenFinishWrap: {
    alignItems: 'center',
    paddingTop: 8,
  },
  zenFinishPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 99,
    borderWidth: 1.5,
    borderBottomWidth: 3,
  },
  zenFinishText: {
    fontSize: 13,
    fontWeight: '800',
  },

  // Summary Reveal
  summaryHost: {
    flex: 1,
  },
  summaryContent: {
    paddingHorizontal: 20,
    paddingTop: 22,
    alignItems: 'center',
    gap: 18,
  },
  summaryHeroWrap: {
    alignItems: 'center',
    gap: 10,
  },
  newBestBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 99,
    borderBottomWidth: 3,
  },
  newBestText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  pipCelebrateFrame: {
    width: 116,
    height: 116,
    borderRadius: 32,
    borderWidth: 3,
    overflow: 'hidden',
  },
  pipCelebrateImg: {
    width: '100%',
    height: '100%',
  },
  summaryScoreBlock: {
    alignItems: 'center',
    gap: 2,
  },
  summaryBigScore: {
    fontSize: 54,
    fontWeight: '900',
    letterSpacing: -1.5,
  },
  summaryPointsLabel: {
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 2,
  },
  summaryStatsRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
  },
  summaryStatTile: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  summaryStatNum: {
    fontSize: 22,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  summaryStatCap: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  rewardPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 99,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    gap: 14,
  },
  rewardSegment: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rewardText: {
    fontSize: 15,
    fontWeight: '900',
  },
  rewardDivider: {
    width: 1.5,
    height: 18,
    borderRadius: 99,
  },
  summaryActions: {
    width: '100%',
    gap: 12,
    marginTop: 4,
  },
});
