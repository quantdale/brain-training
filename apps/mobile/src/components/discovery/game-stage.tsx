/**
 * `GameStage` — Monument Valley Game Chapter Cover.
 *
 * Full-bleed 196px painted realm artwork banner with a feathered bottom
 * atmospheric scrim, floating sculpted realm badge (`world.realmTitle`) +
 * `<IdentityMark>`, delicate realm accent seam, crisp Manrope display title,
 * and translucent sculpted frosted card body (`bt.cardGlassStrong`).
 */
import type { ReactNode } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { getBrioWorldByCategory } from '@/brio/artwork';
import { BrioFonts, domainKeyForCategory, hexAlpha, useBrioTheme } from '@/brio/theme';
import { getGameIdentity, IdentityMark } from '@/components/discovery/game-identity';
import { Card } from '@/components/ui/card';
import type { GameDefinition } from '@/registry/registry';
import { Spacing, type TypographyName } from '@/theme/tokens';

export interface GameStageProps {
  game: Pick<GameDefinition, 'id' | 'name' | 'primaryCategory' | 'description'>;
  kicker?: string;
  meta?: ReactNode;
  size?: 'hero' | 'stage';
  titleType?: TypographyName;
  children?: ReactNode;
  testID?: string;
  artTestID?: string;
  titleTestID?: string;
  identityTestID?: string;
  describeTestID?: string;
  showInteraction?: boolean;
  style?: object;
}

export function GameStage({
  game,
  kicker,
  meta,
  size = 'hero',
  children,
  testID,
  artTestID,
  titleTestID,
  identityTestID,
  describeTestID,
  showInteraction = false,
  style,
}: GameStageProps) {
  const bt = useBrioTheme();
  const world = getBrioWorldByCategory(game.primaryCategory);
  const swatch = bt.domains[domainKeyForCategory(game.primaryCategory)];
  const identity = getGameIdentity(game);
  const kickerText = kicker ?? `${identity.verb} · ${world.name}`;
  const bannerHeight = size === 'stage' ? 212 : 196;

  return (
    <Card
      variant="hero"
      padding="none"
      testID={testID}
      style={[
        {
          backgroundColor: bt.cardGlassStrong,
          borderColor: bt.border,
          borderBottomColor: bt.cardLip,
        },
        style,
      ]}>
      {/* Full-bleed painted realm chapter banner */}
      <View
        testID={artTestID}
        style={[
          styles.artBanner,
          {
            height: bannerHeight,
            backgroundColor: bt.dark ? world.darkBg : world.pastelBg,
          },
        ]}>
        <Image
          source={world.art}
          style={styles.artImg}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />

        {/* Delicate upper glass specular edge */}
        <View style={[styles.topGleam, { pointerEvents: 'none' }]} />

        {/* Feathered 3-band bottom atmospheric scrim for crisp badge legibility */}
        <View style={[styles.scrimOuter, { pointerEvents: 'none' }]} />
        <View style={[styles.scrimMid, { pointerEvents: 'none' }]} />
        <View style={[styles.scrimBase, { pointerEvents: 'none' }]} />

        {/* Floating sculpted realm badge + IdentityMark */}
        <View style={styles.bannerOverlayRow}>
          <View
            style={[
              styles.realmBadge,
              {
                backgroundColor: bt.dark
                  ? 'rgba(14, 21, 48, 0.86)'
                  : 'rgba(255, 252, 246, 0.93)',
                borderColor: bt.dark
                  ? 'rgba(205, 226, 255, 0.28)'
                  : 'rgba(255, 255, 255, 0.88)',
                borderBottomColor: bt.dark
                  ? 'rgba(6, 10, 26, 0.88)'
                  : hexAlpha(world.lip, 0.38),
              },
            ]}>
            <View
              style={[
                styles.identityChip,
                {
                  backgroundColor: swatch.soft,
                  borderColor: swatch.softBorder,
                },
              ]}>
              <IdentityMark
                family={identity.family}
                size={16}
                color={swatch.accent}
                testID={identityTestID}
              />
            </View>
            <View style={styles.realmBadgeCopy}>
              <Text
                numberOfLines={1}
                style={[
                  styles.realmTitle,
                  { color: bt.ink, fontFamily: BrioFonts.display },
                ]}>
                {world.realmTitle}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* Delicate realm-colored seam accent */}
      <View style={[styles.realmSeam, { backgroundColor: world.accent }]} />

      {/* Translucent sculpted card body */}
      <View style={[styles.body, { backgroundColor: bt.cardGlassStrong }]}>
        <View style={styles.kickerRow}>
          <View
            style={[
              styles.kickerPill,
              {
                backgroundColor: swatch.soft,
                borderColor: swatch.softBorder,
              },
            ]}>
            <View style={[styles.kickerDot, { backgroundColor: world.accent }]} />
            <Text
              numberOfLines={1}
              style={[
                styles.kickerText,
                { color: swatch.softText, fontFamily: BrioFonts.display },
              ]}>
              {kickerText}
            </Text>
          </View>
          {meta ? <View style={styles.metadata}>{meta}</View> : null}
        </View>

        <Text
          testID={titleTestID}
          style={[
            styles.title,
            { color: bt.ink, fontFamily: BrioFonts.display },
          ]}>
          {game.name}
        </Text>

        {showInteraction && identity.interaction ? (
          <Text
            testID={describeTestID}
            style={[
              styles.interaction,
              { color: bt.inkSecondary, fontFamily: BrioFonts.sans },
            ]}>
            {identity.interaction}
          </Text>
        ) : null}

        {children}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  artBanner: {
    position: 'relative',
    width: '100%',
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  artImg: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  topGleam: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1.5,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  scrimOuter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 98,
    backgroundColor: 'rgba(10, 14, 32, 0.14)',
  },
  scrimMid: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 62,
    backgroundColor: 'rgba(10, 14, 32, 0.24)',
  },
  scrimBase: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 32,
    backgroundColor: 'rgba(10, 14, 32, 0.34)',
  },
  bannerOverlayRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  realmBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 6,
    paddingRight: 13,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderBottomWidth: 2.5,
    maxWidth: '100%',
  },
  identityChip: {
    width: 26,
    height: 26,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  realmBadgeCopy: {
    flexShrink: 1,
  },
  realmTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.15,
  },
  realmSeam: {
    height: 3,
    width: '100%',
  },
  body: {
    padding: Spacing.threeHalf,
    gap: Spacing.twoHalf,
  },
  kickerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  kickerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  kickerDot: {
    width: 6,
    height: 6,
    borderRadius: 999,
  },
  kickerText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.15,
  },
  metadata: {
    flexShrink: 1,
    maxWidth: '100%',
  },
  title: {
    fontSize: 25,
    fontWeight: '800',
    letterSpacing: -0.5,
    lineHeight: 31,
  },
  interaction: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 22,
  },
});
