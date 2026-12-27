import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useIsCompactWidth, useIsWideWidth } from '@/platform/layout';
import { Spacing } from '@/theme/tokens';

export interface SectionGridProps {
  children: ReactNode;
  minColumnWidth?: number;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}

export function SectionGrid({ children, minColumnWidth = 320, gap = Spacing.three, style }: SectionGridProps) {
  const compact = useIsCompactWidth();
  const wide = useIsWideWidth();
  const splitColumns = wide && !compact;

  return (
    <View
      style={[
        styles.grid,
        { rowGap: gap, columnGap: gap },
        splitColumns ? null : styles.stacked,
        style,
      ]}>
      {splitColumns
        ?
          Array.isArray(children)
            ? children.map((child, index) => (
                <View key={index} style={[styles.cell, { flexBasis: minColumnWidth }]}>
                  {child}
                </View>
              ))
            : <View style={[styles.cell, { flexBasis: minColumnWidth }]}>{children}</View>
        : children}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
  },
  stacked: {
    flexDirection: 'column',
    flexWrap: 'nowrap',
    alignItems: 'stretch',
  },
  cell: {
    flexGrow: 1,
    flexShrink: 1,
  },
});
