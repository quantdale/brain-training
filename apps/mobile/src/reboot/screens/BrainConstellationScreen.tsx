import { useRouter } from 'expo-router';
import { Award, Flame, Play, Sparkles, Star, Trophy } from 'lucide-react-native';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import { useSparkFX } from '../fx';
import { BouncyButton, ClaySurface } from '../primitives';
import { getDomainPalette, useWonderTheme } from '../theme';

interface StarNode {
  id: string;
  label: string;
  category: string;
  x: number; // percentage 0..100
  y: number; // percentage 0..100
  mastery: number;
  recommendedGameId: string;
  recommendedGameName: string;
  insight: string;
}

const CONSTELLATION_NODES: StarNode[] = [
  {
    id: 'memory',
    label: 'Memory',
    category: 'Memory',
    x: 20,
    y: 26,
    mastery: 84,
    recommendedGameId: 'memory-grid-recall',
    recommendedGameName: 'Grid Recall',
    insight: 'Strong visual chunking — ready for 4×4 recall grids.',
  },
  {
    id: 'logic',
    label: 'Logic',
    category: 'Logic & Problem Solving',
    x: 52,
    y: 18,
    mastery: 76,
    recommendedGameId: 'logic-code-cracker',
    recommendedGameName: 'Code Cracker',
    insight: 'Constraint deduction is climbing steadily this week.',
  },
  {
    id: 'speed',
    label: 'Speed',
    category: 'Speed',
    x: 82,
    y: 30,
    mastery: 91,
    recommendedGameId: 'speed-tap-rush',
    recommendedGameName: 'Tap Rush',
    insight: 'Fastest domain! Lightning sub-300ms response peaks.',
  },
  {
    id: 'attention',
    label: 'Attention',
    category: 'Attention',
    x: 34,
    y: 56,
    mastery: 79,
    recommendedGameId: 'attention-odd-one-out',
    recommendedGameName: 'Odd One Out',
    insight: 'Sharp selective scanning under time pressure.',
  },
  {
    id: 'spatial',
    label: 'Spatial',
    category: 'Spatial',
    x: 68,
    y: 58,
    mastery: 73,
    recommendedGameId: 'spatial-mental-rotation',
    recommendedGameName: 'Mental Rotation',
    insight: 'Great 90° transforms — try mirror-flip drills next.',
  },
  {
    id: 'math',
    label: 'Math',
    category: 'Math',
    x: 22,
    y: 82,
    mastery: 68,
    recommendedGameId: 'math-fast-math',
    recommendedGameName: 'Fast Math',
    insight: 'High-upside star! Two quick runs will level this up.',
  },
  {
    id: 'flexibility',
    label: 'Flex',
    category: 'Flexibility',
    x: 54,
    y: 84,
    mastery: 81,
    recommendedGameId: 'flexibility-color-stroop',
    recommendedGameName: 'Color Stroop',
    insight: 'Smooth rule-switching with low switch cost.',
  },
  {
    id: 'language',
    label: 'Language',
    category: 'Language',
    x: 84,
    y: 80,
    mastery: 77,
    recommendedGameId: 'language-word-chain',
    recommendedGameName: 'Word Chain',
    insight: 'Quick verbal association and context fit.',
  },
];

const CONSTELLATION_EDGES: [number, number][] = [
  [0, 1],
  [1, 2],
  [0, 3],
  [1, 3],
  [1, 4],
  [2, 4],
  [3, 5],
  [3, 6],
  [4, 6],
  [4, 7],
  [5, 6],
  [6, 7],
];

const ENAMEL_BADGES = [
  { id: 'b1', name: '7-Day Flame', emoji: '🔥', color: '#FF6B4A', unlocked: true },
  { id: 'b2', name: 'Reflex Ace', emoji: '⚡', color: '#FFB703', unlocked: true },
  { id: 'b3', name: 'Star Mapper', emoji: '🌟', color: '#A855F7', unlocked: true },
  { id: 'b4', name: 'Bibo Bestie', emoji: '💛', color: '#EC4899', unlocked: true },
  { id: 'b5', name: 'Logic Wizard', emoji: '🧩', color: '#38BDF8', unlocked: false },
  { id: 'b6', name: 'Grandmaster', emoji: '👑', color: '#22C55E', unlocked: false },
];

export function BrainConstellationScreen({ sparkXp }: { sparkXp: number }) {
  const router = useRouter();
  const { theme } = useWonderTheme();
  const { playSound, celebrate } = useSparkFX();

  const [selectedId, setSelectedId] = useState<string>('memory');
  const activeNode =
    CONSTELLATION_NODES.find((n) => n.id === selectedId) ??
    CONSTELLATION_NODES[0];
  const activePalette = getDomainPalette(activeNode.category);

  const level = Math.floor(sparkXp / 200) + 1;
  const levelProgress = ((sparkXp % 200) / 200) * 100;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
    >
      {/* Level & Streak Hero */}
      <ClaySurface radius={26} padding={18}>
        <View style={styles.topStatsRow}>
          <View style={styles.levelBlock}>
            <View style={styles.levelBadge}>
              <Star size={14} color="#FFB703" fill="#FFB703" />
              <Text style={styles.levelBadgeText}>LEVEL {level}</Text>
            </View>
            <Text style={[styles.rankTitle, { color: theme.text }]}>
              Spark Explorer
            </Text>
          </View>

          <View
            style={[
              styles.streakCard,
              {
                backgroundColor: theme.surfaceMuted,
                borderColor: theme.bevelBorder,
              },
            ]}
          >
            <Flame size={20} color="#FF6B4A" fill="#FF6B4A" />
            <View>
              <Text style={[styles.streakNum, { color: theme.text }]}>
                7 Days
              </Text>
              <Text style={[styles.streakSub, { color: theme.textSecondary }]}>
                Best: 14
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.xpBarWrap}>
          <View style={styles.xpLabelRow}>
            <Text style={[styles.xpLabel, { color: theme.textSecondary }]}>
              Daily Spark XP
            </Text>
            <Text style={[styles.xpValue, { color: theme.primary }]}>
              {sparkXp} XP · {Math.round(levelProgress)}% to Lv.{level + 1}
            </Text>
          </View>
          <View
            style={[
              styles.xpTrack,
              { backgroundColor: theme.surfaceMuted },
            ]}
          >
            <View
              style={[
                styles.xpFill,
                {
                  width: `${Math.max(8, levelProgress)}%`,
                  backgroundColor: theme.primary,
                },
              ]}
            />
          </View>
        </View>
      </ClaySurface>

      {/* Interactive Glowing Neural Constellation */}
      <ClaySurface
        radius={28}
        padding={14}
        accentColor={theme.constellationBg}
        edgeColor={theme.bevelShadow}
      >
        <View style={styles.skyHeader}>
          <View style={styles.skyTitleRow}>
            <Sparkles size={16} color={theme.starGlow} />
            <Text style={styles.skyTitle}>Brain Constellation</Text>
          </View>
          <Text style={styles.skyHint}>Tap any glowing star</Text>
        </View>

        <View style={styles.constellationCanvas}>
          <Svg
            width="100%"
            height="100%"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={StyleSheet.absoluteFill}
          >
            {CONSTELLATION_EDGES.map(([aIdx, bIdx], idx) => {
              const a = CONSTELLATION_NODES[aIdx];
              const b = CONSTELLATION_NODES[bIdx];
              const isLit = a.id === selectedId || b.id === selectedId;
              return (
                <Line
                  key={idx}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={isLit ? theme.starGlow : theme.constellationLine}
                  strokeWidth={isLit ? 1.1 : 0.6}
                />
              );
            })}
            {/* Tiny ambient background stars */}
            <Circle cx={10} cy={12} r={0.7} fill="rgba(255,255,255,0.45)" />
            <Circle cx={90} cy={14} r={0.8} fill="rgba(255,255,255,0.4)" />
            <Circle cx={46} cy={44} r={0.6} fill="rgba(255,255,255,0.35)" />
            <Circle cx={92} cy={54} r={0.7} fill="rgba(255,255,255,0.4)" />
            <Circle cx={12} cy={58} r={0.6} fill="rgba(255,255,255,0.35)" />
          </Svg>

          {CONSTELLATION_NODES.map((node) => {
            const palette = getDomainPalette(node.category);
            const isSelected = node.id === selectedId;
            return (
              <Pressable
                key={node.id}
                onPress={() => {
                  playSound('chime');
                  setSelectedId(node.id);
                }}
                style={[
                  styles.starNodeWrap,
                  {
                    left: `${node.x}%`,
                    top: `${node.y}%`,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel={`${node.label} star, ${node.mastery} percent mastery`}
              >
                <View
                  style={[
                    styles.starOrb,
                    {
                      backgroundColor: palette.solid,
                      borderColor: isSelected ? '#FFFFFF' : palette.bg,
                      transform: [{ scale: isSelected ? 1.2 : 1 }],
                    },
                  ]}
                >
                  <Text style={styles.starPct}>{node.mastery}</Text>
                </View>
                <Text
                  style={[
                    styles.starLabel,
                    isSelected ? styles.starLabelActive : null,
                  ]}
                >
                  {node.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Selected Star Inspector */}
        <View style={styles.starInspector}>
          <View style={styles.inspectorRow}>
            <View
              style={[
                styles.inspectorDot,
                { backgroundColor: activePalette.solid },
              ]}
            />
            <View style={styles.inspectorCopy}>
              <Text style={styles.inspectorTitle}>
                {activeNode.label} Star · {activeNode.mastery}% Mastery
              </Text>
              <Text style={styles.inspectorInsight}>{activeNode.insight}</Text>
            </View>
          </View>
          <BouncyButton
            label={`Boost with ${activeNode.recommendedGameName}`}
            icon={<Play size={15} color="#FFFFFF" fill="#FFFFFF" />}
            color={activePalette.solid}
            edgeColor={activePalette.edge}
            compact
            onPress={() => router.push(`/game/${activeNode.recommendedGameId}`)}
          />
        </View>
      </ClaySurface>

      {/* Domain Mastery Meters */}
      <ClaySurface radius={26} padding={18}>
        <View style={styles.cardHeader}>
          <Trophy size={18} color={theme.tertiary} />
          <Text style={[styles.cardTitle, { color: theme.text }]}>
            Cognitive Domain Mastery
          </Text>
        </View>
        <View style={styles.meterList}>
          {CONSTELLATION_NODES.map((node) => {
            const palette = getDomainPalette(node.category);
            return (
              <View key={node.id} style={styles.meterRow}>
                <View style={styles.meterHeader}>
                  <Text style={[styles.meterLabel, { color: theme.text }]}>
                    {node.label}
                  </Text>
                  <Text
                    style={[styles.meterPct, { color: palette.solid }]}
                  >
                    {node.mastery}%
                  </Text>
                </View>
                <View
                  style={[
                    styles.meterTrack,
                    { backgroundColor: theme.surfaceMuted },
                  ]}
                >
                  <View
                    style={[
                      styles.meterFill,
                      {
                        width: `${node.mastery}%`,
                        backgroundColor: palette.solid,
                      },
                    ]}
                  />
                </View>
              </View>
            );
          })}
        </View>
      </ClaySurface>

      {/* Collectible Enamel Badges */}
      <ClaySurface radius={26} padding={18}>
        <View style={styles.cardHeader}>
          <Award size={18} color={theme.primary} />
          <Text style={[styles.cardTitle, { color: theme.text }]}>
            Collectible Enamel Badges
          </Text>
        </View>
        <View style={styles.badgeGrid}>
          {ENAMEL_BADGES.map((badge) => (
            <Pressable
              key={badge.id}
              onPress={() => {
                if (badge.unlocked) {
                  celebrate(badge.name, 'Unlocked Enamel Pin!');
                } else {
                  playSound('pop');
                }
              }}
              style={[
                styles.enamelCard,
                {
                  backgroundColor: theme.surfaceElevated,
                  borderColor: badge.unlocked ? badge.color : theme.bevelBorder,
                  opacity: badge.unlocked ? 1 : 0.55,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`${badge.name} badge`}
            >
              <View
                style={[
                  styles.enamelPin,
                  { backgroundColor: badge.color },
                ]}
              >
                <Text style={styles.enamelEmoji}>{badge.emoji}</Text>
              </View>
              <Text
                style={[styles.enamelName, { color: theme.text }]}
                numberOfLines={1}
              >
                {badge.name}
              </Text>
              <Text
                style={[styles.enamelStatus, { color: theme.textSecondary }]}
              >
                {badge.unlocked ? 'Unlocked' : 'Locked'}
              </Text>
            </Pressable>
          ))}
        </View>
      </ClaySurface>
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
  topStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  levelBlock: {
    gap: 4,
  },
  levelBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#2B1E34',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  levelBadgeText: {
    color: '#FFE082',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  rankTitle: {
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  streakCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 2,
  },
  streakNum: {
    fontSize: 15,
    fontWeight: '900',
  },
  streakSub: {
    fontSize: 11,
    fontWeight: '700',
  },
  xpBarWrap: {
    gap: 6,
  },
  xpLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  xpLabel: {
    fontSize: 12,
    fontWeight: '800',
  },
  xpValue: {
    fontSize: 12,
    fontWeight: '900',
  },
  xpTrack: {
    height: 12,
    borderRadius: 999,
    overflow: 'hidden',
  },
  xpFill: {
    height: '100%',
    borderRadius: 999,
  },
  skyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  skyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  skyTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '900',
  },
  skyHint: {
    color: '#C7C1E8',
    fontSize: 11,
    fontWeight: '700',
  },
  constellationCanvas: {
    height: 250,
    width: '100%',
    position: 'relative',
    marginBottom: 12,
  },
  starNodeWrap: {
    position: 'absolute',
    alignItems: 'center',
    width: 64,
    marginLeft: -32,
    marginTop: -22,
  },
  starOrb: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#FFFFFF',
    shadowOpacity: 0.45,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  starPct: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '900',
  },
  starLabel: {
    color: '#D5D0F0',
    fontSize: 11,
    fontWeight: '800',
    marginTop: 3,
  },
  starLabelActive: {
    color: '#FFFFFF',
    fontWeight: '900',
  },
  starInspector: {
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderRadius: 20,
    padding: 14,
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  inspectorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  inspectorDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginTop: 4,
  },
  inspectorCopy: {
    flex: 1,
    gap: 3,
  },
  inspectorTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
  },
  inspectorInsight: {
    color: '#DDD8F8',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '900',
  },
  meterList: {
    gap: 10,
  },
  meterRow: {
    gap: 4,
  },
  meterHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  meterLabel: {
    fontSize: 13,
    fontWeight: '800',
  },
  meterPct: {
    fontSize: 13,
    fontWeight: '900',
  },
  meterTrack: {
    height: 10,
    borderRadius: 999,
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
    borderRadius: 999,
  },
  badgeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  enamelCard: {
    width: '31%',
    flexGrow: 1,
    borderRadius: 20,
    borderWidth: 2,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 6,
  },
  enamelPin: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  enamelEmoji: {
    fontSize: 20,
  },
  enamelName: {
    fontSize: 12,
    fontWeight: '900',
    textAlign: 'center',
  },
  enamelStatus: {
    fontSize: 10,
    fontWeight: '700',
  },
});
