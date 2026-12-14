/**
 * `GameStage` — Calm Elevate shared game-world intro hero.
 *
 * Showcases each game's ceramic Domain World artwork inside a calm 1px hairline
 * frame on a muted domain backdrop, paired with crisp Manrope typography,
 * domain pill, and action slot.
 */
import type { ReactNode } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { getBrioWorldByCategory } from '@/brio/artwork';
import { FloatingBob } from '@/brio/components';
import { BrioFonts, domainKeyForCategory, useBrioTheme } from '@/brio/theme';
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
  const t = useBrioTheme();
  const world = getBrioWorldByCategory(game.primaryCategory);
  const swatch = t.domains[domainKeyForCategory(game.primaryCategory)];
  const identity = getGameIdentity(game);
  const kickerText = kicker ?? `${identity.verb} · ${world.name}`;
  const bannerHeight = size === 'stage' ? 168 : 144;

  return (
    <Card variant="hero" padding="none" testID={testID} style={style}>
      <View
        testID={artTestID}
        style={[
          styles.artBanner,
          {
            height: bannerHeight,
            backgroundColor: t.dark ? world.darkBg : world.pastelBg,
            borderBottomColor: t.border,
          },
        ]}>
        <FloatingBob amplitude={2.5} duration={3600}>
          <View
            style={[
              styles.artFrame,
              {
                width: size === 'stage' ? 116 : 100,
                height: size === 'stage' ? 116 : 100,
                borderColor: t.border,
              },
            ]}>
            <Image source={world.art} style={styles.artImg} resizeMode="cover" />
          </View>
        </FloatingBob>
      </View>

      <View style={styles.body}>
        <View style={styles.kickerRow}>
          <View
            style={[
              styles.kickerPill,
              {
                backgroundColor: swatch.soft,
                borderColor: swatch.softBorder,
              },
            ]}>
            <IdentityMark
              family={identity.family}
              size={18}
              color={swatch.softText}
              testID={identityTestID}
            />
            <Text
              numberOfLines={1}
              style={[
                styles.kickerText,
                { color: swatch.softText, fontFamily: BrioFonts.sans },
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
            { color: t.ink, fontFamily: BrioFonts.display },
          ]}>
          {game.name}
        </Text>

        {showInteraction && identity.interaction ? (
          <Text
            testID={describeTestID}
            style={[
              styles.interaction,
              { color: t.inkSecondary, fontFamily: BrioFonts.sans },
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
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 1,
  },
  artFrame: {
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
  },
  artImg: {
    width: '100%',
    height: '100%',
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
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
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
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: -0.45,
    lineHeight: 29,
  },
  interaction: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 22,
  },
});
