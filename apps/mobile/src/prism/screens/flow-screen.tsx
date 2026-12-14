/**
 * PRISM FLOW — Signature Kinetic Cognitive Gauntlet.
 *
 * Three art-directed states:
 *  1. Lobby ("Flow") — levitating 3D flow orb, 3-way pill mode selector
 *     (60s Sprint · Endless · Zen), luminous primary CTA, quiet PB strip.
 *  2. Live Play Stage — pure obsidian optical instrument cycling fluidly
 *     through 5 tactile mini-mechanics (Pulse Matrix, Chromatic Split,
 *     Apex Reflex, Vector Math, Prism Anomaly) with combo heat multiplier,
 *     spectral edge glow, radial prismatic bursts, spring shake & haptics.
 *  3. Crystal Reveal Ceremony — levitating Apex Relic, editorial verdict,
 *     3-column tabular stats, safe DB persistence for XP/coins/personal best.
 */
import * as Haptics from 'expo-haptics';
import { Check, Flame, RotateCcw, Sparkles, X, Zap } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Polygon, Rect } from 'react-native-svg';

import { enqueuePreferenceWrite } from '@/components/settings/profile-preferences';
import { useSettings } from '@/components/settings/settings-provider';
import { getDb } from '@/db';
import { liveAudioHaptics } from '@/sdk';

import { PRISM_HERO_ART } from '../artwork';
import { AuraHalo, OdometerNumber, ParticleBurst, SpringPressable } from '../juice';
import {
  FloatingArtifact,
  LuminousButton,
  PrismScreen,
  QuietLabel,
  SerifHeading,
  ThemeOrb,
} from '../primitives';
import { hexAlpha, PrismFonts, usePrismTheme } from '../theme';

// ---------------------------------------------------------------------------
// Types & Constants
// ---------------------------------------------------------------------------

type FlowScreenPhase = 'lobby' | 'playing' | 'summary';
type FlowMode = 'sprint' | 'endless' | 'zen';
type ChannelKind = 'matrix' | 'stroop' | 'reflex' | 'math' | 'anomaly';

interface ChannelMeta {
  readonly kind: ChannelKind;
  readonly label: string;
  readonly prompt: string;
  readonly color: string;
  readonly secondaryColor: string;
  readonly solvesPerCycle: number;
}

const CHANNELS: readonly ChannelMeta[] = [
  {
    kind: 'matrix',
    label: 'MEMORY',
    prompt: 'Recall the illuminated tiles',
    color: '#FF7EA8',
    secondaryColor: '#FB7185',
    solvesPerCycle: 2,
  },
  {
    kind: 'stroop',
    label: 'SPECTRUM',
    prompt: 'Tap the ink color',
    color: '#C084FC',
    secondaryColor: '#A855F7',
    solvesPerCycle: 3,
  },
  {
    kind: 'reflex',
    label: 'REFLEX',
    prompt: 'Strike on cyan',
    color: '#22D3EE',
    secondaryColor: '#FDE047',
    solvesPerCycle: 2,
  },
  {
    kind: 'math',
    label: 'VECTOR',
    prompt: 'Solve instantly',
    color: '#60A5FA',
    secondaryColor: '#3B82F6',
    solvesPerCycle: 3,
  },
  {
    kind: 'anomaly',
    label: 'ANOMALY',
    prompt: 'Find the asymmetric crystal',
    color: '#818CF8',
    secondaryColor: '#6366F1',
    solvesPerCycle: 2,
  },
];

const CHANNEL_BY_KIND: Record<ChannelKind, ChannelMeta> = {
  matrix: CHANNELS[0],
  stroop: CHANNELS[1],
  reflex: CHANNELS[2],
  math: CHANNELS[3],
  anomaly: CHANNELS[4],
};

const MODE_OPTIONS: readonly {
  readonly id: FlowMode;
  readonly label: string;
  readonly hint: string;
}[] = [
  { id: 'sprint', label: '60s Sprint', hint: '60 seconds · peak score blitz' },
  { id: 'endless', label: 'Endless', hint: '3 crystal lives · escalating multiplier' },
  { id: 'zen', label: 'Zen', hint: 'Untimed · calm uninterrupted mastery' },
];

const SPRINT_DURATION_MS = 60_000;
const ENDLESS_MAX_LIVES = 3;
const FLOW_BEST_SETTINGS_KEY = 'prismFlowBest';

interface FlowPersonalBest {
  sprint: number;
  endless: number;
  zen: number;
  bestStreak: number;
  bestReflexMs: number | null;
}

const DEFAULT_BEST: FlowPersonalBest = {
  sprint: 0,
  endless: 0,
  zen: 0,
  bestStreak: 0,
  bestReflexMs: null,
};

interface RunSummary {
  readonly mode: FlowMode;
  readonly score: number;
  readonly correct: number;
  readonly attempts: number;
  readonly accuracy: number;
  readonly bestStreak: number;
  readonly avgReflexMs: number | null;
  readonly xpEarned: number;
  readonly coinsEarned: number;
  readonly isNewBest: boolean;
}

// ---------------------------------------------------------------------------
// Combo Heat & Scoring Helpers
// ---------------------------------------------------------------------------

interface ComboTier {
  readonly multiplier: number;
  readonly label: string;
  readonly color: string;
  readonly overdrive: boolean;
}

function getComboTier(streak: number): ComboTier {
  if (streak >= 7) {
    return { multiplier: 5, label: '×5 OVERDRIVE', color: '#FDE047', overdrive: true };
  }
  if (streak >= 4) {
    return { multiplier: 3, label: '×3', color: '#C084FC', overdrive: false };
  }
  if (streak >= 2) {
    return { multiplier: 2, label: '×2', color: '#22D3EE', overdrive: false };
  }
  return { multiplier: 1, label: '×1', color: '#9CA3B5', overdrive: false };
}

function verdictForRun(summary: RunSummary): string {
  if (summary.mode === 'zen' && summary.accuracy >= 85 && summary.correct >= 4) {
    return 'Still Clarity';
  }
  if (summary.score >= 2200 || (summary.accuracy >= 90 && summary.bestStreak >= 7)) {
    return 'Luminous Flow';
  }
  if (summary.bestStreak >= 5 || summary.score >= 1100) {
    return 'Peak Resonance';
  }
  return 'Sharp Session';
}

function parsePersonalBest(raw: unknown): FlowPersonalBest {
  if (!raw || typeof raw !== 'object') return DEFAULT_BEST;
  const obj = raw as Record<string, unknown>;
  return {
    sprint: typeof obj.sprint === 'number' && Number.isFinite(obj.sprint) ? obj.sprint : 0,
    endless: typeof obj.endless === 'number' && Number.isFinite(obj.endless) ? obj.endless : 0,
    zen: typeof obj.zen === 'number' && Number.isFinite(obj.zen) ? obj.zen : 0,
    bestStreak:
      typeof obj.bestStreak === 'number' && Number.isFinite(obj.bestStreak) ? obj.bestStreak : 0,
    bestReflexMs:
      typeof obj.bestReflexMs === 'number' && Number.isFinite(obj.bestReflexMs)
        ? obj.bestReflexMs
        : null,
  };
}

// ---------------------------------------------------------------------------
// Puzzle Generators (5 Distinct Tactile Mechanics)
// ---------------------------------------------------------------------------

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function shuffle<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

// 1. PULSE MATRIX
interface MatrixPuzzle {
  readonly kind: 'matrix';
  readonly id: number;
  readonly targets: readonly number[]; // ordered 3..5 unique cell indices in 0..8
}

function generateMatrixPuzzle(id: number, intensity: number): MatrixPuzzle {
  const count = intensity >= 10 ? 5 : intensity >= 4 ? 4 : 3;
  const pool = shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  return {
    kind: 'matrix',
    id,
    targets: pool.slice(0, count),
  };
}

// 2. CHROMATIC SPLIT (Stroop)
interface StroopColorDef {
  readonly id: 'crimson' | 'cobalt' | 'emerald' | 'amber';
  readonly word: string;
  readonly hex: string;
}

const STROOP_COLORS: readonly StroopColorDef[] = [
  { id: 'crimson', word: 'CRIMSON', hex: '#FB7185' },
  { id: 'cobalt', word: 'COBALT', hex: '#60A5FA' },
  { id: 'emerald', word: 'EMERALD', hex: '#34D399' },
  { id: 'amber', word: 'AMBER', hex: '#FBBF24' },
];

interface StroopPuzzle {
  readonly kind: 'stroop';
  readonly id: number;
  readonly word: string;
  readonly ink: StroopColorDef;
  readonly options: readonly StroopColorDef[];
}

function generateStroopPuzzle(id: number): StroopPuzzle {
  const inkIdx = randInt(0, STROOP_COLORS.length - 1);
  const wordCandidates = STROOP_COLORS.filter((_, idx) => idx !== inkIdx);
  const wordColor = wordCandidates[randInt(0, wordCandidates.length - 1)];
  return {
    kind: 'stroop',
    id,
    word: wordColor.word,
    ink: STROOP_COLORS[inkIdx],
    options: shuffle(STROOP_COLORS),
  };
}

// 3. APEX REFLEX
interface ReflexPuzzle {
  readonly kind: 'reflex';
  readonly id: number;
  readonly delayMs: number;
}

function generateReflexPuzzle(id: number): ReflexPuzzle {
  return {
    kind: 'reflex',
    id,
    delayMs: randInt(900, 2100),
  };
}

// 4. VECTOR MATH
interface MathPuzzle {
  readonly kind: 'math';
  readonly id: number;
  readonly expression: string;
  readonly answer: number;
  readonly options: readonly number[];
}

function generateMathPuzzle(id: number, intensity: number): MathPuzzle {
  const opRoll = randInt(0, 3);
  let expression = '';
  let answer = 0;

  if (opRoll === 0) {
    const a = randInt(14, intensity >= 8 ? 68 : 49);
    const b = randInt(13, intensity >= 8 ? 57 : 39);
    answer = a + b;
    expression = `${a} + ${b}`;
  } else if (opRoll === 1) {
    const a = randInt(42, intensity >= 8 ? 118 : 96);
    const b = randInt(14, a - 11);
    answer = a - b;
    expression = `${a} − ${b}`;
  } else if (opRoll === 2) {
    const a = randInt(6, intensity >= 8 ? 18 : 14);
    const b = randInt(4, 9);
    answer = a * b;
    expression = `${a} × ${b}`;
  } else {
    const divisor = randInt(4, 12);
    const quotient = randInt(6, intensity >= 8 ? 16 : 13);
    const dividend = divisor * quotient;
    answer = quotient;
    expression = `${dividend} ÷ ${divisor}`;
  }

  const distractorSet = new Set<number>();
  const offsets = shuffle([-12, -10, -4, -3, -2, -1, 1, 2, 3, 4, 10, 12]);
  for (const delta of offsets) {
    if (distractorSet.size >= 3) break;
    const candidate = answer + delta;
    if (candidate > 0 && candidate !== answer) {
      distractorSet.add(candidate);
    }
  }
  let fallback = answer + 5;
  while (distractorSet.size < 3) {
    if (fallback !== answer) distractorSet.add(fallback);
    fallback += 1;
  }

  return {
    kind: 'math',
    id,
    expression,
    answer,
    options: shuffle([answer, ...Array.from(distractorSet)]),
  };
}

// 5. PRISM ANOMALY
type AnomalyMotif = 'bracket' | 'chevron' | 'ring' | 'monolith';

interface AnomalyTile {
  readonly index: number;
  readonly rotation: number; // 0, 90, 180, 270
  readonly isAnomaly: boolean;
}

interface AnomalyPuzzle {
  readonly kind: 'anomaly';
  readonly id: number;
  readonly motif: AnomalyMotif;
  readonly tiles: readonly AnomalyTile[];
}

const ANOMALY_MOTIFS: readonly AnomalyMotif[] = ['bracket', 'chevron', 'ring', 'monolith'];

function generateAnomalyPuzzle(id: number): AnomalyPuzzle {
  const motif = ANOMALY_MOTIFS[randInt(0, ANOMALY_MOTIFS.length - 1)];
  const anomalyIdx = randInt(0, 3);
  const rotations = shuffle([0, 90, 180, 270]);
  const tiles: AnomalyTile[] = [0, 1, 2, 3].map((index) => ({
    index,
    rotation: rotations[index],
    isAnomaly: index === anomalyIdx,
  }));
  return {
    kind: 'anomaly',
    id,
    motif,
    tiles,
  };
}

type ActivePuzzle =
  | MatrixPuzzle
  | StroopPuzzle
  | ReflexPuzzle
  | MathPuzzle
  | AnomalyPuzzle;

function generatePuzzleForChannel(
  kind: ChannelKind,
  id: number,
  intensity: number,
): ActivePuzzle {
  switch (kind) {
    case 'matrix':
      return generateMatrixPuzzle(id, intensity);
    case 'stroop':
      return generateStroopPuzzle(id);
    case 'reflex':
      return generateReflexPuzzle(id);
    case 'math':
      return generateMathPuzzle(id, intensity);
    case 'anomaly':
      return generateAnomalyPuzzle(id);
  }
}

// ---------------------------------------------------------------------------
// Bespoke SVG Glyphs for Prism Anomaly & Endless Crystal Lives
// ---------------------------------------------------------------------------

function AnomalyCrystalGlyph({
  motif,
  rotation,
  isAnomaly,
  color,
}: {
  motif: AnomalyMotif;
  rotation: number;
  isAnomaly: boolean;
  color: string;
}) {
  const dim = hexAlpha(color, 0.24);
  const mid = hexAlpha(color, 0.55);

  return (
    <View style={{ transform: [{ rotate: `${rotation}deg` }] }}>
      <Svg width={80} height={80} viewBox="0 0 80 80">
        {motif === 'bracket' ? (
          <>
            {/* Asymmetric L-prism arm */}
            <Path
              d="M20 18 L20 60 L60 60"
              stroke={color}
              strokeWidth={4}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            {/* Secondary inner prism rib */}
            <Line
              x1={31}
              y1={24}
              x2={31}
              y2={49}
              stroke={mid}
              strokeWidth={2.2}
              strokeLinecap="round"
            />
            {isAnomaly ? (
              <>
                {/* Mirrored split diamond + open notch on opposite corner */}
                <Polygon
                  points="52,18 62,28 52,38 42,28"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth={2.4}
                />
                <Line x1={46} y1={28} x2={58} y2={28} stroke={color} strokeWidth={2.4} />
              </>
            ) : (
              <>
                {/* Standard solid crystal diamond */}
                <Polygon
                  points="52,20 62,30 52,40 42,30"
                  fill={dim}
                  stroke={color}
                  strokeWidth={2.4}
                />
                <Circle cx={52} cy={30} r={3.2} fill="#FFFFFF" />
              </>
            )}
          </>
        ) : null}

        {motif === 'chevron' ? (
          <>
            {/* Precision chevron monolith */}
            <Polygon
              points="40,14 62,56 40,45 18,56"
              fill={dim}
              stroke={color}
              strokeWidth={2.8}
              strokeLinejoin="round"
            />
            {isAnomaly ? (
              <>
                {/* Anomaly: wing bar flipped to LEFT side + open hollow notch */}
                <Line
                  x1={14}
                  y1={28}
                  x2={27}
                  y2={28}
                  stroke="#FFFFFF"
                  strokeWidth={3.2}
                  strokeLinecap="round"
                />
                <Circle cx={40} cy={33} r={4.5} fill="#050608" stroke="#FFFFFF" strokeWidth={2} />
              </>
            ) : (
              <>
                {/* Standard: wing bar on RIGHT side + luminous apex dot */}
                <Line
                  x1={53}
                  y1={28}
                  x2={66}
                  y2={28}
                  stroke={color}
                  strokeWidth={3.2}
                  strokeLinecap="round"
                />
                <Circle cx={40} cy={33} r={3.5} fill="#FFFFFF" />
              </>
            )}
          </>
        ) : null}

        {motif === 'ring' ? (
          <>
            {/* Optical aperture ring with broken arc */}
            <Path
              d={
                isAnomaly
                  ? 'M40 14 A26 26 0 1 1 14 40'
                  : 'M40 14 A26 26 0 1 1 22 58'
              }
              fill="none"
              stroke={color}
              strokeWidth={3.2}
              strokeLinecap="round"
            />
            {/* Three asymmetric radial ticks */}
            <Line x1={40} y1={14} x2={40} y2={23} stroke="#FFFFFF" strokeWidth={2.6} strokeLinecap="round" />
            <Line x1={66} y1={40} x2={57} y2={40} stroke={color} strokeWidth={2.6} strokeLinecap="round" />
            {isAnomaly ? (
              <>
                {/* Anomaly: square core + extra top-left diagonal spur */}
                <Rect x={33} y={33} width={14} height={14} rx={2} fill={dim} stroke="#FFFFFF" strokeWidth={2.2} />
                <Line x1={21} y1={21} x2={29} y2={29} stroke="#FFFFFF" strokeWidth={2.6} strokeLinecap="round" />
              </>
            ) : (
              <>
                {/* Standard: diamond core + single bottom-right pip */}
                <Polygon points="40,31 49,40 40,49 31,40" fill={dim} stroke={color} strokeWidth={2.2} />
                <Circle cx={40} cy={40} r={2.8} fill="#FFFFFF" />
              </>
            )}
          </>
        ) : null}

        {motif === 'monolith' ? (
          <>
            {isAnomaly ? (
              <>
                {/* Anomaly: double-notched crystal slab with split center */}
                <Polygon
                  points="26,16 54,16 64,26 64,54 54,64 26,64 16,54 16,26"
                  fill={dim}
                  stroke={color}
                  strokeWidth={2.6}
                />
                <Polygon points="16,26 26,16 26,26" fill="#050608" stroke="#FFFFFF" strokeWidth={2} />
                <Polygon points="64,54 54,64 54,54" fill="#050608" stroke="#FFFFFF" strokeWidth={2} />
                <Line x1={32} y1={40} x2={48} y2={40} stroke="#FFFFFF" strokeWidth={2.8} strokeLinecap="round" />
              </>
            ) : (
              <>
                {/* Standard: single chamfered top-right notch + offset star pip */}
                <Polygon
                  points="22,16 48,16 64,32 64,62 22,62"
                  fill={dim}
                  stroke={color}
                  strokeWidth={2.6}
                  strokeLinejoin="round"
                />
                <Line x1={48} y1={16} x2={48} y2={32} stroke={mid} strokeWidth={2} />
                <Line x1={48} y1={32} x2={64} y2={32} stroke={mid} strokeWidth={2} />
                <Circle cx={36} cy={44} r={5} fill="#FFFFFF" />
              </>
            )}
          </>
        ) : null}
      </Svg>
    </View>
  );
}

function CrystalLifeShard({ intact }: { intact: boolean }) {
  return (
    <Svg width={15} height={18} viewBox="0 0 15 18">
      <Polygon
        points="7.5,1 14,9 7.5,17 1,9"
        fill={intact ? '#22D3EE' : 'rgba(255,255,255,0.06)'}
        stroke={intact ? '#E0F2FE' : 'rgba(255,255,255,0.2)'}
        strokeWidth={1.3}
      />
    </Svg>
  );
}

// ---------------------------------------------------------------------------
// Main Screen Component
// ---------------------------------------------------------------------------

export default function PrismFlowScreen() {
  const p = usePrismTheme();
  const { settings, reduceAnimationsOverride } = useSettings();

  // Top-level state
  const [phase, setPhase] = useState<FlowScreenPhase>('lobby');
  const [mode, setMode] = useState<FlowMode>('sprint');
  const [personalBest, setPersonalBest] = useState<FlowPersonalBest>(DEFAULT_BEST);

  // Live run state
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [lives, setLives] = useState(ENDLESS_MAX_LIVES);
  const [remainingMs, setRemainingMs] = useState(SPRINT_DURATION_MS);
  const [channelIdx, setChannelIdx] = useState(0);
  const [channelStep, setChannelStep] = useState(0);
  const [totalSolved, setTotalSolved] = useState(0);
  const [puzzle, setPuzzle] = useState<ActivePuzzle>(() => generateMatrixPuzzle(1, 0));

  // Mini-mechanic interactive sub-states
  const [matrixPhase, setMatrixPhase] = useState<'preview' | 'input' | 'reveal'>('preview');
  const [matrixLitCells, setMatrixLitCells] = useState<readonly number[]>([]);
  const [matrixPicked, setMatrixPicked] = useState<readonly number[]>([]);
  const [matrixWrongCell, setMatrixWrongCell] = useState<number | null>(null);

  const [reflexStage, setReflexStage] = useState<'arming' | 'go' | 'hit' | 'false-start'>('arming');
  const [reflexReadoutMs, setReflexReadoutMs] = useState<number | null>(null);

  const [selectedWrongKey, setSelectedWrongKey] = useState<string | null>(null);
  const [selectedRightKey, setSelectedRightKey] = useState<string | null>(null);

  // Kinetic juice states
  const [burstTrigger, setBurstTrigger] = useState(0);
  const [burstColor, setBurstColor] = useState('#22D3EE');
  const [burstRadius, setBurstRadius] = useState(110);
  const [floatingCue, setFloatingCue] = useState<{
    readonly text: string;
    readonly color: string;
    readonly id: number;
  } | null>(null);

  // Summary state
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [summaryBurst, setSummaryBurst] = useState(0);

  // Animated values (useState initializer avoids reading ref.current during render)
  const [shakeAnim] = useState(() => new Animated.Value(0));
  const [stageOpacity] = useState(() => new Animated.Value(1));
  const [stageSlide] = useState(() => new Animated.Value(0));
  const [cueOpacity] = useState(() => new Animated.Value(0));
  const [cueTranslateY] = useState(() => new Animated.Value(0));
  const [comboPulse] = useState(() => new Animated.Value(1));
  const [reflexPulse] = useState(() => new Animated.Value(1));

  // Refs for leak-free timers & non-stale closures
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const runTokenRef = useRef(0);
  const lockedRef = useRef(false);
  const reflexGoAtRef = useRef<number | null>(null);
  const puzzleCounterRef = useRef(1);
  const persistedRunIdRef = useRef<string | null>(null);
  const personalBestRef = useRef<FlowPersonalBest>(DEFAULT_BEST);
  const handleMissRef = useRef<(label?: string) => void>(() => {});

  const runStatsRef = useRef({
    mode: 'sprint' as FlowMode,
    runId: '',
    score: 0,
    streak: 0,
    bestStreak: 0,
    correct: 0,
    attempts: 0,
    lives: ENDLESS_MAX_LIVES,
    channelIdx: 0,
    channelStep: 0,
    reflexTimes: [] as number[],
    startedAt: 0,
  });

  // -------------------------------------------------------------------------
  // Timer Management (strictly leak-free)
  // -------------------------------------------------------------------------

  const clearAllTimers = useCallback(() => {
    runTokenRef.current += 1;
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current.clear();
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const token = runTokenRef.current;
    const handle = setTimeout(() => {
      timersRef.current.delete(handle);
      if (token !== runTokenRef.current) return;
      fn();
    }, ms);
    timersRef.current.add(handle);
    return handle;
  }, []);

  useEffect(() => {
    return () => {
      clearAllTimers();
    };
  }, [clearAllTimers]);

  // Load persisted personal best calmly on mount
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const profile = await getDb().profile.get();
        if (active && profile?.settings?.[FLOW_BEST_SETTINGS_KEY]) {
          const parsed = parsePersonalBest(profile.settings[FLOW_BEST_SETTINGS_KEY]);
          personalBestRef.current = parsed;
          setPersonalBest(parsed);
        }
      } catch {
        // Safe fallback if DB is not initialized yet (e.g., isolated preview/tests)
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Overdrive combo pulse animation
  const comboTier = useMemo(() => getComboTier(streak), [streak]);

  useEffect(() => {
    if (phase !== 'playing' || !comboTier.overdrive || reduceAnimationsOverride) {
      comboPulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(comboPulse, {
          toValue: 1.07,
          duration: 520,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(comboPulse, {
          toValue: 1,
          duration: 520,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [comboPulse, comboTier.overdrive, phase, reduceAnimationsOverride]);

  // Reflex breathing amber aperture pulse while arming
  useEffect(() => {
    if (
      phase !== 'playing' ||
      puzzle.kind !== 'reflex' ||
      reflexStage !== 'arming' ||
      reduceAnimationsOverride
    ) {
      reflexPulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(reflexPulse, {
          toValue: 1.055,
          duration: 700,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(reflexPulse, {
          toValue: 0.96,
          duration: 700,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [phase, puzzle.kind, reduceAnimationsOverride, reflexPulse, reflexStage]);

  // -------------------------------------------------------------------------
  // Audio / Haptics & Micro-Juice Helpers
  // -------------------------------------------------------------------------

  const triggerHaptic = useCallback(
    (kind: 'tap' | 'correct' | 'milestone' | 'wrong') => {
      if (!settings.haptics || Platform.OS === 'web') return;
      if (kind === 'tap') {
        void Haptics.selectionAsync().catch(() => {});
      } else if (kind === 'correct') {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      } else if (kind === 'milestone') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } else {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
    },
    [settings.haptics],
  );

  const showFloatingCue = useCallback(
    (text: string, color: string) => {
      setFloatingCue({ text, color, id: Date.now() + Math.random() });
      if (reduceAnimationsOverride) {
        cueOpacity.setValue(1);
        cueTranslateY.setValue(0);
        return;
      }
      cueOpacity.setValue(0);
      cueTranslateY.setValue(10);
      Animated.parallel([
        Animated.sequence([
          Animated.timing(cueOpacity, {
            toValue: 1,
            duration: 120,
            useNativeDriver: true,
          }),
          Animated.delay(340),
          Animated.timing(cueOpacity, {
            toValue: 0,
            duration: 240,
            useNativeDriver: true,
          }),
        ]),
        Animated.timing(cueTranslateY, {
          toValue: -18,
          duration: 700,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    },
    [cueOpacity, cueTranslateY, reduceAnimationsOverride],
  );

  const triggerShake = useCallback(() => {
    if (reduceAnimationsOverride) return;
    shakeAnim.setValue(0);
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: -11, duration: 48, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 10, duration: 52, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -7, duration: 48, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 4, duration: 44, useNativeDriver: true }),
      Animated.spring(shakeAnim, {
        toValue: 0,
        speed: 36,
        bounciness: 6,
        useNativeDriver: true,
      }),
    ]).start();
  }, [reduceAnimationsOverride, shakeAnim]);

  const animateStageEntrance = useCallback(() => {
    if (reduceAnimationsOverride) {
      stageOpacity.setValue(1);
      stageSlide.setValue(0);
      return;
    }
    stageOpacity.setValue(0);
    stageSlide.setValue(12);
    Animated.parallel([
      Animated.timing(stageOpacity, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(stageSlide, {
        toValue: 0,
        speed: 28,
        bounciness: 4,
        useNativeDriver: true,
      }),
    ]).start();
  }, [reduceAnimationsOverride, stageOpacity, stageSlide]);

  // -------------------------------------------------------------------------
  // Run Persistence & Ceremony Transition
  // -------------------------------------------------------------------------

  const persistRunRewards = useCallback(
    async (
      runId: string,
      result: RunSummary,
      nextBest: FlowPersonalBest,
    ) => {
      if (persistedRunIdRef.current === runId) return;
      persistedRunIdRef.current = runId;

      try {
        const db = getDb();
        if (result.xpEarned > 0) {
          await db.xpAwards.award(
            result.xpEarned,
            'prism_flow_run',
            `prism-flow:${result.mode}:${runId}`,
          );
        }
        if (result.coinsEarned > 0) {
          await db.ledger.append({
            amount: result.coinsEarned,
            reason: 'prism_flow_run',
            operationId: `prism-flow:${runId}`,
          });
        }
        await enqueuePreferenceWrite(() =>
          db.profile.update({
            settings: {
              [FLOW_BEST_SETTINGS_KEY]: nextBest,
            },
          }),
        );
      } catch {
        // Never crash the post-run ceremony if persistence is unavailable
      }
    },
    [],
  );

  const finishRun = useCallback(() => {
    clearAllTimers();
    lockedRef.current = true;
    const st = runStatsRef.current;
    const accuracy = st.attempts > 0 ? Math.round((st.correct / st.attempts) * 100) : 0;
    const avgReflexMs =
      st.reflexTimes.length > 0
        ? Math.round(
            st.reflexTimes.reduce((acc, v) => acc + v, 0) / st.reflexTimes.length,
          )
        : null;

    const xpEarned =
      st.correct > 0
        ? Math.max(15, Math.min(350, Math.round(st.score / 22) + st.correct * 4))
        : 0;
    const coinsEarned =
      st.correct > 0
        ? Math.max(5, Math.min(120, Math.round(st.score / 65) + st.bestStreak * 2))
        : 0;

    const prevBest = personalBestRef.current;
    const prevModeBest = prevBest[st.mode];
    const isNewBest = st.score > 0 && st.score > prevModeBest;
    const nextBest: FlowPersonalBest = {
      ...prevBest,
      [st.mode]: Math.max(prevModeBest, st.score),
      bestStreak: Math.max(prevBest.bestStreak, st.bestStreak),
      bestReflexMs:
        avgReflexMs !== null
          ? prevBest.bestReflexMs === null
            ? avgReflexMs
            : Math.min(prevBest.bestReflexMs, avgReflexMs)
          : prevBest.bestReflexMs,
    };

    const nextSummary: RunSummary = {
      mode: st.mode,
      score: st.score,
      correct: st.correct,
      attempts: st.attempts,
      accuracy,
      bestStreak: st.bestStreak,
      avgReflexMs,
      xpEarned,
      coinsEarned,
      isNewBest,
    };

    personalBestRef.current = nextBest;
    setPersonalBest(nextBest);
    setSummary(nextSummary);
    setPhase('summary');
    setSummaryBurst((c) => c + 1);

    if (st.correct > 0) {
      liveAudioHaptics.feedback('record');
      triggerHaptic('milestone');
    }

    void persistRunRewards(st.runId, nextSummary, nextBest);
  }, [clearAllTimers, persistRunRewards, triggerHaptic]);

  // -------------------------------------------------------------------------
  // Channel & Round Lifecycle
  // -------------------------------------------------------------------------

  const clearPuzzleTimers = useCallback(() => {
    // Keep the sprint interval alive; only cancel per-puzzle timeouts.
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current.clear();
  }, []);

  const mountPuzzle = useCallback(
    (nextPuzzle: ActivePuzzle) => {
      clearPuzzleTimers();
      lockedRef.current = false;
      setPuzzle(nextPuzzle);
      setSelectedWrongKey(null);
      setSelectedRightKey(null);
      setMatrixWrongCell(null);
      setMatrixPicked([]);
      setReflexReadoutMs(null);
      reflexGoAtRef.current = null;
      animateStageEntrance();

      if (nextPuzzle.kind === 'matrix') {
        setMatrixPhase('preview');
        setMatrixLitCells([]);
        const stepDelay = 175;
        nextPuzzle.targets.forEach((cell, idx) => {
          schedule(() => {
            setMatrixLitCells((prev) => (prev.includes(cell) ? prev : [...prev, cell]));
            triggerHaptic('tap');
          }, 140 + idx * stepDelay);
        });
        const holdEnd = 140 + nextPuzzle.targets.length * stepDelay + 560;
        schedule(() => {
          setMatrixLitCells([]);
          setMatrixPhase('input');
        }, holdEnd);
      } else if (nextPuzzle.kind === 'reflex') {
        setReflexStage('arming');
        schedule(() => {
          reflexGoAtRef.current = Date.now();
          setReflexStage('go');
          triggerHaptic('tap');
          // Safety auto-miss if player never strikes after 2200ms
          schedule(() => {
            if (reflexGoAtRef.current !== null && !lockedRef.current) {
              lockedRef.current = true;
              reflexGoAtRef.current = null;
              setReflexStage('false-start');
              handleMissRef.current('TOO SLOW');
            }
          }, 2200);
        }, nextPuzzle.delayMs);
      }
    },
    [animateStageEntrance, clearPuzzleTimers, schedule, triggerHaptic],
  );

  const advanceToNextPuzzle = useCallback(
    (incrementChannelProgress: boolean) => {
      const st = runStatsRef.current;
      let nextChannelIdx = st.channelIdx;
      let nextStep = st.channelStep;

      if (incrementChannelProgress) {
        const currentChannel = CHANNELS[st.channelIdx];
        nextStep += 1;
        if (nextStep >= currentChannel.solvesPerCycle) {
          nextChannelIdx = (st.channelIdx + 1) % CHANNELS.length;
          nextStep = 0;
        }
      }

      st.channelIdx = nextChannelIdx;
      st.channelStep = nextStep;
      setChannelIdx(nextChannelIdx);
      setChannelStep(nextStep);

      puzzleCounterRef.current += 1;
      const nextKind = CHANNELS[nextChannelIdx].kind;
      const nextPuzzle = generatePuzzleForChannel(
        nextKind,
        puzzleCounterRef.current,
        st.correct,
      );
      mountPuzzle(nextPuzzle);
    },
    [mountPuzzle],
  );

  const handleCorrect = useCallback(
    (basePoints: number, cueSuffix?: string, customColor?: string) => {
      if (lockedRef.current) return;
      lockedRef.current = true;
      clearPuzzleTimers();

      const st = runStatsRef.current;
      const prevTier = getComboTier(st.streak);
      st.attempts += 1;
      st.correct += 1;
      st.streak += 1;
      if (st.streak > st.bestStreak) st.bestStreak = st.streak;

      const nextTier = getComboTier(st.streak);
      const earned = Math.round(basePoints * nextTier.multiplier);
      st.score += earned;

      setScore(st.score);
      setStreak(st.streak);
      setTotalSolved(st.correct);

      const activeChannel = CHANNELS[st.channelIdx];
      const hitColor = customColor ?? (nextTier.overdrive ? '#FDE047' : activeChannel.color);
      const tierUp = nextTier.multiplier > prevTier.multiplier;

      setBurstColor(hitColor);
      setBurstRadius(tierUp || nextTier.overdrive ? 155 : 105);
      setBurstTrigger((c) => c + 1);

      if (tierUp || nextTier.overdrive) {
        liveAudioHaptics.feedback('record');
        triggerHaptic('milestone');
      } else {
        liveAudioHaptics.feedback('correct');
        triggerHaptic('correct');
      }

      const cueText = tierUp
        ? `+${earned} · ${nextTier.label}`
        : cueSuffix
          ? `+${earned} · ${cueSuffix}`
          : `+${earned}`;
      showFloatingCue(cueText, hitColor);

      schedule(() => {
        advanceToNextPuzzle(true);
      }, 260);
    },
    [advanceToNextPuzzle, clearPuzzleTimers, schedule, showFloatingCue, triggerHaptic],
  );

  const handleMiss = useCallback(
    (cueLabel = 'MISS') => {
      clearPuzzleTimers();
      const st = runStatsRef.current;
      st.attempts += 1;
      st.streak = 0;
      setStreak(0);

      liveAudioHaptics.feedback('wrong');
      triggerHaptic('wrong');
      triggerShake();
      showFloatingCue(cueLabel, '#FB7185');

      if (st.mode === 'endless') {
        st.lives = Math.max(0, st.lives - 1);
        setLives(st.lives);
        if (st.lives <= 0) {
          schedule(() => {
            finishRun();
          }, 420);
          return;
        }
      }

      schedule(() => {
        advanceToNextPuzzle(false);
      }, 420);
    },
    [advanceToNextPuzzle, clearPuzzleTimers, finishRun, schedule, showFloatingCue, triggerHaptic, triggerShake],
  );

  useEffect(() => {
    handleMissRef.current = handleMiss;
  }, [handleMiss]);

  // -------------------------------------------------------------------------
  // Start / Exit Run
  // -------------------------------------------------------------------------

  const startRun = useCallback(
    (selectedMode: FlowMode) => {
      clearAllTimers();
      persistedRunIdRef.current = null;
      const now = Date.now();
      const runId = `${now}-${Math.random().toString(36).slice(2, 8)}`;

      runStatsRef.current = {
        mode: selectedMode,
        runId,
        score: 0,
        streak: 0,
        bestStreak: 0,
        correct: 0,
        attempts: 0,
        lives: ENDLESS_MAX_LIVES,
        channelIdx: 0,
        channelStep: 0,
        reflexTimes: [],
        startedAt: now,
      };

      setMode(selectedMode);
      setScore(0);
      setStreak(0);
      setLives(ENDLESS_MAX_LIVES);
      setRemainingMs(SPRINT_DURATION_MS);
      setChannelIdx(0);
      setChannelStep(0);
      setTotalSolved(0);
      setFloatingCue(null);
      setSummary(null);
      setPhase('playing');

      triggerHaptic('correct');
      liveAudioHaptics.feedback('tap');

      if (selectedMode === 'sprint') {
        const endAt = now + SPRINT_DURATION_MS;
        intervalRef.current = setInterval(() => {
          const left = Math.max(0, endAt - Date.now());
          setRemainingMs(left);
          if (left <= 0) {
            finishRun();
          }
        }, 50);
      }

      puzzleCounterRef.current += 1;
      const firstPuzzle = generatePuzzleForChannel(
        CHANNELS[0].kind,
        puzzleCounterRef.current,
        0,
      );
      mountPuzzle(firstPuzzle);
    },
    [clearAllTimers, finishRun, mountPuzzle, triggerHaptic],
  );

  const handleExitFromPlay = useCallback(() => {
    if (runStatsRef.current.mode === 'zen' && runStatsRef.current.correct > 0) {
      finishRun();
      return;
    }
    clearAllTimers();
    setPhase('lobby');
  }, [clearAllTimers, finishRun]);

  // -------------------------------------------------------------------------
  // Mechanic Input Handlers
  // -------------------------------------------------------------------------

  const handleMatrixCellPress = useCallback(
    (cellIndex: number) => {
      if (puzzle.kind !== 'matrix' || matrixPhase !== 'input' || lockedRef.current) return;
      if (matrixPicked.includes(cellIndex)) return;

      if (puzzle.targets.includes(cellIndex)) {
        const nextPicked = [...matrixPicked, cellIndex];
        setMatrixPicked(nextPicked);
        if (nextPicked.length >= puzzle.targets.length) {
          handleCorrect(140 + puzzle.targets.length * 15);
        } else {
          triggerHaptic('tap');
          liveAudioHaptics.feedback('tap');
        }
      } else {
        lockedRef.current = true;
        setMatrixWrongCell(cellIndex);
        setMatrixPhase('reveal');
        handleMiss('BROKEN PATTERN');
      }
    },
    [handleCorrect, handleMiss, matrixPhase, matrixPicked, puzzle, triggerHaptic],
  );

  const handleStroopPress = useCallback(
    (optionId: StroopColorDef['id']) => {
      if (puzzle.kind !== 'stroop' || lockedRef.current) return;
      if (optionId === puzzle.ink.id) {
        setSelectedRightKey(optionId);
        handleCorrect(110, undefined, puzzle.ink.hex);
      } else {
        lockedRef.current = true;
        setSelectedWrongKey(optionId);
        setSelectedRightKey(puzzle.ink.id);
        handleMiss('INK MISMATCH');
      }
    },
    [handleCorrect, handleMiss, puzzle],
  );

  const handleReflexTap = useCallback(() => {
    if (puzzle.kind !== 'reflex' || lockedRef.current) return;
    if (reflexStage === 'arming') {
      lockedRef.current = true;
      setReflexStage('false-start');
      handleMiss('FALSE START');
      return;
    }
    if (reflexStage === 'go' && reflexGoAtRef.current !== null) {
      const elapsed = Math.max(85, Math.round(Date.now() - reflexGoAtRef.current));
      reflexGoAtRef.current = null;
      runStatsRef.current.reflexTimes.push(elapsed);
      setReflexReadoutMs(elapsed);
      setReflexStage('hit');
      const speedBonus = elapsed < 260 ? 200 : elapsed < 360 ? 155 : elapsed < 500 ? 120 : 95;
      handleCorrect(speedBonus, `${elapsed} ms`, '#22D3EE');
    }
  }, [handleCorrect, handleMiss, puzzle.kind, reflexStage]);

  const handleMathPress = useCallback(
    (choice: number) => {
      if (puzzle.kind !== 'math' || lockedRef.current) return;
      if (choice === puzzle.answer) {
        setSelectedRightKey(String(choice));
        handleCorrect(120);
      } else {
        lockedRef.current = true;
        setSelectedWrongKey(String(choice));
        setSelectedRightKey(String(puzzle.answer));
        handleMiss(`ANSWER ${puzzle.answer}`);
      }
    },
    [handleCorrect, handleMiss, puzzle],
  );

  const handleAnomalyPress = useCallback(
    (tile: AnomalyTile) => {
      if (puzzle.kind !== 'anomaly' || lockedRef.current) return;
      if (tile.isAnomaly) {
        setSelectedRightKey(String(tile.index));
        handleCorrect(135);
      } else {
        lockedRef.current = true;
        setSelectedWrongKey(String(tile.index));
        const rightTile = puzzle.tiles.find((t) => t.isAnomaly);
        if (rightTile) setSelectedRightKey(String(rightTile.index));
        handleMiss('SYMMETRIC TILE');
      }
    },
    [handleCorrect, handleMiss, puzzle],
  );

  // -------------------------------------------------------------------------
  // Render: 1. LOBBY ("Enter Flow")
  // -------------------------------------------------------------------------

  if (phase === 'lobby') {
    const selectedModeMeta = MODE_OPTIONS.find((m) => m.id === mode) ?? MODE_OPTIONS[0];
    const modeBestScore = personalBest[mode];

    return (
      <PrismScreen scroll={true} horizontalPadding={24}>
        {/* Quiet top bar */}
        <View style={styles.lobbyTopBar}>
          <QuietLabel color={p.inkSecondary}>PRISM FLOW</QuietLabel>
          <ThemeOrb />
        </View>

        {/* Levitating 3D Flow Orb centerpiece */}
        <View style={styles.lobbyHero}>
          <FloatingArtifact
            source={PRISM_HERO_ART.flowOrb}
            size={230}
            glowColor="#22D3EE"
            secondaryGlow="#C084FC"
            levitate={true}
            testID="prism-flow-orb"
          />

          <SerifHeading size={54} align="center" style={styles.lobbyTitle}>
            Flow
          </SerifHeading>
          <Text
            style={[
              styles.lobbyTagline,
              { color: p.inkSecondary, fontFamily: PrismFonts.sans },
            ]}>
            Five cognitive channels. Zero pauses.
          </Text>
        </View>

        {/* Sleek 3-way pill mode selector */}
        <View
          style={[
            styles.modeTrack,
            {
              backgroundColor: p.dark
                ? 'rgba(255, 255, 255, 0.06)'
                : 'rgba(12, 13, 17, 0.06)',
              borderColor: p.hairline,
            },
          ]}>
          {MODE_OPTIONS.map((opt) => {
            const active = opt.id === mode;
            return (
              <Pressable
                key={opt.id}
                testID={`prism-flow-mode-${opt.id}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  triggerHaptic('tap');
                  setMode(opt.id);
                }}
                style={[
                  styles.modePill,
                  active && {
                    backgroundColor: p.ctaFill,
                  },
                ]}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.modePillText,
                    {
                      fontFamily: PrismFonts.sans,
                      color: active ? p.ctaInk : p.inkSecondary,
                      fontWeight: active ? '700' : '600',
                    },
                  ]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text
          style={[
            styles.modeHint,
            { color: p.inkMuted, fontFamily: PrismFonts.sans },
          ]}>
          {selectedModeMeta.hint}
        </Text>

        {/* Primary unmistakable Luminous CTA */}
        <LuminousButton
          testID="prism-flow-begin"
          label="Begin Flow"
          leading={<Zap size={18} color={p.ctaInk} strokeWidth={2.2} />}
          onPress={() => startRun(mode)}
          style={styles.beginBtn}
        />

        {/* Clean inline personal-best strip (no boxes) */}
        <View style={[styles.bestStrip, { borderTopColor: p.hairline }]}>
          <View style={styles.bestItem}>
            <Text style={[styles.bestLabel, { color: p.inkMuted, fontFamily: PrismFonts.sans }]}>
              BEST SCORE
            </Text>
            <Text style={[styles.bestVal, { color: p.ink, fontFamily: PrismFonts.mono }]}>
              {modeBestScore > 0 ? modeBestScore.toLocaleString() : '—'}
            </Text>
          </View>
          <View style={[styles.bestDivider, { backgroundColor: p.hairline }]} />
          <View style={styles.bestItem}>
            <Text style={[styles.bestLabel, { color: p.inkMuted, fontFamily: PrismFonts.sans }]}>
              BEST STREAK
            </Text>
            <Text style={[styles.bestVal, { color: p.ink, fontFamily: PrismFonts.mono }]}>
              {personalBest.bestStreak > 0 ? `${personalBest.bestStreak}` : '—'}
            </Text>
          </View>
          <View style={[styles.bestDivider, { backgroundColor: p.hairline }]} />
          <View style={styles.bestItem}>
            <Text style={[styles.bestLabel, { color: p.inkMuted, fontFamily: PrismFonts.sans }]}>
              FASTEST REFLEX
            </Text>
            <Text style={[styles.bestVal, { color: p.ink, fontFamily: PrismFonts.mono }]}>
              {personalBest.bestReflexMs !== null ? `${personalBest.bestReflexMs} ms` : '—'}
            </Text>
          </View>
        </View>
      </PrismScreen>
    );
  }

  // -------------------------------------------------------------------------
  // Render: 3. POST-RUN OPAL-STYLE CRYSTAL REVEAL CEREMONY
  // -------------------------------------------------------------------------

  if (phase === 'summary' && summary) {
    const verdict = verdictForRun(summary);
    const stageBg = p.dark ? '#000000' : '#050608';

    return (
      <SafeAreaView
        edges={['top', 'left', 'right']}
        style={[styles.obsidianStage, { backgroundColor: stageBg }]}>
        <ParticleBurst trigger={summaryBurst} color="#F5C953" radius={155} />
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.summaryScrollContent}>
          <View style={styles.summaryContainer}>
            {/* Levitating Apex Relic */}
            <View style={styles.summaryArtifactWrap}>
              <FloatingArtifact
                source={PRISM_HERO_ART.apexRelic}
                size={190}
                glowColor="#F5C953"
                secondaryGlow="#22D3EE"
                levitate={true}
                testID="prism-flow-summary-relic"
              />
            </View>

            {summary.isNewBest ? (
              <View style={styles.newBestPill}>
                <Sparkles size={12} color="#FDE047" strokeWidth={2.2} />
                <Text style={[styles.newBestText, { fontFamily: PrismFonts.sans }]}>
                  NEW PERSONAL BEST
                </Text>
              </View>
            ) : null}

            <SerifHeading size={46} align="center" color="#F7F8FA" style={styles.summaryVerdict}>
              {verdict}
            </SerifHeading>

            {/* Airy 3-column Open-style tabular stats */}
            <View style={styles.summaryStatsRow}>
              <View style={styles.summaryStatCol}>
                <OdometerNumber value={summary.score} style={styles.summaryStatValue} />
                <Text style={[styles.summaryStatLabel, { fontFamily: PrismFonts.sans }]}>
                  SCORE
                </Text>
              </View>
              <View style={styles.summaryStatSep} />
              <View style={styles.summaryStatCol}>
                <Text style={[styles.summaryStatValue, { fontFamily: PrismFonts.mono }]}>
                  {`${summary.accuracy}%`}
                </Text>
                <Text style={[styles.summaryStatLabel, { fontFamily: PrismFonts.sans }]}>
                  ACCURACY
                </Text>
              </View>
              <View style={styles.summaryStatSep} />
              <View style={styles.summaryStatCol}>
                <Text style={[styles.summaryStatValue, { fontFamily: PrismFonts.mono }]}>
                  {summary.avgReflexMs !== null ? `${summary.avgReflexMs}` : `${summary.bestStreak}`}
                </Text>
                <Text style={[styles.summaryStatLabel, { fontFamily: PrismFonts.sans }]}>
                  {summary.avgReflexMs !== null ? 'AVG MS' : 'STREAK'}
                </Text>
              </View>
            </View>

            {/* Quiet streak sub-note when avgReflexMs occupied the 3rd column */}
            {summary.avgReflexMs !== null ? (
              <Text style={[styles.summarySubStat, { fontFamily: PrismFonts.sans }]}>
                Best streak{' '}
                <Text style={{ fontFamily: PrismFonts.mono, color: '#F7F8FA' }}>
                  {summary.bestStreak}
                </Text>
                {' · '}
                Solved{' '}
                <Text style={{ fontFamily: PrismFonts.mono, color: '#F7F8FA' }}>
                  {summary.correct}
                </Text>
              </Text>
            ) : (
              <Text style={[styles.summarySubStat, { fontFamily: PrismFonts.sans }]}>
                Solved{' '}
                <Text style={{ fontFamily: PrismFonts.mono, color: '#F7F8FA' }}>
                  {summary.correct}
                </Text>
                {' of '}
                <Text style={{ fontFamily: PrismFonts.mono, color: '#F7F8FA' }}>
                  {summary.attempts}
                </Text>
              </Text>
            )}

            {/* Luminous Reward Badge */}
            <View style={styles.rewardPill}>
              <View style={styles.rewardToken}>
                <View style={[styles.rewardDot, { backgroundColor: '#22D3EE' }]} />
                <Text style={[styles.rewardText, { fontFamily: PrismFonts.mono }]}>
                  {`+${summary.xpEarned} XP`}
                </Text>
              </View>
              <View style={styles.rewardDivider} />
              <View style={styles.rewardToken}>
                <View style={[styles.rewardDot, { backgroundColor: '#FDE047' }]} />
                <Text style={[styles.rewardText, { fontFamily: PrismFonts.mono }]}>
                  {`+${summary.coinsEarned} COINS`}
                </Text>
              </View>
            </View>

            {/* Actions */}
            <View style={styles.summaryActions}>
              <LuminousButton
                testID="prism-flow-again"
                label="Run Again"
                variant="accent"
                accentColor="#FFFFFF"
                leading={<RotateCcw size={17} color="#050608" strokeWidth={2.2} />}
                onPress={() => startRun(summary.mode)}
                style={styles.summaryActionBtn}
              />
              <SpringPressable
                testID="prism-flow-return"
                haptic="light"
                scaleTo={0.97}
                onPress={() => setPhase('lobby')}
                contentStyle={styles.obsidianGlassBtn}>
                <Text style={[styles.obsidianGlassBtnText, { fontFamily: PrismFonts.sans }]}>
                  Return
                </Text>
              </SpringPressable>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // -------------------------------------------------------------------------
  // Render: 2. LIVE PLAY STAGE (Uninterrupted Kinetic Gauntlet)
  // -------------------------------------------------------------------------

  const activeChannel = CHANNEL_BY_KIND[puzzle.kind];
  const stageBg = p.dark ? '#000000' : '#050608';
  const isUrgentSprint = mode === 'sprint' && remainingMs <= 10_000;
  const edgeGlowColor = isUrgentSprint
    ? '#FB7185'
    : comboTier.overdrive
      ? '#FDE047'
      : activeChannel.color;

  const progressRatio =
    mode === 'sprint'
      ? Math.max(0, Math.min(1, remainingMs / SPRINT_DURATION_MS))
      : Math.max(0.08, (channelStep + 1) / activeChannel.solvesPerCycle);

  const sprintSecondsText = `${(remainingMs / 1000).toFixed(1)}s`;

  return (
    <SafeAreaView
      edges={['top', 'bottom', 'left', 'right']}
      style={[
        styles.obsidianStage,
        {
          backgroundColor: stageBg,
          borderColor: hexAlpha(edgeGlowColor, comboTier.overdrive ? 0.45 : 0.22),
          borderWidth: 1.5,
        },
      ]}>
      {/* Ambient top spectral aura matching active cognitive channel */}
      <View pointerEvents="none" style={styles.stageAuraAnchor}>
        <AuraHalo
          color={edgeGlowColor}
          secondaryColor={activeChannel.secondaryColor}
          size={360}
          intensity={comboTier.overdrive ? 0.32 : 0.2}
        />
      </View>

      {/* Razor-thin animated chromatic hairline bar at the very top */}
      <View style={styles.hairlineTrack}>
        <View
          style={[
            styles.hairlineFill,
            {
              width: `${Math.round(progressRatio * 100)}%`,
              backgroundColor: edgeGlowColor,
            },
          ]}
        />
      </View>

      <View style={styles.playShell}>
        {/* Floating minimal top HUD */}
        <View style={styles.hudRow}>
          {/* Exit / Zen Finish */}
          <View style={styles.hudLeft}>
            <SpringPressable
              testID="prism-flow-exit"
              accessibilityLabel={mode === 'zen' && totalSolved > 0 ? 'Finish Zen Flow' : 'Exit Flow'}
              haptic="light"
              scaleTo={0.92}
              onPress={handleExitFromPlay}
              contentStyle={styles.hudIconBtn}>
              <X size={18} color="#9CA3B5" strokeWidth={2.2} />
            </SpringPressable>
            {mode === 'zen' && totalSolved > 0 ? (
              <SpringPressable
                testID="prism-flow-zen-finish"
                haptic="medium"
                scaleTo={0.94}
                onPress={finishRun}
                contentStyle={styles.zenFinishPill}>
                <Check size={13} color="#34D399" strokeWidth={2.5} />
                <Text style={[styles.zenFinishText, { fontFamily: PrismFonts.sans }]}>
                  Finish
                </Text>
              </SpringPressable>
            ) : null}
          </View>

          {/* Center Score + Mode Telemetry */}
          <View style={styles.hudCenter}>
            <OdometerNumber value={score} style={styles.hudScore} />
            {mode === 'sprint' ? (
              <Text
                style={[
                  styles.hudSubMetric,
                  {
                    fontFamily: PrismFonts.mono,
                    color: isUrgentSprint ? '#FB7185' : '#9CA3B5',
                  },
                ]}>
                {sprintSecondsText}
              </Text>
            ) : mode === 'endless' ? (
              <View style={styles.livesRow} accessibilityLabel={`${lives} crystal lives remaining`}>
                {[0, 1, 2].map((idx) => (
                  <CrystalLifeShard key={idx} intact={idx < lives} />
                ))}
              </View>
            ) : (
              <Text style={[styles.hudSubMetric, { fontFamily: PrismFonts.sans, color: '#7E8699' }]}>
                ZEN
              </Text>
            )}
          </View>

          {/* Right Combo Heat Pill */}
          <View style={styles.hudRight}>
            <Animated.View
              style={[
                styles.comboPill,
                {
                  borderColor: hexAlpha(comboTier.color, comboTier.overdrive ? 0.75 : 0.35),
                  backgroundColor: hexAlpha(comboTier.color, comboTier.overdrive ? 0.2 : 0.1),
                  transform: [{ scale: comboPulse }],
                },
              ]}>
              {comboTier.overdrive ? (
                <Flame size={13} color="#FDE047" strokeWidth={2.3} />
              ) : null}
              <Text
                numberOfLines={1}
                style={[
                  styles.comboText,
                  {
                    fontFamily: PrismFonts.mono,
                    color: comboTier.color,
                  },
                ]}>
                {comboTier.label}
              </Text>
            </Animated.View>
          </View>
        </View>

        {/* Channel Morph Cue & Step Pips */}
        <View style={styles.channelHeader}>
          <View style={styles.channelBadge}>
            <View style={[styles.channelDot, { backgroundColor: activeChannel.color }]} />
            <Text
              style={[
                styles.channelName,
                { fontFamily: PrismFonts.sans, color: activeChannel.color },
              ]}>
              {activeChannel.label}
            </Text>
            <View style={styles.stepPips}>
              {Array.from({ length: activeChannel.solvesPerCycle }, (_, i) => (
                <View
                  key={i}
                  style={[
                    styles.stepPip,
                    {
                      backgroundColor:
                        i <= channelStep
                          ? activeChannel.color
                          : 'rgba(255, 255, 255, 0.16)',
                    },
                  ]}
                />
              ))}
            </View>
          </View>
          <Text style={[styles.channelPrompt, { fontFamily: PrismFonts.sans }]}>
            {puzzle.kind === 'matrix'
              ? matrixPhase === 'preview'
                ? 'Observe the pattern'
                : 'Tap the illuminated tiles'
              : activeChannel.prompt}
          </Text>
        </View>

        {/* Floating Delta Whisper */}
        <View pointerEvents="none" style={styles.floatingCueSlot}>
          {floatingCue ? (
            <Animated.Text
              key={floatingCue.id}
              style={[
                styles.floatingCueText,
                {
                  color: floatingCue.color,
                  fontFamily: PrismFonts.mono,
                  opacity: cueOpacity,
                  transform: [{ translateY: cueTranslateY }],
                },
              ]}>
              {floatingCue.text}
            </Animated.Text>
          ) : null}
        </View>

        {/* Main Interactive Kinetic Stage */}
        <Animated.View
          style={[
            styles.stageBody,
            {
              opacity: stageOpacity,
              transform: [{ translateX: shakeAnim }, { translateY: stageSlide }],
            },
          ]}>
          <ParticleBurst trigger={burstTrigger} color={burstColor} radius={burstRadius} />

          {/* 1. PULSE MATRIX */}
          {puzzle.kind === 'matrix' ? (
            <View style={styles.matrixGrid} testID="prism-flow-matrix">
              {Array.from({ length: 9 }, (_, idx) => {
                const isLitPreview = matrixPhase === 'preview' && matrixLitCells.includes(idx);
                const isPicked = matrixPicked.includes(idx);
                const isWrong = matrixWrongCell === idx;
                const isRevealTarget = matrixPhase === 'reveal' && puzzle.targets.includes(idx);
                const illuminated = isLitPreview || isPicked || isRevealTarget;

                return (
                  <SpringPressable
                    key={idx}
                    testID={`prism-flow-matrix-cell-${idx}`}
                    haptic="none"
                    scaleTo={matrixPhase === 'input' ? 0.92 : 1}
                    onPress={() => handleMatrixCellPress(idx)}
                    style={styles.matrixCellOuter}
                    contentStyle={[
                      styles.matrixCell,
                      illuminated && {
                        backgroundColor: hexAlpha('#FF7EA8', isPicked ? 0.34 : 0.28),
                        borderColor: '#FF7EA8',
                        shadowColor: '#FF7EA8',
                        shadowOpacity: 0.45,
                        shadowRadius: 14,
                      },
                      isWrong && {
                        backgroundColor: 'rgba(251, 113, 133, 0.32)',
                        borderColor: '#FB7185',
                      },
                    ]}>
                    <View
                      style={[
                        styles.matrixCoreDot,
                        {
                          backgroundColor: isWrong
                            ? '#FB7185'
                            : illuminated
                              ? '#FFE4EE'
                              : 'rgba(255,255,255,0.1)',
                          transform: [{ scale: illuminated || isWrong ? 1.35 : 1 }],
                        },
                      ]}
                    />
                  </SpringPressable>
                );
              })}
            </View>
          ) : null}

          {/* 2. CHROMATIC SPLIT (Stroop) */}
          {puzzle.kind === 'stroop' ? (
            <View style={styles.stroopStage} testID="prism-flow-stroop">
              <View style={styles.stroopWordHero}>
                <SerifHeading size={58} align="center" color={puzzle.ink.hex}>
                  {puzzle.word}
                </SerifHeading>
              </View>

              <View style={styles.keyGrid2x2}>
                {puzzle.options.map((opt) => {
                  const isWrong = selectedWrongKey === opt.id;
                  const isRight = selectedRightKey === opt.id;
                  return (
                    <SpringPressable
                      key={opt.id}
                      testID={`prism-flow-stroop-${opt.id}`}
                      haptic="none"
                      scaleTo={0.95}
                      onPress={() => handleStroopPress(opt.id)}
                      style={styles.keyHalf}
                      contentStyle={[
                        styles.stroopKey,
                        isRight && {
                          borderColor: opt.hex,
                          backgroundColor: hexAlpha(opt.hex, 0.22),
                        },
                        isWrong && {
                          borderColor: '#FB7185',
                          backgroundColor: 'rgba(251, 113, 133, 0.2)',
                        },
                      ]}>
                      <View style={[styles.swatchDot, { backgroundColor: opt.hex }]} />
                      <Text style={[styles.stroopKeyLabel, { fontFamily: PrismFonts.sans }]}>
                        {opt.word}
                      </Text>
                    </SpringPressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* 3. APEX REFLEX */}
          {puzzle.kind === 'reflex' ? (
            <Pressable
              testID="prism-flow-reflex-aperture"
              accessibilityRole="button"
              accessibilityLabel={reflexStage === 'go' ? 'Strike now' : 'Wait for cyan'}
              onPress={handleReflexTap}
              style={styles.reflexTapZone}>
              <Animated.View
                style={[
                  styles.reflexAperture,
                  {
                    borderColor:
                      reflexStage === 'go' || reflexStage === 'hit'
                        ? '#22D3EE'
                        : reflexStage === 'false-start'
                          ? '#FB7185'
                          : '#FBBF24',
                    backgroundColor:
                      reflexStage === 'go' || reflexStage === 'hit'
                        ? 'rgba(34, 211, 238, 0.16)'
                        : reflexStage === 'false-start'
                          ? 'rgba(251, 113, 133, 0.18)'
                          : 'rgba(251, 191, 36, 0.08)',
                    transform: [{ scale: reflexPulse }],
                  },
                ]}>
                {/* Concentric precision optical reticle */}
                <Svg
                  width={220}
                  height={220}
                  viewBox="0 0 220 220"
                  style={StyleSheet.absoluteFill}>
                  <Circle
                    cx={110}
                    cy={110}
                    r={94}
                    fill="none"
                    stroke={
                      reflexStage === 'go' || reflexStage === 'hit'
                        ? 'rgba(34, 211, 238, 0.45)'
                        : reflexStage === 'false-start'
                          ? 'rgba(251, 113, 133, 0.45)'
                          : 'rgba(251, 191, 36, 0.3)'
                    }
                    strokeWidth={1.2}
                    strokeDasharray="6 6"
                  />
                  <Circle
                    cx={110}
                    cy={110}
                    r={74}
                    fill="none"
                    stroke={
                      reflexStage === 'go' || reflexStage === 'hit'
                        ? 'rgba(34, 211, 238, 0.3)'
                        : 'rgba(255, 255, 255, 0.09)'
                    }
                    strokeWidth={1}
                  />
                </Svg>

                {reflexStage === 'hit' && reflexReadoutMs !== null ? (
                  <>
                    <Text style={[styles.reflexMsBig, { fontFamily: PrismFonts.mono }]}>
                      {`${reflexReadoutMs} ms`}
                    </Text>
                    <Text style={[styles.reflexSubLabel, { color: '#22D3EE', fontFamily: PrismFonts.sans }]}>
                      LOCKED
                    </Text>
                  </>
                ) : reflexStage === 'go' ? (
                  <>
                    <SerifHeading size={40} color="#E0F2FE" align="center">
                      STRIKE
                    </SerifHeading>
                    <Text style={[styles.reflexSubLabel, { color: '#22D3EE', fontFamily: PrismFonts.sans }]}>
                      TAP NOW
                    </Text>
                  </>
                ) : reflexStage === 'false-start' ? (
                  <>
                    <SerifHeading size={32} color="#FDA4AF" align="center">
                      EARLY
                    </SerifHeading>
                    <Text style={[styles.reflexSubLabel, { color: '#FB7185', fontFamily: PrismFonts.sans }]}>
                      RECOIL
                    </Text>
                  </>
                ) : (
                  <>
                    <SerifHeading size={38} color="#FDE68A" align="center">
                      Hold…
                    </SerifHeading>
                    <Text style={[styles.reflexSubLabel, { color: '#FBBF24', fontFamily: PrismFonts.sans }]}>
                      WAIT FOR CYAN
                    </Text>
                  </>
                )}
              </Animated.View>
            </Pressable>
          ) : null}

          {/* 4. VECTOR MATH */}
          {puzzle.kind === 'math' ? (
            <View style={styles.mathStage} testID="prism-flow-math">
              <View style={styles.mathExpressionHero}>
                <Text style={[styles.mathExpression, { fontFamily: PrismFonts.mono }]}>
                  {puzzle.expression}
                </Text>
              </View>

              <View style={styles.keyGrid2x2}>
                {puzzle.options.map((choice) => {
                  const keyStr = String(choice);
                  const isWrong = selectedWrongKey === keyStr;
                  const isRight = selectedRightKey === keyStr;
                  return (
                    <SpringPressable
                      key={choice}
                      testID={`prism-flow-math-${choice}`}
                      haptic="none"
                      scaleTo={0.95}
                      onPress={() => handleMathPress(choice)}
                      style={styles.keyHalf}
                      contentStyle={[
                        styles.mathKey,
                        isRight && {
                          borderColor: '#60A5FA',
                          backgroundColor: 'rgba(96, 165, 250, 0.24)',
                        },
                        isWrong && {
                          borderColor: '#FB7185',
                          backgroundColor: 'rgba(251, 113, 133, 0.2)',
                        },
                      ]}>
                      <Text style={[styles.mathKeyText, { fontFamily: PrismFonts.mono }]}>
                        {choice}
                      </Text>
                    </SpringPressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* 5. PRISM ANOMALY */}
          {puzzle.kind === 'anomaly' ? (
            <View style={styles.anomalyGrid} testID="prism-flow-anomaly">
              {puzzle.tiles.map((tile) => {
                const keyStr = String(tile.index);
                const isWrong = selectedWrongKey === keyStr;
                const isRight = selectedRightKey === keyStr;
                return (
                  <SpringPressable
                    key={tile.index}
                    testID={`prism-flow-anomaly-${tile.index}`}
                    haptic="none"
                    scaleTo={0.94}
                    onPress={() => handleAnomalyPress(tile)}
                    style={styles.anomalyCellOuter}
                    contentStyle={[
                      styles.anomalyTile,
                      isRight && {
                        borderColor: '#818CF8',
                        backgroundColor: 'rgba(129, 140, 248, 0.24)',
                      },
                      isWrong && {
                        borderColor: '#FB7185',
                        backgroundColor: 'rgba(251, 113, 133, 0.2)',
                      },
                    ]}>
                    <AnomalyCrystalGlyph
                      motif={puzzle.motif}
                      rotation={tile.rotation}
                      isAnomaly={tile.isAnomaly}
                      color={isWrong ? '#FB7185' : '#818CF8'}
                    />
                  </SpringPressable>
                );
              })}
            </View>
          ) : null}
        </Animated.View>

        {/* Quiet bottom channel spectral ribbon */}
        <View style={styles.channelRibbon}>
          {CHANNELS.map((ch, idx) => {
            const active = idx === channelIdx;
            return (
              <View
                key={ch.kind}
                style={[
                  styles.ribbonPip,
                  {
                    width: active ? 26 : 6,
                    backgroundColor: active ? ch.color : 'rgba(255, 255, 255, 0.14)',
                  },
                ]}
              />
            );
          })}
        </View>
      </View>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  // Lobby
  lobbyTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    marginBottom: 8,
  },
  lobbyHero: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 8,
    paddingBottom: 28,
  },
  lobbyTitle: {
    marginTop: 14,
  },
  lobbyTagline: {
    marginTop: 8,
    fontSize: 15,
    fontWeight: '500',
    letterSpacing: -0.1,
    textAlign: 'center',
  },
  modeTrack: {
    flexDirection: 'row',
    borderRadius: 999,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  modePill: {
    flex: 1,
    height: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  modePillText: {
    fontSize: 13.5,
    letterSpacing: -0.15,
  },
  modeHint: {
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '500',
    marginTop: 12,
    marginBottom: 24,
  },
  beginBtn: {
    width: '100%',
  },
  bestStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 30,
    paddingTop: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  bestItem: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
  },
  bestLabel: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 1.1,
  },
  bestVal: {
    fontSize: 16,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  bestDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
  },

  // Live Play Stage (Obsidian Optical Instrument)
  obsidianStage: {
    flex: 1,
  },
  stageAuraAnchor: {
    position: 'absolute',
    top: -110,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  hairlineTrack: {
    width: '100%',
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    overflow: 'hidden',
  },
  hairlineFill: {
    height: '100%',
    borderRadius: 2,
  },
  playShell: {
    flex: 1,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 100,
    justifyContent: 'space-between',
  },
  hudRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hudLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hudIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zenFinishPill: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.35)',
    backgroundColor: 'rgba(52, 211, 153, 0.12)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  zenFinishText: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '700',
  },
  hudCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudScore: {
    color: '#F7F8FA',
    fontSize: 28,
    fontWeight: '600',
    letterSpacing: -0.6,
  },
  hudSubMetric: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.6,
    fontVariant: ['tabular-nums'],
  },
  livesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  hudRight: {
    flex: 1,
    alignItems: 'flex-end',
  },
  comboPill: {
    minHeight: 34,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  comboText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    fontVariant: ['tabular-nums'],
  },

  // Channel Morph Header
  channelHeader: {
    alignItems: 'center',
    marginTop: 12,
    gap: 6,
  },
  channelBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  channelDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  channelName: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 2.2,
  },
  stepPips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 2,
  },
  stepPip: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  channelPrompt: {
    color: '#9CA3B5',
    fontSize: 13.5,
    fontWeight: '500',
  },

  // Floating Delta Cue
  floatingCueSlot: {
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  floatingCueText: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.6,
    fontVariant: ['tabular-nums'],
  },

  // Interactive Stage Body
  stageBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },

  // 1. Matrix
  matrixGrid: {
    width: '100%',
    maxWidth: 320,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 12,
  },
  matrixCellOuter: {
    width: '30.8%',
  },
  matrixCell: {
    aspectRatio: 1,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.13)',
    backgroundColor: '#0C0E14',
    alignItems: 'center',
    justifyContent: 'center',
  },
  matrixCoreDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },

  // 2. Stroop
  stroopStage: {
    width: '100%',
    alignItems: 'center',
    gap: 40,
  },
  stroopWordHero: {
    minHeight: 96,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyGrid2x2: {
    width: '100%',
    maxWidth: 360,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 12,
  },
  keyHalf: {
    width: '48.2%',
  },
  stroopKey: {
    height: 62,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    backgroundColor: '#0D0F16',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  swatchDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  stroopKeyLabel: {
    color: '#F7F8FA',
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: 1,
  },

  // 3. Reflex
  reflexTapZone: {
    width: '100%',
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reflexAperture: {
    width: 220,
    height: 220,
    borderRadius: 110,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  reflexMsBig: {
    color: '#F7F8FA',
    fontSize: 34,
    fontWeight: '700',
    letterSpacing: -0.8,
    fontVariant: ['tabular-nums'],
  },
  reflexSubLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.8,
  },

  // 4. Math
  mathStage: {
    width: '100%',
    alignItems: 'center',
    gap: 40,
  },
  mathExpressionHero: {
    minHeight: 96,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mathExpression: {
    color: '#F7F8FA',
    fontSize: 48,
    fontWeight: '600',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  mathKey: {
    height: 68,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    backgroundColor: '#0D0F16',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mathKeyText: {
    color: '#F7F8FA',
    fontSize: 24,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },

  // 5. Anomaly
  anomalyGrid: {
    width: '100%',
    maxWidth: 332,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 14,
  },
  anomalyCellOuter: {
    width: '47.8%',
  },
  anomalyTile: {
    aspectRatio: 1,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.13)',
    backgroundColor: '#0C0E14',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Bottom Spectral Ribbon
  channelRibbon: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingTop: 12,
  },
  ribbonPip: {
    height: 4,
    borderRadius: 2,
  },

  // Summary Crystal Reveal Ceremony
  summaryScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingBottom: 112,
    paddingTop: 16,
  },
  summaryContainer: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    paddingHorizontal: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryArtifactWrap: {
    marginBottom: 14,
  },
  newBestPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(253, 224, 71, 0.35)',
    backgroundColor: 'rgba(253, 224, 71, 0.1)',
    marginBottom: 10,
  },
  newBestText: {
    color: '#FDE047',
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  summaryVerdict: {
    marginBottom: 24,
  },
  summaryStatsRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  summaryStatCol: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
  },
  summaryStatValue: {
    color: '#F7F8FA',
    fontSize: 26,
    fontWeight: '600',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  summaryStatLabel: {
    color: '#7E8699',
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 1.2,
  },
  summaryStatSep: {
    width: StyleSheet.hairlineWidth,
    height: 36,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  summarySubStat: {
    marginTop: 14,
    color: '#7E8699',
    fontSize: 13,
    fontWeight: '500',
  },
  rewardPill: {
    marginTop: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  rewardToken: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  rewardDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  rewardText: {
    color: '#F7F8FA',
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  rewardDivider: {
    width: 1,
    height: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  summaryActions: {
    width: '100%',
    marginTop: 30,
    gap: 12,
  },
  summaryActionBtn: {
    width: '100%',
  },
  obsidianGlassBtn: {
    minHeight: 54,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  obsidianGlassBtnText: {
    color: '#F7F8FA',
    fontSize: 15.5,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
});
