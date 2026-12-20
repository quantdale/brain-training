/**
 * SecretReveal — Calm Ceramic Code Reveal Bar for Code Cracker.
 *
 * Shown during the roundResult phase to present the secret code as matte
 * ceramic marbles (`PegSymbol`) nestled inside a crisp 1px hairline tabletop
 * tray.
 */
import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { COLOR_LIP_PALETTE, COLOR_NAMES, COLOR_PALETTE } from './color-picker';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';
import { useCodePegSize } from './use-code-peg-size';
import { GAME_ID } from '../types';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export interface SecretRevealProps {
  /** The secret code to reveal. */
  secretCode: readonly number[];
}

export function SecretReveal({ secretCode }: SecretRevealProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const { pegSize, onLayout } = useCodePegSize(secretCode.length);
  const [revealAnim] = useState(() => new Animated.Value(reducedMotion ? 1 : 0));

  useEffect(() => {
    if (reducedMotion) {
      revealAnim.setValue(1);
      return;
    }
    revealAnim.setValue(0);
    const anim = Animated.spring(revealAnim, {
      toValue: 1,
      stiffness: 260,
      damping: 20,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [secretCode, reducedMotion, revealAnim]);

  const scale = revealAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.96, 1],
  });

  const radius = Math.round(pegSize / 2);
  const specW = Math.max(5, Math.round(pegSize * 0.14));
  const specH = Math.max(3, Math.round(pegSize * 0.09));

  return (
    <Animated.View
      style={[
        styles.banner,
        {
          backgroundColor: t.surface,
          borderColor: hexAlpha(t.amber, t.dark ? 0.44 : 0.36),
          opacity: revealAnim,
          transform: [{ scale }],
        },
      ]}
      testID={testId(GAME_ID, 'secret-reveal')}>
      {/* Quiet amber top hairline accent */}
      <View
        style={[styles.topBand, { pointerEvents: 'none', backgroundColor: t.amber }]}
        importantForAccessibility="no-hide-descendants"
      />

      {/* Quiet pill badge header */}
      <View
        style={[
          styles.headerBadge,
          {
            backgroundColor: t.amberSoft,
            borderColor: hexAlpha(t.amber, 0.32),
          },
        ]}>
        <View
          style={[styles.sparkleDot, { pointerEvents: 'none', backgroundColor: t.amber }]}
          importantForAccessibility="no-hide-descendants"
        />
        <Text style={[styles.subtitle, { color: t.amberText }]}>
          The code was
        </Text>
      </View>

      {/* Recessed marble showcase cradle */}
      <View
        style={[
          styles.showcase,
          {
            backgroundColor: t.surfaceAlt,
            borderColor: t.border,
          },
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
                  borderColor: COLOR_LIP_PALETTE[colorIndex],
                  borderBottomColor: COLOR_LIP_PALETTE[colorIndex],
                },
              ]}>
              <View
                style={[
                  styles.specularDot,
                  {
                    pointerEvents: 'none',
                    width: specW,
                    height: specH,
                    borderRadius: specH / 2,
                  },
                ]}
              />
              <PegSymbol colorIndex={colorIndex} size={Math.round(pegSize * 0.48)} />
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
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    paddingTop: 16,
    paddingBottom: 14,
    paddingHorizontal: Spacing.three,
    gap: 12,
  },
  topBand: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  headerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  sparkleDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  subtitle: {
    fontFamily: BrioFonts.display,
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.15,
  },
  showcase: {
    width: '100%',
    borderRadius: 14,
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
    borderWidth: 1,
    borderBottomWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  specularDot: {
    position: 'absolute',
    top: 5,
    left: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
    transform: [{ rotate: '-20deg' }],
  },
});
