import { StyleSheet, View } from 'react-native';

import { testId } from '@/sdk';
import type { TrialVerdict } from '../types';
import { GAME_ID } from '../types';
import { ThemedText } from '@/components/themed-text';
import { AppIcon } from '@/components/ui/app-icon';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GameButton } from './button';

const VERDICT_COPY: Readonly<
  Record<
    TrialVerdict,
    { label: string; icon: 'check' | 'close' | 'time'; kind: 'success' | 'danger' | 'warning'; spoken: string }
  >
> = {
  hit: { label: 'Go!', icon: 'check' as const, kind: 'success', spoken: 'Correct, tapped in time.' },
  'correct-hold': {
    label: 'Held — nice',
    icon: 'check' as const,
    kind: 'success',
    spoken: 'Correct, held on the stop number.',
  },
  commission: {
    label: 'That was the stop number',
    icon: 'close' as const,
    kind: 'danger',
    spoken: 'Wrong pick, that was the stop number.',
  },
  omission: { label: 'Missed one', icon: 'time' as const, kind: 'warning', spoken: 'Missed, no tap in time.' },
};

export interface StimulusStageProps {
  readonly digit: number | null;
  readonly stopDigit: number;
  readonly outcome: TrialVerdict | null;
  readonly responded: boolean;
  readonly disabled: boolean;
  readonly onGo: () => void;
}

export function StimulusStage({
  digit,
  stopDigit,
  outcome,
  responded,
  disabled,
  onGo,
}: StimulusStageProps) {
  const theme = useTheme();
  const verdict = outcome !== null ? VERDICT_COPY[outcome] : null;
  const cardFill = verdict === null ? theme.surface : theme[`${verdict.kind}Soft`];
  const cardEdge = verdict === null ? theme.border : theme[verdict.kind];

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.card,
          {
            borderColor: cardEdge,
            borderWidth: verdict === null ? 1 : 3,
            backgroundColor: cardFill,
          },
        ]}
        testID={testId(GAME_ID, 'stage')}
        accessible
        accessibilityRole="text"
        accessibilityLabel={
          verdict !== null
            ? `${verdict.spoken} ${digit !== null ? `Number ${digit} shown.` : 'Blank.'} Stop number ${stopDigit}.`
            : digit !== null
              ? `Number ${digit} shown. Tap GO for every number except the stop number ${stopDigit}.`
              : `Blank. Keep watching for numbers; hold GO on the stop number ${stopDigit}.`
        }>
        <ThemedText
          type="display"
          themeColor={digit !== null ? 'text' : 'textSecondary'}
          style={digit === null ? styles.blankDigit : undefined}
          testID={testId(GAME_ID, 'stimulus-digit')}>
          {digit !== null ? String(digit) : '·'}
        </ThemedText>
        {verdict !== null ? (
          <View
            style={[styles.verdictBadge, { backgroundColor: theme[verdict.kind] }]}
            testID={testId(GAME_ID, 'stage-verdict')}
            importantForAccessibility="no-hide-descendants">
            <AppIcon name={verdict.icon} color={theme[`${verdict.kind}On`]} size={13} style={{ height: 18 }} />
          </View>
        ) : null}
      </View>

      <ThemedText
        type="bodyLarge"
        themeColor={verdict !== null ? `${verdict.kind}Text` : 'textSecondary'}
        testID={testId(GAME_ID, 'verdict')}>
        {verdict !== null ? verdict.label : responded ? '' : `Tap GO — hold on ${stopDigit}`}
      </ThemedText>

      <GameButton
        testID={testId(GAME_ID, 'go-button')}
        label="GO"
        onPress={onGo}
        disabled={disabled || outcome !== null}
        hint={`Respond to every number except the stop number ${stopDigit}.`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    gap: Spacing.three,
  },
  card: {
    width: 160,
    height: 160,
    borderRadius: Radii.large,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blankDigit: {
    opacity: 0.25,
  },
  verdictBadge: {
    position: 'absolute',
    top: Spacing.two,
    right: Spacing.two,
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
});
