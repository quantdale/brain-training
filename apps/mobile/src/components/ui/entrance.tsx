import type { ReactNode } from 'react';
import { Animated, type StyleProp, type ViewStyle } from 'react-native';

import { useEntranceTransition } from './motion';

export interface EntranceProps {
  children: ReactNode;
  index?: number;
  enabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Entrance({ children, index = 0, enabled = true, style, testID }: EntranceProps) {
  const animatedStyle = useEntranceTransition({ index, enabled });
  return (
    <Animated.View style={[style, animatedStyle]} testID={testID}>
      {children}
    </Animated.View>
  );
}
