#!/usr/bin/env node
/**
 * Deterministic flat-2D Atelier domain & workout emblem compiler.
 * Generates 9 crisp 512x512 RGBA PNG emblems in apps/mobile/assets/artwork/.
 *
 * Usage:
 *   node scripts/artwork/generate-emblems.mjs [--check] [--help]
 *     --check   verify every emitted byte without modifying the checkout
 *     --help    print usage and exit 0
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const USAGE = 'Usage: node scripts/artwork/generate-emblems.mjs [--check] [--help]';
const args = process.argv.slice(2);
// Validate CLI args before loading @resvg/resvg-js so --help and usage-error
// probes succeed in hermetic jobs (e.g. durable-state) without npm ci.
for (const a of args) {
  if (a === '--check' || a === '--help') continue;
  console.error(`${a.startsWith('-') ? 'Unknown option' : 'Unexpected argument'}: ${a}\n`);
  console.error(USAGE);
  process.exit(2);
}
if (args.includes('--help')) {
  console.log(USAGE);
  process.exit(0);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(root, 'apps/mobile/package.json'));
const { Resvg } = require('@resvg/resvg-js');

const check = args.includes('--check');
const outDir = path.join(root, 'apps/mobile/assets/artwork');

const render = (body) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 256 256">${body}</svg>`;
  return new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng();
};

function emit(file, bytes) {
  if (check) {
    if (!fs.existsSync(file) || !Buffer.from(fs.readFileSync(file)).equals(Buffer.from(bytes))) {
      throw new Error(`Emblem drift: ${path.relative(root, file)}`);
    }
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

/** Architectural flat offset shadow (no blur, works cleanly on Light and Dark). */
const shadow = (body, dx = -8, dy = 10, opacity = 0.16) =>
  `<g transform="translate(${dx} ${dy})" opacity="${opacity}">${body}</g>`;

const EMBLEMS = {
  // 1. Memory — Rose (#C82D6B / #F472B6 / #FCE7F3): Interlocking stacked cards with dot motif
  memory: () => {
    const backCard = `<rect x="114" y="66" width="96" height="128" rx="14" fill="#F3A6BE"/>`;
    const backDots = [
      [142, 134], [178, 134],
      [142, 168], [178, 168],
    ].map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="10.5" fill="#B5225C"/>`).join('');

    const frontShape = `M64 46 H134 A14 14 0 0 1 148 60 V160 A14 14 0 0 1 134 174 H60 A14 14 0 0 1 46 160 V64 Z`;
    const frontCard = `<path d="${frontShape}" fill="#C82D6B"/>`;
    const frontDots = [
      [80, 108], [114, 108],
      [80, 142], [114, 142],
    ].map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="10.5" fill="#FCE7F3"/>`).join('');

    return (
      shadow(`<rect x="114" y="66" width="96" height="128" rx="14" fill="#C82D6B"/>`, -8, 10, 0.22)
      + shadow(`<path d="${frontShape}" fill="#A82257"/>`, -8, 10, 0.24)
      + backCard + backDots + frontCard + frontDots
    );
  },

  // 2. Attention — Vermilion (#D9531E / #FB923C / #F59E0B): Optical lens isolating one target tile on a 3x3 dot grid
  attention: () => {
    const coords = [64, 120, 176];
    const dots = [];
    for (const cy of coords) {
      for (const cx of coords) {
        if (cx === 120 && cy === 120) continue;
        dots.push(`<circle cx="${cx}" cy="${cy}" r="19" fill="#FDBA74"/>`);
      }
    }
    const target = `<rect x="98" y="98" width="44" height="44" rx="7" fill="#F59E0B"/>`;
    const lensRing = `<circle cx="120" cy="120" r="64" fill="none" stroke="#D9531E" stroke-width="14"/>`;
    const handle = `<line x1="166" y1="166" x2="206" y2="206" stroke="#D9531E" stroke-width="22" stroke-linecap="round"/>`
      + `<line x1="176" y1="176" x2="204" y2="204" stroke="#B54114" stroke-width="10" stroke-linecap="round"/>`;
    const lensShadow = `<circle cx="120" cy="120" r="64" fill="none" stroke="#B54114" stroke-width="14"/>`
      + `<line x1="166" y1="166" x2="206" y2="206" stroke="#B54114" stroke-width="22" stroke-linecap="round"/>`;

    return (
      shadow(lensShadow, -6, 9, 0.18)
      + dots.join('')
      + `<circle cx="120" cy="120" r="57" fill="#FFF7ED" opacity="0.88"/>`
      + target
      + lensRing
      + handle
    );
  },

  // 3. Speed — Ochre Gold (#B47B00 / #CA8A04 / #FACC15 / #FEF3C7): Kinetic split-dial chronometer arc
  speed: () => {
    const cx = 128, cy = 152, rOuter = 94, rInner = 78;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const pt = (r, deg) => [
      (cx + r * Math.cos(toRad(deg))).toFixed(2),
      (cy + r * Math.sin(toRad(deg))).toFixed(2),
    ];
    // 220° arch from 160° to 380° (20°)
    const [ox1, oy1] = pt(rOuter, 155);
    const [ox2, oy2] = pt(rOuter, 25);
    const [ix1, iy1] = pt(rInner, 155);
    const [ix2, iy2] = pt(rInner, 25);

    const dialFace = `<path d="M${ix1} ${iy1} A${rInner} ${rInner} 0 1 1 ${ix2} ${iy2} L${cx} ${cy} Z" fill="#FEF3C7"/>`;
    const rim = `<path d="M${ox1} ${oy1} A${rOuter} ${rOuter} 0 1 1 ${ox2} ${oy2} L${ix2} ${iy2} A${rInner} ${rInner} 0 1 0 ${ix1} ${iy1} Z" fill="#CA8A04"/>`;
    const ticks = [175, 205, 235, 270, 305, 335, 365].map((deg, idx) => {
      const len = idx % 3 === 0 ? 18 : 12;
      const [x1, y1] = pt(rInner - 6, deg);
      const [x2, y2] = pt(rInner - 6 - len, deg);
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#8A5E00" stroke-width="${idx % 3 === 0 ? 7 : 5}" stroke-linecap="round"/>`;
    }).join('');
    // Tapered needle pointing to ~315° (upper-right)
    const needle = `<path d="M114 166 L124 140 L182 104 L144 160 Z" fill="#B47B00"/>`
      + `<circle cx="${cx}" cy="${cy}" r="11" fill="#FEF3C7" stroke="#8A5E00" stroke-width="5"/>`;

    return (
      shadow(dialFace + rim, -8, 10, 0.22)
      + dialFace
      + rim
      + ticks
      + needle
    );
  },

  // 4. Math — Royal Blue (#2563EB / #60A5FA / #1D4ED8): Balanced geometric fulcrum with square & triangle
  math: () => {
    const beam = `<rect x="26" y="132" width="204" height="22" rx="6" fill="#2563EB"/>`;
    const square = `<rect x="44" y="64" width="54" height="54" rx="7" fill="#2563EB"/>`;
    const triangle = `<polygon points="184,62 216,118 152,118" fill="#3B82F6"/>`;
    const pivotLeft = `<polygon points="128,154 96,210 128,210" fill="#2563EB"/>`;
    const pivotRight = `<polygon points="128,154 128,210 160,210" fill="#1D4ED8"/>`;

    return (
      shadow(beam + square + triangle + `<polygon points="128,154 96,210 160,210" fill="#2563EB"/>`, -8, 10, 0.2)
      + square
      + triangle
      + beam
      + pivotLeft
      + pivotRight
    );
  },

  // 5. Language — Sky Cerulean (#0284C7 / #38BDF8 / #E0F2FE): Open editorial folio + faceted speech prism
  language: () => {
    const spine = `<path d="M34 86 V190 C34 196 38 200 44 200 H112 C120 200 126 205 128 208 C130 205 136 200 144 200 H212 C218 200 222 196 222 190 V86 H144 C136 86 130 92 128 98 C126 92 120 86 112 86 Z" fill="#0369A1"/>`;
    const leftPage = `<path d="M46 72 H112 C121 72 128 79 128 88 V188 C124 184 118 182 110 182 H46 Z" fill="#0EA5E9"/>`;
    const rightPage = `<path d="M128 88 C128 79 135 72 144 72 H210 V182 H146 C138 182 132 184 128 188 Z" fill="#E0F2FE"/>`;
    // Overlapping faceted speech bubble prism on upper-right
    const prismBase = `<path d="M140 50 H232 V132 H186 L158 158 V132 H140 Z" fill="#0284C7"/>`;
    const prismFacet = `<polygon points="140,50 232,50 140,132" fill="#7DD3FC"/>`;

    return (
      shadow(spine, -8, 10, 0.2)
      + spine
      + leftPage
      + rightPage
      + prismBase
      + prismFacet
    );
  },

  // 6. Logic — Teal (#0D9488 / #2DD4BF / #0F766E): Connected deductive node-and-key circuit path
  logic: () => {
    // Secondary soft mint-teal branch
    const branch = `<path d="M62 188 H108 V92" fill="none" stroke="#5EEAD4" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<circle cx="108" cy="74" r="22" fill="#5EEAD4"/>`
      + `<path d="M148 134 H174 V196 H148 V148" fill="none" stroke="#5EEAD4" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`;
    // Primary deep teal deductive route + key stem
    const route = `<path d="M62 188 V132 H134 V74 H198" fill="none" stroke="#0D9488" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>`;
    const startNode = `<circle cx="62" cy="188" r="20" fill="#5EEAD4" stroke="#0F766E" stroke-width="11"/>`;
    const keyHead = `<circle cx="200" cy="74" r="20" fill="#CCFBF1" stroke="#0D9488" stroke-width="11"/>`;
    const keyStem = `<path d="M200 94 V166 M200 138 H182 M200 158 H184" fill="none" stroke="#0F766E" stroke-width="12" stroke-linecap="round"/>`;

    return (
      shadow(route + startNode + keyHead + keyStem, -7, 9, 0.2)
      + branch
      + route
      + startNode
      + keyHead
      + keyStem
    );
  },

  // 7. Flexibility — Violet (#7C3AED / #A78BFA / #6D28D9): Dual-arrow cycle between circle tile & triangle tile
  flexibility: () => {
    const leftTile = `<rect x="34" y="96" width="66" height="66" rx="14" fill="#7C3AED"/>`
      + `<circle cx="67" cy="129" r="19" fill="#DDD6FE"/>`;
    const rightTile = `<rect x="156" y="96" width="66" height="66" rx="14" fill="#C4B5FD"/>`
      + `<polygon points="189,108 209,146 169,146" fill="#6D28D9"/>`;
    const topArc = `<path d="M84 74 A66 66 0 0 1 172 74" fill="none" stroke="#7C3AED" stroke-width="14" stroke-linecap="round"/>`
      + `<polygon points="184,82 174,52 152,76" fill="#7C3AED"/>`
      + `<polygon points="72,82 82,52 104,76" fill="#7C3AED"/>`;
    const botArc = `<path d="M172 184 A66 66 0 0 1 84 184" fill="none" stroke="#7C3AED" stroke-width="14" stroke-linecap="round"/>`
      + `<polygon points="72,176 82,206 104,182" fill="#7C3AED"/>`
      + `<polygon points="184,176 174,206 152,182" fill="#7C3AED"/>`;

    return (
      shadow(leftTile + rightTile, -7, 9, 0.2)
      + topArc
      + botArc
      + leftTile
      + rightTile
    );
  },

  // 8. Spatial — Forest Green (#15803D / #4ADE80 / #166534): Isometric folded origami polyomino
  spatial: () => {
    // Crisp isometric 4-tone origami V-fold cube
    const silhouette = `<polygon points="128,224 44,172 44,86 86,60 128,86 170,60 212,86 212,172" fill="#15803D"/>`;
    const leftWall = `<polygon points="44,86 128,138 128,224 44,172" fill="#15803D"/>`;
    const leftTop = `<polygon points="44,86 86,60 86,112" fill="#166534"/>`;
    const innerLeft = `<polygon points="86,60 128,86 128,138 86,112" fill="#86EFAC"/>`;
    const rightTop = `<polygon points="128,86 170,60 212,86 128,138" fill="#86EFAC"/>`;
    const rightFront = `<polygon points="128,138 170,112 170,198 128,224" fill="#166534"/>`;
    const rightSide = `<polygon points="170,112 212,86 212,172 170,198" fill="#22C55E"/>`;

    return (
      shadow(silhouette, -6, 12, 0.22)
      + leftWall
      + leftTop
      + innerLeft
      + rightTop
      + rightFront
      + rightSide
    );
  },

  // 9. Workout Assembly — Today's Workout hero composite (fulcrum + origami + chronometer + violet prism)
  'workout-assembly': () => {
    // Fulcrum base (Math blue)
    const beam = `<rect x="20" y="168" width="216" height="18" rx="6" fill="#2563EB"/>`;
    const pivotL = `<polygon points="128,186 102,226 128,226" fill="#2563EB"/>`;
    const pivotR = `<polygon points="128,186 128,226 154,226" fill="#1D4ED8"/>`;

    // Center chronometer arch (Speed gold)
    const cx = 128, cy = 152, rO = 56, rI = 45;
    const toRad = (d) => (d * Math.PI) / 180;
    const pt = (r, d) => [(cx + r * Math.cos(toRad(d))).toFixed(2), (cy + r * Math.sin(toRad(d))).toFixed(2)];
    const [ox1, oy1] = pt(rO, 155);
    const [ox2, oy2] = pt(rO, 25);
    const [ix1, iy1] = pt(rI, 155);
    const [ix2, iy2] = pt(rI, 25);
    const dial = `<path d="M${ix1} ${iy1} A${rI} ${rI} 0 1 1 ${ix2} ${iy2} L${cx} ${cy} Z" fill="#FEF3C7"/>`
      + `<path d="M${ox1} ${oy1} A${rO} ${rO} 0 1 1 ${ox2} ${oy2} L${ix2} ${iy2} A${rI} ${rI} 0 1 0 ${ix1} ${iy1} Z" fill="#CA8A04"/>`
      + [180, 225, 270, 315, 360].map((d) => {
        const [x1, y1] = pt(rI - 4, d);
        const [x2, y2] = pt(rI - 12, d);
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#8A5E00" stroke-width="4" stroke-linecap="round"/>`;
      }).join('')
      + `<path d="M120 158 L126 144 L158 122 L136 154 Z" fill="#B47B00"/>`
      + `<circle cx="${cx}" cy="${cy}" r="6" fill="#FEF3C7" stroke="#8A5E00" stroke-width="3"/>`;

    // Left mini origami polyomino (Spatial green)
    const origami = `<g transform="translate(18 82) scale(0.36)">`
      + `<polygon points="44,86 128,138 128,224 44,172" fill="#15803D"/>`
      + `<polygon points="86,60 128,86 128,138 86,112" fill="#86EFAC"/>`
      + `<polygon points="128,86 170,60 212,86 128,138" fill="#86EFAC"/>`
      + `<polygon points="128,138 170,112 170,198 128,224" fill="#166534"/>`
      + `<polygon points="170,112 212,86 212,172 170,198" fill="#22C55E"/>`
      + `</g>`;

    // Right faceted crystal prism (Flexibility violet)
    const prism = `<polygon points="204,80 180,124 204,164" fill="#A78BFA"/>`
      + `<polygon points="204,80 228,124 204,164" fill="#7C3AED"/>`
      + `<polygon points="204,80 192,124 204,124" fill="#DDD6FE"/>`
      + `<polygon points="204,124 228,124 204,164" fill="#5B21B6"/>`;

    return `<g transform="translate(0 -20)">`
      + shadow(beam + `<polygon points="128,186 102,226 154,226" fill="#2563EB"/>`, -6, 8, 0.2)
      + dial
      + origami
      + prism
      + beam
      + pivotL
      + pivotR
      + `</g>`;
  },
};

let totalBytes = 0;
for (const [name, build] of Object.entries(EMBLEMS)) {
  const bytes = render(build());
  if (bytes.readUInt32BE(16) !== 512 || bytes.readUInt32BE(20) !== 512) {
    throw new Error(`Wrong emblem dimensions: ${name}`);
  }
  emit(path.join(outDir, `${name}.png`), bytes);
  totalBytes += bytes.length;
}

console.log(`${check ? 'Verified' : 'Generated'} ${Object.keys(EMBLEMS).length} emblems; ${totalBytes} bytes.`);
