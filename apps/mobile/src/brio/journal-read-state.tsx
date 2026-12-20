import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { DbDataResult } from '@/hooks/use-db-data';
import { TactileButton, TactileCard } from './components';
import { BrioFonts, useBrioTheme } from './theme';

/** Unobserved fallback values must never look like the player's saved record. */
export function BrioJournalReadState({
  state,
  testIDPrefix,
  children,
}: {
  state: Pick<DbDataResult<unknown>, 'status' | 'hasData' | 'retry'>;
  testIDPrefix: string;
  children: ReactNode;
}) {
  const t = useBrioTheme();
  const failed = state.status === 'error';
  const loading = state.status === 'loading';

  return (
    <>
      {failed || (loading && !state.hasData) ? (
        <TactileCard
          padding={16}
          testID={`${testIDPrefix}-${failed ? 'error' : 'loading'}`}>
          <View style={styles.notice} accessibilityLiveRegion="polite">
            <Text style={[styles.copy, { color: t.ink, fontFamily: BrioFonts.sans }]}>
              {failed
                ? state.hasData
                  ? "Couldn't refresh your progress. Showing your last loaded progress."
                  : "Your progress couldn't be read."
                : 'Loading progress…'}
            </Text>
            {failed ? (
              <TactileButton
                label="Retry"
                tone="surface"
                testID={`${testIDPrefix}-error-action`}
                onPress={state.retry}
                style={styles.retry}
              />
            ) : null}
          </View>
        </TactileCard>
      ) : null}
      {/* A same-identity refresh retains observed content; success may be empty. */}
      {state.hasData || (!failed && !loading) ? children : null}
    </>
  );
}

const styles = StyleSheet.create({
  notice: { gap: 12 },
  copy: { fontSize: 16, lineHeight: 24 },
  retry: { alignSelf: 'flex-start', minWidth: 96 },
});
