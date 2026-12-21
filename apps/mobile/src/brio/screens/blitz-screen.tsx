/**
 * BLITZ ARCADE — Twilight Crystal 5-Realm Cognitive Arcade
 * (Monument Valley × Two Dots × Nintendo Arcade Craft).
 *
 * Three focused phases:
 *  1. Lobby   — Full-bleed twilight crystal amphitheater (`env-arcade-arena.jpg`),
 *               frosted obsidian-indigo glass cards, 3 sculpted 3D game cartridges
 *               (60s Blitz · Endless Run · Zen Practice) with mode-scoped trophy
 *               badges, 5 circular painted realm artworks, and Sunset Coral 3D CTA.
 *  2. Playing — Full-screen Modal stage (`statusBarTranslucent`) over the painted
 *               amphitheater with floating translucent HUD (timer/lives capsule,
 *               animated ×2..×5 combo flame, rolling score gem, Pause), tactile 3D
 *               sculpted tiles/buttons, and milestone streak confetti bursts.
 *  3. Summary — Floating relic chest, rolling score, frosted stat tiles, atomic
 *               SQLite reward persistence with honest saving/saved/failed + Retry,
 *               and completion confetti burst.
 */
import * as Haptics from 'expo-haptics';
import {
  Check,
  Crown,
  Flame,
  Gem,
  Heart,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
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
  type ImageSourcePropType,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Polygon, Rect } from 'react-native-svg';

import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';
import { enqueuePreferenceWrite } from '@/components/settings/profile-preferences';
import { getDb } from '@/db';
import { liveAudioHaptics } from '@/sdk';
import type { DomainName } from '@/theme/tokens';

import { BRIO_ART } from '../artwork';
import {
  AnimatedScore,
  BrioPressable,
  BrioScreen,
  ConfettiBurst,
  FloatingBob,
  ShinyProgressBar,
  TactileButton,
  ThemeSwitchPill,
  WorldBackdrop,
} from '../components';
import { useBrioJournal } from '../data';
import {
  BRIO_DARK,
  BrioFonts,
  hexAlpha,
  useBrioHapticsEnabled,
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

/**
 * Twilight Obsidian-Indigo Arcade Palette.
 * Used across both Light and Dark app themes so every element over the dark
 * painted crystal amphitheater maintains >= 4.5:1 WCAG AA contrast.
 */
const ARCADE = {
  bgFallback: '#0A1026',
  glass: 'rgba(14, 20, 48, 0.78)',
  glassStrong: 'rgba(14, 20, 48, 0.88)',
  glassActive: 'rgba(24, 34, 78, 0.90)',
  glassTile: 'rgba(18, 27, 64, 0.86)',
  rim: 'rgba(180, 210, 255, 0.22)',
  rimBright: 'rgba(200, 224, 255, 0.36)',
  lip: 'rgba(5, 8, 22, 0.94)',
  ink: '#F6F8FF',
  inkSecondary: '#C2CEF0',
  inkMuted: '#96A8D6',
  // Sunset Coral (Hero CTA & active flare — >= 4.9:1 vs #FFFFFF)
  coral: '#C9402A',
  coralLip: '#922818',
  coralSoft: 'rgba(84, 30, 36, 0.86)',
  coralBorder: 'rgba(255, 160, 145, 0.48)',
  coralText: '#FFB0A1',
  // Crystal Turquoise (Beacon glow & Endless highlight — >= 4.9:1 vs #FFFFFF)
  teal: '#0A7B8A',
  tealLip: '#065863',
  tealSoft: 'rgba(12, 54, 68, 0.86)',
  tealBorder: 'rgba(132, 238, 247, 0.45)',
  tealText: '#84EEF7',
  // Luminous Mint (Success & Correct feedback — >= 5.3:1 vs #FFFFFF)
  mint: '#0F7A58',
  mintLip: '#09573E',
  mintSoft: 'rgba(14, 58, 50, 0.88)',
  mintBorder: 'rgba(124, 242, 202, 0.46)',
  mintText: '#7CF2CA',
  // Radiant Amber Gold (Trophies & Combo crown — >= 5.0:1 vs #FFFFFF)
  amber: '#A85C0B',
  amberLip: '#783F04',
  amberSoft: 'rgba(66, 44, 16, 0.88)',
  amberBorder: 'rgba(255, 214, 130, 0.46)',
  amberText: '#FFD682',
  // Aurora Violet (Zen Practice — >= 6.1:1 vs #FFFFFF)
  violet: '#7045CF',
  violetLip: '#4C299B',
  violetSoft: 'rgba(46, 28, 86, 0.86)',
  violetBorder: 'rgba(212, 194, 255, 0.44)',
  violetText: '#D4C2FF',
  // Danger Rose-Coral (Errors & False starts — >= 5.4:1 vs #FFFFFF)
  danger: '#C42E45',
  dangerLip: '#8E1B2D',
  dangerSoft: 'rgba(78, 22, 38, 0.88)',
  dangerBorder: 'rgba(255, 166, 180, 0.48)',
  dangerText: '#FFA6B4',
  // Popup feedback colors (high-contrast dark-safe)
  popupCoral: '#FFB0A1',
  popupMint: '#7CF2CA',
} as const;

interface ModeMeta {
  readonly id: BlitzMode;
  readonly label: string;
  readonly shortRule: string;
  readonly summary: string;
  readonly accent: string;
  readonly lip: string;
  readonly soft: string;
  readonly border: string;
  readonly text: string;
}

const MODES: readonly ModeMeta[] = [
  {
    id: 'sprint',
    label: '60s Blitz',
    shortRule: '60s · ×5 combo',
    summary: '60 seconds across 5 realms with up to 5× combo flame.',
    accent: ARCADE.coral,
    lip: ARCADE.coralLip,
    soft: ARCADE.coralSoft,
    border: ARCADE.coralBorder,
    text: ARCADE.coralText,
  },
  {
    id: 'endless',
    label: 'Endless Run',
    shortRule: '3 lives · surge',
    summary: 'Three crystal hearts. Keep solving as long as you stay sharp.',
    accent: ARCADE.teal,
    lip: ARCADE.tealLip,
    soft: ARCADE.tealSoft,
    border: ARCADE.tealBorder,
    text: ARCADE.tealText,
  },
  {
    id: 'zen',
    label: 'Zen Practice',
    shortRule: 'No timer · flow',
    summary: 'No timer or lives. Warm up calmly across all five realms.',
    accent: ARCADE.violet,
    lip: ARCADE.violetLip,
    soft: ARCADE.violetSoft,
    border: ARCADE.violetBorder,
    text: ARCADE.violetText,
  },
] as const;

interface ChannelMeta {
  readonly id: ChannelId;
  readonly domain: DomainName;
  readonly label: string;
  readonly shortLabel: string;
  readonly cue: string;
  readonly solvesPerCycle: number;
  readonly art: ImageSourcePropType;
  readonly ringColor: string;
}

const CHANNELS: readonly ChannelMeta[] = [
  {
    id: 'tile-flash',
    domain: 'memory',
    label: 'Pattern Grid',
    shortLabel: 'Pattern',
    cue: 'Recall lit tiles',
    solvesPerCycle: 2,
    art: BRIO_ART.worlds.memory,
    ringColor: '#FF7A96',
  },
  {
    id: 'color-clash',
    domain: 'flexibility',
    label: 'Ink Match',
    shortLabel: 'Ink Match',
    cue: 'Match ink color',
    solvesPerCycle: 3,
    art: BRIO_ART.worlds.flexibility,
    ringColor: '#B694FF',
  },
  {
    id: 'hyper-tap',
    domain: 'speed',
    label: 'Reaction',
    shortLabel: 'Reaction',
    cue: 'Tap on green',
    solvesPerCycle: 2,
    art: BRIO_ART.worlds.logic,
    ringColor: '#50CEDE',
  },
  {
    id: 'snap-math',
    domain: 'math',
    label: 'Mental Math',
    shortLabel: 'Math',
    cue: 'Solve the equation',
    solvesPerCycle: 3,
    art: BRIO_ART.worlds.math,
    ringColor: '#73A2FF',
  },
  {
    id: 'odd-shape',
    domain: 'attention',
    label: 'Visual Oddity',
    shortLabel: 'Oddity',
    cue: 'Spot odd figure',
    solvesPerCycle: 2,
    art: BRIO_ART.worlds.attention,
    ringColor: '#FFB35C',
  },
] as const;

const SPRINT_DURATION_MS = 60_000;
const ENDLESS_MAX_LIVES = 3;
const TILE_FLASH_PREVIEW_MS = 950;
/**
 * Minimum genuine solved puzzles required before awarding completion XP/coins
 * (closes GAME-01 Zen/Pause 2-second infinite XP & coin farming).
 */
export const MIN_BLITZ_SOLVED_FOR_REWARD = 3;

/** Pure reward calculation for a finished Blitz Arcade run. */
export function computeBlitzRewards(
  solved: number,
  score: number,
  bestStreak: number,
): { readonly xpEarned: number; readonly coinsEarned: number } {
  if (solved < MIN_BLITZ_SOLVED_FOR_REWARD) {
    return { xpEarned: 0, coinsEarned: 0 };
  }
  return {
    xpEarned: Math.max(15, Math.min(250, Math.round(score / 25) + solved * 3)),
    coinsEarned: Math.max(5, Math.min(120, Math.round(score / 60) + bestStreak * 2)),
  };
}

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

const ARCADE_STROOP_HEX: Record<StroopColorId, string> = {
  red: '#FF6B7B',
  blue: '#59B8FF',
  green: '#3EE6A8',
  gold: '#FFD166',
};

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
  if (streak >= 12) return 5;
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
// Geometric SVG Renderer (Visual Oddity — CVD-Safe)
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
  const hapticsEnabled = useBrioHapticsEnabled();
  const { reduceAnimations: reducedMotion } = useReducedMotionSetting();
  const insets = useSafeAreaInsets();
  const journal = useBrioJournal();
  const journalRefreshRef = useRef(journal.refresh);
  useEffect(() => {
    journalRefreshRef.current = journal.refresh;
  }, [journal.refresh]);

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
  const endlessBestScore = Math.max(journal.data.blitzEndlessBest, localEndlessBestScore);
  const endlessBestStreak = localEndlessBestStreak;

  const sprintBestScoreRef = useRef(sprintBestScore);
  const sprintBestStreakRef = useRef(sprintBestStreak);

  const endlessBestScoreRef = useRef(endlessBestScore);
  const endlessBestStreakRef = useRef(endlessBestStreak);
  useEffect(() => {
    sprintBestScoreRef.current = sprintBestScore;
    sprintBestStreakRef.current = sprintBestStreak;
    endlessBestScoreRef.current = endlessBestScore;
    endlessBestStreakRef.current = endlessBestStreak;
  }, [endlessBestScore, endlessBestStreak, sprintBestScore, sprintBestStreak]);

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
  const [milestoneBurst, setMilestoneBurst] = useState(0);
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
  useEffect(() => {
    puzzleRef.current = puzzle;
  }, [puzzle]);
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
  // Deduplicate physical onPressIn followed by onPress on puzzle answer buttons
  // while keeping onPress fallback for accessibility/tests.
  const lastPressInKeyRef = useRef<string | null>(null);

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

  // Tactile arcade animations
  const [shakeAnim] = useState(() => new Animated.Value(0));
  const [popupAnim] = useState(() => new Animated.Value(0));
  const [stageAnim] = useState(() => new Animated.Value(1));
  const [comboScaleAnim] = useState(() => new Animated.Value(1));
  const [pulseAnim] = useState(() => new Animated.Value(0));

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
        duration: reflexStage === 'go' ? 760 : 1550,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [paused, phase, pulseAnim, puzzle.kind, reducedMotion, reflexStage]);

  // -------------------------------------------------------------------------
  // Sensory Feedback & Arcade Micro-Animations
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
    stageAnim.setValue(0.96);
    Animated.spring(stageAnim, {
      toValue: 1,
      stiffness: 420,
      damping: 25,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [reducedMotion, stageAnim]);

  const triggerComboPop = useCallback(() => {
    if (reducedMotion) return;
    comboScaleAnim.setValue(1.18);
    Animated.spring(comboScaleAnim, {
      toValue: 1,
      stiffness: 440,
      damping: 20,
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
        duration: 640,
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

  const persistRunRewards = useCallback(async (runSummary: RunSummary) => {
    const { runId, prevBestScore, prevBestStreak } = runSummary;
    if (runSummary.totalSolved < MIN_BLITZ_SOLVED_FOR_REWARD) {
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
      // Preserve canonical persistence keys for existing records & backup dedupe.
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

      // Mode-scoped personal bests: 60s Blitz and Endless Run are stored separately,
      // and Zen Practice (zen) runs never overwrite or pollute competitive bests.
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
        journalRefreshRef.current();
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
  }, []);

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
      lastPressInKeyRef.current = null;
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
    const { xpEarned, coinsEarned } = computeBlitzRewards(st.solved, st.score, st.bestStreak);
    const qualifiesForRewards = st.solved >= MIN_BLITZ_SOLVED_FOR_REWARD;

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
    setPersistStatus(qualifiesForRewards ? 'saving' : 'idle');
    setPhase('summary');
    if (qualifiesForRewards || isNewBest) {
      setSummaryBurst((c) => c + 1);
    }

    scheduleTimeout(() => {
      setSummaryScoreDisplay(nextSummary.finalScore);
    }, 60);

    if (qualifiesForRewards) {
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

  // Auto-pause and freeze timer/puzzles whenever the app leaves active foreground.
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
      // High-contrast dark-safe floating popup ink (#FFB0A1 / #7CF2CA)
      showFloatingPopup(popupText, mult >= 4 ? ARCADE.popupCoral : ARCADE.popupMint);

      if (nextStreak > 0 && nextStreak % 5 === 0) {
        setMilestoneBurst((c) => c + 1);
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

  const handlePuzzlePressIn = useCallback((key: string, action: () => void) => {
    lastPressInKeyRef.current = key;
    action();
  }, []);

  const handlePuzzlePress = useCallback((key: string, action: () => void) => {
    if (lastPressInKeyRef.current === key) {
      lastPressInKeyRef.current = null;
      return;
    }
    action();
  }, []);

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
      // Synchronous ref-backed double-tap guard prevents duplicate credit in rapid taps.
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
  const summaryModeMeta = useMemo(
    () => MODES.find((m) => m.id === (summary?.mode ?? mode)) ?? MODES[0],
    [mode, summary?.mode],
  );
  const displayedBestScore = mode === 'endless' ? endlessBestScore : sprintBestScore;
  const displayedBestStreak = mode === 'endless' ? endlessBestStreak : sprintBestStreak;
  const currentChannel = CHANNELS[channelIndex] ?? CHANNELS[0];
  const currentSwatch = BRIO_DARK.domains[currentChannel.domain];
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
    outputRange: reducedMotion ? [0, 0] : [8, -32],
  });
  const popupOpacity = popupAnim.interpolate({
    inputRange: [0, 0.2, 0.78, 1],
    outputRange: [0, 1, 1, 0],
  });

  const pulseScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.28],
  });
  const pulseOpacity = pulseAnim.interpolate({
    inputRange: [0, 0.3, 1],
    outputRange: [0.42, 0.22, 0],
  });

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <BrioScreen scene="arcade" veilOpacity={0.22}>
      {phase === 'summary' && summary ? (
        // -------------------------------------------------------------------
        // PHASE 3: TWILIGHT CRYSTAL VICTORY SUMMARY
        // -------------------------------------------------------------------
        <View testID="brio-blitz-summary" style={styles.summaryHost}>
          <ConfettiBurst
            trigger={summaryBurst}
            count={summary.isNewBest ? 22 : 16}
            radius={summary.isNewBest ? 104 : 84}
          />
          <ScrollView
            contentContainerStyle={[
              styles.summaryContent,
              { paddingBottom: Math.max(118, insets.bottom + 118) },
            ]}
            showsVerticalScrollIndicator={false}>
            {/* Mode Pill & Victory Relic Emblem */}
            <View style={styles.summaryHeroWrap}>
              <View style={styles.summaryBadgeRow}>
                <View
                  style={[
                    styles.summaryModeChip,
                    {
                      backgroundColor: summaryModeMeta.soft,
                      borderColor: summaryModeMeta.border,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.summaryModeText,
                      { color: summaryModeMeta.text, fontFamily: BrioFonts.display },
                    ]}>
                    {summaryModeMeta.label.toUpperCase()}
                  </Text>
                </View>

                {summary.isNewBest ? (
                  <View
                    style={[
                      styles.newBestPill,
                      {
                        backgroundColor: ARCADE.amberSoft,
                        borderColor: ARCADE.amberBorder,
                      },
                    ]}>
                    <Crown size={12} color={ARCADE.amberText} strokeWidth={2.4} />
                    <Text
                      style={[
                        styles.newBestText,
                        { color: ARCADE.amberText, fontFamily: BrioFonts.display },
                      ]}>
                      NEW PERSONAL BEST
                    </Text>
                  </View>
                ) : null}
              </View>

              <FloatingBob amplitude={4} duration={3400}>
                <View
                  style={[
                    styles.milestoneFrame,
                    {
                      borderColor: summary.isNewBest ? ARCADE.amberBorder : ARCADE.rimBright,
                      backgroundColor: ARCADE.glassStrong,
                    },
                  ]}>
                  <Image
                    source={BRIO_ART.heroVictoryChest}
                    style={styles.milestoneImg}
                    resizeMode="cover"
                  />
                </View>
              </FloatingBob>
            </View>

            {/* Rolling Score Showcase */}
            <View style={styles.summaryScoreBlock}>
              <AnimatedScore
                value={summaryScoreDisplay}
                duration={660}
                style={[styles.summaryBigScore, { color: ARCADE.ink }]}
              />
              <Text
                style={[
                  styles.summaryPointsLabel,
                  { color: ARCADE.tealText, fontFamily: BrioFonts.display },
                ]}>
                POINTS
              </Text>
            </View>

            {/* 3 Frosted Obsidian Stat Tiles */}
            <View style={styles.summaryStatsRow}>
              <View style={styles.summaryStatTile}>
                <Text
                  style={[
                    styles.summaryStatNum,
                    { color: ARCADE.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {summary.totalSolved}
                </Text>
                <Text
                  style={[
                    styles.summaryStatCap,
                    { color: ARCADE.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Solved
                </Text>
              </View>

              <View style={styles.summaryStatTile}>
                <Text
                  style={[
                    styles.summaryStatNum,
                    { color: ARCADE.amberText, fontFamily: BrioFonts.mono },
                  ]}>
                  {summary.bestStreak}
                </Text>
                <Text
                  style={[
                    styles.summaryStatCap,
                    { color: ARCADE.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Best Streak
                </Text>
              </View>

              <View style={styles.summaryStatTile}>
                <Text
                  style={[
                    styles.summaryStatNum,
                    { color: ARCADE.mintText, fontFamily: BrioFonts.mono },
                  ]}>
                  {summary.accuracy}%
                </Text>
                <Text
                  style={[
                    styles.summaryStatCap,
                    { color: ARCADE.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Accuracy
                </Text>
              </View>
            </View>

            {/* Honest Reward Persistence Card */}
            {summary.totalSolved >= MIN_BLITZ_SOLVED_FOR_REWARD ? (
              <View
                testID="brio-blitz-persist-status"
                style={[
                  styles.rewardStatusCard,
                  persistStatus === 'saved'
                    ? {
                        backgroundColor: ARCADE.mintSoft,
                        borderColor: ARCADE.mintBorder,
                      }
                    : persistStatus === 'failed'
                      ? {
                          backgroundColor: ARCADE.dangerSoft,
                          borderColor: ARCADE.dangerBorder,
                        }
                      : {
                          backgroundColor: ARCADE.glass,
                          borderColor: ARCADE.rim,
                        },
                ]}>
                {persistStatus === 'saved' ? (
                  <View style={styles.rewardStatusRow}>
                    <Check size={15} color={ARCADE.mintText} strokeWidth={2.6} />
                    <Text
                      style={[
                        styles.rewardStatusText,
                        { color: ARCADE.mintText, fontFamily: BrioFonts.sans },
                      ]}>
                      Saved · +{summary.xpEarned} XP · +{summary.coinsEarned} coins
                    </Text>
                  </View>
                ) : persistStatus === 'failed' ? (
                  <View style={styles.rewardFailedWrap}>
                    <Text
                      style={[
                        styles.rewardStatusText,
                        { color: ARCADE.dangerText, fontFamily: BrioFonts.sans },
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
                          backgroundColor: ARCADE.glassStrong,
                          borderColor: ARCADE.dangerBorder,
                        },
                      ]}>
                      <RotateCcw size={13} color={ARCADE.dangerText} strokeWidth={2.2} />
                      <Text
                        style={[
                          styles.retryBtnText,
                          { color: ARCADE.dangerText, fontFamily: BrioFonts.display },
                        ]}>
                        Retry save
                      </Text>
                    </BrioPressable>
                  </View>
                ) : (
                  <Text
                    style={[
                      styles.rewardStatusText,
                      { color: ARCADE.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    Saving rewards...
                  </Text>
                )}
              </View>
            ) : (
              <View
                style={[
                  styles.rewardStatusCard,
                  { backgroundColor: ARCADE.glass, borderColor: ARCADE.rim },
                ]}>
                <Text
                  testID="brio-blitz-reward-threshold-note"
                  style={[
                    styles.rewardStatusText,
                    { color: ARCADE.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  {summary.totalSolved > 0
                    ? `Solve at least ${MIN_BLITZ_SOLVED_FOR_REWARD} puzzles to earn XP and coins`
                    : 'No exercises completed this run'}
                </Text>
              </View>
            )}

            {/* Summary Actions */}
            <View style={styles.summaryActions}>
              <TactileButton
                testID="brio-blitz-play-again"
                label="Play Again"
                tone="custom"
                fillColor={ARCADE.coral}
                lipColor={ARCADE.coralLip}
                inkColor="#FFFFFF"
                leftIcon={<RotateCcw size={16} color="#FFFFFF" strokeWidth={2.4} />}
                onPress={() => startRun(summary.mode)}
              />
              <TactileButton
                testID="brio-blitz-back-lobby"
                label="Back to Arcade"
                tone="custom"
                fillColor={ARCADE.glassStrong}
                lipColor={ARCADE.lip}
                inkColor={ARCADE.ink}
                onPress={handleExitToLobby}
              />
            </View>
          </ScrollView>
        </View>
      ) : (
        // -------------------------------------------------------------------
        // PHASE 1: TWILIGHT CRYSTAL BLITZ ARCADE LOBBY
        // -------------------------------------------------------------------
        <ScrollView
          testID="brio-blitz-lobby"
          contentContainerStyle={[
            styles.lobbyContent,
            { paddingBottom: Math.max(118, insets.bottom + 118) },
          ]}
          showsVerticalScrollIndicator={false}>
          {/* Glowing Twilight Header */}
          <View style={styles.topBar}>
            <View style={styles.headerTitleCol}>
              <View style={styles.arenaEyebrowPill}>
                <Sparkles size={11} color={ARCADE.tealText} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.arenaEyebrowText,
                    { color: ARCADE.tealText, fontFamily: BrioFonts.display },
                  ]}>
                  5-REALM ARENA
                </Text>
              </View>
              <Text
                style={[
                  styles.heading,
                  { color: ARCADE.ink, fontFamily: BrioFonts.display },
                ]}>
                Blitz Arcade
              </Text>
            </View>
            <ThemeSwitchPill />
          </View>

          {/* 3 Sculpted 3D Game Cartridges */}
          <View style={styles.cartridgeRow}>
            {MODES.map((m) => {
              const active = mode === m.id;
              const bestVal =
                m.id === 'sprint'
                  ? sprintBestScore
                  : m.id === 'endless'
                    ? endlessBestScore
                    : null;

              return (
                <View key={m.id} style={styles.cartridgeSlot}>
                  <BrioPressable
                    testID={`brio-blitz-mode-${m.id}`}
                    accessibilityLabel={m.label}
                    onPress={() => setMode(m.id)}
                    style={[
                      styles.cartridgeCard,
                      {
                        backgroundColor: active ? ARCADE.glassActive : ARCADE.glass,
                        borderColor: active ? m.border : ARCADE.rim,
                        borderBottomColor: active ? m.lip : ARCADE.lip,
                        boxShadow: active
                          ? `0 10px 24px ${hexAlpha(m.accent, 0.34)}`
                          : '0 8px 20px rgba(4, 7, 22, 0.34)',
                      },
                    ]}>
                    {/* Top Cartridge Grip Accent Bar */}
                    <View
                      style={[
                        styles.cartridgeNotch,
                        {
                          backgroundColor: active ? m.accent : 'rgba(180, 210, 255, 0.20)',
                        },
                      ]}
                    />

                    {/* Mode Emblem Medallion */}
                    <View
                      style={[
                        styles.cartridgeIconCircle,
                        {
                          backgroundColor: active ? m.accent : m.soft,
                          borderColor: m.border,
                        },
                      ]}>
                      {m.id === 'sprint' ? (
                        <Timer
                          size={18}
                          color={active ? '#FFFFFF' : m.text}
                          strokeWidth={2.4}
                        />
                      ) : m.id === 'endless' ? (
                        <Heart
                          size={17}
                          color={active ? '#FFFFFF' : m.text}
                          fill={active ? '#FFFFFF' : 'transparent'}
                          strokeWidth={2.3}
                        />
                      ) : (
                        <Sparkles
                          size={17}
                          color={active ? '#FFFFFF' : m.text}
                          strokeWidth={2.3}
                        />
                      )}
                    </View>

                    {/* Cartridge Title */}
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                      style={[
                        styles.cartridgeTitle,
                        { color: ARCADE.ink, fontFamily: BrioFonts.display },
                      ]}>
                      {m.label}
                    </Text>

                    <Text
                      numberOfLines={1}
                      style={[
                        styles.cartridgeRule,
                        {
                          color: active ? m.text : ARCADE.inkMuted,
                          fontFamily: BrioFonts.sans,
                        },
                      ]}>
                      {m.shortRule}
                    </Text>

                    {/* Personal Best Trophy Badge */}
                    <View
                      style={[
                        styles.cartridgeBadge,
                        bestVal !== null
                          ? {
                              backgroundColor: active
                                ? ARCADE.amberSoft
                                : 'rgba(10, 15, 38, 0.72)',
                              borderColor: active ? ARCADE.amberBorder : ARCADE.rim,
                            }
                          : {
                              backgroundColor: 'rgba(10, 15, 38, 0.72)',
                              borderColor: ARCADE.rim,
                            },
                      ]}>
                      {bestVal !== null ? (
                        <>
                          <Trophy
                            size={10}
                            color={active ? ARCADE.amberText : ARCADE.inkSecondary}
                            strokeWidth={2.4}
                          />
                          <Text
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.78}
                            style={[
                              styles.cartridgeBadgeText,
                              {
                                color: active ? ARCADE.amberText : ARCADE.inkSecondary,
                                fontFamily: BrioFonts.mono,
                              },
                            ]}>
                            Best: {bestVal.toLocaleString()}
                          </Text>
                        </>
                      ) : (
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.cartridgeBadgeText,
                            {
                              color: active ? ARCADE.violetText : ARCADE.inkSecondary,
                              fontFamily: BrioFonts.sans,
                            },
                          ]}>
                          Unranked
                        </Text>
                      )}
                    </View>
                  </BrioPressable>
                </View>
              );
            })}
          </View>

          {/* Frosted Obsidian Active Mode Telemetry Card */}
          <View
            style={[
              styles.telemetryCard,
              {
                borderColor: activeModeMeta.border,
              },
            ]}>
            <View style={styles.telemetryHeaderRow}>
              <Text
                style={[
                  styles.telemetryModeTitle,
                  { color: activeModeMeta.text, fontFamily: BrioFonts.display },
                ]}>
                {activeModeMeta.label}
              </Text>
              <Text
                style={[
                  styles.telemetrySummary,
                  { color: ARCADE.inkSecondary, fontFamily: BrioFonts.sans },
                ]}>
                {activeModeMeta.summary}
              </Text>
            </View>

            <View style={styles.telemetryStatsRow}>
              {mode === 'zen' ? (
                <>
                  <View style={styles.telemetryStatPill}>
                    <Text
                      style={[
                        styles.telemetryStatLabel,
                        { color: ARCADE.inkMuted, fontFamily: BrioFonts.sans },
                      ]}>
                      MODE
                    </Text>
                    <Text
                      style={[
                        styles.telemetryStatValue,
                        { color: ARCADE.ink, fontFamily: BrioFonts.display },
                      ]}>
                      Practice
                    </Text>
                  </View>

                  <View style={styles.telemetryStatPill}>
                    <Text
                      style={[
                        styles.telemetryStatLabel,
                        { color: ARCADE.inkMuted, fontFamily: BrioFonts.sans },
                      ]}>
                      RECORDS
                    </Text>
                    <Text
                      style={[
                        styles.telemetryStatValue,
                        { color: ARCADE.violetText, fontFamily: BrioFonts.display },
                      ]}>
                      Unranked
                    </Text>
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.telemetryStatPill}>
                    <Text
                      style={[
                        styles.telemetryStatLabel,
                        { color: ARCADE.inkMuted, fontFamily: BrioFonts.sans },
                      ]}>
                      BEST SCORE
                    </Text>
                    <AnimatedScore
                      value={displayedBestScore}
                      style={[styles.telemetryStatValue, { color: ARCADE.ink }]}
                    />
                  </View>

                  <View style={styles.telemetryStatPill}>
                    <Text
                      style={[
                        styles.telemetryStatLabel,
                        { color: ARCADE.inkMuted, fontFamily: BrioFonts.sans },
                      ]}>
                      BEST STREAK
                    </Text>
                    <AnimatedScore
                      value={displayedBestStreak}
                      style={[styles.telemetryStatValue, { color: ARCADE.amberText }]}
                    />
                  </View>
                </>
              )}
            </View>
          </View>

          {/* 5-Discipline Circular Painted Realm Artwork Strip */}
          <View style={styles.realmsCard}>
            <View style={styles.realmsHeader}>
              <Text
                style={[
                  styles.realmsHeading,
                  { color: ARCADE.inkSecondary, fontFamily: BrioFonts.display },
                ]}>
                5-DISCIPLINE CIRCUIT
              </Text>
              <Text
                style={[
                  styles.realmsCount,
                  { color: ARCADE.tealText, fontFamily: BrioFonts.mono },
                ]}>
                5 REALMS
              </Text>
            </View>

            <View style={styles.realmsStrip}>
              {CHANNELS.map((ch) => (
                <View key={ch.id} style={styles.realmMedallionCol}>
                  <View
                    style={[
                      styles.realmArtRing,
                      {
                        borderColor: ch.ringColor,
                        boxShadow: `0 4px 12px ${hexAlpha(ch.ringColor, 0.34)}`,
                      },
                    ]}>
                    <Image
                      source={ch.art}
                      style={styles.realmArtImg}
                      resizeMode="cover"
                      accessibilityIgnoresInvertColors
                    />
                  </View>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                    style={[
                      styles.realmShortLabel,
                      { color: ARCADE.ink, fontFamily: BrioFonts.sans },
                    ]}>
                    {ch.shortLabel}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          {/* Bold Physical 3D Sunset Coral Launch CTA */}
          <TactileButton
            testID="brio-blitz-start"
            label="Enter the Arena"
            sublabel={`${activeModeMeta.label} · ${activeModeMeta.shortRule}`}
            tone="custom"
            fillColor={ARCADE.coral}
            lipColor={ARCADE.coralLip}
            inkColor="#FFFFFF"
            leftIcon={<Play size={18} color="#FFFFFF" fill="#FFFFFF" />}
            onPress={() => startRun(mode)}
          />
        </ScrollView>
      )}

      {/* ------------------------------------------------------------------- */}
      {/* PHASE 2: FULL-SCREEN TWILIGHT CRYSTAL LIVE STAGE MODAL              */}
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
                backgroundColor: ARCADE.bgFallback,
                paddingTop: Math.max(14, insets.top + 8),
                paddingBottom: Math.max(20, insets.bottom + 12),
              },
            ]}>
            {/* Glowing Twilight Crystal Amphitheater Backdrop */}
            <WorldBackdrop scene="arcade" veilOpacity={0.34} />

            {/* Milestone Streak Celebration Burst */}
            <ConfettiBurst trigger={milestoneBurst} count={18} radius={96} />

            {/* Sleek Floating Translucent Arcade HUD Bar */}
            <View style={styles.hudGlassCard}>
              <View style={styles.hudTopRow}>
                {/* Exit */}
                <BrioPressable
                  testID="brio-blitz-exit"
                  accessibilityLabel="Exit Blitz Arcade"
                  onPress={handleRequestExit}
                  style={styles.hudIconBtn}>
                  <X size={18} color={ARCADE.inkSecondary} strokeWidth={2.4} />
                </BrioPressable>

                {/* Glowing Timer / Lives / Zen Capsule */}
                {mode === 'sprint' ? (
                  <View
                    style={[
                      styles.hudCapsule,
                      isUrgent
                        ? {
                            backgroundColor: ARCADE.coralSoft,
                            borderColor: ARCADE.coralBorder,
                          }
                        : {
                            backgroundColor: ARCADE.tealSoft,
                            borderColor: ARCADE.tealBorder,
                          },
                    ]}>
                    <Timer
                      size={13}
                      color={isUrgent ? ARCADE.coralText : ARCADE.tealText}
                      strokeWidth={2.3}
                    />
                    <Text
                      style={[
                        styles.timerText,
                        {
                          color: isUrgent ? ARCADE.coralText : ARCADE.ink,
                          fontFamily: BrioFonts.mono,
                        },
                      ]}>
                      {timerLabel}
                    </Text>
                  </View>
                ) : mode === 'endless' ? (
                  <View
                    style={[
                      styles.hudCapsule,
                      {
                        backgroundColor: ARCADE.coralSoft,
                        borderColor: ARCADE.coralBorder,
                      },
                    ]}>
                    {[0, 1, 2].map((i) => {
                      const alive = i < lives;
                      return (
                        <Heart
                          key={i}
                          size={13}
                          color={alive ? ARCADE.coralText : 'rgba(180, 210, 255, 0.28)'}
                          fill={alive ? ARCADE.coral : 'transparent'}
                          strokeWidth={2.2}
                        />
                      );
                    })}
                  </View>
                ) : (
                  <View
                    style={[
                      styles.hudCapsule,
                      {
                        backgroundColor: ARCADE.violetSoft,
                        borderColor: ARCADE.violetBorder,
                      },
                    ]}>
                    <Sparkles size={12} color={ARCADE.violetText} strokeWidth={2.3} />
                    <Text
                      style={[
                        styles.untimedText,
                        { color: ARCADE.violetText, fontFamily: BrioFonts.display },
                      ]}>
                      Zen
                    </Text>
                  </View>
                )}

                {/* Animated Combo Flame Badge (×2..×5) */}
                <Animated.View
                  style={[
                    styles.comboPill,
                    comboMult >= 4
                      ? {
                          backgroundColor: ARCADE.coralSoft,
                          borderColor: ARCADE.coralBorder,
                        }
                      : comboMult >= 2
                        ? {
                            backgroundColor: ARCADE.amberSoft,
                            borderColor: ARCADE.amberBorder,
                          }
                        : {
                            backgroundColor: 'rgba(10, 16, 40, 0.72)',
                            borderColor: ARCADE.rim,
                          },
                    { transform: [{ scale: comboScaleAnim }] },
                  ]}>
                  {comboMult >= 2 ? (
                    <Flame
                      size={13}
                      color={comboMult >= 4 ? ARCADE.coralText : ARCADE.amberText}
                      fill={comboMult >= 4 ? ARCADE.coral : ARCADE.amber}
                      strokeWidth={2.2}
                    />
                  ) : null}
                  <Text
                    style={[
                      styles.comboText,
                      {
                        color:
                          comboMult >= 4
                            ? ARCADE.coralText
                            : comboMult >= 2
                              ? ARCADE.amberText
                              : ARCADE.inkMuted,
                        fontFamily: BrioFonts.mono,
                      },
                    ]}>
                    ×{comboMult}
                  </Text>
                </Animated.View>

                {/* Rolling Score Gem */}
                <View style={styles.scoreGemPill}>
                  <Gem size={13} color={ARCADE.tealText} strokeWidth={2.3} />
                  <AnimatedScore
                    value={score}
                    duration={220}
                    style={[styles.liveScoreValue, { color: ARCADE.ink }]}
                  />
                </View>

                {/* Tactile Pause */}
                <BrioPressable
                  testID="brio-blitz-pause"
                  accessibilityLabel="Pause Blitz Arcade"
                  onPress={pauseRun}
                  style={styles.hudIconBtn}>
                  <Pause size={17} color={ARCADE.inkSecondary} strokeWidth={2.4} />
                </BrioPressable>
              </View>

              {/* Glowing Energy Progress Bar */}
              <ShinyProgressBar
                progress={progressRatio}
                height={7}
                color={isUrgent ? ARCADE.coral : currentChannel.ringColor}
                trackColor="rgba(148, 178, 245, 0.20)"
              />
            </View>

            {/* Centered Live Gameplay Arena */}
            <View style={styles.stageBody}>
              {/* High-Contrast Dark-Safe Floating Score Delta */}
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
                  <View style={styles.popupBadge}>
                    <Text
                      style={[
                        styles.popupText,
                        { color: scorePopup.accent, fontFamily: BrioFonts.mono },
                      ]}>
                      {scorePopup.text}
                    </Text>
                  </View>
                </Animated.View>
              ) : null}

              {/* Realm Channel Header */}
              <View style={styles.channelHeader}>
                <View
                  style={[
                    styles.channelTag,
                    {
                      backgroundColor: currentSwatch.soft,
                      borderColor: currentSwatch.softBorder,
                    },
                  ]}>
                  <Image
                    source={currentChannel.art}
                    style={styles.channelMiniArt}
                    resizeMode="cover"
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
                    { color: ARCADE.ink, fontFamily: BrioFonts.display },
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
                {/* 1. Pattern Grid (Memory) — Sculpted 3D Crystal Tiles */}
                {puzzle.kind === 'tile-flash' ? (
                  <View style={styles.puzzleColumn}>
                    <Text
                      style={[
                        styles.phaseCaption,
                        {
                          color: tilePhase === 'watch' ? ARCADE.coralText : ARCADE.tealText,
                          fontFamily: BrioFonts.display,
                        },
                      ]}>
                      {tilePhase === 'watch'
                        ? 'Observe glowing tiles'
                        : `Tap pattern · ${tilePicked.length}/${puzzle.targets.length}`}
                    </Text>

                    <View style={styles.grid3x3}>
                      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((idx) => {
                        const isTarget = puzzle.targets.includes(idx);
                        const isLit = tilePhase === 'watch' && isTarget;
                        const isPicked = tilePicked.includes(idx);
                        const isWrong = tileWrongIdx === idx;

                        let bg: string = ARCADE.glassTile;
                        let border: string = ARCADE.rim;
                        let lip: string = ARCADE.lip;
                        let glow = '0 6px 14px rgba(4, 7, 22, 0.36)';

                        if (isLit) {
                          bg = ARCADE.coral;
                          border = ARCADE.coralText;
                          lip = ARCADE.coralLip;
                          glow = '0 0 18px rgba(230, 94, 71, 0.65)';
                        } else if (isPicked) {
                          bg = ARCADE.mint;
                          border = ARCADE.mintText;
                          lip = ARCADE.mintLip;
                          glow = '0 0 16px rgba(28, 163, 122, 0.55)';
                        } else if (isWrong) {
                          bg = ARCADE.danger;
                          border = ARCADE.dangerText;
                          lip = ARCADE.dangerLip;
                          glow = '0 0 16px rgba(217, 75, 98, 0.55)';
                        }

                        return (
                          <Pressable
                            key={idx}
                            testID={`brio-blitz-tile-${idx}`}
                            accessibilityRole="button"
                            accessibilityLabel={`Tile ${idx + 1}`}
                            disabled={tilePhase === 'watch'}
                            onPressIn={() =>
                              handlePuzzlePressIn(`tile-${puzzle.id}-${idx}`, () => handleTileTap(idx))
                            }
                            onPress={() =>
                              handlePuzzlePress(`tile-${puzzle.id}-${idx}`, () => handleTileTap(idx))
                            }
                            style={({ pressed }) => {
                              const depressed = pressed && tilePhase === 'input';
                              return [
                                styles.gridTile,
                                {
                                  backgroundColor: bg,
                                  borderColor: border,
                                  borderBottomColor: lip,
                                  borderBottomWidth: depressed ? 2 : 4,
                                  transform: [{ translateY: depressed ? 2 : 0 }],
                                  boxShadow: glow,
                                },
                              ];
                            }}>
                            {isPicked ? (
                              <Check size={26} color="#FFFFFF" strokeWidth={2.8} />
                            ) : isWrong ? (
                              <X size={26} color="#FFFFFF" strokeWidth={2.8} />
                            ) : isLit ? (
                              <View style={styles.litTileCore} />
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                {/* 2. Ink Match (Flexibility / Stroop) — Tactile 3D Keys */}
                {puzzle.kind === 'color-clash' ? (
                  <View style={styles.puzzleColumn}>
                    <View style={styles.promptGlassCard}>
                      <Text
                        style={[
                          styles.stroopWord,
                          {
                            color: ARCADE_STROOP_HEX[puzzle.ink.id],
                            fontFamily: BrioFonts.display,
                          },
                        ]}>
                        {puzzle.word.label}
                      </Text>
                    </View>

                    <View style={styles.grid2x2}>
                      {puzzle.options.map((opt) => {
                        const flashed = stroopFlash?.id === opt.id;
                        const bg = flashed
                          ? stroopFlash.ok
                            ? ARCADE.mintSoft
                            : ARCADE.dangerSoft
                          : ARCADE.glassTile;
                        const border = flashed
                          ? stroopFlash.ok
                            ? ARCADE.mintText
                            : ARCADE.dangerText
                          : ARCADE.rim;
                        const lip = flashed
                          ? stroopFlash.ok
                            ? ARCADE.mintLip
                            : ARCADE.dangerLip
                          : ARCADE.lip;
                        const optHex = ARCADE_STROOP_HEX[opt.id];

                        return (
                          <Pressable
                            key={opt.id}
                            testID={`brio-blitz-color-${opt.id}`}
                            accessibilityRole="button"
                            accessibilityLabel={opt.label}
                            onPressIn={() =>
                              handlePuzzlePressIn(`stroop-${puzzle.id}-${opt.id}`, () =>
                                handleStroopTap(opt.id),
                              )
                            }
                            onPress={() =>
                              handlePuzzlePress(`stroop-${puzzle.id}-${opt.id}`, () =>
                                handleStroopTap(opt.id),
                              )
                            }
                            style={({ pressed }) => [
                              styles.optionTile,
                              {
                                backgroundColor: bg,
                                borderColor: border,
                                borderBottomColor: lip,
                                borderBottomWidth: pressed ? 2 : 4,
                                transform: [{ translateY: pressed ? 2 : 0 }],
                              },
                            ]}>
                            <View
                              style={[
                                styles.stroopSwatch,
                                {
                                  backgroundColor: optHex,
                                  boxShadow: `0 0 8px ${hexAlpha(optHex, 0.7)}`,
                                },
                              ]}
                            />
                            <Text
                              style={[
                                styles.stroopBtnLabel,
                                { color: ARCADE.ink, fontFamily: BrioFonts.display },
                              ]}>
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                {/* 3. Reaction (Speed) — Glowing Crystal Beacon Orb */}
                {puzzle.kind === 'hyper-tap' ? (
                  <View style={styles.reflexStageWrap}>
                    <Animated.View
                      style={[
                        styles.reflexPulseRing,
                        {
                          pointerEvents: 'none',
                          borderColor:
                            reflexStage === 'go'
                              ? ARCADE.mintText
                              : reflexStage === 'false-start'
                                ? ARCADE.coralText
                                : ARCADE.tealText,
                          opacity: pulseOpacity,
                          transform: [{ scale: pulseScale }],
                        },
                      ]}
                    />

                    <Pressable
                      testID="brio-blitz-reflex-btn"
                      accessibilityRole="button"
                      accessibilityLabel={
                        reflexStage === 'go'
                          ? 'Tap now'
                          : reflexStage === 'false-start'
                            ? 'Too early'
                            : reflexStage === 'hit'
                              ? 'Reaction recorded'
                              : 'Hold steady'
                      }
                      onPressIn={() =>
                        handlePuzzlePressIn(`reflex-${puzzle.id}-${reflexStage}`, handleReflexTap)
                      }
                      onPress={() =>
                        handlePuzzlePress(`reflex-${puzzle.id}-${reflexStage}`, handleReflexTap)
                      }
                      style={({ pressed }) => [
                        styles.reflexButton,
                        {
                          backgroundColor:
                            reflexStage === 'go'
                              ? ARCADE.mint
                              : reflexStage === 'hit'
                                ? ARCADE.mintSoft
                                : reflexStage === 'false-start'
                                  ? ARCADE.dangerSoft
                                  : ARCADE.glassStrong,
                          borderColor:
                            reflexStage === 'go' || reflexStage === 'hit'
                              ? ARCADE.mintText
                              : reflexStage === 'false-start'
                                ? ARCADE.dangerText
                                : ARCADE.tealText,
                          borderBottomColor:
                            reflexStage === 'go'
                              ? ARCADE.mintLip
                              : reflexStage === 'false-start'
                                ? ARCADE.dangerLip
                                : ARCADE.tealLip,
                          borderBottomWidth: pressed ? 2 : 5,
                          transform: [{ translateY: pressed ? 3 : 0 }],
                          boxShadow:
                            reflexStage === 'go'
                              ? '0 0 32px rgba(28, 163, 122, 0.68)'
                              : reflexStage === 'false-start'
                                ? '0 0 26px rgba(217, 75, 98, 0.56)'
                                : '0 10px 28px rgba(20, 184, 196, 0.30)',
                        },
                      ]}>
                      <Text
                        style={[
                          styles.reflexMainText,
                          {
                            color:
                              reflexStage === 'go'
                                ? '#FFFFFF'
                                : reflexStage === 'hit'
                                  ? ARCADE.mintText
                                  : reflexStage === 'false-start'
                                    ? ARCADE.dangerText
                                    : ARCADE.tealText,
                            fontFamily:
                              reflexStage === 'hit'
                                ? BrioFonts.mono
                                : BrioFonts.display,
                          },
                        ]}>
                        {reflexStage === 'go'
                          ? 'TAP NOW'
                          : reflexStage === 'false-start'
                            ? 'Too early'
                            : reflexStage === 'hit'
                              ? reflexMs !== null
                                ? `${reflexMs} ms`
                                : 'Done'
                              : 'Hold steady...'}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}

                {/* 4. Mental Math (Math) — Sculpted 3D Keypad */}
                {puzzle.kind === 'snap-math' ? (
                  <View style={styles.puzzleColumn}>
                    <View style={styles.promptGlassCard}>
                      <Text
                        style={[
                          styles.mathExpression,
                          { color: ARCADE.ink, fontFamily: BrioFonts.mono },
                        ]}>
                        {puzzle.expression}
                      </Text>
                    </View>

                    <View style={styles.grid2x2}>
                      {puzzle.options.map((val) => {
                        const flashed = mathFlash?.value === val;
                        const bg = flashed
                          ? mathFlash.ok
                            ? ARCADE.mintSoft
                            : ARCADE.dangerSoft
                          : ARCADE.glassTile;
                        const border = flashed
                          ? mathFlash.ok
                            ? ARCADE.mintText
                            : ARCADE.dangerText
                          : ARCADE.rim;
                        const lip = flashed
                          ? mathFlash.ok
                            ? ARCADE.mintLip
                            : ARCADE.dangerLip
                          : ARCADE.lip;
                        const textColor = flashed
                          ? mathFlash.ok
                            ? ARCADE.mintText
                            : ARCADE.dangerText
                          : ARCADE.ink;

                        return (
                          <Pressable
                            key={val}
                            testID={`brio-blitz-math-${val}`}
                            accessibilityRole="button"
                            accessibilityLabel={`Answer ${val}`}
                            onPressIn={() =>
                              handlePuzzlePressIn(`math-${puzzle.id}-${val}`, () =>
                                handleMathTap(val),
                              )
                            }
                            onPress={() =>
                              handlePuzzlePress(`math-${puzzle.id}-${val}`, () =>
                                handleMathTap(val),
                              )
                            }
                            style={({ pressed }) => [
                              styles.optionTile,
                              {
                                backgroundColor: bg,
                                borderColor: border,
                                borderBottomColor: lip,
                                borderBottomWidth: pressed ? 2 : 4,
                                transform: [{ translateY: pressed ? 2 : 0 }],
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

                {/* 5. Visual Oddity (Attention) — CVD-Safe Sculpted 3D Tiles */}
                {puzzle.kind === 'odd-shape' ? (
                  <View style={styles.puzzleColumn}>
                    <View style={styles.grid3x3}>
                      {puzzle.tiles.map((spec, idx) => {
                        const flashed = oddFlash?.idx === idx;
                        const bg = flashed
                          ? oddFlash.ok
                            ? ARCADE.mintSoft
                            : ARCADE.dangerSoft
                          : ARCADE.glassTile;
                        const border = flashed
                          ? oddFlash.ok
                            ? ARCADE.mintText
                            : ARCADE.dangerText
                          : ARCADE.rim;
                        const lip = flashed
                          ? oddFlash.ok
                            ? ARCADE.mintLip
                            : ARCADE.dangerLip
                          : ARCADE.lip;
                        const swatch = BRIO_DARK.domains[spec.domain];

                        return (
                          <Pressable
                            key={idx}
                            testID={`brio-blitz-shape-${idx}`}
                            accessibilityRole="button"
                            accessibilityLabel={`Shape ${idx + 1}`}
                            onPressIn={() =>
                              handlePuzzlePressIn(`odd-${puzzle.id}-${idx}`, () =>
                                handleOddShapeTap(idx),
                              )
                            }
                            onPress={() =>
                              handlePuzzlePress(`odd-${puzzle.id}-${idx}`, () =>
                                handleOddShapeTap(idx),
                              )
                            }
                            style={({ pressed }) => [
                              styles.gridTile,
                              {
                                backgroundColor: bg,
                                borderColor: border,
                                borderBottomColor: lip,
                                borderBottomWidth: pressed ? 2 : 4,
                                transform: [{ translateY: pressed ? 2 : 0 }],
                              },
                            ]}>
                            <ShapeGlyph
                              spec={spec}
                              color={swatch.accent}
                              dotColor={ARCADE.bgFallback}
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

            {/* Zen Practice Finish Action */}
            {mode === 'zen' && solvedCount > 0 ? (
              <View style={styles.zenFinishWrap}>
                <BrioPressable
                  testID="brio-blitz-zen-finish"
                  onPress={finishRun}
                  style={styles.zenFinishPill}>
                  <Check size={14} color={ARCADE.mintText} strokeWidth={2.6} />
                  <Text
                    style={[
                      styles.zenFinishText,
                      { color: ARCADE.ink, fontFamily: BrioFonts.display },
                    ]}>
                    Finish session
                  </Text>
                </BrioPressable>
              </View>
            ) : null}

            {/* Opaque Twilight Pause / Exit Confirmation Overlay (obscures active puzzle) */}
            {paused ? (
              <View
                testID="brio-blitz-pause-overlay"
                style={[
                  styles.pauseOverlay,
                  {
                    backgroundColor: ARCADE.bgFallback,
                    paddingTop: Math.max(24, insets.top + 16),
                    paddingBottom: Math.max(24, insets.bottom + 16),
                  },
                ]}>
                <View style={styles.pauseCard}>
                  <View style={styles.pauseBadge}>
                    <Pause size={22} color={ARCADE.tealText} strokeWidth={2.3} />
                  </View>

                  <Text
                    style={[
                      styles.pauseTitle,
                      { color: ARCADE.ink, fontFamily: BrioFonts.display },
                    ]}>
                    Arena Paused
                  </Text>

                  <Text
                    style={[
                      styles.pauseMeta,
                      { color: ARCADE.inkSecondary, fontFamily: BrioFonts.mono },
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
                      tone="custom"
                      fillColor={ARCADE.coral}
                      lipColor={ARCADE.coralLip}
                      inkColor="#FFFFFF"
                      leftIcon={<Play size={16} color="#FFFFFF" fill="#FFFFFF" />}
                      onPress={resumeRun}
                    />
                    <TactileButton
                      testID="brio-blitz-finish-save"
                      label="Finish & Save"
                      tone="custom"
                      fillColor={ARCADE.glassActive}
                      lipColor={ARCADE.lip}
                      inkColor={ARCADE.ink}
                      disabled={solvedCount < MIN_BLITZ_SOLVED_FOR_REWARD}
                      leftIcon={<Check size={16} color={ARCADE.mintText} strokeWidth={2.5} />}
                      onPress={finishRun}
                    />
                    <BrioPressable
                      testID="brio-blitz-discard"
                      accessibilityLabel="Discard Run"
                      onPress={handleExitToLobby}
                      style={[
                        styles.discardBtn,
                        {
                          backgroundColor: ARCADE.dangerSoft,
                          borderColor: ARCADE.dangerBorder,
                        },
                      ]}>
                      <Text
                        style={[
                          styles.discardBtnText,
                          { color: ARCADE.dangerText, fontFamily: BrioFonts.display },
                        ]}>
                        Discard Run
                      </Text>
                    </BrioPressable>
                  </View>
                </View>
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
  headerTitleCol: {
    gap: 5,
  },
  arenaEyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    backgroundColor: ARCADE.glass,
    borderWidth: 1,
    borderColor: ARCADE.tealBorder,
  },
  arenaEyebrowText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  heading: {
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.6,
    textShadowColor: 'rgba(6, 10, 28, 0.72)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },

  // 3 Sculpted 3D Game Cartridges
  cartridgeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  cartridgeSlot: {
    flex: 1,
  },
  cartridgeCard: {
    width: '100%',
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingTop: 10,
    paddingBottom: 11,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 7,
  },
  cartridgeNotch: {
    width: 34,
    height: 3.5,
    borderRadius: 99,
    marginBottom: 2,
  },
  cartridgeIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cartridgeTitle: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: -0.2,
    textAlign: 'center',
  },
  cartridgeRule: {
    fontSize: 10.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  cartridgeBadge: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 9,
    borderWidth: 1,
    marginTop: 2,
  },
  cartridgeBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },

  // Active Mode Telemetry Card
  telemetryCard: {
    backgroundColor: ARCADE.glass,
    borderRadius: 20,
    borderWidth: 1,
    borderBottomWidth: 3,
    borderBottomColor: ARCADE.lip,
    padding: 15,
    gap: 12,
    boxShadow: '0 10px 24px rgba(4, 7, 22, 0.36)',
  },
  telemetryHeaderRow: {
    gap: 4,
  },
  telemetryModeTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  telemetrySummary: {
    fontSize: 13,
    fontWeight: '400',
    lineHeight: 18,
  },
  telemetryStatsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  telemetryStatPill: {
    flex: 1,
    backgroundColor: 'rgba(10, 15, 38, 0.72)',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: ARCADE.rim,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 3,
  },
  telemetryStatLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  telemetryStatValue: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },

  // 5-Discipline Realm Art Strip
  realmsCard: {
    backgroundColor: ARCADE.glass,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: ARCADE.rim,
    borderBottomWidth: 3,
    borderBottomColor: ARCADE.lip,
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 12,
    boxShadow: '0 10px 24px rgba(4, 7, 22, 0.34)',
  },
  realmsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  realmsHeading: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  realmsCount: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  realmsStrip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 6,
  },
  realmMedallionCol: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  realmArtRing: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    padding: 2,
    backgroundColor: 'rgba(10, 16, 40, 0.85)',
    overflow: 'hidden',
  },
  realmArtImg: {
    width: '100%',
    height: '100%',
    borderRadius: 22,
  },
  realmShortLabel: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },

  // Live Play Stage (Modal)
  playRoot: {
    flex: 1,
    paddingHorizontal: 16,
  },
  hudGlassCard: {
    backgroundColor: ARCADE.glassStrong,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: ARCADE.rim,
    borderBottomWidth: 3,
    borderBottomColor: ARCADE.lip,
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 11,
    gap: 10,
    boxShadow: '0 10px 24px rgba(4, 7, 22, 0.42)',
  },
  hudTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  hudIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: 'rgba(10, 16, 40, 0.78)',
    borderWidth: 1,
    borderColor: ARCADE.rim,
    borderBottomWidth: 3,
    borderBottomColor: ARCADE.lip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 10,
    minHeight: 36,
    borderRadius: 12,
    borderWidth: 1,
    minWidth: 68,
  },
  timerText: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  untimedText: {
    fontSize: 12,
    fontWeight: '700',
  },
  comboPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 9,
    minHeight: 36,
    borderRadius: 12,
    borderWidth: 1,
  },
  comboText: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  scoreGemPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 9,
    minHeight: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(10, 16, 40, 0.78)',
    borderWidth: 1,
    borderColor: ARCADE.rim,
  },
  liveScoreValue: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  stageBody: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
  },
  channelHeader: {
    alignItems: 'center',
    gap: 8,
  },
  channelTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 5,
    paddingRight: 12,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  channelMiniArt: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  channelLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  channelCue: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.25,
    textShadowColor: 'rgba(6, 10, 28, 0.72)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 6,
  },
  popupLayer: {
    position: 'absolute',
    top: 10,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 30,
  },
  popupBadge: {
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: 99,
    backgroundColor: 'rgba(10, 16, 40, 0.88)',
    borderWidth: 1,
    borderColor: ARCADE.rimBright,
  },
  popupText: {
    fontSize: 15.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stageArena: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 50,
    paddingHorizontal: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseCard: {
    width: '100%',
    maxWidth: 348,
    backgroundColor: ARCADE.glassStrong,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: ARCADE.rimBright,
    borderBottomWidth: 4,
    borderBottomColor: ARCADE.lip,
    padding: 22,
    alignItems: 'center',
    gap: 12,
    boxShadow: '0 16px 40px rgba(3, 6, 18, 0.65)',
  },
  pauseBadge: {
    width: 52,
    height: 52,
    borderRadius: 18,
    backgroundColor: ARCADE.tealSoft,
    borderWidth: 1,
    borderColor: ARCADE.tealBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseTitle: {
    fontSize: 23,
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
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderBottomWidth: 3,
    borderBottomColor: ARCADE.dangerLip,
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
    fontWeight: '700',
    letterSpacing: 0.2,
  },

  // 3x3 Grid (Pattern Grid & Visual Oddity) — Sculpted 3D Crystal Tiles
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
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  litTileCore: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
  },

  // Prompt + 2x2 Grid (Ink Match & Mental Math)
  promptGlassCard: {
    width: '100%',
    minHeight: 116,
    padding: 26,
    borderRadius: 22,
    backgroundColor: ARCADE.glassStrong,
    borderWidth: 1.5,
    borderColor: ARCADE.rimBright,
    borderBottomWidth: 4,
    borderBottomColor: ARCADE.lip,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 12px 28px rgba(4, 7, 22, 0.44)',
  },
  stroopWord: {
    fontSize: 42,
    fontWeight: '800',
    letterSpacing: 1.8,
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
    height: 70,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    boxShadow: '0 8px 18px rgba(4, 7, 22, 0.36)',
  },
  stroopSwatch: {
    width: 13,
    height: 13,
    borderRadius: 7,
  },
  stroopBtnLabel: {
    fontSize: 15.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  mathExpression: {
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  mathOptionText: {
    fontSize: 25,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },

  // Reaction Target
  reflexStageWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 232,
    height: 232,
  },
  reflexPulseRing: {
    position: 'absolute',
    width: 184,
    height: 184,
    borderRadius: 92,
    borderWidth: 2,
  },
  reflexButton: {
    width: 184,
    height: 184,
    borderRadius: 92,
    borderWidth: 2,
    borderBottomWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reflexMainText: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: 0.2,
    fontVariant: ['tabular-nums'],
  },

  // Zen Practice Finish Pill
  zenFinishWrap: {
    alignItems: 'center',
    paddingTop: 8,
  },
  zenFinishPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: ARCADE.glassStrong,
    borderWidth: 1,
    borderColor: ARCADE.mintBorder,
    borderBottomWidth: 3,
    borderBottomColor: ARCADE.lip,
  },
  zenFinishText: {
    fontSize: 13.5,
    fontWeight: '700',
  },

  // Summary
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
    gap: 12,
  },
  summaryBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  summaryModeChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
  },
  summaryModeText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1,
  },
  newBestPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
  },
  newBestText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  milestoneFrame: {
    width: 96,
    height: 96,
    borderRadius: 24,
    borderWidth: 2,
    overflow: 'hidden',
    boxShadow: '0 12px 28px rgba(4, 7, 22, 0.5)',
  },
  milestoneImg: {
    width: '100%',
    height: '100%',
  },
  summaryScoreBlock: {
    alignItems: 'center',
    gap: 3,
  },
  summaryBigScore: {
    fontSize: 52,
    fontWeight: '800',
    letterSpacing: -1.5,
    textShadowColor: 'rgba(6, 10, 28, 0.72)',
    textShadowOffset: { width: 0, height: 3 },
    textShadowRadius: 10,
  },
  summaryPointsLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 1.8,
  },
  summaryStatsRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
  },
  summaryStatTile: {
    flex: 1,
    backgroundColor: ARCADE.glass,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: ARCADE.rim,
    borderBottomWidth: 3,
    borderBottomColor: ARCADE.lip,
    padding: 14,
    alignItems: 'center',
    gap: 4,
  },
  summaryStatNum: {
    fontSize: 21,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  summaryStatCap: {
    fontSize: 12,
    fontWeight: '600',
  },
  rewardStatusCard: {
    width: '100%',
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 14,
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
    fontWeight: '700',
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
    borderRadius: 10,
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
