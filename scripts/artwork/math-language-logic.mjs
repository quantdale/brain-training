/** Mechanic-first Math, Language and Logic art; labels are native overlays. */
import {
  INK, PAPER, PIGMENTS, arrow, circle, disc, label, line, path, rect, scene, symbol, tile,
} from './primitives.mjs';

/** Opaque narrow paper edging preserves action cues on both app themes. */
function edgedArrow(x1, y1, x2, y2, color, width = 4) {
  return arrow(x1, y1, x2, y2, PAPER, width + 3)
    + arrow(x1, y1, x2, y2, color, width);
}

function edgedPath(d, color, width = 3) {
  return path(d, 'none', PAPER, width + 3)
    + path(d, 'none', color, width);
}

function equationBuilder() {
  const [blue, pale, deep] = PIGMENTS.math;
  return scene(
    disc(160, 49, 27, blue)
    + arrow(160, 109, 160, 84, deep, 4)
    + tile(30, 113, 260, 55, pale, 13)
    + tile(38, 118, 49, 43, PAPER, 9)
    + tile(135, 118, 49, 43, PAPER, 9)
    + tile(233, 118, 49, 43, PAPER, 9),
    [
      label(160, 47, '12', 32, PAPER),
      label(62, 138, '3', 30), label(111, 138, '+', 27, deep),
      label(160, 138, '4', 30), label(209, 138, '+', 27, deep),
      label(257, 138, '5', 30),
    ],
  );
}

function fastMath() {
  const [blue, pale, deep] = PIGMENTS.math;
  let svg = tile(76, 24, 168, 150, blue, 18)
    + rect(89, 38, 142, 54, PAPER, 9);
  const labels = [label(160, 64, '7 + 5 = ?', 27)];
  [1, 2, 3, 4, 5, 6].forEach((value, index) => {
    const x = 89 + (index % 3) * 50;
    const y = 105 + Math.floor(index / 3) * 34;
    svg += tile(x, y, 42, 25, index === 1 ? pale : PAPER, 6);
    labels.push(label(x + 21, y + 11, String(value), 20, deep));
  });
  // A small stopwatch is subordinate to the calculator's answer-entry face.
  svg += rect(248, 28, 13, 8, deep, 3)
    + disc(254, 59, 25, PAPER)
    + circle(254, 59, 20, pale)
    + line(254, 59, 254, 44, deep, 3)
    + line(254, 59, 265, 63, deep, 3);
  return scene(svg, labels);
}

function missingOperator() {
  const [blue, pale, deep] = PIGMENTS.math;
  const svg = tile(22, 51, 276, 76, PAPER, 15)
    + rect(75, 60, 48, 56, pale, 9, `stroke="${deep}" stroke-width="2" stroke-dasharray="5 5"`)
    + arrow(99, 140, 99, 120, deep, 3)
    + tile(75, 141, 48, 35, blue, 9);
  return scene(svg, [
    label(48, 88, '8', 34),
    label(99, 88, '?', 30, deep),
    label(149, 88, '2', 34),
    label(184, 88, '=', 28),
    label(247, 88, '16', 34),
    label(99, 157, '×', 29, PAPER),
  ]);
}

function wordChain() {
  const [cyan, pale, deep] = PIGMENTS.language;
  // The final letter feeds the next word's first letter. A descending chain
  // silhouette keeps this separate from a sentence's single assembly rail.
  const svg = path('M109 51 Q150 51 150 73', 'none', deep, 4)
    + arrow(150, 66, 150, 74, deep, 3)
    + path('M210 102 Q251 102 251 124', 'none', deep, 4)
    + arrow(251, 117, 251, 125, deep, 3)
    + tile(22, 27, 88, 46, PAPER, 11)
    + tile(116, 78, 94, 46, pale, 11)
    + tile(201, 129, 98, 46, PAPER, 11)
    + rect(80, 61, 16, 4, cyan, 2)
    + rect(127, 112, 16, 4, cyan, 2)
    + rect(182, 112, 16, 4, deep, 2)
    + rect(209, 163, 15, 4, deep, 2);
  return scene(svg, [
    label(66, 48, 'CAT', 26, INK),
    label(163, 99, 'TREE', 24, deep),
    label(250, 150, 'EAGLE', 22, INK),
  ]);
}

function numberLine() {
  const [blue, pale, deep] = PIGMENTS.math;
  let svg = tile(25, 93, 270, 42, pale, 8)
    + line(43, 103, 278, 103, deep, 3);
  for (let index = 0; index <= 10; index += 1) {
    const x = 43 + index * 23.5;
    svg += line(x, 103, x, index % 5 === 0 ? 124 : 116, deep, index % 5 === 0 ? 3 : 2);
  }
  svg += tile(105, 25, 65, 39, blue, 9)
    + path('M127 79 L137 96 L147 79Z', deep, deep, 2)
    + circle(137, 77, 13, PAPER, `stroke="${deep}" stroke-width="3"`)
    + tile(28, 137, 31, 29, PAPER, 6)
    + tile(249, 137, 50, 29, PAPER, 6)
    + edgedArrow(111, 165, 166, 165, deep, 3);
  return scene(svg, [
    label(137, 43, '40', 28, PAPER),
    label(43, 150, '0', 22, deep), label(278, 150, '100', 22, deep),
  ]);
}

function valueOrder() {
  const [blue, pale, deep] = PIGMENTS.math;
  return scene(
    tile(32, 127, 66, 45, pale, 10)
    + tile(119, 91, 82, 81, blue, 10)
    + tile(222, 49, 66, 123, deep, 10)
    + edgedArrow(48, 107, 263, 27, deep, 4),
    [
      label(65, 148, '3', 31, deep),
      label(160, 129, '2 × 4', 25, PAPER),
      label(255, 89, '12', 33, PAPER),
    ],
  );
}

function contextFit() {
  const [cyan, pale, deep] = PIGMENTS.language;
  return scene(
    tile(29, 22, 249, 101, PAPER, 13)
    + rect(115, 76, 118, 38, pale, 7, `stroke="${deep}" stroke-width="2" stroke-dasharray="5 5"`)
    + arrow(219, 132, 196, 119, deep, 3)
    + tile(172, 135, 105, 39, cyan, 9),
    [
      label(140, 47, 'Birds build', 27),
      label(74, 94, 'their', 26),
      label(174, 94, '?', 28, deep),
      label(224, 153, 'nests', 25, PAPER),
    ],
  );
}

function sentenceBuilder() {
  const [cyan, pale, deep] = PIGMENTS.language;
  return scene(
    tile(29, 28, 66, 43, PAPER, 9)
    + tile(111, 28, 93, 43, pale, 9)
    + tile(222, 28, 69, 43, PAPER, 9)
    // Complete before/after rows show whole-sentence reordering, rather than
    // another single-word gap. Crossing routes move two shuffled word chips.
    + edgedPath('M62 80 C62 107 253 85 253 116', deep, 3)
    + edgedArrow(253, 109, 253, 118, deep, 3)
    + edgedPath('M156 80 Q107 86 77 116', deep, 3)
    + edgedArrow(84, 109, 77, 117, deep, 3)
    + rect(23, 122, 274, 54, pale, 12)
    + tile(27, 125, 91, 44, cyan, 9)
    + tile(133, 125, 66, 44, cyan, 9)
    + tile(214, 125, 77, 44, cyan, 9),
    [
      label(62, 48, 'fly', 25), label(157, 48, 'Birds', 25, deep), label(256, 48, 'can', 25),
      label(72, 145, 'Birds', 25, PAPER), label(166, 145, 'can', 25, PAPER),
      label(252, 145, 'fly', 25, PAPER),
    ],
  );
}

function wordMatch() {
  const [cyan, pale, deep] = PIGMENTS.language;
  return scene(
    path('M47 120 L33 150 L77 122Z', pale, pale, 1)
    + path('M244 122 L281 150 L267 120Z', cyan, cyan, 1)
    + tile(22, 54, 123, 75, pale, 18)
    + tile(175, 54, 123, 75, cyan, 18),
    [
      label(83, 89, 'happy', 27, deep), label(160, 89, '=', 28, deep),
      label(236, 89, 'glad', 29, PAPER),
    ],
  );
}

function wordScramble() {
  const [cyan, pale, deep] = PIGMENTS.language;
  const letters = [
    { x: 29, y: 35, text: 'V' }, { x: 83, y: 49, text: 'R' },
    { x: 138, y: 29, text: 'R' }, { x: 193, y: 48, text: 'E' },
    { x: 247, y: 36, text: 'I' },
  ];
  return scene(
    letters.map(({ x, y }, index) => tile(x, y, 44, 47, index % 2 ? pale : PAPER, 8)).join('')
    + arrow(160, 100, 160, 117, deep, 4)
    + tile(82, 128, 156, 44, cyan, 10),
    [
      ...letters.map(({ x, y, text }) => label(x + 22, y + 22, text, 28, deep)),
      label(160, 148, 'RIVER', 29, PAPER),
    ],
  );
}

function codeCracker() {
  const [teal, pale, deep] = PIGMENTS.logic;
  let svg = tile(25, 28, 270, 145, pale, 17)
    + rect(47, 43, 185, 36, deep, 9);
  const colors = ['#E87837', '#4D8DE4', '#E5AE23', teal];
  colors.forEach((color, index) => {
    const x = 62 + index * 46;
    svg += circle(x + 8, 61, 8, PAPER, 'opacity=".3"')
      + disc(x, 119, 16, color);
  });
  svg += circle(253, 106, 7, deep)
    + circle(274, 106, 7, PAPER, `stroke="${deep}" stroke-width="2"`)
    + circle(253, 130, 7, pale, `stroke="${deep}" stroke-width="1" opacity=".3"`)
    + circle(274, 130, 7, pale, `stroke="${deep}" stroke-width="1" opacity=".3"`);
  return scene(svg);
}

function cup(x, y, color) {
  return path(`M${x - 8} ${y - 8} H${x + 6} V${y + 4} Q${x + 6} ${y + 10} ${x - 1} ${y + 10} Q${x - 8} ${y + 10} ${x - 8} ${y + 4}Z`, 'none', color, 2.5)
    + path(`M${x + 6} ${y - 5} Q${x + 17} ${y - 5} ${x + 11} ${y + 4} H${x + 6}`, 'none', color, 2.5);
}

function deductionTable() {
  const [teal, pale, deep] = PIGMENTS.logic;
  let svg = tile(25, 25, 193, 149, PAPER, 11)
    + rect(28, 28, 187, 33, pale, 8)
    + line(73, 29, 73, 168, deep, 1.5)
    + line(143, 29, 143, 168, deep, 1.5)
    + symbol('triangle', 109, 45, 19, deep)
    + cup(175, 43, deep);
  [62, 98, 134].forEach((y) => { svg += line(29, y, 214, y, deep, 1.5); });
  svg += rect(147, 138, 66, 31, teal, 5)
    + tile(221, 65, 76, 78, pale, 10)
    + symbol('triangle', 258, 117, 22, deep)
    + line(244, 127, 272, 104, deep, 3);
  return scene(svg, [
    label(50, 79, 'A', 23, deep), label(50, 115, 'B', 23, deep), label(50, 151, 'C', 23, deep),
    label(109, 79, '?', 23, deep), label(179, 79, '?', 23, deep),
    label(109, 115, '?', 23, deep), label(179, 115, '?', 23, deep),
    label(109, 151, '?', 23, deep), label(179, 151, '?', 26, PAPER),
    label(258, 84, 'A', 24, deep),
  ]);
}

function nextSequence() {
  const [teal, , deep] = PIGMENTS.logic;
  let svg = '';
  for (let index = 0; index < 3; index += 1) {
    const x = 47.5 + index * 75;
    svg += edgedPath(`M${x} 69 Q${x + 37.5} 21 ${x + 75} 69`, deep, 3)
      + edgedArrow(x + 69, 60, x + 75, 69, deep, 3);
  }
  const values = ['2', '4', '8', '?'];
  values.forEach((_, index) => { svg += tile(20 + index * 75, 80, 55, 62, index === 3 ? teal : PAPER, 11); });
  return scene(svg, values.map((value, index) => label(47.5 + index * 75, 108, value, 34, index === 3 ? PAPER : deep)));
}

function orderPath() {
  const [teal, pale, deep] = PIGMENTS.logic;
  const svg = edgedArrow(88, 60, 134, 84, deep, 4)
    + edgedArrow(186, 85, 232, 61, deep, 4)
    + disc(64, 48, 24, PAPER)
    + disc(160, 99, 24, pale)
    + disc(257, 48, 24, PAPER)
    + tile(43, 143, 66, 31, PAPER, 7)
    + tile(127, 143, 66, 31, pale, 7)
    + tile(211, 143, 66, 31, teal, 7);
  return scene(svg, [
    label(64, 46, 'A', 29, deep), label(160, 97, 'B', 29, deep), label(257, 46, 'C', 29, deep),
    label(76, 157, 'A', 23, deep), label(160, 157, 'B', 23, deep), label(244, 157, '?', 25, PAPER),
  ]);
}

function ruleGrid() {
  const [teal, pale, deep] = PIGMENTS.logic;
  // A true 3×3 Latin square: its center must be 3 because both crossing
  // constraints contain 1 and 2. This grid carries a real deduction.
  const values = [[1, 2, 3], [2, '?', 1], [3, 1, 2]];
  let svg = rect(69, 75, 184, 51, pale, 9)
    + rect(135, 23, 50, 153, pale, 9);
  const labels = [];
  values.forEach((row, rowIndex) => row.forEach((value, colIndex) => {
    const x = 77 + colIndex * 59;
    const y = 25 + rowIndex * 51;
    const asked = rowIndex === 1 && colIndex === 1;
    svg += tile(x, y, 48, 44, asked ? teal : PAPER, 7);
    labels.push(label(x + 24, y + 20, String(value), asked ? 32 : 28, asked ? PAPER : deep));
  }));
  return scene(svg, labels);
}

function brevityTrim() {
  const [cyan, pale, deep] = PIGMENTS.language;
  const strike = '#E11D48';
  // Three word pills where the middle redundant filler is struck through and
  // trimmed out, letting the outer two tighten into a crisp two-word phrase.
  const svg = tile(20, 34, 80, 44, PAPER, 11)
    + tile(112, 30, 96, 48, '#E0F2FE', 11)
    + rect(112, 30, 96, 48, 'none', 11, `stroke="${deep}" stroke-width="2.5" stroke-dasharray="5 4"`)
    + rect(118, 52, 84, 5, strike, 2.5)
    + tile(220, 34, 80, 44, PAPER, 11)
    + edgedArrow(90, 92, 118, 120, deep, 3)
    + edgedArrow(230, 92, 202, 120, deep, 3)
    + rect(58, 124, 204, 54, pale, 13)
    + tile(66, 129, 88, 44, cyan, 10)
    + tile(166, 129, 88, 44, cyan, 10);
  return scene(svg, [
    label(60, 56, 'plan', 22, INK),
    label(160, 54, 'really', 20, '#64748B'),
    label(260, 56, 'now', 22, INK),
    label(110, 151, 'plan', 23, PAPER),
    label(210, 151, 'now', 23, PAPER),
  ]);
}

function wordConnections() {
  const [teal, pale, deep] = PIGMENTS.logic;
  // A 2x4 tile board where four linked words resolve upward into one solved
  // teal category banner.
  let svg = tile(24, 22, 272, 46, teal, 12)
    + [0, 1, 2, 3].map((i) => circle(44 + i * 11, 45, 3, pale)).join('')
    + [0, 1, 2, 3].map((i) => circle(243 + i * 11, 45, 3, pale)).join('')
    + edgedArrow(160, 88, 160, 73, deep, 3);
  const selected = new Map([
    [0, 'TIDE'],
    [2, 'KELP'],
    [5, 'REEF'],
    [7, 'WAVE'],
  ]);
  const labels = [label(160, 45, 'OCEAN', 22, PAPER)];
  for (let i = 0; i < 8; i += 1) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const x = 24 + col * 70;
    const y = 94 + row * 46;
    const word = selected.get(i);
    if (word) {
      svg += tile(x, y, 62, 36, pale, 8)
        + rect(x, y, 62, 36, 'none', 8, `stroke="${deep}" stroke-width="2.5"`);
      labels.push(label(x + 31, y + 18, word, 15, deep));
    } else {
      svg += tile(x, y, 62, 36, PAPER, 8)
        + rect(x + 12, y + 15, 38, 6, '#CBD5E1', 3);
    }
  }
  return scene(svg, labels);
}

function dealHunter() {
  const [blue, pale, deep] = PIGMENTS.math;
  // Two facing retail discount tags ($80 -25% = $60 vs $70 -10% = $63) with
  // the mathematically better deal crowned by a BEST highlight.
  const svg = rect(22, 42, 122, 128, deep, 16)
    + tile(26, 46, 114, 120, PAPER, 13)
    + circle(44, 62, 6, pale, `stroke="${deep}" stroke-width="2.5"`)
    + rect(40, 116, 86, 34, blue, 9)
    + tile(46, 20, 74, 30, blue, 9)
    + disc(160, 108, 17, pale)
    + tile(178, 52, 114, 114, PAPER, 13)
    + rect(178, 52, 114, 114, 'none', 13, `stroke="${pale}" stroke-width="2.5"`)
    + circle(274, 68, 6, '#DBEAFE', `stroke="${blue}" stroke-width="2"`)
    + rect(192, 118, 86, 32, '#DBEAFE', 9);
  return scene(svg, [
    label(83, 35, 'BEST', 17, PAPER),
    label(88, 92, '$80', 30, INK),
    label(83, 133, '-25%', 21, PAPER),
    label(160, 108, 'VS', 14, deep),
    label(230, 94, '$70', 28, deep),
    label(235, 134, '-10%', 20, deep),
  ]);
}

function identity(domain, concept, mechanic, interaction, object, distinction, artwork) {
  return { domain, concept, mechanic, interaction, object, distinction, ...artwork };
}

function fractionCompare() {
  const [blue, pale, deep] = PIGMENTS.math;
  const beam = line(54, 118, 266, 86, deep, 6)
    + path('M140 168 L160 104 L180 168 Z', blue, deep, 2)
    + disc(160, 102, 10, pale);
  const leftPan = tile(30, 48, 86, 62, PAPER, 14) + rect(30, 48, 86, 62, 'none', 14, `stroke="${blue}" stroke-width="3"`);
  const rightPan = tile(204, 24, 86, 62, pale, 14) + rect(204, 24, 86, 62, 'none', 14, `stroke="${deep}" stroke-width="3"`);
  return scene(beam + leftPan + rightPan, [
    label(73, 79, '5/8', 28, INK),
    label(247, 55, '60%', 25, deep),
    label(160, 152, '>', 24, PAPER),
  ]);
}

function makeSum() {
  const [blue, pale, deep] = PIGMENTS.math;
  const target = disc(160, 44, 28, deep);
  const nums = [4, 7, 9, 11, 6, 3];
  const active = new Set([0, 3]);
  let tiles = '';
  const labels = [label(160, 44, '15', 28, PAPER)];
  nums.forEach((n, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = 58 + col * 72;
    const y = 88 + row * 48;
    tiles += tile(x, y, 60, 38, active.has(idx) ? blue : idx === 1 ? pale : PAPER, 10);
    labels.push(label(x + 30, y + 19, String(n), 22, active.has(idx) ? PAPER : INK));
  });
  return scene(target + tiles, labels);
}

function synonymSnap() {
  const [cyan, pale, deep] = PIGMENTS.language;
  const scroll = tile(46, 22, 228, 74, PAPER, 16)
    + rect(46, 22, 228, 74, 'none', 16, `stroke="${cyan}" stroke-width="3.5"`)
    + rect(108, 30, 104, 20, pale, 8);
  const opts = tile(32, 114, 120, 32, cyan, 10)
    + tile(168, 114, 120, 32, PAPER, 10)
    + tile(32, 154, 120, 32, PAPER, 10)
    + tile(168, 154, 120, 32, PAPER, 10);
  return scene(scroll + opts, [
    label(160, 40, 'SYNONYM', 12, deep),
    label(160, 72, 'SWIFT', 28, INK),
    label(92, 130, 'RAPID', 16, PAPER),
    label(228, 130, 'DULL', 16, INK),
    label(92, 170, 'LATE', 16, INK),
    label(228, 170, 'WEAK', 16, INK),
  ]);
}

function analogyBridge() {
  const [cyan, pale, deep] = PIGMENTS.language;
  const topRow = tile(26, 30, 106, 48, PAPER, 12) + edgedArrow(136, 54, 184, 54, deep, 4) + tile(188, 30, 106, 48, pale, 12);
  const botRow = tile(26, 118, 106, 48, PAPER, 12) + edgedArrow(136, 142, 184, 142, cyan, 4) + tile(188, 118, 106, 48, cyan, 12);
  const arch = edgedPath('M79 82 Q160 100 241 82', deep, 3);
  return scene(topRow + botRow + arch, [
    label(79, 54, 'KEY', 21, INK),
    label(241, 54, 'LOCK', 21, deep),
    label(79, 142, 'OAR', 21, INK),
    label(241, 142, '?', 28, PAPER),
  ]);
}

function balanceScale() {
  const [teal, pale, deep] = PIGMENTS.logic;
  const row1 = tile(28, 26, 264, 44, PAPER, 12)
    + symbol('diamond', 66, 48, 26, teal)
    + symbol('diamond', 132, 48, 26, teal);
  const row2 = tile(28, 82, 264, 44, pale, 12)
    + symbol('diamond', 66, 104, 26, teal)
    + symbol('triangle', 132, 104, 26, deep);
  const ask = tile(78, 138, 164, 42, deep, 12)
    + symbol('triangle', 124, 159, 26, PAPER);
  return scene(row1 + row2 + ask, [
    label(99, 48, '+', 24, INK), label(184, 48, '= 8', 24, INK),
    label(99, 104, '+', 24, INK), label(184, 104, '= 11', 24, INK),
    label(184, 159, '= ?', 24, PAPER),
  ]);
}

function truthKnights() {
  const [teal, pale, deep] = PIGMENTS.logic;
  const leftKeep = disc(78, 66, 30, teal) + tile(28, 108, 106, 56, PAPER, 12) + rect(28, 108, 106, 56, 'none', 12, `stroke="${teal}" stroke-width="3"`);
  const rightKeep = disc(242, 66, 30, deep) + tile(186, 108, 106, 56, pale, 12) + rect(186, 108, 106, 56, 'none', 12, `stroke="${deep}" stroke-width="3"`);
  const gate = line(144, 66, 176, 66, deep, 3.5) + circle(160, 66, 14, PAPER, `stroke="${deep}" stroke-width="3"`);
  return scene(leftKeep + rightKeep + gate, [
    label(78, 66, 'A', 26, PAPER),
    label(242, 66, 'B', 26, PAPER),
    label(160, 66, '?', 20, deep),
    label(81, 136, 'TRUTH', 17, teal),
    label(239, 136, 'TRICK', 17, deep),
  ]);
}

function percentTip() {
  const [blue, pale, deep] = PIGMENTS.math;
  const receipt = tile(56, 18, 208, 108, PAPER, 14)
    + rect(56, 18, 208, 108, 'none', 14, `stroke="${blue}" stroke-width="3.5"`)
    + line(74, 74, 246, 74, pale, 3)
    + rect(184, 34, 62, 28, pale, 8);
  const opts = tile(42, 138, 108, 40, blue, 10) + tile(170, 138, 108, 40, PAPER, 10);
  return scene(receipt + opts, [
    label(118, 48, '$40', 26, INK), label(215, 48, '+15%', 16, deep),
    label(160, 100, 'TOTAL = ?', 20, deep),
    label(96, 158, '$46', 22, PAPER), label(224, 158, '$44', 22, INK),
  ]);
}

function clockDelta() {
  const [blue, pale, deep] = PIGMENTS.math;
  const face = disc(106, 100, 62, PAPER)
    + circle(106, 100, 56, 'none', `stroke="${blue}" stroke-width="4"`)
    + line(106, 100, 106, 60, deep, 5)
    + line(106, 100, 136, 100, blue, 4)
    + disc(106, 100, 6, deep);
  const delta = tile(192, 34, 98, 46, pale, 12);
  const ans = tile(192, 114, 98, 52, blue, 12);
  const arr = edgedArrow(241, 84, 241, 110, deep, 4);
  return scene(face + delta + ans + arr, [
    label(241, 57, '+45m', 21, deep), label(241, 140, '3:45', 24, PAPER),
  ]);
}

function factorCraft() {
  const [blue, pale, deep] = PIGMENTS.math;
  const target = disc(160, 50, 30, deep);
  const gears = tile(46, 104, 68, 62, blue, 14)
    + tile(126, 104, 68, 62, PAPER, 14)
    + tile(206, 104, 68, 62, blue, 14);
  const link = edgedPath('M80 102 L144 74 M240 102 L176 74', blue, 3.5);
  return scene(link + target + gears, [
    label(160, 50, '42', 28, PAPER),
    label(80, 135, '6', 28, PAPER), label(160, 135, '5', 28, INK), label(240, 135, '7', 28, PAPER),
  ]);
}

function unitConvert() {
  const [blue, pale, deep] = PIGMENTS.math;
  const left = tile(24, 34, 114, 66, PAPER, 14)
    + rect(24, 34, 114, 66, 'none', 14, `stroke="${blue}" stroke-width="3.5"`);
  const right = tile(182, 34, 114, 66, blue, 14);
  const arr = edgedArrow(142, 67, 178, 67, deep, 4);
  const ruler = tile(36, 126, 248, 44, pale, 10)
    + [0, 1, 2, 3, 4, 5].map((i) => line(56 + i * 40, 126, 56 + i * 40, 146, deep, 3)).join('');
  return scene(left + right + arr + ruler, [
    label(81, 67, '2.5 km', 22, INK), label(239, 67, '2500 m', 20, PAPER),
  ]);
}

function oddWord() {
  const [cyan, pale, deep] = PIGMENTS.language;
  const cards = tile(30, 32, 122, 58, PAPER, 12)
    + tile(168, 32, 122, 58, PAPER, 12)
    + tile(30, 110, 122, 58, PAPER, 12)
    + tile(168, 110, 122, 58, cyan, 12)
    + rect(168, 110, 122, 58, 'none', 12, `stroke="${deep}" stroke-width="3.5"`);
  return scene(cards, [
    label(91, 61, 'OAK', 20, INK), label(229, 61, 'PINE', 20, INK),
    label(91, 139, 'CEDAR', 19, INK), label(229, 139, 'QUARTZ', 18, PAPER),
  ]);
}

function rootCraft() {
  const [cyan, pale, deep] = PIGMENTS.language;
  const root = tile(82, 24, 156, 54, deep, 14);
  const stem = edgedPath('M160 80 L94 114 M160 80 L226 114', cyan, 3.5);
  const left = tile(28, 118, 126, 54, pale, 12);
  const right = tile(166, 118, 126, 54, cyan, 12);
  return scene(stem + root + left + right, [
    label(160, 51, 'CHRON-', 23, PAPER),
    label(91, 145, 'TIME', 20, deep), label(229, 145, 'CLOCK', 19, PAPER),
  ]);
}

function grammarPolish() {
  const [cyan, pale, deep] = PIGMENTS.language;
  const draft = tile(28, 26, 264, 58, PAPER, 14)
    + rect(28, 26, 264, 58, 'none', 14, `stroke="${deep}" stroke-width="2.5" stroke-dasharray="6 4"`);
  const fix = tile(28, 114, 264, 58, cyan, 14);
  const arr = edgedArrow(160, 88, 160, 112, deep, 4);
  return scene(draft + fix + arr, [
    label(160, 55, 'THEY WAS LATE', 19, deep),
    label(160, 143, 'THEY WERE LATE', 19, PAPER),
  ]);
}

function idiomSense() {
  const [cyan, pale, deep] = PIGMENTS.language;
  const lantern = tile(46, 22, 228, 68, pale, 16)
    + rect(46, 22, 228, 68, 'none', 16, `stroke="${cyan}" stroke-width="3.5"`);
  const meaning = tile(46, 118, 228, 56, cyan, 14);
  const arr = edgedArrow(160, 92, 160, 116, deep, 4);
  return scene(lantern + meaning + arr, [
    label(160, 56, 'BREAK THE ICE', 20, deep),
    label(160, 146, 'EASE TENSION', 19, PAPER),
  ]);
}

function vennProbe() {
  const [teal, pale, deep] = PIGMENTS.logic;
  const bg = tile(28, 20, 264, 160, PAPER, 16);
  const left = circle(124, 100, 56, pale, `stroke="${teal}" stroke-width="4"`);
  const right = circle(196, 100, 56, 'none', `stroke="${deep}" stroke-width="4"`);
  const center = disc(160, 100, 18, teal);
  return scene(bg + left + right + center, [
    label(96, 100, 'A', 22, deep), label(224, 100, 'B', 22, deep), label(160, 100, '6', 20, PAPER),
  ]);
}

function syllogismCheck() {
  const [teal, pale, deep] = PIGMENTS.logic;
  const p1 = tile(30, 20, 260, 38, PAPER, 10);
  const p2 = tile(30, 68, 260, 38, pale, 10);
  const gate = tile(44, 128, 106, 46, teal, 12) + tile(170, 128, 106, 46, deep, 12);
  return scene(p1 + p2 + gate, [
    label(160, 39, 'ALL A ARE B', 18, INK),
    label(160, 87, 'ALL B ARE C', 18, deep),
    label(97, 151, 'VALID', 17, PAPER), label(223, 151, 'INVALID', 16, PAPER),
  ]);
}

function matrixPattern() {
  const [teal, pale, deep] = PIGMENTS.logic;
  const board = tile(72, 18, 176, 164, PAPER, 14)
    + rect(72, 18, 176, 164, 'none', 14, `stroke="${deep}" stroke-width="3"`);
  const shapes = ['circle', 'triangle', 'diamond', 'triangle', 'diamond', 'circle', 'diamond', 'circle'];
  let cells = '';
  for (let i = 0; i < 9; i++) {
    const x = 86 + (i % 3) * 52;
    const y = 30 + Math.floor(i / 3) * 48;
    if (i === 8) {
      cells += tile(x, y, 42, 40, teal, 8);
    } else {
      cells += rect(x, y, 42, 40, pale, 8) + symbol(shapes[i], x + 21, y + 20, 22, i % 2 === 0 ? teal : deep);
    }
  }
  return scene(board + cells, [label(211, 146, '?', 24, PAPER)]);
}

function circuitSwitch() {
  const [teal, pale, deep] = PIGMENTS.logic;
  const sw1 = tile(26, 42, 54, 38, teal, 10);
  const sw2 = tile(26, 120, 54, 38, PAPER, 10) + rect(26, 120, 54, 38, 'none', 10, `stroke="${deep}" stroke-width="3"`);
  const wires = edgedPath('M80 61 H126 V84 M80 139 H126 V116 M192 100 H236', deep, 4);
  const gate = tile(126, 70, 68, 60, pale, 12) + rect(126, 70, 68, 60, 'none', 12, `stroke="${teal}" stroke-width="3.5"`);
  const bulb = disc(264, 100, 26, teal) + circle(264, 100, 14, PAPER);
  return scene(wires + sw1 + sw2 + gate + bulb, [
    label(53, 61, 'ON', 15, PAPER), label(53, 139, 'OFF', 14, deep), label(160, 100, 'OR', 20, deep),
  ]);
}

function ratioMix() {
  const [blue, pale, deep] = PIGMENTS.math;
  const vialA = tile(46, 36, 56, 108, PAPER, 12) + rect(54, 72, 40, 64, blue, 6);
  const vialB = tile(118, 36, 56, 108, PAPER, 12) + rect(126, 52, 40, 84, pale, 6);
  const arr = edgedArrow(180, 90, 212, 90, deep, 4);
  const out = tile(218, 48, 74, 84, deep, 14);
  return scene(vialA + vialB + arr + out, [
    label(74, 162, '2', 20, deep), label(146, 162, '3', 20, deep), label(255, 90, '15', 26, PAPER),
  ]);
}

function medianMean() {
  const [blue, pale, deep] = PIGMENTS.math;
  const badge = tile(92, 18, 136, 34, deep, 10);
  const stones = [4, 7, 10, 11].map((n, i) => tile(32 + i * 68, 72, 56, 52, i === 1 ? blue : PAPER, 10)).join('');
  const beam = line(40, 144, 280, 144, deep, 4) + symbol('triangle', 160, 162, 24, blue);
  return scene(badge + stones + beam, [
    label(160, 35, 'MEDIAN', 16, PAPER),
    label(60, 98, '4', 24, INK), label(128, 98, '7', 24, PAPER), label(196, 98, '10', 22, INK), label(264, 98, '11', 22, INK),
  ]);
}

function compoundForge() {
  const [cyan, pale, deep] = PIGMENTS.language;
  const clues = tile(26, 26, 82, 46, PAPER, 10) + tile(119, 26, 82, 46, PAPER, 10) + tile(212, 26, 82, 46, PAPER, 10);
  const rails = edgedPath('M67 74 L160 116 M160 74 L160 116 M253 74 L160 116', deep, 3.5);
  const hub = tile(94, 118, 132, 54, cyan, 14);
  return scene(rails + clues + hub, [
    label(67, 49, 'TOOTH', 14, INK), label(160, 49, 'PAINT', 14, INK), label(253, 49, 'HAIR', 14, INK),
    label(160, 145, 'BRUSH', 22, PAPER),
  ]);
}

function prefixSense() {
  const [cyan, pale, deep] = PIGMENTS.language;
  const pre = tile(30, 44, 84, 58, cyan, 12);
  const base = tile(134, 44, 156, 58, PAPER, 12) + rect(134, 44, 156, 58, 'none', 12, `stroke="${deep}" stroke-width="3"`);
  const result = tile(56, 124, 208, 48, pale, 12);
  return scene(pre + base + result, [
    label(72, 73, 'IM-', 22, PAPER), label(124, 73, '+', 22, deep), label(212, 73, 'POSSIBLE', 18, INK),
    label(160, 148, 'IMPOSSIBLE', 19, deep),
  ]);
}

function setTrio() {
  const [teal, pale, deep] = PIGMENTS.logic;
  const c1 = tile(26, 36, 78, 124, PAPER, 12) + rect(26, 36, 78, 124, 'none', 12, `stroke="${teal}" stroke-width="3"`)
    + symbol('diamond', 65, 98, 28, teal);
  const c2 = tile(121, 36, 78, 124, PAPER, 12) + rect(121, 36, 78, 124, 'none', 12, `stroke="${deep}" stroke-width="3"`)
    + symbol('circle', 160, 76, 22, deep) + symbol('circle', 160, 120, 22, deep);
  const c3 = tile(216, 36, 78, 124, teal, 12);
  return scene(c1 + c2 + c3, [label(255, 98, '?', 34, PAPER)]);
}

function rankOrder() {
  const [teal, pale, deep] = PIGMENTS.logic;
  const bars = tile(46, 114, 54, 62, pale, 10)
    + tile(133, 76, 54, 100, teal, 10)
    + tile(220, 36, 54, 140, deep, 10);
  const clue = tile(36, 18, 144, 34, PAPER, 8) + rect(36, 18, 144, 34, 'none', 8, `stroke="${teal}" stroke-width="2.5"`);
  return scene(bars + clue, [
    label(108, 35, 'C > B > A', 16, INK),
    label(73, 145, 'A', 22, deep), label(160, 126, 'B', 22, PAPER), label(247, 106, 'C', 22, PAPER),
  ]);
}

export const SCENES = {
  'math-clock-delta': identity('math',
    'A crisp brass analog clock pairs with a +45m interval badge pointing to the shifted 3:45 time.',
    'Read an analog clock face and add or subtract time deltas across 12-hour boundaries.',
    'Compute the shifted time and tap the matching digital option.',
    'A circular analog clock face beside a time-delta badge and destination readout.',
    'Modular analog clock arithmetic, distinct from bare calculation or café percentages.', clockDelta()),
  'math-deal-hunter': identity('math',
    'Two facing price tags compare $80 -25% against $70 -10%, with BEST highlighting the better value.',
    'Evaluate competing price, bundle and percentage discount tags to choose the lower effective cost.',
    'Inspect both deals and tap the tag with the better net price before the timer runs out.',
    'Two facing discount tags separated by a VS medallion, with one crowned BEST.',
    'Real-world percentage and bundle value comparison, rather than bare equation entry or magnitude ranking.', dealHunter()),
  'math-equation-builder': identity('math',
    'Assemble 3 + 4 + 5 on a construction rail to reach the separate target 12.',
    'Construct an expression using every given number to reach a target, respecting precedence and optional grouping.',
    'Tap supplied number and operator pieces, then submit the constructed equation.',
    'Number pieces on an expression rail beneath a target medallion.',
    'Builds the expression itself; Fast Math supplies the expression and Missing Operator omits only an operator.', equationBuilder()),
  'math-factor-craft': identity('math',
    'A target product medallion 42 links downward to paired gears 6 and 7 across a three-gear rack.',
    'Select two factor gears whose product hits the target number while obeying prime or pair constraints.',
    'Tap two gear tiles whose product equals the target medallion.',
    'A target product disc wired to two highlighted factor gears.',
    'Multiplicative factorization and prime pairing, distinct from additive subset Sum Forge.', factorCraft()),
  'math-fast-math': identity('math',
    'A calculator face presents 7 + 5 = ? above number-entry keys, accompanied by a small stopwatch.',
    'Solve validated exact arithmetic against a round budget.',
    'Type the numeric answer on a number pad and submit.',
    'Calculator display and keypad with a subordinate timing dial.',
    'Produces the numerical answer to a supplied expression rather than selecting a symbol or arranging values.', fastMath()),
  'math-fraction-compare': identity('math',
    'A tilted brass balance scale weighs 5/8 against 60% to identify the greater rational quantity.',
    'Compare exact fractions, percentages, and decimals using cross-multiplication equivalence.',
    'Choose whether the Left pan, Right pan, or Equal holds the greater value.',
    'Tilted brass scale beam supporting fraction and percentage weight pans.',
    'Exact rational proportion comparison across fractions, percents, and decimals, distinct from Deal Hunter discounts.', fractionCompare()),
  'math-make-sum': identity('math',
    'A furnace target medallion 15 hovers above a 3x2 ingot grid with 4 and 11 highlighted to sum cleanly.',
    'Select a subset of two or more grid ingots whose values sum exactly to the target.',
    'Tap ingots on the grid until their running total equals the furnace target.',
    'Target sum medallion above a numbered metallic ingot grid.',
    'Subset-sum selection on a grid rather than operator-expression assembly.', makeSum()),
  'math-median-mean': identity('math',
    'Four numbered brass stones balance on a fulcrum beam beneath a crisp MEDIAN target badge.',
    'Compute the exact integer Mean, Median, or Range of a set of numbered stones.',
    'Check the active statistical badge and tap the exact integer value.',
    'Engraved stone tiles resting above a centered triangular fulcrum under a MEDIAN pill.',
    'Mental statistical measures (Mean/Median/Range), distinct from arithmetic or estimation.', medianMean()),
  'math-number-line-estimation': identity('math',
    'Place a movable marker for 40 on a calibrated 0–100 ruler.',
    'Estimate a target number’s continuous position between labeled endpoints.',
    'Tap or adjust a draft position, then submit the estimate.',
    'Horizontal calibrated ruler and movable position marker.',
    'Continuous spatial interpolation rather than discrete ranking of tiles.', numberLine()),
  'math-percent-tip': identity('math',
    'A café receipt pairs $40 with a +15% badge above crisp $46 and $44 total choice plates.',
    'Calculate exact café percentages, tips, discounts, and multi-way bill splits.',
    'Compute the exact receipt total and tap the matching amount.',
    'A styled paper receipt card with percentage tag above total choice buttons.',
    'Exact café percentage/tip/split computation, distinct from Deal Hunter A-vs-B comparison.', percentTip()),
  'math-ratio-mix': identity('math',
    'Two graduated potion vials in a 2-to-3 ratio point cleanly toward a scaled 15-drop batch flask.',
    'Scale two-part, total-batch, and three-part potion recipes to exact integer ingredient counts.',
    'Apply the recipe ratio to the target batch and pick the exact measure.',
    'Two filled proportion vials arrowing into a scaled batch vessel.',
    'Proportional recipe scaling, distinct from fraction comparison or unit conversion.', ratioMix()),
  'math-unit-convert': identity('math',
    'A conversion arrow turns 2.5 km into 2500 m above a calibrated metric ruler bar.',
    'Convert exact measurements across length, mass, volume, time, and speed units.',
    'Convert the source value into the requested target unit and pick the match.',
    'Source and converted measurement plaques above a calibrated ruler.',
    'Dimensional unit scaling and conversion, distinct from bare arithmetic or estimation.', unitConvert()),
  'math-value-ordering': identity('math',
    'Ascending magnitude steps read 3, 2 × 4, and 12 under a rising ordering arrow.',
    'Rank a shuffled set of distinct numeric values, including expression-disguised values.',
    'Tap every tile from smallest value to largest; a wrong tap ends the round.',
    'A magnitude staircase with an expression-valued middle block.',
    'Expression evaluation plus relative magnitude, unlike Speed’s ordinary number sweep.', valueOrder()),
  'language-analogy-bridge': identity('language',
    'Twin verbal analogy rails pair KEY to LOCK above OAR to unknown across a connecting bridge arch.',
    'Infer the semantic relationship linking a word pair and apply it to complete a second pair.',
    'Read the A-to-B pair and tap the word completing C-to-?.',
    'Paired analogy bridge cards joined by directional relation arrows.',
    'Relational verbal analogy mapping rather than single-sentence gap fill or word trimming.', analogyBridge()),
  'language-brevity-trim': identity('language',
    'Three word pills strike through the middle filler word so the outer two tighten into crisp prose.',
    'Spot and remove redundant filler words from a sentence under time pressure.',
    'Tap the unnecessary word pill to cut it and leave concise phrasing.',
    'A three-word strip with the middle word struck out above a tightened two-word rail.',
    'Edits out redundant words rather than filling a blank or reordering every chip.', brevityTrim()),
  'language-compound-forge': identity('language',
    'Three clue plates TOOTH, PAINT, and HAIR converge along forge rails into one linking BRUSH hub.',
    'Find the single linking word that forms a familiar compound or phrase with all three clue words.',
    'Read all three clue words and select the sole linking word.',
    'Three top word plaques wired downward into a single highlighted bridge hub.',
    'Remote-associates compound bridging, distinct from analogies or synonym matching.', compoundForge()),
  'language-context-fit': identity('language',
    'A sentence sheet says Birds build their ? while a nests word card approaches the blank.',
    'Select the one word best completing a sentence’s meaning.',
    'Read the sentence and tap the fitting word option.',
    'Sentence sheet with a word-shaped blank and a semantically fitting word card.',
    'Fills a contextual sentence gap rather than trimming redundant filler words.', contextFit()),
  'language-grammar-polish': identity('language',
    'A dashed draft strip transforms downward into a crisp polished grammatical sentence card.',
    'Identify and repair subject-verb agreement, tense, pronoun, and usage flaws.',
    'Choose the grammatically clean phrasing that corrects the sentence.',
    'A dashed unpolished sentence banner revising down into a solid corrected plate.',
    'Grammatical syntax correction, distinct from removing redundant filler words.', grammarPolish()),
  'language-idiom-sense': identity('language',
    'An illuminated proverb card reads BREAK THE ICE above its figurative meaning EASE TENSION.',
    'Interpret figurative idioms and proverbs while rejecting literal distractor traps.',
    'Match the highlighted idiom to its true figurative meaning.',
    'A luminous idiom banner linked to its figurative interpretation card.',
    'Figurative idiom comprehension, distinct from single-word synonyms or analogies.', idiomSense()),
  'language-odd-word': identity('language',
    'A 2x2 lexical grid pairs OAK, PINE, and CEDAR while highlighting the outlier QUARTZ.',
    'Identify the lone semantic intruder among four words where three share a hidden category.',
    'Tap the word that breaks the group shared by the other three.',
    'Four word tiles in a 2x2 grid with one highlighted intruder tile.',
    'Four-choice semantic exclusion, distinct from 16-tile four-group Word Connections.', oddWord()),
  'language-prefix-sense': identity('language',
    'An IM- prefix tile joins POSSIBLE to forge IMPOSSIBLE on a crisp morphological rail.',
    'Attach the exact prefix or suffix to transform a base word into the requested meaning or form.',
    'Read the base word and meaning goal, then pick the exact affix.',
    'A prefix keycap combining with a base word plaque above the formed word.',
    'Productive morphological affixation and allomorphs, distinct from classical root definitions.', prefixSense()),
  'language-root-craft': identity('language',
    'A classical root plaque CHRON- branches downward into TIME and derived CLOCK plates.',
    'Decode classical Latin and Greek morphemes to match meanings and derived vocabulary.',
    'Read the highlighted root or affix and select its exact meaning or derivative.',
    'A dark classical root plaque branching into meaning and derivative tiles.',
    'Etymological root and morpheme decoding, distinct from synonym or context tasks.', rootCraft()),
  'language-synonym-snap': identity('language',
    'A parchment scroll presents SWIFT under a SYNONYM badge above four choice cards highlighting RAPID.',
    'Match a headword to its closest synonym or exact antonym under time pressure.',
    'Check the active synonym/antonym badge and tap the matching word.',
    'Scroll headword card with a mode badge above four lexical option tiles.',
    'Direct synonym/antonym precision rather than sentence editing or fill-in-the-blank context.', synonymSnap()),
  'logic-balance-scale': identity('logic',
    'Two balanced algebraic gem rows equate diamonds and triangles to numbers above a triangle target query.',
    'Deduce integer gem weights from simultaneous algebraic balance equations.',
    'Solve the equations step by step and pick the target weight.',
    'Stacked algebraic gem equations above a highlighted unknown weight plate.',
    'Symbolic linear-system deduction rather than color-peg guessing or clue tables.', balanceScale()),
  'logic-circuit-switch': identity('logic',
    'Two input toggle switches feed wires into an OR gate that illuminates a bright output bulb.',
    'Trace boolean AND, OR, XOR, NOT, and NAND circuits and toggle inputs to light the bulb.',
    'Flip input switches until the circuit evaluates to ON.',
    'Wired input switches feeding a labeled logic gate and glowing output bulb.',
    'Interactive boolean gate wiring, distinct from verbal Knights or static tables.', circuitSwitch()),
  'logic-code-cracker': identity('logic',
    'A concealed four-peg code sits above a colored guess and filled versus outline feedback pegs.',
    'Deduce a hidden color code from exact-position and color-only feedback after guesses.',
    'Build a color guess and submit, then use feedback to refine the next guess.',
    'Code pegboard with a concealed row, a guess row, and a separate feedback cluster.',
    'Logical feedback-driven code deduction rather than memorizing or directly matching colors.', codeCracker()),
  'logic-deduction-table': identity('logic',
    'A labeled entity-by-attribute table carries one asked cell and an attached A-not-triangle clue slip.',
    'Use equality, exclusion and inequality clues to infer one uniquely determined entity attribute.',
    'Read the table and clues, then choose the asked value.',
    'A row-labeled dossier table with pictorial attribute headers and a clue slip.',
    'Entity attributes and external clues; Rule Grid instead applies one Latin row/column rule.', deductionTable()),
  'logic-matrix-pattern': identity('logic',
    'A 3x3 Raven geometric grid cycles circles, triangles, and diamonds toward a missing teal bottom-right tile.',
    'Deduce the missing ninth tile of a 3x3 Raven matrix from multi-attribute row and column rules.',
    'Analyze the row/column progression and pick the missing ninth glyph.',
    'A 3x3 patterned geometric tile board with a prominent bottom-right unknown cell.',
    'Multi-attribute Raven visual matrix induction, distinct from Latin symbol exclusion.', matrixPattern()),
  'logic-next-sequence': identity('logic',
    'A numeric progression 2, 4, 8, ? follows repeated curved continuation arrows.',
    'Infer a numerical pattern and choose its next term.',
    'Inspect the visible terms and tap the correct continuation.',
    'Ordered number tokens ending in a conspicuous unknown.',
    'Infers an unseen rule rather than recalling shown order or ranking magnitudes.', nextSequence()),
  'logic-rank-order': identity('logic',
    'Three stepped rank pillars A, B, and C rise in strict order beneath a C > B > A clue bar.',
    'Chain comparative height, speed, and adjacency clues to deduce a unique linear ranking.',
    'Read every relational clue and select the item at the requested rank.',
    'Ascending ranked pillars labeled A, B, and C below a transitive clue slip.',
    'Transitive N!-verified linear ordering, distinct from 2D attribute tables or Latin grids.', rankOrder()),
  'logic-rule-grid': identity('logic',
    'A valid 3×3 Latin grid highlights the row and column that force its central missing 3.',
    'Deduce an asked Latin-square cell; each row and column contains every symbol once, with chained unknowns on harder levels.',
    'Inspect the grid and tap the only symbol fitting the asked cell.',
    'Latin numeral board with one targeted blank and intersecting constraint bands.',
    'Constraint-based symbol deduction, not memory pattern recall or entity-attribute clues.', ruleGrid()),
  'logic-set-trio': identity('logic',
    'Two sculpted prism cards showing one diamond and two circles pair beside a glowing third SET slot.',
    'Complete a valid SET trio where each visual attribute is either all the same or all different.',
    'Compare the two visible prism cards and pick the unique third card.',
    'Three tall prism cards in a row with the third marked as an unknown SET completion.',
    'Mod-3 SET attribute-trio deduction, distinct from 3x3 Raven matrices or card sorting.', setTrio()),
  'logic-syllogism-check': identity('logic',
    'Two formal premise strips ALL A ARE B and ALL B ARE C sit above VALID and INVALID verdict plates.',
    'Evaluate formal categorical syllogisms to judge whether the conclusion necessarily follows.',
    'Read both premises and the conclusion, then tap VALID or INVALID.',
    'Two stacked formal premise bars above binary validity buttons.',
    'Formal categorical syllogistic validity, distinct from truth-teller character puzzles.', syllogismCheck()),
  'logic-truth-knights': identity('logic',
    'Two temple keeper medallions A and B flank an oracle gate above TRUTH and TRICK deduction plaques.',
    'Evaluate statements by Truth-Tellers and Tricksters to identify the unique valid truth assignment.',
    'Read every keeper statement and select who speaks the truth.',
    'Paired keeper medallions joined across a central oracle gate.',
    'Propositional truth-table deduction (Knights & Knaves), distinct from attribute tables or grids.', truthKnights()),
  'logic-venn-probe': identity('logic',
    'Two overlapping Venn rings A and B highlight their central intersection with a gleaming 6 token.',
    'Classify items into exact Venn regions or pick the sole candidate belonging to a shaded set zone.',
    'Check both ring rules and select the matching region or candidate.',
    'Two intersecting circular set rings with a highlighted overlap token.',
    'Set-theory Venn membership and intersection logic, distinct from tabular clues.', vennProbe()),
  'logic-word-connections': identity('logic',
    'Four linked word tiles in a 2x4 grid resolve upward into one solved teal OCEAN category banner.',
    'Partition a mixed word grid into hidden four-word thematic groups while avoiding red herrings.',
    'Select four related word tiles and submit to lock in each category banner.',
    'A multi-row word tile board crowned by a solved teal category banner.',
    'Set-partitioning semantic categories, rather than deductive tables or linear sequences.', wordConnections()),
};
