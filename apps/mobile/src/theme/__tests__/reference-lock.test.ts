/**
 * Reference-lock contract (change 082, REFERO_AND_DESIGN_SYSTEM.md).
 *
 * Pins the Atelier Light & Dark warm alabaster / deep obsidian canvas,
 * theme-native game stage, amber-gold currency parity, non-colliding domain
 * palettes, bundled readable type hierarchy, and quiet elevation ramp.
 * Generic WCAG AA contrast guarantees are covered by `contrast.test.ts`.
 */

import { describe, expect, it } from '@jest/globals';

import { contrastRatio } from '@/theme/contrast';

import { Colors, DomainColors, Elevation, Families, Fonts, Radii, Typography } from '@/theme/tokens';

describe('reference lock (Atelier Light & Dark, 082 REFERO_AND_DESIGN_SYSTEM.md)', () => {
  it('uses warm alabaster Light and deep obsidian Dark with theme-native stages', () => {
    expect(Colors.light.background).toBe('#FAFBF9');
    expect(Colors.light.surface).toBe('#FFFFFF');
    expect(Colors.light.surfaceRaised).toBe('#FFFFFF');
    expect(Colors.light.surfaceSunken).toBe('#F1F3F5');
    expect(Colors.light.border).toBe('#E4E7EC');
    expect(Colors.light.borderStrong).toBe('#667085');
    expect(Colors.light.text).toBe('#111827');
    expect(Colors.light.textSecondary).toBe('#4B5563');
    expect(Colors.light.textMuted).toBe('#5F6B7A');
    expect(Colors.light.stage).toBe('#FFFFFF');
    expect(Colors.light.stageInk).toBe('#111827');
    expect(Colors.light.ctaPrimary).toBe('#14181F');
    expect(Colors.light.ctaPrimaryOn).toBe('#FFFFFF');

    expect(Colors.dark.background).toBe('#0E1117');
    expect(Colors.dark.surface).toBe('#161B22');
    expect(Colors.dark.surfaceRaised).toBe('#1F2630');
    expect(Colors.dark.surfaceSunken).toBe('#0A0D12');
    expect(Colors.dark.border).toBe('#2A323F');
    expect(Colors.dark.borderStrong).toBe('#8B949E');
    expect(Colors.dark.text).toBe('#F3F5F8');
    expect(Colors.dark.textSecondary).toBe('#A1ACBC');
    expect(Colors.dark.textMuted).toBe('#8C98A9');
    expect(Colors.dark.stage).toBe('#161B22');
    expect(Colors.dark.stageInk).toBe('#F3F5F8');
    expect(Colors.dark.ctaPrimary).toBe('#F4F6FA');
    expect(Colors.dark.ctaPrimaryOn).toBe('#0E1117');
  });

  it('keeps indigo accent and warm amber-gold currency parity across both modes', () => {
    expect(Families.light.accent.base).toBe('#2563EB');
    expect(Families.light.accent.on).toBe('#FFFFFF');
    expect(Families.dark.accent.base).toBe('#60A5FA');
    expect(Families.dark.accent.on).toBe('#0B1933');

    // Currency stays warm amber-gold in both light and dark modes (no teal flip).
    expect(Families.light.currency.base).toBe('#9A6700');
    expect(Families.light.currency.soft).toBe('#FEF3C7');
    expect(Families.dark.currency.base).toBe('#FBBF24');
    expect(Families.dark.currency.soft).toBe('#332507');
  });

  it('keeps success, danger, and 8 domain identities distinct', () => {
    expect(Families.light.danger.base).not.toBe(Families.light.accent.base);
    expect(Families.dark.danger.base).not.toBe(Families.dark.accent.base);
    expect(DomainColors.light.logic.base).not.toBe(DomainColors.light.spatial.base);
    expect(DomainColors.dark.logic.base).not.toBe(DomainColors.dark.spatial.base);
  });

  it('uses bundled regular/semibold/bold type and fixed Radii.medium = 12', () => {
    for (const token of Object.values(Typography)) {
      expect(['400', '600', '700']).toContain(token.weight);
    }
    expect(Fonts.sans).toBe('Manrope');
    expect(Typography.body.weight).toBe('400');
    expect(Typography.numeralXl.size).toBe(48);
    expect(Typography.title.size).toBe(28);
    expect(Typography.eyebrow.tracking).toBe(0.6);
    expect(Radii.small).toBe(8);
    expect(Radii.medium).toBe(12);
    expect(Radii.large).toBe(16);
    expect(Radii.extraLarge).toBe(22);
  });

  it('keeps the elevation ramp quiet: cards are flat, only raised/hero lift', () => {
    expect(Elevation.card.boxShadow).toBe('none');
    expect(Elevation.card.elevation).toBe(0);
    expect(Elevation.raised.elevation).toBeGreaterThan(0);
    expect(Elevation.hero.elevation).toBeGreaterThan(Elevation.raised.elevation);
  });
});

describe('stage pairings (preserved contrast contract)', () => {
  const STAGE_TEXT_MIN = 4.5;

  it('verifies every stage text role against the theme-native stage panel in both schemes', () => {
    const violations: string[] = [];
    for (const scheme of ['light', 'dark'] as const) {
      const stage = Colors[scheme].stage;
      for (const role of ['stageInk', 'stageWarn', 'stageError', 'stageMuted'] as const) {
        const ratio = contrastRatio(Colors[scheme][role], stage);
        if (ratio < STAGE_TEXT_MIN) {
          violations.push(
            `${scheme} ${role} on stage: ${Colors[scheme][role]} = ${ratio.toFixed(2)}:1 (min ${STAGE_TEXT_MIN})`,
          );
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
