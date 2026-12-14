/**
 * About & privacy — the in-app privacy statement App Review expects, plus the
 * version support needs. Every claim here is enforced elsewhere: the offline
 * gate (`scripts/validate-offline.mjs`) bans network APIs in production source.
 */
import Constants from "expo-constants";
import {
  ArrowLeft,
  EyeOff,
  HardDrive,
  Info,
  Lock,
  ShieldCheck,
} from "lucide-react-native";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { BRIO_ART } from "@/brio/artwork";
import {
  BrioScreen,
  FloatingBob,
  TactileCard,
} from "@/brio/components";
import { BrioFonts, hexAlpha, useBrioTheme } from "@/brio/theme";
import { MIN_TOUCH_TARGET } from "@/components/a11y";
import { DEVICE_BACKUP_NOTE } from "@/components/shell/privacy";
import { useSafeBack } from "@/components/ui";

const SECTIONS = [
  {
    key: "local",
    title: "Your data stays here",
    body: `Your training history is stored on this device. There is no account, and the app sends nothing over the internet. ${DEVICE_BACKUP_NOTE}`,
    tone: "mint" as const,
  },
  {
    key: "tracking",
    title: "No tracking",
    body: "No analytics, advertising or crash reporting. Nothing is sold or shared.",
    tone: "sky" as const,
  },
  {
    key: "control",
    title: "You're in control",
    body: "Export or permanently delete everything from Backups & data in Profile.",
    tone: "amber" as const,
  },
  {
    key: "medical",
    title: "Not medical advice",
    body: "These games are for fun and practice. They don't diagnose, treat or prevent any condition.",
    tone: "violet" as const,
  },
] as const;

export default function AboutScreen() {
  const t = useBrioTheme();
  const goBack = useSafeBack("/profile");
  const version = Constants.expoConfig?.version ?? "Unknown";

  const sectionAccent = (tone: (typeof SECTIONS)[number]["tone"]) => {
    switch (tone) {
      case "mint":
        return { bg: t.mintSoft, border: hexAlpha(t.mint, 0.32), ink: t.mintText };
      case "sky":
        return { bg: t.skySoft, border: hexAlpha(t.sky, 0.32), ink: t.skyText };
      case "amber":
        return { bg: t.amberSoft, border: hexAlpha(t.amber, 0.32), ink: t.amberText };
      case "violet":
        return { bg: t.violetSoft, border: hexAlpha(t.violet, 0.32), ink: t.violetText };
    }
  };

  const renderIcon = (key: (typeof SECTIONS)[number]["key"], color: string) => {
    switch (key) {
      case "local":
        return <Lock size={17} color={color} strokeWidth={2.2} />;
      case "tracking":
        return <EyeOff size={17} color={color} strokeWidth={2.2} />;
      case "control":
        return <HardDrive size={17} color={color} strokeWidth={2.2} />;
      case "medical":
        return <Info size={17} color={color} strokeWidth={2.2} />;
    }
  };

  return (
    <BrioScreen scene="observatory">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        <View style={styles.column}>
          <View style={styles.topNav}>
            <Pressable
              testID="about-back"
              accessibilityRole="button"
              accessibilityLabel="Back to Profile"
              onPress={goBack}
              style={({ pressed }) => [
                styles.backPill,
                {
                  backgroundColor: pressed ? t.surfaceAlt : t.cardGlassStrong,
                  borderColor: t.border,
                  borderBottomColor: t.cardLip,
                },
              ]}>
              <ArrowLeft size={16} color={t.ink} strokeWidth={2.4} />
              <Text
                style={[
                  styles.backLabel,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                Profile
              </Text>
            </Pressable>
          </View>

          {/* Sculpted Brain Training Brand Medallion Hero */}
          <TactileCard
            padding={22}
            radius={26}
            backgroundColor={t.cardGlassStrong}
            style={styles.heroCard}>
            <View style={styles.medallionStage}>
              <View
                style={[
                  styles.medallionGlow,
                  {
                    backgroundColor: hexAlpha(t.primary, t.dark ? 0.24 : 0.14),
                  },
                ]}
              />
              <FloatingBob amplitude={2.5} duration={3600}>
                <View
                  style={[
                    styles.medallionFrame,
                    {
                      backgroundColor: t.surface,
                      borderColor: hexAlpha(t.amber, t.dark ? 0.56 : 0.44),
                    },
                  ]}>
                  <Image
                    source={BRIO_ART.appIcon}
                    style={styles.medallionImg}
                    resizeMode="cover"
                    accessibilityIgnoresInvertColors
                  />
                </View>
              </FloatingBob>
            </View>

            <Text
              style={[
                styles.brandName,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              Brain Training
            </Text>

            <Text
              testID="about-title"
              accessibilityRole="header"
              style={[
                styles.screenSubtitle,
                { color: t.inkSecondary, fontFamily: BrioFonts.sans },
              ]}>
              About & privacy
            </Text>

            <View
              style={[
                styles.offlineBadge,
                {
                  backgroundColor: t.mintSoft,
                  borderColor: hexAlpha(t.mint, t.dark ? 0.42 : 0.28),
                },
              ]}>
              <ShieldCheck size={14} color={t.mintText} strokeWidth={2.3} />
              <Text
                style={[
                  styles.offlineBadgeText,
                  { color: t.mintText, fontFamily: BrioFonts.display },
                ]}>
                Offline-first · On-device only
              </Text>
            </View>
          </TactileCard>

          {SECTIONS.map((section) => {
            const tone = sectionAccent(section.tone);
            return (
              <TactileCard
                key={section.title}
                padding={18}
                radius={20}
                style={styles.card}>
                <View style={styles.sectionHeader}>
                  <View
                    style={[
                      styles.iconTile,
                      {
                        backgroundColor: tone.bg,
                        borderColor: tone.border,
                      },
                    ]}>
                    {renderIcon(section.key, tone.ink)}
                  </View>
                  <Text
                    accessibilityRole="header"
                    style={[
                      styles.sectionTitle,
                      { color: t.ink, fontFamily: BrioFonts.display },
                    ]}>
                    {section.title}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.sectionBody,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  {section.body}
                </Text>
              </TactileCard>
            );
          })}

          <View style={styles.versionWrap}>
            <View
              style={[
                styles.versionPill,
                {
                  backgroundColor: t.cardGlass,
                  borderColor: t.border,
                },
              ]}>
              <Text
                testID="about-version"
                style={[
                  styles.versionText,
                  { color: t.inkMuted, fontFamily: BrioFonts.mono },
                ]}>
                Brain Training · Version {version}
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </BrioScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 64,
  },
  column: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    gap: 14,
  },
  topNav: {
    flexDirection: "row",
    alignItems: "center",
  },
  backPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderBottomWidth: 2.5,
  },
  backLabel: {
    fontSize: 14,
    fontWeight: "700",
  },
  heroCard: {
    alignItems: "center",
    gap: 8,
  },
  medallionStage: {
    width: 104,
    height: 104,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
    position: "relative",
  },
  medallionGlow: {
    position: "absolute",
    width: 98,
    height: 98,
    borderRadius: 49,
  },
  medallionFrame: {
    width: 84,
    height: 84,
    borderRadius: 24,
    borderWidth: 2,
    overflow: "hidden",
  },
  medallionImg: {
    width: "100%",
    height: "100%",
  },
  brandName: {
    fontSize: 28,
    lineHeight: 33,
    fontWeight: "800",
    letterSpacing: -0.6,
    textAlign: "center",
  },
  screenSubtitle: {
    fontSize: 15,
    fontWeight: "600",
    textAlign: "center",
  },
  offlineBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 4,
  },
  offlineBadgeText: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.15,
  },
  card: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  iconTile: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  sectionBody: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "500",
  },
  versionWrap: {
    alignItems: "center",
    paddingTop: 6,
  },
  versionPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  versionText: {
    fontSize: 12,
    fontWeight: "600",
  },
});
