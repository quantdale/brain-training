/**
 * RuleBanner — the active classification rule shown above the target card.
 *
 * The rule is the game's core affordance: the player classifies under this
 * rule until it switches. The banner is color-coded by rule (color → accent,
 * shape → a neutral chip) and carries a stable semantic testID.
 *
 * `masked` (campaign 014) renders during DISCOVERY blocks: the rule is
 * deliberately withheld behind a neutral placeholder — inferring it from
 * keep/reject feedback is the trained skill, so no hint may leak pre-pick.
 */
import { StyleSheet, View } from 'react-native';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';
import type { RuleId } from '../types';

export interface RuleBannerProps {
  rule: RuleId;
  /** True in discovery blocks: hide the rule behind a neutral placeholder. */
  masked?: boolean;
}

/** Player-facing rule labels across all 4 WCST dimensions. */
export const RULE_LABELS: Readonly<Record<RuleId, string>> = {
  color: 'Match by COLOR',
  shape: 'Match by SHAPE',
  count: 'Match by COUNT',
  fill: 'Match by FILL',
};

export function RuleBanner({ rule, masked = false }: RuleBannerProps) {
  const theme = useTheme();
  return (
    <View
      style={[styles.banner, { backgroundColor: theme.accentSoft, borderColor: theme.border }]}
      testID={testId(GAME_ID, 'rule-banner')}
      accessibilityLabel={masked ? 'Rule hidden: infer the sorting rule' : `Active rule: match by ${rule}`}>
      {masked ? (
        <ThemedText type="smallBold" themeColor="text" testID={testId(GAME_ID, 'rule-banner-masked')}>
          Infer the sorting rule
        </ThemedText>
      ) : (
        <ThemedText type="smallBold" themeColor="text" testID={testId(GAME_ID, 'rule-banner-text')}>
          {RULE_LABELS[rule]}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    alignSelf: 'stretch',
    borderRadius: Radii.medium,
    borderWidth: 1,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
});
