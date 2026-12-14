/**
 * BRIO SPRINT — Calm, Precision 5-Exercise Cognitive Sprint (Elevate × Peak DNA).
 *
 * Three focused phases:
 *  1. Lobby   — Editorial header, dark-slate panoramic hero, hairline 3-way mode
 *               selector (60s Sprint · Endless · Untimed), neutral best stats,
 *               muted 5-discipline tag list, and Slate-Cobalt primary CTA.
 *  2. Playing — Full-screen Modal stage (100% hides bottom tab bar on native & web)
 *               cycling across Pattern Grid, Ink Match, Reaction, Mental Math, and
 *               Visual Oddity with crisp 1px–1.5px bordered surfaces and calm feedback.
 *  3. Summary — Serene ceramic milestone emblem, rolling score, neutral 3-tile stats,
 *               atomic SQLite reward persistence, and honest saving/saved/retry UI.
 */
import * as Haptics from 'expo-haptics';
import {
  Check,
  Heart,
  Pause,
  Play,
  RotateCcw,
  Timer,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Easing,
  Image,
  Modal,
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
import type { DomainName } from '@/theme/tokens';

import { BRIO_ART } from '../artwork';
import {
  AnimatedScore,
  BrioPressable,
  BrioScreen,
  ConfettiBurst,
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
  type BrioTheme,
} from '../theme';

// ---------------------------------------------------------------------------
// Types & Constants
// ---------------------------------------------------------------------------

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

type BlitzPhase = 'lobby' | 'playing' | 'summary';
type BlitzMode = 'sprint' | 'endless' | 'zen';
type ChannelId = 'tile-flash' | 'color-clash' | 'hyper-tap' | 'snap-math' | 'odd-shape';
type PersistStatus = 'idle' | 'saving' | 'saved' | 'failed';
type StroopColorId = 'red' | 'blue' | 'green' | 'gold';

interface ModeMeta {
  readonly id: BlitzMode;
  readonly label: string;
  readonly summary: string;
}

const MODES: readonly ModeMeta[] = [
  {
    id: 'sprint',
    label: '60s Sprint',
    summary: '60 seconds across 5 exercises with up to 4× streak multiplier.',
  },
  {
    id: 'endless',
    label: 'Endless',
    summary: 'Three lives. Continue as long as you stay accurate.',
  },
  {
    id: 'zen',
    label: 'Untimed',
    summary: 'No timer or lives. Practice smoothly at your own pace.',
  },
] as const;

interface ChannelMeta {
  readonly id: ChannelId;
  readonly domain: DomainName;
  readonly label: string;
  readonly cue: string;
  readonly solvesPerCycle: number;
}

const CHANNELS: readonly ChannelMeta[] = [
  {
    id: 'tile-flash',
    domain: 'memory',
    label: 'Pattern Grid',
    cue: 'Recall lit tiles',
    solvesPerCycle: 2,
  },
  {
    id: 'color-clash',
    domain: 'flexibility',
    label: 'Ink Match',
    cue: 'Match ink color',
    solvesPerCycle: 3,
  },
  {
    id: 'hyper-tap',
    domain: 'speed',
    label: 'Reaction',
    cue: 'Tap on green',
    solvesPerCycle: 2,
  },
  {
    id: 'snap-math',
    domain: 'math',
    label: 'Mental Math',
    cue: 'Solve the equation',
    solvesPerCycle: 3,
  },
  {
    id: 'odd-shape',
    domain: 'attention',
    label: 'Visual Oddity',
    cue: 'Spot odd figure',
    solvesPerCycle: 2,
  },
] as const;

const SPRINT_DURATION_MS = 60_000;
const ENDLESS_MAX_LIVES = 3;
const TILE_FLASH_PREVIEW_MS = 950;

interface StroopColorSpec {
  readonly id: StroopColorId;
  readonly label: string;
}

const STROOP_SPECS: readonly StroopColorSpec[] = [
  { id: 'red', label: 'RED' },
  { id: 'blue', label: 'BLUE' },
  { id: 'green', label: 'GREEN' },
  { id: 'gold', label: 'GOLD' },
] as const;

function stroopHexForTheme(id: StroopColorId, t: BrioTheme): string {
  switch (id) {
    case 'red':
      return t.coral;
    case 'blue':
      return t.primary;
    case 'green':
      return t.mint;
    case 'gold':
      return t.amber;
  }
}

type ShapeKind = 'circle' | 'square' | 'triangle' | 'diamond' | 'hexagon' | 'star';

const SHAPE_KINDS: readonly ShapeKind[] = [
  'circle',
  'square',
  'triangle',
  'diamond',
  'hexagon',
  'star',
] as const;

const SHAPE_DOMAINS: readonly DomainName[] = [
  'memory',
  'attention',
  'speed',
  'math',
  'language',
  'flexibility',
] as const;

interface TileFlashPuzzle {
  readonly kind: 'tile-flash';
  readonly id: number;
  readonly targets: readonly number[];
}

interface ColorClashPuzzle {
  readonly kind: 'color-clash';
  readonly id: number;
  readonly word: StroopColorSpec;
  readonly ink: StroopColorSpec;
  readonly options: readonly StroopColorSpec[];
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
  readonly domain: DomainName;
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
  readonly prevBestScore: number;
  readonly prevBestStreak: number;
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
  lives: number;
  channelIndex: number;
  channelSolves: number;
}

// ---------------------------------------------------------------------------
// Puzzle Generators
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
  const word = pickOne(STROOP_SPECS);
  const differentInks = STROOP_SPECS.filter((c) => c.id !== word.id);
  const ink = pickOne(differentInks);
  return {
    kind: 'color-clash',
    id: nextPuzzleCounter++,
    word,
    ink,
    options: shuffleArray(STROOP_SPECS),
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
    const hi = streak >= 6 ? 48 : streak >= 3 ? 34 : 22;
    a = randInt(7, hi);
    b = randInt(5, Math.min(29, hi));
    answer = a + b;
    expression = `${a} + ${b}`;
    basePoints = streak >= 6 ? 125 : 110;
  } else if (opRoll < 0.72) {
    const hi = streak >= 6 ? 78 : streak >= 3 ? 52 : 34;
    a = randInt(16, hi);
    b = randInt(5, a - 4);
    answer = a - b;
    expression = `${a} − ${b}`;
    basePoints = streak >= 6 ? 125 : 110;
  } else {
    const maxFactor = streak >= 6 ? 12 : streak >= 3 ? 9 : 7;
    a = randInt(3, maxFactor);
    b = randInt(3, Math.min(9, maxFactor));
    answer = a * b;
    expression = `${a} × ${b}`;
    basePoints = 130;
  }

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
  const baseDomain = pickOne(SHAPE_DOMAINS);
  const baseHollow = Math.random() < 0.25;
  const baseInnerDot = Math.random() < 0.5;
  const oddIndex = randInt(0, 8);

  const baseSpec: OddShapeTileSpec = {
    shape: baseShape,
    domain: baseDomain,
    hollow: baseHollow,
    innerDot: baseInnerDot,
    rotation: 0,
  };

  const anomalyRoll = Math.random();
  let oddSpec: OddShapeTileSpec;

  if (anomalyRoll < 0.45) {
    // Distinct geometric shape (CVD-safe non-color difference)
    const otherShapes = SHAPE_KINDS.filter((s) => s !== baseShape);
    oddSpec = {
      ...baseSpec,
      shape: pickOne(otherShapes),
    };
  } else if (anomalyRoll < 0.75) {
    // Hollow vs. filled figure difference (CVD-safe non-color difference)
    oddSpec = {
      ...baseSpec,
      hollow: !baseHollow,
    };
  } else {
    // Inner dot difference (+ inverted triangle orientation; never color-only,
    // and never rotating a square 45deg to mimic a diamond)
    oddSpec = {
      ...baseSpec,
      innerDot: !baseInnerDot,
      rotation: baseShape === 'triangle' ? 180 : 0,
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
// Geometric SVG Renderer (Visual Oddity)
// ---------------------------------------------------------------------------

function ShapeGlyph({
  spec,
  color,
  dotColor,
  size = 40,
}: {
  spec: OddShapeTileSpec;
  color: string;
  dotColor: string;
  size?: number;
}) {
  const fill = spec.hollow ? 'none' : color;
  const stroke = color;
  const strokeWidth = spec.hollow ? 3.8 : 1.4;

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
            r={4.6}
            fill={spec.hollow ? color : dotColor}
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
  const [localSprintBestScore, setLocalSprintBestScore] = useState(0);
  const [localSprintBestStreak, setLocalSprintBestStreak] = useState(0);
  const [localEndlessBestScore, setLocalEndlessBestScore] = useState(0);
  const [localEndlessBestStreak, setLocalEndlessBestStreak] = useState(0);

  // Hydrate Endless mode personal bests from profile settings (mode-scoped)
  useEffect(() => {
    let cancelled = false;
    void getDb()
      .profile.get()
      .then((profile) => {
        if (cancelled) return;
        const settings = (profile?.settings ?? {}) as Record<string, unknown>;
        const rawScore = settings.brioEndlessBestScore;
        const rawStreak = settings.brioEndlessBestStreak;
        if (typeof rawScore === 'number' && Number.isFinite(rawScore)) {
          setLocalEndlessBestScore((prev) => Math.max(prev, rawScore));
        }
        if (typeof rawStreak === 'number' && Number.isFinite(rawStreak)) {
          setLocalEndlessBestStreak((prev) => Math.max(prev, rawStreak));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [phase]);

  const sprintBestScore = Math.max(journal.data.blitzBest, localSprintBestScore);
  const sprintBestStreak = Math.max(journal.data.blitzBestStreak, localSprintBestStreak);
  const endlessBestScore = localEndlessBestScore;
  const endlessBestStreak = localEndlessBestStreak;

  const sprintBestScoreRef = useRef(sprintBestScore);
  const sprintBestStreakRef = useRef(sprintBestStreak);
  sprintBestScoreRef.current = sprintBestScore;
  sprintBestStreakRef.current = sprintBestStreak;

  const endlessBestScoreRef = useRef(endlessBestScore);
  const endlessBestStreakRef = useRef(endlessBestStreak);
  endlessBestScoreRef.current = endlessBestScore;
  endlessBestStreakRef.current = endlessBestStreak;

  // Live HUD state
  const [paused, setPaused] = useState(false);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [solvedCount, setSolvedCount] = useState(0);
  const [lives, setLives] = useState(ENDLESS_MAX_LIVES);
  const [remainingMs, setRemainingMs] = useState(SPRINT_DURATION_MS);
  const [channelIndex, setChannelIndex] = useState(0);
  const [channelSolves, setChannelSolves] = useState(0);

  // Active exercise state
  const [puzzle, setPuzzle] = useState<ActivePuzzle>(() => generateTileFlashPuzzle(0));
  const [tilePhase, setTilePhase] = useState<'watch' | 'input'>('watch');
  const [tilePicked, setTilePicked] = useState<number[]>([]);
  const [tileWrongIdx, setTileWrongIdx] = useState<number | null>(null);
  const [stroopFlash, setStroopFlash] = useState<{ id: StroopColorId; ok: boolean } | null>(null);
  const [mathFlash, setMathFlash] = useState<{ value: number; ok: boolean } | null>(null);
  const [oddFlash, setOddFlash] = useState<{ idx: number; ok: boolean } | null>(null);
  const [reflexStage, setReflexStage] = useState<'arming' | 'go' | 'false-start' | 'hit'>('arming');
  const [reflexMs, setReflexMs] = useState<number | null>(null);

  // Summary & honest persistence state
  const [scorePopup, setScorePopup] = useState<ScorePopup | null>(null);
  const [summaryBurst, setSummaryBurst] = useState(0);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [summaryScoreDisplay, setSummaryScoreDisplay] = useState(0);
  const [persistStatus, setPersistStatus] = useState<PersistStatus>('idle');

  // Authoritative mutable refs (avoid stale closures in timers & rapid taps)
  const mountedRef = useRef(true);
  const runGenRef = useRef(0);
  const puzzleGenRef = useRef(0);
  const inputLockedRef = useRef(false);
  const pausedRef = useRef(false);
  const remainingMsRef = useRef(SPRINT_DURATION_MS);
  const tilePickedRef = useRef<number[]>([]);
  const puzzleRef = useRef<ActivePuzzle>(puzzle);
  puzzleRef.current = puzzle;
  const tilePhaseRef = useRef<'watch' | 'input'>('watch');
  const reflexStageRef = useRef<'arming' | 'go' | 'false-start' | 'hit'>('arming');
  const pendingResumeActionRef = useRef<'none' | 'advance-solved' | 'advance-wrong' | 'finish'>(
    'none',
  );
  const reflexGoAtRef = useRef<number | null>(null);
  const sprintEndAtRef = useRef<number>(0);
  const activeRunIdRef = useRef<string>('');
  const persistedRunIdRef = useRef<string | null>(null);
  const persistInFlightRef = useRef<string | null>(null);
  const popupIdRef = useRef(1);

  const statsRef = useRef<LiveRunStats>({
    runId: '',
    mode: 'sprint',
    score: 0,
    streak: 0,
    bestStreak: 0,
    solved: 0,
    attempts: 0,
    lives: ENDLESS_MAX_LIVES,
    channelIndex: 0,
    channelSolves: 0,
  });

  // Tracked timers (cleaned up on exit, finish, and unmount)
  const timeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Restrained motion animations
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

  // Subtle pulsing outer ring for Reaction target
  useEffect(() => {
    if (phase !== 'playing' || paused || puzzle.kind !== 'hyper-tap' || reducedMotion) {
      pulseAnim.setValue(0);
      return;
    }
    pulseAnim.setValue(0);
    const loop = Animated.loop(
      Animated.timing(pulseAnim, {
        toValue: 1,
        duration: reflexStage === 'go' ? 800 : 1600,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [paused, phase, pulseAnim, puzzle.kind, reducedMotion, reflexStage]);

  // -------------------------------------------------------------------------
  // Sensory Feedback & Restrained Micro-Animations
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
      Animated.timing(shakeAnim, { toValue: -7, duration: 45, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(shakeAnim, { toValue: 7, duration: 45, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(shakeAnim, { toValue: -4, duration: 40, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 40, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
  }, [reducedMotion, shakeAnim]);

  const triggerStagePop = useCallback(() => {
    if (reducedMotion) {
      stageAnim.setValue(1);
      return;
    }
    stageAnim.setValue(0.97);
    Animated.spring(stageAnim, {
      toValue: 1,
      stiffness: 420,
      damping: 26,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [reducedMotion, stageAnim]);

  const triggerComboPop = useCallback(() => {
    if (reducedMotion) return;
    comboScaleAnim.setValue(1.12);
    Animated.spring(comboScaleAnim, {
      toValue: 1,
      stiffness: 420,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [comboScaleAnim, reducedMotion]);

  const showFloatingPopup = useCallback(
    (text: string, accent: string) => {
      const id = popupIdRef.current++;
      setScorePopup({ id, text, accent });
      popupAnim.setValue(0);
      Animated.timing(popupAnim, {
        toValue: 1,
        duration: 620,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start(({ finished }) => {
        if (finished && mountedRef.current) {
          setScorePopup((cur) => (cur?.id === id ? null : cur));
        }
      });
    },
    [popupAnim],
  );

  // -------------------------------------------------------------------------
  // Atomic, Honest Offline SQLite Persistence (Idempotent Per runId)
  // -------------------------------------------------------------------------

  const persistRunRewards = useCallback(
    async (runSummary: RunSummary) => {
      const { runId, prevBestScore, prevBestStreak } = runSummary;
      if (runSummary.totalSolved <= 0) {
        if (mountedRef.current && activeRunIdRef.current === runId) {
          setPersistStatus('idle');
        }
        return;
      }
      if (persistedRunIdRef.current === runId) {
        if (mountedRef.current && activeRunIdRef.current === runId) {
          setPersistStatus('saved');
        }
        return;
      }
      if (persistInFlightRef.current === runId) {
        return;
      }

      persistInFlightRef.current = runId;
      if (mountedRef.current && activeRunIdRef.current === runId) {
        setPersistStatus('saving');
      }

      try {
        const db = getDb();
        const operationId = `brio-blitz:${runId}`;
        const xpSource = `brio-blitz:${runSummary.mode}:${runId}`;

        // Persist XP award and coin ledger entry atomically in a single transaction.
        // Checking operationId inside the transaction makes retries strictly idempotent.
        await db.transaction(async (txn) => {
          const existing = await db.ledger.getByOperation(operationId, txn);
          if (existing) {
            return;
          }
          if (runSummary.xpEarned > 0) {
            await db.xpAwards.award(
              runSummary.xpEarned,
              'brio_blitz_run',
              xpSource,
              txn,
            );
          }
          if (runSummary.coinsEarned > 0) {
            await db.ledger.append(
              {
                amount: runSummary.coinsEarned,
                reason: 'brio_blitz_run',
                operationId,
              },
              txn,
            );
          }
        });

        // Mode-scoped personal bests: Timed Sprint and Endless are stored separately,
        // and Untimed (zen) practice runs never overwrite or pollute competitive bests.
        if (
          runSummary.mode === 'sprint' &&
          (runSummary.finalScore > prevBestScore || runSummary.bestStreak > prevBestStreak)
        ) {
          await enqueuePreferenceWrite(() =>
            db.profile.update({
              settings: {
                brioBlitzBestScore: Math.max(runSummary.finalScore, prevBestScore),
                brioBlitzBestStreak: Math.max(runSummary.bestStreak, prevBestStreak),
              },
            }),
          );
        } else if (
          runSummary.mode === 'endless' &&
          (runSummary.finalScore > prevBestScore || runSummary.bestStreak > prevBestStreak)
        ) {
          await enqueuePreferenceWrite(() =>
            db.profile.update({
              settings: {
                brioEndlessBestScore: Math.max(runSummary.finalScore, prevBestScore),
                brioEndlessBestStreak: Math.max(runSummary.bestStreak, prevBestStreak),
              },
            }),
          );
        }

        persistedRunIdRef.current = runId;
        if (mountedRef.current && activeRunIdRef.current === runId) {
          if (runSummary.mode === 'sprint') {
            if (runSummary.finalScore > prevBestScore) {
              setLocalSprintBestScore(runSummary.finalScore);
            }
            if (runSummary.bestStreak > prevBestStreak) {
              setLocalSprintBestStreak(runSummary.bestStreak);
            }
          } else if (runSummary.mode === 'endless') {
            if (runSummary.finalScore > prevBestScore) {
              setLocalEndlessBestScore(runSummary.finalScore);
            }
            if (runSummary.bestStreak > prevBestStreak) {
              setLocalEndlessBestStreak(runSummary.bestStreak);
            }
          }
          setPersistStatus('saved');
        }
      } catch {
        if (mountedRef.current && activeRunIdRef.current === runId) {
          setPersistStatus('failed');
        }
      } finally {
        if (persistInFlightRef.current === runId) {
          persistInFlightRef.current = null;
        }
      }
    },
    [],
  );

  const handleRetrySave = useCallback(() => {
    if (!summary) return;
    void persistRunRewards(summary);
  }, [persistRunRewards, summary]);

  // -------------------------------------------------------------------------
  // Run Lifecycle (Mount Puzzle / Finish Run / Start / Exit)
  // -------------------------------------------------------------------------

  const mountPuzzle = useCallback(
    (next: ActivePuzzle) => {
      clearPuzzleTimeouts();
      puzzleGenRef.current += 1;
      const capturedPuzzleGen = puzzleGenRef.current;

      inputLockedRef.current = false;
      pendingResumeActionRef.current = 'none';
      reflexGoAtRef.current = null;
      tilePickedRef.current = [];
      puzzleRef.current = next;
      setPuzzle(next);
      setTilePicked([]);
      setTileWrongIdx(null);
      setStroopFlash(null);
      setMathFlash(null);
      setOddFlash(null);
      setReflexMs(null);
      triggerStagePop();

      if (next.kind === 'tile-flash') {
        tilePhaseRef.current = 'watch';
        setTilePhase('watch');
        scheduleTimeout(() => {
          if (puzzleGenRef.current !== capturedPuzzleGen || pausedRef.current) return;
          tilePhaseRef.current = 'input';
          setTilePhase('input');
        }, TILE_FLASH_PREVIEW_MS);
      } else if (next.kind === 'hyper-tap') {
        reflexStageRef.current = 'arming';
        setReflexStage('arming');
        scheduleTimeout(() => {
          if (puzzleGenRef.current !== capturedPuzzleGen || pausedRef.current) return;
          reflexGoAtRef.current = Date.now();
          reflexStageRef.current = 'go';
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
    pausedRef.current = false;
    pendingResumeActionRef.current = 'none';
    setPaused(false);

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

    const prevBestScore =
      st.mode === 'sprint'
        ? sprintBestScoreRef.current
        : st.mode === 'endless'
          ? endlessBestScoreRef.current
          : 0;
    const prevBestStreak =
      st.mode === 'sprint'
        ? sprintBestStreakRef.current
        : st.mode === 'endless'
          ? endlessBestStreakRef.current
          : 0;
    const isNewBest = st.mode !== 'zen' && st.score > 0 && st.score > prevBestScore;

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
      prevBestScore,
      prevBestStreak,
    };

    setSummary(nextSummary);
    setSummaryScoreDisplay(0);
    setPersistStatus(nextSummary.totalSolved > 0 ? 'saving' : 'idle');
    setPhase('summary');
    if (isNewBest) {
      setSummaryBurst((c) => c + 1);
    }

    scheduleTimeout(() => {
      setSummaryScoreDisplay(nextSummary.finalScore);
    }, 60);

    if (st.solved > 0) {
      liveAudioHaptics.feedback('success');
      triggerHaptic('milestone');
    }

    void persistRunRewards(nextSummary);
  }, [clearAllTimers, persistRunRewards, scheduleTimeout, triggerHaptic]);

  const startSprintTick = useCallback(() => {
    clearSprintInterval();
    const capturedGen = runGenRef.current;
    sprintEndAtRef.current = Date.now() + remainingMsRef.current;
    intervalRef.current = setInterval(() => {
      if (!mountedRef.current || runGenRef.current !== capturedGen || pausedRef.current) {
        clearSprintInterval();
        return;
      }
      const left = Math.max(0, sprintEndAtRef.current - Date.now());
      remainingMsRef.current = left;
      setRemainingMs(left);
      if (left <= 0) {
        finishRun();
      }
    }, 100);
  }, [clearSprintInterval, finishRun]);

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

  const pauseRun = useCallback(() => {
    if (pausedRef.current) return;
    if (statsRef.current.mode === 'sprint') {
      const left = Math.max(0, sprintEndAtRef.current - Date.now());
      remainingMsRef.current = left;
      setRemainingMs(left);
    }
    pausedRef.current = true;
    setPaused(true);
    clearAllTimers();
    liveAudioHaptics.feedback('tap');
  }, [clearAllTimers]);

  const resumeRun = useCallback(() => {
    if (!pausedRef.current) return;
    if (statsRef.current.mode === 'sprint' && remainingMsRef.current <= 0) {
      finishRun();
      return;
    }

    pausedRef.current = false;
    setPaused(false);
    liveAudioHaptics.feedback('tap');

    if (statsRef.current.mode === 'sprint') {
      startSprintTick();
    }

    // Resume any pending puzzle transition or timer that was suspended on pause.
    const pending = pendingResumeActionRef.current;
    if (pending !== 'none') {
      pendingResumeActionRef.current = 'none';
      if (pending === 'finish') {
        finishRun();
      } else if (pending === 'advance-solved') {
        advanceNextPuzzle(true);
      } else {
        advanceNextPuzzle(false);
      }
      return;
    }

    const active = puzzleRef.current;
    const capturedPuzzleGen = puzzleGenRef.current;
    if (active.kind === 'tile-flash' && tilePhaseRef.current === 'watch') {
      scheduleTimeout(() => {
        if (puzzleGenRef.current !== capturedPuzzleGen || pausedRef.current) return;
        tilePhaseRef.current = 'input';
        setTilePhase('input');
      }, TILE_FLASH_PREVIEW_MS);
    } else if (active.kind === 'hyper-tap' && reflexStageRef.current !== 'hit') {
      // Re-arm cleanly so pause cannot inflate or exploit reaction timing.
      reflexGoAtRef.current = null;
      reflexStageRef.current = 'arming';
      setReflexStage('arming');
      const freshDelay = randInt(850, 1800);
      scheduleTimeout(() => {
        if (puzzleGenRef.current !== capturedPuzzleGen || pausedRef.current) return;
        reflexGoAtRef.current = Date.now();
        reflexStageRef.current = 'go';
        setReflexStage('go');
        triggerHaptic('tap');
      }, freshDelay);
    }
  }, [advanceNextPuzzle, finishRun, scheduleTimeout, startSprintTick, triggerHaptic]);

  // Auto-pause and freeze Sprint/puzzle timers whenever the app leaves active foreground.
  useEffect(() => {
    if (phase !== 'playing') return;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active' && !pausedRef.current) {
        pauseRun();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [pauseRun, phase]);

  const handleCorrect = useCallback(
    (basePoints: number, customLabel?: string, delayMs = 230) => {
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

      const popupText = customLabel ? `${customLabel} · +${earned}` : `+${earned}`;
      showFloatingPopup(popupText, mult >= 4 ? t.primarySoftText : t.mintText);

      if (nextStreak > 0 && nextStreak % 5 === 0) {
        liveAudioHaptics.feedback('success');
        triggerHaptic('milestone');
      } else {
        liveAudioHaptics.feedback('correct');
        triggerHaptic('correct');
      }

      pendingResumeActionRef.current = 'advance-solved';
      scheduleTimeout(() => {
        pendingResumeActionRef.current = 'none';
        advanceNextPuzzle(true);
      }, delayMs);
    },
    [
      advanceNextPuzzle,
      scheduleTimeout,
      showFloatingPopup,
      t.mintText,
      t.primarySoftText,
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
        const nextLives = Math.max(0, st.lives - 1);
        st.lives = nextLives;
        setLives(nextLives);
        if (nextLives <= 0) {
          pendingResumeActionRef.current = 'finish';
          scheduleTimeout(() => {
            pendingResumeActionRef.current = 'none';
            finishRun();
          }, 320);
          return;
        }
      }

      pendingResumeActionRef.current = 'advance-wrong';
      scheduleTimeout(() => {
        pendingResumeActionRef.current = 'none';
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
      pausedRef.current = false;
      pendingResumeActionRef.current = 'none';
      remainingMsRef.current = SPRINT_DURATION_MS;

      const runId = `${Date.now()}-${Math.floor(Math.random() * 100_000)}`;
      activeRunIdRef.current = runId;
      statsRef.current = {
        runId,
        mode: selectedMode,
        score: 0,
        streak: 0,
        bestStreak: 0,
        solved: 0,
        attempts: 0,
        lives: ENDLESS_MAX_LIVES,
        channelIndex: 0,
        channelSolves: 0,
      };

      setPaused(false);
      setScore(0);
      setStreak(0);
      setSolvedCount(0);
      setLives(ENDLESS_MAX_LIVES);
      setRemainingMs(SPRINT_DURATION_MS);
      setChannelIndex(0);
      setChannelSolves(0);
      setScorePopup(null);
      setSummary(null);
      setPersistStatus('idle');
      setPhase('playing');

      liveAudioHaptics.feedback('tap');
      triggerHaptic('correct');

      if (selectedMode === 'sprint') {
        startSprintTick();
      }

      mountPuzzle(generatePuzzleForChannel(CHANNELS[0].id, 0));
    },
    [clearAllTimers, mountPuzzle, startSprintTick, triggerHaptic],
  );

  const handleExitToLobby = useCallback(() => {
    runGenRef.current += 1;
    puzzleGenRef.current += 1;
    clearAllTimers();
    inputLockedRef.current = false;
    pausedRef.current = false;
    pendingResumeActionRef.current = 'none';
    setPaused(false);
    setScorePopup(null);
    setPhase('lobby');
    liveAudioHaptics.feedback('tap');
  }, [clearAllTimers]);

  const handleRequestExit = useCallback(() => {
    if (pausedRef.current) {
      resumeRun();
      return;
    }
    if (statsRef.current.solved > 0) {
      pauseRun();
    } else {
      handleExitToLobby();
    }
  }, [handleExitToLobby, pauseRun, resumeRun]);

  // -------------------------------------------------------------------------
  // Exercise Input Handlers
  // -------------------------------------------------------------------------

  const handleTileTap = useCallback(
    (idx: number) => {
      if (
        pausedRef.current ||
        inputLockedRef.current ||
        puzzle.kind !== 'tile-flash' ||
        tilePhase !== 'input'
      ) {
        return;
      }
      if (tilePickedRef.current.includes(idx)) return;

      if (puzzle.targets.includes(idx)) {
        tilePickedRef.current = [...tilePickedRef.current, idx];
        setTilePicked([...tilePickedRef.current]);
        if (tilePickedRef.current.length >= puzzle.targets.length) {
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
    [handleCorrect, handleWrong, puzzle, tilePhase, triggerHaptic],
  );

  const handleStroopTap = useCallback(
    (colorId: StroopColorId) => {
      if (pausedRef.current || inputLockedRef.current || puzzle.kind !== 'color-clash') return;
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
    if (pausedRef.current || inputLockedRef.current || puzzle.kind !== 'hyper-tap') return;

    if (reflexStage === 'go') {
      const goAt = reflexGoAtRef.current ?? Date.now();
      const rt = Math.max(85, Date.now() - goAt);
      setReflexMs(rt);
      reflexStageRef.current = 'hit';
      setReflexStage('hit');
      if (rt < 300) {
        handleCorrect(180, 'Sharp', 300);
      } else if (rt < 450) {
        handleCorrect(140, 'Quick', 280);
      } else {
        handleCorrect(100, undefined, 260);
      }
    } else if (reflexStage === 'arming') {
      clearPuzzleTimeouts();
      const capturedPuzzleGen = puzzleGenRef.current;
      reflexStageRef.current = 'false-start';
      setReflexStage('false-start');
      statsRef.current.streak = 0;
      setStreak(0);
      liveAudioHaptics.feedback('wrong');
      triggerHaptic('wrong');
      triggerShake();

      scheduleTimeout(() => {
        if (puzzleGenRef.current !== capturedPuzzleGen || pausedRef.current) return;
        const freshDelay = randInt(900, 2100);
        reflexStageRef.current = 'arming';
        setReflexStage('arming');
        scheduleTimeout(() => {
          if (puzzleGenRef.current !== capturedPuzzleGen || pausedRef.current) return;
          reflexGoAtRef.current = Date.now();
          reflexStageRef.current = 'go';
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
      if (pausedRef.current || inputLockedRef.current || puzzle.kind !== 'snap-math') return;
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
      if (pausedRef.current || inputLockedRef.current || puzzle.kind !== 'odd-shape') return;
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
  const displayedBestScore = mode === 'endless' ? endlessBestScore : sprintBestScore;
  const displayedBestStreak = mode === 'endless' ? endlessBestStreak : sprintBestStreak;
  const heroEyebrowLabel =
    mode === 'sprint' ? 'TIMED SPRINT' : mode === 'endless' ? 'ENDLESS' : 'UNTIMED';
  const heroBestCaption =
    mode === 'zen'
      ? 'Practice mode'
      : `Personal best: ${displayedBestScore.toLocaleString()}`;
  const currentChannel = CHANNELS[channelIndex] ?? CHANNELS[0];
  const currentSwatch = t.domains[currentChannel.domain];
  const comboMult = multiplierForStreak(streak);

  const progressRatio = useMemo(() => {
    if (mode === 'sprint') {
      return Math.max(0, Math.min(1, remainingMs / SPRINT_DURATION_MS));
    }
    const channelFrac = channelSolves / Math.max(1, currentChannel.solvesPerCycle);
    return Math.min(1, (channelIndex + channelFrac) / CHANNELS.length);
  }, [channelIndex, channelSolves, currentChannel.solvesPerCycle, mode, remainingMs]);

  const timerLabel = `${(remainingMs / 1000).toFixed(1)}s`;
  const isUrgent = mode === 'sprint' && remainingMs <= 10_000;

  const popupTranslateY = popupAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [6, -28],
  });
  const popupOpacity = popupAnim.interpolate({
    inputRange: [0, 0.2, 0.78, 1],
    outputRange: [0, 1, 1, 0],
  });

  const pulseScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.24],
  });
  const pulseOpacity = pulseAnim.interpolate({
    inputRange: [0, 0.3, 1],
    outputRange: [0.32, 0.16, 0],
  });

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <BrioScreen>
      {phase === 'summary' && summary ? (
        // -------------------------------------------------------------------
        // PHASE 3: SUMMARY
        // -------------------------------------------------------------------
        <View testID="brio-blitz-summary" style={styles.summaryHost}>
          <ConfettiBurst trigger={summaryBurst} count={10} radius={64} />
          <ScrollView
            contentContainerStyle={[
              styles.summaryContent,
              { paddingBottom: Math.max(28, insets.bottom + 96) },
            ]}
            showsVerticalScrollIndicator={false}>
            {/* Milestone Emblem */}
            <View style={styles.summaryHeroWrap}>
              {summary.isNewBest ? (
                <View
                  style={[
                    styles.newBestPill,
                    {
                      backgroundColor: t.primarySoft,
                      borderColor: hexAlpha(t.primary, 0.25),
                    },
                  ]}>
                  <Text
                    style={[
                      styles.newBestText,
                      { color: t.primarySoftText, fontFamily: BrioFonts.display },
                    ]}>
                    NEW PERSONAL BEST
                  </Text>
                </View>
              ) : null}

              <View
                style={[
                  styles.milestoneFrame,
                  {
                    borderColor: t.border,
                    backgroundColor: t.surfaceAlt,
                  },
                ]}>
                <Image
                  source={BRIO_ART.heroVictoryChest}
                  style={styles.milestoneImg}
                  resizeMode="cover"
                />
              </View>
            </View>

            {/* Rolling Score */}
            <View style={styles.summaryScoreBlock}>
              <AnimatedScore
                value={summaryScoreDisplay}
                duration={640}
                style={[styles.summaryBigScore, { color: t.ink }]}
              />
              <Text
                style={[
                  styles.summaryPointsLabel,
                  { color: t.inkMuted, fontFamily: BrioFonts.display },
                ]}>
                POINTS
              </Text>
            </View>

            {/* 3 Neutral Stat Tiles */}
            <View style={styles.summaryStatsRow}>
              <TactileCard padding={14} radius={14} style={styles.summaryStatTile}>
                <Text
                  style={[
                    styles.summaryStatNum,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {summary.totalSolved}
                </Text>
                <Text
                  style={[
                    styles.summaryStatCap,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Solved
                </Text>
              </TactileCard>

              <TactileCard padding={14} radius={14} style={styles.summaryStatTile}>
                <Text
                  style={[
                    styles.summaryStatNum,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {summary.bestStreak}
                </Text>
                <Text
                  style={[
                    styles.summaryStatCap,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Best Streak
                </Text>
              </TactileCard>

              <TactileCard padding={14} radius={14} style={styles.summaryStatTile}>
                <Text
                  style={[
                    styles.summaryStatNum,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {summary.accuracy}%
                </Text>
                <Text
                  style={[
                    styles.summaryStatCap,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Accuracy
                </Text>
              </TactileCard>
            </View>

            {/* Honest Reward Persistence Row */}
            {summary.totalSolved > 0 ? (
              <View
                testID="brio-blitz-persist-status"
                style={[
                  styles.rewardStatusCard,
                  persistStatus === 'saved'
                    ? {
                        backgroundColor: t.mintSoft,
                        borderColor: hexAlpha(t.mint, 0.3),
                      }
                    : persistStatus === 'failed'
                      ? {
                          backgroundColor: t.coralSoft,
                          borderColor: hexAlpha(t.coral, 0.35),
                        }
                      : {
                          backgroundColor: t.surface,
                          borderColor: t.border,
                        },
                ]}>
                {persistStatus === 'saved' ? (
                  <View style={styles.rewardStatusRow}>
                    <Check size={15} color={t.mintText} strokeWidth={2.4} />
                    <Text
                      style={[
                        styles.rewardStatusText,
                        { color: t.mintText, fontFamily: BrioFonts.sans },
                      ]}>
                      Saved · +{summary.xpEarned} XP · +{summary.coinsEarned} coins
                    </Text>
                  </View>
                ) : persistStatus === 'failed' ? (
                  <View style={styles.rewardFailedWrap}>
                    <Text
                      style={[
                        styles.rewardStatusText,
                        { color: t.coralText, fontFamily: BrioFonts.sans },
                      ]}>
                      Could not save rewards
                    </Text>
                    <BrioPressable
                      testID="brio-blitz-retry-save"
                      accessibilityLabel="Retry save"
                      onPress={handleRetrySave}
                      style={[
                        styles.retryBtn,
                        {
                          backgroundColor: t.surface,
                          borderColor: hexAlpha(t.coral, 0.45),
                        },
                      ]}>
                      <RotateCcw size={13} color={t.coralText} strokeWidth={2.2} />
                      <Text
                        style={[
                          styles.retryBtnText,
                          { color: t.coralText, fontFamily: BrioFonts.display },
                        ]}>
                        Retry save
                      </Text>
                    </BrioPressable>
                  </View>
                ) : (
                  <Text
                    style={[
                      styles.rewardStatusText,
                      { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    Saving rewards...
                  </Text>
                )}
              </View>
            ) : (
              <View
                style={[
                  styles.rewardStatusCard,
                  { backgroundColor: t.surface, borderColor: t.border },
                ]}>
                <Text
                  style={[
                    styles.rewardStatusText,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  No exercises completed this run
                </Text>
              </View>
            )}

            {/* Actions */}
            <View style={styles.summaryActions}>
              <TactileButton
                testID="brio-blitz-play-again"
                label="Play Again"
                tone="primary"
                leftIcon={<RotateCcw size={16} color={t.primaryOn} strokeWidth={2.3} />}
                onPress={() => startRun(summary.mode)}
              />
              <TactileButton
                testID="brio-blitz-back-lobby"
                label="Done"
                tone="surface"
                onPress={handleExitToLobby}
              />
            </View>
          </ScrollView>
        </View>
      ) : (
        // -------------------------------------------------------------------
        // PHASE 1: CALM, FOCUSED LOBBY
        // -------------------------------------------------------------------
        <ScrollView
          testID="brio-blitz-lobby"
          contentContainerStyle={[
            styles.lobbyContent,
            { paddingBottom: Math.max(28, insets.bottom + 88) },
          ]}
          showsVerticalScrollIndicator={false}>
          {/* Clean Header */}
          <View style={styles.topBar}>
            <View>
              <Text
                style={[
                  styles.heading,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                Sprint
              </Text>
              <Text
                style={[
                  styles.subCaption,
                  { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                ]}>
                5-exercise mix
              </Text>
            </View>
            <ThemeSwitchPill />
          </View>

          {/* Refined Panoramic Hero Card */}
          <TactileCard
            padding={0}
            radius={18}
            style={styles.heroCard}
            borderColor={t.border}>
            <View style={styles.heroImageWrap}>
              <Image
                source={BRIO_ART.heroBlitzArena}
                style={styles.heroImage}
                resizeMode="cover"
              />
              <View style={[styles.heroScrim, { pointerEvents: 'none' }]} />
              <View style={styles.heroTextCol}>
                <Text
                  style={[
                    styles.heroEyebrow,
                    { fontFamily: BrioFonts.display },
                  ]}>
                  {heroEyebrowLabel}
                </Text>
                <Text
                  style={[
                    styles.heroBestLine,
                    { fontFamily: BrioFonts.display },
                  ]}>
                  {heroBestCaption}
                </Text>
              </View>
            </View>
          </TactileCard>

          {/* Hairline 3-Way Segmented Mode Selector */}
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
                              borderColor: t.border,
                              borderWidth: 1,
                              boxShadow: t.dark
                                ? 'none'
                                : '0 1px 2px rgba(15, 23, 42, 0.06)',
                            }
                          : {
                              backgroundColor: 'transparent',
                              borderColor: 'transparent',
                              borderWidth: 1,
                            },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.modePillText,
                          {
                            color: active ? t.ink : t.inkSecondary,
                            fontWeight: active ? '700' : '500',
                            fontFamily: BrioFonts.sans,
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

          {/* 2-Column Mode-Scoped Neutral Stats Strip */}
          <View style={styles.statsRow}>
            {mode === 'zen' ? (
              <>
                <TactileCard padding={16} radius={16} style={styles.statCard}>
                  <Text
                    style={[
                      styles.statLabel,
                      { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    Mode
                  </Text>
                  <Text
                    style={[
                      styles.statValue,
                      { color: t.ink, fontFamily: BrioFonts.display },
                    ]}>
                    Practice
                  </Text>
                </TactileCard>

                <TactileCard padding={16} radius={16} style={styles.statCard}>
                  <Text
                    style={[
                      styles.statLabel,
                      { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    Records
                  </Text>
                  <Text
                    style={[
                      styles.statValue,
                      { color: t.inkSecondary, fontFamily: BrioFonts.display },
                    ]}>
                    Unranked
                  </Text>
                </TactileCard>
              </>
            ) : (
              <>
                <TactileCard padding={16} radius={16} style={styles.statCard}>
                  <Text
                    style={[
                      styles.statLabel,
                      { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    Best Score
                  </Text>
                  <AnimatedScore
                    value={displayedBestScore}
                    style={[styles.statValue, { color: t.ink }]}
                  />
                </TactileCard>

                <TactileCard padding={16} radius={16} style={styles.statCard}>
                  <Text
                    style={[
                      styles.statLabel,
                      { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    Best Streak
                  </Text>
                  <AnimatedScore
                    value={displayedBestStreak}
                    style={[styles.statValue, { color: t.ink }]}
                  />
                </TactileCard>
              </>
            )}
          </View>

          {/* Understated 5-Discipline Tag List */}
          <View style={styles.previewWrap}>
            {CHANNELS.map((ch) => (
              <View
                key={ch.id}
                style={[
                  styles.previewTag,
                  {
                    backgroundColor: t.surface,
                    borderColor: t.border,
                  },
                ]}>
                <View
                  style={[
                    styles.previewDot,
                    { backgroundColor: t.domains[ch.domain].accent },
                  ]}
                />
                <Text
                  style={[
                    styles.previewLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  {ch.label}
                </Text>
              </View>
            ))}
          </View>

          {/* Elevate Slate-Cobalt Primary Launch CTA */}
          <TactileButton
            testID="brio-blitz-start"
            label={
              mode === 'sprint'
                ? 'Start Sprint'
                : mode === 'endless'
                  ? 'Start Endless'
                  : 'Start Practice'
            }
            tone="primary"
            leftIcon={<Play size={16} color={t.primaryOn} fill={t.primaryOn} />}
            onPress={() => startRun(mode)}
          />
        </ScrollView>
      )}

      {/* ------------------------------------------------------------------- */}
      {/* PHASE 2: FULL-SCREEN DISTRACTION-FREE LIVE STAGE MODAL              */}
      {/* ------------------------------------------------------------------- */}
      <Modal
        visible={phase === 'playing'}
        animationType="fade"
        presentationStyle="fullScreen"
        statusBarTranslucent
        onRequestClose={handleRequestExit}>
        {phase === 'playing' ? (
          <View
            testID="brio-blitz-stage"
            style={[
              styles.playRoot,
              {
                backgroundColor: t.canvas,
                paddingTop: Math.max(14, insets.top + 8),
                paddingBottom: Math.max(20, insets.bottom + 12),
              },
            ]}>
            {/* Clean Top Bar */}
            <View style={styles.hudContainer}>
              <View style={styles.hudTopRow}>
                <BrioPressable
                  testID="brio-blitz-exit"
                  accessibilityLabel="Exit Sprint"
                  onPress={handleRequestExit}
                  style={[
                    styles.exitCircle,
                    {
                      backgroundColor: t.surface,
                      borderColor: t.border,
                    },
                  ]}>
                  <X size={18} color={t.inkSecondary} strokeWidth={2.2} />
                </BrioPressable>

                <View style={styles.hudBarSlot}>
                  <ShinyProgressBar
                    progress={progressRatio}
                    height={6}
                    color={isUrgent ? t.coral : currentSwatch.accent}
                  />
                </View>

                {mode === 'sprint' ? (
                  <View
                    style={[
                      styles.modeReadoutChip,
                      {
                        backgroundColor: isUrgent ? t.coralSoft : t.surface,
                        borderColor: isUrgent ? hexAlpha(t.coral, 0.45) : t.border,
                      },
                    ]}>
                    <Timer
                      size={13}
                      color={isUrgent ? t.coralText : t.inkSecondary}
                      strokeWidth={2}
                    />
                    <Text
                      style={[
                        styles.timerText,
                        {
                          color: isUrgent ? t.coralText : t.ink,
                          fontFamily: BrioFonts.mono,
                        },
                      ]}>
                      {timerLabel}
                    </Text>
                  </View>
                ) : mode === 'endless' ? (
                  <View
                    style={[
                      styles.modeReadoutChip,
                      {
                        backgroundColor: t.surface,
                        borderColor: t.border,
                      },
                    ]}>
                    {[0, 1, 2].map((i) => {
                      const alive = i < lives;
                      return (
                        <Heart
                          key={i}
                          size={13}
                          color={alive ? t.coral : t.inkMuted}
                          fill={alive ? t.coral : 'transparent'}
                          strokeWidth={2}
                        />
                      );
                    })}
                  </View>
                ) : (
                  <View
                    style={[
                      styles.modeReadoutChip,
                      {
                        backgroundColor: t.surface,
                        borderColor: t.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.untimedText,
                        { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                      ]}>
                      Untimed
                    </Text>
                  </View>
                )}

                <BrioPressable
                  testID="brio-blitz-pause"
                  accessibilityLabel="Pause Sprint"
                  onPress={pauseRun}
                  style={[
                    styles.pauseCircle,
                    {
                      backgroundColor: t.surface,
                      borderColor: t.border,
                    },
                  ]}>
                  <Pause size={17} color={t.inkSecondary} strokeWidth={2.2} />
                </BrioPressable>
              </View>

              {/* Tabular Score & Subtle Multiplier Pill */}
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
                      { color: t.inkMuted, fontFamily: BrioFonts.sans },
                    ]}>
                    pts
                  </Text>
                </View>

                <Animated.View
                  style={[
                    styles.comboPill,
                    {
                      backgroundColor:
                        comboMult >= 4
                          ? t.primarySoft
                          : comboMult >= 2
                            ? t.surfaceAlt
                            : t.surface,
                      borderColor:
                        comboMult >= 4 ? hexAlpha(t.primary, 0.35) : t.border,
                      transform: [{ scale: comboScaleAnim }],
                    },
                  ]}>
                  <Text
                    style={[
                      styles.comboText,
                      {
                        color:
                          comboMult >= 4
                            ? t.primarySoftText
                            : comboMult >= 2
                              ? t.ink
                              : t.inkSecondary,
                        fontFamily: BrioFonts.mono,
                      },
                    ]}>
                    {comboMult}×
                  </Text>
                </Animated.View>
              </View>
            </View>

            {/* Tightly Grouped Centered Stage Body (Prompt + Puzzle Board) */}
            <View style={styles.stageBody}>
              {/* Quiet Floating Delta Feedback */}
              {scorePopup ? (
                <Animated.View
                  style={[
                    styles.popupLayer,
                    {
                      pointerEvents: 'none',
                      opacity: popupOpacity,
                      transform: [{ translateY: popupTranslateY }],
                    },
                  ]}>
                  <Text
                    style={[
                      styles.popupText,
                      { color: scorePopup.accent, fontFamily: BrioFonts.mono },
                    ]}>
                    {scorePopup.text}
                  </Text>
                </Animated.View>
              ) : null}

              {/* Clean Channel Header */}
              <View style={styles.channelHeader}>
                <View
                  style={[
                    styles.channelTag,
                    {
                      backgroundColor: currentSwatch.soft,
                      borderColor: currentSwatch.softBorder,
                    },
                  ]}>
                  <View
                    style={[
                      styles.channelDot,
                      { backgroundColor: currentSwatch.accent },
                    ]}
                  />
                  <Text
                    style={[
                      styles.channelLabel,
                      { color: currentSwatch.softText, fontFamily: BrioFonts.display },
                    ]}>
                    {currentChannel.label}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.channelCue,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  {currentChannel.cue}
                </Text>
              </View>

              {/* Main Exercise Stage */}
              <Animated.View
                style={[
                  styles.stageArena,
                  {
                    transform: [{ translateX: shakeAnim }, { scale: stageAnim }],
                  },
                ]}>
              {/* 1. Pattern Grid (Memory) */}
              {puzzle.kind === 'tile-flash' ? (
                <View style={styles.puzzleColumn}>
                  <Text
                    style={[
                      styles.phaseCaption,
                      { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    {tilePhase === 'watch'
                      ? 'Observe pattern'
                      : `Select tiles · ${tilePicked.length}/${puzzle.targets.length}`}
                  </Text>

                  <View style={styles.grid3x3}>
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((idx) => {
                      const isTarget = puzzle.targets.includes(idx);
                      const isLit = tilePhase === 'watch' && isTarget;
                      const isPicked = tilePicked.includes(idx);
                      const isWrong = tileWrongIdx === idx;

                      let bg = t.surface;
                      let border = t.border;
                      if (isLit) {
                        bg = t.domains.memory.accent;
                        border = t.domains.memory.accent;
                      } else if (isPicked) {
                        bg = t.mint;
                        border = t.mint;
                      } else if (isWrong) {
                        bg = t.coral;
                        border = t.coral;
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
                              opacity: pressed && tilePhase === 'input' ? 0.82 : 1,
                            },
                          ]}>
                          {isPicked ? (
                            <Check size={24} color={t.mintOn} strokeWidth={2.6} />
                          ) : isWrong ? (
                            <X size={24} color={t.coralOn} strokeWidth={2.6} />
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {/* 2. Ink Match (Flexibility / Stroop) */}
              {puzzle.kind === 'color-clash' ? (
                <View style={styles.puzzleColumn}>
                  <TactileCard padding={28} radius={18} style={styles.promptCard}>
                    <Text
                      style={[
                        styles.stroopWord,
                        {
                          color: stroopHexForTheme(puzzle.ink.id, t),
                          fontFamily: BrioFonts.display,
                        },
                      ]}>
                      {puzzle.word.label}
                    </Text>
                  </TactileCard>

                  <View style={styles.grid2x2}>
                    {puzzle.options.map((opt) => {
                      const flashed = stroopFlash?.id === opt.id;
                      const bg = flashed
                        ? stroopFlash.ok
                          ? t.mintSoft
                          : t.coralSoft
                        : t.surface;
                      const border = flashed
                        ? stroopFlash.ok
                          ? t.mint
                          : t.coral
                        : t.border;
                      const optHex = stroopHexForTheme(opt.id, t);

                      return (
                        <Pressable
                          key={opt.id}
                          testID={`brio-blitz-color-${opt.id}`}
                          onPress={() => handleStroopTap(opt.id)}
                          style={({ pressed }) => [
                            styles.optionTile,
                            {
                              backgroundColor: bg,
                              borderColor: border,
                              opacity: pressed ? 0.82 : 1,
                            },
                          ]}>
                          <View
                            style={[
                              styles.stroopSwatch,
                              { backgroundColor: optHex },
                            ]}
                          />
                          <Text
                            style={[
                              styles.stroopBtnLabel,
                              { color: t.ink, fontFamily: BrioFonts.display },
                            ]}>
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {/* 3. Reaction (Speed) */}
              {puzzle.kind === 'hyper-tap' ? (
                <View style={styles.reflexStageWrap}>
                  <Animated.View
                    style={[
                      styles.reflexPulseRing,
                      {
                        pointerEvents: 'none',
                        borderColor:
                          reflexStage === 'go'
                            ? t.mint
                            : reflexStage === 'false-start'
                              ? t.coral
                              : t.domains.speed.accent,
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
                          reflexStage === 'go'
                            ? t.mint
                            : reflexStage === 'hit'
                              ? t.mintSoft
                              : reflexStage === 'false-start'
                                ? t.coralSoft
                                : t.surface,
                        borderColor:
                          reflexStage === 'go' || reflexStage === 'hit'
                            ? t.mint
                            : reflexStage === 'false-start'
                              ? t.coral
                              : t.domains.speed.accent,
                        opacity: pressed ? 0.88 : 1,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.reflexMainText,
                        {
                          color:
                            reflexStage === 'go'
                              ? t.mintOn
                              : reflexStage === 'hit'
                                ? t.mintText
                                : reflexStage === 'false-start'
                                  ? t.coralText
                                  : t.inkSecondary,
                          fontFamily:
                            reflexStage === 'hit'
                              ? BrioFonts.mono
                              : BrioFonts.display,
                        },
                      ]}>
                      {reflexStage === 'go'
                        ? 'Tap now'
                        : reflexStage === 'false-start'
                          ? 'Too early'
                          : reflexStage === 'hit'
                            ? reflexMs !== null
                              ? `${reflexMs} ms`
                              : 'Done'
                            : 'Wait...'}
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              {/* 4. Mental Math (Math) */}
              {puzzle.kind === 'snap-math' ? (
                <View style={styles.puzzleColumn}>
                  <TactileCard padding={28} radius={18} style={styles.promptCard}>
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
                          ? t.mintSoft
                          : t.coralSoft
                        : t.surface;
                      const border = flashed
                        ? mathFlash.ok
                          ? t.mint
                          : t.coral
                        : t.border;
                      const textColor = flashed
                        ? mathFlash.ok
                          ? t.mintText
                          : t.coralText
                        : t.ink;

                      return (
                        <Pressable
                          key={val}
                          testID={`brio-blitz-math-${val}`}
                          onPress={() => handleMathTap(val)}
                          style={({ pressed }) => [
                            styles.optionTile,
                            {
                              backgroundColor: bg,
                              borderColor: border,
                              opacity: pressed ? 0.82 : 1,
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

              {/* 5. Visual Oddity (Attention) */}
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
                      const swatch = t.domains[spec.domain];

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
                              opacity: pressed ? 0.82 : 1,
                            },
                          ]}>
                          <ShapeGlyph
                            spec={spec}
                            color={swatch.accent}
                            dotColor={t.surface}
                            size={40}
                          />
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </Animated.View>
            </View>

            {/* Untimed Mode Finish Action */}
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
                    },
                  ]}>
                  <Check size={14} color={t.mint} strokeWidth={2.4} />
                  <Text
                    style={[
                      styles.zenFinishText,
                      { color: t.ink, fontFamily: BrioFonts.display },
                    ]}>
                    Finish session
                  </Text>
                </BrioPressable>
              </View>
            ) : null}

            {/* Calm Opaque Pause / Exit Overlay (obscures active puzzle) */}
            {paused ? (
              <View
                testID="brio-blitz-pause-overlay"
                style={[
                  styles.pauseOverlay,
                  {
                    backgroundColor: t.canvas,
                    paddingTop: Math.max(24, insets.top + 16),
                    paddingBottom: Math.max(24, insets.bottom + 16),
                  },
                ]}>
                <TactileCard padding={22} radius={20} style={styles.pauseCard}>
                  <View
                    style={[
                      styles.pauseBadge,
                      {
                        backgroundColor: t.surfaceAlt,
                        borderColor: t.border,
                      },
                    ]}>
                    <Pause size={20} color={t.ink} strokeWidth={2.2} />
                  </View>

                  <Text
                    style={[
                      styles.pauseTitle,
                      { color: t.ink, fontFamily: BrioFonts.display },
                    ]}>
                    Paused
                  </Text>

                  <Text
                    style={[
                      styles.pauseMeta,
                      { color: t.inkSecondary, fontFamily: BrioFonts.mono },
                    ]}>
                    {mode === 'sprint'
                      ? `${timerLabel} left · ${score.toLocaleString()} pts · ${solvedCount} solved`
                      : mode === 'endless'
                        ? `${lives} ${lives === 1 ? 'life' : 'lives'} · ${score.toLocaleString()} pts · ${solvedCount} solved`
                        : `${score.toLocaleString()} pts · ${solvedCount} solved`}
                  </Text>

                  <View style={styles.pauseActions}>
                    <TactileButton
                      testID="brio-blitz-resume"
                      label="Resume"
                      tone="primary"
                      leftIcon={<Play size={16} color={t.primaryOn} fill={t.primaryOn} />}
                      onPress={resumeRun}
                    />
                    <TactileButton
                      testID="brio-blitz-finish-save"
                      label="Finish & Save"
                      tone="surface"
                      disabled={solvedCount <= 0}
                      leftIcon={<Check size={16} color={t.mint} strokeWidth={2.4} />}
                      onPress={finishRun}
                    />
                    <BrioPressable
                      testID="brio-blitz-discard"
                      accessibilityLabel="Discard Run"
                      onPress={handleExitToLobby}
                      style={[
                        styles.discardBtn,
                        {
                          backgroundColor: t.coralSoft,
                          borderColor: hexAlpha(t.coral, 0.35),
                        },
                      ]}>
                      <Text
                        style={[
                          styles.discardBtnText,
                          { color: t.coralText, fontFamily: BrioFonts.display },
                        ]}>
                        Discard Run
                      </Text>
                    </BrioPressable>
                  </View>
                </TactileCard>
              </View>
            ) : null}
          </View>
        ) : null}
      </Modal>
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
    paddingTop: 12,
    gap: 16,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heading: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  subCaption: {
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
  },
  heroCard: {
    overflow: 'hidden',
  },
  heroImageWrap: {
    position: 'relative',
    width: '100%',
    height: 156,
    overflow: 'hidden',
  },
  heroImage: {
    width: '100%',
    height: 156,
  },
  heroScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(16, 18, 23, 0.36)',
  },
  heroTextCol: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 20,
    maxWidth: '64%',
    justifyContent: 'center',
    gap: 6,
  },
  heroEyebrow: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  heroBestLine: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  modeSection: {
    gap: 8,
  },
  modeTrack: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 12,
    borderWidth: 1,
    gap: 3,
  },
  modeSlot: {
    flex: 1,
  },
  modePill: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 9,
  },
  modePillText: {
    fontSize: 13,
    letterSpacing: -0.1,
  },
  modeSummary: {
    fontSize: 12.5,
    fontWeight: '500',
    paddingHorizontal: 2,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  statCard: {
    flex: 1,
    gap: 6,
  },
  statLabel: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  statValue: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  previewWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  previewTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  previewDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  previewLabel: {
    fontSize: 12.5,
    fontWeight: '600',
  },

  // Live Play Stage (Modal)
  playRoot: {
    flex: 1,
    paddingHorizontal: 18,
  },
  hudContainer: {
    gap: 12,
  },
  hudTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  exitCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudBarSlot: {
    flex: 1,
  },
  modeReadoutChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 38,
    borderRadius: 10,
    borderWidth: 1,
    minWidth: 72,
  },
  timerText: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  untimedText: {
    fontSize: 12,
    fontWeight: '600',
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
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  liveScoreUnit: {
    fontSize: 12,
    fontWeight: '500',
  },
  comboPill: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  comboText: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  stageBody: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
  },
  channelHeader: {
    alignItems: 'center',
    gap: 8,
  },
  channelTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
  },
  channelDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  channelLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  channelCue: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  popupLayer: {
    position: 'absolute',
    top: 12,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 30,
  },
  popupText: {
    fontSize: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  stageArena: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 50,
    paddingHorizontal: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseCard: {
    width: '100%',
    maxWidth: 348,
    alignItems: 'center',
    gap: 12,
  },
  pauseBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  pauseMeta: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  pauseActions: {
    width: '100%',
    gap: 10,
    marginTop: 6,
  },
  discardBtn: {
    width: '100%',
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  discardBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  puzzleColumn: {
    width: '100%',
    maxWidth: 332,
    alignItems: 'center',
    gap: 16,
  },
  phaseCaption: {
    fontSize: 13,
    fontWeight: '500',
  },

  // 3x3 Grid (Pattern Grid & Visual Oddity)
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
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Prompt + 2x2 Grid (Ink Match & Mental Math)
  promptCard: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 116,
  },
  stroopWord: {
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  grid2x2: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'space-between',
  },
  optionTile: {
    width: '48%',
    height: 68,
    borderRadius: 14,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  stroopSwatch: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  stroopBtnLabel: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  mathExpression: {
    fontSize: 38,
    fontWeight: '700',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  mathOptionText: {
    fontSize: 24,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },

  // Reaction Target
  reflexStageWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 224,
    height: 224,
  },
  reflexPulseRing: {
    position: 'absolute',
    width: 176,
    height: 176,
    borderRadius: 88,
    borderWidth: 1.5,
  },
  reflexButton: {
    width: 176,
    height: 176,
    borderRadius: 88,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reflexMainText: {
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },

  // Untimed Finish Pill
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
    borderRadius: 12,
    borderWidth: 1,
  },
  zenFinishText: {
    fontSize: 13,
    fontWeight: '700',
  },

  // Summary
  summaryHost: {
    flex: 1,
  },
  summaryContent: {
    paddingHorizontal: 20,
    paddingTop: 28,
    alignItems: 'center',
    gap: 18,
  },
  summaryHeroWrap: {
    alignItems: 'center',
    gap: 12,
  },
  newBestPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
  },
  newBestText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  milestoneFrame: {
    width: 88,
    height: 88,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  milestoneImg: {
    width: '100%',
    height: '100%',
  },
  summaryScoreBlock: {
    alignItems: 'center',
    gap: 4,
  },
  summaryBigScore: {
    fontSize: 48,
    fontWeight: '800',
    letterSpacing: -1.4,
  },
  summaryPointsLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.6,
  },
  summaryStatsRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
  },
  summaryStatTile: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  summaryStatNum: {
    fontSize: 20,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  summaryStatCap: {
    fontSize: 12,
    fontWeight: '500',
  },
  rewardStatusCard: {
    width: '100%',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rewardStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  rewardStatusText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  rewardFailedWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    gap: 10,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
  },
  retryBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  summaryActions: {
    width: '100%',
    gap: 10,
    marginTop: 4,
  },
});
