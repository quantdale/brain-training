/**
 * GameCartridgeTile — Visual, interactive Worlds game tile.
 *
 * Interaction contract:
 *  - Hover (web/pointer): immediately animates the embedded gameplay preview
 *    stage with a gentle luminous lift.
 *  - Short press (< 450ms): launches the game immediately.
 *  - 1-tap info button (44×44 corner target) OR accessibility action (`preview`)
 *    OR 450ms hold: expands the GamePreviewModal directly out of this tile's
 *    screen bounds (exposing Difficulty, Stats, and Favorites to every user).
 *  - Mobile web safe: suppresses text selection and native context-menu popups
 *    on touch holds and cancels holds if the finger scrolls away.
 */
import * as Haptics from 'expo-haptics';
import { Heart, Info } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { getGameIdentity } from '@/components/discovery/game-identity';
import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';
import type { GameDefinition } from '@/registry/registry';
import { getBrioWorldByCategory } from './artwork';
import type { TileOriginRect } from './game-preview-modal';
import { GamePreviewStage, getShortGameTagline } from './game-previews';
import {
  BrioFonts,
  domainKeyForCategory,
  hexAlpha,
  useBrioHapticsEnabled,
  useBrioTheme,
} from './theme';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const DISPLAY_WEIGHT = Platform.OS === 'web' ? '400' : '700';
const SEMIBOLD_WEIGHT = Platform.OS === 'web' ? '400' : '600';

/** Hold threshold (450ms) before expanding the tile preview modal. */
export const TILE_LONG_PRESS_MS = 450;
/** Grace window so quick taps and scroll gestures never flash the hold bar. */
const CHARGE_GRACE_MS = 100;
const MASTERY_PIP_COUNT = 5;

function TileMasteryStar({
  filled,
  fillColor,
  emptyColor,
}: {
  filled: boolean;
  fillColor: string;
  emptyColor: string;
}) {
  return (
    <Svg width={11} height={11} viewBox="0 0 16 16">
      <Path
        d="M8 1.2 L9.9 6.1 L14.8 8 L9.9 9.9 L8 14.8 L6.1 9.9 L1.2 8 L6.1 6.1 Z"
        fill={filled ? fillColor : emptyColor}
      />
      {filled ? (
        <Path
          d="M8 4.4 L8.9 7.1 L11.6 8 L8.9 8.9 L8 11.6 L7.1 8.9 L4.4 8 L7.1 7.1 Z"
          fill="rgba(255, 255, 255, 0.58)"
        />
      ) : null}
    </Svg>
  );
}

export interface GameCartridgeTileProps {
  readonly game: GameDefinition;
  readonly playedSessions: number;
  /** Real mastery rank (0..5) computed by `computeMastery()` in `@/mastery/engine`. */
  readonly masteryRank?: number;
  readonly width: number;
  readonly isFavorite?: boolean;
  readonly isPreviewOpen?: boolean;
  readonly onLaunch: (gameId: string) => void;
  readonly onLongPressPreview: (game: GameDefinition, originRect: TileOriginRect | null) => void;
}

export function GameCartridgeTile({
  game,
  playedSessions,
  masteryRank = 0,
  width,
  isFavorite = false,
  isPreviewOpen = false,
  onLaunch,
  onLongPressPreview,
}: GameCartridgeTileProps) {
  const t = useBrioTheme();
  const haptics = useBrioHapticsEnabled();
  const { reduceAnimations: reduced } = useReducedMotionSetting();

  const world = getBrioWorldByCategory(game.primaryCategory);
  const domainKey = domainKeyForCategory(game.primaryCategory);
  const swatch = t.domains[domainKey];
  const identity = getGameIdentity(game);
  const tagline = getShortGameTagline(game.id, identity.interaction);
  const filledPips = Math.max(
    0,
    Math.min(MASTERY_PIP_COUNT, Number.isFinite(masteryRank) ? Math.floor(masteryRank) : 0),
  );
  void playedSessions;

  const [hovered, setHovered] = useState(false);
  const [charging, setCharging] = useState(false);

  const tileRef = useRef<View>(null);
  const graceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const chargeAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  const [pressScale] = useState(() => new Animated.Value(1));
  const [chargeProgress] = useState(() => new Animated.Value(0));

  const clearHoldTimers = useCallback(() => {
    if (graceTimerRef.current !== null) {
      clearTimeout(graceTimerRef.current);
      graceTimerRef.current = null;
    }
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    chargeAnimRef.current?.stop();
    chargeAnimRef.current = null;
  }, []);

  const resetVisualHold = useCallback(() => {
    setCharging(false);
    chargeProgress.setValue(0);
    if (reduced) {
      pressScale.setValue(1);
      return;
    }
    Animated.spring(pressScale, {
      toValue: 1,
      stiffness: 420,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [chargeProgress, pressScale, reduced]);

  const cancelHold = useCallback(() => {
    clearHoldTimers();
    pressOriginRef.current = null;
    resetVisualHold();
  }, [clearHoldTimers, resetVisualHold]);

  useEffect(() => {
    return () => {
      clearHoldTimers();
    };
  }, [clearHoldTimers]);

  // Suppress native browser context menu on touch/mouse long-press on web.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = tileRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.addEventListener !== 'function') return;

    const preventContext = (e: Event) => {
      e.preventDefault();
    };
    const handlePointerMove = (e: PointerEvent) => {
      if (!pressOriginRef.current) return;
      const dx = Math.abs(e.clientX - pressOriginRef.current.x);
      const dy = Math.abs(e.clientY - pressOriginRef.current.y);
      if (dx > 12 || dy > 12) {
        cancelHold();
      }
    };

    node.addEventListener('contextmenu', preventContext);
    node.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => {
      node.removeEventListener('contextmenu', preventContext);
      node.removeEventListener('pointermove', handlePointerMove);
    };
  }, [cancelHold]);

  const measureTileRect = useCallback((): Promise<TileOriginRect | null> => {
    return new Promise((resolve) => {
      const node = tileRef.current as unknown as
        | (View & { getBoundingClientRect?: () => DOMRect })
        | null;
      if (!node) {
        resolve(null);
        return;
      }
      if (Platform.OS === 'web' && typeof node.getBoundingClientRect === 'function') {
        const rect = node.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          resolve({
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height,
          });
          return;
        }
      }
      if (typeof node.measureInWindow === 'function') {
        let settled = false;
        const finish = (rect: TileOriginRect | null) => {
          if (settled) return;
          settled = true;
          clearTimeout(fallbackTimer);
          resolve(rect);
        };
        const fallbackTimer = setTimeout(() => finish(null), 32);
        node.measureInWindow((x, y, w, h) => {
          if (w > 0 && h > 0) {
            finish({ x, y, width: w, height: h });
          } else {
            finish(null);
          }
        });
        return;
      }
      resolve(null);
    });
  }, []);

  const triggerLongPress = useCallback(async () => {
    clearHoldTimers();
    longPressFiredRef.current = true;
    pressOriginRef.current = null;
    if (haptics && Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
    const rect = await measureTileRect();
    resetVisualHold();
    onLongPressPreview(game, rect);
  }, [clearHoldTimers, game, haptics, measureTileRect, onLongPressPreview, resetVisualHold]);

  const handlePressIn = useCallback(
    (event: { nativeEvent?: { pageX?: number; pageY?: number } }) => {
      clearHoldTimers();
      longPressFiredRef.current = false;
      const px = event?.nativeEvent?.pageX;
      const py = event?.nativeEvent?.pageY;
      if (typeof px === 'number' && typeof py === 'number') {
        pressOriginRef.current = { x: px, y: py };
      }

      if (!reduced) {
        Animated.spring(pressScale, {
          toValue: 0.96,
          stiffness: 460,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }

      graceTimerRef.current = setTimeout(() => {
        graceTimerRef.current = null;
        setCharging(true);
        chargeProgress.setValue(0);
        const anim = Animated.timing(chargeProgress, {
          toValue: 1,
          duration: TILE_LONG_PRESS_MS - CHARGE_GRACE_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: false,
        });
        chargeAnimRef.current = anim;
        anim.start();
      }, CHARGE_GRACE_MS);

      holdTimerRef.current = setTimeout(() => {
        holdTimerRef.current = null;
        void triggerLongPress();
      }, TILE_LONG_PRESS_MS);
    },
    [chargeProgress, clearHoldTimers, pressScale, reduced, triggerLongPress],
  );

  const handlePressOut = useCallback(() => {
    clearHoldTimers();
    pressOriginRef.current = null;
    resetVisualHold();
  }, [clearHoldTimers, resetVisualHold]);

  const handlePress = useCallback(() => {
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }
    if (haptics && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
    onLaunch(game.id);
  }, [game.id, haptics, onLaunch]);

  const openPreviewNow = useCallback(async () => {
    clearHoldTimers();
    pressOriginRef.current = null;
    if (haptics && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
    const rect = await measureTileRect();
    resetVisualHold();
    onLongPressPreview(game, rect);
  }, [clearHoldTimers, game, haptics, measureTileRect, onLongPressPreview, resetVisualHold]);

  const handleAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === 'preview') {
        void openPreviewNow();
      } else if (event.nativeEvent.actionName === 'activate') {
        onLaunch(game.id);
      }
    },
    [game.id, onLaunch, openPreviewNow],
  );

  const previewActive = (hovered || charging) && !isPreviewOpen;
  const accentBorder = t.dark ? world.glowHex : world.accent;
  const chargeWidth = chargeProgress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <View
      ref={tileRef}
      collapsable={false}
      style={[
        styles.tileSlot,
        { width },
        hovered && !reduced ? styles.tileHoveredLift : null,
      ]}>
      <Pressable
        testID={`game-card-${game.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${game.name}, ${world.realmTitle} (${world.name})${isFavorite ? ', favorited' : ''}. ${tagline}.`}
        accessibilityHint="Tap to play, hold to preview, or use the preview button for stats and difficulty"
        accessibilityActions={[
          { name: 'activate', label: `Play ${game.name}` },
          { name: 'preview', label: `Preview ${game.name}, stats and difficulty` },
        ]}
        onAccessibilityAction={handleAccessibilityAction}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={handlePress}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={styles.pressableRoot}>
        <Animated.View
          style={[
            styles.tileSurface,
            {
              backgroundColor: t.cardGlassStrong,
              borderColor:
                hovered || charging
                  ? hexAlpha(accentBorder, t.dark ? 0.78 : 0.72)
                  : t.border,
              borderBottomColor:
                hovered || charging
                  ? world.lip
                  : t.cardLip,
              opacity: isPreviewOpen ? 0.25 : 1,
              boxShadow:
                hovered || charging
                  ? `0 12px 26px ${hexAlpha(world.accent, t.dark ? 0.42 : 0.24)}, 0 0 0 1.5px ${hexAlpha(accentBorder, t.dark ? 0.42 : 0.26)}`
                  : t.dark
                    ? '0 8px 20px rgba(4, 7, 22, 0.36)'
                    : '0 6px 16px rgba(56, 40, 24, 0.08)',
              transform: [{ scale: pressScale }],
            },
          ]}>
          {/* Top Visual Gameplay Preview Stage */}
          <View
            style={[
              styles.stageWrap,
              {
                backgroundColor: t.dark ? world.darkBg : world.pastelBg,
              },
            ]}>
            <Image
              source={world.art}
              resizeMode="cover"
              style={[
                styles.stageRealmWash,
                { opacity: t.dark ? 0.24 : 0.16 },
              ]}
              accessibilityIgnoresInvertColors
            />
            <View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: t.dark
                    ? 'rgba(10, 14, 34, 0.42)'
                    : 'rgba(255, 252, 246, 0.32)',
                  pointerEvents: 'none',
                },
              ]}
            />

            {/* Live Mini Gameplay Scene (still frame at rest, animates on hover/hold) */}
            <View style={[styles.stageCanvas, { pointerEvents: 'none' }]}>
              <GamePreviewStage
                gameId={game.id}
                category={game.primaryCategory}
                active={previewActive}
                size="tile"
              />
            </View>

            {/* Top Floating Realm Chip & Live/Hold Status Pill */}
            <View style={[styles.stageBadgesRow, { pointerEvents: 'none' }]}>
              <View
                style={[
                  styles.realmPill,
                  {
                    backgroundColor: t.dark
                      ? 'rgba(11, 16, 38, 0.78)'
                      : 'rgba(255, 253, 249, 0.88)',
                    borderColor: hexAlpha(accentBorder, 0.42),
                  },
                ]}>
                <View
                  style={[
                    styles.realmDot,
                    { backgroundColor: accentBorder },
                  ]}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.realmPillText,
                    {
                      color: t.dark ? '#F5F7FF' : t.ink,
                      fontFamily: BrioFonts.semibold,
                    },
                  ]}>
                  {world.shortName}
                </Text>
              </View>

              {charging ? (
                <View
                  style={[
                    styles.livePill,
                    {
                      backgroundColor: world.accent,
                      borderColor: 'rgba(255, 255, 255, 0.42)',
                    },
                  ]}>
                  <Text
                    style={[
                      styles.livePillText,
                      { fontFamily: BrioFonts.monoBold },
                    ]}>
                    PREVIEW…
                  </Text>
                </View>
              ) : hovered ? (
                <View
                  testID={`game-tile-hover-live-${game.id}`}
                  style={[
                    styles.livePill,
                    {
                      backgroundColor: t.dark
                        ? 'rgba(12, 20, 44, 0.84)'
                        : 'rgba(20, 24, 42, 0.82)',
                      borderColor: hexAlpha(world.glowHex, 0.65),
                    },
                  ]}>
                  <View
                    style={[
                      styles.liveDot,
                      { backgroundColor: world.glowHex },
                    ]}
                  />
                  <Text
                    style={[
                      styles.livePillText,
                      { fontFamily: BrioFonts.monoBold },
                    ]}>
                    LIVE
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* 3px Hold-Charge Seam Track (fills cleanly over ~1s long press) */}
          <View
            style={[
              styles.chargeTrack,
              {
                backgroundColor: hexAlpha(world.accent, t.dark ? 0.22 : 0.16),
                pointerEvents: 'none',
              },
            ]}>
            <Animated.View
              style={[
                styles.chargeFill,
                {
                  width: chargeWidth,
                  backgroundColor: accentBorder,
                },
              ]}
            />
          </View>

          {/* Scannable Tile Info Body */}
          <View style={styles.tileBody}>
            <Text
              numberOfLines={1}
              style={[
                styles.gameTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              {game.name}
            </Text>
            <Text
              numberOfLines={2}
              style={[
                styles.gameTagline,
                { color: t.inkSecondary, fontFamily: BrioFonts.sans },
              ]}>
              {tagline}
            </Text>

            <View style={styles.tileFooter}>
              <View
                testID={`game-card-mastery-${game.id}`}
                accessibilityLabel={`Mastery ${filledPips} of ${MASTERY_PIP_COUNT} stars`}
                style={styles.masteryRow}>
                {Array.from({ length: MASTERY_PIP_COUNT }, (_, idx) => (
                  <TileMasteryStar
                    key={idx}
                    filled={idx < filledPips}
                    fillColor={accentBorder}
                    emptyColor={t.track}
                  />
                ))}
                {isFavorite ? (
                  <View testID={`game-card-fav-${game.id}`} style={styles.favPip}>
                    <Heart
                      size={11}
                      color={t.coral}
                      fill={t.coral}
                      strokeWidth={2.2}
                    />
                  </View>
                ) : null}
              </View>

              <View
                style={[
                  styles.verbChip,
                  {
                    backgroundColor: swatch.soft,
                    borderColor: swatch.softBorder,
                  },
                ]}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.verbText,
                    { color: swatch.softText, fontFamily: BrioFonts.semibold },
                  ]}>
                  {identity.verb}
                </Text>
              </View>
            </View>
          </View>
        </Animated.View>
      </Pressable>

      {/* Sibling 44×44 1-tap Preview / Options trigger (no nested buttons on Web) */}
      <Pressable
        testID={`game-card-info-${game.id}`}
        accessibilityRole="button"
        accessibilityLabel={`Preview and options for ${game.name}`}
        onPress={() => void openPreviewNow()}
        style={({ pressed }) => [
          styles.infoHitTarget,
          pressed ? { opacity: 0.78 } : null,
        ]}>
        <View
          style={[
            styles.infoBadge,
            {
              backgroundColor: t.dark
                ? 'rgba(11, 16, 38, 0.84)'
                : 'rgba(255, 253, 249, 0.92)',
              borderColor: t.dark
                ? 'rgba(205, 224, 255, 0.30)'
                : 'rgba(31, 27, 46, 0.16)',
            },
          ]}>
          <Info size={13} color={t.dark ? '#F5F7FF' : t.ink} strokeWidth={2.3} />
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  tileSlot: {
    flexShrink: 0,
    position: 'relative',
  },
  infoHitTarget: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    paddingTop: 6,
    paddingRight: 6,
    zIndex: 5,
  },
  infoBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  favPip: {
    marginLeft: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileHoveredLift: {
    transform: [{ translateY: -3 }],
  },
  pressableRoot: {
    width: '100%',
    ...(Platform.OS === 'web'
      ? ({
          userSelect: 'none',
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
          cursor: 'pointer',
        } as Record<string, string>)
      : null),
  },
  tileSurface: {
    width: '100%',
    borderRadius: 20,
    borderWidth: 1,
    borderBottomWidth: 3.5,
    overflow: 'hidden',
  },
  stageWrap: {
    width: '100%',
    height: 102,
    position: 'relative',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stageRealmWash: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  stageCanvas: {
    width: '100%',
    height: '100%',
    paddingTop: 22,
    paddingHorizontal: 8,
    paddingBottom: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageBadgesRow: {
    position: 'absolute',
    top: 7,
    left: 7,
    right: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  realmPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '64%',
  },
  realmDot: {
    width: 5.5,
    height: 5.5,
    borderRadius: 999,
  },
  realmPillText: {
    fontSize: 9.5,
    fontWeight: SEMIBOLD_WEIGHT,
    letterSpacing: 0.15,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  liveDot: {
    width: 5,
    height: 5,
    borderRadius: 999,
  },
  livePillText: {
    color: '#FFFFFF',
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 0.55,
  },
  chargeTrack: {
    width: '100%',
    height: 3,
    overflow: 'hidden',
  },
  chargeFill: {
    height: '100%',
    borderRadius: 999,
  },
  tileBody: {
    paddingHorizontal: 11,
    paddingTop: 9,
    paddingBottom: 10,
    gap: 4,
  },
  gameTitle: {
    fontSize: 14.5,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: -0.2,
    lineHeight: 18,
  },
  gameTagline: {
    fontSize: 11.5,
    fontWeight: '400',
    lineHeight: 15,
    minHeight: 30,
  },
  tileFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 4,
  },
  masteryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2.5,
  },
  verbChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 1,
  },
  verbText: {
    fontSize: 9.5,
    fontWeight: SEMIBOLD_WEIGHT,
    letterSpacing: 0.15,
  },
});
