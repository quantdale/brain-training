import { useWindowDimensions } from 'react-native';

import {
  Breakpoints,
  CompactLayoutMaxWidth,
  GridColumns,
  MaxContentWidth,
  MediumLayoutMaxWidth,
  ScreenGutter,
  WideContentWidth,
  type LayoutTier,
} from '@/theme/tokens';

export function useWindowWidth(): number {
  return useWindowDimensions().width;
}

export function useIsCompactWidth(maxWidth: number = CompactLayoutMaxWidth): boolean {
  return useWindowDimensions().width < maxWidth;
}

export function useIsWideWidth(minWidth: number = MediumLayoutMaxWidth): boolean {
  return useWindowDimensions().width >= minWidth;
}

export function useClampedContentWidth(maxWidth: number = MaxContentWidth): number {
  return Math.min(useWindowDimensions().width, maxWidth);
}

export function useLayoutTier(): LayoutTier {
  const width = useWindowDimensions().width;
  if (width < Breakpoints.compact) return 'compact';
  if (width < Breakpoints.medium) return 'medium';
  return 'expanded';
}

export function useAdaptiveValue<T>(values: Record<LayoutTier, T>): T {
  return values[useLayoutTier()];
}

export function useScreenGutter(): number {
  return useAdaptiveValue(ScreenGutter);
}

export function useGridColumns(): number {
  return useAdaptiveValue(GridColumns);
}

export function useContentMaxWidth(): number {
  const width = useWindowDimensions().width;
  const cap = useLayoutTier() === 'expanded' ? WideContentWidth : MaxContentWidth;
  return Math.min(width, cap);
}
