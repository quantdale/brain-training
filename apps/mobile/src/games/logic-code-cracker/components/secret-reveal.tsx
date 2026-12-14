/**
 * SecretReveal — BRIO Celebratory 3D Code Reveal Bar for Code Cracker.
 *
 * Shown during the roundResult phase to present the secret code as glossy
 * spherical 3D marbles (specular shine dot + physical bottom lip + `PegSymbol`)
 * nestled inside a warm sunlit/amber-accented celebratory tabletop tray.
 */
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { COLOR_LIP_PALETTE, COLOR_NAMES, COLOR_PALETTE } from './color-picker';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';
import { useCodePegSize } from './use-code-peg-size';
import { GAME_ID } from '../types';

export interface SecretRevealProps {
  /** The secret code to reveal. */
  secretCode: readonly number[];
}

export function SecretReveal({ secretCode }: SecretRevealProps) {
  const t = useBrioTheme();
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
      stiffness: 260,
      damping: 17,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [secretCode, reducedMotion, revealAnim]);

  const scale = revealAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1],
  });

  const radius = Math.round(pegSize / 2);
  const specW = Math.max(6, Math.round(pegSize * 0.18));
  const specH = Math.max(4, Math.round(pegSize * 0.13));

  return (
    <Animated.View
      style={[
        styles.banner,
        {
          backgroundColor: t.surface,
          borderColor: hexAlpha(t.amber, t.dark ? 0.65 : 0.72),
          borderBottomColor: t.amberLip,
          opacity: revealAnim,
          transform: [{ scale }],
        },
      ]}
      testID={testId(GAME_ID, 'secret-reveal')}>
      {/* Celebratory jewel accent strip along the top edge */}
      <View
        style={[styles.topBand, { backgroundColor: t.amber }]}
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants">
        <View style={styles.topBandGloss} />
      </View>

      {/* Joyful pill badge header */}
      <View
        style={[
          styles.headerBadge,
          {
            backgroundColor: t.amberSoft,
            borderColor: hexAlpha(t.amber, 0.4),
          },
        ]}>
        <View
          style={[styles.sparkleDot, { backgroundColor: t.amber }]}
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
        />
        <Text style={[styles.subtitle, { color: t.amberText }]}>
          The code was
        </Text>
        <View
          style={[styles.sparkleDot, { backgroundColor: t.mint }]}
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
        />
      </View>

      {/* Recessed marble showcase cradle */}
      <View
        style={[
          styles.showcase,
          {
            backgroundColor: t.surfaceAlt,
            borderColor: t.border,
            borderTopColor: t.cardLip,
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
                  borderBottomColor: COLOR_LIP_PALETTE[colorIndex],
                },
              ]}>
              <View
                style={[
                  styles.domeSheen,
                  {
                    height: Math.max(8, Math.round(pegSize * 0.3)),
                    borderRadius: radius,
                  },
                ]}
                pointerEvents="none"
              />
              <View
                style={[
                  styles.specularDot,
                  {
                    width: specW,
                    height: specH,
                    borderRadius: specH / 2,
                  },
                ]}
                pointerEvents="none"
              />
              <View style={styles.lowerShade} pointerEvents="none" />
              <PegSymbol colorIndex={colorIndex} size={Math.round(pegSize * 0.5)} />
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
    borderRadius: 24,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
    paddingTop: 18,
    paddingBottom: 16,
    paddingHorizontal: Spacing.three,
    gap: 12,
  },
  topBand: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 6,
    justifyContent: 'center',
  },
  topBandGloss: {
    height: 2,
    marginHorizontal: 18,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.36)',
  },
  headerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 5,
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
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  showcase: {
    width: '100%',
    borderRadius: 18,
    borderWidth: 1.5,
    borderTopWidth: 2.5,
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
    borderColor: 'rgba(255, 255, 255, 0.44)',
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  domeSheen: {
    position: 'absolute',
    top: 2,
    left: 5,
    right: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
  },
  specularDot: {
    position: 'absolute',
    top: 5,
    left: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.88)',
    transform: [{ rotate: '-20deg' }],
  },
  lowerShade: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.14)',
  },
});
