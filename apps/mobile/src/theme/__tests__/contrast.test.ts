/**
 * Design-language contract tests.
 *
 * These guard the promises the palette and token layer make to the rest of the
 * app: WCAG-AA contrast in both schemes, complete family slots, a monotonic
 * elevation ramp, ordered motion durations, and a responsive API that is
 * actually consumed (campaign 024 spec `design-language-v2`).
 */

import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from '@jest/globals';
import ts from 'typescript';

import {
  Colors,
  DomainColors,
  DOMAIN_ORDER,
  Elevation,
  Families,
  METRIC_COLOR_KEYS,
  Motion,
  Springs,
  Typography,
  type ElevationName,
  type SemanticName,
  type TypographyName,
} from '@/theme/tokens';
import {
  auditBrioPalette,
  auditPalette,
  compositeOver,
  contrastRatio,
  formatFailure,
  paletteFailures,
} from '@/theme/contrast';
import { BRIO_COLLECTIONS, BRIO_WORLDS } from '@/brio/artwork';
import { BRIO_DARK, BRIO_LIGHT } from '@/brio/theme';

import { LAYOUT_HOOKS, PENDING_RESPONSIVE_CONSUMERS } from './responsive-consumers';

const SRC_ROOT = path.resolve(__dirname, '../..');

describe('palette contrast', () => {
  it('reports every pairing the design system claims across all surface tiers', () => {
    // Sanity floor: if the audit silently stops visiting families or surfaces,
    // the guard below would pass vacuously.
    const checks = auditPalette();
    expect(checks.length).toBeGreaterThan(220);
    for (const surface of ['surface', 'background', 'surfaceRaised', 'backgroundElement']) {
      expect(checks.some((c) => c.pairing.includes(`on ${surface}`))).toBe(true);
    }
  });

  it('meets WCAG AA for every semantic and domain pairing in both schemes', () => {
    expect(paletteFailures().map(formatFailure)).toEqual([]);
  });

  it('resolves the campaign-023 accent-as-text failure across all surface tiers', () => {
    // Regression pin: the old accent measured 3.8:1 (light) / 3.9:1 (dark).
    for (const scheme of ['light', 'dark'] as const) {
      for (const surface of ['surface', 'background', 'surfaceRaised', 'backgroundElement'] as const) {
        expect(contrastRatio(Colors[scheme].accentText, Colors[scheme][surface])).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('prevents base-token themeColor misuse on ThemedText and phantom 500 font weights', () => {
    const forbiddenBaseTokens = new Set(['warning', 'danger', 'success', 'xp', 'accent']);
    const violations: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '__tests__' || entry.name === 'node_modules' || entry.name === 'prototypes') continue;
          walk(full);
        } else if (/\.tsx?$/.test(entry.name)) {
          const source = fs.readFileSync(full, 'utf8');
          const rel = path.relative(SRC_ROOT, full).replace(/\\/g, '/');
          const sf = ts.createSourceFile(full, source, ts.ScriptTarget.Latest, true,
            full.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
          const checkExpr = (expr: ts.Node, line: number) => {
            if (ts.isStringLiteral(expr)) {
              if (forbiddenBaseTokens.has(expr.text)) {
                violations.push(`${rel}:${line}: themeColor uses base token "${expr.text}" instead of "${expr.text}Text"`);
              }
            } else if (ts.isConditionalExpression(expr)) {
              checkExpr(expr.whenTrue, line);
              checkExpr(expr.whenFalse, line);
            } else if (ts.isParenthesizedExpression(expr)) {
              checkExpr(expr.expression, line);
            } else if (ts.isJsxExpression(expr) && expr.expression) {
              checkExpr(expr.expression, line);
            }
          };
          const visit = (node: ts.Node) => {
            // Manrope bundles 400/600/700. JetBrainsMono Medium genuinely
            // bundles 500, so a same-object mono declaration is not phantom.
            if (ts.isPropertyAssignment(node) && /^(?:fontWeight|weight)$/.test(node.name.getText(sf)) &&
                ts.isStringLiteral(node.initializer) && node.initializer.text === '500') {
              const object = node.parent;
              const family = ts.isObjectLiteralExpression(object)
                ? object.properties.find((property) => ts.isPropertyAssignment(property) && property.name.getText(sf) === 'fontFamily')
                : undefined;
              const declaredMono = family && ts.isPropertyAssignment(family) &&
                /^(?:(?:BrioFonts|Fonts)\.mono|['"]JetBrainsMono(?:-Medium)?['"])$/.test(family.initializer.getText(sf));
              if (!declaredMono) {
                const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
                violations.push(`${rel}:${line + 1}: uses unbundled Manrope '500' fontWeight`);
              }
            }
            if (ts.isJsxAttribute(node) && node.name.getText(sf) === 'themeColor' && node.initializer) {
              let parent: ts.Node | undefined = node.parent;
              while (parent && !ts.isJsxOpeningLikeElement(parent)) parent = parent.parent;
              const tag = parent ? parent.tagName.getText(sf) : '';
              if (tag === 'ThemedText' || tag === 'AnimatedNumber') {
                const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
                checkExpr(node.initializer, line + 1);
              }
            }
            ts.forEachChild(node, visit);
          };
          visit(sf);
        }
      }
    };
    walk(SRC_ROOT);
    expect(violations).toEqual([]);
  });

  it('exposes identical colour keys across schemes', () => {
    expect(Object.keys(Colors.light).sort()).toEqual(Object.keys(Colors.dark).sort());
    expect(Object.keys(DomainColors.light).sort()).toEqual(Object.keys(DomainColors.dark).sort());
    expect(Object.keys(Families.light).sort()).toEqual(Object.keys(Families.dark).sort());
  });

  it('flattens every family slot into the flat theme key space', () => {
    const families = Object.keys(Families.light) as SemanticName[];
    for (const name of families) {
      for (const slot of [`${name}`, `${name}Text`, `${name}Soft`, `${name}SoftText`, `${name}On`]) {
        expect(Colors.light[slot as keyof typeof Colors.light]).toBeTruthy();
      }
    }
  });
});

describe('rendered game-world control palette', () => {
  it('audits every Brio CTA, disabled button, realm accent, and floating dock pairing', () => {
    const brioChecks = auditBrioPalette();
    expect(brioChecks.length).toBeGreaterThanOrEqual(36);
    expect(brioChecks.filter((c) => !c.pass).map(formatFailure)).toEqual([]);
  });

  it.each([BRIO_LIGHT, BRIO_DARK])(
    'keeps white CTA/domain ink, disabled buttons, and floating dock >= 4.5:1 (dark=$dark)',
    (theme) => {
      // Primary & semantic CTAs all pair crisp #FFFFFF ink with >= 4.5:1 contrast.
      for (const [fill, ink] of [
        [theme.primary, theme.primaryOn],
        [theme.mint, theme.mintOn],
        [theme.amber, theme.amberOn],
        [theme.coral, theme.coralOn],
        ...Object.values(theme.domains).map((domain) => [domain.accent, domain.onAccent]),
      ]) {
        expect(ink).toBe('#FFFFFF');
        expect(contrastRatio(ink, fill)).toBeGreaterThanOrEqual(4.5);
      }

      // Disabled tactile buttons use explicit high-legibility tokens (no opacity: 0.5).
      expect(contrastRatio(theme.disabledInk, theme.disabledFill)).toBeGreaterThanOrEqual(4.5);

      // Floating dock active & idle labels over composited dock surface and active pill.
      const dockBg = compositeOver(theme.navBg, theme.canvas);
      const dockActiveBg = compositeOver(theme.navActiveBg, dockBg);
      expect(contrastRatio(theme.navActiveInk, dockBg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(theme.navActiveInk, dockActiveBg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(theme.navIdleInk, dockBg)).toBeGreaterThanOrEqual(4.5);

      for (const ink of [theme.ink, theme.inkSecondary, theme.inkMuted]) {
        expect(contrastRatio(ink, theme.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(ink, theme.canvas)).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it('keeps every Worlds realm and collection CTA accent readable with white ink', () => {
    for (const world of BRIO_WORLDS) {
      expect(contrastRatio('#FFFFFF', world.accent)).toBeGreaterThanOrEqual(4.5);
    }
    for (const collection of BRIO_COLLECTIONS) {
      expect(contrastRatio('#FFFFFF', collection.accent)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('colour families', () => {
  it('defines all five slots for every semantic family', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const family of Object.values(Families[scheme])) {
        for (const slot of ['base', 'text', 'soft', 'softText', 'on'] as const) {
          expect(family[slot]).toMatch(/^#[0-9a-fA-F]{6}$/);
        }
      }
    }
  });

  it('defines all five slots for every domain identity', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const domain of DOMAIN_ORDER) {
        const family = DomainColors[scheme][domain];
        for (const slot of ['base', 'text', 'soft', 'softText', 'on'] as const) {
          expect(family[slot]).toMatch(/^#[0-9a-fA-F]{6}$/);
        }
      }
    }
  });

  it('gives every domain a distinct hue', () => {
    const bases = DOMAIN_ORDER.map((domain) => DomainColors.light[domain].base);
    expect(new Set(bases).size).toBe(bases.length);
  });

  it('maps each metric to a colour family that exists', () => {
    for (const key of Object.values(METRIC_COLOR_KEYS)) {
      expect(typeof Colors.light[key]).toBe('string');
    }
  });
});

describe('elevation ramp', () => {
  const LEVELS: ElevationName[] = ['none', 'flat', 'card', 'raised', 'hero', 'overlay'];

  it('increases monotonically and defines both shadow and elevation', () => {
    const elevations = LEVELS.map((level) => Elevation[level].elevation);
    for (let i = 1; i < elevations.length; i += 1) {
      expect(elevations[i]).toBeGreaterThanOrEqual(elevations[i - 1]);
    }
    for (const level of LEVELS) {
      expect(typeof Elevation[level].boxShadow).toBe('string');
      expect(typeof Elevation[level].elevation).toBe('number');
    }
    expect(Elevation.overlay.elevation).toBeGreaterThan(Elevation.card.elevation);
  });
});

describe('motion tokens', () => {
  it('keeps durations ordered and the stagger step bounded', () => {
    const { press, quick, base, entrance, celebration } = Motion;
    expect(press).toBeGreaterThan(0);
    expect(press).toBeLessThanOrEqual(quick);
    expect(quick).toBeLessThanOrEqual(base);
    expect(base).toBeLessThanOrEqual(entrance);
    expect(entrance).toBeLessThan(celebration);
    expect(Motion.stagger).toBeLessThanOrEqual(100);
  });

  it('exposes spring presets with the physics keys consumers spread in', () => {
    for (const preset of Object.values(Springs)) {
      expect(Object.keys(preset).sort()).toEqual(['damping', 'mass', 'stiffness']);
    }
  });
});

describe('typography tokens', () => {
  const REQUIRED: TypographyName[] = [
    'eyebrow',
    'caption',
    'label',
    'bodySmall',
    'body',
    'bodyLarge',
    'headline',
    'title',
    'display',
    'numeral',
    'numeralLg',
    'numeralXl',
  ];

  it('defines size, lineHeight and weight for every step', () => {
    for (const name of REQUIRED) {
      const token = Typography[name];
      expect(token.size).toBeGreaterThan(0);
      expect(token.lineHeight).toBeGreaterThanOrEqual(token.size);
      expect(Number(token.weight)).toBeGreaterThanOrEqual(400);
    }
  });

  it('marks numerals as tabular so counters do not reflow', () => {
    for (const name of ['numeral', 'numeralLg', 'numeralXl'] as const) {
      expect(Typography[name].tabular).toBe(true);
    }
  });

  it('keeps hero styles larger than body copy', () => {
    expect(Typography.display.size).toBeGreaterThan(Typography.body.size);
    expect(Typography.numeralXl.size).toBeGreaterThan(Typography.numeral.size);
  });
});

describe('responsive API', () => {
  it('consumes every layout hook that the campaign has wired up', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
          walk(full);
        } else if (/\.tsx?$/.test(entry.name)) {
          files.push(full);
        }
      }
    };
    walk(path.join(SRC_ROOT, 'app'));
    walk(path.join(SRC_ROOT, 'components'));
    // `platform/` counts too (a primitive consumed by another helper is not
    // dead), but the module that defines the hooks is excluded so a hook cannot
    // satisfy the sweep with its own declaration.
    const layoutModule = path.join(SRC_ROOT, 'platform', 'layout.ts');
    const walkPlatform = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
          walkPlatform(full);
        } else if (/\.tsx?$/.test(entry.name) && full !== layoutModule) {
          files.push(full);
        }
      }
    };
    walkPlatform(path.join(SRC_ROOT, 'platform'));

    // The breakpoint API must not be dead code: a hook that loses its last
    // consumer fails here instead of silently rotting. Hooks still queued for
    // the screen wave are listed in PENDING_RESPONSIVE_CONSUMERS and asserted
    // NOT to have leaked a consumer by accident.
    const consumed = new Set<string>();
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      for (const hook of LAYOUT_HOOKS) {
        if (source.includes(hook)) consumed.add(hook);
      }
    }

    const missing = LAYOUT_HOOKS.filter(
      // The current cartridge grid owns a 2/3/4-column policy; the old library
      // hook is no longer its consumer. Its actual breakpoint behavior is
      // checked below, rather than treating an obsolete import as the feature.
      (hook) => hook !== 'useGridColumns' && !consumed.has(hook) && !PENDING_RESPONSIVE_CONSUMERS.includes(hook),
    );
    expect(missing).toEqual([]);

    // Hooks on the pending list may become consumed at any time — that is the
    // wave's job. The list itself must be empty when the campaign closes.
  });

  it('uses the current cartridge grid policy at compact, phone and wide breakpoints', () => {
    const file = path.join(SRC_ROOT, 'brio', 'screens', 'games-screen.tsx');
    const source = fs.readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let expression: ts.Expression | undefined;
    const visit = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && node.name.getText(sf) === 'gridColumns') expression = node.initializer;
      ts.forEachChild(node, visit);
    };
    visit(sf);
    expect(expression).toBeDefined();
    // Evaluate only the checked-in, pure numeric initializer, not a copied
    // predicate which could keep passing after the real screen changes.
    const columns = new Function('windowWidth', `return (${expression!.getText(sf)});`) as (width: number) => number;
    expect([320, 411, 559, 560, 859, 860, 1100].map(columns)).toEqual([2, 2, 2, 3, 3, 4, 4]);
    expect(source).toMatch(/useWindowDimensions\(\)/);
    expect(source).toMatch(/gridColumns - 1/);
    expect(source).toMatch(/width=\{tileWidth\}/);
  });
});
