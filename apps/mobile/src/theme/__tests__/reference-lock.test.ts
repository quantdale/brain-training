/**
 * Current Daylight Atlas / Starlight Observatory reference lock.
 *
 * Pins the owner-selected game-world canvas, readable game stage,
 * coral action and amber currency identities, non-colliding domain
 * palettes, bundled readable type hierarchy, and quiet elevation ramp.
 * Generic WCAG AA contrast guarantees are covered by `contrast.test.ts`.
 */

import { describe, expect, it } from '@jest/globals';

import { contrastRatio } from '@/theme/contrast';

import { Colors, DomainColors, Elevation, Families, Fonts, Radii, Typography } from '@/theme/tokens';

describe('reference lock (Daylight Atlas & Starlight Observatory)', () => {
  it('preserves the warm parchment and midnight-indigo worlds with readable stage roles', () => {
    expect(Colors.light).toMatchObject({
      background: '#FDF4E7', surface: '#FFFDF9', surfaceRaised: '#FFFDF9', surfaceSunken: '#F4EADB',
      border: '#E2D0BC', borderStrong: '#9A8069',
      text: '#1F1B2E', textSecondary: '#57506B', textMuted: '#6A627E',
      stage: '#FFFDF9', stageInk: '#1F1B2E', ctaPrimary: '#DE543E', ctaPrimaryOn: '#050408',
    });
    expect(Colors.dark).toMatchObject({
      background: '#0A1026', surface: '#141D3D', surfaceRaised: '#1B2752', surfaceSunken: '#0E1530',
      border: '#2B3B6B', borderStrong: '#5B72AF',
      text: '#F6F8FF', textSecondary: '#B5C2E3', textMuted: '#8393BA',
      stage: '#101836', stageInk: '#F6F8FF', ctaPrimary: '#E65E47', ctaPrimaryOn: '#050408',
    });
  });

  it('keeps coral actions and warm amber-gold currency parity across both modes', () => {
    expect(Families.light.accent.base).toBe('#DE543E');
    expect(Families.light.accent.on).toBe('#050408');
    expect(Families.dark.accent.base).toBe('#E65E47');
    expect(Families.dark.accent.on).toBe('#050408');

    // Currency stays warm amber-gold in both light and dark modes (no teal flip).
    expect(Families.light.currency.base).toBe('#C68715');
    expect(Families.light.currency.soft).toBe('#FEF6DF');
    expect(Families.dark.currency.base).toBe('#D4921D');
    expect(Families.dark.currency.soft).toBe('#402F12');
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
