import { useRouter } from 'expo-router';
import {
  CheckCircle2,
  Flame,
  Heart,
  Play,
  Sparkles,
  Zap,
} from 'lucide-react-native';
import React, { useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { registry } from '@/registry/registry.generated';

import { REBOOT_ASSETS } from '../assets';
import { useSparkFX } from '../fx';
import { BouncyButton, ClaySurface, DomainOrbRing } from '../primitives';
import { QuickSparkMiniGame } from '../QuickSparkMiniGame';
import { getDomainPalette, useWonderTheme } from '../theme';

const BIBO_LINES = [
  'Boop! Your neurons are sparkling bright today!',
  'Ready for a 2-minute Memory sprint? Let’s bounce!',
  'Fun fact: switching tasks builds flexible pathways!',
  'High-five! Every tap lights up a new star in your sky!',
  'Psst — try the 20-second Color Reflex below for bonus XP!',
  'You’re on fire! Let’s tackle Quest Node #2 next!',
];

interface QuestNode {
  step: number;
  title: string;
  subtitle: string;
  gameId: string;
  domain: string;
  xp: number;
}

const DAILY_QUEST_NODES: QuestNode[] = [
  {
    step: 1,
    title: 'Memory Constellation',
    subtitle: 'Warm up recall paths',
    gameId: 'memory',
    domain: 'Memory',
    xp: 40,
  },
  {
    step: 2,
    title: 'Code Cracker Vault',
    subtitle: 'Deduce the hidden pattern',
    gameId: 'logic-code-cracker',
    domain: 'Logic & Problem Solving',
    xp: 55,
  },
  {
    step: 3,
    title: 'Tap Rush Finale',
    subtitle: 'Lightning reflex sprint',
    gameId: 'speed-tap-rush',
    domain: 'Speed',
    xp: 65,
  },
];

const DOMAIN_RINGS = [
  { label: 'Memory', category: 'Memory', percent: 84 },
  { label: 'Logic', category: 'Logic & Problem Solving', percent: 76 },
  { label: 'Speed', category: 'Speed', percent: 91 },
  { label: 'Attention', category: 'Attention', percent: 79 },
  { label: 'Math', category: 'Math', percent: 68 },
  { label: 'Spatial', category: 'Spatial', percent: 73 },
];

export function WonderlandHome({
  onOpenArcade,
  onOpenArcadeDomain,
  sparkXp,
  onEarnXp,
}: {
  onOpenArcade: () => void;
  onOpenArcadeDomain: (domain: string) => void;
  sparkXp: number;
  onEarnXp: (amount: number) => void;
}) {
  const router = useRouter();
  const { theme } = useWonderTheme();
  const { playSound, celebrate } = useSparkFX();

  const [biboParty, setBiboParty] = useState(false);
  const [biboLineIdx, setBiboLineIdx] = useState(0);
  const [petCount, setPetCount] = useState(0);
  const [completedQuests, setCompletedQuests] = useState<number[]>([1]);

  const biboBounce = useRef(new Animated.Value(1)).current;

  const validGameIds = useMemo(
    () => new Set(registry.map((g) => g.id)),
    [],
  );

  const launchGame = (gameId: string, questStep?: number) => {
    const targetId = validGameIds.has(gameId)
      ? gameId
      : (registry[0]?.id ?? 'memory');
    if (questStep && !completedQuests.includes(questStep)) {
      setCompletedQuests((prev) => [...prev, questStep]);
      onEarnXp(45);
    }
    router.push(`/game/${targetId}`);
  };

  const handlePetBibo = () => {
    playSound('giggle');
    const nextPets = petCount + 1;
    setPetCount(nextPets);
    setBiboParty(true);
    setBiboLineIdx((i) => (i + 1) % BIBO_LINES.length);

    Animated.sequence([
      Animated.spring(biboBounce, {
        toValue: 1.12,
        friction: 4,
        tension: 220,
        useNativeDriver: true,
      }),
      Animated.spring(biboBounce, {
        toValue: 1,
        friction: 5,
        tension: 160,
        useNativeDriver: true,
      }),
    ]).start();

    if (nextPets % 5 === 0) {
      onEarnXp(25);
      celebrate('Bibo Party Time!', '+25 Friendship Spark XP');
    }

    setTimeout(() => {
      setBiboParty(false);
    }, 1600);
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
    >
      {/* Cinematic Hero Card */}
      <ClaySurface radius={30} padding={0} style={styles.heroCard}>
        <View style={styles.heroImageWrap}>
          <Image
            source={REBOOT_ASSETS.heroWonderland}
            style={styles.heroImage}
            resizeMode="cover"
          />
          <View style={styles.heroScrim} />
          <View style={styles.heroTopRow}>
            <View style={styles.heroBadge}>
              <Sparkles size={13} color="#FFB703" />
              <Text style={styles.heroBadgeText}>WONDERLAND ARCADE</Text>
            </View>
            <View style={styles.streakPill}>
              <Flame size={14} color="#FF6B4A" />
              <Text style={styles.streakPillText}>7d Streak · {sparkXp} XP</Text>
            </View>
          </View>
          <View style={styles.heroBottomCopy}>
            <Text style={styles.heroTitle}>SparkMind Wonderland</Text>
            <Text style={styles.heroSubtitle}>
              Playful 3-minute brain adventures across {registry.length} tactile games
            </Text>
          </View>
        </View>

        <View style={styles.heroActions}>
          <BouncyButton
            label="Play Daily Quest"
            subtitle="3 quick games · +160 XP"
            icon={<Play size={18} color="#FFFFFF" fill="#FFFFFF" />}
            onPress={() => launchGame('memory', 1)}
            style={styles.heroPrimaryBtn}
          />
          <BouncyButton
            label="Worlds"
            color={theme.secondary}
            edgeColor={theme.secondaryEdge}
            onPress={onOpenArcade}
            compact
            style={styles.heroSecondaryBtn}
          />
        </View>
      </ClaySurface>

      {/* Pettable Bouncing Mascot Bibo */}
      <ClaySurface radius={26} padding={16}>
        <View style={styles.biboRow}>
          <Pressable
            onPress={handlePetBibo}
            accessibilityRole="button"
            accessibilityLabel="Pet Bibo the mascot"
          >
            <Animated.View
              style={[
                styles.biboAvatarFrame,
                {
                  borderColor: biboParty ? theme.tertiary : theme.bevelBorder,
                  transform: [{ scale: biboBounce }],
                },
              ]}
            >
              <Image
                source={
                  biboParty
                    ? REBOOT_ASSETS.mascotBiboParty
                    : REBOOT_ASSETS.mascotBibo
                }
                style={styles.biboAvatar}
                resizeMode="cover"
              />
            </Animated.View>
          </Pressable>

          <View style={styles.biboCopy}>
            <View style={styles.biboHeader}>
              <Text style={[styles.biboName, { color: theme.text }]}>
                Bibo · Brain Coach
              </Text>
              <Pressable
                onPress={handlePetBibo}
                style={[
                  styles.petPill,
                  { backgroundColor: theme.surfaceMuted },
                ]}
              >
                <Heart
                  size={12}
                  color={theme.primary}
                  fill={biboParty ? theme.primary : 'none'}
                />
                <Text style={[styles.petPillText, { color: theme.text }]}>
                  Pet {petCount > 0 ? `(${petCount})` : 'Me!'}
                </Text>
              </Pressable>
            </View>
            <Text
              style={[styles.biboSpeech, { color: theme.textSecondary }]}
            >
              “{BIBO_LINES[biboLineIdx]}”
            </Text>
          </View>
        </View>
      </ClaySurface>

      {/* Interactive Daily Brain Quest Trail */}
      <ClaySurface radius={26} padding={18}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleRow}>
            <Zap size={18} color={theme.primary} />
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              Daily Brain Quest Trail
            </Text>
          </View>
          <Text style={[styles.sectionMeta, { color: theme.textSecondary }]}>
            {completedQuests.length}/{DAILY_QUEST_NODES.length} lit
          </Text>
        </View>

        <View style={styles.questList}>
          {DAILY_QUEST_NODES.map((node, idx) => {
            const palette = getDomainPalette(node.domain);
            const isDone = completedQuests.includes(node.step);
            return (
              <View key={node.step}>
                <Pressable
                  onPress={() => {
                    playSound('chime');
                    launchGame(node.gameId, node.step);
                  }}
                  style={({ pressed }) => [
                    styles.questNodeCard,
                    {
                      backgroundColor: theme.surfaceElevated,
                      borderColor: isDone ? palette.solid : theme.bevelBorder,
                      borderBottomColor: isDone
                        ? palette.edge
                        : theme.bevelShadow,
                      transform: [{ translateY: pressed ? 2 : 0 }],
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Quest ${node.step}: ${node.title}`}
                >
                  <View
                    style={[
                      styles.questBadge,
                      {
                        backgroundColor: palette.solid,
                        borderColor: palette.edge,
                      },
                    ]}
                  >
                    {isDone ? (
                      <CheckCircle2 size={18} color="#FFFFFF" />
                    ) : (
                      <Text style={styles.questStepNum}>{node.step}</Text>
                    )}
                  </View>

                  <View style={styles.questInfo}>
                    <Text style={[styles.questTitle, { color: theme.text }]}>
                      {node.title}
                    </Text>
                    <Text
                      style={[
                        styles.questSubtitle,
                        { color: theme.textSecondary },
                      ]}
                    >
                      {node.subtitle} · +{node.xp} XP
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.questGoPill,
                      { backgroundColor: palette.bg },
                    ]}
                  >
                    <Play size={13} color={palette.text} fill={palette.text} />
                    <Text
                      style={[styles.questGoText, { color: palette.text }]}
                    >
                      Go
                    </Text>
                  </View>
                </Pressable>

                {idx < DAILY_QUEST_NODES.length - 1 ? (
                  <View style={styles.trailConnectorWrap}>
                    <View
                      style={[
                        styles.trailDot,
                        { backgroundColor: theme.bevelShadow },
                      ]}
                    />
                    <View
                      style={[
                        styles.trailDot,
                        { backgroundColor: theme.bevelShadow },
                      ]}
                    />
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      </ClaySurface>

      {/* Domain Energy Rings */}
      <ClaySurface radius={26} padding={18}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Domain Energy Rings
          </Text>
          <Text style={[styles.sectionMeta, { color: theme.textSecondary }]}>
            Tap any orb
          </Text>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.orbRow}
        >
          {DOMAIN_RINGS.map((ring) => {
            const palette = getDomainPalette(ring.category);
            return (
              <DomainOrbRing
                key={ring.label}
                label={ring.label}
                percent={ring.percent}
                color={palette.solid}
                onPress={() => onOpenArcadeDomain(ring.category)}
              />
            );
          })}
        </ScrollView>
      </ClaySurface>

      {/* Instant Playable Mini-Game */}
      <QuickSparkMiniGame onScoreEarned={onEarnXp} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 120,
    gap: 16,
  },
  heroCard: {
    overflow: 'hidden',
  },
  heroImageWrap: {
    height: 210,
    width: '100%',
    position: 'relative',
    justifyContent: 'space-between',
    padding: 16,
  },
  heroImage: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  heroScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(28, 17, 41, 0.34)',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(28, 17, 41, 0.78)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  heroBadgeText: {
    color: '#FFFDF8',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 253, 248, 0.94)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  streakPillText: {
    color: '#2B1E34',
    fontSize: 11,
    fontWeight: '900',
  },
  heroBottomCopy: {
    gap: 4,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: -0.4,
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 6,
  },
  heroSubtitle: {
    color: '#FFF7E8',
    fontSize: 13,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  heroActions: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 10,
  },
  heroPrimaryBtn: {
    flex: 1,
  },
  heroSecondaryBtn: {
    minWidth: 96,
  },
  biboRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  biboAvatarFrame: {
    width: 78,
    height: 78,
    borderRadius: 24,
    borderWidth: 3,
    overflow: 'hidden',
  },
  biboAvatar: {
    width: '100%',
    height: '100%',
  },
  biboCopy: {
    flex: 1,
    gap: 6,
  },
  biboHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  biboName: {
    fontSize: 15,
    fontWeight: '900',
  },
  petPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  petPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  biboSpeech: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.2,
  },
  sectionMeta: {
    fontSize: 12,
    fontWeight: '800',
  },
  questList: {
    gap: 2,
  },
  questNodeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 4,
    gap: 12,
  },
  questBadge: {
    width: 38,
    height: 38,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  questStepNum: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
  },
  questInfo: {
    flex: 1,
    gap: 2,
  },
  questTitle: {
    fontSize: 15,
    fontWeight: '900',
  },
  questSubtitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  questGoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  questGoText: {
    fontSize: 12,
    fontWeight: '900',
  },
  trailConnectorWrap: {
    marginLeft: 29,
    paddingVertical: 3,
    gap: 4,
  },
  trailDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  orbRow: {
    gap: 10,
    paddingVertical: 4,
  },
});
