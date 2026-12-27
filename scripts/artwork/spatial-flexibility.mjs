/** Mechanic-first Spatial/Flexibility artwork. Build-time geometry only. */
import { PIGMENTS, INK, PAPER, rect, line, path, circle, tile, disc, group, arrow, symbol, label } from './primitives.mjs';

const [GREEN, MINT, GREEN_EDGE] = PIGMENTS.spatial;
const [PURPLE, LILAC, PURPLE_EDGE] = PIGMENTS.flexibility;

// Important action marks float over both light and dark domain surfaces.
// A small opaque paper edge preserves their silhouette without SVG filters.
function action(d, color, width = 4, extra = '') {
  return path(d, 'none', PAPER, width + 3.5, extra) + path(d, 'none', color, width, extra);
}

function actionArrow(x1, y1, x2, y2, color, width = 4) {
  return arrow(x1, y1, x2, y2, PAPER, width + 3.5) + arrow(x1, y1, x2, y2, color, width);
}

function paperCells(x, y, cols, rows, cell, filled, fill = GREEN) {
  const marks = new Set(filled);
  return Array.from({ length: rows * cols }, (_, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    return rect(x + col * cell + 3, y + row * cell + 3, cell - 6, cell - 6,
      marks.has(index) ? fill : '#E4EEE9', 3);
  }).join('');
}

function foldMatch() {
  // One physical sheet mid-fold, not a pair of generic grids. The left half
  // is raised in perspective; the right half is the kept 2×4 base. Incoming
  // marks (hollow) occupy exactly the mirrored OR destinations of the flap.
  const base = tile(146, 61, 76, 108, PAPER, 3) +
    [1, 2, 3].map((row) => line(148, 61 + row * 27, 220, 61 + row * 27, '#C4D9CB', 1)).join('') +
    line(184, 63, 184, 167, '#C4D9CB', 1) +
    circle(203, 101.5, 9, GREEN) + circle(165, 155.5, 9, GREEN) +
    circle(203, 74.5, 9, MINT, `stroke="${GREEN_EDGE}" stroke-width="2" stroke-dasharray="3 3"`) +
    circle(165, 128.5, 9, MINT, `stroke="${GREEN_EDGE}" stroke-width="2" stroke-dasharray="3 3"`);
  const flapGrid = [1, 2, 3].map((row) => {
    const y = 29 + row * 26;
    return line(74, y, 146, y + 32, '#8CBA9A', 1);
  }).join('') + line(110, 45, 110, 149, '#8CBA9A', 1);
  return base +
    // A trapezoidal cast shadow and doubled lower edge make the paper lift
    // legible at card size. Its marks remain visible on the raised face.
    path('M146 63 L217 107 L217 169 L146 169Z', INK, 'none', 0, 'opacity=".12"') +
    path('M74 133 L146 165 L146 171 L74 139Z', '#8CB89C', GREEN_EDGE, 1) +
    path('M74 29 L146 61 L146 165 L74 133Z', '#D7F0E0', GREEN_EDGE, 2) +
    flapGrid +
    // The leftmost source column maps to the far right of the kept half.
    `<ellipse cx="92" cy="50" rx="9" ry="8" fill="${GREEN}" transform="rotate(24 92 50)"/>` +
    `<ellipse cx="128" cy="118" rx="9" ry="8" fill="${GREEN}" transform="rotate(24 128 118)"/>` +
    line(146, 61, 146, 169, GREEN_EDGE, 3, 'stroke-dasharray="5 5"') +
    action('M111 32 C166 16 221 26 239 65 M227 57 L240 67 L242 50', GREEN_EDGE, 4.5);
}

function blockShape(blocks, x, y, cell) {
  return group(blocks.map(({ col, row, color }) => {
    const bx = col * cell;
    const by = row * cell;
    return tile(bx, by, cell - 1, cell - 1, color, 4) +
      path(`M${bx + cell - 3} ${by + 7} L${bx + cell - 3} ${by + cell - 4} L${bx + 6} ${by + cell - 4}`,
        'none', INK, 1.5, 'opacity=".42"');
  }).join(''), `translate(${x} ${y})`);
}

function mentalRotation() {
  // The asymmetric F pentomino is connected, rotation-distinct and chiral.
  // Colors stay attached to the blocks through the exact clockwise turn.
  const cyan = '#4CBBD0', gold = '#E9B445';
  const target = [
    { col: 1, row: 0, color: GREEN },
    { col: 2, row: 0, color: gold },
    { col: 0, row: 1, color: cyan },
    { col: 1, row: 1, color: GREEN },
    { col: 1, row: 2, color: gold },
  ];
  const turned = target.map(({ col, row, color }) => ({ col: 2 - row, row: col, color }));
  return blockShape(target, 24, 54, 31) +
    action('M128 97 C138 57 179 57 191 97 M179 91 L192 99 L194 83', GREEN_EDGE, 4.5) +
    blockShape(turned, 204, 54, 31);
}

function coordinateTurn() {
  return disc(158, 106, 65, PAPER) + circle(158, 106, 57, '#E1F4E8') +
    line(158, 54, 158, 158, '#7DAF8D', 2) + line(106, 106, 210, 106, '#7DAF8D', 2) +
    [0, 90, 180, 270].map((angle) => group(line(158, 45, 158, 52, GREEN_EDGE, 3), `rotate(${angle} 158 106)`)).join('') +
    path('M158 60 L146 106 L170 106Z', 'none', GREEN_EDGE, 2, 'opacity=".42" stroke-dasharray="4 4"') +
    path('M212 106 L151 89 L151 123Z', GREEN, GREEN_EDGE, 1.5) +
    path('M115 106 L151 96 L151 116Z', MINT, GREEN_EDGE, 1) +
    circle(158, 106, 7, PAPER, `stroke="${GREEN_EDGE}" stroke-width="2"`) +
    action('M131 33 C184 17 232 52 233 97 M224 86 L233 99 L241 85', GREEN_EDGE, 4.5);
}

function gridNavigator() {
  const x = 82, y = 25, side = 150, cell = 30;
  return tile(x, y, side, side, PAPER, 8) +
    Array.from({ length: 4 }, (_, i) => line(x + (i + 1) * cell, y + 2, x + (i + 1) * cell, y + side - 2, '#B6D1C0', 1.5) +
      line(x + 2, y + (i + 1) * cell, x + side - 2, y + (i + 1) * cell, '#B6D1C0', 1.5)).join('') +
    path('M97 130 L157 130 L157 70 L217 70', 'none', PAPER, 12) +
    path('M97 130 L157 130 L157 70 L217 70', 'none', GREEN, 7) +
    circle(97, 130, 10, PAPER, `stroke="${GREEN_EDGE}" stroke-width="4"`) +
    path('M207 59 L220 70 L207 81Z', GREEN, GREEN_EDGE, 1.5);
}

function transformMatch() {
  const source = [0, 3, 4, 7];
  const mirrored = source.map((i) => Math.floor(i / 3) * 3 + (2 - i % 3));
  return tile(30, 56, 96, 96, PAPER, 7) + paperCells(33, 59, 3, 3, 30, source) +
    tile(194, 56, 96, 96, PAPER, 7) + paperCells(197, 59, 3, 3, 30, mirrored) +
    action('M160 34 L160 173', GREEN_EDGE, 3, 'stroke-dasharray="6 7"') +
    action('M134 104 L185 104 M176 96 L186 104 L176 112 M143 96 L133 104 L143 112', GREEN_EDGE, 4);
}

function card(x, y, w, h, shape, fill, selected = false, angle = 0) {
  const body = (selected ? rect(x - 4, y - 4, w + 8, h + 8, PURPLE_EDGE, 9) : '') +
    tile(x, y, w, h, PAPER, 7) + symbol(shape, x + w / 2, y + h / 2, w * .53, fill);
  return angle ? group(body, `rotate(${angle} ${x + w / 2} ${y + h / 2})`) : body;
}

function cardSort() {
  return card(134, 27, 52, 66, 'triangle', PURPLE) +
    card(42, 112, 48, 58, 'circle', PURPLE, false, -9) +
    card(103, 104, 48, 58, 'triangle', LILAC, true, -3) +
    card(165, 112, 48, 58, 'square', PURPLE_EDGE, false, 3) +
    card(226, 112, 48, 58, 'star', LILAC, false, 9) +
    action('M158 96 Q147 101 136 103 M145 92 L134 104 L149 105', PURPLE_EDGE, 4);
}

function colorStroop() {
  const blue = '#326FDA';
  return rect(55, 36, 210, 89, PURPLE_EDGE, 12) + tile(59, 40, 202, 81, PAPER, 9) +
    tile(38, 136, 97, 38, '#F0CDD3', 9) + tile(185, 136, 97, 38, blue, 9) +
    action('M172 122 Q194 132 216 132 M205 123 L218 133 L204 138', blue, 4);
}

function cueShift() {
  // Three independent attribute cues, with shape selected. The two number-
  // bearing cards disagree in color and number, matching only their shape.
  return disc(111, 47, 19, PAPER) + circle(107, 47, 8, PURPLE) + circle(116, 47, 8, LILAC) +
    circle(160, 47, 24, PURPLE_EDGE) + disc(160, 47, 19, PAPER) + symbol('triangle', 160, 47, 24, PURPLE) +
    disc(209, 47, 19, PAPER) +
    card(58, 91, 72, 81, 'triangle', PURPLE) +
    card(190, 91, 72, 81, 'triangle', LILAC) +
    actionArrow(141, 132, 177, 132, PURPLE_EDGE, 4) +
    action('M160 76 L160 96 M151 87 L160 98 L169 87', PURPLE_EDGE, 3.5);
}

function ruleFlip() {
  return rect(107, 56, 106, 115, INK, 9, 'opacity=".14"') +
    // Hinged lower face and strongly foreshortened lifted upper rule face.
    rect(107, 92, 106, 76, PURPLE_EDGE, 6) +
    rect(111, 96, 98, 68, PURPLE, 4) +
    path('M107 91 L213 91 L202 34 L118 34Z', '#B88CE2', PURPLE_EDGE, 2) +
    path('M107 91 L213 91 L213 97 L107 97Z', '#623F89', PURPLE_EDGE, 1) +
    symbol('triangle', 160, 65, 32, PAPER) +
    circle(107, 94, 5, PAPER, `stroke="${PURPLE_EDGE}" stroke-width="2"`) +
    circle(213, 94, 5, PAPER, `stroke="${PURPLE_EDGE}" stroke-width="2"`) +
    action('M231 62 C264 90 260 130 230 147 M231 132 L228 149 L245 145', PURPLE_EDGE, 4.5);
}

function taskSwitch() {
  return disc(160, 66, 38, PURPLE) +
    action('M160 109 L160 118 L91 144 M160 118 L229 144', PURPLE_EDGE, 4.5) +
    tile(42, 138, 99, 37, PAPER, 10) + tile(179, 138, 99, 37, PAPER, 10) +
    action('M104 126 L91 145 L112 144 M207 144 L229 145 L218 128', PURPLE_EDGE, 4);
}

function prismSort() {
  // Top dual-mode Aurora Rule pill (COLOR / SHAPE), central faceted prism relic,
  // and LEFT / RIGHT sorting sanctuary bins with an active right-hand route.
  const rulePill = tile(72, 18, 176, 36, PURPLE_EDGE, 18) +
    rect(77, 23, 81, 26, PURPLE, 13) +
    rect(162, 23, 81, 26, PAPER, 13);
  const prism = circle(160, 99, 34, LILAC, 'opacity=".32"') +
    path('M160 72 L189 102 L160 132 L131 102Z', INK, 'none', 0, 'opacity=".14"') +
    path('M160 67 L189 98 L160 129 L131 98Z', PURPLE, PURPLE_EDGE, 2.5) +
    path('M160 67 L160 129 L131 98Z', LILAC, 'none', 0, 'opacity=".55"') +
    path('M160 78 L174 98 L160 118 L146 98Z', PAPER, 'none', 0, 'opacity=".45"');
  const routes = action('M126 111 Q94 117 78 132', LILAC, 3, 'stroke-dasharray="4 4"') +
    action('M194 111 Q226 117 242 132 M229 131 L243 133 L240 120', PURPLE_EDGE, 4);
  const bins = tile(22, 138, 102, 42, PAPER, 12) +
    symbol('diamond', 42, 159, 15, PURPLE) +
    tile(196, 138, 102, 42, PURPLE, 12) +
    symbol('diamond', 216, 159, 15, PAPER);
  return rulePill + prism + routes + bins;
}

function mirrorMosaic() {
  // A 3x2 stone mosaic on the left reflected symmetrically across a glowing
  // vertical golden mirror axis onto a 3x2 courtyard board on the right.
  const gold = '#D97706';
  const goldBright = '#FACC15';
  const goldPale = '#FEF08A';
  const stone = '#E4EEE9';
  const leftBoard = tile(24, 58, 118, 86, PAPER, 9);
  const rightBoard = tile(178, 58, 118, 86, PAPER, 9);
  // 3 cols x 2 rows (index = row * 3 + col)
  const palette = new Map([
    [0, GREEN],
    [2, gold],
    [4, GREEN],
    [5, MINT],
  ]);
  let tiles = '';
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const idx = row * 3 + col;
      const color = palette.get(idx) ?? stone;
      const lx = 28 + col * 38;
      const ly = 64 + row * 38;
      tiles += rect(lx, ly, 34, 34, color, 5);
      if (idx === 0) tiles += symbol('diamond', lx + 17, ly + 17, 14, MINT);

      // Mirrored column across the vertical axis: col -> 2 - col
      const mCol = 2 - col;
      const rx = 182 + mCol * 38;
      const ry = 64 + row * 38;
      if (idx === 5) {
        // Highlight one mirrored cell as actively snapping into place.
        tiles += rect(rx, ry, 34, 34, MINT, 5, `stroke="${GREEN_EDGE}" stroke-width="2.5" stroke-dasharray="4 3"`);
      } else {
        tiles += rect(rx, ry, 34, 34, color, 5);
        if (idx === 0) tiles += symbol('diamond', rx + 17, ry + 17, 14, MINT);
      }
    }
  }
  const axis = rect(154, 26, 12, 148, goldBright, 6, 'opacity=".45"') +
    line(160, 24, 160, 176, gold, 4.5) +
    line(160, 28, 160, 172, goldPale, 2) +
    symbol('diamond', 160, 24, 16, goldBright) +
    symbol('diamond', 160, 176, 16, goldBright);
  const mirrorArc = action('M124 44 Q160 28 196 44 M186 44 L198 45 L191 34', '#B45309', 3.5);
  return leftBoard + rightBoard + tiles + axis + mirrorArc;
}

function numberLetter() {
  const frame = tile(52, 24, 216, 152, PAPER, 16)
    + rect(52, 24, 216, 76, '#F5F3FF', 16)
    + line(56, 100, 264, 100, PURPLE_EDGE, 3)
    + line(160, 28, 160, 172, LILAC, 2)
    + tile(64, 36, 84, 54, PURPLE, 10)
    + tile(172, 110, 84, 54, LILAC, 10)
    + action('M146 66 Q188 76 196 106 M187 98 L197 108 L204 95', PURPLE_EDGE, 3.5);
  return frame;
}

function simonArrow() {
  const stage = tile(30, 56, 260, 110, PAPER, 16)
    + line(160, 62, 160, 160, LILAC, 3, 'stroke-dasharray="5 5"')
    + rect(170, 66, 110, 90, '#F5F3FF', 12)
    + actionArrow(258, 111, 192, 111, PURPLE_EDGE, 7);
  const pill = tile(96, 18, 128, 30, PURPLE, 15);
  return stage + pill;
}

function cubeNet() {
  const cell = 34;
  const cells = [
    [1, 0, PAPER],
    [0, 1, PAPER],
    [1, 1, GREEN],
    [2, 1, PAPER],
    [1, 2, PAPER],
    [1, 3, MINT],
  ];
  const ox = 98;
  const oy = 26;
  const squares = cells.map(([c, r, fill]) =>
    tile(ox + c * (cell + 4), oy + r * (cell + 4), cell, cell, fill, 6)
    + rect(ox + c * (cell + 4), oy + r * (cell + 4), cell, cell, 'none', 6, `stroke="${GREEN_EDGE}" stroke-width="1.8"`),
  ).join('');
  const star = symbol('star', ox + 1 * (cell + 4) + 17, oy + 1 * (cell + 4) + 17, 20, PAPER);
  const foldArc = action('M220 76 C252 94 252 142 214 156 M224 161 L211 157 L219 146', GREEN_EDGE, 3.5);
  return squares + star + foldArc;
}

function blockCount() {
  const isoCube = (cx, cy, topCol, leftCol, rightCol) => {
    const w = 26;
    const h = 14;
    const d = 24;
    const top = path(`M${cx} ${cy - h} L${cx + w} ${cy} L${cx} ${cy + h} L${cx - w} ${cy} Z`, topCol, GREEN_EDGE, 1.8);
    const left = path(`M${cx - w} ${cy} L${cx} ${cy + h} L${cx} ${cy + h + d} L${cx - w} ${cy + d} Z`, leftCol, GREEN_EDGE, 1.8);
    const right = path(`M${cx + w} ${cy} L${cx} ${cy + h} L${cx} ${cy + h + d} L${cx + w} ${cy + d} Z`, rightCol, GREEN_EDGE, 1.8);
    return left + right + top;
  };
  const back = isoCube(160, 74, '#DCFCE7', MINT, GREEN);
  const backTop = isoCube(160, 50, PAPER, '#DCFCE7', GREEN);
  const leftBase = isoCube(134, 88, '#DCFCE7', MINT, GREEN);
  const rightBase = isoCube(186, 88, '#DCFCE7', MINT, GREEN);
  const frontBase = isoCube(160, 102, PAPER, '#DCFCE7', GREEN);
  const badge = disc(256, 56, 22, GREEN_EDGE);
  return back + leftBase + rightBase + backTop + frontBase + badge;
}

function sizeValue() {
  const pill = tile(96, 16, 128, 30, PURPLE, 10);
  const left = tile(30, 58, 118, 114, PAPER, 14) + rect(30, 58, 118, 114, 'none', 14, `stroke="${PURPLE_EDGE}" stroke-width="3"`);
  const right = tile(172, 58, 118, 114, LILAC, 14) + rect(172, 58, 118, 114, 'none', 14, `stroke="${PURPLE}" stroke-width="3.5"`);
  return pill + left + right;
}

function signSwap() {
  const banner = tile(62, 16, 196, 36, PURPLE_EDGE, 10);
  const expr = tile(42, 66, 236, 54, PAPER, 14) + rect(42, 66, 236, 54, 'none', 14, `stroke="${PURPLE}" stroke-width="3.5"`);
  const ans = tile(54, 134, 94, 42, PURPLE, 10) + tile(172, 134, 94, 42, LILAC, 10);
  return banner + expr + ans;
}

function mirrorKeys() {
  const banner = tile(76, 16, 168, 30, PURPLE_EDGE, 10);
  const stage = tile(34, 54, 252, 76, PAPER, 14)
    + line(160, 62, 160, 122, PURPLE, 3, 'stroke-dasharray="5 4"')
    + disc(96, 92, 22, PURPLE)
    + actionArrow(122, 92, 206, 92, PURPLE_EDGE, 4);
  const pads = tile(34, 140, 118, 38, LILAC, 10) + tile(168, 140, 118, 38, PURPLE, 10);
  return banner + stage + pads;
}

function categoryShift() {
  const banner = tile(82, 16, 156, 30, PURPLE, 10);
  const left = tile(32, 58, 114, 78, PAPER, 12) + rect(32, 58, 114, 78, 'none', 12, `stroke="${PURPLE}" stroke-width="3"`)
    + symbol('star', 70, 97, 26, PURPLE) + symbol('star', 108, 97, 26, PURPLE);
  const right = tile(174, 58, 114, 78, PAPER, 12) + rect(174, 58, 114, 78, 'none', 12, `stroke="${PURPLE_EDGE}" stroke-width="3"`)
    + symbol('star', 231, 97, 28, LILAC);
  const btns = tile(42, 146, 108, 34, PURPLE, 10) + tile(170, 146, 108, 34, LILAC, 10);
  return banner + left + right + btns;
}

function tangramFit() {
  const frame = tile(36, 28, 136, 136, GREEN_EDGE, 14)
    + paperCells(48, 40, 3, 3, 37, [0, 1, 2, 3, 5, 8], MINT)
    + rect(48 + 37 + 3, 40 + 37 + 3, 31, 31, '#1E293B', 4)
    + rect(48 + 3, 40 + 74 + 3, 31, 31, '#1E293B', 4)
    + rect(48 + 37 + 3, 40 + 74 + 3, 31, 31, '#1E293B', 4);
  const piece = blockShape([{ col: 0, row: 0, color: GREEN }, { col: 0, row: 1, color: GREEN }, { col: 1, row: 1, color: GREEN }], 212, 68, 30);
  const arr = actionArrow(208, 100, 174, 100, GREEN_EDGE, 4);
  return frame + piece + arr;
}

function shadowCast() {
  const tower = tile(42, 38, 112, 124, PAPER, 14)
    + blockShape([
      { col: 0, row: 0, color: GREEN }, { col: 0, row: 1, color: GREEN },
      { col: 1, row: 1, color: MINT }, { col: 0, row: 2, color: GREEN_EDGE }, { col: 1, row: 2, color: GREEN },
    ], 66, 56, 28);
  const sun = actionArrow(160, 100, 194, 100, GREEN_EDGE, 4);
  const shadow = tile(200, 48, 86, 104, '#1E293B', 12)
    + rect(216, 62, 22, 22, MINT, 3) + rect(216, 88, 22, 22, MINT, 3)
    + rect(242, 88, 22, 22, MINT, 3) + rect(216, 114, 22, 22, MINT, 3) + rect(242, 114, 22, 22, MINT, 3);
  return tower + sun + shadow;
}

function angleMatch() {
  const dial = disc(122, 102, 64, PAPER)
    + circle(122, 102, 58, 'none', `stroke="${GREEN_EDGE}" stroke-width="3.5"`)
    + path('M122 102 L122 48 A54 54 0 0 1 174 86 Z', GREEN, GREEN_EDGE, 2)
    + disc(122, 102, 6, GREEN_EDGE);
  const pills = tile(206, 46, 84, 44, GREEN, 10) + tile(206, 110, 84, 44, MINT, 10);
  return dial + pills;
}

function pathMirror() {
  const left = tile(30, 32, 116, 136, PAPER, 12)
    + action('M56 142 L56 64 L118 64', GREEN, 5);
  const axis = line(160, 22, 160, 178, '#D97706', 4, 'stroke-dasharray="7 5"');
  const right = tile(174, 32, 116, 136, MINT, 12)
    + action('M264 142 L264 64 L202 64', GREEN_EDGE, 5);
  return left + right + axis;
}

function oddEvenRule() {
  const banner = tile(78, 16, 164, 30, PURPLE, 10);
  const num = tile(102, 56, 116, 70, PAPER, 14) + rect(102, 56, 116, 70, 'none', 14, `stroke="${PURPLE_EDGE}" stroke-width="3.5" stroke-dasharray="6 4"`);
  const pads = tile(30, 138, 122, 42, LILAC, 10) + tile(168, 138, 122, 42, PURPLE_EDGE, 10);
  return banner + num + pads;
}

function goReverse() {
  const banner = tile(74, 16, 172, 32, PURPLE_EDGE, 10);
  const stones = tile(38, 72, 68, 76, PURPLE, 12) + tile(126, 72, 68, 76, PAPER, 12) + tile(214, 72, 68, 76, LILAC, 12);
  const dir = actionArrow(248, 164, 72, 164, PURPLE_EDGE, 4);
  return banner + stones + dir;
}

function compassTurn() {
  const dial = disc(118, 100, 62, PAPER)
    + circle(118, 100, 56, 'none', `stroke="${GREEN_EDGE}" stroke-width="3.5"`)
    + actionArrow(118, 100, 118, 52, GREEN, 5)
    + action('M136 58 C164 68 168 106 146 124', GREEN_EDGE, 3.5);
  const pills = tile(198, 44, 94, 44, MINT, 10) + tile(198, 110, 94, 44, GREEN, 10);
  return dial + pills;
}

function sliceView() {
  const cyl = rect(52, 46, 86, 108, GREEN, 10)
    + `<ellipse cx="95" cy="46" rx="43" ry="14" fill="${MINT}" stroke="${GREEN_EDGE}" stroke-width="2.5"/>`
    + `<ellipse cx="95" cy="154" rx="43" ry="14" fill="${GREEN_EDGE}"/>`;
  const plane = path('M32 96 L158 96 L142 114 L16 114 Z', '#FCD34D', '#B45309', 2);
  const arr = actionArrow(166, 100, 198, 100, GREEN_EDGE, 4);
  const sec = tile(204, 54, 88, 92, PAPER, 12) + disc(248, 100, 28, GREEN);
  return cyl + plane + arr + sec;
}

export const SCENES = {
  'spatial-block-count': {
    domain: 'spatial',
    mechanic: 'Count every cube in a 3D isometric voxel stack, including hidden base blocks supporting taller columns.',
    interaction: 'Inspect the terraced isometric tower and tap the exact total cube count.',
    object: 'A sunlit stepped tower of isometric cubes beside a total-count badge.',
    distinction: '3D isometric voxel counting with hidden gravity-supported base cubes, distinct from flat rotation.',
    concept: 'A five-cube terraced isometric voxel tower renders sunlit faces beside a numeric count badge.',
    svg: blockCount(),
    labels: [label(256, 56, '5', 24, PAPER)],
  },
  'spatial-cube-net': {
    domain: 'spatial',
    mechanic: 'Mentally fold a six-face cube hexomino net into a 3D box and identify the face opposite the golden star.',
    interaction: 'Inspect the unfolded net and tap the letter of the face opposite the star.',
    object: 'A six-square cross cube net with a starred center face and a 3D fold arc to its opposite face.',
    distinction: 'Full 3D six-face cube net folding, distinct from 2D single-crease Fold Match.',
    concept: 'An unfolded six-square cross cube net marks a center star and arcs to its opposite bottom face.',
    svg: cubeNet(),
    labels: [label(153, 157, 'E', 18, GREEN_EDGE)],
  },
  'spatial-fold-match': {
    domain: 'spatial',
    mechanic: 'Study a marked grid, then choose its paper-folded OR-merged result.',
    interaction: 'Memorize the sheet and fold cue, then tap the correct folded pattern.',
    object: 'One paper sheet with a raised flap, crease and half-width kept base.',
    distinction: 'Paper folding merges marks and shrinks the sheet; this is not reflection on an unchanged board.',
    concept: 'One raised paper flap casts a trapezoid shadow; exact mirrored marks merge onto the kept half.',
    svg: foldMatch(),
    labels: [],
  },
  'spatial-mirror-mosaic': {
    domain: 'spatial',
    mechanic: 'Reconstruct the exact horizontal reflection of a colored architectural mosaic across a vertical mirror axis.',
    interaction: 'Tap tiles on the right courtyard board to mirror the left pattern across the golden axis.',
    object: 'Two 3x2 stone mosaic boards flanking a vertical golden mirror axis with a reflection arc.',
    distinction: 'Symmetric tile-by-tile reflection across a standing mirror axis, distinct from Fold Match’s raised paper flap.',
    concept: 'A 3x2 emerald and gold left mosaic reflects across a vertical golden mirror axis onto a matching right grid.',
    svg: mirrorMosaic(),
    labels: [],
  },
  'spatial-mental-rotation': {
    domain: 'spatial',
    mechanic: 'Judge whether a colored connected 2D block shape is a rotated copy or a different arrangement.',
    interaction: 'Compare target and candidate, then choose Same or Different.',
    object: 'An asymmetric green, cyan and gold F pentomino and its true clockwise quarter-turn.',
    distinction: 'Free connected block silhouettes with attached colors, not filled-cell grid transformations.',
    concept: 'Two identical asymmetric polyominoes preserve three distinct block colors through an exact clockwise quarter-turn.',
    svg: mentalRotation(),
    labels: [],
  },
  'spatial-grid-nav': {
    domain: 'spatial',
    mechanic: 'Follow forward, back and relative turn commands inside a bounded square grid.',
    interaction: 'Trace the marker mentally, then choose the small board marking its final cell.',
    object: 'A contiguous elbow route from hollow start to directional destination.',
    distinction: 'The visible start-to-end route dominates a bounded board; no disconnected memory cells.',
    concept: 'A five-by-five navigation board carries one bold continuous two-turn route.',
    svg: gridNavigator(),
    labels: [],
  },
  'flexibility-card-sort': {
    domain: 'flexibility',
    mechanic: 'Match a target by color or shape across rule blocks, including hidden-rule discovery stretches.',
    interaction: 'Pick one of four cards under the active sorting rule and adapt after notice of a switch.',
    object: 'A target card above a fan of four candidates, with one shape match lifted.',
    distinction: 'Physical card sorting with two attributes and rule-switch notice; there are no number attributes.',
    concept: 'An oversized triangle card sorts to a lifted triangle in a four-card fan with color lures.',
    svg: cardSort(),
    labels: [],
  },
  'flexibility-color-stroop': {
    domain: 'flexibility',
    mechanic: 'Resolve conflicting word meaning and ink color according to the current ink-or-word rule.',
    interaction: 'Read the active rule, then select the appropriate color answer.',
    object: 'The native word RED printed in blue ink, with a blue answer selected.',
    distinction: 'Semantic word-versus-ink conflict, not card attributes or a plain color swatch match.',
    concept: 'A large color word conflicts with its ink; a curved arrow selects the ink-color answer.',
    svg: colorStroop(),
    labels: [label(160, 82, 'RED', 49, '#326FDA'), label(86, 155, 'RED', 22, '#6B2330'), label(233, 155, 'BLUE', 22, PAPER)],
  },
  'flexibility-must-sort': {
    domain: 'flexibility',
    mechanic: 'Sort incoming prism relics into left or right sanctuaries while adapting instantly when the color/shape rule flips.',
    interaction: 'Read the active top rule pill and send the center prism to the matching LEFT or RIGHT bin.',
    object: 'A top COLOR/SHAPE rule banner above a faceted prism relic routing into LEFT and RIGHT bins.',
    distinction: 'Two-bin speeded prism sorting with flipping color/shape cues, rather than four-card matching or numeral parity.',
    concept: 'A top COLOR/SHAPE rule pill guides a central faceted prism relic into LEFT or RIGHT sorting bins.',
    svg: prismSort(),
    labels: [
      label(117.5, 36, 'COLOR', 14, '#DDD6FE'),
      label(202.5, 36, 'SHAPE', 14, PURPLE_EDGE),
      label(82, 159, 'LEFT', 17, PURPLE_EDGE),
      label(256, 159, 'RIGHT', 16, PAPER),
    ],
  },
  'flexibility-number-letter': {
    domain: 'flexibility',
    mechanic: 'Switch between judging the letter (Vowel/Consonant) in the top half and the number (Odd/Even) in the bottom half of a 2x2 grid.',
    interaction: 'Check which half holds the active pair and tap the matching dual-labeled paddle.',
    object: 'A 2x2 quadrant grid with A6 shifting from the top letter row to the bottom number row.',
    distinction: 'Spatial quadrant Rogers-Monsell number-letter switching, distinct from card sorting or word-ink Stroop.',
    concept: 'A 2x2 quadrant grid shifts A6 from the top letter rule row down into the bottom number rule row.',
    svg: numberLetter(),
    labels: [label(106, 63, 'A 6', 24, PAPER), label(214, 137, 'E 7', 24, PURPLE_EDGE)],
  },
  'flexibility-simon-arrow': {
    domain: 'flexibility',
    mechanic: 'Overcome spatial Simon conflict by tapping arrow direction on ARROW rounds and shelf side on SIDE rounds.',
    interaction: 'Check the ARROW/SIDE rule badge, resist the opposite spatial pull, and tap Left or Right.',
    object: 'A split left/right stage with an arrow sitting on the right shelf pointing left beneath an ARROW rule badge.',
    distinction: 'Left/right spatial Simon conflict with ARROW/SIDE rule flips, distinct from 5-glider flanker crowds.',
    concept: 'A split stage places a left-pointing arrow on the right shelf beneath an active ARROW rule badge.',
    svg: simonArrow(),
    labels: [label(160, 33, 'ARROW', 15, PAPER)],
  },
  'flexibility-size-value': {
    domain: 'flexibility',
    mechanic: 'Pick the numerically greater digit or physically larger digit as the active rule flips between VALUE and SIZE.',
    interaction: 'Read the VALUE or SIZE rule banner and tap the winning side.',
    object: 'A tiny 9 competing against a giant 3 beneath a VALUE rule pill.',
    distinction: 'Numerical-magnitude versus physical-size Stroop conflict, distinct from color-word Stroop.',
    concept: 'Two opposing plates pit a tiny 9 against a giant 3 beneath an active VALUE rule banner.',
    svg: sizeValue(),
    labels: [label(160, 31, 'VALUE', 15, PAPER), label(89, 115, '9', 22, INK), label(231, 115, '3', 56, PURPLE_EDGE)],
  },
  'flexibility-sign-swap': {
    domain: 'flexibility',
    mechanic: 'Evaluate quick arithmetic while adapting to a swapped operator rule that remaps + and − mid-session.',
    interaction: 'Apply the active operator swap banner to the equation and tap the true result.',
    object: 'A + MEANS − swap banner above 9 + 4 = ? with 5 highlighted.',
    distinction: 'Operator-remapping arithmetic inhibition, distinct from standard Fast Math.',
    concept: 'An operator-swap rule banner remaps 9 + 4 into 5 above two answer choice tiles.',
    svg: signSwap(),
    labels: [label(160, 34, '+ MEANS −', 15, PAPER), label(160, 93, '9 + 4 = ?', 26, INK), label(101, 155, '5', 22, PAPER), label(219, 155, '13', 22, PURPLE_EDGE)],
  },
  'flexibility-mirror-keys': {
    domain: 'flexibility',
    mechanic: 'Respond on the orb side during SAME rounds and the opposite side during OPPOSITE polarity flips.',
    interaction: 'Check the SAME or OPPOSITE banner and tap the matching response paddle.',
    object: 'A left orb crossing a dashed polarity axis toward the RIGHT paddle under an OPPOSITE banner.',
    distinction: 'Spatial stimulus-response polarity inversion, distinct from directional arrows.',
    concept: 'A glowing left orb arrows across a dashed polarity axis to the RIGHT paddle under an OPPOSITE cue.',
    svg: mirrorKeys(),
    labels: [label(160, 31, 'OPPOSITE', 14, PAPER), label(93, 159, 'LEFT', 16, PURPLE_EDGE), label(227, 159, 'RIGHT', 16, PAPER)],
  },
  'flexibility-category-shift': {
    domain: 'flexibility',
    mechanic: 'Judge whether two geometric relic cards match by shape, count, or fill as the active facet switches.',
    interaction: 'Check the active facet banner and tap SAME or DIFF for the two cards.',
    object: 'Paired relic cards showing two solid stars and one pale star under a MATCH SHAPE banner.',
    distinction: 'Three-dimension same/different facet switching, distinct from card sorting into bins.',
    concept: 'Two geometric star relic cards compare shape against count under a MATCH SHAPE banner.',
    svg: categoryShift(),
    labels: [label(160, 31, 'SHAPE', 15, PAPER), label(96, 163, 'SAME', 15, PAPER), label(224, 163, 'DIFF', 15, PURPLE_EDGE)],
  },
  'spatial-tangram-fit': {
    domain: 'spatial',
    mechanic: 'Mentally rotate polyomino tiles to pick the sole shape that seals a recessed stone cavity with zero gaps.',
    interaction: 'Inspect the cavity silhouette and tap the polyomino piece that fits.',
    object: 'A sunlit stone frame with a dark L-shaped cavity beside a matching green L-piece.',
    distinction: 'Negative-space polyomino cavity fitting, distinct from whole-shape rotation matching.',
    concept: 'A stone tile frame displays a dark recessed L-cavity next to a fitting emerald polyomino.',
    svg: tangramFit(),
    labels: [],
  },
  'spatial-shadow-cast': {
    domain: 'spatial',
    mechanic: 'Project a 3D isometric voxel sculpture onto its top, front, or side orthographic silhouette.',
    interaction: 'Follow the sunbeam angle and choose the matching 3x3 shadow projection.',
    object: 'A stepped green block stack casting an orthographic silhouette onto a slate shadow screen.',
    distinction: '3D-to-2D orthographic shadow projection, distinct from counting total voxel cubes.',
    concept: 'A stepped 3D block stack projects an orthographic silhouette onto a dark slate shadow grid.',
    svg: shadowCast(),
    labels: [],
  },
  'spatial-angle-match': {
    domain: 'spatial',
    mechanic: 'Estimate uncalibrated compass wedge angles or match an identical wedge at a new orientation.',
    interaction: 'Gauge the illuminated astrolabe sector and pick the matching degree or wedge.',
    object: 'An uncalibrated brass astrolabe dial illuminating a 72-degree green wedge beside degree plates.',
    distinction: 'Continuous angular magnitude estimation and rotation invariance, distinct from grid paths.',
    concept: 'An uncalibrated compass dial illuminates a crisp geometric sector beside 72° and 90° plates.',
    svg: angleMatch(),
    labels: [label(248, 68, '72°', 22, PAPER), label(248, 132, '90°', 22, GREEN_EDGE)],
  },
  'spatial-path-mirror': {
    domain: 'spatial',
    mechanic: 'Reflect a directed constellation path across a vertical, horizontal, or diagonal mirror axis.',
    interaction: 'Trace the mirrored path mentally and tap the matching reflected trajectory.',
    object: 'Two paired boards flanking a golden dashed mirror axis reflecting an emerald elbow path.',
    distinction: 'Directed polyline reflection across arbitrary axes, distinct from static tile mosaics.',
    concept: 'An emerald directed elbow trail reflects cleanly across a golden vertical mirror axis.',
    svg: pathMirror(),
    labels: [],
  },
  'flexibility-odd-even-rule': {
    domain: 'flexibility',
    mechanic: 'Switch between judging whether a 2-digit numeral is Less/Greater than 50 or Odd/Even on shared dual-labeled paddles.',
    interaction: 'Read the active rule banner and tap the dual-labeled paddle matching the active rule.',
    object: 'A dashed-frame 24 card between an ODD / EVEN banner and shared bivalent paddles.',
    distinction: 'Monsell/Meiran bivalent numerical task switching on shared response keys.',
    concept: 'A dashed numeral 24 sits under an ODD / EVEN banner above dual-labeled bivalent paddles.',
    svg: oddEvenRule(),
    labels: [label(160, 31, 'ODD / EVEN', 14, PAPER), label(160, 91, '24', 34, INK), label(91, 159, '<50 · ODD', 13, PURPLE_EDGE), label(229, 159, '>50 · EVEN', 13, PAPER)],
  },
  'flexibility-go-reverse': {
    domain: 'flexibility',
    mechanic: 'Tap numbered stepping stones Low-to-High or High-to-Low as the active direction cue flips unpredictably.',
    interaction: 'Check the HIGH → LOW or LOW → HIGH cue and tap every stone in exact order.',
    object: 'Three numbered stepping stones 18, 11, and 6 beneath a HIGH → LOW reversal cue.',
    distinction: 'Direction-reversing sequential order inhibition, distinct from fixed ascending sweeps.',
    concept: 'Three numbered stepping stones align above a leftward reversal arrow under a HIGH → LOW banner.',
    svg: goReverse(),
    labels: [label(160, 32, 'HIGH → LOW', 14, PAPER), label(72, 110, '18', 26, PAPER), label(160, 110, '11', 26, INK), label(248, 110, '6', 26, PURPLE_EDGE)],
  },
  'spatial-compass-turn': {
    domain: 'spatial',
    mechanic: 'Apply chained clockwise and counterclockwise turns from a starting compass heading to find the final bearing.',
    interaction: 'Read the starting compass needle and turn chips, then tap the final heading.',
    object: 'A brass compass rose pointing North with a clockwise turn arc beside +90° CW and E plates.',
    distinction: 'Pure mental compass-heading rotation, distinct from grid navigation or angle estimation.',
    concept: 'A brass compass rose pointing North arcs clockwise beside +90° CW and East bearing plates.',
    svg: compassTurn(),
    labels: [label(245, 66, '+90° CW', 16, GREEN_EDGE), label(245, 132, 'EAST', 18, PAPER)],
  },
  'spatial-slice-view': {
    domain: 'spatial',
    mechanic: 'Inspect a golden cutting plane slicing through a 3D geometric solid and choose the exact 2D cross section.',
    interaction: 'Visualize the 2D cut face inside the 3D solid and tap the matching silhouette.',
    object: 'A green cylinder sliced horizontally by a golden plane pointing to a circular 2D cross section.',
    distinction: '3D-to-2D geometric plane slicing, distinct from orthographic shadow projection or cube nets.',
    concept: 'A golden plane slices horizontally through a 3D cylinder to reveal a circular 2D cross section.',
    svg: sliceView(),
    labels: [],
  },
};
