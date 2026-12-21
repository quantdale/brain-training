/**
 * Brain Training — Tactile Tile-to-Center Expanding Game Preview Modal.
 *
 * Monument Valley × Two Dots studio craft:
 *  - Expands smoothly from the tapped/long-pressed Worlds tile (`originRect`)
 *    into a sculpted frosted glass overlay card without leaving Worlds or
 *    losing scroll position, and collapses back toward its origin on close.
 *  - Stays open after finger lift (220ms backdrop release guard) and dismisses
 *    effortlessly via backdrop tap, top-right X orb, Android back, or Web Esc.
 *  - Uses non-nested sibling backdrop & card layout for zero React Native Web
 *    nested-button warnings.
 */
import * as Haptics from 'expo-haptics';
import { ChevronRight, Play, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ViewStyle,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { getGameIdentity } from '@/components/discovery/game-identity';
import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';
import type { MasterySummary } from '@/mastery/engine';
import type { GameDefinition } from '@/sdk';
import { getBrioWorldByCategory } from './artwork';
import { TactileButton } from './components';
import { GamePreviewStage } from './game-previews';
import {
  BrioFonts,
  domainKeyForCategory,
  hexAlpha,
  useBrioHapticsEnabled,
  useBrioTheme,
} from './theme';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const MASTERY_PIP_COUNT = 5;
const BACKDROP_OPEN_GUARD_MS = 220;
const CLOSE_DURATION_MS = 190;
const REDUCED_FADE_MS = 80;

const DISPLAY_WEIGHT = Platform.OS === 'web' ? '400' : '700';
const SEMIBOLD_WEIGHT = Platform.OS === 'web' ? '400' : '600';

const WEB_BACKDROP_BLUR: ViewStyle | undefined =
  Platform.OS === 'web'
    ? ({
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
      } as unknown as ViewStyle)
    : undefined;

export interface TileOriginRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface GamePreviewModalProps {
  readonly game: GameDefinition | null;
  readonly originRect: TileOriginRect | null;
  readonly playedSessions: number;
  /** Real mastery summary computed by `computeMastery()` in `@/mastery/engine`. */
  readonly mastery?: MasterySummary | null;
  readonly realmRating?: number;
  readonly onClose: () => void;
  readonly onPlay: (gameId: string) => void;
  readonly onDetails: (gameId: string) => void;
}

function fireLightHaptic(enabled: boolean): void {
  if (!enabled || Platform.OS === 'web') return;
  try {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  } catch {
    // Ignore unsupported haptic environments.
  }
}

function MasteryStarPip({
  filled,
  fillColor,
  emptyColor,
}: {
  filled: boolean;
  fillColor: string;
  emptyColor: string;
}) {
  return (
    <Svg width={13} height={13} viewBox="0 0 16 16">
      <Path
        d="M8 1.2 L9.9 6.1 L14.8 8 L9.9 9.9 L8 14.8 L6.1 9.9 L1.2 8 L6.1 6.1 Z"
        fill={filled ? fillColor : emptyColor}
      />
      {filled ? (
        <Path
          d="M8 4.4 L8.9 7.1 L11.6 8 L8.9 8.9 L8 11.6 L7.1 8.9 L4.4 8 L7.1 7.1 Z"
          fill="rgba(255, 255, 255, 0.62)"
        />
      ) : null}
    </Svg>
  );
}

export function GamePreviewModal({
  game,
  originRect,
  playedSessions,
  mastery,
  realmRating,
  onClose,
  onPlay,
  onDetails,
}: GamePreviewModalProps) {
  const t = useBrioTheme();
  const haptics = useBrioHapticsEnabled();
  const { reduceAnimations: reduced } = useReducedMotionSetting();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  // Keep local snapshots so the modal can animate smoothly back toward its
  // originating tile before unmounting.
  const [renderedGame, setRenderedGame] = useState<GameDefinition | null>(game);
  const [renderedRect, setRenderedRect] = useState<TileOriginRect | null>(originRect);
  const [renderedSessions, setRenderedSessions] = useState<number>(playedSessions);
  const [renderedMastery, setRenderedMastery] = useState<MasterySummary | null | undefined>(mastery);
  const [renderedRating, setRenderedRating] = useState<number | undefined>(realmRating);
  const [prevGameProp, setPrevGameProp] = useState<GameDefinition | null>(game);
  const [prevRectProp, setPrevRectProp] = useState<TileOriginRect | null>(originRect);
  const [prevSessionsProp, setPrevSessionsProp] = useState<number>(playedSessions);
  const [prevMasteryProp, setPrevMasteryProp] = useState<MasterySummary | null | undefined>(mastery);
  const [prevRatingProp, setPrevRatingProp] = useState<number | undefined>(realmRating);

  if (game !== prevGameProp) {
    setPrevGameProp(game);
    if (game) {
      setRenderedGame(game);
      setRenderedRect(originRect);
      setRenderedSessions(playedSessions);
      setRenderedMastery(mastery);
      setRenderedRating(realmRating);
    }
  }
  if (game) {
    if (originRect !== prevRectProp) {
      setPrevRectProp(originRect);
      setRenderedRect(originRect);
    }
    if (playedSessions !== prevSessionsProp) {
      setPrevSessionsProp(playedSessions);
      setRenderedSessions(playedSessions);
    }
    if (mastery !== prevMasteryProp) {
      setPrevMasteryProp(mastery);
      setRenderedMastery(mastery);
    }
    if (realmRating !== prevRatingProp) {
      setPrevRatingProp(realmRating);
      setRenderedRating(realmRating);
    }
  }

  const [progress] = useState(() => new Animated.Value(0));
  const [liveDotPulse] = useState(() => new Animated.Value(0));
  const renderedGameIdRef = useRef<string | null>(game?.id ?? null);
  const openedAtRef = useRef<number>(0);
  const closingRef = useRef<boolean>(false);
  const animTokenRef = useRef<number>(0);

  const runOpenAnimation = useCallback(() => {
    const token = ++animTokenRef.current;
    closingRef.current = false;
    progress.stopAnimation();
    if (reduced) {
      Animated.timing(progress, {
        toValue: 1,
        duration: REDUCED_FADE_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
      return;
    }
    Animated.spring(progress, {
      toValue: 1,
      stiffness: 290,
      damping: 24,
      mass: 0.82,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start(() => {
      if (animTokenRef.current !== token) return;
    });
  }, [progress, reduced]);

  const runCloseAnimation = useCallback(
    (notifyParent: boolean) => {
      if (closingRef.current) return;
      closingRef.current = true;
      const token = ++animTokenRef.current;
      progress.stopAnimation();

      Animated.timing(progress, {
        toValue: 0,
        duration: reduced ? REDUCED_FADE_MS : CLOSE_DURATION_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start(({ finished }) => {
        if (animTokenRef.current !== token) return;
        closingRef.current = false;
        if (finished) {
          renderedGameIdRef.current = null;
          openedAtRef.current = 0;
          setRenderedGame(null);
          if (notifyParent) {
            onClose();
          }
        }
      });
    },
    [onClose, progress, reduced],
  );

  // Sync incoming `game` prop with local animated lifecycle.
  useEffect(() => {
    if (game) {
      if (renderedGameIdRef.current !== game.id) {
        renderedGameIdRef.current = game.id;
        openedAtRef.current = Date.now();
        closingRef.current = false;
        progress.stopAnimation();
        progress.setValue(0);
      } else if (closingRef.current) {
        // Re-opened the same game while a close animation was still in flight.
        openedAtRef.current = Date.now();
        runOpenAnimation();
      } else if (openedAtRef.current === 0) {
        openedAtRef.current = Date.now();
      }
      return;
    }

    if (renderedGameIdRef.current !== null && !closingRef.current) {
      runCloseAnimation(false);
    }
  }, [game, progress, runCloseAnimation, runOpenAnimation]);

  // Kick off the tile-to-center expansion once the Modal mounts for a game.
  const activeGameId = renderedGame?.id ?? null;
  useEffect(() => {
    if (!activeGameId) return;
    fireLightHaptic(haptics);
    runOpenAnimation();
  }, [activeGameId, haptics, runOpenAnimation]);

  // Gentle breathing pulse for the "LIVE PREVIEW" status dot while open.
  useEffect(() => {
    if (!activeGameId || reduced) {
      liveDotPulse.setValue(0.6);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(liveDotPulse, {
          toValue: 1,
          duration: 1100,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(liveDotPulse, {
          toValue: 0,
          duration: 1100,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [activeGameId, liveDotPulse, reduced]);

  const handleClose = useCallback(() => {
    if (!renderedGame || closingRef.current) return;
    fireLightHaptic(haptics);
    runCloseAnimation(true);
  }, [haptics, renderedGame, runCloseAnimation]);

  const handleBackdropPress = useCallback(() => {
    // Ignore thumb-lift taps immediately after a long-press opens the preview.
    if (Date.now() - openedAtRef.current < BACKDROP_OPEN_GUARD_MS) return;
    handleClose();
  }, [handleClose]);

  const handlePlay = useCallback(() => {
    if (!renderedGame) return;
    const targetId = renderedGame.id;
    animTokenRef.current += 1;
    closingRef.current = false;
    renderedGameIdRef.current = null;
    openedAtRef.current = 0;
    progress.stopAnimation();
    progress.setValue(0);
    setRenderedGame(null);
    onClose();
    onPlay(targetId);
  }, [onClose, onPlay, progress, renderedGame]);

  const handleDetails = useCallback(() => {
    if (!renderedGame) return;
    const targetId = renderedGame.id;
    fireLightHaptic(haptics);
    animTokenRef.current += 1;
    closingRef.current = false;
    renderedGameIdRef.current = null;
    openedAtRef.current = 0;
    progress.stopAnimation();
    progress.setValue(0);
    setRenderedGame(null);
    onClose();
    onDetails(targetId);
  }, [haptics, onClose, onDetails, progress, renderedGame]);

  // Close cleanly on Escape key on web.
  useEffect(() => {
    if (Platform.OS !== 'web' || !activeGameId) return;
    const win = globalThis as unknown as {
      addEventListener?: (
        type: string,
        listener: (event: { key?: string; preventDefault?: () => void }) => void,
      ) => void;
      removeEventListener?: (
        type: string,
        listener: (event: { key?: string; preventDefault?: () => void }) => void,
      ) => void;
    };
    if (typeof win.addEventListener !== 'function') return;

    const onKeyDown = (event: { key?: string; preventDefault?: () => void }) => {
      if (event.key === 'Escape') {
        event.preventDefault?.();
        handleClose();
      }
    };
    win.addEventListener('keydown', onKeyDown);
    return () => {
      win.removeEventListener?.('keydown', onKeyDown);
    };
  }, [activeGameId, handleClose]);

  const modalWidth = Math.min(windowWidth - 28, 392);

  const initialTransform = useMemo(() => {
    if (reduced) {
      return { translateX: 0, translateY: 0, scale: 1 };
    }
    if (renderedRect && renderedRect.width > 0 && renderedRect.height > 0) {
      const startTranslateX =
        renderedRect.x + renderedRect.width / 2 - windowWidth / 2;
      const startTranslateY =
        renderedRect.y + renderedRect.height / 2 - windowHeight / 2;
      const startScale = Math.max(
        0.36,
        Math.min(0.84, renderedRect.width / Math.max(1, modalWidth)),
      );
      return {
        translateX: startTranslateX,
        translateY: startTranslateY,
        scale: startScale,
      };
    }
    return { translateX: 0, translateY: 28, scale: 0.88 };
  }, [modalWidth, reduced, renderedRect, windowHeight, windowWidth]);

  const focusSkills = useMemo(() => {
    if (!renderedGame) return [] as readonly string[];
    const primaryShort = getBrioWorldByCategory(renderedGame.primaryCategory).shortName;
    const secondary = (renderedGame.secondaryDomains ?? [])
      .map((domain) => getBrioWorldByCategory(domain).shortName)
      .filter((label) => label !== primaryShort)
      .slice(0, 1);
    return [primaryShort, ...secondary];
  }, [renderedGame]);

  if (!renderedGame) {
    return null;
  }

  const world = getBrioWorldByCategory(renderedGame.primaryCategory);
  const domainKey = domainKeyForCategory(renderedGame.primaryCategory);
  const swatch = t.domains[domainKey];
  const identity = getGameIdentity(renderedGame);
  const overviewText = renderedGame.description ?? identity.interaction;
  const filledPips = Math.max(
    0,
    Math.min(MASTERY_PIP_COUNT, renderedMastery?.rank ?? 0),
  );
  const masteryTierLabel =
    renderedMastery && renderedMastery.tier !== 'unplayed'
      ? `, ${renderedMastery.tier}`
      : '';
  const sessionsLabel =
    renderedSessions === 0 ? 'Unplayed' : `${renderedSessions} played`;
  const roundedRealmRating =
    typeof renderedRating === 'number' &&
    Number.isFinite(renderedRating) &&
    renderedRating > 0
      ? Math.round(renderedRating)
      : null;

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [initialTransform.translateX, 0],
  });
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [initialTransform.translateY, 0],
  });
  const scale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [initialTransform.scale, 1],
  });
  const cardOpacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [reduced ? 0 : 0.4, 1],
    extrapolate: 'clamp',
  });
  const scrimOpacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const liveHaloScale = liveDotPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.9, 1.45],
  });
  const liveHaloOpacity = liveDotPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.55, 0.14],
  });

  const cardBorderColor = t.dark
    ? hexAlpha(world.glowHex, 0.56)
    : hexAlpha(world.accent, 0.44);
  const cardBottomLipColor = t.dark
    ? hexAlpha(world.lip, 0.94)
    : hexAlpha(world.lip, 0.64);
  const cardShadow = t.dark
    ? `0 24px 56px rgba(3, 6, 20, 0.72), 0 0 30px ${hexAlpha(world.glowHex, 0.22)}`
    : `0 22px 48px rgba(24, 16, 36, 0.24), 0 0 24px ${hexAlpha(world.accent, 0.16)}`;

  return (
    <Modal
      visible={Boolean(renderedGame)}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleClose}>
      <View style={styles.root}>
        {/* Sibling 1: Full-bleed frosted dismiss backdrop (not wrapping card) */}
        <Pressable
          testID="game-preview-backdrop"
          accessibilityRole="button"
          accessibilityLabel="Close game preview"
          onPress={handleBackdropPress}
          style={StyleSheet.absoluteFill}>
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              WEB_BACKDROP_BLUR,
              {
                backgroundColor: t.dark
                  ? 'rgba(5, 8, 24, 0.76)'
                  : 'rgba(20, 16, 32, 0.54)',
                opacity: scrimOpacity,
              },
            ]}
          />
        </Pressable>

        {/* Sibling 2: Centered expanding studio card */}
        <View
          style={[
            styles.centerHost,
            { pointerEvents: Platform.OS === 'web' ? 'none' : 'box-none' },
          ]}>
          <Animated.View
            testID="game-preview-modal"
            style={[
              styles.modalCard,
              {
                pointerEvents: 'auto',
                width: modalWidth,
                maxHeight: Math.max(360, windowHeight - 44),
                backgroundColor: t.cardGlassStrong,
                borderColor: cardBorderColor,
                borderBottomColor: cardBottomLipColor,
                boxShadow: cardShadow,
                opacity: cardOpacity,
                transform: [{ translateX }, { translateY }, { scale }],
              },
            ]}>
            {/* Top 3px luminous realm accent bar */}
            <View
              style={[
                styles.topAccentBar,
                { backgroundColor: t.dark ? world.glowHex : world.accent },
              ]}
            />

            <ScrollView
              bounces={false}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.cardScrollContent}>
              {/* Live Animated Gameplay Stage (196px) */}
              <View
                style={[
                  styles.stageContainer,
                  {
                    backgroundColor: t.dark ? world.darkBg : world.pastelBg,
                    borderBottomColor: t.dark
                      ? hexAlpha(world.glowHex, 0.22)
                      : hexAlpha(world.accent, 0.18),
                  },
                ]}>
                {/* Soft painted realm artwork wash */}
                <Image
                  source={world.art}
                  resizeMode="cover"
                  blurRadius={Platform.OS === 'web' ? 3 : 4}
                  style={styles.stageArtwork}
                  accessibilityIgnoresInvertColors
                />
                {/* Rich tinted veil keeping live game geometry crisp */}
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    {
                      pointerEvents: 'none',
                      backgroundColor: t.dark
                        ? hexAlpha(world.darkBg, 0.72)
                        : hexAlpha(world.pastelBg, 0.76),
                    },
                  ]}
                />
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    {
                      pointerEvents: 'none',
                      backgroundColor: hexAlpha(
                        world.accent,
                        t.dark ? 0.14 : 0.08,
                      ),
                    },
                  ]}
                />

                {/* Live Animated Gameplay Preview */}
                <View style={[styles.stageCanvas, { pointerEvents: 'none' }]}>
                  <GamePreviewStage
                    gameId={renderedGame.id}
                    category={renderedGame.primaryCategory}
                    active={true}
                    size="modal"
                  />
                </View>

                {/* Floating top-left LIVE PREVIEW pill */}
                <View
                  style={[
                    styles.liveBadge,
                    {
                      pointerEvents: 'none',
                      backgroundColor: t.dark
                        ? 'rgba(9, 14, 34, 0.80)'
                        : 'rgba(255, 252, 246, 0.90)',
                      borderColor: t.dark
                        ? hexAlpha(world.glowHex, 0.36)
                        : hexAlpha(world.accent, 0.26),
                    },
                  ]}>
                  <View style={styles.liveDotWrap}>
                    <Animated.View
                      style={[
                        styles.liveDotHalo,
                        {
                          backgroundColor: '#22C55E',
                          opacity: liveHaloOpacity,
                          transform: [{ scale: liveHaloScale }],
                        },
                      ]}
                    />
                    <View
                      style={[
                        styles.liveDotCore,
                        {
                          backgroundColor: '#22C55E',
                          boxShadow: '0 0 6px rgba(34, 197, 94, 0.75)',
                        },
                      ]}
                    />
                  </View>
                  <Text
                    style={[
                      styles.liveBadgeText,
                      {
                        color: t.dark ? '#E8EEFF' : t.ink,
                        fontFamily: BrioFonts.monoBold,
                      },
                    ]}>
                    LIVE PREVIEW
                  </Text>
                </View>

                {/* Floating top-right X close orb */}
                <Pressable
                  testID="game-preview-close"
                  accessibilityRole="button"
                  accessibilityLabel="Close game preview"
                  hitSlop={10}
                  onPress={handleClose}
                  style={({ pressed }) => [
                    styles.closeOrb,
                    {
                      backgroundColor: t.dark
                        ? 'rgba(10, 15, 36, 0.82)'
                        : 'rgba(255, 252, 246, 0.92)',
                      borderColor: t.dark
                        ? 'rgba(205, 224, 255, 0.26)'
                        : 'rgba(31, 27, 46, 0.14)',
                      boxShadow: t.dark
                        ? '0 4px 12px rgba(4, 7, 22, 0.48)'
                        : '0 4px 10px rgba(31, 27, 46, 0.14)',
                      opacity: pressed ? 0.78 : 1,
                      transform: [{ scale: pressed && !reduced ? 0.92 : 1 }],
                    },
                  ]}>
                  <X
                    size={16}
                    color={t.dark ? '#F2F6FF' : t.ink}
                    strokeWidth={2.5}
                  />
                </Pressable>
              </View>

              {/* Content Body */}
              <View style={styles.body}>
                {/* Realm pill + Mechanic verb chip */}
                <View style={styles.chipRow}>
                  <View
                    style={[
                      styles.realmPill,
                      {
                        backgroundColor: swatch.soft,
                        borderColor: swatch.softBorder,
                      },
                    ]}>
                    <View
                      style={[
                        styles.realmDot,
                        { backgroundColor: t.dark ? world.glowHex : world.accent },
                      ]}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.realmPillText,
                        {
                          color: swatch.softText,
                          fontFamily: BrioFonts.semibold,
                        },
                      ]}>
                      {world.realmTitle} · {world.name}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.verbChip,
                      {
                        backgroundColor: t.surfaceAlt,
                        borderColor: t.border,
                      },
                    ]}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.verbChipText,
                        {
                          color: t.inkSecondary,
                          fontFamily: BrioFonts.monoBold,
                        },
                      ]}>
                      {identity.verb}
                    </Text>
                  </View>

                  {roundedRealmRating !== null ? (
                    <View
                      style={[
                        styles.ratingChip,
                        {
                          backgroundColor: t.surfaceAlt,
                          borderColor: t.border,
                        },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.ratingChipText,
                          {
                            color: t.inkSecondary,
                            fontFamily: BrioFonts.monoBold,
                          },
                        ]}>
                        {roundedRealmRating}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {/* Title */}
                <Text
                  style={[
                    styles.title,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  {renderedGame.name}
                </Text>

                {/* Gameplay overview */}
                <Text
                  style={[
                    styles.overview,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  {overviewText}
                </Text>

                {/* Compact 3-pill studio metadata strip */}
                <View style={styles.metaStrip}>
                  {/* Pill 1: Mastery stars */}
                  <View
                    testID="game-preview-mastery"
                    accessible
                    accessibilityLabel={`Mastery ${filledPips} of ${MASTERY_PIP_COUNT} stars${masteryTierLabel}`}
                    style={[
                      styles.metaPill,
                      styles.metaPillMastery,
                      {
                        backgroundColor: t.surfaceAlt,
                        borderColor: t.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.metaCaption,
                        { color: t.inkMuted, fontFamily: BrioFonts.monoBold },
                      ]}>
                      MASTERY
                    </Text>
                    <View style={styles.starsRow}>
                      {Array.from({ length: MASTERY_PIP_COUNT }, (_, idx) => (
                        <MasteryStarPip
                          key={idx}
                          filled={idx < filledPips}
                          fillColor={t.dark ? world.glowHex : world.accent}
                          emptyColor={
                            t.dark
                              ? 'rgba(168, 200, 255, 0.22)'
                              : 'rgba(127, 119, 148, 0.24)'
                          }
                        />
                      ))}
                    </View>
                  </View>

                  {/* Pill 2: Sessions */}
                  <View
                    style={[
                      styles.metaPill,
                      styles.metaPillSessions,
                      {
                        backgroundColor: t.surfaceAlt,
                        borderColor: t.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.metaCaption,
                        { color: t.inkMuted, fontFamily: BrioFonts.monoBold },
                      ]}>
                      SESSIONS
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.metaValue,
                        { color: t.ink, fontFamily: BrioFonts.semibold },
                      ]}>
                      {sessionsLabel}
                    </Text>
                  </View>

                  {/* Pill 3: Focus skills */}
                  <View
                    style={[
                      styles.metaPill,
                      styles.metaPillFocus,
                      {
                        backgroundColor: t.surfaceAlt,
                        borderColor: t.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.metaCaption,
                        { color: t.inkMuted, fontFamily: BrioFonts.monoBold },
                      ]}>
                      FOCUS
                    </Text>
                    <Text
                      numberOfLines={2}
                      style={[
                        styles.metaValue,
                        styles.metaValueFocus,
                        { color: t.ink, fontFamily: BrioFonts.semibold },
                      ]}>
                      {focusSkills.join(' · ')}
                    </Text>
                  </View>
                </View>

                {/* Action Footer */}
                <View style={styles.footer}>
                  <TactileButton
                    testID="game-preview-play-btn"
                    label="Play Now"
                    tone="custom"
                    fillColor={world.accent}
                    lipColor={world.lip}
                    leftIcon={
                      <Play
                        size={16}
                        color="#FFFFFF"
                        fill="#FFFFFF"
                        strokeWidth={2.2}
                      />
                    }
                    onPress={handlePlay}
                  />

                  <Pressable
                    testID="game-preview-details-btn"
                    accessibilityRole="button"
                    accessibilityLabel="Stats and Difficulty"
                    onPress={handleDetails}
                    style={({ pressed }) => [
                      styles.detailsButton,
                      {
                        backgroundColor: t.surfaceAlt,
                        borderColor: t.border,
                        borderBottomColor: t.cardLip,
                        opacity: pressed ? 0.82 : 1,
                        transform: [{ scale: pressed && !reduced ? 0.985 : 1 }],
                      },
                    ]}>
                    <Text
                      style={[
                        styles.detailsButtonLabel,
                        { color: t.ink, fontFamily: BrioFonts.semibold },
                      ]}>
                      Stats & Difficulty
                    </Text>
                    <ChevronRight
                      size={15}
                      color={t.inkSecondary}
                      strokeWidth={2.4}
                    />
                  </Pressable>

                  <Text
                    style={[
                      styles.microCaption,
                      { color: t.inkMuted, fontFamily: BrioFonts.sans },
                    ]}>
                    Tap outside to return to Worlds
                  </Text>
                </View>
              </View>
            </ScrollView>
          </Animated.View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  centerHost: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 22,
  },
  modalCard: {
    borderRadius: 26,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
  },
  topAccentBar: {
    height: 3,
    width: '100%',
  },
  cardScrollContent: {
    flexGrow: 0,
  },
  stageContainer: {
    height: 196,
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
    borderBottomWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageArtwork: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  stageCanvas: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 18,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  liveBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  liveDotWrap: {
    width: 10,
    height: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveDotHalo: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  liveDotCore: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  liveBadgeText: {
    fontSize: 10,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: 0.9,
  },
  closeOrb: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 18,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
    marginBottom: 10,
  },
  realmPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '72%',
  },
  realmDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  realmPillText: {
    fontSize: 11.5,
    fontWeight: SEMIBOLD_WEIGHT,
    letterSpacing: 0.1,
  },
  verbChip: {
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  verbChipText: {
    fontSize: 10.5,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  ratingChip: {
    paddingHorizontal: 8,
    paddingVertical: 4.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  ratingChipText: {
    fontSize: 10.5,
    fontWeight: DISPLAY_WEIGHT,
    fontVariant: ['tabular-nums'],
  },
  title: {
    fontSize: 23,
    lineHeight: 28,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: -0.4,
    marginBottom: 6,
  },
  overview: {
    fontSize: 14,
    lineHeight: 20.5,
    marginBottom: 14,
  },
  metaStrip: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  metaPill: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
    justifyContent: 'center',
  },
  metaPillMastery: {
    flex: 1.05,
  },
  metaPillSessions: {
    flex: 0.9,
  },
  metaPillFocus: {
    flex: 1.25,
  },
  metaCaption: {
    fontSize: 9.5,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: 0.7,
  },
  metaValue: {
    fontSize: 12,
    fontWeight: SEMIBOLD_WEIGHT,
    letterSpacing: -0.1,
  },
  metaValueFocus: {
    fontSize: 11.5,
    lineHeight: 14.5,
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2.5,
  },
  footer: {
    gap: 10,
  },
  detailsButton: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: 15,
    borderWidth: 1,
    borderBottomWidth: 2.5,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  detailsButtonLabel: {
    fontSize: 13.5,
    fontWeight: SEMIBOLD_WEIGHT,
    letterSpacing: -0.05,
  },
  microCaption: {
    fontSize: 11,
    textAlign: 'center',
    marginTop: 1,
  },
});
