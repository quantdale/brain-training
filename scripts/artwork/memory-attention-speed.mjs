/** Mechanic-led Memory, Attention and Speed cover scenes.
 * Geometry uses the common 320×200 space; type belongs to native overlays.
 * All 17 covers share one unified flat-2D geometric Atelier vocabulary.
 */
import {
  PIGMENTS, INK, PAPER, MUTE, rect, line, path, circle, group, tile, disc, symbol, grid, arrow, label,
} from './primitives.mjs';

const [MEMORY, MEMORY_LIGHT, MEMORY_DARK] = PIGMENTS.memory;
const [ATTENTION, ATTENTION_LIGHT, ATTENTION_DARK] = PIGMENTS.attention;
const [SPEED, SPEED_LIGHT, SPEED_DARK] = PIGMENTS.speed;

function cover(domain, concept, mechanic, interaction, object, distinction, svg, labels = []) {
  return { domain, concept, mechanic, interaction, object, distinction, svg, labels };
}

/** A narrow opaque under-stroke preserves mechanic cues on both themes.
 * Lowering opacity on a dark pigment would erase the motion in dark mode.
 */
function motion(d, color, width = 3, extra = '') {
  return path(d, 'none', PAPER, width + 2.5, extra) + path(d, 'none', color, width, extra);
}

function motionArrow(x1, y1, x2, y2, color, width = 3) {
  return arrow(x1, y1, x2, y2, PAPER, width + 2.5) + arrow(x1, y1, x2, y2, color, width);
}

function memory() {
  const board = grid(99, 27, 3, 3, 35, [0, 5, 6], MEMORY, 7);
  // Long dashed jumps distinguish arbitrary ordered recall from an adjacent
  // path; the native step numerals are retained at small card sizes.
  const jumps = motion('M140 47 L185 79 M185 104 L140 126', MEMORY_DARK, 3,
    'stroke-dasharray="4 6"');
  const flash = line(87, 31, 77, 25, MEMORY_LIGHT, 4)
    + line(87, 44, 74, 44, MEMORY_LIGHT, 4)
    + line(236, 85, 247, 85, MEMORY_LIGHT, 4);
  return cover('memory', 'Scattered flashing positions carry an ordered 1–2–3 recall sequence.',
    'Watch a sequence of distinct positions on a grid, then reproduce their original order.',
    'Tap the previously illuminated cells in order.', 'Scattered sequential flashes on a tile board.',
    'Arbitrary positional jumps and no repeats, rather than an adjacent path or repeat-capable Simon pads.',
    board + jumps + flash,
    [label(116.5, 44.5, '1', 24, PAPER), label(200.5, 86.5, '2', 24, PAPER), label(116.5, 128.5, '3', 24, PAPER)]);
}

function gridRecall() {
  // A simultaneous static pattern has no arrows or sequence numbers. The
  // offset ghost is the same arrangement being reconstructed from memory.
  const ghost = group(grid(177, 78, 3, 3, 24, [], MEMORY, 4), '', 'opacity=".48"')
    + [0, 2, 4, 7].map((i) => rect(177 + (i % 3) * 28, 78 + Math.floor(i / 3) * 28,
      24, 24, 'none', 4, `stroke="${MEMORY_DARK}" stroke-width="2.5" stroke-dasharray="4 3"`)).join('');
  const pattern = tile(53, 30, 129, 129, MEMORY_DARK, 16)
    + grid(63, 40, 3, 3, 33, [0, 2, 4, 7], MEMORY_LIGHT, 5);
  return cover('memory', 'A whole illuminated cell pattern is echoed as an empty remembered arrangement.',
    'Study a simultaneous set of lit cells and rebuild the same set after it hides.',
    'Select the remembered positions, with no required selection order.', 'One whole highlighted spatial pattern.',
    'Recall the set of positions, not an ordered flashing sequence.', ghost + pattern);
}

function pairRecall() {
  const cards = tile(45, 47, 82, 96, PAPER, 17)
    + tile(192, 47, 82, 96, PAPER, 17)
    + symbol('star', 86, 94, 47, MEMORY);
  const link = motion('M132 91 H185 M132 101 H185', MEMORY_DARK, 5)
    + circle(132, 96, 7, MEMORY_LIGHT) + circle(185, 96, 7, MEMORY_LIGHT);
  const recall = motion('M86 155 Q159 185 233 155 M225 151 L234 155 L228 164', MEMORY, 3);
  return cover('memory', 'A shape card is linked to its letter partner, with a recall loop beneath.',
    'Learn shape-to-letter associations, then recall the partner of a cued shape; pairings change between rounds.',
    'Tap the remembered partner letter.', 'A shape and its distinct letter partner.',
    'Association recall, not a facedown card-pair search.', cards + link + recall,
    [label(233, 95, 'K', 46, MEMORY_DARK)]);
}

function patternTapBack() {
  const pathCells = [[64, 103], [106, 103], [148, 61], [190, 61], [232, 103]];
  const route = motion('M82 121 H124 L166 79 H208 L250 121', MEMORY_DARK, 13);
  const pads = pathCells.map(([x, y], index) => tile(x, y, 36, 36,
    index === pathCells.length - 1 ? MEMORY : MEMORY_LIGHT, 8)).join('');
  const endpoint = circle(250, 121, 24, 'none', `stroke="${MEMORY}" stroke-width="3"`)
    + circle(250, 121, 30, 'none', `stroke="${MEMORY_LIGHT}" stroke-width="2"`);
  const context = group(rect(55, 48, 224, 107, 'none', 15,
    `stroke="${MEMORY_DARK}" stroke-width="2" stroke-dasharray="3 8"`), '', 'opacity=".25"');
  return cover('memory', 'A connected trail of neighboring tactile tiles ends at a tap ripple.',
    'Watch a nonrepeating path of cells flash, with each step next to the previous cell, then repeat it.',
    'Tap the adjacent route in the original order.', 'A continuous stepping-stone path.',
    'Neighbor-to-neighbor path recall, unlike the arbitrary jumps of Memory.', context + route + pads + endpoint);
}

function cueKeeper() {
  // A pinned pocket represents the retained watchlist. The live symbol is
  // free of a second card/relocation arrow, keeping this distinct from Tracker.
  const pocket = tile(34, 39, 74, 111, PAPER, 15)
    + rect(41, 46, 60, 97, 'none', 9,
      `stroke="${MEMORY_LIGHT}" stroke-width="2" stroke-dasharray="5 4"`)
    + line(71, 31, 71, 47, MEMORY_DARK, 3)
    + disc(71, 30, 6, MEMORY)
    + symbol('star', 71, 78, 34, MEMORY)
    + symbol('diamond', 71, 121, 23, MEMORY_LIGHT);
  const current = symbol('star', 204, 78, 66, MEMORY)
    + line(234, 44, 243, 34, MEMORY_LIGHT, 4)
    + line(243, 61, 257, 58, MEMORY_LIGHT, 4);
  const fillers = symbol('circle', 130, 80, 16, MEMORY_LIGHT)
    + symbol('diamond', 279, 80, 18, '#E7BAD0');
  const response = tile(164, 135, 128, 39, MEMORY_DARK, 12)
    + tile(116, 141, 40, 31, '#E9D8E2', 9)
    + motionArrow(204, 116, 204, 129, MEMORY, 3);
  return cover('memory', 'A pinned symbol watchlist is retained while an arriving matching star calls for the explicit SIGNAL response.',
    'Hold a changing memorized symbol watchlist and respond SIGNAL when an active symbol appears in a stream.',
    'Tap GO for other symbols and SIGNAL for the memorized intentions.', 'A pinned memory pocket, arriving star and distinct SIGNAL control.',
    'Remember changing prospective intentions; no continuously displayed reminder and no stop-digit withholding.',
    pocket + fillers + current + response,
    [label(228, 154.5, 'SIGNAL', 22, PAPER), label(136, 156.5, 'GO', 20, MEMORY_DARK)]);
}

function runningOrder() {
  // Earlier shapes disappear while the trailing three stay in one crisp
  // retained window. These are symbol identities, never number-order cards.
  const old = symbol('circle', 30, 77, 24, '#E6CAD8')
    + symbol('diamond', 67, 77, 27, MEMORY_LIGHT)
    + motionArrow(22, 110, 77, 110, MEMORY, 3);
  const recent = [
    { x: 105, kind: 'triangle' },
    { x: 164, kind: 'star' },
    { x: 223, kind: 'square' },
  ].map(({ x, kind }) => tile(x, 49, 46, 52, PAPER, 11)
    + symbol(kind, x + 23, 75, 28, MEMORY)).join('');
  const window = motion('M111 35 H94 V115 H111 M268 35 H286 V115 H268', MEMORY_DARK, 5);
  const recall = motion('M287 105 Q304 138 274 153 M282 143 L274 153 L285 154', MEMORY, 3)
    + [109, 168, 227].map((x) => rect(x, 138, 38, 34, '#FBE6F0', 8,
      `stroke="${MEMORY}" stroke-width="2.5" stroke-dasharray="5 4"`)).join('');
  return cover('memory', 'Faded earlier symbols leave a crisp last-three window, then a recall arrow returns to three empty slots.',
    'Watch a symbol stream, discard its older items, and recall only the trailing few in order.',
    'Tap the last symbols in their original order after the stream ends.', 'A sliding trailing-memory window and empty response slots.',
    'Only the temporal tail matters; these are symbols, not numbers to sort.', old + recent + window + recall);
}

function sequenceMemory() {
  // A single tactile four-pad console is the Simon-style game's distinctive
  // object; a pulse on one pad conveys flashing rather than a static pattern.
  const chassis = tile(77, 24, 166, 148, INK, 25)
    + rect(85, 32, 150, 132, MEMORY_DARK, 19);
  const pads = tile(94, 42, 60, 51, '#E469A0', 13)
    + tile(166, 42, 60, 51, '#71ADDD', 13)
    + tile(94, 105, 60, 51, '#E4B864', 13)
    + tile(166, 105, 60, 51, '#65C49E', 13);
  const pulse = rect(99, 47, 50, 41, 'none', 10,
    'stroke="#FFFFFF" stroke-width="2.5" opacity=".9"')
    + circle(124, 67, 7, PAPER)
    + line(67, 53, 57, 47, MEMORY_LIGHT, 4)
    + line(70, 68, 56, 68, MEMORY_LIGHT, 4)
    + line(77, 38, 74, 27, MEMORY_LIGHT, 4);
  return cover('memory', 'Four colored tactile Simon pads form one console, with one pad actively pulsing.',
    'Repeat an increasingly long Simon-style sequence, including legal nonadjacent repeated pads, in a score attack.',
    'Tap the colored pads in the observed sequence.', 'A single four-color tactile pad console.',
    'Repeat-capable colored-pad sequences; unlike Memory, a pad can recur in one sequence.', chassis + pads + pulse);
}

function oddOneOut() {
  // Campaign 080 Wave I (owner-authorized, reversible candidate — aesthetic
  // acceptance PENDING OWNER). The earlier composition merged a paper chip, a
  // ring, an enlarged rotated triangle and an up-arrow into one cluster, so the
  // motif read as a circled play/arrow-key affordance — i.e. the pattern itself
  // looked tappable. The corrected scene keeps the motif a bare triangle row
  // (four upright, one sideways at the original slot, all identical size and
  // fill, oddness by ORIENTATION only) and marks the odd item with a DETACHED
  // bracket, the signal-watch cue idiom, clear of the triangle so no button or
  // arrow-key gestalt can form. The row is re-seated y 74 -> 83 to preserve the
  // original composition footprint now that the lower affordance is gone.
  const centers = [[59, 83], [112, 83], [165, 83], [218, 83], [271, 83]];
  const majority = centers.map(([x, y], index) => index === 3 ? ''
    : symbol('triangle', x, y, 32, ATTENTION)).join('');
  const odd = group(symbol('triangle', 218, 83, 32, ATTENTION), 'rotate(90 218 83)');
  const marker = motion('M202 114 V121 H238 V114', ATTENTION_DARK, 4.5);
  return cover('attention', 'One sideways triangle stands apart from an otherwise identical upright group.',
    'Find the one item differing from an identical majority by shape, color or orientation.',
    'Tap the single anomalous item before time expires.', 'A rotated minority form against a repeated majority.',
    'Form and orientation deviance, rather than Visual Search’s simple filled-tile singleton.', majority + odd + marker);
}

function signalWatch() {
  const stream = group(tile(37, 74, 48, 57, PAPER, 10), '', 'opacity=".6"')
    + group(tile(241, 74, 43, 57, PAPER, 10), '', 'opacity=".6"');
  const stop = path('M137 38 H185 L218 71 V119 L185 152 H137 L104 119 V71Z',
    ATTENTION_DARK, ATTENTION_DARK, 1)
    + path('M142 48 H181 L208 75 V115 L181 142 H142 L114 115 V75Z',
      'none', PAPER, 2);
  const hold = line(136, 171, 185, 171, ATTENTION_DARK, 5)
    + line(136, 161, 136, 177, ATTENTION_DARK, 5)
    + line(185, 161, 185, 177, ATTENTION_DARK, 5);
  return cover('attention', 'A stream of digits meets a central stop-digit boundary and a withheld response.',
    'Tap GO for each streamed digit except the stop digit, which requires withholding.',
    'Tap or deliberately do nothing on each number.', 'A numeral stream interrupted by a stop sign.',
    'Simple digit-based inhibition, not Cue Keeper’s changing memorized set of symbols.', stream + stop + hold,
    [label(61, 101, '2', 27, ATTENTION_DARK), label(161, 95, '3', 47, PAPER), label(262, 101, '5', 27, ATTENTION_DARK)]);
}

function symbolTracker() {
  const left = tile(33, 50, 100, 100, PAPER, 15)
    + symbol('star', 62, 78, 29, ATTENTION)
    + symbol('diamond', 104, 122, 22, MUTE)
    + circle(62, 78, 21, 'none', `stroke="${ATTENTION_DARK}" stroke-width="3"`);
  const right = tile(185, 50, 100, 100, PAPER, 15)
    + symbol('star', 256, 122, 29, ATTENTION)
    + symbol('diamond', 213, 78, 22, MUTE)
    + symbol('circle', 254, 78, 19, MUTE)
    + circle(256, 122, 21, 'none', `stroke="${ATTENTION_DARK}" stroke-width="3"`);
  const relocation = motion('M117 50 Q168 12 209 43 M198 41 L210 44 L207 32', ATTENTION_DARK, 4);
  return cover('attention', 'The same ringed star changes position between two boards while decoys surround it.',
    'Remember highlighted symbol identities, then find them after a discrete board scramble adds distractors.',
    'Tap the previously tracked identities in their new cells.', 'An identifiable star relocated between two boards.',
    'Track identity through a scramble, rather than recall original positions or follow continuous motion.', left + right + relocation);
}

function targetCount() {
  const targets = [[70, 67], [119, 101], [69, 138]].map(([x, y]) => symbol('star', x, y, 32, ATTENTION)).join('');
  const distractors = symbol('circle', 122, 54, 22, MUTE) + symbol('diamond', 123, 148, 24, MUTE);
  const total = tile(203, 66, 71, 80, PAPER, 17)
    + motionArrow(151, 105, 188, 105, ATTENTION_DARK, 4);
  return cover('attention', 'Three obvious target stars among subdued distractors lead to a numerical total.',
    'Count occurrences of a target glyph in a briefly shown mixed field, then choose the total.',
    'Select the numerical count, not the position of a target.', 'A countable set of repeated stars and one total chip.',
    'Multiple target occurrences and a quantity response, rather than a singleton search.', targets + distractors + total,
    [label(238.5, 105, '3', 47, ATTENTION_DARK)]);
}

function visualSearch() {
  const field = grid(64, 43, 4, 3, 26, [], ATTENTION, 6);
  const handle = path('M204 126 L244 166', 'none', ATTENTION_DARK, 18)
    + path('M207 128 L241 162', 'none', ATTENTION, 9);
  const lens = circle(172, 94, 48, ATTENTION_LIGHT)
    + circle(172, 94, 43, PAPER)
    + tile(155, 77, 34, 34, ATTENTION, 6)
    + circle(172, 94, 48, 'none', `stroke="${ATTENTION_DARK}" stroke-width="8"`);
  return cover('attention', 'A large magnifying lens isolates the single filled tile in a pale tile field.',
    'Find the one colored tile among identical surface tiles before the round expires.',
    'Tap the visually distinct filled tile.', 'A search lens framing one filled tile.',
    'A simple color-filled singleton; Odd One Out instead compares repeated forms and orientation.', field + handle + lens);
}

function colorMatch() {
  const blue = '#4D8DE4';
  const swatch = tile(112, 25, 96, 77, blue, 17)
    + circle(125, 38, 4, PAPER);
  const choices = disc(82, 152, 22, SPEED) + disc(160, 152, 22, blue)
    + disc(238, 152, 22, MEMORY)
    + circle(160, 152, 29, 'none', `stroke="${SPEED_DARK}" stroke-width="3"`);
  const match = motionArrow(160, 111, 160, 133, SPEED_DARK, 3);
  return cover('speed', 'A large physical blue swatch connects directly to its matching blue response chip.',
    'Choose the response matching the swatch color while ignoring the ink color of the accompanying word.',
    'Tap the button with the swatch’s hue as quickly as possible.', 'A large color swatch above three color response chips.',
    'Match a visible swatch; do not solve Color Stroop’s changing word-versus-ink task.', swatch + choices + match);
}

function orderSweep() {
  const sweep = motion('M67 119 Q103 34 159 62 Q221 59 254 128 M243 120 L254 130 L256 115', SPEED_DARK, 5);
  const tokens = disc(67, 119, 29, PAPER) + disc(159, 62, 29, SPEED_LIGHT)
    + disc(254, 130, 29, SPEED);
  return cover('speed', 'A sweeping stroke links scattered number tokens from 2 to 5 to 9.',
    'Scan numbers all visible at once and clear them from smallest to largest before the timer drains.',
    'Tap the number tokens in ascending order.', 'A spatial sweep through shuffled numeral discs.',
    'Simultaneous plain integers, rather than Running Order’s temporal symbols or Value Order’s expressions.', sweep + tokens,
    [label(67, 119, '2', 32, SPEED_DARK), label(159, 62, '5', 32, SPEED_DARK), label(254, 130, '9', 32, INK)]);
}

function quickCompare() {
  const cards = tile(42, 48, 91, 103, PAPER, 17)
    + tile(190, 48, 91, 103, SPEED_LIGHT, 17)
    + disc(161, 99, 24, SPEED_DARK);
  const decision = line(151, 155, 174, 155, SPEED_DARK, 4)
    + path('M156 163 L151 172 H174 L169 163', 'none', SPEED_DARK, 3);
  return cover('speed', 'Two large numerical cards face one another across a bold comparison sign.',
    'Judge equality, greater magnitude or the larger sum for two shown values under time pressure.',
    'Choose the correct comparison answer before the response window closes.', 'Two facing numeric stimulus cards.',
    'One paired numeric decision, rather than constructing arithmetic or sweeping an entire number field.', cards + decision,
    [label(87.5, 99, '8', 42, SPEED_DARK), label(235.5, 99, '12', 42, SPEED_DARK), label(161, 99, '<', 37, PAPER)]);
}

function reactionTime() {
  // One stationary flat-2D emerald signal button framed by concentric Speed
  // readiness arcs and kinetic response rays — zero 3D clay shading.
  const goGreen = '#15803D';
  const goBright = '#22C55E';
  const goSoft = '#DCFCE7';
  const rings = circle(160, 100, 78, 'none', `stroke="${SPEED_LIGHT}" stroke-width="4" stroke-dasharray="10 8"`)
    + circle(160, 100, 64, 'none', `stroke="${SPEED}" stroke-width="3.5"`)
    + disc(160, 100, 52, PAPER)
    + circle(160, 100, 44, goGreen)
    + circle(160, 100, 32, goBright)
    + circle(160, 100, 12, goSoft);
  // Four clean kinetic signal bursts at 45° corners
  const bursts = [
    [92, 44, 78, 32],
    [228, 44, 242, 32],
    [92, 156, 78, 168],
    [228, 156, 242, 168],
  ].map(([x1, y1, x2, y2]) => line(x1, y1, x2, y2, SPEED_DARK, 5)).join('');
  return cover('speed', 'One stationary green signal button: wait, then react.',
    'Wait for the signal; respond quickly to green and withhold on no-go trials.',
    'Tap the stationary signal after it appears.', 'Raised green signal button.',
    'One stationary signal, rather than the changing positions of Tap Rush.',
    rings + bursts);
}

function tapRush() {
  const ghosts = [[62, 130, 16], [116, 67, 21]].map(([x, y, r]) =>
    circle(x, y, r, 'none', `stroke="${PAPER}" stroke-width="6"`)
    + circle(x, y, r, 'none', `stroke="${SPEED_LIGHT}" stroke-width="3"`)).join('');
  const route = motion('M73 117 L103 83 M138 71 L178 88', SPEED, 3,
    'stroke-dasharray="3 8"');
  const target = disc(225, 107, 35, SPEED)
    + circle(225, 107, 47, 'none', `stroke="${SPEED_DARK}" stroke-width="4"`)
    + circle(225, 107, 59, 'none', `stroke="${SPEED_LIGHT}" stroke-width="4"`)
    + circle(225, 107, 10, PAPER);
  const impact = motion('M275 47 L285 36 M287 65 L295 61 M263 34 L266 24', SPEED_DARK, 4);
  return cover('speed', 'One active circular target bursts with a tap ripple while prior positions fade across open space.',
    'Hit one appearing circular target at a time before its window closes as targets change field position.',
    'Tap the target’s current position; misses and empty-field taps break the streak.', 'A single pop-up target and fading previous positions.',
    'Rapid spatial aiming, unlike Reaction Time’s one stationary signal button.', ghosts + route + target + impact);
}

function flankerArrows() {
  // Five horizontal sky-glider chevrons: four pale flankers point right while
  // the framed center glider points left, paired with L/R directional response pills.
  const gliderRight = (x, y, fill, stroke) => path(
    `M${x - 14} ${y - 14} L${x + 16} ${y} L${x - 14} ${y + 14} L${x - 5} ${y}Z`,
    fill, stroke, 2,
  );
  const flankers = [46, 94, 226, 274]
    .map((x) => gliderRight(x, 82, ATTENTION_LIGHT, ATTENTION_DARK))
    .join('');
  const centerFrame = tile(124, 44, 72, 76, PAPER, 15)
    + rect(124, 44, 72, 76, 'none', 15, `stroke="${ATTENTION_DARK}" stroke-width="3.5"`)
    + path('M176 62 L138 82 L176 102 L164 82Z', ATTENTION, ATTENTION_DARK, 2);
  const cue = motion('M146 123 Q132 132 126 140', ATTENTION_DARK, 3);
  const pills = tile(92, 144, 56, 34, ATTENTION_DARK, 10)
    + tile(172, 144, 56, 34, PAPER, 10);
  return cover('attention', 'A framed center glider points opposite four surrounding flanker chevrons toward the left response cue.',
    'Identify the direction of the center arrow while suppressing conflicting flanking arrows around it.',
    'Tap LEFT or RIGHT to match only the center glider’s heading.', 'A five-glider row with a highlighted opposite-facing center arrow and L/R cues.',
    'Directional flanker interference on a centered target, rather than searching a field for an anomaly.',
    flankers + centerFrame + cue + pills,
    [label(120, 161, 'L', 20, PAPER), label(200, 161, 'R', 20, ATTENTION_DARK)]);
}

function nbackPulse() {
  // A 3x3 garden lantern grid with one brightly pulsing cell paired with a
  // 2-BACK echo badge and return arc, distinct from ordered multi-step Memory.
  const housing = tile(32, 28, 144, 144, MEMORY_DARK, 16);
  const cells = Array.from({ length: 9 }, (_, i) => {
    const cx = 44 + (i % 3) * 42;
    const cy = 40 + Math.floor(i / 3) * 42;
    if (i === 4) {
      return tile(cx, cy, 36, 36, MEMORY, 9)
        + circle(cx + 18, cy + 18, 12, MEMORY_LIGHT)
        + circle(cx + 18, cy + 18, 5, PAPER);
    }
    if (i === 2) {
      return tile(cx, cy, 36, 36, '#FCE7F3', 9)
        + rect(cx + 2, cy + 2, 32, 32, 'none', 7, `stroke="${MEMORY_LIGHT}" stroke-width="2" stroke-dasharray="4 3"`)
        + circle(cx + 18, cy + 18, 7, MEMORY_LIGHT);
    }
    return tile(cx, cy, 36, 36, PAPER, 9)
      + circle(cx + 18, cy + 18, 5, '#E5C2D2');
  }).join('');
  const glow = circle(104, 100, 26, 'none', `stroke="${PAPER}" stroke-width="2.5" opacity=".85"`);
  const badge = tile(194, 38, 96, 40, MEMORY, 12);
  const trail = disc(212, 106, 8, '#F8C6DC')
    + disc(242, 106, 10, MEMORY_LIGHT)
    + disc(274, 106, 12, MEMORY);
  const echoArc = motion('M194 60 Q162 56 128 84 M130 73 L126 85 L139 84', MEMORY_DARK, 3.5);
  const matchPill = tile(194, 134, 96, 36, PAPER, 11);
  return cover('memory', 'A glowing central lantern on a 3x3 grid links via a return arc to a 2-BACK echo badge.',
    'Monitor a sequence of illuminated grid lanterns and signal when the current position matches N steps earlier.',
    'Tap MATCH whenever the active lantern repeats the N-back position.', 'A 3x3 lantern board with an active glow and a 2-BACK echo indicator.',
    'Continuous N-back comparison against a lagged step, rather than replaying a whole sequence after it ends.',
    housing + cells + glow + badge + trail + echoArc + matchPill,
    [label(242, 58, '2-BACK', 19, PAPER), label(242, 152, 'MATCH', 18, MEMORY_DARK)]);
}

function symbolMatch() {
  // Faded previous reef emblem on the left flows into a bright active emblem
  // perched on a pedestal, above NO and highlighted YES decision controls.
  const prior = group(
    tile(32, 30, 86, 94, PAPER, 16)
      + symbol('diamond', 75, 77, 42, SPEED_LIGHT),
    '', 'opacity=".58"',
  ) + rect(32, 30, 86, 94, 'none', 16, `stroke="${SPEED}" stroke-width="2.5" stroke-dasharray="5 5"`);
  const flow = motionArrow(126, 77, 162, 77, SPEED_DARK, 4);
  const pedestal = rect(182, 122, 94, 11, SPEED_DARK, 5)
    + tile(174, 24, 110, 100, PAPER, 18)
    + rect(174, 24, 110, 100, 'none', 18, `stroke="${SPEED}" stroke-width="4"`)
    + symbol('diamond', 229, 74, 54, SPEED)
    + symbol('diamond', 229, 74, 24, SPEED_LIGHT);
  const buttons = tile(42, 148, 96, 34, PAPER, 10)
    + tile(180, 148, 96, 34, SPEED_DARK, 10);
  return cover('speed', 'A faded previous reef emblem feeds a bright active pedestal emblem above NO and YES choices.',
    'Compare each incoming emblem against the one shown immediately before it as fast as possible.',
    'Tap YES on an immediate 1-back match or NO when the emblem changes.', 'A fading prior emblem card beside a highlighted active pedestal emblem.',
    'Rapid 1-back emblem matching under streak pressure, rather than numeric magnitude comparison.',
    prior + flow + pedestal + buttons,
    [label(90, 165, 'NO', 20, SPEED_DARK), label(228, 165, 'YES', 20, PAPER)]);
}

function digitSpan() {
  const vault = tile(42, 22, 236, 86, MEMORY_DARK, 18)
    + tile(56, 36, 46, 58, PAPER, 10)
    + tile(110, 36, 46, 58, PAPER, 10)
    + tile(164, 36, 46, 58, MEMORY_LIGHT, 10)
    + tile(218, 36, 46, 58, PAPER, 10);
  const reverseArc = motion('M240 120 Q160 144 80 120 M90 115 L78 120 L88 128', MEMORY, 3.5);
  const keys = [0, 1, 2, 3, 4].map((i) => tile(52 + i * 44, 146, 36, 32, i === 2 ? MEMORY : PAPER, 8)).join('');
  return cover('memory', 'Four Art Deco vault digit dials sit above a reverse-order recall arc and numeric keys.',
    'Watch a sequence of flashing vault digits and key them back forward or in reverse.',
    'Tap the 0–9 keypad in forward or reverse order.', 'A four-slot vault display, reverse arc, and keypad row.',
    'Sequential numeral span recall with reverse-order rounds, distinct from spatial tile paths.',
    vault + reverseArc + keys,
    [label(79, 65, '7', 28, MEMORY_DARK), label(133, 65, '2', 28, MEMORY_DARK), label(187, 65, '9', 28, PAPER), label(241, 65, '4', 28, MEMORY_DARK), label(160, 162, '9', 18, PAPER)]);
}

function cardFlip() {
  const backA = tile(46, 26, 52, 64, MEMORY_DARK, 10) + symbol('diamond', 72, 58, 18, MEMORY_LIGHT);
  const faceA = tile(108, 26, 52, 64, PAPER, 10) + rect(108, 26, 52, 64, 'none', 10, `stroke="${MEMORY}" stroke-width="3"`) + symbol('star', 134, 58, 28, MEMORY);
  const backB = tile(170, 26, 52, 64, MEMORY_DARK, 10) + symbol('diamond', 196, 58, 18, MEMORY_LIGHT);
  const backC = tile(232, 26, 52, 64, MEMORY_DARK, 10) + symbol('diamond', 258, 58, 18, MEMORY_LIGHT);
  const backD = tile(46, 104, 52, 64, MEMORY_DARK, 10) + symbol('diamond', 72, 136, 18, MEMORY_LIGHT);
  const backE = tile(108, 104, 52, 64, MEMORY_DARK, 10) + symbol('diamond', 134, 136, 18, MEMORY_LIGHT);
  const faceB = tile(170, 104, 52, 64, PAPER, 10) + rect(170, 104, 52, 64, 'none', 10, `stroke="${MEMORY}" stroke-width="3"`) + symbol('star', 196, 136, 28, MEMORY);
  const backF = tile(232, 104, 52, 64, MEMORY_DARK, 10) + symbol('diamond', 258, 136, 18, MEMORY_LIGHT);
  const link = motion('M152 78 Q168 96 178 112', MEMORY, 3.5);
  return cover('memory', 'Two flipped courtyard cards reveal matching crimson stars amidst six facedown memory tiles.',
    'Preview courtyard lantern cards briefly, then flip pairs facedown to match every pair cleanly.',
    'Tap two facedown cards to uncover matching lantern emblems.', 'An eight-card facedown courtyard with two revealed matching star cards.',
    'Spatial concentration card-flipping across a full grid, distinct from cued shape-letter recall.',
    backA + faceA + backB + backC + backD + backE + faceB + backF + link);
}

function dualSignal() {
  const leftCard = tile(30, 28, 114, 102, PAPER, 16)
    + rect(30, 28, 114, 102, 'none', 16, `stroke="${ATTENTION}" stroke-width="3.5"`)
    + symbol('star', 87, 79, 52, ATTENTION);
  const rightCard = tile(176, 28, 114, 102, PAPER, 16)
    + rect(176, 28, 114, 102, 'none', 16, `stroke="${ATTENTION_DARK}" stroke-width="3.5"`)
    + circle(233, 79, 34, ATTENTION_LIGHT);
  const join = line(148, 79, 172, 79, ATTENTION_DARK, 4) + disc(160, 79, 10, ATTENTION);
  const buttons = tile(46, 146, 104, 34, ATTENTION, 10) + tile(170, 146, 104, 34, PAPER, 10);
  return cover('attention', 'A star emblem beacon and an even number dial link above BOTH and NOT BOTH controls.',
    'Monitor a shape beacon and a number dial simultaneously to decide if both match active rules.',
    'Tap BOTH when both beacons satisfy their rules or NOT when either misses.', 'Paired left-emblem and right-dial beacons linked above dual decision bars.',
    'Divided dual-target rule verification, distinct from single-stream vigilance or directional flankers.',
    leftCard + rightCard + join + buttons,
    [label(233, 79, '8', 34, PAPER), label(98, 163, 'BOTH', 17, PAPER), label(222, 163, 'NOT', 17, ATTENTION_DARK)]);
}

function trailConnect() {
  const trail = motion('M66 138 L124 54 L196 136 L254 58', ATTENTION_DARK, 4.5);
  const nodes = [
    disc(66, 138, 24, ATTENTION),
    disc(124, 54, 24, ATTENTION_LIGHT),
    disc(196, 136, 24, ATTENTION),
    disc(254, 58, 24, PAPER) + circle(254, 58, 24, 'none', `stroke="${ATTENTION_DARK}" stroke-width="3.5" stroke-dasharray="5 4"`),
  ].join('');
  return cover('attention', 'Four connected constellation nodes trace an alternating 1 to A to 2 to B starlight trail.',
    'Connect scattered constellation nodes in ascending or alternating number-letter order.',
    'Tap each next node in exact 1-A-2-B sequence.', 'Four linked circular star nodes tracing an alternating zigzag trail.',
    'Alternating number-letter trail making across scattered nodes, distinct from number-only sweeping.',
    trail + nodes,
    [label(66, 138, '1', 23, PAPER), label(124, 54, 'A', 23, ATTENTION_DARK), label(196, 136, '2', 23, PAPER), label(254, 58, 'B', 23, ATTENTION_DARK)]);
}

function parityDash() {
  const card = tile(72, 22, 176, 98, PAPER, 18)
    + rect(72, 22, 176, 98, 'none', 18, `stroke="${SPEED}" stroke-width="4"`)
    + rect(86, 34, 148, 20, SPEED_LIGHT, 6);
  const streak = line(32, 54, 60, 54, SPEED, 4) + line(22, 72, 56, 72, SPEED_LIGHT, 3.5) + line(260, 54, 290, 54, SPEED, 4);
  const leftBtn = tile(36, 138, 114, 42, PAPER, 12) + rect(36, 138, 114, 42, 'none', 12, `stroke="${SPEED_DARK}" stroke-width="2.5"`);
  const rightBtn = tile(170, 138, 114, 42, SPEED_DARK, 12);
  return cover('speed', 'A speeding reef card flashes 14 + 9 above crisp ODD and EVEN sprint paddles.',
    'Classify surging numbers and quick expressions as Odd or Even before the sprint timer drains.',
    'Tap ODD or EVEN instantaneously as each card arrives.', 'A central speed-streaked number card flanked by ODD and EVEN paddles.',
    'Binary numeric parity classification sprint, distinct from emblem 1-back matching or board sweeping.',
    streak + card + leftBtn + rightBtn,
    [label(160, 84, '14 + 9', 30, INK), label(93, 159, 'ODD', 20, SPEED_DARK), label(227, 159, 'EVEN', 20, PAPER)]);
}

function arrowReflex() {
  const ring = disc(160, 94, 62, PAPER)
    + circle(160, 94, 54, 'none', `stroke="${SPEED}" stroke-width="5" stroke-dasharray="10 6"`)
    + motionArrow(160, 124, 160, 62, SPEED_DARK, 6)
    + motion('M204 48 C236 68 238 118 206 140 M216 142 L203 141 L209 129', SPEED, 4);
  const badge = tile(228, 144, 70, 34, SPEED_DARK, 10);
  const dpad = tile(24, 144, 64, 34, SPEED_LIGHT, 10);
  return cover('speed', 'A dashed golden eddy compass surrounds an upward arrow with a 90-degree clockwise turn arc.',
    'Tap the arrow direction on calm rings, or turn 90 degrees clockwise whenever a golden eddy ring appears.',
    'Press the matching compass direction on the 4-way D-pad at speed.', 'A central dashed eddy compass ring with a clockwise rotation arc.',
    'Single-compass reflex with 90-degree clockwise eddy twists, distinct from 5-glider flanker crowds.',
    ring + badge + dpad,
    [label(263, 161, '90°', 19, PAPER), label(56, 161, 'CW', 17, SPEED_DARK)]);
}

function wordList() {
  const scroll = tile(36, 22, 134, 152, PAPER, 16)
    + rect(36, 22, 134, 152, 'none', 16, `stroke="${MEMORY}" stroke-width="3.5"`)
    + rect(52, 42, 102, 24, MEMORY_LIGHT, 7)
    + rect(52, 78, 102, 24, MEMORY_LIGHT, 7)
    + rect(52, 114, 102, 24, MEMORY_LIGHT, 7);
  const picks = tile(190, 32, 96, 36, MEMORY, 10)
    + tile(190, 82, 96, 36, PAPER, 10)
    + tile(190, 132, 96, 36, MEMORY_DARK, 10);
  const arrowCue = motionArrow(170, 98, 188, 98, MEMORY_DARK, 3.5);
  return cover('memory', 'A vertical word scroll feeds three remembered word pills beside a distractor card.',
    'Study a scroll of words, then pick every remembered word from a mixed grid of lures.',
    'Tap remembered words while avoiding close semantic distractors.', 'A three-word vertical scroll paired with three selection pills.',
    'Verbal word-list recognition memory with semantic lures, distinct from digit or spatial recall.',
    scroll + picks + arrowCue,
    [label(103, 54, 'CEDAR', 15, MEMORY_DARK), label(103, 90, 'FLUTE', 15, MEMORY_DARK), label(103, 126, 'HARBOR', 14, MEMORY_DARK),
      label(238, 50, 'CEDAR', 14, PAPER), label(238, 100, 'MAPLE', 14, INK), label(238, 150, 'FLUTE', 14, PAPER)]);
}

function missingItem() {
  const frame = tile(32, 24, 256, 152, MEMORY_DARK, 18);
  const slots = tile(48, 40, 68, 56, PAPER, 10)
    + symbol('star', 82, 68, 30, MEMORY)
    + tile(126, 40, 68, 56, PAPER, 10)
    + symbol('diamond', 160, 68, 30, MEMORY_DARK)
    + tile(204, 40, 68, 56, MEMORY_LIGHT, 10)
    + rect(204, 40, 68, 56, 'none', 10, `stroke="${PAPER}" stroke-width="3" stroke-dasharray="6 4"`)
    + tile(86, 108, 68, 56, PAPER, 10)
    + symbol('circle', 120, 136, 26, MEMORY)
    + tile(166, 108, 68, 56, PAPER, 10)
    + symbol('triangle', 200, 136, 28, MEMORY_DARK);
  return cover('memory', 'A velvet relic tray displays four geometric emblems beside one dashed missing slot.',
    'Study a tray of courtyard relics, then spot which single relic vanished after the cover lifts.',
    'Tap the name of the relic that disappeared from the tray.', 'A five-slot velvet relic board with one dashed empty slot.',
    'Change-detection missing-item recall over a relic set, distinct from pair flipping or sequence memory.',
    frame + slots,
    [label(238, 68, '?', 32, MEMORY_DARK)]);
}

function colorChord() {
  const pads = tile(52, 26, 98, 68, MEMORY, 14)
    + tile(170, 26, 98, 68, MEMORY_LIGHT, 14)
    + tile(52, 106, 98, 68, MEMORY_DARK, 14)
    + tile(170, 106, 98, 68, PAPER, 14)
    + rect(170, 106, 98, 68, 'none', 14, `stroke="${MEMORY}" stroke-width="3.5"`);
  const wave = motion('M150 60 L170 60 M219 94 L219 106 M170 140 L150 140', PAPER, 3.5);
  return cover('memory', 'Four sculpted lantern chime pads link in a glowing Simon melody sequence.',
    'Watch and listen to glowing chime pads, then repeat the growing musical sequence in order.',
    'Tap the numbered chime pads in exact playback order.', 'Four bold 2x2 chime pads with glowing sequence links.',
    'Repeat-capable musical Simon pad sequence memory, distinct from grid position jumps.',
    pads + wave,
    [label(101, 60, '1', 28, PAPER), label(219, 60, '2', 28, MEMORY_DARK), label(219, 140, '3', 28, MEMORY), label(101, 140, '4', 28, PAPER)]);
}

function pathTrace() {
  const board = tile(64, 22, 192, 156, MEMORY_DARK, 16)
    + grid(76, 32, 4, 3, 38, [0, 1, 5, 9, 10, 11], MEMORY_LIGHT, 6);
  const route = motion('M95 51 L139 51 L139 139 L227 139', MEMORY, 5);
  const briar = circle(183, 51, 9, MEMORY_DARK) + circle(95, 139, 9, MEMORY_DARK);
  return cover('memory', 'A glowing contiguous safe path threads across a dark briar maze from start to goal.',
    'Memorize a contiguous safe trail through hidden briars, then trace it tile by tile.',
    'Tap adjacent tiles from start to finish without stepping on hidden briars.', 'A 4x3 dark stone maze lit by one continuous elbow path.',
    'Contiguous maze path reconstruction with hidden hazards, distinct from disconnected grid flashes.',
    board + route + briar,
    [label(95, 51, 'S', 20, PAPER), label(227, 139, 'G', 20, PAPER)]);
}

function letterCancel() {
  const cue = tile(30, 26, 68, 148, ATTENTION_DARK, 14) + circle(64, 72, 24, ATTENTION_LIGHT);
  const cells = tile(114, 26, 176, 148, PAPER, 14)
    + rect(126, 38, 44, 40, ATTENTION, 8)
    + rect(180, 38, 44, 40, ATTENTION_LIGHT, 8)
    + rect(234, 38, 44, 40, ATTENTION_LIGHT, 8)
    + rect(126, 86, 44, 40, ATTENTION_LIGHT, 8)
    + rect(180, 86, 44, 40, ATTENTION, 8)
    + rect(234, 86, 44, 40, ATTENTION_LIGHT, 8)
    + rect(126, 134, 44, 30, ATTENTION_LIGHT, 8)
    + rect(180, 134, 44, 30, ATTENTION_LIGHT, 8)
    + rect(234, 134, 44, 30, ATTENTION, 8);
  return cover('attention', 'A target letter E badge guides selective cancellation across a crowded confusable glyph grid.',
    'Scan a dense letter grid and cancel every occurrence of the target letter while skipping decoys.',
    'Tap all matching target letters without false alarms.', 'A target badge beside a 3x3 letter-cancellation grid highlighting three matches.',
    'Multi-target selective letter cancellation, distinct from single-target visual search.',
    cue + cells,
    [label(64, 72, 'E', 28, ATTENTION_DARK), label(64, 130, 'FIND', 13, PAPER),
      label(148, 58, 'E', 22, PAPER), label(202, 58, 'F', 22, INK), label(256, 58, 'B', 22, INK),
      label(148, 106, 'P', 22, INK), label(202, 106, 'E', 22, PAPER), label(256, 106, 'F', 22, INK),
      label(256, 149, 'E', 18, PAPER)]);
}

function rapidCount() {
  const sky = tile(30, 22, 186, 156, ATTENTION_DARK, 18);
  const stars = symbol('star', 72, 62, 28, ATTENTION_LIGHT)
    + symbol('star', 136, 54, 28, ATTENTION_LIGHT)
    + symbol('star', 178, 92, 28, ATTENTION_LIGHT)
    + symbol('star', 92, 126, 28, ATTENTION_LIGHT)
    + symbol('star', 152, 140, 28, ATTENTION_LIGHT)
    + circle(68, 102, 9, PAPER) + circle(176, 146, 9, PAPER);
  const picks = tile(230, 32, 60, 40, PAPER, 10)
    + tile(230, 82, 60, 40, ATTENTION, 10)
    + tile(230, 132, 60, 40, PAPER, 10);
  return cover('attention', 'Five bright stars flash inside a dark celestial frame beside a numeric count selector.',
    'Subitize and count target glyphs during a brief flash, then choose the exact count.',
    'Count the target shapes before the flash fades and tap the matching number.', 'A dark flash frame holding five stars beside three numeric choice buttons.',
    'Brief-flash visual subitizing and enumeration, distinct from open-ended grid search.',
    sky + stars + picks,
    [label(260, 52, '4', 22, INK), label(260, 102, '5', 22, PAPER), label(260, 152, '6', 22, INK)]);
}

function spotDiff() {
  const top = tile(36, 20, 248, 70, PAPER, 12)
    + rect(36, 20, 248, 70, 'none', 12, `stroke="${ATTENTION_DARK}" stroke-width="3"`)
    + symbol('circle', 84, 55, 28, ATTENTION)
    + symbol('diamond', 160, 55, 28, ATTENTION_DARK)
    + symbol('star', 236, 55, 28, ATTENTION);
  const bot = tile(36, 110, 248, 70, PAPER, 12)
    + rect(36, 110, 248, 70, 'none', 12, `stroke="${ATTENTION}" stroke-width="3"`)
    + symbol('circle', 84, 145, 28, ATTENTION)
    + circle(160, 145, 24, ATTENTION_LIGHT, `stroke="${ATTENTION}" stroke-width="3" stroke-dasharray="5 3"`)
    + symbol('triangle', 160, 145, 24, ATTENTION_DARK)
    + symbol('star', 236, 145, 28, ATTENTION);
  const link = motion('M160 88 L160 112', ATTENTION, 3.5);
  return cover('attention', 'Stacked top and bottom geometric murals ring the lone altered triangle cell in the lower strip.',
    'Compare two stacked murals side by side and tap every cell that changed on the lower mural.',
    'Inspect both murals carefully and tap each differing cell.', 'Paired horizontal geometric murals with one ringed alteration in the bottom band.',
    'Comparative spot-the-difference inspection across twin grids, distinct from single-grid cancellation.',
    top + bot + link);
}

function focusFilter() {
  const pill = tile(96, 16, 128, 30, ATTENTION_DARK, 10);
  const stage = tile(56, 54, 208, 124, PAPER, 16)
    + rect(56, 54, 208, 124, 'none', 16, `stroke="${ATTENTION}" stroke-width="3.5"`);
  // Large triangle silhouette built out of small circles (Navon global vs local)
  const pts = [[160, 74], [134, 102], [186, 102], [110, 134], [160, 134], [210, 134], [134, 156], [186, 156]];
  const dots = pts.map(([x, y]) => circle(x, y, 8, ATTENTION)).join('');
  const outline = path('M160 66 L222 158 L98 158 Z', 'none', ATTENTION_DARK, 2.5, 'stroke-dasharray="5 4"');
  return cover('attention', 'Small circles form a giant dashed triangle under a BIG SHAPE Navon filter badge.',
    'Attend to either the large global shape or the tiny local glyphs while filtering out the other layer.',
    'Read the BIG or SMALL badge and tap the matching shape.', 'A global triangle composed of small circular dots under a scope pill.',
    'Hierarchical Navon global-versus-local selective attention, distinct from horizontal flanker arrows.',
    pill + stage + outline + dots,
    [label(160, 31, 'BIG SHAPE', 14, PAPER)]);
}

function pairSnap() {
  const left = tile(24, 34, 126, 78, PAPER, 14)
    + rect(24, 34, 126, 78, 'none', 14, `stroke="${SPEED}" stroke-width="3.5"`);
  const right = tile(170, 34, 126, 78, PAPER, 14)
    + rect(170, 34, 126, 78, 'none', 14, `stroke="${SPEED_DARK}" stroke-width="3.5"`)
    + rect(240, 48, 30, 50, SPEED_LIGHT, 6);
  const vs = disc(160, 73, 14, SPEED);
  const btns = tile(36, 134, 114, 42, SPEED, 12) + tile(170, 134, 114, 42, SPEED_DARK, 12);
  return cover('speed', 'Two twin alphanumeric code cards compare K7M4 against K7M9 above SAME and DIFF speed keys.',
    'Compare paired clerical codes at sprint speed to judge whether they match or contain a swap.',
    'Tap SAME or DIFF instantly on each code pair.', 'Side-by-side code plaques with one highlighted single-character mismatch.',
    'Clerical side-by-side string verification sprint, distinct from sequential 1-back emblem matching.',
    left + right + vs + btns,
    [label(87, 73, 'K7M4', 24, INK), label(233, 73, 'K7M9', 24, INK), label(160, 73, '=', 18, PAPER),
      label(93, 155, 'SAME', 18, PAPER), label(227, 155, 'DIFF', 18, PAPER)]);
}

function highLow() {
  const prev = tile(34, 42, 92, 92, SPEED_LIGHT, 14);
  const curr = tile(148, 28, 104, 108, PAPER, 16)
    + rect(148, 28, 104, 108, 'none', 16, `stroke="${SPEED}" stroke-width="4"`);
  const up = motionArrow(274, 112, 274, 48, SPEED_DARK, 5);
  const btns = tile(46, 146, 104, 34, SPEED_DARK, 10) + tile(170, 146, 104, 34, SPEED, 10);
  return cover('speed', 'A rising current arrow lifts a crisp 64 card beside a faded 41 predecessor above LOW and HIGH keys.',
    'Chain rapid Higher or Lower comparisons from one tide card directly to the next.',
    'Tap HIGH or LOW based on whether the new card beats the previous card.', 'A faded prior card next to a bold active number card with an upward surge arrow.',
    'Continuous chained magnitude comparison sprint, distinct from binary Odd/Even parity.',
    prev + curr + up + btns,
    [label(80, 88, '41', 28, SPEED_DARK), label(200, 82, '64', 36, INK), label(98, 163, 'LOW', 16, PAPER), label(222, 163, 'HIGH', 16, PAPER)]);
}

function mirrorTap() {
  const lanes = [0, 1, 2, 3].map((i) => {
    const x = 36 + i * 64;
    const active = i === 1 || i === 2;
    return tile(x, 24, 54, 152, active ? SPEED_LIGHT : PAPER, 12)
      + rect(x, 24, 54, 152, 'none', 12, `stroke="${active ? SPEED : SPEED_DARK}" stroke-width="2.5"`)
      + (active ? disc(x + 27, 74, 18, SPEED) + rect(x + 8, 134, 38, 30, SPEED_DARK, 8) : rect(x + 8, 134, 38, 30, MUTE, 8));
  }).join('');
  const chord = line(127, 74, 191, 74, SPEED_DARK, 4);
  return cover('speed', 'Four vertical reef lanes light up two linked inner pearls for a simultaneous dual-key strike.',
    'Strike single glowing reef lanes or press paired lanes together on double-pearl combos.',
    'Tap the lit lane pad or both lit pads simultaneously on chord signals.', 'Four vertical tap lanes with two glowing linked pearls above bottom strike pads.',
    'Multi-lane motor-speed & simultaneous chord reaction, distinct from directional compass arrows.',
    lanes + chord,
    [label(127, 149, '2', 16, PAPER), label(191, 149, '3', 16, PAPER)]);
}

function categoryDash() {
  const card = tile(78, 22, 164, 68, PAPER, 16)
    + rect(78, 22, 164, 68, 'none', 16, `stroke="${SPEED}" stroke-width="4"`);
  const arrowL = motionArrow(126, 94, 88, 126, SPEED_DARK, 4);
  const leftBin = tile(28, 130, 122, 46, SPEED_DARK, 12);
  const rightBin = tile(170, 130, 122, 46, SPEED_LIGHT, 12);
  return cover('speed', 'A flashing HAWK word card routes rapidly into a LIVING bin opposite a TOOL bin.',
    'Sort flashing nouns into one of two semantic buckets as fast as you can.',
    'Tap the matching left or right category bucket before time drains.', 'A central word card routing down into two opposing semantic buckets.',
    'Speeded semantic lexical sorting, distinct from non-lexical numbers or symbol emblems.',
    card + arrowL + leftBin + rightBin,
    [label(160, 56, 'HAWK', 28, INK), label(89, 153, 'LIVING', 17, PAPER), label(231, 153, 'TOOL', 17, SPEED_DARK)]);
}

function spatialOrder() {
  const board = tile(70, 22, 180, 156, MEMORY_DARK, 16)
    + tile(86, 36, 44, 40, MEMORY_LIGHT, 8)
    + tile(190, 36, 44, 40, PAPER, 8)
    + tile(138, 80, 44, 40, MEMORY, 8)
    + tile(86, 124, 44, 40, PAPER, 8);
  const hop = motion('M130 56 L190 56 M190 76 L160 80', MEMORY_LIGHT, 3, 'stroke-dasharray="4 4"');
  return cover('memory', 'Numbered lanterns scatter across a dark courtyard grid ready to mask for 1-to-N order recall.',
    'Memorize simultaneous numbered lantern positions, then tap them in ascending order after they mask.',
    'Tap masked lanterns from 1 up to N in ascending order.', 'A dark grid holding scattered numbered and masked lantern cells.',
    'Simultaneous Chimp-test spatial-order masking, distinct from sequential one-by-one flashes.',
    board + hop,
    [label(108, 56, '1', 22, MEMORY_DARK), label(212, 56, '2', 22, MEMORY_DARK), label(160, 100, '?', 22, PAPER), label(108, 144, '?', 22, MEMORY)]);
}

function storyFacts() {
  const card = tile(36, 22, 248, 96, PAPER, 14)
    + rect(36, 22, 248, 96, 'none', 14, `stroke="${MEMORY}" stroke-width="3.5"`)
    + rect(52, 36, 98, 28, MEMORY_LIGHT, 7)
    + rect(166, 36, 102, 28, MEMORY_DARK, 7)
    + rect(52, 76, 216, 28, MEMORY_LIGHT, 7);
  const picks = tile(46, 134, 106, 40, MEMORY, 10) + tile(168, 134, 106, 40, PAPER, 10);
  return cover('memory', 'A structured travel chronicle links Elena, Kyoto, and Brass Compass above two recall cards.',
    'Study structured traveler facts on a chronicle card, then recall the exact bound attribute.',
    'Read the traveler facts, then pick the attribute bound to the asked traveler.', 'A structured travel log card above two recall choice plates.',
    'Episodic source-binding fact memory across traveler attributes, distinct from bare word lists.',
    card + picks,
    [label(101, 50, 'ELENA', 15, MEMORY_DARK), label(217, 50, 'KYOTO', 15, PAPER), label(160, 90, 'COMPASS', 15, MEMORY_DARK),
      label(99, 154, 'KYOTO', 15, PAPER), label(221, 154, 'OSLO', 15, INK)]);
}

function changeFlicker() {
  const left = tile(24, 30, 118, 140, PAPER, 14)
    + rect(24, 30, 118, 140, 'none', 14, `stroke="${ATTENTION_DARK}" stroke-width="3"`)
    + symbol('circle', 58, 72, 24, ATTENTION) + symbol('diamond', 108, 72, 24, ATTENTION_DARK)
    + symbol('square', 58, 128, 22, ATTENTION_DARK) + symbol('triangle', 108, 128, 24, ATTENTION);
  const right = tile(178, 30, 118, 140, PAPER, 14)
    + rect(178, 30, 118, 140, 'none', 14, `stroke="${ATTENTION}" stroke-width="3"`)
    + symbol('circle', 212, 72, 24, ATTENTION) + symbol('diamond', 262, 72, 24, ATTENTION_DARK)
    + symbol('square', 212, 128, 22, ATTENTION_DARK)
    + circle(262, 128, 20, ATTENTION_LIGHT, `stroke="${ATTENTION}" stroke-width="3" stroke-dasharray="4 3"`)
    + symbol('star', 262, 128, 22, ATTENTION_DARK);
  const mask = tile(148, 74, 24, 52, ATTENTION_DARK, 6);
  return cover('attention', 'Two alternating geometric frames separated by a dark flicker mask highlight one changing star tile.',
    'Watch alternating mosaic frames separated by a brief blank flicker and tap the sole changing tile.',
    'Spot the flickering tile across frames A and B and tap it.', 'Side-by-side alternating frames divided by a central blank flicker bar.',
    'Temporal flicker change-blindness detection, distinct from static side-by-side Twin Murals.',
    left + right + mask);
}

function numberHunt() {
  const board = tile(46, 24, 228, 152, PAPER, 14)
    + rect(46, 24, 228, 152, 'none', 14, `stroke="${ATTENTION}" stroke-width="3.5"`)
    + tile(62, 40, 58, 52, ATTENTION, 10)
    + tile(131, 40, 58, 52, ATTENTION_LIGHT, 10)
    + tile(200, 40, 58, 52, ATTENTION_LIGHT, 10)
    + tile(62, 106, 58, 52, ATTENTION_LIGHT, 10)
    + tile(131, 106, 58, 52, ATTENTION_LIGHT, 10)
    + tile(200, 106, 58, 52, ATTENTION, 10);
  const link = motion('M120 66 L200 132', ATTENTION_DARK, 3.5, 'stroke-dasharray="5 4"');
  return cover('attention', 'A six-tile code board links two identical 47 twin tokens across transposed 74 decoys.',
    'Scan a code grid to find and tap the lone identical duplicate pair while dodging transposed lures.',
    'Tap both identical twin code tiles to clear the board.', 'A compact numeric code grid highlighting one diagonal matching pair.',
    'Unique duplicate-pair search with transposition decoys, distinct from single-target cancellation.',
    board + link,
    [label(91, 66, '47', 22, PAPER), label(160, 66, '74', 22, INK), label(229, 66, '41', 22, INK),
      label(91, 132, '82', 22, INK), label(160, 132, '28', 22, INK), label(229, 132, '47', 22, PAPER)]);
}

function colorMatchFast() {
  const swatch = tile(78, 18, 164, 58, SPEED, 14) + symbol('circle', 216, 47, 18, PAPER);
  const word = tile(78, 86, 164, 44, PAPER, 12) + rect(78, 86, 164, 44, 'none', 12, `stroke="${SPEED_DARK}" stroke-width="3"`);
  const btns = tile(36, 142, 114, 38, SPEED_LIGHT, 10) + tile(170, 142, 114, 38, SPEED_DARK, 10);
  return cover('speed', 'A vivid reef swatch with a corner emblem aligns above a neutral CORAL label and MATCH paddles.',
    'Judge at sprint speed whether the glowing color swatch matches the neutral color label below it.',
    'Tap MATCH or MISMATCH as fast as you can.', 'A bold color swatch above a neutral label card and dual sprint paddles.',
    'Pure non-Stroop perceptual-verbal color verification sprint, distinct from ink-conflict Stroop.',
    swatch + word + btns,
    [label(160, 108, 'CORAL', 22, INK), label(93, 161, 'NO', 17, SPEED_DARK), label(227, 161, 'MATCH', 16, PAPER)]);
}

function vowelSprint() {
  const card = tile(66, 22, 188, 96, PAPER, 16)
    + rect(66, 22, 188, 96, 'none', 16, `stroke="${SPEED}" stroke-width="4"`)
    + rect(94, 32, 132, 22, SPEED_LIGHT, 7);
  const btns = tile(32, 136, 118, 42, SPEED, 12) + tile(170, 136, 118, 42, SPEED_DARK, 12);
  return cover('speed', 'A flashing rune card displays CRISP under a REAL/FAKE banner above dual lexical sprint paddles.',
    'Classify surging letters as Vowel or Consonant and rapid tokens as Real or Fake English words.',
    'Tap the matching classification paddle instantaneously.', 'A bold lexical rune card above wide dual classification paddles.',
    'Orthographic vowel/consonant and Meyer-Schvaneveldt lexical decision speed sprint.',
    card + btns,
    [label(160, 43, 'LEXICAL', 13, SPEED_DARK), label(160, 86, 'CRISP', 32, INK),
      label(91, 157, 'REAL', 18, PAPER), label(229, 157, 'FAKE', 18, PAPER)]);
}

export const SCENES = {
  memory: memory(),
  'memory-card-flip': cardFlip(),
  'memory-color-chord': colorChord(),
  'memory-digit-span': digitSpan(),
  'memory-grid-recall': gridRecall(),
  'memory-missing-item': missingItem(),
  'memory-nback-pulse': nbackPulse(),
  'memory-pair-recall': pairRecall(),
  'memory-path-trace': pathTrace(),
  'memory-prospective-cue': cueKeeper(),
  'memory-spatial-order': spatialOrder(),
  'memory-story-facts': storyFacts(),
  'memory-word-list': wordList(),
  'attention-change-flicker': changeFlicker(),
  'attention-dual-signal': dualSignal(),
  'attention-flanker-arrows': flankerArrows(),
  'attention-focus-filter': focusFilter(),
  'attention-letter-cancel': letterCancel(),
  'attention-number-hunt': numberHunt(),
  'attention-rapid-count': rapidCount(),
  'attention-spot-diff': spotDiff(),
  'attention-sustained-vigilance': signalWatch(),
  'attention-symbol-tracker': symbolTracker(),
  'attention-trail-connect': trailConnect(),
  'attention-visual-search': visualSearch(),
  'speed-arrow-reflex': arrowReflex(),
  'speed-category-dash': categoryDash(),
  'speed-color-match-fast': colorMatchFast(),
  'speed-high-low': highLow(),
  'speed-mirror-tap': mirrorTap(),
  'speed-order-sweep': orderSweep(),
  'speed-pair-snap': pairSnap(),
  'speed-parity-dash': parityDash(),
  'speed-symbol-match': symbolMatch(),
  'speed-vowel-sprint': vowelSprint(),
};
