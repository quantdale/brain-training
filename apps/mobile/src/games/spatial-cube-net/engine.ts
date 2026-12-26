/**
 * Origami Box (`spatial-cube-net`) — deterministic 3D Cube-Net Mental Folding engine.
 *
 * Implements all 11 mathematically valid cube hexomino nets with exact 3D
 * orthonormal basis BFS folding (`foldCubeNet`), deterministic 90° rotations
 * and horizontal mirror transforms, a 7-level 2-up/1-down adaptive staircase
 * backed by `@/sdk/adaptive`, and a pure session reducer.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'spatial-cube-net';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type FaceChoice = 'A' | 'B' | 'C' | 'D' | 'E';
export const FACE_CHOICES: readonly FaceChoice[] = ['A', 'B', 'C', 'D', 'E'] as const;

export type NetRotation = 0 | 90 | 180 | 270;
export const ALL_ROTATIONS: readonly NetRotation[] = [0, 90, 180, 270] as const;

export type NetComplexity = 'simple' | 'medium' | 'complex';

export interface NetCoord {
  readonly col: number;
  readonly row: number;
}

export type Vec3 = readonly [number, number, number];

export interface FaceBasis3D {
  readonly normal: Vec3;
  readonly right: Vec3;
  readonly down: Vec3;
}

export interface FoldedFaceInfo {
  readonly index: number;
  readonly col: number;
  readonly row: number;
  readonly basis: FaceBasis3D;
  /** Index in `cells` of the unique face whose normal equals `-basis.normal`. */
  readonly oppositeIndex: number;
  /** Shortest graph hop count across net edges from this face to its opposite face. */
  readonly foldDistanceToOpposite: number;
}

export interface FoldedCubeNet {
  readonly faces: readonly FoldedFaceInfo[];
  /** Edge pairs `[a, b]` (with `a < b`) between orthogonally adjacent net faces. */
  readonly hingeEdges: readonly (readonly [number, number])[];
}

export interface CubeNetTemplate {
  readonly id: string;
  readonly family: '1-4-1' | '2-3-1' | '2-2-2' | '3-3';
  readonly complexity: NetComplexity;
  readonly cells: readonly NetCoord[];
}

/**
 * All 11 mathematically valid non-congruent cube hexomino nets:
 *  - 6 Simple (1-4-1 spine-with-wings) nets
 *  - 3 Medium (2-3-1 stepped) nets
 *  - 2 Complex (2-2-2 staircase & 3-3 offset) nets
 */
export const CUBE_NET_TEMPLATES: readonly CubeNetTemplate[] = Object.freeze([
  // --- Simple: 6 × 1-4-1 nets ---
  {
    id: 'net-141-cross',
    family: '1-4-1',
    complexity: 'simple',
    cells: [
      { col: 1, row: 0 },
      { col: 0, row: 1 },
      { col: 1, row: 1 },
      { col: 2, row: 1 },
      { col: 1, row: 2 },
      { col: 1, row: 3 },
    ],
  },
  {
    id: 'net-141-t',
    family: '1-4-1',
    complexity: 'simple',
    cells: [
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 2, row: 0 },
      { col: 1, row: 1 },
      { col: 1, row: 2 },
      { col: 1, row: 3 },
    ],
  },
  {
    id: 'net-141-step-1',
    family: '1-4-1',
    complexity: 'simple',
    cells: [
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 1, row: 1 },
      { col: 2, row: 1 },
      { col: 1, row: 2 },
      { col: 1, row: 3 },
    ],
  },
  {
    id: 'net-141-step-2',
    family: '1-4-1',
    complexity: 'simple',
    cells: [
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 1, row: 1 },
      { col: 1, row: 2 },
      { col: 2, row: 2 },
      { col: 1, row: 3 },
    ],
  },
  {
    id: 'net-141-opposite',
    family: '1-4-1',
    complexity: 'simple',
    cells: [
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 1, row: 1 },
      { col: 1, row: 2 },
      { col: 1, row: 3 },
      { col: 2, row: 3 },
    ],
  },
  {
    id: 'net-141-mid-stagger',
    family: '1-4-1',
    complexity: 'simple',
    cells: [
      { col: 1, row: 0 },
      { col: 0, row: 1 },
      { col: 1, row: 1 },
      { col: 1, row: 2 },
      { col: 2, row: 2 },
      { col: 1, row: 3 },
    ],
  },

  // --- Medium: 3 × 2-3-1 nets ---
  {
    id: 'net-231-near',
    family: '2-3-1',
    complexity: 'medium',
    cells: [
      { col: 0, row: 0 },
      { col: 0, row: 1 },
      { col: 1, row: 1 },
      { col: 2, row: 1 },
      { col: 1, row: 2 },
      { col: 1, row: 3 },
    ],
  },
  {
    id: 'net-231-mid',
    family: '2-3-1',
    complexity: 'medium',
    cells: [
      { col: 0, row: 0 },
      { col: 0, row: 1 },
      { col: 1, row: 1 },
      { col: 1, row: 2 },
      { col: 2, row: 2 },
      { col: 1, row: 3 },
    ],
  },
  {
    id: 'net-231-far',
    family: '2-3-1',
    complexity: 'medium',
    cells: [
      { col: 0, row: 0 },
      { col: 0, row: 1 },
      { col: 1, row: 1 },
      { col: 1, row: 2 },
      { col: 1, row: 3 },
      { col: 2, row: 3 },
    ],
  },

  // --- Complex: 2-2-2 staircase & 3-3 offset nets ---
  {
    id: 'net-222-stair',
    family: '2-2-2',
    complexity: 'complex',
    cells: [
      { col: 0, row: 0 },
      { col: 0, row: 1 },
      { col: 1, row: 1 },
      { col: 1, row: 2 },
      { col: 2, row: 2 },
      { col: 2, row: 3 },
    ],
  },
  {
    id: 'net-33-offset',
    family: '3-3',
    complexity: 'complex',
    cells: [
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 2, row: 0 },
      { col: 2, row: 1 },
      { col: 3, row: 1 },
      { col: 4, row: 1 },
    ],
  },
]);

const TEMPLATE_BY_ID: ReadonlyMap<string, CubeNetTemplate> = new Map(
  CUBE_NET_TEMPLATES.map((tpl) => [tpl.id, tpl]),
);

const SIMPLE_IDS: readonly string[] = CUBE_NET_TEMPLATES.filter(
  (t) => t.complexity === 'simple',
).map((t) => t.id);

const MEDIUM_IDS: readonly string[] = CUBE_NET_TEMPLATES.filter(
  (t) => t.complexity === 'medium',
).map((t) => t.id);

const COMPLEX_IDS: readonly string[] = CUBE_NET_TEMPLATES.filter(
  (t) => t.complexity === 'complex',
).map((t) => t.id);

const ALL_TEMPLATE_IDS: readonly string[] = CUBE_NET_TEMPLATES.map((t) => t.id);

const HARDEST_TEMPLATE_IDS: readonly string[] = [
  'net-222-stair',
  'net-33-offset',
  'net-231-mid',
  'net-231-far',
];

function negateVec3(v: Vec3): Vec3 {
  return [v[0] === 0 ? 0 : -v[0], v[1] === 0 ? 0 : -v[1], v[2] === 0 ? 0 : -v[2]];
}

function vec3Key(v: Vec3): string {
  return `${v[0]},${v[1]},${v[2]}`;
}

function coordKey(col: number, row: number): string {
  return `${col},${row}`;
}

const REQUIRED_UNIT_NORMALS: readonly string[] = [
  '1,0,0',
  '-1,0,0',
  '0,1,0',
  '0,-1,0',
  '0,0,1',
  '0,0,-1',
];

/**
 * Exact 3D orientation folding math for any 6-cell cube net.
 *
 * Starting from cell 0 with orthonormal basis
 * `{ normal: [0, 0, 1], right: [1, 0, 0], down: [0, 1, 0] }`,
 * BFS folds across every orthogonal edge adjacency:
 *  - East  `(+1, 0)`: `newNormal =  right`,  `newRight = -normal`, `newDown =  down`
 *  - West  `(-1, 0)`: `newNormal = -right`,  `newRight =  normal`, `newDown =  down`
 *  - South `(0, +1)`: `newNormal =  down`,   `newRight =  right`,  `newDown = -normal`
 *  - North `(0, -1)`: `newNormal = -down`,   `newRight =  right`,  `newDown =  normal`
 *
 * Asserts that all 6 cells are connected and cover all 6 distinct unit cube
 * normals `(±1,0,0), (0,±1,0), (0,0,±1)` exactly once, guaranteeing a valid
 * closed cube net and a unique opposite face for every face.
 */
export function foldCubeNet(cells: readonly NetCoord[]): FoldedCubeNet {
  if (cells.length !== 6) {
    throw new Error(`Invalid cube net: expected 6 cells, received ${cells.length}`);
  }

  const indexByCoord = new Map<string, number>();
  for (let i = 0; i < cells.length; i += 1) {
    const key = coordKey(cells[i].col, cells[i].row);
    if (indexByCoord.has(key)) {
      throw new Error(`Invalid cube net: duplicate cell coordinate (${key})`);
    }
    indexByCoord.set(key, i);
  }

  // Build orthogonal adjacency graph and unique hinge edge list.
  const adjacency: number[][] = Array.from({ length: 6 }, () => []);
  const hingeEdges: [number, number][] = [];
  const deltas: readonly (readonly [number, number])[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (let i = 0; i < 6; i += 1) {
    const { col, row } = cells[i];
    for (const [dc, dr] of deltas) {
      const neighbor = indexByCoord.get(coordKey(col + dc, row + dr));
      if (neighbor !== undefined) {
        adjacency[i].push(neighbor);
        if (i < neighbor) {
          hingeEdges.push([i, neighbor]);
        }
      }
    }
  }

  // BFS from cell 0 to propagate exact 3D basis frames across every fold hinge.
  const bases: (FaceBasis3D | null)[] = Array.from({ length: 6 }, () => null);
  bases[0] = {
    normal: [0, 0, 1],
    right: [1, 0, 0],
    down: [0, 1, 0],
  };

  const queue: number[] = [0];
  let head = 0;
  while (head < queue.length) {
    const curr = queue[head];
    head += 1;
    const currBasis = bases[curr]!;
    const currCell = cells[curr];

    for (const next of adjacency[curr]) {
      const nextCell = cells[next];
      const dc = nextCell.col - currCell.col;
      const dr = nextCell.row - currCell.row;

      let stepped: FaceBasis3D;
      if (dc === 1 && dr === 0) {
        // Step East (+1, 0)
        stepped = {
          normal: currBasis.right,
          right: negateVec3(currBasis.normal),
          down: currBasis.down,
        };
      } else if (dc === -1 && dr === 0) {
        // Step West (-1, 0)
        stepped = {
          normal: negateVec3(currBasis.right),
          right: currBasis.normal,
          down: currBasis.down,
        };
      } else if (dc === 0 && dr === 1) {
        // Step South (0, +1)
        stepped = {
          normal: currBasis.down,
          right: currBasis.right,
          down: negateVec3(currBasis.normal),
        };
      } else if (dc === 0 && dr === -1) {
        // Step North (0, -1)
        stepped = {
          normal: negateVec3(currBasis.down),
          right: currBasis.right,
          down: currBasis.normal,
        };
      } else {
        throw new Error(`Invalid adjacency delta (${dc}, ${dr})`);
      }

      if (bases[next] === null) {
        bases[next] = stepped;
        queue.push(next);
      } else if (vec3Key(bases[next]!.normal) !== vec3Key(stepped.normal)) {
        throw new Error(`Inconsistent cube fold at cell ${next}`);
      }
    }
  }

  if (queue.length !== 6) {
    throw new Error(`Invalid cube net: disconnected cells (visited ${queue.length}/6)`);
  }

  // Assert all 6 unit cube normals are covered exactly once.
  const indexByNormal = new Map<string, number>();
  for (let i = 0; i < 6; i += 1) {
    const key = vec3Key(bases[i]!.normal);
    if (indexByNormal.has(key)) {
      throw new Error(`Invalid cube net: overlapping cube face normal (${key})`);
    }
    indexByNormal.set(key, i);
  }

  for (const required of REQUIRED_UNIT_NORMALS) {
    if (!indexByNormal.has(required)) {
      throw new Error(`Invalid cube net: missing cube face normal (${required})`);
    }
  }

  // Compute all-pairs shortest fold distance over net edges via BFS per face.
  const shortestHops = (from: number, to: number): number => {
    const dist = new Int8Array(6).fill(-1);
    dist[from] = 0;
    const q: number[] = [from];
    let qHead = 0;
    while (qHead < q.length) {
      const node = q[qHead];
      qHead += 1;
      if (node === to) return dist[node];
      for (const nb of adjacency[node]) {
        if (dist[nb] === -1) {
          dist[nb] = dist[node] + 1;
          q.push(nb);
        }
      }
    }
    return -1;
  };

  const faces: FoldedFaceInfo[] = [];
  for (let i = 0; i < 6; i += 1) {
    const basis = bases[i]!;
    const oppositeNormalKey = vec3Key(negateVec3(basis.normal));
    const oppositeIndex = indexByNormal.get(oppositeNormalKey);
    if (oppositeIndex === undefined) {
      throw new Error(`Invalid cube net: missing opposite normal for cell ${i}`);
    }
    faces.push({
      index: i,
      col: cells[i].col,
      row: cells[i].row,
      basis,
      oppositeIndex,
      foldDistanceToOpposite: shortestHops(i, oppositeIndex),
    });
  }

  return { faces, hingeEdges };
}

/**
 * Rotate (`0 | 90 | 180 | 270` deg clockwise) and optionally horizontally mirror
 * a cube net, normalizing coordinates so `minCol === 0`, `minRow === 0`, and
 * sorting cells in reading order (row ascending, col ascending).
 */
export function transformNetCells(
  cells: readonly NetCoord[],
  rotation: NetRotation,
  mirrored: boolean,
): readonly NetCoord[] {
  const transformed = cells.map(({ col, row }) => {
    const mc = mirrored ? -col : col;
    const mr = row;
    switch (rotation) {
      case 0:
        return { col: mc, row: mr };
      case 90:
        return { col: -mr, row: mc };
      case 180:
        return { col: -mc, row: -mr };
      case 270:
        return { col: mr, row: -mc };
    }
  });

  let minCol = Infinity;
  let minRow = Infinity;
  for (const c of transformed) {
    if (c.col < minCol) minCol = c.col;
    if (c.row < minRow) minRow = c.row;
  }

  return transformed
    .map(({ col, row }) => ({ col: col - minCol, row: row - minRow }))
    .sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));
}

export interface NetFaceSlot {
  readonly index: number;
  readonly col: number;
  readonly row: number;
  readonly isTarget: boolean;
  readonly label: FaceChoice | null;
  readonly oppositeIndex: number;
  readonly foldDistanceToOpposite: number;
}

export interface CubeNetRound {
  readonly index: number;
  readonly templateId: string;
  readonly complexity: NetComplexity;
  readonly rotation: NetRotation;
  readonly mirrored: boolean;
  readonly cols: number;
  readonly rows: number;
  readonly faces: readonly NetFaceSlot[];
  readonly hingeEdges: readonly (readonly [number, number])[];
  readonly targetIndex: number;
  readonly oppositeIndex: number;
  readonly expectedChoice: FaceChoice;
  readonly foldDistance: number;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly templateIds: readonly string[];
  readonly rotations: readonly NetRotation[];
  readonly allowMirror: boolean;
  readonly challengeRating: number;
}

export interface CubeNetAdaptiveLevelConfig {
  readonly level: number;
  readonly roundTimeMs: number;
  readonly templateIds: readonly string[];
  readonly rotations: readonly NetRotation[];
  readonly allowMirror: boolean;
  readonly challengeRating: number;
}

export const CUBE_NET_ADAPTIVE_START_LEVEL = 2;

/**
 * 7 discrete adaptive levels (0..6) stepped via 2-up/1-down (`@/sdk/adaptive`).
 */
export const CUBE_NET_ADAPTIVE_LEVELS: readonly CubeNetAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    roundTimeMs: 14000,
    templateIds: ['net-141-cross'],
    rotations: [0],
    allowMirror: false,
    challengeRating: 0.16,
  },
  {
    level: 1,
    roundTimeMs: 13000,
    templateIds: SIMPLE_IDS,
    rotations: [0],
    allowMirror: false,
    challengeRating: 0.30,
  },
  {
    level: 2,
    roundTimeMs: 12500,
    templateIds: [...SIMPLE_IDS, ...MEDIUM_IDS],
    rotations: [0, 90],
    allowMirror: false,
    challengeRating: 0.46,
  },
  {
    level: 3,
    roundTimeMs: 11500,
    templateIds: [...SIMPLE_IDS, ...MEDIUM_IDS],
    rotations: ALL_ROTATIONS,
    allowMirror: false,
    challengeRating: 0.62,
  },
  {
    level: 4,
    roundTimeMs: 11000,
    templateIds: ALL_TEMPLATE_IDS,
    rotations: ALL_ROTATIONS,
    allowMirror: false,
    challengeRating: 0.76,
  },
  {
    level: 5,
    roundTimeMs: 10000,
    templateIds: [...MEDIUM_IDS, ...COMPLEX_IDS],
    rotations: ALL_ROTATIONS,
    allowMirror: true,
    challengeRating: 0.88,
  },
  {
    level: 6,
    roundTimeMs: 9000,
    templateIds: HARDEST_TEMPLATE_IDS,
    rotations: ALL_ROTATIONS,
    allowMirror: true,
    challengeRating: 1.0,
  },
]);

export function createCubeNetStaircase(
  startLevel = CUBE_NET_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: CUBE_NET_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getCubeNetAdaptiveLevel(level: number): CubeNetAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(CUBE_NET_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return CUBE_NET_ADAPTIVE_LEVELS[clamped];
}

export function stepCubeNetAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeCubeNetAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getCubeNetAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getCubeNetAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        roundTimeMs: 14000,
        templateIds: SIMPLE_IDS,
        rotations: [0, 90],
        allowMirror: false,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        roundTimeMs: 12500,
        templateIds: [...SIMPLE_IDS, ...MEDIUM_IDS],
        rotations: ALL_ROTATIONS,
        allowMirror: false,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        roundTimeMs: 10500,
        templateIds: ALL_TEMPLATE_IDS,
        rotations: ALL_ROTATIONS,
        allowMirror: true,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        roundTimeMs: 9000,
        templateIds: [...MEDIUM_IDS, ...COMPLEX_IDS],
        rotations: ALL_ROTATIONS,
        allowMirror: true,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getCubeNetAdaptiveLevel(CUBE_NET_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        roundTimeMs: start.roundTimeMs,
        templateIds: start.templateIds,
        rotations: start.rotations,
        allowMirror: start.allowMirror,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

/**
 * Construct a single mathematically verified cube-net round from an explicit
 * template, orientation, and target cell index. Used by both procedural
 * generation and the interactive 2-step tutorial.
 */
export function buildCubeNetRound(options: {
  readonly index: number;
  readonly templateId: string;
  readonly rotation: NetRotation;
  readonly mirrored: boolean;
  readonly targetIndex: number;
  readonly timeLimitMs: number;
}): CubeNetRound {
  const template = TEMPLATE_BY_ID.get(options.templateId);
  if (!template) {
    throw new Error(`Unknown cube net template "${options.templateId}"`);
  }

  const normalizedCells = transformNetCells(template.cells, options.rotation, options.mirrored);
  const folded = foldCubeNet(normalizedCells);

  const targetIndex = ((options.targetIndex % 6) + 6) % 6;
  const targetFace = folded.faces[targetIndex];
  const oppositeIndex = targetFace.oppositeIndex;

  let labelCursor = 0;
  const faces: NetFaceSlot[] = folded.faces.map((face) => {
    const isTarget = face.index === targetIndex;
    const label: FaceChoice | null = isTarget ? null : FACE_CHOICES[labelCursor++];
    return {
      index: face.index,
      col: face.col,
      row: face.row,
      isTarget,
      label,
      oppositeIndex: face.oppositeIndex,
      foldDistanceToOpposite: face.foldDistanceToOpposite,
    };
  });

  const expectedChoice = faces[oppositeIndex]?.label;
  if (expectedChoice === null || expectedChoice === undefined) {
    throw new Error('Opposite face cannot be the star target face');
  }

  let maxCol = 0;
  let maxRow = 0;
  for (const face of faces) {
    if (face.col > maxCol) maxCol = face.col;
    if (face.row > maxRow) maxRow = face.row;
  }

  return {
    index: options.index,
    templateId: template.id,
    complexity: template.complexity,
    rotation: options.rotation,
    mirrored: options.mirrored,
    cols: maxCol + 1,
    rows: maxRow + 1,
    faces,
    hingeEdges: folded.hingeEdges,
    targetIndex,
    oppositeIndex,
    expectedChoice,
    foldDistance: targetFace.foldDistanceToOpposite,
    timeLimitMs: options.timeLimitMs,
  };
}

function generateRoundFromPool(options: {
  readonly rng: ReturnType<typeof createRng>;
  readonly roundIndex: number;
  readonly templateIds: readonly string[];
  readonly rotations: readonly NetRotation[];
  readonly allowMirror: boolean;
  readonly timeLimitMs: number;
  readonly previousRounds: readonly CubeNetRound[];
}): CubeNetRound {
  const { rng, roundIndex, templateIds, rotations, allowMirror, timeLimitMs, previousRounds } =
    options;

  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;
  const prevExpected = prev?.expectedChoice ?? null;
  const avoidPrevExpected = prevExpected !== null && prev2?.expectedChoice === prevExpected;

  // Prefer a fresh template if more than one is in the pool.
  const templatePool =
    prev !== null && templateIds.length > 1
      ? templateIds.filter((id) => id !== prev.templateId)
      : templateIds;
  const templateId = rng.pick(templatePool);
  const rotation = rng.pick(rotations);
  const mirrored = allowMirror && rng.next() < 0.5;

  const candidateTargetIndices = [0, 1, 2, 3, 4, 5];
  let chosenTargetIndex = rng.pick(candidateTargetIndices);
  let round = buildCubeNetRound({
    index: roundIndex,
    templateId,
    rotation,
    mirrored,
    targetIndex: chosenTargetIndex,
    timeLimitMs,
  });

  // Avoid 3+ identical expected letters in a row, or repeating the exact same puzzle back-to-back.
  const isBackToBackClone =
    prev !== null &&
    prev.templateId === round.templateId &&
    prev.rotation === round.rotation &&
    prev.mirrored === round.mirrored &&
    prev.targetIndex === round.targetIndex;

  if ((avoidPrevExpected && round.expectedChoice === prevExpected) || isBackToBackClone) {
    const alternatives = candidateTargetIndices.filter((idx) => {
      if (idx === chosenTargetIndex) return false;
      const candidate = buildCubeNetRound({
        index: roundIndex,
        templateId,
        rotation,
        mirrored,
        targetIndex: idx,
        timeLimitMs,
      });
      if (avoidPrevExpected && candidate.expectedChoice === prevExpected) return false;
      return true;
    });
    if (alternatives.length > 0) {
      chosenTargetIndex = rng.pick(alternatives);
      round = buildCubeNetRound({
        index: roundIndex,
        templateId,
        rotation,
        mirrored,
        targetIndex: chosenTargetIndex,
        timeLimitMs,
      });
    }
  }

  return round;
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveCubeNetRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly CubeNetRound[],
): CubeNetRound {
  const stepCfg = getCubeNetAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  return generateRoundFromPool({
    rng,
    roundIndex,
    templateIds: stepCfg.templateIds,
    rotations: stepCfg.rotations,
    allowMirror: stepCfg.allowMirror,
    timeLimitMs: stepCfg.roundTimeMs,
    previousRounds,
  });
}

/**
 * Deterministic seeded generator for a full fixed-difficulty session.
 */
export function generateCubeNetSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly CubeNetRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: CubeNetRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    // Slight pace ramp on Hard and Expert across later rounds.
    const paceScale = level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const timeLimitMs = Math.max(7000, Math.round(config.roundTimeMs * paceScale));

    const round = generateRoundFromPool({
      rng,
      roundIndex: i,
      templateIds: config.templateIds,
      rotations: config.rotations,
      allowMirror: config.allowMirror,
      timeLimitMs,
      previousRounds: rounds,
    });
    rounds.push(round);
  }

  return { config, rounds };
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenChoice: FaceChoice | null;
  readonly expectedChoice: FaceChoice;
  readonly foldDistance: number;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface OrigamiBoxStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly simpleCorrect: number;
  readonly simpleTotal: number;
  readonly mediumCorrect: number;
  readonly mediumTotal: number;
  readonly complexCorrect: number;
  readonly complexTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type OrigamiBoxPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface OrigamiBoxState {
  readonly phase: OrigamiBoxPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly CubeNetRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: OrigamiBoxStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type OrigamiBoxAction =
  | { readonly type: 'select-difficulty'; readonly level: DifficultyLevel }
  | { readonly type: 'tutorial-open' }
  | { readonly type: 'tutorial-close' }
  | {
      readonly type: 'start-session';
      readonly sessionId: string;
      readonly startedAtMs: number;
      readonly nowMs: number;
      readonly seed: string;
    }
  | { readonly type: 'answer'; readonly choice: FaceChoice; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): OrigamiBoxStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    simpleCorrect: 0,
    simpleTotal: 0,
    mediumCorrect: 0,
    mediumTotal: 0,
    complexCorrect: 0,
    complexTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
  };
}

export function meanOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
  }
  return Math.round(sum / values.length);
}

export function computePointsForCorrectRound(
  round: CubeNetRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 120;
  const speedBonus = Math.round(remainingRatio * 70);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const complexityBonus =
    round.complexity === 'complex' ? 45 : round.complexity === 'medium' ? 20 : 0;
  const transformBonus = (round.rotation !== 0 ? 10 : 0) + (round.mirrored ? 15 : 0);
  return base + speedBonus + streakBonus + complexityBonus + transformBonus;
}

export interface OrigamiBoxSummary {
  readonly accuracy: number;
  readonly meanReactionMs: number | null;
  readonly hardNetAccuracy: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: OrigamiBoxStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): OrigamiBoxSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const hardTotal = stats.mediumTotal + stats.complexTotal;
  const hardCorrect = stats.mediumCorrect + stats.complexCorrect;
  const hardNetAccuracy = hardTotal > 0 ? hardCorrect / hardTotal : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanReactionMs,
      hardNetAccuracy,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  // Spatial mental folding rewards accuracy foremost, with steady speed & streak efficiency.
  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 1400) / Math.max(2000, config.roundTimeMs - 1400));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.76 + speedScore * 0.14 + streakScore * 0.1);

  return {
    accuracy,
    meanReactionMs,
    hardNetAccuracy,
    normalizedResult,
  };
}

export function createInitialOrigamiBoxState(): OrigamiBoxState {
  const difficulty: DifficultyLevel = 'normal';
  return {
    phase: 'intro',
    difficulty,
    paused: false,
    tutorialOpen: false,
    sessionId: null,
    startedAtMs: null,
    seed: '0',
    config: difficultyConfigFor(difficulty),
    rounds: [],
    roundIndex: 0,
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createCubeNetStaircase(),
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function recordRoundOutcome(
  stats: OrigamiBoxStats,
  round: CubeNetRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): OrigamiBoxStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    simpleCorrect: stats.simpleCorrect + (round.complexity === 'simple' && correct ? 1 : 0),
    simpleTotal: stats.simpleTotal + (round.complexity === 'simple' ? 1 : 0),
    mediumCorrect: stats.mediumCorrect + (round.complexity === 'medium' && correct ? 1 : 0),
    mediumTotal: stats.mediumTotal + (round.complexity === 'medium' ? 1 : 0),
    complexCorrect: stats.complexCorrect + (round.complexity === 'complex' && correct ? 1 : 0),
    complexTotal: stats.complexTotal + (round.complexity === 'complex' ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
  };
}

function applyAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getCubeNetAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    templateIds: stepCfg.templateIds,
    rotations: stepCfg.rotations,
    allowMirror: stepCfg.allowMirror,
    challengeRating: computeCubeNetAdaptiveChallengeRating(nextStaircase.level, levelsHistory),
  };
}

export function origamiBoxReducer(
  state: OrigamiBoxState,
  action: OrigamiBoxAction,
): OrigamiBoxState {
  switch (action.type) {
    case 'select-difficulty':
      if (state.phase !== 'intro') return state;
      return {
        ...state,
        difficulty: action.level,
        config: difficultyConfigFor(action.level),
      };

    case 'tutorial-open':
      return { ...state, tutorialOpen: true };

    case 'tutorial-close':
      return { ...state, tutorialOpen: false };

    case 'start-session': {
      const isAdaptive = state.difficulty === 'adaptive';
      const baseConfig = difficultyConfigFor(state.difficulty);
      const initialStaircase = createCubeNetStaircase();
      let config: DifficultyConfig;
      let rounds: readonly CubeNetRound[];
      if (isAdaptive) {
        const startStep = getCubeNetAdaptiveLevel(initialStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          templateIds: startStep.templateIds,
          rotations: startStep.rotations,
          allowMirror: startStep.allowMirror,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveCubeNetRound(action.seed, 0, initialStaircase.level, [])];
      } else {
        const generated = generateCubeNetSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }
      const firstRound = rounds[0];
      const firstLimit = firstRound?.timeLimitMs ?? config.roundTimeMs;
      return {
        ...state,
        phase: 'playing',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        rounds,
        roundIndex: 0,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + firstLimit,
        roundRemainingMs: firstLimit,
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase: initialStaircase,
        adaptiveLevelsHistory: isAdaptive ? [initialStaircase.level] : [],
        forced: false,
        forcedNormalized: null,
        persistState: 'idle',
        persistedXp: 0,
        persistedCoins: 0,
        lastError: null,
      };
    }

    case 'tick': {
      if (state.phase !== 'playing' || state.paused) return state;
      const remaining = Math.max(0, state.roundDeadlineMs - action.nowMs);
      if (remaining === state.roundRemainingMs) return state;
      return {
        ...state,
        roundRemainingMs: remaining,
      };
    }

    case 'answer': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (action.nowMs >= state.roundDeadlineMs) {
        return state;
      }

      const reactionMs = Math.max(120, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.choice === round.expectedChoice;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepCubeNetAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(state.stats, round, isCorrect, false, reactionMs, pointsEarned),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenChoice: action.choice,
          expectedChoice: round.expectedChoice,
          foldDistance: round.foldDistance,
          pointsEarned,
          reactionMs,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepCubeNetAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: 0,
        stats: recordRoundOutcome(state.stats, round, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenChoice: null,
          expectedChoice: round.expectedChoice,
          foldDistance: round.foldDistance,
          pointsEarned: 0,
          reactionMs: null,
        },
      };
    }

    case 'advance-round': {
      if (state.phase !== 'feedback' || state.paused) return state;
      const nextIndex = state.roundIndex + 1;
      const totalPlanned = state.config.rounds;
      if (nextIndex >= totalPlanned) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
        };
      }

      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveCubeNetRound(
          state.seed,
          nextIndex,
          state.staircase.level,
          state.rounds,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
      }

      const nextRound = nextRounds[nextIndex];
      if (!nextRound) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
        };
      }

      return {
        ...state,
        phase: 'playing',
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + nextRound.timeLimitMs,
        roundRemainingMs: nextRound.timeLimitMs,
        lastFeedback: null,
      };
    }

    case 'pause': {
      if ((state.phase !== 'playing' && state.phase !== 'feedback') || state.paused) {
        return state;
      }
      const frozenRemaining =
        state.phase === 'playing'
          ? Math.max(0, state.roundDeadlineMs - action.nowMs)
          : state.roundRemainingMs;
      return {
        ...state,
        paused: true,
        roundRemainingMs: frozenRemaining,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (state.phase === 'playing' && round) {
        const elapsedBeforePause = Math.max(0, round.timeLimitMs - state.roundRemainingMs);
        return {
          ...state,
          paused: false,
          roundStartedAtMs: action.nowMs - elapsedBeforePause,
          roundDeadlineMs: action.nowMs + state.roundRemainingMs,
        };
      }
      return {
        ...state,
        paused: false,
      };
    }

    case 'force-complete': {
      const isWin = action.outcome === 'win';
      const total = state.config.rounds;
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.2));
      const syntheticStats: OrigamiBoxStats = {
        ...createEmptyStats(),
        score: isWin ? total * 190 : correct * 120,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        simpleCorrect: Math.floor(correct / 2),
        simpleTotal: Math.floor(total / 2),
        mediumCorrect: correct - Math.floor(correct / 2),
        mediumTotal: total - Math.floor(total / 2),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [2200, 2450, 2600] : [6800, 7400],
      };

      const forcedLevel = isWin ? CUBE_NET_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive' ? createCubeNetStaircase(forcedLevel) : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getCubeNetAdaptiveLevel(forcedLevel);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                templateIds: stepCfg.templateIds,
                rotations: stepCfg.rotations,
                allowMirror: stepCfg.allowMirror,
                challengeRating: stepCfg.challengeRating,
              };
            })()
          : state.config;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: forcedStaircase,
        lastFeedback: null,
        stats: syntheticStats,
        forced: true,
        forcedNormalized: isWin ? 0.96 : 0.16,
      };
    }

    case 'persist-started':
      return {
        ...state,
        persistState: 'started',
        lastError: null,
      };

    case 'persist-succeeded':
      return {
        ...state,
        persistState: 'succeeded',
        persistedXp: action.xp,
        persistedCoins: action.coins,
        lastError: null,
      };

    case 'persist-failed':
      return {
        ...state,
        persistState: 'failed',
        persistedXp: action.xp,
        persistedCoins: 0,
        lastError: action.error,
      };

    default:
      return assertExhaustive(action, `${GAME_ID}:origamiBoxReducer`);
  }
}
