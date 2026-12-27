import { StyleSheet, Text, View } from 'react-native';

import { ShinyProgressBar } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { Spacing } from '@/theme/tokens';

export interface SessionProgress {
  value: number;
  total: number;
}

export interface SessionHeaderProps {
  onStage?: boolean;
  accentColor?: string;
  children?: React.ReactNode;
  round?: string;
  progress?: SessionProgress;
  score?: string;
  scoreTestID?: string;
  trailing?: React.ReactNode;
}

export function SessionHeader({
  onStage = false,
  accentColor,
  children,
  round,
  progress,
  score,
  scoreTestID,
  trailing,
}: SessionHeaderProps) {
  const t = useBrioTheme();

  const stripBg = onStage ? t.cardGlassStrong : t.cardGlass;
  const barColor = accentColor ?? t.primary;
  const scorePillBg = t.amberSoft;
  const scorePillBorder = hexAlpha(t.amber, t.dark ? 0.44 : 0.36);
  const scorePillLip = hexAlpha(t.amberLip, t.dark ? 0.56 : 0.38);

  return (
    <View
      style={[
        styles.strip,
        {
          backgroundColor: stripBg,
          borderColor: t.border,
          borderBottomColor: t.cardLip,
          boxShadow: t.dark
            ? '0 8px 22px rgba(4, 7, 22, 0.38)'
            : '0 6px 18px rgba(56, 40, 24, 0.08)',
        },
      ]}>
      <View style={styles.info}>
        {children !== undefined ? (
          children
        ) : round !== undefined ? (
          <Text
            numberOfLines={1}
            style={[
              styles.roundText,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {round}
          </Text>
        ) : null}

        {progress !== undefined && progress.total > 0 ? (
          <View
            style={styles.progress}
            testID="session-progress"
            accessibilityRole="progressbar"
            accessibilityLabel={`Round progress, ${progress.value} of ${progress.total}`}
            accessibilityValue={{
              min: 0,
              max: progress.total,
              now: Math.min(progress.value, progress.total),
            }}>
            <ShinyProgressBar
              progress={Math.min(progress.value / progress.total, 1)}
              height={8}
              color={barColor}
              trackColor={t.track}
            />
          </View>
        ) : null}

        {score !== undefined ? (
          <View
            style={[
              styles.scorePill,
              {
                backgroundColor: scorePillBg,
                borderColor: scorePillBorder,
                borderBottomColor: scorePillLip,
              },
            ]}>
            <Text
              numberOfLines={1}
              testID={scoreTestID}
              style={[
                styles.scoreText,
                { color: t.amberText, fontFamily: BrioFonts.monoBold },
              ]}>
              {score}
            </Text>
          </View>
        ) : null}
      </View>

      {trailing !== undefined ? (
        <View style={styles.trailing} testID="session-header-trailing">
          {trailing}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.twoHalf,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 1,
    borderBottomWidth: 2,
  },
  info: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  trailing: {
    flexShrink: 0,
    flexGrow: 0,
  },
  roundText: {
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: -0.1,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  progress: {
    flex: 1,
    minWidth: 68,
    justifyContent: 'center',
  },
  scorePill: {
    borderRadius: 999,
    borderWidth: 1,
    borderBottomWidth: 2,
    paddingHorizontal: 11,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreText: {
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
});
