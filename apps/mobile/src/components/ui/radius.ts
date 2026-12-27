import { Platform, StyleSheet } from 'react-native';

import { Radii } from '@/theme/tokens';

export const RADIUS_CAP = Radii.pill;

export const HAIRLINE = Platform.select({ android: 1, default: StyleSheet.hairlineWidth });

export const ICON_BUTTON_SIZE = 44;
