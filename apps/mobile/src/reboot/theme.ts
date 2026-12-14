import React, { createContext, useContext, useMemo, useState } from 'react';

export type WonderThemeId = 'sunlit' | 'starlight' | 'matcha' | 'candy';

export interface DomainPalette {
  bg: string;
  solid: string;
  edge: string;
  text: string;
}

export interface WonderTheme {
  id: WonderThemeId;
  name: string;
  tagline: string;
  isDark: boolean;
  previewSwatches: [string, string, string, string];
  canvas: string;
  canvasAlt: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  bevelBorder: string;
  bevelShadow: string;
  highlightRim: string;
  text: string;
  textSecondary: string;
  textOnAccent: string;
  primary: string;
  primaryEdge: string;
  secondary: string;
  secondaryEdge: string;
  tertiary: string;
  tertiaryEdge: string;
  success: string;
  successEdge: string;
  warning: string;
  warningEdge: string;
  danger: string;
  dangerEdge: string;
  dockBg: string;
  dockBorder: string;
  dockActiveBg: string;
  dockActiveText: string;
  dockInactiveText: string;
  starGlow: string;
  constellationBg: string;
  constellationLine: string;
}

export const WONDER_THEMES: Record<WonderThemeId, WonderTheme> = {
  sunlit: {
    id: 'sunlit',
    name: 'Sunlit Toybox',
    tagline: 'Warm buttercream clay & sunny coral blocks',
    isDark: false,
    previewSwatches: ['#FFF7E8', '#FF6B4A', '#FFB703', '#2EC4B6'],
    canvas: '#FFF7E8',
    canvasAlt: '#FFEDD5',
    surface: '#FFFFFF',
    surfaceElevated: '#FFFDF8',
    surfaceMuted: '#FBEBD2',
    bevelBorder: '#F2D7B6',
    bevelShadow: '#DFBA8F',
    highlightRim: '#FFFFFF',
    text: '#2B1E34',
    textSecondary: '#6A5876',
    textOnAccent: '#FFFFFF',
    primary: '#FF6B4A',
    primaryEdge: '#D64829',
    secondary: '#2EC4B6',
    secondaryEdge: '#1E968B',
    tertiary: '#FFB703',
    tertiaryEdge: '#D69200',
    success: '#22C55E',
    successEdge: '#15803D',
    warning: '#F59E0B',
    warningEdge: '#B45309',
    danger: '#EF4444',
    dangerEdge: '#B91C1C',
    dockBg: '#FFFDF8',
    dockBorder: '#EED2AE',
    dockActiveBg: '#FF6B4A',
    dockActiveText: '#FFFFFF',
    dockInactiveText: '#7D6A8A',
    starGlow: '#FFB703',
    constellationBg: '#231942',
    constellationLine: 'rgba(255, 214, 102, 0.35)',
  },
  starlight: {
    id: 'starlight',
    name: 'Starlight Arcade',
    tagline: 'Midnight indigo cosmos & neon clay gems',
    isDark: true,
    previewSwatches: ['#15122B', '#A855F7', '#38BDF8', '#F472B6'],
    canvas: '#15122B',
    canvasAlt: '#1F1B3E',
    surface: '#241F47',
    surfaceElevated: '#2E2759',
    surfaceMuted: '#1B1736',
    bevelBorder: '#3F3778',
    bevelShadow: '#0D0A1D',
    highlightRim: 'rgba(255,255,255,0.16)',
    text: '#F8F7FF',
    textSecondary: '#B8B2DB',
    textOnAccent: '#FFFFFF',
    primary: '#A855F7',
    primaryEdge: '#7E22CE',
    secondary: '#38BDF8',
    secondaryEdge: '#0284C7',
    tertiary: '#F472B6',
    tertiaryEdge: '#DB2777',
    success: '#34D399',
    successEdge: '#059669',
    warning: '#FBBF24',
    warningEdge: '#D97706',
    danger: '#FB7185',
    dangerEdge: '#E11D48',
    dockBg: '#211C42',
    dockBorder: '#3E3675',
    dockActiveBg: '#A855F7',
    dockActiveText: '#FFFFFF',
    dockInactiveText: '#9E97C7',
    starGlow: '#38BDF8',
    constellationBg: '#0E0B20',
    constellationLine: 'rgba(56, 189, 248, 0.38)',
  },
  matcha: {
    id: 'matcha',
    name: 'Matcha Studio',
    tagline: 'Calm ceramic oat, botanical jade & yuzu gold',
    isDark: false,
    previewSwatches: ['#F4F6EE', '#4CAF70', '#E07A5F', '#F2CC8F'],
    canvas: '#F4F6EE',
    canvasAlt: '#E6ECD8',
    surface: '#FFFFFF',
    surfaceElevated: '#FAFBF6',
    surfaceMuted: '#E5ECDA',
    bevelBorder: '#CFDBBE',
    bevelShadow: '#B3C49E',
    highlightRim: '#FFFFFF',
    text: '#233126',
    textSecondary: '#586D5C',
    textOnAccent: '#FFFFFF',
    primary: '#3E9C62',
    primaryEdge: '#277344',
    secondary: '#E07A5F',
    secondaryEdge: '#B8543B',
    tertiary: '#E9B949',
    tertiaryEdge: '#BC8E22',
    success: '#2EA043',
    successEdge: '#1E7430',
    warning: '#D9910B',
    warningEdge: '#A36A00',
    danger: '#DC5349',
    dangerEdge: '#A7332A',
    dockBg: '#FAFBF6',
    dockBorder: '#CBD8B9',
    dockActiveBg: '#3E9C62',
    dockActiveText: '#FFFFFF',
    dockInactiveText: '#667B6A',
    starGlow: '#E9B949',
    constellationBg: '#1D2C22',
    constellationLine: 'rgba(139, 211, 162, 0.38)',
  },
  candy: {
    id: 'candy',
    name: 'Candy Lab',
    tagline: 'Frosted lilac clay, berry pop & tangerine fizz',
    isDark: false,
    previewSwatches: ['#FFF0F6', '#EC4899', '#8B5CF6', '#FB923C'],
    canvas: '#FFF0F6',
    canvasAlt: '#FCE0EE',
    surface: '#FFFFFF',
    surfaceElevated: '#FFF9FC',
    surfaceMuted: '#FBE3F0',
    bevelBorder: '#F5C4DF',
    bevelShadow: '#E39EC5',
    highlightRim: '#FFFFFF',
    text: '#381530',
    textSecondary: '#7B4A6E',
    textOnAccent: '#FFFFFF',
    primary: '#EC4899',
    primaryEdge: '#BE185D',
    secondary: '#8B5CF6',
    secondaryEdge: '#6D28D9',
    tertiary: '#FB923C',
    tertiaryEdge: '#C2410C',
    success: '#10B981',
    successEdge: '#047857',
    warning: '#F59E0B',
    warningEdge: '#B45309',
    danger: '#F43F5E',
    dangerEdge: '#BE123C',
    dockBg: '#FFF9FC',
    dockBorder: '#F2BFDC',
    dockActiveBg: '#EC4899',
    dockActiveText: '#FFFFFF',
    dockInactiveText: '#8E5C80',
    starGlow: '#F472B6',
    constellationBg: '#2E1129',
    constellationLine: 'rgba(244, 114, 182, 0.38)',
  },
};

export const WONDER_THEME_ORDER: WonderThemeId[] = [
  'sunlit',
  'starlight',
  'matcha',
  'candy',
];

export const DOMAIN_PALETTES: Record<string, DomainPalette> = {
  Memory: {
    bg: '#EDE9FE',
    solid: '#8B5CF6',
    edge: '#6D28D9',
    text: '#5B21B6',
  },
  'Logic & Problem Solving': {
    bg: '#DBEAFE',
    solid: '#3B82F6',
    edge: '#1D4ED8',
    text: '#1E40AF',
  },
  Speed: {
    bg: '#FFEDD5',
    solid: '#F97316',
    edge: '#C2410C',
    text: '#9A3412',
  },
  Attention: {
    bg: '#CCFBF1',
    solid: '#14B8A6',
    edge: '#0F766E',
    text: '#115E59',
  },
  Math: {
    bg: '#FEF3C7',
    solid: '#F59E0B',
    edge: '#B45309',
    text: '#92400E',
  },
  Spatial: {
    bg: '#FCE7F3',
    solid: '#EC4899',
    edge: '#BE185D',
    text: '#9D174D',
  },
  Flexibility: {
    bg: '#DCFCE7',
    solid: '#22C55E',
    edge: '#15803D',
    text: '#166534',
  },
  Language: {
    bg: '#E0E7FF',
    solid: '#6366F1',
    edge: '#4338CA',
    text: '#3730A3',
  },
};

export function getDomainPalette(category: string): DomainPalette {
  return (
    DOMAIN_PALETTES[category] ?? {
      bg: '#F3E8FF',
      solid: '#9333EA',
      edge: '#6B21A8',
      text: '#581C87',
    }
  );
}

interface WonderThemeContextValue {
  theme: WonderTheme;
  themeId: WonderThemeId;
  setThemeId: (id: WonderThemeId) => void;
  cycleTheme: () => void;
}

const WonderThemeContext = createContext<WonderThemeContextValue | null>(null);

export function WonderThemeProvider({
  children,
  initialThemeId = 'sunlit',
}: {
  children: React.ReactNode;
  initialThemeId?: WonderThemeId;
}) {
  const [themeId, setThemeId] = useState<WonderThemeId>(initialThemeId);

  const value = useMemo<WonderThemeContextValue>(
    () => ({
      theme: WONDER_THEMES[themeId],
      themeId,
      setThemeId,
      cycleTheme: () => {
        setThemeId((prev) => {
          const idx = WONDER_THEME_ORDER.indexOf(prev);
          return WONDER_THEME_ORDER[(idx + 1) % WONDER_THEME_ORDER.length];
        });
      },
    }),
    [themeId],
  );

  return (
    <WonderThemeContext.Provider value={value}>
      {children}
    </WonderThemeContext.Provider>
  );
}

export function useWonderTheme(): WonderThemeContextValue {
  const ctx = useContext(WonderThemeContext);
  if (!ctx) {
    throw new Error('useWonderTheme must be used within WonderThemeProvider');
  }
  return ctx;
}
