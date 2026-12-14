/**
 * SecretReveal — PRISM Obsidian-Cyan Code Showcase for Code Cracker.
 *
 * Shown during the roundResult phase to reveal the secret code as luminous
 * crystal orbs (specular highlight dot + `PegSymbol`) framed inside an
 * obsidian-cyan glass showcase.
 */
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/game-ui';
import { Colors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts, hexAlpha } from '@/prism/theme';
import { testId } from '@/sdk';

import { COLOR_NAMES, COLOR_PALETTE } from './color-picker';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';
import { useCodePegSize } from './use-code-peg-size';
import { GAME_ID } from '../types';

export interface SecretRevealProps {
  /** The secret code to reveal. */
  secretCode: readonly number[];
}

const OBSIDIAN_CYAN = '#22D3EE';
const CYAN_LIGHT = '#0891B2';

export function SecretReveal({ secretCode }: SecretRevealProps) {
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const reducedMotion = usePrefersReducedMotion();
  const { pegSize, onLayout } = useCodePegSize(secretCode.length);
  const revealAnim = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reducedMotion) {
      revealAnim.setValue(1);
      return;
    }
    revealAnim.setValue(0);
    const anim = Animated.spring(revealAnim, {
      toValue: 1,
      friction: 7,
      tension: 200,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [secretCode, reducedMotion, revealAnim]);

  const scale = revealAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1],
  });

  const cyan = p.dark ? OBSIDIAN_CYAN : CYAN_LIGHT;
  const radius = Math.round(pegSize / 2);
  const specSize = Math.max(5, Math.round(pegSize * 0.15));

  return (
    <Animated.View
      style={[
        styles.banner,
        {
          backgroundColor: p.surface,
          borderColor: hexAlpha(cyan, p.dark ? 0.52 : 0.42),
          opacity: revealAnim,
          transform: [{ scale }],
        },
      ]}
      testID={testId(GAME_ID, 'secret-reveal')}>
      {/* Optical cyan top sheen */}
      <View
        style={[styles.topRail, { backgroundColor: cyan }]}
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
      />

      <Text style={[styles.subtitle, { color: p.inkSecondary }]}>
        The code was
      </Text>

      <View
        style={[
          styles.showcase,
          { backgroundColor: p.surfaceRaised, borderColor: p.hairline },
        ]}>
        <View style={styles.pegs} onLayout={onLayout} testID={testId(GAME_ID, 'secret-pegs')}>
          {secretCode.map((colorIndex, i) => (
            <View
              key={i}
              testID={testId(GAME_ID, 'secret-peg', String(i))}
              accessibilityLabel={`${COLOR_NAMES[colorIndex]} ${PEG_SHAPE_NAMES[colorIndex]}`}
              style={[
                styles.peg,
                {
                  width: pegSize,
                  height: pegSize,
                  borderRadius: radius,
                  backgroundColor: COLOR_PALETTE[colorIndex],
                },
              ]}>
              <View
                style={[styles.refractiveRim, { borderRadius: Math.max(0, radius - 2) }]}
                pointerEvents="none"
              />
              <View
                style={[
                  styles.specularDot,
                  {
                    width: specSize,
                    height: specSize,
                    borderRadius: specSize / 2,
                  },
                ]}
                pointerEvents="none"
              />
              <PegSymbol colorIndex={colorIndex} size={Math.round(pegSize * 0.52)} />
            </View>
          ))}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'relative',
    alignItems: 'center',
    width: '100%',
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
    paddingTop: 14,
    paddingBottom: 16,
    paddingHorizontal: Spacing.three,
    gap: 10,
  },
  topRail: {
    position: 'absolute',
    top: 0,
    left: 36,
    right: 36,
    height: 2,
    borderRadius: 1,
  },
  subtitle: {
    fontFamily: PrismFonts.sans,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  showcase: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: Spacing.two,
  },
  pegs: {
    flexDirection: 'row',
    gap: Spacing.two,
    width: '100%',
    justifyContent: 'center',
  },
  peg: {
    flexShrink: 0,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.42)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  refractiveRim: {
    position: 'absolute',
    top: 2,
    right: 2,
    bottom: 2,
    left: 2,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
  },
  specularDot: {
    position: 'absolute',
    top: 5,
    left: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.82)',
  },
});
