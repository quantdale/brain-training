/**
 * Deterministic generation for the Spatial Grid Navigator game.
 *
 * A session's seed is recorded with its result, so the full session is
 * reproducible from `(RNG_ALGORITHM_VERSION, gameVersion, generatorVersion,
 * seed, difficulty)` per the SDK generator rule. Each round produces:
 *   1. A start cell + facing direction.
 *   2. A command sequence (forward/back/left/right).
 *   3. The correct final cell (result of simulating the commands).
 *   4. An option set: the correct final cell + plausible distractors.
 *
 * Invariants:
 *   - The marker never leaves the grid for the entire command sequence. We
 *     guarantee this analytically: the command walk is computed from a
 *     hypothetical origin (0,0); its bounding box of offsets tells us exactly
 *     which start cells keep every visited position in bounds. We pick the
 *     start cell inside that safe rectangle, so all positions — including the
 *     final cell — are in bounds. If a generated command sequence's bounding
 *     box does not fit the grid, we regenerate the command sequence
 *     deterministically (bounded attempts), falling back to a no-move
 *     (turn-only) sequence which is always in bounds.
 *   - The correct option equals simulate(start, startDir, commands).
 *   - Options are distinct, in-bounds, and exactly one equals finalCell.
 *   - commandCount is within [minCommandCount, maxCommandCount].
 */
import { createRng } from '@/sdk';
import type { Rng } from '@/sdk';

import { cellsEqual } from './types';
import type { Cell, Command, CommandType, Dir, GeneratedRound, SpatialGridNavDifficultyParams } from './types';

/** Upper bound on command-sequence regeneration attempts before the fallback. */
export const MAX_GENERATE_ATTEMPTS = 12;

/** Maximum number of answer options across difficulties (distractor cap). */
export const CANDIDATE_COUNT = 4;

/** Direction in clockwise order (4-way cardinal and 8-way with 45° diagonals). */
const DIR_ORDER_4: readonly Dir[] = ['N', 'E', 'S', 'W'];
const DIR_ORDER_8: readonly Dir[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** Clockwise direction order for the active compass count (4 or 8). */
export function directionsOrder(directions: 4 | 8 = 4): readonly Dir[] {
  return directions === 8 ? DIR_ORDER_8 : DIR_ORDER_4;
}

/** Row/col delta for one step "forward" in a given direction. */
export function dirDelta(dir: Dir): { dr: number; dc: number } {
  switch (dir) {
    case 'N':
      return { dr: -1, dc: 0 };
    case 'NE':
      return { dr: -1, dc: 1 };
    case 'E':
      return { dr: 0, dc: 1 };
    case 'SE':
      return { dr: 1, dc: 1 };
    case 'S':
      return { dr: 1, dc: 0 };
    case 'SW':
      return { dr: 1, dc: -1 };
    case 'W':
      return { dr: 0, dc: -1 };
    case 'NW':
      return { dr: -1, dc: -1 };
  }
}

/** Rotate a direction left (CCW) or right (CW) by one step (90° in 4-way, 45° in 8-way). */
export function rotateDir(dir: Dir, turn: 'left' | 'right', directions: 4 | 8 = 4): Dir {
  const order = directionsOrder(directions);
  const n = order.length;
  const idx = order.indexOf(dir);
  const delta = turn === 'right' ? 1 : -1;
  return order[(((idx + delta) % n) + n) % n];
}

/** True when a cell is within the grid. */
export function inBounds(cell: Cell, side: number): boolean {
  return cell.row >= 0 && cell.row < side && cell.col >= 0 && cell.col < side;
}

/** Simulate a command sequence from a start cell/direction, recording every visited cell. */
export function simulate(
  start: Cell,
  startDir: Dir,
  commands: readonly Command[],
  side: number,
  directions: 4 | 8 = 4,
): { finalCell: Cell; turnCount: number; path: Cell[] } {
  let row = start.row;
  let col = start.col;
  let dir = startDir;
  let turnCount = 0;
  const path: Cell[] = [{ row, col }];
  for (const command of commands) {
    if (command.type === 'left' || command.type === 'right') {
      dir = rotateDir(dir, command.type, directions);
      turnCount += 1;
    } else {
      const sign = command.type === 'forward' ? 1 : -1;
      const count = command.steps ?? 1;
      const { dr, dc } = dirDelta(dir);
      for (let s = 0; s < count; s += 1) {
        row += dr * sign;
        col += dc * sign;
        path.push({ row, col });
      }
    }
  }
  void side; // bounding-box guarantee is enforced at generation time
  return { finalCell: { row, col }, turnCount, path };
}

/** Build a command sequence deterministically from an RNG. */
function buildCommandSequence(
  rng: Rng,
  commandCount: number,
  allowBack: boolean,
  turnFraction: number,
  moveMax: number,
): Command[] {
  const turnTarget = Math.max(
    0,
    Math.min(commandCount, Math.round(turnFraction * commandCount)),
  );
  const slots = Array.from({ length: commandCount }, (_, i) => i);
  const turnSlots = new Set(rng.shuffle(slots).slice(0, turnTarget));
  const commands: Command[] = [];
  for (let i = 0; i < commandCount; i += 1) {
    if (turnSlots.has(i)) {
      commands.push({ type: rng.next() < 0.5 ? 'left' : 'right' });
    } else {
      const moveType: 'forward' | 'back' = allowBack && rng.next() < 0.5 ? 'back' : 'forward';
      if (moveMax > 1) {
        const steps = rng.nextIntRange(1, moveMax + 1);
        commands.push(steps > 1 ? { type: moveType, steps } : { type: moveType });
      } else {
        commands.push({ type: moveType });
      }
    }
  }
  return commands;
}

/** Compute the offset bounding box of a command walk from origin (0,0). */
function computeWalk(
  startDir: Dir,
  commands: readonly Command[],
  directions: 4 | 8,
): {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
  finalRow: number;
  finalCol: number;
  turnCount: number;
} {
  let row = 0;
  let col = 0;
  let dir = startDir;
  let minRow = 0;
  let maxRow = 0;
  let minCol = 0;
  let maxCol = 0;
  let turnCount = 0;
  for (const command of commands) {
    if (command.type === 'left' || command.type === 'right') {
      dir = rotateDir(dir, command.type, directions);
      turnCount += 1;
    } else {
      const sign = command.type === 'forward' ? 1 : -1;
      const count = command.steps ?? 1;
      const { dr, dc } = dirDelta(dir);
      for (let s = 0; s < count; s += 1) {
        row += dr * sign;
        col += dc * sign;
        if (row < minRow) minRow = row;
        if (row > maxRow) maxRow = row;
        if (col < minCol) minCol = col;
        if (col > maxCol) maxCol = col;
      }
    }
  }
  return { minRow, maxRow, minCol, maxCol, finalRow: row, finalCol: col, turnCount };
}

/** Final cell of a (possibly modified) command list from a fixed start. */
function finalCellOf(
  start: Cell,
  startDir: Dir,
  commands: readonly Command[],
  directions: 4 | 8,
): Cell {
  return simulate(start, startDir, commands, 0, directions).finalCell;
}

/** Plausible distractors derived from small perturbations of the command list. */
function buildDistractors(
  start: Cell,
  startDir: Dir,
  commands: readonly Command[],
  correct: Cell,
  side: number,
  directions: 4 | 8,
  rng: Rng,
): Cell[] {
  const distractors: Cell[] = [];
  const seen = new Set<string>();
  const key = (c: Cell): string => `${c.row},${c.col}`;

  const tryAdd = (cell: Cell): void => {
    if (!inBounds(cell, side)) return;
    if (cellsEqual(cell, correct)) return;
    const k = key(cell);
    if (seen.has(k)) return;
    seen.add(k);
    distractors.push(cell);
  };

  // 1. Drop the last command.
  if (commands.length > 1) {
    tryAdd(finalCellOf(start, startDir, commands.slice(0, -1), directions));
  }
  // 2. Drop the first command.
  if (commands.length > 1) {
    tryAdd(finalCellOf(start, startDir, commands.slice(1), directions));
  }
  // 3. Flip the last turn (if the last command is a turn).
  if (commands.length > 0) {
    const last = commands[commands.length - 1];
    if (last.type === 'left' || last.type === 'right') {
      const flipped: CommandType = last.type === 'left' ? 'right' : 'left';
      const altered = [...commands.slice(0, -1), { type: flipped }];
      tryAdd(finalCellOf(start, startDir, altered, directions));
    }
  }

  // Fill the rest with random in-bound cells (deterministic).
  let guard = 0;
  while (distractors.length < CANDIDATE_COUNT && guard < MAX_GENERATE_ATTEMPTS * 8) {
    const cell: Cell = { row: rng.nextInt(side), col: rng.nextInt(side) };
    tryAdd(cell);
    guard += 1;
  }

  return distractors;
}

/**
 * Generate one round. Deterministic given `rng` and `roundIndex`. Guarantees
 * the marker stays in bounds for the entire command sequence.
 */
export function generateRound(
  rng: Rng,
  params: SpatialGridNavDifficultyParams,
  roundIndex: number,
): GeneratedRound {
  const side = params.gridSide;
  const directions: 4 | 8 = params.directions === 8 ? 8 : 4;
  const moveMax = Math.max(1, params.moveMax ?? 1);

  const countRng = rng.fork(`round:${roundIndex}:count`);
  const commandCount = countRng.nextIntRange(params.minCommandCount, params.maxCommandCount + 1);

  const dirRng = rng.fork(`round:${roundIndex}:dir`);
  const startDir = dirRng.pick(directionsOrder(directions));

  const turnFracRng = rng.fork(`round:${roundIndex}:turnfrac`);
  const turnFraction = 0.2 + turnFracRng.next() * 0.5;

  let chosen: {
    commands: Command[];
    start: Cell;
    finalCell: Cell;
    turnCount: number;
  } | null = null;

  for (let attempt = 0; attempt < MAX_GENERATE_ATTEMPTS; attempt += 1) {
    const cmdRng = rng.fork(`round:${roundIndex}:cmds:${attempt}`);
    const commands = buildCommandSequence(cmdRng, commandCount, params.allowBack, turnFraction, moveMax);
    const walk = computeWalk(startDir, commands, directions);
    const loRow = Math.max(0, -walk.minRow);
    const hiRow = Math.min(side - 1, side - 1 - walk.maxRow);
    const loCol = Math.max(0, -walk.minCol);
    const hiCol = Math.min(side - 1, side - 1 - walk.maxCol);
    if (hiRow >= loRow && hiCol >= loCol) {
      const startRng = rng.fork(`round:${roundIndex}:start:${attempt}`);
      const start: Cell = {
        row: startRng.nextIntRange(loRow, hiRow + 1),
        col: startRng.nextIntRange(loCol, hiCol + 1),
      };
      const finalCell: Cell = {
        row: start.row + walk.finalRow,
        col: start.col + walk.finalCol,
      };
      chosen = { commands, start, finalCell, turnCount: walk.turnCount };
      break;
    }
  }

  if (chosen === null) {
    // Fallback: a turn-only sequence never moves, so it is always in bounds.
    const commands: Command[] = Array.from({ length: commandCount }, (_, i) => ({
      type: i % 2 === 0 ? 'left' : 'right',
    }));
    const walk = computeWalk(startDir, commands, directions);
    const start: Cell = { row: 0, col: 0 };
    const finalCell: Cell = { row: start.row + walk.finalRow, col: start.col + walk.finalCol };
    chosen = { commands, start, finalCell, turnCount: walk.turnCount };
  }

  const { commands, start, finalCell, turnCount } = chosen;
  const { path } = simulate(start, startDir, commands, side, directions);

  // Place deterministic obstacles only on cells never visited by `path`.
  const visitedKeys = new Set(path.map((c) => `${c.row},${c.col}`));
  const availableForObstacles: Cell[] = [];
  for (let r = 0; r < side; r += 1) {
    for (let c = 0; c < side; c += 1) {
      if (!visitedKeys.has(`${r},${c}`)) {
        availableForObstacles.push({ row: r, col: c });
      }
    }
  }
  const obstacleCount = Math.min(
    availableForObstacles.length,
    Math.max(1, Math.min(side - 1, Math.floor(side / 2) + 1)),
  );
  const obstacles = rng
    .fork(`round:${roundIndex}:obstacles`)
    .shuffle(availableForObstacles)
    .slice(0, obstacleCount);

  const distractors = buildDistractors(
    start,
    startDir,
    commands,
    finalCell,
    side,
    directions,
    rng.fork(`round:${roundIndex}:distractors`),
  );
  const chosenDistractors = distractors.slice(0, Math.max(0, params.options - 1));

  const options: Cell[] = [finalCell, ...chosenDistractors];
  const shuffled = rng.fork(`round:${roundIndex}:options`).shuffle(options);
  const correctIndex = shuffled.findIndex((c) => cellsEqual(c, finalCell));

  return {
    start,
    startDir,
    commands,
    finalCell,
    options: shuffled,
    correctIndex,
    commandCount: commands.length,
    turnCount,
    path,
    obstacles,
    directions,
  };
}

/**
 * Generate a full deterministic session plan. The reducer stores this plan so
 * QA force paths and normalization can count hard rounds accurately.
 */
export function generateSession(
  seed: string,
  params: SpatialGridNavDifficultyParams,
): GeneratedRound[] {
  const rng = createRng(seed);
  const rounds: GeneratedRound[] = [];
  for (let i = 0; i < params.rounds; i += 1) {
    rounds.push(generateRound(rng, params, i));
  }
  return rounds;
}

/**
 * Validate a generated round. Returns a list of violation messages (empty =
 * valid). Checks: finalCell equals simulate(start, startDir, commands);
 * options distinct & in-bounds; exactly one correct; correct equals finalCell;
 * turnCount matches.
 */
export function validateRound(round: GeneratedRound, side: number): string[] {
  const problems: string[] = [];
  const sim = simulate(round.start, round.startDir, round.commands, side, round.directions ?? 4);
  if (!cellsEqual(sim.finalCell, round.finalCell)) {
    problems.push(`finalCell ${JSON.stringify(round.finalCell)} != simulate ${JSON.stringify(sim.finalCell)}`);
  }
  if (sim.turnCount !== round.turnCount) {
    problems.push(`turnCount ${round.turnCount} != simulate ${sim.turnCount}`);
  }
  const correctCount = round.options.filter((o) => cellsEqual(o, round.finalCell)).length;
  if (correctCount !== 1) {
    problems.push(`expected exactly one correct option, found ${correctCount}`);
  }
  const seen = new Set<string>();
  for (let i = 0; i < round.options.length; i += 1) {
    const o = round.options[i];
    if (!inBounds(o, side)) {
      problems.push(`option ${i} out of bounds: ${JSON.stringify(o)}`);
    }
    const k = `${o.row},${o.col}`;
    if (seen.has(k)) {
      problems.push(`option ${i} duplicates an earlier option`);
    }
    seen.add(k);
  }
  if (round.correctIndex < 0 || round.correctIndex >= round.options.length) {
    problems.push(`correctIndex ${round.correctIndex} out of range`);
  } else if (!cellsEqual(round.options[round.correctIndex], round.finalCell)) {
    problems.push(`correctIndex does not point at finalCell`);
  }
  const pathKeys = new Set(round.path.map((c) => `${c.row},${c.col}`));
  for (let i = 0; i < round.obstacles.length; i += 1) {
    const obs = round.obstacles[i];
    if (!inBounds(obs, side)) {
      problems.push(`obstacle ${i} out of bounds: ${JSON.stringify(obs)}`);
    }
    if (pathKeys.has(`${obs.row},${obs.col}`)) {
      problems.push(`obstacle ${i} collides with executed path: ${JSON.stringify(obs)}`);
    }
  }
  return problems;
}
