import {
  Check,
  Compass,
  Gamepad2,
  Palette,
  Sliders,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react-native';
import React, { useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { REBOOT_ASSETS } from '../assets';
import { useSparkFX } from '../fx';
import { BouncyButton, ClaySurface, SparkChip } from '../primitives';
import {
  WONDER_THEMES,
  WONDER_THEME_ORDER,
  useWonderTheme,
  type WonderThemeId,
} from '../theme';
import { ArcadeWorldsScreen } from './ArcadeWorldsScreen';
import { BrainConstellationScreen } from './BrainConstellationScreen';
import { WonderlandHome } from './WonderlandHome';

type DockTab = 'wonderland' | 'arcade' | 'stars' | 'studio';

const DOCK_ITEMS: {
  id: DockTab;
  label: string;
  Icon: typeof Compass;
}[] = [
  { id: 'wonderland', label: 'Wonderland', Icon: Compass },
  { id: 'arcade', label: 'Arcade', Icon: Gamepad2 },
  { id: 'stars', label: 'Stars', Icon: Star },
  { id: 'studio', label: 'Studio', Icon: Sliders },
];

export function WonderShell() {
  const insets = useSafeAreaInsets();
  const { theme, themeId, setThemeId, cycleTheme } = useWonderTheme();
  const {
    soundEnabled,
    hapticsEnabled,
    toggleSound,
    toggleHaptics,
    playSound,
    celebrate,
  } = useSparkFX();

  const [activeTab, setActiveTab] = useState<DockTab>('wonderland');
  const [arcadeDomain, setArcadeDomain] = useState<string>('All');
  const [sparkXp, setSparkXp] = useState<number>(340);

  const handleEarnXp = (amount: number) => {
    setSparkXp((prev) => prev + amount);
  };

  const openArcadeDomain = (domain: string) => {
    setArcadeDomain(domain);
    setActiveTab('arcade');
  };

  const handleSelectTheme = (id: WonderThemeId) => {
    setThemeId(id);
    playSound('chime');
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.canvas,
          paddingTop: Math.max(insets.top, 10),
        },
      ]}
    >
      <StatusBar
        barStyle={theme.isDark ? 'light-content' : 'dark-content'}
        backgroundColor={theme.canvas}
      />

      {/* Top Floating Bar */}
      <View style={styles.topBar}>
        <Pressable
          onPress={() => {
            playSound('pop');
            setActiveTab('wonderland');
          }}
          style={styles.brandGroup}
          accessibilityRole="button"
          accessibilityLabel="SparkMind Wonderland Home"
        >
          <View
            style={[
              styles.brandOrb,
              {
                backgroundColor: theme.primary,
                borderColor: theme.primaryEdge,
              },
            ]}
          >
            <Sparkles size={16} color="#FFFFFF" />
          </View>
          <View>
            <Text style={[styles.brandName, { color: theme.text }]}>
              SparkMind
            </Text>
            <Text
              style={[styles.brandSub, { color: theme.textSecondary }]}
            >
              {theme.name}
            </Text>
          </View>
        </Pressable>

        <View style={styles.topActions}>
          <Pressable
            onPress={() => {
              playSound('chime');
              cycleTheme();
            }}
            style={[
              styles.themePill,
              {
                backgroundColor: theme.surface,
                borderColor: theme.bevelBorder,
                borderBottomColor: theme.bevelShadow,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Switch Wonderland Theme"
          >
            <Palette size={15} color={theme.primary} />
            <Text style={[styles.themePillText, { color: theme.text }]}>
              World
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              toggleSound();
              if (!soundEnabled) {
                // Play feedback when turning sound on
                setTimeout(() => playSound('pop'), 20);
              }
            }}
            style={[
              styles.soundBtn,
              {
                backgroundColor: theme.surface,
                borderColor: theme.bevelBorder,
                borderBottomColor: theme.bevelShadow,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel={soundEnabled ? 'Mute sound' : 'Unmute sound'}
          >
            {soundEnabled ? (
              <Volume2 size={17} color={theme.secondary} />
            ) : (
              <VolumeX size={17} color={theme.textSecondary} />
            )}
          </Pressable>
        </View>
      </View>

      {/* Main Content Stage */}
      <View style={styles.stage}>
        {activeTab === 'wonderland' ? (
          <WonderlandHome
            sparkXp={sparkXp}
            onEarnXp={handleEarnXp}
            onOpenArcade={() => {
              setArcadeDomain('All');
              setActiveTab('arcade');
            }}
            onOpenArcadeDomain={openArcadeDomain}
          />
        ) : null}

        {activeTab === 'arcade' ? (
          <ArcadeWorldsScreen
            key={arcadeDomain}
            initialDomain={arcadeDomain}
          />
        ) : null}

        {activeTab === 'stars' ? (
          <BrainConstellationScreen sparkXp={sparkXp} />
        ) : null}

        {activeTab === 'studio' ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.studioScroll}
          >
            <View style={styles.studioHeader}>
              <Text style={[styles.studioTitle, { color: theme.text }]}>
                Wonderland Studio
              </Text>
              <Text
                style={[styles.studioSub, { color: theme.textSecondary }]}
              >
                Switch clay worlds, tune sound & haptics, and customize your
                arcade toybox.
              </Text>
            </View>

            {/* 4 Switchable Worlds */}
            <ClaySurface radius={26} padding={16}>
              <View style={styles.studioSectionHead}>
                <Palette size={18} color={theme.primary} />
                <Text
                  style={[styles.studioSectionTitle, { color: theme.text }]}
                >
                  Choose Your Clay World
                </Text>
              </View>
              <View style={styles.themeGrid}>
                {WONDER_THEME_ORDER.map((id) => {
                  const t = WONDER_THEMES[id];
                  const isActive = id === themeId;
                  return (
                    <Pressable
                      key={id}
                      onPress={() => handleSelectTheme(id)}
                      style={[
                        styles.themeCard,
                        {
                          backgroundColor: t.canvas,
                          borderColor: isActive ? t.primary : t.bevelBorder,
                          borderBottomColor: isActive
                            ? t.primaryEdge
                            : t.bevelShadow,
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${t.name} theme`}
                    >
                      <View style={styles.swatchRow}>
                        {t.previewSwatches.map((hex, i) => (
                          <View
                            key={i}
                            style={[
                              styles.swatchDot,
                              { backgroundColor: hex },
                            ]}
                          />
                        ))}
                        {isActive ? (
                          <View
                            style={[
                              styles.checkCircle,
                              { backgroundColor: t.primary },
                            ]}
                          >
                            <Check size={12} color="#FFFFFF" />
                          </View>
                        ) : null}
                      </View>
                      <Text style={[styles.themeName, { color: t.text }]}>
                        {t.name}
                      </Text>
                      <Text
                        style={[
                          styles.themeTagline,
                          { color: t.textSecondary },
                        ]}
                        numberOfLines={2}
                      >
                        {t.tagline}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ClaySurface>

            {/* Sensory Toybox Controls */}
            <ClaySurface radius={26} padding={18}>
              <View style={styles.studioSectionHead}>
                <Sliders size={18} color={theme.secondary} />
                <Text
                  style={[styles.studioSectionTitle, { color: theme.text }]}
                >
                  Sensory Toybox
                </Text>
              </View>
              <View style={styles.toggleRow}>
                <SparkChip
                  label={soundEnabled ? '🔊 Chimes: ON' : '🔇 Chimes: OFF'}
                  active={soundEnabled}
                  color={theme.secondary}
                  onPress={toggleSound}
                />
                <SparkChip
                  label={
                    hapticsEnabled ? '📳 Haptics: ON' : '📴 Haptics: OFF'
                  }
                  active={hapticsEnabled}
                  color={theme.primary}
                  onPress={toggleHaptics}
                />
              </View>

              <View style={styles.partyBox}>
                <Image
                  source={REBOOT_ASSETS.mascotBiboParty}
                  style={styles.partyBibo}
                  resizeMode="cover"
                />
                <View style={styles.partyCopy}>
                  <Text style={[styles.partyTitle, { color: theme.text }]}>
                    Celebration Confetti Cannon
                  </Text>
                  <Text
                    style={[
                      styles.partyDesc,
                      { color: theme.textSecondary },
                    ]}
                  >
                    Test the synthesized fanfare & full-screen clay starburst!
                  </Text>
                </View>
              </View>

              <BouncyButton
                label="Launch Confetti Burst!"
                icon={<Sparkles size={16} color="#FFFFFF" />}
                color={theme.tertiary}
                edgeColor={theme.tertiaryEdge}
                onPress={() =>
                  celebrate('Studio Spark!', `${theme.name} looks amazing!`)
                }
              />
            </ClaySurface>
          </ScrollView>
        ) : null}
      </View>

      {/* Floating Clay Pill Dock */}
      <View
        pointerEvents="box-none"
        style={[
          styles.dockWrapper,
          { paddingBottom: Math.max(insets.bottom, 12) },
        ]}
      >
        <View
          style={[
            styles.dockPill,
            {
              backgroundColor: theme.dockBg,
              borderColor: theme.dockBorder,
              borderBottomColor: theme.bevelShadow,
            },
          ]}
        >
          {DOCK_ITEMS.map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <Pressable
                key={id}
                onPress={() => {
                  playSound('pop');
                  setActiveTab(id);
                }}
                style={[
                  styles.dockItem,
                  isActive
                    ? {
                        backgroundColor: theme.dockActiveBg,
                      }
                    : null,
                ]}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={label}
              >
                <Icon
                  size={18}
                  color={
                    isActive ? theme.dockActiveText : theme.dockInactiveText
                  }
                />
                <Text
                  style={[
                    styles.dockLabel,
                    {
                      color: isActive
                        ? theme.dockActiveText
                        : theme.dockInactiveText,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandOrb: {
    width: 36,
    height: 36,
    borderRadius: 14,
    borderWidth: 2,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandName: {
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  brandSub: {
    fontSize: 11,
    fontWeight: '800',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  themePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 2,
    borderBottomWidth: 4,
  },
  themePillText: {
    fontSize: 12,
    fontWeight: '900',
  },
  soundBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stage: {
    flex: 1,
  },
  dockWrapper: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 0,
    alignItems: 'center',
  },
  dockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    maxWidth: 460,
    padding: 6,
    borderRadius: 999,
    borderWidth: 2,
    borderBottomWidth: 5,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
    gap: 4,
  },
  dockItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 999,
  },
  dockLabel: {
    fontSize: 12,
    fontWeight: '900',
  },
  studioScroll: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 120,
    gap: 16,
  },
  studioHeader: {
    gap: 4,
  },
  studioTitle: {
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  studioSub: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  studioSectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  studioSectionTitle: {
    fontSize: 17,
    fontWeight: '900',
  },
  themeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  themeCard: {
    width: '48%',
    flexGrow: 1,
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 5,
    padding: 12,
    gap: 6,
  },
  swatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  swatchDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: 'rgba(0,0,0,0.12)',
  },
  checkCircle: {
    marginLeft: 'auto',
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeName: {
    fontSize: 15,
    fontWeight: '900',
  },
  themeTagline: {
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 15,
  },
  toggleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 16,
  },
  partyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  partyBibo: {
    width: 62,
    height: 62,
    borderRadius: 18,
  },
  partyCopy: {
    flex: 1,
    gap: 3,
  },
  partyTitle: {
    fontSize: 15,
    fontWeight: '900',
  },
  partyDesc: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
});
